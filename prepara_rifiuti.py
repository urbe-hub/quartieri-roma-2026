#!/usr/bin/env python3
"""
Dove si buttano le cose che non vanno nei cassonetti: centri di raccolta AMA, contenitori
per gli abiti usati, raccolta dei farmaci scaduti.

Fonti, tutte dal geoportale di Roma Capitale (https://geoportale.comune.roma.it/geoserver/ows).
Dati aperti: riuso consentito ai sensi dell'art. 52, comma 2, del CAD (D.Lgs. 82/2005), con
citazione della fonte.
- DIPCR:centri_raccolta_ama: i centri di raccolta AMA (punti, con indirizzo e localita').
- DIPAMB:abiti_usati_ama: i contenitori AMA per gli abiti usati (punti, con indirizzo, civico e
  stato; restano solo quelli installati, stato_srv "INST").
- DIPAMB:AsparmRaccoltaFarmaci: i contenitori per i farmaci scaduti (farmacie, ASL, sedi AMA,
  consultori; coordinate nei campi LAT e LON).
(DIPAMB:AsparmRaccoltaPile non si usa: piu' di meta' dei punti e' dentro le scuole, che non
sono aperte a tutti.)

I grezzi ridotti ai campi usati stanno in data/rifiuti/fonti.json, cosi' lo script gira anche
senza rete. Scrive solo le categorie "centri_raccolta", "abiti_usati" e "farmaci_scaduti" di
data/servizi/servizi.json (le altre restano): va lanciato dopo importa_servizi.py e gli altri
script che riscrivono una categoria. Le tre categorie non passano dall'accorpamento dei doppioni
(CATEGORIE_SENZA_ACCORPAMENTO in importa_servizi.py).

Uso:
    python3 prepara_rifiuti.py            # usa data/rifiuti/fonti.json
    python3 prepara_rifiuti.py --scarica  # riscarica prima dal geoportale
"""

import datetime
import json
import re
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # anche con python3 -I

from importa_servizi import (OUT_PATH, QUARTIERI_PATH, accorpa_doppioni, carica_poligoni,
                             distanza_a_geometria_metri, trova_area, trova_area_vicina, scrivi)

QUI = Path(__file__).resolve().parent / "data" / "rifiuti"
FONTI = QUI / "fonti.json"
WFS = ("https://geoportale.comune.roma.it/geoserver/ows?service=WFS&version=2.0.0"
       "&request=GetFeature&outputFormat=application/json&srsName=EPSG:4326&typeNames=")
CAT_CENTRI = "centri_raccolta"
CAT_ABITI = "abiti_usati"
CAT_FARMACI = "farmaci_scaduti"
CATEGORIE = (CAT_CENTRI, CAT_ABITI, CAT_FARMACI)
# Roma, larga: un punto fuori e' un errore della fonte
BOX = (41.6, 12.2, 42.15, 12.9)
VIA_METRI = 300        # distanza massima del punto dalle aree attraversate dalla via del suo indirizzo
MAX_AFFIANCATI = 6     # contenitori nello stesso punto oltre i quali e' un deposito

MINUSCOLE = {"di", "del", "della", "dei", "degli", "delle", "dello", "dell'", "in", "de", "da",
             "e", "al", "alla", "a", "su", "sul", "sulla", "per", "dal", "dalla", "km"}
SIGLE = {"P.ZA": "Piazza", "PZA": "Piazza", "P.ZZA": "Piazza", "V.LE": "Viale", "VLE": "Viale",
         "L.GO": "Largo", "LGO": "Largo", "P.LE": "Piazzale", "PLE": "Piazzale", "C.SO": "Corso",
         "CIRC.NE": "Circonvallazione"}


def ripara(s):
    """Testo codificato due volte nella fonte ("deÃ‚â€™ Pazzi") -> "de' Pazzi"."""
    for _ in range(3):
        if not re.search("[ÃÂâ]", s):
            break
        try:
            s = s.encode("cp1252").decode("utf-8")
        except (UnicodeEncodeError, UnicodeDecodeError):
            break
    return s.replace("\u2019", "'").replace("\x92", "'")


def accenti(s):
    """L'apostrofo al posto dell'accento a fine parola: "Citta'" -> "Città", "Cantu'" -> "Cantù".
    Le parole corte troncate restano ("de' Pazzi", "Fra' Albenzio"): servono quattro lettere."""
    return re.sub(r"\b(\w{3,})([aeiou])'(?=$|[\s,\-)])",
                  lambda m: m.group(1) + {"a": "à", "e": "è", "i": "ì", "o": "ò", "u": "ù"}[m.group(2)], s)


