#!/usr/bin/env python3
"""
Street art di Roma: le opere come categoria "street_art" dei servizi.

Fonti:
- OpenStreetMap (ODbL 1.0): tourism=artwork con artwork_type mural, graffiti o street_art
  dentro il Comune di Roma (relazione 41485), letti da Overpass e salvati in
  data/street_art/osm.json.
- Roma Capitale, turismoroma.it: le opere con scheda ufficiale (Blu Art 2025, M.U.Ro,
  Museo Condominiale di Tor Marancia), con nome, artista, coordinate e link, in
  data/street_art/ufficiali.json. Le schede senza coordinate o con coordinate fuori Roma
  restano fuori ("scartate" nello stesso file).

Il punto mostra il titolo dell'opera (o "Opera senza titolo") e come dettaglio l'artista,
l'anno e la fonte. Un'opera senza artista dice "artista da scoprire".

Uso:
    python3 prepara_street_art.py            # usa data/street_art/osm.json
    python3 prepara_street_art.py --scarica  # riscarica prima da Overpass
Riscrive solo la categoria "street_art" di data/servizi/servizi.json; le altre restano.
"""

import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # anche con python3 -I

from importa_servizi import (OUT_PATH, QUARTIERI_PATH, accorpa_doppioni, carica_poligoni,
                             trova_area, trova_area_vicina, scrivi)

CATEGORIA = "street_art"
QUI = Path(__file__).resolve().parent / "data" / "street_art"
OSM = QUI / "osm.json"
UFFICIALI = QUI / "ufficiali.json"
OVERPASS = "https://overpass-api.de/api/interpreter"
QUERY = ('[out:json][timeout:90];area(3600041485)->.a;'
         'nwr["tourism"="artwork"]["artwork_type"~"^(mural|graffiti|street_art)$"](area.a);'
         'out tags center;')


def scarica():
    req = urllib.request.Request(OVERPASS, data=urllib.parse.urlencode({"data": QUERY}).encode(),
                                 headers={"User-Agent": "quartieri-roma-2026"})
    with urllib.request.urlopen(req, timeout=120) as r:
        testo = r.read().decode("utf-8")
    json.loads(testo)
    QUI.mkdir(parents=True, exist_ok=True)
    OSM.write_text(testo, encoding="utf-8")


def dettaglio(artista, anno, fonte):
    # OSM separa piu' artisti con ";": si mostrano separati da una virgola
    if artista:
        artista = ", ".join(a.strip() for a in artista.split(";") if a.strip())
    return " · ".join(x for x in [artista or "artista da scoprire", anno, fonte] if x)


def main():
    if "--scarica" in sys.argv or not OSM.exists():
        scarica()
    opere, senza_punto = [], 0
    for el in json.loads(OSM.read_text(encoding="utf-8"))["elements"]:
        t = el.get("tags", {})
        lat = el.get("lat") or el.get("center", {}).get("lat")
        lon = el.get("lon") or el.get("center", {}).get("lon")
        if lat is None or lon is None:
            senza_punto += 1
            continue
        opere.append((t.get("name") or t.get("name:it"), t.get("artist_name") or t.get("artist"),
                      t.get("start_date"), "OpenStreetMap", lat, lon))
    uff = json.loads(UFFICIALI.read_text(encoding="utf-8"))
    for o in uff["opere"]:
        opere.append((o["nome"], o.get("artista"), o.get("anno"), "Turismo Roma", o["lat"], o["lon"]))

    aree = carica_poligoni(QUARTIERI_PATH, ("codice", "denominazione", "tipo", "municipio"))
    nuove, fuori = [], 0
    for nome, artista, anno, fonte, lat, lon in opere:
        area = trova_area(lon, lat, aree) or trova_area_vicina(lon, lat, aree)
        if not area:
            fuori += 1
            continue
        nuove.append((CATEGORIA, nome or "Opera senza titolo", area["codice"], area["municipio"],
                      round(lat, 5), round(lon, 5), ("", dettaglio(artista, anno, fonte))))

    d = json.loads(OUT_PATH.read_text(encoding="utf-8"))
    altre = [(d["c"][p[0]], p[1], p[2], p[3], p[4], p[5], tuple(p[6:])) for p in d["p"]
             if d["c"][p[0]] != CATEGORIA]
    print("street art: %d opere (%d fuori dalle aree, %d senza coordinate), schede ufficiali scartate: %d"
          % (len(nuove), fuori, senza_punto, len(uff.get("scartate", []))))
    # le opere non passano dall'accorpamento: due "Opera senza titolo" vicine sono due muri diversi
    scrivi(accorpa_doppioni(altre) + nuove)


if __name__ == "__main__":
    main()
