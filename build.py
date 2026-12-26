#!/usr/bin/env python3
"""
Builder della mappa "Quartieri di Roma 2026": esploratore pubblico della nuova
geografia amministrativa di Roma, nella palette amaranto (senza il marchio di Roma
Capitale). Un progetto di Urbe Hub con i dati aperti di Roma Capitale.

I dati arrivano gia' neutri (geometria e superficie) e stanno in data/. La neutralita'
del bundle e' blindata da:
  1. la whitelist delle properties (sotto), che ricostruisce le FeatureCollection
     tenendo solo i campi geografici consentiti, scartando tutto il resto;
  2. il gate a pattern check_zero_footprint.py, eseguito sul bundle finale (importato
     in modo facoltativo: i termini stanno in zero_footprint_termini.json, se presente).

Consuma SOLO input dentro questa cartella:
  - data/quartieri-2026.simplified.geojson  (quartieri/rioni/zone funzionali)
  - data/municipi-roma.geojson              (confini dei 15 municipi)
  - data/strade/*.json                      (stradario incrociato con le aree:
                                             copiato accanto al bundle, la mappa
                                             lo carica solo quando si cerca una via)
  - data/servizi/servizi.json               (servizi del focus e dei 15 minuti: Piano dei
                                             Servizi piu' scuole e presidi, da
                                             importa_servizi.py; copiato accanto al
                                             bundle, la mappa lo carica solo al primo
                                             focus o alla prima citta' dei 15 minuti)
  - data/rete/                              (rete pedonale OSM in riquadri, fuori da
                                             git: prepara_rete_pedonale.py; senza, la mappa
                                             esce senza "A piedi in 15 minuti", e con
                                             --produzione la build fallisce)
  - data/copertura/copertura.json           (metri a piedi ai servizi essenziali per
                                             esagono abitato, formato v2, validato campo per
                                             campo: prepara_copertura_15_minuti.py; copiato
                                             sempre accanto al bundle per la pagina dei 15
                                             minuti; nella mappa lo strato resta spento con
                                             COPERTURA_NEL_RILASCIO; con --produzione la
                                             build fallisce se manca)
  - data/servizi/parchi-bordo.json          (parchi e ville col perimetro, per i 15 minuti
                                             misurati dal bordo: prepara_parchi_bordo.py;
                                             copiato con i servizi, entra nel loro hash)
  - data/antenne/                           (antenne.json e civici.json da prepara_antenne.py, con
                                             antenne.template.html: pagina dist/antenne/, beta;
                                             senza i dati o con ANTENNE_NEL_RILASCIO spento
                                             la build esce senza)
  - data/municipi-in-cifre.json             (due cifre per municipio nel suo riquadro:
                                             spesa per abitante e progetti PNRR e Giubileo
                                             2025, da prepara_municipi_in_cifre.py; inlinato)
  - icone/*.svg                             (icone dei servizi, tessere da app con
                                             l'illustrazione centrata: inlinate nel bundle,
                                             una per categoria, vedi CATEGORIA_ICONA; si
                                             rifanno con icone/prepara_icone_app.py)
  - vendor/leaflet.css, vendor/leaflet.js   (libreria vendorizzata, licenza in vendor/leaflet/)
  - vendor/fonts/                           (Montserrat, licenza OFL accanto)
  - brand/urbe-hub-donor.png                (logo Urbe Hub)
  - brand/og.png                            (anteprima social, facoltativa)
  - quindici-minuti.template.html           (la pagina "La Roma dei 15 minuti", servita su
                                             /15-minuti: stessi font, Leaflet e statistiche
                                             della mappa; legge copertura.json da sola)
  - data/copertura/classifica.json          (le aree della pagina dei 15 minuti, da
                                             prepara_classifica_15_minuti.py: scritte nella
                                             pagina, riga per riga, validate campo per campo)
  - brand/og-15-minuti.png                  (anteprima social della pagina, facoltativa)
  - traccia.js                              (MAPPA_TRACCIA, la porta delle statistiche:
                                             inlinata nella testata di tutte e due le pagine)

Scrive anche dist/vercel.json: dati a parte (strade, servizi, rete) con cache lunga
e immutabile, richiesti dalla mappa con ?v=<hash corto del contenuto> (VERSIONI);
index.html senza cache lunga; header di sicurezza; noindex anche come header, oltre al meta.

Statistiche anonime (Umami sul nostro server): solo se STATISTICHE_WEBSITE_ID (o la variabile
MAPPA_STATISTICHE_ID) e' pieno; senza, nel bundle non entra nessuno script di statistiche.

Uso:
    python3 build.py               # anteprima: noindex (meta e header)
    python3 build.py --produzione  # indicizzabile; fallisce se manca data/rete/ o data/rete-bici/
    python3 build.py --produzione --senza-bici  # produzione col solo "a piedi", per scelta

Variabile d'ambiente MAPPA_DIST: cartella di uscita diversa da dist/.
Variabile d'ambiente MAPPA_TPL_REMOTO: origine remota dei dati della lente Trasporti (vedi TPL_REMOTO).
"""

import base64
import contextlib
import datetime
import hashlib
import io
import json
import math
import os
import re
import shutil
import sys
from html import escape as html_escape
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent

if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))
try:
    from check_zero_footprint import check as check_zero_footprint
except ImportError:
    # Il gate e' facoltativo: senza, la build prosegue e lo dice una volta.
    print("Avviso: check_zero_footprint.py non trovato, build senza gate.", file=sys.stderr)

    def check_zero_footprint(path, strade=False, servizi=False):
        return 0

TEMPLATE_PATH = SCRIPT_DIR / "mappa-quartieri.template.html"
# Cartella di uscita: dist/ di default, MAPPA_DIST per costruire altrove senza toccarla.
DIST_DIR = Path(os.environ.get("MAPPA_DIST", SCRIPT_DIR / "dist")).resolve()
OUTPUT_PATH = DIST_DIR / "index.html"
STRADE_SRC = SCRIPT_DIR / "data" / "strade"
STRADE_OUT = DIST_DIR / "strade"
SERVIZI_SRC = SCRIPT_DIR / "data" / "servizi"
SERVIZI_OUT = DIST_DIR / "servizi"
ICONE_SRC = SCRIPT_DIR / "icone"
OG_SRC = SCRIPT_DIR / "brand" / "og.png"
OG_OUT = DIST_DIR / "og.png"
LEAFLET_LICENSE_SRC = SCRIPT_DIR / "vendor" / "leaflet" / "LICENSE"
LEAFLET_LICENSE_OUT = DIST_DIR / "leaflet-LICENSE.txt"
OFL_SRC = SCRIPT_DIR / "vendor" / "fonts" / "OFL.txt"
OFL_OUT = DIST_DIR / "OFL.txt"
META_NOINDEX = '<meta name="robots" content="noindex, nofollow">'
RETE_SRC = SCRIPT_DIR / "data" / "rete"
RETE_OUT = DIST_DIR / "rete"
# 15 minuti in bici: rete a parte (prepara_rete_bici.py, ~20 MB, fuori da git come la pedonale)
# e piste ciclabili da mostrare sulla mappa (~0,1 MB, nel repository).
RETE_BICI_SRC = SCRIPT_DIR / "data" / "rete-bici"
RETE_BICI_OUT = DIST_DIR / "rete-bici"
CICLABILI_SRC = SCRIPT_DIR / "data" / "ciclabili" / "ciclabili.json"
BICIPLAN_SRC = SCRIPT_DIR / "data" / "ciclabili" / "biciplan.json"
# Lente Acqua (prepara_acqua.py): fontanelle e case dell'acqua, in dist/acqua/ (cache lunga).
ACQUA_SRC = SCRIPT_DIR / "data" / "acqua" / "acqua.json"
ACQUA_OUT = DIST_DIR / "acqua"
# Lente Caldo (prepara_caldo.py): suolo e vegetazione per area, in dist/caldo/ (cache lunga).
CALDO_SRC = SCRIPT_DIR / "data" / "caldo" / "caldo.json"
CALDO_OUT = DIST_DIR / "caldo"
# Dati delle piste in dist/piste/ (cache lunga); dist/ciclabili/ e' la pagina della lente.
PISTE_OUT = DIST_DIR / "piste"
# Lente 15 minuti della 2D: dove i servizi essenziali non si raggiungono a piedi in 15 minuti
# (prepara_copertura_15_minuti.py). Il file si copia sempre in dist/ (lo legge la pagina dei 15 minuti).
COPERTURA_SRC = SCRIPT_DIR / "data" / "copertura" / "copertura.json"
COPERTURA_OUT = DIST_DIR / "copertura"
# Spenta in questo rilascio: la mappa non carica lo strato (versione a None). Torna con True.
COPERTURA_NEL_RILASCIO = True

# Mezzi dal vivo nella lente Trasporti: il ponte api/vivo.js (funzione Vercel, stesso dominio, quindi
# basta connect-src 'self') legge i feed GTFS-RT di Roma Servizi per la Mobilita'. Spento, il build non
# copia la funzione e la lente non mostra l'interruttore. MAPPA_VIVO=0 lo spegne per un build solo.
VIVO_NEL_SITO = True
VIVO_SRC = SCRIPT_DIR / "api" / "vivo.js"
VIVO_DIR_OUT = DIST_DIR / "api"
# Persone in attesa nei pronto soccorso, nella loro scheda: il ponte api/pronto-soccorso.js (funzione Vercel
# nella stessa cartella di vivo.js) legge il report Power BI pubblico della Regione Lazio. Spento, il build non
# copia la funzione e la scheda resta senza numeri. MAPPA_PRONTO_SOCCORSO=0 lo spegne per un build solo.
PS_NEL_SITO = True
PS_SRC = SCRIPT_DIR / "api" / "pronto-soccorso.js"
PS_DIR_OUT = DIST_DIR / "api"
# I 15 minuti leggono lo stesso data/servizi/servizi.json del focus:
# dist/servizi-15-minuti.json non esiste piu' (si toglie se e' rimasto li').
QUINDICI_VECCHIO_OUT = DIST_DIR / "servizi-15-minuti.json"
VERCEL_OUT = DIST_DIR / "vercel.json"
# Antenne (beta): pagina dedicata dist/antenne/index.html con i due file di dati accanto
# (prepara_antenne.py). Spenta con False, o senza i dati: la build esce come prima, senza
# pagina. La mappa dei quartieri non la collega: la pagina si apre dal suo indirizzo /antenne/.
ANTENNE_NEL_RILASCIO = True
ANTENNE_TEMPLATE_PATH = SCRIPT_DIR / "antenne.template.html"
ANTENNE_SRC = SCRIPT_DIR / "data" / "antenne"
ANTENNE_OUT = DIST_DIR / "antenne"
MARKER_MUNICIPI_ANTENNE = "/*<<MUNICIPI_II_V>>*/"
MARKER_ICONA = "<!--<<ICONA>>-->"
MUNICIPI_ANTENNE = ("II", "V")
# Vista 3D: MapLibre vendorizzato + il modulo, copiati in dist/3d/ e scaricati dalla
# mappa solo al primo "3D"; il tasto e il contratto con la 2D (aggancio) si inlinano.
VISTA3D_SRC = SCRIPT_DIR / "vista-3d"
VISTA3D_OUT = DIST_DIR / "3d"
MAPLIBRE_DIR = SCRIPT_DIR / "vendor" / "maplibre-gl"
MARKER_VISTA3D_CSS = "/*<<VISTA_3D_CSS>>*/"
MARKER_VISTA3D_JS = "/*<<VISTA_3D_JS>>*/"
# Base della 3D: lo stile "Liberty" di OpenFreeMap (vendor/openfreemap/, licenze accanto),
# adattato da stile_base_3d e scritto dentro vista-3d.js al posto di MARKER_BASE_3D; le tile
# vettoriali arrivano da OpenFreeMap, i glifi Montserrat da dist/3d/glifi/.
BASE3D_STILE = SCRIPT_DIR / "vendor" / "openfreemap" / "liberty.json"
BASE3D_GLIFI = SCRIPT_DIR / "vendor" / "glifi"
MARKER_BASE_3D = "/*<<BASE_3D>>*/null"
OPENFREEMAP_HOST = "https://tiles.openfreemap.org"

QUARTIERI_PATH = SCRIPT_DIR / "data" / "quartieri-2026.simplified.geojson"
MUNICIPI_PATH = SCRIPT_DIR / "data" / "municipi-roma.geojson"
LEAFLET_CSS_PATH = SCRIPT_DIR / "vendor" / "leaflet.css"
LEAFLET_JS_PATH = SCRIPT_DIR / "vendor" / "leaflet.js"
URBE_LOGO_PATH = SCRIPT_DIR / "brand" / "urbe-hub-donor.png"
MONTSERRAT_FONT_PATH = SCRIPT_DIR / "vendor" / "fonts" / "montserrat-latin.woff2"

MARKER_FONTS_CSS = "/*<<FONTS_CSS>>*/"
MARKER_LEAFLET_CSS = "/*<<LEAFLET_CSS>>*/"
MARKER_LEAFLET_JS = "/*<<LEAFLET_JS>>*/"
MARKER_QUARTIERI = "/*<<QUARTIERI>>*/"
MARKER_MUNICIPI = "/*<<MUNICIPI>>*/"
# Contorno di Roma (unione dei municipi, anelli chiusi in gradi): la maschera fuori Roma della 3D
MARKER_ROMA_CONTORNO = "/*<<ROMA_CONTORNO>>*/"
MARKER_URBE_LOGO = "<<URBE_LOGO>>"
MARKER_ICONE_SERVIZI = "/*<<ICONE_SERVIZI>>*/"
MARKER_VERSIONI = "/*<<VERSIONI>>*/"
MARKER_INTRO_SVG = "<<INTRO_SVG>>"
MARKER_MUNICIPI_CIFRE = "/*<<MUNICIPI_CIFRE>>*/"

# Il municipio in cifre nel riquadro del municipio: due cifre del municipio e il link
# alla sua pagina sul sito dei conti dei municipi. Nome e indirizzo del sito stanno solo qui.
# La mappa non scarica niente da quel sito: le cifre sono inlinate, resta solo il link.
SITO_CONTI = {"nome": "Roma in chiaro", "url": "https://romainchiaro.it"}
MUNICIPI_CIFRE_PATH = SCRIPT_DIR / "data" / "municipi-in-cifre.json"
MARKER_TRACCIA_JS = "/*<<TRACCIA_JS>>*/"
TRACCIA_JS_PATH = SCRIPT_DIR / "traccia.js"

# Pagina "La Roma dei 15 minuti": dist/15-minuti/index.html, servita su /15-minuti (rewrite in
# vercel.json). Legge /copertura/copertura.json da se' (percorso assoluto: /15-minuti e
# /15-minuti/ chiedono lo stesso file) e scrive la classifica gia' nel suo HTML.
QUINDICI_TEMPLATE_PATH = SCRIPT_DIR / "quindici-minuti.template.html"
QUINDICI_OUT = DIST_DIR / "15-minuti" / "index.html"
# Pagina /ciclabili: dist/ciclabili/index.html (rewrite in vercel.json). Statica: i numeri si leggono a
# build da data/ciclabili/biciplan.json e si scrivono nell'HTML; l'elenco delle inaugurazioni esce solo
# se inaugurazioni.json ha "approvato": true (lo decide chi cura il progetto, la build non lo tocca).
CICLABILI_PAGINA_TEMPLATE_PATH = SCRIPT_DIR / "ciclabili.template.html"
CICLABILI_PAGINA_OUT = DIST_DIR / "ciclabili" / "index.html"
INAUGURAZIONI_SRC = SCRIPT_DIR / "data" / "ciclabili" / "inaugurazioni.json"
MARKER_CICL_LOTTI = "<!--<<CICL_LOTTI>>-->"
MARKER_CICL_INAUGURAZIONI = "<!--<<CICL_INAUGURAZIONI>>-->"
MARKER_CICL_ISTAT_STIME = "<!--<<CICL_ISTAT_STIME>>-->"
# Fonti di ogni lotto del GRAB (lo stato viene da biciplan.json["grab"], scritto a mano da grab.md).
_RSM_GRAB = ("Roma Servizi per la Mobilità, pagina del progetto, 17/03/2026",
             "https://romamobilita.it/piani-e-progetti/grab-la-ciclovia-romana/")
_ASTRAL = ("Astral, determinazioni 2025-2026", "https://www.astralspa.it/delibere-2026-dal-1-gennaio-al-31-maggio/")
GRAB_FONTI = {
    1: [("Roma Capitale, notizia del 16/04/2025",
         "https://www.comune.roma.it/web/it/notizia/inaugurato-primo-lotto-lavori-grab.page"), _RSM_GRAB,
        ("Astral, determinazioni dell'08/06 e del 03/08/2026", "https://www.astralspa.it/delibere-2026-dal-1-gennaio-al-31-maggio/")],
    2: [_RSM_GRAB, ("Astral, determina n. 806 del 07/11/2025", None)],
    3: [("Un articolo del 07/09/2026 di 7colli, che riporta cinque avvisi di proroga dei lavori pubblicati il 27-28/08/2026 sull'Albo Pretorio di Roma Capitale (gli avvisi non sono stati letti)", None)],
    4: [_RSM_GRAB, ("Astral, determinazione del 13/07/2026", "https://www.astralspa.it/delibere-2026-dal-1-gennaio-al-31-maggio/")],
    5: [_RSM_GRAB, ("Astral, determinazione del 13/07/2026", "https://www.astralspa.it/delibere-2026-dal-1-gennaio-al-31-maggio/")],
    6: [_RSM_GRAB],
}
CLASSIFICA_SRC = SCRIPT_DIR / "data" / "copertura" / "classifica.json"
OG_15_SRC = SCRIPT_DIR / "brand" / "og-15-minuti.png"
OG_15_OUT = DIST_DIR / "og-15-minuti.png"
MARKER_CLASSIFICA = {
    "principale": "<!--<<CLASSIFICA_PRINCIPALE>>-->",
    "seconda": "<!--<<CLASSIFICA_SECONDA>>-->",
    "solo_media": "<!--<<CLASSIFICA_SOLO_MEDIA>>-->",
}
# Chiavi delle categorie del file -> come le legge chi visita, nella riga della classifica.
CLASSIFICA_NOMI = {"nido": "nido", "infanzia": "infanzia", "primaria": "primaria", "media": "media",
                   "farmacie": "farmacia", "parchi": "parco"}
_RE_CODICE_AREA = re.compile(r"^[A-Z]{2}\.[IVX]+\.\d{2}$")
_RE_MUNICIPIO = re.compile(r"^[IVX]+$")

# ---------- Statistiche anonime (Umami, sul nostro server) ----------
# Si accendono solo con l'ID del sito: senza, nel bundle non entra nessuno script di
# statistiche e la CSP non cita l'host (un fork del repository pubblico esce cosi'). Chi
# usa un proprio Umami cambia host, ID, link e domini; le variabili d'ambiente
# MAPPA_STATISTICHE_ID, MAPPA_STATISTICHE_LINK e MAPPA_STATISTICHE_SRI valgono piu' delle costanti.
STATISTICHE_HOST = "https://statistiche.romaquartieri.it"
# L'ID del sito in Umami (un UUID). Vuoto = niente statistiche.
STATISTICHE_WEBSITE_ID = "e64e0e86-8411-4550-a522-5042428e6f63"
# Il link pubblico di condivisione di Umami. Vuoto = niente link nel pannello "Cos'e'".
STATISTICHE_LINK_PUBBLICO = "https://statistiche.romaquartieri.it/share/yOxOhcv40CICQKN3"
# Lo script manda dati solo da questi host (confronto esatto con window.location.hostname,
# separati da virgola): anteprime, localhost e fork su altri domini non contano mai.
# www.romaquartieri.it rimanda all'apex con un 308, quindi basta l'apex.
STATISTICHE_DOMINI = "romaquartieri.it"
# Subresource Integrity dello script ("sha384-..."): il browser lo esegue solo se il file e'
# quello. Vuoto = niente attributo integrity. OGNI AGGIORNAMENTO DI UMAMI CAMBIA script.js:
# va ricalcolato e aggiornato qui nello stesso momento, se no lo script non parte (la mappa
# resta intatta, le statistiche si fermano). Con l'integrity il tag porta anche
# crossorigin="anonymous": il server deve mandare Access-Control-Allow-Origin su script.js
# (Umami lo fa da se' in produzione). Per i test nel browser, che servono uno script vuoto al
# posto di quello vero, il dist/ si costruisce con MAPPA_STATISTICHE_SRI= (vuota).
# Umami 3.4.1 (script.js servito dal nostro server, hash uguale prima e dopo un riavvio).
STATISTICHE_SRI = "sha384-ZMxgpYfO/phGz4GiYTIZhcauuGKTb2onmOB5gsiigjmBR38DGAmIna5J1Y/dM/13"
# Il tag dello script, in testa al template; il blocco del link (testo nel template) fra i
# due marker del pannello "Cos'e'", con <<STATISTICHE_URL>> al posto dell'indirizzo.
MARKER_STATISTICHE_TAG = "<!--<<STATISTICHE_TAG>>-->"
MARKER_STATISTICHE_LINK = "<!--<<STATISTICHE_LINK>>-->"
MARKER_STATISTICHE_LINK_FINE = "<!--<</STATISTICHE_LINK>>-->"
MARKER_STATISTICHE_URL = "<<STATISTICHE_URL>>"
_RE_UUID = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")


# Categoria -> file SVG in icone/ (inlinato nel bundle). La categoria
# "altro" (Universita', Parrocchie, CAF, Carabinieri, Polizia, Sedi Municipi, Stazioni,
# Aree cani: 9 strati eterogenei senza un'icona comune)
# resta senza icona per scelta: niente marker sulla mappa, ma il conteggio compare comunque
# nella scheda dell'area. Scuole (per tipo), case della comunita' e pronto soccorso vengono
# dalla citta' dei 15 minuti; "sanita" sono solo ambulatori e CUP del Piano dei Servizi, con
# un'icona propria per non confonderli col pronto soccorso (vedi importa_servizi.py).
CATEGORIA_ICONA = {
    "nido": "nido.svg",
    "infanzia": "infanzia.svg",
    "primaria": "primaria.svg",
    "media": "media.svg",
    "superiore": "superiore.svg",
    "casa_comunita": "casa-comunita.svg",
    "pronto_soccorso": "pronto-soccorso.svg",
    "pronto_soccorso_specialistico": "pronto-soccorso.svg",
    "pronto_soccorso_pediatrico": "pronto-soccorso.svg",
    "sanita": "ambulatorio.svg",
    "farmacie": "farmacia.svg",
    "parchi_e_aree_gioco": "parco.svg",
    "musei_e_cultura": "museo.svg",
    "street_art": "street-art.svg",
    "fontanelle": "nasone.svg",
    "casette_acqua": "casa-acqua.svg",
    "centri_raccolta": "centro-raccolta.svg",
    "abiti_usati": "abiti-usati.svg",
    "farmaci_scaduti": "farmaci-scaduti.svg",
    "bagni": "bagno.svg",
    "centri_anziani": "centro-anziani.svg",
    "impianti_sportivi": "sport.svg",
    "mercati": "mercato.svg",
    "biblioteche": "biblioteca.svg",
    "consultori": "consultorio.svg",
    "metro": "metro.svg",
    "tram": "tram.svg",
    "treno": "treno.svg",
}

# Whitelist delle properties: garanzia sul CONTENUTO, non solo sui file di input.
# Qualunque property fuori da questi elenchi viene scartata prima dell'inlining.
QUARTIERI_PROPERTIES_WHITELIST = (
    "denominazione",
    "tipo",
    "municipio",
    "municipio_num_arabo",
    "codice",
    "superficie_kmq",
    "classe_funzionalita",
)
MUNICIPI_PROPERTIES_WHITELIST = (
    "municipio",
    "name",
    "romano",
)


# Accenti mancanti nei toponimi: la vocale finale accentata (A) e' scritta come
# apostrofo (A'). Correzione SOLO su questa classe, con match esatto sull'intera
# denominazione: gli apostrofi legittimi restano intatti per costruzione, incluse
# le elisioni "DE'" (CASAL DE' PAZZI, TOR DE' CENCI...) e SANT'/DELL'/D'.
# Fonte confermata: resa ufficiale dei toponimi (Cinecitta', Citta', Pieta', Universita').
DENOMINAZIONI_ACCENTI = {
    "CINECITTA'": "CINECITTÀ",
    "CINECITTA' EST": "CINECITTÀ EST",
    "CITTA' MILITARE DELLA CECCHIGNOLA": "CITTÀ MILITARE DELLA CECCHIGNOLA",
    "LAMARO - CINECITTA'": "LAMARO - CINECITTÀ",
    "SANTA MARIA DELLA PIETA'": "SANTA MARIA DELLA PIETÀ",
    "SAPIENZA UNIVERSITA'": "SAPIENZA UNIVERSITÀ",
    "TOR VERGATA UNIVERSITA'": "TOR VERGATA UNIVERSITÀ",
}


def normalizza_denominazioni(geojson):
    for feature in geojson.get("features", []):
        props = feature.get("properties") or {}
        nome = props.get("denominazione")
        if nome in DENOMINAZIONI_ACCENTI:
            props["denominazione"] = DENOMINAZIONI_ACCENTI[nome]
    return geojson


def whitelist_feature_collection(geojson, properties_whitelist):
    features_in = geojson.get("features", []) if isinstance(geojson, dict) else []
    features_out = []
    for feature in features_in:
        props_in = feature.get("properties") or {}
        props_out = {
            chiave: props_in[chiave]
            for chiave in properties_whitelist
            if chiave in props_in
        }
        features_out.append({
            "type": "Feature",
            "properties": props_out,
            "geometry": feature.get("geometry"),
        })
    return {"type": "FeatureCollection", "features": features_out}


def anello_a_delta(anello):
    # [[lon, lat], ...] -> [x0, y0, dx1, dy1, ...] in interi da 1e-5 gradi (~1 m): stessa
    # precisione utile del geojson semplificato, meta' del peso. Il template la ricostruisce.
    out, px, py = [], 0, 0
    for lon, lat in anello:
        x, y = int(round(lon * 1e5)), int(round(lat * 1e5))
        out += [x - px, y - py]
        px, py = x, y
    return out


def compatta_feature_collection(geojson):
    # Ogni feature diventa [properties, poligoni] (sempre MultiPolygon): le properties
    # arrivano gia' dalla whitelist, qui cambia solo la scrittura della geometria.
    compatte = []
    for f in geojson["features"]:
        g = f["geometry"]
        if g["type"] == "Polygon":
            poligoni = [g["coordinates"]]
        elif g["type"] == "MultiPolygon":
            poligoni = g["coordinates"]
        else:
            raise SystemExit("Errore: geometria non prevista (" + str(g["type"]) + ") nei quartieri.")
        compatte.append([f["properties"], [[anello_a_delta(a) for a in pol] for pol in poligoni]])
    return compatte


def semplifica(punti, tolleranza):
    # Douglas-Peucker iterativo su [(x, y), ...]: tiene primo e ultimo punto.
    if len(punti) < 3:
        return punti
    tieni = [False] * len(punti)
    tieni[0] = tieni[-1] = True
    pila = [(0, len(punti) - 1)]
    while pila:
        a, b = pila.pop()
        (ax, ay), (bx, by) = punti[a], punti[b]
        dx, dy = bx - ax, by - ay
        lung = math.hypot(dx, dy) or 1e-9
        peggiore, indice = 0.0, None
        for i in range(a + 1, b):
            px, py = punti[i]
            d = abs(dy * (px - ax) - dx * (py - ay)) / lung
            if d > peggiore:
                peggiore, indice = d, i
        if indice is not None and peggiore > tolleranza:
            tieni[indice] = True
            pila += [(a, indice), (indice, b)]
    return [q for q, k in zip(punti, tieni) if k]


