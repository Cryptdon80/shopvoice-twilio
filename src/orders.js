export const MENU = [
  { id: "jollof", name: "Jollof rice and chicken", price: 3500, floor: 3200, stock: 12, substitute: "friedrice", aliases: ["jollof rice and chicken", "jollof rice", "jollof"] },
  { id: "friedrice", name: "Fried rice and chicken", price: 3500, floor: 3200, stock: 10, substitute: "jollof", aliases: ["fried rice and chicken", "fried rice"] },
  { id: "whiterice", name: "White rice and stew", price: 3000, floor: 2700, stock: 9, substitute: "jollof", aliases: ["white rice and stew", "rice and stew", "white rice"] },
  { id: "amala", name: "Amala with ewedu", price: 3000, floor: 2700, stock: 3, substitute: "efo", aliases: ["amala with ewedu", "amala and ewedu", "amala ewedu", "amala"] },
  { id: "egusi", name: "Swallow with egusi", price: 3200, floor: 2900, stock: 8, substitute: "efo", aliases: ["swallow with egusi", "swallow and egusi", "egusi soup", "egusi"] },
  { id: "efo", name: "Swallow with efo riro", price: 3200, floor: 2900, stock: 7, substitute: "egusi", aliases: ["swallow with efo riro", "swallow and efo riro", "efo riro soup", "efo riro", "efo"] },
  { id: "beans", name: "Beans porridge", price: 2000, floor: 1800, stock: 0, substitute: "plantain", aliases: ["beans porridge", "beans"] },
  { id: "plantain", name: "Fried plantain", price: 1200, floor: 1000, stock: 8, substitute: "zobo", aliases: ["fried plantain", "plantain", "dodo"] },
  { id: "zobo", name: "Cold zobo", price: 800, floor: 700, stock: 15, substitute: "plantain", aliases: ["cold zobo", "zobo"] },
];

export const menuItem = (id) => MENU.find((item) => item.id === id);
export const money = (value) => Number(value || 0).toLocaleString("en-NG");

// How a dish is said back to a caller. Soup is not counted at a
// Nigerian counter: efo riro and egusi come with swallow, amala comes in
// wraps. The slip keeps qty x name, the voice never counts soup.
export function spokenItem(item) {
  const qty = Number(item?.qty || 1);
  if (item?.id === "amala") return `${qty} wrap${qty === 1 ? "" : "s"} of amala with ewedu`;
  if (item?.id === "egusi" || item?.id === "efo") {
    return qty === 1 ? item.name : `${item.name} for ${qty}`;
  }
  return `${qty} ${item.name}`;
}

export function spokenItems(items = []) {
  return items.map(spokenItem).join(", ");
}

// Seeded demo memory only. A real caller with no saved usual is never guessed.
export const USUALS = {
  "demo caller": { label: "Demo regular", visits: 6, items: [{ id: "jollof", qty: 2 }, { id: "zobo", qty: 1 }] },
  "+234 803 \u2022\u2022\u2022 2214": { label: "Seeded demo regular", visits: 6, items: [{ id: "jollof", qty: 2 }, { id: "zobo", qty: 1 }] },
};

export function usualOrder(caller = "") {
  const saved = USUALS[String(caller || "").trim().toLowerCase()] || USUALS[String(caller || "").trim()];
  if (!saved) return null;
  const items = saved.items.map(({ id, qty }) => {
    const item = menuItem(id);
    return { id, name: item.name, qty, price: item.price, total: qty * item.price };
  });
  return { ...saved, items, total: items.reduce((sum, item) => sum + item.total, 0) };
}

function amountsIn(text) {
  const raw = String(text || "").toLowerCase().replace(/(\d),(\d)/g, "$1$2");
  const found = [];
  for (const match of raw.matchAll(/(\d+(?:\.\d+)?)\s*(k|thousand)?\b/g)) {
    let value = Number(match[1]);
    if (match[2]) value *= 1000;
    if (value >= 500) found.push({ value: Math.round(value), index: match.index });
  }
  return found;
}

