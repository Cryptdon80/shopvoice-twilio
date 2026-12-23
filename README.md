# ShopVoice

Mama T is serving customers, frying plantain and answering the phone at the same time. When she misses a call, that order is gone.

ShopVoice answers the shop line with Twilio, listens in English or Nigerian Pidgin, writes the order down, prices it from the menu, asks the caller to confirm, and puts the ticket on a counter screen she can glance at.

## The one journey

Status today: no live Twilio number is provisioned or verified yet. The journey below is what the webhook does once a number is connected and tested. Until then the same parser runs in the labelled Order simulation and Monitor simulator. See [docs/twilio-number-readiness.md](docs/twilio-number-readiness.md) and the `/readiness` page.

1. A customer calls the shop Twilio number, once it is live.
2. They say: "Abeg, two jollof and one cold zobo."
3. ShopVoice reads back the items and the ₦7,800 total.
4. The caller says yes or presses 1.
5. The confirmed order appears on the dashboard as **New**.
6. Staff move it to **Cooking**, then **Ready**.

If the caller says no, presses 2, or the speech is unclear, the order becomes **Needs callback**. The kitchen does not act on a guessed order.

That is the whole demo. No account creation, no settings maze.

## Pages

- `/` Home: the story, live demo entry, Mama T rules and how it works.
- `/order` Order: simulate a call, type what the caller says, interrupt the confirmation, correct it, then confirm with yes or press 1.
- `/counter` Counter: kitchen slips from New to Cooking to Ready, callbacks kept safe.
- `/monitor` Live call monitor: a Conversation Relay shaped simulator showing transcript turns, tool calls (menu price check, stock check, bargain floor, confirm), latency and time to first token bars, a barge in that truncates the assistant turn, DTMF 1 confirm, the English or Pidgin tag per turn, the latency waterfall, and a telephony debug panel with simulated Call SID, ASR confidence per caller turn and latency per turn. Labelled simulator until a live Twilio number is connected. Tool numbers are real menu numbers, and the deterministic fallback needs zero API keys.
- `/report` Report: owner daily report from the same counter slips.
- `/menu` Menu: exact items, prices and demo stock the parser uses.
- `/signin` Sign in: WhatsApp code first for local shops, SMS and voice call fallbacks, Google optional, and Try demo shop with no signup for judges.
- `/readiness` Twilio number readiness, updated checklist: status at a glance (ready in code, simulator only, sandbox only, owner step only, not started), env and config validation painted live from `GET /api/readiness/live`, webhook signature readiness, go live steps in order, provisioning, Conversation Relay, telephony debug panel, Verify, WhatsApp sender, payment settlement sandbox, judge test access, costs and card risks. No live number yet.
- `/proof` Proof: ASR methodology and results, synthetic noisy shop acoustic robustness table, isolation and idempotency architecture proof with evidence and limits, payment link fallback prepared not sent, payment settlement sandbox prepared not live, telephony debug panel, and the simulator latency waterfall. Machine readable at `GET /api/proof`.

Clean routes and `.html` routes both work on the Node server.

## Mama T rules (elite behaviours)

All six run in the same parser as the Twilio webhook, with demo buttons on the Order page:

1. **Truth grounded prices.** "I hear say jollof na 2000" is corrected calmly to the menu price, ₦3,500, and the menu price is what gets charged.
2. **Usual memory.** "Na my usual abeg" reads back the seeded demo regular order (2 jollof, 1 cold zobo, 6 demo visits) for a yes. A caller with no saved usual is never guessed.
3. **Bargaining floor.** Every item carries a private floor set by Mama T. A ₦6,000 offer on the ₦7,800 order counters at the ₦7,100 floor and never below. An offer inside the floor is accepted and the saving is spoken.
4. **Keep am reservation.** "Keep am for me, two wraps of amala with ewedu, I go come by 6pm" becomes a Reserved slip held till pickup plus 30 minutes grace.
5. **Out of stock pivot.** Demo stock has beans porridge sold out and amala with ewedu at 3 left. ShopVoice offers fried plantain instead and waits for a yes. No silent swap.
6. **Owner daily report.** `GET /api/report` and the report panel speak the day in one breath: confirmed money, callbacks, reservations waiting, top item, sold out and low stock. Seeded demo day orders are labelled.

## Run it

```bash
npm start
# http://localhost:4173
npm test
```

