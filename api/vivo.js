// Ponte dei mezzi dal vivo per la lente Trasporti: GET /api/vivo?v=mezzi|fermata|avvisi.
//
// Funzione Vercel (runtime Node, zero-config: build.py copia questo file in dist/api/vivo.js),
// servita dallo stesso dominio del sito, cosi' alla pagina basta connect-src 'self'.
// Legge i tre feed GTFS-RT di Roma Servizi per la Mobilita' (protobuf, senza CORS, rifatti
// ogni ~30 s, nessuna chiave), li decodifica con un lettore protobuf scritto qui (zero
// dipendenze, solo i campi che servono) e restituisce JSON gia' filtrato.
//
// Copia in memoria per feed di 20 s, una sola richiesta in volo per feed. Se la fonte non
// risponde: ultima copia buona se ha meno di 5 minuti, con "vecchio":true; altrimenti 503.
// Nessun log delle richieste: niente IP, niente user agent (il sito promette zero tracciamento).
// Il contratto JSON e' in api/README.md.
"use strict";

// Indirizzo diretto dei feed: quello storico (sites/default/files/) risponde con un 301 qui, e il
// salto costa un giro in piu' a ogni rinnovo. Se il diretto sparisce si riprova lo storico.
const FONTE = "https://romamobilita.it/wp-content/uploads/shared/";
const FONTE_STORICA = "https://romamobilita.it/sites/default/files/";
const FEED = {
  posizioni: "rome_rtgtfs_vehicle_positions_feed.pb",
  corse: "rome_rtgtfs_trip_updates_feed.pb",
  avvisi: "rome_rtgtfs_service_alerts_feed.pb",
};

const COPIA_MS = 20000;          // una copia del feed vale 20 s
const VECCHIA_MAX_MS = 300000;   // oltre 5 min la copia non si serve piu'
const RIPROVA_MS = 10000;        // dopo un errore della fonte, si riprova non prima di 10 s
const TIMEOUT_MS = 8000;         // attesa massima verso la fonte
const PESO_MAX = 16 * 1024 * 1024; // un feed piu' grosso e' un errore, non un feed
const ARRIVI_FINESTRA_S = 90 * 60; // arrivi dei prossimi 90 minuti
const ARRIVI_TOLLERANZA_S = 60;  // un mezzo "arrivato" da meno di 1 min si mostra ancora
const PALINE_MAX = 40;
const PALINA_OK = /^[A-Za-z0-9-]{1,20}$/;
const LINEE_MAX = 60;
const LINEA_OK = /^[A-Za-z0-9-]{1,20}$/;

const PARAMETRI = new Set(["v", "p", "l", "g"]);

const CACHE_OK = "public, max-age=10, s-maxage=20, stale-while-revalidate=20";

// Nomi degli enum di GTFS-RT usati negli avvisi (gtfs-realtime.proto).
const CAUSE = [null, "UNKNOWN_CAUSE", "OTHER_CAUSE", "TECHNICAL_PROBLEM", "STRIKE",
  "DEMONSTRATION", "ACCIDENT", "HOLIDAY", "WEATHER", "MAINTENANCE", "CONSTRUCTION",
  "POLICE_ACTIVITY", "MEDICAL_EMERGENCY"];
const EFFETTI = [null, "NO_SERVICE", "REDUCED_SERVICE", "SIGNIFICANT_DELAYS", "DETOUR",
  "ADDITIONAL_SERVICE", "MODIFIED_SERVICE", "OTHER_EFFECT", "UNKNOWN_EFFECT", "STOP_MOVED",
  "NO_EFFECT", "ACCESSIBILITY_ISSUE"];

// ---------------------------------------------------------------------------------------
// Lettore protobuf minimo. Wire type: 0 varint, 1 fixed64, 2 length-delimited, 5 fixed32.
// I varint fino a 64 bit si leggono in due meta' da 32 (lo, hi): i tempi (uint64) stanno
// comodi in un Number, i ritardi (int32 negativi = varint da 10 byte) si rifanno col segno.

const UTF8 = new TextDecoder("utf-8");

