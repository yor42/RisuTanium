# Stage handoff: #2370 HV-TTS-04 speech projection and segmenter

Status: Gate 2 passed [EDITORIAL] at round 9 (rounds 1-8 REJECT; advisor escalation after round 3 changed the withholding mechanism, maintainer approved 2026-12-20). Gate 1 was folded into that advisor challenge, not run as a separate stage. Pure module, no integration.

## What it is
`src/ts/process/utility/speech/`:
- `segmenterProjection.ts`: `projectSpeech(raw, final)`. Fail-closed grammar (rules T, F, B in the file header). Every spoken piece is `raw.slice(start, end)`; nothing is rewritten.
- `segmenter.ts`: `scanSentences` (own boundary rules; Intl.Segmenter only for graphemes/words), `createSpeechSegmenter` (push/settle/finish/cancel, duplicate/stale/revised snapshots, one segment per source range), `segmentSpeech`, `splitToLimit`/`measureSpeech` (utf16, codepoints, graphemes, utf8-bytes; indivisible oversize pieces omitted), `prepareSpeechPayloads` (aliases first, limit on the final payload).
- `segmenterPronunciation.ts`: `applyAliases` (longest exact match first, one pass, no recursion, trace), `validateAliases`.
- `segmenter.test.ts`: K01-K08, K10, K11, K19, K23 and K09, whole / per character / randomized chunks, canaries from three review rounds, seeded stream-vs-whole fuzz, mutants checked by hand.

## Decisions and rulings
MC-13860..13862 in `Agents/mc/hvsegment.md` (maintainer 2026-12-20). Sentence boundaries do not use Intl.Segmenter's sentence granularity: a boundary must depend only on text up to the next word so a stream equals the whole answer.

## Intl.Segmenter availability
Present in Node 24 (checked). Android WebView and desktop WebView: UNVERIFIED on device; the spec feature ships in Chromium 87+ and WebView2, with a code-point fallback (`fallbackGraphemes`, CJK per-character word edges) tested.

## Known limits and leftovers (for #2372 and later)
- Over-silence per MC-13860. HTML hidden by attribute or CSS (`hidden`, `display:none`) is spoken as plain text only if it clears Rule B (a tag is a marker, so it is cut); GFM tables without a leading pipe are spoken. The integration should decide whether it feeds the raw snapshot (as designed) or display text.
- Unopened closing marker class: final-only (MC-13862).
- Korean numeral reading (K03 "세 시") is not implemented: the segmenter keeps the sentence whole and the aliases can express it; numeral normalization is separate and optional.
- Short-fragment merging for playback is not done here.
- `settle()` is the hook for the caller's stable-time rule; this module owns no timer.
- The projection re-scans the whole snapshot per push (linear, no bounded-tail reparse).
