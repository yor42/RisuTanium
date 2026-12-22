[EDITORIAL]

# Gate 1, round 1: #2671 Stage A "run producer" (PLAN-A.md)

Reviewer: opus-reviewer (fresh, independent), 2026-12-22. Under review: `%TEMP%\folderA\PLAN-A.md` (designer, by reference to `Agents/stages/2636/DESIGN.md` r5 "Stage A").
Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\folderA`, HEAD `4a36fb39a`, `git status` clean. Read-only review. No tests were run: the worktree has no `node_modules`, and Gate 1 judges the plan. Every claim below is a source reading (REASONING over cited source), except where it names a resolved dependency file.

## Summary

The plan realizes DESIGN Stage A correctly and completely at the current base. I re-opened the source for the four named failure scenarios and found no path in the planned mechanism that breaks them:
- a workspace-folder chat holding handles;
- another subject's grant entering the run;
- a handle outliving its run;
- Undo turning available while a second run is live.

I verified P1-P8 in source. Each is accurate. The designer also correctly caught that DESIGN's "a `utilityRefusal` send" rig cannot kill MA17. I verified each named G test against its mutant site. The kills hold, with one rig hazard (F2) and one ambiguity about which rig carries which kill (F3).

The one inaccuracy that would mislead the coder is the "existing tests whose expectations A changes" list (F1). It says A8 is unchanged, but four existing tests in A8 and A12 flip. The behavior itself is the one the plan accepts in risk (c), so F1 is EDITORIAL.

No SUBSTANTIVE finding, no new-risk hold and no Maintainer question.

## Findings

### F1 (EDITORIAL): the list of changed existing tests is wrong about A8 and misses A12
- The plan says: "`toolGateFolderGrant.test.ts`: A5's two root-check tests … A8 is unchanged, because its step comes from the gate's `folderTargetHolds` refusal."
- That holds only for the first A8 test (`toolGateFolderGrant.test.ts:450-464`). That test is refused at `toolAuthorize.ts:505-506` with `refusal(refusedToolContent, 'no-folder')`.
- Four other existing tests reach `'grant-expired'` by another path. Their literals do not contain `'grant-expired'`, so the planned grep ("grep `'grant-expired'` and `'bad-handle'` in `*.test.ts`") misses them:
  - `:466-482` (A8, subject deleted while the preview reads). The path is `folderGate.ts:317-318` `codeStop('grant-expired')`, then `folderStopDecision` (`toolAuthorize.ts:327-331`), then `folderWriteCodeContent`/`folderCodeTag`. After A, the content is `folderChangedContent`, not `refusedToolContent`, so the assertion at `:477` flips.
  - `:498-512` (A8, subject deleted while an approved write waits on its hash). The path is `folderUndo.ts:581-585` (`holds()` false), giving `{kind:'code', code:'grant-expired'}`, then `folderclient.ts:533`. After A, both `:510` (text) and `:511` (`reason: 'no-folder'`) flip.
  - `:547-563` (A12, seal taken during the preview): the same path as `:466`; `:558` flips.
  - `:565-578` (A12, seal taken while waiting on the hash): the same path as `:498`; `:577` flips.
- These flips match the behavior risk (c) accepts: "A delete or restore during a write preview now reads 'folder access changed'". The write-after-hash case is the same class, though the plan does not mention it. So this is a misstated test list, not a misunderstood behavior.
- Closure: the plan's list names these four tests as flipping to folder-changed, both content and tag. It also tells the coder that the grep is a lead, not the full list. The targeted runs of `toolGateFolderGrant.test.ts`, `folderclient.test.ts`, `folderApproval.test.ts`, `folderWriteScenarios.test.ts` and `folderUndoRunGrant.svelte.test.ts` are the check.

### F2 (EDITORIAL): an unstated rig constraint decides whether MA6 can be killed
- `resetFolderGrantsForTests()` sets `runProbe = null` (`folderGrants.ts:555-559`), and an existing test pins that behavior (`folderGrants.test.ts:606-608`).
- The plan registers the probe once at UC module top level. A UC rig that calls `resetFolderGrantsForTests()` in `beforeEach`, which is common in grant suites (`assistantDeleteGrants.svelte.test.ts:65`, `folderGrants.test.ts:65`), removes UC's registration after the first test. A-T7's "probe false after finally" then fails on correct code.
- The obvious workaround is for the test to call `setFolderGrantRunProbe((s) => folderGrantRunCount(s) > 0)` itself. That registers a test-owned probe, and **MA6 survives**: deleting UC's registration no longer changes anything.
- The plan should pin the rig as follows:
  - `utilityGrantRun.svelte.test.ts` never calls `resetFolderGrantsForTests()` and never registers a probe;
  - the A-T7 rows read only `folderGrantSubjectRunning`.
- Also state whether `resetFolderGrantsForTests` clears `runCounts`. Recommended: yes, while keeping its probe-clearing behavior. Otherwise a test that fails mid-run leaks a count into the next test in that file.
- `utilityFolderRun.svelte.test.ts` (the declared clone source) does not reset grants (`:106-129`), so the default clone is safe. The hazard comes from the obvious "fix" when the coder adds a reset.
- Closure: the rig constraint is written into the plan, and the MA6 scratch run is reported as killed by `run_probe_true_from_run_start_to_finally` with no test-side probe.

### F3 (EDITORIAL): A-T1 names rigs that cannot kill MA8 and MA18
- MA8 (drop the `subject` filter) and MA18 (drop the `OPEN_GRANTS_MAX` slice) mutate `openRunGrants` in UC.
- A-T1 lists `two_subject_list_keeps_own` and `list_capped_newest_first` together with the unit file `advertisedForGrants.test.ts`. That file uses `listFolderGrants` plus the real `grantRunEntries` plus `buildTurnScope`, and never runs `openRunGrants`.
- Only the UC-rig half, which asserts the `folder_run_open` `grants` argument, can kill either mutant. A coder who puts these two cases only in the unit file gets surviving mutants.
- Closure: the A-T1 row assigns `two_subject_list_keeps_own` and `list_capped_newest_first` to the UC rig and asserts the exact `folder_run_open` args: own subject only, newest 32, in order.

### F4 (EDITORIAL): risk (a) misstates when the delete step is registered
- Risk (a) says a static UC import "loads its delete-step registration earlier".
- Importing `folderGrants` registers nothing. Registration is the explicit `registerFolderGrantsDeleteStep()` call in `bootstrap.ts:126`. The run of `assistantDeleteGrants.svelte.test.ts` that the plan asks for is still a reasonable compatibility check.
- Closure: reword the risk, or drop it.

## Specific judgments requested

- **P1-P8: all VERIFIED at HEAD.**
  - P1: `grantsAvailable` is private (`folderGrants.ts:79`).
  - P2: `OPEN_GRANTS_MAX = 32` (`grants.rs:45`), and more than 32 gives `Invalid` (`:876`); the native test is at `grant_tests.rs:1094-1096`.
  - P3: `folderRootKey` is async (`folderUndo.ts:330`), and folderUndo's own comment at `:1205` says it loads `folderConsent` lazily.
  - P4: the rights are `string[]` (`folderGrants.ts:47`).
  - P5: equivalence holds while `FolderGrantView` has no `name` (`:29-38`).
  - P6: `folderclient.ts:576` reads `folderCodeTag('grant-expired')`.
  - P7: `listFolderGrants` returns `UNSUPPORTED` before any invoke (`:320-323`).
  - P8: the three read-only callers pass `readOnly: true` (`schedulePrepare.ts:323`, `scheduledRun.ts:439`, `subRun.ts:56`), and `buildTurnScope` forwards `grants` (`turnScope.ts:37`).
- **Step text without "; not run": ACCEPTED.**
  - MC-14948 says "its step says folder access changed". The sibling refused labels are bare lowercase phrases ("folder not found", "server changed", `en.ts:7817-7821`), and the refused outcome already carries the "not run" meaning.
  - ui-copy checklist item 3 and the philosophy's "do not narrate" both favor the shorter text.
- **MA12 EQUIVALENT-UNTIL-C: ACCEPTED.** `grantAlias` and `grantRunEntries` live in the same module, so an ESM spy cannot see the internal call. Before C, no view field differs from `label`. Handing it to C-T7 ("entries through `name`") is the right closure.
- **MA11 spy rig: ACCEPTED.** P7 makes the mutant invisible at the wire.
  - A `vi.mock` that uses `importOriginal` and spreads the module keeps one module instance. `runCounts`, the probe and the seal stay shared, because the exported functions close over the original module's bindings. Only `listFolderGrants` is wrapped.
  - Proportionality: this is an implementation-detail assertion for a cheap rule, so keep it to that one case.
- **The A-T7 refused-send rig is valid for MA17.**
  - Path: `prepareSend` returns `go({persist:false, available:false})` at `UC:1430-1431`, after every prepare-time refusal. `runSendWith` destructures at `UC:1741`, passes the stale, busy and cannot-save checks, and returns at `UC:1911-1913`, which is before the inner `try` at `1939`. MA17 (increment at 1741) leaves the count at 1, so the probe stays true and the test fails. The correct code never increments.
  - The designer's correction also holds. `model: ''` is refused inside `prepareSend` through `resolvePresetCopy`, which calls `utilityRefusal` (`UC:1216-1218`), which happens before 1741. So DESIGN's "a `utilityRefusal` send" could not kill MA17.
- **Whether each G test fails under its mutant (source-checked):**
  - **MA14b** is killed by reading inside the close reply. The call chain is synchronous up to the wire's `reply()`, so the reply runs before the next statement of the `finally`:
    - `closeFolderRun`, then `grantCall` (an async function, synchronous up to `await invoke`);
    - then `@tauri-apps/api/core` `invoke`, which is `return window.__TAURI_INTERNALS__.invoke(...)` (resolved `node_modules/@tauri-apps/api/core.js:327-329`, v2.12.1);
    - then the `folderWire.ts:68-73` override, which calls `folderWire.reply(...)` synchronously.
  - **MA14a and MA13** are killed by the cross-chat overlap. `newUtilityConversation` calls `stopUtility()`, then `clearOpenConversation()` sets `runId = null` (`UC:2664-2665`, `:1136`). `startUtilityRun` admits a new conversation while the aborted run unwinds (`utilityRuns.svelte.ts:87-109`).
    - A same-chat overlap cannot happen with the planned placement, because `runId` is cleared only at the end of the finally (`UC:2406-2408`). The plan's rig correctly uses a second chat.
  - **MA16**: the svelte 5.57.3 `SvelteMap.has`/`get` track `#version` for a missing key (resolved `node_modules/svelte/src/reactivity/map.js`), and vitest resolves the `browser` condition (`vitest.config.ts:36`). The `[false, true, false]` sequence is therefore observable, and a plain `Map` gives `[false]`.
  - **MA9**: `rig.fake.expire` makes every handle call, including `folder_check_root`, answer `grant-expired` (`folderWriteFake.ts:152-158`, `:237-238`).
  - **MA15**: the gate has only one `folderTargetCheck` (`toolAuthorize.ts:553`) and does not re-check after the ask. A handle expired inside `onAsk` is therefore first seen in `writeHeld`/`seeHash`, then `folderclient.ts:533` `folderCodeTag`.
  - **MA1, MA2, MA3, MA4, MA5, MA7, MA10, MA19 and MA20** follow directly from the cited sites.
  - **MA6**: see F2. **MA8 and MA18**: see F3.
