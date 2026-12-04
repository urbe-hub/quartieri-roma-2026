// Ponte dei pronto soccorso per la scheda del servizio: GET /api/pronto-soccorso.
//
// Funzione Vercel (runtime Node, zero-config: build.py copia questo file in
// dist/api/pronto-soccorso.js), servita dallo stesso dominio del sito, cosi' alla pagina basta
// connect-src 'self' e i visitatori non parlano con Microsoft.
// Legge il report Power BI pubblico della Regione Lazio "Pronto Soccorso - Accessi in tempo
// reale" (linkato da salutelazio.it) con le stesse chiamate che fa il browser quando lo apre:
// il report non ha un'API documentata, e se la Regione lo cambia la lettura si rompe (allora
// 503, e la scheda mostra solo il link alla Regione). Restituisce, per i 22 pronto soccorso
// della mappa, quante persone sono in attesa (per codice) e in trattamento, con l'ora del dato.
//
// Copia in memoria di 60 s (il report si aggiorna circa ogni minuto), una sola richiesta in
// volo. Se la fonte non risponde: ultima copia buona se ha meno di 5 minuti, con
// "vecchio":true; altrimenti 503. Nessun log delle richieste: niente IP, niente user agent.
// Il contratto JSON e' in api/README.md.
"use strict";

const SERVER = "https://wabi-west-europe-f-primary-api.analysis.windows.net";
const CHIAVE = "7912cef6-a620-4e18-af0d-771dcb9d5a42";     // dal link pubblico del report
const TABELLA = "prontoSoccorsoAffollamento";

// Nome nel report -> nome nella mappa (data/servizi/servizi.json). I 22 pronto soccorso di Roma:
// 19 generali, il pediatrico (Bambino Gesu') e i due specialistici (Oftalmico, CTO).
const NOMI = {
  "Aurelia Hospital": "Aurelia Hospital",
  "FBF-Gemelli Isola Tiberina": "Fatebenefratelli Isola Tiberina",
  "Madre G. Vannini": "Ospedale Madre Giuseppina Vannini",
  "Policlinico Casilino": "Policlinico Casilino",
  "Sandro Pertini": "Ospedale Sandro Pertini",
  "Sant'Eugenio": "Ospedale Sant'Eugenio",
  "C.T.O. Andrea Alesini": "CTO Andrea Alesini",
  "G. Battista Grassi": "Ospedale G. B. Grassi",
  "San Filippo Neri": "Ospedale San Filippo Neri",
  "San Pietro-FBF": "Ospedale San Pietro Fatebenefratelli",
  "Sant'Andrea": "Ospedale Sant'Andrea",
  "Santo Spirito": "Ospedale Santo Spirito",
  "Cristo Re": "Ospedale Cristo Re",
  "San Carlo di Nancy": "Ospedale San Carlo di Nancy",
  "Oftalmico": "Ospedale Oftalmico",
  "Pol. Univ. Tor Vergata": "Policlinico Tor Vergata",
  "Campus Biomedico": "Policlinico Campus Bio-Medico",
  "Bambino Gesu'": "Ospedale Pediatrico Bambino Gesù",
  "Pol. Univ. A. Gemelli": "Policlinico Gemelli",
  "Pol. Univ. Umberto I": "Policlinico Umberto I",
  "San Giovanni Addolorata": "Ospedale San Giovanni Addolorata",
  "San Camillo-Forlanini": "Ospedale San Camillo",
};

// La query del grafico tabella del report, colonna per colonna nel suo ordine:
// C = colonna (raggruppa), S = somma. Una riga per pronto soccorso, dalla piu' recente.
const COLONNE_REPORT = [
  "C COMUNE", "S NONESEG_ATT", "S TOT_ATT", "S NONESEG_TRATT", "S TOT_TRATT", "S TOT_RT", "S TOT_OB",
  "S TUTTI", "C ASL", "C TIPO", "C DATA", "C ISTITUTO", "S ROSSO_ATT", "S ARANCIONE_ATT",
  "S AZZURRO_ATT", "S VERDE_ATT", "S BIANCO_ATT", "S ROSSO_TRATT", "S ARANCIONE_TRATT",
  "S AZZURRO_TRATT", "S VERDE_TRATT", "S BIANCO_TRATT",
];
const colonna = (nome) => ({ Column: { Expression: { SourceRef: { Source: "p" } }, Property: nome } });
const QUERY = {
  Version: 2,
  From: [{ Name: "p", Entity: TABELLA, Type: 0 }],
  Select: COLONNE_REPORT.map((x) => {
    const [tipo, nome] = x.split(" ");
    return tipo === "C"
      ? Object.assign(colonna(nome), { Name: TABELLA + "." + nome })
      : { Aggregation: { Expression: colonna(nome), Function: 0 }, Name: "Sum(" + TABELLA + "." + nome + ")" };
  }),
  OrderBy: [{ Direction: 2, Expression: colonna("DATA") }],
};

