[REJECT]

CLAIMS: 34 checked, 21 VERIFIED, 13 need correction (2 WRONG, 9 INCOMPLETE, 1 OVERSTATED, 1 UNVERIFIABLE).

## Summary
Four problems would change what gets built: C1 (no-double-notice hook), C2 (address check misses literal IPs), C3/C4 (reminder design has no "sent" feedback and no path on plain http). C5 (what the "#2610 is done" answer rested on) matters to the maintainer.

Snapshot: worktree approvesize, HEAD 20b096f39, three untracked documents (LF, no CRLF churn). Nothing built or run except `update-decision-index.ps1 -Check` (current, 7 entries pending from this file, no duplicate reported). No web requests. Path keys: S = src/ts/process/utility/schedules, N = server/node.

## DOCUMENTS
Agents/stages/2610/SIZING.md, Agents/stages/2610/STAGE_HANDOFF.md, Agents/mc/approvesize.md.

## Required corrections

C1. WRONG. Section 3 "No double notices": "`pagePostsHere()` gives no" for "the same events", relied on by section 5 ("A browser with push on does not post its own (section 3)").
- `pagePostsHere()` has two callers only: S/pauseNotify.ts:70 and S/scheduleToolReport.ts (notifyOnce). The reminder timer does not use it: S/reminderTimer.ts:232 gates on `deps.canNotify().ok` and posts at :186.
- So changing `pagePostsHere()` leaves reminders posted twice. Changing `canNotify()` instead would also stop the timer and hide the reminder tool (utilityConversation.svelte.ts `canRemind: canNotify().ok`).
- Smallest correction: pagePostsHere covers waiting questions and blocked steps; the reminder timer needs its own "push is on, do not post" check in S/reminderTimer.ts, which still records the ledger entry (see C3). Handoff and tests to match.

C2. INCOMPLETE (safety). Section 3 Outsiders, false push address: "`createCheckedLookup` in N/proxyPolicy.cjs has the check".
- `createCheckedLookup` is a DNS `lookup` hook (N/proxyPolicy.cjs:212). Node does not call it for an address literal. The server therefore checks literals separately: `gateProxyUrl` in N/server.cjs (about :1132) calls `literalHostKind` + `isKindAllowed`, then passes the lookup at :1164.
- A build that uses only the named function would let `https://192.168.1.1/...` or `https://127.0.0.1/...` through.
- Correction: name both checks (`literalHostKind` + `isKindAllowed` for literals, `createCheckedLookup` for names), and have the test list a literal private and literal loopback address.
- "Strict policy, no loopback default, also with RISU_PROXY_ALLOW_PRIVATE" is right: `allowLoopback:false` is needed because loopback is otherwise allowed (`isKindAllowed`).

C3. INCOMPLETE (changes the design). Section 5 has no way back from "the server sent it" to the browsers' lists.
- S/reminderTimer.ts:267 records `missed` ("the app wasn't open") for every armed reminder whose instant is before this page life and has no ledger entry. S/remindDue.ts:229-239 shows the same.
- So a reminder delivered by push while the page was closed reads "Missed" at the next visit, on the very browser that confirmed it. With "late up to 24 h" the list can say missed for a reminder that arrives afterwards. MC-17385 ("older ones are shown as missed, as today") implies the others are not.
- Other browsers hold no arm, so they show "needs confirmation" (future) or "missed, not armed" (past) (S/remindDue.ts:227, :237) for a reminder MC-17382 says "counts for the whole server" and that will reach them.
- Correction: add a server-to-page read of sent/armed state, what the list and ledger do with it, and tests. Size estimate should be re-judged.

C4. INCOMPLETE (changes a decision). Section 5 and MC-17386: offering reminders on plain http pages.
- The Node arm store needs Web Locks (S/remindArmsLocal.ts:83-84), which a plain http LAN page lacks. `createRemind` then saves the item unarmed (S/remindCommands.ts:127, :207), `turnOnAgain` answers `no-arm-store` (:324), and the ledger has no store.
- The design says the *confirmed* (armed) reminder is stored on the server and "the browser's own store stays as it is". On an http page nothing is armed, so under that text nothing is sent, although MC-17386 includes plain http pages.
- S/remindArmsLocal.ts and S/remindCardCommands.ts (card confirmation) are missing from section 5's changed files.
- Correction: say how an http page confirms a reminder for push (the server copy is then the only arm, and what protects it from imported or restored items), and add the files.

C5. INCOMPLETE. "Short answer" and section 1: "A run on the Node server that needs permission for a file change waits"; "#2610 is met".
- It waits only when that schedule's `onException` is `pause` ("Pause and ask me"), set on the card. The default is `deny` (S/scheduleRunRule.ts `runOnExceptionOf`, `runPauseOf`). The report never says this, and the question recorded in the coordinator background did not either.
- A `pause` schedule's other blocked steps behave as "Skip it and report" (Agents/stages/2601/STAGE_HANDOFF.md, Decisions). So under MC-17384 a pause schedule gets no blocked-step push; only `notify` schedules do. The two are exclusive settings.
- Correction: state both in the short answer and section 1; lane A should say it when asking to close #2610.

C6. INCOMPLETE. Section 5 "the main reminder switch in S/remindCommands.ts also tell[s] the server".
- That switch is per device: "This device's reminder switch" (S/remindCommands.ts:500). With a server-wide reminder (MC-17382) it is undecided whether turning it off on one device stops all pushes or only that device's. A product question; do not leave it to the build.

