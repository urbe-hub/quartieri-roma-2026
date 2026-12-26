#!/usr/bin/env python3
"""
Dati della lente "Trasporti": i feed GTFS statici dei trasporti di Roma (fermate, linee, percorsi e
orari), ridotti in file compatti per la mappa. Formato versione 2, il contratto e' data/tpl/FORMATO.md.

Feed (in quest'ordine): roma (Roma Servizi per la Mobilita': bus, tram, metro; CC BY-SA 4.0), cotral
(autobus regionali Cotral, solo il tratto dentro Roma), cotral-ferro (Metromare e Roma-Viterbo, dal GTFS
ferroviario di Cotral). I due di Cotral non hanno una licenza dichiarata: chi pubblica puo' generare i
dati senza, con --feed roma.

Uso:
    python3 prepara_gtfs.py <cartella-grezzi> [--feed roma,cotral,cotral-ferro] [--scarica]
                            [--data AAAA-MM-GG] [--out <cartella>]

La cartella dei grezzi arriva solo da riga di comando e ha una sottocartella per feed (roma/, cotral/,
cotral-ferro/), ciascuna col feed come zip (letto in streaming, senza scompattarlo), come .txt o in
feed/. Con un solo feed puo' essere direttamente la cartella di quel feed. Con --scarica ogni feed
scelto si scarica dal suo URL ufficiale nella sua sottocartella (Cotral solo in http). --feed sceglie
quali feed leggere (default: quelli presenti nella cartella dei grezzi; con --scarica tutti);
l'uscita contiene solo quelli. Un feed che non e' il primo e che manca, non ha date con orari nella
finestra (Cotral scaduto), scarta troppe corse o non passa una sua verifica bloccante si salta per
intero, con un avviso e una riga in manifest.saltati; il primo no (lo script si ferma).
Codice d'uscita: 0 tutto bene; 3 file scritti e pubblicabili ma con almeno un feed saltato; 1 (o un
messaggio) niente scritto, restano i file di prima.

Scrive (in data/tpl/, o in --out), e tocca solo questi file:
- manifest.json     versione, generazione, feed, le 8 date, giorno delle frequenze, conteggi, pesi
- linee.json        le linee, con corse per data, frequenze per fascia e geometria per direzione
- fermate.json      le fermate: nome, posizione, linee, maschera dei tipi, passaggi all'ora per fascia
- linee/<id>.json   un file per linea: percorsi e orari, un blocco per ogni orario diverso, e quale
                    blocco vale in ogni data della finestra
Scrive prima in una cartella di appoggio dentro l'uscita, fa le verifiche bloccanti e solo se passano
sostituisce i file di prima: se una verifica fallisce restano quelli.

Orari per data vera: le date di servizio da ieri a oggi+6 (8 date) rispetto alla data di riferimento
(--data, default oggi a Roma). Ieri serve alle corse dopo mezzanotte. Una data assente dal feed, o
"stub" (meno del 35% delle corse della data piu' ricca dello stesso tipo nel feed: le date in testa al
feed di Roma hanno un servizio di prova), non ha orari e si marca nel manifest.

Come si leggono gli orari: il feed da' l'orario vero solo ai timepoint (timepoint=1, circa il 10%
delle righe); gli altri sono interpolati linearmente sulla shape_dist_traveled. Il file di linea
tiene solo i timepoint (partenza e minuti fra un timepoint e il successivo, arrotondati al minuto
sugli orari assoluti) e i metri cumulati: l'orario di una fermata e' l'interpolazione lineare sui
metri fra i due timepoint che la contengono (ricostruisci_orari). Le corse senza timepoint e senza
metri (BIS, SAP, Tuscia) hanno ogni fermata come timepoint, con metri in linea d'aria.

Frequenze: giorno di riferimento il primo martedi'-giovedi' non festivo della finestra con orari in
tutti i feed (festivi: quelli nazionali, il 29 giugno e il lunedi' di Pasqua); fasce 7-10, 10-16,
16-20, 20-24 sull'orario mostrato (al minuto) del giorno di servizio.

Notti scritte due volte (il feed di Roma scrive la notte come coda 24:xx-31:xx di D-1 e come mattino
00:xx-07:xx di D): resta sempre la copia di D; dalla coda di D-1 si tolgono, fermata per fermata, i
passaggi che D ha gia' entro 2 minuti (pulisci_notti, abbina_coda).

Verifiche bloccanti: (1) confronto per giorno di calendario, a livello di fermata e minuto, fra i
passaggi del feed grezzo (raccolti prima di ogni scarto, classe Grezzo) e quelli dei file letti secondo
FORMATO.md: zero persi, zero in piu', un minuto di scarto ammesso, doppi del feed contati a parte
(verifica_calendario); (2) dai file scritti, riletti da disco, si ricostruisce l'orario di ogni fermata
di ogni corsa di ognuna delle 8 date e lo si confronta con stop_times: entro 60 s in almeno il 99,5%
dei casi, data per data; (3) le corse del feed in ogni data tornano tutte (nei file o fra gli scarti
contati); (4) le frequenze ricalcolate dai file di linea coincidono con quelle di linee.json e
fermate.json, e quelle dal feed grezzo stanno entro lo 0,5% per fascia; (5) corse scartate per orari o
righe rotte sotto la soglia; (6) ogni file sotto i 2 MB; (7) per i feed con confine (Cotral): ogni
percorso ha almeno due fermate e nessuna fermata sta fuori da Roma. Le verifiche per feed saltano il
feed che non le passa (non il primo).

Piu' feed: un adattatore per feed (classe Adattatore, registrata con registra()). Il punto di
estensione e' descritto sopra la classe Adattatore.
"""

import argparse
import bisect
import csv
import datetime
import gzip
import io
import json
import math
import os
import re
import shutil
import statistics
import sys
import time
import unicodedata
import urllib.request
import zipfile
from array import array
from collections import Counter, defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # anche con python3 -I

try:  # le due funzioni vivono negli script OSM, che hanno bisogno di pyosmium
    from prepara_rete_bici import comprimi
    from prepara_rete_pedonale import semplifica
except ImportError:  # senza pyosmium: stesse due funzioni, copiate
    def comprimi(punti):
        q = [(round(lat * 1e5), round(lon * 1e5)) for lat, lon in punti]
        flat = [q[0][0], q[0][1]]
        for i in range(1, len(q)):
            flat += [q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]]
        return flat

    def semplifica(punti, tolleranza_m=2.5):
        if len(punti) < 3:
            return punti
        kx = 111320 * math.cos(math.radians(punti[0][0]))
        ky = 110540
        xy = [(p[1] * kx, p[0] * ky) for p in punti]
        tenere = [False] * len(punti)
        tenere[0] = tenere[-1] = True
        pila = [(0, len(punti) - 1)]
        while pila:
            i, j = pila.pop()
            ax, ay = xy[i]
            dx, dy = xy[j][0] - ax, xy[j][1] - ay
            l2 = dx * dx + dy * dy
            dmax, kmax = -1, -1
            for k in range(i + 1, j):
                px, py = xy[k]
                if l2 == 0:
                    d = math.hypot(px - ax, py - ay)
                else:
                    t = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / l2))
                    d = math.hypot(px - ax - t * dx, py - ay - t * dy)
                if d > dmax:
                    dmax, kmax = d, k
            if dmax > tolleranza_m:
                tenere[kmax] = True
                pila.append((i, kmax))
                pila.append((kmax, j))
        return [p for p, t in zip(punti, tenere) if t]


BASE = Path(__file__).resolve().parent
OUT_PREDEFINITA = BASE / "data" / "tpl"
FORMATO = 2
FINESTRA = range(-1, 7)     # da ieri a oggi+6 rispetto alla data di riferimento: 8 date
FASCE = ((7, 10), (10, 16), (16, 20), (20, 24))  # ore, sul giorno di servizio
SOGLIA_STUB = 0.35          # sotto questa quota delle corse della data piu' ricca dello stesso tipo: data stub
TOLLERANZA_DOPPIO_S = 120   # scarto massimo fra una corsa e la sua copia 24 ore dopo
TOLLERANZA_GEOMETRIA_M = 6  # semplificazione dei percorsi
SOGLIA_RICOSTRUZIONE = 0.995
ERRORE_MAX_S = 60
TOLLERANZA_FREQUENZE = 0.005  # frequenze dai file contro il feed grezzo, per fascia su tutta la rete
PESO_MAX_FILE = 2 * 1024 * 1024
TIPI_LINEA = ("metro", "tram", "bus", "cotral", "treno")  # in quest'ordine in linee.json
ORDINE_TIPI = {t: i for i, t in enumerate(TIPI_LINEA)}
MASCHERA_TIPO = {"metro": 1, "tram": 2, "bus": 4, "cotral": 16, "treno": 32}
MASCHERA_NOTTURNA = 8
ID_SICURO = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]*$")  # id di linea: sta in un nome di file e in un hash
APPOGGIO = ".prepara_gtfs-nuovo"  # cartella di appoggio dentro l'uscita, tolta a fine giro

# ---------------------------------------------------------------- nomi


SIGLE = {
    "FS", "MA", "MB", "MC", "MB1", "FL", "RL", "RV", "H", "LM", "PSG", "EUR", "ASL", "CNR",
    "ATAC", "GRA", "SS", "INPS", "ITC", "RAI", "FL1", "FL2", "FL3", "FL4", "FL5", "FL6", "FL7",
    "FL8", "FL9",
}
MINUSCOLE = {
    "di", "del", "della", "dei", "delle", "degli", "dello", "da", "dal", "dalla", "dai", "in",
    "al", "alla", "ai", "e", "ed", "con", "per", "su", "sul", "sulla", "tra", "fra",
}  # niente articoli: "La Storta", "Le Rughe" sono nomi propri
ELISIONI_MINUSCOLE = {"d", "dell", "dall", "all", "nell", "sull", "coll"}
SENZA_ACCENTO = {"de", "po", "ne", "ce", "che", "e"}
ESPANSIONI = {"LGT": "Lungotevere", "STAZ.NE": "Stazione", "STAZ.": "Stazione", "STAZ": "Stazione"}
ACCENTATE = {"a": "à", "e": "è", "i": "ì", "o": "ò", "u": "ù"}
SUFFISSI_ABBREVIAZIONE = {"le", "za", "go", "so", "ne", "lo", "lli", "llo", "lla", "ta", "da", "na"}
NUMERO_ROMANO = re.compile(r"^[ivx]{2,}$")
PAROLA = re.compile(r"[^\s/()\-,]+")


def _capitalizza(parola):
    return parola[:1].upper() + parola[1:]


def _parola_con_punti(w):
    """Parola con punti (V.LE, S.CALLISTO, G.R.A., STAZ.NE), gia' in minuscolo."""
    pezzi = re.findall(r"[^.]+\.?|\.", w)
    if all(len(p.rstrip(".")) == 1 and p.endswith(".") for p in pezzi):
        return "".join(p.upper() for p in pezzi)  # sigle di iniziali: G.R.A., G.B.
    out = []
    for i, p in enumerate(pezzi):
        lettere = p.rstrip(".")
        if i == 0:
            out.append(_capitalizza(p))
            continue
        prec = pezzi[i - 1]
        if prec.endswith(".") and len(lettere) > 3 and not out[-1].endswith(" "):
            out.append(" " + _capitalizza(p))  # S.CALLISTO -> S. Callisto
        elif prec.endswith(".") and len(prec.rstrip(".")) == 1 and lettere not in SUFFISSI_ABBREVIAZIONE:
            out.append(" " + _capitalizza(p))  # E.LOI -> E. Loi
        elif p.endswith(".") and len(lettere) == 1:
            out.append(p.upper())
        else:
            out.append(p)  # P.ZA -> P.za, V.LE -> V.le
    return "".join(out)


def _parola(w, primo):
    """Una parola (senza spazi ne' separatori) gia' in minuscolo, nella forma finale."""
    su = w.upper()
    if su in ESPANSIONI:
        return ESPANSIONI[su]
    if su in SIGLE:
        return su
    if NUMERO_ROMANO.match(w):
        return su
    if "." in w:
        return _parola_con_punti(w)
    if "'" in w:
        sinistra, _, destra = w.partition("'")
        if not destra:  # CITTA' -> Città, con la vocale accentata; DE' resta de'
            if sinistra in SENZA_ACCENTO:
                return (_capitalizza(sinistra) if primo else sinistra) + "'"
            if sinistra[-1:] in ACCENTATE:
                return _capitalizza(sinistra[:-1] + ACCENTATE[sinistra[-1]])
            return _capitalizza(sinistra) + "'"
        if not sinistra:  # '99
            return "'" + destra
        if sinistra in ELISIONI_MINUSCOLE and not primo:
            return sinistra + "'" + _capitalizza(destra)
        return _capitalizza(sinistra) + "'" + _capitalizza(destra)
    if not primo and w in MINUSCOLE:
        return w
    return _capitalizza(w)


def normalizza_nome(nome):
    """Nome di fermata o di capolinea: da MAIUSCOLO a maiuscola iniziale, con sigle, numeri
    romani e preposizioni a posto, apostrofi accentati, spazi puliti."""
    if nome is None:
        return ""
    s = unicodedata.normalize("NFC", str(nome)).strip()
    s = re.sub(r"\s+", " ", s)
    s = re.sub(r"\(\s+", "(", s)
    s = re.sub(r"\s+\)", ")", s)
    s = re.sub(r"\s*/\s*", "/", s)
    s = re.sub(r"(?<=[^\s])\s*-\s+", " - ", s)  # trattino con spazi: " - "
    s = s.lower()
    if not re.search(r"[a-z0-9]", s):
        return ""  # segnaposto del feed ("_")
    out = []
    primo = True
    ultimo = 0
    for m in PAROLA.finditer(s):
        sep = s[ultimo:m.start()]
        out.append(sep)
        if sep.strip(" ") in ("/", "(", "-") or "/" in sep or "(" in sep or sep.strip() == "-":
            primo = True
        out.append(_parola(m.group(0), primo))
        primo = False
        ultimo = m.end()
    out.append(s[ultimo:])
    return "".join(out).strip()


def nome_fermata(fermata, codice):
    """Nome normalizzato; per i segnaposto del feed ("_") "Fermata <palina>"."""
    return normalizza_nome(fermata.get("nome", "")) or f"Fermata {codice}"


def nome_gestore(nome):
    """Ragione sociale del gestore: TROIANI -> Troiani, Atac e ATR Mobility restano."""
    n = re.sub(r"\s+", " ", nome or "").strip()
    if n.isupper() and len(n) > 4:
        return n.capitalize()
    return n


def chiave_naturale(sigla):
    """Ordine naturale del numero di linea: 2, 3, 8, 19, 081, C2, n11."""
    pezzi = re.findall(r"\d+|\D+", sigla)
    return ([(0, int(p), "") if p.isdigit() else (1, 0, p.lower()) for p in pezzi], sigla)



# ---------------------------------------------------------------- date e calendario


def pasqua(anno):
    """Domenica di Pasqua (algoritmo gregoriano)."""
    a = anno % 19
    b, c = divmod(anno, 100)
    d, e = divmod(b, 4)
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    ll = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * ll) // 451
    mese, giorno = divmod(h + ll - 7 * m + 114, 31)
    return datetime.date(anno, mese, giorno + 1)


def festivi(anno):
    """Festivi nazionali italiani, il 29 giugno (Roma) e il lunedi' di Pasqua."""
    fissi = [(1, 1), (6, 1), (25, 4), (1, 5), (2, 6), (29, 6), (15, 8), (1, 11), (8, 12), (25, 12), (26, 12)]
    giorni = {datetime.date(anno, m, g) for g, m in fissi}
    giorni.add(pasqua(anno) + datetime.timedelta(days=1))
    return giorni


def e_festivo(data):
    return data in festivi(data.year)


def tipo_giorno(data):
    """fer (lunedi'-giovedi'), ven, sab o fes: le domeniche e i festivi sono fes, anche quando sono un sabato.
    Serve solo a riconoscere le date stub e le linee festive: gli orari sono per data vera."""
    if data.weekday() == 6 or e_festivo(data):
        return "fes"
    return {5: "sab", 4: "ven"}.get(data.weekday(), "fer")


def finestra(rif):
    """Le 8 date di servizio scritte nei file: da ieri a oggi+6 rispetto alla data di riferimento."""
    return [rif + datetime.timedelta(days=k) for k in FINESTRA]


def stati_date(corse_per_data, date):
    """Stato di ogni data per un feed: "ok", "stub" (servizio di prova: meno di SOGLIA_STUB delle corse
    della data piu' ricca dello stesso tipo di giorno nel feed) o "assente" (nessuna corsa)."""
    massimo = Counter()
    for d, n in corse_per_data.items():
        massimo[tipo_giorno(d)] = max(massimo[tipo_giorno(d)], n)
    stati = {}
    for d in date:
        n = corse_per_data.get(d, 0)
        if n <= 0:
            stati[d] = "assente"
        elif n < SOGLIA_STUB * massimo[tipo_giorno(d)]:
            stati[d] = "stub"
        else:
            stati[d] = "ok"
    return stati


def idoneo_frequenze(d):
    """Un giorno feriale vero: non festivo, e non la Vigilia o San Silvestro (servizio ridotto la sera)."""
    return not e_festivo(d) and (d.month, d.day) not in ((12, 24), (12, 31))


def giorno_frequenze(date, ok):
    """Giorno di riferimento delle frequenze, fra le date della finestra (date: da ieri a oggi+6) con orari in tutti
    i feed (ok): il primo martedi'-giovedi' idoneo da oggi in avanti, ieri solo per ultimo. Ripiego, scritto nel
    manifest: il primo lunedi'-venerdi' idoneo, nello stesso ordine. Altrimenti si ferma."""
    ordine = list(date[1:]) + list(date[:1])
    for d in ordine:
        if d.weekday() in (1, 2, 3) and idoneo_frequenze(d) and d in ok:
            return d, False
    for d in ordine:
        if d.weekday() <= 4 and idoneo_frequenze(d) and d in ok:
            return d, True
    raise SystemExit("Nessun giorno feriale con orari nella finestra: niente giorno di riferimento delle frequenze")


def ora_di_roma(utc=None):
    """Data e ora di Roma senza tzdata: ora legale dall'ultima domenica di marzo all'ultima di ottobre, alle 01:00 UTC."""
    utc = utc or datetime.datetime.now(datetime.timezone.utc)
    utc = utc.astimezone(datetime.timezone.utc).replace(microsecond=0)

    def ultima_domenica(mese):
        d = datetime.datetime(utc.year, mese, 31, 1, 0, tzinfo=datetime.timezone.utc)
        return d - datetime.timedelta(days=(d.weekday() + 1) % 7)

    ore = 2 if ultima_domenica(3) <= utc < ultima_domenica(10) else 1
    return utc.astimezone(datetime.timezone(datetime.timedelta(hours=ore)))


