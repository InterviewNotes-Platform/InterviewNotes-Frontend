#!/usr/bin/env node
// Loopback HTTP proxy that adds a fixed delay before forwarding each request, so a local run can model the hosted API's
// per-request latency (measured, not assumed: see the evidence matrix). Streams bodies; preserves headers and status.
//   PERF_PROXY_PORT=8011 PERF_PROXY_TARGET=http://127.0.0.1:8010 PERF_PROXY_LATENCY_MS=250 node tests/perf/latency-proxy.mjs
import { createServer, request } from "node:http";

const port = Number(process.env.PERF_PROXY_PORT ?? 8011);
const target = new URL(process.env.PERF_PROXY_TARGET ?? "http://127.0.0.1:8010");
const latency = Number(process.env.PERF_PROXY_LATENCY_MS ?? 0);
const stats = { requests: 0, byPath: {} };

createServer((req, res) => {
   if (req.url === "/__proxy-stats") return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(stats));
   stats.requests += 1;
   const key = `${req.method} ${req.url.replace(/\?.*/, "").replace(/\/me\/prep\/(answers|stories)\/[^/]+/, "/me/prep/$1/:id")}`;
   stats.byPath[key] = (stats.byPath[key] ?? 0) + 1;
   const delay = latency; // a preflight is a network round trip too
   setTimeout(() => {
      const up = request({ host: target.hostname, port: target.port, method: req.method, path: req.url, headers: { "x-preview-token": process.env.PERF_PROXY_PREVIEW_TOKEN || req.headers["x-preview-token"] || "", ...req.headers, host: target.host, ...(req.headers["x-preview-token"] || !process.env.PERF_PROXY_PREVIEW_TOKEN ? {} : { "x-preview-token": process.env.PERF_PROXY_PREVIEW_TOKEN }) } }, (r) => {
         res.writeHead(r.statusCode ?? 502, r.headers);
         r.pipe(res);
      });
      up.on("error", () => res.writeHead(502).end());
      req.pipe(up);
   }, delay);
}).listen(port, "127.0.0.1", () => console.error(`latency-proxy ${port} -> ${target.href} +${latency}ms`));
