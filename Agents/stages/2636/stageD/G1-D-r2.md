[REJECT]

# Gate 1 review, round 2: PLAN-D r3 (#2675, assistant folders stage D)

## Summary
- Verdict [REJECT]: one SUBSTANTIVE finding (F1, defect, fix-in-this-PR). The closure is cheap: one synchronous check plus test-row edits.
- F1: D adds awaits on the grant path between the preview's last barrier check and the card. The plan then shows a card (with no offers) for a grant whose subject stopped holding, i.e. the seal was taken or the assistant is being deleted. D-T1c, D-T1d and D-T1f assert that card. This breaks the settled #2292 contract (CC-7, invariant 3): a grant that stops holding gets no card and no binding, and nothing is awaited between that check and the question.
- Round 1 is closed. F1 (MD12c) and F2 (the switch-off fixture) are closed in the plan, and E1-E5 are corrected. There were no rebuttals.
- None of the brief's failure scenarios produced an authority defect:
  - a stale "always" covering;
  - workspace and grant scopes crossing;
  - a delete covered after switch-off or at another epoch;
  - Once covered;
  - a Session "always" surviving reload;
  - the offer on a not-held Remember store.
- Audit-clear survival is bounded by accepted limitation L4 (#2293). See E1.
- 5 EDITORIAL findings and 5 non-blocking improvements. No maintainer questions.
- Snapshot: clone `/home/yor42/Projects/RisuTanium-folderD` at `55ed364c8`. `git status` showed only the pre-existing untracked `Agents/mc/folderD.md`. `/home/yor42/Projects/RisuTanium` was not read.

## Findings

### F1 SUBSTANTIVE: a card is shown for a grant whose subject stopped holding during D's new awaits
- Classification: defect (breach of an established critical contract). Follow-up: fix-in-this-PR. Plan sections: Step 2 ("Loading the grant rule", "One combined hold predicate", Offers); SD12; Required tests D-T1c, D-T1d, D-T1f; MD12c.
- **Governing contract.** The #2292 (D1-3b) plan, accepted through its gates:
  - Invariant 3 (`Agents/stages/2292/PLAN.md:331`): "A grant card follows a true `folderGrantSubjectHolds` taken after the preview's last native call. Between that check and the question, the gate awaits nothing except the preview's own return."
  - CC-7 (`:311-317`) prevents "a card for a grant that stopped holding during the preview". A8 and A12 (`:359-373`) require "no card".
  - Source carries it in `src/ts/process/mcp/folder/folderGate.ts:328-332`: "a grant whose subject stopped holding during the preview (a delete, a restore or an import clear) gets no card and no binding. The gate awaits nothing between this return and the question."
  - It is pinned by `toolGateFolderGrant.test.ts:503` and `:584` (`h.asked` has length 0; the refusal is `folderChangedContent`).
- **Base state.** For a grant folder call, nothing between `previewFolderWrite`'s final `grantHolds` check and `askToolApproval` awaits:
  - the tier is root-only (`toolAuthorize.ts:643`);
  - `grantable` and `allowKey` need a `workspaceId`, which is undefined for `internal:folder` (`:603`, `:748`);
  - `serverKey` excludes `internal:` URLs;
  - the slot needs `internal:workspace` (`:770`).
- **What D adds.** On an eligible grant change or delete, the plan inserts these awaits after the preview:
  - `readFolderChangeLimit()`;
  - for a delete, `readFolderDeleteSwitch()`;
  - the dynamic import of `folderGrants`;
  - `listFolderGrants()`;
  - on a cover attempt, `appendAuditAwaited` and a second switch read.
- **Reachable state.** A restore or `.bin` import takes the grant seal in step 3 (`folderConsent.ts:688`), or the assistant is marked deleting, while one of those awaits is pending.
- **Expected:** no card and no binding, refused like the preview's `grant-expired` stop.
- **Predicted under the plan:** `coverHolds()` only clears the offers, and the base card is asked. D-T1c, D-T1d and D-T1f(i)/(ii) say "Assert: a card", and D-T1d says "the card shows with no offers". The user is asked to approve a change in a folder that is being revoked, during an import or an assistant delete. A `once` answer then fails at the client barrier (`folderclient.ts:583-586`).
- **Why it is not an authority hole:** the client barrier and the write's `holds()` still refuse. It is a regression of a settled consent-UI contract, and the plan's tests would pin the regression.
- **Closure condition:**
  1. After the tier block's last await and before the question, add a synchronous check on a grant target: `folderGrantSubjectHolds(entry.sub)`, or `coverHolds()`'s grant part. When false, refuse the call through the preview's `grant-expired` path: `folderChangedContent`, no card, no binding. Nothing may await between that check and `askToolApproval`.
  2. Change D-T1c, D-T1d and D-T1f to assert that refusal with `h.asked` of length 0. Each must stay red on its mutant: MD12a (a `covered` entry or count spent), MD12b (the call runs) and MD23 (an `expired` entry).
  3. Re-state MD12c. With the final check in place, dropping the grant part from `offers` is equivalent for grants. Either declare it equivalent, or point it at the root `switchHolds` part only.
  4. D-T1e (seal while the card is open) stays as it is. It is outside this window.
  5. Optionally add one row: a subject marked deleting during the list gets no card.

### E1 EDITORIAL: ID7's "No grant entry is written while the seal is held" overclaims; name L4
- Refusal entries written while sealed carry `sub` through `recordDecision(..., grantAudit)` (`toolAuthorize.ts:199-207`, `:505`). These are inside accepted limitation L4 (`Agents/stages/2293/STAGE_HANDOFF.md:36`): "Grant audit entries recorded after the clear by a call already past its barrier, or caused by the seal, remain (log only, no authority)". I checked that its invariant still holds: no authority is minted. No reopen trigger has fired.
- D adds one more entry of that class, the Step 3 allowance-end entry. The import clear's step 1 bumps the allowance epoch (`toolGrants.ts:609`). The grant seal comes only at step 3 (`folderConsent.ts:688`). A grant "this reply" answered between those two steps is granted at the new epoch, so `tierHolds` is true. When its run ends after the grant-history step (step 4), `endAllowance` writes a live `revoked` entry with `sub` (`toolAllowance.svelte.ts:95-103`), and that entry survives the clear.
- It is log only: the seal refuses the next call, and the native grants are revoked. Do one of the following:
  - name L4 in Invariants and Risks and extend it to allowance-end entries;
  - or close the window by ending grant allowances when the folder-links seal is taken (for example `bumpAllowanceEpoch()` in `clearFolderConsentForRestore`). This adds a file to Expected files.

### E2 EDITORIAL: the stale-entry gate changes the root path
Step 2 appends the stale entry only when `row === 'stale' && coverHolds()`. For a root, `coverHolds` is `switchHolds`. A root delete whose switch generation moved during the lookup would therefore lose its `expired` entry. Today that entry is written unconditionally (`toolAuthorize.ts:680-687`). This contradicts SD8 ("root branches keep their code paths"). Either gate on the grant part only (`tierSubject === null || ...`), or record the root change and add a guard.

### E3 EDITORIAL: `coverHolds` must not throw when the grants module failed to load
`tierHolds` is computed unconditionally after the dialog (`toolAuthorize.ts:901`), even when `tier` is null. The E5 path sets `tier = null` but keeps `tierSubject`. If `coverHolds` calls a `folderGrantSubjectHolds` reference that was never loaded, it throws out of `decideToolCall`, which contradicts "It never throws". State that a missing module makes the grant part false.

### E4 EDITORIAL: Risks, "`removeAllSaved` does not end allowances", misstates two facts
- "The page knows only this assistant's rows" is false. `folderGrantsSnapshot()` holds every subject's grants (`assistantFolders.svelte.ts:11-12, 33-35`), and only `assistantFolderGrants` filters them (`:74-80`).
- "Covered at the gate, and its write then refuses natively. That spends one count and writes one `covered` entry" is also false. A dead handle is refused at `folderTargetCheck` (`toolAuthorize.ts:553`, `checkRoot({handle})`) and again at the preview's `backend.hash` (`folderGate.ts:220/271`), before the tier. No count is spent and no `covered` entry is written. The only residual is the chip still listing the class until the reply ends.
- Correct the text. A cheap closure that also matches MC-14243 is `endFolderGrantAllowances(id)` for every id in the snapshot before `revokeAllFolderGrants` (see improvement 5).

### E5 EDITORIAL: the grant-loop call-list survey missed one suite
The "Re-check of exact `folder_*` call lists" grep (`grants = {|grantLoop|grants: { run`, 3 files) does not match `src/ts/process/utility/tests/utilityGrantRun.svelte.test.ts`. That suite runs grant calls through `authorizeToolCall` and asserts `fw.callsOf('folder_grants_list')).toEqual([])` (`:233, 247, 258, 345, 474`). I read it: those rows open no run, and its only gated call is `folder_list` (`:202`), which is a read tool. It is unaffected. The plan's COMPLETE label should either name this suite or state the pattern's limit.

## Maintainer questions
None. G6 (the line before Choose again) applies MC-14947's "line beforehand" to a third action that ends a saved "always". It involves no new trade-off.

## Non-blocking improvements (advisory)
1. **"This reply" label on a grant card.** `toolApprovalAllowRunFileChanges` ("Allow file changes for this reply") does not say that it covers only this folder. In a multi-folder grant run, users may read it as covering every folder. Consider grant-scoped run labels at Gate 2's copy review. Cost: 2 keys.
2. **Escape the alias line.** The plan renders `<bdi>{alias}</bdi>` raw. The summary's alias goes through `escapeBidiControls` (`toolAuthorize.ts` `describeToolCall`), and so do the card's paths (`folderDiff.ts:218`). The native name rule rejects only `char::is_control` (Cc), so U+202E and similar pass (`grants.rs:55-57`). Use `escapeBidiControls(alias)` so the two renderings agree.
3. **Show the Folder line on every grant card.** Today it appears only when `offers` is true. A Once, runnable or cap-reached grant card would show no folder line.
4. **Keep `folderTier` light.** The new value import of `folderWriteRightOf` pulls in `folderApproval` → `toolLoop` → `src/lang` (value imports) for `toolGrants`, `folderDeleteSwitch` and every importer. I found no cycle. Passing the needed right in, or a 4-case local map, would keep the leaf.
5. **D-T7c timing; `removeAllSaved`.**
   - `endAllowance` appends after a dynamic import (`toolAllowance.svelte.ts:100`), so D-T7c must wait for that append before `flushAudit()`.
   - For `removeAllSaved`, end the allowances of the snapshot's ids (E4).

## Rebuttals from the previous round
None were raised. Every r1 item was marked ADDRESSED or ADOPTED. I checked each disposition:
- **F1 (MD12c):** closed by reasoning. With `src === null` the cover block is skipped (`toolAuthorize.ts:688-690`), so `:810` is the only offer guard, and D-T1f(i) is red on MD12c. F1 above changes how MD12c must be stated after the fix.
- **F2:** closed.
  - `FolderWriteFake.reply` falls through to `defaultFolderReply` (`folderWriteFake.ts:231`), and `createRig` chains to it (`folderUndoRig.ts:158-178`).
  - `folderGrantsV2.test.ts` uses its own `replies` map (`:45`).
  - I re-ran the crossing grep (switch suites × wire install): only `toolGateFolderDelete.test.ts` combines them.
  - `{kept:true}` is the native `KeptReply` (`grants.rs:724-726`; `commands.rs:989-991`).
- **E1-E5:** corrected as stated.
- **Advisories 1-4:** adopted. Advisory 2 leads to E2 above (root scope).

## Failure scenarios checked (traced in source; no implementation exists to execute)
- **A stale "always" covers.** Ruled out.
  - `grantAlwaysState` gives `none` when the view is missing, the subject differs, either duration is Once, `state !== 'ok'` or the right is missing. A delete at another epoch is `stale`.
  - A run's handle sets the grant state to `Ok` at open (`grants.rs:1213-1216`). A loaded Remembered grant is `Unchecked` until a run opens it (`grants_file_tests.rs:821-833`).
  - A narrow or re-pick bumps rev and clears `always`. A dead handle is refused at `folderTargetCheck` and at the preview's native `hash` before the tier (`toolAuthorize.ts:553`; `folderGate.ts:220/271`).
  - Native `always_set` needs a live non-undo handle at the current rev (`grants.rs:1018-1024`).
  - The list-to-write window (G8) is accepted under MC-14243: the in-flight call finishes.
- **Scopes cross.** Ruled out:
  - a run holds a folder root or grants, never both (`folderApproval.ts:141-143`); the virtual workspace may coexist, but its keys use `internal:workspace`;
  - grant keys are `grant:<id>|internal:folder|<cap>` and are held per `ToolLoopState`;
  - `grantable` and `allowKey` are undefined for `internal:folder`;
  - audit `ws` is null whenever `folderGrant` is set (`toolAudit.ts:293`).
- **A delete covered after switch-off or at another epoch.** Ruled out:
  - `noteFolderDeleteSwitchOff` → `endFolderDeleteCover` bumps the class generation for `internal:folder`/`folder-delete`, which ends grant delete keys (`folderDeleteSwitch.ts:104-113`; `toolAllowance.svelte.ts:64-66, 80-83`);
  - an epoch seen elsewhere ends them on the next read (`:86-89`);
  - `tierEpoch` is read before the cover and again after its entry;
  - native rows from an old epoch stay inert (MC-14399);
  - the native set validates the epoch shape (`grants.rs:1011`).
- **A grant audit entry survives the import clear.** The cover and stale entries are checked against the seal synchronously before they are appended. `clearGrantAudit` waits for in-flight appends (`toolAudit.ts:723`). The remaining residuals fall under L4 (E1).
- **Once covered.** Ruled out three ways:
  - both predicates exclude Once;
  - `grantAlwaysState` excludes Once;
  - native `Invalid` for Once (`grants.rs:1025-1027`).
  - A Once binding is also `undo:'off'` (`folderApproval.ts:226-227`).
- **A Session "always" survives reload.** Ruled out. It is memory only (`grants.rs:1051-1053`), `page_reset` keeps only Remembered grants (`:1248-1255`), and a run opens only through `gatedCall`, which resets the page first (`folderGrants.ts:406-425`).
- **The offer on a not-held Remember store.** Ruled out. `alwaysOfferable` needs `loaded` or `missing` for a Remembered grant. Native refuses `NotSaved` for Remembered only (`grants.rs:1039-1048`), so offering a Session "always" on a not-held store is correct.
- **Tests that cannot kill their named mutant.** By reasoning against source:
  - MD1-MD11 killed; MD12a, MD12b and MD12d killed; MD13-MD25 killed;
  - MD18 by `folderDeleteSwitch.test.ts:238` (`run.bat`, expected true);
  - MD19 is feasible: `parseList` reads `reply.grants` in `map(raw)`, outside `grantCall`'s try (`folderGrants.ts:98-106, 171-174`), and `folderWire` passes the reply through unchanged (`folderWire.ts:68-77`);
  - MD12c is killed by D-T1f(i) as the plan stands, but becomes equivalent after the F1 fix.
- **Invented product rules.** None found:
  - the runnable rule on grant deletes is DESIGN Stage D point 1;
  - the switch label comes from MC-14944;
  - #2722 comes from MC-15350 (scope cut, this ticket);
  - the count order of MC-14945 belongs to E2, and no TS auto-create skip exists yet (grep of `toolAuthorize.ts`/`folderGate.ts`/`folderApproval.ts`: 0 matches);
  - hiding stale rows and the focus targets are designer choices.

## Evidence

### Plan citations re-checked at `55ed364c8`
All correct:
- `toolAuthorize.ts` :643, :646, :660, :666, :679, :680-687, :689, :694, :700, :720, :810, :887, :901, :910, :914, :923; :199-207;
- `folderTier.ts:1-4, 34, 99-106, 112-125`;
- `folderDeleteSwitch.ts:6, 48, 104-107, 128-136, 145-151, 200-207`;
- `toolAllowance.svelte.ts:18, 53, 74-77, 86-105`;
- `folderGrants.ts:75, 94-106, 171-174, 259-262, 311-327, 406-433, 541-568`;
- `folderGate.ts:44-54`;
- `toolGrants.ts:520-529`;
- `tauriByteTransport.ts:109-132`, which has no `process/mcp` import, either directly or through `appFs`, `stageWriter`, `stageFrame` or `keyRules` (checked);
- `folderWire.ts:36-53, 65-77`; `folderWriteFake.ts:215-232`;
- `ManagerAssistantFolders.svelte:330, 333, 336, 345, 355, 372, 445`;
- `areaParts.ts:161`; `registries/manager.ts:21`;
- `en.ts:4762-4765, 6910, 7433, 7971`;
- `WorkspaceFolderSection.svelte.test.ts:174`;
- `folderTier.test.ts:95-110`; `folderDeleteSwitch.test.ts:221-238`;
- `grants.rs:724-726, 1008-1057, 1248-1255`.

Small offsets: `grants.rs` `KeptReply` is at :724-726 (plan: 725-727), and `commands.rs` at :989-991.

Raw count of cited sites checked: 52. All 52 are listed, and the check is COMPLETE for these. DESIGN.md Stage D was read at :361-420 and was not re-checked further.

### Contract sources for F1
- `Agents/stages/2292/PLAN.md:311-317, 331, 359-373`;
- `folderGate.ts:328-332`;
- `toolGateFolderGrant.test.ts:503-519, 584-600`;
- `folderclient.ts:583-586`.

### Execution
| Run | Snapshot | Result | Log |
|---|---|---|---|
| `npx vitest run src/ts/process/mcp/tests/toolGateFolderGrant.test.ts -t "no card and no binding"` | Scratch copy `g1copy` (its `src` is identical to the clone at `55ed364c8`: `diff -rq` printed nothing). Node v26.15.1, vitest 4.1.12 | exit 0, 2 passed, 47 skipped | `r2-nocard-base.log` |

This run is a compatibility guard of the base contract that F1 protects. It is not a reproducer, because the plan's code does not exist yet. F1 is predicted from the plan text and source, not executed.

Not run:
- `pnpm check` and the full suite, because there is no implementation;
- the round-1 logs (`run-delete-*.log`), read as prior evidence and not re-run.

## Simpler path (advisory, MC-777)
None found that removes a failure class. The awaits between the preview and the card are structural, because the tier needs the limit, the switch and the native row. The simplest fix for F1 is one synchronous barrier check after the tier block, which restores the #2292 invariant. It also makes the grant half of the per-site offer mutants moot.

## Artifacts
All files are outside the repository, under `/tmp/claude-1000/-home-yor42-Projects-RisuTanium/7a702b7e-3862-5ee4-9d0b-a2f701e3d110/scratchpad/folderD/`:
- `G1-D-r2.md` (this report);
- `r2-nocard-base.log`.
- The existing `g1copy/` was reused unchanged.

Repository: no file was modified. Vitest may have written vite's cache under the shared `node_modules/.vite`, which is untracked.