def leggibile(s):
    """'VIALE DUILIO CAMBELLOTTI' -> 'Viale Duilio Cambellotti'; un testo gia' scritto in
    maiuscole e minuscole resta com'e', con le sole correzioni di codifica e accenti."""
    s = re.sub(r"\s+", " ", ripara(s or "").replace("\u00a0", " ")).strip(" ,")
    if not s or s != s.upper():
        return accenti(s)
    out = []
    for i, p in enumerate(s.split(" ")):
        if i == 0 and p in SIGLE:
            out.append(SIGLE[p])
            continue
        q = p.lower()
        if i > 0 and q in MINUSCOLE:
            out.append(q)
        elif q.startswith("dell'") and len(q) > 5:
            out.append("dell'" + q[5:].capitalize())
        elif re.match(r"^[ivxl]+$", q) and len(q) <= 4 and q not in ("vi", "il", "li"):
            out.append(p)  # numeri romani: XX Settembre, Pio XI
        else:
            out.append(q[:1].upper() + q[1:])
    return accenti(" ".join(out))


def norma_via(s):
    """Il nome della via senza numero civico, per confrontarlo con lo stradario."""
    s = ripara(s or "").lower().replace("\u00a0", " ")
    s = re.sub(r"\(.*?\)", " ", s)
    s = re.sub(r"[,\s]+(km\.?\s*)?\d[\w./\-]*.*$", "", s)  # dal primo numero in poi
    s = s.translate(str.maketrans("àèéìòù", "aeeiou")).replace("'", " ").replace(".", " ")
    return re.sub(r"\s+", " ", s).strip()


