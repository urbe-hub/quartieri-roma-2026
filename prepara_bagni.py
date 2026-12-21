#!/usr/bin/env python3
"""
Bagni pubblici gratuiti e aperti a tutti, da OpenStreetMap (ODbL), controllati uno per uno.

Da OpenStreetMap i candidati sono i bagni (amenity=toilets) con fee=no e accesso libero o non
indicato (access yes, public, permissive o assente). Il 2026-12-21 a Roma erano 68. Restano fuori,
dopo il controllo di ciascuno sul contesto (i luoghi che lo contengono e quelli entro 40 m):
- i bagni dentro un luogo a pagamento o ad accesso riservato: Foro Romano e Palatino, scavi di
  Ostia antica, Luneur, Cinecitta' World, Galleria Borghese, catacombe, campeggi, airside;
- quelli dentro centri commerciali e outlet (sono dei clienti), ospedali e centri sociali;
- quelli delle spiagge, aperti solo d'estate;
- quelli senza una modifica o un check_date dal 2022 in poi (Verano, Laurentina, Santa Croce, la
  sede del Parco dell'Appia Antica, il Parco degli Eucalipti, l'ex Mattatoio, ...): niente prova
  recente che ci siano ancora;
- i doppioni dello stesso bagno a pochi metri (Stella Polare, Ciampino).
Restano quelli in VERIFICATI, con il nome del posto scritto a mano e una nota sugli orari.

I dati grezzi dei bagni tenuti stanno in data/bagni/fonti.json, cosi' lo script gira senza rete.
Con --scarica si rilegge OpenStreetMap: un bagno di VERIFICATI che non c'e' piu', o non e' piu'
gratuito e aperto, esce (e si dice); i candidati nuovi si stampano da controllare a mano e non
entrano finche' non sono in VERIFICATI.

Scrive solo la categoria "bagni" di data/servizi/servizi.json (le altre restano): va lanciato dopo
importa_servizi.py e gli altri script che riscrivono una categoria.

Uso:
    python3 prepara_bagni.py            # usa data/bagni/fonti.json
    python3 prepara_bagni.py --scarica  # rilegge OpenStreetMap (Overpass)
"""

import datetime
import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # anche con python3 -I

from importa_servizi import (OUT_PATH, QUARTIERI_PATH, accorpa_doppioni, carica_poligoni,
                             trova_area, scrivi)

QUI = Path(__file__).resolve().parent / "data" / "bagni"
FONTI = QUI / "fonti.json"
CAT = "bagni"
OVERPASS = ["https://overpass-api.de/api/interpreter",
            "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
            "https://overpass.kumi.systems/api/interpreter"]
QUERY = ('[out:json][timeout:120];nwr["amenity"="toilets"](41.65,12.23,42.10,12.86);'
         'out center meta;')
ACCESSO_LIBERO = ("yes", "public", "permissive", "")
DAL = "2022-01-01"   # una modifica o un check_date da qui in poi

# id OpenStreetMap -> (dove, nota sugli orari). Controllati il 2026-12-21.
VERIFICATI = {
    "n5188179714": ("Piazza del Colosseo", ""),
    "n13261450881": ("Via Baccina, al mercato rionale di Monti", "negli orari del mercato"),
    "n10437943104": ("Mercato di Testaccio", "negli orari del mercato"),
    "n849786031": ("Basilica di San Paolo fuori le mura", "negli orari della basilica"),
    "n5614315081": ("Basilica di San Giovanni in Laterano", "negli orari della basilica"),
    "n13325999305": ("Abbazia delle Tre Fontane, viale d'ingresso", "negli orari dell'abbazia"),
    "w1494186680": ("Abbazia delle Tre Fontane", "negli orari dell'abbazia"),
    "n3588048189": ("Villa di Massenzio, Appia Antica", "negli orari del complesso"),
    "n12875298643": ("Stazione Porta San Paolo (Roma-Lido)", "negli orari della stazione"),
    "w685493425": ("Stazione Ostia Antica (Roma-Lido)", "negli orari della stazione"),
    "n7142165651": ("Stazione Stella Polare (Roma-Lido)", "negli orari della stazione"),
    "n9084482795": ("Stazione Cristoforo Colombo (Roma-Lido)", "negli orari della stazione"),
    "n11494529380": ("Aeroporto di Ciampino, terminal", "negli orari del terminal"),
    "n13998122701": ("Via Mussomeli, Finocchio", "Lun-sab 8-20, dom 8:30-13 e 15:30-20"),
}

# Controllati il 2026-12-21 e lasciati fuori (vedi sopra): non si ripropongono a ogni --scarica.
ESCLUSI = {
    "n11139692823", "n12097935088", "n12097935089", "n12692089588", "n13730415401",
    "n14026559940", "n1507353123", "n1641216587", "n1926239960", "n2627713613",
    "n2627713628", "n2808659161", "n307953827", "n3180129640", "n3180129815",
    "n3180130696", "n3180421892", "n3180423056", "n4468808903", "n4936631424",
    "n5585348638", "n5614315091", "n5967646171", "n6261652487", "n6274885192",
    "n6274885573", "n6274893902", "n6636758887", "n6747186441", "n6939859092",
    "n8463716817", "n9054081778", "n9250058561", "n9376135173", "n9809569062",
    "n9979759317", "w111868603", "w1201524281", "w174373904", "w174373908",
    "w211927710", "w211927711", "w211927718", "w321995653", "w321995654",
    "w321995655", "w321995656", "w325444564", "w325444565", "w342124777",
    "w437061895", "w480975365", "w687982135", "w895453564",
}