// Le colonne che servono alla risposta; cod = in attesa per codice, nell'ordine del contratto
// (rosso, arancione, azzurro, verde, bianco, triage non ancora fatto).
const CODICI = ["ROSSO_ATT", "ARANCIONE_ATT", "AZZURRO_ATT", "VERDE_ATT", "BIANCO_ATT", "NONESEG_ATT"];
const NECESSARIE = ["COMUNE", "DATA", "ISTITUTO", "TOT_ATT", "TOT_TRATT"].concat(CODICI);

function cambiato() { return new Error("il report e' cambiato"); }

// ---------------------------------------------------------------------------------------
// Passo A (modelsAndExploration): id del modello, del dataset, del report e del grafico tabella.

function leggiModello(mae) {
  try {
    const m = mae.models[0];
    const report = mae.exploration.report.objectId;
    for (const s of mae.exploration.sections) {
      for (const vc of s.visualContainers) {
        let c;
        try { c = JSON.parse(vc.config); } catch (e) { continue; }
        const sv = c && c.singleVisual;
        const pq = sv && sv.prototypeQuery;
        if (!sv || sv.visualType !== "tableEx" || !pq || !pq.From || !pq.From.some((f) => f.Entity === TABELLA)) continue;
        if (Number.isInteger(m.id) && typeof m.dbName === "string" && typeof report === "string" && typeof c.name === "string") {
          return { id: m.id, db: m.dbName, report, grafico: c.name };
        }
      }
    }
  } catch (e) { /* forma diversa: sotto */ }
  throw cambiato();
}

// Passo B (querydata): il corpo che manda il browser per il grafico tabella.
function corpoQuery(m) {
  return {
    version: "1.0.0",
    queries: [{
      Query: { Commands: [{ SemanticQueryDataShapeCommand: {
        Query: QUERY,
        Binding: {
          Primary: { Groupings: [{ Projections: COLONNE_REPORT.map((_, i) => i) }] },
          DataReduction: { DataVolume: 3, Primary: { Window: { Count: 500 } } },
          Version: 1,
        },
        ExecutionMetricsKind: 1,
      } }] },
      QueryId: "",
      ApplicationContext: { DatasetId: m.db, Sources: [{ ReportId: m.report, VisualId: m.grafico }] },
    }],
    cancelQueries: [],
    modelId: m.id,
  };
}

// ---------------------------------------------------------------------------------------
// Risposta del passo B, formato compresso DSR: in DM0 ogni riga ha C (i valori), R (bit delle
// colonne uguali alla riga prima), Ø (bit delle colonne nulle); S, nella prima riga, e' lo schema;
// le colonne a dizionario (DN) danno l'indice del testo in ValueDicts. Le colonne si chiamano
// per nome (descriptor.Select), non per posizione.

function nomeBreve(nome) {
  let n = String(nome);
  if (n.startsWith("Sum(") && n.endsWith(")")) n = n.slice(4, -1);
  return n.startsWith(TABELLA + ".") ? n.slice(TABELLA.length + 1) : n;
}

function decodificaDsr(ris) {
  let dati, ds, dm;
  try {
    dati = ris.results[0].result.data;
    ds = dati.dsr.DS[0];
    dm = ds.PH[0].DM0;
  } catch (e) { throw cambiato(); }
  if (!Array.isArray(dm) || !dati.descriptor || !Array.isArray(dati.descriptor.Select)) throw cambiato();
  const nomi = new Map(dati.descriptor.Select.map((s) => [s.Value, nomeBreve(s.Name)]));
  const dizionari = ds.ValueDicts || {};
  let schema = null, prima = null;
  const righe = [];
  for (const r of dm) {
    if (r.S) schema = r.S;
    if (!Array.isArray(schema) || schema.length > 31) throw cambiato();
    const rip = r.R || 0, nul = r["Ø"] || 0, valori = Array.isArray(r.C) ? r.C : [];
    let k = 0;
    const riga = [];
    for (let i = 0; i < schema.length; i++) {
      let v;
      if ((rip >>> i) & 1) {
        if (!prima) throw cambiato();
        v = prima[i];
      } else if ((nul >>> i) & 1) {
        v = null;
      } else {
        if (k >= valori.length) throw cambiato();
        v = valori[k++];
        const dn = schema[i].DN;
        if (dn && typeof v === "number") {
          const d = dizionari[dn];
          if (!Array.isArray(d) || !(v >= 0 && v < d.length)) throw cambiato();
          v = d[v];
        }
      }
      riga.push(v);
    }
    righe.push(riga);
    prima = riga;
  }
  if (!schema) throw cambiato();
  const colonne = schema.map((s) => {
    if (!nomi.has(s.N)) throw cambiato();
    return nomi.get(s.N);
  });
  return { colonne, righe };
}