export function parseOffer(text = "") {
  const cleaned = clean(text);
  if (!/\b(pay|offer|give you|last price|reduce|bargain|discount|comot something|make am)\b/.test(cleaned)) return null;
  const amounts = amountsIn(text);
  return amounts.length ? amounts[amounts.length - 1].value : null;
}

export function priceClaims(text = "") {
  const cleaned = clean(text);
  if (parseOffer(text)) return [];
  const amounts = amountsIn(text);
  if (!amounts.length) return [];
  const claims = [];
  for (const item of MENU) {
    const alias = item.aliases.find((name) => cleaned.includes(name));
    if (!alias) continue;
    const near = amounts.find((amount) => amount.value !== item.price);
    if (near && /\b(hear|na|is|suppose|sell|sold|price|why|no be)\b/.test(cleaned)) {
      claims.push({ id: item.id, name: item.name, claimed: near.value, menuPrice: item.price });
    }
  }
  return claims;
}

export function floorTotal(items = []) {
  return items.reduce((sum, item) => sum + (menuItem(item.id)?.floor ?? item.price) * item.qty, 0);
}

export function bargain(items = [], offer = null) {
  const listTotal = items.reduce((sum, item) => sum + item.total, 0);
  const floor = floorTotal(items);
  if (!offer || !items.length) return null;
  if (offer >= listTotal) return { offer, listTotal, floor, accepted: false, counter: listTotal, note: "Offer covers the menu total. No discount needed." };
  if (offer >= floor) return { offer, listTotal, floor, accepted: true, counter: offer, savings: listTotal - offer, note: "Inside Mama T floor. Accepted." };
  return { offer, listTotal, floor, accepted: false, counter: floor, savings: listTotal - floor, note: "Below Mama T floor. Counter at the floor, never below." };
}

export function parseReservation(text = "") {
  const cleaned = clean(text);
  if (!/\b(keep am|keep for me|reserve|reservation|hold am|hold for me)\b/.test(cleaned)) return null;
  const time = cleaned.match(/\b(?:by|at|till|until|reach)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/) || cleaned.match(/\b(?:by|at|till|until)\s*(\d{1,2})\b/);
  let pickupTime = "today";
  if (time) {
    const hour = time[1];
    const minute = time[2] && time[2].length === 2 ? `:${time[2]}` : "";
    const suffix = time[3] || (Number(hour) >= 1 && Number(hour) <= 11 ? "pm" : "");
    pickupTime = `${hour}${minute}${suffix}`;
  }
  return { pickupTime, holdNote: "Kitchen holds it till pickup time, then 30 minutes grace before release." };
}

export function stockCheck(items = []) {
  const out = [];
  const low = [];
  for (const item of items) {
    const menu = menuItem(item.id);
    if (!menu) continue;
    if (menu.stock <= 0 || item.qty > menu.stock) out.push({ ...item, stock: menu.stock });
    else if (menu.stock <= 3) low.push({ ...item, stock: menu.stock });
  }
  return { out, low };
}

export function pivotProposal(items = []) {
  const { out } = stockCheck(items);
  if (!out.length) return null;
  const first = out[0];
  const sub = menuItem(menuItem(first.id).substitute);
  if (!sub || sub.stock <= 0) return { out: first, substitute: null };
  return {
    out: first,
    substitute: { id: sub.id, name: sub.name, qty: first.qty, price: sub.price, total: sub.price * first.qty },
    priceDifference: sub.price * first.qty - first.total,
  };
}

export function applyPivot(order) {
  if (!order?.pivot?.substitute) return order;
  const outId = order.pivot.out.id;
  order.items = order.items.flatMap((item) => item.id === outId ? [order.pivot.substitute] : [item]);
  order.total = order.items.reduce((sum, item) => sum + item.total, 0);
  order.pivotApplied = true;
  return order;
}