def scarica():
    def leggi(layer):
        req = urllib.request.Request(WFS + layer, headers={"User-Agent": "quartieri-roma-2026"})
        with urllib.request.urlopen(req, timeout=180) as r:
            return json.loads(r.read().decode("utf-8"))["features"]

    def punto(f):
        g = f.get("geometry") or {}
        if g.get("type") != "Point":
            return None
        lon, lat = g["coordinates"][:2]
        return round(lat, 6), round(lon, 6)

    centri = []
    for f in leggi("DIPCR:centri_raccolta_ama"):
        p, pr = punto(f), f["properties"]
        if p:
            centri.append({"id": pr.get("n_id"), "localita": pr.get("ie"),
                           "indirizzo": pr.get("indirizzo"), "lat": p[0], "lon": p[1]})
    abiti = []
    for f in leggi("DIPAMB:abiti_usati_ama"):
        p, pr = punto(f), f["properties"]
        if p:
            abiti.append({"indirizzo": pr.get("indirizzo"), "civico": pr.get("civico"),
                          "stato": pr.get("stato_srv"), "lat": p[0], "lon": p[1]})
    farmaci = []
    for f in leggi("DIPAMB:AsparmRaccoltaFarmaci"):
        pr = f["properties"]
        try:
            lat, lon = float(pr["LAT"]), float(pr["LON"])
        except (KeyError, TypeError, ValueError):
            continue
        farmaci.append({"indirizzo": pr.get("NAME"), "dove": pr.get("ATTIVITA"),
                        "lat": round(lat, 6), "lon": round(lon, 6)})
    if len(centri) < 10 or len(abiti) < 400 or len(farmaci) < 500:
        raise SystemExit("scarico incompleto: %d, %d, %d" % (len(centri), len(abiti), len(farmaci)))
    QUI.mkdir(parents=True, exist_ok=True)
    FONTI.write_text(json.dumps({"scaricato": datetime.date.today().isoformat(),
                                 "centri_raccolta_ama": centri, "abiti_usati_ama": abiti,
                                 "raccolta_farmaci": farmaci},
                                ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def dentro(lat, lon):
    return BOX[0] < lat < BOX[2] and BOX[1] < lon < BOX[3]


# Dove sta il contenitore dei farmaci: la voce della fonte -> il nome sulla scheda
DOVE_FARMACI = {"farmacia": "Farmacia", "asl": "Sede ASL", "sede ama": "Sede AMA",
                "consultorio": "Consultorio", "centro di raccolta ama": "Centro di raccolta AMA",
                "cdr": "Centro di raccolta AMA", "cdr corviale": "Centro di raccolta AMA",
                "asl rmc": "Sede ASL"}


def main():
    if "--scarica" in sys.argv or not FONTI.exists():
        scarica()
    fonti = json.loads(FONTI.read_text(encoding="utf-8"))
    aree = carica_poligoni(QUARTIERI_PATH, ("codice", "denominazione", "tipo", "municipio"))

    def area_di(lat, lon):
        return trova_area(lon, lat, aree) or trova_area_vicina(lon, lat, aree)

    # Lo stradario: per ogni via le aree che attraversa. Un punto e' credibile se sta in una di
    # quelle aree o a meno di VIA_METRI da una; la fonte ha punti sbagliati (contenitori con
    # indirizzi di tutta Roma raccolti in un deposito, un centro di raccolta a 6 km dalla sua via).
    geo = {p["props"]["codice"]: p["geometry"] for p in aree}
    vie = {}
    for nome, codici in json.loads((Path(__file__).resolve().parent / "data" / "strade" / "indice.json")
                                   .read_text(encoding="utf-8"))["vie"]:
        vie.setdefault(norma_via(nome), set()).update(codici)

    def via_lontana(indirizzo, lat, lon, codice):
        codici = vie.get(norma_via(indirizzo))
        if not codici or codice in codici:
            return False  # via non nello stradario (nome scritto diverso): si tiene
        return min(distanza_a_geometria_metri(lon, lat, geo[c]) for c in codici if c in geo) > VIA_METRI

    nuove, fuori, scartati, lontani = [], 0, 0, []

    def aggiungi(cat, nome, lat, lon, indirizzo, dettaglio):
        nonlocal fuori
        a = area_di(lat, lon) if dentro(lat, lon) else None
        if not a:
            fuori += 1
            return
        if indirizzo and via_lontana(indirizzo, lat, lon, a["codice"]):
            lontani.append("%s: %s (%s, %s)" % (cat, indirizzo, lat, lon))
            return
        nuove.append((cat, nome, a["codice"], a["municipio"], round(lat, 5), round(lon, 5),
                      (indirizzo, dettaglio)))

    for c in fonti["centri_raccolta_ama"]:
        loc = leggibile(c.get("localita"))
        aggiungi(CAT_CENTRI, ("Centro di raccolta " + loc) if loc else "Centro di raccolta AMA",
                 c["lat"], c["lon"], leggibile(c.get("indirizzo")), "")
    # piu' contenitori nello stesso punto e sulla stessa via (fino a 4 affiancati) sono un posto
    # solo; oltre MAX_AFFIANCATI e' un deposito, non un punto di raccolta
    posti = {}
    for a in fonti["abiti_usati_ama"]:
        if a.get("stato") != "INST":
            scartati += 1
            continue
        ind = leggibile(a.get("indirizzo"))
        civ = (a.get("civico") or "").strip()
        if civ and civ.upper() not in ("SNC", "0", "99999"):  # 99999: senza numero
            ind += " " + civ
        k = (round(a["lat"], 5), round(a["lon"], 5), norma_via(ind))
        if k in posti:
            posti[k][1] += 1
        else:
            posti[k] = [ind, 1]
    depositi = 0
    for (lat, lon, _), (ind, n) in sorted(posti.items()):
        if n > MAX_AFFIANCATI:
            depositi += n
            continue
        aggiungi(CAT_ABITI, "%d contenitori AMA" % n if n > 1 else "Contenitore AMA", lat, lon, ind, "")
    for f in fonti["raccolta_farmaci"]:
        dove = DOVE_FARMACI.get((f.get("dove") or "").strip().lower(), "Punto di raccolta")
        ind = re.sub(r"\s*,?\s*Roma\s*,?\s*Rm\s*$", "", leggibile(f.get("indirizzo")), flags=re.I)
        aggiungi(CAT_FARMACI, dove, f["lat"], f["lon"], ind, "Contenitore per i farmaci scaduti")

    conte = {c: sum(1 for p in nuove if p[0] == c) for c in CATEGORIE}
    if conte[CAT_CENTRI] < 10 or conte[CAT_ABITI] < 250 or conte[CAT_FARMACI] < 500:
        raise SystemExit("troppo pochi punti: %s" % conte)
    d = json.loads(OUT_PATH.read_text(encoding="utf-8"))
    altre = [(d["c"][p[0]], p[1], p[2], p[3], p[4], p[5], tuple(p[6:])) for p in d["p"]
             if d["c"][p[0]] not in CATEGORIE]
    print("rifiuti: %d centri di raccolta, %d punti abiti usati (%d contenitori non installati e %d "
          "in depositi tolti), %d punti farmaci scaduti, %d fuori dalle aree, %d lontani dalla loro via "
          "(dati del %s)" % (conte[CAT_CENTRI], conte[CAT_ABITI], scartati, depositi,
                             conte[CAT_FARMACI], fuori, len(lontani), fonti.get("scaricato", "?")))
    for x in lontani:
        print("  lontano dalla via: " + x)
    scrivi(accorpa_doppioni(altre) + nuove)


if __name__ == "__main__":
    main()