Verified counts: the homepage hero shows the real test count and menu size, baked into the HTML and mirrored in `public/verified.json` with the verification date, so a static host with no API and no script never shows a misleading zero. Regenerate both after changing tests or the menu with `npm run verify:counts`, which runs the full suite, refuses to publish a failing or zero count, and patches the baked numbers. The homepage Proof of Functionality section states the three states plainly: implemented and tested (order flow, confirmation before cooking, menu pricing), demo and simulator (telephony simulator, synthetic ASR), and not yet (live Twilio number end to end, real WhatsApp code).

The dashboard includes one seeded demo order, labelled as seeded. The **Simulate call** button and example phrases run the same order parser as the phone webhook. They are not presented as live calls.

## Deploy (GitHub ready)

The server is plain Node with no dependencies. It reads `PORT` from the environment and falls back to 4173, so it runs as-is on Render, Railway, Fly, or any host that runs `npm start`.

Render, using the included `render.yaml`:

1. Push this folder to GitHub.
2. In Render, choose New, then Blueprint, and pick the repo. The blueprint creates a free web service named `shopvoice` with `npm start` and a `/health` health check.
3. Wait for the deploy, then open the service URL and check `/health` returns `{"ok":true,...}`.

Any other host: set the start command to `npm start` (a `Procfile` with `web: npm start` is included) and let the host set `PORT`.

Current split deploy: Vercel serves the pages at `https://shopvoice-twilio.vercel.app`, Fly runs this Node API at `https://shopvoice-twilio.fly.dev`. Browser code on Vercel calls the Fly API directly with `credentials: "include"`, Fly answers credentialed CORS preflights for ShopVoice Vercel origins only (production and previews, exact origin plus `Access-Control-Allow-Credentials: true`, including order confirm), and `vercel.json` also rewrites `/api/*`, `/health` and `/twilio/*` to Fly as a backup path. If Fly cannot be reached, the order, counter and report pages switch to a clearly labelled demo fallback in the browser. Demo fallback orders are sample slips only and are not sent to a real kitchen. Extra browser origins can be allowed with `CORS_ORIGINS` on the API host.

## Twilio setup

Point a Twilio voice number webhook to:

```text
POST https://shopvoice-twilio.fly.dev/twilio/voice
```

The handler gathers speech, sends the transcript to `/twilio/order`, reads the priced order back, then uses `/twilio/confirm` for a spoken yes or no, or keypad 1 or 2. Point the number status callback at `POST /twilio/status` on the same host, so a dropped call closes its slip instead of leaving it hanging.

Live call quality handling:

- Barge in is on, so the caller can interrupt the readback instead of waiting for it to finish.
- Confirmation accepts yes, no, keypad 1, keypad 2, pause, cancel, and corrections such as "Wait, add one zobo" or "No be two, na three".
- A correction revises the same order slip and asks for a fresh confirmation. The kitchen never sees the old total as confirmed.
- Silence or unclear confirmation reprompts once with the keypad fallback, then becomes Needs callback.
- Unclear first order speech, or very low speech confidence, reprompts once with an example before callback.
- Menu and Pidgin hints, a 6 second input timeout, 20 second max speech time, and empty result handling are set on every Gather.
- Enhanced phone call speech recognition is available only when `TWILIO_ENHANCED_SPEECH=true` is set, because Twilio may charge extra for it. It is off by default.

The `/monitor` page already runs the Conversation Relay event shape (setup, prompt, interrupt with utteranceUntilInterrupt, DTMF, streamed assistant turns) against a browser simulator transport, backed by `GET /api/monitor/session`, `POST /api/monitor/simulate` and a validating mock intake at `POST /api/monitor/relay-event`. Connecting a live number swaps that transport for the real Relay websocket. The brain, tools and floors stay the same.

### Twilio number readiness checklist

Full checklist: [docs/twilio-number-readiness.md](docs/twilio-number-readiness.md), also at `/readiness`. Summary:

