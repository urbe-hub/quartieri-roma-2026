"""Test del gruppo Rifiuti dei servizi (prepara_rifiuti.py), senza rete."""

import json
import re
from pathlib import Path

import pytest

import build
import prepara_rifiuti as pr

QUI = Path(__file__).resolve().parent


@pytest.mark.parametrize("grezzo, atteso", [
    ("VIALE DUILIO CAMBELLOTTI", "Viale Duilio Cambellotti"),
    ("VIA DELLA BUFALOTTA 592", "Via della Bufalotta 592"),
    ("P.ZA DEI RE DI ROMA", "Piazza dei Re di Roma"),
    ("VIA XX SETTEMBRE", "Via XX Settembre"),
    ("Via Cassia, km.19.600", "Via Cassia, km.19.600"),  # gia' leggibile: resta com'e'
    ("  VIA\u00a0SABOTINO ", "Via Sabotino"),
    ("", ""),
    (None, ""),
])
def test_leggibile(grezzo, atteso):
    assert pr.leggibile(grezzo) == atteso


def test_servizi_veri_hanno_le_tre_categorie():
    d = json.loads((QUI / "data" / "servizi" / "servizi.json").read_text(encoding="utf-8"))
    conta = {c: 0 for c in pr.CATEGORIE}
    for p in d["p"]:
        cat = d["c"][p[0]]
        if cat in conta:
            conta[cat] += 1
            assert pr.dentro(p[4], p[5])
            assert re.match(r"^(QU\.[IVX]+\.\d+|R\.[IVX]+|ZF\.[IVX]+\.\d+)$", p[2]), p
    assert conta[pr.CAT_CENTRI] >= 10
    assert conta[pr.CAT_ABITI] >= 250
    assert conta[pr.CAT_FARMACI] >= 500


def test_registro_icone_e_template():
    html = (QUI / "mappa-quartieri.template.html").read_text(encoding="utf-8")
    assert '{ chiave: "rifiuti",   etichetta: "Rifiuti" }' in html
    for c in pr.CATEGORIE:
        assert c in build.CATEGORIA_ICONA
        assert (QUI / "icone" / build.CATEGORIA_ICONA[c]).exists()
        riga = re.search(r'\{ chiave: "%s",.*\}' % c, html)
        assert riga and 'gruppo: "rifiuti"' in riga.group(0)
        assert "spenta: true" in riga.group(0) and "fuori15: true" in riga.group(0)


def test_tre_categorie_senza_accorpamento():
    import importa_servizi
    assert set(pr.CATEGORIE) <= importa_servizi.CATEGORIE_SENZA_ACCORPAMENTO


@pytest.mark.parametrize("grezzo, atteso", [
    ("Via Casal deÃ‚â€™ Pazzi, 64", "Via Casal de' Pazzi, 64"),
    ("Centro Cinecitta'-Togliatti", "Centro Cinecittà-Togliatti"),
    ("Largo Salvatore Zappala'", "Largo Salvatore Zappalà"),
    ("Via Fra' Albenzio", "Via Fra' Albenzio"),
    ("Via dell'Ateneo Salesiano", "Via dell'Ateneo Salesiano"),
])
def test_codifica_e_accenti(grezzo, atteso):
    assert pr.leggibile(grezzo) == atteso


@pytest.mark.parametrize("indirizzo, via", [
    ("Via della Bufalotta 592", "via della bufalotta"),
    ("Viale Europa, 35", "viale europa"),
    ("Via Cassia, km.19.600", "via cassia"),
    ("Via Ignazio Silone (2°ponte)", "via ignazio silone"),
    ("Largo Salvatore Zappalà", "largo salvatore zappala"),
])
def test_norma_via(indirizzo, via):
    assert pr.norma_via(indirizzo) == via


def test_niente_civici_finti():
    d = json.loads((QUI / "data" / "servizi" / "servizi.json").read_text(encoding="utf-8"))
    for p in d["p"]:
        if d["c"][p[0]] in pr.CATEGORIE:
            testo = json.dumps(p[6:], ensure_ascii=False)
            assert "99999" not in testo and "Ã" not in testo and "\\u0092" not in testo, p
