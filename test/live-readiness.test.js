import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { buildLiveReadiness, validateEnvConfig } from "../src/live-readiness.js";
import {
  computeTwilioSignature,
  signatureMode,
  verifyTwilioSignature,
  webhookUrlFor,
} from "../src/twilio-signature.js";
import { server } from "../src/server.js";

const root = new URL("../", import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, root), "utf8");

// Obviously fake values in the right shapes. Format checks only.
const FAKE = {
  TWILIO_VOICE_NUMBER: "+2348012345678",
  TWILIO_ACCOUNT_SID: "AC0123456789abcdef0123456789abcdef",
  TWILIO_AUTH_TOKEN: "0123456789abcdef0123456789abcdef",
  TWILIO_WEBHOOK_BASE_URL: "https://shopvoice-twilio.fly.dev",
  TWILIO_VALIDATE_SIGNATURE: "true",
  TWILIO_VERIFY_SERVICE_SID: "VA0123456789abcdef0123456789abcdef",
  TWILIO_WHATSAPP_FROM: "whatsapp:+2348012345678",
  TWILIO_WHATSAPP_CONTENT_SID: "HX0123456789abcdef0123456789abcdef",
};

test("empty env is honest: not live, owner steps and signature block go live", () => {
  const report = buildLiveReadiness({});
  assert.equal(report.live, false);
  assert.equal(report.liveTwilioNumber, false);
  assert.equal(report.verifiedLiveCall, false);
  assert.equal(report.configReadyForTestCall, false);
  assert.match(report.label, /Not live/);
  assert.equal(report.voiceNumberMasked, null);
  assert.equal(report.webhook.voiceUrl, "https://shopvoice-twilio.fly.dev/twilio/voice");
  assert.equal(report.webhook.statusUrl, "https://shopvoice-twilio.fly.dev/twilio/status");
  assert.equal(report.webhook.signature.implemented, true);
  assert.equal(report.webhook.signature.mode, "off");
  assert.equal(report.webhook.signature.enforced, false);
  const blockerIds = report.blockers.map((blocker) => blocker.id);
  for (const id of ["voice_number", "account_sid", "auth_token", "webhook_signature"]) {
    assert.ok(blockerIds.includes(id), `missing blocker ${id}`);
  }
  assert.ok(report.goLiveSteps.length >= 8);
  assert.match(report.goLiveSteps.join(" "), /outside phone|not the owner phone/);
  assert.match(report.limits.join(" "), /not live/);
  for (const check of report.checks) {
    assert.ok(["ready", "warning", "invalid", "owner_step"].includes(check.status), check.id);
    assert.ok(check.detail.length > 20, check.id);
    assert.ok(check.fix.length > 5, check.id);
  }
});

test("full valid config is ready for a test call, still not live, secrets never shown", () => {
  const report = buildLiveReadiness(FAKE);
  assert.equal(report.configReadyForTestCall, true);
  assert.deepEqual(report.blockers, []);
  assert.equal(report.live, false);
  assert.equal(report.verifiedLiveCall, false);
  assert.equal(report.webhook.signature.mode, "enforced");
  assert.equal(report.webhook.signature.enforced, true);
  assert.equal(report.voiceNumberMasked, "•••• 5678");
  const serialized = JSON.stringify(report);
  assert.ok(!serialized.includes(FAKE.TWILIO_AUTH_TOKEN), "auth token leaked");
  assert.ok(!serialized.includes(FAKE.TWILIO_ACCOUNT_SID), "account SID leaked");
  assert.ok(!serialized.includes(FAKE.TWILIO_VOICE_NUMBER), "full voice number leaked");
  assert.ok(!serialized.includes(FAKE.TWILIO_VERIFY_SERVICE_SID), "verify SID leaked");
});