export function dailyReport(orders = []) {
  const confirmed = orders.filter((order) => ["New", "Cooking", "Ready"].includes(order.status));
  const callbacks = orders.filter((order) => order.status === "Needs callback");
  const reserved = orders.filter((order) => order.status === "Reserved");
  const awaiting = orders.filter((order) => order.status === "Awaiting confirmation");
  const revenue = confirmed.reduce((sum, order) => sum + order.total, 0);
  const reservedValue = reserved.reduce((sum, order) => sum + order.total, 0);
  const counts = new Map();
  for (const order of [...confirmed, ...reserved]) {
    for (const item of order.items || []) counts.set(item.name, (counts.get(item.name) || 0) + item.qty);
  }
  const topItem = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] || null;
  const outStock = MENU.filter((item) => item.stock <= 0).map((item) => item.name);
  const lowStock = MENU.filter((item) => item.stock > 0 && item.stock <= 3).map((item) => ({ name: item.name, stock: item.stock }));
  const spoken = `Mama T, today ShopVoice catch ${confirmed.length} confirmed order${confirmed.length === 1 ? "" : "s"} worth ${money(revenue)} naira. ${callbacks.length} need callback. ${reserved.length} keep am reservation dey wait, worth ${money(reservedValue)} naira.${topItem ? ` Na ${topItem[0]} move pass, ${topItem[1]} portion${topItem[1] === 1 ? "" : "s"}.` : ""}${outStock.length ? ` ${outStock.join(", ")} don finish.` : ""}${lowStock.length ? ` ${lowStock.map((item) => `${item.name} remain ${item.stock}`).join(", ")}.` : ""}`;
  return { confirmed: confirmed.length, revenue, callbacks: callbacks.length, reserved: reserved.length, reservedValue, awaiting: awaiting.length, topItem: topItem ? { name: topItem[0], qty: topItem[1] } : null, outStock, lowStock, spoken };
}



/* Super counter rules: modifiers, split bill, callback queue, kitchen ETA. */
export function parseModifiers(text = "") {
  const cleaned = clean(text);
  const notes = [];
  if (/\b(no pepper|without pepper|pepper no|no spicy|not spicy)\b/.test(cleaned)) notes.push({ id: "no-pepper", label: "No pepper", priceDelta: 0 });
  else if (/\b(extra pepper|pepper well|very spicy|hot well|make am hot)\b/.test(cleaned)) notes.push({ id: "extra-pepper", label: "Extra pepper", priceDelta: 0 });
  else if (/\b(mild|small pepper|pepper small)\b/.test(cleaned)) notes.push({ id: "mild", label: "Mild, small pepper", priceDelta: 0 });
  if (/\b(no onion|without onion|onion no)\b/.test(cleaned)) notes.push({ id: "no-onion", label: "No onion", priceDelta: 0 });
  if (/\b(cold zobo|zobo cold|make zobo cold|chilled zobo)\b/.test(cleaned) && /\bzobo\b/.test(cleaned)) notes.push({ id: "cold-zobo", label: "Zobo served cold", priceDelta: 0 });
  if (/\b(separate pack|pack separate|separate am|different pack)\b/.test(cleaned)) notes.push({ id: "separate-pack", label: "Pack separately", priceDelta: 0 });
  const conflict = notes.some((n) => n.id === "no-pepper") && /\b(extra pepper|very spicy)\b/.test(cleaned);
  return {
    notes, conflict,
    readBack: notes.length ? `Kitchen note: ${notes.map((n) => n.label.toLowerCase()).join(", ")}. No price change for these notes.` : "",
    action: conflict ? "Pepper instruction conflicts. Ask the caller to choose before cooking." : notes.length ? "Read the kitchen note back and wait for yes." : "No kitchen modifier heard."
  };
}
export function splitBill(items = [], people = 1) {
  const count = Math.max(1, Math.min(20, Math.floor(Number(people) || 1)));
  const total = items.reduce((sum, item) => sum + item.total, 0);
  const base = Math.floor(total / count);
  const remainder = total - base * count;
  const shares = Array.from({ length: count }, (_, i) => base + (i < remainder ? 1 : 0));
  return { people: count, total, shares, note: remainder ? `First ${remainder} share${remainder === 1 ? "" : "s"} carry one extra naira so the split adds up exactly.` : "Equal shares. The split adds up exactly." };
}
export function parseSplit(text = "", items = []) {
  const cleaned = clean(text);
  const match = cleaned.match(/\b(?:split|share|divide)(?: am| it| the bill)? (?:for|between|among|into)?\s*(\d+|two|three|four|five|six)\b/) || cleaned.match(/\bfor (\d+|two|three|four|five|six) people\b/);
  if (!match) return null;
  const people = NUMBERS[match[1]] || Number(match[1]);
  return people > 1 ? splitBill(items, people) : null;
}
const PREP_MINUTES = { jollof: 8, friedrice: 8, whiterice: 7, amala: 6, egusi: 6, efo: 6, beans: 7, plantain: 5, zobo: 1 };
export function kitchenEta(items = [], queueOrders = 0) {
  if (!items.length) return { ok: false, label: "No ETA without an order", action: "Hear the order first. ShopVoice will not invent a pickup time." };
  const portions = items.reduce((sum, item) => sum + item.qty, 0);
  const longest = Math.max(...items.map((item) => PREP_MINUTES[item.id] || 7));
  const batchExtra = Math.max(0, portions - 2) * 2;
  const queueExtra = Math.max(0, Math.floor(Number(queueOrders) || 0)) * 4;
  const low = longest + batchExtra + queueExtra;
  const high = low + 5;
  return {
    ok: true, portions, queueOrders: Math.max(0, Math.floor(Number(queueOrders) || 0)),
    etaMinutes: [low, high], rush: low >= 25,
    label: `About ${low} to ${high} minutes`,
    action: low >= 25 ? "Kitchen is loaded. Say the range plainly and offer keep am reservation instead of promising fast pickup." : "Say the range, not a single minute. Confirm pickup time after the yes.",
    note: "Estimate from seeded prep minutes and queue count. It is not a live kitchen sensor."
  };
}
export function callbackQueue(calls = [], now = Date.now()) {
  return calls
    .filter((call) => call && ["Needs callback", "missed", "unclear"].includes(call.status))
    .map((call) => {
      const ageMinutes = Math.max(0, Math.round((now - Number(call.at || now)) / 60000));
      const value = Number(call.total || 0);
      const score = ageMinutes * 2 + Math.min(60, Math.round(value / 500)) + (call.status === "Needs callback" ? 20 : 0);
      return { ...call, ageMinutes, priorityScore: score, script: `Hello, na Mama T Kitchen dey call back. We miss your order call ${ageMinutes} minute${ageMinutes === 1 ? "" : "s"} ago. Abeg talk the order again make we confirm total before cooking.` };
    })
    .sort((a, b) => b.priorityScore - a.priorityScore);
}

