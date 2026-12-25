[REJECT]

# Gate 1, round 1: #2888, plan-r2.md

Snapshot: worktree `undonote`, base 66924a127, no application change, untracked `Agents/mc/undonote.md` and `Agents/stages/2888/`. Reviewer: opus-reviewer, no part in the plan.

## Summary
- The persisted format, the previous-link rule and the compatibility claims hold. I found no way for 0.1.3 or 0.1.4 to lose or misread an entry, and no notice without a change that really left the journal.
- Two findings block, both in the UI part. Each has a small fix.
  - S1: a new reply that starts during the pre-check leaves the old reply's panel and pins behind. The next reply then shows that panel.
  - S2: moving focus and scroll to the result of every immediate Undo is not covered by any ruling.
- The Q1 text is factually incomplete (E1). Correct it before the maintainer answers.

## Findings

### S1. SUBSTANTIVE, defect, fix-in-this-PR: a new reply during the pre-check leaves a stale "Undo the rest" panel and its pins
- **Contract:** acceptance A7 ("a new reply ... release the pins") and the Pins section, which lists `keepOnly` as a release point.
- **State:** Utility conversation. The person presses "Undo this reply" and sends the next message before the pre-check answers. Nothing blocks the send: `UtilityScreen.svelte` never reads `folderUndoBusy`. The pre-check hashes every kept file, and trimmed replies are the largest ones.
- **Source:** `src/lib/Utility/folderUndoRun.svelte.ts`. `keepOnly` finds no panel yet and sets `origin = null`. `start` then receives `choose`, checks only `destroyed`, and sets the panel. From then on `keepOnly` does nothing, because it requires `origin !== null`. `startGrant` has the same shape.
- **Observed (run, `t/race.test.ts`, unmodified controller code with a stubbed engine):** after `keepOnly` for the new reply, the panel is still there with origin `reply:old`, and `cancelFolderUndo` was called 0 times. `choose('skip')` then executed the old reply's ticket.
- **Effect:** `ToolStepList` shows the panel under the new reply's steps. The notice-only panel says "this reply" and names no file, so "Undo the rest" undoes the wrong reply. The pins stay until Cancel, another Undo or unmount.
- **Why now:** the race exists today, but only when there are conflicts, and that panel lists the files. The plan sends every trimmed reply through it.
- **Smallest fix:** after each pre-check, cancel the ticket and return when `destroyed || origin !== from`. Correct the Pins text.
- **Closure:** a test for `start` and one for `startGrant` hold the pre-check, call `keepOnly` without the origin, then answer `choose`. The panel is null and the ticket is cancelled once. Add a mutant that drops the check.

### S2. SUBSTANTIVE, defect, fix-in-this-PR: focus and scroll on every immediate Undo result exceed the rulings
- **Contract:** MC-16310 ("Every other reply keeps the immediate Undo"), the plan's own A8 (per-step Undo unchanged), and the AGENTS.md rule to ask when a product decision is missing.
- **Plan:** "Panel and result visibility", U7 and A12 move focus and scroll for any new result on every surface. Risks says this is "Intended by the ruling on D1".
- **Observed:** there is no ruling on D1. `Agents/mc/undonote.md` has none, and `grill.md` lists D1 under "Obvious default (no maintainer question needed)". That default covers only the panel: "when the panel opens, scroll it into view and move focus to it".
- **Effect (from source, not run in the app):** in `ManagerAssistantWorkspaceUndo`, `ManagerFolderUndo` and `WorkspaceManager` the result block sits below the whole list. A person undoing single changes near the top of a long list would be moved to the bottom after each press, and would have to scroll back for the next one.
- **Smallest fix:** act when a panel opens, and on the result of an undo confirmed in a panel. Leave results without a panel as they are today. Drop U7 or turn it into a guard. Reword the Risks line.
- **Closure:** a test shows that an immediate step or reply Undo calls neither `focus` nor `scrollIntoView`. Alternatively, a recorded maintainer ruling that wants the wider behaviour.

### E1. EDITORIAL: Q1 and the notice table miss two causes, and one "app" claim is wrong
- **A held panel.** The table says cause 1 happens "Only on Node", and that the Undo must be made while the reply is still writing. Neither is needed. The simulation has no open panel and so no pins from one.
  - Run with the prototype on one page (`t/pins.test.ts`): reply changes A and B and ends; A is undone; a panel for the reply stays open while 50 other changes land; Cancel. The next press shows the notice, although only A is missing and A was undone. Without the open panel the answer is `empty-scope`.
  - The journal cap is global on desktop and Android, so another workspace's changes can do it there.
- **A change reverted by hand.** The change landed but its entry stayed pending, the file was put back by hand, and the next launch removes the entry as "never landed". The notice then warns although nothing is lost. E5 as worded pins this case as required behaviour.
- **Fix:** add both to Q1 and Known limitations. Build E5 so that the loss is real: the first change creates a file and stays unsettled, the second deletes it, and the new launch resolves the create as "pre".

