#!/usr/bin/env python3
"""Lente Caldo: quanto scaldano d'estate suolo e tetti, e quanta vegetazione c'e', area per area.

Fonte: USGS Landsat 8 e 9, Collection 2 Level 2, dal catalogo Microsoft Planetary Computer
(collezione landsat-c2-l2), pubblico dominio. I valori per area stanno in data/caldo/fonti.json,
con l'elenco delle immagini usate. Come sono calcolati:
- le immagini di giugno, luglio e agosto 2024, 2025 e 2026 con meno del 10% di nuvole e almeno il
  60% di Roma visibile;
- via nuvole, ombre, neve e acqua (QA_PIXEL, bit 0, 1, 3, 4, 5 e 7);
- temperatura della superficie da ST_B10 (DN * 0.00341802 + 149.0, in kelvin); NDVI da rosso e
  infrarosso vicino (riflettanza = DN * 0.0000275 - 0.2);
- per ogni immagine la media dei pixel dell'area (almeno 30) e lo scarto dalla media di tutti i
  pixel validi di Roma; poi, per area, la mediana fra le immagini.

Scrive data/caldo/caldo.json, i dati della lente:
    {"da": "AAAA-MM-GG", "al": "AAAA-MM-GG", "immagini": n,
     "a": {codice area: [scarto in gradi, temperatura in gradi, ndvi, immagini utili]}}

Uso:
    python3 prepara_caldo.py
"""

import json
import sys
import unicodedata
from pathlib import Path

BASE = Path(__file__).resolve().parent
QUARTIERI = BASE / "data" / "quartieri-2026.simplified.geojson"
FONTI = BASE / "data" / "caldo" / "fonti.json"
USCITA = BASE / "data" / "caldo" / "caldo.json"


def _nome(s):
    """Senza accenti ne' apostrofi: la fonte scrive CINECITTA', la mappa CINECITTÀ."""
    s = unicodedata.normalize("NFD", s.casefold())
    return "".join(c for c in s if c.isalnum() or c == " ")


def prepara(fonti, aree_mappa):
    """aree_mappa: {codice: nome} della mappa. Ogni area della mappa ha un valore, e viceversa."""
    righe = {}
    for r in fonti["aree"]:
        c = r["codice"]
        if c in righe:
            raise ValueError("area doppia: " + c)
        if c not in aree_mappa:
            raise ValueError("area che la mappa non ha: " + c)
        if _nome(r["nome"]) != _nome(aree_mappa[c]):
            raise ValueError("nome diverso per " + c + ": " + r["nome"] + ", nella mappa " + aree_mappa[c])
        valori = [r["scarto_c"], r["lst_c"], r["ndvi"], r["scene"]]
        if any(v is None for v in valori):
            raise ValueError("valore mancante: " + c)
        righe[c] = valori
    mancanti = sorted(set(aree_mappa) - set(righe))
    if mancanti:
        raise ValueError("aree senza valore: " + ", ".join(mancanti[:5]))
    giorni = sorted(s["data"][:10] for s in fonti["immagini"])
    return {"da": giorni[0], "al": giorni[-1], "immagini": len(giorni), "a": righe}


def main():
    geo = json.loads(QUARTIERI.read_text(encoding="utf-8"))
    aree = {f["properties"]["codice"]: f["properties"]["denominazione"] for f in geo["features"]}
    try:
        d = prepara(json.loads(FONTI.read_text(encoding="utf-8")), aree)
    except (KeyError, ValueError) as exc:
        raise SystemExit("Errore: " + str(FONTI) + " (" + str(exc) + ").")
    USCITA.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print("Caldo: " + str(len(d["a"])) + " aree, " + str(d["immagini"]) + " immagini dal " + d["da"] + " al " + d["al"] + ".")


if __name__ == "__main__":
    sys.exit(main())
