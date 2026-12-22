STATUS: IMPLEMENTED (Gate 2 pending)

# IMPL-D: stage D implementation of PLAN-D r4.1 (#2675, closes #2510 and #2722)

## Summary
- Steps 1-7 implemented as planned in clone `/home/yor42/Projects/RisuTanium-folderD` (branch `claude/folderD`, base `55ed364c8`). No git writes; nothing staged.
- Every class-G row of "Required tests" was written. Each is red on base (`55ed364c8` sources, new tests) or, where the plan names one, red on its mutant. All 46 mutant runs (MD1-MD34 minus the retired MD12c and the declared-unkillable MD28, plus three extras: MD3b, MX1 and the MD22 a/b/c split) were killed by the named test, and every revert was byte-exact (sha256-checked).
- Targeted suites green except `localeParity` (7 rows, red as expected: 17 new en.ts keys await the translator). `pnpm check`: 0 errors, 9 warnings (all pre-existing, none in changed files).
- **Blocking caveat (environment):** local Node is v26.15.1. Under it, the base itself fails 58 targeted tests (`localStorage.getItem` TypeError, the Node-26 trap the plan names). So every test command below ran under the system Node v22.22.1 (`/usr/bin/node`); CI uses Node 24. `pnpm check` ran under the default Node 26.

## Changed files (all LF, checked with `git ls-files --eol`; `git diff --check` clean)
Source (11):
- `src/ts/process/mcp/folder/folderTier.ts` (+57/-2): new `folderGrantScope`, `folderTierRightOf` and `grantAlwaysState`, a grant branch in `folderTierEligible` (root branch byte-identical), and type-only imports of `ToolLoopGrantEntry`, `FolderGrantView` and `FolderRight`.
- `src/ts/process/mcp/folder/folderDeleteSwitch.ts` (+55/-8): a grant branch in `folderDeleteEligible` (root branch unchanged; one doc sentence added); `endFolderGrantAllowances(grant, slot?: FolderTierSlot)`; private `clearGrantDeleteRows()`; the off branch now returns `saved && removed && cleared`; a static import of `isDesktopTransport`; a type import of `FolderTierSlot` from `../toolGrants`.
- `src/ts/process/mcp/toolAllowance.svelte.ts` (+11/-7): `HeldAllowance.folderGrant?`, `grantAllowance(state, key, folderGrant?)`, and `endAllowance` passes `folderGrant` to `appendAudit`.
- `src/ts/process/mcp/toolAuthorize.ts` (+138/-23), Step 2:
  - helpers `FolderGrantRule`, `grantAlwaysOf` (list inside try/catch, giving `row` and `offerable`) and `setGrantAlways` (never throws);
  - `tierBase` for both targets, with `grant` and `audit`; `tierSubject` taken before the first await;
  - the dynamic import of `./folder/folderGrants` as the tier block's first await (on failure, `tier = null`);
  - `subjectHolds` (sync, never throws); sites (a), (b), (d) and (e) as planned; the `offers` line is unchanged;
  - `offerAlways` with `alwaysOfferable`; `grantFolder` on every grant folder card (escaped); `grantSession` only with `offerAlways` and a Session entry;
  - the terminal barrier right after the pre-question argument comparison;
  - grant `always` through `setFolderGrantAlways`, with the root path unchanged in its own `else if` branch;
  - `folderGrant: tier.audit` on the covered and stale entries (spread only when defined, so the root input objects are unchanged).
- `src/ts/process/mcp/toolApproval.ts` (+4) and `src/ts/alert.ts` (+4): `grantFolder?: string` and `grantSession?: boolean`, documented as display-only.
- `src/lib/Others/ToolApprovalPrompt.svelte` (+15/-5): `grantCard`; the grant run, always and note labels; a `data-tool-approval-grant-folder` line (`{toolApprovalGrantFolder} <bdi>{grantFolder}</bdi>`) after the server line; a `data-tool-approval-grant-session` note after the file-changes note. No data-part was added.
- `src/lib/Manager/ManagerAssistantFolders.svelte` (+92/-6), Step 6:
  - `deleteEpoch` read on mount and in `settle()`; `savedOf`, `describedBy`, `alwaysLineId`, `savedRemoveId`;
  - the saved block (`data-part="manager-folder-saved"`) after `<ManagerFolderUndo>`, with a per-slot Remove;
  - `removeSaved`, with the allowance end before `clearFolderGrantAlways` and focus moving to the other slot's Remove, else the alias;
  - `endFolderGrantAllowances` before each native call in narrow, remove, removeAll, submit (replace), and removeAllSaved (for a `ready` snapshot);
  - the per-row line `manager-folder-always-line` and the footer line `{uid}-always-line-all`, referenced from Remove, Choose again, Change access, every rights checkbox (beside its reason id) and Remove all.
