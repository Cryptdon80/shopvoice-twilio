import test from "node:test";
import assert from "node:assert/strict";
import {
  CHANNELS,
  createChallenge,
  demoSession,
  fallbackChannel,
  maskPhone,
  normalizePhone,
  verifyChallenge,
} from "../src/auth.js";

test("Nigerian numbers normalize the way people type them", () => {
  assert.equal(normalizePhone("0803 123 2214"), "+2348031232214");
  assert.equal(normalizePhone("+234 803 123 2214"), "+2348031232214");
  assert.equal(normalizePhone("2348031232214"), "+2348031232214");
  assert.equal(normalizePhone("8031232214"), "+2348031232214");
  assert.equal(normalizePhone("0905-118-0000"), "+2349051180000");
  assert.equal(normalizePhone("12345"), null);
  assert.equal(normalizePhone(""), null);
});

test("WhatsApp is primary, SMS then call are the fallbacks", () => {
  assert.deepEqual(CHANNELS, ["whatsapp", "sms", "call"]);
  assert.equal(fallbackChannel("whatsapp"), "sms");
  assert.equal(fallbackChannel("sms"), "call");
  assert.equal(fallbackChannel("call"), null);
});

test("challenge verifies once, then it is finished", () => {
  const made = createChallenge({ phone: "0803 123 2214", channel: "whatsapp", code: "123456", now: 1000 });
  assert.equal(made.ok, true);
  assert.equal(made.challenge.phone, "+2348031232214");
  assert.equal(verifyChallenge(made.challenge, "123456", 2000).ok, true);
  assert.equal(verifyChallenge(made.challenge, "123456", 3000).ok, false);
});

test("wrong codes burn attempts, expired codes refuse", () => {
  const made = createChallenge({ phone: "08031232214", channel: "sms", code: "654321", now: 0 });
  assert.match(verifyChallenge(made.challenge, "000000", 1000).error, /2 tries left/);
  assert.match(verifyChallenge(made.challenge, "000000", 1000).error, /1 try left/);
  assert.equal(verifyChallenge(made.challenge, "654321", 6 * 60 * 1000).ok, false);
});

test("bad phone and bad channel refuse plainly", () => {
  assert.equal(createChallenge({ phone: "hello" }).ok, false);
  assert.equal(createChallenge({ phone: "08031232214", channel: "email" }).ok, false);
});

test("phone is masked for display", () => {
  assert.equal(maskPhone("+2348031232214"), "+234803 ••• 2214");
});

test("demo shop session needs no signup and says so", () => {
  const session = demoSession(123);
  assert.equal(session.role, "demo");
  assert.equal(session.shop, "Mama T Kitchen");
  assert.match(session.label, /No signup/);
  assert.ok(session.token.length >= 32);
});
