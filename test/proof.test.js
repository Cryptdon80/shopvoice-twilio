import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildProofManifest, ARCHITECTURE_PROOF } from "../src/proof.js";
import { buildLatencyWaterfall } from "../src/latency-waterfall.js";
import { buildRelaySession } from "../src/monitor.js";
import { runSyntheticAsrBenchmark } from "../src/asr-benchmark.js";
import { server } from "../src/server.js";

const root = new URL("../", import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, root), "utf8");

test("proof manifest is honest on every flag", () => {
  const proof = buildProofManifest({});
  assert.deepEqual(proof.honesty, {
    liveTwilioNumber: false,
    liveConversationRelay: false,
    receiptSent: false,
    paymentLinkSent: false,
    paymentSettlementLive: false,
    sandboxPaidIsLiveMoney: false,
    telephonyDebugSimulator: true,
    latencyMeasuredLive: false,
    asrSynthetic: true,
    noiseBenchmarkSynthetic: true,
    noiseRecordedAudio: false,
    webhookSignatureEnforced: false,
    liveConfigReadyForTestCall: false,
  });
  assert.equal(proof.paymentLinkFallback.sent, false);
  assert.equal(proof.paymentLinkFallback.link, null);
  assert.equal(proof.latencyWaterfall.measured, false);
  assert.equal(proof.latencyWaterfall.simulator, true);
});

test("proof ASR numbers match the benchmark exactly", () => {
  const proof = buildProofManifest({});
  const bench = runSyntheticAsrBenchmark();
  assert.equal(proof.asr.cases, bench.cases);
  assert.deepEqual(proof.asr.raw, bench.raw);
  assert.deepEqual(proof.asr.normalized, bench.normalized);
  assert.equal(proof.asr.itemsExact, 24);
  assert.equal(proof.asr.totalsExact, 24);
  assert.equal(proof.asr.controls.correctlyUnpriced, 5);
  assert.ok(proof.asr.methodology.length >= 6);
  assert.match(proof.asr.methodology.join(" "), /swallow with efo riro is never counted as one efo riro/);
  assert.match(proof.asr.limits.join(" "), /written by hand, not produced by Twilio/);
});

test("architecture proof claims each name mechanism, evidence file and limit", () => {
  assert.ok(ARCHITECTURE_PROOF.length >= 7);
  for (const entry of ARCHITECTURE_PROOF) {
    assert.ok(entry.claim.length > 10, entry.claim);
    assert.ok(entry.mechanism.length > 40, entry.claim);
    assert.ok(entry.limit.length > 20, entry.claim);
    for (const file of entry.evidence.match(/test\/[a-z-]+\.test\.js/g) || []) {
      assert.ok(fs.existsSync(new URL(file, root)), `${entry.claim} evidence ${file} must exist`);
    }
  }
  const claims = ARCHITECTURE_PROOF.map((entry) => entry.claim).join(" | ");
  assert.match(claims, /cannot see or work another shop/);
  assert.match(claims, /retried Twilio webhook never duplicates/);
  assert.match(claims, /dropped call/);
  assert.match(claims, /at most once/);
  assert.match(claims, /payment link fallback is prepared/);
});

test("latency waterfall stages sit inside the simulated call", () => {
  const waterfall = buildLatencyWaterfall(buildRelaySession());
  assert.equal(waterfall.durationMs, 6100);
  assert.equal(waterfall.summary.stageCount, 10);
  assert.equal(waterfall.summary.toolStageCount, 4);
  assert.equal(waterfall.summary.toolTotalMs, 156);
  assert.equal(waterfall.summary.firstTokenMs, 386);
  assert.equal(waterfall.summary.bargeInCutMs, 118);
  for (const stage of waterfall.stages) {
    assert.ok(stage.startMs >= 0 && stage.endMs <= waterfall.durationMs, stage.label);
    assert.equal(stage.endMs - stage.startMs, stage.durationMs, stage.label);
    assert.ok(stage.offsetPct >= 0 && stage.offsetPct + stage.widthPct <= 100.1, stage.label);
    assert.match(stage.source, /not measured/);
  }
  const labels = waterfall.stages.map((stage) => stage.label);
  assert.ok(labels.includes("Speech to text final"));
  assert.ok(labels.includes("Tool: menu price check"));
  assert.ok(labels.includes("Barge in detected, playback cut"));
  assert.ok(labels.includes("Keypad to confirm"));
  for (const budget of waterfall.budgets) {
    assert.ok(budget.simulatorMs <= budget.budgetMs, budget.label);
    assert.match(budget.note, /budget|Simulator|simulator|local deterministic/);
  }
  // Monitor session carries the same waterfall for the page.
  assert.deepEqual(buildRelaySession().latencyWaterfall.summary, waterfall.summary);
});

