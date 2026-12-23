import crypto from "node:crypto";
import {
  receiptCallerNumber,
  receiptDispatchSummary,
  whatsappReceiptState,
  whatsappSenderFrom,
} from "./receipt.js";

// External receipt dispatch, separated from the HTTP server.
//
// The server owns tenant authorization. This module owns the one
// external side effect: handing the exact prepared WhatsApp message
// to a transport. The default transport is Twilio. Tests inject a
// mock transport, so no test messages a real person.
//
// Honest state rules:
// - No transport call unless receipt state says sendEnabled.
// - A second press for the same tenant, order and exact message
//   returns the recorded result. It never dispatches twice.
// - Concurrent presses share one in flight dispatch.
// - Transport failure, a non ok provider reply, or a reply with no
//   message SID is failed_not_sent. The receipt stays Prepared, not
//   sent, and an owner may retry.
// - Sent is recorded only with a non empty provider message SID.
//
// Limit, stated plainly: the in flight guard and attempt record live
// in this process and on the in memory order. A restart forgets an
// in flight attempt. A production shop deployment needs a durable
// outbox row keyed by idempotencyKey before dispatch, so a crash
// between provider accept and local record can be reconciled instead
// of risking a duplicate.

export function receiptIdempotencyKey(order, message) {
  const digest = crypto
    .createHash("sha256")
    .update(`${order?.tenantId || "demo-mama-t"}:${order?.id || "unknown"}:${message}`)
    .digest("hex")
    .slice(0, 32);
  return `receipt-${digest}`;
}

// Default external transport: Twilio Messages API. Outside the 24
// hour WhatsApp window, an approved template is required. When
// TWILIO_WHATSAPP_CONTENT_SID is set, the exact receipt text goes as
// its first variable. Inside an open opt in conversation, the plain
// body is the exact message shown in the preview.
export function createTwilioReceiptTransport({ env = process.env, fetchImpl = fetch } = {}) {
  return async function twilioReceiptTransport({ order, message }) {
    const body = new URLSearchParams({
      From: whatsappSenderFrom(env),
      To: `whatsapp:${receiptCallerNumber(order)}`,
    });
    if (env.TWILIO_WHATSAPP_CONTENT_SID) {
      body.set("ContentSid", env.TWILIO_WHATSAPP_CONTENT_SID);
      body.set("ContentVariables", JSON.stringify({ 1: message }));
    } else {
      body.set("Body", message);
    }
    const response = await fetchImpl(
      `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`,
      {
        method: "POST",
        headers: {
          authorization: `Basic ${Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString("base64")}`,
          "content-type": "application/x-www-form-urlencoded",
        },
        body,
      }
    );
    if (!response?.ok) {
      const error = new Error("Twilio did not accept the receipt");
      error.code = "provider_rejected";
      throw error;
    }
    const result = await response.json().catch(() => ({}));
    return { messageSid: typeof result?.sid === "string" ? result.sid.trim() : "" };
  };
}

export function createReceiptDispatcher({ transport } = {}) {
  const inFlight = new Map();

  async function dispatch(order, { env = process.env, fetchImpl = fetch, now = new Date() } = {}) {
    const state = whatsappReceiptState(order, env);
    const idempotencyKey = receiptIdempotencyKey(order, state.message);

    if (state.state === "sent") {
      return {
        ok: true,
        sent: true,
        alreadySent: true,
        state: "sent",
        label: "Sent on WhatsApp",
        reason: state.reason,
        message: state.message,
        messageSid: order.receiptMessageSid,
        dispatch: receiptDispatchSummary(order),
      };
    }

    if (inFlight.has(idempotencyKey)) {
      const shared = await inFlight.get(idempotencyKey);
      return { ...shared, coalesced: true };
    }

    if (!state.sendEnabled) {
      return {
        ok: false,
        sent: false,
        alreadySent: false,
        state: state.state,
        label: state.label,
        reason: state.reason,
        message: state.message,
        dispatch: receiptDispatchSummary(order),
      };
    }

    const attempt = (async () => {
      const prior = order.receiptDispatch || {};
      order.receiptDispatch = {
        status: "dispatching",
        attempts: Number(prior.attempts || 0) + 1,
        idempotencyKey,
        lastAttemptAt: now.toISOString(),
      };
      try {
        const send = transport || createTwilioReceiptTransport({ env, fetchImpl });
        const result = await send({ order, message: state.message, idempotencyKey });
        const messageSid = typeof result?.messageSid === "string" ? result.messageSid.trim() : "";
        if (!messageSid) {
          const error = new Error("Provider reply carried no message SID");
          error.code = "missing_message_sid";
          throw error;
        }
        order.receiptMessageSid = messageSid;
        order.receiptSentAt = now.toISOString();
        order.receiptDispatch = {
          ...order.receiptDispatch,
          status: "sent",
          messageSid,
          sentAt: order.receiptSentAt,
        };
        return {
          ok: true,
          sent: true,
          alreadySent: false,
          state: "sent",
          label: "Sent on WhatsApp",
          reason: `Twilio accepted this receipt as ${messageSid}.`,
          message: state.message,
          messageSid,
          dispatch: receiptDispatchSummary(order),
        };
      } catch (error) {
        // Sanitized on purpose. Provider bodies can echo request data,
        // so only the failure class is kept, never the raw reply.
        order.receiptDispatch = {
          ...order.receiptDispatch,
          status: "failed_not_sent",
          failureCode: error?.code || "transport_failed",
        };
        return {
          ok: false,
          sent: false,
          alreadySent: false,
          state: "dispatch_failed_not_sent",
          label: "Prepared, not sent",
          reason:
            error?.code === "missing_message_sid"
              ? "The provider reply carried no message SID, so this receipt is not claimed sent. An owner may retry."
              : "External dispatch failed. This receipt has not been sent. An owner may retry.",
          message: state.message,
          dispatch: receiptDispatchSummary(order),
        };
      } finally {
        inFlight.delete(idempotencyKey);
      }
    })();

    inFlight.set(idempotencyKey, attempt);
    return attempt;
  }

  return { dispatch, inFlightCount: () => inFlight.size };
}

// One shot helper kept for callers that do not hold a dispatcher.
// The server holds a shared dispatcher so concurrent owner presses
// coalesce. Duplicate sent presses are stopped by the order record
// either way.
export async function sendWhatsAppReceipt(order, options = {}) {
  return createReceiptDispatcher({ transport: options.transport }).dispatch(order, options);
}
