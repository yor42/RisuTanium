STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# PR-C #2465: opt-in "this reply"/"always" for real-folder deletes (workspace folder)

Designer, 2026-12-21. Worktree `filetools-3` at `61a0982e7` (origin/main, PR-A/PR-B merged), clean. TS only.

## Summary
- A `folder-delete` tier slot beside PR-B's `folder-write`, same gate block: covers a root `folder_delete` only with Undo `keep`, a device-local switch on and tool grants unsealed.
- Switch: new leaf `folder/folderDeleteSwitch.ts`, key `consent/folder-delete-switch.json` `{v:1,on}`; read fresh per call, synchronous generation rechecked after every await; off ends delete allowances through a new class-level end.
- Restore/import: reset inside `clearToolGrantsForRestore`'s chain step, so `.rtb` page, boot and `.bin` inherit the tool-approvals order and failure rules; no new step.
- Count shared with file changes (MC-14391 "one shared count"). `folder-delete` flags stay false (unreachable for `internal:folder`, `toolAuthorize.ts:562-566`); PR-B's pinned delete tests stay green. Two product questions.

## Requirements and scope
In: MC-14392 (product ruling; switch off by default, device-local, cleared like tool approvals, off applies next call and ends allowances per MC-14243, cover only with an Undo copy, no Recycle Bin, both offers while on, schedule only narrows via the seam); MC-14391, MC-14396 (product rulings); MC-12544 (`.bin` continues on a failed clear, revoked in memory); MC-3415 (`.rtb` stops). Out: grant path (MC-14390 scope cut), per-assistant opt-in, Rust, Android, a confirm when turning on (the card note is the set-time statement).

## Approach (one stage, one PR)
1. **`folderDeleteSwitch.ts`** (imports `toolAllowance.svelte` and `folderTier`; `toolGrants` only dynamically):
   - `folderDeleteAllowanceKey(ws)` = `allowanceKey(ws,'folder-delete','internal:folder')`.
   - `readFolderDeleteSwitch()`: true only for exactly `{v:1,on:true}` and while `!heldOff`. Anything else reads off. Never throws, no memo.
   - `folderDeleteSwitchGeneration()`.
   - `noteFolderDeleteSwitchOff()` (synchronous): `heldOff=true`, `gen++`, `endAllowancesOfClass('internal:folder','folder-delete')`.
   - `setFolderDeleteSwitch(on)`: off = note, write `{v:1,on:false}`, then `removeFolderDeleteGrants()` (Q1=A); on = write, clear `heldOff` only on success; false on a failed write.
   - `writeFolderDeleteSwitchOff(store)` returns whether the switch was on.
   - `folderDeleteEligible` = root && `cap===base==='folder-delete'` && `op==='delete'` && `undo==='keep'` && `ceilingAllows`. No runnable rule: the ruling names only the Undo condition.
2. **`toolAllowance.svelte.ts`**: `endAllowancesOfClass(url,cap)` bumps a class generation, held as `cgen` on `HeldAllowance`. `live()` requires the current `cgen`, and `version++` keeps the chip in step.
3. **`toolGrants.ts`**:
   - `add/lookupFolderTierGrant(ws,root,slot='folder-write')`.
   - `viewEntry` under `internal:folder`: a tier row is active only when `tool` in `{folder-write,folder-delete}` && `cap===tool` && its keys within `FOLDER_TIER_ENTRY_KEYS` && it has a hex root && its expiry is ok.
   - `removeFolderTierGrant` removes both slots and ends both allowance keys.
   - Revoking the delete slot ends its key, a workspace delete ends both, `logRevoked` maps the cap; new `removeFolderDeleteGrants()`.
   - `clearToolGrantsForRestore`: `noteFolderDeleteSwitchOff()` beside `bumpAllowanceEpoch()`; after the grants write in its step, an unconditional switch-off write; `removed ||= wasOn`; a throw returns `ok:false`.
4. **`toolAuthorize.ts`**, the PR-B block (`:596-646`) keyed by `tier.slot`:
   - Delete path:
     - take `gen` synchronously, then `await readFolderChangeLimit()`;
     - compute `on = toolGrantsOffered() && await readFolderDeleteSwitch()`;
     - if `on` is false: call `noteFolderDeleteSwitchOff()` (which also covers another window turning it off) and set `tier=null`, which gives the base Once/Deny card.
   - Before reserving, synchronously: args compare, `switchHolds()` (`gen` unchanged && `toolGrantsOffered()`), ceiling, then `reserveFolderCover` (shared).
   - After the audit await: args compare and `switchHolds()` again. If either fails: a card with no offers.
   - The card's offers require `switchHolds()`; `runClass: slot`.
   - A run or always answer while `!switchHolds()` creates nothing and runs this delete once. A failed save shows a notice and also runs once.
