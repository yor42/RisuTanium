[EDITORIAL]

# Gate 2 review, stage G (#2674), round 2 (opus-reviewer, 2026-12-22)

## Summary
- **Verdict: [EDITORIAL].** I found no SUBSTANTIVE finding. There are three EDITORIAL findings (R2-1 to R2-3), all display or wording only. None of them touches undo authority (IG1), the run wait (IG3, MC-13512), the workspace/grant separation (IG4) or the journal format.
- **Round-1 findings:** F1, F2 and F3 are all done. I executed a check for each.
- **MC-15252 advisories:** 1, 3 and 4 are implemented as the ruling describes. My own mutants kill each mechanism, with one survivor (R2-2, a test gap at the execution-time open site).
- **Snapshot:** worktree `C:\Projects\RisuAI\.claude\worktrees\folderG`, HEAD `1c9b0f7f5` (one commit on origin/main `07c2ba6c5`).
  - `git diff HEAD` is empty before and after my review. The only untracked file is `Agents/stages/2636/STAGE_HANDOFF-G.md`, which is not mine.
  - All mutants ran in a scratch copy outside the repository, so the orchestrator's concurrent runs on the worktree were not disturbed.

## Findings

### R2-1 (EDITORIAL): the open-failure map disagrees with the engine for `identity-changed`
- **Current map:** `grantOpenFailureLine` (`folderUndoUi.ts:118-130`) gives the lost-access line for `not-consented`, `grant-expired`, `root-revoked`, `once-used` and `undefined`. It gives the root-missing line for `root-missing` and "Nothing was restored." for everything else.
- **The engine's map is different.** When the same physical state is met at pre-check or execute time, the engine's own map (`folderUndo.ts:827-836`, `CONSENT_LOST_CODES` = `not-consented`, `grant-expired`, `bad-handle`, `no-right`, `identity-changed`) turns it into `not-consented`. `grantRefusalLine` then shows that as the lost-access line.
- **Which codes the native undo-run open can return:**
  - Source: `src-tauri/src/folder_fs/grants.rs` `run_open` (`:1149-1237`) and `revalidate` (`:812-835`).
  - Run-level: `run-limit` and `invalid`.
  - Per grant: `grant-expired` (gone, or moved on), `bad-handle` (another subject; unreachable here) and the `revalidate` codes, which include `root-missing`, the protected-root codes, `unverifiable` and `identity-changed`.
  - Page side: `gatedCall` adds `folder-unsupported`, `io` and `grant-expired` (seal, or an assistant that accepts no work).
- **Scenario (desktop, reasoning):** the granted folder is replaced at the same path.
  - The first Undo click fails at open with `identity-changed` and shows "Nothing was restored.". Native also sets the grant state to `IdentityChanged`.
  - The second click: `findFolderUndoGrant` now returns null (it needs state ok or unchecked), so it shows "This assistant no longer has access to this folder. Add it again…".
  - Before the remediation, both clicks showed the lost-access line.
- **Why it does not block:**
  - The line is true and blames no live grant.
  - MC-15252 item 1 names only I/O and run-limit, and both are handled correctly.
  - It is display only.
