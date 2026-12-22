[EDITORIAL]

# Gate 2, round 1: #2671 Stage A "run producer" (uncommitted diff in worktree folderA)

Reviewer: opus-reviewer, fresh and independent, 2026-12-22. Read-only in the repository. Mutants and comparison runs were done only in scratch copies under `%TEMP%\folderA\g2scratch`.

## Summary

- I found no SUBSTANTIVE finding, no new-risk hold and no Maintainer question.
- I traced all seven failure scenarios in the brief against the source and none of them occurs:
  - grant handles in a workspace-folder run;
  - another subject's grant in the run;
  - a handle outliving its run;
  - Undo while a second run is live, or Undo stuck after the last run ends;
  - a stale handle that runs or aborts the loop;
  - grants reaching schedules, sub-tasks, read-only scopes or plugin runs, and a plugin security refusal;
  - a list call or notice on Android or web.
- Mutants: I re-ran MA1, MA2, MA6, MA9, MA13, MA14a, MA14b, MA16 and MA17, plus five mutants of my own, in a scratch copy. All but one were KILLED. The survivor breaks IA9, for which the plan required no test (advisory N1).
- The PT-T3c failure in `pureToolsRun.svelte.test.ts` is a **pre-existing race on base** that this diff does not cause:
  - it also failed on a base scratch copy (1 of 2 directory-wide runs);
  - a one-line test-side wait made it pass under the same load (N2).
- Verdict: **[EDITORIAL]**, for one misleading code comment (E1).

## Findings

### E1 (EDITORIAL): the comment in the inner `finally` overstates what the ordering guarantees
- Location: `src/ts/process/utility/utilityConversation.svelte.ts:2467-2468`. The comment reads: "The count ends after the close is issued, so a reader never sees the subject idle while a handle is still open."
- `closeFolderRun` is fire-and-forget (`void closeFolderRun(...).catch(...)`, `:2470`). The native handles stay open until the `folder_run_close` invoke lands, so a reader *can* see the subject idle while the native handle still exists.
- The accepted behavior is the plan's risk (b): the probe goes false when the close is *issued*, not when it settles. It is harmless because the run's loop has ended and no handle of it acts afterwards.
- MA14b (decrement before close) is killed by the read inside the close reply, so the ordering itself is right; only the wording is wrong.
- Closure: reword the comment to the accepted guarantee, for example "the close is issued before the count ends; the run's loop has ended, so no handle of it acts after this".

## Specific judgments requested

- **Scenario 1: a workspace-folder chat's run holds grant handles. Does not occur.**
  - `grantsPausedFor({ workspaceFolder: workspaceId !== null && resolvedKind !== 'not-bound', toolFree })` (`UC:2091`) sends only `workspaceId === null`, or `not-bound`, to the producer.
  - Both `missing` and `unavailable` pause. `missing` includes the `resolveRunFolder` catch (`UC:121-124`) and a `sync-folder` root check (`:120`), so both fail closed.
  - Belts:
    - `advertisedFor` adds grant tools beside workspace tools only when `folderTools` is empty (`advertisedFor.ts:90`);
    - `folderTargetOf` returns null for folder plus grants (`folderApproval.ts:139-141`).
  - Executed: MA1 and MA2 KILLED by `workspace_folder_present_or_missing_pauses_grants`.
- **Scenario 2: another subject's grant enters the run. Does not occur.** There are three layers:
  - the TS filter in `openRunGrants` (`UC:158-161`);
  - native `run_open` answers `BadHandle` for another subject (`grants.rs:889`, read);
  - `grantRunEntries` skips views of another subject (`folderGrants.ts`, new). My mutant MX-entries-no-subject-check is KILLED by the unit test.
  - `openFolderRun` has exactly one production caller (`UC:165`; grep of `openFolderRun(` over non-test `src`: 1 call site plus the definition, COMPLETE).
- **Scenario 3: a handle outlives its run. Does not occur.**
  - `held.run = opened.run` is the first statement after the open's failure return (`UC:169`).
  - The close is the first statement of the inner `finally` (`UC:2469-2471`). A `finally` runs once on every exit path: an abort before or after the open, all grants refused, a throw, and a normal end.
  - Executed:
    - MX-close-dropped is KILLED by A-T4 and A-T7;
    - MX-no-abort-check-after-open is KILLED by A-T4 (the request must not be sent);
    - A-T4 covers an abort while the open is held, all grants refused, and a throwing request, each with exactly one close per run id.
  - IA9 itself (held before anything that can throw) has no test; see N1.