def scarica():
    errori = []
    for url in OVERPASS:
        try:
            dati = urllib.parse.urlencode({"data": QUERY}).encode()
            req = urllib.request.Request(url, data=dati, headers={"User-Agent": "quartieri-roma-2026"})
            with urllib.request.urlopen(req, timeout=180) as r:
                el = json.loads(r.read().decode("utf-8"))["elements"]
            break
        except Exception as e:  # un server Overpass occupato: si prova il prossimo
            errori.append("%s: %s" % (url, e))
    else:
        raise SystemExit("Overpass non risponde:\n" + "\n".join(errori))
    if len(el) < 200:
        raise SystemExit("scarico incompleto: %d bagni" % len(el))
    tutti = []
    for x in el:
        lat = x.get("lat") or (x.get("center") or {}).get("lat")
        lon = x.get("lon") or (x.get("center") or {}).get("lon")
        if lat is None or lon is None:
            continue
        t = x.get("tags", {})
        tutti.append({"id": x["type"][0] + str(x["id"]), "lat": round(lat, 6), "lon": round(lon, 6),
                      "modificato": x.get("timestamp", "")[:10],
                      "tag": {k: v for k, v in t.items() if k in (
                          "fee", "access", "wheelchair", "changing_table", "check_date",
                          "opening_hours", "airside", "disused:amenity", "level", "indoor")}})
    QUI.mkdir(parents=True, exist_ok=True)
    tenuti = [b for b in tutti if b["id"] in VERIFICATI]
    candidati = [b for b in tutti if b["id"] not in VERIFICATI and b["id"] not in ESCLUSI
                 and libero(b) and recente(b)]
    FONTI.write_text(json.dumps({"scaricato": datetime.date.today().isoformat(), "bagni": tenuti},
                                ensure_ascii=False, indent=0), encoding="utf-8")
    return candidati


def libero(b):
    t = b["tag"]
    return (t.get("fee") == "no" and t.get("access", "") in ACCESSO_LIBERO
            and t.get("airside") != "yes" and "disused:amenity" not in t)


def recente(b):
    return max(b.get("modificato", ""), b["tag"].get("check_date", "")) >= DAL


def main():
    candidati = scarica() if "--scarica" in sys.argv or not FONTI.exists() else []
    fonti = json.loads(FONTI.read_text(encoding="utf-8"))
    aree = carica_poligoni(QUARTIERI_PATH, ("codice", "denominazione", "tipo", "municipio"))
    visti, nuove, usciti = set(), [], []
    for b in fonti["bagni"]:
        visti.add(b["id"])
        if b["id"] not in VERIFICATI or not libero(b):
            usciti.append(b["id"])
            continue
        a = trova_area(b["lon"], b["lat"], aree)
        if not a:
            usciti.append(b["id"])
            continue
        dove, nota = VERIFICATI[b["id"]]
        t = b["tag"]
        dett = []
        if t.get("wheelchair") == "yes":
            dett.append("Accessibile in sedia a rotelle")
        if t.get("changing_table") == "yes":
            dett.append("fasciatoio")
        if nota:
            dett.append(nota[0].lower() + nota[1:] if dett and not nota.startswith("Lun") else nota)
        nuove.append((CAT, dove, a["codice"], a["municipio"], round(b["lat"], 5),
                      round(b["lon"], 5), ("", " · ".join(dett)[:1].upper() + " · ".join(dett)[1:])))
    mancano = sorted(set(VERIFICATI) - visti)
    if len(nuove) < 10:
        raise SystemExit("troppo pochi bagni: %d (usciti %s, mancano %s)" % (len(nuove), usciti, mancano))
    d = json.loads(OUT_PATH.read_text(encoding="utf-8"))
    altre = [(d["c"][p[0]], p[1], p[2], p[3], p[4], p[5], tuple(p[6:])) for p in d["p"]
             if d["c"][p[0]] != CAT]
    print("bagni: %d gratuiti e aperti a tutti (dati del %s)" % (len(nuove), fonti.get("scaricato", "?")))
    if usciti or mancano:
        print("  usciti dal controllo: %s; non piu' in OpenStreetMap: %s" % (usciti, mancano))
    for b in (c for c in candidati if trova_area(c["lon"], c["lat"], aree)):
        print("  da controllare a mano: %s %s,%s (modificato %s) %s" % (
            b["id"], b["lat"], b["lon"], b["modificato"], b["tag"]))
    scrivi(accorpa_doppioni(altre) + nuove)


if __name__ == "__main__":
    main()
