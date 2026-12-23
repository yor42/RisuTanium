[EDITORIAL]

# Gate 2 review, round 2 (re-check): stage D (#2675, closes #2510 and #2722)

## Summary
- Verdict [EDITORIAL]. No SUBSTANTIVE finding. All five round-1 items (E1, E2 and advisories 1-3, MC-15351) are closed. Two new EDITORIAL findings, both on the name of the new grant-gate row: it reuses the plan ID D-T5d, and its title claims "ends the delete cover", which no assertion in it pins.
- Snapshot: `/home/yor42/Projects/RisuTanium-folderD`, branch `claude/folderD`, HEAD `55ed364c8`, uncommitted working tree with 27 modified files plus untracked `Agents/mc/folderD.md`. All LF, `git diff --check` clean. I took `git diff`, `git status --short` and sha256 of the 28 files before any run (`g2r2/pre.*`). After the mutants, tests and check, all three were byte-identical. `/home/yor42/Projects/RisuTanium` was not read.
- No fix regressed anything. Compared with round 1's snapshot (`g2r1/pre.sha`), only 7 files changed:
  - the two comment files (comment lines only);
  - `de.ts` and `ja.ts`;
  - two test files;
  - `Agents/mc/folderD.md`.
- Every other application file, including `toolAuthorize.ts` and `ManagerAssistantFolders.svelte`, has the same sha256 as in round 1. Round 1's acceptance therefore carries over unchanged.

## Findings

### E-r2-1 EDITORIAL: the new grant-gate row reuses the plan ID D-T5d
- The new row is `src/ts/process/mcp/tests/toolGateFolderGrant.test.ts`, `(NR) D-T5d grant_delete_always_with_a_moved_epoch_is_a_single_approval ...`.
- PLAN-D already assigns D-T5d to `switch_off_reports_native_clear` (PLAN-D.md:352). The mutant list cites D-T5d for MD6a, MD16 and MD24 (PLAN-D.md:406, 420, 428). `toolGateFolderDelete.test.ts` has `describe('D-T5d switch_off_reports_native_clear ...')`.
- Anyone tracing D-T5d from the plan or the mutant record now finds two unrelated rows.
- Fix: give the row its own ID (for example D-T5e), or no plan ID, since it comes from a Gate 2 advisory rather than the plan.

### E-r2-2 EDITORIAL: the new row's title claims "ends the delete cover", but nothing in it tests that
- The title says the moved epoch "records "once" and ends the delete cover". Its assertions are:
  - one `folder_grant_always_set` call;
  - `hasAllowance(loop, key) === false`;
  - the audit includes `once` and not `always`.
- The allowance assertion passes with or without `endFolderDeleteCover()`, because the "always" path never grants a reply allowance under `key`. FIX-D-adv.md says the same.
- Execution: my mutant R-B2 deletes only the `endFolderDeleteCover()` call in the grant "always" branch of `toolAuthorize.ts` and keeps `answered = 'once'`. It SURVIVED: `toolGateFolderGrant.test.ts` ran 78 of 78 green, exit 0.
- R-B, which disables the whole re-check, is killed, but only by the audit assertion. The advisory's purpose, a single approval when the epoch moves, is therefore pinned. The "ends the delete cover" half of the title is not.
- Fix, either of:
  - drop "and ends the delete cover" from the title;
  - add an assertion that fails without the call. `endFolderDeleteCover` bumps `generation` and runs `endAllowancesOfClass(FOLDER_TIER_URL, FOLDER_DELETE_KEY)`. So a delete allowance held in the loop for another grant before the call should be ended afterwards. Alternatively, `folderDeleteSwitchGeneration()` should have advanced.
- Behaviour is correct by reading: `toolAuthorize.ts` grant "always" branch, the `if(deleteTier && !(toolGrantsOffered() && await readFolderDeleteSwitch() === tierEpoch))` block. That block matches the root branch's pattern.

## Closure of round-1 items
- **E1, closed.**
  - `folderDeleteSwitch.ts`: the module comment now names "an assistant's granted folder". It also names the second on-demand load, "the folder grants module only to clear the grants' saved delete slots natively at turn-off".
  - Checked against source:
    - the only `import('./folderGrants')` is in `clearGrantDeleteRows`;
    - `clearGrantDeleteRows` has one caller, the turn-off path of the switch setter;
    - it returns early off the desktop transport;
    - `import('../toolGrants')` is in `takeBackDeleteRows`, which matches "the grants store ... to take the saved rows back".
  - The static `isDesktopTransport` import is not mentioned, but no remaining sentence contradicts it.
  - `folderTier.ts`: the comment now says "and of an assistant's granted folder (#2510)". "Loads no journal and no native backend" still holds: the only `folderGrants` import is `import type`, and the only dynamic import is the appStore one that was already there on base.
- **E2, closed.**
  - In `de.ts`, the 6 manager values that used "Genehmigung(en)" now use "Freigabe(n)": `savedApprovals`, `removeSavedChangesFor`, `removeSavedDeletesFor`, `savedRemovedNotKept`, `announceSavedRemoved`, `endsAlways` and `removeAllEndsAlways`.
  - `git diff src/lang/de.ts` has 0 added lines with "Genehmigung".
  - The one remaining "Genehmigung" in `de.ts` is the pre-existing `waitingApproval`, outside this diff.
  - The card notes and the manager now agree on "Freigabe".
- **Advisory 1, closed.**
  - New row: `ManagerAssistantFolders.svelte.test.ts`, D-T6b "(NR) (v)". It captures `liveOf` for g1, g2 and g9 inside the mocked `revokeSubject` and expects `[false,false,false,false,true,true]`.
  - The row clicks `manager-folder-remove-all`, whose `onclick` is `removeAll`.
  - R-A (delete the `for (const each of rows) endFolderGrantAllowances(each.id)` loop in `removeAll`): KILLED by "(NR) (v)", exit 1.
  - This is a regression reproducer for the untested ending (MC-14243).
