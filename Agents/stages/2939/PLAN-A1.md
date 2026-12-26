STATUS: PLAN READY

# Amendment A1 to the plan of #2939: a workspace question waits for a running reply

Code `0e7664f82`. Short paths as in PLAN.md; `uc` = `src/ts/process/utility/utilityConversation.svelte.ts`, `sr` = `src/ts/process/utility/schedules/scheduledRun.ts`. Where A1 and PLAN.md differ, A1 wins.

## Summary
- If a pass would ask about a workspace while any reply runs or is being prepared on this page, the whole pass waits, as for a conversation row. Silent merges do not wait.
- Three source files change by a few lines. No file on the LIMITS list, no format change, no new string.
- I built it in a scratch copy. A real reply with real tool steps fails on `0e7664f82` with the live check's message and completes with the change, in Hybrid and in plain Utility.
- No product question is open. One reading of the ruling needs a nod (Open items).

## Requirements
- Q1. No workspace row (file or settings) is asked while a reply runs on this page. The page is not parked and saves nothing until the reply has ended or was stopped.
- Q2. A pass without a workspace row behaves as today, also during a reply: silent merges apply at once, and character, settings and conversation rows are asked as now.
- Q3. After the wait everything is decided again from the current data.

## Decisions
**1. Which runs count: every one on this page.** The stop reads only the page's park (`uc:804`) at each tool step (`uc:2253`, `:2264`, `:2279`), whatever the conversation or mode.

| Case | Counts | Why |
|---|---|---|
| Hybrid or plain Utility reply, any conversation | yes | Same stop; seen in both modes |
| Compact now | yes | It is in the run registry (`uc:2779`). A park would not stop it, and it is short |
| Scheduled run on this page | yes | A park makes it `not-saved` before its reply is stored (`sr:904`) |
| Send being prepared, its cost or delete-oldest question included | yes | A park refuses it (`uc:1851`). Between `preparing` and the run's start nothing is awaited |
| Stopped (aborted) run that has not finished | **no** | A park cannot harm it, and the tool gate stops its further calls. A provider that ignores Stop would otherwise hold the question and all saves. Conversation rows do wait for it, because its last turn changes the version asked about; workspace rows have no such tie |

**2. Mechanism**
- `ConversationFastForwardHost` gains `replying(): boolean`. `ConversationHostModules` gains `replyRunningHere()`. `loadRealHost` in `index.ts` answers it with `liveUtilityConversationIds().length > 0 || utilityConversation.preparing`; both are exported today. If the conversation modules failed to load there is no seam and also no reply, so the page asks at once.
- `prepare.ts`: when `mergeWorkspaces` returns `conflict` and `replying()` is true, the result's `waits` carries `replies: true` (new optional field of `WaitOn`), and `waitsOrNull` counts it.
- `index.ts`: `waitBlocked` also blocks on `waits.replies` while `replying()`. Nothing else changes: `run` already handles `waits` before `conflict` (`:360`, `:380`), and `settledWhen` and the status line serve as they are.
- **Mixed pass.** It waits as a whole. Rows of all kinds then come in one dialog, and its silent parts apply with it, because a pass adopts one peer tree or nothing. So "at once" holds only while no workspace row is pending.
- **Character, settings or conversation rows alone: unchanged.** Waiting for them would be one condition, but it would change accepted behaviour without a ruling. They still stop a running reply at its next tool step (Open items).
- A page that cannot ask still parks at once.

**3. Deadlock, display, answers**
- **No counted period awaits a commit.** The callers of `saveAndWait` are plugin import, `scheduleIntake.ts:551` (not inside a run) and `sr:917`, which comes after `run.end()` (`:914`). The other users of the commit callbacks are Studio, put-back, clean-up, restore, boot and the hidden-reply hold, which registers a callback and does not wait. No file under `process/mcp` or `process/request` imports one (search by import). A reply stores its turn in memory, in the same synchronous stretch in which its run ends, so the wait cannot end before it.
- **"Allow this tool call" left open:** the wait lasts as long, without a cap. After 30 seconds the existing line appears ("Another tab changed what this tab shows. It will appear when the reply that is being sent has finished."). Answering or Stop ends the wait within about a second. It fits, so no new string.
- **Back-to-back runs:** each prolongs the wait only if one is live at every check (1 s) and at the next pass.
- **While the dialog is open no run can start:** the page is parked, and `uc:1451`, `:1851`, `:2747` and `sr:407`, `:591` refuse.
- **After Apply** a send can start before the next pass (up to 0.5 s, `saveLoop.ts:3246`). Answers that still match are applied at once, also during that reply. If the peer changed a row's file meanwhile, only that row is asked again, after the reply; the other answers stay in `resolution`.

**4. What the merge sees after the wait.** This page's list with every write of the reply, and the newest peer tree, over the unchanged base. More rows are possible (the reply also changed a file the peer changed), and so are fewer (both now equal). Fingerprints are taken only then, so the reply cannot outdate the question.

**5. Changes to PLAN.md**

| Item | New text |
|---|---|
| Kept rule MC-16349; A9 | A running reply delays no silent merge. A workspace question waits until no reply runs, and holds everything the reply wrote |
| R1 | Also during the wait this page's changes are only in memory, conversations and characters included |
| R3 | Applies to silent merges, and to a reply started after Apply |
| R4 | Gone. A row is asked again only after a write by the person or the peer |
| P11 | "Running reply" becomes "a write by the person" |
| WL4 (b), (c) | The two table rows lose their live run: the write during the dialog is the person's. Their assertions stay. WL4 (a) is unchanged |
| LV9, K25 | See below. K25 now reads "a silent merge waits for a running reply" |

