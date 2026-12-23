import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildRelaySession } from "../src/monitor.js";
import { ASR_CONFIDENCE_POLICY, SIMULATED_CALL_SID, buildTelephonyDebug, simulatedAsrConfidence } from "../src/telephony-debug.js";
import { server } from "../src/server.js";

const root = new URL("../", import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, root), "utf8");

test("telephony debug is a labelled simulator with simulated Call SID", () => {
  const debug = buildRelaySession().telephonyDebug;
  assert.equal(debug.simulator, true);
  assert.equal(debug.liveNumber, false);
  assert.equal(debug.measured, false);
  assert.equal(debug.callSid, SIMULATED_CALL_SID);
  assert.equal(debug.callSid, "CA-simulated-shopvoice-001");
  assert.equal(debug.callSidSimulated, true);
  assert.match(debug.callSidNote, /Simulated Call SID/);
  assert.match(debug.label, /simulator only/);
  assert.match(debug.label, /not measured on a live call/);
  assert.match(debug.to, /no live number provisioned/);
  assert.match(debug.from, /simulated caller, masked/);
  assert.doesNotMatch(debug.from, /803\d|2214\d/);
  assert.match(debug.liveReplacement, /only then remove the simulator label/);
});

test("caller turns carry ASR confidence, every turn carries latency", () => {
  const debug = buildRelaySession().telephonyDebug;
  assert.equal(debug.turns.length, 10);
  const caller = debug.turns.filter((turn) => turn.asrConfidence !== null);
  assert.equal(caller.length, 2);
  assert.deepEqual(caller.map((turn) => turn.label), ["Caller order speech", "Caller barge in"]);
  for (const turn of caller) {
    assert.ok(turn.asrConfidence > ASR_CONFIDENCE_POLICY.carefulBelow, "default phrase reads clear");
    assert.equal(turn.asrConfidencePct, Math.round(turn.asrConfidence * 100));
    assert.equal(turn.asrFinal, true);
    assert.equal(turn.confidenceBand, "clear");
  }
  for (const turn of debug.turns) {
    assert.ok(Number.isFinite(turn.latencyMs) && turn.latencyMs > 0, turn.label);
    assert.ok(turn.latencyLabel.length > 0, turn.label);
    assert.match(turn.source, /simulator assumption/);
  }
  const nonSpeech = debug.turns.filter((turn) => turn.asrConfidence === null);
  assert.ok(nonSpeech.every((turn) => turn.asrConfidencePct === null && turn.confidenceBand === null));
  assert.equal(debug.summary.callerSpeechTurns, 2);
  assert.ok(debug.summary.avgAsrConfidence > 0.8 && debug.summary.avgAsrConfidence < 1);
  assert.equal(debug.summary.minAsrConfidence, Math.min(...caller.map((turn) => turn.asrConfidence)));
  assert.equal(debug.summary.slowestTurnMs, 386);
  assert.equal(debug.confidencePolicy.repromptBelow, 0.35);
  assert.match(debug.confidencePolicy.note, /reprompts once, then books a callback/);
});

test("simulated confidence is deterministic and bounded", () => {
  assert.equal(simulatedAsrConfidence("Abeg, two jollof and one cold zobo", 0), simulatedAsrConfidence("Abeg, two jollof and one cold zobo", 0));
  for (const text of ["", "yes", "two wraps of amala with ewedu plus swallow with efo riro abeg", "x".repeat(400)]) {
    const value = simulatedAsrConfidence(text, 1);
    assert.ok(value >= 0.72 && value <= 0.97, `${value} for ${text.slice(0, 20)}`);
  }
  const empty = buildTelephonyDebug({ events: [], language: "English", metrics: { durationMs: 0 } });
  assert.equal(empty.turns.length, 0);
  assert.equal(empty.summary.avgAsrConfidence, null);
  assert.equal(empty.simulator, true);
});

test("monitor page, proof, readiness and endpoint carry the debug panel", async (t) => {
  const page = read("public/monitor.html");
  assert.match(page, /Telephony debug panel/);
  assert.match(page, /Call SID simulated, ASR confidence and per turn latency are simulator assumptions/);
  assert.match(page, /id="telephony-debug-meta"/);
  assert.match(page, /id="telephony-debug-turns"/);
  assert.match(page, /below 35% ShopVoice reprompts once/);
  assert.doesNotMatch(page, /—/);
  assert.match(read("public/app.js"), /paintTelephonyDebug/);
  assert.match(read("public/app.js"), /ASR CONFIDENCE/);
  assert.match(read("public/style.css"), /\.telephonydebug\{/);
  assert.match(read("public/proof.html"), /CA-simulated-shopvoice-001/);
  assert.match(read("public/readiness.html"), /Telephony debug panel, ready before the number/);
  assert.match(read("docs/twilio-number-readiness.md"), /## 9\. Telephony debug panel/);
  assert.doesNotMatch(read("src/telephony-debug.js"), /—/);

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const unauth = await fetch(`${base}/api/monitor/telephony-debug`);
  assert.equal(unauth.status, 401);
  const demo = await (await fetch(`${base}/api/auth/demo`, {
    method: "POST", headers: { "content-type": "application/json" }, body: "{}",
  })).json();
  const debug = await (await fetch(`${base}/api/monitor/telephony-debug`, {
    headers: { authorization: `Bearer ${demo.session.token}` },
  })).json();
  assert.equal(debug.callSidSimulated, true);
  assert.equal(debug.liveNumber, false);
  assert.equal(debug.turns.length, 10);
  const proof = await (await fetch(`${base}/api/proof`)).json();
  assert.equal(proof.honesty.telephonyDebugSimulator, true);
  assert.equal(proof.telephonyDebug.callSid, "CA-simulated-shopvoice-001");
});
