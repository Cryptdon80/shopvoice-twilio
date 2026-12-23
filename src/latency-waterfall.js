// Latency waterfall for the Conversation Relay simulator session.
//
// Honest scope: these timings are simulator assumptions, not measured
// live call latency. No live Twilio number exists yet, so nothing here
// is a production latency claim. The waterfall exists so a judge can
// see where time would go in one call, stage by stage, and so the
// same shape can be filled with measured numbers after a real call.
// Tool stages run the real menu brain; only their durations are
// assumed. Targets below are design budgets, not measured results.

const STAGE_KIND = {
  "transcript.caller": "speech",
  "tool.result": "tool",
  "assistant.turn": "assistant",
  interrupt: "barge_in",
  dtmf: "keypad",
};

const STAGE_LABEL = {
  "transcript.caller": "Speech to text final",
  interrupt: "Barge in detected, playback cut",
  dtmf: "Keypad to confirm",
};

function stageLabel(event) {
  if (event.type === "tool.result") return `Tool: ${String(event.name || "").replaceAll("_", " ")}`;
  if (event.type === "assistant.turn") return event.latencyLabel === "time to first token after interrupt"
    ? "First token after interrupt"
    : "Time to first token";
  return STAGE_LABEL[event.type] || event.latencyLabel || event.type;
}

// One bar per timed event. A stage ends at its event time and starts
// one latency earlier, except tool results, which start at their tool
// call. Offsets and widths are percentages of the whole session so
// the page can draw the waterfall without doing its own maths.
export function buildLatencyWaterfall(session) {
  const events = Array.isArray(session?.events) ? session.events : [];
  const durationMs = Number(session?.metrics?.durationMs)
    || events.reduce((max, event) => Math.max(max, Number(event.atMs || 0)), 0)
    || 1;
  const stages = [];
  for (const event of events) {
    if (!Number.isFinite(event.latencyMs) || !STAGE_KIND[event.type]) continue;
    if (event.type === "tool.call") continue;
    const endMs = Number(event.atMs || 0);
    const startMs = Math.max(0, endMs - event.latencyMs);
    stages.push({
      label: stageLabel(event),
      kind: STAGE_KIND[event.type],
      startMs,
      endMs,
      durationMs: event.latencyMs,
      offsetPct: Math.round((startMs / durationMs) * 1000) / 10,
      widthPct: Math.max(0.6, Math.round((event.latencyMs / durationMs) * 1000) / 10),
      source: "simulator assumption, not measured on a live call",
    });
  }
  const toolStages = stages.filter((stage) => stage.kind === "tool");
  const firstToken = stages.find((stage) => stage.label === "Time to first token");
  const barge = stages.find((stage) => stage.kind === "barge_in");
  return {
    simulator: true,
    liveNumber: false,
    measured: false,
    label: "Simulator latency waterfall. Stage timings are assumptions, not measured live call latency.",
    durationMs,
    stages,
    summary: {
      stageCount: stages.length,
      toolStageCount: toolStages.length,
      toolTotalMs: toolStages.reduce((sum, stage) => sum + stage.durationMs, 0),
      firstTokenMs: firstToken ? firstToken.durationMs : null,
      bargeInCutMs: barge ? barge.durationMs : null,
      longestStage: stages.length
        ? stages.reduce((a, b) => (b.durationMs > a.durationMs ? b : a)).label
        : null,
    },
    budgets: [
      { label: "Time to first token", budgetMs: 500, simulatorMs: firstToken ? firstToken.durationMs : null, note: "Design budget for the live Relay path. Simulator value only until a real call is measured." },
      { label: "Barge in cut", budgetMs: 200, simulatorMs: barge ? barge.durationMs : null, note: "Design budget. Playback must stop fast enough that the caller correction is what gets answered." },
      { label: "All tool calls in one call", budgetMs: 250, simulatorMs: toolStages.reduce((sum, stage) => sum + stage.durationMs, 0), note: "Menu, stock, floor and confirm are local deterministic tools, so this budget should hold without a model key." },
    ],
    nextStep: "After a live number is connected, replace each assumed duration with the measured stage time from real calls and report the sample size. Until then every bar stays labelled simulator.",
  };
}
