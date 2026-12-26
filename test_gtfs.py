"""Test dei dati della lente Trasporti (prepara_gtfs.py, formato 2), su un mini-feed finto: niente rete, niente feed vero."""

import datetime
import json
import os
import sys
import zipfile
from pathlib import Path

import pytest

import prepara_gtfs as pg

D = datetime.date
RIF = D(2026, 11, 10)  # martedi': finestra dal lunedi' 9 al lunedi' 16
FINESTRA = [D(2026, 11, 9) + datetime.timedelta(days=k) for k in range(8)]
ISO = [d.isoformat() for d in FINESTRA]
ROMA = pg.FEED["roma"]

# ---------------------------------------------------------------- mini-feed

STOPS = [
    ("S1", "TERMINI (MA-MB-FS)", 41.9010, 12.5000),
    ("S2", "V.LE ANGELICO/CAMOZZI", 41.9050, 12.5050),
    ("S3", "BOCCA DELLA VERITA'", 41.9100, 12.5100),
    ("S4", "STAZ.NE TIBURTINA (MB-FL1)", 41.9150, 12.5150),
    ("S5", "_", 41.9200, 12.5200),
    ("S6", "SENZA LINEE", 41.9300, 12.5300),
]


def hms(sec):
    return f"{sec // 3600:02d}:{sec % 3600 // 60:02d}:{sec % 60:02d}"


def scrivi_feed(cartella, extra_trips=(), extra_righe=(), extra_routes=(), extra_cal=()):
    """Linee: 10 bus (due direzioni, una corsa oltre le 24 e una a timepoint diversi), M1 metro ad anello
    (stessa fermata prima e ultima), n7 notturna senza timepoint ne' metri (tutto a ora), 20F senza corse.
    Servizio A tutti i giorni dal 9 al 22 novembre 2026, E solo domenica 15, C solo il 2 (data stub)."""
    cartella.mkdir(parents=True, exist_ok=True)

    def w(nome, righe):
        (cartella / f"{nome}.txt").write_text("\n".join(righe) + "\n", encoding="utf-8")

    w("agency", ["agency_id,agency_name,agency_url,agency_timezone", "OP1,Atac,http://x,Europe/Rome", "TUS,TUSCIA,http://y,Europe/Rome"])
    w("routes", [
        "route_id,agency_id,route_short_name,route_long_name,route_type,route_color",
        "10,OP1,10,,3,",
        "M1,OP1,M1,,1,E27439",
        "n7,TUS,n7,_ - _,3,",
        "20F,OP1,20F,SENZA - SENZA,3,",
    ] + list(extra_routes))
    w("stops", ["stop_id,stop_code,stop_name,stop_lat,stop_lon"] + [f'{i},{i},"{n}",{la},{lo}' for i, n, la, lo in STOPS])
    date = [(D(2026, 11, 9) + datetime.timedelta(days=k), "A") for k in range(14)]
    date.append((D(2026, 11, 2), "C"))
    date.append((D(2026, 11, 15), "E"))
    w("calendar_dates", ["service_id,date,exception_type"] + [f"{s},{d:%Y%m%d},1" for d, s in date] + list(extra_cal))
    trips = [
        "route_id,service_id,trip_id,trip_headsign,direction_id,shape_id",
        "10,A,t1,CAPOLINEA UNO,0,sh1",
        "10,A,t2,CAPOLINEA UNO,0,sh1",
        "10,A,t3,CAPOLINEA UNO,0,sh1",       # notte: oltre le 24
        "10,A,t4,TERMINI,1,sh2",
        "10,A,t5,CAPOLINEA UNO,0,sh1",       # stessa sequenza, timepoint diversi: altro percorso
        "10,E,t6,CAPOLINEA UNO,0,sh1",       # solo domenica 15 (corsa in piu')
        "10,C,t7,CAPOLINEA UNO,0,sh1",       # solo il 2/11, data stub e fuori finestra: ignorata
        "M1,A,m1,ANELLO,0,sh3",
        "n7,A,n1,NOTTURNA,0,sh4",
        "10,A,t8,CAPOLINEA UNO,0,sh1",       # orari non monotoni: scartata
    ] + list(extra_trips)
    w("trips", trips)
    ST = ["trip_id,arrival_time,departure_time,stop_id,stop_sequence,shape_dist_traveled,timepoint"]

    def corsa(tid, partenza, fermate, metri, tp_idx):
        """Orari interpolati sui metri fra i timepoint (come il feed vero), poi riga per riga."""
        t_tp = {i: partenza + k * 600 for k, i in enumerate(tp_idx)}
        for i, st in enumerate(fermate):
            if i in t_tp:
                t = t_tp[i]
            else:
                a = max(j for j in t_tp if j < i)
                b = min(j for j in t_tp if j > i)
                t = round(t_tp[a] + (t_tp[b] - t_tp[a]) * (metri[i] - metri[a]) / (metri[b] - metri[a]))
            ST.append(f"{tid},{hms(t)},{hms(t)},{st},{i + 1},{metri[i]},{1 if i in t_tp else 0}")

    corsa("t1", 7 * 3600, ["S1", "S2", "S3", "S4"], [0, 500, 1500, 2000], [0, 3])
    corsa("t2", 8 * 3600, ["S1", "S2", "S3", "S4"], [0, 500, 1500, 2000], [0, 3])
    corsa("t3", 24 * 3600 + 20 * 60 + 30, ["S1", "S2", "S3", "S4"], [0, 500, 1500, 2000], [0, 3])
    corsa("t4", 9 * 3600, ["S4", "S3", "S1"], [0, 400, 2000], [0, 2])
    corsa("t5", 10 * 3600, ["S1", "S2", "S3", "S4"], [0, 500, 1500, 2000], [0, 1, 3])
    corsa("t6", 11 * 3600, ["S1", "S2", "S3", "S4"], [0, 500, 1500, 2000], [0, 3])
    corsa("t7", 6 * 3600, ["S1", "S2", "S3", "S4"], [0, 500, 1500, 2000], [0, 3])
    corsa("m1", 5 * 3600 + 30 * 60, ["S1", "S2", "S3", "S1"], [0, 300, 900, 1500], [0, 3])
    for i, (st, hh) in enumerate([("S4", 3600 * 23 + 10), ("S5", 3600 * 23 + 400), ("S1", 3600 * 24 + 61)]):
        ST.append(f"n1,{hms(hh)},{hms(hh)},{st},{i + 1},,0")
    for i, (st, hh) in enumerate([("S1", 3600), ("S2", 3000), ("S3", 3500)]):
        ST.append(f"t8,{hms(hh)},{hms(hh)},{st},{i + 1},{i * 100},0")
    ST += list(extra_righe)
    w("stop_times", ST)
    w("shapes", ["shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence,shape_dist_traveled"] + [
        f"{sid},{la},{lo},{k},{k * 100}" for sid in ("sh1", "sh2", "sh3", "sh4")
        for k, (la, lo) in enumerate([(41.9010, 12.5000), (41.9030, 12.5030), (41.9050, 12.5050), (41.9100, 12.5100), (41.9150, 12.5150)])
    ])


ADESSO = datetime.datetime(2026, 11, 10, 3, 0, tzinfo=datetime.timezone(datetime.timedelta(hours=1)))


def esegui(feed, out, rif=RIF, log=None, sorgenti=None):
    righe = [] if log is None else log
    ris = pg.prepara(sorgenti or [(ROMA, pg.Sorgente(feed))], out, rif, righe.append, adesso=ADESSO)
    carica = lambda p: json.loads((Path(out) / p).read_text(encoding="utf-8"))
    return ris, carica, righe


@pytest.fixture
def prodotto(tmp_path):
    feed = tmp_path / "feed"
    scrivi_feed(feed)
    out = tmp_path / "out"
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, out)
    return feeds[0], ris, carica, out, log, verifica, freq


def blocco(f, iso):
    """Le corse di una data: il blocco a cui punta bd (lista vuota se la data non ha corse)."""
    return f["b"][f["bd"][iso]] if iso in f["bd"] else []


# ---------------------------------------------------------------- nomi


@pytest.mark.parametrize("prima,dopo", [
    ("TERMINI (MA-MB-FS)", "Termini (MA-MB-FS)"),
    ("CINECITTA'", "Cinecittà"),
    ("BOCCA DELLA VERITA'", "Bocca della Verità"),
    ("PRENESTINA/TOR DE' SCHIAVI", "Prenestina/Tor de' Schiavi"),
    ("CASSIA/CORTINA D'AMPEZZO", "Cassia/Cortina d'Ampezzo"),
    ("POERIO/DALL'ONGARO", "Poerio/Dall'Ongaro"),
    ("V.LE ANGELICO/CAMOZZI", "V.le Angelico/Camozzi"),
    ("GREGORIO VII/STAZ. S. PIETRO (FS)", "Gregorio VII/Stazione S. Pietro (FS)"),
    ("STAZIONE LA STORTA (FL3)", "Stazione La Storta (FL3)"),
    ("Re Di Roma", "Re di Roma"),
    ("G.R.A.", "G.R.A."),
    ("S.CALLISTO", "S. Callisto"),
    ("XX SETTEMBRE/PIAVE", "XX Settembre/Piave"),
    ("LGT THAON DI REVEL/DUCA D'AOSTA", "Lungotevere Thaon di Revel/Duca d'Aosta"),
    ("  SAN   PAOLO ( MB ) ", "San Paolo (MB)"),
    ("PORTA FURBA - QUADRARO", "Porta Furba - Quadraro"),
    ("_", ""),
    ("", ""),
])
def test_nomi(prima, dopo):
    assert pg.normalizza_nome(prima) == dopo


def test_gestori_e_ordine_naturale():
    assert pg.nome_gestore("TROIANI") == "Troiani"
    assert pg.nome_gestore("Atac") == "Atac"
    assert pg.nome_gestore("BIS") == "BIS"
    assert pg.nome_gestore("ATR Mobility") == "ATR Mobility"
    ordine = sorted(["19", "2", "081", "8", "C2", "n11", "2F", "10"], key=pg.chiave_naturale)
    assert ordine == ["2", "2F", "8", "10", "19", "081", "C2", "n11"]


# ---------------------------------------------------------------- calendario, finestra, stub, giorno delle frequenze


def test_festivi():
    assert D(2026, 4, 6) in pg.festivi(2026)  # lunedi' di Pasqua
    assert D(2026, 6, 29) in pg.festivi(2026)  # Santi Pietro e Paolo, Roma
    assert D(2026, 12, 8) in pg.festivi(2026)
    assert pg.pasqua(2026) == D(2026, 4, 5)
    assert pg.tipo_giorno(D(2026, 11, 9)) == "fer"
    assert pg.tipo_giorno(D(2026, 11, 13)) == "ven"
    assert pg.tipo_giorno(D(2026, 11, 14)) == "sab"
    assert pg.tipo_giorno(D(2026, 11, 15)) == "fes"
    assert pg.tipo_giorno(D(2026, 12, 8)) == "fes"  # festivo infrasettimanale


def test_finestra_di_otto_date():
    assert pg.finestra(RIF) == FINESTRA
    assert len(FINESTRA) == 8 and FINESTRA[0] == RIF - datetime.timedelta(days=1)
    assert pg.finestra(D(2026, 12, 31))[-1] == D(2027, 1, 6)  # a cavallo dell'anno


def test_stati_delle_date():
    corse = {D(2026, 11, 2): 3, D(2026, 11, 9): 100, D(2026, 11, 10): 98, D(2026, 11, 11): 34, D(2026, 11, 15): 10,
             D(2026, 11, 22): 60}
    s = pg.stati_date(corse, [D(2026, 11, 2), D(2026, 11, 9), D(2026, 11, 10), D(2026, 11, 11), D(2026, 11, 12),
                              D(2026, 11, 15)])
    assert s[D(2026, 11, 2)] == "stub"      # 3 su 100 (feriale piu' ricco)
    assert s[D(2026, 11, 11)] == "stub"     # 34 < 35% di 100
    assert s[D(2026, 11, 9)] == s[D(2026, 11, 10)] == "ok"
    assert s[D(2026, 11, 12)] == "assente"  # nessuna corsa
    assert s[D(2026, 11, 15)] == "stub"     # la domenica si confronta con le domeniche: 10 su 60


def test_giorno_delle_frequenze():
    tutte = set(pg.finestra(RIF))
    assert pg.giorno_frequenze(pg.finestra(RIF), tutte) == (D(2026, 11, 10), False)  # martedi' rif
    # giovedi' 12: si cerca da oggi in avanti, quindi il 12 e non ieri 11
    assert pg.giorno_frequenze(pg.finestra(D(2026, 11, 12)), set(pg.finestra(D(2026, 11, 12)))) == (D(2026, 11, 12), False)
    # venerdi' 13: da oggi in avanti il primo martedi'-giovedi' e' il 17; ieri (giovedi' 12) solo per ultimo
    assert pg.giorno_frequenze(pg.finestra(D(2026, 11, 13)), set(pg.finestra(D(2026, 11, 13))))[0] == D(2026, 11, 17)
    # l'8/12 e' martedi' ma festivo: vale il mercoledi' 9
    assert pg.giorno_frequenze(pg.finestra(D(2026, 12, 8)), set(pg.finestra(D(2026, 12, 8))))[0] == D(2026, 12, 9)
    # Vigilia e San Silvestro (giovedi' 2026) non sono idonei
    assert pg.giorno_frequenze(pg.finestra(D(2026, 12, 25)), set(pg.finestra(D(2026, 12, 25))))[0] == D(2026, 12, 29)
    assert pg.giorno_frequenze(pg.finestra(D(2027, 1, 1)), {D(2026, 12, 31), D(2027, 1, 4), D(2027, 1, 7)})[0] == D(2027, 1, 7)
    # nessun martedi'-giovedi' con orari: ripiego sul primo feriale da oggi, e si dice
    solo = {D(2026, 11, 9), D(2026, 11, 13)}
    assert pg.giorno_frequenze(pg.finestra(RIF), solo) == (D(2026, 11, 13), True)
    with pytest.raises(SystemExit):
        pg.giorno_frequenze(pg.finestra(RIF), {D(2026, 11, 14), D(2026, 11, 15)})


def test_ora_di_roma():
    utc = datetime.timezone.utc
    assert pg.ora_di_roma(datetime.datetime(2026, 11, 10, 23, 30, tzinfo=utc)).isoformat() == "2026-11-11T00:30:00+01:00"
    assert pg.ora_di_roma(datetime.datetime(2026, 7, 1, 12, 0, tzinfo=utc)).isoformat() == "2026-07-01T14:00:00+02:00"
    assert pg.ora_di_roma(datetime.datetime(2026, 3, 29, 0, 59, tzinfo=utc)).utcoffset() == datetime.timedelta(hours=1)
    assert pg.ora_di_roma(datetime.datetime(2026, 3, 29, 1, 0, tzinfo=utc)).utcoffset() == datetime.timedelta(hours=2)
    assert pg.ora_di_roma(datetime.datetime(2026, 10, 25, 1, 0, tzinfo=utc)).utcoffset() == datetime.timedelta(hours=1)


