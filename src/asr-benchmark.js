import { normalizeAsr, parseOrder } from "./orders.js";

// Synthetic Nigerian ASR benchmark.
//
// Every reference and hypothesis below was written by hand for this
// repo. No live Twilio number, no recorded caller, no real speaker and
// no production speech engine produced these hypotheses. The point is
// narrower and still useful: measure word error rate before and after
// ShopVoice menu aware normalization, and prove the normalized line
// still parses to the exact menu items and menu total. A real WER
// claim needs consented recordings from real Nigerian callers run
// through the actual Twilio speech path. That test has not happened.

export const ASR_BENCHMARK_LABEL =
  "Synthetic benchmark. Hand written mishearings, not live Twilio calls and not real caller recordings.";

const NUMBER_CANONICAL = {
  wan: "one",
  tu: "two",
  too: "two",
  tri: "three",
  tree: "three",
};

// Menu aware canonical form used only for scoring. It applies the same
// phonetic fixes as the parser, then maps Pidgin quantity words to the
// English quantity word in the reference. It does not add dishes,
// remove dishes, or change prices.
export function canonicalizeForBenchmark(text) {
  return normalizeAsr(text)
    .split(" ")
    .filter(Boolean)
    .map((word) => NUMBER_CANONICAL[word] || word)
    .join(" ");
}

function tokens(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

// Word level Levenshtein with substitution, deletion and insertion
// counts. WER is errors divided by reference words, the standard
// definition. It can exceed 1 when insertions pile up.
export function wordErrorRate(reference, hypothesis) {
  const ref = tokens(reference);
  const hyp = tokens(hypothesis);
  const rows = ref.length + 1;
  const cols = hyp.length + 1;
  const cost = Array.from({ length: rows }, () => new Array(cols).fill(0));
  const move = Array.from({ length: rows }, () => new Array(cols).fill(""));
  for (let i = 1; i < rows; i += 1) {
    cost[i][0] = i;
    move[i][0] = "deletion";
  }
  for (let j = 1; j < cols; j += 1) {
    cost[0][j] = j;
    move[0][j] = "insertion";
  }
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      if (ref[i - 1] === hyp[j - 1]) {
        cost[i][j] = cost[i - 1][j - 1];
        move[i][j] = "match";
      } else {
        const options = [
          [cost[i - 1][j - 1] + 1, "substitution"],
          [cost[i - 1][j] + 1, "deletion"],
          [cost[i][j - 1] + 1, "insertion"],
        ].sort((a, b) => a[0] - b[0]);
        cost[i][j] = options[0][0];
        move[i][j] = options[0][1];
      }
    }
  }
  const counts = { substitutions: 0, deletions: 0, insertions: 0 };
  let i = ref.length;
  let j = hyp.length;
  while (i > 0 || j > 0) {
    const step = move[i][j];
    if (step === "match") {
      i -= 1;
      j -= 1;
    } else if (step === "substitution") {
      counts.substitutions += 1;
      i -= 1;
      j -= 1;
    } else if (step === "deletion") {
      counts.deletions += 1;
      i -= 1;
    } else {
      counts.insertions += 1;
      j -= 1;
    }
  }
  const errors = counts.substitutions + counts.deletions + counts.insertions;
  return {
    referenceWords: ref.length,
    hypothesisWords: hyp.length,
    errors,
    ...counts,
    wer: ref.length ? errors / ref.length : 0,
  };
}