// ---------------------------------------------------------------------------------------
// "gg/mm/aaaa hh:mm" in ora di Roma -> epoch in secondi, con l'ora legale; null se storto.

const RE_DATA = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})$/;
const ROMA = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Rome", hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

// Di quanti ms Roma e' avanti rispetto a UTC all'istante ms.
function scartoRoma(ms) {
  const p = {};
  for (const x of ROMA.formatToParts(new Date(ms))) p[x.type] = Number(x.value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ms;
}

function oraDiRoma(testo) {
  const m = typeof testo === "string" ? RE_DATA.exec(testo) : null;
  if (!m) return null;
  const [g, me, a, h, mi] = m.slice(1).map(Number);
  if (me < 1 || me > 12 || g < 1 || h > 23 || mi > 59) return null;
  const stima = Date.UTC(a, me - 1, g, h, mi);       // l'ora letta come se fosse UTC
  if (new Date(stima).getUTCDate() !== g) return null; // 31/02 e simili
  // si toglie lo scarto di Roma; la seconda volta corregge le ore vicine al cambio dell'ora
  let t = stima - scartoRoma(stima);
  t = stima - scartoRoma(t);
  return t / 1000;
}

// ---------------------------------------------------------------------------------------
// Dalle righe del report alla risposta: solo Roma, solo i 22 della tabella; una riga con l'ora o
// un numero che non si leggono si salta, e cosi' una i cui codici non fanno il totale in attesa (un
// codice nuovo nel report: la scheda mostrerebbe una somma che non torna); lo stesso pronto soccorso
// due volte: vince il piu' recente.

const intero = (v) => Number.isInteger(v) && v >= 0;

function attese(colonne, righe) {
  const ix = {};
  for (const c of NECESSARIE) {
    const i = colonne.indexOf(c);
    if (i < 0) throw cambiato();
    ix[c] = i;
  }
  const ps = {};
  for (const r of righe) {
    if (String(r[ix.COMUNE] == null ? "" : r[ix.COMUNE]).trim().toLowerCase() !== "roma") continue;
    const ist = r[ix.ISTITUTO];
    if (typeof ist !== "string" || !Object.prototype.hasOwnProperty.call(NOMI, ist)) continue;
    const t = oraDiRoma(r[ix.DATA]);
    const cod = CODICI.map((c) => r[ix[c]]);
    if (t === null || !intero(r[ix.TOT_ATT]) || !intero(r[ix.TOT_TRATT]) || !cod.every(intero)) continue;
    if (cod.reduce((s, n) => s + n, 0) !== r[ix.TOT_ATT]) continue;
    const nome = NOMI[ist];
    if (ps[nome] && ps[nome].t >= t) continue;
    ps[nome] = { t, att: r[ix.TOT_ATT], cod, tratt: r[ix.TOT_TRATT] };
  }
  return ps;
}

// ---------------------------------------------------------------------------------------
// Copia in memoria. Una sola richiesta in volo: chi arriva mentre la copia si rinnova aspetta la
// stessa promessa. Il modello (passo A) si tiene 6 ore e si butta quando il passo B fallisce:
// la Regione potrebbe aver ripubblicato il report.

const URL_MODELLO = SERVER + "/public/reports/" + CHIAVE + "/modelsAndExploration?preferReadOnlySession=true";
const URL_QUERY = SERVER + "/public/reports/querydata?synchronous=true";

const COPIA_MS = 60000;          // una copia vale 60 s
const MODELLO_MS = 6 * 3600000;  // il passo A vale 6 ore
const VECCHIA_MAX_MS = 300000;   // oltre 5 min la copia non si serve piu'
const RIPROVA_MS = 10000;        // dopo un errore della fonte, si riprova non prima di 10 s
const TIMEOUT_MS = 8000;         // attesa massima verso la fonte
const PESO_MAX = 4 * 1024 * 1024; // una risposta piu' grossa (anche decompressa) e' un errore

const CACHE_OK = "public, max-age=30, s-maxage=60, stale-while-revalidate=60";
const UTF8 = new TextDecoder("utf-8");

let ora = () => Date.now();
let copia = null;     // { ps, quando }
let modello = null;   // { m, quando }
let inVolo = null;    // Promise
let errore = null;    // { quando, messaggio }

// Power BI comprime la risposta (gzip) anche quando non lo si chiede, senza dirlo negli header.
async function decomprimi(buf) {
  const lettore = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const pezzi = [];
  let n = 0;
  try {
    for (;;) {
      const { done, value } = await lettore.read();
      if (done) break;
      n += value.length;
      if (n > PESO_MAX) { lettore.cancel().catch(() => {}); throw new Error("risposta troppo grande"); }
      pezzi.push(value);
    }
  } catch (e) {
    throw e && e.message === "risposta troppo grande" ? e : new Error("risposta non valida");
  }
  return Buffer.concat(pezzi);
}

async function chiama(url, corpo) {
  const opz = {
    method: corpo ? "POST" : "GET",
    redirect: "follow",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "X-PowerBI-ResourceKey": CHIAVE, Accept: "application/json" },
  };
  if (corpo) {
    opz.headers["Content-Type"] = "application/json;charset=UTF-8";
    opz.body = JSON.stringify(corpo);
  }
  const ris = await fetch(url, opz);
  if (!ris.ok) throw new Error("la fonte risponde " + ris.status);
  if (Number(ris.headers.get("content-length")) > PESO_MAX) throw new Error("risposta troppo grande");
  let buf = new Uint8Array(await ris.arrayBuffer());
  if (buf.length > PESO_MAX) throw new Error("risposta troppo grande");
  if (buf[0] === 0x1f && buf[1] === 0x8b) buf = await decomprimi(buf);
  try { return JSON.parse(UTF8.decode(buf)); } catch (e) { throw new Error("risposta non valida"); }
}

