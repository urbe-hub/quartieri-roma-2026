// Test del ponte dei pronto soccorso:  cd api && node --test
//
// Usano le fixture di api/fixture/ (le risposte vere del report Power BI della Regione del
// 2 dicembre 2026, vedi fixture_pronto_soccorso.py) e un fetch finto: nessuna rete. Il lettore
// DSR si confronta con ps_righe.json.gz, scritto dal lettore Python di quello script.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const handler = require("./pronto-soccorso.js");
const I = handler._interni;

const QUI = dirname(fileURLToPath(import.meta.url));
const FIX = join(QUI, "fixture");
const MODELLI = JSON.parse(readFileSync(join(FIX, "ps_modelli.json"), "utf-8"));
const QUERYDATA_GZ = readFileSync(join(FIX, "ps_querydata.json.gz"));
const QUERYDATA = JSON.parse(gunzipSync(QUERYDATA_GZ).toString("utf-8"));
const RIGHE_RIF = JSON.parse(gunzipSync(readFileSync(join(FIX, "ps_righe.json.gz"))).toString("utf-8"));
const COLORI = ["ROSSO", "ARANCIONE", "AZZURRO", "VERDE", "BIANCO"];

function graficoTabella(mae) {
  for (const s of mae.exploration.sections) {
    for (const vc of s.visualContainers) {
      const c = JSON.parse(vc.config);
      if (c.singleVisual && c.singleVisual.visualType === "tableEx") return c;
    }
  }
  return null;
}

const oggetti = ({ colonne, righe }) => righe.map((r) => Object.fromEntries(colonne.map((c, i) => [c, r[i]])));

// ---------------------------------------------------------------------------------------
// Modello, query e corpo della richiesta.

test("query uguale a quella del grafico tabella del report", () => {
  assert.deepEqual(I.QUERY, graficoTabella(MODELLI).singleVisual.prototypeQuery);
});

test("modello: id, db, report e grafico dal passo A", () => {
  assert.deepEqual(I.leggiModello(MODELLI), {
    id: 2250073,
    db: "715726c4-74ab-4532-887b-7e92eb0129eb",
    report: "f02596eb-ab36-4254-85ee-1a99c369adc4",
    grafico: "17651aa2e2e0009da0e5",
  });
  const senza = structuredClone(MODELLI);
  senza.exploration.sections[0].visualContainers = [{ config: JSON.stringify({ name: "x", singleVisual: { visualType: "slicer" } }) }];
  assert.throws(() => I.leggiModello(senza), /cambiato/);
  assert.throws(() => I.leggiModello({}), /cambiato/);
});

test("corpo della query: modello, report, grafico, 22 colonne", () => {
  const corpo = I.corpoQuery(I.leggiModello(MODELLI));
  assert.equal(corpo.modelId, 2250073);
  const q = corpo.queries[0];
  assert.deepEqual(q.ApplicationContext, {
    DatasetId: "715726c4-74ab-4532-887b-7e92eb0129eb",
    Sources: [{ ReportId: "f02596eb-ab36-4254-85ee-1a99c369adc4", VisualId: "17651aa2e2e0009da0e5" }],
  });
  const cmd = q.Query.Commands[0].SemanticQueryDataShapeCommand;
  assert.deepEqual(cmd.Query, I.QUERY);
  assert.deepEqual(cmd.Binding.Primary.Groupings[0].Projections, Array.from({ length: 22 }, (_, i) => i));
  assert.equal(cmd.Binding.DataReduction.Primary.Window.Count, 500);
});

// ---------------------------------------------------------------------------------------
// Lettore DSR.

test("decoder DSR uguale al lettore Python sulle fixture", () => {
  const d = I.decodificaDsr(QUERYDATA);
  assert.equal(d.righe.length, 50);
  assert.deepEqual(oggetti(d), RIGHE_RIF);
  for (const x of oggetti(d)) {
    assert.equal(x.TOT_ATT, COLORI.reduce((s, c) => s + x[c + "_ATT"], 0) + x.NONESEG_ATT);
    assert.equal(x.TOT_TRATT, COLORI.reduce((s, c) => s + x[c + "_TRATT"], 0) + x.NONESEG_TRATT);
  }
});