test("proof page carries methodology, results, architecture, payment and waterfall", () => {
  const page = read("public/proof.html");
  for (const text of [
    "ASR METHODOLOGY AND RESULTS",
    "Synthetic benchmark. Hand written mishearings, not live Twilio calls",
    "60.8%",
    "6.3%",
    "87 errors on 143 reference words",
    "9 errors on 143 reference words",
    "24 of 24",
    "5 of 5",
    "swallow with efo riro",
    "ISOLATION AND IDEMPOTENCY ARCHITECTURE PROOF",
    "test/tenant-isolation.test.js",
    "test/call-drop.test.js",
    "test/receipt-dispatch.test.js",
    "test/payment-link.test.js",
    "PAYMENT LINK FALLBACK",
    "Payment link prepared, not sent",
    "[payment link not created yet]",
    "LATENCY WATERFALL",
    "not measured live call latency",
    "Tool stages total 156 ms",
    "GET /api/proof",
  ]) {
    assert.ok(page.includes(text), `proof page missing: ${text}`);
  }
  assert.doesNotMatch(page.replace(/never counted as one efo riro/gi, ""), /one efo riro/i);
  assert.doesNotMatch(page, /—/);
  // Monitor renders the waterfall and links the proof page.
  const monitor = read("public/monitor.html");
  assert.match(monitor, /Latency waterfall/);
  assert.match(monitor, /id="monitor-waterfall"/);
  assert.match(monitor, /href="\/proof#latency"/);
  assert.match(read("public/app.js"), /paintWaterfall/);
  assert.match(read("README.md"), /\/proof/);
  assert.match(read("public/llms.txt"), /GET \/api\/proof/);
});

test("hero and menu wording are preserved", () => {
  const home = read("public/index.html");
  assert.match(home, /Mama T is cooking\.<br>The phone keeps ringing\./);
  assert.match(home, /Every order heard\. Every total confirmed\./);
  assert.match(home, /Swallow with efo riro &#8358;3,200/);
  assert.match(home, /Amala wraps, efo riro swallow/);
  assert.doesNotMatch(home, /one efo riro/i);
  const menu = read("public/menu.html");
  assert.match(menu, /<span>Swallow with efo riro<\/span>/);
  assert.match(menu, /swallow with efo riro, say dodo/);
});

test("proof endpoint and page serve, orders carry payment fallback", async (t) => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;

  const proof = await (await fetch(`${base}/api/proof`)).json();
  assert.equal(proof.honesty.liveTwilioNumber, false);
  assert.equal(proof.honesty.paymentLinkSent, false);
  assert.equal(proof.asr.cases, 24);
  assert.equal(proof.latencyWaterfall.summary.toolTotalMs, 156);
  assert.equal(proof.paymentLinkFallback.label, "Payment link prepared, not sent");

  const page = await fetch(`${base}/proof`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Show the working/);

  const demo = await (await fetch(`${base}/api/auth/demo`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  })).json();
  const orders = await (await fetch(`${base}/api/orders`, {
    headers: { authorization: `Bearer ${demo.session.token}` },
  })).json();
  assert.ok(orders.length > 0);
  for (const order of orders) {
    assert.equal(order.paymentLinkFallback.state, "prepared_not_sent");
    assert.equal(order.paymentLinkFallback.sent, false);
    assert.equal(order.paymentLinkFallback.sendEnabled, false);
    assert.equal(order.callerPhone, undefined);
  }
  const seeded = orders.find((order) => order.id === "SV-1042");
  assert.equal(seeded.paymentLinkFallback.amountKobo, 780000);
  assert.match(seeded.paymentLinkFallback.message, /\[payment link not created yet\]/);
});
