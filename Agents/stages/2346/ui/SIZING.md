# #2346 UI stage sizing (runnowui)

Base: origin/main 3693a4d620d35efcde90e393b35ef21107d3a601, worktree C:/Projects/RisuAI/.claude/worktrees/runnowui, branch claude/runnowui.
Uncommitted already in the worktree (orchestrator): doc-comment fix in scheduleRunNow.ts (RunNowResult `not-sent`) and runCommands.ts (runNow doc), MC-14054 pointer to #2395 in Agents/mc/runnow.md, Agents/mc/runnowui.md (MC-14220..14222).

## Trigger
Person taps "Run now" on an eligible row in Settings > Scheduled runs (ScheduledRunsSection.svelte).

## Load-bearing premises (engine, merged in #2417; do not change its contract)
- `runNowEligibility(entry: RunListEntry)` in src/ts/process/utility/schedules/scheduleRunNow.ts: pure; `ok` gives a RunNowTarget.
- `runNow(target, send)` in runCommands.ts: guards, fresh snapshot, calls `send`, records "done by you" only when send resolves `{status:'sent', saved:true}`. Result type `RunNowResult` in scheduleRunNow.ts.
- `isDoneByYou(entry)` in scheduleLedger.ts: last entry is state done, reason by-you.
- Engine wiring list: Agents/stages/2346/STAGE_HANDOFF.md "UI wiring list" items 1-5 (read it; it is the UI contract, with MC-14222 overriding the preset in item 2).
- `openUtilityConversation(id, confirmDiscard)` and `sendUtility(presetId, text)` in src/ts/process/utility/utilityConversation.svelte.ts.
- Runner status `runnerStatus()`/`currentRunnerStatus()` (scheduleRunnerStatus.ts): hide Run now on `no-host`. Off app (Node / plain browser) the list is read-only (`offApp` in the section): no Run now (MC-13676, MC-14054).

## Endpoints
1. ScheduledRunsSection.svelte: Run now button per eligible row, confirm dialog, busy/pending handling, result messages, refresh after any result.
2. Last-outcome line: "Done (by you)" when isDoneByYou(entry.last); runCopy.ts lastLine takes only state/at today.
3. en.ts + 7 non-English locales (translator), localeParity.
4. Preferably a small testable seam module (e.g. a runNowAction composing preset choice, open, send and result-to-copy mapping) so tests avoid source-text guards.

## Maintainer rulings for this stage
- MC-14220 confirm first: dialog names the conversation, says it sends now as an ordinary send with the usual tools; Cancel sends nothing.
- MC-14221 run list only; no toast action. runNotices.ts untouched.
- MC-14222 preset: run's own saved preset when it still exists, else current Utility preset; the confirm names the preset used.
- Engine rulings MC-14050..14055 (Agents/mc/runnow.md).

## Constraints
- Another session (worktree schedcopy, #2426/#2433) edits runCopy.ts/runNotices.ts and their tests: keep runCopy.ts edits minimal (lastLine by-you only if needed), no runNotices.ts edits.
- Run lifecycle contract unchanged -> Gate 2 by a fresh Sonnet reviewer, unless the plan touches runCommands.ts beyond comments (then opus-reviewer).
- Device rows owed only (a successful reply on native needs an https mock).

## Stages
One stage: seam + section + copy + locales, plus tests (red before green).
