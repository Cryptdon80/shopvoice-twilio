const money = (value) => "₦" + Number(value || 0).toLocaleString("en-NG");

// Split deploy: Vercel serves these pages, Fly serves the API and Twilio
// webhooks. On Fly itself and on localhost the API is same origin. Every
// other host (the Vercel site) talks to Fly, which allows ShopVoice Vercel
// origins through CORS. If Fly cannot be reached, a clearly labelled demo
// fallback keeps the order flow working in the browser. Nothing in demo
// fallback is sent to a real kitchen.
const FLY_API_BASE = "https://shopvoice-twilio.fly.dev";
function apiBase(hostname = location.hostname) {
  if (!hostname || hostname === "localhost" || hostname === "127.0.0.1" || hostname === "shopvoice-twilio.fly.dev") return "";
  return FLY_API_BASE;
}
async function apiFetch(path, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const session = readShopVoiceSession();
    const headers = { ...(options.headers || {}) };
    if (session?.token && !headers.authorization) headers.authorization = `Bearer ${session.token}`;
    return await fetch(apiBase() + path, {
      credentials: "include",
      ...options,
      headers,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}
async function apiJson(path, options = {}) {
  const response = await apiFetch(path, options);
  if (!response.ok) {
    const error = new Error(`API ${response.status}`);
    error.status = response.status;
    try { error.body = await response.json(); } catch {}
    throw error;
  }
  return response.json();
}
window.ShopVoiceApi = { base: apiBase, fetch: apiFetch, json: apiJson, FLY_API_BASE };
// Signed in indicator: sign in saves shopvoice_session, every page reads it.
// Without this the nav kept saying Sign in after Google, WhatsApp, or demo.
function readShopVoiceSession() {
  try {
    const raw = localStorage.getItem("shopvoice_session") || sessionStorage.getItem("shopvoice_session");
    if (!raw) return null;
    const session = JSON.parse(raw);
    if (!session || (!session.token && session.role !== "demo")) return null;
    if (session.createdAt && Date.now() - session.createdAt > 7 * 24 * 60 * 60 * 1000) return null;
    return session;
  } catch { return null; }
}
function paintSignedInNav() {
  const session = readShopVoiceSession();
  if (!session) return;
  const who = session.name || session.email || session.phone || session.shop || "Signed in";
  const short = String(who).split("@")[0].slice(0, 18);
  document.querySelectorAll('a[href="/signin"]').forEach((link) => {
    const label = session.role === "demo" ? "Demo shop" : `Signed in · ${short}`;
    link.innerHTML = `<span>${label.replace(/[<>&"]/g, "")}</span><span class="menu-arrow" aria-hidden="true">&#8594;</span>`;
    link.href = "/counter";
    link.classList.add("signedin");
    link.title = session.label || "Signed in";
    link.removeAttribute("aria-current");
  });
  document.querySelectorAll(".desknav, .mobilemenu").forEach((nav) => {
    if (nav.querySelector(".signout")) return;
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "signout"; btn.textContent = "Sign out";
    btn.addEventListener("click", () => {
      try { localStorage.removeItem("shopvoice_session"); sessionStorage.removeItem("shopvoice_session"); } catch {}
      location.href = "/signin";
    });
    const live = nav.querySelector(".live");
    if (live) nav.insertBefore(btn, live); else nav.appendChild(btn);
  });
  const msg = document.querySelector("#auth-msg");
  if (msg && location.pathname.includes("signin")) {
    msg.textContent = `${session.label || "Signed in."} You are already in. Opening your counter...`;
    msg.classList.add("ok");
    setTimeout(() => { location.href = "/counter"; }, 900);
  }
}
window.ShopVoiceSession = { read: readShopVoiceSession, paint: paintSignedInNav };

// Tenant guard for Counter, Report and Monitor. The API enforces the
// same rule server side. This paint step only gives a clear path:
// sign in to your shop, or try the read only demo tenant. No session,
// no owner data, and no silent demo fallback dressed as your shop.
const PROTECTED_PAGES = ["counter", "report", "monitor"];
function isProtectedPage() {
  return PROTECTED_PAGES.includes(document.body?.dataset?.page || "");
}
function guardIcon() {
  return '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="15" r="1.8" fill="currentColor"/></svg>';
}
function showTenantGuard(message) {
  if (!isProtectedPage()) return;
  document.body.classList.add("guard-locked");
  let box = document.querySelector("#tenant-guard");
  if (!box) {
    box = document.createElement("section");
    box.id = "tenant-guard";
    box.className = "tenantguard";
    const hero = document.querySelector(".pagehero");
    if (hero) hero.after(box); else document.querySelector("main")?.prepend(box);
  }
  box.innerHTML = `
    <div class="tenantguard-icon">${guardIcon()}</div>
    <div>
      <small>SHOP SESSION NEEDED</small>
      <h2>Sign in to your shop, or try the demo.</h2>
      <p>${message || "Counter, report and monitor show one shop tenant only. Owners sign in with a WhatsApp code or Google. Judges can open the labelled demo tenant, read only, with no signup."}</p>
      <div class="tenantguard-actions">
        <a class="tenantguard-primary" href="/signin">Sign in to your shop</a>
        <button class="tenantguard-demo" type="button" id="guard-demo">Try demo shop, read only</button>
      </div>
      <p class="tenantguard-note" id="guard-note">Demo tenant is Mama T Kitchen sample data. It cannot work real slips or send receipts.</p>
    </div>`;
  box.querySelector("#guard-demo")?.addEventListener("click", async () => {
    const note = box.querySelector("#guard-note");
    note.textContent = "Opening the demo tenant...";
    try {
      const result = await apiJson("/api/auth/demo", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      localStorage.setItem("shopvoice_session", JSON.stringify(result.session));
      sessionStorage.setItem("shopvoice_session", JSON.stringify(result.session));
      location.reload();
    } catch {
      note.textContent = "Demo tenant could not be opened because the API is unreachable. Nothing was signed in.";
    }
  });
}
function paintTenantBanner() {
  if (!isProtectedPage()) return true;
  const session = readShopVoiceSession();
  if (!session) { showTenantGuard(); return false; }
  document.body.classList.remove("guard-locked");
  if (!document.querySelector("#tenant-banner")) {
    const banner = document.createElement("p");
    banner.id = "tenant-banner";
    banner.className = session.role === "demo" ? "tenantbanner tenantbanner-demo" : "tenantbanner";
    banner.textContent = session.role === "demo"
      ? "Demo tenant · Mama T Kitchen sample data · read only. Sign in to work your own shop slips."
      : `Your shop tenant · ${session.shop || "Signed in"} · only this shop orders are shown.`;
    const hero = document.querySelector(".pagehero");
    if (hero) hero.after(banner);
  }
  return true;
}
window.ShopVoiceGuard = { paint: paintTenantBanner, show: showTenantGuard, isProtectedPage };
document.addEventListener("DOMContentLoaded", () => { paintSignedInNav(); paintTenantBanner(); });
paintSignedInNav();


const DEMO_MENU = [
  { id: "jollof", name: "Jollof rice and chicken", price: 3500, aliases: ["jollof rice and chicken", "jollof rice", "jollof"] },
  { id: "friedrice", name: "Fried rice and chicken", price: 3500, aliases: ["fried rice and chicken", "fried rice"] },
  { id: "whiterice", name: "White rice and stew", price: 3000, aliases: ["white rice and stew", "rice and stew", "white rice"] },
  { id: "amala", name: "Amala with ewedu", price: 3000, aliases: ["amala with ewedu", "amala and ewedu", "amala ewedu", "amala"] },
  { id: "egusi", name: "Swallow with egusi", price: 3200, aliases: ["swallow with egusi", "swallow and egusi", "egusi soup", "egusi"] },
  { id: "efo", name: "Swallow with efo riro", price: 3200, aliases: ["swallow with efo riro", "swallow and efo riro", "efo riro soup", "efo riro", "efo"] },
  { id: "beans", name: "Beans porridge", price: 2000, aliases: ["beans porridge", "beans"] },
  { id: "plantain", name: "Fried plantain", price: 1200, aliases: ["fried plantain", "plantain", "dodo"] },
  { id: "zobo", name: "Cold zobo", price: 800, aliases: ["cold zobo", "zobo"] },
];
const DEMO_NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, wan: 1, tu: 2, too: 2, tri: 3, tree: 3, a: 1, an: 1 };
let demoSequence = 2001;
const demoOrders = [
  { id: "DEMO-1042", caller: "Demo caller", text: "Abeg, two jollof and one cold zobo", items: [{ id: "jollof", name: "Jollof rice and chicken", qty: 2, price: 3500, total: 7000 }, { id: "zobo", name: "Cold zobo", qty: 1, price: 800, total: 800 }], total: 7800, status: "New", confirmed: true, source: "Demo fallback", time: "Just now", receipt: "Mama T Kitchen order DEMO-1042\n2 x Jollof rice and chicken: ₦7,000\n1 x Cold zobo: ₦800\nTotal: ₦7,800" },
  { id: "DEMO-1041", caller: "Demo regular", text: "Keep am for me, two wraps of amala with ewedu, I go come by 6pm", items: [{ id: "amala", name: "Amala with ewedu", qty: 2, price: 3000, total: 6000 }], total: 6000, status: "Reserved", confirmed: true, source: "Demo fallback", time: "Pickup 6pm", reservation: { pickupTime: "6pm" }, receipt: "Mama T Kitchen order DEMO-1041\n2 x Amala with ewedu: ₦6,000\nTotal: ₦6,000" },
];
function demoItemLabel(item) {
  if (item.id === "amala") return `${item.qty} wrap${item.qty === 1 ? "" : "s"} of amala with ewedu`;
  if (item.id === "egusi" || item.id === "efo") return item.qty === 1 ? item.name : `${item.name} for ${item.qty}`;
  return `${item.qty} x ${item.name}`;
}
function demoReceiptMessage(order) {
  const lines = (order.items || []).map((item) => `${demoItemLabel(item)}: ${money(item.total)}`);
  return [`Mama T Kitchen order ${order.id}`, ...lines, `Total: ${money(order.total)}`].join("\n");
}
function demoReceiptState(order) {
  return {
    channel: "whatsapp",
    state: "prepared_not_sent",
    label: "Prepared, not sent",
    message: demoReceiptMessage(order),
    sendEnabled: false,
    reason: "Twilio WhatsApp sender is not configured yet, and caller WhatsApp opt in is not recorded for this order, so this receipt cannot be sent.",
    dispatch: { status: "not_attempted", label: "Dispatch not attempted. Not sent.", attempts: 0 },
    consentNote: "WhatsApp receipts need caller opt in first. ShopVoice only sends to a caller who agreed to WhatsApp messages from this shop, on the number they called from.",
  };
}
function demoPaymentLinkState(order) {
  // Browser demo fallback mirrors the server rule: the payment link
  // message is prepared, not sent, there is no real link, and the
  // fallback is pay at the counter quoting the order number.
  const message = `${demoReceiptMessage(order)}\nPay ${money(order.total)} here: [payment link not created yet]\nIf the link does not open, pay at the counter when you collect. Quote your order number.`;
  return {
    state: "prepared_not_sent",
    label: "Payment link prepared, not sent",
    sent: false,
    sendEnabled: false,
    link: null,
    linkIsPlaceholder: true,
    message,
    reason: "No payment provider is configured yet, caller opt in is not recorded for this order, and no payment link dispatch is wired yet. This preview cannot be sent from ShopVoice today.",
    fallback: "If no link can be sent, the caller pays at the counter on collection and quotes the order number.",
  };
}
function demoPaymentSettlementState(order) {
  // Browser demo fallback mirrors the server sandbox: prepared for a
  // confirmed order, PAID only inside the sandbox simulator, never
  // live money, no provider connected.
  if (order.paymentSettlement) return order.paymentSettlement;
  const confirmed = order.confirmed === true && order.total > 0;
  return {
    sandbox: true, live: false, liveMoneyMoved: false,
    state: confirmed ? "PREPARED_SANDBOX" : "NOT_READY",
    label: confirmed ? "Payment settlement sandbox prepared, not live" : "Settlement not ready, order not confirmed",
    reference: `SVPAY-SANDBOX-DEMO-${order.id}`,
    amountNaira: order.total, amountKobo: Math.round(order.total * 100), currency: "NGN",
    webhookPath: "/api/payment/sandbox/webhook",
    reason: "Sandbox reference prepared. No payment provider is connected, so this can only settle inside the sandbox simulator.",
  };
}
function demoParse(text) {
  let cleaned = String(text || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  // Same close ASR mishearings as the server parser. Unknown dishes
  // stay unmatched, so demo fallback never invents a dish or price.
  const fixes = [
    [/\ba mala with ewe do\b/g, "amala with ewedu"], [/\bamala with ewe do\b/g, "amala with ewedu"],
    [/\ba mala\b/g, "amala"], [/\bamallah\b/g, "amala"], [/\bewe do\b/g, "ewedu"], [/\bewedoo\b/g, "ewedu"],
    [/\be go see\b/g, "egusi"], [/\begoosee\b/g, "egusi"], [/\begussi\b/g, "egusi"],
    [/\be forero\b/g, "efo riro"], [/\befo reero\b/g, "efo riro"], [/\beffo reero\b/g, "efo riro"],
    [/\bjoloff\b/g, "jollof"], [/\bjolloff\b/g, "jollof"], [/\bjolof\b/g, "jollof"],
    [/\bcold zo bo\b/g, "cold zobo"], [/\bzobbo\b/g, "zobo"], [/\bzo bo\b/g, "zobo"], [/\bzoboo\b/g, "zobo"],
    [/\bdough dough\b/g, "dodo"], [/\bdo do\b/g, "dodo"],
    [/\braps of amala\b/g, "wraps of amala"], [/\bwraps amala\b/g, "wraps of amala"],
  ];
  for (const [pattern, replacement] of fixes) cleaned = cleaned.replace(pattern, replacement);
  const items = [];
  for (const dish of DEMO_MENU) {
    const alias = dish.aliases.find((name) => cleaned.includes(name));
    if (!alias) continue;
    const before = cleaned.slice(Math.max(0, cleaned.indexOf(alias) - 24), cleaned.indexOf(alias));
    const match = before.match(/(\d+|one|two|three|four|five|six|seven|eight|nine|ten|wan|tu|too|tri|tree|a|an)\s*(?:plates?|portions?|packs?|bottles?|wraps?)?\s*(?:of\s*)?$/);
    const qty = match ? (DEMO_NUMBERS[match[1]] || Number(match[1])) : 1;
    items.push({ id: dish.id, name: dish.name, qty, price: dish.price, total: qty * dish.price });
  }
  if (!items.length && /\busual\b/.test(cleaned)) {
    items.push({ id: "jollof", name: "Jollof rice and chicken", qty: 2, price: 3500, total: 7000 });
    items.push({ id: "zobo", name: "Cold zobo", qty: 1, price: 800, total: 800 });
  }
  return items;
}
function demoSpokenItem(item) {
  if (item.id === "amala") return `${item.qty} wrap${item.qty === 1 ? "" : "s"} of amala with ewedu`;
  if (item.id === "egusi" || item.id === "efo") return item.qty === 1 ? item.name : `${item.name} for ${item.qty}`;
  return `${item.qty} ${item.name}`;
}
function demoReply(order) {
  if (!order.items.length) return "I no hear the order clear. Abeg talk am again, like two jollof and one cold zobo.";
  const list = order.items.map(demoSpokenItem).join(", ");
  return `I don write am: ${list}. Total na ${money(order.total)}. Na correct? Talk yes, or press 1. If e no correct, talk no or press 2.`;
}
function demoSimulate(text) {
  const items = demoParse(text);
  const order = {
    id: `DEMO-${demoSequence++}`, caller: "Demo caller", text, items,
    total: items.reduce((sum, item) => sum + item.total, 0),
    status: items.length ? "Awaiting confirmation" : "Needs callback",
    confirmed: false, source: "Demo fallback", time: "Just now",
  };
  order.receipt = demoReceiptMessage(order);
  demoOrders.unshift(order);
  return { order, reply: demoReply(order), demoFallback: true };
}
function demoConfirm(orderId, payload) {
  const order = demoOrders.find((item) => item.id === orderId);
  if (!order) return null;
  const speech = String(payload.text || "").toLowerCase();
  if (/add|change|wait/.test(speech) && demoParse(speech).length) {
    for (const extra of demoParse(speech)) {
      const current = order.items.find((item) => item.id === extra.id);
      if (current) { current.qty += extra.qty; current.total = current.qty * current.price; }
      else order.items.push(extra);
    }
    order.total = order.items.reduce((sum, item) => sum + item.total, 0);
    order.status = "Awaiting confirmation";
    order.receipt = demoReceiptMessage(order);
    return { order, reply: `I don change am. ${demoReply(order)}`, needsConfirmation: true, demoFallback: true };
  }
  const confirmed = payload.digits === "1" || /\b(yes|correct|confirm|okay|ok)\b/.test(speech);
  order.confirmed = confirmed;
  order.status = confirmed ? "New" : "Needs callback";
  order.receipt = demoReceiptMessage(order);
  return {
    order, needsConfirmation: false, demoFallback: true,
    reply: confirmed ? "Correct. Demo fallback only, the live kitchen has not received this order." : "No wahala. Demo fallback marked this for callback.",
  };
}
function demoReport() {
  const confirmed = demoOrders.filter((order) => ["New", "Cooking", "Ready"].includes(order.status));
  const reserved = demoOrders.filter((order) => order.status === "Reserved");
  return {
    confirmed: confirmed.length,
    revenue: confirmed.reduce((sum, order) => sum + order.total, 0),
    callbacks: demoOrders.filter((order) => order.status === "Needs callback").length,
    reserved: reserved.length,
    reservedValue: reserved.reduce((sum, order) => sum + order.total, 0),
    topItem: { name: "Jollof rice and chicken", qty: 2 },
    outStock: ["Beans porridge"],
    lowStock: [{ name: "Amala with ewedu", stock: 3 }],
    spoken: "Demo fallback report. The live counter could not be reached, so these are sample slips only.",
  };
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[char]));
}

function nextAction(order) {
  if (order.status === "Awaiting confirmation" && order.reservation) return ["Reserved", "Confirm keep am"];
  if (order.status === "Awaiting confirmation") return ["New", "Mark confirmed"];
  if (order.status === "Reserved") return ["Cooking", "Pickup arrived, start cooking"];
  if (order.status === "New") return ["Cooking", "Start cooking"];
  if (order.status === "Cooking") return ["Ready", "Mark ready"];
  return null;
}

function orderCard(order) {
  const action = nextAction(order);
  const session = readShopVoiceSession();
  const readOnly = !session || session.role === "demo" || session.readOnly;
  const receipt = order.receiptDelivery || demoReceiptState(order);
  const payment = order.paymentLinkFallback || demoPaymentLinkState(order);
  const settlement = order.paymentSettlement || demoPaymentSettlementState(order);
  const items = order.items.length
    ? order.items.map((item) => `
        <div class="items"><span>${escapeHtml(demoItemLabel(item))}</span><span>${money(item.total)}</span></div>
      `).join("")
    : `<p class="empty">No menu item heard. Keep this for a callback.</p>`;

  return `
    <article class="order">
      <div class="ordertop">
        <strong>${escapeHtml(order.id)} · ${escapeHtml(order.caller)}</strong>
        <span class="status" data-status="${escapeHtml(order.status)}">${escapeHtml(order.status)}</span>
      </div>
      <p class="source">${escapeHtml(order.source || "Call")} · ${escapeHtml(order.time || "")}</p>
      <p class="quote">“${escapeHtml(order.text)}”</p>
      ${items}
      ${order.usual ? `<p class="ordernote note-usual">Usual memory · ${escapeHtml(order.usual.label)} · ${order.usual.visits} demo visits</p>` : ""}
      ${order.reservation ? `<p class="ordernote note-keep">Keep am · pickup ${escapeHtml(order.reservation.pickupTime)} · 30 min grace</p>` : ""}
      ${order.bargain ? `<p class="ordernote note-bargain">Bargain · offer ${money(order.bargain.offer)} · Mama floor ${money(order.bargain.floor)} · ${order.bargain.accepted ? "accepted" : "counter at floor"}</p>` : ""}
      ${order.claims?.length ? `<p class="ordernote note-truth">Price claim corrected to menu truth</p>` : ""}
      ${order.pivot && !order.pivotApplied ? `<p class="ordernote note-pivot">${escapeHtml(order.pivot.out.name)} sold out · pivot to ${escapeHtml(order.pivot.substitute?.name || "callback")} waits for caller yes</p>` : ""}
      ${order.pivotApplied ? `<p class="ordernote note-pivot">Pivot accepted by caller · no silent swap</p>` : ""}
      <hr>
      <div class="items total"><span>Total</span><span>${money(order.total)}</span></div>
      <details class="receiptbox">
        <summary>WhatsApp receipt preview <span class="receiptbadge">${escapeHtml(receipt.label)}</span></summary>
        <p class="receiptstate">${escapeHtml(receipt.label)}. This is the exact message prepared for WhatsApp.</p>
        <pre>${escapeHtml(receipt.message || order.receipt || "")}</pre>
        <p class="receiptnote">${escapeHtml(receipt.consentNote || "")}</p>
        <p class="receiptreason" data-receipt-reason>${escapeHtml(receipt.reason || "")}</p>
        <p class="receiptnote" data-receipt-dispatch>External dispatch: ${escapeHtml(receipt.dispatch?.label || "Dispatch not attempted. Not sent.")}${receipt.dispatch?.attempts ? ` Attempts: ${receipt.dispatch.attempts}.` : ""}</p>
        <button class="receiptsend" type="button" data-receipt-send="${escapeHtml(order.id)}" ${receipt.sendEnabled && !readOnly ? "" : "disabled"} aria-disabled="${receipt.sendEnabled && !readOnly ? "false" : "true"}">${receipt.state === "sent" ? "Sent on WhatsApp" : "Send WhatsApp receipt"}</button>
        ${receipt.sendEnabled && !readOnly ? "" : `<p class="receiptnote">Send is off until a Twilio WhatsApp sender is configured, the caller has opted in, and an owner is signed in.</p>`}
      </details>
      <details class="receiptbox paymentbox">
        <summary>Payment link fallback <span class="receiptbadge">${escapeHtml(payment.label)}</span></summary>
        <p class="receiptstate">${escapeHtml(payment.label)}. No payment link has been sent for this order.</p>
        <pre>${escapeHtml(payment.message || "")}</pre>
        <p class="receiptreason">${escapeHtml(payment.reason || "")}</p>
        <p class="receiptnote">${escapeHtml(payment.fallback || "")}</p>
        <button class="receiptsend" type="button" disabled aria-disabled="true">Send payment link</button>
        <p class="receiptnote">Send is off. There is no payment provider or dispatch wired yet, so nothing here can be sent or charged.</p>
        <div class="settlementbox" data-settlement-box>
          <p class="receiptstate">Payment settlement sandbox <span class="receiptbadge${settlement.state === "PAID_SANDBOX" ? " settlementpaid" : ""}" data-settlement-label>${escapeHtml(settlement.label)}</span></p>
          <p class="receiptnote">Reference <code>${escapeHtml(settlement.reference || "")}</code> · ${money(settlement.amountNaira ?? order.total)} · ${escapeHtml(String(settlement.amountKobo ?? Math.round(order.total * 100)))} kobo ${escapeHtml(settlement.currency || "NGN")}</p>
          <p class="receiptreason" data-settlement-reason>${escapeHtml(settlement.reason || "")}</p>
          <button class="receiptsend settlementbtn" type="button" data-sandbox-settle="${escapeHtml(order.id)}" data-settlement-reference="${escapeHtml(settlement.reference || "")}" data-settlement-amount-kobo="${escapeHtml(String(settlement.amountKobo ?? Math.round(order.total * 100)))}" ${settlement.state === "PREPARED_SANDBOX" || settlement.state === "FAILED_SANDBOX" ? "" : "disabled"} aria-disabled="${settlement.state === "PREPARED_SANDBOX" || settlement.state === "FAILED_SANDBOX" ? "false" : "true"}">${settlement.state === "PAID_SANDBOX" ? "PAID in sandbox only" : "Simulate sandbox webhook"}</button>
          <p class="receiptnote">Sandbox only. This posts a simulated payment.success webhook to <code>POST /api/payment/sandbox/webhook</code>. No provider, card or bank is involved and no live money moves.</p>
        </div>
      </details>
      ${action ? `<button class="action" type="button" data-order="${escapeHtml(order.id)}" data-status="${action[0]}" ${readOnly ? "disabled" : ""}>${action[1]}</button>${readOnly ? `<p class="readonlynote">Demo tenant is read only. Sign in to work your own shop slips.</p>` : ""}` : ""}
    </article>`;
}

async function load() {
  if (isProtectedPage() && !paintTenantBanner()) return;
  if (!document.querySelector("#orders")) { loadReport(); return; }
  let orders;
  let fallback = false;
  try {
    orders = await apiJson("/api/orders");
    if (!Array.isArray(orders)) throw new Error("bad orders");
  } catch (error) {
    if (error.status === 401 || error.status === 403) {
      showTenantGuard("Your session is finished or belongs to another shop tenant. Sign in again, or open the read only demo tenant.");
      return;
    }
    const session = readShopVoiceSession();
    if (session?.role !== "demo") {
      document.querySelector("#orders").innerHTML = `<p class="empty">Your shop counter could not be reached, so no slips are shown. Demo slips are not dressed as your shop data.</p>`;
      return;
    }
    orders = demoOrders;
    fallback = true;
  }
  document.querySelector("#count").textContent = `${orders.length} orders${fallback ? " · demo fallback" : ""}`;
  document.querySelector("#revenue").textContent = money(
    orders.filter((order) => ["New", "Cooking", "Ready"].includes(order.status)).reduce((sum, order) => sum + order.total, 0)
  );
  loadReport();
  document.querySelector("#confirmed").textContent = orders.filter((order) => order.confirmed).length;
  document.querySelector("#callbacks").textContent = orders.filter((order) => order.status === "Needs callback").length;
  document.querySelector("#orders").innerHTML = orders.map(orderCard).join("");
}

let pendingOrderId = null;
async function simulate(text) {
  const reply = document.querySelector("#reply");
  if (!reply) return;
  reply.textContent = "Listening...";
  let result;
  try {
    result = await apiJson("/api/simulate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
    });
  } catch {
    result = demoSimulate(text);
  }
  pendingOrderId = result.order.status === "Awaiting confirmation" ? result.order.id : null;
  reply.textContent = result.demoFallback
    ? `ShopVoice demo fallback, live counter unreachable: ${result.reply}`
    : `ShopVoice: ${result.reply}`;
  const box = document.querySelector("#confirmbox");
  if (box) box.hidden = !pendingOrderId;
  const input = document.querySelector("#order-text");
  if (input) input.value = text;
  await load();
}