def leggi_calendario(sorgente):
    """service_id -> date di servizio, da calendar.txt (se c'e') e calendar_dates.txt (aggiunte e tolte)."""
    servizio_date = defaultdict(set)
    data = lambda s: datetime.datetime.strptime(s.strip(), "%Y%m%d").date()
    if sorgente.esiste("calendar"):
        nomi = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
        for r in sorgente.righe("calendar"):
            attivi = [r[n].strip() == "1" for n in nomi]
            d, fine = data(r["start_date"]), data(r["end_date"])
            while d <= fine:
                if attivi[d.weekday()]:
                    servizio_date[r["service_id"]].add(d)
                d += datetime.timedelta(days=1)
    tolte = []
    if sorgente.esiste("calendar_dates"):
        for r in sorgente.righe("calendar_dates"):
            tipo = r["exception_type"].strip()
            if tipo == "1":
                servizio_date[r["service_id"]].add(data(r["date"]))
            elif tipo == "2":
                tolte.append((r["service_id"], data(r["date"])))
    for s, d in tolte:
        servizio_date[s].discard(d)
    return servizio_date


# ---------------------------------------------------------------- lettura del feed


class Sorgente:
    """Il feed: cartella con i .txt, sottocartella feed/ o zip. Lo zip si legge in streaming, senza scompattarlo."""

    def __init__(self, cartella, nome_zip=None):
        self.cartella = Path(cartella)
        self.zip = None
        self.dir = None
        if self.cartella.is_file() and self.cartella.suffix == ".zip":
            zips = [self.cartella]
        else:
            for c in (self.cartella, self.cartella / "feed"):
                if (c / "stop_times.txt").exists():
                    self.dir = c
                    break
            zips = []
            if self.dir is None:
                if nome_zip and (self.cartella / nome_zip).exists():
                    zips = [self.cartella / nome_zip]
                else:
                    zips = sorted(self.cartella.glob("*.zip"))
                if not zips:
                    raise SystemExit(f"Nessun feed GTFS in {self.cartella}: servono lo zip, i .txt o feed/ (o --scarica)")
        if zips:
            self.zip = zipfile.ZipFile(zips[0])
            self.nomi = {Path(n).name: n for n in self.zip.namelist()}

    def esiste(self, nome):
        if self.zip:
            return nome + ".txt" in self.nomi
        return (self.dir / (nome + ".txt")).exists()

    def apri(self, nome):
        if self.zip:
            return io.TextIOWrapper(self.zip.open(self.nomi[nome + ".txt"]), encoding="utf-8-sig", newline="")
        return open(self.dir / (nome + ".txt"), encoding="utf-8-sig", newline="")

    def righe(self, nome):
        with self.apri(nome) as f:
            yield from csv.DictReader(f)

    def data(self):
        """Data del feed, cioe' di produzione: l'ultima modifica dei file nello zip (o sul disco).
        Ritorna (data, da dove viene: "zip" o "file")."""
        if self.zip:
            dt = max(datetime.datetime(*i.date_time) for i in self.zip.infolist())
            return dt.date(), "zip"
        mt = max((self.dir / n).stat().st_mtime for n in os.listdir(self.dir) if n.endswith(".txt"))
        # in ora di Roma, non della macchina (su GitHub e' UTC). Nello zip la data e' quella scritta da chi l'ha fatto.
        return ora_di_roma(datetime.datetime.fromtimestamp(mt, datetime.timezone.utc)).date(), "file"


