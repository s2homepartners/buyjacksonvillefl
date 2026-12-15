#!/usr/bin/env python3
"""Refresh data/market-stats.json from Zillow Research's public CSVs.

Writes that file only, and only after every series downloads and has a
latest value. A failed download leaves the previous file untouched.
If the figures are unchanged, the file is not rewritten.
"""

from __future__ import annotations

import csv
import io
import json
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "market-stats.json"
SOURCE_URL = "https://www.zillow.com/research/data/"
UA = "s2-home-partners-market-stats"

NASSAU = {"region_id": "1251", "name": "Nassau County", "label": "Nassau County"}
JAX = {"region_id": "394714", "name": "Jacksonville, FL", "label": "Jacksonville metro"}

SERIES = {
    "median_list_price": {
        "label": "Median list price",
        "county": "https://files.zillowstatic.com/research/public_csvs/mlp/County_mlp_uc_sfrcondo_sm_month.csv",
        "metro": "https://files.zillowstatic.com/research/public_csvs/mlp/Metro_mlp_uc_sfrcondo_sm_month.csv",
        "kind": "dollars",
        "definition": "Median list price, smooth, all homes, monthly.",
    },
    "days_to_pending": {
        "label": "Days to pending",
        "county": "https://files.zillowstatic.com/research/public_csvs/mean_doz_pending/County_mean_doz_pending_uc_sfrcondo_sm_month.csv",
        "metro": "https://files.zillowstatic.com/research/public_csvs/mean_doz_pending/Metro_mean_doz_pending_uc_sfrcondo_sm_month.csv",
        "kind": "days",
        "definition": "Mean days from list date to pending, smooth, all homes, monthly.",
    },
    "for_sale_inventory": {
        "label": "For-sale inventory",
        "county": "https://files.zillowstatic.com/research/public_csvs/invt_fs/County_invt_fs_uc_sfrcondo_sm_month.csv",
        "metro": "https://files.zillowstatic.com/research/public_csvs/invt_fs/Metro_invt_fs_uc_sfrcondo_sm_month.csv",
        "kind": "count",
        "definition": "Unique listings active at any time in the month, smooth, all homes.",
    },
    "sale_to_list": {
        "label": "Sale to list",
        "county": "https://files.zillowstatic.com/research/public_csvs/median_sale_to_list/County_median_sale_to_list_uc_sfrcondo_sm_month.csv",
        "metro": "https://files.zillowstatic.com/research/public_csvs/median_sale_to_list/Metro_median_sale_to_list_uc_sfrcondo_sm_month.csv",
        "kind": "ratio",
        "definition": "Median sale price divided by list price, smooth, all homes, monthly.",
    },
    "metro_inventory": {
        "label": "For-sale inventory",
        "metro": "https://files.zillowstatic.com/research/public_csvs/invt_fs/Metro_invt_fs_uc_sfrcondo_sm_month.csv",
        "kind": "count",
        "definition": "Jacksonville metro for-sale inventory, used only to derive months of supply.",
        "internal": True,
    },
    "metro_sales": {
        "label": "Homes sold",
        "metro": "https://files.zillowstatic.com/research/public_csvs/sales_count_now/Metro_sales_count_now_uc_sfrcondo_month.csv",
        "kind": "count",
        "definition": "Jacksonville metro homes sold in the month. Zillow does not publish this series for Nassau County.",
        "internal": True,
    },
}

MONTHS = (
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
)


class RefreshError(Exception):
    pass


def fetch(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=120) as response:
            if response.status != 200:
                raise RefreshError(f"{url} returned {response.status}")
            return response.read().decode("utf-8")
    except urllib.error.URLError as exc:
        raise RefreshError(f"Could not download {url}: {exc}") from exc


def latest(row: dict, dates: list[str]) -> tuple[str, float]:
    for date in reversed(dates):
        raw = (row.get(date) or "").strip()
        if raw:
            return date, float(raw)
    raise RefreshError(f"No value for {row.get('RegionName')}")


def find_row(text: str, region_id: str) -> tuple[dict, list[str]]:
    reader = csv.DictReader(io.StringIO(text))
    dates = [name for name in (reader.fieldnames or []) if len(name) == 10 and name[4] == "-"]
    if not dates:
        raise RefreshError("CSV has no month columns")
    for row in reader:
        if row.get("RegionID") == region_id:
            return row, dates
    raise RefreshError(f"Region {region_id} was not in the CSV")


