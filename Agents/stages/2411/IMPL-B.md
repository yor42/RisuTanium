STATUS: IMPLEMENTED, PINNED TESTS UPDATED, LOCALES OWED TO THE TRANSLATOR

# PR-B #2411 implementation report

Worktree `filetools-2`, base `2460c6ab0`, plan `PLAN-B.md` with its Gate 1 amendments. Pre-existing edit `Agents/mc/filetools.md` and the untracked `PLAN-B.md` were left alone. All edited files keep CRLF; new files were converted to CRLF.

## Blocked items (amendment requests, one-time)

Identity: session `1fcdb3ba-9c57-50b0-bf8b-b30513374a8a`, agent `a3772a2749a97891b`, role `sonnet-coder`, checkout `C:\Projects\RisuAI`. Three existing tests pin the old rule and are outside my grant; I did not edit them:

1. `src/ts/process/mcp/tests/toolCapability.test.ts`: `folder classes are never remembered, elevated or auto-approved` (asserts `always === false` for `folder-write`) and `no other class is ever remembered, and only the two server classes elevate` (`folder-write` must join the `always` and `elevate` exceptions).
2. `src/ts/process/mcp/tests/toolGateFolderWriteSlot.test.ts`: `W20 ... (CG) %s asks the dialog, never the slot, and offers no always and no run` (three rows): the `offerAlways`/`offerRun` assertions must become "offered for a change that is eligible; the slot is still untouched".
3. `src/lib/Others/tests/toolApprovalFolderCard.svelte.test.ts`: `(NR) W1 the buttons are Allow once and Deny only` (the card of a plain create now has the this-reply and always buttons).

Current failures: 2 + 3 + 1 = 6 tests in these three files, all by the old assertions above, nothing else.

## Files changed

