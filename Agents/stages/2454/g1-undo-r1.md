[REJECT]

# Gate 1 (fresh, streak reset) of PLAN-S3b-2-undo.md, #2609 S3b-2 held-runs notice (MC-15723), opus-reviewer

## Summary

The mechanism is right. It meets MC-15723 as written. The base host's task channel does what the plan says it does: a `stays` entry never enters plain admission, eviction, the queue or the sticky count. The r2 D1-D3 and r3 X0-X7/E13/E14 shapes have no object on this surface. The advisor's item 3 is covered by the cited server and journal checks.

Three SUBSTANTIVE findings, all small and inside the plan's own surface:
- **F1**: focus does not return to the notice when the dialog closes. Shown by execution.
- **F2**: disabling Close and Escape while `folderUndoBusy()` turns a hung request into a modal trap. It also protects nothing, because closing mid-flight is already safe.
- **F3**: the notice's consequence line ("Closing this ends Undo…") sits in an `aria-hidden` slot, so screen-reader users never get it.

Three EDITORIAL findings. No Maintainer question, no new-risk hold. Each fix is a few lines in the plan; no fourth mechanism is needed.

Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/nodes3b2`, HEAD `8a4d4d5ee`, plus uncommitted r3 implementation. `git status --short` gives 71 lines, before and after my runs. Read 2026-12-24 about 07:15 to 07:45.

## Findings

### F1. SUBSTANTIVE. Focus return to the notice's Review button fails in a real browser, and the plan's jsdom tests cannot see it
- Classification: defect, predicted, plus an executed diagnostic. Follow-up: fix-in-this-PR.
- Governing contract: the brief's dialog-lifecycle row "focus return", and PatternDialog's `trigger` contract ("Where focus returns on close", `src/lib/Nexus/pattern/PatternDialog.svelte:16-17`).
- Plan: step 6 passes `trigger={heldRuns.trigger}`, the Open button recorded at `onOpen`. Risks/"Focus" calls loss of focus INFERRED, and only for the case where the last run ends.
- Mechanism (source):
  - While a shell is open, the toast stack is `inert` (`ToastHost.svelte:24`, `:166`).
  - At teardown, PatternDialog calls `unregister()` and then `returnFocus(opener)` synchronously (`PatternDialog.svelte:101-108`).
  - The stack's `inert` is cleared only by a later effect flush (the `pauseWhile` effect; `modalLayers.svelte.ts` is a plain `$state` flag).
  - `returnFocus` refuses any trigger inside `[inert]` (`patternFocus.ts:154-158`).
  - The repository already documents this trap and works around it: `TaskHost.svelte:41-58` gives its dialog no trigger, "may run before the inert scope has released", and returns focus after `tick()`.
- Executed diagnostic: `g1uscratch/diag/g1uFocusDiag.svelte.test.ts`, real `ToastHost.svelte` + `createToastHost` + `PatternDialog` with `trigger` = the stays entry's Open button, jsdom.
  - Plain jsdom: `HTMLElement.prototype` has no `inert`, so Svelte sets an expando and no attribute. The stack is never `[inert]`, and focus "returns" (`inertWhileOpen: "false/true/true/false"`, `activeIsOpen: true`). A jsdom test written as the plan describes would pass vacuously.
  - With browser-style `inert` reflection added: while open, the stack is `inert`; after close, the notice and its Open button are still connected, and `document.activeElement` is `BODY` (`activeIsOpen: false`) (log `diag-focus5.txt`).
  - Variant B, `returnFocus(trigger)` after `tick()` (the TaskHost pattern), puts focus back on Open (passed).
- Reachable state: every close of the dialog by a keyboard or screen-reader user, not only the last-run case.
- Expected: focus returns to Review while the notice stays. When the notice ended on close, focus goes to a defined fallback.
- Correction (designer's choice):
  - Give PatternDialog no `trigger`. Return focus from the store or the App block after `tick()` when `open` falls, as TaskHost does. Choose a fallback for when `closeHeldRuns` ended the entry.
  - Give the h2 `tabindex="-1"` with `data-pattern-initial` (precedent: `ManagerVoicesDialog.svelte:237`). Without it `initial.focus()` is a no-op and first focus stays on the soon-inert Open button.
- Closure condition: a dialog test with `inert` reflection on `HTMLElement.prototype` proves:
  - after Close with runs remaining, `document.activeElement` is the Review button;
  - after the last run ends, focus lands on the named fallback.
  A mutant that only passes `trigger` to PatternDialog fails it.

### F2. SUBSTANTIVE. "Close and Escape are off while folderUndoBusy()" makes the modal unclosable while a request hangs, and guards nothing
- Classification: defect, predicted, by reasoning. Follow-up: fix-in-this-PR. Not blocks-merge: a reload escapes, and no data is lost.
- Plan: step 6 sets `cancelSafe={!folderUndoBusy()}` and the Close button is "disabled while folderUndoBusy()". Invariants/"Tickets" calls it "(new rule)". Mutant M9 pins it.
- Mechanism:
  - `folderUndoBusy()` is the page-global `flight` (`folderUndoRun.svelte.ts:24`, `:82-84`).
  - `flight` stays true until the consent read, the pre-check or the execution settles (`:144-178`, `:253-305`).
  - None of these calls carries a timeout. A grep of `nodeHttpStore.ts` for `AbortSignal.timeout|AbortController|timeoutMs` found 0 matches. The folder engine's `signal` parameters are write-side only.
  - PatternDialog closes only by its own answers; the scrim does nothing (`PatternDialog.svelte:114`). With Close disabled and `cancel()` a no-op, the page is trapped behind the modal.
- Reachable state: the Node build runs on a private LAN or VPN. A phone that leaves Wi-Fi mid-request leaves a half-open fetch that browsers keep for minutes. A Pi 3 server stuck on a workspace queue (`workspaceFs.cjs:331-351`) does the same.
- Why the rule protects nothing:
  - Closing during a pre-check: `destroy()` sets `destroyed`, and the pre-check cancels its own ticket when it returns (`folderUndoRun.svelte.ts:162-166`, `:322-325`).
  - Closing during an execution: `dropPanel` leaves an executing ticket alone (`:135`), so the execution runs to its end on the ticket the person saw.
  - Only the in-row result line is lost. The next open re-reads the control and settles the row.
  - The attended panel already treats Cancel as "Always allowed" (`:308-311`).
- Expected: the person can always leave the dialog.
- Correction: `cancelSafe` always true and Close always enabled. Replace M9 by its inverse.
- Closure condition: T9 proves Close and Escape work while a pre-check is pending (`cancelFolderUndo` called once, when it returns) and while an execution is pending (it completes, nothing throws, the run stays listed). A mutant that disables Close while busy fails T9.

### F3. SUBSTANTIVE. The consequence "Closing this ends Undo for those runs" never reaches assistive technology
- Classification: defect. Follow-up: fix-in-this-PR.
- Governing contract: MC-15723 makes closing the notice end Undo for every run. ui-copy (`docs/workflow/ui-copy.md` step 4 and the skill's review questions): a lost consequence is a blocking copy finding.
- Mechanism:
  - The plan puts `runsChangedEnds` in the task toast `line`, which the base view renders `aria-hidden="true"` (`ToastHost.svelte:215`).
  - The group's accessible name is the title only (`:198`).
  - The dismiss button's name is the bare "Close" (`:232`).
  - `announce` is the title only (plan step 2).
- Expected: a screen-reader user who reaches Close has been told that closing ends Undo.
- Correction: announce `title` plus `line` at post and on update, or state the consequence inside the dialog, or both. The host stays at base either way.
- Closure condition: a test asserts that the polite region (or the dialog text) carries `runsChangedEnds(count)`.

### F4. EDITORIAL. Raising runNotices' cap from 8 to 20 also raises the carrier's own sticky warnings, and their count skews the unlisted line
- The cap applies to every closure, including the two kept plain-warning branches (`scheduleToolReport.ts:291-300`): `runMayHaveChanged` and `runUndoGoneSub`, both untimed sticky warnings.
- Up to 20 of them can now queue on the plain stack. An error posted afterwards waits behind them: the r3 E13 shape, caused by the run report itself rather than by the held notice. The wait is bounded and nothing is lost, as with E13.
- The same cap counts warning closures toward the 20, so held-run closures beyond it become "unlisted" although the store had room.
- `runsNotListed` then says those runs "changed files", which for a may-have-changed run is slightly too strong.
- Settled rows keep their slot until the dialog closes, so a run that arrives while the dialog is open at 20 rows is counted unlisted even if a purge would free a slot.
- Correction, any one of:
  - (a) exempt `holdRun` closures from runNotices' cap (the store bounds itself);
  - (b) fold the two warning branches into the held list as rows without Undo (the row already renders 'gone');
  - (c) record a one-line known limitation in the PR body.

### F5. EDITORIAL. Test and extraction wording
- T1's red on r3 must come from assertions. If T1 imports `heldRunChanges.svelte` (for example `resetHeldRunsForTests`), r3 fails at import, which the plan's own rule excludes. T1 should reach the store only through the carrier and reset through the host or `vi.resetModules`.
- T12 "any .svelte" should read "any `.svelte` component". The store and the host are themselves `.svelte.ts` modules. The graph walker resolves `./heldRunChanges.svelte` to `heldRunChanges.svelte.ts` (`scheduleModuleGraph.test.ts:137-138`, `:198`), so T11 and the cycle check include the store. Good.
- Row `refreshKey?`: in today's component it only feeds the `run` derivation (`ScheduledReplyUndo.svelte:21-28`), whose unchanged value does not re-run the control effect. If the row's control effect reads `refreshKey`, every scheduled-reply row re-reads the journal at each reply start and end. That breaks "moved unchanged". Either say the row passes it through unread, or drop the prop from the row.

### F6. EDITORIAL. Theme claim verified only in part
`POPUPS_FILES` (`src/ts/themePack/registries/popups.ts:21`) starts with the pattern files. A grep of `registries/` for `src/lib/Utility` hits only a `manager.ts` comment about `src/lib/Utility/memory`. I did not open `popupsCriticalClosure.test.ts`. The claim stands as the plan's VERIFIED, and I checked it only partially.

## Answers to the brief

1. **MC-15723 as written: met.**
   - One `stays` notice with a count and Review.
   - A dialog with one row per run, each with Undo.
   - A conflict shows FolderUndoPanel's rows and both choices.
   - Closing the notice clears every listed run (`onEnd`), including unlisted ones.
   - Host at base. MC-15722 is not cited against the list. MC-14827 holds past the bound through the count line.
2. **Task channel: CONFIRMED by source** (base `toastHost.svelte.ts` from `git show 8a4d4d5ee`).
   - `postTask` (`:754-771`) appends to `taskEntries` with `remaining: null` for non-`done`. It never calls `admit`.
   - `admit` and `releaseQueue` (`:526-585`) read `entries` and `queue` only. `stickyCount` filters `entries` only (`:502-504`).
   - `updateTask` changes the entry in place (`:773-790`). `dismissTask` calls `onEnd('dismissed')` (`:804-812`). `endTask` calls nothing (`:792-802`).
   - Collapse: `layoutTasks` shows the newest two and the rest behind "+N", with expand (`:687-696`, `ToastHost.svelte:179-188`).
   - No non-test caller ends task entries other than the view and `taskToastPresenter.ts:97` (grep).
   - The executed channel probe is the advisor's (5/5 on the base host). I reuse it and did not re-execute it.
3. **D1-D3, X0-X7, E13, E14: no object on this surface.**
   - One entry for N runs; nothing evicts it, and it queues nothing.
   - A conflict renders in the clicked row, with `flight` serializing undos (`folderUndoRun.svelte.ts:141`, `:255`).
   - Choices run on the shown ticket (`:266`).
   - The E13 shape survives only through the carrier's own warnings (F4).
4. **Dialog lifecycle.**
   - Lazy mount and a load-failure close: fine (`App.svelte:123-132`).
   - Unmount releases tickets: CONFIRMED (`:132-138`, `:162-166`, `:322-325`).
   - Choice bound to the seen ticket: CONFIRMED.
   - Row lifetime and settle/purge: consistent. `start` and `choose` call `onChange` → `epoch` → re-read. The panel and the result lines render outside the control branch.
   - Dedupe and the 20 bound: sound (F4 nits).
   - Busy rule: F2. Focus return: F1.
5. **Row extraction.** Feasible as written. The baseline `ScheduledReplyUndo.svelte.test.ts` is 11/11 green on this snapshot (executed). One behaviour difference, benign: a `run` that turns null now unmounts the row's controller, which cancels an open ticket, where today it was kept hidden. `refreshKey`: F5.
6. **Module graph.** Sound. Store value imports: `src/lang` and the host only. runNotices gains a static edge to the store, and the store reaches no schedule module, so no cycle. scheduleToolReport keeps its dynamic platform import. The NODE_RUN entries are unaffected.
7. **Advisor item 3: covered.**
   - One queue per workspace id (`workspaceFs.cjs:329-351`).
   - Replace, move and delete verify the expected hash and refuse 'changed' (`:533-541`, `:963-1003`).
   - The undo writes expect the observed state (`folderUndo.ts:1272-1281`, `:1377-1381`) and stop on a path changed since the pre-check (`:1184-1186`).
   - Index writes are conditional with retry on the shared Node store (`:177-225`).
   - The runner reaches the same engine through server routes guarded by `runnerWriteGuard` (`server.cjs:29-31`, `:403`). That the runner's tool writes use those routes I take as INFERRED from the guard wiring, as the plan does.
8. **Tests, mutants and copy.**
   - The table is meaningful. The NR rows T1 and T3 have true r3 failure shapes (T1 subject to F5).
   - Copy keys:
     - Plural branches exist for every count key.
     - The two removed keys have no other users. A grep found 10 files: en, the 7 locales, `scheduleToolReport.ts` and `scheduleRunChanges.test.ts`.
     - The new keys need all 8 locales through the translator (MC-058).
     - F3 is the one copy defect.

## Rebuttals from the previous round
None. This is a fresh Gate 1 after the reset; the plan files no rebuttal.

## Maintainer questions
None.

## Non-blocking improvements
- Register a `backCloseHandler` (`backHandlers.ts:185`) as the App-level peers do (`CustomSidebarConfig.svelte:45`). Benefit: the Android shell's Back closes the dialog. Cost: none to the user.

## Simpler path (advisory, MC-777)
Mechanism A already removes the structural cause the advisor named: a transient channel asked to be durable. One further simplification would remove F4's class. `reportRunChanges` could call `holdRun` at report time instead of routing a closure through runNotices' hidden-page hold and cap. The entry has no timer, so holding it while the page is hidden buys nothing. That drops `changesUnlisted`, the second cap and T3's rig change. The designer's choice; it does not block.

## Evidence
- Reads (worktree): `Agents/mc/nodes3b2.md`; `ADVISOR-S3b-2-g2.md`; `g2-s3b2-r3.md`; `g2-s3b2-r2.md` (D1-D3 grep); the plan in full; `scheduleToolReport.ts`; `runNotices.ts`; `ScheduledReplyUndo.svelte`; `folderUndoRun.svelte.ts`; `PatternDialog.svelte`; `patternFocus.ts`; `modalLayers.svelte.ts`; `ToastHost.svelte:1-250`; `TaskHost.svelte`; `App.svelte:118-157`, `:380-452`; `backHandlers.ts:60-219`; `folderUndo.ts:95-234`, `:1178-1190`, `:1266-1282`, `:1372-1384`; `workspaceFs.cjs:325-355`, `:525-545`, `:955-1008`; `scheduleModuleGraph.test.ts:1-276`; `runNotices.test.ts:495-544`; base host `:1-220`, `:440-839`, `:1040-1122`.
- Greps (COMPLETE for the stated scope unless marked):
  - `.endTask|dismissTask|postTask|openTask|reset` in non-test `src`: 5 hits.
  - `runUndoConflictSub|runUndoBusy`: 10 files.
  - `stays: true|.stays` in `src`: the r3 diff only.
  - `data-pattern-initial` in `src/lib/*.svelte`: 8 shown, PARTIAL (head limit).
- Commands:
  1. `git show 8a4d4d5ee:src/ts/toast/toastHost.svelte.ts > g1uscratch/toastHost.base.ts` (1122 lines).
  2. `robocopy <worktree> g1uscratch/cur /E /XD node_modules target .git Agents .claude src-tauri`, then `src-tauri/tests/fixtures` copied in, plus a `node_modules` junction.
  3. `node node_modules/vitest/vitest.mjs run --config g1uscratch/diag.vitest.config.ts`, focus diagnostic: plain jsdom A passed (vacuous); with `inert` reflection, A failed with `active: BODY` and B passed (`diag-focus*.txt`).
  4. `node node_modules/vitest/vitest.mjs run src/lib/Utility/tests/ScheduledReplyUndo.svelte.test.ts` in the copy: 11/11 passed (`baseline-tests2.txt`).
  5. `git status --short`: 71 lines before and after.
- Not run: `pnpm check` (Gate 1, no code under review), the full suite, mutants (nothing implemented yet).
- Incident: the hook refused a Write of the diagnostic inside `g1uscratch/cur`, because the source copy looks like a checkout. I did not retry there. The diagnostic was written under `g1uscratch/diag` with an external config instead. The first Write of this report hit a hook timeout; it was retried once.

## Artifacts (outside the repository)
- `C:/Users/yor42/AppData/Local/Temp/nodes3b2/g1-undo.md` (this file).
- `C:/Users/yor42/AppData/Local/Temp/nodes3b2/g1uscratch/`:
  - `toastHost.base.ts`;
  - `cur/` (source copy; both `node_modules` junctions removed with `cmd /c rmdir`);
  - `diag/g1uFocusDiag.svelte.test.ts`;
  - `diag.vitest.config.ts`;
  - `diag-focus.txt`, `diag-focus2..5.txt`, `baseline-tests.txt`, `baseline-tests2.txt`;
  - `probe.txt`.
- No repository writes, no git or index writes.
