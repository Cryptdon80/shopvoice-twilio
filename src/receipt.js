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
// Only then may an owner press send. Nothing here sends on its own,
// and no state ever claims sent without a Twilio message SID.

export const WHATSAPP_ENV_KEYS = ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_WHATSAPP_FROM"];

export const RECEIPT_CONSENT_NOTE =
  "WhatsApp receipts need caller opt in first. ShopVoice only sends to a caller who agreed to WhatsApp messages from this shop, on the number they called from. Outside the 24 hour WhatsApp window, Twilio requires an approved template message.";

function senderFrom(env) {
  const raw = String(env?.TWILIO_WHATSAPP_FROM || "").trim();
  const match = raw.match(/^whatsapp:(\+[1-9]\d{7,14})$/i);
  return match ? `whatsapp:${match[1]}` : null;
}

export function whatsappSenderConfigured(env = process.env) {
  return Boolean(env?.TWILIO_ACCOUNT_SID && env?.TWILIO_AUTH_TOKEN && senderFrom(env));
}

function callerNumber(order) {
  const raw = String(order?.callerPhone || order?.caller || "").trim();
  return /^\+[1-9]\d{7,14}$/.test(raw) ? raw : null;
}

export function whatsappReceiptState(order, env = process.env) {
  const message = receiptText(order || {});
  const configured = whatsappSenderConfigured(env);
  const missing = WHATSAPP_ENV_KEYS.filter((key) => !env?.[key]);
  if (env?.TWILIO_WHATSAPP_FROM && !senderFrom(env)) missing.push("TWILIO_WHATSAPP_FROM in whatsapp:+234... form");
  const optedIn = order?.whatsappOptIn === true;
  const to = callerNumber(order);
  const confirmed = order?.confirmed === true && Array.isArray(order?.items) && order.items.length > 0;

  if (order?.receiptMessageSid && order?.receiptSentAt) {
    return {
      channel: "whatsapp",
      state: "sent",
      label: "Sent on WhatsApp",
      message,
      configured,
      optedIn,
      sendEnabled: false,
      reason: `Twilio accepted this receipt as ${order.receiptMessageSid}.`,
      consentNote: RECEIPT_CONSENT_NOTE,
    };
  }

  const blockers = [];
  if (!configured) blockers.push(`Twilio WhatsApp sender is not configured yet (missing ${missing.join(", ")}), so this receipt cannot be sent.`);
  if (!optedIn) blockers.push("Caller WhatsApp opt in is not recorded for this order.");
  if (!to) blockers.push("No real caller number is stored for this order. Masked demo numbers are never messaged.");
  if (!confirmed) blockers.push("Order is not confirmed yet, so there is no final receipt to send.");

  const sendEnabled = blockers.length === 0;
  return {
    channel: "whatsapp",
    state: sendEnabled ? "ready_to_send" : "prepared_not_sent",
    label: sendEnabled ? "Ready to send, not sent yet" : "Prepared, not sent",
    message,
    configured,
    optedIn,
    sendEnabled,
    reason: sendEnabled
      ? "Sender configured, caller opted in, order confirmed. An owner still has to press send."
      : blockers.join(" "),
    blockers,
    consentNote: RECEIPT_CONSENT_NOTE,
  };
}

// Explicit owner triggered send. Refuses, without any network call,
// unless whatsappReceiptState says sendEnabled. fetchImpl is injectable
// so tests prove the request shape with a mock and never message anyone.
export async function sendWhatsAppReceipt(order, { env = process.env, fetchImpl = fetch } = {}) {
  const state = whatsappReceiptState(order, env);
  if (!state.sendEnabled) {
    return { ok: false, sent: false, state: state.state, label: state.label, reason: state.reason, message: state.message };
  }
  const to = `whatsapp:${callerNumber(order)}`;
  const body = new URLSearchParams({ From: senderFrom(env), To: to });
  // Business initiated WhatsApp outside the 24 hour window needs an
  // approved template. When TWILIO_WHATSAPP_CONTENT_SID is set, send the
  // template with the exact receipt text as its first variable. Inside
  // an open opt in conversation, the plain body is the exact message
  // shown in the preview.
  if (env.TWILIO_WHATSAPP_CONTENT_SID) {
    body.set("ContentSid", env.TWILIO_WHATSAPP_CONTENT_SID);
    body.set("ContentVariables", JSON.stringify({ 1: state.message }));
  } else {
    body.set("Body", state.message);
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
  if (!response.ok) {
    return { ok: false, sent: false, state: "prepared_not_sent", label: "Prepared, not sent", reason: "Twilio did not accept the receipt. It has not been sent.", message: state.message };
  }
  const result = await response.json();
  return { ok: true, sent: true, state: "sent", label: "Sent on WhatsApp", messageSid: result.sid || null, message: state.message };
}
