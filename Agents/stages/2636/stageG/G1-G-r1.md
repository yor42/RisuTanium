[EDITORIAL]

# Gate 1 review, stage G (#2674), PLAN-G r2, round 1 (opus-reviewer, 2026-12-22)

## Summary

- **Verdict: [EDITORIAL].** No SUBSTANTIVE finding. Seven EDITORIAL findings (E1-E7), and the implementer applies them as binding amendments. No new plan round is needed.
- **The authority design holds against source:**
  - IG1: one door, `openUndoRun`, guarded by `folderUndoRunImport.test.ts`.
  - IG2: three layers. The display twins, the action-time `findFolderUndoGrant` inside `startGrant`, and native `run_open` with its subject check.
  - IG3: the reactive `SvelteMap` count, plus the controller's re-checks after every await.
  - IG4: an owner-filtered engine, a discriminated ref and split maps.
- **E1 is the one that matters most.** As S5/S6 write it, `bind:undoable={undoable[row.id]}` into `undoable = $bindable(false)` throws `props_invalid_value` on the first mount of every manager row. I reproduced this by execution against the resolved svelte 5.57.3. It is not hidden: G-T1e and G-T3 would fail at once, and the fix is one line.
- **Snapshot:** worktree `C:\Projects\RisuAI\.claude\worktrees\folderG`, HEAD `b0050d0af`. The only untracked file is `Agents/mc/folderG.md`. There are no code changes.

## Findings

### E1 (EDITORIAL; binding amendment): the `$bindable(false)` binding from the row record crashes the row on mount
- **Plan text:** S5 has `undoable = $bindable(false)`, and S6 has `let undoable = $state<Record<string, boolean>>({})` with `bind:undoable={undoable[row.id]}`.
- **Source:** `node_modules/.pnpm/svelte@5.57.3_.../svelte/src/internal/client/reactivity/props.js:319-331`. When a bindable prop's initial value is `undefined`, its fallback is defined and a setter exists, runes mode calls `e.props_invalid_value(key)`. `errors.js:386-395` shows this throws in production as well as in dev. `undoable[row.id]` is `undefined` on every first mount.
- **Execution:** `g1scratch/bindable.mjs` compiles the same parent/child shape with the worktree's svelte compiler and mounts it in jsdom. Result: `PROD mount threw: https://svelte.dev/e/props_invalid_value`. The control `bindable-control.mjs` uses `$bindable()` with no fallback and mounts fine.
- **Amendment (binding):**
  - Preferred: replace the bindable with a one-way callback prop, `onundoable: (value: boolean) => void`. The parent writes `undoable[row.id] = value`. The flow is child to parent only.
  - Alternatives: `$bindable()` with no fallback, typed `boolean | undefined`; or seed `undoable[row.id] = false` before the child mounts.
- **Follow-up class:** fix-in-this-PR, folded into the implementation brief.

### E2 (EDITORIAL; binding amendment): G-T4a's base failure must be the intended defect, not a missing export
- G-T4a says each case asserts `lines[0].parts[0].text` is not `words.folderNotBound`, and that this assertion fails on the base.
- But the replaced expectations `toEqual([grantRefusalLine('not-consented')])` call a function that does not exist on `b0050d0af`. If that equality runs first, the base failure is `TypeError: grantRefusalLine is not a function`, which is an import/setup failure and proves nothing (tests.md).
- **Amendment:** in each G-T4a case, and in G-T2c `stale_click_shows_grant_line`, put the text assertion (`not.toBe(words.folderNotBound)`) before any call to `grantRefusalLine`, `grantExecuteLines` or `replyUndoParts`. Record the base run showing that assertion failing.

