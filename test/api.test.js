import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { isAllowedOrigin, corsHeaders } from "../src/cors.js";
import { server } from "../src/server.js";

const root = new URL("../", import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, root), "utf8");

test("CORS allows ShopVoice Vercel production, previews and localhost only", () => {
  assert.equal(isAllowedOrigin("https://shopvoice-twilio.vercel.app"), true);
  assert.equal(isAllowedOrigin("https://shopvoice-twilio-git-main-cryptdon80.vercel.app"), true);
  assert.equal(isAllowedOrigin("http://localhost:4173"), true);
  assert.equal(isAllowedOrigin("https://evil.example.com"), false);
  assert.equal(isAllowedOrigin("https://shopvoice-twilio.vercel.app.evil.com"), false);
  assert.equal(isAllowedOrigin(""), false);
  assert.equal(isAllowedOrigin("https://shop.example.com", "https://shop.example.com"), true);
  assert.equal(corsHeaders("https://shopvoice-twilio.vercel.app")["access-control-allow-origin"],
    "https://shopvoice-twilio.vercel.app");
  assert.deepEqual(corsHeaders("https://evil.example.com"), {});
});

test("Vercel rewrites API, health and Twilio paths to Fly", () => {
  const config = JSON.parse(read("vercel.json"));
  const bySource = Object.fromEntries(config.rewrites.map((rule) => [rule.source, rule.destination]));
  assert.equal(bySource["/api/:path*"], "https://shopvoice-twilio.fly.dev/api/:path*");
  assert.equal(bySource["/health"], "https://shopvoice-twilio.fly.dev/health");
  assert.equal(bySource["/twilio/:path*"], "https://shopvoice-twilio.fly.dev/twilio/:path*");
});

test("browser code points at Fly, never bare same origin API, with demo fallback", () => {
  const app = read("public/app.js");
  assert.match(app, /https:\/\/shopvoice-twilio\.fly\.dev/);
  assert.match(app, /window\.ShopVoiceApi/);
  assert.match(app, /demo fallback, live counter unreachable/);
  assert.match(app, /function demoSimulate/);
  assert.doesNotMatch(app, /await fetch\("\/api/);
  assert.doesNotMatch(app, /await fetch\(`\/api/);
  assert.doesNotMatch(app, /could not reach the counter\. Try again, or mark this for callback/);
  const signin = read("public/signin.html");
  assert.doesNotMatch(signin, /await fetch\("\/api/);
  assert.match(signin, /window\.ShopVoiceApi\.fetch\("\/api\/auth\/start"/);
});

test("Fly API answers Vercel preflight and cross origin order simulate", async (t) => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const origin = "https://shopvoice-twilio.vercel.app";

  const preflight = await fetch(`${base}/api/simulate`, {
    method: "OPTIONS",
    headers: {
      origin,
      "access-control-request-method": "POST",
      "access-control-request-headers": "content-type",
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
  assert.match(preflight.headers.get("access-control-allow-methods"), /POST/);

  const blocked = await fetch(`${base}/api/simulate`, {
    method: "OPTIONS",
    headers: { origin: "https://evil.example.com", "access-control-request-method": "POST" },
  });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.headers.get("access-control-allow-origin"), null);

  const simulated = await fetch(`${base}/api/simulate`, {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ text: "Abeg, two jollof and one cold zobo" }),
  });
  assert.equal(simulated.status, 200);
  assert.equal(simulated.headers.get("access-control-allow-origin"), origin);
  const result = await simulated.json();
  assert.equal(result.order.total, 7800);
  assert.equal(result.order.status, "Awaiting confirmation");

  const health = await fetch(`${base}/health`, { headers: { origin } });
  assert.equal(health.headers.get("access-control-allow-origin"), origin);
  assert.equal((await health.json()).ok, true);
});