Source (all under the worktree):
- `src/ts/process/mcp/toolCapability.ts`: `folder-write` flags `{prompt, always, elevate, auditRequired}`, `autoApprove:false`; `folder-delete` unchanged.
- `src/ts/process/mcp/folder/folderTier.ts` (new): tier key, limit constants, `folderRunnable`, `ceilingAllows`, `folderTierEligible`, `reserveFolderCover` (synchronous), limit read and write, allowance key.
- `src/ts/process/mcp/toolGrants.ts`: `addFolderTierGrant`, `lookupFolderTierGrant`, `removeFolderTierGrant`, `viewEntry` rule for `internal:folder`, `ToolGrantRow.root?`, `addToolGrant` refuses `internal:folder`, revoke of the slot and a workspace delete end the allowance.
- `src/ts/process/mcp/toolAllowance.svelte.ts`: per-key generation, `endAllowancesFor`.
- `src/ts/process/mcp/toolAuthorize.ts`: the tier block before `if(grantable)`, offers, counts, answers, synchronous re-compares, `recordFolderApproval` for once, run and always.
- `src/ts/process/mcp/folder/folderGate.ts`, `folderApproval.ts`: `FolderBinding.preMode`.
- `src/ts/process/mcp/folder/folderConsent.ts`: `dropFolderTierRow` after a changing `bindFolder` and after `dropBinding`.
- `src/ts/process/request/toolLoop.ts`: `authorityCeiling?` (unset everywhere).
- `src/ts/alert.ts`, `src/ts/process/mcp/toolApproval.ts`: `'folder-write'` run class, `capReached`, `changeLimit`. (`toolApproval.ts` is not named in the brief's list; it holds the request view type that carries the fields. One-line type additions.)
- `src/lib/Others/ToolApprovalPrompt.svelte`, `src/lib/Utility/AllowanceChip.svelte`, `src/lib/Setting/Pages/Advanced/WorkspaceToolGrants.svelte`, `src/lang/en.ts`.

Tests: new `toolGateFolderTier.test.ts`, `toolGrantsFolderTier.test.ts`, `folder/tests/folderTier.test.ts`, `src/lib/Others/tests/toolApprovalFileChanges.svelte.test.ts`, `src/lib/Setting/Pages/Advanced/WorkspaceToolGrantsFolderTier.svelte.test.ts`; changed `toolGateFolderClass.test.ts` (old rule rows rewritten; its `folder_delete` row stays).

## Deviations from the plan (each deliberate)

- `ToolApprovalView.changeLimit` added beside `capReached`: the note `toolApprovalFileChangesNote(limit)` needs the limit on the offering card, and the plan had it only on the spent card.
- Scope sentence in `toolApprovalFileChangesNote` and `utility.toolGrants.folderScope` follows the Gate 1 amendment ("ends when this workspace's folder is removed or replaced"; the note says "until you revoke it in Settings or the folder is removed or replaced") instead of the plan's "another folder" wording. Other en.ts keys are the plan's, byte for byte. ui-copy: no other change was needed.
- The limit field has no failure message: no key was planned and `revokeFailed` would be false copy. A limit that cannot be saved leaves the field at the value that still applies.
- Runnable list is the BG-1 list plus the amendment's additions. `.app` stays an extension entry (it is in the BG-1 list); only the "`.app` directory leaf" case is out, as the leaf is judged by extension only.
- After the "always" save the gate compares the args and refuses with the gate text if they moved. No new compare after the dialog for the `once` path (an existing test pins `NOT_APPROVED` for arguments mutated during the dialog).
- The chip's End ends the covers but does not reset the count of the reply (said in the `folderTier.ts` comment; no UI text added).
- `removeFolderTierGrant` writes nothing when the workspace has no row (keeps the store write counts of existing consent tests). It logs no `revoked` entry (a re-bind is not a settings revoke); the single-row Revoke in Settings does log.
- M13 (grant target covered) has no reachable fixture, as the grant path is unbuilt. Not run; eligibility requires `target.kind === 'root'` and `folderTierEligible` has a unit row for a grant target.

## Test and rig notes

- The T6 concurrency test parks both gates at their read of the saved row and releases them together. Two gate calls that start at the same instant hit a rig limitation: a second simultaneous first dynamic import of the mocked `appStore` returns the real module (reproduced on the base without any tier code), so the second call fails on `AppStoreUnavailableError`. The park keeps the imports apart and still reaches the reservation in one turn; M9 dies on it.
- T4 cases `x.ps1.` and `a:b` cannot reach a card through the write fake (it refuses them as `invalid`, as the native side does), so rules for trailing dots and `:` are pinned in `folderTier.test.ts` (T17) only.
- "Dialog approvals do not count" is pinned by the `this-reply covers count too` row (the answered call plus two covers at limit 2).

## Red before green (regression reproducers on base `2460c6ab0`)

Run in a fresh extracted `git archive` of the base (no tier code), the final test files copied in: `node node_modules/vitest/vitest.mjs run src/ts/process/mcp/tests/toolGateFolderTier.test.ts` gave `30 failed | 7 passed (37)`. The regression reproducers fail on the intended defect:
- T1 (3 rows) `offerRun`/`offerAlways` undefined or false.
- T2 `(RR) the answered call writes ...`: answered `run` gives "Denied by the user".
- T3 both rows: no row stored (`Cannot read properties of undefined (reading 'internal:folder')`), and an unsaved `always` is a denial.
- T5 both rows: no `capReached`, every call dialogs.
- T18 prompt rows (`toolApprovalFileChanges.svelte.test.ts` on the base): 2 failed | 2 passed; the two `(RR)` rows fail (`language.toolApprovalAllowRunFileChanges` undefined, the base's "Allow file writes" label shown), the two `(CG)` rows pass.
The Settings `(RR)` rows and T15/T17 rows import code that does not exist on the base, so their failure there is an import/setup failure and proves nothing; their value is the mutant kills below. Compatibility guards (CG) that need a saved row fail on the base only at their precondition (no row can be written); that is not a reproduction and is labelled as such in each test.
Reclassified after the base run: `(CG) a new reply asks again` (passes on the base, vacuous there).

## Final results (after the last source edit)

- `node node_modules/vitest/vitest.mjs run src/ts/process/mcp src/ts/process/request src/ts/process/utility src/lib/Others src/lib/Setting src/lib/Utility src/lang`: `983 files passed, 5 failed; 17063 tests passed, 14 failed`. The failures: the 6 tests of the three pinned files above; 7 `localeParity` rows (new en.ts keys, owed to the translator: `toolApprovalAllowRunFileChanges`, `toolApprovalAllowAlwaysFileChanges`, `toolApprovalFileChangesNote`, `toolApprovalFileChangesLimitReached`, `utility.allowance.folderChanges`, `utility.toolGrants.classFolderChanges|folderScope|changeLimitLabel|changeLimitHelp`); one `UtilityScreen.readAloud` row that failed under load and passed alone (`44 passed`).
- `node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json` (`--max-old-space-size=8192`): `COMPLETED 12124 FILES 0 ERRORS 9 WARNINGS` (the warnings are in files this change does not touch).
- New and changed test files together: gate 37, grants and tier units, prompt and Settings components all pass; `toolGateFolderClass.test.ts` passes.
- The gate test's last edit (one label, `(RR)` to `(CG)`) was not re-run separately.

## Mutants (scratch edits applied by script, each reverted from a saved copy outside the repo; byte comparison after each revert and a SHA-256 of the five touched source files before and after all runs: identical)

Test set per mutant: `toolGateFolderTier`, `toolGrantsFolderTier`, `folderTier`, `WorkspaceToolGrantsFolderTier.svelte` (118 tests). Logs and results are in `%TEMP%\ft2-mut`.

| mutant | change | killed by |
|---|---|---|
| M1a | drop the compare after the row and limit reads | T10 row-read and limit-read rows (reply keeps its slot); first survived until that assertion was added |
| M1b | drop the compare after the log entry | T10 log-entry row |
| M1c | drop the compare before the card | T10 "card that nothing covers" row (first run survived; row added) |
| M2a | no `recordFolderApproval` on a cover | T2 covered call, T3 covered new reply |
| M2b | none on a run/always answer | T2, T3 unsaved always |
| M3 | lookup ignores `root` | T15 other folder, T9 removal fails |
| M3b | no removal on re-bind | T8 re-bind |
| M3c | no removal on unbind | T8 unbind row (first run survived; row added) |
| M4 | cap check dropped | T4 instruction file, T17 eligibility |
| M5 | workspace-write allowance key consulted | T12, T2 |
| M6 | Undo copy not required | T4 over 5 MiB, T4 disabled journal, T17 |
| M7a | false ceiling allows | T13, T17 |
| M7b | throwing ceiling allows | T13 throw, T17 |
| M7c | a ceiling adds a cover | T13 "yes covers nothing" |
| M8 | global count | T5 (3 rows), T6, T17 |
| M9 | await between check and increment | T6 concurrent, T17 |
| M10 | tier revoke keeps allowance | T7 single revoke, T15 clears |
| M11 | revoke-all bump removed | T7 revoke-all |
| M12a | no extension rule | T4 (6 rows), T17 (20 rows) |
| M12a2 | trailing dots/spaces kept | T17 |
| M12a3 | case not folded | T17, T4 capitals |
| M12a4 | move destination not judged | T17, T4 move |
| M12b | no colon rule | T17 |
| M12c | no execute-bit rule | T17, T4 exec bit |
| M12c2 | preview does not record the mode | T4 exec bit |
| M12d | no shebang rule | T17, T4 shebang |
| M14 | `ENTRY_KEYS += root` | T15 ordinary row with root |
| M15 | `addToolGrant` accepts `internal:folder` | T15 |
| M15b | per-tool row under `internal:folder` can be active | T15 per-tool row with root |
| M16 | delete covered | T4 delete, T17 |
| M17a | offers on a spent card | T5 |
| M17b | offers on an ineligible card | T4 (all rows), T13 |
| M18 | saved-row cover not counted | T5, T6 |
| M19 | limit not read from the store | T5, T6, T10 |
| M20 | a stale row covers | T9 |
| M13 | grant target covered | not run, no reachable fixture |

All run mutants were killed (the three survivors of the first pass, M1a, M1c, M3c, were killed after adding the assertions named).

## D1 (diagnostic, Gate 2)

Producer: a `git archive` of base `2460c6ab0` into a fresh `%TEMP%` directory with only this change's `src` files copied over it, running `addFolderTierGrant('ws1', 'c'x64)` through the real writer; bytes: `{"v":2,"grants":{"ws1":{"internal:folder":{"folder-write":{"at":...,"cap":"folder-write","exp":null,"root":"cccc..."}}}}}`. Consumer: a second fresh `git archive` of the unmodified base (not a git worktree) with the real base `toolGrants.ts`: `listToolGrants` reports the row `stale`, `lookupToolGrant('ws1','internal:folder','folder-write','folder-write')` is `stale`, the tool-name slot is `none`, `hasToolGrant` is false, and `addToolGrant('ws1','internal:workspace','write_file')` rewrites the file with the row's JSON byte-equal. Result: 1 passed in each. Both scratch trees and their `node_modules` junctions (unlinked non-recursively) were removed.

## Limitations

- Gate-level T6 needs the park described above; a simultaneous start hits a pre-existing mock limitation, not the tier.
- Locales: all seven are owed to the translator (parity fails until then).
- No device rows run (P1 to P8 belong to the device-runner).
- A covered change that then fails in the client still spends its slot (F13).
- The Settings limit field saves on `change`; no failure text.

## Addendum: pinned tests updated after the grant

- 	oolCapability.test.ts: the folder flags row now pins older-delete (no always, no elevate, no auto-approve) and older-write (prompt, always, elevate, no auto-approve); the all-classes row adds older-write to the always and elevate exceptions.
- 	oolGateFolderWriteSlot.test.ts (W20 CG rows): the slot is still never consulted; write, edit and move now assert the offers are present, a delete asserts none.
- 	oolApprovalFolderCard.svelte.test.ts: W1 split into a delete card with Allow once and Deny only, and a plain change card with once, this reply, always (file-change wording) and Deny.
- 	oolApproval.ts edit accepted by the coordinator as a deviation.
- Result: `node node_modules/vitest/vitest.mjs run src/ts/process/mcp src/lib/Others`: 369 files passed, 6734 tests passed, 0 failed. The 7 localeParity rows remain failing until the translator adds the 9 keys; other locales untouched.
