[EDITORIAL]

# Gate 2 review, round 1: stage D (#2675, closes #2510 and #2722), PLAN-D r4.1

## Summary
- Verdict [EDITORIAL]. I found no SUBSTANTIVE finding. There are two EDITORIAL findings: stale module doc comments, and German terms for one concept that differ between the card and the manager. There are three non-blocking improvements, all advisory, and no Maintainer questions.
- Snapshot: clone `/home/yor42/Projects/RisuTanium-folderD`, branch `claude/folderD`, HEAD `55ed364c8`. The change is the uncommitted working tree: 27 modified files, all LF, `git diff --check` clean, plus the untracked `Agents/mc/folderD.md`. I captured `git diff`, `git status --short` and sha256 of all 28 files before any run. After my mutants and the base swap, all three matched byte for byte. `/home/yor42/Projects/RisuTanium` was not read.
- Test runtime: `/usr/bin/node` v22.22.1. The default Node is v26.15.1, which breaks base tests; CI uses Node 24, so this run is not a CI-major run. `pnpm check` ran under the default Node v26.15.1.
- The changed contracts hold. I checked them by reading source and by executing tests:
  1. consent for grant-path writes and deletes, including the terminal barrier;
  2. the native v2 "always", read through `listFolderGrants`;
  3. the switch epoch and switch-off clear;
  4. one shared count;
  5. `folderGrant` on every grant-path audit entry.
- Each failure scenario in the brief was falsified, with execution where feasible (see "Failure scenarios").

## Findings

### E1 EDITORIAL: two module doc comments still describe the workspace folder only
- `src/ts/process/mcp/folder/folderDeleteSwitch.ts`, module comment (the first block after the imports). It still says the switch "lets a delete in a workspace's real folder be allowed". It also says "the grants store is loaded on demand, only to take the saved rows back".
- Both statements are now inaccurate:
  - the switch also governs assistant folder grants (`folderDeleteEligible` grant branch; MC-14944);
  - `clearGrantDeleteRows` also loads `./folderGrants` on demand for the native clear;
  - the module now has a static import of `tauriByteTransport`.
- `src/ts/process/mcp/folder/folderTier.ts`, module comment: "The file-changes tier of a workspace folder (#2411)". The module now also defines the grant scope, eligibility and saved-row reading. The rest of that comment ("loads no journal and no native backend") still holds, because the `folderGrants` import is type-only.
- Fix: one clause in each comment naming assistant folder grants, and the extra on-demand load in `folderDeleteSwitch.ts`. Behaviour is unchanged.

### E2 EDITORIAL: German uses "Freigabe" in the card notes and "Genehmigung" in the manager for the same saved approval
- In `de.ts`:
  - `toolApprovalGrantChangesNote` and `toolApprovalGrantDeletesNote` say "bis du die Freigabe entfernst";
  - the manager's `savedApprovals`, `removeSaved*For`, `savedRemovedNotKept`, `announceSavedRemoved`, `endsAlways` and `removeAllEndsAlways` say "Genehmigung(en)".
- `de.ts` already uses "Freigabe(n)" for saved approvals, with 60 occurrences, for example `toolApprovals: "Freigaben für Arbeitsbereich-Tools"` and `workspaceToolGrantNotSaved`.
- The card's "remove it" points the reader to the manager line. The ui-copy skill says to "check the same term in labels, help, errors, history and accessible names". The translator flagged this as low confidence (TR-D.md).
- No distinction or remedy is lost, so this is not blocking.
- Fix: the translator picks one term, preferably the established "Freigabe", across the 9 manager strings.

## Maintainer questions
None. No product decision is open:
- the runnable rule on grant deletes follows DESIGN point 1 and SD4;
- the Settings label follows MC-14944;
- the always line follows MC-14947;
- ending allowances follows MC-14243;
- #2722 follows MC-15350 (Kind: scope cut, this ticket's own).

