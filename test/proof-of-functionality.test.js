import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { MENU } from "../src/orders.js";

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), "utf8");
const verified = JSON.parse(read("../public/verified.json"));
const index = read("../public/index.html");
const order = read("../public/order.html");

test("hero counters bake in real values, never a misleading zero", () => {
  for (const [name, html] of [["index", index], ["order", order]]) {
    assert.doesNotMatch(html, /0\/34/, name);
    assert.doesNotMatch(html, /data-count="\d+"[^>]*>(?:&#8358;)?0<\/span>/, name);
    assert.match(html, /&#8358;7,800/, name);
    const tests = html.match(
      /<span data-count="(\d+)" data-verified="tests">(\d+)<\/span>\/<span data-verified="tests-total">(\d+)<\/span>/,
    );
    assert.ok(tests, `${name} test counter markers`);
    assert.equal(Number(tests[1]), verified.tests.passing, name);
    assert.equal(Number(tests[2]), verified.tests.passing, name);
    assert.equal(Number(tests[3]), verified.tests.total, name);
    assert.ok(verified.tests.passing > 0, name);
    const menu = html.match(/<span data-count="(\d+)" data-verified="menu">(\d+)<\/span>/);
    assert.ok(menu, `${name} menu counter markers`);
    assert.equal(Number(menu[1]), 9, name);
    assert.equal(Number(menu[2]), 9, name);
    assert.match(
      html,
      new RegExp(`tests passing, verified ${verified.verifiedOnLabel}`),
      name,
    );
  }
  assert.match(index, /Mama T is cooking\.<br>The phone keeps ringing\./);
});

test("verified.json mirrors the real menu and a dated passing suite", () => {
  assert.match(verified.verifiedOn, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(verified.verifiedOnLabel.length > 0);
  assert.equal(verified.tests.failing, 0);
  assert.equal(verified.tests.passing, verified.tests.total);
  assert.ok(verified.tests.passing > 34, "stale 34 count must not return");
  assert.equal(verified.menu.items, 9);
  assert.deepEqual(
    verified.menu.dishes,
    MENU.map((item) => ({
      id: item.id,
      name: item.name,
      price: item.price,
      soldOut: item.stock <= 0,
    })),
  );
  const prices = Object.fromEntries(
    verified.menu.dishes.map((dish) => [dish.id, dish.price]),
  );
  assert.deepEqual(prices, {
    jollof: 3500, friedrice: 3500, whiterice: 3000, amala: 3000,
    egusi: 3200, efo: 3200, beans: 2000, plantain: 1200, zobo: 800,
  });
  assert.equal(
    verified.menu.dishes.find((dish) => dish.id === "beans").soldOut,
    true,
  );
});

test("proof of functionality section states real, demo and not yet plainly", () => {
  const start = index.indexOf('id="proof-of-functionality"');
  assert.ok(start > 0);
  const section = index.slice(start, index.indexOf("</main>", start));
  for (const phrase of [
    "Proof of Functionality",
    "IMPLEMENTED AND TESTED",
    "Order flow",
    "Confirmation before cooking",
    "Menu pricing",
    "DEMO AND SIMULATOR",
    "Telephony simulator",
    "Synthetic ASR",
    "NOT YET",
    "Live Twilio number end to end",
    "Real WhatsApp code",
    "Prepared, not sent",
    "sold out",
  ]) {
    assert.ok(
      section.toLowerCase().includes(phrase.toLowerCase()),
      `missing: ${phrase}`,
    );
  }
  for (const dish of MENU) {
    assert.ok(section.includes(dish.name), `menu list missing ${dish.name}`);
    assert.ok(
      section.includes(`&#8358;${dish.price.toLocaleString("en-NG")}`),
      `menu list missing price for ${dish.name}`,
    );
  }
  assert.doesNotMatch(section, /suya|meat pie/i);
  assert.doesNotMatch(section, /\u2014/);
  assert.match(
    section,
    new RegExp(
      `${verified.tests.passing} of ${verified.tests.total} tests passing, verified ${verified.verifiedOnLabel}`,
    ),
  );
});

test("counter script paints final values and keeps baked values on failure", () => {
  const app = read("../public/app.js");
  const start = app.indexOf("function startCounters()");
  const block = app.slice(start, app.indexOf("function startParallax()", start));
  assert.doesNotMatch(block, /IntersectionObserver/);
  assert.match(block, /target > 0\) paint\(el, target\)/);
  assert.match(block, /verified\.json/);
  assert.match(block, /passing <= 0\) return/);
  assert.match(block, /\.catch\(\(\) => \{ \/\* baked values stay, never zero \*\/ \}\)/);
  const server = read("../src/server.js");
  assert.match(server, /"verified\.json"/);
  assert.match(server, /"\.json": "application\/json"/);
});

test("menu button shows X when open and hamburger lines when closed", () => {
  const pages = [
    "index", "order", "counter", "monitor", "report",
    "menu", "signin", "readiness", "proof",
  ];
  for (const page of pages) {
    const html = read(`../public/${page}.html`);
    assert.match(html, /id="burger"[^>]*aria-label="Open menu" aria-expanded="false"/, page);
    assert.match(html, /class="burger-lines" d="M4 7h16M4 12h16M4 17h10"/, page);
    assert.match(html, /class="burger-x" d="M6 6l12 12M18 6L6 18"/, page);
  }
  const css = read("../public/style.css");
  assert.match(css, /\.burger \.burger-x\{display:none\}/);
  assert.match(css, /\.burger\[aria-expanded="true"\] \.burger-lines\{display:none\}/);
  assert.match(css, /\.burger\[aria-expanded="true"\] \.burger-x\{display:block\}/);
  // setMenu is the single place that flips aria-expanded and the label,
  // and every close path goes through it, so the icon reverts with it.
  const app = read("../public/app.js");
  assert.match(app, /burger\.setAttribute\("aria-expanded", String\(open\)\)/);
  assert.match(app, /burger\.setAttribute\("aria-label", open \? "Close menu" : "Open menu"\)/);
  assert.match(app, /setMenu\(mobileMenu\.hidden\)/);
  assert.match(app, /link\.addEventListener\("click", \(\) => setMenu\(false\)\)/);
  assert.match(app, /event\.key === "Escape" && !mobileMenu\.hidden/);
});