function rinnova() {
  if (inVolo) return inVolo;
  inVolo = (async () => {
    try {
      if (!modello || ora() - modello.quando >= MODELLO_MS) {
        modello = { m: leggiModello(await chiama(URL_MODELLO)), quando: ora() };
      }
      let ps;
      try {
        const d = decodificaDsr(await chiama(URL_QUERY, corpoQuery(modello.m)));
        ps = attese(d.colonne, d.righe);
      } catch (e) {
        modello = null;
        throw e;
      }
      copia = { ps, quando: ora() };
      errore = null;
    } catch (e) {
      const messaggio = e && e.name === "TimeoutError" ? "la fonte non risponde"
        : (e && e.message) || "errore della fonte";
      errore = { quando: ora(), messaggio };
    }
  })().finally(() => { inVolo = null; });
  return inVolo;
}

// Restituisce { ps, vecchio } oppure lancia un errore con .stato = 503.
async function datiPs() {
  const adesso = ora();
  if (copia && adesso - copia.quando < COPIA_MS) return { ps: copia.ps, vecchio: false };
  if (!(errore && adesso - errore.quando < RIPROVA_MS)) await rinnova();
  const dopo = ora();
  if (copia && dopo - copia.quando < COPIA_MS) return { ps: copia.ps, vecchio: false };
  if (copia && dopo - copia.quando < VECCHIA_MAX_MS) return { ps: copia.ps, vecchio: true };
  const e = new Error((errore && errore.messaggio) || "fonte non disponibile");
  e.stato = 503;
  throw e;
}

// ---------------------------------------------------------------------------------------
// Handler HTTP (firma Node classica, req/res): la usano Vercel e api/serve_locale.mjs.
// I parametri si ignorano (la scheda manda g=<minuto> per avere un indirizzo nuovo al minuto).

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

async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return manda(req, res, 405, { errore: "solo GET e HEAD" }, "no-store");
  }
  try {
    const d = await datiPs();
    const o = { agg: Math.floor(ora() / 1000), ps: d.ps };
    if (d.vecchio) o.vecchio = true;
    return manda(req, res, 200, o, CACHE_OK);
  } catch (e) {
    if (e && e.stato === 503) return manda(req, res, 503, { errore: e.message }, "no-store");
    return manda(req, res, 500, { errore: "errore interno" }, "no-store");
  }
}

module.exports = handler;
// Per i test e per il server locale; Vercel usa solo l'export principale.
module.exports._interni = {
  NOMI, QUERY, SERVER, CHIAVE, URL_MODELLO, URL_QUERY,
  COPIA_MS, MODELLO_MS, VECCHIA_MAX_MS, RIPROVA_MS,
  leggiModello, corpoQuery, decodificaDsr, oraDiRoma, attese,
  orologio(fn) { ora = fn || (() => Date.now()); },
  azzera() { copia = modello = inVolo = errore = null; },
};
