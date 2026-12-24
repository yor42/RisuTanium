ASK MAINTAINER (one question, rewrite approval required by gates): replace the toast-stack notices with one persistent notice on the existing task-toast channel that opens a small dialog hosting the attended Undo panel per run, and revert `toastHost.svelte.ts` to base; on approval PROCEED WITH that mechanism.

# Senior-advisor escalation, #2609 Gate 2 after r1/r2/r3 rejects

## Summary

- Trigger: three consecutive substantive Gate 2 `[REJECT]` rounds on one feature (S2, N1, N2). Eligible. `docs/workflow/gates.md` line 100 makes this a rewrite-versus-patch weighing.
- Answer to question 1: yes. The plain toast stack is the wrong surface, and each round's fix produced the next defect. The cause is structural, not three edge cases (ROOT CAUSE).
- Answer to question 2: the smallest coherent mechanism needs **no toast host change at all**. The host already has a second channel built for durable, never-evicted, never-queued entries with an Open button and a Dismiss button: task toasts in phase `stays`. One aggregated entry there, whose Open shows a dialog that hosts the existing `FolderUndoPanel` controller per run, passes every r2 and r3 scenario by construction (MISSED INSIGHT, RECOMMENDED STRATEGY).
- Why it is an ask and not a silent proceed: it is a bounded rewrite of the notice surface (gates line 100 requires maintainer approval), it changes three things the maintainer can see (one notice for N runs, one extra tap, a list of runs inside #2609 next to the MC-15722 scope cut), and "from the notice itself" in MC-15721 has been read literally for three rounds. The question is ready below.
- Question 3: one accepted limitation rests on a premise r1 refuted (the 8-notice cap, R1 below). Three weaknesses of the toast pair disappear with the rewrite and stay with any host patch (R3, R4).
- Blocking caveat: none for the recommendation. Nothing here was implemented; the mechanism claims are source-traced plus one scratch execution against the base host.

Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/nodes3b2`, HEAD `8a4d4d5eed7b` verified (`git rev-parse HEAD`), uncommitted implementation, `git status --short` 69 lines (r3 recorded 68; I did not identify the extra line), read 2026-12-24 about 07:00 to 07:15. No repository writes, no git or index writes.

## ROOT CAUSE

Observations (source, this snapshot):

1. The plain stack is a transient channel with a hard budget: `maxVisible 3`, `stickyCap 2`, and `stickyCap` exists to "keep a place free for Undo" (`src/ts/toast/toastHost.svelte.ts:19-21`, `:37-39`). Its admission either evicts (`admit`, `:566-593`) or queues invisibly (`releaseQueue`, `:534-549`). There is no third behaviour.
2. The feature asks for the opposite on every axis: up to 8 entries (`runNotices.ts:31`) that must each outlive everything else on the page, plus a two-way choice that must appear at once, next to the entry that asked for it.
3. A toast has one action button (`ToastView.actionLabel`, `toastHost.svelte.ts:93-102`; `ToastHost.svelte:252-281`). A two-way choice therefore became two more toasts with a cross-dismiss (`scheduleToolReport.ts:250-266`).

Interpretation: with 8 durable entries and 2 to 3 slots, every admission rule fails one of the requirements. The rounds walked the three corners in order.

| Round | Rule in force | What it broke |
|---|---|---|
| r1 S2 | timed (6 s) | notice expires |
| r2 N1 | untimed but evictable | later undo toasts end it (D1, D2, D3) |
| r3 N2, E13 | non-evictable, counts toward `stickyCap`, queued | the choice queues behind other runs; warnings and errors wait behind held notices |

The r3 reviewer's options (a) to (c) are a fourth corner each: front-of-queue admission demotes visible held notices (a new operation the host does not have, with focus-return consequences in `ToastHost.svelte:121-137`), and exceeding `stickyCap` grows the stack past `maxVisible` (2 held + 2 choice = 4, and 2 more per further conflicted click). None of them removes two facts that a fourth review round can raise unaided:

- Only 2 of up to 8 held notices are visible and nothing says that others wait. A person who closes the tab after handling two loses the rest.
- The choice pair is a second, weaker implementation of `FolderUndoPanel`: it lists no conflicting files, re-runs the pre-check at the click (r2 E12), and lets both choices be clicked while the first runs (r2 advisory).

The plan's own verdict, "N1 and N2 are plumbing gaps, not structural" (`Agents/stages/2454/PLAN-S3b-2.md`, "Rewrite alternative"), is contradicted by this sequence.

## MISSED INSIGHT

The host already contains the durable surface. Nobody in three rounds looked past `postUndo`.

- Task toasts are "a second list beside the plain toasts: updated in place, never queued or evicted ... Plain admission, caps and the queue never see them" (`toastHost.svelte.ts:184-187`). Phase `stays` "never hides" (`:114`, `:774`). Each entry has `onOpen` and `onEnd('dismissed' | 'hidden')` (`:124-129`), `updateTask` changes the text in place (`:786-803`).
- The view renders an Open button with a caller-supplied label and a Close button for every non-running phase, hides the progress bar for `stays` (`src/lib/Nexus/pattern/ToastHost.svelte:189-239`, `pattern-task-toast.css:21`), and disables Open while a modal layer is open (`ToastHost.svelte:224-225`).
- Existing tests already pin the two properties that N1 and E13 were about: "a stays phase never hides" and "task entries do not count toward the plain maxVisible and plain admission is unchanged" (`src/ts/toast/toastHost.task.svelte.test.ts:127`, `:268`).
- The only production caller is the task presenter (`src/lib/Nexus/pattern/taskToastPresenter.ts:67`). Nothing else reads `host.tasks` besides the view (grep of `src`, non-test: `ToastHost.svelte`, `TaskHost.svelte` via the presenter, `alertTask.svelte.ts`, the host). No quit guard or badge counts task entries.

The conflict choice also already exists as a mountable unit. `ScheduledReplyUndo.svelte:19`, `:56-61`, `:75` drives `createFolderUndoController` with `{ kind: 'reply', run }` for a scheduled run id and renders `FolderUndoPanel`, which shows the conflict rows and Restore anyway / Skip changed files / Cancel together (`FolderUndoPanel.svelte:35-56`). A failed run has the same kind of run id (`schedRunId`, `scheduleToolReport.ts:143`, `:200`). What a failed run lacks is only a place to mount that unit, because it has no reply turn. A dialog opened from the notice is that place.

Executed check (scratch only, base host `8a4d4d5ee` copied out with `git show`): `C:/Users/yor42/AppData/Local/Temp/nodes3b2/advscratch/mini/src/ts/toast/advdiag.svelte.test.ts`, `node node_modules/vitest/vitest.mjs run --config vitest.config.mjs`, 5 passed / 5 (log `advscratch/advdiag.txt`):

- one `stays` task entry, then 8 undo toasts: the entry is still shown, plain stack at 3 (D1, D2 shape);
- with the entry shown, an error and a warning show at once, queued 0 (E13 shape);
- `updateTask` keeps one entry under the same id with the new count;
- Open calls `onOpen` and keeps the entry; Dismiss calls `onEnd('dismissed')` once and removes it;
- limitation probe: two newer task toasts collapse the entry behind "+1"; it stays present and shows again on expand.

This proves the channel's behaviour on the unmodified host. It does not prove the dialog or the store, which do not exist yet.

## RECOMMENDED STRATEGY

Decision: ASK MAINTAINER with the question below. On option 1, PROCEED WITH mechanism A. Per gates line 100 a rewrite then takes a fresh Gate 1 with the reject streak reset; the plan can be short because the rewrite is bounded to the notice surface, and the designer revises under this direction (gates line 94).

### The question (AskUserQuestion-ready)

Header: `Run Undo`

Question: "On Node, three review rounds failed on showing a failed scheduled run's Undo as toasts: the toast stack shows 2 or 3 at a time, so notices were evicted, then queued out of sight. How should the page offer Undo for those runs?"

1. **One notice, opens a list (Recommended)**: "One notice that stays, for example '3 scheduled runs changed files', with a Review button. It opens a small dialog listing those runs. Each run has Undo; when files changed after the run it shows those files with Restore anyway / Skip changed files, the same panel as in a chat. Closing the notice ends Undo for every run it lists. Other toasts are unaffected and the shared toast code goes back to what it was. The dialog lists only runs this page was told about, not the folder's history (#2823 stays as planned)."
2. **Keep toasts, change the toast host**: "One toast per run with the choice on the stack. Needs new rules in the app-wide toast host. Two notices show at a time with no count of those waiting, warnings and errors may wait behind them, and another review round is likely."
3. **Not in this ticket, build later**: "#2609 ships a notice that says the run changed files, with no Undo. Undo for failed runs arrives with the Recent folder changes list (#2823). This sets MC-14827's Undo aside on Node until then."
4. **Never / not wanted**: "Failed runs on Node only report what they changed. No Undo for them, now or in #2823."

Not offered, to stay within four options: one task-area notice per run (same dialog, one row). It keeps "closing a notice ends Undo for that run only" but puts up to 8 entries in the task area and pushes real background tasks behind "+N". The maintainer can name it under Other.

Record on answer: a new entry in `Agents/mc/nodes3b2.md` (next free ID in the block, MC-15723), `Kind: product ruling` for options 1, 2 and 4, `Kind: scope cut` naming #2823 for option 3. For option 1 it amends two sentences of MC-15721: "the notice" becomes one notice for all held runs, and "a closed notice ends Undo for that run" becomes "for every run it lists".

### Mechanism A (option 1), direction only

Revert:

- `src/ts/toast/toastHost.svelte.ts` to base, all 7 hunks. Acceptance: `git diff 8a4d4d5ee --stat -- src/ts/toast src/lib/Nexus/pattern` is empty.
- Delete `src/ts/toast/toastHost.stays.svelte.test.ts` (131 lines).
- In `src/ts/process/utility/schedules/scheduleToolReport.ts`: remove `undoRunFromToast`, `offerConflictChoice`, the choice type and the three `stays` posts (about 60 lines, `:205-266` and `:301-313`), with the now unused toast-undo imports. Keep `reportRunChanges`' contract (a closure or null) and its two plain-warning branches (`:292-300`) unchanged.
- Copy keys `runUndoConflictSub` and `runUndoBusy` lose their only users (grep: `scheduleToolReport.ts:221`, `:264` and tests). Remove them in en and the 7 locales unless the row reuses the busy line.

Add:

1. A held-runs store, a rune module beside `runNotices.ts`. It keeps the runs this page was told about (workspace scope, run id, assistant id, name, headline), deduplicated by run id and bounded, plus an `open` flag. It owns exactly one task-toast entry: first run posts it in phase `stays`, later changes update the count in place, an empty list ends it, Open sets `open`, and a dismissal clears the list and closes the dialog. Static imports: the toast host and the language only, so the `runNotices` graph stays clear of the runner and the undo engine.
2. `reportRunChanges`' third branch returns a closure that adds the run to that store instead of posting an undo toast. `runNotices.ts` keeps its seam (`changesOf`, hold while hidden, post once); only its header comment changes.
3. A row unit extracted from `ScheduledReplyUndo.svelte`: everything keyed by assistant id and run id (the `scheduledReplyControl` read, the Undo button, the controller, `FolderUndoPanel`). `ScheduledReplyUndo` becomes the wrapper that derives the run from a turn. Its 11 existing test rows must pass unchanged.
4. A dialog in `src/lib/Utility` on `PatternDialog` (`role="dialog"`, cancel-safe), one row unit per held run, mounted lazily from `App.svelte` with the existing `lazySurface` pattern (`App.svelte:123-153`) while the store's `open` is set. Closing the dialog destroys the rows, which releases any open pre-check ticket (`folderUndoRun.svelte.ts:132-138`, `:322-325`).
5. Row lifetime: a run leaves the list when its control no longer reads `undo` (undone, or copies gone), and its result line stays readable until the dialog closes. A run with skipped files still reads `undo` and stays. This needs no rule beyond `scheduledReplyControl`.
6. Copy through the ui-copy skill and the translator: a count-aware notice title, the Open label, a dialog title. The per-row headline reuses `runChangedFiles` / `runMayHaveChanged`.

Why it holds where the toasts did not:

- Durable: the entry is outside plain admission, so no toast can end, hide or delay it, and it delays no toast.
- The choice: `FolderUndoPanel` shows both choices and the conflicting files in the clicked row, at the moment of the click, whatever the other rows are.
- Fewer rules, not more: one flight at a time (`folderUndoRun.svelte.ts:141`, `:255`) removes the concurrent pair; the choice is bound to the ticket of the pre-check the person saw (`:266`), which removes the E12 difference; the busy rule is the existing disabled button (`folderUndoBlocked`, `:52-63`).
- While the dialog is open the toast stack is paused and inert (`ToastHost.svelte:24`, `:166`), so the notice cannot be re-entered.

Size, estimated and not measured: 1 file reverted, 1 deleted, about 4 new source and 3 new test files, about 6 modified plus 8 locale files. Roughly 300 lines leave (host diff, stays test, toast-undo code, the MC-15721 block of `scheduleRunChanges.test.ts:216-321`) and roughly 450 to 600 arrive, most of it tests.

### Tests that pin it

Each earlier finding becomes a row. Red-before-green is shown by the named mutant, because the store and dialog are new.

| Row | Scenario | Asserts | Mutant that must fail it |
|---|---|---|---|
| A1 (r2 D1) | 8 runs held on the real host | one task entry, phase `stays`, title counts 8, store lists 8 in order | post one entry per run |
| A2 (r2 D2) | 3 held, then ordinary undo toasts on a full stack | entry and list unchanged | none needed; compatibility guard |
| A3 (r3 E13, W) | 8 held, then `error` and `warning` | both visible at once, queued 0 | none needed; compatibility guard, plus the empty host diff |
| A4 (r3 N2 X0, X1, X2, X7) | dialog with 1, 2, 3 and 8 rows; Undo on row 1 meets a conflict | Restore anyway and Skip both present in row 1 at once with its conflict rows; other rows keep their Undo | settle or remove the row at the click |
| A5 (r2 D3) | choose each way | the undo runs with that choice on the pre-check's ticket; result line in the row; other rows untouched; count drops; last run ends the entry | drop the count update |
| A6 | Close on the notice; Close on the dialog | notice close clears the list and never re-posts; dialog close cancels open tickets and keeps the notice | skip the clear; skip the destroy |
| A7 (r2 E11) | a reply runs in the same assistant | row Undo disabled, nothing removed | force the button enabled |
| A8 | module graph | store and `scheduleToolReport` reach no undo engine, consent or component statically; App's eager graph lacks the dialog | static import of the dialog |
| A9 | `ScheduledReplyUndo.svelte.test.ts` | 11 rows unchanged and green | compatibility guard |

Component rows that assert rendered markup follow the existing `ScheduledReplyUndo` test setup. E14 has no object after the revert.

### If the maintainer picks option 2 (host patch)

Least-bad shape, with its cost stated: the clicked notice keeps its slot and carries both choices itself (a second action on the toast view), and `stays` entries get their own visible cap that does not consume `stickyCap`. That touches the host, the view and their tests, still shows 2 of 8 with no count, keeps R3 and R4 below, and should be budgeted for at least one more Gate 2 round. I do not recommend it.

## NEXT INVESTIGATION

1. Held-list bound. Observation needed: can more failed tools runs with journal entries reach one page than the bound? Traced: the Node outbox holds up to 256 records (`server/node/scheduleOutbox.cjs:26`), and `holdChange` drops the oldest above 8 even on a visible page inside the 400 ms / 2 s flush window (`runNotices.ts:27-31`, `:175-184`).
   - If the journal's own eviction (R-3) guarantees fewer than N runs can still be `available`: set the bound to N and say so in the plan.
   - If not derivable: keep 8 and record it as a PR-body known limitation with its true consequence (R1).
2. Task-area crowding. Executed: two newer task toasts collapse the notice behind "+1".
   - If the designer judges that acceptable (it stays reachable and counted): one PR-body line.
   - If not: it is a view question for the maintainer, not a host change in this ticket.
3. Undo from the page while the server runner works in the same assistant folder. Observation needed: which guard stops or bounds a page-side undo when a scheduled run is mid-write. Traced only this far: `folderUndoBlocked` reads the page's own conversation (`folderUndoRun.svelte.ts:56-62`), and `withFolderLock` is an in-memory map of the calling context (`folderUndo.ts:107`, `:149-156`); the journal has a "pending entry of another page" rule (`folderUndo.ts:199`).
   - If an earlier gate already accepted this with evidence: cite it, no work.
   - If not: one targeted `investigator` question before Gate 1 of the rewrite. It applies equally to the current diff and to `ScheduledReplyUndo`.

## DO NOT

- Do not write a fourth host patch before the maintainer answers. Reason: gates line 100 ("do not patch indefinitely ... without revisiting the shared cause or asking the maintainer"), and each of (a) to (c) adds an admission rule to a host every screen uses.
- Do not keep the `stays` option "in case". Reason: with mechanism A it has no caller, and its mutant M2 (E14) is already unpinned.
- Do not persist the held list (session storage, database). Reason: a new persisted kind is a critical contract, and #2823 is the durable answer, deriving from the journal.
- Do not read the journal to build the dialog's list. Reason: that is the deferred #2823 list (MC-15722 binds #2609). The dialog lists only runs this page was notified of.
- Do not present mechanism A to Gate 2 as satisfying MC-15721 unamended. Reason: three rounds read the ruling literally; the amended entry must exist first.
- Do not cite MC-15722 against the dialog in review once the amendment is recorded. Reason: it is a scope cut about the settings list, and the amendment is the later ruling.

## Other risks in the current diff (question 3)

- **R1, accepted limitation on a refuted premise.** The plan accepts "at most 8 held ... Undo stays in the assistant's panel" (`PLAN-S3b-2.md`, r3 limitations). r1 S2(c) established that no such panel exists on Node. A ninth run's changes are dropped with no notice at all, which leaves MC-14827 ("reports what it changed") unmet for that run. No round filed this as a finding. It needs a new disposition under any option (NEXT INVESTIGATION 1).
- **R2, page lifetime.** Every held notice lives in page memory; a reload ends Undo for all of them. MC-15721 accepts this for a closed notice and r2 for a page killed while hidden; a reload is the common case on a browser page. Proportionate under the brief (no data lost, journal entries remain), but the PR body should say it in those words.
- **R3, blind choice (current diff and option 2 only).** The Restore anyway toast names no file (r2 E10 fixed the wording, not the absence). The attended panel lists them.
- **R4, weaker semantics (current diff and option 2 only).** The choice applies to conflicts at click time, possibly days later, and the pair can run concurrently and append duplicate `mark` entries (r2 E12, r2 advisory; reasoning in r2, not executed by anyone).

## UNCERTAINTY

- "From the notice itself" may already cover a dialog the notice opens. I treat it as needing the amendment because the one-notice-for-N and close-ends-all consequences are new either way. UNCERTAIN, the maintainer's reading decides.
- The row extraction is judged small from reading `ScheduledReplyUndo.svelte` (77 lines); not attempted.
- The size figures are estimates.
- The App-level lazy mount follows an existing pattern, but `App.svelte` is a shared file: the session must check ownership with lane A before the edit.
- NEXT INVESTIGATION 3 is untraced beyond the three citations given.

## Evidence

- Read in the worktree: `Agents/mc/nodes3b2.md`; `Agents/stages/2454/g2-s3b2-r2.md`, `g2-s3b2-r3.md`; `PLAN-S3b-2.md` (greps and lines 205-216); `scheduleToolReport.ts`, `runNotices.ts`, `ScheduledReplyUndo.svelte`, `FolderUndoPanel.svelte`, `folderUndoRun.svelte.ts` whole; `toastHost.svelte.ts` 1-215, 500-850; `ToastHost.svelte` 100-310; `taskToastPresenter.ts`; `docs/workflow/gates.md` lines 21, 94, 100, 242; `git diff` of the host and `UtilityScreen.svelte`. Also `R2-report.md`, `R3-report.md` in the scratch folder.
- Not read: g2 r1 in full, the Gate 1 reports, the server and `mcp` parts of the diff beyond two greps. Enumerations above are PARTIAL to that scope.
- Commands: `git rev-parse HEAD`; `git status --short` (69 lines); `git diff --quiet 8a4d4d5ee -- src/lib/Nexus/pattern src/App.svelte` (unchanged); the scratch vitest run above (5 passed). The scratch `node_modules` junction was removed with `cmd /c rmdir`.
