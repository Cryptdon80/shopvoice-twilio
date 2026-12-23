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

export const DEMO_TENANT_ID = "demo-mama-t";
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function tenantIdFor(kind, identity) {
  const digest = crypto.createHash("sha256").update(`${kind}:${identity}`).digest("hex").slice(0, 12);
  return `shop-${digest}`;
}

export function demoSession(now = Date.now()) {
  return {
    token: crypto.randomBytes(24).toString("hex"),
    shop: "Mama T Kitchen",
    tenantId: DEMO_TENANT_ID,
    tenantLabel: "Demo tenant. Mama T Kitchen sample data, read only.",
    role: "demo",
    readOnly: true,
    label: "Demo shop. No signup, nothing saved.",
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  };
}

export function phoneSession(phone, channel, now = Date.now()) {
  return {
    token: crypto.randomBytes(24).toString("hex"),
    shop: "Your shop",
    tenantId: tenantIdFor("phone", phone),
    tenantLabel: "Your shop tenant. Only orders for this shop are shown.",
    role: "owner",
    readOnly: false,
    phone: maskPhone(phone),
    channel,
    label: `Signed in with ${CHANNEL_LABELS[channel] || "phone code"}.`,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  };
}

export function googleSession(user, now = Date.now()) {
  return {
    token: crypto.randomBytes(24).toString("hex"),
    shop: "Your shop",
    tenantId: tenantIdFor("google", user.uid || user.email),
    tenantLabel: "Your shop tenant. Only orders for this shop are shown.",
    role: "owner",
    readOnly: false,
    email: user.email,
    name: user.name || "",
    provider: "firebase-google",
    label: "Signed in with Google.",
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  };
}

// Server side session registry. The browser token alone proves nothing:
// the server must have issued it, it must be unexpired, and it carries
// exactly one tenant. There is no shared owner code and no universal OTP.
// A phone or Google sign in creates that shop tenant from the verified
// identity, so one owner never lands inside another shop counter.
export function createSessionStore() {
  const byTokenHash = new Map();
  const hash = (token) => crypto.createHash("sha256").update(String(token || "")).digest("hex");
  return {
    issue(session) {
      if (!session?.token || !session.tenantId) throw new Error("Session needs a token and a tenant");
      const { token, ...stored } = session;
      byTokenHash.set(hash(token), stored);
      return session;
    },
    resolve(token, now = Date.now()) {
      if (!token) return null;
      const stored = byTokenHash.get(hash(token));
      if (!stored) return null;
      if (stored.expiresAt && now > stored.expiresAt) {
        byTokenHash.delete(hash(token));
        return null;
      }
      return { ...stored };
    },
    revoke(token) {
      return byTokenHash.delete(hash(token));
    },
    size() {
      return byTokenHash.size;
    },
  };
}

export function bearerToken(header = "") {
  const match = String(header || "").match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}

// Guard decision for owner surfaces. Demo may read the labelled demo
// tenant only. Writes need an owner session for that same tenant.
export function authorizeTenant(session, { action = "read", tenantId } = {}) {
  if (!session) {
    return {
      ok: false,
      status: 401,
      error: "Sign in to your shop, or try the demo shop. Counter, report and monitor are not open without a session.",
      signInPath: "/signin",
      demoPath: "/signin#demo",
    };
  }
  if (!["demo", "owner"].includes(session.role) || !session.tenantId) {
    return { ok: false, status: 403, error: "This session has no shop tenant. Sign in again, or try the demo shop.", signInPath: "/signin", demoPath: "/signin#demo" };
  }
  if (tenantId && tenantId !== session.tenantId) {
    return { ok: false, status: 403, error: "That order belongs to a different shop tenant.", signInPath: "/signin", demoPath: "/signin#demo" };
  }
  if (action === "write" && (session.role !== "owner" || session.readOnly)) {
    return {
      ok: false,
      status: 403,
      error: "Demo tenant is read only. Sign in to your shop to work real slips.",
      signInPath: "/signin",
      demoPath: "/signin#demo",
    };
  }
  return { ok: true, status: 200, tenantId: session.tenantId, role: session.role, readOnly: Boolean(session.readOnly) };
}
