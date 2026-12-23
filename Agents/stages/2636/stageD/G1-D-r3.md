[EDITORIAL]

# Gate 1 review, round 3: PLAN-D r4 (#2675, assistant folders stage D)

## Summary
- Verdict [EDITORIAL]: no SUBSTANTIVE finding. Three EDITORIAL corrections to test-row and scope wording; two non-blocking improvements. No maintainer questions.
- Round 2 F1 is closed by the r4 mechanism. The subject check is now a barrier (`subjectHolds`), separate from the switch check, which still only clears offers. A synchronous terminal check keyed on `tierSubject` refuses through `folderStopDecision({kind:'code',code:'grant-expired'})`. I checked in source that this gives `folderChangedContent` (`folderApproval.ts:335-337, 372-374`; `toolAuthorize.ts:317-336`), and that nothing awaits between the argument comparison (`toolAuthorize.ts:842-846`) and `askToolApproval` (`:866`) except the synchronous label and `onUserWait` hooks.
- Round 2 E1-E5 are closed, and advisories 1-5 are adopted. Round 2 raised no rebuttals.
- None of the brief's failure scenarios produced a defect: stale "always", scope crossing, delete after switch-off or at another epoch, audit survival past the clear (bounded by L4), Once covered, Session surviving reload, offer on a not-held store, unkillable mutants, invented product rules. See "Failure scenarios checked".
- Snapshot: clone `/home/yor42/Projects/RisuTanium-folderD` at `55ed364c863190f021266bad31cc2f7155cfb04a`; `git status --short` shows only the pre-existing untracked `Agents/mc/folderD.md`. `/home/yor42/Projects/RisuTanium` was not read. Evidence is source reading plus grep surveys; nothing was executed against an implementation, because none exists.

## Findings

### E1 EDITORIAL: D-T1c says MD12a gives "outcome go", but the call is still refused
- D-T1c says MD12a is "covered and run: `covered` entry, count spent, outcome go".
- MD12a drops `subjectHolds()` only at site (a). Site (b) (`stillOn && switchHolds() && subjectHolds()`, at `toolAuthorize.ts:720`) and the terminal barrier stay. With the seal held, the call would reserve a count, write the `covered` entry (`:697-700`), fail at site (b), and be refused by the barrier. It would not run.
- The row's own assertions still kill MD12a: "no `covered` entry", and after release "two more calls are covered (no count was spent)".
- Fix: change the parenthetical to "a `covered` entry is written and a count is spent; the call is still refused at site (b)", so the coder does not expect a `go` result under the mutant.

### E2 EDITORIAL: D-T1d's no-binding check must release the seal first
- D-T1d asserts `client('folder_write', args, loop)` is `NOT_APPROVED`, but does not say to release the seal first.
- While the seal is held, the client returns `refusedToolContent` tagged `grant-expired` before it looks at any binding (`folderclient.ts:583-586`). The assertion would then fail for the wrong reason, or a coder might weaken it.
- Fix: follow the existing pattern (`toolGateFolderGrant.test.ts:584-600`): call `release()`, then check that the client returns `NOT_APPROVED` and there is no wire write.

### E3 EDITORIAL: the out-of-scope line credits the wrong source for `folderApproval.ts`
- "Out of scope: ... `folderApproval.ts` (DESIGN Files)" is inaccurate. DESIGN "Stage D" **Files** lists `T/folderApproval.ts` as a D file (`Agents/stages/2636/DESIGN.md:428`).
- Leaving it untouched is a sound plan choice: the local `folderTierRightOf` with parity row D-T3c (advisory 4) replaces the import. State it as the plan's choice, citing advisory 4, not as DESIGN's.

