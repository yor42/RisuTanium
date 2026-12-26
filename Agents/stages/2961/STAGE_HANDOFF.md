# #2961 stage handoff: both parts done, 2026-12-26

## State

- Part 1, the reader, is #3011 (merged, main b10ed3a50). Part 2, the writer, is #3018, branch `claude/rerollmem2`.
- Gate 2 of part 2 read abd9f2a6d and gave `[EDITORIAL]` (`PR2-GATE2.md`). Its remarks are fixed. A short fresh re-check of those fixes and of the merge with main read 26d5fbccb and passed with `[EDITORIAL]` (`PR2-RECHECK.md`). Later commits on the branch change only files under `Agents/`.
- #3018 closes #2961. There is no further stage.
- Both parts must be in the same release (MC-16681, MC-16684). Release 0.1.6 must not be cut without #3018.

## Decisions

- Maintainer: MC-16680 to MC-16686 in `Agents/mc/rerollmem.md`. 16687 to 16689 are unused.
- Format, damage rules and writer rules: `PLAN.md`, amended by `GATE1-CHECKLIST.md`.
- Section 4 of the plan was checked again after #2939. The entry that `carriedChatOf` builds from `held.alt` reaches the tree only through `emitCarriedChat`, so the token is set in one place. The mechanism did not change.
- The plan expected part 2 to edit no existing test. That was wrong: R12 and three R14 tests said that nothing writes the new form. They now describe a build with a writer and still compare today's units with the captured ones.

## Changed files in part 2

- `src/ts/storage/store2/`: `codec/altShare.ts` (new), `codec/chat.ts`, `codec/chunkParams.ts`, `codec/manifest.ts`, `codec/reuse.ts`, `codec/scoped.ts`, `codec/split.ts`, `leafFallback.ts`, `saveEncoder.ts`
- `Agents/Tools/save-gen/reroll-memory-size.harness.ts`: now checks the real writer against its limits
- Tests under `src/ts/storage/tests/store2/`

## Tests

- W1 to W4 failed on the base first; W1 to W25 pass. All planned mutants are killed (`PR2-MUTANTS.md`).
- Sizes, writes, times and the run with the code of 0.1.5: `PR2-MEASURE.md`.
- Not checked: a phone, a browser, a Tauri or Node server run; the code of 0.1.3 and 0.1.4.

## For whoever cuts the release

The release notes must carry the text under "Release note" in #3018 (MC-16681).

## For later changes

- `ALT_SEALING`, the list table and the 64-byte limit in `codec/altShare.ts` can be changed, but every converted chat is then written again in full once. `CHUNK_CAP_BYTES` is frozen. The comments say why.
- #3011 can no longer be reverted once #3018 has been released.
- Do not edit the hand-written vectors or `sharedAltFixture.ts`.

## Leftovers

None that needs an issue. The known limitations are in the body of #3018.