## Non-blocking improvements (advisory)
1. **The subject's "Remove all" ending allowances is untested.**
   - My mutant R-A deletes `for (const each of rows) endFolderGrantAllowances(each.id)` from `removeAll`. It survived the manager suite (39/39 passed).
   - The code is correct by reading.
   - The plan's D-T6b(iii) names only Remove, Narrow and the re-pick, so this is a coverage gap of the plan, not a deviation.
   - Benefit: MC-14243 coverage for that action. Cost: one row like (iii).
2. **The post-set epoch re-check on a grant delete "always" is untested.**
   - Mutant R-B replaces `if(deleteTier && !(toolGrantsOffered() && await readFolderDeleteSwitch() === tierEpoch))` in the grant branch with `if(false)`. It survived the grant gate suite (77/77 passed).
   - Impact without the check:
     - the audit says `always` instead of `once`;
     - one `endFolderDeleteCover()` call is skipped.
   - The row stays inert either way: it carries the old epoch, and switch-off clears it natively, so no authority is gained (MC-14399).
   - Benefit: pins parity with the root branch. Cost: one row that moves the switch inside the `folder_grant_always_set` reply.
3. **Japanese uses "削除する" for "remove it" in the two grant notes,** inside a note about deletes. It follows `ja.ts`'s existing Remove label (`remove: "削除"`, `removeFor`), so it is consistent with the manager button. It may read as "until you delete" on its own. Translator's call (TR-D.md flagged it).

## Rebuttals from the previous round
None. This is Gate 2 round 1.

## Failure scenarios (brief), each with how it was checked
- **A stale "always" covers.**
  - Ruled out by reading: `grantAlwaysState` returns `none` for a missing view, another subject, Once on either side, a state other than `ok`, or a missing right. A delete slot is `active` only at `tierEpoch`, otherwise `stale`.
  - Execution: mutant R-MD5 (every non-null delete epoch treated as `active`) is killed by D-T5a, D-T5c, D-T7a, D-T7b and D-T7d.
  - Native narrow resets `always` to its default (`grants.rs`, the narrow tail).
- **The scopes cross.**
  - Keys and the ceiling use `folderGrantScope`, which gives `grant:<id>`.
  - Root keys still use the workspace id. A run is either a root run or a grant run (`folderTargetOf` returns null for a mixed run).
  - Execution: D-T1a (another grant gets a card, its key is not live) and D-T1b (the ceiling sees `folder-write internal:folder grant:<id>`) pass.
  - The IMPL and VERIFY logs record MD2 and MD2b as killed. I did not rerun them.
- **A delete is covered after switch-off or at another epoch.**
  - A grant delete key is `allowanceKey('grant:<id>', 'folder-delete', 'internal:folder')`, so `endFolderDeleteCover`'s class end reaches it.
  - Switch-off also sends `folder_grants_clear_delete_always`. The native side writes only when a Remembered grant changed (`grants_clear_delete_always`), so a device with no grant delete rows gets no spurious "not saved".
  - Execution: R-MD10 (key under `internal:workspace`) is killed by D-T5b. R-MD6a (no clear) is killed by D-T5b and three D-T5d rows. R-MD6b (set without epoch) is killed by D-T5c.
- **A grant audit entry survives the import clear.**
  - The covered, stale and allowance-end entries carry `folderGrant`. Decisions get `grantAudit` through `recordDecision`.
  - Execution: R-MD7a (cover without `folderGrant`) is killed by D-T7a and D-T7d. R-C (`grantAllowance` without `tier.audit`) is killed by D-T7c and D-T7d.
  - Residuals are the accepted L4 class (`Agents/stages/2293/STAGE_HANDOFF.md:36`) plus the one allowance-end entry the plan names. Its invariant (log only, no authority) holds, because the native grant is revoked and the allowance epoch is bumped. No reopen trigger fired.
