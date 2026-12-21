# #2553 sizing (DV-13): open conversation does not follow a native scheduled run

Tier 2, critical (run lifecycle, intake/commit order). Base origin/main baed75427. Rulings MC-14570, MC-14571 (`Agents/mc/openview.md`).

## Trigger (device, `Agents/stages/rowsweep2/A3-result.md`, `A4-result.md`)
Native job run, app opened 16 s after the request, watched to reply + 10 s: no mirror line, no Stop, no turn/reply in the open Utility conversation; reply stored correctly, one request. In A4 the conversation was reopened 90 s after DONE and still lacked the H5 turn while the run list read `done` (intake had not run).

## Source findings (verified in this worktree)
1. **No refresh trigger.** `IntakeTrigger` = boot | visible | export | report (`scheduleHostLifecycle.ts`); `runIntake` callers: `scheduleHostLifecycle.ts:110` (visibilitychange to visible), `scheduledRunBoot.ts:103,178`, export. The visible pass at app-open runs while the job still holds the claim, so the occurrence is deferred. Nothing runs intake when the native run ends while the page stays visible. Intake already imports the pair and calls `reloadOpenConversation` (`scheduleIntake.ts:632`; `utilityConversation.svelte.ts:2660`), so the missing piece is the trigger, not the import.
2. **No mirror line / Stop in the UI.** DESIGN B3.6 (`Agents/stages/2193/DESIGN.md:147`) and PLAN 2194 case 1a specify "Scheduled reply being written" with Stop while `utilityRunLive(id) && runId === null`. `grep` finds no UI reading `utilityRunLive` (UtilityScreen.svelte has no such line); no en.ts key exists. A page run's mirror is equally absent.
3. **Page cannot see a native run.** Bridge ops (`SchedBridge.kt` run): incarnation, sync, clear, registerPage, rearm, busy, claim, noteAttempt, claimState (owner-matched only), settle, recordOutcome, resolveByYou, snapshot, listOutcomes, ack, resolveAbandoned, outbox*. `snapshot` returns the newest row per id with state, owner {host, incarnation, instance}, attempts, but no liveness flag; `claims.liveKeys()` (SchedClaims.kt:244) exists natively but has no bridge op. No native-to-page push exists (no evaluateJavascript/dispatch in Sched*.kt); all page knowledge is by asking.
4. **Stop exists.** `stopRun(id)` (`runCommands.ts:814`): host cancel via `revoke({cancel:[id]})` then local abort; the job polls the cancel mark and settles `failed: stopped`.
5. Job runs only while the app is hidden/idle (`SchedExecutor.kt` header: visible or busy defers), so a live native run on an open conversation arises when the app is opened mid-run (DV-13 shape) or foregrounded after the job claimed.

## Smallest coherent correction (for the designer to confirm or replace)
- A page-side watcher of native runs for the open conversation: while visible and the probe is `open`, poll `snapshot` for the shown conversation's schedule ids (cheap, bounded interval); a newest row `claimed`, owner host `android-job`, current incarnation (`schedIncarnation`) = live native run (or add a bridge op over `liveKeys()` if the designer finds the same-incarnation rule unsafe, e.g. job died without settle).
- Mirror line + Stop in `UtilityScreen.svelte` bound to that state (and later to `utilityRunLive && runId === null` for page runs, B3.6), copy in en.ts + 7 locales (translator), ui-copy skill; never says "Send waits" (OI-7).
- On the transition live to not-live, request `runIntake('visible')`-equivalent (new trigger name) so the record is imported and `reloadOpenConversation` redraws.
- Send during a native run is allowed (OI-7); intake defers while that send's reply is in progress.

## Invariants to attack at Gate 1/2
No duplicate request (page never claims a run the native side holds; `held: live`); no double write (single import, consume once, re-checked fences); Stop reaches the native run (cancel mark, settles `failed: stopped`, no reply imported); polling stops when hidden, when the conversation changes, on restore seal; a stale claimed row from a dead incarnation is never shown as live.

## Device
DV-13 rerun on the Note 9 (needs the Wi-Fi window, #2428) after the fix; owed otherwise.