class Lettore {
  constructor(buf) {
    this.b = buf;
    this.dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    this.p = 0;
    this.lo = 0;
    this.hi = 0;
  }
  varint() {
    const b = this.b;
    let lo = 0, hi = 0, i = 0, x;
    for (; i < 4; i++) {                       // primi 28 bit
      if (this.p >= b.length) throw new Error("protobuf troncato");
      x = b[this.p++];
      lo |= (x & 0x7f) << (7 * i);
      if (x < 0x80) { this.lo = lo >>> 0; this.hi = 0; return this.lo; }
    }
    if (this.p >= b.length) throw new Error("protobuf troncato");
    x = b[this.p++];                           // bit 28..34: 4 nel lo, 3 nel hi
    lo |= (x & 0x0f) << 28;
    hi = (x & 0x7f) >> 4;
    if (x >= 0x80) {
      for (i = 0; i < 5; i++) {                // bit 35..69
        if (this.p >= b.length) throw new Error("protobuf troncato");
        x = b[this.p++];
        hi |= (x & 0x7f) << (7 * i + 3);
        if (x < 0x80) break;
      }
      if (x >= 0x80) throw new Error("varint troppo lungo");
    }
    this.lo = lo >>> 0;
    this.hi = hi >>> 0;
    return this.hi * 4294967296 + this.lo;
  }
  // int32/int64 col segno (complemento a due su 64 bit), dopo varint().
  conSegno() {
    if (this.hi < 0x80000000) return this.hi * 4294967296 + this.lo;
    return -((~this.hi >>> 0) * 4294967296 + (~this.lo >>> 0) + 1);
  }
  fine(lunghezza) {
    const f = this.p + lunghezza;
    if (f > this.b.length) throw new Error("protobuf troncato");
    return f;
  }
  testo() {
    const f = this.fine(this.varint());
    const s = UTF8.decode(this.b.subarray(this.p, f));
    this.p = f;
    return s;
  }
  float() {
    this.fine(4);
    const v = this.dv.getFloat32(this.p, true);
    this.p += 4;
    return v;
  }
  salta(tipo) {
    if (tipo === 0) this.varint();
    else if (tipo === 1) this.p = this.fine(8);
    else if (tipo === 2) this.p = this.fine(this.varint());
    else if (tipo === 5) this.p = this.fine(4);
    else throw new Error("wire type non gestito: " + tipo);
  }
  // Scorre i campi di un messaggio fino a "fin"; cb(numero, tipo) legge o lascia saltare.
  // cb restituisce true se ha letto il valore, altrimenti il campo si salta.
  campi(fin, cb) {
    while (this.p < fin) {
      const tag = this.varint();
      const n = Math.floor(tag / 8), tipo = tag & 7;
      if (n === 0) throw new Error("campo 0 non valido");
      if (!cb(n, tipo)) this.salta(tipo);
    }
    if (this.p !== fin) throw new Error("protobuf troncato");
  }
  sotto(cb) {                                  // messaggio annidato (length-delimited)
    const f = this.fine(this.varint());
    this.campi(f, cb);
  }
}

// FeedMessage: header(1) { timestamp(3) }, entity(2) ripetuto. "entita" riceve il lettore
// posizionato sull'entita' e la sua fine.
function leggiFeed(buf, entita) {
  const r = new Lettore(buf);
  let t = 0;
  r.campi(buf.length, (n, tipo) => {
    if (n === 1 && tipo === 2) {
      r.sotto((m, tm) => {
        if (m === 3 && tm === 0) { t = r.varint(); return true; }
        return false;
      });
      return true;
    }
    if (n === 2 && tipo === 2) {
      const f = r.fine(r.varint());
      entita(r, f);
      return true;
    }
    return false;
  });
  return t;
}

// TripDescriptor: trip_id(1), start_time(2) "HH:MM:SS", start_date(3) "AAAAMMGG", route_id(5),
// direction_id(6). L'ora di partenza puo' superare le 24 (corse della notte del giorno di servizio).
function leggiCorsa(r, o) {
  r.sotto((n, tipo) => {
    if (n === 1 && tipo === 2) { o.corsa = r.testo(); return true; }
    if (n === 2 && tipo === 2) { o.inizio = r.testo(); return true; }
    if (n === 3 && tipo === 2) { o.data = r.testo(); return true; }
    if (n === 5 && tipo === 2) { o.linea = r.testo(); return true; }
    if (n === 6 && tipo === 0) { o.dir = r.varint(); return true; }
    return false;
  });
}