async function confirmSimulated(payload) {
  const reply = document.querySelector("#reply");
  if (!pendingOrderId || !reply) return;
  reply.textContent = "Listening...";
  let result = null;
  if (String(pendingOrderId).startsWith("DEMO-")) {
    result = demoConfirm(pendingOrderId, payload);
  } else {
    try {
      result = await apiJson(`/api/orders/${encodeURIComponent(pendingOrderId)}/confirm`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
    } catch {
      result = null;
    }
  }
  if (!result) {
    reply.textContent = "Confirmation did not reach the live counter, so the kitchen has not acted on it. Try again in a moment.";
    return;
  }
  reply.textContent = result.demoFallback
    ? `ShopVoice demo fallback, live counter unreachable: ${result.reply}`
    : `ShopVoice: ${result.reply}`;
  pendingOrderId = result.needsConfirmation ? result.order.id : null;
  const box = document.querySelector("#confirmbox");
  if (box) box.hidden = !pendingOrderId;
  await load();
}

document.querySelector("#demo")?.addEventListener("click", () => {
  simulate("Abeg, two jollof and one cold zobo");
});

document.querySelectorAll("[data-phrase]").forEach((button) => {
  button.addEventListener("click", () => simulate(button.dataset.phrase));
});

document.querySelector("#order-form")?.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = document.querySelector("#order-text").value.trim();
  if (text) simulate(text);
});

