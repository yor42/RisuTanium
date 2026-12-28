[EDITORIAL]

# Gate 1, round 2: PLAN-schedule.md (PR 2 of #2461)

Commit read: bc6d3039d, from the frozen copy `irisauto/src-frozen`. The app and its tests were not run. READ = opened in source, EXECUTED = run in Node, INFERRED = reasoned.
Path keys as in the plan (S, I, M, U, T).

**In short:** the plan can be built. F1 to F4 are closed, and MC-17473 is carried out. The new delete stamp held in every state and against every edit I tried. Two texts need a small correction, and neither changes the design. The three core-rule questions all get a no: no saved data at risk, no leak, no stuck app.

## Findings

### E1 EDITORIAL, fix-in-this-PR: two leave-as-card reasons can be untrue
- **`cardLeftPermission`, "the permission was turned off".** Section 5, step 1 also stops the rest when the schedule was edited or deleted, or when its state can't be read. READ: `readAuth` in S/scheduledRun.ts looks the arm up by its hash, so a schedule edited in what the hash covers reads as "no permission" even with the switch still on.
- **`cardLeftBusy`, "the app or this character was busy", when `judge` never ran.** READ: `withCurrentTree` in store2/saveLoop.ts also answers `current: false` when saving is stopped or parked, or when the store holds a newer state than this page. Only the 30-second wait means "busy".
- **Steps and likelihood:** a person saves the schedule, or saving stops, in the seconds between the reply and the last card. Rare. **Loss:** none; the card stays and only its reason is wrong.
- **Correction:** for example "Left for you: the permission was turned off or the schedule was changed", and `cardLeftFailed` when `judge` never ran.

### E2 EDITORIAL, fix-in-this-PR: MC-17473 is misquoted
- The requirements table and Open items (design choice 2) give the ruling as "no **work** in progress". The entry says "has no **reply** in progress".
- So leaving a delete as a card while a popup editor is open over the character is not a reading of the ruling. It is an addition by the designer. I see no objection to it: it protects text the person is typing and only postpones the delete.
- **Correction:** quote the ruling as written and record the popup rule as an added design choice.

## Closure of round 1
| Item | Result | Checked |
|---|---|---|
| F1, condition 1 (copy of the named character) | CLOSED | `namedCharacterCopy` doesn't depend on the current target. READ: `loadAdmitted` reads a placeholder as a copy and refuses a private one after the load. |
| F1, condition 2 (stamp) | CLOSED | See "The delete stamp" below |
| F1, condition 3 (T18) | CLOSED | Cases (a) and (b) are there, and (b) forbids a codec round trip before the stamp, which would hide the defect |
| F1, condition 4 (mutants) | CLOSED | M24 and M25, each with a test that can kill it |
| F2 | CLOSED | READ: a throwing `judge` ends as `current: false`. The outcome is set before `flushSync`; T23 throws; M22 has both variants. |
| F3 | CLOSED | The warning names chats and modules |
| F4 | CLOSED | Design choices are no longer called rulings; the server runner is the next stage without a new issue |
| Q1, MC-17473 | CLOSED | The open character is trashed and the switch's text says so. "30 days" is true (`TRASH_PURGE_AGE_MS`). For the quote see E2. |
| PR 1 as built, four conflicts | CORRECT | READ: `irisOutcomeFits` also checks the reply and chat size; `requireUndo` covers settings, personas and presets only; `planIrisDecision` takes a decided item; `jsonFingerprint` is the new name |

The designer rebutted nothing, so there is nothing to accept or refuse.

## What I tried to falsify
**1. The delete stamp holds.** EXECUTED: I built the stamp as section 6 describes it and compared it with a real encode, a real assembly and the steps a load does (`applyStubStateOnRestore`, `applyCharacterDefaults`).
- **Equal when unchanged:** 27 of 27 states, and equal again after a second save and load. Among them: streaming, finished streaming, `reloadKeys`, empty or malformed `alt`, no image, notes, tags or creator, wrong types in those fields, an old character with 11 fields missing, `undefined` and `NaN` values, no chats, chats without an id or with the same id, leftover placeholder fields, 900 messages.
- **Different after an edit:** 25 of 25 edits. Among them: message text, order and removal, new chat, chat name, note, variables, memory and modules, lorebook, regex, trigger, asset, emotion images, image, module list, tags, greeting order, an unknown field.
- **What it can't see** is no edit by a person: last use, trash time, `reloadKeys`, streaming state, and "missing" against "default".
- **Limit:** plain objects, not live Svelte ones, and no real put-back. T18 (b) covers that.
- Opening a closed character between suggestion and apply can fill old fields, so the card stays. That is the safe side and fits the listed limitation.

**2. Trashing the open character holds.**
- **A send in the same moment:** READ: `sendMain` registers its work before its first wait, so `hasWorkIn` sees it.
- **Unsent text in the composer** is kept by character and chat id, not in the character, so the trash doesn't clear it. **Unsent message edits** stay stored until the character is deleted for good (`reconcileChatDrafts`).
- **Studio text not yet written** is in the listed limitations, and the popup editor rule covers the long texts.
- **Groups:** a group's reply counts as work of the group, not of the member that speaks. The member can be trashed meanwhile, as with a press today. An open group stays open. No chat is lost.
- **Selection:** READ: `trashSlotsNow` clears it only if the trashed character is the selected one, and never picks another.

**3. `recallRunNotes` holds.**
- READ: both request builders await it before they build the request, for every part of a run. Without cards in the chat nothing is loaded, so such runs are unchanged.
- It loads a file of the app, not something from the network. A failed load only leaves out the lines.
- The end-of-run check still follows the wait, and memory is still checked in the same step as the request.
- The preparer's reuse of notes doesn't skip the load for new cards, because a changed chat list makes it recall again.

**4. The reasons:** true except for E1. `cardLeftUndo` fits what `irisOutcomeFits` measures.

## Maintainer questions
None.

## Checklist for the coder (non-blocking)
1. `applyHybridCard` can also answer `ignored` for reasons the table doesn't list, for example a preset held by a restore or a history that can't be edited. Give everything unlisted `cardLeftFailed`.
2. Load I/irisDeleteStamp.ts before the write step starts. That step can't wait.
3. If the stamp can't be built, refuse the suggestion with a true text.
4. A character that became private reads as `unusable` in `readIrisCard`, which would settle its edit card. Check for private before `applyHybridCard`, so it gets `cardLeftPrivate` as the table says.
5. `noteIrisCardLeft` changes the stored item, so drop the old cached card as `decide` does (`evictIrisCards`). This is only housekeeping: the cache key holds the item's content, so no stale card is served.

## Known limitation to add (one line in the PR body)
- The size checks before a run (`preflight`, `fitWaiting`, summary) don't count the new `[Note]` lines until the note module was loaded once. It is at most three lines per reply with cards.

## Simpler path
None found. One helper for the named character and one for the stamp is already the small form that round 1 asked for.

## Evidence and artifacts
- EXECUTED: `scratch-g1-r2/probe.ts`, bundled to `probe.mjs` with the installed esbuild 0.27.2 from the frozen source.
- Not run: the plan's own tests and mutants; they don't exist yet.
- I ran one git command in the worktree (`rev-parse HEAD`, bc6d3039d) and read none of its files. The repository was not changed.
