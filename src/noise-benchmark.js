import { parseOrder } from "./orders.js";
import {
  SYNTHETIC_ASR_CASES,
  canonicalizeForBenchmark,
  wordErrorRate,
} from "./asr-benchmark.js";

// Noisy shop acoustic robustness benchmark, SYNTHETIC.
//
// Mama T shop is not quiet. A generator hums, the market talks over
// the caller, traffic and horns pass the door. This benchmark models
// what those conditions do to the transcript ShopVoice receives, then
// scores the real parser and ASR normalizer on the damaged text.
//
// Honest method, stated plainly: no audio was recorded, mixed or
// played. No speech engine ran. Each SNR level is a simulation
// parameter that sets how aggressively a seeded corruption model
// damages the written order line, using the failure shapes each noise
// type causes in real ASR: steady hum masks unstressed words and
// vowels, competing chatter inserts other people words and swaps
// quantities, traffic bursts delete whole spans. The synthetic ASR
// confidence per trial is also modelled from the SNR, not measured.
//
// What it does prove: how parser exactness, clarification and the
// callback fallback degrade as transcript damage rises, profile by
// profile, with the same menu rules as the clean benchmark. Swallow
// with efo riro is never counted as one efo riro, amala is counted in
// wraps, prices always come from the menu, and nothing cooks without
// a caller yes or keypad 1. What it does not prove is listed in
// limits below and in docs/noise-benchmark.md. A real acoustic claim
// needs consented recordings from real callers in a real noisy shop,
// run through the actual Twilio speech path. That test has not
// happened, and no live Twilio number exists yet.

export const NOISE_BENCHMARK_LABEL =
  "Synthetic noisy shop benchmark. Modelled transcript damage at labelled SNR levels, not recorded audio, not live Twilio calls and not real caller recordings.";

export const SNR_LEVELS_DB = [15, 10, 5, 0, -5];

// Severity is the per opportunity corruption probability scale for a
// given SNR. Base confidence is the modelled ASR confidence centre
// before the profile penalty and per trial jitter.
const SNR_MODEL = {
  15: { severity: 0.06, baseConfidence: 0.93, note: "Speech well above the noise. Occasional masked word." },
  10: { severity: 0.13, baseConfidence: 0.86, note: "Noise clearly present. Dish names start to bend." },
  5: { severity: 0.24, baseConfidence: 0.74, note: "Busy shop level. Quantities and tails get lost." },
  0: { severity: 0.38, baseConfidence: 0.58, note: "Speech and noise level. Readback carries the order." },
  "-5": { severity: 0.52, baseConfidence: 0.42, note: "Noise above speech. Clarification and callback do the work." },
};

export const NOISE_PROFILES = [
  {
    id: "generator",
    label: "Generator hum",
    acoustic: "Steady low frequency hum from a running generator near the shop. Continuous, so it masks unstressed words and vowel detail all through the sentence.",
    transcriptEffects: [
      "Function words drop: with, and, of, cold, plus.",
      "Dish names bend phonetically: a mala with ewe do, swallow with e forero, cold zo bo. The normalizer repairs most of these.",
      "Quantity words bend or drop: tu, wan, tree, or gone, which defaults the quantity to one and must be caught at readback.",
      "At low SNR a dish word garbles past repair, for example sobo or goose, and that item is lost.",
    ],
    confidencePenalty: 0.04,
  },
  {
    id: "market",
    label: "Market chatter",
    acoustic: "Competing speech from other customers and traders. The hardest profile for a parser, because the noise is also words, sometimes food words.",
    transcriptEffects: [
      "Background fragments insert into the transcript: oya, madam, how much, come buy.",
      "A neighbour quantity can replace the caller quantity: two heard as three.",
      "The tail of the order truncates when another voice cuts across it.",
      "At low SNR a background dish mention can insert, for example one cold zobo. That prices a wrong extra item, so the readback and caller correction are the safety net, never silent cooking.",
    ],
    confidencePenalty: 0.08,
  },
  {
    id: "traffic",
    label: "Traffic and horns",
    acoustic: "Passing vehicles, horns and okada noise at the shop door. Transient bursts, quiet between them, so damage arrives in spans.",
    transcriptEffects: [
      "A burst deletes a contiguous span of one to three words, which can take a quantity, a dish, or the whole second item.",
      "A horn over a quantity or dish word garbles it past repair.",
      "Words outside the burst stay clean, so exactness holds longer than market chatter at the same SNR, then falls off a cliff when a burst lands on the dish.",
    ],
    confidencePenalty: 0.06,
  },
];

