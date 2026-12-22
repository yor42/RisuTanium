[REJECT]

# Gate 1 review, round 1: PLAN-D (#2675, assistant folders stage D), plan revision r2

## Summary
- Verdict [REJECT]. Two SUBSTANTIVE findings, both verification gaps in the test plan and both cheap to close. The mechanism holds up. I found no contract defect in consent/authority, the saved "always" row, the epoch rule, scope separation, the shared count or the audit clear.
- F1: no named test can kill mutant MD12c (the seal check removed from `offers`). The brief asked me to falsify exactly this kind of claim.
- F2: Step 4 (the native clear at switch-off) turns 3 existing CG/RR guards in `toolGateFolderDelete.test.ts` red. I ran this. The plan still lists the "workspace gate" suites as class C, passing before and after, and names no fixture change.
- 5 EDITORIAL findings and 4 non-blocking improvements. No maintainer or product questions.
- Snapshot: the clone `/home/yor42/Projects/RisuTanium-folderD` at `55ed364c8`. `git status` showed only the pre-existing untracked `Agents/mc/folderD.md`. I did not read `/home/yor42/Projects/RisuTanium`.

## Findings

### F1 SUBSTANTIVE: MD12c (seal check removed from `offers`) is killed by no named test
- Follow-up class: fix-in-this-PR. Classification: verification-gap.
- **Governing contract:** PLAN "Mutants to kill" says "MD12c: from `offers`. D-T1c". D-T1c's own row says it goes red on MD12c with `offerRun` present. SD12 requires no offers while the seal is held.
- **Reachable state in D-T1c:**
  1. A `run` answer comes first, so call 2 holds a live allowance (`src = 'run'`).
  2. Call 2's list reply takes the seal.
  3. Step 2 adds `grantHolds()` beside `switchHolds()` at the cover check, site (a). In source that check is `if(!switchHolds() || !ceilingAllows(...)) { tierOffers = false }` (`src/ts/process/mcp/toolAuthorize.ts:694-695`).
  4. Site (a) therefore sets `tierOffers = false` before `offers` is computed (`toolAuthorize.ts:809`). With MD12c applied, `offers` is still false and `offerRun` stays absent.
