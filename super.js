/* Menu guarantee, 24 Dec 2026. Every menu link closes the panel in the
   capture phase, before the browser follows the link or jumps to the hash.
   Escape, hash change and scrim taps close it too. Aria state stays in sync
   and the closed panel is inert, so it cannot sit over the page at the top. */
(function () {
  if (typeof document === "undefined") return;
  var burger = document.getElementById("burger");
  var menu = document.getElementById("mobilemenu") || document.getElementById("menu");
  if (!burger || !menu) return;
  document.querySelectorAll(".cl-burger,.cl-panel,[class*='email-pill'],[class*='mail-pill']").forEach(function (el) { el.remove(); });
  if (!burger.getAttribute("aria-controls")) burger.setAttribute("aria-controls", menu.id);
  var hiddenPattern = menu.hasAttribute("hidden") || menu.id === "mobilemenu";
  function isOpen() { return hiddenPattern ? !menu.hidden : menu.classList.contains("open"); }
  function sync() {
    var open = isOpen();
    burger.setAttribute("aria-expanded", String(open));
    burger.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    burger.classList.toggle("open", open);
    menu.setAttribute("aria-hidden", String(!open));
    if ("inert" in menu) menu.inert = !open;
  }
  function closeMenu() {
    menu.classList.remove("open");
    if (hiddenPattern) menu.hidden = true;
    var scrim = document.getElementById("scrim");
    if (scrim) scrim.classList.remove("show");
    document.body.classList.remove("menu-open", "menuOpen", "nav-open", "cl-open");
    document.body.style.overflow = "";
    sync();
  }
  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest("a") : null;
    if (a && menu.contains(a)) closeMenu();
  }, true);
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && isOpen()) { closeMenu(); burger.focus(); }
  }, true);
  window.addEventListener("hashchange", closeMenu);
  window.addEventListener("pageshow", closeMenu);
  var scrimEl = document.getElementById("scrim");
  if (scrimEl) scrimEl.addEventListener("click", closeMenu);
  burger.addEventListener("click", function () { setTimeout(sync, 0); });
  var closeBtn = document.getElementById("menuClose");
  if (closeBtn) closeBtn.addEventListener("click", function () { setTimeout(sync, 0); });
  if (typeof MutationObserver !== "undefined") {
    new MutationObserver(sync).observe(menu, { attributes: true, attributeFilter: ["class", "hidden"] });
  }
  closeMenu();
})();

/* ShopVoice new tools. Prices come from the live DEMO_MENU in app.js, unchanged. */
(function (root) {
  "use strict";
  function orderTotal(menu, qty) {
    var lines = [], total = 0;
    menu.forEach(function (item) {
      var q = Math.max(0, Math.floor(Number(qty[item.id]) || 0));
      if (q > 0) { lines.push({ id: item.id, name: item.name, qty: q, price: item.price, total: q * item.price }); total += q * item.price; }
    });
    return { lines: lines, total: total };
  }
  function readback(menu, qty) {
    var r = orderTotal(menu, qty);
    if (!r.lines.length) return "No items yet. Tap plus on a dish and the readback sentence builds here.";
    var parts = r.lines.map(function (l) { return l.qty + " x " + l.name + " at " + naira(l.price); });
    return "I hear " + parts.join(", ") + ". Total na " + naira(r.total) + ". Make I confirm am?";
  }
  function naira(n) { return "\u20A6" + Number(n).toLocaleString("en-NG"); }
  function rushPlan(calls, minutesPerCall, people, callbackPct) {
    calls = Math.max(0, Math.floor(calls)); minutesPerCall = Math.max(0.5, minutesPerCall);
    people = Math.max(1, Math.floor(people)); callbackPct = Math.min(100, Math.max(0, callbackPct));
    var demand = calls * minutesPerCall, capacity = people * 60;
    var handled = Math.min(calls, Math.floor(capacity / minutesPerCall));
    var callbacks = Math.round(calls * callbackPct / 100);
    return { demandMinutes: Math.round(demand), capacityMinutes: capacity, handledByHand: handled,
      missedByHand: calls - handled, slipsParallel: calls - callbacks, callbacks: callbacks };
  }
  var api = { orderTotal: orderTotal, readback: readback, rushPlan: rushPlan, naira: naira };
  root.SuperTools = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof document === "undefined") return;
  var menu = (typeof DEMO_MENU !== "undefined" && Array.isArray(DEMO_MENU)) ? DEMO_MENU : [];
  var list = document.getElementById("sx-menu-list");
  if (list && menu.length) {
    var qty = {};
    list.innerHTML = menu.map(function (item) {
      return '<div class="sx-stepper"><div><strong>' + item.name + '</strong><br><span class="sx-note">' + naira(item.price) + '</span></div>' +
        '<div class="sx-qty"><button type="button" data-sx-dec="' + item.id + '" aria-label="Remove one ' + item.name + '">-</button>' +
        '<output id="sx-qty-' + item.id + '">0</output>' +
        '<button type="button" data-sx-inc="' + item.id + '" aria-label="Add one ' + item.name + '">+</button></div></div>';
    }).join("");
    var out = document.getElementById("sx-order-out");
    function paint() {
      menu.forEach(function (item) { document.getElementById("sx-qty-" + item.id).textContent = qty[item.id] || 0; });
      var r = orderTotal(menu, qty);
      out.innerHTML = '<div class="sx-big">' + naira(r.total) + '</div><p style="margin:6px 0 0">' + readback(menu, qty) + '</p>' +
        '<p class="sx-note" style="margin:8px 0 0">Priced from the same menu the call parser uses. Nothing is sent anywhere.</p>';
    }
    list.addEventListener("click", function (e) {
      var inc = e.target.closest("[data-sx-inc]"), dec = e.target.closest("[data-sx-dec]");
      if (inc) qty[inc.dataset.sxInc] = Math.min(20, (qty[inc.dataset.sxInc] || 0) + 1);
      if (dec) qty[dec.dataset.sxDec] = Math.max(0, (qty[dec.dataset.sxDec] || 0) - 1);
      if (inc || dec) paint();
    });
    var clear = document.getElementById("sx-order-clear");
    if (clear) clear.addEventListener("click", function () { qty = {}; paint(); });
    var copy = document.getElementById("sx-order-copy");
    if (copy) copy.addEventListener("click", function () {
      var text = readback(menu, qty);
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { copy.textContent = "Copied readback"; }, function () { copy.textContent = text; });
    });
    paint();
  }
  var rushBtn = document.getElementById("sx-rush-run");
  if (rushBtn) rushBtn.addEventListener("click", function () {
    var r = rushPlan(+document.getElementById("sx-rush-calls").value, +document.getElementById("sx-rush-mins").value,
      +document.getElementById("sx-rush-people").value, +document.getElementById("sx-rush-callback").value);
    document.getElementById("sx-rush-out").innerHTML =
      "<table><tr><th>By hand in the busiest hour</th><td>" + r.handledByHand + " calls handled, " + r.missedByHand + " missed. Demand " + r.demandMinutes + " minutes against " + r.capacityMinutes + " minutes of hands.</td></tr>" +
      "<tr><th>Answered in parallel</th><td>" + r.slipsParallel + " confirmed slips, " + r.callbacks + " callbacks for unclear orders.</td></tr></table>" +
      '<p class="sx-note" style="margin:8px 0 0">Planning arithmetic from your inputs, not a promise. Unclear orders still become callbacks, nobody cooks a guess.</p>';
  });
})(typeof window !== "undefined" ? window : globalThis);

