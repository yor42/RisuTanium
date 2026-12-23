# #410 S4a follow-ups batch rulings (ticket session sync4af, 2026-12-23)

Source: maintainer answers through AskUserQuestion in the sync4af session, 2026-12-23, to Q1-Q3 of `Agents/stages/410/PLAN-S4af.md`. Batch of #2778, #2779, #2780, #2781 (follow-ups of #410 S4a, #2583). MC block 15630..15639.

### MC-15630 — #2778: a pulled asset key whose path runs through a file or a link on this PC stops the pull before it writes, 2026-12-23

Kind: product ruling

- Ruling: when a target asset key's path on this PC runs through a file or a dangling link, or the key itself is an unlisted (dangling) link, the pull takes the MC-15342 stop before `pull_begin`, naming the key. Extends MC-15346.
- Second answer: a live link at the key is listed by the store and stays replaced by the pull's rename as today; only a link the store does not list stops.
- Rejected: stopping for live links too (needs a listing-side link flag); keeping it a known limitation (an io stop after `pull_begin` that also blocks pushes); deferring it.

### MC-15631 — #2779: Windows device names stop the pull only on a PC that treats them as devices; the shared key rules stay unchanged, 2026-12-23

Kind: product ruling

- Ruling: a target asset key that this PC's Windows maps to a device path stops the pull before it writes, found by the native probe. `keyRules.ts` is not changed, so upstream data holding such names still restores everywhere (MC-223).
- Rejected: refusing the names in the shared key rules on every platform; deferring it.

### MC-15632 — #2779: the key collision fold is NFD, lowercase, NFC, then final sigma to sigma, 2026-12-23

Kind: product ruling

- Ruling: the MC-15345 fold becomes `normalize('NFD').toLowerCase().normalize('NFC')` followed by U+03C2 to U+03C3, so names Windows stores as one file stop the pull, including pairs that differ only in the case of a letter before a combining mark (found at Gate 1 r1, S2). Amends MC-15345; a superset of it on the Gate 1 sample (2.28M keys, sampled, not proven).
- First answer (final sigma only, NFC then lowercase) was widened by the maintainer's second answer after Gate 1 r1 showed it misses NTFS pairs such as J+U+030C against j+U+030C.
- Rejected: sigma-only fold with the combining-mark pairs as a named limitation; deferring it.
