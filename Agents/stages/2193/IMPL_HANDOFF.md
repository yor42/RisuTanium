# #2193 SR-1 implementation handoff

Stage: SR-1, the first #2193 slice (Tier 2, critical contracts: security boundary and save format). Session `sr1`, branch `claude/sr1`, worktree `.claude/worktrees/sr1`, base origin/main bc637622b; the PR merges origin/main in before it opens. Plan: [DESIGN.md](DESIGN.md) Part A, [sr1-plan.md](sr1-plan.md) as amended by [sr1-g1-dispositions.md](sr1-g1-dispositions.md). Rulings: MC-13230 (`Agents/mc/charterrec2.md`), MC-13250..13253 ([Agents/mc/sr1.md](../../mc/sr1.md)).

## Completed
- Internal `delegate_task` (`internal:delegate`): a read-only child sub-run in workspace-free Utility and Hybrid conversations. It is behind a default-off, device-local "Allow sub-tasks" switch and is offered only with the built-in (pure) tools on. The child is a linked `ToolLoopState` on any root (MC-13208). It runs only `SIDE_EFFECT_FREE_TOOLS` (gate in `decideToolCall`), shares the root's rounds, errors, token budget and Stop, and has depth 1. It gets one wind-down round, and the parent keeps one reserved round.
- MC-13230 setting: the config-root field `utilityToolRounds` (tool rounds per reply in Utility and Hybrid). The range is 4..250 (MC-13250, MC-13253) and the default is 25 when absent. The reader truncates and clamps any finite number, maps anything else to 25, and never writes. The setter refuses out-of-range values, a running restore and a read-only page. The limit is read once per run; Continue starts a fresh loop at the then-effective limit, and the cap text shows the effective number. Iris and the general request path keep the fixed 25. `roundLimitOf` fails closed to 25.
- Persisted format: a fork-to-upstream `.bin` export deletes the field and names it in the left-out sheet and in the per-kind prompt (MC-13251). A `.bin` import (whole and stream) keeps the page's value. Settings-only `.rtb` carries it through `SETTINGS_FIELDS` (MC-13252), and full `.rtb` carries it as config. A stored out-of-range or junk value is kept verbatim (MC-350).
- UI: a `ToolRoundsSetting` row in the Utility history panel and the Sub-tasks row in `BuiltinToolsToggle`. 10 en.ts keys, with all 7 locales.

## Gates
- Sizing: [sr1-sizing.md](sr1-sizing.md). Gate 1 (opus-reviewer): [sr1-g1-r1.md](sr1-g1-r1.md) [EDITORIAL]; dispositions in [sr1-g1-dispositions.md](sr1-g1-dispositions.md).
- Gate 2 round 1 (opus-reviewer; an earlier attempt ended on an API error with no report and no change to the tree): [sr1-g2-r1.md](sr1-g2-r1.md) [REJECT]. F1 was SUBSTANTIVE (A-T3..A-T5 ran only on Anthropic) and is FIXED: the tests now run on Anthropic and OpenAI at L 25/4/40. F2 is a KNOWN LIMITATION, recorded here: both implementers ran mutants by editing worktree files and restoring them byte-exactly, contrary to `ownership.md` (scratch only). F3 is FIXED (test labels say "guard:"). F4 is FIXED: the partial-result closing line appears only while the root keeps its reserved round. F5 is FIXED for the ko range wording; ko/ja keep 라운드/ラウンド, which match the existing `capped-rounds` label.
- Gate 2 round 2 (fresh opus-reviewer): [sr1-g2-r2.md](sr1-g2-r2.md) [EDITORIAL]; both test-wording nits are applied. Incident: the reviewer's scratch commands twice wrote a mutant into `subRun.ts` (restored byte-exactly, about 9 s each time) and created and removed an empty probe file. Afterwards the orchestrator checked that the worktree diff hash equals the reviewed round 2 diff.

## Tests
- Targeted vitest (changed suites plus `src/ts/process/utility`, `src/ts/process/request`, `src/ts/drive`, `src/lib/Utility`): 525 files, 10,403 passed, 1 skipped. `pnpm check`: 0 errors. After remediation: 50 files, 1,265 passed. CI runs the full suite on the PR.
- Mutants: MS1-MS27 and MA1-MA21 per the implementer reports (`%TEMP%\risu-sr1\IMPL-1.md`, `IMPL-2.md`, `FIX-1.md`). MS5, MA7 and MA19 were checked by inspection in stage 1; MA5 and MA7 were then killed in scratch by the OpenAI rows.

## Leftovers
- AS-A7 (maintainer acceptance check 1): a live PC check of the tool-round settings below and above 25 with a child run (persistence, shared budget, where Continue appears). It is not run in this PR; it is owed before the feature is called accepted.
- No `hybridSend` case for the setting; Hybrid runs the same `runSend` and is covered in the mocked harness.
- No Google/Vertex provider row for A-T3..A-T5 (the reviewer marked it optional; it needs a `fetchNative` fake).
- L-A4 (non-streamed child stalls while the app is hidden, #2218) and L-A5 (a late delegation gets only the wind-down round) are known limitations.

## Next stage
- SR-2 and SR-3 per DESIGN.md Part A; a background parent (N9) builds on the owner-neutral sub-run modules. Ask the maintainer before starting.
