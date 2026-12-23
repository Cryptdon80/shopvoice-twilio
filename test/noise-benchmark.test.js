import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  DRAWS_PER_CASE,
  FALLBACK_BEHAVIOUR,
  NOISE_BENCHMARK_LABEL,
  NOISE_PROFILES,
  SNR_LEVELS_DB,
  classifyNoiseOutcome,
  corruptTranscript,
  runNoiseBenchmark,
} from "../src/noise-benchmark.js";
import { parseOrder } from "../src/orders.js";
import { server } from "../src/server.js";

const root = new URL("../", import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, root), "utf8");

test("noise benchmark is synthetic, labelled and deterministic", () => {
  const first = runNoiseBenchmark();
  const second = runNoiseBenchmark();
  assert.equal(first.synthetic, true);
  assert.equal(first.liveTwilioNumber, false);
  assert.equal(first.recordedAudio, false);
  assert.equal(first.speechEngineRan, false);
  assert.match(first.label, /Synthetic noisy shop benchmark/);
  assert.match(first.label, /not recorded audio/);
  assert.equal(NOISE_BENCHMARK_LABEL, first.label);
  assert.deepEqual(first.table, second.table);
  assert.deepEqual(first.overall, second.overall);
  assert.equal(first.baseCases, 24);
  assert.equal(first.drawsPerCase, DRAWS_PER_CASE);
  assert.equal(first.overall.trials, 24 * 3 * 5 * DRAWS_PER_CASE);
  assert.deepEqual(first.snrLevelsDb, [15, 10, 5, 0, -5]);
  assert.deepEqual(NOISE_PROFILES.map((profile) => profile.id), ["generator", "market", "traffic"]);
  assert.deepEqual(SNR_LEVELS_DB, [15, 10, 5, 0, -5]);
  for (const profile of NOISE_PROFILES) {
    assert.ok(profile.acoustic.length > 40, profile.id);
    assert.ok(profile.transcriptEffects.length >= 3, profile.id);
  }
  assert.match(first.limits.join(" "), /No audio exists behind these numbers/);
  assert.match(first.limits.join(" "), /consented recordings/);
});

test("accuracy table covers every profile and SNR, exactness falls as SNR drops", () => {
  const { table, byProfile, overall } = runNoiseBenchmark();
  assert.equal(table.length, 15);
  for (const cell of table) {
    assert.equal(cell.trials, 120, `${cell.profile} ${cell.snrDb}`);
    assert.equal(cell.exact + cell.partial + cell.wrong + cell.unpriced, cell.trials);
    assert.ok(cell.meanSyntheticConfidence > 0 && cell.meanSyntheticConfidence < 1);
    assert.ok(cell.normalizedWerPct >= 0);
  }
  for (const profile of NOISE_PROFILES) {
    const cells = table.filter((cell) => cell.profile === profile.id);
    assert.deepEqual(cells.map((cell) => cell.snrDb), [15, 10, 5, 0, -5]);
    for (let i = 1; i < cells.length; i += 1) {
      assert.ok(
        cells[i].exactPct <= cells[i - 1].exactPct,
        `${profile.id} exactness must not rise as SNR drops: ${cells[i - 1].snrDb}dB ${cells[i - 1].exactPct}% then ${cells[i].snrDb}dB ${cells[i].exactPct}%`
      );
      assert.ok(cells[i].meanSyntheticConfidence < cells[i - 1].meanSyntheticConfidence);
    }
    assert.ok(cells[0].exactPct >= 85, `${profile.id} at 15dB`);
    assert.ok(cells[4].repromptFirstPct >= 80, `${profile.id} at -5dB mostly reprompts first`);
  }
  // Market chatter is the only profile that prices wrong extras,
  // because the noise is also words. Hum and traffic lose items
  // instead, landing in partial or unpriced.
  const market = byProfile.find((entry) => entry.profile === "market");
  const generator = byProfile.find((entry) => entry.profile === "generator");
  const traffic = byProfile.find((entry) => entry.profile === "traffic");
  assert.ok(market.wrong > 0);
  assert.equal(generator.wrong, 0);
  assert.equal(traffic.wrong, 0);
  assert.ok(market.exactPct < generator.exactPct);
  assert.ok(market.exactPct < traffic.exactPct);
  assert.equal(overall.exact + overall.partial + overall.wrong + overall.unpriced, overall.trials);
});