const NUMBERS = {
  one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  wan: 1, tu: 2, too: 2, tri: 3, tree: 3, a: 1, an: 1,
};
const NUMBER_WORDS = Object.keys(NUMBERS).join("|");

// Speech recognition mishearings for Nigerian dish names, mapped back to
// menu words before alias matching. Only close phonetic variants of real
// menu items are mapped. Anything else stays unmatched, so the parser
// asks for clarification or books a callback instead of inventing a dish
// or a price. Order matters: longest phrases first.
const ASR_REPLACEMENTS = [
  [/\bswallow with e forero\b/g, "swallow with efo riro"],
  [/\bswallow with e go see\b/g, "swallow with egusi"],
  [/\ba mala with ewe do\b/g, "amala with ewedu"],
  [/\ba mala and ewe do\b/g, "amala and ewedu"],
  [/\bamala with ewe do\b/g, "amala with ewedu"],
  [/\ba mala ewedu\b/g, "amala ewedu"],
  [/\beffo reero\b/g, "efo riro"],
  [/\befo reero\b/g, "efo riro"],
  [/\be forero\b/g, "efo riro"],
  [/\befo hero\b/g, "efo riro"],
  [/\befo riroo\b/g, "efo riro"],
  [/\be go see soup\b/g, "egusi soup"],
  [/\be go see\b/g, "egusi"],
  [/\begoosee\b/g, "egusi"],
  [/\begussi\b/g, "egusi"],
  [/\begusi soup\b/g, "egusi soup"],
  [/\ba goosey\b/g, "egusi"],
  [/\bamallah\b/g, "amala"],
  [/\ba mala\b/g, "amala"],
  [/\bewe do\b/g, "ewedu"],
  [/\bewedoo\b/g, "ewedu"],
  [/\byewedu\b/g, "ewedu"],
  [/\bjoloff rice\b/g, "jollof rice"],
  [/\bjolloff rice\b/g, "jollof rice"],
  [/\bjolof rice\b/g, "jollof rice"],
  [/\bjoloff\b/g, "jollof"],
  [/\bjolloff\b/g, "jollof"],
  [/\bjolof\b/g, "jollof"],
  [/\bcold zobbo\b/g, "cold zobo"],
  [/\bcold zo bo\b/g, "cold zobo"],
  [/\bzobbo\b/g, "zobo"],
  [/\bzo bo\b/g, "zobo"],
  [/\bzoboo\b/g, "zobo"],
  [/\bdough dough\b/g, "dodo"],
  [/\bdo do\b/g, "dodo"],
  [/\braps of amala\b/g, "wraps of amala"],
  [/\brap of amala\b/g, "wrap of amala"],
  [/\bwraps amala\b/g, "wraps of amala"],
];

