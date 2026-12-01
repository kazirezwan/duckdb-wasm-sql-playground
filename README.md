# DuckDB-WASM SQL playground

[![CI + Pages](https://github.com/kazirezwan/duckdb-wasm-sql-playground/actions/workflows/ci-pages.yml/badge.svg)](https://github.com/kazirezwan/duckdb-wasm-sql-playground/actions/workflows/ci-pages.yml)

**Live playground:** https://kazirezwan.github.io/duckdb-wasm-sql-playground/

A full analytical SQL engine running **inside the browser tab**. Parquet files are published as static
files on GitHub Pages, DuckDB compiled to WebAssembly is self-hosted next to them, and every query
(window functions, `QUALIFY`, `PIVOT`, `SUMMARIZE`, CTEs) runs on the visitor's machine — no server,
no database bill.

## What's inside

| Table | Rows | Source |
|---|---|---|
| `retail_orders` | 300,000 | deterministic synthetic order lines (2024–2025), built in CI with DuckDB SQL |
| `retail_customers` | 20,000 | synthetic, 10 countries, 3 segments |
| `retail_products` | 400 | synthetic, 8 categories |
| `owid_co2` | 56,269 | [Our World in Data CO2 data](https://github.com/owid/co2-data), CC BY 4.0, pinned commit |

The synthetic data uses a hash-based generator (`hash(row_id, salt) % n`), so every CI build produces
byte-identical tables; a test enforces this, along with referential integrity, value ranges and revenue arithmetic.

## Engineering notes

- **Self-hosted engine.** `npm run build:web` bundles the app with esbuild and copies the DuckDB-WASM
  MVP and exception-handling builds into the site; `selectBundle` picks the best one for the browser.
- **Parquet with a fallback.** DuckDB-WASM downloads its Parquet reader from `extensions.duckdb.org` on first
  use. If a network blocks that host, the app falls back to CSV copies of the same tables and says so in the
  status bar, so the playground still works.
- **Correct types in the UI.** Arrow returns dates/timestamps as epoch milliseconds and decimals as unscaled
  big integers; the UI converts both (there is a "types round-trip" example query to prove it).
- **History** is kept in `localStorage` when available and in memory otherwise; results export to RFC 4180 CSV.

## CI

1. `ruff` + `pytest` for the dataset builder; `node --test` for the UI helpers (CSV escaping, value
   formatting, history store).
2. Build the datasets (including the real OWID download), bundle the site.
3. **End-to-end test in Chromium** (`tests/e2e_playground.py`): open the built site, require the Parquet path to
   load, run every example query, fail on any SQL error.
4. Deploy to GitHub Pages only if all of that passes.

## Run locally

```bash
pip install -r requirements.txt && npm ci
python -m data_build.build_datasets --out _site/data
npm run build:web
python -m http.server -d _site 8000   # open http://localhost:8000
```

MIT licence. DuckDB and DuckDB-WASM are MIT-licensed; OWID data is CC BY 4.0.