test("bad formats are invalid, risky settings warn, demo mode blocks", () => {
  const checks = validateEnvConfig({
    TWILIO_VOICE_NUMBER: "08012345678",
    TWILIO_ACCOUNT_SID: "SK0123456789abcdef0123456789abcdef",
    TWILIO_AUTH_TOKEN: "short",
    TWILIO_WEBHOOK_BASE_URL: "http://example.com/twilio",
    TWILIO_VALIDATE_SIGNATURE: "yes",
    TWILIO_ENHANCED_SPEECH: "maybe",
    TWILIO_VERIFY_SERVICE_SID: "VA123",
    TWILIO_WHATSAPP_FROM: "+2348012345678",
    TWILIO_WHATSAPP_CONTENT_SID: "HX123",
    AUTH_DEMO_MODE: "true",
    CORS_ORIGINS: "*,https://shop.example.com",
    SHOPVOICE_PAYMENT_LINK_TEMPLATE: "http://pay.example.com/{orderId}",
    PORT: "not-a-port",
  });
  const byId = Object.fromEntries(checks.map((check) => [check.id, check]));
  for (const id of [
    "voice_number", "account_sid", "webhook_base_url", "webhook_signature",
    "enhanced_speech", "verify_service", "whatsapp_sender", "whatsapp_template",
    "auth_demo_mode", "cors_origins", "payment_template", "port",
  ]) {
    assert.equal(byId[id].status, "invalid", `${id} should be invalid`);
  }
  assert.equal(byId.auth_token.status, "warning");
  const report = buildLiveReadiness({ AUTH_DEMO_MODE: "true", TWILIO_ENHANCED_SPEECH: "true" });
  assert.equal(report.configReadyForTestCall, false);
  const enhanced = report.checks.find((check) => check.id === "enhanced_speech");
  assert.equal(enhanced.status, "warning");
  assert.match(enhanced.detail, /charge/);
});

test("signature algorithm matches Twilio HMAC-SHA1 and rejects tampering", () => {
  const url = "https://shopvoice-twilio.fly.dev/twilio/order";
  const params = { CallSid: "CA-test-1", From: "+2348012345678", SpeechResult: "two jollof" };
  // Independent recomputation of the documented Twilio algorithm.
  const data = url + Object.keys(params).sort().map((key) => key + params[key]).join("");
  const expected = createHmac("sha1", FAKE.TWILIO_AUTH_TOKEN).update(data, "utf8").digest("base64");
  assert.equal(computeTwilioSignature(FAKE.TWILIO_AUTH_TOKEN, url, params), expected);
  assert.equal(
    computeTwilioSignature(FAKE.TWILIO_AUTH_TOKEN, url, new URLSearchParams(params)),
    expected
  );
  assert.equal(verifyTwilioSignature({ authToken: FAKE.TWILIO_AUTH_TOKEN, url, params, signature: expected }), true);
  assert.equal(
    verifyTwilioSignature({ authToken: FAKE.TWILIO_AUTH_TOKEN, url, params: { ...params, SpeechResult: "three jollof" }, signature: expected }),
    false
  );
  assert.equal(verifyTwilioSignature({ authToken: FAKE.TWILIO_AUTH_TOKEN, url, params, signature: "" }), false);
  assert.equal(verifyTwilioSignature({ authToken: "", url, params, signature: expected }), false);
  assert.equal(signatureMode({}).mode, "off");
  assert.equal(signatureMode({ TWILIO_AUTH_TOKEN: FAKE.TWILIO_AUTH_TOKEN }).mode, "ready_not_enforced");
  assert.equal(signatureMode(FAKE).mode, "enforced");
  assert.equal(signatureMode({ TWILIO_VALIDATE_SIGNATURE: "true" }).mode, "misconfigured");
  assert.equal(
    webhookUrlFor({ pathname: "/twilio/voice", headers: { host: "other.example.com" } }, FAKE),
    "https://shopvoice-twilio.fly.dev/twilio/voice"
  );
  assert.equal(
    webhookUrlFor({ pathname: "/twilio/voice", headers: { host: "api.example.com", "x-forwarded-proto": "https" } }, {}),
    "https://api.example.com/twilio/voice"
  );
});

