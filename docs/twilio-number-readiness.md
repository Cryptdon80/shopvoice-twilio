# Twilio number readiness

Status today: no live Twilio number is provisioned or verified for ShopVoice. Nothing in the app, README or demo script should claim one. The voice webhook, Conversation Relay shaped monitor simulator with telephony debug panel, WhatsApp receipt preview, payment settlement sandbox and tenant guard are ready to connect. Updated checklist status: ready in code (webhook, parser, counter, tenant guard, signature validator, env config checks), simulator only (monitor, telephony debug, synthetic ASR, synthetic noisy shop benchmark), sandbox only (settlement to PAID in sandbox), owner step only (number purchase, card, KYC, provider keys), not started (live number, live Relay, sent receipt, live payment). This checklist is the path from here to a judge dialable number.

Key dates: Twilio promo credit review is after 4 January 2027. Promo credit expiry is 25 January 2027. Hackathon deadline is 26 January 2027 at 02:00 WAT. Spend promo credit before it expires, and finish live call testing well before the deadline, not on the last night.

## 1. Account and trial limits

- [ ] Confirm the Twilio account is the project account, with two factor sign in on.
- [ ] Check trial status, remaining trial balance and promo credit in the console. Record the numbers from the console, do not guess them.
- [ ] Know the trial limits before buying anything: trial accounts usually only call or message verified numbers, play a trial notice, and cannot use some sender types. A judge number that only works for verified callers is not judge ready.
- [ ] Decide the upgrade step with the account owner. Upgrading can require a payment card and identity checks. That step is the owner step only. Never put card details in chat, code or this repo.
- [ ] Set a low balance alert and turn off auto recharge unless the owner chooses it. A public demo number can attract test calls, and every minute is billed.

## 2. Number provisioning

- [ ] Search for a voice capable number with the capabilities needed: voice first, SMS if the same number will send codes or receipts. WhatsApp sender registration is a separate approval, see section 5.
- [ ] Check country rules before purchase. Some countries need address or identity documents for a local number, and a number from another country means judges dial internationally. Record the exact monthly rental and per minute inbound price shown in the console at purchase time.
- [ ] Buy one number only. Test it. Do not buy a second number to work around a webhook bug.
- [ ] Name the number clearly in the console, for example ShopVoice Mama T demo, so it is never confused with a personal line.
- [ ] Keep the number private until the end to end test in section 7 passes. Publish it only in the submission and judge instructions, with calling hours.

## 3. Voice webhook, current Gather path

The current production path is Twilio Gather speech plus DTMF:

- [ ] Point the number voice webhook to `POST https://shopvoice-twilio.fly.dev/twilio/voice`.
- [ ] Set the status callback to `POST https://shopvoice-twilio.fly.dev/twilio/status` before live testing. A terminal status closes the call session: unconfirmed slips become Needs callback, confirmed slips stay with the kitchen, duplicates change nothing. Call drop and webhook retry idempotency are already implemented per CallSid and proven with synthetic payloads. Live proof still needs a real dropped call.
- [ ] Confirm the Fly app is awake and `GET https://shopvoice-twilio.fly.dev/health` answers before the first test call.
- [ ] Keep enhanced speech off unless the owner accepts the extra charge: `TWILIO_ENHANCED_SPEECH=true` is the only switch, and it is off by default.
- [ ] Validate the Twilio request signature on every webhook before trusting caller numbers in production. The mock monitor relay intake is session guarded for the simulator only. A real Twilio webhook must use signature validation, not a browser session.
- [ ] Decide recording policy. Do not record calls by default. If recording is ever switched on, play a consent notice first and store recordings under the shop tenant only.

## 4. Conversation Relay or Media Streams

The monitor already emits Conversation Relay shaped events: setup, prompt, interrupt with utteranceUntilInterrupt, DTMF and streamed assistant tokens. Connecting a live number swaps the simulator transport for the real one. The menu brain, stock check, bargain floor and confirm tools stay the same.

