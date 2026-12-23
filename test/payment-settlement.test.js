import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  SANDBOX_PAID_LABEL,
  SANDBOX_PREPARED_LABEL,
  createPaymentSettlementSandbox,
  preparedSandboxState,
  sandboxReference,
} from "../src/payment-settlement.js";
import { server } from "../src/server.js";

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
};

test("settlement sandbox is prepared, not live, with a stable reference", () => {
  const state = preparedSandboxState(confirmedOrder);
  assert.equal(state.sandbox, true);
  assert.equal(state.live, false);
  assert.equal(state.liveMoneyMoved, false);
  assert.equal(state.state, "PREPARED_SANDBOX");
  assert.equal(state.label, SANDBOX_PREPARED_LABEL);
  assert.equal(state.paid, false);
  assert.equal(state.amountNaira, 7800);
  assert.equal(state.amountKobo, 780000);
  assert.equal(state.currency, "NGN");
  assert.equal(state.webhookPath, "/api/payment/sandbox/webhook");
  assert.match(state.reference, /^SVPAY-SANDBOX-[a-f0-9]{16}$/);
  assert.equal(sandboxReference(confirmedOrder), state.reference);
  assert.notEqual(sandboxReference({ ...confirmedOrder, tenantId: "other" }), state.reference);
  assert.match(state.reason, /No provider is connected/);
  assert.match(state.signatureVerification.liveRequired, /verify the provider webhook signature/);
  const unconfirmed = preparedSandboxState({ ...confirmedOrder, confirmed: false });
  assert.equal(unconfirmed.state, "NOT_READY");
  assert.equal(unconfirmed.paid, false);
});

test("sandbox webhook settles to PAID in sandbox only, exactly once", () => {
  const sandbox = createPaymentSettlementSandbox();
  const prepared = sandbox.prepare(confirmedOrder);
  const payload = {
    sandbox: true, event: "payment.success", eventId: "evt-1",
    reference: prepared.reference, amountKobo: 780000, currency: "NGN",
  };
  const paid = sandbox.handleWebhook(payload);
  assert.equal(paid.ok, true);
  assert.equal(paid.state, "PAID_SANDBOX");
  assert.equal(paid.label, SANDBOX_PAID_LABEL);
  assert.equal(paid.label, "PAID in sandbox only, not live money");
  assert.equal(paid.paid, true);
  assert.equal(paid.paidInSandboxOnly, true);
  assert.equal(paid.live, false);
  assert.equal(paid.liveMoneyMoved, false);
  assert.equal(paid.settlementCount, 1);
  assert.ok(paid.paidAt);

  const duplicate = sandbox.handleWebhook(payload);
  assert.equal(duplicate.ok, true);
  assert.equal(duplicate.replayed, true);
  assert.equal(duplicate.settlementCount, 1);
  const secondEvent = sandbox.handleWebhook({ ...payload, eventId: "evt-2" });
  assert.equal(secondEvent.replayed, true);
  assert.equal(secondEvent.settlementCount, 1);
  assert.equal(sandbox.stateFor(confirmedOrder).state, "PAID_SANDBOX");
});

test("live claims, mismatches and unknown references settle nothing", () => {
  const sandbox = createPaymentSettlementSandbox();
  const prepared = sandbox.prepare(confirmedOrder);
  const base = { event: "payment.success", reference: prepared.reference, amountKobo: 780000, currency: "NGN" };

  const live = sandbox.handleWebhook({ ...base, live: true, eventId: "evt-live" });
  assert.equal(live.ok, false);
  assert.equal(live.status, 400);
  assert.match(live.error, /sandbox only and settles no live money/);
  const undeclared = sandbox.handleWebhook({ ...base, eventId: "evt-plain" });
  assert.equal(undeclared.ok, false);
  const wrongAmount = sandbox.handleWebhook({ ...base, sandbox: true, eventId: "evt-amt", amountKobo: 100 });
  assert.equal(wrongAmount.ok, false);
  assert.equal(wrongAmount.status, 422);
  assert.match(wrongAmount.error, /Amount mismatch/);
  const wrongCurrency = sandbox.handleWebhook({ ...base, sandbox: true, eventId: "evt-cur", currency: "USD" });
  assert.equal(wrongCurrency.ok, false);
  const unknown = sandbox.handleWebhook({ ...base, sandbox: true, eventId: "evt-unk", reference: "SVPAY-SANDBOX-nope" });
  assert.equal(unknown.ok, false);
  assert.equal(unknown.status, 404);
  const unknownEvent = sandbox.handleWebhook({ ...base, sandbox: true, eventId: "evt-ev", event: "payment.maybe" });
  assert.equal(unknownEvent.ok, false);

  const state = sandbox.stateFor(confirmedOrder);
  assert.equal(state.state, "PREPARED_SANDBOX");
  assert.equal(state.paid, false);
  assert.equal(state.settlementCount, 0);
  assert.ok(state.attempts >= 5);
});