5. `alert.ts`/`toolApproval.ts`: `ToolApprovalRunClass += 'folder-delete'`. UI: prompt labels and note (run label `toolApprovalAllowRunDeletes` exists); chip word; `WorkspaceToolGrants.svelte` gets a `CheckInput` switch under the limit field with failure text, and delete-row text, `folderScope`, "No longer applies" and "Not in effect" while off.

## Expected files
Source: `src/ts/process/mcp/{toolAuthorize,toolGrants,toolAllowance.svelte,toolApproval}.ts`, `mcp/folder/folderDeleteSwitch.ts` (new), `src/ts/alert.ts`, `ToolApprovalPrompt.svelte`, `AllowanceChip.svelte`, `WorkspaceToolGrants.svelte`, `src/lang/*.ts` (8). Unchanged: `toolCapability.ts`, `deviceConsentClear.ts`, `rtbRestoreInstall.ts`, `rtbBootRestore.ts`, `folderConsent.ts`. New tests: `toolGateFolderDelete`, `toolGrantsFolderDelete`, `folderDeleteSwitch`, `drive/tests/restoreClearsFolderDeleteSwitch`, `toolApprovalFileDeletes.svelte`, `WorkspaceToolGrantsFolderDelete.svelte`.

## Invariants and compatibility
- I1 no await between the last args compare or `switchHolds()` and `recordFolderApproval`, nor before `askToolApproval`.
- I2 a delete cover needs root, `cap===base`, op delete, `keep`, switch on and unsealed at the same generation, the ceiling, a reserved shared slot and a written audit entry.
- I3 neither tier covers the other's class. I4 the switch alone grants nothing; off equals base; sealed reads off.
- I5 row `{at,cap:'folder-delete',exp:null,root}`: at `61a0982e7` `viewEntry` treats only `folder-write` as tier (`toolGrants.ts:224-233`), so stale and listed; lookup reads the write slot only (`:299-304`); `cloneGrants` keeps it (`:117-126`). At `2460c6ab0` the `root` key makes it stale. No migration (MC-350); `.bin`/`.rtb` unchanged (MC-175/223).
- I6 new switch file: absent is off; older builds ignore it. I7 clear order unchanged (`rtbRestoreInstall.ts:355-361`, `rtbBootRestore.ts:358-364`, `deviceConsentClear.ts:36-42`).
## Acceptance scenarios
A1 off (default): Once/Deny card, nothing covers. A2 on: both offers with the permanence note; covered deletes run `via:'run'`, journaled, Undo restores; a new reply asks. A3 always: row with root, covered `via:'grant'`, listed with Revoke. A4 always plain card: over 5 MiB, journal off, instruction path, ceiling false/throw. A5 shared count, `capReached`. A6 off mid-reply: next delete asks, chip drops the class, on again does not revive it; another window's off honoured next call. A7 restore (page, boot) and `.bin` leave it off; failed reset stops `.rtb` with nothing replaced, `.bin` continues sealed and reads off. A8 re-bind/unbind remove both slots; revokes end the allowance. A9 older build: row stale.

## Required tests
Base `61a0982e7`; every row is DESIGNED, NOT DEMONSTRATED.
- Fixtures follow the `toolGateFolderTier.test.ts` pattern (real gate, grants, `bindFolder`, `installFolderWire` + `FolderWriteFake`, real journal on a memory store).
- Rows come from the real writer.
- The switch is seeded as the literal `{"v":1,"on":true}`; T12 pins that this equals the real writer's bytes (MC-329).

