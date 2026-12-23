import crypto from "node:crypto";

// Sign in built for local shops first.
// WhatsApp code is the main road. SMS and a voice call are fallbacks.
// Google stays optional. Judges never need an account: Try demo shop.

export const CHANNELS = ["whatsapp", "sms", "call"];
export const CHANNEL_LABELS = {
  whatsapp: "WhatsApp code",
  sms: "SMS code",
  call: "Call me with the code",
};
export const CODE_TTL_MS = 5 * 60 * 1000;
export const MAX_ATTEMPTS = 3;
export const RESEND_COOLDOWN_MS = 30 * 1000;

// Nigerian numbers the way people actually type them:
// 0803 123 2214, 8031232214, 2348031232214, +234 803 123 2214.
// Other international numbers in +E.164 form pass through too.
export function normalizePhone(raw) {
  const text = String(raw || "").trim().replace(/[\s().-]/g, "");
  if (/^\+234[789]\d{9}$/.test(text)) return text;
  if (/^234[789]\d{9}$/.test(text)) return `+${text}`;
  if (/^0[789]\d{9}$/.test(text)) return `+234${text.slice(1)}`;
  if (/^[789]\d{9}$/.test(text)) return `+234${text}`;
  if (/^\+[1-9]\d{7,14}$/.test(text)) return text;
  return null;
}

export function maskPhone(phone) {
  const value = String(phone || "");
  if (value.length < 7) return value;
  return `${value.slice(0, 7)} ••• ${value.slice(-4)}`;
}

export function isChannel(value) {
  return CHANNELS.includes(value);
}

// If WhatsApp does not land, the next road to offer. Never loops.
export function fallbackChannel(channel) {
  const index = CHANNELS.indexOf(channel);
  return index >= 0 && index < CHANNELS.length - 1 ? CHANNELS[index + 1] : null;
}

function hashCode(challengeId, code) {
  return crypto.createHash("sha256").update(`${challengeId}:${code}`).digest("hex");
}

export function createChallenge({ phone, channel = "whatsapp", now = Date.now(), code } = {}) {
  const normalized = normalizePhone(phone);
  if (!normalized) return { ok: false, error: "Enter a valid phone number, like 0803 123 2214." };
  if (!isChannel(channel)) return { ok: false, error: "Choose WhatsApp, SMS, or a call for your code." };
  const id = crypto.randomUUID();
  const plain = code || String(crypto.randomInt(100000, 1000000));
  return {
    ok: true,
    challenge: {
      id,
      phone: normalized,
      channel,
      codeHash: hashCode(id, plain),
      createdAt: now,
      expiresAt: now + CODE_TTL_MS,
      attempts: 0,
      used: false,
    },
    // Plain code leaves this module only so the server can hand it to the
    // delivery provider. It is never stored and never returned to the browser
    // outside explicit local demo mode.
    code: plain,
  };
}

export function verifyChallenge(challenge, code, now = Date.now()) {
  if (!challenge || challenge.used) return { ok: false, error: "That code is finished. Ask for a fresh one." };
  if (now > challenge.expiresAt) return { ok: false, error: "That code has expired. Ask for a fresh one." };
  if (challenge.attempts >= MAX_ATTEMPTS) return { ok: false, error: "Too many tries. Ask for a fresh code." };
  const given = String(code || "").replace(/\D/g, "");
  const matches = given.length === 6 &&
    crypto.timingSafeEqual(Buffer.from(hashCode(challenge.id, given)), Buffer.from(challenge.codeHash));
  if (!matches) {
    challenge.attempts += 1;
    const left = MAX_ATTEMPTS - challenge.attempts;
    return { ok: false, error: left > 0 ? `Wrong code. ${left} ${left === 1 ? "try" : "tries"} left.` : "Wrong code. Ask for a fresh one." };
  }
  challenge.used = true;
  return { ok: true, phone: challenge.phone, channel: challenge.channel };
}

export function demoSession(now = Date.now()) {
  return {
    token: crypto.randomBytes(24).toString("hex"),
    shop: "Mama T Kitchen",
    role: "demo",
    label: "Demo shop. No signup, nothing saved.",
    createdAt: now,
  };
}

export function phoneSession(phone, channel, now = Date.now()) {
  return {
    token: crypto.randomBytes(24).toString("hex"),
    shop: "Your shop",
    role: "owner",
    phone: maskPhone(phone),
    channel,
    label: `Signed in with ${CHANNEL_LABELS[channel] || "phone code"}.`,
    createdAt: now,
  };
}

export function googleSession(user, now = Date.now()) {
  return { token: crypto.randomBytes(24).toString("hex"), shop: "Your shop", role: "owner", email: user.email, name: user.name || "", provider: "firebase-google", label: "Signed in with Google.", createdAt: now };
}
