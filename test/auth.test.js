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

import { firebaseWebConfig, validateFirebaseClaims } from "../src/firebase.js";
import { googleSession } from "../src/auth.js";

test("Firebase config comes from existing project env names, no hard coded values", () => {
  const old = { ...process.env };
  process.env.FIREBASE_PROJECT_ID = "demo-project";
  process.env.FIREBASE_API_KEY = "public-web-key";
  delete process.env.VITE_FIREBASE_PROJECT_ID; delete process.env.VITE_FIREBASE_API_KEY;
  delete process.env.FIREBASE_AUTH_DOMAIN; delete process.env.VITE_FIREBASE_AUTH_DOMAIN;
  const config = firebaseWebConfig();
  assert.equal(config.projectId, "demo-project");
  assert.equal(config.authDomain, "demo-project.firebaseapp.com");
  process.env = old;
});

test("Firebase Google claims require right project, verified email and Google provider", () => {
  const now = 2000000000;
  const good = { aud: "demo-project", iss: "https://securetoken.google.com/demo-project", exp: now + 3600, iat: now, sub: "uid1", email: "Owner@Example.com", email_verified: true, name: "Owner", firebase: { sign_in_provider: "google.com" } };
  assert.equal(validateFirebaseClaims(good, "demo-project", now).email, "owner@example.com");
  assert.throws(() => validateFirebaseClaims({ ...good, aud: "other" }, "demo-project", now));
  assert.throws(() => validateFirebaseClaims({ ...good, email_verified: false }, "demo-project", now));
  assert.throws(() => validateFirebaseClaims({ ...good, firebase: { sign_in_provider: "password" } }, "demo-project", now));
  assert.equal(googleSession({ email: "owner@example.com", name: "Owner" }, 123).provider, "firebase-google");
});
