// Test del ponte dei mezzi dal vivo:  node --test api/
//
// Usano le fixture di api/fixture/ (feed veri ritagliati, vedi genera_fixture.mjs) e un
// fetch finto: nessuna rete. Il decoder si confronta con riferimento.json.gz, scritto dalla
// libreria ufficiale gtfs-realtime-bindings (riferimento.py).
// Confronto anche sui feed interi, se ci sono: VIVO_PB_DIR=<cartella .pb> VIVO_RIF=<.json.gz>.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const handler = require("./vivo.js");
const I = handler._interni;

const QUI = dirname(fileURLToPath(import.meta.url));
const FIX = join(QUI, "fixture");
const pb = (cartella, nome) => readFileSync(join(cartella, nome + ".pb"));
const PB = {
  posizioni: pb(FIX, "vehicle_positions"),
  corse: pb(FIX, "trip_updates"),
  avvisi: pb(FIX, "service_alerts"),
};
const T_FEED = I.decodificaPosizioni(PB.posizioni).t;   // ora dei feed delle fixture

// ---------------------------------------------------------------------------------------
// Strumenti: orologio finto, fetch finto, richiesta finta.

let adesso;
let chiamate;
let fonte;          // nome feed -> funzione che restituisce una Response (o lancia)
const fetchVero = globalThis.fetch;

function feedDaUrl(url) {
  for (const [nome, u] of Object.entries(I.FEED)) if (I.FONTE + u === url) return nome;
  throw new Error("url inattesa: " + url);
}

beforeEach(() => {
  I.azzera();
  adesso = (T_FEED + 30) * 1000;
  I.orologio(() => adesso);
  chiamate = [];
  fonte = {};
  for (const nome of Object.keys(PB)) fonte[nome] = () => new Response(PB[nome]);
  globalThis.fetch = async (url, opz) => {
    const nome = feedDaUrl(url);
    chiamate.push(nome);
    assert.equal(opz.redirect, "follow");
    assert.ok(opz.signal, "serve il timeout");
    return fonte[nome]();
  };
});

afterEach(() => {
  globalThis.fetch = fetchVero;
  I.orologio(null);
  I.azzera();
});

async function chiedi(url, method = "GET") {
  const res = {
    statusCode: 0, headers: {}, corpo: null,
    setHeader(k, v) { this.headers[k.toLowerCase()] = String(v); },
    end(b) { this.corpo = b === undefined ? null : b; },
  };
  await handler({ method, url }, res);
  return { stato: res.statusCode, h: res.headers, testo: res.corpo, json: res.corpo ? JSON.parse(res.corpo) : null };
}

const conta = (nome) => chiamate.filter((c) => c === nome).length;

// ---------------------------------------------------------------------------------------
// Decoder contro la libreria ufficiale.

function confronta(cartella, rifPath) {
  const rif = JSON.parse(gunzipSync(readFileSync(rifPath)).toString("utf-8"));

  const p = I.decodificaPosizioni(pb(cartella, "vehicle_positions"));
  assert.equal(p.t, rif.posizioni.t);
  assert.deepEqual(p.mezzi.map((m) => [m.corsa, m.linea, m.dir, m.lat, m.lon, m.bearing,
    m.ts, m.palina, m.seq, m.stato, m.vid, m.vettura]), rif.posizioni.mezzi);

  const c = I.decodificaCorse(pb(cartella, "trip_updates"));
  assert.equal(c.t, rif.corse.t);
  const ev = (e) => (e ? [e.ritardo, e.ora] : [null, null]);
  assert.deepEqual(c.corse.map((x) => [x.corsa, x.linea, x.dir, x.vid, x.vettura, x.ritardo,
    x.fermate.map((f) => [f.seq, f.palina, ...ev(f.arrivo), ...ev(f.partenza), f.rel])]), rif.corse.corse);

  const a = I.decodificaAvvisi(pb(cartella, "service_alerts"));
  assert.equal(a.t, rif.avvisi.t);
  assert.deepEqual(a.avvisi.map((x) => [x.id, x.periodi.map((q) => [q.da, q.a]), x.linee, x.paline,
    x.causa, x.effetto, x.titolo, x.testo]), rif.avvisi.avvisi);
  return { mezzi: p.mezzi.length, corse: c.corse.length, avvisi: a.avvisi.length };
}

