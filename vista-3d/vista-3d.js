/*
 * Vista 3D della mappa "Quartieri di Roma 2026" (MapLibre GL, vendorizzato in vendor/maplibre-gl/).
 *
 * Modulo a parte: il build lo copia in dist/3d/ e la mappa 2D lo scarica solo al primo
 * "3D". Non carica dati: riceve dalla 2D aree, municipi, registro delle categorie e
 * servizi gia' pronti (contratto in window.Vista3D.apri, sotto) e restituisce cosa si
 * sceglie. Niente layer di testo (servirebbero i glyph di un servizio esterno): nomi,
 * etichette delle aree e cartiglio (piccolo, solo a Roma e nel municipio: nell'area c'e' la
 * scheda della 2D) sono HTML sovrapposto; i numeri dei grappoli sono
 * immagini disegnate al volo.
 *
 *   Vista3D.supportato()          -> true se il browser ha WebGL
 *   Vista3D.apri(opt)             -> crea l'unica istanza di Map dentro opt.contenitore
 *     opt.contenitore             elemento vuoto, gia' visibile
 *     opt.aree, opt.municipi      FeatureCollection della 2D (aree gia' decodificate)
 *     opt.palette, opt.amaranto   colori dei municipi (stessa rampa della 2D) e del brand
 *     opt.romani                  { "8": "VIII", ... }
 *     opt.tipi                    { "QUARTIERE": "Quartiere", ... }
 *     opt.categorie               registro delle categorie dei servizi (SERVIZI_CATEGORIE: chiave,
 *                                 gruppo, etichetta, singolare...)
 *     opt.gruppi                  gruppi del registro, in ordine (SERVIZI_GRUPPI: chiave, etichetta)
 *     opt.attive                  { chiave: bool }, lo stesso oggetto della 2D (caselle)
 *     opt.icone                   { chiave: svg }, le icone illustrate della 2D (ICONE_SVG)
 *     opt.grappolo                (punti) -> html dentro il grappolo, quello della 2D (htmlGrappolo)
 *     opt.servizi()               Promise dei punti [{ props: {categoria, nome, codice_area,
 *                                 municipio}, latlng: {lat, lng} }] o null se non disponibili
 *     opt.tipiAttivi              { RIONE: bool, QUARTIERE: bool, "ZONA FUNZIONALE": bool }, i filtri
 *                                 per tipo della 2D (activeTipi); assente: tutti accesi
 *     opt.selezione               { tipo: "roma" } | { tipo: "municipio", arabo } | { tipo: "area", codice }
 *     opt.riduciMovimento         true: niente voli ne' crescite, si salta allo stato finale
 *     opt.mobile                  true su telefono (window.MAPPA_MQ_TELEFONO)
 *     opt.onSeleziona(sel)        ogni scelta fatta in 3D (tocco, vista d'insieme, municipio)
 *     opt.onArea(props|null)      a ogni ingresso in un'area (proprieta' della feature, per la
 *                                 scheda della 2D) e all'uscita dal livello area (null)
 *     opt.scheda()                l'elemento della scheda sopra la 3D (o null): a livello area
 *                                 la camera inquadra l'area nello spazio libero accanto (desktop)
 *                                 o sopra (telefono), e le etichette non le finiscono sotto
 *     opt.cartiglio()             telefono, a Roma e nel municipio: px occupati in basso dal cartiglio
 *                                 della 2D sopra la 3D (0 se non c'e'), la camera ci inquadra sopra
 *     opt.alto()                  facoltativa, telefono: px occupati in alto sopra la 3D (la card della
 *                                 guida), se piu' dei 96 della barra della ricerca
 *     opt.pannello()              px da lasciare liberi a destra per il pannello Servizi sopra la 3D
 *                                 (0 se non c'e'): a livello area su desktop la camera li evita
 *     opt.compattaPannello(si)    facoltativa: riduce (true) o ripristina (false) il pannello Servizi alla sola testata;
 *                                 true restituisce se ha cambiato qualcosa
 *     opt.onErrore(messaggio)     la 3D non puo' continuare (WebGL perso, Map non creata)
 *     opt.via                     facoltativa: la via aperta, come in Vista3D.via
 *     opt.ciclabili               facoltativa: le piste ciclabili accese, come in Vista3D.ciclabili
 *     opt.lente                   facoltativa: la lente d'apertura { nome, tocco, margini }, come Vista3D.lente
 *     opt.ingresso                facoltativa, solo per Roma all'avvio: la 3D nasce sotto l'intro,
 *                                 piatta, sovrapposta al disegno e con lo stesso aspetto (fondo crema,
 *                                 il solo contorno di Roma), e aspetta il via; al via Roma si compone
 *                                 tessera per tessera ("il mosaico", vedi attendiIngresso).
 *                                 { disegno() -> { ovest, est, nord, sud, left, top, width } (il
 *                                   rettangolo del disegno nella finestra) o null (intro finita: la
 *                                   camera parte dall'inquadratura piatta di Roma),
 *                                   contorno() -> anelli del contorno di Roma in gradi
 *                                   [[[lon, lat], ...], ...] (gli stessi punti del tratto) o null,
 *                                   breve -> true alla seconda visita: mosaico compresso,
 *                                   pronta(allinea, parti, salta) -> la mappa e' disegnata nella posa
 *                                   del disegno; allinea() la rimette sul disegno (finestra cambiata),
 *                                   parti(breve) inclina la camera e fa cadere le tessere (breve ===
 *                                   true: versione breve, l'intro non c'e' piu'), salta() porta
 *                                   subito alla Roma di sempre, senza animazioni,
 *                                   conta(atterrate, totali) -> tessere a terra per tipo, cumulative
 *                                   ({ RIONE, QUARTIERE, "ZONA FUNZIONALE" }), al piu' una volta per
 *                                   fotogramma e solo quando cambiano,
 *                                   composta() -> l'ultima tessera e' a terra (la discesa verso la
 *                                   Roma di sempre e' gia' partita); una volta sola, mai dopo salta() }
 *   Vista3D.seleziona(sel)        vola a una selezione decisa fuori (elenco, municipio)
 *   Vista3D.filtraTipi(attivi)    i filtri per tipo cambiati nella 2D (stessa forma di opt.tipiAttivi)
 *   Vista3D.attiveCambiate()      le caselle del pannello Servizi della 2D sono cambiate: rilegge
 *                                 opt.attive e ridisegna i servizi (icone nell'area, numeri nel municipio)
 *   Vista3D.via(v)                la via aperta { nome, linee: [[[lon, lat], ...]] } (o null): si dipinge
 *                                 sul tetto delle tessere d'area che attraversa
 *   Vista3D.ciclabili(d)          le piste ciclabili accese nella 2D { piste: [[[lon, lat], ...], ...],
 *                                 corsie: [...] } (o null, spente): si dipingono sul tetto della
 *                                 tessera d'area, ritagliate sul contorno, sotto la via. A terra solo nelle
 *                                 lenti piatte, non in Ciclabili (le ha gia' Vista3D.biciplan): altrove finirebbero sotto le tessere.
 *   Vista3D.lente(nome, opz)      la lente della 3D (vedi "lenti: la 3D piatta"). "quartieri" (o null): la 3D
 *                                 di sempre; uscendo da un'altra lente torna la selezione corrente con la sua
 *                                 camera (tessere, scheda, servizi). Ogni altro nome e' la modalita' piatta,
 *                                 uguale per tutte le lenti: tessere a terra e senza colore, confini sottili
 *                                 delle aree (coi filtri per tipo) e dei municipi, nomi delle aree discreti,
 *                                 la base vera (strade, edifici in rilievo, nomi delle vie, stazioni), le piste
 *                                 accese (Vista3D.ciclabili) a terra. opz (facoltativo):
 *                                   tocco({ lng, lat })  ogni tocco sulla mappa (e il segnaposto trascinato):
 *                                                        nella lente il tocco non sceglie aree
 *                                   margini()            -> { top, right, bottom, left }: px della 3D coperti
 *                                                        dalla 2D (pannello della lente, barra, lenti), che la
 *                                                        camera della lente evita
 *                                 Nella lente "ciclabili" il tocco porta anche pista: { tratta: OBJECTID } (una
 *                                 tratta del Biciplan toccabile), { osm: { c, i } } (la linea i delle piste, c
 *                                 true: delle corsie, di Vista3D.biciplan) o null. Nella lente "trasporti" porta
 *                                 trasporti: { mezzo: id } (entro 18 px dal mezzo nell'ultimo fotogramma), poi
 *                                 { fermata: i } (14 px, solo fermate visibili), poi { linee: [i, ...] } (8 px, solo
 *                                 tipi accesi, la piu' vicina prima), o null (anche in Copertura). Sul desktop la
 *                                 mano sopra cio' che si tocca. Passare da una lente piatta all'altra toglie il
 *                                 disegno della prima (15 minuti, Biciplan, Trasporti).
 *                                 Prima che la mappa sia pronta resta in attesa e si applica all'avvio. Nella
 *                                 lente Vista3D.seleziona cambia solo la selezione del ritorno.
 *   Vista3D.quindici(d)           i 15 minuti nella lente: null toglie tutto; se no ogni chiave presente
 *                                 aggiorna la sua parte, le altre restano.
 *                                   punto     { lng, lat } (o null): il segnaposto della 2D (.q15-pin), trascinabile
 *                                   linee     [[[lon, lat], ...], ...]: le strade entro 15 minuti, a terra come
 *                                             la 2D (alone amaranto largo e strade sottili)
 *                                   servizi   [{ props, latlng: { lat, lng } }]: i punti di mostraServiziQuindici
 *                                             della 2D, con icone e grappoli dell'area (opt.attive li filtra)
 *                                   inquadra  true: la camera vola inclinata su linee e punto, fuori dai margini
 *   Vista3D.acqua(d)              la lente Acqua (Vista3D.lente("acqua")): null toglie i punti accesi; se no ogni
 *                                 chiave presente aggiorna la sua parte, le altre restano. Sopra edifici e nomi
 *                                 (dietro un palazzo non si vedrebbero), coi colori della 2D, solo nella lente.
 *                                   punti     [{ k, g, lon, lat }]: k la chiave della 2D (f<id> o c<id>), g 0 nasone,
 *                                             1 altra fontanella, 2 casa dell'acqua. Lo stesso array non si ricarica.
 *                                   filtri    { nasoni, altre, casette }: le caselle della 2D
 *                                   sel       { punti: [[lon, lat], ...], pos: [lon, lat] | null } (o null): i punti
 *                                             accesi della scheda (anello amaranto) e la posizione di Vicino a te
 *                                   inquadra  { box, zoomMax } o { centro: [lon, lat], zoom }: come Vista3D.trasporti
 *                                 Nella lente "acqua" il tocco porta anche acqua: la chiave del punto acceso
 *                                 entro 10 px (15 sul telefono), o null.
 *   Vista3D.caldo(d)              la lente Caldo (Vista3D.lente("caldo"), edifici al 55% come Trasporti): null
 *                                 toglie l'area scelta; se no ogni chiave presente aggiorna la sua parte. Le aree
 *                                 colorate stanno a terra, sotto edifici e nomi, solo nella lente.
 *                                   aree      { <codice>: { c, op } }: colore e opacita' della 2D. Lo stesso
 *                                             oggetto non si ricarica.
 *                                   scelta    il codice dell'area della scheda (o null): bordo scuro
 *                                   inquadra  { box, zoomMax }: come Vista3D.trasporti
 *   Vista3D.biciplan(d)           la lente Ciclabili (Vista3D.lente("ciclabili")): null toglie selezione e via;
 *                                 se no ogni chiave presente aggiorna la sua parte, le altre restano. Gli strati
 *                                 si vedono solo nella lente, a terra sotto edifici e nomi, coi colori della 2D.
 *                                   linee     { tratte: [{ i, g, l, linee: [[[lon, lat], ...], ...] }], piste: [...],
 *                                             corsie: [...] }: le tratte del Biciplan (g 0 percorribile, toccabile
 *                                             ma non disegnata: le percorribili sono le linee di OSM; 1 in corso;
 *                                             2 prevista; l > 0 lotto del GRAB) e le linee di OSM. Lo stesso
 *                                             oggetto non si ricarica.
 *                                   acceso    { fatte, corso, previste, grab }: le caselle della 2D
 *                                   sel       [{ linee, colore, puntini, corsia }] (o null): le linee accese della
 *                                             scheda (alone bianco, il resto attenuato)
 *                                   via       [[[lon, lat], ...], ...] (o null): la via cercata, sotto le accese
 *                                   inquadra  { box: [ovest, sud, est, nord], zoomMax, seFuori }: la camera della
 *                                             lente sul riquadro; seFuori: solo se esce dallo spazio libero
 *   Vista3D.trasporti(d)          la lente Trasporti (Vista3D.lente("trasporti"): in piu' edifici al 55%): null
 *                                 toglie selezioni e disegni momentanei (accesa, fermata, arrivo, vicino), non la
 *                                 rete; se no ogni chiave presente aggiorna la sua parte, le altre restano. Prima
 *                                 dell'avvio si tiene l'ultimo stato intero. Tutto a terra sotto edifici e nomi,
 *                                 coi colori e i pesi della 2D (tpCostruisciRete, TP_PESO, tpAccendiLinea).
 *                                   rete      { linee: [{ i, k, colore, st, linee: [[[lon, lat], ...], ...] }],
 *                                             fermate: [{ i, lon, lat, lv }] }: k metro, treno, tram, bus, nott,
 *                                             cotral; st spenta (tratteggio); lv 0 stazione (da zoom 11), 1 fermata
 *                                             (da 14; gli zoom della 2D meno uno). Facoltativi per fermata: c (colore del bordo, se no il grigio
 *                                             della rete) e m (bit dei tipi come TP_BIT, per i filtri: se no sempre
 *                                             visibile). Lo stesso oggetto non si ricarica.
 *                                   attivi    { metro, tram, bus, cotral, treno } (nott segue bus)
 *                                   vista     "rete" | "copertura"
 *                                   copertura { aree: { <codice>: { c, op } }, scelta }: le aree della 3D a terra
 *                                             (lo stesso oggetto aree non si ricarica), la metro sopra
 *                                   accesa    { linee, colore, tratteggio, coloreSigla, fermate: [{ lon, lat, capo }] }
 *                                             (o null): alone bianco e colore, fermate bianche bordate di
 *                                             coloreSigla, capolinea piu' grandi; il resto attenuato, delle fermate
 *                                             solo quelle della linea
 *                                   fermata   { lon, lat } (o null): l'anello sulla fermata scelta
 *                                   arrivo    [id mezzo] (o null): i mezzi in arrivo pieni, gli altri attenuati
 *                                             (vince sullo stato della fonte)
 *                                   vicino    { punto, raggio, fermate: [[lon, lat], ...] } (o null): punto blu,
 *                                             cerchio di raggio metri a terra, fermate numerate 1..n
 *                                   inquadra  la camera della lente, sempre inclinata (45 gradi), nello spazio libero:
 *                                             { box, zoomMax } tutto il riquadro; { box, zoomMax, seFuori } solo
 *                                             se il riquadro esce dallo spazio libero, spostando il centro e non
 *                                             lo zoom; { centro, zoom } il punto al centro dello spazio libero a
 *                                             max(zoom attuale, zoom). Arrivata prima della lente, vale all'ingresso
 *                                   fotogramma fn (o null): chiamata dopo ogni disegno, nella lente
 *   Vista3D.mezzi(fonte)          i mezzi dal vivo (null li toglie): fonte() a ogni fotogramma finche' la lente e'
 *                                 in Rete -> { n, lon, lat, ang, alpha, stato, k, sigla, id, muove, prossimo },
 *                                 array paralleli: ang gradi da nord in senso orario (NaN: lungo la linea piu'
 *                                 vicina, se no nord), alpha 0..1, stato 0 normale, 1 acceso (il mezzo scelto: resta
 *                                 pieno anche con arrivo), 2 attenuato, k 0 bus, 1 tram, 2 altro. Sotto zoom 13
 *                                 puntini, da 13 a 16 puntini col bollino della sigla sopra (come la 2D da 14), da 16
 *                                 blocchetti 3D (bus 12 m, tram 30 m, almeno 8 x 3 px a schermo) con la sigla; uno
 *                                 strato WebGL, nessun elemento DOM per mezzo (creaMezzi). muove false: fermo fino a
 *                                 Vista3D.mezziSporchi(), qualunque sia prossimo; muove true: prossimo = ms al
 *                                 prossimo fotogramma utile (0 o assente subito, Infinity fermo)
 *   Vista3D.mezziSporchi()        i mezzi sono cambiati: un fotogramma subito (toglie quello gia' messo in calendario)
 *   Vista3D.caccia(d)             "Caccia ai muri" della 2D (template, cmDisegnaMappa): null toglie tutto e dalla
 *                                 lente della caccia torna a Quartieri. Se no lo stato intero, a terra sotto edifici
 *                                 e nomi coi colori della 2D, visibile solo nella 3D piatta: un disegno nuovo (o una
 *                                 camera chiesta) da Quartieri porta nella lente "caccia" (piatta, senza tocco);
 *                                 una selezione (Vista3D.seleziona) o Vista3D.lente("quartieri") ne escono.
 *                                   zona      { centro: [lon, lat], raggio } (o null): il cerchio degli indizi
 *                                   punto     [lon, lat] (o null): il muro di "Da dritto"
 *                                   presi     [[lon, lat], ...]: i muri presi, uniti dal tratteggio
 *                                   margini() -> { top, right, bottom, left }: px coperti dalla card del gioco
 *                                             (e dalla 2D), che ogni camera della lente evita
 *                                   inquadra  { centro: [lon, lat], zoom } il punto al centro dello spazio libero;
 *                                             { box: [ovest, sud, est, nord] } tutto il riquadro. In un'altra
 *                                             lente piatta la camera della lente (riquadro, punto) resta sua.
 *                                   fuori     true: la card e' chiusa. I disegni restano (si rivedono nelle
 *                                             altre lenti piatte e alla card riaperta), dalla lente "caccia"
 *                                             si torna a Quartieri, la camera chiesta non si fa.
 *                                 Prima dell'avvio si tiene l'ultimo stato.
 *   Vista3D.proietta([lon, lat])  -> { x, y } px del contenitore, o null
 *   Vista3D.selezione()           selezione corrente
 *   Vista3D.chiudi()              distrugge la Map (una sola istanza alla volta)
 *   Vista3D.stato()               { aperta, pronta, livello, munK, lente } (per i test)
 *   Vista3D.quindiciStato()       { punto, linee, alone, servizi } (per i test: cosa e' disegnato)
 *   Vista3D.biciplanStato()       { strati: [id visibili], sel, via, tratte } (per i test)
 *   Vista3D.trasportiStato()      { strati: [id visibili], linee, fermate, accesa, mezzi, disegnati } (per i test)
 */
(function () {
  "use strict";

  // Servizi dentro un'area: gli stessi marcatori HTML della 2D (.servizio-marker con la
  // SVG illustrata, .servizio-cluster col numero, balzo), raggruppati con la stessa griglia
  // della 2D sulle coordinate del mondo, ciascuno alzato alla quota della tessera nel suo
  // punto (proiezione esatta, non una traslazione unica). Nella vista municipio i servizi
  // non sono punti: il numero sta nell'etichetta di ogni area.
  var SERVIZI_ICON_MIN = 28, SERVIZI_ICON_MAX = 36;
  // La base: lo stile Liberty di OpenFreeMap (tile vettoriali, dettaglio da carta OSM a ogni
  // zoom) adattato dal build (stile_base_3d in build.py) e scritto qui al posto del marcatore:
  // { stile, glifi } con glifi l'indirizzo dei glifi Montserrat relativo alla pagina.
  // Uso del suolo, strade e acqua stanno sotto i nostri strati; edifici in rilievo e nomi della
  // base (vie, luoghi, stazioni) si accendono solo nell'area (baseArea), dove la tessera
  // non sale piu': l'area e' la citta' vera, col bordo amaranto a terra.
  var BASE3D = /*<<BASE_3D>>*/null;
  var EDIFICI = "edifici-3d";
  // Stile della 2D (template: stileBase, opacitaBase, preparaPattern, stileMaschera, TESSERA)
  var ZOOM_VICINO = 14;                                   // da vicino il colore si alleggerisce
  var OPAC = { area: 0.42, zf: 0.5, areaVicino: 0.26, zfVicino: 0.32 };
  var OPAC_AREA_BASE = { area: 0.12, zf: 0.16 };   // nell'area, sotto gli edifici veri (baseArea)
  // La base OSM sale con la tessera d'area: sul tetto (opaco) sta la carta dell'area,
  // le stesse tile ritagliate sul contorno, velata del colore del municipio come la
  // selezione della 2D (CARTA_VELO). Le pareti sono il contorno dell'area, estruso.
  var CARTA_VELO = 0.2;
  // ms della sfumatura fra il fondo velato del tetto e la carta (strCarta)
  var CARTA_MIX = 150;
  // Gli edifici dell'area salgono con la tessera: la foto del tetto (fotografa) porta anche le
  // loro piante e altezze, e lo strato "edifici-tetto" li estrude sopra il tetto. La quota e' un
  // feature-state `b` (metri) per ruolo, "f" la tessera attiva e "g" la uscente, scritto a ogni
  // fotogramma insieme alle pareti (altezzaFocus, altezzaGiu): mai un'espressione con ["get"]
  // cambiata, che rifarebbe le tessere della sorgente. A terra (sotto i 2 m delle pareti) gli
  // edifici del tetto aspettano parcheggiati sopra la camera (MOSAICO.parcheggio).
  var EDIFICI_TETTO = "edifici-tetto";
  // il tetto sta questi px sopra la cima del blocco delle pareti (vedi strCarta)
  var TETTO_STACCO = 1.5;
  // la tessera d'area sale con la sua forma nelle tessere della sorgente; oltre questa attesa
  // (ms) si sale comunque, senza carta finche' le pareti non ci sono
  var ATTESA_FORMA = 6000;
  // e, se l'area e' ancora fuori dall'inquadratura, con la carta del tetto: senza, nei voli
  // lunghi il tetto arrivava a colore pieno e diventava carta di colpo a meta' salita. Le
  // tile arrivano dalla rete: oltre questa attesa (ms) si sale col tetto a colore pieno.
  var ATTESA_CARTA = 2000;
  var VELO = { colore: "#1C2024", opacita: 0.38 };
  var VELO_PIENO = VELO.opacita, VELO_AREA = 0.2;
  // Piste ciclabili sulla carta del tetto (S.cicl, da Vista3D.ciclabili): i colori della 2D
  // (CICL_COLORE del template, alone bianco a 0,75) e gli spessori della 2D per `scala`.
  var CICL = { colore: "rgba(30,122,69,0.95)", alone: "rgba(255,255,255,0.75)", scala: 1.25 };
  // Lenti, la 3D piatta (entraLente): confini delle aree sottili e neutri (`confine`, `confineOp`,
  // larghezza per zoom), nomi delle aree discreti; i 15 minuti come la 2D (q15Calcola): strade
  // amaranto da 1,6 px al 70% e alone largo al 20% (`aloneOp`), 26 px all'inquadratura della 2D
  // (`alonePx`: in 3D e' in metri, tarato su `aloneSu` px per il lato del riquadro). Camera
  // inclinata di `pitch` gradi (telefono `pitchTel`), fino allo zoom `zoomMax`.
  var LENTE = { confine: "#6E5F58", confineOp: 0.55, nome: "#5E4F49", nomeAlone: "rgba(249,246,244,0.92)",
                linea: 1.6, lineaOp: 0.7, aloneOp: 0.2, alonePx: 26, aloneSu: [450, 800],
                pitch: 50, pitchTel: 45, zoomMax: 16, volo: 1400 };
  // Lente Ciclabili (Vista3D.biciplan): colori e pesi della 2D (BP_COLORE, bpCostruisci, bpAccendi);
  // i pesi sono px a zoom 13, poi crescono un poco con lo zoom (bpLargo). `toll`: px del tocco.
  var BP = { fatte: "#1E7A45", corso: "#E07B00", previste: "#4F6A8F", grab: "#6A3FA0", via: "#241B1A", attenua: 0.35, toll: 9 };
  // Lente Acqua (Vista3D.acqua): i colori della 2D (aqStileFontanella, .aq-m-casa, la posizione di
  // Vicino a te). `toll`: px del tocco col mouse (sul telefono una volta e mezza).
  var AQ = { blu: "#1F6FB2", casa: "#0F8A8A", pos: "#2A6FDB", toll: 10 };
  // Lente Trasporti (Vista3D.trasporti, Vista3D.mezzi): colori e pesi della 2D (TP_COLORE, TP_PESO,
  // tpCostruisciRete, tpDisegnaFermate, tpAccendiLinea); `bit` come TP_BIT (nott segue bus);
  // `attenua` il resto della rete con una linea accesa (body.tp-con-linea della 2D); `edifici`
  // l'opacita' degli edifici nella lente; `toll` px del tocco; `pitch` l'inclinazione della camera
  // della lente (telefono compreso). Gli zoom sono di MapLibre: quelli della 2D (Leaflet, tessere da
  // 256 px) meno uno. Mezzi: colore per k (0 bus, 1 tram, 2 altro), misure in metri [lunghezza,
  // larghezza, altezza]; puntini, da `zoomSigle` col bollino della sigla sopra (VV_ZOOM_BOLLINI della
  // 2D), da `zoomBlocchi` blocchetti, mai piu' stretti di `minPx[1]` px ne' piu' corti di `minPx[0]`.
  var TP = { colore: { metro: "#0570B5", treno: "#5A5560", tram: "#E07A10", bus: "#8A847E", nott: "#4A5874", cotral: "#9A7426" },
             peso: { nott: [0.9, 0.55], cotral: [1.3, 0.8], bus: [1.1, 0.75], tram: [2.4, 0.95] },
             bit: { metro: 1, treno: 2, tram: 4, bus: 8, cotral: 16 },
             zoomStazioni: 11, zoomFermate: 14, zoomSigle: 13, zoomBlocchi: 16, attenua: 0.18, edifici: 0.55, pitch: 45,
             toll: { mezzo: 18, fermata: 14, linea: 8 }, vicino: "#2A6FDB", scelta: "#1C1412",
             mezzo: { colore: ["#5F5A55", "#E07A10", "#4A5874"], dim: [[12, 2.55, 3.2], [30, 2.4, 3.5], [12, 2.55, 3.2]], attenuato: 0.35, minPx: [8, 3] } };
  var MASCHERA = { colore: "#ffffff", opacita: 0.58 };
  // Roma intera: ingresso dall'alto verso una vista inclinata.
  // Le aree si alzano per tipo (H_TIPO, in metri) staccate da una fuga di ~38 m, e la
  // camera vola dall'alto, piatta e col nord in alto, a una vista inclinata e ruotata
  // di 17 gradi. Municipio e area restano col nord in alto.
  var ROMA_BEARING = -17, ROMA_FUGA = 38, ROMA_DURATA = 1800;
  // Fondo della mappa e opacita' dei confini dei municipi, quelli di sempre
  var FONDO = "#EDE8E1", MUN_LINEA = 0.55;
  // Sotto l'intro base OSM, maschera e confini dei municipi non sono a 0 ma a VELATO (invisibile
  // sul crema): a opacita' 0 MapLibre non li disegna, e programmi e texture si preparavano tutti
  // al primo fotogramma della discesa (lo schermo restava fermo ~250 ms, misurato a 390 px).
  var VELATO = 0.003;
  // Ingresso dall'intro (opt.ingresso): la posa del disegno e' piu' lontana di quanto la 3D
  // permetta (zoom minimo, limiti del trascinamento): si sciolgono per l'ingresso e tornano a
  // Roma composta (sciogliIngresso).
  var INGRESSO = { zoomMin: 5 };
  // "Il mosaico", l'ingresso dall'intro (attendiIngresso, avviaMosaico). Sotto l'intro la 3D
  // ha l'aspetto del disegno: fondo `fondo` (il --bg della pagina), il contorno di Roma largo
  // `linea` px, nient'altro. Al via, dopo `attesa` ms (la dissolvenza dell'intro copre la
  // cucitura), la camera si inclina a `pitch` gradi e ruota a ROMA_BEARING (curvaSu: parte da
  // ferma), inquadrando Roma coi tetti alti `tetti` volte H_TIPO; si posa quando cade l'ultima
  // tessera, mai prima di `camera` ms. Le tessere aspettano parcheggiate sopra la camera (base
  // e cima a `parcheggio` metri: fuori dalla vista a ogni inclinazione) e partono nella finestra
  // del loro tipo (`tipi`, ms dal via: prima i rioni, poi i quartieri, poi le zone funzionali),
  // dal Campidoglio (`centro`) verso l'esterno, con uno scarto stabile di +-`scarto` ms per
  // tessera. Ognuna appare `px` px sopra il suo posto (`pxTel` su telefono, a 390 px di
  // larghezza; in mezzo, in proporzione fino a 600 px) gia' tinta per `tinta` dal `crema` al suo
  // colore (un fantasma che non si legge come nebbia), e' piena nel primo 35% della caduta
  // (`caduta` ms), accende l'impronta a terra nell'ultimo tratto e all'arrivo si assesta:
  // l'altezza scende di `schiaccia` e torna in `assesta` ms, mai sopra. I rioni cadono coi tetti
  // piu' alti (`tettiRioni`), per leggersi al centro; nella discesa tornano a 1x con gli altri.
  // `anticipo` ms prima dell'ultimo atterraggio parte la discesa (`discesa` ms): tetti a 1x,
  // camera di cameraRoma, base, maschera e confini che tornano, il contorno che si spegne.
  // `normale`: la prima visita (citta' composta a ~2,6 s dal via, camera a 40 gradi a ~1 s,
  // discesa di ~1,1 s); `breve`: la seconda visita (opt.ingresso.breve); `solo`: la 3D arrivata
  // a intro finita (parti(true)), nessuna dissolvenza da aspettare.
  var MOSAICO = {
    fondo: "#F9F6F4", crema: "#F9F6F4", linea: 2, pitch: 60, tetti: 3.5, tettiRioni: 5, parcheggio: 5e6, schiaccia: 0.06,
    tinta: 0.35, centro: [12.483, 41.893],
    // i rioni partono col via (la citta' si muove subito, mentre il disegno si dissolve), i
    // quartieri su una finestra lunga (meno tessere in aria insieme)
    normale: { attesa: 180, camera: 2100, caduta: 630, assesta: 270, px: 46, pxTel: 30, anticipo: 150, discesa: 1125, scarto: 33,
               tipi: { RIONE: [0, 300], QUARTIERE: [570, 1725], "ZONA FUNZIONALE": [1245, 1950] } },
    breve: { attesa: 120, camera: 700, caduta: 260, assesta: 120, px: 28, pxTel: 28, anticipo: 60, discesa: 450, scarto: 22,
             tipi: { RIONE: [0, 100], QUARTIERE: [180, 440], "ZONA FUNZIONALE": [380, 490] } },
    solo: { attesa: 40, camera: 700, caduta: 260, assesta: 120, px: 28, pxTel: 28, anticipo: 60, discesa: 450, scarto: 22,
            tipi: { RIONE: [70, 120], QUARTIERE: [100, 360], "ZONA FUNZIONALE": [300, 410] } }
  };
  var ZOOM_MIN = 8;
  function limiti(c) { return [[c.romaBox[0] - 0.6, c.romaBox[1] - 0.45], [c.romaBox[2] + 0.6, c.romaBox[3] + 0.45]]; }
  // A Roma si scelgono i municipi: sotto il mouse le aree del municipio si schiariscono di
  // questa frazione verso il crema (desktop)
  var EVIDENZA = 0.3;
  function pitchRoma() { return S.opt.mobile ? 48 : 52; }
  // Vista municipio: le aree si alzano con un'altezza per tipo (l'unico dato detto con
  // l'altezza). Valori relativi, moltiplicati per k (metri per unita'): k e' tarato su
  // MUN_PARETE px di altezza per il rione alla camera d'arrivo; con l'inclinazione la
  // parete a vista e' circa l'80%: ~52 px il rione, ~35 il quartiere, ~18 la zona
  // funzionale, piu' di 12 px fra un tipo e l'altro (misurato in test_vista_3d.py).
  var H_TIPO = { RIONE: 900, QUARTIERE: 600, "ZONA FUNZIONALE": 320 }, H_TIPO_MIN = 320, MUN_PARETE = 65;
  // Tessere che si alzano (area, municipio, Roma): sotto i 2 m non si disegnano, poi
  // l'opacita' sale sui primi SFUMA_M metri (al piu' meta' della quota d'arrivo, per le aree
  // basse da vicino). A scatto alla soglia comparivano e sparivano di colpo.
  var SFUMA_M = 120;
  // opacita' 0..1 della rampa a quota h verso l'arrivo rif, a passi di 1/50: la proprieta'
  // si riscrive solo quando cambia
  function sfuma(h, rif) {
    if (!(h >= 2)) return 0;
    var m = Math.min(SFUMA_M, Math.max(4, (rif || SFUMA_M * 2) / 2));
    return Math.min(1, Math.round(h / m * 50) / 50);
  }
  var MINUSCOLE = { di: 1, del: 1, della: 1, delle: 1, dei: 1, degli: 1, dello: 1, e: 1, a: 1, al: 1, alla: 1, alle: 1, ai: 1, da: 1, in: 1, la: 1, le: 1, lo: 1, il: 1, "de'": 1 };

  var S = null;        // stato dell'istanza aperta
  var cache = null;    // geometrie preparate (restano fra un'apertura e l'altra)

  // ---------- utilita' ----------
  function fold(s) { return String(s == null ? "" : s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]/g, ""); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }
  function titolo(s) {
    return String(s || "").toLowerCase().split(" ").map(function (w, i) {
      if (i > 0 && MINUSCOLE[w]) return w;
      return w.replace(/(^|['’\-.(])([a-zà-ÿ])/g, function (m, a, b) { return a + b.toUpperCase(); });
    }).join(" ");
  }
  function km2(s) {
    if (typeof s !== "number" || !(s > 0)) return "";
    var dec = s < 1 ? 2 : 1;
    return s.toLocaleString("it-IT", { minimumFractionDigits: dec, maximumFractionDigits: dec }) + " km²";
  }
  function numero(n) { return n.toLocaleString("it-IT"); }
  // come scurisci della 2D: il contorno di un'area e' il suo colore scurito
  function scurisci(hex, f) {
    var n = parseInt(hex.slice(1), 16);
    return "rgb(" + Math.round(((n >> 16) & 255) * f) + "," + Math.round(((n >> 8) & 255) * f) + "," + Math.round((n & 255) * f) + ")";
  }
  // verso il crema del fondo di una frazione k (le tessere di Roma in rilievo)
  function schiarisci(hex, k) {
    var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    function m(c, t) { return Math.round(c + (t - c) * k); }
    return "rgb(" + m(r, 244) + "," + m(g, 240) + "," + m(b, 234) + ")";
  }
  function colore(m) { return S.opt.palette[(m - 1) % S.opt.palette.length] || "#9aa0a6"; }
  // Filtri per tipo della 2D (activeTipi): una copia, e una chiave per sapere se cambiano.
  function copiaTipi(a) { var o = {}; Object.keys(H_TIPO).forEach(function (t) { o[t] = !a || a[t] !== false; }); return o; }
  function chiaveTipi(t) { return Object.keys(H_TIPO).map(function (k) { return t[k] ? 1 : 0; }).join(""); }
  function tipoAttivo(k) { var e = cache.byCode[k]; return !!e && S.tipi[e.p.tipo] !== false; }

  function poligoni(g) { return g.type === "Polygon" ? [g.coordinates] : (g.type === "MultiPolygon" ? g.coordinates : []); }
  // il riquadro [ovest, sud, est, nord] di una linea [[lon, lat], ...]
  function rettangolo(l) {
    var b = [Infinity, Infinity, -Infinity, -Infinity];
    l.forEach(function (q) {
      if (q[0] < b[0]) b[0] = q[0]; if (q[1] < b[1]) b[1] = q[1];
      if (q[0] > b[2]) b[2] = q[0]; if (q[1] > b[3]) b[3] = q[1];
    });
    return b;
  }
  function bbox(g, b) {
    b = b || [180, 90, -180, -90];
    poligoni(g).forEach(function (pol) { pol[0].forEach(function (p) {
      if (p[0] < b[0]) b[0] = p[0]; if (p[1] < b[1]) b[1] = p[1];
      if (p[0] > b[2]) b[2] = p[0]; if (p[1] > b[3]) b[3] = p[1];
    }); });
    return b;
  }
  // Il mondo con dei buchi: gli anelli esterni di `g` (come creaVelo e la maschera della
  // 2D; un buco interno all'area resta coperto, limite noto della 2D).
  var MONDO = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
  function mondoBucato(geometrie) {
    var anelli = [MONDO];
    geometrie.forEach(function (g) { poligoni(g).forEach(function (pol) { anelli.push(pol[0]); }); });
    return { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: anelli } }] };
  }
  // Ogni poligono si stringe verso il proprio baricentro di circa `metri`: la fuga fra
  // le tessere di Roma in rilievo (qui la forma esatta non conta, il bordo si').
  function stringi(g, metri) {
    return { type: "MultiPolygon", coordinates: poligoni(g).map(function (pol) {
      var o = pol[0], cx = 0, cy = 0;
      o.forEach(function (p) { cx += p[0]; cy += p[1]; }); cx /= o.length; cy /= o.length;
      var b = bbox({ type: "Polygon", coordinates: [o] });
      var raggio = Math.max((b[2] - b[0]) * 111320 * Math.cos(cy * Math.PI / 180), (b[3] - b[1]) * 110540) / 2 || 1;
      var k = Math.max(0.86, 1 - metri / raggio);
      return pol.map(function (r) { return r.map(function (p) { return [cx + (p[0] - cx) * k, cy + (p[1] - cy) * k]; }); });
    }) };
  }
  function esagono(lon, lat, r) {
    var dLat = r / 110540, dLon = r / (111320 * Math.cos(lat * Math.PI / 180)), anello = [];
    for (var i = 0; i <= 6; i++) { var a = Math.PI / 3 * (i % 6) + Math.PI / 6; anello.push([lon + Math.cos(a) * dLon, lat + Math.sin(a) * dLat]); }
    return [anello];
  }
  // Bordo di larghezza costante attorno al contorno (anche sulle forme concave): un
  // rettangolo per lato, centrato sul lato, piu' un esagono su ogni vertice per chiudere
  // i giunti. E' l'inviluppo del contorno a distanza w/2, senza offset di poligoni:
  // i pezzi si sovrappongono, ma hanno stesso colore e stessa quota.
  function bordo(g, w) {
    var pezzi = [], lat0 = (bbox(g)[1] + bbox(g)[3]) / 2;
    var mx = 111320 * Math.cos(lat0 * Math.PI / 180), my = 110540, h = w / 2;
    poligoni(g).forEach(function (pol) { pol.forEach(function (r) {
      for (var i = 0; i < r.length - 1; i++) {
        var a = r[i], b = r[i + 1];
        var dx = (b[0] - a[0]) * mx, dy = (b[1] - a[1]) * my, L = Math.sqrt(dx * dx + dy * dy);
        if (L < 0.5) continue;
        var nx = -dy / L * h / mx, ny = dx / L * h / my;
        pezzi.push([[[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny], [a[0] + nx, a[1] + ny]]]);
        pezzi.push(esagono(a[0], a[1], h * 1.04));
      }
    }); });
    return { type: "MultiPolygon", coordinates: pezzi };
  }

  function prepara(opt) {
    if (cache && cache.aree === opt.aree) return cache;
    var c = { aree: opt.aree, byCode: {}, perMun: {}, romaBox: null, kmqRoma: 0, munBox: {}, munGeo: {}, tessere: null, municipi: null, maschera: null };
    var feats = [];
    opt.aree.features.forEach(function (f) {
      var p = f.properties || {};
      if (!p.codice || !f.geometry) return;
      var m = parseInt(p.municipio_num_arabo, 10) || 0;
      c.byCode[p.codice] = { p: p, g: f.geometry, m: m, box: bbox(f.geometry) };
      (c.perMun[m] = c.perMun[m] || []).push(p.codice);
      c.romaBox = bbox(f.geometry, c.romaBox);
      c.kmqRoma += p.superficie_kmq || 0;
      // la forma vera, senza fughe: la citta' e' piatta e disegnata come la 2D
      feats.push({ type: "Feature", properties: { codice: p.codice, m: m, zf: p.tipo === "ZONA FUNZIONALE" }, geometry: f.geometry });
    });
    c.tessere = { type: "FeatureCollection", features: feats };
    c.municipi = { type: "FeatureCollection", features: opt.municipi.features.map(function (f) {
      var m = parseInt(f.properties.municipio, 10);
      c.munBox[m] = bbox(f.geometry); c.munGeo[m] = f.geometry;
      return { type: "Feature", properties: { m: m }, geometry: f.geometry };
    }) };
    // Roma in rilievo (solo a livello Roma): ogni area stretta verso il proprio baricentro
    // (la fuga fra le tessere), alta per tipo, del colore del municipio appena schiarito di
    // un tono stabile per area (dal codice: niente casualita' fra un'apertura e l'altra).
    c.roma = { type: "FeatureCollection", features: feats.map(function (f) {
      var e = c.byCode[f.properties.codice], cod = f.properties.codice, hsh = 0;
      for (var i = 0; i < cod.length; i++) hsh = (hsh * 31 + cod.charCodeAt(i)) % 997;
      var base = opt.palette[(e.m - 1) % opt.palette.length] || "#9aa0a6", tono = 0.7 * (hsh % 7) / 20 * 0.6;
      // colHov: lo stesso tono un po' piu' chiaro, per il municipio sotto il mouse
      return { type: "Feature", properties: { codice: cod, m: e.m, col: schiarisci(base, tono), colHov: schiarisci(base, tono + EVIDENZA) }, geometry: stringi(e.g, ROMA_FUGA) };
    }) };
    // Roma intera (i contorni dei municipi), per inquadrarla tutta sopra il cartiglio
    c.romaGeo = { type: "MultiPolygon", coordinates: [].concat.apply([], opt.municipi.features.map(function (f) { return f.geometry ? poligoni(f.geometry) : []; })) };
    // maschera fuori Roma: il mondo bucato dal contorno di Roma, un buco per pezzo
    // (opt.contorno, l'unione dei municipi). Con un buco per municipio i buchi si toccano
    // lungo i confini e la triangolazione sbaglia: copre pezzi di Roma o tessere intere.
    // Senza contorno (vecchi chiamanti) si torna ai municipi.
    c.maschera = opt.contorno && opt.contorno.length ?
      mondoBucato([{ type: "MultiPolygon", coordinates: opt.contorno.map(function (a) { return [a]; }) }]) :
      mondoBucato(opt.municipi.features.map(function (f) { return f.geometry; }).filter(Boolean));
    cache = c;
    return c;
  }

  // Registro della 2D: categoria -> voce, gruppi in ordine (letti a ogni apertura).
  function registro(opt) {
    var r = { cat: {}, gruppi: (opt.gruppi || []).slice() };
    (opt.categorie || []).forEach(function (c) { r.cat[c.chiave] = c; });
    return r;
  }
  function gruppoDi(chiave) { var c = S.reg.cat[chiave]; return c ? c.gruppo : ""; }
  function singolare(chiave) { var c = S.reg.cat[chiave]; return c ? (c.singolare || c.etichetta) : chiave; }
  function categorieDelGruppo(g) {
    return Object.keys(S.reg.cat).filter(function (k) { return S.reg.cat[k].gruppo === g; });
  }

  // Un punto dentro l'area (per l'etichetta nella vista municipio): il baricentro dei
  // vertici del poligono piu' grande, o il punto interno piu' vicino.
  function dentroAnello(x, y, r) {
    var d = false;
    for (var i = 0, j = r.length - 1; i < r.length; j = i++) {
      var xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) d = !d;
    }
    return d;
  }
  function dentro(pol, x, y) {
    if (!dentroAnello(x, y, pol[0])) return false;
    for (var k = 1; k < pol.length; k++) if (dentroAnello(x, y, pol[k])) return false;
    return true;
  }
  function puntoInterno(g) {
    var pol = poligoni(g).map(function (p) { var b = bbox({ type: "Polygon", coordinates: p }); return { p: p, a: (b[2] - b[0]) * (b[3] - b[1]), b: b }; })
      .sort(function (a, b) { return b.a - a.a; })[0];
    if (!pol) return null;
    var o = pol.p[0], cx = 0, cy = 0;
    o.forEach(function (q) { cx += q[0]; cy += q[1]; }); cx /= o.length; cy /= o.length;
    if (dentro(pol.p, cx, cy)) return [cx, cy];
    var best = null, bd = Infinity, b = pol.b;
    for (var i = 1; i < 12; i++) for (var j = 1; j < 12; j++) {
      var x = b[0] + (b[2] - b[0]) * i / 12, y = b[1] + (b[3] - b[1]) * j / 12;
      var d = (x - cx) * (x - cx) + (y - cy) * (y - cy);
      if (d < bd && dentro(pol.p, x, y)) { bd = d; best = [x, y]; }
    }
    return best || [cx, cy];
  }

  // ---------- animazione ----------
  function ease(t) { var v = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; return Math.min(1, Math.max(0, v)); }
  function easeBack(t) { var c1 = 1.15, c3 = c1 + 1; return Math.max(0, 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2)); }
  // Il mosaico: la camera parte da ferma (velocita' 0, nessuno scatto), e' al massimo a un
  // sesto della durata e si posa piano: 1 - (1 - t)^5 (1 + 5t), derivata 30 t (1 - t)^4.
  function curvaSu(t) { t = Math.min(1, Math.max(0, t)); return 1 - Math.pow(1 - t, 5) * (1 + 5 * t); }
  // la discesa: sinusoidale, da ferma a ferma
  function curvaSeno(t) { t = Math.min(1, Math.max(0, t)); return (1 - Math.cos(Math.PI * t)) / 2; }
  function tween(chiave, durata, passo, fine, curva) {
    if (S.tween[chiave]) cancelAnimationFrame(S.tween[chiave]);
    S.tween[chiave] = null;
    if (S.opt.riduciMovimento || durata <= 0) { passo(1); if (fine) fine(); return; }
    var t0 = performance.now(), mio = S;
    (function frame(ora) {
      if (S !== mio) return;
      var t = Math.max(0, Math.min(1, (ora - t0) / durata));   // il timestamp di rAF puo' precedere t0
      passo((curva || ease)(t));
      if (t < 1) S.tween[chiave] = requestAnimationFrame(frame);
      else { S.tween[chiave] = null; if (fine) fine(); }
    })(t0);
  }
  // Ritardo sullo stesso orologio dei fotogrammi (requestAnimationFrame + performance.now),
  // non su setTimeout: tessere, camera e ritardi restano allineati anche se il dispositivo
  // perde fotogrammi.
  function dopo(ms, fn) {
    var gen = S.gen, mio = S, fino = performance.now() + (S.opt.riduciMovimento ? 0 : ms);
    if (ms <= 0 || S.opt.riduciMovimento) { fn(); return; }
    (function giro() {
      if (S !== mio || S.gen !== gen) return;
      if (performance.now() >= fino) fn(); else requestAnimationFrame(giro);
    })();
  }

  // Visibilita' delle aree (feature-state `v`, 0..1): moltiplica l'opacita' di
  // riempimento, retino e contorno. Le espressioni si scrivono una volta sola: un'opacita'
  // che legge lo stato della feature e' "data-driven", e MapLibre a ogni setPaintProperty
  // rifa' tutte le tessere della sorgente. Scritta a ogni fotogramma (prima si cambiava qui
  // il fattore t) ricaricava le aree per tutto il passaggio: il worker restava indietro e
  // nei voli lunghi pareti della tessera, aree e maschera sparivano a pezzi.
  // Ogni passaggio e' una sola interpolazione continua: per ogni area si scrivono una volta
  // il valore di partenza (`vis0`, quello visibile in quel momento, anche a meta' di un
  // passaggio) e quello d'arrivo (`vis`); a ogni fotogramma cambia solo `v` delle aree che
  // si muovono. Mai filtri, mai sorgenti ricaricate: era questo lo sfarfallio fra una zona e l'altra.
  // Le espressioni si scrivono una volta sola, in aggiungiLayer, e non cambiano piu': i modi
  // degli strati delle aree sono fattori uguali per tutte le aree (fattoreAree), anch'essi
  // feature-state: `q` la 3D di sempre (1) o la lente piatta (0), `a` l'accenno del colore
  // sotto gli edifici dell'area (baseArea). Prima lenti e area riscrivevano le espressioni:
  // MapLibre rifaceva tutte le tessere delle aree, e il velo ricompariva a pezzi di tessera.
  function espressioni() {
    var v = ["coalesce", ["feature-state", "v"], 0], q = ["coalesce", ["feature-state", "q"], 1],
      a = ["coalesce", ["feature-state", "a"], 0];
    // come opacitaBase della 2D: sopra lo zoom 14 il colore si alleggerisce; con `a` tutto
    // verso l'accenno (OPAC_AREA_BASE) a ogni zoom
    var opac = function (lontano, vicino, base) {
      var m = function (x) { return ["*", v, q, ["+", ["*", ["-", 1, a], x], ["*", a, base]]]; };
      return ["step", ["zoom"], m(lontano), ZOOM_VICINO, m(vicino)];
    };
    S.map.setPaintProperty("aree-fill", "fill-opacity", opac(OPAC.area, OPAC.areaVicino, OPAC_AREA_BASE.area));
    S.map.setPaintProperty("aree-retino", "fill-opacity", opac(OPAC.zf, OPAC.zfVicino, OPAC_AREA_BASE.zf));
    S.map.setPaintProperty("aree-linea", "line-opacity", ["*", v, q, 0.7]);
    S.map.setPaintProperty("aree-linea-lente", "line-opacity", ["*", v, ["-", 1, q], LENTE.confineOp]);
  }
  // Un fattore uguale per tutte le aree (q o a, vedi espressioni) verso `valore` in `durata`
  // ms: si scrive su ogni area come feature-state, mai un'espressione nuova.
  function fattoreAree(chiave, valore, durata) {
    var da = S.fattori[chiave], codici = Object.keys(cache.byCode), id = "fattore-" + chiave;
    if (da === valore) { if (S.tween[id]) { cancelAnimationFrame(S.tween[id]); S.tween[id] = null; } return; }
    tween(id, durata, function (t) {
      var x = da + (valore - da) * t, o = {};
      if (x === S.fattori[chiave]) return;
      S.fattori[chiave] = x; o[chiave] = x;
      codici.forEach(function (k) { S.map.setFeatureState({ source: "aree", id: k }, o); });
    });
  }
  // Il riquadro che un passaggio puo' mostrare: la vista di adesso e quella d'arrivo
  // (S.camArrivo), unite e allargate di un quarto per lato (il volo passa fra le due). Le
  // aree tutte fuori non si animano: vanno subito al valore finale, con una scrittura sola;
  // durante il passaggio il riquadro si rifa' ogni RIQUADRO_OGNI fotogrammi, e chi ne esce
  // (la camera si e' avvicinata all'arrivo) si ferma al valore finale. Animarle tutte voleva
  // fino a 900 setFeatureState a fotogramma e quasi 2 MB caricati sulla scheda video a ogni
  // fotogramma (una selezione di municipio, telefono).
  var RIQUADRO_OGNI = 6;
  function riquadroCamera(cam) {
    var tr = S.map.transform;
    if (cam && cam.center != null && cam.zoom != null) {
      tr = tr.clone();
      tr.center = maplibregl.LngLat.convert(cam.center); tr.zoom = cam.zoom;
      tr.bearing = cam.bearing || 0; tr.pitch = cam.pitch || 0;
    }
    var b = tr.getBounds();
    return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  }
  function riquadroPassaggio() {
    try {
      var a = riquadroCamera(null), b = S.camArrivo ? riquadroCamera(S.camArrivo) : a;
      var r = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
      var dx = (r[2] - r[0]) / 4, dy = (r[3] - r[1]) / 4;
      return [r[0] - dx, r[1] - dy, r[2] + dx, r[3] + dy];
    } catch (e) { return null; }
  }
  function fuoriDa(k, r) {
    var b = cache.byCode[k].box;
    return !!r && (b[2] < r[0] || b[0] > r[2] || b[3] < r[1] || b[1] > r[3]);
  }
  // mappa = { codice: 0|1 } (le aree assenti vanno a 0)
  function visibilita(mappa, durata, fine) {
    var t = S.t, moto = [], r = riquadroPassaggio();
    Object.keys(cache.byCode).forEach(function (k) {
      var st = S.st[k] || { vis0: 0, vis: 0 };
      var n = { vis0: st.vis0 + (st.vis - st.vis0) * t, vis: mappa[k] ? 1 : 0 };
      if (n.vis0 !== n.vis && fuoriDa(k, r)) n.vis0 = n.vis;      // fuori vista: subito al valore finale
      if (n.vis0 !== n.vis) moto.push(k);
      if (n.vis0 === st.vis0 && n.vis === st.vis) return;
      S.st[k] = n;
      S.map.setFeatureState({ source: "aree", id: k }, { vis0: n.vis0, vis: n.vis, v: n.vis0 });
    });
    if (S.tween.aree) { cancelAnimationFrame(S.tween.aree); S.tween.aree = null; }
    // Niente da muovere: ogni area e' gia' ferma dove deve stare (anche a meta' di un
    // passaggio). Si chiude l'eventuale passaggio in corso (la sua fine apparteneva alla
    // selezione di prima) e si risponde subito.
    if (!moto.length) {
      S.t = 1;
      if (fine) fine();
      return;
    }
    S.t = 0;
    // v a passi di 1/50 (0,8% dell'opacita' piena delle aree): un'area si riscrive solo quando
    // il suo passo cambia; chi esce dal riquadro va al valore finale e non si muove piu'
    // (S.st fermo sull'arrivo, cosi' il passaggio dopo parte dal valore vero)
    var giri = 0, ultimo = {};
    tween("aree", durata == null ? 900 : durata, function (q) {
      S.t = q;
      if (giri++ % RIQUADRO_OGNI === 0) r = riquadroPassaggio();
      for (var i = moto.length - 1; i >= 0; i--) {
        var k = moto[i], st = S.st[k], v;
        if (q >= 1) v = st.vis;
        else if (fuoriDa(k, r)) { v = st.vis; S.st[k] = { vis0: st.vis, vis: st.vis }; moto.splice(i, 1); }
        else v = Math.round((st.vis0 + (st.vis - st.vis0) * q) * 50) / 50;
        if (ultimo[k] === v) continue;
        ultimo[k] = v;
        S.map.setFeatureState({ source: "aree", id: k }, { v: v });
      }
    }, fine);
  }

  // Velo della 2D (TESSERA.velo*): il fuori si scurisce, il buco e' la sagoma di cio'
  // che si guarda. A terra sopra le aree, sotto le estrusioni (strVelo, senza tessere).
  // La sagoma di uno strato cambia solo a strato spento (sotto un velo visibile il buco
  // salterebbe da una forma all'altra). Fra due sagome si passa con una dissolvenza
  // incrociata: "velo-vecchio" tiene la sagoma corrente a opacita' 0, prende il posto del
  // velo e scende mentre il velo risale col buco nuovo.
  function opacita(id) { return S.veloOp[id] || 0; }
  function veloOp(id, v) { S.veloOp[id] = v; S.map.triggerRepaint(); }
  function veloA(b, durata) {
    var a = opacita("velo");
    tween("velo", durata == null ? 900 : durata, function (k) { veloOp("velo", a + (b - a) * k); });
  }
  function bucoIn(id, g) {
    if (opacita(id) > 0.01) S.veloSalti++;            // per i test: mai sotto un velo visibile
    S.veloG[id] = g || null;
    if (id === "velo") S.veloBuco = g; else S.vecchioBuco = g;
    S.map.triggerRepaint();
  }
  // a velo vecchio spento, la sagoma corrente pronta per la prossima dissolvenza
  function preparaVecchio() {
    if (S.vecchioBuco !== S.veloBuco && opacita("velo-vecchio") <= 0.01 && !S.tween.vecchio) bucoIn("velo-vecchio", S.veloBuco);
  }
  function veloSu(g, durata) {
    var d = durata == null ? 900 : durata, a = opacita("velo");
    if (g === S.veloBuco) { veloA(VELO.opacita, d); return; }
    if (a <= 0.01) {
      if (S.tween.velo) { cancelAnimationFrame(S.tween.velo); S.tween.velo = null; }
      veloOp("velo", 0);
      bucoIn("velo", g); preparaVecchio();
      veloA(VELO.opacita, d);
      return;
    }
    if (S.vecchioBuco === S.veloBuco && opacita("velo-vecchio") <= 0.01 && !S.tween.vecchio) {
      // nello stesso fotogramma il vecchio (stessa sagoma) sostituisce il
      // velo, che a opacita' 0 cambia sagoma e poi risale
      if (S.tween.velo) { cancelAnimationFrame(S.tween.velo); S.tween.velo = null; }
      veloOp("velo-vecchio", a);
      veloOp("velo", 0);
      bucoIn("velo", g);
      // Fuori da entrambi i buchi i due strati si sommano: 1 - (1 - v)(1 - w). Il vecchio
      // segue la curva del velo (stessa durata, stessa ease, stesso fotogramma di partenza)
      // in modo che la somma vada da a a VELO.opacita senza avvallamento (con w = a(1 - k)
      // scendeva al 34% a meta').
      tween("vecchio", d, function (k) {
        var v = VELO.opacita * k, T = a + (VELO.opacita - a) * k;
        veloOp("velo-vecchio", Math.max(0, 1 - (1 - T) / (1 - v)));
      }, preparaVecchio);
      veloA(VELO.opacita, d);
      return;
    }
    // ripiego (una scelta nuova a meta' dissolvenza): il velo scende, cambia sagoma a
    // velo spento e risale
    tween("velo", Math.max(120, 350 * a / VELO.opacita), function (k) { veloOp("velo", a * (1 - k)); }, function () {
      bucoIn("velo", g); preparaVecchio();
      veloA(VELO.opacita, d);
    });
  }
  function veloGiu(durata) { veloA(0, durata); }

  // ---------- camera ----------
  // A Roma e nel municipio in basso c'e' il cartiglio piccolo (CARTIGLIO_SPAZIO px col suo
  // margine). Nell'area c'e' la scheda della 2D: su telefono chiusa in basso (la sua altezza
  // piu' 16 px), su desktop in basso a sinistra (l'area si inquadra alla sua destra).
  var CARTIGLIO_SPAZIO = { tel: 104, desk: 130 }, SPAZIO_MIN = 120;
  // desktop, nel municipio: il cartiglio con le cifre (largo CIFRE_LARG px, in basso a sinistra)
  // e' alto quanto mezza mappa: il municipio si inquadra alla sua destra
  var CIFRE_LARG = 300;
  function schedaSopra() {
    var el = S.livello === "area" && S.opt.scheda ? S.opt.scheda() : null;
    return el && el.offsetHeight ? el : null;
  }
  function padding() {
    if (S.lente) return paddingLente();
    var sch = schedaSopra();
    if (S.opt.mobile) return { top: Math.max(96, (S.opt.alto && S.opt.alto()) || 0), bottom: sch ? sch.offsetHeight + 16 : Math.max(CARTIGLIO_SPAZIO.tel, (S.opt.cartiglio && S.opt.cartiglio()) || 0), left: 22, right: 22 };
    if (sch) {
      // La tessera nello spazio libero fra la scheda (a sinistra) e il pannello Servizi (in
      // alto a destra). Nelle finestre strette (tablet, telefono in orizzontale) li' non resta
      // spazio (era negativo: lo zoom diventava NaN e la 3D non arrivava mai): si prova sopra
      // la scheda, poi sotto il pannello, sempre evitandolo. Il primo spazio di almeno SPAZIO_MIN px per
      // lato, altrimenti il piu' grande.
      var W = S.el.clientWidth, H = S.el.clientHeight, b = S.el.getBoundingClientRect(), r = sch.getBoundingClientRect();
      var accanto = Math.max(70, r.right - b.left + 24), sopra = Math.max(70, b.bottom - r.top + 16);
      var larg = function (p) { return W - p.left - p.right; }, alt = function (p) { return H - p.top - p.bottom; };
      var area = function (p) { return Math.max(0, larg(p)) * Math.max(0, alt(p)); };
      var scegli = function () {
        var pan = S.opt.pannello ? S.opt.pannello() || 0 : 0;
        var rp = Math.max(24, pan + 24);
        // fondo del pannello (px dal bordo alto della mappa): sotto di esso c'e' una fascia libera
        var fp = pan && S.opt.pannelloFondo ? S.opt.pannelloFondo() || 0 : 0;
        var prove = [
          { top: 70, bottom: 70, left: accanto, right: Math.max(70, pan + 24) },
          { top: 70, bottom: sopra, left: 24, right: Math.max(24, pan + 24) },
          { top: 24, bottom: 24, left: accanto, right: rp },
          { top: 24, bottom: sopra, left: 24, right: rp }
        ];
        if (fp) {
          prove.push({ top: fp + 16, bottom: 24, left: accanto, right: 24 });
          prove.push({ top: fp + 16, bottom: sopra, left: 24, right: 24 });
        }
        var buona = prove.filter(function (p) { return larg(p) >= SPAZIO_MIN && alt(p) >= SPAZIO_MIN; })[0];
        if (buona) return { p: buona, ok: true, pan: pan };
        // ripiego: accanto alla scheda e al pannello, margini minimi
        var ultima = { top: 24, bottom: 24, left: r.right - b.left + 10, right: pan + 10 };
        prove.push(ultima);
        return { p: prove.slice().sort(function (p, q) { return area(q) - area(p); })[0], ok: false, pan: pan };
      };
      // Prima col pannello Servizi come l'ha lasciato la persona; se la tessera non ha
      // SPAZIO_MIN px liberi, il pannello si riduce alla sola testata (libera la colonna) e si
      // riprova. A ogni nuova camera si parte di nuovo dal pannello com'era.
      if (S.opt.compattaPannello) S.opt.compattaPannello(false);
      var ris = scegli();
      if (!ris.ok && ris.pan && S.opt.compattaPannello && S.opt.compattaPannello(true)) {
        var ris2 = scegli();
        if (ris2.ok) ris = ris2; else S.opt.compattaPannello(false);
      }
      var scelta = ris.p;
      // mai un padding piu' grande dell'area: MapLibre non saprebbe inquadrare
      scelta = Object.assign({}, scelta);
      var resto = function (tot, x, y) {
        var max = Math.max(0, tot - 40);
        if (x + y > max) { var k = max / (x + y || 1); return [Math.floor(x * k), Math.floor(y * k)]; }
        return [x, y];
      };
      var v = resto(W, scelta.left, scelta.right), h = resto(H, scelta.top, scelta.bottom);
      scelta.left = v[0]; scelta.right = v[1]; scelta.top = h[0]; scelta.bottom = h[1];
      return scelta;
    }
    if (S.livello === "municipio" && S.opt.cifre) return { top: 70, bottom: 70, left: 14 + CIFRE_LARG + 30, right: 70 };
    return { top: 70, bottom: CARTIGLIO_SPAZIO.desk, left: 70, right: 70 };
  }
  // Nord in alto, come la 2D, nel municipio e nell'area (bearing 0); Roma intera ruotata (ROMA_BEARING).
  function vola(opt) {
    S.camArrivo = opt;
    if (S.opt.riduciMovimento) S.map.jumpTo(opt);
    else S.map.flyTo(Object.assign({ duration: 2500, curve: 1.42, essential: true }, opt));
    return opt.zoom;
  }
  // Inclinazioni (nord sempre in alto): l'area un po' piu' inclinata del municipio, cosi'
  // la tessera che si alza si vede; su telefono 2 gradi in meno.
  // Nell'area senza tessera la camera si inclina di piu': gli edifici si leggono in rilievo.
  function pitchFocus() { return TESSERA_AREA ? (S.opt.mobile ? 48 : 50) : (S.opt.mobile ? 52 : 56); }
  function pitchMunicipio() { return (S.opt.mobile ? 44 : 46) - 4; }
  // Metri per pixel allo zoom z di MapLibre: il mondo e' largo 512 * 2^z px (tessere da
  // 512), quindi 40075016,686 / 512 = 78271,517 m/px allo zoom 0 sull'equatore.
  function mppA(lat, z) { return 78271.517 * Math.cos(lat * Math.PI / 180) / Math.pow(2, z); }
  // Altezza della tessera d'area allo zoom z: AREA_PARETE px di parete a vista al centro
  // dell'area, all'inclinazione dell'area (la parete a schermo e' circa altezza / mpp *
  // sin(inclinazione)). Misurata in test_vista_3d.py (batteria_area: fra 40 e 80 px).
  // Con la base vettoriale l'area sale meno di prima (era 60 px di parete): attorno la citta'
  // ha gli edifici in rilievo, e la tessera e' un gradino, non una torre. Sul tetto la base
  // vettoriale vista dall'alto (fotografa). Con TESSERA_AREA false l'area non sale: resta la
  // citta' vera a terra, col bordo amaranto, la via e le piste disegnate a terra.
  var AREA_PARETE = 20, AREA_MIN = 30;
  var TESSERA_AREA = true;
  function altezzaArea(e, z) {
    if (!TESSERA_AREA) return 0;
    var mpp = mppA((e.box[1] + e.box[3]) / 2, z);
    // almeno AREA_MIN metri: gli edifici in rilievo dentro l'area restano sotto il tetto anche da vicino
    return Math.max(AREA_MIN, Math.min(900, mpp * AREA_PARETE / Math.sin(pitchFocus() * Math.PI / 180)));
  }
  // cameraForBounds non conosce l'inclinazione (la parte vicina si allarga,
  // quella lontana si stringe) ne' i tetti alzati. Si cerca la camera d'arrivo proiettando
  // il contorno vero (a terra e, se `quota(z)` da' metri, anche sul tetto) su una copia
  // della camera: tutto dentro lo schermo, sopra il cartiglio o la scheda, con `alto` px liberi sopra.
  // `bearing` (facoltativo, 0 di norma) solo per Roma intera.
  function inquadra(geo, box, pitch, maxZoom, alto, quota, durata, bearing) {
    var arrivo = arrivoCamera(geo, box, pitch, maxZoom, alto, quota, bearing);
    if (durata) arrivo.duration = durata;
    return vola(arrivo);
  }
  // La camera d'arrivo di inquadra, senza volarci ({ center, zoom, bearing, pitch }).
  // zoomMin (facoltativo): lo zoom minimo del calcolo, se la mappa ora ne ha un altro.
  function arrivoCamera(geo, box, pitch, maxZoom, alto, quota, bearing, zoomMin) {
    var pad = padding(), tr = S.map.transform.clone();
    // durante l'ingresso dall'intro la mappa e' senza limiti: l'arrivo si calcola con quelli di sempre
    if (S.ingresso) tr.setMaxBounds(maplibregl.LngLatBounds.convert(limiti(cache)));
    if (zoomMin != null) tr.minZoom = zoomMin;
    var pts = [];
    poligoni(geo).forEach(function (pol) {
      var r = pol[0], passo = Math.max(1, Math.floor(r.length / 160));
      for (var i = 0; i < r.length; i += passo) pts.push(new maplibregl.LngLat(r[i][0], r[i][1]));
    });
    var mcs = quota ? pts.map(function (ll) { return maplibregl.MercatorCoordinate.fromLngLat(ll); }) : null;
    // su telefono si stringono i margini
    var L = S.opt.mobile ? 14 : pad.left, R = tr.width - (S.opt.mobile ? 14 : pad.right), T = pad.top + alto, B = tr.height - pad.bottom - 10;
    S.dimInquadra = tr.width + "x" + tr.height;
    var rot = bearing || 0;
    var cam = S.map.cameraForBounds([[box[0], box[1]], [box[2], box[3]]], { padding: pad, bearing: rot }) || {};
    var centro = maplibregl.LngLat.convert(cam.center || [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]), z = cam.zoom || 11;
    tr.bearing = rot; tr.pitch = pitch;
    var misura = function () {
      tr.center = centro; tr.zoom = z;
      var b = [Infinity, Infinity, -Infinity, -Infinity], h = quota ? quota(z) : 0;
      var su = function (q) { b[0] = Math.min(b[0], q.x); b[1] = Math.min(b[1], q.y); b[2] = Math.max(b[2], q.x); b[3] = Math.max(b[3], q.y); };
      pts.forEach(function (ll) { su(tr.locationPoint(ll)); });
      if (h) mcs.forEach(function (mc) { su(tr.coordinatePoint(mc, h)); });
      return b;
    };
    // il centro del contorno a schermo va al centro dello spazio libero
    var centra = function () {
      var b = misura(), dx = (b[0] + b[2]) / 2 - (L + R) / 2, dy = (b[1] + b[3]) / 2 - (T + B) / 2;
      centro = tr.pointLocation(new maplibregl.Point(tr.width / 2 + dx, tr.height / 2 + dy));
    };
    for (var i = 0; i < 10; i++) {
      var b = misura(), sc = Math.min((R - L) / (b[2] - b[0]), (B - T) / (b[3] - b[1]));
      if (!(sc > 0 && isFinite(sc))) break;               // niente spazio: resta lo zoom di cameraForBounds
      z = Math.min(maxZoom, z + Math.log(sc) / Math.LN2 * 0.9);
      centra();
    }
    // Ultimi ritocchi, ricentrando a ogni passo: lo spazio libero non contiene sempre il
    // centro dello schermo, e allontanandosi attorno a quello il contorno ne usciva (su un
    // tablet lo zoom scendeva di 1,5 livelli, la tessera restava minuscola).
    for (var j = 0; j < 30; j++) {
      var f = misura();
      if (f[0] >= L - 1 && f[2] <= R + 1 && f[1] >= T - 1 && f[3] <= B + 1) break;
      z -= 0.05;
      centra();
    }
    return { center: [centro.lng, centro.lat], zoom: z, bearing: rot, pitch: pitch };
  }
  // Finestra cambiata (telefono ruotato, finestra ridimensionata): la camera reinquadra la
  // selezione corrente, senza rifare il passaggio; a passaggio in corso aspetta che finisca
  // (una selezione nuova cancella l'attesa e inquadra da se').
  function riquadra() {
    if (!S || !S.sel) return;
    if (!S.pronta || S.map.isMoving()) { S.timer.push(setTimeout(riquadra, 300)); return; }
    var sel = S.sel, c = cache;
    // la soglia del telefono della 2D (suMobile): ruotato, il telefono puo' passarla
    S.opt.mobile = window.matchMedia(window.MAPPA_MQ_TELEFONO || "(max-width: 720px)").matches;
    // nella lente la camera resta dov'e', se non c'e' un disegno da inquadrare
    // (in Trasporti "tieni" e "centro" tengono il punto e lo zoom d'arrivo, S.tpCam: si rifa' quella)
    if (S.lente) { if (S.tpCam && (lenteTrasp() || lenteCaccia())) tpVolaSu(S.tpCam.ll, S.tpCam.z, 600, true); else if (S.lenteBox) inquadraLente(600); return; }
    if (sel.tipo === "roma") cameraRoma(600);
    else if (sel.tipo === "municipio") inquadra(c.munGeo[sel.arabo], c.munBox[sel.arabo], pitchMunicipio(), 14, MUN_PARETE, null, 600);
    else { var e = c.byCode[sel.codice]; inquadra(e.g, e.box, pitchFocus(), 16.2, 12, function (zz) { return altezzaArea(e, zz); }, 600); }
  }
  // Roma intera come l'ingresso di prima: inclinata e ruotata, tutta nello schermo sopra
  // il cartiglio, tetti compresi (le tessere piu' alte, i rioni).
  function cameraRoma(durata) {
    return inquadra(cache.romaGeo, cache.romaBox, pitchRoma(), 12, 0, function () { return H_TIPO.RIONE; }, durata, ROMA_BEARING);
  }
  // La stessa camera senza volarci (il mosaico ci arriva con la sua discesa), calcolata con lo
  // zoom minimo di sempre anche durante l'ingresso: e' l'arrivo che darebbe cameraRoma.
  function arrivoRoma() {
    return arrivoCamera(cache.romaGeo, cache.romaBox, pitchRoma(), 12, 0, function () { return H_TIPO.RIONE; }, ROMA_BEARING, ZOOM_MIN);
  }
  // Municipio: tutto il contorno, con lo spazio per le pareti in alto.
  function cameraMunicipio(m, pitch, maxZoom) { return inquadra(cache.munGeo[m], cache.munBox[m], pitch, maxZoom, MUN_PARETE); }

  // ---------- mappa ----------
  // Lo stile di partenza: la base del build, con il fondo crema, l'attribuzione e, sotto
  // l'intro (mosaico), la base coperta dal crema del disegno ("copri-base", quasi opaco: le
  // tile arrivano e si disegnano gia', pronte per la discesa; vedi aspetto).
  // Un errore della base (OpenFreeMap): le sue tile e il TileJSON (sourceId), o lo sprite
  // delle icone, che MapLibre segnala senza sorgente. Senza rete fetch rifiuta con un
  // TypeError senza indirizzo; un errore HTTP porta l'url. Il resto della 3D ha i dati gia'
  // in pagina e chiede alla rete solo i glifi, dal sito: un fetch rifiutato e' la base (o
  // la rete che manca del tutto, e anche allora la 3D vive senza base).
  function erroreBase(ev) {
    if (!ev) return false;
    if (ev.sourceId === "openmaptiles" || ev.tile) return true;
    var e = ev.error || {}, sprite = String((BASE3D && BASE3D.stile && BASE3D.stile.sprite) || "");
    if (e.url && sprite && String(e.url).indexOf(sprite.replace(/\/sprites\/.*$/, "")) === 0) return true;
    return e.name === "TypeError" && /fetch|network|load failed/i.test(e.message || "");
  }
  function stileBase(c) {
    var st = JSON.parse(JSON.stringify(BASE3D.stile)), dir = document.baseURI.replace(/[?#].*$/, "").replace(/[^/]*$/, "");
    // Le tile della base solo dentro i limiti della camera (limiti, [ovest, sud, est, nord]):
    // inclinata, MapLibre chiedeva le tile d'orizzonte fino a 44-45 gradi nord, sotto la
    // maschera (oltre 800 KB all'avvio su telefono). Le opzioni vincono sul TileJSON.
    if (c && c.romaBox) { var lim = limiti(c); st.sources.openmaptiles.bounds = [lim[0][0], lim[0][1], lim[1][0], lim[1][1]]; }
    // Niente transizioni di stile (MapLibre ne mette 300 ms a ogni setPaintProperty): ogni
    // passaggio e' gia' animato qui, fotogramma per fotogramma. Con la transizione lo
    // scambio fra velo e velo vecchio arrivava in ritardo mentre il buco nuovo era gia'
    // disegnato: la destinazione restava scoperta per un fotogramma o due.
    st.transition = { duration: 0, delay: 0 };
    st.glyphs = dir + BASE3D.glifi;
    // su telefono il testo corto della 2D; le fonti complete sono in "Cos'e'"
    st.sources.openmaptiles.attribution = (S.opt.mobile ? "Progetto indipendente · Dati: Roma Capitale · © " : "Progetto indipendente · Dati: Roma Capitale, GeoRoma e altre fonti · © ") +
      "<a href=\"https://www.openstreetmap.org/copyright\" target=\"_blank\" rel=\"noopener\">" + (S.opt.mobile ? "OpenStreetMap</a>" : "OpenStreetMap contributors</a>") +
      " · <a href=\"https://openfreemap.org\" target=\"_blank\" rel=\"noopener\">OpenFreeMap</a> © <a href=\"https://www.openmaptiles.org/\" target=\"_blank\" rel=\"noopener\">OpenMapTiles</a>";
    st.sources.copri = { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [MONDO] } } };
    var etichette = [];
    st.layers.forEach(function (l) {
      if (l.id === "background") { l.id = "fondo"; l.paint["background-color"] = S.ingresso ? MOSAICO.fondo : FONDO; }
      // edifici e nomi della base nascono spenti: si accendono nell'area (baseArea)
      if (l.type === "symbol" || l.id === EDIFICI) { l.layout = l.layout || {}; l.layout.visibility = "none"; }
      if (l.type === "symbol") etichette.push(l.id);
      // gli edifici a terra stanno sopra copri-base: con la base coperta nascono trasparenti e
      // tornano con lei (scopriBase); quelli del tetto hanno subito l'opacita' di sempre
      if (l.id === EDIFICI) {
        l.paint = l.paint || {};
        S.edificiOp = l.paint["fill-extrusion-opacity"] != null ? l.paint["fill-extrusion-opacity"] : 1;
        if (S.copri) l.paint["fill-extrusion-opacity"] = 0;
      }
    });
    S.baseEtichette = etichette;
    // i nostri strati vanno sotto gli edifici e i nomi della base, sopra suolo, acqua e strade
    S.primaSopra = st.layers.filter(function (l) { return l.type === "symbol" || l.id === EDIFICI; })[0].id;
    var i = st.layers.map(function (l) { return l.id; }).indexOf(S.primaSopra);
    // Senza intro la base nasce coperta dal fondo (S.copri) e si scopre quando le sue tile
    // ci sono (scopriBase): prima comparivano a pezzi sotto aree e confini gia' disegnati.
    st.layers.splice(i, 0, { id: "copri-base", type: "fill", source: "copri",
      paint: { "fill-color": S.ingresso ? MOSAICO.fondo : FONDO, "fill-opacity": S.ingresso ? 1 - VELATO : (S.copri ? 1 : 0), "fill-antialias": false } });
    return st;
  }
  // Edifici in rilievo e nomi della base: solo nell'area, dove la camera e' vicina e non ci
  // sono tessere alzate da attraversare.
  function baseArea(su) {
    if (S.baseSu === su) return;
    S.baseSu = su;
    var v = su ? "visible" : "none";
    // Con la tessera alzata i nomi della base restano spenti: stanno a terra e si disegnano
    // sopra le estrusioni, galleggerebbero sul tetto fuori posto (il tetto ha i suoi, nella carta).
    // Bordo, via e piste a terra servono solo senza tessera (con la tessera sono sulla carta).
    var aTerraV = su && !TESSERA_AREA ? "visible" : "none";
    if (S.map.getLayer(EDIFICI)) S.map.setLayoutProperty(EDIFICI, "visibility", v);
    S.baseEtichette.forEach(function (id) { if (S.map.getLayer(id)) S.map.setLayoutProperty(id, "visibility", aTerraV); });
    // sotto gli edifici le aree vicine restano solo un accenno del loro colore (fattore a)
    if (S.map.getLayer("aree-fill")) fattoreAree("a", su ? 1 : 0, 300);
    ["focus-linea", "via-linea", "via-alone", "cicl-pista", "cicl-corsia", "cicl-alone"].forEach(function (id) {
      if (S.map.getLayer(id)) S.map.setLayoutProperty(id, "visibility", aTerraV);
    });
  }
  // La base coperta all'apertura (S.copri, stileBase) si scopre in COPRI_SFUMA ms appena le
  // sue tile della vista ci sono, al piu' dopo COPRI_MAX ms (base lenta o irraggiungibile).
  var COPRI_SFUMA = 350, COPRI_MAX = 4000;
  function scopriBase() {
    var mio = S, t0 = performance.now(), giri = 0;
    var guarda = function () {
      if (S !== mio || !S.copri) return;
      var pronta = false;
      // dal secondo disegno: prima le tile non sono ancora chieste e la sorgente risulta "caricata"
      try { pronta = S.disegnata && ++giri > 2 && S.map.isSourceLoaded("openmaptiles"); } catch (e) { pronta = true; }
      if (!pronta && performance.now() - t0 < COPRI_MAX) { requestAnimationFrame(guarda); return; }
      S.copri = false;
      tween("copri", COPRI_SFUMA, function (k) {
        S.map.setPaintProperty("copri-base", "fill-opacity", 1 - k);
        // l'opacita' di arrivo e' quella della lente (piu' chiari in Trasporti, opEdifici)
        var eo = opEdifici();
        if (S.map.getLayer(EDIFICI) && typeof eo === "number") { S.map.setPaintProperty(EDIFICI, "fill-extrusion-opacity", eo * k); S.tpEdifici = k >= 1 ? eo : null; }
      });
    };
    requestAnimationFrame(guarda);
  }
  function creaMappa(el, c) {
    // Su Chrome MapLibre usa un solo worker (Safari fino a 3): le otto sorgenti GeoJSON
    // stavano in coda una dietro l'altra, e a ogni livello di zoom attraversato da un volo
    // lungo le loro tessere arrivavano con 0,3-0,6 s di ritardo (aree a rettangoli, tetto
    // senza pareti). Conta solo prima della prima mappa della pagina.
    var nw = Math.min(3, Math.max(1, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
    if (maplibregl.getWorkerCount && maplibregl.setWorkerCount && maplibregl.getWorkerCount() < nw) maplibregl.setWorkerCount(nw);
    // Senza intro la camera nasce piatta sul riquadro che la 2D guardava (opt.vista2D, [ovest,
    // sud, est, nord]): il primo volo parte da li' (inclinandosi sul posto se la selezione e'
    // gia' a schermo), non da Roma intera.
    var v = !S.ingresso && S.opt.vista2D, box = v && v.length === 4 && v.every(isFinite) && v[2] > v[0] && v[3] > v[1] ? v : null;
    var map = new maplibregl.Map({
      container: el,
      style: stileBase(c),
      bounds: box ? [[box[0], box[1]], [box[2], box[3]]] : [[c.romaBox[0], c.romaBox[1]], [c.romaBox[2], c.romaBox[3]]],
      fitBoundsOptions: { padding: box ? 0 : 20 },
      minZoom: S.ingresso ? INGRESSO.zoomMin : ZOOM_MIN, maxZoom: 18, maxPitch: 70,
      maxBounds: S.ingresso ? null : limiti(c),
      bearing: 0, dragRotate: false, pitchWithRotate: false, touchPitch: false,
      attributionControl: false,
      antialias: !S.opt.mobile,
      pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
      fadeDuration: 0,
      // etichette dei tasti in italiano, come quelli della 2D
      locale: { "NavigationControl.ZoomIn": "Ingrandisci", "NavigationControl.ZoomOut": "Riduci" }
    });
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    // Attribuzione sempre leggibile (mai compressa nell'icona): su telefono in alto a destra,
    // il basso e' del cartiglio e della scheda.
    map.addControl(new maplibregl.AttributionControl({ compact: false }), S.opt.mobile ? "top-right" : "bottom-right");
    // Zoom in alto a sinistra come nella 2D, con la "vista d'insieme" alla sua destra (vista-3d.css)
    if (!S.opt.mobile) map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-left");
    return map;
  }

  // Retino delle zone funzionali, come preparaPattern della 2D: una tessera per colore
  // di PALETTE, fondo al 16%, riga di 2,4 px all'85%, passo di 7 px a 45 gradi. Il passo
  // in diagonale di 7 px vuole una tessera di 7*radice(2) = ~10 px per ripetersi senza giunte.
  function registraRetini() {
    var pr = Math.min(window.devicePixelRatio || 1, 2), lato = 10, px = Math.round(lato * pr);
    S.opt.palette.forEach(function (col, i) {
      var id = "retino-" + i;
      if (S.map.hasImage(id)) return;
      var cv = document.createElement("canvas"); cv.width = px; cv.height = px;
      var x = cv.getContext("2d");
      x.scale(px / lato, px / lato);
      x.globalAlpha = 0.16; x.fillStyle = col; x.fillRect(0, 0, lato, lato);
      x.globalAlpha = 0.85; x.strokeStyle = col; x.lineWidth = 2.4; x.lineCap = "square";
      // righe "/" (la verticale ruotata di 45 gradi della 2D), ripetute oltre i bordi
      [-lato, 0, lato].forEach(function (o) { x.beginPath(); x.moveTo(o - 1, lato + 1); x.lineTo(o + lato + 1, -1); x.stroke(); });
      S.map.addImage(id, x.getImageData(0, 0, px, px), { pixelRatio: px / lato });
    });
  }

  // ---------- Lente Ciclabili: gli strati ----------
  // Nell'ordine di disegno della 2D (bpAggiornaStrati): previste, in corso, fatte (OSM), GRAB;
  // sopra la via cercata e le linee accese della scheda. `s`: la casella che li accende (null:
  // sempre, nella lente); `op`: l'opacita' piena (attenuata da BP.attenua con una scheda aperta).
  // bp-tocco e bp-tocco-osm non si vedono: servono al tocco (bpColpo), anche per le tratte
  // percorribili del Biciplan (g 0), che la 2D disegna con le linee di OSM.
  function bpLargo(w) { return ["interpolate", ["linear"], ["zoom"], 10, w * 0.7, 13, w, 16, w * 1.35, 18, w * 1.7]; }
  function bpLinea(id, src, filtro, colore, w, op, extra) {
    var l = { id: id, type: "line", source: src, layout: { "line-cap": "round", "line-join": "round", visibility: "none" },
              paint: { "line-color": colore, "line-width": bpLargo(w), "line-opacity": op } };
    if (filtro) l.filter = filtro;
    if (extra && extra.dash) l.paint["line-dasharray"] = extra.dash;
    if (extra && extra.butt) l.layout["line-cap"] = "butt";
    return l;
  }
  var BP_G = function (g) { return ["==", ["get", "g"], g]; }, BP_GRAB = [">", ["get", "l"], 0];
  var BP_STRATI = [
    { s: "previste", op: 0.6, l: bpLinea("bp-previste", "bp-tratte", BP_G(2), BP.previste, 3.2, 0.6, { dash: [0.01, 2.5] }) },
    { s: "corso", op: 0.8, l: bpLinea("bp-corso-alone", "bp-tratte", BP_G(1), "#FFFFFF", 5.5, 0.8) },
    { s: "corso", op: 1, l: bpLinea("bp-corso", "bp-tratte", BP_G(1), BP.corso, 3.4, 1) },
    { s: "fatte", op: 0.8, l: bpLinea("bp-fatte-alone", "bp-osm", null, "#FFFFFF", 5.5, 0.8) },
    { s: "fatte", op: 1, l: bpLinea("bp-fatte-pista", "bp-osm", ["!", ["get", "c"]], BP.fatte, 2.8, 1) },
    { s: "fatte", op: 1, l: bpLinea("bp-fatte-corsia", "bp-osm", ["get", "c"], BP.fatte, 2.6, 1, { dash: [1.9, 1.9], butt: true }) },
    { s: "grab", op: 0.9, l: bpLinea("bp-grab-alone", "bp-tratte", BP_GRAB, "#FFFFFF", 7.5, 0.9) },
    { s: "grab", op: 1, l: bpLinea("bp-grab", "bp-tratte", BP_GRAB, BP.grab, 4.6, 1) },
    { s: null, l: bpLinea("bp-via-alone", "bp-via", null, "#FFFFFF", 8, 0.9) },
    { s: null, l: bpLinea("bp-via", "bp-via", null, BP.via, 4, 0.85) },
    { s: null, l: bpLinea("bp-sel-alone", "bp-sel", null, "#FFFFFF", 11, 1) },
    { s: null, l: bpLinea("bp-sel", "bp-sel", ["all", ["!", ["get", "corsia"]], ["!", ["get", "puntini"]]], ["get", "colore"], 6, 1) },
    { s: null, l: bpLinea("bp-sel-corsia", "bp-sel", ["get", "corsia"], ["get", "colore"], 6, 1, { dash: [1.33, 1], butt: true }) },
    { s: null, l: bpLinea("bp-sel-puntini", "bp-sel", ["get", "puntini"], ["get", "colore"], 7, 1, { dash: [0.01, 1.6] }) },
    { s: "tocco", l: bpLinea("bp-tocco", "bp-tratte", null, "#000000", 2, 0) },
    { s: "fatte", tocco: true, l: bpLinea("bp-tocco-osm", "bp-osm", null, "#000000", 2, 0) }
  ];

  function aggiungiLayer(c) {
    var map = S.map, palette = S.opt.palette;
    // tutti sotto edifici e nomi della base (stileBase)
    var add = function (l) { map.addLayer(l, S.primaSopra); };
    map.setLight({ anchor: "map", color: "#FFF6EC", intensity: 0.42, position: [1.4, 205, 38] });
    map.addSource("aree", { type: "geojson", data: c.tessere, promoteId: "codice" });
    map.addSource("municipi", { type: "geojson", data: c.municipi });
    map.addSource("maschera", { type: "geojson", data: c.maschera });
    map.addSource("roma", { type: "geojson", data: c.roma, promoteId: "codice" });
    map.addSource("focus", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    // il municipio che si alza: le sue aree e i loro bordi, per codice (stato `k` per area)
    ["mun", "mun-bordo"].forEach(function (id) {
      map.addSource(id, { type: "geojson", data: { type: "FeatureCollection", features: [] }, promoteId: "codice" });
    });
    S.colMun = ["match", ["get", "m"]]; S.colLinea = ["match", ["get", "m"]];
    var retino = ["match", ["get", "m"]];
    palette.forEach(function (col, i) { S.colMun.push(i + 1, col); S.colLinea.push(i + 1, scurisci(col, 0.62)); retino.push(i + 1, "retino-" + i); });
    S.colMun.push("#9aa0a6"); S.colLinea.push(scurisci("#9aa0a6", 0.62)); retino.push("retino-0");
    registraRetini();

    // Tutto piatto e a terra, come la 2D: maschera fuori Roma, riempimento (o retino per
    // le zone funzionali), contorno, confini dei municipi, velo; sopra solo le estrusioni
    // del focus. Filtri fissati qui una volta sola, mai cambiati nei passaggi.
    // Sotto l'intro (mosaico) maschera e confini nascono velati (VELATO): tornano nella discesa (aspetto).
    add({ id: "maschera", type: "fill", source: "maschera",
      paint: { "fill-color": MASCHERA.colore, "fill-opacity": S.ingresso ? VELATO : MASCHERA.opacita, "fill-antialias": false } });
    add({ id: "aree-fill", type: "fill", source: "aree", filter: ["!=", ["get", "zf"], true],
      paint: { "fill-color": S.colMun, "fill-opacity": 0, "fill-antialias": false } });
    add({ id: "aree-retino", type: "fill", source: "aree", filter: ["==", ["get", "zf"], true],
      paint: { "fill-pattern": retino, "fill-opacity": 0, "fill-antialias": false } });
    add({ id: "aree-linea", type: "line", source: "aree",
      paint: { "line-color": S.colLinea, "line-width": 1, "line-opacity": 0 } });
    // i confini sottili e neutri della lente piatta (LENTE), incrociati con aree-linea dal
    // fattore q (espressioni): colore e larghezza non si riscrivono mai
    add({ id: "aree-linea-lente", type: "line", source: "aree",
      paint: { "line-color": LENTE.confine, "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.6, 14, 1.1, 17, 1.6], "line-opacity": 0 } });
    // confini dei municipi come la 2D (.municipio-line: amaranto, 1,4 px, 55%); quello del
    // municipio scelto si accende con l'opacita', non con un filtro
    add({ id: "mun-line", type: "line", source: "municipi",
      paint: { "line-color": S.opt.amaranto, "line-opacity": S.ingresso ? VELATO : MUN_LINEA, "line-width": 1.4 } });
    // Solo sotto l'intro: il contorno di Roma, lo stesso tratto del disegno (anelli di
    // opt.ingresso.contorno()), nello stesso punto; si spegne nella discesa e resta spento.
    var anelli = S.ingresso ? contornoIngresso() : null;
    if (anelli) {
      map.addSource("contorno", { type: "geojson", data: { type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: anelli } } });
      add({ id: "contorno", type: "line", source: "contorno", layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": S.opt.amaranto, "line-width": MOSAICO.linea, "line-opacity": 1 } });
    }
    add(strVelo("velo"));
    add(strVelo("velo-vecchio"));
    add({ id: "mun-focus", type: "line", source: "municipi",
      // il confine del municipio scelto si accende con una dissolvenza breve dello stile
      paint: { "line-color": S.opt.amaranto, "line-width": ["interpolate", ["linear"], ["zoom"], 10, 2.5, 14, 5], "line-opacity": 0,
               "line-opacity-transition": { duration: 300, delay: 0 } } });
    // L'area aperta, a terra (la tessera non sale piu': sotto c'e' la citta' vera): il bordo
    // amaranto, poi le piste ciclabili accese e la via aperta come nella 2D (alone bianco e
    // inchiostro scuro), sopra il velo. Accesi solo nell'area (baseArea).
    map.addSource("via", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addSource("cicl", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    var tondo = { "line-cap": "round", "line-join": "round", visibility: "none" };
    add({ id: "focus-linea", type: "line", source: "focus", layout: { "line-join": "round", visibility: "none" },
      paint: { "line-color": S.opt.amaranto, "line-width": ["interpolate", ["linear"], ["zoom"], 12, 3, 17, 6] } });
    add({ id: "cicl-alone", type: "line", source: "cicl", layout: tondo,
      paint: { "line-color": CICL.alone, "line-width": ["interpolate", ["linear"], ["zoom"], 12, 4, 17, 9] } });
    add({ id: "cicl-pista", type: "line", source: "cicl", filter: ["!", ["get", "corsia"]], layout: tondo,
      paint: { "line-color": CICL.colore, "line-width": ["interpolate", ["linear"], ["zoom"], 12, 2, 17, 4.5] } });
    add({ id: "cicl-corsia", type: "line", source: "cicl", filter: ["get", "corsia"], layout: { "line-join": "round", visibility: "none" },
      paint: { "line-color": CICL.colore, "line-width": ["interpolate", ["linear"], ["zoom"], 12, 1.8, 17, 4], "line-dasharray": [2, 2] } });
    add({ id: "via-alone", type: "line", source: "via", layout: tondo,
      paint: { "line-color": "rgba(255,255,255,0.95)", "line-width": ["interpolate", ["linear"], ["zoom"], 12, 7, 17, 13] } });
    add({ id: "via-linea", type: "line", source: "via", layout: tondo,
      paint: { "line-color": "#241B1A", "line-width": ["interpolate", ["linear"], ["zoom"], 12, 4, 17, 7] } });
    // Lenti (modalita' piatta): le strade dei 15 minuti a terra, sotto edifici e nomi della
    // base, come la 2D (strade sottili; l'alone largo e' una tela sotto di loro, aloneLente).
    map.addSource("lente-linee", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    add({ id: "lente-linea", type: "line", source: "lente-linee", layout: { "line-cap": "round", "line-join": "round", visibility: "none" },
      paint: { "line-color": S.opt.amaranto, "line-width": LENTE.linea, "line-opacity": LENTE.lineaOp } });
    // Lente Ciclabili: gli strati della 2D a terra, sotto edifici e nomi (BP_STRATI, bpStile)
    ["bp-tratte", "bp-osm", "bp-via", "bp-sel"].forEach(function (id) {
      map.addSource(id, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    });
    BP_STRATI.forEach(function (x) { add(x.l); });
    // Lente Trasporti: Copertura, rete, fermate e selezioni a terra, poi i mezzi (strato WebGL,
    // sotto gli edifici); numeri di Vicino a te e sigle dei mezzi sopra tutto (tpAggiungiSopra)
    tpAggiungiStrati(add);
    // Lente Caldo: le aree colorate a terra (cvAggiungiStrati)
    cvAggiungiStrati(add);
    // Caccia ai muri: zona, percorso e muri a terra, sotto edifici e nomi (cmAggiungiStrati)
    cmAggiungiStrati(add);
    // i nomi delle aree, discreti, sopra tutto (dalla base vengono i nomi delle vie): solo i tipi
    // accesi, scritti da nomiLente (un punto per area, pochi KB)
    map.addSource("lente-nomi", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addLayer({ id: "lente-nomi", type: "symbol", source: "lente-nomi", minzoom: 10, maxzoom: 16,
      layout: { visibility: "none", "text-field": ["get", "nome"], "text-font": ["Montserrat Medium"],
                "text-size": ["interpolate", ["linear"], ["zoom"], 10, S.opt.mobile ? 9.5 : 10, 15, S.opt.mobile ? 12 : 13],
                "text-max-width": 7, "text-letter-spacing": 0.03, "text-padding": 6, "symbol-sort-key": ["get", "ordine"] },
      paint: { "text-color": LENTE.nome, "text-halo-color": LENTE.nomeAlone, "text-halo-width": 1.4,
               "text-opacity": 0.85 } });
    tpAggiungiSopra();
    // Lente Acqua: fontanelle, case dell'acqua e punti accesi sopra tutto (aqAggiungiStrati): un
    // punto a terra sul marciapiede finirebbe dietro gli edifici in rilievo
    aqAggiungiStrati(function (l) { S.map.addLayer(l); });
    S.baseSu = null; baseArea(false); aTerra();
    espressioni();
    // Municipio alzato: ogni area del colore pieno del municipio (come la selezione della
    // 2D), alta hTipo * k; sopra, il contorno scurito come bordo estruso alla stessa quota
    // (le linee stanno a terra). k arriva come feature-state: un'espressione con ["get"]
    // cambiata con setPaintProperty rifarebbe le tessere della sorgente a ogni fotogramma.
    // Nascosti finche' la piu' bassa non supera i 2 m (vedi altezzaMun).
    var k = ["coalesce", ["feature-state", "k"], 0], hk = ["*", ["get", "hTipo"], k];
    add({ id: "mun-ext", type: "fill-extrusion", source: "mun", layout: { visibility: "none" }, paint: {
      "fill-extrusion-color": ["get", "col"], "fill-extrusion-height": hk, "fill-extrusion-base": 0, "fill-extrusion-opacity": 1 } });
    add({ id: "mun-bordo", type: "fill-extrusion", source: "mun-bordo", layout: { visibility: "none" }, paint: {
      "fill-extrusion-color": ["get", "col"], "fill-extrusion-base": ["max", 0, ["-", hk, 1]], "fill-extrusion-height": ["+", hk, 2],
      "fill-extrusion-opacity": 1, "fill-extrusion-vertical-gradient": false } });
    S.munVis = "none";
    // Roma in rilievo: altezza per area come feature-state `h` (metri), scritta a ogni
    // fotogramma della crescita (mai un'espressione con ["get"] cambiata, mai un filtro).
    // Sempre accesa (uno strato a visibility none ferma la sua sorgente: la crescita
    // partirebbe senza tessere); a terra ha opacita' 0 e non si disegna.
    // Col mosaico anche la base e' per area (feature-state `b`, metri: la tessera che cade, o
    // parcheggiata sopra la camera), e il colore va dal crema al suo (`c`, preparaEvidenza);
    // finito il mosaico b vale 0 e c 1: stesso disegno di sempre, espressioni mai cambiate.
    add({ id: "roma-ext", type: "fill-extrusion", source: "roma", paint: {
      "fill-extrusion-color": ["get", "col"], "fill-extrusion-height": ["coalesce", ["feature-state", "h"], 0],
      "fill-extrusion-base": S.ingresso ? ["coalesce", ["feature-state", "b"], 0] : 0,
      "fill-extrusion-opacity": 0, "fill-extrusion-vertical-gradient": true } });
    S.romaSu = false; S.romaOp = 0;
    // Tessera del focus: un blocco solo, il contorno dell'area estruso (pareti amaranto),
    // e sopra il tetto disegnato da strCarta alla stessa quota (colore del municipio, poi la
    // carta, col bordo amaranto dipinto nella texture). Prima le pareti erano un anello di
    // pezzi sovrapposti (un rettangolo per lato e un esagono per vertice) con lastra e bordo
    // estrusi uno o due metri sopra: facce quasi coincidenti, e in movimento la profondita'
    // le alternava a ogni fotogramma (pareti che sfarfallavano e cambiavano spessore).
    // Il tetto si disegna prima delle pareti e ne scrive la profondita': la faccia di cima
    // del blocco (amaranto, TETTO_STACCO px sotto) non passa mai, nemmeno con la rampa
    // d'opacita' (SFUMA_M), dove dal tetto trasparente traspariva rosa.
    add(strCarta("focus-carta", function () {
      return { c: S.carta, h: S.focusH, op: S.focusOp, su: S.focusVis === "visible" && !!(S.focus && S.focus.forma) };
    }));
    add({ id: "focus-wall", type: "fill-extrusion", source: "focus", paint: {
      "fill-extrusion-color": S.opt.amaranto, "fill-extrusion-height": 0, "fill-extrusion-base": 0, "fill-extrusion-opacity": 1 } });
    // La tessera uscente (vedi passaAllaUscente): stessa forma della attiva, gia' nelle tessere della
    // sua sorgente e a opacita' 0; al cambio d'area prende la quota della attiva e scende
    // mentre l'attiva sale con la forma nuova.
    map.addSource("focus-giu", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    add(strCarta("focus-giu-carta", function () {
      return { c: S.giu.carta, h: S.giu.h, op: S.giu.o, su: S.giu.h >= 2 };
    }));
    add({ id: "focus-giu-wall", type: "fill-extrusion", source: "focus-giu", paint: {
      "fill-extrusion-color": S.opt.amaranto, "fill-extrusion-height": 0, "fill-extrusion-base": 0, "fill-extrusion-opacity": 0 } });
    // gli edifici sul tetto, col colore e l'opacita' di quelli a terra
    map.addSource(EDIFICI_TETTO, { type: "geojson", data: { type: "FeatureCollection", features: [] }, promoteId: "k" });
    var bq = ["coalesce", ["feature-state", "b"], MOSAICO.parcheggio];
    add({ id: EDIFICI_TETTO, type: "fill-extrusion", source: EDIFICI_TETTO, paint: {
      "fill-extrusion-color": map.getPaintProperty(EDIFICI, "fill-extrusion-color"),
      "fill-extrusion-opacity": S.edificiOp != null ? S.edificiOp : map.getPaintProperty(EDIFICI, "fill-extrusion-opacity"),
      "fill-extrusion-base": ["+", bq, ["get", "m"]], "fill-extrusion-height": ["+", bq, ["get", "h"]] } });
    S.edTetto = { chiave: "", f: null, g: null };
  }

  // ---------- carta sul tetto della tessera d'area ----------
  // Le tile OSM dell'area, a uno zoom vicino a quello d'arrivo, composte in un canvas e
  // ritagliate sul contorno: e' la texture di un rettangolo alla quota del tetto, allineato
  // al mondo (gli angoli sono i bordi delle tile in coordinate mercatore). Lo strato WebGL
  // (custom, "3d") condivide la profondita' delle estrusioni: le pareti restano davanti e
  // dietro come prima. Si disegna solo con la tessera su (S.focusVis "visible"); finche' le
  // tile arrivano il tetto e' il fondo della carta (crema velato del colore del municipio,
  // lo stesso tono della carta finita, col bordo), poi la carta lo sostituisce sfumando in
  // CARTA_MIX ms. Col colore pieno del municipio il tetto passava a scatto dal verde pieno
  // alla carta chiara. Niente addLayer ne' setData durante le transizioni: lo strato
  // c'e' da subito. Una via aperta (S.via) si dipinge sulla carta, ritagliata sul contorno,
  // come la 2D: inchiostro scuro col bordo bianco. Le piste ciclabili accese (S.cicl) si
  // dipingono allo stesso modo, sotto la via. La carta senza via ne' piste resta (c.nuda):
  // si tolgono o cambiano senza ricaricare le tile (c.rifai), e nessuna superficie in piu'.
  function caricaCarta(e, col, z, W) {
    var zt = Math.max(10, Math.min(18, Math.round(z) + 1)), n, x0, y0, x1, y1;
    var tx = function (lon, k) { return (lon + 180) / 360 * k; };
    var ty = function (lat, k) { var r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * k; };
    for (;; zt--) {
      n = Math.pow(2, zt);
      x0 = Math.floor(tx(e.box[0], n)); x1 = Math.floor(tx(e.box[2], n));
      y0 = Math.floor(ty(e.box[3], n)); y1 = Math.floor(ty(e.box[1], n));
      if ((x1 - x0 + 1) * 256 <= 4096 && (y1 - y0 + 1) * 256 <= 4096) break;
    }
    // c.canvas e' sempre il tetto da disegnare (c.ver cambia a ogni canvas nuovo): subito il
    // fondo della carta velato, poi la carta (c.pronta) quando arrivano tutte le tile.
    var c = { id: ++NUM_CARTA, edifici: null, pronta: false, finita: false, ver: 0, box: [x0 / n, y0 / n, (x1 + 1) / n, (y1 + 1) / n], lat: (e.box[1] + e.box[3]) / 2 };
    var larg = (x1 - x0 + 1) * 256, alt = (y1 - y0 + 1) * 256;
    // il contorno (con i buchi) in pixel della texture
    var contorno = new Path2D();
    poligoni(e.g).forEach(function (pol) { pol.forEach(function (r) {
      r.forEach(function (q, i) {
        var px = (tx(q[0], n) - x0) * 256, py = (ty(q[1], n) - y0) * 256;
        if (i) contorno.lineTo(px, py); else contorno.moveTo(px, py);
      });
      contorno.closePath();
    }); });
    // il bordo amaranto largo W metri, tutto dentro il contorno: il tetto finisce dove
    // finiscono le pareti (le tile hanno 256 px a zt)
    var mppTex = 40075016.686 * Math.cos((e.box[1] + e.box[3]) / 2 * Math.PI / 180) / (256 * n);
    var bordoTetto = function (g) {
      g.save(); g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
      g.clip(contorno, "evenodd");
      g.lineWidth = 2 * W / mppTex; g.lineJoin = "round"; g.strokeStyle = S.opt.amaranto;
      g.stroke(contorno);
      g.restore();
    };
    // la via larga come nella 2D (9 px il bordo, 5 l'inchiostro) alla camera d'arrivo
    var pxTex = mppA(c.lat, z) / mppTex;
    var b = e.box;
    var tocca = function (bb) { return bb[0] <= b[2] && bb[2] >= b[0] && bb[1] <= b[3] && bb[3] >= b[1]; };
    var traccia = function (linee) {
      var p = new Path2D();
      linee.forEach(function (l) { l.forEach(function (q, i) {
        var px = (tx(q[0], n) - x0) * 256, py = (ty(q[1], n) - y0) * 256;
        if (i) p.lineTo(px, py); else p.moveTo(px, py);
      }); });
      return p;
    };
    // Sopra le tile, in quest'ordine: le piste ciclabili (S.cicl), il bordo amaranto di
    // nuovo (le piste non lo coprono), la via. Tutto ritagliato sul contorno.
    var dipingi = function (cv) {
      var v = S && S.via, p = S && S.cicl;
      c.via = ""; c.viaUsata = v; c.piste = 0; c.ciclUsate = p;
      // i tratti della via e delle piste che toccano il riquadro dell'area
      var tratti = v ? v.linee.filter(function (l) { return tocca(rettangolo(l)); }) : [];
      var piste = [], corsie = [];
      if (p) p.tratti.forEach(function (t) { if (tocca(t.b)) (t.corsia ? corsie : piste).push(t.l); });
      if (!tratti.length && !piste.length && !corsie.length) return cv;
      var o = document.createElement("canvas"), g = o.getContext("2d");
      o.width = cv.width; o.height = cv.height;
      g.drawImage(cv, 0, 0);
      g.save(); g.clip(contorno, "evenodd");
      g.lineCap = "round"; g.lineJoin = "round";
      if (piste.length || corsie.length) {
        // come la 2D (alone bianco 5 px, pista 2,6 px piena, corsia 2,4 px a trattini di 5),
        // un poco piu' larghe: la carta del tetto si guarda inclinata
        var k = CICL.scala * pxTex, pp = traccia(piste), pc = traccia(corsie);
        g.strokeStyle = CICL.alone; g.lineWidth = 5 * k; g.stroke(pp); g.stroke(pc);
        g.strokeStyle = CICL.colore; g.lineWidth = 2.6 * k; g.stroke(pp);
        g.lineCap = "butt"; g.setLineDash([5 * k, 5 * k]); g.lineWidth = 2.4 * k; g.stroke(pc);
        g.setLineDash([]); g.lineCap = "round";
        c.piste = piste.length + corsie.length;   // nel riquadro: prima del ritaglio sul contorno
      }
      g.restore();
      if (c.piste) bordoTetto(g);
      if (tratti.length) {
        var via = traccia(tratti);
        g.save(); g.clip(contorno, "evenodd");
        g.lineCap = "round"; g.lineJoin = "round";
        g.strokeStyle = "rgba(255,255,255,0.95)"; g.lineWidth = 9 * pxTex; g.stroke(via);
        g.strokeStyle = "#241B1A"; g.lineWidth = 5 * pxTex; g.stroke(via);
        g.restore();
        c.via = v.nome;
      }
      return o;
    };
    // La carta dipinta di prima si libera subito (larga 0): fino a 4096 px di lato, su telefono
    // le tele in attesa del garbage collector sforano la memoria. La texture ne ha gia' la
    // copia, o non la carichera' piu' (c.canvas e' gia' quella nuova). La nuda resta.
    var pubblica = function (cv) {
      var prima = c.canvas;
      c.nuda = cv; c.canvas = dipingi(cv); c.ver++;
      if (prima && prima !== cv && prima !== c.canvas) prima.width = prima.height = 0;
      if (S && S.map) S.map.triggerRepaint();
    };
    c.rifai = function () { if (c.nuda) pubblica(c.nuda); };
    var base = document.createElement("canvas"), gb = base.getContext("2d");
    base.width = larg; base.height = alt;
    gb.fillStyle = "#EDE8E1"; gb.fill(contorno, "evenodd");
    gb.globalAlpha = CARTA_VELO; gb.fillStyle = col; gb.fill(contorno, "evenodd"); gb.globalAlpha = 1;
    bordoTetto(gb);
    pubblica(base);
    var cv = document.createElement("canvas"), g = cv.getContext("2d");
    cv.width = larg; cv.height = alt;
    g.fillStyle = "#EDE8E1"; g.fillRect(0, 0, cv.width, cv.height);   // una tile persa e' fondo, non un buco
    var rotta = false;
    var fine = function () {
      c.finita = true;
      if (rotta) return;     // base irraggiungibile: resta il fondo velato
      // ritaglio sul contorno (con i buchi), il velo del colore del municipio, il bordo
      g.globalCompositeOperation = "destination-in"; g.fill(contorno, "evenodd");
      g.globalCompositeOperation = "source-atop"; g.globalAlpha = CARTA_VELO; g.fillStyle = col;
      g.fillRect(0, 0, cv.width, cv.height);
      bordoTetto(g);
      c.pronta = true;
      pubblica(cv);
    };
    // la carta e' la base vettoriale vista dall'alto, fotografata sul riquadro delle tile (fotografa)
    fotografa({ zt: zt, x0: x0, y0: y0, x1: x1, y1: y1, larg: larg, alt: alt }, function (foto) {
      if (foto) g.drawImage(foto, 0, 0, larg, alt); else rotta = true;
      fine();
    }, function (edifici) { c.edifici = edificiDentro(e, edifici); edificiTetto(); });
    return c;
  }

  // ---------- la base fotografata per il tetto ----------
  // Una seconda mappa MapLibre, nascosta fuori schermo, con la stessa base (pianta piatta
  // degli edifici, nomi compresi), piatta e col nord in alto: inquadra il riquadro delle tile
  // della carta (zt, x0..x1, y0..y1, tile da 256 px) e a disegno finito ("idle") la sua tela
  // diventa la carta del tetto. Una sola istanza per apertura della 3D e una foto alla volta
  // (S.foto.coda): ogni contesto WebGL in piu' puo' costare quello della mappa vera, che il
  // browser chiude per primo quando sono troppi. Lato massimo FOTO_MAX px (la tela della carta
  // resta in proporzione: le coordinate del tetto sono quelle del riquadro, non dei pixel).
  var FOTO_MAX = { desktop: 2048, telefono: 1536 }, FOTO_ATTESA = 9000;
  function stileFoto() {
    var st = JSON.parse(JSON.stringify(BASE3D.stile)), dir = document.baseURI.replace(/[?#].*$/, "").replace(/[^/]*$/, "");
    st.glyphs = dir + BASE3D.glifi;
    st.layers.forEach(function (l) {
      if (l.id === "background") l.paint["background-color"] = FONDO;
      if (l.id === EDIFICI) {
        l.type = "fill"; l.paint = { "fill-color": "#E2DAD1", "fill-outline-color": "#D3C9BE" };
      }
    });
    return st;
  }
  function fotografa(j, cb, edifici) {
    if (!S.foto) S.foto = { coda: [], map: null, el: null, occupato: false };
    S.foto.coda.push({ j: j, cb: cb, edifici: edifici });
    prossimaFoto();
  }
  // Gli edifici del riquadro dalle tile di zoom 14, le stesse degli edifici a terra (sotto il
  // 14 le tile hanno piante semplificate, sotto il 13 nessuna). Se la foto le ha gia' usate
  // bastano le sue; se no la mappa nascosta va a zoom 14 a blocchi di tile, uno alla volta
  // (lato della tela come la foto), e raccoglie da ciascuno. Oltre EDIFICI_BLOCCHI blocchi
  // (le zone piu' grandi, quasi tutte agricole) il tetto resta senza edifici in rilievo.
  var EDIFICI_BLOCCHI = 9;
  function raccogliEdifici(F, j, zFoto, lato, cb) {
    var leggi = function () {
      try { return F.map.querySourceFeatures("openmaptiles", { sourceLayer: "building" }); } catch (e) { return []; }
    };
    if (zFoto >= 14) { cb(leggi()); return; }
    var n = Math.pow(2, j.zt), N = 16384, K = Math.max(1, Math.floor(lato / 512));
    var X0 = Math.floor(j.x0 / n * N), X1 = Math.floor((j.x1 + 1) / n * N - 1e-9);
    var Y0 = Math.floor(j.y0 / n * N), Y1 = Math.floor((j.y1 + 1) / n * N - 1e-9);
    var blocchi = [];
    for (var by = Y0; by <= Y1; by += K) for (var bx = X0; bx <= X1; bx += K) {
      blocchi.push([bx, by, Math.min(X1, bx + K - 1), Math.min(Y1, by + K - 1)]);
    }
    if (blocchi.length > EDIFICI_BLOCCHI) { cb(null); return; }
    // Per i blocchi serve solo lo strato degli edifici: gli altri si spengono (il worker non
    // li prepara e la mappa nascosta disegna solo le piante) e si riaccendono alla fine,
    // prima della foto dopo.
    var spenti = [];
    try {
      F.map.getStyle().layers.forEach(function (l) {
        if (l.id === EDIFICI || (l.layout && l.layout.visibility === "none")) return;
        F.map.setLayoutProperty(l.id, "visibility", "none"); spenti.push(l.id);
      });
    } catch (e) {}
    var fatto0 = cb;
    cb = function (x) {
      try { spenti.forEach(function (id) { F.map.setLayoutProperty(id, "visibility", "visible"); }); } catch (e) {}
      fatto0(x);
    };
    var tutti = [], mio = S, t = null;
    (function prossimo() {
      if (S !== mio) { cb(null); return; }
      var b = blocchi.shift();
      if (!b) { cb(tutti); return; }
      F.el.style.width = (b[2] - b[0] + 1) * 512 + "px"; F.el.style.height = (b[3] - b[1] + 1) * 512 + "px";
      F.map.resize();
      F.map.jumpTo({ center: new maplibregl.MercatorCoordinate((b[0] + b[2] + 1) / 2 / N, (b[1] + b[3] + 1) / 2 / N, 0).toLngLat(), zoom: 14 });
      var fatto = false, fine = function () {
        if (fatto) return;
        fatto = true; clearTimeout(t);
        tutti = tutti.concat(leggi());
        prossimo();
      };
      t = setTimeout(fine, FOTO_ATTESA);
      F.map.once("idle", fine);
      F.map.triggerRepaint();
    })();
  }
  function prossimaFoto() {
    var F = S && S.foto;
    if (!F || F.occupato || !F.coda.length) return;
    var x = F.coda.shift(), j = x.j;
    F.occupato = true;
    var lato = S.opt.mobile ? FOTO_MAX.telefono : FOTO_MAX.desktop;
    var s = Math.min(1, lato / Math.max(j.larg, j.alt));
    var w = Math.max(1, Math.round(j.larg * s)), h = Math.max(1, Math.round(j.alt * s));
    if (!F.el) {
      F.el = document.createElement("div");
      F.el.setAttribute("aria-hidden", "true");
      F.el.style.cssText = "position:fixed;left:-30000px;top:0;pointer-events:none;";
      document.body.appendChild(F.el);
    }
    F.el.style.width = w + "px"; F.el.style.height = h + "px";
    // il centro del riquadro in mercatore; zoom MapLibre (tile da 512) = zt - 1 per tile da 256
    var n = Math.pow(2, j.zt);
    var centro = new maplibregl.MercatorCoordinate((j.x0 + j.x1 + 1) / 2 / n, (j.y0 + j.y1 + 1) / 2 / n, 0).toLngLat();
    var zoom = j.zt - 1 + Math.log(s) / Math.LN2;
    var mio = S, finito = false, t = null;
    // A riposo (coda vuota) la tela della mappa nascosta torna a 1x1: con preserveDrawingBuffer
    // teneva fino a 2048x2048 px (16 MB) fra una foto e l'altra.
    var libera = function () {
      finito = true; clearTimeout(t); F.occupato = false;
      if (!F.coda.length && F.map && F.el) {
        F.el.style.width = F.el.style.height = "1px";
        try { F.map.resize(); } catch (e) {}
      }
      prossimaFoto();
    };
    var chiudi = function (foto) {
      if (finito) return;
      if (S === mio) x.cb(foto, null);
      libera();
    };
    t = setTimeout(function () { chiudi(null); }, FOTO_ATTESA);
    try {
      if (!F.map) {
        F.map = new maplibregl.Map({ container: F.el, style: stileFoto(), center: centro, zoom: zoom, bearing: 0, pitch: 0,
          interactive: false, attributionControl: false, fadeDuration: 0, pixelRatio: 1, preserveDrawingBuffer: true,
          renderWorldCopies: false, minZoom: 0, maxZoom: 22, maxTileCacheSize: 24 });
        F.map.on("error", function () {});   // tile perse: la foto esce lo stesso, col fondo
      } else {
        F.map.resize();
        F.map.jumpTo({ center: centro, zoom: zoom });
      }
      F.map.once("idle", function () {
        if (finito) return;
        clearTimeout(t);
        // la carta copia la tela subito (drawImage), poi la mappa nascosta passa agli edifici
        if (S === mio) x.cb(F.map.getCanvas(), null);
        if (S !== mio || !x.edifici) { libera(); return; }
        raccogliEdifici(F, j, Math.floor(zoom), lato, function (ed) {
          if (finito) return;
          if (S === mio && ed) x.edifici(ed);
          libera();
        });
      });
      F.map.triggerRepaint();
    } catch (e) { chiudi(null); }
  }
  // Gli edifici della foto tutti dentro il contorno dell'area (ogni vertice): quelli a cavallo
  // del bordo sporgerebbero dalle pareti. Una tile li taglia ai suoi bordi e li ripete nel
  // margine: pezzi uguali si contano una volta. Altezze come lo strato a terra (8 m se manca).
  var NUM_CARTA = 0;
  function edificiDentro(e, fs) {
    var pols = poligoni(e.g).map(function (p) { return { p: p, b: bbox({ type: "Polygon", coordinates: p }) }; });
    var tutto = function (anello) {
      return anello.every(function (q) {
        return pols.some(function (o) {
          return q[0] >= o.b[0] && q[0] <= o.b[2] && q[1] >= o.b[1] && q[1] <= o.b[3] && dentro(o.p, q[0], q[1]);
        });
      });
    };
    var b = e.box, visti = {}, out = [];
    fs.forEach(function (f) {
      var g = f.geometry, pr = f.properties || {};
      if (!g || pr.hide_3d) return;
      var h = +pr.render_height || 8, m = +pr.render_min_height || 0;
      if (h <= m) return;
      (g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : []).forEach(function (p) {
        var r = p[0];
        if (!r || r.length < 4) return;
        var bb = rettangolo(r);
        if (bb[2] < b[0] || bb[0] > b[2] || bb[3] < b[1] || bb[1] > b[3] || !tutto(r)) return;
        var k = r.length + ":" + r.slice(0, 3).map(function (q) { return q[0].toFixed(6) + "," + q[1].toFixed(6); }).join(";") + ":" + h;
        if (visti[k]) return;
        visti[k] = 1;
        out.push({ g: p, m: m, h: h });
      });
    });
    return out;
  }
  // I dati dello strato: gli edifici della carta attiva ("f") e della uscente ("g"). Si
  // riscrivono solo quando cambia una delle due carte o arrivano i suoi edifici.
  function edificiTetto() {
    var E = S && S.edTetto;
    if (!E) return;
    var f = S.carta && S.carta.edifici ? S.carta : null, g = S.giu.carta && S.giu.carta.edifici ? S.giu.carta : null;
    var chiave = (f ? f.id : 0) + "|" + (g ? g.id : 0);
    if (chiave === E.chiave) return;
    E.chiave = chiave;
    var feats = [];
    [[f, "f"], [g, "g"]].forEach(function (x) {
      if (x[0]) x[0].edifici.forEach(function (d) {
        feats.push({ type: "Feature", properties: { k: x[1], m: d.m, h: d.h }, geometry: { type: "Polygon", coordinates: d.g } });
      });
    });
    S.map.getSource(EDIFICI_TETTO).setData({ type: "FeatureCollection", features: feats });
  }
  // la quota degli edifici di un ruolo: sul tetto se la tessera e' su, se no parcheggiati
  function quotaEdifici(k, h) {
    var E = S.edTetto, b = h != null && h >= 2 ? h : MOSAICO.parcheggio;
    if (!E || E[k] === b) return;
    E[k] = b;
    S.map.setFeatureState({ source: EDIFICI_TETTO, id: k }, { b: b });
  }
  function chiudiFoto(s) {
    var F = s.foto;
    if (!F) return;
    F.coda = [];
    try { if (F.map) F.map.remove(); } catch (e) {}
    if (F.el && F.el.parentNode) F.el.parentNode.removeChild(F.el);
    s.foto = null;
  }
  // Senza tessera (TESSERA_AREA false) nessuna carta da caricare: un segnaposto con la stessa
  // forma, gia' "finito" (l'area non aspetta tile), senza tela (strCarta non disegna).
  function cartaVuota() {
    return { pronta: false, finita: true, ver: 0, canvas: null, viaUsata: S.via, ciclUsate: S.cicl, rifai: function () {} };
  }
  // via e piste a terra (sorgenti "via" e "cicl", vedi aggiungiLayer)
  function aTerra() {
    if (!S || !S.map) return;
    var sv = S.map.getSource("via"), sc = S.map.getSource("cicl");
    if (sv) sv.setData({ type: "FeatureCollection", features: S.via ? [{ type: "Feature", properties: {},
      geometry: { type: "MultiLineString", coordinates: S.via.linee } }] : [] });
    if (sc) sc.setData({ type: "FeatureCollection", features: S.cicl ? S.cicl.tratti.map(function (t) {
      return { type: "Feature", properties: { corsia: t.corsia }, geometry: { type: "LineString", coordinates: t.l } };
    }) : [] });
  }
  // `tetto()` dice cosa disegnare: { c: carta, h: quota, su: si disegna } (la tessera attiva
  // e quella uscente, vedi passaAllaUscente). La texture si carica anche a tessera spenta:
  // la uscente la ha gia' pronta quando prende il posto della attiva.
  // u_op: l'opacita' della rampa (SFUMA_M), come le pareti. Due texture: quando cambia la
  // tela della stessa carta (dal fondo velato alla carta, una via o le piste) la nuova
  // entra sfumando sulla vecchia in CARTA_MIX ms (u_mix); una carta nuova entra subito.
  function strCarta(id, tetto) {
    var gl, prog, va, vao, buf, tex = [], cur = 0, caricata, cartaCaricata, mixT0 = 0, loc = {};
    var VS = "uniform mat4 u_m; uniform float u_z; uniform vec4 u_box; attribute vec2 a_uv; varying vec2 v_uv;" +
      "void main() { v_uv = a_uv; gl_Position = u_m * vec4(mix(u_box.xy, u_box.zw, a_uv), u_z, 1.0); }";
    var FS = "precision mediump float; uniform sampler2D u_tex; uniform sampler2D u_vecchia; uniform float u_mix; uniform float u_op; varying vec2 v_uv;" +
      "void main() { vec4 c = texture2D(u_tex, v_uv); if (u_mix < 1.0) c = mix(texture2D(u_vecchia, v_uv), c, u_mix);" +
      " if (c.a < 0.01) discard; gl_FragColor = c * u_op; }";
    var sh = function (tipo, src) { var o = gl.createShader(tipo); gl.shaderSource(o, src); gl.compileShader(o); return o; };
    var collega = function () {
      gl.linkProgram(prog);
      if (gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
      if (window.console) console.warn("Vista 3D: shader non collegato", gl.getProgramInfoLog(prog));
      gl.deleteProgram(prog); prog = null;
    };
    return {
      id: id, type: "custom", renderingMode: "3d",
      onAdd: function (map, g) {
        gl = g; prog = gl.createProgram();
        gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
        collega();
        if (!prog) return;
        ["u_m", "u_z", "u_box", "u_tex", "u_vecchia", "u_mix", "u_op"].forEach(function (k) { loc[k] = gl.getUniformLocation(prog, k); });
        loc.a_uv = gl.getAttribLocation(prog, "a_uv");
        // un vertex array tutto suo (WebGL2): disegnando con quello legato da MapLibre i suoi
        // attributi accesi facevano fallire il disegno (su desktop il piano non compariva)
        var ext = !gl.createVertexArray && gl.getExtension("OES_vertex_array_object");
        va = gl.createVertexArray ? { crea: function () { return gl.createVertexArray(); }, lega: function (v) { gl.bindVertexArray(v); }, ora: gl.VERTEX_ARRAY_BINDING }
          : ext ? { crea: function () { return ext.createVertexArrayOES(); }, lega: function (v) { ext.bindVertexArrayOES(v); }, ora: ext.VERTEX_ARRAY_BINDING_OES } : null;
        var prima = va && gl.getParameter(va.ora);
        if (va) { vao = va.crea(); va.lega(vao); }
        buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(loc.a_uv);
        gl.vertexAttribPointer(loc.a_uv, 2, gl.FLOAT, false, 0, 0);
        if (va) va.lega(prima);
        tex = [gl.createTexture(), gl.createTexture()];
      },
      render: function (g, m) {
        var t = S && tetto(), c = t && t.c;
        if (!prog || !c || !c.canvas) return;
        if (caricata !== c.canvas) {
          // la stessa carta con una tela nuova: la texture di prima resta per il mix
          var mixa = cartaCaricata === c && !!caricata && !(S.opt.riduciMovimento);
          if (mixa) { cur = 1 - cur; mixT0 = performance.now(); } else mixT0 = 0;
          caricata = c.canvas; cartaCaricata = c;
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, tex[cur]);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c.canvas);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        }
        if (!t.su) return;
        // Il tetto sta TETTO_STACCO px sopra la cima del blocco (in metri allo zoom corrente):
        // alla stessa quota le due superfici si contendevano la profondita' (meta' carta e
        // meta' amaranto, divise sulla diagonale del rettangolo), e lo spiraglio mostra solo
        // la cima amaranto del blocco, del colore del bordo. Quota in unita' mercatore alla
        // latitudine del centro, come le estrusioni.
        var stacco = mppA(c.lat, S.map.getZoom()) * TETTO_STACCO;
        var z = maplibregl.MercatorCoordinate.fromLngLat(S.map.getCenter(), t.h + stacco).z;
        // Coordinate relative all'angolo del rettangolo, con la traslazione nella matrice in
        // doppia precisione: in mercatore assoluto (float32 nello shader) il tetto tremava di
        // mezzo pixel a ogni movimento rispetto alle pareti.
        var b = c.box, mo = new Float32Array(16);
        for (var i = 0; i < 12; i++) mo[i] = m[i];
        for (var r = 0; r < 4; r++) mo[12 + r] = m[r] * b[0] + m[4 + r] * b[1] + m[8 + r] * z + m[12 + r];
        gl.useProgram(prog);
        gl.uniformMatrix4fv(loc.u_m, false, mo);
        gl.uniform1f(loc.u_z, 0);
        gl.uniform4f(loc.u_box, 0, 0, b[2] - b[0], b[3] - b[1]);
        var k = mixT0 ? Math.min(1, (performance.now() - mixT0) / CARTA_MIX) : 1;
        if (k >= 1) mixT0 = 0; else S.map.triggerRepaint();
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, tex[1 - cur]);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex[cur]);
        gl.uniform1i(loc.u_tex, 0);
        gl.uniform1i(loc.u_vecchia, 1);
        gl.uniform1f(loc.u_mix, k);
        gl.uniform1f(loc.u_op, t.op == null ? 1 : t.op);
        if (!va) return;
        var prima = gl.getParameter(va.ora);
        va.lega(vao);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        va.lega(prima);
      }
    };
  }

  // ---------- velo ----------
  // Il velo senza sorgente GeoJSON: un rettangolo a tutto schermo del colore del velo, tranne
  // dentro il buco (stencil pari/dispari dei contorni esterni, a ventaglio). Come sorgente
  // a ogni buco nuovo MapLibre buttava le sue tessere: nei voli lunghi (zoom che scende e
  // risale) non c'erano ne' tessere ne' madri e restavano i pezzi della vista di prima, un
  // rettangolo scuro che scivolava. Ora il velo copre sempre tutto lo schermo e il buco
  // cambia nello stesso fotogramma.
  function strVelo(id) {
    var gl, prog, va, vao, quad, loc = {}, pronto = null;
    var VS = "uniform mat4 u_m; attribute vec2 a_pos; void main() { gl_Position = u_m * vec4(a_pos, 0.0, 1.0); }";
    var FS = "precision mediump float; uniform vec4 u_col; void main() { gl_FragColor = u_col; }";
    var sh = function (tipo, src) { var o = gl.createShader(tipo); gl.shaderSource(o, src); gl.compileShader(o); return o; };
    var collega = function () {
      gl.linkProgram(prog);
      if (gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
      if (window.console) console.warn("Vista 3D: shader non collegato", gl.getProgramInfoLog(prog));
      gl.deleteProgram(prog); prog = null;
    };
    var I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    var rgb = [1, 3, 5].map(function (i) { return parseInt(VELO.colore.substr(i, 2), 16) / 255; });
    // contorni esterni del buco in coordinate mercatore, relative al primo punto (float32
    // a zoom 16 sbaglierebbe di metri): l'origine entra nella matrice, calcolata in doppia
    var buco = function (g) {
      if (pronto && pronto.g === g) return pronto;
      if (pronto) gl.deleteBuffer(pronto.buf);
      var v = [], parti = [], o = null;
      poligoni(g).forEach(function (pol) {
        var r = pol[0], da = v.length / 2;
        r.forEach(function (q) {
          var mc = maplibregl.MercatorCoordinate.fromLngLat(q);
          if (!o) o = [mc.x, mc.y];
          v.push(mc.x - o[0], mc.y - o[1]);
        });
        parti.push([da, r.length]);
      });
      var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
      pronto = { g: g, buf: buf, parti: parti, o: o || [0, 0] };
      return pronto;
    };
    var attributo = function (buf) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc.a_pos);
      gl.vertexAttribPointer(loc.a_pos, 2, gl.FLOAT, false, 0, 0);
    };
    return {
      id: id, type: "custom", renderingMode: "2d",
      onAdd: function (map, g) {
        gl = g; prog = gl.createProgram();
        gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
        collega();
        if (!prog) return;
        loc.u_m = gl.getUniformLocation(prog, "u_m"); loc.u_col = gl.getUniformLocation(prog, "u_col");
        loc.a_pos = gl.getAttribLocation(prog, "a_pos");
        // un vertex array tutto suo, come la carta del tetto
        var ext = !gl.createVertexArray && gl.getExtension("OES_vertex_array_object");
        va = gl.createVertexArray ? { crea: function () { return gl.createVertexArray(); }, lega: function (v) { gl.bindVertexArray(v); }, ora: gl.VERTEX_ARRAY_BINDING }
          : ext ? { crea: function () { return ext.createVertexArrayOES(); }, lega: function (v) { ext.bindVertexArrayOES(v); }, ora: ext.VERTEX_ARRAY_BINDING_OES } : null;
        if (va) vao = va.crea();
        quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      },
      render: function (g, m) {
        var a = S && S.veloOp[id];
        if (!prog || !a || a <= 0.001 || !va) return;
        var prima = gl.getParameter(va.ora);
        va.lega(vao);
        gl.useProgram(prog);
        gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
        var b = S.veloG[id];
        if (b) {
          // il buco nello stencil: ogni ventaglio inverte, dentro resta dispari
          var h = buco(b), o = h.o, mm = Array.prototype.slice.call(m);
          for (var i = 0; i < 4; i++) mm[12 + i] = m[i] * o[0] + m[4 + i] * o[1] + m[12 + i];
          gl.enable(gl.STENCIL_TEST); gl.stencilMask(0xFF);
          gl.clearStencil(0); gl.clear(gl.STENCIL_BUFFER_BIT);
          gl.colorMask(false, false, false, false);
          gl.stencilFunc(gl.ALWAYS, 0, 0xFF); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT);
          gl.uniformMatrix4fv(loc.u_m, false, mm);
          attributo(h.buf);
          h.parti.forEach(function (pt) { gl.drawArrays(gl.TRIANGLE_FAN, pt[0], pt[1]); });
          gl.colorMask(true, true, true, true);
          gl.stencilFunc(gl.EQUAL, 0, 0xFF); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
        } else gl.disable(gl.STENCIL_TEST);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.uniformMatrix4fv(loc.u_m, false, I);
        gl.uniform4f(loc.u_col, rgb[0] * a, rgb[1] * a, rgb[2] * a, a);
        attributo(quad);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        if (b) {
          // stencil a zero e maschere di ritaglio di MapLibre da rifare: lo strato dopo
          // (mun-focus) e' della stessa sorgente di quello prima e le darebbe per buone
          gl.clear(gl.STENCIL_BUFFER_BIT);
          if (S.map.painter) S.map.painter.currentStencilSource = undefined;
        }
        va.lega(prima);
      }
    };
  }

  // ---------- quota: icone ed etichette sul piano della tessera ----------
  function urlSvg(svg) { return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); }
  // Spostamento a schermo fra il punto a terra e lo stesso punto a `metri` di quota:
  // proiezione esatta della camera (pitch, prospettiva), punto per punto.
  function scostamento(ll, metri) {
    if (!metri) return [0, 0];
    var t = S.map.transform, mc = maplibregl.MercatorCoordinate.fromLngLat(ll);
    var a = t.coordinatePoint(mc, metri), b = t.coordinatePoint(mc, 0);
    return [Math.round(a.x - b.x), Math.round(a.y - b.y)];
  }
  function quotaServizi() { return S.livello === "area" ? (S.focusH || 0) + 3 : 0; }
  // quota() gira a ogni "move": offset e data-quota si riscrivono solo quando cambiano
  // (setOffset ridisegna il marcatore; a quota 0 l'offset resta [0, 0] per tutto il volo).
  function sposta(x, off) {
    if (x.o && x.o[0] === off[0] && x.o[1] === off[1]) return;
    x.o = off;
    x.marker.setOffset(off);
  }
  function quota() {
    if (!S) return;
    var qs = quotaServizi();
    (S.marcatori || []).forEach(function (m) { sposta(m, scostamento(m.ll, qs)); });
    // nella vista municipio ogni nome sta sul tetto della sua tessera (quota per tipo)
    (S.etichette || []).forEach(function (e) {
      var q = e.kRoma ? (S.romaH[e.kRoma] || 0) + 3 : (e.h ? e.h * (S.munK || 0) + 3 : S.quotaEtichette), qr = Math.round(q);
      if (e.qr !== qr) { e.qr = qr; e.el.setAttribute("data-quota", qr); }
      sposta(e, scostamento(e.ll, q));
    });
  }

  // ---------- DOM sovrapposto ----------
  function creaDom(el) {
    var d = document.createElement("div");
    d.className = "v3d-ui" + (S.opt.mobile ? "" : " v3d-con-zoom");
    d.innerHTML =
      '<button type="button" class="v3d-reset" hidden>&#8592;&nbsp; Vista d\'insieme</button>' +
      '<div class="v3d-cartiglio v3d-out" aria-live="polite">' +
        '<div class="v3d-nome"></div><div class="v3d-meta"></div><div class="v3d-cifre cifre-mun" hidden></div>' +
      '</div>' +
      // stesse classi del tooltip dei servizi della 2D (stile e freccia identici)
      '<div class="v3d-popup leaflet-tooltip servizio-tooltip leaflet-tooltip-top" role="status" hidden></div>';
    el.appendChild(d);
    S.ui = {
      reset: d.querySelector(".v3d-reset"), cart: d.querySelector(".v3d-cartiglio"),
      nome: d.querySelector(".v3d-nome"), meta: d.querySelector(".v3d-meta"), popup: d.querySelector(".v3d-popup"),
      cifre: d.querySelector(".v3d-cifre")
    };
    S.ui.reset.addEventListener("click", function () { scegli({ tipo: "roma" }); });
  }

  // Il cartiglio (piccolo: nome e una riga di dati) non si ricrea: cambia il testo dentro
  // gli stessi elementi, con una dissolvenza breve solo se il nome cambia davvero.
  // arabo: nel municipio, su desktop, sotto i dati le sue cifre (opt.cifre, dalla 2D).
  function cartiglio(nome, meta, medio, arabo) {
    var u = S.ui, gen = S.gen;
    var cambia = u.nome.textContent !== nome || u.cart.hidden;
    if (cambia) u.cart.classList.add("v3d-out");
    dopo(cambia && !S.opt.riduciMovimento ? 300 : 0, function () {
      if (S.gen !== gen) return;
      u.cart.hidden = false;
      u.meta.innerHTML = meta;
      var cifre = arabo != null && !S.opt.mobile && S.opt.cifre ? S.opt.cifre(u.cifre, arabo, false) : false;
      if (!cifre) { u.cifre.textContent = ""; u.cifre.hidden = true; }
      u.cart.classList.toggle("v3d-con-cifre", !!cifre);
      if (cambia) { u.nome.textContent = nome; u.nome.classList.toggle("v3d-nome-medio", !!medio); }
      adattaNome();
      // un fotogramma a v3d-out dopo hidden = false, cosi' la dissolvenza in entrata parte
      requestAnimationFrame(function () { if (S && S.gen === gen) u.cart.classList.remove("v3d-out"); });
    });
  }
  // Nell'area il cartiglio sparisce (c'e' la scheda della 2D): dissolvenza, poi via.
  function nascondiCartiglio() {
    var u = S.ui, gen = S.gen;
    u.cart.classList.add("v3d-out");
    dopo(S.opt.riduciMovimento ? 0 : 300, function () { if (S.gen === gen) u.cart.hidden = true; });
  }

  // Nome su due righe al massimo, sempre (a 32 px al massimo): si parte dalla misura del CSS e si
  // scende finche' il testo, bilanciato, sta in due righe.
  function adattaNome() {
    var el = S && S.ui && S.ui.nome;
    if (!el || !el.textContent) return;
    el.style.fontSize = "";
    var cs = getComputedStyle(el), size = parseFloat(cs.fontSize), minimo = 18;
    var righe = function () { var lh = parseFloat(getComputedStyle(el).lineHeight) || size * 0.95; return Math.round(el.scrollHeight / lh); };
    while (righe() > 2 && size > minimo) { size -= 2; el.style.fontSize = size + "px"; }
  }

  // Popup dei servizi: stesso contenuto del tooltip della 2D (nome, "prevista", categoria),
  // appoggiato sopra l'icona.
  function testoServizio(p) {
    var nome = (p.nome === singolare(p.cat) && p.ind) ? p.ind : p.nome;
    return esc(nome) + (p.prevista ? (p.chiusa ? " (chiusa per lavori)" : " (prevista)") : "") + '<span class="st-cat">' + esc(singolare(p.cat)) + "</span>";
  }
  function popup(el, html, elenco) {
    var p = S.ui.popup, r = el.getBoundingClientRect(), b = S.el.getBoundingClientRect();
    p.innerHTML = html; p.hidden = false;
    p.classList.toggle("servizio-elenco", !!elenco);
    var w = S.el.clientWidth, x = r.left + r.width / 2 - b.left;
    // come la 2D (scegliServizio): l'icona scelta resta accesa, le altre si spengono
    S.el.querySelectorAll(".attiva").forEach(function (x) { x.classList.remove("attiva"); });
    el.classList.add("attiva");
    S.el.classList.add("servizi-scelta");
    p.style.left = Math.max(110, Math.min(w - 110, x)) + "px";
    p.style.top = (r.top - b.top + (elenco ? 0 : r.height * 0.15)) + "px";
  }
  function chiudiPopup() {
    if (!S || !S.ui) return;
    if (S.opt.chiudiScheda) S.opt.chiudiScheda();
    S.ui.popup.hidden = true;
    S.el.classList.remove("servizi-scelta");
    S.el.querySelectorAll(".attiva").forEach(function (x) { x.classList.remove("attiva"); });
  }

  // ---------- focus ----------
  // rif (facoltativo): la quota d'arrivo del movimento che parte, per la rampa (sfuma)
  function altezzaFocus(h, rif) {
    var map = S.map;
    h = Math.max(0, h);   // MapLibre rifiuta altezze negative (errore in console)
    S.focusH = h;
    if (rif != null) S.focusRif = rif;
    map.setPaintProperty("focus-wall", "fill-extrusion-height", h);
    // A terra la tessera non si disegna: tetto e pareti starebbero alla quota delle tessere
    // di sfondo e i due colori si contenderebbero i pixel (il glitch fra una zona e l'altra).
    // Con un'area caricata e ancora a terra lo strato resta acceso a opacita' 0 (non si
    // disegna): uno strato a visibility none ferma la sua sorgente, e la forma nuova
    // arrivava solo al primo fotogramma visibile, quando la crescita era gia' partita.
    // Sopra i 2 m l'opacita' sale con la rampa (sfuma): pareti e tetto insieme.
    var vis = h >= 2 ? "visible" : (S.focus ? "spento" : "none");
    var op = vis === "visible" ? sfuma(h, S.focusRif) : 0;
    if (S.focusVis !== vis) {
      S.focusVis = vis;
      map.setLayoutProperty("focus-wall", "visibility", vis === "none" ? "none" : "visible");
    }
    if (S.focusOp !== op) { S.focusOp = op; map.setPaintProperty("focus-wall", "fill-extrusion-opacity", op); }
    edificiTetto();
    quotaEdifici("f", vis === "visible" && S.focus && S.focus.forma ? h : null);
    if (S.marcatori && S.marcatori.length) quota();
  }
  // La tessera del focus scende prima di cambiare forma: mai una geometria nuova con le
  // pareti di quella vecchia.
  function abbassaFocus(fine, durata) {
    var da = S.focusH || 0;
    if (!S.focus || da <= 0) { if (fine) fine(); return; }
    S.focusRif = da;
    tween("focus", durata || 450, function (k) { altezzaFocus(da * (1 - k)); }, fine);
  }
  // A tessera cresciuta e camera arrivata la parete a vista resta quella dell'arrivo a ogni
  // zoom: con l'altezza fissa in metri, avvicinandosi (rotella, dita, tasti)
  // il tetto cresceva sullo schermo fino a superare la camera, che finiva dentro la tessera.
  // Durante il volo d'arrivo l'altezza resta quella calcolata per la camera d'arrivo.
  function seguiZoom() {
    if (S.livello !== "area" || !S.focus || !S.focus.su || S.tween.focus || S.zoomArrivo != null) return;
    var h = altezzaArea(cache.byCode[S.focus.codice], S.map.getZoom());
    altezzaFocus(h, h);
  }
  // se lo zoom non e' quello previsto (un gesto in volo) la tessera si adegua in un attimo
  function adeguaFocus(fine) {
    if (S.livello !== "area" || !S.focus || !S.focus.su || S.tween.focus) { if (fine) fine(); return; }
    var da = S.focusH, a = altezzaArea(cache.byCode[S.focus.codice], S.map.getZoom());
    if (Math.abs(a - da) < 1) { if (fine) fine(); return; }
    S.focusRif = Math.max(a, da);
    tween("focus", 250, function (k) { altezzaFocus(da + (a - da) * k); }, fine);
  }
  // fine della crescita: da qui la tessera segue lo zoom
  function focusSu(fine) {
    S.focus.su = true;
    if (S.zoomArrivo != null) { if (fine) fine(); return; }
    adeguaFocus(fine);
  }
  function svuotaFocus() {
    var vuoto = { type: "FeatureCollection", features: [] };
    S.focus = null; S.carta = null;
    S.map.getSource("focus").setData(vuoto);
    altezzaFocus(0);
  }

  // ---------- tessera uscente ----------
  // Nel cambio d'area la tessera di prima scende mentre la nuova sale, senza passare da
  // terra: la uscente ("focus-giu") tiene gia' nelle sue tessere la forma della attiva, a
  // opacita' 0, e al cambio ne prende quota e carta nello stesso fotogramma. Una sorgente
  // sola obbligava a scendere a 0 prima del setData della forma nuova: scendi, cambia, risali.
  var GIU_DURATA = 600;
  function altezzaGiu(h) {
    S.giu.h = h;
    S.map.setPaintProperty("focus-giu-wall", "fill-extrusion-height", h);
    var o = sfuma(h, S.giu.rif);
    if (S.giu.o !== o) { S.giu.o = o; S.map.setPaintProperty("focus-giu-wall", "fill-extrusion-opacity", o); }
    quotaEdifici("g", h);
    S.map.triggerRepaint();
  }
  // la forma della attiva anche nella uscente, appena questa e' libera (a terra)
  function preparaGiu() {
    if (S.tween.giu || !S.focus || S.giu.codice === S.focus.codice) return;
    S.giu.codice = S.focus.codice; S.giu.carta = S.carta;
    edificiTetto();
    S.map.getSource("focus-giu").setData({ type: "FeatureCollection", features: [{ type: "Feature",
      properties: { codice: S.focus.codice }, geometry: cache.byCode[S.focus.codice].g }] });
  }
  // la uscente puo' prendere il posto della attiva: e' a terra e nelle sue tessere c'e' solo
  // la forma della attiva (con un cambio in volo non c'e' ancora: si scende come prima)
  function giuPronta() {
    if (S.tween.giu || !S.focus || S.focusH < 2 || S.giu.codice !== S.focus.codice) return false;
    var fs = S.map.querySourceFeatures("focus-giu");
    return fs.length > 0 && fs.every(function (f) { return f.properties.codice === S.focus.codice; });
  }
  function passaAllaUscente() {
    var da = S.focusH;
    S.giu.rif = da;
    altezzaGiu(da);
    altezzaFocus(0);
    tween("giu", GIU_DURATA, function (k) { altezzaGiu(da * (1 - k)); }, function () { altezzaGiu(0); preparaGiu(); });
  }

  // ---------- municipio alzato ----------
  // k (metri per unita' di hTipo) su ogni area caricata. Come altezzaFocus: sotto i 2 m
  // (misurati sulla piu' bassa, la zona funzionale) gli strati sono nascosti, mai
  // disegnati a terra sopra le tessere piatte; sopra, l'opacita' sale con la rampa.
  function altezzaMun(k) {
    var map = S.map;
    S.munK = k;
    S.munCodici.forEach(function (c) {
      // l'area scelta dal municipio passa alla tessera del focus, che parte dalla sua quota
      var kc = c === S.munFuori ? 0 : k;
      map.setFeatureState({ source: "mun", id: c }, { k: kc });
      map.setFeatureState({ source: "mun-bordo", id: c }, { k: kc });
    });
    var vis = k * H_TIPO_MIN >= 2 ? "visible" : "none";
    if (S.munVis !== vis) {
      S.munVis = vis;
      ["mun-ext", "mun-bordo"].forEach(function (id) { map.setLayoutProperty(id, "visibility", vis); });
    }
    // la rampa sulla piu' bassa (sfuma), verso la quota d'arrivo
    var op = sfuma(k * H_TIPO_MIN, Math.max(S.munKt, k) * H_TIPO_MIN);
    if (S.munOp !== op) {
      S.munOp = op;
      ["mun-ext", "mun-bordo"].forEach(function (id) { map.setPaintProperty(id, "fill-extrusion-opacity", op); });
    }
    if (S.etichette && S.etichette.length) quota();
  }
  function fermaMun() { if (S.tween.mun) { cancelAnimationFrame(S.tween.mun); S.tween.mun = null; } }
  // Il municipio scende prima di cambiare forma (o tipi): mai una sorgente nuova sopra 0.
  function abbassaMun(fine) {
    var da = S.munK || 0;
    if (da <= 0) { fermaMun(); if (fine) fine(); return; }
    tween("mun", 450, function (t) { altezzaMun(da * (1 - t)); }, fine);
  }
  // Solo a k 0 (strati nascosti): le aree del municipio m coi tipi accesi, e i loro bordi
  // larghi W metri (rifatti solo se cambia la larghezza).
  function caricaMun(m, W) {
    var col = colore(m), lin = scurisci(col, 0.62), ext = [], brd = [];
    altezzaMun(0);
    S.munCodici = []; S.munFuori = null;
    (cache.perMun[m] || []).forEach(function (k) {
      if (!tipoAttivo(k)) return;
      var e = cache.byCode[k], h = H_TIPO[e.p.tipo] || H_TIPO.QUARTIERE;
      if (!e.bordoMun || e.bordoMun.W !== W) e.bordoMun = { W: W, g: bordo(e.g, W) };
      S.munCodici.push(k);
      ext.push({ type: "Feature", properties: { codice: k, m: m, tipo: e.p.tipo, hTipo: h, col: col }, geometry: e.g });
      brd.push({ type: "Feature", properties: { codice: k, hTipo: h, col: lin }, geometry: e.bordoMun.g });
    });
    S.munM = m; S.munChiave = chiaveTipi(S.tipi);
    S.map.getSource("mun").setData({ type: "FeatureCollection", features: ext });
    S.map.getSource("mun-bordo").setData({ type: "FeatureCollection", features: brd });
    altezzaMun(0);
  }
  // Sale (o si adegua) fino a kt, col rimbalzo della tessera d'area.
  function alzaMun(kt, fine) {
    var da = S.munK || 0;
    tween("mun", da > 0 ? 600 : 1300, function (t) { altezzaMun(da + (kt - da) * t); }, fine, da > 0 ? ease : easeBack);
  }
  // Il municipio m alzato coi tipi accesi: se e' gia' quello caricato resta su e si
  // adegua, altrimenti scende, cambia e risale dopo `attesa` ms (la camera quasi arrivata).
  // Le etichette escono a crescita finita, ciascuna sulla sua tessera.
  // Ogni chiamata annulla quelle prima (munGen): un filtro cambiato in volo rifa' solo questo.
  // Si sale solo a sorgenti caricate (setData e' asincrono): a riposo l'attesa e' 0, e con
  // le tessere di prima ancora in memoria un tipo appena spento si sarebbe alzato per un
  // fotogramma.
  function municipioSu(m, attesa) {
    var mg = ++S.munGen, gen = S.gen, t0 = performance.now(), ist = S;
    var mio = function () { return S === ist && S.gen === gen && S.munGen === mg; };
    var sale = function () {
      if (!mio()) return;
      if (!(S.map.isSourceLoaded("mun") && S.map.isSourceLoaded("mun-bordo"))) { requestAnimationFrame(sale); return; }
      S.munFuori = null;
      alzaMun(S.munKt, function () {
        if (!mio()) return;
        mostraEtichette((cache.perMun[m] || []).filter(tipoAttivo), 0);
        segnaPronta("mun");
      });
    };
    if (S.munM === m && S.munChiave === chiaveTipi(S.tipi) && S.munK > 0) { sale(); return; }
    abbassaMun(function () {
      if (!mio()) return;
      caricaMun(m, S.munW);
      dopo(Math.max(0, attesa - (performance.now() - t0)), sale);
    });
  }

  // ---------- Roma in rilievo (l'ingresso di prima) ----------
  // Quota d'arrivo di un'area a livello Roma: per tipo, 0 se il tipo e' spento.
  function hRoma(k) { return tipoAttivo(k) ? (H_TIPO[cache.byCode[k].p.tipo] || H_TIPO.QUARTIERE) : 0; }
  function scriviRoma(alt) {
    var max = 0;
    Object.keys(alt).forEach(function (k) {
      var h = alt[k];
      if (S.romaH[k] !== h) { S.romaH[k] = h; S.map.setFeatureState({ source: "roma", id: k }, { h: h }); }
    });
    Object.keys(S.romaH).forEach(function (k) { if (S.romaH[k] > max) max = S.romaH[k]; });
    // sotto i 2 m non si disegna (mai tetti a terra sopra le aree piatte della 2D); sopra,
    // l'opacita' sale con la rampa (sfuma) fino a 1: opache, MapLibre le disegna in una passata
    // sola (sotto 1 servono profondita' e colore a parte; a 0.9 la base traspariva appena)
    var su = max >= 2, op = su ? sfuma(max, H_TIPO.RIONE) : 0;
    S.romaSu = su;
    if (S.romaOp !== op) { S.romaOp = op; S.map.setPaintProperty("roma-ext", "fill-extrusion-opacity", op); }
    if (S.livello === "roma" && S.etichette.length) quota();
  }
  // Dalla quota visibile ora (anche a meta' di un passaggio) a `arrivo` ({codice: metri},
  // assenti a 0). L'area in S.romaFermo resta dov'e': la tessera del focus la prende in consegna.
  // Le tessere tutte fuori dal riquadro del passaggio (riquadroPassaggio) partono gia' all'arrivo:
  // scriviRoma le scrive al primo fotogramma e poi, ferme, non piu'.
  function romaVerso(arrivo, durata, fine, curva) {
    var da = {}, uguale = true, r = riquadroPassaggio();
    Object.keys(cache.byCode).forEach(function (k) {
      da[k] = S.romaH[k] || 0;
      if (da[k] === (arrivo[k] || 0)) return;
      uguale = false;
      if (fuoriDa(k, r)) da[k] = arrivo[k] || 0;
    });
    if (uguale) { if (S.tween.roma) { cancelAnimationFrame(S.tween.roma); S.tween.roma = null; } if (fine) fine(); return; }
    var giri = 0;
    tween("roma", durata, function (t) {
      var alt = {};
      if (giri++ % RIQUADRO_OGNI === 0) r = riquadroPassaggio();
      Object.keys(da).forEach(function (k) {
        if (k === S.romaFermo) return;
        if (da[k] !== (arrivo[k] || 0) && fuoriDa(k, r)) da[k] = arrivo[k] || 0;   // uscita dal riquadro: ferma all'arrivo
        alt[k] = da[k] + ((arrivo[k] || 0) - da[k]) * t;
      });
      scriviRoma(alt);
    }, fine, curva);
  }
  function romaSu(durata, fine) {
    var alt = {};
    Object.keys(cache.byCode).forEach(function (k) { alt[k] = hRoma(k); });
    romaVerso(alt, durata, fine);
  }
  function romaGiu(durata) { romaVerso({}, durata == null ? 600 : durata); }

  // ---------- servizi ----------
  function dimensioneIcona(z) {
    var t = Math.max(0, Math.min(1, (z - 13) / 5)); // come la 2D: 13 -> 28 px, 18 -> 36 px
    return Math.round(SERVIZI_ICON_MIN + (SERVIZI_ICON_MAX - SERVIZI_ICON_MIN) * t);
  }
  // Id interni delle SVG univoci per istanza (come svgConIdUnici della 2D).
  var seqIcona = 0;
  function svgUnica(svg) {
    var suf = "-v" + (seqIcona++);
    return svg.replace(/id="([^"]+)"/g, function (m, id) { return 'id="' + id + suf + '"'; })
      .replace(/url\(#([^)]+)\)/g, function (m, id) { return "url(#" + id + suf + ")"; })
      .replace(/aria-labelledby="([^"]+)"/g, function (m, id) { return 'aria-labelledby="' + id + suf + '"'; });
  }
  function togliMarcatori() {
    chiudiVentaglio();
    (S.marcatori || []).forEach(function (m) { m.marker.remove(); });
    S.marcatori = [];
  }
  // Pixel su cui si fanno i gruppi. Telefono: quelli dello schermo, durante il volo della
  // camera d'arrivo (zoom, inclinazione, rotazione), a fermo della camera corrente; sulla
  // vista inclinata le distanze in verticale si accorciano. Desktop (approvato cosi'): le
  // coordinate del mondo allo zoom.
  function proiettore() {
    if (!S.opt.mobile) {
      var z = S.zoomArrivo != null ? S.zoomArrivo : S.map.getZoom(), mondo = 512 * Math.pow(2, z);
      return {
        su: function (ll) { var mc = maplibregl.MercatorCoordinate.fromLngLat([ll.lng, ll.lat]); return { x: mc.x * mondo, y: mc.y * mondo }; },
        giu: function (x, y) { var l = new maplibregl.MercatorCoordinate(x / mondo, y / mondo).toLngLat(); return [l.lng, l.lat]; }
      };
    }
    var tr = S.map.transform, a = S.camArrivo;
    if (S.zoomArrivo != null && a && a.center) {
      tr = tr.clone();
      tr.center = maplibregl.LngLat.convert(a.center); tr.zoom = a.zoom; tr.bearing = a.bearing; tr.pitch = a.pitch;
    }
    // sul tetto della tessera, dove i marcatori stanno davvero (quota() li alza): a terra la
    // prospettiva accorciava le distanze in verticale e due grappoli finivano per toccarsi
    var h = S.livello === "area" && S.focus ? altezzaArea(cache.byCode[S.focus.codice], tr.zoom) + 3 : 0;
    function alto(l) { var mc = maplibregl.MercatorCoordinate.fromLngLat(l), a = tr.coordinatePoint(mc, h), b = tr.coordinatePoint(mc, 0); return [a.x - b.x, a.y - b.y]; }
    return {
      su: function (ll) { return tr.coordinatePoint(maplibregl.MercatorCoordinate.fromLngLat([ll.lng, ll.lat]), h); },
      giu: function (x, y) {
        var l = tr.pointLocation(new maplibregl.Point(x, y));
        for (var i = 0; i < 2; i++) { var d = alto(l); l = tr.pointLocation(new maplibregl.Point(x - d[0], y - d[1])); }
        return [l.lng, l.lat];
      }
    };
  }
  // Gruppi sulla distanza vera, niente griglia: con le celle fisse due
  // punti a 5 px in celle vicine restavano icone sovrapposte, due a 45 px nella stessa cella
  // facevano un grappolo, e ogni quarto di zoom rimescolava tutto. Ora un grappolo nasce solo
  // da 3 punti in su le cui icone si coprirebbero oltre un quarto; i punti soli e le coppie
  // restano icone. Poi la spinta stacca i segni che si toccano ancora: chi si sposta di oltre
  // 3 px porta con se' il luogo vero (`vero`), dove resta un puntino.
  function raggruppa(punti, dim) {
    var pr = proiettore(), D = Math.max(dim, 30), soglia = dim * 0.75;
    var pt = punti.map(function (p) { var x = pr.su(p.latlng); return { p: p, x: x.x, y: x.y, preso: false }; });
    var segni = [];
    function icona(e) { segni.push({ punti: [e.p], x0: e.x, y0: e.y, x: e.x, y: e.y - dim / 2, lato: dim, icona: true }); }
    pt.forEach(function (a) {
      if (a.preso) return;
      a.preso = true;
      var g = [a];
      pt.forEach(function (b) { if (!b.preso && Math.abs(b.x - a.x) < soglia && Math.abs(b.y - a.y) < soglia) { b.preso = true; g.push(b); } });
      if (g.length < 3) { g.forEach(icona); return; }
      var x = 0, y = 0;
      g.forEach(function (e) { x += e.x; y += e.y; });
      x /= g.length; y /= g.length;
      segni.push({ punti: g.map(function (e) { return e.p; }), x0: x, y0: y, x: x, y: y, lato: D });
    });
    // dove la spinta non basta (tanti grappoli in poco spazio) un grappolo che ne tocca
    // ancora un altro, o un'icona, se li prende, e si spinge di nuovo
    for (var giro = 0; giro < 12; giro++) {
      spingi(segni);
      var c = toccaGrappolo(segni);
      if (!c) break;
      var a = segni[c[0]], b = segni[c[1]], na = a.punti.length, nb = b.punti.length, n = na + nb;
      segni.splice(c[1], 1);
      segni[c[0]] = { punti: a.punti.concat(b.punti), lato: D,
        x0: (a.x0 * na + b.x0 * nb) / n, y0: (a.y0 * na + b.y0 * nb) / n, x: (a.x * na + b.x * nb) / n, y: (a.y * na + b.y * nb) / n };
    }
    var grappoli = [], icone = [];
    segni.forEach(function (e) {
      // l'icona sta sopra il suo punto (ancora in basso): il centro e' mezza icona piu' su
      var y = e.icona ? e.y + dim / 2 : e.y, mosso = Math.abs(e.x - e.x0) + Math.abs(y - e.y0) > 3;
      if (!e.icona) grappoli.push({ punti: e.punti, pos: pr.giu(e.x, y) });
      else icone.push({ punto: e.punti[0], pos: mosso ? pr.giu(e.x, y) : null, vero: mosso ? [e.punti[0].latlng.lng, e.punti[0].latlng.lat] : null });
    });
    return { grappoli: grappoli, icone: icone };
  }
  function toccaGrappolo(segni) {
    for (var i = 0; i < segni.length; i++) for (var j = i + 1; j < segni.length; j++) {
      var a = segni[i], b = segni[j], min = (a.lato + b.lato) / 2 + 1;
      if ((!a.icona || !b.icona) && Math.abs(a.x - b.x) < min && Math.abs(a.y - b.y) < min) return [i, j];
    }
    return null;
  }
  // Separa i segni (centro e lato in pixel) che si toccano, di quel che basta, in coppia.
  // Le coppie si cercano in ordine di x (rifatto a ogni giro): per ogni segno solo quelli che
  // seguono entro la distanza massima, non tutte le coppie. Coi 60-100 segni dei 15 minuti il
  // confronto di tutte le coppie a ogni giro faceva long task di 70-150 ms a fine zoom (CPU 4x).
  // Un giro senza spinte ha l'ordine esatto: la fine resta quella di prima.
  function spingi(segni) {
    var n = segni.length, lim = 8, ord = [];
    for (var k = 0; k < n; k++) { ord.push(k); if (segni[k].lato + 4 > lim) lim = segni[k].lato + 4; }
    var perX = function (p, q) { return segni[p].x - segni[q].x; };
    for (var giro = 0; giro < 400; giro++) {
      var mosso = false;
      ord.sort(perX);
      for (var u = 0; u < n; u++) for (var w = u + 1; w < n; w++) {
        var i = ord[u], j = ord[w], a = segni[i], b = segni[j], dx = b.x - a.x;
        if (dx >= lim) break;
        var min = (a.lato + b.lato) / 2 + 4, dy = b.y - a.y;
        if (Math.abs(dx) >= min || Math.abs(dy) >= min) continue;
        var d = Math.sqrt(dx * dx + dy * dy);
        if (d < 0.01) { var ang = (i + j) * 2.4; dx = Math.cos(ang); dy = Math.sin(ang); d = 1; }
        var passo = (min - d) / 2 + 0.5;
        a.x -= dx / d * passo; a.y -= dy / d * passo; b.x += dx / d * passo; b.y += dy / d * passo;
        mosso = true;
      }
      if (!mosso) return;
    }
  }
  // Il grappolo si apre sul posto: le sue icone in cerchio, a giri se sono tante,
  // un filo verso il centro, il resto in trasparenza. Su telefono bersagli da 44 px. Si
  // richiude col secondo tocco, un tocco sulla mappa, uno zoom, una rotazione.
  function chiudiVentaglio() {
    var v = S && S.ventaglio;
    if (!v) return;
    S.ventaglio = null;
    v.marcatori.forEach(function (m) { m.remove(); });
    S.el.classList.remove("v3d-ventaglio-su");
    ["click", "zoomstart", "rotatestart", "pitchstart"].forEach(function (t) { S.map.off(t, chiudiVentaglio); });
  }
  function apriVentaglio(g, ll, elG, dim) {
    var stesso = S.ventaglio && S.ventaglio.el === elG;
    chiudiVentaglio();
    if (stesso) return;
    var icone = S.opt.icone || {}, passo = Math.max(dim + 8, S.opt.mobile ? 46 : 0), pos = [], r = 0, k = 0;
    // il giro ha il raggio in cui la corda fra due vicine e' il passo; i giri dopo, un passo piu' in la'
    while (k < g.length) {
      r += r ? passo : Math.max(dim + 12, passo / (2 * Math.sin(Math.PI / Math.max(3, Math.min(g.length, 8)))));
      var nel = Math.min(g.length - k, Math.max(1, Math.floor(Math.PI / Math.asin(Math.min(1, passo / (2 * r))))));
      for (var i = 0; i < nel; i++, k++) { var ang = -Math.PI / 2 + 2 * Math.PI * i / nel; pos.push([r * Math.cos(ang), r * Math.sin(ang)]); }
    }
    var base = scostamento(ll, quotaServizi()), lato = Math.ceil(2 * r + dim + 12), c = lato / 2, marcatori = [];
    var fili = document.createElement("div");
    fili.className = "v3d-fili";
    fili.innerHTML = '<svg width="' + lato + '" height="' + lato + '" aria-hidden="true"><circle cx="' + c + '" cy="' + c + '" r="' + (c - 1) + '"/>' +
      pos.map(function (q) { return '<line x1="' + c + '" y1="' + c + '" x2="' + (c + q[0]) + '" y2="' + (c + q[1]) + '"/>'; }).join("") + "</svg>";
    marcatori.push(new maplibregl.Marker({ element: fili, anchor: "center", offset: base }).setLngLat(ll).addTo(S.map));
    g.forEach(function (s, i) {
      var box = document.createElement("div"), el = document.createElement("div");
      box.className = "v3d-servizio v3d-ventaglio";
      box.appendChild(el);
      el.className = "servizio-marker" + (S.opt.riduciMovimento ? "" : " servizio-balzo") + (s.props.prevista ? " servizio-prevista" : "");
      el.setAttribute("style", "width:" + dim + "px;height:" + dim + "px;" + (S.opt.riduciMovimento ? "" : "animation-delay:" + Math.min(i * 25, 300) + "ms;"));
      el.setAttribute("data-categoria", s.props.categoria);
      el.innerHTML = svgUnica(icone[s.props.categoria]);
      el.addEventListener("click", function (ev) { ev.stopPropagation(); apriServizio(s, el); });
      marcatori.push(new maplibregl.Marker({ element: box, anchor: "center", offset: [base[0] + pos[i][0], base[1] + pos[i][1]] }).setLngLat(ll).addTo(S.map));
    });
    S.el.classList.add("v3d-ventaglio-su");
    S.ventaglio = { el: elG, marcatori: marcatori };
    ["click", "zoomstart", "rotatestart", "pitchstart"].forEach(function (t) { S.map.on(t, chiudiVentaglio); });
    // se esce dallo schermo, la mappa scorre quel che basta (lo scorrimento non lo chiude)
    var b = S.el.getBoundingClientRect(), e = elG.getBoundingClientRect(), mx = e.left + e.width / 2 - b.left, my = e.top + e.height / 2 - b.top, m = lato / 2 + 8;
    var sx = Math.min(0, mx - m) + Math.max(0, mx + m - b.width), sy = Math.min(0, my - m - 60) + Math.max(0, my + m - b.height);
    if (sx || sy) S.map.panBy([sx, sy], { duration: S.opt.riduciMovimento ? 0 : 300 });
  }
  function apriServizio(s, el) {
    if (S.opt.schedaServizio) { chiudiPopup(); S.opt.schedaServizio(s.props, s.latlng, el); return; }
    popup(el, testoServizio({ nome: s.props.nome, ind: s.props.indirizzo, prevista: s.props.prevista,
      chiusa: !!(s.props.info && s.props.info.l), cat: s.props.categoria }), false);
  }
  // La chiave di un segno: i suoi punti (icona o grappolo). Fra due disegni senza balzo
  // (zoom, caselle) i segni con la stessa chiave restano: si aggiornano solo misura e posto
  // (la spinta li sposta di qualche pixel a ogni zoom), il DOM nuovo e' per i segni nuovi.
  // Prima ogni quarto di zoom rifaceva 60-100 marcatori.
  function chiavePunto(s) {
    return s.__k || (s.__k = s.props.categoria + "@" + s.latlng.lat.toFixed(6) + "," + s.latlng.lng.toFixed(6) + "#" + (s.props.nome || ""));
  }
  function chiaveSegno(tipo, g) {
    return tipo + "|" + g.map(chiavePunto).sort().join(";");
  }
  function postoSegno(m, ll) {
    if (m.ll[0] === ll[0] && m.ll[1] === ll[1]) return;
    m.ll = ll;
    m.marker.setLngLat(ll);
  }
  function misuraSegno(m, dim) {
    if (m.dim === dim) return;
    m.dim = dim;
    var d = m.grappolo ? Math.max(dim, 30) : dim;
    m.el.style.width = d + "px"; m.el.style.height = d + "px";
  }
  // Allo zoom d'arrivo durante il volo; si rifanno solo quando cambia lo zoom.
  function disegnaServizi(conBalzo) {
    // senza balzo i segni che restano uguali si riusano (chiaveSegno)
    var vecchi = {};
    if (conBalzo || S.modoServizi === "municipio") togliMarcatori();
    else {
      chiudiVentaglio();
      (S.marcatori || []).forEach(function (m) { if (m.k) (vecchi[m.k] || (vecchi[m.k] = [])).push(m); else m.marker.remove(); });
      S.marcatori = [];
    }
    var via = function () { Object.keys(vecchi).forEach(function (k) { vecchi[k].forEach(function (m) { m.marker.remove(); }); }); };
    if (S.modoServizi === "municipio") { contaNelleEtichette(); return 0; }
    var icone = S.opt.icone || {};
    var punti = (S.puntiFocus || []).filter(function (s) { return S.opt.attive[s.props.categoria] && icone[s.props.categoria]; });
    if (!punti.length) { via(); return 0; }
    var z = S.zoomArrivo != null ? S.zoomArrivo : S.map.getZoom(), dim = dimensioneIcona(z);
    var gruppi = raggruppa(punti, dim);
    var voci = gruppi.icone.map(function (i) { return { g: [i.punto], pos: i.pos, vero: i.vero }; })
      .concat(gruppi.grappoli.map(function (c) { return { g: c.punti, pos: c.pos }; }));
    var animo = conBalzo && !S.opt.riduciMovimento;
    var riusa = function (k) { var l = vecchi[k], m = l && l.pop(); if (l && !l.length) delete vecchi[k]; return m; };
    voci.forEach(function (v, idx) {
      // il segno, se c'era gia' uguale, e il puntino sul luogo vero
      var g0 = v.g, ll0 = v.pos || (g0.length === 1 ? [g0[0].latlng.lng, g0[0].latlng.lat] : (function () {
        var la = 0, ln = 0; g0.forEach(function (p) { la += p.latlng.lat; ln += p.latlng.lng; }); return [ln / g0.length, la / g0.length];
      })());
      var kS = chiaveSegno(g0.length === 1 ? "i" : "g", g0), gia = riusa(kS);
      if (gia) {
        misuraSegno(gia, dim);
        postoSegno(gia, ll0);
        S.marcatori.push(gia);
        if (v.vero) {
          var kV = "v|" + kS, giaV = riusa(kV);
          if (giaV) { postoSegno(giaV, v.vero); S.marcatori.push(giaV); }
          else {
            var p0 = document.createElement("div");
            p0.className = "v3d-vero";
            S.marcatori.push({ k: kV, marker: new maplibregl.Marker({ element: p0, anchor: "center" }).setLngLat(v.vero).addTo(S.map), el: p0, ll: v.vero });
          }
        }
        return;
      }
      // involucro per il Marker (MapLibre lo posiziona con transform), dentro l'elemento
      // della 2D, il cui balzo anima a sua volta transform
      var g = v.g, box = document.createElement("div"), el = document.createElement("div"), ll, ancora, d;
      box.className = "v3d-servizio";
      box.appendChild(el);
      // stessa cascata della 2D (ritardoBalzo nel template): 30 ms l'uno, al massimo 450
      var ritardo = animo ? "animation-delay:" + Math.min(idx * 30, 450) + "ms;" : "";
      if (g.length === 1) {
        var s = g[0];
        ll = v.pos || [s.latlng.lng, s.latlng.lat]; ancora = "bottom";
        el.className = "servizio-marker" + (animo ? " servizio-balzo" : "") + (s.props.prevista ? " servizio-prevista" : "");
        el.setAttribute("style", "width:" + dim + "px;height:" + dim + "px;" + ritardo);
        el.setAttribute("data-categoria", s.props.categoria);
        el.innerHTML = svgUnica(icone[s.props.categoria]);
        el.addEventListener("click", function (ev) { ev.stopPropagation(); apriServizio(s, el); });
      } else {
        var lat = 0, lng = 0;
        g.forEach(function (p) { lat += p.latlng.lat; lng += p.latlng.lng; });
        ll = v.pos || [lng / g.length, lat / g.length]; ancora = "center"; d = Math.max(dim, 30);
        el.className = "servizio-cluster" + (animo ? " servizio-balzo" : "");
        el.setAttribute("style", "width:" + d + "px;height:" + d + "px;" + ritardo);
        // la cartella della 2D (htmlGrappolo), col pallino del numero; senza, il numero solo
        if (S.opt.grappolo) el.innerHTML = S.opt.grappolo(g); else el.textContent = g.length;
        // la misura di adesso (misuraSegno la aggiorna quando il segno resta)
        el.addEventListener("click", function (ev) { ev.stopPropagation(); apriVentaglio(g, rec.ll, el, rec.dim); });
      }
      var marker = new maplibregl.Marker({ element: box, anchor: ancora }).setLngLat(ll).addTo(S.map);
      var rec = { k: kS, marker: marker, el: el, ll: ll, dim: dim, grappolo: g.length > 1 };
      S.marcatori.push(rec);
      // l'icona spostata dalla spinta: un puntino resta sul luogo vero
      if (v.vero) {
        var pun = document.createElement("div");
        pun.className = "v3d-vero";
        S.marcatori.push({ k: "v|" + kS, marker: new maplibregl.Marker({ element: pun, anchor: "center" }).setLngLat(v.vero).addTo(S.map), el: pun, ll: v.vero });
      }
    });
    via();
    S.zoomDisegno = Math.round(z * 4) / 4;
    quota();
    return punti.length;
  }
  function togliServizi() {
    S.puntiFocus = null;
    togliMarcatori();
  }
  function conServizi(filtro, fn) {
    var gen = S.gen, mio = S;
    // la promessa unica dei dati della 2D (anche se l'ha avviata la precarica in idle)
    Promise.resolve(S.opt.servizi ? S.opt.servizi() : null).then(function (dati) {
      if (S !== mio || S.gen !== gen) return;
      if (!dati) { segnaPronta("servizi"); return; }
      fn(dati.filter(filtro));
    }).catch(function () { if (S === mio) segnaPronta("servizi"); });
  }
  function mostraServizi(punti, modo) {
    S.modoServizi = modo;
    S.puntiFocus = punti;
    disegnaServizi(true);
    // pronta a balzo finito (0,3 s piu' lo sfalsamento massimo di 180 ms, come la 2D)
    dopo(modo === "municipio" ? 0 : 500, function () { segnaPronta("servizi"); disponiEtichette(); });
  }
  // Ridisegno quando cambia lo zoom (come la 2D): misura e gruppi seguono la scala.
  function zoomCambiato() {
    if (!S.marcatori || !S.marcatori.length || S.zoomArrivo != null) return;
    if (Math.round(S.map.getZoom() * 4) / 4 !== S.zoomDisegno) disegnaServizi(false);
  }
  // A gesto finito, ZOOM_ATTESA ms dopo l'ultimo zoomend: un pinch o la rotella ne mandano
  // tanti, e ognuno rifaceva i gruppi. Niente se la mappa si muove ancora o vola all'arrivo.
  var ZOOM_ATTESA = 180;
  function zoomFinito() {
    var mio = S;
    clearTimeout(S.tZoom);
    S.tZoom = setTimeout(function () {
      if (S !== mio || S.map.isMoving() || S.zoomArrivo != null) return;
      zoomCambiato();
    }, ZOOM_ATTESA);
  }

  // ---------- etichette delle aree (vista municipio) ----------
  // Stessa pillola delle etichette della 2D (.area-label), sulla tessera; se due si
  // toccano resta la piu' grande.
  // Le etichette escono e entrano con una dissolvenza (v3d-esce, v3d-entra in vista-3d.css):
  // prima sparivano di colpo al tocco e quelle nuove spuntavano dopo 1,5 s. `tieni`
  // (facoltativo, { codice: 1 }): le etichette d'area che restano, riprese cosi' come sono
  // dalla mostraEtichette che segue (i nomi uguali fra due selezioni non si muovono).
  var ETICHETTE_SFUMA = 200;
  function esceEtichetta(e) {
    if (S.opt.riduciMovimento) { e.marker.remove(); return; }
    e.el.classList.add("v3d-esce");
    setTimeout(function () { e.marker.remove(); }, ETICHETTE_SFUMA);
  }
  function togliEtichette(tieni) {
    var resta = [];
    (S.etichette || []).forEach(function (e) { if (tieni && tieni[e.k] && e.liv) resta.push(e); else esceEtichetta(e); });
    S.etichette = resta;
  }
  function mostraEtichette(codici, quotaM) {
    // le etichette gia' a schermo per le stesse aree e allo stesso livello restano
    var prima = {}, entrano = [];
    (S.etichette || []).forEach(function (e) { prima[e.k] = e; });
    S.quotaEtichette = quotaM || 0;
    S.etichette = codici.map(function (k) {
      var gia = prima[k];
      if (gia && gia.liv === S.livello) { delete prima[k]; return gia; }
      var e = cache.byCode[k], el = document.createElement("div");
      el.className = "area-label v3d-etichetta" + (S.livello === "municipio" ? " v3d-cliccabile" : "") + (S.opt.riduciMovimento ? "" : " v3d-entra");
      entrano.push(el);
      el.setAttribute("data-tipo", e.p.tipo || "");
      el.setAttribute("data-codice", k);
      // il numero dei servizi accesi nell'area: lo stesso disco amaranto dei grappoli
      el.innerHTML = "<span>" + esc(e.p.denominazione) + '<b class="v3d-conta" hidden></b></span>';
      if (S.livello === "municipio") el.firstChild.addEventListener("click", function (ev) { ev.stopPropagation(); scegli({ tipo: "area", codice: k }); });
      var centro = e.centro || (e.centro = puntoInterno(e.g));
      var marker = new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat(centro).addTo(S.map);
      return { k: k, el: el, marker: marker, ll: centro, sup: e.p.superficie_kmq || 0, liv: S.livello,
               h: S.livello === "municipio" ? (H_TIPO[e.p.tipo] || H_TIPO.QUARTIERE) : 0 };
    });
    Object.keys(prima).forEach(function (k) { esceEtichetta(prima[k]); });
    // tolta la classe al fotogramma dopo (gia' disegnate a opacita' 0) entrano sfumando
    if (entrano.length) requestAnimationFrame(function () { entrano.forEach(function (el) { el.classList.remove("v3d-entra"); }); });
    quota();
    contaNelleEtichette();
  }
  function contaNelleEtichette() {
    if (!S.etichette || !S.etichette.length) return;
    var conte = {};
    if (S.modoServizi === "municipio") (S.puntiFocus || []).forEach(function (s) {
      if (S.opt.attive[s.props.categoria] && S.opt.icone && S.opt.icone[s.props.categoria]) conte[s.props.codice_area] = (conte[s.props.codice_area] || 0) + 1;
    });
    S.etichette.forEach(function (e) {
      var b = e.el.querySelector(".v3d-conta"), n = conte[e.k] || 0;
      b.hidden = !n; b.textContent = n ? numero(n) : "";
    });
    disponiEtichette();
  }
  // Un'etichetta coperta (che toccherebbe un'altra o il bordo) sfuma: v3d-coperta porta
  // l'opacita' a 0 e visibility "hidden" arriva a dissolvenza finita (vista-3d.css). Prima
  // spariva e tornava di colpo a ogni nuova disposizione.
  function coperta(el, si) {
    el.style.visibility = si ? "hidden" : "";
    el.classList.toggle("v3d-coperta", si);
  }
  // Un'etichetta non copre mai cartiglio, scheda, pulsanti, icone o grappoli dei servizi.
  function disponiEtichette() {
    if (!S || !S.etichette || !S.etichette.length) return;
    if (S.livello === "roma") { disponiTarghette(); return; }
    var prese = [], W = S.el.clientWidth, H = S.el.clientHeight, base0 = S.el.getBoundingClientRect();
    [S.ui.cart, S.ui.reset].forEach(function (el) {
      if (!el || el.hidden) return;
      var r = el.getBoundingClientRect();
      if (r.width) prese.push([r.left - base0.left, r.top - base0.top, r.right - base0.left, r.bottom - base0.top]);
    });
    // la scheda su telefono entra dal basso con una transizione: conta dove arriva
    var sch = schedaSopra();
    if (sch) prese.push([sch.offsetLeft, S.opt.mobile ? H - sch.offsetHeight : sch.offsetTop, sch.offsetLeft + sch.offsetWidth, H]);
    (S.marcatori || []).forEach(function (m) {
      var r = m.el.getBoundingClientRect();
      prese.push([r.left - base0.left, r.top - base0.top, r.right - base0.left, r.bottom - base0.top]);
    });
    S.etichette.slice().sort(function (a, b) { return b.sup - a.sup; }).forEach(function (e) {
      // visibility non cambia la misura: niente da rimettere prima di misurare
      var r = e.el.firstChild.getBoundingClientRect(), base = S.el.getBoundingClientRect();
      var x0 = r.left - base.left, y0 = r.top - base.top, x1 = x0 + r.width, y1 = y0 + r.height;
      var fuori = x0 < 4 || y0 < 4 || x1 > W - 4 || y1 > H - 4;   // mai un'etichetta tagliata dal bordo
      var tocca = prese.some(function (q) { return x0 < q[2] + 4 && q[0] < x1 + 4 && y0 < q[3] + 2 && q[1] < y1 + 2; });
      coperta(e.el, fuori || tocca);
      if (!(fuori || tocca)) prese.push([x0, y0, x1, y1]);
    });
  }

  // ---------- targhette dei municipi (Roma) ----------
  // A Roma si sceglie un municipio: una targhetta per municipio (la stessa pillola, numero
  // romano; su desktop col nome), su un punto interno, alla quota dell'area che ci sta sotto.
  // Toccata, porta al municipio come un tocco sulle sue aree.
  // Posti possibili della targhetta di m: il punto interno, poi i punti di una griglia dentro
  // il municipio dal piu' vicino; ognuno con l'area che ci sta sotto (la sua quota a Roma).
  function postiMun(m) {
    if (!cache.munPosti) cache.munPosti = {};
    if (cache.munPosti[m]) return cache.munPosti[m];
    var g = cache.munGeo[m], c = puntoInterno(g), b = cache.munBox[m], punti = [], N = 24;
    if (!c) return (cache.munPosti[m] = []);
    for (var i = 1; i < N; i++) for (var j = 1; j < N; j++) {
      var x = b[0] + (b[2] - b[0]) * i / N, y = b[1] + (b[3] - b[1]) * j / N;
      if (poligoni(g).some(function (pol) { return dentro(pol, x, y); })) punti.push([x, y]);
    }
    var d = function (q) { return (q[0] - c[0]) * (q[0] - c[0]) + (q[1] - c[1]) * (q[1] - c[1]); };
    punti.sort(function (p, q) { return d(p) - d(q); });
    return (cache.munPosti[m] = [c].concat(punti).map(function (ll) {
      var sotto = null;
      (cache.perMun[m] || []).some(function (k) {
        var bb = cache.byCode[k].box;
        if (ll[0] < bb[0] || ll[0] > bb[2] || ll[1] < bb[1] || ll[1] > bb[3]) return false;
        return poligoni(cache.byCode[k].g).some(function (pol) { return dentro(pol, ll[0], ll[1]) && (sotto = k); });
      });
      return { ll: ll, k: sotto };
    }));
  }
  function mostraTarghette() {
    togliEtichette();
    S.quotaEtichette = 0;
    var nomi = S.opt.romani || {};
    S.etichette = Object.keys(cache.munGeo).map(Number).sort(function (a, b) { return a - b; }).map(function (m) {
      var posti = postiMun(m), c = posti[0], el = document.createElement("div"), kmq = 0;
      if (!c) return null;
      (cache.perMun[m] || []).forEach(function (k) { kmq += cache.byCode[k].p.superficie_kmq || 0; });
      el.className = "area-label v3d-etichetta v3d-cliccabile v3d-targa" + (S.hovM === m ? " v3d-su" : "");
      el.setAttribute("data-municipio", m);
      el.style.setProperty("--mun", colore(m));
      // su telefono il solo numero: quindici nomi interi in 390 px si coprirebbero
      el.innerHTML = "<span>" + (S.opt.mobile ? "" : '<i class="v3d-targa-nome">Municipio</i>') + esc(nomi[String(m)] || String(m)) + "</span>";
      el.firstChild.addEventListener("click", function (ev) { ev.stopPropagation(); scegli({ tipo: "municipio", arabo: m }); });
      if (!S.opt.mobile) {
        el.firstChild.addEventListener("mouseenter", function () { evidenzia(m); });
        el.firstChild.addEventListener("mouseleave", function () { evidenzia(null); });
      }
      var marker = new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat(c.ll).addTo(S.map);
      return { k: "m" + m, el: el, marker: marker, ll: c.ll, sup: kmq, h: 0, kRoma: c.k, posti: posti };
    }).filter(Boolean);
    quota();
    disponiEtichette();
  }
  // Tutte e quindici, mai una sull'altra: dalla piu' piccola (i municipi del centro hanno
  // meno spazio) ognuna prende il primo posto libero, intero nello schermo e fuori da
  // cartiglio e pulsanti; senza posto resta nascosta. Si rifa' a camera ferma.
  function disponiTarghette() {
    var W = S.el.clientWidth, H = S.el.clientHeight, base = S.el.getBoundingClientRect(), prese = [];
    [S.ui.cart, S.ui.reset].forEach(function (el) {
      if (!el || el.hidden) return;
      var r = el.getBoundingClientRect();
      if (r.width) prese.push([r.left - base.left, r.top - base.top, r.right - base.left, r.bottom - base.top]);
    });
    S.etichette.slice().sort(function (a, b) { return a.sup - b.sup; }).forEach(function (e) {
      var r = e.el.firstChild.getBoundingClientRect(), w = r.width / 2 + 3, h = r.height / 2 + 2, scelto = null;
      var libero = function (x, y) {
        var q = [x - w, y - h, x + w, y + h];
        if (q[0] < 4 || q[1] < 4 || q[2] > W - 4 || q[3] > H - 4) return false;
        if (prese.some(function (t) { return q[0] < t[2] && t[0] < q[2] && q[1] < t[3] && t[1] < q[3]; })) return false;
        prese.push(q); return true;
      };
      e.posti.some(function (c) {
        var p = S.map.project(c.ll), o = scostamento(c.ll, (S.romaH[c.k] || 0) + 3);
        if (libero(p.x + o[0], p.y + o[1])) { scelto = c; return true; }
        return false;
      });
      // un municipio piccolo da lontano (il I a 320 px): la targhetta si scosta di poco dal
      // suo punto, anche oltre il confine, prima di sparire
      var c0 = e.posti[0];
      if (!scelto && c0) {
        var p0 = S.map.project(c0.ll), o0 = scostamento(c0.ll, (S.romaH[c0.k] || 0) + 3);
        [1.2, 2.2, 3.2].some(function (k) {
          return [0, 1, 2, 3, 4, 5, 6, 7].some(function (i) {
            var a = i * Math.PI / 4, dx = Math.cos(a) * w * k, dy = Math.sin(a) * h * k;
            if (!libero(p0.x + o0[0] + dx, p0.y + o0[1] + dy)) return false;
            var ll = S.map.unproject([p0.x + dx, p0.y + dy]);
            scelto = { ll: [ll.lng, ll.lat], k: c0.k };
            return true;
          });
        });
      }
      coperta(e.el, !scelto);
      if (scelto && scelto.ll !== e.ll) { e.ll = scelto.ll; e.kRoma = scelto.k; e.marker.setLngLat(scelto.ll); }
    });
    quota();
  }

  // Colori dell'evidenza: le tessere in rilievo (colHov) e, a Roma piatta, le aree a terra.
  // Uno stato `hov` per area, mai un'espressione cambiata a ogni passaggio del mouse.
  function preparaEvidenza() {
    var hov = ["boolean", ["feature-state", "hov"], false], chiari = ["match", ["get", "m"]];
    S.opt.palette.forEach(function (col, i) { chiari.push(i + 1, schiarisci(col, EVIDENZA)); });
    chiari.push(schiarisci("#9aa0a6", EVIDENZA));
    var col = ["case", hov, ["get", "colHov"], ["get", "col"]];
    // col mosaico: dal crema (c 0, il fantasma che cade) al colore di sempre (c 1 o assente:
    // l'interpolazione all'ultimo passo restituisce esattamente quello). Scritta qui, prima
    // delle tessere: nessun ricalcolo dopo.
    if (S.ingresso) col = ["interpolate", ["linear"], ["coalesce", ["feature-state", "c"], 1], 0, MOSAICO.crema, 1, col];
    S.map.setPaintProperty("roma-ext", "fill-extrusion-color", col);
    S.map.setPaintProperty("aree-fill", "fill-color", ["case", hov, chiari, S.colMun]);
  }
  // Il municipio m sotto il mouse (null: nessuno). Solo a Roma, solo desktop.
  function evidenzia(m) {
    if (!S || !S.map) return;
    if (m != null && (S.livello !== "roma" || S.opt.mobile)) m = null;
    if (S.hovM === m) return;
    var segna = function (mm, v) {
      (cache.perMun[mm] || []).forEach(function (k) {
        S.map.setFeatureState({ source: "roma", id: k }, { hov: v });
        S.map.setFeatureState({ source: "aree", id: k }, { hov: v });
      });
    };
    if (S.hovM != null) segna(S.hovM, false);
    S.hovM = m;
    if (m != null) segna(m, true);
    S.etichette.forEach(function (e) { if (e.kRoma !== undefined) e.el.classList.toggle("v3d-su", e.k === "m" + m); });
  }

  // Pronta quando sono finite tutte le parti del passaggio (tessere, focus, servizi).
  function segnaPronta(parte) {
    if (!S) return;
    if (parte) delete S.manca[parte];
    if (Object.keys(S.manca).length) return;
    S.pronta = true; S.el.setAttribute("data-stato", "pronta");
  }
  function segnaInVolo() { S.pronta = false; S.el.setAttribute("data-stato", "volo"); }

  // Aree vicine (coi tipi accesi): il loro riquadro tocca quello dell'area allargato del
  // 30% (15% per lato). Di qualunque municipio: ci si orienta come nella 2D.
  function vicineDi(codice) {
    var e = cache.byCode[codice];
    if (!e.vicine) {
      var b = e.box, dx = (b[2] - b[0]) * 0.15, dy = (b[3] - b[1]) * 0.15, x = [b[0] - dx, b[1] - dy, b[2] + dx, b[3] + dy];
      e.vicine = Object.keys(cache.byCode).filter(function (k) {
        var q = cache.byCode[k].box;
        return k !== codice && q[0] <= x[2] && q[2] >= x[0] && q[1] <= x[3] && q[3] >= x[1];
      });
    }
    return e.vicine.filter(tipoAttivo);
  }

  // ---------- applicazione di una selezione ----------
  function applica(sel) {
    // una selezione mentre l'ingresso dall'intro e' in piedi (prima del via o a mosaico in
    // corso): il mosaico lascia subito il posto alla 3D di sempre, poi si va dove si deve
    if (S.mosaico && S.mosaico.stato !== "via" && S.mosaico.stato !== "finito") chiudiMosaico(false);
    S.gen++;
    S.timer.forEach(clearTimeout); S.timer = [];
    S.sel = sel;
    S.romaFermo = null;
    if (S.focus) S.focus.su = false;
    segnaInVolo();
    chiudiPopup();
    togliServizi();
    // da un'area a un'altra le etichette delle aree vicine a entrambe restano (mostraEtichette)
    var tieni = null;
    if (S.livello === "area" && sel.tipo === "area") { tieni = {}; vicineDi(sel.codice).forEach(function (k) { tieni[k] = 1; }); }
    togliEtichette(tieni);
    evidenzia(null);
    S.modoServizi = sel.tipo === "roma" ? null : sel.tipo;
    S.zoomArrivo = null;
    baseArea(sel.tipo === "area");
    var c = cache, map = S.map, vis = {}, codes = Object.keys(c.byCode);
    S.ui.reset.hidden = sel.tipo === "roma";
    var m = sel.tipo === "roma" ? -1 : (sel.tipo === "municipio" ? sel.arabo : c.byCode[sel.codice].m);
    map.setPaintProperty("mun-focus", "line-opacity", ["case", ["==", ["get", "m"], m], 1, 0]);

    // fuori dall'area la tessera del focus scende: "pronta" la aspetta (con la visibilita'
    // gia' a posto, come dopo un tipo spento, le tessere sarebbero pronte subito)
    var giuFocus = sel.tipo !== "area" && S.focus;
    var focusGiu = function () {
      if (!giuFocus) return;
      S.manca.focus = 1;
      abbassaFocus(function () { svuotaFocus(); segnaPronta("focus"); });
    };
    // fuori dalla vista municipio il municipio alzato scende (la sorgente resta, a k 0)
    if (sel.tipo !== "municipio") abbassaMun();

    // come applicaFiltri della 2D: i tipi spenti spariscono a ogni livello, e nella vista
    // municipio anche le aree degli altri municipi
    codes.forEach(function (k) { vis[k] = tipoAttivo(k) && (sel.tipo !== "municipio" || c.byCode[k].m === m) ? 1 : 0; });

    if (sel.tipo === "roma") {
      S.livello = "roma";
      veloGiu();
      // L'ingresso di prima: dall'alto, piatta e col nord in alto, la camera si inclina e
      // ruota mentre le aree si alzano per tipo; tutta nello schermo sopra il cartiglio
      // (tetti compresi). Tornando da un municipio o da un'area si sale dopo la discesa
      // della loro tessera.
      if (S.mosaico && S.mosaico.stato === "via") {
        // dall'intro: il mosaico al posto di camera, visibilita' e crescita di sempre; il
        // cartiglio esce a citta' composta, targhette e pronta a discesa finita
        S.manca = { mosaico: 1 };
        avviaMosaico();
        fuoriArea();
        return;
      }
      var attesa = (giuFocus || S.munK > 0) ? 450 : 0;
      S.manca = {};
      cameraRoma(); S.manca.tessere = 1; S.manca.roma = 1;
      focusGiu();
      visibilita(vis, 900, function () { segnaPronta("tessere"); });
      // le targhette dei municipi escono a crescita finita
      dopo(attesa, function () { romaSu(ROMA_DURATA, function () { mostraTarghette(); segnaPronta("roma"); }); });
      fuoriArea();
      cartiglioRoma();
      return;
    }

    var rom = S.opt.romani[String(m)] || String(m);

    if (sel.tipo === "municipio") {
      S.livello = "municipio";
      fuoriArea();
      var kmq = 0, n = 0;
      codes.forEach(function (k) {
        var e = c.byCode[k];
        if (e.m === m) { kmq += e.p.superficie_kmq || 0; n++; }
      });
      // il fuori del municipio si scurisce col velo della 2D, le sue aree si alzano per tipo
      VELO.opacita = VELO_PIENO;
      veloSu(c.munGeo[m], 1200);
      romaGiu();
      // tutto il municipio nello schermo, sopra il cartiglio (anche su desktop: con lo zoom
      // in piu' di prima i municipi lunghi uscivano dallo schermo)
      var zm = cameraMunicipio(m, pitchMunicipio(), 14);
      var mppM = 78271.5 * Math.cos((c.munBox[m][1] + c.munBox[m][3]) / 2 * Math.PI / 180) / Math.pow(2, zm);
      S.munKt = mppM * MUN_PARETE / H_TIPO.RIONE;          // MUN_PARETE px di altezza per il rione
      S.munW = Math.max(6, Math.round(mppM * 2.2));       // contorno di ~2 px sul tetto
      // come la 2D: i servizi escono nell'ultimo tratto (65%), non a passaggio finito
      S.manca = { tessere: 1, servizi: 1, mun: 1 };
      focusGiu();
      visibilita(vis, 2100, function () { segnaPronta("tessere"); });
      S.munFino = performance.now() + 1100;               // la camera e' quasi arrivata
      municipioSu(m, 1100);
      dopo(1365, function () {
        conServizi(function (p) { return p.props.municipio === rom; }, function (punti) { mostraServizi(punti, "municipio"); });
      });
      cartiglio("Municipio " + rom, "<b>" + n + "</b> aree · <b>" + esc(km2(kmq)) + "</b>", true, m);
      return;
    }

    // area
    S.livello = "area";
    var e = c.byCode[sel.codice], p = e.p, col = colore(m);
    // la scheda della 2D si riempie prima della camera: l'inquadratura ne conosce l'ingombro
    nascondiCartiglio();
    S.inArea = true;
    if (S.opt.onArea) S.opt.onArea(p);
    // sugli edifici veri il velo e' piu' leggero: il fuori resta citta', solo un passo indietro
    VELO.opacita = VELO_AREA;
    veloSu(e.g, 1200);
    // da Roma in rilievo: tutte scendono, tranne l'area scelta, che la tessera del focus
    // prende in consegna alla sua quota (come dal municipio alzato)
    if (TESSERA_AREA && (S.romaH[sel.codice] || 0) > 0) S.romaFermo = sel.codice;
    romaGiu();
    // la tessera intera (piede e tetto) nello spazio libero, sopra il cartiglio: anche le
    // aree lunghe e strette, che cameraForBounds sull'inclinata tagliava
    var z = inquadra(e.g, e.box, pitchFocus(), 16.2, 12, function (zz) { return altezzaArea(e, zz); });
    S.zoomArrivo = S.opt.riduciMovimento ? null : z;
    var mpp = mppA((e.box[1] + e.box[3]) / 2, z);
    var H = altezzaArea(e, z);
    var W = Math.max(2, mpp * 4.5);                     // bordo di ~4,5 px
    // la carta del tetto si carica subito, mentre la tessera di prima scende
    var carta = S.carta && S.focus && S.focus.codice === sel.codice ? S.carta : (TESSERA_AREA ? caricaCarta(e, col, z, W) : cartaVuota());
    S.manca = { focus: 1, servizi: 1 };
    visibilita(vis, 1500);
    var gen = S.gen;
    // i nomi delle aree vicine, di qualunque municipio come la 2D: escono a camera quasi
    // arrivata, anche quando la visibilita' non cambia (area -> area)
    dopo(1500, function () { if (S.sel === sel) mostraEtichette(vicineDi(sel.codice), 0); });
    var servizi = function () {
      conServizi(function (s) { return s.props.codice_area === sel.codice; }, function (punti) { mostraServizi(punti, "area"); });
    };
    // La tessera parte subito, mentre la camera vola (prima aspettava 900 ms fissi, piu' la
    // discesa di quella di prima: il tocco sembrava non arrivare). Da h0: 0, o la quota
    // della stessa area nel municipio alzato.
    var cresci = function (h0) {
      if (S.gen !== gen) return;
      S.focusRif = H;
      // dalla tessera del municipio (h0 fino a 900 m) all'area da vicino (H anche 30 m) la tessera
      // scende: il rimbalzo di easeBack (5% oltre l'arrivo) la portava sotto zero, e MapLibre
      // rifiutava l'altezza negativa con un errore in console. Scendendo, niente rimbalzo.
      tween("focus", 1400, function (k) { altezzaFocus(h0 + (H - h0) * k); }, function () { focusSu(function () { segnaPronta("focus"); }); }, h0 > H ? ease : easeBack);
      dopo(1200, servizi);
    };
    var t0 = performance.now();
    if (S.focus && S.focus.codice === sel.codice && S.focusH > 0) {
      // stessa area (es. tornando dall'elenco): la tessera resta su
      var da = S.focusH;
      S.focus.H = H; S.focusRif = Math.max(H, da);
      tween("focus", 600, function (k) { altezzaFocus(da + (H - da) * k); }, function () {
        focusSu(function () { segnaPronta("focus"); servizi(); });
      });
    } else {
      // la tessera di prima passa alla uscente e scende mentre questa sale; se la uscente
      // non e' pronta (cambi a raffica) scende prima lei, poi si cambia forma
      var cambia = function () {
        if (S.gen !== gen) return;
        S.focus = { codice: sel.codice, H: H }; S.carta = carta;
        // la via cambiata fra il carico della carta e questo momento (tile gia' in cache)
        if (carta.viaUsata !== S.via || carta.ciclUsate !== S.cicl) carta.rifai();
        map.getSource("focus").setData({ type: "FeatureCollection", features: [{ type: "Feature", properties: { codice: sel.codice, col: col }, geometry: e.g }] });
        altezzaFocus(0);
        // Si sale con la forma nuova nelle tessere della sorgente (setData e' asincrono): nei
        // voli lunghi (un'area lontana, su telefono) il worker la rifa' anche dopo 3 s, e
        // partendo a tempo fisso (900 ms) la carta restava sospesa senza pareti, poi la tessera
        // spuntava di colpo a meta' altezza. Un'area fuori schermo parte quando la camera la
        // raggiunge. Le tessere ancora da rifare tengono la forma di prima: si aspetta solo se
        // quell'area e' nell'inquadratura (salirebbe lei); fuori, MapLibre le rifa' per ultime.
        var inVista = function (k) {
          var e = cache.byCode[k], v = map.getBounds(), mx = (v.getEast() - v.getWest()) * 0.2, my = (v.getNorth() - v.getSouth()) * 0.2;
          return !e || !(e.box[2] < v.getWest() - mx || e.box[0] > v.getEast() + mx || e.box[3] < v.getSouth() - my || e.box[1] > v.getNorth() + my);
        };
        var nuova = function (id) {
          var fs = map.querySourceFeatures(id), c;
          return fs.some(function (f) { return f.properties.codice === sel.codice; }) &&
            fs.every(function (f) { c = f.properties.codice; return c === sel.codice || !inVista(c); });
        };
        var focus = S.focus;
        var forma = function () { return nuova("focus"); };
        var dalMun = TESSERA_AREA && S.munK > 0 && S.munCodici.indexOf(sel.codice) >= 0, lontana = null;
        var parti = function () {
          if (S.gen !== gen) return;
          var ora = performance.now() - t0;
          // un'area fuori dall'inquadratura (un volo lungo) aspetta anche la carta: il ritardo
          // non si vede; in vista parte subito (il tocco deve arrivare), al piu' col tetto a colore pieno.
          // Si decide al primo giro, con la camera ancora alla partenza: nel volo l'area entra
          // in vista prima che la carta arrivi.
          if (lontana == null) lontana = !inVista(sel.codice);
          if (!forma() && ora < ATTESA_FORMA) { requestAnimationFrame(parti); return; }
          if (lontana && !carta.finita && ora < ATTESA_CARTA) { requestAnimationFrame(parti); return; }
          // ripiego oltre ATTESA_FORMA: si sale, la carta aspetta le pareti (strCarta)
          focus.forma = forma();
          if (!focus.forma) (function guarda() {
            if (S.focus !== focus) return;
            if (forma()) { focus.forma = true; altezzaFocus(S.focusH); map.triggerRepaint(); } else requestAnimationFrame(guarda);
          })();
          var h0 = 0;
          if (S.romaFermo === sel.codice) {
            // nello stesso fotogramma la sua tessera di Roma sparisce e il focus prende il posto
            h0 = S.romaH[sel.codice] || 0;
            var zero = {}; zero[sel.codice] = 0; scriviRoma(zero);
          } else if (dalMun && S.munK > 0) {
            // nello stesso fotogramma la sua tessera del municipio sparisce e il focus prende il posto
            h0 = (H_TIPO[p.tipo] || H_TIPO.QUARTIERE) * S.munK;
            S.munFuori = sel.codice; altezzaMun(S.munK);
          }
          cresci(h0);
        };
        parti();
        preparaGiu();
      };
      if (giuPronta()) { passaAllaUscente(); cambia(); } else abbassaFocus(cambia, 250);
    }
  }
  function cartiglioRoma() {
    cartiglio("Roma", "<b>15</b> municipi · <b>" + numero(Object.keys(cache.byCode).length) + "</b> aree · <b>" + esc(numero(Math.round(cache.kmqRoma)) + " km²") + "</b>");   // interi, come testata e 2D
  }
  // Uscita dal livello area: la scheda della 2D se ne va.
  function fuoriArea() {
    if (!S.inArea) return;
    S.inArea = false;
    if (S.opt.onArea) S.opt.onArea(null);
  }

  // Filtri per tipo cambiati nella 2D (pulsanti Rioni, Quartieri, Zone funzionali). Cambia
  // solo cio' che dipende dai tipi, ferma o in volo: la visibilita' delle aree, le etichette
  // e, nella vista municipio, le tessere alzate (scendono, cambiano, risalgono). Camera,
  // focus e servizi non si toccano: in volo continuano il loro passaggio.
  function filtraTipi(attivi) {
    if (!S) return;
    var nuovi = copiaTipi(attivi);
    if (chiaveTipi(nuovi) === chiaveTipi(S.tipi)) return;
    S.tipi = nuovi;
    // nella lente cambiano solo confini e nomi; la selezione del ritorno li rilegge uscendo
    if (S.lente && S.map && S.map.getLayer("aree-fill")) { visibilita(visLente(), 500); nomiLente(); return; }
    if (!S.map || !S.map.getLayer("aree-fill") || !S.sel) return;   // la prima selezione li legge
    // a mosaico in corso (l'interfaccia e' nascosta dall'intro: un caso limite) si arriva
    // prima alla Roma di sempre, poi i tipi cambiano come a riposo
    if (S.mosaico && S.mosaico.stato === "corso") chiudiMosaico(true);
    var sel = S.sel, c = cache, vis = {};
    var m = sel.tipo === "municipio" ? sel.arabo : (sel.tipo === "area" ? c.byCode[sel.codice].m : -1);
    Object.keys(c.byCode).forEach(function (k) { vis[k] = tipoAttivo(k) && (sel.tipo !== "municipio" || c.byCode[k].m === m) ? 1 : 0; });
    // a riposo si riapre un passaggio breve; in volo le parti ancora in corso restano in
    // S.manca e si aggiungono quelle rifatte qui (la fine della visibilita' di prima e
    // l'eventuale crescita del municipio sono sostituite da queste)
    if (S.pronta) { segnaInVolo(); S.manca = {}; }
    togliEtichette();
    S.manca.tessere = 1;
    if (sel.tipo === "municipio") { S.manca.mun = 1; municipioSu(m, Math.max(0, (S.munFino || 0) - performance.now())); }
    if (sel.tipo === "roma") { S.manca.roma = 1; romaSu(500, function () { if (S.sel === sel) mostraTarghette(); segnaPronta("roma"); }); }
    visibilita(vis, 500, function () {
      if (sel.tipo === "area" && S.sel === sel) mostraEtichette(vicineDi(sel.codice), 0);
      segnaPronta("tessere");
    });
  }

  // Caselle del pannello Servizi della 2D cambiate (opt.attive e' lo stesso oggetto): si
  // ridisegnano i servizi gia' caricati, senza balzo; in volo li rifa' l'arrivo.
  function attiveCambiate() {
    if (!S || !S.map || !S.puntiFocus) return;
    chiudiPopup();
    disegnaServizi(false);
  }

  // Scelta fatta dentro la 3D: si applica e si comunica alla 2D.
  function scegli(sel) {
    applica(sel);
    if (S.opt.onSeleziona) S.opt.onSeleziona(sel);
  }

  // Toccabile solo cio' che si vede: tipo acceso e area non spenta dal livello (nel
  // municipio le aree degli altri municipi sono a vis 0, inerti come nella 2D).
  function toccabile(k) { return !!k && tipoAttivo(k) && !!S.st[k] && S.st[k].vis === 1; }
  // Strati toccabili: a Roma anche le tessere in rilievo (il tocco cade sul tetto visto).
  function strati() {
    return (S.romaSu ? ["roma-ext"] : []).concat(["focus-wall", "mun-ext", "aree-fill", "aree-retino"]);
  }
  function suClick(ev) {
    var map = S.map;
    // nella lente il tocco va alla 2D (opt.tocco della lente); un tocco che chiude un
    // grappolo aperto o la scheda di un servizio chiude e basta
    if (S.lente) {
      var aperto = !!S.ventaglio || S.el.classList.contains("servizi-scelta");
      chiudiPopup();
      if (!aperto && S.lente.tocco) S.lente.tocco({ lng: ev.lngLat.lng, lat: ev.lngLat.lat, pista: lenteCicl() ? bpColpo(ev.point) : null,
                                                    trasporti: lenteTrasp() ? tpColpo(ev.point) : null,
                                                    acqua: lenteAcqua() ? aqColpo(ev.point) : null });
      return;
    }
    chiudiPopup();
    var f = map.queryRenderedFeatures(ev.point, { layers: strati() })
      .filter(function (x) { return x.properties && toccabile(x.properties.codice); })[0];
    // Il tocco sullo sfondo torna alla citta', come Vista d'insieme.
    // Le altre aree restano toccabili per passare direttamente da una all'altra.
    if (!f && S.livello === "area") {
      scegli({ tipo: "roma" });
      return;
    }
    if (!f && S.livello === "municipio" && !poligoni(cache.munGeo[S.sel.arabo]).some(function (pol) {
      return dentro(pol, ev.lngLat.lng, ev.lngLat.lat);
    })) {
      scegli({ tipo: "roma" });
      return;
    }
    if (!f) return;
    var e = cache.byCode[f.properties.codice];
    if (!e) return;
    // a Roma si sceglie il municipio (la sua vista, con le aree toccabili); dal municipio
    // in giu' il tocco entra nell'area. Elenco, ricerca e link portano sempre all'area.
    if (S.livello === "roma") scegli({ tipo: "municipio", arabo: e.m });
    else if (!(S.livello === "area" && S.sel.codice === f.properties.codice)) scegli({ tipo: "area", codice: f.properties.codice });
  }

  function valida(sel) {
    if (sel && sel.tipo === "area" && cache.byCode[sel.codice]) return { tipo: "area", codice: sel.codice };
    if (sel && sel.tipo === "municipio" && cache.munBox[sel.arabo]) return { tipo: "municipio", arabo: sel.arabo };
    return { tipo: "roma" };
  }

  // definitivo=false: l'errore e' di questo tentativo, il tasto 3D resta (si puo' riprovare)
  function errore(msg, definitivo) {
    var cb = S && S.opt.onErrore;
    chiudi();
    if (cb) cb(msg, definitivo !== false);
  }

  // ---------- lenti: la 3D piatta ----------
  // "Quartieri" e' la 3D di sempre. Ogni altra lente (15 minuti, Ciclabili, Trasporti) usa
  // la stessa modalita' piatta, che non dipende dalla lente: la citta' vera in rilievo con i
  // quartieri solo disegnati. Le tessere scendono (Roma, municipio, area), velo e confine del
  // municipio scelto si spengono, riempimenti e retini delle aree vanno a 0 e i loro contorni
  // diventano sottili e neutri (LENTE), sempre visibili coi tipi accesi; i confini dei municipi
  // restano quelli di sempre. Si accendono gli edifici in rilievo, i nomi delle vie, dell'acqua
  // e delle stazioni della base (non gli altri luoghi: le icone sono quelle dei servizi), i nomi
  // delle aree (lente-nomi) e le piste accese a terra. Il tocco non sceglie aree: va a
  // S.lente.tocco. Cosa disegnare sopra e' della lente (per i 15 minuti: quindici, sotto).
  // La selezione resta in S.sel e torna uscendo (esciLente: applica, con la sua camera).
  // Per una lente nuova: Vista3D.lente(nome, { tocco, margini }) e i suoi strati da accendere
  // in stileLente (o una funzione come quindici che riempie sorgenti gia' create in aggiungiLayer).
  var BASE_LENTE = /^(highway-name|waterway|water_name|poi_transit)/;
  function visLente() {
    var vis = {};
    Object.keys(cache.byCode).forEach(function (k) { vis[k] = tipoAttivo(k) ? 1 : 0; });
    return vis;
  }
  // un punto per area coi tipi accesi, il nome come nel cartiglio; le piu' grandi prima
  function nomiLente() {
    var s = S.map.getSource("lente-nomi");
    if (!s) return;
    var fs = [];
    Object.keys(cache.byCode).forEach(function (k) {
      if (!tipoAttivo(k)) return;
      var e = cache.byCode[k], c = e.centro || (e.centro = puntoInterno(e.g));
      if (c) fs.push({ type: "Feature", properties: { nome: titolo(e.p.denominazione), ordine: -(e.p.superficie_kmq || 0) }, geometry: { type: "Point", coordinates: c } });
    });
    s.setData({ type: "FeatureCollection", features: fs });
  }
  // Gli strati della modalita' piatta, accesi (su) o rimessi come la 3D di sempre. Si scrivono
  // una volta per passaggio, mai a ogni fotogramma. Riempimenti e confini delle aree passano
  // col fattore q in 300 ms (fattoreAree), con le espressioni di sempre.
  function stileLente(su) {
    var map = S.map, vis = su ? "visible" : "none";
    if (map.getLayer(EDIFICI)) map.setLayoutProperty(EDIFICI, "visibility", vis);
    S.baseEtichette.forEach(function (id) { if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", su && BASE_LENTE.test(id) ? "visible" : "none"); });
    ["focus-linea", "via-linea", "via-alone"].forEach(function (id) { map.setLayoutProperty(id, "visibility", "none"); });
    ["cicl-alone", "cicl-pista", "cicl-corsia", "lente-linea", "lente-nomi"].forEach(function (id) { map.setLayoutProperty(id, "visibility", vis); });
    fattoreAree("q", su ? 0 : 1, 300);
    if (su) {
      map.setPaintProperty("mun-focus", "line-opacity", 0);
      nomiLente();
    } else {
      // baseArea rimette l'accenno per il livello della selezione (applica)
      S.baseSu = null;
    }
    bpStile();
    tpStile();
    cmStile();
    aqStile();
    cvStile();
    S.el.classList.toggle("v3d-lente", su);
  }
  function entraLente(nome, opz) {
    opz = opz || {};
    var prima = S.lente ? S.lente.nome : null;
    S.lente = { nome: nome, tocco: opz.tocco || null, margini: opz.margini || null };
    // il prossimo fotogramma dei mezzi gia' chiesto non serve piu'
    if (S.mz) S.mz.ferma();
    if (prima) {
      // da una lente piatta all'altra: via il disegno della prima, gli strati della nuova
      if (prima !== nome) {
        if (prima === "15") togliQuindici();
        if (prima === "ciclabili") bpPulisci();
        if (prima === "trasporti") tpPulisci();
        if (prima === "acqua") aqPulisci();
        if (prima === "caldo") cvPulisci();
        S.lenteBox = null; S.lenteZoomMax = null; S.tpCam = null;
        bpStile();
        tpStile();
        aqStile();
        cvStile();
        if (nome === "trasporti") tpEntra();
      }
      return;
    }
    // a mosaico non finito (la lente scelta durante l'ingresso) le tessere vanno a posto subito
    if (S.mosaico) chiudiMosaico(false);
    S.gen++;
    S.timer.forEach(clearTimeout); S.timer = [];
    S.romaFermo = null;
    if (S.focus) S.focus.su = false;
    segnaInVolo();
    chiudiPopup(); togliServizi(); togliEtichette(); evidenzia(null);
    S.livello = "lente"; S.modoServizi = "lente"; S.zoomArrivo = null; S.lenteBox = null; S.tpCam = null;
    // la scheda dell'area, il cartiglio e "Vista d'insieme" sono della 3D di sempre
    fuoriArea(); nascondiCartiglio(); S.ui.reset.hidden = true;
    // pronta a tessere scese e confini accesi
    var gen = S.gen, parte = function (p) { return function () { if (S.gen === gen) segnaPronta(p); }; };
    S.manca = { lente: 1, roma: 1, mun: 1, focus: 1 };
    veloGiu(500);
    romaVerso({}, 500, parte("roma"));
    abbassaMun(parte("mun"));
    abbassaFocus(function () { if (S.lente && S.focus) svuotaFocus(); parte("focus")(); });
    stileLente(true);
    visibilita(visLente(), 500, parte("lente"));
    if (nome === "trasporti") tpEntra();
  }
  function esciLente() {
    if (!S.lente) return;
    togliQuindici();
    bpPulisci();
    tpPulisci();
    aqPulisci();
    cvPulisci();
    if (S.mz) S.mz.ferma();
    S.lente = null;
    stileLente(false);
    applica(valida(S.sel));
  }

  // ---------- 15 minuti nella lente ----------
  // Il calcolo e' della 2D (q15Calcola): qui arrivano punto, strade e servizi gia' pronti
  // (Vista3D.quindici, vedi in testa) e si disegnano a terra, sotto edifici e nomi. L'alone
  // della 2D e' una sola polilinea su una tela: le strade che si sovrappongono non lo
  // scuriscono. Con le linee di MapLibre ogni tratto si sommerebbe agli altri: l'alone si
  // dipinge pieno su una tela (stesso colore, un solo tratto) e la tela si stende a terra
  // (sorgente canvas) all'opacita' della 2D. Una tela nuova a ogni calcolo.
  function segnaposto(ll) {
    if (!ll) { if (S.pin) { S.pin.remove(); S.pin = null; } return; }
    var p = [ll.lng, ll.lat];
    if (S.pin) { S.pin.setLngLat(p); return; }
    var el = document.createElement("div");
    el.className = "q15-pin v3d-pin";
    el.title = "Trascinami";
    el.innerHTML = "<span></span>";
    // sopra le icone dei servizi, come lo zIndexOffset della 2D
    el.style.zIndex = "3";
    el.addEventListener("click", function (ev) { ev.stopPropagation(); });
    var pin = S.pin = new maplibregl.Marker({ element: el, anchor: "center", draggable: true }).setLngLat(p).addTo(S.map);
    pin.on("dragend", function () {
      if (S && S.pin === pin && S.lente && S.lente.tocco) { var q = pin.getLngLat(); S.lente.tocco({ lng: q.lng, lat: q.lat }); }
    });
  }
  // il riquadro di tante linee (e di un punto in piu'), senza appiattirle in un array solo
  function rettangoloLinee(linee, piu) {
    var b = piu ? [piu[0], piu[1], piu[0], piu[1]] : [Infinity, Infinity, -Infinity, -Infinity];
    linee.forEach(function (l) {
      for (var i = 0; i < l.length; i++) {
        var q = l[i];
        if (q[0] < b[0]) b[0] = q[0]; if (q[1] < b[1]) b[1] = q[1];
        if (q[0] > b[2]) b[2] = q[0]; if (q[1] > b[3]) b[3] = q[1];
      }
    });
    return b;
  }
  function aloneLente(linee) {
    var map = S.map;
    if (map.getLayer("lente-alone")) map.removeLayer("lente-alone");
    if (map.getSource("lente-alone")) map.removeSource("lente-alone");
    S.aloneTela = null;
    if (!linee || !linee.length) return;
    var b = rettangoloLinee(linee);
    var lat0 = (b[1] + b[3]) / 2, kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
    var lato = Math.max((b[2] - b[0]) * kx, (b[3] - b[1]) * ky, 200);
    // i 26 px della 2D al lato del riquadro inquadrato (fra 450 e 800 px secondo lo schermo)
    var su = Math.max(LENTE.aloneSu[0], Math.min(LENTE.aloneSu[1], Math.min(S.el.clientWidth, S.el.clientHeight) * 0.75));
    var largo = LENTE.alonePx * lato / su;
    var dx = largo / kx, dy = largo / ky;
    b = [b[0] - dx, b[1] - dy, b[2] + dx, b[3] + dy];
    // al piu' 2048 px di lato, non meno di 2,5 m per px
    var mpp = Math.max(2.5, Math.max((b[2] - b[0]) * kx, (b[3] - b[1]) * ky) / 2048);
    var W = Math.max(2, Math.ceil((b[2] - b[0]) * kx / mpp)), H = Math.max(2, Math.ceil((b[3] - b[1]) * ky / mpp));
    var no = maplibregl.MercatorCoordinate.fromLngLat([b[0], b[3]]), se = maplibregl.MercatorCoordinate.fromLngLat([b[2], b[1]]);
    var sx = W / (se.x - no.x), sy = H / (se.y - no.y);
    var cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    var x = cv.getContext("2d");
    x.strokeStyle = S.opt.amaranto; x.lineWidth = largo / mpp; x.lineCap = "round"; x.lineJoin = "round";
    x.beginPath();
    linee.forEach(function (l) {
      l.forEach(function (q, i) {
        var m = maplibregl.MercatorCoordinate.fromLngLat(q), px = (m.x - no.x) * sx, py = (m.y - no.y) * sy;
        if (i) x.lineTo(px, py); else x.moveTo(px, py);
      });
    });
    x.stroke();
    map.addSource("lente-alone", { type: "canvas", canvas: cv, animate: false,
      coordinates: [[b[0], b[3]], [b[2], b[3]], [b[2], b[1]], [b[0], b[1]]] });
    map.addLayer({ id: "lente-alone", type: "raster", source: "lente-alone",
      paint: { "raster-opacity": LENTE.aloneOp, "raster-fade-duration": 0, "raster-resampling": "linear" } }, "lente-linea");
    S.aloneTela = { w: W, h: H, largo: largo };
  }
  // La camera della lente: tutto il riquadro (linee e punto) nello spazio lasciato libero
  // dalla 2D (S.lente.margini), inclinata, nord in alto.
  function paddingLente() {
    var m = S.lente && S.lente.margini ? S.lente.margini() || {} : {}, W = S.el.clientWidth, H = S.el.clientHeight;
    // con la Caccia ai muri accesa anche la sua card (S.cm.margini), in qualunque lente piatta
    var c = S.cm && S.cm.margini ? S.cm.margini() || {} : {}, lato = function (k) { return Math.max(m[k] || 0, c[k] || 0) + 24; };
    var p = { top: lato("top"), bottom: lato("bottom"), left: lato("left"), right: lato("right") };
    // mai un padding piu' grande della mappa: almeno 160 px liberi per lato
    var stringi = function (a, b, tot) { var max = Math.max(0, tot - 160); if (a + b <= max) return [a, b]; var k = max / (a + b || 1); return [Math.floor(a * k), Math.floor(b * k)]; };
    var o = stringi(p.left, p.right, W), v = stringi(p.top, p.bottom, H);
    return { left: o[0], right: o[1], top: v[0], bottom: v[1] };
  }
  function inquadraLente(durata) {
    var b = S.lenteBox;
    if (!b) return;
    S.tpCam = null;
    var geo = { type: "Polygon", coordinates: [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]] };
    var mio = S, gen = S.gen;
    S.manca.camera = 1; segnaInVolo();
    S.map.once("moveend", function () { if (S === mio && S.gen === gen) segnaPronta("camera"); });
    var z = inquadra(geo, b, lenteTrasp() ? TP.pitch : (S.opt.mobile ? LENTE.pitchTel : LENTE.pitch), S.lenteZoomMax || LENTE.zoomMax, 0, null, durata || LENTE.volo);
    S.zoomArrivo = S.opt.riduciMovimento ? null : z;
    // una camera che non si muove non manda moveend
    dopo((durata || LENTE.volo) + 400, function () { segnaPronta("camera"); });
  }
  function togliQuindici() {
    segnaposto(null);
    var s = S.map.getSource("lente-linee");
    if (s) s.setData({ type: "FeatureCollection", features: [] });
    aloneLente(null);
    S.lenteBox = null; S.q15 = null;
    if (S.modoServizi === "lente") { S.puntiFocus = null; togliMarcatori(); }
  }
  function quindici(d) {
    if (!S) return;
    if (!S.map || !S.map.getLayer("lente-linea") || !S.lente) {
      // prima dell'avvio (link #3d/15=) si tiene l'ultimo stato, intero
      if (S && !S.avviata) S.q15Attesa = d ? Object.assign(S.q15Attesa || {}, d) : null;
      return;
    }
    if (!d) { togliQuindici(); return; }
    var q = S.q15 = S.q15 || { punto: null, linee: [] };
    if ("punto" in d) {
      q.punto = d.punto && isFinite(d.punto.lng) && isFinite(d.punto.lat) ? { lng: +d.punto.lng, lat: +d.punto.lat } : null;
      segnaposto(q.punto);
    }
    if ("linee" in d) {
      q.linee = (d.linee || []).filter(function (l) { return l && l.length > 1; });
      S.map.getSource("lente-linee").setData({ type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: q.linee } });
      aloneLente(q.linee);
    }
    if ("servizi" in d) {
      chiudiPopup();
      S.modoServizi = "lente";
      S.puntiFocus = (d.servizi || []).filter(function (s) { return s && s.latlng && isFinite(s.latlng.lat) && isFinite(s.latlng.lng); });
      disegnaServizi(true);
    }
    if (d.inquadra) {
      var b = rettangoloLinee(q.linee, q.punto ? [q.punto.lng, q.punto.lat] : null);
      if (isFinite(b[0])) {
        // almeno ~300 m di lato: un punto senza strade non porta la camera a zoom 16 sul nulla
        var mx = Math.max(0, 0.0018 - (b[2] - b[0])) / 2, my = Math.max(0, 0.0014 - (b[3] - b[1])) / 2;
        S.lenteBox = [b[0] - mx, b[1] - my, b[2] + mx, b[3] + my];
        S.lenteZoomMax = null;
        inquadraLente();
      }
    }
  }

  // ---------- Ciclabili nella lente ----------
  // Le piste della lente Ciclabili della 2D (bpCostruisci): i dati arrivano una volta
  // (Vista3D.biciplan, linee), caselle, scheda accesa e via cercata a ogni cambio. Tutto a terra,
  // sotto edifici e nomi della base, come gli strati dei 15 minuti. Le piste della legenda di
  // Quartieri (cicl-*) qui si spengono: le percorribili sono gia' fra gli strati.
  function lenteCicl() { return !!(S.lente && S.lente.nome === "ciclabili"); }
  function bpStile() {
    var map = S.map;
    if (!map.getLayer("bp-grab")) return;
    var B = S.bp || { acceso: {} }, su = lenteCicl(), acc = B.acceso || {}, k = B.sel ? BP.attenua : 1;
    BP_STRATI.forEach(function (x) {
      var id = x.l.id, vis = su && (x.s === null || x.s === "tocco" || !!acc[x.s]);
      map.setLayoutProperty(id, "visibility", vis ? "visible" : "none");
      if (x.s && x.s !== "tocco" && !x.tocco) map.setPaintProperty(id, "line-opacity", x.op * k);
    });
    // si toccano le tratte dei gruppi accesi (come i layer toccabili della 2D)
    var gruppi = [];
    if (acc.fatte) gruppi.push(0);
    if (acc.corso) gruppi.push(1);
    if (acc.previste) gruppi.push(2);
    map.setFilter("bp-tocco", ["in", ["get", "g"], ["literal", gruppi]]);
    // le piste di Quartieri a terra solo nelle altre lenti
    var cv = S.lente && !su ? "visible" : "none";
    ["cicl-alone", "cicl-pista", "cicl-corsia"].forEach(function (id) { map.setLayoutProperty(id, "visibility", cv); });
  }
  function bpVuota(id) { var src = S.map.getSource(id); if (src) src.setData({ type: "FeatureCollection", features: [] }); }
  // uscendo dalla lente: via la scheda accesa e la via (i dati restano per un ritorno)
  function bpPulisci() {
    if (!S.map || !S.map.getSource("bp-sel")) return;
    bpVuota("bp-sel"); bpVuota("bp-via");
    if (S.bp) { S.bp.sel = false; S.bp.via = false; }
    S.lenteBox = null; S.lenteZoomMax = null;
    bpStile();
  }
  function multi(linee) { return { type: "MultiLineString", coordinates: linee }; }
  function bpCaricaLinee(d) {
    var tr = (d.tratte || []).map(function (t) {
      return { type: "Feature", properties: { i: t.i, g: t.g, l: t.l || 0 }, geometry: multi(t.linee || []) };
    });
    var osm = [];
    [[d.piste, false], [d.corsie, true]].forEach(function (x) {
      (x[0] || []).forEach(function (l, i) {
        if (l && l.length > 1) osm.push({ type: "Feature", properties: { c: x[1], i: i }, geometry: { type: "LineString", coordinates: l } });
      });
    });
    S.map.getSource("bp-tratte").setData({ type: "FeatureCollection", features: tr });
    S.map.getSource("bp-osm").setData({ type: "FeatureCollection", features: osm });
  }
  function biciplan(d) {
    if (!S) return;
    if (!S.map || !S.map.getLayer("bp-grab")) {
      // prima dell'avvio (link #3d/ciclabili) si tiene l'ultimo stato, intero
      if (!S.avviata) S.bpAttesa = d ? Object.assign(S.bpAttesa || {}, d) : null;
      return;
    }
    var B = S.bp = S.bp || { linee: null, acceso: {}, sel: false, via: false };
    if (!d) { bpPulisci(); return; }
    if (d.linee && d.linee !== B.linee) { B.linee = d.linee; bpCaricaLinee(d.linee); }
    if (d.acceso) B.acceso = Object.assign({}, d.acceso);
    if ("sel" in d) {
      var fs = [];
      (d.sel || []).forEach(function (p) {
        if (p && p.linee && p.linee.length) fs.push({ type: "Feature", geometry: multi(p.linee),
          properties: { colore: p.colore || BP.fatte, corsia: !!p.corsia, puntini: !!p.puntini } });
      });
      S.map.getSource("bp-sel").setData({ type: "FeatureCollection", features: fs });
      B.sel = fs.length > 0;
    }
    if ("via" in d) {
      var vl = (d.via || []).filter(function (l) { return l && l.length > 1; });
      S.map.getSource("bp-via").setData(vl.length ? { type: "Feature", properties: {}, geometry: multi(vl) } : { type: "FeatureCollection", features: [] });
      B.via = vl.length > 0;
    }
    bpStile();
    if (d.inquadra && lenteCicl()) bpInquadra(d.inquadra);
  }
  // La camera della lente sul riquadro; seFuori: solo se il riquadro esce dallo spazio libero.
  function bpInquadra(q) {
    var b = q.box;
    if (!b || !isFinite(b[0])) return;
    if (q.seFuori) {
      var pad = paddingLente(), W = S.el.clientWidth, H = S.el.clientHeight, fuori = false;
      [[b[0], b[1]], [b[0], b[3]], [b[2], b[1]], [b[2], b[3]]].forEach(function (c) {
        var p = S.map.project(c);
        if (p.x < pad.left - 16 || p.x > W - pad.right + 16 || p.y < pad.top - 16 || p.y > H - pad.bottom + 16) fuori = true;
      });
      if (!fuori) return;
    }
    // almeno ~200 m di lato: una tratta corta non porta la camera a zoom 18
    var mx = Math.max(0, 0.0024 - (b[2] - b[0])) / 2, my = Math.max(0, 0.0018 - (b[3] - b[1])) / 2;
    S.lenteBox = [b[0] - mx, b[1] - my, b[2] + mx, b[3] + my];
    S.lenteZoomMax = q.zoomMax || null;
    inquadraLente(S.opt.riduciMovimento ? 0 : 900);
  }
  // La tratta (o la linea di OSM) piu' vicina al punto, entro BP.toll px; prima le tratte
  // del Biciplan, poi OSM, come la 2D (canvas delle tratte, poi bpOsmVicino).
  function bpColpo(pt) {
    if (!lenteCicl() || !S.map.getLayer("bp-tocco")) return null;
    var t = BP.toll, box = [[pt.x - t, pt.y - t], [pt.x + t, pt.y + t]];
    function vicino(layer) {
      if (S.map.getLayoutProperty(layer, "visibility") !== "visible") return null;
      var meglio = null, dMin = t;
      S.map.queryRenderedFeatures(box, { layers: [layer] }).forEach(function (f) {
        var g = f.geometry, ll = g.type === "LineString" ? [g.coordinates] : (g.type === "MultiLineString" ? g.coordinates : []);
        ll.forEach(function (l) {
          var a = S.map.project(l[0]);
          for (var i = 1; i < l.length; i++) {
            var b = S.map.project(l[i]), d = distSeg(pt, a, b);
            if (d <= dMin) { dMin = d; meglio = f; }
            a = b;
          }
        });
      });
      return meglio;
    }
    var f = vicino("bp-tocco");
    if (f) return { tratta: f.properties.i };
    f = vicino("bp-tocco-osm");
    return f ? { osm: { c: !!f.properties.c, i: f.properties.i } } : null;
  }
  function distSeg(p, a, b) {
    var dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    var u = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    var x = a.x + u * dx - p.x, y = a.y + u * dy - p.y;
    return Math.sqrt(x * x + y * y);
  }

  // ---------- Acqua nella lente ----------
  // La lente Acqua della 2D (blocco "Lente Acqua" del template) e' l'unica fonte: qui arrivano i
  // punti una volta (Vista3D.acqua, punti), i filtri, i punti accesi della scheda (con la posizione
  // di Vicino a te) e la camera. Sopra edifici e nomi, coi colori della 2D.
  function lenteAcqua() { return !!(S && S.lente && S.lente.nome === "acqua"); }
  // il rombo della casa dell'acqua, come .aq-m-casa della 2D
  function aqRombo() {
    if (S.map.hasImage("aq-casa")) return;
    var pr = Math.min(window.devicePixelRatio || 1, 2), lato = 24, px = Math.round(lato * pr);
    var cv = document.createElement("canvas");
    cv.width = px; cv.height = px;
    var x = cv.getContext("2d");
    x.scale(px / lato, px / lato);
    var rombo = function (r) { x.beginPath(); x.moveTo(12, 12 - r); x.lineTo(12 + r, 12); x.lineTo(12, 12 + r); x.lineTo(12 - r, 12); x.closePath(); };
    rombo(11); x.fillStyle = AQ.casa; x.fill();
    rombo(9.6); x.fillStyle = "#FFFFFF"; x.fill();
    rombo(7); x.fillStyle = AQ.casa; x.fill();
    S.map.addImage("aq-casa", x.getImageData(0, 0, px, px), { pixelRatio: px / lato });
  }
  function aqAggiungiStrati(add) {
    var map = S.map, nasc = { visibility: "none" };
    map.addSource("aq-punti", { type: "geojson", data: fcVuota() });
    map.addSource("aq-sel", { type: "geojson", data: fcVuota() });
    aqRombo();
    // i raggi della 2D (aqRaggio) a uno zoom in meno (tessere da 512 px)
    var raggi = [[10, 1.6], [11, 2.2], [12, 2.8], [13, 3.4], [14, 4.2], [15, 5], [16, 6], [18, 7]];
    var raggio = function (piu) { var e = ["interpolate", ["linear"], ["zoom"]]; raggi.forEach(function (x) { e.push(x[0], x[1] + piu); }); return e; };
    add({ id: "aq-altre", type: "circle", source: "aq-punti", filter: ["==", ["get", "g"], 1], layout: nasc,
      paint: { "circle-radius": raggio(0.6), "circle-color": "#FFFFFF", "circle-stroke-color": AQ.blu,
               "circle-stroke-width": ["step", ["zoom"], 1.5, 13, 2.2] } });
    add({ id: "aq-nasoni", type: "circle", source: "aq-punti", filter: ["==", ["get", "g"], 0], layout: nasc,
      paint: { "circle-radius": raggio(0), "circle-color": AQ.blu, "circle-stroke-color": "#FFFFFF",
               "circle-stroke-width": ["step", ["zoom"], 0.6, 13, 1.2] } });
    add({ id: "aq-case", type: "symbol", source: "aq-punti", filter: ["==", ["get", "g"], 2],
      layout: { visibility: "none", "icon-image": "aq-casa", "icon-allow-overlap": true, "icon-ignore-placement": true,
                "icon-size": ["interpolate", ["linear"], ["zoom"], 10, 0.45, 12, 0.6, 14, 0.8, 16, 0.95] } });
    add({ id: "aq-sel", type: "circle", source: "aq-sel", filter: ["==", ["get", "t"], "p"], layout: nasc,
      paint: { "circle-radius": 9, "circle-color": "rgba(255,255,255,0)", "circle-stroke-width": 3, "circle-stroke-color": S.opt.amaranto } });
    add({ id: "aq-pos", type: "circle", source: "aq-sel", filter: ["==", ["get", "t"], "pos"], layout: nasc,
      paint: { "circle-radius": 6.5, "circle-color": AQ.pos, "circle-stroke-width": 3, "circle-stroke-color": "#FFFFFF" } });
  }
  var AQ_STRATI = [["aq-altre", "altre"], ["aq-nasoni", "nasoni"], ["aq-case", "casette"], ["aq-sel", null], ["aq-pos", null]];
  function aqStile() {
    var map = S.map;
    if (!map || !map.getLayer("aq-nasoni")) return;
    var su = lenteAcqua(), f = (S.aq && S.aq.filtri) || {};
    AQ_STRATI.forEach(function (x) { map.setLayoutProperty(x[0], "visibility", su && (x[1] === null || f[x[1]]) ? "visible" : "none"); });
  }
  // uscendo dalla lente: via i punti accesi (i punti restano per un ritorno)
  function aqPulisci() {
    if (!S.map || !S.map.getSource("aq-sel")) return;
    S.map.getSource("aq-sel").setData(fcVuota());
    if (S.aq) S.aq.sel = null;
    aqStile();
  }
  function acqua(d) {
    if (!S) return;
    if (!S.map || !S.map.getLayer("aq-nasoni")) {
      // prima dell'avvio (link #3d/acqua) si tiene l'ultimo stato, intero
      if (!S.avviata) S.aqAttesa = d ? Object.assign(S.aqAttesa || {}, d) : null;
      return;
    }
    var A = S.aq = S.aq || { punti: null, filtri: { nasoni: true, altre: true, casette: true }, sel: null };
    if (!d) { aqPulisci(); return; }
    if (d.punti && d.punti !== A.punti) {
      A.punti = d.punti;
      S.map.getSource("aq-punti").setData({ type: "FeatureCollection", features: d.punti.filter(function (p) { return p && isFinite(p.lon) && isFinite(p.lat); }).map(function (p) {
        return { type: "Feature", properties: { k: String(p.k), g: +p.g }, geometry: { type: "Point", coordinates: [+p.lon, +p.lat] } };
      }) });
    }
    if (d.filtri) A.filtri = Object.assign({}, d.filtri);
    if ("sel" in d) {
      var fs = [], s = d.sel || {};
      (s.punti || []).forEach(function (q) { var c = tpPunto(q); if (c) fs.push({ type: "Feature", properties: { t: "p" }, geometry: { type: "Point", coordinates: c } }); });
      var c = tpPunto(s.pos);
      if (c) fs.push({ type: "Feature", properties: { t: "pos" }, geometry: { type: "Point", coordinates: c } });
      S.map.getSource("aq-sel").setData({ type: "FeatureCollection", features: fs });
      A.sel = fs.length ? fs.length : null;
    }
    aqStile();
    if (d.inquadra && lenteAcqua()) tpInquadra(d.inquadra);
  }
  // Il punto acceso piu' vicino al tocco, entro AQ.toll px (la casa dell'acqua a parita'), o null:
  // la sua chiave, come aqPuntoVicino della 2D.
  function aqColpo(pt) {
    if (!lenteAcqua() || !S.map.getLayer("aq-nasoni")) return null;
    var t = AQ.toll * (S.opt.mobile ? 1.5 : 1), box = [[pt.x - t, pt.y - t], [pt.x + t, pt.y + t]];
    var layers = ["aq-case", "aq-altre", "aq-nasoni"].filter(function (id) { return S.map.getLayoutProperty(id, "visibility") === "visible"; });
    if (!layers.length) return null;
    var meglio = null, dMin = t * t;
    S.map.queryRenderedFeatures(box, { layers: layers }).forEach(function (f) {
      var q = S.map.project(f.geometry.coordinates), dx = q.x - pt.x, dy = q.y - pt.y, dd = dx * dx + dy * dy;
      if (dd < dMin || (dd === dMin && f.properties.g === 2)) { dMin = dd; meglio = f; }
    });
    return meglio ? String(meglio.properties.k) : null;
  }

  // ---------- Caldo nella lente ----------
  // La lente Caldo della 2D (blocco "Lente Caldo" del template) e' l'unica fonte: qui arrivano i
  // colori delle aree gia' pronti (cambiano con Caldo | Verde), l'area scelta e la camera. A terra
  // sotto edifici e nomi, con le forme delle aree della 3D, come la Copertura dei Trasporti.
  var CV_STRATI = ["cv-fill", "cv-linea", "cv-scelta"];
  function lenteCaldo() { return !!(S && S.lente && S.lente.nome === "caldo"); }
  function cvAggiungiStrati(add) {
    S.map.addSource("cv-aree", { type: "geojson", data: fcVuota() });
    // le zone funzionali sotto quartieri e rioni (fill-sort-key), come la 2D
    add({ id: "cv-fill", type: "fill", source: "cv-aree", layout: { visibility: "none", "fill-sort-key": ["get", "ordine"] },
      paint: { "fill-color": ["get", "c"], "fill-opacity": ["get", "op"], "fill-antialias": false } });
    add({ id: "cv-linea", type: "line", source: "cv-aree", layout: { visibility: "none", "line-join": "round" },
      paint: { "line-color": "#FFFFFF", "line-width": 0.8 } });
    add({ id: "cv-scelta", type: "line", source: "cv-aree", filter: ["==", ["get", "codice"], ""], layout: { visibility: "none", "line-join": "round" },
      paint: { "line-color": TP.scelta, "line-width": 2.6 } });
  }
  function cvStile() {
    var map = S.map;
    if (!map || !map.getLayer("cv-fill")) return;
    CV_STRATI.forEach(function (id) { map.setLayoutProperty(id, "visibility", lenteCaldo() ? "visible" : "none"); });
  }
  // uscendo dalla lente: via l'area scelta (i colori restano per un ritorno)
  function cvPulisci() {
    if (!S.map || !S.map.getLayer("cv-scelta")) return;
    S.map.setFilter("cv-scelta", ["==", ["get", "codice"], ""]);
    cvStile();
  }
  function caldo(d) {
    if (!S) return;
    if (!S.map || !S.map.getLayer("cv-fill")) {
      // prima dell'avvio (link #3d/caldo) si tiene l'ultimo stato, intero
      if (!S.avviata) S.cvAttesa = d ? Object.assign(S.cvAttesa || {}, d) : null;
      return;
    }
    if (!d) { cvPulisci(); return; }
    if (d.aree && d.aree !== S.cvAree) {
      S.cvAree = d.aree;
      var fs = [];
      Object.keys(d.aree).forEach(function (k) {
        var e = cache.byCode[k], a = d.aree[k];
        if (e && a) fs.push({ type: "Feature", geometry: e.g, properties: { codice: k, c: a.c, op: +a.op, ordine: e.p.tipo === "ZONA FUNZIONALE" ? 0 : 1 } });
      });
      S.map.getSource("cv-aree").setData({ type: "FeatureCollection", features: fs });
    }
    if ("scelta" in d) S.map.setFilter("cv-scelta", ["==", ["get", "codice"], d.scelta ? String(d.scelta) : ""]);
    cvStile();
    if (d.inquadra && lenteCaldo()) tpInquadra(d.inquadra);
  }

  // ---------- Trasporti nella lente ----------
  // La lente Trasporti della 2D (blocchi tp* e vv* del template) e' l'unica fonte: qui arrivano
  // rete, filtri, vista, Copertura, linea accesa, fermata, arrivi e Vicino a te gia' pronti
  // (Vista3D.trasporti, vedi in testa) e i mezzi dal vivo come una funzione da chiamare a ogni
  // fotogramma (Vista3D.mezzi). Come Ciclabili: sorgenti e strati nascono in aggiungiLayer, i dati
  // arrivano una volta, filtri e selezioni cambiano visibilita', filtri e opacita' (mai i dati della
  // rete). Tutto a terra sotto edifici e nomi, coi colori e i pesi della 2D; gli edifici nella lente
  // si schiariscono (TP.edifici) perche' bus e tram non spariscano dietro i palazzi. I mezzi sono uno
  // strato WebGL (creaMezzi, sotto). Gli zoom delle soglie sono quelli della 2D, presi alla lettera.
  var TP_STRATI = ["tp-cop-fill", "tp-cop-linea", "tp-cop-scelta", "tp-nott", "tp-cotral", "tp-bus", "tp-tram", "tp-treno",
    "tp-treno-st", "tp-metro-alone", "tp-metro", "tp-vicino-cerchio", "tp-vicino-bordo", "tp-fermate-st", "tp-fermate-f",
    "tp-accesa-alone", "tp-accesa", "tp-accesa-tratt", "tp-accesa-fermate", "tp-fermata", "tp-vicino-punto", "tp-vicino-num"];
  // le linee toccabili (i tipi accesi: le altre sono a visibility none)
  var TP_LINEE = ["tp-nott", "tp-cotral", "tp-bus", "tp-tram", "tp-treno", "tp-treno-st", "tp-metro"];
  var TP_MOMENTANEI = ["accesa", "fermata", "arrivo", "vicino", "inquadra"];
  function lenteTrasp() { return !!(S && S.lente && S.lente.nome === "trasporti"); }
  function opEdifici() { return lenteTrasp() || lenteCaldo() ? TP.edifici : S.edificiOp; }
  function fcVuota() { return { type: "FeatureCollection", features: [] }; }
  function tpPunto(q) { return q && isFinite(q[0]) && isFinite(q[1]) ? [+q[0], +q[1]] : null; }
  function tpChiave(lon, lat) { return (+lon).toFixed(6) + "," + (+lat).toFixed(6); }
  // tpPeso della 2D: spessore per 1 / 1,4 / 1,9 / 2,3 da zoom 13, 15, 16 della 2D (12, 14, 15 qui);
  // opacita' +0,15 da 13 (12 qui)
  function tpLargo(w) { return ["step", ["zoom"], w, 12, w * 1.4, 14, w * 1.9, 15, w * 2.3]; }
  function tpOpac(p, k) { return ["step", ["zoom"], p * k, 12, Math.min(1, p + 0.15) * k]; }
  // vvRaggio della 2D (soglie 11, 12, 13: qui 10, 11, 12): i puntini dei mezzi
  function tpRaggio(z) { return z < 10 ? 1.7 : z < 11 ? 2.2 : z < 12 ? 2.8 : 3.4; }
  function tpNuovo() {
    return { rete: null, attivi: { metro: true, tram: true, bus: true, cotral: true, treno: true }, vista: "rete",
             aree: null, cop: false, accesa: null, fermata: null, arrivo: null, vicino: null, fotogramma: null,
             perPunto: {}, nLinee: 0, nFermate: 0, filtro: "" };
  }

  // Sorgenti e strati, nell'ordine di disegno della 2D: Copertura, notturne, Cotral, bus, tram,
  // treni, metro col bordo bianco; il cerchio di Vicino a te; le fermate (tpDisegnaFermate: cerchi
  // bianchi bordati, i raggi della 2D meno meta' bordo, perche' qui il bordo sta fuori, alle soglie
  // della 2D meno uno, come per tutti gli zoom della lente); la linea
  // accesa (tpAccendiLinea); l'anello della fermata e il punto blu; i mezzi. I cerchi restano
  // rivolti allo schermo, come i circleMarker della 2D.
  function tpAggiungiStrati(add) {
    var map = S.map, nasc = function (x) { return Object.assign({ visibility: "none" }, x || {}); };
    var tondo = function () { return nasc({ "line-cap": "round", "line-join": "round" }); };
    ["tp-rete", "tp-fermate", "tp-cop", "tp-accesa", "tp-accesa-fermate", "tp-fermata", "tp-vicino"].forEach(function (id) {
      map.addSource(id, { type: "geojson", data: fcVuota() });
    });
    // Copertura: le zone funzionali sotto quartieri e rioni (fill-sort-key), come la 2D
    add({ id: "tp-cop-fill", type: "fill", source: "tp-cop", layout: nasc({ "fill-sort-key": ["get", "ordine"] }),
      paint: { "fill-color": ["get", "c"], "fill-opacity": ["get", "op"], "fill-antialias": false } });
    add({ id: "tp-cop-linea", type: "line", source: "tp-cop", layout: nasc({ "line-join": "round" }),
      paint: { "line-color": "#FFFFFF", "line-width": 0.8 } });
    add({ id: "tp-cop-scelta", type: "line", source: "tp-cop", filter: ["==", ["get", "codice"], ""], layout: nasc({ "line-join": "round" }),
      paint: { "line-color": TP.scelta, "line-width": 2.6 } });
    ["nott", "cotral", "bus", "tram"].forEach(function (k) {
      add({ id: "tp-" + k, type: "line", source: "tp-rete", filter: ["==", ["get", "k"], k], layout: tondo(),
        paint: { "line-color": TP.colore[k], "line-width": tpLargo(TP.peso[k][0]), "line-opacity": tpOpac(TP.peso[k][1], 1) } });
    });
    // treni: il colore della linea, le spente tratteggiate ("4 5" della 2D, in larghezze di linea)
    add({ id: "tp-treno", type: "line", source: "tp-rete", filter: ["all", ["==", ["get", "k"], "treno"], ["!", ["get", "st"]]], layout: tondo(),
      paint: { "line-color": ["get", "colore"], "line-width": 2.6, "line-opacity": 0.95 } });
    add({ id: "tp-treno-st", type: "line", source: "tp-rete", filter: ["all", ["==", ["get", "k"], "treno"], ["get", "st"]], layout: nasc({ "line-join": "round" }),
      paint: { "line-color": ["get", "colore"], "line-width": 2.6, "line-opacity": 0.6, "line-dasharray": [4 / 2.6, 5 / 2.6] } });
    add({ id: "tp-metro-alone", type: "line", source: "tp-rete", filter: ["==", ["get", "k"], "metro"], layout: tondo(),
      paint: { "line-color": "#FFFFFF", "line-width": 6.5, "line-opacity": 0.9 } });
    add({ id: "tp-metro", type: "line", source: "tp-rete", filter: ["==", ["get", "k"], "metro"], layout: tondo(),
      paint: { "line-color": ["get", "colore"], "line-width": 4, "line-opacity": 1 } });
    add({ id: "tp-vicino-cerchio", type: "fill", source: "tp-vicino", filter: ["==", ["get", "t"], "c"], layout: nasc(),
      paint: { "fill-color": TP.vicino, "fill-opacity": 0.07 } });
    add({ id: "tp-vicino-bordo", type: "line", source: "tp-vicino", filter: ["==", ["get", "t"], "c"], layout: nasc(),
      paint: { "line-color": TP.vicino, "line-width": 1.5, "line-opacity": 0.55 } });
    // fermate senza colore (c) del grigio della rete; i tipi accesi col filtro di tpFiltroFermate
    var bordoF = ["coalesce", ["get", "c"], ["match", ["get", "lv"], 0, TP.colore.treno, TP.colore.bus]];
    add({ id: "tp-fermate-st", type: "circle", source: "tp-fermate", minzoom: TP.zoomStazioni, filter: ["==", ["get", "lv"], 0], layout: nasc(),
      paint: { "circle-radius": ["step", ["zoom"], 2.6, 12, 3.3, 14, 4.3], "circle-color": "#FFFFFF",
               "circle-stroke-width": ["step", ["zoom"], 2, 12, 2.6], "circle-stroke-color": bordoF } });
    add({ id: "tp-fermate-f", type: "circle", source: "tp-fermate", minzoom: TP.zoomFermate, filter: ["==", ["get", "lv"], 1], layout: nasc(),
      paint: { "circle-radius": ["step", ["zoom"], 2.25, 15, 3.05], "circle-color": "#FFFFFF", "circle-stroke-width": 1.5, "circle-stroke-color": bordoF } });
    add({ id: "tp-accesa-alone", type: "line", source: "tp-accesa", layout: tondo(),
      paint: { "line-color": "#FFFFFF", "line-width": 9, "line-opacity": 1 } });
    add({ id: "tp-accesa", type: "line", source: "tp-accesa", filter: ["!", ["get", "t"]], layout: tondo(),
      paint: { "line-color": ["get", "colore"], "line-width": 5, "line-opacity": 1 } });
    add({ id: "tp-accesa-tratt", type: "line", source: "tp-accesa", filter: ["get", "t"], layout: nasc({ "line-join": "round" }),
      paint: { "line-color": ["get", "colore"], "line-width": 5, "line-opacity": 1, "line-dasharray": [1.2, 1.2] } });
    // capolinea sopra le altre fermate (circle-sort-key)
    add({ id: "tp-accesa-fermate", type: "circle", source: "tp-accesa-fermate", layout: nasc({ "circle-sort-key": ["get", "capo"] }),
      paint: { "circle-radius": ["case", ["==", ["get", "capo"], 1], 4.9, 2.8], "circle-color": "#FFFFFF",
               "circle-stroke-width": ["case", ["==", ["get", "capo"], 1], 3.2, 2], "circle-stroke-color": TP.mezzo.colore[0] } });
    add({ id: "tp-fermata", type: "circle", source: "tp-fermata", layout: nasc(),
      paint: { "circle-radius": 9.5, "circle-color": "#FFFFFF", "circle-opacity": 0.6, "circle-stroke-width": 3, "circle-stroke-color": S.opt.amaranto } });
    add({ id: "tp-vicino-punto", type: "circle", source: "tp-vicino", filter: ["==", ["get", "t"], "p"], layout: nasc(),
      paint: { "circle-radius": 5.5, "circle-color": TP.vicino, "circle-stroke-width": 3, "circle-stroke-color": "#FFFFFF" } });
    // i mezzi: strato 3d sotto gli edifici (vedi creaMezzi)
    S.mz = creaMezzi();
    add(S.mz.strato);
    // fotogramma della 2D (il riquadro del mezzo) dopo ogni disegno; a pagina che torna visibile
    // un fotogramma per riprendere i mezzi (a pagina nascosta non se ne chiedono)
    var mio = S;
    map.on("render", function () {
      if (S !== mio || !S.tp || !S.tp.fotogramma || !lenteTrasp()) return;
      try { S.tp.fotogramma(); } catch (e) { if (window.console) console.error(e); }
    });
    S.tpVis = function () { if (S === mio && !document.hidden && S.map) S.map.triggerRepaint(); };
    document.addEventListener("visibilitychange", S.tpVis);
  }
  // Sopra tutto: i numeri di Vicino a te (immagini disegnate al volo, tpNumero) e le sigle dei mezzi.
  function tpAggiungiSopra() {
    var map = S.map;
    map.addLayer({ id: "tp-vicino-num", type: "symbol", source: "tp-vicino", filter: ["==", ["get", "t"], "n"],
      layout: { visibility: "none", "icon-image": ["concat", "tp-num-", ["to-string", ["get", "n"]]], "icon-allow-overlap": true,
                "icon-ignore-placement": true, "symbol-sort-key": ["-", 0, ["get", "n"]] } });
    map.addLayer(S.mz.sigle);
  }
  // Il bollino numerato di Vicino a te: bianco, bordo e cifra amaranto (le fermate di tpApriVicino).
  function tpNumero(n) {
    var id = "tp-num-" + n;
    if (S.map.hasImage(id)) return;
    var pr = Math.min(window.devicePixelRatio || 1, 2), lato = 22, px = Math.round(lato * pr);
    var cv = document.createElement("canvas");
    cv.width = px; cv.height = px;
    var x = cv.getContext("2d");
    x.scale(px / lato, px / lato);
    x.beginPath(); x.arc(11, 11, 9.4, 0, 6.2832);
    x.fillStyle = "#FFFFFF"; x.fill();
    x.lineWidth = 2.5; x.strokeStyle = S.opt.amaranto; x.stroke();
    x.font = "800 12px Montserrat, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
    x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = S.opt.amaranto;
    x.fillText(String(n), 11, 11.5);
    S.map.addImage(id, x.getImageData(0, 0, px, px), { pixelRatio: px / lato });
  }
  // Il filtro delle fermate coi tipi accesi: il bit b di m (TP.bit) e' floor(m / b) % 2. Senza m
  // (contratto: { i, lon, lat, lv }) la fermata vale per tutti i tipi.
  function tpFiltroFermate(att) {
    var bits = [], m = ["coalesce", ["get", "m"], 31];
    Object.keys(TP.bit).forEach(function (k) { if (att[k]) bits.push(TP.bit[k]); });
    var tipo = bits.length ? ["any"].concat(bits.map(function (b) { return ["==", ["%", ["floor", ["/", m, b]], 2], 1]; })) : false;
    return { chiave: bits.join(","), st: ["all", ["==", ["get", "lv"], 0], tipo], f: ["all", ["==", ["get", "lv"], 1], tipo] };
  }
  // Visibilita', opacita' e filtri secondo lente, vista, filtri e linea accesa: una volta per
  // cambio, mai a ogni fotogramma (come bpStile).
  function tpStile() {
    var map = S.map;
    if (!map || !map.getLayer("tp-metro")) return;
    var T = S.tp || (S.tp = tpNuovo()), su = lenteTrasp(), cop = su && T.vista === "copertura", rete = su && !cop;
    var att = T.attivi, k = T.accesa ? TP.attenua : 1;
    var vis = function (id, v) { map.setLayoutProperty(id, "visibility", v ? "visible" : "none"); };
    ["nott", "cotral", "bus", "tram"].forEach(function (t) {
      vis("tp-" + t, rete && !!att[t === "nott" ? "bus" : t]);
      map.setPaintProperty("tp-" + t, "line-opacity", tpOpac(TP.peso[t][1], k));
    });
    vis("tp-treno", rete && !!att.treno); vis("tp-treno-st", rete && !!att.treno);
    map.setPaintProperty("tp-treno", "line-opacity", 0.95 * k);
    map.setPaintProperty("tp-treno-st", "line-opacity", 0.6 * k);
    // in Copertura la metro resta, piu' sottile, sopra le aree (metroCop della 2D)
    var metro = cop || (rete && !!att.metro), km = cop ? 1 : k;
    vis("tp-metro-alone", metro); vis("tp-metro", metro);
    map.setPaintProperty("tp-metro-alone", "line-width", cop ? 5 : 6.5);
    map.setPaintProperty("tp-metro", "line-width", cop ? 3 : 4);
    map.setPaintProperty("tp-metro-alone", "line-opacity", 0.9 * km);
    map.setPaintProperty("tp-metro", "line-opacity", km);
    ["tp-cop-fill", "tp-cop-linea", "tp-cop-scelta"].forEach(function (id) { vis(id, cop && T.cop); });
    // le fermate dei tipi accesi; con una linea accesa restano solo le sue (tp-accesa-fermate)
    var f = tpFiltroFermate(att);
    if (f.chiave !== T.filtro) { T.filtro = f.chiave; map.setFilter("tp-fermate-st", f.st); map.setFilter("tp-fermate-f", f.f); }
    vis("tp-fermate-st", rete && !T.accesa); vis("tp-fermate-f", rete && !T.accesa);
    ["tp-accesa-alone", "tp-accesa", "tp-accesa-tratt", "tp-accesa-fermate"].forEach(function (id) { vis(id, su && !!T.accesa); });
    vis("tp-fermata", su && !!T.fermata);
    ["tp-vicino-cerchio", "tp-vicino-bordo", "tp-vicino-punto", "tp-vicino-num"].forEach(function (id) { vis(id, su && !!T.vicino); });
    // edifici piu' chiari solo qui (con la base ancora coperta ci pensa scopriBase)
    var eo = opEdifici();
    if (!S.copri && eo != null && S.tpEdifici !== eo && map.getLayer(EDIFICI)) { map.setPaintProperty(EDIFICI, "fill-extrusion-opacity", eo); S.tpEdifici = eo; }
    map.triggerRepaint();
  }
  // uscendo dalla lente (o con trasporti(null)): via selezioni e disegni momentanei, la rete resta
  function tpPulisci() {
    if (!S.map || !S.map.getSource("tp-accesa")) return;
    var T = S.tp;
    if (T) { T.accesa = null; T.fermata = null; T.arrivo = null; T.vicino = null; T.inquadraAttesa = null; }
    ["tp-accesa", "tp-accesa-fermate", "tp-fermata", "tp-vicino"].forEach(bpVuota);
    S.lenteBox = null; S.lenteZoomMax = null; S.tpCam = null;
    tpStile();
  }
  // La rete, una volta: una feature per linea, un punto per fermata. Le fermate si ritrovano anche
  // dalla posizione (perPunto), per il tocco sulle fermate della linea accesa che arrivano senza i.
  function tpCaricaRete(r) {
    var T = S.tp, fs = [], fe = [], pp = {};
    T.rete = r;
    (r.linee || []).forEach(function (l) {
      var ll = l && l.linee ? l.linee.filter(function (x) { return x && x.length > 1; }) : [];
      if (!ll.length) return;
      fs.push({ type: "Feature", properties: { i: l.i, k: l.k, colore: l.colore || TP.colore[l.k] || TP.colore.bus, st: !!l.st }, geometry: multi(ll) });
    });
    (r.fermate || []).forEach(function (f) {
      var q = f ? tpPunto([f.lon, f.lat]) : null;
      if (!q) return;
      var p = { i: f.i, lv: f.lv === 0 ? 0 : 1 };
      if (f.c) p.c = f.c;
      if (isFinite(f.m)) p.m = +f.m;
      fe.push({ type: "Feature", properties: p, geometry: { type: "Point", coordinates: q } });
      pp[tpChiave(q[0], q[1])] = f.i;
    });
    S.map.getSource("tp-rete").setData({ type: "FeatureCollection", features: fs });
    S.map.getSource("tp-fermate").setData({ type: "FeatureCollection", features: fe });
    T.perPunto = pp; T.nLinee = fs.length; T.nFermate = fe.length;
  }
  // La Copertura: le forme delle aree della 3D (cache.byCode), il colore e l'opacita' della 2D
  // (tpStileArea); le aree si ricaricano solo con un oggetto nuovo, la scelta e' un filtro.
  function tpCopertura(c) {
    var T = S.tp;
    if (!c) { T.aree = null; T.cop = false; bpVuota("tp-cop"); return; }
    if (c.aree && c.aree !== T.aree) {
      T.aree = c.aree;
      var fs = [];
      Object.keys(c.aree).forEach(function (k) {
        var e = cache.byCode[k], a = c.aree[k];
        if (!e || !a) return;
        fs.push({ type: "Feature", geometry: e.g,
          properties: { codice: k, c: a.c || "#F3F1EF", op: isFinite(a.op) ? +a.op : 0.35, ordine: e.p.tipo === "ZONA FUNZIONALE" ? 0 : 1 } });
      });
      S.map.getSource("tp-cop").setData({ type: "FeatureCollection", features: fs });
    }
    if ("scelta" in c) S.map.setFilter("tp-cop-scelta", ["==", ["get", "codice"], c.scelta ? String(c.scelta) : ""]);
    T.cop = !!T.aree;
  }
  // La linea accesa (tpAccendiLinea): alone bianco e colore (tratteggio se spenta), fermate bianche
  // bordate di coloreSigla, capolinea piu' grandi; il resto si attenua in tpStile.
  function tpAccesa(a) {
    var T = S.tp, ll = a && a.linee ? a.linee.filter(function (l) { return l && l.length > 1; }) : [], fe = [];
    if (a) (a.fermate || []).forEach(function (f) {
      var q = f ? tpPunto([f.lon, f.lat]) : null;
      if (!q) return;
      var i = f.i != null ? f.i : T.perPunto[tpChiave(q[0], q[1])], p = { capo: f.capo ? 1 : 0 };
      if (i != null) p.i = i;
      fe.push({ type: "Feature", properties: p, geometry: { type: "Point", coordinates: q } });
    });
    if (!a || (!ll.length && !fe.length)) { T.accesa = null; bpVuota("tp-accesa"); bpVuota("tp-accesa-fermate"); return; }
    var col = a.colore || TP.mezzo.colore[0];
    S.map.getSource("tp-accesa").setData(ll.length ? { type: "Feature", properties: { colore: col, t: !!a.tratteggio }, geometry: multi(ll) } : fcVuota());
    S.map.getSource("tp-accesa-fermate").setData({ type: "FeatureCollection", features: fe });
    S.map.setPaintProperty("tp-accesa-fermate", "circle-stroke-color", a.coloreSigla || col);
    T.accesa = { linee: ll.length, fermate: fe.length };
  }
  // Vicino a te: il punto blu, il cerchio di raggio metri a terra, le fermate numerate 1..n.
  function tpVicino(v) {
    var T = S.tp, p = v ? tpPunto(v.punto) : null;
    if (!p) { T.vicino = null; bpVuota("tp-vicino"); return; }
    var r = v.raggio > 0 ? +v.raggio : 800, kx = 111320 * Math.cos(p[1] * Math.PI / 180), ky = 110540, anello = [];
    for (var a = 0; a <= 64; a++) { var t = a / 64 * 2 * Math.PI; anello.push([p[0] + Math.cos(t) * r / kx, p[1] + Math.sin(t) * r / ky]); }
    var fs = [{ type: "Feature", properties: { t: "c" }, geometry: { type: "Polygon", coordinates: [anello] } },
              { type: "Feature", properties: { t: "p" }, geometry: { type: "Point", coordinates: p } }];
    (v.fermate || []).forEach(function (q, i) {
      var f = tpPunto(q);
      if (!f) return;
      tpNumero(i + 1);
      fs.push({ type: "Feature", properties: { t: "n", n: i + 1 }, geometry: { type: "Point", coordinates: f } });
    });
    S.map.getSource("tp-vicino").setData({ type: "FeatureCollection", features: fs });
    T.vicino = { punto: p, n: fs.length - 2 };
  }
  // La camera della lente, sempre inclinata a TP.pitch (telefono compreso), nord in alto, nello
  // spazio lasciato libero dalla 2D (paddingLente: pannello, foglio).
  //   { box, zoomMax }          tutto il riquadro (inquadraLente, con l'inclinazione di Trasporti)
  //   { box, zoomMax, seFuori } ("tieni") solo se il riquadro esce dallo spazio libero, e allora
  //                             si sposta solo il centro: lo zoom resta, la camera non si allontana
  //   { centro, zoom }          il punto al centro dello spazio libero, a max(zoom attuale, zoom):
  //                             mai indietro
  function tpInquadra(q) {
    var c = q && q.centro ? tpPunto(q.centro) : null;
    if (c) {
      var z = Math.min(S.map.getMaxZoom(), Math.max(S.map.getZoom(), isFinite(q.zoom) ? +q.zoom : 17));
      tpVolaSu(c, z, S.opt.riduciMovimento ? 0 : 900);
      return;
    }
    var b = q && q.box;
    if (!b || !isFinite(b[0])) return;
    if (q.seFuori) {
      if (!tpFuori(b)) return;
      tpVolaSu([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], S.map.getZoom(), S.opt.riduciMovimento ? 0 : 600, true);
      return;
    }
    bpInquadra(q);
  }
  // true se un angolo del riquadro [ovest, sud, est, nord] esce dallo spazio libero (come bpInquadra)
  function tpFuori(b) {
    var pad = paddingLente(), W = S.el.clientWidth, H = S.el.clientHeight, fuori = false;
    [[b[0], b[1]], [b[0], b[3]], [b[2], b[1]], [b[2], b[3]]].forEach(function (c) {
      var p = S.map.project(c);
      if (p.x < pad.left - 16 || p.x > W - pad.right + 16 || p.y < pad.top - 16 || p.y > H - pad.bottom + 16) fuori = true;
    });
    return fuori;
  }
  // Il centro della camera (inclinata, nord in alto, allo zoom z) che porta il punto ll al centro
  // dello spazio libero: su una copia della camera, come arrivoCamera, in pochi passi (con
  // l'inclinazione lo spostamento a schermo non e' lineare). Niente padding di MapLibre: resterebbe
  // nella camera e sposterebbe le inquadrature di dopo.
  function tpCentroPer(ll, z) {
    var pad = paddingLente(), tr = S.map.transform.clone(), punto = maplibregl.LngLat.convert(ll), centro = punto;
    var fx = (pad.left + tr.width - pad.right) / 2, fy = (pad.top + tr.height - pad.bottom) / 2;
    tr.bearing = 0; tr.pitch = TP.pitch; tr.zoom = z;
    for (var i = 0; i < 4; i++) {
      tr.center = centro;
      var p = tr.locationPoint(punto);
      centro = tr.pointLocation(new maplibregl.Point(tr.width / 2 + (p.x - fx), tr.height / 2 + (p.y - fy)));
    }
    return [centro.lng, centro.lat];
  }
  // la camera su ll a zoom z, inclinata; scivola: solo uno spostamento (easeTo), non un volo. Punto
  // e zoom restano in S.tpCam (al posto di S.lenteBox): a finestra cambiata riquadra li rimette
  // al centro del nuovo spazio libero, senza arretrare.
  function tpVolaSu(ll, z, durata, scivola) {
    var cam = { center: tpCentroPer(ll, z), zoom: z, bearing: 0, pitch: TP.pitch }, mio = S, gen = S.gen;
    S.tpCam = { ll: ll, z: z }; S.lenteBox = null; S.lenteZoomMax = null;
    S.manca.camera = 1; segnaInVolo();
    S.map.once("moveend", function () { if (S === mio && S.gen === gen) segnaPronta("camera"); });
    S.camArrivo = cam;
    if (S.opt.riduciMovimento || !durata) S.map.jumpTo(cam);
    else if (scivola) S.map.easeTo(Object.assign({ duration: durata, essential: true }, cam));
    else S.map.flyTo(Object.assign({ duration: durata, curve: 1.42, essential: true }, cam));
    S.zoomArrivo = S.opt.riduciMovimento || scivola ? null : z;
    // una camera che non si muove non manda moveend
    dopo((durata || 0) + 400, function () { segnaPronta("camera"); });
  }
  function trasporti(d) {
    if (!S) return;
    if (!S.map || !S.map.getLayer("tp-metro")) {
      // prima dell'avvio (link #3d/trasporti) si tiene l'ultimo stato, intero; null toglie solo
      // selezioni e disegni momentanei, la rete resta
      if (!S.avviata) {
        if (d) S.tpAttesa = Object.assign(S.tpAttesa || {}, d);
        else if (S.tpAttesa) TP_MOMENTANEI.forEach(function (k) { delete S.tpAttesa[k]; });
      }
      return;
    }
    var T = S.tp || (S.tp = tpNuovo());
    if (!d) { tpPulisci(); return; }
    if (d.rete && d.rete !== T.rete) tpCaricaRete(d.rete);
    if (d.attivi) Object.keys(T.attivi).forEach(function (k) { if (k in d.attivi) T.attivi[k] = !!d.attivi[k]; });
    if (d.vista) T.vista = d.vista === "copertura" ? "copertura" : "rete";
    if ("copertura" in d) tpCopertura(d.copertura);
    if ("accesa" in d) tpAccesa(d.accesa);
    if ("fermata" in d) {
      var fp = d.fermata ? tpPunto([d.fermata.lon, d.fermata.lat]) : null;
      T.fermata = fp;
      S.map.getSource("tp-fermata").setData(fp ? { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: fp } } : fcVuota());
    }
    if ("arrivo" in d) {
      var ar = null;
      if (Array.isArray(d.arrivo)) { ar = {}; d.arrivo.forEach(function (id) { ar[id] = true; }); }
      T.arrivo = ar;
    }
    if ("vicino" in d) tpVicino(d.vicino);
    if ("fotogramma" in d) T.fotogramma = typeof d.fotogramma === "function" ? d.fotogramma : null;
    tpStile();
    // un'inquadratura arrivata prima della lente (la 2D manda i dati appena aperta la 3D) si tiene
    // per l'ingresso nella lente (tpEntra)
    if (d.inquadra) { if (lenteTrasp()) { T.inquadraAttesa = null; tpInquadra(d.inquadra); } else T.inquadraAttesa = d.inquadra; }
  }
  // Entrando nella lente: l'inquadratura in attesa o, con la camera ancora piatta (3D aperta dalla
  // vista della 2D), la stessa vista inclinata sul posto.
  function tpEntra() {
    if (!lenteTrasp() || !S.map) return;
    var T = S.tp, q = T && T.inquadraAttesa;
    if (T) T.inquadraAttesa = null;
    if (q) { tpInquadra(q); return; }
    if (S.map.getPitch() < 20 && !S.lenteBox) {
      if (S.opt.riduciMovimento) S.map.jumpTo({ pitch: TP.pitch, bearing: 0 });
      else S.map.easeTo({ pitch: TP.pitch, bearing: 0, duration: 700, essential: true });
    }
  }

  // ---------- Caccia ai muri ----------
  // Il gioco della 2D (Vista3D.caccia, vedi in testa): una sorgente sola, gli strati a terra
  // sotto edifici e nomi come la 2D (cmDisegnaMappa: cerchio tratteggiato rosso e giallo,
  // tratteggio nero fra i muri presi, pallini neri, il punto giallo bordato di rosso). Le
  // tessere di Quartieri li coprirebbero: si vedono solo nella 3D piatta, la lente "caccia" o
  // un'altra lente gia' accesa. I tratteggi della 2D sono in px, qui in larghezze di linea.
  var CM = { rosso: "#c8102e", giallo: "#FFD23F", nero: "#1b1b1b" };
  var CM_STRATI = ["cm-zona", "cm-zona-bordo", "cm-percorso", "cm-presi", "cm-punto"];
  function lenteCaccia() { return !!(S && S.lente && S.lente.nome === "caccia"); }
  function cmAggiungiStrati(add) {
    var t = function (v) { return ["==", ["get", "t"], v]; }, nasc = function (x) { return Object.assign({ visibility: "none" }, x || {}); };
    S.map.addSource("cm", { type: "geojson", data: fcVuota() });
    add({ id: "cm-zona", type: "fill", source: "cm", filter: t("zona"), layout: nasc(),
      paint: { "fill-color": CM.giallo, "fill-opacity": 0.22 } });
    add({ id: "cm-zona-bordo", type: "line", source: "cm", filter: t("zona"), layout: nasc({ "line-join": "round" }),
      paint: { "line-color": CM.rosso, "line-width": 3, "line-dasharray": [8 / 3, 6 / 3] } });
    add({ id: "cm-percorso", type: "line", source: "cm", filter: t("percorso"), layout: nasc({ "line-cap": "round", "line-join": "round" }),
      paint: { "line-color": CM.nero, "line-width": 3, "line-dasharray": [2 / 3, 7 / 3] } });
    // i raggi della 2D meno meta' bordo: qui il bordo sta fuori dal cerchio
    add({ id: "cm-presi", type: "circle", source: "cm", filter: t("preso"), layout: nasc(),
      paint: { "circle-radius": 6, "circle-color": CM.nero, "circle-stroke-width": 2, "circle-stroke-color": CM.nero } });
    add({ id: "cm-punto", type: "circle", source: "cm", filter: t("punto"), layout: nasc(),
      paint: { "circle-radius": 9, "circle-color": CM.giallo, "circle-opacity": 0.9, "circle-stroke-width": 4, "circle-stroke-color": CM.rosso } });
  }
  function cmStile() {
    if (!S.map || !S.map.getLayer("cm-punto")) return;
    var vis = S.lente && S.cm ? "visible" : "none";
    CM_STRATI.forEach(function (id) { S.map.setLayoutProperty(id, "visibility", vis); });
  }
  // lo stato della 2D in feature: il cerchio a 64 lati in metri (come tpVicino), il resto in punti e linee
  function cmFeature(d) {
    var fs = [], f = function (t, g) { fs.push({ type: "Feature", properties: { t: t }, geometry: g }); };
    var z = d.zona, c = z ? tpPunto(z.centro) : null;
    if (c && z.raggio > 0) {
      var kx = 111320 * Math.cos(c[1] * Math.PI / 180), ky = 110540, anello = [];
      for (var a = 0; a <= 64; a++) { var u = a / 64 * 2 * Math.PI; anello.push([c[0] + Math.cos(u) * z.raggio / kx, c[1] + Math.sin(u) * z.raggio / ky]); }
      f("zona", { type: "Polygon", coordinates: [anello] });
    }
    var presi = (d.presi || []).map(tpPunto).filter(Boolean);
    if (presi.length > 1) f("percorso", { type: "LineString", coordinates: presi });
    presi.forEach(function (p) { f("preso", { type: "Point", coordinates: p }); });
    var p = tpPunto(d.punto);
    if (p) f("punto", { type: "Point", coordinates: p });
    return { type: "FeatureCollection", features: fs };
  }
  // la camera della caccia nello spazio libero (paddingLente conta la card): un punto a uno zoom
  // dato, o un riquadro intero, inclinata e nord in alto come le altre lenti
  function cmCamera(q) {
    // dentro 15 minuti, Ciclabili o Trasporti la camera registrata (che riquadra rifa') resta della lente
    var tieni = lenteCaccia() ? null : { box: S.lenteBox, zMax: S.lenteZoomMax, tp: S.tpCam };
    var c = q && q.centro ? tpPunto(q.centro) : null;
    if (c) tpVolaSu(c, Math.min(S.map.getMaxZoom(), isFinite(q.zoom) ? +q.zoom : 16), S.opt.riduciMovimento ? 0 : 900);
    else if (q && q.box && isFinite(q.box[0])) bpInquadra({ box: q.box, zoomMax: q.zoomMax || null });
    if (tieni) { S.lenteBox = tieni.box; S.lenteZoomMax = tieni.zMax; S.tpCam = tieni.tp; }
  }
  function caccia(d) {
    if (!S) return;
    if (!S.avviata || !S.map || !S.map.getLayer("cm-punto")) {
      // prima dell'avvio si tiene l'ultimo stato, intero (con la camera chiesta, se c'era)
      S.cmAttesa = d ? Object.assign({}, S.cmAttesa || {}, d) : null;
      return;
    }
    if (!d) {
      S.cm = null; S.cmChiave = null;
      S.map.getSource("cm").setData(fcVuota());
      if (lenteCaccia()) esciLente(); else cmStile();
      return;
    }
    var dati = cmFeature(d), chiave = JSON.stringify(dati);
    // un disegno uguale a quello di prima (la card chiusa o riaperta) non cambia la lente
    var nuovo = chiave !== S.cmChiave;
    S.cm = { margini: typeof d.margini === "function" ? d.margini : null };
    S.cmChiave = chiave;
    if (nuovo) S.map.getSource("cm").setData(dati);
    // la card chiusa: la 3D piatta della caccia non serve piu', i disegni si tengono
    if (d.fuori) { if (lenteCaccia()) esciLente(); else cmStile(); return; }
    var entra = !S.lente && (nuovo || !!d.inquadra);
    if (entra) entraLente("caccia");
    else cmStile();
    if (d.inquadra) cmCamera(d.inquadra);
    // senza camera chiesta: la stessa vista, inclinata sul posto (come tpEntra)
    else if (entra && S.map.getPitch() < 20) {
      if (S.opt.riduciMovimento) S.map.jumpTo({ pitch: LENTE.pitch, bearing: 0 });
      else S.map.easeTo({ pitch: LENTE.pitch, bearing: 0, duration: 700, essential: true });
    }
  }

  // Il tocco nella lente: un mezzo (entro TP.toll.mezzo px dalla sua posizione nell'ultimo
  // fotogramma), poi una fermata visibile, poi le linee dei tipi accesi (id unici, la piu' vicina
  // prima); in Copertura niente (il tocco sceglie l'area dalla posizione, nella 2D).
  function tpColpo(pt) {
    if (!lenteTrasp() || !S.tp || !S.map.getLayer("tp-metro") || S.tp.vista === "copertura") return null;
    var id = S.mz ? S.mz.vicino(pt, TP.toll.mezzo) : null;
    if (id != null) return { mezzo: id };
    var f = tpFermataVicina(pt);
    if (f != null) return { fermata: f };
    var l = tpLineeVicine(pt);
    return l.length ? { linee: l } : null;
  }
  function tpAccesi(ids) { return ids.filter(function (id) { return S.map.getLayoutProperty(id, "visibility") === "visible"; }); }
  function tpFermataVicina(pt) {
    var t = TP.toll.fermata, strati = tpAccesi(["tp-accesa-fermate", "tp-fermate-st", "tp-fermate-f"]), meglio = null, dMin = t;
    if (!strati.length) return null;
    S.map.queryRenderedFeatures([[pt.x - t, pt.y - t], [pt.x + t, pt.y + t]], { layers: strati }).forEach(function (f) {
      if (f.properties.i == null || f.geometry.type !== "Point") return;
      var p = S.map.project(f.geometry.coordinates), d = Math.sqrt((p.x - pt.x) * (p.x - pt.x) + (p.y - pt.y) * (p.y - pt.y));
      if (d <= dMin) { dMin = d; meglio = f.properties.i; }
    });
    return meglio;
  }
  // Come bpColpo, ma si proiettano solo i tratti che toccano il riquadro del tocco in gradi (gli
  // angoli del riquadro a schermo riportati a terra): le linee dei bus sono lunghe.
  function tpLineeVicine(pt) {
    var t = TP.toll.linea, strati = tpAccesi(TP_LINEE);
    if (!strati.length) return [];
    var b = [Infinity, Infinity, -Infinity, -Infinity];
    [[-t, -t], [t, -t], [-t, t], [t, t]].forEach(function (o) {
      var ll = S.map.unproject([pt.x + o[0] * 1.5, pt.y + o[1] * 1.5]);
      b[0] = Math.min(b[0], ll.lng); b[1] = Math.min(b[1], ll.lat); b[2] = Math.max(b[2], ll.lng); b[3] = Math.max(b[3], ll.lat);
    });
    var per = {}, out = [];
    S.map.queryRenderedFeatures([[pt.x - t, pt.y - t], [pt.x + t, pt.y + t]], { layers: strati }).forEach(function (f) {
      var g = f.geometry, ls = g.type === "LineString" ? [g.coordinates] : (g.type === "MultiLineString" ? g.coordinates : []), dMin = Infinity, i = f.properties.i;
      ls.forEach(function (l) {
        for (var j = 1; j < l.length; j++) {
          var p = l[j - 1], q = l[j];
          if (Math.max(p[0], q[0]) < b[0] || Math.min(p[0], q[0]) > b[2] || Math.max(p[1], q[1]) < b[1] || Math.min(p[1], q[1]) > b[3]) continue;
          var d = distSeg(pt, S.map.project(p), S.map.project(q));
          if (d < dMin) dMin = d;
        }
      });
      if (dMin > t || i == null) return;
      if (!per[i]) { per[i] = { i: i, d: dMin }; out.push(per[i]); } else if (dMin < per[i].d) per[i].d = dMin;
    });
    return out.sort(function (x, y) { return x.d - y.d; }).map(function (x) { return x.i; });
  }

  // ---------- Trasporti: i mezzi dal vivo ----------
  // Uno strato WebGL di MapLibre (custom, v4: render(gl, matrice) con la matrice mercatore ->
  // clip), non una sorgente GeoJSON: a ogni fotogramma (prerender) si chiama la fonte della 2D
  // (S.tpFonte) e si riscrive un solo buffer di istanze (Float32Array riusato, cresce solo se
  // servono piu' mezzi), poi una chiamata a istanze per i blocchetti (da zoom TP.zoomBlocchi: un
  // parallelepipedo lungo come il mezzo, girato di ang, facce con una luce semplice e tetto piu'
  // chiaro, mai piu' piccolo di TP.mezzo.minPx a schermo) o per i puntini (dischi a schermo di
  // raggio fisso), e una per le sigle (da TP.zoomSigle, sopra il puntino o il blocchetto: quad
  // rivolti alla camera, da un atlante su tela, una cella per sigla e tipo). Due strati sugli stessi dati:
  // "tp-mezzi" (3d) sotto gli edifici, che ne rispettano la profondita' e chiari ci si vedono
  // attraverso, e "tp-sigle" sopra tutto, senza profondita'. Coordinate relative a un'origine
  // fissa (il centro di Roma) con la traslazione nella matrice in doppia precisione, come la carta
  // del tetto: in mercatore assoluto (float32) da vicino i mezzi tremerebbero di metri. Ordine:
  // attenuati, poi normali, poi accesi (sopra). Il prossimo fotogramma: muove falso fermo; muove
  // vero e prossimo 0 (o assente) subito, n fra n ms (un solo setTimeout, tolto da mezziSporchi, dal
  // cambio di lente e da chiudi), Infinity fermo. Da fermi si
  // riparte con Vista3D.mezziSporchi(); a pagina nascosta niente. Un errore spegne lo strato
  // (try/catch), non la 3D; senza istanze (WebGL1 senza ANGLE_instanced_arrays) niente mezzi.
  // MZ_ATLANTE: lato della tela delle sigle (1024: 4 MB di tela e 4 di texture; 2048 sarebbero 32 MB
  // in tutto, troppi su un telefono); MZ_RIPROVA: fotogrammi prima di riprovare una sigla che non entrava
  var MZ_PASSO = 10, MZ_MAX = 8192, MZ_ATLANTE = 1024, MZ_RIPROVA = 30, MZ_CELLA = [0.0006, 0.00045];
  var MZ_FONT = "800 12px Montserrat, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
  function creaMezzi() {
    var gl = null, va = null, ist = null, ok = false, spento = false, liberato = false;
    var P = {}, B = {}, V = {}, tex = null, atl = null;
    // istanze: blocchetti e puntini [x, y, ang, lunghezza, larghezza, altezza, r, g, b, alpha];
    // sigle [x, y, quota, u0, v0, u1, v1, larghezza, altezza, alpha]
    var cap = 0, dati = null, datiS = null, nB = 0, nS = 0, modo = 0, muove = false, prossimo = Infinity, timer = 0, fot = 0;
    var O = null, mpm = 0, mo = new Float32Array(16), mU = new Float64Array(16), haM = false, pt0 = { x: 0, y: 0 };
    // l'ultimo fotogramma, per il tocco e le sigle
    // sw, sh: il bollino della sigla in px del contenitore (0 senza), su: quanto sta sopra il punto
    // pa: la passata del mezzo (0 attenuati, 1 normali, 2 accesi), per chi vince fra due bollini
    var ult = { n: 0, x: null, y: null, q: null, sw: null, sh: null, pa: null, su: 0, id: [], s: [], k: [] };
    var stato = { mezzi: 0, disegnati: 0, sigle: 0 };
    var ang = { G: null, rete: null, cache: {} };
    var COL = TP.mezzo.colore.map(function (h) { return [1, 3, 5].map(function (i) { return parseInt(h.substr(i, 2), 16) / 255; }); });
    // u_min: lunghezza e larghezza minime in metri (TP.mezzo.minPx al centro della vista): da
    // lontano i blocchetti non diventano fili
    var VS_B = "uniform mat4 u_m; uniform float u_mpm; uniform vec2 u_min; attribute vec3 a_v; attribute vec3 a_n; attribute vec3 a_p; attribute vec3 a_d; attribute vec4 a_c;" +
      " varying vec4 v_c; void main() { float s = sin(a_p.z), c = cos(a_p.z); vec2 av = vec2(s, -c), dx = vec2(c, s);" +
      " vec3 q = a_v * vec3(max(a_d.x, u_min.x), max(a_d.y, u_min.y), a_d.z);" +
      " gl_Position = u_m * vec4(a_p.xy + (av * q.x + dx * q.y) * u_mpm, q.z * u_mpm, 1.0);" +
      " vec2 n = av * a_n.x + dx * a_n.y;" +
      " vec3 col = a_n.z > 0.5 ? mix(a_c.rgb, vec3(1.0), 0.28) : a_c.rgb * (0.8 + 0.14 * dot(n, vec2(-0.6, -0.8)));" +
      " v_c = vec4(min(col, vec3(1.0)) * a_c.a, a_c.a); }";
    var FS_B = "precision mediump float; varying vec4 v_c; void main() { gl_FragColor = v_c; }";
    var VS_P = "uniform mat4 u_m; uniform vec2 u_px; uniform float u_r; attribute vec2 a_q; attribute vec3 a_p; attribute vec4 a_c;" +
      " varying vec2 v_q; varying vec4 v_c; void main() { vec2 q = a_q * 2.0 - 1.0; vec4 p = u_m * vec4(a_p.xy, 0.0, 1.0);" +
      " p.xy += q * u_r * u_px * p.w; gl_Position = p; v_q = q; v_c = a_c; }";
    var FS_P = "precision mediump float; uniform float u_aa; uniform float u_bordo; varying vec2 v_q; varying vec4 v_c;" +
      " void main() { float d = length(v_q); if (d > 1.0) discard; float a = v_c.a * (1.0 - smoothstep(1.0 - u_aa, 1.0, d));" +
      " vec3 c = mix(v_c.rgb, vec3(1.0), smoothstep(1.0 - u_bordo - u_aa, 1.0 - u_bordo, d)); gl_FragColor = vec4(c * a, a); }";
    var VS_S = "uniform mat4 u_m; uniform vec2 u_px; uniform float u_mpm; uniform float u_su; attribute vec2 a_q; attribute vec3 a_p; attribute vec4 a_uv; attribute vec3 a_d;" +
      " varying vec2 v_uv; varying float v_a; void main() { vec4 p = u_m * vec4(a_p.xy, a_p.z * u_mpm, 1.0);" +
      " vec2 o = vec2(a_q.x - 0.5, a_q.y) * a_d.xy + vec2(0.0, u_su); p.xy += o * u_px * p.w; gl_Position = p;" +
      " v_uv = mix(a_uv.xy, a_uv.zw, vec2(a_q.x, 1.0 - a_q.y)); v_a = a_d.z; }";
    var FS_S = "precision mediump float; uniform sampler2D u_t; varying vec2 v_uv; varying float v_a; void main() { gl_FragColor = texture2D(u_t, v_uv) * v_a; }";

    function spegni(e) {
      if (spento) return;
      spento = true;
      if (window.console) console.warn("Vista 3D: mezzi spenti", e);
    }
    // uniform e attributi letti dal programma; l'attributo per vertice in posizione 0 (con le
    // istanze almeno un attributo senza divisore, e meglio lo 0)
    function programma(vs, fs, primo) {
      var p = gl.createProgram();
      [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(function (x) {
        var o = gl.createShader(x[0]); gl.shaderSource(o, x[1]); gl.compileShader(o); gl.attachShader(p, o); gl.deleteShader(o);
      });
      gl.bindAttribLocation(p, 0, primo);
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        if (window.console) console.warn("Vista 3D: shader dei mezzi non collegato", gl.getProgramInfoLog(p));
        gl.deleteProgram(p);
        return null;
      }
      var r = { p: p, u: {}, a: {} }, i;
      for (i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { var u = gl.getActiveUniform(p, i); r.u[u.name] = gl.getUniformLocation(p, u.name); }
      for (i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES); i++) { var a = gl.getActiveAttrib(p, i); r.a[a.name] = gl.getAttribLocation(p, a.name); }
      return r;
    }
    function buffer(arr) { var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW); return b; }
    function attr(loc, b, n, passo, da, div) {
      if (loc == null || loc < 0) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, n, gl.FLOAT, false, passo, da);
      ist.div(loc, div);
    }
    // il blocchetto: cinque facce (niente fondo), x lungo il mezzo, y di traverso, z in su; normale per vertice
    function cubo() {
      var v = [], facce = [
        [[0, 0, 1], [[-0.5, -0.5, 1], [0.5, -0.5, 1], [0.5, 0.5, 1], [-0.5, 0.5, 1]]],
        [[1, 0, 0], [[0.5, -0.5, 0], [0.5, 0.5, 0], [0.5, 0.5, 1], [0.5, -0.5, 1]]],
        [[-1, 0, 0], [[-0.5, -0.5, 0], [-0.5, 0.5, 0], [-0.5, 0.5, 1], [-0.5, -0.5, 1]]],
        [[0, 1, 0], [[-0.5, 0.5, 0], [0.5, 0.5, 0], [0.5, 0.5, 1], [-0.5, 0.5, 1]]],
        [[0, -1, 0], [[-0.5, -0.5, 0], [0.5, -0.5, 0], [0.5, -0.5, 1], [-0.5, -0.5, 1]]]
      ];
      facce.forEach(function (f) { [0, 1, 2, 0, 2, 3].forEach(function (i) { v.push(f[1][i][0], f[1][i][1], f[1][i][2], f[0][0], f[0][1], f[0][2]); }); });
      return new Float32Array(v);
    }
    function inizia(g) {
      gl = g;
      try {
        // vertex array tutti suoi, come la carta del tetto; istanze di WebGL2 o dell'estensione
        var ext = !gl.createVertexArray && gl.getExtension("OES_vertex_array_object");
        va = gl.createVertexArray ? { crea: function () { return gl.createVertexArray(); }, lega: function (v) { gl.bindVertexArray(v); }, via: function (v) { gl.deleteVertexArray(v); }, ora: gl.VERTEX_ARRAY_BINDING }
          : ext ? { crea: function () { return ext.createVertexArrayOES(); }, lega: function (v) { ext.bindVertexArrayOES(v); }, via: function (v) { ext.deleteVertexArrayOES(v); }, ora: ext.VERTEX_ARRAY_BINDING_OES } : null;
        var ia = !gl.drawArraysInstanced && gl.getExtension("ANGLE_instanced_arrays");
        ist = gl.drawArraysInstanced ? { div: function (l, d) { gl.vertexAttribDivisor(l, d); }, draw: function (m, n, c) { gl.drawArraysInstanced(m, 0, n, c); } }
          : ia ? { div: function (l, d) { ia.vertexAttribDivisorANGLE(l, d); }, draw: function (m, n, c) { ia.drawArraysInstancedANGLE(m, 0, n, c); } } : null;
        if (!va || !ist) return;
        P.b = programma(VS_B, FS_B, "a_v"); P.p = programma(VS_P, FS_P, "a_q"); P.s = programma(VS_S, FS_S, "a_q");
        if (!P.b || !P.p || !P.s) return;
        B.cubo = buffer(cubo()); B.quad = buffer(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]));
        B.ist = gl.createBuffer(); B.sigle = gl.createBuffer();
        cresci(256);
        var prima = gl.getParameter(va.ora), F = 4, PP = MZ_PASSO * F;
        V.b = va.crea(); va.lega(V.b);
        attr(P.b.a.a_v, B.cubo, 3, 6 * F, 0, 0); attr(P.b.a.a_n, B.cubo, 3, 6 * F, 3 * F, 0);
        attr(P.b.a.a_p, B.ist, 3, PP, 0, 1); attr(P.b.a.a_d, B.ist, 3, PP, 3 * F, 1); attr(P.b.a.a_c, B.ist, 4, PP, 6 * F, 1);
        V.p = va.crea(); va.lega(V.p);
        attr(P.p.a.a_q, B.quad, 2, 2 * F, 0, 0); attr(P.p.a.a_p, B.ist, 3, PP, 0, 1); attr(P.p.a.a_c, B.ist, 4, PP, 6 * F, 1);
        V.s = va.crea(); va.lega(V.s);
        attr(P.s.a.a_q, B.quad, 2, 2 * F, 0, 0); attr(P.s.a.a_p, B.sigle, 3, PP, 0, 1); attr(P.s.a.a_uv, B.sigle, 4, PP, 3 * F, 1); attr(P.s.a.a_d, B.sigle, 3, PP, 7 * F, 1);
        va.lega(prima);
        tex = gl.createTexture();
        ok = true;
        // con il carattere della pagina arrivato le sigle si ridisegnano
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (atl && !liberato) svuota(); });
      } catch (e) { spegni(e); }
    }
    function cresci(n) {
      if (n <= cap) return;
      var c = Math.max(256, cap * 2);
      while (c < n) c *= 2;
      cap = c;
      dati = new Float32Array(cap * MZ_PASSO); datiS = new Float32Array(cap * MZ_PASSO);
      ult.x = new Float64Array(cap); ult.y = new Float64Array(cap); ult.q = new Float32Array(cap);
      ult.sw = new Float32Array(cap); ult.sh = new Float32Array(cap); ult.pa = new Int8Array(cap);
      gl.bindBuffer(gl.ARRAY_BUFFER, B.ist); gl.bufferData(gl.ARRAY_BUFFER, dati.byteLength, gl.DYNAMIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, B.sigle); gl.bufferData(gl.ARRAY_BUFFER, datiS.byteLength, gl.DYNAMIC_DRAW);
    }
    // WebGL2 carica solo le prime n istanze senza viste nuove; WebGL1 tutto il buffer
    function carica(b, arr, n) {
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      if (gl.drawArraysInstanced) gl.bufferSubData(gl.ARRAY_BUFFER, 0, arr, 0, n * MZ_PASSO);
      else gl.bufferSubData(gl.ARRAY_BUFFER, 0, arr);
    }
    function merY(lat) { return (1 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / Math.PI) / 2; }
    // la matrice con l'origine dentro, in doppia (mU, per il tocco) e in float32 (mo, per lo shader)
    function piega(m) {
      for (var i = 0; i < 12; i++) { mU[i] = m[i]; mo[i] = m[i]; }
      for (var r = 0; r < 4; r++) { mU[12 + r] = m[r] * O[0] + m[4 + r] * O[1] + m[12 + r]; mo[12 + r] = mU[12 + r]; }
      haM = true;
    }
    // il punto (x, y relativi all'origine, quota in metri) a schermo, px del contenitore, in pt0
    function schermo(x, y, quota) {
      var z = quota * mpm, w = mU[3] * x + mU[7] * y + mU[11] * z + mU[15];
      if (!(w > 0)) return false;
      pt0.x = ((mU[0] * x + mU[4] * y + mU[8] * z + mU[12]) / w + 1) / 2 * S.map.transform.width;
      pt0.y = (1 - (mU[1] * x + mU[5] * y + mU[9] * z + mU[13]) / w) / 2 * S.map.transform.height;
      return true;
    }
    // A ogni fotogramma: la fonte, poi le istanze (tre passate: attenuati, normali, accesi).
    function riempi(m) {
      nB = 0; nS = 0; muove = false;
      var T = S && S.tp, f = S && S.tpFonte;
      prossimo = Infinity; fot++;
      if (!f || !T || !lenteTrasp() || T.vista === "copertura" || document.hidden) { ult.n = 0; stato.mezzi = 0; stato.disegnati = 0; stato.sigle = 0; return; }
      var d = f();
      var n = d && d.n > 0 && d.lon && d.lat ? Math.min(d.n | 0, MZ_MAX) : 0;
      stato.mezzi = n; muove = !!(d && d.muove);
      prossimo = d && typeof d.prossimo === "number" && d.prossimo === d.prossimo ? d.prossimo : null;
      if (!n) { ult.n = 0; stato.disegnati = 0; stato.sigle = 0; return; }
      cresci(n);
      if (!O) {
        var c = maplibregl.MercatorCoordinate.fromLngLat([(cache.romaBox[0] + cache.romaBox[2]) / 2, (cache.romaBox[1] + cache.romaBox[3]) / 2]);
        O = [c.x, c.y];
      }
      mpm = 1 / (40075016.686 * Math.cos(S.map.getCenter().lat * Math.PI / 180));
      var z = S.map.getZoom(), blocchi = z >= TP.zoomBlocchi, conSigle = z >= TP.zoomSigle && !!d.sigla, ar = d.id ? T.arrivo : null;
      modo = blocchi ? 1 : 2;
      if (blocchi) griglia();
      for (var pass = 0; pass < 3; pass++) {
        for (var i = 0; i < n; i++) {
          // con una fermata aperta gli arrivi decidono fra normale e attenuato; il mezzo scelto
          // (stato 1 della fonte) resta pieno
          var sf = d.stato ? d.stato[i] : 0, st = ar && sf !== 1 ? (ar[d.id[i]] ? 1 : 2) : sf;
          if ((st === 2 ? 0 : st === 1 ? 2 : 1) !== pass) continue;
          var a = d.alpha ? +d.alpha[i] : 1;
          if (st === 2) a *= TP.mezzo.attenuato;
          if (!(a > 0.01)) continue;
          var lon = +d.lon[i], lat = +d.lat[i];
          if (!isFinite(lon) || !isFinite(lat)) continue;
          var k = d.k ? d.k[i] | 0 : 0;
          if (k < 0 || k > 2) k = 2;
          var x = (lon + 180) / 360 - O[0], y = merY(lat) - O[1], g = d.ang ? +d.ang[i] : NaN;
          if (blocchi && !isFinite(g)) g = angolo(d.id[i], lon, lat, k);
          var dim = TP.mezzo.dim[k], col = COL[k], o = nB * MZ_PASSO;
          dati[o] = x; dati[o + 1] = y; dati[o + 2] = isFinite(g) ? g * Math.PI / 180 : 0;
          dati[o + 3] = dim[0]; dati[o + 4] = dim[1]; dati[o + 5] = dim[2];
          dati[o + 6] = col[0]; dati[o + 7] = col[1]; dati[o + 8] = col[2]; dati[o + 9] = Math.min(1, a);
          ult.x[nB] = x; ult.y[nB] = y; ult.q[nB] = blocchi ? dim[2] : 0; ult.id[nB] = d.id ? d.id[i] : i;
          ult.s[nB] = conSigle ? d.sigla[i] : null; ult.k[nB] = k; ult.sw[nB] = 0; ult.sh[nB] = 0; ult.pa[nB] = sf === 1 ? 3 : pass;   // il mezzo scelto vince su tutti
          nB++;
        }
      }
      ult.n = nB; stato.disegnati = nB;
      piega(m);
      if (conSigle) sigle();
      stato.sigle = nS;
      if (nB) carica(B.ist, dati, nB);
      if (nS) carica(B.sigle, datiS, nS);
    }
    // Le sigle dei mezzi a schermo (piu' un margine), sopra il tetto del blocchetto. Se l'atlante
    // si riempie a meta' giro si svuota e si rifa' il giro con le celle nuove.
    function sigle() {
      var W = S.map.transform.width, H = S.map.transform.height, pr = S.map.getPixelRatio();
      if (!atl || atl.pr !== pr) nuovoAtlante(pr);
      // lo stesso alzo di disegnaSigle (u_su), in px del contenitore
      ult.su = modo === 1 ? 3 : raggioPx(S.map.getZoom(), pr) / pr + 2;
      // I bollini non si coprono: prima gli accesi (passata 2), poi a parita' il piu' vicino alla
      // camera (piu' in basso sullo schermo); chi urta un bollino gia' messo resta puntino o blocchetto.
      var cand = [];
      for (var j0 = 0; j0 < nB; j0++) {
        ult.sw[j0] = 0; ult.sh[j0] = 0;
        if (ult.s[j0] == null || ult.s[j0] === "") continue;
        // sopra il tetto del blocchetto, o a terra sopra il puntino (u_su lo alza del raggio)
        var q0 = modo === 1 ? ult.q[j0] + 1.5 : 0;
        if (!schermo(ult.x[j0], ult.y[j0], q0) || pt0.x < -60 || pt0.x > W + 60 || pt0.y < -40 || pt0.y > H + 60) continue;
        cand.push({ j: j0, x: pt0.x, y: pt0.y, quota: q0 });
      }
      cand.sort(function (a, b) { return (ult.pa[b.j] - ult.pa[a.j]) || (b.y - a.y); });
      for (var giro = 0; giro < 2; giro++) {
        var gen = atl.gen, presi = [];
        nS = 0;
        for (var ci = 0; ci < cand.length; ci++) {
          var j = cand[ci].j, s = ult.s[j], quota = cand[ci].quota;
          ult.sw[j] = 0; ult.sh[j] = 0;
          var c = cella(s, ult.k[j]), o = nS * MZ_PASSO;
          if (!c) continue;
          var bw = c.w / pr, bh = c.h / pr, bx = cand[ci].x, by = cand[ci].y - ult.su;
          var r = [bx - bw / 2 - 2, by - bh - 2, bx + bw / 2 + 2, by + 2], urta = false;
          for (var pi = 0; pi < presi.length && !urta; pi++) { var p = presi[pi]; urta = r[0] < p[2] && r[2] > p[0] && r[1] < p[3] && r[3] > p[1]; }
          if (urta) continue;
          presi.push(r);
          ult.sw[j] = bw; ult.sh[j] = bh;
          datiS[o] = ult.x[j]; datiS[o + 1] = ult.y[j]; datiS[o + 2] = quota;
          datiS[o + 3] = c.u0; datiS[o + 4] = c.v0; datiS[o + 5] = c.u1; datiS[o + 6] = c.v1;
          datiS[o + 7] = c.w; datiS[o + 8] = c.h; datiS[o + 9] = dati[j * MZ_PASSO + 9];
          nS++;
        }
        if (atl.gen === gen) break;
      }
    }
    function nuovoAtlante(pr) {
      var cv = document.createElement("canvas");
      cv.width = MZ_ATLANTE; cv.height = MZ_ATLANTE;
      atl = { cv: cv, x: cv.getContext("2d"), pr: pr, celle: {}, lista: [], cx: 0, cy: 0, riga: 0, gen: atl ? atl.gen + 1 : 0, sporco: true, svuotato: -1, contate: -1, vecchie: 0 };
    }
    function svuota() {
      atl.x.clearRect(0, 0, MZ_ATLANTE, MZ_ATLANTE);
      atl.celle = {}; atl.lista = []; atl.cx = 0; atl.cy = 0; atl.riga = 0; atl.gen++; atl.sporco = true; atl.contate = -1;
      if (S && S.map) S.map.triggerRepaint();
    }
    function tondo(x, l, t, w, h, r) {
      x.beginPath();
      x.moveTo(l + r, t); x.lineTo(l + w - r, t); x.arcTo(l + w, t, l + w, t + r, r); x.lineTo(l + w, t + h - r); x.arcTo(l + w, t + h, l + w - r, t + h, r);
      x.lineTo(l + r, t + h); x.arcTo(l, t + h, l, t + h - r, r); x.lineTo(l, t + r); x.arcTo(l, t, l + r, t, r); x.closePath();
    }
    // Una cella per sigla e tipo: il bollino pieno della 2D (vvSprite) col colore del tipo, testo
    // bianco, bordo bianco; px del disegno (pr), letti 1:1 dallo shader. Atlante pieno: si svuota
    // al piu' una volta per fotogramma e solo se la maggior parte delle celle non e' servita ne' in
    // questo fotogramma ne' nel precedente; se no la sigla salta ({ no: fotogramma }) e si riprova
    // dopo MZ_RIPROVA fotogrammi, rifacendo il conto delle celle vecchie (zoomando da 13 le sigle
    // sono tutte gia' viste: senza riprova non si svuoterebbe piu'). Niente UV vecchie, niente
    // atlante ricaricato a ogni fotogramma.
    function vecchie() {
      if (atl.contate === fot) return atl.vecchie;
      var v = 0;
      for (var i = 0; i < atl.lista.length; i++) if (atl.lista[i].f < fot - 1) v++;
      atl.contate = fot; atl.vecchie = v;
      return v;
    }
    function cella(s, k) {
      var tab = atl.celle[k] || (atl.celle[k] = {}), c = tab[s];
      if (c && c.no != null) {
        if (fot - c.no < MZ_RIPROVA) return null;
        c = tab[s] = null;
      }
      if (c) { c.f = fot; return c; }
      var x = atl.x, pr = atl.pr, t = String(s).slice(0, 8);
      x.font = MZ_FONT;
      var h = 18, w = Math.max(h + 2, Math.ceil(x.measureText(t).width) + 11), Wc = w + 4, Hc = h + 4;
      var pw = Math.ceil(Wc * pr), ph = Math.ceil(Hc * pr);
      if (atl.cx + pw > MZ_ATLANTE) { atl.cx = 0; atl.cy += atl.riga + 2; atl.riga = 0; }
      if (atl.cy + ph > MZ_ATLANTE) {
        if (atl.svuotato === fot || vecchie() * 2 <= atl.lista.length) { tab[s] = { no: fot }; return null; }
        svuota(); atl.svuotato = fot; tab = atl.celle[k] = {};
      }
      var ox = atl.cx, oy = atl.cy;
      x.save();
      x.translate(ox, oy); x.scale(pr, pr);
      tondo(x, 0.5, 0.5, Wc - 1, Hc - 1, 6.5); x.fillStyle = "#FFFFFF"; x.fill();
      tondo(x, 2, 2, w, h, 5); x.fillStyle = TP.mezzo.colore[k]; x.fill();
      x.font = MZ_FONT; x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = "#FFFFFF";
      x.fillText(t, Wc / 2, Hc / 2 + 0.5);
      x.restore();
      atl.cx += pw + 2; atl.riga = Math.max(atl.riga, ph); atl.sporco = true;
      c = tab[s] = { u0: ox / MZ_ATLANTE, v0: oy / MZ_ATLANTE, u1: (ox + pw) / MZ_ATLANTE, v1: (oy + ph) / MZ_ATLANTE, w: pw, h: ph, f: fot };
      atl.lista.push(c);
      return c;
    }
    // Direzione dei mezzi senza ang: il tratto di linea di superficie piu' vicino (entro 40 m, del
    // tipo del mezzo), da una griglia dei tratti attorno alla vista, rifatta solo quando il centro
    // ne esce dalla meta' interna (da zoom 15 la vista e' di un paio di km). Il risultato resta per
    // mezzo finche' il mezzo non si sposta; fuori dalla griglia, nord.
    function griglia() {
      var T = S.tp, r = T && T.rete;
      if (!r || !r.linee) { ang.G = null; return; }
      if (ang.rete !== r) { ang.rete = r; ang.G = null; ang.cache = {}; }
      var c = S.map.getCenter(), G = ang.G;
      if (G && Math.abs(c.lng - G.c[0]) < G.hw / 2 && Math.abs(c.lat - G.c[1]) < G.hh / 2) return;
      var bb = S.map.getBounds(), hw = Math.min(0.02, Math.max(0.006, bb.getEast() - bb.getWest())), hh = Math.min(0.015, Math.max(0.0045, bb.getNorth() - bb.getSouth()));
      var b = [c.lng - hw, c.lat - hh, c.lng + hw, c.lat + hh];
      G = { c: [c.lng, c.lat], hw: hw, hh: hh, celle: new Map(), x0: [], y0: [], x1: [], y1: [], t: [] };
      r.linee.forEach(function (l) {
        var t = l && l.k === "tram" ? 1 : (l && (l.k === "bus" || l.k === "nott" || l.k === "cotral") ? 0 : -1);
        if (t < 0 || !l.linee) return;
        l.linee.forEach(function (pl) {
          for (var i = 1; pl && i < pl.length; i++) {
            var a = pl[i - 1], q = pl[i];
            if (Math.max(a[0], q[0]) < b[0] || Math.min(a[0], q[0]) > b[2] || Math.max(a[1], q[1]) < b[1] || Math.min(a[1], q[1]) > b[3]) continue;
            var gx0 = Math.floor(Math.min(a[0], q[0]) / MZ_CELLA[0]), gx1 = Math.floor(Math.max(a[0], q[0]) / MZ_CELLA[0]);
            var gy0 = Math.floor(Math.min(a[1], q[1]) / MZ_CELLA[1]), gy1 = Math.floor(Math.max(a[1], q[1]) / MZ_CELLA[1]);
            if ((gx1 - gx0 + 1) * (gy1 - gy0 + 1) > 64) continue;   // tratti lunghissimi (fuori citta'): saltati
            var s = G.x0.length;
            G.x0.push(a[0]); G.y0.push(a[1]); G.x1.push(q[0]); G.y1.push(q[1]); G.t.push(t);
            for (var gx = gx0; gx <= gx1; gx++) for (var gy = gy0; gy <= gy1; gy++) {
              var key = gx * 100000 + gy, arr = G.celle.get(key);
              if (!arr) G.celle.set(key, arr = []);
              arr.push(s);
            }
          }
        });
      });
      ang.G = G;
    }
    function angolo(id, lon, lat, k) {
      var G = ang.G, c = ang.cache[id];
      if (c && c[0] === lon && c[1] === lat) return c[2];
      if (!G || Math.abs(lon - G.c[0]) > G.hw || Math.abs(lat - G.c[1]) > G.hh) return NaN;
      var gx = Math.floor(lon / MZ_CELLA[0]), gy = Math.floor(lat / MZ_CELLA[1]), kx = Math.cos(lat * Math.PI / 180);
      var dd = Math.pow(40 / 111320, 2), meglio = -1;
      for (var i = -1; i <= 1; i++) for (var j = -1; j <= 1; j++) {
        var arr = G.celle.get((gx + i) * 100000 + gy + j);
        if (!arr) continue;
        for (var q = 0; q < arr.length; q++) {
          var s = arr[q];
          if ((k === 1 && G.t[s] !== 1) || (k === 0 && G.t[s] !== 0)) continue;
          // distanza punto-tratto in gradi di latitudine (longitudine accorciata)
          var ax = (G.x0[s] - lon) * kx, ay = G.y0[s] - lat, dx = (G.x1[s] - lon) * kx - ax, dy = G.y1[s] - lat - ay;
          var l2 = dx * dx + dy * dy, u = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
          var px = ax + u * dx, py = ay + u * dy, d2 = px * px + py * py;
          if (d2 < dd) { dd = d2; meglio = s; }
        }
      }
      var g = meglio < 0 ? NaN : Math.atan2((G.x1[meglio] - G.x0[meglio]) * kx, G.y1[meglio] - G.y0[meglio]) * 180 / Math.PI;
      if (c) { c[0] = lon; c[1] = lat; c[2] = g; } else ang.cache[id] = [lon, lat, g];
      return g;
    }
    function disegna(m) {
      if (!ok || spento || !nB || !O) return;
      try {
        piega(m);
        var prima = gl.getParameter(va.ora);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.CULL_FACE);
        if (modo === 1) {
          // la profondita' (3d, sola lettura e scrittura) e' quella che MapLibre ha gia' messo
          var mpx = mppA(S.map.getCenter().lat, S.map.getZoom());
          gl.useProgram(P.b.p);
          gl.uniformMatrix4fv(P.b.u.u_m, false, mo); gl.uniform1f(P.b.u.u_mpm, mpm);
          gl.uniform2f(P.b.u.u_min, TP.mezzo.minPx[0] * mpx, TP.mezzo.minPx[1] * mpx);
          va.lega(V.b); ist.draw(gl.TRIANGLES, 30, nB);
        } else {
          // dischi a terra: la profondita' si legge (dietro i palazzi si vedono attraverso) ma non si scrive
          var pr = S.map.getPixelRatio(), z = S.map.getZoom(), r = raggioPx(z, pr);
          gl.depthMask(false);
          gl.useProgram(P.p.p);
          gl.uniformMatrix4fv(P.p.u.u_m, false, mo);
          gl.uniform2f(P.p.u.u_px, 2 / gl.drawingBufferWidth, 2 / gl.drawingBufferHeight);
          gl.uniform1f(P.p.u.u_r, r); gl.uniform1f(P.p.u.u_aa, Math.min(0.5, 1.2 / r)); gl.uniform1f(P.p.u.u_bordo, Math.min(0.45, (z < 10 ? 0.6 : 1) * pr / r));
          va.lega(V.p); ist.draw(gl.TRIANGLE_STRIP, 4, nB);
        }
        va.lega(prima);
      } catch (e) { spegni(e); }
    }
    // il raggio del puntino in px del disegno, bordo bianco compreso (vvPuntini: 1,2 px sotto zoom 11 della 2D)
    function raggioPx(z, pr) { return (tpRaggio(z) + (z < 10 ? 0.6 : 1)) * pr; }
    function disegnaSigle(m) {
      if (!ok || spento || !nS || !O || !atl) return;
      try {
        piega(m);
        var prima = gl.getParameter(va.ora);
        gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.useProgram(P.s.p);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        if (atl.sporco) {
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atl.cv);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          atl.sporco = false;
        }
        gl.uniform1i(P.s.u.u_t, 0);
        gl.uniformMatrix4fv(P.s.u.u_m, false, mo);
        gl.uniform2f(P.s.u.u_px, 2 / gl.drawingBufferWidth, 2 / gl.drawingBufferHeight);
        gl.uniform1f(P.s.u.u_mpm, mpm);
        var pr = S.map.getPixelRatio();
        gl.uniform1f(P.s.u.u_su, modo === 1 ? 3 * pr : raggioPx(S.map.getZoom(), pr) + 2 * pr);
        va.lega(V.s); ist.draw(gl.TRIANGLE_STRIP, 4, nS);
        va.lega(prima);
      } catch (e) { spegni(e); }
    }
    // Il mezzo sotto il dito, dall'ultimo fotogramma: prima il bollino della sigla (sopra tutto: dal
    // piu' in alto, l'ultimo disegnato, con 3 px di margine), poi il piu' vicino entro toll px dal
    // mezzo (i blocchetti a meta' altezza).
    function vicino(pt, toll) {
      if (!haM || !ult.n || spento) return null;
      var meglio = null, dMin = toll * toll, j;
      for (j = ult.n - 1; j >= 0; j--) {
        if (!(ult.sw[j] > 0) || !schermo(ult.x[j], ult.y[j], modo === 1 ? ult.q[j] + 1.5 : 0)) continue;
        var sx = pt.x - pt0.x, sy = pt0.y - ult.su - pt.y;
        if (Math.abs(sx) <= ult.sw[j] / 2 + 3 && sy >= -3 && sy <= ult.sh[j] + 3) return ult.id[j];
      }
      for (j = ult.n - 1; j >= 0; j--) {
        if (!schermo(ult.x[j], ult.y[j], ult.q[j] / 2)) continue;
        var dx = pt0.x - pt.x, dy = pt0.y - pt.y, d2 = dx * dx + dy * dy;
        if (d2 < dMin) { dMin = d2; meglio = ult.id[j]; }
      }
      return meglio;
    }
    // Il prossimo fotogramma secondo la fonte (vedi in testa alla sezione).
    function avanti() {
      // muove falso: fermo, qualunque sia prossimo (la 2D lo lascia a 250 anche da ferma)
      if (!muove) return;
      if (prossimo == null || prossimo <= 0) { S.map.triggerRepaint(); return; }
      if (!isFinite(prossimo)) return;
      ferma();
      timer = setTimeout(function () { timer = 0; if (!liberato && S && S.map) S.map.triggerRepaint(); }, Math.min(prossimo, 60000));
    }
    function ferma() { if (timer) { clearTimeout(timer); timer = 0; } }
    function libera() {
      if (liberato) return;
      ferma();
      liberato = true; ok = false;
      try {
        if (gl) {
          ["b", "p", "s"].forEach(function (k) { if (P[k]) gl.deleteProgram(P[k].p); });
          Object.keys(B).forEach(function (k) { gl.deleteBuffer(B[k]); });
          if (va) Object.keys(V).forEach(function (k) { va.via(V[k]); });
          if (tex) gl.deleteTexture(tex);
        }
      } catch (e) {}
      P = {}; B = {}; V = {}; tex = null; atl = null; dati = null; datiS = null; gl = null;
      ult = { n: 0, x: null, y: null, q: null, sw: null, sh: null, su: 0, id: [], s: [], k: [] }; ang = { G: null, rete: null, cache: {} };
    }
    return {
      strato: { id: "tp-mezzi", type: "custom", renderingMode: "3d",
        onAdd: function (map, g) { inizia(g); },
        // i dati del fotogramma prima del disegno; con mezzi in movimento si chiede il prossimo
        prerender: function (g, m) {
          if (!ok || spento) return;
          try {
            riempi(m);
            if (!document.hidden && S && S.map) avanti();
          } catch (e) { spegni(e); }
        },
        render: function (g, m) { disegna(m); },
        onRemove: function () { libera(); } },
      sigle: { id: "tp-sigle", type: "custom", renderingMode: "2d", render: function (g, m) { disegnaSigle(m); } },
      vicino: vicino, libera: libera, ferma: ferma, stato: stato
    };
  }

  // ---------- API ----------
  function supportato() {
    try {
      var c = document.createElement("canvas");
      var gl = window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl"));
      if (!gl) return false;
      var lose = gl.getExtension("WEBGL_lose_context");
      if (lose) lose.loseContext();
      return true;
    } catch (e) { return false; }
  }

  function apri(opt) {
    if (S) chiudi();
    var c = prepara(opt);
    S = { opt: opt, el: opt.contenitore, reg: registro(opt), gen: 0, timer: [], tween: {}, st: {}, t: 1, sel: null, livello: "",
          pronta: false, map: null, ui: null, puntiFocus: null, focus: null, focusH: 0, focusOp: -1, focusRif: 0, etichette: [], marcatori: [], zoomArrivo: null,
          giu: { codice: null, carta: null, h: 0, o: 0, rif: 0 }, munOp: 1, fattori: { q: 1, a: 0 }, via: viaValida(opt.via), cicl: ciclValide(opt.ciclabili),
          tipi: copiaTipi(opt.tipiAttivi), munK: 0, munM: null, munCodici: [], munChiave: "", munKt: 0, munW: 10, munGen: 0, munFino: 0,
          romaH: {}, romaSu: false, romaFermo: null, hovM: null, veloOp: {}, veloG: {}, veloSalti: 0,
          lente: null, lenteAttesa: opt.lente && opt.lente.nome && opt.lente.nome !== "quartieri" ? opt.lente : null, pin: null, q15: null };
    // Con l'intro c'e' sempre il mosaico, anche se la 3D arriva a intro finita (attesa scaduta,
    // intro saltata): senza disegno la camera parte dall'inquadratura piatta di Roma della
    // creazione (posaIngresso non trova il disegno), e parti(true) o salta() decidono il resto.
    S.ingresso = opt.ingresso && opt.ingresso.disegno && opt.ingresso.pronta ? opt.ingresso : null;
    S.copri = !S.ingresso;
    S.el.classList.add("v3d");
    S.el.setAttribute("data-stato", "carico");
    // Un div nuovo per ogni apertura: MapLibre lega listener al suo contenitore e non tutti
    // si tolgono con map.remove(); cosi' contenitore e mappa vecchia si liberano insieme.
    var elMappa = document.createElement("div");
    elMappa.className = "v3d-mappa";
    S.el.appendChild(elMappa);
    try {
      S.map = creaMappa(elMappa, c);
    } catch (e) {
      errore("La vista 3D non è disponibile su questo dispositivo.");
      return false;
    }
    creaDom(S.el);
    var mio = S;
    // Tile della base che non arrivano (rete, blocco): la 3D vive lo stesso, la base e'
    // solo contesto; si contano e si segnano sul contenitore. Ogni altro errore resta in console.
    S.erroriBase = 0;
    S.map.on("error", function (ev) {
      if (S !== mio) return;
      if (erroreBase(ev)) { S.erroriBase++; S.el.setAttribute("data-base", "assente"); return; }
      if (window.console) console.error(ev && ev.error ? ev.error : ev);
    });
    S.map.on("webglcontextlost", function () { if (S === mio) errore("La vista 3D si è interrotta: torno alla mappa."); });
    S.map.on("click", function (ev) { if (S === mio) suClick(ev); });
    // Durante i movimenti le etichette si dissolvono (si ricalcolano a fermo)
    S.map.on("movestart", function () { if (S === mio) { chiudiPopup(); S.el.classList.add("v3d-in-moto"); } });
    S.map.on("move", function () { if (S === mio) quota(); });
    S.map.on("zoom", function () { if (S === mio) seguiZoom(); });
    S.map.on("zoomend", function () { if (S === mio) zoomFinito(); });
    S.map.on("moveend", function () {
      if (S !== mio) return;
      // a volo finito i gruppi si rifanno allo zoom vero, se diverso da quello previsto
      if (S.zoomArrivo != null) { S.zoomArrivo = null; zoomCambiato(); adeguaFocus(); }
      disponiEtichette(); S.el.classList.remove("v3d-in-moto");
    });
    S.onResize = function () { if (S === mio) adattaNome(); };
    S.map.on("resize", function () {
      if (S !== mio || S.dimInquadra === S.map.transform.width + "x" + S.map.transform.height) return;
      // Telefono: la barra dell'indirizzo che entra o esce durante il mosaico (e nei 2 s dopo)
      // non rifa' la camera (stessa larghezza, meno di 80 px d'altezza): la discesa ricalcola da
      // se' la camera finale se la finestra e' cambiata (camereMosaico).
      var M = S.mosaico, d = String(S.dimInquadra || "").split("x");
      if (M && (M.stato !== "finito" || performance.now() - (M.finito || 0) < 2000) &&
          +d[0] === S.map.transform.width && Math.abs(+d[1] - S.map.transform.height) < 80) return;
      S.timer.forEach(clearTimeout); S.timer = [setTimeout(riquadra, 250)];
    });
    window.addEventListener("resize", S.onResize);
    if (!opt.mobile) {
      S.map.on("mousemove", function (ev) {
        if (S !== mio || !S.map.getLayer("aree-fill")) return;
        // nella lente nessuna area si sceglie: niente mano ne' evidenza
        // (nella lente Ciclabili la mano sopra una pista che apre la sua scheda, in Trasporti sopra
        // un mezzo, una fermata o una linea)
        if (S.lente) {
          S.map.getCanvas().style.cursor = (lenteCicl() && bpColpo(ev.point)) || (lenteTrasp() && tpColpo(ev.point)) ||
            (lenteAcqua() && aqColpo(ev.point)) ? "pointer" : "";
          return;
        }
        // sopra una targhetta decide lei (mouseenter / mouseleave)
        if (ev.originalEvent && ev.originalEvent.target && ev.originalEvent.target.closest && ev.originalEvent.target.closest(".v3d-targa")) return;
        var hit = S.map.queryRenderedFeatures(ev.point, { layers: strati() })
          .filter(function (x) { return x.properties && toccabile(x.properties.codice); })[0];
        S.map.getCanvas().style.cursor = hit ? "pointer" : "";
        evidenzia(hit && S.livello === "roma" ? cache.byCode[hit.properties.codice].m : null);
      });
      S.map.getCanvas().addEventListener("mouseleave", function () { if (S === mio) evidenzia(null); });
    }
    // Layer e selezione appena lo stile e' pronto, senza aspettare le tile ("load"
    // aspetta anche la base raster: con OSM irraggiungibile la 3D restava vuota).
    function avvia() {
      if (S !== mio || S.avviata) return;
      S.avviata = true;
      aggiungiLayer(c);
      preparaEvidenza();
      S.map.once("render", function () { if (S === mio) S.disegnata = true; });
      if (S.copri) scopriBase();
      // la Caccia ai muri arrivata prima dell'avvio (3D aperta a partita in corso): la sua lente
      var ca = S.cmAttesa;
      S.cmAttesa = null;
      // Si parte dall'alto, piatti: la crescita e l'inclinazione sono l'ingresso.
      if (S.ingresso) attendiIngresso();
      else if (S.lenteAttesa) {
        // aperta gia' in una lente (link #3d/15=): la selezione resta per il ritorno, la camera
        // va su Roma inclinata o, con un disegno in attesa, sul disegno
        var la = S.lenteAttesa, qa = S.q15Attesa, ba = S.bpAttesa, ta = S.tpAttesa, aa = S.aqAttesa, va = S.cvAttesa;
        S.lenteAttesa = null; S.q15Attesa = null; S.bpAttesa = null; S.tpAttesa = null; S.aqAttesa = null; S.cvAttesa = null;
        S.sel = valida(opt.selezione);
        entraLente(la.nome, la);
        if (qa) quindici(qa);
        if (ba) biciplan(ba);
        if (ta) trasporti(ta);
        if (aa) acqua(aa);
        if (va) caldo(va);
        if (!S.lenteBox && !(aa && aa.inquadra) && !(va && va.inquadra)) cameraRoma();
      } else if (ca) S.sel = valida(opt.selezione);
      else applica(valida(opt.selezione));
      if (ca) caccia(ca);
    }
    if (S.map.isStyleLoaded()) avvia(); else S.map.once("style.load", avvia);
    // Rete di sicurezza: se in 15 s non c'e' nemmeno un fotogramma con le tessere, si torna alla 2D.
    // (Erano 8 s: su telefono con la rete d'aula affollata la 3D tornava alla 2D in 3 avvii su 6.)
    // Il conto parte solo a documento visibile: in una scheda di sfondo il browser sospende
    // i fotogrammi e la 3D non puo' disegnare.
    function armaGuardia() {
      clearTimeout(mio.guardia);
      if (document.hidden) return;
      mio.guardia = setTimeout(function () {
        if (S !== mio || (S.avviata && S.disegnata)) return;
        if (document.hidden) return;
        errore("La vista 3D non è partita: torno alla mappa.", false);
      }, 15000);
    }
    S.suVisibilita = function () { if (S === mio && !(S.avviata && S.disegnata)) armaGuardia(); };
    document.addEventListener("visibilitychange", S.suVisibilita);
    armaGuardia();
    return true;
  }

  // ---------- ingresso dall'intro: il mosaico (opt.ingresso, costanti in MOSAICO) ----------
  // Camera piatta, nord in alto, col contorno di Roma esattamente sul disegno dei municipi
  // (stessa proiezione, Web Mercator): il mondo e' largo 512 * 2^z px, e il disegno da
  // ovest a est e' largo d.width. false se il disegno non c'e' piu'.
  function posaIngresso() {
    var d = S && S.ingresso && S.ingresso.disegno();
    if (!d || !(d.width > 0)) return false;
    var r = S.map.getContainer().getBoundingClientRect();
    var no = maplibregl.MercatorCoordinate.fromLngLat([d.ovest, d.nord]), se = maplibregl.MercatorCoordinate.fromLngLat([d.est, d.sud]);
    var mondo = d.width / (se.x - no.x);
    var cx = no.x + (r.width / 2 - (d.left - r.left)) / mondo, cy = no.y + (r.height / 2 - (d.top - r.top)) / mondo;
    S.map.jumpTo({ center: new maplibregl.MercatorCoordinate(cx, cy).toLngLat(), zoom: Math.log(mondo / 512) / Math.LN2, pitch: 0, bearing: 0 });
    return true;
  }
  // Gli anelli del contorno di Roma dall'intro (opt.ingresso.contorno), controllati; null se
  // mancano (un'intro senza contorno: niente linea, il resto uguale).
  function contornoIngresso() {
    var a = null;
    try { a = S.ingresso.contorno ? S.ingresso.contorno() : null; } catch (e) { a = null; }
    if (!a || !a.length) return null;
    a = a.filter(function (r) { return r && r.length > 1 && r.every(function (q) { return q && isFinite(q[0]) && isFinite(q[1]); }); });
    return a.length ? a : null;
  }
  // L'aspetto della mappa fra quello del disegno (k 0: fondo crema, il solo contorno di Roma; il
  // resto velato) e
  // quello di sempre (k 1: base, maschera, confini dei municipi, contorno spento). Solo valori
  // costanti: nessuna tessera da rifare a ogni fotogramma.
  function mescola(a, b, k) {
    var x = parseInt(a.slice(1), 16), y = parseInt(b.slice(1), 16);
    var m = function (s) { var p = (x >> s) & 255, q = (y >> s) & 255; return Math.round(p + (q - p) * k); };
    return "rgb(" + m(16) + "," + m(8) + "," + m(0) + ")";
  }
  function aspetto(k) {
    var map = S.map, fine = k >= 1;
    map.setPaintProperty("fondo", "background-color", fine ? FONDO : mescola(MOSAICO.fondo, FONDO, k));
    map.setPaintProperty("copri-base", "fill-opacity", fine ? 0 : Math.min(1 - VELATO, 1 - k));
    map.setPaintProperty("maschera", "fill-opacity", fine ? MASCHERA.opacita : Math.max(VELATO, MASCHERA.opacita * k));
    map.setPaintProperty("mun-line", "line-opacity", fine ? MUN_LINEA : Math.max(VELATO, MUN_LINEA * k));
    if (map.getLayer("contorno")) {
      map.setPaintProperty("contorno", "line-opacity", fine ? 0 : 1 - k);
      if (fine) map.setLayoutProperty("contorno", "visibility", "none");
    }
  }
  function copia(o) { var r = {}; Object.keys(o).forEach(function (k) { r[k] = o[k]; }); return r; }
  // Le due camere del mosaico (inclinata coi tetti alti; quella di cameraRoma per la discesa),
  // calcolate prima del via, sotto l'intro: a 4x di CPU ciascun calcolo prendeva 20-40 ms nel
  // fotogramma del via e in quello della discesa. Si rifanno solo se cambiano finestra o margini
  // (cartiglio della 2D, card della guida): allinea, via e discesa controllano.
  function camereMosaico(M) {
    var p = padding(), k = S.map.transform.width + "x" + S.map.transform.height + ":" + [p.top, p.bottom, p.left, p.right].join(",");
    if (M.chiave === k) return;
    M.chiave = k;
    M.cam = neiLimiti(arrivoCamera(cache.romaGeo, cache.romaBox, MOSAICO.pitch, 12, 0, function () { return H_TIPO.RIONE * MOSAICO.tetti; }, ROMA_BEARING));
    M.arrivo = neiLimiti(arrivoRoma());
  }
  // La camera dove la 3D di sempre si ferma volando su `cam`: zoom minimo e limiti del
  // trascinamento di sempre (ZOOM_MIN, limiti), applicati come li applica MapLibre (prima lo
  // zoom, poi il centro). Nelle finestre strette coi margini del desktop (768x1024: 432 px di
  // mappa) Roma non entra nei limiti e arrivoCamera chiede uno zoom piu' basso di quello
  // permesso; vola lo passa a MapLibre, che si ferma al limite, mentre il mosaico vola senza
  // limiti e ci arrivava davvero (Roma un puntino, la discesa sull'Italia, poi lo scatto a
  // limiti ripristinati). Dove la camera e' gia' nei limiti non cambia nulla.
  function neiLimiti(cam) {
    var tr = S.map.transform.clone();
    tr.minZoom = ZOOM_MIN;
    tr.setMaxBounds(maplibregl.LngLatBounds.convert(limiti(cache)));
    tr.bearing = cam.bearing; tr.pitch = cam.pitch;
    tr.zoom = cam.zoom;
    tr.center = maplibregl.LngLat.convert(cam.center);
    return { center: [tr.center.lng, tr.center.lat], zoom: tr.zoom, bearing: cam.bearing, pitch: cam.pitch };
  }

  // Sotto l'intro: la posa del disegno con il suo aspetto (gli strati nascono cosi', vedi
  // creaMappa e aggiungiLayer), aree a terra spente, tessere di Roma parcheggiate sopra la
  // camera e color crema. Pronta appena aree, tessere e contorno sono nelle tessere della mappa
  // e disegnati: niente idle, niente tile OSM (la base arriva intanto, per la discesa).
  // S.mosaico.stato: "attesa" -> "pronta" -> "via" (parti, dentro applica) -> "corso" -> "finito".
  function attendiIngresso() {
    var mio = S, sel = valida(S.opt.selezione), P = MOSAICO.parcheggio;
    var M = S.mosaico = { stato: "attesa", tessere: {} };
    posaIngresso();
    // il confine acceso che applica scrive a Roma (nessuno), scritto ora con le sorgenti ancora
    // vuote: al via e' lo stesso valore e le tessere dei municipi non si rifanno
    S.map.setPaintProperty("mun-focus", "line-opacity", ["case", ["==", ["get", "m"], -1], 1, 0]);
    Object.keys(cache.byCode).forEach(function (k) {
      M.tessere[k] = { k: k, b: P, h: P, c: 0, v: 0 };
      S.map.setFeatureState({ source: "roma", id: k }, { b: P, h: P, c: 0 });
    });
    // Lo strato delle tessere si accende ora, sotto l'intro ancora coperta, con tutte le
    // tessere parcheggiate sopra la camera (nessuna a schermo): programma della scheda video e
    // buffer si preparano qui. Acceso solo al via, il primo disegno fermava la pagina fino a
    // mezzo secondo (misurato a 390 px, a cache fredda) proprio mentre la camera partiva.
    S.romaOp = 1;
    S.map.setPaintProperty("roma-ext", "fill-extrusion-opacity", S.romaOp);
    var parti = function (breve) {
      if (S !== mio || S.mosaico !== M || M.stato !== "pronta") return;
      M.stato = "via";
      M.cfg = breve === true ? MOSAICO.solo : (S.ingresso && S.ingresso.breve ? MOSAICO.breve : MOSAICO.normale);
      applica(sel);
    };
    var salta = function () {
      if (S !== mio || S.mosaico !== M) return;
      if (M.stato === "pronta") parti();
      if (M.stato === "corso") chiudiMosaico(true);
    };
    var allinea = function () { if (S === mio && !S.sel) { posaIngresso(); camereMosaico(M); } };
    var servono = ["aree", "roma"].concat(S.map.getSource("contorno") ? ["contorno"] : []);
    // isSourceLoaded e' vero anche prima che la mappa chieda le tessere: servono anche le feature
    var caricate = function () { return servono.every(function (id) { return S.map.isSourceLoaded(id) && S.map.querySourceFeatures(id).length > 0; }); };
    // intanto che il worker prepara le tessere, uno per fotogramma, i calcoli che il via e la
    // fine farebbero di colpo: le camere, poi i posti delle targhette dei municipi (postiMun,
    // gli stessi di sempre, in cache)
    var prima = Object.keys(cache.munGeo);
    (function guarda() {
      if (S !== mio || S.mosaico !== M || M.stato !== "attesa") return;
      if (!caricate()) {
        if (!M.chiave) camereMosaico(M); else if (prima.length) postiMun(+prima.shift());
        requestAnimationFrame(guarda);
        return;
      }
      // il primo fotogramma con le tessere caricate
      S.map.once("render", function () {
        if (S !== mio || S.mosaico !== M || M.stato !== "attesa") return;
        camereMosaico(M);
        M.stato = "pronta";
        S.ingresso.pronta(allinea, parti, salta);
      });
      S.map.triggerRepaint();
    })();
  }

  // Al via (da applica, a Roma): per ogni tessera il momento di partenza (finestra del suo
  // tipo, dal Campidoglio verso l'esterno) e la caduta in metri; poi un fotogramma alla volta
  // passoMosaico muove camera, tessere, impronte, conteggi e discesa, tutto dallo stesso orologio.
  function avviaMosaico() {
    var M = S.mosaico, cfg = M.cfg, ing = S.ingresso;
    M.stato = "corso";
    if (S.opt.riduciMovimento) {
      // l'intro non c'e' mai con la riduzione del movimento: per prudenza si arriva e basta
      chiudiMosaico(true);
      if (ing && ing.composta) ing.composta();
      return;
    }
    var z0 = S.map.getZoom(), p0 = S.map.getPitch();
    camereMosaico(M);
    // distanza dal Campidoglio (km, sul piano: conta l'ordine), normalizzata per tipo
    var cx = MOSAICO.centro[0], cy = MOSAICO.centro[1], kx = 111.32 * Math.cos(cy * Math.PI / 180), dist = {}, max = {};
    var attive = Object.keys(cache.byCode).filter(tipoAttivo);
    attive.forEach(function (k) {
      var e = cache.byCode[k], b = e.box, x = ((b[0] + b[2]) / 2 - cx) * kx, y = ((b[1] + b[3]) / 2 - cy) * 110.54;
      dist[k] = Math.sqrt(x * x + y * y);
      max[e.p.tipo] = Math.max(max[e.p.tipo] || 0, dist[k]);
    });
    M.lista = []; M.atterrate = {}; M.totali = {}; M.giu = 0; M.ultimo = 0;
    Object.keys(H_TIPO).forEach(function (t) { M.atterrate[t] = 0; M.totali[t] = 0; });
    var seno30 = Math.sin(Math.PI / 6), W = S.map.transform.width;
    var px = cfg.pxTel + (cfg.px - cfg.pxTel) * Math.max(0, Math.min(1, (W - 390) / 210));
    attive.forEach(function (k) {
      var e = cache.byCode[k], tipo = e.p.tipo, fin = cfg.tipi[tipo] || cfg.tipi.QUARTIERE, hsh = 0;
      for (var i = 0; i < k.length; i++) hsh = (hsh * 31 + k.charCodeAt(i)) % 1009;
      var t0 = fin[0] + (fin[1] - fin[0]) * Math.pow(dist[k] / (max[tipo] || 1), 0.9) + (hsh / 1008 * 2 - 1) * cfg.scarto;
      t0 = Math.max(fin[0], Math.min(fin[1], t0));
      var t = M.tessere[k];
      t.tipo = tipo; t.H = H_TIPO[tipo] || H_TIPO.QUARTIERE; t.t0 = t0; t.giu = false;
      t.tetti = tipo === "RIONE" ? MOSAICO.tettiRioni : MOSAICO.tetti;
      M.lista.push(t);
      M.totali[tipo] = (M.totali[tipo] || 0) + 1;
      M.ultimo = Math.max(M.ultimo, t0 + cfg.caduta);
    });
    // La camera si posa quando cade l'ultima tessera, mai prima di `camera` ms: posata prima,
    // restava ferma quasi un secondo mentre cadevano le zone funzionali.
    M.durCamera = Math.max(cfg.camera, M.ultimo - cfg.attesa);
    M.lista.forEach(function (t) {
      // La caduta in metri che fa `px` px a schermo con la camera prevista a meta' caduta (la
      // stessa curva della camera): un tratto verticale a schermo e' circa metri / mpp *
      // sin(inclinazione); sotto i 30 gradi vale quello dei 30 (cadute brevi, mai enormi).
      var e = cache.byCode[t.k], q = curvaSu((t.t0 + cfg.caduta / 2 - cfg.attesa) / M.durCamera);
      var z = z0 + (M.cam.zoom - z0) * q, p = p0 + (M.cam.pitch - p0) * q;
      t.D = px * mppA((e.box[1] + e.box[3]) / 2, z) / Math.max(seno30, Math.sin(p * Math.PI / 180));
    });
    // la discesa parte un attimo prima dell'ultimo atterraggio; si chiude a discesa finita e
    // a tessere assestate
    M.discesa = Math.max(cfg.attesa, M.ultimo - cfg.anticipo);
    M.fine = Math.max(M.discesa + cfg.discesa, M.ultimo + cfg.assesta);
    // lo strato e' acceso da attendiIngresso; da qui le sue tessere si toccano
    S.romaSu = true;
    M.t0 = performance.now();
    passoMosaico();
  }
  // Un fotogramma del mosaico. Per tessera in moto una sola scrittura sulle tessere di Roma
  // ({ b, h, c }) e, mentre l'impronta si accende, una sulle aree ({ v }); le tessere ferme non
  // si riscrivono (nella discesa si muovono tutte: i tetti scendono a 1x).
  function passoMosaico() {
    if (!S || !S.mosaico || S.mosaico.stato !== "corso") return;
    S.tween.mosaico = null;
    var M = S.mosaico, cfg = M.cfg, map = S.map, ing = S.ingresso, e = performance.now() - M.t0;
    if (!M.camera && e >= cfg.attesa) {
      M.camera = true;
      map.easeTo(Object.assign({ duration: M.durCamera, easing: curvaSu, essential: true }, M.cam));
    }
    var kd = 0;
    if (e >= M.discesa) {
      if (!M.scende) {
        // la camera di cameraRoma (gia' pronta, se finestra e margini non sono cambiati)
        M.scende = true;
        camereMosaico(M);
        S.camArrivo = M.arrivo;
        map.easeTo(Object.assign({ duration: cfg.discesa, easing: curvaSeno, essential: true }, M.arrivo));
      }
      kd = curvaSeno((e - M.discesa) / cfg.discesa);
      if (kd < 1) aspetto(kd);
    }
    var nuove = false, giu = M.giu, sq = MOSAICO.schiaccia, ti = MOSAICO.tinta;
    M.lista.forEach(function (t) {
      var u = e - t.t0, molt = t.tetti + (1 - t.tetti) * kd, b, h, c, v;
      if (u < 0) return;                                   // ancora parcheggiata
      if (u < cfg.caduta) {
        var q = u / cfg.caduta, qc = Math.min(1, q / 0.35), qv = Math.max(0, (q - 0.4) / 0.6);
        b = t.D * (1 - q * q * (2 - q));                   // parte piano, arriva a velocita' media
        h = b + t.H * molt;
        c = ti + (1 - ti) * (1 - (1 - qc) * (1 - qc));     // gia' tinta, piena nel primo 35%
        v = qv * qv * (3 - 2 * qv);                        // l'impronta nell'ultimo tratto
      } else {
        if (!t.giu) { t.giu = true; M.atterrate[t.tipo]++; giu++; nuove = true; }
        // assestamento: giu' di `schiaccia` in fretta, poi piano su fino all'altezza d'arrivo, mai oltre
        var w = (u - cfg.caduta) / cfg.assesta;
        var s = w >= 1 ? 0 : (w < 0.3 ? Math.sin(w / 0.3 * Math.PI / 2) : Math.pow(Math.cos((w - 0.3) / 0.7 * Math.PI / 2), 2));
        b = 0; h = t.H * molt * (1 - sq * s); c = 1; v = 1;
      }
      // nella discesa le tessere ferme si riscrivono solo se il tetto si sposta di almeno 1 m
      // (agli estremi della curva quasi mai): i valori esatti li scrive fineMosaico
      var ferma = b === 0 && t.b === 0 && c === t.c && Math.abs(h - t.h) < 1;
      if (!ferma && (b !== t.b || h !== t.h || c !== t.c)) {
        t.b = b; t.h = h; t.c = c;
        map.setFeatureState({ source: "roma", id: t.k }, { b: b, h: h, c: c });
      }
      if (v !== t.v) { t.v = v; map.setFeatureState({ source: "aree", id: t.k }, { v: v }); }
      S.romaH[t.k] = h;
    });
    M.giu = giu;
    if (nuove && ing && ing.conta) ing.conta(copia(M.atterrate), copia(M.totali));
    if (!M.composta && giu >= M.lista.length) {
      M.composta = true;
      cartiglioRoma();
      if (ing && ing.composta) ing.composta();
    }
    // si chiude a camera ferma (la discesa di MapLibre parte un fotogramma dopo questo orologio)
    if (e >= M.fine && (!map.isEasing() || e >= M.fine + 1000)) { fineMosaico(); return; }
    S.tween.mosaico = requestAnimationFrame(passoMosaico);
  }
  // Tutte le tessere ferme: al loro posto e a colore pieno, impronte accese per i tipi attivi
  // (partito), o a terra senza altezza se il mosaico non era partito. Lo stato e' quello che
  // lasciano romaSu e visibilita a Roma (S.romaH, S.st, S.t, opacita' dello strato).
  function tessereAPosto(M, partito) {
    Object.keys(cache.byCode).forEach(function (k) {
      var t = M.tessere[k] || (M.tessere[k] = { k: k }), h = partito ? hRoma(k) : 0;
      if (t.b !== 0 || t.h !== h || t.c !== 1) {
        t.b = 0; t.h = h; t.c = 1;
        S.map.setFeatureState({ source: "roma", id: k }, { b: 0, h: h, c: 1 });
      }
      S.romaH[k] = h;
      if (!partito) return;
      var vis = tipoAttivo(k) ? 1 : 0;
      if (t.v !== vis) { t.v = vis; S.map.setFeatureState({ source: "aree", id: k }, { v: vis }); }
      if (vis) S.st[k] = { vis0: 1, vis: 1 }; else delete S.st[k];
    });
    if (partito) S.t = 1;
    scriviRoma({});
  }
  // Roma composta e discesa finita: la 3D di sempre, coi suoi limiti, le targhette e pronta.
  function fineMosaico() {
    var M = S.mosaico;
    M.stato = "finito"; M.finito = performance.now();
    tessereAPosto(M, true);
    aspetto(1);
    sciogliIngresso();
    mostraTarghette();
    // le targhette entrano in 200 ms (animazione della pagina, nessuno stile lasciato sull'elemento)
    S.etichette.forEach(function (e) {
      if (e.el.animate) e.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: "ease-out" });
    });
    segnaPronta("mosaico");
  }
  // Il mosaico lascia subito il posto alla 3D di sempre (nessuna animazione). salto (salta(), o
  // un filtro a mosaico in corso): anche camera, cartiglio, targhette e pronta, come a discesa
  // finita; senza, ci pensa applica, che l'ha chiamata. Interrotto dopo il via (una selezione
  // da fuori), l'intro riceve comunque composta: non resta mai appesa.
  function chiudiMosaico(salto) {
    var M = S.mosaico, ing = S.ingresso;
    if (!M || M.stato === "finito") return;
    var partito = M.stato === "corso";
    M.stato = "finito"; M.finito = performance.now();
    if (S.tween.mosaico) { cancelAnimationFrame(S.tween.mosaico); S.tween.mosaico = null; }
    if (salto) {
      camereMosaico(M);
      S.camArrivo = M.arrivo;
      S.map.jumpTo(M.arrivo);
    }
    tessereAPosto(M, partito);
    aspetto(1);
    sciogliIngresso();
    if (salto) {
      M.composta = true;
      cartiglioRoma();
      mostraTarghette();
      S.manca = {};
      segnaPronta();
    } else if (partito && !M.composta) {
      M.composta = true;
      if (ing && ing.composta) ing.composta();
    }
  }
  // A Roma composta (o lasciando l'ingresso) la 3D torna ai suoi limiti.
  function sciogliIngresso() {
    if (!S.ingresso) return;
    S.ingresso = null;
    S.map.setMinZoom(ZOOM_MIN);
    S.map.setMaxBounds(limiti(cache));
  }

  // La via aperta nella 2D: { nome, linee: [[[lon, lat], ...], ...] } o null. Si dipinge sul
  // tetto delle tessere che attraversa (anche l'uscente, che scende con la sua).
  function viaValida(v) { return v && v.nome && v.linee && v.linee.length ? v : null; }
  function via(v) {
    if (!S) return;
    S.via = viaValida(v);
    rifaiTetti(); aTerra();
  }
  // La carta della attiva sempre (torna su se si riapre la stessa area); la uscente solo
  // mentre si vede: a terra non torna piu' attiva, e spesso e' la stessa carta della attiva,
  // preparata in anticipo (preparaGiu). Ogni rifai e' una tela nuova fino a 4096 px di lato.
  function rifaiTetti() {
    if (S.carta && S.carta.rifai) S.carta.rifai();
    var g = S.giu.carta;
    if (g && g !== S.carta && S.giu.h >= 2 && g.rifai) g.rifai();
  }
  // Le piste ciclabili della 2D (o null): ogni tratto col suo riquadro, calcolato una volta.
  // Come per la via, si ridipingono le carte del tetto (rifaiTetti) senza ricaricare le tile.
  function ciclValide(d) {
    if (!d || !(d.piste || d.corsie)) return null;
    var tratti = [];
    [[d.piste, false], [d.corsie, true]].forEach(function (x) {
      (x[0] || []).forEach(function (l) { if (l && l.length > 1) tratti.push({ l: l, b: rettangolo(l), corsia: x[1] }); });
    });
    return tratti.length ? { tratti: tratti } : null;
  }
  function ciclabili(d) {
    if (!S) return;
    S.cicl = ciclValide(d);
    rifaiTetti(); aTerra();
  }

  function chiudi() {
    if (!S) return;
    var s = S;
    S = null;
    Object.keys(s.tween).forEach(function (k) { if (s.tween[k]) cancelAnimationFrame(s.tween[k]); });
    s.timer.forEach(clearTimeout);
    clearTimeout(s.guardia);
    clearTimeout(s.tZoom);
    if (s.suVisibilita) document.removeEventListener("visibilitychange", s.suVisibilita);
    if (s.onResize) window.removeEventListener("resize", s.onResize);
    if (s.tpVis) document.removeEventListener("visibilitychange", s.tpVis);
    (s.etichette || []).forEach(function (e) { try { e.marker.remove(); } catch (x) {} });
    chiudiFoto(s);
    // i mezzi: buffer, programmi, texture e atlante, prima che la mappa perda il contesto; via le funzioni della 2D
    if (s.mz) s.mz.libera();
    s.mz = null; s.tpFonte = null; s.tpAttesa = null;
    if (s.tp) { s.tp.fotogramma = null; s.tp.rete = null; s.tp = null; }
    try { if (s.map) s.map.remove(); } catch (e) {}
    s.el.innerHTML = "";
    s.el.classList.remove("v3d");
    s.el.removeAttribute("data-stato");
  }

  window.Vista3D = {
    supportato: supportato,
    apri: apri,
    chiudi: chiudi,
    seleziona: function (sel) {
      if (S && S.map && S.map.getLayer("aree-fill")) {
        // la lente della caccia non e' scelta dalla persona: una selezione ne esce e ci vola
        if (S.lente && S.lente.nome === "caccia") { S.sel = valida(sel); esciLente(); }
        else if (S.lente) S.sel = valida(sel); else applica(valida(sel));
      }
      else if (S) S.opt.selezione = sel;
    },
    lente: function (nome, opz) {
      if (!S) return;
      var piatta = !!nome && nome !== "quartieri";
      if (!S.avviata || !S.map.getLayer("aree-fill")) {
        S.lenteAttesa = piatta ? Object.assign({ nome: nome }, opz || {}) : null;
        if (!piatta) S.q15Attesa = null;
        return;
      }
      if (piatta) entraLente(nome, opz); else esciLente();
    },
    quindici: quindici,
    biciplan: biciplan,
    trasporti: trasporti,
    acqua: acqua,
    caldo: caldo,
    caccia: caccia,
    // la fonte dei mezzi resta anche prima dell'avvio: si legge solo a fotogramma
    mezzi: function (fonte) {
      if (!S) return;
      S.tpFonte = typeof fonte === "function" ? fonte : null;
      if (S.map) S.map.triggerRepaint();
    },
    mezziSporchi: function () { if (S && S.map) { if (S.mz) S.mz.ferma(); S.map.triggerRepaint(); } },
    proietta: function (ll) {
      if (!S || !S.map || !ll || !isFinite(ll[0]) || !isFinite(ll[1])) return null;
      var p = S.map.project([+ll[0], +ll[1]]);
      return p && isFinite(p.x) && isFinite(p.y) ? { x: p.x, y: p.y } : null;
    },
    trasportiStato: function () {
      if (!S || !S.map || !S.map.getLayer("tp-metro")) return null;
      var T = S.tp || {}, m = S.mz ? S.mz.stato : {};
      return { strati: TP_STRATI.filter(function (id) { return S.map.getLayoutProperty(id, "visibility") === "visible"; }),
               linee: T.nLinee || 0, fermate: T.nFermate || 0, accesa: !!T.accesa, mezzi: m.mezzi || 0, disegnati: m.disegnati || 0 };
    },
    filtraTipi: filtraTipi,
    attiveCambiate: attiveCambiate,
    via: via,
    ciclabili: ciclabili,
    chiudiPopup: chiudiPopup,
    selezione: function () { return S ? S.sel : null; },
    mappa: function () { return S ? S.map : null; },   // per i test e le misure
    // per i test: opacita' dei due veli, buchi cambiati sotto un velo visibile e, dato un
    // punto [lon, lat], quale velo lo copre (fuori dal suo buco)
    velo: function (ll) {
      if (!S || !S.veloOp) return null;
      var copre = function (id) {
        var g = S.veloG[id];
        return !(ll && g && poligoni(g).some(function (pol) { return dentroAnello(ll[0], ll[1], pol[0]); }));
      };
      return { velo: opacita("velo"), vecchio: opacita("velo-vecchio"), salti: S.veloSalti,
               copre: ll ? { velo: copre("velo"), vecchio: copre("velo-vecchio") } : null };
    },
    // per i test: quante righe prende un nome nel cartiglio (lo rimette com'era)
    misuraNome: function (nome, medio) {
      if (!S || !S.ui) return null;
      var el = S.ui.nome, prima = el.textContent, primaMedio = el.classList.contains("v3d-nome-medio");
      el.textContent = medio ? nome : titolo(nome); el.classList.toggle("v3d-nome-medio", !!medio);
      adattaNome();
      var lh = parseFloat(getComputedStyle(el).lineHeight), r = { righe: Math.round(el.scrollHeight / lh), px: parseFloat(getComputedStyle(el).fontSize) };
      el.textContent = prima; el.classList.toggle("v3d-nome-medio", primaMedio); adattaNome();
      return r;
    },
    stato: function () {
      return { aperta: !!S, pronta: !!(S && S.pronta), livello: S ? S.livello : "", munK: S ? S.munK : 0,
               lente: S ? (S.lente ? S.lente.nome : (S.lenteAttesa ? S.lenteAttesa.nome : "quartieri")) : "" };
    },
    quindiciStato: function () {
      if (!S) return null;
      var q = S.q15 || {};
      return { punto: q.punto || null, linee: (q.linee || []).length, alone: S.aloneTela ? { w: S.aloneTela.w, h: S.aloneTela.h, metri: Math.round(S.aloneTela.largo) } : null,
               servizi: S.modoServizi === "lente" ? (S.puntiFocus || []).length : 0, segni: S.modoServizi === "lente" ? (S.marcatori || []).length : 0 };
    },
    biciplanStato: function () {
      if (!S || !S.map || !S.map.getLayer("bp-grab")) return null;
      var B = S.bp || {};
      return { strati: BP_STRATI.map(function (x) { return x.l.id; }).filter(function (id) { return S.map.getLayoutProperty(id, "visibility") === "visible"; }),
               sel: !!B.sel, via: !!B.via, tratte: B.linee ? (B.linee.tratte || []).length : 0 };
    },
    acquaStato: function () {
      if (!S || !S.map || !S.map.getLayer("aq-nasoni")) return null;
      var A = S.aq || {};
      return { strati: AQ_STRATI.map(function (x) { return x[0]; }).filter(function (id) { return S.map.getLayoutProperty(id, "visibility") === "visible"; }),
               punti: A.punti ? A.punti.length : 0, sel: A.sel || 0 };
    },
    caldoStato: function () {
      if (!S || !S.map || !S.map.getLayer("cv-fill")) return null;
      return { strati: CV_STRATI.filter(function (id) { return S.map.getLayoutProperty(id, "visibility") === "visible"; }),
               aree: S.cvAree ? Object.keys(S.cvAree).length : 0, scelta: S.map.getFilter("cv-scelta")[2] || null };
    },
    // per i test: la chiave del punto sotto un punto della mappa nella lente Acqua (come il tocco)
    acquaColpo: function (x, y) { return S && S.map ? aqColpo({ x: x, y: y }) : null; },
    // per i test: cosa c'e' sotto un punto della mappa nella lente Ciclabili (come il tocco)
    biciplanColpo: function (x, y) { return S && S.map ? bpColpo({ x: x, y: y }) : null; },
    // il tetto della tessera d'area: "carta" (le tile OSM), "colore" (il pieno del municipio) o ""
    tetto: function () { return S && S.carta && S.focusVis === "visible" ? (S.carta.pronta ? "carta" : "colore") : ""; },
    // per i test: il nome della via dipinta sul tetto della tessera d'area, o ""
    viaSulTetto: function () { return S && S.carta && S.focusVis === "visible" ? (S.carta.via || "") : ""; },
    // per i test: i tratti di piste e corsie il cui riquadro tocca quello della tessera d'area,
    // contati prima del ritaglio sul contorno. Non dice quanti se ne vedono (per quello si
    // contano i pixel verdi della carta), solo che la carta e' stata ridipinta con le piste
    pisteNelRiquadro: function () { return S && S.carta && S.focusVis === "visible" ? (S.carta.piste || 0) : 0; }
  };
})();
