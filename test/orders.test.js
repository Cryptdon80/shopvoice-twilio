import test from "node:test";
import assert from "node:assert";
import {
  confirmationReply,
  isConfirmation,
  parseOrder,
  receiptText,
  spokenSummary,
} from "../src/orders.js";

test("Pidgin order is priced and asks for confirmation", () => {
  const order = parseOrder("Abeg, two jollof and one cold zobo");
  assert.equal(order.total, 7800);
  assert.match(spokenSummary(order), /No wahala/);
  assert.match(spokenSummary(order), /press 1/);
});

test("English order", () => {
  assert.equal(parseOrder("two wraps of amala with ewedu, plus swallow with efo riro").total, 9200);
});

test("efo riro is never counted like a bottle", () => {
  const order = parseOrder("Oya, two wraps of amala with ewedu, plus swallow with efo riro");
  assert.equal(order.items.find((item) => item.id === "amala").qty, 2);
  assert.equal(order.items.find((item) => item.id === "efo").qty, 1);
  assert.equal(order.total, 9200);
  const spoken = spokenSummary(order);
  assert.match(spoken, /2 wraps of amala with ewedu/);
  assert.match(spoken, /Swallow with efo riro/);
  assert.doesNotMatch(spoken, /one efo riro|1 Swallow|1 efo/i);
});

test("correction uses the corrected quantity", () => {
  const order = parseOrder("No be two, na three jollof and one fried rice");
  assert.equal(order.items.find((item) => item.id === "jollof").qty, 3);
  assert.equal(order.total, 14000);
});

test("repeated items are combined", () => {
  const order = parseOrder("one zobo and two zobo");
  assert.equal(order.items.length, 1);
  assert.equal(order.items[0].qty, 3);
  assert.equal(order.total, 2400);
});

test("long alias is not counted twice", () => {
  const order = parseOrder("two plates of jollof rice");
  assert.equal(order.items[0].qty, 2);
  assert.equal(order.total, 7000);
});

test("unknown speech is not guessed", () => {
  assert.equal(parseOrder("hello, are you open?").ok, false);
});

test("confirmation accepts voice and keypad", () => {
  assert.equal(isConfirmation("yes, correct"), true);
  assert.equal(isConfirmation("", "1"), true);
  assert.equal(isConfirmation("no, wrong"), false);
  assert.equal(isConfirmation("", "2"), false);
  assert.equal(isConfirmation("maybe"), null);
});

test("receipt and callback reply stay plain", () => {
  const parsed = parseOrder("two wraps of amala with ewedu");
  const order = { id: "SV-2000", ...parsed };
  assert.match(receiptText(order), /Total: ₦6,000/);
  assert.match(confirmationReply(order, false), /callback/);
});

import { applyPivot, buildReply, dailyReport, floorTotal } from "../src/orders.js";

test("truth grounded price claim corrected, menu price used", () => {
  const order = parseOrder("I hear say jollof na 2000, give me one jollof");
  assert.equal(order.total, 3500);
  assert.equal(order.claims[0].menuPrice, 3500);
  assert.match(buildReply(order), /no be 2,000/);
});

test("usual memory demo regular, unknown caller not guessed", () => {
  const usual = parseOrder("Na my usual abeg");
  assert.equal(usual.total, 7800);
  assert.match(buildReply(usual), /6 demo visits/);
  const unknown = parseOrder("Na my usual abeg", { caller: "+234 000 unknown" });
  assert.equal(unknown.ok, false);
  assert.match(buildReply(unknown), /no go guess/);
});

test("bargaining never goes below Mama floor", () => {
  const low = parseOrder("Abeg two jollof and one cold zobo, I go pay 6000 last");
  assert.equal(floorTotal(low.items), 7100);
  assert.equal(low.bargain.accepted, false);
  assert.equal(low.bargain.counter, 7100);
  assert.match(buildReply(low), /no fit go below/);
  const fair = parseOrder("Abeg two jollof and one cold zobo, I go pay 7200");
  assert.equal(fair.bargain.accepted, true);
  assert.equal(fair.bargain.savings, 600);
});

