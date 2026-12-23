import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  MENU,
  applyPivot,
  buildReply,
  confirmationReply,
  dailyReport,
  isConfirmation,
  classifyInterruption,
  mergeRevision,
  parseOrder,
  receiptText,
  repromptReply,
  revisedReply,
  spokenSummary,
  allergyGuard,
  groupOrderMerger,
  missedCallValue,
  parseOrder as parseOrderForCycle,
} from "./orders.js";
import {
  CHANNEL_LABELS,
  DEMO_TENANT_ID,
  authorizeTenant,
  bearerToken,
  createChallenge,
  createSessionStore,
  demoSession,
  fallbackChannel,
  maskPhone,
  googleSession,
  phoneSession,
  verifyChallenge,
} from "./auth.js";
import { whatsappReceiptState, whatsappSenderConfigured } from "./receipt.js";
import { createReceiptDispatcher } from "./receipt-dispatch.js";
import { runSyntheticAsrBenchmark } from "./asr-benchmark.js";
import { runNoiseBenchmark } from "./noise-benchmark.js";
import { buildLiveReadiness } from "./live-readiness.js";
import { signatureMode, verifyTwilioSignature, webhookUrlFor } from "./twilio-signature.js";
import { buildProofManifest } from "./proof.js";
import { paymentLinkFallbackState } from "./payment-link.js";
import { createPaymentSettlementSandbox } from "./payment-settlement.js";
import {
  applyCallDrop,
  callEventFingerprint,
  createCallSessionStore,
  isTerminalCallStatus,
} from "./call-session.js";
import { corsHeaders } from "./cors.js";
import { acceptRelayEvent, buildRelaySession } from "./monitor.js";
import { firebaseConfigured, firebaseWebConfig, verifyFirebaseIdToken } from "./firebase.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(root, "../public");
const STATUSES = ["Awaiting confirmation", "New", "Cooking", "Ready", "Reserved", "Needs callback", "Cancelled"];

let sequence = 1043;
let orders = [
  {
    id: "SV-1042",
    caller: "+234 803 ••• 2214",
    text: "Abeg, two jollof and one cold zobo",
    items: [
      { id: "jollof", name: "Jollof rice and chicken", qty: 2, price: 3500, total: 7000 },
      { id: "zobo", name: "Cold zobo", qty: 1, price: 800, total: 800 },
    ],
    total: 7800,
    status: "New",
    confirmed: true,
    source: "Seeded demo",
    tenantId: DEMO_TENANT_ID,
    whatsappOptIn: false,
    time: "Just now",
  },
  {
    id: "SV-1041", caller: "Demo regular", text: "Keep am for me, two wraps of amala with ewedu, I go come by 6pm",
    items: [{ id: "amala", name: "Amala with ewedu", qty: 2, price: 3000, total: 6000 }],
    total: 6000, status: "Reserved", confirmed: true, source: "Seeded demo day", tenantId: DEMO_TENANT_ID, whatsappOptIn: false, time: "Pickup 6pm",
    reservation: { pickupTime: "6pm" },
  },
  {
    id: "SV-1040", caller: "+234 905 \u2022\u2022\u2022 1180", text: "Two wraps of amala with ewedu, plus swallow with efo riro",
    items: [
      { id: "amala", name: "Amala with ewedu", qty: 2, price: 3000, total: 6000 },
      { id: "efo", name: "Swallow with efo riro", qty: 1, price: 3200, total: 3200 },
    ],
    total: 9200, status: "Ready", confirmed: true, source: "Seeded demo day", tenantId: DEMO_TENANT_ID, whatsappOptIn: false, time: "Earlier today",
  },
];
// One session per CallSid. Webhook retries return the recorded
// outcome for the same slip, and a terminal status callback closes
// an unconfirmed slip as Needs callback. See src/call-session.js.
const callSessions = createCallSessionStore();
// Shared external receipt dispatcher, so concurrent owner presses
// for the same exact receipt coalesce into one dispatch.
const receiptDispatcher = createReceiptDispatcher();
// Payment settlement sandbox. A sandbox webhook can mark a confirmed
// order PAID in sandbox only. No provider, card or live money exists
// behind it. See src/payment-settlement.js.
const paymentSandbox = createPaymentSettlementSandbox();
const authChallenges = new Map();
// Issued sessions live server side with one tenant each. Restart clears
// them, so an old browser token stops working instead of becoming a
// shared owner key. Demo sessions read the demo tenant only.
const sessions = createSessionStore();