- **en.ts strings against ui-copy: no finding.**
  - The strings use straight quotes and American spelling. They follow the existing `folderNotFoundNotice` pattern ("…, so this reply runs without it.", `en.ts:6483`), state the outcome without narrating internal checks, and add no caveat.
  - Each notice renders as plain text (`UtilityScreen.svelte:689-690`, keyed by index, so duplicate keys cannot throw).
  - The translator and `localeParity` are planned.
- **Stage C intrusion: none.**
  - A uses `FolderGrantView` only as a type and reads `id`, `subject`, `label`, `canon`, `duration` and `at`, which C keeps. A does not touch `parseList`, `parseGrant`, the views or the wrappers.
  - `grantAlias` is the sanctioned whichever-lands-first helper (DESIGN "Shared-file serialization"). Exporting `grantsAvailable` and adding `OPEN_GRANTS_MAX` and the count are additions to disjoint functions.

## Failure scenarios (brief): source trace

- **Workspace-folder chat holds handles: does not occur.**
  - The producer runs only when `paused === null`, which needs `resolvedKind ∉ {bound, missing, unavailable}` with a workspace (the `workspaceFolder` predicate). `missing` includes `resolveRunFolder`'s catch (`UC:117-120`), so it fails closed.
  - Belts: the workspace branch adds grant tools only when `folderTools` is empty, and `folderTargetOf` returns null for folder plus grants (`folderApproval.ts:139-141`).
  - A consented-but-missing folder is `missing`, so it is paused (MC-14946).