### E3 (EDITORIAL; binding amendment): the manager's relist trigger is constant until the engine modules load
- **Plan text:** S5 relists "on `folderGrantUndoBlocked(subject)`" and loads the modules only when the disclosure opens.
- **Source:** `folderGrantUndoBlocked` returns `true` while `modules === null` (`folderUndoRun.svelte.ts:60-62`). On a row whose list was never opened, that trigger never changes.
- **Consequence (predicted, not executed):** a subject run that writes and then ends while the manager row is mounted never relists that row. `undoable`, and so the MC-14947 Remove line, stays stale. A line missing when Remove does end Undo breaks SG4. It is not an authority leak, because `startGrant` revalidates.
- **Amendment:** take the relist trigger from a source that is reactive without the modules: `folderGrantRunCount(subject)` (`folderGrants.ts:360-362`, a `SvelteMap` read; folderGrants is already in `ManagerAssistantFolders.svelte`'s static graph) plus `folderGrantsSnapshot()`. Keep `folderGrantUndoBlocked` for the controls' `disabled` and the handler checks.
- **Test:** G-T2d or G-T3 adds one case: the list was never opened, `folderGrantRunStarted`, a journal write by the subject, `folderGrantRunEnded`, then the Remove line appears with no other state change.

### E4 (EDITORIAL): MG2 and MG2b can be killed only through `disabled`, not through "a handler call sends nothing"
- `startGrant` refuses first when `folderGrantUndoBlocked(sub)` holds (`folderUndoRun.svelte.ts:164`).
- So a mutant that removes only the step-list or manager handler re-check is equivalent: nothing is sent either way, and G-T2b/G-T2d pass.
- **Amendment:** define MG2/MG2b as "the control's `disabled` ignores `folderGrantUndoBlocked`", killed by the disabled assertions. Describe the handler re-check as defence in depth, not as a separately killed rule. The alternative is a spy showing that `startGrant` is not called, which does distinguish them.

### E5 (EDITORIAL): add the rootKey mutants that the G-T1b fixture can already kill
- DESIGN MG4 is "listing by `rootKey` only". The plan's MG4 is "ignores the subject".
- The complementary mutants are not listed:
  - MG4b: `listGrantFolderUndo` ignores `rootKey`, so A's entries at R2 appear under R.
  - MG4c: `grantReplyUndoAvailable` ignores `rootKey`.
- The G-T1b fixture (A at R and at R2) kills both. List them, and assert that A's R2 entry is absent from R's listing.

### E6 (EDITORIAL): test plumbing and labels
- **G-T3's file-wide mock:** `vi.mock` of `folderUndo` must spread `importOriginal`, as `ToolStepListUndo.svelte.test.ts:29-37` does, and override only `listGrantFolderUndo` and `folderRootKey`. `folderGrants.ts` imports `./folderUndo` lazily (`grantRunEntries` at :372, the delete step at :687). A factory with two exports throws on any other access and can break B's cases.
- **Class labels:** G-T1c, T1d, T1e, T2b, T2c and the positive halves of G-T3 are labelled "Regression reproducer" with base failure "no button". DESIGN.md:573-575 classes them as G (new-rule guards, evidence = the named mutant kill). Relabel them NR, citing their mutants, and keep the feature-absent base failure as context. G-T1a's base failure is an equality mismatch on an amended expectation, which is acceptable as stated.
- **Data-part placement:** S8 does not say which element carries `data-part="manager-folder-undo"`. Put it on `ManagerFolderUndo`'s root wrapper, the element that holds the disclosure, the items and the Undo buttons, so that `MANAGER_REACH` covers them.

### E7 (EDITORIAL): stale comments and citations
- **`FolderUndoPanel.svelte` doc comment:** it says "While a reply in the workspace runs, Restore anyway and Skip are off". That is false for the grant panels G makes reachable; `folderUndoPanelBlocked` uses the subject's run. A comment-only edit is consistent with DV2's intent, which is no code change.
- **`folderUndoRun.svelte.ts` module comment:** it still describes only the Q7 workspace rule. Optionally add the MC-13512 grant rule.
- **Wrong citation in the plan:** IG4 cites `folderUndo.ts:975-978` for `ownsEntry`. Those lines are `executeFolderUndo`'s refusal of grant tickets. `ownsEntry` is at `folderUndoPlan.ts:179-184` and is used at `folderUndo.ts:917` and `folderUndoPlan.ts:277`.
- No effect on the plan.

## Rebuttals from the previous round
None. This is Gate 1 round 1. r2's "Finding dispositions" answer maintainer questions, not review findings.

## Design deviations and choices

| Item | Ruling | Evidence |
|---|---|---|
| DV1: no grant id on the ref | ACCEPTED | MC-12541 keys Undo by "same assistant and folder", not by grant. `startGrant` looks up the live id (`folderUndoRun.svelte.ts:174`). `precheckAt` filters by owner and rootKey (`folderUndo.ts:916-920`). Native `run_open` refuses another subject's grant (`grants.rs:1041`). |
| DV2: no `FolderUndoPanel` code change; the controller changes only its word sites | ACCEPTED | The panel already routes blocking by owner (`folderUndoRun.svelte.ts:82-84`). The five grant sites (:181, :194, :216, :255, :262) and the three workspace sites (:135, :148, :243) are verified exactly. MC-15251 needs only the line-builder swap. Comment amendment in E7. |
| DV3: no Once filter | ACCEPTED | MC-12541 says "a live grant of any duration". `findFolderUndoGrant` accepts any duration and its test pins Once (`folderUndoGrant.test.ts:312-320`). Native undo opens skip the Once refusal (`grants.rs:1042`) and the Once budget (`grants.rs:604,617`). A Once write has no entry (`folderclient.ts:476`, `folderUndo.ts:555`). Building "never Once" would contradict a product ruling; this is no scope-cut issue. |
| O2: disclosure | ACCEPTED (designer layout, no product question) | It keeps the UC module out of B's suites until opened. Needs E3 so the Remove line stays live without opening. |

## Checks requested in the brief

- **Grant entries undone without a live grant of the same subject and rootKey.** Blocked at action time by `findFolderUndoGrant` (`folderUndo.ts:1207-1225`: same subject, state ok/unchecked, root key equal), then `openUndoRun` (gated), then native `run_open` (subject check, `grants.rs:1039-1050`). The twins are display only.
- **Another subject.** The engine filters on `ownsEntry` by sub kind and id (`folderUndoPlan.ts:179-184`). `executeGrantFolderUndo` rejects a different subject or grant (`folderUndo.ts:986-995`). Native returns BadHandle.
- **A crossing into a workspace (IG4).**
  - `executeFolderUndo` refuses grant tickets (`folderUndo.ts:975-978`).
  - A workspace precheck of a grant entry id gives empty-scope, because `ownsEntry(found, ws)` requires `owner === undefined` (`folderUndoPlan.ts:181`); the plan adds that guard.
  - The step list splits refs by `kind`.
  - With `kind?: 'workspace'` optional, existing producers and tests (`folderclient.ts:524`, `ToolStepListUndo.svelte.test.ts:95`) still type-check.
- **A live run, including a stopped run unwinding beside a new send.** The count is per subject, from the start to after the close (`utilityConversation.svelte.ts:2013,2478`; `folderGrants.ts:340-358`), and A-T7 covers overlap. Controls read it reactively. `startGrant` and `choose` re-check after every await (`folderUndoRun.svelte.ts:164-257`). The new step-list steps reset on a new send (`utilityConversation.svelte.ts:1911`), and the manager reads the same count. The window between the controller's last check and `runPlan` is noted below.
- **Openers other than `startGrant`/`choose` (IG1).** `openUndoRun` is imported only by `folderUndoRun.svelte.ts`, and the source guard is `src/ts/process/mcp/folder/tests/folderUndoRunImport.test.ts`. `ManagerFolderUndo` and `ToolStepList` call only the controller.
- **The Remove line without undoable changes, or on Narrow (MC-14947).** The line follows the `'yes'` items only, so `no-copy` and `copy-unreadable` show none (SG4a, MG7). It is placed outside the access fieldset (MG3b). Narrow keeps the grant at the same rootKey, and undo handles skip the rights check (`grants.rs:604-613`), so it is correct that Narrow ends no Undo. Freshness needs E3.
- **Multi-folder reply buttons and the wrong rootKey.**
  - Each button carries its own (sub, rootKey, run).
  - `replyScope` filters owner, rootKey and run (`folderUndoPlan.ts:271-282`).
  - The origin `reply:<run>:<rootKey>` is distinct per folder.
  - MG13 is killed by G-T1d through the restored files and the precheck spy.
- **The listing twins are display only.** Authority stays at `startGrant` → `openUndoRun` → native. Confirmed.
- **The tests kill their named mutants.** Yes, with E2 (base failure order), E4 (MG2 handler half) and E5 (missing rootKey mutants). MA16 is killable as designed, provided the "no other state change" discipline holds, because the button's `disabled` effect depends only on `modules`, `flight` and the count.
- **New data-parts are literals registered in `areaParts.ts`.**
  - `manager-folder-undo` goes in `MANAGER_PART_NAMES` and `MANAGER_REACH` (`registries/manager.ts:21`).
  - `manager-folder-undo-line` is safe.
  - `managerParts.test.ts` recomputes from the ManagerScreen closure, which will now include `FolderUndoPanel.svelte`. That component carries no `data-part`, so no foreign name is added; still confirm on the implementation run.
- **`src/styles.css` and `src-tauri/**` are untouched** per Expected files. Theme tokens only (S6).
- **MC-14640.** Nothing in G filters by model or provider. A plugin-model run opens no grant run (A), with no refusal, so there are no grant refs.
- **Small edits for stage D.** Yes: `ManagerAssistantFolders.svelte` gains one state, two line blocks, one `aria-describedby` per button and one mount, all contiguous. Five `en.ts` keys plus 7 locales.
- **Copy (ui-copy skill).**
  - `folderUndoNoGrant` states the problem and the remedy (Recoverable errors).
  - The Remove lines name what is lost, without reassurance; "until you add it again" is true, because revoke keeps entries (`folderGrants.ts:687-688` is the only `removeGrantFolderUndo` caller, on assistant delete) and re-adding the same folder matches by {sub, rootKey}. The journal cap is 50 entries app-wide (`folderUndoPlan.ts:14`), so entries also age out, which the plan's copy note acknowledges.
  - `recentChangesFor` matches the `removeFor` pattern (`en.ts:6912-6916`).
  - `folderUndoThisReplyIn` is the MC-15250 wording.
  - Sentence case, straight quotes, American spelling: OK.

## Premises verified (file:line, this snapshot)

| Premise | Result |
|---|---|
| `ToolStepUndo {id, ws, run}`, root-only emission | CONFIRMED: `toolLoop.ts:205-210`, `folderclient.ts:523-526` |
| A grant entry carries alias, rootKey, sub, duration | CONFIRMED: `toolLoop.ts:163-173` |
| A Once write has no entry | CONFIRMED: `folderclient.ts:476`; `folderUndo.ts:555,596-597` (`entryId: null`) |
| `findFolderUndoGrant` accepts any duration | CONFIRMED: `folderUndo.ts:1207-1225`; test `:312-320` |
| Controller sites | CONFIRMED (listed above) |
| `UNDO_REFUSAL_KEY`, `refusalLine`, `executeLines` | CONFIRMED: `folderUndoUi.ts:27-33,98-100,134-136`; `en.ts:7389` |
| T20 lines :148, :159, :170, :183 | CONFIRMED: `folderUndoRunGrant.svelte.test.ts` |
| Probe registered at UC load; `SvelteMap` count | CONFIRMED: `utilityConversation.svelte.ts:128`; `folderGrants.ts:340-362` |
| `resetFolderGrantsForTests` clears the probe | CONFIRMED: `folderGrants.ts:702` |
| `storedStep` allow-list | CONFIRMED: `conversationStore.ts:247-255`. The only persisting path is `utilityConversation.svelte.ts:2246`; live steps go to `utilityConversation.steps` only |
| Revoke keeps entries | CONFIRMED (above) |
| B interface points; `UtilityScreen` imports `assistantFolders` | CONFIRMED: `ManagerAssistantFolders.svelte:326,339,341-365,431-435`; `UtilityScreen.svelte:112` |
| Native undo handles skip the rights check and the Once budget | CONFIRMED (not merely inherited): `src-tauri/src/folder_fs/grants.rs:602-617,1026-1050` (the path is `folder_fs/`) |

## Maintainer questions
None.

## Non-blocking improvements (advisory)

1. **Grant line for opens refused for reasons other than access.**
   - In S7, site :194 maps every `run.ok === false` (for example `io`, a failed page reset, `run-limit`) to "This assistant no longer has access to this folder. Add it again…".
   - The mismapping already existed with `folderNotBound`, but the new words are more specific, so it now reads more clearly wrong.
   - Benefit: an accurate line. Cost: a small code-to-line map.
   - Optional within MC-15251, which is about lost access.
2. **IG3 window (inherited, not G's).**
   - After the controller's last synchronous check (`folderUndoRun.svelte.ts:189`), `precheckGrantFolderUndo` can run the plan at once (`folderUndo.ts:939-944`), and its `holds` barrier covers seal and accepts-work only (`folderGrants.ts:317-319`), not "running".
   - A send started in that window runs beside the undo. File effects stay serialized by the root lock and pre-hash checks (`changed`), so this fails safe.
   - Adding `!folderGrantSubjectRunning(sub)` to the undo's `holds` would make it refuse, but it would then show the access line (see 1). Leave as is unless the maintainer wants it tightened. The workspace path has the same shape.
3. **Static import in the step list.** `void folderGrantsSnapshot()` makes `ToolStepList` import `assistantFolders.svelte` statically, which pulls `folderGrants.ts` into its static graph. This is harmless in the app, because `UtilityScreen` already loads it. It does widen the plain `ToolStepList.svelte.test.ts` imports; check that suite stays green.
4. **Note for stage D.** MC-14947 says "one line" when Remove ends an "always" or Undo. When both apply, D should merge its line with G's `removeEndsUndo` rather than add a second.

## Simpler path (MC-777, advisory)
None found. G reuses the engine, the controller, the panel and the native door unchanged, and adds only thin twins and surfaces. The complexity comes from the two-owner journal that earlier stages built, not from G.

## Evidence and artifacts

- **Read:** PLAN-G r2; DESIGN.md Stage G, its tests, mutants and serialization (:326-360, :550-636, :666-785); STAGE_HANDOFF-A and -B; MC-12541, MC-13511, MC-13512, MC-14640, MC-14947 (`Agents/Maintainer-Context.md`); MC-15250 and MC-15251 (`Agents/mc/folderG.md`); `docs/workflow/ui-copy.md` and the ui-copy skill.
- **Source read:** the files cited above in the folderG worktree.
- **Executed:** `node bindable.mjs <worktree> <scratch>` with Node v24.19.0, the worktree's resolved svelte 5.57.3 compiler and runtime, and jsdom. Output: `PROD mount threw: https://svelte.dev/e/props_invalid_value`. Control `bindable-control.mjs` output: `CONTROL no-fallback mount ok: <span>undefined</span>`.
- **Not run:** vitest and `pnpm check`. There is no code yet, and Gate 1 does not run them.
- **Scratch artifacts** (outside the repository), all in `C:\Users\yor42\AppData\Local\Temp\folderG\g1scratch\`:
  - `bindable.mjs`
  - `bindable-control.mjs`
  - `Child.js`, `Child.dev.js`, `Parent.js`, `Parent.dev.js` (compiled output)
- No repository writes, no git operations.
