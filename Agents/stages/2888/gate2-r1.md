[REJECT]

# Gate 2, round 1: #2888, older changes gone

Snapshot: worktree `undonote`, HEAD 66924a127, uncommitted diff (35 tracked files) plus `folderUndoRunGone.svelte.test.ts` and `ManagerAssistantWorkspaceUndoEngine.svelte.test.ts`. Reviewer: opus-reviewer, no part in the plan or the code.

## Summary
- Two SUBSTANTIVE findings, both small and local. Neither is about data loss.
  - S1: the panel lacks the `aria-describedby` that the plan requires, and the hand-back doesn't say so.
  - S2: no test covers "a loss in one folder doesn't affect another folder's button" (A5). The code is right today.
- Four EDITORIAL findings.
- The journal contract holds. 0.1.3 and 0.1.4 read, keep, undo, evict and sweep the new ids, and the new build stays silent on their journals.
- I found no path that restores files before the confirmation, or that shows a panel or a result for another reply.

## Findings

### S1. SUBSTANTIVE, defect, fix-in-this-PR, plan-level: no
**The panel takes focus but is not described by the notice.**
- **Contract:** plan-r4, "Panel visibility": "Screen readers. The panel gets `aria-describedby` for the notice and the conflict body."
- **Observed:** `FolderUndoPanel.svelte`, line 86, has only `aria-label={view?.title ?? text.folderUndo}`. `describedby` occurs nowhere in the file or in the undo tests. The hand-back lists five deviations and this is not one of them. The designer's prototype lacks it too, which may be the cause.
- **State and outcome (from the markup, no screen reader run):** the notice panel opens and focus moves to its container. The accessible name is "Undo" and there is no description. A screen reader is told nothing about lost changes, and the next Tab stop is "Undo the rest". MC-16310 wants the person to know before confirming.
- **Scope:** every surface, for notice and conflict panels.
- **Smallest fix:** give the notice element and the conflict body an id from `$props.id()`, and set `aria-describedby` to the ids that are present.
- **Closed when:** for a notice panel, a conflict panel, and a conflict panel after "Undo the rest", the attribute names existing elements with the shown texts, and a test asserts it.

### S2. SUBSTANTIVE, verification-gap, fix-in-this-PR, plan-level: no
**The folder and owner filter of `olderGoneRuns` can be removed without a failing test.**
- **Contract:** A5, "A loss in one folder doesn't affect another folder's button", for one run that wrote in two folders, or as workspace and as grant.
- **Observed:** two mutants of the filter line in `folderUndoPlan.ts` survive:

| Mutant | Repository tests | My scratch case |
|---|---|---|
| `entry.rootKey !== rootKey` removed | 217 and 131 tests pass, 10 files | fails |
| `!ownsEntry(entry, owner)` removed | the same | fails |

- The two "do not link" rows of E3 test the memory key in `writeHeld`. In both, the remaining entry has no link, so the reader's filter never matters.
- **If it breaks later:** a complete reply in folder B asks first and shows a false notice, because the same run lost changes in folder A.
- **Smallest fix:** one row in `folderUndoPlan.test.ts`: a run with a lost change at root `k` and an intact chain at `k2`, and the same for two owners. Only the first is named. The case "isolation" in my `t/compat.test.ts` can be copied.
- **Closed when:** both mutants fail a repository test.
- **Optional in the same place:** answering `older-gone` before `empty-scope` in `precheckAt` also survives. The plan says that "nothing left" comes first. It needs a stale button, so I don't require a test.

### E1. EDITORIAL, known-limitation if left: Korean "Undo the rest" is ambiguous for a run
- `나머지 실행 취소` can be read as "cancel the remaining runs", because `실행` is both "run" and part of "undo". It appears in a panel about a scheduled run (`예약 실행`).
- The file already avoids this for the button beside it: `nodeUndoThisRun` is `이 실행 되돌리기`.
- **Fix:** `나머지 변경 실행 취소` ("undo the remaining changes"), as in both Chinese texts. The translator decides.

### E2. EDITORIAL, known-limitation if left: comments that are not true, and one dead parameter
- `folderUndoPanelBlocked`: "Whether the panel's Restore anyway and Skip must wait" now also decides "Undo the rest".
- `FolderUndoPrecheck`, `older-gone`: "nothing was read, hashed, pinned or written". The journal was read. Say "no copy was read, and nothing was hashed, pinned or written".
- `confirmed` getter: "The lines on show when an undo confirmed in a panel wrote them". `begin` and the `catch` of `choose` clear `lines` and leave `confirmed` set. This is harmless, because the panel compares by identity. Say that it is the last such result.
- `begin(from, pressed)` never uses `from`. Remove the parameter, since it suggests that `origin` comes from it.

### E3. EDITORIAL, known-limitation if left: test labels
- The three rows "(RR) U6b after Undo the rest, ..." fail on the base only because there is no notice panel. The hand-back says so itself. Label them NR.
- The header of `ToolStepListUndo.svelte.test.ts` explains NR and CG, but not RR, which the file now uses.