// VehicleDescriptor: id(1), label(2).
function leggiVettura(r, o) {
  r.sotto((n, tipo) => {
    if (n === 1 && tipo === 2) { o.vid = r.testo(); return true; }
    if (n === 2 && tipo === 2) { o.vettura = r.testo(); return true; }
    return false;
  });
}

// FeedEntity.vehicle(4) -> VehiclePosition.
function decodificaPosizioni(buf) {
  const mezzi = [];
  const t = leggiFeed(buf, (r, fin) => {
    let cancellato = false, m = null;
    r.campi(fin, (n, tipo) => {
      if (n === 2 && tipo === 0) { cancellato = r.varint() !== 0; return true; }
      if (n !== 4 || tipo !== 2) return false;
      m = { corsa: "", linea: "", dir: -1, lat: null, lon: null, bearing: null, ts: 0,
        palina: "", seq: 0, stato: 2, vid: "", vettura: "" };
      r.sotto((k, tk) => {
        if (k === 1 && tk === 2) { leggiCorsa(r, m); return true; }
        if (k === 2 && tk === 2) {             // Position: lat(1), lon(2), bearing(3) float
          r.sotto((q, tq) => {
            if (tq !== 5) return false;
            if (q === 1) { m.lat = r.float(); return true; }
            if (q === 2) { m.lon = r.float(); return true; }
            if (q === 3) { m.bearing = r.float(); return true; }
            return false;
          });
          return true;
        }
        if (k === 3 && tk === 0) { m.seq = r.varint(); return true; }
        if (k === 4 && tk === 0) { m.stato = r.varint(); return true; }
        if (k === 5 && tk === 0) { m.ts = r.varint(); return true; }
        if (k === 7 && tk === 2) { m.palina = r.testo(); return true; }
        if (k === 8 && tk === 2) { leggiVettura(r, m); return true; }
        return false;
      });
      return true;
    });
    if (m && !cancellato) mezzi.push(m);
  });
  return { t, mezzi };
}

// StopTimeEvent: delay(1) int32, time(2) int64.
function leggiEvento(r) {
  const e = { ritardo: null, ora: null };
  r.sotto((n, tipo) => {
    if (n === 1 && tipo === 0) { r.varint(); e.ritardo = r.conSegno(); return true; }
    if (n === 2 && tipo === 0) { r.varint(); e.ora = r.conSegno(); return true; }
    return false;
  });
  return e;
}

// FeedEntity.trip_update(3) -> TripUpdate: trip(1), stop_time_update(2), vehicle(3), delay(5).
// StopTimeUpdate: stop_sequence(1), arrival(2), departure(3), stop_id(4), schedule_relationship(5).
function decodificaCorse(buf) {
  const corse = [];
  const t = leggiFeed(buf, (r, fin) => {
    let cancellato = false, c = null;
    r.campi(fin, (n, tipo) => {
      if (n === 2 && tipo === 0) { cancellato = r.varint() !== 0; return true; }
      if (n !== 3 || tipo !== 2) return false;
      c = { corsa: "", inizio: "", data: "", linea: "", dir: -1, vid: "", vettura: "", ritardo: null, fermate: [] };
      r.sotto((k, tk) => {
        if (k === 1 && tk === 2) { leggiCorsa(r, c); return true; }
        if (k === 3 && tk === 2) { leggiVettura(r, c); return true; }
        if (k === 5 && tk === 0) { r.varint(); c.ritardo = r.conSegno(); return true; }
        if (k === 2 && tk === 2) {
          const f = { seq: null, palina: "", arrivo: null, partenza: null, rel: 0 };
          r.sotto((q, tq) => {
            if (q === 1 && tq === 0) { f.seq = r.varint(); return true; }
            if (q === 2 && tq === 2) { f.arrivo = leggiEvento(r); return true; }
            if (q === 3 && tq === 2) { f.partenza = leggiEvento(r); return true; }
            if (q === 4 && tq === 2) { f.palina = r.testo(); return true; }
            if (q === 5 && tq === 0) { f.rel = r.varint(); return true; }
            return false;
          });
          c.fermate.push(f);
          return true;
        }
        return false;
      });
      return true;
    });
    if (c && !cancellato) corse.push(c);
  });
  return { t, corse };
}

