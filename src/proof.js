import { runSyntheticAsrBenchmark } from "./asr-benchmark.js";
import { runNoiseBenchmark } from "./noise-benchmark.js";
import { buildLiveReadiness } from "./live-readiness.js";
import { buildRelaySession } from "./monitor.js";
import { buildLatencyWaterfall } from "./latency-waterfall.js";
import { paymentLinkFallbackState } from "./payment-link.js";
import { preparedSandboxState } from "./payment-settlement.js";

// Architecture proof manifest behind the /proof page and GET /api/proof.
//
// Every claim names the mechanism in code and the test file that
// proves it, plus the limit that still applies. Nothing here claims a
// live Twilio number, a sent receipt, a sent payment link, or measured
// live latency. Those need a real number, a real sender, a real
// payment provider and a real call, in that order.

export const ARCHITECTURE_PROOF = [
  {
    claim: "One shop cannot see or work another shop slips",
    mechanism: "Server issued session carries one tenant id. Every order list, report, monitor read, confirm, status change and receipt send is scoped to that tenant, even when the other slip id is known. Demo tenant is read only. Forged or tampered tokens resolve to no tenant.",
    evidence: "test/tenant-isolation.test.js",
    limit: "Sessions and orders live in memory. A restart clears them. A real deployment needs durable storage before shops rely on it.",
  },
  {
    claim: "A retried Twilio webhook never duplicates a slip or an item",
    mechanism: "One call session per CallSid records each event fingerprint and its outcome. A retried order returns the same readback, a retried correction, yes, no or cancel returns the recorded outcome without applying twice, so an add correction can never add twice.",
    evidence: "test/call-drop.test.js",
    limit: "Proven with synthetic webhook payloads. Live proof needs a real call on a provisioned number, plus Twilio signature validation before a CallSid is trusted.",
  },
  {
    claim: "A dropped call cannot leave a guessed order cooking",
    mechanism: "A terminal status callback closes the call session. An unconfirmed slip becomes Needs callback, a confirmed slip stays with the kitchen, a cancelled slip stays cancelled, duplicate status callbacks change nothing, and late confirmation after a drop cannot resurrect the slip.",
    evidence: "test/call-drop.test.js",
    limit: "Sessions are retained in memory for 24 hours. Production needs the same record in a database.",
  },
  {
    claim: "A receipt is dispatched at most once, and only counts sent with a Twilio SID",
    mechanism: "Receipt dispatch sits behind an injectable transport with an idempotency key hashed from tenant, order and exact message. Concurrent presses coalesce into one dispatch, a repeat press after Twilio accepts returns the recorded message SID, and failure or a reply with no SID stays Prepared, not sent, with retry allowed.",
    evidence: "test/receipt-dispatch.test.js",
    limit: "The in flight guard and attempt record are in memory. Production needs a durable outbox row keyed by the idempotency key before dispatch.",
  },
  {
    claim: "Caller numbers and secrets never leave the server in order payloads",
    mechanism: "Public order payloads strip callerPhone, CallSid and raw dispatch internals. Slips show a masked number. Idempotency keys are hashes and carry no number or secret.",
    evidence: "test/tenant-isolation.test.js and test/receipt-dispatch.test.js",
    limit: "Masking is display safety, not encryption at rest. Durable storage must encrypt caller numbers.",
  },
  {
    claim: "One busy shop cannot push another shop slips out of memory",
    mechanism: "Slip retention is capped per tenant at 50, not globally, so a flood in one tenant only evicts its own oldest slips.",
    evidence: "test/tenant-isolation.test.js",
    limit: "The cap is a demo guard. A real shop needs database retention rules it controls.",
  },
  {
    claim: "Payment settlement settles in sandbox only, never as live money",
    mechanism: "A confirmed order gets a sandbox reference hashed from tenant, order and amount. The sandbox webhook must declare sandbox, match reference, amount in kobo and currency exactly, and settles once, so duplicates replay and mismatches settle nothing. The state reads PAID in sandbox only, not live money, and the endpoint is session guarded and tenant scoped.",
    evidence: "test/payment-settlement.test.js",
    limit: "No payment provider, checkout, card or bank is connected. Signature verification, provider test mode proof, reconciliation and owner KYC are required before any live PAID claim.",
  },
  {
    claim: "Telephony debug shows the fields a live call must prove, labelled simulator",
    mechanism: "The monitor session carries a telephony debug panel with a simulated Call SID, ASR confidence per caller turn with the reprompt policy, and latency per turn, all derived from the same simulator events as the transcript and waterfall.",
    evidence: "test/telephony-debug.test.js",
    limit: "Call SID, confidence and latency are simulator assumptions. Real Twilio values from a provisioned number replace them before any live telephony claim.",
  },
  {
    claim: "Noisy shop damage degrades to clarification or callback, not a guessed order",
    mechanism: "Synthetic generator hum, market chatter and traffic corruption at five SNR levels runs through the real parser and normalizer. Exact, partial, wrong and unpriced outcomes are counted per profile, and the fallback policy is the live webhook policy: low confidence or unpriced reprompts once with an example, a second unclear turn becomes Needs callback, and a priced order cooks only after the readback gets a yes or keypad 1.",
    evidence: "test/noise-benchmark.test.js",
    limit: "Synthetic transcript damage, not recorded audio. SNR is a simulation parameter and confidence is modelled. Real acoustic proof needs consented noisy shop recordings through the live Twilio speech path.",
  },
  {
    claim: "Live number config is checked before a number exists, secrets never shown",
    mechanism: "Env validation checks presence and format for the voice number, account SID, auth token, webhook base URL, signature mode, Verify, WhatsApp sender and template, demo mode, CORS origins, payment template, Firebase and port. Twilio webhook signature validation is implemented with HMAC-SHA1 and enforces with one env flag once the token exists. The same report runs at GET /api/readiness/live and npm run check:live.",
    evidence: "test/live-readiness.test.js",
    limit: "Format checks cannot prove ownership, purchase, sender approval or a working call. Config ready for a test call is not live. Live needs an outside phone completing the full order loop.",
  },
  {
    claim: "A payment link fallback is prepared, never claimed sent",
    mechanism: "After confirmation the exact payment message is prepared with the order total in naira and kobo. With no provider configured there is no real link, only a labelled placeholder, send stays disabled, and the fallback is pay at the counter quoting the order number. Card details are never taken on the voice call.",
    evidence: "test/payment-link.test.js",
    limit: "No payment provider, dispatch path or provider confirmation exists yet. A configured template fills the preview link only. It still does not prove the link was created, sent, or paid.",
  },
];

