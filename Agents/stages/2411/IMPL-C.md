STATUS: IMPLEMENTED, ONE EXISTING TEST NEEDS A GRANT (storeImportBoot T-OB1), LOCALES PENDING (translator)

# IMPL-C #2465: opt-in "this reply"/"always" for real-folder deletes

Worktree `filetools-3`, base `61a0982e7`. No commit, push or index operation. Pre-existing edits preserved: `Agents/mc/filetools.md` (modified before this work, untouched) and `Agents/stages/2411/PLAN-C.md`. CRLF kept in every touched file; new files written CRLF.

## Files changed
Source:
- `src/ts/process/mcp/folder/folderDeleteSwitch.ts` (new): key `consent/folder-delete-switch.json`, `readFolderDeleteSwitch`, `folderDeleteSwitchGeneration`, `endFolderDeleteCover`, `noteFolderDeleteSwitchOff`, `setFolderDeleteSwitch`, `writeFolderDeleteSwitchOff(store)`, `folderDeleteEligible`, `folderDeleteAllowanceKey`, `resetFolderDeleteSwitchForTests`.
- `src/ts/process/mcp/folder/folderTier.ts`: `FOLDER_DELETE_KEY`; the count comment.
- `src/ts/process/mcp/toolAllowance.svelte.ts`: `endAllowancesOfClass` (class generation `cgen` on `HeldAllowance`, checked by `live`).
- `src/ts/process/mcp/toolGrants.ts`: `FolderTierSlot`, delete slot in `viewEntry`, `lookupFolderTierGrant`/`addFolderTierGrant` take a slot, `removeFolderTierGrant` removes both slots and ends both allowances, new `removeFolderDeleteGrants`, revoke/workspace removal end the delete allowance, `logRevoked` cap, `clearToolGrantsForRestore` (sync `noteFolderDeleteSwitchOff` beside the epoch bump; switch off written BEFORE the grants write; `removed ||= wasOn`; a throw gives `ok:false`).
- `src/ts/process/mcp/toolAuthorize.ts`: the tier block keyed by `tier.slot`; delete path as in the plan plus the Gate 1 amendment.
- `src/ts/alert.ts`, `src/ts/process/mcp/toolApproval.ts`: `ToolApprovalRunClass += 'folder-delete'` and comments.
- `src/lib/Others/ToolApprovalPrompt.svelte` (labels, delete note), `src/lib/Utility/AllowanceChip.svelte` (chip word), `src/lib/Setting/Pages/Advanced/WorkspaceToolGrants.svelte` (`CheckInput` switch under the limit field, failure text, delete-row text/scope/"No longer applies"/"Not in effect while file deletes are off").
- `src/lang/en.ts`: 8 new keys and the reworded `changeLimitHelp`. Wording is the plan's verbatim; I changed none. Other 7 locales untouched (translator).

Tests (new): `src/ts/process/mcp/tests/toolGateFolderDelete.test.ts` (45), `.../toolGrantsFolderDelete.test.ts` (18), `src/ts/process/mcp/folder/tests/folderDeleteSwitch.test.ts` (15), `src/ts/drive/tests/restoreClearsFolderDeleteSwitch.test.ts` (8), `src/lib/Others/tests/toolApprovalFileDeletes.svelte.test.ts` (4), `src/lib/Utility/tests/AllowanceChipFolderDelete.svelte.test.ts` (2), `src/lib/Setting/Pages/Advanced/WorkspaceToolGrantsFolderDelete.svelte.test.ts` (8).

No comment was made false: nothing in `toolCapability.ts`/`alert.ts` says deletes never get a grant (grep of non-test mcp sources found none); the grants header and the `viewEntry` doc were rewritten for the two slots.

## Deviations from the plan (small, deliberate)
1. The gate's read-off path calls `endFolderDeleteCover()` (generation bump + class end), NOT `noteFolderDeleteSwitchOff()`. The plan says note; that sets `heldOff`, which would keep this page reading off after ANOTHER window turned the switch back on, until reload. `heldOff` is only needed where an off could not be saved (setter, restore), and both still use `noteFolderDeleteSwitchOff()`. The bytes already say off in the gate case, so safety is the same.
2. The switch module reads `folderDeleteEligible` ops from `binding.op === 'delete'`; no new plan item.
3. (Superseded in round 3, MC-14399.) A saved delete row now carries the epoch of the turn-on it was given under and covers only while the switch reads that epoch, so a row whose removal failed (at off or at on) stays inert for good, whatever turns on later. `setFolderDeleteSwitch(false)` still reports a failed removal; `setFolderDeleteSwitch(true)` removes older rows as cleanup and its result does not depend on that.
4. Added mutant tests beyond the plan's list (see table): seal-only read, off-and-on during the audit (M11), off during the row read (M16b).

