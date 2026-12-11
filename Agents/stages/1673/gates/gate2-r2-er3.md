[ACCEPT]

# #1673 er3: E-R2 / E-R3 re-check

Verdict: ACCEPT. No blockers.

## Count correctness (reasoning, run.ts ownerPass + folderPhase)
Only one ownerPass path returns kind 'stop', stop 'cancelled' with value null: the cancelledLoad return (nothing acquired, build never ran, no write). There the current target is untouched, so counting it as not reached (`targets.length - at - 0`) is right.
Other cancelled stops carry a non-null value:
- judged === 'cancelled' (saveAndWait cancelled) only occurs when built is non-skip with a change, so written is non-null; the write landed; count excludes the current target (-1). No double count.
- exitStop 'cancelled' after a put-back wait: if no refusal, written is non-null (stretch ok, build ran) -> value non-null -> -1. A refusal returns kind 'skip' (counted as skipped, -1).
- Stretch default (live null twice) is a skip, not a stop.
So a cancelled stop with null value never follows a landed write; no double count or undercount found.

## Titles
- cancelDuringLoad test title names acquireHeld (correct function; the old review confirmed removing the mapping there turns it red).
- StudioPluginImportOffer N38 switch test title: "dropping the stale check after the awaits turns it red" matches what kills it (per prior recheck MF2-no-stale-check KILLED; MF2-owner-prop survived and is no longer named). I did not rerun that mutant.

## Execution
- `node node_modules/vitest/vitest.mjs run src/ts/pluginImport`: 13 files, 115 tests passed.
- Mutant (in-place edit of run.ts, backed up to er3\run.ts.bak, restored in finally; hash equal after, `git status --porcelain` still 31 lines): reverting to `targets.length - at - 1` makes cancelDuringLoad test 1 fail with `expected 1 to be 2`; test 2 passes. Old `- 1` is killed.

Artifacts: %TEMP%\risu-b715\1673\er3\run.ts.bak. No repository changes remain.
