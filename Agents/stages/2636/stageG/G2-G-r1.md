[EDITORIAL]

# Gate 2 review, stage G (#2674), round 1 (opus-reviewer, 2026-12-22)

## Summary
- **Verdict: [EDITORIAL].** I found no SUBSTANTIVE finding, and there are three EDITORIAL findings (F1-F3). None of them touches undo authority, the grant security boundary or the journal.
- **Both changed contracts hold against source and execution.**
  - Undo authority over persisted journal entries: the listing twins are display only. The action path is still `startGrant` → `findFolderUndoGrant` → `openUndoRun` → native, with the engine filtering by owner and rootKey.
  - Grant access boundary: IG1-IG4 hold (detail under "Contract checks").
- **Snapshot:** worktree `C:\Projects\RisuAI\.claude\worktrees\folderG`, HEAD `b0050d0af`. The change is 24 modified files plus 3 new source/test files, `Agents/mc/folderG.md` and `Agents/stages/2636/stageG/`. My diff hash was `DF2F2D56…FE884` before and after my mutant runs (identical).
- **Executed:**
  - The targeted suites: 249 files, 8683 passed, 1 skipped, exit 0. This includes localeParity, so the locales are in.
  - svelte-check: 0 errors. Its 9 warnings are all in files this change does not touch.
  - 12 mutants, 10 of them killed. The two survivors are reported as F2 (a test gap) and as an equivalent mutant (no finding).
  - Every in-place mutant was reverted byte-exact.

## Findings

### F1 (EDITORIAL): the Japanese accessible name of the toggle does not contain its visible label
- **Contract:** label-in-name. B's own `*For` aria-labels start with the visible text, and English does the same: `folderRecentChanges` "Recent folder changes" against `recentChangesFor` "Recent folder changes: {name}".
- **Observed:**
  - `src/lang/ja.ts`: `folderRecentChanges` is `最近のフォルダの変更`, but the new `recentChangesFor` is `` `最近のフォルダー変更: ${name}` ``.
  - The visible label is therefore not a substring of the accessible name, so a voice-control user saying the visible text does not match it.
  - ko, cn, zh-Hant, de, es and vi all match.
  - TR-G already flags the ja folder spelling as low confidence.
- **Fix (translator, one string):** `` recentChangesFor: (name: string) => `最近のフォルダの変更: ${name}` ``. Alternatively, make both strings use the same form.
- **Follow-up class:** known-limitation, unless fixed in this PR with a check only. No re-review.

### F2 (EDITORIAL): the copy check of `grantReplyUndoAvailable` is not pinned by any test
- **Mutant OM2, which survived:** in `grantReplyUndoAvailable` I added `if (scope.steps.length > 0) { return true }` right after `replyScope(...)`, so the reply counted as available without `stepHasCopies`. `folderUndoGrant.test.ts` and `ToolStepListGrantUndo.svelte.test.ts` both stayed green (54/54).
- **Consequence:** this rule is display only. An "Undo this reply" could show for a reply whose steps hold no copy, and the engine's pre-check still decides what is restored. Authority is not affected.
- **Closure:** add one `grant_reply_available_by_sub_rootkey_run` case with a no-copy grant step that expects `false`. For example, write over the copy limit, or use `undo: 'skip'` if the writer supports it. Then re-run OM2 to show it fails.
- **Follow-up class:** known-limitation, or fixed in this PR with a check only.

### F3 (EDITORIAL): two edited doc comments break the surrounding wrap width
- The module comment in `src/lib/Utility/folderUndoRun.svelte.ts` (the line ending "…MC-13512), one flight at a time, and the controller that drives the engine's pre-check, its conflict panel") is about 200 characters long. The rest of that block wraps near 125.
- The edited line in the `FolderUndoPanel.svelte` doc comment does the same.
- Both state invariants and cite no line numbers, so their content is fine. Rewrap them by hand ("match surrounding style").
- **Follow-up class:** known-limitation, or fixed in this PR.

