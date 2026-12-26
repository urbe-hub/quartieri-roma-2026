"""Test della lente Caldo (prepara_caldo.py e i valori in data/caldo/), senza rete."""

import copy
import json

import pytest

import prepara_caldo as pc

FONTI = {
    "aree": [{"codice": "R.I.1", "nome": "MONTI", "scarto_c": 1.2, "lst_c": 42.1, "ndvi": 0.21, "scene": 2},
             {"codice": "QU.VII.14", "nome": "CINECITTA'", "scarto_c": -0.4, "lst_c": 40.5, "ndvi": 0.33, "scene": 1}],
    "immagini": [{"data": "2025-07-02T09:52:00Z"}, {"data": "2024-06-07T09:53:00Z"}],
}
AREE = {"R.I.1": "MONTI", "QU.VII.14": "CINECITTÀ"}


def _aree_mappa():
    geo = json.loads(pc.QUARTIERI.read_text(encoding="utf-8"))
    return {f["properties"]["codice"]: f["properties"]["denominazione"] for f in geo["features"]}


def test_prepara():
    d = pc.prepara(FONTI, AREE)
    assert d == {"da": "2024-06-07", "al": "2025-07-02", "immagini": 2,
                 "a": {"R.I.1": [1.2, 42.1, 0.21, 2], "QU.VII.14": [-0.4, 40.5, 0.33, 1]}}


@pytest.mark.parametrize("cambia, errore", [
    (lambda f: f["aree"].append(dict(f["aree"][0])), "doppia"),
    (lambda f: f["aree"].append(dict(f["aree"][0], codice="R.I.99")), "la mappa non ha"),
    (lambda f: f["aree"][0].__setitem__("nome", "TREVI"), "nome diverso"),
    (lambda f: f["aree"][0].__setitem__("ndvi", None), "mancante"),
    (lambda f: f["aree"].pop(), "senza valore"),
])
def test_prepara_rifiuta(cambia, errore):
    f = copy.deepcopy(FONTI)
    cambia(f)
    with pytest.raises(ValueError, match=errore):
        pc.prepara(f, AREE)


def test_dati_veri_allineati_alla_fonte():
    """caldo.json e' quello che esce oggi da fonti.json: nessun valore cambiato a mano."""
    fonti = json.loads(pc.FONTI.read_text(encoding="utf-8"))
    d = json.loads(pc.USCITA.read_text(encoding="utf-8"))
    assert d == pc.prepara(fonti, _aree_mappa())
    assert len(d["a"]) == 457 and d["immagini"] == len(fonti["immagini"])
    assert {x["data"][5:7] for x in fonti["immagini"]} <= {"06", "07", "08"}