- [ ] Confirm trial limits and promo balance in the console. Promo credit review is after 4 January 2027, promo credit expires 25 January 2027, deadline is 26 January 2027 at 02:00 WAT.
- [ ] Owner decides trial upgrade. Card and identity steps are the owner step only, never in chat or code. Set low balance alerts, auto recharge off unless the owner caps it.
- [ ] Buy one voice capable number, check country documents, rental and per minute prices in the console, point voice webhook to `POST https://shopvoice-twilio.fly.dev/twilio/voice`, add status callback, set env on the API host, run `npm run check:live` until blockers clear, then set `TWILIO_VALIDATE_SIGNATURE=true` so webhook signatures enforce.
- [ ] Conversation Relay first: TwiML Connect to a `wss://` websocket handling setup, prompt, interrupt, dtmf and error. Map called number to shop tenant server side. Keep Gather plus keypad as fallback. Media Streams only if raw audio control is truly needed.
- [ ] Verify service for sign in codes. WhatsApp sender registration plus approved template for receipts. Caller opt in recorded before any send.
- [ ] Judge access only after an outside phone completes the full loop. Publish number, WAT calling hours, example order and simulator fallback. Name international call charges plainly.
- [ ] No live number, live Relay or sent receipt claim until each is proven by a real call or a Twilio message SID.

## Honest limits, right now

- The Vercel pages and Fly API are live, but no live Twilio number has been tested end to end. The webhook path above is ready to point a number at. Nothing here claims a real call has come through.
- The counter screen opens with one seeded demo order, labelled Seeded demo. Simulated calls use the same parser as the webhook, but they are not live calls.
- WhatsApp receipt preview shows the exact prepared message, labelled Prepared, not sent. Send stays disabled with the reason until a Twilio WhatsApp sender is configured, the caller opted in, and an owner is signed in. No receipt is claimed sent without a Twilio message SID.
- Orders, call sessions and receipt dispatch attempt records live in memory. A restart clears them back to the seeded demo orders. A real shop deployment needs a database, a durable receipt outbox, and Twilio signature validation on every webhook before a CallSid or caller number is trusted.
- Usual memory, stock levels and bargain floors are seeded demo data in code. A real shop sets them from its own menu and customer consent records.
- Conversation Relay transport is not connected to a live number yet. The monitor is a labelled simulator with real tool calls, not a live call recording. The telephony debug panel Call SID is simulated and its ASR confidence and per turn latency are simulator assumptions.
- Payment settlement is a sandbox only. A sandbox webhook can mark a confirmed slip PAID in sandbox only, not live money. No payment provider, checkout, card or bank is connected.
- Noisy shop numbers are synthetic. SNR is a simulation parameter for transcript damage, not measured audio, and synthetic confidence is modelled, not Twilio output.
- Config checks prove presence and format only. Config ready for a test call is not live, and a configured number is not a verified number.

## Why this fits the rubric

- **Technological implementation:** Twilio voice webhook, speech and keypad confirmation, menu priced order extraction, callback handling, live counter screen.
- **Design:** one call, one confirmation, one ticket. Built around how customers actually talk.
- **Potential impact:** small food shops lose orders when the phone rings during service. This catches those calls without forcing customers to download an app.
- **Innovation:** Pidgin aware ordering for a specific shop, with correction handling and a callback path when the order is not clear.
- **Presentation:** open `/monitor` and the simulated call plays in the first seconds, transcript, tool calls, latency, barge in truncation and DTMF confirm on one screen, then the counter ticket loop.

Research notes and the remaining proof checklist are in [RESEARCH.md](RESEARCH.md). The demo script is in [DEMO.md](DEMO.md).

## WhatsApp receipt, prepared not sent

