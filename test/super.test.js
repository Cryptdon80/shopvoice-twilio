import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseOrder, buildReply, parseModifiers, splitBill, kitchenEta, callbackQueue, spokenItem } from "../src/orders.js";

test("modifier guard reads kitchen notes back with no price change", () => {
  const p = parseOrder("Two jollof, no pepper, pack separate, one cold zobo");
  assert.equal(p.total, 7800);
  assert.deepEqual(p.modifiers.notes.map((n) => n.id), ["no-pepper", "cold-zobo", "separate-pack"]);
  assert.match(buildReply(p), /Kitchen note: no pepper/);
  assert.equal(parseModifiers("no pepper, extra pepper, one jollof").conflict, true);
});
test("split bill shares add up exactly including remainder", () => {
  const s = splitBill([{ total: 7800 }], 3);
  assert.deepEqual(s.shares, [2600, 2600, 2600]);
  const r = splitBill([{ total: 1000 }], 3);
  assert.equal(r.shares.reduce((a, b) => a + b, 0), 1000);
  assert.match(parseOrder("three jollof and three cold zobo, split for three people").split.note, /adds up/);
});
test("kitchen ETA is a range and rush offers keep am", () => {
  const eta = kitchenEta(parseOrder("four jollof and two fried plantain").items, 6);
  assert.equal(eta.rush, true); assert.ok(eta.etaMinutes[1] > eta.etaMinutes[0]);
  assert.match(eta.action, /keep am/); assert.match(eta.note, /not a live kitchen sensor/);
  assert.equal(kitchenEta([]).ok, false);
});
test("callback queue ranks waiting and value with script", () => {
  const now = Date.now();
  const q = callbackQueue([
    { caller: "A", status: "missed", total: 3500, at: now - 12 * 60000 },
    { caller: "B", status: "Needs callback", total: 7800, at: now - 4 * 60000 },
    { caller: "C", status: "New", total: 99999, at: now - 60000 },
  ], now);
  assert.equal(q.length, 2); assert.equal(q[0].caller, "B"); assert.match(q[0].script, /confirm total before cooking/);
});
test("super surfaces: hero locked, menu clean, efo wording, image, arrows, no live claim", () => {
  const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../public/style.css", import.meta.url), "utf8");
  assert.match(html, /Mama T is cooking\.<br>The phone keeps ringing\./);
  assert.match(html, /id="super"/); assert.match(html, /\/images\/jollof-rice\.jpg/);
  assert.match(html, /menu-arrow/); assert.match(html, /No live Twilio number is claimed/);
  assert.doesNotMatch(html, /suya|meat pie|meat%20pie/i);
  assert.doesNotMatch(html, /\u2014/);
  assert.match(css, /\.supercard/);
  assert.equal(spokenItem({ id: "efo", name: "Swallow with efo riro", qty: 2 }), "Swallow with efo riro for 2");
  assert.ok(fs.statSync(new URL("../public/images/jollof-rice.jpg", import.meta.url)).size > 10000);
});