export function normalizeAsr(text) {
  let cleaned = String(text || "")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  for (const [pattern, replacement] of ASR_REPLACEMENTS) {
    cleaned = cleaned.replace(pattern, replacement);
  }
  return cleaned.replace(/\s+/g, " ").trim();
}

function clean(text) {
  return normalizeAsr(text);
}

function quantityBefore(text, index) {
  const before = text.slice(Math.max(0, index - 42), index);
  const correction = before.match(
    new RegExp(`(?:na|make am|make it)\\s+(\\d+|${NUMBER_WORDS})\\s*(?:plates?|portions?|packs?|bottles?|pieces?|wraps?)?\\s*(?:of\\s*)?$`)
  );
  if (correction) return NUMBERS[correction[1]] || Number(correction[1]);

  const match = before.match(
    new RegExp(`(\\d+|${NUMBER_WORDS})\\s*(?:plates?|portions?|packs?|bottles?|pieces?|wraps?)?\\s*(?:of\\s*)?$`)
  );
  if (!match) return 1;
  return NUMBERS[match[1]] || Number(match[1]);
}

export function parseOrder(text = "", options = {}) {
  const cleaned = clean(text);
  const byId = new Map();

  for (const item of MENU) {
    for (const alias of item.aliases) {
      let from = 0;
      let found = false;
      while (true) {
        const index = cleaned.indexOf(alias, from);
        if (index < 0) break;
        const after = cleaned.slice(index + alias.length, index + alias.length + 24);
        if (/^\s*(na|is)\s+\d/.test(after)) { from = index + alias.length; continue; }
        found = true;
        const qty = quantityBefore(cleaned, index);
        const current = byId.get(item.id);
        if (current) {
          current.qty += qty;
          current.total = current.qty * current.price;
        } else {
          byId.set(item.id, { id: item.id, name: item.name, qty, price: item.price, total: qty * item.price });
        }
        from = index + alias.length;
      }
      if (found) break;
    }
  }

  let items = [...byId.values()];
  const wantsUsual = /\b(my usual|the usual|usual abeg|as usual)\b/.test(cleaned);
  const usual = wantsUsual ? usualOrder(options.caller || "Demo caller") : null;
  if (!items.length && usual) items = usual.items;
  const offer = parseOffer(text);
  return {
    items,
    total: items.reduce((sum, item) => sum + item.total, 0),
    pidgin: /\b(abeg|wetin|dey|wan|oya|na|no wahala)\b/.test(cleaned),
    ok: items.length > 0,
    wantsUsual,
    usual: usual ? { label: usual.label, visits: usual.visits } : null,
    offer,
    bargain: bargain(items, offer),
    claims: priceClaims(text),
    reservation: parseReservation(text),
    stock: stockCheck(items),
    pivot: pivotProposal(items),
    modifiers: parseModifiers(text),
    split: parseSplit(text, items),
    eta: kitchenEta(items, options.queueOrders || 0),
  };
}