## Maintainer questions
None.
- The runnable rule on grant deletes comes from DESIGN Stage D point 1 and SD4.
- The Settings label follows MC-14944.
- #2722 is MC-15350 (Kind: scope cut, this ticket).
- Ending "this reply" when an approval is removed follows MC-14243 (Kind: product ruling).
- The line before Choose again extends MC-14947 with no new trade-off. MC-15182 makes only a same-folder re-pick a replace, which matches the copy "Choosing this folder again" and the `replaces !== null` condition.
- The auto-create count order of MC-14945 belongs to E2. No TS path sends `auto` before E2 (STAGE_HANDOFF-E1.md:42), so it is unreachable in D.

## Non-blocking improvements (advisory)
1. **Tie `grantSession` to `offerAlways`, not `offers`.** The Session line speaks of "this always". During the tool-grants seal of a restore, `toolGrantsOffered()` is false while the changes tier's `switchHolds()` stays true (`toolAuthorize.ts:660`). `offers` can then be true with `offerAlways` false, and the line would describe a button that is not shown. Benefit: the copy matches the buttons. Cost: one condition. (The base notes mention "Always" the same way, so this is a consistency nicety.)
2. **Saved grant "always" during the restore clear window.** After the tool-approvals step seals `toolGrants` (`toolGrants.ts:609-612`), a root's saved row reads `none` (`lookupFolderTierGrant`, `toolGrants.ts:309-315`). A grant's native `always.changes` keeps covering until the folder-links seal (`folderConsent.ts:688`).
   - This is not a defect. MC-14942 ties the grant's "always" to the grant row's lifetime. The grant itself stays live until its seal. The delete slot is already off from step 1 (`noteFolderDeleteSwitchOff`). The window is the same class as L4.
   - If you want root parity, require `toolGrantsOffered()` for a grant `src === 'grant'` cover. Cost: one condition and one test row.

## Rebuttals from the previous round
None were raised. Round 2 dispositions checked:
- **F1:** ACCEPTED as closed. All five closure points are met:
  - the barrier is keyed on `tierSubject`;
  - D-T1c, D-T1d and D-T1f assert a refusal with `h.asked` of length 0, and each is red on MD12a, MD12b or MD23 respectively (D-T1c through the `covered` entry and count; see E1), plus MD26;
  - MD12c is retired;
  - D-T1e is unchanged;
  - D-T1g and D-T1h were added.
- **E1 (L4):** closed. I read L4 at `Agents/stages/2293/STAGE_HANDOFF.md:36`. Its invariant ("log only, no authority") still holds for the added allowance-end entry. No reopen trigger has fired.
- **E2:** closed. The stale gate is `subjectHolds()`, which is always true for a root. D-C2 is red on MD29 by reasoning.
- **E3:** closed. `subjectHolds` is false when the module is null, and `tierHolds` never sees a null module.
- **E4:** closed. The snapshot holds every subject's grants (`assistantFolders.svelte.ts:11-12, 33-35, 74-80`). A dead handle is refused at `folderTargetCheck`, via `checkRoot({handle})` (`folderGate.ts:370`), and at the preview's `hash` (`folderGate.ts:220, 271`).
- **E5:** closed. I re-ran the survey: raw 7, listed 7, same files. A wider grep (`.grants = {`, `grants: { run`, `grantRunEntries`, `openFolderRun`) adds `folderTarget.test.ts`, `toolAudit.test.ts` and `advertisedForGrants.test.ts`. None of them calls `authorizeToolCall` or the client. COMPLETE for both patterns.

## Failure scenarios checked (source reading; no implementation exists)
- **A stale "always" covers.** Ruled out.
  - `grantAlwaysState` gives `none` when the view is missing, the subject differs, either duration is Once, `state !== 'ok'` or the right is missing. A different delete epoch gives `stale`.
  - Native `grant_always_set` requires a live non-undo handle at the current rev, not Once, and the slot's right. It answers `NotSaved` when a Remembered store is not writable (`grants.rs:1008-1057`; `grants_file.rs:341-343`).
  - A narrow clears `always`, a re-pick drops it, and a revoke removes the row (STAGE_HANDOFF-C.md:10).
  - The list-to-write window (G8) is the accepted MC-14243 in-flight limitation.
