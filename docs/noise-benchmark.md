# Noisy shop acoustic robustness, SYNTHETIC

Synthetic noisy shop benchmark. Modelled transcript damage at labelled SNR levels, not recorded audio, not live Twilio calls and not real caller recordings.

Mama T shop is not quiet. A generator hums, the market talks over the caller, traffic and horns pass the door. This benchmark models what those conditions do to the transcript ShopVoice receives, then scores the real parser and menu aware ASR normalizer on the damaged text. No live Twilio number is provisioned or verified yet, and nothing here is a production speech recognition result.

Reproduce it with `npm run benchmark:noise` or `GET /api/asr/noise-benchmark`. The summary also rides inside `GET /api/proof` as `noiseBenchmark`, and the proof page shows the table at `/proof#noise`.

## Method, stated plainly

- No audio was recorded, mixed or played. No speech engine ran. Each SNR level is a simulation parameter that sets how aggressively a seeded corruption model damages the written order line.
- Corpus: the same 24 synthetic Nigerian and Pidgin reference lines as [asr-benchmark.md](asr-benchmark.md), with exact expected menu items and menu totals. Menu wording rule inside the corpus: swallow with efo riro is never counted as one efo riro, and amala is counted in wraps.
- Three noise profiles, five SNR levels (+15, +10, +5, 0, -5 dB), five seeded draws per cell: 24 x 3 x 5 x 5 = 1,800 synthetic trials. The seed is fixed, so the table is reproducible and a regression shows up as a changed number.
- Synthetic ASR confidence per trial is modelled from the SNR, the profile and the damage count. It is not Twilio Confidence output.
- Outcomes: exact means exact menu items and the menu total follows. Partial means everything priced was really ordered, just not all of it, for example a dropped quantity defaulting to one or a truncated tail losing the second item. Wrong means something priced that was not ordered at that quantity, for example a swapped quantity or an inserted background dish. Unpriced means nothing on the menu matched.
- Normalized WER scores the damaged transcript after the same menu aware phonetic fixes the parser uses, plus Pidgin quantity mapping, against the reference. Prices always come from the menu, never from the caller.

## Noise profiles

### Generator hum

Steady low frequency hum from a running generator near the shop. Continuous, so it masks unstressed words and vowel detail all through the sentence.

- Function words drop: with, and, of, cold, plus.
- Dish names bend phonetically: a mala with ewe do, swallow with e forero, cold zo bo. The normalizer repairs most of these.
- Quantity words bend or drop: tu, wan, tree, or gone. A dropped quantity defaults to one and must be caught at readback.
- At low SNR a dish word garbles past repair, for example sobo or goose, and that item is lost.

### Market chatter

Competing speech from other customers and traders. The hardest profile for a parser, because the noise is also words, sometimes food words.

- Background fragments insert into the transcript: oya, madam, how much, come buy.
- A neighbour quantity can replace the caller quantity: two heard as three.
- The tail of the order truncates when another voice cuts across it.
- At low SNR a background dish mention can insert, for example one cold zobo. That prices a wrong extra item, so the readback and caller correction are the safety net, never silent cooking.

### Traffic and horns

Passing vehicles, horns and okada noise at the shop door. Transient bursts, quiet between them, so damage arrives in spans.

- A burst deletes a contiguous span of one to three words, which can take a quantity, a dish, or the whole second item.
- A horn over a quantity or dish word garbles it past repair.
- Words outside the burst stay clean, so exactness holds longer than market chatter at the same SNR, then falls off a cliff when a burst lands on the dish.

SNR reading guide: +15 dB is speech well above the noise, +5 dB is busy shop level, 0 dB is speech and noise level, -5 dB is noise above speech.

## Results, synthetic

120 trials per cell. Exact, partial, wrong and unpriced sum to 100% in each row. Reprompt first is the share of trials where the fallback policy asks for clarification before any readback, because synthetic confidence is below 0.35 or nothing priced.

| Profile | SNR | Exact | Partial | Wrong | Unpriced | Normalized WER | Mean synthetic confidence | Reprompt first |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Generator hum | +15 dB | 91.7% | 5.8% | 0% | 2.5% | 4.1% | 0.88 | 2.5% |
| Generator hum | +10 dB | 81.7% | 16.7% | 0% | 1.7% | 10.8% | 0.81 | 1.7% |
| Generator hum | +5 dB | 70% | 25% | 0% | 5% | 18.7% | 0.66 | 5% |
| Generator hum | 0 dB | 64.2% | 24.2% | 0% | 11.7% | 31.9% | 0.49 | 11.7% |
| Generator hum | -5 dB | 53.3% | 31.7% | 0% | 15% | 38.6% | 0.32 | 85.8% |
| Market chatter | +15 dB | 85% | 2.5% | 7.5% | 5% | 9.5% | 0.84 | 5% |
| Market chatter | +10 dB | 76.7% | 5% | 13.3% | 5% | 11.2% | 0.76 | 5% |
| Market chatter | +5 dB | 47.5% | 14.2% | 23.3% | 15% | 30.2% | 0.64 | 15% |
| Market chatter | 0 dB | 36.7% | 17.5% | 28.3% | 17.5% | 45% | 0.45 | 17.5% |
| Market chatter | -5 dB | 24.2% | 19.2% | 27.5% | 29.2% | 54.5% | 0.29 | 94.2% |
| Traffic and horns | +15 dB | 90% | 7.5% | 0% | 2.5% | 6.2% | 0.86 | 2.5% |
| Traffic and horns | +10 dB | 72.5% | 15.8% | 0% | 11.7% | 13.4% | 0.78 | 11.7% |
| Traffic and horns | +5 dB | 60.8% | 19.2% | 0% | 20% | 23.8% | 0.66 | 20% |
| Traffic and horns | 0 dB | 37.5% | 33.3% | 0% | 29.2% | 38.6% | 0.48 | 29.2% |
| Traffic and horns | -5 dB | 30.8% | 30% | 0% | 39.2% | 46.2% | 0.31 | 90% |

