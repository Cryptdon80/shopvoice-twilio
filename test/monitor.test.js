import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { acceptRelayEvent, buildRelaySession, truncateAtBargeIn } from "../src/monitor.js";
import { server } from "../src/server.js";

const root = new URL("../", import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, root), "utf8");

test("monitor session is a labelled simulator with real tool numbers", () => {
  const session = buildRelaySession();
  assert.equal(session.simulator, true);
  assert.equal(session.liveNumber, false);
  assert.equal(session.deterministicFallback, true);
  assert.equal(session.keysRequired, 0);
  assert.equal(session.language, "Pidgin");
  assert.equal(session.order.listTotal, 7800);
  assert.equal(session.order.mamaFloor, 7100);
  assert.equal(session.order.offer, 6000);
  assert.equal(session.order.agreedTotal, 7100);
  assert.deepEqual(session.metrics.toolNames, ["menu_price_check", "stock_check", "bargain_floor", "confirm_order"]);
  assert.equal(session.metrics.toolCallCount, 4);
  assert.equal(session.metrics.bargeInCount, 1);
  assert.deepEqual(session.metrics.dtmfDigits, ["1"]);
  assert.ok(session.metrics.ttftMs > 0 && session.metrics.ttftMs < 1000);
  assert.ok(session.metrics.avgLatencyMs > 0);
});

test("barge in truncates the assistant turn at what was heard", () => {
  const cut = truncateAtBargeIn("Total na 7,800 naira. Press 1.", "Total na ");
  assert.equal(cut.truncated, true);
  assert.equal(cut.utteranceUntilInterrupt, "Total na ");
  assert.match(cut.dropped, /7,800/);

  const session = buildRelaySession();
  const interrupt = session.events.find((event) => event.type === "interrupt");
  const assistant = session.events.find((event) => event.type === "assistant.turn");
  assert.equal(interrupt.truncated, true);
  assert.ok(assistant.text.startsWith(interrupt.utteranceUntilInterrupt));
  assert.ok(interrupt.utteranceUntilInterrupt.length < assistant.text.length);
  assert.ok(interrupt.dropped.length > 0);
  assert.equal(assistant.text, interrupt.utteranceUntilInterrupt + interrupt.dropped);
});

test("monitor events run transcript, tools, interrupt, dtmf, confirm in order", () => {
  const types = buildRelaySession().events.map((event) => event.type);
  assert.equal(types[0], "session.start");
  assert.equal(types.at(-1), "session.end");
  const at = (type) => types.indexOf(type);
  assert.ok(at("transcript.caller") < at("tool.call"));
  assert.ok(at("tool.call") < at("assistant.turn"));
  assert.ok(at("assistant.turn") < at("interrupt"));
  assert.ok(at("interrupt") < at("dtmf"));
  assert.ok(at("dtmf") < types.lastIndexOf("tool.call"));
  const confirm = buildRelaySession().events.filter((event) => event.name === "confirm_order").at(-1);
  assert.equal(confirm.result.kitchenActed, false);
  assert.equal(confirm.result.agreedTotal, 7100);
});

test("english phrase is tagged English and still floors the bargain", () => {
  const session = buildRelaySession("Hello, two jollof and one cold zobo, I will pay 6000 last");
  assert.equal(session.language, "English");
  assert.equal(session.order.agreedTotal, 7100);
});

test("mock relay event intake validates types and claims no live call", () => {
  const ok = acceptRelayEvent({ type: "interrupt", utteranceUntilInterrupt: "Total na " });
  assert.equal(ok.ok, true);
  assert.equal(ok.simulator, true);
  assert.equal(ok.liveNumber, false);
  assert.match(ok.note, /No live Twilio call/);
  const bad = acceptRelayEvent({ type: "make.it.live" });
  assert.equal(bad.ok, false);
  const start = acceptRelayEvent({ type: "session.start" });
  assert.equal(start.session.simulator, true);
});

test("monitor page, nav, route and endpoints are wired, hero untouched", async (t) => {
  const page = read("public/monitor.html");
  assert.match(page, /<body data-page="monitor">/);
  assert.match(page, /SIMULATOR/);
  assert.match(page, /no live number/i);
  assert.match(page, /id="monitor-transcript"/);
  assert.match(page, /id="monitor-tools"/);
  assert.match(page, /Barge in/);
  assert.match(page, /Press 1/);
  assert.doesNotMatch(page, /—/);
  assert.doesNotMatch(read("src/monitor.js"), /—/);
  for (const name of ["index", "order", "counter", "report", "menu", "signin", "monitor"]) {
    assert.match(read(`public/${name}.html`), /href="\/monitor"/, `${name} links to monitor`);
  }
  assert.match(read("public/index.html"), /<h1>Mama T is cooking\.<br>The phone keeps ringing\.<\/h1>/);
  const app = read("public/app.js");
  assert.match(app, /startMonitor/);
  assert.match(app, /monitorFallbackSession/);
  assert.match(read("public/style.css"), /\.monitor\{/);
  assert.match(read("public/style.css"), /\.burger\{width:42px;height:42px/);

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;

  const html = await fetch(`${base}/monitor`);
  assert.equal(html.status, 200);
  assert.match(await html.text(), /Live call monitor|Watch the call/);

  const unauth = await fetch(`${base}/api/monitor/session`);
  assert.equal(unauth.status, 401);
  const demo = await (await fetch(`${base}/api/auth/demo`, {
    method: "POST", headers: { "content-type": "application/json" }, body: "{}",
  })).json();
  const auth = { authorization: `Bearer ${demo.session.token}` };
  const session = await (await fetch(`${base}/api/monitor/session`, { headers: auth })).json();
  assert.equal(session.simulator, true);
  assert.equal(session.liveNumber, false);
  assert.equal(session.order.agreedTotal, 7100);

  const simulated = await (await fetch(`${base}/api/monitor/simulate`, {
    method: "POST",
    headers: { ...auth, "content-type": "application/json" },
    body: JSON.stringify({ phrase: "Abeg, two wraps of amala with ewedu, plus swallow with efo riro" }),
  })).json();
  assert.equal(simulated.order.listTotal, 9200);

  const relay = await fetch(`${base}/api/monitor/relay-event`, {
    method: "POST",
    headers: { ...auth, "content-type": "application/json" },
    body: JSON.stringify({ type: "dtmf", digit: "1" }),
  });
  assert.equal(relay.status, 200);
  assert.equal((await relay.json()).accepted, "dtmf");

  const rejected = await fetch(`${base}/api/monitor/relay-event`, {
    method: "POST",
    headers: { ...auth, "content-type": "application/json" },
    body: JSON.stringify({ type: "nope" }),
  });
  assert.equal(rejected.status, 400);
});