- **Another subject's grant: three layers.**
  - TS filter in `openRunGrants`;
  - native `run_open` refuses another subject's grant with `BadHandle` (`grants.rs:889`);
  - `grantRunEntries` skips views of another subject, and `folderRunSubjectOf` voids a mixed run (`folderApproval.ts:119-125`).
- **Handle outlives its run: does not occur.**
  - `held.run` is set right after the open's await (IA9), and the close sits in the inner `finally`, which covers the abort return, all-refused, throw and normal end.
  - Native `run_close` drops the handles (`grants.rs:963-966`). A late call on a dropped handle answers `bad-handle`, which A maps to folder-changed.
- **Undo during a second live run: does not occur.**
  - The count increments on the inner `try`'s first statement, after all eight early returns. It decrements once, after the close is issued, and the entry is deleted at 0. The counter is a `SvelteMap`, so the probe is reactive.
- **Stale handle: refused, and the loop continues.**
  - Native handle resolution answers `GrantExpired` on a `rev` mismatch (`grants.rs:556-558`). The two mapping sites turn `grant-expired` into `refused`/`folder-changed`.
  - `refused` never counts toward the error cap (`toolLoop.ts:298-306`), so the loop continues.
- **Grants into schedules, sub-tasks, read-only scopes or plugin runs: does not occur.**
  - Schedules and `subRun` build scopes without grants, and `buildTurnScope` drops grants for `readOnly` (MA7). The child loop of `runSubTask` has no `grants` field (`subRun.ts:51`), so `folderTargetOf(child)` returns null.
  - A `toolFree` run builds `{mode, workspace:null}`, and the producer is skipped by `'plugin-model'`.
  - MC-14946 asks this Gate 1 to confirm the no-tool-channel premise. It is CONFIRMED at HEAD: the v2 `PluginV2ProviderArgument` has no tool field (`plugins.svelte.ts:385-396`), `addProvider` returns `{success, content, noRetry?}` (`:918`), and the v3 `ProviderArguments`/`ProviderFunction` have none either (`risuai.d.ts:1252-1297`, `:2248-2252`).
  - No refusal in the plan reads the provider (MC-14640).
