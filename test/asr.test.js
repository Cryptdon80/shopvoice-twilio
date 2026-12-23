import test from "node:test";
import assert from "node:assert/strict";
import {
  buildReply,
  classifyInterruption,
  isConfirmation,
  mergeRevision,
  normalizeAsr,
  parseOrder,
} from "../src/orders.js";

// ASR phonetic variants: Nigerian and Pidgin dish names as speech
// recognition commonly mishears them. Every priced case must price from
// the menu exactly. Ambiguous or unknown speech must not price at all.

const priced = [
  // amala and ewedu mishearings, wraps quantity
  ["two raps of a mala with ewe do", [["amala", 2]], 6000],
  ["tu wraps of amallah with ewedoo", [["amala", 2]], 6000],
  ["wan wrap of a mala ewedu", [["amala", 1]], 3000],
  ["tree wraps amala", [["amala", 3]], 9000],
  ["2 wraps of amala with ewedu", [["amala", 2]], 6000],
  // egusi mishearings
  ["swallow with e go see", [["egusi", 1]], 3200],
  ["swallow and egoosee plus wan cold zobo", [["egusi", 1], ["zobo", 1]], 4000],
  ["egussi soup abeg", [["egusi", 1]], 3200],
  // efo riro mishearings, never counted as soup portions
  ["swallow with e forero", [["efo", 1]], 3200],
  ["swallow with effo reero and tu jollof", [["efo", 1], ["jollof", 2]], 10200],
  ["efo reero soup", [["efo", 1]], 3200],
  // jollof, zobo, dodo mishearings
  ["tu joloff and wan cold zo bo", [["jollof", 2], ["zobo", 1]], 7800],
  ["two jolloff and one zobbo", [["jollof", 2], ["zobo", 1]], 7800],
  ["do do and jolof", [["plantain", 1], ["jollof", 1]], 4700],
  ["tri dodo", [["plantain", 3]], 3600],
  ["dough dough abeg", [["plantain", 1]], 1200],
  // pidgin quantities and mixed order
  ["abeg wan jollof, tu cold zobo", [["jollof", 1], ["zobo", 2]], 5100],
  ["oya two wraps of a mala with ewe do plus swallow with e forero", [["amala", 2], ["efo", 1]], 9200],
];

test("ASR phonetic variants price from the menu exactly", () => {
  for (const [phrase, expectedItems, expectedTotal] of priced) {
    const parsed = parseOrder(phrase);
    assert.equal(parsed.ok, true, phrase);
    assert.deepEqual(
      parsed.items.map((item) => [item.id, item.qty]).sort(),
      [...expectedItems].sort(),
      phrase
    );
    assert.equal(parsed.total, expectedTotal, phrase);
    for (const item of parsed.items) {
      assert.equal(item.total, item.qty * item.price, phrase);
    }
  }
});

test("normalizeAsr maps only close menu mishearings", () => {
  assert.equal(normalizeAsr("A mala with ewe do"), "amala with ewedu");
  assert.equal(normalizeAsr("Swallow with e go see"), "swallow with egusi");
  assert.equal(normalizeAsr("two sushi"), "two sushi");
});

test("ambiguous or unknown speech asks clarification, never invents price", () => {
  for (const phrase of ["two rice", "swallow", "two sushi", "one soup", "abeg food", ""]) {
    const parsed = parseOrder(phrase);
    assert.equal(parsed.ok, false, phrase);
    assert.equal(parsed.total, 0, phrase);
    assert.deepEqual(parsed.items, [], phrase);
    assert.match(buildReply(parsed), /no hear|talk am again|callback/i, phrase);
  }
});

test("caller claimed price never replaces menu price, even misheard", () => {
  const parsed = parseOrder("I hear say joloff na 2000, give me tu joloff");
  assert.equal(parsed.total, 7000);
  assert.match(buildReply(parsed), /3,500/);
});

test("corrections with pidgin quantities revise the same order", () => {
  const order = { items: [{ id: "jollof", name: "Jollof rice and chicken", qty: 2, price: 3500, total: 7000 }], total: 7000, status: "Awaiting confirmation", confirmed: false };
  const interruption = classifyInterruption("No be tu, na tri joloff abeg");
  assert.equal(interruption.type, "revise");
  mergeRevision(order, interruption);
  assert.equal(order.items[0].qty, 3);
  assert.equal(order.total, 10500);
  assert.equal(order.confirmed, false);
  assert.equal(order.status, "Awaiting confirmation");
});

test("add correction with misheard dish keeps menu pricing", () => {
  const interruption = classifyInterruption("Wait, add wan cold zo bo");
  assert.equal(interruption.type, "revise");
  assert.equal(interruption.additive, true);
  assert.deepEqual(interruption.parsed.items.map((item) => [item.id, item.qty, item.total]), [["zobo", 1, 800]]);
});

test("confirm yes and no variants, spoken press one and press two", () => {
  for (const yes of ["yes", "yes abeg", "na correct", "e correct", "correct am", "confirm am", "press one", "press wan", "press 1"]) {
    assert.equal(isConfirmation(yes), true, yes);
  }
  for (const no of ["no", "no o", "no be correct", "e no correct", "not correct", "press two", "press tu", "press 2"]) {
    assert.equal(isConfirmation(no), false, no);
  }
  assert.equal(isConfirmation("", "1"), true);
  assert.equal(isConfirmation("", "2"), false);
  assert.equal(isConfirmation("wetin be that"), null);
  assert.equal(isConfirmation(""), null);
});
