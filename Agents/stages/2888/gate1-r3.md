[REJECT]

# Gate 1, round 2: #2888, plan-r3.md

Snapshot: worktree `undonote`, HEAD 66924a127, no application change, untracked `Agents/mc/undonote.md` and `Agents/stages/2888/`. Reviewer: opus-reviewer, no part in the plan or in round 1.

## Summary
- All findings of the previous verdict are closed. The gone rule, `{#key run}` and the narrowed focus rule work in the scratch runs, and I found no wanted panel or result that they suppress.
- One new finding blocks (S1). While the notice panel of a trimmed reply is open, it pins the whole Undo history. If the person sends another message under it, the new reply loses the Undo copies of all its changes except the last. On the base the same click opens no panel and nothing is lost.
- Two editorial findings.

## Findings

### S1. SUBSTANTIVE, defect, fix-in-this-PR: an open notice panel makes the next reply lose its Undo copies
- **Contract:** the Undo journal evicts the oldest changes first (`selectCaps` comment; `server/node/readme.md`: "its oldest changes leave the Undo history first"). The plan's I5 promises no added eviction.
- **State:** Node server, default limits. A scheduled reply made 51 or more changes, so its 50 kept changes fill the limit. The person presses "Undo this reply" in the conversation, leaves the notice open and sends a follow-up message. `ScheduledRunUndoRow` never calls `keepOnly`, so the panel stays, as the plan's Pins table says.
- **Cause:** the ticket protects all 50 entries. `selectCaps` then takes the oldest unprotected entry, which is always the new reply's previous change.
- **Observed** (real `ScheduledReplyUndo` and engine, designer's prototype, five new changes after the click, `row.svelte.test.ts`):

| Run | Panel opened | New changes still undoable |
|---|---|---|
| Base | no, the undo ran at once | 5 of 5 |
| Prototype, panel left open | yes | 1 of 5 (`n4.md`) |
| Prototype, panel closed first | yes | 5 of 5 |

  The engine alone gives the same numbers (`pinfull.test.ts`).
- **Effect:** the copies are deleted for good. The app doesn't tell the person that the open panel is the cause.
- **Why now:** today this needs a conflict panel over a full history, so a file must have changed afterwards. The plan opens a pinning panel for every reply known to be trimmed, and those are the replies that fill the limit.
- **Not covered by a record:** MC-16316 accepts one unneeded confirmation and says everything kept can still be undone. Neither it nor the plan mentions lost copies of new changes. E9 even fixes "keeps its scope through 50 other changes" as wanted.
- **Affected surfaces:** those that keep the panel during a reply and offer a reply Undo: the imported scheduled reply, the assistant's change list and the held-runs dialog. I ran only the first. The chat steps are safe, because every send clears them.
- **Smallest fix, either one:**
  1. Close a panel that shows the notice, and release its ticket, when a reply in that workspace starts and the panel is not executing. Update the Pins table, A7 and U4b.
  2. Hold no pins for the notice-only panel (see Simpler path).
- **Closure:** a test with the real engine on `ScheduledReplyUndo`: 51 changes, press Undo, leave the panel, start a reply that makes five changes. All five entries remain. Add a mutant that keeps the panel or its pins. A panel with conflicts may stay as today.

### E1. EDITORIAL: a refusal can be revealed although it is an immediate result
- The plan says that lines beside a vanished ticket "can only come from its own execution". That is not so. `start` and `startGrant` drop the open panel and write the "no consent" or "no grant" line in the same step.
- Run (`extra.test.ts`, case A): panel open, consent removed, Undo pressed again. The prototype scrolls once and moves focus to the refusal. This contradicts I6 and U7.
- The effect is mild. Fix: reveal only lines written by `choose`, and add this case to U7; or name it as an exception in the visibility table and I6.

### E2. EDITORIAL: the silent result is missing from the PR's list of known limitations
- Risks says that a refused or partly stopped undo shows no message when its reply is gone. The list "Known limitations, named in the PR" omits it. The person confirmed or pressed that undo, so the PR should name it.
- "Recent folder changes shows the changes as undone" is exact only for the assistant's list, which prints a status. The desktop and grant lists show a separate undo row and drop the button.
- I raise no maintainer question. `keepOnly` already documents that a panel and its result go when their reason is gone, and leaving the screen is already silent.

## Maintainer questions
None.

## Non-blocking improvements
- **Cancel during a grant execution.** If the subject starts a run at that moment, the panel comes back after Cancel and keeps its pins (case B, same on the base). With the new focus rule it would also take focus. The rewritten end of `choose` could treat a cancelled panel like a gone one.
- **Grant rows for G2 and G5.** No row checks the shared epoch when the reply is gone, and G5 doesn't say that it covers a grant. The prototype checks only at the end of `choose`, so the old result shows until the undo run has closed (case E). The plan's text is right ("every place that sets a panel or lines asks it"). A grant version of G5 with a held close would pin it.
- **A thrown `openUndoRun` leaves the ticket unreleased** (case I, same on the base). I did not find a path where it throws.

## Simpler path
The blocking finding comes from the ticket behind the notice. A notice-only panel has no conflict choice to remember, so it needs no ticket. "Undo the rest" could run the pre-check again with "older changes accepted". That would:
- remove the pins and S1 for this panel;
- remove its ticket cancellations;
- give the conflict panel instead of a stop when a file was edited meanwhile (grill D3).

A panel with conflicts keeps its ticket as today. This is the second rejection, so the rules ask to reconsider the mechanism. I recommend weighing this before adding another close rule. Advisory only.

## Previous findings
Nothing was rebutted in r3.

| Finding | Result |
|---|---|
| S1 stale panel | Closed. Base shows the old panel under the new steps; the prototype shows none and cancels once, also in the real `ToolStepList` |
| S2 focus on immediate results | Closed, apart from the edge case in E1 above |
| E1 causes | Closed. The table matches MC-16316. The new E5 fails on the base and passes with the prototype |
| E2 per surface | Closed as a description. S1 above shows what the second row costs |
| E3 M12 | Closed |
| E4 L3 | Closed. The new file and its fixture source are named |
| E5 result position | Closed as a known limitation, with live row 3 |

## Answers to the brief
| Question | Result |
|---|---|
| Wanted panel or result suppressed? | None found. The chat steps change only on a send or another conversation. The desktop folder view reloads only on a workspace switch or a folder action. `run` in `ScheduledReplyUndo` is a string, so `{#key run}` doesn't remount when a reply starts |
| Ticket cancelled twice or never? | Once in every case I ran: gone before the answer, gone while the undo run closes, gone or destroyed while a grant execution waits, second press, blocked second press. Exceptions are the two base cases under improvements |
| `onChange` and grant epoch | Both still fire once for a gone grant reply |
| Surfaces without `keepOnly` | They work: the recorded origin stays set, so only `destroy` counts as gone |
| Other reused components | The grant rows are keyed by grant, the assistant detail by assistant, the dialog by run |
| Tests and mutants | M27 to M30 fail the named cases. G8 fails on the base and passes with the prototype in a version I wrote. S1 has no row |
| One bounded change for a coder? | Yes, after S1. Every existing test file it names exists |
| Engine | Format, link rule and compatibility stand as accepted in round 1; not rechecked. S1 is the only new point |

## Evidence
All runs used a copy of the designer's config with the in-memory prototype and `--maxWorkers=2`.
- `s1`, `panel`, `e5`, `reuse`: base 15 failed, 5 passed; prototype 20 passed.
- `chat.svelte.test.ts` (G8, and a panel with unchanged steps): base 2 failed; prototype 2 passed.
- Mutants M27, M28, M29, M30 on `s1` and `chat`: 3, 2, 2 and 2 failures.
- `extra.test.ts`, `pinfull.test.ts` and `row.svelte.test.ts` print observations and assert little. Their output is in `probe0.txt`, `probe1.txt`, `pinfull.txt` and `row.txt`.
- In `row.svelte.test.ts` the follow-up reply is simulated: the test sets the run state and writes through the real `journaledWrite`. The prototype panel there has no notice text, because the prototype doesn't include it.

Not checked: the notice panel's text and buttons, S1 on the change list and the dialog, other mutants, the 274 engine and 162 UI tests with the prototype, Node shared rows, a real browser, a phone, `pnpm check`, translations. I did not search exhaustively for a desktop route to S1.

## Artifacts
In `C:/Users/yoonc/AppData/Local/Temp/risu-b715/undonote-gate1-r3/`: `cfg.mts`; copies `s1.test.ts`, `panel.test.ts`, `e5.test.ts`, `reuse.svelte.test.ts`; my tests `extra.test.ts`, `chat.svelte.test.ts`, `pinfull.test.ts`, `row.svelte.test.ts`; outputs `base.txt`, `proto.txt`, `x0.txt`, `x1.txt`, `probe0.txt`, `probe1.txt`, `pinfull.txt`, `row.txt`; `.vite/`. No repository file was changed.
