# Nigerian ASR benchmark, synthetic

Synthetic benchmark. Hand written mishearings, not live Twilio calls and not real caller recordings.

No live Twilio number is provisioned or verified for ShopVoice yet. Nothing on this page is a production speech recognition result. It is a repeatable parser benchmark built from synthetic Nigerian and Pidgin order lines, so regressions are caught before a real number exists.

## Method

- Corpus: 24 synthetic order lines in `src/asr-benchmark.js`. Each case has the reference line the caller meant in menu words, a hand written ASR hypothesis with common mishearings, and the exact expected menu items and menu total.
- Word error rate, WER, is substitutions plus deletions plus insertions, divided by reference words.
- Raw WER scores the synthetic hypothesis exactly as written.
- Normalized WER scores it after ShopVoice menu aware normalization: the same phonetic fixes the parser uses, such as a mala with ewe do to amala with ewedu and swallow with e forero to swallow with efo riro, plus Pidgin quantity mapping such as wan to one and tu to two.
- Parse exactness is scored separately. A line counts only when the parser returns the exact expected items and the exact menu total. Prices always come from the menu, never from the caller.
- Five negative controls sit outside WER scoring: two rice, swallow, one soup, two sushi, abeg food. Unknown or ambiguous speech must price nothing and go to clarification or callback.
- Menu wording rule inside the corpus: swallow with efo riro is never counted as one efo riro. Amala is counted in wraps.

## Results

Run it with `npm run benchmark:asr` or `GET /api/asr/benchmark`.

| Score | Errors | Reference words | WER |
| --- | ---: | ---: | ---: |
| Raw synthetic hypothesis | 87 | 143 | 60.8% |
| After menu aware normalization | 9 | 143 | 6.3% |

Raw breakdown: 70 substitutions, 2 deletions, 15 insertions.
Normalized breakdown: 5 substitutions, 4 deletions, 0 insertions.

Parse results on the same synthetic corpus:

- Exact menu items: 24 of 24.
- Exact menu totals: 24 of 24.
- Negative controls correctly unpriced: 5 of 5.

The remaining normalized errors are mostly valid counter wording that differs from the reference wording, such as dodo for fried plantain. The parser knows the alias, so the order still prices exactly even though the words differ.

## What this does not prove

- It does not prove Twilio speech recognition hears Nigerian callers at 6.3% WER. The hypotheses were written by hand, not produced by Twilio.
- It does not cover accents, background noise, bad lines, code switching mid sentence, or dishes outside the Mama T menu.
- It does not replace a live call test. The honest next step is consented recordings from real Nigerian callers, run through the actual Twilio speech path once a number is provisioned, scored with this same WER code and reported with the sample size.
- Until that test exists, every surface that shows these numbers must label them synthetic. The API returns `synthetic: true` and `liveTwilioNumber: false` for exactly that reason.
