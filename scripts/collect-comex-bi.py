"""Collect public MDIC rows by month, partner and NCM for the monitored universe."""
from concurrent.futures import ThreadPoolExecutor
import json
from itertools import groupby
from pathlib import Path
from urllib.request import Request, urlopen

API = "https://api-comexstat.mdic.gov.br"
ROOT = Path(__file__).resolve().parents[1]


def query(path, payload=None):
    request = Request(API + path, data=None if payload is None else json.dumps(payload).encode(),
                      headers={"Content-Type": "application/json"})
    with urlopen(request, timeout=90) as response:
        body = json.load(response)
    if body.get("success") is not True:
        raise ValueError(body.get("message"))
    return body["data"]


def collect(job):
    flow, start, end, codes = job
    metrics = {"metricFOB": "fob", "metricKG": "kg"}
    if flow == "import":
        metrics.update(metricCIF="cif", metricFreight="freight", metricInsurance="insurance")
    payload = {"flow": flow, "monthDetail": True, "period": {"from": start, "to": end},
               "filters": [{"filter": "ncm", "values": codes}], "metrics": list(metrics)}
    detail = query("/general?language=pt", dict(payload, details=["country", "ncm"]))["list"]
    totals = query("/general?language=pt", dict(payload, details=[]))["list"]
    for metric in metrics:
        for total in totals:
            month = (total["year"], total["monthNumber"])
            actual = sum(int(row[metric]) for row in detail if (row["year"], row["monthNumber"]) == month)
            if actual != int(total[metric]):
                raise ValueError(f"Falha de conciliação: {flow} {month} {metric}")
    rows = []
    for row in detail:
        code = str(row["coNcm"]).zfill(8)
        if int(code) not in codes:
            raise ValueError(f"NCM inesperado: {code}")
        rows.append({"month": f'{row["year"]}-{int(row["monthNumber"]):02d}', "flow": flow,
                     "country": row["country"], "ncmCode": code, "product": f'{code} — {row["ncm"]}',
                     **{field: int(row[metric]) for metric, field in metrics.items()}})
    keys = {(r["month"], r["country"], r["ncmCode"]) for r in rows}
    if len(keys) != len(rows):
        raise ValueError(f"Granularidade inválida: {flow} {start} {end}: {len(keys)} chaves para {len(rows)} linhas")
    return rows


def main():
    catalog = json.loads((ROOT / "data/comex-bi-products.json").read_text())
    codes = sorted({int(code) for group in catalog for code in group["codes"]})
    release = query("/general/dates/updated")
    end = int(release["year"]) * 12 + int(release["monthNumber"])
    months = [f"{i // 12:04d}-{i % 12 + 1:02d}" for i in range(end - 24, end)]
    output = ROOT / "data/comex-bi-history.json"
    if output.exists():
        previous = json.loads(output.read_text())
        if previous["officialUpdated"] == release["updated"] and previous["codes"] == codes and previous.get("schemaVersion") == 2:
            return
    windows = [list(group) for _, group in groupby(months, lambda month: month[:4])]
    jobs = [(flow, window[0], window[-1], codes[j:j+20]) for flow in ("import", "export")
            for window in windows for j in range(0, len(codes), 20)]
    with ThreadPoolExecutor(max_workers=4) as pool:
        rows = [row for batch in pool.map(collect, jobs) for row in batch]
    published = {(row["flow"], row["month"]) for row in rows}
    missing = {(flow, month) for flow in ("import", "export") for month in months} - published
    if missing:
        raise ValueError(f"O MDIC não retornou o universo completo: {sorted(missing)}")
    result = {"schemaVersion": 2, "source": "Comex Stat / MDIC", "officialUpdated": release["updated"],
              "firstMonth": months[0], "latestMonth": months[-1], "codes": codes, "rows": rows}
    tmp = output.with_suffix(".tmp")
    tmp.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n")
    tmp.replace(output)
    print(f"{len(rows)} registros conciliados até {months[-1]}")


if __name__ == "__main__":
    main()
