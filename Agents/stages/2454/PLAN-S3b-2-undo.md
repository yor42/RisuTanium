STATUS: PLAN READY

# #2609 S3b-2 delta plan: one held-runs notice with a Review dialog (MC-15723)

Designer, 2026-12-24. Saved by the session from the designer's hand-back (its scratch write timed out in the hook). Paths: `schedules/` = `src/ts/process/utility/schedules/`.

## Summary
- This replaces the per-run toast Undo for a failed scheduled run (r1 S2, r2 N1, r3 N2/E13/E14) with mechanism A of ADVISOR-S3b-2-g2.md, as ruled by MC-15723 (Kind: product ruling, amends MC-15721). Plan of record otherwise: PLAN-S3b-2.md r3.
- Reverts: the toast host goes back to base; the `stays` test is deleted; the toast-choice code and its 2 copy keys are removed.
- Adds: a held-runs rune store that owns one task-toast entry in phase `stays`; a row unit extracted from ScheduledReplyUndo.svelte; a PatternDialog dialog loaded lazily from App.svelte.
- R1 resolved: the store lists up to 20 runs and shows a count line for the rest. Nothing is dropped silently.
- R2 becomes one PR-body line.
- Advisor item 3 is already covered by existing server checks (cited under Risks).
- This rewrite comes after the 3rd reject, so per gates it needs a fresh Gate 1 with the streak reset. No product questions are open.

## Requirements and scope
In scope: MC-15723 as written.
- One notice that stays, with a count and a Review action.
- The dialog lists the held runs, one row each, each with Undo.
- On a conflict the row shows FolderUndoPanel's file rows with Restore anyway / Skip changed files / Cancel.
- Closing the notice ends Undo for every run it lists.
- Other notices are unaffected, and the host stays at base.

