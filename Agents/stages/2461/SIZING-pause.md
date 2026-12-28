# Sizing packet: #2461 part 3, paused runs keep and apply their cards (desktop)
Base 76085744c. S = src/ts/process/utility/schedules, U = src/ts/process/utility/conversations, I = src/ts/iris.
READ = seen in source by the orchestrator; reopen what your design rests on. OPEN = you settle it.

## Trigger
READ. S/unattendedRun.ts `loadAppData.register` returns no sink when `run.earlier` is set, and `propose` is off, so a part that goes on suggests nothing. The first part's drafts live only in its loop: S/scheduledRun.ts `pauseApprover.build` doesn't ask for them, so they are lost when the run pauses.

## Facts
1. READ `readStoredEntry` (S/pausedCall.ts) rebuilds the entry by known members: a new member is dropped until it is added there. `readRequestPause` and `writeToolPauses` keep unknown members. `list` strips `run`, `args`, `view` only.
2. READ `readToolPauseItem` reads an entry over 1 MiB as `unreadable`: it is then never acted on or removed. `tooLarge` limits args, view, group and run, but would not count cards. So cards need a limit that is checked before the write.
3. READ The sink lets the cards of a reply take half of `turnBudget`, which follows a user setting. An entry must hold them within fact 2.
4. READ The landing header is limited to 32 KiB, so cards can't travel in it. `finishCheck` hands the landing the stored entry, but after a part that went on the entry holds only the cards of the parts before it. OPEN: how the later part's cards reach the landing (e.g. an optional argument of `finish`, or a write to the entry first). `NodePauseSeams` is shared with the server.
5. READ Landings without a reply come from: `endWaiting` (expired, denied and can't go on, schedule changed, cut off by a closed app), `runResume`'s record, `runDenied.land`, `landWithout`, `endStopped`. All must keep the cards (MC-17530). A landing whose conversation or schedule is gone discards everything, as today.
6. READ A part that goes on can have no app data: the switch or the assistant's reading was turned off, or a plugin model takes the tool-free loop. The earlier cards must still land, as cards.
7. READ `scheduledPairOf` gives the landed turn the id `<record key>/a`, not `pageReplyId`; `holdRunCards` names `pageReplyId`. The folder Undo relies on the run's id: check whether anything of the cards' Undo does.
8. READ `PauseLandingDeps.report` is `reportPageRun` and runs only when there are notices; `applyRunCards` is called only by `pageReport` in S/scheduledRunBoot.ts. The landing must start the apply itself, after its covered save, without waiting for it.
9. READ A landing may run twice (`exists`, a failed `finishRemove`, a later pass). Card outcomes are stored in the turn, so a second landing must not reset or re-apply them.
10. READ A part that goes on sends the schedule's message again with `continuationNote`: a list of done, denied and called rows. Without a line about the suggestions already made, the model will probably make them again, so an "add" could be applied twice. OPEN: the note, and what an equal draft does.
11. READ `cards()` also calls `holdRunCards`; reading drafts at a pause needs a way without that effect.
12. OPEN The assistant's `readsEpoch` at the first part against the one now: earlier cards were made under the earlier one. Part 2 ends the permission when it changes.
13. READ `importScheduledPair` bounds the turn; `continueRun.deliver` bounds the reply text before, without the cards. Check that the reply text and all the cards fit, and that text isn't cut more than for an ordinary run.
14. READ `appData` isn't part of the arm hash; saving the schedule changes `updatedAt`, so `resumeCheck` refuses the run ("schedule") and it ends without a reply.
15. READ v0.1.4 (5c72b686f), v0.1.5 (038304591) and v0.1.6 (85fd31b75) don't contain S/toolPausesFile.ts: it came with 4ff6a634c, which is in none of them. So no released version reads or writes the desktop pause file. Confirm that none of them deletes unknown files under `consent/`, and say what they do with a landed turn that holds `irisCards` (part 2's records say it is kept).
16. READ The Node server's entries have no such member and its route drops unknown ones. The server is part 4, not this one.
17. READ `full: true` on the turn's member shows `language.iris.cardsFull` in IrisTurnCards.svelte. Cards that don't fit the entry must be named to the user. OPEN: whether that text is true for them or a new one is needed.

## Rulings
MC-17390, 17391, 17392, 17470 to 17473 (Agents/Maintainer-Context.md), MC-17530 (Agents/mc/irispause.md), core rule MC-17060.
What must hold (ticket): permission read again when the run goes on and before each card, also after a restart; a switch turned off leaves cards. Change and "applied" mark in one save, as in part 2. Nothing edited meanwhile is overwritten. No card twice, also when the app closes between the parts. Limits of the entry and the turn hold. `cardAppDataPauseNote` is removed in all 8 languages.

## Neighbours
Part 4 (worktree irissrv, server) runs now and plans lines in S/unattendedRun.ts and S/runCardApply.ts. Its plan: C:/Users/yoonc/AppData/Local/Temp/risu-b715/irissrv/reports/ (newest plan-r*.md). Read it only to avoid a clash; keep our edits there small and additive.
