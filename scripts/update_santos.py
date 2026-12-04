"""Collect the public APS shipping lineup for Mundo Novo homologation."""

import argparse
import json
import re
import unicodedata
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

from bs4 import BeautifulSoup


BASE = "https://www.portodesantos.com.br/informacoes-operacionais/operacoes-portuarias/navegacao-e-movimento-de-navios/"
PAGES = {
    "esperados": "navios-esperados-carga",
    "fundeados": "navios-fundeados",
    "programados": "atracacoes-programadas",
    "atracados": "atracados-porto-terminais",
}
STATUS = {"esperados": "Esperado", "fundeados": "Fundeado", "programados": "Atracação programada", "atracados": "Atracado"}
RANK = {"Esperado": 0, "Atracação programada": 1, "Fundeado": 2, "Atracado": 3}


def normalized(text):
    folded = unicodedata.normalize("NFKD", text.upper())
    return " ".join(re.findall(r"[A-Z0-9]+", folded.encode("ascii", "ignore").decode()))


def commodity(product):
    label = normalized(product)
    if re.search(r"\b(?:METANOL|ALCOOL METILICO|METHANOL)\b", label):
        if not re.search(r"\b(?:METILATO|METHOXIDE|MISTURA|SOLUCAO)\b", label):
            return "Metanol"
    if re.search(r"\b(?:PALMA|PALMISTE|PALM OIL|PALM KERNEL|RBDPO|RBPKO|RBDPKS|RBDPS)\b", label):
        return "Palma e derivados"
    if re.search(r"\b(?:GRAN|GRANEL) (?:LIQ|LIQUIDO) NAO ESPECIF", label):
        return "Produto a confirmar"
    return "Outros granéis líquidos"


def cell_lines(cell):
    for br in cell.find_all("br"):
        br.replace_with("\n")
    return [" ".join(part.split()) for part in cell.get_text().split("\n")]


def weight(value):
    value = value.strip()
    if re.fullmatch(r"\d{1,3}(?:\.\d{3})+(?:,\d+)?", value):
        value = value.replace(".", "")
    value = value.replace(",", ".")
    return float(value) if re.fullmatch(r"\d+(?:\.\d+)?", value) else None


def date(value):
    for fmt in ("%d/%m/%Y %H:%M:%S", "%d/%m/%Y %H:%M", "%d/%m/%Y"):
        try:
            parsed = datetime.strptime(value, fmt)
            return parsed.isoformat(timespec="minutes") if " " in value else parsed.date().isoformat()
        except ValueError:
            pass
    return ""


def row(kind, url, ship, product, terminal, **fields):
    status = STATUS[kind]
    operator = "Vopak confirmada" if "VOPAK" in normalized(terminal).split() else ""
    return {
        "ship": ship, "product": product, "category": commodity(product),
        "terminal": terminal, "operator": operator, "status": status,
        "sources": [{"url": url, "status": status, "terminal": terminal, "product": product,
                     **{key: fields[key] for key in ("eta", "etb", "ets", "arrival", "event")
                        if fields.get(key)}}],
        **fields,
    }


def parse(html, kind, url):
    soup = BeautifulSoup(html, "html.parser")
    tables = [table for table in soup.find_all("table") if re.fullmatch(kind + r"\d*", table.get("id", ""))]
    if not tables:
        raise ValueError(f"Tabelas APS ausentes em {kind}")
    rows = []
    for table in tables:
        heading = table.select_one("th[colspan]")
        bulk_liquid = bool(heading and normalized(heading.get_text()) == "LIQUIDO A GRANEL")
        for tr in table.select("tbody tr"):
            cells = tr.find_all("td", recursive=False)
            if len(cells) == 1 and cells[0].has_attr("colspan"):
                continue
            size = {"esperados": 15, "fundeados": 13, "programados": 10, "atracados": 9}[kind]
            if len(cells) < size:
                raise ValueError(f"Colunas APS inesperadas em {kind}: {len(cells)}")
            parts = [cell_lines(cell) for cell in cells]
            values = [" ".join(part).strip() for part in parts]
            if kind in {"esperados", "fundeados"}:
                expected = kind == "esperados"
                terminal = values[13 if expected else 12]
                link = tr.select_one('a[href*="vessel="]')
                imo = values[14] if expected else (link["href"].split("vessel=")[-1] if link else "")
                for index, product in enumerate(parts[8]):
                    if not product:
                        continue
                    quantity = weight(parts[9][index]) if index < len(parts[9]) else None
                    operation = parts[7][index] if index < len(parts[7]) else ""
                    rows.append(row(kind, url, parts[0][0], product, terminal,
                                    imo=imo.lstrip("0"), duv=values[11] if expected else "",
                                    voyage=values[10], agency=values[6], eta=date(values[4]) if expected else "",
                                    arrival=date(values[4]) if not expected else "",
                                    operation={"EMB": "Embarque", "DESC": "Descarga"}.get(operation, ""),
                                    quantity=quantity, unit="t" if quantity is not None else "",
                                    bulk_liquid=bulk_liquid))
            elif kind == "programados":
                event = normalized(values[7])
                if event not in {"ATRACACAO", "REATRACACAO", "DESATRACACAO"}:
                    continue
                window = " ".join(filter(None, (date(values[0]), values[1])))
                rows.append(row(kind, url, values[4], values[6], values[3], imo=values[5].lstrip("0"),
                                duv=values[9], voyage=values[8], eta=date(values[2]),
                                etb=window if event != "DESATRACACAO" else "",
                                ets=window if event == "DESATRACACAO" else "", event=event))
            elif values[6]:
                link = tr.select_one('a[href*="vessel="]')
                imo = link["href"].split("vessel=")[-1] if link else ""
                for operation, idx in (("Descarga", 7), ("Embarque", 8)):
                    quantity = weight(values[idx])
                    if quantity:
                        rows.append(row(kind, url, values[1], values[6], values[0], imo=imo.lstrip("0"),
                                        operation=operation, handled_quantity=quantity))
    return rows