- **Scenario 4: Undo while a second live run exists, or stuck after the last run ends. Does not occur.**
  - The increment is the inner `try`'s first statement (`UC:2010-2013`). That is after every early return (`UC:1804-1991`) and after `startUtilityRun`; no statement between `:1992` and `:2009` returns.
  - The decrement happens once in the `finally`, after the close. The entry is deleted at 0 and never goes below 0. The map is a `SvelteMap`.
  - Writes happen only after `await prepareSend`, so never inside an effect's tracking.
  - Executed, all KILLED:
    - MA6 (3 tests);
    - MA13 (the overlap test and the count unit test);
    - MA14a (overlap);
    - MA14b (read inside the close reply);
    - MA16 (`probe_change_reruns_effect`);
    - MA17 (`refused_send_leaves_probe_false`).
- **Scenario 5: a narrowed or revoked grant's next call. Refused as `folder-changed`, and the loop continues.**
  - Native `step4` answers `BadHandle` or `GrantExpired` (`grants.rs:556-558`, read).
  - `folderTargetCheck` maps both to `grant-ended` (`folderGate.ts`), and `decideToolCall` refuses with `folderChangedContent` / `'folder-changed'` (`toolAuthorize.ts:557-559`). `refusal()` returns outcome `refused`, which never counts toward the error cap.
  - Inside-call sites: `folderCodeTag` and `folderSharedCodeContent` (`folderApproval.ts`).
  - No other source enumerates refusal reasons: the grep of `'folder-missing'` over non-test `src` gives 13 hits in 7 files, all reviewed, COMPLETE. `storedStep` stores no reason (`conversationStore.ts:247-255`), and the audit `why` has no reader allow-list.
  - Executed: MA9 KILLED (A5 x2 and A-T9 x2).
- **Scenario 6: grants reach schedules, sub-tasks, read-only scopes or plugin runs. Does not occur.**
  - Read-only: `buildTurnScope` drops grants (`turnScope.ts:36`), and `advertisedFor` returns before the grant tools for read-only input.
  - Schedules and `subRun` never open a run: there is one producer.
  - Plugin model: `toolFree` is checked first in `grantsPausedFor`. No refusal reads the provider; the only effect is no run plus `'plugin-model'` (MC-14640, MC-14946).
- **Deviation 4 (preset model `'custom'`): VALID.**
  - `modellist.ts:557-560` defines `id: 'custom'` with `format: LLMFormat.Plugin`, and `isPluginModel` returns true for that format (`pluginModel.ts:8-10`).
  - Does the test prove SA7 rather than an unbound run? I applied a mutant that keeps the plugin model but passes `toolFree: false` into the `grantsPausedFor` call. `plugin_model_opens_no_run_and_paused_reason` then **FAILS** (KILLED).
  - So the run is bound to the assistant, and only the `toolFree` route prevents the list and open. The test also shows the reply runs (`h.request` called, `status: 'sent'`).
- **Scenario 7: Android or web. No list call and no notice.**
  - The producer condition includes `grantsAvailable()`, and `listFolderGrants` short-circuits as well. On such a page `grantRun.run` stays null, so no close is sent.
  - `unsupported_skips_silently` asserts that the spy over `listFolderGrants` is never called and that there is no notice (MA11 rig).
- **Deviation 2 (no wire test for schedules and sub-tasks): ACCEPTABLE.** The plan classed A-T5c as C (passes before and after). The structural fact (a single `openFolderRun` caller) is verified by grep above, and the read-only drop is MA7-killed.
- **Deviation 3 (A-T8 is a weak guard): ACCEPTABLE.** The plan classed it C. It asserts that the loop's grants keep their identity and that no further open happens after a mid-run unbind.
- **Deviations 1, 5 and 6: ACCEPTABLE.**
  - 1 implements Gate 1 advisory 1, and the `finally` stays await-free.
  - 5 is a model-facing function instead of a constant.
  - 6 duplicates the `grantsAvailable()` check for MA11.
- **The F1 flips are exactly the intended change.** The flips:
  - `folderApproval.test.ts` C1: 2 rows;
  - `folderclient.test.ts` C2: 2 rows;
  - `toolGateFolderGrant.test.ts`:
    - A5: 3 tests (ended handle, unknown handle, Once spent);
    - A8: 2 (preview delete, hash wait);
    - A12: 2 (preview seal, hash seal).
  - Each flip changes only `refusedToolContent` to `folderChangedContent`, and the `no-folder` reason to `folder-changed`.
  - The A5 Once-spent flip was not named in the plan's F1 list. It follows from the specified mapping, because the spent Once handle answers `grant-expired`. MC-14948's "access ended" covers it.
  - No other assertion in those files changed, apart from the added A-T9 block.
