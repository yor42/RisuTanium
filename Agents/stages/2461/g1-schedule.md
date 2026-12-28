[REJECT]

# Gate 1, round 1: PLAN-schedule.md (PR 2 of #2461)

Commit read: 656f9f6cc, from the frozen copy `irisauto/src-656f9f6cc`; Svelte 5.61.1 from the installed `node_modules`. The app was not started and no test was run. READ = opened in source, EXECUTED = run in Node, INFERRED = reasoned.
Path keys as in the plan (S, I, M, U, T).

**In short:** one behavior defect, in the delete stamp. The write path, save lock, permissions and run end held up against every attempt to break them. None of the three core-rule questions gets a yes: no saved data at risk, no leak, no stuck app. F1 blocks because it fails acceptance row A8 and part of MC-17391 in ordinary use. The correction is small and stays inside section 6; the design doesn't need to change.

## Findings

### F1 SUBSTANTIVE, defect, fix-in-this-PR (blocks approval of the plan): most deletes by a schedule would never be applied
- **Contract:** MC-17391 ("moving a character to the trash"), A8 ("unchanged character to the trash").
- **Gap (a), no stamp for a character named by id.** READ:
  - `DELETE_TOOL` in I/irisLifecycleTools.ts tells the model to "give a character id from app_list". It doesn't require `app_open_character`.
  - `deletableLookup().byId` (M/appdata/appDataOwner.ts) then returns the list slot, which for a closed character is the placeholder.
  - Plan section 3 holds a copy only "for the current target". Section 6 takes the stamp "from the loaded character or the copy". For this call there is neither, and "the card is left if the stamp is missing".
  - Steps: a schedule with the switch on is asked to clear out unused characters; the model calls `app_list`, then the delete with an id. With archiving on, the default, nearly every character is a placeholder at start. Likelihood: the normal way to delete. Loss: the card stays and is never applied.
  - A placeholder carries no license either, so the unattended refusal for private characters (section 2, T7) needs the copy here too.
- **Gap (b), the hash throws on many loaded characters.**
  - READ: `factsFingerprint` hashes `canonicalJson`, which refuses `undefined`. `setDatabase` sets `chat.activeStreamingDisplayOptimizationMode = undefined` on every chat it installs, and `process/index.svelte.ts` sets it again after a streamed reply.
  - EXECUTED: `canonicalJson` on a character with such a chat gives `CanonicalJsonError: undefined is not JSON`; after a JSON round trip it works.
  - Reached by: every character when archiving is off, any character loaded at start, any character that got a streamed reply since start. Likelihood: normal. Loss: the delete suggestion or its apply fails.
  - Even without the throw, the hash changes when such a character is put back and loaded again, because `isStreaming` and this field are never stored (`VOLATILE_CHAT_FIELDS` in store2/codec/chat.ts).
- **The tests miss both.** T18 says "also for a placeholder" but not that it is named by id and never opened. The fixture rule sends characters through the codec, which removes the field that throws.
- **Scope:** delete cards of a schedule only. It fails safe: no character is trashed wrongly.
- **Closure (testable):**
  1. For an unattended delete, the named character itself is loaded as a copy when it is a placeholder, whatever the current target is. The private check and the stamp both use that copy.
  2. The stamp is taken over plain JSON without the two volatile chat fields, besides `lastInteraction` and `trashTime`.
  3. T18 gains two cases, both trashed when unchanged: a placeholder named by id that was never opened; and a loaded character whose chat has the `undefined` member, stamped, put back, loaded again and compared.
  4. Two mutants: the copy is taken only for the current target; the volatile fields are left in the hash.

### F2 EDITORIAL, fix-in-this-PR: the reason given for `current: false` is wrong
Section 4 (Coder note), T23 and M22 say the 30-second timer can make `withCurrentTree` answer `current: false` although `judge` ran. It can't. READ: `abandoned` is checked right before `judge`, `judge` is synchronous, and after it only microtasks remain before the timer is cleared. EXECUTED on a small model of the lock and timer: a `judge` that runs past the limit still answers `true`. The real way there is `judge` throwing, for example an effect that throws inside `flushSync`; then the answer is `false` with the write done.
- The instruction to use a variable stays right, but the variable must be set **before** `flushSync`.
- T23 must use the throwing route. Written for the timer, it can only pass against a fake.

### F3 EDITORIAL, fix-in-this-PR: the warning leaves out chats
The run can read the character's chats and its attached modules, and the existing help text for "Read app data" (`assistantReadsAppDataHelp`) says so. `cardAppDataWarning` says only that hidden instructions can "pass on what it reads" and that the run "reads … characters". A person can't tell that private chat text is included. Name it, for example: "It reads and changes only characters set to "Always allow" for this assistant, and reads their chats and modules too." The rest matches the code: hidden instructions, passing on, what needs no permission. This is fixed by the text alone; no limit is asked for.

### F4 EDITORIAL, fix-in-this-PR: three records carry the wrong kind
- Open items proposes `Kind: product ruling` for three design choices. The maintainer made none of them. Choices 2 and 3 are recorded as design choices (docs/workflow/records.md, "Decision provenance"). Choice 1 is a maintainer question, see below.
- The server runner is listed as a scope cut that needs a follow-up issue. MC-17392 already rules that it is built after the desktop part, and #2461 stays open for it. Record it as the next stage, with no new issue.

## The three design choices
| Choice | Judgment |
|---|---|
| 1. A schedule doesn't trash the open character | **Maintainer question.** It limits what the switch does, and the rulings point the other way |
| 2. Limits count only the cards of the same reply | Designer's choice. Without it, three leftover cards would stop the schedule for good. The person's own limits still hold per reply |
| 3. Edits stay cards while a popup text editor is open | Designer's choice. It carries out MC-17390 ("it isn't overwritten") |

