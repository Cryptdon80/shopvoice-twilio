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
import { sendWhatsAppReceipt, whatsappReceiptState, whatsappSenderConfigured } from "./receipt.js";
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
const pendingByCall = new Map();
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
  return { ...order, receiptDelivery: whatsappReceiptState(order) };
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
    caller: caller || "Phone caller",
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
  orders = orders.slice(0, 50);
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
      // Refuses with the exact prepared message and reason until a
      // WhatsApp sender is configured and the caller opted in. Only an
      // explicit owner press on a ready receipt reaches Twilio.
      const result = await sendWhatsAppReceipt(order);
      if (!result.ok) return sendJson(res, { ...result, order: publicOrder(order) }, 409);
      order.receiptMessageSid = result.messageSid;
      order.receiptSentAt = new Date().toISOString();
      return sendJson(res, { ...result, order: publicOrder(order) });
    }

    if (url.pathname === "/twilio/voice") {
      return send(res, "text/xml", twiml(gather("/twilio/order", "Welcome to Mama T Kitchen. Wetin you wan order today? You fit talk anytime, I dey listen.")));
    }

    if (url.pathname === "/twilio/order" && req.method === "POST") {
      const params = new URLSearchParams(await readBody(req));
      const callSid = params.get("CallSid") || `call-${Date.now()}`;
      const speech = params.get("SpeechResult") || "";
      const confidence = Number(params.get("Confidence") || 1);
      const prior = pendingByCall.get(callSid);
      const parsedPreview = parseOrder(speech, { caller: params.get("From") || "Phone caller" });
      if ((!parsedPreview.ok || confidence < 0.35) && !prior?.orderAttempts) {
        pendingByCall.set(callSid, { orderAttempts: 1 });
        return send(res, "text/xml", twiml(gather("/twilio/order", "Abeg, I no hear the order clear. Talk am like this: two jollof and one cold zobo.")));
      }
      const { order, parsed } = createOrder({
        caller: params.get("From") || "Phone caller",
        text: speech,
        source: "Twilio call",
      });
      if (!parsed.ok) {
        pendingByCall.delete(callSid);
        return send(res, "text/xml", twiml(`<Say>${escapeXml(repromptReply(2, parsed.pidgin))}</Say>`));
      }
      pendingByCall.set(callSid, { orderId: order.id, confirmAttempts: 0 });
      return send(res, "text/xml", twiml(gather("/twilio/confirm", buildReply(parsed), true)));
    }

    if (url.pathname === "/twilio/confirm" && req.method === "POST") {
      const params = new URLSearchParams(await readBody(req));
      const callSid = params.get("CallSid") || "";
      const pending = pendingByCall.get(callSid);
      const order = orders.find((item) => item.id === pending?.orderId);
      if (!order) {
        pendingByCall.delete(callSid);
        return send(res, "text/xml", twiml("<Say>Sorry, I could not find that order. The shop will call you back.</Say>"));
      }
      const speech = params.get("SpeechResult") || "";
      const digits = params.get("Digits") || "";
      const interruption = digits ? { type: "none" } : classifyInterruption(speech);
      if (interruption.type === "revise") {
        mergeRevision(order, interruption);
        order.text = `${order.text} | correction: ${speech}`;
        order.receipt = receiptText(order);
        pending.confirmAttempts = 0;
        return send(res, "text/xml", twiml(gather("/twilio/confirm", revisedReply(order), true)));
      }
      if (interruption.type === "pause") {
        return send(res, "text/xml", twiml(gather("/twilio/confirm", order.pidgin ? "No wahala, I dey wait. When you ready, talk yes or press 1. You fit correct the order too." : "No problem, I will wait. When ready, say yes or press 1. You can correct the order too.", true)));
      }
      if (interruption.type === "cancel") {
        pendingByCall.delete(callSid);
        order.status = "Cancelled"; order.confirmed = false; order.receipt = receiptText(order);
        return send(res, "text/xml", twiml(`<Say>${escapeXml(confirmationReply(order, false))}</Say>`));
      }
      const confirmed = isConfirmation(speech, digits);
      if (confirmed === null) {
        pending.confirmAttempts = (pending.confirmAttempts || 0) + 1;
        order.confirmAttempts = pending.confirmAttempts;
        if (pending.confirmAttempts >= 2) {
          pendingByCall.delete(callSid);
          confirmOrder(order, false);
          return send(res, "text/xml", twiml(`<Say>${escapeXml(repromptReply(2, order.pidgin))}</Say>`));
        }
        return send(res, "text/xml", twiml(gather("/twilio/confirm", repromptReply(1, order.pidgin), true)));
      }
      pendingByCall.delete(callSid);
      confirmOrder(order, confirmed);
      return send(res, "text/xml", twiml(`<Say>${escapeXml(confirmationReply(order, order.confirmed))}</Say>`));
    }

    const routes = { "/": "index.html", "/order": "order.html", "/counter": "counter.html", "/report": "report.html", "/menu": "menu.html", "/signin": "signin.html", "/monitor": "monitor.html", "/readiness": "readiness.html" };
    const file = routes[url.pathname] || url.pathname.slice(1);
    if (!["index.html", "order.html", "counter.html", "report.html", "menu.html", "signin.html", "monitor.html", "readiness.html", "app.js", "style.css", "logo.svg", "llms.txt"].includes(file)) {
      return send(res, "text/plain", "Not found", 404);
    }
    const types = {
      ".css": "text/css",
      ".js": "text/javascript",
      ".svg": "image/svg+xml",
      ".txt": "text/plain; charset=utf-8",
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
