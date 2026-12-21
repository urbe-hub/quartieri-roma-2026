#!/usr/bin/env python3
"""
Acqua da bere a Roma: fontanelle (i nasoni e le altre) e case dell'acqua.

Fonti, tutte dal geoportale di Roma Capitale (https://geoportale.comune.roma.it/geoserver/ows),
dati gestiti da Acea ATO 2. Dati aperti: riuso consentito ai sensi dell'art. 52, comma 2, del
CAD (D.Lgs. 82/2005), con citazione della fonte.
- DIPCSIMU:vst_fontanelle: le fontanelle con tipo e stato (Attivo, ND, Altro), coordinate in
  UTM 33N (EPSG:7792).
- GABSIN:fontanelle_rifugi_climatici: le stesse fontanelle (stesso idgis) con latitudine e
  longitudine gia' in gradi; da qui le coordinate, e il tipo di quelle che mancano nel primo.
- GABSIN:casetteacqua: le case dell'acqua, con l'indirizzo nella denominazione.
  (DIPCSIMU:fontanelle e DIPCSIMU:casette_dell_acqua_pubbliche il 2026-12-21 rispondono con un
  errore del database del geoserver: non si usano.)

Le fontanelle con stato "Altro" restano fuori; quelle con stato ND restano, con "stato non
indicato". I grezzi ridotti ai campi usati stanno in data/acqua/fonti.json, cosi' lo script
gira anche senza rete.

Scrive:
- data/acqua/acqua.json, i dati della lente Acqua:
    {"data": "AAAA-MM-GG", "tipi": [etichette],
     "f": [[id, indice tipo, lat, lon, attiva 1/0, codice area, municipio, nome?]],
     "c": [[id, indirizzo, lat, lon, codice area, municipio]]}
- le categorie "fontanelle" e "casette_acqua" di data/servizi/servizi.json (le altre restano).

Uso:
    python3 prepara_acqua.py            # usa data/acqua/fonti.json
    python3 prepara_acqua.py --scarica  # riscarica prima dal geoportale
"""

import datetime
import json
import math
import re
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # anche con python3 -I

from importa_servizi import (OUT_PATH, QUARTIERI_PATH, accorpa_doppioni, carica_poligoni,
                             trova_area, trova_area_vicina, scrivi)

QUI = Path(__file__).resolve().parent / "data" / "acqua"
FONTI = QUI / "fonti.json"
USCITA = QUI / "acqua.json"
WFS = ("https://geoportale.comune.roma.it/geoserver/ows?service=WFS&version=2.0.0"
       "&request=GetFeature&outputFormat=application/json&typeNames=")
CAT_FONTANELLE = "fontanelle"
CAT_CASETTE = "casette_acqua"

# Tipo del Comune -> etichetta; l'ordine e' quello della legenda (il nasone per primo).
TIPI = [
    ("Fontanella Tipo ROMA", "Nasone"),
    ("Colonna in Travertino", "Colonna in travertino"),
    ("Monumentale", "Fontana monumentale"),
    ("Muro", "Fontanella a muro"),
    ("Colonna in Ghisa", "Colonna in ghisa"),
    ("Colonna", "Colonna"),
    (None, "Fontanella"),
]
INDICE_TIPO = {t: i for i, (t, _) in enumerate(TIPI)}


def numero(codice):
    """'A2AFON00000000000465' -> 465: l'id breve, stabile, usato negli indirizzi della lente."""
    m = re.search(r"(\d+)$", codice or "")
    return int(m.group(1)) if m else None


def scarica():
    def leggi(layer):
        req = urllib.request.Request(WFS + layer, headers={"User-Agent": "quartieri-roma-2026"})
        with urllib.request.urlopen(req, timeout=180) as r:
            return json.loads(r.read().decode("utf-8"))["features"]

    vst = [{"id": f["properties"]["idgis"], "tipo": f["properties"].get("d_tipo"),
            "stato": f["properties"].get("d_stato"), "nome": f["properties"].get("denom"),
            "xy": [round(c, 2) for c in f["geometry"]["coordinates"][:2]]}
           for f in leggi("DIPCSIMU:vst_fontanelle") if f.get("geometry")]
    rif = [{"id": f["properties"]["idgis"], "tipo": f["properties"].get("d_tipo"),
            "lat": round(f["properties"]["lat"], 6), "lon": round(f["properties"]["long"], 6)}
           for f in leggi("GABSIN:fontanelle_rifugi_climatici")
           if f["properties"].get("lat") and f["properties"].get("long")]
    cas = [{"id": f["properties"]["codice"], "denom": f["properties"]["denom"],
            "lat": round(f["properties"]["lat"], 6), "lon": round(f["properties"]["lon"], 6)}
           for f in leggi("GABSIN:casetteacqua")]
    if len(vst) < 2000 or len(rif) < 2000 or len(cas) < 30:
        raise SystemExit("scarico incompleto: %d, %d, %d" % (len(vst), len(rif), len(cas)))
    QUI.mkdir(parents=True, exist_ok=True)
    FONTI.write_text(json.dumps({"scaricato": datetime.date.today().isoformat(),
                                 "vst_fontanelle": vst, "fontanelle_rifugi_climatici": rif,
                                 "casetteacqua": cas}, ensure_ascii=False, separators=(",", ":")),
                     encoding="utf-8")


