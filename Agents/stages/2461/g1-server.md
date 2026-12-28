[REJECT]

# Gate 1, round 1: a schedule on the server changes characters and settings (#2461 part 4)

Plan: reports/plan-r2.md. Source: worktree irissrv at 76085744c, no code changed. S = src/ts/process/utility/schedules, I = src/ts/iris, C = src/ts/process/utility/conversations, N = server/node.

## Summary
- One finding blocks, and it is small. When the page can't ask for the permission (lost connection, lost take), the plan says the remaining cards are simply left for later. The shipped loop instead writes "the permission for this is off, or the schedule was changed" on every remaining card and saves it. I ran this and saw it.
- The fix is a few lines in S/runCardApply.ts plus test rows. The design stands: separate record, take, one save for change and mark, newest wins, `noLocks`.
- Three editorial findings: one text is wrong for greetings, T1 doesn't prove what the plan says it proves, and the known limitations need two corrections.
- Core rule: no saved data is at risk, no key leaks, no outsider gains power, and the app can't get stuck.
- No open new-risk holds and no Maintainer questions.

## Findings

### F1. SUBSTANTIVE (defect, plan-level: yes), fix-in-this-PR: "couldn't ask" is saved as "permission is off"
Plan sections: step 11 (`readAuth`), steps f and g, "Exact lines for lane A", T12.

- **Contract:** A13, "A lost connection while permission is asked does not count as 'off'". Step 11: "The rest is left and the record stays, so a lost connection is never taken for 'switched off'". Invariant 4: a page applies only while it holds the take.
- **Source:** in `applyCards`, S/runCardApply.ts, `revoked = auth === null || ...`, then `left = 'permission'` for this card and all after it, then `noteHybridCardLeft`, which writes the reason into the chat and requests a save. `unsure` lives in the caller, and this loop never sees it. The plan's exact lines for this file only add `skip`.
- **Executed:** probe P1, two cards, `readAuth` answers null on the second as the plan describes. After the first pass, card 1 is applied and card 2 is stored as `{"kind":"pending","left":"permission"}`. A good second pass then applies card 2.

Reachable states:

| Case | Steps | Likelihood | Effect |
|---|---|---|---|
| One page, connection drops | Open the page with two or more cards waiting; the connection drops while they apply | occasional | The reply says the permission is off. It isn't. Goes away with the next good pass: about 15 s, or the next visit if the page is closed |
| One page, second intake pass | `listOutcomes()` in S/nodeIntakeHost.ts sets `cache = null` until the new list is there. `outboxTake` uses that cached `restoreGen`, so it would answer `unavailable`, which sets `unsure`. The cards pass isn't awaited, so a `visible` or `report` pass can start beside it; the notice viewer polls every 5 s and calls `onRevision` when the state changes | normal to occasional (inferred) | The same false line, with no connection trouble at all |
| Two devices | A phone is locked for over 60 s midway. A PC takes over, finishes and removes the record. The phone wakes and its next `readAuth` finds the take lost | occasional | The phone writes notes into the same chat on an old tree, without the take. "Both changed this chat" is then likely (inferred). Choosing the phone's side can bring a finished card back as pending |

- **Loss:** nothing permanent. The user reads something false about a permission, and may get a question the take was meant to prevent.
- **T12 does not catch it:** "record stays, applied on the next pass" also holds with the false line stored.
- **Closure condition:**
  1. When `readAuth` can't get a clear answer, the run of cards stops and writes nothing: no `left` on the current card or on later ones. For example `readAuth` may answer `'stop'`, and `applyCards` returns. A clear "off" keeps today's behaviour. The desktop never answers `'stop'`.
  2. The new lines are in "Exact lines for lane A", because irispause owns that file.
  3. The take is renewed with the `restoreGen` of the pass's own list, not with the host's live `cache`. The same for the `consume` in step h.
  4. Tests: T12 asserts that the remaining cards carry no `left` after the failed pass. A new row: take lost after card 1, the first page writes nothing more to that chat. A new row: a second intake pass starts during an apply, all cards are still applied and none says `permission`. A mutant puts the `permission` note back for "couldn't ask".

### E1. EDITORIAL, fix-in-this-PR: the text about lists is wrong for greetings
`cardAppDataRepeatNoteServer` says "a later change to the same entry can stay a suggestion". A greeting card is compared with the whole list (`beforeFactsOf` takes the full `snapshot`), also when it only adds one. So if three nights each add a greeting before a visit, only the first is made. The others read `changed` and offer only Discard.

Executed (probe P2, two greeting adds made against the same list, in one run): the first is applied, the second is left as `changed`, and the list is `["g0","night 1"]`. That three separate runs behave the same is inferred from the same comparison.

This is within MC-17580 as the plan reads it; only the text and the limitations list need to say so. Suggestion for the last sentence: "In lists (lorebook, regex, scripts), a later change to the same entry can stay a suggestion in its reply. For greetings, that goes for any later change." Preset prompt templates also compare the whole list (read, not run). Add one T23-like row or a limitation line for greetings.

### E2. EDITORIAL, fix-in-this-PR: T1 does not prove what "Premises" says
The plan says T1 proves that the app-data readers and the "Always" list load in the hidden browser. Its fixture is one persona proposal, which reads neither a character nor the "Always" list. Add a proposal for a character that is closed (a placeholder) and set to "Always". By reading, this path works there without a save; L3 would otherwise be its only proof, by hand.