// Phonetic bends the menu aware normalizer already repairs.
const RECOVERABLE = {
  jollof: "joloff",
  amala: "a mala",
  ewedu: "ewe do",
  egusi: "e go see",
  zobo: "zo bo",
  plantain: "do do",
  wraps: "raps",
  wrap: "rap",
};
// Garbles past repair. The item is lost unless another alias survives,
// for example amala alone still prices amala with ewedu.
const UNRECOVERABLE = {
  jollof: "jollo",
  amala: "amla",
  ewedu: "ewe",
  egusi: "goose",
  zobo: "sobo",
  plantain: "plantin",
  beans: "beens",
  swallow: "swallo",
  efo: "effo",
};
const QUANTITY_BEND = { one: "wan", two: "tu", three: "tree" };
const QUANTITY_SWAP = { one: "two", two: "three", three: "two" };
const FUNCTION_WORDS = new Set(["with", "and", "of", "cold", "plus", "abeg"]);
const CHATTER_BENIGN = ["oya", "madam", "how much", "come buy", "abeg wait", "na here"];
const CHATTER_DISH = ["one cold zobo", "two jollof", "fried plantain"];

function hashSeed(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

// Deterministic PRNG so every run of the benchmark is identical and a
// regression shows up as a changed table, not as luck.
function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function corruptTranscript(reference, profileId, snrDb, seedKey = "") {
  const profile = NOISE_PROFILES.find((entry) => entry.id === profileId);
  if (!profile) throw new Error(`Unknown noise profile: ${profileId}`);
  const model = SNR_MODEL[String(snrDb)];
  if (!model) throw new Error(`Unknown SNR level: ${snrDb}`);
  const severity = model.severity;
  const random = mulberry32(hashSeed(`${profileId}|${snrDb}|${seedKey}|${reference}`));
  const words = String(reference || "").toLowerCase().split(/\s+/).filter(Boolean);
  const damage = [];

  // Traffic bursts and market tail truncation remove spans first, so
  // the per word pass below only sees what survived the burst.
  let surviving = words;
  if (profileId === "traffic" && words.length > 2 && random() < severity * 1.5) {
    const span = 1 + Math.floor(random() * (severity > 0.3 ? 3 : 2));
    const start = Math.floor(random() * Math.max(1, words.length - span));
    damage.push(`burst deleted "${words.slice(start, start + span).join(" ")}"`);
    surviving = [...words.slice(0, start), ...words.slice(start + span)];
  }
  if (profileId === "market" && words.length > 3 && random() < severity * 0.9) {
    const keep = Math.max(2, words.length - (2 + Math.floor(random() * 3)));
    damage.push(`tail truncated after "${words[keep - 1]}"`);
    surviving = words.slice(0, keep);
  }

  const out = [];
  for (let i = 0; i < surviving.length; i += 1) {
    const word = surviving[i];
    const roll = random();
    if (word === "efo" && surviving[i + 1] === "riro") {
      if (roll < severity * 1.3) { out.push("e forero"); damage.push("efo riro bent to e forero"); }
      else if (roll < severity * 1.3 + severity * 0.4) { out.push("effo"); damage.push("efo riro garbled to effo"); }
      else out.push("efo riro");
      i += 1;
      continue;
    }
    if (QUANTITY_BEND[word]) {
      if (profileId === "market" && roll < severity * 0.7) {
        out.push(QUANTITY_SWAP[word]);
        damage.push(`quantity ${word} swapped to ${QUANTITY_SWAP[word]}`);
      } else if (roll < severity * 0.55) {
        damage.push(`quantity ${word} dropped`);
      } else if (roll < severity * 0.55 + severity * 1.1) {
        out.push(QUANTITY_BEND[word]);
        damage.push(`quantity ${word} bent to ${QUANTITY_BEND[word]}`);
      } else out.push(word);
      continue;
    }
    if (FUNCTION_WORDS.has(word)) {
      const dropChance = profileId === "generator" ? severity * 1.1 : severity * 0.5;
      if (roll < dropChance) { damage.push(`function word ${word} dropped`); continue; }
      out.push(word);
      continue;
    }
    if (RECOVERABLE[word] || UNRECOVERABLE[word]) {
      const bendChance = severity * (profileId === "market" ? 0.8 : 1.35);
      const garbleChance = severity * (profileId === "traffic" ? 0.55 : 0.38);
      if (roll < bendChance && RECOVERABLE[word]) {
        out.push(RECOVERABLE[word]);
        damage.push(`${word} bent to ${RECOVERABLE[word]}`);
      } else if (roll < bendChance + garbleChance && UNRECOVERABLE[word]) {
        out.push(UNRECOVERABLE[word]);
        damage.push(`${word} garbled to ${UNRECOVERABLE[word]}`);
      } else out.push(word);
      continue;
    }
    out.push(word);
  }

  if (profileId === "market") {
    if (random() < severity * 0.85) {
      const fragment = CHATTER_BENIGN[Math.floor(random() * CHATTER_BENIGN.length)];
      const atStart = random() < 0.5;
      if (atStart) out.unshift(fragment); else out.push(fragment);
      damage.push(`chatter inserted "${fragment}"`);
    }
    if (random() < severity * 0.3) {
      const fragment = CHATTER_DISH[Math.floor(random() * CHATTER_DISH.length)];
      out.push(fragment);
      damage.push(`background dish inserted "${fragment}"`);
    }
  }

  const jitter = (random() - 0.5) * 0.1;
  const confidence = Math.min(
    0.98,
    Math.max(0.05, model.baseConfidence - profile.confidencePenalty - damage.length * 0.015 + jitter)
  );
  return {
    transcript: out.join(" ").replace(/\s+/g, " ").trim(),
    damage,
    syntheticConfidence: Math.round(confidence * 100) / 100,
  };
}

function sameItems(actual, expected) {
  const left = actual.map((item) => [item.id, item.qty]).sort();
  const right = [...expected].sort();
  return JSON.stringify(left) === JSON.stringify(right);
}

// Partial means everything priced was really ordered, just not all
// of it: a dropped quantity defaults to one, a truncated tail loses
// the second item. Wrong means something priced that was not ordered
// at that quantity: a swapped quantity, an inserted background dish.
function isSubset(actual, expected) {
  const wanted = new Map(expected.map(([id, qty]) => [id, qty]));
  return actual.every((item) => wanted.has(item.id) && item.qty <= wanted.get(item.id));
}

// Fallback behaviour, the same policy the voice webhook runs today:
// confidence below 0.35 or an unpriced order reprompts once with an
// example, a second unclear turn becomes Needs callback, and a priced
// order is only ever cooked after the readback gets a yes or keypad 1.
// A partial or wrong parse is therefore caught at the readback for
// correction or a no, it is never silently cooked. The benchmark
// counts it as not exact, because the safety net is the caller, and
// the caller can still press 1 by mistake.
export const FALLBACK_BEHAVIOUR = [
  {
    condition: "Exact parse, synthetic confidence 0.35 or above",
    action: "readback_confirm",
    spoken: "Readback with items and menu total, then talk yes or press 1. Talk no or press 2 for callback. Corrections revise the same slip and ask again.",
  },
  {
    condition: "Priced parse but synthetic confidence below 0.35",
    action: "reprompt_once_then_callback",
    spoken: "Abeg, I no hear the order clear. Talk am like this: two jollof and one cold zobo. A second unclear turn becomes Needs callback.",
  },
  {
    condition: "Unpriced parse, nothing on the menu matched",
    action: "clarification_reprompt",
    spoken: "Same clarification reprompt with an example order, once. Still unpriced after that, the slip becomes Needs callback and the kitchen does not act.",
  },
  {
    condition: "Partial or wrong parse, items or quantities differ",
    action: "readback_correction_or_callback",
    spoken: "The readback says exactly what was heard, including a background dish the chatter inserted. The caller corrects it, says no, or presses 2. No yes, no cooking. Unclear confirmation twice becomes Needs callback.",
  },
];

export function classifyNoiseOutcome(parsed, expectedItems, syntheticConfidence) {
  const exact = parsed.ok && sameItems(parsed.items, expectedItems);
  const outcome = exact
    ? "exact"
    : !parsed.ok
      ? "unpriced"
      : isSubset(parsed.items, expectedItems)
        ? "partial"
        : "wrong";
  const action = syntheticConfidence < 0.35
    ? "reprompt_once_then_callback"
    : outcome === "unpriced"
      ? "clarification_reprompt"
      : outcome === "exact"
        ? "readback_confirm"
        : "readback_correction_or_callback";
  return { outcome, action };
}

function summarize(rows) {
  const count = (key) => rows.filter((row) => row.outcome === key).length;
  const refWords = rows.reduce((sum, row) => sum + row.normalizedWer.referenceWords, 0);
  const errors = rows.reduce((sum, row) => sum + row.normalizedWer.errors, 0);
  const pct = (n) => (rows.length ? Math.round((n / rows.length) * 1000) / 10 : 0);
  return {
    trials: rows.length,
    exact: count("exact"),
    exactPct: pct(count("exact")),
    partial: count("partial"),
    partialPct: pct(count("partial")),
    wrong: count("wrong"),
    wrongPct: pct(count("wrong")),
    unpriced: count("unpriced"),
    unpricedPct: pct(count("unpriced")),
    normalizedWerPct: refWords ? Math.round((errors / refWords) * 1000) / 10 : 0,
    meanSyntheticConfidence: rows.length
      ? Math.round((rows.reduce((sum, row) => sum + row.syntheticConfidence, 0) / rows.length) * 100) / 100
      : 0,
    repromptFirst: rows.filter((row) => row.action === "reprompt_once_then_callback" || row.action === "clarification_reprompt").length,
    repromptFirstPct: pct(rows.filter((row) => row.action === "reprompt_once_then_callback" || row.action === "clarification_reprompt").length),
  };
}

// Five seeded draws per case, profile and SNR: 24 cases x 3 profiles
// x 5 SNR levels x 5 draws = 1,800 synthetic trials. One draw per cell
// was too noisy to read a trend from.
export const DRAWS_PER_CASE = 5;

export function runNoiseBenchmark(cases = SYNTHETIC_ASR_CASES) {
  const rows = [];
  for (const profile of NOISE_PROFILES) {
    for (const snrDb of SNR_LEVELS_DB) {
      cases.forEach((entry, index) => {
        for (let draw = 0; draw < DRAWS_PER_CASE; draw += 1) {
          const { transcript, damage, syntheticConfidence } = corruptTranscript(
            entry.reference, profile.id, snrDb, `case-${index}-draw-${draw}`
          );
          const parsed = parseOrder(transcript);
          const { outcome, action } = classifyNoiseOutcome(parsed, entry.items, syntheticConfidence);
          rows.push({
            profile: profile.id,
            snrDb,
            reference: entry.reference,
            transcript,
            normalizedTranscript: canonicalizeForBenchmark(transcript),
            damage,
            syntheticConfidence,
            parsedItems: parsed.items.map((item) => [item.id, item.qty]),
            parsedTotal: parsed.total,
            expectedItems: entry.items,
            expectedTotal: entry.total,
            outcome,
            action,
            normalizedWer: wordErrorRate(entry.reference, canonicalizeForBenchmark(transcript)),
          });
        }
      });
    }
  }
  const table = [];
  for (const profile of NOISE_PROFILES) {
    for (const snrDb of SNR_LEVELS_DB) {
      table.push({
        profile: profile.id,
        profileLabel: profile.label,
        snrDb,
        snrNote: SNR_MODEL[String(snrDb)].note,
        ...summarize(rows.filter((row) => row.profile === profile.id && row.snrDb === snrDb)),
      });
    }
  }
  const byProfile = NOISE_PROFILES.map((profile) => ({
    profile: profile.id,
    profileLabel: profile.label,
    ...summarize(rows.filter((row) => row.profile === profile.id)),
  }));
  const pickExample = (predicate) => rows.find(predicate) || null;
  const examples = [
    pickExample((row) => row.profile === "generator" && row.snrDb === 5 && row.outcome === "exact" && row.damage.length >= 2),
    pickExample((row) => row.profile === "market" && row.outcome === "wrong"),
    pickExample((row) => row.profile === "traffic" && row.snrDb <= 0 && (row.outcome === "partial" || row.outcome === "unpriced")),
    pickExample((row) => row.snrDb === -5 && row.action === "reprompt_once_then_callback"),
  ].filter(Boolean);
  return {
    synthetic: true,
    liveTwilioNumber: false,
    recordedAudio: false,
    speechEngineRan: false,
    label: NOISE_BENCHMARK_LABEL,
    method:
      "Each of the 24 synthetic reference order lines is damaged by a seeded corruption model per noise profile and SNR level, five draws per cell, 1,800 trials in total. SNR sets the corruption severity and the modelled ASR confidence centre. The damaged transcript runs through the real parser and menu aware normalizer. Exact means exact menu items and the menu total follows. Partial means a strict subset priced. Wrong means an extra or swapped item priced. Unpriced means nothing matched and clarification or callback takes over.",
    baseCases: cases.length,
    drawsPerCase: DRAWS_PER_CASE,
    profiles: NOISE_PROFILES,
    snrLevelsDb: SNR_LEVELS_DB,
    table,
    byProfile,
    overall: summarize(rows),
    fallbackBehaviour: FALLBACK_BEHAVIOUR,
    examples,
    limits: [
      "No audio exists behind these numbers. SNR is a simulation parameter that controls transcript damage, not a measured signal to noise ratio from a microphone in Mama T shop.",
      "The corruption shapes are modelled from how generator hum, competing chatter and traffic bursts damage ASR transcripts. Real Twilio speech recognition may fail differently, better on some lines and worse on others.",
      "Synthetic confidence is modelled from SNR, profile and damage count. It is not Twilio Confidence output and proves nothing about live confidence calibration.",
      "Five corruption draws per case, profile and SNR, seed fixed so the table is reproducible. A different seed would still move each cell by a few points. Read the trend across SNR, not the second decimal.",
      "Partial and wrong parses rely on the caller catching the readback. The benchmark counts them as not exact for that reason. A caller who presses 1 without listening can still confirm a wrong order.",
      "The honest next step is consented recordings from real Nigerian callers in a noisy shop, or the same lines played through the live Twilio speech path once a number exists, scored with this same code and reported with the sample size.",
    ],
    reproduce: "npm run benchmark:noise or GET /api/asr/noise-benchmark",
    rows,
  };
}
