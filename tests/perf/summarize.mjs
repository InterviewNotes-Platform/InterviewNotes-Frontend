#!/usr/bin/env node
// Summarise browser-perf.mjs output: median and p75 (linear interpolation) per cell, plus the slowest request kinds.
//   node tests/perf/summarize.mjs perf-out/production.json [more.json ...] [--md]
//   node tests/perf/summarize.mjs --compare before.json after.json   (p50 per cell, before -> after, as a Markdown table)
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const md = args.includes("--md");
const compare = args.includes("--compare");
const files = args.filter((a) => !a.startsWith("--"));

export function quantile(values, q) {
   const v = values.filter((x) => typeof x === "number" && Number.isFinite(x)).sort((a, b) => a - b);
   if (!v.length) return null;
   const pos = (v.length - 1) * q;
   const lo = Math.floor(pos);
   return v[lo] + (v[Math.ceil(pos)] - v[lo]) * (pos - lo);
}
const fmt = (x, d = 0) => (x === null || x === undefined ? "—" : Number(x).toFixed(d));
const kb = (x) => (x === null ? "—" : (x / 1024).toFixed(0));

const LOAD = ["ttfb", "fcp", "lcp", "hydrated", "diagram", "load", "tbt", "cls", "apiRequests", "apiWaves", "apiSpan", "authRequests", "requests"];
const NAV = ["urlMs", "contentMs", "rscRequests", "apiRequests", "apiWaves", "authRequests"];

function cellsOf(file) {
   const cells = new Map();
   for (const r of JSON.parse(readFileSync(file, "utf8")).results) {
      if (!r.ok) continue;
      const key = `${r.kind} ${r.name} ${r.profile} ${r.condition ?? ""}`.trim();
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(r);
   }
   return cells;
}

const COMPARE = ["ttfb", "lcp", "hydrated", "contentMs", "readyMs", "editorReadyMs", "keystrokeToStatusMs", "amazonReadyMs", "clickToPreviewMs", "authRequests", "rscRequests", "requests"];
if (compare) {
   const [before, after] = files.map(cellsOf);
   console.log("| cell | metric | before p50 | after p50 | change |\n|---|---|---|---|---|");
   for (const [key, rs] of before) {
      const as = after.get(key);
      if (!as) continue;
      for (const m of COMPARE) {
         const b = quantile(rs.map((r) => r[m]), 0.5);
         const a = quantile(as.map((r) => r[m]), 0.5);
         if (b === null || a === null) continue;
         console.log(`| ${key} | ${m} | ${fmt(b)} | ${fmt(a)} | ${a - b >= 0 ? "+" : ""}${fmt(a - b)}${b ? ` (${(((a - b) / b) * 100).toFixed(0)}%)` : ""} |`);
      }
   }
   process.exit(0);
}

for (const file of files) {
   const { meta, results } = JSON.parse(readFileSync(file, "utf8"));
   const cells = new Map();
   for (const r of results) {
      const key = `${r.kind}|${r.name}|${r.profile}|${r.condition ?? ""}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(r);
   }
   console.log(`\n## ${meta.target} — ${meta.base} — ${meta.startedAt} (runs ${meta.runs}, Chromium ${meta.chromium})\n`);
   const rowsOut = [];
   for (const [key, rs] of cells) {
      const ok = rs.filter((r) => r.ok);
      const [kind, name, profile, condition] = key.split("|");
      const metrics = kind === "load" ? LOAD : kind === "nav" ? NAV : Object.keys(ok[0] ?? {}).filter((k) => k.endsWith("Ms"));
      const b = (k) => quantile(ok.map((r) => r.bytes?.[k] ?? 0), 0.5);
      const flight = quantile(ok.map((r) => r.flightChars ?? null), 0.5);
      rowsOut.push([`${kind} ${name} ${profile} ${condition}`.trim(), `${ok.length}/${rs.length}`, ...metrics.map((m) => `${m}=${fmt(quantile(ok.map((r) => r[m]), 0.5), m === "cls" ? 3 : 0)}/${fmt(quantile(ok.map((r) => r[m]), 0.75), m === "cls" ? 3 : 0)}`), `html=${kb(b("document"))}`, `flight=${kb(flight)}`, `rsc=${kb(b("rsc"))}`, `js=${kb(b("js"))}`, `css=${kb(b("css"))}`, `font=${kb(b("font"))}`]);
      const errs = rs.filter((r) => !r.ok).map((r) => r.error);
      if (errs.length) rowsOut.push([`  errors: ${errs.slice(0, 2).join(" | ")}`]);
   }
   if (md) {
      console.log(`| ${["cell", "n", "metrics (p50/p75 ms unless named)", "bytes (KB, transfer; flight=inline RSC chars)"].join(" | ")} |\n|---|---|---|---|`);
      for (const r of rowsOut) console.log(`| ${r[0]} | ${r[1] ?? ""} | ${r.slice(2, -6).join(", ")} | ${r.slice(-6).join(", ")} |`);
   } else for (const r of rowsOut) console.log(r.join("  "));
}
