import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { whatsappReceiptState } from "../src/receipt.js";
import { createReceiptDispatcher, receiptIdempotencyKey } from "../src/receipt-dispatch.js";
import { receiptText } from "../src/orders.js";

const root = new URL("../", import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, root), "utf8");

const env = {
  TWILIO_ACCOUNT_SID: "ACtest",
  TWILIO_AUTH_TOKEN: "test-token-not-real",
  TWILIO_WHATSAPP_FROM: "whatsapp:+2348000000000",
};

function readyOrder(overrides = {}) {
  return {
    id: "SV-9001",
    tenantId: "shop-test",
    caller: "+234 803 ••• 2214",
    callerPhone: "+2348031232214",
    whatsappOptIn: true,
    confirmed: true,
    items: [
      { id: "amala", name: "Amala with ewedu", qty: 2, price: 3000, total: 6000 },
      { id: "efo", name: "Swallow with efo riro", qty: 1, price: 3200, total: 3200 },
    ],
    total: 9200,
    ...overrides,
  };
}

test("receipt wording never counts swallow with efo riro", () => {
  const text = receiptText(readyOrder());
  assert.match(text, /2 wraps of amala with ewedu: ₦6,000/);
  assert.match(text, /^Swallow with efo riro: ₦3,200$/m);
  assert.doesNotMatch(text, /one efo riro|1 x Swallow|1 Swallow/i);
  const forTwo = receiptText(readyOrder({
    items: [{ id: "efo", name: "Swallow with efo riro", qty: 2, price: 3200, total: 6400 }],
    total: 6400,
  }));
  assert.match(forTwo, /Swallow with efo riro for 2: ₦6,400/);
});

test("dispatch refuses before any external call when not ready", async () => {
  let calls = 0;
  const dispatcher = createReceiptDispatcher({
    transport: async () => { calls += 1; return { messageSid: "SMshouldnot" }; },
  });
  const order = readyOrder({ whatsappOptIn: false });
  const result = await dispatcher.dispatch(order, { env });
  assert.equal(calls, 0);
  assert.equal(result.ok, false);
  assert.equal(result.sent, false);
  assert.equal(result.label, "Prepared, not sent");
  assert.equal(result.dispatch.status, "not_attempted");
  assert.equal(order.receiptMessageSid, undefined);
});

test("concurrent and repeat presses dispatch the exact receipt once", async () => {
  let calls = 0;
  const seen = [];
  const dispatcher = createReceiptDispatcher({
    transport: async (input) => {
      calls += 1;
      seen.push(input);
      await new Promise((resolve) => setTimeout(resolve, 20));
      return { messageSid: "SMdispatch1" };
    },
  });
  const order = readyOrder();
  const [first, second] = await Promise.all([
    dispatcher.dispatch(order, { env }),
    dispatcher.dispatch(order, { env }),
  ]);
  assert.equal(calls, 1);
  assert.equal(first.sent, true);
  assert.equal(second.sent, true);
  assert.equal(second.coalesced, true);
  assert.equal(seen[0].message, receiptText(order));
  assert.match(seen[0].idempotencyKey, /^receipt-[a-f0-9]{32}$/);
  assert.equal(order.receiptDispatch.attempts, 1);

  const repeat = await dispatcher.dispatch(order, { env });
  assert.equal(calls, 1);
  assert.equal(repeat.alreadySent, true);
  assert.equal(repeat.messageSid, "SMdispatch1");
  assert.match(repeat.reason, /will not dispatch a second copy|accepted this receipt/);
  const state = whatsappReceiptState(order, env);
  assert.equal(state.state, "sent");
  assert.equal(state.dispatch.status, "sent");
  assert.equal(state.dispatch.attempts, 1);
});

test("failure and missing SID stay Prepared, not sent, then retry can succeed", async () => {
  const order = readyOrder();
  let mode = "throw";
  const dispatcher = createReceiptDispatcher({
    transport: async () => {
      if (mode === "throw") throw new Error("provider body with secrets must not leak");
      if (mode === "nosid") return { messageSid: "" };
      return { messageSid: "SMretry1" };
    },
  });

  const failed = await dispatcher.dispatch(order, { env });
  assert.equal(failed.ok, false);
  assert.equal(failed.sent, false);
  assert.equal(failed.state, "dispatch_failed_not_sent");
  assert.equal(failed.label, "Prepared, not sent");
  assert.doesNotMatch(JSON.stringify(failed), /secrets must not leak|test-token/);
  assert.equal(order.receiptMessageSid, undefined);
  let state = whatsappReceiptState(order, env);
  assert.equal(state.state, "dispatch_failed_not_sent");
  assert.equal(state.label, "Ready to send, not sent yet");
  assert.equal(state.sendEnabled, true);
  assert.equal(state.dispatch.attempts, 1);
  assert.match(state.dispatch.label, /failed\. Not sent/);

  mode = "nosid";
  const noSid = await dispatcher.dispatch(order, { env });
  assert.equal(noSid.sent, false);
  assert.match(noSid.reason, /no message SID/);
  assert.equal(order.receiptDispatch.attempts, 2);

  mode = "ok";
  const retried = await dispatcher.dispatch(order, { env });
  assert.equal(retried.sent, true);
  assert.equal(retried.messageSid, "SMretry1");
  assert.equal(order.receiptDispatch.attempts, 3);
  state = whatsappReceiptState(order, env);
  assert.equal(state.state, "sent");
});

test("idempotency key is stable per tenant order message and changes with message", () => {
  const order = readyOrder();
  const key = receiptIdempotencyKey(order, receiptText(order));
  assert.equal(key, receiptIdempotencyKey({ ...order }, receiptText(order)));
  assert.notEqual(key, receiptIdempotencyKey({ ...order, tenantId: "shop-other" }, receiptText(order)));
  assert.notEqual(key, receiptIdempotencyKey(order, `${receiptText(order)}\nchanged`));
  assert.doesNotMatch(key, /234803|test-token/);
});

test("counter shows external dispatch state without claiming sent", () => {
  const app = read("public/app.js");
  assert.match(app, /External dispatch:/);
  assert.match(app, /Dispatch not attempted\. Not sent\./);
  assert.match(app, /demoItemLabel/);
  assert.doesNotMatch(app, /one efo riro/i);
  assert.match(read("src/receipt-dispatch.js"), /durable\s*\n\/\/ outbox|durable outbox/);
});