// TranslatedString: translation(1) { text(1), language(2) }; vince l'italiano, poi il primo.
function leggiTradotto(r) {
  let primo = null, it = null;
  r.sotto((n, tipo) => {
    if (n !== 1 || tipo !== 2) return false;
    let testo = "", lingua = "";
    r.sotto((q, tq) => {
      if (q === 1 && tq === 2) { testo = r.testo(); return true; }
      if (q === 2 && tq === 2) { lingua = r.testo(); return true; }
      return false;
    });
    if (primo === null) primo = testo;
    if (it === null && /^it\b/i.test(lingua)) it = testo;
    return true;
  });
  return it !== null ? it : primo;
}

// FeedEntity: id(1), alert(5) -> Alert: active_period(1) {start(1), end(2)},
// informed_entity(5) {route_id(2), stop_id(5)}, cause(6), effect(7),
// header_text(10), description_text(11).
function decodificaAvvisi(buf) {
  const avvisi = [];
  const t = leggiFeed(buf, (r, fin) => {
    let id = "", cancellato = false, a = null;
    r.campi(fin, (n, tipo) => {
      if (n === 1 && tipo === 2) { id = r.testo(); return true; }
      if (n === 2 && tipo === 0) { cancellato = r.varint() !== 0; return true; }
      if (n !== 5 || tipo !== 2) return false;
      a = { periodi: [], linee: [], paline: [], causa: null, effetto: null, titolo: null, testo: null };
      r.sotto((k, tk) => {
        if (k === 1 && tk === 2) {
          const p = { da: 0, a: 0 };
          r.sotto((q, tq) => {
            if (q === 1 && tq === 0) { p.da = r.varint(); return true; }
            if (q === 2 && tq === 0) { p.a = r.varint(); return true; }
            return false;
          });
          a.periodi.push(p);
          return true;
        }
        if (k === 5 && tk === 2) {
          r.sotto((q, tq) => {
            if (q === 2 && tq === 2) { a.linee.push(r.testo()); return true; }
            if (q === 5 && tq === 2) { a.paline.push(r.testo()); return true; }
            return false;
          });
          return true;
        }
        if (k === 6 && tk === 0) { a.causa = r.varint(); return true; }
        if (k === 7 && tk === 0) { a.effetto = r.varint(); return true; }
        if (k === 10 && tk === 2) { a.titolo = leggiTradotto(r); return true; }
        if (k === 11 && tk === 2) { a.testo = leggiTradotto(r); return true; }
        return false;
      });
      return true;
    });
    if (a && !cancellato) { a.id = id; avvisi.push(a); }
  });
  return { t, avvisi };
}

// ---------------------------------------------------------------------------------------
// Copie dei feed in memoria. Una sola richiesta in volo per feed: chi arriva mentre la
// copia si rinnova aspetta la stessa promessa.

let ora = () => Date.now();

const DECODIFICA = { posizioni: decodificaPosizioni, corse: decodificaCorse, avvisi: decodificaAvvisi };
const copie = {};      // nome -> { dati, quando }
const inVolo = {};     // nome -> Promise
const errori = {};     // nome -> { quando, messaggio }

async function scarica(nome) {
  try { return await scaricaDa(FONTE + FEED[nome]); } catch (e) {
    if (!(e && e.stato === 404)) throw e;
    return scaricaDa(FONTE_STORICA + FEED[nome]);
  }
}