## Rebuttals from the previous round
- None. This is Gate 2 round 1. The Gate 1 amendments are checked below.

## E1-E7 (Gate 1 binding amendments)

| Item | Applied | Evidence |
|---|---|---|
| E1 no `$bindable(false)` | Yes | `ManagerFolderUndo.svelte` takes the callback prop `onundoable`, and the parent does `onundoable={(value) => { undoable[row.id] = value }}`. G-T3 mounts it without error. |
| E2 text assertion first | Yes | `expectGrantLine` runs `not.toBe(folderNotBound)` before `grantRefusalLine`. The `stale_click_shows_grant_line` order is the same. My MG10c run failed on exactly that assertion: `expected 'This folder is not linked on this dev…' not to be …`. |
| E3 relist without the modules | Yes | The `ManagerFolderUndo` effect reads `folderGrantRunCount(subject)` and `folderGrantsSnapshot()`. `folderGrantUndoBlocked` is used only for `disabled` and the handler. The tests `remove_line_follows_a_run_without_opening_the_list` and `a run of the subject that journals a change and ends…` exist, and MA16 kills the latter. |
| E4 MG2 through `disabled` | Yes | The tests assert `disabled`, plus `precheckGrantFolderUndo` not called and no `folder_run_open`. A click on a disabled button dispatches nothing in jsdom, so the handler re-check is rightly described as defence in depth. |
| E5 MG4b/MG4c | Yes | The fixture has A at R and at R2. `listGrantFolderUndo(SUB, otherKey)` gives only `a2`, and `grantReplyUndoAvailable(SUB, rootKey, 'r2')` is false. MG4b is killed (my run). |
| E6 plumbing | Yes | The G-T3 `vi.mock` spreads `importOriginal` and overrides only `listGrantFolderUndo`. New tests are labelled NR. `data-part="manager-folder-undo"` is on the component root, which holds the toggle, the Undo buttons and `FolderUndoPanel`. |
| E7 comments | Yes | Both the `FolderUndoPanel` and controller comments now name the grant rule (wrap width: F3). No code comment repeats the wrong `ownsEntry` citation. |

## Contract checks (scenarios from the brief)

- **No live grant of the same subject and rootKey.**
  - **Display layer:**
    - `listGrantFolderUndo` and `grantReplyUndoAvailable` answer empty/false when `findFolderUndoGrant(sub, rootKey) === null`.
    - `findFolderUndoGrant` (`folderUndo.ts:1257-1275`) requires the same kind and id, state ok/unchecked and an equal root key.
    - MG1 is killed by two tests (my run).
  - **Action layer:** unchanged. `startGrant` looks the grant up live (`folderUndoRun.svelte.ts:174`) and then calls `openUndoRun`.
- **Another subject.**
  - The listing predicate is `ownsEntry(entry, { kind: 'grant', sub })` (`folderUndoPlan.ts:179-184`).
  - My own mutant OM8 (predicate `entry.owner !== undefined`, which accepts any subject) is killed by `grant_undo_lists_by_sub_rootkey` and `grant_undo_unavailable_after_revoke`.