export const PROOF_SAMPLE_ORDER = {
  id: "SV-1042",
  tenantId: "demo",
  caller: "+234 803 ••• 2214",
  items: [
    { id: "jollof", name: "Jollof rice and chicken", qty: 2, price: 3500, total: 7000 },
    { id: "zobo", name: "Cold zobo", qty: 1, price: 800, total: 800 },
  ],
  total: 7800,
  status: "New",
  confirmed: true,
  whatsappOptIn: false,
};

export function buildProofManifest(env = process.env) {
  const asr = runSyntheticAsrBenchmark();
  const noise = runNoiseBenchmark();
  const liveReadiness = buildLiveReadiness(env);
  const session = buildRelaySession();
  return {
    service: "ShopVoice",
    honesty: {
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
      webhookSignatureEnforced: liveReadiness.webhook.signature.enforced,
      liveConfigReadyForTestCall: liveReadiness.configReadyForTestCall,
    },
    asr: {
      synthetic: true,
      liveTwilioNumber: false,
      label: asr.label,
      method: asr.method,
      methodology: [
        "Corpus: 24 hand written Nigerian and Pidgin order lines. Each case pairs the reference line the caller meant, in menu words, with a synthetic ASR hypothesis full of common mishearings, plus the exact expected menu items and menu total.",
        "Word error rate is substitutions plus deletions plus insertions, divided by reference words, scored with word level Levenshtein.",
        "Raw WER scores the synthetic hypothesis exactly as written. Normalized WER scores it after the same menu aware phonetic fixes the parser uses, plus Pidgin quantity mapping such as wan to one and tu to two.",
        "Parse exactness is scored separately from WER. A line counts only when the parser returns the exact expected items and the exact menu total. Prices always come from the menu, never from the caller.",
        "Five negative controls sit outside WER scoring. Unknown or ambiguous speech must price nothing and go to clarification or callback.",
        "Menu wording rule inside the corpus: swallow with efo riro is never counted as one efo riro, and amala is counted in wraps.",
      ],
      cases: asr.cases,
      raw: asr.raw,
      normalized: asr.normalized,
      itemsExact: asr.itemsExact,
      totalsExact: asr.totalsExact,
      controls: asr.controls,
      reproduce: "npm run benchmark:asr or GET /api/asr/benchmark",
      limits: [
        "It does not prove Twilio speech recognition hears Nigerian callers at the normalized rate. The hypotheses were written by hand, not produced by Twilio.",
        "It does not cover accents, bad lines, code switching mid sentence, or dishes outside the Mama T menu. Background noise is covered separately by the synthetic noise benchmark, which is also not recorded audio.",
        "The honest next step is consented recordings from real Nigerian callers through the actual Twilio speech path, scored with this same code and reported with the sample size.",
      ],
    },
    noiseBenchmark: {
      synthetic: true,
      liveTwilioNumber: false,
      recordedAudio: false,
      speechEngineRan: false,
      label: noise.label,
      method: noise.method,
      baseCases: noise.baseCases,
      drawsPerCase: noise.drawsPerCase,
      profiles: noise.profiles,
      snrLevelsDb: noise.snrLevelsDb,
      table: noise.table,
      byProfile: noise.byProfile,
      overall: noise.overall,
      fallbackBehaviour: noise.fallbackBehaviour,
      examples: noise.examples,
      limits: noise.limits,
      reproduce: noise.reproduce,
    },
    liveReadiness,
    architecture: ARCHITECTURE_PROOF,
    paymentLinkFallback: paymentLinkFallbackState(PROOF_SAMPLE_ORDER, env),
    paymentSettlementSandbox: preparedSandboxState(PROOF_SAMPLE_ORDER),
    telephonyDebug: session.telephonyDebug,
    latencyWaterfall: buildLatencyWaterfall(session),
  };
}
