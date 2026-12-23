import { whatsappSenderConfigured, whatsappSenderFrom } from "./receipt.js";
import { paymentLinkTemplate } from "./payment-link.js";
import { signatureMode } from "./twilio-signature.js";

// Live number readiness: env and config validation that can run
// today, before any number exists.
//
// Status today: no live Twilio number is provisioned or verified.
// This module never changes that claim. It checks the shape of the
// configuration the live number will need, presence and format only,
// and reports each item as ready, missing, invalid, warning or an
// owner step. Secret values are never returned, logged or compared
// beyond format. A voice number, if configured, is masked to its
// last four digits. Config ready for a test call is still not live:
// live needs an outside phone completing the full order loop.
//
// Run it three ways, same code: GET /api/readiness/live,
// npm run check:live, and inside GET /api/proof.

export const LIVE_READINESS_LABEL =
  "Not live. No Twilio number is provisioned or verified yet. This is configuration readiness for the first test call, checked by presence and format only. No secret value is shown.";

const E164 = /^\+[1-9]\d{7,14}$/;
const ACCOUNT_SID = /^AC[0-9a-fA-F]{32}$/;
const VERIFY_SID = /^VA[0-9a-fA-F]{32}$/;
const CONTENT_SID = /^HX[0-9a-fA-F]{32}$/;

function value(env, key) {
  return String(env?.[key] || "").trim();
}

function maskNumber(number) {
  return number ? `•••• ${number.slice(-4)}` : null;
}