- **A Session "always" survives.** This is native memory only (`grant_always_set`: any duration other than Remembered is memory only). It is not reachable in TS. The device row is owed to stage F, per the plan.
- **An offer on a not-held store.**
  - `alwaysOfferable` requires `loaded` or `missing` for Remembered. Any list failure, rejection or throw gives not offerable, for Session too (IMPL deviation 2, stricter).
  - Execution: R-N (an error list stays offerable) is killed by D-T8a.
- **Workspace tier behaviour changed.**
  - Read: for a root, `grant` is null, `audit` is undefined (no grants in a root run), `tierSubject` is null and `subjectHolds()` is true. The barrier does not fire. The stale entry is unconditional. The spreads add nothing, and `addFolderTierGrant` keeps its own `else if`.
  - Execution: the D-C1 suites are green (below). D-C2 passes on base and on the change.
- **The #2292 CC-7 no-card rule.**
  - `tierSubject` is taken synchronously before the first tier await (`import('./folder/folderGrants')`).
  - Between the tier block and the terminal barrier there is no await on a folder call:
    - `grantable`, `allowKey`, `serverKey` and the slot are all off for `internal:folder`;
    - `risuPlan` is null without an await.
  - The barrier sits after the final argument comparison and before the label, `onUserWait` and the question.
  - Execution: R-MD26 (barrier off) fails 7 rows. R-MD12a fails D-T1c, and R-MD12b fails D-T1d. R-P (`subjectHolds` always true) fails 8 rows, including D-T1e `run`.
  - MD28 (the import catch) is unreachable by test. By reading, a failed import sets `tier = null` and leaves `grantRule` null, so `subjectHolds()` is false and the barrier refuses.
- **A test that cannot fail.** Every class-G row I ran on base sources failed (36 failures, below). The named mutants were killed. My two surviving mutants are on untested branches (advisories 1 and 2), not on tests that cannot fail.
- **No Undo copy and runnable delete.** The grant delete branch requires `undo === 'keep'` and `!folderRunnable`. It is covered by D-T3b, unit and gate (VERIFY MD17). The root delete keeps no runnable rule (D-C1 `folderDeleteSwitch.test.ts`, MD18).

## UI, copy and locales
- **Card** (`ToolApprovalPrompt.svelte`):
  - the Folder line `<bdi>` renders on every grant card;
  - the grant run, always and note labels apply only when `grantFolder` is set;
  - the Session line shows only inside the offering-note branch and needs `grantSession`, which the gate sets only with `offerAlways` and a Session entry;
  - no `data-part` was added.
- **Manager:**
  - the Saved approvals block, `data-part="manager-folder-saved"`, sits after `ManagerFolderUndo`, with one Remove per slot;
  - the always line has `data-part="manager-folder-always-line"`;
  - its id is listed in `aria-describedby` on Remove, Choose again, Change access, every rights checkbox (beside its reason id) and Remove all (the footer line);
  - a stale-epoch delete is hidden;
  - focus moves to the other slot's Remove, otherwise to the alias.
- **Label-in-name:** each locale's aria-label contains that locale's visible Remove word: en Remove, ko 제거, de entfernen (case-insensitive), es Quitar, vi Gỡ, cn and zh-Hant 移除, ja 削除.
- **Theme parts:** both parts are in `MANAGER_PART_NAMES`, and `manager-folder-saved` is in `MANAGER_REACH` (it holds buttons). The sibling `manager-folder-undo-line` is registered only in `areaParts.ts`, which matches. `src/styles.css` is untouched.
- **ui-copy questions, per en string:**
  - Q1, rules: sentence case; straight quotes; risk proportional; the Session line is a needed caveat (MC-14945); `endsAlways` and `removeAllEndsAlways` are rulings (MC-14947).
  - Q2: keys and interpolations (`limit`, `name`) match in all 7 locales; localeParity is green.
  - Q3: the grant delete note keeps every distinction of the workspace note: permanent, no Recycle Bin, shared count, Undo while the copy is kept. It adds "Runnable files" (true for grants).
  - Q4: each string was read in its component.
  - Q5: no new friendliness.
  - Q6: American spelling. Lowercase `"always"` mid-sentence matches the existing `deleteSwitchLabel` convention.
  - Q7: the old `folderPhoneNote` and `deleteSwitchLabel` texts are pinned by reference only (grep of the old literals in `*.test.*`: 0 hits).
  - Q9: `savedRemovedNotKept` is true for a failed clear write. "May come back" matches native "write owed at exit", and a Session grant always returns `kept:true`.
  - Q10: the note's "remove it, change the folder's access, or choose the folder again" matches native narrow (`always` reset), re-pick (new row) and revoke.