async function scaricaDa(url) {
  const ris = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { Accept: "application/x-protobuf, application/octet-stream" },
  });
  if (!ris.ok) { const e = new Error("la fonte risponde " + ris.status); e.stato = ris.status; throw e; }
  const dich = Number(ris.headers.get("content-length"));
  if (dich > PESO_MAX) throw new Error("feed troppo grande");
  // Lettura a pezzi: senza Content-Length (risposta chunked) il tetto vale lo stesso, prima di
  // aver messo in memoria tutto il corpo.
  const pezzi = [];
  let n = 0;
  if (ris.body && ris.body.getReader) {
    const lettore = ris.body.getReader();
    for (;;) {
      const { done, value } = await lettore.read();
      if (done) break;
      n += value.length;
      if (n > PESO_MAX) { try { await lettore.cancel(); } catch (e) { /* niente */ } throw new Error("feed troppo grande"); }
      pezzi.push(value);
    }
  } else {
    const tutto = new Uint8Array(await ris.arrayBuffer());
    n = tutto.length;
    if (n > PESO_MAX) throw new Error("feed troppo grande");
    pezzi.push(tutto);
  }
  if (n === 0) throw new Error("feed vuoto");
  if (pezzi.length === 1) return pezzi[0];
  const buf = new Uint8Array(n);
  let o = 0;
  for (const x of pezzi) { buf.set(x, o); o += x.length; }
  return buf;
}

function rinnova(nome) {
  if (inVolo[nome]) return inVolo[nome];
  const p = (async () => {
    try {
      const dati = DECODIFICA[nome](await scarica(nome));
      copie[nome] = { dati, quando: ora() };
      delete errori[nome];
    } catch (e) {
      const messaggio = e && e.name === "TimeoutError" ? "la fonte non risponde"
        : (e && e.message) || "errore della fonte";
      errori[nome] = { quando: ora(), messaggio };
    }
  })().finally(() => { delete inVolo[nome]; });
  inVolo[nome] = p;
  return p;
}

// Restituisce { dati, vecchio } oppure lancia un errore con .stato = 503.
async function feed(nome) {
  let c = copie[nome];
  const adesso = ora();
  if (c && adesso - c.quando < COPIA_MS) return { dati: c.dati, vecchio: false };
  const err = errori[nome];
  if (!(err && adesso - err.quando < RIPROVA_MS)) await rinnova(nome);
  c = copie[nome];
  const dopo = ora();
  if (c && dopo - c.quando < COPIA_MS) return { dati: c.dati, vecchio: false };
  if (c && dopo - c.quando < VECCHIA_MAX_MS) return { dati: c.dati, vecchio: true };
  const e = new Error((errori[nome] && errori[nome].messaggio) || "fonte non disponibile");
  e.stato = 503;
  throw e;
}

// ---------------------------------------------------------------------------------------
// Le tre risposte.

function vetturaDi(o) { return o.vettura || o.vid || ""; }

// Ritardo per corsa: chiave corsa+vettura (la stessa corsa puo' avere due mezzi), poi la
// sola corsa se e' unica. Vale il ritardo della corsa (TripUpdate.delay); se manca, quello
// della prossima fermata del mezzo.
const indiciRitardi = new WeakMap();
function indiceRitardi(corse) {
  let ix = indiciRitardi.get(corse);
  if (ix) return ix;
  ix = { pieno: new Map(), corsa: new Map() };
  for (const c of corse) {
    ix.pieno.set(c.corsa + "\u0000" + vetturaDi(c), c);
    ix.corsa.set(c.corsa, ix.corsa.has(c.corsa) ? null : c);
  }
  indiciRitardi.set(corse, ix);
  return ix;
}

function ritardoDi(m, ix) {
  if (!ix || !m.corsa) return null;
  const c = ix.pieno.get(m.corsa + "\u0000" + vetturaDi(m)) || ix.corsa.get(m.corsa);
  if (!c) return null;
  if (c.ritardo !== null) return c.ritardo;
  for (const f of c.fermate) {
    if (f.seq !== null && f.seq < m.seq) continue;
    const e = f.arrivo && f.arrivo.ritardo !== null ? f.arrivo : f.partenza;
    if (e && e.ritardo !== null) return e.ritardo;
  }
  return null;
}

function bearingDi(b) {
  if (b === null || !Number.isFinite(b)) return -1;
  const g = Math.round(b) % 360;
  return g < 0 ? g + 360 : g;
}