def test_calendario_con_calendar_txt(tmp_path):
    feed = tmp_path / "feed"
    scrivi_feed(feed, extra_cal=["A,20261112,2"])  # il 12 tolto ad A
    (feed / "calendar.txt").write_text(
        "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n"
        "W,1,1,1,1,1,0,0,20261109,20261120\n", encoding="utf-8")
    sd = pg.leggi_calendario(pg.Sorgente(feed))
    assert D(2026, 11, 12) not in sd["A"] and D(2026, 11, 13) in sd["A"]
    assert sorted(sd["W"]) == [D(2026, 11, d) for d in (9, 10, 11, 12, 13, 16, 17, 18, 19, 20)]


# ---------------------------------------------------------------- orari per data, blocchi condivisi


def test_blocchi_condivisi_fra_date_uguali(prodotto):
    dati, ris, carica, out, log, verifica, freq = prodotto
    f = carica("linee/10.json")
    assert list(f["bd"]) == ISO  # tutte le 8 date, in ordine
    assert len(f["b"]) == 2      # tutti i giorni uguali tranne domenica 15 (t6 in piu')
    assert {f["bd"][i] for i in ISO if i != "2026-11-15"} == {0} and f["bd"]["2026-11-15"] == 1
    assert [len(blocco(f, i)) for i in ISO] == [5, 5, 5, 5, 5, 5, 6, 5]
    l10 = next(l for l in carica("linee.json")["l"] if l["id"] == "10")
    assert l10["k"] == {i: (6 if i == "2026-11-15" else 5) for i in ISO}
    m1 = carica("linee/M1.json")
    assert len(m1["b"]) == 1 and set(m1["bd"].values()) == {0}


def test_orari_oltre_le_24(prodotto):
    dati, ris, carica, out, log, verifica, freq = prodotto
    f = carica("linee/10.json")
    notte = [r for r in blocco(f, "2026-11-10") if r[1] == 24 * 60 + 21]  # 24:20:30 -> 1461 min (arrotondato)
    assert len(notte) == 1
    p = f["p"][notte[0][0]]
    assert pg.ricostruisci_orari(p["m"], p["tp"], notte[0][1], notte[0][2:])[0] == (24 * 60 + 21) * 60


def test_interpolazione():
    t = pg.ricostruisci_orari([0, 500, 1500, 2000], [0, 3], 7 * 60, [20])
    assert t == [7 * 3600, 7 * 3600 + 300, 7 * 3600 + 900, 7 * 3600 + 1200]
    t = pg.ricostruisci_orari([0, 0, 0, 100], [0, 1, 3], 600, [0, 10])
    assert t[:2] == [36000, 36000] and t[3] == 36600
    assert pg.minuti(89.4) == 1 and pg.minuti(90) == 2 and pg.minuti(29.99) == 0


def test_percorsi_multipli(prodotto):
    dati, ris, carica, out, log, verifica, freq = prodotto
    f = carica("linee/10.json")
    assert len(f["p"]) == 3
    assert f["p"][0]["d"] == 0 and f["p"][0]["tp"] == [0, 3]
    assert {tuple(p["tp"]) for p in f["p"]} == {(0, 3), (0, 1, 3), (0, 2)}
    assert [p["h"] for p in f["p"] if p["d"] == 1] == ["Termini"]
    assert f["p"][0]["h"] == "Capolinea Uno"
    for b in f["b"]:
        partenze = [r[1] for r in b]
        assert partenze == sorted(partenze)


def test_corse_scartate_e_ignorate(prodotto):
    dati, ris, carica, out, log, verifica, freq = prodotto
    assert dati["scartate"] == {"orari non monotoni": 1}  # t8
    assert "t7" not in dati["tempi"]  # servizio solo in una data stub fuori finestra
    assert sum(p.n_tutte for p in dati["percorsi"].values() if p.linea == "10") == 6  # t1 t2 t3 t4 t5 t6


def test_anello(prodotto):
    dati, ris, carica, out, log, verifica, freq = prodotto
    p = carica("linee/M1.json")["p"][0]
    assert p["f"] == ["S1", "S2", "S3", "S1"]
    assert p["tp"] == [0, 3] and p["m"] == [0, 300, 900, 1500]
    fermate = {r[0]: r for r in carica("fermate.json")["f"]}
    assert fermate["S1"][4].count(fermate["S1"][4][0]) == 1


def test_corsa_senza_timepoint_ne_metri(prodotto):
    dati, ris, carica, out, log, verifica, freq = prodotto
    f = carica("linee/n7.json")
    p = f["p"][0]
    assert p["tp"] == [0, 1, 2]
    assert p["m"][0] == 0 and p["m"] == sorted(p["m"]) and p["m"][-1] > 0
    r = blocco(f, "2026-11-10")[0]
    assert r[1] == 23 * 60
    assert pg.ricostruisci_orari(p["m"], p["tp"], r[1], r[2:])[2] == pytest.approx(round((24 * 3600 + 61) / 60) * 60)


# ---------------------------------------------------------------- verifiche bloccanti


def test_ricostruzione_su_tutte_le_date(prodotto):
    dati, ris, carica, out, log, verifica, freq = prodotto
    assert sorted(verifica["per_data"]) == ISO
    for iso, (totale, ok) in verifica["per_data"].items():
        assert totale > 0 and ok == totale
    testo = "\n".join(log)
    assert all(f"{iso}: righe" in testo for iso in ISO)
    assert "entro 60 s: 100.000%" in testo


def test_ricostruzione_bloccante(tmp_path):
    feed = tmp_path / "feed"
    scrivi_feed(feed)
    sporco = (feed / "stop_times.txt").read_text().splitlines()
    sporco = [f"t1,07:06:00,07:06:00,S2,2,500,0" if l.startswith("t1,") and ",S2," in l else l for l in sporco]
    (feed / "stop_times.txt").write_text("\n".join(sporco) + "\n")
    with pytest.raises(SystemExit, match="ricostruzione sotto"):
        esegui(feed, tmp_path / "out")


def test_verifica_fallita_lascia_i_file_di_prima(tmp_path, prodotto):
    dati, ris, carica, out, log, verifica, freq = prodotto
    prima = {p.relative_to(out): p.read_bytes() for p in out.rglob("*") if p.is_file()}
    feed = tmp_path / "sporco"
    scrivi_feed(feed)
    sporco = (feed / "stop_times.txt").read_text().splitlines()
    sporco = [f"t1,07:06:00,07:06:00,S2,2,500,0" if l.startswith("t1,") and ",S2," in l else l for l in sporco]
    (feed / "stop_times.txt").write_text("\n".join(sporco) + "\n")
    with pytest.raises(SystemExit):
        esegui(feed, out)
    dopo = {p.relative_to(out): p.read_bytes() for p in out.rglob("*") if p.is_file()}
    assert dopo == prima
    assert not (out / pg.APPOGGIO).exists()


def test_parita_col_feed(prodotto):
    dati, ris, carica, out, log, verifica, freq = prodotto
    for D_, q in dati["parita"].items():
        assert q["resto"] == 0
        assert q["feed"] + q["pezzi_in_piu"] == q["file"] + q["scartate"] + q["gemelle"] + q["identiche"] + q["senza_stop_times"]
    assert dati["parita"][D(2026, 11, 10)]["scartate"] == 1  # t8


def test_frequenze_bloccanti(tmp_path, prodotto):
    dati, ris, carica, out, log, verifica, freq = prodotto
    fermate = carica("fermate.json")
    fermate["f"][0][6][0] += 1  # un passaggio in piu' scritto a mano: non torna coi file di linea
    (out / "fermate.json").write_text(json.dumps(fermate), encoding="utf-8")
    with pytest.raises(SystemExit, match="Frequenze negli indici"):
        pg.verifica_frequenze(out, ris, [dati], RIF, lambda *_: None)


# ---------------------------------------------------------------- frequenze per fascia


def test_frequenze_per_linea_direzione_e_fascia(prodotto):
    dati, ris, carica, out, log, verifica, freq = prodotto
    per_id = {l["id"]: l for l in carica("linee.json")["l"]}
    # 10 il martedi' 10: andata t1 7:00, t2 8:00 (7-10: 2 in 3 ore), t5 10:00 (10-16: 1 in 6 ore), t3 alle 24:20 fuori;
    # ritorno t4 9:00
    assert per_id["10"]["fq"] == {"0": [0.7, 0.2, 0, 0], "1": [0.3, 0, 0, 0]}
    assert per_id["M1"]["fq"] == {"0": [0, 0, 0, 0]}  # parte alle 5:30, prima delle fasce
    assert per_id["n7"]["fq"] == {"0": [0, 0, 0, 0.2]}  # 23:00, una corsa in 4 ore
    assert per_id["20F"]["fq"] == {}  # nessun percorso


def test_passaggi_per_fermata_e_fascia(prodotto):
    dati, ris, carica, out, log, verifica, freq = prodotto
    f = {r[0]: r for r in carica("fermate.json")["f"]}
    # S1: t1 7:00, t2 8:00, t5 10:00 (t4 e n1 vi finiscono, m1 ci passa alle 5:30 e ci torna alla fine)
    assert f["S1"][6] == [0.7, 0.2, 0, 0]
    # S4: capolinea di t4 (9:00) e prima fermata di n1 (23:00); t1 t2 t5 ci finiscono
    assert f["S4"][6] == [0.3, 0, 0, 0.2]
    assert f["S6"][6] == [0, 0, 0, 0]
    assert freq["scarto"] == 0.0 and freq["scritte"] == freq["grezzo"]


def test_per_ora():
    assert pg.per_ora(18, 0) == 6 and isinstance(pg.per_ora(18, 0), int)
    assert pg.per_ora(17, 0) == 5.7 and pg.per_ora(1, 1) == 0.2 and pg.per_ora(0, 3) == 0
    assert pg.fascia(7 * 60) == 0 and pg.fascia(10 * 60 - 1) == 0 and pg.fascia(10 * 60) == 1
    assert pg.fascia(6 * 60 + 59) is None and pg.fascia(24 * 60) is None and pg.fascia(23 * 60 + 59) == 3


# ---------------------------------------------------------------- forma di manifest, indici e file di linea


def test_forma_manifest(prodotto):
    dati, ris, carica, out, log, verifica, freq = prodotto
    m = carica("manifest.json")
    assert list(m) == ["v", "generato", "rif", "gen", "date", "frequenze", "feed", "saltati", "conteggi", "pesi"]
    assert m["gen"] == "20261110030000"
    assert m["saltati"] == {}
    assert m["v"] == 2 and m["rif"] == "2026-11-10" and m["date"] == ISO
    assert m["generato"] == "2026-11-10T03:00:00+01:00"
    assert m["frequenze"] == {"giorno": "2026-11-10", "ripiego": False, "fasce": [[7, 10], [10, 16], [16, 20], [20, 24]]}
    roma = m["feed"]["roma"]
    assert list(roma) == ["nome", "fonte", "licenza", "pagina", "url", "data", "calendario", "servizio", "date", "gestori",
                          "linee", "fermate", "incerte", "notti"]
    assert roma["nome"] == "Roma Servizi per la Mobilità" and roma["incerte"] == []
    assert roma["gestori"] == {"Atac": "2026-11-22", "Tuscia": "2026-11-22"}
    assert roma["date"] == {i: "ok" for i in ISO} and roma["calendario"] == ["2026-11-02", "2026-11-22"]
    assert roma["servizio"] == ["2026-11-02", "2026-11-22"]
    assert roma["licenza"] == "CC BY-SA 4.0" and "Roma Servizi per la Mobilità" in roma["fonte"]
    assert datetime.date.fromisoformat(roma["data"])
    assert roma["linee"] == 4 and roma["fermate"] == 6
    assert m["conteggi"]["linee"] == {"metro": 1, "tram": 0, "bus": 3, "cotral": 0, "treno": 0}
    assert m["conteggi"]["corse"]["2026-11-15"] == 6 + 1 + 1 and m["conteggi"]["senza_corse"] == 1
    assert m["pesi"]["linee"][0] == 4 and m["pesi"]["massimo"][0].startswith("linee/")
    assert m["pesi"]["linee.json"][0] == (out / "linee.json").stat().st_size


def test_forma_linee(prodotto):
    dati, ris, carica, out, log, verifica, freq = prodotto
    d = carica("linee.json")
    assert list(d) == ["v", "rif", "gen", "date", "l"] and d["v"] == 2 and d["rif"] == "2026-11-10" and d["date"] == ISO
    assert d["gen"] == "20261110030000"
    assert [l["id"] for l in d["l"]] == ["M1", "10", "20F", "n7"]
    for l in d["l"]:
        assert list(l) == ["id", "t", "s", "n", "a", "fo", "c", "k", "fq", "g"]  # "dal" solo quando serve: qui mai
        assert l["t"] in pg.TIPI_LINEA and l["fo"] == "roma"
        assert all(i in ISO and n > 0 for i, n in l["k"].items())
        assert all(len(v) == 4 for v in l["fq"].values()) and len(l["fq"]) == len(l["g"])
        for g in l["g"]:
            assert len(g) % 2 == 0 and all(isinstance(x, int) for x in g)
    per_id = {l["id"]: l for l in d["l"]}
    assert per_id["M1"]["c"] == "E27439" and per_id["10"]["c"] == ""
    assert per_id["n7"]["s"] == ["notturna"] and per_id["10"]["s"] == []
    assert per_id["10"]["a"] == "Atac" and per_id["n7"]["a"] == "Tuscia"
    assert per_id["20F"]["k"] == {} and per_id["20F"]["s"] == [] and per_id["20F"]["g"] == []


def test_nomi_delle_linee(prodotto):
    dati, ris, carica, out, log, verifica, freq = prodotto
    per_id = {l["id"]: l for l in carica("linee.json")["l"]}
    assert per_id["10"]["n"] == "Termini (MA-MB-FS) / Stazione Tiburtina (MB-FL1)"
    assert per_id["M1"]["n"] == "Termini (MA-MB-FS)"
    assert per_id["n7"]["n"] == "Stazione Tiburtina (MB-FL1) / Termini (MA-MB-FS)"
    assert pg.nome_linea("FIESSE - STAZIONE PRIMA PORTA", [], {}) == "Fiesse / Stazione Prima Porta"
    assert pg.nome_linea("MONTI SAN PAOLO- CONFORTI - ANTIFANE- ISOLA 46", [], {}) == "Monti San Paolo/Conforti / Antifane/Isola 46"


def test_forma_fermate(prodotto):
    dati, ris, carica, out, log, verifica, freq = prodotto
    d = carica("fermate.json")
    assert list(d) == ["v", "rif", "gen", "f"] and d["v"] == 2 and d["rif"] == "2026-11-10" and d["gen"] == "20261110030000"
    assert [r[0] for r in d["f"]] == ["S1", "S2", "S3", "S4", "S5", "S6"]
    for r in d["f"]:
        assert len(r) == 7 and isinstance(r[1], str) and isinstance(r[2], int) and isinstance(r[3], int)
        assert all(isinstance(i, int) for i in r[4]) and r[4] == sorted(r[4]) and r[5] in range(64)
        assert len(r[6]) == 4 and all(isinstance(x, (int, float)) and x >= 0 for x in r[6])
    s1, s2, s5, s6 = d["f"][0], d["f"][1], d["f"][4], d["f"][5]
    assert s1[1] == "Termini (MA-MB-FS)" and s1[2] == 4190100 and s1[3] == 1250000
    assert s2[1] == "V.le Angelico/Camozzi"
    assert s5[1] == "Fermata S5"
    assert s6[4] == [] and s6[5] == 0 and ris["senza_linee"] == ["S6"]
    assert s1[4] == [0, 1, 3] and s1[5] == 1 | 4 | 8
    assert s2[4] == [0, 1] and s2[5] == 1 | 4