- **Other named rows:**
  - D-T1d (seal taken during the cover's audit write) sets `tierOffers = false` at site (b) (`:724`).
  - D-T1e takes the seal only after `offers` has been computed.
- **Expected vs observed:** MD12c should turn a named test red. By reasoning from source and the plan's own Step 2, it survives every named test. Not executed; the code under test is not written yet.
- **Affected scope:** site (c) is the only guard for a call that has no live allowance and no saved row. If it is missing, a sealed grant's card offers "this reply" and "always". Site (d) and the native `gatedCall` still stop authority from being minted, so this is a lost evidence claim, not an open exposure.
- **Closure condition:** add a row in which the seal is taken during the list reply of a call with no allowance and no saved row (a first call). Assert no `offerRun` and no `offerAlways`. Show it red on MD12c and green on the plan. Point MD12c at that row.

### F2 SUBSTANTIVE: Step 4 breaks existing CG/RR guards in the desktop gate rig, and the plan names neither the fixture nor the suite
- Follow-up class: fix-in-this-PR. Classification: verification-gap.
- **Governing contract:** PLAN "Required tests" D-C1 lists the "workspace gate" suites as class C, passing before and after. "Expected files" leaves out `src/ts/process/mcp/tests/toolGateFolderDelete.test.ts` and the wire fixture.
- **Mechanism, traced in source:**
  - `toolGateFolderDelete.test.ts` runs `createRig` with page mode `store2`. `installTauriWire({os:'windows'})` sets the OS plugin, so `isDesktopTransport()` and `grantsAvailable()` are true (`folderGrants.ts:94-96`).
  - The new `clearFolderGrantsDeleteAlways()` therefore goes to the wire. `FolderWriteFake.reply` falls through to `defaultFolderReply`, which returns `{}` (`folder/tests/folderWire.ts:51-52`, `folderWriteFake.ts:230-231`).
  - `parseKept({})` gives `io` (`folderGrants.ts:259-262`). Step 4 then returns false from `setFolderDeleteSwitch(false)`.
- **Executed:**
  - Setup: a scratch copy of `src/`, configs and `src-tauri/tests/fixtures`, with `node_modules` symlinked. In that copy only, I applied Step 4 exactly as specified: a private `clearGrantDeleteRows()` returning true for `ok && kept` or `folder-unsupported`, called after `takeBackDeleteRows()`, with the off branch returning `saved && removed && cleared`.
  - On the base copy, `npx vitest run src/ts/process/mcp/tests/toolGateFolderDelete.test.ts` exits 0 with 58 passed.
  - With Step 4, it exits 1: 3 failed, 55 passed. Each failure is `expected false to be true`:
    - T5 "(CG) the next delete asks, turning it on again does not revive the permission..." (`toolGateFolderDelete.test.ts:346`);
    - T6b "(RR) an off and an on from this page while the always row is being written..." (`:892` region);
    - T16 "(CG) the delete row goes and the file-changes row stays..." (`:1016` region).
  - A debug print on the same snapshot showed the clear answered `{"ok":false,"code":"io"}`.
- **Affected scope:** the coder hits red compatibility guards with no instruction. A guard could end up weakened, for example by expecting `false` or by making the clear ignore `io`.
- **Closure condition:**
  - The plan names the fixture change: the rig or `defaultFolderReply` answers `folder_grants_clear_delete_always` with `{kept:true}`.
  - It adds `toolGateFolderDelete.test.ts` and the fixture file to Expected files.
  - It states that every existing assertion in that suite stays unchanged.
  - It re-checks the other suites whose exact `folder_*` call lists could gain the clear command.

### E1 EDITORIAL: D-T1e misstates what MD12d does to the `always` row
The row says the gated set is "refused `sealed`" and that a notice is queued. Neither is true:
- `gatedCall` maps the seal to `EXPIRED`, which is `{ok:false, code:'grant-expired'}` (`folderGrants.ts:75, 311-314`).
- The plan's own Step 2 gives `grant-expired` no notice and answers `once`.

Under MD12d the `always` row therefore passes unchanged and is vacuous. The `run` row still kills MD12d because `grantAllowance` runs and the entry is audited `run`, so the mutant is killed. Correct the description, or drop the claim that the `always` row kills MD12d.

### E2 EDITORIAL: the Session note states the wrong end
The proposed `toolApprovalGrantSessionNote` reads: "This folder's access lasts until the app restarts, and its "always" ends with it."
- Session grants also end at a window reload. Native `page_reset` keeps only Remembered grants (`src-tauri/src/folder_fs/grants.rs:1248-1255`).
- MC-14945 says "restart or reload".
- The manager's existing copy says "Session access ends when the app window reloads." (`en.ts`, `utility.manager.folders.helpSession`).

Align the wording before the translator works on it. Final wording is settled at Gate 2.

### E3 EDITORIAL: copy counts do not match the Copy section
The summary says "16 new `en.ts` keys plus 3 value edits". The Copy section lists 15 new keys:
- 6 toolApproval keys: GrantFolder, AllowAlwaysGrantChanges, AllowAlwaysGrantDeletes, GrantChangesNote, GrantDeletesNote, GrantSessionNote;
- 9 manager keys: savedApprovals, savedChanges, savedDeletes, removeSavedChangesFor, removeSavedDeletesFor, savedRemovedNotKept, announceSavedRemoved, endsAlways, removeAllEndsAlways.

It lists 2 value edits: `deleteSwitchLabel` and `folderPhoneNote`. `workspaceToolGrantNotSaved` is reused unchanged.

### E4 EDITORIAL: no focus target after a per-slot "Remove saved approval"
The clicked button disappears once `settle()` drops the line. Every other action in B and G names a focus target (Narrow goes to the checkbox or toggle; Remove goes to the next alias). Step 6 names none, so focus falls to the body. Name a target, for example the other slot's Remove, or else the row's alias.

### E5 EDITORIAL: a failed load of the grants module is unspecified
Step 2 loads `./folder/folderGrants` dynamically for `grantHolds`. It wraps only the list call in try/catch. State that a failed import fails closed: no tier, no offers, no throw out of `decideToolCall`. This mirrors `folderTargetHolds` (`folderGate.ts:44-54`).

## Maintainer questions
None.

## Non-blocking improvements (advisory)
1. **End "this reply" when a saved approval is removed.** On the root path, revoking a saved tier row also ends the "this reply" allowance beside it in every run (`toolGrants.ts:520-529`, the comment "The permission held for a reply ends with the saved row it sits beside").
   - The plan's per-slot "Remove saved approval" calls only `clearFolderGrantAlways`, which keeps rev, so the handle stays live. A grant "this reply" allowance in a running reply keeps covering until the reply ends.
   - Benefit: parity with the root path, and the clearest reading of MC-14243 ("live 'this reply' allowances end").
   - Cost: one `endAllowancesFor(folderTierAllowanceKey/folderDeleteAllowanceKey(folderGrantScope(id)))` per remove. Doing the same at Narrow, Remove, Choose again and Remove all would also stop the chip from showing a class whose handle is already dead.
2. **Check the seal before the stale `expired` entry.** Check `grantHolds()` before appending the grant-path stale entry. That entry is a grant entry written after the awaited list. A list reply that resolved only after the whole folder-links and grant-history clear sequence would leave an entry the clear never saw. In practice this ordering cannot be reached, and the fix costs one synchronous check.
3. **One combined hold predicate.** Fold `grantHolds()` into one `tierHolds`-style predicate that is used at every existing `switchHolds()` site. MD12a-d would collapse into one mutant, and a missed site would no longer be possible.
4. **D-T8a and MD19: how to make the list reject.** `listFolderGrants` never rejects through the wire, because `grantCall` catches invoke failures. The reachable rejection is `parseList` reading a reply whose `grants` getter throws (`map(raw)` sits outside the try). Name this, or a module mock, in the fixture so the row is feasible.

## Rebuttals from the previous round
None. This is Gate 1 round 1. GRILL-D was a pre-gate input, not a review round; I re-checked its G1-G12 dispositions below.

## Failure scenarios checked
I traced each scenario in source. None was executed against an implementation, because none exists yet.

- **A stale "always" covers.** `grantAlwaysState` gives `none` when:
  - the view is missing;
  - the subject differs;
  - either duration is Once;
  - `state !== 'ok'`;
  - the view lacks the needed right.

  Delete with another epoch gives `stale`. The native set needs a live non-undo handle at the current rev (`grants.rs:1019-1028`). A narrow bumps rev and resets `always` (`grants.rs:991-994`); a re-pick builds the row with `Always::default()` (`:519-520`). The list-to-write window (G8) is the same as on the root path. MC-14243 lets the in-flight call finish, so I accept the recorded known limitation and raise no finding.
- **Workspace and grant scopes cross.** Ruled out:
  - one `ToolLoopState` holds a root or grants, never both (`folderApproval.ts:141-143`);
  - allowance keys carry `grant:<id>`;
  - the saved lookup is native for a grant and `toolGrants` for a root;
  - the ceiling sees the scope.
- **A delete is covered after switch-off or at another epoch.** Ruled out:
  - `tierEpoch` is read before the cover and re-read after the awaited entry (`toolAuthorize.ts:669-676, 713-723`);
  - `endFolderDeleteCover` bumps the class generation, which ends grant keys under `FOLDER_TIER_URL`/`FOLDER_DELETE_KEY` (`toolAllowance.svelte.ts:80-83, 64-66`);
  - the native clear runs at switch-off;
  - rows from an old epoch stay inert (MC-14399).
- **A grant audit entry survives the import clear.** Ruled out:
  - cover, stale, allowance-end and dialog entries all carry `folderGrant`;
  - `buildSkeleton` writes `sub` and sets `ws` to null (`toolAudit.ts:293, 311-316`);
  - `clearGrantAudit` removes elements whose `sub` is a string (`:712-714`);
  - the clear runs while the folder-links seal is held (`deviceConsentClear.ts:36-42`, `folderConsent.ts:688`).

  The remaining residual is advisory 2 above.
- **Once covered.** Ruled out by three guards: the predicates, `grantAlwaysState`, and native `Invalid` for Once (`grants.rs:1025-1027`). A Once binding is also `undo: 'off'` (`folderApproval.ts:225-227`, `folderGate.ts:320`).
- **A Session "always" survives reload.** Ruled out:
  - a Session `always` lives in native memory only;
  - `page_reset` drops Session grants;
  - the plan writes no `consent/tool-grants` key (D-T2c).
- **The offer shown on a not-held Remember store.** Ruled out: `alwaysOfferable` requires a listed store of `loaded` or `missing`. Native set also refuses `NotSaved` when the store is not writable (`grants.rs:1040-1042`).
- **Tests that cannot kill their named mutant.**
  - Killed, by reasoning: MD1, MD2, MD2b, MD3, MD4, MD5, MD6a, MD6b, MD7a, MD7b, MD8, MD9, MD10, MD11, MD12a, MD12b, MD12d, MD13, MD14, MD15, MD16, MD17, MD18, MD20.
  - MD18 is killed by `folderDeleteSwitch.test.ts:238`, `rels: ['run.bat']`, expected true.
  - MD19 is feasible only with the fixture named in advisory 4.
  - MD12c survives (F1).
- **Invented product rules.** None found:
  - the grant delete runnable rule comes from DESIGN Stage D point 1 and SD4;
  - the Settings label edit comes from MC-14944;
  - #2722 comes from MC-15350 (a scope cut, this ticket only);
  - the Choose again line applies MC-14947's "line beforehand" to a third action that ends a saved "always";
  - hiding stale rows and showing no notice on `grant-expired` are designer choices without product weight.

## Evidence

### Plan citations verified in source at `55ed364c8`
Correct unless noted:
- `toolAuthorize.ts`:
  - :199/:207 (`grantAudit`);
  - :643-646 (`tierBase` and the tier object);
  - :657-676 (generation and switch reads);
  - :679 (lookup), :680-687 (stale), :688-728 (cover; :694 check, :700 audit, :716 re-check);
  - :807-820 (offers), :887 (denial of an answer that was not offered), :893-927 (answers; :901 `tierHolds`, :914-918 epoch re-read).
- `folderTier.ts:1-4, 34, 60-77, 99-106, 112-125`.
- `folderDeleteSwitch.ts:6, 48, 104-107, 145-151, 200-207`.
- `toolAllowance.svelte.ts:18, 53, 80-83, 86-105`.
- `folderGrants.ts`:
  - :541/552/564, with no production caller (grep over `src`, excluding tests: only the definitions);
  - :311-314 and :406-427 (`gatedCall`).
- `folderApproval.ts:141-143, 161-171, 226`.
- `toolLoop.ts:161-172`. `toolApproval.ts:23-39, 129-134`. `alert.ts:62-89`. `ToolApprovalPrompt.svelte:49-54`.
- `en.ts:4762-4765, 7433, 7971`.
- `ManagerAssistantFolders.svelte:329-331, 333-345, 354-363, 372, 445`.
- `areaParts.ts:161`, `registries/manager.ts:21`.
- `toolAudit.ts:293, 311-316, 458, 596-600, 712-714, 817`.
- `grants.rs:1008-1098, 1248-1255`.
- Test files:
  - `folderTier.test.ts:95-110`;
  - `folderDeleteSwitch.test.ts:221-232, 238`;
  - `WorkspaceFolderSection.svelte.test.ts:174` (path `src/lib/Utility/tests/`);
  - `toolGateFolderGrant.test.ts:67, 117, 122-143`.

No stale citation found. Raw count of cited sites checked: 63. Listed: 63. COMPLETE for the citations above. I did not re-check DESIGN line numbers beyond Stage D :361-429, :637-649 and :734-747.

### Execution
All runs used Node v26.15.1 and vitest 4.1.12 on the scratch copy described in F2.

| Run | Result | Log |
|---|---|---|
| `toolGateFolderDelete.test.ts`, base copy | exit 0, 58 passed | `run-delete-base.log` |
| `toolGateFolderDelete.test.ts`, with Step 4 applied | exit 1, 3 failed, 55 passed | `run-delete-mut.log` |
| Debug print of the clear result in that rig | `{"ok":false,"code":"io"}` | `run-dbg2.log` |

Observation not used as a finding:
- With Step 4 applied, `folderDeleteSwitch.test.ts` T12 also failed locally (`run-others-mut.log`). The cause was the dynamic import of `folderGrants` throwing `Cannot read properties of undefined (reading 'getItem')` in this environment (`run-dbg.log`).
- The same localStorage error makes `restoreClearsFolderDeleteSwitch.test.ts` fail on base in the real clone (`run-restore-realrepo.log`) and on the scratch base (`run-others-base.log`). It is local (Node 26); CI uses Node 24 (`.github/workflows/ci.yml` node-version: 24).
- So it is not attributable. D-T5d's "off desktop true" row in that suite still depends on `folderGrants` importing cleanly under CI.

Not run: `pnpm check`, because the plan has no implementation yet, and the full suite.

## Simpler path (advisory, MC-777)
None found that removes a failure class. The complexity comes from the existing structure: the root tier has a switch epoch, an awaited audit entry and re-checks after each await, and the grant tier reuses it. A rewrite would not remove the race windows; it would move them. A smaller step is advisory 3: one combined hold predicate instead of four `grantHolds` sites.

## Artifacts
All files are outside the repository, under `/tmp/claude-1000/-home-yor42-Projects-RisuTanium/7a702b7e-3862-5ee4-9d0b-a2f701e3d110/scratchpad/folderD/`:
- `g1copy/`: the scratch copy (`src`, `docs`, configs, `src-tauri/tests/fixtures`; `node_modules` symlinked). Its `folderDeleteSwitch.ts` was restored to base after the runs.
- `folderDeleteSwitch.mutant.ts`: the Step 4 change applied in scratch.
- `run-delete-base.log`, `run-delete-mut.log`, `run-dbg.log`, `run-dbg2.log`, `run-others-base.log`, `run-others-mut.log`, `run-restore-realrepo.log`.
- This report, `G1-D-r1.md`.

Repository: no file modified; `git status` was unchanged before and after. Running vitest may have written vite's cache under the shared `node_modules/.vite`, which is not a tracked path.
