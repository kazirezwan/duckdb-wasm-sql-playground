import * as duckdb from "@duckdb/duckdb-wasm";
import { formatValue, toCSV, formatBytes, historyStore } from "../src/util.js";
import { EXAMPLES } from "./examples.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
let storage = null; try { storage = window.localStorage; } catch { /* blocked */ }
const history = historyStore(storage);
let conn, last = null;

EXAMPLES.forEach((e, i) => $("examples").append(new Option(e.title, i)));
$("examples").onchange = (e) => { if (e.target.value !== "") { $("sql").value = EXAMPLES[+e.target.value].sql; run(); } };
$("sql").value = EXAMPLES[0].sql;

async function init() {
  const t0 = performance.now();
  const base = new URL("duckdb/", location.href).href;
  const bundle = await duckdb.selectBundle({
    mvp: { mainModule: base + "duckdb-mvp.wasm", mainWorker: base + "duckdb-browser-mvp.worker.js" },
    eh: { mainModule: base + "duckdb-eh.wasm", mainWorker: base + "duckdb-browser-eh.worker.js" },
  });
  const worker = new Worker(bundle.mainWorker);
  const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
  conn = await db.connect();
  const meta = await fetch("data/datasets.json").then((r) => r.json());
  let mode = "Parquet";
  try {
    await loadTables(db, meta.datasets, "parquet");
  } catch (e) {
    // DuckDB-WASM downloads its Parquet reader from extensions.duckdb.org; some networks block it.
    console.warn("Parquet reader unavailable, falling back to CSV:", e.message);
    mode = "CSV (Parquet extension could not be downloaded on this network)";
    await loadTables(db, meta.datasets, "csv");
  }
  const version = (await conn.query("select version() as v")).toArray()[0].v;
  $("status").innerHTML = `DuckDB <b>${esc(version)}</b> (${bundle.mainModule.includes("-eh") ? "exception-handling" : "MVP"} build) ready in ${Math.round(performance.now() - t0)} ms · ${meta.datasets.length} tables, ${formatBytes(meta.datasets.reduce((s, d) => s + d.bytes, 0))} of data loaded into the tab · format: ${mode}.`;
  $("datasets").innerHTML = meta.datasets.map((d) => `<div class="ds"><b data-t="${d.name}">${d.name}</b> <span class="muted">${d.rows.toLocaleString()} rows</span><div class="muted">${esc(d.description)}</div><ul>${d.columns.map((c) => `<li>${esc(c.name)} <span>${esc(c.type.toLowerCase())}</span></li>`).join("")}</ul></div>`).join("");
  $("datasets").onclick = (e) => { const t = e.target.dataset.t; if (t) { $("sql").value = `select * from ${t} limit 100;`; run(); } };
  for (const b of ["run", "explain"]) $(b).disabled = false;
  renderHistory();
  await run();
}

// Arrow hands back dates/timestamps as epoch milliseconds and decimals as unscaled big integers.
function converterFor(field) {
  const t = String(field.type);
  if (/^(Timestamp|Date)/.test(t)) return (v) => (v == null ? v : new Date(Number(v)));
  const dec = /^Decimal\[\d+e(-?\d+)\]/.exec(t) || (field.type.scale !== undefined && t.startsWith("Decimal") ? [null, -field.type.scale] : null);
  if (dec) { const scale = Math.abs(+dec[1]); return (v) => (v == null ? v : Number(String(v)) / 10 ** scale); }
  return (v) => v;
}

async function loadTables(db, datasets, format) {
  for (const d of datasets) {
    const file = format === "parquet" ? d.file : d.csv_file;
    const buf = new Uint8Array(await fetch(file).then((r) => r.arrayBuffer()));
    await db.registerFileBuffer(`${d.name}.${format}`, buf);
    const reader = format === "parquet" ? `read_parquet('${d.name}.parquet')` : `read_csv('${d.name}.csv', header = true)`;
    await conn.query(`create or replace view ${d.name} as select * from ${reader}`);
  }
}

let runs = 0;
async function run(explain = false) {
  if (!conn) return;
  try { await execute(explain); } finally { document.body.dataset.runs = String(++runs); }
}

async function execute(explain) {
  const sql = $("sql").value.trim().replace(/;\s*$/, "");
  if (!sql) return;
  const t0 = performance.now();
  try {
    const table = await conn.query(explain ? `explain ${sql}` : sql);
    const ms = performance.now() - t0;
    const fields = table.schema.fields;
    const columns = fields.map((f) => f.name);
    const convert = fields.map(converterFor);
    const rows = table.toArray().map((r) => columns.map((c, i) => convert[i](r[c])));
    last = { columns, rows };
    $("csv").disabled = false;
    $("timing").textContent = `${rows.length.toLocaleString()} row(s) in ${ms.toFixed(0)} ms`;
    if (explain) {
      $("results").innerHTML = `<pre>${esc(rows.map((r) => r.at(-1)).join("\n"))}</pre>`;
    } else {
      const shown = rows.slice(0, 500);
      const numeric = columns.map((_, i) => rows.some((r) => typeof r[i] === "number" || typeof r[i] === "bigint"));
      $("results").innerHTML = `<table><thead><tr>${columns.map((c, i) => `<th class="${numeric[i] ? "num" : ""}">${esc(c)}</th>`).join("")}</tr></thead><tbody>${shown.map((r) => `<tr>${r.map((v) => `<td class="${typeof v === "number" || typeof v === "bigint" ? "num" : ""}">${esc(formatValue(v))}</td>`).join("")}</tr>`).join("")}</tbody></table>${rows.length > 500 ? `<p class="muted">Showing 500 of ${rows.length} rows — export CSV for all.</p>` : ""}`;
      history.add($("sql").value); renderHistory();
    }
  } catch (e) {
    $("timing").textContent = "";
    $("results").innerHTML = `<div class="err">${esc(e.message || e)}</div>`;
  }
}

function renderHistory() {
  $("history").innerHTML = history.list().slice(0, 12).map((q, i) => `<li data-i="${i}" title="${esc(q)}">${esc(q.replace(/\s+/g, " ").slice(0, 60))}</li>`).join("") || "<li class='muted'>empty</li>";
}
$("history").onclick = (e) => { const i = e.target.dataset.i; if (i !== undefined) { $("sql").value = history.list()[+i]; run(); } };
$("run").onclick = () => run();
$("explain").onclick = () => run(true);
$("csv").onclick = () => {
  if (!last) return;
  const url = URL.createObjectURL(new Blob([toCSV(last.columns, last.rows)], { type: "text/csv" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: "query-result.csv" });
  a.click(); URL.revokeObjectURL(url);
};
$("sql").addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); run(); } });
init().catch((e) => { $("status").innerHTML = `<span class="err">Could not start DuckDB-WASM: ${esc(e.message || e)}</span>`; });
