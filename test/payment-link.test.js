import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  PAYMENT_LINK_PLACEHOLDER,
  paymentLinkFallbackState,
  paymentLinkIdempotencyKey,
  paymentLinkTemplate,
} from "../src/payment-link.js";

const root = new URL("../", import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, root), "utf8");

const confirmedOrder = {
  id: "SV-1042",
  tenantId: "demo",
  items: [
    { id: "jollof", name: "Jollof rice and chicken", qty: 2, price: 3500, total: 7000 },
    { id: "zobo", name: "Cold zobo", qty: 1, price: 800, total: 800 },
  ],
  total: 7800,
  confirmed: true,
  whatsappOptIn: false,
};

test("payment link fallback is prepared, not sent, with no real link by default", () => {
  const state = paymentLinkFallbackState(confirmedOrder, {});
  assert.equal(state.state, "prepared_not_sent");
  assert.equal(state.label, "Payment link prepared, not sent");
  assert.equal(state.sent, false);
  assert.equal(state.sendEnabled, false);
  assert.equal(state.link, null);
  assert.equal(state.linkIsPlaceholder, true);
  assert.equal(state.providerConfigured, false);
  assert.equal(state.amountNaira, 7800);
  assert.equal(state.amountKobo, 780000);
  assert.equal(state.currency, "NGN");
  assert.match(state.message, /Pay ₦7,800 here: \[payment link not created yet\]/);
  assert.doesNotMatch(state.message, /https?:\/\//);
  assert.match(state.message, /pay at the counter when you collect\. Quote your order number\./);
  assert.match(state.reason, /No payment provider is configured yet/);
  assert.match(state.reason, /opt in .* is not recorded/);
  assert.match(state.reason, /No payment link dispatch is wired yet/);
  assert.match(state.fallback, /pays at the counter/);
  assert.equal(PAYMENT_LINK_PLACEHOLDER, "[payment link not created yet]");
});

test("payment message keeps menu wording: swallow with efo riro, amala in wraps", () => {
  const state = paymentLinkFallbackState({
    id: "SV-2001",
    tenantId: "demo",
    items: [
      { id: "amala", name: "Amala with ewedu", qty: 2, price: 3000, total: 6000 },
      { id: "efo", name: "Swallow with efo riro", qty: 1, price: 3200, total: 3200 },
    ],
    total: 9200,
    confirmed: true,
    whatsappOptIn: true,
  }, {});
  assert.match(state.message, /2 wraps of amala with ewedu: ₦6,000/);
  assert.match(state.message, /^Swallow with efo riro: ₦3,200$/m);
  assert.doesNotMatch(state.message, /one efo riro|1 x Swallow|1 Swallow/i);
  assert.equal(state.amountKobo, 920000);
});

test("unconfirmed order has no final amount to pay", () => {
  const state = paymentLinkFallbackState({ ...confirmedOrder, confirmed: false }, {});
  assert.equal(state.confirmed, false);
  assert.match(state.reason, /Order is not confirmed yet/);
  assert.equal(state.sent, false);
  assert.equal(state.sendEnabled, false);
});

test("configured https template fills the preview link, still not sent", () => {
  const env = { SHOPVOICE_PAYMENT_LINK_TEMPLATE: "https://pay.example.com/checkout/{orderId}?amount={amountKobo}&total={totalNaira}" };
  const state = paymentLinkFallbackState({ ...confirmedOrder, whatsappOptIn: true }, env);
  assert.equal(state.providerConfigured, true);
  assert.equal(state.link, "https://pay.example.com/checkout/SV-1042?amount=780000&total=7800");
  assert.equal(state.linkIsPlaceholder, false);
  assert.match(state.message, /Pay ₦7,800 here: https:\/\/pay\.example\.com\/checkout\/SV-1042/);
  // A template alone never proves creation, dispatch, or payment.
  assert.equal(state.state, "prepared_not_sent");
  assert.equal(state.sent, false);
  assert.equal(state.sendEnabled, false);
  assert.match(state.reason, /No payment link dispatch is wired yet/);
});

test("unsafe payment link templates are refused, not repaired", () => {
  const cases = [
    ["http://pay.example.com/{orderId}", /https/],
    ["https://pay.example.com/checkout", /\{orderId\}/],
    ["https://user:pass@pay.example.com/{orderId}", /credentials/],
    ["https://pay.example.com/{orderId}/{secret}", /Unknown placeholder/],
    ["not a url {orderId}", /not a valid URL/],
  ];
  for (const [template, pattern] of cases) {
    const result = paymentLinkTemplate({ SHOPVOICE_PAYMENT_LINK_TEMPLATE: template });
    assert.equal(result.configured, false, template);
    assert.equal(result.template, null, template);
    assert.match(result.error, pattern, template);
    const state = paymentLinkFallbackState(confirmedOrder, { SHOPVOICE_PAYMENT_LINK_TEMPLATE: template });
    assert.equal(state.link, null, template);
    assert.match(state.reason, /Payment link template is not usable/, template);
  }
});

test("payment idempotency key is stable per tenant order amount message", () => {
  const state = paymentLinkFallbackState(confirmedOrder, {});
  assert.match(state.idempotencyKey, /^paylink-[a-f0-9]{32}$/);
  assert.equal(paymentLinkIdempotencyKey(confirmedOrder, state.message), state.idempotencyKey);
  assert.notEqual(
    paymentLinkIdempotencyKey({ ...confirmedOrder, tenantId: "other" }, state.message),
    state.idempotencyKey
  );
  assert.notEqual(
    paymentLinkIdempotencyKey({ ...confirmedOrder, total: 7900 }, state.message),
    state.idempotencyKey
  );
  assert.doesNotMatch(state.idempotencyKey, /803|2214/);
});

test("counter slip and proof page show prepared payment state with send off", () => {
  const app = read("public/app.js");
  assert.match(app, /Payment link fallback/);
  assert.match(app, /Payment link prepared, not sent/);
  assert.match(app, /payment link not created yet/);
  assert.match(app, /No payment link has been sent for this order/);
  const proof = read("public/proof.html");
  assert.match(proof, /Payment link prepared, not sent/);
  assert.match(proof, /\[payment link not created yet\]/);
  assert.match(proof, /780,000 kobo/);
  assert.match(proof, /no receipt or payment link has been sent/);
  assert.doesNotMatch(proof.replace(/no receipt or payment link has been sent/g, ""), /payment link (was|has been) sent/i);
});