test("decoder DSR: valori ripetuti (R), nulli (Ø), dizionari", () => {
  // Schema in un ordine diverso dalla Select: le colonne si prendono per nome.
  const finta = { results: [{ result: { data: {
    descriptor: { Select: [
      { Value: "G0", Name: "prontoSoccorsoAffollamento.ISTITUTO" },
      { Value: "M0", Name: "Sum(prontoSoccorsoAffollamento.TOT_ATT)" },
      { Value: "G1", Name: "prontoSoccorsoAffollamento.DATA" },
    ] },
    dsr: { DS: [{
      PH: [{ DM0: [
        { S: [{ N: "G0", T: 1, DN: "D0" }, { N: "G1", T: 1, DN: "D1" }, { N: "M0", T: 3 }], C: [0, 0, 5] },
        { C: [1, 7], R: 2 },
        { R: 3, "Ø": 4 },
      ] }],
      ValueDicts: { D0: ["A", "B"], D1: ["01/12/2026 10:00"] },
    }] },
  } } }] };
  assert.deepEqual(I.decodificaDsr(finta), {
    colonne: ["ISTITUTO", "DATA", "TOT_ATT"],
    righe: [["A", "01/12/2026 10:00", 5], ["B", "01/12/2026 10:00", 7], ["B", "01/12/2026 10:00", null]],
  });
  assert.throws(() => I.decodificaDsr({ results: [] }), /cambiato/);
  assert.throws(() => I.decodificaDsr(null), /cambiato/);
});

// ---------------------------------------------------------------------------------------
// Ora di Roma.

test("ora di Roma: inverno, estate, testo storto", () => {
  assert.equal(I.oraDiRoma("02/12/2026 16:58"), Date.UTC(2026, 11, 2, 15, 58) / 1000);
  assert.equal(I.oraDiRoma("15/07/2026 10:00"), Date.UTC(2026, 6, 15, 8, 0) / 1000);
  // Il giorno del cambio: 29/03/2026 alle 03:30 e' gia' ora legale.
  assert.equal(I.oraDiRoma("29/03/2026 03:30"), Date.UTC(2026, 2, 29, 1, 30) / 1000);
  for (const storto of ["2026-12-02 16:58", "", null, undefined, "32/12/2026 16:58", "02/12/2026 25:00"]) {
    assert.equal(I.oraDiRoma(storto), null, String(storto));
  }
});

// ---------------------------------------------------------------------------------------
// Dalle righe alle attese.

test("attese: solo Roma, solo i 22 nomi, numeri del 2 dicembre", () => {
  const ps = I.attese(...Object.values(I.decodificaDsr(QUERYDATA)));
  assert.deepEqual(Object.keys(ps).sort(), Object.values(I.NOMI).sort());
  assert.equal(Object.keys(ps).length, 22);
  const se = ps["Ospedale Sant'Eugenio"];
  assert.equal(se.att, 12);
  assert.equal(se.t, I.oraDiRoma(RIGHE_RIF.find((x) => x.ISTITUTO === "Sant'Eugenio").DATA));
  for (const [nome, v] of Object.entries(ps)) {
    assert.equal(v.cod.length, 6, nome);
    assert.equal(v.cod.reduce((s, n) => s + n, 0), v.att, nome);
    assert.ok(Number.isInteger(v.tratt) && Number.isInteger(v.t), nome);
  }
});

const COLONNE = ["COMUNE", "DATA", "ISTITUTO", "TOT_ATT", "TOT_TRATT", "NONESEG_ATT",
  "ROSSO_ATT", "ARANCIONE_ATT", "AZZURRO_ATT", "VERDE_ATT", "BIANCO_ATT"];

test("attese: righe sporche", () => {
  const righe = [
    ["Roma", "02/12/2026 16:50", "Sant'Eugenio", 9, 9, 0, 0, 9, 0, 0, 0],   // piu' vecchia: perde
    ["Roma", "02/12/2026 16:58", "Sant'Eugenio", 3, 4, 0, 0, 1, 1, 1, 0],
    ["Roma", "boh", "Cristo Re", 1, 1, 0, 0, 0, 1, 0, 0],                  // ora illeggibile
    ["Roma", "02/12/2026 16:58", "Oftalmico", null, 1, 0, 0, 0, 0, 0, 0],   // conteggio nullo
    ["Roma", "02/12/2026 16:58", "Sant'Andrea", 2, 1, 0, null, 0, 2, 0, 0], // colore nullo
    ["Civitavecchia", "02/12/2026 16:58", "Aurelia Hospital", 1, 1, 0, 0, 0, 1, 0, 0],
    ["Roma", "02/12/2026 16:58", "Ospedale Nuovo", 1, 1, 0, 0, 0, 1, 0, 0], // non in tabella
    [" ROMA ", "02/12/2026 16:57", "Cristo Re", 2, 5, 1, 0, 0, 1, 0, 0],
    ["Roma", "02/12/2026 16:58", "Santo Spirito", 12, 3, 0, 0, 2, 8, 0, 0], // codici che non fanno il totale
  ];
  assert.deepEqual(I.attese(COLONNE, righe), {
    "Ospedale Sant'Eugenio": { t: Date.UTC(2026, 11, 2, 15, 58) / 1000, att: 3, cod: [0, 1, 1, 1, 0, 0], tratt: 4 },
    "Ospedale Cristo Re": { t: Date.UTC(2026, 11, 2, 15, 57) / 1000, att: 2, cod: [0, 0, 1, 0, 0, 1], tratt: 5 },
  });
});

