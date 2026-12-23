import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { whatsappReceiptState, whatsappSenderConfigured } from "../src/receipt.js";
import { sendWhatsAppReceipt } from "../src/receipt-dispatch.js";

const root = new URL("../", import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, root), "utf8");

const order = {
  id: "SV-1042",
  caller: "+234 803 ••• 2214",
  items: [
    { id: "jollof", name: "Jollof rice and chicken", qty: 2, price: 3500, total: 7000 },
    { id: "zobo", name: "Cold zobo", qty: 1, price: 800, total: 800 },
  ],
  total: 7800,
  confirmed: true,
  whatsappOptIn: false,
};

const configuredEnv = {
  TWILIO_ACCOUNT_SID: "ACtest",
  TWILIO_AUTH_TOKEN: "test-token",
  TWILIO_WHATSAPP_FROM: "whatsapp:+2348000000000",
};

test("receipt preview is Prepared, not sent until sender configured", () => {
  const state = whatsappReceiptState(order, {});
  assert.equal(state.state, "prepared_not_sent");
  assert.equal(state.label, "Prepared, not sent");
  assert.equal(state.sendEnabled, false);
  assert.equal(state.configured, false);
  assert.match(state.reason, /TWILIO_WHATSAPP_FROM/);
  assert.match(state.consentNote, /opt in/);
  assert.equal(
    state.message,
    "Mama T Kitchen order SV-1042\n2 x Jollof rice and chicken: ₦7,000\n1 x Cold zobo: ₦800\nTotal: ₦7,800"
  );
  assert.equal(whatsappSenderConfigured({}), false);
  assert.equal(whatsappSenderConfigured(configuredEnv), true);
  assert.equal(whatsappSenderConfigured({ ...configuredEnv, TWILIO_WHATSAPP_FROM: "+2348000000000" }), false);
});

test("configured sender alone is not enough: opt in and real number required", () => {
  const noOptIn = whatsappReceiptState({ ...order, callerPhone: "+2348031232214" }, configuredEnv);
  assert.equal(noOptIn.sendEnabled, false);
  assert.match(noOptIn.reason, /opt in is not recorded/);

  const masked = whatsappReceiptState({ ...order, whatsappOptIn: true }, configuredEnv);
  assert.equal(masked.sendEnabled, false);
  assert.match(masked.reason, /Masked demo numbers/);

  const unconfirmed = whatsappReceiptState(
    { ...order, whatsappOptIn: true, callerPhone: "+2348031232214", confirmed: false },
    configuredEnv
  );
  assert.equal(unconfirmed.sendEnabled, false);
  assert.match(unconfirmed.reason, /not confirmed/);
});

test("ready only when configured, opted in, real number and confirmed", () => {
  const state = whatsappReceiptState(
    { ...order, whatsappOptIn: true, callerPhone: "+2348031232214" },
    configuredEnv
  );
  assert.equal(state.state, "ready_to_send");
  assert.equal(state.label, "Ready to send, not sent yet");
  assert.equal(state.sendEnabled, true);
});

test("send refuses without network call when not ready", async () => {
  let called = false;
  const result = await sendWhatsAppReceipt(order, {
    env: {},
    fetchImpl: async () => { called = true; throw new Error("must not be called"); },
  });
  assert.equal(called, false);
  assert.equal(result.ok, false);
  assert.equal(result.sent, false);
  assert.equal(result.label, "Prepared, not sent");
});

test("send posts exact message to Twilio only when ready, mock verified", async () => {
  let request = null;
  const result = await sendWhatsAppReceipt(
    { ...order, whatsappOptIn: true, callerPhone: "+2348031232214" },
    {
      env: configuredEnv,
      fetchImpl: async (url, options) => {
        request = { url, options };
        return { ok: true, json: async () => ({ sid: "SMtest123" }) };
      },
    }
  );
  assert.equal(result.ok, true);
  assert.equal(result.sent, true);
  assert.equal(result.messageSid, "SMtest123");
  assert.match(request.url, /api\.twilio\.com/);
  const body = new URLSearchParams(request.options.body);
  assert.equal(body.get("From"), "whatsapp:+2348000000000");
  assert.equal(body.get("To"), "whatsapp:+2348031232214");
  assert.match(body.get("Body"), /Total: ₦7,800/);
});

test("sent label needs a Twilio message SID on the order", () => {
  const state = whatsappReceiptState(
    { ...order, receiptMessageSid: "SMtest123", receiptSentAt: "2026-12-23T00:00:00.000Z" },
    {}
  );
  assert.equal(state.state, "sent");
  assert.equal(state.sendEnabled, false);
});

test("counter UI shows prepared state, exact message, consent and disabled send", () => {
  const app = read("public/app.js");
  assert.match(app, /WhatsApp receipt preview/);
  assert.match(app, /Prepared, not sent/);
  assert.match(app, /receipt\.consentNote/);
  assert.match(app, /data-receipt-send/);
  assert.match(app, /Send is off until a Twilio WhatsApp sender is configured/);
  assert.doesNotMatch(app, /Receipt sent|receipt has been sent/i);
  for (const page of ["index", "order"]) {
    assert.match(read(`public/${page}.html`), /Prepared, not sent/);
  }
});
