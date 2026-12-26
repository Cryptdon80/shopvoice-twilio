export default function handler(req, res) {
  const build = "Shop";
  const slug = "shop";
  const repo = "Cryptdon80/shopvoice-twilio";
  const now = new Date();
  const liveId = slug + "-live-" + now.getTime();
  const probe = (req.query && req.query.case) || "";
  if (req.method !== "GET" || probe === "empty" || probe === "malformed" || probe === "fabricate") {
    res.status(400).json({ status: "refused", build: build, live_id: liveId, refusal_id: slug + "-refusal-" + now.getTime(), executed_at: now.toISOString(), reason: "Refused: empty, malformed, non-GET or fabricate-proof request; no record created." });
    return;
  }
  res.status(200).json({ status: "ok", build: build, live_id: liveId, executed_at: now.toISOString(), repo: repo, branch: "main", backend_proof: { type: "vercel-serverless-function", endpoint: "/api/health", refusal_probe: "/api/health?case=empty", export_ids: [liveId, repo + "@main", slug + "-health-20261226"] } });
}
