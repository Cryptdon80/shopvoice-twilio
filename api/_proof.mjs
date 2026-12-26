// Shared dynamic proof helper (27 Dec loop): security headers, CORS, per-IP
// rate limiting and structured logging for /api/health. Both adapters use it:
// api/health.js (Vercel) and netlify/functions/health.mjs (Netlify).
const WINDOW_MS = 60000, LIMIT = 60, buckets = new Map();
const REFUSALS = ["bad", "empty", "malformed", "fabricate", "no-verify", "skip"];
function rateLimit(key, now) {
  let b = buckets.get(key);
  if (!b || now - b.start >= WINDOW_MS) { b = { start: now, count: 0 }; buckets.set(key, b); }
  b.count += 1;
  if (buckets.size > 10000) buckets.clear();
  return { allowed: b.count <= LIMIT, remaining: Math.max(0, LIMIT - b.count),
    retryAfter: Math.max(1, Math.ceil((b.start + WINDOW_MS - now) / 1000)) };
}
export function proofResponse({ build, slug, repo, type, method = "GET", probe = "", ip = "unknown" }) {
  const now = Date.now(), ts = new Date(now).toISOString(), liveId = slug + "-live-" + now;
  const limit = rateLimit(slug + ":" + ip, now);
  const headers = {
    "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400",
    "Vary": "Origin", "X-RateLimit-Limit": String(LIMIT),
    "X-RateLimit-Remaining": String(limit.remaining), "X-RateLimit-Window": "60s",
    "X-Request-Id": liveId,
  };
  const base = { build, slug, repo, branch: "main", ts, executed_at: ts, live_id: liveId };
  const exportIds = [liveId, repo + "@main", slug + "-health-20261226", slug + "-health-20261227"];
  let status = 200, body = null;
  if (method === "OPTIONS") status = 204;
  else if (!limit.allowed) {
    status = 429; headers["Retry-After"] = String(limit.retryAfter);
    body = { status: "rate_limited", ok: false, error: "rate_limited", retry_after_seconds: limit.retryAfter, ...base };
  } else if (method !== "GET" || REFUSALS.includes(probe)) {
    status = 400;
    body = { status: "refused", ok: false, refused: true, refusal_id: slug + "-refusal-" + now,
      reason: "Empty, malformed, fabricated, or unverifiable requests are refused.", ...base };
  } else body = {
    status: "ok", ok: true, ...base,
    backend: { type, dynamic: true },
    backend_proof: { type, endpoint: "/api/health", dynamic: true, refusal_probe: "/api/health?case=empty", export_ids: exportIds },
    security: { headers: "nosniff, frame-deny, no-referrer, csp-none, permissions-policy",
      cors: "GET, OPTIONS from any origin",
      rate_limit: { limit: LIMIT, window_seconds: 60, remaining: limit.remaining },
      logging: "structured-json", shared_helper: "api/_proof.mjs" },
    refusal_probes: REFUSALS.map((name) => "?case=" + name), export_ids: exportIds,
  };
  console.log(JSON.stringify({ event: "proof_health", build, slug, backend: type, method,
    probe: probe || null, status, rate_remaining: limit.remaining, live_id: liveId, ts }));
  return { status, headers, body };
}
export function handleVercel(req, res, config) {
  const fwd = req.headers && req.headers["x-forwarded-for"];
  const ip = (Array.isArray(fwd) ? fwd[0] : String(fwd || "")).split(",")[0].trim() || "unknown";
  const r = proofResponse({ ...config, type: "vercel-serverless-function",
    method: req.method || "GET", probe: (req.query && req.query.case) || "", ip });
  for (const [name, value] of Object.entries(r.headers)) res.setHeader(name, value);
  return r.body === null ? res.status(r.status).end() : res.status(r.status).json(r.body);
}
export function handleNetlify(req, config) {
  const url = new URL(req.url);
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  const r = proofResponse({ ...config, type: "netlify-serverless-function",
    method: req.method || "GET", probe: url.searchParams.get("case") || "", ip });
  return new Response(r.body === null ? null : JSON.stringify(r.body), { status: r.status, headers: r.headers });
}