- **PT-T3c: pre-existing, and not caused by this diff.**
  - Mechanism: UC loads `pageCanNotify` through an unawaited dynamic import at module load (`UC:226-229`), and `remind = pure && canNotify().ok` reads it (`UC:2113`). PT-T3c resets modules in `boot()` and sends without waiting for that import, so under load the probe is still the default `{ok:false}`.
  - The test is unbound with no assistants, so no grant code runs in it. The diff can only shift timing, through UC's larger static graph.
  - Directory-wide runs:

    | Snapshot | Runs | PT-T3c failed |
    |---|---|---|
    | Worktree with the diff | 1 | 1 |
    | Scratch copy with the diff | 1 | 1 |
    | Scratch copy at base | 2 | 1 |
    | Scratch copy with the diff, plus a wait in the test | 1 | 0 |

    The wait is `await import('../schedules/pageCanNotify'); await new Promise((done) => setTimeout(done, 0))`, added just before PT-T3c's send.
- **Comments and style (AGENTS "Implementation traps"):**
  - no repository line numbers and no investigation history in comments;
  - CRLF is consistent in all 20 changed or new non-locale files (CRLF count equals LF count);
  - no `any`;
  - `as never` on the read-only page mode follows existing precedent (17 files).
  - The only finding here is E1.

## Mutant results (executed in scratch copy `g2scratch\tree`)

Each mutant was applied by exact string replacement (one match asserted), the named test file was run, and the original bytes were restored. After all runs, the scratch UC and `folderGrants.ts` hashes still equal the worktree's: `0f65fa1c…` and `73229fd6…`.

| Mutant | Mutation | Result | Failing tests |
|---|---|---|---|
| MA1 | `workspaceFolder: false` | KILLED | `workspace_folder_present_or_missing_pauses_grants` |
| MA2 | `resolvedKind === 'bound'` | KILLED | same |
| MA6 | remove the top-level probe registration | KILLED | `run_probe_true…`, `two_overlapping…`, `refused_send…` |
| MA14a | decrement twice | KILLED | `two_overlapping…` |
| MA14b | decrement before close | KILLED | `run_probe_true…` (read inside close) |
| MA17 | increment right after `prepared` destructure; original removed | KILLED | `refused_send_leaves_probe_false` |
| MA13 | delete the entry at the first end | KILLED | overlap test plus the count unit test |
| MA16 | `new Map` | KILLED | `probe_change_reruns_effect` |
| MA9 | `grant-expired` no longer `grant-ended` | KILLED | A5 x2, A-T9 x2 |
| MX-close-dropped | remove the close | KILLED | A-T4, A-T7 x2 |
| MX-plugin-toolFree-ignored-at-call | `toolFree: false` at the call | KILLED | `plugin_model_opens_no_run_and_paused_reason` |
| MX-no-abort-check-after-open | skip the abort return after the open | KILLED | A-T4, overlap (timeout) |
| MX-entries-no-subject-check | drop the subject check in `grantRunEntries` | KILLED | entries unit test |
| MX-held-run-after-entries | set `held.run` after `grantRunEntries` | **SURVIVED** | (IA9 untested; see N1) |

I did not re-run MA3, MA4, MA5, MA7, MA8, MA10, MA11, MA15, MA18, MA19 or MA20. I inspected their tests' assertions against the mutation sites:
- MA4 against the rights filter in `advertisedForGrants`;
- MA5 against the enum assertions;
- MA7 against `read_only_scope_drops_grants`;
- MA8 against `two_subject_list_keeps_own` (which asserts the `folder_run_open` args);
- MA10 against the second-send empty notices;
- MA11 against the spy;
- MA18 against the 32-newest assertion;
- MA19 and MA20 against the label tests.

Each assertion targets its mutant, so their kills rest on the implementer's table plus this inspection (REASONING, not re-executed).

## Non-blocking improvements (advisory)

1. **N1: IA9 has no test.**
   - The mutant MX-held-run-after-entries survives. If `grantRunEntries` throws, the run would leak natively until the next page reset. Example causes: the lazy `folderUndo` import fails, or `folderRootKey` rejects.
   - The code is correct today. The plan named no mutant for IA9.
   - A test whose `folder_run_open` reply carries a handle while `folderRootKey` is mocked to reject would pin it. Benefit: protects the one ordering that keeps the leak closed. Cost: one rig test.
2. **N2: PT-T3c race (pre-existing).**
   - Make the test wait for UC's `pageCanNotify` load before sending, as the diagnostic above does, so CI shards stop flaking.
   - It is adjacent and test-only, so the owning session may fold it into this PR or file it.
3. **N3: the de-dup `Set` can swallow a notice.**
   - `openRunGrants` marks a refusal as told before the caller checks `utilityConversation.runId === run.id`. If the user switched chats during the open, the notice is never shown for that chat for the rest of the page's life.
   - Benefit of a fix: the notice reaches the chat. Cost: return the keys and add them only when shown.
