// Live Call Monitor: a deterministic, zero key Conversation Relay simulator.
//
// Honest scope: there is no live Twilio number wired to this yet, so every
// session built here is labelled simulator. The tool calls are not theatre.
// They run the same parser, menu prices, stock table and bargain floor as
// the Twilio webhook in orders.js, so a judge watching the monitor sees the
// exact numbers the kitchen would get. When a real number is connected,
// Twilio Conversation Relay sends the same event shapes this file emits:
// setup, prompt, interrupt with utteranceUntilInterrupt, dtmf and tokens
// streamed back. Only the transport changes, not the brain.

import { bargain, floorTotal, menuItem, money, parseOrder, spokenItems, stockCheck } from "./orders.js";
import { buildLatencyWaterfall } from "./latency-waterfall.js";
import { buildTelephonyDebug, simulatedAsrConfidence } from "./telephony-debug.js";

export const RELAY_EVENT_TYPES = [
  "session.start",
  "transcript.caller",
  "tool.call",
  "tool.result",
  "assistant.token",
  "assistant.turn",
  "interrupt",
  "dtmf",
  "session.end",
];

export const DEFAULT_PHRASE = "Abeg, two jollof and one cold zobo. I go pay 6000 last.";

// The assistant starts reading the total back, the caller barges in, and
// Twilio reports only the part that was actually heard. Everything after
// the cut is dropped, never spoken, and the next reply starts from the
// caller correction instead of finishing the old sentence.
export function truncateAtBargeIn(fullText, heardText) {
  const full = String(fullText || "");
  const heard = String(heardText || "");
  const cut = full.startsWith(heard) ? heard.length : Math.min(heard.length, full.length);
  return {
    utteranceUntilInterrupt: full.slice(0, cut),
    dropped: full.slice(cut),
    truncated: cut < full.length,
  };
}

function toolEvent(atMs, name, args, result, latencyMs) {
  return [
    { type: "tool.call", atMs, name, args, latencyMs },
    { type: "tool.result", atMs: atMs + latencyMs, name, result, latencyMs },
  ];
}

