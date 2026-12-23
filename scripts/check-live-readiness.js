#!/usr/bin/env node
// Live number config check. Presence and format only, no secret value
// is ever printed. Usage:
//   npm run check:live            report, exit 0
//   npm run check:live -- --strict  exit 1 while go live blockers remain
//   npm run check:live -- --json    machine readable report
// Not live until an outside phone completes the full order loop, no
// matter what this script says. See docs/twilio-number-readiness.md.
import { buildLiveReadiness } from "../src/live-readiness.js";

const args = new Set(process.argv.slice(2));
const report = buildLiveReadiness(process.env);

if (args.has("--json")) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log("ShopVoice live number readiness");
  console.log(report.label);
  console.log("");
  console.log(`Voice webhook: POST ${report.webhook.voiceUrl}`);
  console.log(`Status callback: POST ${report.webhook.statusUrl}`);
  console.log(`Signature validation: ${report.webhook.signature.mode}${report.webhook.signature.enforced ? " (enforced)" : ""}`);
  console.log(`Voice number: ${report.voiceNumberMasked || "not configured"}`);
  console.log("");
  let group = "";
  for (const check of report.checks) {
    if (check.group !== group) {
      group = check.group;
      console.log(group);
    }
    console.log(`  [${check.status}] ${check.label}`);
    console.log(`      ${check.detail}`);
    if (check.status !== "ready") console.log(`      Fix: ${check.fix}`);
  }
  console.log("");
  console.log(
    `Summary: ${report.summary.ready} ready, ${report.summary.warning} warning, ` +
    `${report.summary.invalid} invalid, ${report.summary.owner_step} owner step.`
  );
  console.log(
    report.configReadyForTestCall
      ? "Config is ready for a test call. Still not live until an outside phone completes the full order loop."
      : `Not ready for a test call. ${report.blockers.length} blocker${report.blockers.length === 1 ? "" : "s"}: ${report.blockers.map((blocker) => blocker.label).join("; ")}.`
  );
}

if (args.has("--strict") && !report.configReadyForTestCall) {
  process.exitCode = 1;
}