def scarica(url, dest):
    dest = Path(dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    parte = Path(str(dest) + ".part")
    richiesta = urllib.request.Request(url, headers={"User-Agent": "mappa-quartieri-comune/prepara_gtfs"})
    with urllib.request.urlopen(richiesta, timeout=120) as r, open(parte, "wb") as f:
        while True:
            blocco = r.read(1 << 20)
            if not blocco:
                break
            f.write(blocco)
    with zipfile.ZipFile(parte) as z:  # uno zip troncato non sostituisce quello buono
        if z.testzip() is not None:
            raise SystemExit(f"Lo zip scaricato da {url} e' rovinato")
    parte.replace(dest)
    return dest


# ---------------------------------------------------------------- feed: il punto di estensione
#
# Ogni feed GTFS ha un adattatore: una sottoclasse di Adattatore registrata con registra(). Il resto
# dello script (calendario, stop_times, notti doppie, blocchi per data, frequenze, verifiche) e'
# comune. Un adattatore fornisce:
# - nome: chiave del feed (--feed, sottocartella dei grezzi, campo "fo" delle linee, chiave del
#   manifest); url e nome_zip per --scarica; fonte e licenza per il manifest;
# - prefisso: anteposto a ogni id di linea e di fermata del feed. Vuoto solo per il primo feed (roma,
#   per non cambiare gli id gia' in uso negli hash); per gli altri obbligatorio, con un carattere che
#   gli id di Roma non hanno (gli id di Roma sono solo lettere e cifre: per esempio "co-"). Dopo la
#   lettura di tutti i feed lo script controlla che gli id siano unici (anche senza maiuscole) e
#   sicuri in un nome di file (ID_SICURO);
# - linee(sorgente, gestori): le linee del feed e a quale linea va ogni route_id. Piu' route_id
#   possono finire sulla stessa linea (Cotral: le due direzioni di una coppia di capolinea);
# - direzione(trip, route_id): "0" o "1" (default: direction_id);
# - fermate(sorgente): le fermate da tenere (Cotral: solo dentro Roma). Le righe di stop_times verso
#   fermate non tenute si tolgono dalla corsa e si contano; se restano meno di due fermate la corsa
#   e' scartata come "fuori dall'area";
# - taglia(righe): ritocco facoltativo delle righe di una corsa gia' filtrate (default: nessuno);
# - pezzi(righe, fermate): da tutte le righe di una corsa (ordinate, anche verso fermate non tenute) ai
#   pezzi da scrivere, ognuno con la sua destinazione o None (default: un pezzo, le righe verso fermate
#   tenute, destinazione da trip_headsign). Cotral: le sottosequenze contigue dentro Roma, destinazione
#   l'ultima fermata vera della corsa. Una corsa spezzata in n pezzi conta n - 1 "pezzi in piu'" nella parita';
# - titolo_nel_percorso: se True due corse con le stesse fermate ma destinazioni diverse sono percorsi
#   diversi (Cotral: la destinazione e' per corsa, non per linea);
# - forma(punti, fermate): ritocco facoltativo del tracciato di uno shape, con le coordinate delle fermate
#   del percorso (Cotral: tagliato al confine attorno al tratto romano);
# - e_notturna(sigla): se la linea e' notturna (regola delle notti scritte due volte e sottotipo);
# - confine: None, oppure una funzione dentro(lat, lon): con il confine lo script verifica che nessuna
#   fermata scritta del feed stia fuori.


class Adattatore:
    nome = ""
    nome_breve = ""  # da mostrare nella riga di attribuzione (manifest.feed[fo].nome)
    pagina = ""      # pagina ufficiale della fonte, in https (manifest.feed[fo].pagina): la pagina pubblica non linka zip in http
    url = ""
    nome_zip = ""
    prefisso = ""
    fonte = ""
    licenza = ""
    titolo_nel_percorso = False
    min_fermate = 2                  # fermate minime di una corsa scritta (Cotral: 1, basta una fermata dentro Roma)
    solo_linee_con_percorsi = False  # True: le linee senza nessun percorso scritto non entrano (Cotral)
    confine = None

    def pezzi(self, righe, fermate):
        return [(self.taglia([r for r in righe if r[1] in fermate]), None)]

    def linee(self, sorgente, gestori):
        """-> (linee, route_a_linea). linee: id senza prefisso -> {"t", "nome", "a", "c"}; route_a_linea:
        route_id -> id senza prefisso. Le route che non servono non stanno in route_a_linea."""
        raise NotImplementedError

    def direzione(self, trip, route_id):
        return (trip.get("direction_id") or "").strip() or "0"

    def fermate(self, sorgente):
        """stop_id del feed (senza prefisso) -> {"nome", "lat", "lon", "codice"}; solo le fermate con coordinate."""
        out = {}
        for r in sorgente.righe("stops"):
            if (r.get("location_type") or "0").strip() not in ("", "0"):
                continue  # stazioni, ingressi, nodi: non sono fermate di salita
            try:
                lat, lon = float(r["stop_lat"]), float(r["stop_lon"])
            except (ValueError, KeyError):
                continue
            out[r["stop_id"]] = {"nome": r["stop_name"], "lat": lat, "lon": lon, "codice": r.get("stop_code") or r["stop_id"]}
        return out

    def taglia(self, righe):
        return righe

    def forma(self, punti, fermate=None):
        return punti

    def e_notturna(self, sigla):
        return re.match(r"^n[0-9A-Za-z]", sigla) is not None


FEED = {}  # nome -> adattatore, nell'ordine di registrazione (il primo e' quello senza prefisso)


def registra(adattatore):
    if not adattatore.nome or adattatore.nome in FEED:
        raise ValueError(f"Feed senza nome o gia' registrato: {adattatore.nome!r}")
    if FEED and not adattatore.prefisso:
        raise ValueError(f"Il feed {adattatore.nome} deve avere un prefisso: solo il primo feed ne e' senza")
    if any(adattatore.prefisso and a.prefisso.lower() == adattatore.prefisso.lower() for a in FEED.values()):
        raise ValueError(f"Prefisso {adattatore.prefisso!r} gia' usato")
    FEED[adattatore.nome] = adattatore
    return adattatore


class Roma(Adattatore):
    """Roma Servizi per la Mobilita': bus, tram e metro di Atac e dei gestori privati."""

    nome = "roma"
    nome_breve = "Roma Servizi per la Mobilità"
    pagina = "https://dati.comune.roma.it/catalog/dataset/c_h501-d-9000"
    url = "https://romamobilita.it/sites/default/files/rome_static_gtfs.zip"
    nome_zip = "rome_static_gtfs.zip"
    prefisso = ""
    fonte = "Roma Servizi per la Mobilità / Roma Capitale, GTFS, CC BY-SA 4.0"
    licenza = "CC BY-SA 4.0"
    TIPI = {"1": "metro", "0": "tram", "3": "bus"}

    def linee(self, sorgente, gestori):
        linee, route_a_linea = {}, {}
        for r in sorgente.righe("routes"):
            tipo = self.TIPI.get(r["route_type"].strip())
            if tipo is None:
                raise SystemExit(f"Tipo di linea sconosciuto {r['route_type']!r} per {r['route_short_name']!r}: aggiornare Roma.TIPI")
            sigla = (r["route_short_name"] or r["route_id"]).strip()
            if sigla in linee:
                raise SystemExit(f"Sigla di linea ripetuta nel feed di Roma: {sigla}")
            colore = (r.get("route_color") or "").strip().upper()
            linee[sigla] = {
                "t": tipo, "nome": (r.get("route_long_name") or "").strip(),
                "a": gestori.get((r.get("agency_id") or "").strip(), ""),
                "c": colore if tipo == "metro" else "",  # colore del feed solo sulle metro
            }
            route_a_linea[r["route_id"]] = sigla
        return linee, route_a_linea


# ---------------------------------------------------------------- Cotral: autobus e ferrovie dentro Roma
#
# I due feed di Cotral coprono tutto il Lazio: si tiene solo cio' che sta dentro il confine di Roma
# Capitale, con la stessa regola di prepara_ferrovie.confine_da_geojson (dentro un municipio, oppure fuori
# da tutti ma a meno di 100 m da almeno due municipi diversi: le fessure fra municipi vicini).
# - Una corsa entra se ha almeno una fermata dentro Roma (regola rivista l'11/11/2026: prima ne
#   servivano due, e si perdevano le partenze dai capolinea romani quando la fermata dopo e' gia' fuori). Una
#   corsa che esce e rientra diventa un pezzo per ogni tratto (sottosequenze contigue), anche di una fermata.
#   Ogni pezzo dice in "ap" se la corsa arriva da fuori o prosegue fuori. Le fermate e gli orari sono quelli del
#   feed, a ogni fermata (niente timepoint: ogni fermata fa da timepoint).
# - Destinazione mostrata: l'ultima fermata vera della corsa (anche fuori Roma), mai il suffisso A/D della
#   sigla ne' direction_id (il feed non ha trip_headsign).
# - Tracciato: lo shape tagliato al confine attorno al tratto: le fermate si proiettano sui segmenti (lo
#   shape non ha distanze e ha vertici radi), poi si va indietro dalla prima e avanti dall'ultima fino al
#   confine.

FESSURA_CONFINE_M = 100.0  # come prepara_ferrovie.FESSURA_M
MUNICIPI = BASE / "data" / "municipi-roma.geojson"
FONTE_COTRAL = ("Fonte: Cotral S.p.A., dati GTFS pubblicati su cotralspa.it/open-data. "
                "Licenza non dichiarata dal titolare. Dati rielaborati.")
DISTANZA_SHAPE_MAX_M = 1000.0  # una fermata piu' lontana di cosi' dallo shape: tracciato dritto fra le fermate
_CONFINI = {}


def confine_roma(path=MUNICIPI):
    """dentro(lat, lon) sul confine di Roma Capitale, con la regola di prepara_ferrovie (importata, non copiata:
    tutti tagliano allo stesso modo). prepara_ferrovie si importa senza pyosmium."""
    path = Path(path)
    if path not in _CONFINI:
        from prepara_ferrovie import confine_da_geojson
        dentro = confine_da_geojson(json.loads(path.read_text(encoding="utf-8")), FESSURA_CONFINE_M)
        cache = {}

        def dentro_cache(lat, lon):
            k = (lat, lon)
            if k not in cache:
                cache[k] = dentro(lat, lon)
            return cache[k]
        _CONFINI[path] = dentro_cache
    return _CONFINI[path]


def slug(testo):
    """Pezzo di id: minuscolo, senza accenti, solo lettere, cifre e trattini."""
    s = unicodedata.normalize("NFKD", testo).encode("ascii", "ignore").decode("ascii").lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def nome_cotral(grezzo):
    """Nome di fermata Cotral ("COMUNE | localita' # f123") in un nome da normalizzare: via l'id dopo "#",
    via il comune se e' Roma, altrimenti "Comune, localita'". Corregge "Â°" e gli spazi non separabili."""
    s = (grezzo or "").replace("Â°", "°").replace("\xa0", " ")
    s = re.sub(r"\s*#[^#]*$", "", s).strip()
    s = re.sub(r"\s+", " ", s)
    parti = [p.strip() for p in s.split("|")]
    if len(parti) < 2:
        return s
    comune, resto = parti[0], ", ".join(p for p in parti[1:] if p)
    if not resto:
        return comune
    if comune.casefold() == "roma":
        return resto
    return f"{comune}, {resto}"


def comune_cotral(grezzo):
    """Il comune di un nome di fermata Cotral ("SEGNI | Piazza Risorgimento # f1" -> "SEGNI"), o "" se manca."""
    s = re.sub(r"\s*#[^#]*$", "", (grezzo or "").replace("\xa0", " ")).strip()
    return s.split("|")[0].strip() if "|" in s else ""


def tratti_contigui(righe, dentro):
    """Le sottosequenze di righe consecutive con fermata dentro (dentro: insieme di id)."""
    tratti, cur = [], []
    for r in righe:
        if r[1] in dentro:
            cur.append(r)
        elif cur:
            tratti.append(cur)
            cur = []
    if cur:
        tratti.append(cur)
    return tratti


def _xy(p, kx):
    return (p[1] * kx, p[0] * 110540.0)


def proietta(punti, fermate):
    """Posizione (metri lungo lo shape) di ogni fermata, in ordine non decrescente: le fermate si proiettano sui
    segmenti; fra i segmenti vicini a ogni fermata si sceglie la sequenza monotona piu' vicina in tutto
    (gli shape che passano due volte dallo stesso punto). Ritorna (posizioni, distanze in metri)."""
    kx = 111320.0 * math.cos(math.radians(punti[0][0]))
    P = [_xy(p, kx) for p in punti]
    cum = [0.0]
    for a, b in zip(P, P[1:]):
        cum.append(cum[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    candidati = []
    for f in fermate:
        fx, fy = _xy(f, kx)
        ds = []
        for j in range(len(P) - 1):
            (ax, ay), (bx, by) = P[j], P[j + 1]
            dx, dy = bx - ax, by - ay
            l2 = dx * dx + dy * dy
            t = 0.0 if l2 == 0 else max(0.0, min(1.0, ((fx - ax) * dx + (fy - ay) * dy) / l2))
            ds.append((math.hypot(fx - ax - t * dx, fy - ay - t * dy), cum[j] + t * (cum[j + 1] - cum[j])))
        dmin = min(d for d, _ in ds)
        candidati.append([(d, s) for d, s in ds if d <= dmin + 200.0])
    # programmazione dinamica: costo = somma delle distanze, posizioni non decrescenti (salto all'indietro penalizzato)
    costi = [[d for d, _ in candidati[0]]]
    da = [[None] * len(candidati[0])]
    for i in range(1, len(candidati)):
        riga, prov = [], []
        for d, s in candidati[i]:
            migliore, k_m = None, None
            for k, (_, s0) in enumerate(candidati[i - 1]):
                c = costi[-1][k] + (0.0 if s0 <= s + 1e-6 else 1e7)
                if migliore is None or c < migliore:
                    migliore, k_m = c, k
            riga.append(migliore + d)
            prov.append(k_m)
        costi.append(riga)
        da.append(prov)
    k = min(range(len(costi[-1])), key=lambda x: costi[-1][x])
    scelti = []
    for i in range(len(candidati) - 1, -1, -1):
        scelti.append(candidati[i][k])
        k = da[i][k]
    scelti.reverse()
    return [s for _, s in scelti], [d for d, _ in scelti], cum


def _punto_a(punti, cum, s):
    """Punto dello shape a s metri dall'inizio."""
    if s <= 0:
        return punti[0]
    for j in range(len(cum) - 1):
        if cum[j + 1] >= s:
            t = 0.0 if cum[j + 1] == cum[j] else (s - cum[j]) / (cum[j + 1] - cum[j])
            a, b = punti[j], punti[j + 1]
            return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
    return punti[-1]


def _uscita(punti, cum, s, dentro, verso):
    """Da s (dentro) verso l'inizio (verso=-1) o la fine (+1) dello shape: posizione dell'ultimo punto dentro
    prima del confine (bisezione sul segmento che lo attraversa), o l'estremo dello shape."""
    n = len(punti)
    if verso < 0:
        idx = [j for j in range(n) if cum[j] < s][::-1]
    else:
        idx = [j for j in range(n) if cum[j] > s]
    dentro_s = s
    for j in idx:
        if dentro(*punti[j]):
            dentro_s = cum[j]
            continue
        lo, hi = dentro_s, cum[j]  # lo dentro, hi fuori
        for _ in range(30):
            m = (lo + hi) / 2
            if dentro(*_punto_a(punti, cum, m)):
                lo = m
            else:
                hi = m
        return lo
    return cum[0] if verso < 0 else cum[-1]


def ritaglia(punti, fermate, dentro):
    """Tracciato del tratto romano di una corsa: lo shape fra il confine prima della prima fermata e il confine
    dopo l'ultima (fra le due fermate si tiene tutto, anche un tratto che sfiora il fuori). Fermate troppo
    lontane dallo shape (o shape mancante): la spezzata delle fermate. Ritorna (punti, distanza massima)."""
    if len(punti) < 2 or len(fermate) < 1:
        return list(fermate), None
    pos, dist, cum = proietta(punti, fermate)
    if max(dist) > DISTANZA_SHAPE_MAX_M:
        return list(fermate), max(dist)
    s1, s2 = pos[0], pos[-1]
    a = _uscita(punti, cum, s1, dentro, -1) if dentro(*_punto_a(punti, cum, s1)) else s1
    b = _uscita(punti, cum, s2, dentro, +1) if dentro(*_punto_a(punti, cum, s2)) else s2
    out = [_punto_a(punti, cum, a)] + [punti[j] for j in range(len(punti)) if a < cum[j] < b] + [_punto_a(punti, cum, b)]
    return out, max(dist)


class FeedRegionale(Adattatore):
    """Base dei due feed di Cotral: fermate dentro Roma, corse spezzate in tratti contigui, destinazione vera,
    tracciato tagliato al confine. Le sottoclassi danno linee(), direzione() e le costanti."""

    titolo_nel_percorso = True
    min_fermate = 1  # basta una fermata dentro Roma: una partenza da un capolinea romano verso fuori si mostra
    solo_linee_con_percorsi = True

    def __init__(self, municipi=MUNICIPI):
        self.municipi = municipi
        self._cache = {}
        self.tracciati = Counter()  # tracciati ritagliati, dritti (fermate lontane dallo shape), senza shape

    @property
    def confine(self):
        return confine_roma(self.municipi)

    def tutte_le_fermate(self, sorgente):
        """stop_id (senza prefisso) -> riga di stops, tutte; e l'insieme di quelle dentro Roma."""
        k = ("fermate", sorgente)
        if k not in self._cache:
            dentro = self.confine
            tutte, roma = {}, set()
            for r in sorgente.righe("stops"):
                if (r.get("location_type") or "0").strip() not in ("", "0"):
                    continue
                try:
                    lat, lon = float(r["stop_lat"]), float(r["stop_lon"])
                except (ValueError, KeyError):
                    continue
                tutte[r["stop_id"]] = {"nome": nome_cotral(r["stop_name"]), "lat": lat, "lon": lon, "codice": r["stop_id"]}
                if dentro(lat, lon):
                    roma.add(r["stop_id"])
            self._cache[k] = (tutte, roma)
        return self._cache[k]

    def fermate(self, sorgente):
        tutte, roma = self.tutte_le_fermate(sorgente)
        self._nomi = {self.prefisso + k: v["nome"] for k, v in tutte.items()}
        return {k: tutte[k] for k in roma}

    def route_in_roma(self, sorgente):
        """Per route_id: corse con almeno una fermata dentro Roma, quante di queste partono o finiscono in Roma (per
        l'ordine dei capolinea) e le coppie (prima, ultima fermata vera) delle corse. Una passata leggera su
        stop_times."""
        k = ("route", sorgente)
        if k in self._cache:
            return self._cache[k]
        _, roma = self.tutte_le_fermate(sorgente)
        trip_route = {r["trip_id"]: r["route_id"] for r in sorgente.righe("trips")}
        conti = defaultdict(lambda: [0, 0, 0, Counter()])  # route -> [corse, prima in Roma, ultima in Roma, capolinea veri]

        def chiudi(tid, righe):
            if tid is None or tid not in trip_route or len(righe) < 2:
                return
            righe.sort()
            if any(len(t) >= self.min_fermate for t in tratti_contigui(righe, roma)):
                c = conti[trip_route[tid]]
                c[0] += 1
                c[1] += righe[0][1] in roma
                c[2] += righe[-1][1] in roma
                c[3][(righe[0][1], righe[-1][1])] += 1

        with sorgente.apri("stop_times") as f:
            lettore = csv.reader(f)
            ix = {n: i for i, n in enumerate(next(lettore))}
            i_t, i_s, i_q = ix["trip_id"], ix["stop_id"], ix["stop_sequence"]
            corrente, righe = None, []
            for r in lettore:
                if r[i_t] != corrente:
                    chiudi(corrente, righe)
                    corrente, righe = r[i_t], []
                righe.append((int(r[i_q]), r[i_s]))
            chiudi(corrente, righe)
        self._cache[k] = dict(conti)
        return self._cache[k]

    def pezzi(self, righe, fermate):
        dest = self._nomi.get(righe[-1][1], "") if righe else ""
        return [(t, dest) for t in tratti_contigui(righe, fermate)]

    def forma(self, punti, fermate=None):
        if not fermate:
            return punti
        if len(punti) < 2:
            self.tracciati["senza shape"] += 1
            return list(fermate)
        out, dmax = ritaglia(punti, fermate, self.confine)
        self.tracciati["dritti (fermate lontane dallo shape)" if dmax is not None and dmax > DISTANZA_SHAPE_MAX_M else "ritagliati"] += 1
        return out

    def e_notturna(self, sigla):
        return False


class Cotral(FeedRegionale):
    """Cotral, autobus regionali: le linee sono le coppie di capolinea (route_long_name "A - B # sigla"), con le
    due direzioni insieme. Niente numeri di linea: la sigla delle route (AA009A, CN04A, ...) non e' una linea."""

    nome = "cotral"
    nome_breve = "Cotral"
    pagina = "https://cotralspa.it/open-data/"
    url = "http://travel.mob.cotralspa.it:7777/GTFS/GTFS_COTRAL.zip"
    nome_zip = "GTFS_COTRAL.zip"
    prefisso = "co-"
    fonte = FONTE_COTRAL
    licenza = "non dichiarata"

    @staticmethod
    def capolinea(route_long_name):
        """I due capolinea nominali del nome: "Morlupo - Prima Porta # AA009A" -> ("Morlupo", "Prima Porta")."""
        nome = re.sub(r"\s*#[^#]*$", "", route_long_name or "").strip()
        pezzi = [re.sub(r"\s+", " ", p).strip() for p in nome.split(" - ")]
        pezzi = [p for p in pezzi if p]
        if not pezzi:
            return None
        return pezzi[0], pezzi[-1]

    def linee(self, sorgente, gestori):
        in_roma = self.route_in_roma(sorgente)
        tutte_grezze = {r["stop_id"]: r["stop_name"] for r in sorgente.righe("stops")}
        gruppi = defaultdict(list)  # chiave (coppia non ordinata, casefold) -> [(route_id, origine, destinazione, agency)]
        for r in sorgente.righe("routes"):
            if r["route_id"] not in in_roma:
                continue
            cap = self.capolinea(r.get("route_long_name"))
            if cap is None:
                cap = (r["route_short_name"], r["route_short_name"])
            if cap[0].casefold() == cap[1].casefold():
                # nome con un capolinea solo ("Roma - Roma # CFY11D"): se le corse non sono anelli (prima e ultima
                # fermata vere diverse), i capolinea sono i comuni delle fermate vere di partenza e di arrivo
                (prima, ultima), _ = in_roma[r["route_id"]][3].most_common(1)[0]
                if prima != ultima:
                    comuni = [comune_cotral(tutte_grezze.get(x, "")) for x in (prima, ultima)]
                    if all(comuni) and comuni[0].casefold() != comuni[1].casefold():
                        cap = (comuni[0].title(), comuni[1].title())
            chiave = frozenset(c.casefold() for c in cap)
            gruppi[chiave].append((r["route_id"], cap[0], cap[1], (r.get("agency_id") or "").strip()))
        linee, route_a_linea, self._dir = {}, {}, {}
        usati = {}
        for chiave in sorted(gruppi, key=lambda k: sorted(k)):
            rs = sorted(gruppi[chiave])
            nomi = {}
            punti = Counter()
            for rid, o, d, _ in rs:
                nomi.setdefault(o.casefold(), o)
                nomi.setdefault(d.casefold(), d)
                n, prima, ultima, _ = in_roma[rid]
                punti[o.casefold()] += prima
                punti[d.casefold()] += ultima
            # prima il capolinea dal lato di Roma (piu' corse che ci partono o arrivano dentro il confine)
            lati = sorted(chiave, key=lambda c: (-punti[c], c))
            sid = "-".join(sorted(slug(nomi[c]) for c in chiave)) or slug(rs[0][0])
            if sid in usati:
                k = 2
                while f"{sid}-{k}" in usati:
                    k += 1
                sid = f"{sid}-{k}"
            usati[sid] = chiave
            nome = nomi[lati[0]] if len(lati) == 1 else f"{nomi[lati[0]]} - {nomi[lati[1]]}"
            linee[sid] = {"t": "cotral", "nome": nome, "a": gestori.get(rs[0][3], ""), "c": ""}
            for rid, o, d, _ in rs:
                route_a_linea[rid] = sid
                # direzione 0: dal primo capolinea (lato Roma) all'altro; 1: verso il primo; anello: 0
                self._dir[rid] = "0" if len(lati) == 1 or o.casefold() == lati[0] else "1"
        return linee, route_a_linea

    def direzione(self, trip, route_id):
        return self._dir[route_id]


class CotralFerro(FeedRegionale):
    """Cotral, ferrovie: Metromare (ROMALIDO) e Roma-Viterbo (RVURB, la urbana; RVEXT sta fuori Roma e non
    entra per la regola delle due fermate). Id come in data/tpl/ferrovie.json."""

    nome = "cotral-ferro"
    nome_breve = "Cotral, ferrovie"
    pagina = "https://cotralspa.it/open-data/"
    url = "http://travel.mob.cotralspa.it:7777/GTFS/GTFS_FERRO.zip"
    nome_zip = "GTFS_FERRO.zip"
    prefisso = "fer-"
    fonte = FONTE_COTRAL
    licenza = "non dichiarata"
    LINEE = {  # route_id -> (id senza prefisso, sigla, nome)
        "ROMALIDO": ("metromare", "Metromare", "Porta San Paolo - Cristoforo Colombo"),
        "RVURB": ("roma-viterbo", "Roma-Viterbo", "Flaminio - Montebello"),
        "RVEXT": ("roma-viterbo", "Roma-Viterbo", "Flaminio - Montebello"),
    }

    def linee(self, sorgente, gestori):
        in_roma = self.route_in_roma(sorgente)
        linee, route_a_linea = {}, {}
        for r in sorgente.righe("routes"):
            rid = r["route_id"]
            if rid not in self.LINEE:
                if rid in in_roma:
                    raise SystemExit(f"Feed {self.nome}: route {rid!r} ({r.get('route_long_name')}) dentro Roma e non "
                                     "prevista: aggiornare CotralFerro.LINEE")
                continue
            if rid not in in_roma:
                continue
            sid, sigla, nome = self.LINEE[rid]
            linee[sid] = {"t": "treno", "nome": nome, "a": gestori.get((r.get("agency_id") or "").strip(), ""), "c": "", "sg": sigla}
            route_a_linea[rid] = sid
        self._dir_corsa = self.direzioni_dalle_fermate(sorgente, route_a_linea)
        return linee, route_a_linea

    @staticmethod
    def direzioni_dalle_fermate(sorgente, route_a_linea):
        """Direzione di ogni corsa dall'ordine delle fermate, non da direction_id: nel feed le corse corte da e per
        Acqua Acetosa (deposito) hanno direction_id incoerente con il verso (Flaminio -> Acqua Acetosa e' 1, come
        Montebello -> Flaminio). Riferimento della linea: la corsa piu' lunga con direction_id 0; una corsa e' 0 se
        va nello stesso verso (prima fermata prima dell'ultima nel riferimento), 1 se nel verso opposto."""
        trips = {r["trip_id"]: ((r.get("direction_id") or "0").strip() or "0", route_a_linea.get(r["route_id"]))
                 for r in sorgente.righe("trips")}
        seq = defaultdict(list)
        for r in sorgente.righe("stop_times"):
            if trips.get(r["trip_id"], (None, None))[1] is not None:
                seq[r["trip_id"]].append((int(r["stop_sequence"]), r["stop_id"]))
        rif = {}
        for tid, righe in seq.items():
            righe.sort()
            d, linea = trips[tid]
            if d == "0" and len(righe) > len(rif.get(linea, ())):
                rif[linea] = [s for _, s in righe]
        out = {}
        for tid, righe in seq.items():
            d, linea = trips[tid]
            pos = {s: i for i, s in enumerate(rif.get(linea, ()))}
            a, b = pos.get(righe[0][1]), pos.get(righe[-1][1])
            out[tid] = d if a is None or b is None or a == b else ("0" if a < b else "1")
        return out

    def direzione(self, trip, route_id):
        return self._dir_corsa.get(trip["trip_id"], (trip.get("direction_id") or "").strip() or "0")


registra(Roma())
registra(Cotral())
registra(CotralFerro())


def ora_in_secondi(s):
    """HH:MM:SS (anche oltre le 24) in secondi; None se manca o e' malformata."""
    try:
        h, m, sec = s.split(":")
        return int(h) * 3600 + int(m) * 60 + int(sec)
    except ValueError:
        return None


def minuti(secondi):
    """Secondi in minuti interi, mezzo minuto per eccesso: Math.floor(s / 60 + 0.5)."""
    return int(secondi / 60 + 0.5)


def metri_in_linea_d_aria(a, b):
    kx = 111320 * math.cos(math.radians((a[0] + b[0]) / 2))
    return math.hypot((b[1] - a[1]) * kx, (b[0] - a[0]) * 110540)


def corse_spezzate(sorgente):
    """Trip_id che compaiono in piu' blocchi non contigui di stop_times (righe fuori posto)."""
    visti, spezzate, ultimo = set(), set(), None
    with sorgente.apri("stop_times") as f:
        lettore = csv.reader(f)
        i_t = next(lettore).index("trip_id")
        for riga in lettore:
            tid = riga[i_t]
            if tid != ultimo:
                if tid in visti:
                    spezzate.add(tid)
                visti.add(tid)
                ultimo = tid
    return spezzate


class Percorso:
    __slots__ = ("linea", "dire", "fermate", "tp", "n_tutte", "n_tip", "forme", "titoli", "metri", "id", "ap")

    def __init__(self, linea, dire, fermate, tp, ap=(0, 0)):
        self.linea, self.dire, self.fermate, self.tp = linea, dire, fermate, tp
        self.ap = ap  # (arriva da fermate non scritte prima della prima, prosegue oltre l'ultima): 0 o 1
        self.n_tutte = 0
        self.n_tip = 0
        self.forme = Counter()
        self.titoli = Counter()
        self.metri = ()


def prepara_corsa(righe, coord, minimo=2):
    """Da righe (seq, stop_id, secondi, distanza o None, timepoint) a:
    (fermate, secondi, metri, tp) oppure (None, motivo). Righe gia' ordinate per seq. minimo: fermate minime della
    corsa (Cotral: 1, il tratto dentro Roma puo' essere una fermata sola)."""
    if len(righe) < max(minimo, 1) or not righe:
        return None, "meno di due fermate" if minimo >= 2 else "nessuna fermata"
    if any(r[2] is None for r in righe):
        return None, "orari mancanti"
    secondi = [r[2] for r in righe]
    if any(b < a for a, b in zip(secondi, secondi[1:])):
        return None, "orari non monotoni"
    fermate = tuple(r[1] for r in righe)
    dist = [r[3] for r in righe]
    n = len(righe)
    if all(d is not None for d in dist) and all(b >= a for a, b in zip(dist, dist[1:])):
        base = dist[0]
        metri = tuple(int(round(d - base)) for d in dist)
        ha_metri_veri = True
    else:
        ha_metri_veri = False
        m = [0.0]
        for i in range(1, n):
            a, b = coord.get(fermate[i - 1]), coord.get(fermate[i])
            m.append(m[-1] + (metri_in_linea_d_aria(a, b) if a and b else 0.0))
        metri = tuple(int(round(x)) for x in m)
    tp = [i for i, r in enumerate(righe) if r[4]]
    if not ha_metri_veri or len(tp) < 2:
        tp = list(range(n))  # senza timepoint o senza metri veri: ogni fermata fa da timepoint
    else:
        if tp[0] != 0:
            tp.insert(0, 0)
        if tp[-1] != n - 1:
            tp.append(n - 1)
    return (fermate, secondi, metri, tuple(tp)), None


def hms(secondi):
    return f"{secondi // 3600:02d}:{secondi % 3600 // 60:02d}:{secondi % 60:02d}"


TOLLERANZA_DOPPIO_MIN = TOLLERANZA_DOPPIO_S // 60  # 2 minuti


def abbina_coda(coda, oggi):
    """La regola delle notti scritte due volte, a livello di fermata (FORMATO.md, "Notti scritte due volte").
    coda: passaggi della coda di D-1 dopo mezzanotte, [(minuto - 1440, ...)]; oggi: minuti dei passaggi di D prima
    di mezzanotte, stessa linea, verso e fermata. Tre giri, per distanza: prima si uniscono i passaggi allo stesso
    minuto, poi quelli a 1 minuto, poi a 2; in ogni giro i passaggi della coda vanno in ordine di minuto e prendono il
    passaggio di oggi libero piu' presto (prima x - d, poi x + d). Cosi' un passaggio della coda non "ruba" la copia
    esatta di un altro (due autobus a 01:49 e 01:51, la copia di oggi alle 01:51: si unisce quello delle 01:51).
    Ritorna le coppie (indice in coda, minuto del passaggio di oggi a cui si unisce): i passaggi della coda uniti si
    tolgono, resta la copia di D."""
    resto = Counter(oggi)
    uniti, presi = [], set()
    ordine = sorted(range(len(coda)), key=lambda k: coda[k][0])
    for d in range(TOLLERANZA_DOPPIO_MIN + 1):
        for k in ordine:
            if k in presi:
                continue
            x = coda[k][0]
            for y in ((x,) if d == 0 else (x - d, x + d)):
                if resto.get(y, 0) > 0:
                    resto[y] -= 1
                    uniti.append((k, y))
                    presi.add(k)
                    break
    return uniti


def pulisci_notti(corse_tip, tempi, percorsi, date, titoli, forme, titolo_nel_percorso, incerte=None, notti=None):
    """Ogni data diventa un giorno di servizio pulito, e ogni giorno di calendario ha i passaggi del feed una volta
    sola. corse_tip: (linea, data) -> [(chiave, partenza, delta, tid)]; date: le date con orari, in ordine.

    1. Corse identiche: nello stesso giorno di servizio, stessa linea, verso, fermate e orari al secondo (e stessa
       destinazione se la destinazione e' per corsa, come per Cotral): ne resta una.
    2. Notti scritte due volte (il feed di Roma scrive la notte come 24:xx-31:xx di D-1 e come 00:xx-07:xx di D):
       una regola sola, da un lato solo. Per ogni coppia di date con orari D-1, D, si tiene sempre la copia di D, e
       dalla coda di D-1 (passaggi dalle 24:00) si tolgono i passaggi che D ha gia', fermata per fermata (abbina_coda).
       Una corsa della coda senza passaggi rimasti si toglie; con passaggi rimasti resta coi soli tratti contigui
       rimasti (un frammento per tratto: la stessa corsa, meno le fermate gia' coperte da D). Se D non ha orari la
       coda di D-1 resta intera; se D-1 non ha orari D resta intero.
    Un tratto rimasto puo' avere una fermata sola: diventa un percorso di una fermata (contato in "corti"), cosi' quel
    passaggio non si perde e nessun altro compare due volte."""
    stat = {d: {"identiche": 0, "gemelle": 0, "tagliate": 0, "frammenti_in_piu": 0, "uniti": 0, "corti": 0,
                "senza_succ": False, "incerte": 0, "notte_tolte": 0, "notte_passaggi": 0} for d in date}
    incerte = {} if incerte is None else incerte
    notti = {} if notti is None else notti
    for (lid, D), lst in list(corse_tip.items()):
        viste, finali = set(), []
        for e in sorted(lst, key=lambda e: (e[1], e[3])):
            firma = (e[0][1], e[0][2], e[0][5:], tuple(tempi[e[3]]))
            if firma in viste:
                stat[D]["identiche"] += 1
                continue
            viste.add(firma)
            finali.append(e)
        corse_tip[(lid, D)] = finali
    ok = set(date)
    per_data = defaultdict(list)
    for (lid, D) in corse_tip:
        per_data[D].append(lid)
    for P in date:
        D = P + datetime.timedelta(days=1)
        if D not in ok:
            stat[P]["senza_succ"] = True
            continue
        for lid in per_data[P]:
            lst = corse_tip[(lid, P)]
            coda = defaultdict(list)
            for n, e in enumerate(lst):
                for i, s in enumerate(tempi[e[3]]):
                    m = minuti(s)
                    if m >= 1440:
                        coda[(e[0][1], e[0][2][i])].append((m - 1440, n, i))
            if not coda:
                continue
            oggi = defaultdict(list)
            for e in corse_tip.get((lid, D), ()):
                for i, s in enumerate(tempi[e[3]]):
                    m = minuti(s)
                    k = (e[0][1], e[0][2][i])
                    if m < 1440 and k in coda:
                        oggi[k].append(m)
            tolte = defaultdict(set)
            partner = []
            for k, xs in coda.items():
                for j, y in abbina_coda(xs, oggi.get(k, ())):
                    tolte[xs[j][1]].add(xs[j][2])
                    partner.append(y)
            if not tolte:
                continue
            # notte di un cambio d'orario: le corse della coda che D ricopia (almeno meta' dei loro passaggi dopo
            # mezzanotte si uniscono a D) ma con passaggi che D non ha. Se restano almeno SOGLIA_NOTTE_DIVERSA passaggi
            # cosi', i due orari della stessa notte divergono: non si sceglie e non si somma, la linea in D e' incerta
            # (niente orari in D, coda di D-1 intera). Le corse partite prima di mezzanotte che D non ricopia (qualche
            # passaggio unito per caso a un'altra corsa) non contano.
            diversi = 0
            for n, prese in tolte.items():
                dopo = [i for i, x in enumerate(tempi[lst[n][3]]) if minuti(x) >= 1440]
                if len(prese) >= QUOTA_COPIA * len(dopo):
                    diversi += len(dopo) - len(prese)
            passaggi_d = [minuti(x) for e in corse_tip.get((lid, D), ()) for x in tempi[e[3]]]
            notte_d = sum(1 for m in passaggi_d if m < FINE_NOTTE_MIN)
            if diversi >= SOGLIA_NOTTE_DIVERSA and notte_d >= QUOTA_NOTTE_DELLA_LINEA * len(passaggi_d):
                # notte incerta del giorno di calendario D, da mezzanotte fino al minuto dopo l'ultimo passaggio in
                # discussione (la coda di D-1 dopo mezzanotte e le copie di D unite a lei): in quella finestra non si da'
                # ne' la coda di D-1 ne' la copia di D; il resto di D resta (niente cascata sul giorno di servizio)
                fine = max([xm for xs in coda.values() for xm, _, _ in xs] + partner) + 1
                notti[(lid, D)] = (max(fine, notti.get((lid, D), (0, ""))[0]), "divergente", diversi)
                via_p = {n: {i for i, x in enumerate(tempi[e[3]]) if minuti(x) >= 1440} for n, e in enumerate(lst)}
                corse_tip[(lid, P)] = _riduci(lst, via_p, P, "n", tempi, percorsi, titoli, forme, stat[P])
                lst_d = corse_tip.get((lid, D), [])
                via_d = {n: {i for i, x in enumerate(tempi[e[3]]) if minuti(x) < fine} for n, e in enumerate(lst_d)}
                corse_tip[(lid, D)] = _riduci(lst_d, via_d, D, "m", tempi, percorsi, titoli, forme, stat[D])
                continue
            nuove = []
            for n, e in enumerate(lst):
                if n not in tolte:
                    nuove.append(e)
                    continue
                stat[P]["uniti"] += len(tolte[n])
                tratti = _tratti_rimasti(len(e[0][2]), tolte[n], stat[P])
                if not tratti:
                    stat[P]["gemelle"] += 1
                    continue
                stat[P]["tagliate"] += 1
                stat[P]["frammenti_in_piu"] += len(tratti) - 1
                for k, (a, b) in enumerate(tratti):
                    nuove.append(_frammento(e, a, b, f"{e[3]}|{P.isoformat()}|{k + 1}", tempi, percorsi, titoli, forme))
            corse_tip[(lid, P)] = nuove
    tenute = {e[3] for lst in corse_tip.values() for e in lst}
    for tid in [t for t in tempi if t not in tenute]:
        del tempi[tid]
    for pc in percorsi.values():
        pc.n_tip = 0
    for lst in corse_tip.values():
        for e in lst:
            percorsi[e[0]].n_tip += 1
    return stat


def _riduci(lst, via, data, segno, tempi, percorsi, titoli, forme, stat):
    """Toglie dalle corse di lst le fermate via[n] (indici), per una notte incerta: le corse senza fermate rimaste si
    tolgono (stat "notte_tolte"), le altre restano coi tratti contigui rimasti (frammenti)."""
    nuove = []
    for n, e in enumerate(lst):
        togli = via.get(n, set())
        if not togli:
            nuove.append(e)
            continue
        stat["notte_passaggi"] += len(togli)
        tratti = _tratti_rimasti(len(e[0][2]), togli, {"corti": 0})
        if not tratti:
            stat["notte_tolte"] += 1
            continue
        stat["frammenti_in_piu"] += len(tratti) - 1
        for k, (a, b) in enumerate(tratti):
            nuove.append(_frammento(e, a, b, f"{e[3]}|{data.isoformat()}|{segno}{k + 1}", tempi, percorsi, titoli, forme))
    return nuove


def _tratti_rimasti(n, tolte, stat):
    """Tratti contigui (a, b) degli indici 0..n-1 non tolti. Un tratto puo' avere una fermata sola (a == b): e' il
    passaggio che solo la coda di ieri ha (per esempio una fermata che la copia di oggi salta), e resta."""
    tratti, a = [], None
    for i in range(n + 1):
        if i < n and i not in tolte:
            if a is None:
                a = i
        elif a is not None:
            tratti.append([a, i - 1])
            a = None
    stat["corti"] += sum(1 for t in tratti if t[0] == t[1])
    return [tuple(t) for t in tratti]


def _frammento(e, a, b, pid, tempi, percorsi, titoli, forme):
    """La corsa e ridotta alle fermate a..b: un percorso (nuovo o gia' visto) e una voce di corse_tip. Il frammento
    e' un pezzo di una corsa piu' lunga, e lo dice in "ap": prima = 1 se la corsa ha fermate prima di a (o il
    percorso di partenza era gia' aperto prima), dopo = 1 se ne ha dopo b (o era gia' aperto dopo). Un frammento
    che finisce all'ultima fermata della corsa resta un arrivo; uno tagliato a mezzanotte che prosegue e' una
    partenza anche dalla sua ultima fermata."""
    chiave, _, _, tid = e
    lid, dire, ferm, tp, metri = chiave[:5]
    vecchio = percorsi[chiave].ap
    ap = (int(a > 0 or bool(vecchio[0])), int(b < len(ferm) - 1 or bool(vecchio[1])))
    f2 = ferm[a:b + 1]
    m2 = tuple(m - metri[a] for m in metri[a:b + 1])
    tp2 = tuple(sorted({0, b - a} | {t - a for t in tp if a <= t <= b}))
    if len(chiave) == 7:  # feed con destinazione per corsa (Cotral): (titolo, ap) in coda alla chiave
        nuova = (lid, dire, f2, tp2, m2, chiave[5], ap)
    else:                 # Roma: ap in coda solo se il frammento e' aperto
        nuova = (lid, dire, f2, tp2, m2) + ((ap,) if any(ap) else ())
    pc = percorsi.get(nuova)
    if pc is None:
        pc = percorsi[nuova] = Percorso(lid, dire, f2, tp2, ap)
        pc.metri = m2
    pc.n_tutte += 1
    pc.forme[forme.get(tid, "")] += 1
    pc.titoli[titoli.get(tid, "")] += 1
    secondi = tempi[tid][a:b + 1]
    tempi[pid] = array("i", secondi)
    ass = [minuti(secondi[t]) for t in tp2]
    return (nuova, ass[0], tuple(y - x for x, y in zip(ass, ass[1:])), pid)


class Grezzo:
    """I passaggi del feed per giorno di calendario, raccolti dalle righe grezze di stop_times senza passare dalla
    logica di scarto, per la verifica bloccante verifica_calendario. Un passaggio e' (linea, verso, fermata,
    minuto mostrato = floor(secondi / 60 + 0.5)); si codifica in un intero (chiave * 4096 + minuto).
    - "oggi" di C: i passaggi delle corse del giorno di servizio C prima di mezzanotte;
    - "coda" di C: i passaggi delle corse di C-1 dalle 24:00 (minuto - 1440).
    Le corse identiche (linea, verso, destinazione se per corsa, fermate, secondi) nello stesso giorno di servizio
    contano una volta. Le corse con orari rotti (orari mancanti, non crescenti, righe malformate) non danno
    passaggi: si contano a parte."""

    def __init__(self, date):
        self.date = set(date)
        self.chiavi = {}
        self.oggi = defaultdict(lambda: array("q"))
        self.coda = defaultdict(lambda: array("q"))
        self.firme = defaultdict(set)
        self.identiche = Counter()
        self.rotte = Counter()  # data -> passaggi di corse con orari rotti

    def chiave(self, lid, dire, fermata):
        k = (lid, dire, fermata)
        if k not in self.chiavi:
            self.chiavi[k] = len(self.chiavi)
        return self.chiavi[k]

    def corsa(self, lid, dire, dest, tratti, date, rotta):
        for D in date:
            if D not in self.date:
                continue
            if rotta:
                self.rotte[D] += sum(len(t) for t in tratti)
                continue
            for t in tratti:
                firma = hash((lid, dire, dest, tuple(s for s, _ in t), tuple(x for _, x in t)))
                if firma in self.firme[D]:
                    self.identiche[D] += 1
                    continue
                self.firme[D].add(firma)
                dopo = D + datetime.timedelta(days=1)
                for s, x in t:
                    m = int(x / 60 + 0.5)
                    if m < 1440:
                        self.oggi[D].append(self.chiave(lid, dire, s) * 4096 + m)
                    else:  # anche la coda dell'ultima data: serve al minuto di scarto a cavallo della mezzanotte
                        self.coda[dopo].append(self.chiave(lid, dire, s) * 4096 + m - 1440)


QUOTA_COPIA = 0.5           # una corsa della coda e' la copia di una corsa di D se almeno meta' dei suoi passaggi si unisce
QUOTA_NOTTE_DELLA_LINEA = 0.25  # ... e solo se la notte (00:00-07:00) e' almeno un quarto dei passaggi della linea in D:
#                                una linea diurna (A10) non perde tutta la giornata per pochi passaggi prima dell'alba.
#                                Non "il 5% dei passaggi della linea": sul feed vero le quote sono 0,8-2,4% per le
#                                notturne e 1,6% per A10 (feed del 10/11/2026): nessuna soglia le separa
FINE_NOTTE_MIN = 7 * 60
SOGLIA_NOTTE_DIVERSA = 10  # linea-data incerta anche se la coda di ieri, dopo l'unione, ha almeno 10 passaggi
#                            che la copia di oggi non ha, in corse che oggi ricopia (orari della notte divergenti)
SOGLIA_SORELLE = 0.30     # linea-data incerta: almeno il 30% delle corse della famiglia piu' piccola ha una sorella
MINIMO_SORELLE = 10       # ... e almeno 10 corse con la sorella, e almeno 10 corse nella famiglia piu' piccola
SOGLIA_INCERTE = 0.02     # piu' del 2% delle linee-data della finestra incerte (e piu' di 20): feed saltato o script fermo
SOGLIA_INCERTE_MIN = 20


def famiglia(servizio):
    """Famiglia di un servizio: il service_id fino al primo "-" (Roma: 1#39-4767 -> 1#39); senza "-" il servizio stesso."""
    return servizio.split("-")[0]


def trova_incerte(corse_tip, tempi, servizio_di, nome_di):
    """Linee-data dove il feed ha due orari alternativi attivi lo stesso giorno (soglie misurate sul feed dell'11/11/2026): due
    famiglie di servizi, la piu' piccola con almeno MINIMO_SORELLE corse, e almeno SOGLIA_SORELLE delle sue corse (e
    almeno MINIMO_SORELLE) con una "sorella" nell'altra: stesso verso e prima fermata, partenza entro 2 minuti, ma
    non identica (fermate o orari diversi) e, se il feed da' trip_short_name, con un altro nome (lo stesso nome e'
    la stessa corsa copiata, e si toglie come identica). Ritorna {(linea, data): (famiglia A, famiglia B, corse A,
    corse B, corse con sorella)}."""
    out = {}
    for (lid, D), lst in corse_tip.items():
        gruppi = defaultdict(list)
        for e in lst:
            gruppi[famiglia(servizio_di(e[3]))].append(e)
        if len(gruppi) < 2:
            continue
        fam = sorted(gruppi)
        for i, a in enumerate(fam):
            for b in fam[i + 1:]:
                A, B = (gruppi[a], gruppi[b]) if len(gruppi[a]) <= len(gruppi[b]) else (gruppi[b], gruppi[a])
                if len(A) < MINIMO_SORELLE:
                    continue
                indice = defaultdict(list)
                for e in B:
                    indice[(e[0][1], e[0][2][0])].append(e)
                sorelle = 0
                for e in A:
                    x = tempi[e[3]]
                    for y in indice.get((e[0][1], e[0][2][0]), ()):
                        ty = tempi[y[3]]
                        if abs(ty[0] - x[0]) > TOLLERANZA_DOPPIO_S:
                            continue
                        if y[0][2] == e[0][2] and tuple(ty) == tuple(x):
                            continue  # identica: non e' un altro orario
                        if nome_di(e[3]) is not None and nome_di(e[3]) == nome_di(y[3]):
                            continue
                        sorelle += 1
                        break
                if sorelle >= SOGLIA_SORELLE * len(A) and sorelle >= MINIMO_SORELLE:
                    na, nb = (a, b) if A is gruppi[a] else (b, a)
                    prima = out.get((lid, D))
                    if prima is None or sorelle > prima[4]:
                        out[(lid, D)] = (na, nb, len(A), len(B), sorelle)
    return out


class FeedSaltato(SystemExit):
    """Un feed da saltare per intero (motivo in .motivo): senza date con orari nella finestra, mancante, con troppe
    corse scartate, o con una sua verifica bloccante fallita. Il primo feed (Roma) non si salta: lo script si ferma."""

    def __init__(self, motivo):
        super().__init__(motivo)
        self.motivo = motivo


SOGLIA_SCARTI = 0.005  # oltre lo 0,5% delle corse della finestra scartate per orari o righe rotte (e oltre
SOGLIA_SCARTI_MIN = 10  # 10 corse): feed saltato, o script fermo se e' il primo


def leggi_feed(ad, sorgente, rif, log=print):
    """Legge un feed con il suo adattatore e raccoglie cio' che serve ai file. Una passata su stop_times
    (piu' una, leggera, per le righe fuori posto). Gli id di linea e di fermata escono col prefisso del feed."""
    t0 = time.time()
    pre = ad.prefisso
    date_finestra = finestra(rif)
    # linee
    gestori = {(r.get("agency_id") or "").strip(): nome_gestore(r["agency_name"]) for r in sorgente.righe("agency")}
    linee_feed, route_a_linea_feed = ad.linee(sorgente, gestori)
    linee = {}
    for sigla, L in linee_feed.items():
        lid = pre + sigla
        linee[lid] = {"id": lid, "t": L["t"], "nome": L.get("nome", ""), "a": L.get("a", ""), "c": L.get("c", ""),
                      "fo": ad.nome, "notturna": ad.e_notturna(sigla), "sg": L.get("sg", "")}
        if L["t"] not in ORDINE_TIPI:
            raise SystemExit(f"Feed {ad.nome}: tipo di linea {L['t']!r} non previsto ({', '.join(TIPI_LINEA)})")
    route_a_linea = {r: pre + s for r, s in route_a_linea_feed.items()}
    # fermate
    fermate = {pre + k: v for k, v in ad.fermate(sorgente).items()}
    coord = {k: (v["lat"], v["lon"]) for k, v in fermate.items()}
    # calendario
    servizio_date = leggi_calendario(sorgente)
    # corse
    corse = {}
    nome_corsa = {}  # tid -> trip_short_name (se c'e'): due corse con lo stesso nome sono la stessa corsa
    for r in sorgente.righe("trips"):
        lid = route_a_linea.get(r["route_id"])
        if lid is None:
            continue
        corse[r["trip_id"]] = (lid, ad.direzione(r, r["route_id"]), r.get("trip_headsign") or "", r.get("shape_id") or "", r["service_id"])
        if (r.get("trip_short_name") or "").strip():
            nome_corsa[r["trip_id"]] = r["trip_short_name"].strip()
    per_servizio = Counter(c[4] for c in corse.values())
    corse_per_data = Counter()
    for s, ds in servizio_date.items():
        n = per_servizio.get(s, 0)
        if n:
            for d in ds:
                corse_per_data[d] += n
    stati = stati_date(corse_per_data, date_finestra)
    finestra_ok = [d for d in date_finestra if stati[d] == "ok"]
    for d in date_finestra:
        if stati[d] != "ok":
            log(f"  ATTENZIONE: feed {ad.nome}, data {d} {stati[d]} ({corse_per_data.get(d, 0)} corse): niente orari per quella data")
    if not finestra_ok:
        raise FeedSaltato(f"Feed {ad.nome}: nessuna data della finestra {date_finestra[0]} / {date_finestra[-1]} ha orari")
    # servizi in finestra o dopo (percorsi e linee delle fermate)
    inizio = date_finestra[0]
    futuri = {s for s, ds in servizio_date.items() if any(d >= inizio for d in ds)}
    nel = {s: [D for D in finestra_ok if D in ds] for s, ds in servizio_date.items()}
    utili = futuri
    corse_linea_data = defaultdict(Counter)
    per_linea_servizio = defaultdict(Counter)
    for c in corse.values():
        per_linea_servizio[c[0]][c[4]] += 1
    for lid, conti in per_linea_servizio.items():
        for s, n in conti.items():
            for d in servizio_date.get(s, ()):
                if d >= inizio:
                    corse_linea_data[lid][d] += n
    prima_data = {l: min(d) for l, d in corse_linea_data.items() if d}
    date_linea = {l: {d for d in ds if d >= rif} for l, ds in corse_linea_data.items()}
    tutte_date = sorted(d for ds in servizio_date.values() for d in ds) if servizio_date else []
    log(f"  linee: {len(linee)}, fermate: {len(fermate)}, trips: {len(corse)}, servizi: {len(servizio_date)}, in uso dal {inizio}: {len(futuri)}")
    log(f"  calendario {tutte_date[0] if tutte_date else '-'} / {tutte_date[-1] if tutte_date else '-'}; finestra: "
        + ", ".join(f"{d} {stati[d]} ({corse_per_data.get(d, 0)})" for d in date_finestra))

    spezzate = corse_spezzate(sorgente)
    log(f"  corse con righe non contigue in stop_times: {len(spezzate)}")

    percorsi = {}
    fermata_linee = defaultdict(set)
    corse_tip = defaultdict(list)  # (linea, data) -> [(chiave, partenza, delta, tid)]
    tempi = {}                     # tid -> array di secondi per fermata (solo corse nella finestra)
    titoli, forme = {}, {}         # tid -> destinazione e shape della corsa (per i frammenti)
    scartate = Counter()
    scartate_elenco = []
    senza_stop_times = set(t for t, c in corse.items() if c[4] in utili)
    rapporti_unita = []
    sospese = defaultdict(list)
    malformate = {}                # tid -> primo errore (riga del file e motivo)
    righe_fuori = [0]
    pezzi_in_piu = Counter()  # servizio -> pezzi oltre il primo delle corse spezzate (Cotral: esce e rientra)
    pezzi_corti = [0]         # tratti di una fermata sola, non scritti, di corse che hanno altri tratti
    grezzo = Grezzo(finestra_ok)
    con_confine = ad.confine is not None

    def tratti_grezzi(righe):
        """Per la verifica, senza la logica di scarto: le righe verso fermate tenute; per i feed con confine, i
        tratti di almeno due fermate consecutive tenute. -> (tratti [(fermata, secondi)], rotta)."""
        if con_confine:
            tratti, cur = [], []
            for r in righe + [None]:
                if r is not None and r[1] in fermate:
                    cur.append(r)
                else:
                    if len(cur) >= ad.min_fermate:
                        tratti.append(cur)
                    cur = []
        else:
            tenute = [r for r in righe if r[1] in fermate]
            tratti = [tenute] if len(tenute) >= 2 else []
        rotta = any(r[2] is None for t in tratti for r in t) or any(
            b[2] < a[2] for t in tratti for a, b in zip(t, t[1:]) if a[2] is not None and b[2] is not None)
        return [[(r[1], r[2]) for r in t] for t in tratti], rotta

    def chiudi(tid, righe):
        c = corse.get(tid)
        if c is None:
            return
        lid, dire, titolo, forma, servizio = c
        if servizio not in utili:
            return
        senza_stop_times.discard(tid)
        righe.sort(key=lambda r: r[0])
        # verifica per giorno di calendario: i passaggi grezzi, prima di qualunque scarto
        if nel[servizio]:
            tg, rotta = tratti_grezzi(righe)
            dest = None
            if ad.titolo_nel_percorso and righe:
                dest = getattr(ad, "_nomi", {}).get(righe[-1][1], "")
            grezzo.corsa(lid, dire, dest, tg, nel[servizio], rotta or tid in malformate)
        if tid in malformate:
            scartate["righe malformate"] += 1
            scartate_elenco.append((lid, tid, "righe malformate: " + malformate[tid]))
            return
        righe_fuori[0] += sum(1 for r in righe if r[1] not in fermate)
        validi, motivo, corti = [], None, 0
        for tenute, dest in ad.pezzi(righe, fermate):
            prep, m = prepara_corsa(tenute, coord, ad.min_fermate)
            if prep is not None:
                # il tratto scritto e' aperto se la corsa ha fermate prima (fuori Roma) o dopo (prosegue fuori Roma)
                aperto = (int(tenute[0] is not righe[0]), int(tenute[-1] is not righe[-1]))
                validi.append((prep, dest, all(r[3] is not None for r in tenute), aperto))
            elif len(tenute) < ad.min_fermate:
                corti += 1
            else:
                motivo = m  # un tratto con orari rotti scarta tutta la corsa
        if motivo is not None or not validi:
            if motivo is None:
                motivo = "fuori dall'area" if len(righe) >= 2 else "meno di due fermate"
            scartate[motivo] += 1
            scartate_elenco.append((lid, tid, motivo))
            return
        pezzi_corti[0] += corti
        if len(validi) > 1:
            pezzi_in_piu[servizio] += len(validi) - 1
        for k, (prep, dest, metri_veri, aperto) in enumerate(validi):
            pid = tid if len(validi) == 1 else f"{tid}~{k + 1}"
            aggiungi(pid, lid, dire, titolo if dest is None else dest, forma, servizio, prep, metri_veri, aperto)

    def aggiungi(tid, lid, dire, titolo, forma, servizio, prep, metri_veri, aperto=(0, 0)):
        fermate_c, secondi, metri, tp = prep
        if len(rapporti_unita) < 3000 and metri_veri and metri[-1] > 0:
            dritta = sum(
                metri_in_linea_d_aria(coord[a], coord[b])
                for a, b in zip(fermate_c, fermate_c[1:]) if a in coord and b in coord
            )
            if dritta > 0:
                rapporti_unita.append(metri[-1] / dritta)
        chiave = (lid, dire, fermate_c, tp, metri) + ((titolo, aperto) if ad.titolo_nel_percorso else ())
        pc = percorsi.get(chiave)
        if pc is None:
            pc = percorsi[chiave] = Percorso(lid, dire, fermate_c, tp, aperto if ad.titolo_nel_percorso else (0, 0))
            pc.metri = metri
        pc.n_tutte += 1
        pc.forme[forma] += 1
        pc.titoli[titolo] += 1
        for f in set(fermate_c):
            fermata_linee[f].add(lid)
        date_c = nel[servizio]
        if date_c:
            ass = [minuti(secondi[i]) for i in tp]
            delta = tuple(b - a for a, b in zip(ass, ass[1:]))
            for D in date_c:
                corse_tip[(lid, D)].append((chiave, ass[0], delta, tid))
            tempi[tid] = array("i", secondi)
            titoli[tid] = titolo
            forme[tid] = forma

    nome_file = "stop_times.txt"
    with sorgente.apri("stop_times") as f:
        lettore = csv.reader(f)
        intest = next(lettore)
        ix = {n: i for i, n in enumerate(intest)}
        i_t, i_arr, i_dep = ix["trip_id"], ix["arrival_time"], ix["departure_time"]
        i_s, i_q = ix["stop_id"], ix["stop_sequence"]
        i_d, i_p = ix.get("shape_dist_traveled"), ix.get("timepoint")
        largo = max(i_t, i_arr, i_dep, i_s, i_q)
        corrente, righe = None, []
        for numero, r in enumerate(lettore, start=2):
            if len(r) <= largo:
                tid = r[i_t] if len(r) > i_t else ""
                malformate.setdefault(tid, f"{nome_file} riga {numero}: {len(r)} campi")
                continue
            tid = r[i_t]
            if tid != corrente:
                if corrente is not None and corrente not in spezzate:
                    chiudi(corrente, righe)
                corrente, righe = tid, []
            c = corse.get(tid)
            if c is None or c[4] not in utili:
                continue
            sec = ora_in_secondi(r[i_dep] or r[i_arr])
            dist = None
            if i_d is not None and r[i_d] != "":
                try:
                    dist = float(r[i_d])
                except ValueError:
                    dist = None
            tpv = r[i_p].strip() == "1" if i_p is not None else False
            try:
                seq = int(r[i_q])
            except ValueError:
                malformate.setdefault(tid, f"{nome_file} riga {numero}: stop_sequence {r[i_q]!r}")
                continue
            if (r[i_dep] or r[i_arr]) and sec is None:
                malformate.setdefault(tid, f"{nome_file} riga {numero}: orario {r[i_dep] or r[i_arr]!r}")
            riga = (seq, pre + r[i_s] if pre else r[i_s], sec, dist, tpv)
            if tid in spezzate:
                sospese[tid].append(riga)
            else:
                righe.append(riga)
        if corrente is not None and corrente not in spezzate:
            chiudi(corrente, righe)
    for tid, righe in sospese.items():
        chiudi(tid, righe)
    log(f"  stop_times letto in {time.time() - t0:.0f} s; righe verso fermate non tenute: {righe_fuori[0]}"
        + (f"; corse spezzate in piu' tratti: pezzi in piu' {sum(pezzi_in_piu.values())}, tratti di una fermata non scritti {pezzi_corti[0]}"
           if pezzi_in_piu or pezzi_corti[0] else ""))
    # soglia sugli scarti per orari o righe rotte (non conta "fuori dall'area": e' la regola del confine)
    rotte = {k: v for k, v in scartate.items() if k != "fuori dall'area"}
    nella_finestra = sum(1 for c in corse.values() if nel.get(c[4]))
    if rotte:
        esempi = [e for e in scartate_elenco if not e[2].startswith("fuori")][:5]
        log(f"  ATTENZIONE: feed {ad.nome}, corse scartate per orari o righe rotte: {dict(rotte)}, per esempio {esempi}")
        if sum(rotte.values()) > max(SOGLIA_SCARTI_MIN, SOGLIA_SCARTI * nella_finestra):
            raise FeedSaltato(f"Feed {ad.nome}: {sum(rotte.values())} corse scartate per orari o righe rotte su {nella_finestra} "
                              f"della finestra (oltre lo {100 * SOGLIA_SCARTI:.1f}%): {dict(rotte)}; per esempio {esempi[:3]}")
    # linee-data incerte: due orari alternativi attivi lo stesso giorno; la linea quel giorno non ha orari
    coppie = sum(1 for (lid, D), lst in corse_tip.items() if lst)
    incerte = trova_incerte(corse_tip, tempi, lambda t: corse[t.split("~")[0]][4], lambda t: nome_corsa.get(t.split("~")[0]))
    tolte_incerte = Counter()
    notti = {}  # (linea, giorno di calendario C) -> (minuto di fine, motivo, numero): notte incerta da mezzanotte a fine
    for (lid, D), info in incerte.items():
        lst = corse_tip.pop((lid, D))
        tolte_incerte[D] += len(lst)
        # la coda del giorno incerto (dopo mezzanotte) e' la notte di D+1: non si sa, notte incerta fino alla sua fine
        coda = [minuti(x) - 1440 for e in lst for x in tempi[e[3]] if minuti(x) >= 1440]
        if coda:
            notti[(lid, D + datetime.timedelta(days=1))] = (max(coda) + 1, "dopo-incerto", len(coda))
    pulizia = pulisci_notti(corse_tip, tempi, percorsi, finestra_ok, titoli, forme, ad.titolo_nel_percorso, incerte, notti)
    for (lid, D), info in sorted(incerte.items(), key=lambda x: (x[0][1], x[0][0])):
        log(f"  linea-data incerta: {lid} {D}: famiglie {info[0]} ({info[2]} corse) e {info[1]} ({info[3]} corse), "
            f"{info[4]} corse della piu' piccola con una sorella diversa nell'altra: niente orari quel giorno")
    if incerte and len(incerte) > max(SOGLIA_INCERTE_MIN, SOGLIA_INCERTE * coppie):
        raise FeedSaltato(f"Feed {ad.nome}: {len(incerte)} linee-data incerte su {coppie} (oltre il "
                          f"{100 * SOGLIA_INCERTE:.0f}%): troppe per nasconderle, il feed va guardato a mano")
    # orizzonte per gestore: oltre l'ultima data con corse di un gestore le sue linee non hanno dati (non "non passano")
    orizzonte = {}  # gestore -> ultima data con corse di una sua linea, su tutto il calendario del feed
    for lid, conti in per_linea_servizio.items():
        ultime = [max(servizio_date[s]) for s in conti if servizio_date.get(s)]
        if ultime and lid in linee:
            g = linee[lid]["a"]
            orizzonte[g] = max(orizzonte.get(g, ultime[0]), max(ultime))
    nd = defaultdict(dict)  # linea -> {data iso: "assente" | "incerto"}
    for lid, L in linee.items():
        fine = orizzonte.get(L["a"])
        for D in date_finestra:
            if stati[D] != "ok" or fine is None or D > fine:
                nd[lid][D.isoformat()] = "assente"
            elif (lid, D) in incerte:
                nd[lid][D.isoformat()] = "incerto"
    oltre = Counter(L["a"] for lid, L in linee.items() for D in date_finestra
                    if stati[D] == "ok" and orizzonte.get(L["a"]) and D > orizzonte[L["a"]])
    log("  orizzonte per gestore (ultima data con corse): " + ", ".join(f"{g} {d}" for g, d in sorted(orizzonte.items()))
        + (f"; linee-data oltre l'orizzonte, senza dati: {dict(oltre)}" if oltre else ""))
    # dopo un giorno senza dati ("assente") la notte dopo non si puo' dare per vuota: notte incerta fino alla fine della
    # coda piu' lunga che la linea ha nei giorni della finestra con dati (una linea senza corse dopo mezzanotte: niente)
    fine_coda = {}
    for (lid, D), lst in corse_tip.items():
        for e in lst:
            m = minuti(tempi[e[3]][-1])
            if m >= 1440:
                fine_coda[lid] = max(fine_coda.get(lid, 0), m - 1440 + 1)
    for lid in linee:
        for D in date_finestra[:-1]:
            C = D + datetime.timedelta(days=1)
            if nd[lid].get(D.isoformat()) == "assente" and C.isoformat() not in nd[lid] and lid in fine_coda:
                vecchia = notti.get((lid, C))
                if vecchia is None or vecchia[0] < fine_coda[lid]:
                    notti[(lid, C)] = (fine_coda[lid], "dopo-assente", 0)
    # niente notti fuori dalla finestra (la prima data, ieri, la lente non la mostra). Una notte incerta resta anche
    # su un giorno gia' in nd: dice che nemmeno la coda del giorno prima si conosce. Niente cascata: la notte incerta
    # non rende incerto il giorno di servizio
    finestra_iso = {d.isoformat() for d in date_finestra[1:]}
    for k in [k for k in notti if k[1].isoformat() not in finestra_iso]:
        del notti[k]
    for (lid, C), (fine, motivo, n) in notti.items():
        if motivo != "divergente" and corse_tip.get((lid, C)):  # la divergente ha gia' tolto le due copie
            lst = corse_tip[(lid, C)]
            via = {k: {i for i, x in enumerate(tempi[e[3]]) if minuti(x) < fine} for k, e in enumerate(lst)}
            corse_tip[(lid, C)] = _riduci(lst, via, C, "m", tempi, percorsi, titoli, forme, pulizia[C])
    tenute = {e[3] for lst in corse_tip.values() for e in lst}
    for tid in [t for t in tempi if t not in tenute]:
        del tempi[tid]
    for pc in percorsi.values():
        pc.n_tip = 0
    for lst in corse_tip.values():
        for e in lst:
            percorsi[e[0]].n_tip += 1
    for (lid, C), (fine, motivo, n) in sorted(notti.items(), key=lambda x: (x[0][1], x[0][0])):
        log(f"  notte incerta: {lid} {C} fino alle {fine // 60:02d}:{fine % 60:02d} ({motivo}"
            + (f", {n} passaggi" if n else "") + ")")
    if ad.solo_linee_con_percorsi:
        con = {pc.linea for pc in percorsi.values()}
        vuote = sorted(l for l in linee if l not in con)
        for l in vuote:
            del linee[l]
        if vuote:
            log(f"  linee senza nessun tratto scritto, tolte: {len(vuote)} ({', '.join(vuote[:5])}{', ...' if len(vuote) > 5 else ''})")
    # parita' col feed, data per data: ogni corsa del calendario e' nei file o fra gli scarti contati
    parita = {}
    servizi_scartate = Counter()
    for _, tid, _ in scartate_elenco:
        servizi_scartate[corse[tid][4]] += 1
    servizi_senza = Counter(corse[t][4] for t in senza_stop_times)
    for D in finestra_ok:
        scart = sum(n for s, n in servizi_scartate.items() if D in servizio_date.get(s, ()))
        senza = sum(n for s, n in servizi_senza.items() if D in servizio_date.get(s, ()))
        nei_file = sum(len(lst) for (lid, d), lst in corse_tip.items() if d == D)
        extra = sum(n for s, n in pezzi_in_piu.items() if D in servizio_date.get(s, ())) + pulizia[D]["frammenti_in_piu"]
        q = {"feed": corse_per_data[D], "pezzi_in_piu": extra, "file": nei_file, "gemelle": pulizia[D]["gemelle"],
             "identiche": pulizia[D]["identiche"], "incerte": tolte_incerte[D] + pulizia[D]["incerte"] + pulizia[D]["notte_tolte"], "scartate": scart, "senza_stop_times": senza}
        q["resto"] = q["feed"] + extra - sum(q[k] for k in ("file", "gemelle", "identiche", "incerte", "scartate", "senza_stop_times"))
        parita[D] = q
    data_feed, da = sorgente.data()
    return {
        "ad": ad, "sorgente": sorgente, "parita": parita, "pulizia": pulizia, "stati": stati,
        "finestra_ok": finestra_ok, "data_feed": data_feed, "data_da": da,
        "calendario": (tutte_date[0], tutte_date[-1]) if tutte_date else None,
        "servizio": (min(d for d, n in corse_per_data.items() if n), max(d for d, n in corse_per_data.items() if n))
        if any(corse_per_data.values()) else None,
        "linee": linee, "fermate": fermate, "percorsi": percorsi, "fermata_linee": fermata_linee,
        "corse_tip": corse_tip, "tempi": tempi, "scartate": scartate, "scartate_elenco": scartate_elenco,
        "date_linea": date_linea, "prima_data": prima_data, "corse_per_data": corse_per_data,
        "corse": corse, "senza_stop_times": senza_stop_times, "rapporti_unita": rapporti_unita,
        "spezzate": spezzate, "futuri": futuri, "righe_fuori": righe_fuori[0], "grezzo": grezzo,
        "incerte": incerte, "nd": nd, "orizzonte": orizzonte, "notti": notti,
        # corse (o pezzi) che proseguono oltre l'ultima fermata scritta: li' si sale (passaggi della fermata)
        "prosegue": {e[3] for lst in corse_tip.values() for e in lst if percorsi[e[0]].ap[1]},
    }


# ---------------------------------------------------------------- costruzione dei file


def carica_forme(sorgente, forme_servono):
    """Punti dei soli shape che servono, ordinati per shape_pt_sequence."""
    punti = defaultdict(list)
    if not sorgente.esiste("shapes"):
        return {}
    for r in sorgente.righe("shapes"):
        if r["shape_id"] in forme_servono:
            punti[r["shape_id"]].append((int(r["shape_pt_sequence"]), float(r["shape_pt_lat"]), float(r["shape_pt_lon"])))
    return {k: [(la, lo) for _, la, lo in sorted(v)] for k, v in punti.items()}


def geometria(punti):
    if len(punti) < 2:
        return []
    return comprimi(semplifica(punti, TOLLERANZA_GEOMETRIA_M))


def ricostruisci_orari(metri, tp, partenza, delta):
    """Orario in secondi di ogni fermata di una corsa, dai soli timepoint (come fa il browser):
    interpolazione lineare sui metri fra i due timepoint che contengono la fermata."""
    t = [partenza * 60]
    for d in delta:
        t.append(t[-1] + d * 60)
    out = [float(t[0])] * len(metri)  # un percorso di una fermata: l'orario e' la partenza
    for j in range(len(tp) - 1):
        a, b = tp[j], tp[j + 1]
        ma, mb = metri[a], metri[b]
        for i in range(a, b + 1):
            if mb > ma:
                f = (metri[i] - ma) / (mb - ma)
            else:
                f = 1.0 if i == b else 0.0
            out[i] = t[j] + (t[j + 1] - t[j]) * f
    return out


def fascia(minuto):
    """Indice della fascia (FASCE) di un orario in minuti del giorno di servizio, None se fuori (prima delle 7, dalle 24)."""
    for i, (a, b) in enumerate(FASCE):
        if a * 60 <= minuto < b * 60:
            return i
    return None


def per_ora(n, i):
    """Conteggio nella fascia i -> all'ora, con un decimale (intero se tondo)."""
    v = round(n / (FASCE[i][1] - FASCE[i][0]), 1)
    return int(v) if v == int(v) else v


def passaggi_blocco(blocco, percorsi_file):
    """Da un blocco di un file di linea: corse per direzione e fascia (partenza dal capolinea) e passaggi per
    fermata e fascia (orario mostrato a ogni fermata tranne l'ultima, dove non si sale; l'ultima conta se la corsa
    prosegue oltre, "ap" [.., 1]: si sale anche li')."""
    corse = defaultdict(lambda: [0] * len(FASCE))
    fermate = defaultdict(lambda: [0] * len(FASCE))
    for riga in blocco:
        p = percorsi_file[riga[0]]
        i = fascia(riga[1])
        if i is not None:
            corse[p["d"]][i] += 1
        orari = ricostruisci_orari(p["m"], p["tp"], riga[1], riga[2:])
        ultima = len(p["f"]) if p.get("ap", (0, 0))[1] else len(p["f"]) - 1
        for k in range(ultima):
            i = fascia(minuti(orari[k]))
            if i is not None:
                fermate[p["f"][k]][i] += 1
    return corse, fermate


def id_generazione(generato):
    """Identificativo di una generazione, uguale in tutti i file di un giro: l'ora di generazione a cifre
    (2026-11-11T02:32:07+01:00 -> "20261111023207"). Due giri dello stesso giorno hanno lo stesso rif ma gen diversi."""
    return generato.strftime("%Y%m%d%H%M%S")


def costruisci(feeds, rif, giorno_freq, log=print, gen=""):
    """Dai feed letti (lista di dati di leggi_feed) ai file, come dizionari Python prima della scrittura."""
    date = finestra(rif)
    linee, percorsi, fermate, fermata_linee = {}, {}, {}, defaultdict(set)
    corse_tip, date_linea, prima_data = {}, {}, {}
    geo = {}
    nd, ni = {}, defaultdict(dict)
    for dati in feeds:
        nd.update(dati.get("nd", {}))
        for (lid, C), (fine, motivo, _) in dati.get("notti", {}).items():
            ni[lid][C.isoformat()] = [fine, motivo]
        gia = {x.lower() for x in linee}
        for lid in dati["linee"]:
            if lid.lower() in gia:
                raise SystemExit(f"Id di linea {lid} ripetuto (fra i feed, o nello stesso feed con altre maiuscole): "
                                 "il file linee/<id>.json si sovrascriverebbe su un disco che non distingue le maiuscole")
            gia.add(lid.lower())
        for sid in dati["fermate"]:
            if sid in fermate:
                raise SystemExit(f"Id di fermata {sid} ripetuto fra i feed: serve un prefisso")
        linee.update(dati["linee"])
        percorsi.update(dati["percorsi"])
        fermate.update(dati["fermate"])
        for k, v in dati["fermata_linee"].items():
            fermata_linee[k] |= v
        corse_tip.update(dati["corse_tip"])
        date_linea.update(dati["date_linea"])
        prima_data.update(dati["prima_data"])
        forme_servono = {max(pc.forme, key=lambda k: (pc.forme[k], k)) for pc in dati["percorsi"].values() if pc.forme}
        forme = carica_forme(dati["sorgente"], forme_servono)
        if isinstance(getattr(dati["ad"], "tracciati", None), Counter):
            dati["ad"].tracciati.clear()
        for pc in dati["percorsi"].values():
            sid = max(pc.forme, key=lambda k: (pc.forme[k], k))
            coord_f = [(dati["fermate"][f]["lat"], dati["fermate"][f]["lon"]) for f in pc.fermate]
            geo[id(pc)] = geometria(dati["ad"].forma(forme.get(sid, []), coord_f))
    for lid in linee:
        if not ID_SICURO.match(lid):
            raise SystemExit(f"Id di linea {lid!r} non sicuro in un nome di file: serve un altro prefisso o una sigla pulita")
    per_linea = defaultdict(list)
    for pc in percorsi.values():
        per_linea[pc.linea].append(pc)
    for lst in per_linea.values():
        lst.sort(key=lambda p: (-p.n_tip, -p.n_tutte, p.dire, p.fermate, p.tp, p.metri))
    ordine = sorted(linee, key=lambda r: (ORDINE_TIPI[linee[r]["t"]], chiave_naturale(linee[r]["id"]), r))
    indice = {r: i for i, r in enumerate(ordine)}
    posizioni = defaultdict(list)  # (feed, tid) -> [(linea, data, posizione nel blocco)] per la verifica
    file_linea = {}
    voci = []
    senza_corse, festive, con_dal = [], [], []
    passaggi = defaultdict(lambda: [0] * len(FASCE))
    for lid in ordine:
        L = linee[lid]
        lista = per_linea.get(lid, [])
        pos_percorso = {id(pc): i for i, pc in enumerate(lista)}
        p_out = []
        for pc in lista:
            titolo = max(pc.titoli, key=lambda k: (pc.titoli[k], k))
            h = normalizza_nome(titolo) or nome_fermata(fermate.get(pc.fermate[-1], {}), pc.fermate[-1])
            p_out.append({
                "d": int(pc.dire), "h": h, "f": list(pc.fermate), "m": list(pc.metri),
                "tp": list(pc.tp), "g": geo[id(pc)],
            })
            if any(pc.ap):
                p_out[-1]["ap"] = list(pc.ap)
        blocchi, bd, k = [], {}, {}
        chiavi_blocchi = {}
        for D in date:
            lst = corse_tip.get((lid, D))
            if not lst:
                continue
            lst = sorted(lst, key=lambda x: (x[1], pos_percorso[id(percorsi[x[0]])], x[3]))
            righe = [[pos_percorso[id(percorsi[ch])], start, *delta] for ch, start, delta, _ in lst]
            ch_b = json.dumps(righe, separators=(",", ":"))
            if ch_b not in chiavi_blocchi:
                chiavi_blocchi[ch_b] = len(blocchi)
                blocchi.append(righe)
            bd[D.isoformat()] = chiavi_blocchi[ch_b]
            k[D.isoformat()] = len(righe)
            for n, (ch, start, delta, tid) in enumerate(lst):
                posizioni[(L["fo"], tid)].append((lid, D, n))
        if not k:
            senza_corse.append(lid)
        # frequenze nel giorno di riferimento
        direzioni = sorted({int(pc.dire) for pc in lista})
        fq_conti, f_conti = ({}, {})
        nd_l = {d: nd[lid][d] for d in sorted(nd.get(lid, {}))}
        if giorno_freq.isoformat() in bd:
            fq_conti, f_conti = passaggi_blocco(blocchi[bd[giorno_freq.isoformat()]], p_out)
        fq = {str(d): [per_ora(fq_conti.get(d, [0] * len(FASCE))[i], i) for i in range(len(FASCE))] for d in direzioni}
        if giorno_freq.isoformat() in nd_l:
            fq = {}  # il giorno delle frequenze la linea non ha dati (incerta o oltre l'orizzonte): frequenze non calcolabili
        for sid, conti in f_conti.items():
            for i, n in enumerate(conti):
                passaggi[sid][i] += n
        sottotipi = []
        if L["notturna"]:
            sottotipi.append("notturna")
        dl = date_linea.get(lid, set())
        if dl and all(tipo_giorno(d) == "fes" for d in dl):
            sottotipi.append("festiva")
            festive.append(lid)
        g = []
        for d in direzioni:
            principale = next(pc for pc in lista if int(pc.dire) == d)
            g.append(geo[id(principale)])
        voce = {
            "id": lid, "t": L["t"], "s": sottotipi, "n": nome_linea(L["nome"], lista, fermate), "a": L["a"],
            "fo": L["fo"], "c": L["c"], "k": k, "fq": fq, "g": g,
        }
        ni_l = {d: ni[lid][d] for d in sorted(ni.get(lid, {}))}
        if nd_l:
            voce["nd"] = nd_l
        if ni_l:
            voce["ni"] = ni_l
        if L.get("sg"):
            voce["sg"] = L["sg"]
        prima = prima_data.get(lid)
        if not k and prima is not None:
            voce["dal"] = prima.isoformat()
            con_dal.append(lid)
        voci.append(voce)
        file_linea[lid] = {"v": FORMATO, "id": lid, "rif": rif.isoformat(), "gen": gen, "p": p_out, "b": blocchi, "bd": bd}
        if nd_l:
            file_linea[lid]["nd"] = nd_l
        if ni_l:
            file_linea[lid]["ni"] = ni_l
    linee_json = {"v": FORMATO, "rif": rif.isoformat(), "gen": gen, "date": [d.isoformat() for d in date], "l": voci}
    maschera_linea = {}
    for lid in ordine:
        m = MASCHERA_TIPO[linee[lid]["t"]]
        if linee[lid]["notturna"]:
            m |= MASCHERA_NOTTURNA
        maschera_linea[lid] = m
    f_out = []
    senza_linee = []
    solo_servite = {sid for dati in feeds if dati["ad"].solo_linee_con_percorsi for sid in dati["fermate"]}
    tolte = sorted(sid for sid in solo_servite if not fermata_linee.get(sid))
    for sid in tolte:
        del fermate[sid]
        for dati in feeds:
            dati["fermate"].pop(sid, None)
    if tolte:
        log(f"  fermate dentro Roma senza nessun tratto scritto, tolte: {len(tolte)} ({', '.join(tolte[:8])}{', ...' if len(tolte) > 8 else ''})")
    for sid in sorted(fermate):
        F = fermate[sid]
        rs = sorted(indice[r] for r in fermata_linee.get(sid, ()))
        mask = 0
        for r in fermata_linee.get(sid, ()):
            mask |= maschera_linea[r]
        if not rs:
            senza_linee.append(sid)
        conti = passaggi.get(sid, [0] * len(FASCE))
        f_out.append([
            sid, nome_fermata(F, sid), round(F["lat"] * 1e5), round(F["lon"] * 1e5), rs, mask,
            [per_ora(n, i) for i, n in enumerate(conti)],
        ])
    fermate_json = {"v": FORMATO, "rif": rif.isoformat(), "gen": gen, "f": f_out}
    return {
        "linee": linee_json, "fermate": fermate_json, "file_linea": file_linea, "posizioni": posizioni,
        "senza_corse": senza_corse, "senza_linee": senza_linee, "festive": festive, "con_dal": con_dal,
    }


def nome_linea(lungo, percorsi_linea, fermate):
    """route_long_name se c'e' ed e' sensato; altrimenti i capolinea del percorso principale."""
    if lungo and lungo.strip(" _-"):
        pezzi = [p for p in re.split(r"\s+-\s+", lungo.strip()) if p.strip(" _")]
        pezzi = [normalizza_nome(re.sub(r"-\s+", "/", p)) for p in pezzi]
        if len(pezzi) == 2 and pezzi[0] != pezzi[1]:
            return f"{pezzi[0]} / {pezzi[1]}"
        if len(pezzi) == 1 and pezzi[0]:
            return pezzi[0]
    if not percorsi_linea:
        return normalizza_nome(lungo) if lungo and lungo.strip(" _-") else ""
    pc = percorsi_linea[0]
    a = nome_fermata(fermate.get(pc.fermate[0], {}), pc.fermate[0])
    b = nome_fermata(fermate.get(pc.fermate[-1], {}), pc.fermate[-1])
    return a if a == b else f"{a} / {b}"


def manifest(feeds, risultato, rif, giorno_freq, ripiego, pesi, generato, saltati=None):
    linee = risultato["linee"]["l"]
    date = finestra(rif)
    per_tipo = Counter(l["t"] for l in linee)
    massimo = max(((k, v[0]) for k, v in pesi.items() if k.startswith("linee/")), key=lambda x: (x[1], x[0]), default=("", 0))
    file_l = [v for k, v in pesi.items() if k.startswith("linee/")]
    return {
        "v": FORMATO,
        "generato": generato.isoformat(),
        "rif": rif.isoformat(),
        "gen": id_generazione(generato),
        "date": [d.isoformat() for d in date],
        "frequenze": {"giorno": giorno_freq.isoformat(), "ripiego": ripiego, "fasce": [list(f) for f in FASCE]},
        "feed": {
            dati["ad"].nome: {
                "nome": dati["ad"].nome_breve, "fonte": dati["ad"].fonte, "licenza": dati["ad"].licenza,
                "pagina": dati["ad"].pagina, "url": dati["ad"].url,
                "data": dati["data_feed"].isoformat(),
                "calendario": [d.isoformat() for d in dati["calendario"]] if dati["calendario"] else [],
                "servizio": [d.isoformat() for d in dati["servizio"]] if dati["servizio"] else [],
                "date": {d.isoformat(): dati["stati"][d] for d in date},
                "gestori": {g: d.isoformat() for g, d in sorted(dati["orizzonte"].items())},
                "linee": len(dati["linee"]), "fermate": len(dati["fermate"]),
                "incerte": sorted([lid, D.isoformat()] for (lid, D) in dati["incerte"]),
                "notti": sorted([lid, C.isoformat(), fine, motivo] for (lid, C), (fine, motivo, _) in dati["notti"].items()),
            } for dati in feeds
        },
        "saltati": dict(saltati or {}),
        "conteggi": {
            "linee": {t: per_tipo.get(t, 0) for t in TIPI_LINEA},
            "fermate": len(risultato["fermate"]["f"]),
            "corse": {d.isoformat(): sum(l["k"].get(d.isoformat(), 0) for l in linee) for d in date},
            "senza_corse": len(risultato["senza_corse"]),
        },
        "pesi": {
            "linee.json": list(pesi["linee.json"]), "fermate.json": list(pesi["fermate.json"]),
            "linee": [len(file_l), sum(v[0] for v in file_l), sum(v[1] for v in file_l)],
            "massimo": [massimo[0], massimo[1]],
        },
    }


# ---------------------------------------------------------------- scrittura e verifica


def json_compatto(obj):
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def scrivi(cartella, risultato):
    """Scrive linee.json, fermate.json e linee/ in una cartella vuota (quella di appoggio). Ritorna i pesi."""
    cartella = Path(cartella)
    (cartella / "linee").mkdir(parents=True, exist_ok=True)
    pesi = {}
    for nome, obj in (("linee.json", risultato["linee"]), ("fermate.json", risultato["fermate"])):
        b = json_compatto(obj)
        (cartella / nome).write_bytes(b)
        pesi[nome] = (len(b), len(gzip.compress(b, 9)))
    for sigla, obj in risultato["file_linea"].items():
        b = json_compatto(obj)
        (cartella / "linee" / f"{sigla}.json").write_bytes(b)
        pesi[f"linee/{sigla}.json"] = (len(b), len(gzip.compress(b, 9)))
    return pesi


def pubblica(appoggio, out):
    """Sposta i file verificati dalla cartella di appoggio all'uscita. Tocca solo manifest.json, linee.json,
    fermate.json e linee/ (che e' tutta di questo script); il manifest per ultimo."""
    appoggio, out = Path(appoggio), Path(out)
    vecchia = out / ".prepara_gtfs-vecchia"
    if vecchia.exists():
        shutil.rmtree(vecchia)
    if (out / "linee").exists():
        (out / "linee").rename(vecchia)
    (appoggio / "linee").rename(out / "linee")
    for nome in ("linee.json", "fermate.json", "manifest.json"):
        os.replace(appoggio / nome, out / nome)
    if vecchia.exists():
        shutil.rmtree(vecchia)
    appoggio.rmdir()


def verifica_ricostruzione(cartella, risultato, feeds, log=print):
    """Rilegge da disco i file di linea e confronta l'orario di ogni fermata di ogni corsa di ogni data con
    stop_times. Controlla anche che ogni data con corse punti al blocco giusto (bd) e a nient'altro."""
    cartella = Path(cartella)
    tempi = {d["ad"].nome: d["tempi"] for d in feeds}
    caricati = {}

    def carica(sigla):
        if sigla not in caricati:
            caricati[sigla] = json.loads((cartella / "linee" / f"{sigla}.json").read_text(encoding="utf-8"))
        return caricati[sigla]

    distribuzione = Counter()
    soglie = [(5, "fino a 5 s"), (15, "5-15 s"), (30, "15-30 s"), (45, "30-45 s"), (60, "45-60 s")]
    per_data = defaultdict(lambda: [0, 0])
    per_feed = defaultdict(lambda: defaultdict(lambda: [0, 0]))
    massimo = (0.0, None)
    peggiori = []
    cache = {}
    date_attese = defaultdict(set)
    for (feed, tid), voci in risultato["posizioni"].items():
        secondi = tempi[feed][tid]
        for sigla, D, n in voci:
            f = carica(sigla)
            iso = D.isoformat()
            date_attese[sigla].add(iso)
            if iso not in f["bd"]:
                raise SystemExit(f"Verifica: la linea {sigla} non ha il blocco del {iso}")
            b = f["bd"][iso]
            chiave = (sigla, b, n, feed, tid)
            if chiave not in cache:
                riga = f["b"][b][n]
                p = f["p"][riga[0]]
                if len(p["f"]) != len(secondi):
                    raise SystemExit(f"Verifica: la corsa {tid} ha {len(secondi)} fermate, il percorso {len(p['f'])}")
                orari = ricostruisci_orari(p["m"], p["tp"], riga[1], riga[2:])
                cache[chiave] = [abs(minuti(orari[i]) * 60 - vero) for i, vero in enumerate(secondi)]
            for i, errore in enumerate(cache[chiave]):
                per_data[iso][0] += 1
                per_feed[feed][iso][0] += 1
                if errore <= ERRORE_MAX_S:
                    per_data[iso][1] += 1
                    per_feed[feed][iso][1] += 1
                for limite, nome in soglie:
                    if errore <= limite:
                        distribuzione[nome] += 1
                        break
                else:
                    distribuzione["oltre 60 s"] += 1
                    if len(peggiori) < 2000:
                        peggiori.append((errore, sigla, iso, tid, i))
                if errore > massimo[0]:
                    massimo = (errore, (sigla, iso, tid, i))
    for sigla in risultato["file_linea"]:
        if set(carica(sigla)["bd"]) != date_attese.get(sigla, set()):
            raise SystemExit(f"Verifica: la linea {sigla} ha blocchi per date senza corse, o le manca una data")
    totale = sum(v[0] for v in per_data.values())
    ok = sum(v[1] for v in per_data.values())
    quota = ok / totale if totale else 0.0
    log("Ricostruzione (orario mostrato, al minuto, contro stop_times), data per data:")
    for iso in sorted(per_data):
        t, o = per_data[iso]
        log(f"  {iso}: righe {t:>9}, entro 60 s {100 * o / max(t, 1):7.3f}%")
    for _, nome in soglie + [(None, "oltre 60 s")]:
        n = distribuzione.get(nome, 0)
        log(f"  {nome:>10}: {n:>9}  {100 * n / max(totale, 1):7.3f}%")
    log(f"  righe confrontate: {totale}; entro 60 s: {100 * quota:.3f}%; errore massimo: {massimo[0]:.0f} s {massimo[1]}")
    if peggiori:
        peggiori.sort(reverse=True)
        conti = Counter(p[1] for p in peggiori)
        log("  linee con piu' righe oltre 60 s: " + ", ".join(f"{l} ({n})" for l, n in conti.most_common(8)))
        for e, sigla, iso, tid, i in peggiori[:5]:
            log(f"    peggiore: linea {sigla} {iso} corsa {tid} fermata #{i}: {e:.0f} s")
    sotto = [iso for iso, (t, o) in per_data.items() if t and o / t < SOGLIA_RICOSTRUZIONE]
    falliti = {}
    for feed, per_data in per_feed.items():
        sf = sorted(iso for iso, (t, o) in per_data.items() if t and o / t < SOGLIA_RICOSTRUZIONE)
        if sf:
            falliti[feed] = f"ricostruzione sotto il {100 * SOGLIA_RICOSTRUZIONE}% entro 60 s nelle date {sf}"
    return {"totale": totale, "quota": quota, "massimo": massimo, "distribuzione": dict(distribuzione),
            "per_data": {k: tuple(v) for k, v in per_data.items()}, "sotto_soglia": sotto, "falliti": falliti,
            "per_feed": {f: {k: tuple(v) for k, v in per_data.items()} for f, per_data in per_feed.items()}}


def verifica_frequenze(cartella, risultato, feeds, giorno, log=print):
    """Le frequenze scritte negli indici coincidono con quelle ricalcolate dai file di linea riletti da disco;
    quelle dal feed grezzo (orari veri, al minuto) stanno entro TOLLERANZA_FREQUENZE per fascia su tutta la rete."""
    cartella = Path(cartella)
    linee = json.loads((cartella / "linee.json").read_text(encoding="utf-8"))
    fermate = json.loads((cartella / "fermate.json").read_text(encoding="utf-8"))
    iso = giorno.isoformat()
    da_file = defaultdict(lambda: [0] * len(FASCE))
    differenze = []
    file_caricati = {}
    for l in linee["l"]:
        f = json.loads((cartella / "linee" / f"{l['id']}.json").read_text(encoding="utf-8"))
        file_caricati[l["id"]] = f
        corse, ferm = ({}, {})
        if iso in f["bd"]:
            corse, ferm = passaggi_blocco(f["b"][f["bd"][iso]], f["p"])
        direzioni = sorted({p["d"] for p in f["p"]})
        attese = {str(d): [per_ora(corse.get(d, [0] * len(FASCE))[i], i) for i in range(len(FASCE))] for d in direzioni}
        if iso in l.get("nd", {}):
            attese = {}
        if attese != l["fq"]:
            differenze.append(("linea", l["id"], l["fq"], attese))
        for sid, conti in ferm.items():
            for i, n in enumerate(conti):
                da_file[sid][i] += n
    for r in fermate["f"]:
        attese = [per_ora(n, i) for i, n in enumerate(da_file.get(r[0], [0] * len(FASCE)))]
        if attese != r[6]:
            differenze.append(("fermata", r[0], r[6], attese))
    if differenze:
        raise SystemExit(f"Frequenze negli indici diverse da quelle dei file di linea ({len(differenze)}): {differenze[:4]}")
    # contro il feed grezzo: orari veri delle corse del giorno, arrotondati al minuto
    grezzo = [0] * len(FASCE)
    tempi = {d["ad"].nome: d["tempi"] for d in feeds}
    prosegue = {d["ad"].nome: d.get("prosegue", set()) for d in feeds}
    for (feed, tid), voci in risultato["posizioni"].items():
        for sigla, D, n in voci:
            if D != giorno:
                continue
            secondi = tempi[feed][tid]
            for s in (secondi if tid in prosegue[feed] else secondi[:-1]):
                i = fascia(minuti(s))
                if i is not None:
                    grezzo[i] += 1
    scritte = [sum(da_file[s][i] for s in da_file) for i in range(len(FASCE))]
    log(f"Frequenze del {iso} (passaggi per fascia su tutta la rete, file / feed grezzo):")
    peggiore = 0.0
    for i, (a, b) in enumerate(FASCE):
        scarto = abs(scritte[i] - grezzo[i]) / max(grezzo[i], 1)
        peggiore = max(peggiore, scarto)
        log(f"  {a}-{b}: {scritte[i]} / {grezzo[i]} (scarto {100 * scarto:.3f}%)")
    log(f"  indici e file di linea coincidono: {len(linee['l'])} linee, {len(fermate['f'])} fermate")
    if peggiore > TOLLERANZA_FREQUENZE:
        raise SystemExit(f"Frequenze dai file lontane dal feed grezzo: {100 * peggiore:.3f}% > {100 * TOLLERANZA_FREQUENZE}%")
    return {"scritte": scritte, "grezzo": grezzo, "scarto": peggiore}


def verifica_tratti(cartella, risultato, feeds, log=print):
    """Dai file riletti da disco, per i feed con confine (Cotral): ogni percorso ha almeno una fermata e nessuna
    fermata scritta sta fuori dal confine. Bloccante, per feed: ritorna {feed: motivo} dei feed che non passano."""
    cartella = Path(cartella)
    falliti = {}
    con_confine = {d["ad"].nome for d in feeds if d["ad"].confine is not None}
    fo = {l["id"]: l["fo"] for l in risultato["linee"]["l"] if l["fo"] in con_confine}
    corti = defaultdict(list)
    for sigla in fo:
        f = json.loads((cartella / "linee" / f"{sigla}.json").read_text(encoding="utf-8"))
        corti[fo[sigla]] += [(sigla, i) for i, p in enumerate(f["p"]) if len(p["f"]) < 1]
    for feed, c in corti.items():
        if c:
            falliti[feed] = f"percorsi senza fermate: {c[:6]}"
    scritte = {r[0]: r for r in json.loads((cartella / "fermate.json").read_text(encoding="utf-8"))["f"]}
    for dati in feeds:
        dentro = dati["ad"].confine
        if dentro is None:
            continue
        mie = [s for s in dati["fermate"] if s in scritte]
        fuori = [s for s in mie if not dentro(dati["fermate"][s]["lat"], dati["fermate"][s]["lon"])]
        log(f"  confine {dati['ad'].nome}: fermate scritte {len(mie)}, fuori dal confine {len(fuori)}"
            + (f"; tracciati {dict(dati['ad'].tracciati)}" if getattr(dati["ad"], "tracciati", None) else ""))
        if fuori:
            falliti[dati["ad"].nome] = f"fermate scritte fuori dal confine di Roma: {fuori[:6]}"
    return falliti


def orari_da_formato(p, riga):
    """Minuti mostrati a ogni fermata di una corsa, letti come dice FORMATO.md ("L'orario a una fermata"): scritto a
    parte da ricostruisci_orari, per la verifica per giorno di calendario."""
    T = [riga[1]]
    for d in riga[2:]:
        T.append(T[-1] + d)
    out = [T[0]] * len(p["f"])  # un percorso di una fermata: l'orario e' la partenza
    for j in range(len(p["tp"]) - 1):
        a, b = p["tp"][j], p["tp"][j + 1]
        for i in range(a, b + 1):
            if p["m"][b] > p["m"][a]:
                x = T[j] + (T[j + 1] - T[j]) * (p["m"][i] - p["m"][a]) / (p["m"][b] - p["m"][a])
            else:
                x = T[j + 1] if i == b else T[j]
            out[i] = math.floor(x + 0.5)
    return out


def verifica_calendario(cartella, risultato, feeds, rif, log=print):
    """Bloccante: per ogni giorno di calendario C da rif a rif+6 con orari, i passaggi che la lente mostra, letti dai
    file secondo FORMATO.md (blocco di C prima delle 24:00 piu' la coda del blocco di C-1 dalle 24:00), contro i
    passaggi del feed per C (Grezzo: corse di C prima di mezzanotte, corse di C-1 dalle 24:00; un passaggio della
    coda uguale, entro 2 minuti, a uno di C conta una volta: abbina_coda), per linea, verso, fermata e minuto.
    Ammesso un minuto di scarto (l'interpolazione sui timepoint arrotondati), anche fra le 23:59 e le 00:00. Soglie: passaggi persi zero, passaggi
    in piu' zero. I passaggi doppi che sono gia' nel feed (due corse diverse alla stessa fermata e allo stesso
    minuto) stanno da tutte e due le parti e si contano a parte. Ritorna ({feed: motivo}, numeri)."""
    cartella = Path(cartella)
    falliti, numeri = {}, {}
    linee_feed = defaultdict(list)
    for l in risultato["linee"]["l"]:
        linee_feed[l["fo"]].append(l["id"])
    log("Confronto per giorno di calendario (linea, verso, fermata, minuto), feed grezzo contro file:")
    for dati in feeds:
        nome, g = dati["ad"].nome, dati["grezzo"]
        ok = set(dati["finestra_ok"])
        eventi_blocco = {}
        file_l = {lid: json.loads((cartella / "linee" / f"{lid}.json").read_text(encoding="utf-8")) for lid in linee_feed[nome]}

        def eventi(lid, D):
            """(prima delle 24:00, dalle 24:00 meno 1440) del blocco di D della linea, codificati."""
            f = file_l.get(lid)
            iso = D.isoformat()
            if f is None or iso not in f["bd"]:
                return array("q"), array("q")
            k = (lid, f["bd"][iso])
            if k not in eventi_blocco:
                prima, dopo = array("q"), array("q")
                for riga in f["b"][f["bd"][iso]]:
                    p = f["p"][riga[0]]
                    for fe, m in zip(p["f"], orari_da_formato(p, riga)):
                        c = g.chiave(lid, str(p["d"]), fe) * 4096
                        if m < 1440:
                            prima.append(c + m)
                        else:
                            dopo.append(c + m - 1440)
                eventi_blocco[k] = (prima, dopo)
            return eventi_blocco[k]

        esempi = []
        lid_di = {k: lid for (lid, _, _), k in g.chiavi.items()}
        attesi, scritti, righe = {}, {}, {}   # giorno di calendario -> passaggi del feed, dei file; coda del log
        for C in sorted(ok):
            if C < rif:
                continue  # ieri: la lente ne usa solo la coda
            P = C - datetime.timedelta(days=1)
            coda_ok = P in ok
            # feed: oggi piu' la coda non unita; le linee-data incerte (scelte dello script, elenco esplicito) fuori e contate
            # fuori dal confronto, contati per motivo, solo i passaggi che il contratto dice di non dare: le linee-data in
            # nd (il giorno di servizio C intero) e le notti incerte (da mezzanotte di C alla fine indicata, dal giorno
            # C e dalla coda di C-1). Una coda di C-1 tolta senza notte incerta resta nell'atteso: se manca, e' persa
            iso = C.isoformat()
            senza_giorno = {lid for lid, v in dati["nd"].items() if iso in v}
            fine_notte = {lid: f for (lid, cc), (f, _, _) in dati["notti"].items() if cc == C}
            fuori = Counter()

            def tenuto(x, giorno):
                lid = lid_di[x // 4096]
                if giorno and lid in senza_giorno:
                    fuori["giorno in nd"] += 1
                    return False
                if x % 4096 < fine_notte.get(lid, 0):
                    fuori["notte incerta"] += 1
                    return False
                return True
            oggi = Counter(x for x in g.oggi[C] if tenuto(x, True))
            coda = sorted(x for x in g.coda[C] if tenuto(x, False)) if coda_ok else []
            incerti_c = sum(fuori.values())
            per_chiave = defaultdict(list)
            for x in coda:
                per_chiave[x // 4096].append((x % 4096,))
            oggi_k = defaultdict(list)
            for x, n in oggi.items():
                if x // 4096 in per_chiave:
                    oggi_k[x // 4096] += [x % 4096] * n
            atteso = Counter(oggi)
            uniti = 0
            for k, xs in per_chiave.items():
                # la regola di FORMATO.md, riscritta qui a parte: giri per distanza 0, 1, 2 minuti; in ogni giro i
                # passaggi della coda in ordine di minuto prendono il passaggio di oggi libero piu' presto a quella distanza
                liberi = sorted(oggi_k.get(k, ()))
                usati = [False] * len(liberi)
                coda_k = sorted(m for (m,) in xs)
                fatti = [False] * len(coda_k)
                for dist in range(TOLLERANZA_DOPPIO_MIN + 1):
                    for j, m in enumerate(coda_k):
                        if fatti[j]:
                            continue
                        for bersaglio in sorted({m - dist, m + dist}):
                            i = bisect.bisect_left(liberi, bersaglio)
                            while i < len(liberi) and liberi[i] == bersaglio and usati[i]:
                                i += 1
                            if i < len(liberi) and liberi[i] == bersaglio:
                                usati[i] = True
                                fatti[j] = True
                                uniti += 1
                                break
                for j, m in enumerate(coda_k):
                    if not fatti[j]:
                        atteso[k * 4096 + m] += 1
            # file
            scritto = Counter()
            for lid in linee_feed[nome]:
                scritto.update(eventi(lid, C)[0])
                if coda_ok:
                    scritto.update(eventi(lid, P)[1])
            attesi[C], scritti[C] = atteso, scritto
            doppi = sum(n - 1 for n in atteso.values() if n > 1)
            q = {"passaggi": sum(atteso.values()), "esatti": 0, "scarto 1 min": 0,
                 "persi": 0, "in piu": 0, "doppi del feed": doppi,
                 "coda unita": uniti, "corse identiche": g.identiche[C], "passaggi di corse rotte": g.rotte[C],
                 "passaggi di linee-data incerte": incerti_c, "fuori: giorno in nd": fuori["giorno in nd"],
                 "fuori: notte incerta": fuori["notte incerta"]}
            numeri[(nome, C.isoformat())] = q
            righe[C] = ((f"; fuori: giorno in nd {fuori['giorno in nd']}, notte incerta {fuori['notte incerta']}" if incerti_c else "")
                        + ("" if coda_ok else " (ieri senza orari: niente coda)"))
        # Le 23:59 di un giorno e le 00:00 del dopo sono a un minuto: l'abbinamento corre su minuti continui fra un
        # giorno e l'altro. Servono quindi anche i due bordi, fuori dai giorni controllati: ieri dalle 12:00 e la coda
        # dell'ultima data. Li' si abbina tutto, ma si contano solo gli spaiati entro un'ora dalla mezzanotte in comune.
        un_giorno = datetime.timedelta(days=1)
        bordi = {}   # giorno di bordo -> minuti in cui uno spaiato conta
        for C in sorted(righe):
            ieri, domani = C - un_giorno, C + un_giorno
            if ieri not in righe and ieri in ok:
                via = {lid for lid, v in dati["nd"].items() if ieri.isoformat() in v}
                attesi[ieri] = Counter(x for x in g.oggi[ieri] if x % 4096 >= 720 and lid_di[x // 4096] not in via)
                scritti[ieri] = Counter(x for lid in linee_feed[nome] for x in eventi(lid, ieri)[0] if x % 4096 >= 720)
                bordi[ieri] = range(1380, 1440)
            if domani not in righe:
                via = {lid for lid, v in dati["nd"].items() if C.isoformat() in v}
                attesi[domani] = Counter(x for x in g.coda[domani] if lid_di[x // 4096] not in via)
                scritti[domani] = Counter(x for lid in linee_feed[nome] for x in eventi(lid, C)[1])
                bordi[domani] = range(60)

        def in_fila(per_giorno):
            """(chiave, minuto continuo, giorno, passaggio), in ordine."""
            return sorted((x // 4096, D.toordinal() * 1440 + x % 4096, D, x) for D, c in per_giorno.items() for x in c.elements())
        # due passaggi si abbinano se stessa chiave e al piu' un minuto di scarto; scorrere le due liste in ordine da'
        # il massimo degli abbinamenti. L'esito va al giorno del passaggio del feed, uno in piu' al suo giorno nei file
        a_l, b_l = in_fila(attesi), in_fila(scritti)
        persi_g, in_piu_g = defaultdict(Counter), defaultdict(Counter)
        esiti = defaultdict(Counter)

        def spaiato(voce, dove, e):
            if e[2] not in bordi or e[3] % 4096 in bordi[e[2]]:
                esiti[e[2]][voce] += 1
                dove[e[2]][e[3]] += 1
        i = j = 0
        while i < len(a_l) and j < len(b_l):
            a, b = a_l[i], b_l[j]
            if (b[0], b[1] + 1) < a[:2]:
                spaiato("in piu", in_piu_g, b)
                j += 1
            elif (a[0], a[1] + 1) < b[:2]:
                spaiato("persi", persi_g, a)
                i += 1
            else:
                esiti[a[2]]["esatti" if a[1] == b[1] else "scarto 1 min"] += 1
                i += 1
                j += 1
        for a in a_l[i:]:
            spaiato("persi", persi_g, a)
        for b in b_l[j:]:
            spaiato("in piu", in_piu_g, b)
        for D in list(bordi):
            if esiti[D]["persi"] or esiti[D]["in piu"]:
                righe[D] = " (bordo della finestra: solo l'ora vicina alla mezzanotte)"
                numeri[(nome, D.isoformat())] = Counter({"passaggi": sum(esiti[D].values()) - esiti[D]["in piu"]})
        for D in righe:
            numeri[(nome, D.isoformat())].update({v: esiti[D][v] for v in ("esatti", "scarto 1 min", "persi", "in piu")})
        tot = Counter()
        inverso = {v: k for k, v in g.chiavi.items()}
        for C, resto in sorted(righe.items()):
            q = numeri[(nome, C.isoformat())]
            tot.update(q)
            log(f"  {nome} {C}: passaggi {q['passaggi']}, esatti {q['esatti']}, scarto di 1 min {q['scarto 1 min']}, persi {q['persi']}, "
                f"in piu' {q['in piu']}; doppi del feed {q['doppi del feed']}; coda unita a oggi {q['coda unita']}" + resto)
            for x in list(persi_g[C].elements())[:3]:
                esempi.append(("perso", C.isoformat(), inverso[x // 4096], "%02d:%02d" % divmod(x % 4096, 60)))
            for x in list(in_piu_g[C].elements())[:3]:
                esempi.append(("in piu'", C.isoformat(), inverso[x // 4096], "%02d:%02d" % divmod(x % 4096, 60)))
        if tot["persi"] or tot["in piu"]:
            falliti[nome] = (f"confronto per giorno di calendario: {tot['persi']} passaggi persi e {tot['in piu']} in piu' "
                             f"su {tot['passaggi']}; per esempio {esempi[:6]}")
        numeri[nome] = dict(tot)
    return falliti, numeri


def verifica_unita(rapporti, log=print):
    """shape_dist_traveled in metri: il rapporto fra la distanza del feed e quella in linea d'aria
    di un percorso sta fra 1 e 3 (in km sarebbe 0,001). Bloccante."""
    if not rapporti:
        log("  unita' delle distanze: nessun campione (tutti i percorsi senza metri veri)")
        return None
    mediana = statistics.median(rapporti)
    log(f"  unita' delle distanze: rapporto mediano feed/linea d'aria {mediana:.2f} su {len(rapporti)} corse (metri se fra 0,9 e 3)")
    if not 0.9 <= mediana <= 3.0:
        raise SystemExit(f"shape_dist_traveled non sembra in metri (rapporto mediano {mediana:.4f})")
    return mediana


def verifica_parita(feeds, log=print):
    """Ogni corsa del calendario, data per data, e' nei file o fra gli scarti contati. Bloccante, per feed."""
    falliti = {}
    for dati in feeds:
        rotte = []
        for D, q in sorted(dati["parita"].items()):
            log(f"    parita' {dati['ad'].nome} {D}: feed {q['feed']}" + (f" + pezzi in piu' {q['pezzi_in_piu']}" if q["pezzi_in_piu"] else "")
                + f" = file {q['file']} + gemelle {q['gemelle']}"
                f" + identiche {q['identiche']} + scartate {q['scartate']} + senza stop_times {q['senza_stop_times']}"
                + (f"; resto {q['resto']}" if q["resto"] else ""))
            if q["resto"]:
                rotte.append((D.isoformat(), q["resto"]))
        if rotte:
            falliti[dati["ad"].nome] = f"corse del feed perse per strada: {rotte[:6]}"
    return falliti


def kb(n):
    return f"{n / 1024:,.0f} KB".replace(",", ".")


def stampa_conteggi(feeds, risultato, pesi, log=print):
    linee = risultato["linee"]["l"]
    per_tipo = Counter(l["t"] for l in linee)
    notturne = sum(1 for l in linee if "notturna" in l["s"])
    date = risultato["linee"]["date"]
    log("Conteggi:")
    log(f"  linee: {len(linee)} (" + ", ".join(f"{t} {per_tipo.get(t, 0)}" for t in TIPI_LINEA)
        + f"), di cui notturne {notturne}, festive {len(risultato['festive'])}")
    log(f"  fermate: {len(risultato['fermate']['f'])}; senza linee: {len(risultato['senza_linee'])}")
    log("  corse per data: " + ", ".join(f"{d} {sum(l['k'].get(d, 0) for l in linee)}" for d in date))
    nb = Counter(len(f["b"]) for f in risultato["file_linea"].values())
    log("  blocchi per linea: " + ", ".join(f"{k} blocchi {v} linee" for k, v in sorted(nb.items())))
    log(f"  linee senza corse nella finestra: {len(risultato['senza_corse'])}: {', '.join(risultato['senza_corse'])}")
    log(f"  linee con dal (prima corsa dopo la finestra): {len(risultato['con_dal'])}: "
        + ", ".join(f"{l} {next(x['dal'] for x in linee if x['id'] == l)}" for l in risultato["con_dal"]))
    for dati in feeds:
        log(f"  feed {dati['ad'].nome}: percorsi {len(dati['percorsi'])} (con corse nella finestra: "
            f"{sum(1 for p in dati['percorsi'].values() if p.n_tip)})")
        for D in dati["finestra_ok"]:
            p = dati["pulizia"][D]
            log(f"    pulizia {D}: identiche tolte {p['identiche']}; coda dopo mezzanotte unita a {D + datetime.timedelta(days=1)}: "
                f"passaggi {p['uniti']}, corse tolte {p['gemelle']}, ridotte {p['tagliate']} (frammenti in piu' {p['frammenti_in_piu']}, "
                f"di una fermata {p['corti']})" + (" (giorno dopo senza orari: coda intera)" if p["senza_succ"] else ""))
        log(f"    corse scartate: {sum(dati['scartate'].values())} " + (str(dict(dati['scartate'])) if dati['scartate'] else ""))
        for sigla, tid, motivo in dati["scartate_elenco"][:10]:
            log(f"      scartata: linea {sigla} corsa {tid}: {motivo}")
    tot = {k: v for k, v in pesi.items() if k.startswith("linee/")}
    massimo = max(tot.items(), key=lambda x: x[1][0]) if tot else ("", (0, 0))
    log("Pesi (grezzo / gzip):")
    for nome in ("linee.json", "fermate.json"):
        log(f"  {nome}: {kb(pesi[nome][0])} / {kb(pesi[nome][1])}")
    log(f"  file di linea: {len(tot)}; totale {kb(sum(v[0] for v in tot.values()))} / {kb(sum(v[1] for v in tot.values()))}; "
        f"massimo {massimo[0]} {kb(massimo[1][0])} / {kb(massimo[1][1])}")


def prepara(sorgenti, out, rif, log=print, adesso=None, saltati=None):
    """sorgenti: lista di (adattatore, Sorgente). Legge, costruisce, scrive in appoggio, verifica, pubblica.

    Feed saltati: un feed che non e' il primo e che non ha date con orari, scarta troppe corse o non passa una sua
    verifica bloccante (parita', ricostruzione, confine, confronto per giorno di calendario) resta fuori per intero:
    lo script ricostruisce senza e lo scrive in manifest.saltati col motivo. saltati: quelli gia' saltati prima
    (mancanti, scaricamento fallito). Il primo feed non si salta: lo script si ferma."""
    t0 = time.time()
    out = Path(out)
    saltati = dict(saltati or {})
    generato = adesso or ora_di_roma()  # una volta sola: lo stesso gen in tutti i file del giro
    log(f"Data di riferimento {rif}: finestra {finestra(rif)[0]} / {finestra(rif)[-1]}")
    feeds = []
    for n, (ad, sorgente) in enumerate(sorgenti):
        log(f"Feed {ad.nome}")
        try:
            dati = leggi_feed(ad, sorgente, rif, log)
            try:
                verifica_unita(dati["rapporti_unita"], log)
            except SystemExit as e:
                raise FeedSaltato(str(e))
        except FeedSaltato as e:
            if n == 0:
                raise  # il primo feed (Roma) non si salta mai
            log(f"  ATTENZIONE: {e.motivo}: il feed {ad.nome} e' saltato (manifest.saltati)")
            saltati[ad.nome] = {"nome": ad.nome_breve, "motivo": e.motivo}
            continue
        feeds.append(dati)
    if not feeds:
        raise SystemExit("Nessun feed da scrivere")
    while True:
        ok_tutti = set(finestra(rif))
        for dati in feeds:
            ok_tutti &= set(dati["finestra_ok"])
        try:
            giorno_freq, ripiego = giorno_frequenze(finestra(rif), ok_tutti)
        except SystemExit:
            giorno_freq, ripiego = giorno_frequenze(finestra(rif), set(feeds[0]["finestra_ok"]))
            for dati in feeds[1:]:
                if giorno_freq not in dati["finestra_ok"]:
                    saltati[dati["ad"].nome] = {"nome": dati["ad"].nome_breve, "motivo":
                                                f"nessun giorno feriale con orari in comune con {feeds[0]['ad'].nome} per le frequenze"}
                    log(f"  ATTENZIONE: feed {dati['ad'].nome} saltato: {saltati[dati['ad'].nome]['motivo']}")
            feeds = [d for d in feeds if d["ad"].nome not in saltati]
        log(f"Giorno di riferimento delle frequenze: {giorno_freq}" + (" (ripiego: nessun martedi'-giovedi' con orari)" if ripiego else ""))
        risultato = costruisci(feeds, rif, giorno_freq, log, id_generazione(generato))
        appoggio = out / APPOGGIO
        if appoggio.exists():
            shutil.rmtree(appoggio)
        try:
            pesi = scrivi(appoggio, risultato)
            stampa_conteggi(feeds, risultato, pesi, log)
            for nome, (grezzo, _) in pesi.items():
                if grezzo > PESO_MAX_FILE:
                    raise SystemExit(f"{nome} pesa {kb(grezzo)}: oltre il limite di 2 MB per file")
            motivi = defaultdict(list)  # feed -> verifiche fallite (tutte, non solo la prima)
            for f, m in verifica_parita(feeds, log).items():
                motivi[f].append(m)
            ris = verifica_ricostruzione(appoggio, risultato, feeds, log)
            for f, m in ris["falliti"].items():
                motivi[f].append(m)
            freq = verifica_frequenze(appoggio, risultato, feeds, giorno_freq, log)
            for f, m in verifica_tratti(appoggio, risultato, feeds, log).items():
                motivi[f].append(m)
            cal_falliti, cal = verifica_calendario(appoggio, risultato, feeds, rif, log)
            for f, m in cal_falliti.items():
                motivi[f].append(m)
            ris["calendario"] = cal
            correnti = {d["ad"].nome for d in feeds}
            falliti = {f: "; ".join(m) for f, m in motivi.items() if f in correnti}
            if falliti:
                primo = feeds[0]["ad"].nome
                if primo in falliti:
                    raise SystemExit(f"Verifica bloccante fallita per il feed {primo}: {falliti[primo]}")
                for f, m in falliti.items():
                    log(f"  ATTENZIONE: feed {f} saltato, verifica bloccante fallita: {m}")
                    breve = next(d["ad"].nome_breve for d in feeds if d["ad"].nome == f)
                    saltati[f] = {"nome": breve, "motivo": "verifica bloccante fallita: " + m}
                feeds = [d for d in feeds if d["ad"].nome not in falliti]
                continue  # di nuovo, senza i feed saltati
            man = manifest(feeds, risultato, rif, giorno_freq, ripiego, pesi, generato, saltati)
            b = json_compatto(man)
            if len(b) > PESO_MAX_FILE:
                raise SystemExit("manifest.json oltre i 2 MB")
            (appoggio / "manifest.json").write_bytes(b)
            out.mkdir(parents=True, exist_ok=True)
            pubblica(appoggio, out)
            break
        finally:
            if appoggio.exists():
                shutil.rmtree(appoggio)
    if saltati:
        log(f"Feed saltati: {saltati}")
    log(f"Fatto in {time.time() - t0:.0f} s")
    return feeds, risultato, pesi, ris, freq, man


def cartella_feed(grezzi, ad, un_solo_feed):
    """<grezzi>/<nome>/ se c'e'; con un solo feed anche <grezzi> stessa."""
    sotto = Path(grezzi) / ad.nome
    if sotto.is_dir() or not un_solo_feed:
        return sotto
    return Path(grezzi)


def ha_feed(cartella):
    """Se nella cartella c'e' un feed: uno zip, i .txt o feed/."""
    c = Path(cartella)
    return c.is_dir() and (any(c.glob("*.zip")) or (c / "stop_times.txt").exists() or (c / "feed" / "stop_times.txt").exists())


def feed_presenti(grezzi):
    """I feed registrati che hanno la loro sottocartella con un feed dentro, in ordine di registrazione; se non ce
    n'e' nessuno ma la cartella stessa e' un feed, il primo (Roma: la cartella di un feed solo)."""
    presenti = [n for n in FEED if ha_feed(Path(grezzi) / n)]
    if not presenti and ha_feed(grezzi):
        presenti = [next(iter(FEED))]
    return presenti


def main(argv=None):
    ap = argparse.ArgumentParser(description="Dati della lente Trasporti dai GTFS di Roma e di Cotral (formato 2, data/tpl/FORMATO.md)")
    ap.add_argument("grezzi", help="cartella dei grezzi: una sottocartella per feed (roma/, cotral/, cotral-ferro/) con lo zip")
    ap.add_argument("--feed", help=f"feed da leggere, separati da virgola, fra {','.join(FEED)} (default: quelli presenti "
                                   "nella cartella dei grezzi; con --scarica tutti)")
    ap.add_argument("--scarica", action="store_true", help="scarica lo zip di ogni feed dal suo URL ufficiale")
    ap.add_argument("--data", help="data di riferimento AAAA-MM-GG (default: oggi a Roma)")
    ap.add_argument("--out", default=str(OUT_PREDEFINITA), help="cartella di uscita (default data/tpl)")
    a = ap.parse_args(argv)
    if a.feed is None:
        a.feed = ",".join(FEED) if a.scarica else ",".join(feed_presenti(a.grezzi))
        if not a.feed:
            raise SystemExit(f"Nessun feed in {a.grezzi}: servono le sottocartelle {', '.join(FEED)} (o --scarica)")
    nomi = [n.strip() for n in a.feed.split(",") if n.strip()]
    ignoti = [n for n in nomi if n not in FEED]
    if not nomi or ignoti:
        raise SystemExit(f"Feed sconosciuti {ignoti}: quelli registrati sono {', '.join(FEED)}")
    nomi = [n for n in FEED if n in nomi]  # ordine di registrazione
    rif = datetime.date.fromisoformat(a.data) if a.data else ora_di_roma().date()
    sorgenti, saltati = [], {}
    for k, n in enumerate(nomi):
        ad = FEED[n]
        cartella = cartella_feed(a.grezzi, ad, len(nomi) == 1)
        try:
            if a.scarica:
                print(f"Scarico {ad.url}")
                try:
                    print(f"  -> {scarica(ad.url, cartella / ad.nome_zip)}")
                except (OSError, zipfile.BadZipFile) as e:  # rete, http, zip rovinato
                    raise SystemExit(f"scaricamento da {ad.url} fallito: {e}")
            sorgenti.append((ad, Sorgente(cartella, ad.nome_zip)))
        except SystemExit as e:
            if k == 0:
                raise  # il primo feed non si salta
            print(f"ATTENZIONE: feed {n} saltato: {e}")
            saltati[n] = {"nome": ad.nome_breve, "motivo": f"feed mancante: {e}"}
    feeds, risultato, pesi, ris, freq, man = prepara(sorgenti, a.out, rif, saltati=saltati)
    return USCITA_CON_SALTATI if man["saltati"] else 0


USCITA_CON_SALTATI = 3  # codice d'uscita: dati scritti e pubblicabili, ma con almeno un feed saltato (manifest.saltati)


if __name__ == "__main__":
    sys.exit(main())
