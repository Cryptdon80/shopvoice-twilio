import { createHmac, timingSafeEqual } from "node:crypto";

// Twilio webhook signature validation, ready before the live number.
//
// Twilio signs every webhook request with the account auth token:
// HMAC-SHA1 over the exact webhook URL followed by each POST
// parameter name and value concatenated in sorted name order, base64
// encoded, sent in the X-Twilio-Signature header. This module
// implements that algorithm with no dependency, so the day a number
// is provisioned, enforcement is one env flag, not new code.
//
// Enforcement is opt in on purpose. Today no live number exists and
// the webhook is exercised by synthetic payloads and the simulator,
// which carry no signature. Setting TWILIO_VALIDATE_SIGNATURE=true
// with TWILIO_AUTH_TOKEN set turns enforcement on for every
// POST /twilio/* webhook. A token without the flag means validation
// is ready but not enforced, which the readiness check reports as a
// go live blocker. The flag without a token is a misconfiguration
// and also blocks go live. Neither state is ever called live.

export function computeTwilioSignature(authToken, url, params = {}) {
  const entries = params instanceof URLSearchParams
    ? [...params.entries()]
    : Object.entries(params || {});
  // Twilio parameter names are unique per webhook. If a duplicate ever
  // arrives, the last value wins, matching how the handlers read it.
  const byName = new Map(entries.map(([name, value]) => [String(name), String(value ?? "")]));
  let data = String(url || "");
  for (const name of [...byName.keys()].sort()) {
    data += name + byName.get(name);
  }
  return createHmac("sha1", String(authToken || "")).update(data, "utf8").digest("base64");
}

export function verifyTwilioSignature({ authToken, url, params, signature } = {}) {
  if (!authToken || !url || !signature) return false;
  const expected = Buffer.from(computeTwilioSignature(authToken, url, params), "utf8");
  const provided = Buffer.from(String(signature), "utf8");
  if (expected.length !== provided.length) return false;
  return timingSafeEqual(expected, provided);
}

export function signatureMode(env = process.env) {
  const flag = String(env?.TWILIO_VALIDATE_SIGNATURE || "").trim().toLowerCase();
  const hasToken = Boolean(String(env?.TWILIO_AUTH_TOKEN || "").trim());
  if (flag && flag !== "true" && flag !== "false") {
    return {
      mode: "misconfigured",
      enforced: false,
      detail: "TWILIO_VALIDATE_SIGNATURE must be true or false. Anything else is treated as not enforced and blocks go live.",
    };
  }
  if (flag === "true" && !hasToken) {
    return {
      mode: "misconfigured",
      enforced: false,
      detail: "TWILIO_VALIDATE_SIGNATURE=true but TWILIO_AUTH_TOKEN is not set, so no signature can be verified. Set the token on the API host only, never in code or chat.",
    };
  }
  if (flag === "true" && hasToken) {
    return {
      mode: "enforced",
      enforced: true,
      detail: "Every POST /twilio/* webhook must carry a valid X-Twilio-Signature for the exact configured URL, or it is refused with 403 before any slip is touched.",
    };
  }
  if (hasToken) {
    return {
      mode: "ready_not_enforced",
      enforced: false,
      detail: "Auth token is present and the validator is implemented and tested, but TWILIO_VALIDATE_SIGNATURE is not true, so unsigned webhooks are still accepted. That is fine for synthetic tests and a blocker for a live number.",
    };
  }
  return {
    mode: "off",
    enforced: false,
    detail: "No auth token configured, so signature validation cannot run. The validator is implemented and tested, ready for the token. Unsigned synthetic payloads are accepted today because no live number exists.",
  };
}

// The URL Twilio signed is the exact URL configured in the console,
// so TWILIO_WEBHOOK_BASE_URL should be set to that origin and wins
// over request headers. Without it, the forwarded proto and host are
// used, which is correct behind Fly and most hosts but must match the
// console URL character for character, including https.
export function webhookUrlFor({ pathname, headers = {} } = {}, env = process.env) {
  const configured = String(env?.TWILIO_WEBHOOK_BASE_URL || "").trim().replace(/\/+$/, "");
  if (configured) return configured + pathname;
  const proto = String(headers["x-forwarded-proto"] || "https").split(",")[0].trim() || "https";
  const host = String(headers["x-forwarded-host"] || headers.host || "shopvoice-twilio.fly.dev").split(",")[0].trim();
  return `${proto}://${host}${pathname}`;
}
