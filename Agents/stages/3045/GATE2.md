[EDITORIAL]

# Gate 2, #3045 / PR 3079, commit 826160fabe3c8b0962a0cad1147050568a266cbc

## Summary

- In the brief's terms this is an APPROVE: no [BLOCKER], no [MAJOR]. The behavior is accepted. The token is [EDITORIAL] because three texts are not true and should be corrected in this PR (E1 to E3).
- The three core-rule questions: saved data at risk: no. A leaked key or an outsider acting without a given power: no. The app stuck: no realistic path.
- The three checks of MC-17180 hold (section below).
- Not covered here: checks W1 to W3 on Windows (tray, minimised, quit in the middle of a run). They are still open in the PR body and are the plan's own acceptance condition. This review ran nothing native.

## Findings

### E1 [EDITORIAL], fix-in-this-PR: the reply names a cause that does not exist on the desktop

- Where: `src/lang/en.ts:5285` (`serviceWhy['private-address']`) and the same key in the 7 locales. It is shown by `ScheduledReplyServices.svelte` on the reply and in the staying notice.
- Steps: on the desktop, tick a server on the home network that has no permission, and let the run go off. The run goes on without it, and the reply says it "is on a local network this app's server isn't allowed to reach".
- Observed: the desktop app has no such server. What is missing is a permission the person can give, as the card correctly says (`cardExternalPrivateDesktop`). This is an ordinary case, and the plan (point 8) reuses existing strings only where they are true on the desktop.
- Smallest fix: one neutral wording for every host, because a saved reply can move between them. For example "is on a local network that scheduled runs aren't allowed to reach here". 8 files, no logic.

### E2 [EDITORIAL], fix-in-this-PR: the desktop tools note names permissions the run does not use