- **IG4 (workspace ref versus grant ref).**
  - `ToolStepUndo` is a discriminated union. The workspace variant keeps `kind?: 'workspace'`.
  - `folderclient.ts` builds a grant ref only in the `target.kind === 'grant'` arm. `FolderTarget` has exactly two kinds (`folderApproval.ts:113`).
  - The step list keeps refs, maps, reply sets and controller calls separate.
  - The workspace listing now uses `ownsEntry(entry, ws)`, i.e. `owner === undefined && ws === ws`, which is equivalent to the old `entry.ws !== ws` skip because grant entries carry `ws: null`. The new guard test covers it.
  - `workspace_precheck_of_grant_entry_is_empty_scope` pins the engine side.
  - **storedStep:** the allow-list drops all ref fields. The new conversationStore guard checks that `entry-2`, `asst-secret`, `rootkey-secret`, `run-2` and `alias-secret` are absent.
  - Live steps reach only `utilityConversation.steps` (`utilityConversation.svelte.ts:2245-2249`), and the sub-run hook keeps only names (`subRun.ts:53`). The tag travels in a `WeakMap` side channel (`toolLoop.ts:237-248`), never in content sent to the model.
  - **OM7 (my mutant) survived:** dropping `kind !== 'grant'` from the workspace `undoRefs` filter changes nothing observable. `stepUndo` independently returns null for grant refs, and `getFolderConsent(undefined)` gives no canon. This is an equivalent (redundant-guard) mutant, not a gap.
- **IG3 (a live run of the subject).**
  - Every grant control reads `folderGrantUndoBlocked(sub)`: the step Undo, the reply Undo and the manager Undo. That read goes through A's `SvelteMap` count (`folderGrants.ts:340-362`).
  - The handlers re-check, and `startGrant` and `choose` re-check after every await.
  - **MA16** (`SvelteMap` → `Map`) is killed by three tests (my run). The kill comes at the first assertion that the controls are disabled after start (`ToolStepListGrantUndo.svelte.test.ts:325`, `ManagerFolderUndo.svelte.test.ts:192`). The re-enable assertion at :340 runs with no other state change, as SG3 requires.
  - Overlapping runs (two starts, one end, still disabled) are covered in both surfaces. Unwinding of a stopped run is A's count semantics (A-T7), and G consumes them unchanged.
- **IG1 (the only opener).**
  - `openUndoRun` is called only in `folderUndoRun.svelte.ts` (:185, :248).
  - `ManagerFolderUndo` and `ToolStepList` call only `controller.startGrant` (grep over `src` excluding tests: 3 call sites).
  - `folderUndoRunImport.test.ts` passed in the targeted run.
- **Multi-folder reply and the wrong rootKey.**
  - Each button carries its own `{sub, rootKey, run}`, and the origin is `reply:<run>:<rootKey>`.
  - MG12 is killed: the button count fails as 2 → 1.
  - MG13 is killed: `named_button_undoes_only_its_folder` fails with `expected 'c1' to be 'c0'`.
  - `multi` counts all of the run's rootKeys whether or not they are available, so a label does not flip.
- **Remove and Remove all lines.**
  - The row line shows only when `undoable[row.id] === true`, which comes from `items.some(undoable === 'yes')`.
  - The Remove all line shows only when `rows.some(...)`. Both lines sit outside the access fieldset.
  - MG3 is killed by 3 tests. OM3 (`undoable` = `items.length > 0`) is killed by the no-copy/unreadable/no-live-effect case.
  - `narrow_shows_no_undo_line` exists and passes.
  - Choose again either replaces the same folder (same rootKey) or adds a new row (`ManagerAssistantFolders.svelte` `chooseFolder`), so it ends no Undo, and MC-14947 names only Remove and Narrow.
- **Lost-access line.**
  - The five grant sites use `grantRefusalLine` / `grantExecuteLines` (diff hunks at :181, :194, :216, :255, :262). The workspace `start` (:135, :148) and the workspace `choose` branch (:243) are unchanged.
  - MG10c is killed. The reverse guard `the workspace words are unchanged` and `workspace_lost_consent_keeps_workspace_line` cover MG11 (I did not re-run MG11).
- **Journal format.** Only listing code changed in `folderUndo.ts`. No encode, decode or index writer is touched (`git diff` of `folderUndo.ts`). There is no Rust change: `git diff --stat -- src-tauri src/styles.css` is empty.
- **MC-14640.** Nothing new filters by model or provider. The grant path depends only on the run's grant entries.