document.querySelectorAll("[data-confirm]").forEach((button) => {
  button.addEventListener("click", () => {
    if (button.dataset.confirm === "yes") confirmSimulated({ text: "yes", digits: "1" });
    if (button.dataset.confirm === "no") confirmSimulated({ text: "no", digits: "2" });
    if (button.dataset.confirm === "change") confirmSimulated({ text: "Wait, add one zobo" });
  });
});

document.querySelector("#orders")?.addEventListener("click", async (event) => {
  const settleButton = event.target.closest("[data-sandbox-settle]");
  if (settleButton) {
    if (settleButton.disabled) return;
    settleButton.disabled = true;
    settleButton.textContent = "Posting sandbox webhook...";
    const box = settleButton.closest("[data-settlement-box]");
    const paintSettlement = (result) => {
      const label = box?.querySelector("[data-settlement-label]");
      if (label) { label.textContent = result.label; label.classList.toggle("settlementpaid", result.state === "PAID_SANDBOX"); }
      const reason = box?.querySelector("[data-settlement-reason]");
      if (reason) reason.textContent = result.reason || result.note || "";
      settleButton.textContent = result.state === "PAID_SANDBOX" ? "PAID in sandbox only" : "Simulate sandbox webhook";
      settleButton.disabled = result.state === "PAID_SANDBOX";
    };
    if (String(settleButton.dataset.sandboxSettle).startsWith("DEMO-")) {
      const order = demoOrders.find((item) => item.id === settleButton.dataset.sandboxSettle);
      const result = { ...demoPaymentSettlementState(order || { id: settleButton.dataset.sandboxSettle, total: 0 }), state: "PAID_SANDBOX", label: "PAID in sandbox only, not live money", reason: "Sandbox webhook matched reference, amount and currency in the browser demo fallback. No provider, card or bank was involved and no live money moved." };
      if (order) order.paymentSettlement = result;
      paintSettlement(result);
      return;
    }
    try {
      const result = await apiJson("/api/payment/sandbox/webhook", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sandbox: true, event: "payment.success",
          eventId: `sim-${settleButton.dataset.settlementReference}`,
          reference: settleButton.dataset.settlementReference,
          amountKobo: Number(settleButton.dataset.settlementAmountKobo),
          currency: "NGN",
        }),
      });
      paintSettlement(result);
    } catch (error) {
      settleButton.disabled = false;
      settleButton.textContent = "Simulate sandbox webhook";
      const reason = box?.querySelector("[data-settlement-reason]");
      if (reason) reason.textContent = error.body?.error || "The sandbox webhook was refused. Nothing settled, and no live money exists here.";
    }
    return;
  }
  const receiptButton = event.target.closest("[data-receipt-send]");
  if (receiptButton) {
    if (receiptButton.disabled) return;
    receiptButton.disabled = true;
    receiptButton.textContent = "Sending...";
    try {
      const result = await apiJson(`/api/orders/${encodeURIComponent(receiptButton.dataset.receiptSend)}/receipt/send`, {
        method: "POST", headers: { "content-type": "application/json" }, body: "{}",
      });
      receiptButton.textContent = result.label || "Sent on WhatsApp";
    } catch (error) {
      receiptButton.textContent = "Prepared, not sent";
      const reason = receiptButton.closest(".receiptbox")?.querySelector("[data-receipt-reason]");
      if (reason) reason.textContent = error.body?.reason || error.body?.error || "The receipt was not sent.";
    }
    return;
  }
  const button = event.target.closest("[data-order]");
  if (!button || button.disabled) return;
  button.disabled = true;
  if (String(button.dataset.order).startsWith("DEMO-")) {
    const order = demoOrders.find((item) => item.id === button.dataset.order);
    if (order) { order.status = button.dataset.status; order.confirmed = ["New", "Reserved"].includes(order.status) || order.confirmed; }
  } else {
    try {
      await apiJson(`/api/orders/${encodeURIComponent(button.dataset.order)}/status`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: button.dataset.status }),
      });
    } catch (error) {
      if (error.status === 401 || error.status === 403) showTenantGuard(error.body?.error || "Demo tenant is read only. Sign in to work your own shop slips.");
    }
  }
  await load();
});