### E3. EDITORIAL, fix-in-this-PR: known limitations and premises
- Missing: two visible pages that import the same reply at the same moment can meet the "both changed this chat" question, as recorded for checklists (g1-checklist-server.md, E1). Cards make it a little more likely, because one page's turn gets cards and marks in several saves. L2 expects "no question", so it should name the case it tests: the reply is already in both pages, or only one page imports it.
- Wrong: "v0.1.6 ... its tag is not in this checkout". It is. I read it, and the inherited statements hold (point 9 below).

## Maintainer questions
None.

## Non-blocking improvements
- A page that gets the take but can't prove its tree current renews it every 15 s and keeps another page from applying. Rare. Let go of the take on `later`, or prove the tree once before taking as well.
- Step h should name the `before` count it gives `saveAndWait`, as S/checklistIntake.ts does where nothing was written.
- A later record whose body the server refuses for a passing reason (429, 500) counts as unreadable, so an older card may go first. Rare; treat only a clear refusal as unreadable.
- `cardAppDataNoteServer` could say that changes are made at once while a page is open.
- A very long reply is shortened to leave room for its cards even if the cards then fail to post. Rare; one line in the limitations.

## Answers to the brief's points
1. **Once only: holds.** Change and mark share one save. A page closed at any step a to h either finds nothing stored, or finds the cards with their marks and goes on. Decided cards are never applied again. A created character can appear twice only after a server restart, or with a page frozen or offline for over 60 s around an unsaved create. Both are disclosed, rare and recoverable through the trash.
2. **Save and mark: holds.** The record leaves only after a covered save, or once the reply or chat is proven gone. "Both changed this chat" comes up more often than today in the two cases of F1 and E3.
3. **The reply: holds.** Steps give way first, and a turn that is still too full stores no cards. The posted text is cut only by the turn limit with cards counted, as on the desktop.
4. **Races:** the second intake pass is F1. An export or a restore makes the cards wait (`appBusy`). The reply's own import comes first in the same pass. The 15 s retry runs only while the page is visible and a record waits. It costs a few requests against a limit of 600 a minute, and ends once the record is settled.
5. **Hidden browser: holds by reading.** Closed characters are read as copies, modules are held in memory for the call, and the "Always" file is readable with the runner's key. `restoreArchivedForWriteQuiet` runs only on the visiting page. I found nothing the guard refuses that would fail the run. E2 asks for the test.
6. **Permission: holds.** A one-time schedule's arm stays after its run. An edit makes a new hash, so its cards are left. All schedules off, "Always" removed and another epoch are each checked again before each card. Changes between that check and the write are limited to the moment of one card. No card is made after a permission was seen as gone.
7. **MC-17580: holds.** Only the skip sets `overtaken`; for every other card the added condition is always true. The write step still compares with the text the card was read against. Apply on an old screen can replace text changed elsewhere; the plan says so, and Undo brings it back. "Which later cards count" covers the unreadable, held and switched-off cases.
8. **MC-17581: holds.** `noLocks` comes only from `claim:unsupported` on a non-Tauri page, so only where `navigator.locks` is missing. Beyond the lost Undo I found no risk to saved data: the write takes the normal save path.
9. **Older versions: holds.** The v0.1.6 server refuses the new kind on post and lists a stored one as `unreadable`, kept. The v0.1.6 page counts it as a stray, still imports replies, and ignores an unknown `left`. The base behaves the same.
10. **Outside input: holds.** Tool, target and arguments go through the card reader, and the proposal is rebuilt by the tool's own code on the page. The record grants nothing.
11. **Others unchanged: holds,** provided the summary filter in `importSetAside` excludes cards, as step 6 says. The change F1 asks for must leave the desktop as it is.
12. **Texts and tests:** see E1, E2 and F1 (T12). By reading, T1, T2, T3, T19 and T26 fail on the base for the stated reasons; I did not run them. The two "pages" of T7 share one page state in the test, so only L2 really shows an old tree.
13. See the next section.

## Simpler path (advisory)
None found that keeps the requirements. I looked at applying single-value cards newest first and marking an older one only after the newer was really made. That would remove the table "Which later cards count" and the "neither is made" limitation. But lists, creates and deletes still need oldest first, and a pass that was cut off still needs the mark, so it isn't clearly simpler. The take is justified: page locks don't reach another device.

## Evidence
**Executed** (scratch copy of 76085744c outside the repository, shared node_modules, `NODE_OPTIONS=--no-experimental-webstorage`, through lightrun.mjs): `vitest run .../schedules/tests/g1probe.test.ts -t G1PROBE --maxWorkers=2`, exit 0, 2 passed, 30 skipped. The probes only record what happens, they assert nothing; the evidence is g1probe.out. They use the shipped `applyRunCards` on the desktop rig with a `readAuth` that answers as the plan describes. The plan's new code doesn't exist yet.
- P1: F1. P2: E1.
- P2 also proposed two lorebook adds. The first was applied. The rig refused the second at proposal time, with three cards already held, probably its card limit. So nothing is shown here about repeated lorebook adds.

**Read:** the files the plan names in S, I, C and N; the notice viewer and the Node boot; `git show v0.1.6:` of scheduleOutbox.cjs, nodeIntakeHost.ts and irisCards.ts; the rulings and stage files named in the brief.

**Inferred, not run:** the second and third rows of F1's table, the hidden browser path, and the R rows failing on the base. No type check, build or running app was used.

## Artifacts
- C:/Users/yoonc/AppData/Local/Temp/risu-b715/irissrv/g1probe/ : g1probe.test.ts, g1probe.out, g1probe.log (last run).
- The scratch copy was deleted, its node_modules junction first. No repository file was changed.