- **Android/web: no list call, no notice.** The producer is gated on `grantsAvailable()`, and `listFolderGrants` short-circuits as well.

## Rebuttals from the previous round
None. This is round 1 of this plan's Gate 1.

## Accepted limitations checked (not findings)
- MC-14949 (scope cut, follow-up #2679): schedules and sub-tasks stay grant-free. It is not used as a criterion here.
- DESIGN Risk 9: workspace-chat runs of an assistant also hold grant Undo. It fails closed, and its invariants hold in the plan.
- SA10 loop continuation is evidenced by the `refused` tag, not by a live loop. Recorded in the plan; the R-row counterpart is in stage F.

## Non-blocking improvements (advisory)
1. **Make the end of a grant run robust against an earlier throw in the `finally`.**
   - If any earlier statement in the inner `finally` throws synchronously (`run.end`, `endRunServerClients`, `endAllowance`), the close and the decrement are skipped.
   - The count would then stay above 0 until reload, so grant Undo waits (fail-closed), and the native run lingers until the next page reset.
   - Fix: put `closeFolderRun` and the decrement first in the `finally`, or wrap them in their own `try/finally`. That costs one nesting level.
2. **Treat a per-grant `grant-expired` refusal from the open as silent, or as "removed", instead of "can't be opened".**
   - Native `run_open` answers `GrantExpired` for a grant that vanished between the ungated list and the gated open (`grants.rs:888`, `:947`). Two cases reach it:
     - a revoke in that window;
     - a previous page's Session grant, when the boot reset (`folderGrantsAtBoot`, `folderGrants.ts:490-498`) has not yet succeeded and `gatedCall`'s retry of the reset drops it.
   - Today such a grant shows "The folder "X" can't be opened". Both cases are rare.
3. **`resetFolderGrantsForTests` should also clear `runCounts`** (see F2).
4. **For stage G:** the probe exists only after UC is loaded. Until then, `folderGrantSubjectRunning` answers true, so grant Undo waits. G's brief should check that every Undo surface sits on a page where UC is already imported, or accept the fail-closed wait.

## Simpler path (MC-777, advisory)
None found.
- The per-subject TS count is the smallest seam that meets the synchronous probe, and the r4 second-reject re-check already compared it with reading native state.
- The folder-changed rule is two switch arms plus one new `FolderRootCheck` value.
- The only simplification worth taking is to fold the close and the decrement into one local `endGrantRun()` in the `finally` (advisory 1). That reduces the ordering surface that MA14b guards.

## Maintainer questions
None.

## Evidence
- **Commands:**
  - `git log -1` gives `4a36fb39a`; `git status --short` is empty (clean).
  - `Test-Path` confirms the named rig files exist: `hybridAppDataRun`, `utilityServerListing`, `subRun`, `ToolApprovalLog`, `ToolStepList` and `localeParity` tests.
  - The worktree has no `node_modules`. Dependency source was read from the main checkout's `node_modules`: `@tauri-apps/api` 2.12.1 `core.js:327-329` and `svelte` 5.57.3 `src/reactivity/map.js`. That these versions match the worktree's lock was not checked.
- **Execution vs reasoning:** nothing was executed. Every mutant-kill judgment is a source trace and stays DESIGNED, NOT DEMONSTRATED until the Gate 2 scratch runs.
- **Enumerations:**
  - `buildTurnScope(` non-test callers: 5 matches, COMPLETE.
  - `advertisedFor(` non-test callers: `turnScope.ts:36` only, COMPLETE.
  - `folderTargetCheck`/`folderTargetHolds` uses in mcp: 2 call sites, COMPLETE.
  - Tests with `reason: 'no-folder'`: 4 test files (`ToolStepList.svelte.test.ts` 2, `folderApproval.test.ts` 6, `folderclient.test.ts` 2, `toolGateFolderGrant.test.ts` 5) plus 1 match in source (`folderApproval.ts`); 16 occurrences in 5 files, all listed, COMPLETE for that literal. The test files that flip without the literal are found through F1's paths, PARTIAL: the indirect `grant-expired` paths in `folderWriteScenarios` and `folderUndoRunGrant` were not traced.
- **Artifacts:** this file only. No scratch code was written, and no repository file was touched.
