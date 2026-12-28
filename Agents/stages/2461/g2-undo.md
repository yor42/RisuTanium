[REJECT]

# Gate 2, round 1: PR 1 of #2461, Undo on decided cards

Commit read: 45101908f771a4836a6841736b736617a5d7572b (worktree clean, equal to the head of draft PR 3126). Diff: `git diff origin/main...HEAD`.

## Summary
- **One blocking finding: the type check fails in CI on this commit** (F1). It is one error in one function and doesn't change what the app does. The build step was skipped because of it.
- The mechanism holds. I found no loss of saved data on a realistic path, no key or outsider problem and no stuck app.
- Three EDITORIAL findings (F2 to F4). F2 is a real but very rare wrong-card Undo that a two-line change removes.
- No Maintainer questions, no `new-risk` holds.
- After the fix, the re-check needs only the changed lines and green CI.

## Findings

### F1. SUBSTANTIVE. `undoStateOf` does not pass the type check, so CI is red
- Follow-up class: blocks-merge. Classification: defect. Plan-level: no.
- Contract: gates.md, merge only on green CI; the PR's own check box "`pnpm check`, `pnpm test` and `pnpm build`: run by CI".
- Reachable state: every CI run of this commit.
- Expected: `svelte-check` reports 0 errors. Observed: 1 error, job "Check, build and release check" (161738386090), step "Type check":
  ```
  src/ts/iris/irisUndoState.ts:94:9
  Error: Type 'IrisUndoKept | "not-kept"' is not assignable to type 'IrisUndoState'.
  ```
- Cause: `if (record === null || record === 'not-kept') { return record }`. The project compiles with `"strict": false`, so the null comparison does not narrow the type in the joint condition.
- Scope: this function only; it is the only error in the log. Nothing changes at runtime. The Build step and the three build checks after it were skipped, so the build of this commit is unproven.
- Evidence: CI log (kept, see Artifacts). A small copy of the function gives the same error with the installed `tsc --strict false`; two separate returns (`return null`, then `return 'not-kept'`) pass.
- Closure: the job "Check, build and release check" is green on the new head.

### F2. EDITORIAL. An Undo press can act on another card if the chat is switched before the first load ends
- Follow-up class: known-limitation (rare). As a fix round is needed anyway, the two-line fix is the better choice.
- Where: `undo()` in `IrisTurnCards.svelte` reads the props `conversationId` and `turnId` after `await import('src/ts/iris/irisCardApply')`. `UtilityScreen` and `SideChatLayer` list turns without a key, so the same component is reused with new props when another chat opens.
- Steps: press Undo for the first time since the app started, and open another chat before that file has loaded. The other chat's turn at the same position must have a card with the same number that also offers Undo.
- Likelihood: very rare. The window is one small file load, once per app start; later presses have no usable window.
- Loss: the pressed card is not undone. The other card's change is undone without being asked for, and persona and settings cards have no Redo.
- Executed: a mounted test with a switch right after the click. The pressed settings card stayed at 90, and the unpressed persona card went back to "tall".
- Why it does not block: the steps need a switch within that short load plus a matching card, which is not a realistic path. `apply()` and `discard()` have had the same pattern since before this PR.
- Fix tried in a scratch copy: read both ids into constants before the `await`. The probe then passes, as do the existing `IrisTurnCards` tests.

### F3. EDITORIAL. "The old text was too long to keep in this chat" is not always the reason
- Follow-up class: known-limitation, or change the string in the fix round.
- Rule: ui-copy skill, "Give a cause only if the app knows it", and review question 9.
- `kept: false` is also stored when the chat is just below its size limit, whatever the size of the old value. A card that changed only the temperature then says that its old text was too long.
- For a preset card, "Can't be undone" is also too strong: until the app closes, Studio > History can still undo it. The neighboring line `cardUndoMoved` says "here".
- Likelihood: occasional, in chats near their limit. Loss: none, a misleading line.
- Possible text: "Can't be undone here: this chat had no room for the old values". It would need all 8 languages.

### F4. EDITORIAL. PR text: "mutants for each rule" is not true for two parts of the size check
- Follow-up class: known-limitation (PR text).
- Removing the card reserves from `irisOutcomeFits`, or removing its `entryGuardTripped(plan.next, 2)`, leaves all 100 tests of the three engine files green. Checklist item 5 added both.
- Neither matters much: the reserves are 128 bytes per card, and the entry guard is out of reach in practice (Gate 1 said so). No test is required.
- Closure: say "mutants for the main rules", or add a test for the reserves.

## Failure scenarios from the brief