| id | scenario | class | pre-fix expected failure |
|---|---|---|---|
| T1 | A2 offers: `offerRun`, `runClass 'folder-delete'`, `offerAlways` | regression reproducer | undefined/false (`toolAuthorize.ts:728-735`) |
| T2 | A2 run: a.txt deleted; b.txt covered `via:'run'`, journaled; Undo restores its bytes | regression reproducer | "Denied by the user: folder_delete" (`:796-797`) |
| T3 | A3 row with root; a new loop is covered | regression reproducer | denial, no row |
| T4 | A1 switch absent, off, corrupt, `v:2`, `on:"true"`, sealed: no offers, no cover by a delete row or allowance | compatibility guard, vacuous before | passes |
| T5 | A6 setter off gives the card; on again still gives the card; the chip drops the class | compatibility guard | passes |
| T6 | A6 bytes rewritten by a second module graph give the card and end the allowance | compatibility guard | passes |
| T7 | A4 matrix (6 MiB, journal off, `AGENTS.md`, ceiling false/throw/true-only) | compatibility guard | passes |
| T8 | write row and allowance never cover a delete, and the reverse | compatibility guard | passes |
| T9 | A5 limit 2: covered write, covered delete, then `capReached` | regression reproducer | the delete shows a dialog |
| T10 | limit 1, two parked deletes (IMPL-B park): one covered | compatibility guard | passes |
| T11 | args mutated during the switch read or the audit give the gate's args-changed text (not NOT_APPROVED); off during the audit: nothing deleted; run after an off during the dialog: once | compatibility guard | passes |
| T12 | writer bytes; reader table; row keys; `viewEntry` stale for no root, the write cap in the delete slot, another root | compatibility guard (MC-329) | n/a |
| D1 | T12 bytes on a `git archive` of `61a0982e7` in %TEMP%: stale, write slot `none`, rewrite byte-equal | diagnostic (Gate 2) | — |
| T13 | A7 page, boot and `.bin` with default deps: bytes become `{v:1,on:false}`; `.bin` reports `removed` | regression reproducer | bytes still `on:true` |
| T14 | A7 the switch write throws: page `grants-unwritable` with nothing replaced; boot cancelled; `.bin` continues sealed and the gate reads off | compatibility guard; on the base only the precondition fails | — |
| T15 | A8 re-bind and unbind remove both slots; revoke and revoke-all end the allowance | compatibility guard | passes |
| T16 | Q1 option A: turning off removes delete rows only; a failed removal stays inert | compatibility guard | vacuous |
| T17 | prompt labels and note, chip word, Settings switch (default off, setter, failure text, row texts) | regression reproducer (labels) | write labels / undefined keys |
| T18 | the base's pinned delete tests unchanged (`toolGateFolderClass`, W20, `toolApprovalFolderCard`, `toolCapability`, `folderTier`, the `toolGateFolderTier` delete row) | compatibility guard | passes |

Runs: `src/ts/process/mcp`, `src/ts/drive/tests`, `src/lib/{Others,Setting,Utility}`, `src/lang`, `pnpm check`.

## Mutants to kill
M1 switch check dropped (T4); M2 switch read memoized (T5); M2b off read keeps allowance (T6); M3 off does not end the class (T5); M4 `toolGrantsOffered()` dropped (T4, T14); M5 `keep` not required (T7); M6 `cap===base` dropped (T7); M7 delete covered by the write tier (T8); M8 write covered by the delete tier (T8); M9 separate delete count (T9); M10 await between check and increment (T10); M11 no `switchHolds()` after the audit (T11); M12 root ignored or write slot read (T12, T3); M13 reset removed from the clear (T13); M13b reset failure swallowed (T14); M14 re-bind removes the write slot only (T15); M15 run/always honoured after off (T11); M16 offers on an ineligible card (T7); M17 false/throwing ceiling allows (T7).

## Risks and trade-offs
- F7 cached opt-in: fresh read + generation (T5, T6). F8 class confusion: separate slot/key + `cap===base` (T8). F9 restore: reset inherits the tool-approvals step's order and failure rules; trade-off: `toolGrantsClearFailed` (`en.ts:5840`) and the `.bin` "Workspace tool approvals" name also stand for the switch (alternative: a sixth `ConsentStore` step, 3 sequences, 2 seals, 2 keys).
- Off mid-reply: a call past its last check finishes (MC-14243). Another window: the off read self-heals. Failed off-write: `heldOff` keeps this page off; after a restart it may read on, and the text says so.
- Delete after rename or of a file created this reply: each call previewed and journaled alone. Double delete: the second fails the native hash check, one slot wasted (PLAN-B F13). Downgrade restore leaves the switch file on, but rows and allowances are gone and the switch grants nothing alone (I4); accepted. Undo copies can be evicted by journal caps: the note says "while its copy is kept".

| restriction | authority (kind) | asset | failure prevented | workflow affected | least restrictive |
|---|---|---|---|---|---|
| switch | MC-14392 (product ruling) | user files | silent permanent loss | asks until on | none (ruled) |
| `keep` (<=5 MiB, journal on) | MC-14392 (product ruling) | same | loss without Undo | large files ask | none (ruled) |
| no runnable rule for deletes | design (ruling silent) | — | — | none | this |
| run/always after off during the dialog -> once | design | same | widening after a revoke | one re-ask | honour it |

## Premises
REOPENED (file:line at `61a0982e7`): delete preview, `preImage` up to 5 MiB and undo mode (`folderGate.ts:263-308`, `folderUndoPlan.ts:13`); client passes `preImage` (`folderclient.ts:492-493`) and refuses a bad image (`folderUndo.ts:544-572`); escalation and flags (`toolCapability.ts:64,311-318`); gate (`toolAuthorize.ts:596-646,725-737,796-855`); grants (`toolGrants.ts:71-127,215-244,550-586`); allowance (`toolAllowance.svelte.ts:54-67`); count (`folderTier.ts:104-117`); clears (`deviceConsentClear.ts:36-62`, `rtbRestoreInstall.ts:355-399`, `rtbBootRestore.ts:351-393`); MC-12544; Settings (`AdvancedSettings.svelte:13-17`, `WorkspaceToolGrants.svelte:147-163`); `en.ts:4754`. INHERITED FROM SIZING: root path only; no Android folder support.