export function buildReply(parsed) {
  if (!parsed.ok) {
    if (parsed.wantsUsual && !parsed.usual) return "I no get your usual saved yet, so I no go guess am. Talk the order full, or I go mark am for callback.";
    return spokenSummary(parsed);
  }
  const parts = [];
  for (const claim of parsed.claims || []) {
    parts.push(`Make I clear am with truth: ${claim.name} na ${money(claim.menuPrice)} naira for menu, no be ${money(claim.claimed)} naira. Na menu price I dey use.`);
  }
  if (parsed.pivot?.substitute) {
    const { out, substitute } = parsed.pivot;
    parts.push(`${out.name} don finish for today. I no go just swap am without your yes. ${substitute.name} dey, ${money(substitute.price)} naira each. If you wan ${spokenItem(substitute)} instead, talk yes or press 1. If no, talk no or press 2 and shop go call you back.`);
    return parts.join(" ");
  }
  if (parsed.usual) parts.push(`Welcome back. Your usual from ${parsed.usual.visits} demo visits na this one.`);
  if (parsed.bargain) {
    const deal = parsed.bargain;
    if (deal.accepted) parts.push(`Mama T fit do am for ${money(deal.counter)} naira. You save ${money(deal.savings)} naira, and e still dey inside her floor.`);
    else if (deal.offer < deal.listTotal) parts.push(`I hear your ${money(deal.offer)} naira offer. Mama T floor for this order na ${money(deal.counter)} naira. I no fit go below that one.`);
  }
  if (parsed.reservation) {
    const total = parsed.bargain?.accepted ? parsed.bargain.counter : parsed.bargain && parsed.bargain.offer < parsed.total ? parsed.bargain.counter : parsed.total;
    const list = spokenItems(parsed.items);
    parts.push(`Keep am locked: ${list}, pickup ${parsed.reservation.pickupTime}. Total na ${money(total)} naira. Kitchen go hold am till then, plus 30 minutes grace. Talk yes or press 1 make I reserve am.`);
    return parts.join(" ");
  }
  if (parsed.bargain && parsed.bargain.offer < parsed.total) {
    parts.push("Talk yes or press 1 if that price work. Talk no or press 2 for callback.");
    return parts.join(" ");
  }
  if (parsed.modifiers?.readBack) parts.push(parsed.modifiers.readBack);
  if (parsed.split) parts.push(`Split for ${parsed.split.people} people na ${parsed.split.shares.map((share) => money(share)).join(", ")} naira. ${parsed.split.note}`);
  if (parsed.eta?.ok) parts.push(`Pickup estimate na ${parsed.eta.label.toLowerCase()}. ${parsed.eta.action}`);
  parts.push(spokenSummary(parsed));
  return parts.join(" ");
}

export function spokenSummary(order) {
  if (!order.ok) return "I no hear the order clear. Abeg talk am again, like two jollof and one cold zobo.";
  const list = spokenItems(order.items);
  if (order.pidgin) {
    return `No wahala. I don write am: ${list}. Total na ${order.total.toLocaleString("en-NG")} naira. Na correct? Talk yes, or press 1. If e no correct, talk no or press 2.`;
  }
  return `Got it: ${list}. Total is ${order.total.toLocaleString("en-NG")} naira. Is that correct? Say yes or press 1. If not, say no or press 2.`;
}

export function confirmationReply(order, confirmed) {
  if (!confirmed) {
    return order.pidgin
      ? "No wahala. I don mark am for callback so shop go call you back. Thank you."
      : "No problem. I have marked it for a callback from the shop. Thank you.";
  }
  return order.pidgin
    ? "Correct. Kitchen don see your order. Shop go confirm pickup time now. Thank you."
    : "Confirmed. The kitchen can see your order now. The shop will confirm pickup time. Thank you.";
}

export function isConfirmation(text = "", digits = "") {
  if (digits === "1") return true;
  if (digits === "2") return false;
  const cleaned = clean(text);
  // Spoken keypad words count the same as DTMF: "press one" confirms,
  // "press two" books the callback. Checked before plain yes and no so
  // "no, press one" style corrections still resolve by the keypad word
  // the caller settled on last.
  const pressMatches = [...cleaned.matchAll(/\bpress (one|wan|1|two|tu|2)\b/g)];
  if (pressMatches.length) {
    const last = pressMatches[pressMatches.length - 1][1];
    return ["one", "wan", "1"].includes(last);
  }
  if (/\b(no be correct|not correct|e no correct|no o|wrong|change am|cancel)\b/.test(cleaned)) return false;
  if (/\b(na correct|e correct|correct am|yes abeg|yes o|confirm am)\b/.test(cleaned)) return true;
  if (/\b(no|wrong|change|cancel)\b/.test(cleaned)) return false;
  if (/\b(yes|correct|confirm|okay|ok)\b/.test(cleaned)) return true;
  return null;
}

