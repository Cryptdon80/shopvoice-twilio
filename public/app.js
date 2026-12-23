const money = (value) => "₦" + Number(value || 0).toLocaleString("en-NG");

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
  const response = await fetch("/api/orders");
  const orders = await response.json();
  document.querySelector("#count").textContent = `${orders.length} orders`;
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
  try {
    const response = await fetch("/api/simulate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!response.ok) throw new Error("simulate failed");
    const result = await response.json();
    pendingOrderId = result.order.status === "Awaiting confirmation" ? result.order.id : null;
    reply.textContent = `ShopVoice: ${result.reply}`;
    const box = document.querySelector("#confirmbox");
    if (box) box.hidden = !pendingOrderId;
    const input = document.querySelector("#order-text");
    if (input) input.value = text;
  } catch {
    reply.textContent = "ShopVoice could not reach the counter. Try again, or mark this for callback.";
  }
  await load();
}

async function confirmSimulated(payload) {
  const reply = document.querySelector("#reply");
  if (!pendingOrderId || !reply) return;
  reply.textContent = "Listening...";
  try {
    const response = await fetch(`/api/orders/${encodeURIComponent(pendingOrderId)}/confirm`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!response.ok) throw new Error("confirm failed");
    const result = await response.json();
    reply.textContent = `ShopVoice: ${result.reply}`;
    pendingOrderId = result.needsConfirmation ? result.order.id : null;
    const box = document.querySelector("#confirmbox");
    if (box) box.hidden = !pendingOrderId;
  } catch {
    reply.textContent = "Confirmation did not reach the counter. The kitchen has not acted on it.";
  }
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
  await fetch(`/api/orders/${encodeURIComponent(button.dataset.order)}/status`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ status: button.dataset.status }),
  });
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
    const report = await (await fetch("/api/report")).json();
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