- `src/ts/themePack/areaParts.ts`: `manager-folder-always-line` and `manager-folder-saved` added to `MANAGER_PART_NAMES`. `src/ts/themePack/registries/manager.ts`: `manager-folder-saved` added to `MANAGER_REACH`. `src/styles.css` is untouched.
- `src/lang/en.ts` (+19/-2): 17 new keys (8 toolApproval, 9 `utility.manager.folders`) and the 2 value edits (`toolGrants.deleteSwitchLabel`, `utility.workspaces.folderPhoneNote`), worded exactly as the plan's Copy section.

Fixture (1): `src/ts/process/mcp/folder/tests/folderWire.ts` (+2): `case 'folder_grants_clear_delete_always': return { kept: true }`.

Tests (8):
- `src/ts/process/mcp/tests/toolGateFolderGrant.test.ts` (+604/-3): the `h.notices` capture (the alertPrompts mock now records notices), `resetFolderDeleteSwitchForTests()` in `beforeEach`, and a new `describe('D the tiers of an assistant folder grant')`.
- `src/ts/process/mcp/tests/toolGateFolderDelete.test.ts` (+34): the D-T5d desktop rows only, placed before the last "second module graph" block.
- `src/ts/process/mcp/tests/toolGateFolderTier.test.ts` (+28/-1): D-C2 and `resetFolderDeleteSwitchForTests()` in `beforeEach` (G10).
- `src/ts/process/mcp/folder/tests/folderTier.test.ts` (+94/-6): the old `grant as never` row is removed; it now has grant-positive and grant-negative rows.
- `src/ts/process/mcp/folder/tests/folderDeleteSwitch.test.ts` (+84/-2): the `entry: {}` grant is replaced by a real entry that lacks `delete`, so the existing row asserts the same `false` for a real reason.
- `src/lib/Others/tests/toolApprovalFileChanges.svelte.test.ts` (+47) and `toolApprovalFileDeletes.svelte.test.ts` (+31).
- `src/lib/Manager/ManagerAssistantFolders.svelte.test.ts` (+201/-1): mocks for `readFolderDeleteSwitch` (via `importOriginal`, so `endFolderGrantAllowances` is real) and `clearFolderGrantAlways`.

Not touched: the 7 non-English locales (translator), `Agents/mc/folderD.md` (pre-existing untracked file, preserved), `Agents/stages/2636/STAGE_HANDOFF-D.md`, `toolGrants.ts`, `folderGrants.ts`, `folderGate.ts`, `folderApproval.ts`, `folderConsent.ts`, `folderWriteFake.ts`, `folderUndoRig.ts`, `assistantFolders.svelte.ts`, `tests/toolAllowance.test.ts`, `tests/toolAuditStore.test.ts`, all native files, `src/styles.css`.

## Deviations from the plan (with reasons)
1. **D-T7c is in the grant gate file**, not `toolAllowance.test.ts` or `toolAuditStore.test.ts`. The plan allows "(or the grant gate file)"; that file has the real audit writer and store. Neither of the other two files was edited.
2. **A failed or rejected list makes "always" not offerable for a Session grant too.** The plan says "A failed or rejected list is not offerable" without naming a duration. I took the stricter reading; D-T8a tests the failure rows on Remembered only, as specified.
3. **The manager passes a `FolderTierSlot` to `endFolderGrantAllowances`,** mapping `'changes'` and `'delete'` to `FOLDER_TIER_KEY` and `FOLDER_DELETE_KEY`. The plan types the helper's slot as `FolderTierSlot`; to do this the manager imports the two constants from `folderTier.ts`.
4. **New `data-testid`s on new manager elements:** `manager-folder-saved`, `-saved-changes`, `-saved-deletes`, `-saved-remove-changes`, `-saved-remove-delete`, `-always-line`, `manager-folders-always-line-all`. Test hooks only.
5. **A grant `always` with a null grants module** answers `once` with no notice. This is unreachable (a failed import sets `tier = null`) and is never routed to `addFolderTierGrant`.
6. **Extra mutants beyond the plan:**
   - MD3b: another subject counted;
   - MD22 split into a/b/c, one per action, as the plan says;
   - MX1: the desktop check removed from `clearGrantDeleteRows`. This kills the off-desktop D-T5d row, which passes on base by design (a compatibility guard on base).
7. **D-T9d used the plain `clearToolGrantsForRestore()`.** It returned `ok: true` against the rig's store fake, so the `keep-sealed` fallback was not needed.
8. **The D-T6/D-T6b rows are grouped into five tests** (three D-T6 and three D-T6b, with the D-T6b (i) and (ii) sequence in one test), and the plan's D-T6 checklist is covered across them. Seven card tests carry D-T9: three G rows in each card file plus one CG row each.