test("decoder uguale a gtfs-realtime-bindings sulle fixture", () => {
  const n = confronta(FIX, join(FIX, "riferimento.json.gz"));
  assert.ok(n.mezzi > 30 && n.corse > 30 && n.avvisi > 5);
});

test("decoder uguale a gtfs-realtime-bindings sui feed interi (se indicati)", {
  skip: !(process.env.VIVO_PB_DIR && process.env.VIVO_RIF) && "VIVO_PB_DIR e VIVO_RIF non impostati",
}, () => {
  confronta(process.env.VIVO_PB_DIR, process.env.VIVO_RIF);
});

test("lettore: varint negativi, 64 bit, campi sconosciuti, troncamenti", () => {
  // int32 -148 = varint da 10 byte in complemento a due
  const r = new I.Lettore(Uint8Array.from([0xec, 0xfe, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01]));
  r.varint();
  assert.equal(r.conSegno(), -148);
  // uint64 oltre i 32 bit: 2^40 + 5
  const big = 2 ** 40 + 5;
  const byte = [];
  for (let v = big; ; ) { const b = v % 128; v = Math.floor(v / 128); if (v) byte.push(b | 0x80); else { byte.push(b); break; } }
  assert.equal(new I.Lettore(Uint8Array.from(byte)).varint(), big);
  // header con un fixed64 sconosciuto (campo 9) prima del timestamp: si salta
  const feed = Uint8Array.from([0x0a, 0x0b, 0x49, 1, 2, 3, 4, 5, 6, 7, 8, 0x18, 0x2a]);
  assert.equal(I.leggiFeed(feed, () => {}), 42);
  // troncato
  assert.throws(() => I.leggiFeed(Uint8Array.from([0x0a, 0x05, 0x18]), () => {}), /troncato/);
  assert.throws(() => new I.Lettore(Uint8Array.from([0xff, 0xff])).varint(), /troncato/);
  // gruppi (wire type 3): non gestiti, errore e non giro a vuoto
  assert.throws(() => I.leggiFeed(Uint8Array.from([0x0b]), () => {}), /wire type/);
});

// ---------------------------------------------------------------------------------------
// I tre endpoint.