def test_forma_file_di_linea(prodotto):
    dati, ris, carica, out, log, verifica, freq = prodotto
    assert sorted(p.name for p in (out / "linee").glob("*.json")) == ["10.json", "20F.json", "M1.json", "n7.json"]
    for sigla in ("10", "M1", "n7", "20F"):
        f = carica(f"linee/{sigla}.json")
        assert list(f) == ["v", "id", "rif", "gen", "p", "b", "bd"] and f["v"] == 2 and f["id"] == sigla and f["rif"] == "2026-11-10"
        assert f["gen"] == "20261110030000"
        for p in f["p"]:
            assert list(p) == ["d", "h", "f", "m", "tp", "g"]
            assert len(p["f"]) == len(p["m"]) and p["d"] in (0, 1)
            assert p["tp"][0] == 0 and p["tp"][-1] == len(p["f"]) - 1 and p["tp"] == sorted(p["tp"])
            assert p["m"] == sorted(p["m"]) and p["m"][0] == 0
        assert all(i in ISO for i in f["bd"]) and sorted(set(f["bd"].values())) == list(range(len(f["b"])))
        assert len({json.dumps(b) for b in f["b"]}) == len(f["b"])  # niente blocchi doppi
        for b in f["b"]:
            assert b
            for r in b:
                assert 0 <= r[0] < len(f["p"]) and len(r) == 2 + len(f["p"][r[0]]["tp"]) - 1
                assert all(isinstance(x, int) for x in r)
    assert carica("linee/20F.json")["b"] == [] and carica("linee/20F.json")["bd"] == {}


def test_geometria_a_delta(prodotto):
    dati, ris, carica, out, log, verifica, freq = prodotto
    g = carica("linee/10.json")["p"][0]["g"]
    assert (sum(g[0::2]), sum(g[1::2])) == (round(41.9150 * 1e5), round(12.5150 * 1e5))


# ---------------------------------------------------------------- date mancanti e stub


def test_date_mancanti_marcate(tmp_path):
    feed = tmp_path / "feed"
    scrivi_feed(feed)
    rif = D(2026, 11, 20)  # finestra 19-26: il servizio finisce il 22
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / "out", rif=rif)
    attese = {(D(2026, 11, 19) + datetime.timedelta(days=k)).isoformat(): ("ok" if k < 4 else "assente") for k in range(8)}
    assert man["feed"]["roma"]["date"] == attese
    f = carica("linee/10.json")
    assert sorted(f["bd"]) == ["2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22"]
    assert "ATTENZIONE: feed roma, data 2026-11-23 assente" in "\n".join(log)
    assert man["frequenze"]["giorno"] == "2026-11-19"
    assert sorted(verifica["per_data"]) == sorted(k for k, v in attese.items() if v == "ok")


def test_data_stub_nella_finestra(tmp_path):
    feed = tmp_path / "feed"
    # il 12 il servizio A e' tolto e resta una corsa sola: data stub, niente orari
    scrivi_feed(feed, extra_cal=["A,20261112,2", "S,20261112,1"], extra_trips=["10,S,s1,CAPOLINEA UNO,0,sh1"],
                extra_righe=[f"s1,12:00:00,12:00:00,S1,1,0,1", f"s1,12:10:00,12:10:00,S4,2,2000,1"])
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / "out")
    assert man["feed"]["roma"]["date"]["2026-11-12"] == "stub"
    assert "2026-11-12" not in carica("linee/10.json")["bd"]
    assert "2026-11-12" not in man["conteggi"]["corse"] or man["conteggi"]["corse"]["2026-11-12"] == 0
    # la coda dell'11 non si unisce alla data stub del 12: resta intera
    assert feeds[0]["pulizia"][D(2026, 11, 11)]["senza_succ"]


def test_nessuna_data_con_orari_si_ferma(tmp_path):
    feed = tmp_path / "feed"
    scrivi_feed(feed)
    with pytest.raises(SystemExit, match="nessuna data della finestra"):
        esegui(feed, tmp_path / "out", rif=D(2027, 1, 10))


# ---------------------------------------------------------------- sorgente, zip, uscita


def test_riga_fuori_posto_e_zip(tmp_path):
    feed = tmp_path / "feed"
    scrivi_feed(feed)
    righe = (feed / "stop_times.txt").read_text().splitlines()
    i = next(k for k, r in enumerate(righe) if r.startswith("t2,08:") and ",S4," in r)
    righe.append(righe.pop(i))  # la riga finale di t2 lontano dalle sue: la corsa va rimessa insieme
    (feed / "stop_times.txt").write_text("\n".join(righe) + "\n")
    zp = tmp_path / "grezzi" / "roma" / ROMA.nome_zip
    zp.parent.mkdir(parents=True)
    with zipfile.ZipFile(zp, "w", zipfile.ZIP_DEFLATED) as z:
        for p in feed.glob("*.txt"):
            z.write(p, "sotto/cartella/" + p.name)  # i membri possono stare in sottocartelle: si legge per nome
    s = pg.Sorgente(zp.parent, ROMA.nome_zip)
    assert s.zip is not None and not list(zp.parent.glob("*.txt"))  # letto dallo zip, niente scompattato
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(None, tmp_path / "out", sorgenti=[(ROMA, s)])
    assert feeds[0]["spezzate"] == {"t2"}
    assert feeds[0]["scartate"] == {"orari non monotoni": 1}
    assert verifica["quota"] == 1.0
    with zipfile.ZipFile(zp) as z:  # la data di produzione: quella scritta nello zip (non la data di oggi: mezzanotte)
        attesa = max(datetime.datetime(*i.date_time) for i in z.infolist()).date()
    assert man["feed"]["roma"]["data"] == attesa.isoformat()


def test_sorgente_mancante(tmp_path):
    with pytest.raises(SystemExit):
        pg.Sorgente(tmp_path)


def test_tocca_solo_i_suoi_file(tmp_path, prodotto):
    dati, ris, carica, out, log, verifica, freq = prodotto
    (out / "linee" / "vecchia.json").write_text("{}")
    (out / "ferrovie.json").write_text('{"di": "un altro script"}')
    (out / "FORMATO.md").write_text("contratto")
    esegui(tmp_path / "feed", out)
    assert not (out / "linee" / "vecchia.json").exists()
    assert (out / "ferrovie.json").read_text() == '{"di": "un altro script"}'
    assert (out / "FORMATO.md").read_text() == "contratto"
    assert sorted(p.name for p in out.iterdir()) == ["FORMATO.md", "fermate.json", "ferrovie.json", "linee", "linee.json", "manifest.json"]


def test_riga_di_comando_con_data(tmp_path):
    grezzi = tmp_path / "grezzi"
    scrivi_feed(grezzi / "roma")
    out = tmp_path / "out"
    pg.main([str(grezzi), "--data", "2026-11-12", "--out", str(out), "--feed", "roma"])
    m = json.loads((out / "manifest.json").read_text(encoding="utf-8"))
    assert m["rif"] == "2026-11-12" and m["date"][0] == "2026-11-11" and m["date"][-1] == "2026-11-18"
    assert m["frequenze"]["giorno"] == "2026-11-12"  # giovedi' rif: da oggi in avanti
    with pytest.raises(SystemExit):
        pg.main([str(grezzi), "--feed", "nessuno", "--out", str(out)])


# ---------------------------------------------------------------- piu' feed: il punto di estensione


class Finto(pg.Roma):
    nome = "finto"
    prefisso = "zz-"
    fonte = "Feed finto"
    licenza = "nessuna"


def test_registrazione_dei_feed():
    with pytest.raises(ValueError, match="prefisso"):
        pg.registra(type("SenzaPrefisso", (pg.Roma,), {"nome": "altro", "prefisso": ""})())
    with pytest.raises(ValueError):
        pg.registra(type("Doppio", (pg.Roma,), {"nome": "roma", "prefisso": "x-"})())
    assert list(pg.FEED) == ["roma", "cotral", "cotral-ferro"]
    assert [a.prefisso for a in pg.FEED.values()] == ["", "co-", "fer-"]


def test_due_feed_senza_collisioni(tmp_path):
    feed = tmp_path / "feed"
    scrivi_feed(feed)
    out = tmp_path / "out"
    sorgenti = [(ROMA, pg.Sorgente(feed)), (Finto(), pg.Sorgente(feed))]
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(None, out, sorgenti=sorgenti)
    linee = carica("linee.json")["l"]
    assert [l["id"] for l in linee] == ["M1", "zz-M1", "10", "20F", "n7", "zz-10", "zz-20F", "zz-n7"]
    assert {l["fo"] for l in linee if l["id"].startswith("zz-")} == {"finto"}
    assert next(l for l in linee if l["id"] == "zz-n7")["s"] == ["notturna"]
    f = carica("linee/zz-10.json")
    assert f["p"][0]["f"][0] == "zz-S1" and len(f["b"]) == 2
    fermate = carica("fermate.json")["f"]
    assert len(fermate) == 12 and {r[0] for r in fermate} >= {"S1", "zz-S1"}
    assert list(man["feed"]) == ["roma", "finto"]
    assert verifica["quota"] == 1.0 and all(ok == tot for tot, ok in verifica["per_data"].values())
    solo, _, _ = esegui(feed, tmp_path / "solo")
    assert verifica["totale"] == 2 * solo[3]["totale"]  # ogni corsa verificata, in tutti e due i feed


# ---------------------------------------------------------------- dal: linee senza corse nella finestra


def righe_corsa(tid, partenza):
    t = [partenza, partenza + 200, partenza + 600]
    return [f"{tid},{hms(s)},{hms(s)},{st},{i + 1},{m},{1 if i != 1 else 0}"
            for i, (s, st, m) in enumerate(zip(t, ["S1", "S2", "S3"], [0, 500, 1500]))]


def test_dal(tmp_path):
    """30 parte il 24/11 (oltre la finestra): dal. 31 parte il 16/11 (ultimo giorno della finestra): niente dal.
    32 parte il 17/11, il giorno dopo la finestra: dal."""
    feed = tmp_path / "feed"
    scrivi_feed(
        feed,
        extra_routes=["30,OP1,30,,3,", "31,OP1,31,,3,", "32,OP1,32,,3,"],
        extra_trips=["30,F1,x1,CAP,0,sh1", "31,F2,x2,CAP,0,sh1", "32,F3,x3,CAP,0,sh1"],
        extra_righe=righe_corsa("x1", 8 * 3600) + righe_corsa("x2", 9 * 3600) + righe_corsa("x3", 9 * 3600),
        extra_cal=["F1,20261124,1", "F2,20261116,1", "F3,20261117,1"],
    )
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / "out")
    d = {l["id"]: l for l in carica("linee.json")["l"]}
    assert d["30"]["dal"] == "2026-11-24" and d["30"]["k"] == {}
    assert "dal" not in d["31"] and d["31"]["k"] == {"2026-11-16": 1}
    assert d["32"]["dal"] == "2026-11-17"
    assert "dal" not in d["10"] and "dal" not in d["20F"]  # 20F: nessuna data, nessun dal
    assert ris["con_dal"] == ["30", "32"]
    assert carica("linee/30.json")["bd"] == {}
    assert carica("linee/31.json")["bd"] == {"2026-11-16": 0}


# ---------------------------------------------------------------- notti scritte due volte, corse identiche


def scrivi_notti(feed, vicina=False):
    """Linea notturna n9 (servizio A tutti i giorni): y1 parte alle 24:10:00, e1 alle 00:10:40 dello stesso
    giorno e' la copia di y1 del giorno prima (40 s di scarto); e2 alle 05:30 e e3 alle 03:00 sono vere corse
    dell'alba. Linea 55: due corse identiche a mezzogiorno. Con vicina=True e1 parte 150 s dopo y1 (oltre la
    tolleranza, sotto la soglia delle notturne): la notte resta doppia e lo script deve fermarsi."""
    e1 = 750 if vicina else 640
    scrivi_feed(
        feed,
        extra_routes=["n9,OP1,n9,,3,", "55,OP1,55,,3,"],
        extra_trips=[
            "n9,A,y1,CAP,0,sh1", "n9,A,e1,CAP,0,sh1", "n9,A,e2,CAP,0,sh1", "n9,A,e3,CAP,0,sh1",
            "55,A,i1,CAP,0,sh1", "55,A,i2,CAP,0,sh1",
        ],
        extra_righe=(
            righe_corsa("y1", 86400 + 600) + righe_corsa("e1", e1) + righe_corsa("e2", 5 * 3600 + 1800)
            + righe_corsa("e3", 3 * 3600) + righe_corsa("i1", 12 * 3600) + righe_corsa("i2", 12 * 3600)
        ),
    )


@pytest.fixture
def notti(tmp_path):
    feed = tmp_path / "feed"
    scrivi_notti(feed)
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / "out")
    return feeds[0], ris, carica, verifica


def vista(f, f_prec, iso_prec, iso):
    """Le partenze che la lente mostra il giorno di calendario iso: blocco di iso sotto le 24:00 piu' la coda del blocco
    di iso_prec (FORMATO.md, prossime partenze), in minuti del giorno."""
    oggi = [r[1] for r in blocco(f, iso) if r[1] < 1440]
    coda = [r[1] - 1440 for r in blocco(f_prec, iso_prec) if r[1] >= 1440]
    return sorted(oggi + coda)


def passaggi_fermata(f, iso_prec, iso, fermata):
    """Minuti a una fermata il giorno di calendario iso, come li vede la lente."""
    out = []
    for D, coda in ((iso, False), (iso_prec, True)):
        for r in blocco(f, D):
            p = f["p"][r[0]]
            for fe, m in zip(p["f"], orari(p, r)):
                if fe == fermata and (m >= 1440) == coda:
                    out.append(m - 1440 if coda else m)
    return sorted(out)


def test_notti_doppie_si_tiene_la_copia_di_oggi(notti):
    """Una regola sola: della notte scritta due volte resta la copia del giorno di servizio D (e1 alle 00:10:40);
    dalla coda di D-1 (y1 alle 24:10) si tolgono i passaggi che D ha gia'. L'ultima data tiene la coda: il giorno
    dopo non e' nella finestra."""
    dati, ris, carica, verifica = notti
    f = carica("linee/n9.json")
    for iso in ISO[:-1]:
        assert [r[1] for r in blocco(f, iso)] == [11, 3 * 60, 5 * 60 + 30]
        assert dati["pulizia"][D.fromisoformat(iso)]["gemelle"] == 1
    assert [r[1] for r in blocco(f, ISO[-1])] == [11, 3 * 60, 5 * 60 + 30, 24 * 60 + 10]
    assert dati["pulizia"][D.fromisoformat(ISO[-1])]["senza_succ"]
    assert len(f["b"]) == 2 and len({f["bd"][i] for i in ISO[:-1]}) == 1
    for prec, iso in zip(ISO, ISO[1:]):
        assert vista(f, f, prec, iso) == [11, 3 * 60, 5 * 60 + 30]  # ogni notte una volta sola
    assert verifica["quota"] == 1.0


def test_corsa_dell_alba_senza_copia_tenuta(notti):
    dati, ris, carica, verifica = notti
    assert 3 * 60 in [r[1] for r in blocco(carica("linee/n9.json"), "2026-11-10")]  # e3 alle 3:00 non e' una copia