test("keep am reservation locks pickup time", () => {
  const order = parseOrder("Keep am for me, two wraps of amala with ewedu, I go come by 6pm");
  assert.equal(order.reservation.pickupTime, "6pm");
  assert.equal(order.total, 6000);
  assert.match(buildReply(order), /Keep am locked/);
});

test("out of stock pivot waits for yes, no silent swap", () => {
  const parsed = parseOrder("Give me two beans porridge");
  assert.equal(parsed.pivot.out.id, "beans");
  assert.equal(parsed.pivot.substitute.id, "plantain");
  assert.match(buildReply(parsed), /no go just swap/);
  const order = { items: parsed.items, total: parsed.total, pivot: parsed.pivot };
  applyPivot(order);
  assert.equal(order.items[0].id, "plantain");
  assert.equal(order.total, 2400);
});

test("owner daily report speaks money, callbacks, reservations, stock", () => {
  const report = dailyReport([
    { status: "New", total: 7800, items: [{ name: "Jollof rice and chicken", qty: 2 }] },
    { status: "Reserved", total: 6000, items: [{ name: "Amala with ewedu", qty: 2 }] },
    { status: "Needs callback", total: 0, items: [] },
  ]);
  assert.equal(report.revenue, 7800);
  assert.equal(report.reservedValue, 6000);
  assert.match(report.spoken, /Beans porridge don finish/);
  assert.match(report.spoken, /Amala with ewedu remain 3/);
});

import { classifyInterruption, mergeRevision, repromptReply, revisedReply } from "../src/orders.js";

test("confirmation interruption can add an item", () => {
  const order = { items: parseOrder("two jollof and one cold zobo").items, total: 7800, pidgin: true };
  const interruption = classifyInterruption("Wait, add one zobo");
  assert.equal(interruption.type, "revise");
  assert.equal(interruption.additive, true);
  mergeRevision(order, interruption);
  assert.equal(order.total, 8600);
  assert.equal(order.items.find((item) => item.id === "zobo").qty, 2);
  assert.match(revisedReply(order), /I don change am/);
});

test("confirmation correction replaces the order", () => {
  const order = { items: parseOrder("two jollof").items, total: 7000, pidgin: true };
  mergeRevision(order, classifyInterruption("No be two, na three jollof and one fried rice"));
  assert.equal(order.total, 14000);
  assert.equal(order.revisions, 1);
});

test("pause and cancel interruptions are distinct", () => {
  assert.equal(classifyInterruption("Wait, one minute").type, "pause");
  assert.equal(classifyInterruption("Cancel, forget it").type, "cancel");
  assert.equal(classifyInterruption("").type, "silence");
});

test("yes is confirmation, not a revision", () => {
  assert.equal(classifyInterruption("Yes, correct").type, "none");
  assert.equal(isConfirmation("Yes, correct"), true);
});

test("unclear confirmation reprompts once then callbacks", () => {
  assert.match(repromptReply(1), /press 1/);
  assert.match(repromptReply(2), /callback/);
});

test("revision resets confirmation state", () => {
  const order = { items: parseOrder("one wrap of amala with ewedu").items, total: 3000, status: "New", confirmed: true };
  mergeRevision(order, classifyInterruption("Actually, two wraps of amala with ewedu"));
  assert.equal(order.status, "Awaiting confirmation");
  assert.equal(order.confirmed, false);
});

test("revision pivot waits for a fresh yes", () => {
  const order = { items: parseOrder("one jollof").items, total: 3500 };
  mergeRevision(order, classifyInterruption("Change am, two beans porridge"));
  assert.equal(order.pivot.out.id, "beans");
  assert.equal(order.pivotApplied, false);
});

test("english reprompt keeps keypad fallback", () => {
  assert.match(repromptReply(1, false), /press 2/);
});

test("Mama T menu is Nigerian dishes, no suya or meat pie", async () => {
  const { MENU } = await import("../src/orders.js");
  assert.deepEqual(MENU.map((item) => item.id), ["jollof", "friedrice", "whiterice", "amala", "egusi", "efo", "beans", "plantain", "zobo"]);
  assert.equal(parseOrder("one fried rice, one white rice and stew, swallow with egusi").total, 9700);
  assert.equal(parseOrder("two suya and one meat pie").ok, false);
});