test("v=mezzi: forma, linee, ritardi per corsa e vettura, intestazioni", async () => {
  const r = await chiedi("/api/vivo?v=mezzi");
  assert.equal(r.stato, 200);
  assert.equal(r.h["content-type"], "application/json; charset=utf-8");
  assert.equal(r.h["x-content-type-options"], "nosniff");
  assert.equal(r.h["cache-control"], "public, max-age=10, s-maxage=20, stale-while-revalidate=20");
  assert.equal(Number(r.h["content-length"]), Buffer.byteLength(r.testo));
  const { t, agg, m, vecchio } = r.json;
  assert.equal(t, T_FEED);
  assert.equal(agg, T_FEED + 30);
  assert.equal(vecchio, undefined);

  const tutti = I.decodificaPosizioni(PB.posizioni).mezzi;
  assert.equal(m.length, tutti.filter((x) => x.linea).length, "esclusi solo i mezzi senza linea");
  assert.ok(m.length < tutti.length);
  for (const x of m) {
    assert.equal(x.length, 11);
    const [linea, dir, lat, lon, bea, ts, palina, rit, vett, stato, seq] = x;
    assert.ok(typeof linea === "string" && linea.length > 0);
    assert.ok([0, 1, -1].includes(dir));
    assert.ok(Number.isInteger(lat) && lat > 4100000 && lat < 4250000, "lat*1e5 intera, Lazio");
    assert.ok(Number.isInteger(lon) && lon > 1150000 && lon < 1350000);
    assert.ok(Number.isInteger(bea) && bea >= -1 && bea < 360);
    assert.ok(Number.isInteger(ts) && ts > 1.7e9);
    assert.equal(typeof palina, "string");
    assert.ok(rit === null || Number.isInteger(rit));
    assert.ok(typeof vett === "string" && vett.length > 0);
    assert.ok([0, 1, 2].includes(stato));
    assert.ok(Number.isInteger(seq));
  }
  assert.ok(m.some((x) => x[4] >= 0), "c'e' almeno un bearing");
  assert.ok(m.some((x) => x[9] === 1), "c'e' almeno un mezzo fermo");

  // Il ritardo e' quello della corsa con la stessa vettura (stessa corsa su due mezzi).
  const corse = I.decodificaCorse(PB.corse).corse;
  const perCorsa = new Map();
  for (const x of tutti) if (x.linea) perCorsa.set(x.corsa, (perCorsa.get(x.corsa) || []).concat(x));
  const doppie = [...perCorsa.values()].filter((l) => l.length > 1);
  assert.ok(doppie.length > 0, "le fixture hanno una corsa su due mezzi");
  for (const coppia of doppie) {
    for (const mz of coppia) {
      const c = corse.find((k) => k.corsa === mz.corsa && k.vettura === mz.vettura);
      const riga = m.find((x) => x[8] === mz.vettura && x[0] === mz.linea);
      assert.equal(riga[7], c ? c.ritardo : null);
    }
  }
  // e per tutti gli altri coincide col delay della corsa
  for (const x of tutti) {
    if (!x.linea) continue;
    const c = corse.find((k) => k.corsa === x.corsa && k.vettura === x.vettura);
    if (c) assert.equal(m.find((r) => r[8] === x.vettura)[7], c.ritardo);
  }
});

test("v=mezzi: se le corse non arrivano, posizioni con ritardo null", async () => {
  fonte.corse = () => new Response("", { status: 502 });
  const r = await chiedi("/api/vivo?v=mezzi");
  assert.equal(r.stato, 200);
  assert.ok(r.json.m.length > 0);
  assert.ok(r.json.m.every((x) => x[7] === null));
});