const phraseFromLink = new URLSearchParams(location.search).get("phrase");
if (phraseFromLink && document.querySelector("#reply")) simulate(phraseFromLink.slice(0, 500));

// Any page reached inside the site counts as landed, so Menu and
// Sign in open normally after Home. Only a fresh shared link to
// those pages is sent Home first, by the guard in their head.
try { sessionStorage.setItem("shopvoice_landed", "1"); } catch {}

const burger = document.querySelector("#burger");
const mobileMenu = document.querySelector("#mobilemenu");

function setMenu(open) {
  mobileMenu.hidden = !open;
  burger.setAttribute("aria-expanded", String(open));
  burger.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  document.body.classList.toggle("menu-open", open);
}

burger.addEventListener("click", () => {
  setMenu(mobileMenu.hidden);
});

mobileMenu.querySelectorAll("a").forEach((link) => {
  link.addEventListener("click", () => setMenu(false));
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !mobileMenu.hidden) {
    setMenu(false);
    burger.focus();
  }
});

window.addEventListener("resize", () => {
  if (window.innerWidth > 760 && !mobileMenu.hidden) setMenu(false);
});

load();
if (document.querySelector("#orders") || document.querySelector("#report-grid")) setInterval(load, 5000);

/* Live colorful home: typing hero, sticky note carousel, scroll reveal. */
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function startTyping() {
  const el = document.querySelector("#typed");
  if (!el) return;
  const phrases = [
    "“Abeg, two jollof and one cold zobo.”",
    "“Oya, two wraps of amala with ewedu, plus swallow with efo riro.”",
    "“No be two, na three jollof abeg.”",
    "“Swallow with egusi and one cold zobo.”",
  ];
  if (reducedMotion.matches) {
    el.textContent = phrases[0];
    return;
  }
  let phrase = 0;
  let length = phrases[0].length;
  let deleting = false;
  let heroVisible = true;
  const hero = document.querySelector(".hero");
  if (hero && "IntersectionObserver" in window) {
    new IntersectionObserver((entries) => {
      heroVisible = entries[0].isIntersecting;
    }).observe(hero);
  }
  function tick() {
    if (document.hidden || !heroVisible) {
      setTimeout(tick, 600);
      return;
    }
    const current = phrases[phrase];
    if (!deleting) {
      length += 1;
      el.textContent = current.slice(0, length);
      if (length >= current.length) {
        deleting = true;
        setTimeout(tick, 1900);
        return;
      }
      setTimeout(tick, 52);
    } else {
      length -= 1;
      el.textContent = current.slice(0, Math.max(length, 1));
      if (length <= 1) {
        deleting = false;
        phrase = (phrase + 1) % phrases.length;
        length = 1;
        setTimeout(tick, 420);
        return;
      }
      setTimeout(tick, 26);
    }
  }
  setTimeout(() => { deleting = true; tick(); }, 2200);
}

