#!/usr/bin/env node
// Regenerate the verified counts shown on the homepage.
//
// Why this exists: the hero counters used to start at 0 in the HTML and
// count up only if an IntersectionObserver fired after app.js ran, so a
// static host, a screenshot, blocked script, or a half visible counter
// showed a misleading 0/34 and 0 menu items. The real values are now
// baked into the HTML and mirrored in public/verified.json. This script
// runs the real test suite, reads the real menu, writes verified.json,
// and patches the baked numbers in index.html and order.html so the two
// can never drift apart.
//
// Usage: npm run verify:counts
// Refuses to write anything if the suite fails or reports zero tests.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MENU } from "../src/orders.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const run = spawnSync(process.execPath, ["--test"], {
  cwd: root,
  encoding: "utf8",
  maxBuffer: 32 * 1024 * 1024,
});
const out = `${run.stdout || ""}\n${run.stderr || ""}`;
const grab = (label) => {
  const match = out.match(new RegExp(`tests? ${label} (\\d+)`)) ||
    out.match(new RegExp(`ℹ ${label} (\\d+)`));
  return match ? Number(match[1]) : null;
};
const total = grab("tests");
const passing = grab("pass");
const failing = grab("fail");
if (run.status !== 0 || !total || passing === null || failing === null) {
  console.error("Test suite did not pass cleanly. verified.json left unchanged.");
  console.error(out.slice(-2000));
  process.exit(1);
}
if (passing <= 0 || failing !== 0 || passing !== total) {
  console.error(`Refusing to publish ${passing}/${total} with ${failing} failing.`);
  process.exit(1);
}

const now = new Date();
const verifiedOn = process.env.VERIFIED_ON ||
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(now);
const verifiedOnLabel = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric",
}).format(new Date(`${verifiedOn}T12:00:00Z`));

const verified = {
  verifiedOn,
  verifiedOnLabel,
  source: "npm test run by scripts/write-verified.js, menu read from src/orders.js",
  tests: { passing, total, failing },
  menu: {
    items: MENU.length,
    dishes: MENU.map((item) => ({
      id: item.id,
      name: item.name,
      price: item.price,
      soldOut: item.stock <= 0,
    })),
  },
};

fs.writeFileSync(
  path.join(root, "public/verified.json"),
  JSON.stringify(verified, null, 2) + "\n",
);

for (const page of ["public/index.html", "public/order.html"]) {
  const file = path.join(root, page);
  let html = fs.readFileSync(file, "utf8");
  const before = html;
  html = html.replace(
    /<span data-count="\d+" data-verified="tests">\d+<\/span>\/<span data-verified="tests-total">\d+<\/span>/,
    `<span data-count="${passing}" data-verified="tests">${passing}</span>/<span data-verified="tests-total">${total}</span>`,
  );
  html = html.replace(
    /<span data-verified="tests-label">[^<]*<\/span>/,
    `<span data-verified="tests-label">tests passing, verified ${verifiedOnLabel}</span>`,
  );
  html = html.replace(
    /<span data-count="\d+" data-verified="menu">\d+<\/span>/,
    `<span data-count="${MENU.length}" data-verified="menu">${MENU.length}</span>`,
  );
  html = html.replace(
    /<span data-verified="tests-line">[^<]*<\/span>/,
    `<span data-verified="tests-line">${passing} of ${total} tests passing, verified ${verifiedOnLabel} with npm test.</span>`,
  );
  if (html === before) {
    console.error(`No verified markers patched in ${page}. Check the markup.`);
    process.exit(1);
  }
  fs.writeFileSync(file, html);
}

console.log(
  `Verified ${passing}/${total} tests passing and ${MENU.length} menu items on ${verifiedOnLabel}. ` +
  "Wrote public/verified.json and patched index.html and order.html.",
);