export function receiptText(order) {
  if (!order.items?.length) return "ShopVoice could not read this order. The shop will call back.";
  // Nigerian counter wording on the receipt too: swallow with efo
  // riro is never counted like a bottle, amala comes in wraps.
  const lines = order.items.map((item) => {
    if (item.id === "amala" || item.id === "egusi" || item.id === "efo") {
      const label = spokenItem(item);
      return `${label.charAt(0).toUpperCase()}${label.slice(1)}: ₦${item.total.toLocaleString("en-NG")}`;
    }
    return `${item.qty} x ${item.name}: ₦${item.total.toLocaleString("en-NG")}`;
  });
  const notes = [];
  if (order.usual) notes.push(`Usual memory: ${order.usual.label}, ${order.usual.visits} demo visits`);
  if (order.reservation) notes.push(`Keep am reservation: pickup ${order.reservation.pickupTime}`);
  if (order.bargain) notes.push(`Bargain: offer ₦${money(order.bargain.offer)}, floor ₦${money(order.bargain.floor)}, agreed ₦${money(order.total)}`);
  if (order.pivot && !order.pivotApplied) notes.push(`Out of stock pivot waiting for yes: ${order.pivot.out.name} to ${order.pivot.substitute?.name || "callback"}`);
  if (order.pivotApplied) notes.push("Pivot accepted by caller. No silent swap.");
  return [`Mama T Kitchen order ${order.id}`, ...lines, ...notes, `Total: ₦${order.total.toLocaleString("en-NG")}`].join("\n");
}

export function classifyInterruption(text = "") {
  const cleaned = clean(text);
  if (!cleaned) return { type: "silence" };
  if (/\b(cancel|forget it|no order|leave it|no wahala cancel)\b/.test(cleaned)) return { type: "cancel" };
  if (/^(wait|hold on|one minute|abeg wait|pause)\b/.test(cleaned) && !parseOrder(text).ok) return { type: "pause" };
  const parsed = parseOrder(text);
  const correctionCue = /\b(wait|actually|change|correct|add|remove|comot|instead|no be|make am|make it|plus|extra)\b/.test(cleaned);
  if (parsed.ok && (correctionCue || isConfirmation(text) === null)) {
    return { type: "revise", parsed, additive: /\b(add|plus|extra)\b/.test(cleaned) && !/\b(no be|instead|change|correct)\b/.test(cleaned) };
  }
  return { type: "none", parsed };
}

export function mergeRevision(order, interruption) {
  if (!interruption?.parsed?.ok) return order;
  const parsed = interruption.parsed;
  let items = parsed.items.map((item) => ({ ...item }));
  if (interruption.additive) {
    const byId = new Map((order.items || []).map((item) => [item.id, { ...item }]));
    for (const item of items) {
      const current = byId.get(item.id);
      if (current) { current.qty += item.qty; current.total = current.qty * current.price; }
      else byId.set(item.id, item);
    }
    items = [...byId.values()];
  }
  order.items = items;
  order.total = items.reduce((sum, item) => sum + item.total, 0);
  order.listTotal = order.total;
  order.pidgin = Boolean(order.pidgin || parsed.pidgin);
  order.usual = parsed.usual || order.usual;
  order.claims = parsed.claims;
  order.bargain = bargain(items, parsed.offer);
  if (order.bargain?.accepted) order.total = order.bargain.counter;
  order.reservation = parsed.reservation || order.reservation;
  order.pivot = pivotProposal(items);
  order.pivotApplied = false;
  order.stock = stockCheck(items);
  order.status = "Awaiting confirmation";
  order.confirmed = false;
  order.revisions = (order.revisions || 0) + 1;
  return order;
}

