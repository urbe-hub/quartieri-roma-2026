"""Fixture del ponte dei pronto soccorso (api/pronto-soccorso.js) e righe di riferimento.

    python3 -I api/fixture/fixture_pronto_soccorso.py api/fixture
    python3 -I api/fixture/fixture_pronto_soccorso.py --da <cartella> api/fixture

Senza --da scarica le due risposte del report Power BI della Regione Lazio
"Pronto Soccorso - Accessi in tempo reale" con le stesse chiamate del ponte (due richieste
in tutto). Con --da le legge da una cartella dove sono gia' salvate, decompresse, come
modelsAndExploration.json e query_01.json: niente rete.

Scrive in <cartella fixture>:
  ps_modelli.json       il passo A ridotto: id e dbName del modello, id del report e il solo
                        grafico tabella (tableEx), col suo config intero;
  ps_querydata.json.gz  il passo B intero (la query del grafico tabella), compresso;
  ps_righe.json.gz      le righe lette da questo script, [{COLONNA: valore}], per confrontare
                        il lettore DSR scritto a mano nel ponte con uno scritto qui a parte.
Solo libreria standard.
"""
import argparse
import gzip
import json
import sys
import urllib.request
from pathlib import Path

SERVER = "https://wabi-west-europe-f-primary-api.analysis.windows.net"
CHIAVE = "7912cef6-a620-4e18-af0d-771dcb9d5a42"
TABELLA = "prontoSoccorsoAffollamento"


def scarica(url, corpo=None):
    h = {"X-PowerBI-ResourceKey": CHIAVE, "Accept": "application/json", "Accept-Encoding": "gzip"}
    dati = None
    if corpo is not None:
        dati = json.dumps(corpo).encode()
        h["Content-Type"] = "application/json;charset=UTF-8"
    with urllib.request.urlopen(urllib.request.Request(url, data=dati, headers=h), timeout=30) as f:
        grezzo = f.read()
    if grezzo[:2] == b"\x1f\x8b":  # Power BI comprime anche quando non lo si chiede
        grezzo = gzip.decompress(grezzo)
    return json.loads(grezzo.decode("utf-8"))


def grafico_tabella(mae):
    """Il contenitore del grafico tabella e il suo config letto."""
    for sez in mae["exploration"]["sections"]:
        for vc in sez["visualContainers"]:
            conf = json.loads(vc.get("config", "{}"))
            sv = conf.get("singleVisual", {})
            if sv.get("visualType") == "tableEx" and sv.get("prototypeQuery"):
                return vc, conf
    sys.exit("nel report non c'e' il grafico tabella")


def riduci(mae):
    vc, _ = grafico_tabella(mae)
    m = mae["models"][0]
    return {
        "models": [{"id": m["id"], "dbName": m["dbName"]}],
        "exploration": {
            "report": {"objectId": mae["exploration"]["report"]["objectId"]},
            "sections": [{"visualContainers": [{"config": vc["config"]}]}],
        },
    }


def corpo_query(mae):
    _, conf = grafico_tabella(mae)
    pq = conf["singleVisual"]["prototypeQuery"]
    m = mae["models"][0]
    return {
        "version": "1.0.0",
        "queries": [{
            "Query": {"Commands": [{"SemanticQueryDataShapeCommand": {
                "Query": pq,
                "Binding": {
                    "Primary": {"Groupings": [{"Projections": list(range(len(pq["Select"])))}]},
                    "DataReduction": {"DataVolume": 3, "Primary": {"Window": {"Count": 500}}},
                    "Version": 1,
                },
                "ExecutionMetricsKind": 1,
            }}]},
            "QueryId": "",
            "ApplicationContext": {
                "DatasetId": m["dbName"],
                "Sources": [{"ReportId": mae["exploration"]["report"]["objectId"], "VisualId": conf["name"]}],
            },
        }],
        "cancelQueries": [],
        "modelId": m["id"],
    }


def nome_breve(nome):
    """"Sum(prontoSoccorsoAffollamento.TOT_ATT)" -> "TOT_ATT"; "prontoSoccorsoAffollamento.COMUNE" -> "COMUNE"."""
    if nome.startswith("Sum(") and nome.endswith(")"):
        nome = nome[4:-1]
    return nome[len(TABELLA) + 1:] if nome.startswith(TABELLA + ".") else nome


def righe(risposta):
    """Righe del formato DSR: S = schema, C = valori, R = bit dei valori uguali alla riga
    prima, Ø = bit dei nulli, ValueDicts = testi delle colonne a dizionario."""
    dati = risposta["results"][0]["result"]["data"]
    nomi = {s["Value"]: nome_breve(s["Name"]) for s in dati["descriptor"]["Select"]}
    ds = dati["dsr"]["DS"][0]
    dizionari = ds.get("ValueDicts", {})
    schema, prima, out = None, None, []
    for r in ds["PH"][0]["DM0"]:
        if "S" in r:
            schema = r["S"]
        rip, nul = r.get("R", 0), r.get("Ø", 0)
        valori = iter(r.get("C", []))
        riga = []
        for i, s in enumerate(schema):
            if rip >> i & 1:
                v = prima[i]
            elif nul >> i & 1:
                v = None
            else:
                v = next(valori)
                if "DN" in s and isinstance(v, int):
                    v = dizionari[s["DN"]][v]
            riga.append(v)
        out.append(riga)
        prima = riga
    colonne = [nomi[s["N"]] for s in schema]
    return [dict(zip(colonne, riga)) for riga in out]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--da", help="cartella con modelsAndExploration.json e query_01.json")
    ap.add_argument("uscita")
    a = ap.parse_args()
    if a.da:
        mae = json.loads((Path(a.da) / "modelsAndExploration.json").read_text(encoding="utf-8"))
        ris = json.loads((Path(a.da) / "query_01.json").read_text(encoding="utf-8"))
    else:
        mae = scarica(SERVER + "/public/reports/" + CHIAVE + "/modelsAndExploration?preferReadOnlySession=true")
        ris = scarica(SERVER + "/public/reports/querydata?synchronous=true", corpo_query(mae))
    out = Path(a.uscita)
    lette = righe(ris)
    (out / "ps_modelli.json").write_text(json.dumps(riduci(mae), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    (out / "ps_querydata.json.gz").write_bytes(gzip.compress(json.dumps(ris, ensure_ascii=False).encode("utf-8"), mtime=0))
    (out / "ps_righe.json.gz").write_bytes(gzip.compress(json.dumps(lette, ensure_ascii=False).encode("utf-8"), mtime=0))
    roma = [x for x in lette if str(x.get("COMUNE", "")).strip().lower() == "roma"]
    print(len(lette), "righe,", len(roma), "di Roma; la piu' recente delle", lette[0].get("DATA") if lette else "-")


if __name__ == "__main__":
    main()