Across all 1,800 synthetic trials: 61.5% exact, 17.8% partial, 6.7% wrong, 14% unpriced. By profile across SNR: generator hum 72.2% exact, traffic and horns 58.3% exact, market chatter 54% exact.

Reading the table honestly:

- Market chatter is the only profile that prices wrong extras, 20% of its trials overall, because the noise is also words. Generator hum and traffic never invent an item in this model. They lose items instead, landing in partial or unpriced, which clarification and readback handle more safely.
- Exactness falls as SNR drops in every profile. At busy shop level, +5 dB, exact is 70% under generator hum, 60.8% under traffic and 47.5% under market chatter. The rest is not cooked wrong by default. It goes to readback correction, clarification or callback, see below.
- At -5 dB the system mostly stops trying to price the first attempt: reprompt first is 85.8% to 94.2% depending on profile. That is the intended behaviour. A callback slip beats a guessed order.

Worked examples from the seeded run:

- Generator hum, +5 dB, exact. Reference: abeg two jollof and one cold zobo. Damaged transcript: abeg tu joloff and one cold zo bo. Normalization repairs tu, joloff and zo bo, priced at 7,800 naira, readback asks for yes or press 1.
- Market chatter, +15 dB, wrong. Reference: abeg two jollof and one cold zobo. Damaged transcript: abeg three jollof and one cold zobo, a neighbour quantity swapped in. Priced 11,300 naira, counted wrong. The readback says three jollof out loud, and the caller corrects it, says no, or presses 2. No yes, no cooking.
- Traffic, 0 dB, partial. Reference: abeg two jollof and one cold zobo. Damaged transcript: joloff one cold sobo. Only one jollof priced, 3,500 naira. The readback is short one jollof and the zobo, so the caller correction carries it, or it becomes a callback.
- Generator hum, -5 dB, reprompt first. Reference: abeg two jollof and one cold zobo. Damaged transcript: abeg joloff wan zobo, synthetic confidence 0.34. Below the 0.35 line, so ShopVoice asks for the order again with an example before trusting any price.

## Fallback clarification behaviour

The same policy the voice webhook runs today, applied per trial in the benchmark:

| Condition | Action | What the caller hears |
| --- | --- | --- |
| Exact parse, synthetic confidence 0.35 or above | Readback confirm | Readback with items and menu total, then talk yes or press 1. Talk no or press 2 for callback. Corrections revise the same slip and ask again. |
| Priced parse but synthetic confidence below 0.35 | Reprompt once, then callback | Abeg, I no hear the order clear. Talk am like this: two jollof and one cold zobo. A second unclear turn becomes Needs callback. |
| Unpriced parse, nothing on the menu matched | Clarification reprompt | Same clarification reprompt with an example order, once. Still unpriced after that, the slip becomes Needs callback and the kitchen does not act. |
| Partial or wrong parse, items or quantities differ | Readback correction or callback | The readback says exactly what was heard, including a background dish the chatter inserted. The caller corrects it, says no, or presses 2. No yes, no cooking. Unclear confirmation twice becomes Needs callback. |

Keypad is part of the fallback, not an afterthought. In noise, press 1 and press 2 survive when yes and no do not, and barge in lets the caller interrupt a wrong readback instead of waiting for it to finish.

## What this does not prove

- No audio exists behind these numbers. SNR is a simulation parameter that controls transcript damage, not a measured signal to noise ratio from a microphone in Mama T shop.
- The corruption shapes are modelled from how generator hum, competing chatter and traffic bursts damage ASR transcripts. Real Twilio speech recognition may fail differently, better on some lines and worse on others. In particular, a real engine with menu hints may resist chatter insertions better than this model, and a bad phone line may hurt more than any profile here.
- Synthetic confidence is modelled from SNR, profile and damage count. It proves nothing about live confidence calibration, so the 0.35 reprompt line still needs tuning on real calls.
- Five corruption draws per case, profile and SNR, seed fixed so the table is reproducible. A different seed would still move each cell by a few points. Read the trend across SNR, not the second decimal.
- Partial and wrong parses rely on the caller catching the readback. The benchmark counts them as not exact for that reason. A caller who presses 1 without listening can still confirm a wrong order.
- It does not cover accents, code switching mid sentence, dishes outside the Mama T menu, or a caller on speakerphone across the shop.
- The honest next step is consented recordings from real Nigerian callers in a noisy shop, or the same lines played through the live Twilio speech path once a number exists, scored with this same code and reported with the sample size. Until that test exists, every surface that shows these numbers must label them synthetic. The API returns `synthetic: true`, `recordedAudio: false` and `liveTwilioNumber: false` for exactly that reason.
