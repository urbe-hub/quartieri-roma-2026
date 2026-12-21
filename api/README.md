# Ponte dei mezzi dal vivo (`/api/vivo`)

Funzione Vercel (Node 20+, zero dipendenze) che legge i tre feed GTFS-RT di Roma Servizi per la
Mobilità e li restituisce in JSON alla lente Trasporti, dallo stesso dominio del sito
(`connect-src 'self'`). Sorgente: `api/vivo.js`; `build.py` la copia in `dist/api/vivo.js`
(solo quel file: test, fixture e server locale restano fuori dal bundle).

Fonte: `romamobilita.it/wp-content/uploads/shared/rome_rtgtfs_{vehicle_positions,trip_updates,service_alerts}_feed.pb`,
rifatti ogni ~30 s, senza chiave. L'indirizzo storico `sites/default/files/` oggi risponde con un 301
verso questo: il ponte va diretto (un giro in meno a ogni rinnovo) e torna allo storico solo se il
diretto dà 404.
Metro, treni e Cotral non sono tracciati.

## Contratto

Sempre `GET /api/vivo?v=...`. La lente aggiunge `&g=<agg diviso 10, intero>` a ogni richiesta: senza, il browser terrebbe la stessa copia per decine di secondi (`max-age` più `stale-while-revalidate`); con lo stesso `g` per tutti, la copia della CDN resta comune. Un parametro che il ponte non conosce, o ripetuto, dà 400: un cache-buster inventato invocherebbe la funzione a ogni richiesta. In ogni risposta buona: `t` = timestamp dell'header del feed
(epoch s), `agg` = ora del server quando ha fatto la risposta (epoch s). Se la fonte non
risponde e si serve l'ultima copia buona (meno di 5 min), c'è anche `"vecchio": true`;
altrimenti la chiave manca.

### `v=mezzi`

```json
{"t":1795546630,"agg":1795546663,"m":[
  ["64",0,4190148,1249944,-1,1795546576,"77366",80,"3781",1,1]
]}
```

Ogni riga di `m`, in ordine:

