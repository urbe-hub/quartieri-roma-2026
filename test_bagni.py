"""Test dei bagni pubblici (prepara_bagni.py), senza rete."""

import json
import re
from pathlib import Path

import build
import prepara_bagni as pb

QUI = Path(__file__).resolve().parent


def test_filtri():
    b = {"id": "n1", "modificato": "2024-01-01", "tag": {"fee": "no"}}
    assert pb.libero(b) and pb.recente(b)
    assert not pb.libero({"tag": {"fee": "yes"}})
    assert not pb.libero({"tag": {"fee": "no", "access": "customers"}})
    assert not pb.libero({"tag": {"fee": "no", "airside": "yes"}})
    assert not pb.libero({"tag": {"fee": "no", "disused:amenity": "toilets"}})
    assert not pb.recente({"modificato": "2021-06-12", "tag": {}})
    assert pb.recente({"modificato": "2020-01-07", "tag": {"check_date": "2024-08-13"}})


def test_elenchi_separati():
    assert not set(pb.VERIFICATI) & pb.ESCLUSI
    for k, (dove, nota) in pb.VERIFICATI.items():
        assert re.match(r"^[nwr]\d+$", k) and dove


def test_servizi_veri():
    d = json.loads((QUI / "data" / "servizi" / "servizi.json").read_text(encoding="utf-8"))
    i = d["c"].index(pb.CAT)
    righe = [p for p in d["p"] if p[0] == i]
    assert 10 <= len(righe) <= len(pb.VERIFICATI)
    nomi = {v[0] for v in pb.VERIFICATI.values()}
    for p in righe:
        assert p[1] in nomi and "ratuito" not in "".join(map(str, p[6:]))


def test_registro():
    html = (QUI / "mappa-quartieri.template.html").read_text(encoding="utf-8")
    riga = re.search(r'\{ chiave: "bagni",.*\}', html).group(0)
    assert 'gruppo: "quartiere"' in riga and "spenta: true" in riga and "fuori15: true" in riga
    assert (QUI / "icone" / build.CATEGORIA_ICONA["bagni"]).exists()
