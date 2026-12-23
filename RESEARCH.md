# ShopVoice research notes

Checked 23 December 2026. This is a working note, not a claim that ShopVoice has won anything.

## What the Twilio rubric rewards

The Twilio Voice AI Hackathon asks for a real time voice agent built with Conversation Relay or Agent Connect, or Media Streams or Elastic SIP Trunking. Judges score technological implementation, design, potential impact, innovation, and presentation. The demo video must be under three minutes, with a live call working in the first 10 to 15 seconds. Judges also need a phone number or hosted trigger they can test.

Source: https://twilio.devpost.com/

What this means for ShopVoice:

- The first screen and first 15 seconds must show a call becoming a priced order.
- A dashboard alone is not enough. The call has to complete real work.
- The judge path must be obvious: call, speak, hear the total, see the order, move it through the kitchen.
- Anything not live must be labelled as next work. No borrowed claims.

## Winner patterns worth copying

### Close the loop

A 2026 review of 180 winning Devpost projects found that business, commerce, and finance winners were common, and that the demo needs to produce something visible in one run. Agents were also common, so calling something an agent is not the differentiator. The visible outcome is.

Source: https://starwish.ing/blog/hackathon-ideas

Applied here: a spoken order becomes a priced kitchen ticket, the caller confirms it, and staff can move it from New to Cooking to Ready. That is one complete loop a judge can follow without explanation.

### Keep one case from start to finish

HomeNest CareBridge placed third in the AWS Communication Developer Services Partner Hackathon. Its writeup stresses keeping the text and call on one case so the customer does not start again, putting limits in tools rather than only in a prompt, and recording an action before it goes out.

Source: https://daventa.co/blog/homenest-carebridge-aws-cds-hackathon-3rd-2026/

Applied here:

- The transcript, parsed items, total, caller confirmation, and kitchen status stay on one order record.
- Prices come from the menu in code. The voice layer cannot invent a price.
- Unclear speech becomes Needs callback instead of a guessed order.
- A caller who says the summary is wrong is routed to callback instead of the kitchen.

### Design for turn taking

Voice guidance consistently points to the same failure: dead air. Delays over one second feel slow, and longer pauses break the conversation. Conversation Relay is preferred over repeated Gather round trips for a natural back and forth, with interruption handling and streamed replies.

Sources:

- https://octacer.com/blogs/reduce-twilio-voice-api-latency
- https://www.samueleddy.com/work/voice-ai-conversation-relay-elevenlabs

Applied here, honestly:

- The current build still uses Twilio Gather. It now asks for a short yes or no confirmation and accepts keypad fallback, which is safer for order accuracy.
- Conversation Relay remains the next technical step once the Twilio number and public deployment are ready. It should not be claimed in the submission until a real call has been tested end to end.
- The spoken replies stay short. The caller hears items and total, not a long speech.

## Changes made from this research

1. Caller confirmation loop by voice or keypad.
2. Correction handling for phrases such as "no be two, na three jollof".
3. Duplicate items are combined instead of dropped.
4. Kitchen status actions: New, Cooking, Ready, Needs callback.
5. Receipt text preview on each order, ready for a later SMS or WhatsApp send.
6. Dashboard proof now shows captured value, confirmed orders, and callback count from the actual order list.
7. Caller text is escaped before it reaches the dashboard.
8. Example phrases can be tried without pretending they are live calls.

## Still to prove before submission

- A real Twilio number answering on a public deployment.
- Conversation Relay or another allowed Twilio voice stack working on that number, if Gather is not enough for the final technical story.
- A judge test path that works without private login details.
- A recorded backup demo with the live call in the first 15 seconds.
- Public GitHub repository with the licence visible at the top.
- Screenshots from the final deployed build, checked on phone and desktop.

## Super build research, 2026-12-23
- Restaurant voice AI comparisons stress full orders with modifiers into POS, missed call recovery, language fit and accuracy on the actual menu: https://www.masalavoice.com/best-ai-phone-answering-for-restaurants
- Kea and landscape coverage stress modifier accuracy, latency, concurrent calls and missed call revenue: https://kea.ai/resources/best-ai-phone-system-restaurants-2026 and https://aiphoneordering.com/t/restaurant-voice-ai-landscape
- ShopVoice response, original for Mama T Kitchen: modifier guard read back with no invented price, exact split bill shares, missed call callback queue with script, kitchen ETA range with keep am offer when loaded. Nigerian menu only as in src/orders.js. No live Twilio number is claimed.
