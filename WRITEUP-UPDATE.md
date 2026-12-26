# ShopVoice writeup update, 26 Dec 2026

Paste ready update for the submitted Twilio writeup. Keep the numbers exactly as written here.

## Signature mechanism: A Correction Resets The Yes

Most voice ordering treats a correction as a note. ShopVoice treats it as a reset. Two jollof and one cold zobo read back at 7,800 naira. The caller corrects: no be two, na three jollof. The first yes is void, the ticket stays held, the new total of 11,300 naira is read back fresh, and nothing reaches the kitchen until the caller confirms the new readback with Press 1 or Yes. The first screen shows the solid phone and ticket slabs moving through the same four states: held, yes void, held for the new confirmation, released.

## Allergy cycle hard rules

Allergen hard stop: an allergy mention holds the ticket, the kitchen flag rides on the slip, and no allergen free promise is ever made on a call. Substitution resets the yes: swap a dish for safety and the old confirmation dies, same as a correction, so the new dish and new total need a fresh Press 1 or Yes. Kitchen ticket flags: the allergen, the flag and the held state print on the counter ticket before any cooking starts. Try it in the cycle demo with a groundnut allergy phrase.

## Demo that works even when the API cannot answer

The cycle demo now calls the API through the split deploy aware client, and if the API cannot answer, the same allergy hard rules, group merge and missed value compute in the browser from the real menu prices, clearly labelled static demo fallback. The order flow already falls back the same labelled way. Nothing in fallback is sent to a real kitchen, and seeded slips stay labelled as sample data.

## Proof numbers, truthful

130 of 130 tests passing, verified 23 Dec 2026. 9 menu items at real Mama T prices. Demo order read back at 7,800 naira, corrected order at 11,300 naira, a difference of exactly one jollof at 3,500 naira. Roadmap: claim a Twilio number on the trial account, point its voice webhook at this exact flow, then run the same four turns from a real phone.

## Latest improvements

Premium 3D first screen: solid phone slab with live waveform and Press 1 key, solid ticket slab with held, yes void and released stamps synced to the signature flow below, pointer tilt, pause off screen, static fallback for reduced motion, data saver and low power devices. Allergy hard rules and the static cycle fallback above. No horizontal overflow at 390px or desktop, theme switch before the burger, dark mode readable, hero copy and layout preserved.

## Demo scenes, PC narration

Scene 1, first screen: "Mama T is cooking. The phone keeps ringing. Every order heard, every total confirmed."
Scene 2, correction flow: "Two jollof, 7,800 naira, held for confirmation. No be two, na three. The first yes is void."
Scene 3, release: "New readback, 11,300 naira. Press 1 received. Only now does the kitchen see the ticket."
Scene 4, allergy cycle: "Groundnut allergy heard. Hard stop. Kitchen flag on the ticket, no allergen free promise, and any substitution resets the yes."
Scene 5, proof: "130 of 130 tests, 9 menu items, real prices. Roadmap: the same flow on a live Twilio number."
Record in PC mode, real scrolling, narration highlighted on the exact screen shown.