## Red before green (base `61a0982e7` extracted with `git archive` to `%TEMP%\d1base`, node_modules junction, the new test files copied in, plus a 5-line stub of `folderDeleteSwitch.ts` so the files import; the stub's reader always says off)
Regression reproducers fail at the intended assertion:
- T1 `expected undefined to be true` (offerRun); T2 `expected 'Denied by the user: folder_delete' not to contain 'Denied'`; T3 row assertion fails (no delete row); T9 `expected [ 'grant', null, null ] to deeply equal [ 'grant', 'grant', null ]`.
- T13 page and boot: `expected '{"v":1,"on":true}' to be '{"v":1,"on":false}'`; `.bin`: removed not true.
- T17: `expected 'Allow file writes for this reply' to be 'Allow file deletes for this reply'`; chip: label is "file writes, folder file changes, file deletes" with the delete word missing.
- Settings and `toolGrantsFolderDelete` rows (delete slot not a tier slot, write slot read): 14 of 18 and 6 of 8 fail.
Compatibility guards (T4..T8, T10, T11, T14..T16) fail on base only at their precondition ("a covered delete runs with the switch on", `expected null to be 'grant'`), which is the Gate 1 rule: they cannot pass vacuously. Totals on base: 67 failed, 15 passed of 82 (before the three late tests were added).
`folderDeleteSwitch.test.ts` tests the new module itself and was not run against the stub.

