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
    return await fetch(apiBase() + path, {
      credentials: "include",
      ...options,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}
async function apiJson(path, options = {}) {
  const response = await apiFetch(path, options);
  if (!response.ok) throw new Error(`API ${response.status}`);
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
    link.textContent = session.role === "demo" ? "Demo shop" : `Signed in · ${short}`;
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
document.addEventListener("DOMContentLoaded", paintSignedInNav);
paintSignedInNav();


const DEMO_MENU = [
  { id: "jollof", name: "Jollof rice and chicken", price: 3500, aliases: ["jollof rice and chicken", "jollof rice", "jollof"] },
  { id: "friedrice", name: "Fried rice and chicken", price: 3500, aliases: ["fried rice and chicken", "fried rice"] },
  { id: "whiterice", name: "White rice and stew", price: 3000, aliases: ["white rice and stew", "rice and stew", "white rice"] },
  { id: "amala", name: "Amala and ewedu", price: 3000, aliases: ["amala and ewedu", "amala ewedu", "amala"] },
  { id: "egusi", name: "Swallow and egusi", price: 3200, aliases: ["swallow and egusi", "egusi soup", "egusi"] },
  { id: "efo", name: "Swallow and efo riro", price: 3200, aliases: ["swallow and efo riro", "efo riro", "efo"] },
  { id: "beans", name: "Beans porridge", price: 2000, aliases: ["beans porridge", "beans"] },
  { id: "plantain", name: "Fried plantain", price: 1200, aliases: ["fried plantain", "plantain", "dodo"] },
  { id: "zobo", name: "Cold zobo", price: 800, aliases: ["cold zobo", "zobo"] },
];
const DEMO_NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, a: 1, an: 1 };
let demoSequence = 2001;
const demoOrders = [
  { id: "DEMO-1042", caller: "Demo caller", text: "Abeg, two jollof and one cold zobo", items: [{ id: "jollof", name: "Jollof rice and chicken", qty: 2, price: 3500, total: 7000 }, { id: "zobo", name: "Cold zobo", qty: 1, price: 800, total: 800 }], total: 7800, status: "New", confirmed: true, source: "Demo fallback", time: "Just now", receipt: "Demo fallback order. Total: ₦7,800" },
  { id: "DEMO-1041", caller: "Demo regular", text: "Keep am for me, two amala and ewedu, I go come by 6pm", items: [{ id: "amala", name: "Amala and ewedu", qty: 2, price: 3000, total: 6000 }], total: 6000, status: "Reserved", confirmed: true, source: "Demo fallback", time: "Pickup 6pm", reservation: { pickupTime: "6pm" }, receipt: "Demo fallback order. Total: ₦6,000" },
];
function demoParse(text) {
  const cleaned = String(text || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const items = [];
  for (const dish of DEMO_MENU) {
    const alias = dish.aliases.find((name) => cleaned.includes(name));
    if (!alias) continue;
    const before = cleaned.slice(Math.max(0, cleaned.indexOf(alias) - 24), cleaned.indexOf(alias));
    const match = before.match(/(\d+|one|two|three|four|five|six|seven|eight|nine|ten|a|an)\s*(?:plates?|portions?|packs?|bottles?)?\s*(?:of\s*)?$/);
    const qty = match ? (DEMO_NUMBERS[match[1]] || Number(match[1])) : 1;
    items.push({ id: dish.id, name: dish.name, qty, price: dish.price, total: qty * dish.price });
  }
  if (!items.length && /\busual\b/.test(cleaned)) {
    items.push({ id: "jollof", name: "Jollof rice and chicken", qty: 2, price: 3500, total: 7000 });
    items.push({ id: "zobo", name: "Cold zobo", qty: 1, price: 800, total: 800 });
  }
  return items;
}
function demoReply(order) {
  if (!order.items.length) return "I no hear the order clear. Abeg talk am again, like two jollof and one cold zobo.";
  const list = order.items.map((item) => `${item.qty} ${item.name}`).join(", ");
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
  order.receipt = `Demo fallback order ${order.id}\nTotal: ${money(order.total)}`;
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
    return { order, reply: `I don change am. ${demoReply(order)}`, needsConfirmation: true, demoFallback: true };
  }
  const confirmed = payload.digits === "1" || /\b(yes|correct|confirm|okay|ok)\b/.test(speech);
  order.confirmed = confirmed;
  order.status = confirmed ? "New" : "Needs callback";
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
    lowStock: [{ name: "Amala and ewedu", stock: 3 }],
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
  const items = order.items.length
    ? order.items.map((item) => `
        <div class="items"><span>${item.qty} × ${escapeHtml(item.name)}</span><span>${money(item.total)}</span></div>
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
      <details>
        <summary>Receipt preview</summary>
        <pre>${escapeHtml(order.receipt || "")}</pre>
      </details>
      ${action ? `<button class="action" type="button" data-order="${escapeHtml(order.id)}" data-status="${action[0]}">${action[1]}</button>` : ""}
    </article>`;
}

async function load() {
  if (!document.querySelector("#orders")) { loadReport(); return; }
  let orders;
  let fallback = false;
  try {
    orders = await apiJson("/api/orders");
    if (!Array.isArray(orders)) throw new Error("bad orders");
  } catch {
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
  const button = event.target.closest("[data-order]");
  if (!button) return;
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
    } catch { /* load below falls back to demo slips if the counter is down */ }
  }
  await load();
});

const phraseFromLink = new URLSearchParams(location.search).get("phrase");
if (phraseFromLink && document.querySelector("#reply")) simulate(phraseFromLink.slice(0, 500));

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
    "“Oya, two amala and ewedu and one efo riro.”",
    "“No be two, na three jollof abeg.”",
    "“One swallow and egusi and one cold zobo.”",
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
  try {
    let report;
    try { report = await apiJson("/api/report"); } catch { report = demoReport(); }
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

/* Sleek creative: animated counters + gentle parallax tilt. */
function startCounters() {
  const els = document.querySelectorAll("[data-count]");
  if (!els.length) return;
  const paint = (el, value) => {
    el.textContent = (el.dataset.prefix || "") + Math.round(value).toLocaleString("en-NG");
  };
  if (reducedMotion.matches || !("IntersectionObserver" in window)) {
    els.forEach((el) => paint(el, Number(el.dataset.count)));
    return;
  }
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      observer.unobserve(entry.target);
      const el = entry.target;
      const target = Number(el.dataset.count);
      const start = performance.now();
      const duration = 1300;
      const step = (now) => {
        const t = Math.min((now - start) / duration, 1);
        paint(el, target * (1 - Math.pow(1 - t, 3)));
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }, { threshold: 0.5 });
  els.forEach((el) => observer.observe(el));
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
