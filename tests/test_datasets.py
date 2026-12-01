import hashlib
from pathlib import Path

import duckdb
import pytest

from data_build.build_datasets import build

OWID_SAMPLE = """country,year,iso_code,population,gdp,co2,co2_per_capita,co2_per_gdp,coal_co2,oil_co2,gas_co2,cement_co2,share_global_co2,cumulative_co2,extra
Bangladesh,2020,BGD,167000000,,90.1,0.54,,1.0,30.0,55.0,4.1,0.26,1500.0,x
World,2020,OWID_WRL,7800000000,,34800,4.46,,14000,11000,7500,1600,100,1700000,x
"""


@pytest.fixture(scope="module")
def built(tmp_path_factory):
    out = tmp_path_factory.mktemp("data")
    csv = out.parent / "owid.csv"
    csv.write_text(OWID_SAMPLE)
    counts = build(out, n_customers=500, n_products=40, n_orders=5000, owid_csv=csv)
    return out, counts


def test_row_counts(built):
    _, counts = built
    assert counts == {"retail_customers": 500, "retail_products": 40, "retail_orders": 5000, "owid_co2": 2}


def test_referential_integrity_and_values(built):
    out, _ = built
    con = duckdb.connect()
    q = lambda s: con.execute(s.replace("{d}", str(out))).fetchone()  # noqa: E731
    assert q("select count(*) from '{d}/retail_orders.parquet' o anti join '{d}/retail_customers.parquet' c using (customer_id)")[0] == 0
    assert q("select count(*) from '{d}/retail_orders.parquet' o anti join '{d}/retail_products.parquet' p using (product_id)")[0] == 0
    lo, hi = q("select min(order_ts)::date, max(order_ts)::date from '{d}/retail_orders.parquet'")
    assert str(lo) >= "2024-01-01" and str(hi) <= "2025-12-31"
    assert q("select bool_and(revenue = round(quantity * unit_price * (1 - discount), 2)) from '{d}/retail_orders.parquet'")[0]
    assert q("select count(distinct status) from '{d}/retail_orders.parquet'")[0] == 3
    # only the selected OWID columns are kept
    cols = [r[0] for r in con.execute(f"describe select * from '{out}/owid_co2.parquet'").fetchall()]
    assert "extra" not in cols and "co2_per_capita" in cols


def test_build_is_deterministic(built, tmp_path):
    out, _ = built
    csv = tmp_path / "owid.csv"
    csv.write_text(OWID_SAMPLE)
    build(tmp_path / "again", n_customers=500, n_products=40, n_orders=5000, owid_csv=csv)
    con = duckdb.connect()
    def digest(d):
        rows = con.execute(f"select * from '{d}/retail_orders.parquet' order by order_id").fetchall()
        return hashlib.sha256(repr(rows).encode()).hexdigest()
    assert digest(out) == digest(tmp_path / "again")


def test_metadata_file(built):
    import json
    out, _ = built
    meta = json.loads((Path(out) / "datasets.json").read_text())
    assert {d["name"] for d in meta["datasets"]} == {"retail_customers", "retail_products", "retail_orders", "owid_co2"}
    assert all(d["columns"] for d in meta["datasets"])
