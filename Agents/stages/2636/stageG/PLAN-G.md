STATUS: PLAN READY

# PLAN-G r2: #2674 Undo of grant writes in the step list and the access manager (designer, 2026-12-22)

## Summary
- This plan builds DESIGN.md "Stage G" (Agents/stages/2636/DESIGN.md:326-360, tests :628-636, mutants :725-733) on worktree `folderG` at origin/main b0050d0af, with A, B and C merged. It refers to the design and does not repeat it.
- r2 folds in the maintainer's answers:
  - Q1 = (a), MC-15250: one reply Undo per folder, named when the reply changed more than one folder.
  - O3 included, MC-15251: a grant-specific not-consented line.
  - O1 recorded as DV3: no Once filter, per MC-12541.
- New in G:
  - the grant `ToolStepUndo` variant (with `alias`) and where it is emitted;
  - two read-only listing twins;
  - the step-list grant routes, with per-folder reply buttons;
  - a per-grant manager panel (new component);
  - the two Remove lines;
  - the grant refusal words in `folderUndoUi.ts` and in the controller's grant branches.
- Reused unchanged: the controller flow (`startGrant`, `choose`), `FolderUndoPanel`, the engine (`precheckGrantFolderUndo`, `executeGrantFolderUndo`, `findFolderUndoGrant`), `openUndoRun` and A's run count.
- Journal format: unchanged. Rust: untouched. Contract (opus at Gate 1 and Gate 2): undo authority and the read lifecycle of the persisted journal.
- Design deviations for Gate 1: DV1 (no `grant` id on the ref), DV2 (no `FolderUndoPanel.svelte` change; `folderUndoRun.svelte.ts` changes only in the refusal words) and DV3 (no Once filter, MC-12541).

## Requirements and scope
- In scope: SG1-SG5 and IG1-IG4 of the design. The decisions it builds on:
  - MC-13511: the UI that scope cut deferred, now built.
  - MC-13512: Undo waits on any live run of the subject.
  - MC-12541: Undo needs a live grant of the same assistant and folder, of any duration.
  - MC-14947: one line before Remove and Remove all when they end Undo; none on Narrow.
  - MC-15250 (product ruling): reply Undo per folder.
  - MC-15251 (product ruling): the grant not-consented line.
  - MC-14640: nothing in G filters by model or provider.