def contorno_unione(municipi_geojson):
    # Contorno di Roma come unione dei 15 municipi, in gradi (lon, lat), senza i confini
    # interni. Niente shapely: i confini dei municipi coincidono vertice per vertice (con
    # qualche scheggia), quindi basta lavorare sugli spigoli. Ogni anello e' orientato
    # (esterni antiorari, buchi orari) e i suoi spigoli diventano spigoli orientati; uno
    # spigolo condiviso fra due municipi compare due volte, una per verso, e le due copie
    # si annullano: restano solo gli spigoli del bordo. Si concatenano in anelli e, ai nodi
    # con piu' uscite (dove due pezzi si toccano in un punto), si prende la svolta piu' a
    # destra rispetto allo spigolo d'arrivo: gli anelli escono separati, mai incrociati.
    # Si tengono gli anelli antiorari piu' grandi di una scheggia: il contorno principale
    # e l'isola amministrativa del Municipio XV; il buco del Vaticano e le schegge cadono.
    def arrotonda(c):
        return (round(c[0], 6), round(c[1], 6))

    def area_con_segno(pts):
        return sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1]
                   for i in range(len(pts))) / 2.0

    spigoli = {}
    for f in municipi_geojson["features"]:
        g = f["geometry"]
        poligoni = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        for pol in poligoni:
            for n_anello, anello in enumerate(pol):
                pts = []
                for c in anello:
                    p = arrotonda(c)
                    if not pts or p != pts[-1]:
                        pts.append(p)
                if len(pts) > 1 and pts[0] == pts[-1]:
                    pts.pop()
                if len(pts) < 3:
                    continue
                if (area_con_segno(pts) > 0) != (n_anello == 0):
                    pts.reverse()
                for i in range(len(pts)):
                    a, b = pts[i], pts[(i + 1) % len(pts)]
                    if spigoli.get((b, a), 0) > 0:
                        spigoli[(b, a)] -= 1
                    else:
                        spigoli[(a, b)] = spigoli.get((a, b), 0) + 1

    uscite = {}
    for (a, b), n in spigoli.items():
        for _ in range(n):
            uscite.setdefault(a, []).append(b)

    anelli = []
    while uscite:
        inizio = next(iter(uscite))
        anello, prec, cur = [inizio], None, inizio
        while True:
            cand = uscite.get(cur)
            if not cand:
                break
            if len(cand) == 1 or prec is None:
                nxt = cand[0]
            else:
                # svolta piu' a destra = angolo con segno minimo fra spigolo d'arrivo e d'uscita
                din = (cur[0] - prec[0], cur[1] - prec[1])
                nxt = min(cand, key=lambda c: math.atan2(din[0] * (c[1] - cur[1]) - din[1] * (c[0] - cur[0]),
                                                         din[0] * (c[0] - cur[0]) + din[1] * (c[1] - cur[1])))
            cand.remove(nxt)
            if not cand:
                del uscite[cur]
            prec, cur = cur, nxt
            if cur == inizio:
                break
            anello.append(cur)
        if len(anello) >= 3 and area_con_segno(anello) > 1e-4:
            anelli.append(anello)
    anelli.sort(key=lambda a: -area_con_segno(a))
    return anelli


# Dove parte il tratto dell'intro: la foce del Tevere (Ostia).
FOCE_TEVERE = (12.2385, 41.7300)


def costruisci_intro_svg(municipi_geojson, larghezza=1000):
    # Contorno di Roma (unione dei 15 municipi, un tratto solo) per l'intro animata, gia'
    # proiettato in Web Mercator (la stessa proiezione di Leaflet e della 3D): cosi' il
    # disegno si posa esatto sulla mappa vera. Il riquadro e' quello dei municipi, che
    # coincide con quello dell'unione. Resta dentro il primo pezzo del body, prima dei
    # dati: leggere ~3 KB non ritarda nulla e l'intro parte mentre il resto del file si
    # carica.
    def proietta(lon, lat):
        return lon, math.degrees(math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)))

    anelli = [[proietta(*p) for p in anello] for anello in contorno_unione(municipi_geojson)]
    tutti = []
    for f in municipi_geojson["features"]:
        g = f["geometry"]
        poligoni = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        tutti += [proietta(*c[:2]) for pol in poligoni for anello in pol for c in anello]
    minx, maxx = min(p[0] for p in tutti), max(p[0] for p in tutti)
    miny, maxy = min(p[1] for p in tutti), max(p[1] for p in tutti)
    scala = larghezza / (maxx - minx)
    altezza = int(math.ceil((maxy - miny) * scala))

    def numero(v):
        # un decimale (un'unita' del viewBox sono ~40 m: il tratto resta liscio anche grande)
        s = "%.1f" % v
        return s[:-2] if s.endswith(".0") else s

    foce = proietta(*FOCE_TEVERE)
    d = []
    lunghezze = []
    for anello in anelli:
        pts = [((x - minx) * scala, (maxy - y) * scala) for x, y in anello]
        if anello is anelli[0]:
            # il tratto parte dalla foce del Tevere: il vertice piu' vicino diventa il primo
            fx, fy = (foce[0] - minx) * scala, (maxy - foce[1]) * scala
            k = min(range(len(pts)), key=lambda i: (pts[i][0] - fx) ** 2 + (pts[i][1] - fy) ** 2)
            pts = pts[k:] + pts[:k]
        # Anello chiuso: si semplifica in due meta' (primo e ultimo punto coincidono, quindi
        # altrimenti il segmento di riferimento e' nullo); primo punto e meta' restano.
        pts = pts + [pts[0]]
        meta = len(pts) // 2
        pts = semplifica(pts[:meta + 1], 1.6) + semplifica(pts[meta:], 1.6)[1:]
        if len(pts) < 4:
            continue
        d.append("M" + "L".join("%s %s" % (numero(x), numero(y)) for x, y in pts[:-1]) + "Z")
        lunghezze.append(sum(math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) for i in range(len(pts) - 1)))

    def lat(y):
        return math.degrees(2 * math.atan(math.exp(math.radians(y))) - math.pi / 2)

    # Quota dell'anello principale sulla lunghezza totale: il tratteggio dell'intro riparte a ogni
    # sottopercorso, quindi il disegno scorre su quella lunghezza (vedi --L nel template).
    anello_quota = lunghezze[0] / sum(lunghezze)
    return ('<svg id="intro-contorno" viewBox="0 0 %d %d" data-ovest="%.6f" data-est="%.6f" '
            'data-nord="%.6f" data-sud="%.6f" data-anello="%.4f" aria-hidden="true" focusable="false">'
            '<path id="intro-tratto" pathLength="1" d="%s"/></svg>'
            % (larghezza, altezza, minx, maxx, lat(maxy), lat(miny), anello_quota, "".join(d)))


def hash_corto(files):
    h = hashlib.sha1()
    for f in sorted(files):
        h.update(f.name.encode("utf-8"))
        h.update(f.read_bytes())
    return h.hexdigest()[:10]


def statistiche_id():
    # L'ID del sito in Umami ("" = statistiche spente); la variabile d'ambiente vince.
    valore = os.environ.get("MAPPA_STATISTICHE_ID", STATISTICHE_WEBSITE_ID).strip()
    if valore and not _RE_UUID.match(valore):
        raise SystemExit("Errore: l'ID delle statistiche non e' un UUID (" + valore + ").")
    return valore


def statistiche_link():
    # Il link pubblico alle statistiche ("" = niente link nel pannello).
    valore = os.environ.get("MAPPA_STATISTICHE_LINK", STATISTICHE_LINK_PUBBLICO).strip()
    if valore and not re.match(r"^https://[^\s\"'<>]+$", valore):
        raise SystemExit("Errore: il link delle statistiche deve essere un indirizzo https (" + valore + ").")
    return valore


def tag_statistiche():
    # Lo script di Umami (attributi letti dalla 3.4), solo con l'ID. async e non defer: un
    # defer su un altro host terrebbe fermo il DOMContentLoaded (e l'intro, che lo aspetta)
    # finche' il server risponde. auto-track spento, e non solo auto-pageview: la mappa
    # riscrive l'hash a ogni scelta (replaceState, pushState entrando in 3D) e con auto-track
    # acceso il tracker aggancerebbe comunque la cronologia, dove a ogni replaceState sposta
    # anche il referrer sulla pagina stessa, oltre a un ascoltatore dei clic che qui non
    # serve. La pagina vista e gli eventi li manda MAPPA_TRACCIA nel template, con l'URL
    # ridotto al percorso; exclude-search ed exclude-hash restano come seconda rete.
    sito = statistiche_id()
    if not sito:
        return ""
    attributi = [
        ("id", "rq-statistiche"),
        ("src", STATISTICHE_HOST.rstrip("/") + "/script.js"),
        ("data-website-id", sito),
        ("data-domains", STATISTICHE_DOMINI),
        ("data-auto-track", "false"),
        ("data-do-not-track", "true"),
        ("data-exclude-search", "true"),
        ("data-exclude-hash", "true"),
    ]
    sri = os.environ.get("MAPPA_STATISTICHE_SRI", STATISTICHE_SRI).strip()
    if sri:
        if not re.match(r"^sha(256|384|512)-[A-Za-z0-9+/]+={0,2}$", sri):
            raise SystemExit("Errore: STATISTICHE_SRI non e' un hash sha256/384/512 in base64 (" + sri + ").")
        attributi += [("integrity", sri), ("crossorigin", "anonymous")]
    return "<script async " + " ".join(k + '="' + html_escape(v, quote=True) + '"' for k, v in attributi) + "></script>"


def applica_statistiche(html):
    # Tag in testa (o niente) e blocco del link nel pannello "Cos'e'" (o niente). La pagina dei
    # 15 minuti non ha il pannello: senza i due marker del link cambia solo il tag.
    html = html.replace(MARKER_STATISTICHE_TAG, tag_statistiche())
    if MARKER_STATISTICHE_LINK not in html and MARKER_STATISTICHE_LINK_FINE not in html:
        return html
    i, j = html.index(MARKER_STATISTICHE_LINK), html.index(MARKER_STATISTICHE_LINK_FINE)
    link = statistiche_link()
    blocco = html[i + len(MARKER_STATISTICHE_LINK):j].replace(MARKER_STATISTICHE_URL, html_escape(link, quote=True)) if link else ""
    return html[:i] + blocco + html[j + len(MARKER_STATISTICHE_LINK_FINE):]


def csp_report_only():
    # CSP in sola segnalazione: pagina con script e stili inline, font in data:, tile
    # OpenStreetMap (immagini e fetch), worker blob: di MapLibre, e l'host delle statistiche
    # (script e invio) solo se sono accese. Niente frame-ancestors: la mappa si puo'
    # incorniciare in altre pagine. Se le tile cambiano fornitore, va cambiato anche l'host qui:
    # la 2D usa le tile raster di OpenStreetMap, la 3D le vettoriali e lo sprite di OpenFreeMap.
    # L'origine remota dei trasporti (TPL_REMOTO) entra in connect-src solo se c'e': spenta, la
    # CSP resta identica.
    stat = (" " + STATISTICHE_HOST.rstrip("/")) if statistiche_id() else ""
    remoto = (" " + tpl_remoto_origine()) if tpl_remoto() else ""
    return (
        "default-src 'self'; "
        "script-src 'self' 'unsafe-inline' blob:" + stat + "; "
        "style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data: blob: https://tile.openstreetmap.org " + OPENFREEMAP_HOST + "; "
        "font-src 'self' data:; "
        "connect-src 'self' https://tile.openstreetmap.org " + OPENFREEMAP_HOST + stat + remoto + "; "
        "worker-src 'self' blob:; "
        "object-src 'none'; base-uri 'self'; form-action 'self'"
    )


def config_vercel(produzione=False, trasporti=False):
    # dist/ e' la cartella pubblicata: i dati cambiano nome (?v=) quando cambiano, quindi
    # possono restare in cache per un anno; index.html si rivalida sempre. Il noindex sta
    # anche qui come header (per i JSON che non hanno il meta), tranne in produzione.
    immutabile = [{"key": "Cache-Control", "value": "public, max-age=31536000, immutable"}]
    rivalida = [{"key": "Cache-Control", "value": "public, max-age=0, must-revalidate"}]
    con_v = [{"type": "query", "key": "v"}]
    generale = [
        {"key": "X-Content-Type-Options", "value": "nosniff"},
        {"key": "Referrer-Policy", "value": "strict-origin-when-cross-origin"},
        {"key": "Content-Security-Policy-Report-Only", "value": csp_report_only()},
    ]
    if not produzione:
        generale.insert(0, {"key": "X-Robots-Tag", "value": "noindex, nofollow"})
    # La pagina dei 15 minuti sta in dist/15-minuti/index.html: il rewrite la serve anche su
    # /15-minuti senza la barra finale, e si rivalida sempre come la mappa.
    # /trasporti solo se la pagina esce (indice dei trasporti acceso e presente).
    pagina_tp = [{"source": "/trasporti", "headers": rivalida},
                 {"source": "/trasporti/index.html", "headers": rivalida}] if trasporti else []
    return {
        "rewrites": [{"source": "/15-minuti", "destination": "/15-minuti/index.html"},
                     {"source": "/ciclabili", "destination": "/ciclabili/index.html"}]
                    + ([{"source": "/trasporti", "destination": "/trasporti/index.html"}] if trasporti else []),
        "headers": [
            {"source": "/(.*)", "headers": generale},
            {"source": "/", "headers": rivalida},
            {"source": "/index.html", "headers": rivalida},
            {"source": "/15-minuti", "headers": rivalida},
            {"source": "/15-minuti/index.html", "headers": rivalida},
            {"source": "/ciclabili", "headers": rivalida},
            {"source": "/ciclabili/index.html", "headers": rivalida},
            # Cache di un anno solo con ?v=<hash>: ogni richiesta di questi gruppi lo porta
            # (conVersione, conV, glifi). Senza (un 404, un link a mano, le licenze in /3d/)
            # niente immutable, cosi' un errore non resta in cache per un anno.
            {"source": "/strade/(.*)", "has": con_v, "headers": immutabile},
            {"source": "/rete/(.*)", "has": con_v, "headers": immutabile},
            {"source": "/rete-bici/(.*)", "has": con_v, "headers": immutabile},
            {"source": "/piste/(.*)", "has": con_v, "headers": immutabile},
            {"source": "/acqua/(.*)", "has": con_v, "headers": immutabile},
            {"source": "/caldo/(.*)", "has": con_v, "headers": immutabile},
            {"source": "/tpl/(.*)", "has": con_v, "headers": immutabile},
            {"source": "/copertura/(.*)", "has": con_v, "headers": immutabile},
            {"source": "/servizi/(.*)", "has": con_v, "headers": immutabile},
            {"source": "/3d/(.*)", "has": con_v, "headers": immutabile},
            # Antenne (beta): la pagina si rivalida sempre, i due file di dati hanno ?v=<hash>.
            {"source": "/antenne", "headers": [{"key": "Cache-Control", "value": "public, max-age=0, must-revalidate"}]},
            {"source": "/antenne/", "headers": [{"key": "Cache-Control", "value": "public, max-age=0, must-revalidate"}]},
            {"source": "/antenne/index.html", "headers": [{"key": "Cache-Control", "value": "public, max-age=0, must-revalidate"}]},
            {"source": "/antenne/antenne.json", "headers": immutabile},
            {"source": "/antenne/civici.json", "headers": immutabile},
        ] + pagina_tp
    }


def vivo_acceso():
    return VIVO_NEL_SITO and os.environ.get("MAPPA_VIVO", "1").strip() != "0"


def copia_vivo():
    # Solo vivo.js in dist/api/: test, fixture e server locale restano fuori dal sito.
    # Torna True se la funzione e' uscita.
    if VIVO_DIR_OUT.exists():
        shutil.rmtree(VIVO_DIR_OUT)
    if not vivo_acceso():
        print("Mezzi dal vivo: spenti.")
        return False
    if not VIVO_SRC.exists():
        raise SystemExit("Errore: manca " + str(VIVO_SRC) + " (ponte dei mezzi dal vivo).")
    VIVO_DIR_OUT.mkdir(parents=True)
    shutil.copyfile(VIVO_SRC, VIVO_DIR_OUT / "vivo.js")
    print("Mezzi dal vivo: ponte copiato in " + str(VIVO_DIR_OUT / "vivo.js") + ".")
    return True


def ps_acceso():
    return PS_NEL_SITO and os.environ.get("MAPPA_PRONTO_SOCCORSO", "1").strip() != "0"


def copia_pronto_soccorso():
    # Va chiamata dopo copia_vivo(), che svuota dist/api/: qui si aggiunge (o si toglie) solo questo file.
    # Torna True se la funzione e' uscita.
    out = PS_DIR_OUT / PS_SRC.name
    if not ps_acceso():
        if out.exists():
            out.unlink()
        print("Pronto soccorso: spento.")
        return False
    if not PS_SRC.exists():
        raise SystemExit("Errore: manca " + str(PS_SRC) + " (ponte dei pronto soccorso).")
    PS_DIR_OUT.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(PS_SRC, out)
    print("Pronto soccorso: ponte copiato in " + str(out) + ".")
    return True


def scrivi_vercel_json(produzione=False, trasporti=False):
    VERCEL_OUT.write_text(json.dumps(config_vercel(produzione, trasporti), indent=2) + "\n", encoding="utf-8")


def senza_noindex(html):
    # Versione indicizzabile: toglie il meta robots dall'output (il template resta noindex).
    if META_NOINDEX not in html:
        raise SystemExit("Errore: meta noindex non trovato nel template, impossibile toglierlo.")
    return html.replace(META_NOINDEX + "\n", "", 1).replace(META_NOINDEX, "", 1)


def copia_licenze_e_og():
    # Testi di licenza di Leaflet e Montserrat accanto al bundle; l'anteprima social si
    # copia solo se c'e'.
    for src, out in ((LEAFLET_LICENSE_SRC, LEAFLET_LICENSE_OUT), (OFL_SRC, OFL_OUT)):
        if not src.exists():
            raise SystemExit("Errore: licenza mancante " + str(src) + ".")
        shutil.copyfile(src, out)
    if OG_SRC.exists():
        shutil.copyfile(OG_SRC, OG_OUT)
    elif OG_OUT.exists():
        OG_OUT.unlink()


def leggi_input_obbligatorio(path):
    if not path.exists():
        raise SystemExit(
            "Errore: input mancante " + str(path) + ". Il builder non puo' "
            "procedere (nessun fallback su altri dati)."
        )
    return path.read_text(encoding="utf-8")


def leggi_binario_obbligatorio(path):
    if not path.exists():
        raise SystemExit("Errore: asset mancante " + str(path) + ".")
    return path.read_bytes()


def data_uri_png(path):
    b = leggi_binario_obbligatorio(path)
    return "data:image/png;base64," + base64.b64encode(b).decode("ascii")


def costruisci_fonts_css():
    # Montserrat come font variabile (asse peso 100-900), subset latin, inlinato
    # in base64: nessun fetch a Google a runtime (self-contained reale + niente
    # IP dei visitatori a Google, che in UE e' stato giudicato violazione GDPR).
    b = leggi_binario_obbligatorio(MONTSERRAT_FONT_PATH)
    b64 = base64.b64encode(b).decode("ascii")
    return (
        "@font-face{font-family:'Montserrat';font-style:normal;"
        "font-weight:100 900;font-display:swap;"
        "src:url('data:font/woff2;base64," + b64 + "') format('woff2');}"
    )


def escava_chiusura_script(testo):
    # Il parser HTML chiude lo <script> su "</script" in modo case-insensitive:
    # neutralizziamo ogni variante di maiuscole/minuscole, non solo i due casi estremi.
    return re.sub(r"</(script)", r"<\\/\1", testo, flags=re.IGNORECASE)


def dump_json_sicuro(dati):
    testo = json.dumps(dati, ensure_ascii=False, separators=(",", ":"))
    return testo.replace("</", "<\\/")


def copia_strade():
    # Le vie viaggiano come file a parte (4 MB, troppi da inlinare): la mappa li
    # chiede con fetch alla prima ricerca. Si riscrivono campo per campo, cosi'
    # in dist/ non arriva nulla oltre a nome, aree, metri e tracciato.
    if not (STRADE_SRC / "indice.json").exists():
        raise SystemExit("Errore: input mancante " + str(STRADE_SRC / "indice.json") + ".")
    if STRADE_OUT.exists():
        shutil.rmtree(STRADE_OUT)
    STRADE_OUT.mkdir(parents=True)
    indice = json.loads((STRADE_SRC / "indice.json").read_text(encoding="utf-8"))
    vie = [[str(nome), [str(c) for c in aree]] for nome, aree in indice["vie"]]
    (STRADE_OUT / "indice.json").write_text(dump_json_sicuro({"vie": vie}), encoding="utf-8")
    for f in sorted(STRADE_SRC.glob("m*.json")):
        dati = json.loads(f.read_text(encoding="utf-8"))
        quartieri = {
            str(cod): [[str(r[0]), int(r[1]), r[2]] for r in righe]
            for cod, righe in dati["quartieri"].items()
        }
        (STRADE_OUT / f.name).write_text(dump_json_sicuro({"quartieri": quartieri}), encoding="utf-8")
    for f in sorted(STRADE_OUT.glob("*.json")):
        if check_zero_footprint(f, strade=True) != 0:
            raise SystemExit("Errore: il gate ha trovato footprint in " + str(f) + ". Build FALLITA.")
    print("Strade: " + str(len(vie)) + " vie, gate OK su "
          + str(len(list(STRADE_OUT.glob("*.json")))) + " file.")
    return hash_corto(list(STRADE_OUT.glob("*.json")))


def costruisci_icone_servizi():
    # Un SVG per categoria, letto cosi' com'e' (niente binario, niente base64: e' solo
    # markup e un <title> in italiano, il gate lo attraversa come il resto del bundle).
    icone = {}
    for categoria, nomefile in CATEGORIA_ICONA.items():
        path = ICONE_SRC / nomefile
        if not path.exists():
            raise SystemExit("Errore: icona mancante " + str(path) + ".")
        icone[categoria] = path.read_text(encoding="utf-8").strip()
    return icone


# Campo 9 delle righe dei servizi (scheda del servizio): chiavi note e tipi, niente altro.
# m codici meccanografici, w siti web, ic istituto di riferimento, p posti, z sezioni, l chiuso per lavori.
_RE_CODICE_MIM = re.compile(r"^[A-Za-z0-9]{6,12}$")


def data_it(iso):
    a, m, g = iso.split("-")
    if not (len(a) == 4 and len(m) == 2 and len(g) == 2 and (a + m + g).isdigit()):
        raise ValueError("data non valida: " + iso)
    return g + "/" + m + "/" + a


def costruisci_municipi_cifre(path=MUNICIPI_CIFRE_PATH):
    # Dal file di prepara_municipi_in_cifre.py tiene solo quello che la scheda mostra:
    # per municipio la spesa per abitante e la sua posizione fra i 15, il numero dei progetti,
    # quanti senza importo e la somma; poi la riga della fonte e il link al sito dei conti.
    try:
        d = json.loads(leggi_input_obbligatorio(path))
        spesa = d["indicatori"]["spesa_per_abitante"]
        prog = d["indicatori"]["progetti_pnrr_giubileo"]
        if sorted(d["municipi"], key=int) != [str(n) for n in range(1, 16)]:
            raise ValueError("servono i municipi da 1 a 15")
        m = {}
        for n in range(1, 16):
            r = d["municipi"][str(n)]
            s, pos, num, senza, imp = (r["spesa_per_abitante_euro"], r["spesa_per_abitante_posizione"],
                                       r["progetti"], r["progetti_senza_importo"], r["progetti_importo_euro"])
            if not (isinstance(s, (int, float)) and s > 0 and isinstance(pos, int) and 1 <= pos <= 15
                    and isinstance(num, int) and isinstance(senza, int) and 0 <= senza <= num
                    and isinstance(imp, (int, float)) and imp >= 0 and isinstance(r["romano"], str)):
                raise ValueError("cifre non valide per il municipio " + str(n))
            m[str(n)] = {"r": r["romano"], "s": s, "p": pos, "n": num, "nn": senza, "e": imp}
        if sorted(x["p"] for x in m.values()) != list(range(1, 16)):
            raise ValueError("le posizioni della spesa per abitante non vanno da 1 a 15")
        letto_s, letto_p = data_it(spesa["data_lettura"]), data_it(prog["data_lettura"])
        if letto_s == letto_p:
            riga = spesa["fonte_breve"] + " e " + prog["fonte_breve"] + ", lette il " + letto_s
        else:
            riga = spesa["fonte_breve"] + " (letto il " + letto_s + ") e " + prog["fonte_breve"] + " (lette il " + letto_p + ")"
        dettaglio = ("Spesa per abitante: " + spesa["fonte"] + "; " + spesa["periodo"] + ". "
                     "Progetti: " + prog["fonte"] + ". " + prog["non_misura"])
    except (KeyError, TypeError, ValueError, AttributeError, json.JSONDecodeError) as exc:
        raise SystemExit("Errore: " + str(path) + " non valido (" + str(exc) + ").")
    return {
        "sito": dict(SITO_CONTI),
        "fonte": "Fonte: Roma Capitale, " + riga,
        "dettaglio": dettaglio,
        "m": m,
    }


def info_servizio_valida(info, riga):
    def errore(perche):
        raise SystemExit("Errore: info non valida (" + perche + ") in servizi.json: " + str(riga)[:120])
    if not isinstance(info, dict):
        errore("non e' un oggetto")
    pulita = {}
    for k, v in info.items():
        if k == "m":
            if not isinstance(v, list) or not all(isinstance(x, str) and _RE_CODICE_MIM.match(x) for x in v):
                errore("m")
            if v: pulita["m"] = list(v)
        elif k == "w":
            if not isinstance(v, list) or not all(isinstance(x, str) and re.match(r"^https?://\S+$", x) for x in v):
                errore("w")
            if v: pulita["w"] = list(v)
        elif k == "ic":
            if not isinstance(v, str):
                errore("ic")
            if v.strip(): pulita["ic"] = v.strip()
        elif k in ("p", "z"):
            if isinstance(v, bool) or not isinstance(v, int) or v < 0:
                errore(k)
            if v: pulita[k] = v
        elif k == "l":
            if isinstance(v, bool) or v not in (0, 1):
                errore("l")
            if v: pulita["l"] = 1
        else:
            errore("chiave sconosciuta " + str(k))
    return pulita