Every counter slip carries a WhatsApp receipt preview with the exact message that would be sent, a Prepared, not sent label, the opt in note, the external dispatch state with attempt count, and a disabled send button with the reason. Dispatch itself is externalized in `src/receipt-dispatch.js`, behind an injectable transport, separate from the HTTP server and tenant guard. Concurrent owner presses for the same exact receipt coalesce into one dispatch, a repeat press after Twilio accepts returns the recorded message SID and dispatches nothing, and transport failure or a provider reply with no message SID stays Prepared, not sent, with retry allowed. The idempotency key is a hash of tenant, order and exact message. It never carries the caller number or any secret. Limit: the in flight guard and attempt record are in memory, so production needs a durable outbox row keyed by that idempotency key before dispatch. Sending needs all of: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_WHATSAPP_FROM` in `whatsapp:+234...` form on the API host, a recorded caller opt in with a real caller number, a confirmed order, and an owner session pressing send on `POST /api/orders/:id/receipt/send`. Outside the 24 hour WhatsApp window, set `TWILIO_WHATSAPP_CONTENT_SID` to an approved template and the exact receipt text goes as its first variable. Masked demo numbers are never messaged.

## Tenant guard

Counter, Report and Monitor pages and their APIs require a server issued session. `GET /api/orders`, `GET /api/report` and the monitor APIs are tenant scoped. Working a slip and sending a receipt need an owner session for that tenant. The demo shop reads the labelled demo tenant only, read only, and cannot work slips or send receipts. Unauthenticated visitors get a clear sign in or demo path. Each phone or Google sign in maps to its own shop tenant from the verified identity. There is no shared owner code and no universal OTP. Caller simulation on the Order page stays open for judges and lands in the demo tenant unless a session is attached. Isolation is proven end to end in `test/tenant-isolation.test.js`: two owners land in different tenants, and owner B, the demo tenant and unauthenticated visitors cannot list, report, monitor, confirm, work or receipt owner A slip, even knowing its id. Real caller numbers are masked on slips and never leave the server in order payloads. Slip retention is capped per tenant, so one busy shop cannot push another shop slips out of memory.

## ASR phonetic handling and synthetic benchmark

Speech recognition mishearings for Nigerian dish names map back to menu words before pricing: a mala with ewe do, swallow with e go see, e forero, tu joloff, cold zo bo, do do, raps of amala, and close variants. Pidgin quantities wan, tu and tri count, and spoken press one or press two resolve like DTMF 1 and 2. Unknown or ambiguous speech, like plain rice or swallow with no soup named, is not guessed. It asks for clarification or becomes a callback, and prices always come from the menu, never from the caller. Menu wording rule everywhere, voice, slip and receipt: swallow with efo riro is never counted as one efo riro, and amala is counted in wraps.

Synthetic Nigerian ASR benchmark: 24 hand written mishearing lines, labelled synthetic, not live Twilio calls and not real caller recordings. Word error rate is 60.8% raw and 6.3% after menu aware normalization, with exact menu items and totals on 24 of 24 lines and 5 of 5 ambiguous controls correctly unpriced. Reproduce with `npm run benchmark:asr` or `GET /api/asr/benchmark`. Method, breakdown and limits are in [docs/asr-benchmark.md](docs/asr-benchmark.md). A real WER claim still needs consented recordings from real Nigerian callers through the actual Twilio speech path.

## Call drop and webhook retry idempotency

One call session per CallSid in `src/call-session.js`. A retried order webhook returns the same readback for the same slip and creates nothing. A retried correction, yes, no or cancel returns the recorded outcome without applying the change twice, so an add correction can never add twice. A terminal status callback to `POST /twilio/status` closes the call: an unconfirmed slip becomes Needs callback, a confirmed slip stays with the kitchen, a cancelled slip stays cancelled, and duplicate status callbacks change nothing. Late confirmation after a drop cannot resurrect the slip. Sessions are retained in memory for 24 hours. Proven with synthetic webhook payloads in `test/call-drop.test.js`, not with a real call, because no live Twilio number exists yet.

## Noisy shop acoustic robustness, synthetic

Mama T shop is not quiet, so the parser is benchmarked under modelled noise, labelled synthetic everywhere it appears. Generator hum, market chatter and traffic and horns at +15, +10, +5, 0 and -5 dB SNR damage the same 24 synthetic reference lines through a seeded corruption model, five draws per cell, 1,800 trials, scored by the real parser and menu aware normalizer. No audio was recorded, mixed or played, and no speech engine ran. SNR sets corruption severity and the modelled ASR confidence centre.

Headline shape, synthetic: exactness runs from 91.7% under generator hum at +15 dB to 24.2% under market chatter at -5 dB. At busy shop level, +5 dB, exact is 70% generator, 60.8% traffic, 47.5% market. Market chatter is the only profile that prices wrong extras, because the noise is also words. Generator hum and traffic lose items instead, landing in partial or unpriced. At -5 dB, clarification reprompt comes first in 85.8% to 94.2% of trials, which is the intended behaviour: a callback slip beats a guessed order. Fallback is the live webhook policy: confidence below 0.35 or an unpriced order reprompts once with an example, a second unclear turn becomes Needs callback, a partial or wrong parse is caught at the readback for correction or a no, and nothing cooks without a yes or press 1. Menu rules hold inside the noise: swallow with efo riro is never counted as one efo riro, amala is counted in wraps. Full table, profiles, worked examples and limits are in [docs/noise-benchmark.md](docs/noise-benchmark.md) and on the `/proof#noise` page. Reproduce with `npm run benchmark:noise` or `GET /api/asr/noise-benchmark`. A real acoustic claim still needs consented recordings from real callers in a noisy shop through the actual Twilio speech path.