def voyage(value):
    match = re.fullmatch(r"(\d+)(?:-[\d-]*)?[ /]+(\d{4})", value)
    return match.groups() if match else None


def reconcile(feeds, today):
    rows = list(feeds["esperados"])
    schedule = [item for item in feeds["programados"] if (item["etb"] or item["ets"])[:10] >= today]
    for item in [*schedule, *feeds["fundeados"], *feeds["atracados"]]:
        candidates = [
            record for record in rows
            if normalized(record["product"]) == normalized(item["product"])
            and (not item.get("operation") or not record.get("operation") or item["operation"] == record["operation"])
            and (
                (item.get("duv") and record.get("duv") == item["duv"])
                or (voyage(item.get("voyage", "")) and not item.get("duv")
                    and voyage(item["voyage"]) == voyage(record.get("voyage", ""))
                    and normalized(item["ship"]) == normalized(record["ship"]))
                or (item["status"] == "Atracado" and normalized(item["ship"]) == normalized(record["ship"])
                    and (not item.get("imo") or not record.get("imo") or item["imo"] == record["imo"]))
            )
        ]
        if len(candidates) != 1:
            if item.get("event") != "DESATRACACAO":
                rows.append(item)
            continue
        match = candidates[0]
        match["sources"].extend(item["sources"])
        for key in ("etb", "ets", "arrival", "handled_quantity"):
            if item.get(key):
                match[key] = item[key]
        if item.get("event") != "DESATRACACAO" and RANK[item["status"]] > RANK[match["status"]]:
            match["status"] = item["status"]
            if item["terminal"]:
                match["terminal"] = item["terminal"]
        match["operator"] = item["operator"] or match["operator"]
    for item in rows:
        if item["status"] in {"Esperado", "Atracação programada"}:
            planned = item.get("etb") or item.get("eta")
            item["needs_review"] = bool(planned and planned[:10] < today)
    return sorted(
        (item for item in rows if item.get("bulk_liquid") or item["category"] != "Outros granéis líquidos"),
        key=lambda item: (item.get("eta") or item.get("arrival") or item.get("etb") or "9999", item["ship"]),
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input-dir", type=Path, help="Read previously downloaded APS HTML files")
    parser.add_argument("--output", type=Path, default=Path("banners-20261202/data/santos/current.json"))
    parser.add_argument("--minimum-methanol-tonnes", type=float)
    args = parser.parse_args()
    if args.minimum_methanol_tonnes is not None and not 0 < args.minimum_methanol_tonnes < float("inf"):
        parser.error("O limite de metanol deve ser uma tonelagem positiva")
    feeds = defaultdict(list)
    now = datetime.now(ZoneInfo("America/Sao_Paulo"))
    for kind, slug in PAGES.items():
        url = f"{BASE}{slug}/"
        if args.input_dir:
            html = (args.input_dir / f"{slug}.html").read_bytes()
        else:
            request = Request(url, headers={"User-Agent": "Mozilla/5.0", "Cache-Control": "no-cache"})
            with urlopen(request, timeout=40) as response:
                html = response.read()
        feeds[kind] = parse(html, kind, url)
    if not feeds["esperados"]:
        raise ValueError("APS não retornou a tabela de cargas esperadas; coleta anterior preservada")
    rows = reconcile(feeds, now.date().isoformat())
    schedule_dates = sorted({(item["etb"] or item["ets"])[:10] for item in feeds["programados"]
                             if item["etb"] or item["ets"]})
    payload = {"updated_at": now.isoformat(), "rows": rows, "minimum_methanol_tonnes": args.minimum_methanol_tonnes,
               "last_schedule_date": schedule_dates[-1] if schedule_dates else None,
               "source_counts": {name: len(items) for name, items in feeds.items()}}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    temporary = args.output.with_suffix(".tmp")
    temporary.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(args.output)
    print(f"APS: {payload['source_counts']}; {len(rows)} registros publicados; {payload['updated_at']}")


if __name__ == "__main__":
    main()