def copia_servizi():
    # Stessa logica di copia_strade(): i punti dei servizi non entrano nel bundle, la
    # mappa li chiede con fetch al primo focus o alla prima citta' dei 15 minuti (un solo
    # file per le due modalita'). Formato a righe {c: [categorie], p: [[indice categoria,
    # nome, codice area, municipio, lat, lon, (indirizzo, dettaglio, "prevista", info)]]},
    # riscritto campo per campo: nient'altro arriva in dist/.
    servizi_path = SERVIZI_SRC / "servizi.json"
    if not servizi_path.exists():
        raise SystemExit("Errore: input mancante " + str(servizi_path) + " (python3 importa_servizi.py).")
    try:
        dati = json.loads(servizi_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise SystemExit("Errore: " + str(servizi_path) + " non valido (" + str(exc) + ").")
    categorie = [str(c) for c in dati["c"]]
    fuori = [c for c in categorie if c not in CATEGORIA_ICONA]
    if fuori:
        raise SystemExit("Errore: categorie senza icona in " + str(servizi_path) + ": " + ", ".join(fuori))
    punti = []
    for r in dati["p"]:
        if not (6 <= len(r) <= 10) or not (0 <= int(r[0]) < len(categorie)) or (len(r) >= 9 and r[8] not in ("", "prevista")):
            raise SystemExit("Errore: riga non valida in " + str(servizi_path) + ": " + str(r)[:120])
        # campi 6-8 testo; campo 9 = info, oggetto facoltativo che passa com'e' ma validato
        riga = [int(r[0]), str(r[1]), str(r[2]), str(r[3]), round(float(r[4]), 5), round(float(r[5]), 5)] + [str(x) for x in r[6:9]]
        if len(r) == 10:
            info = info_servizio_valida(r[9], r)
            if info:
                riga += [""] * (9 - len(riga)) + [info]
        punti.append(riga)

    if SERVIZI_OUT.exists():
        shutil.rmtree(SERVIZI_OUT)
    SERVIZI_OUT.mkdir(parents=True)
    out_servizi = SERVIZI_OUT / "servizi.json"
    out_servizi.write_text(dump_json_sicuro({"c": categorie, "p": punti}), encoding="utf-8")
    # Gate in modalita' servizi (nomi omonimi) e strade (indirizzi sulle vie omonime).
    if check_zero_footprint(out_servizi, strade=True, servizi=True) != 0:
        raise SystemExit("Errore: il gate ha trovato footprint in " + str(out_servizi) + ". Build FALLITA.")
    print("Servizi: " + str(len(punti)) + " punti in " + str(len(categorie)) + " categorie, gate OK.")
    out_parchi = copia_parchi_bordo()
    return hash_corto([out_servizi, out_parchi])


def copia_parchi_bordo():
    # Parchi e ville col perimetro, per misurare i 15 minuti dal bordo (prepara_parchi_bordo.py):
    # {fonte, licenza, scaricato, passo_m, p: [[nome, lat0, lon0, delta...]]}, riscritto campo per
    # campo. Per il gate e' un file di servizi (nomi di parchi omonimi di piazze, vedi servizi.json).
    path = SERVIZI_SRC / "parchi-bordo.json"
    if not path.exists():
        raise SystemExit("Errore: input mancante " + str(path) + " (python3 prepara_parchi_bordo.py).")
    try:
        d = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(d, dict) or not all(k in d for k in ("fonte", "licenza", "scaricato", "passo_m", "p")):
            raise ValueError("campi mancanti")
        if not all(isinstance(d[k], str) and d[k] for k in ("fonte", "licenza", "scaricato")):
            raise ValueError("fonte, licenza e data devono essere testo")
        if not _intero(d["passo_m"]) or d["passo_m"] < 1:
            raise ValueError("passo_m")
        if not isinstance(d["p"], list) or not d["p"]:
            raise ValueError("p")
        parchi = []
        for r in d["p"]:
            if (not isinstance(r, list) or len(r) < 5 or not isinstance(r[0], str) or not r[0]
                    or not all(_intero(x) for x in r[1:]) or len(r) % 2 == 0):
                raise ValueError("parco non valido: " + str(r)[:80])
            parchi.append(list(r))
        out = {"fonte": d["fonte"], "licenza": d["licenza"], "scaricato": d["scaricato"],
               "passo_m": d["passo_m"], "p": parchi}
    except (ValueError, json.JSONDecodeError) as exc:
        raise SystemExit("Errore: " + str(path) + " non valido (" + str(exc) + ").")
    f = SERVIZI_OUT / "parchi-bordo.json"
    f.write_text(dump_json_sicuro(out), encoding="utf-8")
    if check_zero_footprint(f, strade=True, servizi=True) != 0:
        raise SystemExit("Errore: il gate ha trovato footprint in " + str(f) + ". Build FALLITA.")
    print("Parchi dal bordo: " + str(len(parchi)) + " parchi, gate OK.")
    return f


def copia_rete(produzione=False):
    # Citta' dei 15 minuti: la rete pedonale (solo geometria, ~20 MB in 1.175 riquadri,
    # fuori da git: si rifa' con prepara_rete_pedonale.py). Senza rete la build di
    # anteprima non si ferma: avvisa e la mappa esce senza "A piedi in 15 minuti" (versione a None).
    if RETE_OUT.exists():
        shutil.rmtree(RETE_OUT)
    if QUINDICI_VECCHIO_OUT.exists():
        QUINDICI_VECCHIO_OUT.unlink()
    if not (RETE_SRC / "indice.json").exists():
        if produzione:
            raise SystemExit("Errore: manca la rete pedonale " + str(RETE_SRC) + ": la build di produzione "
                             "non esce senza \"A piedi in 15 minuti\" (python3 prepara_rete_pedonale.py).")
        print("ATTENZIONE: manca la rete pedonale " + str(RETE_SRC) + ": la mappa esce SENZA "
              "\"A piedi in 15 minuti\". Per riaverla vedi README, sezione citta' dei 15 minuti.")
        return None
    shutil.copytree(RETE_SRC, RETE_OUT)
    # La rete passa dal gate, file per file: e' solo geometria, ma dist/ si pubblica
    # tutta. In silenzio sui file puliti (sono 1.176), a voce sul primo sporco.
    file_rete = sorted(RETE_OUT.glob("*.json"))
    for f in file_rete:
        uscita = io.StringIO()
        with contextlib.redirect_stdout(uscita):
            esito = check_zero_footprint(f)
        if esito != 0:
            print(uscita.getvalue())
            raise SystemExit("Errore: il gate ha trovato footprint in " + str(f) + ". Build FALLITA.")
    print("15 minuti: " + str(len(list(RETE_OUT.glob("r*.json")))) + " riquadri di rete, gate OK su "
          + str(len(file_rete)) + " file.")
    return hash_corto(file_rete)


def copia_rete_bici(produzione=False, senza_bici=False):
    # 15 minuti in bici: stesso formato della rete pedonale, coi metri equivalenti a
    # 15 km/h (prepara_rete_bici.py). In produzione e' obbligatoria, come la rete
    # pedonale, cosi' un deploy non perde la bici senza accorgersene; --senza-bici la
    # toglie per scelta. In anteprima, senza, la mappa esce col solo "a piedi".
    if RETE_BICI_OUT.exists():
        shutil.rmtree(RETE_BICI_OUT)
    if senza_bici:
        print("Rete bici lasciata fuori (--senza-bici): la mappa esce col solo \"a piedi\".")
        return None
    if not (RETE_BICI_SRC / "indice.json").exists():
        if produzione:
            raise SystemExit("Errore: manca la rete bici " + str(RETE_BICI_SRC) + ": la build di "
                             "produzione non esce senza i 15 minuti in bici (python3 prepara_rete_bici.py, "
                             "oppure --senza-bici per uscire apposta col solo \"a piedi\").")
        print("ATTENZIONE: manca la rete bici " + str(RETE_BICI_SRC) + ": la mappa esce senza "
              "i 15 minuti in bici (python3 prepara_rete_bici.py).")
        return None
    shutil.copytree(RETE_BICI_SRC, RETE_BICI_OUT)
    file_rete = sorted(RETE_BICI_OUT.glob("*.json"))
    for f in file_rete:
        uscita = io.StringIO()
        with contextlib.redirect_stdout(uscita):
            esito = check_zero_footprint(f)
        if esito != 0:
            print(uscita.getvalue())
            raise SystemExit("Errore: il gate ha trovato footprint in " + str(f) + ". Build FALLITA.")
    print("15 minuti in bici: " + str(len(list(RETE_BICI_OUT.glob("r*.json")))) + " riquadri, gate OK.")
    return hash_corto(file_rete)


def copia_ciclabili():
    # Piste e corsie ciclabili, riscritte campo per campo (tipo 0/1 e interi): solo geometria.
    f = PISTE_OUT / "ciclabili.json"
    if f.exists():
        f.unlink()
    if not CICLABILI_SRC.exists():
        print("ATTENZIONE: manca " + str(CICLABILI_SRC) + ": la mappa esce senza piste ciclabili.")
        return None
    try:
        d = json.loads(CICLABILI_SRC.read_text(encoding="utf-8"))
        linee = [[int(t), [int(x) for x in flat]] for t, flat in d["l"]]
        if any(t not in (0, 1) or len(flat) < 4 or len(flat) % 2 for t, flat in linee):
            raise ValueError("tratti non validi")
    except (KeyError, TypeError, ValueError, json.JSONDecodeError) as exc:
        raise SystemExit("Errore: " + str(CICLABILI_SRC) + " non valido (" + str(exc) + ").")
    PISTE_OUT.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps({"l": linee}, separators=(",", ":")), encoding="utf-8")
    if check_zero_footprint(f) != 0:
        raise SystemExit("Errore: il gate ha trovato footprint in " + str(f) + ". Build FALLITA.")
    print("Piste ciclabili: " + str(len(linee)) + " tratti, gate OK.")
    return hash_corto([f])


def _ok_int(x):
    return isinstance(x, int) and not isinstance(x, bool)


def _ok_flat(flat):
    return isinstance(flat, list) and len(flat) >= 4 and len(flat) % 2 == 0 and all(_ok_int(x) for x in flat)


def _ok_str(x):
    return isinstance(x, str)


def _ok_num(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool)


def _biciplan_pulito(d):
    # Riscrive campo per campo e valida forma e tipi; ValueError se qualcosa non torna.
    def chiedi(cond, cosa):
        if not cond:
            raise ValueError(cosa)

    chiedi(isinstance(d, dict), "radice")
    chiedi(_ok_str(d["fonte"]) and _ok_str(d["data_biciplan"]), "fonte")
    stati = d["stati"]
    chiedi(isinstance(stati, list) and len(stati) == 8 and all(_ok_str(x) for x in stati), "stati")
    tratte = []
    for t in d["t"]:
        chiedi(all(_ok_int(t[k]) for k in ("i", "s", "g", "p", "k", "l", "v")), "tratta")
        chiedi(_ok_str(t["n"]) and 0 <= t["s"] <= 7 and 0 <= t["g"] <= 2 and t["p"] in (0, 1)
               and 0 <= t["l"] <= 6 and t["v"] in (0, 1) and t["k"] >= 0, "valori tratta")
        chiedi(isinstance(t["m"], list) and all(_ok_int(x) for x in t["m"]), "municipi")
        chiedi(isinstance(t["c"], list) and all(_ok_flat(f) for f in t["c"]), "geometria tratta")
        tratte.append({"i": t["i"], "n": t["n"], "s": t["s"], "g": t["g"], "p": t["p"], "k": t["k"],
                       "m": list(t["m"]), "l": t["l"], "v": t["v"], "c": [list(f) for f in t["c"]]})
    anni = []
    for a in d["a"]:
        chiedi(_ok_int(a["y"]) and _ok_int(a["k"]) and _ok_str(a["n"]) and _ok_str(a["da"])
               and _ok_str(a["a"]), "anno")
        chiedi(isinstance(a["c"], list) and all(_ok_flat(f) for f in a["c"]), "geometria anno")
        voce = {"y": a["y"], "n": a["n"], "da": a["da"], "a": a["a"], "k": a["k"], "c": [list(f) for f in a["c"]]}
        if "osm" in a:   # timeline 2023-2025 da OpenStreetMap: km presenti a fine anno in centesimi
            chiedi(a["osm"] == 1 and _ok_int(a["osm"]) and _ok_int(a.get("km_osm")) and a["km_osm"] >= 0, "anno osm")
            voce["osm"], voce["km_osm"] = 1, a["km_osm"]
        anni.append(voce)
    serie = {}
    for chiave in ("istat", "stima"):
        voci = d[chiave]
        chiedi(isinstance(voci, list) and all(isinstance(v, list) and len(v) == 2 and _ok_int(v[0])
                                              and _ok_num(v[1]) for v in voci), chiave)
        serie[chiave] = [[v[0], v[1]] for v in voci]
    osm = d["osm_km"]
    chiedi(isinstance(osm, dict) and _ok_int(osm["pista"]) and _ok_int(osm["corsia"]), "osm_km")
    grab = d["grab"]
    chiedi(isinstance(grab, dict) and _ok_str(grab["aggiornato"]) and isinstance(grab["lotti"], list), "grab")
    lotti = []
    for lo in grab["lotti"]:
        chiedi(_ok_int(lo["n"]) and _ok_str(lo["tratta"]) and _ok_num(lo["km"]) and _ok_str(lo["stato"]), "lotto")
        lotti.append({"n": lo["n"], "tratta": lo["tratta"], "km": lo["km"], "stato": lo["stato"]})
    return {"fonte": d["fonte"], "data_biciplan": d["data_biciplan"], "stati": list(stati), "t": tratte,
            "a": anni, "istat": serie["istat"], "stima": serie["stima"],
            "osm_km": {"pista": osm["pista"], "corsia": osm["corsia"]},
            "grab": {"aggiornato": grab["aggiornato"], "lotti": lotti}}


def _acqua_pulita(d):
    """La lente Acqua campo per campo: solo numeri, codici d'area, municipi e testi corti noti.
    f: [id, tipo, lat, lon, attiva, area, municipio, nome?]; c: [id, indirizzo, lat, lon, area, municipio]."""
    tipi = [str(t) for t in d["tipi"]]
    if not tipi or any(len(t) > 40 for t in tipi):
        raise ValueError("tipi")

    def coord(lat, lon):
        lat, lon = float(lat), float(lon)
        if not (41.6 < lat < 42.2 and 12.2 < lon < 12.9):
            raise ValueError("coordinate fuori Roma")
        return round(lat, 5), round(lon, 5)

    def area(a, m):
        a, m = str(a), str(m)
        if not re.fullmatch(r"[A-Z]{1,3}\.[A-Z0-9.]{1,12}", a) or not re.fullmatch(r"[IVX]{1,5}", m):
            raise ValueError("area " + a)
        return a, m

    f = []
    for r in d["f"]:
        if len(r) not in (7, 8) or not (0 <= int(r[1]) < len(tipi)) or r[4] not in (0, 1):
            raise ValueError("riga fontanella")
        riga = [int(r[0]), int(r[1]), *coord(r[2], r[3]), int(r[4]), *area(r[5], r[6])]
        if len(r) == 8:
            nome = str(r[7])
            if not nome or len(nome) > 80:
                raise ValueError("nome fontanella")
            riga.append(nome)
        f.append(riga)
    c = []
    for r in d["c"]:
        if len(r) != 6 or not str(r[1]) or len(str(r[1])) > 80:
            raise ValueError("riga casa dell'acqua")
        c.append([int(r[0]), str(r[1]), *coord(r[2], r[3]), *area(r[4], r[5])])
    if len({r[0] for r in f}) != len(f) or len({r[0] for r in c}) != len(c):
        raise ValueError("id doppi")
    data = str(d.get("data", ""))
    if data and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", data):
        raise ValueError("data")
    return {"data": data, "tipi": tipi, "f": f, "c": c}