test("v=fermata: arrivi dei prossimi 90 minuti alle paline chieste, in ordine", async () => {
  const corse = I.decodificaCorse(PB.corse).corse;
  // le due paline con piu' passaggi nelle fixture
  const n = new Map();
  for (const c of corse) for (const f of c.fermate) n.set(f.palina, (n.get(f.palina) || 0) + 1);
  const paline = [...n.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map((x) => x[0]);

  const r = await chiedi("/api/vivo?v=fermata&p=" + paline.join(",") + ",99999999");
  assert.equal(r.stato, 200);
  assert.equal(r.json.t, I.decodificaCorse(PB.corse).t);
  const a = r.json.a;
  assert.ok(a.length > 0);
  const ora = T_FEED + 30;
  let prima = 0;
  for (const x of a) {
    assert.equal(x.length, 8);
    const [palina, linea, dir, arrivo, rit, vett, ini, data] = x;
    assert.ok(Number.isInteger(ini) && ini >= -1 && ini < 48 * 60);
    assert.ok(data === "" || /^\d{8}$/.test(data));
    assert.ok(paline.includes(palina));
    assert.ok(linea.length > 0 && [0, 1, -1].includes(dir));
    assert.ok(arrivo >= ora - 60 && arrivo <= ora + 5400);
    assert.ok(arrivo >= prima, "ordinati per arrivo");
    prima = arrivo;
    assert.ok(rit === null || Number.isInteger(rit));
    assert.equal(typeof vett, "string");
  }
  // atteso calcolato a parte dalle fixture
  const atteso = [];
  for (const c of corse) for (const f of c.fermate) {
    if (!paline.includes(f.palina) || f.rel === 1) continue;
    const t = f.arrivo && f.arrivo.ora !== null ? f.arrivo.ora : f.partenza && f.partenza.ora;
    if (t !== null && t !== undefined && t >= ora - 60 && t <= ora + 5400) atteso.push(t);
  }
  assert.deepEqual(a.map((x) => x[3]), atteso.sort((x, y) => x - y));

  // fuori finestra: tre ore dopo non c'e' piu' niente
  adesso += 3 * 3600 * 1000;
  I.azzera();
  const dopo = await chiedi("/api/vivo?v=fermata&p=" + paline[0]);
  assert.deepEqual(dopo.json.a, []);
});

test("v=fermata con l=: corse delle linee chieste che non hanno piu' davanti le paline", async () => {
  const corse = I.decodificaCorse(PB.corse).corse;
  assert.ok(corse.filter((c) => /^\d{1,2}:\d{2}:\d{2}$/.test(c.inizio)).length > corse.length * 0.9, "le fixture hanno start_time");
  // una palina della linea con piu' corse: le corse che la hanno ancora davanti arrivano, le altre sono passate
  const perLinea = new Map();
  for (const c of corse) perLinea.set(c.linea, (perLinea.get(c.linea) || 0) + 1);
  const linea = [...perLinea.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const sue = corse.filter((c) => c.linea === linea && c.fermate.length);
  const conta = new Map();
  for (const c of sue) for (const f of c.fermate) conta.set(f.palina, (conta.get(f.palina) || 0) + 1);
  const palina = [...conta.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const r = await chiedi("/api/vivo?v=fermata&p=" + palina + "&l=" + linea + ",ZZZ");
  assert.equal(r.stato, 200);
  const attese = sue.filter((c) => !c.fermate.some((f) => f.palina === palina) && /^\d/.test(c.inizio) && /^\d{8}$/.test(c.data));
  assert.ok(attese.length > 0, "nelle fixture qualche corsa ha gia' passato la palina");
  assert.equal(r.json.x.length, attese.length);
  for (const x of r.json.x) {
    assert.equal(x.length, 4);
    assert.equal(x[0], linea);
    assert.ok([0, 1, -1].includes(x[1]) && Number.isInteger(x[2]) && x[2] >= 0 && /^\d{8}$/.test(x[3]));
  }
  // l'inizio di una corsa con arrivo coincide con lo start_time del feed
  const a0 = r.json.a.find((x) => x[1] === linea);
  if (a0) assert.ok(sue.some((c) => c.inizio.slice(0, 5) === String(Math.floor(a0[6] / 60)).padStart(2, "0") + ":" + String(a0[6] % 60).padStart(2, "0")));
  // senza l= niente x; l= non valido o troppe linee: 400
  assert.equal((await chiedi("/api/vivo?v=fermata&p=" + palina)).json.x, undefined);
  assert.equal((await chiedi("/api/vivo?v=fermata&p=" + palina + "&l=<b>")).stato, 400);
  assert.equal((await chiedi("/api/vivo?v=fermata&p=" + palina + "&l=" + Array.from({ length: 61 }, (_, i) => "L" + i).join(","))).stato, 400);
});

test("fonte: con il 404 sull'indirizzo diretto si riprova lo storico; mezzi e corse si chiedono insieme", async () => {
  const visti = [];
  let inVolo = 0, picco = 0;
  globalThis.fetch = async (url) => {
    visti.push(url);
    if (url.startsWith(I.FONTE)) return new Response("", { status: 404 });
    inVolo++; picco = Math.max(picco, inVolo);
    await new Promise((r) => setTimeout(r, 5));
    inVolo--;
    const nome = Object.keys(I.FEED).find((k) => url === I.FONTE_STORICA + I.FEED[k]);
    return new Response(PB[nome]);
  };
  const r = await chiedi("/api/vivo?v=mezzi");
  assert.equal(r.stato, 200);
  assert.ok(r.json.m.some((x) => x[7] !== null), "ritardi presenti: le corse sono arrivate");
  assert.ok(visti.includes(I.FONTE_STORICA + I.FEED.posizioni) && visti.includes(I.FONTE_STORICA + I.FEED.corse));
  assert.equal(picco, 2, "i due feed in parallelo");
});

test("v=avvisi: solo gli attivi, con nomi degli enum e testi in italiano", async () => {
  const r = await chiedi("/api/vivo?v=avvisi");
  assert.equal(r.stato, 200);
  const grezzi = I.decodificaAvvisi(PB.avvisi).avvisi;
  assert.equal(r.json.a.length, grezzi.length, "nelle fixture sono tutti attivi");
  for (const x of r.json.a) {
    assert.deepEqual(Object.keys(x), ["id", "linee", "paline", "da", "a", "causa", "effetto", "titolo", "testo"]);
    assert.ok(Array.isArray(x.linee) && Array.isArray(x.paline));
    assert.ok(x.da === null || x.da <= T_FEED + 30);
    assert.ok(x.a === null || x.a > T_FEED + 30);
    assert.ok(x.causa === null || /^[A-Z_]+$/.test(x.causa));
    assert.ok(x.effetto === null || /^[A-Z_]+$/.test(x.effetto));
    assert.equal(typeof x.titolo, "string");
  }
  assert.ok(r.json.a.some((x) => x.effetto === "DETOUR"));

  // dopo la fine di tutti i periodi non resta niente
  const fine = Math.max(...grezzi.flatMap((x) => x.periodi.map((p) => p.a)));
  adesso = (fine + 1) * 1000;
  I.azzera();
  const dopo = await chiedi("/api/vivo?v=avvisi");
  assert.deepEqual(dopo.json.a, []);
  // prima dell'inizio, idem
  const inizio = Math.min(...grezzi.flatMap((x) => x.periodi.map((p) => p.da)));
  adesso = (inizio - 1) * 1000;
  I.azzera();
  assert.deepEqual((await chiedi("/api/vivo?v=avvisi")).json.a, []);
});

// ---------------------------------------------------------------------------------------
// Copia in memoria.

test("cache: 20 s per feed, una sola richiesta in volo", async () => {
  await chiedi("/api/vivo?v=mezzi");
  assert.equal(conta("posizioni"), 1);
  assert.equal(conta("corse"), 1);
  adesso += 19000;
  await chiedi("/api/vivo?v=mezzi");
  await chiedi("/api/vivo?v=fermata&p=70101");
  assert.equal(conta("posizioni"), 1);
  assert.equal(conta("corse"), 1);
  adesso += 2000;                                       // 21 s: si rinnova
  await chiedi("/api/vivo?v=mezzi");
  assert.equal(conta("posizioni"), 2);

  // dieci richieste insieme mentre la fonte e' lenta: una sola chiamata
  I.azzera();
  chiamate = [];
  let libera;
  const cancello = new Promise((ok) => { libera = ok; });
  fonte.avvisi = async () => { await cancello; return new Response(PB.avvisi); };
  const tutte = Promise.all(Array.from({ length: 10 }, () => chiedi("/api/vivo?v=avvisi")));
  await new Promise((ok) => setImmediate(ok));
  libera();
  const ris = await tutte;
  assert.equal(conta("avvisi"), 1);
  assert.ok(ris.every((x) => x.stato === 200 && x.json.a.length > 0));
});

// ---------------------------------------------------------------------------------------
// Errori.

test("fonte giu': copia vecchia sotto 5 min con vecchio:true, poi 503", async () => {
  assert.equal((await chiedi("/api/vivo?v=avvisi")).stato, 200);
  fonte.avvisi = () => { throw new DOMException("scaduto", "TimeoutError"); };

  adesso += 60000;                                      // 1 min dopo
  let r = await chiedi("/api/vivo?v=avvisi");
  assert.equal(r.stato, 200);
  assert.equal(r.json.vecchio, true);
  assert.ok(r.json.a.length > 0);
  assert.equal(conta("avvisi"), 2);

  adesso += 5000;                                       // entro 10 s dall'errore: non si richiama
  r = await chiedi("/api/vivo?v=avvisi");
  assert.equal(r.json.vecchio, true);
  assert.equal(conta("avvisi"), 2);

  adesso += 5 * 60000;                                  // oltre 5 min
  r = await chiedi("/api/vivo?v=avvisi");
  assert.equal(r.stato, 503);
  assert.equal(r.json.errore, "la fonte non risponde");
  assert.equal(r.h["cache-control"], "no-store");

  fonte.avvisi = () => new Response(PB.avvisi);          // la fonte torna
  adesso += 11000;
  r = await chiedi("/api/vivo?v=avvisi");
  assert.equal(r.stato, 200);
  assert.equal(r.json.vecchio, undefined);
});

test("fonte giu' senza copia: 503 con errore, anche per HTTP 500 e protobuf rotto", async () => {
  fonte.posizioni = () => new Response("no", { status: 500 });
  let r = await chiedi("/api/vivo?v=mezzi");
  assert.equal(r.stato, 503);
  assert.equal(r.json.errore, "la fonte risponde 500");

  I.azzera();
  fonte.posizioni = () => new Response(Uint8Array.from([0x0a, 0x7f, 0x18]));
  r = await chiedi("/api/vivo?v=mezzi");
  assert.equal(r.stato, 503);
  assert.match(r.json.errore, /troncato/);

  I.azzera();
  fonte.corse = () => { throw new TypeError("fetch failed"); };
  r = await chiedi("/api/vivo?v=fermata&p=70101");
  assert.equal(r.stato, 503);
});

test("parametri cattivi: 400; metodi diversi da GET/HEAD: 405", async () => {
  const cattivi = [
    "/api/vivo",
    "/api/vivo?v=tutto",
    "/api/vivo?v=fermata",
    "/api/vivo?v=fermata&p=",
    "/api/vivo?v=fermata&p=7010%201",
    "/api/vivo?v=fermata&p=70101,<script>",
    "/api/vivo?v=fermata&p=" + "1".repeat(21),
    "/api/vivo?v=fermata&p=" + Array.from({ length: 41 }, (_, i) => 70000 + i).join(","),
    "/api/vivo?v=mezzi&x=123",                 // parametro inventato: bucherebbe la cache del CDN
    "/api/vivo?v=mezzi&g=1&g=2",               // parametro doppio
    "/api/vivo?v=mezzi&g=abc",                 // g solo cifre
    "/api/vivo?v=mezzi&v=avvisi",
  ];
  for (const u of cattivi) {
    const r = await chiedi(u);
    assert.equal(r.stato, 400, u);
    assert.equal(typeof r.json.errore, "string");
    assert.equal(r.h["cache-control"], "no-store");
  }
  assert.equal(chiamate.length, 0, "nessuna chiamata alla fonte per parametri cattivi");
  // 40 paline (con doppioni) passano
  const ok = await chiedi("/api/vivo?v=fermata&p=" + Array.from({ length: 40 }, (_, i) => 70000 + i).join(",") + ",70000");
  assert.equal(ok.stato, 200);

  for (const m of ["POST", "PUT", "DELETE", "OPTIONS"]) {
    const r = await chiedi("/api/vivo?v=mezzi", m);
    assert.equal(r.stato, 405);
    assert.equal(r.h.allow, "GET, HEAD");
  }
  const h = await chiedi("/api/vivo?v=avvisi", "HEAD");
  assert.equal(h.stato, 200);
  assert.equal(h.testo, null);
  assert.ok(Number(h.h["content-length"]) > 0);
});

test("parametri del sito (v, p, l, g) passano", async () => {
  assert.equal((await chiedi("/api/vivo?v=mezzi&g=176400000")).stato, 200);
  assert.equal((await chiedi("/api/vivo?v=fermata&p=70101&l=64&g=176400000")).stato, 200);
});

test("fonte: un corpo senza Content-Length oltre il tetto si interrompe prima di finire", async () => {
  let letti = 0;
  const pezzo = new Uint8Array(1024 * 1024);
  fonte.posizioni = () => new Response(new ReadableStream({
    pull(c) { letti++; if (letti > 40) c.close(); else c.enqueue(pezzo); },
  }));
  const r = await chiedi("/api/vivo?v=mezzi");
  assert.equal(r.stato, 503);
  assert.match(r.json.errore, /troppo grande/);
  assert.ok(letti < 30, "letti " + letti + " MB");
});