## Open items
- **PRODUCT Q1 (Kind: product ruling).** Turning the switch off:
  - (A, recommended) removes saved delete rows, so turning it back on never revives an old "always";
  - (B) keeps them inert and revives them when it is turned back on.
- **PRODUCT Q2 (persisted format, approval matrix; Kind: product ruling).** Where the switch is stored:
  - (A, recommended) `consent/folder-delete-switch.json` `{v:1,on}`, reset in the tool-approvals clear;
  - (B) a top-level member of `consent/workspace-tool-grants.json`. Older builds would also clear it and drop it on a rewrite, but every grants write path must carry it.
- en.ts (ui-copy; 7 locales by the translator, plus `localeParity`):
  - `toolApprovalAllowAlwaysFileDeletes`: "Always allow file deletes in this folder"
  - `toolApprovalFileDeletesNote(limit)`: "Deletes are permanent; there is no Recycle Bin. Allowed deletes run without asking, counted with file changes up to ${limit} per reply, and Undo in the steps can restore a deleted file while its copy is kept. Files over 5 MB, instruction files and deletes without an Undo copy still ask. "Always" covers this workspace's folder until you revoke it in Settings, turn off file deletes, or the folder is removed or replaced."
  - `utility.allowance.folderDeletes`: "folder file deletes"
  - `utility.toolGrants.classFolderDeletes`: "File deletes in this workspace's folder"
  - `utility.toolGrants.deleteSwitchLabel`: "Offer "this reply" and "always" for file deletes in workspace folders"
  - `utility.toolGrants.deleteSwitchHelp`: "Off by default. Deletes are permanent; Undo can restore a deleted file only while its copy is kept. Turning this off applies to the next delete and ends permissions given for file deletes. A restore or import turns it off."
  - `utility.toolGrants.deletesOff`: "Not in effect while file deletes are off"
  - `utility.toolGrants.deleteSwitchNotSaved`: "Couldn't save the setting. It may change back when the app restarts."
  - Reworded `changeLimitHelp`: "From 1 to 50. Applies to folder file changes and deletes allowed for a reply or always."
  - Reused: `toolApprovalAllowRunDeletes`, `toolApprovalFileChangesLimitReached`, `folderScope`, `noLongerApplies`.
- PC rows (Windows 11, synthetic %TEMP% folders, device-runner, CDP): P1 off gives Once/Deny; P2 on, this-reply, covered delete, Undo restores the file; P3 always saved, listed, revoked; P4 off mid-reply, chip drops the class; P5 .rtb restore resets the switch; P6 6 MiB delete cards. Gate logic of P1, P3-P6 is unit-covered (T4, T3, T5/T15, T13, T7); P2 (native unlink, Undo) and rendering need the device. No Android rows.
- Gate 2: opus-reviewer (enforcing gate, persisted row, restore clear); D1 in %TEMP%.
- Deviation from SIZING 2.3: the flags stay static, as SIZING 2.2 says.

Artifacts: this file only.

## Gate 1 record and amendments (2026-12-21)

Gate 1 (fresh adversarial-reviewer): [EDITORIAL], no substantive defect. Q1 settled by MC-14397 (option A, off removes delete rows), Q2 by MC-14398 (option A, own file). Amendments binding on the coder:
- After the audit await, do one fresh `readFolderDeleteSwitch()`, then the synchronous args compare, `switchHolds()` and `recordFolderApproval` with no await between them (another window's off is then honoured up to that point); a test pins it with a second module graph or a store rewrite during the audit.
- In `clearToolGrantsForRestore`, write the switch off BEFORE the grants write (fail closed: a failed grants write leaves the rows but the switch off; a failed switch write stops with nothing replaced, grants untouched). T14 pins this order.
- T5, T6, T11 are not vacuous: each first asserts a covered delete runs with the switch on, then turns it off. Add a mutant and a test for `heldOff` (a failed off-write keeps this page off; a second window disagrees after the failed write). M12 names the unreachable-flags guard (`folder-delete` always:false, workspaceId undefined for `internal:folder`).
- The Undo-copy condition is judged at delete time (MC-14392); a copy can be evicted afterwards by the journal caps (50 entries, 50 MiB): the card note says "while its copy is kept". State in the PR body: unattended runs have no `authorityCeiling` producer, so a saved delete row covers them like the PR-B write tier.
