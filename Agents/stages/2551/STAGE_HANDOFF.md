# #2551 + #2552 stage handoff: Iris E3 fixes (Android open-character target, Stop reply on the app-data question)

Branch `claude/irisfix` off origin/main `baed75427`. PR `Closes #2551, closes #2552`, `Refs #2374, #2377, #2150`. MC-14560..14564 in `Agents/mc/irisfix.md`. Plan: `PLAN.md` here (rev 3 amendments override earlier text).

## Done
- #2551: opening Hybrid from an open character's plus sheet binds that character (session state, `appDataReading.svelte.ts`) as the target of app-data runs on the Utility screen; a "Reading {name}" chip (shown only while the assistant has Read app data on) clears it. The bound card is a target only: it is read without a question, every other character and every private card still asks. A selection wins over the binding. An unresolvable binding (trashed, deleted, duplicate chaId, group) is cleared for good by an effect in `UtilityScreen.svelte`. Leaving the screen clears it. A run that took the binding drops the target the moment the binding changes (epoch counter, any bind/clear, even the same chaId), for good, including the run's Iris target when still the initial one.
- #2552: the app-data read question has a third button "Stop reply" (`alertConfirm` option `stop`, `alertData.stopLabel`): it aborts that run, resolves false, grants nothing. Back stays No; Enter stays Yes; the 400 ms answer guard covers it.
- 3 `en.ts` keys plus 7 locales (translator).

## Known limits
- A failed screen load after a granted plus-sheet entry leaves the binding until the next entry that is not the plus sheet clears it.
- `app_read_chat` of the dropped card refuses (fail closed); `app_read` and `open` ask.
- Stop stays hidden under the token-cap, delete-oldest and tool-approval questions (MC-14562, follow-up issue).
- Gate 1 closed after two REJECT rounds by adopting the reviewer's specified closures (rev 3) with no third Gate 1 pass; Gate 2 re-checks them.

## Device rows OWED (Note 9 only, lease + adbg guard, one device-runner per run; not run)
E3-1: plus sheet Hybrid over an open character, Read app data on: chip shows, Alice read unasked, Bob asks, clear chip then Alice asks. E3-2: Stop reply on the question: reply stops, nothing granted, 360 dp layout of three buttons. Private card row needs an imported private card.
