STATUS: IMPLEMENTED (pending review; localeParity red until translation lands)

# #2671 Stage A implementation report

Worktree C:\Projects\RisuAI\.claude\worktrees\folderA, base c00b489ee, no git writes. A `node_modules` junction to the main checkout was created in the worktree (git-ignored) to run tests; remove with `cmd /c rmdir` (link only) when done.

## Changed files (app)
- src/ts/process/mcp/folder/folderGrants.ts: `grantsAvailable` exported; `OPEN_GRANTS_MAX`; `grantAlias` (returns label; C replaces body); `grantRunEntries` (lazy `folderUndo` import); reactive `SvelteMap` run counts (`folderGrantRunStarted/Ended/Count`); `resetFolderGrantsForTests` also clears counts and still clears the probe.
- src/ts/process/utility/utilityConversation.svelte.ts: module-level probe registration; `grantsPausedFor`; `openRunGrants` (held.run set right after the open await; per-chat dedup Set); `runSendWith` (grantRun/grantSubject, count start as first statement of inner try, pause decision after runFolder with `resolvedKind`, grants into `buildTurnScope`, close+decrement first in inner `finally`, await-free).
- src/ts/process/utility/advertisedFor.ts: `grants` input, `grantTools` (per-run copies, enum + rights description), no-workspace branch and workspace branch only when `folderTools` empty.
- src/ts/process/utility/turnScope.ts: own `grants` field folded into advertisedFor input; read-only drops grants.
- src/ts/process/request/toolLoop.ts: `ToolRefusalReason` + 'folder-changed'. src/ts/process/mcp/toolAudit.ts: `AuditWhy` + 'folder-changed'.
- src/ts/process/mcp/folder/folderGate.ts: `FolderRootCheck` + 'grant-ended'; `folderTargetCheck` maps bad-handle/grant-expired to it, not-consented stays no-folder.
- src/ts/process/mcp/folder/folderApproval.ts: `folderChangedContent`; `folderSharedCodeContent` and `folderCodeTag` map bad-handle/grant-expired to folder-changed (saf2's root-revoked -> folder-missing kept).
- src/ts/process/mcp/toolAuthorize.ts: root check `grant-ended` -> `refusal(folderChangedContent, 'folder-changed')`.
- src/lib/Utility/ToolStepList.svelte, src/lib/Setting/Pages/Advanced/ToolApprovalLog.svelte: labels.
- src/lang/en.ts only. NEW KEYS FOR TRANSLATOR: `utility.steps.folderAccessChanged`, `utility.toolAudit.why.folderChanged`, `utility.grantFolderMissingNotice(name)`, `utility.grantFolderReplacedNotice(name)`, `utility.grantFolderFailedNotice(name)`, `utility.grantFoldersUnavailableNotice`. English: see PLAN-A strings table (unchanged).

## Tests
New: utility/tests/utilityGrantRun.svelte.test.ts (16, UC rig, no resetFolderGrantsForTests, no test-side probe; `listFolderGrants` vi.mock spread spy), utility/tests/advertisedForGrants.test.ts (7), mcp/folder/tests/folderGrantRunCount.svelte.test.ts (3), plus new rows in mcp/tests/toolGateFolderGrant.test.ts (A-T9, 3), ToolApprovalLog.svelte.test.ts (1), ToolStepList.svelte.test.ts (1).
Existing tests flipped to folder-changed (F1 list): folderApproval.test.ts (bad-handle, grant-expired rows); folderclient.test.ts (same two rows); toolGateFolderGrant.test.ts: A5 x3 (ended handle, unknown handle, Once spent) and the four indirect ones (A8 preview-delete, A8 hash-wait, A12 preview-seal, A12 hash-seal). folderGrants.test.ts, folderUndoRunGrant, folderWriteScenarios needed no change.

## Verification (run in worktree)
- Targeted run: `node node_modules/vitest/vitest.mjs run src/ts/process/mcp src/lib/Utility src/lib/Setting/Pages/Advanced/ToolApprovalLog.svelte.test.ts src/ts/process/utility src/ts/bootstrap.folderGrants.test.ts src/lang/localeParity.test.ts`: 516 files, 11088 tests: 11080 passed, 8 failed = 7 localeParity (expected: the 6 new keys await the translator; diff shows `utility.grantFolderFailedNotice` etc.) + 1 `pureToolsRun.svelte.test.ts` PT-T3c, which fails only inside the big parallel run (8-12 s file, timing) and passes alone (22/22, run twice). Not traced further; not touched by this change (no folder/grant code in it) but I did not run it on the base.
- `node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json`: `COMPLETED 12281 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS` (the warnings are pre-existing harness/tsconfig ones, none in changed files).
- Line endings: all edited files CRLF-consistent (crlf==lf counts); new test files converted to CRLF.

## Kill table (scratch mutation in worktree file, restored from saved bytes; `git diff` before and after identical by hash)
| MA | Result | Killing test(s) |
|---|---|---|
| MA1 | KILLED | utilityGrantRun workspace_folder_present_or_missing_pauses_grants |
| MA2 | KILLED | same (missing case) |
| MA3 | KILLED | run_closed_on_abort_refusal_and_throw; two_overlapping_runs... |
| MA4 | KILLED | advertisedForGrants (3: alias_enum, rights_filter, no-right) + UC rig (2) |
| MA5 | KILLED | grant_run_advertises_grant_tools_with_alias_enum (unit + UC rig) |
| MA6 | KILLED | run_probe_true_from_run_start_to_finally, two_overlapping..., refused_send_leaves_probe_false (no test-side probe) |
| MA7 | KILLED | read_only_scope_drops_grants |
| MA8 | KILLED | two_subject_list_keeps_own (UC rig, folder_run_open args) |
| MA9 | KILLED | toolGateFolderGrant A5 x2 + A-T9 x2 |
| MA10 | KILLED | open_failure_notice_named_once_per_chat |
| MA11 | KILLED | unsupported_skips_silently (listFolderGrants spy) |
| MA12 | EQUIVALENT-UNTIL-C | grantAlias returns label until C; C-T7 should add an entries-through-`name` case |
| MA13 (map entry deleted at first end) | KILLED | two_overlapping_runs...; folderGrantRunCount counts test |
| MA14a | KILLED | two_overlapping_runs... |
| MA14b | KILLED | run_probe_true_from_run_start_to_finally (read inside close reply) |
| MA15 | KILLED | toolGateFolderGrant A8 hash-wait write (folder-changed reason) |
| MA16 | KILLED | probe_change_reruns_effect |
| MA17 | KILLED | refused_send_leaves_probe_false |
| MA18 | KILLED | list_capped_newest_first |
| MA19 | KILLED | approval_log_labels_folder_changed |
| MA20 | KILLED | step_list_says_folder_access_changed |

MA3 was applied as "close only after applyTurnScope on the normal path" (equivalent intent to the plan's move-before-return). MA13 was applied as the count entry being deleted on the first end (same kill intent as SvelteSet variant). MA17 also removed the original increment so only the early one counts.

## Deviations
1. Close and decrement sit first in the inner `finally` (before `run.end()`), per the Gate 1 non-blocking advisory 1, not after the allowance block; still await-free (IA10).
2. A-T5c (schedules/sub-tasks open no run): no wire-level test added; schedule/sub-task paths pass `readOnly: true` and `buildTurnScope` drops grants (MA7-killed unit test covers the rule). The existing schedule and subRun suites pass. Compatibility guard only.
3. A-T8 `bind_mid_run_does_not_change_run_grants` is weak: it tries `setUtilityAssistant(null)` mid-run (it may be refused as locked) and asserts the loop's grants identity and no extra `folder_run_open`; it is a guard (passes before and after), not a reproducer.
4. A-T5 plugin test uses preset model `custom` through a second assistant (a Hybrid run uses its assistant's preset); `pluginmodel:::x` is refused by the model check in this rig.
5. Model-facing text is a function `folderChangedContent(name)` (no exported constant).
6. `grantsAvailable()` condition appears at the call site as well as inside `listFolderGrants` (plan A-T10/MA11).

## Open / for orchestrator
- Translator: 6 keys above for ko, cn, zh-Hant, ja, de, es, vi; localeParity red until then.
- C (#2672) merging: keep C's `grantAlias` body; add the entries-through-`name` case to C-T7 (MA12).
- PT-T3c flake: worth one CI look; passes alone.
