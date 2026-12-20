### MC-13640 — #2336 route note: Sonnet coder under Opus review

Issue #2336 (Hybrid assistant icon and status images, engine only) is a Tier 2 change to a critical contract (persisted asset lifecycle: both GC roots, `.rtb` bytes, `.bin` exclusion). Gate 1 approved the plan `Agents/stages/2336/PLAN.md` (r2). Routing is native: a Sonnet coder implements it in two stages (stage 1 record, setters, prep; stage 2 GC roots and transport), under Opus review of the changed contract (MC-2748, MC-785).

### MC-13641 — #2336 rulings: what the images are and where they go

- A `.bin` leaves assistant-only image bytes out: a key only a Hybrid assistant names is not selected by the `.bin` asset selection, a key another collector names stays held. The select-all fallbacks (page not store2, unread stub, module stub, selection error) may still write assistant-only bytes as unreferenced assets; accepted (O3).
- No requirement token, no key prefix, no delete step and no `ASSET_REF_V` bump: an image is reclaimed by reachability, so deleting an assistant frees its images at the next sweep. An older build's sweep may reclaim them after a day; accepted.
- State key spelling (O1): `idle`, `thinking`, `working`, `waiting-approval`, `error`, `done`, fallback `default`; no prefix.
- Animated sources (O2): GIF, APNG and animated WebP are kept as their original bytes within passthrough caps; still sources are fitted and re-encoded.

### MC-13642 — #2336 Gate 2 history and test-only closure of the GIF frame rule

Gate 2 ran four substantive rounds, then round 5 EDITORIAL-only (APPROVE) (F1 source-pixel guard before decode, R2-1, R3-1 `gifFirstFrameExtent` site coverage, R4-1 vertical half of the GIF frame containment in `gifFrames`). After the third round a senior advisor confirmed the walker matches the decoder rule and moved the work to table-driven unit rows instead of one mutant at a time. R4-1 is closed by tests only: `top: 2` row in `imageHeader.test.ts` plus the vertical still-path and later-frame rows in `assistantImages.svelte.test.ts`; dropping the vertical half now fails eight tests (six unit, two prepare-level). No application source changed after round 1 apart from F1/R2-1 remediations.