def test_corse_identiche_tolte(notti):
    dati, ris, carica, verifica = notti
    f = carica("linee/55.json")
    assert len(f["b"]) == 1 and [r[1] for r in f["b"][0]] == [12 * 60]
    for d in FINESTRA:
        assert dati["pulizia"][d]["identiche"] == 1
    l55 = next(l for l in carica("linee.json")["l"] if l["id"] == "55")
    assert l55["k"] == {i: 1 for i in ISO}  # k conta le corse rimaste


def test_coda_con_una_fermata_in_piu_resta_quella_fermata(tmp_path):
    """La coda di ieri (24:10, S1-S2-S3) e la copia di oggi (00:10:40, S1-S2): S1 e S2 si uniscono, S3 c'e' solo nella
    coda e resta, come frammento di una fermata. Il giorno di calendario ha ogni fermata una volta sola."""
    feed = tmp_path / "feed"
    scrivi_feed(
        feed,
        extra_routes=["n4,OP1,n4,,3,"],
        extra_trips=["n4,A,ly,CAP,0,sh1", "n4,A,lm,CAP,0,sh1"],
        extra_righe=righe_corsa("ly", 86400 + 600) + [r for r in righe_corsa("lm", 640) if ",S3," not in r],
    )
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / "out")
    f = carica("linee/n4.json")
    for prec, iso in zip(ISO, ISO[1:]):
        assert passaggi_fermata(f, prec, iso, "S1") == [11] and passaggi_fermata(f, prec, iso, "S3") == [20]
        assert passaggi_fermata(f, prec, iso, "S2") == [14]
        assert feeds[0]["pulizia"][D.fromisoformat(prec)]["corti"] == 1
    s3 = [p for p in f["p"] if p["f"] == ["S3"]]
    # il frammento e' l'ultima fermata della corsa: un arrivo (arriva da prima, non prosegue), come la A10 alla 71246
    assert len(s3) == 1 and s3[0]["tp"] == [0] and s3[0]["ap"] == [1, 0]


def test_cambio_d_orario_con_deviazione_a_meta(tmp_path):
    """Il cambio d'orario nella finestra (servizio V fino al 12, N dal 13): la notte fra il 12 e il 13 la coda del 12
    (orario vecchio, S1-S5-S3, devia per S5) e la copia del 13 (orario nuovo, S1-S2-S3) dicono cose diverse. Il
    giorno di calendario 13 ha i passaggi di tutte e due, una volta sola dove coincidono: S1 e S3 una volta, S2 e S5."""
    feed = tmp_path / "feed"

    def corsa(tid, partenza, fermate):
        return [f"{tid},{hms(partenza + 300 * i)},{hms(partenza + 300 * i)},{st},{i + 1},,0" for i, st in enumerate(fermate)]

    cal = [f"V,{(D(2026, 11, 9) + datetime.timedelta(days=k)):%Y%m%d},1" for k in range(4)]
    cal += [f"N,{(D(2026, 11, 13) + datetime.timedelta(days=k)):%Y%m%d},1" for k in range(10)]
    scrivi_feed(
        feed, extra_cal=cal, extra_routes=["n8,OP1,n8,,3,"],
        extra_trips=["n8,V,vc,CAP,0,sh1", "n8,V,vm,CAP,0,sh1", "n8,N,nc,CAP,0,sh1", "n8,N,nm,CAP,0,sh1"],
        extra_righe=corsa("vc", 86400 + 1800, ["S1", "S5", "S3"]) + corsa("vm", 1800, ["S1", "S5", "S3"])
        + corsa("nc", 86400 + 1800, ["S1", "S2", "S3"]) + corsa("nm", 1800, ["S1", "S2", "S3"]),
    )
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / "out")
    f = carica("linee/n8.json")
    assert passaggi_fermata(f, "2026-11-12", "2026-11-13", "S1") == [30]
    assert passaggi_fermata(f, "2026-11-12", "2026-11-13", "S2") == [35]
    assert passaggi_fermata(f, "2026-11-12", "2026-11-13", "S5") == [35]  # solo la coda del 12 la serve: resta
    assert passaggi_fermata(f, "2026-11-12", "2026-11-13", "S3") == [40]
    for prec, iso in (("2026-11-11", "2026-11-12"), ("2026-11-13", "2026-11-14")):  # notti senza cambio: un orario solo
        fermate = {fe for r in blocco(f, iso) for fe in f["p"][r[0]]["f"]}
        assert passaggi_fermata(f, prec, iso, "S1") == [30] and len(fermate) == 3


def test_notte_divergente_rende_incerta_la_notte(tmp_path):
    """Come la nMB il 16/11: la notte fra il 12 e il 13 l'orario vecchio (coda del 12) e quello nuovo (copia del 13)
    divergono in 10 passaggi. Non si sceglie e non si somma: la notte del 13 e' incerta da mezzanotte fino al minuto
    dopo l'ultimo passaggio in discussione, e in quella finestra non c'e' ne' la coda del 12 ne' la copia del 13.
    Il resto del 13 resta (niente cascata): qui la corsa delle 12:00."""
    feed = tmp_path / "feed"

    def corsa(tid, partenza, fermate):
        return [f"{tid},{hms(partenza + 300 * i)},{hms(partenza + 300 * i)},{st},{i + 1},,0" for i, st in enumerate(fermate)]

    cal = [f"V,{(D(2026, 11, 9) + datetime.timedelta(days=k)):%Y%m%d},1" for k in range(4)]
    cal += [f"N,{(D(2026, 11, 13) + datetime.timedelta(days=k)):%Y%m%d},1" for k in range(10)]
    trips, righe = ["n8,N,nd1,CAP,0,sh1"], corsa("nd1", 12 * 3600, ["S1", "S2", "S3"])
    for i in range(10):
        h = 1800 + 1200 * i
        trips += [f"n8,V,vc{i},CAP,0,sh1", f"n8,V,vm{i},CAP,0,sh1", f"n8,N,nc{i},CAP,0,sh1", f"n8,N,nm{i},CAP,0,sh1"]
        righe += corsa(f"vc{i}", 86400 + h, ["S1", "S5", "S3"]) + corsa(f"vm{i}", h, ["S1", "S5", "S3"])
        righe += corsa(f"nc{i}", 86400 + h, ["S1", "S2", "S3"]) + corsa(f"nm{i}", h, ["S1", "S2", "S3"])
    scrivi_feed(feed, extra_cal=cal, extra_routes=["n8,OP1,n8,,3,"], extra_trips=trips, extra_righe=righe)
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / "out")
    l = next(x for x in carica("linee.json")["l"] if x["id"] == "n8")
    f = carica("linee/n8.json")
    fine = 1800 // 60 + 20 * 9 + 10 + 1  # ultima corsa 03:30, ultima fermata 03:40: fine alle 03:41
    assert "nd" not in l and l["ni"] == {"2026-11-13": [fine, "divergente"]} and f["ni"] == l["ni"]
    assert ["n8", "2026-11-13", fine, "divergente"] in man["feed"]["roma"]["notti"]
    assert [r[1] for r in blocco(f, "2026-11-13")] == [12 * 60]           # resta il giorno, via la copia della notte
    assert not [r for r in blocco(f, "2026-11-12") if r[1] >= 1440]       # via la coda del 12
    assert [m for m in passaggi_fermata(f, "2026-11-13", "2026-11-14", "S1") if m < 420] == [30 + 20 * i for i in range(10)]
    q = verifica["calendario"][("roma", "2026-11-13")]
    assert q["persi"] == 0 and q["in piu"] == 0 and q["fuori: notte incerta"] == 2 * 10 * 3


def test_notte_dopo_un_giorno_senza_dati(tmp_path):
    """Il 12 il feed non ha corse ("assente"), il 13 si'. La notte del 13 sarebbe la coda del 12, che non si conosce:
    non si da' per vuota, e' incerta ("dopo-assente") fino alla fine della coda piu' lunga che la linea ha nei giorni
    con dati (la 10: t3 alle 24:20:30, ultima fermata alle 24:30:30, quindi fino alle 00:32). Le linee senza corse
    dopo mezzanotte (la 55 di mezzogiorno) non hanno notti incerte. Il confronto passa."""
    feed = tmp_path / "feed"
    scrivi_notti(feed)
    righe = (feed / "calendar_dates.txt").read_text().splitlines()
    righe.append("A,20261112,2")  # niente servizio il 12
    (feed / "calendar_dates.txt").write_text("\n".join(righe) + "\n")
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / "out")
    assert man["feed"]["roma"]["date"]["2026-11-12"] == "assente"
    per = {l["id"]: l for l in carica("linee.json")["l"]}
    assert per["10"]["nd"] == {"2026-11-12": "assente"} and per["10"]["ni"] == {"2026-11-13": [32, "dopo-assente"]}
    assert per["n9"]["ni"] == {"2026-11-13": [21, "dopo-assente"]}  # coda della n9: 24:10-24:20
    assert "ni" not in per["55"]
    f = carica("linee/n9.json")
    assert [r[1] for r in blocco(f, "2026-11-13") if r[1] < 21] == []  # via la copia del mattino nella finestra
    for iso in ISO[1:]:
        q = verifica["calendario"].get(("roma", iso))
        assert q is None or (q["persi"] == 0 and q["in piu"] == 0)
    assert verifica["calendario"][("roma", "2026-11-13")]["fuori: notte incerta"] > 0


def test_notte_dopo_un_giorno_incerto(tmp_path):
    """Come la nMA il 17/11 alla 74678 e la notte del 21/11 coi tram: il giorno 11 e' incerto (due
    orari), e la sua coda dopo mezzanotte e' la notte del 12. La notte del 12 non si da' per vuota: e' incerta fino
    alla fine di quella coda, e in quella finestra non c'e' nemmeno la copia del 12. Il confronto lo prova: nessun
    passaggio della coda manca senza una notte incerta che lo copra."""
    feed = tmp_path / "feed"
    due_orari(feed)
    righe = righe_corsa("qn", 86400 + 1200) + righe_corsa("qm", 1200 + 3600)
    testo = (feed / "trips.txt").read_text() + "9T,Q-1,qn,CAP,0,sh1\n9T,Q-1,qm,CAP,0,sh1\n"
    (feed / "trips.txt").write_text(testo)
    (feed / "stop_times.txt").write_text((feed / "stop_times.txt").read_text() + "\n".join(righe) + "\n")
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / "out")
    l = next(x for x in carica("linee.json")["l"] if x["id"] == "9T")
    assert l["nd"] == {"2026-11-11": "incerto", "2026-11-12": "incerto"}
    assert l["ni"] == {"2026-11-12": [31, "dopo-incerto"], "2026-11-13": [31, "dopo-incerto"]}  # code: 00:20 - 00:30
    f = carica("linee/9T.json")
    notte = [m for m in passaggi_fermata(f, "2026-11-12", "2026-11-13", "S1") if m < 300]
    assert notte == [80]  # la copia delle 01:20 resta (fuori finestra); la coda del 12 (00:20) non si da'
    prima = [m for m in passaggi_fermata(f, "2026-11-09", "2026-11-10", "S1") if m < 300]
    assert prima == [20, 80]  # una notte normale, per confronto
    for iso in ISO[1:]:
        q = verifica["calendario"][("roma", iso)]
        assert q["persi"] == 0 and q["in piu"] == 0


def test_notte_divergente_poca_su_una_linea_diurna_resta_unione(tmp_path):
    """Come A10 il 16/11: 10 passaggi divergenti all'alba su una linea che nel giorno ne ha molti di piu' (sotto il 5%):
    la linea-data non diventa incerta, resta l'unione dei due orari."""
    feed = tmp_path / "feed"

    def corsa(tid, partenza, fermate):
        return [f"{tid},{hms(partenza + 300 * i)},{hms(partenza + 300 * i)},{st},{i + 1},,0" for i, st in enumerate(fermate)]

    cal = [f"V,{(D(2026, 11, 9) + datetime.timedelta(days=k)):%Y%m%d},1" for k in range(4)]
    cal += [f"N,{(D(2026, 11, 13) + datetime.timedelta(days=k)):%Y%m%d},1" for k in range(10)]
    cal += [f"G,{(D(2026, 11, 9) + datetime.timedelta(days=k)):%Y%m%d},1" for k in range(14)]
    trips, righe = [], []
    for i in range(10):
        h = 1800 + 1200 * i
        trips += [f"a9,V,vc{i},CAP,0,sh1", f"a9,V,vm{i},CAP,0,sh1", f"a9,N,nc{i},CAP,0,sh1", f"a9,N,nm{i},CAP,0,sh1"]
        righe += corsa(f"vc{i}", 86400 + h, ["S1", "S5", "S3"]) + corsa(f"vm{i}", h, ["S1", "S5", "S3"])
        righe += corsa(f"nc{i}", 86400 + h, ["S1", "S2", "S3"]) + corsa(f"nm{i}", h, ["S1", "S2", "S3"])
    for i in range(80):  # la giornata: 80 corse da 3 fermate, 240 passaggi
        trips.append(f"a9,G,g{i},CAP,0,sh1")
        righe += corsa(f"g{i}", 7 * 3600 + 600 * i, ["S1", "S2", "S3"])
    scrivi_feed(feed, extra_cal=cal, extra_routes=["a9,OP1,a9,,3,"], extra_trips=trips, extra_righe=righe)
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / "out")
    l = next(x for x in carica("linee.json")["l"] if x["id"] == "a9")
    assert "nd" not in l and "2026-11-13" in l["k"]
    f = carica("linee/a9.json")
    assert passaggi_fermata(f, "2026-11-12", "2026-11-13", "S5") == [35 + 20 * i for i in range(10)]  # l'unione
    assert verifica["calendario"][("roma", "2026-11-13")]["persi"] == 0


def test_unione_prima_allo_stesso_minuto(tmp_path):
    """Come la nMA la notte del 10-11/11: nella coda di ieri due autobus, alle 01:49 (senza copia oggi) e alle 01:51
    (con la copia di oggi alle 01:51). L'unione va prima allo stesso minuto: restano 01:49 e 01:51, una volta
    ciascuno (prima la corsa delle 01:49 prendeva la copia dell'altra e le 01:51 uscivano due volte)."""
    feed = tmp_path / "feed"
    scrivi_feed(feed, extra_routes=["n2,OP1,n2,,3,"], extra_trips=["n2,A,x1,CAP,0,sh1", "n2,A,x2,CAP,0,sh1", "n2,A,y1,CAP,0,sh1"],
                extra_righe=righe_corsa("x1", 86400 + 3600 + 51 * 60) + righe_corsa("x2", 86400 + 3600 + 49 * 60)
                + righe_corsa("y1", 3600 + 51 * 60))
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / "out")
    f = carica("linee/n2.json")
    assert passaggi_fermata(f, "2026-11-10", "2026-11-11", "S1") == [109, 111]
    assert verifica["calendario"][("roma", "2026-11-11")]["persi"] == 0


