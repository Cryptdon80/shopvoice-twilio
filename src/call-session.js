import crypto from "node:crypto";

// Call drop and webhook retry idempotency for the Twilio Gather path.
//
// Twilio webhooks can be retried, and callers hang up mid sentence.
// Both used to be able to hurt: a retried order webhook created a
// second slip, a retried correction added an item twice, and a call
// that dropped before confirmation left a slip stuck in Awaiting
// confirmation forever.
//
// One session per CallSid fixes the shape:
// - The first order webhook creates at most one slip for the call.
//   A retry returns the same readback for the same slip.
// - Each confirmation event is fingerprinted. A retried correction,
//   yes, no or cancel returns the recorded outcome without applying
//   the change twice.
// - A terminal status callback (completed, canceled, failed, busy,
//   no-answer) closes the call. An unconfirmed slip becomes Needs
//   callback, because the kitchen must never cook a guess. A slip
//   the caller already confirmed stays confirmed. Duplicate status
//   callbacks change nothing.
//
// Limit, stated plainly: sessions live in memory with a 24 hour
// retention window, like the orders themselves. A restart forgets
// them. A production deployment needs the same records in a database
// keyed by CallSid, plus Twilio signature validation on every
// webhook before a CallSid is trusted. No live Twilio number is
// connected yet, so these paths are proven with synthetic webhook
// payloads in tests, not with a real call.

export const CALL_SESSION_TTL_MS = 24 * 60 * 60 * 1000;
export const TERMINAL_CALL_STATUSES = ["completed", "canceled", "cancelled", "failed", "busy", "no-answer"];

export function isTerminalCallStatus(status) {
  return TERMINAL_CALL_STATUSES.includes(String(status || "").trim().toLowerCase());
}

export function callEventFingerprint(parts) {
  return crypto
    .createHash("sha256")
    .update(parts.map((part) => String(part ?? "").trim().toLowerCase()).join("|"))
    .digest("hex")
    .slice(0, 24);
}

export function createCallSessionStore({ ttlMs = CALL_SESSION_TTL_MS, maxSessions = 500 } = {}) {
  const byCallSid = new Map();

  function prune(now) {
    for (const [callSid, session] of byCallSid) {
      if (now - session.updatedAt > ttlMs) byCallSid.delete(callSid);
    }
    while (byCallSid.size > maxSessions) {
      const oldest = byCallSid.keys().next().value;
      if (!oldest) break;
      byCallSid.delete(oldest);
    }
  }

  return {
    get(callSid, now = Date.now()) {
      if (!callSid) return null;
      prune(now);
      return byCallSid.get(String(callSid)) || null;
    },
    start(callSid, fields = {}, now = Date.now()) {
      const key = String(callSid || "");
      if (!key) return null;
      prune(now);
      let session = byCallSid.get(key);
      if (!session) {
        session = {
          callSid: key,
          stage: "greeted",
          orderId: null,
          orderAttempts: 0,
          confirmAttempts: 0,
          processedEvents: new Map(),
          outcome: null,
          dropped: false,
          createdAt: now,
          updatedAt: now,
          ...fields,
        };
        byCallSid.set(key, session);
      }
      session.updatedAt = now;
      return session;
    },
    touch(session, now = Date.now()) {
      if (session) session.updatedAt = now;
      return session;
    },
    size() {
      return byCallSid.size;
    },
  };
}

// Decide what a terminal status callback does to the slip. Pure, so
// tests can prove every branch without a server.
export function applyCallDrop(order, callStatus) {
  if (!isTerminalCallStatus(callStatus)) {
    return { changed: false, reason: "Call is not finished yet." };
  }
  if (!order) return { changed: false, reason: "No slip was created on this call." };
  if (order.callDropped && order.status === "Needs callback" && !order.confirmed) {
    return { changed: false, reason: "Call drop already recorded. Duplicate status callback ignored." };
  }
  if (order.confirmed && ["New", "Cooking", "Ready", "Reserved"].includes(order.status)) {
    return { changed: false, reason: "Caller confirmed before the call ended. The slip stays with the kitchen." };
  }
  if (order.status === "Cancelled") {
    return { changed: false, reason: "Caller cancelled before the call ended. The slip stays cancelled." };
  }
  if (order.status === "Needs callback" && !order.confirmed) {
    order.callDropped = true;
    order.callDropStatus = String(callStatus).toLowerCase();
    return { changed: true, reason: "Call ended with the slip already waiting for callback." };
  }
  order.status = "Needs callback";
  order.confirmed = false;
  order.callDropped = true;
  order.callDropStatus = String(callStatus).toLowerCase();
  return {
    changed: true,
    reason: "Call ended before confirmation, so the slip became Needs callback. The kitchen does not cook a guess.",
  };
}