test("menu rules hold inside the noise: amala wraps, swallow with efo riro, no invented dishes", () => {
  const { rows, examples } = runNoiseBenchmark();
  const allText = rows.map((row) => `${row.reference} ${row.transcript}`).join(" ");
  assert.doesNotMatch(allText, /suya|meat pie/i);
  for (const row of rows) {
    if (row.outcome === "exact") assert.equal(row.parsedTotal, row.expectedTotal);
    for (const [id] of row.parsedItems) {
      assert.ok(["jollof", "friedrice", "whiterice", "amala", "egusi", "efo", "beans", "plantain", "zobo"].includes(id), id);
    }
  }
  assert.ok(examples.length >= 3);
  assert.ok(examples.some((row) => row.outcome === "exact"));
  assert.ok(examples.some((row) => row.outcome === "wrong"));
  assert.ok(examples.some((row) => row.action === "reprompt_once_then_callback"));
});

test("fallback clarification behaviour matches the webhook policy", () => {
  const exact = parseOrder("two wraps of amala with ewedu plus swallow with efo riro");
  assert.deepEqual(
    classifyNoiseOutcome(exact, [["amala", 2], ["efo", 1]], 0.8),
    { outcome: "exact", action: "readback_confirm" }
  );
  assert.deepEqual(
    classifyNoiseOutcome(exact, [["amala", 2], ["efo", 1]], 0.2),
    { outcome: "exact", action: "reprompt_once_then_callback" }
  );
  const partial = parseOrder("one cold zobo");
  assert.deepEqual(
    classifyNoiseOutcome(partial, [["jollof", 2], ["zobo", 1]], 0.8),
    { outcome: "partial", action: "readback_correction_or_callback" }
  );
  const wrong = parseOrder("three jollof and one cold zobo");
  assert.deepEqual(
    classifyNoiseOutcome(wrong, [["jollof", 2], ["zobo", 1]], 0.8),
    { outcome: "wrong", action: "readback_correction_or_callback" }
  );
  const unpriced = parseOrder("abeg food");
  assert.deepEqual(
    classifyNoiseOutcome(unpriced, [["jollof", 2]], 0.8),
    { outcome: "unpriced", action: "clarification_reprompt" }
  );
  const actions = FALLBACK_BEHAVIOUR.map((entry) => entry.action);
  assert.deepEqual(actions, [
    "readback_confirm",
    "reprompt_once_then_callback",
    "clarification_reprompt",
    "readback_correction_or_callback",
  ]);
  assert.match(FALLBACK_BEHAVIOUR.map((entry) => entry.spoken).join(" "), /Needs callback/);
  assert.match(FALLBACK_BEHAVIOUR.map((entry) => entry.spoken).join(" "), /press 1/);
});

test("corruption is seeded per profile and SNR and rejects unknown inputs", () => {
  const a = corruptTranscript("abeg two jollof and one cold zobo", "market", 0, "case-0-draw-0");
  const b = corruptTranscript("abeg two jollof and one cold zobo", "market", 0, "case-0-draw-0");
  assert.deepEqual(a, b);
  assert.ok(a.syntheticConfidence >= 0.05 && a.syntheticConfidence <= 0.98);
  assert.throws(() => corruptTranscript("two jollof", "rain", 0), /Unknown noise profile/);
  assert.throws(() => corruptTranscript("two jollof", "market", 3), /Unknown SNR level/);
});

test("noise endpoint, proof page, docs and README carry the synthetic table", async (t) => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const body = await (await fetch(`${base}/api/asr/noise-benchmark`)).json();
  assert.equal(body.synthetic, true);
  assert.equal(body.recordedAudio, false);
  assert.equal(body.table.length, 15);
  assert.equal(body.rows, undefined);
  const proof = await (await fetch(`${base}/api/proof`)).json();
  assert.equal(proof.honesty.noiseBenchmarkSynthetic, true);
  assert.equal(proof.honesty.noiseRecordedAudio, false);
  assert.deepEqual(proof.noiseBenchmark.table, body.table);

  const page = read("public/proof.html");
  for (const text of [
    "NOISY SHOP ACOUSTIC ROBUSTNESS",
    "Synthetic noisy shop benchmark",
    "Generator hum",
    "Market chatter",
    "Traffic and horns",
    "GET /api/asr/noise-benchmark",
    "npm run benchmark:noise",
    "docs/noise-benchmark.md",
  ]) {
    assert.ok(page.includes(text), `proof page missing: ${text}`);
  }
  assert.doesNotMatch(page, /—/);
  assert.doesNotMatch(page, /suya|meat pie/i);
  const doc = read("docs/noise-benchmark.md");
  assert.match(doc, /SYNTHETIC/);
  assert.match(doc, /No audio was recorded/);
  assert.match(doc, /Market chatter/);
  assert.doesNotMatch(doc, /—/);
  assert.match(read("README.md"), /benchmark:noise/);
  assert.match(read("public/llms.txt"), /noise-benchmark/);
});