- **#2722:** `folderPhoneNote` drops its first sentence in all 8 locales, and the other two sentences are unchanged.

## Scope
- Changed files: 27, raw count 27, listed in `pre.status`, COMPLETE. All are inside PLAN-D "Expected files":
  - 10 source files;
  - 8 locales;
  - 1 fixture;
  - 8 test files.
- Untracked: `Agents/mc/folderD.md` (MC-15350 only, LF).
- Not touched, as the plan requires: `toolGrants.ts`, `folderGrants.ts`, `folderGate.ts`, `folderApproval.ts`, native files and `styles.css`.

## Comments
- The added comments state invariants and consequences. I grepped the added lines for history words (r1-9, Gate, MD, line-number patterns): 0 hits.
- One test-file section header names the ticket (`stage D ... (#2675)`), in the style of the file's existing section headers.
- The two stale module comments are E1.

## Evidence (executed)
All commands ran in `/home/yor42/Projects/RisuTanium-folderD` on the snapshot above. Logs are in the scratch folder `g2r1/`.
1. **Targeted suites.** The 38 files of IMPL `suites.txt` and `extra.txt`, with `/usr/bin/node node_modules/vitest/vitest.mjs run <38 files>`: Test Files 38 passed, Tests 1202 passed, exit 0 (`g2r1/suites.log`). The run includes:
   - localeParity, managerParts and WorkspaceFolderSection;
   - the D-C1 suites;
   - `toolGateFolderDelete` (T5, T6b and T16 green with the `{kept:true}` fixture);
   - the existing `(NR)` no-card rows.
2. **`pnpm check`** with `NODE_OPTIONS=--max-old-space-size=8192 pnpm check`: exit 0, `COMPLETED 12335 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS` (`g2r1/check.log`). The warnings are pre-existing: tsconfig overwrite-input and harness files, none in changed files.
3. **Base reproducer check.**
   - Method: I wrote `git show 55ed364c8:<f>` over the 10 changed source files, then ran the grant, delete and tier gate suites and the manager suite with the current tests. I restored from my copies afterwards, and the diff, status and sha256 matched.
   - Result: 3 files failed; 36 failed, 179 passed (`g2r1/base.log`).
   - Failed on base: all 27 D rows of the grant gate suite, the 3 D-T5d desktop rows, 2 D-T6 rows and the 3 D-T6b rows.
   - Passed on base, as designed: D-C2 and the D-T6 "nothing shows" negative (VERIFY: killed by MD14).
   - This matches VERIFY's 51 failures over 8 files. I ran 4 files, without folderTier, folderDeleteSwitch or the card files.
4. **Mutants.** My own harness and replacements (`g2r1/mut.py`). Each replacement had to match exactly once. The named test files were run in full, then the file was restored (all 17 `restored: true`). Results are in `g2r1/mut.out`, with per-mutant logs in `g2r1/logs/`.