- **Advisory 2, closed for the re-check.**
  - R-B (`if(false)` replaces the grant-branch post-set epoch re-check): KILLED by the new row, exit 1.
  - The residual naming issue is E-r2-2.
- **Advisory 3, closed.**
  - In `ja.ts`, `toolApprovalGrantChangesNote` and `toolApprovalGrantDeletesNote` now say 「常に」は、許可を解除する、... instead of 削除する.
  - The deletes note's 'ファイルの削除をオフにする' clause is unchanged.
  - Interpolations are unchanged (`${limit}`).
  - The note's verb no longer echoes the manager's Remove label 削除. That is the rewording the maintainer chose (MC-15351, item 3), so it is not a finding. 許可 matches the card's own "常に許可" labels.

## Label-in-name and locales
- The aria-labels changed in this round are the de `removeSavedChangesFor` and `removeSavedDeletesFor`. Both still contain the visible Remove word "Entfernen" (de `remove: "Entfernen"`), as lowercase "entfernen", which matches case-insensitively as in round 1.
- ja aria-labels are unchanged and still contain 削除.
- localeParity is green (in the run below). Keys and interpolations are unchanged by this round.

## Maintainer questions
None.

## Non-blocking improvements (advisory)
None beyond the closure fixes in E-r2-1 and E-r2-2.

## Rebuttals from the previous round
None. Round 1 raised no SUBSTANTIVE finding, and the session fixed rather than rebutted.

## Evidence (executed)
All commands ran in `/home/yor42/Projects/RisuTanium-folderD` on the snapshot above. Logs are in the scratch folder `g2r2/`.
1. **Delta since round 1.**
   - I compared sha256 against `g2r1/pre.sha`: 7 files changed, as listed in the Summary.
   - I rebuilt round 1's versions of the 6 changed source files: `git show 55ed364c8:<f>` plus round 1's `pre.diff` hunks for those files. Their sha256 matched `g2r1/pre.sha` exactly.
   - `g2r2/fixes.diff` is the complete fix delta, 143 lines. It contains only the comment lines, the 7 de values, the 2 ja values and the 2 new test rows.
2. **Mutants.** Harness `g2r2/mut.py` asserts that each old string occurs exactly once, runs the named test file in full and restores the file from a copy.

| Mutant | Change | Test file | Result |
|---|---|---|---|
| R-A | delete the allowance-end loop in `removeAll` | ManagerAssistantFolders.svelte.test.ts | KILLED: "(NR) (v)" |
| R-B | grant "always" post-set epoch re-check `if(false)` | toolGateFolderGrant.test.ts | KILLED: new D-T5d row |
| R-B2 | delete only `endFolderDeleteCover()` in that block | toolGateFolderGrant.test.ts | SURVIVED (E-r2-2) |

   All three report `restored: true`. Afterwards `git diff` and `git status --short` were byte-identical to `g2r2/pre.diff` and `g2r2/pre.status`, and the sha256 of all 28 files matched `g2r2/pre.sha`.
3. **Targeted suites.**
   - Command: `/usr/bin/node node_modules/vitest/vitest.mjs run <38 files of impl/suites.txt + impl/extra.txt> src/lang`.
   - Runtime: Node v22.22.1.
   - Result: Test Files 54 passed (54), Tests 1553 passed (1553), exit 0 (`g2r2/suites.log`).
   - 54 = 38 plan suites + 17 `src/lang` suites - 1 overlap (localeParity). The run includes localeParity, managerParts, the D-C1 suites and both changed test files.
4. **`pnpm check`.**
   - Command: `NODE_OPTIONS=--max-old-space-size=8192 pnpm check`, default Node v26.15.1.
   - Result: exit 0, `COMPLETED 12335 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS`, the same as round 1 (`g2r2/check.log`). The warnings are the pre-existing tsconfig overwrite-input ones.
5. **Hygiene.** I grepped the added `src` lines for history words (r1-9, Gate 1/2, MD n, advisory, R-A/R-B): 0 hits. CR count in the 7 changed files is 0, and base `de.ts` also has 0 CR.

## Open items (not findings)
- Carried from round 1, unchanged:
  - `Agents/stages/2636/STAGE_HANDOFF-D.md` is still owed by the session;
  - the device and PC rows go to stage F (#2678);
  - execution under CI's Node 24 is owed to PR CI.
- `pnpm check` ran under Node 26 and the tests under Node 22. Neither ran under CI's Node 24.

## Artifacts (scratch, outside the repository)
All paths are under `/tmp/claude-1000/-home-yor42-Projects-RisuTanium/7a702b7e-3862-5ee4-9d0b-a2f701e3d110/scratchpad/folderD/`:
- `G2-D-r2.md`: this report, written with a shell heredoc.
- `g2r2/pre.diff`, `g2r2/pre.status`, `g2r2/pre.sha`: the snapshot.
- `g2r2/r1tree/`, `g2r2/r1sub.diff`, `g2r2/fixes.diff`, `g2r2/r1-r2.diffdiff`: the rebuilt round-1 files and the fix delta.
- `g2r2/mut.py`, `g2r2/mut.json`, `g2r2/logs/R-A.log`, `g2r2/logs/R-B.log`, `g2r2/logs/R-B2.log`, `g2r2/bak/`: the mutant harness and its results.
- `g2r2/suites.log`, `g2r2/check.log`: run logs.
- No repository file was left modified. There were no git or index writes, no staging and no formatting.
