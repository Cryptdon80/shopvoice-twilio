import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  ASR_BENCHMARK_LABEL,
  canonicalizeForBenchmark,
  runSyntheticAsrBenchmark,
  wordErrorRate,
} from "../src/asr-benchmark.js";
import { server } from "../src/server.js";

const root = new URL("../", import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, root), "utf8");

test("WER counts substitutions, deletions and insertions over reference words", () => {
  assert.deepEqual(wordErrorRate("two jollof and zobo", "two jollof and zobo"), {
    referenceWords: 4,
    hypothesisWords: 4,
    errors: 0,
    substitutions: 0,
    deletions: 0,
    insertions: 0,
    wer: 0,
  });
  const sub = wordErrorRate("two jollof", "tu joloff");
  assert.equal(sub.substitutions, 2);
  assert.equal(sub.wer, 1);
  const mixed = wordErrorRate("swallow with efo riro", "swallow efo hero extra");
  assert.equal(mixed.errors, mixed.substitutions + mixed.deletions + mixed.insertions);
  assert.equal(mixed.wer, mixed.errors / 4);
});

test("synthetic Nigerian benchmark is labelled synthetic and parses exactly", () => {
  const result = runSyntheticAsrBenchmark();
  assert.equal(result.synthetic, true);
  assert.equal(result.liveTwilioNumber, false);
  assert.match(result.label, /Synthetic benchmark/);
  assert.match(result.label, /not live Twilio/);
  assert.match(result.label, /not real caller/);
  assert.equal(result.cases, 24);
  assert.equal(result.raw.referenceWords, 143);
  assert.equal(result.raw.errors, 87);
  assert.ok(Math.abs(result.raw.wer - 87 / 143) < 1e-12);
  assert.equal(result.normalized.errors, 9);
  assert.ok(Math.abs(result.normalized.wer - 9 / 143) < 1e-12);
  assert.ok(result.normalized.wer < result.raw.wer);
  assert.equal(result.itemsExact, 24);
  assert.equal(result.totalsExact, 24);
  assert.equal(result.controls.cases, 5);
  assert.equal(result.controls.correctlyUnpriced, 5);
  for (const row of result.rows) {
    assert.equal(row.itemsExact, true, row.hypothesis);
    assert.equal(row.totalExact, true, row.hypothesis);
    assert.doesNotMatch(row.reference, /one efo riro/i);
  }
  assert.equal(canonicalizeForBenchmark("tu raps of a mala with ewe do"), "two wraps of amala with ewedu");
  assert.equal(canonicalizeForBenchmark("swallow with e forero"), "swallow with efo riro");
});

test("benchmark endpoint and docs carry the synthetic label and numbers", async (t) => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const body = await (await fetch(`${base}/api/asr/benchmark`)).json();
  assert.equal(body.synthetic, true);
  assert.equal(body.liveTwilioNumber, false);
  assert.equal(body.label, ASR_BENCHMARK_LABEL);
  assert.equal(body.itemsExact, body.cases);

  const doc = read("docs/asr-benchmark.md");
  assert.match(doc, /Synthetic benchmark/);
  assert.match(doc, /not live Twilio/);
  assert.match(doc, /60\.8%/);
  assert.match(doc, /6\.3%/);
  assert.match(doc, /24 of 24/);
  assert.doesNotMatch(doc, /\u2014/);
  assert.match(read("README.md"), /docs\/asr-benchmark\.md/);
  assert.match(read("public/readiness.html"), /Synthetic ASR benchmark/);
  assert.match(read("public/readiness.html"), /60\.8%/);
});