// Reference is what the caller meant, in menu words. Hypothesis is a
// synthetic ASR mishearing. Expected items and total are menu truth.
export const SYNTHETIC_ASR_CASES = [
  { reference: "abeg two jollof and one cold zobo", hypothesis: "abeg tu joloff and wan cold zo bo", items: [["jollof", 2], ["zobo", 1]], total: 7800 },
  { reference: "two wraps of amala with ewedu", hypothesis: "tu raps of a mala with ewe do", items: [["amala", 2]], total: 6000 },
  { reference: "one wrap of amala with ewedu", hypothesis: "wan wrap of a mala ewedu", items: [["amala", 1]], total: 3000 },
  { reference: "three wraps of amala with ewedu", hypothesis: "tree wraps amallah with ewedoo", items: [["amala", 3]], total: 9000 },
  { reference: "swallow with egusi", hypothesis: "swallow with e go see", items: [["egusi", 1]], total: 3200 },
  { reference: "swallow with egusi and one cold zobo", hypothesis: "swallow and egoosee plus wan cold zobo", items: [["egusi", 1], ["zobo", 1]], total: 4000 },
  { reference: "swallow with efo riro", hypothesis: "swallow with e forero", items: [["efo", 1]], total: 3200 },
  { reference: "swallow with efo riro and two jollof", hypothesis: "swallow with effo reero and tu jollof", items: [["efo", 1], ["jollof", 2]], total: 10200 },
  { reference: "two wraps of amala with ewedu plus swallow with efo riro", hypothesis: "tu wraps of a mala with ewe do plus swallow with e forero", items: [["amala", 2], ["efo", 1]], total: 9200 },
  { reference: "three fried plantain", hypothesis: "tri dodo", items: [["plantain", 3]], total: 3600 },
  { reference: "one fried plantain and one jollof", hypothesis: "wan do do and wan jolof", items: [["plantain", 1], ["jollof", 1]], total: 4700 },
  { reference: "two jollof rice and chicken", hypothesis: "two jolloff rice and chicken", items: [["jollof", 2]], total: 7000 },
  { reference: "one cold zobo", hypothesis: "wan cold zobbo", items: [["zobo", 1]], total: 800 },
  { reference: "two cold zobo and one jollof", hypothesis: "tu cold zo bo and wan joloff", items: [["zobo", 2], ["jollof", 1]], total: 5100 },
  { reference: "abeg one swallow with egusi", hypothesis: "abeg wan swallow with egussi", items: [["egusi", 1]], total: 3200 },
  { reference: "two swallow with efo riro", hypothesis: "tu swallow with efo reero", items: [["efo", 2]], total: 6400 },
  { reference: "one beans porridge", hypothesis: "wan beans porridge", items: [["beans", 1]], total: 2000 },
  { reference: "two fried rice and chicken", hypothesis: "tu fried rice and chicken", items: [["friedrice", 2]], total: 7000 },
  { reference: "one white rice and stew", hypothesis: "wan white rice and stew", items: [["whiterice", 1]], total: 3000 },
  { reference: "abeg two wraps of amala with ewedu and one cold zobo", hypothesis: "abeg tu raps of a mala with ewe do and wan cold zo bo", items: [["amala", 2], ["zobo", 1]], total: 6800 },
  { reference: "swallow with efo riro and one fried plantain", hypothesis: "swallow with efo hero and wan do do", items: [["efo", 1], ["plantain", 1]], total: 4400 },
  { reference: "three jollof and two cold zobo", hypothesis: "tri joloff and tu cold zoboo", items: [["jollof", 3], ["zobo", 2]], total: 12100 },
  { reference: "one wrap of amala with ewedu and swallow with egusi", hypothesis: "wan wrap of a mala with ewe do and swallow with e go see", items: [["amala", 1], ["egusi", 1]], total: 6200 },
  { reference: "abeg swallow with efo riro", hypothesis: "abeg swallow with effo reero", items: [["efo", 1]], total: 3200 },
];

// Negative controls sit outside WER scoring. Unknown or ambiguous
// speech must price nothing and go to clarification or callback.
export const SYNTHETIC_ASR_CONTROLS = [
  "two rice",
  "swallow",
  "one soup",
  "two sushi",
  "abeg food",
];

function sameItems(actual, expected) {
  const left = actual.map((item) => [item.id, item.qty]).sort();
  const right = [...expected].sort();
  return JSON.stringify(left) === JSON.stringify(right);
}

function aggregate(rows, key) {
  const totals = rows.reduce(
    (sum, row) => ({
      referenceWords: sum.referenceWords + row[key].referenceWords,
      errors: sum.errors + row[key].errors,
      substitutions: sum.substitutions + row[key].substitutions,
      deletions: sum.deletions + row[key].deletions,
      insertions: sum.insertions + row[key].insertions,
    }),
    { referenceWords: 0, errors: 0, substitutions: 0, deletions: 0, insertions: 0 }
  );
  return { ...totals, wer: totals.referenceWords ? totals.errors / totals.referenceWords : 0 };
}

export function runSyntheticAsrBenchmark(cases = SYNTHETIC_ASR_CASES) {
  const rows = cases.map((entry) => {
    const normalizedHypothesis = canonicalizeForBenchmark(entry.hypothesis);
    const parsed = parseOrder(entry.hypothesis);
    return {
      reference: entry.reference,
      hypothesis: entry.hypothesis,
      normalizedHypothesis,
      raw: wordErrorRate(entry.reference, entry.hypothesis),
      normalized: wordErrorRate(entry.reference, normalizedHypothesis),
      parsedItems: parsed.items.map((item) => [item.id, item.qty]),
      parsedTotal: parsed.total,
      expectedItems: entry.items,
      expectedTotal: entry.total,
      itemsExact: parsed.ok && sameItems(parsed.items, entry.items),
      totalExact: parsed.ok && parsed.total === entry.total,
    };
  });
  const controls = SYNTHETIC_ASR_CONTROLS.map((phrase) => {
    const parsed = parseOrder(phrase);
    return { phrase, priced: parsed.ok, total: parsed.total, items: parsed.items.length };
  });
  return {
    synthetic: true,
    liveTwilioNumber: false,
    label: ASR_BENCHMARK_LABEL,
    method:
      "Word error rate is substitutions plus deletions plus insertions, divided by reference words. Raw scores the synthetic hypothesis as written. Normalized scores it after the parser phonetic fixes and Pidgin quantity mapping.",
    cases: rows.length,
    raw: aggregate(rows, "raw"),
    normalized: aggregate(rows, "normalized"),
    itemsExact: rows.filter((row) => row.itemsExact).length,
    totalsExact: rows.filter((row) => row.totalExact).length,
    controls: {
      cases: controls.length,
      correctlyUnpriced: controls.filter((row) => !row.priced && row.total === 0 && row.items === 0).length,
      rows: controls,
    },
    rows,
  };
}
