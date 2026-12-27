[EDITORIAL] 8b06ccfa10f7049033a9a76e28bf352a3d9b0862

# Gate 2, one implementation review: #2924 + #2580

## Summary

- No blocking finding. None of the eight failure scenarios could be produced from the code.
- Two EDITORIAL findings: one missing test, and the PR body that is still the early draft. Neither changes behaviour.
- **Open caveat:** CI run 52060545543 on this commit was not finished when I last looked. "Check, build and release check" (the type check), the Node smoke test, the Rust check and the bundle smoke test had passed. The six unit-test shards and the Docker check were still queued or running. Merge only once they are green.
- No app, device or PC row was run by me or by anyone before me.

## Findings

### 1. EDITORIAL, fix-in-this-PR, not blocking: no test for Quick Chat reopened during a pending move

- **Steps:** press "Open full chat" while the full chat is not mounted, press the Quick Chat shortcut within 5 seconds, then press Esc.
- **Today:** correct. `quickChatShows()` in `src/lib/Utility/readAloudState.svelte.ts` calls `endMove()` first, so the later Esc is a close.
- **Gap:** with that one call removed, all 137 cases of `readAloudState.auto.svelte.test.ts` still pass (executed, mutant C). My random-order probe fails with "sound after close". A later edit could therefore let Esc leave the sound on for up to 5 seconds, against MC-16971, unnoticed by that suite. I did not run mutant C against the component suites.
- **Smallest fix:** one case in "the move from Quick Chat to the full chat": reading at `playing`, `rig.detach()`, `handOverReading()`, close, attach Quick Chat again, close it without a handover. Expect the session stopped once and `quiet` called once.

### 2. EDITORIAL, fix-in-this-PR, not blocking: the PR body is still the early draft

- The local `pr-body.md` says that the Quick Chat controls and the review are still to come. I read that file, not the live PR text.
- CHECKLIST.md "For the PR body" and the Risks section of the plan still have to go in. The "Dependency on #3040" paragraph stays out, because #3049 is merged.
- **Smallest fix:** update the body before merging, and add the known limitation below.

## Non-blocking notes

- **Known limitation, one line for the PR body:** a voice test started in the manager's Voice section is not stopped by the tray. `onTray` stops only the readings this module owns, and `previewVoice` starts its own. It speaks a short text the user typed and then ends. Source reading only.
- **Two more edges the auto suite does not pin.** Both survived in `readAloudState.auto` and in my probe; I did not run them against the other suites. No action needed.
  - Mutant A removes the cover rule after a move that times out over a covered screen.
  - Mutant B removes the pending-move guard in `leaveReading()`.
- **Mutant D is not a gap I can show.** Setting the record at the hand-over without asking whether the session is still live also survived, and I found no order in which it matters.

## The eight scenarios

| # | Result | Basis |
|---|---|---|
| 1 Sound with no Stop, or after close, tray or leaving | Not produced. Close, tray and detach stop the session synchronously, and later starts are dropped by `autoGen` and `manualGen` | Probe, source, T12, T13, T16 |
| 2 Read twice or requested again | Not produced for a heard part. An unheard first sentence can be requested again after a cover, which the plan accepts | Probe, T8, T9, T15 |
| 3 An old report starts to speak | Not produced. A hold is made only from a live `final` event, and `isCurrent()` is asked again on return | Source, T30 |
| 4 The run, its save or the keep-alive changed | Not produced. `quietLiveReply()` only bumps a counter that two event literals read. The keep-alive still reads `document.visibilityState` | Source, T13, T17, T25 |
| 5 A wait, move or record that never ends | Not produced. The move ends on arrival, on a new Quick Chat or at 5 seconds. Each wait ends in a `finally`, and its end function works once | Probe (move), source, T11, T24 |
| 6 Tray state wrong for good | Not produced. The listener comes before the query, an event wins over the answer, and a failure counts as visible. A login start and a reload are answered by the query | Source, T21, TR1. Real window calls unproven |
| 7 Notices missed or doubled in the tray | Not produced. Finished replies follow `isPageVisible()`. A question that parks posts its own notice before the tray notice is decided | Source, T22, T24, `utilityReplyNotice` |
| 8 Wrong level for the view | Not produced beyond the accepted limitations. The surface is read when the event or tap arrives, and early work is judged again when Quick Chat opens | Probe, T5, T33 |

