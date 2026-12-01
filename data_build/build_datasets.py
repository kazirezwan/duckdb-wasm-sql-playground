"""Build the Parquet datasets served with the playground.

* retail_*  : a deterministic synthetic retail star schema generated with DuckDB SQL (hash-based, so every
              build produces identical files).
* owid_co2  : real annual CO2 data from Our World in Data (CC BY 4.0), pinned to a commit.
"""
from __future__ import annotations

import argparse
import json
import urllib.request
from pathlib import Path

import duckdb

OWID_COMMIT = "22d9a01321ddec951b36f2bfc66e05dc6ad50ad8"
OWID_URL = f"https://raw.githubusercontent.com/owid/co2-data/{OWID_COMMIT}/owid-co2-data.csv"

RETAIL_SQL = {
    "retail_customers": """
        select i as customer_id,
               'Customer ' || lpad(i::varchar, 5, '0') as customer_name,
               (['BD','IN','DE','US','GB','JP','BR','NG','CZ','CA'])[1 + h(i, 'country', 10)] as country,
               (['consumer','consumer','consumer','small_business','enterprise'])[1 + h(i, 'seg', 5)] as segment,
               date '2023-01-01' + (h(i, 'signup', 1000))::int as signup_date
        from range(1, {n_customers} + 1) t(i)""",
    "retail_products": """
        select i as product_id,
               (['electronics','grocery','fashion','home','books','sports','beauty','toys'])[1 + h(i, 'cat', 8)] as category,
               'Product ' || i as product_name,
               round(2 + (h(i, 'price', 50000)) / 100.0, 2) as unit_price
        from range(1, {n_products} + 1) t(i)""",
    "retail_orders": """
        with base as (
            select i as order_id,
                   1 + h(i, 'c', {n_customers}) as customer_id,
                   1 + h(i, 'p', {n_products}) as product_id,
                   timestamp '2024-01-01' + to_seconds(h(i, 't', 730 * 86400)) as order_ts,
                   1 + h(i, 'q', 4) as quantity,
                   (h(i, 'd', 4) * 0.05)::double as discount,
                   (['completed','completed','completed','completed','completed','completed','returned','cancelled'])[1 + h(i, 's', 8)] as status
            from range(1, {n_orders} + 1) t(i))
        select b.*, p.unit_price, round(b.quantity * p.unit_price * (1 - b.discount), 2) as revenue
        from base b join retail_products p using (product_id)
        order by order_id""",
}

DESCRIPTIONS = {
    "retail_customers": "Synthetic customers: country, segment, signup date.",
    "retail_products": "Synthetic product catalogue with categories and unit prices.",
    "retail_orders": "Synthetic order lines over 2024-2025 with quantity, discount, status and revenue.",
    "owid_co2": "Our World in Data CO2 dataset (CC BY 4.0): emissions, per-capita, population, GDP by country and year.",
}


def build(out: Path, n_customers=20_000, n_products=400, n_orders=300_000, owid_csv: Path | None = None) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    con = duckdb.connect()
    # deterministic pseudo-random integer in [0, n) derived from a row id and a salt
    con.execute("create macro h(i, salt, n) as (hash(i, salt) % n)::bigint")
    params = {"n_customers": n_customers, "n_products": n_products, "n_orders": n_orders}
    meta = []
    for name in ["retail_customers", "retail_products", "retail_orders"]:
        con.execute(f"create table {name} as {RETAIL_SQL[name].format(**params)}")
    if owid_csv is None:
        owid_csv = out / "_owid.csv"
        urllib.request.urlretrieve(OWID_URL, owid_csv)
    con.execute(f"""create table owid_co2 as
        select country, year, iso_code, population, gdp, co2, co2_per_capita, co2_per_gdp,
               coal_co2, oil_co2, gas_co2, cement_co2, share_global_co2, cumulative_co2
        from read_csv_auto('{owid_csv}')""")
    for name in ["retail_customers", "retail_products", "retail_orders", "owid_co2"]:
        path = out / f"{name}.parquet"
        con.execute(f"copy {name} to '{path}' (format parquet, compression zstd, row_group_size 50000)")
        # CSV twin: used only when the browser cannot download DuckDB's Parquet extension
        con.execute(f"copy {name} to '{out / (name + '.csv')}' (header, delimiter ',')")
        cols = con.execute(f"describe {name}").fetchall()
        meta.append({
            "name": name,
            "file": f"data/{name}.parquet",
            "csv_file": f"data/{name}.csv",
            "rows": con.execute(f"select count(*) from {name}").fetchone()[0],
            "bytes": path.stat().st_size,
            "description": DESCRIPTIONS[name],
            "columns": [{"name": c[0], "type": c[1]} for c in cols],
        })
    if (out / "_owid.csv").exists():
        (out / "_owid.csv").unlink()
    (out / "datasets.json").write_text(json.dumps({"owid_commit": OWID_COMMIT, "datasets": meta}, indent=1))
    return {m["name"]: m["rows"] for m in meta}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="_site/data")
    ap.add_argument("--owid-csv", default=None)
    a = ap.parse_args()
    print(build(Path(a.out), owid_csv=Path(a.owid_csv) if a.owid_csv else None))
