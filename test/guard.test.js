import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  DEMO_TENANT_ID,
  authorizeTenant,
  createSessionStore,
  demoSession,
  googleSession,
  phoneSession,
} from "../src/auth.js";
import { server } from "../src/server.js";

const root = new URL("../", import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, root), "utf8");

test("sessions carry one tenant, demo is read only, owners differ per identity", () => {
  const demo = demoSession(1000);
  assert.equal(demo.tenantId, DEMO_TENANT_ID);
  assert.equal(demo.readOnly, true);
  assert.match(demo.tenantLabel, /read only/);

  const ownerA = phoneSession("+2348031232214", "whatsapp", 1000);
  const ownerB = phoneSession("+2349051180000", "sms", 1000);
  assert.equal(ownerA.role, "owner");
  assert.equal(ownerA.readOnly, false);
  assert.notEqual(ownerA.tenantId, ownerB.tenantId);
  assert.notEqual(ownerA.tenantId, DEMO_TENANT_ID);
  // Same verified identity lands in the same tenant, never a shared one.
  assert.equal(phoneSession("+2348031232214", "sms", 2000).tenantId, ownerA.tenantId);
  assert.notEqual(googleSession({ email: "a@example.com", uid: "uid-a" }, 1000).tenantId, ownerA.tenantId);
});

test("session store resolves only issued unexpired tokens", () => {
  const store = createSessionStore();
  const session = store.issue(demoSession(1000));
  assert.equal(store.resolve(session.token, 2000).tenantId, DEMO_TENANT_ID);
  assert.equal(store.resolve("forged-token", 2000), null);
  assert.equal(store.resolve("", 2000), null);
  assert.equal(store.resolve(session.token, 1000 + 8 * 24 * 60 * 60 * 1000), null);
});

test("guard allow and deny: unauth, demo read, demo write, cross tenant, owner", () => {
  const unauth = authorizeTenant(null);
  assert.equal(unauth.ok, false);
  assert.equal(unauth.status, 401);
  assert.equal(unauth.signInPath, "/signin");
  assert.match(unauth.error, /demo shop/);

  const demo = demoSession(1000);
  assert.equal(authorizeTenant(demo, { action: "read", tenantId: DEMO_TENANT_ID }).ok, true);
  const demoWrite = authorizeTenant(demo, { action: "write", tenantId: DEMO_TENANT_ID });
  assert.equal(demoWrite.ok, false);
  assert.equal(demoWrite.status, 403);
  assert.match(demoWrite.error, /read only/);
  assert.equal(authorizeTenant(demo, { action: "read", tenantId: "shop-other" }).status, 403);

  const owner = phoneSession("+2348031232214", "whatsapp", 1000);
  assert.equal(authorizeTenant(owner, { action: "write", tenantId: owner.tenantId }).ok, true);
  assert.equal(authorizeTenant(owner, { action: "read", tenantId: DEMO_TENANT_ID }).status, 403);
  assert.equal(authorizeTenant({ role: "owner" }, {}).status, 403);
});

test("owner APIs deny unauth, demo reads demo tenant, demo write denied", async (t) => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;

  for (const path of ["/api/orders", "/api/report", "/api/monitor/session"]) {
    const denied = await fetch(`${base}${path}`);
    assert.equal(denied.status, 401, path);
    const body = await denied.json();
    assert.equal(body.signInPath, "/signin");
    assert.match(body.error, /demo/);
  }
  const forged = await fetch(`${base}/api/orders`, { headers: { authorization: "Bearer forged" } });
  assert.equal(forged.status, 401);

  const demo = await (await fetch(`${base}/api/auth/demo`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  })).json();
  assert.equal(demo.session.tenantId, DEMO_TENANT_ID);
  assert.equal(demo.session.readOnly, true);
  const auth = { authorization: `Bearer ${demo.session.token}` };

  const orders = await (await fetch(`${base}/api/orders`, { headers: auth })).json();
  assert.ok(Array.isArray(orders) && orders.length >= 3);
  assert.ok(orders.every((order) => order.tenantId === DEMO_TENANT_ID));
  assert.equal(orders[0].receiptDelivery.label, "Prepared, not sent");
  assert.equal(orders[0].receiptDelivery.sendEnabled, false);
  assert.match(orders[0].receiptDelivery.message, /Total:/);

  const report = await (await fetch(`${base}/api/report`, { headers: auth })).json();
  assert.equal(report.tenantId, DEMO_TENANT_ID);
  assert.equal(report.readOnly, true);

  const monitor = await fetch(`${base}/api/monitor/session`, { headers: auth });
  assert.equal(monitor.status, 200);
  assert.equal((await monitor.json()).liveNumber, false);

  const write = await fetch(`${base}/api/orders/${orders[0].id}/status`, {
    method: "POST",
    headers: { ...auth, "content-type": "application/json" },
    body: JSON.stringify({ status: "Cooking" }),
  });
  assert.equal(write.status, 403);
  assert.match((await write.json()).error, /read only/);

  const receiptSend = await fetch(`${base}/api/orders/${orders[0].id}/receipt/send`, {
    method: "POST",
    headers: { ...auth, "content-type": "application/json" },
    body: "{}",
  });
  assert.equal(receiptSend.status, 403);

  const methods = await (await fetch(`${base}/api/auth/methods`)).json();
  assert.equal(methods.ownerApisRequireSession, true);
  assert.equal(methods.demoReadOnly, true);
  assert.equal(methods.liveTwilioNumber, false);
});

test("protected pages paint guard or tenant banner, hero untouched", () => {
  const app = read("public/app.js");
  assert.match(app, /PROTECTED_PAGES = \["counter", "report", "monitor"\]/);
  assert.match(app, /Sign in to your shop, or try the demo/);
  assert.match(app, /Try demo shop, read only/);
  assert.match(app, /Demo tenant · Mama T Kitchen sample data · read only/);
  assert.match(app, /authorization = `Bearer/);
  for (const page of ["counter", "report", "monitor"]) {
    assert.match(read(`public/${page}.html`), new RegExp(`<body data-page="${page}">`));
  }
  assert.match(read("public/index.html"), /<h1>Mama T is cooking\.<br>The phone keeps ringing\.<\/h1>/);
  assert.match(read("public/style.css"), /body\.guard-locked/);
});

test("readiness docs and page claim no live number and name the dates", async (t) => {
  const doc = read("docs/twilio-number-readiness.md");
  const page = read("public/readiness.html");
  for (const text of [doc, page]) {
    assert.match(text, /no live Twilio number/i);
    assert.match(text, /25 January 2027/);
    assert.match(text, /26 January 2027/);
    assert.match(text, /Conversation Relay/);
    assert.match(text, /Media Streams/);
    assert.match(text, /TWILIO_WHATSAPP_FROM/);
    assert.doesNotMatch(text, /—/);
  }
  assert.match(read("README.md"), /docs\/twilio-number-readiness\.md/);
  assert.match(read("public/monitor.html"), /href="\/readiness"/);

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const html = await fetch(`${base}/readiness`);
  assert.equal(html.status, 200);
  assert.match(await html.text(), /No live number yet|NO LIVE NUMBER YET/);
});
