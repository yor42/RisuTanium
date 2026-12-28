[EDITORIAL]
Commit read: 0466f0659fb50cd0fbb35ce0ff389b752e3b77a8, changes since 866507d5e. Gate 2, round 2, #3058 L48, opus-reviewer.

## Summary

F1, F2 and F3 are fixed. No saved data is at risk, nothing leaks, nothing gets stuck. One sentence of the handoff is wrong (E1); it needs no new review. The six unit shards of PR CI were still running when I last looked.

## Findings

### E1. EDITORIAL, fix-in-this-PR. The handoff says `storeRunSummary` "compares no times"

`Agents/stages/3058/STAGE_HANDOFF.md`, Part 3, "One request, two stores". `sameSummary` in `runSummary.ts` does compare `createdAt` of the earlier summary, for equality, together with `through` and the text. The server part must carry that value in its record, and this sentence tells its author the opposite. Suggested: "It never decides by time which summary is newer; the earlier summary must be the same one, `createdAt` included."

## Answers to the brief

1. **F1: fixed.**
   - **Never a removed turn (executed).** My random test runs 60 chats of 30 steps against the real store: normal pairs, capped pairs, two user turns before a capped reply, two replies in a row with the last one capped, unanswered and stopped turns, scheduled summaries, typed summaries and Continue. 234 scheduled summaries were stored, 83 of them beside a kept pair. Continue ran 81 times, 70 of them with a summary stored. No summary was lost.
   - **New capped reply after a stored summary (executed, through the runner).** Continue sends the summary and the new question, and `through` stays `t4`.
   - **Pair partly behind an earlier summary.** `summarySourceOf` answers null (executed), so nothing new is stored. I found no order of events that stores a summary ending at the pair's own user turn: every reply is stored after its own new message.
   - **Closure test.** With the `runSummary.ts` of 866507d5e it fails for the intended reason: Continue sends the old turns and not the summary. "A run that goes through" and two unit tests also fail there. All pass on this commit.
   - **Gain.** Right. In all 234 cases the messages `planRunSummary` counts as kept are exactly the ones left after the store, apart from the new summary itself.
   - The rewritten comment of `continueCapped` is true.
2. **F2 and F3: done, no effect on arming.**
   - The hash is still `scheduleArmHash(raw, model)` with the same two values. The new `model` member is added beside it. By reading, only `prepareRun` uses it; no caller stores or sends the whole object.
   - The card reads the context size with the same call and the same model as the run. The Android line goes with the note.
3. **Mutants.** I checked four (A, C, G, J), two in each of two copies. Each is killed by the test named for it, with the failure the coder reported.
4. **Locales.** All 42 strings have the meaning of `en.ts`. The button name equals `utility.compactNow` in all seven. The words for summarize, preset, context size and AI provider are those each file uses already. `localeParity` passes. I am not a native reader of all seven.
5. **Handoff, Part 3.** True apart from E1. Checked: order of the steps, the 80% and 20% rules, the single `note` counter in `runClaimed`, the server skip in `staticReason`, no card note on a server page, the known `needs` tokens, usage not written by the server runner, base and merge commits, PR number.

## Known limitations (no change asked)

- If the app is killed after a paused run asked its question but before its message was taken out, a summary made in that gap could still end at a capped reply once the message goes. The app takes the message out before it starts any due run, so this needs a second failure. "Compact now" has the same gap on the base.
- The card reads the context size once per opening. If model data loads later, the note is missing until the card is opened again.

## Maintainer questions

None.

## Evidence

- Snapshot: `git archive` of the commit in scratch; the second copy differs only in `runSummary.ts` from 866507d5e. All runs through `lightrun.mjs`, `--maxWorkers=2`, synthetic data, no device, no provider.
- This commit: `runSummary` and `runSummaryRun` pass. So do `runCommands`, `scheduleRunCardSummary`, `localeParity` and `scheduleModuleGraph` (128 tests).
- My first version of one probe failed on this commit because it did not reload the open chat after writing to the store. That was a fault of the probe. Corrected, it passes here and fails on the old module.
- Types: not run by me. The CI job "Check, build and release check" passed on this commit (PR #3118).
- Not repeated: everything accepted in round 1.

## Artifacts

In `C:/Users/yoonc/AppData/Local/Temp/risu-b715/schedsum-g2r2`: `prep.py`, the two test files with my probes (`probe_*.test.ts`) and the logs. The four copies and their junctions are removed. The worktree was not changed.