test("attese: colonna mancante", () => {
  const senza = COLONNE.filter((c) => c !== "TOT_TRATT");
  assert.throws(() => I.attese(senza, []), /cambiato/);
});

test("tabella dei nomi contro la mappa", () => {
  const servizi = JSON.parse(readFileSync(join(QUI, "..", "data", "servizi", "servizi.json"), "utf-8"));
  const nomi = new Set(servizi.p.filter((p) => /^pronto_soccorso/.test(servizi.c[p[0]])).map((p) => p[1]));
  assert.equal(nomi.size, 22);
  assert.deepEqual(new Set(Object.values(I.NOMI)), nomi);
  assert.equal(Object.keys(I.NOMI).length, 22);
});

// ---------------------------------------------------------------------------------------
// Rete, cache e risposta: orologio e fetch finti.

let adesso;
let chiamate;        // [{ passo: "A" | "B", url, opz }]
let fonte;           // passo -> funzione che restituisce una Response (o lancia)
const fetchVero = globalThis.fetch;
const T_DATI = I.oraDiRoma("02/12/2026 16:58");   // il dato piu' recente delle fixture

beforeEach(() => {
  I.azzera();
  adesso = (T_DATI + 30) * 1000;
  I.orologio(() => adesso);
  chiamate = [];
  fonte = {
    A: () => new Response(JSON.stringify(MODELLI)),
    B: () => new Response(QUERYDATA_GZ),          // gzip senza Content-Encoding, come lo manda Power BI
  };
  globalThis.fetch = async (url, opz) => {
    const passo = url === I.URL_MODELLO ? "A" : url === I.URL_QUERY ? "B" : null;
    if (!passo) throw new Error("url inattesa: " + url);
    chiamate.push({ passo, url, opz });
    return fonte[passo]();
  };
});

afterEach(() => {
  globalThis.fetch = fetchVero;
  I.orologio(null);
  I.azzera();
});

async function chiedi(url = "/api/pronto-soccorso", method = "GET") {
  const res = {
    statusCode: 0, headers: {}, corpo: null,
    setHeader(k, v) { this.headers[k.toLowerCase()] = String(v); },
    end(b) { this.corpo = b === undefined ? null : b; },
  };
  await handler({ method, url }, res);
  return { stato: res.statusCode, h: res.headers, testo: res.corpo, json: res.corpo ? JSON.parse(res.corpo) : null };
}

const conta = (passo) => chiamate.filter((c) => c.passo === passo).length;

test("risposta: forma, 22 pronto soccorso, intestazioni", async () => {
  const r = await chiedi();
  assert.equal(r.stato, 200);
  assert.equal(r.h["content-type"], "application/json; charset=utf-8");
  assert.equal(r.h["x-content-type-options"], "nosniff");
  assert.equal(r.h["cache-control"], "public, max-age=30, s-maxage=60, stale-while-revalidate=60");
  assert.equal(r.json.agg, Math.floor(adesso / 1000));
  assert.equal(Object.keys(r.json.ps).length, 22);
  assert.equal(r.json.ps["Ospedale Sant'Eugenio"].att, 12);
  assert.ok(!("vecchio" in r.json));
});

test("richieste verso Power BI", async () => {
  await chiedi();
  const [a, b] = chiamate;
  assert.equal(a.passo, "A");
  assert.equal(a.opz.method, "GET");
  assert.equal(a.opz.headers["X-PowerBI-ResourceKey"], "7912cef6-a620-4e18-af0d-771dcb9d5a42");
  assert.ok(a.opz.signal, "serve il timeout");
  assert.equal(b.passo, "B");
  assert.equal(b.opz.method, "POST");
  assert.equal(b.opz.headers["X-PowerBI-ResourceKey"], "7912cef6-a620-4e18-af0d-771dcb9d5a42");
  assert.equal(b.opz.headers["Content-Type"], "application/json;charset=UTF-8");
  assert.deepEqual(JSON.parse(b.opz.body), I.corpoQuery(I.leggiModello(MODELLI)));
  assert.ok(b.opz.signal, "serve il timeout");
});

