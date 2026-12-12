# #1838 scrollHeight/scrollTop jumps of 1000-1450 px (#205 D2): stage 1 findings

Date 2026-12-12. Code: origin/main ce59f1d97 (includes #1874). Source: investigator report (`%TEMP%\risu-1838\investigation-result.md`), doc-verifier checked (see Verification). Status: **PARTIAL, source-only; no runtime sample**. No code changed.

## Evidence packet

**Mechanism (candidate, INFERENCE from source).** Every shell row except the newest 3 and overlay rows is `content-visibility: auto` with `contain-intrinsic-size: auto var(--size-39)`, and `--size-39` is `240px` (`src/styles/chat-tokens.css:248`, `src/lib/ChatShell/ShellMessageList.svelte:937`, `:978`). A skipped older row therefore lays out at 240 px until it renders. When scrolling brings rows into the relevance margin they render at real height, so `scrollHeight` grows with no change in mounted rows. 1440 px equals 6 x 240 px, but this is an arithmetic coincidence: the growth is the sum of (real - 240) over the rows that resolve, and no literal 1440/1450/1460 exists in `src/ts/chatShell` (grep over non-test files; unrelated matches only in `swipeGesture.test.ts`). A fresh open is the worst case because no row has a remembered `auto` size.

**Why scrollTop also moves by 1000-1450 (VERIFIED code, INFERENCE timing).** `bottomAnchor.ts:46-81` calls `toBottom()` on every content ResizeObserver tick while `following` is true. `following` starts true on a chat opened at the bottom and clears only on an older-direction reader intent (`:49`) or focus into an older row (`:65`). Height growth from resolving rows is therefore applied as a scrollTop write toward the bottom, the shape `scrollHeight +1440, scrollTop +1000..1450` has. Until the drag publishes an `older` intent, the correction is followed against the reader.

**Not separable from source (UNCERTAIN).** Whether the browser's own scroll anchoring also displaces the anchor row (-770 to -1050 px): normal reading leaves `overflow-anchor` on (it is `none` only during returnAnchor and stepHold, `returnAnchor.ts:9,46`, `stepHold.ts:87,106`), and `cvLayoutModel.test-helpers.ts` states its anchor rule models the browser, not measures it. The raw `r2-d1-*.json` samples were not read.

**Nothing holds position against a CV correction outside two windows (VERIFIED).** `loadRealign` holds 300 ms after a load-older restore and 1000 ms after a jump (`loadRealign.ts:13,15,140-170`). `settleBand.ts` already pre-resolves real heights, but only for jumps. Slow scrolls before a load (D4) and a fresh open sit outside both. The mount cap (`MOUNT_CAP=100`, `LOW_POWER_MOUNT_CAP=60` in low power) is excluded by the premise (no mounted-row change) and was not traced.

**Blast radius.** All shell-list rows older than the newest 3, in every chat with rows taller than 240 px; most visible on first open. The legacy GUI has its own 400 px estimate (`src/ts/gui/legacyRowVisibility.css:8`), not examined.

**Smallest coherent fix (options; the choice depends on the unresolved cause).**
- A: pre-resolve a band just beyond the relevance margin through the existing `settleBand` while the reader scrolls or `following` holds on a fresh open, so corrections land off-screen. Tier 2.
- B: set `--size-39` nearer the median real height. Token-only, Tier 1, but only shrinks the jump and moves the error for short rows; it does not remove it.
- C: after scrollHeight growth with unchanged mounted rows and no reader intent, restore the pre-growth top-row offset (extend `loadRealign`'s window). Tier 2.

**Tier and contracts.** Tier 2 for A or C (interplay of returnAnchor, stepHold, bottom follower and loadRealign, shared by several features); B alone is Tier 1 but not a fix. Not a critical contract (no format, durability, migration or dirty tracking). A fresh independent review is still required for any change.

**Reproducer feasibility.** `CvLayoutModel` (`cvLayoutModel.test-helpers.ts`, `ESTIMATE_PX=240`) can reproduce only the follower interplay (`following` true during a drag before the `older` intent, `toBottom` after growth). It keeps the anchor still by construction, so the native-anchor part cannot go red in vitest and needs a device row.

## Decision for lane A

Not implemented: the cause of the anchor displacement is unresolved and every real fix is Tier 2, so per the ticket this stops after findings. The PR refs, not closes, #1838.

## Device rows owed (listed, not run)

Note 9 only, through a lease, synthetic data, never the Fold 7.
- **DV-1838-1:** fresh open of a long synthetic chat (rows around 480 px), rAF sampler recording per frame `scrollTop`, `scrollHeight`, the anchor row top, every mounted row's height, `following`, and each container's `checkVisibility({contentVisibilityAuto:true})`; settles the constant (rows x delta), whether `toBottom` wrote, and anchor selection.
- **DV-1838-2:** slow scroll up (400 and 300 px/s) on the same chat, same sampler, to attribute the D4 +1455 jump.
- **DV-1838-3 (after a fix):** repeat DV-1838-1/2 and check the anchor row stays within a small bound.

## Verification

doc-verifier (2026-12-12): 11 claims VERIFIED, 1 OVERSTATED (the grep claim, now scoped to non-test files), 1 incomplete (low-power mount cap, now named). Report: `%TEMP%isu-1838docver.md`.