function sessionFromRequest(req) {
  return sessions.resolve(bearerToken(req.headers.authorization));
}

function guardOrReply(req, res, { action = "read", tenantId } = {}) {
  const session = sessionFromRequest(req);
  const decision = authorizeTenant(session, { action, tenantId });
  if (!decision.ok) {
    sendJson(res, { ok: false, error: decision.error, signInPath: decision.signInPath, demoPath: decision.demoPath }, decision.status);
    return null;
  }
  return { session, ...decision };
}

function tenantOrders(tenantId) {
  return orders.filter((order) => (order.tenantId || DEMO_TENANT_ID) === tenantId);
}

// Every order that leaves the server carries its honest WhatsApp
// receipt state: exact message, prepared not sent until a sender is
// configured and the caller opted in. See src/receipt.js.
function publicOrder(order) {
  // Caller number, CallSid and raw dispatch internals never leave the
  // server. The receipt summary carries status and attempts only.
  const { callerPhone, callSid, receiptDispatch, ...safe } = order;
  return { ...safe, receiptDelivery: whatsappReceiptState(order), paymentLinkFallback: paymentLinkFallbackState(order), paymentSettlement: paymentSandbox.stateFor(order) };
}

// Code delivery. Twilio Verify sends the same code by WhatsApp, SMS, or
// voice call when TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and
// TWILIO_VERIFY_SERVICE_SID are set. Without them nothing is claimed sent:
// AUTH_DEMO_MODE=true shows the code on screen for local testing only.
async function deliverCode({ phone, channel, code }) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const service = process.env.TWILIO_VERIFY_SERVICE_SID;
  if (sid && token && service) {
    const body = new URLSearchParams({ To: phone, Channel: channel, CustomCode: code });
    const response = await fetch(`https://verify.twilio.com/v2/Services/${service}/Verifications`, {
      method: "POST",
      headers: {
        authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body,
    });
    if (!response.ok) throw new Error("Code delivery failed");
    return "twilio";
  }
  if (process.env.AUTH_DEMO_MODE === "true") return "demo";
  return null;
}

function escapeXml(value) {
  return String(value).replace(/[<>&'"]/g, (char) => ({
    "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;",
  }[char]));
}

function send(res, type, body, status = 200) {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store", ...(res.corsHeaders || {}) });
  res.end(body);
}

function sendJson(res, value, status = 200) {
  send(res, "application/json", JSON.stringify(value), status);
}

async function readBody(req) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 64_000) throw new Error("Request too large");
  }
  return body;
}

function createOrder({ caller, text, source, tenantId = DEMO_TENANT_ID, whatsappOptIn = false }) {
  const parsed = parseOrder(text, { caller });
  const order = {
    id: `SV-${sequence++}`,
    tenantId,
    whatsappOptIn: whatsappOptIn === true,
    callerPhone: /^\+[1-9]\d{7,14}$/.test(String(caller || "")) ? String(caller) : null,
    // Display name only. A real caller number is masked on the slip
    // and kept server side for receipt dispatch, never listed raw.
    caller: /^\+[1-9]\d{7,14}$/.test(String(caller || "")) ? maskPhone(caller) : caller || "Phone caller",
    text,
    items: parsed.items,
    total: parsed.total,
    status: parsed.ok ? "Awaiting confirmation" : "Needs callback",
    confirmed: false,
    pidgin: parsed.pidgin,
    source,
    time: parsed.reservation ? `Pickup ${parsed.reservation.pickupTime}` : "Just now",
    usual: parsed.usual,
    claims: parsed.claims,
    bargain: parsed.bargain,
    reservation: parsed.reservation,
    pivot: parsed.pivot,
    stock: parsed.stock,
    listTotal: parsed.total,
  };
  if (parsed.bargain?.accepted) order.total = parsed.bargain.counter;
  order.receipt = receiptText(order);
  orders.unshift(order);
  // Cap per tenant, not globally, so one busy shop cannot push
  // another shop slips out of memory.
  const keptPerTenant = new Map();
  orders = orders.filter((entry) => {
    const key = entry.tenantId || DEMO_TENANT_ID;
    const kept = keptPerTenant.get(key) || 0;
    if (kept >= 50) return false;
    keptPerTenant.set(key, kept + 1);
    return true;
  });
  return { order, parsed };
}

