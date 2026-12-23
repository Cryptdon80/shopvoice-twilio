import { receiptText } from "./orders.js";

// WhatsApp receipt delivery state, kept honest by construction.
//
// A receipt is "Prepared, not sent" until all of these are true:
// 1. A Twilio WhatsApp sender is configured on the server:
//    TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_WHATSAPP_FROM
//    in the form whatsapp:+234... (an approved WhatsApp sender number).
// 2. The caller opted in to WhatsApp messages from this shop and the
//    order carries a real E.164 caller number. Masked demo numbers
//    never count.
// 3. The order is confirmed and has items.
// Only then may an owner press send. Dispatch itself lives in
// src/receipt-dispatch.js, behind an injectable external transport.
// Nothing here sends on its own, and no state ever claims sent
// without a Twilio message SID recorded for that exact receipt.

export const WHATSAPP_ENV_KEYS = ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_WHATSAPP_FROM"];

export const RECEIPT_CONSENT_NOTE =
  "WhatsApp receipts need caller opt in first. ShopVoice only sends to a caller who agreed to WhatsApp messages from this shop, on the number they called from. Outside the 24 hour WhatsApp window, Twilio requires an approved template message.";

export function whatsappSenderFrom(env = process.env) {
  const raw = String(env?.TWILIO_WHATSAPP_FROM || "").trim();
  const match = raw.match(/^whatsapp:(\+[1-9]\d{7,14})$/i);
  return match ? `whatsapp:${match[1]}` : null;
}

export function whatsappSenderConfigured(env = process.env) {
  return Boolean(env?.TWILIO_ACCOUNT_SID && env?.TWILIO_AUTH_TOKEN && whatsappSenderFrom(env));
}

export function receiptCallerNumber(order) {
  const raw = String(order?.callerPhone || order?.caller || "").trim();
  return /^\+[1-9]\d{7,14}$/.test(raw) ? raw : null;
}

// Public dispatch summary. It carries status, attempt count and the
// idempotency key hash only. It never carries the caller number, the
// auth token, or a provider error body.
export function receiptDispatchSummary(order) {
  const dispatch = order?.receiptDispatch || {};
  const sent = Boolean(order?.receiptMessageSid && order?.receiptSentAt);
  return {
    status: sent ? "sent" : dispatch.status || "not_attempted",
    label: sent
      ? "Dispatch accepted by Twilio"
      : dispatch.status === "dispatching"
        ? "Dispatch in progress, not sent yet"
        : dispatch.status === "failed_not_sent"
          ? "Last dispatch failed. Not sent."
          : "Dispatch not attempted. Not sent.",
    attempts: Number(dispatch.attempts || 0),
    idempotencyKey: dispatch.idempotencyKey || null,
    lastAttemptAt: dispatch.lastAttemptAt || null,
    messageSid: sent ? order.receiptMessageSid : null,
    retryable: !sent && dispatch.status !== "dispatching",
  };
}

export function whatsappReceiptState(order, env = process.env) {
  const message = receiptText(order || {});
  const configured = whatsappSenderConfigured(env);
  const missing = WHATSAPP_ENV_KEYS.filter((key) => !env?.[key]);
  if (env?.TWILIO_WHATSAPP_FROM && !whatsappSenderFrom(env)) missing.push("TWILIO_WHATSAPP_FROM in whatsapp:+234... form");
  const optedIn = order?.whatsappOptIn === true;
  const to = receiptCallerNumber(order);
  const confirmed = order?.confirmed === true && Array.isArray(order?.items) && order.items.length > 0;
  const dispatch = receiptDispatchSummary(order);

  if (order?.receiptMessageSid && order?.receiptSentAt) {
    return {
      channel: "whatsapp",
      state: "sent",
      label: "Sent on WhatsApp",
      message,
      configured,
      optedIn,
      sendEnabled: false,
      reason: `Twilio accepted this receipt as ${order.receiptMessageSid}. Pressing send again will not dispatch a second copy.`,
      blockers: [],
      dispatch,
      consentNote: RECEIPT_CONSENT_NOTE,
    };
  }

  const blockers = [];
  if (!configured) blockers.push(`Twilio WhatsApp sender is not configured yet (missing ${missing.join(", ")}), so this receipt cannot be sent.`);
  if (!optedIn) blockers.push("Caller WhatsApp opt in is not recorded for this order.");
  if (!to) blockers.push("No real caller number is stored for this order. Masked demo numbers are never messaged.");
  if (!confirmed) blockers.push("Order is not confirmed yet, so there is no final receipt to send.");
  if (dispatch.status === "dispatching") blockers.push("A dispatch for this exact receipt is already in progress. It is not sent yet.");

  const sendEnabled = blockers.length === 0;
  const failed = dispatch.status === "failed_not_sent";
  return {
    channel: "whatsapp",
    state: failed ? "dispatch_failed_not_sent" : sendEnabled ? "ready_to_send" : "prepared_not_sent",
    label: sendEnabled ? "Ready to send, not sent yet" : "Prepared, not sent",
    message,
    configured,
    optedIn,
    sendEnabled,
    reason: sendEnabled
      ? failed
        ? "The last external dispatch failed and nothing was sent. Sender, opt in and confirmed order are ready, so an owner may retry."
        : "Sender configured, caller opted in, order confirmed. An owner still has to press send."
      : blockers.join(" "),
    blockers,
    dispatch,
    consentNote: RECEIPT_CONSENT_NOTE,
  };
}
