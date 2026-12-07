#!/usr/bin/env node
// Local stand-in for Supabase Auth used by tests/perf: `GET /auth/v1/user` answers the user named by the bearer token's
// claims (no verification: the backend verifies tokens itself against its synthetic JWKS). PERF_AUTH_LATENCY_MS adds a
// fixed delay so a run can model the hosted Auth round trip the proxy and the browser client pay. Binds 127.0.0.1 only.
//   PERF_AUTH_PORT=54399 PERF_AUTH_LATENCY_MS=0 node tests/perf/local-auth.mjs
import { createServer } from "node:http";

const port = Number(process.env.PERF_AUTH_PORT ?? 54399);
const latency = Number(process.env.PERF_AUTH_LATENCY_MS ?? 0);
const jwks = process.env.PERF_AUTH_JWKS ? JSON.parse(process.env.PERF_AUTH_JWKS) : null;
let calls = 0;
let jwksCalls = 0;

function claims(req) {
   const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
   try {
      return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
   } catch {
      return null;
   }
}

createServer((req, res) => {
   const path = new URL(req.url, "http://x").pathname;
   const cors = { "access-control-allow-origin": req.headers.origin ?? "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS" };
   if (req.method === "OPTIONS") return res.writeHead(204, cors).end();
   if (path === "/__auth-calls") return res.writeHead(200, { "content-type": "application/json", ...cors }).end(JSON.stringify({ calls, jwksCalls }));
   setTimeout(() => {
      if (path === "/auth/v1/.well-known/jwks.json" && jwks) {
         jwksCalls += 1;
         return res.writeHead(200, { "content-type": "application/json", ...cors }).end(JSON.stringify(jwks));
      }
      if (path === "/auth/v1/user") {
         calls += 1;
         const c = claims(req);
         if (!c?.sub || c.exp * 1000 < Date.now()) return res.writeHead(401, { "content-type": "application/json", ...cors }).end('{"msg":"invalid"}');
         return res.writeHead(200, { "content-type": "application/json", ...cors }).end(JSON.stringify({ id: c.sub, aud: c.aud, role: c.role, email: c.email, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" }));
      }
      if (path === "/auth/v1/logout") return res.writeHead(204, cors).end();
      res.writeHead(404, { "content-type": "application/json", ...cors }).end("{}");
   }, latency);
}).listen(port, "127.0.0.1", () => console.error(`local-auth on ${port} latency=${latency}ms`));