## Changed files
- `ff/prepare.ts`, `ff/index.ts`, `ff/conversationHost.ts`. The comments of `WaitOn`, `waitBlocked` and the workspace step follow. The comment of `replyRunningHere` states: no run or preparation on this page may await a commit.
- Tests: new `T/workspaceReplyWait.test.ts`; `T/ffFixtures.ts` (`replying` in the seam, false by default); `T/conversationFastForwardLoop.test.ts` (seam member; WL4; `abortAllUtilityRuns()` in `afterEach`, because a run left by a failed test now holds later ones); `T/conversationHost.test.ts`.

## Invariants
- A workspace row never parks a page on which the same decision saw a counted run (exception: R14).
- `replying` is read in the same synchronous step as the decision. A pass that waits writes nothing.
- An answered or silent workspace merge never waits for `replies`.

## Required tests
File `T/workspaceReplyWait.test.ts`: jsdom, the real save loop, conversation engine, tool dispatch (`callMCPTool`), workspace client and page host. Mocked: the model request, the approval answer, `utilityAvailable`. Pre-fix base `0e7664f82`. "Shown" means my scratch version failed there for this cause and passed with the change.

| Id | Scenario | Class | Pre-fix failure |
|---|---|---|---|
| RW1 | Hybrid and Utility: a real reply writes `notes.md`, the peer commits the same file, the reply writes `log.md`. The turn ends `done`, both writes are there, one dialog follows, keep both gives the copy, all is committed | regression, shown | The turn is `failed`: "This tab can no longer save, so the reply was stopped." |
| RW2 | The approval stays open while the peer commits twice: `deferred`, no dialog, not parked, the line on after 31 s of clock time. After the answer one dialog, over the reply's last text; the second peer change is taken. A send during the dialog is refused | regression, shown except the line | The dialog is open during the reply, and the last write never happens |
| RW3 | Stop ends the wait, also when the stopped reply never finishes | regression, shown | A dialog before Stop |
| RW4 | A send being prepared holds the question | regression, shown | A dialog at once |
| RW5 | A run in another conversation; workspace and character rows and a silent file. Nothing applies and **no further fast-forward run starts in 2.5 s**; then one dialog with both rows | regression, shown | `conflict` at once |
| RW6 | Two rows answered, the peer changes one again, a run is live: no dialog; after it only that row | regression, shown | Asked during the run |
| RW7 | A character row beside a silent workspace merge, a run live: asked at once | guard | passes |
| RW8 | A send right after Apply: the answer applies during it, one dialog | guard | passes |
| RW9 | `conversationHost`: `replying` maps to `replyRunningHere` | new path | n/a |

Guards: W-R13, WL4 (a), WM and WL rows, C-R rows. With the change and the fixture edits the six suites I ran passed, except the two WL4 rows that flip.

## Mutants to kill
K49 to K53 and K25 were run in the scratch copy and failed as listed.

| Mutant | Must fail |
|---|---|
| K25 a silent merge waits | W-R13 |
| K49 `waitsOrNull` ignores `replies` | RW1 to RW6 |
| K50 `waitBlocked` ignores `replies` (the pass repeats every second) | RW5 |
| K51 rows of every kind wait | RW7 |
| K52 only the open conversation counts; a stopped run counts | RW5; RW3 |
| K53 `preparing` does not count | RW4 |
| K54 the real host always answers false (not run) | RW1 |

## Live rows
- **LV9, new:** LV3 while Q's reply still writes, once another file, once `notes.md`. No dialog on Q while the reply runs or its "Allow" question is open; the reply ends normally; then one dialog, asked once. Keep mine has the reply's last text on all pages.
- **LV9b:** leave "Allow" open for over 30 s: the line shows. Press Stop: the question appears within a few seconds.
- Rerun LV1 and LV13 (silent merge during a reply) and LV16 asked on Q with keep theirs, which was not reached.

## Risks
- R14. A send that starts between the decision and the park (the release of the write lock) is still stopped at its first tool step. Closing this gap needs `saveLoop.ts`.
- R15. The wait can be long: an unanswered "Allow" keeps the whole tab unsaved. The ruling accepts this; the line after 30 s is the only sign.
- R16. A scheduled run that ends while another reply runs waits at most 120 s for its save, then records `not-saved`, although its reply is in the conversation and is saved later. The same happens if the question stays open that long. Today the park loses that reply. An import of a scheduled reply is held and retried in the same case.

## Premises
REOPENED on `0e7664f82`: everything cited above, plus `ff/prepare.ts:1158-1190`, `:1332`, `:1706-1708`; `ff/defer.ts`; `conversationMerge.ts:437`, `:496`; `utilityRuns.svelte.ts`; `saveLoop.ts:1349-1377`, `:2148-2180`, `:2546-2559`, `:3239-3281`. INHERITED: the rest of PLAN.md.

## Open items
1. Reading to confirm: the ruling says "a Hybrid reply". I count every run in the table, because its reason (the page-wide stop) is the same for them.
2. Suggested follow-up, not part of A1: a character, settings or conversation row alone still stops a running reply. It needs its own ruling.
3. For the records: MC-16349 is narrowed for workspace questions by the extended MC-16541.

Artifacts: `design-scratch-a1/` beside this file (code copy with the prototype and probe test, `proto.py`, `mut.py`, `mut2.py`, logs). Nothing in the repository was changed.

## Orchestrator acceptance (2026-12-26)
Open item 1 is confirmed: every counted run of the table holds a workspace question. Open item 2 is not part of this ticket and is reported as a leftover. Gate 2 reviews this amendment together with its code.