## Live number readiness: config validation and signature

No live Twilio number is provisioned or verified yet. What can be checked today is checked today, by the same code three ways: `GET /api/readiness/live`, `npm run check:live` on the API host, and the live report painted on the `/readiness` page. Checks read presence and format only for the voice number, account SID, auth token, webhook base URL, signature mode, enhanced speech with its surcharge warning, Verify service, WhatsApp sender and template, demo mode which must be off for a live shop, CORS origins with wildcards refused, payment link template, Firebase Google config and port. Each item reports ready, warning, invalid or owner step, with the fix. No secret value is ever returned or printed, and a configured number is masked to its last four digits. `npm run check:live -- --strict` exits with a failure code while go live blockers remain.

Webhook signature validation is implemented in `src/twilio-signature.js` with no dependency: HMAC-SHA1 over the exact webhook URL plus sorted POST parameter names and values, base64, constant time compare. Enforcement is one env flag, on purpose. While no live number exists, unsigned synthetic payloads are accepted. Set `TWILIO_VALIDATE_SIGNATURE=true` with `TWILIO_AUTH_TOKEN` on the API host and every `POST /twilio/*` webhook must carry a valid `X-Twilio-Signature` or it gets 403 before any slip or caller number is trusted. Set `TWILIO_WEBHOOK_BASE_URL` to the exact console origin, because the signed URL must match character for character. Go live steps in order, from trial check and owner upgrade through number purchase, env, signature enforcement, outside phone test, failure paths and judge publication, are in [docs/twilio-number-readiness.md](docs/twilio-number-readiness.md) section 11 and on the `/readiness` page. Config ready for a test call is still not live.

## Licence

MIT

## Sign in, built for locals

Advice checked against how local shops actually work: WhatsApp is where customers already chat the shop, so the sign in code goes to WhatsApp first. No password to forget, no email maze.

1. **WhatsApp code** is the main road. Enter the shop number the way people type it, `0803 123 2214`, and a six digit code arrives on WhatsApp. It expires in 5 minutes, three tries maximum.
2. **SMS fallback** when WhatsApp is quiet or data is down. Same code, same expiry.
3. **Call fallback** when text is not landing. ShopVoice calls and reads the code aloud, which also suits owners who would rather listen than read.
4. **Google is optional**, for owners who already use it. It uses the existing Firebase project and switches on only when the Firebase web config env vars below are set on the API host. It is never the only road.
5. **Try demo shop** needs no signup at all. Judges land straight in Mama T Kitchen, seeded demo labelled, nothing saved.

Code delivery uses Twilio Verify when `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_VERIFY_SERVICE_SID` are set, with channel `whatsapp`, `sms` or `call`. Without those, the server says plainly that no code was sent and points to the demo shop. `AUTH_DEMO_MODE=true` shows the code on screen for local testing only and labels it demo mode.

### Firebase Google sign in setup, no secrets in code

ShopVoice reuses the existing Firebase project. The browser gets only the public Firebase web config from `GET /api/auth/firebase-config`, signs in with Firebase Google popup or redirect fallback, then posts the Firebase ID token to `POST /api/auth/google`. The server verifies RS256 signature against Google securetoken certificates, project audience and issuer, expiry, verified email, and `google.com` provider before creating a ShopVoice session. No service account key, client secret, or private key is used or stored.

Set these on Fly, and on Vercel too if the config endpoint is ever served there, copying values from the existing Declutter Firebase web app config. Do not commit values:

```text
FIREBASE_PROJECT_ID
FIREBASE_API_KEY
FIREBASE_AUTH_DOMAIN
FIREBASE_APP_ID
FIREBASE_MESSAGING_SENDER_ID
FIREBASE_STORAGE_BUCKET
```

`VITE_FIREBASE_*` names are also accepted. In Firebase Console, Authentication, Sign in method, enable Google. In Authentication, Settings, Authorized domains, add `shopvoice-twilio.vercel.app`, `shopvoice-twilio.fly.dev`, and `localhost` for local testing. WhatsApp code remains the main road and demo shop needs no signup if Firebase is not configured.