test("gzip e testo semplice", async () => {
  const compresso = (await chiedi()).json;
  I.azzera();
  fonte.B = () => new Response(JSON.stringify(QUERYDATA));
  assert.deepEqual((await chiedi()).json, compresso);
});

test("cache: 60 s, una sola richiesta in volo, modello tenuto 6 ore", async () => {
  const [r1, r2] = await Promise.all([chiedi(), chiedi()]);
  assert.equal(r1.stato, 200);
  assert.equal(r2.stato, 200);
  assert.equal(conta("A"), 1);
  assert.equal(conta("B"), 1);
  adesso += 59000;
  await chiedi();
  assert.equal(conta("B"), 1);
  adesso += 2000;
  await chiedi();
  assert.equal(conta("B"), 2);
  assert.equal(conta("A"), 1);
  adesso += 6 * 3600 * 1000;
  await chiedi();
  assert.equal(conta("A"), 2);
  assert.equal(conta("B"), 3);
});

test("passo B fallito: il modello si richiede", async () => {
  await chiedi();
  adesso += 61000;
  fonte.B = () => new Response("no", { status: 400 });
  const r = await chiedi();
  assert.equal(r.stato, 200);
  assert.equal(r.json.vecchio, true);
  assert.equal(conta("A"), 1);
  adesso += 11000;
  fonte.B = () => new Response(QUERYDATA_GZ);
  const r2 = await chiedi();
  assert.ok(!("vecchio" in r2.json));
  assert.equal(conta("A"), 2);
  assert.equal(conta("B"), 3);
});

test("fonte giu': copia vecchia sotto 5 min con vecchio:true, poi 503", async () => {
  const t0 = adesso;
  await chiedi();
  fonte.A = fonte.B = () => { throw new TypeError("fetch failed"); };
  adesso = t0 + 61000;
  let r = await chiedi();
  assert.equal(r.stato, 200);
  assert.equal(r.json.vecchio, true);
  assert.equal(Object.keys(r.json.ps).length, 22);
  adesso = t0 + 299000;
  r = await chiedi();
  assert.equal(r.json.vecchio, true);
  adesso = t0 + 301000;
  r = await chiedi();
  assert.equal(r.stato, 503);
  assert.equal(r.h["cache-control"], "no-store");
  assert.ok(r.json.errore);
});

test("fonte giu' senza copia: 503 con il motivo", async () => {
  const casi = [
    [() => { fonte.A = () => { throw new DOMException("tempo scaduto", "TimeoutError"); }; }, "la fonte non risponde"],
    [() => { fonte.B = () => new Response("", { status: 500 }); }, "la fonte risponde 500"],
    [() => { fonte.B = () => new Response("<html>"); }, "risposta non valida"],
    [() => {
      const rotta = structuredClone(QUERYDATA);
      const sel = rotta.results[0].result.data.descriptor.Select;
      sel.splice(sel.findIndex((s) => s.Name.includes("TOT_TRATT") && !s.Name.includes("NONESEG")), 1);
      fonte.B = () => new Response(JSON.stringify(rotta));
    }, "il report e' cambiato"],
  ];
  for (const [prepara, motivo] of casi) {
    I.azzera();
    fonte.A = () => new Response(JSON.stringify(MODELLI));
    fonte.B = () => new Response(QUERYDATA_GZ);
    prepara();
    const r = await chiedi();
    assert.equal(r.stato, 503, motivo);
    assert.deepEqual(r.json, { errore: motivo });
    assert.equal(r.h["cache-control"], "no-store");
  }
});

test("metodi e parametri", async () => {
  const p = await chiedi("/api/pronto-soccorso", "POST");
  assert.equal(p.stato, 405);
  assert.equal(p.h.allow, "GET, HEAD");
  const h = await chiedi("/api/pronto-soccorso", "HEAD");
  assert.equal(h.stato, 200);
  assert.equal(h.testo, null);
  const g = await chiedi("/api/pronto-soccorso?g=123&x=1");
  assert.equal(g.stato, 200);
  assert.equal(Object.keys(g.json.ps).length, 22);
});