- **`no-right` (the brief's question):** `run_open` never returns `no-right`. No rights check runs at open, and undo handles are exempt from the Once refusal. So the test's switch from `no-right` to `grant-expired` swaps an unreachable code for the reachable "gone grant" code, which is an improvement. At pre-check or execute time, `no-right` still reads as lost access through the engine's `CONSENT_LOST_CODES`, which is right for a grant whose rights no longer cover the undo.
- **Unreachable entries:** `root-revoked` and `once-used` in `GRANT_GONE_CODES` are unreachable at open. Grants are desktop-only (`grantsAvailable` needs `isDesktopTransport()`), and undo opens allow Once grants. They are harmless.
- **Suggested fix (optional):** derive the open map from the engine's. Lost access for `undefined` and for `CONSENT_LOST_CODES` (exported, or mirrored); `root-revoked` → `grantRefusalLine('root-revoked')`; `root-missing` → the root-missing line; everything else → `expired`. The same situation then reads the same at open and at pre-check.
- **Follow-up class:** known-limitation (one line in the PR body), or fixed in this PR with a unit check.

### R2-2 (EDITORIAL): the execution-time open site is not pinned for a non-gone failure
- **Mutant MF1d, which survived:** at the `choose` site I replaced `lines = [openFailureLine(opened, grantId)]` with `lines = [grantRefusalLine('not-consented')]`. All 21 tests in `folderUndoRunGrant.svelte.test.ts` stayed green.
- **What is covered today:** the only execution-time open-failure test uses `grant-expired`, which gives the lost-access line under both versions. The `startGrant` site is pinned for `io`, `run-limit` and `root-missing` (MF1 is killed).
- **Closure:** add a `choose` case where the second `folder_run_open` refuses with `run-limit` (or rejects with `io`) and expects `refusalLine('expired')`. Then re-run MF1d to show it fails.
- **Follow-up class:** known-limitation, or fixed in this PR with a check only.

### R2-3 (EDITORIAL): a new comment line breaks the wrap width
- **The overlong line:** the remediation extended the relist effect comment in `ManagerFolderUndo.svelte` (`:66`, "A new listing starts when the grant row changes, after any undo (this row's or another surface's) and when a run of the subject starts or ends. The run"). It is 159 characters long. The file's other comments wrap near 125.
- **A ragged rewrap:** the rewrapped module comment in `folderUndoRun.svelte.ts` (F3) ends one line early ("…carry no `undo`"). This is cosmetic only.
- **Content:** both comments state invariants and cite no line numbers.
- **Follow-up class:** known-limitation, or fixed in this PR.

## Round-1 findings (F1-F3)

| Item | Done | Evidence |
|---|---|---|
| F1 ja label-in-name | Yes | `ja.ts:7348` `folderRecentChanges: "最近のフォルダの変更"`; the new `recentChangesFor` is `` `最近のフォルダの変更: ${name}` `` (diff of `src/lang/ja.ts`). The visible label is now a prefix of the accessible name. |
| F2 OM2 pinned | Yes | The new test `grant_reply_unavailable_without_copies` (`folderUndoGrant.test.ts`) deletes the step's `preKey` blob and expects `false`. My OM2 run (`if (scope.steps.length > 0) { return true }` after `replyScope`) was KILLED by that test: `expected true to be false`. |
| F3 rewrap | Yes | `FolderUndoPanel.svelte` and the `folderUndoRun.svelte.ts` module comment are rewrapped. A new long line elsewhere is R2-3. |

## Rebuttals from the previous round
- None. Round 1 was [EDITORIAL], and the remediation applied F1-F3 without dispute.

## MC-15252 advisories

### Advisory 1: open failure lines
- **Mapping:** `openFailureLine(opened, grantId)` feeds both `handle === undefined` sites, in `startGrant` and in `choose`.
  - A rejected open (`ok: false`) passes its code.
  - An opened run passes the grant's own entry in `refused`.
  - `grantOpenFailureLine` returns the lost-access line only for gone-grant codes.
  - `root-missing` → `refusalLine('root-missing')`; `io`, `run-limit` and every other code → `refusalLine('expired')` ("Nothing was restored.").
- **No new `en.ts` key:** the remediation adds no key. The 5 keys from round 1 are unchanged, and localeParity passed in my run.
- **Misclassification:** I found only `identity-changed` (R2-1, editorial). The seal and the deleting-assistant cases surface as `grant-expired` → lost access. That is acceptable: a restore or import clear empties the grants, and a deleting assistant loses them.
- **Mutants:**
  - MF1 (lost-access line everywhere): KILLED by 2 tests.
  - MF1b (`grant-expired` removed from the gone set): KILLED by 3 tests.
  - MF1c (`root-missing` mapped to `expired`): KILLED by 2 tests.
  - MF1d: SURVIVED (R2-2).

### Advisory 3: `grantAsked` in `ToolStepList.svelte` `refreshListing`
- **Asked once per key per relist:**
  - `grantAsked` is a fresh local `Set` on every relist, keyed by `grantReplyKey(sub, rootKey, run)`.
  - A key is asked once, and a true answer is still recorded in `grantOk`.
  - A false answer is not re-asked within the same relist, which is correct: same key, same journal state.
  - The next relist asks again, so a later true answer is never hidden across relists.
- **No crossing with the workspace maps:**
  - The workspace maps (`items`, `ok`, `replyKey(ws, run)`) are separate locals and are untouched.
  - The grant key carries `sub.kind`, `sub.id`, `rootKey` and `run`, separated by `\u0000`, so it cannot collide with a workspace key.
- **Mutants:**
  - MF3 (the old `!grantOk.has(key)` form): KILLED, `expected 10 to be less than 5`.
  - MF3b (asked-set keyed by run only, which crosses folders): KILLED by `two_folder_reply_one_named_button_per_folder` and `named_button_undoes_only_its_folder`.

### Advisory 4: `folderGrantUndoEpoch()`
- **Where it changes and who reads it:**
  - `grantUndoEpoch` is module `$state` in `folderUndoRun.svelte.ts`.
  - It is bumped only after `startGrant` ends with a pre-check answer (refused or result) and in `choose`'s `finally` when `open.owner.kind === 'grant'`.
  - A refused open, a missing grant and a blocked return do not bump it.
  - Its only reader is the relist effect in `ManagerFolderUndo.svelte` (grep over `src`, excluding tests: 1 reader, 2 writers).
- **Authority is unchanged (IG1):**
  - `openUndoRun(` is called only in `folderUndoRun.svelte.ts` (`:201`, `:265`).
  - `startGrant` is called only by `ManagerFolderUndo.svelte:97` and `ToolStepList.svelte:211,218`.
  - The epoch is display-only.
- **No loop or storm:**
  - The writes happen in async controller code reached from click handlers, never inside an effect or derived.
  - The effect reads the epoch and then runs `relist` under `untrack`. `relist` writes only `items`, the plain `rootKey`/`listToken` variables and the parent's `undoable`, none of which the effect reads.
  - One Undo gives one relist per mounted manager row. Its own controller's `epoch++` lands in the same synchronous tick.
- **The run wait (IG3) is intact:** the `folderGrantUndoBlocked` checks in `startGrant` (before, and after each await) and in `choose` are unchanged, and the manager's `undo()` and `disabled` still read it.
- **Mutants:**
  - MF4 (the effect no longer reads the epoch): KILLED by `another_surface_undo_relists_row`.
  - MF4b (no bump in `startGrant`): KILLED by 2 tests.
  - MF4c (no bump in `choose`): KILLED by the epoch test.
  - MF4d (bump on workspace panels too): SURVIVED. It is an equivalent, display-only extra relist, not a finding.

## Rebase (item 5)
- **The `folderclient.ts` write path:**
  - The conflict resolution keeps main's `result.verified === false` branch (notice plus `FOLDER_UNVERIFIED(_UNDO)_TEXT`) and builds the tag from the new `ToolStepUndo` union.
  - A grant write that is settled and journaled now carries `{ kind: 'grant', … }` on both the verified and the unverified return, so "Use Undo…" has an Undo to point at.
  - A root write keeps `{ id, ws, run }`, the same as main's (`git show origin/main:src/ts/process/mcp/folderclient.ts` compared).
  - `folderGrantWrite` returns `verified?: false` through the shared writer (`folderUndo.ts:48-49,602-613`).
- **`folderUndo.ts`:**
  - Only listing code changed: `listFolderUndo` was refactored into `listedItems` with an `owns` predicate, and two read-only twins were added.
  - The removed body is exactly main's post-#2591 body. The only change is `entry.ws !== ws` → `!ownsEntry(entry, ws)`, which is equivalent because grant entries carry `owner` and `ws: null` (`folderUndoPlan.ts:178-184`).
  - No encoder, decoder, index writer or plan code changed. There is no `src-tauri` change in the diff.
- **Android:**
  - Grant refs are produced only in the `target.kind === 'grant'` arm.
  - `grantsAvailable()` requires `isDesktopTransport()` (`folderGrants.ts:94-96`), so the Android SAF workspace path (`target.kind === 'root'`) and its step-list or controller branches see no grant ref.
  - The workspace `start` and the workspace `choose` branch are unchanged.
- **Static import rule:** the new `folderUndoRun.svelte.ts` and `folderUndoUi.ts` imports from `folderBackend` and `folderGrants` are `import type` only, so they are erased at build. The "no static engine import" comment still holds.

## CRLF, comments, tests (item 6)
- **Diff stats:** `git diff origin/main --stat` and `--stat --ignore-cr-at-eol` are identical (34 files, +2243/-83).
- **Line endings:** every one of the 27 touched or new `src` files has LF=0 (bare) and only CRLF in the working tree. `git ls-files --eol` shows `i/lf w/crlf` for all of them.
- **Comments:** no added comment cites a repository line number. I searched added lines for `.ts:N`, `.svelte:N`, `.rs:N` and "line N", and found zero matches.
- **The FIX-G mutants, re-run:** MF1 (its open-failure mutant), MF3 (its old-form mutant) and MF4 (its epoch-read mutant) are all KILLED, with the same failure messages it reported. My own extras are listed above.

## Maintainer questions
- None.

## Non-blocking improvements (advisory)
1. **`reply_availability_asked_once_per_key` asserts `calls.length < steps.length` over every relist of the mount.** Two relists happen today (MF3 gave 10 = 5 × 2). If a future change adds relists at mount, the test could fail without a regression. Asserting per relist, or asserting `calls.length <= relists`, would make it tighter. Cost: small.
2. **The step list does not read `folderGrantUndoEpoch()`.** An Undo made in the manager does not relist a step list that is mounted at the same time. MC-15252 asked only for manager-after-step-list, and `startGrant` revalidates, so this is display only. Whether the two surfaces can be mounted together is still UNCERTAIN, as in round 1.
3. **Carried from round 1:** advisory 2 (the fail-safe pre-check race) is recorded by MC-15252 as a known limit. The `utility-task` wording note goes to #2679.

## Evidence

### Read
- G2-G-r1, FIX-G, `Agents/mc/folderG.md` (MC-15250..15252).
- The full source diff (`git diff origin/main` minus tests and docs), the `ja`/`en` locale diffs and the three test diffs that cover the remediation.
- `folderUndoRun.svelte.ts:95-314`, `folderUndoUi.ts`, `folderUndo.ts:820-870`, `folderGrants.ts:64-96,191-221,311-328,407-471`, `folderBackend.ts:11-58`, `folderUndoPlan.ts:178-184`.
- `src-tauri/src/folder_fs/grants.rs:812-835,1149-1237` and `ident.rs:36-45`.
- `ManagerFolderUndo.svelte`, `ToolStepList.svelte` and the `folderclient.ts` write path against `origin/main`.

### Commands
All runs used Node with the main checkout's `node_modules` through a junction. Scratch copy: `C:\Users\yor42\AppData\Local\Temp\folderG\g2r2scratch\wt`, holding `src`, `patches`, `src-tauri/tests/fixtures` and the root configs, copied from the worktree at HEAD `1c9b0f7f5` with a clean tree.

1. **Baseline in the copy** (`folderUndoGrant`, `folderUndoUi`, `folderUndoRunGrant`, `ToolStepListGrantUndo`, `ManagerFolderUndo`, `ManagerAssistantFolders`):
   - Command: `node node_modules/vitest/vitest.mjs run …`
   - Result: 6 files, 132 tests passed, exit 0.
2. **Targeted run in the copy:**
   - Command: `… run src/ts/process/mcp/folder src/ts/process/mcp/tests/toolGateFolderGrant.test.ts src/lib/Utility/tests src/lib/Manager src/lang src/ts/process/utility/tests/conversationStore.svelte.test.ts`
   - Result: 133 files, 2869 passed and 2 failed, plus 1 failed suite.
   - All three failures are copy artifacts: ENOENT on `src-tauri/src/folder_fs/*.rs` and `strings.xml`, which the copy does not hold.
   - Re-run in the worktree (read-only): `folderBackend.test.ts` and `src/lang/themePackRisk.test.ts`, 2 files and 73 tests passed, exit 0.
3. **Mutants** (`mut.ps1`):
   - Each is a unique-match string replace in the copy. The script runs the named tests, restores the original bytes and compares SHA-256.
   - Every revert was EXACT.

| Mutant | Change | Result |
|---|---|---|
| OM2 | `grantReplyUndoAvailable` returns true for any non-empty scope | KILLED: `grant_reply_unavailable_without_copies` |
| MF1 | `openFailureLine` always the lost-access line | KILLED: 2 tests (`io` open; `run-limit`/`root-missing`) |
| MF1b | `grant-expired` dropped from `GRANT_GONE_CODES` | KILLED: 3 tests |
| MF1c | `root-missing` → `expired` | KILLED: 2 tests |
| MF1d | `choose` site uses the lost-access line | SURVIVED → R2-2 |
| MF3 | `grantAsked` → old `!grantOk.has(key)` | KILLED: `expected 10 to be less than 5` |
| MF3b | asked-set keyed by run only | KILLED: 2 multi-folder tests |
| MF4 | Manager effect drops `folderGrantUndoEpoch()` | KILLED: `another_surface_undo_relists_row` |
| MF4b | no bump in `startGrant` | KILLED: 2 tests |
| MF4c | no bump in `choose` | KILLED: epoch test |
| MF4d | bump for workspace panels too | SURVIVED, equivalent (an extra display relist) |

- **Worktree check:** `git diff HEAD` was 0 characters before and after. HEAD stayed `1c9b0f7f5`.
- **Not run:** the full suite (that is PR CI), svelte-check (the orchestrator is running it on this tree) and any live or device row.

## Artifacts
All files are outside the repository, in `C:\Users\yor42\AppData\Local\Temp\folderG\g2r2scratch\`:
- `src.diff`, `lang.diff`, `tests-a.diff`: diff extracts.
- `mut.ps1`, `mut-<id>.txt` (11 logs) and `bak\<id>.orig`.
- `baseline.txt`, `targeted.txt`, `wt-two.txt`, `wt-before.patch` (empty).
- `wt\`: the scratch copy (its `node_modules` is a junction to `C:\Projects\RisuAI\node_modules`; remove only the junction link, never recursively through it).

No repository writes, no git or index operations.
