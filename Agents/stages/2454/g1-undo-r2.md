[REJECT]

# Gate 1 round 2 (delta) of PLAN-S3b-2-undo.md, #2609 S3b-2 held-runs notice (MC-15723), opus-reviewer

## Summary

The r1 dispositions close F1, F2, F4 and F5 against source. I checked F1 and F3 by execution under the async scheduler the app ships.

One new SUBSTANTIVE finding comes from the F3 disposition itself:
- **G1**: the plan reuses `runsChangedEnds` ("Closing this ends Undo for those runs.") under the dialog's heading, next to the dialog's own Close button. Closing the dialog does not end Undo; only closing the notice does (`closeHeldRuns` removes settled runs only). The sentence states a consequence the adjacent action does not have.
- The fix is one line in the plan.

Four EDITORIAL findings follow:
- **G2**: `returnFocus` has no "fallback". The F1 disposition depends on one.
- **G3**: putting the F1 focus return in the store breaks T12 and the Imports invariant.
- **G4**: the carrier's new return value and doc comment are unstated. No test pins that Undo runs bypass runNotices' cap.
- **G5**: the post-time announcement is lost when the entry posts on a hidden page (F4 path). This is narrow and recoverable.

No Maintainer question. No new-risk hold. Round count: the streak reset at r1, so this is the 2nd consecutive substantive reject. Per gates, reconsider the mechanism at the second reject. The mechanism is sound (see Simpler path), and G1 is a copy line, not a mechanism defect.

Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/nodes3b2`, HEAD `8a4d4d5ee` plus the uncommitted r3 implementation. The undo-plan implementation does not exist yet (no `heldRunChanges.svelte.ts`). `git status --short` gave 72 lines before and after my runs. Svelte 5.61.1 and vitest 4.1.12, resolved through the main `node_modules` junction. Read and run 2026-12-24, about 07:45 to 08:05.

## Findings

### G1. SUBSTANTIVE. The dialog's consequence line says closing ends Undo, but the dialog's Close does not
- Classification: defect. Follow-up: fix-in-this-PR. Plan-level: yes, "Gate 1 r1 dispositions", row F3.
- Governing contract:
  - MC-15723: closing the **notice** ends Undo for every run it lists.
  - Plan step 2 `closeHeldRuns`: closing the dialog removes settled runs only; unsettled runs stay listed with Undo.
  - ui-copy review questions 4 and 10: "Does the full message agree with adjacent text and the action available now?" ui-copy step 4 treats a lost or wrong consequence as blocking.
- Input: the F3 disposition puts `runsChangedEnds(count)`, "Closing this ends Undo for that run / for those runs.", "under its heading" in the dialog. The dialog then shows rows with Undo and a Close button (`uiCommon.close`).
- Expected: copy inside the dialog describes the dialog's actions truthfully.
- Predicted: a reader takes "Closing this" to mean the dialog they are in. The statement is false for that action: runs still read 'undo' after close, and the notice's Review reopens them (F2's own T9 asserts "the run stays listed").
- Two harms:
  - A user who closes the dialog believes Undo is gone, so they don't return to it.
  - The sentence also blurs the one distinction MC-15723 asks the person to understand: dialog Close keeps Undo, notice Close ends it.
- Affected scope: the dialog text and its test only. The notice-side announcement ("3 scheduled runs changed files. Closing this ends Undo for those runs.", announced with the notice) is accurate. There, "this" is the notice.
- Correction, the designer's choice:
  - (a) drop the dialog sentence. F3's closure is already met by the announcement, and r1 accepted "or the dialog text" as an alternative, not a requirement.
  - (b) give the dialog its own key that names the notice, e.g. "Closing the notice ends Undo for these runs." with plural branches, through the translator (MC-058).
- Closure condition: the plan names the dialog string. Its English text describes the notice's close, not the dialog's, or no consequence line is in the dialog. The F3 test asserts the polite region carries `runsChangedEnds(count)`, and the dialog assertion matches the chosen option.

### G2. EDITORIAL. The F1 disposition relies on a fallback that `returnFocus` does not apply
- The disposition says: "focus goes to the fallback `returnFocus` already applies to a disconnected target; the coder names it in the report and the test asserts it."
- In fact, `returnFocus` (`src/lib/Nexus/pattern/patternFocus.ts:154-158`) returns `false` for a missing, disconnected or `[inert]`-contained trigger and moves nothing. It has no fallback.
- When the last run ends, `closeHeldRuns` calls `endTask`, so Review is removed. The dialog's focused control is unmounted, and focus ends on `document.body`.
  - Executed (test D below): `returnFocus` answered `false`, `openBtn.isConnected === false`, `document.activeElement === document.body`.
  - `TaskHost.svelte:41-58` and `PatternDialog.svelte:101-108` leave focus on body the same way when their opener is gone. The outcome is consistent with the repository.
- Correction: say it plainly. "returnFocus returns false for a removed Review; focus stays on `document.body`, as in TaskHost; T9b asserts `document.activeElement === document.body` and `returnFocus` answering false." No new fallback is asked for; the brief rules out tighter hardening.
- The same body outcome covers the case where two newer task toasts collapse the notice behind "+N" while the dialog is open (`layoutTasks`; the `{#if task.shown}` block removes Review). Name it in the same sentence.

### G3. EDITORIAL. "The App block (or the store)" for the focus return: the store option breaks T12 and the Imports invariant
- The store variant would add static value imports of `svelte` (`tick`) and `src/lib/Nexus/pattern/patternFocus` (`returnFocus`, which brings `modalLayers.svelte`).
- Plan step 2 fixes the store's static value imports to "src/lang and toastHost only". T12 asserts "store value imports exactly lang and toast host", and M11 relies on the same closure check.
- Correction:
  - Choose the App block, as an `$effect` on `heldRuns.open` with TaskHost's `wasShown`/once shape. The store keeps `trigger` (the opener) and its imports.
  - Or, if the store is chosen, amend step 2, Invariants/Imports and T12 to allow exactly those two imports.
- Either way, one ordering rule matters: the opener must be read before `closeHeldRuns` clears it (the store's `onEnd` and `closeHeldRuns` reset state).

### G4. EDITORIAL. The F4 carrier change needs its contract stated and one pin
- The F4 disposition moves the 'available' branch to a report-time `holdRun` (dynamic import of the store). The plan does not say what `reportRunChanges` then returns. Step 1 still reads "keeps its contract (a closure or null)".
- Correction:
  - State that the 'available' branch awaits the import, calls `holdRun`, and returns `null`. The two warning branches still return closures through runNotices' 8-cap and hidden hold.
  - Update the doc comments that become false: `reportRunChanges` ("Posting is the caller's, so a hidden page holds it", `scheduleToolReport.ts:268-273`) and runNotices' header ("held as posting closures … a dropped notice's Undo is gone with it", `runNotices.ts:21-24`).
- Test pin: T1 calls `reportRunChanges` directly and has to call any closure it gets back, or r3 shows nothing to fail on. A mutant that returns `() => holdRun(...)` instead of calling it would then still pass T1, though it puts Undo runs back under the 8-cap, the r3 drop-the-oldest shape.
  - Add to T1 (or T4) an assertion that the 'available' branch returns `null` and has already listed the run.
  - Or drive at least 9 failed outcomes through `installRunNotices` with the real carrier and assert all are listed.
- T3 and M4b are gone. Without such a pin, nothing guards the bypass.

### G5. EDITORIAL (or a known-limitation line). A notice posted while the page is hidden announces into an unheard region
- Source facts:
  - On Node, outcome events reach `runNotices.take` from the intake and the notice drain. Their passes start only on a visible page (`scheduledRunBoot.ts:229-241`; `scheduleNoticeViewer.ts:138-153` drops a poll answered after hiding).
  - `reportRunChanges` then awaits up to two server reads (`runJournalCounts`, `replyUndoState`), so a hide in that window posts the entry while hidden.
  - The runner page does not emit outcomes locally (`scheduledRunBoot.ts:376-380`: `notify` goes to the server's notices, `outcomes` is a no-op), so the runner tab is not affected.
- The host side is correct (base `toastHost.svelte.ts`):
  - A `stays` entry gets `remaining: null` (`:761`), so nothing expires while hidden.
  - `postTask` publishes at once (`:754-771`).
  - `flushAnnouncements` holds only while suspended (`:403-406`), not while hidden. The polite text is written and then cleared after `ANNOUNCEMENT_CLEAR_MS` = 10 s (`:35`, `:361-371`).
- Consequence: in that window a screen-reader user never hears the post-time "Closing this ends Undo" line. The old closure route posted it on visibility. The visual notice, its group name (the title), the next count update's announcement and the dialog all remain, so nothing is lost but the one announcement.
- Correction, any one:
  - (a) a one-line known limitation;
  - (b) the store posts without `announce` when `document.visibilityState === 'hidden'` and announces once on the next `visibilitychange` to visible (about 6 lines, no host change).
- It does not block.

## Disposition check (r1 findings)

| r1 | Disposition | Verdict | Evidence |
|---|---|---|---|
| F1 focus return | No `trigger`; `tick().then(returnFocus(opener))` once; h2 `tabindex="-1"` + `data-pattern-initial`; T9b with inert reflection; M15 | **CLOSED**, wording fixes G2/G3 | Executed (tests C, D, E). Under the shipped async scheduler `tick()` resolves on rAF/setTimeout (`node_modules/svelte/src/internal/client/runtime.js`, `tick`), after the microtask flush that tears down PatternDialog (`unregister()` → `holdModalLayer` release → ToastHost `pauseWhile` → `inert` removed, `ToastHost.svelte:24`, `:166`). C: stack `inert` while open, initial focus on the h2, after close `returnFocus` true and `activeElement` = Review. E (M15 shape): focus not on Review, so M15 is killable when inert is reflected. A pending tick-return after a quick reopen is refused by `returnFocus`'s `[inert]` check (`patternFocus.ts:155`), so "once" cannot steal focus from a reopened dialog. |
| F2 busy close | `cancelSafe` always true, Close always enabled; T9 rewritten; M9 inverted | **CLOSED** | `folderUndoRun.svelte.ts`. Mid pre-check: `destroy()` sets `destroyed` (`:322-325`); a 'choose' answer cancels its own ticket (`:162-166`); `flight` clears in `finally` (`:176-178`). Mid execution: `dropPanel` skips an executing panel (`:135`); `choose` completes and its `finally` writes controller-local state and calls `onChange` (`:295-305`), with no throw path. The run stays listed: only `oncontrol` settles, and the destroyed row's control effect no longer runs. A pre-check whose answer is not 'choose' finishes the undo after the close (`:170-171`), as on the attended surfaces; the row then re-reads at the next open and settles. T9's "cancelFolderUndo called once, when it returns" holds only for a 'choose' answer, so the fixture must arrange a conflict. Reopening while an execution is in flight shows rows with Undo disabled by the global `flight` (`ScheduledReplyUndo.svelte:70`, moved unchanged); benign. |
| F3 consequence | Announce title + line at post and on each update; dialog states `runsChangedEnds` | **Announce: CLOSED. Dialog line: G1** | Base host: `postTask` → `queueTaskAnnouncement` → `publishTasks` → `flushAnnouncements` (`:754-771`, `:698-703`); `updateTask` queues and flushes on both branches (`:773-790`). The live regions sit outside the inert stack (`ToastHost.svelte:309-311`). Executed (test F): after `postTask` with the composed announce, `[data-part="toast-live-polite"]` contains "Closing this ends Undo". Hidden-page caveat: G5. |
| F4 cap interplay | Report-time `holdRun`; runNotices keeps 8-cap/hold for the warning branches only; `changesUnlisted`, T3 change and M4b dropped | **CLOSED**, contract and pin wording in G4 | Brief question 1, does `reportRunChanges` run on a hidden page: yes, in a narrow window (G5). Question 2, does the entry behave when posted hidden: yes, no timer, no expiry, no admission. Only the one announcement is at risk (G5). Loses nothing: Undo runs no longer pass the 8-cap's `shift()` (`runNotices.ts:175-184`); the store's own 20 bound and `unlisted` remain. |
| F5 wording | T1 via carrier and reset; T12 "component"; row without `refreshKey` | **CLOSED** | Without `refreshKey` the row's control effect reads only `run`, `assistantId` and `epoch` (`ScheduledReplyUndo.svelte:30-50`). An unchanged `run` string from the parent's derived does not re-run it. |
| F6 theme | Coder confirms `popupsCriticalClosure.test.ts` | Noted, unchanged | Not re-run (no implementation). |

## No new defect against MC-15723 or the base host (besides G1)
- Host: none of the dispositions touch `src/ts/toast` or `src/lib/Nexus/pattern`. The `git diff 8a4d4d5ee --stat` over those paths and `src/App.svelte` today shows only the r3 `toastHost.svelte.ts` change, which step 1 reverts.
- MC-15723 "closing the notice ends Undo for every run it lists" is unchanged: `dismissTask` calls `onEnd('dismissed')` (`:804-812`), and `onEnd` clears runs.
- The notice's Close is unreachable while the dialog is open (stack inert), so `onEnd` cannot race `closeHeldRuns`.
- F2's always-enabled Close does not weaken MC-15723: dialog Close was never meant to end Undo.

## Rebuttals from the previous round
None filed. The plan ACCEPTED all of r1's findings, and I checked each disposition above.

## Maintainer questions
None.

## Non-blocking improvements
- r1's `backCloseHandler` suggestion still stands, and nothing ruled on it. Benefit: Android Back closes the dialog. User cost: none.
- With an `aria-modal` dialog open, some screen readers do not voice live regions outside it. A run that arrives while the dialog is open updates the count announcement, but the person may hear nothing until the dialog closes. Advisory only.

## Simpler path (advisory, MC-777)
After the second consecutive reject I reconsidered the mechanism. None found. Mechanism A plus the F4 simplification is already the smallest shape:
- one store;
- one task entry on the base host;
- a lazy dialog of moved rows.

G1 to G5 are wording, one string and one pin. None comes from the subsystem's structure. One step simpler is G1 option (a): drop the dialog's consequence line, since the announcement already carries it.

## Evidence

**Reads** (worktree unless noted):
- `Agents/mc/nodes3b2.md` (MC-15723, :18-20)
- `Agents/stages/2454/PLAN-S3b-2-undo.md` (full)
- `Agents/stages/2454/g1-undo-r1.md` (full)
- `src/lib/Nexus/pattern/TaskHost.svelte` (full)
- `src/lib/Nexus/pattern/PatternDialog.svelte` (full)
- `src/lib/Nexus/pattern/patternFocus.ts:120-223`
- `src/lib/Nexus/pattern/ToastHost.svelte` (full)
- base `src/ts/toast/toastHost.svelte.ts` (`git show 8a4d4d5ee:…`; :95-134, :340-430, :590-850)
- `src/lib/Utility/folderUndoRun.svelte.ts` (full)
- `src/lib/Utility/ScheduledReplyUndo.svelte` (full)
- `src/ts/process/utility/schedules/runNotices.ts` (full)
- `src/ts/process/utility/schedules/scheduleToolReport.ts:140-314`
- `scheduleNoticeViewer.ts:25-174`, `scheduledRunBoot.ts:36-65`, `:215-250`, `:372-382`
- `src/App.svelte:120-133` (plus grep of :2-449)
- `ManagerVoicesDialog.svelte:237` (grep)
- `node_modules/svelte` 5.61.1, `tick` in `src/internal/client/runtime.js`
- `vitest.config.ts` (async scheduler on)
- `.claude/skills/ui-copy/SKILL.md:10-80`; `docs/workflow/ui-copy.md:28`, `:38`

**Greps:**
- `reportRunChanges|changesOf|installRunNotices|runNotices` in tracked non-test `src`: 4 hits. `scheduleToolReport.ts` is untracked and was read directly.
- Outcome emit and visibility sites in `schedules/*.ts`: COMPLETE for that folder.

**Commands:**
1. `git show 8a4d4d5ee:src/ts/toast/toastHost.svelte.ts > g1u2scratch/toastHost.base.ts`
2. Built a scratch mirror:
   - `robocopy <worktree>/src` and `/patches` into `g1u2scratch/mirror`;
   - copied `vitest.config.ts`, `vitest.setup.ts`, `vite.config.ts`, `tsconfig.json`, `tsconfig.node.json`, `package.json`;
   - added a `node_modules` junction to `C:\Projects\RisuAI\node_modules`.
3. Ran the diagnostic: `node node_modules/vitest/vitest.mjs run --config g1u2scratch/mirror/diag.vitest.config.ts` (`cacheDir` set to scratch). Exit 0, `Tests 4 passed (4)` (`diag-run1.txt`). The diagnostic `diag/g1u2Focus.svelte.test.ts` uses jsdom, browser-style `inert` reflection installed before any mount, the real `createToastHost`, `ToastHost.svelte` and `PatternDialog.svelte`, and a store-like close with no `flushSync`:
   - C: runs remain; no trigger; `tick().then(returnFocus)` gives `activeElement` = Review, and the stack was `inert` while open (non-vacuous).
   - D: `endTask` in the close; `returnFocus` false; focus on `document.body`.
   - E: M15 shape; focus not on Review.
   - F: post announce composed of title + line reaches the polite region.
4. Removed the junction with `cmd /c rmdir`. `C:\Projects\RisuAI\node_modules\svelte\package.json` still present.
5. `git status --short` in the worktree: 72 lines before and after. No recent writes under `C:/Projects/RisuAI/node_modules/.vite`.

**Execution versus reasoning:**
- Executed: F1 (C, D, E) and F3's announcement (F).
- Reasoning from source: F2, F4, F5, G1, G4, G5.

**Not run:** `pnpm check`, the suite and mutants. At Gate 1 nothing is implemented yet.

## Artifacts (outside the repository)
- `C:/Users/yor42/AppData/Local/Temp/nodes3b2/g1-undo-r2.md` (this file)
- `C:/Users/yor42/AppData/Local/Temp/nodes3b2/g1u2scratch/`:
  - `toastHost.base.ts`
  - `diag/g1u2Focus.svelte.test.ts`
  - `mirror/` (source mirror plus `diag.vitest.config.ts`; junction removed)
  - `vitecache/`
  - `diag-run1.txt`
- No repository writes, no git or index writes.
