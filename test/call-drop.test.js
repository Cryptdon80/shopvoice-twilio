import test from "node:test";
import assert from "node:assert/strict";
import { applyCallDrop, isTerminalCallStatus } from "../src/call-session.js";
import { server } from "../src/server.js";

// Call drop and webhook retry idempotency, proven with synthetic
// Twilio shaped webhook payloads. No live Twilio number exists yet,
// and nothing here claims a real call happened.

async function withServer(run) {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function form(base, path, fields) {
  const response = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
  });
  return { status: response.status, text: await response.text() };
}

async function demoOrders(base) {
  const demo = await (await fetch(`${base}/api/auth/demo`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  })).json();
  return (await fetch(`${base}/api/orders`, {
    headers: { authorization: `Bearer ${demo.session.token}` },
  })).json();
}

test("applyCallDrop branches: unconfirmed, confirmed, cancelled, duplicate", () => {
  assert.equal(isTerminalCallStatus("completed"), true);
  assert.equal(isTerminalCallStatus("no-answer"), true);
  assert.equal(isTerminalCallStatus("in-progress"), false);

  const awaiting = { status: "Awaiting confirmation", confirmed: false };
  assert.equal(applyCallDrop(awaiting, "in-progress").changed, false);
  assert.equal(awaiting.status, "Awaiting confirmation");
  assert.equal(applyCallDrop(awaiting, "completed").changed, true);
  assert.equal(awaiting.status, "Needs callback");
  assert.equal(awaiting.confirmed, false);
  assert.equal(awaiting.callDropped, true);
  assert.equal(applyCallDrop(awaiting, "completed").changed, false);

  const confirmed = { status: "New", confirmed: true };
  assert.equal(applyCallDrop(confirmed, "completed").changed, false);
  assert.equal(confirmed.status, "New");

  const reserved = { status: "Reserved", confirmed: true };
  assert.equal(applyCallDrop(reserved, "canceled").changed, false);
  assert.equal(reserved.status, "Reserved");

  const cancelled = { status: "Cancelled", confirmed: false };
  assert.equal(applyCallDrop(cancelled, "completed").changed, false);
  assert.equal(cancelled.status, "Cancelled");
  assert.equal(applyCallDrop(null, "completed").changed, false);
});

test("dropped unconfirmed call becomes one callback slip, retries create nothing", async () => {
  await withServer(async (base) => {
    const callSid = "CA-synthetic-drop-1";
    const from = "+2348035550199";
    const voice = await form(base, "/twilio/voice", { CallSid: callSid, From: from });
    assert.match(voice.text, /Wetin you wan order/);

    const orderFields = {
      CallSid: callSid,
      From: from,
      SpeechResult: "abeg swallow with e forero",
      Confidence: "0.9",
    };
    const first = await form(base, "/twilio/order", orderFields);
    assert.match(first.text, /swallow with efo riro/i);
    assert.doesNotMatch(first.text, /one efo riro/i);
    const retry = await form(base, "/twilio/order", orderFields);
    assert.match(retry.text, /swallow with efo riro/i);

    let slips = (await demoOrders(base)).filter((order) => order.text === orderFields.SpeechResult);
    assert.equal(slips.length, 1);
    assert.equal(slips[0].status, "Awaiting confirmation");
    assert.equal(slips[0].total, 3200);
    assert.doesNotMatch(JSON.stringify(slips[0]), /\+2348035550199|CA-synthetic/);
    assert.match(slips[0].caller, /•••/);

    // Retried correction applies once, not twice.
    const correction = { CallSid: callSid, From: from, SpeechResult: "wait add wan cold zo bo" };
    const corrected = await form(base, "/twilio/confirm", correction);
    assert.match(corrected.text, /4,000/);
    const correctedRetry = await form(base, "/twilio/confirm", correction);
    assert.equal(correctedRetry.text, corrected.text);
    slips = (await demoOrders(base)).filter((order) => order.id === slips[0].id);
    assert.equal(slips[0].total, 4000);
    assert.equal(slips[0].items.find((item) => item.id === "zobo").qty, 1);

    // Caller hangs up before confirming. Terminal status closes the
    // slip as Needs callback. Duplicate status changes nothing.
    const dropped = await form(base, "/twilio/status", { CallSid: callSid, CallStatus: "completed" });
    const droppedBody = JSON.parse(dropped.text);
    assert.equal(droppedBody.changed, true);
    assert.equal(droppedBody.order.status, "Needs callback");
    assert.equal(droppedBody.order.confirmed, false);
    const droppedAgain = await form(base, "/twilio/status", { CallSid: callSid, CallStatus: "completed" });
    assert.equal(JSON.parse(droppedAgain.text).changed, false);

    // Late or replayed confirmation cannot resurrect the slip.
    const lateYes = await form(base, "/twilio/confirm", { CallSid: callSid, Digits: "1" });
    assert.match(lateYes.text, /call you back/);
    const replayCorrection = await form(base, "/twilio/confirm", correction);
    assert.match(replayCorrection.text, /call you back/);
    const lateOrder = await form(base, "/twilio/order", orderFields);
    assert.match(lateOrder.text, /call you back/);
    slips = (await demoOrders(base)).filter((order) => order.text.startsWith(orderFields.SpeechResult));
    assert.equal(slips.length, 1);
    assert.equal(slips[0].status, "Needs callback");
    assert.equal(slips[0].confirmed, false);
  });
});

