# portA stage handoff (2026-12-21)

Batch A of the upstream triage #2448 (parser and scripts): #2474 (T5), #2475 (T6), #2481 (T12), #2492 (CBS re-parse skip). One PR, branch `claude/portA`, MC block 14320..14329 (`Agents/mc/portA.md`, MC-14320 and MC-14321 used). Tier 1.

## What changed
| Ticket | Upstream | Fork change |
|---|---|---|
| #2474 | 40a682e95 | `processScriptFull` stops early on zero scripts only when `dynamicAssetBlockCanRun` is false (tighter than upstream's `!db.dynamicAssets`: it is the block's own run condition, already part of the cache key). |
| #2492 | 4b004f54e, ae6e35a19 | The three re-parse sites in `executeScript` re-parse only when the replace changed the text. The fork-only `rejected` (no match) branch no longer re-parses unchanged data. Accepted per MC-14275: output no longer depends on the number of non-matching scripts; `scripts.cbsReparse.test.ts` pins it. |
| #2475 | 582adb645 | `applyMarkdownToNode` renders with `inlineParagraph`: a result that is exactly one `<p>` is unwrapped. Upstream's `renderInline` would drop block rules (scene break pinned by T-SB-9, lists), so it was not used (MC-14320). Two existing tests pinned the nested `<p>` / trailing newline and were updated. |
| #2481 | 6f7eb01ac, 67e870d69, 8f4c69dce | The fork's `replaceThoughtsBlocks` gained `opts.stripTrailingNewlines`; the regex sites in `chatML.ts`, `process/index.svelte.ts`, `memory/hypav3.ts`, `openAI/requests.ts`, `stableDiff.ts`, `util.ts` use it. Strip only at the OpenAI stream extractor (MC-14321). No second helper added. |

## Tests
- Targeted: `src/ts/process/scripts*`, `src/ts/parser`, `src/ts/process/request`, `memory`, `templates`: 198 files, 3342 passed, 2 skipped.
- Red before green: `scripts.cbsReparse.test.ts` 3 of 7 fail on the base `scripts.ts` (the other 4 are guards); `applyMarkdown*` 3 fail on the base `parser.svelte.ts`.
- A full vitest run is left to CI; one local broad run showed load-related failures that pass in isolation (`voiceStoreRecovery.test.ts` checked).
- `jsonOutputTrimmer` has no direct test (importing `util.ts` fails without heavy mocks); it is covered by the shared helper's tests.

## Leftovers
- `src/ts/process/memory/chroMemory/records.ts` has the same `<Thoughts>(.+?)</Thoughts>` regex (fork-only site, not in the upstream commits). Candidate for a follow-up ticket; lane A decides.
- `sendChat` newline stripping (MC-14321 deferred part).
- `Agents/Upstream-Merges.md` lists these ports in lane A's `-s ours` PR.