async function risMezzi() {
  // i due feed insieme: a freddo sono due scaricamenti, in fila raddoppierebbero l'attesa
  const pCorse = feed("corse").catch(() => null);                                  // senza ritardi
  const pos = await feed("posizioni");
  const fc = await pCorse;
  const corse = fc ? fc.dati.corse : null;
  const ix = corse ? indiceRitardi(corse) : null;
  const m = [];
  for (const x of pos.dati.mezzi) {
    if (!x.linea || x.lat === null || x.lon === null) continue;
    if (!Number.isFinite(x.lat) || !Number.isFinite(x.lon)) continue;
    m.push([x.linea, x.dir === 0 || x.dir === 1 ? x.dir : -1,
      Math.round(x.lat * 1e5), Math.round(x.lon * 1e5), bearingDi(x.bearing),
      x.ts, x.palina, ritardoDi(x, ix), vetturaDi(x),
      x.stato === 0 || x.stato === 1 ? x.stato : 2, x.seq]);
  }
  const o = { t: pos.dati.t, agg: Math.floor(ora() / 1000), m };
  if (pos.vecchio) o.vecchio = true;
  return o;
}

// "15:47:00" -> 947 (minuti dalla mezzanotte del giorno di servizio, anche oltre 1440); -1 se manca.
function minutiInizio(s) {
  const m = /^(\d{1,2}):(\d{2}):\d{2}$/.exec(s || "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
}
function dataOk(s) { return /^\d{8}$/.test(s || "") ? s : ""; }

async function risFermata(paline, linee) {
  const c = await feed("corse");
  const adesso = Math.floor(ora() / 1000);
  const da = adesso - ARRIVI_TOLLERANZA_S, a = adesso + ARRIVI_FINESTRA_S;
  const voglio = new Set(paline);
  const arrivi = [];
  for (const corsa of c.dati.corse) {
    for (const f of corsa.fermate) {
      if (!voglio.has(f.palina) || f.rel === 1) continue;       // 1 = SKIPPED
      const e = f.arrivo && f.arrivo.ora !== null ? f.arrivo
        : f.partenza && f.partenza.ora !== null ? f.partenza : null;
      if (!e || e.ora < da || e.ora > a) continue;
      let rit = e.ritardo;
      if (rit === null) {
        const altro = e === f.arrivo ? f.partenza : f.arrivo;
        rit = altro && altro.ritardo !== null ? altro.ritardo : corsa.ritardo;
      }
      arrivi.push([f.palina, corsa.linea, corsa.dir === 0 || corsa.dir === 1 ? corsa.dir : -1,
        e.ora, rit, vetturaDi(corsa), minutiInizio(corsa.inizio), dataOk(corsa.data)]);
    }
  }
  // Le corse delle linee chieste che nel feed non hanno piu' davanti nessuna delle paline: il feed
  // elenca le fermate che restano a ogni corsa, quindi una corsa che passa di qui e non le ha piu' e'
  // gia' passata. La lente toglie dal tabellone la partenza programmata di quella corsa.
  const passate = [];
  if (linee.length) {
    const vl = new Set(linee);
    for (const corsa of c.dati.corse) {
      if (!vl.has(corsa.linea) || !corsa.fermate.length) continue;
      const ini = minutiInizio(corsa.inizio), data = dataOk(corsa.data);
      if (ini < 0 || !data) continue;
      if (corsa.fermate.some((f) => voglio.has(f.palina))) continue;
      passate.push([corsa.linea, corsa.dir === 0 || corsa.dir === 1 ? corsa.dir : -1, ini, data]);
    }
  }
  arrivi.sort((x, y) => x[3] - y[3] || (x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0));
  const o = { t: c.dati.t, agg: adesso, a: arrivi };
  if (linee.length) o.x = passate;
  if (c.vecchio) o.vecchio = true;
  return o;
}

async function risAvvisi() {
  const c = await feed("avvisi");
  const adesso = Math.floor(ora() / 1000);
  const unici = (l) => Array.from(new Set(l.filter(Boolean)));
  const a = [];
  for (const x of c.dati.avvisi) {
    let attivo = null;
    if (x.periodi.length === 0) attivo = { da: 0, a: 0 };
    for (const p of x.periodi) {
      if ((p.da === 0 || p.da <= adesso) && (p.a === 0 || adesso < p.a)) { attivo = p; break; }
    }
    if (!attivo) continue;
    a.push({ id: x.id, linee: unici(x.linee), paline: unici(x.paline),
      da: attivo.da || null, a: attivo.a || null,
      causa: (x.causa !== null && CAUSE[x.causa]) || null,
      effetto: (x.effetto !== null && EFFETTI[x.effetto]) || null,
      titolo: x.titolo || "", testo: x.testo || "" });
  }
  const o = { t: c.dati.t, agg: adesso, a };
  if (c.vecchio) o.vecchio = true;
  return o;
}

// ---------------------------------------------------------------------------------------
// Handler HTTP (firma Node classica, req/res): la usano Vercel e api/serve_locale.mjs.

function manda(req, res, stato, corpo, cache) {
  const testo = JSON.stringify(corpo);
  res.statusCode = stato;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", cache);
  res.setHeader("Content-Length", Buffer.byteLength(testo));
  if (stato === 405) res.setHeader("Allow", "GET, HEAD");
  res.end(req.method === "HEAD" ? undefined : testo);
}

function parametri(req) {
  const u = new URL(req.url || "/", "http://locale");
  return u.searchParams;
}

async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return manda(req, res, 405, { errore: "solo GET e HEAD" }, "no-store");
  }
  let q;
  try { q = parametri(req); } catch (e) {
    return manda(req, res, 400, { errore: "indirizzo non valido" }, "no-store");
  }
  // Solo i parametri che il sito manda, una volta ciascuno: un parametro inventato
  // (?x=<casuale>) cambierebbe la chiave della cache del CDN e invocherebbe la funzione a ogni
  // richiesta. g e' la decina di secondi del client, solo cifre.
  const chiavi = Array.from(q.keys());
  if (chiavi.length !== new Set(chiavi).size || !chiavi.every((k) => PARAMETRI.has(k)) ||
      (q.has("g") && !/^[0-9]{1,12}$/.test(q.get("g")))) {
    return manda(req, res, 400, { errore: "parametri non validi" }, "no-store");
  }
  const v = q.get("v");
  try {
    if (v === "mezzi") return manda(req, res, 200, await risMezzi(), CACHE_OK);
    if (v === "avvisi") return manda(req, res, 200, await risAvvisi(), CACHE_OK);
    if (v === "fermata") {
      const grezzo = q.get("p") || "";
      const paline = Array.from(new Set(grezzo.split(",").map((s) => s.trim()).filter(Boolean)));
      if (paline.length === 0) return manda(req, res, 400, { errore: "manca p (paline)" }, "no-store");
      if (paline.length > PALINE_MAX) {
        return manda(req, res, 400, { errore: "al massimo " + PALINE_MAX + " paline" }, "no-store");
      }
      if (!paline.every((s) => PALINA_OK.test(s))) {
        return manda(req, res, 400, { errore: "palina non valida" }, "no-store");
      }
      const linee = Array.from(new Set((q.get("l") || "").split(",").map((s) => s.trim()).filter(Boolean)));
      if (linee.length > LINEE_MAX) {
        return manda(req, res, 400, { errore: "al massimo " + LINEE_MAX + " linee" }, "no-store");
      }
      if (!linee.every((s) => LINEA_OK.test(s))) return manda(req, res, 400, { errore: "linea non valida" }, "no-store");
      return manda(req, res, 200, await risFermata(paline, linee), CACHE_OK);
    }
    return manda(req, res, 400, { errore: "v deve essere mezzi, fermata o avvisi" }, "no-store");
  } catch (e) {
    if (e && e.stato === 503) return manda(req, res, 503, { errore: e.message }, "no-store");
    return manda(req, res, 500, { errore: "errore interno" }, "no-store");
  }
}

module.exports = handler;
// Per i test e per il server locale; Vercel usa solo l'export principale.
module.exports._interni = {
  Lettore, leggiFeed, decodificaPosizioni, decodificaCorse, decodificaAvvisi,
  FEED, FONTE, FONTE_STORICA, COPIA_MS, VECCHIA_MAX_MS, RIPROVA_MS,
  orologio(fn) { ora = fn || (() => Date.now()); },
  azzera() {
    for (const o of [copie, inVolo, errori]) for (const k of Object.keys(o)) delete o[k];
  },
};
