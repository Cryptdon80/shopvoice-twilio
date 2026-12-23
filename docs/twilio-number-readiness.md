# Twilio number readiness

Status today: no live Twilio number is provisioned or verified for ShopVoice. Nothing in the app, README or demo script should claim one. The voice webhook, Conversation Relay shaped monitor simulator, WhatsApp receipt preview and tenant guard are ready to connect. This checklist is the path from here to a judge dialable number.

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

## Synthetic ASR benchmark

24 hand written Nigerian and Pidgin mishearing lines, labelled synthetic, not live Twilio calls and not real caller recordings. WER 60.8% raw, 6.3% after menu aware normalization, exact items and totals 24 of 24, ambiguous controls unpriced 5 of 5. Reproduce with `npm run benchmark:asr` or `GET /api/asr/benchmark`. Method and limits: [asr-benchmark.md](asr-benchmark.md). Replace it with consented real caller recordings through the live speech path before making any production WER claim.

## Honest claim rules

- No live number claim until a real call from an outside phone completes the full order loop.
- No Conversation Relay live claim until a real Relay websocket session completes a call. The monitor is a labelled simulator until then.
- No sent receipt claim until Twilio returns a message SID for that exact receipt. Prepared, not sent is the label before that.
- No judge ready claim while trial limits block unverified callers.
- No production WER claim from the synthetic benchmark. Synthetic stays labelled synthetic everywhere it appears.