- Out of scope: Rust (`src-tauri/**`, held by E1 #2676), D's "always" line (#2675), E2's `auto`, the grant tool descriptions, live rows (R4 belongs to stage F #2678), schedules (MC-14949, #2679).

## Approach and stages
S1 Undo ref (`toolLoop.ts`, ToolStepUndo at :205-210).
- `ToolStepUndo = ToolStepWorkspaceUndo | ToolStepGrantUndo`.
  - The workspace variant keeps its exact shape, `{ kind?: 'workspace', id, ws, run }`. Its emitter and tests stay unchanged.
  - New: `{ kind: 'grant', id, sub: GrantSubject, rootKey, run, alias }`.
- TS narrows on `kind === 'grant'`. The doc comments say: live only, never stored, and workspace and grant refs never stand in for each other (IG4).
- `alias` is display only. It is the name the reply's run addressed the folder by (`ToolLoopGrantEntry.alias`, which comes from `grantAlias` through `grantRunEntries`). It is chosen over a live lookup for three reasons:
  - it is synchronous and needs no extra `listFolderGrants` call or `folderRootKey` hashing in the step list;
  - it names what the reply actually changed;
  - it still shows when the grant list fails.
- A rename happens only through a re-pick (MC-15010, MC-15182), and a stale name in a past reply's button is harmless: the action is keyed by {sub, rootKey}, never by the name.
- `storedStep` (`conversationStore.ts:247-255`) builds stored steps from an allow-list, so no ref field is ever stored. G-C1 guards this.
- DV1: the design's `grant` field is left out. Availability is keyed by {sub, rootKey} (MC-12541). A re-pick of the same folder can mint a new grant id, and the controller already looks up the live id at action time (`folderUndoRun.svelte.ts:174`).

S2 Emission (`src/ts/process/mcp/folderclient.ts`; the design's path omits `folder/`).
- At :523-526, a grant target with `result.entryId !== null && result.settled && run !== null` tags `{ kind: 'grant', id, sub: {kind, id} copied from entry.sub, rootKey: entry.rootKey, run, alias: entry.alias }`.
- A Once write never has an entry (`undo: 'off'`, :476), so it has no ref.
- Update the comment at :118-122: grant changes are offered for Undo in the step list and the manager, and the descriptions still do not mention Undo because a Once change has none. The descriptions themselves are unchanged.

S3 Listing twins (`folderUndo.ts`, beside `listFolderUndo` :673 and `replyUndoAvailable` :743). Read-only.
- `listGrantFolderUndo(sub, rootKey, limit = 50): Promise<FolderUndoListing>`.
  - An unreadable or newer index answers `disabled`.
  - When `findFolderUndoGrant(sub, rootKey) === null`, it answers `{status:'ok', items:[], hiddenOtherFolder:0}` (IG2).
  - Items are the entries with `ownsEntry(entry, {kind:'grant', sub})`, `rootKey ===`, `state === 'done'` and `op !== 'mark'`, newest first, with the same `undoable` computation. `hiddenOtherFolder` is always 0.
- `grantReplyUndoAvailable(sub, rootKey, run): Promise<boolean>`: the same live-grant check, then `replyScope(entries, {kind:'grant', sub}, rootKey, run)` and `stepHasCopies`.
- Factoring: extract the item loop (:686-721) into a private helper that takes an owner predicate. `listFolderUndo` passes `(e) => ownsEntry(e, ws)`, which is equivalent to today's `entry.ws !== ws` skip (grant entries have `ws: null`; `folderUndoPlan.ts:54,179-184`). The workspace hidden count is unchanged. G-C1 guards this.
- The live-grant check is display only. Authority stays with `startGrant` (live lookup), `openUndoRun` (native revalidation), the `holds` barrier and the native undo handle.
- DV3, per MC-12541: no Once filter. `findFolderUndoGrant` accepts any duration, as MC-12541 and D1 section 11 say, and its test pins Once as found (`folderUndoGrant.test.ts:312-320`). The design's G step 4 "never Once" is not built. A Once change is never journaled, and no production path creates a Once grant.

S4 Step list (`ToolStepList.svelte`; the design's :26-75 is now the undo block at :27-176).
- Split the refs.
  - The workspace derivation (:39) takes only `kind !== 'grant'`.
  - A new `grantRefs` derivation holds `{id, sub, rootKey, run, alias}`.
- `refreshListing` also lists each distinct (sub, rootKey) through `listGrantFolderUndo`, and checks reply availability per (sub, rootKey, run) through `grantReplyUndoAvailable`. Grant results go into their own maps (IG4).
- Relist triggers: the existing ones, plus a `folderGrantUndoBlocked(sub)` bit per grant ref in `blockedKey`, plus `void folderGrantsSnapshot()` while grant refs exist, so a revoke in the manager relists (SG2). `UtilityScreen` already imports `assistantFolders.svelte.ts`.
- Step Undo:
  - shown when the grant listing has the id with `undoable === 'yes'`;
  - `disabled={folderGrantUndoBlocked(sub) || folderUndoBusy()}`;
  - the handler re-checks both, then calls `undoController.startGrant(sub, rootKey, {kind:'step', id}, 'step:'+id)`.
- Reply Undo (MC-15250):
  - A new derivation `grantReplies` groups the grant refs by run, then by rootKey. `folders(run)` is the number of distinct rootKeys among all of that run's grant refs, whether or not they are available, so a label does not flip when one folder's Undo becomes unavailable.
  - One button is rendered per (run, rootKey) whose reply availability is true.
  - Label: when `folders(run) === 1`, the existing `folderUndoThisReply`. Otherwise `folderUndoThisReplyIn` filled through the new `folderUndoUi.replyUndoParts(alias)`, where `{name}` becomes a bidi-escaped part rendered in a `<bdi>`. The alias is the first ref's of that (run, rootKey).
  - Click: `startGrant(sub, rootKey, {kind:'reply', run}, 'reply:'+run+':'+rootKey)`, with the button's own rootKey.
  - The `keepOnly` effect (:110-119) adds the same per-folder origins.
  - Workspace reply buttons are unchanged (IA1: a run never holds both kinds).

S5 Manager panel (new `src/lib/Manager/ManagerFolderUndo.svelte`, which keeps B's file edits small for D).
- Props: `subject`, `row: FolderGrantView`, `disabled`, and `undoable = $bindable(false)`.
- It lists through a dynamic `import('src/ts/process/mcp/folder/folderUndo')` (`folderRootKey(row.canon)`, then `listGrantFolderUndo`). It relists on row id, canon or state, on controller epoch and on `folderGrantUndoBlocked(subject)`. The latest token wins, and `undoable = items.some(yes)`.
- `loadFolderUndoModules()` runs only when the list is opened. The controls stay fail-closed until then (`folderUndoRun.svelte.ts:60-62`), and B's suites never import the conversation module.
- Markup, after B's access fieldset (the row body after the actions, STAGE_HANDOFF-B):
  - a disclosure button whose label is the existing `workspaces.folderRecentChanges`, with `aria-label=recentChangesFor(alias)` and `aria-expanded`;
  - when open, the items built with `itemParts` plus `folderUndoCopyUnreadable`, as WorkspaceManager does at :893-907;
  - an Undo per `'yes'` item with `disabled={disabled || folderGrantUndoBlocked(subject) || folderUndoBusy()}`, whose handler re-checks and calls `controller.startGrant(subject, rootKey, {kind:'step', id}, 'grant:'+row.id)`;
  - `<FolderUndoPanel controller>`, always rendered.
- `onDestroy`: `controller.destroy()`. Disclosure versus an always-open list is O2, for Gate 1.

S6 Remove lines (`ManagerAssistantFolders.svelte`, B; contiguous small edits).
- Add `let undoable = $state<Record<string, boolean>>({})`.
- Above the row's `manager-folder-actions` group (:326), when `undoable[row.id]`, add `<p id=… class="text-sm text-textcolor2 [overflow-wrap:anywhere]" data-part="manager-folder-undo-line">{text.removeEndsUndo}</p>`. The Remove button (:339) gets `aria-describedby` set to it.
- Mount `<ManagerFolderUndo {subject} {row} disabled={off} bind:undoable={undoable[row.id]} />` after the fieldset (:365).
- Above the Remove all group (:431), when `rows.some((r) => undoable[r.id])`, add one `removeAllEndsUndo` line, also referenced by `aria-describedby`.
- Nothing goes in the access fieldset: a narrow keeps the grant live at the same rootKey (MC-14947, F4).
- Colors only from the `src/styles.css` tokens already used here; `styles.css` is not edited.

S7 Grant refusal words (MC-15251; `src/ts/process/mcp/folder/folderUndoUi.ts`).
- Add `GRANT_UNDO_REFUSAL_KEY = { ...UNDO_REFUSAL_KEY, 'not-consented': 'folderUndoNoGrant' } as const satisfies Record<PrecheckRefusal | ExecuteRefusal, GrantUndoRefusalKey>`, with `GrantUndoRefusalKey = UndoRefusalKey | 'folderUndoNoGrant'`. `UNDO_REFUSAL_KEY` and `refusalLine` are unchanged.
- Add `grantRefusalLine(reason)`, `grantExecuteLines(answer)` (the grant twin of `executeLines`, :134-136) and `replyUndoParts(alias)` (S4).
- `folderUndoRun.svelte.ts`: the five grant sites switch to the grant words, and nothing else changes.
  - `startGrant` :181 (no live grant) and :194 (no handle) call `grantRefusalLine('not-consented')`.
  - `startGrant` :216 calls `grantRefusalLine(answer.reason)`.
  - `choose`'s grant branch :255 (no handle) calls `grantRefusalLine('not-consented')`, and :262 calls `grantExecuteLines(...)`.
  - The workspace `start` (:135, :148) and the workspace branch of `choose` (:243) are untouched.
- The `root-missing`, `journal-disabled`, `empty-scope` and `expired` words stay shared.

S8 Copy and parts.
- Keys are listed in O4. The translator adds the 7 locales in the same PR, and localeParity must pass (MC-058).
- Parts are added to `MANAGER_PART_NAMES` in `src/ts/themePack/areaParts.ts:161-162`:
  - `manager-folder-undo`, which holds buttons, so it is also added to `MANAGER_REACH` in `registries/manager.ts:21`;
  - `manager-folder-undo-line`, which is safe.
- No new protected part (MC-3638). The step list gets no new parts.

Stage order: S1-S3 and S7 (TS core and unit tests), then S4, then S5-S6, then S8. One PR.

## Expected files
- Changed: `src/ts/process/request/toolLoop.ts`, `src/ts/process/mcp/folderclient.ts`, `src/ts/process/mcp/folder/folderUndo.ts`, `src/ts/process/mcp/folder/folderUndoUi.ts`, `src/lib/Utility/folderUndoRun.svelte.ts` (the five grant word sites and the import only), `src/lib/Utility/ToolStepList.svelte`, `src/lib/Manager/ManagerAssistantFolders.svelte`, `src/lang/en.ts` plus 7 locales, `src/ts/themePack/areaParts.ts`, `src/ts/themePack/registries/manager.ts`.
- New: `src/lib/Manager/ManagerFolderUndo.svelte`.
- DV2: `FolderUndoPanel.svelte` is unchanged in code; it already handles grant panels through `folderUndoPanelBlocked`. The controller's open, close and re-check logic is unchanged.
- Not touched: `folderGrants.ts`, `utilityConversation.svelte.ts`, `src-tauri/**`, `src/styles.css`.

## Invariants and compatibility
- IG1: only `folderUndoRun.svelte.ts` imports `openUndoRun`. Guarded by `folderUndoRunImport.test.ts`.
- IG2 has three layers: display (the twins), action (`findFolderUndoGrant`, then `openUndoRun`) and native (`run_open` with undo, `grants.rs:1026-1081`).
- IG3: controls read `folderGrantUndoBlocked(sub)`, which is reactive through A's `SvelteMap` (`folderGrants.ts:340-362`) and the `modules` rune. Handlers re-check synchronously, and `startGrant` and `choose` re-check after each await.
- IG4: a discriminated ref, separate listing maps, an owner-filtered engine (`ownsEntry`; `folderUndo.ts:975-978`) and separate refusal words.
- New (MC-15250): each reply button acts on its own (sub, rootKey, run) scope only.
- Journal: read only, and `encodeIndex` is untouched (MC-13510, MC-350). Refs are never persisted. No upstream data effect (MC-175, MC-223). Off desktop no grant ref exists.

## Acceptance scenarios
SG1-SG5 as in the design. Also:
- SG1a: a reply that wrote under two grants shows per-step Undo for both, and one named reply button per folder. Each undoes only its own folder.
- SG1b: a one-folder reply shows the plain "Undo this reply".
- SG2a: after a revoke, a grant Undo shows the grant line, and a workspace Undo with a lost consent still shows `folderNotBound`.
- SG3a: a manager Undo waits too, and re-enables by itself.
- SG4a: `no-copy`-only entries show no Remove line.

## Required tests
Base for every regression reproducer: origin/main b0050d0af. Each one is DESIGNED, NOT DEMONSTRATED. "NR" means a new rule whose evidence is the named mutant kill (its pre-fix failure would be a missing export, which does not qualify).

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture / file |
|---|---|---|---|---|
| G-T1a `grant_step_undo_ref_emitted_for_grant_target` | SG1, IG4 | Regression reproducer | The A7 session/remembered rows tag `{outcome:'ran'}`. The amended `{outcome:'ran', undo:{kind:'grant', id, sub, rootKey: ROOT_KEY, run, alias:'docs'}}` fails on equality. The Once row keeps `{outcome:'ran'}` (guard, passes before and after). | Amend `src/ts/process/mcp/tests/toolGateFolderGrant.test.ts` A7 (:454-467; its "no undo tag" title changes). Real gate, client and journal. |
| G-T1b `grant_undo_lists_by_sub_rootkey`, `grant_reply_available_by_sub_rootkey_run` | SG1, IG4 | NR (MG4, MG5) | n/a | `folderUndoGrant.test.ts`, new describe. Entries from the real `folderGrantWrite` (A and B at R, A at R2) and the real `journaledWrite` (ws1 bound at the same canon). The grant list stub is in the parseList shape (`view()` :308-310). |
| G-T1c `grant_undo_runs_via_controller` (step and reply), `mixed_list_routes_by_kind` | SG1, IG4 | Regression reproducer | A grant-ref ToolStep renders no `tool-step-undo` (the workspace path reads `undo.ws`, which is undefined). `waitFor` times out on the count. | New `src/lib/Utility/tests/ToolStepListGrantUndo.svelte.test.ts` (jsdom). Rig from `ToolStepListUndo.svelte.test.ts:10-130` plus the wire of `folderUndoRunGrant.svelte.test.ts` (page reset; `folder_run_open` with undo answering a granted undo handle). The real engine, controller and UC import register the real probe; do not call `resetFolderGrantsForTests` after it (it clears the probe, `folderGrants.ts:702`). |
| G-T1d `two_folder_reply_one_named_button_per_folder`, `named_button_undoes_only_its_folder`, `one_folder_reply_plain_label` | SG1a, SG1b | Regression reproducer | No grant reply button at all; the button-count assertion fails. | `ToolStepListGrantUndo`. Two roots through `addRoot` (`folderUndoRig.ts:252`), each written through its own grant handle with the real `folderGrantWrite`, run `r1`, aliases `Notes` and `Docs`. Two buttons with labels `Undo this reply in Notes` and `Undo this reply in Docs`. A click on Docs restores the R2 files only; R1's are unchanged; the `precheckGrantFolderUndo` spy sees R2's rootKey. A one-folder run shows exactly `folderUndoThisReply`. |
| G-T1e `manager_panel_undo` | SG1 | Regression reproducer | B's row has no `manager-folder-undo` toggle. | New `src/lib/Manager/ManagerFolderUndo.svelte.test.ts` (jsdom), same real-engine rig. Pre-fix form: B's section, expecting the toggle. |
| G-T2a `grant_undo_unavailable_after_revoke` (list and reply) | SG2, IG2 | NR (MG1, MG1b) | n/a | `folderUndoGrant.test.ts`. The list stub goes from the grant to `[]` and then to `root-missing`. Items go to `[]`, availability to false, and `journalSnapshot` is unchanged. |
| G-T2b `waits_while_any_run_of_subject_live`, `rendered_undo_reenables_after_second_close` | SG3, IG3 | Regression reproducer (the T1c base failure) plus NR (MG2, MA16) | No grant button | `ToolStepListGrantUndo`. Two `folderGrantRunStarted`, then one end: the step and reply buttons stay disabled, and a handler call sends nothing. The second end, with no other change: they enable. |
| G-T2c `revoke_relists_step_list`, `stale_click_shows_grant_line`, `workspace_lost_consent_keeps_workspace_line` | SG2, SG2a | Regression reproducer (the grant-line half); the workspace half is a guard that passes before and after | The grant half: no grant button | `ToolStepListGrantUndo`. Revoke, then `refreshFolderGrants()`: the button goes. A captured click gives exactly `[grantRefusalLine('not-consented')]`, whose text is `folderUndoNoGrant`, and no `folder_run_open`. A workspace step after `unbindFolder` gives `folderNotBound`. |
| G-T2d `manager_undo_waits_while_subject_runs` | SG3a | NR (MG2b) | n/a | `ManagerFolderUndo.svelte.test.ts` |
| G-T4a T20 updates plus `precheck_refused_not_consented_shows_grant_line`, `execute_refused_not_consented_shows_grant_line` | SG2a, MC-15251 | Regression reproducer | Each case also asserts `lines[0].parts[0].text` is not `words.folderNotBound`. On the base the grant path shows `folderNotBound`, so that assertion fails. | `src/lib/Utility/tests/folderUndoRunGrant.svelte.test.ts`. The four existing expectations (:148, :159, :170, :183) become `[grantRefusalLine('not-consented')]` plus the text check. New: `h.precheck` resolves `{kind:'refused', reason:'not-consented'}` (site :216), and `h.execute` resolves `{refused:'not-consented'}` after a CHOOSE (site :262). T21 is unchanged (its F6 cases assert empty lines). |
| G-T4b `grant_refusal_table_and_lines` | MC-15251 | NR (MG10f, MG11) | n/a | `src/ts/process/mcp/folder/tests/folderUndoUi.test.ts` W30. The grant table has the same keys as `UNDO_REFUSAL_KEY`, and every value is a defined non-empty string. `grantRefusalLine('not-consented')` is `folderUndoNoGrant`. Every other reason equals `refusalLine`. `refusalLine('not-consented')` is still `folderNotBound` (reverse guard). `grantExecuteLines({refused:'not-consented'})` gives the grant line. `replyUndoParts` puts the name in a path part with bidi controls escaped. |
| G-T3 `remove_line_only_with_undoable_changes`, `remove_all_line_only_with_undoable_changes`, `narrow_shows_no_undo_line`, `remove_described_by_line` | SG4, SG4a | Regression reproducer (the positive halves); the negative halves are guards that pass before and after | With a stubbed `'yes'` item there is no `manager-folder-undo-line`. | Amend `ManagerAssistantFolders.svelte.test.ts`. B's rig plus a file-wide `vi.mock` of `folderUndo` whose `listGrantFolderUndo` and `folderRootKey` stubs return the exact `FolderUndoListing` shape. The default is no items, so B's cases are unaffected. |
| G-C1 | SG5, IG1, IG4 | Compatibility guards, pass before and after | | `ToolStepListUndo.svelte.test.ts`, `WorkspaceFolderUndo.svelte.test.ts`, `WorkspaceFolderSection.svelte.test.ts` (`folderNotBound`, :212, :225), the remaining `folderUndoRunGrant` cases, the existing `folderUndoGrant.test.ts` and `folderUndoUi.test.ts` cases, `folderUndoRunImport.test.ts`, the W6 cases in `mcpFolderClient.test.ts` and `conversationStore.svelte.test.ts` plus a grant-ref row (`storedStep` drops `alias`, `sub` and `rootKey`), `folderGrantRunCount.svelte.test.ts`, `managerParts.test.ts` (updated constants), `localeParity.test.ts`. New engine guard: `workspace_precheck_of_grant_entry_is_empty_scope`. |

None of these surfaces renders sanitized markup, so MC-239 does not apply. jsdom follows the existing step-list and manager suites.

## Mutants to kill
All are made in scratch, never by swapping repository files, and each breaks one rule.

| Mutant | Killed by |
|---|---|
| MG1: `listGrantFolderUndo` skips the live-grant check | G-T2a, G-T2c |
| MG1b: `grantReplyUndoAvailable` skips it | G-T2a |
| MG2: the step-list grant control and handler ignore `folderGrantUndoBlocked` | G-T2b |
| MG2b: the same in `ManagerFolderUndo` | G-T2d |
| MA16 (A's, assigned to G): the count is a plain `Map` | G-T2b `rendered_undo_reenables_after_second_close` |
| MG3: the Remove line always shown | G-T3 |
| MG3b: the line rendered inside the access fieldset (Narrow) | G-T3 `narrow_shows_no_undo_line` |
| MG4: the grant listing ignores the subject | G-T1b |
| MG5: the grant listing includes workspace entries at the rootKey | G-T1b |
| MG6: a grant target emits no ref, or a workspace-shaped one | G-T1a |
| MG7: `undoable` counts `no-copy` or `copy-unreadable` | G-T3 |
| MG8: the Remove all line shown with no undoable row | G-T3 |
| MG9: a grant reply calls `start` or uses the workspace map | G-T1c `mixed_list_routes_by_kind` |
| MG10a-e: grant site :181, :194, :216, :255 or :262 uses `refusalLine` or `executeLines` (the workspace line) | G-T4a, one case per site (:170, :148 and :159, precheck-refused, :183, execute-refused) |
| MG10f: `GRANT_UNDO_REFUSAL_KEY['not-consented']` is `folderNotBound` | G-T4b, G-T2c |
| MG11: the workspace path gets the grant line (`UNDO_REFUSAL_KEY['not-consented']` set to `folderUndoNoGrant`, or `start` calls `grantRefusalLine`) | G-T4b reverse guard, G-T2c `workspace_lost_consent_keeps_workspace_line` |
| MG12: grant replies grouped by run only, so a two-folder reply shows one button | G-T1d `two_folder_reply_one_named_button_per_folder` |
| MG13: a per-folder button passes another folder's rootKey (for example the run's first ref) | G-T1d `named_button_undoes_only_its_folder` |
| MG14: the named label used for one folder, or the plain label used for two | G-T1d (both label cases) |

## Risks and trade-offs
1. Per-row listings call `listFolderGrants` once per row per relist (at most 32 rows). Acceptable on the desktop.
2. Design risk 9 carries over: workspace-chat runs also hold grant Undo. Fails closed.
3. A Remove during an executing undo ends the grant mid-undo. Native handles answer `grant-expired`, and the result lines report the partial restore. No extra guard is added.
4. A reply button name can be stale after a re-pick rename. It is display only; the action is keyed by {sub, rootKey}.
5. B, D and E2 serialize on `ManagerAssistantFolders.svelte`, `ToolStepList.svelte` and `src/lang/*`. G's edits are contiguous, and D rebases on them.

## Finding dispositions (revision)
| Item | Disposition |
|---|---|
| Q1 (reply Undo with more than one folder) | ADDRESSED per MC-15250 (product ruling): S1 `alias`, S2, S4 grouping and label, S7 `replyUndoParts`, O4 key, G-T1d, MG12-MG14. |
| O3 (grant not-consented copy) | ADDRESSED per MC-15251 (product ruling): S7, O4 key, G-T4a (T20 updates plus two sites), G-T4b, G-T2c, MG10a-f, MG11. |
| O1 ("never Once") | Recorded as DV3 (S3), citing MC-12541; for Gate 1. |
| DV1, DV2, O2 | Left for Gate 1, as instructed. |

## Premises
| Premise | Status |
|---|---|
| `ToolStepUndo` is `{id, ws, run}` and is emitted for root targets only | REOPENED (`toolLoop.ts:205-210`, `folderclient.ts:523-526`) |
| A grant entry carries `alias`, `rootKey` and `sub` | REOPENED (`toolLoop.ts:163-173`, `folderclient.ts:475-520`) |
| Grant writes are journaled under `{kind:'grant', sub}`; Once writes are not | REOPENED (`folderUndo.ts:614-641`, `folderclient.ts:476`, `toolGateFolderGrant.test.ts:433-467`) |
| `findFolderUndoGrant`: same subject, ok/unchecked, any duration | REOPENED (`folderUndo.ts:1207-1225`; test :312-320) |
| The controller's grant word sites are :181, :194, :216, :255 and :262; the workspace sites are :135, :148 and :243 | REOPENED (`folderUndoRun.svelte.ts`) |
| The refusal table and lines | REOPENED (`folderUndoUi.ts:23-33,98-100,134-136`; `en.ts:7389` `folderNotBound`) |
| T20 expects `refusalLine('not-consented')` at :148, :159, :170 and :183 | REOPENED (`folderUndoRunGrant.svelte.test.ts`) |
| The probe is a reactive `SvelteMap` count registered by UC at load | REOPENED (`folderGrants.ts:321-362`, `utilityConversation.svelte.ts:128,2013,2478`) |
| `ownsEntry` and `replyScope` filter by owner, and so does the step precheck | REOPENED (`folderUndoPlan.ts:179-184,271-282`, `folderUndo.ts:916-920`) |
| `storedStep` uses an allow-list | REOPENED (`conversationStore.ts:247-255`) |
| A revoke keeps journal entries | REOPENED (`folderGrants.ts:687-688`, the only `removeGrantFolderUndo` caller) |
| B's interface points; areaParts plus reach | REOPENED (`ManagerAssistantFolders.svelte:326,431-436`; `registries/manager.ts:1-29`) |
| Native undo handles skip the right check and the Once budget | INHERITED FROM SIZING (code seen at `grants.rs:589-617,1026-1081`) |
| Overlapping runs of one subject are reachable | INHERITED FROM SIZING (DESIGN A step 5; A-T7) |

Stale citations: `toolLoop.ts:177-181` is now :205-210. `folderclient.ts` is at `src/ts/process/mcp/`. `openUndoRun` is at `folderGrants.ts:460`, not :356. `ToolStepList.svelte`'s undo block is at :27-176. `grants.rs:559-568` is now about :589-617. The controller re-checks span :163-280. The brief's `folderUndo.ts` and `folderUndoRun.svelte.ts` anchors are correct.

## Open items
- O2: the manager list as a disclosure is a designer layout choice, for Gate 1 and frontend-design. It is not product.
- O4: new `en.ts` keys (proposed English; the translator adds the locales and keeps `{name}`).
  - `utility.manager.folders.removeEndsUndo`: "Removing this folder turns off Undo for the changes made in it until you add it again."
  - `utility.manager.folders.removeAllEndsUndo`: "Removing these folders turns off Undo for the changes made in them until you add them again."
  - `utility.manager.folders.recentChangesFor`: `(name: string) => \`Recent folder changes: ${name}\`` (aria-label)
  - `utility.workspaces.folderUndoThisReplyIn`: "Undo this reply in {name}". This is a template string filled by `fillTemplate`, like `folderUndoOf`, so the name is an isolated part (MC-15250).
  - `utility.workspaces.folderUndoNoGrant`: "This assistant no longer has access to this folder. Add it again to undo its changes." (MC-15251)
  - Copy note: "until you add it again" holds because a revoke keeps the entries. Old entries still age out under the journal caps.
- O5: the session records MC-15250 and MC-15251 (Kind: product ruling) in its own `Agents/mc/<ticket>.md`. The designer writes no MC entries.
- No location survey needed.

## Artifacts
- This file only: `C:\Users\yor42\AppData\Local\Temp\folderG\PLAN-G.md`, revised in place to r2. No repository writes, no git operations, no scratch probes.