| Scenario | Result | How checked |
|---|---|---|
| 1. A turn or chat stops saving or sending | Holds. The turn stays within `turnBudget` (hard limit when the setting is off), and the chat stays strictly below the limit at which sending refuses (`>=`) | Read; existing boundary tests rerun |
| 1b. Limit for all chats together | Not checked at Apply, as planned. At the next message the app asks before it deletes old chats | Read `utilityConversation.svelte.ts` |
| 2. Active or inactive preset, switched between Apply and Undo | Holds for fields, name, regex and template, in both directions, with a real `changeToPreset`, a restart and a switch back: all old values equal | Executed (own probe) |
| 2b. Changed stretch of a list | Holds. 4,000 random list pairs with many duplicates rebuilt exactly | Executed (own probe) |
| 2c. Preset field without a value, preset now active | Undo answers `failed` and the card's other field keeps the applied value, as the PR says | Executed (own probe) |
| 2d. Persona mirror; missing against empty; later edit | Holds. Compare and write run in one synchronous block | Read; existing tests rerun |
| 2e. Is a deleted setting saved? | Yes. The settings effect walks the keys with `for...in` | Read `dbChangeEffects.svelte.ts` |
| 3. Forged stored data | Keys outside the tool's list, wrong types and modules with an MCP server are refused; a list must rebuild to its stored hash. Row contents are not checked, but a forger would have to know the whole live list and gains nothing over editing it | Read; existing tests rerun |
| 4. Attended Apply | The new load comes before `applyOwnedCard`, whose `isLive`, refusal and stale checks all run after the loads. Without room, only `undo: { v: 1, kept: false }` is added | Read |
| 5. Old text reaching a model or an export | `shownTurnOf` copies named members only; the note uses names and labels. The schedule code I opened reads only `role`, `sched`, `at` and the shown turns | Read; the plugin, MCP and `.bin` checks are taken from Gate 1 |
| 6. 0.1.4 and 0.1.6 | `readShape` ignores the member, and `writeIrisCardOutcome` copies the other items as JSON | Read at 5c72b686f and 85fd31b75; 0.1.3 and 0.1.5 taken from Gate 1 |
| 7. The component | No loop: the effect depends on the string `undoKey`, which settles after the reader loads. A stale press writes nothing. Leaving during a press: see F2 | Read; executed for F2 |

## Other checks
- **Translations:** all 7 languages have the 4 keys with `{name}` and `{fields}`; `localeParity` passes. The Undo wording matches each language's button where I compared it (es, ja, ko, vi). I did not judge style beyond that.
- **Checklist:** items 1 to 4, 6 and 7 are met in the diff, the tests or the PR text. Item 5 is in the code but untested (F4).
- **Comments:** consistent with the code I read.
- **PR text:** apart from F4, the claims I checked are right. The release note could say that only cards applied from this version on have the button; the limitations already do.

## Evidence
All test runs used a copy made with `git archive HEAD`, through `lightrun.mjs`, with `--maxWorkers=2`.

| Run | Result |
|---|---|
| `irisOwnedUndo`, `irisCardsCompat`, `irisUndoRecord`, unchanged | 3 files, 100 passed |
| Own engine probe (preset switch, field without a value, damaged row, random lists) | 5 passed. The damaged-row case only logs its result, so it proves nothing |
| Own component probe, unchanged component | failed as described in F2 |
| Same probe with the F2 fix, all `IrisTurnCards` tests, `localeParity` | 5 files, 52 passed |

| Own mutant | Result |
|---|---|
| `refreshLook` not called on Undo | killed |
| No save requested after Undo | killed |
| `back` tested before `offered` | killed |
| Rebuilt list not compared with its hash | killed |
| Card reserves not counted | survived (F4) |
| Entry guard not asked | survived (F4) |
| `presetWriteGated` not asked in Undo | survived; the gated test still answers `failed` without it, so another check refuses the write |
| Read-only chat not asked at the start of Undo | survived; `isLive` asks again before the write |

CI when this was written: type check failed; server smoke test and both image builds passed; all six unit test shards still running.

**Not checked:** the build, the running app, a real browser's focus, a screen reader, a phone, opening the data in an older version.

## Artifacts
In `C:/Users/yoonc/AppData/Local/Temp/risu-b715/irisauto/scratch-g2-undo/`: `g2probe.svelte.test.ts`, `g2probe.undo.svelte.test.ts`, `mut.py`, `mut.log`, `probe1.log`, `probe2.log`, `ci-check.log`. The repository copy is deleted; its `node_modules` junction was removed first, and the shared folder is intact. Nothing in the worktree was changed.
