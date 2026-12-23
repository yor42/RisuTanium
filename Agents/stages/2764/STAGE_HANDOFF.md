# Stage handoff: eachperf (#2764, Refs #2725)

- Deliverable: one PR from `claude/eachperf` (base origin/main 3f69536fc) that closes #2764. Stage 1 (drop the prefix copy) and stage 2 (linear `#each`) ship together, because stage 2 replaces the very statement stage 1 would change.
- Mechanism: `risuChatParser` reads its text through `CbsScanCursor` (`src/ts/parser/cbsScanCursor.ts`), a stack of (string, position) segments. A `#each` close splices its expansion in with `insertAfterCurrent`, so it never copies the consumed prefix or the unread tail. Work is O(input + expanded text). The one-char `peek()` reads past a segment end into the next stacked remainder, and an empty remainder is never pushed. The invariants I, J and N are stated in the module comment.
- Compatibility (MC-175): output is byte-identical to base for every input. One edge: where base itself fails on a resource limit (string length or heap), the failure mode may differ.
- Decisions: MC-15580 (product ruling: fix plus full linear rewrite), MC-15581 (scope cut: RapidCBS parked, tracked in #2725), in `Agents/mc/eachperf.md`. The `{{// comment}}` and `{{date}}`/`{{time}}` differences listed in the #2725 evidence are unsettled and are not recorded as divergences.
- Upstream: upstream still rebuilds `da` on every `#each` close. `Agents/Upstream-Merges.md` "Finding what is new next time" now has an "#each scan check" paragraph: triage must port any upstream change to the scan loop onto the cursor by hand, because `-s ours` raises no conflict.
- Changed files: `src/ts/parser/parser.svelte.ts` (scan loop only), `src/ts/parser/cbsScanCursor.ts`, `src/ts/parser/tests/cbsScanCursor.test.ts`, `src/ts/parser/tests/cbs/eachScan.test.ts`, `src/ts/parser/tests/cbs/eachScan.golden.test.ts`, `src/ts/parser/tests/fixtures/eachScan.golden.json`, `Agents/Upstream-Merges.md`, `Agents/mc/eachperf.md`, this file.
- Tests:
  - R1 to R3 are regression reproducers. They count the characters returned by `substring`/`slice`/`substr` (work units, not time) and fail on base: 11,542,500, 11,542,500 and 11,383,839 against bounds near 216,000. They also fail on a stage-1-only copy.
  - The golden (N=1500, seeded, recorded on unmodified base 3f69536fc) is a compatibility guard. If parser output ever changes on purpose, re-record it on the new base and state the new `baseSha`.
  - The B/C guards and U1 to U3 are compatibility and model guards.
  - Mutants: 12 of 12 killed (scratch copies only).
  - `pnpm check` gives 0 errors (8 GB heap).
  - Parser-adjacent suites (`src/ts/parser`, `src/ts/studio`, `src/ts/process`, `src/ts/cbs`, `src/lib/ChatShell`, iris): 1,734 files passed. Two files failed only under full-run load, `sendChatPromptReads` (timeout) and `presetOpenrouter` (#2761 flake), and both pass when rerun alone.
- Gates: Gate 1 accepted with conditions (Sonnet adversarial). Gate 2 r1 (Opus) rejected one test defect: B1 and B6 had lost a `}`. It verified the parser change with two fresh fuzzes, 50,000 templates and 0 differences. The B1/B6 fix was re-checked independently in r2.
- Leftovers:
  - Optional soft Note 9 timing row (MC-7895), listed in the PR with steps.
  - Non-blocking: a legacy-straddle atom in the golden would let the golden itself kill a raw `pos++` in the `#}` consume. Today B3 kills that mutant. Adding the atom means re-recording the fixture on base.
- Next: lane A merges. #2725 stays open for lane A to answer its author.