test("confirmed call survives drop and duplicate webhooks", async () => {
  await withServer(async (base) => {
    const callSid = "CA-synthetic-confirm-1";
    const from = "+2349055550198";
    const orderFields = {
      CallSid: callSid,
      From: from,
      SpeechResult: "tu joloff and wan cold zo bo",
      Confidence: "0.95",
    };
    await form(base, "/twilio/order", orderFields);
    const yes = await form(base, "/twilio/confirm", { CallSid: callSid, Digits: "1" });
    assert.match(yes.text, /Kitchen don see|kitchen can see/i);
    const yesRetry = await form(base, "/twilio/confirm", { CallSid: callSid, Digits: "1" });
    assert.equal(yesRetry.text, yes.text);
    const orderRetry = await form(base, "/twilio/order", orderFields);
    assert.match(orderRetry.text, /Kitchen don see|kitchen can see/i);

    const dropped = await form(base, "/twilio/status", { CallSid: callSid, CallStatus: "completed" });
    const body = JSON.parse(dropped.text);
    assert.equal(body.changed, false);
    assert.equal(body.order.status, "New");
    assert.equal(body.order.confirmed, true);

    const slips = (await demoOrders(base)).filter((order) => order.text === orderFields.SpeechResult);
    assert.equal(slips.length, 1);
    assert.equal(slips[0].total, 7800);
  });
});

test("unclear call books one callback, cancel stays cancelled, unknown call is safe", async () => {
  await withServer(async (base) => {
    const unclearSid = "CA-synthetic-unclear-1";
    const reprompt = await form(base, "/twilio/order", {
      CallSid: unclearSid,
      From: "+2348035550197",
      SpeechResult: "two sushi",
      Confidence: "0.9",
    });
    assert.match(reprompt.text, /no hear the order clear/);
    const callback = await form(base, "/twilio/order", {
      CallSid: unclearSid,
      From: "+2348035550197",
      SpeechResult: "abeg food",
      Confidence: "0.9",
    });
    assert.match(callback.text, /callback/);
    const callbackRetry = await form(base, "/twilio/order", {
      CallSid: unclearSid,
      From: "+2348035550197",
      SpeechResult: "abeg food",
      Confidence: "0.9",
    });
    assert.match(callbackRetry.text, /callback/);
    const unclearSlips = (await demoOrders(base)).filter((order) => order.text === "abeg food");
    assert.equal(unclearSlips.length, 1);
    assert.equal(unclearSlips[0].status, "Needs callback");

    const cancelSid = "CA-synthetic-cancel-1";
    await form(base, "/twilio/order", {
      CallSid: cancelSid,
      From: "+2348035550196",
      SpeechResult: "one jollof",
      Confidence: "0.9",
    });
    const cancelled = await form(base, "/twilio/confirm", {
      CallSid: cancelSid,
      SpeechResult: "cancel am",
    });
    assert.match(cancelled.text, /callback/);
    const dropped = await form(base, "/twilio/status", { CallSid: cancelSid, CallStatus: "completed" });
    assert.equal(JSON.parse(dropped.text).order.status, "Cancelled");

    const unknown = await form(base, "/twilio/status", {
      CallSid: "CA-synthetic-unknown",
      CallStatus: "completed",
    });
    assert.equal(JSON.parse(unknown.text).recorded, false);
    const inProgress = await form(base, "/twilio/status", {
      CallSid: cancelSid,
      CallStatus: "in-progress",
    });
    assert.equal(JSON.parse(inProgress.text).changed, false);
  });
});
