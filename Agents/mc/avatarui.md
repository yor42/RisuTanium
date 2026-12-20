### MC-13760 — #2354 rulings: where the avatar UI appears and which run states exist

Maintainer, 2026-12-20, asked in the #2354 session after sizing:

- The assistant record has no Utility/Hybrid flag (mode belongs to the conversation). The icon picker and the status-image editor appear for every assistant; no new record field.
- `working` (a tool call in flight) and `waiting-approval` become real run states in this ticket: small reactive counters on the open conversation in `utilityConversation.svelte.ts`, reviewed as a run-lifecycle change. They are runtime only and never persisted.

### MC-13761 — #2354 rulings: animated images and the `animated-too-large` copy

Maintainer, 2026-12-20:

- One live animated image at a time: only the status image in the chat or Quick Chat animates. Editor previews and icons show a still frame and animate only while hovered or focused, one at a time. Under reduced motion every image is still.
- Frame-memory worst case is bounded from the engine caps (status image 16 Mi frame-pixels, about 64 MiB if every decoded frame were kept; icon about 16 MiB) and confirmed by one Note 9 memory measurement on a synthetic worst-case file.
- `animated-too-large` copy, generic: "This animated image is too large. Use a smaller or shorter one, or a still image." The limits combine bytes, side and total frames, so the message names no single number. An oversized GIF is kept as its first frame with no signal to the UI; accepted.
