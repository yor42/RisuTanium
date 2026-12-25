# #2621: remaining readiness rows of Utility and Hybrid on Node pages

Base: `origin/main` `18d2b3955`. Matrix: `Agents/stages/2457/DESIGN.md`, "Readiness matrix (#2460)". Documents only; no application code changed.

"Works" means: the path has no platform condition that closes it on a Node page, or the condition that opens it holds there. It was settled by reading source and running the named tests, not by driving a browser against a server (see "What was not checked"). A "Node page" is a page served by the Node server that has a paired runner, on a writable store2 profile.

Abbreviations: `U/` = `src/ts/process/utility/`, `M/` = `src/ts/process/mcp/`.

## Result per row

| # | Matrix row | Matrix said | State on main | Evidence |
|---|---|---|---|---|
| 1 | Utility/Hybrid conversations | works | **Works** | One predicate, `U/utilityAvailable.ts:12`; the gate is settled at boot from the server's capabilities (`src/ts/bootstrap.ts:316`). The multi-page prerequisite #2571 is closed. A pairing change shows only at the next page load (`server/node/readme.md:59`). |
| 2 | Virtual workspace tools, skills, checklist, sub-tasks | works (INFERRED) | **Works** | The offered set is built from the run's inputs without a platform check (`U/advertisedFor.ts:73-120`, `U/runScope.ts:107-139`). |
| 3 | Desktop consent folder | hidden | **Not applicable** | `folderAvailable()` is true only in the desktop and Android apps (`M/folder/folderConsent.ts:787`), and the manager hides the section (`src/lib/Utility/WorkspaceManager.svelte:379`). A browser page has no native folder; the assistant's server folder is the Node counterpart (row 4 of the matrix, W1a to W2b, not re-checked here). |
| 4 | Folder delete tool | with the delete switch on | **Works** in chats | `folder_delete` is in the folder tool list of a run with the assistant's server folder (`U/advertisedFor.ts:99-103`). The switch has no platform check; only the clearing of desktop grant rows is desktop-only (`M/folder/folderDeleteSwitch.ts:160`). Scheduled runs never delete (`U/schedules/unattendedRun.ts:44`), as ruled. |
| 5 | Folder grant runs | n/a, no producer | **Not applicable** | A producer exists now, but only in the desktop app (`M/folder/folderGrants.ts:94`; `src/lib/Manager/ManagerAssistantFolders.svelte:31`). The section is not shown on Node pages. The matrix reason is out of date, the state is not. |
| 6 | Workspace scripts | works (INFERRED) | **Works** | Scripts run in a module Worker with a bundled wasm engine (`M/script/scriptHost.ts:78`, `M/script/script.worker.ts:8`); neither needs a secure page, and no platform check is on the path. |
| 7 | App-data reads | works (INFERRED) | **Works** | Offered when the run is bound to an assistant whose reading switch is on (`U/utilityConversation.svelte.ts`, `appDataInput`); no platform check in `M/appdata/`. |
| 8 | Assistant memory | works (INFERRED) | **Works** | Recall is a keyword index over the page's own database (`U/memory/memoryRecall.ts`, the module comment and `ChatUnitIndex`); it needs no embedding model and no platform feature. |
| 9 | TTS | degraded: Web Speech | **Partly works**: gaps V1 and V2 | See below. Device voices work where the browser has them. The matrix row did not account for speech servers. |
| 10 | Reminders and notices | degraded: in-app and browser; waiting notice desktop-only | **Partly works**: gaps N1 to N4 | See below. |
| 11 | Scheduled runs settings | after S4b | **Works** | The commands open with the same gate (`U/schedules/scheduleStateNode.ts:84`); Run now, Stop and Unpair follow the runner note (`src/lib/Setting/Pages/ScheduledRunsSection.svelte:129-130`). |
| 12 | Unattended tool runs | after S3b; HTTP MCP not advertised | **Works**, and the note is out of date | The run gets the assistant's folder, pure tools and sub-tasks, and since #2612 the tools of the HTTP servers ticked on the schedule (`U/schedules/unattendedRun.ts:36-45`). Known exceptions have issues: #2715 (plugin models), #2824 (MCP sign-in). |