function startNotesCarousel() {
  const track = document.querySelector("#notes-track");
  if (!track) return;
  const notes = [...track.querySelectorAll(".note")];
  const dots = [...document.querySelectorAll("#notes-dots button")];
  let index = 0;
  let auto = null;
  let userStopped = false;
  let hovering = false;

  function paint() {
    notes.forEach((note, i) => note.classList.toggle("active", i === index));
    dots.forEach((dot, i) => {
      if (i === index) dot.setAttribute("aria-current", "true");
      else dot.removeAttribute("aria-current");
    });
  }
  function go(next, smooth = true) {
    index = ((next % notes.length) + notes.length) % notes.length;
    const note = notes[index];
    const left = note.offsetLeft - (track.clientWidth - note.clientWidth) / 2;
    track.scrollTo({ left, behavior: smooth && !reducedMotion.matches ? "smooth" : "auto" });
    paint();
  }
  function stopAuto() {
    userStopped = true;
    if (auto) clearInterval(auto);
    auto = null;
  }
  document.querySelector("#notes-prev")?.addEventListener("click", () => { stopAuto(); go(index - 1); });
  document.querySelector("#notes-next")?.addEventListener("click", () => { stopAuto(); go(index + 1); });
  dots.forEach((dot) => dot.addEventListener("click", () => { stopAuto(); go(Number(dot.dataset.note)); }));
  track.addEventListener("pointerdown", stopAuto, { passive: true });
  track.addEventListener("wheel", stopAuto, { passive: true });
  track.addEventListener("focusin", stopAuto);
  track.addEventListener("mouseenter", () => { hovering = true; });
  track.addEventListener("mouseleave", () => { hovering = false; });

  let scrollTimer = null;
  track.addEventListener("scroll", () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      const center = track.scrollLeft + track.clientWidth / 2;
      let nearest = 0;
      let best = Infinity;
      notes.forEach((note, i) => {
        const distance = Math.abs(note.offsetLeft + note.clientWidth / 2 - center);
        if (distance < best) { best = distance; nearest = i; }
      });
      if (nearest !== index) { index = nearest; paint(); }
    }, 90);
  }, { passive: true });

  paint();
  if (!reducedMotion.matches) {
    auto = setInterval(() => {
      if (!userStopped && !hovering && !document.hidden) go(index + 1);
    }, 4600);
  }
}

function startReveal() {
  const items = document.querySelectorAll(".reveal");
  if (!("IntersectionObserver" in window) || reducedMotion.matches) {
    items.forEach((item) => item.classList.add("in"));
    return;
  }
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("in");
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
  items.forEach((item) => observer.observe(item));
}

startTyping();
startNotesCarousel();
startReveal();

async function loadReport() {
  if (!document.querySelector("#report-spoken")) return;
  if (isProtectedPage() && !paintTenantBanner()) return;
  try {
    let report;
    try {
      report = await apiJson("/api/report");
    } catch (error) {
      if (error.status === 401 || error.status === 403) {
        showTenantGuard("Your session is finished or belongs to another shop tenant. Sign in again, or open the read only demo tenant.");
        return;
      }
      if (readShopVoiceSession()?.role !== "demo") {
        document.querySelector("#report-spoken").textContent = "Your shop report could not be reached, so no numbers are shown. Demo numbers are not dressed as your shop day.";
        return;
      }
      report = demoReport();
    }
    document.querySelector("#report-spoken").textContent = "“" + report.spoken + "”";
    const cards = [
      [money(report.revenue), "confirmed money today"],
      [report.confirmed, "confirmed orders"],
      [report.reserved + " · " + money(report.reservedValue), "keep am waiting"],
      [report.callbacks, "need callback"],
      [report.topItem ? report.topItem.name + " × " + report.topItem.qty : "None yet", "top item"],
      [[...report.outStock.map((name) => name + " finished"), ...report.lowStock.map((item) => item.name + " remain " + item.stock)].join(" · ") || "Stock healthy", "stock watch"],
    ];
    document.querySelector("#report-grid").innerHTML = cards.map(([value, label], i) =>
      `<div class="reportcard rc-${i}"><strong>${escapeHtml(value)}</strong><span>${escapeHtml(label)}</span></div>`).join("");
  } catch { /* counter still works without the report panel */ }
}

/* Verified counters. The real values are baked into the HTML, so the
   page never shows a misleading 0 while waiting on script, an observer,
   or an API. This paints the final value at once, then refreshes the
   test and menu counts from the static verified.json beside the page.
   Any fetch failure, bad shape, or zero keeps the baked values. */
function startCounters() {
  const els = document.querySelectorAll("[data-count]");
  if (!els.length) return;
  const paint = (el, value) => {
    el.textContent = (el.dataset.prefix || "") + Math.round(value).toLocaleString("en-NG");
  };
  els.forEach((el) => {
    const target = Number(el.dataset.count);
    if (Number.isFinite(target) && target > 0) paint(el, target);
  });
  const testsEl = document.querySelector('[data-verified="tests"]');
  if (!testsEl || typeof fetch !== "function") return;
  fetch(new URL("verified.json", location.href), { cache: "no-cache" })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      const passing = Number(data?.tests?.passing);
      const total = Number(data?.tests?.total);
      const menuItems = Number(data?.menu?.items);
      if (!Number.isFinite(passing) || passing <= 0) return;
      if (!Number.isFinite(total) || total < passing) return;
      paint(testsEl, passing);
      testsEl.dataset.count = String(passing);
      const totalEl = document.querySelector('[data-verified="tests-total"]');
      if (totalEl) totalEl.textContent = String(total);
      const labelEl = document.querySelector('[data-verified="tests-label"]');
      if (labelEl && data.verifiedOnLabel) labelEl.textContent = `tests passing, verified ${data.verifiedOnLabel}`;
      const lineEl = document.querySelector('[data-verified="tests-line"]');
      if (lineEl && data.verifiedOnLabel) lineEl.textContent = `${passing} of ${total} tests passing, verified ${data.verifiedOnLabel} with npm test.`;
      const menuEl = document.querySelector('[data-verified="menu"]');
      if (menuEl && Number.isFinite(menuItems) && menuItems > 0) {
        paint(menuEl, menuItems);
        menuEl.dataset.count = String(menuItems);
      }
    })
    .catch(() => { /* baked values stay, never zero */ });
}