| Mutant | Change | Result |
|---|---|---|
| R-MD5 | delete slot `active` for any non-null epoch | killed: D-T5a, D-T5c, D-T7a, D-T7b, D-T7d |
| R-MD6a | switch-off skips `clearGrantDeleteRows` | killed: D-T5b + 3 D-T5d desktop rows |
| R-MD6b | delete "always" set without epoch | killed: D-T5c |
| R-MD7a | cover entry without `folderGrant` | killed: D-T7a, D-T7d |
| R-MD10 | grant delete key built with `allowanceKey(ws, FOLDER_DELETE_KEY)` (`internal:workspace`) | killed: D-T5b |
| R-MD12a | site (a) drops `subjectHolds()` | killed: D-T1c |
| R-MD12b | site (b) drops `subjectHolds()` | killed: D-T1d |
| R-MD26 | terminal barrier `if(false)` | killed: 7 rows (D-T1c, D-T1d, D-T1f i/ii, D-T1g, D-T1h, ...) |
| R-A | subject Remove all skips the allowance end | SURVIVED (advisory 1) |
| R-B | grant delete "always" post-set epoch re-check off | SURVIVED (advisory 2) |
| R-C | `run` answer grants without `tier.audit` | killed: D-T7c, D-T7d |
| R-H | saved Remove always ends the changes slot | killed: D-T6b (i)/(ii) |
| R-I | `endFolderGrantAllowances` ignores a `folder-write` slot (ends delete too) | killed: D-T6b (i)/(ii), unit row |
| R-L | `folder-unsupported` clear reported as failure | killed: existing (CG) "T6 a second module graph" |
| R-N | failed list stays offerable | killed: D-T8a |
| R-O | grant "always" skips the native set | killed: D-T2c, D-T5c, D-T7d, + 1 |
| R-P | `subjectHolds` constantly true | killed: 8 rows incl. D-T1c/d/e(run)/f/g/h |

5. **Reused, not rerun:** IMPL and VERIFY mutants MD1a/b, MD2/2b, MD3/3b, MD4, MD8, MD9, MD11, MD12d, MD13-MD25, MD27, MD29-MD34 and MX1, all recorded as killed in `verify/mutants-*.json`. I did not rerun them. My sample covers the brief's MD5, MD6, MD7, MD10 and MD12a, plus MD12b and MD26.
6. **Reading:** native `grant_always_set`, `grant_always_clear`, `grants_clear_delete_always` and the narrow tail in `src-tauri/src/folder_fs/grants.rs`, for the not-saved, Session-memory, write-only-when-changed and `always`-reset claims; `folderGrants.ts` `refusalOf`, `folderGrantSubjectHolds` and the wrapper signatures; `toolAudit.ts` `buildSkeleton` (`folderGrant` gives `ws:null` and `sub`) and `clearGrantAudit`; `toolAllowance.svelte.ts` (generations and class generations); DESIGN "Stage D"; MC-14241, 14243, 14391, 14392, 14396-14399 and 14942-14947; `Agents/mc/folderD.md`.

## Open items (not findings)
- `Agents/stages/2636/STAGE_HANDOFF-D.md` is not yet written. AGENTS.md requires a stage handoff at the PR stage boundary; it is the session's own record.
- Device and PC rows owed to stage F (#2678), per the plan's Open items:
  - a Remember "always" survives a restart and a Session one ends at reload;
  - the native slot is cleared on switch-off;
  - the card, the manager and the phone note look right on screen.
- Execution is still owed on the CI Node major (24).

## Artifacts (scratch, outside the repository)
All paths are under `/tmp/claude-1000/-home-yor42-Projects-RisuTanium/7a702b7e-3862-5ee4-9d0b-a2f701e3d110/scratchpad/folderD/`:
- `G2-D-r1.md`: this report, written with a shell heredoc because the Write tool is blocked on this host.
- `g2r1/pre.diff`, `g2r1/pre.status`, `g2r1/pre.sha`: the pre-run snapshot.
- `g2r1/suites.log`, `g2r1/check.log`, `g2r1/base.log`: run logs.
- `g2r1/basecopy/`: copies of the 10 source files used for the base swap.
- `g2r1/mut.py`, `g2r1/mut.out`, `g2r1/mut-all.json`, `g2r1/logs/*.log`, `g2r1/bak/`: the mutant harness and its results.
- No repository file was left modified. There were no git or index writes, no staging and no formatting.
