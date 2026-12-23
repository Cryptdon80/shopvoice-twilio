import { createHash } from "node:crypto";
import { money, receiptText } from "./orders.js";

// Payment link fallback, prepared and honest.
//
// A voice call is the wrong place to collect card details, so after a
// caller confirms, the fallback is a payment link message on WhatsApp
// or SMS. That message is only ever prepared here. Nothing in this
// module sends, charges, or creates a provider checkout. There is no
// payment provider wired to ShopVoice yet, so by default there is no
// real link either: the preview shows a plain placeholder where the
// link would go, labelled Prepared, not sent, with send disabled.
//
// If the owner later configures SHOPVOICE_PAYMENT_LINK_TEMPLATE as an
// https URL containing {orderId} (and optionally {amountKobo} or
// {totalNaira}), the preview fills in that exact link. Even then the
// state stays Prepared, not sent, until a real dispatch path exists,
// the caller opted in, and a provider confirms the link was created
// for this order and amount. A template alone never proves payment.

export const PAYMENT_LINK_PLACEHOLDER = "[payment link not created yet]";
export const PAYMENT_LINK_ENV_KEY = "SHOPVOICE_PAYMENT_LINK_TEMPLATE";

const ALLOWED_PLACEHOLDERS = ["orderId", "amountKobo", "totalNaira"];

// A usable template is https, carries no embedded credentials, names
// the order so two orders never share one link, and only uses the
// placeholders above. Anything else is rejected, not repaired.
export function paymentLinkTemplate(env = process.env) {
  const raw = String(env?.[PAYMENT_LINK_ENV_KEY] || "").trim();
  if (!raw) return { configured: false, template: null, error: null };
  const placeholders = [...raw.matchAll(/\{([a-zA-Z]+)\}/g)].map((match) => match[1]);
  const unknown = placeholders.filter((name) => !ALLOWED_PLACEHOLDERS.includes(name));
  if (unknown.length) {
    return { configured: false, template: null, error: `Unknown placeholder {${unknown[0]}}. Allowed: ${ALLOWED_PLACEHOLDERS.map((name) => `{${name}}`).join(", ")}.` };
  }
  if (!placeholders.includes("orderId")) {
    return { configured: false, template: null, error: "Template must contain {orderId} so each order gets its own link." };
  }
  let url;
  try {
    url = new URL(raw.replace(/\{[a-zA-Z]+\}/g, "x"));
  } catch {
    return { configured: false, template: null, error: "Template is not a valid URL." };
  }
  if (url.protocol !== "https:") {
    return { configured: false, template: null, error: "Template must be an https URL. Plain http payment links are refused." };
  }
  if (url.username || url.password) {
    return { configured: false, template: null, error: "Template must not carry embedded credentials." };
  }
  return { configured: true, template: raw, error: null };
}

export function paymentLinkForOrder(order, env = process.env) {
  const { configured, template, error } = paymentLinkTemplate(env);
  if (!configured) return { link: null, configured, error };
  const total = Number(order?.total || 0);
  const link = template
    .replaceAll("{orderId}", encodeURIComponent(String(order?.id || "")))
    .replaceAll("{amountKobo}", String(Math.round(total * 100)))
    .replaceAll("{totalNaira}", String(Math.round(total)));
  return { link, configured, error: null };
}

// Stable per tenant, order, amount and exact message, like the receipt
// idempotency key. It never carries the caller number or any secret,
// so a future dispatch outbox can key on it safely.
export function paymentLinkIdempotencyKey(order, message) {
  const material = [order?.tenantId || "demo", order?.id || "", order?.total || 0, message].join("\n");
  return `paylink-${createHash("sha256").update(material).digest("hex").slice(0, 32)}`;
}

export function paymentLinkFallbackState(order, env = process.env) {
  const total = Number(order?.total || 0);
  const confirmed = order?.confirmed === true && Array.isArray(order?.items) && order.items.length > 0 && total > 0;
  const optedIn = order?.whatsappOptIn === true;
  const { link, configured, error } = paymentLinkForOrder(order, env);
  const linkText = link || PAYMENT_LINK_PLACEHOLDER;
  const message = [
    receiptText(order || {}),
    `Pay ₦${money(total)} here: ${linkText}`,
    "If the link does not open, pay at the counter when you collect. Quote your order number.",
  ].join("\n");

  const blockers = [];
  if (!confirmed) blockers.push("Order is not confirmed yet, so there is no final amount to pay.");
  if (!configured) {
    blockers.push(error
      ? `Payment link template is not usable: ${error}`
      : `No payment provider is configured yet (${PAYMENT_LINK_ENV_KEY} is not set), so no real payment link exists for this order.`);
  }
  if (!optedIn) blockers.push("Caller opt in for WhatsApp or SMS messages is not recorded for this order.");
  blockers.push("No payment link dispatch is wired yet. This preview cannot be sent from ShopVoice today.");

  return {
    channel: "whatsapp_or_sms",
    state: "prepared_not_sent",
    label: "Payment link prepared, not sent",
    sent: false,
    sendEnabled: false,
    link,
    linkIsPlaceholder: !link,
    amountNaira: total,
    amountKobo: Math.round(total * 100),
    currency: "NGN",
    providerConfigured: configured,
    optedIn,
    confirmed,
    message,
    reason: blockers.join(" "),
    blockers,
    fallback: "If no link can be sent, the caller pays at the counter on collection and quotes the order number. The kitchen ticket does not wait on a link that was never sent.",
    idempotencyKey: paymentLinkIdempotencyKey(order, message),
    consentNote: "Payment links need caller opt in first, the same as receipts. Card details are never taken on the voice call.",
  };
}