## Results (worktree, executed)
- `node node_modules/vitest/vitest.mjs run src/ts/process/mcp src/ts/drive/tests src/lib/Others src/lib/Setting src/lib/Utility src/lang` (final): 1034 files passed, 3 failed; 16887 tests passed, 9 failed.
  - `src/lang/localeParity.test.ts` 7 failed: `missing` lists exactly the 8 new en keys in each locale (translator's step; the run before adding `src/lang` showed it clean elsewhere).
  - `src/ts/drive/tests/storeImportBoot.svelte.test.ts` T-OB1 1 failed: it pins the exact set of `consent/` keys a boot `.bin` import writes (four keys); the clear now also writes `consent/folder-delete-switch.json`. NEEDS A GRANT: that file is not mine. Exact edit: in test `T-OB1 boot_bin_import_clears_reach_the_installed_store`, rename "the four consent keys" to "the consent keys", and change the last expectation to `.toEqual([...Object.keys(Object.fromEntries(planted)), 'consent/folder-delete-switch.json'].sort())`, optionally planting `consent/folder-delete-switch.json` as `{"v":1,"on":true}` and asserting it reads `{"v":1,"on":false}` afterwards.
  - `src/lib/Utility/tests/UtilityScreen.readAloud.svelte.test.ts` 1 failed under the full parallel run (also in the first full run) and `SettingCheck.sound` hook-timed-out once; both PASS alone in the worktree and on the base extraction (49/49 each time). Treated as load flakes; unrelated files.
- svelte-check: `node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json`: 0 errors, 9 warnings (all pre-existing: Windowed harness, Hold fixtures, tsconfig overwrite notices), 12142 files.
- T18 (base's pinned delete tests unchanged): `toolGateFolderClass`, W20, `toolApprovalFolderCard`, `toolCapability`, `folderTier`, `toolGateFolderTier` all in the passing set above.

## Mutants (temporary edits through `%TEMP%\mut\run.mjs`; each file saved outside the repo and the revert compared by bytes inside the harness and by sha256 before/after the whole run: all OK, `git diff --stat` identical)
Tests used: the five new mcp/drive files + `folderTier.test.ts` + `toolCapability.test.ts` (core), the three UI files (U rows).
| mutant | result and first killer |
|---|---|
| M1 switch not consulted for deletes | KILLED 19: T1 absent, T4 variants |
| M2 switch read memoized | KILLED 11: T4/T6 |
| M2b off read keeps allowance | KILLED 2: T6 bytes rewritten, T6 second graph |
| M3 off does not end the class | KILLED 5: T5 chip/again |
| M4 `toolGrantsOffered()` dropped | first run SURVIVED (heldOff set in the same step as the seal made it redundant); added T4 "seal alone" test; now KILLED 1 |
| M5 `keep` not required | KILLED 3: T7 over 5 MiB, journal off |
| M6a `cap===` dropped / M6b `base===` dropped | KILLED 2 (T7 AGENTS.md, eligibility table) / KILLED 1 (eligibility table) |
| M7 delete covered by write tier | KILLED 27: T1, T8 |
| M8 write covered by delete tier | KILLED 2: T8, T16 |
| M9 separate delete count | KILLED 2: T9, T10 |
| M10 check and increment not one step (deferred increment) | KILLED 2: T10, `folderTier.test` count |
| M11 no `switchHolds()` after the audit | KILLED 1: T11 off-and-on during the audit (new) |
| M12a root ignored / M12b write slot read / M12d delete slot not a tier slot | KILLED 2 / 2 / 22: T-extra stale row, `toolGrantsFolderDelete` T12, T3 |
| M12c `folder-delete` flags allow always (unreachable-flags guard) | KILLED 3: `toolCapability.test` TS-20, T12 |
| M13 reset removed / M13b failure swallowed / M13c removed ignores switch / M13d grants before switch / M13e restore does not hold off | KILLED 7 / 3 / 1 / 3 / 2: `restoreClearsFolderDeleteSwitch` |
| M14 re-bind removes write slot only / M14b no delete allowance end / M14c revoke / M14d workspace removal | KILLED 4 / 2 / 1 / 1: T15 |
| M15 run/always honoured after off | KILLED 2: T11 |
| M16 offers while count spent / M16b offers after the switch stopped holding | KILLED 1 (T9) / first run SURVIVED, added T11 "off while the row is read"; now KILLED 1 |
| M17a false ceiling allows / M17b throwing ceiling allows | KILLED 5 / 3: T7, eligibility |
| MH heldOff not set by the setter | KILLED 4: T5 failed off-write, restore tests |
| M18 class generation not checked | KILLED 4: T5 |
| M19 off keeps saved delete rows | KILLED 1: T16 |
| M20 lookup/add ignore the slot | KILLED 35 |
| U1 run label / U2 note / U3 chip word / U4 row text / U5 off note | each KILLED 1 by the matching T17 UI file |

## D1 (diagnostic, Gate 2)
Fresh empty `%TEMP%\d1clean` from `git archive 61a0982e7` (not a worktree). Row bytes produced by this PR's real writer: `{"v":2,"grants":{"ws1":{"internal:folder":{"folder-delete":{"at":1797847246983,"cap":"folder-delete","exp":null,"root":"aaaa...(64)"}}}}}`. Base code: `listToolGrants` status `stale`; `lookupFolderTierGrant('ws1', ROOT)` (write slot) `none`; a rewrite for another grant keeps the row byte-equal. 1/1 passed. A scratch capture test that produced the bytes was created in the worktree and deleted (git status clean of it).

## Limitations and notes for the PR body
- Unattended runs have no `authorityCeiling` producer, so a saved delete row covers them like the PR-B write tier (Gate 1 note).
- The Undo-copy condition is judged at delete time; the copy can be evicted by the journal caps (50 entries, 50 MiB); the card note says "while its copy is kept".
- A call past its last check finishes after an off (MC-14243). The "off" of another window is honoured at the next read, including the one after the audit entry.
- Failed off-write: `heldOff` keeps this page off and the checkbox shows off; other windows and this page after a restart read the stored value (still on) until an off write succeeds. The settings text only says "Try again"; retrying means turning on and then off.
- Gate 2 device rows P1-P6 (PC) are not run here; native unlink and rendering need the device.
- `src/lang` for the other 7 locales is the translator's step; `localeParity` is red until then.

## Amendment/grant requests
1. `src/ts/drive/tests/storeImportBoot.svelte.test.ts` (edit above). Nothing else needed.

## Follow-up: T-OB1 edit applied
`src/ts/drive/tests/storeImportBoot.svelte.test.ts` T-OB1 now plants `consent/folder-delete-switch.json` as on, expects it `{"v":1,"on":false}` after the boot .bin import, and pins the written consent key set as the four plus that key. `vitest run src/ts/drive/tests`: 336 files, 6406 tests passed, 1 skipped, 0 failed. Remaining red elsewhere: `localeParity` (translator).

## Gate 2 round 1 remediation
Defect (MC-14397): a delete row whose removal failed at off, or saved after another window's off, could cover a delete once the switch was on again.
Changes:
- `folderDeleteSwitch.ts` `setFolderDeleteSwitch`: turning ON first removes the stored delete rows (`takeBackDeleteRows`) and writes nothing, returning false, if that fails; turning OFF returns false when the row removal failed (switch stays off, `heldOff` stays set).
- `toolAuthorize.ts` always-answer path: after `addFolderTierGrant` for a delete, a fresh switch read that finds it off (or a seal) ends the cover, makes the answer a single approval and removes the row again (`removeFolderDeleteGrants`, best effort, still inert).
- `en.ts`: `deleteSwitchNotSaved` is now "Couldn't save the setting. Try again." (other 7 locales: translator).
Tests (`toolGateFolderDelete.test.ts` T16, Settings test): old pin of the defect replaced; new regression reproducers P1 (two: row removed on turn-on; turn-on refused while removal fails) and P2 (always answered after another window's off leaves no row), all RED on the code before this change (4 failures, first `expected true to be false` and `expected { at: ... } to be undefined`), now green; Settings refusal test added. The Settings test waits 30 ms after a click because the setter loads the grants store on demand.
Mutants rerun (all KILLED, reverts proven by byte compare and sha256 before/after): M3, M13/13b/13c/13d/13e, M15, M19, MH; new R1 (on does not remove rows, killed by P1), R1b (on writes despite failed removal, P1 refusal), R1c (same mutant, Settings refusal test), R2 (off ignores failed removal, T16), R3 (always path does not re-read the switch, P2), R3b (row left in place, P2).
Results: `vitest run src/ts/process/mcp src/ts/drive/tests src/lib/Others src/lib/Setting`: 936 files, 15373 tests passed, 1 skipped, 0 failed. svelte-check: 0 errors, 9 pre-existing warnings. `src/lang` not rerun (`localeParity` stays red until the translator step).
Residual: turning ON in a window while the grants store is sealed (restore) is refused (removal returns false), which is the safe side.

## Gate 2 round 2 remediation
Defect: `setFolderDeleteSwitch(true)` awaited the row removal before writing on, so an off (Q3, a fast double toggle) or a restore reset (Q6) that began meanwhile could be overwritten by the on write, and `heldOff=false` cancelled it.
Mechanism change (not a patch of the symptom) in `folderDeleteSwitch.ts`:
- One module-level promise chain (`serialized`) for EVERY write of `consent/folder-delete-switch.json` from this page: the off write of `setFolderDeleteSwitch(false)`, the on write, and the restore reset `writeFolderDeleteSwitchOff(store)` used by `clearToolGrantsForRestore`. A later-requested off or reset therefore always writes last. A queued step only reads and writes the switch file: it never waits on the grants store or a user answer, and the on path does its row removal (which uses the grants chain) BEFORE entering the switch chain, so the restore (inside the grants chain) can queue its reset without a deadlock; a test holds a removal and finishes a restore meanwhile.
- A new counter `offs`, bumped only by `noteFolderDeleteSwitchOff` (setter off and restore, synchronously, in the same step as the seal), not by a gate call that merely read the switch off. The turn-on takes `offs` before its removal; inside its queued step it writes nothing if `offs` moved, and after the on write, if `offs` moved, it re-writes off and returns false, leaving `heldOff` set; `heldOff=false` only when nothing moved.
- Round 1 guarantees kept (on removes rows first and is refused when that fails; off reports a failed removal; the always answer re-reads the switch).
Reproducers, RED on the code before this change (`expected true to be false` in 4 of 4 RR cases; Q6 "between removal and write" was green already because the seal makes the removal return false, kept as a guard): `src/ts/process/mcp/folder/tests/folderDeleteSwitchRace.test.ts`: Q3 on-then-off without awaiting (bytes and read end off, on returns false, off returns true); Q6 restore while the on is being written (restore ok, bytes off); off requested during the row removal (the losing on writes nothing at all: stored writes are exactly `[off]`); off requested while the on is being written (the off and the reset are not stored until the held on write is released: this pins the queue); off-then-on still ends on; a restore finishes while a turn-on waits for the grants store.
Mutants (temporary edits, byte-compared reverts and sha256 before/after, all OK): S1 queue removed KILLED, S2 post-write re-check removed KILLED, S3 pre-write check removed KILLED (stored writes show a transient on), S4 offs not bumped KILLED, S5 restore reset not queued KILLED, S6 off write not queued KILLED; rerun R1, R1b, R2, M2, M3, M13-M13e, MH, M19 all KILLED. S1, S3, S5, S6 survived the first test set (the post-write re-write made the final state equal) and were killed after adding the "nothing stored until the held write is released" and "stored writes are exactly [off]" assertions.
Results: `vitest run src/ts/process/mcp src/ts/drive/tests src/lib/Others src/lib/Setting`: 937 files, 15381 tests passed, 1 skipped, 0 failed. svelte-check: 0 errors, 9 pre-existing warnings.
Known and accepted, not fixed here: the cross-page lost update of consent stores (the writes are unconditional and there is no cross-page lock; see `Agents/stages/1447/stageB/gate2r1.md` and `Agents/stages/2395/g1-r3.md`). The chain serializes writes of ONE page only; another window can still overwrite the switch file, and the gate reads it fresh at every call, so another window's on can only enable the tier for rows that this page's off/on rules removed.

## Gate 2 round 3 remediation (epoch, MC-14399)
Defect class: three rounds of revival races between turning the switch on and saved "always" rows, each fixed by ordering the removal and the on-write. Replaced by a mechanism that does not depend on removal timing.
Mechanism:
- Switch file `{"v":1,"on":true,"epoch":"<32 hex>"}` / `{"v":1,"on":false}`; any other bytes (including an on without a well-formed epoch) read off. `readFolderDeleteSwitch()` returns the epoch or null (null also while `heldOff`). Every turn-on mints a fresh epoch with `crypto.getRandomValues(new Uint8Array(16))` (present in the happy-dom, jsdom and node vitest environments used here; the app's random-id helper was not needed).
- Delete row `{at, cap:'folder-delete', exp:null, root, epoch}`; `FOLDER_DELETE_ENTRY_KEYS` is used only for the delete slot, so a folder-write row carrying an `epoch` key is stale. `lookupFolderTierGrant(ws, root, slot, epoch)` is active for the delete slot only when the row epoch equals the passed epoch. `addFolderTierGrant` for the delete slot stamps the passed epoch and refuses (false) without a well-formed one. An older build reads any `folder-delete` row as stale (D1 recaptured with an epoch, below).
- Gate (`toolAuthorize.ts`): the tier carries the epoch of its FIRST switch read (`tierEpoch`); `switchGen` is re-taken right after that read (an epoch change seen by that very read bumps the generation for the call being processed); the post-audit read must return the same epoch; the "always" answer stamps the start epoch, and its re-read only downgrades the answer to once (no removal call; `removeFolderDeleteGrants` import dropped). A read that sees an epoch other than the last one this page saw calls `endFolderDeleteCover()` (an off-then-on in another window ends held "this reply" permissions).
- `setFolderDeleteSwitch(true)`: queues the epoch write on the serialized chain at once (pre- and post-write `offs` checks kept), clears `heldOff` only if `offs` has not moved, then takes back rows of other epochs as cleanup whose outcome does not change the return value. Round-1/2 removal-ordering machinery is gone; chain, `offs`/`heldOff`, `switchGen`/`switchHolds`, restore seal and the restore reset (`{"v":1,"on":false}` before the grants write) are kept.
- Settings: a request counter; only the latest settled `changeSwitch` shows the not-saved text and sets the display from a fresh `readFolderDeleteSwitch()`; the page passes the current epoch to the row list, so a delete row with another (or no) epoch shows "No longer applies" while the switch is on (the "Not in effect" note stays for the switch-off case). No new en key was added.
Tests: all switch bytes updated to the epoch form. Inverted (they pinned removed behaviour): Settings "(RR) it is refused ... while the stored delete rows cannot be taken back" is now "it holds and shows on although the rows cannot be taken back"; Race "(CG) during the removal ... the seal already refuses the turn-on" is now a restore during cleanup that leaves the switch off though the on held; P1 "refused" is now "holds, and the old row gets the card with its offers". New: reviewer probe A as a gate test (off and on from this page while the always row is written); ui probe as a Settings test (off cleanup settling after a later on); cross-window off-then-on with a live "this reply" permission; old-epoch row after a failed off-removal then on gets the card; no/malformed/short/non-string epoch row stale; folder-write row with an epoch key stale; on succeeds while removal fails; exact on/off bytes and on-without-epoch reads off; fresh epoch per on; epoch change ends the permission; restore reset bytes; audit entries show an always answer downgraded to once; three gate tests where the epoch, the seal or a cover end arrives while the log entry is written (using `resetFolderDeleteSwitchForTests` to model a page with no memory, so only the guard under test can refuse); a heldOff read that does not touch the store and an off landing during a read. T-OB1 only needed the planted bytes updated to the epoch form.
Mutants (harness `%TEMP%\mut\run3.mjs`/`run4.mjs`, each revert byte-compared in the harness; sha256 of every touched file identical before and after): KILLED E1 lookup epoch comparison dropped, E2 after-audit epoch equality dropped, E2b always re-read equality dropped, E3 stamps current instead of start epoch, E4 epoch change never ends the permission, E5 Settings shows `saved&&next`, E5b latest-call check dropped, E5c epoch note dropped, E6 epoch not random, E7 on fails when cleanup fails, E8a/E8b pre/post-write off checks, E9 chain removed, E10 off write not queued, E11 restore reset not queued, E12 offs not bumped, E13 epochless row valid, E15 switchGen not re-taken, E16 heldOff pre-check, E16b heldOff during the read, E17 turn-on keeps earlier permissions, E18 add without epoch, E19 downgrade removed, M11n no switchHolds after the audit, M2n memoized read, M2bn first read off keeps the permission, M12an root ignored, plus the unchanged earlier M1, M3, M5-M10, M12b-d, M13-M13e, M14-M14d, M15, M16, M16b, M17a/b, M18, M19, MH, U1-U5. Survivors and how they were resolved: E2, E2b, E5, E8a, E16, E19 survived the first test set and were killed after adding the tests above. M4n (seal ignored only in `switchHolds`) and M4o (seal ignored only in the post-audit read) each survive alone because the two checks guard the same condition; M4p (both dropped) is KILLED by the restore-during-audit test. Not killable and not claimed: the old M2/M2b/M12a/M20 patterns no longer exist as written (replaced by M2n, M2bn, M12an); M20n was a no-op edit.
Red first: the new reproducers were red on the round-2 tree (reviewer probes `r3.probe.test.ts` A and `ui.probe.test.ts` failed there; their outputs are in `%TEMP%\ft-g2c-3\probe\out.txt`/`out-ui.txt`); this session did not rebuild the round-2 tree, so for the tests added only here the red evidence is the mutant kills above (each guard removed turns a repository test red).
Results: `vitest run src/ts/process/mcp src/ts/drive/tests src/lib/Others src/lib/Setting src/lib/Utility`: 1021 files, 16583 tests passed, 1 skipped, 1 failed under load: `gateBypassInventory.test.ts` (g) timed out at 29.8 s; it passes alone (19/19) and does not import the changed switch code beyond the gate. svelte-check: 0 errors, 9 pre-existing warnings. `src/lang` not rerun (`localeParity` stays red until the translator step; no new key this round).
D1 recaptured with the real writer: `{"v":2,"grants":{"ws1":{"internal:folder":{"folder-delete":{"at":...,"cap":"folder-delete","exp":null,"root":"aaaa...","epoch":"cccc..."}}}}}`; base `61a0982e7` extraction reads it stale, the write slot `none`, and a rewrite for another grant keeps it byte-equal: 1/1 passed.
Accepted limitations, not fixed here: (1) the cross-page lost update of consent stores (unconditional writes, no cross-page lock; `Agents/stages/1447/stageB/gate2r1.md`, `Agents/stages/2395/g1-r3.md`): another window can still overwrite the switch file or the grants file, and the gate reads the switch fresh at every call. (2) An inert row may remain until the next toggle: a row whose removal failed (at off or at on) covers nothing under any later epoch and is removed by the next successful off or on cleanup; Settings lists it as "No longer applies" while the switch is on.