def test_frammento_tagliato_a_mezzanotte_resta_partenza(tmp_path):
    """Come la nMA alla 74699 il 15/11 alle 23:59: la corsa di ieri parte alle 23:50 (S1), passa da S2 alle 23:55 e da
    S3 alle 00:05; oggi la copia passa da S3 alle 00:05. Della corsa di ieri resta il frammento S1-S2, e la corsa
    prosegue: "ap" [0, 1], quindi S2 alle 23:55 e' una partenza e conta nei passaggi della fermata (fascia 20-24)."""
    feed = tmp_path / "feed"
    righe = ["xx,23:50:00,23:50:00,S1,1,,0", "xx,23:55:00,23:55:00,S2,2,,0", "xx,24:05:00,24:05:00,S3,3,,0",
             "yy,00:05:00,00:05:00,S3,1,,0", "yy,00:15:00,00:15:00,S4,2,,0"]
    scrivi_feed(feed, extra_routes=["d6,OP1,d6,,3,"], extra_trips=["d6,A,xx,CAP,0,sh1", "d6,A,yy,CAP,0,sh1"], extra_righe=righe)
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / "out")
    f = carica("linee/d6.json")
    framm = [p for p in f["p"] if p["f"] == ["S1", "S2"]]
    assert len(framm) == 1 and framm[0]["ap"] == [0, 1]
    assert all("ap" not in p for p in f["p"] if p["f"] in (["S1", "S2", "S3"], ["S3", "S4"]))
    # nei file di linea: S2 alle 23:55 del 10 (giorno delle frequenze) conta nella fascia 20-24 della linea d6
    corse, fermate_f = pg.passaggi_blocco(blocco(f, "2026-11-10"), f["p"])
    assert fermate_f["S2"][3] == 1
    for iso in ISO[1:]:
        q = verifica["calendario"][("roma", iso)]
        assert q["persi"] == 0 and q["in piu"] == 0


def test_bordo_delle_4_e_delle_28_nei_due_versi(tmp_path):
    """La stessa corsa scritta come coda (28:00:30 / 27:59:30) e come mattino (03:59:30 / 04:00:30): la lente la vede
    una volta sola, in tutti e due i casi (prima la regola dipendeva dal lato delle 4:00)."""
    for coda, mattino in ((28 * 3600 + 30, 3 * 3600 + 59 * 60 + 30), (27 * 3600 + 59 * 60 + 30, 4 * 3600 + 30)):
        cartella = tmp_path / f"c{coda}"
        scrivi_feed(cartella / "feed", extra_routes=["d5,OP1,d5,,3,"], extra_trips=["d5,A,zc,CAP,0,sh1", "d5,A,zm,CAP,0,sh1"],
                    extra_righe=righe_corsa("zc", coda) + righe_corsa("zm", mattino))
        (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(cartella / "feed", cartella / "out")
        f = carica("linee/d5.json")
        assert vista(f, f, "2026-11-11", "2026-11-12") == [pg.minuti(mattino)]


def test_code_identiche_e_una_copia(tmp_path):
    """Due code identiche (29:10) e una copia al mattino (05:10): lo stesso autobus una volta sola."""
    feed = tmp_path / "feed"
    scrivi_feed(feed, extra_routes=["d5,OP1,d5,,3,"],
                extra_trips=["d5,A,zc1,CAP,0,sh1", "d5,A,zc2,CAP,0,sh1", "d5,A,zm1,CAP,0,sh1"],
                extra_righe=righe_corsa("zc1", 29 * 3600 + 600) + righe_corsa("zc2", 29 * 3600 + 600) + righe_corsa("zm1", 5 * 3600 + 600))
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / "out")
    f = carica("linee/d5.json")
    assert vista(f, f, "2026-11-11", "2026-11-12") == [5 * 60 + 10]
    assert feeds[0]["pulizia"][D(2026, 11, 11)]["identiche"] == 1


def test_notte_a_tre_minuti_resta_doppia(tmp_path):
    """La copia di oggi a 150 s dalla coda di ieri (oltre i 2 minuti): per il feed sono due autobus, restano tutti e
    due, e il confronto per giorno di calendario passa (il feed li da' tutti e due)."""
    feed = tmp_path / "feed"
    scrivi_notti(feed, vicina=True)
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / "out")
    f = carica("linee/n9.json")
    assert vista(f, f, "2026-11-10", "2026-11-11") == [10, 13, 3 * 60, 5 * 60 + 30]
    assert verifica["calendario"]["roma"]["persi"] == 0 and verifica["calendario"]["roma"]["in piu"] == 0


def test_confronto_per_giorno_di_calendario_blocca(tmp_path, monkeypatch):
    """Il confronto e' indipendente dalla pulizia delle notti: se la pulizia toglie una corsa di troppo, lo script si
    ferma (Roma) e i file di prima restano."""
    feed = tmp_path / "feed"
    scrivi_notti(feed)
    vera = pg.pulisci_notti

    def sbagliata(corse_tip, *a, **k):
        stat = vera(corse_tip, *a, **k)
        chiave = ("n9", D(2026, 11, 12))
        corse_tip[chiave] = [e for e in corse_tip[chiave] if e[1] != 5 * 60 + 30]  # via la corsa delle 5:30 del 12
        return stat

    monkeypatch.setattr(pg, "pulisci_notti", sbagliata)
    with pytest.raises(SystemExit, match="confronto per giorno di calendario: 3 passaggi persi"):
        esegui(feed, tmp_path / "out")
    assert not (tmp_path / "out" / "manifest.json").exists()


def _feed_di_mezzanotte(cartella, *corse):
    """La linea 77 con una corsa al giorno per ogni elenco di orari, sulle fermate S1, S2, S3: la prima e l'ultima
    sono timepoint, quelle di mezzo no (la lente le interpola)."""
    trips, righe = [], []
    for n, orari in enumerate(corse):
        trips.append(f"77,A,k{n},CAP,0,sh1")
        for i, (t, s) in enumerate(zip(orari, ("S1", "S2", "S3"))):
            righe.append(f"k{n},{t},{t},{s},{i + 1},{i * 500},{int(i in (0, len(orari) - 1))}")
    scrivi_feed(cartella, extra_routes=["77,OP1,77,,3,"], extra_trips=trips, extra_righe=righe)


CAVALLO = ("23:57:30", "23:59:29", "24:01:28")   # a S2 il feed dice 23:59, i file 00:00 del giorno dopo


@pytest.mark.parametrize("corse", [
    [CAVALLO],
    [("23:57:29", "23:59:30", "24:01:29")],                              # il contrario: 00:00 nel feed, 23:59 nei file
    [CAVALLO, ("24:00:00", "24:01:00", "24:02:00")],                     # con un altro passaggio a S2 alle 00:01
    [("23:57:29", "23:59:30", "24:01:29"), ("23:57:00", "23:58:00", "23:59:00")],   # e con uno alle 23:58
])
def test_un_minuto_di_scarto_a_cavallo_della_mezzanotte(tmp_path, monkeypatch, corse):
    """Le 23:59 di un giorno e le 00:00 del dopo sono a un minuto: non e' un passaggio perso ne' uno in piu', in
    nessuna data, nemmeno la prima e l'ultima della finestra."""
    monkeypatch.setattr(pg, "TOLLERANZA_FREQUENZE", 1)   # con quattro corse un minuto sposta la fascia di molto
    _feed_di_mezzanotte(tmp_path / "feed", *corse)
    (_, _, _, verifica, _, _), _, _ = esegui(tmp_path / "feed", tmp_path / "out")
    for iso in ISO[1:]:
        q = verifica["calendario"][("roma", iso)]
        assert (q["persi"], q["in piu"]) == (0, 0) and q["esatti"] + q["scarto 1 min"] == q["passaggi"], (iso, q)


@pytest.mark.parametrize("minuto,giorno", [
    (1439, 3), (1440, 3),   # in mezzo alla finestra
    (1439, 7), (1440, 7),   # ultima data
    (1440, 0),              # ieri: la sua coda e' la mezzanotte di oggi
])
@pytest.mark.parametrize("volte", [0, 2, 3])   # la corsa manca dai file, o c'e' due o tre volte
def test_la_tolleranza_non_nasconde_una_corsa_di_mezzanotte(tmp_path, monkeypatch, minuto, giorno, volte):
    """Due corse alla stessa fermata, alle 23:59 e alle 00:00: se una manca o e' ripetuta nei file, l'altra non la
    copre, nemmeno ai bordi della finestra."""
    monkeypatch.setattr(pg, "TOLLERANZA_FREQUENZE", 1)
    _feed_di_mezzanotte(tmp_path / "feed", ("23:59:00", "23:59:00"), ("24:00:00", "24:00:00"))
    quando = D.fromisoformat(ISO[giorno])
    vera, tolte = pg.pulisci_notti, []

    def sbagliata(corse_tip, *a, **k):
        stat = vera(corse_tip, *a, **k)
        nuove = []
        for e in corse_tip[("77", quando)]:
            tolte.extend([e] if e[1] == minuto else [])
            nuove += [e] * (volte if e[1] == minuto else 1)
        corse_tip[("77", quando)] = nuove
        return stat

    monkeypatch.setattr(pg, "pulisci_notti", sbagliata)
    with pytest.raises(SystemExit, match="confronto per giorno di calendario"):
        esegui(tmp_path / "feed", tmp_path / "out")
    assert len(tolte) == 1


def test_confronto_conta_i_doppi_del_feed(tmp_path):
    """Due corse diverse alla stessa fermata e allo stesso minuto (k1 e k2 a S1 alle 12:00): il doppio e' gia' nel feed,
    sta da tutte e due le parti del confronto e si conta a parte; non e' ne' perso ne' in piu'. La lente lo mostra due
    volte (la regola sui doppi del feed e' ancora da decidere)."""
    feed = tmp_path / "feed"
    scrivi_feed(feed, extra_routes=["77,OP1,77,,3,"], extra_trips=["77,A,k1,CAP,0,sh1", "77,A,k2,CAP,0,sh1"],
                extra_righe=["k1,12:00:00,12:00:00,S1,1,,0", "k1,12:05:00,12:05:00,S2,2,,0",
                             "k2,12:00:20,12:00:20,S1,1,,0", "k2,12:10:00,12:10:00,S3,2,,0"])
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / "out")
    for iso in ISO[1:]:
        q = verifica["calendario"][("roma", iso)]
        assert q["doppi del feed"] >= 1 and q["persi"] == 0 and q["in piu"] == 0
    f = carica("linee/77.json")
    assert passaggi_fermata(f, "2026-11-10", "2026-11-11", "S1") == [720, 720]


def test_corsa_con_orario_vuoto(tmp_path):
    """Un orario vuoto a una fermata senza timepoint (ammesso da GTFS): la corsa si scarta e si conta; sotto la soglia
    lo script va avanti e il confronto mette quei passaggi fra le "corse rotte", non fra i persi. Oltre la soglia
    (piu' di 10 corse e dello 0,5%) il feed di Roma ferma lo script, con il motivo."""
    righe = lambda tid, h: [f"{tid},{hms(h)},{hms(h)},S1,1,0,1", f"{tid},,,S2,2,500,0", f"{tid},{hms(h + 600)},{hms(h + 600)},S3,3,1500,1"]
    feed = tmp_path / "feed"
    scrivi_feed(feed, extra_routes=["v1,OP1,v1,,3,"], extra_trips=["v1,A,vv,CAP,0,sh1"], extra_righe=righe("vv", 9 * 3600))
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / "out")
    assert feeds[0]["scartate"]["orari mancanti"] == 1
    assert verifica["calendario"][("roma", "2026-11-11")]["passaggi di corse rotte"] == 3 + 3  # vv e t8
    molte = tmp_path / "molte"
    scrivi_feed(molte, extra_routes=["v1,OP1,v1,,3,"], extra_trips=[f"v1,A,v{i},CAP,0,sh1" for i in range(11)],
                extra_righe=[r for i in range(11) for r in righe(f"v{i}", 9 * 3600 + 60 * i)])
    with pytest.raises(SystemExit, match="corse scartate per orari o righe rotte"):
        esegui(molte, tmp_path / "out2")


def test_riga_malformata_dice_file_e_riga(tmp_path):
    feed = tmp_path / "feed"
    scrivi_feed(feed, extra_routes=["v1,OP1,v1,,3,"], extra_trips=["v1,A,vv,CAP,0,sh1"],
                extra_righe=["vv,09:00:00,09:00:00,S1,uno,0,1", "vv,09:10:00,09:10:00,S3,2,1500,1"])
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / "out")
    motivo = next(m for _, t, m in feeds[0]["scartate_elenco"] if t == "vv")
    assert motivo.startswith("righe malformate: stop_times.txt riga ") and "stop_sequence 'uno'" in motivo


def test_due_giri_identici_byte_per_byte(tmp_path):
    feed = tmp_path / "feed"
    scrivi_notti(feed)
    esegui(feed, tmp_path / "a")
    esegui(feed, tmp_path / "b")
    a = sorted(p.relative_to(tmp_path / "a") for p in (tmp_path / "a").rglob("*.json"))
    assert a == sorted(p.relative_to(tmp_path / "b") for p in (tmp_path / "b").rglob("*.json"))
    assert all((tmp_path / "a" / p).read_bytes() == (tmp_path / "b" / p).read_bytes() for p in a)


def test_lancio_da_riga_di_comando_con_python_isolato(tmp_path, quadrato):
    """python3 -I prepara_gtfs.py: uscita 0 con tutti i feed buoni. Il codice 3 (feed saltato) e' provato in
    test_feed_saltato_codice_di_uscita, senza processo a parte."""
    import subprocess
    grezzi = tmp_path / "grezzi"
    scrivi_feed(grezzi / "roma")
    script = Path(__file__).resolve().parent / "prepara_gtfs.py"
    r = subprocess.run([sys.executable, "-I", str(script), str(grezzi), "--data", "2026-11-10", "--out", str(tmp_path / "out")],
                       capture_output=True, text=True, cwd=tmp_path)
    assert r.returncode == 0, r.stderr[-2000:]
    assert json.loads((tmp_path / "out" / "manifest.json").read_text(encoding="utf-8"))["saltati"] == {}


# ---------------------------------------------------------------- la coda dopo le 28:00: stessa regola per tutte le linee


def scrivi_code(feed):
    """d1 diurna e n6 notturna: la stessa corsa del primo mattino (05:10) e la sua copia in coda (29:10)."""
    scrivi_feed(
        feed,
        extra_routes=["d1,OP1,d1,,3,", "n6,OP1,n6,,3,"],
        extra_trips=["d1,A,dm,CAP,0,sh1", "d1,A,dc,CAP,0,sh1", "n6,A,nm,CAP,0,sh1", "n6,A,nc,CAP,0,sh1"],
        extra_righe=(
            righe_corsa("dm", 5 * 3600 + 600) + righe_corsa("dc", 29 * 3600 + 600)
            + righe_corsa("nm", 5 * 3600 + 600) + righe_corsa("nc", 29 * 3600 + 600)
        ),
    )


def test_coda_tolta_se_il_giorno_dopo_ha_la_copia(tmp_path):
    feed = tmp_path / "feed"
    scrivi_code(feed)
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / "out")
    for linea in ("d1", "n6"):  # diurna o notturna, la stessa regola: resta il mattino di D
        f = carica(f"linee/{linea}.json")
        for iso in ISO[:-1]:
            assert [r[1] for r in blocco(f, iso)] == [5 * 60 + 10]
        assert [r[1] for r in blocco(f, ISO[-1])] == [5 * 60 + 10, 29 * 60 + 10]  # il 17 non e' nella finestra
    assert all(feeds[0]["pulizia"][d]["gemelle"] == 2 for d in FINESTRA[:-1])
    assert verifica["quota"] == 1.0