## Executed evidence

All runs used the worktree at this commit through `lightrun.mjs`. The tree was clean afterwards.

- **Targeted suites:** 4 files, 196 passed (`readAloudState.auto`, `QuickChatCompact.voice`, `UtilityScreen.covered`, `utilityWaitingNotice`). Then 44 files, 1,094 passed: Quick Chat, App layer, tray state, on-screen and notice suites, conversation, keep-alive, reminders, Voice settings, languages, lazy graph, slash commands.
- **Random-order probe (mine):** 400,000 sequences of 34 steps, with no violation.
  - It ran 190,998 sessions, 73,309 of them heard, with 3,551 reads after a return and 100,018 moves.
  - Steps: attach, close, move, cover, tray, send, stream, finish, Stop, held preparations and time.
  - Checks: no sound in the tray, after a close or with no view; no reply read twice; no quiet reply started; each preparation uses the level of the view shown; the bar matches the sound; every move ends.
  - Limits: fake sessions, no voice edits, and no manual readings inside the sequences.
- **Own mutants:** applied in memory only, so no repository file was written.

| Mutant | Break | `readAloudState.auto` | Probe |
|---|---|---|---|
| A | No cover rule after a timed-out move | survived | survived |
| B | `leaveReading()` ignores a pending move | survived | survived |
| C | Quick Chat's attach does not end the move | survived | killed |
| D | Record set without asking for a live session | survived | survived |
| F | A covered screen counts as shown | killed | killed |
| G | Record cleared without comparison (C1) | killed | killed |
| H | Closing Quick Chat does not end the automatic reading | killed | killed |
| I | The 5-second limit ends nothing | killed | killed |

## Checklist and other checks

| Item | Result |
|---|---|
| C1 | Met. `release(mine)` compares the object; mutant G is killed |
| C2 | Met. The header comment states the invariant as written |
| C3 | Met. A rejected `openFull()` is logged and the manager opens |
| C4, C5 | Met. The rows use the exports of #3049, and a silenced reply is still announced once |
| C6 | Met. `isChatOnScreenOrInTray` is one new function; `chatViewShowing` is untouched |

- **Earlier type errors:** the previous CI run (bc0482d31) had three. All three are fixed here, and the type check job passes.
- **Lazy graph:** no speech file is in the static graph of the Hybrid screen or of Quick Chat (`speechLazyGraph`, passed).
- **Formats:** the diff touches no backup, storage, `voiceDoc` or `voiceStore` file. `quickChat` already accepted these four values, so the voice file and `.bin` are unchanged.
- **Strings:** both new keys are in all 8 locales, `levelKept` is gone everywhere, and the locale suites pass. I read the lines for sense in context; I am not a native check of each language.
- **Line endings:** consistent in every changed file. `replyNotice.svelte.test.ts` stays LF, as on main.

## Not checked

- PC rows P1 to P8 and device rows D1 to D5.
- Real Tauri `isVisible` and `isMinimized`, a real toast in the tray, and anything on macOS or Linux.
- The Rust tests were not rerun by me; I read the code, and the Rust check passed in CI.
- The coders' own mutant tables, apart from the overlap with F to I. I read their reports as claims.
- No local type check, because the brief forbids pnpm.

## Artifacts

In `C:/Users/yoonc/AppData/Local/Temp/risu-b715/speakerown/gate2/`: `result.md`, `fuzz.ts` (the probe), `scratch.config.mjs`, `muts.json`, `run.sh`, `stats.txt`.