## Required tests: red on base (sources at `55ed364c8`, new tests)
Method: copy the 11 source files to `scratchpad/folderD/impl/implcopy/`; write each `git show 55ed364c8:<file>` into the tree; run the 8 touched test files; copy back; run `sha256sum -c` over all 20 changed files (all OK).
Command: `cd /home/yor42/Projects/RisuTanium-folderD && /usr/bin/node node_modules/vitest/vitest.mjs run <8 test files>`. Log: `scratchpad/folderD/impl/base-newtests.log`, reasons in `impl/base-reasons.txt`.
Result: 50 failed, 276 passed (326). Every new G row fails on base.
- Behavioural reds: D-T1a-h, D-T2a-c, D-T3a/b gate, D-T4, D-T5a, D-T5c, D-T7a-d, D-T8a/b, D-T9 (gate and card), D-T9c, D-T9d, the D-T5d desktop rows (`expected true to be false` / no clear call), D-T6 (two rows) and the folderDeleteSwitch D-T3a/b and ceiling rows.
- Reds that come only from a missing export (`... is not a function`): D-T5b (gate), D-T6b (three rows), folderTier D-T3c, D-T1b (unit), grantAlwaysState (two rows), and the `endFolderGrantAllowances` row. These are not reproducers; each is shown red on its mutant below.
- Base passes, as designed (class C or compatibility): D-C2, the off-desktop D-T5d row, and the workspace "(CG)" card rows.

## Mutants: each red on its named test, green on the implementation
Harness: `scratchpad/folderD/impl/mutants.py`. Per mutant it checks the tree against the implementation copy, applies one exact replacement (count asserted at 1), and runs `/usr/bin/node node_modules/vitest/vitest.mjs run <files> -t <pattern>`. It then copies the original back and records a sha256 equal to the implementation copy (all `restored=True`; a final `sha256sum -c` over all 20 changed files was OK).
Results: `impl/mutants-all.json`; per-mutant logs: `impl/mutant-logs/<id>.log`.