export function validateEnvConfig(env = process.env) {
  const checks = [];
  const add = (check) => checks.push(check);

  const voiceNumber = value(env, "TWILIO_VOICE_NUMBER");
  if (!voiceNumber) {
    add({
      id: "voice_number", group: "Live number", label: "Twilio voice number provisioned",
      status: "owner_step", envKeys: ["TWILIO_VOICE_NUMBER"],
      detail: "No number configured. This is the main blocker and it is an owner step: trial upgrade, card and identity checks, country documents, rental and per minute prices are read in the Twilio console at purchase time.",
      fix: "Owner buys one voice capable number, then sets TWILIO_VOICE_NUMBER on the API host in +234... form. Keep it private until the outside phone test passes.",
    });
  } else if (!E164.test(voiceNumber)) {
    add({
      id: "voice_number", group: "Live number", label: "Twilio voice number provisioned",
      status: "invalid", envKeys: ["TWILIO_VOICE_NUMBER"],
      detail: "TWILIO_VOICE_NUMBER is set but is not in international +234... form, so no judge could dial what is configured.",
      fix: "Set TWILIO_VOICE_NUMBER to the purchased number in full international form, digits only after the plus.",
    });
  } else {
    add({
      id: "voice_number", group: "Live number", label: "Twilio voice number provisioned",
      status: "warning", envKeys: ["TWILIO_VOICE_NUMBER"],
      detail: `A number ending ${maskNumber(voiceNumber)} is configured. Configured is not verified: it counts as live only after an outside phone completes the full order loop on it.`,
      fix: "Run the go live test call script, then record the date and result before publishing the number.",
    });
  }

  const accountSid = value(env, "TWILIO_ACCOUNT_SID");
  add(!accountSid
    ? {
        id: "account_sid", group: "Credentials", label: "Twilio account SID",
        status: "owner_step", envKeys: ["TWILIO_ACCOUNT_SID"],
        detail: "Not set. Verify codes, WhatsApp receipts and signature validation all need the account credentials on the API host.",
        fix: "Owner copies TWILIO_ACCOUNT_SID from the Twilio console into the API host env. Never in chat, code or this repo.",
      }
    : ACCOUNT_SID.test(accountSid)
      ? {
          id: "account_sid", group: "Credentials", label: "Twilio account SID",
          status: "ready", envKeys: ["TWILIO_ACCOUNT_SID"],
          detail: "Set and in AC plus 32 hex form. The value itself is never shown here.",
          fix: "None. Rotate it if it is ever pasted anywhere public.",
        }
      : {
          id: "account_sid", group: "Credentials", label: "Twilio account SID",
          status: "invalid", envKeys: ["TWILIO_ACCOUNT_SID"],
          detail: "Set, but not in AC plus 32 hex form. An API key SID or a truncated paste will fail every Twilio call.",
          fix: "Replace it with the account SID from the Twilio console home page.",
        });

  const authToken = value(env, "TWILIO_AUTH_TOKEN");
  add(!authToken
    ? {
        id: "auth_token", group: "Credentials", label: "Twilio auth token",
        status: "owner_step", envKeys: ["TWILIO_AUTH_TOKEN"],
        detail: "Not set, so webhook signatures cannot be verified and no Twilio API call can authenticate.",
        fix: "Owner sets TWILIO_AUTH_TOKEN on the API host only. It is the signing key for every webhook, treat it like a password.",
      }
    : /^[0-9a-fA-F]{32}$/.test(authToken)
      ? {
          id: "auth_token", group: "Credentials", label: "Twilio auth token",
          status: "ready", envKeys: ["TWILIO_AUTH_TOKEN"],
          detail: "Set and in the expected 32 hex form. The value itself is never shown here.",
          fix: "None. Rotate it in the console if it is ever exposed, then update the API host env.",
        }
      : {
          id: "auth_token", group: "Credentials", label: "Twilio auth token",
          status: "warning", envKeys: ["TWILIO_AUTH_TOKEN"],
          detail: "Set, but not 32 hex characters. That can be an API key secret, which authenticates API calls but does not sign webhooks the way the account auth token does.",
          fix: "Confirm this is the account auth token from the console, not an API key secret, before enforcing signatures.",
        });

  const baseUrl = value(env, "TWILIO_WEBHOOK_BASE_URL");
  let baseUrlOk = false;
  let baseUrlProblem = "";
  if (baseUrl) {
    try {
      const parsed = new URL(baseUrl);
      if (parsed.protocol !== "https:") baseUrlProblem = "it is not https, and Twilio signatures and caller numbers must not travel over plain http";
      else if (parsed.username || parsed.password) baseUrlProblem = "it carries embedded credentials";
      else if (parsed.search || parsed.hash) baseUrlProblem = "it carries a query string or fragment";
      else if (parsed.pathname !== "/" && parsed.pathname !== "") baseUrlProblem = "it carries a path, but the webhook paths are appended by ShopVoice";
      else baseUrlOk = true;
    } catch {
      baseUrlProblem = "it is not a valid URL";
    }
  }
  add(!baseUrl
    ? {
        id: "webhook_base_url", group: "Webhook", label: "Webhook base URL matches the console",
        status: "warning", envKeys: ["TWILIO_WEBHOOK_BASE_URL"],
        detail: "Not set. Signature checks fall back to the forwarded host, and the documented webhook is POST https://shopvoice-twilio.fly.dev/twilio/voice. The signed URL must match the console URL character for character.",
        fix: "Set TWILIO_WEBHOOK_BASE_URL to the exact https origin entered in the Twilio console, no path, no trailing slash needed.",
      }
    : baseUrlOk
      ? {
          id: "webhook_base_url", group: "Webhook", label: "Webhook base URL matches the console",
          status: "ready", envKeys: ["TWILIO_WEBHOOK_BASE_URL"],
          detail: "Set to an https origin with no path or credentials. Webhook URLs below are built from it.",
          fix: "None, as long as the console holds the same origin. A mismatch fails every signature.",
        }
      : {
          id: "webhook_base_url", group: "Webhook", label: "Webhook base URL matches the console",
          status: "invalid", envKeys: ["TWILIO_WEBHOOK_BASE_URL"],
          detail: `TWILIO_WEBHOOK_BASE_URL is set but ${baseUrlProblem}.`,
          fix: "Set it to the bare https origin from the console, for example https://shopvoice-twilio.fly.dev.",
        });

  const signature = signatureMode(env);
  add({
    id: "webhook_signature", group: "Webhook", label: "Webhook signature validation",
    status: signature.mode === "enforced" ? "ready" : signature.mode === "misconfigured" ? "invalid" : "warning",
    envKeys: ["TWILIO_VALIDATE_SIGNATURE", "TWILIO_AUTH_TOKEN"],
    detail: `Mode: ${signature.mode}. ${signature.detail}`,
    fix: signature.mode === "enforced"
      ? "None. Keep the console webhook URL and TWILIO_WEBHOOK_BASE_URL identical."
      : "After the number and token exist, set TWILIO_VALIDATE_SIGNATURE=true and place a test call. Unsigned or wrongly signed POST /twilio/* requests then get 403 before any slip is touched.",
  });

  const enhanced = value(env, "TWILIO_ENHANCED_SPEECH").toLowerCase();
  add(enhanced === "true"
    ? {
        id: "enhanced_speech", group: "Webhook", label: "Enhanced speech recognition",
        status: "warning", envKeys: ["TWILIO_ENHANCED_SPEECH"],
        detail: "On. Twilio may charge extra per call for enhanced phone call speech recognition. The noisy shop benchmark was synthetic and does not prove the surcharge is worth it.",
        fix: "Keep it on only if the owner accepted the charge. Compare real call transcripts with it off before paying for it through judging.",
      }
    : enhanced === "false" || enhanced === ""
      ? {
          id: "enhanced_speech", group: "Webhook", label: "Enhanced speech recognition",
          status: "ready", envKeys: ["TWILIO_ENHANCED_SPEECH"],
          detail: "Off, which is the default. No enhanced speech surcharge can be billed.",
          fix: "None. Turn it on only as a deliberate owner decision with the price read in the console.",
        }
      : {
          id: "enhanced_speech", group: "Webhook", label: "Enhanced speech recognition",
          status: "invalid", envKeys: ["TWILIO_ENHANCED_SPEECH"],
          detail: "Set to something other than true or false, so it is treated as off. A typo here silently changes call quality and billing.",
          fix: "Set TWILIO_ENHANCED_SPEECH to true or false, or remove it.",
        });

  const verifySid = value(env, "TWILIO_VERIFY_SERVICE_SID");
  add(!verifySid
    ? {
        id: "verify_service", group: "Verify and WhatsApp", label: "Twilio Verify service for sign in codes",
        status: "warning", envKeys: ["TWILIO_VERIFY_SERVICE_SID"],
        detail: "Not set, so WhatsApp, SMS and voice sign in codes cannot be sent. The demo shop still needs no signup, so judges are not blocked.",
        fix: "Owner creates a Verify service and sets TWILIO_VERIFY_SERVICE_SID with the account credentials. Test one code to the owner number first.",
      }
    : VERIFY_SID.test(verifySid)
      ? {
          id: "verify_service", group: "Verify and WhatsApp", label: "Twilio Verify service for sign in codes",
          status: "ready", envKeys: ["TWILIO_VERIFY_SERVICE_SID"],
          detail: "Set and in VA plus 32 hex form. Ready to send codes once the account credentials are also set.",
          fix: "None. Watch Verify pricing per verification in the console.",
        }
      : {
          id: "verify_service", group: "Verify and WhatsApp", label: "Twilio Verify service for sign in codes",
          status: "invalid", envKeys: ["TWILIO_VERIFY_SERVICE_SID"],
          detail: "Set, but not in VA plus 32 hex form, so Verify calls will fail.",
          fix: "Replace it with the Verify service SID from the Twilio console.",
        });

  const whatsappFrom = value(env, "TWILIO_WHATSAPP_FROM");
  add(whatsappSenderConfigured(env)
    ? {
        id: "whatsapp_sender", group: "Verify and WhatsApp", label: "WhatsApp receipt sender",
        status: "ready", envKeys: ["TWILIO_WHATSAPP_FROM", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN"],
        detail: "Sender configured in whatsapp:+234... form with account credentials. Receipts still need caller opt in and an owner press, and count as sent only with a Twilio message SID.",
        fix: "None in config. Sender approval itself is checked in the Twilio console, not here.",
      }
    : whatsappFrom && !whatsappSenderFrom(env)
      ? {
          id: "whatsapp_sender", group: "Verify and WhatsApp", label: "WhatsApp receipt sender",
          status: "invalid", envKeys: ["TWILIO_WHATSAPP_FROM"],
          detail: "TWILIO_WHATSAPP_FROM is set but not in whatsapp:+234... form, so every receipt stays Prepared, not sent.",
          fix: "Set it to the approved sender as whatsapp:+234... with the full international number.",
        }
      : {
          id: "whatsapp_sender", group: "Verify and WhatsApp", label: "WhatsApp receipt sender",
          status: "warning", envKeys: ["TWILIO_WHATSAPP_FROM"],
          detail: "Not configured, so receipts stay Prepared, not sent, with send disabled and the reason shown. Registering a sender needs WhatsApp Business approval and can take time.",
          fix: "Owner registers the WhatsApp sender early, then sets TWILIO_WHATSAPP_FROM. Until then, prepared is the honest label.",
        });

  const contentSid = value(env, "TWILIO_WHATSAPP_CONTENT_SID");
  add(!contentSid
    ? {
        id: "whatsapp_template", group: "Verify and WhatsApp", label: "WhatsApp template for outside the 24 hour window",
        status: "warning", envKeys: ["TWILIO_WHATSAPP_CONTENT_SID"],
        detail: "Not set. Receipts inside an open opt in conversation can send as text, but business initiated receipts outside the 24 hour window need an approved template.",
        fix: "Owner gets a receipt template approved and sets TWILIO_WHATSAPP_CONTENT_SID. The exact receipt text goes as its first variable.",
      }
    : CONTENT_SID.test(contentSid)
      ? {
          id: "whatsapp_template", group: "Verify and WhatsApp", label: "WhatsApp template for outside the 24 hour window",
          status: "ready", envKeys: ["TWILIO_WHATSAPP_CONTENT_SID"],
          detail: "Set and in HX plus 32 hex form.",
          fix: "None in config. Template approval status lives in the Twilio console.",
        }
      : {
          id: "whatsapp_template", group: "Verify and WhatsApp", label: "WhatsApp template for outside the 24 hour window",
          status: "invalid", envKeys: ["TWILIO_WHATSAPP_CONTENT_SID"],
          detail: "Set, but not in HX plus 32 hex form, so template sends will fail.",
          fix: "Replace it with the approved content template SID from the Twilio console.",
        });

  add(value(env, "AUTH_DEMO_MODE").toLowerCase() === "true"
    ? {
        id: "auth_demo_mode", group: "Safety", label: "Demo sign in codes off",
        status: "invalid", envKeys: ["AUTH_DEMO_MODE"],
        detail: "AUTH_DEMO_MODE=true shows sign in codes on screen. That is for local testing only and must never be on for a live shop.",
        fix: "Remove AUTH_DEMO_MODE or set it to false on the API host before any live number is published.",
      }
    : {
        id: "auth_demo_mode", group: "Safety", label: "Demo sign in codes off",
        status: "ready", envKeys: ["AUTH_DEMO_MODE"],
        detail: "Off. Sign in codes are never shown on screen.",
        fix: "None. Keep it off outside local testing.",
      });

  const corsOrigins = value(env, "CORS_ORIGINS");
  const corsList = corsOrigins.split(",").map((entry) => entry.trim()).filter(Boolean);
  const corsBad = corsList.filter((origin) => {
    if (origin === "*") return true;
    try {
      const parsed = new URL(origin);
      return parsed.protocol !== "https:" || parsed.pathname !== "/" || Boolean(parsed.search);
    } catch {
      return true;
    }
  });
  add(!corsList.length
    ? {
        id: "cors_origins", group: "Safety", label: "Browser CORS origins",
        status: "ready", envKeys: ["CORS_ORIGINS"],
        detail: "No extra origins. Only ShopVoice Vercel origins and local dev can call the API from a browser, with the exact origin echoed, never a wildcard.",
        fix: "None. Add origins only for a real new frontend host.",
      }
    : corsBad.length
      ? {
          id: "cors_origins", group: "Safety", label: "Browser CORS origins",
          status: "invalid", envKeys: ["CORS_ORIGINS"],
          detail: "CORS_ORIGINS contains a wildcard, a non https origin, or an origin with a path. Credentialed browser calls must never use a wildcard.",
          fix: "List exact https origins only, comma separated, no paths.",
        }
      : {
          id: "cors_origins", group: "Safety", label: "Browser CORS origins",
          status: "ready", envKeys: ["CORS_ORIGINS"],
          detail: `${corsList.length} extra exact https origin${corsList.length === 1 ? "" : "s"} allowed, on top of the ShopVoice Vercel origins.`,
          fix: "None. Remove origins that no longer serve ShopVoice pages.",
        });

  const payment = paymentLinkTemplate(env);
  add(payment.configured
    ? {
        id: "payment_template", group: "Optional", label: "Payment link template",
        status: "ready", envKeys: ["SHOPVOICE_PAYMENT_LINK_TEMPLATE"],
        detail: "A usable https template with {orderId} is set, so previews fill in a link. Still Prepared, not sent: no dispatch or provider confirmation exists, and settlement stays sandbox only.",
        fix: "None in config. Live payment still needs provider test mode, signature verified webhooks and owner KYC.",
      }
    : payment.error
      ? {
          id: "payment_template", group: "Optional", label: "Payment link template",
          status: "invalid", envKeys: ["SHOPVOICE_PAYMENT_LINK_TEMPLATE"],
          detail: `Template is set but refused: ${payment.error}`,
          fix: "Fix the template or remove it. A refused template prices nothing and sends nothing.",
        }
      : {
          id: "payment_template", group: "Optional", label: "Payment link template",
          status: "warning", envKeys: ["SHOPVOICE_PAYMENT_LINK_TEMPLATE"],
          detail: "Not set, so payment link previews show the labelled placeholder and callers pay at the counter quoting the order number.",
          fix: "Optional. Set an https template containing {orderId} when a payment provider exists.",
        });

  const firebaseKeys = ["FIREBASE_PROJECT_ID", "FIREBASE_API_KEY", "FIREBASE_AUTH_DOMAIN", "FIREBASE_APP_ID"];
  const firebaseSet = firebaseKeys.filter((key) => value(env, key) || value(env, `VITE_${key}`));
  add(firebaseSet.length === 0
    ? {
        id: "firebase_google", group: "Optional", label: "Google sign in, Firebase",
        status: "warning", envKeys: firebaseKeys,
        detail: "Not configured. Google sign in stays off and WhatsApp code plus the demo shop carry sign in, which is the intended order for local shops.",
        fix: "Optional. Set the Firebase web config env vars and add the ShopVoice domains as authorized domains in Firebase.",
      }
    : value(env, "FIREBASE_PROJECT_ID") || value(env, "VITE_FIREBASE_PROJECT_ID")
      ? value(env, "FIREBASE_API_KEY") || value(env, "VITE_FIREBASE_API_KEY")
        ? {
            id: "firebase_google", group: "Optional", label: "Google sign in, Firebase",
            status: "ready", envKeys: firebaseKeys,
            detail: "Project and API key present, so the Google button can switch on. These are public web config values, not secrets.",
            fix: "None in config. Confirm authorized domains in the Firebase console.",
          }
        : {
            id: "firebase_google", group: "Optional", label: "Google sign in, Firebase",
            status: "warning", envKeys: firebaseKeys,
            detail: "Partly configured: project present, API key missing, so Google sign in stays off.",
            fix: "Set FIREBASE_API_KEY from the same Firebase web app config, or remove the partial config.",
          }
      : {
          id: "firebase_google", group: "Optional", label: "Google sign in, Firebase",
          status: "warning", envKeys: firebaseKeys,
          detail: "Partly configured: some Firebase values present but no project id, so Google sign in stays off.",
          fix: "Set FIREBASE_PROJECT_ID and FIREBASE_API_KEY together, or remove the partial config.",
        });

  const port = value(env, "PORT");
  add(!port || (/^\d+$/.test(port) && Number(port) >= 1 && Number(port) <= 65535)
    ? {
        id: "port", group: "Optional", label: "Server port",
        status: "ready", envKeys: ["PORT"],
        detail: port ? "Set to a valid port number." : "Not set, so the server uses 4173 locally and the host assigned port in production.",
        fix: "None. Let the host set PORT in production.",
      }
    : {
        id: "port", group: "Optional", label: "Server port",
        status: "invalid", envKeys: ["PORT"],
        detail: "PORT is set but is not a port number between 1 and 65535, so the server would fail to listen where the host expects.",
        fix: "Set PORT to the host assigned number, or remove it locally.",
      });

  return checks;
}

export const GO_LIVE_STEPS = [
  "Owner checks trial status, promo balance and limits in the Twilio console. Promo credit review is after 4 January 2027, promo credit expires 25 January 2027, deadline is 26 January 2027 at 02:00 WAT. A trial number that only reaches verified callers is not judge ready.",
  "Owner decides the upgrade. Card and identity steps are the owner step only, never in chat or code. Set a low balance alert, leave auto recharge off unless the owner caps it.",
  "Owner buys one voice capable number. Check country documents, monthly rental and inbound per minute price in the console at purchase time and record them. Name it clearly, for example ShopVoice Mama T demo.",
  "Point the number voice webhook to POST /twilio/voice on the API host and the status callback to POST /twilio/status. Confirm GET /health answers on the same host first.",
  "Set env on the API host only: TWILIO_VOICE_NUMBER, TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WEBHOOK_BASE_URL matching the console origin exactly. Run npm run check:live and clear every invalid and owner step item.",
  "Set TWILIO_VALIDATE_SIGNATURE=true, then place a test call. A valid Twilio signature passes, an unsigned request gets 403. If the real call gets 403, the console URL and TWILIO_WEBHOOK_BASE_URL differ, fix that before touching anything else.",
  "Test from a phone that is not the owner phone: two jollof and one cold zobo, hear the 7,800 naira total, press 1, see the New slip, work it to Cooking and Ready as the signed in owner.",
  "Test the failure paths on the live number: say no, press 2, stay silent, correct the order mid readback, order beans while sold out, drop the call before confirming. Each must land as callback, correction or closed slip, never a guessed order cooking.",
  "Capture the first real call in the telephony debug panel: real CallSid, masked caller and called numbers, status transitions, ASR confidence per turn, latency per turn. Replace the simulator values, state the sample size, then remove the simulator label.",
  "Only then publish judge instructions: number in international format, calling hours in WAT, one example order, the simulator as fallback, and plain wording on international call charges for judges abroad.",
  "Through judging, check balance daily. Promo credit expires before the deadline, so paid balance must cover judging after expiry. Release the number after the hackathon if it is not going into real shop use.",
];

export function buildLiveReadiness(env = process.env) {
  const checks = validateEnvConfig(env);
  const signature = signatureMode(env);
  const configuredBase = value(env, "TWILIO_WEBHOOK_BASE_URL").replace(/\/+$/, "");
  const base = configuredBase && /^https:\/\//.test(configuredBase)
    ? configuredBase
    : "https://shopvoice-twilio.fly.dev";
  const voiceNumber = value(env, "TWILIO_VOICE_NUMBER");
  const summary = { ready: 0, warning: 0, invalid: 0, owner_step: 0 };
  for (const check of checks) summary[check.status] = (summary[check.status] || 0) + 1;
  const blockers = checks
    .filter((check) => check.status === "invalid" || check.status === "owner_step"
      || (check.id === "webhook_signature" && check.status !== "ready"))
    .map((check) => ({ id: check.id, label: check.label, status: check.status, fix: check.fix }));
  const configReadyForTestCall = blockers.length === 0 && E164.test(voiceNumber);
  return {
    live: false,
    liveTwilioNumber: false,
    verifiedLiveCall: false,
    label: LIVE_READINESS_LABEL,
    configReadyForTestCall,
    voiceNumberMasked: E164.test(voiceNumber) ? maskNumber(voiceNumber) : null,
    webhook: {
      baseUrl: base,
      baseUrlConfigured: Boolean(configuredBase),
      voiceUrl: `${base}/twilio/voice`,
      orderUrl: `${base}/twilio/order`,
      confirmUrl: `${base}/twilio/confirm`,
      statusUrl: `${base}/twilio/status`,
      method: "POST",
      signature: {
        implemented: true,
        mode: signature.mode,
        enforced: signature.enforced,
        detail: signature.detail,
        header: "X-Twilio-Signature",
        algorithm: "HMAC-SHA1 over the exact webhook URL plus sorted POST parameter names and values, base64. Implemented in src/twilio-signature.js with no dependency.",
      },
    },
    summary,
    checks,
    blockers,
    goLiveSteps: GO_LIVE_STEPS,
    reproduce: "npm run check:live, npm run check:live -- --strict for a failing exit code while blockers remain, or GET /api/readiness/live",
    limits: [
      "Config checks read presence and format only. A well formed SID can still belong to the wrong account, a configured number can still be unpurchased, and sender or template approval lives in the Twilio console, not in env.",
      "Config ready for a test call is not live. Live needs an outside phone completing the full order loop, with the failure paths tested, before any judge is given the number.",
      "Orders and sessions still live in memory. A restart clears them. Durable storage is required before a real shop relies on this, number or no number.",
    ],
  };
}