| # | campo | note |
|---|---|---|
| 0 | linea | `route_id`, uguale all'id di linea dei file della lente (`"64"`, `"8"`, `"n201"`) |
| 1 | direzione | `direction_id`: 0, 1, oppure -1 se manca |
| 2 | lat × 1e5 | intero (`4190148` = 41.90148) |
| 3 | lon × 1e5 | intero |
| 4 | bearing | gradi interi 0-359, -1 se manca (oggi c'è nel 18% dei mezzi) |
| 5 | ts posizione | epoch s della posizione (di solito 30-90 s prima di `agg`) |
| 6 | palina | `stop_id` della prossima fermata (o di quella dove sta fermo) |
| 7 | ritardo | secondi, negativo = in anticipo; `null` se non c'è. È il ritardo della corsa (`TripUpdate.delay`) con lo stesso `trip_id` e la stessa vettura |
| 8 | vettura | numero vettura (`vehicle.label`, se manca `vehicle.id`) |
| 9 | stato | 0 in arrivo, 1 fermo alla palina, 2 in transito verso la palina |
| 10 | seq | `current_stop_sequence`: posizione della palina nella corsa |

Esclusi i mezzi senza linea. Se il feed delle corse non arriva, le posizioni escono lo stesso
con ritardo `null`. Peso oggi (24/11, sera): circa 1.230 mezzi, 79 KB, 25 KB in gzip, 19 KB in brotli.

### `v=fermata&p=70101,70102&l=64,40`

Fino a 40 paline, separate da virgola, solo lettere, cifre e `-` (max 20 caratteri l'una).
`l` (facoltativo): le linee della fermata, fino a 60, stesse regole.
Arrivi previsti fra 1 minuto fa e i prossimi 90 minuti, ordinati per arrivo:

```json
{"t":1795546630,"agg":1795546664,"a":[
  ["70042","30",0,1795546624,308,"0173",947,"20261125"]
],"x":[["64",1,931,"20261125"]]}
```

Riga di `a`: `[palina, linea, direzione (0|1|-1), arrivo (epoch s), ritardo_s o null, vettura,
inizio, data]`. `inizio` è la partenza della corsa (`start_time` del feed) in minuti dalla mezzanotte
del giorno di servizio `data` (`AAAAMMGG`, `start_date`), anche oltre 1440 per le corse della notte;
`-1` e `""` se il feed non li dà. È la partenza della corsa nei file della lente (il 25/11 tutte le
1.333 corse del feed la trovavano), quindi la lente riconosce la corsa esatta.

`x` (solo con `l`): le corse di quelle linee che nel feed non hanno più davanti nessuna delle paline
chieste, `[linea, direzione, inizio, data]`. Il feed elenca a ogni corsa le fermate che le restano:
una corsa che passa di qui e non le ha più è già passata, anche se il feed non ne ha dato l'arrivo.
La lente toglie dal tabellone la sua partenza programmata.
L'arrivo è `arrival.time` (se manca, `departure.time`); le fermate saltate (`SKIPPED`) non
ci sono. Arrivano solo le corse già in giro con un mezzo tracciato: gli orari programmati
restano quelli dei file della lente.

### `v=avvisi`

Solo gli avvisi attivi adesso:

```json
{"t":1795546501,"agg":1795546664,"a":[
  {"id":"39504","linee":["40","64"],"paline":[],"da":1767269100,"a":1806516000,
   "causa":"CONSTRUCTION","effetto":"DETOUR",
   "titolo":"PIAZZA VENEZIA: CANTIERI STAZIONE METRO C","testo":"In centro ..."}
]}
```

- `da` / `a`: il periodo attivo adesso (epoch s), `null` se aperto.
- `causa` / `effetto`: i nomi degli enum di GTFS-RT (`CONSTRUCTION`, `STRIKE`, `DETOUR`,
  `NO_SERVICE`, `MODIFIED_SERVICE`, `STOP_MOVED`, ...) o `null`; la lente li traduce.
- `titolo` / `testo`: la traduzione in italiano, altrimenti la prima; il testo può avere `\r\n`.

## Cache ed errori

- Ogni feed resta in memoria 20 s; una sola richiesta in volo per feed, chi arriva intanto
  aspetta quella. `v=mezzi` chiede posizioni e corse insieme, non una dopo l'altra. Risposte buone: `Cache-Control: public, max-age=10, s-maxage=20, stale-while-revalidate=20`.
- Verso la fonte: timeout 8 s, redirect seguiti. Dopo un errore non si richiama la fonte per 10 s.
- Fonte giù: ultima copia buona se ha meno di 5 min (`"vecchio": true`), altrimenti
  **503** `{"errore":"la fonte non risponde"}` (o il motivo: `la fonte risponde 500`, `protobuf troncato`).
- Parametri non validi: **400** `{"errore":"..."}`. Metodi diversi da GET e HEAD: **405** con `Allow: GET, HEAD`.
- Errori sempre con `Cache-Control: no-store`. Tutte le risposte: `Content-Type: application/json; charset=utf-8`,
  `X-Content-Type-Options: nosniff`.
- Nessun log delle richieste: né IP né user agent.

La lente: se riceve 503, o `vecchio` per più di qualche giro, dice che il dato dal vivo
manca e resta sugli orari programmati.

## Provare

```sh
node --test 'api/*.test.mjs'          # oppure: cd api && node --test
VIVO_FIXTURE=1 node api/serve_locale.mjs dist 8787   # fixture, niente rete, ripetibile
node api/serve_locale.mjs dist 8787                  # feed veri
curl -s 'http://127.0.0.1:8787/api/vivo?v=mezzi' | head -c 300
```

Su Node 22+ `node --test api/` non funziona (prende la cartella come modulo): serve il glob
o il `cd`. `serve_locale.mjs` ascolta solo su 127.0.0.1 e serve la cartella statica con le
stesse URL di Vercel.

Il test confronta il decoder con la libreria ufficiale `gtfs-realtime-bindings` tramite
`api/fixture/riferimento.json.gz`. Sui feed interi, se li hai:
`VIVO_PB_DIR=<cartella .pb> VIVO_RIF=<riferimento.json.gz> node --test 'api/*.test.mjs'`.

### Rifare le fixture

Le fixture (`api/fixture/*.pb`, circa 35 KB) sono i feed veri del 24/11/2026 19:48
ritagliati, byte per byte: linee 64, 451 e tram 8, due mezzi senza linea, tre con bearing,
le corse con due mezzi, 12 avvisi.

```sh
mkdir -p rt && for f in vehicle_positions trip_updates service_alerts; do
  curl -sL "https://romamobilita.it/sites/default/files/rome_rtgtfs_${f}_feed.pb" -o rt/$f.pb; done
node api/fixture/genera_fixture.mjs rt
python3 -m venv rt/v && rt/v/bin/pip install gtfs-realtime-bindings
rt/v/bin/python -I api/fixture/riferimento.py api/fixture api/fixture/riferimento.json.gz
```

Con fixture nuove i test sugli arrivi e sugli avvisi si adattano da soli (l'orologio parte
dall'ora dell'header delle fixture).

# Ponte dei pronto soccorso (`/api/pronto-soccorso`)

Funzione Vercel (Node 20+, zero dipendenze) che legge le persone in attesa nei pronto soccorso di Roma
e le restituisce in JSON alla scheda del servizio, dallo stesso dominio del sito (`connect-src 'self'`:
i visitatori non parlano con Microsoft). Sorgente: `api/pronto-soccorso.js`; `build.py` la copia in
`dist/api/pronto-soccorso.js` accanto a `vivo.js`.

Fonte: il report Power BI pubblico della Regione Lazio «Pronto Soccorso - Accessi in tempo reale»,
linkato da [salutelazio.it](https://salutelazio.it/it/servizi/emergenza) come «Pronto Soccorso in tempo
reale», aggiornato circa ogni minuto. È la versione viva del dataset CC BY 4.0
[«Pronto Soccorso - Accessi in tempo reale»](https://dati.lazio.it/dataset/pronto-soccorso-accessi-in-tempo-reale)
di dati.lazio.it, fermo al 31/07/2021: stesse colonne, codici di triage di oggi.

Il report non ha un'API documentata: il ponte fa le stesse due chiamate del browser che lo apre, sul
server `wabi-west-europe-f-primary-api.analysis.windows.net`, con la chiave del link pubblico
nell'header `X-PowerBI-ResourceKey`. Se la Regione cambia il report, la lettura si rompe: il ponte
risponde 503 e la scheda mostra solo il link alla Regione.

1. `GET /public/reports/<chiave>/modelsAndExploration`: id del modello, del dataset, del report e del
   grafico tabella (`tableEx`). Si tiene 6 ore, e si butta quando il passo 2 fallisce.
2. `POST /public/reports/querydata?synchronous=true`: la query del grafico tabella
   (tabella `prontoSoccorsoAffollamento`, una riga per pronto soccorso del Lazio). La risposta è nel
   formato compresso DSR, spesso in gzip anche senza chiederlo.

Del report si tengono solo le righe di Roma dei 22 pronto soccorso della mappa: una tabella nel ponte
abbina i nomi del report a quelli di `data/servizi/servizi.json` («Pol. Univ. Tor Vergata» → Policlinico
Tor Vergata). Il report non ha tempi di attesa: solo quante persone ci sono.

## Contratto

Sempre `GET /api/pronto-soccorso`. La scheda aggiunge `?g=<minuti da epoch>`, uguale per tutti nello
stesso minuto, così la copia della CDN resta comune; il ponte ignora i parametri.

```json
{"agg":1796227110,"ps":{
  "Ospedale Sant'Eugenio":{"t":1796227080,"att":12,"cod":[0,2,8,2,0,0],"tratt":25}
}}
```

- `agg`: ora del ponte quando ha fatto la risposta (epoch s). La scheda misura l'età del dato su
  questo orologio, non su quello del telefono.
- `ps`: chiave = nome del pronto soccorso nella mappa.
  - `t`: ora del dato di quel pronto soccorso (epoch s; nel report è «gg/mm/aaaa hh:mm» in ora di Roma).
  - `att`: persone in attesa (`TOT_ATT`).
  - `cod`: in attesa per codice: rosso, arancione, azzurro, verde, bianco, triage non ancora fatto
    (`NONESEG_ATT`). La somma è `att`.
  - `tratt`: persone in trattamento (`TOT_TRATT`).
- Un pronto soccorso manca se il report non ce l'ha, se la sua riga non si legge (ora o numeri) o se i
  codici non fanno il totale in attesa. Se compare due volte vince la riga più recente.
- Con l'ultima copia buona servita a fonte giù (meno di 5 min) c'è anche `"vecchio": true`.

## Cache ed errori

- Una copia in memoria di 60 s, una sola richiesta in volo. Risposte buone:
  `Cache-Control: public, max-age=30, s-maxage=60, stale-while-revalidate=60`.
- Verso la fonte: timeout 8 s, risposte fino a 4 MB (anche decompresse). Dopo un errore non si richiama
  la fonte per 10 s.
- Fonte giù: ultima copia buona se ha meno di 5 min (`"vecchio": true`), altrimenti **503**
  `{"errore":"..."}`: `la fonte non risponde`, `la fonte risponde 500`, `risposta non valida`,
  `il report e' cambiato`.
- Metodi diversi da GET e HEAD: **405** con `Allow: GET, HEAD`. Errori sempre con `Cache-Control: no-store`.
- Stessi header di `/api/vivo`; nessun log delle richieste.

La scheda: con 503, con un pronto soccorso che manca o con un dato di più di 20 minuti, niente numero,
solo il link alla pagina della Regione.

## Provare

```sh
cd api && node --test                                 # anche i test di questo ponte, senza rete
VIVO_FIXTURE=1 node api/serve_locale.mjs dist 8787    # anche le fixture di questo ponte
curl -s 'http://127.0.0.1:8787/api/pronto-soccorso' | head -c 300
```

Le fixture (`api/fixture/ps_*`) sono le risposte vere del 2/12/2026 alle 16:58: il passo 1 ridotto ai
campi che servono più il grafico tabella, il passo 2 intero, e le righe lette da un lettore DSR scritto
a parte in Python (`fixture_pronto_soccorso.py`), con cui il test confronta quello del ponte. Per
rifarle, da una macchina che raggiunge Power BI:

```sh
python3 -I api/fixture/fixture_pronto_soccorso.py api/fixture
```

Con fixture nuove il test sui numeri del Sant'Eugenio va aggiornato.