function twiml(inner) {
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`;
}

const HINTS = "jollof, fried rice, white rice, wraps, amala, ewedu, swallow, egusi, efo riro, beans, plantain, dodo, zobo, abeg, oya, usual, keep am, yes, no, correct, wait, add, change, cancel";
function gather(action, prompt, digits = false) {
  const enhanced = process.env.TWILIO_ENHANCED_SPEECH === "true" ? ' enhanced="true" speechModel="phone_call"' : "";
  return `<Gather input="speech${digits ? " dtmf" : ""}" action="${action}" method="POST" timeout="6" speechTimeout="auto" maxSpeechTime="20" language="en-NG" hints="${HINTS}" bargeIn="true" actionOnEmptyResult="true" profanityFilter="false"${enhanced}${digits ? ' numDigits="1"' : ""}><Say>${escapeXml(prompt)}</Say></Gather>`;
}
function confirmOrder(order, confirmed) {
  order.confirmed = confirmed === true;
  if (confirmed === true && order.pivot && !order.pivotApplied) applyPivot(order);
  if (confirmed === true && order.bargain && !order.bargain.accepted && order.bargain.offer < order.listTotal) order.total = order.bargain.counter;
  order.status = confirmed === true ? (order.reservation ? "Reserved" : "New") : "Needs callback";
  order.receipt = receiptText(order);
  return order;
}

export const server = http.createServer(async (req, res) => {
  // Vercel pages call this Fly API cross origin, so answer preflights and
  // tag every response for allowed ShopVoice origins only.
  res.corsHeaders = corsHeaders(req.headers.origin);
  try {
    const url = new URL(req.url, "http://localhost");

    if (req.method === "OPTIONS" && (url.pathname.startsWith("/api/") || url.pathname === "/health")) {
      if (!res.corsHeaders["access-control-allow-origin"]) return send(res, "text/plain", "Origin not allowed", 403);
      res.writeHead(204, { "cache-control": "no-store", ...res.corsHeaders });
      return res.end();
    }

    if (url.pathname === "/health") {
      return sendJson(res, { ok: true, service: "ShopVoice", orders: orders.length });
    }
    if (url.pathname === "/api/menu") return sendJson(res, MENU);
    if (url.pathname === "/api/proof") {
      // ASR methodology and results, isolation and idempotency proof,
      // payment link fallback state and the simulator latency
      // waterfall. Honest flags ride along: no live number, nothing
      // sent, latency assumed not measured.
      return sendJson(res, buildProofManifest());
    }
    if (url.pathname === "/api/asr/benchmark") {
      // Synthetic Nigerian ASR benchmark. Hand written mishearings,
      // labelled as such in every field that matters. No live Twilio
      // number and no real caller recording sits behind these numbers.
      return sendJson(res, runSyntheticAsrBenchmark());
    }
    if (url.pathname === "/api/asr/noise-benchmark") {
      // Synthetic noisy shop benchmark: generator hum, market chatter
      // and traffic at labelled SNR levels, modelled transcript
      // damage scored by the real parser. No audio, no speech engine,
      // no live number. Rows are left out here to keep the payload
      // readable; npm run benchmark:noise prints the same summary.
      const { rows, ...noise } = runNoiseBenchmark();
      return sendJson(res, noise);
    }
    if (url.pathname === "/api/readiness/live") {
      // Live number config readiness, presence and format only. No
      // secret value leaves the server, a configured number is
      // masked, and live stays false until an outside phone completes
      // the full order loop. Same code as npm run check:live.
      return sendJson(res, buildLiveReadiness());
    }
    if (url.pathname === "/api/orders") {
      const guard = guardOrReply(req, res);
      if (!guard) return;
      return sendJson(res, tenantOrders(guard.tenantId).map(publicOrder));
    }
    if (url.pathname === "/api/report") {
      const guard = guardOrReply(req, res);
      if (!guard) return;
      return sendJson(res, { ...dailyReport(tenantOrders(guard.tenantId)), tenantId: guard.tenantId, role: guard.role, readOnly: guard.readOnly });
    }

    // Live Call Monitor. Simulator until a live Twilio number is connected:
    // same Conversation Relay event shapes, deterministic zero key brain.
    if (url.pathname === "/api/monitor/session") {
      const guard = guardOrReply(req, res);
      if (!guard) return;
      return sendJson(res, buildRelaySession(url.searchParams.get("phrase") || undefined));
    }
    if (url.pathname === "/api/monitor/telephony-debug") {
      // Telephony debug panel data: simulated Call SID, ASR
      // confidence per caller turn, latency per turn. Simulator
      // assumptions only, session guarded like the monitor APIs.
      const guard = guardOrReply(req, res);
      if (!guard) return;
      return sendJson(res, buildRelaySession(url.searchParams.get("phrase") || undefined).telephonyDebug);
    }
    if (url.pathname === "/api/monitor/simulate" && req.method === "POST") {
      const guard = guardOrReply(req, res);
      if (!guard) return;
      const input = JSON.parse((await readBody(req)) || "{}");
      return sendJson(res, buildRelaySession(String(input.phrase || "").slice(0, 500) || undefined));
    }
    if (url.pathname === "/api/monitor/relay-event" && req.method === "POST") {
      // Mock simulator intake, session guarded like the other monitor
      // APIs. A real Conversation Relay websocket must instead verify
      // the Twilio signature. See docs/twilio-number-readiness.md.
      const guard = guardOrReply(req, res);
      if (!guard) return;
      const input = JSON.parse((await readBody(req)) || "{}");
      const result = acceptRelayEvent(input);
      return sendJson(res, result, result.ok ? 200 : 400);
    }

    if (url.pathname === "/api/payment/sandbox/webhook" && req.method === "POST") {
      // Sandbox settlement webhook simulator. Session guarded and
      // tenant scoped, so a slip can only be settled in sandbox by
      // its own shop session, demo tenant included because no live
      // money exists here. A payload claiming live is refused by
      // the sandbox itself. A real provider webhook must instead
      // verify the provider signature. See payment-settlement.js.
      const input = JSON.parse((await readBody(req)) || "{}");
      const reference = String(input.reference || input.data?.reference || "");
      const order = orders.find((item) => paymentSandbox.stateFor(item).reference === reference);
      if (!order) {
        const result = paymentSandbox.handleWebhook(input);
        return sendJson(res, result, result.status || 404);
      }
      const guard = guardOrReply(req, res, { tenantId: order.tenantId || DEMO_TENANT_ID });
      if (!guard) return;
      const result = paymentSandbox.handleWebhook(input);
      return sendJson(res, { ...result, order: publicOrder(order) }, result.status || 200);
    }

    if (url.pathname === "/api/auth/methods") {
      return sendJson(res, {
        primary: "whatsapp",
        channels: Object.keys(CHANNEL_LABELS),
        google: firebaseConfigured(),
        googleProvider: "firebase",
        demoShop: true,
        demoTenant: DEMO_TENANT_ID,
        demoReadOnly: true,
        ownerApisRequireSession: true,
        whatsappReceiptSenderConfigured: whatsappSenderConfigured(),
        liveTwilioNumber: false,
      });
    }
    if (url.pathname === "/api/auth/demo" && req.method === "POST") {
      return sendJson(res, { ok: true, session: sessions.issue(demoSession()) });
    }
    if (url.pathname === "/api/auth/firebase-config") {
      const config = firebaseWebConfig();
      if (!config) return sendJson(res, { ok: false, configured: false, error: "Google sign in is optional and not switched on for this shop yet. WhatsApp code above is the main road, or try the demo shop." }, 501);
      return sendJson(res, { ok: true, configured: true, config });
    }
    if (url.pathname === "/api/auth/google" && req.method === "POST") {
      try {
        const input = JSON.parse((await readBody(req)) || "{}");
        const user = await verifyFirebaseIdToken(input.idToken);
        return sendJson(res, { ok: true, session: sessions.issue(googleSession(user)) });
      } catch (error) {
        return sendJson(res, { ok: false, error: error.message || "Google sign in did not finish. Try WhatsApp code or the demo shop." }, firebaseConfigured() ? 401 : 501);
      }
    }
    if (url.pathname === "/api/auth/start" && req.method === "POST") {
      const input = JSON.parse((await readBody(req)) || "{}");
      const made = createChallenge({ phone: input.phone, channel: input.channel || "whatsapp" });
      if (!made.ok) return sendJson(res, { ok: false, error: made.error }, 400);
      let delivery = null;
      try {
        delivery = await deliverCode({ phone: made.challenge.phone, channel: made.challenge.channel, code: made.code });
      } catch {
        const fallback = fallbackChannel(made.challenge.channel);
        return sendJson(res, {
          ok: false,
          error: fallback
            ? `${CHANNEL_LABELS[made.challenge.channel]} did not go through. Try ${CHANNEL_LABELS[fallback].toLowerCase()} instead.`
            : "The code did not go through. Try again, or open the demo shop.",
          fallback,
        }, 502);
      }
      if (!delivery) {
        return sendJson(res, {
          ok: false,
          error: "Code sending is not switched on for this deployment yet, so no code was sent. Try the demo shop, it needs no signup.",
          fallback: fallbackChannel(made.challenge.channel),
        }, 501);
      }
      authChallenges.set(made.challenge.id, made.challenge);
      return sendJson(res, {
        ok: true,
        challengeId: made.challenge.id,
        channel: made.challenge.channel,
        maskedPhone: maskPhone(made.challenge.phone),
        delivery,
        ...(delivery === "demo" ? { demoCode: made.code } : {}),
      });
    }
    if (url.pathname === "/api/auth/verify" && req.method === "POST") {
      const input = JSON.parse((await readBody(req)) || "{}");
      const challenge = authChallenges.get(String(input.challengeId || ""));
      const result = verifyChallenge(challenge, input.code);
      if (!result.ok) return sendJson(res, { ok: false, error: result.error }, 400);
      authChallenges.delete(challenge.id);
      return sendJson(res, { ok: true, session: sessions.issue(phoneSession(result.phone, result.channel)) });
    }


    if (url.pathname === "/api/cycle" && req.method === "POST") {
      const body = JSON.parse((await readBody(req)) || "{}");
      const phrase = String(body.phrase || "Two jollof, one cold zobo. My pikin get groundnut allergy abeg.");
      const slips = [parseOrderForCycle(phrase), parseOrderForCycle("One jollof and one cold zobo")];
      return sendJson(res, {
        allergy: allergyGuard(phrase),
        group: groupOrderMerger(slips),
        missed: missedCallValue([
          { caller: "Demo caller A", status: "missed", total: 7800, at: Date.now() - 12 * 60000 },
          { caller: "Demo caller B", status: "Needs callback", total: 3500, at: Date.now() - 4 * 60000 },
        ]),
        note: "Seeded demo slips. No live Twilio number is claimed and no real caller is contacted.",
      });
    }
    if (url.pathname === "/api/simulate" && req.method === "POST") {
      const input = JSON.parse((await readBody(req)) || "{}");
      const text = String(input.text || "").slice(0, 500);
      // Caller simulation stays open so judges can order with no signup.
      // The slip lands in the demo tenant, unless a signed in owner or
      // demo session is attached, then it lands in that session tenant.
      const session = sessionFromRequest(req);
      const tenantId = session?.tenantId || DEMO_TENANT_ID;
      const { order, parsed } = createOrder({
        caller: String(input.caller || "Demo caller").slice(0, 80),
        text,
        source: "Simulated call",
        tenantId,
      });
      return sendJson(res, { order: publicOrder(order), reply: buildReply(parsed), report: dailyReport(tenantOrders(tenantId)) });
    }

    const confirmMatch = url.pathname.match(/^\/api\/orders\/([^/]+)\/confirm$/);
    if (confirmMatch && req.method === "POST") {
      const input = JSON.parse((await readBody(req)) || "{}");
      const order = orders.find((item) => item.id === decodeURIComponent(confirmMatch[1]));
      if (!order) return sendJson(res, { error: "Order not found" }, 404);
      // Caller confirmation is open for the demo tenant simulation.
      // A slip in an owner tenant needs that owner session, so knowing
      // an order id is never enough to confirm another shop order.
      if ((order.tenantId || DEMO_TENANT_ID) !== DEMO_TENANT_ID) {
        const guard = guardOrReply(req, res, { tenantId: order.tenantId });
        if (!guard) return;
      }
      const speech = String(input.text || "").slice(0, 500);
      const interruption = classifyInterruption(speech);
      if (interruption.type === "revise") {
        mergeRevision(order, interruption);
        order.text = `${order.text} | correction: ${speech}`;
        order.receipt = receiptText(order);
        return sendJson(res, { order: publicOrder(order), reply: revisedReply(order), needsConfirmation: true, report: dailyReport(tenantOrders(order.tenantId || DEMO_TENANT_ID)) });
      }
      if (interruption.type === "pause") return sendJson(res, { order: publicOrder(order), reply: repromptReply(1, order.pidgin), needsConfirmation: true });
      if (interruption.type === "cancel") {
        order.status = "Cancelled"; order.confirmed = false; order.receipt = receiptText(order);
        return sendJson(res, { order: publicOrder(order), reply: confirmationReply(order, false), needsConfirmation: false, report: dailyReport(tenantOrders(order.tenantId || DEMO_TENANT_ID)) });
      }
      const confirmed = isConfirmation(speech, String(input.digits || ""));
      if (confirmed === null) {
        order.confirmAttempts = (order.confirmAttempts || 0) + 1;
        if (order.confirmAttempts >= 2) confirmOrder(order, false);
        return sendJson(res, { order: publicOrder(order), reply: repromptReply(order.confirmAttempts, order.pidgin), needsConfirmation: order.status === "Awaiting confirmation", report: dailyReport(tenantOrders(order.tenantId || DEMO_TENANT_ID)) });
      }
      confirmOrder(order, confirmed);
      return sendJson(res, { order: publicOrder(order), reply: confirmationReply(order, order.confirmed), needsConfirmation: false, report: dailyReport(tenantOrders(order.tenantId || DEMO_TENANT_ID)) });
    }

    const statusMatch = url.pathname.match(/^\/api\/orders\/([^/]+)\/status$/);
    if (statusMatch && req.method === "POST") {
      const input = JSON.parse((await readBody(req)) || "{}");
      const order = orders.find((item) => item.id === decodeURIComponent(statusMatch[1]));
      if (!order) return sendJson(res, { error: "Order not found" }, 404);
      const guard = guardOrReply(req, res, { action: "write", tenantId: order.tenantId || DEMO_TENANT_ID });
      if (!guard) return;
      if (!STATUSES.includes(input.status)) return sendJson(res, { error: "Unknown status" }, 400);
      if (input.status === "New" && order.pivot && !order.pivotApplied) applyPivot(order);
      if (input.status === "New" && order.bargain && !order.bargain.accepted && order.bargain.offer < order.listTotal) order.total = order.bargain.counter;
      order.status = input.status;
      if (["New", "Reserved"].includes(input.status)) order.confirmed = true;
      order.receipt = receiptText(order);
      return sendJson(res, { order: publicOrder(order) });
    }

    const receiptMatch = url.pathname.match(/^\/api\/orders\/([^/]+)\/receipt\/send$/);
    if (receiptMatch && req.method === "POST") {
      await readBody(req);
      const order = orders.find((item) => item.id === decodeURIComponent(receiptMatch[1]));
      if (!order) return sendJson(res, { error: "Order not found" }, 404);
      const guard = guardOrReply(req, res, { action: "write", tenantId: order.tenantId || DEMO_TENANT_ID });
      if (!guard) return;
      // External dispatch, honest by construction. Refuses with the
      // exact prepared message and reason until a WhatsApp sender is
      // configured and the caller opted in. A repeat press for the
      // same exact receipt returns the recorded SID and dispatches
      // nothing. Failure stays Prepared, not sent, and may be retried.
      const result = await receiptDispatcher.dispatch(order);
      if (!result.ok) return sendJson(res, { ...result, order: publicOrder(order) }, 409);
      order.receipt = receiptText(order);
      return sendJson(res, { ...result, order: publicOrder(order) });
    }

    if (url.pathname.startsWith("/twilio/")) {
      // Webhook signature readiness. The validator is implemented and
      // tested; enforcement switches on with TWILIO_VALIDATE_SIGNATURE
      // =true plus the auth token, the day a live number exists.
      // Until then unsigned synthetic payloads are accepted, because
      // no live number can be impersonated yet. When enforced, a bad
      // or missing X-Twilio-Signature gets 403 before any slip, call
      // session or caller number is trusted. The body is read once
      // here and handed to the handlers below.
      const signature = signatureMode();
      if (req.method === "POST") {
        req.twilioParams = new URLSearchParams(await readBody(req));
        if (signature.enforced) {
          const signedUrl = webhookUrlFor({ pathname: url.pathname, headers: req.headers });
          const valid = verifyTwilioSignature({
            authToken: process.env.TWILIO_AUTH_TOKEN,
            url: signedUrl,
            params: req.twilioParams,
            signature: req.headers["x-twilio-signature"],
          });
          if (!valid) {
            if (url.pathname === "/twilio/status") {
              return sendJson(res, { ok: false, error: "Invalid Twilio signature. Nothing changed." }, 403);
            }
            return send(res, "text/xml", twiml("<Say>Sorry, this call could not be verified. The shop will call you back.</Say>"), 403);
          }
        }
      } else if (signature.enforced) {
        // Twilio signs the full URL on GET webhooks. ShopVoice webhooks
        // are configured POST in the console, so a GET while enforced
        // is refused instead of guessed at.
        return send(res, "text/xml", twiml("<Say>Sorry, this call could not be verified. The shop will call you back.</Say>"), 403);
      }
    }

    if (url.pathname === "/twilio/voice") {
      // Greeting only. No slip is created here, so a retried voice
      // webhook can never duplicate an order. The session records
      // that this CallSid was greeted.
      const params = req.method === "POST" ? (req.twilioParams || new URLSearchParams()) : new URLSearchParams();
      const callSid = params.get("CallSid") || url.searchParams.get("CallSid") || "";
      if (callSid) callSessions.start(callSid, { caller: params.get("From") || "Phone caller" });
      return send(res, "text/xml", twiml(gather("/twilio/order", "Welcome to Mama T Kitchen. Wetin you wan order today? You fit talk anytime, I dey listen.")));
    }

    if (url.pathname === "/twilio/order" && req.method === "POST") {
      const params = req.twilioParams || new URLSearchParams();
      const callSid = params.get("CallSid") || `call-${Date.now()}`;
      const speech = params.get("SpeechResult") || "";
      const confidence = Number(params.get("Confidence") || 1);
      const session = callSessions.start(callSid, { caller: params.get("From") || "Phone caller" });

      // Retry of the order webhook for a call that already has a
      // slip: return the same readback, create nothing. This holds
      // whether the slip is awaiting confirmation or already closed.
      if (session.orderId) {
        const existing = orders.find((item) => item.id === session.orderId);
        if (existing && existing.status === "Awaiting confirmation") {
          return send(res, "text/xml", twiml(gather("/twilio/confirm", buildReply({ ...existing, ok: existing.items.length > 0 }), true)));
        }
        if (existing) {
          return send(res, "text/xml", twiml(`<Say>${escapeXml(session.outcome || confirmationReply(existing, existing.confirmed))}</Say>`));
        }
      }
      if (session.outcome) {
        return send(res, "text/xml", twiml(`<Say>${escapeXml(session.outcome)}</Say>`));
      }

      const parsedPreview = parseOrder(speech, { caller: params.get("From") || "Phone caller" });
      if ((!parsedPreview.ok || confidence < 0.35) && !session.orderAttempts) {
        session.orderAttempts = 1;
        session.stage = "reprompt_order";
        callSessions.touch(session);
        return send(res, "text/xml", twiml(gather("/twilio/order", "Abeg, I no hear the order clear. Talk am like this: two jollof and one cold zobo.")));
      }
      const { order, parsed } = createOrder({
        caller: params.get("From") || "Phone caller",
        text: speech,
        source: "Twilio call",
      });
      order.callSid = callSid;
      session.orderId = order.id;
      session.stage = parsed.ok ? "awaiting_confirmation" : "callback";
      callSessions.touch(session);
      if (!parsed.ok) {
        session.outcome = repromptReply(2, parsed.pidgin);
        return send(res, "text/xml", twiml(`<Say>${escapeXml(session.outcome)}</Say>`));
      }
      return send(res, "text/xml", twiml(gather("/twilio/confirm", buildReply(parsed), true)));
    }

    if (url.pathname === "/twilio/confirm" && req.method === "POST") {
      const params = req.twilioParams || new URLSearchParams();
      const callSid = params.get("CallSid") || "";
      const session = callSessions.get(callSid);
      const order = orders.find((item) => item.id === session?.orderId);
      if (!session || !order) {
        return send(res, "text/xml", twiml("<Say>Sorry, I could not find that order. The shop will call you back.</Say>"));
      }
      const speech = params.get("SpeechResult") || "";
      const digits = params.get("Digits") || "";
      // A retried confirmation webhook carries the same speech and
      // digits. Return the recorded reply without applying the
      // correction, confirmation or cancel a second time.
      const fingerprint = callEventFingerprint(["confirm", speech, digits]);
      // A closed call stays closed. Even a replay of an earlier
      // correction gets the terminal outcome, never a fresh prompt
      // that could resurrect a dropped or confirmed slip.
      if (session.outcome && order.status !== "Awaiting confirmation") {
        return send(res, "text/xml", twiml(`<Say>${escapeXml(session.outcome)}</Say>`));
      }
      const recorded = session.processedEvents.get(fingerprint);
      if (recorded) return send(res, "text/xml", recorded);
      const remember = (xml) => {
        session.processedEvents.set(fingerprint, xml);
        callSessions.touch(session);
        return send(res, "text/xml", xml);
      };
      const interruption = digits ? { type: "none" } : classifyInterruption(speech);
      if (interruption.type === "revise") {
        mergeRevision(order, interruption);
        order.text = `${order.text} | correction: ${speech}`;
        order.receipt = receiptText(order);
        session.confirmAttempts = 0;
        session.stage = "awaiting_confirmation";
        return remember(twiml(gather("/twilio/confirm", revisedReply(order), true)));
      }
      if (interruption.type === "pause") {
        return remember(twiml(gather("/twilio/confirm", order.pidgin ? "No wahala, I dey wait. When you ready, talk yes or press 1. You fit correct the order too." : "No problem, I will wait. When ready, say yes or press 1. You can correct the order too.", true)));
      }
      if (interruption.type === "cancel") {
        order.status = "Cancelled"; order.confirmed = false; order.receipt = receiptText(order);
        session.stage = "cancelled";
        session.outcome = confirmationReply(order, false);
        return remember(twiml(`<Say>${escapeXml(session.outcome)}</Say>`));
      }
      const confirmed = isConfirmation(speech, digits);
      if (confirmed === null) {
        session.confirmAttempts = (session.confirmAttempts || 0) + 1;
        order.confirmAttempts = session.confirmAttempts;
        if (session.confirmAttempts >= 2) {
          confirmOrder(order, false);
          session.stage = "callback";
          session.outcome = repromptReply(2, order.pidgin);
          return remember(twiml(`<Say>${escapeXml(session.outcome)}</Say>`));
        }
        return remember(twiml(gather("/twilio/confirm", repromptReply(1, order.pidgin), true)));
      }
      confirmOrder(order, confirmed);
      session.stage = confirmed ? "confirmed" : "callback";
      session.outcome = confirmationReply(order, order.confirmed);
      return remember(twiml(`<Say>${escapeXml(session.outcome)}</Say>`));
    }

    if (url.pathname === "/twilio/status" && req.method === "POST") {
      // Call status callback. A terminal status closes the call: an
      // unconfirmed slip becomes Needs callback, a confirmed slip
      // stays with the kitchen, and duplicates change nothing.
      // Production must validate the Twilio signature before this
      // CallSid is trusted. See docs/twilio-number-readiness.md.
      const params = req.twilioParams || new URLSearchParams();
      const callSid = params.get("CallSid") || "";
      const callStatus = params.get("CallStatus") || "";
      const session = callSessions.get(callSid);
      if (!session) {
        return sendJson(res, { ok: true, recorded: false, reason: "Unknown call. Nothing changed." });
      }
      const order = orders.find((item) => item.id === session.orderId) || null;
      const result = applyCallDrop(order, callStatus);
      if (isTerminalCallStatus(callStatus)) {
        session.stage = order?.confirmed ? "confirmed" : order?.status === "Cancelled" ? "cancelled" : "callback";
        session.dropped = Boolean(order?.callDropped);
        if (!session.outcome && order && !order.confirmed) {
          session.outcome = "The call ended before confirmation, so the shop will call you back.";
        }
      }
      callSessions.touch(session);
      return sendJson(res, {
        ok: true,
        recorded: true,
        callStatus: String(callStatus).toLowerCase(),
        changed: result.changed,
        reason: result.reason,
        order: order ? { id: order.id, status: order.status, confirmed: order.confirmed } : null,
      });
    }

    const routes = { "/": "index.html", "/order": "order.html", "/counter": "counter.html", "/report": "report.html", "/menu": "menu.html", "/signin": "signin.html", "/monitor": "monitor.html", "/readiness": "readiness.html", "/proof": "proof.html" };
    const file = routes[url.pathname] || url.pathname.slice(1);
    if (!["index.html", "order.html", "counter.html", "report.html", "menu.html", "signin.html", "monitor.html", "readiness.html", "proof.html", "app.js", "style.css", "logo.svg", "llms.txt", "verified.json", "motion.css", "motion.js", "sleek-3d.css", "sleek-3d.js", "images/jollof-rice.jpg"].includes(file)) {
      return send(res, "text/plain", "Not found", 404);
    }
    const types = {
      ".css": "text/css",
      ".js": "text/javascript",
      ".svg": "image/svg+xml",
      ".txt": "text/plain; charset=utf-8",
      ".json": "application/json",
      ".jpg": "image/jpeg",
    };
    const type = types[path.extname(file)] || "text/html";
    return send(res, type, fs.readFileSync(path.join(publicDir, file)));
  } catch (error) {
    return sendJson(res, { error: "Something went wrong" }, 500);
  }
});

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const port = process.env.PORT || 4173;
  server.listen(port, () => console.log(`ShopVoice http://localhost:${port}`));
}