def test_coda_con_giorno_dopo_assente_tenuta(tmp_path):
    feed = tmp_path / "feed"
    scrivi_code(feed)
    rif = D(2026, 11, 16)  # finestra 15-22: il 23 non e' nel feed
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / "out", rif=rif)
    f = carica("linee/d1.json")
    assert [r[1] for r in blocco(f, "2026-11-22")] == [5 * 60 + 10, 29 * 60 + 10]
    assert [r[1] for r in blocco(f, "2026-11-21")] == [5 * 60 + 10]
    assert feeds[0]["pulizia"][D(2026, 11, 22)]["senza_succ"]


def test_coda_con_ultima_fermata_diversa(tmp_path):
    """am/ac: la coda ha S1-S2, il mattino S1-S2-S3 agli stessi orari: la coda e' tutta coperta, si toglie.
    bm/bc: la coda parte da S2 alle 29:10, il mattino passa da S2 alle 05:13: piu' di 2 minuti, sono due autobus."""
    feed = tmp_path / "feed"

    def corsa(tid, partenza, fermate):
        t = [partenza, partenza + 200, partenza + 600][: len(fermate)]
        return [f"{tid},{hms(s)},{hms(s)},{st},{i + 1},{m},{1 if i in (0, len(fermate) - 1) else 0}"
                for i, (s, st, m) in enumerate(zip(t, fermate, [0, 500, 1500]))]

    scrivi_feed(
        feed,
        extra_routes=["d3,OP1,d3,,3,", "d4,OP1,d4,,3,"],
        extra_trips=["d3,A,am,CAP,0,sh1", "d3,A,ac,CAP,0,sh1", "d4,A,bm,CAP,0,sh1", "d4,A,bc,CAP,0,sh1"],
        extra_righe=(
            corsa("am", 5 * 3600 + 600, ["S1", "S2", "S3"]) + corsa("ac", 29 * 3600 + 600, ["S1", "S2"])
            + corsa("bm", 5 * 3600 + 600, ["S1", "S2", "S3"]) + corsa("bc", 29 * 3600 + 600, ["S2", "S3"])
        ),
    )
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / "out")
    assert [r[1] for r in blocco(carica("linee/d3.json"), "2026-11-10")] == [5 * 60 + 10]
    assert [r[1] for r in blocco(carica("linee/d4.json"), "2026-11-10")] == [5 * 60 + 10, 29 * 60 + 10]
    assert feeds[0]["pulizia"][D(2026, 11, 10)]["gemelle"] == 1


# ---------------------------------------------------------------- linee-data incerte e orizzonte per gestore


def due_orari(feed, n_b=12, sorelle=True, dal="20261111", al="20261112"):
    """Linea 9T: la famiglia di servizi Q (tutti i giorni) e, solo l'11 e il 12, la famiglia R con n_b corse che
    partono 1 minuto dopo quelle di Q con un percorso piu' corto (sorelle diverse): due orari alternativi."""
    righe, trips = [], []
    for i in range(14):
        h = 6 * 3600 + 1800 * i
        trips.append(f"9T,Q-1,q{i},CAP,0,sh1")
        righe += [f"q{i},{hms(h)},{hms(h)},S1,1,,0", f"q{i},{hms(h + 600)},{hms(h + 600)},S3,2,,0"]
    for i in range(n_b):
        h = 6 * 3600 + 1800 * i + (60 if sorelle else 900)
        trips.append(f"9T,R-1,r{i},CAP,0,sh1")
        righe += [f"r{i},{hms(h)},{hms(h)},S1,1,,0", f"r{i},{hms(h + 300)},{hms(h + 300)},S2,2,,0"]
    cal = [f"Q-1,{(D(2026, 11, 8) + datetime.timedelta(days=k)):%Y%m%d},1" for k in range(15)]
    d0, d1 = datetime.date(int(dal[:4]), int(dal[4:6]), int(dal[6:])), datetime.date(int(al[:4]), int(al[4:6]), int(al[6:]))
    while d0 <= d1:
        cal.append(f"R-1,{d0:%Y%m%d},1")
        d0 += datetime.timedelta(days=1)
    scrivi_feed(feed, extra_routes=["9T,OP1,9T,,0,"], extra_trips=trips, extra_righe=righe, extra_cal=cal)


def test_linea_data_incerta(tmp_path):
    feed = tmp_path / "feed"
    due_orari(feed)
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / "out")
    l = next(x for x in carica("linee.json")["l"] if x["id"] == "9T")
    f = carica("linee/9T.json")
    assert l["nd"] == {"2026-11-11": "incerto", "2026-11-12": "incerto"} and f["nd"] == l["nd"]
    assert "2026-11-11" not in l["k"] and "2026-11-11" not in f["bd"] and l["k"]["2026-11-10"] == 14
    assert man["feed"]["roma"]["incerte"] == [["9T", "2026-11-11"], ["9T", "2026-11-12"]]
    assert "linea-data incerta: 9T 2026-11-11" in "\n".join(log)
    assert feeds[0]["parita"][D(2026, 11, 11)]["incerte"] == 14 + 12
    q = verifica["calendario"][("roma", "2026-11-11")]
    assert q["persi"] == 0 and q["in piu"] == 0 and q["passaggi di linee-data incerte"] == 2 * (14 + 12)


def test_sovrapposizione_piccola_resta(tmp_path):
    """Sotto la soglia (9 corse con la sorella: meno di 10) o senza sorelle (rinforzo 15 minuti dopo): niente incerte."""
    for n_b, sorelle in ((9, True), (12, False)):
        feed = tmp_path / f"f{n_b}{sorelle}"
        due_orari(feed, n_b=n_b, sorelle=sorelle)
        (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / f"o{n_b}{sorelle}")
        l = next(x for x in carica("linee.json")["l"] if x["id"] == "9T")
        assert "nd" not in l and l["k"]["2026-11-11"] == 14 + n_b


def test_incerta_nel_giorno_delle_frequenze(tmp_path):
    """Il giorno delle frequenze (martedi' 10) incerto per la linea: fq vuoto, e la lente lo sa da nd."""
    feed = tmp_path / "feed"
    due_orari(feed, dal="20261110", al="20261110")
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / "out")
    l = next(x for x in carica("linee.json")["l"] if x["id"] == "9T")
    assert man["frequenze"]["giorno"] == "2026-11-10" and l["nd"] == {"2026-11-10": "incerto"} and l["fq"] == {}


def test_troppe_incerte_bloccano(tmp_path, monkeypatch):
    monkeypatch.setattr(pg, "SOGLIA_INCERTE_MIN", 0)
    monkeypatch.setattr(pg, "SOGLIA_INCERTE", 0.01)
    feed = tmp_path / "feed"
    due_orari(feed)
    with pytest.raises(SystemExit, match="linee-data incerte"):
        esegui(feed, tmp_path / "out")


def test_orizzonte_per_gestore(tmp_path):
    """La linea 60 di Troiani ha corse solo fino al 13: dal 14 le sue date sono "assente" (senza dati), non "la linea
    non passa". La 61 di Atac finisce il 13 anche lei, ma Atac va avanti: per la 61 e' una fine vera."""
    feed = tmp_path / "feed"
    righe = righe_corsa("w1", 8 * 3600) + righe_corsa("w2", 9 * 3600)
    cal = [f"T,{(D(2026, 11, 9) + datetime.timedelta(days=k)):%Y%m%d},1" for k in range(5)]
    scrivi_feed(feed, extra_routes=["60,OP265,60,,3,", "61,OP1,61,,3,"], extra_trips=["60,T,w1,CAP,0,sh1", "61,T,w2,CAP,0,sh1"],
                extra_righe=righe, extra_cal=cal)
    agency = (feed / "agency.txt").read_text() + "OP265,TROIANI,http://z,Europe/Rome\n"
    (feed / "agency.txt").write_text(agency)
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(feed, tmp_path / "out")
    per = {l["id"]: l for l in carica("linee.json")["l"]}
    assert per["60"]["nd"] == {"2026-11-14": "assente", "2026-11-15": "assente", "2026-11-16": "assente"}
    assert "nd" not in per["61"] and sorted(per["61"]["k"]) == ISO[:5]  # 61: dal 14 non passa, ed e' vero
    assert man["feed"]["roma"]["gestori"]["Troiani"] == "2026-11-13"
    assert "Troiani 2026-11-13" in "\n".join(log)


def test_date_del_feed_assenti_anche_nelle_linee(tmp_path, quadrato):
    """Cotral finisce il 22: per ogni sua linea le date dopo sono "assente" anche in nd, oltre che nel manifest."""
    scrivi_feed(tmp_path / "roma")
    scrivi_cotral(tmp_path / "cotral")
    s = [(ROMA, pg.Sorgente(tmp_path / "roma")), (pg.Cotral(quadrato), pg.Sorgente(tmp_path / "cotral"))]
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(None, tmp_path / "out", rif=D(2026, 11, 20), sorgenti=s)
    for l in carica("linee.json")["l"]:
        if l["fo"] == "cotral":
            assert {d: v for d, v in l["nd"].items()} == {d: "assente" for d in ("2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26")}


# ---------------------------------------------------------------- piccoli difetti corretti


def test_id_che_differiscono_per_le_maiuscole_nello_stesso_feed(tmp_path):
    feed = tmp_path / "feed"
    scrivi_feed(feed, extra_routes=["C2,OP1,C2,,3,", "c2,OP1,c2,,3,"])
    with pytest.raises(SystemExit, match="maiuscole"):
        esegui(feed, tmp_path / "out")


def test_segnaposto_con_l_id_della_fermata(tmp_path):
    feed = tmp_path / "feed"
    scrivi_feed(feed)
    sorgenti = [(ROMA, pg.Sorgente(feed)), (Finto(), pg.Sorgente(feed))]
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(None, tmp_path / "out", sorgenti=sorgenti)
    nomi = {r[0]: r[1] for r in carica("fermate.json")["f"]}
    assert nomi["S5"] == "Fermata S5" and nomi["zz-S5"] == "Fermata zz-S5"


def test_data_del_feed_in_ora_di_roma(tmp_path, monkeypatch):
    """Su una macchina in UTC (GitHub) un file delle 00:30 di Roma e' ancora del giorno prima: si usa l'ora di Roma."""
    import os
    import time as tempo
    feed = tmp_path / "feed"
    scrivi_feed(feed)
    quando = datetime.datetime(2026, 11, 10, 23, 30, tzinfo=datetime.timezone.utc).timestamp()  # 00:30 dell'11 a Roma
    for p in feed.glob("*.txt"):
        os.utime(p, (quando, quando))
    monkeypatch.setenv("TZ", "UTC")
    tempo.tzset()
    try:
        assert pg.Sorgente(feed).data() == (D(2026, 11, 11), "file")
    finally:
        monkeypatch.undo()
        tempo.tzset()


def test_feed_saltato_per_verifica_fallita_e_codice_di_uscita(tmp_path, quadrato, monkeypatch):
    """Un feed che non e' il primo e fallisce una sua verifica bloccante si salta per intero; lo script esce con 3."""
    for nome in ("cotral", "cotral-ferro"):
        monkeypatch.setattr(pg.FEED[nome], "municipi", quadrato)
        monkeypatch.setattr(pg.FEED[nome], "_cache", {})
    grezzi = tmp_path / "grezzi"
    scrivi_feed(grezzi / "roma")
    scrivi_cotral(grezzi / "cotral")
    vera = pg.verifica_tratti
    monkeypatch.setattr(pg, "verifica_tratti", lambda *a, **k: {**vera(*a, **k), "cotral": "finta"})
    out = tmp_path / "out"
    assert pg.main([str(grezzi), "--data", "2026-11-10", "--out", str(out)]) == pg.USCITA_CON_SALTATI
    m = json.loads((out / "manifest.json").read_text(encoding="utf-8"))
    assert list(m["feed"]) == ["roma"] and m["saltati"] == {"cotral": {"nome": "Cotral", "motivo": "verifica bloccante fallita: finta"}}
    assert not list((out / "linee").glob("co-*.json"))
    # un feed chiesto ma mancante: saltato anche lui
    assert pg.main([str(grezzi), "--data", "2026-11-10", "--out", str(out), "--feed", "roma,cotral-ferro"]) == 3
    sal = json.loads((out / "manifest.json").read_text(encoding="utf-8"))["saltati"]["cotral-ferro"]
    assert sal["nome"] == "Cotral, ferrovie" and "feed mancante" in sal["motivo"]


# ---------------------------------------------------------------- Cotral: autobus e ferrovie dentro Roma
#
# Confine finto: un quadrato (lon 12,40-12,60, lat 41,80-42,00) al posto dei municipi.

QUADRATO = {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {}, "geometry": {
    "type": "Polygon", "coordinates": [[[12.4, 41.8], [12.6, 41.8], [12.6, 42.0], [12.4, 42.0], [12.4, 41.8]]]}}]}

CO_STOPS = [
    ("f1", "ROMA | Anagnina (Metro A) # f1", 41.850, 12.550),
    ("f1b", "ROMA | Anagnina (Metro A) # f1b", 41.8502, 12.5502),   # stesso nome, altro stop_id (arrivi)
    ("f2", "ROMA | Via Tuscolana  Via Anile # f2", 41.850, 12.580),
    ("f3", "FRASCATI | Via Tuscolana (Vermicino) # f3", 41.850, 12.620),  # fuori
    ("f4", "FRASCATI | Via Lovanio # f4", 41.830, 12.590),              # dentro, col nome di un altro comune
    ("f5", "ROMA | Viale 1Â° Maggio # f5", 41.815, 12.595),
    ("f6", "ROCCA PRIORA | Piazza Umberto I # f6", 41.790, 12.640),     # fuori: capolinea vero
    ("f7", "ROMA | Via Sola # f7", 41.900, 12.590),
    ("f8", "MORLUPO | staz.FS # f8", 42.100, 12.500),                   # fuori
    ("f9", "ROMA | Via Flaminia (Labaro) # f9", 41.990, 12.500),
    ("f10", "ROMA | Prima Porta # f10", 41.980, 12.495),
    ("f11", "TIVOLI | Piazza Garibaldi # f11", 41.960, 12.800),         # fuori
    ("f12", "ROMA | Via Abbandonata # f12", 41.950, 12.590),            # dentro, servita solo da una corsa con una fermata in Roma
]
SH1 = [(41.850, 12.548), (41.850, 12.585), (41.850, 12.625), (41.830, 12.588), (41.815, 12.596), (41.790, 12.641)]