## Data-parts, locales, style
- **Parts:**
  - `manager-folder-undo` is a literal on the root wrapper, which holds buttons. It is in `MANAGER_PART_NAMES` and in `MANAGER_REACH`.
  - `manager-folder-undo-line` is a literal on two `<p>`s and is registered.
  - The step list adds no part.
  - The theme-pack suites in `src/ts/themePack` passed in the targeted run (including managerParts).
- **Locales:** `en.ts` plus 7 locales each add 5 keys, keeping `{name}` and `${name}`. localeParity is green. Only ja has a label mismatch (F1).
- **CRLF:** no bare LF in any modified file, and the 3 new files are all CRLF (byte count). `git ls-files --eol` shows `w/crlf` for every touched tracked file.
- **Comments:** no repository line numbers in any added comment (searched the added diff lines and the new files).
- **Edit size:** `ManagerAssistantFolders.svelte` +15/-1, all contiguous: one state, two line blocks, two `aria-describedby`, one mount. Each `src/lang` file +5.
- **ui-copy review questions** for the 5 strings:
  - Q1, Q3, Q5, Q6, Q10: the rules hold. The problem and remedy are stated, nothing is lost, and the strings are sentence case, straight quotes and American spelling.
  - Q2: interpolation is preserved.
  - Q4 and Q9: each component was read.
  - Q7: the T20 expectations were updated.
  - Q8: the text is rendered as text in a `<bdi>` part, not through markdown or HTML.
  - Q9 caveat: Gate 1 advisory 1 is still true. The `run.ok === false` site maps every failed open (io, run-limit) to "no longer has access". It is carried below, not counted as a finding.

## Maintainer questions
- None.

## Non-blocking improvements (advisory)
1. **Carried from Gate 1 advisory 1.**
   - The no-grant line at the `handle === undefined` sites also covers opens that failed for I/O or a run limit.
   - Benefit: an accurate line. Cost: a small code-to-line map.
2. **Carried from Gate 1 advisory 2, now reachable through the UI.**
   - After the last synchronous re-check, `precheckGrantFolderUndo` can execute at once while a new send starts.
   - It fails safe through the root lock and the pre-hash checks, and the workspace path has the same shape. I found no reason to escalate it.
3. **Native list calls in `refreshListing`.**
   - `refreshListing` calls `grantReplyUndoAvailable` once per grant ref until one answers true. Each call does a native `listFolderGrants`, so a long reply whose reply-Undo is unavailable makes one native list call per step on each relist.
   - The workspace loop has the same shape.
   - Fix: memoize the false answers per key in that loop.
4. **Stale manager row after another surface's Undo.**
   - An Undo done in the step list does not bump the manager row's epoch, the run count or the snapshot. If both surfaces were mounted at once, the row's "Remove" line or list could stay stale until the next trigger.
   - Display only: `startGrant` revalidates.
   - I did not check whether the two screens can be mounted together (UNCERTAIN).
5. **For #2679 (schedules).**
   - `GrantSubject` allows `utility-task`, and `folderUndoNoGrant` says "This assistant".
   - No producer of `utility-task` subjects exists today (grep: no `kind: 'utility-task'` outside tests), so this is only a note for the stage that adds them.

## Evidence

### Read
- PLAN-G r2, G1-G-r1, IMPL-G, TR-G.
- DESIGN.md Stage G (:326-360).
- `Agents/mc/folderG.md` (MC-15250, MC-15251).
- MC-12541, MC-13511, MC-13512 and MC-14947 in `Agents/Maintainer-Context.md`.
- The full diff of all 24 files and the 3 new files.
- Source context: `folderUndoRun.svelte.ts`, `folderGrants.ts:317-372`, `folderUndoPlan.ts:179-184,271-282`, `folderUndo.ts:759-790,1257-1275`, `assistantFolders.svelte.ts:33-80`, `ManagerAssistantFolders.svelte:120-250`, `folderApproval.ts:113`, `toolLoop.ts:237-248,327-332`, `mcp.ts:465`, `utilityConversation.svelte.ts:2238-2257`, `subRun.ts:50-55`.

