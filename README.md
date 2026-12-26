# Quartieri di Roma 2026

La nuova geografia amministrativa di Roma su una mappa che si apre nel browser: 334 quartieri urbani, 22 rioni, 101 zone funzionali e 15 municipi, come da deliberazione n. 150/2026 dell'Assemblea Capitolina. Si può cercare una via nello stradario, aprire un'area per vedere i servizi al suo interno e calcolare cosa si raggiunge a piedi in circa 15 minuti da un punto. La mappa si apre in 3D inclinata (MapLibre GL) e col tasto 3D | 2D passa alla 2D (Leaflet).

È un progetto di Urbe Hub con i dati aperti di Roma Capitale. Progetto indipendente: non è un servizio di Roma Capitale. Per i confini ufficiali vale la deliberazione n. 150/2026.

La mappa è online su [romaquartieri.it](https://romaquartieri.it/).

## Novità

Con la versione del 26 dicembre 2026:

- una lente nuova, Caldo: quanto si scalda d'estate il suolo di ogni area rispetto al resto della città e quanto verde ha, dalle immagini da satellite, anche in 3D (vedi la sezione sulla lente Caldo)
- l'aggiornamento notturno degli orari dei Trasporti non si ferma più quando un passaggio delle 23:59 diventa 00:00 per l'arrotondamento al minuto

Con la versione del 21 dicembre 2026:

- gli orari della lente Trasporti tornano ad aggiornarsi da soli ogni notte (il workflow parte alle 3:23 UTC)
- con gli orari scaduti, la scheda della fermata mostra comunque gli arrivi dal vivo
- su telefono, il tocco su "Cerca fermata o linea" non sposta più la pagina
- la 3D aspetta fino a 15 secondi prima di tornare alla 2D, per le reti lente o affollate
- l'ora dei mezzi dal vivo resta giusta anche quando la risposta arriva dalla cache
- una lente nuova, Acqua: 3.301 fontanelle pubbliche (2.812 nasoni) e 59 case dell'acqua, dai dati di Roma Capitale, anche in 3D
- tocchi un punto e vedi tipo, area e se il Comune lo dà attivo; «Portami qui» apre il percorso a piedi su OpenStreetMap
- «Vicino a me» trova le cinque più vicine entro 800 metri, in linea d'aria; la posizione resta nel browser
- fontanelle e case dell'acqua anche fra i servizi della mappa principale, nel gruppo Acqua, spente all'apertura
- fra i servizi un gruppo nuovo, Rifiuti, spento all'apertura: i 12 centri di raccolta AMA, i contenitori per gli abiti usati e i punti di raccolta dei farmaci scaduti, dai dati di Roma Capitale (vedi "Rifiuti")
- fra i servizi, sotto Vita di quartiere, 14 bagni pubblici gratuiti e aperti a tutti, da OpenStreetMap, controllati uno per uno (vedi "Bagni pubblici")
- chi arriva da un link a una lente non si vede partire la guida sopra la mappa

Con la versione dell'8 dicembre 2026:

- la lente Trasporti anche in 3D: rete, fermate, Copertura e mezzi dal vivo sulla base vettoriale, con la sigla della linea sopra ogni mezzo
- gli orari della lente arrivano dall'aggiornamento notturno su GitHub Pages, senza bisogno di un nuovo build del sito
- le sigle dei mezzi non si sovrappongono più, in 2D e in 3D: a zoom medio il mezzo che non trova posto resta un puntino
- un tocco durante il volo verso un'area ferma la mappa sull'area, non più a metà strada
- un link a un'area aperto con la 3D accesa apre l'area; se la 3D non parte, la 2D resta sull'area chiesta
- su telefono la scheda bassa è più compatta e lascia più spazio alla mappa
- nella scheda dei 22 pronto soccorso di Roma, le persone in attesa adesso divise per codice colore, quelle in trattamento e l'ora del dato, dal report pubblico della Regione Lazio; accanto, sempre, 112, 116117 e che si entra in ordine di gravità (vedi "La scheda del servizio")
- la street art e la Caccia ai muri sono online, e la caccia si gioca anche in 3D
- le opere di street art non passano più dall'accorpamento dei doppioni: due muri vicini con lo stesso nome restano due opere

Grazie a lzmrd ([@lzmrd](https://github.com/lzmrd)) per il pronto soccorso ([PR #10](https://github.com/urbe-hub/quartieri-roma-2026/pull/10)) e a smazzolo ([@smazzolo](https://github.com/smazzolo)) per la street art e la Caccia ai muri ([PR #8](https://github.com/urbe-hub/quartieri-roma-2026/pull/8)).

Con la Caccia ai muri:

- la street art sulla mappa: 91 opere fra i servizi, sotto Cultura > Street art, da OpenStreetMap e dalle schede di Turismo Roma
- la Caccia ai muri: una caccia al tesoro urbana sulle opere, dal badge «gioca» sopra «Dove sono» (vedi "Caccia ai muri")

Con la lente Trasporti:

- la lente Trasporti: bus, tram, metro, Cotral e treni dentro Roma, con gli orari programmati; per ogni linea il percorso nelle due direzioni, le fermate in ordine e le partenze del giorno, per ogni fermata le linee che passano, dove vanno e le prossime partenze, e la vista Copertura con la quota di residenti che ha un mezzo frequente vicino, area per area (vedi "Trasporti: rete e copertura")
- la pagina `/trasporti`, con la classifica delle aree e il metodo, e nella scheda di ogni area la riga "Trasporti"
- i mezzi dal vivo (bus e tram di Roma, dai feed GTFS-RT di Roma Servizi per la Mobilità) e, nel tabellone della fermata, gli arrivi reali abbinati alla loro corsa
- "Fermate vicino a me": le fermate più vicine alla posizione, con le linee e i prossimi arrivi
- l'aggiornamento notturno degli orari, pubblicato su GitHub Pages da questo repository

Con la versione del 22 novembre 2026:

- la 3D su una base vettoriale (OpenFreeMap): attorno all'area aperta la città vera, con strade, nomi ed edifici in rilievo, e gli edifici dell'area che salgono con lei
- i 15 minuti e la lente Ciclabili anche in 3D, senza tornare in 2D: i quartieri restano come confini leggeri sopra la città
- una navigazione più fluida in 2D e in 3D: niente veli chiari, colori a scatto o sfarfallii nei passaggi, e meno dati scaricati all'apertura

Con le versioni dal 5 al 14 novembre 2026:

- la pagina `/15-minuti`, con la classifica delle aree per quanto si raggiunge a piedi, e la copertura a esagoni accesa sulla mappa (vedi "La città dei 15 minuti")
- una nuova famiglia di servizi, Trasporti: 73 stazioni della metro, 105 fermate del tram (le fermate omonime vicine sono un punto solo) e 73 stazioni dei treni (FL1-FL8, Leonardo Express, Metromare, Roma-Viterbo), con le linee nella scheda
- i 15 minuti anche in bici: un interruttore A piedi | In bici nel pannello, a circa 15 km/h sulla rete stradale, con i sensi unici, i sampietrini e le aree pedonali
- le piste ciclabili sulla mappa, in 2D e sul tetto dell'area aperta in 3D (circa 295 km di piste separate e 27 km di corsie sulla strada nel Comune di Roma, da OpenStreetMap), dalla legenda o dal pannello dei 15 minuti in bici
- la lente Ciclabili e la pagina `/ciclabili`: piste percorribili, in corso e previste dal Biciplan, il GRAB e la timeline dal 2008
- nel riquadro del municipio, "Il Municipio X in cifre": la spesa del municipio per abitante nel 2026 (con la posizione fra i 15) e i progetti PNRR e Giubileo 2025 sul suo territorio, con il link "Tutti i conti del Municipio X" a Roma in chiaro, il sito dei conti dei municipi (vedi "Il municipio in cifre")
- la pagina `/antenne/` (beta): le pratiche per antenne di telefonia mobile pubblicate dai Municipi II e V e i luoghi sensibili vicini (vedi "Antenne (beta)")
- un tocco sullo sfondo della mappa torna alla Vista d'insieme, in 2D e in 3D, e il logo porta al sito di Urbe Hub

Grazie a chi ha contribuito: Matteo ([@Matteoikarieth96](https://github.com/Matteoikarieth96)) per trasporti, 15 minuti in bici e piste ([PR #4](https://github.com/urbe-hub/quartieri-roma-2026/pull/4)) e per il municipio in cifre ([PR #6](https://github.com/urbe-hub/quartieri-roma-2026/pull/6)), bianc8 ([@bianc8](https://github.com/bianc8)) per il tocco sullo sfondo e il logo ([PR #2](https://github.com/urbe-hub/quartieri-roma-2026/pull/2)), Frankc ([@francescocirulli](https://github.com/francescocirulli)) per le antenne ([PR #5](https://github.com/urbe-hub/quartieri-roma-2026/pull/5)). Le antenne e il municipio in cifre sono nati all'Agentic Hack Rome del 13 e 14 novembre 2026 a Urbe Hub: le antenne rispondono alla sfida dell'hackathon sulla mappatura degli impianti di telefonia mobile, il municipio in cifre viene da Roma in chiaro, un altro progetto dell'hackathon.

Con la versione del 2 novembre 2026:

- la mappa si apre in 3D: le 457 aree cadono come tessere dal centro verso fuori e una guida in cinque passi mostra municipio, quartiere, servizi, via e 15 minuti
- in 3D, da Roma, il primo clic sceglie un municipio e il secondo l'area; anche la ricerca delle vie funziona in 3D
- la 2D, col tasto 3D | 2D, è la mappa dei 15 minuti
- i servizi partono tutti accesi, anche su telefono; in 3D le icone vicine formano grappoli che si aprono sul posto
- in 3D abbiamo corretto il cambio d'area e lo sfarfallio delle pareti
- 81 servizi doppi in meno, controllati da `test_accorpamento.py`
- la copertura dei 15 minuti a esagoni è pronta ma spenta (vedi "La città dei 15 minuti")
- contiamo quante persone usano la mappa e cosa cercano, in forma anonima con Umami su un server di Urbe Hub, senza cookie e senza salvare l'indirizzo IP; la panoramica delle visite è pubblica, dal link nel pannello "Cos'è" (vedi "Statistiche")

Con la versione del 31 ottobre 2026 sono arrivate le farmacie dall'anagrafe del Ministero della Salute, la ricerca delle vie anche col civico, le avvertenze nelle schede di farmacie e pronto soccorso e le correzioni allo stradario. Sono partite dalla [PR #1](https://github.com/urbe-hub/quartieri-roma-2026/pull/1) di Matteo ([@Matteoikarieth96](https://github.com/Matteoikarieth96)): grazie Matteo!

## Segnalare errori

Un confine, una via o un servizio sbagliati, chiusi o spostati: apri una [issue](https://github.com/urbe-hub/quartieri-roma-2026/issues) (o scrivi a hello@urbe.build) indicando l'area o l'indirizzo e, se puoi, la fonte corretta. Le correzioni ai dati passano dagli script descritti in "Dati e rigenerazione".

Il risultato del build è una cartella statica: nessun server applicativo, nessun database e nessun cookie. Le visite si contano in forma anonima con Umami, installato su un server di Urbe Hub, solo sul dominio di produzione, e la panoramica delle visite è pubblica (vedi "Statistiche").

## Come si costruisce

Serve Python 3.9 o successivo. Il build usa solo la libreria standard.

```bash
python3 build.py
```

Scrive la cartella `dist/`:

- `index.html`: il bundle autoportante (mappa, dati dei confini, Leaflet, font e logo), circa 1 MB, 0,34 MB compressi
- `strade/`: lo stradario, caricato solo quando si cerca una via (circa 4 MB)
- `servizi/servizi.json`: i servizi del focus e dei 15 minuti, un file solo (circa 0,6 MB)
- `rete/`: la rete pedonale in riquadri, caricata solo attorno al punto scelto (circa 20 MB)
- `rete-bici/`: la rete per la bici, negli stessi riquadri (circa 19 MB; serve per il build di produzione)
- `piste/ciclabili.json` e `piste/biciplan.json`: le piste e le corsie da disegnare (circa 90 KB) e il Biciplan con stato, GRAB e timeline, caricato solo quando si apre la lente Ciclabili
- `ciclabili/index.html`: la pagina `/ciclabili` (come leggere i tre numeri, Biciplan, GRAB, timeline, fonti), con i km scritti a build da `data/ciclabili/biciplan.json`; l'elenco delle inaugurazioni compare solo se `data/ciclabili/inaugurazioni.json` ha `approvato: true`
- `tpl/rete.json`, `tpl/manifest.json`, `tpl/linee/` e `tpl/indice.json`: linee e fermate della lente Trasporti, gli orari programmati (un file per linea, scaricato solo quando serve) e la copertura per area, caricati solo quando si apre la lente (o, l'indice, una scheda d'area); `trasporti/index.html`: la pagina `/trasporti` (vedi "Trasporti: rete e copertura")
- `3d/`: MapLibre GL (con la sua licenza) e il modulo della vista 3D, scaricati solo al primo tocco su "3D"
- `OFL.txt` e `leaflet-LICENSE.txt`: le licenze del font Montserrat e di Leaflet
- `og.png`: l'immagine di anteprima per i social
- `vercel.json`: header di cache e di sicurezza, per chi pubblica su Vercel

Opzioni:

- `python3 build.py --produzione`: costruisce la versione indicizzabile (senza meta noindex e senza l'header X-Robots-Tag). Fallisce se manca la rete pedonale o la rete per la bici; con `--senza-bici` esce apposta col solo calcolo a piedi.
- `MAPPA_DIST=/percorso/uscita python3 build.py`: scrive in una cartella diversa da `dist/`, senza toccare quella esistente.

Senza opzioni il build produce una versione di anteprima con noindex, adatta a essere provata prima di pubblicare.

Prima di pubblicare in produzione: `dist/` resta quello dell'ultimo build, che di solito è l'anteprima (con noindex). Le reti non stanno nel repository: si rifanno con `prepara_rete_pedonale.py` e `prepara_rete_bici.py` (vedi sotto) se `data/rete/` o `data/rete-bici/` mancano o sono vecchie. Si rifà sempre con `python3 build.py --produzione` subito prima del deploy e si controlla:

- `ls dist/rete/indice.json dist/rete-bici/indice.json` deve trovare entrambi i file;
- `grep -ci noindex dist/index.html dist/vercel.json` deve dare 0 per entrambi;
- dopo il deploy, `curl -sI <indirizzo del sito> | grep -i robots` non deve stampare nulla.

### Anteprima in locale

Va servita via HTTP, non aprendo il file:

```bash
cd dist && python3 -m http.server 8731 --bind 127.0.0.1
```

poi si apre `http://localhost:8731/index.html`.

### La città dei 15 minuti

Il pulsante "15 minuti a piedi o in bici" (solo "A piedi in 15 minuti" se manca la rete per la bici) calcola, da un punto sulla mappa (un tocco, una via cercata, "Dove sono" o un link `#15=lat,lon`), le strade raggiungibili a piedi in circa 15 minuti e i servizi lungo il percorso. Il calcolo gira nel browser, a 4,8 km/h sulla rete pedonale.

La rete pedonale è ricavata da OpenStreetMap e pesa circa 20 MB, per questo non sta nel repository. Per averla:

```bash
pip install osmium
python3 prepara_rete_pedonale.py centro-latest.osm.pbf
```

L'estratto dell'Italia centrale si scarica da `https://download.geofabrik.de/europe/italy/centro-latest.osm.pbf`. Lo script scrive `data/rete/` (circa 1.175 riquadri). Senza quella cartella il build di anteprima non si ferma: avvisa e la mappa esce senza il pulsante dei 15 minuti, mentre un link `#15=` apre la mappa normale con un avviso.

#### In bici

Nel pannello dei 15 minuti l'interruttore A piedi | In bici rifà il calcolo in bici, fino a 20 minuti per i servizi più vicini. Il link diventa `#15=lat,lon,bici`. La rete per la bici dà a ogni tratto un costo in "metri equivalenti" a 15 km/h:

- strade residenziali e terziarie a 14 km/h, secondarie a 13, primarie a 12, piste ciclabili a 16, sterrati a 11 (al massimo 10 su fondo sterrato), sampietrini a tre quarti della velocità;
- nelle aree pedonali (highway=pedestrian) senza un divieto per le bici si va piano, a 10 km/h, come chiede l'art. 3 del Codice della Strada;
- contromano sui sensi unici (se la bici non ha il suo doppio senso), sui marciapiedi e nei passaggi pedonali senza permesso per le bici, e dove c'è l'obbligo di scendere, si va a piedi, bici a mano, a 5 km/h;
- niente autostrade, superstrade senza permesso per le bici né scale.

Le salite non sono contate (OpenStreetMap non ha le quote): i tempi sono indicativi. La rete e le piste ciclabili si rifanno dallo stesso estratto:

```bash
python3 prepara_rete_bici.py centro-latest.osm.pbf
```

Lo script scrive `data/rete-bici/` (non nel repository, come la rete pedonale) e `data/ciclabili/ciclabili.json` (nel repository). Senza `data/rete-bici/` il build di anteprima non si ferma e la mappa esce solo col calcolo a piedi; quello di produzione si ferma, a meno di `--senza-bici`. In `ciclabili.json` restano solo i tratti che toccano il Comune di Roma: le piste separate (cycleway, cycleway=track e i percorsi ciclopedonali segnati per le bici) col tratto pieno, le corsie sulla strada (cycleway=lane) col tratteggio. Restano fuori i tratti in costruzione, progettati, dismessi o con l'apertura in una data futura, e le corsie preferenziali aperte alle bici (share_busway), che contano solo come velocità. Le piste ciclabili si accendono dalla legenda (su telefono dal foglio Livelli) e da sole quando si passa in bici; la casella è una sola per la 2D e la 3D. In 3D si vedono sul tetto della tessera dell'area aperta, ritagliate sul suo contorno; a Roma e nel municipio la legenda avvisa di aprire un'area.

Lo strato della copertura qui sotto è spento nel rilascio del 2026-11-02: `COPERTURA_NEL_RILASCIO = False` in `build.py`, e la 2D esce come senza il file (niente esagoni, legenda né fonte GHS-POP). Il codice resta; con `True` torna tutto.

La 2D si apre su Roma con le zone dove i servizi essenziali non si raggiungono a piedi in 15 minuti: esagoni di 250 m dove abitano almeno 50 persone, colorati se manca anche uno fra nido, scuola dell'infanzia, primaria, media, farmacia e parco. Case della Comunità e pronto soccorso non colorano la mappa (sono lontani per circa tre residenti su quattro) e compaiono nella scheda della zona, che si apre toccando un esagono colorato e da cui partono i 15 minuti dal punto. Lo strato si spegne con un'area aperta, coi 15 minuti accesi e in 3D; il link `#copertura` lo riapre. Il dato (`data/copertura/copertura.json`, circa 170 KB) si rifà con:

```bash
pip install numpy scipy tifffile imagecodecs
python3 prepara_copertura_15_minuti.py GHS_POP_E2025_GLOBE_R2023A_4326_3ss_V1_0_R5_C20.tif
```

Lo script usa la rete pedonale di `data/rete/`, i servizi di `data/servizi/servizi.json` e la griglia di popolazione GHS-POP 2025 della Commissione europea (tessera R5_C20, dal sito del GHSL, licenza CC BY 4.0).

## Test

```bash
pip install -r requirements-dev.txt
python3 -m pytest -q
```

I test unitari verificano il build: il meta noindex e l'header X-Robots-Tag in anteprima e in produzione, gli header di sicurezza, il fallimento del build di produzione senza `data/rete/`, la presenza dei file di licenza, le statistiche (nessuno script senza ID, gli attributi del tag, la CSP, il link solo col link pubblico) e l'accorpamento dei servizi doppi (`test_accorpamento.py`, sui casi trovati e sul `data/servizi/servizi.json` scritto). I dati dei trasporti hanno i loro test, tutti senza rete: `test_gtfs.py` (su un mini-feed finto), `test_ferrovie.py`, `test_indice_trasporti.py`, `test_aggiorna_trasporti.py` (anche la cartella pubblicata di notte: `rete.json`, indice e orari della stessa generazione) e `test_rete_sito.py` (i file della lente: fermate raggruppate, destinazioni, ferrovie, file per linea nel sito della stessa generazione, su una cartella finta e sui dati veri). `test_build.py` prova anche l'origine remota dei trasporti (`TPL_REMOTO`: indirizzi ammessi, CSP, sostituzione nel template). La lente nel browser e i mezzi dal vivo hanno anche prove end-to-end, che restano fuori dal repository pubblico. I due ponti (mezzi dal vivo e pronto soccorso) hanno i loro test in Node, senza rete: `cd api && node --test`. Il controllo sul bundle `check_zero_footprint.py` (termini vietati, eccezioni per gli omonimi, file di termini locale facoltativo) lo esegue il build sul file finale.

## Pubblicare

`dist/` è una cartella statica: va caricata per intero su un hosting statico (Vercel, Netlify, Cloudflare Pages, S3 con CDN e simili). Il bundle carica strade, servizi e rete con un parametro `?v=<hash>`: quei file si possono servire con cache lunga e immutabile, mentre `index.html` va servito con revalidazione. Chi non usa Vercel deve riprodurre a mano gli header di `dist/vercel.json`.

La pagina si può incorporare in un iframe: non è imposto alcun blocco al framing.

## Statistiche

La mappa conta le visite in forma anonima con [Umami](https://umami.is), installato su un server di Urbe Hub (`statistiche.romaquartieri.it`): niente cookie, niente dati salvati nel browser di chi visita, nessun servizio di terzi. La panoramica delle visite è pubblica (visitatori, pagine viste, provenienze, dispositivi, paesi e città) e il link sta nel pannello "Cos'è". Gli eventi elencati più sotto li vediamo solo noi.

La configurazione sta in testa a `build.py`:

- `STATISTICHE_HOST`: il server di Umami (lo script è `<host>/script.js`);
- `STATISTICHE_WEBSITE_ID`: l'ID del sito in Umami. Vuoto, il build non mette nella pagina nessuno script di statistiche e la CSP non cita l'host;
- `STATISTICHE_LINK_PUBBLICO`: il link pubblico alle statistiche. Vuoto, il pannello non mostra il link (il testo del link è nel template, fra i marker `STATISTICHE_LINK`);
- `STATISTICHE_DOMINI`: gli host da cui lo script manda dati (`data-domains`). Le anteprime, `localhost` e le copie pubblicate su altri domini non mandano nulla.

Con `STATISTICHE_SRI` pieno il tag porta anche `integrity` e `crossorigin="anonymous"`: a ogni aggiornamento di Umami `script.js` cambia e l'hash va aggiornato nello stesso momento, se no le statistiche si fermano (la mappa no).

Le variabili d'ambiente `MAPPA_STATISTICHE_ID`, `MAPPA_STATISTICHE_LINK` e `MAPPA_STATISTICHE_SRI` valgono più delle costanti, per un build senza toccare il file. Chi fa un fork e non vuole statistiche svuota l'ID (o costruisce con `MAPPA_STATISTICHE_ID=` vuota); chi usa un proprio Umami cambia host, ID, link e domini. Anche senza svuotarlo, una copia su un altro dominio non manda nulla (`data-domains`).

Lo script si carica `async` (un server lento non ferma la pagina né l'intro), rispetta Do Not Track (`data-do-not-track`) e ha `data-auto-track="false"` (attributi letti da Umami 3.4): la mappa tiene lo stato nell'hash (`#via=`, `#15=`, `#3d/...`) e lo riscrive a ogni scelta, quindi la pagina vista e gli eventi li manda la pagina stessa, da `MAPPA_TRACCIA` nel template. Una pagina vista per caricamento, con l'indirizzo ridotto al percorso: mai l'hash né la query.

Gli eventi non portano mai testo scritto da chi visita né la sua posizione, solo valori da elenchi chiusi:

- `municipio` (numero romano), `quartiere` (nome dell'area e municipio), `via` (nome dallo stradario), `servizio` (categoria);
- `lente` (la lente scelta da chi visita, con `nome`: quartieri, 15, ciclabili, trasporti, acqua o caldo), `ciclabili-scheda` (una scheda aperta, con `gruppo`: fatta, in-corso, prevista, grab o osm), `ciclabili-ricerca` (un risultato scelto, con `tipo`: tratta, grab o via; mai il testo cercato), `ciclabili-timeline` (con `azione`: play o cursore); `trasporti-vista` (con `vista`: rete o copertura), `trasporti-scheda` (con `tipo`: fermata, linea, area, linea-da-fermata, da-area, mezzo o avvisi), `trasporti-vivo` (con `stato`: acceso o spento), `trasporti-ricerca` (con `tipo`: linea o fermata; mai il testo cercato);
- `caldo-vista` (con `vista`: caldo o verde) e `caldo-area` (una scheda aperta nella lente Caldo, con `vista`; mai quale area);
- `ricerca-vuota` (una ricerca senza risultati, senza il testo), `15-minuti` (la modalità accesa, con `modo`: piedi o bici), `15-minuti-modo` (il passaggio fra a piedi e in bici, con `modo`), `ciclabili` (le piste accese da chi visita), `vista` (3D o 2D, dal tasto);
- `condividi` (cosa: area, via, 15-minuti, municipio, pagina), `dove-sono` (solo l'esito: ok, negato, errore), `intro` (completa o saltata);
- `link-condiviso` (la pagina aperta da un link, solo il tipo: area, via, 15-minuti, municipio, 3d, presentazione, copertura, ciclabili, trasporti, acqua, caldo, altro; un ricaricamento o avanti e indietro non contano).

Con Global Privacy Control acceso la pagina non manda nulla, come con Do Not Track.

Si contano solo i gesti veri: non la guida alla mappa, non la presentazione, non le aperture da un link o da avanti e indietro.

## Caccia ai muri

Una caccia al tesoro urbana sulle opere di street art della mappa. Si apre dal badge tondo «gioca», sopra il pulsante «Dove sono»: tutto il gioco sta in un manifesto attaccato a un muro di mattoni.

**Le opere.** 91 opere nella categoria `street_art` dei servizi (Cultura > Street art): 76 da OpenStreetMap (`tourism=artwork` con `artwork_type` mural, graffiti o street_art) e 15 dalle schede di Turismo Roma (Blu Art 2025, M.U.Ro, Museo Condominiale di Tor Marancia). Le rifà `prepara_street_art.py`, che riscrive solo quella categoria di `data/servizi/servizi.json`; `--scarica` riscarica da Overpass.

**Come si gioca.**

1. Si sceglie il modo e una delle tre cacce da 5 muri: La Caccia Blu (Blu Art, da Testaccio), Er Giro de Torpigna (Municipio V), Ostiense e Garbatella (Municipio VIII).
2. Si cerca il muro, in uno dei tre modi:
   - *Acqua e foco*: un mirino al centro della mappa; «Scotta qui?» usa il mirino, «Scotta dove sto?» la posizione. Le risposte vanno da «Acqua gelata» a «Foco! Ce sei.»
   - *Indizi de zona*: al massimo 3 indizi (municipio e artista, la zona, il titolo) e un cerchio che si stringe, mai centrato sull'opera;
   - *Da dritto*: la mappa porta dritta al punto.
3. Nella card del muro ci sono tre consigli chiusi, dal meno al più rivelatore: Dove si trova, Altri muri vicini (mai quelli ancora da trovare), Come arrivarci (indicazioni a piedi su OpenStreetMap e fermate di metro, tram e treno entro 1,2 km). Si scoprono uno alla volta: «Scoprilo» chiede se vuoi provarci da solo; con sì arriva un indizio più vago, con no un gratta e vinci sotto la vernice spray (con un tasto per chi non riesce a grattare). Ripartono chiusi a ogni muro; in *Da dritto* e dopo la foto sono già aperti.
4. Sul posto, «So' arrivato: faccio la foto» controlla la posizione vera (entro 100 m); solo allora «Scatta la foto» apre la fotocamera. Dopo lo scatto la card «Preso!» racconta l'opera (titolo, artista e anno, zona, fonte) e si passa al muro dopo.
5. I 5 rombi in cima alla card aprono «Er percorso»: i muri presi, quello che stai cercando e i prossimi chiusi fino al muro prima.
6. Mentre giochi, «Fammi vedé la mappa» riduce la card a una striscia con l'essenziale (muro, indizio, «Scotta qui?», «So' arrivato»): la mappa e il mirino restano liberi. In *Acqua e foco* parte già ridotta, sulla zona della caccia.
7. Alla fine, «La caccia è tua»: i km fatti, le foto e un collage delle 5 foto da salvare sul telefono, fatto nel browser.

**Ogni caccia** dice quanto è lunga, quanto ci vuole a piedi e se è facile («Facile», «Media», «Lunga, meglio in bici o coi mezzi»). Sulla mappa i muri presi restano segnati e uniti da un tratteggio. Dopo la foto la card ha il link all'opera su OpenStreetMap, la ricerca dell'artista su Wikipedia e, se manca l'artista o il titolo, «Lo so io», che apre una nota su OpenStreetMap nel punto giusto.

**La partita nell'indirizzo.** La caccia in corso sta nel parametro `?cm=<caccia>.<muro>.<modo>` (per esempio `?cm=torpigna.2.zona`): dopo un ricaricamento si riprende dal muro giusto, e «Manda er link» manda una caccia a chi vuoi (una classe, un amico). Il resto dell'indirizzo, compreso l'hash della mappa, non cambia.

**Lingue.** Italiano (col romanesco del gioco), inglese, tedesco, spagnolo e cinese. Si parte sempre in italiano; il cambio (IT · EN · DE · ES · 中文 in cima al manifesto) va nel parametro `?cml=`, così un link condiviso porta con sé la lingua. I nomi delle cacce restano in italiano. I testi stanno tutti in `CM_TESTI`, nel template: per una lingua nuova basta aggiungere un blocco.

**In 3D.** Il gioco si gioca anche in 3D, senza tornare in 2D. Quando la caccia disegna qualcosa o chiede un volo, la 3D passa alla modalità piatta con una lente sua, "caccia" (vedi "Le lenti in 3D"): cerchio della zona, percorso tratteggiato, muri presi e punto di *Da dritto* stanno a terra, sotto edifici e nomi. Con un'altra lente piatta accesa (15 minuti, Ciclabili, Trasporti) la caccia si disegna lì, senza cambiare lente né toccare la camera della lente. Chiusa la card, la 3D torna a Quartieri e i disegni restano; riaperta, rientra nella lente e inquadra il muro. «Scotta qui?» legge il centro della 3D. Il ponte è `cacciaA3D` (template, riassegnata in `aggancio.js`), che chiama `Vista3D.caccia(d)` in `vista-3d.js`. Se la 3D non parte, la 2D riprende la partita sul muro di adesso.

**Cosa non fa.** Non salva niente nel browser e non manda niente: lo stato vive finché la pagina è aperta e la foto resta sul telefono di chi la scatta. Usa solo font di sistema, quindi la CSP non cambia. Il badge sparisce in modalità presentazione, e card, mirino e disegni con lui.

**In arrivo.** Mandare la foto alla community per avere la storia completa dell'opera.

## Acqua

La lente Acqua (`#acqua`) mostra le fontanelle pubbliche e le case dell'acqua di Roma. I dati sono in `data/acqua/acqua.json` e li scrive `prepara_acqua.py` da tre strati WFS del geoportale di Roma Capitale (impianti gestiti da Acea ATO 2):

- `DIPCSIMU:vst_fontanelle`: tipo e stato di ogni fontanella (coordinate in UTM 33N);
- `GABSIN:fontanelle_rifugi_climatici`: la stessa anagrafe con latitudine e longitudine, agganciata per `idgis` (le 33 fontanelle che stanno solo qui entrano con le loro coordinate);
- `GABSIN:casetteacqua`: le 59 case dell'acqua, con l'indirizzo nel nome.

Gli strati `DIPCSIMU:fontanelle` e `DIPCSIMU:casette_dell_acqua_pubbliche` oggi rispondono con un errore del server e non si usano. `python3 prepara_acqua.py --scarica` riscarica i tre strati in `data/acqua/fonti.json` (ridotto ai campi che servono); senza `--scarica` lavora su quel file. Le fontanelle con stato "Altro" (9) restano fuori; quelle senza stato (274) restano, con la scritta "Stato non indicato dal Comune". I tipi del Comune diventano nasone (la "Fontanella Tipo ROMA"), colonna in travertino, fontana monumentale, fontanella a muro, colonna in ghisa, colonna e fontanella. Ogni punto prende area e municipio dal poligono che lo contiene. Lo stesso script riscrive solo le categorie `fontanelle` e `casette_acqua` di `data/servizi/servizi.json`, quindi va lanciato dopo `importa_servizi.py`, `prepara_farmacie.py`, `prepara_trasporti.py` e `prepara_street_art.py`. Le due categorie non passano dall'accorpamento dei doppioni (`CATEGORIE_SENZA_ACCORPAMENTO` in `importa_servizi.py`): due fontanelle vicine sono due fontanelle.

Il build controlla ogni campo di `acqua.json` (`_acqua_pulita` in `build.py`: coordinate dentro Roma, codici d'area e municipi ben formati, nomi corti, chiavi uniche), lo copia in `dist/acqua/` col suo hash di versione (`VERSIONI.acqua`) e lo passa al controllo zero footprint. Senza il file il tasto della lente non compare.

Cosa fa la lente: le fontanelle sono punti blu (pieni i nasoni, vuoti gli altri tipi) disegnati su un canvas, le case dell'acqua rombi verde acqua; tre caselle li accendono e spengono. Il tocco apre la scheda del punto più vicino al dito: tipo, area e municipio, stato secondo il Comune, «Portami qui» (il percorso a piedi su OpenStreetMap, dalla posizione se è nota). «Vicino a me», e «Dove sono» con la lente aperta, apre «Vicino a te»: i cinque punti accesi più vicini entro 800 metri, in linea d'aria. La posizione non esce dal browser. Su telefono il pannello è un foglio in basso a tre gradini, come Trasporti. Indirizzi: `#acqua`, `#acqua=vicino` (chiede la posizione), `#acqua=punto:f<id>` per una fontanella e `#acqua=punto:c<id>` per una casa dell'acqua; in 3D `#3d/acqua...`. Le fonti non dicono se l'acqua è frizzante o se serve una tessera: la scheda non lo dice.

Nella mappa principale fontanelle e case dell'acqua sono due categorie dei servizi, nel gruppo Acqua del pannello Servizi, spente all'apertura (`spenta` in `SERVIZI_CATEGORIE`) e fuori dal calcolo dei 15 minuti (`fuori15`).

## Caldo

La lente Caldo (`#caldo`) mostra due valori per ognuna delle 457 aree: quanto scaldano d'estate suolo e tetti e quanta vegetazione c'è. È la temperatura della superficie vista dal satellite poco prima di mezzogiorno, non quella dell'aria, e lo dicono la legenda, le note e la scheda. I testi della lente non devono dire altro.

I valori per area stanno in `data/caldo/fonti.json`, con l'elenco delle 23 immagini Landsat 8 e 9 usate (giugno, luglio e agosto dal 2024 al 2026, meno del 10% di nuvole, almeno il 60% di Roma visibile). Il metodo è in testa a `prepara_caldo.py`: per ogni immagine la media dei pixel dell'area e lo scarto dalla media di Roma, poi la mediana fra le immagini. Lo script controlla che codici e nomi siano quelli della mappa e scrive `data/caldo/caldo.json`: per area lo scarto in gradi, la temperatura, l'indice di vegetazione (NDVI) e il numero di immagini utili.

Cose da sapere quando si leggono i numeri: la media è quella di tutto il territorio, compresi campi e boschi; campi secchi, piazzali e capannoni scaldano molto; scarto e temperatura sono due mediane separate, quindi l'uno non si ricava dall'altro valore; la banda termica nasce a 100 metri, quindi sotto 0,3 km² la scheda avverte che i valori sono indicativi; l'NDVI conta tutta la vegetazione, coltivata o no, e non dice se è aperta al pubblico.

Il build controlla ogni campo (`_caldo_pulito` in `build.py`: date, valori dentro limiti plausibili, un valore per ogni area della mappa), copia il file in `dist/caldo/` col suo hash di versione (`VERSIONI.caldo`) e lo passa al controllo zero footprint. Senza il file il tasto della lente non compare.

Cosa fa la lente: colora le aree in cinque fasce, con il tasto Caldo | Verde per passare da un valore all'altro. Il tocco apre la scheda dell'area, «Scheda dell'area» porta a quella di Quartieri, «Dove sono» apre l'area in cui si è e un'area scelta dall'elenco o dalla ricerca apre la sua scheda restando nella lente. Fascia e numero usano lo stesso valore arrotondato. Su telefono il pannello è un foglio in basso a tre gradini, come Acqua, e da chiuso mostra la legenda. Indirizzi: `#caldo`, `#caldo=verde`, `#caldo=area:<codice>`, `#caldo=verde,area:<codice>`; in 3D `#3d/caldo...`.

## Rifiuti

Nel pannello Servizi il gruppo Rifiuti ha tre categorie, spente all'apertura e fuori dai 15 minuti: i 12 centri di raccolta AMA, i 306 punti con i contenitori AMA per gli abiti usati (i contenitori affiancati nello stesso punto e sulla stessa via contano una volta, con il numero nel nome) e i 680 punti di raccolta dei farmaci scaduti (farmacie, sedi ASL e AMA, consultori). Li scrive `prepara_rifiuti.py` da tre strati WFS del geoportale di Roma Capitale: `DIPCR:centri_raccolta_ama`, `DIPAMB:abiti_usati_ama` (solo i contenitori installati) e `DIPAMB:AsparmRaccoltaFarmaci`. `--scarica` riscarica in `data/rifiuti/fonti.json`; senza, lavora su quel file. Lo script riscrive solo le sue tre categorie di `data/servizi/servizi.json`, che non passano dall'accorpamento dei doppioni, quindi va lanciato dopo gli altri script dei servizi. La fonte ha punti sbagliati: lo script tiene un punto solo se sta in un'area attraversata dalla via del suo indirizzo, o a meno di 300 metri, secondo lo stradario (via 34 punti, fra cui un centro di raccolta a 6 km dalla sua via e contenitori con indirizzi di tutta Roma raccolti in un deposito), e toglie i punti con più di 6 contenitori, che sono depositi. La scheda non dà orari, che la fonte non ha. Lo strato delle pile esauste (`DIPAMB:AsparmRaccoltaPile`) resta fuori: più di metà dei punti è dentro le scuole.

## Bagni pubblici

Nel gruppo Vita di quartiere dei Servizi, spenti all'apertura e fuori dai 15 minuti, ci sono 14 bagni pubblici gratuiti e aperti a tutti. Vengono da OpenStreetMap (`amenity=toilets` con `fee=no` e accesso libero o non indicato), ma non tutti quelli così segnati: il 2026-12-21 a Roma erano 68 e sono stati controllati uno per uno, guardando i luoghi che li contengono e quelli intorno. Restano fuori i bagni dentro luoghi a pagamento o riservati (Foro Romano e Palatino, scavi di Ostia antica, parchi a tema, musei, catacombe, campeggi), quelli di centri commerciali, ospedali e centri sociali, quelli delle spiagge, aperti solo d'estate, e quelli senza una modifica o una data di controllo dal 2022. `prepara_bagni.py` tiene l'elenco dei bagni scelti, ognuno col nome del posto e la nota sugli orari, e quello degli scartati; con `--scarica` rilegge OpenStreetMap, toglie un bagno che non c'è più o non è più gratuito e stampa i candidati nuovi da controllare a mano, che non entrano finché non sono nell'elenco. Riscrive solo la categoria `bagni` di `data/servizi/servizi.json`. La scheda avvisa che il bagno può essere chiuso.

## Antenne (beta)

Una pagina a parte, `antenne/`, mostra le pratiche per antenne di telefonia mobile pubblicate dai Municipi II e V di Roma Capitale (elenchi di installazioni, modifiche, adeguamenti e dismissioni) e verifica quali luoghi sensibili (scuole, parchi e aree gioco, sanità, centri anziani) stanno vicino a ciascun sito. Si può cercare un indirizzo, scegliere un punto sulla mappa (per una nuova richiesta) e cambiare il raggio di verifica da 50 m a 1 km (all'inizio 300 m): è uno strumento di lettura, non una distanza di legge. Il regolamento di Roma Capitale del 2024 (deliberazione A.C. n. 78/2024, art. 4) vieta l'installazione sui siti sensibili e sulle loro pertinenze, non entro un raggio. Sono pratiche pubblicate, non un censimento degli impianti attivi.

I dati stanno in `data/antenne/` (`antenne.json` e `civici.json`, da `prepara_antenne.py`) e la pagina è `antenne.template.html`, autoportante come l'altra: il build la scrive in `dist/antenne/index.html` e copia accanto i due file di dati, che passano dal controllo zero-footprint e si caricano con `?v=<hash>`. I luoghi sensibili si leggono da `dist/servizi/servizi.json`. La pagina segue noindex e produzione come la mappa dei quartieri. La mappa dei quartieri non ha collegamenti alle antenne: la pagina si apre dal suo indirizzo, `/antenne/`.

In `build.py`, `ANTENNE_NEL_RILASCIO = False` spegne tutto: niente pagina `dist/antenne/`. Anche senza i dati la build non si ferma: esce senza antenne e lo dice. Link condivisibili: `#sito=<id>`, `#punto=lat,lon`, con `&r=<metri>` se il raggio non è quello iniziale.

## Trasporti: rete e copertura

La lente Trasporti mostra la rete del trasporto pubblico dentro Roma con gli orari programmati, e quanto è servita ogni area; la pagina `/trasporti` dà la classifica e il metodo. Gli orari sono sempre quelli programmati dai feed, mai passaggi reali.

- **Scheda della linea.** Sigla, nome, tipo e gestore; la direzione ("Verso <capolinea>"), il percorso se la direzione ha varianti, il giorno (8 date di servizio, da ieri a oggi+6, default oggi), il riassunto del giorno (corse, prima e ultima partenza, "ogni N min" per fascia), le fermate in ordine coi capolinea e la tabella delle partenze dal capolinea. Sulla mappa si accende il percorso scelto e il resto si attenua. I treni senza orari (FL, Leonardo Express) danno le stazioni e il link all'orario ufficiale.
- **Orari scaduti.** Se oggi non è fra le date dei dati, gli orari si nascondono, restano rete e fermate e la lente dice "Orari non aggiornati dal ...". La data dei dati è sempre nella fonte.

- **Rete.** Le linee per tipo: metro A, B e C coi loro colori, treni col colore della linea, tram arancio, bus grigi sottili, Cotral ocra, notturne sotto. Filtri per tipo (Metro, Tram, Bus con le notturne, Cotral, Treni) e ricerca di fermata (nome o numero di palina) o linea. Le stazioni di metro e treni compaiono da zoom 12, le altre fermate a pallino da zoom 15.
- **Scheda della fermata.** Le linee che passano, col numero e dove vanno da lì, e sotto ogni linea e direzione le prossime partenze, con "Tutti gli orari" del giorno scelto. Le paline vicine con lo stesso nome sono una fermata sola (P.za Venezia: 6 paline, una scheda); le notturne stanno in una riga a parte, "Di notte", e i loro orari sono nella scheda della linea.
- **Copertura.** L'interruttore "Rete | Copertura" colora le aree per quota di residenti con un mezzo frequente vicino (le classi della pagina `/trasporti`). Un tocco su un'area apre i suoi numeri, con "Linee e fermate qui" e "Scheda dell'area". Nel pannello c'è il numero di Roma, col link alla pagina.
- **Scheda dell'area** (lente Quartieri): una riga "Trasporti: N% dei residenti ha un mezzo frequente vicino · K linee" che apre la lente in Copertura su quell'area.
- **Telefono.** Il pannello è un foglio dal basso a tre gradini, come Ciclabili: chiuso (titolo, Rete | Copertura, filtri o legenda), aperto (tutto) e scheda (a metà schermo).
- **Indirizzi.** `#trasporti`, `#trasporti=copertura`, `#trasporti=fermata:<palina>`, `#trasporti=linea:<id>`, `#trasporti=area:<codice>`; con i mezzi dal vivo accesi `#trasporti=vivo`, `#trasporti=linea:<id>&vivo`, `#trasporti=fermata:<palina>&vivo`. Un link rotto torna a `#trasporti` con un avviso.
- **3D.** La lente si apre anche in 3D, nella modalità piatta delle altre lenti (vedi "Le lenti in 3D"): rete, fermate, Copertura e mezzi dal vivo stanno sulla base vettoriale, con la sigla della linea sopra ogni mezzo. L'hash è `#3d/trasporti`, seguito dal resto dell'indirizzo della 2D (`#3d/trasporti=linea:64&vivo`, `=fermata:<palina>`, `=copertura`, `=area:<codice>`); in 2D resta `#trasporti`.

- **Mezzi dal vivo.** Un interruttore nel pannello, spento all'apertura, mostra bus e tram dove sono, dai feed GTFS-RT di Roma Servizi per la Mobilità (posizioni, aggiornamenti delle corse, avvisi; metro, treni e Cotral non sono tracciati). Fra un aggiornamento e l'altro (circa 30 s) i mezzi scorrono lungo il tracciato della loro linea. Con una linea aperta restano solo i suoi mezzi, con il ritardo nell'elenco delle fermate; con una fermata aperta, accanto agli orari programmati compaiono gli arrivi reali; gli avvisi stanno nel pannello e nelle schede. Sotto l'interruttore c'è sempre l'avvertenza di Roma Servizi. Nel tabellone della fermata ogni arrivo si abbina alla sua corsa esatta (la partenza della corsa nel feed, `start_time`, è quella dei file della lente), e una corsa che secondo il feed ha già superato la fermata toglie la sua partenza anche senza un arrivo. Con un link che accende i mezzi (`&vivo`) la prima richiesta parte insieme alla rete, non dopo.
- **Fermate vicino a me.** Il tasto sotto la ricerca (e "Dove sono" con la lente aperta) apre "Vicino a te": le fermate più vicine alla posizione, fino a 5 entro 800 m in linea d'aria, con le linee e, con i mezzi accesi, i prossimi tre arrivi dal vivo. Un tocco apre la fermata, "‹ Vicino a te" torna all'elenco. La posizione resta nel browser (al ponte vanno solo le paline) e la scheda non va nell'indirizzo.
- **Il ponte.** I feed non hanno CORS: li legge la funzione Vercel `api/vivo.js` sullo stesso dominio, senza dipendenze, con una copia di 20 s, e manda JSON già filtrato (`/api/vivo?v=mezzi`, `v=fermata&p=<paline>`, `v=avvisi`). Contratto, errori e prove in `api/README.md`. Il build copia in `dist/api/` solo `vivo.js` (e `pronto-soccorso.js`, il ponte della scheda dei pronto soccorso, che ha un interruttore suo: vedi «La scheda del servizio»); `VIVO_NEL_SITO = False` in `build.py` (o `MAPPA_VIVO=0` per un build solo) lo spegne, e la lente nasconde l'interruttore. In locale: `node api/serve_locale.mjs dist 8787` serve il sito con il ponte (`VIVO_FIXTURE=1` per i feed registrati).

Il servizio promesso contro servizio passato per quartiere resta fuori: chiede di registrare i feed tutto il giorno.

> **Prima di pubblicare.** Restano da decidere al titolare del progetto:
>
> - **Cotral.** Il titolare non dichiara nessuna licenza né una condizione di riuso (né sulla sua pagina open data né sul National Access Point, dove si legge "No licence - No contract"). Senza una conferma scritta si può pubblicare senza Cotral (vedi "Scegliere i feed").
> - **Roma.** La licenza del GTFS è ambigua: CC BY-SA senza versione sul dataset, CC BY 4.0 come regola generale del portale, "licenza sconosciuta" sulla risorsa. La trattiamo come CC BY-SA 4.0: i file derivati di `data/tpl/` escono con la stessa licenza.
> - **Il file dell'indice.** `data/tpl/indice.json` deriva da dati trattati come CC BY-SA 4.0 e da un feed senza licenza dichiarata, più OpenStreetMap (ODbL) e GHS-POP (CC BY 4.0): la sua licenza è da decidere.
> - **Feed dal vivo di Roma.** La pagina open data di Roma Servizi per la Mobilità non dichiara una licenza per i feed GTFS-RT; li trattiamo come il GTFS statico (CC BY-SA 4.0, con attribuzione). La lente non li conserva: li mostra e basta.
> - **L'avvertenza di Roma Servizi per la Mobilità.** I suoi dati servono "esclusivamente a titolo di supporto al viaggio" e rappresentati "in forma aggregata e rielaborata" potrebbero risultare fuorvianti. La vista Copertura e la pagina `/trasporti` sono un'aggregazione: la pagina riporta l'avvertenza in testata, e un interruttore spegne pagina, Copertura e riga nella scheda (vedi "La pagina /trasporti").

### Fonti e feed

Tre feed GTFS e una fonte da OpenStreetMap. I nomi dei feed sono quelli di `--feed`.

- `roma`: GTFS statico di Roma Servizi per la Mobilità / Roma Capitale (autobus, tram e metro; operatori Atac, Troiani, ATR Mobility, BIS e Tuscia), da `https://romamobilita.it/sites/default/files/rome_static_gtfs.zip` ([dataset](https://dati.comune.roma.it/catalog/dataset/c_h501-d-9000)). Attribuzione: "Roma Servizi per la Mobilità / Roma Capitale, GTFS, CC BY-SA 4.0".
- `cotral`: autobus Cotral, solo il tratto dentro Roma Capitale (`http://travel.mob.cotralspa.it:7777/GTFS/GTFS_COTRAL.zip`; [pagina](https://cotralspa.it/open-data/)). Licenza non dichiarata dal titolare.
- `cotral-ferro`: Metromare e Roma-Viterbo, dal GTFS ferroviario di Cotral (`http://travel.mob.cotralspa.it:7777/GTFS/GTFS_FERRO.zip`). Stessa condizione.
- Ferrovie da OpenStreetMap (`data/tpl/ferrovie.json`, ODbL): FL1-FL8, Leonardo Express e Termini-Centocelle (oggi sospesa), con tracciato dentro Roma, stazioni e il rimando all'orario ufficiale. Metromare e Roma-Viterbo ci sono anche qui: se c'è il feed `cotral-ferro` prestano solo colore e pagina ufficiale.

I file di Cotral si scaricano solo in http (il server non ha un certificato valido). Nelle pagine pubbliche si linka la sua pagina https, mai il file.

Al 22 novembre 2026 (feed di Roma del 19/11, Cotral del 18/11 e dell'08/11) la lente ha 676 linee e 5.748 fermate raggruppate (8.927 paline del feed e le stazioni dei treni senza orari); `ferrovie.json` ha 12 linee e 85 stazioni, dall'estratto OpenStreetMap del 2 novembre 2026.

### Cosa arriva al sito

`data/tpl/` è la fonte. Il formato è `data/tpl/FORMATO.md` (formato 2; quello che esce sul sito è in fondo, "Sul sito"). Il build scrive in `dist/tpl/`, tutti della stessa generazione (`gen`):

- `tpl/rete.json` (formato 3, circa 1,8 MB, 0,44 MB compressi, caricato all'apertura della lente): le linee con tipo, sigla, capolinea, gestore, feed, colore e tracciato, e le fermate raggruppate con le linee che ci passano e dove vanno da lì. Lo scrive `prepara_rete_sito()` di `build.py`;
- `tpl/manifest.json` e `tpl/linee/<id>.json`: gli orari programmati, un file per linea (669 file, 5,7 MB in tutto, circa 950 KB compressi). La lente ne scarica uno solo quando apre una linea, e per una fermata quelli delle sue linee;
- `tpl/indice.json`: la copertura per area (formato 3), per la vista Copertura, la riga nella scheda dell'area e la pagina.

Il build controlla che manifest, `rete.json` e ogni file di linea abbiano lo stesso `gen`. Se un file di linea manca o è di un'altra generazione (per esempio un giro di `prepara_gtfs.py` lasciato a metà), il build non si ferma: esce con rete e fermate ma senza orari (niente `manifest.json` né `linee/` in `dist/tpl/`), lo scrive con un `ATTENZIONE` e la lente va avanti senza orari. Si rifanno i dati e si ricostruisce. Dati della generazione giusta ma non validi, invece, fermano il build.

### Cosa legge la lente

La lente legge la copia nel sito (`dist/tpl/`), aggiornata a ogni build. Gli orari reggono 8 date, da ieri a oggi+6: senza un aggiornamento la copia nel sito vale 6 giorni, poi la lente nasconde gli orari e dice da quando non sono aggiornati.

Per non dipendere da un build al giorno c'è l'origine remota: la cartella `tpl/` che il workflow notturno pubblica su GitHub Pages (vedi "Aggiornamento notturno"). In `build.py`, `TPL_REMOTO` (o la variabile d'ambiente `MAPPA_TPL_REMOTO`, che vale di più) è il suo indirizzo, per esempio `https://urbe-hub.github.io/quartieri-roma-2026/tpl/`. È accesa dal 26 novembre 2026 con quell'indirizzo; vuota (`MAPPA_TPL_REMOTO=` per un build), la lente legge solo la copia nel sito. Accesa:

- il build mette l'indirizzo nella pagina e aggiunge la sua origine a `connect-src` della CSP (spenta, la CSP resta quella di sempre). Solo `https`; `http://localhost` e `http://127.0.0.1` per le prove, mai in produzione;
- la lente chiede prima il `manifest.json` remoto. Lo usa se risponde entro 4 secondi, è del formato atteso e non è più vecchio della copia nel sito: allora prende da lì anche `rete.json` e i file di linea. Altrimenti, il ripiego: la copia nel sito. Mai file delle due origini insieme.

```bash
MAPPA_TPL_REMOTO=https://urbe-hub.github.io/quartieri-roma-2026/tpl/ python3 build.py --produzione
```

### Rigenerare i dati a mano

Le fermate, le linee e gli orari si rifanno con:

```bash
python3 prepara_gtfs.py <cartella-grezzi> [--feed roma,cotral,cotral-ferro] [--scarica] [--data AAAA-MM-GG] [--out <cartella>]
```

La cartella dei grezzi ha una sottocartella per feed (`roma/`, `cotral/`, `cotral-ferro/`) con lo zip, letto in streaming; con `--scarica` lo zip si scarica dall'indirizzo ufficiale. Scrive `manifest.json`, `linee.json`, `fermate.json` e `linee/` in `data/tpl/` (o in `--out`): prima in una cartella di appoggio, e solo se le verifiche passano sostituisce i file di prima. Usa solo la libreria standard; i grezzi non stanno nel repository. Codici d'uscita: 0 tutto bene, 3 file scritti ma con un feed saltato, 1 niente scritto.

Le ferrovie si rifanno dall'estratto OpenStreetMap, con pyosmium in un ambiente virtuale:

```bash
python3 -m venv <ambiente> && <ambiente>/bin/pip install osmium
<ambiente>/bin/python prepara_ferrovie.py centro-latest.osm.pbf
```

L'indice per area si rifà dai dati di `data/tpl/`:

```bash
python3 prepara_indice_trasporti.py [--tpl <cartella>] [--out <file>] [--parziale]
```

Scrive `data/tpl/indice.json`; legge anche `data/copertura/copertura.json` (esagoni e abitanti), `data/quartieri-2026.simplified.geojson` e `data/copertura/classifica-giudizi.json`. Prima di calcolare controlla che i dati siano completi nel giorno misurato; se non lo sono esce con codice 2 e lascia l'`indice.json` di prima. Il build si ferma se `rif`, `generato` o `gen` dell'indice non sono quelli del manifest: l'indice va rifatto ogni volta che cambiano i dati di `data/tpl/`.

Per rifare tutto in un colpo:

```bash
python3 aggiorna_trasporti.py --grezzi <cartella> --scarica --aggiorna-copia
```

Scarica i feed, lancia `prepara_gtfs.py` per la data di oggi a Roma, fa i suoi controlli, rigenera l'indice e `rete.json`, e con `--aggiorna-copia` aggiorna `data/tpl/` (dati e indice; `rete.json` lo scrive il build): o tutto, o niente. Con `--out <cartella>` scrive anche la cartella da pubblicare, la stessa del workflow notturno. Poi `python3 build.py`.

### Verifiche bloccanti

`prepara_gtfs.py` scrive solo se il confronto con il feed grezzo torna (ogni passaggio del feed nei file, minuto per minuto), se le corse di ogni data tornano tutte e se ogni file sta sotto i 2 MB; per Cotral, nessuna fermata fuori dal confine di Roma. Un feed che non è `roma` e non passa si salta per intero (`manifest.saltati`, codice 3); se è `roma`, lo script si ferma. `prepara_indice_trasporti.py` ha le sue verifiche, e `build.py` controlla generazione, versioni, id, colori, tracciati e indirizzi di ogni file prima di scrivere `tpl/rete.json`, riscrive campo per campo il manifest e ogni file di linea, e fa passare tutto dal controllo `check_zero_footprint.py`.

### Scegliere i feed

Chi non vuole pubblicare dati di Cotral genera senza:

```bash
python3 aggiorna_trasporti.py --grezzi <cartella> --feed roma --aggiorna-copia
```

L'indice si rifà sugli stessi feed, quindi la quota di Roma cambia. Senza Cotral mancano gli autobus Cotral; Metromare e Roma-Viterbo tornano da `ferrovie.json`, coi soli tracciati e stazioni. La fonte e la licenza mostrate nella lente e nella pagina sono quelle dei feed presenti.

### Aggiornamento notturno

Il workflow `.github/workflows/aggiorna-trasporti.yml` (alla radice del repo pubblico) gira ogni notte alle 3:23 UTC (4:23 di Roma con l'ora solare, 5:23 con la legale): scarica i feed, lancia `aggiorna_trasporti.py`, che rigenera dati, indice e `rete.json`, e pubblica su GitHub Pages la cartella `tpl/` (`manifest.json`, `rete.json`, `indice.json`, `linee/`, più `linee.json`, `fermate.json` e `ferrovie.json` per il confronto della notte dopo). Si pubblica solo se tutte le verifiche passano: quelle di `prepara_gtfs.py` e dell'indice, il confronto con la generazione pubblicata (linee, fermate e corse che non crollano) e la stessa generazione (`gen` e `rif`) in tutti i file. Se qualcosa non torna, compreso un indice che non si può calcolare perché un feed è saltato, non pubblica niente: resta online la generazione di ieri e si apre una issue con il riepilogo, che dice anche fino a quando valgono gli orari rimasti online. Una pubblicazione con un avviso (un feed rimasto fuori, corse non confrontabili) apre una issue di avviso. Da Actions > aggiorna-trasporti > Run workflow si rilancia a mano, scegliendo i feed o saltando il confronto dopo aver controllato un cambio vero. Il workflow non pubblica il sito, non fa commit e non usa segreti. Nel repository privato è inerte (GitHub legge solo la `.github/` della radice).

Alla pubblicazione, due passi del titolare, in quest'ordine:

1. attivare GitHub Pages sul repo pubblico, con sorgente "GitHub Actions" (Settings > Pages), e lanciare una volta il workflow a mano; controllare che `https://<utente>.github.io/<repo>/tpl/manifest.json` risponda;
2. accendere `TPL_REMOTO` in `build.py` con quell'indirizzo (o passarlo con `MAPPA_TPL_REMOTO`), ricostruire e pubblicare il sito.

Finché non sono fatti, la lente legge solo la copia nel sito: regge 6 giorni dal giorno dei dati, poi nasconde gli orari finché non si rifanno i dati e il build.

### La pagina /trasporti

La pagina `/trasporti` (`trasporti.template.html`, in `dist/trasporti/index.html`) dice quanti residenti hanno un mezzo frequente vicino, area per area: numero di Roma, mappetta in SVG, due liste (le aree meno servite e quelle al limite), le aree non misurate, metodo e limiti. Tutti i numeri vengono da `data/tpl/indice.json` (formato 3), letto e validato a build.

La misura: un esagono abitato (gli stessi della pagina dei 15 minuti) è servito se il punto dove abita la sua gente sta entro 400 metri in linea d'aria da una fermata di superficie con almeno 6 passaggi all'ora fra le 7 e le 10, o entro 800 metri da una stazione di metro o di treno con la stessa frequenza in un verso. Un'area è "non misurata" se almeno il 10% dei suoi residenti abita entro 800 metri da una stazione di una linea senza orari (le FL e il Leonardo Express) e meno del 90% dei residenti è servito.

L'interruttore: la costante `INDICE_TRASPORTI_NEL_RILASCIO` di `build.py`, o la variabile d'ambiente `MAPPA_INDICE_TRASPORTI` (`1` acceso, `0` spento), che vale di più. Spento, il build non scrive né la pagina né `tpl/indice.json`: la lente resta con la sola Rete, senza il tasto Copertura e senza la riga nella scheda dell'area.

## Dati e rigenerazione

I dati sono già pronti in `data/`: confini di quartieri e municipi, stradario, servizi, scuole e presidi. Il build usa solo quei file.

Gli script `importa_dati.py`, `importa_servizi.py`, `prepara_scuole.py`, `prepara_servizi_15_minuti.py`, `prepara_rete_pedonale.py`, `prepara_rete_bici.py` e `prepara_trasporti.py` descrivono come sono stati ottenuti, partendo dai servizi WFS del geoportale di Roma Capitale, dall'anagrafe del Ministero dell'Istruzione e del Merito e dall'estratto OpenStreetMap. Due script prendono la cartella delle fonti da riga di comando: `prepara_servizi_15_minuti.py <cartella fonti> [civici_*.csv ...]` (o con la variabile `MAPPA_FONTI`) e `icone/prepara_icone_app.py [<cartella illustrazioni>]` (o `MAPPA_ILLUSTRAZIONI`). Le farmacie vengono dall'anagrafe del Ministero della Salute (solo quelle attive alla data del file): `prepara_farmacie.py <FRM_FARMA_5_AAAAMMGG.csv> <civici_*.csv ...>` aggancia l'indirizzo ufficiale ai numeri civici di Roma Capitale e riscrive solo la categoria farmacie di `data/servizi/servizi.json`. Va lanciato dopo `importa_servizi.py`, che scrive ancora le farmacie del Piano dei Servizi. I dati attuali sono quelli del file del 30/10/2026, scaricato dalla [pagina del dataset](https://www.dati.salute.gov.it/it/dataset/farmacie/) (licenza IODL 2.0).

Le stazioni della metro, le fermate del tram e le stazioni dei treni vengono dall'estratto OpenStreetMap: `prepara_trasporti.py centro-latest.osm.pbf` legge le linee (relazioni route della metro A, B, B1 e C, dei tram ATAC, delle FL, del Leonardo Express, della Metromare e della Roma-Viterbo), le aggancia alle stazioni e riscrive solo le categorie metro, tram e treno di `data/servizi/servizi.json`. Va lanciato dopo `importa_servizi.py` e `prepara_farmacie.py`. Le fermate della B1 (Annibaliano, Libia, Conca d'Oro, Jonio) hanno la linea B1, Bologna B e B1. Le stazioni ferroviarie senza linea nelle relazioni prendono la linea dai binari che le attraversano; Val d'Ala (FL2: sta sui binari della FL1, ma ci fermano solo i treni per Tivoli) e Vigna Clara (FL3), che OpenStreetMap non lega a nessuna FL, sono nella tabella `LINEE_MANCANTI_IN_OSM` dello script. Le stazioni chiuse per lavori (oggi Sacrofano, per il raddoppio della Roma-Viterbo, con bus sostitutivi Cotral) sono nella tabella `CHIUSE`: restano sulla mappa come "chiuse per lavori", con la nota, e non contano nei 15 minuti. Restano fuori le stazioni che in OpenStreetMap non hanno nessuna linea.

Rigenerare i dati dipende da fonti esterne che non sono incluse in questo repository (estratti, elenchi dei civici, file degli enti), quindi non fa parte del normale ciclo di build.

Una nota sullo stradario: `data/strade/` (14.908 vie) viene dallo strato DIPPC:stradario_municipio del geoportale. Rispetto allo strato di oggi mancano circa 46 nomi, per lo più tratti brevi (fra questi Via Paolo VI, Via del Casale di San Paolo, Via Maremmana II, Viale Pariole, Piazza Ravenna, Largo Collodi): chi li cerca non li trova finché lo stradario non viene rigenerato. Via Cassia Antica non c'è né qui né nello strato del geoportale (esistono solo Via Cassia e Via Cassia Nuova). I nomi che finiscono con un numero ("Via Ragazzi del '99", "Largo Tre Giugno 1849") e quelli con un numerale romano ("Piazza Umberto I") sono corretti all'importazione da `importa_dati.py`.

Nella fonte GeoRoma sette nomi di quartiere usano l'apostrofo al posto dell'accento (per esempio "LAMARO - CINECITTA'"). Lo script `importa_dati.py` li corregge all'importazione, e il build li corregge anche nel bundle, quindi la mappa mostra i nomi con l'accento.

## Fonti e licenze

Il codice è sotto licenza MIT (vedi `LICENSE`). I dati, le librerie e i font hanno ciascuno la propria licenza, elencata in `THIRD_PARTY.md`: GeoRoma di Roma Capitale, PEG 2026-2028, Annuario statistico e pagine progetti di Roma Capitale, OpenStreetMap (ODbL), Ministero dell'Istruzione e del Merito (IODL 2.0), Ministero della Salute (IODL 2.0), AGENAS, Regione Lazio, GHS-POP della Commissione europea (CC BY 4.0), Leaflet, MapLibre GL, il font Montserrat e lo script delle statistiche (Umami). Il nome e il logo di Urbe Hub, anche nell'immagine per i social, non sono coperti dalla licenza MIT.

## Mappa di base

La 2D usa le tile raster di OpenStreetMap (`tile.openstreetmap.org`), con la dicitura © OpenStreetMap contributors. L'indirizzo sta nel template `mappa-quartieri.template.html` (`window.MAPPA_TILE_URL`). Il server pubblico di OpenStreetMap è pensato per un uso leggero (circa 28 richieste per visita in 2D): se il traffico cresce conviene passare a un altro fornitore.

La 3D usa le tile vettoriali di OpenFreeMap (`tiles.openfreemap.org`: gratis, senza chiave, dati OpenStreetMap nello schema OpenMapTiles), con lo stile "Liberty" adattato da noi:

- lo stile originale sta in `vendor/openfreemap/liberty.json`, con licenze e provenienza accanto;
- il build lo adatta con `stile_base_3d` (`build.py`) e lo scrive dentro `dist/3d/vista-3d.js` al posto del marcatore `/*<<BASE_3D>>*/null`;
- l'adattamento mette i nomi in italiano e in Montserrat, toglie il rilievo Natural Earth, i nomi di località e i confini di OpenStreetMap e le fermate dei bus fra i luoghi, e mette gli edifici in rilievo con l'altezza di OpenStreetMap;
- i glifi Montserrat delle etichette stanno in `vendor/glifi/` (come sono fatti in `vendor/glifi/LEGGIMI.md`) e il build li copia in `dist/3d/glifi/`. Le icone dei luoghi arrivano dallo sprite di OpenFreeMap.

Uso del suolo, strade e acqua stanno sotto le tessere di Roma e dei municipi. Nell'area la tessera sale, più bassa di prima (`AREA_PARETE` in `vista-3d/vista-3d.js`), e attorno la città ha gli edifici in rilievo. Sul tetto c'è la stessa base vista dall'alto: una seconda mappa MapLibre nascosta (una per apertura della 3D, una foto alla volta) la disegna sul riquadro dell'area, e la sua immagine diventa la carta del tetto, con la via e le piste dipinte sopra (`fotografa`). Gli edifici dell'area salgono con la tessera: la stessa mappa nascosta ne raccoglie piante e altezze dalle tile di zoom 14 (`raccogliEdifici`), si tengono quelli tutti dentro il contorno e lo strato `edifici-tetto` li estrude sopra il tetto, alla quota della tessera (un feature-state scritto a ogni fotogramma con le pareti). Le zone più grandi, oltre nove blocchi di tile, restano col tetto piatto. Con `TESSERA_AREA = false` l'area non sale: resta la città vera a terra, coi nomi delle vie, il bordo amaranto e la via o le piste disegnate a terra.

### Passaggi senza scatti in 3D

La regola: in 3D niente cambia colore o compare di colpo, e nessun passaggio riscrive un'espressione di stile (MapLibre rifarebbe tutte le tessere della sorgente).

- **Fuori Roma.** La maschera è il mondo con un buco per pezzo del contorno di Roma (l'unione dei municipi, `contorno_unione` in `build.py`, nel template come `ROMA_CONTORNO`). Con un buco per municipio i buchi si toccavano e la triangolazione copriva pezzi di Roma di chiaro.
- **Tetto.** Finché la carta non c'è, il tetto è il fondo crema velato del colore del municipio, lo stesso tono della carta finita; la carta entra sfumando in 150 ms (`CARTA_MIX`). Il tetto si disegna prima delle pareti, così la faccia di cima del blocco non traspare.
- **Tessere che salgono e scendono** (area, uscente, municipio, Roma): sotto i 2 m non si disegnano; sopra, l'opacità sale sui primi 120 m (`SFUMA_M`, `sfuma`; al più metà della quota d'arrivo per le aree basse da vicino).
- **Modi degli strati delle aree.** Le espressioni di `aree-fill`, `aree-retino`, `aree-linea` e `aree-linea-lente` si scrivono una volta sola (`espressioni`). La lente piatta e l'accenno sotto gli edifici dell'area sono fattori uguali per tutte le aree, scritti come feature-state (`q` e `a`, `fattoreAree`, 300 ms).
- **Dalla 2D alla 3D.** La camera nasce piatta sul riquadro che la 2D guardava (`vista2D` di `Vista3D.apri`) e da lì si inclina verso la selezione. La base resta coperta dal fondo, edifici compresi, finché le sue tile non ci sono (`scopriBase`, al più 4 s).
- **Dalla 3D alla 2D.** In Quartieri la 2D riparte dal punto che la 3D guardava (`chiudi3d`, senza animazione); i 15 minuti hanno il loro inquadramento.
- **Nomi delle aree.** I nomi escono ed entrano sfumando, anche quelli coperti da un altro (`v3d-esce`, `v3d-entra`, `v3d-coperta`, sulla pillola: sull'elemento del marcatore MapLibre scrive l'opacità in linea). Nel cambio d'area i nomi delle aree vicine a entrambe restano dove sono.
- **Link e indietro.** Un link `#3d/<area>` (o municipio, o Roma) a 3D aperta ci porta la 3D, anche dalla lente Ciclabili. L'indietro del browser dalla 3D alla voce della 2D lasciata col tasto 3D porta alla 2D la scelta fatta in 3D, come il tasto 2D (`hashIngresso` in `aggancio.js`).

### Prestazioni della 3D

- Le estrusioni sono opache: edifici della base `#E7E0D8` pieno (il tono di prima, `#E6DFD7` al 90% sul fondo), Roma in rilievo a 1. Sotto 1 MapLibre disegna in due passate (profondità e colore): nella lente 15 minuti circa +20% di fotogrammi.
- I passaggi di visibilità e di Roma in rilievo animano solo le aree nel riquadro del passaggio (`riquadroPassaggio`: la vista di adesso e quella d'arrivo, rifatto ogni 6 fotogrammi); le altre vanno subito al valore finale. La visibilità va a passi di 1/50.
- I servizi si rifanno 180 ms dopo la fine di uno zoom (`zoomFinito`), riusano i marcatori dei segni che restano (`chiaveSegno`: si aggiornano misura e posto) e la spinta cerca le coppie in ordine di x, non tutte.
- `quota()` gira a ogni movimento: offset e `data-quota` si riscrivono solo quando cambiano.
- La sorgente della base chiede tile solo dentro i limiti della camera (`bounds` = `limiti` in `stileBase`): inclinata, MapLibre chiedeva le tile d'orizzonte fino a 44-45°N, sotto la maschera.
- La mappa nascosta del tetto (`fotografa`) tiene al più 24 tile, a riposo ha la tela di 1x1 px, e per raccogliere gli edifici accende solo lo strato degli edifici.

### Le lenti in 3D

Il selettore "Cosa vuoi vedere" resta sopra la 3D. Quartieri è la 3D di sempre (tessere, municipi, aree). 15 minuti resta in 3D: la 3D passa alla modalità piatta e il calcolo è quello della 2D, acceso come in 2D, col suo pannello sopra la 3D (a piedi o in bici, l'elenco, "Filtra i servizi" su telefono). Anche Ciclabili, Trasporti, Acqua e Caldo restano in 3D, nella stessa modalità piatta, col pannello della lente sopra la 3D. La Caccia ai muri usa la stessa modalità piatta come lente sua, "caccia" (vedi "Caccia ai muri").

La modalità piatta è una sola per tutte le lenti (`entraLente` in `vista-3d/vista-3d.js`): le tessere scendono a terra, riempimenti e retini delle aree vanno a zero e i contorni delle aree passano a quelli sottili e neutri (`aree-linea-lente`, coi filtri per tipo) con una dissolvenza (il fattore `q`, vedi sopra), i confini dei municipi restano quelli di sempre, i nomi delle aree sono uno strato di testo discreto (`lente-nomi`), e si accende la base vera: strade, edifici in rilievo, nomi delle vie, dell'acqua e delle stazioni. Le piste accese stanno a terra. Il tocco sulla mappa non sceglie aree. La selezione resta da parte: uscendo dalla lente la 3D torna dov'era, con la sua camera, la tessera e la scheda.

Nei 15 minuti il tocco sulla 3D (o il segnaposto trascinato) chiama `q15Piazza` della 2D; punto, strade e servizi della 2D arrivano alla 3D da `quindiciA3D` (`aggancio.js`) e si disegnano a terra, sotto gli edifici: le strade sottili come in 2D, l'alone largo su una tela sola stesa a terra (con le linee di MapLibre i tratti sovrapposti si scurirebbero), le icone e i grappoli dei servizi come nell'area. La camera vola inclinata sul calcolo, fuori dal pannello. La Leaflet coperta ha lo stesso calcolo: tornando in 2D i 15 minuti sono già lì, sullo stesso punto, e dalla 2D coi 15 minuti accesi il tasto 3D apre la lente sullo stesso punto. L'hash è `#3d/15` senza punto e `#3d/15=lat,lon` (`,bici` in bici); in 2D resta `#15=`.

In Ciclabili la lente resta quella della 2D (`lenteSegna`): pannello, caselle degli strati, scheda, ricerca e timeline, accesi anche sulla Leaflet coperta. Le piste arrivano alla 3D da `biciplanA3D` (template, riassegnata in `aggancio.js`) e si disegnano a terra con `Vista3D.biciplan`: percorribili (OSM), in corso, previste e GRAB coi colori e gli spessori della 2D (un poco più larghi da vicino), le caselle che li accendono, la scheda aperta con le sue linee accese e il resto attenuato, la via cercata. Le piste stanno sotto gli edifici in rilievo: MapLibre disegna le linee a terra col test di profondità, quindi un edificio davanti copre il tratto dietro di lui comunque le si ordini, e da sopra si vede la città vera. Le piste di Quartieri (la casella della legenda) nella lente si spengono, sono già fra le percorribili. Il tocco sulla 3D porta la tratta del Biciplan più vicina entro 9 px (poi la linea di OSM) e apre la stessa scheda della 2D; a vuoto la chiude. La timeline è della 2D: un anno diverso da Oggi torna in 2D, con la lente e l'anno. Il tasto 2D lascia la 2D nella lente, sul punto che la 3D guardava; dalla 2D nella lente il tasto 3D parte da ciò che la 2D guardava. Un'area scelta dall'elenco o dalla ricerca, Esc (a scheda chiusa) e "Quartieri" riportano la 3D di prima. L'hash è `#3d/ciclabili`, `#3d/ciclabili=grab` o `#3d/ciclabili=<tratta>`; in 2D resta `#ciclabili`.

In Acqua la lente resta quella della 2D (pannello, caselle, schede, «Vicino a me»). I punti arrivano alla 3D una volta sola da `acquaA3D` (template, riassegnata in `aggancio.js`) e si disegnano con `Vista3D.acqua`: nasoni, altre fontanelle e case dell'acqua coi colori della 2D, l'anello amaranto sui punti della scheda e il punto blu della posizione. A differenza delle altre lenti questi strati stanno sopra edifici e nomi: un punto sul marciapiede finirebbe dietro il palazzo davanti. Il tocco porta la chiave del punto acceso più vicino entro 10 px (15 su telefono) e apre la stessa scheda della 2D; a vuoto la chiude. Esc chiude la scheda, poi il foglio aperto del telefono, poi torna a Quartieri. Il tasto 2D lascia la 2D nella lente con la stessa scheda, sul punto che la 3D guardava.

In Caldo le aree si colorano in 3D con gli stessi colori della 2D: li manda `caldoA3D` (template, riassegnata in `aggancio.js`) a `Vista3D.caldo`, a ogni cambio fra Caldo e Verde. Le aree colorate stanno sotto edifici e nomi, con gli edifici trasparenti per lasciarle leggere. Tocco, Esc e tasto 2D fanno come in Acqua, con la scheda dell'area al posto di quella del punto.

Per una lente nuova in 3D:

- in `aggancio.js`, `lenteIn3D` deve rispondere `true` per il suo nome (oggi `quartieri`, `15`, `ciclabili`, `trasporti`, `acqua` e `caldo`), e la lente entra con `Vista3D.lente(nome, { tocco, margini })`: `tocco({ lng, lat })` riceve i tocchi sulla mappa (nella lente Ciclabili anche `pista`), `margini()` dice quanti px della 3D coprono i pannelli della 2D (la camera della lente li evita, `paddingLente`; `marginiLente(pannello)` li calcola); esce con `Vista3D.lente("quartieri")`;
- in `vista-3d.js` gli strati della lente si creano una volta in `aggiungiLayer`, sotto `S.primaSopra` (sotto edifici e nomi), si accendono e spengono in `stileLente` (o in una funzione come `bpStile`; colori, larghezze ed espressioni restano quelli della creazione, cambiano solo visibilità, opacità costanti o feature-state) e si riempiono con una funzione come `quindici` o `biciplan` (sorgenti già create, `setData`), vuotata in `esciLente` e nel passaggio da una lente piatta all'altra (`entraLente`).

Gli host delle tile vanno anche nell'header Content-Security-Policy-Report-Only (`csp_report_only` in `build.py`): `https://tile.openstreetmap.org` per la 2D, `https://tiles.openfreemap.org` per la 3D.

## Uso su telefono

Sotto i 720 px di larghezza la mappa cambia cornice, e il desktop resta com'è:

- la testata sta in una riga, con i tasti (i) e (?)
- sulla mappa restano la barra con indietro, ricerca (aree e vie) e 2D | 3D, e il tasto posizione
- in basso il cartiglio con Elenco e Livelli
- la scheda d'area è un foglio basso (Servizi, 15 minuti, Condividi) che si tira su per i dettagli
- Servizi e Livelli sono fogli a parte: il foglio Servizi prende il posto della scheda, con tutte le categorie accese di partenza (si spengono quelle che non servono), mentre il foglio Livelli porta legenda e filtri per tipo
- ogni foglio ha una maniglia: un tocco lo alza o lo abbassa, trascinarlo in giù lo abbassa di un gradino

La stessa cornice vale in 3D.

## Il municipio in cifre

Quando si sceglie un municipio, il suo riquadro mostra "Il Municipio X in cifre": nella barra laterale della 2D e nel cartiglio della 3D su desktop, nel cartiglio in basso su telefono (in forma corta). Dentro un'area non compare: sono cifre del municipio, non delle sue aree. Le cifre sono due:

- la spesa del municipio per abitante: gli stanziamenti di spesa (competenza 2026) che il PEG 2026-2028 di Roma Capitale (Allegato A, DGC 110/2026) assegna alle strutture del municipio, divisi per i residenti al 31/12/2025 (Annuario statistico 2025, Tab. 1.2), con la posizione fra i 15 municipi (1° = valore più alto). Non sono pagamenti e non comprendono la spesa dei dipartimenti centrali sul territorio;
- i progetti PNRR e Giubileo 2025 collocati in un solo municipio, dalle pagine progetti di Roma Capitale: il numero e la somma dei fondi del programma assegnati (non pagamenti). Un progetto senza importo conta nel numero ma non nella somma, e la scheda lo dice ("di cui N senza importo"). Restano fuori i progetti su più municipi o su tutta la città.

Le cifre stanno in `data/municipi-in-cifre.json` e il build le inlina nel bundle: la mappa non chiede niente ad altri siti. Le scrive `prepara_municipi_in_cifre.py <cartella data/snapshot>` (o con la variabile `MAPPA_CONTI_SNAPSHOT`) dagli snapshot di Roma in chiaro, il sito dei conti dei municipi, con le sue stesse regole, così la scheda e il sito dicono lo stesso. Il link "Tutti i conti del Municipio X →" apre la pagina del municipio su quel sito in una nuova scheda. Nome e indirizzo del sito stanno in un solo punto, `SITO_CONTI` in `build.py`.

## La scheda del servizio

Un clic o un tocco su un'icona dei servizi, o su una voce dell'elenco di un grappolo, apre la scheda del servizio: su desktop un riquadro ancorato all'icona, su telefono un foglio dal basso. Mostra categoria, nome, indirizzo, area e municipio. Per le scuole aggiunge, quando ci sono, l'istituto di riferimento, i posti e le sezioni dei nidi e delle infanzie comunali, un eventuale avviso di chiusura per lavori, il sito e il collegamento a Scuola in Chiaro. Dalla scheda parte il calcolo dei 15 minuti dal servizio stesso.

Nella scheda dei 22 pronto soccorso ci sono le persone in attesa adesso, divise per codice colore, quelle in trattamento e l'ora del dato, dal report pubblico della Regione Lazio «Pronto Soccorso - Accessi in tempo reale» (si aggiorna circa ogni minuto). I numeri si chiedono solo quando la scheda si apre e non colorano la mappa: niente classifiche fra ospedali. Se il dato ha più di 20 minuti o la fonte non risponde, al posto del numero c'è il link alla pagina della Regione. Sempre accanto: 112 per le emergenze, 116117 per i problemi non urgenti, e che in pronto soccorso si entra in ordine di gravità. Il report non ha un'API documentata: lo legge la funzione Vercel `api/pronto-soccorso.js` sullo stesso dominio, con una copia di 60 s e senza log (contratto e prove in `api/README.md`). `PS_NEL_SITO = False` in `build.py` (o `MAPPA_PRONTO_SOCCORSO=0` per un build solo) la spegne, e la scheda torna com'era.

## Struttura

```
build.py                         builder: inlina dati, Leaflet, font e logo, esegue il controllo finale
mappa-quartieri.template.html    template unico (veste e logica della mappa)
antenne.template.html            pagina Antenne (beta), autoportante
vista-3d/                        modulo della vista 3D e aggancio alla 2D
vendor/                          Leaflet, MapLibre GL, font Montserrat, con le rispettive licenze
brand/                           logo Urbe Hub e immagine per i social (esclusi dalla licenza MIT)
icone/                           icone dei servizi (SVG) e lo script che le prepara
data/                            dati pronti per il build
check_zero_footprint.py          controllo sul bundle, eseguito dal build
test_build.py                    test del build
test_zero_footprint.py           test del controllo
test_accorpamento.py             test dei servizi doppi
test_antenne.py                  test dei dati delle antenne
test_build_antenne.py            test della pagina Antenne nel build
prepara_antenne.py               pratiche dei Municipi II e V e civici per la pagina Antenne
importa_dati.py                  confini e stradario, da WFS di Roma Capitale
importa_servizi.py               Piano dei Servizi, unito a scuole e presidi
prepara_scuole.py                scuole e nidi (con --dettagli per le schede)
prepara_farmacie.py              farmacie dall'anagrafe del Ministero della Salute
prepara_servizi_15_minuti.py     case della comunità e pronto soccorso
prepara_rete_pedonale.py         rete pedonale da OpenStreetMap
prepara_rete_bici.py             rete per la bici e piste ciclabili da OpenStreetMap
prepara_trasporti.py             stazioni della metro, fermate del tram e stazioni dei treni da OpenStreetMap
prepara_gtfs.py                  linee, fermate e orari dai GTFS di Roma e Cotral (data/tpl/)
prepara_ferrovie.py              ferrovie e stazioni dentro Roma da OpenStreetMap (data/tpl/ferrovie.json)
prepara_indice_trasporti.py      copertura dei trasporti per area (data/tpl/indice.json)
aggiorna_trasporti.py            rifà dati e indice dei trasporti in un colpo (anche il workflow notturno)
trasporti.template.html          la pagina /trasporti
prepara_copertura_15_minuti.py   copertura dei 15 minuti a esagoni (spenta in questo rilascio)
prepara_municipi_in_cifre.py     spesa per abitante e progetti PNRR e Giubileo 2025 per municipio
prepara_acqua.py                 fontanelle e case dell'acqua dal geoportale di Roma Capitale (data/acqua/)
prepara_caldo.py                 temperatura del suolo d'estate e vegetazione per area, da Landsat (data/caldo/)
prepara_rifiuti.py               centri di raccolta, abiti usati e farmaci scaduti dal geoportale (servizi)
prepara_bagni.py                 bagni pubblici gratuiti da OpenStreetMap, controllati uno per uno (servizi)
```

## Contatti

hello@urbe.build