### E2. EDITORIAL: A7 is not true on two surfaces
Only `ToolStepList` and `WorkspaceManager` call `keepOnly`. In the assistant's change list and in `ScheduledRunUndoRow` a new reply does not close the panel or release pins; the buttons are only off. This is today's conflict-panel behaviour. State it per surface.

### E3. EDITORIAL: M12 does not "time out"
A synchronous endless loop blocks Vitest's own timer. A test with a 2 s limit was still running when I stopped it after 100 s (`t/hang.test.ts`). Give the mutant run an outside time limit and count that as killed.

### E4. EDITORIAL: L3 cannot run "over a real index" in the named file
`ManagerAssistantWorkspaceUndo.svelte.test.ts` replaces the whole `folderUndo` module with stubs. Use a new file with the real engine, or describe L3 as a stubbed listing. E11 and L2 cover the parts, but only a real-engine row proves the link between them.

### E5. EDITORIAL: the result can leave the screen after the list reloads
The scroll runs when the result appears, and the reload then adds one row per restored file above it. U8 forbids a second scroll, and live row 3 checks only the panel.
Measured on a static page in headless Chrome, with 60 grouped rows and 60 added rows: the result stays visible with scroll anchoring and ends about 3,700 px below the view without it. With anchoring it also leaves the view when the old group disappears and 90 rows replace it.
Fix: check the result after the reload in live row 3. Where it fails, scroll once more after the reload if focus is still in the result, or name it as a known limitation.

## Maintainer questions
None new. Q1 is not counted as a finding; its description needs the E1 correction first.

## Non-blocking improvements
- The notice-only panel names neither the reply nor the folder. With several "Undo this reply in {name}" buttons, naming the folder would help. It needs new text in 8 languages.

## Simpler path
- Engine: none found. The link plus page memory is smaller than the listed alternatives and needs no second write.
- UI: S2's fix removes a large part of the focus rules. Handling only the panel and its own result needs no rule for immediate results.

## Answers to the brief
| Question | Result |
|---|---|
| Page memory enough? | Yes. Attended run ids come from the loop object (`runIdOf`), and each send makes a new loop. A scheduled run that dispatched a call is documented as never retried. Owner, root and run are all in the key. If memory were lost, the app would only stay silent. |
| Unverified and unknown results | Unverified landings are recorded. Unknown ones are not, which can only cause silence. |
| Moves, marks, undo of undo, retries | The rule holds, with the listed silent cases. The id is minted once under the root lock, before the retried append. |
| Old tab beside a new one | Holds. Old code compares whole ids and stores whole ids in `undoOf`. |
| Shipped builds | Origin tags match e69ebe03e and 5c72b686f. The designer's copies are byte-identical to the plan module at those commits. Their engine files parse ids only through that module. |
| Key length and runner guard | 64 bytes against a limit of 117. The runner write guard accepts any name under the folder. |
| Restore before confirmation | Not possible in the planned `precheckAt`: the plan runs only when nothing is known gone. |
| Surfaces covered | All. Reply Undo starts in `ToolStepList`, `ScheduledRunUndoRow` (two users) and `ManagerAssistantWorkspaceUndo`. The other two lists offer step Undo only. |
| Changed-files count | `reportRunChanges` is the only caller of `runJournalCounts`, and its text reaches the dialog row and the toast. |
| Focus in dialogs | Sound. `watchFocus` moves lost focus to the dialog shell, an ancestor of the panel, which the plan allows for. |
| Tests fail on the base | E1 and E2 do, for the stated reason (run). The others are designed only, as the plan says. Apart from M12, the mutants target the risky lines. S1 has no test or mutant. |

## Evidence
Run with a copy of the designer's config, in-memory prototype, `--maxWorkers=2`:
- Base, `engine.test`: 2 failed, 3 passed. The two failures are the plan's E1 and E2 scenarios.
- Prototype, `engine`, `engine2`, `shipped`, `pins`, `race`: 14 passed. `engine.test` also logs one uncaught error from its missing `stores.svelte` mock, as the plan states.
- `out.txt` holds the printed results of `pins` and `race`. Those two print results; they do not assert the defect.
- Headless Chrome runs of `scroll.html`, a model of the layout and not the app.

Not checked: the 274 existing tests against the prototype, the simulations (read, not re-run), the Node shared rows, any UI prototype (none exists), Safari, a phone, `pnpm check`, translations.

## Artifacts
In `C:/Users/yoonc/AppData/Local/Temp/risu-b715/undonote-gate1/`: `cfg.mts`, `t/` (`engine`, `engine2`, `shipped`, `pins`, `race`, `hang` tests, `s013/`, `s014/`), `out.txt`, `scroll.html`, `d.txt`, `dump.txt`, `err.txt`, `s.png`, `.vite/`, `chrome/` (browser profile). No repository file was changed.