test("readiness endpoint, enforced webhook signature, and check script", async (t) => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;

  const report = await (await fetch(`${base}/api/readiness/live`)).json();
  assert.equal(report.live, false);
  assert.equal(report.liveTwilioNumber, false);
  assert.ok(Array.isArray(report.checks) && report.checks.length >= 12);
  assert.ok(Array.isArray(report.goLiveSteps));

  const saved = {};
  for (const key of ["TWILIO_AUTH_TOKEN", "TWILIO_VALIDATE_SIGNATURE", "TWILIO_WEBHOOK_BASE_URL"]) {
    saved[key] = process.env[key];
  }
  try {
    process.env.TWILIO_AUTH_TOKEN = FAKE.TWILIO_AUTH_TOKEN;
    process.env.TWILIO_VALIDATE_SIGNATURE = "true";
    process.env.TWILIO_WEBHOOK_BASE_URL = FAKE.TWILIO_WEBHOOK_BASE_URL;

    const unsigned = await fetch(`${base}/twilio/order`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ CallSid: "CA-sig-unsigned", SpeechResult: "two jollof" }),
    });
    assert.equal(unsigned.status, 403);
    assert.match(await unsigned.text(), /could not be verified/);

    const params = {
      CallSid: "CA-sig-signed",
      From: "+2348012345678",
      SpeechResult: "two jollof and one cold zobo",
      Confidence: "0.9",
    };
    const signature = computeTwilioSignature(
      FAKE.TWILIO_AUTH_TOKEN,
      "https://shopvoice-twilio.fly.dev/twilio/order",
      params
    );
    const signed = await fetch(`${base}/twilio/order`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "x-twilio-signature": signature,
      },
      body: new URLSearchParams(params),
    });
    assert.equal(signed.status, 200);
    const twiml = await signed.text();
    assert.match(twiml, /Gather/);
    assert.match(twiml, /7,800/);

    const statusUnsigned = await fetch(`${base}/twilio/status`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ CallSid: "CA-sig-signed", CallStatus: "completed" }),
    });
    assert.equal(statusUnsigned.status, 403);

    const getVoice = await fetch(`${base}/twilio/voice`);
    assert.equal(getVoice.status, 403);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }

  // Unsigned synthetic payloads work again once enforcement is off,
  // which is the honest state while no live number exists.
  const synthetic = await fetch(`${base}/twilio/voice`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ CallSid: "CA-sig-off" }),
  });
  assert.equal(synthetic.status, 200);

  const script = new URL("scripts/check-live-readiness.js", root).pathname;
  const cleanEnv = { ...process.env };
  for (const key of Object.keys(cleanEnv)) {
    if (key.startsWith("TWILIO_") || key === "AUTH_DEMO_MODE") delete cleanEnv[key];
  }
  const relaxed = spawnSync(process.execPath, [script], { env: cleanEnv, encoding: "utf8" });
  assert.equal(relaxed.status, 0, relaxed.stderr);
  assert.match(relaxed.stdout, /Not live/);
  assert.match(relaxed.stdout, /Not ready for a test call/);
  const strict = spawnSync(process.execPath, [script, "--strict"], { env: cleanEnv, encoding: "utf8" });
  assert.equal(strict.status, 1);
  const withSecret = spawnSync(process.execPath, [script], {
    env: { ...cleanEnv, TWILIO_AUTH_TOKEN: FAKE.TWILIO_AUTH_TOKEN },
    encoding: "utf8",
  });
  assert.ok(!withSecret.stdout.includes(FAKE.TWILIO_AUTH_TOKEN), "script leaked the token");
});

test("readiness page, docs and README carry validation, signature and go live steps", () => {
  const page = read("public/readiness.html");
  for (const text of [
    "NO LIVE NUMBER YET",
    "Env and config validation",
    "GET /api/readiness/live",
    "npm run check:live",
    "Webhook signature readiness",
    "TWILIO_VALIDATE_SIGNATURE",
    "X-Twilio-Signature",
    "Go live steps, in order",
    "id=\"live-config-checks\"",
  ]) {
    assert.ok(page.includes(text), `readiness page missing: ${text}`);
  }
  assert.doesNotMatch(page, /—/);
  assert.match(read("public/app.js"), /live-config-checks/);
  assert.match(read("public/app.js"), /\/api\/readiness\/live/);
  const doc = read("docs/twilio-number-readiness.md");
  assert.match(doc, /check:live/);
  assert.match(doc, /TWILIO_VALIDATE_SIGNATURE/);
  assert.match(doc, /noise-benchmark\.md/);
  assert.doesNotMatch(doc, /—/);
  assert.match(read("README.md"), /check:live/);
  assert.match(read("README.md"), /\/api\/readiness\/live/);
  assert.match(read("public/llms.txt"), /readiness\/live/);
});