function startParallax() {
  const wrap = document.querySelector(".slipwrap");
  if (!wrap || reducedMotion.matches || !window.matchMedia("(pointer: fine)").matches) return;
  const layers = wrap.querySelectorAll(".minicard, .floatbadge");
  wrap.addEventListener("pointermove", (event) => {
    const rect = wrap.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    layers.forEach((layer, i) => {
      const depth = 6 + i * 3;
      layer.style.translate = `${(-x * depth).toFixed(1)}px ${(-y * depth).toFixed(1)}px`;
    });
  });
  wrap.addEventListener("pointerleave", () => {
    layers.forEach((layer) => { layer.style.translate = ""; });
  });
}

startCounters();
startParallax();

/* Live Call Monitor: Conversation Relay simulator for judges.
   Simulator until a live Twilio number is connected. Tool numbers come
   from the API session, which runs the same menu brain as the webhook.
   If the API is unreachable, a deterministic zero key fallback session
   built in the browser keeps the monitor honest and working. */
function monitorFallbackSession(phrase) {
  const text = String(phrase || "Abeg, two jollof and one cold zobo. I go pay 6000 last.");
  const floors = { jollof: 3200, friedrice: 3200, whiterice: 2700, amala: 2700, egusi: 2900, efo: 2900, beans: 1800, plantain: 1000, zobo: 700 };
  const items = demoParse(text);
  const listTotal = items.reduce((sum, item) => sum + item.total, 0);
  const floor = items.reduce((sum, item) => sum + (floors[item.id] || item.price) * item.qty, 0);
  const offerMatch = text.replace(/,/g, "").match(/(\d{3,6})\s*(?:last|naira)?\s*\.?$/);
  const offer = offerMatch ? Number(offerMatch[1]) : 6000;
  const agreedTotal = offer >= floor && offer < listTotal ? offer : Math.min(floor || listTotal, listTotal);
  const pidgin = /\b(abeg|wetin|dey|wan|oya|na)\b/i.test(text);
  const language = pidgin ? "Pidgin" : "English";
  const list = items.map(demoSpokenItem).join(", ") || "your order";
  const readback = `I don write am: ${list}. Total na ${money(listTotal).slice(1)} naira. Talk yes or press 1 make kitchen start, or talk no or press 2.`;
  const cutAt = readback.indexOf("Total na") + 9;
  const events = [
    { type: "session.start", atMs: 0, simulator: true, liveNumber: false, language, note: "Browser fallback simulator. API unreachable, zero keys used. No live number claimed." },
    { type: "transcript.caller", atMs: 420, speaker: "Caller", language, text, asrConfidence: 0.89, latencyMs: 310, latencyLabel: "speech to text final" },
    { type: "tool.call", atMs: 760, name: "menu_price_check", args: { heard: text }, latencyMs: 42 },
    { type: "tool.result", atMs: 802, name: "menu_price_check", result: { items, listTotal, source: "menu truth" }, latencyMs: 42 },
    { type: "tool.call", atMs: 830, name: "stock_check", args: { itemIds: items.map((item) => item.id) }, latencyMs: 28 },
    { type: "tool.result", atMs: 858, name: "stock_check", result: { outOfStock: [], pivotNeeded: false }, latencyMs: 28 },
    { type: "assistant.turn", atMs: 940, speaker: "ShopVoice", language, text: readback, ttftMs: 386, latencyMs: 386, latencyLabel: "time to first token" },
    { type: "interrupt", atMs: 2210, speaker: "Caller", language, text: `Wait abeg, I go pay ${offer.toLocaleString("en-NG")} last.`, utteranceUntilInterrupt: readback.slice(0, cutAt), dropped: readback.slice(cutAt), truncated: true, asrConfidence: 0.83, latencyMs: 118, latencyLabel: "barge in detected, playback cut" },
    { type: "tool.call", atMs: 2380, name: "bargain_floor", args: { offer, listTotal }, latencyMs: 35 },
    { type: "tool.result", atMs: 2415, name: "bargain_floor", result: { offer, listTotal, mamaFloor: floor, counter: agreedTotal, rule: "never below Mama floor" }, latencyMs: 35 },
    { type: "assistant.turn", atMs: 2520, speaker: "ShopVoice", language, text: `Mama floor for this order na ${agreedTotal.toLocaleString("en-NG")} naira, I no fit go below that one. Press 1 if e work, press 2 for callback.`, ttftMs: 342, latencyMs: 342, latencyLabel: "time to first token after interrupt" },
    { type: "dtmf", atMs: 4310, digit: "1", meaning: "caller confirms at the counter price", latencyMs: 64, latencyLabel: "keypad to confirm" },
    { type: "tool.call", atMs: 4400, name: "confirm_order", args: { digit: "1", agreedTotal }, latencyMs: 51 },
    { type: "tool.result", atMs: 4451, name: "confirm_order", result: { status: "simulated confirmed", ticketPreview: "SV-SIM", agreedTotal, kitchenActed: false }, latencyMs: 51 },
    { type: "assistant.turn", atMs: 4520, speaker: "ShopVoice", language, text: `Correct. Order confirmed for ${agreedTotal.toLocaleString("en-NG")} naira in the simulator. Thank you.`, ttftMs: 298, latencyMs: 298, latencyLabel: "time to first token" },
    { type: "session.end", atMs: 6100, outcome: "confirmed in simulator", simulator: true, liveNumber: false },
  ];
  return {
    id: "relay-sim-fallback", simulator: true, liveNumber: false, language, phrase: text,
    order: { items, listTotal, mamaFloor: floor, offer, agreedTotal },
    metrics: { durationMs: 6100, ttftMs: 386, avgLatencyMs: 190, bargeInCount: 1, toolCallCount: 4, toolNames: ["menu_price_check", "stock_check", "bargain_floor", "confirm_order"] },
    events,
  };
}