def period_label(iso: str) -> str:
    year, month, _day = iso.split("-")
    return f"{MONTHS[int(month) - 1]} {year}"


def display(kind: str, value: float) -> str:
    if kind == "dollars":
        return f"${value:,.0f}"
    if kind == "days":
        return f"{value:.0f}"
    if kind == "count":
        return f"{value:,.0f}"
    if kind == "ratio":
        return f"{value * 100:.1f}%"
    if kind == "months":
        return f"{value:.1f}"
    raise RefreshError(f"Unknown format {kind}")


def pull(spec: dict, prefer_county: bool) -> dict:
    order = []
    if prefer_county and spec.get("county"):
        order.append((NASSAU, spec["county"]))
    order.append((JAX, spec["metro"]))
    errors = []
    for geo, url in order:
        try:
            row, dates = find_row(fetch(url), geo["region_id"])
            end, value = latest(row, dates)
            return {
                "geography": geo["label"],
                "regionId": geo["region_id"],
                "regionName": row.get("RegionName") or geo["name"],
                "periodEnd": end,
                "period": period_label(end),
                "raw": value,
                "url": url,
            }
        except (RefreshError, ValueError) as exc:
            errors.append(str(exc))
    raise RefreshError("; ".join(errors))


def build() -> dict:
    pulled = {}
    for key, spec in SERIES.items():
        prefer_county = not spec.get("internal")
        got = pull(spec, prefer_county)
        got["label"] = spec["label"]
        got["definition"] = spec["definition"]
        got["kind"] = spec["kind"]
        pulled[key] = got

    inv = pulled["metro_inventory"]
    sales = pulled["metro_sales"]
    if inv["periodEnd"] != sales["periodEnd"]:
        raise RefreshError(
            f"Inventory month {inv['periodEnd']} does not match sales month {sales['periodEnd']}"
        )
    if sales["raw"] <= 0:
        raise RefreshError("Monthly sales were not positive, so months of supply was not calculated")
    months = inv["raw"] / sales["raw"]

    public = []
    for key in ("median_list_price", "days_to_pending", "for_sale_inventory", "sale_to_list"):
        item = pulled[key]
        public.append({
            "id": key,
            "label": item["label"],
            "value": display(item["kind"], item["raw"]),
            "raw": item["raw"],
            "geography": item["geography"],
            "regionId": item["regionId"],
            "regionName": item["regionName"],
            "period": item["period"],
            "periodEnd": item["periodEnd"],
            "definition": item["definition"],
            "url": item["url"],
        })
    public.append({
        "id": "months_of_supply",
        "label": "Months of supply",
        "value": display("months", months),
        "raw": round(months, 4),
        "geography": "Jacksonville metro",
        "regionId": JAX["region_id"],
        "regionName": JAX["name"],
        "period": inv["period"],
        "periodEnd": inv["periodEnd"],
        "definition": "For-sale inventory divided by homes sold in the same month. Zillow does not publish a county sales count, so this uses the Jacksonville metro.",
        "note": "For-sale inventory divided by homes sold that month.",
        "inputs": {
            "inventory": inv["raw"],
            "sales": sales["raw"],
            "inventoryUrl": inv["url"],
            "salesUrl": sales["url"],
        },
    })
    return {
        "source": "Zillow Research",
        "sourceUrl": SOURCE_URL,
        "retrieved": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "stats": public,
    }


def same_figures(previous: dict, current: dict) -> bool:
    def slim(doc: dict) -> list:
        rows = []
        for stat in doc.get("stats") or []:
            rows.append((stat.get("id"), stat.get("value"), stat.get("geography"), stat.get("periodEnd"), stat.get("raw")))
        return rows
    return slim(previous) == slim(current)


def main() -> int:
    try:
        current = build()
    except RefreshError as exc:
        print(f"Zillow refresh failed. Leaving {OUT.name} unchanged. {exc}", file=sys.stderr)
        return 1

    previous = None
    if OUT.exists():
        try:
            previous = json.loads(OUT.read_text())
        except json.JSONDecodeError:
            previous = None
    if previous and same_figures(previous, current):
        print("Market stats unchanged.")
        return 0

    OUT.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(current, indent=2) + "\n"
    temporary = OUT.with_suffix(".json.tmp")
    temporary.write_text(payload)
    temporary.replace(OUT)
    print(f"Wrote {OUT.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
