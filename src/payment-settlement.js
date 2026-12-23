// Payment settlement sandbox, prepared and honest.
//
// The payment link fallback prepares a message. This module prepares
// the other half: settlement. A confirmed order gets a sandbox
// reference, and a sandbox webhook can move that reference to PAID
// inside the sandbox only. There is no payment provider connected,
// no checkout, no card, no bank movement and no live money anywhere
// in this file. PAID here always reads "PAID in sandbox only, not
// live money", in the API, on the counter slip and on the proof page.
//
// Rules the sandbox already enforces, so the live wiring inherits
// them instead of inventing them later:
// - A webhook must declare itself sandbox. A payload claiming live
//   is refused, because this endpoint can never settle live money.
// - Reference, amount in kobo and currency must match the prepared
//   order exactly. A mismatch settles nothing and is recorded.
// - Success settles once. A duplicate webhook replays the recorded
//   outcome and never settles twice.
// - A failed event is recorded and a later correct success can
//   still settle, the way a retry after a declined attempt would.
// - Signature verification is a live requirement, named here. The
//   sandbox has no provider secret and verifies nothing, which is
//   exactly why it must never accept a live claim.

import { createHash } from "node:crypto";

export const SANDBOX_WEBHOOK_PATH = "/api/payment/sandbox/webhook";
export const SANDBOX_PAID_LABEL = "PAID in sandbox only, not live money";
export const SANDBOX_PREPARED_LABEL = "Payment settlement sandbox prepared, not live";

const SUCCESS_EVENTS = ["payment.success", "charge.success", "payment.settled"];
const FAILURE_EVENTS = ["payment.failed", "charge.failed", "payment.declined"];

// Stable per tenant, order and amount. It carries no caller number
// and no secret, so it is safe to show on the slip and in logs.
export function sandboxReference(order) {
  const material = [order?.tenantId || "demo", order?.id || "", order?.total || 0].join("\n");
  return `SVPAY-SANDBOX-${createHash("sha256").update(material).digest("hex").slice(0, 16)}`;
}

function publicState(record) {
  return {
    sandbox: true,
    live: false,
    provider: "sandbox (no payment provider connected)",
    state: record.state,
    label: record.label,
    paid: record.state === "PAID_SANDBOX",
    paidInSandboxOnly: record.state === "PAID_SANDBOX",
    liveMoneyMoved: false,
    orderId: record.orderId,
    reference: record.reference,
    amountNaira: record.amountNaira,
    amountKobo: record.amountKobo,
    currency: record.currency,
    webhookPath: SANDBOX_WEBHOOK_PATH,
    settlementCount: record.settlementCount,
    attempts: record.attempts,
    lastEvent: record.lastEvent,
    paidAt: record.paidAt,
    reason: record.reason,
    signatureVerification: {
      sandbox: "Not verified. The sandbox has no provider secret, so it refuses any payload that claims to be live.",
      liveRequired: "Before live money, verify the provider webhook signature with the provider secret on the server, reject replays outside a short window, and reconcile reference, amount and currency against the order before marking PAID.",
    },
    nextStep: "Owner connects a payment provider in test mode first, points its webhook at a signature verified live endpoint, proves one test payment end to end, and only then enables live keys. Card and KYC steps are the owner step only.",
  };
}