def scrivi_cotral(cartella, inizio="20261109", fine="20261122"):
    """Linee: Roma Anagnina - Rocca Priora (tre route: CN04A, CN04D al contrario e con direction_id 0, CN4A), che
    esce e rientra in Roma; Morlupo - Prima Porta, che entra, con una corsa dopo mezzanotte; l'anello di Anagnina;
    una route tutta fuori e una con una sola fermata in Roma. T1b e' la copia identica di T1. Niente
    calendar_dates; S9 e' nel calendario fino al 13/12 ma non ha corse."""
    cartella.mkdir(parents=True, exist_ok=True)

    def w(nome, righe):
        (cartella / f"{nome}.txt").write_text("\n".join(righe) + "\n", encoding="utf-8")

    w("agency", ["agency_id,agency_name,agency_url,agency_timezone", "Cotral,Cotral,http://x,Europe/Rome"])
    w("routes", ["route_id,agency_id,route_short_name,route_long_name,route_type,route_color"] + [
        f'{i},Cotral,{c},"{n}",3,003C71' for i, c, n in [
            ("1", "CN04A", "Roma Anagnina - Rocca Priora # CN04A"), ("2", "CN04D", "Rocca Priora - Roma Anagnina # CN04D"),
            ("3", "CN4A", "Roma Anagnina - Rocca Priora # CN4A"), ("4", "AA009A", "Morlupo - Prima Porta # AA009A"),
            ("5", "RLNV9A", "Roma Anagnina - Roma Anagnina # RLNV9A"), ("6", "TV1A", "Tivoli - Rocca Priora # TV1A"),
            ("7", "XX1A", "Tivoli - Roma Via Sola # XX1A"), ("8", "LT632D", "Roma Laurentina - Latina # LT632D")]])
    w("stops", ["stop_id,stop_name,stop_lat,stop_lon"] + [f'{i},"{n}",{la},{lo}' for i, n, la, lo in CO_STOPS])
    w("calendar", ["service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date",
                   f"S1,1,1,1,1,1,1,1,{inizio},{fine}", "S9,1,1,1,1,1,1,1,20261123,20261213"])
    w("trips", ["route_id,service_id,trip_id,direction_id,shape_id",
                "1,S1,T1,0,sh1", "1,S1,T1b,0,sh1", "2,S1,T2,0,sh2", "3,S1,T3,0,sh1", "4,S1,T4,0,sh4", "4,S1,T8,0,sh4",
                "5,S1,T5,0,sh5", "6,S1,T6,0,sh6", "7,S1,T7,0,sh6", "8,S1,T9,0,sh1"])
    corse = {
        "T1": [("f1", "07:00:00", 1), ("f2", "07:04:30", 3), ("f3", "07:10:00", 4), ("f4", "07:15:20", 5), ("f5", "07:18:00", 7), ("f6", "07:30:00", 8)],
        "T2": [("f6", "08:00:00", 1), ("f5", "08:12:00", 2), ("f4", "08:15:00", 3), ("f3", "08:20:00", 4), ("f2", "08:25:40", 5), ("f1b", "08:30:00", 6)],
        "T3": [("f1", "09:00:00", 1), ("f2", "09:05:00", 2), ("f3", "09:10:00", 3), ("f6", "09:20:00", 4)],
        "T4": [("f8", "06:00:00", 1), ("f9", "06:20:00", 2), ("f10", "06:25:00", 3)],
        "T8": [("f8", "24:40:00", 1), ("f9", "25:00:00", 2), ("f10", "25:05:00", 3)],
        "T5": [("f1", "10:00:00", 1), ("f2", "10:05:00", 2), ("f7", "10:15:00", 3), ("f1", "10:25:00", 4)],
        "T6": [("f11", "11:00:00", 1), ("f6", "11:40:00", 2)],
        "T7": [("f11", "12:00:00", 1), ("f12", "12:30:00", 2)],
        "T9": [("f5", "16:50:00", 1), ("f6", "17:30:00", 2)],  # parte da Roma e la fermata dopo e' gia' fuori
    }
    corse["T1b"] = corse["T1"]
    w("stop_times", ["trip_id,arrival_time,departure_time,stop_id,stop_sequence"] + [
        f"{t},{o},{o},{st},{q}" for t, righe in corse.items() for st, o, q in righe])
    forme = {"sh1": SH1, "sh2": SH1[::-1], "sh4": [(42.101, 12.5), (41.99, 12.501), (41.98, 12.494)],
             "sh5": [(41.85, 12.55), (41.85, 12.58), (41.90, 12.59), (41.85, 12.55)], "sh6": [(41.96, 12.8), (41.79, 12.64)]}
    w("shapes", ["shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence"] + [
        f"{sid},{la},{lo},{k + 1}" for sid, pts in forme.items() for k, (la, lo) in enumerate(pts)])


def scrivi_ferro(cartella):
    """Metromare (A-B-C e ritorno), Roma-Viterbo urbana (F-AA-M e ritorno, piu' una corsa F-AA col direction_id
    sbagliato, come quelle del deposito), Roma-Viterbo extraurbana tutta fuori Roma. Arrivo e partenza diversi.
    Il servizio lun-sab ha in piu' domenica 15 da calendar_dates."""
    cartella.mkdir(parents=True, exist_ok=True)

    def w(nome, righe):
        (cartella / f"{nome}.txt").write_text("\n".join(righe) + "\n", encoding="utf-8")

    w("agency", ["agency_id,agency_name,agency_url,agency_timezone", "COTRAL,Cotral,http://x,Europe/Rome"])
    w("routes", ["route_id,agency_id,route_short_name,route_long_name,route_type",
                 "ROMALIDO,COTRAL,ROMALIDO,METROMARE,2", "RVURB,COTRAL,RVURB,Roma Flaminio Montebello,2",
                 "RVEXT,COTRAL,RVEXT,Roma Viterbo Extraurbana,2"])
    w("stops", ["stop_id,stop_name,stop_lat,stop_lon", "RL_A,Porta San Paolo,41.875,12.48", "RL_B,Tor Di Valle,41.82,12.44",
                "RL_C,Cristoforo Colombo,41.81,12.42", "RN_F,Flaminio,41.91,12.47", "RN_AA,Acqua Acetosa,41.93,12.49",
                "RN_M,Montebello,41.99,12.49", "RN_X,Morlupo,42.14,12.49", "RN_Y,Viterbo,42.42,12.10"])
    w("calendar", ["service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date",
                   "157_1,1,1,1,1,1,1,0,20261109,20261122"])
    w("calendar_dates", ["service_id,date,exception_type", "157_1,20261115,1"])
    w("trips", ["route_id,service_id,trip_id,direction_id,shape_id", "ROMALIDO,157_1,L1,0,s1", "ROMALIDO,157_1,L2,1,s2",
                "RVURB,157_1,V1,0,s3", "RVURB,157_1,V2,1,s3", "RVURB,157_1,V3,1,s3", "RVEXT,157_1,E1,0,s4"])
    corse = {
        "L1": [("RL_A", "05:55:00", "05:55:00"), ("RL_B", "06:04:30", "06:05:00"), ("RL_C", "06:12:00", "06:12:00")],
        "L2": [("RL_C", "06:30:00", "06:30:00"), ("RL_B", "06:37:30", "06:38:00"), ("RL_A", "06:47:00", "06:47:00")],
        "V1": [("RN_F", "07:00:00", "07:00:00"), ("RN_AA", "07:04:30", "07:05:00"), ("RN_M", "07:20:00", "07:20:00")],
        "V2": [("RN_M", "08:00:00", "08:00:00"), ("RN_AA", "08:14:30", "08:15:00"), ("RN_F", "08:20:00", "08:20:00")],
        "V3": [("RN_F", "23:25:00", "23:25:00"), ("RN_AA", "23:30:00", "23:30:00")],
        "E1": [("RN_X", "09:00:00", "09:00:00"), ("RN_Y", "10:30:00", "10:30:00")],
    }
    w("stop_times", ["trip_id,arrival_time,departure_time,stop_id,stop_sequence"] + [
        f"{t},{a},{d},{st},{q + 1}" for t, righe in corse.items() for q, (st, a, d) in enumerate(righe)])
    forme = {"s1": [(41.876, 12.481), (41.82, 12.44), (41.81, 12.42)], "s2": [(41.81, 12.42), (41.82, 12.44), (41.876, 12.481)],
             "s3": [(41.91, 12.47), (41.93, 12.49), (41.99, 12.49)], "s4": [(42.14, 12.49), (42.42, 12.10)]}
    w("shapes", ["shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence"] + [
        f"{sid},{la},{lo},{k + 1}" for sid, pts in forme.items() for k, (la, lo) in enumerate(pts)])


@pytest.fixture
def quadrato(tmp_path):
    p = tmp_path / "quadrato.geojson"
    p.write_text(json.dumps(QUADRATO), encoding="utf-8")
    return p


def decodifica(g):
    pts = [(g[0], g[1])]
    for i in range(2, len(g), 2):
        pts.append((pts[-1][0] + g[i], pts[-1][1] + g[i + 1]))
    return pts


@pytest.fixture
def regionali(tmp_path, quadrato):
    scrivi_feed(tmp_path / "roma")
    scrivi_cotral(tmp_path / "cotral")
    scrivi_ferro(tmp_path / "ferro")
    co, fe = pg.Cotral(quadrato), pg.CotralFerro(quadrato)
    sorgenti = [(ROMA, pg.Sorgente(tmp_path / "roma")), (co, pg.Sorgente(tmp_path / "cotral")), (fe, pg.Sorgente(tmp_path / "ferro"))]
    out = tmp_path / "out"
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(None, out, sorgenti=sorgenti)
    return {"feeds": {d["ad"].nome: d for d in feeds}, "ris": ris, "carica": carica, "log": log, "verifica": verifica,
            "man": man, "out": out, "co": co, "linee": {l["id"]: l for l in carica("linee.json")["l"]},
            "fermate": {r[0]: r for r in carica("fermate.json")["f"]}}


def orari(p, riga):
    """Minuti mostrati a ogni fermata di una corsa, come la lente (FORMATO.md)."""
    return [pg.minuti(x) for x in pg.ricostruisci_orari(p["m"], p["tp"], riga[1], riga[2:])]


def test_nome_cotral():
    assert pg.nome_cotral("ROMA | Anagnina (Metro A) # f3583") == "Anagnina (Metro A)"
    assert pg.nome_cotral("FRASCATI | Via Lovanio # f4") == "FRASCATI, Via Lovanio"  # le maiuscole le sistema normalizza_nome
    assert pg.nome_cotral("LUBRIANO | Viale 1Â° Maggio Via Ulivi # f1161") == "LUBRIANO, Viale 1° Maggio Via Ulivi"
    assert pg.nome_cotral("ROMA | Via Aurelia Via  Azone\xa0# f9") == "Via Aurelia Via Azone"
    assert pg.nome_cotral("MONTEROTONDO | Via Unione (Stadio) | Liceo # f1") == "MONTEROTONDO, Via Unione (Stadio), Liceo"
    assert pg.nome_cotral("CONFIGNI # 108") == "CONFIGNI"
    assert pg.normalizza_nome(pg.nome_cotral("ROCCA PRIORA | Piazza della Repubblica # f6")) == "Rocca Priora, Piazza della Repubblica"


def test_capolinea_e_slug():
    assert pg.Cotral.capolinea("Morlupo - Prima Porta # AA009A") == ("Morlupo", "Prima Porta")
    assert pg.Cotral.capolinea("Roma Anagnina - Roma Anagnina # RLNV9A") == ("Roma Anagnina", "Roma Anagnina")
    assert pg.slug("Castel Sant'Elia (RM-VT)") == "castel-sant-elia-rm-vt" and pg.slug("Città") == "citta"


def test_tratti_contigui():
    righe = [(1, "a"), (3, "b"), (4, "x"), (5, "c"), (6, "y"), (7, "d"), (8, "e")]
    assert [[r[1] for r in t] for t in pg.tratti_contigui(righe, {"a", "b", "c", "d", "e"})] == [["a", "b"], ["c"], ["d", "e"]]
    assert pg.tratti_contigui(righe, set()) == []


def test_proiezione_monotona_su_un_anello():
    # lo shape torna al punto di partenza: l'ultima fermata, piu' vicina al primo segmento (11 m) che all'ultimo
    # (42 m), va comunque sull'ultimo passaggio, perche' le posizioni non tornano indietro
    anello = [(41.85, 12.55), (41.85, 12.58), (41.88, 12.58), (41.88, 12.55), (41.85, 12.55)]
    pos, dist, cum = pg.proietta(anello, [(41.85, 12.551), (41.88, 12.57), (41.8501, 12.5505)])
    assert pos == sorted(pos) and pos[-1] > cum[-1] - 200 and max(dist) < 50


def test_ritaglio_al_confine(quadrato):
    dentro = pg.confine_roma(quadrato)
    pts, dmax = pg.ritaglia(SH1, [(41.830, 12.590), (41.815, 12.595)], dentro)   # tratto che entra e riesce
    assert abs(pts[0][1] - 12.60) < 1e-5 and abs(pts[-1][1] - 12.60) < 1e-5 and dmax < 200
    assert all(dentro(*p) for p in pts)
    pts, _ = pg.ritaglia(SH1, [(41.850, 12.550), (41.850, 12.580)], dentro)      # parte in Roma, esce
    assert pts[0] == SH1[0] and abs(pts[-1][1] - 12.60) < 1e-5
    pts, dmax = pg.ritaglia(SH1, [(41.95, 12.45), (41.96, 12.46)], dentro)       # shape lontano: dritto fra le fermate
    assert pts == [(41.95, 12.45), (41.96, 12.46)] and dmax > pg.DISTANZA_SHAPE_MAX_M


def test_cotral_linee_e_raggruppamento(regionali):
    co = [l for l in regionali["linee"].values() if l["fo"] == "cotral"]
    assert sorted(l["id"] for l in co) == ["co-latina-roma-laurentina", "co-morlupo-prima-porta", "co-rocca-priora-roma-anagnina",
                                           "co-roma-anagnina", "co-roma-via-sola-tivoli"]
    L = regionali["linee"]["co-rocca-priora-roma-anagnina"]  # tre route (CN04A, CN04D, CN4A), una linea
    assert L["t"] == "cotral" and L["n"] == "Roma Anagnina / Rocca Priora" and L["a"] == "Cotral" and L["c"] == ""
    assert L["s"] == [] and sorted(L["fq"]) == ["0", "1"] and "sg" not in L
    assert regionali["linee"]["co-morlupo-prima-porta"]["n"] == "Prima Porta / Morlupo"  # prima il lato di Roma
    anello = regionali["linee"]["co-roma-anagnina"]
    assert anello["n"] == "Roma Anagnina" and list(anello["fq"]) == ["0"]
    ordine = [l["id"] for l in regionali["carica"]("linee.json")["l"]]
    assert ordine.index("10") < ordine.index("co-morlupo-prima-porta") < ordine.index("fer-metromare")


def test_cotral_tratti_destinazione_e_direzione(regionali):
    f = regionali["carica"]("linee/co-rocca-priora-roma-anagnina.json")
    per = {(p["d"], tuple(p["f"])): p for p in f["p"]}
    # T1 esce (f3) e rientra: due tratti, tutti e due verso il capolinea vero fuori Roma
    assert per[(0, ("co-f1", "co-f2"))]["h"] == "Rocca Priora, Piazza Umberto I"
    assert per[(0, ("co-f4", "co-f5"))]["h"] == "Rocca Priora, Piazza Umberto I"
    # CN04D ha direction_id 0 ma va verso Roma: direzione 1, dal nome della route
    assert per[(1, ("co-f5", "co-f4"))]["h"] == "Anagnina (Metro A)" and (1, ("co-f2", "co-f1b")) in per
    assert all(len(p["f"]) >= 2 for p in f["p"]) and all(p["tp"] == list(range(len(p["f"]))) for p in f["p"])
    b = blocco(f, "2026-11-10")
    assert len(b) == 5  # T1 in due tratti, T2 in due, T3 in uno; T1b, copia identica di T1, tolta
    i = f["p"].index(per[(0, ("co-f4", "co-f5"))])
    riga = next(r for r in b if r[0] == i)
    assert orari(f["p"][i], riga) == [7 * 60 + 15, 7 * 60 + 18]  # 07:15:20 e 07:18:00, al minuto
    q = regionali["feeds"]["cotral"]["parita"][D(2026, 11, 10)]
    assert q["pezzi_in_piu"] == 3 and q["identiche"] == 2 and q["resto"] == 0
    assert q["feed"] + q["pezzi_in_piu"] == q["file"] + q["identiche"] + q["scartate"]


