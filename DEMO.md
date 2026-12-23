# Demo script, 75 seconds

**0:00 Problem.** "Mama T sells food in Lagos. At lunch, she is cooking, serving and answering the phone. Every missed call is a lost order."

**0:10 Live call.** Dial the Twilio number on speaker. ShopVoice: "Welcome to Mama T Kitchen. Wetin you wan order today?" Caller: "Abeg, two jollof and one cold zobo."

**0:25 Confirmation.** ShopVoice reads back two jollof, one cold zobo, and the ₦7,800 total. Caller says yes. Cut to the counter screen. The ticket is already there, marked New.

**0:40 Kitchen loop.** Tap Start cooking, then Mark ready. "The call did not end as a transcript. It became work the kitchen can finish."

**0:52 Safety.** Show the correction example, "No be two, na three jollof", or an unclear order becoming Needs callback. "If ShopVoice is not sure, it does not guess. The shop calls back."

**1:03 Impact.** "No app for customers to download. They just call, the way they already do. Mama T stops losing lunch orders to a ringing phone."

**1:12 Close.** "ShopVoice. The shop phone that never misses an order."

Backup: recorded live call plus the Simulate call button if venue Wi-Fi or Twilio trial limits fail. Label the simulation clearly if it is used. Judge shortcut: open `/monitor`, the call auto plays with transcript, tool calls, time to first token, barge in truncation and press 1 confirm, all labelled simulator.

# Judge questions

- Wrong order? It reads items and total back before the kitchen acts. No, keypad 2, or unclear speech becomes Needs callback.
- Why Pidgin? Because that is how the target customers order. English works too.
- Who pays? Shops pay per answered order or per line once call volume proves value.
- What is real today? Twilio webhook, speech gather, confirmation, parser, menu pricing, callback handling, and the counter screen.
- What is not claimed yet? A live Conversation Relay number and sent SMS or WhatsApp receipts. The `/monitor` page is a labelled Relay simulator with real tool calls (menu price, stock, bargain floor, confirm), barge in truncation, latency bars and DTMF 1. Receipt text is prepared, sending is next.
- What happens when the API is down? The demo has a recorded call and a labelled simulation. A production shop line would need a human fallback number.
