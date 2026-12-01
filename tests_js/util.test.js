import { test } from "node:test";
import assert from "node:assert/strict";
import { formatValue, toCSV, formatBytes, historyStore } from "../src/util.js";

test("formatValue handles nulls, bigints, floats, dates and objects", () => {
  assert.equal(formatValue(null), "NULL");
  assert.equal(formatValue(12345678901234567890n), "12345678901234567890");
  assert.equal(formatValue(0.1 + 0.2), "0.3");
  assert.equal(formatValue(new Date("2026-12-01T00:00:00Z")), "2026-12-01");
  assert.equal(formatValue({ a: 1n }), '{"a":"1"}');
});

test("toCSV quotes commas, quotes and newlines", () => {
  assert.equal(toCSV(["a", "b"], [[1, 'x,"y"'], [null, "line\nbreak"]]), 'a,b\r\n1,"x,""y"""\r\n,"line\nbreak"\r\n');
});

test("formatBytes", () => {
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(4178943), "4.0 MB");
});

test("history dedupes, caps and survives a broken storage", () => {
  const data = {}; const storage = { getItem: (k) => data[k], setItem: (k, v) => { data[k] = v; } };
  const h = historyStore(storage, "k", 2);
  h.add("select 1"); h.add("select 2"); h.add("select 1"); h.add("select 3");
  assert.deepEqual(h.list(), ["select 3", "select 1"]);
  const broken = historyStore({ getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); } });
  assert.deepEqual(broken.add("select 9"), ["select 9"]);
});