def test_cotral_partenza_da_roma_con_una_fermata(regionali):
    """Come Laurentina verso Latina: la corsa parte da una fermata romana e la dopo e' gia' fuori. Basta una fermata
    dentro Roma: la partenza c'e', percorso di una fermata, destinazione vera."""
    f = regionali["carica"]("linee/co-latina-roma-laurentina.json")
    assert [p["f"] for p in f["p"]] == [["co-f5"]] and f["p"][0]["tp"] == [0]
    assert f["p"][0]["h"] == "Rocca Priora, Piazza Umberto I"
    assert [r[1:] for r in blocco(f, "2026-11-10")] == [[16 * 60 + 50]]


def test_cotral_tratti_aperti_e_passaggi_all_ultima_fermata(regionali):
    """Un tratto Cotral tagliato al confine dice se la corsa arriva da prima ("ap" [1, ..]) e
    se prosegue oltre l'ultima fermata scritta ([.., 1]). Dove prosegue, all'ultima fermata si sale: i passaggi della
    fermata la contano."""
    f = regionali["carica"]("linee/co-rocca-priora-roma-anagnina.json")
    per = {(p["d"], tuple(p["f"])): p for p in f["p"]}
    assert per[(0, ("co-f1", "co-f2"))]["ap"] == [0, 1]      # T1 parte da Anagnina e prosegue verso Frascati
    assert per[(0, ("co-f4", "co-f5"))]["ap"] == [1, 1]      # rientra in Roma e riesce
    assert per[(1, ("co-f2", "co-f1b"))]["ap"] == [1, 0]     # T2 arriva da fuori e finisce ad Anagnina
    anello = regionali["carica"]("linee/co-roma-anagnina.json")
    assert all("ap" not in p for p in anello["p"])           # tutta dentro Roma: niente "ap"
    lat = regionali["carica"]("linee/co-latina-roma-laurentina.json")
    assert lat["p"][0]["ap"] == [0, 1]                       # parte da Roma (f5) verso Latina
    roma = regionali["carica"]("linee/10.json")
    assert all("ap" not in p for p in roma["p"])
    # f2 alle 07:04 (T1, prosegue) conta nella fascia 7-10 del giorno delle frequenze, anche se e' l'ultima del tratto
    f2 = regionali["fermate"]["co-f2"]
    assert f2[6][0] > 0
    assert regionali["verifica"]["calendario"][("cotral", "2026-11-11")]["persi"] == 0


def test_cotral_corsa_dopo_mezzanotte(regionali):
    f = regionali["carica"]("linee/co-morlupo-prima-porta.json")
    partenze = sorted(r[1] for r in blocco(f, "2026-11-10"))
    assert partenze == [6 * 60 + 20, 25 * 60]  # entra in Roma a Labaro: la corsa parte da li', anche alle 25:00
    assert all(p["h"] == "Prima Porta" for p in f["p"])


def test_cotral_fermate_solo_dentro_roma(regionali):
    co = {k: v for k, v in regionali["fermate"].items() if k.startswith("co-")}
    # basta una fermata dentro Roma: f12 (arrivo di T7) e la partenza di T9 da f5 ci sono
    assert sorted(co) == ["co-f1", "co-f10", "co-f12", "co-f1b", "co-f2", "co-f4", "co-f5", "co-f7", "co-f9"]
    assert co["co-f1"][1] == co["co-f1b"][1] == "Anagnina (Metro A)"
    assert co["co-f2"][1] == "Via Tuscolana Via Anile" and co["co-f4"][1] == "Frascati, Via Lovanio"
    assert co["co-f5"][1] == "Viale 1° Maggio" and all(r[5] == 16 for r in co.values())
    assert regionali["man"]["feed"]["cotral"]["fermate"] == 9
    assert "confine cotral: fermate scritte 9, fuori dal confine 0" in "\n".join(regionali["log"])


def test_cotral_tracciato_tagliato(regionali):
    dentro = regionali["co"].confine
    f = regionali["carica"]("linee/co-rocca-priora-roma-anagnina.json")
    p = next(p for p in f["p"] if p["f"] == ["co-f4", "co-f5"])
    pts = decodifica(p["g"])
    assert abs(pts[0][1] - 1260000) <= 2 and abs(pts[-1][1] - 1260000) <= 2  # dal confine al confine
    assert all(dentro(la / 1e5, lo / 1e5) or abs(lo - 1260000) <= 2 for la, lo in pts)
    t = regionali["co"].tracciati  # T7 (arrivo a f12) ha lo shape lontano da f12: tracciato dritto (un punto, niente)
    assert t["ritagliati"] + t["dritti (fermate lontane dallo shape)"] == len(regionali["feeds"]["cotral"]["percorsi"])


def test_cotral_manifest(regionali):
    m = regionali["man"]
    assert list(m["feed"]) == ["roma", "cotral", "cotral-ferro"] and m["saltati"] == {}
    c = m["feed"]["cotral"]
    assert c["licenza"] == "non dichiarata" and c["fonte"] == pg.FONTE_COTRAL and c["url"].startswith("http://")
    assert c["calendario"] == ["2026-11-09", "2026-12-13"] and c["servizio"] == ["2026-11-09", "2026-11-22"]
    assert c["linee"] == 5 and m["conteggi"]["linee"]["cotral"] == 5 and m["conteggi"]["linee"]["treno"] == 2
    assert c["pagina"] == "https://cotralspa.it/open-data/" and m["feed"]["roma"]["pagina"].startswith("https://dati.comune.roma.it/")
    assert m["feed"]["cotral-ferro"]["licenza"] == "non dichiarata"
    assert regionali["verifica"]["quota"] == 1.0


def test_cotral_date_dopo_le_corse_assenti(tmp_path, quadrato):
    scrivi_feed(tmp_path / "roma")
    scrivi_cotral(tmp_path / "cotral")
    s = [(ROMA, pg.Sorgente(tmp_path / "roma")), (pg.Cotral(quadrato), pg.Sorgente(tmp_path / "cotral"))]
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(None, tmp_path / "out", rif=D(2026, 11, 20), sorgenti=s)
    # il calendario dichiara corse fino al 13/12, ma dal 23/11 non ce ne sono: date assenti, niente orari
    assert [v for k, v in sorted(man["feed"]["cotral"]["date"].items())] == ["ok"] * 4 + ["assente"] * 4


def test_feed_senza_date_escluso(tmp_path, quadrato):
    scrivi_feed(tmp_path / "roma")
    scrivi_cotral(tmp_path / "cotral", inizio="20261201", fine="20261210")
    s = [(ROMA, pg.Sorgente(tmp_path / "roma")), (pg.Cotral(quadrato), pg.Sorgente(tmp_path / "cotral"))]
    (feeds, ris, pesi, verifica, freq, man), carica, log = esegui(None, tmp_path / "out", sorgenti=s)
    assert list(man["feed"]) == ["roma"] and list(man["saltati"]) == ["cotral"]
    assert "nessuna data della finestra" in man["saltati"]["cotral"]["motivo"] and man["saltati"]["cotral"]["nome"] == "Cotral"
    assert not any(l["id"].startswith("co-") for l in carica("linee.json")["l"])
    with pytest.raises(SystemExit, match="nessuna data"):  # il primo feed non si salta
        esegui(None, tmp_path / "out2", sorgenti=[s[1], s[0]])


def test_ferro(regionali):
    mm, rv = regionali["linee"]["fer-metromare"], regionali["linee"]["fer-roma-viterbo"]
    assert mm["t"] == "treno" and mm["sg"] == "Metromare" and mm["n"] == "Porta San Paolo / Cristoforo Colombo"
    assert rv["sg"] == "Roma-Viterbo" and rv["n"] == "Flaminio / Montebello" and rv["a"] == "Cotral"
    assert list(mm) == ["id", "t", "s", "n", "a", "fo", "c", "k", "fq", "g", "sg"]
    assert not any(k.startswith("fer-RVEXT") for k in regionali["linee"])  # RVEXT tutta fuori Roma: niente
    fer = {k: v for k, v in regionali["fermate"].items() if k.startswith("fer-")}
    assert sorted(fer) == ["fer-RL_A", "fer-RL_B", "fer-RL_C", "fer-RN_AA", "fer-RN_F", "fer-RN_M"]
    assert fer["fer-RL_B"][1] == "Tor di Valle" and all(r[5] == 32 for r in fer.values())
    f = regionali["carica"]("linee/fer-metromare.json")
    assert "2026-11-15" in f["bd"]  # domenica aggiunta da calendar_dates
    p0 = next(i for i, p in enumerate(f["p"]) if p["d"] == 0)
    riga = next(r for r in blocco(f, "2026-11-10") if r[0] == p0)
    assert orari(f["p"][p0], riga) == [5 * 60 + 55, 6 * 60 + 5, 6 * 60 + 12]  # partenze, non arrivi
    v = regionali["carica"]("linee/fer-roma-viterbo.json")
    corta = next(p for p in v["p"] if p["f"] == ["fer-RN_F", "fer-RN_AA"])
    assert corta["d"] == 0 and corta["h"] == "Acqua Acetosa"  # direction_id 1 nel feed, ma va verso Montebello


def test_nessuna_collisione_fra_feed(regionali):
    ids = list(regionali["linee"])
    assert len({i.lower() for i in ids}) == len(ids) and all(pg.ID_SICURO.match(i) for i in ids)
    assert {l["fo"] for l in regionali["linee"].values()} == {"roma", "cotral", "cotral-ferro"}
    assert len(regionali["fermate"]) == 6 + 9 + 6
    for p in (regionali["out"] / "linee").glob("*.json"):
        assert json.loads(p.read_text(encoding="utf-8"))["id"] == p.stem


def test_scelta_dei_feed_da_riga_di_comando(tmp_path, quadrato, monkeypatch):
    for nome in ("cotral", "cotral-ferro"):
        monkeypatch.setattr(pg.FEED[nome], "municipi", quadrato)
        monkeypatch.setattr(pg.FEED[nome], "_cache", {})
    grezzi = tmp_path / "grezzi"
    scrivi_feed(grezzi / "roma")
    scrivi_cotral(grezzi / "cotral")
    assert pg.feed_presenti(grezzi) == ["roma", "cotral"]
    out = tmp_path / "out"
    pg.main([str(grezzi), "--data", "2026-11-10", "--out", str(out)])  # default: quelli presenti
    assert list(json.loads((out / "manifest.json").read_text(encoding="utf-8"))["feed"]) == ["roma", "cotral"]
    pg.main([str(grezzi), "--data", "2026-11-10", "--out", str(out), "--feed", "roma"])  # senza Cotral
    m = json.loads((out / "manifest.json").read_text(encoding="utf-8"))
    assert list(m["feed"]) == ["roma"] and not list((out / "linee").glob("co-*.json"))
    with pytest.raises(SystemExit):
        pg.main([str(grezzi), "--feed", "cotral,nessuno", "--out", str(out)])
    assert pg.feed_presenti(grezzi / "roma") == ["roma"]  # la cartella di un feed solo


# ---------------------------------------------------------------- file veri (se presenti)

TPL = Path(__file__).resolve().parent / "data" / "tpl"


@pytest.mark.skipif(not (TPL / "manifest.json").exists(), reason="data/tpl/ non generata nel formato 2")
def test_file_generati_coerenti():
    m = json.loads((TPL / "manifest.json").read_text(encoding="utf-8"))
    linee = json.loads((TPL / "linee.json").read_text(encoding="utf-8"))
    fermate = json.loads((TPL / "fermate.json").read_text(encoding="utf-8"))
    assert m["v"] == linee["v"] == fermate["v"] == 2
    assert m["rif"] == linee["rif"] == fermate["rif"] and m["date"] == linee["date"] and len(m["date"]) == 8
    n = len(linee["l"])
    assert all(i < n for r in fermate["f"] for i in r[4])
    for l in linee["l"]:
        assert (TPL / "linee" / f"{l['id']}.json").exists()
    for p in [TPL / "manifest.json", TPL / "linee.json", TPL / "fermate.json", *(TPL / "linee").glob("*.json")]:
        assert p.stat().st_size < 2 * 1024 * 1024


# ---------------------------------------------------------------- casi sul feed vero

GREZZI = Path(os.environ.get("MAPPA_GREZZI_GTFS", ""))  # cartella dei grezzi (roma/, cotral/, cotral-ferro/)


def passaggi_veri(cartella, lid, fermata, prec, iso):
    f = json.loads((cartella / "linee" / f"{lid}.json").read_text(encoding="utf-8"))
    return passaggi_fermata(f, prec, iso, fermata)


@pytest.mark.skipif(not (TPL / "manifest.json").exists() or "2026-11-17" not in
                    json.loads((TPL / "manifest.json").read_text(encoding="utf-8")).get("date", []) if (TPL / "manifest.json").exists() else True,
                    reason="data/tpl/ senza il 17/11")
def test_vero_nma_alla_74678_la_notte_del_17():
    """La nMA il 17/11 alla 74678 deve avere le corse della coda del 16 (00:15, 00:32, 00:49,
    01:02, 01:19), o una notte incerta che lo dica."""
    man = json.loads((TPL / "manifest.json").read_text(encoding="utf-8"))
    l = next(x for x in json.loads((TPL / "linee.json").read_text(encoding="utf-8"))["l"] if x["id"] == "nMA")
    notte = [m for m in passaggi_veri(TPL, "nMA", "74678", "2026-11-16", "2026-11-17") if m < 120]
    fine = l.get("ni", {}).get("2026-11-17", [0])[0]
    assert man["gen"] and ({15, 32, 49, 62, 79} <= set(notte) or fine >= 80)


@pytest.mark.skipif(not os.environ.get("MAPPA_FEED_VERO") or not os.environ.get("MAPPA_GREZZI_GTFS")
                    or not (GREZZI / "roma").exists(),
                    reason="giro sul feed vero (circa un minuto): MAPPA_FEED_VERO=1 e MAPPA_GREZZI_GTFS=<cartella dei grezzi>")
def test_vero_notte_del_21_con_data_19(tmp_path):
    """Con --data 2026-11-19 tram 8, 3L e 3NAV sono incerti fino al 20/11; la notte del 21/11
    (la coda del 20) non si da' per vuota: e' una notte incerta, e il confronto passa."""
    out = tmp_path / "out"
    pg.main([str(GREZZI), "--data", "2026-11-19", "--out", str(out), "--feed", "roma"])
    per = {l["id"]: l for l in json.loads((out / "linee.json").read_text(encoding="utf-8"))["l"]}
    for lid in ("8", "3L", "3NAV"):
        assert per[lid]["nd"].get("2026-11-20") == "incerto"
        assert per[lid]["ni"]["2026-11-21"][1] == "dopo-incerto" and per[lid]["ni"]["2026-11-21"][0] > 0
