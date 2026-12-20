### MC-13860 — #2370 ruling: Hybrid speech projection is a fail-closed grammar, not screen parity

Maintainer, 2026-12-20, asked in the #2370 session after three consecutive substantive Gate 2 rejects and a senior-advisor challenge: the Hybrid screens show reply text as plain text, so there is no screen hiding to match. The speech projection (`src/ts/process/utility/speech/segmenterProjection.ts`) is a declared conservative grammar that stays silent when unsure. Accepted over-silence: an answer with a thought or tool marker is spoken only up to its first marker before the final text and, in the final text, with the region from the first marker to the end of the last closing marker silent; a paragraph goes silent from its first HTML tag, stray backtick, non-strict link, pipe, backslash or `{{`; a block or thought region that leaves a comment or container open silences the rest of the answer; inline code and image alt text are dropped; link labels are read only for strict `[label](target)` links. This ruling supersedes the earlier assumption that speech matches `replaceThoughtsBlocks` and the markdown renderer for Hybrid; roleplay character speech (MC-204) is unaffected and not served by this module. Hybrid persona text is literal, so the module applies no CBS parsing.

### MC-13861 — #2370 ruling: an open container in a thought region silences the rest

Maintainer, 2026-12-20: if a thought region leaves a comment or a non-void container open, the answer text after the region is silent too (silence is the accepted failure mode).

### MC-13862 — #2370 ruling: an unopened closing marker is final-only

Maintainer, 2026-12-20: a model whose template supplies the opening think tag (the reply starts with reasoning and then a closing marker with no opener) cannot be recognised while streaming. In the final text everything before such a closer is silent; a stream has already spoken the text before it. #2370 and #2372 speak completed answers, so nothing changes now; early speech (HV-TTS-07) must treat such providers as final-only or get a structural reasoning boundary from the request layer (a separate ticket).
