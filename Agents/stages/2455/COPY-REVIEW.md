[REJECT]

# Copy review: #2455 (Node always-on S4b), 12 new `language.scheduledRuns` keys

## Summary

Reviewer: opus-reviewer (fresh, independent; dispatch nodes4b-copy-1). Read-only. Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\nodes4b`, branch `claude/nodes4b`, HEAD 780bb237d plus the uncommitted working-tree changes listed in the session's git status (en.ts and the schedule modules/tests). Diff checked: `git diff origin/main -- src/lang/en.ts` (12 added lines, en.ts only; no locale carries these keys yet: `grep -c nodeUnpairConfirm src/lang/*.ts` gives 1 in en.ts and 0 in the 7 locales).

Verdicts: 9 KEEP, 1 CHANGE suggested, 2 CHANGE blocking.

- Blocking 1 (`nodeRunnerOffline`): "Runs wait until it's back" is true only for 15 minutes. A slot more than 15 minutes late is recorded `missed` when the runner returns. The difference between waiting and missed is lost.
- Blocking 2 (`nodeUnpairConfirm`): "replies already written are kept" doesn't say that replies still waiting on the server are still imported (MC-14655). The current page does import them after an unpairing.

## Findings

### F1 SUBSTANTIVE: `nodeRunnerOffline` promises a wait the runner doesn't keep past 15 minutes
- Follow-up class: fix-in-this-PR. Classification: defect (a lost consequence, the copy's blocking criterion under docs/workflow/ui-copy.md "A copy PR" step 4).
- Contract: ui-copy skill, "Preserve distinctions between permanent loss, temporary unavailability…" and review question 3; MC-15920 (runs wait while the runner is offline).
- Input/state: a paired runner that has been offline for more than 15 minutes, with a slot that came due while it was away.
- Expected: the line tells the reader what happens to those runs. Observed in source (reasoning, not executed): `scheduledRun.ts` records `missed` when `seams.now() > due.slotAt + SCHEDULE_GRACE_MS`, and also when the claim answers `late`. `SCHEDULE_GRACE_MS` is 15 minutes (`scheduleGrace.ts`). The grace path does not exempt the Node runner: the `nodeRunner` branch just before it only handles plugin models. So after a long outage the runs never wait. They are marked "Scheduled run missed" (`outcomeMissed`, `lastMissed`).
- Remedy (skill, "Recoverable errors should state the problem and actionable remedy"): the line gives none. The sibling `nodeNoRunner` names the server as the place to act.
- Scope: the Settings reason line `scheduled-runs-node-offline`, which shows for `heartbeatAgeMs === null || > 120 s` (`nodeRunnerNote.ts`).
- Proposed English:
  `"The server's schedule runner hasn't checked in recently. Runs wait until it's back, but a run more than 15 minutes late is missed. Check the runner on the server."`
- Closure: the line states both outcomes (wait, missed after 15 minutes) and a remedy. The `runCopy.test.ts` / section tests compare through `text.nodeRunnerOffline` and need no change.
- Note for the orchestrator: MC-15920's own text reads "Runs wait until it is back." The proposal keeps that sentence and adds the existing 15-minute grace, so it doesn't contradict the ruling. If you read MC-15920 as fixing the exact wording, see Maintainer questions.

### F2 SUBSTANTIVE: `nodeUnpairConfirm` doesn't say that waiting replies are still imported
- Follow-up class: fix-in-this-PR. Classification: defect (a ruling the copy must carry, MC-14655 "Waiting replies stay importable").
- Input/state: a confirmed unpairing while the outbox still holds replies the runner wrote but no page has imported yet.
- Observed in source (reasoning, not executed): `/api/caps` always sends `scheduleState: 1` and `scheduleOutbox: 1` (`server/node/server.cjs`, caps route). `openNodeBackend('run')` opens on `scheduleState` alone (`scheduleStateNode.ts`). `bootNodeViewer` registers the intake and the dropped drain on `outboxCapable() === 'capable'` (`scheduledRunBoot.ts`). Neither `nodeIntakeHost` nor `scheduleIntake` reads `nodeRunnerGateOpen`/`nodeCommandsOpen` (grep: the gate consumers are nodeHeldRuns, nodeRunnerNote, runCommands, scheduledRunBoot, scheduleStateNode, scheduleToolHost and utilityAvailable). So after an unpairing and a reload, waiting replies are still added to their conversations.
- Expected vs observed: the confirm says "replies already written are kept". A reader can take "written" to mean replies already in a conversation and still wonder whether replies in transit arrive. That is exactly the distinction MC-14655 settles.
- Proposed English (the destructive consequence stays first; the other sentences are unchanged):
  `"Unpair the server's schedule runner? Scheduled runs stop and the runner program on the server quits. After a reload, this server's pages hide Utility and Hybrid until a runner is paired again on the server. Schedules and conversations are kept, and replies the runner already wrote are still added to their conversations."`
- Closure: the confirm names waiting replies as still delivered. The test compares through `text.nodeUnpairConfirm`, so no literal pin breaks.
- Checked and true: "Scheduled runs stop" and "the runner program on the server quits" match server/node/readme.md (a route unpairing stops a running supervisor with status 4; "Unpairing from the app … stops this supervisor. Start it again to pair this runner again."). "After a reload … hide Utility and Hybrid" matches MC-15922/MC-15924 (the open page refuses only arming and says to reload).

### F3 EDITORIAL: `nodeKeyRefNote`, "skip connections" can read as "fall back to another connection"
- Source: `scheduledRun.ts` records the whole slot as `skipped` with reason `key-reference` (`prepareRefusedKey`, "This scheduled run can't use its API key"). The run is skipped; it isn't sent through another connection.
- The phrase matches MC-15921, the readme and the supervisor console line, so a change here should also change those for consistency. Not blocking.
- Suggested English (it keeps the literal `${NAME}` in a double-quoted string):
  `"A scheduled run is skipped when its connection uses a ${NAME} key from the server's environment. Give that connection a key of its own."`

## Per-key verdicts

| Key | Verdict | Where it shows (component read) | Notes |
|---|---|---|---|
| nodeNoRunner | KEEP | ScheduledRunsSection, replaces `offAppNote` when `offApp && note.kind === 'no-runner'` | States what is unavailable (no runner), the remedy (set one up on the server) and the reload MC-15922 needs. It fits the slot of the one-line `offAppNote` it replaces. Optional: "Reload this page" here vs "Reload the page" in nodeUnpairedReload; pick one. |
| nodeUnpairedReload | KEEP | Reason line for note `unpaired`; failure text for `unpaired` refusals (runCopy FAILURE_TEXT) in Settings and the Utility card; also the line after this page's own successful unpairing (section test) | Carries MC-15922/MC-15924 (reload line). It is true for one refused command and as a standing line. Shown red under a refused Save, it reads as a refusal. |
| nodeRunnerOffline | CHANGE blocking | Reason line `offline` (warn) | F1. |
| nodeNotHolder | KEEP | Reason line `not-holder`; also the Unpair error on 423 | It names the other process and the consequence (changes can't be saved). "Until it stops" is accurate: scheduleLease.cjs lets a waiting process take over a stale or removed lock (stale 180 s, poll 30 s). True both as a standing line and as an Unpair error. |
| nodeTimeZone | KEEP | Settings `zone` line; Utility card zone line | MC-15927(a) wording verbatim. Signature `(zone: string)` matches all callers. |
| nodeZoneUnknown | KEEP | Settings `zone` line; Utility card (also its fallback for any note that isn't `paired`) | MC-15928: names the device zone in use. See Non-blocking improvements about "yet" on the card. |
| nodeZoneUnsupported | KEEP | Settings `zone` line; Utility card | MC-15928 amendment: names both zones. Arity `(zone, local)` matches `runCopy.nodeZoneLine`. "This device" is consistent with "this device's time zone". |
| nodeKeyRefNote | CHANGE suggested | Settings `key-ref` line (info), plain `{line.text}` text, not markdown | MC-15921: the literal `${NAME}` sits in a double-quoted string (verified in the diff; `runCopy.test.ts` asserts `toContain('${NAME}')`). See F3. |
| switchConfirmNode | KEEP | `alertConfirm` on switch-on when `onNode` | Parallel to switchConfirmAndroid/Desktop ("…send messages with your API keys at their set times…"). The consequence (sending from the server while the page is closed) is stated. |
| nodeUnpair | KEEP | Outlined button, shown only for note `paired` | Sentence case. Matches the readme's "offers Unpair runner". |
| nodeUnpairConfirm | CHANGE blocking | `alertConfirm` before `runnerUnpair()` | F2. It names the destructive consequence (runs stop, the runner quits, Utility and Hybrid are hidden after a reload). |
| nodeUnpairFailed | KEEP | Action error for result `failed` and for a thrown request | Problem plus remedy. `refresh()` runs afterwards, so the page shows the real state if the request in fact went through. |

## Structural checks (review questions 2, 7, 8)

- Interpolation signatures: nodeTimeZone(zone), nodeZoneUnknown(zone), nodeZoneUnsupported(zone, local) match every caller (runCopy.ts `nodeZoneLine`, ScheduleRunCard.svelte). The other nine keys are plain strings, and their callers don't call them.
- `${NAME}` is literal (a double-quoted JS string, not a template), as MC-15921 requires.
- Rendering: the Settings lines are plain `{text}` in `<p>`; the confirms go through `alertConfirm`. None of the 12 strings has markdown, CBS or HTML tokens.
- Tests: every pin goes through `text.<key>` / `language.scheduledRuns.<key>` (section, card and runCopy tests). The only content assertions are `toContain` for the zone names and `${NAME}` in runCopy.test.ts. The proposed texts keep all of them.
- Locales: none of the 7 locales has these keys yet, so the translator pass and localeParity are still to come (MC-058). Changing the English now costs nothing in translation.
- Spelling and case: American; sentence case; straight quotes.

## Maintainer questions

- Only if the orchestrator reads MC-15920's "Runs wait until it is back" as fixed wording rather than as the behavior: should the offline line also say that a run more than 15 minutes late is missed (F1)? The review's position is that adding this follows existing behavior and needs no new ruling.

## Non-blocking improvements

- ScheduleRunCard shows `nodeZoneUnknown` for any note that isn't `paired` (`unpaired`, `not-holder`, `unknown`). For `unpaired`, "isn't known yet" will never become known on that page. This is the caller's mapping, not the string. It's harmless, because a Save there is refused with nodeUnpairedReload anyway.
- Make "Reload this page." / "Reload the page." the same in nodeNoRunner and nodeUnpairedReload.

## Rebuttals from the previous round

None (first copy review round).

## Evidence

All of it is source reading; no tests were run (this was a copy review, and none was needed).
- `git diff origin/main -- src/lang/en.ts` (PowerShell, in the worktree): 12 added keys, en.ts lines ~5145-5156.
- Grep of the 12 keys under src (excluding src/lang): call sites in ScheduledRunsSection.svelte, ScheduleRunCard.svelte, runCopy.ts and their tests. COMPLETE for these 12 keys. UtilityScreen.svelte has no direct use of any of them.
- Behavior traced: scheduledRun.ts (grace and missed paths), scheduleGrace.ts (15 min), nodeRunnerNote.ts (offline rule, 120 s), scheduledRunBoot.ts `bootNodeViewer`, scheduleStateNode.ts `openNodeBackend`, nodeRunnerTransport.ts (`outboxCapable`, unpair results removed/not-holder/failed), server/node/server.cjs caps route, scheduleLease.cjs header, server/node/readme.md (unpairing, supervisor status 4, key-reference narrowing).
- Rulings read: Agents/mc/nodes4b.md MC-15920 to MC-15929; Agents/Maintainer-Context.md MC-14655.

## Artifacts

- This file only: C:\Users\yor42\AppData\Local\Temp\nodes4b\COPY-REVIEW.md. Nothing was written in the repository.