/* Next loop 26 Dec: live kitchen order board */
(function(){function go(){if(document.getElementById('next26'))return;var s=document.createElement('section');s.id='next26';s.style.cssText='max-width:1100px;margin:32px auto;padding:24px;border:2px solid #fb923c;border-radius:18px;font-family:system-ui;background:#1a0f05;color:#fff';s.innerHTML='<h2>Live Kitchen Order Board</h2><p>Voice orders land here. Add an order, move it New to Cooking to Ready, and export the board. Saved on this device.</p><label>Customer <input id=n26who value="Ada"></label> <label>Order <input id=n26item value="2x jollof, extra chicken" style="width:35%"></label> <button id=n26add type=button>Add order</button> <button id=n26exp type=button>Export board</button><div id=n26board style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:16px"></div><pre id=n26out aria-live=polite></pre>';(document.querySelector('main')||document.body).appendChild(s);var cols=['New','Cooking','Ready'],orders=[];try{orders=JSON.parse(localStorage.getItem('shop-next26')||'[]')}catch(e){}if(!orders.length)orders=[{who:'Demo',item:'1x suya platter',col:0,at:new Date().toISOString()}];function render(){localStorage.setItem('shop-next26',JSON.stringify(orders));document.getElementById('n26board').innerHTML=cols.map(function(c,ci){return '<div style="background:#2a1a0a;border-radius:12px;padding:12px"><h3>'+c+' ('+orders.filter(function(o){return o.col===ci}).length+')</h3>'+orders.map(function(o,i){return o.col===ci?'<div style="background:#fff;color:#111;border-radius:10px;padding:10px;margin:8px 0"><strong>'+o.who+'</strong><br>'+o.item+'<br><small>'+o.at+'</small>'+(ci<2?'<br><button type=button data-adv='+i+'>Move to '+cols[ci+1]+'</button>':'<br>READY FOR PICKUP')+'</div>':''}).join('')+'</div>'}).join('');document.querySelectorAll('[data-adv]').forEach(function(b){b.onclick=function(){orders[+b.dataset.adv].col++;render();document.getElementById('n26out').textContent='Order moved. Board: '+orders.filter(function(o){return o.col===2}).length+' ready.'}})}document.getElementById('n26add').onclick=function(){orders.push({who:document.getElementById('n26who').value,item:document.getElementById('n26item').value,col:0,at:new Date().toISOString()});render()};document.getElementById('n26exp').onclick=function(){var a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify({feature:'live kitchen order board',orders:orders},null,2)],{type:'application/json'}));a.download='shopvoice-kitchen-board.json';a.click()};render()}if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',go);else go()})();
