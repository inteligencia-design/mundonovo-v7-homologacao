"""Rebuild the Banner 11 palm balance from the public USDA PSD oilseeds archive."""
import csv
import io
import json
from pathlib import Path
import sys
from urllib.request import urlopen
from zipfile import ZipFile

SOURCE = "https://apps.fas.usda.gov/psdonline/downloads/psd_oilseeds_csv.zip"
PRODUCTS = {"Oil, Palm": "palma", "Oil, Palm Kernel": "palmiste"}
FIELDS = {"Production": "production", "Domestic Consumption": "consumption", "Ending Stocks": "stocks"}
archive = Path(sys.argv[1]).read_bytes() if len(sys.argv) > 1 else urlopen(SOURCE, timeout=90).read()
balances = {}
with ZipFile(io.BytesIO(archive)) as zipped, zipped.open("psd_oilseeds.csv") as data:
    for row in csv.DictReader(io.TextIOWrapper(data, encoding="utf-8-sig")):
        product = PRODUCTS.get(row["Commodity_Description"])
        field = FIELDS.get(row["Attribute_Description"])
        if not product or not field or row["Unit_Description"] != "(1000 MT)":
            continue
        year = int(row["Market_Year"])
        country = row["Country_Name"]
        entry = balances.setdefault(year, {}).setdefault(product, {}).setdefault(country, {})
        if field in entry:
            raise ValueError(f"Duplicate {product}/{year}/{country}/{field}")
        entry[field] = float(row["Value"])
        entry["release"] = max(entry.get("release", ""), row["Calendar_Year"] + "-" + row["Month"])
years = sorted(balances)[-3:]
for year in years:
    for product in PRODUCTS.values():
        for country, entry in balances[year][product].items():
            if not all(field in entry for field in FIELDS.values()):
                raise ValueError(f"Incomplete balance for {year}/{product}/{country}")
output = {"source": SOURCE, "unit": "1000 MT", "years": {y: balances[y] for y in years}}
path = Path(__file__).resolve().parents[1] / "data" / "palm-balance.json"
path.write_text(json.dumps(output, ensure_ascii=False, separators=(",", ":")) + "\n")
