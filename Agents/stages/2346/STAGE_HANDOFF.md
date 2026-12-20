# #2346 scheduled runs L7 "Run now" and "Done (by you)": stage handoff (engine)

Branch `claude/runnow`, base origin/main `6bf8f100e`. Rulings MC-14050..14055 in `Agents/mc/runnow.md`. PR body: `Refs #2346` and `Refs #2150` (engine only; the UI stage follows, so the ticket is not complete).

## Completed
- **Ledger.** `scheduleLedger.ts`: `BY_YOU_REASON`, `RUN_NOW_SKIP_REASONS` (paused, needs-confirmation, preset, cap-runs, cap-tokens, prompt-too-long), `isDoneByYou`, `isRunNowOutcome`. "Done (by you)" is state `done` with reason `by-you`; the state union, state file v1 and claims v1 are unchanged (MC-14052).
- **Port op `resolveByYou`** on both ports: state-file CAS in `scheduleClaimPort.ts` (`resolveByYouInStateFile`; never `newEntry`, `prior` kept, `reported` dropped, no switch/day/caps) and Android `SchedClaims.resolveByYou` under the claims lock plus `SchedBridge`/`BridgeScope` wire op (MC-14053). `nativeClaimPort.ts` tries the host first and falls back to the state file only when the host answers `absent`.
- **Eligibility and command.** `scheduleRunNow.ts` (`runNowEligibility(RunListEntry)`) and `runCommands.runNow(target, send)`: guard the item, fresh snapshot, send, record only after the message is stored (MC-14051/14055), no `sched` mark, a pending-key guard against a double tap. A send that stored no message (`saved:false`) or was refused records nothing.

## Gates
Tier 2, critical contracts. Plan r1 `PLAN.md`; Gate 1 `g1-r1.md` [EDITORIAL], folds in `AMEND.md` (N1-N4). Stage A and B by Sonnet coders (`impl-a.md`, `impl-b.md`). Gate 2 (opus-reviewer) `g2-r1.md` [REJECT]: one substantive finding (5 `svelte-check` type errors from the diff), fixed in `fix1.md`; no re-review, its closure condition was executed by the orchestrator: svelte-check 0 errors and the targeted files pass. All integrity attacks (F-a..F-c, 39 of 40 mutants killed, M11b equivalent) held.

## Tests
`node node_modules/vitest/vitest.mjs run src/ts/process/utility src/ts/bootstrap src/ts/android`: 276 files, 5930 passed. svelte-check 0 errors (9 warnings, none in this diff). **Kotlin was never compiled or run (no JDK here): CI `android-jvm` is its first execution**; MK1-MK8 are argued from test text only.

## UI wiring list (for the separate UI session; do not read `runCommands` internals)
1. Per run row from `listRuns()`: call `runNowEligibility(entry)`. Show the button only on `ok`; hide it when `runnerStatus()==='no-host'`. Show "Done (by you)" when `isDoneByYou(entry.last)`. UI owns all copy (ui-copy skill) and `en.ts` plus 7 locales.
2. On tap: `runNow(target, async () => (await openUtilityConversation(target.conversationId, confirmDiscard)) === 'opened' ? await sendUtility(utilitySelection.presetId, target.text) : null)`. The Run now turn is an ordinary attended send (normal tools; say so in the card).
3. Results: `ok` refresh the list. `{sent:false, reason:'not-sent', send}` show the send's own refusal message; the run stays offered. `pending` ignore. `resolved|changed|already-done` refresh (state moved on). `not-ready|state-unreadable|sealed|store-refused|unsupported|absent` show a generic "can't run now" copy. `{sent:true, reason:'not-recorded'}`: the message was sent but not marked; with `code:'resolved'` it was settled elsewhere during the reply and is not offered; any other code it may be offered again (a second tap sends a second message, so word it).
4. No new event; refresh the list after any result. Node and a plain browser have no Run now (MC-13676; no state file).
5. #2393 may edit `runCommands.ts`: serialize or rebase.

## Leftovers
1. Device row (Note 9, leased, synthetic data, own Wi-Fi grant): Run now on a native missed row marks it done and no later missed notice appears; blocked until #2393 mounts the report listener (MC-13591, MC-13937). Owed.
2. Kotlin first run in CI; if red, fix on this branch.
3. Crash window: the record is written after the whole reply (sendUtility resolves at run end), so a crash mid-reply may offer Run now again (one duplicate send; MC-14051). Hook `onUserTurnStored` in `sendUtility` would shrink it (plan O1, not done).
4. Two pages on one profile could both pass the fresh check and send twice (not proven reachable on Android).
5. Pre-flip state-file entry resolved through the fall-back leaves no host row (existing limit).
6. Node state file follow-up (scope cut, MC-14054): lane A to name the issue.