| Mutant | Rule broken | Command files / -t | Red rows (implementation: green) |
|---|---|---|---|
| MD1a | changes predicate drops Once check | folderTier + grant gate / D-T3a | folderTier D-T3a (the gate row stays green: the preview gives a Once change `undo:'off'`, as the plan states) |
| MD1b | delete predicate drops Once check | folderDeleteSwitch / D-T3a | D-T3a (delete) |
| MD2 | one constant key for every grant | grant gate / D-T1a | D-T1a |
| MD2b | ceiling gets `''` | grant gate + folderTier / D-T1b | D-T1b gate + unit |
| MD3 | lookup ignores bad state | grant gate / D-T2a | D-T2a |
| MD3b (extra) | lookup ignores subject | grant gate / D-T2a | D-T2a |
| MD4 | separate count per slot and grant (count object per allowance key) | grant gate / D-T4 | D-T4 |
| MD5 | no epoch compare | grant gate / D-T5a | D-T5a |
| MD6a | switch-off skips the native clear | grant gate + delete gate / D-T5b\|D-T5d | D-T5b + 3 desktop D-T5d rows |
| MD6b | delete set without epoch | grant gate / D-T5c | D-T5c |
| MD7a | cover entry without folderGrant | grant gate / D-T7a\|D-T7d | D-T7a, D-T7d |
| MD7b | stale entry without folderGrant | grant gate / D-T7d | D-T7d |
| MD8 | stale once-key without grant id | grant gate / D-T7b | D-T7b |
| MD9 | offerable ignores store | grant gate / D-T8a | D-T8a |
| MD10 | grant delete allowance keyed under `internal:workspace` | grant gate / D-T5b | D-T5b |
| MD11 | endAllowance drops folderGrant | grant gate / D-T7c\|D-T7d | D-T7c, D-T7d |
| MD12a | site (a) drops subjectHolds | grant gate / D-T1c | D-T1c (fails on "no covered entry": a covered entry was written) |
| MD12b | site (b) drops subjectHolds | grant gate / D-T1d | D-T1d (gate returned null = ran) |
| MD12d | site (d) drops subjectHolds | grant gate / D-T1e | D-T1e `run` row (fails first on audit `run` instead of `once`); `always` row green, as planned |
| MD13 | grant always goes to addFolderTierGrant | grant gate / D-T2c | D-T2c |
| MD14 | manager shows stale delete epoch | manager / "D-T6 " | D-T6 "nothing shows ..." row |
| MD15 | not-saved answers always | grant gate / D-T8b | D-T8b |
| MD16 | clear ignores kept:false | delete gate / D-T5d | D-T5d kept:false row |
| MD17 | grant delete drops runnable rule | folderDeleteSwitch + grant gate / D-T3b | D-T3b delete slot (unit) and gate |
| MD18 | runnable rule on root delete | folderDeleteSwitch / "a runnable name does not stop a delete" | that existing (CG) row |
| MD19 | list without try/catch | grant gate / D-T8a | D-T8a (rejected-list row throws) |
| MD20 | card ignores grantSession | both card files / D-T9 | Session-line rows (2) |
| MD20b | grant run label ignored | both card files / D-T9 | Remembered rows (2) |
| MD21 | saved Remove skips allowance end | manager / D-T6b | (i)/(ii) |
| MD22a/b/c | Remove / Narrow / replace skip allowance end | manager / (iii) | (iii) each |
| MD23 | stale entry without subjectHolds | grant gate / D-T1f | D-T1f (ii) |
| MD24 | clear returns true on desktop unsent | grant gate + delete gate / D-T5b\|D-T5d | D-T5b + 3 desktop rows |
| MD25 | no focus after saved Remove | manager / (i) and (ii) | (i)/(ii) |
| MD26 | terminal barrier removed | grant gate / D-T1 | D-T1c, D-T1d, D-T1f(i), D-T1f(ii), D-T1g, D-T1h (D-T1a, D-T1b and D-T1e x2 stay green: not barrier rows) |
| MD27 | barrier keyed on `tier !== null` | grant gate / D-T1h | D-T1h |
| MD28 | `subjectHolds` true with null module | n/a | Declared unkillable by test (unreachable; the plan's "Not tested"). By reading: `subjectHolds` returns false when `grantRule === null`, and the import's catch sets `tier = null` |
| MD29 | stale entry gated on switchHolds for root | tier gate / D-C2 | D-C2 |
| MD30 | raw alias | grant gate / D-T9c | D-T9c |
| MD31 | grantFolder only with offers | grant gate / D-T3a\|D-T3b\|D-T4 | D-T3a gate, D-T3b gate, D-T4 |
| MD32 | removeAllSaved skips snapshot end | manager / (iv) | (iv) |
| MD33 | replace maps to create | folderTier / D-T3c | D-T3c |
| MD34 | grantSession from offers | grant gate / D-T9d | D-T9d |
| MX1 (extra) | desktop check removed | folderDeleteSwitch / D-T5d | off-desktop D-T5d row (the grants module was loaded) |

MD12c is retired in r4 and was not built.

## Verification commands and results (final tree)
- Targeted suites (24 plan/D-C1 files in `impl/suites.txt` plus 14 importing suites in `impl/extra.txt`): `/usr/bin/node node_modules/vitest/vitest.mjs run <38 files>` gave 37 files passed and 1 failed (localeParity); Tests 1195 passed, 7 failed (all 7 are localeParity, each "missing" exactly the 17 new keys). Log: `impl/final-tests.log`.
  - D-C1 included: `toolGateFolderDelete.test.ts` gives 61 passed (the 58 pre-existing with unchanged assertions plus the 3 D-T5d rows; T5, T6b and T16 green with the `{kept:true}` fixture). The `(NR)` no-card rows (subject deleted / seal taken while the preview reads) are green. The `utilityGrantRun`, `restoreClearsFolderDeleteSwitch`, `deviceConsentClear`, `grantHistoryClear`, `folderGrantsV2`, `managerParts`, `WorkspaceToolGrantsFolderDelete` and `WorkspaceFolderSection` suites are green.
- `src/ts/themePack` + `src/lang` directories: 115 files passed, 1 failed (localeParity, 7 rows); 6002 passed, 1 skipped. Log: `impl/theme-lang.log`. (Run before the final comment-only rewrap in `folderDeleteSwitch.ts`; the 38-file run above came after it.)
- `NODE_OPTIONS=--max-old-space-size=8192 pnpm check`: exit 0, `COMPLETED 12335 FILES 0 ERRORS 9 WARNINGS` (the warnings are in pre-existing harness/fixture files and tsconfig). Log: `impl/check-final.log`.
- Baseline before any edit (Node 22): the 24 suites gave 854/854 passed (`impl/base-node22.log`). Under Node 26: 58 failed on base (`impl/base-node26.log`).

## Open issues
- **localeParity** is red until the translator writes the 17 keys in ko, cn, zh-Hant, vi, de, es and ja, and updates the 2 edited values (`deleteSwitchLabel` now names assistant folders; `folderPhoneNote` drops its first sentence). Those two edits are value-only and do not affect parity.
- **Records** (`Agents/mc/folderD.md`, `Agents/stages/2636/STAGE_HANDOFF-D.md`) are outside this grant and were not written.
- **Not tested, per the plan:** the try/catch around the tier's dynamic import of `folderGrants` (MD28). Check it by reading at Gate 2.
- **Copy:** the final wording is for Gate 2's per-string ui-copy review.
- **PC rows owed to stage F (#2678):** unchanged from the plan's Open items.
- **Environment:** tests ran under Node 22.22.1, not the CI's Node 24, because local Node 26 breaks the base.