Out of scope, with their own issue or stage: HTTP MCP servers (M1, M2), stdio MCP servers (#2623), web push (#2459), MCP sign-in in the runner (#2824), the server folder and its Undo (W1a to W2b).

## Gaps

**V1. A speech server is called by the browser itself.** On a Node page the clip request is a plain browser `fetch` (`U/speech/transport.ts:60,107`). It therefore fails when the speech server does not allow requests from other sites (CORS), and when the RisuTanium page is https and the speech server is http (mixed content; the browser treats loopback addresses as an exception). The user sees "Voice server didn't answer" (`voiceView.ts`, `network` maps to `failServer`), although the same voice works in the app. This was a decision: MC-13850 item 5 chose browser-direct fetch and called a redirect-refusing proxy mode a follow-up. No issue exists for it. Since then `/proxy-library` exists (`server/node/server.cjs:1822-1823`): it follows a redirect only within the first URL's origin (`server/node/libraryProxy.cjs:49`) and blocks private addresses unless the operator allows them. Its page client is `nodeLibraryFetch` (`src/ts/network/untrustedFetch.ts:255`).

**V2. Voices are shared by every browser, but a chosen device voice exists only on the device that has it.** The voice file is saved on the server (`U/speech/voiceStore.ts:239`; the manager says "for every browser that opens it"). A device voice is stored by its browser id and must be found again (`U/speech/adapters/nativeSpeech.ts:197-198`). A voice chosen on a PC therefore usually fails on a phone with "The chosen device voice isn't on this device". The default device voice (no id) is not affected, and MC-13850 item 2 rules out a silent fallback.

**N1. No system notice when a hidden chat waits for an answer.** When a run reaches the token limit or the "delete oldest" question while no Utility screen is open, the desktop app shows a system notice; `U/utilityWaitingNotice.ts:34` returns at once everywhere else. A browser page shows the badge and the pill only. MC-13417 names desktop and Android and does not mention browser pages; MC-13418 is met by the badge alone. This is an improvement, not a broken ruling.

**N2. Clicking a reminder does not open its conversation.** The page posts `new Notification(title, options)` with no click handler (`U/schedules/reminderTimer.ts:78`), unlike the waiting notice (`U/utilityWaitingNotice.ts:22`). MC-12892 and #2192 describe a notification that opens the conversation; #2192's remaining stages are Android only, and #2934 asks for the click on Windows only. The "tools were blocked" notice of a scheduled run has the same gap (`U/schedules/scheduleToolReport.ts:122`). Both also affect desktop systems where reminders can notify.

**N3. The operator guide does not say that notices need https or localhost.** `canNotifyFrom` requires a secure page for Node (`U/schedules/pageCanNotify.ts:51-55`). The browser's permission is needed too; Settings > Reminders offers the request. `server/node/readme.md` does not mention reminders or notifications. Over plain http on a home network the assistant gets no reminder tool and reminders are only listed, as ruled (MC-13294, amendment); only the guide is missing.

**N4. No reminders in phone browsers, and none while no page is open. This is intended behaviour, not a defect.** The page-open limit is a ruling; leaving phone browsers out was the #2192 design's way of applying it (`Agents/stages/2192/SIZING.md`, S14). The amendment of MC-13294 chose a browser notification only while the tab is open and secure, with the tool hidden otherwise and reminders missed while closed shown as missed. MC-13201 records that web push was not chosen for reminders. A phone browser always answers "cannot notify" (`U/schedules/pageCanNotify.ts:52`), so the reminder tool is not offered there. On a computer a reminder fires only while the page is open, because the page's own timer posts it (`U/schedules/reminderTimer.ts`), and it is armed per browser (`U/schedules/remindArmsLocal.ts:20`). Both rulings predate the always-on runner, which could send reminders by web push. That needs a new maintainer decision; #2459 covers waiting approvals only and authorises nothing for reminders.

## Groups

| Group | Content | Tier | Files | Waits for | What a user would notice |
|---|---|---|---|---|---|
| A. Voices on server pages | V1, V2 | Tier 2: it changes which machine sends reply text and what "this device" means for a private address (network policy). `opus-reviewer` if the policy point itself changes | `U/speech/transport.ts`, `voiceAdapters.ts`, `adapters/nativeSpeech.ts`, possibly `voiceResolve.ts` and `voiceStore.ts`; the voice dialogs in `src/lib/Manager/`; `en.ts` and 7 locales; `server/node/readme.md`; tests | Nothing. Not beside #2923 and #2924 (same speech modules) | A speech server that works in the app also works in the browser. A voice chosen on the PC no longer breaks read-aloud on the phone |
| B. Notices on browser pages | N1, N2, N3 | Tier 1: three small modules and one guide section | `U/utilityWaitingNotice.ts`, `U/schedules/reminderTimer.ts`, `U/schedules/scheduleToolReport.ts`, `server/node/readme.md`; tests | Nothing. Coordinate with the open PR #2975 and with #2934 (same reminder files) | A system notice when a hidden chat waits; clicking a reminder opens its chat; the guide says when notices work |
| C. Reminders by web push | N4; a new decision that would change MC-13201 and MC-13294 | Tier 2: server-side due check, push subscriptions, who arms what | server schedule and push modules, `U/schedules/remind*.ts`, settings, locales | #2459 (it brings the service worker and the push keys) | Reminders arrive on the phone and with no page open |

To settle in the group's own ticket, not here:
- A: whether the server is always used or only when the browser cannot reach the speech server; what `127.0.0.1` means (browser's machine or server; the voice proposal forbids reinterpreting it silently); that a home-network speech server then needs `RISU_PROXY_ALLOW_PRIVATE=1`; whether a device voice is chosen per browser or the default voice is offered with a notice.
- B: a browser accepts a permission request only after a click, so N1 should use a permission that is already granted and never ask by itself.
- C: whether reminders move from one browser to the server's shared state.

## Checked against open issues

No open issue covers V1, V2, N1, N2 (outside Windows), N3 or N4. Close by, but different: #2459 (push for waiting approvals), #2610 (remote approvals), #2600 to #2602 (pause and resume), #2650, #2832 and #2461 (Iris grants and writes, not specific to Node), #2192 (reminders; the open stages are Android only), #2934 (Windows toast), #2923 to #2925 and #2936 (voice behaviour, not transport), #2958 (Back in a phone browser).

## Tests run

On this branch at `18d2b3955`, 2026-12-26, Vitest 4.1.12, `--maxWorkers=2`, in three batches; all passed (15 files, 415 tests).

| Batch | Files | Tests | Rows |
|---|---|---|---|
| A | `utilityGate`, `nodeRunnerGate`, `utilityWaitingNotice`, `pageCanNotify`, `transport.redirect` | 113 | 1, 9 to 11. They also pin gaps V1 and N1 and the ruled part of N4 as today's behaviour |
| B | `advertisedForNodeFolder`, `toolGateNodeTier`, `runCommandsNode`, `nodeRunNow`, `scheduledRunBootNode` | 52 | 4, 11, 12 |
| C | `scriptHostThread`, `subRun.svelte`, `hybridAppDataRun.svelte`, `hybridMemorySend.svelte`, `pureToolsRun.svelte` | 250 | 2, 6, 7, 8 |

These are existing tests that pin current behaviour. The batch C tests exercise shared code and do not set up a Node page.

## What was not checked

No server and browser were started: there is no built page on this PC and free commit was 4.5 GB, under the 5 GB floor for a test server. "Works" for rows 1, 2, 4, 6, 7, 8, 11 and 12 is therefore a source and test result, not an observed run in a browser. V1's two browser failures (CORS, mixed content) follow from browser rules and were not reproduced. That a voice chosen on a PC usually fails on a phone (V2) is inferred from how voices are identified; it was not observed.

## Rulings and issues

Asked on 2026-12-26, one question per group; each offered "Not now, keep it as an issue" apart from "Never / not wanted".

| Group | Answer | Ruling | Issue |
|---|---|---|---|
| A. Voices on server pages | Build it | MC-16670 | #2984 |
| B. Notices on browser pages | Build it | MC-16671 | #2985 |
| C. Reminders by web push | Build it after #2459 | MC-16672 | #2986 |

## Independent check

Two fresh `doc-verifier` reviews. [check1](check1.md): `[REJECT]`, one substantive finding (N4 left out the rulings behind today's behaviour) and editorial ones; all 12 row states held. [check2](check2.md): `[EDITORIAL]`, the check1 findings closed, two wording corrections (E1, E2), applied afterwards here and in #2986.
