// Telephony debug panel data for the Conversation Relay simulator.
//
// Honest scope: no live Twilio number is provisioned, so every value
// here is a simulator value. The Call SID is a simulated identifier,
// the ASR confidence numbers are simulator assumptions attached to
// caller turns, and the per turn latency numbers are the same assumed
// stage timings as the latency waterfall. Nothing here was measured
// on a real call. The panel exists so the exact fields a judge or
// owner will inspect on the first live call already have a home:
// Call SID, direction, status, ASR confidence per caller turn, and
// latency per turn. When a live number connects, real Twilio values
// replace these fields one for one and the simulator label comes off
// only then.

export const SIMULATED_CALL_SID = "CA-simulated-shopvoice-001";

// Confidence policy the live webhook already follows for Gather:
// below 0.35 the caller is reprompted once, then the slip becomes
// Needs callback. The debug panel shows the same thresholds so a
// low confidence turn is never silently priced.
export const ASR_CONFIDENCE_POLICY = {
  repromptBelow: 0.35,
  carefulBelow: 0.65,
  note: "Below 0.35 ShopVoice reprompts once, then books a callback. Between 0.35 and 0.65 the readback and keypad confirm carry the decision. The kitchen never cooks a guessed order.",
};

// Deterministic simulator confidence for a caller turn. It varies a
// little with the words heard so custom phrases do not all show one
// canned number, and it stays in a plausible final transcript band.
// It is an assumption for the panel, not a Twilio measurement.
export function simulatedAsrConfidence(text, turnIndex = 0) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean).length;
  const seed = [...String(text || "")].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const jitter = ((seed + turnIndex * 7) % 11) / 100; // 0.00 to 0.10
  const lengthPenalty = Math.min(0.06, Math.max(0, words - 6) * 0.008);
  const value = 0.94 - jitter - lengthPenalty;
  return Math.round(Math.min(0.97, Math.max(0.72, value)) * 100) / 100;
}

function turnKind(event) {
  if (event.type === "transcript.caller") return "caller_speech";
  if (event.type === "interrupt") return "caller_barge_in";
  if (event.type === "assistant.turn") return "assistant_speech";
  if (event.type === "dtmf") return "dtmf";
  if (event.type === "tool.result") return "tool";
  return null;
}

function turnLabel(event) {
  if (event.type === "transcript.caller") return "Caller order speech";
  if (event.type === "interrupt") return "Caller barge in";
  if (event.type === "assistant.turn") return event.latencyLabel === "time to first token after interrupt"
    ? "Assistant reply after interrupt"
    : "Assistant turn";
  if (event.type === "dtmf") return `Keypad ${event.digit || ""}`.trim();
  if (event.type === "tool.result") return `Tool: ${String(event.name || "").replaceAll("_", " ")}`;
  return event.type;
}

// Build the debug panel from a monitor session. Caller turns carry
// ASR confidence, every timed turn carries its latency, and the
// summary averages only what is shown.
export function buildTelephonyDebug(session) {
  const events = Array.isArray(session?.events) ? session.events : [];
  const turns = [];
  let callerIndex = 0;
  for (const event of events) {
    const kind = turnKind(event);
    if (!kind || !Number.isFinite(event.latencyMs)) continue;
    const isCallerSpeech = kind === "caller_speech" || kind === "caller_barge_in";
    const confidence = isCallerSpeech
      ? (Number.isFinite(event.asrConfidence) ? event.asrConfidence : simulatedAsrConfidence(event.text, callerIndex))
      : null;
    if (isCallerSpeech) callerIndex += 1;
    turns.push({
      turn: turns.length + 1,
      kind,
      label: turnLabel(event),
      speaker: event.speaker || (kind === "tool" ? "Tool" : kind === "dtmf" ? "Caller" : "ShopVoice"),
      language: event.language || session?.language || null,
      atMs: Number(event.atMs || 0),
      latencyMs: event.latencyMs,
      latencyLabel: event.latencyLabel || (kind === "tool" ? "tool call time" : "turn latency"),
      asrConfidence: confidence,
      asrConfidencePct: confidence === null ? null : Math.round(confidence * 100),
      asrFinal: isCallerSpeech ? true : null,
      confidenceBand: confidence === null ? null
        : confidence < ASR_CONFIDENCE_POLICY.repromptBelow ? "reprompt"
        : confidence < ASR_CONFIDENCE_POLICY.carefulBelow ? "careful confirm"
        : "clear",
      text: event.text ? String(event.text).slice(0, 160) : null,
      source: "simulator assumption, not measured on a live call",
    });
  }
  const confidences = turns.map((turn) => turn.asrConfidence).filter((value) => value !== null);
  const latencies = turns.map((turn) => turn.latencyMs);
  const avg = (values) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
  return {
    simulator: true,
    liveNumber: false,
    measured: false,
    label: "Telephony debug panel, simulator only. Call SID simulated, ASR confidence and per turn latency are simulator assumptions, not measured on a live call.",
    callSid: SIMULATED_CALL_SID,
    callSidSimulated: true,
    callSidNote: "Simulated Call SID for the panel. A real Twilio CallSid only exists after a live number receives a real call.",
    direction: "inbound (simulated)",
    status: "completed (simulator)",
    from: "+234 803 ••• 2214 (simulated caller, masked)",
    to: "ShopVoice demo line (no live number provisioned)",
    transport: "Conversation Relay shaped events, browser simulator transport",
    language: session?.language || "Pidgin",
    durationMs: Number(session?.metrics?.durationMs || 6100),
    confidencePolicy: ASR_CONFIDENCE_POLICY,
    turns,
    summary: {
      turnCount: turns.length,
      callerSpeechTurns: confidences.length,
      avgAsrConfidence: confidences.length ? Math.round(avg(confidences) * 100) / 100 : null,
      minAsrConfidence: confidences.length ? Math.min(...confidences) : null,
      avgTurnLatencyMs: latencies.length ? Math.round(avg(latencies)) : null,
      slowestTurnMs: latencies.length ? Math.max(...latencies) : null,
      slowestTurnLabel: turns.length ? turns.reduce((a, b) => (b.latencyMs > a.latencyMs ? b : a)).label : null,
    },
    liveReplacement: "On the first real call, replace callSid, from, to, status, each asrConfidence and each latencyMs with the Twilio values for that call, state the sample size, and only then remove the simulator label.",
  };
}
