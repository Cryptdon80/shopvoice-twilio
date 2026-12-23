import test from "node:test";
import assert from "node:assert/strict";
import { server } from "../src/server.js";

// Tenant isolation end to end through the HTTP API. Two owners sign
// in with local demo mode codes (no real code is sent), each lands in
// a different shop tenant, and neither can read, confirm, work or
// receipt the other shop slip. The demo tenant and unauthenticated
// visitors are locked out of owner slips too.

async function withServer(run) {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function json(base, path, { method = "GET", token, body } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json().catch(() => ({})) };
}

async function ownerSession(base, phone) {
  const started = await json(base, "/api/auth/start", {
    method: "POST",
    body: { phone, channel: "whatsapp" },
  });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  assert.equal(started.body.delivery, "demo");
  const verified = await json(base, "/api/auth/verify", {
    method: "POST",
    body: { challengeId: started.body.challengeId, code: started.body.demoCode },
  });
  assert.equal(verified.status, 200, JSON.stringify(verified.body));
  return verified.body.session;
}

test("owner tenants cannot read, confirm, work or receipt each other slips", async () => {
  const priorDemoMode = process.env.AUTH_DEMO_MODE;
  process.env.AUTH_DEMO_MODE = "true";
  try {
    await withServer(async (base) => {
      const ownerA = await ownerSession(base, "0803 555 0101");
      const ownerB = await ownerSession(base, "0905 555 0102");
      assert.equal(ownerA.role, "owner");
      assert.equal(ownerB.role, "owner");
      assert.notEqual(ownerA.tenantId, ownerB.tenantId);

      const demo = (await json(base, "/api/auth/demo", { method: "POST", body: {} })).body.session;

      // Owner A takes a simulated call into tenant A only.
      const simulated = await json(base, "/api/simulate", {
        method: "POST",
        token: ownerA.token,
        body: { text: "Abeg, two wraps of amala with ewedu plus swallow with efo riro", caller: "+2348035550101" },
      });
      assert.equal(simulated.status, 200);
      const slipA = simulated.body.order;
      assert.equal(slipA.tenantId, ownerA.tenantId);
      assert.equal(slipA.total, 9200);
      assert.doesNotMatch(JSON.stringify(slipA), /\+2348035550101/);
      assert.equal(slipA.callerPhone, undefined);
      assert.equal(slipA.callSid, undefined);
      assert.equal(slipA.receiptDispatch, undefined);
      assert.match(slipA.receiptDelivery.message, /Swallow with efo riro/);
      assert.doesNotMatch(slipA.receiptDelivery.message, /one efo riro|1 x Swallow/i);

      // A can read and confirm its own slip.
      const listA = await json(base, "/api/orders", { token: ownerA.token });
      assert.ok(listA.body.some((order) => order.id === slipA.id));
      assert.ok(listA.body.every((order) => order.tenantId === ownerA.tenantId));

      // B, demo and unauthenticated cannot see it in lists or reports.
      for (const [label, token] of [["owner B", ownerB.token], ["demo", demo.token]]) {
        const list = await json(base, "/api/orders", { token });
        assert.equal(list.status, 200, label);
        assert.ok(!list.body.some((order) => order.id === slipA.id), label);
        assert.doesNotMatch(JSON.stringify(list.body), new RegExp(slipA.id), label);
        const report = await json(base, "/api/report", { token });
        assert.notEqual(report.body.tenantId, ownerA.tenantId, label);
        const monitor = await json(base, "/api/monitor/session", { token });
        assert.equal(monitor.status, 200, label);
        assert.doesNotMatch(JSON.stringify(monitor.body), new RegExp(slipA.id), label);
      }
      for (const path of ["/api/orders", "/api/report", "/api/monitor/session"]) {
        assert.equal((await json(base, path)).status, 401, path);
      }

      // Knowing the slip id is not enough: cross tenant confirm,
      // status and receipt dispatch are all refused, and the slip
      // does not move.
      for (const [label, token, expected] of [
        ["owner B", ownerB.token, 403],
        ["demo", demo.token, 403],
        ["unauthenticated", undefined, 401],
      ]) {
        const confirm = await json(base, `/api/orders/${slipA.id}/confirm`, {
          method: "POST",
          token,
          body: { text: "yes", digits: "1" },
        });
        assert.equal(confirm.status, expected, `${label} confirm`);
        const status = await json(base, `/api/orders/${slipA.id}/status`, {
          method: "POST",
          token,
          body: { status: "Cooking" },
        });
        assert.equal(status.status, expected, `${label} status`);
        const receipt = await json(base, `/api/orders/${slipA.id}/receipt/send`, {
          method: "POST",
          token,
          body: {},
        });
        assert.equal(receipt.status, expected, `${label} receipt`);
        assert.doesNotMatch(JSON.stringify(receipt.body), /\+2348035550101/, label);
      }
      const stillA = (await json(base, "/api/orders", { token: ownerA.token })).body
        .find((order) => order.id === slipA.id);
      assert.equal(stillA.status, "Awaiting confirmation");
      assert.equal(stillA.confirmed, false);
      assert.equal(stillA.receiptDelivery.dispatch.status, "not_attempted");

      // Owner A confirms and works its own slip. Receipt dispatch is
      // still honestly refused: no sender configured, no opt in.
      const confirmed = await json(base, `/api/orders/${slipA.id}/confirm`, {
        method: "POST",
        token: ownerA.token,
        body: { text: "yes", digits: "1" },
      });
      assert.equal(confirmed.status, 200);
      assert.equal(confirmed.body.order.status, "New");
      const cooking = await json(base, `/api/orders/${slipA.id}/status`, {
        method: "POST",
        token: ownerA.token,
        body: { status: "Cooking" },
      });
      assert.equal(cooking.status, 200);
      assert.equal(cooking.body.order.status, "Cooking");
      const receipt = await json(base, `/api/orders/${slipA.id}/receipt/send`, {
        method: "POST",
        token: ownerA.token,
        body: {},
      });
      assert.equal(receipt.status, 409);
      assert.equal(receipt.body.sent, false);
      assert.equal(receipt.body.label, "Prepared, not sent");
      assert.equal(receipt.body.dispatch.status, "not_attempted");

      // B report never counts A money.
      const reportB = await json(base, "/api/report", { token: ownerB.token });
      assert.equal(reportB.body.tenantId, ownerB.tenantId);
      assert.equal(reportB.body.revenue, 0);
      const reportA = await json(base, "/api/report", { token: ownerA.token });
      assert.equal(reportA.body.revenue, 9200);
    });
  } finally {
    if (priorDemoMode === undefined) delete process.env.AUTH_DEMO_MODE;
    else process.env.AUTH_DEMO_MODE = priorDemoMode;
  }
});

test("forged and tampered tokens resolve to no tenant", async () => {
  await withServer(async (base) => {
    const demo = (await json(base, "/api/auth/demo", { method: "POST", body: {} })).body.session;
    for (const token of ["forged", `${demo.token}x`, demo.tenantId, "demo-mama-t"]) {
      const list = await json(base, "/api/orders", { token });
      assert.equal(list.status, 401, token);
    }
    const ok = await json(base, "/api/orders", { token: demo.token });
    assert.equal(ok.status, 200);
    assert.ok(ok.body.every((order) => order.tenantId === "demo-mama-t"));
    assert.doesNotMatch(JSON.stringify(ok.body), /callerPhone|callSid/);
  });
});
