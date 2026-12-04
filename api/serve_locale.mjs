// Server per le prove in locale: serve una cartella statica e instrada /api/vivo e
// /api/pronto-soccorso alle due funzioni, cosi' il browser vede le stesse URL di Vercel.
//
//   node api/serve_locale.mjs dist 8787              # fonti vere (romamobilita.it, Power BI della Regione)
//   VIVO_FIXTURE=1 node api/serve_locale.mjs dist 8787  # fixture di api/fixture/, niente rete
//
// Con VIVO_FIXTURE=1 l'orologio di ogni funzione parte dall'ora delle sue fixture (piu' 30 s) e
// poi scorre: arrivi, avvisi e attese tornano sempre uguali, per prove ripetibili.
// Ascolta solo su 127.0.0.1. Non scrive log delle richieste.
import { createServer } from "node:http";
import { readFileSync, createReadStream, statSync } from "node:fs";
import { join, resolve, extname, sep, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { gunzipSync } from "node:zlib";

const require = createRequire(import.meta.url);
const vivo = require("./vivo.js");
const I = vivo._interni;
const prontoSoccorso = require("./pronto-soccorso.js");
const P = prontoSoccorso._interni;

const [, , cartellaArg, portaArg] = process.argv;
if (!cartellaArg) {
  console.error("uso: [VIVO_FIXTURE=1] node api/serve_locale.mjs <cartella statica> [porta]");
  process.exit(2);
}
const RADICE = resolve(cartellaArg);
const PORTA = Number(portaArg || 8787);

if (process.env.VIVO_FIXTURE === "1") {
  const fix = join(dirname(fileURLToPath(import.meta.url)), "fixture");
  const file = {
    [I.FONTE + I.FEED.posizioni]: "vehicle_positions.pb",
    [I.FONTE + I.FEED.corse]: "trip_updates.pb",
    [I.FONTE + I.FEED.avvisi]: "service_alerts.pb",
  };
  file[P.URL_MODELLO] = "ps_modelli.json";
  file[P.URL_QUERY] = "ps_querydata.json.gz";
  globalThis.fetch = async (url) => {
    if (!file[url]) return new Response("", { status: 404 });
    return new Response(readFileSync(join(fix, file[url])));
  };
  const t0 = I.decodificaPosizioni(readFileSync(join(fix, "vehicle_positions.pb"))).t;
  const d = P.decodificaDsr(JSON.parse(gunzipSync(readFileSync(join(fix, "ps_querydata.json.gz"))).toString("utf-8")));
  const tPs = Math.max(...Object.values(P.attese(d.colonne, d.righe)).map((x) => x.t));
  const partenza = Date.now();
  I.orologio(() => (t0 + 30) * 1000 + (Date.now() - partenza));
  P.orologio(() => (tPs + 30) * 1000 + (Date.now() - partenza));
}

const TIPI = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".geojson": "application/geo+json",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff",
  ".ttf": "font/ttf", ".pbf": "application/x-protobuf", ".pmtiles": "application/octet-stream",
  ".txt": "text/plain; charset=utf-8", ".xml": "application/xml", ".webmanifest": "application/manifest+json",
};

function statico(req, res, percorso) {
  let p;
  try { p = decodeURIComponent(percorso); } catch (e) { p = null; }
  const pieno = p === null ? null : resolve(RADICE, "." + p);
  if (!pieno || (pieno !== RADICE && !pieno.startsWith(RADICE + sep))) {
    res.statusCode = 400;
    return res.end("percorso non valido");
  }
  let file = pieno, st;
  try {
    st = statSync(file);
    if (st.isDirectory()) { file = join(file, "index.html"); st = statSync(file); }
  } catch (e) {
    try { file = pieno + ".html"; st = statSync(file); } catch (e2) {
      res.statusCode = 404;
      return res.end("non trovato");
    }
  }
  res.statusCode = 200;
  res.setHeader("Content-Type", TIPI[extname(file).toLowerCase()] || "application/octet-stream");
  res.setHeader("Content-Length", st.size);
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "HEAD") return res.end();
  createReadStream(file).pipe(res);
}

createServer((req, res) => {
  const u = new URL(req.url || "/", "http://locale");
  const funzione = u.pathname === "/api/vivo" ? vivo : u.pathname === "/api/pronto-soccorso" ? prontoSoccorso : null;
  if (funzione) {
    Promise.resolve(funzione(req, res)).catch(() => {
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    });
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.statusCode = 405;
    return res.end();
  }
  statico(req, res, u.pathname);
}).listen(PORTA, "127.0.0.1", () => {
  const modo = process.env.VIVO_FIXTURE === "1" ? "fixture" : "fonti vere";
  console.log(`http://127.0.0.1:${PORTA}/  (statico: ${RADICE}; /api/vivo e /api/pronto-soccorso: ${modo})`);
});