function startMonitor() {
  const root = document.querySelector("#monitor-root");
  if (!root) return;
  if (!paintTenantBanner()) return;
  const transcript = document.querySelector("#monitor-transcript");
  const tools = document.querySelector("#monitor-tools");
  const progress = document.querySelector("#monitor-progress");
  const playBtn = document.querySelector("#monitor-play");
  let session = null;
  let index = 0;
  let timer = null;
  let seenBarge = 0;
  let seenTools = 0;

  const clock = (ms) => `${(ms / 1000).toFixed(1)}s`;
  const langTag = (language) => `<span class="langtag${language === "English" ? " langtag-english" : ""}">${escapeHtml(language || "English")}</span>`;
  const latencyHtml = (event) => Number.isFinite(event.latencyMs)
    ? `<div class="latency"><div class="latencylabel"><span>${escapeHtml(event.latencyLabel || "latency")}</span><span>${event.latencyMs} ms</span></div><div class="latencybar"><i data-latency="${Math.min(100, Math.round(event.latencyMs / 4.5))}"></i></div></div>`
    : "";

  function waterfallStages(next) {
    if (next.latencyWaterfall?.stages?.length) return next.latencyWaterfall;
    const durationMs = next.metrics?.durationMs || 6100;
    const kinds = { "transcript.caller": "speech", "tool.result": "tool", "assistant.turn": "assistant", interrupt: "barge_in", dtmf: "keypad" };
    const stages = next.events.filter((event) => kinds[event.type] && Number.isFinite(event.latencyMs)).map((event) => {
      const endMs = event.atMs || 0;
      const startMs = Math.max(0, endMs - event.latencyMs);
      const label = event.type === "tool.result" ? `Tool: ${event.name.replaceAll("_", " ")}`
        : event.type === "assistant.turn" ? (event.latencyLabel === "time to first token after interrupt" ? "First token after interrupt" : "Time to first token")
        : event.type === "transcript.caller" ? "Speech to text final"
        : event.type === "interrupt" ? "Barge in detected, playback cut" : "Keypad to confirm";
      return { label, kind: kinds[event.type], startMs, endMs, durationMs: event.latencyMs, offsetPct: Math.round((startMs / durationMs) * 1000) / 10, widthPct: Math.max(0.6, Math.round((event.latencyMs / durationMs) * 1000) / 10) };
    });
    return { durationMs, stages, summary: { toolTotalMs: stages.filter((stage) => stage.kind === "tool").reduce((sum, stage) => sum + stage.durationMs, 0) } };
  }
  function paintWaterfall() {
    const box = document.querySelector("#monitor-waterfall");
    if (!box || !session) return;
    const waterfall = waterfallStages(session);
    box.innerHTML = waterfall.stages.map((stage) => `
      <div class="wfrow">
        <span class="wflabel">${escapeHtml(stage.label)}</span>
        <span class="wftrack"><i class="wfbar wf-${escapeHtml(stage.kind)}" style="left:${stage.offsetPct}%;width:${stage.widthPct}%"></i></span>
        <span class="wfms">${stage.durationMs} ms</span>
      </div>`).join("");
    const summary = document.querySelector("#monitor-waterfall-summary");
    if (summary) summary.textContent = `Tool stages total ${waterfall.summary.toolTotalMs} ms in the simulator. Replace these assumed timings with measured stage times after a real call, with the sample size stated.`;
  }
  function telephonyDebugData() {
    if (session.telephonyDebug?.turns?.length) return session.telephonyDebug;
    // Browser fallback derivation, same fields and labels as the API.
    const kinds = { "transcript.caller": "Caller order speech", interrupt: "Caller barge in", "assistant.turn": "Assistant turn", dtmf: "Keypad 1", "tool.result": null };
    const turns = session.events.filter((event) => kinds[event.type] !== undefined && Number.isFinite(event.latencyMs)).map((event, i) => ({
      turn: i + 1,
      label: event.type === "tool.result" ? `Tool: ${event.name.replaceAll("_", " ")}` : kinds[event.type],
      atMs: event.atMs || 0, latencyMs: event.latencyMs, latencyLabel: event.latencyLabel || "tool call time",
      asrConfidencePct: Number.isFinite(event.asrConfidence) ? Math.round(event.asrConfidence * 100) : null,
      confidenceBand: Number.isFinite(event.asrConfidence) ? (event.asrConfidence < 0.35 ? "reprompt" : event.asrConfidence < 0.65 ? "careful confirm" : "clear") : null,
    }));
    const confidences = turns.map((turn) => turn.asrConfidencePct).filter((value) => value !== null);
    return {
      callSid: "CA-simulated-shopvoice-001", status: "completed (simulator)", direction: "inbound (simulated)",
      from: "+234 803 \u2022\u2022\u2022 2214 (simulated caller, masked)", to: "ShopVoice demo line (no live number provisioned)",
      turns,
      summary: {
        avgAsrConfidence: confidences.length ? Math.round(confidences.reduce((a, b) => a + b, 0) / confidences.length) / 100 : null,
        avgTurnLatencyMs: turns.length ? Math.round(turns.reduce((sum, turn) => sum + turn.latencyMs, 0) / turns.length) : null,
      },
    };
  }
  function paintTelephonyDebug() {
    const meta = document.querySelector("#telephony-debug-meta");
    const box = document.querySelector("#telephony-debug-turns");
    if (!meta || !box || !session) return;
    const debug = telephonyDebugData();
    meta.innerHTML = [
      ["Call SID", `${debug.callSid} (simulated)`],
      ["Status", debug.status],
      ["Direction", debug.direction],
      ["From", debug.from],
      ["To", debug.to],
    ].map(([key, value]) => `<div class="debugmeta-item"><small>${escapeHtml(key)}</small><strong>${escapeHtml(value)}</strong></div>`).join("");
    box.innerHTML = debug.turns.map((turn) => `
      <div class="debugturn">
        <span class="debugturn-label"><small>TURN ${turn.turn} · ${(turn.atMs / 1000).toFixed(1)}s</small>${escapeHtml(turn.label)}</span>
        <span class="debugturn-conf">${turn.asrConfidencePct === null || turn.asrConfidencePct === undefined ? `<small>ASR</small>not speech` : `<small>ASR CONFIDENCE</small>${turn.asrConfidencePct}% · ${escapeHtml(turn.confidenceBand || "")}`}<i class="confbar"><b style="width:${turn.asrConfidencePct || 0}%"></b></i></span>
        <span class="debugturn-lat"><small>LATENCY</small>${turn.latencyMs} ms<span>${escapeHtml(turn.latencyLabel || "")}</span></span>
      </div>`).join("");
    const summary = document.querySelector("#telephony-debug-summary");
    if (summary) summary.textContent = `Simulator summary: average ASR confidence ${debug.summary.avgAsrConfidence === null ? "not available" : `${Math.round(debug.summary.avgAsrConfidence * 100)}%`} across caller speech turns, average turn latency ${debug.summary.avgTurnLatencyMs} ms. Replace with Twilio values from a real call, with the sample size stated, before any live claim.`;
  }
  function paintMetrics() {
    if (!session) return;
    document.querySelector("#metric-ttft").textContent = `${session.metrics.ttftMs} ms`;
    document.querySelector("#metric-latency").textContent = `${session.metrics.avgLatencyMs} ms`;
    document.querySelector("#metric-barge").textContent = seenBarge;
    document.querySelector("#metric-tools").textContent = seenTools;
    document.querySelector("#metric-toolnames").textContent = session.metrics.toolNames.join(", ").replaceAll("_", " ");
    document.querySelector("#metric-lang").textContent = session.language;
    document.querySelector("#metric-total").textContent = money(session.order.agreedTotal);
    document.querySelector("#monitor-session").textContent = session.id;
    progress.style.width = `${session.events.length ? Math.round((index / session.events.length) * 100) : 0}%`;
  }

  function append(html, target) {
    const wrap = document.createElement("div");
    wrap.innerHTML = html;
    const node = wrap.firstElementChild;
    target.appendChild(node);
    requestAnimationFrame(() => {
      node.querySelectorAll("[data-latency]").forEach((bar) => { bar.style.width = `${bar.dataset.latency}%`; });
    });
    return node;
  }

  function renderEvent(event) {
    if (event.type === "session.start" || event.type === "session.end") {
      append(`<div class="systemevent"><div class="turnhead"><strong>${event.type === "session.start" ? "Session start" : "Session end"}</strong>${langTag(event.language || session.language)}<span class="turntime">${clock(event.atMs)}</span></div>${escapeHtml(event.note || event.outcome || "")} Simulator, no live number.</div>`, transcript);
      return;
    }
    if (event.type === "transcript.caller") {
      append(`<article class="turn turn-caller"><div class="turnhead"><strong>Caller</strong>${langTag(event.language)}<span class="turntime">${clock(event.atMs)}</span></div><p>${escapeHtml(event.text)}</p>${latencyHtml(event)}</article>`, transcript);
      return;
    }
    if (event.type === "assistant.turn") {
      append(`<article class="turn turn-assistant"><div class="turnhead"><strong>ShopVoice</strong>${langTag(event.language)}<span class="turntime">${clock(event.atMs)}</span></div><p>${escapeHtml(event.text)}</p>${latencyHtml(event)}</article>`, transcript);
      return;
    }
    if (event.type === "interrupt") {
      seenBarge += 1;
      append(`<article class="turn turn-interrupt"><div class="turnhead"><strong>Barge in</strong>${langTag(event.language)}<span class="turntime">${clock(event.atMs)}</span></div><p>Caller cut in: ${escapeHtml(event.text)}</p><p style="margin-top:8px">Heard before cut: ${escapeHtml(event.utteranceUntilInterrupt)}<span class="dropped">${escapeHtml(event.dropped || "")}</span></p><span class="cutnote">Assistant truncated. Dropped tail never spoken.</span>${latencyHtml(event)}</article>`, transcript);
      return;
    }
    if (event.type === "dtmf") {
      document.querySelector(`[data-key="${event.digit}"]`)?.classList.add("pressed");
      append(`<article class="turn turn-dtmf"><div class="turnhead"><strong>DTMF</strong><span class="turntime">${clock(event.atMs)}</span></div><span class="dtmfdigit">${escapeHtml(event.digit)}</span><p style="margin-top:8px">${escapeHtml(event.meaning)}</p>${latencyHtml(event)}</article>`, transcript);
      return;
    }
    if (event.type === "tool.call" || event.type === "tool.result") {
      if (event.type === "tool.call") seenTools += 1;
      const body = event.type === "tool.call" ? event.args : event.result;
      append(`<article class="toolevent"><div class="turnhead"><span class="toolkind${event.type === "tool.result" ? " toolkind-result" : ""}">${event.type === "tool.call" ? "TOOL CALL" : "TOOL RESULT"}</span><span class="turntime">${clock(event.atMs)}</span></div><span class="toolname">${escapeHtml(event.name)}</span><pre class="toolbody">${escapeHtml(JSON.stringify(body, null, 1))}</pre>${event.type === "tool.result" ? latencyHtml(event) : ""}</article>`, tools);
    }
  }

  function step() {
    if (!session || index >= session.events.length) { pause(); return false; }
    renderEvent(session.events[index]);
    index += 1;
    paintMetrics();
    if (index >= session.events.length) pause();
    return true;
  }
  function pause() {
    if (timer) clearInterval(timer);
    timer = null;
    root.classList.remove("playing");
    playBtn.querySelector("span").textContent = index && session && index >= session.events.length ? "Replay call" : "Play call";
  }
  function play() {
    if (!session) return;
    if (index >= session.events.length) reset(false);
    if (timer) { pause(); return; }
    root.classList.add("playing");
    playBtn.querySelector("span").textContent = "Pause";
    if (reducedMotion.matches) { while (step()) { /* reveal all at once */ } return; }
    step();
    timer = setInterval(step, 620);
  }
  function revealUntil(predicate) {
    pause();
    if (!session) return;
    if (index >= session.events.length) reset(false);
    while (index < session.events.length) {
      const event = session.events[index];
      step();
      if (predicate(event)) break;
    }
    paintMetrics();
  }
  function reset(clearSession = true) {
    pause();
    index = 0;
    seenBarge = 0;
    seenTools = 0;
    transcript.innerHTML = `<p class="monitorempty">Transcript will land here as the call plays.</p>`;
    tools.innerHTML = `<p class="monitorempty">Tool calls will land here with latency bars.</p>`;
    document.querySelectorAll(".keypad span").forEach((key) => key.classList.remove("pressed"));
    if (clearSession) paintMetrics();
    else paintMetrics();
  }
  function setSession(next, note) {
    session = next;
    reset();
    transcript.innerHTML = "";
    tools.innerHTML = "";
    if (note) document.querySelector("#monitor-note").textContent = note;
    paintWaterfall();
    paintTelephonyDebug();
    paintMetrics();
  }

  playBtn.addEventListener("click", play);
  document.querySelector("#monitor-step").addEventListener("click", () => { pause(); if (transcript.querySelector(".monitorempty")) { transcript.innerHTML = ""; tools.innerHTML = ""; } step(); });
  document.querySelector("#monitor-barge").addEventListener("click", () => {
    if (transcript.querySelector(".monitorempty")) { transcript.innerHTML = ""; tools.innerHTML = ""; }
    revealUntil((event) => event.type === "interrupt");
  });
  document.querySelector("#monitor-dtmf").addEventListener("click", () => {
    if (transcript.querySelector(".monitorempty")) { transcript.innerHTML = ""; tools.innerHTML = ""; }
    revealUntil((event) => event.type === "dtmf");
  });
  document.querySelector("#monitor-reset").addEventListener("click", () => { reset(); transcript.innerHTML = ""; tools.innerHTML = ""; });
  document.querySelector("#monitor-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const phrase = document.querySelector("#monitor-phrase").value.trim().slice(0, 500);
    if (!phrase) return;
    let next;
    let note = "Simulator session from the API. Same menu brain as the Twilio webhook, no live number claimed.";
    try {
      next = await apiJson("/api/monitor/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phrase }),
      });
    } catch (error) {
      if (error.status === 401 || error.status === 403) { showTenantGuard(error.body?.error); return; }
      next = monitorFallbackSession(phrase);
      note = "API unreachable, so this ran on the deterministic zero key browser fallback. Still a simulator, still real menu numbers.";
    }
    setSession(next, note);
    play();
  });

  (async () => {
    let next;
    let note = "Press play and the call runs in about six seconds. Barge in cuts the assistant mid sentence. Press 1 confirms at Mama floor.";
    try {
      next = await apiJson("/api/monitor/session");
    } catch (error) {
      if (error.status === 401 || error.status === 403) { showTenantGuard("Your session is finished. Sign in again, or open the read only demo tenant."); return; }
      next = monitorFallbackSession();
      note = "API unreachable, so this is the deterministic zero key browser fallback. Simulator only, no live number claimed.";
    }
    setSession(next, note);
    if (!reducedMotion.matches) setTimeout(play, 650);
    else while (step()) { /* reduced motion: show the full call at once */ }
  })();
}

