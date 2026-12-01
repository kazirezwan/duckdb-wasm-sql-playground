// Small pure helpers shared by the playground UI (tested with node --test).

/** Render any DuckDB/Arrow value for display. */
export function formatValue(v) {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "number") return Number.isInteger(v) ? v.toString() : (+v.toPrecision(10)).toString();
  if (v instanceof Date) return v.toISOString().replace("T", " ").replace(/\.000Z$/, "").replace(/ 00:00:00$/, "");
  if (typeof v === "object") return JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));
  return String(v);
}

/** RFC 4180 CSV. */
export function toCSV(columns, rows) {
  const cell = (v) => {
    if (v === null || v === undefined) return "";
    const s = formatValue(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.map(cell).join(","), ...rows.map((r) => r.map(cell).join(","))].join("\r\n") + "\r\n";
}

export function formatBytes(n) {
  const u = ["B", "KB", "MB", "GB"]; let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i ? 1 : 0)} ${u[i]}`;
}

/** Query history persisted in localStorage when available; falls back to memory. */
export function historyStore(storage, key = "sql-history", limit = 30) {
  let mem = [];
  const read = () => { try { return JSON.parse(storage?.getItem(key) || "[]"); } catch { return mem; } };
  const write = (list) => { mem = list; try { storage?.setItem(key, JSON.stringify(list)); } catch { /* private mode */ } };
  return {
    list: read,
    add(sql) {
      const q = sql.trim(); if (!q) return read();
      const list = [q, ...read().filter((x) => x !== q)].slice(0, limit);
      write(list); return list;
    },
    clear() { write([]); },
  };
}