- [ ] Choose Conversation Relay first. It gives speech to text, text to speech, barge in interrupts and DTMF in one websocket, which matches the monitor event shapes already tested.
- [ ] Add a TwiML endpoint that returns Connect with ConversationRelay, pointing at a `wss://` websocket on the API host. The websocket must handle setup, prompt, interrupt, dtmf, error and session end events, and stream text tokens back.
- [ ] Pass the shop tenant and call identifiers in the Relay setup parameters. Never trust a tenant id sent by a caller. Map the called number to its shop tenant server side.
- [ ] Keep the Gather path as fallback. If Relay or the model path fails, the caller still gets the deterministic parser, keypad confirm, or a callback slip. Nobody cooks a guess.
- [ ] Use Media Streams only if raw audio control is truly needed, for example a custom speech model. It means running speech recognition and synthesis yourself, with more latency and cost risk. It is not needed for the current demo.
- [ ] Test barge in on a real call: interrupt the total readback, correct the order, and confirm the dropped tail is never treated as heard.
- [ ] Measure real latency on the live call: time to first token, speech final delay, tool call time. Replace simulator latency labels with measured numbers only after that test.

## 5. Verify, WhatsApp and SMS

Sign in codes and receipts are separate Twilio products. Configuring one does not configure the other.

- [ ] Create a Twilio Verify service for sign in codes. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_VERIFY_SERVICE_SID` on the API host only. WhatsApp code stays the main road, SMS and voice call are fallbacks.
- [ ] Register a WhatsApp sender for receipts. This needs a WhatsApp Business account, display name approval and a sender number that is not already active on the WhatsApp consumer app. Approval can take time, so start it early.
- [ ] Set `TWILIO_WHATSAPP_FROM` in the form `whatsapp:+234...` on the API host, with the account SID and auth token. Until then every receipt stays labelled Prepared, not sent, and the send button stays disabled with the reason shown.
- [ ] Get an approved WhatsApp template for business initiated receipts outside the 24 hour customer window. Set `TWILIO_WHATSAPP_CONTENT_SID` when the template is approved. Inside an open opt in conversation the exact preview text is sent as the message body.
- [ ] Record caller opt in before any receipt send. The order must carry the real caller number and an opt in flag. Masked demo numbers are never messaged.
- [ ] Receipt dispatch is externalized behind an injectable transport with an idempotency key per tenant, order and exact message. Concurrent and repeat presses dispatch once, failure or a missing message SID stays Prepared, not sent. Before real shops rely on it, move the attempt record to a durable outbox so a crash between provider accept and local record can be reconciled.
- [ ] Test receipts only to the owner verified number first. Confirm the exact message, then test one opted in customer number. Never blast a contact list.
- [ ] SMS receipts need a messaging service or SMS capable number, sender registration where required, and the same opt in discipline. Do not claim SMS sending until a test message lands.

## 6. Tenant and data readiness

- [ ] Counter, report and monitor APIs require a server issued session. Demo reads the labelled demo tenant only and cannot work slips or send receipts.
- [ ] Each phone or Google sign in maps to its own shop tenant. There is no shared owner code and no universal OTP.
- [ ] Before real shops use this, move orders and sessions from memory to a database, keyed by tenant id, with backups. A restart currently clears orders back to seeded demo slips and ends sessions.
- [ ] Map each Twilio number to exactly one shop tenant server side. A call to Mama T number can only create slips in Mama T tenant.
- [ ] Keep secrets on the API host env only. Rotate the auth token if it is ever pasted anywhere public.

## 7. Judge test access

- [ ] End to end test from a phone that is not the owner phone: dial, order two jollof and one cold zobo, hear the 7,800 naira total, press 1, see the New slip on the counter, work it to Cooking and Ready as the signed in owner.
- [ ] Test the failure paths on the live number: say no, press 2, stay silent, correct the order mid readback, order beans while sold out and accept or refuse the plantain pivot.
- [ ] Publish judge instructions with the number in international format, calling hours in WAT, one example order line, and the simulator link as fallback.
- [ ] Say plainly if judges outside Nigeria will pay international call charges to reach the number. Offer the hosted simulator so nobody is blocked by call cost.
- [ ] Keep the number answering through judging. Check balance daily during the judging window. Promo credit expires 25 January 2027, before the 26 January 2027 02:00 WAT deadline, so confirm paid balance covers judging after expiry.
- [ ] Record the backup demo video with a real live call in the first seconds, labelled with the date it was recorded. Simulator footage must be labelled simulator.

## 8. Costs and card risks

- [ ] List every charge before upgrading: monthly number rental, inbound voice per minute, Conversation Relay or speech recognition and synthesis usage, Verify per verification, WhatsApp conversation or template message fees, SMS per segment, and any enhanced speech surcharge. Copy prices from the Twilio console or pricing page at decision time.
- [ ] Promo credit is not cash and expires 25 January 2027. Plan spend so testing finishes before expiry, and do not assume promo credit covers judging after that date.
- [ ] A card on file can be charged when trial or promo balance runs out, especially with auto recharge on. The owner sets the cap and alerts.
- [ ] A public number can receive spam or long test calls. Set call time limits in TwiML, monitor usage daily, and keep the callback path for unclear calls short.
- [ ] Release the number after the hackathon if it is not going into real shop use, so rental does not keep billing.

## 9. Telephony debug panel, simulator first

The monitor ends with a telephony debug panel, labelled simulator, backed by `src/telephony-debug.js` and `GET /api/monitor/telephony-debug` with a shop session. It shows a simulated Call SID (`CA-simulated-shopvoice-001`, marked simulated), direction, status, masked caller, ASR confidence per caller turn and latency per turn, derived from the same simulator events as the transcript and waterfall.

- [x] Panel fields and labels ready before the number, so the first live call has somewhere exact to land.
- [x] Confidence policy shown on the panel matches the webhook: below 0.35 reprompt once, then Needs callback. Between 0.35 and 0.65 the readback and keypad confirm carry the decision.
- [ ] On the first real call, capture the real CallSid, masked caller and called numbers, status transitions, ASR confidence per turn, time to first token, barge in cut time and tool times.
- [ ] Replace every simulator value with the Twilio value, state the sample size, and only then remove the simulator label.
- [ ] Keep debug data tenant scoped and behind Twilio signature validation in production. A CallSid from an unsigned request is not evidence.

## 10. Payment settlement sandbox, then live

Payment link fallback prepares the message. Settlement is prepared separately in `src/payment-settlement.js`: a confirmed order gets a sandbox reference hashed from tenant, order and amount, and `POST /api/payment/sandbox/webhook` can move it to PAID in sandbox only, not live money. The counter slip button Simulate sandbox webhook posts that simulated event. The endpoint is session guarded and tenant scoped, demo tenant included because no live money exists in the sandbox.

- [x] Sandbox rules enforced now: payload must declare sandbox, a live claim is refused, reference, amount in kobo and currency must match exactly, duplicates replay, mismatches and unknown references settle nothing, failure is recorded and a later correct success can settle.
- [ ] Owner opens a payment provider in test mode. Card, bank and KYC steps are the owner step only, never in chat or code.
- [ ] Build a separate live webhook endpoint with provider signature verification, stale replay rejection, durable settlement storage and reconciliation before any PAID mark.
- [ ] Prove one test payment end to end, check the refund path, reconcile daily against provider records, then enable live keys.
- [ ] Never count a sandbox PAID as revenue, a provider confirmation, or a reason to cook before the counter rule is met.

## Synthetic ASR benchmark

24 hand written Nigerian and Pidgin mishearing lines, labelled synthetic, not live Twilio calls and not real caller recordings. WER 60.8% raw, 6.3% after menu aware normalization, exact items and totals 24 of 24, ambiguous controls unpriced 5 of 5. Reproduce with `npm run benchmark:asr` or `GET /api/asr/benchmark`. Method and limits: [asr-benchmark.md](asr-benchmark.md). Replace it with consented real caller recordings through the live speech path before making any production WER claim.

Noisy shop extension, also synthetic: generator hum, market chatter and traffic at +15, +10, +5, 0 and -5 dB SNR, modelled transcript damage over the same 24 lines, five seeded draws per cell, 1,800 trials scored by the real parser and normalizer. Exactness runs from 91.7% under generator hum at +15 dB to 24.2% under market chatter at -5 dB, market chatter is the only profile that prices wrong extras, and at -5 dB clarification reprompt comes first in 85.8% to 94.2% of trials. No audio was recorded and no speech engine ran. Reproduce with `npm run benchmark:noise` or `GET /api/asr/noise-benchmark`. Method, table, fallback clarification behaviour and limits: [noise-benchmark.md](noise-benchmark.md). On the first live calls, compare real transcripts and Twilio confidence against that table and tune the 0.35 reprompt line before any acoustic claim.

## 11. Env and config validation, signature readiness, go live steps

Config for the live number can be checked today, before the number exists. Same code three ways: `GET /api/readiness/live`, `npm run check:live` on the API host, and inside `GET /api/proof` as `liveReadiness`. The readiness page paints the live report. Checks read presence and format only. No secret value is returned or printed, and a configured voice number is masked to its last four digits.

- [x] Checked now: `TWILIO_VOICE_NUMBER`, `TWILIO_ACCOUNT_SID` in AC plus 32 hex form, `TWILIO_AUTH_TOKEN` shape, `TWILIO_WEBHOOK_BASE_URL` as a bare https origin, `TWILIO_VALIDATE_SIGNATURE` mode, `TWILIO_ENHANCED_SPEECH` with its surcharge warning, `TWILIO_VERIFY_SERVICE_SID`, `TWILIO_WHATSAPP_FROM`, `TWILIO_WHATSAPP_CONTENT_SID`, `AUTH_DEMO_MODE` which is invalid for a live shop, `CORS_ORIGINS` with wildcards refused, `SHOPVOICE_PAYMENT_LINK_TEMPLATE`, Firebase Google config, and `PORT`. Each reports ready, warning, invalid or owner step, with the fix.
- [x] `npm run check:live -- --strict` exits with a failure code while go live blockers remain, so it can gate a deploy or a release checklist. `--json` prints the machine readable report.
- [ ] Format is not ownership. A well formed SID can belong to the wrong account, a configured number can be unpurchased, and WhatsApp sender or template approval lives in the Twilio console. Config ready for a test call is not live.

Webhook signature readiness:

- [x] Validator implemented in `src/twilio-signature.js` with no dependency: HMAC-SHA1 over the exact webhook URL plus sorted POST parameter names and values, base64, constant time compare against the `X-Twilio-Signature` header. Tested against an independent recomputation, tampered payloads, and the full server path.
- [x] Enforcement is one env flag, on purpose. With no live number, synthetic payloads carry no signature and are accepted. Set `TWILIO_VALIDATE_SIGNATURE=true` with `TWILIO_AUTH_TOKEN` set and every `POST /twilio/*` webhook must carry a valid signature or it gets 403 before any slip, call session or caller number is trusted. GET webhooks are refused while enforced, because ShopVoice webhooks are configured POST in the console.
- [ ] Modes: off with no token, ready not enforced with a token but no flag, enforced with both, misconfigured when the flag is set without a token or to anything but true or false. Anything but enforced blocks go live, and the config check says so.
- [ ] Set `TWILIO_WEBHOOK_BASE_URL` to the exact https origin in the console. The signed URL must match character for character. If the first real call gets 403, the console URL and the base URL differ. Fix that before touching anything else.

Go live steps, in order. The machine readable list is `goLiveSteps` in the readiness report:

1. Owner checks trial status, promo balance and limits in the console. A trial number that only reaches verified callers is not judge ready.
2. Owner decides the upgrade. Card and identity steps are the owner step only. Low balance alert on, auto recharge off unless the owner caps it.
3. Owner buys one voice capable number, checks country documents, rental and per minute prices in the console, records them, names the number clearly.
4. Point the voice webhook to `POST /twilio/voice` and the status callback to `POST /twilio/status` on the API host. Confirm `GET /health` answers first.
5. Set env on the API host only: `TWILIO_VOICE_NUMBER`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WEBHOOK_BASE_URL`. Run `npm run check:live` and clear every invalid and owner step item.
6. Set `TWILIO_VALIDATE_SIGNATURE=true`, place a test call, confirm a valid signature passes and an unsigned request gets 403.
7. Test from a phone that is not the owner phone: two jollof and one cold zobo, 7,800 naira total, press 1, New slip, then Cooking and Ready as the signed in owner.
8. Test the failure paths on the live number: no, press 2, silence, mid readback correction, sold out beans pivot, dropped call before confirming.
9. Capture the first real call in the telephony debug panel, replace simulator values, state the sample size, then remove the simulator label.
10. Only then publish judge instructions with calling hours in WAT, an example order, the simulator fallback, and plain wording on international call charges.
11. Check balance daily through judging. Promo credit expires 25 January 2027, before the deadline. Release the number after the hackathon if it is not going into real shop use.

## Honest claim rules

- No live number claim until a real call from an outside phone completes the full order loop.
- No Conversation Relay live claim until a real Relay websocket session completes a call. The monitor is a labelled simulator until then.
- No sent receipt claim until Twilio returns a message SID for that exact receipt. Prepared, not sent is the label before that.
- No judge ready claim while trial limits block unverified callers.
- No production WER claim from the synthetic benchmark. Synthetic stays labelled synthetic everywhere it appears.
- No live telephony claim from the debug panel. Simulated Call SID, ASR confidence and per turn latency stay labelled simulator until a real call replaces them.
- No paid claim from the settlement sandbox. PAID in sandbox only is not live money and not revenue.
- No live claim from config checks. Ready for a test call is not live, a configured number is not a verified number, and signature enforcement proves requests came from Twilio, not that a call completed.
- No acoustic claim from the noise benchmark. Synthetic SNR is a simulation parameter until consented noisy shop recordings run through the live speech path.