export function revisedReply(order) {
  const parsed = { ...order, ok: order.items.length > 0 };
  const prefix = order.pidgin ? "I don change am. " : "Changed. ";
  return prefix + buildReply(parsed);
}

export function repromptReply(attempt = 1, pidgin = true) {
  if (attempt >= 2) return pidgin
    ? "I still no hear am clear, so I go mark am for callback. Shop go call you back. Thank you."
    : "I still cannot hear that clearly, so I will mark it for a callback. The shop will call you back. Thank you.";
  return pidgin
    ? "Abeg, I no catch that one. Talk yes or press 1 to confirm. Talk no or press 2 for callback. You fit still correct the order."
    : "Sorry, I did not catch that. Say yes or press 1 to confirm. Say no or press 2 for a callback. You can also correct the order.";
}

const ALLERGENS = [
  { id: "groundnut", label: "groundnut or peanut", words: ["groundnut", "peanut", "peanuts"] },
  { id: "shellfish", label: "shellfish", words: ["shellfish", "prawn", "shrimp", "crayfish"] },
  { id: "egg", label: "egg", words: ["egg allergy", "allergic to egg", "no egg because allergy"] },
  { id: "milk", label: "milk", words: ["milk allergy", "allergic to milk", "lactose"] },
  { id: "soy", label: "soy", words: ["soy allergy", "allergic to soy"] },
];
export function allergyGuard(text = "") {
  const t = String(text || "").toLowerCase();
  const hits = ALLERGENS.filter((a) => a.words.some((w) => t.includes(w)));
  const allergyMentioned = /allerg|groundnut|peanut|shellfish|prawn|shrimp|crayfish|lactose/.test(t);
  if (!allergyMentioned) return { flagged: false, allergens: [], action: "No allergy mentioned. Normal read back applies.", kitchenFlag: null };
  const labels = hits.length ? hits.map((h) => h.label) : ["allergy mentioned, item not named"];
  return {
    flagged: true,
    allergens: labels,
    kitchenFlag: "ALLERGY: " + labels.join(", ") + ". Confirm ingredients with Mama T before cooking.",
    readBack: "I hear allergy: " + labels.join(", ") + ". I go flag am for kitchen and Mama T go confirm ingredients before cooking. I no fit promise allergen free from phone.",
    action: "Read the allergy back, flag the slip, and wait for kitchen confirmation. Never promise allergen free on a call.",
  };
}
export function groupOrderMerger(orders = []) {
  const list = Array.isArray(orders) ? orders.filter(Boolean) : [];
  const byId = new Map();
  let total = 0;
  for (const order of list) {
    for (const item of order.items || []) {
      const qty = Number(item.qty) || 0;
      if (!item.id || qty <= 0) continue;
      const price = Number(item.price ?? menuItem(item.id)?.price ?? 0);
      const prev = byId.get(item.id) || { id: item.id, name: item.name || menuItem(item.id)?.name || item.id, qty: 0, price, total: 0 };
      prev.qty += qty; prev.total += qty * price;
      byId.set(item.id, prev);
      total += qty * price;
    }
  }
  const items = [...byId.values()].sort((a, b) => b.qty - a.qty);
  const people = Math.max(1, list.length);
  return {
    ok: items.length > 0,
    people,
    items,
    total,
    shares: splitBill([{ total }], people).shares,
    kitchenTicket: items.map((i) => i.qty + " x " + i.name).join(", ") || "No items yet.",
    note: "Merged from " + people + " caller slip" + (people === 1 ? "" : "s") + ". Shares add back to the total exactly. Kitchen still waits for one yes on the merged total.",
  };
}
export function missedCallValue(calls = [], now = Date.now()) {
  const queue = callbackQueue(calls, now);
  const valueAtRisk = queue.reduce((a, c) => a + (Number(c.total) || 0), 0);
  return {
    waiting: queue.length,
    valueAtRiskNaira: valueAtRisk,
    firstCall: queue[0] ? { caller: queue[0].caller, script: queue[0].script } : null,
    note: "Seeded or counter slips only. This is order value waiting on a callback, not money earned and not a live call claim.",
  };
}