- **Workspace and grant scopes cross.** Ruled out.
  - `folderTargetOf` returns null for a run that holds both a root and grants (`folderApproval.ts:135-155`).
  - Allowances are per `ToolLoopState` (`toolAllowance.svelte.ts:23`), and keys carry `grant:<id>`.
  - The grant saved lookup is native; `lookupFolderTierGrant` stays root-only.
  - `grantable`, `allowKey` and `serverKey` are undefined for `internal:folder` (`toolAuthorize.ts:603-606, 748, 760`).
- **A delete covered after switch-off or at another epoch.** Ruled out.
  - `noteFolderDeleteSwitchOff`, then `endFolderDeleteCover`, bumps the class generation, which ends grant delete keys under `FOLDER_TIER_URL`/`FOLDER_DELETE_KEY` (`folderDeleteSwitch.ts:104-114`; `toolAllowance.svelte.ts:64-66, 80-83`).
  - The epoch is re-read after the cover's entry (`toolAuthorize.ts:710`).
  - Epochs are 128-bit random values (`folderDeleteSwitch.ts:53-56`), so an old-epoch row cannot cover again.
  - The native clear is not gated (`folderGrants.ts:563-569`).
- **A grant audit entry survives the import clear.** The cover, stale and allowance-end entries carry `folderGrant`, so `buildSkeleton` writes `sub` with `ws:null` (`toolAudit.ts:288-316`). `clearGrantAudit` filters stored and pending grant elements (`toolAudit.ts:722-744`). The residuals are L4 (accepted).
- **Once covered.** Ruled out: both predicates exclude Once, `grantAlwaysState` does too, native answers `Invalid` (`grants.rs:1025-1027`), and a Once binding is `undo:'off'` (`folderApproval.ts:226-227`).
- **A Session "always" survives reload.** Ruled out. It is held in native memory only. `page_reset` keeps only Remembered grants (`grants.rs:1246-1254`). Boot and every gated call reset first (`folderGrants.ts:406-425, 654-666`), and a run entry exists only through a gated open.
- **The offer on a not-held Remember store.** Ruled out: `alwaysOfferable` needs `loaded` or `missing`. That matches native `writable()` (`grants_file.rs:341-343`) and the labels (`:386-392`).
- **Tests that cannot kill their named mutant.** Checked by reasoning against source:
  - MD1-MD11, MD12a (see E1), MD12b, MD12d and MD13-MD33 are each killed by their named row.
  - MD19 is feasible: `parseList` reads `reply.grants` in `map(raw)`, outside `grantCall`'s `try` (`folderGrants.ts:98-106, 171-174`), and `installFolderWire` returns the reply as is.
  - MD28 is declared unkillable and is checked by reading. It is unreachable because the same module was already loaded at `toolAuthorize.ts:505` and in the preview (`folderGate.ts:196`).
  - D-T1e's `always` row is honestly labelled a compatibility guard, since `gatedCall` refuses while sealed (`folderGrants.ts:320-327, 407-427`).
- **Invented product rules.** None found (see Maintainer questions).