test("sandbox failure is recorded and a later success still settles", () => {
  const sandbox = createPaymentSettlementSandbox();
  const prepared = sandbox.prepare(confirmedOrder);
  const failed = sandbox.handleWebhook({
    sandbox: true, event: "charge.failed", eventId: "evt-f1",
    reference: prepared.reference, amountKobo: 780000, currency: "NGN",
  });
  assert.equal(failed.ok, true);
  assert.equal(failed.state, "FAILED_SANDBOX");
  assert.equal(failed.paid, false);
  assert.match(failed.label, /sandbox only, not live money/);
  const paid = sandbox.handleWebhook({
    sandbox: true, event: "charge.success", eventId: "evt-s1",
    reference: prepared.reference, amountKobo: 780000, currency: "NGN",
  });
  assert.equal(paid.state, "PAID_SANDBOX");
  assert.equal(paid.settlementCount, 1);
});

test("counter, proof, readiness and webhook endpoint are wired and tenant scoped", async (t) => {
  const app = read("public/app.js");
  assert.match(app, /Payment settlement sandbox/);
  assert.match(app, /Simulate sandbox webhook/);
  assert.match(app, /PAID in sandbox only, not live money/);
  assert.match(app, /\/api\/payment\/sandbox\/webhook/);
  const proof = read("public/proof.html");
  assert.match(proof, /Payment settlement sandbox, prepared not live/);
  assert.match(proof, /What sandbox PAID does not mean/);
  const readiness = read("public/readiness.html");
  assert.match(readiness, /Status at a glance, updated checklist/);
  assert.match(readiness, /Payment settlement sandbox, then live in that order/);
  assert.match(readiness, /PAID in sandbox only is not live money/);
  assert.match(read("docs/twilio-number-readiness.md"), /## 10\. Payment settlement sandbox/);
  assert.doesNotMatch(read("src/payment-settlement.js"), /—/);
  assert.doesNotMatch(proof + readiness, /—/);

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const demo = await (await fetch(`${base}/api/auth/demo`, {
    method: "POST", headers: { "content-type": "application/json" }, body: "{}",
  })).json();
  const auth = { authorization: `Bearer ${demo.session.token}`, "content-type": "application/json" };
  const orders = await (await fetch(`${base}/api/orders`, { headers: auth })).json();
  const slip = orders.find((order) => order.id === "SV-1042");
  assert.equal(slip.paymentSettlement.sandbox, true);
  assert.equal(slip.paymentSettlement.live, false);
  assert.ok(["PREPARED_SANDBOX", "PAID_SANDBOX"].includes(slip.paymentSettlement.state));
  const reference = slip.paymentSettlement.reference;

  const unauth = await fetch(`${base}/api/payment/sandbox/webhook`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ sandbox: true, event: "payment.success", reference, amountKobo: 780000, currency: "NGN" }),
  });
  assert.equal(unauth.status, 401);

  const liveClaim = await fetch(`${base}/api/payment/sandbox/webhook`, {
    method: "POST", headers: auth,
    body: JSON.stringify({ live: true, event: "payment.success", reference, amountKobo: 780000, currency: "NGN" }),
  });
  assert.equal(liveClaim.status, 400);

  const paidResponse = await fetch(`${base}/api/payment/sandbox/webhook`, {
    method: "POST", headers: auth,
    body: JSON.stringify({ sandbox: true, event: "payment.success", eventId: "sim-test-1", reference, amountKobo: 780000, currency: "NGN" }),
  });
  assert.equal(paidResponse.status, 200);
  const paid = await paidResponse.json();
  assert.equal(paid.state, "PAID_SANDBOX");
  assert.equal(paid.label, "PAID in sandbox only, not live money");
  assert.equal(paid.liveMoneyMoved, false);
  assert.equal(paid.order.paymentSettlement.state, "PAID_SANDBOX");

  const proofManifest = await (await fetch(`${base}/api/proof`)).json();
  assert.equal(proofManifest.honesty.paymentSettlementLive, false);
  assert.equal(proofManifest.honesty.sandboxPaidIsLiveMoney, false);
  assert.equal(proofManifest.paymentSettlementSandbox.state, "PREPARED_SANDBOX");
});