Out of scope: the journal-derived list (#2823; MC-15722 is a scope cut and binds only #2609); persisting the held list.

## Approach and stages
One stage, one coder.

1. **Revert.**
   - Restore src/ts/toast/toastHost.svelte.ts from 8a4d4d5ee.
   - Delete src/ts/toast/toastHost.stays.svelte.test.ts.
   - In scheduleToolReport.ts, remove UndoChoice, undoRunFromToast and offerConflictChoice (:205-266), lineText (:172-174), the UndoLine import (:2), and dismissUndo/postUndoToast/UndoOutcome (:5). VERIFIED by reading the file and grepping src: these have no other users.
   - Remove runUndoConflictSub and runUndoBusy from en.ts and the 7 locales.
   - reportRunChanges keeps its contract (a closure or null) and both plain-warning branches (:291-300).
2. **Store**: schedules/heldRunChanges.svelte.ts.
   - Static value imports: src/lang and toastHost from src/ts/toast/toastHost.svelte (base :1115) only. It imports no platform, undo-engine or component module.
   - State: `runs: HeldRun[]` (HeldRun = {run, assistantId, text, name}, arrival order); `settled: Set<string>`; `unlisted: number`; `open: boolean`; `trigger: HTMLElement | null`; `taskId: ToastId | null`.
   - `HELD_RUNS_MAX = 20`.
   - `holdRun(r)`: does nothing if r.run is already listed (dedupe). If 20 runs are listed, adds 1 to `unlisted`; otherwise appends. Then `sync()`.
   - `addUnlistedRuns(n)`: adds n to `unlisted`, then `sync()`.
   - `sync()`: count = `runs.length + unlisted`. No entry yet: `toastHost.postTask` with title = runsChangedNotice(count), line = runsChangedEnds(count), mark 'stopped', fraction 0, determinate false, badge false, phase 'stays', openLabel = runsChangedReview, announce = the title, plus onOpen and onEnd. Otherwise `updateTask(taskId, content, {text: title})` in place. Content values are INFERRED to fit; the coder checks ToastHost.svelte:193-237.
   - `onOpen`: records document.activeElement as `trigger`, sets `open = true`.
   - `onEnd`: clears runs, settled, unlisted, taskId and open. A later `holdRun` posts a fresh entry; cleared runs never come back.
   - `settleHeldRun(id)`: marks the run settled only. Row and result line stay until the dialog closes.
   - `closeHeldRuns()`: `open = false`, removes settled runs. If none remain, `endTask(taskId)` and `unlisted = 0`; otherwise `sync()`.
   - `resetHeldRunsForTests()`.
3. **Carrier.** In the 'available' branch, reportRunChanges returns `() => holdRun({run, assistantId, text, name})` instead of postUndoToast. The store is imported dynamically inside the module, which is already loaded lazily.
4. **runNotices.ts.** Seam unchanged (changesOf, hold while hidden, post once, post after the buckets). CHANGES_MAX becomes HELD_RUNS_MAX imported from the store. Above the cap the closure is not kept and `unlistedChanges` goes up by 1; the first ones are kept, so the list never reshuffles. `flush` calls a new dep `changesUnlisted(n)` (default addUnlistedRuns) once, when n > 0. Uninstall resets the counter. Update the header comment.
5. **Row unit**: src/lib/Utility/ScheduledRunUndoRow.svelte. Moved unchanged from ScheduledReplyUndo.svelte (:16-19, :30-75): the control effect, onDestroy(controller.destroy), undoReply, the button and FolderUndoPanel, same testids. Props: `assistantId`, `run`, `refreshKey?`, `undoLabel` (default folderUndoThisReply), `goneText` (default replyUndoGone), `oncontrol?(c)`, called only in the resolved `.then` when `mine === token`, never for the initial 'hidden'. ScheduledReplyUndo keeps its props, the isNodeServer gate and the run derivation (:21-28), and renders the row when run is not null.
6. **Dialog**: src/lib/Utility/ScheduledRunsUndoDialog.svelte. `PatternDialog` with role="dialog", labelId, `cancelSafe={!folderUndoBusy()}`, `oncancel={closeHeldRuns}`, `trigger={heldRuns.trigger}`. h2 with `data-pattern-initial` showing runsChangedTitle. `{#each heldRuns.runs as r (r.run)}` li: the run's `text`; its `name` in textcolor2 when non-empty; a ScheduledRunUndoRow with undoLabel = folderUndo, goneText = runUndoGoneSub(''), `oncontrol = c => { if (c !== 'undo') settleHeldRun(r.run) }`. When `unlisted > 0`: runsNotListed(unlisted). Close button (uiCommon.close), disabled while folderUndoBusy(). Theme tokens only, Svelte 5 runes, data-testid only, no data-part.
7. **App.svelte.** `const loadHeldRunsDialog = lazySurface(() => import('./lib/Utility/ScheduledRunsUndoDialog.svelte'), closeHeldRuns)` next to :151; `{#if heldRuns.open}{#await loadHeldRunsDialog() then m}<m.default />{:catch}{/await}{/if}` after the customSideBarConfigDialogStore block (:444-448), inside AlertInertScope. App imports the store statically (runNotices already puts it in the eager graph).
8. **Copy.** English drafts below; the translator writes the 7 locales (MC-058).

**Row lifetime.** A row stays from holdRun until the first dialog close after its control reads something other than 'undo' (undone in the row, copies evicted 'gone', or nothing left 'hidden'). Dismissing the notice also removes it. A run with skipped files still reads 'undo' and stays. No rule beyond scheduledReplyControl (scheduleToolReport.ts:157-170).

### New and changed en.ts keys (scheduledRuns; sentence case; plural branches per MC-5631)
- `runsChangedNotice: (count) => count === 1 ? 'A scheduled run changed files' : '${count} scheduled runs changed files'`
- `runsChangedEnds: (count) => count === 1 ? 'Closing this ends Undo for that run.' : 'Closing this ends Undo for those runs.'`
- `runsChangedReview: 'Review'`
- `runsChangedTitle: 'Scheduled runs that changed files'`
- `runsNotListed: (count) => count === 1 ? "1 more run changed files. It isn't listed, so it can't be undone here." : "${count} more runs changed files. They aren't listed, so they can't be undone here."`
- Removed: runUndoConflictSub, runUndoBusy.
- Reused unchanged: runChangedFiles, runMayHaveChanged, runUndoGoneSub, utility.workspaces.folderUndo, uiCommon.close.

## Expected files
Production: reverted src/ts/toast/toastHost.svelte.ts; modified schedules/scheduleToolReport.ts, schedules/runNotices.ts, src/lib/Utility/ScheduledReplyUndo.svelte, src/App.svelte, src/lang/{en,cn,de,es,ja,ko,vi,zh-Hant}.ts; new schedules/heldRunChanges.svelte.ts, src/lib/Utility/ScheduledRunUndoRow.svelte, src/lib/Utility/ScheduledRunsUndoDialog.svelte.

Tests: deleted src/ts/toast/toastHost.stays.svelte.test.ts; modified schedules/tests/scheduleRunChanges.test.ts (T3b-37 rows assert holdRun through a mocked store module; the MC-15721 block :216-321 removed), schedules/tests/runNotices.test.ts (row at :517 replaced), schedules/tests/scheduleModuleGraph.test.ts, src/App.runNotices.svelte.test.ts; new schedules/tests/heldRunChanges.svelte.test.ts, schedules/tests/heldRunsNotice.svelte.test.ts, src/lib/Utility/tests/ScheduledRunsUndoDialog.svelte.test.ts. Must stay green unchanged: src/lib/Utility/tests/ScheduledReplyUndo.svelte.test.ts and src/ts/toast/*.test.ts.

## Invariants and compatibility
- **Host at base.** `git diff 8a4d4d5ee --stat -- src/ts/toast src/lib/Nexus/pattern` is empty. A 'stays' task entry never touches plain admission (VERIFIED against base toastHost.svelte.ts): postTask (:754-771) appends to taskEntries with `remaining: null` for any phase except 'done' and never calls admit; admit and releaseQueue (:526-541, :558-579) look only at `entries`, and stickyCount filters `entries` only (:502-504), so the entry takes no sticky slot, cannot queue or evict a warning, error or undo toast, and no plain toast can evict it; updateTask changes it in place (:773-790); dismissTask calls onEnd('dismissed') (:804-812); endTask calls nothing (:792-802). Contract :178-182.
- **Collapse.** Two newer task toasts collapse the notice behind "+1" (layoutTasks, :687-696). It stays counted and reachable. PR-body line, no view change.
- **Dialog open.** registerShell holds a modal layer (patternFocus.ts:204-206); while open the toast stack is paused and inert (ToastHost.svelte:24, :166) and Open is aria-disabled (:224-225). VERIFIED.
- **Tickets.** Closing the dialog unmounts the rows; controller.destroy calls dropPanel, which calls cancelFolderUndo (folderUndoRun.svelte.ts:132-138, :322-325). A pre-check finishing after destroy cancels its own ticket (:163-166). Close and Escape are off while folderUndoBusy() (new rule); the rest VERIFIED.
- **Unchanged rules.** One undo at a time and the reply-busy rule (:52-63, :141, :255). A choice is bound to the ticket of the pre-check the person saw (:266).
- **Imports.** Node-run modules gain no imports. The store and scheduleToolReport.ts never statically import platform.ts, the undo engine, folderUndoRun or a component.
- **Theme.** Utility is not a scoped theme area (no src/lib/Utility file in POPUPS_FILES, registries/popups.ts; census explicit, popupsCriticalClosure.test.ts:21). The dialog frame's parts come from PatternDialog (pattern-layer, pattern-scrim, pattern-dialog are POPUPS_NAMED_CRITICAL). New files add no data-part. Per MC-3638 no all-packs acceptance row, no new protected part. VERIFIED.
- **Compatibility.** No storage, .bin, .rtb or store2 change (MC-175, MC-223, MC-350, MC-774). MC-14827 holds past the bound through the count line.

## Acceptance scenarios
- S1 Many held runs all reachable: one notice; up to 20 rows plus a count line; title count correct.
- S2 An ordinary undo toast, a warning and an error neither hide nor delay the notice, and the notice delays none of them.
- S3 A conflict in one row shows the files and both choices together; other rows keep Undo.
- S4 A choice runs on the ticket of the pre-check the person saw; the result line stays in the row; after close the count drops, and the last run ends the notice.
- S5 Closing the notice ends Undo for every run it lists; a later run posts a new notice.
- S6 Closing the dialog releases pre-check tickets and keeps the notice for runs still listed; Close is off while an undo is under way.
- S7 While a reply runs in the same assistant, row Undo is disabled and nothing is removed.
- S8 Import graph and lazy mount rules hold.
- S9 The control on a scheduled reply's turn is unchanged.

## Required tests
Pre-fix base for NR rows: the r3 worktree snapshot (8a4d4d5ee plus the uncommitted r3 diff). All NR rows DESIGNED, NOT DEMONSTRATED. "new" rows cover modules that don't exist on r3; their red is shown by the named mutant (an import failure doesn't count).

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | S1/S2: 8 reportRunChanges closures on the real host, then an error and a warning | NR | r3: toastHost.tasks.length 0 and count().queued > 0 (E13 shape) | heldRunsNotice.svelte.test.ts: real carrier, host, journal (folderUndoRig entryOf, real index codec, MC-329); fake Node platform |
| T2 | S2: 3 runs held, then 6 postUndoToast on a full stack | CG | n/a | same |
| T3 | S1: 25 failed outcomes while hidden, then visible | NR | r3: seen has 8 entries, changesUnlisted never called | runNotices.test.ts rig |
| T4 | S1: dedupe, bound 20, unlisted count, title count, update in place keeps one id | new (M1, M3, M4) | n/a | heldRunChanges.svelte.test.ts, real host |
| T5 | S5: dismiss clears; later holdRun posts count 1 under a new id | new (M5) | n/a | same |
| T6 | S4/S6: close removes settled runs, updates count, ends entry when empty | new (M8) | n/a | same |
| T7 | S3: 3 rows; row 1's pre-check finds a conflict; row 1 shows panel, both choices and conflict rows; rows 2-3 keep Undo | new (M7) | n/a | ScheduledRunsUndoDialog.svelte.test.ts, jsdom, real engine and journaledWrite as ScheduledReplyUndo's test |
| T8 | S4: Skip, and Restore anyway, separately; result line, count after close, entry ends after last | new (M6b) | n/a | same |
| T9 | S6: close with a conflict panel open; Close and Escape while busy; spy cancelFolderUndo | new (M6, M9) | n/a | same |
| T10 | S7: live reply run in that assistant | CG | n/a | same |
| T11 | A 'gone' row shows runUndoGoneSub(''), not the reply text, and settles | new (M13) | n/a | same |
| T12 | S8: store value imports exactly lang and toast host; neither static closure reaches folderUndo, folderUndoRun or any .svelte | new (M10, M11) | n/a | scheduleModuleGraph.test.ts |
| T13 | S8: App.svelte imports the dialog only dynamically; setting heldRuns.open mounts it | new (M10) | n/a | App.runNotices.svelte.test.ts |
| T14 | S9: its 11 existing rows | CG | n/a | ScheduledReplyUndo.svelte.test.ts |
| T15 | Host unchanged: src/ts/toast/*.test.ts | CG | n/a | existing |
| T16 | Locale parity; count functions at 0, 1, 2, 20 | CG + new | n/a | src/lang |

Also run pnpm check.

## Mutants to kill
| id | mutant | must fail |
|---|---|---|
| M1 | one task entry per run | T4, T1 |
| M2 | carrier calls postUndoToast | T1 |
| M3 | no dedupe | T4 |
| M4 | append past 20 without counting | T4 |
| M4b | runNotices drops the oldest | T3 |
| M5 | onEnd doesn't clear | T5 |
| M6 | dialog hidden with CSS instead of unmounted | T9 |
| M6b | execution runs a fresh pre-check | T8 |
| M7 | settle removes the row immediately | T7, T8 |
| M8 | no purge on close | T6 |
| M9 | Close enabled while busy | T9 |
| M10 | App imports the dialog statically | T12, T13 |
| M11 | store statically imports folderUndoRun | T12 |
| M13 | oncontrol('hidden') fires before the read | T7, T11 |
| M14 | row's default label changed | T14 |

## Risks and trade-offs
- **R1.** Bound 20 listed runs; past it a count line ("can't be undone here"), so MC-14827's report holds but those runs lose Undo. 20 because each row costs one journal read (and possibly one audit read) on open (Note 9 floor); the Node outbox holds up to 256 records. Per-row cost INFERRED.
- **R2.** PR-body line: "On Node, Undo for failed scheduled runs lives in the page: a reload or a closed tab ends it, like closing the notice. The folder change log keeps the copies until eviction, and #2823 will list them."
- **Advisor item 3** (page Undo while the runner writes in the same folder), covered by existing checks: one queue per workspace id (server/node/workspaceFs.cjs:331-351), one engine per server (server.cjs:449-457); every replace and delete checks the expected pre-hash and otherwise refuses 'changed' (workspaceFs.cjs:533-541, :963-979, :996-1003); the undo expects exactly the observed state and stops on a path changed since the pre-check (folderUndo.ts:1185-1186, :1272-1279, :1378-1381); conditional index writes with retry and a 10-minute grace (folderUndo.ts:177-184, :199-225). Neither side silently overwrites the other. VERIFIED for engine and undo; INFERRED that the runner page's writes use the same engine via server routes (N-9). folderUndoBlocked does not see a live runner run, as in ScheduledReplyUndo today.
- **Focus.** When the last run ends on close, the notice's Open is removed; focus may land on the body. INFERRED; coder checks returnFocus.
- **App.svelte.** No diff against base in this worktree (VERIFIED); no open PR touches it (session checked 2026-12-24).

## Premises
- REOPENED: MC-15723 and the ADVISOR file in full; the base host's task channel; folderUndoRun.svelte.ts; ScheduledReplyUndo.svelte; App.svelte :123-153, :429-448; PatternDialog and patternFocus; theme registries; the concurrency code above.
- INHERITED: outbox 256 records; PLAN-S3b-2.md:206 (r3 limitation); g1-s3b2-r3.md:94 (page and runner share the server store).

## Open items
- None for the maintainer. Session: re-check App.svelte PRs before editing; send locale strings to the translator.

## Gate 1 r1 dispositions (`g1-undo-r1.md`, [REJECT]; applied by the session)

These override the matching text above.

| Finding | Disposition |
|---|---|
| F1 focus return | ACCEPTED. The dialog gets no `trigger`. Focus returns as `src/lib/Nexus/pattern/TaskHost.svelte` does: the App block (or the store) records the opener at `onOpen`, and when `heldRuns.open` falls it runs `tick().then(() => returnFocus(opener))`, once. If `closeHeldRuns` ended the entry (no runs left), the opener is gone: focus goes to the fallback `returnFocus` already applies to a disconnected target; the coder names it in the report and the test asserts it. The h2 carries `tabindex="-1"` with `data-pattern-initial` (precedent `ManagerVoicesDialog.svelte`). New test row T9b in ScheduledRunsUndoDialog.svelte.test.ts (or heldRunsNotice) with browser-style `inert` reflection on `HTMLElement.prototype` (as the reviewer's diagnostic `g1uscratch/diag/g1uFocusDiag.svelte.test.ts`): after Close with runs remaining, `document.activeElement` is the notice's Review button; after the last run ends, focus is on the named fallback. Mutant M15: pass `trigger` to PatternDialog and drop the tick return; must fail T9b. |
| F2 busy close | ACCEPTED. `cancelSafe` always true and Close always enabled. Closing mid-flight unmounts the rows: a pending pre-check cancels its own ticket when it returns; a running execution completes and its run stays listed. T9 rewritten: Close and Escape work while a pre-check is pending (`cancelFolderUndo` called once, when it returns) and while an execution is pending (completes, nothing throws, the run stays listed). M9 inverted: "Close disabled while busy" must fail T9. |
| F3 consequence not announced | ACCEPTED. The task entry's `announce` carries title and line (`runsChangedNotice(count)` + `runsChangedEnds(count)`, composed by a key-level template, not concatenated by the caller) at post and on every count update; the dialog also states `runsChangedEnds(count)` under its heading. Test: the polite region and the dialog text carry `runsChangedEnds(count)`. |
| F4 cap interplay | ACCEPTED, reviewer's simplification: `reportRunChanges` calls `holdRun` at report time (dynamic import of the store) instead of returning a closure through runNotices' hidden-page hold; the task entry has no timer, so holding it while hidden buys nothing. runNotices keeps its existing 8-cap and hold for the two plain-warning branches only; `changesUnlisted`/`addUnlistedRuns` via runNotices and the T3 rig change are dropped; the store's own bound of 20 and its `unlisted` count stay (T4). M4b dropped. T1 reaches the store only through the carrier. |
| F5 wording | ACCEPTED. T1 resets through the host or `vi.resetModules`, never imports the store directly (red on r3 by assertion). T12 reads "any `.svelte` component". The row does not take `refreshKey`: it stays in ScheduledReplyUndo's run derivation only, so the row's control effect re-reads exactly as today. |
| F6 theme claim | Noted; the coder confirms `popupsCriticalClosure.test.ts` stays green. |

## Gate 1 r2 dispositions (`g1-undo-r2.md`, [REJECT] on G1 only; F1, F2, F4, F5 closed; applied by the session)

| Finding | Disposition |
|---|---|
| G1 dialog consequence line | ACCEPTED: the dialog shows no consequence line (closing the dialog keeps Undo). `runsChangedEnds(count)` is carried only by the task entry's line and its announcement. The F3 test asserts the polite region carries it and the dialog does not. Removal only, so no further plan round; Gate 2 checks it. |
| G2 focus fallback | ACCEPTED wording: when the last run ended on close, Review is removed, `returnFocus` answers false and focus stays on `document.body`, as in TaskHost. T9b asserts `document.activeElement === document.body` and `returnFocus` answering false. No new fallback. |
| G3 where focus returns | ACCEPTED: the App block, as an `$effect` on `heldRuns.open` with TaskHost's `wasShown`/once shape. The store keeps `trigger` (opener) and its two imports (lang, toast host). The App block reads the opener before `closeHeldRuns`/`onEnd` clear it. |
| G4 carrier contract | ACCEPTED: the 'available' branch awaits the store import, calls `holdRun` and returns `null`; the two warning branches still return closures through runNotices' 8-cap and hidden hold. Doc comments of `reportRunChanges` and runNotices' header updated. Pin: T1 asserts the 'available' branch returns `null` and has already listed the run, and drives at least 9 failed outcomes through `installRunNotices` with the real carrier, asserting all 9 are listed. Mutant M16: the branch returns `() => holdRun(...)` instead of calling it; must fail T1. |
| G5 hidden-page announcement | ACCEPTED as option (a): known-limitation line in the PR body ("A notice posted in the moment a page is hidden is not announced to a screen reader; the visible notice, the next count update's announcement and the dialog are unaffected"). |
