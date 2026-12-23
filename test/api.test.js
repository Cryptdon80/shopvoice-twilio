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
  const headers = corsHeaders("https://shopvoice-twilio.vercel.app");
  assert.equal(headers["access-control-allow-origin"], "https://shopvoice-twilio.vercel.app");
  assert.equal(headers["access-control-allow-credentials"], "true");
  assert.match(headers["access-control-allow-headers"], /authorization/);
  assert.match(headers["access-control-allow-headers"], /content-type/);
  assert.match(headers.vary, /Access-Control-Request-Headers/);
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
  assert.match(app, /credentials: "include"/);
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
  assert.equal(preflight.headers.get("access-control-allow-credentials"), "true");
  assert.match(preflight.headers.get("access-control-allow-methods"), /POST/);
  assert.match(preflight.headers.get("access-control-allow-headers"), /content-type/);

  const blocked = await fetch(`${base}/api/simulate`, {
    method: "OPTIONS",
    headers: { origin: "https://evil.example.com", "access-control-request-method": "POST" },
  });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.headers.get("access-control-allow-origin"), null);
  assert.equal(blocked.headers.get("access-control-allow-credentials"), null);

  const simulated = await fetch(`${base}/api/simulate`, {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ text: "Abeg, two jollof and one cold zobo" }),
  });
  assert.equal(simulated.status, 200);
  assert.equal(simulated.headers.get("access-control-allow-origin"), origin);
  assert.equal(simulated.headers.get("access-control-allow-credentials"), "true");
  const result = await simulated.json();
  assert.equal(result.order.total, 7800);
  assert.equal(result.order.status, "Awaiting confirmation");

  // Regression: confirming from Vercel is a credentialed cross-origin POST
  // to Fly, so its preflight and actual response need the same exact-origin
  // credential headers as simulate.
  const confirmPath = `/api/orders/${encodeURIComponent(result.order.id)}/confirm`;
  const confirmPreflight = await fetch(`${base}${confirmPath}`, {
    method: "OPTIONS",
    headers: {
      origin,
      "access-control-request-method": "POST",
      "access-control-request-headers": "authorization, content-type",
    },
  });
  assert.equal(confirmPreflight.status, 204);
  assert.equal(confirmPreflight.headers.get("access-control-allow-origin"), origin);
  assert.equal(confirmPreflight.headers.get("access-control-allow-credentials"), "true");
  assert.match(confirmPreflight.headers.get("access-control-allow-methods"), /POST/);
  assert.match(confirmPreflight.headers.get("access-control-allow-headers"), /authorization/);
  assert.match(confirmPreflight.headers.get("access-control-allow-headers"), /content-type/);

  const blockedConfirm = await fetch(`${base}${confirmPath}`, {
    method: "OPTIONS",
    headers: {
      origin: "https://evil.example.com",
      "access-control-request-method": "POST",
      "access-control-request-headers": "content-type",
    },
  });
  assert.equal(blockedConfirm.status, 403);
  assert.equal(blockedConfirm.headers.get("access-control-allow-origin"), null);
  assert.equal(blockedConfirm.headers.get("access-control-allow-credentials"), null);

  const confirmed = await fetch(`${base}${confirmPath}`, {
    method: "POST",
    credentials: "include",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ text: "yes", digits: "1" }),
  });
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.headers.get("access-control-allow-origin"), origin);
  assert.equal(confirmed.headers.get("access-control-allow-credentials"), "true");
  const confirmedResult = await confirmed.json();
  assert.equal(confirmedResult.order.id, result.order.id);
  assert.equal(confirmedResult.order.status, "New");
  assert.equal(confirmedResult.order.confirmed, true);
  assert.equal(confirmedResult.needsConfirmation, false);

  const health = await fetch(`${base}/health`, { headers: { origin } });
  assert.equal(health.headers.get("access-control-allow-origin"), origin);
  assert.equal((await health.json()).ok, true);
});

test("inner page headings shrink while home hero stays big and unchanged", () => {
  const css = read("public/style.css");
  const home = read("public/index.html");
  assert.match(home, /<body data-page="home">/);
  assert.match(home, /<h1>Mama T is cooking\.<br>The phone keeps ringing\.<\/h1>/);
  assert.match(css, /body:not\(\[data-page="home"\]\) h1\{font-size:clamp\(34px,4\.2vw,52px\)/);
  assert.match(css, /body:not\(\[data-page="home"\]\) h2\{font-size:clamp\(26px,3\.4vw,36px\)\}/);
  assert.match(css, /body:not\(\[data-page="home"\]\) h1\{font-size:clamp\(32px,9vw,40px\)\}/);
  for (const page of ["order", "counter", "menu", "report", "signin"]) {
    assert.match(read(`public/${page}.html`), new RegExp(`<body data-page="${page}">`));
  }
});

test("signed in indicator replaces Sign in nav after login", async () => {
  const app = read("public/app.js");
  const signin = read("public/signin.html");
  assert.match(app, /paintSignedInNav/);
  assert.match(app, /Signed in/);
  assert.match(app, /Sign out/);
  assert.match(signin, /localStorage\.setItem\("shopvoice_session"/);
});

test("fresh landing opens Home, not Menu or Sign in", () => {
  const home = read("public/index.html");
  assert.match(home, /<body data-page="home">/);
  assert.match(home, /<h1>Mama T is cooking\.<br>The phone keeps ringing\.<\/h1>/);
  assert.match(home, /rel="canonical" href="https:\/\/shopvoice-twilio\.vercel\.app\/"/);
  assert.match(home, /sessionStorage\.setItem\("shopvoice_landed", "1"\)/);
  assert.match(home, /"#menu", "#signin"/);
  for (const page of ["menu", "signin"]) {
    const html = read(`public/${page}.html`);
    assert.match(html, /Fresh shared link lands Home first/);
    assert.match(html, /if \(!landed && !sameSite\) location\.replace\("\/"\)/);
  }
  const app = read("public/app.js");
  assert.match(app, /sessionStorage\.setItem\("shopvoice_landed", "1"\)/);
});