4. **Carried from Gate 1 advisory 2, unaddressed and still optional:** a per-grant `grant-expired` from the open reads "can't be opened".
5. **Duplicate aliases fail closed.**
   - Labels `docs`, `docs`, `docs (2)` give two `docs (2)` aliases. `folderTargetOf` then matches two entries and refuses, so the outcome is fail-closed and no wrong folder is reached.
   - B refuses duplicates at add. No action needed in A.

## Rebuttals from the previous round
None. This is Gate 2 round 1.

## Accepted limitations checked (not findings)
- **MC-14949** (scope cut, follow-up #2679): schedules and sub-tasks stay grant-free. Not used as a criterion.
- **DESIGN Risk 9:** workspace runs of an assistant also count. The count still increments, and that fails closed.
- **Plan risk (b):** the probe goes false when the close is issued. E1 is only about the comment's wording.
- **Plan risk (c) and P6:**
  - a delete or restore during a write preview, or while waiting on the hash, now reads "folder access changed";
  - the client backstop (`folderclient.ts:576`) keeps `refusedToolContent` content with a `folder-changed` tag.
  - Both are as accepted at Gate 1.
- **MA12 EQUIVALENT-UNTIL-C:** accepted at Gate 1, and `grantAlias` still returns `label`.
- **SA10 loop continuation:** evidenced by the `refused` tag only. The live counterpart is R-row work in Stage F.

## Maintainer questions
None.

## Evidence

### Snapshot
- Worktree `C:\Projects\RisuAI\.claude\worktrees\folderA`, HEAD `c00b489ee`, with the uncommitted diff:
  - 17 tracked files modified, plus 7 non-English locale files that the translator is editing concurrently (out of scope);
  - 3 untracked tests.
- SHA-256 of the reviewed diff, excluding the 7 locale files (`%TEMP%\folderA\g2scratch\reviewed.diff`): `9EA40481…832F5`.
- New test hashes:
  - `utilityGrantRun` `CF691CA66222DFAE…`;
  - `advertisedForGrants` `360A2E4337E85741…`;
  - `folderGrantRunCount` `9753D9C95DF37EEE…`.
- `git status` at the end matches the start. No repository file was touched by this review.

### Runtime
- Node with vitest 4.1.12 through the worktree's `node_modules` junction to `C:\Projects\RisuAI\node_modules`.
- svelte 5.57.3 (patched per `vitest.config.ts`).

### Commands and results
- Targeted run (worktree), `node node_modules/vitest/vitest.mjs run` over 10 files: `utilityGrantRun`, `advertisedForGrants`, `folderGrantRunCount`, `toolGateFolderGrant`, `folderApproval`, `folderclient`, `ToolApprovalLog`, `ToolStepList`, `folderGrants`, `folderUndoRunGrant`.
  - Result: exit 0, **10 files, 210 tests passed**.
- Broad run (worktree): `src/ts/process/utility src/ts/process/mcp src/lib/Utility src/ts/bootstrap.folderGrants.test.ts`.
  - Result: 514 files and 11068 tests, with **1 failure, PT-T3c (canNotify true)**.
  - localeParity was not in this set.
- svelte-check (worktree), `node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --output machine` with an 8 GB heap.
  - Result: `COMPLETED 12281 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS`. The warnings are only in `WindowedSegment` harnesses, the `Hold*` fixtures and `tsconfig.json`, none in changed files.
  - The locale files were mid-translation at that moment.
- Base comparison: a scratch copy with the 24 diff paths restored by `git show HEAD:<path>` and the 3 new tests removed. The UC blob hash equals the HEAD blob (`6f8e56e9…`).
  - The broad set was run twice there: PT-T3c passed, then failed.
  - Both scratch copies also show 7 environment-only failures in both snapshots (native-name parity, vector producer, headers): scratch lacks `src-tauri` sources and scripts. These do not occur in the worktree run.

### Artifacts (all outside the repository)
`C:\Users\yor42\AppData\Local\Temp\folderA\g2scratch\`:
- `tree\` and `base\`: scratch copies with a `node_modules` junction. `tree\…\pureToolsRun.svelte.test.ts` carries the PT-T3c diagnostic edit (original saved as `.orig`).
- `mutate.ps1` and `mutants\*.txt`, including `summary.txt`.
- `run1.txt`, `run2.txt`, `base.txt`, `base-broad.txt`, `base-broad2.txt`, `tree-broad.txt`, `tree-diag.txt`, `check.txt`, `reviewed.diff`.

### Execution versus reasoning
- Executed: the mutant kills above, the test runs, svelte-check, and the PT-T3c base and diagnostic comparison.
- Reasoning (source trace):
  - the scenario traces;
  - the native `run_open` and `step4` behavior (`grants.rs`, read and not run);
  - the kills of the mutants I did not re-run.
- All execution is mocked at the invoke wire. No native or live path is proven here; that is Stage F work.