## Maintainer questions
**Q1 (policy-conflict).** If a schedule wants to move the character that is open on screen to the trash, what should happen?
- **Trash it like any other**, as long as nothing in it changed since the suggestion. This follows MC-17391 ("the same as "Auto-approve everything" in a chat", which trashes the open character today). The character closes in front of the person, and it can be restored from the trash.
- **Leave it as a card.** This is what the plan does, and it needs a ruling because it narrows MC-17391.

It holds only the open-character line in section 6, `cardLeftOpen`, and that case in A8 and T18.

## What I tried to falsify, and the result
**1. Save lock: holds.** READ `withCurrentTree`, `pass` and `attemptRun` in store2/saveLoop.ts, `withWriteLock` in globalApi.svelte.ts.
- A save attempt takes its snapshot inside the same lock as its commit, so `judge` can't run between the two.
- `writeIrisCardOutcome`, `writeLiveCharacter`, `trashCharacterBySlot` and `createCharacterFrom` never take that lock. `decide` only requests a save.
- A character that isn't selected is marked explicitly by `writeLiveCharacter`, trash and create, not by effects. Conversations are encoded in every pass. So both land in the same later commit.
- `flushSync` after an `await` is outside any running effect. If it throws, the lock is released in `finally`.

**2. Write grant: holds.** `resolveLiveTarget` is the only selection test under the Studio setters, and `applyStudioWrite`, undo and the second greetings resolve all pass through it. History slots, `whenReady` and `view().persisted` don't need a selection. With the order write, `decide`, `flushSync`, the grant is gone before effects run, so nothing else can write through it.

**3. Overwriting: holds apart from F1.** Copy and later load go through the same functions (`readUnit`, `checkUnit`, `applyStubStateOnRestore`, `applyCharacterDefaults`), so the fingerprints match. Other editors: the script form's popup close checks for changes; the module form drafts only the namespace, which cards can't change. Two rare gaps are listed under known limitations.

**4. Permission leak: none found.**
- The server runner calls `buildLoop` without open folders, so `serverFolder` is true there.
- Page permissions are looked up by conversation id, so a run id matches none.
- Only creating or editing a schedule writes an arm with `auth`. Restore, unbinding and deleting a schedule drop it.
- Delegated child runs aren't registered and get no app data.

**5. Run end: holds.** In `produce` the run ends before `saveAndWait`, and `done` needs `covered`. `pageReport` sets `replied` only for `done`. Nothing re-applies after a restart. The runner waits for one small read per card, so no save is blocked for long.

**6. Premises and later merges.**
- "Settling doesn't remove the arm" holds: READ, `writeScheduleArm(id, null)` is called only when a schedule is deleted or its conversation is rebound.
- `claude/schedsearch` doesn't change S/scheduledRun.ts since its merge base, so the added line fits.
- `claude/schedsumsrv` had no commits past 656f9f6cc, and its working copy of the S folder was identical to it when I compared. Its later work is therefore unknown; check the line again when it merges.
- The tolerance of the current card reader for unknown members is READ. The behavior of 0.1.3 to 0.1.6 stays INHERITED from inv-c; I didn't open those releases.

**7. Warning:** see F3.

## Can the required tests fail?
T1's premise is true: `runPromptMessages` passes no card notes today. The others can fail for their stated reason, except:
- **T18, T23:** see F1 and F2.
- **T13 for M13** (`decide` after `judge` returns): `decide` would then run a few microtasks after the lock is released, while the next save still awaits its first read, so the test may pass with the mutant in place (INFERRED). Put a real `await` in the mutant, or drop M13 as equivalent.
- **Missing:** nothing tests that a continued part offers no suggesting tools (section 1).

## Checklist for the coder (non-blocking)
1. The attended sink also takes `storedByTool` (delete, create). It must start at zero too, or one leftover delete card blocks every later delete.
2. A conversation without an assistant: say what `cardAppDataReadingOff` shows. `cardToolsOffNoteNoAssistant` is a model.
3. A card left because the history isn't `persisted` has no true reason text. `cardLeftUndo` says "too long", which would be wrong; use `cardLeftFailed`.
4. A6 has six cards in one reply; the default limit is 3. Raise it in the test.
5. `stamp`, `left` and `full` must be added to `irisCardsMember`, `irisCardBytes` and `readShape`, because `readShape` rebuilds items from named members.
6. Passing card notes in `runPromptMessages` also changes requests of schedules with the switch off, and of Android and server runs. It is right, but say so in the PR body.

## Known limitations to add (one line each in the PR body)
- For up to 100 ms after a popup editor closes, its text may not be written back yet. Rare.
- Text typed in a field that saves only on leaving it can overwrite a change applied meanwhile. Rare.
- The popup editor is also used for chat messages, so a message left open there keeps edits as cards.

## Simpler path
None found that removes a failure class. Reusing the save lock is already the simple mechanism, and simpler than an equality rule per list kind. For F1, one helper that returns the named character as a plain copy, for both the private check and the stamp, is smaller than special cases.

## Non-blocking improvements
The stamp hashes a whole character with all chats in one synchronous step while the save lock is held. I didn't measure it; try it once with a large character.

## Evidence and artifacts
- EXECUTED: `node --experimental-strip-types g1-schedule-cj.mjs` (imports the frozen `canonicalJson.ts`); `node g1-schedule-lock.mjs` (a model of the lock and timer, not the app's code).
- Both scripts are in `irisauto/reports/`; a copy of the first is at `/tmp/cj.mjs`. The repository was not changed.
- I compared the S folder of the schedsumsrv worktree by plain file read. A git command there was refused earlier by the isolation hook, and I didn't repeat it.