C7. INCOMPLETE. Section 5 reconcile: "a page compares its list with the server's and corrects what is missing or left over".
- Arms are per browser and are what stops an imported reminder from firing (S/remindCommands.ts header). State that reconcile never uploads an item this browser has not armed, and never removes a server entry only because this browser has no arm for it.

C8. INCOMPLETE. MC-17380 "Effect" / "Related".
- It also narrows MC-14218 (a product ruling: "a channel through which a connected page answers a tool approval"), which MC-14692 keeps in force for this later ticket. MC-14856 is likewise kept in force by MC-14692 and is not mentioned.
- Correction: add "narrows MC-14218" (and say what happens to MC-14856, whose run-time-limit wait was replaced by the pause of #2601).

C9. INCOMPLETE (small). Section 3 content / MC-17383 versus today's blocked notice.
- Today's blocked-step notice is the schedule name plus up to three reasons (S/scheduleToolReport.ts `showRefusals`, `toolsBlockedSub(name, reasonsOf(member))`). The ruling and section 2 say "the schedule's name". Say whether reasons are included; if so the server needs the reason texts per device language.

C10. INCOMPLETE (small). Section 3 hooks: the outbox append also runs from `finish` in N/schedulePauses.cjs:854 (`outbox.append`), not only the POST route. Say the hook sits in N/scheduleOutbox.cjs and fires on `stored`, not `exists`. A `flush-failed` answer after the rename followed by a retry gives `exists`, so that record is never pushed (same for questions); one line.

C11. UNVERIFIABLE/housekeeping. STAGE_HANDOFF "Files: SIZING.md, check1.md": no check1.md in Agents/stages/2610 (this report is under %TEMP%). Copy it in or drop the mention.

C12. OVERSTATED (small). Section 7: "No maximum of 50 schedules: the server must not limit stored reminders to 50". The reminder cap is `REMIND_UPCOMING_CAP = 50` (S/remindDue.ts:19), upcoming reminders, not the schedules cap; #3058 does not name it. The size-limit advice can stay; drop the causal link or name the cap.

C13. INCOMPLETE (small). Section 5 restore: "The plan must check a restore made on a server without a schedule file". The source already answers it: `nodeClear` returns ok with nothing written when the doc is absent (S/scheduleStateNode.ts, `read.mode === 'absent'`), so the generation does not rise. A server with only reminders is exactly that case, so the plan must create or keep its own generation.

## Optional notes
- "A card, module, preset or model" cannot switch push on: plugins are not named. Not traced; a user-installed plugin is opt-in anyway.
- "Turn off"/answer on one device: closing SW-shown notifications when a page opens needs new code; pauseNotify closes only its own `Notification` objects. Text says "stays until a page is opened there", which reads as if it then closes.
- "About 150 lines" and the line estimates are estimates (the report says so for the latter).

## VERIFIED claims
1. Only `internal:folder` pauses are stored (N/schedulePauses.cjs:158); 8 waiting, 1 h to 7 d, 3 questions (:39-50).
2. Answer route uses `checkViewerKey`; runner key 403 (N/server.cjs:2679-2690, :2825).
3. Sign-in: key pair, `/api/login` appends the key hash, token verified per request (N/server.cjs:914, :2081). Plain http uses a software key (nodeStorage.ts `getNodeKey`).
4. First answer wins, approval bound to question and auth, no answer is not yes (N/schedulePauses.cjs:659-696, :380-392).
5. Watcher and answer window start without a phone check (S/scheduledRunBoot.ts `bootNodeViewer`). Read, not tried, as the report says.
6. #2610 asked for store, routes, window, asker (MC-14692 deferred part); all four exist. MC-16191 as cited.
7. Section 1 table of what computer/phone/http/no page get (S/pageCanNotify.ts:56-60; hidden read 60 s, S/pauseWatch.ts).
8. No app service worker, only public/streamsaver/sw.js; manifest `display: standalone`; no push package in package.json.
9. Server can read the schedule name and blocked-step policy: `pause.blob.text`, record header `blob.tools.policy/exceptions` (S/scheduleToolReport.ts `readToolsMember`).
10. `create` and `again` answer `stored`/`exists` as described (N/schedulePauses.cjs:480-490, :573, :776).
11. `__push*.json` in 0.1.3, 0.1.4, 0.1.5, 0.1.6: `keyFileNamePattern` present in all four for list routes, read/write routes require hex, the startup sweep removes only upload staging names. Not read, listed, served or removed.
12. Keys leave the known list only on unpair or by hand; no list of signed-in browsers (N/knownKeys.cjs, N/readme.md).
13. No new database field.
14. Self-signed scripts exist in N/ssl; browser behaviour claims are linked or marked "(inferred)" (judged for marking only).
15. noServiceWorker guard test says no page life registers a service worker.
16. Reminder storage key `risutanium.remind.v1`; timer is page-only, Android excluded.
17. `startIfTriggered` starts the lease only when schedule files exist (N/scheduleLease.cjs `DEFAULT_TRIGGER_NAMES`).
18. Restore raises `restoreGen` on a present schedule doc (`nodeClear`).
19. Section 7 versus #3058: maximum of runs per day, L49 (15 min today), L50 and the file overlap match the issue; its branch was not read, as said.
20. MC file: heading shape and Kind lines correct, all `product ruling`; block ids unused elsewhere.
21. Cited older rulings MC-14692, MC-14855 second half, MC-14858, MC-16672, MC-13294 amendment, MC-16785, MC-14281, MC-14696 say what the Effect/Related lines say (apart from C8).

Maintainer answers themselves were not checked.

## OMISSIONS
Covered above: C3, C4, C5, C6, C7.