def copia_acqua():
    # Lente Acqua (prepara_acqua.py): riscritta campo per campo, gate in modalita' strade e servizi
    # (indirizzi delle case dell'acqua, nomi delle fontane monumentali). Ritorna l'hash.
    f = ACQUA_OUT / "acqua.json"
    if f.exists():
        f.unlink()
    if not ACQUA_SRC.exists():
        print("ATTENZIONE: manca " + str(ACQUA_SRC) + ": la lente Acqua non esce.")
        return None
    try:
        pulito = _acqua_pulita(json.loads(ACQUA_SRC.read_text(encoding="utf-8")))
    except (KeyError, TypeError, ValueError, json.JSONDecodeError) as exc:
        raise SystemExit("Errore: " + str(ACQUA_SRC) + " non valido (" + str(exc) + ").")
    ACQUA_OUT.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps(pulito, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    if check_zero_footprint(f, strade=True, servizi=True) != 0:
        raise SystemExit("Errore: il gate ha trovato footprint in " + str(f) + ". Build FALLITA.")
    print("Acqua: " + str(len(pulito["f"])) + " fontanelle e " + str(len(pulito["c"])) + " case dell'acqua, gate OK.")
    return hash_corto([f])


def _caldo_pulito(d, codici):
    """La lente Caldo campo per campo: solo numeri dentro limiti plausibili, un valore per ogni area
    della mappa. a: {codice area: [scarto in gradi, temperatura in gradi, ndvi, immagini utili]}."""
    da, al = str(d["da"]), str(d["al"])
    if not all(re.fullmatch(r"\d{4}-\d{2}-\d{2}", x) for x in (da, al)) or da > al:
        raise ValueError("date")
    immagini = d["immagini"]
    if type(immagini) is not int or not 1 <= immagini <= 500:
        raise ValueError("immagini")
    if set(d["a"]) != set(codici):
        raise ValueError("le aree non sono quelle della mappa")
    a = {}
    for c, r in d["a"].items():
        if len(r) != 4 or any(type(x) not in (int, float) for x in r):
            raise ValueError("riga " + c)
        scarto, gradi, ndvi, utili = r
        if not (-20 <= scarto <= 20 and 10 <= gradi <= 75 and -1 <= ndvi <= 1):
            raise ValueError("valore fuori scala: " + c)
        if type(utili) is not int or not 1 <= utili <= immagini:
            raise ValueError("immagini utili: " + c)
        a[c] = [scarto, gradi, ndvi, utili]
    return {"da": da, "al": al, "immagini": immagini, "a": a}


def copia_caldo(quartieri_geojson):
    # Lente Caldo (prepara_caldo.py): riscritta campo per campo, poi il gate. Ritorna l'hash.
    f = CALDO_OUT / "caldo.json"
    if f.exists():
        f.unlink()
    if not CALDO_SRC.exists():
        print("ATTENZIONE: manca " + str(CALDO_SRC) + ": la lente Caldo non esce.")
        return None
    codici = [x["properties"]["codice"] for x in quartieri_geojson["features"]]
    try:
        pulito = _caldo_pulito(json.loads(CALDO_SRC.read_text(encoding="utf-8")), codici)
    except (KeyError, TypeError, ValueError, AttributeError, json.JSONDecodeError) as exc:
        raise SystemExit("Errore: " + str(CALDO_SRC) + " non valido (" + str(exc) + ").")
    CALDO_OUT.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps(pulito, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    if check_zero_footprint(f) != 0:
        raise SystemExit("Errore: il gate ha trovato footprint in " + str(f) + ". Build FALLITA.")
    print("Caldo: " + str(len(pulito["a"])) + " aree da " + str(pulito["immagini"]) + " immagini, gate OK.")
    return hash_corto([f])


def copia_biciplan():
    # Biciplan di Roma (prepara_biciplan.py): riscritto campo per campo, gate in modalita' strade
    # (contiene nomi di vie, omonimi ammessi in zero_footprint_termini.json). Ritorna l'hash.
    f = PISTE_OUT / "biciplan.json"
    if f.exists():
        f.unlink()
    if not BICIPLAN_SRC.exists():
        print("ATTENZIONE: manca " + str(BICIPLAN_SRC) + ": la lente Ciclabili esce senza Biciplan.")
        return None
    try:
        pulito = _biciplan_pulito(json.loads(BICIPLAN_SRC.read_text(encoding="utf-8")))
    except (KeyError, TypeError, ValueError, json.JSONDecodeError) as exc:
        raise SystemExit("Errore: " + str(BICIPLAN_SRC) + " non valido (" + str(exc) + ").")
    PISTE_OUT.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps(pulito, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    if check_zero_footprint(f, strade=True) != 0:
        raise SystemExit("Errore: il gate ha trovato footprint in " + str(f) + ". Build FALLITA.")
    print("Biciplan: " + str(len(pulito["t"])) + " tratte, gate OK.")
    return hash_corto([f])



# --- Lente Trasporti (quarto giro): rete, fermate e orari programmati ---
# I dati di data/tpl/ (prepara_gtfs.py, formato 2 in data/tpl/FORMATO.md, e prepara_ferrovie.py) sono la
# fonte. Sul sito escono, tutti della stessa generazione (gen):
#   tpl/rete.json        le linee (tipo, sigla, capolinea, gestore, feed, colore, tracciati) e le fermate
#                        raggruppate (paline con lo stesso nome entro TPL_STESSA_FERMATA_M diventano una
#                        fermata) con, per ogni linea che ci passa, dove va da li'. Formato in fondo a
#                        data/tpl/FORMATO.md, "Sul sito".
#   tpl/manifest.json    e tpl/linee/<id>.json: gli orari programmati (formato 2, riscritti campo per
#                        campo); la lente scarica un file di linea solo quando apre la linea o la fermata.
#                        Se un file di linea manca o e' di un'altra generazione, questi non escono: la
#                        lente va avanti senza orari (VERSIONI.tplOrari false) e il build lo dice.
#   tpl/indice.json      la copertura per area (copia_indice_trasporti), per la vista Copertura e la riga
#                        nella scheda dell'area.
# linee.json e fermate.json non escono: rete.json li riassume.
TPL_SRC = SCRIPT_DIR / "data" / "tpl"
TPL_OUT = DIST_DIR / "tpl"
TPL_RETE_OUT = TPL_OUT / "rete.json"
TPL_VERSIONE_RETE = 3
TPL_STESSA_FERMATA_M = 250
TPL_DESTINAZIONI_MAX = 2
TPL_CATEGORIE = ("metro", "treno", "tram", "bus", "nott", "cotral")
_RE_ID_LINEA = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$")
_RE_ID_FERMATA = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$")
_RE_DATA = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_RE_GENERATO = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(Z|[+-]\d{2}:\d{2})$")
_RE_COLORE = re.compile(r"^([0-9A-Fa-f]{6})?$")
_RE_FEED = re.compile(r"^[a-z][a-z0-9-]{0,19}$")
_RE_HTTPS_TPL = re.compile(r"^https://[^\s\"'<>]+$")
TPL_STATI_DATA = ("ok", "stub", "assente")
FERROVIE_STATI = ("attiva", "sospesa", "chiusa")
_RE_SOTTOTIPO = re.compile(r"^[a-z]{1,20}$")
# Tipi di linea ammessi nei file con orari (FORMATO.md, versione 2); i treni con orari arrivano come "treno".
TPL_TIPI = ("metro", "tram", "bus", "cotral", "treno")
TPL_MOTIVI_NOTTE = ("divergente", "dopo-incerto", "dopo-assente")
TPL_VERSIONE = 2
# Bit dei tipi nella maschera delle fermate: oggi 1, 2, 4, 8, 16 (FORMATO.md). Si accetta un byte
# intero: un tipo nuovo (un bit in piu') non deve fermare il build prima che la lente lo conosca.
TPL_MASCHERA_MAX = 255
TPL_MANIFEST_OUT = TPL_OUT / "manifest.json"
TPL_LINEE_OUT = TPL_OUT / "linee"

# Origine remota dei dati della lente Trasporti: la cartella tpl/ pubblicata ogni notte su GitHub Pages
# dal workflow aggiorna-trasporti (manifest.json, rete.json, linee/<id>.json, indice.json, della stessa
# gen). Vuota = la lente legge solo la copia nel sito (dist/tpl/) e la CSP resta quella di sempre. Con un
# indirizzo la lente chiede prima il manifest remoto e lo usa se e' piu' fresco della copia nel sito
# (altrimenti, o se non risponde, ripiega sulla copia nel sito, senza mai mischiare le due); la CSP ammette
# quell'origine in connect-src. La variabile d'ambiente MAPPA_TPL_REMOTO vale piu' della costante. Solo
# https (http solo per localhost e 127.0.0.1, per le prove). Accesa dal 26 novembre 2026, dopo la prima
# pubblicazione su GitHub Pages (README, "Aggiornamento notturno"). MAPPA_TPL_REMOTO= (vuota) la spegne.
TPL_REMOTO = "https://urbe-hub.github.io/quartieri-roma-2026/tpl/"
MARKER_TPL_REMOTO = "/*<<TPL_REMOTO>>*/"
_RE_TPL_REMOTO = re.compile(r"^(https://[A-Za-z0-9.-]+(:\d{1,5})?|http://(localhost|127\.0\.0\.1)(:\d{1,5})?)(/[A-Za-z0-9._~/-]*)?$")


def tpl_remoto():
    # L'indirizzo base dell'origine remota, con la barra finale ("" = spenta).
    valore = os.environ.get("MAPPA_TPL_REMOTO", TPL_REMOTO).strip()
    if not valore:
        return ""
    if not _RE_TPL_REMOTO.match(valore):
        raise SystemExit("Errore: TPL_REMOTO deve essere un indirizzo https (o http://localhost per le prove), senza"
                         " query ne' frammento (" + valore + ").")
    return valore if valore.endswith("/") else valore + "/"


def tpl_remoto_build(produzione):
    # L'origine remota della pagina: in produzione solo https (http e' per le prove su localhost).
    remoto = tpl_remoto()
    if produzione and remoto.startswith("http://"):
        raise SystemExit("Errore: in produzione TPL_REMOTO deve essere https (" + remoto + ").")
    return remoto


def tpl_remoto_origine():
    # Schema, host e porta dell'origine remota, per la CSP ("" se spenta).
    base = tpl_remoto()
    if not base:
        return ""
    return re.match(r"^(https?://[^/]+)", base).group(1)


def applica_tpl_remoto(html, remoto):
    # Nel template la riga e' `const TPL_REMOTO = /*<<TPL_REMOTO>>*/"";`: si sostituisce tutta la sequenza
    # marcatore + "" con la stringa JSON dell'origine (spenta: resta ""). Senza il "" dopo, solo il
    # marcatore. Se il marcatore non c'e' (template di un giro senza origine remota) si avvisa e basta:
    # la pagina legge solo la copia nel sito.
    valore = dump_json_sicuro(remoto)
    if html.count(MARKER_TPL_REMOTO) > 1:
        raise SystemExit("Errore: marker " + MARKER_TPL_REMOTO + " trovato piu' di una volta nel template.")
    if MARKER_TPL_REMOTO + '""' in html:
        return html.replace(MARKER_TPL_REMOTO + '""', valore, 1)
    if MARKER_TPL_REMOTO in html:
        return html.replace(MARKER_TPL_REMOTO, valore, 1)
    if remoto:
        print("ATTENZIONE: TPL_REMOTO acceso (" + remoto + ") ma il template non ha il marker " + MARKER_TPL_REMOTO
              + ": la lente legge solo la copia nel sito.")
    else:
        print("Avviso: il template non ha il marker " + MARKER_TPL_REMOTO + " (origine remota dei trasporti).")
    return html


def _tpl_data(x):
    if not (_ok_str(x) and _RE_DATA.match(x)):
        return False
    try:
        datetime.date.fromisoformat(x)
    except ValueError:
        return False
    return True


def _tpl_chiedi(cond, cosa):
    if not cond:
        raise ValueError(cosa)


def _tpl_categoria(l):
    # La categoria a schermo: le notturne (sottotipo dei dati) a parte, il resto il tipo.
    if l["t"] in ("bus", "tram", "metro") and "notturna" in l.get("s", []):
        return "nott"
    return l["t"]


def _tpl_testo(x, massimo=200):
    return isinstance(x, str) and 0 < len(x) <= massimo


def _tpl_norm_nome(s):
    # Chiave per riconoscere due paline della stessa fermata: minuscole, senza accenti, punteggiatura e
    # spazi doppi ("P.zza Venezia" e "P.za Venezia" restano diverse: il feed scrive lo stesso nome).
    import unicodedata
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode("ascii").lower()
    return " ".join(re.sub(r"[^a-z0-9()]+", " ", s).split())


def _tpl_metri(a, b):
    # Distanza in metri fra due punti (lat, lon) in gradi, approssimazione piana (vale a Roma).
    dy = (a[0] - b[0]) * 111195.0
    dx = (a[1] - b[1]) * 111195.0 * math.cos(math.radians((a[0] + b[0]) / 2))
    return math.hypot(dx, dy)


def _tpl_gruppi(punti, chiavi, raggio):
    # Raggruppa i punti con la stessa chiave entro raggio metri, a catena (union-find). Ritorna la lista
    # dei gruppi, ciascuno la lista degli indici in ordine; i gruppi nell'ordine del primo indice.
    padre = list(range(len(punti)))

    def radice(i):
        while padre[i] != i:
            padre[i] = padre[padre[i]]
            i = padre[i]
        return i

    per_chiave = {}
    for i, k in enumerate(chiavi):
        per_chiave.setdefault(k, []).append(i)
    for idx in per_chiave.values():
        for a in range(len(idx)):
            for b in range(a + 1, len(idx)):
                i, j = idx[a], idx[b]
                if _tpl_metri(punti[i], punti[j]) <= raggio:
                    ri, rj = radice(i), radice(j)
                    if ri != rj:
                        padre[max(ri, rj)] = min(ri, rj)
    gruppi = {}
    for i in range(len(punti)):
        gruppi.setdefault(radice(i), []).append(i)
    return [gruppi[k] for k in sorted(gruppi)]


def _tpl_destinazioni(cartella, linee, gen=None):
    # Per ogni (fermata, indice di linea) le destinazioni dei percorsi che li' fanno salire, dal percorso
    # piu' usato (i percorsi di un file di linea sono in quell'ordine). L'ultima fermata di un percorso
    # non conta (li' si scende), salvo quando la corsa prosegue oltre il tratto scritto (ap [.., 1]).
    # Un file di linea di un'altra generazione (gen diverso dal manifest) non si legge: mai mischiare.
    dest = {}
    for li, l in enumerate(linee):
        f = cartella / ("linee/" + l["id"] + ".json")
        if not f.exists():
            continue
        d = json.loads(f.read_text(encoding="utf-8"))
        if gen is not None and d.get("gen") != gen:
            continue
        _tpl_chiedi(d.get("id") == l["id"], "file di linea " + l["id"])
        for p in d.get("p", []):
            ferme = p.get("f") or []
            h = p.get("h")
            _tpl_chiedi(_tpl_testo(h, 120) and isinstance(ferme, list), "percorso di " + l["id"])
            prosegue = isinstance(p.get("ap"), list) and len(p["ap"]) == 2 and p["ap"][1] == 1
            for k, fid in enumerate(ferme):
                if k == len(ferme) - 1 and not prosegue:
                    continue
                lista = dest.setdefault((fid, li), [])
                if h not in lista:
                    lista.append(h)
    return dest


# Gli orari sul sito (quarto giro): manifest.json e i file per linea, riscritti campo per campo come nel
# secondo giro. linee.json e fermate.json si puliscono solo per controllare i file di linea (righe, paline).

def _tpl_flat(g):
    # Una polilinea a delta (codifica di biciplan.json), o la lista vuota se manca il tracciato.
    return isinstance(g, list) and (g == [] or _ok_flat(g))


def _tpl_manifest_pulito(d):
    # manifest.json: versione, generazione, le 8 date da rif-1 a rif+6, frequenze, feed con le loro
    # fonti e gli stati delle date, conteggi e pesi. Riscritto campo per campo; campi in piu' si
    # lasciano fuori senza fermare il build.
    _tpl_chiedi(isinstance(d, dict) and d.get("v") == TPL_VERSIONE, "versione del manifest")
    _tpl_chiedi(_ok_str(d["generato"]) and _RE_GENERATO.match(d["generato"]), "generato")
    _tpl_chiedi(_tpl_data(d["rif"]), "rif")
    # gen: l'identificativo di generazione (AAAAMMGGhhmmss), uguale in tutti i file dello stesso giro
    _tpl_chiedi("gen" not in d or (_ok_str(d["gen"]) and re.match(r"^\d{14}$", d["gen"])), "gen")
    rif = datetime.date.fromisoformat(d["rif"])
    attese = [(rif + datetime.timedelta(days=i)).isoformat() for i in range(-1, 7)]
    _tpl_chiedi(d["date"] == attese, "date (attese le 8 da rif-1 a rif+6)")
    fr = d["frequenze"]
    _tpl_chiedi(isinstance(fr, dict) and fr["giorno"] in attese and isinstance(fr["ripiego"], bool), "frequenze")
    fasce = fr["fasce"]
    _tpl_chiedi(isinstance(fasce, list) and fasce and all(isinstance(x, list) and len(x) == 2 and _ok_int(x[0]) and _ok_int(x[1])
                                                         and 0 <= x[0] < x[1] <= 48 for x in fasce), "fasce")
    feed = d["feed"]
    _tpl_chiedi(isinstance(feed, dict) and feed, "feed")
    feed_out = {}
    for nome, f in feed.items():
        _tpl_chiedi(_ok_str(nome) and _RE_FEED.match(nome) and isinstance(f, dict), "nome del feed")
        _tpl_chiedi(_ok_str(f["fonte"]) and f["fonte"].strip() and _ok_str(f["licenza"]), "fonte del feed " + nome)
        _tpl_chiedi(_ok_str(f["url"]) and re.match(r"^https?://[^\s\"'<>]+$", f["url"]), "url del feed " + nome)
        _tpl_chiedi(_tpl_data(f["data"]), "data del feed " + nome)
        cal = f["calendario"]
        _tpl_chiedi(isinstance(cal, list) and len(cal) == 2 and all(_tpl_data(x) for x in cal) and cal[0] <= cal[1],
                    "calendario del feed " + nome)
        stati = f["date"]
        _tpl_chiedi(isinstance(stati, dict) and set(stati) == set(attese) and all(stati[x] in TPL_STATI_DATA for x in attese),
                    "stati delle date del feed " + nome)
        _tpl_chiedi(_ok_int(f["linee"]) and f["linee"] >= 0 and _ok_int(f["fermate"]) and f["fermate"] >= 0, "conteggi del feed " + nome)
        # nell'ordine di FORMATO.md; nome, servizio, gestori e incerte facoltativi (arrivati dopo)
        uscita = {}
        if "nome" in f:   # il nome breve, per la riga di attribuzione
            _tpl_chiedi(_ok_str(f["nome"]) and f["nome"].strip() and len(f["nome"]) <= 60, "nome del feed " + nome)
            uscita["nome"] = f["nome"]
        uscita.update({"fonte": f["fonte"], "licenza": f["licenza"]})
        if "pagina" in f:   # la pagina ufficiale della fonte, sempre https (il link pubblico)
            _tpl_chiedi(_ok_str(f["pagina"]) and re.match(r"^https://[^\s\"'<>]+$", f["pagina"]), "pagina del feed " + nome)
            uscita["pagina"] = f["pagina"]
        uscita.update({"url": f["url"], "data": f["data"], "calendario": list(cal)})
        if "servizio" in f:   # prima e ultima data con corse
            se = f["servizio"]
            _tpl_chiedi(isinstance(se, list) and len(se) == 2 and all(_tpl_data(x) for x in se) and se[0] <= se[1],
                        "servizio del feed " + nome)
            uscita["servizio"] = list(se)
        uscita["date"] = {x: stati[x] for x in attese}
        if "gestori" in f:   # l'ultima data con corse di ogni gestore
            ge = f["gestori"]
            _tpl_chiedi(isinstance(ge, dict) and all(_ok_str(k) and k.strip() and _tpl_data(v) for k, v in ge.items()), "gestori del feed " + nome)
            uscita["gestori"] = dict(ge)
        uscita.update({"linee": f["linee"], "fermate": f["fermate"]})
        if "incerte" in f:   # le coppie [linea, data] con due orari alternativi
            inc = f["incerte"]
            _tpl_chiedi(isinstance(inc, list) and all(isinstance(x, list) and len(x) == 2 and _ok_str(x[0]) and _RE_ID_LINEA.match(x[0])
                                                      and x[1] in attese for x in inc), "incerte del feed " + nome)
            uscita["incerte"] = [list(x) for x in inc]
        if "notti" in f:   # le notti incerte: [linea, giorno, minuto di fine, motivo]
            nt = f["notti"]
            _tpl_chiedi(isinstance(nt, list) and all(isinstance(x, list) and len(x) == 4 and _ok_str(x[0]) and _RE_ID_LINEA.match(x[0])
                                                     and x[1] in attese and _ok_int(x[2]) and 0 < x[2] <= 2880 and x[3] in TPL_MOTIVI_NOTTE
                                                     for x in nt), "notti del feed " + nome)
            uscita["notti"] = [list(x) for x in nt]
        feed_out[nome] = uscita
    _tpl_chiedi(all(stato == "ok" for stato in (feed_out[n]["date"][fr["giorno"]] for n in feed_out)), "giorno delle frequenze senza orari")
    # feed chiesti e saltati per intero: {feed: {"nome": nome breve, "motivo": testo}} (facoltativo)
    saltati = d.get("saltati", {})
    _tpl_chiedi(isinstance(saltati, dict) and all(
        _ok_str(k) and _RE_FEED.match(k) and k not in feed_out and isinstance(v, dict) and _ok_str(v.get("nome")) and v["nome"].strip()
        and len(v["nome"]) <= 80 and _ok_str(v.get("motivo")) for k, v in saltati.items()), "saltati")
    saltati = {k: {"nome": v["nome"], "motivo": v["motivo"]} for k, v in saltati.items()}
    c = d["conteggi"]
    _tpl_chiedi(isinstance(c, dict) and isinstance(c["linee"], dict)
                and all(_ok_str(k) and _ok_int(v) and v >= 0 for k, v in c["linee"].items()), "conteggi delle linee")
    _tpl_chiedi(_ok_int(c["fermate"]) and c["fermate"] >= 0 and _ok_int(c["senza_corse"]) and c["senza_corse"] >= 0, "conteggi")
    _tpl_chiedi(isinstance(c["corse"], dict) and set(c["corse"]) <= set(attese)
                and all(_ok_int(v) and v >= 0 for v in c["corse"].values()), "corse per data")
    p = d["pesi"]
    _tpl_chiedi(isinstance(p, dict) and isinstance(p["massimo"], list) and len(p["massimo"]) == 2 and _ok_str(p["massimo"][0])
                and _ok_int(p["massimo"][1]), "pesi")
    pesi = {"massimo": list(p["massimo"])}
    for k in ("linee.json", "fermate.json", "linee"):
        _tpl_chiedi(isinstance(p[k], list) and all(_ok_int(x) and x >= 0 for x in p[k]), "pesi " + k)
        pesi[k] = list(p[k])
    return {"v": TPL_VERSIONE, "generato": d["generato"], "rif": d["rif"], **({"gen": d["gen"]} if "gen" in d else {}), "date": attese,
            "frequenze": {"giorno": fr["giorno"], "ripiego": fr["ripiego"], "fasce": [list(x) for x in fasce]},
            "feed": feed_out, "saltati": dict(saltati),
            "conteggi": {"linee": dict(c["linee"]), "fermate": c["fermate"], "corse": {x: c["corse"][x] for x in attese if x in c["corse"]},
                         "senza_corse": c["senza_corse"]},
            "pesi": {k: pesi[k] for k in ("linee.json", "fermate.json", "linee", "massimo")}}


def _tpl_linee_pulito(d, man):
    # linee.json: riscritto campo per campo, forma e tipi come in data/tpl/FORMATO.md (versione 2).
    _tpl_chiedi(isinstance(d, dict) and d.get("v") == TPL_VERSIONE, "versione di linee.json")
    _tpl_chiedi(d["rif"] == man["rif"] and d.get("gen") == man.get("gen"), "rif o gen di linee.json diversi dal manifest")
    _tpl_chiedi(d["date"] == man["date"], "date di linee.json diverse dal manifest")
    n_fasce = len(man["frequenze"]["fasce"])
    linee, visti = [], set()
    for l in d["l"]:
        _tpl_chiedi(isinstance(l, dict) and _ok_str(l["id"]) and _RE_ID_LINEA.match(l["id"]) and l["id"].lower() not in visti, "id linea")
        lid = l["id"]
        visti.add(lid.lower())
        _tpl_chiedi(l["t"] in TPL_TIPI, "tipo linea " + lid)
        _tpl_chiedi(isinstance(l["s"], list) and all(_ok_str(x) and _RE_SOTTOTIPO.match(x) for x in l["s"]), "sottotipi " + lid)
        _tpl_chiedi(_ok_str(l["n"]) and _ok_str(l["a"]) and _ok_str(l["c"]) and _RE_COLORE.match(l["c"]), "testi " + lid)
        _tpl_chiedi(l["fo"] in man["feed"], "feed della linea " + lid)
        ok = [x for x in man["date"] if man["feed"][l["fo"]]["date"][x] == "ok"]
        k = l["k"]
        # solo le date con corse, e solo date con orari del feed della linea
        _tpl_chiedi(isinstance(k, dict) and set(k) <= set(ok) and all(_ok_int(v) and v >= 1 for v in k.values()), "corse " + lid)
        fq = l["fq"]
        _tpl_chiedi(isinstance(fq, dict) and set(fq) <= {"0", "1"}
                    and all(isinstance(v, list) and len(v) == n_fasce and all(_ok_num(x) and x >= 0 for x in v) for v in fq.values()),
                    "frequenze " + lid)
        nd = l.get("nd", {})   # date senza dati ("assente") o incerte ("incerto"), mai anche in k
        _tpl_chiedi(isinstance(nd, dict) and set(nd) <= set(man["date"]) and not set(nd) & set(k)
                    and all(v in ("assente", "incerto") for v in nd.values()), "nd " + lid)
        # fq e' {} anche con i percorsi se il giorno delle frequenze e' in nd: allora g non si confronta
        senza_fq = not fq and man["frequenze"]["giorno"] in nd
        _tpl_chiedi(isinstance(l["g"], list) and (senza_fq or len(l["g"]) == len(fq)) and all(_tpl_flat(f) for f in l["g"]), "geometria " + lid)
        riga = {"id": lid, "t": l["t"], "s": list(l["s"]), "n": l["n"], "a": l["a"], "fo": l["fo"], "c": l["c"],
                "k": {x: k[x] for x in man["date"] if x in k}, "fq": {x: list(fq[x]) for x in sorted(fq)},
                "g": [list(f) for f in l["g"]]}
        if nd:
            riga["nd"] = {x: nd[x] for x in man["date"] if x in nd}
        ni = l.get("ni", {})   # notti incerte: giorno -> [minuto di fine, motivo]
        _tpl_chiedi(isinstance(ni, dict) and set(ni) <= set(man["date"]) and all(
            isinstance(v, list) and len(v) == 2 and _ok_int(v[0]) and 0 < v[0] <= 2880 and v[1] in TPL_MOTIVI_NOTTE for v in ni.values()), "ni " + lid)
        if ni:
            riga["ni"] = {x: list(ni[x]) for x in man["date"] if x in ni}
        if "sg" in l:   # la sigla da mostrare quando non e' l'id (Metromare, Roma-Viterbo)
            _tpl_chiedi(_ok_str(l["sg"]) and l["sg"].strip() and len(l["sg"]) <= 40, "sigla " + lid)
            riga["sg"] = l["sg"]
        if "dal" in l:   # nessuna corsa nelle 8 date: la prima e' in questa data
            _tpl_chiedi(_tpl_data(l["dal"]) and not k and l["dal"] >= man["date"][0], "dal " + lid)
            riga["dal"] = l["dal"]
        linee.append(riga)
    _tpl_chiedi(linee, "nessuna linea")
    return {"v": TPL_VERSIONE, "rif": d["rif"], **({"gen": man["gen"]} if "gen" in man else {}), "date": list(man["date"]), "l": linee}


def _tpl_fermate_pulito(d, man, n_linee):
    # fermate.json: [id, nome, lat e lon in 1e-5 gradi, indici delle linee, maschera dei tipi,
    # passaggi all'ora per fascia]. Elementi in piu' in coda a una riga non si copiano.
    _tpl_chiedi(isinstance(d, dict) and d.get("v") == TPL_VERSIONE and d["rif"] == man["rif"] and d.get("gen") == man.get("gen"), "testata di fermate.json")
    n_fasce = len(man["frequenze"]["fasce"])
    fermate, visti = [], set()
    for r in d["f"]:
        _tpl_chiedi(isinstance(r, list) and len(r) >= 7, "riga fermata")
        palina, nome, lat, lon, linee, maschera, passaggi = r[:7]
        _tpl_chiedi(_ok_str(palina) and _RE_ID_FERMATA.match(palina) and palina not in visti, "id fermata")
        visti.add(palina)
        _tpl_chiedi(_ok_str(nome) and nome.strip(), "nome " + palina)
        # dentro un rettangolo largo attorno a Roma (il feed ha anche capolinea fuori comune)
        _tpl_chiedi(_ok_int(lat) and _ok_int(lon) and 4100000 <= lat <= 4300000 and 1150000 <= lon <= 1350000, "posizione " + palina)
        _tpl_chiedi(isinstance(linee, list) and all(_ok_int(x) and 0 <= x < n_linee for x in linee)
                    and all(linee[i] < linee[i + 1] for i in range(len(linee) - 1)), "linee " + palina)
        _tpl_chiedi(_ok_int(maschera) and 0 <= maschera <= TPL_MASCHERA_MAX, "maschera " + palina)
        _tpl_chiedi(isinstance(passaggi, list) and len(passaggi) == n_fasce and all(_ok_num(x) and x >= 0 for x in passaggi),
                    "passaggi " + palina)
        fermate.append([palina, nome, lat, lon, list(linee), maschera, list(passaggi)])
    _tpl_chiedi(fermate, "nessuna fermata")
    return {"v": TPL_VERSIONE, "rif": d["rif"], **({"gen": man["gen"]} if "gen" in man else {}), "f": fermate}, visti


def _tpl_linea_pulita(d, riga, man, fermate):
    # linee/<id>.json: percorsi (fermate in ordine, metri, timepoint, geometria), blocchi di orario
    # ([percorso, partenza in minuti, minuti fra un timepoint e il successivo...]) e data -> blocco.
    # Le corse di ogni data devono essere quelle che linee.json conta in k.
    id_linea = riga["id"]
    _tpl_chiedi(isinstance(d, dict) and d.get("v") == TPL_VERSIONE and d["id"] == id_linea and d["rif"] == man["rif"]
                and d.get("gen") == man.get("gen"), "testata")
    percorsi = []
    for p in d["p"]:
        f, m, tp = p["f"], p["m"], p["tp"]
        _tpl_chiedi(_ok_int(p["d"]) and p["d"] in (0, 1) and _ok_str(p["h"]), "direzione")
        # un percorso puo' avere una fermata sola (un frammento della notte, o il tratto Cotral di una
        # fermata dentro Roma: tp [0], m [0])
        _tpl_chiedi(isinstance(f, list) and len(f) >= 1
                    and all(_ok_str(x) and x in fermate for x in f), "fermate del percorso")
        _tpl_chiedi(isinstance(m, list) and len(m) == len(f) and all(_ok_int(x) and x >= 0 for x in m)
                    and m[0] == 0 and all(m[i] <= m[i + 1] for i in range(len(m) - 1)), "metri del percorso")
        _tpl_chiedi(isinstance(tp, list) and len(tp) >= min(2, len(f)) and all(_ok_int(x) for x in tp) and tp[0] == 0
                    and tp[-1] == len(f) - 1 and all(tp[i] < tp[i + 1] for i in range(len(tp) - 1)), "timepoint")
        _tpl_chiedi(_tpl_flat(p["g"]), "geometria del percorso")
        uscita = {"d": p["d"], "h": p["h"], "f": list(f), "m": list(m), "tp": list(tp), "g": list(p["g"])}
        if "ap" in p:   # tratto aperto: [arriva da prima, prosegue dopo], solo con almeno un 1
            ap = p["ap"]
            _tpl_chiedi(isinstance(ap, list) and len(ap) == 2 and all(_ok_int(x) and x in (0, 1) for x in ap) and 1 in ap, "ap")
            uscita["ap"] = list(ap)
        percorsi.append(uscita)
    # una linea senza corse nel feed puo' non avere percorsi (fq vuoto in linee.json)
    _tpl_chiedi(percorsi or not riga["fq"], "nessun percorso")
    nd = riga.get("nd", {})
    _tpl_chiedi({str(p["d"]) for p in percorsi} == set(riga["fq"]) or (not riga["fq"] and man["frequenze"]["giorno"] in nd),
                "direzioni dei percorsi diverse da fq")
    _tpl_chiedi(d.get("nd", {}) == nd, "nd diverso da linee.json")
    _tpl_chiedi(d.get("ni", {}) == riga.get("ni", {}), "ni diverso da linee.json")
    blocchi = []
    _tpl_chiedi(isinstance(d["b"], list), "blocchi")
    for righe in d["b"]:
        _tpl_chiedi(isinstance(righe, list) and righe, "blocco")
        prima = -1
        for c in righe:
            _tpl_chiedi(isinstance(c, list) and len(c) >= 2 and all(_ok_int(x) and x >= 0 for x in c), "corsa")
            _tpl_chiedi(c[0] < len(percorsi) and len(c) == 1 + len(percorsi[c[0]]["tp"]) and c[1] < 48 * 60, "corsa")
            _tpl_chiedi(c[1] >= prima, "corse fuori ordine")
            prima = c[1]
        blocchi.append([list(c) for c in righe])
    bd = d["bd"]
    _tpl_chiedi(isinstance(bd, dict) and set(bd) == set(riga["k"]), "date dei blocchi diverse da k")
    _tpl_chiedi(all(_ok_int(i) and 0 <= i < len(blocchi) and len(blocchi[i]) == riga["k"][x] for x, i in bd.items()),
                "blocco di una data")
    _tpl_chiedi(set(bd.values()) == set(range(len(blocchi))), "blocchi senza data")
    return {"v": TPL_VERSIONE, "id": id_linea, "rif": d["rif"], **({"gen": man["gen"]} if "gen" in man else {}), "p": percorsi, "b": blocchi,
            "bd": {x: bd[x] for x in man["date"] if x in bd}, **({"nd": dict(nd)} if nd else {}),
            **({"ni": dict(riga["ni"])} if riga.get("ni") else {})}


def prepara_rete_sito(cartella=None):
    # Linee e fermate raggruppate per il sito (tpl/rete.json), dai file di data/tpl/. Ritorna il dict da
    # scrivere; ValueError col motivo se un file non e' come FORMATO.md lo descrive.
    cartella = cartella or TPL_SRC
    man = json.loads((cartella / "manifest.json").read_text(encoding="utf-8"))
    dl = json.loads((cartella / "linee.json").read_text(encoding="utf-8"))
    df = json.loads((cartella / "fermate.json").read_text(encoding="utf-8"))
    _tpl_chiedi(man.get("v") == 2 and dl.get("v") == 2 and df.get("v") == 2, "versione dei dati (attesa 2)")
    _tpl_chiedi(dl.get("gen") == man.get("gen") and df.get("gen") == man.get("gen"), "linee e fermate di un'altra generazione")
    _tpl_chiedi(_tpl_data(man.get("rif")) and _ok_str(man.get("generato")) and _RE_GENERATO.match(man["generato"]), "rif o generato")
    feed = {}
    for k, f in man["feed"].items():
        _tpl_chiedi(_RE_FEED.match(k) and _tpl_testo(f.get("nome"), 60) and _tpl_testo(f.get("fonte"), 400)
                    and _tpl_testo(f.get("licenza"), 60) and _ok_str(f.get("pagina")) and _RE_HTTPS_TPL.match(f["pagina"])
                    and _tpl_data(f.get("data")), "feed " + k)
        feed[k] = {"nome": f["nome"], "fonte": f["fonte"], "licenza": f["licenza"], "pagina": f["pagina"], "data": f["data"]}
    # Le linee: tutte quelle con corse nella finestra o dopo (k o dal). Le altre non passano: fuori.
    linee, nuovo = [], {}
    for i, l in enumerate(dl["l"]):
        _tpl_chiedi(isinstance(l, dict) and _ok_str(l.get("id")) and _RE_ID_LINEA.match(l["id"]), "id di linea")
        _tpl_chiedi(l.get("t") in ("metro", "tram", "bus", "cotral", "treno") and l.get("fo") in feed, "tipo o feed di " + l["id"])
        if not l.get("k") and not l.get("dal"):
            continue
        _tpl_chiedi(_tpl_testo(l.get("n"), 160) and isinstance(l.get("a"), str) and _RE_COLORE.match(l.get("c", "")), "linea " + l["id"])
        g = l.get("g") or []
        _tpl_chiedi(isinstance(g, list) and all(_ok_flat(x) for x in g), "tracciato di " + l["id"])
        nuovo[i] = len(linee)
        y = {"id": l["id"], "k": _tpl_categoria(l), "sg": l.get("sg") or "", "n": l["n"], "a": l["a"], "fo": l["fo"],
             "c": l.get("c", "").upper(), "g": g}
        if l.get("dal"):
            y["dal"] = l["dal"]
        linee.append(y)
    # Le ferrovie di OpenStreetMap (senza orari): una linea con la gemella con orari (stesso id) le presta
    # colore, stato e pagina ufficiale; le altre entrano come linee (tipo treno), con le loro stazioni.
    fe_path = cartella / "ferrovie.json"
    ferrovie, stazioni = None, []
    if fe_path.exists():
        fe = json.loads(fe_path.read_text(encoding="utf-8"))
        _tpl_chiedi(fe.get("v") == 1 and _tpl_testo(fe.get("fonte"), 300) and _tpl_data(fe.get("estratto")), "ferrovie.json")
        ferrovie = {"fonte": fe["fonte"], "estratto": fe["estratto"]}
        per_id = {l["id"]: l for l in linee}
        fer_indice = {}
        for fl in fe["linee"]:
            _tpl_chiedi(_RE_ID_LINEA.match(str(fl.get("id"))) and fl.get("stato") in FERROVIE_STATI
                        and _RE_COLORE.match(fl.get("colore") or "") and _tpl_testo(fl.get("nome"), 160), "ferrovia " + str(fl.get("id")))
            url = fl.get("orario") if _ok_str(fl.get("orario")) and _RE_HTTPS_TPL.match(fl["orario"]) else ""
            gemella = per_id.get(fl["id"])
            if gemella:
                if not gemella["c"]:
                    gemella["c"] = (fl.get("colore") or "").upper()
                if url:
                    gemella["url"] = url
                fer_indice[fl["id"]] = None
                continue
            g = fl.get("g") or []
            _tpl_chiedi(isinstance(g, list) and all(_ok_flat(x) for x in g), "tracciato di " + fl["id"])
            y = {"id": fl["id"], "k": "treno", "sg": str(fl.get("sigla") or ""), "n": fl["nome"].replace(" - ", " / "),
                 "a": str(fl.get("gestore") or ""), "fo": "", "c": (fl.get("colore") or "").upper(), "g": g}
            if fl["stato"] != "attiva":
                y["st"] = fl["stato"]
                if _tpl_testo(fl.get("nota"), 300):
                    y["nota"] = fl["nota"]
            if url:
                y["url"] = url
            fer_indice[fl["id"]] = len(linee)
            linee.append(y)
        for st in fe["stazioni"]:
            ls = [fer_indice[x] for x in st.get("linee", []) if fer_indice.get(x) is not None]
            if not ls:
                continue   # servita solo da linee con orari: ci sono gia' le fermate del feed
            _tpl_chiedi(_tpl_testo(st.get("nome"), 120) and _ok_num(st.get("lat")) and _ok_num(st.get("lon"))
                        and st.get("stato") in FERROVIE_STATI, "stazione " + str(st.get("id")))
            stazioni.append(st)
            st["_ls"] = sorted(set(ls))
    # Le fermate del feed, raggruppate per nome e vicinanza.
    righe = df["f"]
    punti = [(r[2] / 1e5, r[3] / 1e5) for r in righe]
    for r in righe:
        _tpl_chiedi(isinstance(r, list) and len(r) >= 5 and _RE_ID_FERMATA.match(str(r[0])) and _tpl_testo(r[1], 120)
                    and _ok_int(r[2]) and _ok_int(r[3]), "fermata " + str(r[0]))
    dest = _tpl_destinazioni(cartella, dl["l"], man.get("gen"))
    gruppi = _tpl_gruppi(punti, [_tpl_norm_nome(r[1]) for r in righe], TPL_STESSA_FERMATA_M)
    fermate = []
    for gr in gruppi:
        passa = {}
        for i in gr:
            r = righe[i]
            for lv in r[4]:
                if lv not in nuovo:
                    continue
                lista = passa.setdefault(nuovo[lv], [])
                for h in dest.get((r[0], lv), []):
                    if h not in lista:
                        lista.append(h)
        if not passa:
            continue
        nomi = {}
        for i in gr:
            nomi[righe[i][1]] = nomi.get(righe[i][1], 0) + 1
        nome = sorted(nomi.items(), key=lambda kv: (-kv[1], kv[0]))[0][0]
        lat = round(sum(punti[i][0] for i in gr) / len(gr) * 1e5)
        lon = round(sum(punti[i][1] for i in gr) / len(gr) * 1e5)
        ls = [[li, " · ".join(passa[li][:TPL_DESTINAZIONI_MAX])] for li in sorted(passa)]
        fermate.append([nome, lat, lon, [str(righe[i][0]) for i in gr], ls])
    for st in stazioni:
        ls = []
        for li in st["_ls"]:
            capi = linee[li]["n"].split(" / ")
            ls.append([li, " · ".join(capi[:TPL_DESTINAZIONI_MAX])])
        riga = [st["nome"], round(st["lat"] * 1e5), round(st["lon"] * 1e5), [str(st["id"])], ls, 1]
        if st["stato"] != "attiva":
            riga.append(st["stato"])
        fermate.append(riga)
    return {"v": TPL_VERSIONE_RETE, "rif": man["rif"], "gen": man["gen"], "generato": man["generato"],
            "feed": feed, "ferrovie": ferrovie, "l": linee, "f": fermate}


def tpl_orari_sito(cartella=None, rete=None):
    # Gli orari per il sito: (manifest pulito, {id: file di linea pulito}), oppure (None, motivo) quando non
    # possono uscire senza mischiare generazioni: un file di linea manca, o ha un gen (o un rif) diverso dal
    # manifest, o il manifest non e' della generazione di rete.json. Un file della generazione giusta ma
    # fatto male e' un errore (ValueError col motivo): il build si ferma, come per gli altri dati.
    cartella = cartella or TPL_SRC
    man_grezzo = json.loads((cartella / "manifest.json").read_text(encoding="utf-8"))
    gen, rif = man_grezzo.get("gen"), man_grezzo.get("rif")
    if not (isinstance(gen, str) and re.match(r"^\d{14}$", gen)):
        return None, "manifest.json senza gen"
    if rete is not None and (rete.get("gen") != gen or rete.get("rif") != rif):
        return None, "rete.json (gen " + str(rete.get("gen")) + ") e manifest.json (gen " + gen + ") di generazioni diverse"
    dl = json.loads((cartella / "linee.json").read_text(encoding="utf-8"))
    grezzi = {}
    for l in dl.get("l", []):
        f = cartella / "linee" / (str(l.get("id")) + ".json")
        if not f.exists():
            return None, "manca il file della linea " + str(l.get("id"))
        d = json.loads(f.read_text(encoding="utf-8"))
        if not isinstance(d, dict) or d.get("gen") != gen or d.get("rif") != rif:
            return None, ("il file della linea " + str(l.get("id")) + " e' della generazione " + str(d.get("gen") if isinstance(d, dict) else None)
                          + ", il manifest della " + gen)
        grezzi[l["id"]] = d
    man = _tpl_manifest_pulito(man_grezzo)
    linee = _tpl_linee_pulito(dl, man)
    _, paline = _tpl_fermate_pulito(json.loads((cartella / "fermate.json").read_text(encoding="utf-8")), man, len(linee["l"]))
    file_linee = {}
    for l in linee["l"]:
        try:
            file_linee[l["id"]] = _tpl_linea_pulita(grezzi[l["id"]], l, man, paline)
        except (KeyError, TypeError, ValueError) as exc:
            raise ValueError("linea " + l["id"] + ": " + str(exc))
    return man, file_linee


def copia_tpl():
    # dist/tpl/ da zero: rete.json (prepara_rete_sito), poi manifest.json e linee/<id>.json se sono tutti
    # della generazione di rete.json (altrimenti niente orari e un avviso); l'indice lo aggiunge
    # copia_indice_trasporti. Senza data/tpl/ la lente non si offre. Ritorna (hash di tutti i file usciti,
    # orari si'/no), (None, False) senza dati.
    if TPL_OUT.is_dir():
        shutil.rmtree(TPL_OUT)
    if not (TPL_SRC / "manifest.json").exists():
        print("ATTENZIONE: manca " + str(TPL_SRC / "manifest.json") + " (python3 prepara_gtfs.py): la mappa esce senza la lente Trasporti.")
        return None, False
    try:
        rete = prepara_rete_sito()
        man, file_linee = tpl_orari_sito(rete=rete)
    except (KeyError, TypeError, ValueError, IndexError, json.JSONDecodeError) as exc:
        raise SystemExit("Errore: data/tpl/ non valido per la lente Trasporti (" + str(exc) + ").")
    TPL_OUT.mkdir(parents=True, exist_ok=True)
    TPL_RETE_OUT.write_text(json.dumps(rete, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    if TPL_RETE_OUT.stat().st_size > 4_000_000:
        raise SystemExit("Errore: " + str(TPL_RETE_OUT) + " pesa piu' di 4 MB.")
    scritti = [TPL_RETE_OUT]
    if man is not None:
        TPL_LINEE_OUT.mkdir()
        TPL_MANIFEST_OUT.write_text(json.dumps(man, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
        scritti.append(TPL_MANIFEST_OUT)
        for id_linea, dati in file_linee.items():
            f = TPL_LINEE_OUT / (id_linea + ".json")
            f.write_text(json.dumps(dati, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
            if f.stat().st_size > 2_000_000:
                raise SystemExit("Errore: " + str(f) + " pesa piu' di 2 MB.")
            scritti.append(f)
    else:
        print("ATTENZIONE: orari dei trasporti fuori dal sito (" + file_linee + "): la lente esce con rete e fermate,"
              " senza orari. Rifai i dati con prepara_gtfs.py (o aggiorna_trasporti.py --aggiorna-copia) e ricostruisci.")
    for f in scritti:
        if check_zero_footprint(f, strade=True) != 0:
            shutil.rmtree(TPL_OUT)
            raise SystemExit("Errore: il gate ha trovato footprint in " + str(f) + ". Build FALLITA.")
    peso = sum(f.stat().st_size for f in scritti)
    print("Trasporti: " + str(len(rete["l"])) + " linee, " + str(len(rete["f"])) + " fermate raggruppate, gen " + rete["gen"]
          + (", orari di " + str(len(file_linee)) + " linee (date " + man["date"][0] + " - " + man["date"][-1] + ")" if man else ", senza orari")
          + ", " + str(len(scritti)) + " file (" + str(round(peso / 1e6, 1)) + " MB), gate OK.")
    return hash_corto(scritti), man is not None


def _intero(x):
    # Un intero vero: niente bool, niente float anche se tondo (nel JSON "120.0" non e' un conteggio).
    return isinstance(x, int) and not isinstance(x, bool)


def copertura_valida(d):
    # Formato v2 (prepara_copertura_15_minuti.py), controllato campo per campo; restituisce
    # solo i campi pubblicabili, nient'altro arriva in dist/. ValueError con il motivo.
    def numero(x):
        return isinstance(x, (int, float)) and not isinstance(x, bool)

    if not isinstance(d, dict):
        raise ValueError("non e' un oggetto")
    for campo in ("versione", "esagono", "categorie", "conta", "unita", "vel", "soglia_m", "oltre_m",
                  "abitanti_min", "estratto_osm", "licenza", "attribuzione", "riepilogo", "celle"):
        if campo not in d:
            raise ValueError("manca " + campo)
    if d["versione"] != 2 or not _intero(d["versione"]):
        raise ValueError("versione " + str(d["versione"]) + " al posto di 2")
    e = d["esagono"]
    if not isinstance(e, dict) or not all(k in e and numero(e[k]) for k in ("lato", "lat0", "lon0", "kx", "ky")):
        raise ValueError("esagono")
    esagono = {k: float(e[k]) for k in ("lato", "lat0", "lon0", "kx", "ky")}
    categorie = d["categorie"]
    if not isinstance(categorie, list) or not categorie or not all(isinstance(c, str) and c for c in categorie):
        raise ValueError("categorie")
    conta = d["conta"]
    if not isinstance(conta, list) or not conta or not all(c in categorie for c in conta):
        raise ValueError("conta fuori dalle categorie")
    if d["unita"] != "metri":
        raise ValueError("unita")
    if not _intero(d["vel"]) or d["vel"] < 1:
        raise ValueError("vel")
    if d["soglia_m"] != 1200 or not _intero(d["soglia_m"]):
        raise ValueError("soglia_m " + str(d["soglia_m"]) + " al posto di 1200")
    oltre = d["oltre_m"]
    if not _intero(oltre) or oltre <= d["soglia_m"]:
        raise ValueError("oltre_m")
    if not _intero(d["abitanti_min"]) or d["abitanti_min"] < 1:
        raise ValueError("abitanti_min")
    if not isinstance(d["estratto_osm"], str) or not re.match(r"^\d{4}-\d{2}-\d{2}$", d["estratto_osm"]):
        raise ValueError("estratto_osm")
    if d["licenza"] != "ODbL-1.0":
        raise ValueError("licenza " + str(d["licenza"]) + " al posto di ODbL-1.0")
    if not isinstance(d["attribuzione"], str) or "OpenStreetMap" not in d["attribuzione"]:
        raise ValueError("attribuzione senza OpenStreetMap")
    r = d["riepilogo"]
    if (not isinstance(r, dict)
            or not all(k in r and numero(r[k]) for k in ("abitanti", "toccati", "quota", "toccati_lento",
                                                         "quota_lento", "media_unica"))
            or not isinstance(r.get("per_categoria"), dict)
            or set(r["per_categoria"]) != set(categorie)
            or not all(numero(v) for v in r["per_categoria"].values())):
        raise ValueError("riepilogo")
    riepilogo = {k: r[k] for k in ("abitanti", "toccati", "quota", "toccati_lento", "quota_lento", "media_unica")}
    riepilogo["per_categoria"] = {c: r["per_categoria"][c] for c in categorie}
    celle = d["celle"]
    passo = 5 + len(categorie)
    if not isinstance(celle, list) or not celle or len(celle) % passo:
        raise ValueError("celle non coerenti con le categorie")
    if not all(_intero(x) for x in celle):
        raise ValueError("celle non intere")
    for i in range(0, len(celle), passo):
        if celle[i + 2] < 1:
            raise ValueError("abitanti a 0 nella cella " + str(i // passo))
        if any(m < 1 or m > oltre for m in celle[i + 5:i + passo]):
            raise ValueError("metri fuori da 1.." + str(oltre) + " nella cella " + str(i // passo))
    return {"versione": 2, "esagono": esagono, "categorie": list(categorie), "conta": list(conta),
            "unita": "metri", "vel": d["vel"], "soglia_m": d["soglia_m"], "oltre_m": oltre,
            "abitanti_min": d["abitanti_min"], "estratto_osm": d["estratto_osm"], "licenza": d["licenza"],
            "attribuzione": d["attribuzione"], "riepilogo": riepilogo, "celle": list(celle)}


def copia_copertura(produzione=False):
    # Esagoni abitati coi metri a piedi per categoria essenziale, riscritti campo per
    # campo (solo numeri, licenza e attribuzione): nient'altro arriva in dist/. Si copia
    # sempre, anche con la copertura spenta nella mappa (COPERTURA_NEL_RILASCIO): la usa la
    # pagina dei 15 minuti. Ritorna l'hash corto del file, o None se il file non c'e'
    # (in anteprima la build avanti, in produzione e' un errore).
    if COPERTURA_OUT.exists():
        shutil.rmtree(COPERTURA_OUT)
    if not COPERTURA_SRC.exists():
        if produzione:
            raise SystemExit("Errore: manca " + str(COPERTURA_SRC) + ": la build di produzione non esce "
                             "senza la copertura dei 15 minuti (python3 prepara_copertura_15_minuti.py).")
        print("ATTENZIONE: manca " + str(COPERTURA_SRC) + ": la pagina dei 15 minuti esce senza dati "
              "(python3 prepara_copertura_15_minuti.py).")
        return None
    try:
        out = copertura_valida(json.loads(COPERTURA_SRC.read_text(encoding="utf-8")))
    except (ValueError, json.JSONDecodeError) as exc:
        raise SystemExit("Errore: " + str(COPERTURA_SRC) + " non valido (" + str(exc) + ").")
    COPERTURA_OUT.mkdir(parents=True)
    f = COPERTURA_OUT / "copertura.json"
    f.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
    if check_zero_footprint(f) != 0:
        raise SystemExit("Errore: il gate ha trovato footprint in " + str(f) + ". Build FALLITA.")
    print("Copertura dei 15 minuti: " + str(len(out["celle"]) // (5 + len(out["categorie"]))) + " esagoni, gate OK"
          + ("" if COPERTURA_NEL_RILASCIO else " (nella mappa lo strato resta spento, la usa la pagina)") + ".")
    return hash_corto([f])


def anelli_municipi(municipi_geojson, romani=MUNICIPI_ANTENNE):
    # Solo il contorno esterno dei municipi che servono (II e V), come [lat, lon] a 5 decimali.
    out = {}
    for f in municipi_geojson["features"]:
        romano = (f.get("properties") or {}).get("romano")
        if romano not in romani:
            continue
        g = f["geometry"]
        poligoni = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        anello = max((pol[0] for pol in poligoni), key=len)
        out[romano] = {"anello": [[round(c[1], 5), round(c[0], 5)] for c in anello]}
    mancanti = [r for r in romani if r not in out]
    if mancanti:
        raise SystemExit("Errore: municipi mancanti per le antenne: " + ", ".join(mancanti) + ".")
    return out


def icona_e_colore(template_principale):
    # L'icona del browser e il colore della barra sono quelli della mappa dei quartieri: si prendono dal suo
    # template (un solo punto da cambiare), cosi' le due pagine non possono divergere.
    link = re.search(r'<link rel="icon"[^>]*>', template_principale)
    colore = re.search(r'<meta name="theme-color"[^>]*>', template_principale)
    if not (link and colore):
        raise SystemExit("Errore: icona o theme-color non trovati in " + TEMPLATE_PATH.name + ".")
    return link.group(0) + "\n" + colore.group(0)


def valida_antenne(d):
    # Controlli di struttura sul file dei dati: chiavi, tipi, riferimenti fra siti e pratiche.
    def errore(perche):
        raise SystemExit("Errore: antenne.json non valido (" + perche + ").")
    for k in ("generato", "raggio_m", "avvertenza", "gruppi_sensibili", "fonti", "siti", "pratiche", "controlli"):
        if k not in d:
            errore("manca " + k)
    if not isinstance(d["raggio_m"], int) or not 50 <= d["raggio_m"] <= 1000:
        errore("raggio_m")
    ids_p = {p["id"] for p in d["pratiche"]}
    ids_s = set()
    for s in d["siti"]:
        for k in ("id", "municipio", "indirizzo", "lat", "lon", "qualita", "gestori", "pratiche", "stato", "vicini", "vicino_min_m"):
            if k not in s:
                errore("sito senza " + k)
        if s["id"] in ids_s:
            errore("sito doppio " + s["id"])
        ids_s.add(s["id"])
        if s["stato"] not in ("esistente", "nuova_richiesta", "dismissione_richiesta"):
            errore("stato " + str(s["stato"]))
        if not (41 < s["lat"] < 43 and 11.5 < s["lon"] < 13.5):
            errore("coordinate fuori Roma in " + s["id"])
        if any(i not in ids_p for i in s["pratiche"]):
            errore("pratica mancante in " + s["id"])
    fonti = {f["id"] for f in d["fonti"]}
    for p in d["pratiche"]:
        if p["fonte"]["id"] not in fonti or (p.get("sito") and p["sito"] not in ids_s):
            errore("riferimento rotto in " + p["id"])
    return d


def valida_civici(d):
    try:
        vie = [[str(n), str(m), [[str(c[0]), round(float(c[1]), 5), round(float(c[2]), 5)] for c in civ]] for n, m, civ in d["vie"]]
    except (KeyError, TypeError, ValueError, IndexError) as exc:
        raise SystemExit("Errore: civici.json non valido (" + str(exc) + ").")
    if not vie:
        raise SystemExit("Errore: civici.json senza vie.")
    return {"vie": vie}


def copia_antenne(produzione, municipi_geojson, icone_servizi, urbe_logo, hash_servizi):
    # Pagina delle antenne (beta). Con l'interruttore spento o senza i dati non si ferma e non
    # scrive niente (dist/antenne/ si toglie se c'era): ritorna None e la mappa dei quartieri
    # esce senza pagina. I due file di dati passano dal gate, e la pagina porta gli hash per ?v=.
    if ANTENNE_OUT.exists():
        shutil.rmtree(ANTENNE_OUT)
    if not ANTENNE_NEL_RILASCIO:
        print("Antenne spente (ANTENNE_NEL_RILASCIO): niente pagina dist/antenne/.")
        return None
    src_a, src_c = ANTENNE_SRC / "antenne.json", ANTENNE_SRC / "civici.json"
    if not (src_a.exists() and src_c.exists()):
        print("ATTENZIONE: mancano i dati in " + str(ANTENNE_SRC) + " (python3 prepara_antenne.py): la build esce senza antenne.")
        return None
    try:
        antenne = valida_antenne(json.loads(src_a.read_text(encoding="utf-8")))
        civici = valida_civici(json.loads(src_c.read_text(encoding="utf-8")))
    except json.JSONDecodeError as exc:
        raise SystemExit("Errore: dati delle antenne non validi (" + str(exc) + ").")
    template = leggi_input_obbligatorio(ANTENNE_TEMPLATE_PATH)
    marker = (MARKER_FONTS_CSS, MARKER_LEAFLET_CSS, MARKER_LEAFLET_JS, MARKER_MUNICIPI_ANTENNE, MARKER_URBE_LOGO,
              MARKER_ICONE_SERVIZI, MARKER_VERSIONI, MARKER_ICONA)
    for m in marker + (META_NOINDEX,):
        if template.count(m) != 1:
            raise SystemExit("Errore: " + m + " atteso 1 volta, trovato " + str(template.count(m)) + " in " + ANTENNE_TEMPLATE_PATH.name + ".")
    ANTENNE_OUT.mkdir(parents=True)
    out_a, out_c = ANTENNE_OUT / "antenne.json", ANTENNE_OUT / "civici.json"
    out_a.write_text(dump_json_sicuro(antenne), encoding="utf-8")
    out_c.write_text(dump_json_sicuro(civici), encoding="utf-8")
    for f in (out_a, out_c):
        if check_zero_footprint(f, strade=True, servizi=True) != 0:
            raise SystemExit("Errore: il gate ha trovato footprint in " + str(f) + ". Build FALLITA.")
    versioni = {"antenne": hash_corto([out_a]), "civici": hash_corto([out_c]), "servizi": hash_servizi}
    categorie = sorted({c for cats in antenne["gruppi_sensibili"].values() for c in cats})
    mancanti = [c for c in categorie if c not in icone_servizi]
    if mancanti:
        raise SystemExit("Errore: categorie sensibili senza icona: " + ", ".join(mancanti) + ".")
    html = senza_noindex(template) if produzione else template
    html = html.replace(MARKER_ICONA, icona_e_colore(leggi_input_obbligatorio(TEMPLATE_PATH)))
    html = html.replace(MARKER_FONTS_CSS, costruisci_fonts_css())
    html = html.replace(MARKER_LEAFLET_CSS, leggi_input_obbligatorio(LEAFLET_CSS_PATH))
    html = html.replace(MARKER_LEAFLET_JS, escava_chiusura_script(leggi_input_obbligatorio(LEAFLET_JS_PATH)))
    html = html.replace(MARKER_MUNICIPI_ANTENNE, dump_json_sicuro(anelli_municipi(municipi_geojson)))
    html = html.replace(MARKER_ICONE_SERVIZI, dump_json_sicuro({c: icone_servizi[c] for c in categorie}))
    html = html.replace(MARKER_VERSIONI, dump_json_sicuro(versioni))
    html = html.replace(MARKER_URBE_LOGO, urbe_logo)
    page = ANTENNE_OUT / "index.html"
    page.write_text(html, encoding="utf-8")
    if check_zero_footprint(page) != 0:
        raise SystemExit("Errore: il gate ha trovato footprint in " + str(page) + ". Build FALLITA.")
    print("Antenne (beta): " + str(len(antenne["siti"])) + " siti, " + str(len(antenne["pratiche"]))
          + " pratiche, " + str(len(civici["vie"])) + " vie, gate OK su 3 file.")
    return versioni


# Layer di Liberty che la 3D non usa: rilievo Natural Earth (un'altra sorgente), nomi di
# localita' e di quartiere di OpenStreetMap (i nomi delle aree sono i nostri, del Comune),
# confini (quelli che contano sono del Comune), scudi stradali americani, la pianta piatta
# degli edifici (in 3D solo il rilievo).
BASE3D_VIA = re.compile(r"^(natural_earth|label_.*|boundary_.*|highway-shield.*|road_shield_us|building)$")
BASE3D_FONT = {"Noto Sans Regular": "Montserrat Medium", "Noto Sans Italic": "Montserrat Medium",
               "Noto Sans Bold": "Montserrat Bold"}


def stile_base_3d(fondo="#EDE8E1"):
    # Liberty adattato per la 3D: nomi in italiano (name:it, poi name) e in Montserrat, i nomi
    # delle vie minori da zoom 14 (non 15), fontane e laghetti solo da vicino, niente fermate
    # dei bus fra i POI (stazioni e metro restano), edifici in rilievo con l'altezza di
    # OpenStreetMap ("edifici-3d", da zoom 13), fondo crema della 3D. glyphs lo scrive il
    # modulo (dipende dall'indirizzo della pagina); sprite e tile restano su OpenFreeMap.
    st = json.loads(leggi_input_obbligatorio(BASE3D_STILE))
    st["sources"].pop("ne2_shaded", None)
    om = st["sources"]["openmaptiles"]

    def chiedi(cond, cosa):
        if not cond:
            raise SystemExit("Errore: stile della base 3D, " + cosa + ".")
    chiedi(om.get("url") == OPENFREEMAP_HOST + "/planet", "sorgente openmaptiles")
    om.pop("attribution", None)
    nome = ["coalesce", ["get", "name:it"], ["get", "name"]]
    layers = []
    for l in st["layers"]:
        if BASE3D_VIA.match(l["id"]):
            continue
        lay, pa = l.setdefault("layout", {}), l.setdefault("paint", {})
        if "text-font" in lay:
            lay["text-font"] = [BASE3D_FONT.get(f, "Montserrat Medium") for f in lay["text-font"]]
        if "text-field" in lay:
            lay["text-field"] = nome
        if l["id"] == "highway-name-minor":
            l["minzoom"] = 14
        if l["id"] == "water_name_point_label":
            l["minzoom"] = 16
        if l["id"] == "poi_transit":
            l["filter"] = ["all", l["filter"], ["!=", ["get", "class"], "bus"]]
        if l["id"] == "background":
            pa["background-color"] = fondo
        if l["id"] == "building-3d":
            l["id"], l["minzoom"] = "edifici-3d", 13
            l.pop("maxzoom", None)
            # opachi: con l'opacita' sotto 1 MapLibre disegna le estrusioni in due passate
            # (profondita' e colore); #E7E0D8 pieno e' il tono di #E6DFD7 al 90% sul fondo #EDE8E1
            pa.update({"fill-extrusion-color": "#E7E0D8", "fill-extrusion-opacity": 1,
                       "fill-extrusion-height": ["coalesce", ["get", "render_height"], 8],
                       "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0]})
        layers.append(l)
    # La vista 3D mette i suoi strati (tessere alzate comprese) prima del primo nome o degli
    # edifici: tutto quello che li segue si disegna sopra le estrusioni. In Liberty i ponti
    # (bridge_*) vengono dopo la prima freccia dei sensi unici e finivano sui tetti come
    # tratti gialli: suolo, strade e ponti tutti prima, nomi ed edifici dopo, ordine interno uguale.
    sopra = lambda l: l["type"] == "symbol" or l["id"] == "edifici-3d"
    layers = [l for l in layers if not sopra(l)] + [l for l in layers if sopra(l)]
    ids = [l["id"] for l in layers]
    chiedi("edifici-3d" in ids and "highway-name-minor" in ids and "poi_transit" in ids, "layer attesi")
    chiedi(not [l for l in layers if l.get("source") not in (None, "openmaptiles")], "sorgenti")
    fonts = set(f for l in layers for f in l["layout"].get("text-font", []))
    chiedi(fonts <= set(p.name for p in BASE3D_GLIFI.iterdir() if p.is_dir()), "glifi mancanti per " + ", ".join(sorted(fonts)))
    st["layers"] = layers
    st.pop("glyphs", None)
    st.pop("name", None)
    st.pop("metadata", None)
    return st


def copia_vista_3d():
    # MapLibre GL 4.7.1 (BSD-3, licenza accanto) e il modulo della vista 3D. Il gate passa
    # su ogni file. Nel MapLibre minificato quattro accessi "p.d" (polylabel) possono
    # somigliare a un termine dell'elenco: si riscrivono p["d"], identico per JavaScript; il conteggio
    # esatto fa fallire il build se una nuova versione cambia il codice.
    if VISTA3D_OUT.exists():
        shutil.rmtree(VISTA3D_OUT)
    VISTA3D_OUT.mkdir(parents=True)
    js = leggi_input_obbligatorio(MAPLIBRE_DIR / "maplibre-gl.js")
    js, n = re.subn(r"\bp\.d\b", 'p["d"]', js)
    if n != 4:
        raise SystemExit("Errore: attesi 4 accessi p.d in maplibre-gl.js, trovati " + str(n) + ".")
    js = re.sub(r"\n//# sourceMappingURL=\S+\s*$", "\n", js)   # la .map non si pubblica
    (VISTA3D_OUT / "maplibre-gl.js").write_text(js, encoding="utf-8")
    for src, nome in ((MAPLIBRE_DIR / "maplibre-gl.css", "maplibre-gl.css"),
                      (MAPLIBRE_DIR / "LICENSE.txt", "LICENSE-maplibre-gl.txt"),
                      (BASE3D_STILE.parent / "LICENSE.md", "LICENSE-base-3d.md"),
                      (VISTA3D_SRC / "vista-3d.css", "vista-3d.css")):
        (VISTA3D_OUT / nome).write_text(leggi_input_obbligatorio(src), encoding="utf-8")
    # i glifi (binari, fuori dal gate: solo forme di lettere) e il loro hash nell'indirizzo
    glifi = sorted(p for p in BASE3D_GLIFI.rglob("*.pbf"))
    if not glifi:
        raise SystemExit("Errore: mancano i glifi della base 3D in " + str(BASE3D_GLIFI) + ".")
    for p in glifi:
        dest = VISTA3D_OUT / "glifi" / p.relative_to(BASE3D_GLIFI)
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(p, dest)
    v_glifi = hash_corto(glifi)
    # lo stile della base dentro il modulo: niente richiesta in piu' all'apertura della 3D
    modulo = leggi_input_obbligatorio(VISTA3D_SRC / "vista-3d.js")
    if modulo.count(MARKER_BASE_3D) != 1:
        raise SystemExit("Errore: in vista-3d.js serve esattamente un " + MARKER_BASE_3D + ".")
    base = {"stile": stile_base_3d(), "glifi": "3d/glifi/{fontstack}/{range}.pbf?v=" + v_glifi}
    modulo = modulo.replace(MARKER_BASE_3D, json.dumps(base, ensure_ascii=False, separators=(",", ":")))
    (VISTA3D_OUT / "vista-3d.js").write_text(modulo, encoding="utf-8")
    file_3d = sorted(f for f in VISTA3D_OUT.iterdir() if f.is_file())
    for f in file_3d:
        uscita = io.StringIO()
        with contextlib.redirect_stdout(uscita):
            esito = check_zero_footprint(f)
        if esito != 0:
            print(uscita.getvalue())
            raise SystemExit("Errore: il gate ha trovato footprint in " + str(f) + ". Build FALLITA.")
    print("Vista 3D: " + str(len(file_3d)) + " file e " + str(len(glifi)) + " glifi in dist/3d/, gate OK.")
    # Due versioni: MapLibre (800 KB, cambia di rado) e il modulo. Un ritocco al modulo non
    # fa riscaricare MapLibre a chi l'ha gia' in cache (aggancio.js, carica).
    return {"3d": hash_corto([VISTA3D_OUT / "vista-3d.js", VISTA3D_OUT / "vista-3d.css"]),
            "maplibre": hash_corto([VISTA3D_OUT / "maplibre-gl.js", VISTA3D_OUT / "maplibre-gl.css"])}


def _riga_classifica(r, sezione):
    # Una riga della classifica, validata campo per campo: nome, municipio, persone toccate,
    # cosa manca e la nota degli audit. Tocco: l'area sulla mappa (/#<codice>, come "Condividi").
    if (not isinstance(r, dict) or not isinstance(r.get("codice"), str) or not _RE_CODICE_AREA.match(r["codice"])
            or not isinstance(r.get("nome"), str) or not r["nome"].strip()
            or not isinstance(r.get("municipio"), str) or not _RE_MUNICIPIO.match(r["municipio"])
            or not _intero(r.get("persone")) or r["persone"] < 1
            or not isinstance(r.get("mancano"), list) or not r["mancano"]
            or not all(k in CLASSIFICA_NOMI for k in r["mancano"])
            or not isinstance(r.get("nota", ""), str)):
        raise ValueError("riga non valida: " + str(r)[:100])
    # Spazi non separabili attorno al punto: un nome lungo va a capo dentro il nome, mai "· / XIII".
    persone = "{:,}".format(r["persone"]).replace(",", ".")
    nota = r.get("nota", "").strip()
    return ('<li><a class="cl-riga" href="/#' + r["codice"] + '" data-sezione="' + sezione + '">'
            '<span class="cl-nome">' + html_escape(r["nome"]) + " ·\u00a0" + r["municipio"] + "</span>"
            '<span class="cl-n">' + persone + "</span>"
            '<span class="cl-manca">' + html_escape(", ".join(CLASSIFICA_NOMI[k] for k in r["mancano"])) + "</span>"
            + ('<span class="cl-nota">' + html_escape(nota) + "</span>" if nota else "")
            + '<svg class="cl-freccia" viewBox="0 0 24 24" aria-hidden="true" focusable="false">'
            '<path d="M9 5l7 7-7 7"/></svg></a></li>')


def righe_classifica():
    # Le tre liste della pagina, gia' in HTML: {sezione: "<li>..."}. SystemExit col motivo.
    try:
        d = json.loads(leggi_input_obbligatorio(CLASSIFICA_SRC))
        if not isinstance(d, dict) or d.get("soglia_m") != 1200:
            raise ValueError("soglia_m")
        out = {}
        for sezione in MARKER_CLASSIFICA:
            righe = d.get(sezione)
            if not isinstance(righe, list) or not righe:
                raise ValueError("sezione " + sezione + " vuota o assente")
            out[sezione] = "".join(_riga_classifica(r, sezione) for r in righe)
        return out
    except (ValueError, json.JSONDecodeError) as exc:
        raise SystemExit("Errore: " + str(CLASSIFICA_SRC) + " non valido (" + str(exc) + ").")


def costruisci_pagina_15_minuti(produzione=False, versione_copertura=None):
    # La pagina "La Roma dei 15 minuti" (dist/15-minuti/index.html): stessi font, Leaflet e
    # statistiche della mappa, la classifica scritta nell'HTML e la versione del file della
    # copertura (None = file assente: la pagina dice che i dati non si sono caricati). Passa dal
    # gate come la mappa; se il gate trova qualcosa la pagina si toglie e la build fallisce.
    template = leggi_input_obbligatorio(QUINDICI_TEMPLATE_PATH)
    marker = [MARKER_FONTS_CSS, MARKER_LEAFLET_CSS, MARKER_LEAFLET_JS, MARKER_TRACCIA_JS, MARKER_VERSIONI,
              MARKER_STATISTICHE_TAG] + list(MARKER_CLASSIFICA.values())
    for m in marker:
        n = template.count(m)
        if n != 1:
            raise SystemExit("Errore: marker " + m + " atteso esattamente 1 volta, trovato " + str(n)
                             + " nel template della pagina dei 15 minuti.")
    righe = righe_classifica()
    output = senza_noindex(template) if produzione else template
    output = applica_statistiche(output)
    output = output.replace(MARKER_FONTS_CSS, costruisci_fonts_css())
    output = output.replace(MARKER_LEAFLET_CSS, leggi_input_obbligatorio(LEAFLET_CSS_PATH))
    output = output.replace(MARKER_LEAFLET_JS, escava_chiusura_script(leggi_input_obbligatorio(LEAFLET_JS_PATH)))
    output = output.replace(MARKER_TRACCIA_JS, escava_chiusura_script(leggi_input_obbligatorio(TRACCIA_JS_PATH)))
    output = output.replace(MARKER_VERSIONI, dump_json_sicuro({"copertura": versione_copertura}))
    for sezione, m in MARKER_CLASSIFICA.items():
        output = output.replace(m, righe[sezione])
    QUINDICI_OUT.parent.mkdir(parents=True, exist_ok=True)
    QUINDICI_OUT.write_text(output, encoding="utf-8")
    if check_zero_footprint(QUINDICI_OUT) != 0:
        QUINDICI_OUT.unlink()
        raise SystemExit("Errore: il gate zero-footprint ha trovato footprint nella pagina dei 15 minuti ("
                         + str(QUINDICI_OUT) + "). Pagina tolta, build FALLITA.")
    if OG_15_SRC.exists():
        shutil.copyfile(OG_15_SRC, OG_15_OUT)
    elif OG_15_OUT.exists():
        OG_15_OUT.unlink()
    print("Pagina dei 15 minuti: scritta " + str(QUINDICI_OUT) + " (" + str(len(output)) + " caratteri), gate OK"
          + ("" if versione_copertura else ", SENZA dati della copertura") + ".")


def _it(x, dec=0):
    # Numero all'italiana: punto per le migliaia, virgola per i decimali (1.115, 328,1).
    return ("{:,.%df}" % dec).format(x).replace(",", "X").replace(".", ",").replace("X", ".")


def _km(x):
    # Come la lente: al massimo un decimale, ",0" tolto (328,1; 231,2; 354,1; 1.115).
    return ("{:,.1f}".format(round(x, 1))).replace(",", "X").replace(".", ",").replace("X", ".").removesuffix(",0")


# Data dell'estratto OpenStreetMap delle piste (ciclabili.json non porta una data): un posto solo.
ESTRATTO_OSM = "inizio novembre 2026"


def numeri_pagina_ciclabili(d):
    # I numeri della pagina /ciclabili, letti dal file gia' validato: marcatore -> testo.
    km = lambda tratte: sum(t["k"] for t in tratte) / 100
    istat = dict((int(a), k) for a, k in d["istat"])
    osm_anni = dict((a["y"], a["km_osm"]) for a in d["a"] if a.get("osm"))
    for anno in (2023, 2024, 2025):
        if anno not in osm_anni:
            raise SystemExit("Errore: biciplan.json senza i km OpenStreetMap del " + str(anno) + ".")
    data = datetime.date.fromisoformat(d["data_biciplan"])
    mesi = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre",
            "ottobre", "novembre", "dicembre"]
    promosse = [t for t in d["t"] if t["p"]]
    return {
        "KM_OSM_OGGI": _km(round(d["osm_km"]["pista"] / 100, 1) + round(d["osm_km"]["corsia"] / 100, 1)),
        "KM_OSM_PISTE": _km(d["osm_km"]["pista"] / 100),
        "KM_OSM_CORSIE": _km(d["osm_km"]["corsia"] / 100),
        "KM_BP_ESISTENTI": _km(km([t for t in d["t"] if t["s"] == 0])),
        "KM_BP_CORSO": _km(km([t for t in d["t"] if 1 <= t["s"] <= 5])),
        "KM_BP_PREVISTE": _km(km([t for t in d["t"] if t["s"] >= 6])),
        "N_PROMOSSE": _it(len(promosse)),
        "KM_PROMOSSE": _km(km(promosse)),
        "KM_ISTAT": _km(istat[2024]),
        "KM_ISTAT_2023": _km(istat[2023]),
        "KM_OSM_2023": _km(osm_anni[2023] / 100),
        "KM_OSM_2024": _km(osm_anni[2024] / 100),
        "KM_OSM_2025": _km(osm_anni[2025] / 100),
                "ESTRATTO_OSM": ESTRATTO_OSM,
        "DATA_BICIPLAN": str(data.day) + " " + mesi[data.month - 1] + " " + str(data.year),
        "KM_GRAB": _it(sum(l["km"] for l in d["grab"]["lotti"]), 1),
        "GRAB_AGGIORNATO": mesi[int(d["grab"]["aggiornato"][5:7]) - 1] + " " + d["grab"]["aggiornato"][:4],
    }


def _lotti_html(d):
    righe = []
    for l in d["grab"]["lotti"]:
        fonti = []
        for nome, url in GRAB_FONTI.get(l["n"], []):
            fonti.append('<a href="' + html_escape(url, quote=True) + '" target="_blank" rel="noopener">'
                         + html_escape(nome) + "</a>" if url else html_escape(nome))
        righe.append(
            '      <li data-lotto="' + str(l["n"]) + '"><p class="l-testa"><span>Lotto ' + str(l["n"])
            + '</span><span class="l-km">' + _it(l["km"], 1) + " km</span></p>"
            '<p class="l-tratta">' + html_escape(l["tratta"]) + "</p>"
            '<p class="l-stato">' + html_escape(l["stato"]) + "</p>"
            '<p class="l-fonti">Fonti: ' + "; ".join(fonti) + "</p></li>")
    return "\n".join(righe)


def _inaugurazioni_html(d):
    # L'elenco delle inaugurazioni usate per la stima: solo se chi cura il progetto l'ha approvato nel file
    # (letto direttamente, "approvato" non si tocca). L'elenco e le barre di stima di biciplan.json
    # vanno insieme: approvato con stima vuota, o non approvato con stima piena, ferma la build.
    approvato = False
    voci = []
    if INAUGURAZIONI_SRC.exists():
        try:
            f = json.loads(INAUGURAZIONI_SRC.read_text(encoding="utf-8"))
            approvato = f.get("approvato") is True
            if approvato:
                for v in f["voci"]:
                    anno, mese, giorno = v["data"].split("-")
                    url = v["fonte_url"]
                    if not (isinstance(url, str) and re.match(r"^https?://\S+$", url)):
                        raise ValueError("fonte_url non http(s)")
                    voci.append("      <li><strong>" + html_escape(str(v["nome"])) + "</strong>, " + giorno + "/" + mese + "/"
                                + anno + ": " + _it(float(v["km"]), 1) + ' km. <a href="' + html_escape(url, quote=True)
                                + '" target="_blank" rel="noopener">Fonte</a></li>')
        except (KeyError, TypeError, ValueError, AttributeError, json.JSONDecodeError) as exc:
            raise SystemExit("Errore: " + str(INAUGURAZIONI_SRC) + " non valido (" + repr(exc) + ").")
    if approvato != bool(d["stima"]):
        raise SystemExit("Errore: " + str(INAUGURAZIONI_SRC) + " e la stima di " + str(BICIPLAN_SRC)
                         + " non coincidono (approvato " + str(approvato).lower() + ", stima "
                         + ("piena" if d["stima"] else "vuota") + "): rigenera biciplan.json con prepara_biciplan.py.")
    if not approvato:
        return ""
    if not voci:
        raise SystemExit("Errore: " + str(INAUGURAZIONI_SRC) + " approvato ma senza voci.")
    return ('    <h3>Le inaugurazioni usate per la stima</h3>\n'
            "    <p>Le barre di stima del grafico per " + _anni_stima(d) + " sono i km ISTAT del 2024 più quelli di queste "
            "inaugurazioni verificate, ciascuna con data e fonte.</p>\n    <ul>\n" + "\n".join(voci) + "\n    </ul>")


def _anni_stima(d):
    """Gli anni delle barre di stima, dal file: "il 2025", "il 2025 e il 2026", "il 2025, il 2026 e il 2027"."""
    anni = ["il %d" % int(r[0]) for r in d["stima"]]
    return anni[0] if len(anni) == 1 else ", ".join(anni[:-1]) + " e " + anni[-1]


def costruisci_pagina_ciclabili(produzione=False, versione_biciplan=None):
    # La pagina /ciclabili (dist/ciclabili/index.html): metodo, fonti, numeri, GRAB e timeline. I numeri
    # si leggono da data/ciclabili/biciplan.json a build. Senza Biciplan (versione None) la pagina non
    # esce e una vecchia si toglie. Passa dal gate come le altre; se il gate trova qualcosa, si toglie.
    # In dist/ciclabili/ resta solo la pagina (i dati delle piste stanno in dist/piste/).
    cartella = CICLABILI_PAGINA_OUT.parent
    if cartella.is_dir():
        for resto in cartella.iterdir():
            if resto.is_file():
                resto.unlink()
    if versione_biciplan is None or not BICIPLAN_SRC.exists():
        print("ATTENZIONE: senza biciplan.json la pagina /ciclabili non esce.")
        return
    template = leggi_input_obbligatorio(CICLABILI_PAGINA_TEMPLATE_PATH)
    for m in (MARKER_FONTS_CSS, MARKER_TRACCIA_JS, MARKER_STATISTICHE_TAG, MARKER_CICL_LOTTI,
              MARKER_CICL_INAUGURAZIONI, MARKER_CICL_ISTAT_STIME):
        n = template.count(m)
        if n != 1:
            raise SystemExit("Errore: marker " + m + " atteso esattamente 1 volta, trovato " + str(n)
                             + " nel template della pagina delle ciclabili.")
    try:
        d = _biciplan_pulito(json.loads(BICIPLAN_SRC.read_text(encoding="utf-8")))
        numeri = numeri_pagina_ciclabili(d)
    except (KeyError, TypeError, ValueError, json.JSONDecodeError) as exc:
        raise SystemExit("Errore: " + str(BICIPLAN_SRC) + " non valido (" + str(exc) + ").")
    output = senza_noindex(template) if produzione else template
    output = applica_statistiche(output)
    output = output.replace(MARKER_FONTS_CSS, costruisci_fonts_css())
    output = output.replace(MARKER_TRACCIA_JS, escava_chiusura_script(leggi_input_obbligatorio(TRACCIA_JS_PATH)))
    output = output.replace(MARKER_CICL_LOTTI, _lotti_html(d))
    output = output.replace(MARKER_CICL_INAUGURAZIONI, _inaugurazioni_html(d))
    # la nota sulle stime nostre compare solo quando le barre di stima ci sono (stessa condizione dell'elenco)
    output = output.replace(MARKER_CICL_ISTAT_STIME, "; le barre di stima per " + _anni_stima(d) + " sono un nostro calcolo" if d["stima"] else "")
    for nome, valore in numeri.items():
        output = output.replace("@@" + nome + "@@", html_escape(valore))
    if "@@" in output:
        raise SystemExit("Errore: segnaposto non sostituiti nella pagina delle ciclabili: "
                         + ", ".join(sorted(set(re.findall(r"@@[A-Z0-9_]+@@", output)))))
    CICLABILI_PAGINA_OUT.parent.mkdir(parents=True, exist_ok=True)
    CICLABILI_PAGINA_OUT.write_text(output, encoding="utf-8")
    if check_zero_footprint(CICLABILI_PAGINA_OUT) != 0:
        CICLABILI_PAGINA_OUT.unlink()
        raise SystemExit("Errore: il gate zero-footprint ha trovato footprint nella pagina delle ciclabili ("
                         + str(CICLABILI_PAGINA_OUT) + "). Pagina tolta, build FALLITA.")
    print("Pagina delle ciclabili: scritta " + str(CICLABILI_PAGINA_OUT) + " (" + str(len(output)) + " caratteri), gate OK.")


INDICE_TRASPORTI_NEL_RILASCIO = True
INDICE_TP_SRC = TPL_SRC / "indice.json"
INDICE_TP_OUT = TPL_OUT / "indice.json"
TRASPORTI_TEMPLATE_PATH = SCRIPT_DIR / "trasporti.template.html"
TRASPORTI_OUT = DIST_DIR / "trasporti" / "index.html"
# Anteprima social propria, facoltativa (come og-15-minuti.png); senza, la pagina usa og.png.
OG_TP_SRC = SCRIPT_DIR / "brand" / "og-trasporti.png"
OG_TP_OUT = DIST_DIR / "og-trasporti.png"
MARKER_TP_PAGINA = ("<!--<<TP_TESTATA>>-->", "<!--<<TP_AVVERTENZA>>-->", "<!--<<TP_MAPPA>>-->", "<!--<<TP_LEGENDA>>-->",
                    "<!--<<TP_CLASSIFICA>>-->", "<!--<<TP_METODO>>-->", "<!--<<TP_TUTTE>>-->", "<!--<<TP_LIMITI>>-->",
                    "<!--<<TP_FONTI>>-->", "/*<<TP_AREE>>*/")
TP_STATI = ("misurata", "non_misurata", "dati_in_dubbio")
TP_NOMI_TIPO = {"bus": "autobus", "tram": "tram", "cotral": "Cotral", "metro": "metro", "treno": "treno"}
TP_DELLA = {"metro": "della metro", "treno": "di un treno", "tram": "del tram", "bus": "di un autobus"}
TP_TIPI_AREA = {"QUARTIERE": "quartieri", "RIONE": "rioni", "ZONA FUNZIONALE": "zone funzionali"}
TP_LICENZE = {"CC BY-SA 4.0": "https://creativecommons.org/licenses/by-sa/4.0/deed.it",
              "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0/deed.it"}
# Classi della mappetta per le aree misurate del confronto: (classe, quota minima esclusa, etichetta).
# Il colore va dal chiaro (tutti i residenti serviti) allo scuro (meno della meta').
TP_CLASSI = (("c0", None, "Tutti i residenti"), ("c1", 0.9, "Oltre il 90%"), ("c2", 0.75, "Dal 75 al 90%"),
             ("c3", 0.5, "Dal 50 al 75%"), ("c4", -1, "Meno del 50%"))
_TP_MESI = ("gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre",
            "ottobre", "novembre", "dicembre")
_TP_GIORNI = ("lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato", "domenica")
_RE_TP_TIPO = re.compile(r"^[a-z][a-z0-9-]{0,19}$")


def indice_trasporti_acceso():
    # L'interruttore: la variabile d'ambiente vince sulla costante ("1" acceso, "0" spento).
    v = os.environ.get("MAPPA_INDICE_TRASPORTI", "").strip().lower()
    if not v:
        return bool(INDICE_TRASPORTI_NEL_RILASCIO)
    if v in ("1", "si", "on", "true"):
        return True
    if v in ("0", "no", "off", "false"):
        return False
    raise SystemExit("Errore: MAPPA_INDICE_TRASPORTI vale 1 (acceso) o 0 (spento), non " + repr(v) + ".")


def _itp(cond, cosa):
    if not cond:
        raise ValueError(cosa)


def _itp_int(x, minimo=0):
    return _ok_int(x) and x >= minimo


def _itp_quota(x):
    return _ok_num(x) and 0 <= x <= 1


def _itp_testo(x, massimo=400):
    return isinstance(x, str) and x.strip() != "" and len(x) <= massimo


def _itp_conte(d, numeri=_itp_int):
    return isinstance(d, dict) and all(isinstance(k, str) and _RE_TP_TIPO.match(k) and numeri(v) for k, v in d.items())


def _itp_riga(r, aree, coda, varianti=None):
    # Una riga di classifica (persone al centinaio). coda: "ferro_sotto_soglia" (meno servite e al
    # limite, con quota, serviti e varianti) o "treni_senza_orari" (non misurate, senza numeri di servizio).
    _itp(isinstance(r, dict) and r.get("codice") in aree, "riga: codice " + str(r.get("codice") if isinstance(r, dict) else r))
    a = aree[r["codice"]]
    _itp(_itp_testo(r.get("nome"), 80) and isinstance(r.get("municipio"), str) and _RE_MUNICIPIO.match(r["municipio"]),
         "riga " + r["codice"] + ": nome o municipio")
    _itp(_itp_int(r.get("abitanti")), "riga " + r["codice"] + ": abitanti")
    _itp(isinstance(r.get(coda), list) and r[coda] == a.get(coda, []), "riga " + r["codice"] + ": " + coda)
    out = {"codice": r["codice"], "nome": r["nome"].strip(), "municipio": r["municipio"], "abitanti": r["abitanti"]}
    if coda == "treni_senza_orari":
        _itp(not any(k in r for k in ("quota", "serviti", "non_serviti")), "riga " + r["codice"] + ": numeri di servizio di una non misurata")
    else:
        _itp(_itp_int(r.get("serviti")) and _itp_int(r.get("non_serviti")), "riga " + r["codice"] + ": persone")
        _itp(_itp_quota(r.get("quota")) and r["quota"] == a["quota"], "riga " + r["codice"] + ": quota diversa dall'area")
        _itp(_itp_int(r.get("varianti"), 1) and r["varianti"] <= varianti and r["varianti"] == a.get("varianti_meno_servite"),
             "riga " + r["codice"] + ": varianti")
        out.update(serviti=r["serviti"], non_serviti=r["non_serviti"], quota=r["quota"], varianti=r["varianti"])
    out[coda] = r[coda]
    return out


def _indice_tp_area(a, tipi, varianti):
    _itp(isinstance(a, dict), "forma")
    _itp(a.get("stato") in TP_STATI, "stato")
    _itp(_itp_int(a.get("abitanti")), "abitanti")
    if a["stato"] != "misurata":
        # fuori dal confronto: il file non pubblica quanti sono serviti (e il build lo controlla)
        _itp(a.get("serviti") is None and a.get("quota") is None, "quota o serviti di un'area fuori dal confronto")
    else:
        _itp(_itp_int(a.get("serviti")) and a["serviti"] <= a["abitanti"], "serviti")
        if a["abitanti"] == 0:
            _itp(a.get("quota") is None, "quota senza abitanti")
        else:
            _itp(_itp_quota(a.get("quota")) and abs(a["quota"] - a["serviti"] / a["abitanti"]) <= 0.0001, "quota")
    for k in ("fermate", "linee"):
        _itp(_itp_conte(a.get(k)) and set(a[k]) <= set(tipi), k)
    _itp(_itp_int(a.get("linee_senza_corse", 1), 1), "linee_senza_corse")
    _itp(_itp_int(a.get("fermate_totale")) and _itp_int(a.get("fermate_frequenti"))
         and a["fermate_frequenti"] <= a["fermate_totale"], "fermate_totale o fermate_frequenti")
    _itp(_itp_int(a["fermate_totale"], 1) or not a["fermate"], "fermate senza totale")
    _itp(_ok_num(a.get("corse_ora")) and a["corse_ora"] >= 0, "corse_ora")
    _itp(_itp_conte(a.get("corse_ora_tipo"), lambda v: _ok_num(v) and v >= 0), "corse_ora_tipo")
    st = a.get("stazioni")
    _itp(isinstance(st, dict) and set(st) == {"metro", "tram", "treno"} and all(_itp_int(v) for v in st.values()), "stazioni")
    ns = a.get("nomi_stazioni")
    _itp(isinstance(ns, dict) and all(isinstance(k, str) and _RE_TP_TIPO.match(k) and isinstance(v, list) and v
                                      and all(_itp_testo(x, 80) for x in v) for k, v in ns.items()), "nomi_stazioni")
    out = {"abitanti": a["abitanti"], "serviti": a["serviti"], "quota": a["quota"], "fermate": dict(a["fermate"]),
           "fermate_totale": a["fermate_totale"], "fermate_frequenti": a["fermate_frequenti"],
           "linee": dict(a["linee"]), "corse_ora": a["corse_ora"], "corse_ora_tipo": dict(a["corse_ora_tipo"]),
           "stazioni": dict(st), "nomi_stazioni": {k: list(v) for k, v in ns.items()}, "stato": a["stato"]}
    if "linee_senza_corse" in a:
        out["linee_senza_corse"] = a["linee_senza_corse"]
    if "treni_senza_orari" in a:
        t = a["treni_senza_orari"]
        _itp(isinstance(t, list) and t and all(isinstance(x, dict) and set(x) == {"stazione", "linee", "residenti"}
                                                and _itp_testo(x["stazione"], 80) and isinstance(x["linee"], list)
                                                and x["linee"] and all(_itp_testo(s, 30) for s in x["linee"])
                                                and _itp_int(x["residenti"]) and x["residenti"] <= a["abitanti"] for x in t),
             "treni_senza_orari")
        r = a.get("residenti_treni_senza_orari")
        _itp(_itp_int(r) and r <= a["abitanti"] and r >= max(x["residenti"] for x in t), "residenti_treni_senza_orari")
        out["treni_senza_orari"] = [{"stazione": x["stazione"], "linee": list(x["linee"]), "residenti": x["residenti"]} for x in t]
        out["residenti_treni_senza_orari"] = r
    else:
        _itp("residenti_treni_senza_orari" not in a, "residenti_treni_senza_orari senza treni_senza_orari")
    _itp(a["stato"] != "non_misurata" or "treni_senza_orari" in out, "non misurata senza treni senza orari")
    if "ferro_sotto_soglia" in a:
        f = a["ferro_sotto_soglia"]
        _itp(isinstance(f, list) and f and all(
            isinstance(x, dict) and set(x) == {"linea", "nome", "ogni_min", "stazione", "residenti"}
            and isinstance(x["linea"], str) and _RE_ID_LINEA.match(x["linea"]) and _itp_testo(x["nome"], 40)
            and _itp_int(x["ogni_min"], 1) and _itp_testo(x["stazione"], 80)
            and _itp_int(x["residenti"]) and x["residenti"] <= a["abitanti"] for x in f), "ferro_sotto_soglia")
        out["ferro_sotto_soglia"] = [{k: x[k] for k in ("linea", "nome", "ogni_min", "stazione", "residenti")} for x in f]
    if "varianti_meno_servite" in a:
        v = a["varianti_meno_servite"]
        _itp(a["stato"] == "misurata" and _itp_int(v, 1) and v <= varianti, "varianti_meno_servite")
        out["varianti_meno_servite"] = v
    return out


def _indice_tp_pulito(d, codici, man):
    # Riscrive indice.json campo per campo (formato 3); ValueError col motivo. codici: le aree della
    # mappa (le chiavi di "aree" devono essere proprio quelle); rif: il rif del manifest della lente.
    # Restano fuori "definizione" (la frase la compone la pagina dai parametri) e "avvisi" (per chi
    # mantiene i dati). Le aree fuori dal confronto non portano quota ne' serviti, anche qui.
    _itp(isinstance(d, dict) and d.get("v") == 3, "v (attesa 3)")
    _itp(_tpl_data(d.get("rif")), "rif")
    # Stessa generazione della lente: gen (obbligatorio, 14 cifre), rif e generato uguali al manifest. Un
    # indice calcolato su dati di prima, o senza gen, si rifiuta: va rifatto con prepara_indice_trasporti.py.
    _itp(isinstance(d.get("gen"), str) and re.match(r"^\d{14}$", d["gen"]), "gen mancante o non valido")
    if man is not None:
        for k in ("gen", "rif", "generato"):
            _itp(d.get(k) == man.get(k), k + " " + str(d.get(k)) + " diverso da quello del manifest (" + str(man.get(k))
                 + "): indice calcolato su altri dati, rifallo con prepara_indice_trasporti.py")
    _itp(_ok_str(d.get("generato")) and _RE_GENERATO.match(d["generato"]), "generato")
    _itp(_tpl_data(d.get("giorno")) and isinstance(d.get("ripiego"), bool), "giorno o ripiego")
    feed = d.get("feed")
    _itp(isinstance(feed, dict) and feed, "feed")
    feed_out = {}
    for nome, f in feed.items():
        _itp(isinstance(nome, str) and _RE_FEED.match(nome) and isinstance(f, dict) and _itp_testo(f.get("fonte"))
             and _itp_testo(f.get("licenza"), 80) and _tpl_data(f.get("data")) and f.get("stato") in TPL_STATI_DATA,
             "feed " + str(nome))
        feed_out[nome] = {k: f[k] for k in ("fonte", "licenza", "data", "stato")}
    fonti = d.get("fonti")
    _itp(isinstance(fonti, dict) and all(_itp_testo(fonti.get(k)) for k in ("abitanti", "ferrovie", "aree")), "fonti")
    p = d.get("parametri")
    _itp(isinstance(p, dict), "parametri")
    _itp(_itp_int(p.get("raggio_superficie_m"), 1) and _itp_int(p.get("raggio_ferro_m"), 1), "parametri: raggi")
    _itp(_ok_num(p.get("passaggi_min")) and p["passaggi_min"] > 0, "parametri: passaggi_min")
    fa = p.get("fascia")
    _itp(isinstance(fa, list) and len(fa) == 2 and all(_ok_int(x) for x in fa) and 0 <= fa[0] < fa[1] <= 24, "parametri: fascia")
    _itp(isinstance(p.get("tipi_ferro"), list) and all(isinstance(t, str) and _RE_TP_TIPO.match(t) for t in p["tipi_ferro"]),
         "parametri: tipi_ferro")
    _itp(isinstance(p.get("stazioni_per_verso"), bool), "parametri: stazioni_per_verso")
    _itp(all(_ok_num(p.get(k)) and 0 <= p[k] <= 1 for k in ("quota_residenti_treno", "soglia_non_misurata")),
         "parametri: quota_residenti_treno o soglia_non_misurata")
    _itp(_itp_int(p.get("varianti"), 1) and _itp_int(p.get("stabilita_min"), 1) and p["stabilita_min"] <= p["varianti"],
         "parametri: varianti o stabilita_min")
    _itp(isinstance(p.get("tipi_classifica"), list) and p["tipi_classifica"]
         and all(_itp_testo(t, 40) for t in p["tipi_classifica"]), "parametri: tipi_classifica")
    _itp(_itp_int(p.get("abitanti_min_classifica")), "parametri: abitanti_min_classifica")
    _itp(all(_ok_num(p.get(k)) and p[k] >= 0 for k in ("area_vicina_m", "stessa_stazione_m")), "parametri: metri")
    par = {k: p[k] for k in ("raggio_superficie_m", "raggio_ferro_m", "passaggi_min", "fascia", "tipi_ferro",
                             "stazioni_per_verso", "quota_residenti_treno", "soglia_non_misurata", "stabilita_min",
                             "varianti", "tipi_classifica", "abitanti_min_classifica", "area_vicina_m", "stessa_stazione_m")}
    tipi = d.get("tipi")
    _itp(isinstance(tipi, list) and tipi and len(set(tipi)) == len(tipi)
         and all(isinstance(t, str) and _RE_TP_TIPO.match(t) for t in tipi), "tipi")
    r = d.get("roma")
    _itp(isinstance(r, dict) and _itp_int(r.get("abitanti"), 1) and _itp_int(r.get("serviti"))
         and r["serviti"] <= r["abitanti"], "roma: abitanti o serviti")
    _itp(_itp_quota(r.get("quota")) and abs(r["quota"] - r["serviti"] / r["abitanti"]) <= 0.0001, "roma: quota")
    _itp(_itp_quota(r.get("quota_stazioni_altra_regola")), "roma: quota_stazioni_altra_regola")
    pv = r.get("per_via")
    _itp(isinstance(pv, dict) and all(_itp_quota(pv.get(k)) for k in ("superficie", "ferro", "solo_ferro")), "roma: per_via")
    interi = ("abitanti_senza_area", "fermate", "fermate_frequenti", "fermate_senza_area", "stazioni_treno_attive",
              "stazioni_treno_senza_area")
    _itp(all(_itp_int(r.get(k)) for k in interi), "roma: conteggi")
    pt = r.get("per_tipo")
    _itp(isinstance(pt, dict) and set(pt) == set(tipi), "roma: per_tipo (un tipo per ognuno di tipi)")
    per_tipo = {}
    for t, x in pt.items():
        chiave = "stazioni_sopra_soglia" if t in par["tipi_ferro"] else "fermate_sopra_soglia"
        _itp(isinstance(x, dict) and set(x) == {chiave, "residenti_in_piu"} and _itp_int(x[chiave])
             and _itp_int(x["residenti_in_piu"]) and x["residenti_in_piu"] <= r["serviti"], "roma: per_tipo " + t)
        per_tipo[t] = {chiave: x[chiave], "residenti_in_piu": x["residenti_in_piu"]}
    roma = {k: r[k] for k in ("abitanti", "serviti", "quota", "quota_stazioni_altra_regola") + interi}
    roma["per_via"] = {k: pv[k] for k in ("superficie", "ferro", "solo_ferro")}
    roma["per_tipo"] = per_tipo
    sens = d.get("sensibilita")
    ferro_presenti = [t for t in tipi if t in par["tipi_ferro"]]
    _itp(isinstance(sens, list) and len(sens) == par["varianti"] and all(
        isinstance(x, dict) and _itp_int(x.get("raggio_superficie_m"), 1) and _ok_num(x.get("passaggi_min"))
        and x["passaggi_min"] > 0 and _itp_quota(x.get("quota")) and _itp_quota(x.get("quota_stazioni_base"))
        and isinstance(x.get("stazioni_sopra_soglia"), dict) and set(x["stazioni_sopra_soglia"]) == set(ferro_presenti)
        and all(_itp_int(v) for v in x["stazioni_sopra_soglia"].values()) for x in sens), "sensibilita")
    base = [x for x in sens if x["raggio_superficie_m"] == par["raggio_superficie_m"] and x["passaggi_min"] == par["passaggi_min"]]
    _itp(len(base) == 1 and base[0]["quota"] == roma["quota"] == base[0]["quota_stazioni_base"],
         "sensibilita: la riga dei parametri manca o non torna con la quota di Roma")
    _itp(all(base[0]["stazioni_sopra_soglia"][t] == per_tipo[t]["stazioni_sopra_soglia"] for t in ferro_presenti),
         "sensibilita: stazioni sopra soglia della riga base diverse da per_tipo")
    aree = d.get("aree")
    _itp(isinstance(aree, dict) and (codici is None or set(aree) == set(codici)), "aree: non sono le aree della mappa")
    aree_out = {}
    for cod, a in aree.items():
        try:
            aree_out[cod] = _indice_tp_area(a, tipi, par["varianti"])
            q = par["quota_residenti_treno"]
            _itp(all(x["residenti"] >= q * a["abitanti"] - 1e-9 for x in aree_out[cod].get("ferro_sotto_soglia", []))
                 and aree_out[cod].get("residenti_treni_senza_orari", a["abitanti"]) >= q * a["abitanti"] - 1e-9,
                 "residenti sotto quota_residenti_treno")
        except (KeyError, TypeError, ValueError) as exc:
            raise ValueError("area " + str(cod) + ": " + str(exc))
    c = d.get("classifica")
    _itp(isinstance(c, dict), "classifica")
    co = c.get("conteggi")
    chiavi_co = ("ammesse", "misurate", "non_misurate", "dati_in_dubbio", "tutte_servite", "oltre_90")
    _itp(isinstance(co, dict) and set(co) == set(chiavi_co) and all(_itp_int(co[k]) for k in chiavi_co), "classifica: conteggi")
    amm = c.get("ammesse")
    _itp(isinstance(amm, list) and len(amm) == co["ammesse"], "classifica: ammesse")
    for x in amm:
        _itp(isinstance(x, list) and len(x) == 3 and x[0] in aree_out and x[1] == aree_out[x[0]]["quota"]
             and x[2] == aree_out[x[0]]["stato"] and (x[1] is not None or x[2] != "misurata"),
             "classifica: ammessa " + str(x)[:60])
    _itp([x[0] for x in amm] == sorted(set(x[0] for x in amm)), "classifica: ammesse non in ordine di codice o doppie")
    misurate = [x for x in amm if x[2] == "misurata"]
    _itp(co["misurate"] == len(misurate) and co["non_misurate"] == sum(1 for x in amm if x[2] == "non_misurata")
         and co["dati_in_dubbio"] == sum(1 for x in amm if x[2] == "dati_in_dubbio")
         and co["tutte_servite"] == sum(1 for x in misurate if x[1] >= 1)
         and co["oltre_90"] == sum(1 for x in misurate if x[1] > 0.9), "classifica: i conteggi non tornano con le ammesse")
    ammesse = set(x[0] for x in amm)
    liste = {}
    for nome in ("meno_servite", "al_limite"):
        righe = c.get(nome)
        _itp(isinstance(righe, list), "classifica: " + nome)
        liste[nome] = [_itp_riga(x, aree_out, "ferro_sotto_soglia", par["varianti"]) for x in righe]
        _itp(all(x["codice"] in ammesse and aree_out[x["codice"]]["stato"] == "misurata" for x in liste[nome]),
             "classifica: " + nome + " con un'area non ammessa o non misurata")
        _itp([x["quota"] for x in liste[nome]] == sorted(x["quota"] for x in liste[nome]), "classifica: " + nome + " non in ordine")
    _itp(all(x["varianti"] >= par["stabilita_min"] for x in liste["meno_servite"])
         and all(x["varianti"] < par["stabilita_min"] for x in liste["al_limite"]), "classifica: varianti contro stabilita_min")
    _itp(len(liste["meno_servite"]) + len(liste["al_limite"]) <= 10
         and not set(x["codice"] for x in liste["meno_servite"]) & set(x["codice"] for x in liste["al_limite"]),
         "classifica: meno_servite e al_limite")
    nm = c.get("non_misurate")
    _itp(isinstance(nm, list), "classifica: non_misurate")
    nm_out = [_itp_riga(x, aree_out, "treni_senza_orari") for x in nm]
    _itp(sorted(x["codice"] for x in nm_out) == sorted(x[0] for x in amm if x[2] == "non_misurata"),
         "classifica: non_misurate diverse dalle ammesse non misurate")
    av = d.get("avvisi_pagina")
    _itp(isinstance(av, dict) and set(av) == {"feed_non_ok", "abitanti_fuori_aree"} and _itp_int(av["abitanti_fuori_aree"])
         and isinstance(av["feed_non_ok"], list) and all(
             isinstance(x, dict) and set(x) == {"feed", "stato"} and x["feed"] in feed_out and x["stato"] in TPL_STATI_DATA
             and x["stato"] != "ok" for x in av["feed_non_ok"]), "avvisi_pagina")
    return {"v": 3, "rif": d["rif"], "gen": d["gen"], "generato": d["generato"], "giorno": d["giorno"], "ripiego": d["ripiego"],
            "feed": feed_out, "fonti": {k: fonti[k] for k in ("abitanti", "ferrovie", "aree")}, "parametri": par,
            "tipi": list(tipi), "roma": roma,
            "sensibilita": [{"raggio_superficie_m": x["raggio_superficie_m"], "passaggi_min": x["passaggi_min"],
                             "quota": x["quota"], "quota_stazioni_base": x["quota_stazioni_base"],
                             "stazioni_sopra_soglia": dict(x["stazioni_sopra_soglia"])} for x in sens],
            "aree": aree_out,
            "classifica": {"conteggi": {k: co[k] for k in chiavi_co}, "meno_servite": liste["meno_servite"],
                           "al_limite": liste["al_limite"], "non_misurate": nm_out, "ammesse": [list(x) for x in amm]},
            "avvisi_pagina": {"feed_non_ok": [dict(x) for x in av["feed_non_ok"]], "abitanti_fuori_aree": av["abitanti_fuori_aree"]}}


def _tp_quartieri():
    # Le aree della mappa (stessa whitelist e stessi accenti del bundle).
    g = json.loads(leggi_input_obbligatorio(QUARTIERI_PATH))
    return normalizza_denominazioni(whitelist_feature_collection(g, QUARTIERI_PROPERTIES_WHITELIST))


def copia_indice_trasporti(versione_tpl):
    # dist/tpl/indice.json e i dati per la pagina: {"versione": hash, "dati": indice pulito}, oppure
    # None (interruttore spento, lente senza dati, file assente: il sito esce senza indice).
    # copia_tpl() ha gia' ricreato dist/tpl/ da zero: qui non resta niente di un build precedente.
    if INDICE_TP_OUT.exists():
        INDICE_TP_OUT.unlink()
    if not indice_trasporti_acceso():
        print("Trasporti per area: spenti dall'interruttore (INDICE_TRASPORTI_NEL_RILASCIO / MAPPA_INDICE_TRASPORTI):"
              " niente pagina /trasporti e niente riga nella scheda.")
        return None
    if not versione_tpl:
        print("ATTENZIONE: senza la lente Trasporti escono senza la pagina /trasporti e senza la riga nella scheda.")
        return None
    if not INDICE_TP_SRC.exists():
        print("ATTENZIONE: manca " + str(INDICE_TP_SRC) + " (python3 prepara_indice_trasporti.py): niente pagina "
              "/trasporti e niente riga nella scheda.")
        return None
    try:
        man = json.loads((TPL_SRC / "manifest.json").read_text(encoding="utf-8"))
        codici = [f["properties"].get("codice") for f in _tp_quartieri()["features"]]
        dati = _indice_tp_pulito(json.loads(INDICE_TP_SRC.read_text(encoding="utf-8")), codici, man)
    except (KeyError, TypeError, ValueError, AttributeError, json.JSONDecodeError) as exc:
        raise SystemExit("Errore: " + str(INDICE_TP_SRC) + " non valido (" + str(exc) + ").")
    INDICE_TP_OUT.parent.mkdir(parents=True, exist_ok=True)
    INDICE_TP_OUT.write_text(json.dumps(dati, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    if check_zero_footprint(INDICE_TP_OUT, strade=True) != 0:
        INDICE_TP_OUT.unlink()
        raise SystemExit("Errore: il gate ha trovato footprint in " + str(INDICE_TP_OUT) + ". Build FALLITA.")
    print("Trasporti per area: " + str(len(dati["aree"])) + " aree, quota di Roma " + _it(dati["roma"]["quota"] * 100, 1)
          + "%, rif " + dati["rif"] + ", gate OK.")
    return {"versione": hash_corto([INDICE_TP_OUT]), "dati": dati}



# --- testi della pagina, tutti dai dati ---

def _tp_data(s, giorno_settimana=False):
    d = datetime.date.fromisoformat(s[:10])
    testo = str(d.day) + " " + _TP_MESI[d.month - 1] + " " + str(d.year)
    return (_TP_GIORNI[d.weekday()] + " " + testo) if giorno_settimana else testo


def _tp_elenco(voci, cong="e"):
    voci = list(voci)
    return voci[0] if len(voci) == 1 else ", ".join(voci[:-1]) + " " + cong + " " + voci[-1]


def _tp_pct(q):
    # Quota a schermo, intera: mai "100%" se qualcuno manca, mai "0%" se qualcuno c'e'.
    if q >= 1:
        return "100%"
    p = int(math.floor(q * 100 + 0.5))
    if q > 0 and p == 0:
        return "meno dell'1%"
    return str(min(p, 99)) + "%"


def _tp_maiuscola(s):
    return s[:1].upper() + s[1:]


def _tp_centinaio(x):
    return int(math.floor(x / 100 + 0.5)) * 100


def _tp_persone(x):
    return "meno di 100" if 0 < x < 50 else _it(_tp_centinaio(x))


def _tp_milioni(x):
    if x >= 1e6:
        return "circa " + _it(x / 1e6, 1).removesuffix(",0") + " milioni di persone"
    return "circa " + _it(_tp_centinaio(x)) + " persone"


def _tp_dove_passa(passaggi):
    # "passa un mezzo almeno ogni 10 minuti" se 60 / passaggi e' intero, altrimenti i passaggi all'ora.
    m = 60 / passaggi
    if m == int(m):
        return "passa un mezzo almeno ogni " + str(int(m)) + " minuti"
    return "ci sono almeno " + _tp_numero(passaggi) + " passaggi all'ora"


def _tp_art(prep, numero):
    # Preposizione articolata davanti a un numero: "al 94%", ma "all'85%", "dell'1%", "l'11%".
    vocale = numero.startswith("8") or re.match(r"^1{1,2}(,|%| |$)", numero) is not None
    if not vocale:
        return prep + " " + numero
    return {"il": "l'", "al": "all'", "dal": "dall'", "del": "dell'"}[prep] + numero


def _tp_numero(x):
    return _it(x, 1).removesuffix(",0") if isinstance(x, float) else _it(x)


def _tp_pct1(q):
    # Quota con un decimale, con la stessa regola: mai "100,0%" se qualcuno manca, mai "0,0%" se c'e'.
    if q >= 1:
        return "100%"
    s = _it(q * 100, 1)
    if s == "100,0":
        s = "99,9"
    if q > 0 and s == "0,0":
        return "meno dello 0,1%"
    return s + "%"


def _tp_su_cento(q):
    # La frase del numero: "Circa 85 romani su 100"; mai "100 su 100" se qualcuno manca.
    if q >= 1:
        return "Tutti i romani", True
    p = min(int(math.floor(q * 100 + 0.5)), 99)
    if p == 0:
        return ("Meno di un romano su 100", False) if q > 0 else ("Nessun romano", False)
    return ("Circa un romano su 100", False) if p == 1 else ("Circa " + str(p) + " romani su 100", True)


def _tp_quanti(n, uno, molti):
    # "un'area non misurata" / "7 aree non misurate" / "nessuna"
    return uno if n == 1 else _it(n) + " " + molti


def _tp_nota_treno(a):
    # Le linee su ferro con orari ma sotto soglia vicino all'area ("C'e' la Metromare (Vitinia), un treno
    # ogni 15 minuti"): il file le tiene solo dove raggiungono parametri.quota_residenti_treno dei residenti.
    return "; ".join("C'è la " + x["nome"] + " (" + x["stazione"] + "), un treno ogni " + str(x["ogni_min"]) + " minuti"
                     for x in a.get("ferro_sotto_soglia", []))


def _tp_ordine(d):
    # i tipi nell'ordine di chi legge (autobus prima del tram), i tipi nuovi in coda
    return lambda t: (list(TP_NOMI_TIPO).index(t) if t in TP_NOMI_TIPO else len(TP_NOMI_TIPO), d["tipi"].index(t))


def _tp_tipi_che_servono(d, ferro):
    # I tipi da nominare fra i mezzi che servono (roma.per_tipo): almeno una fermata o stazione sopra la
    # soglia e residenti che senza quel tipo non sarebbero serviti. Per la superficie, se nessun tipo
    # aggiunge residenti da solo (si coprono a vicenda), bastano le fermate sopra soglia.
    pt, p = d["roma"]["per_tipo"], d["parametri"]
    tipi = sorted((t for t in d["tipi"] if (t in p["tipi_ferro"]) == ferro), key=_tp_ordine(d))
    sopra = lambda t: pt[t].get("stazioni_sopra_soglia", pt[t].get("fermate_sopra_soglia", 0)) > 0
    scelti = [t for t in tipi if sopra(t) and pt[t]["residenti_in_piu"] > 0]
    if not scelti and not ferro:
        scelti = [t for t in tipi if sopra(t)]
    return scelti


def _tp_ferro_assenti(d):
    # I tipi su ferro presenti nei dati ma senza nessuna stazione sopra la soglia ("treno", oggi).
    pt, p = d["roma"]["per_tipo"], d["parametri"]
    return [t for t in sorted(d["tipi"], key=_tp_ordine(d)) if t in p["tipi_ferro"] and pt[t].get("stazioni_sopra_soglia", 0) == 0]


def _tp_dati_aperti(d):
    return all(f["licenza"] in TP_LICENZE for f in d["feed"].values())


def numeri_pagina_trasporti(d):
    # I testi corti della pagina, segnaposto @@NOME@@ -> testo (poi html_escape).
    p, r = d["parametri"], d["roma"]
    fa = p["fascia"]
    su_cento, _ = _tp_su_cento(r["quota"])
    tipi_cl = _tp_elenco([TP_TIPI_AREA.get(t, t.lower()) for t in p["tipi_classifica"]])
    n_dubbio = d["classifica"]["conteggi"]["dati_in_dubbio"]
    return {
        "SU_CENTO": su_cento,
        "ABITANO": "abitano" if _tp_su_cento(r["quota"])[1] else "abita",
        "DOVE_PASSA": _tp_dove_passa(p["passaggi_min"]),
        "R_SUP": _it(p["raggio_superficie_m"]),
        "ORA_DA": str(fa[0]),
        "ORA_A": str(fa[1]),
        "SU_DATI": "dati aperti" if _tp_dati_aperti(d) else "dati pubblicati dalle aziende di trasporto",
        "TIPI_CLASSIFICA_MAIUSC": _tp_maiuscola(tipi_cl),
        "ABITANTI_MIN": _it(p["abitanti_min_classifica"]),
        "NOTA_DUBBIO": ("" if not n_dubbio else (("Manca un'area con gli abitanti stimati da ricontrollare, che resta"
                                                   if n_dubbio == 1 else "Mancano " + _it(n_dubbio)
                                                   + " aree con gli abitanti stimati da ricontrollare, che restano")
                                                  + " fuori dal confronto")),
    }


def _tp_testata(d):
    # Numero di testa, cosa vuol dire, da dove viene e quanto cambia con le soglie: HTML gia' pronto.
    e = html_escape
    p, r = d["parametri"], d["roma"]
    fa = p["fascia"]
    frase, plurale = _tp_su_cento(r["quota"])
    sup = _tp_tipi_che_servono(d, False)
    ferro = _tp_tipi_che_servono(d, True)
    nome = lambda t: TP_NOMI_TIPO.get(t, t)
    della = lambda t: TP_DELLA.get(t, "di " + t)
    dei = {"metro": "della metro", "treno": "dei treni", "tram": "del tram"}
    h = ('<p class="numero"><span class="n-grande">' + e(frase) + '</span> <span class="n-medio">'
         + e(_tp_milioni(r["serviti"])) + "</span></p>")
    sotto = (("abitano" if plurale else "abita") + " entro " + _it(p["raggio_superficie_m"]) + " metri in linea d'aria da"
             " una fermata di " + _tp_elenco([nome(t) for t in sup], "o") + " dove " + _tp_dove_passa(p["passaggi_min"])
             + " fra le " + str(fa[0]) + " e le " + str(fa[1]))
    if ferro:
        sotto += (", oppure entro " + _it(p["raggio_ferro_m"]) + " metri da una stazione "
                  + _tp_elenco([della(t) for t in ferro], "o") + " con la stessa frequenza")
    h += '\n    <p class="n-sotto">' + e(sotto) + ". È una stima.</p>"
    s_sup = int(math.floor(r["per_via"]["superficie"] * 100 + 0.5))
    riquadro = ("Da sole, le fermate di " + _tp_elenco([nome(t) for t in sup]) + " raggiungono " + str(s_sup)
                + " romani su 100.")
    solo = r["per_via"]["solo_ferro"]
    if ferro and solo > 0:
        n = int(math.floor(solo * 100 + 0.5))
        riquadro += (" Le stazioni " + _tp_elenco([dei.get(t, "di " + t) for t in ferro]) + " ne aggiungono "
                     + ("meno di uno su 100" if n == 0 else "un altro" if n == 1 else "altri " + str(n))
                     + ", che senza la stazione non avrebbero un mezzo frequente vicino.")
    h += '\n    <p class="riquadro">' + e(riquadro) + "</p>"
    sens = sorted(d["sensibilita"], key=lambda x: x["quota"])
    lo, hi = _tp_pct(sens[0]["quota"]), _tp_pct(sens[-1]["quota"])
    if lo != hi:
        h += ('\n    <p class="lento">Con soglie diverse la quota di Roma va ' + e(_tp_art("dal", lo)) + " "
              + e(_tp_art("al", hi)) + ': il <a href="#metodo">metodo</a> spiega come.</p>')
    return h


def _tp_avvertenza(d):
    # L'avvertenza di Roma Servizi per la Mobilita' sulla rappresentazione aggregata, in testata (solo
    # se il suo feed c'e'); la versione lunga resta fra i limiti.
    if "roma" not in d["feed"]:
        return ""
    return ('<p class="chi avvertenza">Roma Servizi per la Mobilità avverte che la rappresentazione dei suoi dati'
            ' «in forma aggregata e rielaborata potrebbe risultare fuorviante». Per questo ogni numero della pagina'
            ' ha accanto <a href="#metodo">come lo misuriamo</a>.</p>')


def _tp_testi_area(cod, nome, a, ammessa):
    # Le righe della mappetta per un'area: [nome, municipio, dato, contesto, nota]. Le aree con gli
    # abitanti da ricontrollare non si nominano e non hanno numeri (nome vuoto: niente link).
    if a["stato"] == "dati_in_dubbio":
        return ["", "", "Area fuori dal confronto", "Gli abitanti stimati sono da ricontrollare", ""]
    nota = _tp_nota_treno(a)
    if a["stato"] == "non_misurata":
        st = _tp_elenco([x["stazione"] for x in a["treni_senza_orari"]])
        return [nome, None, "Non misurata", "Treni regionali senza orari pubblicati: " + st, nota]
    if not a["abitanti"] or a["quota"] is None:
        return [nome, None, "Nessun residente stimato", "Fuori dal confronto", nota]
    dato = ("Tutti i residenti hanno" if a["quota"] >= 1 else "Nessun residente ha" if a["quota"] == 0
            else _tp_maiuscola(_tp_pct(a["quota"])) + " dei residenti ha") + " un mezzo frequente vicino"
    sotto = "Circa " + _tp_persone(a["abitanti"]) + " abitanti" if a["abitanti"] >= 50 else "Meno di 100 abitanti"
    if not ammessa:
        sotto += ", fuori dal confronto"
    return [nome, None, dato, sotto, nota]


def _tp_classe(a, ammessa):
    if not ammessa or a["stato"] == "dati_in_dubbio":
        return "fx"
    if a["stato"] == "non_misurata":
        return "nm"
    if a["quota"] is None:
        return "fx"
    for classe, minimo, _ in TP_CLASSI:
        if minimo is None:
            if a["quota"] >= 1:
                return classe
        elif a["quota"] > minimo:
            return classe
    return TP_CLASSI[-1][0]


def _tp_svg(d, quartieri, municipi):
    # La mappetta: le 457 aree in SVG (proiezione piana sul centro di Roma, Douglas-Peucker a ~40 m),
    # colorate per classe, piu' i confini dei municipi coi numeri. Niente tessere, niente fetch.
    from prepara_classifica_15_minuti import nome_leggibile
    tutti = [pt for f in municipi["features"] for pol in _tp_poligoni(f["geometry"]) for anello in pol for pt in anello]
    ovest, est = min(x for x, _ in tutti), max(x for x, _ in tutti)
    sud, nord = min(y for _, y in tutti), max(y for _, y in tutti)
    kx = math.cos(math.radians((sud + nord) / 2))
    larghezza = 1000.0
    scala = larghezza / ((est - ovest) * kx)
    altezza = math.ceil((nord - sud) * scala)

    def percorso(pol_list, tolleranza=0.8):
        pezzi = []
        for pol in pol_list:
            for anello in pol:
                punti = _tp_semplifica_anello([((lon - ovest) * kx * scala, (nord - lat) * scala) for lon, lat in anello],
                                              tolleranza)
                if len(punti) < 4:
                    continue
                px, py = round(punti[0][0], 1), round(punti[0][1], 1)
                s = ["M%s %s" % (_tp_n(px), _tp_n(py)), "l"]
                for x, y in punti[1:-1]:
                    x, y = round(x, 1), round(y, 1)
                    s.append("%s %s" % (_tp_n(round(x - px, 1)), _tp_n(round(y - py, 1))))
                    px, py = x, y
                pezzi.append(" ".join(s) + "z")
        return "".join(pezzi)

    ammesse = set(x[0] for x in d["classifica"]["ammesse"])
    aree_js, path = {}, []
    for f in quartieri["features"]:
        pr = f["properties"]
        cod = pr["codice"]
        a = d["aree"][cod]
        classe = _tp_classe(a, cod in ammesse)
        nome = nome_leggibile(pr.get("denominazione") or cod)
        riga = _tp_testi_area(cod, nome, a, cod in ammesse)
        if riga[1] is None:
            riga[1] = pr.get("municipio", "") or ""
        aree_js[cod] = riga
        path.append('<path class="' + classe + '" data-c="' + html_escape(cod, quote=True) + '" d="'
                    + percorso(_tp_poligoni(f["geometry"])) + '"/>')
    muni, etichette = [], []
    for f in municipi["features"]:
        pols = _tp_poligoni(f["geometry"])
        muni.append(percorso(pols, 1.2))
        grande = max((pol[0] for pol in pols), key=lambda an: abs(_tp_area_anello(an)))
        cx, cy = _tp_baricentro(grande)
        roman = str(f["properties"].get("romano") or f["properties"].get("municipio") or "")
        etichette.append('<text x="%s" y="%s">%s</text>' % (_tp_n(round((cx - ovest) * kx * scala, 1)),
                                                           _tp_n(round((nord - cy) * scala, 1)), html_escape(roman)))
    svg = ('<svg id="tp-svg" viewBox="0 0 %d %d" role="img" aria-labelledby="tp-svg-titolo" focusable="false">'
           '<title id="tp-svg-titolo">Mappa di Roma con le aree colorate per quota di residenti con un mezzo frequente '
           'vicino. Gli stessi dati sono nella tabella sotto la mappa</title>'
           '<defs><pattern id="tp-righe" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">'
           '<rect width="7" height="7" class="nm-fondo"/><line x1="0" y1="0" x2="0" y2="7" class="nm-riga"/></pattern></defs>'
           '<g id="tp-aree">%s</g><path id="tp-municipi" d="%s"/><g id="tp-num" aria-hidden="true">%s</g>'
           '<path id="tp-sel" d=""/></svg>') % (int(larghezza), altezza, "".join(path), "".join(muni), "".join(etichette))
    return svg, aree_js


def _tp_semplifica_anello(punti, tolleranza):
    # Douglas-Peucker su un anello chiuso: primo e ultimo punto coincidono e la corda e' nulla, quindi
    # l'anello si spezza nel punto piu' lontano dal primo e si semplificano le due meta'.
    if len(punti) < 4:
        return punti
    x0, y0 = punti[0]
    k = max(range(len(punti)), key=lambda i: (punti[i][0] - x0) ** 2 + (punti[i][1] - y0) ** 2)
    if k == 0:
        return punti[:1]
    return semplifica(punti[:k + 1], tolleranza) + semplifica(punti[k:], tolleranza)[1:]


def _tp_n(x):
    s = ("%.1f" % x).rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def _tp_poligoni(g):
    if g["type"] == "Polygon":
        return [g["coordinates"]]
    if g["type"] == "MultiPolygon":
        return g["coordinates"]
    raise ValueError("geometria non prevista " + str(g["type"]))


def _tp_area_anello(an):
    return sum(an[i][0] * an[i + 1][1] - an[i + 1][0] * an[i][1] for i in range(len(an) - 1)) / 2


def _tp_baricentro(an):
    a = _tp_area_anello(an) or 1e-12
    cx = sum((an[i][0] + an[i + 1][0]) * (an[i][0] * an[i + 1][1] - an[i + 1][0] * an[i][1]) for i in range(len(an) - 1))
    cy = sum((an[i][1] + an[i + 1][1]) * (an[i][0] * an[i + 1][1] - an[i + 1][0] * an[i][1]) for i in range(len(an) - 1))
    return cx / (6 * a), cy / (6 * a)


def _tp_legenda():
    voci = [(classe, et) for classe, _, et in TP_CLASSI] + [("nm", "Non misurata"), ("fx", "Fuori dal confronto")]
    return "".join('<li><i class="' + k + '" aria-hidden="true"></i>' + html_escape(et) + "</li>" for k, et in voci)


def _tp_riga_lista(r, sezione, note):
    note = [x for x in note if x]
    return ('<li><a class="cl-riga" href="/#' + html_escape(r["codice"], quote=True) + '" data-sezione="' + sezione + '">'
            '<span class="cl-nome">' + html_escape(r["nome"]) + " · " + r["municipio"] + "</span>"
            + ('<span class="cl-n">' + html_escape(_tp_pct(r["quota"])) + "</span>" if "quota" in r else "")
            + '<span class="cl-manca">' + html_escape(_tp_riga_persone(r)) + "</span>"
            + ('<span class="cl-nota">' + "".join("<span>" + html_escape(x) + "</span>" for x in note) + "</span>" if note else "")
            + '<svg class="cl-freccia" viewBox="0 0 24 24" aria-hidden="true" focusable="false">'
            '<path d="M9 5l7 7-7 7"/></svg></a></li>')


def _tp_riga_persone(r):
    if "non_serviti" not in r:
        return "Circa " + _it(r["abitanti"]) + " abitanti"
    return "Circa " + _it(r["abitanti"]) + " abitanti, " + _it(r["non_serviti"]) + " senza un mezzo frequente vicino"


def _tp_classifica(d):
    # La colonna delle liste: i conteggi, poi le meno servite (stabili), quelle al limite e le non
    # misurate. Una lista vuota non lascia titolo ne' spiegazione.
    e = html_escape
    p, c = d["parametri"], d["classifica"]
    co = c["conteggi"]
    tipi_cl = _tp_elenco([TP_TIPI_AREA.get(t, t.lower()) for t in p["tipi_classifica"]])
    intro = ("Su " + _it(co["ammesse"]) + " " + tipi_cl + " con almeno " + _it(p["abitanti_min_classifica"])
             + " abitanti ne confrontiamo " + _it(co["misurate"]) + ".")
    if co["misurate"]:
        if co["tutte_servite"]:
            intro += (" In " + _it(co["tutte_servite"]) + " tutti i residenti hanno un mezzo frequente vicino")
            intro += ("; in " + _it(co["oltre_90"]) + ", compresi questi, ce l'hanno più di nove residenti su dieci."
                      if co["oltre_90"] > co["tutte_servite"] else ".")
        elif co["oltre_90"]:
            intro += " In " + _it(co["oltre_90"]) + " più di nove residenti su dieci hanno un mezzo frequente vicino."
    fuori = [x for x in (_tp_quanti(co["non_misurate"], "un'area non misurata", "aree non misurate") if co["non_misurate"] else "",
                         _tp_quanti(co["dati_in_dubbio"], "una con gli abitanti da ricontrollare", "con gli abitanti da ricontrollare")
                         if co["dati_in_dubbio"] else "") if x]
    if fuori:
        resta = "Resta fuori " if co["non_misurate"] + co["dati_in_dubbio"] == 1 else "Restano fuori "
        intro += " " + resta + _tp_elenco(fuori) + "."
    h = '<p class="intro">' + e(intro) + "</p>"
    if c["meno_servite"]:
        h += ('\n      <h2>Le aree meno servite</h2>\n      <p class="spiega">' + e(
            "Fra le dieci aree misurate con la quota più bassa, queste ci restano in almeno " + _it(p["stabilita_min"])
            + " delle " + _it(p["varianti"]) + " combinazioni di distanza e frequenza che abbiamo provato") + "</p>"
            + '\n      <ol class="cl-lista">' + "".join(_tp_riga_lista(r, "meno-servite", [_tp_nota_treno(d["aree"][r["codice"]])])
                                                    for r in c["meno_servite"]) + "</ol>")
    if c["al_limite"]:
        h += ('\n      <h3 class="al-limite">Al limite</h3>\n      <p class="spiega">' + e(
            "Sono fra le dieci con le soglie di base, ma escono dalla lista in alcune delle altre combinazioni: basta"
            " spostare di poco la distanza o la frequenza perché il loro numero cambi molto") + "</p>"
            + '\n      <ol class="cl-lista piccola">' + "".join(_tp_riga_lista(r, "al-limite", [
                "Fra le dieci in " + _it(r["varianti"]) + " combinazioni su " + _it(p["varianti"]),
                _tp_nota_treno(d["aree"][r["codice"]])]) for r in c["al_limite"]) + "</ol>")
    if c["non_misurate"]:
        h += ('\n      <h2 class="seconda">Le aree non misurate</h2>\n      <p class="spiega">' + e(
            "Qui almeno " + _tp_art("il", _tp_pct(p["quota_residenti_treno"])) + " dei residenti abita entro "
            + _it(p["raggio_ferro_m"]) + " metri da una stazione di treni regionali che non pubblicano gli orari in un"
            " formato aperto. La misura non vede quei treni, quindi per queste aree non diamo un numero") + "</p>"
            + '\n      <ol class="cl-lista">' + "".join(_tp_riga_lista(r, "non-misurate", ["Stazioni: " + "; ".join(
                x["stazione"] + " (" + ", ".join(x["linee"]) + ")" for x in r["treni_senza_orari"])])
                for r in c["non_misurate"]) + "</ol>")
    return h


def _tp_metodo(d):
    # I paragrafi di "Come si misura", dai parametri e dai conteggi del file.
    e = html_escape
    p, r = d["parametri"], d["roma"]
    fa = p["fascia"]
    ordine = _tp_ordine(d)
    sup = sorted((t for t in d["tipi"] if t not in p["tipi_ferro"]), key=ordine)
    ferro = sorted((t for t in d["tipi"] if t in p["tipi_ferro"]), key=ordine)
    pas = _tp_numero(p["passaggi_min"])
    dei = {"metro": "della metro", "treno": "dei treni", "tram": "del tram"}
    par = []
    uno = ('Usiamo gli stessi esagoni della <a href="/15-minuti">pagina dei 15 minuti</a>, con gli abitanti stimati. '
           + e("Un esagono conta come servito se il punto dove abita la sua gente sta entro " + _it(p["raggio_superficie_m"])
               + " metri in linea d'aria da una fermata di " + _tp_elenco([TP_NOMI_TIPO.get(t, t) for t in sup], "o")
               + " con almeno " + pas + " passaggi all'ora fra le " + str(fa[0]) + " e le " + str(fa[1])
               + ", sommando le linee della fermata."))
    if ferro:
        uno += e(" Conta anche una stazione " + _tp_elenco([TP_DELLA.get(t, "di " + t) for t in ferro], "o") + " entro "
                 + _it(p["raggio_ferro_m"]) + " metri, con almeno " + pas + " passaggi all'ora.")
        assenti = _tp_ferro_assenti(d)
        if assenti:
            sogg = {"treno": "i treni", "metro": "la metro"}
            plur = len(assenti) > 1 or assenti[0] == "treno"
            uno += e(" Oggi nessuna stazione " + _tp_elenco([dei.get(t, "di " + t) for t in assenti]) + " arriva a " + pas
                     + " passaggi all'ora in un verso, quindi " + _tp_elenco([sogg.get(t, t) for t in assenti])
                     + (" non aggiungono" if plur else " non aggiunge") + " nessuno al numero.")
    par.append(uno)
    altra = _tp_art("il", _tp_pct1(r["quota_stazioni_altra_regola"]))
    if p["stazioni_per_verso"]:
        par.append(e("Per le stazioni contiamo una direzione alla volta: una stazione conta se in almeno una direzione"
                     " passano " + pas + " treni all'ora. Sommando le due direzioni la quota di Roma sarebbe " + altra
                     + ". Per le fermate di superficie invece sommiamo tutte le linee che ci passano."))
    else:
        par.append(e("Per le stazioni sommiamo le due direzioni. Contando una direzione alla volta la quota di Roma"
                     " sarebbe " + altra + "."))
    fonti = "dai dati aperti" if _tp_dati_aperti(d) else "dai dati pubblicati dalle aziende di trasporto"
    par.append(e("Gli orari sono quelli programmati per " + _tp_data(d["giorno"], True) + ", " + fonti
                 + ", elencati in fondo con le loro licenze. Il calcolo è " + _tp_art("del", _tp_data(d["generato"]))
                 + " e la quota di Roma che ne esce è " + _tp_art("il", _tp_pct1(r["quota"])) + "."))
    sens = sorted(d["sensibilita"], key=lambda x: x["quota"])
    lo, hi = sens[0], sens[-1]
    base = next(x for x in d["sensibilita"] if x["raggio_superficie_m"] == p["raggio_superficie_m"]
                and x["passaggi_min"] == p["passaggi_min"])
    if _tp_pct(lo["quota"]) != _tp_pct(hi["quota"]):
        s = ("Il risultato dipende molto dalle soglie, che cambiano insieme per le fermate e per le stazioni. Con le"
             " fermate entro " + _it(lo["raggio_superficie_m"]) + " metri e almeno " + _tp_numero(lo["passaggi_min"])
             + " passaggi all'ora la quota scende " + _tp_art("al", _tp_pct(lo["quota"])) + "; con "
             + _it(hi["raggio_superficie_m"]) + " metri e " + _tp_numero(hi["passaggi_min"]) + " passaggi sale "
             + _tp_art("al", _tp_pct(hi["quota"])) + ".")
        for riga, verso in ((lo, "meno"), (hi, "piu")):
            for t in ferro:
                n, b = riga["stazioni_sopra_soglia"][t], base["stazioni_sopra_soglia"][t]
                if verso == "meno" and n < b:
                    s += (" Con " + _tp_numero(riga["passaggi_min"]) + " passaggi smettono di contare anche "
                          + _it(b - n) + " stazioni " + dei.get(t, "di " + t) + " su " + _it(b))
                    if _tp_pct(riga["quota_stazioni_base"]) != _tp_pct(riga["quota"]):
                        s += (": tenendo le stazioni a " + pas + " passaggi la quota sarebbe "
                              + _tp_art("il", _tp_pct(riga["quota_stazioni_base"])))
                    s += "."
                elif verso == "piu" and n > b:
                    s += (" Con " + _tp_numero(riga["passaggi_min"]) + " passaggi entrano anche " + _it(n - b) + " stazioni "
                          + dei.get(t, "di " + t) + ".")
        par.append(e(s))
    raggi = sorted(set(x["raggio_superficie_m"] for x in d["sensibilita"]))
    soglie = sorted(set(x["passaggi_min"] for x in d["sensibilita"]))
    tipi_art = _tp_elenco([("le " if TP_TIPI_AREA.get(t, "").endswith("e") else "i ") + TP_TIPI_AREA.get(t, t.lower())
                           for t in p["tipi_classifica"]])
    par.append(e("La mappa e le liste confrontano " + tipi_art + " con almeno " + _it(p["abitanti_min_classifica"])
                 + " abitanti, come la pagina dei 15 minuti. Fra le dieci meno servite, la prima lista tiene solo le aree"
                 " che ci restano in almeno " + _it(p["stabilita_min"]) + " delle " + _it(p["varianti"])
                 + " combinazioni di distanza (" + _tp_elenco([_it(x) for x in raggi]) + " metri) e frequenza ("
                 + _tp_elenco([_tp_numero(x) for x in soglie]) + " passaggi all'ora); le altre sono al limite. Nelle"
                 " liste le persone sono arrotondate al centinaio."))
    return "\n    ".join("<p>" + x + "</p>" for x in par)


def _tp_tabella(d, aree_js):
    # L'alternativa testuale alla mappetta: tutte le aree del confronto, per nome. Fuori quelle con
    # gli abitanti da ricontrollare, che non si nominano in nessuna lista.
    righe = []
    for cod, q, stato in d["classifica"]["ammesse"]:
        if stato == "dati_in_dubbio":
            continue
        nome, muni = aree_js[cod][0], aree_js[cod][1]
        dato = "non misurata" if stato == "non_misurata" else _tp_pct(q)
        righe.append((nome, '<tr><th scope="row"><a href="/#' + html_escape(cod, quote=True) + '">' + html_escape(nome)
                      + '</a></th><td>' + html_escape(muni) + '</td><td class="n">' + html_escape(dato) + "</td></tr>"))
    righe.sort(key=lambda x: x[0].lower())
    return "".join(r for _, r in righe)


def _tp_linee_json():
    try:
        return json.loads((TPL_SRC / "linee.json").read_text(encoding="utf-8"))["l"]
    except (OSError, KeyError, TypeError, ValueError):
        return []


def _tp_manifest_feed():
    try:
        f = json.loads((TPL_SRC / "manifest.json").read_text(encoding="utf-8")).get("feed", {})
        return f if isinstance(f, dict) else {}
    except (OSError, ValueError):
        return {}


def _tp_linee_ferme(d, linee):
    # Linee su ferro e tram ferme nel giorno misurato: in linee.json hanno "dal" (prima corsa) dopo quel
    # giorno. Per ognuna, gli autobus con corse il cui nome comincia col suo ("3L", "3NAV" per il tram 3).
    per, bus = {}, [l for l in linee if isinstance(l, dict) and l.get("t") == "bus" and l.get("k")]
    for l in linee:
        if isinstance(l, dict) and l.get("t") in ("tram", "metro", "treno") and _tpl_data(l.get("dal")) and l["dal"] > d["giorno"]:
            per.setdefault((l["t"], l["dal"]), []).append(str(l.get("id", "")))
    out = []
    for (t, dal), ids in sorted(per.items()):
        ids = sorted(ids, key=lambda s: (len(s), s))
        sost = sorted(set(str(b["id"]) for b in bus for i in ids if re.match(re.escape(i) + r"[A-Za-z]+$", str(b.get("id", "")))),
                      key=lambda s: (int(re.match(r"\d*", s).group(0) or 0), s))
        out.append((t, dal, ids, sost))
    return out


def _tp_limiti(d):
    # Le voci di "Cosa non misura" che dipendono dai dati.
    p = d["parametri"]
    voci = []
    linee = _tp_linee_json()
    man = _tp_manifest_feed()
    giorno = _tp_maiuscola(_tp_data(d["giorno"], True))
    for t, dal, ids, sost in _tp_linee_ferme(d, linee):
        nome = {"tram": "del tram", "metro": "della metro", "treno": "dei treni"}[t]
        v = (giorno + " le linee " + nome + " " + _tp_elenco(ids) + " non avevano corse e riprendono dal " + _tp_data(dal)
             + ": il conto non le vede, mentre conta gli autobus che quel giorno passavano")
        if sost:
            v += ", compresi quelli che portano il loro numero (" + _tp_elenco(sost) + ")"
        voci.append(v)
    for x in d["avvisi_pagina"]["feed_non_ok"]:
        nome_feed = (man.get(x["feed"]) or {}).get("nome") or x["feed"]
        voci.append("Per " + str(nome_feed) + " il giorno misurato non ha orari nei dati: le sue linee non entrano nel conto")
    if any(a["stato"] == "non_misurata" for a in d["aree"].values()):
        senza = sorted(set(s for a in d["aree"].values() for x in a.get("treni_senza_orari", []) for s in x["linee"]),
                       key=lambda s: (s.rstrip("0123456789"), len(s), s))
        voci.append("I treni " + _tp_elenco(senza) + " non entrano nel conto, perché i loro orari non sono pubblicati in un"
                    " formato aperto. Le aree dove almeno " + _tp_art("il", _tp_pct(p["quota_residenti_treno"]))
                    + " dei residenti abita entro " + _it(p["raggio_ferro_m"]) + " metri da una loro stazione, e la misura"
                    " trova meno " + _tp_art("del", _tp_pct(p["soglia_non_misurata"])) + " di residenti serviti, sono"
                    " indicate come non misurate: forse sono servite e il dato non lo dice")
    n_dubbio = d["classifica"]["conteggi"]["dati_in_dubbio"]
    voci.append("Gli abitanti sono una stima della griglia GHS-POP della Commissione europea, non l'anagrafe"
                + ("" if not n_dubbio else (". Per " + ("un'area" if n_dubbio == 1 else _it(n_dubbio) + " aree")
                                            + " del confronto i numeri sono da ricontrollare: restano fuori dalle liste e"
                                            " la pagina non dà la loro quota")))
    fuori = d["avvisi_pagina"]["abitanti_fuori_aree"]
    if fuori:
        voci.append("Circa " + _tp_persone(fuori) + " residenti stimati abitano dove i confini semplificati delle aree non"
                    " arrivano: contano nel numero di Roma ma in nessuna area")
    if "roma" in d["feed"]:
        voci.append("Non è un dato ufficiale: è una nostra rielaborazione. Roma Servizi per la Mobilità avverte che i suoi"
                    " dati servono «esclusivamente a titolo di supporto al viaggio» e che la loro rappresentazione «in forma"
                    " aggregata e rielaborata potrebbe risultare fuorviante». Per questo ogni numero della pagina ha"
                    " accanto la sua definizione")
    if d["ripiego"]:
        voci.append("Nella settimana dei dati non c'era un giorno feriale normale: il giorno misurato è il primo disponibile")
    return "".join("<li>" + html_escape(v) + "</li>" for v in voci)


def _tp_date_in_testo(t):
    # Le date AAAA-MM-GG dentro i testi delle fonti, scritte per chi legge ("2 novembre 2026").
    return re.sub(r"\b(\d{4}-\d{2}-\d{2})\b", lambda m: _tp_data(m.group(1)) if _tpl_data(m.group(1)) else m.group(1), t)


# Note sulle licenze dei feed, quando la dichiarazione della fonte non basta (dalla ricerca sulle fonti).
TP_LICENZA_NOTA = {("roma", "CC BY-SA 4.0"): ("CC BY-SA", " (versione non indicata dalla fonte, trattata come 4.0)")}
# Campi del manifest con la pagina https della fonte, in ordine di preferenza (il link al file solo se https).
TP_CAMPI_PAGINA = ("pagina", "pagina_fonte", "url_pagina")
_RE_HTTPS = re.compile(r"^https://[^\s\"'<>]+$")


def _tp_fonti(d):
    e = html_escape
    man = _tp_manifest_feed()
    # Cosa porta ogni feed, dai tipi delle sue linee in linee.json: "Autobus, tram e metro", "Treni".
    tipi_feed = {}
    for l in _tp_linee_json():
        if isinstance(l, dict):
            tipi_feed.setdefault(l.get("fo"), set()).add(l.get("t"))
    plurale = {"metro": "metro", "tram": "tram", "bus": "autobus", "cotral": "autobus Cotral", "treno": "treni"}
    voci = []
    for nome, f in d["feed"].items():
        m = man.get(nome) if isinstance(man.get(nome), dict) else {}
        tipi = [t for t in TP_NOMI_TIPO if t in tipi_feed.get(nome, ())]
        etichetta = e(_tp_maiuscola(_tp_elenco([plurale[t] for t in tipi])) + ": ") if tipi else ""
        lic = TP_LICENZE.get(f["licenza"])
        if lic:
            testo_lic, nota = TP_LICENZA_NOTA.get((nome, f["licenza"]), (f["licenza"], ""))
            fonte = re.sub(r"^Fonte:\s*", "", f["fonte"].strip()).rstrip(".")
            fonte = re.sub(r",?\s*" + re.escape(f["licenza"]) + r"\s*$", "", fonte)     # la licenza la scriviamo noi
            testo = (etichetta + e(_tp_date_in_testo(fonte)) + ', licenza <a href="' + lic + '" target="_blank" rel="noopener">'
                     + e(testo_lic) + "</a>" + e(nota))
        else:
            chi = str(m.get("nome") or nome).split(",")[0].strip()
            testo = etichetta + e("dati pubblicati da " + chi + ", licenza " + f["licenza"])
        testo += e(". Dati " + _tp_art("del", _tp_data(f["data"])))
        url = m.get("url")
        pagina = next((m[k] for k in TP_CAMPI_PAGINA if isinstance(m.get(k), str) and _RE_HTTPS.match(m[k])), None)
        if isinstance(url, str) and _RE_HTTPS.match(url):
            testo += ' (<a href="' + e(url, quote=True) + '" rel="noopener">file dei dati</a>)'
        elif pagina:
            testo += ' (<a href="' + e(pagina, quote=True) + '" target="_blank" rel="noopener">pagina della fonte</a>)'
        voci.append(testo)
    # Abitanti: la griglia GHS-POP; OpenStreetMap entra per gli esagoni (copertura.json), non per gli abitanti.
    parti = [x.strip() for x in d["fonti"]["abitanti"].split(";") if x.strip()]
    ghs = [re.sub(r"^abitanti\s+", "", x) for x in parti if "GHS" in x]
    altre = [x for x in parti if "GHS" not in x]
    if ghs:
        voci.append(e("Abitanti: " + "; ".join(ghs)))
        if altre:
            voci.append(e("Esagoni e punto di misura: quelli della pagina dei 15 minuti (copertura.json), "
                          + "; ".join(altre)))
    else:
        voci.append(e("Abitanti: " + d["fonti"]["abitanti"]))
    voci.append(e("Stazioni dei treni: " + _tp_date_in_testo(d["fonti"]["ferrovie"])))
    voci.append(e("Confini delle aree: " + _tp_date_in_testo(d["fonti"]["aree"])))
    return "".join("<li>" + v + "</li>" for v in voci)


def costruisci_pagina_trasporti(produzione=False, indice=None):
    # La pagina /trasporti (dist/trasporti/index.html), solo con l'indice (copia_indice_trasporti):
    # senza, una pagina di un build precedente si toglie. Passa dal gate come le sorelle.
    cartella = TRASPORTI_OUT.parent
    if cartella.is_dir():
        for resto in cartella.iterdir():
            if resto.is_file():
                resto.unlink()
    if OG_TP_OUT.exists():
        OG_TP_OUT.unlink()
    if not indice:
        if cartella.is_dir() and not any(cartella.iterdir()):
            cartella.rmdir()
        return
    d = indice["dati"]
    template = leggi_input_obbligatorio(TRASPORTI_TEMPLATE_PATH)
    for m in (MARKER_FONTS_CSS, MARKER_TRACCIA_JS, MARKER_STATISTICHE_TAG) + MARKER_TP_PAGINA:
        n = template.count(m)
        if n != 1:
            raise SystemExit("Errore: marker " + m + " atteso esattamente 1 volta, trovato " + str(n)
                             + " nel template della pagina dei trasporti.")
    try:
        municipi = whitelist_feature_collection(json.loads(leggi_input_obbligatorio(MUNICIPI_PATH)), MUNICIPI_PROPERTIES_WHITELIST)
        svg, aree_js = _tp_svg(d, _tp_quartieri(), municipi)
        numeri = numeri_pagina_trasporti(d)
        blocchi = {"<!--<<TP_TESTATA>>-->": _tp_testata(d), "<!--<<TP_AVVERTENZA>>-->": _tp_avvertenza(d),
                   "<!--<<TP_CLASSIFICA>>-->": _tp_classifica(d), "<!--<<TP_METODO>>-->": _tp_metodo(d),
                   "<!--<<TP_LIMITI>>-->": _tp_limiti(d), "<!--<<TP_FONTI>>-->": _tp_fonti(d)}
    except (KeyError, TypeError, ValueError, StopIteration, json.JSONDecodeError) as exc:
        raise SystemExit("Errore: pagina dei trasporti non costruita (" + repr(exc) + ").")
    og = "og-trasporti.png" if OG_TP_SRC.exists() else "og.png"
    numeri["OG_IMMAGINE"] = "https://romaquartieri.it/" + og
    output = senza_noindex(template) if produzione else template
    output = applica_statistiche(output)
    output = output.replace(MARKER_FONTS_CSS, costruisci_fonts_css())
    output = output.replace(MARKER_TRACCIA_JS, escava_chiusura_script(leggi_input_obbligatorio(TRACCIA_JS_PATH)))
    output = output.replace("<!--<<TP_MAPPA>>-->", svg)
    output = output.replace("<!--<<TP_LEGENDA>>-->", _tp_legenda())
    for m, html in blocchi.items():
        output = output.replace(m, html)
    output = output.replace("<!--<<TP_TUTTE>>-->", _tp_tabella(d, aree_js))
    output = output.replace("/*<<TP_AREE>>*/", dump_json_sicuro(aree_js))
    for nome, valore in numeri.items():
        output = output.replace("@@" + nome + "@@", html_escape(valore))
    if "@@" in output:
        raise SystemExit("Errore: segnaposto non sostituiti nella pagina dei trasporti: "
                         + ", ".join(sorted(set(re.findall(r"@@[A-Z0-9_]+@@", output)))))
    cartella.mkdir(parents=True, exist_ok=True)
    TRASPORTI_OUT.write_text(output, encoding="utf-8")
    if check_zero_footprint(TRASPORTI_OUT) != 0:
        TRASPORTI_OUT.unlink()
        raise SystemExit("Errore: il gate zero-footprint ha trovato footprint nella pagina dei trasporti ("
                         + str(TRASPORTI_OUT) + "). Pagina tolta, build FALLITA.")
    if OG_TP_SRC.exists():
        shutil.copyfile(OG_TP_SRC, OG_TP_OUT)
    print("Pagina dei trasporti: scritta " + str(TRASPORTI_OUT) + " (" + str(len(output)) + " caratteri), gate OK.")


def main(argv=None):
    argomenti = sys.argv[1:] if argv is None else argv
    produzione = "--produzione" in argomenti
    senza_bici = "--senza-bici" in argomenti
    print("Mappa Quartieri di Roma 2026: avvio build" + (" di produzione." if produzione else "."))

    # Le due pagine di un build precedente (magari in un'altra modalita') non devono restare
    # in dist/ se questo build si ferma prima di riscriverle.
    for vecchia in (OUTPUT_PATH, QUINDICI_OUT, CICLABILI_PAGINA_OUT, TRASPORTI_OUT):
        if vecchia.exists():
            vecchia.unlink()

    template = leggi_input_obbligatorio(TEMPLATE_PATH)
    leaflet_css = leggi_input_obbligatorio(LEAFLET_CSS_PATH)
    leaflet_js = leggi_input_obbligatorio(LEAFLET_JS_PATH)
    quartieri_raw = leggi_input_obbligatorio(QUARTIERI_PATH)
    municipi_raw = leggi_input_obbligatorio(MUNICIPI_PATH)

    try:
        quartieri_geojson = json.loads(quartieri_raw)
    except json.JSONDecodeError as exc:
        raise SystemExit("Errore: " + str(QUARTIERI_PATH) + " non valido (" + str(exc) + ").")
    try:
        municipi_geojson = json.loads(municipi_raw)
    except json.JSONDecodeError as exc:
        raise SystemExit("Errore: " + str(MUNICIPI_PATH) + " non valido (" + str(exc) + ").")

    n_quartieri = len(quartieri_geojson.get("features", []))
    n_municipi = len(municipi_geojson.get("features", []))
    print("Letti " + str(n_quartieri) + " quartieri/rioni/zone funzionali.")
    print("Letti " + str(n_municipi) + " confini di municipio.")

    quartieri_geojson = whitelist_feature_collection(quartieri_geojson, QUARTIERI_PROPERTIES_WHITELIST)
    quartieri_geojson = normalizza_denominazioni(quartieri_geojson)
    municipi_geojson = whitelist_feature_collection(municipi_geojson, MUNICIPI_PROPERTIES_WHITELIST)
    print("Properties ricostruite con whitelist.")

    urbe_logo = data_uri_png(URBE_LOGO_PATH)
    icone_servizi = costruisci_icone_servizi()
    municipi_cifre = costruisci_municipi_cifre()
    print("Il municipio in cifre: 15 municipi, link a " + SITO_CONTI["url"] + ".")
    print("Icone servizi: " + str(len(icone_servizi)) + " categorie inlinate.")

    # Prima i dati a parte (gate compreso), poi il bundle: index.html porta l'hash di
    # ciascun gruppo di file e chiede ?v=<hash>, cosi' la cache lunga non serve mai
    # un file vecchio.
    versioni = {
        "strade": copia_strade(),
        "servizi": copia_servizi(),
        "rete": copia_rete(produzione),
        "bici": copia_rete_bici(produzione, senza_bici),
        "ciclabili": copia_ciclabili(),
        "biciplan": copia_biciplan(),
        "acqua": copia_acqua(),
        "caldo": copia_caldo(quartieri_geojson),
        "tpl": None,
        "tplOrari": False,
        "vivo": copia_vivo(),
        "ps": copia_pronto_soccorso(),   # dopo copia_vivo(), che svuota dist/api/
        "indice": None,
        "copertura": None,
        **copia_vista_3d(),   # "3d" (modulo) e "maplibre"
    }
    # tpl: un hash solo per rete.json, manifest.json e i file per linea (tutti con ?v=<tpl>); tplOrari
    # dice se manifest e file per linea sono usciti (stessa generazione di rete.json).
    versioni["tpl"], versioni["tplOrari"] = copia_tpl()
    # La copertura si copia sempre (la pagina dei 15 minuti la legge); nella mappa il suo hash
    # entra solo con COPERTURA_NEL_RILASCIO, altrimenti la 2D non carica lo strato.
    versione_copertura = copia_copertura(produzione)
    if COPERTURA_NEL_RILASCIO:
        versioni["copertura"] = versione_copertura
    # Trasporti per area (vista Copertura, riga nella scheda, pagina /trasporti): con la lente e l'interruttore.
    indice_tp = copia_indice_trasporti(versioni["tpl"])
    if indice_tp:
        versioni["indice"] = indice_tp["versione"]
    copia_antenne(produzione, municipi_geojson, icone_servizi, urbe_logo, versioni["servizi"])
    scrivi_vercel_json(produzione, trasporti=bool(indice_tp))
    copia_licenze_e_og()

    for marker in (MARKER_FONTS_CSS, MARKER_LEAFLET_CSS, MARKER_LEAFLET_JS, MARKER_QUARTIERI,
                   MARKER_MUNICIPI, MARKER_ROMA_CONTORNO, MARKER_MUNICIPI_CIFRE, MARKER_URBE_LOGO, MARKER_ICONE_SERVIZI, MARKER_VERSIONI,
                   MARKER_VISTA3D_CSS, MARKER_VISTA3D_JS, MARKER_INTRO_SVG, MARKER_STATISTICHE_TAG, MARKER_TRACCIA_JS,
                   MARKER_STATISTICHE_LINK, MARKER_STATISTICHE_LINK_FINE, MARKER_STATISTICHE_URL):
        occorrenze = template.count(marker)
        if occorrenze != 1:
            raise SystemExit(
                "Errore: marker " + marker + " atteso esattamente 1 volta, trovato "
                + str(occorrenze) + " nel template."
            )

    output = senza_noindex(template) if produzione else template
    output = applica_statistiche(output)
    print("Statistiche: " + ("accese (" + STATISTICHE_HOST + ", solo su " + STATISTICHE_DOMINI + ")" if statistiche_id() else "spente (manca l'ID del sito)")
          + ", link pubblico " + ("nel pannello." if statistiche_link() else "assente."))
    output = output.replace(MARKER_TRACCIA_JS, escava_chiusura_script(leggi_input_obbligatorio(TRACCIA_JS_PATH)))
    output = output.replace(MARKER_FONTS_CSS, costruisci_fonts_css())
    output = output.replace(MARKER_LEAFLET_CSS, leaflet_css)
    output = output.replace(MARKER_LEAFLET_JS, escava_chiusura_script(leaflet_js))
    output = output.replace(MARKER_QUARTIERI, dump_json_sicuro(compatta_feature_collection(quartieri_geojson)))
    output = output.replace(MARKER_MUNICIPI, dump_json_sicuro(municipi_geojson))
    output = output.replace(MARKER_ROMA_CONTORNO, dump_json_sicuro(
        [[list(p) for p in a] + [list(a[0])] for a in contorno_unione(municipi_geojson)]))
    output = output.replace(MARKER_MUNICIPI_CIFRE, dump_json_sicuro(municipi_cifre))
    output = output.replace(MARKER_URBE_LOGO, urbe_logo)
    output = output.replace(MARKER_INTRO_SVG, costruisci_intro_svg(municipi_geojson))
    output = output.replace(MARKER_ICONE_SERVIZI, dump_json_sicuro(icone_servizi))
    output = output.replace(MARKER_VERSIONI, dump_json_sicuro(versioni))
    # l'origine remota dei trasporti: solo con la copia nel sito (e' il ripiego), "" se spenta
    remoto = tpl_remoto_build(produzione) if versioni["tpl"] else ""
    output = applica_tpl_remoto(output, remoto)
    if remoto and MARKER_TPL_REMOTO in template:
        print("Trasporti: origine remota " + remoto + " (con ripiego sulla copia nel sito).")
    output = output.replace(MARKER_VISTA3D_CSS, leggi_input_obbligatorio(VISTA3D_SRC / "aggancio.css"))
    output = output.replace(MARKER_VISTA3D_JS, escava_chiusura_script(leggi_input_obbligatorio(VISTA3D_SRC / "aggancio.js")))

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(output, encoding="utf-8")
    print("Scritto " + str(OUTPUT_PATH) + " (" + str(len(output)) + " caratteri).")

    esito_gate = check_zero_footprint(OUTPUT_PATH)
    if esito_gate != 0:
        raise SystemExit(
            "Errore: il gate zero-footprint ha trovato footprint nel bundle "
            "(" + str(OUTPUT_PATH) + "). Build FALLITA, output NON pubblicabile."
        )
    print("Gate zero-footprint: OK, nessun footprint nel bundle.")
    costruisci_pagina_15_minuti(produzione, versione_copertura)
    costruisci_pagina_ciclabili(produzione, versioni["biciplan"])
    costruisci_pagina_trasporti(produzione, indice_tp)
    print("Build completata.")


if __name__ == "__main__":
    main()