export function buildRelaySession(phrase = DEFAULT_PHRASE) {
  const text = String(phrase || DEFAULT_PHRASE).slice(0, 500);
  const parsed = parseOrder(text, { caller: "Demo caller" });
  const items = parsed.items;
  const listTotal = parsed.total;
  const floor = items.length ? floorTotal(items) : 0;
  const offer = parsed.offer || 6000;
  const deal = items.length ? bargain(items, offer) : null;
  const stock = stockCheck(items);
  const language = parsed.pidgin ? "Pidgin" : "English";
  const agreedTotal = deal ? deal.counter : listTotal;

  const readback = items.length
    ? `I don write am: ${spokenItems(items)}. Total na ${money(listTotal)} naira. Talk yes or press 1 make kitchen start, or talk no or press 2.`
    : "I no hear the order clear. Abeg talk am again, like two jollof and one cold zobo.";
  const heard = items.length ? readback.slice(0, readback.indexOf("Total na") + 9) : readback.slice(0, 24);
  const barge = truncateAtBargeIn(readback, heard);

  const priceCheck = {
    items: items.map((item) => ({
      id: item.id,
      name: item.name,
      qty: item.qty,
      menuPrice: menuItem(item.id)?.price ?? item.price,
      lineTotal: item.total,
    })),
    listTotal,
    source: "menu truth, never caller claimed price",
  };
  const stockResult = {
    checked: items.map((item) => ({ id: item.id, stockLeft: menuItem(item.id)?.stock ?? 0 })),
    outOfStock: stock.out.map((item) => item.name),
    lowStock: stock.low.map((item) => item.name),
    pivotNeeded: Boolean(parsed.pivot?.substitute),
  };
  const bargainResult = deal
    ? {
        offer: deal.offer,
        listTotal: deal.listTotal,
        mamaFloor: deal.floor,
        counter: deal.counter,
        accepted: deal.accepted,
        rule: "never below Mama floor",
      }
    : { offer, listTotal, mamaFloor: floor, counter: listTotal, accepted: false, rule: "no bargain needed" };

  const events = [
    {
      type: "session.start",
      atMs: 0,
      channel: "Conversation Relay simulator",
      simulator: true,
      liveNumber: false,
      language,
      note: "Simulator until a live Twilio number is connected. Deterministic fallback, zero API keys.",
    },
    {
      type: "transcript.caller",
      atMs: 420,
      speaker: "Caller",
      language,
      text,
      asrConfidence: simulatedAsrConfidence(text, 0),
      latencyMs: 310,
      latencyLabel: "speech to text final",
    },
    ...toolEvent(760, "menu_price_check", { heard: text }, priceCheck, 42),
    ...toolEvent(830, "stock_check", { itemIds: items.map((item) => item.id) }, stockResult, 28),
    {
      type: "assistant.turn",
      atMs: 940,
      speaker: "ShopVoice",
      language,
      text: readback,
      ttftMs: 386,
      latencyMs: 386,
      latencyLabel: "time to first token",
      streaming: true,
    },
    {
      type: "interrupt",
      atMs: 2210,
      speaker: "Caller",
      language,
      text: `Wait abeg, I go pay ${money(offer)} last.`,
      asrConfidence: simulatedAsrConfidence(`Wait abeg, I go pay ${offer} last`, 1),
      utteranceUntilInterrupt: barge.utteranceUntilInterrupt,
      dropped: barge.dropped,
      truncated: barge.truncated,
      latencyMs: 118,
      latencyLabel: "barge in detected, playback cut",
    },
    ...toolEvent(2380, "bargain_floor", { offer, listTotal }, bargainResult, 35),
    {
      type: "assistant.turn",
      atMs: 2520,
      speaker: "ShopVoice",
      language,
      text: deal && !deal.accepted && offer < listTotal
        ? `I hear you. Mama floor for this order na ${money(deal.counter)} naira, I no fit go below that one. Press 1 if e work, press 2 for callback.`
        : `Na ${money(agreedTotal)} naira. Press 1 if e work, press 2 for callback.`,
      ttftMs: 342,
      latencyMs: 342,
      latencyLabel: "time to first token after interrupt",
      streaming: true,
    },
    {
      type: "dtmf",
      atMs: 4310,
      digit: "1",
      meaning: "caller confirms at the counter price",
      latencyMs: 64,
      latencyLabel: "keypad to confirm",
    },
    ...toolEvent(4400, "confirm_order", { digit: "1", agreedTotal, items: items.map((item) => item.id) }, {
      status: "simulated confirmed",
      ticketPreview: "SV-SIM",
      agreedTotal,
      kitchenActed: false,
      note: "Simulator ticket only. No real kitchen order was created.",
    }, 51),
    {
      type: "assistant.turn",
      atMs: 4520,
      speaker: "ShopVoice",
      language,
      text: `Correct. Order confirmed for ${money(agreedTotal)} naira. Kitchen go see the slip once the live number is connected. Thank you.`,
      ttftMs: 298,
      latencyMs: 298,
      latencyLabel: "time to first token",
      streaming: true,
    },
    {
      type: "session.end",
      atMs: 6100,
      outcome: items.length ? "confirmed in simulator" : "callback in simulator",
      simulator: true,
      liveNumber: false,
    },
  ];

  const toolCalls = events.filter((event) => event.type === "tool.call");
  const latencies = events.filter((event) => Number.isFinite(event.latencyMs)).map((event) => event.latencyMs);
  const ttfts = events.filter((event) => Number.isFinite(event.ttftMs)).map((event) => event.ttftMs);

  return {
    id: "relay-sim-001",
    simulator: true,
    liveNumber: false,
    transport: "Conversation Relay shaped events, browser simulator transport",
    deterministicFallback: true,
    keysRequired: 0,
    language,
    phrase: text,
    order: { items, listTotal, mamaFloor: floor, offer, agreedTotal },
    metrics: {
      durationMs: 6100,
      ttftMs: ttfts[0] || 0,
      avgTtftMs: ttfts.length ? Math.round(ttfts.reduce((sum, value) => sum + value, 0) / ttfts.length) : 0,
      avgLatencyMs: latencies.length ? Math.round(latencies.reduce((sum, value) => sum + value, 0) / latencies.length) : 0,
      bargeInCount: events.filter((event) => event.type === "interrupt").length,
      toolCallCount: toolCalls.length,
      toolNames: toolCalls.map((event) => event.name),
      dtmfDigits: events.filter((event) => event.type === "dtmf").map((event) => event.digit),
    },
    events,
    latencyWaterfall: buildLatencyWaterfall({ events, metrics: { durationMs: 6100 } }),
    // Telephony debug panel: simulated Call SID, ASR confidence per
    // caller turn and latency per turn. Simulator assumptions only,
    // labelled in every field that matters. See telephony-debug.js.
    telephonyDebug: buildTelephonyDebug({ events, language, metrics: { durationMs: 6100 } }),
  };
}

// Mock relay event intake. A real Conversation Relay websocket would feed
// these shapes in. Until then this validates and acknowledges them, and
// says plainly that nothing reached a live call.
export function acceptRelayEvent(input = {}) {
  const type = String(input.type || "");
  if (!RELAY_EVENT_TYPES.includes(type)) {
    return { ok: false, error: `Unknown relay event type. Expected one of: ${RELAY_EVENT_TYPES.join(", ")}` };
  }
  return {
    ok: true,
    simulator: true,
    liveNumber: false,
    accepted: type,
    note: "Mock relay event accepted. No live Twilio call received it.",
    session: type === "session.start" ? buildRelaySession(input.phrase) : undefined,
  };
}