### E4. EDITORIAL, known-limitation: a grant result is not shown if focus is still in the panel
- For a grant, the result is written while the panel is still open, because the undo run has to close first. If focus is then on Cancel or on the panel itself, the result is not revealed. When the panel closes, focus goes to the opening button.
- **Run** (real panel and controller, stubbed engine):

| Focus during the execution | Workspace | Grant |
|---|---|---|
| nothing | result revealed | result revealed |
| Cancel | result revealed | focus on the opening button, no scroll |
| panel container | result revealed | the same |

- It needs a Tab to Cancel while the undo runs, or a browser that doesn't focus a clicked button. The text is still on the page with `role="status"`. The plan's list of "free" focus doesn't name this case.
- **Possible fix:** count focus inside the closing panel as free when a result is revealed.

## The two named deviations
Both accepted.
1. **`shownAsk` survives a close.** Needed for "a kept panel returns: nothing". Each new panel has a new `ask` object, so none is missed. My mutant `shownAsk = ask` fails U8.
2. **No refocus when the opening button already has focus.** Needed for U7. My mutant without the condition fails U7.

## What I checked

**Controller (read in full, plus tests and mutants)**

| Path | Result |
|---|---|
| `start`, `startGrant` | `flight` is taken before the first wait and always given back. With `rest`, the panel goes directly after that. `origin` comes from `wanted`. No ticket exists after `older-gone` |
| `onChange` and grant epoch | raised for `done` and `refused`, not for `older-gone` or `choose`, as the plan says |
| `choose` | returns for a notice panel. A gone reply gets no lines. A kept grant panel returns only for a shown reply, otherwise its ticket is cancelled once |
| `keepOnly`, `destroy` | clear `wanted`, or set `destroyed`. A late ticket is released |
| `opener`, `confirmed` | "Undo the rest" keeps the first button. Immediate lines set `confirmed` to null |

**Panel effect:** it depends on the panel's `ask` and on `confirmed`; the rest is untracked. Removed or disabled opening buttons are skipped. The only gap is E4.

**Surfaces:** chat steps, scheduled reply, held-runs dialog, change list and the grant list use the shared controller and panel. Reply scopes come only from the first four. A settled run keeps its row until the dialog closes, so its result and notice stay visible. No other caller of the pre-check exists.

**Compatibility (run against the modules at e69ebe03e and 5c72b686f):**
- A 52-entry index with three-part ids decodes and re-encodes without loss.
- Step and reply scopes, caps, sweep and `idTime` give the expected results.
- What an old build evicts, the new one detects. An old build's Undo of a new entry is recognized.
- Old journals give no notice, also when trimmed.
- A copy key is 64 bytes and passes the Node and Tauri key rules. The runner's write guard checks only the prefix. I found no other code that parses these ids.

**Tests**
- Base evidence: the implementer's base copies match HEAD, and all RR rows fail in the logs. I didn't rerun the base. Apart from E3, the reasons are behaviour.
- Five files run on the current tree: locale parity, plural counts, run report, list grouping and the Node shared journal. 295 of 295 pass.
- My mutants, ten that change behaviour:

| Mutant | Result |
|---|---|
| subject lost on "Undo the rest" | killed (L3) |
| immediate lines marked confirmed | killed (U7) |
| `keepOnly` doesn't clear `wanted` | killed (G3, G4) |
| `destroyed` ignored | killed (existing T9) |
| `shownAsk` reset on close | killed (U8) |
| opener refocused | killed (U7) |
| grant panel dropped late | killed (G10) |
| folder filter, owner filter | survive (S2) |
| `older-gone` before `empty-scope` | survives (S2, optional) |

- An eleventh one, a constant `aria-label`, also survives. No test looks at the panel's accessible name or description (see S1).

**Text**
- The two English notices match MC-16311 and MC-16313 word for word, and the button matches MC-16310. "At least" matches MC-16315, with singular forms in English, German and Spanish.
- I compared the four new strings in all seven languages with English and with the strings around them. Meaning, terms and placeholders are kept. Only E1 stands out.
- The readme sentence is true. The other pages under `docs/wiki` that mention this Undo stay true.

## Maintainer questions
None.

## Non-blocking improvements
- Korean `이 답변의 변경 중 오래된 것은` can briefly read as "while changing". `이 답변의 이전 변경은` would be plainer.

## Not checked
- `pnpm check`, build, live rows, the merge with origin/main, a phone, a screen reader.
- Focus in a real browser. Headless Edge gave no output here, so E4 and all focus results come from happy-dom or jsdom. Live row 7 should include a grant folder.
- The implementer's own mutants, which I didn't rerun, and the other importing test files, for which I only have their log.
- The simulations behind MC-16316, accepted in Gate 1.

## Artifacts
In `C:/Users/yoonc/AppData/Local/Temp/risu-b715/undonote-gate2/`: `cfg.mts`, `t/compat.test.ts`, `t/focus.svelte.test.ts`, `s013/`, `s014/`, `mut.py`, `mut.txt`, `m.json`, `x1.json`, `x2.json`, `X*.log`, `run1.log`, `obs.txt`, `edge/`, `.vite/`. No repository file was changed.