def utm33_a_gradi(x, y):
    """UTM fuso 33 nord (GRS80, EPSG:7792/25833) -> (lat, lon) in gradi, al decimetro."""
    a, f = 6378137.0, 1 / 298.257222101
    e2 = f * (2 - f)
    ep2 = e2 / (1 - e2)
    k0, lon0 = 0.9996, math.radians(15)
    x -= 500000.0
    m = y / k0
    mu = m / (a * (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256))
    e1 = (1 - math.sqrt(1 - e2)) / (1 + math.sqrt(1 - e2))
    fi = (mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * math.sin(2 * mu)
          + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * math.sin(4 * mu)
          + (151 * e1 ** 3 / 96) * math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * math.sin(8 * mu))
    s, c, t = math.sin(fi), math.cos(fi), math.tan(fi)
    n = a / math.sqrt(1 - e2 * s * s)
    r = a * (1 - e2) / (1 - e2 * s * s) ** 1.5
    cc = ep2 * c * c
    d = x / (n * k0)
    lat = fi - (n * t / r) * (d * d / 2 - (5 + 3 * t * t + 10 * cc - 4 * cc * cc - 9 * ep2) * d ** 4 / 24
                              + (61 + 90 * t * t + 298 * cc + 45 * t ** 4 - 252 * ep2 - 3 * cc * cc) * d ** 6 / 720)
    lon = lon0 + (d - (1 + 2 * t * t + cc) * d ** 3 / 6
                  + (5 - 2 * cc + 28 * t * t - 3 * cc * cc + 8 * ep2 + 24 * t ** 4) * d ** 5 / 120) / c
    return math.degrees(lat), math.degrees(lon)


# Indirizzi delle case dell'acqua: "CAS.ACQUA VLE DI VIGNA PIA 11" -> "Viale di Vigna Pia 11".
SIGLE = {"PZA": "Piazza", "VLE": "Viale", "LGO": "Largo", "PLE": "Piazzale", "VIA": "Via"}
SCIOGLI = [  # abbreviazioni dentro i nomi, prima della resa in minuscolo
    ("S.CR.GERUSALEMME", "SANTA CROCE IN GERUSALEMME"), ("S.MARIA", "SANTA MARIA"),
    ("S.PIETRO", "SAN PIETRO"), ("STAZ.TIBURTINA", "STAZIONE TIBURTINA"),
    ("G.G.BELLI", "G. G. BELLI"), ("R.RAIMONDI", "R. RAIMONDI"),
    ("F.NOBILIORE", "FULVIO NOBILIORE"), ("LUMIERE", "LUMIÈRE"),
]
MINUSCOLE = {"di", "del", "della", "dei", "degli", "delle", "dell'", "in", "de"}


def indirizzo_casetta(denom):
    s = re.sub(r"^CAS\.?\s*ACQUA\s+", "", denom.strip(), flags=re.I)
    s = re.sub(r"\s+SNC$", "", s)
    for a, b in SCIOGLI:
        s = s.replace(a, b)
    parole = s.split()
    out = []
    for i, p in enumerate(parole):
        if i == 0 and p in SIGLE:
            out.append(SIGLE[p])
            continue
        q = p.lower()
        if q.startswith("dell'") and len(q) > 5:
            out.append("dell'" + q[5:].capitalize())
        elif i > 0 and q in MINUSCOLE and parole[i - 1] not in ("PIETRO",):
            out.append(q)
        elif q == "de" and i > 0:
            out.append("de")
        else:
            out.append(q[:1].upper() + q[1:])
    s = " ".join(out)
    return s.replace("Citta'", "Città").replace("Fra' ", "Fra' ")


def nome_fontanella(denom):
    """Le fontanelle col nome (le monumentali): "ACQUA FELICE (VILLA BORGHESE)" -> leggibile."""
    if not denom or denom.strip().lower() == "fontanella":
        return ""
    q = denom.strip().lower()
    parole = [p if p in MINUSCOLE else p[:1].upper() + p[1:] for p in q.split()]
    s = " ".join(parole)
    return re.sub(r"\((\w)", lambda m: "(" + m.group(1).upper(), s)


