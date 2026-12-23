import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { allergyGuard, groupOrderMerger, missedCallValue, parseOrder } from "../src/orders.js";
test("allergy guard flags groundnut and never promises allergen free", () => {
  const r = allergyGuard("Two jollof. My pikin get groundnut allergy abeg.");
  assert.equal(r.flagged, true); assert.match(r.kitchenFlag, /ALLERGY/);
  assert.match(r.readBack, /no fit promise allergen free/);
  assert.equal(allergyGuard("Two jollof and one zobo").flagged, false);
});
test("group merger makes one ticket with exact shares", () => {
  const r = groupOrderMerger([parseOrder("Two jollof, one cold zobo"), parseOrder("One jollof, one cold zobo")]);
  assert.equal(r.ok, true); assert.equal(r.total, 7800 + 4300);
  assert.equal(r.shares.reduce((a, b) => a + b, 0), r.total);
  assert.match(r.kitchenTicket, /3 x/);
});
test("missed call value is value at risk, not earnings", () => {
  const now = Date.now();
  const r = missedCallValue([
    { caller: "A", status: "missed", total: 7800, at: now - 12 * 60000 },
    { caller: "B", status: "Needs callback", total: 3500, at: now - 4 * 60000 },
  ], now);
  assert.equal(r.waiting, 2); assert.equal(r.valueAtRiskNaira, 11300);
  assert.match(r.note, /not money earned/);
});
test("cycle surfaces wired, menu arrow, honest live claim, no em dash", () => {
  const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  const server = fs.readFileSync(new URL("../src/server.js", import.meta.url), "utf8");
  assert.match(html, /id="cycle-tools"/); assert.match(html, /Allergy guard/);
  assert.match(html, /href="\/#cycle-tools"/); assert.match(html, /No live Twilio number is claimed/);
  assert.match(server, /\/api\/cycle/); assert.doesNotMatch(html, /\u2014/);
});