## Proof page, payment link fallback and latency waterfall

`/proof` gathers the checks a judge can verify without trusting a claim, and `GET /api/proof` returns the same manifest as JSON with honest flags: no live Twilio number, no live Conversation Relay, no receipt sent, no payment link sent, no live payment settlement, sandbox PAID is not live money, telephony debug is simulator, latency not measured live, ASR synthetic.

1. **ASR methodology and results.** Corpus, WER definition, raw versus normalized passes, parse exactness scored separately, five negative controls, worked examples, and what the benchmark does not prove. Numbers match `docs/asr-benchmark.md` and `GET /api/asr/benchmark`.
2. **Isolation and idempotency architecture proof.** Each claim names its mechanism, the test file that proves it, and the limit that still applies: tenant scoping, CallSid webhook retry replay, call drop closure, receipt dispatch at most once, payload stripping and per tenant retention, payment link prepared only.
3. **Payment link fallback, prepared not sent.** A voice call never collects card details. After confirmation the exact payment message is prepared in `src/payment-link.js` with the total in naira and kobo, and every counter slip shows it. No payment provider is configured, so there is no real link, only a labelled placeholder, send stays disabled with the reasons shown, and the fallback is pay at the counter quoting the order number. Setting `SHOPVOICE_PAYMENT_LINK_TEMPLATE` to an https URL containing `{orderId}` (optionally `{amountKobo}` and `{totalNaira}`) fills the preview link only. Plain http, embedded credentials, unknown placeholders and shared links without an order id are refused. Even with a template the state stays Prepared, not sent until dispatch exists, the caller opted in, and the provider confirms the link for that order and amount.
4. **Latency waterfall.** `src/latency-waterfall.js` turns the monitor session into one bar per timed stage, placed where it falls in the 6.1 second simulated call, with design budgets beside simulator values. Stage timings are assumptions, not measured live call latency. After a real call, measured stage times replace them with the sample size stated.

## Telephony debug panel, simulator

The monitor ends with a telephony debug panel in `src/telephony-debug.js`, also at `GET /api/monitor/telephony-debug` with a shop session and inside `GET /api/proof`. It shows the fields the first live call must prove: Call SID `CA-simulated-shopvoice-001` labelled simulated, direction, status, masked simulated caller, ASR confidence per caller turn with the reprompt policy (below 35% reprompt once, then Needs callback), and latency per turn with its label. Confidence and latency are simulator assumptions derived from the monitor events, not measured on a live call. On the first real call, Twilio values replace them one for one, the sample size is stated, and only then does the simulator label come off.

## Payment settlement sandbox, prepared not live

Settlement is prepared in `src/payment-settlement.js`, separate from the payment link message. A confirmed order gets a sandbox reference hashed from tenant, order and amount, shown on every counter slip. Simulate sandbox webhook posts a simulated `payment.success` event to `POST /api/payment/sandbox/webhook`, session guarded and tenant scoped, and the slip reads PAID in sandbox only, not live money. The sandbox refuses payloads claiming live, settles only on an exact reference, amount in kobo and currency match, replays duplicates without settling twice, records failures, and settles nothing on a mismatch or unknown reference. No payment provider, checkout, card or bank is connected, and the sandbox verifies no signature because it holds no provider secret. Live settlement needs provider test mode, a signature verified webhook endpoint, durable reconciliation, one test payment proven end to end, and owner KYC before live keys.

## Super counter rules
Modifier guard, exact split bill, missed call callback queue and kitchen ETA range. Nigerian menu only. No live Twilio number is claimed. Hero stays: Mama T is cooking. The phone keeps ringing.

## Menu button X state, 2026-12-23
The mobile menu button on all nine pages now shows hamburger lines when the menu is closed and a clear X when it is open, in the same button and svg box so nothing shifts. The icon is keyed off aria-expanded, which setMenu updates on every open and close path (button tap, link tap, Escape, resize to desktop), and the label flips between Open menu and Close menu. Verified counts regenerated with npm run verify:counts: 126 of 126 tests passing, 9 menu items. Phone proof in screenshots/menu-x-open-390.png. Not deployed.

## Super feature cycle, 23 Dec 2026

Allergy guard, group order merger and missed call value added, served at POST /api/cycle. Seeded demo, no live number claimed. See RESEARCH-CYCLE-2026-12-23.md for rubric, competitors, honest limits and writeup notes.
