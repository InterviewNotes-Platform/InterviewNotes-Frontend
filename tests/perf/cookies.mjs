// A Supabase SSR session cookie for a local synthetic identity, for PERF_COOKIES: node tests/perf/cookies.mjs <jwt-file> <origin>
import { readFileSync } from "node:fs";
const [file, origin = "http://127.0.0.1:3100", authUrl = process.env.PERF_AUTH ?? "http://127.0.0.1:54399"] = process.argv.slice(2);
const access_token = readFileSync(file, "utf8").trim();
const c = JSON.parse(Buffer.from(access_token.split(".")[1], "base64url").toString("utf8"));
const session = { access_token, refresh_token: "local-perf", token_type: "bearer", expires_in: c.exp - c.iat, expires_at: c.exp, user: { id: c.sub, aud: c.aud, role: c.role, email: c.email, app_metadata: {}, user_metadata: {} } };
const name = `sb-${new URL(authUrl).hostname.split(".")[0]}-auth-token`;
process.stdout.write(JSON.stringify([{ name, value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`, url: origin }]));