startMonitor();

/* Live number config report on the readiness page. Same checks as
   npm run check:live, served by GET /api/readiness/live. Presence and
   format only: the API never returns a secret value, and this painter
   builds DOM with textContent, never innerHTML from the payload.
   Not live until an outside phone completes the full order loop. */
async function paintLiveConfigChecks() {
  const box = document.querySelector("#live-config-checks");
  const summary = document.querySelector("#live-config-summary");
  if (!box) return;
  const statusLabel = {
    ready: "READY",
    warning: "WARNING",
    invalid: "INVALID",
    owner_step: "OWNER STEP",
  };
  try {
    const report = await apiJson("/api/readiness/live");
    if (summary) {
      summary.textContent = report.configReadyForTestCall
        ? "Config is ready for a test call. Still not live until an outside phone completes the full order loop."
        : `Not live. ${report.summary.ready} ready, ${report.summary.warning} warning, ${report.summary.invalid} invalid, ${report.summary.owner_step} owner step. ${report.blockers.length} go live blocker${report.blockers.length === 1 ? "" : "s"}: ${report.blockers.map((blocker) => blocker.label).join("; ")}.`;
    }
    box.textContent = "";
    let group = "";
    for (const check of report.checks) {
      if (check.group !== group) {
        group = check.group;
        const heading = document.createElement("h4");
        heading.className = "configgroup";
        heading.textContent = group;
        box.appendChild(heading);
      }
      const row = document.createElement("div");
      row.className = `configcheck config-${check.status}`;
      const pill = document.createElement("span");
      pill.className = "configpill";
      pill.textContent = statusLabel[check.status] || check.status;
      const body = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = check.label;
      const detail = document.createElement("p");
      detail.textContent = check.detail;
      body.append(title, detail);
      if (check.status !== "ready") {
        const fix = document.createElement("p");
        fix.className = "configfix";
        fix.textContent = `Fix: ${check.fix}`;
        body.appendChild(fix);
      }
      row.append(pill, body);
      box.appendChild(row);
    }
    const foot = document.createElement("p");
    foot.className = "configfix";
    foot.textContent = `Signature mode: ${report.webhook.signature.mode}. Voice webhook: POST ${report.webhook.voiceUrl}. Status callback: POST ${report.webhook.statusUrl}. Reproduce on the API host with npm run check:live.`;
    box.appendChild(foot);
  } catch {
    if (summary) {
      summary.textContent = "Live config report could not load from the API. The headline stands: no live number yet. Run npm run check:live on the API host for the same checks.";
    }
  }
}
paintLiveConfigChecks();

/* Super counter: seeded missed call recovery demo. Ranking mirrors
   callbackQueue in src/orders.js. No real caller is contacted. */
(function superCallbackDemo() {
  const btn = document.querySelector("#super-callback-demo");
  const out = document.querySelector("#super-callback-out");
  if (!btn || !out) return;
  btn.addEventListener("click", () => {
    const now = Date.now();
    const calls = [
      { caller: "Demo caller A", status: "missed", total: 3500, at: now - 12 * 60000 },
      { caller: "Demo caller B", status: "Needs callback", total: 7800, at: now - 4 * 60000 },
      { caller: "Demo caller C", status: "unclear", total: 0, at: now - 30 * 60000 },
    ].map((call) => {
      const age = Math.round((now - call.at) / 60000);
      const score = age * 2 + Math.min(60, Math.round(call.total / 500)) + (call.status === "Needs callback" ? 20 : 0);
      return { ...call, age, score };
    }).sort((a, b) => b.score - a.score);
    out.textContent = calls.map((call, i) => `${i + 1}. ${call.caller}, ${call.status}, waited ${call.age} min, priority ${call.score}`).join(" · ") + ". First script: Hello, na Mama T Kitchen dey call back. Abeg talk the order again make we confirm total before cooking.";
  });
})();

