[EDITORIAL]

# Gate 1, round 3: #2888, plan-r4.md

Snapshot: worktree `undonote`, HEAD 66924a127, no application change, untracked `Agents/mc/undonote.md` and `Agents/stages/2888/`. Reviewer: opus-reviewer, no part in the plan or in earlier rounds.

## Summary
- No blocking finding. The findings of the last verdict are closed, and the new two-step path held in every state change I ran.
- Two editorial findings: one sentence about when the notice panel closes is not what the prototype does (E1), and one mutant can be written in a form that no test can kill (E2). Correct both before the coder starts. Neither needs another gate round.

## Findings

### E1. EDITORIAL, known-limitation: the notice panel doesn't close on the press, and Cancel is still there
- **Plan:** "When it is pressed, the notice panel closes and the check runs", and "Cancel always works".
- **Observed:** in `start` and `startGrant` the panel is dropped only after the consent read or the grant lookup. The designer's prototype keeps that order. Until then "Undo the rest" and Cancel stay on screen.
- **Run** with the real `ScheduledReplyUndo` and engine (`cancelwin.svelte.test.ts`): press "Undo the rest", then Cancel at once. The panel disappears, then 50 of 50 files are restored. The controller does the same for a grant (`twostep.test.ts`).
- **If a run starts in that short time**, the panel stays open instead of closing. The plan says that nothing is shown.
- **Why it doesn't block:** the person did confirm first, and the result is shown. Today's conflict panel behaves the same when Cancel follows Skip; the same test shows that on the base. On a Node server the consent read asks the server, so the gap can be noticeable there.
- **Smallest fix:** make the plan's sentence true. In both functions, when `rest` is set, call `dropPanel()` directly after `flight = true`. I tried this in `start` only: Cancel is gone after the press, and all 31 cases in five scratch files pass, focus cases included. Add an assertion to U4 or G10 that the panel is gone right after the press. The alternative is to describe the gap in the plan as it is.

### E2. EDITORIAL, known-limitation: M14d has a form that survives
- "The notice keeps the entries pinned" reads like removing the `older-gone` condition from the `pin` call. That mutant passes all 37 cases I ran, because `precheckAt` releases the pins in `finally` anyway. It changes no behaviour.
- The mutant that also sets `keepPins` fails E9, E9b and U4.
- **Fix:** word M14d as "pins the scope and sets `keepPins`".

## Maintainer questions
None. MC-16310 as amended covers "Undo the rest" followed by the changed-files choice. The open item in the plan is answered by the orchestrator's confirmation in the brief.

## Non-blocking improvements
- **"Undo the rest" during another Undo.** `folderUndoPanelBlocked` doesn't read `folderUndoBusy()`, so the button looks usable while another surface's undo runs, but a press does nothing. The conflict panel has the same gap today. Turning the new button off then would be one condition.
- **The `disabled` prop of the two manager lists** doesn't reach the panel, so "Undo the rest" stays on while the folder card is busy. Same as the conflict panel today.

## Simpler path
None found. The plan already took the simpler mechanism from the last verdict: the notice panel holds no state in the engine. What remains is one early return, one scope field and one closure.

## Previous findings
Nothing was rebutted in r4.

| Finding | Result |
|---|---|
| S1, an open notice costs the next reply its copies | Closed. With 51 changes and five more under the open panel, all five stay and "Undo the rest" restores 45 of 45. The panel holds no ticket on any surface, so this doesn't depend on `keepOnly`. On screen I ran the imported scheduled reply only |
| E1, a refusal was revealed | Closed. Only lines written after a confirmation in a panel are revealed; the "no consent" case passes |
| E2, silent result missing from the limitations | Closed. It is in the list for the PR |

## Answers to the brief

**Changes between the two pre-checks**

| State | Result | How checked |
|---|---|---|
| Journal: more of the reply evicted | restores what is left, or refuses with "nothing left" | run |
| Missing changes differ from the first press | the text names no number, and the acceptance is for a partial undo of the same reply, so it still fits | reasoning |
| Consent or grant gone | the usual refusal, no notice, nothing restored | run |
| Workspace bound to another folder | only this reply's changes in the current folder can be undone, as on a plain press | source |
| A kept file edited | changed-files panel with the notice, nothing restored yet | run |
| Run starts before the lookup answers | nothing restored; the panel stays (E1) | run |
| Run starts after the lookups, grant | nothing restored, nothing shown, as the plan says | source |
| Origin gone | no panel and no lines; a ticket is cancelled once | run |
| Opener | the first button is kept, also for Cancel in a later conflict panel | run |
| Double press | one second pre-check, one undo | run |
| Panel left open for long | nothing is held; the journal is read again | run and source |

**Is the notice carried?** Yes. It is in the conflict panel after an acceptance, in its result, in a finished undo, and in a grant panel that had to come back. It is absent on refusals. After an accepted conflict panel is cancelled, a later undo without an acceptance carries none.

**Can files be restored before the confirmation?** No path found. Without `rest`, `precheckAt` answers before `readBlobs`, `observePaths` and `runPlan`. `rest` is set only by the notice panel's function, which is built for one scope and origin. The step scope can't carry it.

**Is the plan bounded and exact?** Yes, with E1 and E2 corrected. It is one controller change, one early return and small surface changes. The existing test files I looked up are there.

**Are tests and mutants honest?** Yes, apart from E2. Rows that only pass because the new answer exists are marked NR. The rows I ran as reproducers fail on the base for the stated reason. Rows not run are listed as not run.

**Persisted format.** Unchanged since the first round, which accepted it. I did not repeat those checks.

## Evidence
All runs used a copy of the designer's config with the in-memory prototype and `--maxWorkers=2`.

| Run | Result |
|---|---|
| Designer's r4 cases with the prototype | 43 of 43 pass |
| The same on the base | 31 fail, 12 pass, as the plan states |
| My `twostep.test.ts` with the prototype | 11 pass; three pairs print observations and don't assert |
| My `cancelwin.svelte.test.ts` | prototype 2 pass. On the base the notice case can only fail; the conflict-panel case passes |
| Existing tests with the prototype, 16 named files | 416 of 416 pass |
| Mutant M14a | 4 cases fail |
| Mutant M14b, `start` and `startGrant` | 5 cases and 1 case fail |
| Mutant M29 | 2 cases fail |
| Mutant M14d, pin only | survives (E2) |
| Mutant M14d with `keepPins` | 3 cases fail |

The controller cases use a stubbed engine. The scheduled reply and engine cases use the real engine over an in-memory store.

**Not checked:**
- The rows the plan lists as not executed: change list, run wording, "at least" text, Node shared rows, G4, G8, L3, U2, U3, U4b, U4c, U8, U11, and a grant undo through the real engine.
- The other mutants, and 7 of the 23 existing files the designer ran.
- `pnpm check`, a real browser, a phone, translations.
- The change list and the held-runs dialog on screen.

## Artifacts
In `C:/Users/yoonc/AppData/Local/Temp/risu-b715/undonote-gate1-r4/`: `cfg.mts`; `t/` with copies of the designer's seven tests and my `twostep.test.ts` and `cancelwin.svelte.test.ts`; outputs `run1.txt`, `base.txt`, `cw0.txt`, `cw1.txt`, `fix.txt`, `repo.txt`, `mut_*.txt`; `.vite/`. No repository file was changed.