- Where: `src/lang/en.ts:5398` (`cardToolsNoteDesktop`): "It uses the tool permissions {assistant} has in its settings on this device."
- Source: in an unattended run the assistant's own settings decide folder writes only (`toolAuthorize.ts:1051`). The desktop arm has `files: false`, so the folder is never resolved (`runScope.ts:78`, `unattendedGate` answers `files-off`). Built-in tools and sub-tasks run without asking, and ticked servers follow the tick. The assistant's page on the desktop does show an approval choice (`ToolApprovalChoice` in `ManagerAssistantDetail.svelte`), and that choice has no effect on such a run.
- Consequence: a person who set the assistant to ask first can believe that this also holds for the schedule. No power is gained: the card's External services warning is correct and shown.
- Smallest fix: replace that sentence and keep the rest, for example "It can use the built-in tools and the servers you tick below, without asking you." The following "these permissions" must still read correctly. 8 files. File access (#2679) can bring the old sentence back.

### E3 [EDITORIAL], fix-in-this-PR: the PR body claims more than the code does

- Where: PR body, "Servers": a private address needs one of two permissions, an http host name needs its own, and "Both are read again for every request."
- Source: only the private-address answer is read for each request (`runServices.ts`, `allowPrivate: () => privateAllowed(...)`). The confirmation of an http host name is read once, when the server is prepared (`prepareHttpAccess` in `runServerTools.ts`).
- Executed probe: own permission of `http://nas.example.org` withdrawn after the listing: the next call still sent 1 request, with `allowPrivate` false. So a name that resolves to a private address is refused by the native side, and a public one is reached until the run ends.
- This is what a chat does too, it lasts minutes at most, and it needs the person to withdraw the permission during a run. No code change asked. Correct the sentence.

### M1 [MINOR], EDITORIAL, non-blocking: no test guards the Node side of the sub-task usage

- Where: `scheduledRun.ts:1831`, `if (node === undefined)` around the new `addUsageTo`.
- Mutant: with the condition removed, so that the Node runner page also adds the usage itself, all of these still pass: `nodeRunnerRun`, `nodeRunnerSteps`, `nodeRunnerContinue`, `nodeRunnerContinueLimits`, `nodeRunnerContinueAgain`, `nodeRunnerWaiting`, `nodeRunnerResume`, `nodeRunnerPause`, `unattendedRun` (264 tests).
- The code is correct today. If the guard were lost, the runner page would count usage that the record already carries.
- Smallest fix: one row in `nodeRunnerRun.test.ts`: a run whose loop reports child usage leaves the conversation's `usage` on the runner page unchanged. Worth taking in the fix round because MC-17180 is about this regression.

### One-line cases, no action asked

- A schedule marked for tools and turned on by an earlier desktop build has no tool permission stored. It was skipped before. It now runs without tools and says nothing about that (probe executed: `done`, no tools offered, no notice). The Node server treats such an arm the same way; opening and saving the card gives the permission.
- After the update, the last-run line of such a schedule still says "This device can't run tools" until its next run.
- A failed tools run with ticked servers shows both the staying notice and a staying warning, plus a third one if something was refused. Schedules run at most once a day each and the toast host shows at most two sticky toasts, so this does not block the app.
- `not-saved`: the staying notice says "ended without a reply" while the reply is still visible in memory.
- `tellPage` is awaited before the settle. A throw is caught. A hang would hold the settle, but nothing it awaits can hang: only lazy imports, a synchronous toast and a synchronous notification.
- `PageRunReport.replied` and `id` are read by tests only.
- Two more surviving mutants: `ctx.services?.close()` after the reply is stored (harmless, `runClaimed` closes again) and `fitTurnSteps` on the page turn (the turn bound in the store still applies, but would cut text before steps).

## MC-17180, the three required checks

1. **Node runner as before: yes.**
   - Source: `staticReason` answers the same when `nodeRunner` is present. The loop is still asked for, since the plugin branch needs `node === undefined`. `tellPage` returns at once (`pageReport` absent, `nodeRunner` present). The record path (`deliverNode`, `reportWithoutReply`), the retries, the pause and the settle loop are not in the diff.
   - Servers: with `isTauri` false, `privateProxy` alone decides and the page permissions are never read.
   - `reportRecord` shows the same toast and notification; the shared function only moved.
   - Executed: the existing Node suites listed below, all unedited, pass.
   - Only visible difference: the reason line in Settings now also covers `rounds`, `tool errors`, `cap-tokens`, `interrupted` and `timeout` (plan point 6). It is not a notice.
2. **Schedules without tools as before: yes.** The new code on the page path is behind `item.tools` or `loopFor`. The stored reply has exactly `at, content, id, role, state` (existing test). Outcome toasts stay `info`. The Settings reason line also shows for them, as planned.
3. **Android still skips and shows no new notice: yes.** `bootPage` sets the seams only when `transportKind()` is not `android`. `continueBoot`, for a dormant or unavailable host, sets none (test: the runner gets `{}`). `schedulePrepare` still refuses `tools-marked` for the native host. `reportRunServers` stops before the log on Android, `defaultStaysOf` answers false, and `scheduleHostKind` is null so the card offers no tools.

## Attacks tried

- **Authority.** The desktop uses the same `unattendedLoopFor`, `gateUnattendedCall` and `decideServiceCall` as Node; the diff adds no second decision. The arm is read again for each call. Arms with tool permission are written only by `createRun` and `editRun`, called only by the card. An imported or restored item has no arm, and `.bin` and `.rtb` restores call `disarmSchedulesForRestore`. The desktop card always saves `files: false`.
- **Addresses.** Refused with nothing sent: a private address without permission, a permission that cannot be read, a private permission withdrawn during the run, and an http host name with only the app-wide switch on (own probe).
- **Keys.** The transport still pins the origin and holds the values. Reports and steps hold names, counts and closed reasons only.
- **Order.** Claim, reply stored, save awaited, report, settle. A throwing report leaves the verdict. One report per claimed run. A run already held in the notice is not listed twice when the log is read as well (same run id).
- **Usage.** Main and sub-task usage each reach the conversation once, and the attempt's tokens count both.
- **Storage.** `external`, `steps` and `stepsOmitted` go through `storedAssistantTurn`, the same writer as an imported Node reply, and `fitExternalMember` keeps the member inside the reader's limits. No new saved shape.
- **"Notify" on Windows.** The card does not ask for the notification permission, but the Windows shell already allows it for the app page (`win_notice.rs`, `SetPermissionState`).
- **Locales.** All 10 keys exist in 7 locales, and the quoted labels match each locale's own `lan` label.

## Evidence

All local runs used the lightrun command of the brief, from the worktree root unless marked scratch. None exited 75.

| Run | Result |
|---|---|
| The five new desktop files | 49 passed |
| `nodeRunnerRun`, `nodeRunnerSteps`, `nodeRunnerPause`, `scheduledRun`, `runServices` | 198 passed |
| `nodeRunnerContinue`, `scheduledRunBootNative`, `scheduledRunBootNode`, `scheduledRunSettle`, `scheduleToolReport` | 106 passed |
| `ScheduleRunCard`, `localeParity`, `scheduleToolHost`, `scheduleModuleGraph`, `runCommands` | 247 passed |
| Scratch: base `scheduledRun.ts` under `scheduledRunDesktop.test.ts` | 10 of 11 fail, so they are real reproducers |
| Scratch: base `runServices.ts` under `runServicesDesktop.svelte.test.ts` | 9 of 11 fail; the 2 Node rows pass (2 of the 9 are my probes) |
| CI of PR 3079 on this commit | no check failed or pending at the last look; includes `pnpm check`, build and the unit shards |

Own mutants, in a scratch copy only:

| Mutant | Result |
|---|---|
| Private permission read once at connect | killed |
| Only the app-wide switch read | killed |
| Page report removed | killed (5 rows) |
| Every desktop failure stays | killed |
| Sub-task usage also added on Node | survives (M1) |
| Servers not closed when the reply is stored | survives, harmless |
| Steps not fitted | survives |

The listed mutants of the plan were not all repeated. The coder's claims for them are supported by the base runs and by reading the assertions, not by a new run of each one.

Reasoned from source, not executed: the restore paths, the approval log after a real crash, the Tauri fetch, and the tray and minimised states.

## Maintainer questions

None.

## Artifacts

Scratch in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/desktoolsa/gate2/`: `copy/` (partial copy of the commit with my probe rows; its `node_modules` link is removed), `mut.py`, `mut2.py`, `mut3.py`, and the logs `t1` to `t4`, `p1`, `mut`, `mut2`. The worktree is unchanged: `git status` is empty and HEAD is the reviewed commit.

Commit read: 826160fabe3c8b0962a0cad1147050568a266cbc. No blockers: [APPROVE] in the brief's two-value scale, with E1 to E3 to correct.