def main():
    if "--scarica" in sys.argv or not FONTI.exists():
        scarica()
    fonti = json.loads(FONTI.read_text(encoding="utf-8"))
    rif = {r["id"]: r for r in fonti["fontanelle_rifugi_climatici"]}
    viste = set()
    fontanelle, altro, senza_coord = [], 0, 0
    for v in fonti["vst_fontanelle"]:
        viste.add(v["id"])
        if v.get("stato") == "Altro":
            altro += 1
            continue
        r = rif.get(v["id"])
        if r:
            lat, lon = r["lat"], r["lon"]
        elif v.get("xy"):
            lat, lon = utm33_a_gradi(*v["xy"])
        else:
            senza_coord += 1
            continue
        tipo = v.get("tipo") if v.get("tipo") in INDICE_TIPO else None
        fontanelle.append((numero(v["id"]), INDICE_TIPO[tipo], lat, lon,
                           1 if v.get("stato") == "Attivo" else 0, nome_fontanella(v.get("nome"))))
    solo_rifugi = 0
    for r in fonti["fontanelle_rifugi_climatici"]:
        if r["id"] in viste:
            continue
        solo_rifugi += 1
        tipo = r.get("tipo") if r.get("tipo") in INDICE_TIPO else None
        fontanelle.append((numero(r["id"]), INDICE_TIPO[tipo], r["lat"], r["lon"], 0, ""))

    aree = carica_poligoni(QUARTIERI_PATH, ("codice", "denominazione", "tipo", "municipio"))

    def area_di(lat, lon):
        return trova_area(lon, lat, aree) or trova_area_vicina(lon, lat, aree)

    righe_f, fuori = [], 0
    for n, t, lat, lon, attiva, nome in sorted(fontanelle):
        a = area_di(lat, lon)
        if not a:
            fuori += 1
            continue
        riga = [n, t, round(lat, 5), round(lon, 5), attiva, a["codice"], a["municipio"]]
        if nome:
            riga.append(nome)
        righe_f.append(riga)
    righe_c = []
    for c in sorted(fonti["casetteacqua"], key=lambda c: numero(c["id"])):
        a = area_di(c["lat"], c["lon"])
        if not a:
            fuori += 1
            continue
        righe_c.append([numero(c["id"]), indirizzo_casetta(c["denom"]), round(c["lat"], 5),
                        round(c["lon"], 5), a["codice"], a["municipio"]])

    ids = [r[0] for r in righe_f]
    if len(ids) != len(set(ids)) or len({r[0] for r in righe_c}) != len(righe_c):
        raise SystemExit("id doppi nelle fontanelle o nelle case dell'acqua")
    USCITA.write_text(json.dumps({"data": fonti.get("scaricato", ""), "tipi": [e for _, e in TIPI],
                                  "f": righe_f, "c": righe_c},
                                 ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # Servizi della mappa principale: una riga per punto, senza accorpamento (due nasoni vicini
    # sono due nasoni).
    nuove = []
    for r in righe_f:
        tipo = TIPI[r[1]][1]
        nome = r[7] if len(r) > 7 else tipo
        dett = " · ".join(x for x in [tipo if nome != tipo else "",
                                      "" if r[4] else "stato non indicato"] if x)
        nuove.append((CAT_FONTANELLE, nome, r[5], r[6], r[2], r[3], ("", dett)))
    for r in righe_c:
        nuove.append((CAT_CASETTE, "Casa dell'acqua", r[4], r[5], r[2], r[3], (r[1], "")))
    d = json.loads(OUT_PATH.read_text(encoding="utf-8"))
    altre = [(d["c"][p[0]], p[1], p[2], p[3], p[4], p[5], tuple(p[6:])) for p in d["p"]
             if d["c"][p[0]] not in (CAT_FONTANELLE, CAT_CASETTE)]
    conte = {}
    for r in righe_f:
        conte[TIPI[r[1]][1]] = conte.get(TIPI[r[1]][1], 0) + 1
    print("acqua: %d fontanelle (%d attive, %d senza stato; %d 'Altro' tolte, %d solo nei rifugi "
          "climatici, %d senza coordinate), %d case dell'acqua, %d fuori dalle aree"
          % (len(righe_f), sum(r[4] for r in righe_f), sum(1 - r[4] for r in righe_f), altro,
             solo_rifugi, senza_coord, len(righe_c), fuori))
    print("per tipo: " + ", ".join("%s %d" % (k, v) for k, v in sorted(conte.items(), key=lambda x: -x[1])))
    scrivi(accorpa_doppioni(altre) + nuove)


if __name__ == "__main__":
    main()