export function createPaymentSettlementSandbox() {
  const byReference = new Map();

  function prepare(order) {
    const reference = sandboxReference(order);
    const amountNaira = Number(order?.total || 0);
    const confirmed = order?.confirmed === true && Array.isArray(order?.items) && order.items.length > 0 && amountNaira > 0;
    let record = byReference.get(reference);
    if (!record) {
      record = {
        reference,
        orderId: String(order?.id || ""),
        tenantId: order?.tenantId || "demo",
        amountNaira,
        amountKobo: Math.round(amountNaira * 100),
        currency: "NGN",
        state: confirmed ? "PREPARED_SANDBOX" : "NOT_READY",
        label: confirmed ? SANDBOX_PREPARED_LABEL : "Settlement not ready, order not confirmed",
        settlementCount: 0,
        attempts: 0,
        lastEvent: null,
        paidAt: null,
        reason: confirmed
          ? "Sandbox reference prepared for this confirmed order. No provider is connected and no payment link was sent, so nothing can settle outside the sandbox simulator."
          : "Order is not confirmed yet, so there is no final amount to settle.",
        processedEventIds: new Set(),
      };
      byReference.set(reference, record);
    } else if (record.state === "NOT_READY" && confirmed) {
      record.state = "PREPARED_SANDBOX";
      record.label = SANDBOX_PREPARED_LABEL;
      record.reason = "Sandbox reference prepared for this confirmed order. No provider is connected and no payment link was sent, so nothing can settle outside the sandbox simulator.";
    }
    return publicState(record);
  }

  function stateFor(order) {
    return prepare(order);
  }

  // Sandbox webhook intake. Returns { ok, status, ...state } and
  // never throws on a bad payload: a refused webhook is a recorded
  // outcome, not a crash, and it settles nothing.
  function handleWebhook(payload = {}) {
    const reference = String(payload.reference || payload.data?.reference || "");
    const record = byReference.get(reference);
    const refuse = (status, error) => ({
      ok: false,
      status,
      error,
      sandbox: true,
      live: false,
      liveMoneyMoved: false,
      ...(record ? publicState(record) : { reference: reference || null, state: "UNKNOWN_REFERENCE", label: "Unknown sandbox reference, nothing settled" }),
    });

    const declaresSandbox = payload.sandbox === true || payload.mode === "sandbox" || payload.data?.sandbox === true;
    const claimsLive = payload.live === true || payload.mode === "live" || payload.data?.live === true;
    if (claimsLive || !declaresSandbox) {
      if (record) { record.attempts += 1; record.lastEvent = "refused_not_sandbox"; }
      return refuse(400, "Refused. This webhook is sandbox only and settles no live money. Send sandbox: true from the simulator, or wire a signature verified provider endpoint for live payments.");
    }
    if (!record) return refuse(404, "Unknown sandbox reference. Nothing was settled. Prepare the order first so the reference exists.");
    if (record.state === "NOT_READY") {
      record.attempts += 1;
      record.lastEvent = "refused_not_confirmed";
      return refuse(409, "Order is not confirmed yet, so there is no final amount to settle, even in the sandbox.");
    }

    const event = String(payload.event || payload.type || "");
    const eventId = String(payload.eventId || payload.id || `${event}:${reference}`);
    const amountKobo = Number(payload.amountKobo ?? payload.data?.amountKobo ?? payload.amount ?? NaN);
    const currency = String(payload.currency || payload.data?.currency || "NGN").toUpperCase();

    if (record.processedEventIds.has(eventId) && record.state === "PAID_SANDBOX") {
      return { ok: true, status: 200, replayed: true, note: "Duplicate sandbox webhook replayed. Settlement already recorded once, nothing settled twice.", ...publicState(record) };
    }

    record.attempts += 1;
    if (!SUCCESS_EVENTS.includes(event) && !FAILURE_EVENTS.includes(event)) {
      record.lastEvent = "refused_unknown_event";
      return refuse(400, `Unknown sandbox event "${event || "missing"}". Expected one of: ${[...SUCCESS_EVENTS, ...FAILURE_EVENTS].join(", ")}.`);
    }
    if (amountKobo !== record.amountKobo || currency !== record.currency) {
      record.lastEvent = "refused_amount_mismatch";
      return refuse(422, `Amount mismatch. Webhook said ${Number.isFinite(amountKobo) ? amountKobo : "no amount"} kobo ${currency}, prepared order is ${record.amountKobo} kobo ${record.currency}. Nothing was settled.`);
    }
    if (FAILURE_EVENTS.includes(event)) {
      record.processedEventIds.add(eventId);
      record.state = "FAILED_SANDBOX";
      record.label = "Payment failed in sandbox only, not live money";
      record.lastEvent = event;
      record.reason = "Sandbox failure recorded. The order stays unpaid and a later correct sandbox success can still settle it.";
      return { ok: true, status: 200, replayed: false, note: "Sandbox failure recorded. No live money moved.", ...publicState(record) };
    }
    if (record.state === "PAID_SANDBOX") {
      return { ok: true, status: 200, replayed: true, note: "Already PAID in sandbox. This webhook changed nothing and settled nothing twice.", ...publicState(record) };
    }
    record.processedEventIds.add(eventId);
    record.state = "PAID_SANDBOX";
    record.label = SANDBOX_PAID_LABEL;
    record.settlementCount = 1;
    record.lastEvent = event;
    record.paidAt = new Date().toISOString();
    record.reason = "Sandbox webhook matched reference, amount and currency, so the sandbox marked this order PAID. No provider, card or bank was involved and no live money moved.";
    return { ok: true, status: 200, replayed: false, note: "Settled in sandbox only. Not live money.", ...publicState(record) };
  }

  return { prepare, stateFor, handleWebhook };
}

// One shot prepared state for proof manifests, without touching the
// server store, so the proof page never shows a PAID sample.
export function preparedSandboxState(order) {
  return createPaymentSettlementSandbox().prepare(order);
}