### Commands, all run in the worktree with Node v24 and the worktree's node_modules
1. Targeted tests:
   - Command: `node node_modules/vitest/vitest.mjs run src/ts/process/mcp/folder src/ts/process/mcp/tests/toolGateFolderGrant.test.ts src/lib/Utility src/lib/Manager src/ts/themePack src/lang src/ts/process/utility/tests/conversationStore.svelte.test.ts`
   - Result: `Test Files 249 passed (249)`, `Tests 8683 passed | 1 skipped (8684)`, exit 0.
2. Type check:
   - Command: `node --max-old-space-size=8192 node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --output machine`
   - Result: `COMPLETED 12309 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS`. The warnings are in the Windowed harnesses, the Hold fixtures and tsconfig emit notices; none is in a changed file.
3. Mutants (`mutants.ps1`):
   - Each mutant is a unique-match string replace applied in place. The script runs the named test files, restores the original bytes and checks SHA-256.
   - Every revert was EXACT. The worktree diff hash and the new-file hashes were identical before and after.

| Mutant | Change | Result |
|---|---|---|
| MG1 | `listGrantFolderUndo` live-grant check → `if (false)` | KILLED: folderUndoGrant `grant_undo_unavailable_after_revoke`; ManagerFolderUndo `no change and a revoked grant…` |
| MG4b | the `listedItems` rootKey skip disabled | KILLED: `grant_undo_lists_by_sub_rootkey`, `grant_undo_unavailable_after_revoke` |
| MG3 | row line `{#if true}` | KILLED: 3 G-T3 tests |
| MG12 | grant replies deduped by run | KILLED: `two_folder_reply_one_named_button_per_folder`, `named_button_undoes_only_its_folder` |
| MG13 | reply button passes the run's first ref's rootKey | KILLED: `named_button_undoes_only_its_folder` (`expected 'c1' to be 'c0'`) |
| MG10c | the precheck-refused site uses `refusalLine` | KILLED: `precheck_refused_not_consented_shows_grant_line` (text assertion first) |
| MA16 | `runCounts` a plain `Map` (`folderGrants.ts`) | KILLED: the step-list waits test; ManagerFolderUndo `manager_undo_waits…` and `a run of the subject that journals…` |
| OM1 (own) | grant step Undo ignores `undoable === 'yes'` | KILLED: `grant_undo_runs_via_controller`, `mixed_list_routes_by_kind` |
| OM2 (own) | `grantReplyUndoAvailable` skips `stepHasCopies` | SURVIVED → F2 |
| OM3 (own) | `onundoable(items.length > 0)` | KILLED: `remove_line_only_with_undoable_changes` (no-copy cases) |
| OM7 (own) | workspace `undoRefs` filter keeps grant refs | SURVIVED, equivalent (`stepUndo` rejects grant refs; consent of `undefined` is null) |
| OM8 (own) | grant listing owner = any grant owner | KILLED: `grant_undo_lists_by_sub_rootkey`, `grant_undo_unavailable_after_revoke` |

- **Not run:** the full suite (that is PR CI), MG11, MG2/MG2b, MG5-MG9, MG10a/b/d-f and MG14. Those rely on the implementer's table and are not independently re-executed here. No live or device rows: R4 is stage F.

## Artifacts
All files are outside the repository, in `C:\Users\yor42\AppData\Local\Temp\folderG\g2scratch\`:
- `core.diff`, `ui.diff`, `tests1.diff`, `mgr-test.diff`: diff extracts.
- `vitest-targeted.txt`, `svelte-check.txt`: the run logs.
- `mutants.ps1` and `mut-<id>.txt` (12 logs).
- `bak\<id>.orig`: pre-mutant byte copies.
- `diff-before.patch` and `diff-after.patch`: identical hashes.

No repository writes, no git or index operations.