## Evidence
- **Citations re-checked at the snapshot:**
  - `toolAuthorize.ts` :5, :199, :317-336, :505, :553, :643, :646, :647-653, :657, :660, :664-676, :679, :680-687, :688, :694, :700, :720, :728, :807-820, :810, :842-846, :858-876, :866, :887, :893, :901, :914-918, :920-926;
  - `folderTier.ts:1-4, 34, 83-106, 112-125`;
  - `folderDeleteSwitch.ts:1-216` (whole file);
  - `toolAllowance.svelte.ts:1-115`;
  - `folderGrants.ts:1-55, 60-200, 240-345, 395-445, 520-575, 654-666`;
  - `folderGate.ts:36-55, 86-88, 190-200, 215-224, 266-274, 300-334, 336-384`;
  - `folderApproval.ts:130-230, 263, 328-340, 368-378, 393-407`;
  - `toolLoop.ts:155-180`; `toolAudit.ts:88-92, 280-316, 458, 584-609, 712-744`;
  - `folderclient.ts:576-590`; `tauriByteTransport.ts:1-20, 95-132`;
  - `grants.rs:715-745, 1000-1100, 1240-1260`; `grants_file.rs:335-392`;
  - `ManagerAssistantFolders.svelte:1-30, 95-180, 240-280, 315-375, 445`; `assistantFolders.svelte.ts:1-90`;
  - `areaParts.ts:150-170`; `registries/manager.ts:1-40`;
  - `en.ts:4755-4768, 6908-6912, 7431-7435, 7969-7973`; `ToolApprovalPrompt.svelte:35-60`;
  - `toolApproval.ts:23-39`; `alert.ts:62-90`;
  - `folderWire.ts:25-80`; `folderUndoRig.ts:140-185`;
  - `toolGateFolderGrant.test.ts:1-150, 150-252, 395-530, 575-605, 690-715`;
  - `folderTier.test.ts:90-112`; `folderDeleteSwitch.test.ts:215-245`;
  - `Agents/stages/2292/PLAN.md:331`; `Agents/stages/2293/STAGE_HANDOFF.md:30-40`;
  - DESIGN.md:361-430, 467-516, 637-650, 734-748; STAGE_HANDOFF-C.md, -E1.md, -G.md (grep);
  - MC-14241, 14243, 14391, 14392, 14396-14399, 14942-14947 (Maintainer-Context.md); MC-15180-15183 (`mc/folderB.md`); MC-15350 (`mc/folderD.md`).
  - Every plan citation I checked was correct, with no stale offsets. I did not re-check every r2-era citation the plan carries forward.
- **Surveys (commands run in the clone):**
  - `grep -rlE "authorizeToolCall|decideToolCall|runToolLoop|executeTool" --include=*.test.ts | xargs grep -lE "<grant markers>"` gave 7 files, the same as the plan.
  - The wider grant-run grep gave 7 files; the 3 extra files reach no gate.
  - `folder_grants_clear_delete_always|clearFolderGrantsDeleteAlways` matched 2 files (the module and `folderGrantsV2.test.ts`). No production caller uses the three "always" wrappers (0 matches outside `folderGrants.ts` and tests).
  - Suites that call `setFolderDeleteSwitch`: 5. None installs a Tauri wire except `toolGateFolderDelete.test.ts`, whose suite has no exact command-list assertion (grep).
  - Suites that mock the OS plugin or `tauriByteTransport` and also touch the switch or a restore clear: 4. None of them calls `setFolderDeleteSwitch`, so the new `isDesktopTransport` import is never reached through a partial `vi.mock` factory (`toolGrants.test.ts:26` mocks the module without it).
- **Execution:** none. This is a plan review. `pnpm check` and the targeted suites have nothing new to test. Round 2's `r2-nocard-base.log` (2 passed at base) was read, not re-run.

## Simpler path (advisory, MC-777)
None found. The awaits the tier adds (the limit, the switch, the native row) are structural. One synchronous terminal barrier is the minimal way to keep the #2292 no-card invariant, and splitting the switch hold from the subject hold removes the r3 failure class rather than patching sites. Moving the saved "always" onto the run entry would avoid the list call, but it would lose freshness after a narrow or clear made during the run.

## Artifacts
- `/tmp/claude-1000/-home-yor42-Projects-RisuTanium/7a702b7e-3862-5ee4-9d0b-a2f701e3d110/scratchpad/folderD/G1-D-r3.md` (this report, written with a shell heredoc).
- No repository file was modified. There were no git or index writes, and no test runs.
