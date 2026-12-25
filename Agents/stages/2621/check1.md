[REJECT]

CLAIMS: 20 checked (12 rows, 6 gaps, group table, open-issue claim), 14 CONFIRMED, 6 need correction (1 substantive: N4 and group C; the rest editorial).

## Summary
All twelve row states hold on source. One substantive omission: N4 and group C leave out two maintainer rulings (MC-13294 amendment, MC-13201). One factual error: "The matrix predates speech servers". Source reading only; no tests, builds or browser runs. "Tests run" and "Rulings and issues" were skipped as instructed.

## DOCUMENTS
`Agents/stages/2621/SIZING.md` (untracked draft), branch claude/nodesize, HEAD 18d2b3955; `git status` shows only `Agents/stages/2621/`. Line-ending churn: none observed (no tracked file modified).

## CLAIMS CHECKED

### Matrix coverage
CONFIRMED, COMPLETE. `Agents/stages/2457/DESIGN.md:249-263` has 13 data rows. Excluded: Node assistant workspace (W1a-W2b), HTTP MCP (M1, M2), stdio (M2). The other 10 appear as the document's 12 rows (the "scripts, app-data, memory" row is split into three). No row is missing.

### Rows (paths U/, M/ as in the document)
1. CONFIRMED. `U/utilityAvailable.ts:12`, `src/ts/bootstrap.ts:316`, `server/node/readme.md:59`; #2571 CLOSED.
2. CONFIRMED. `U/advertisedFor.ts`, `assembleRunScope` in `U/runScope.ts`; no platform condition in either. No unguarded `crypto.randomUUID` or `navigator.locks` on the Utility path (`workspace/scriptRecords.ts:439` uses `sha256Hex`, which has a plain-http fallback).
3. CONFIRMED. `M/folder/folderConsent.ts:787-788`, `WorkspaceManager.svelte:378-380`.
4. CONFIRMED state; citation slightly wrong. `folderDeleteSwitch.ts:181` is the `setFolderDeleteSwitch` declaration, not a desktop-only clearing site. The only desktop condition is at `:160` (`clearGrantDeleteRows`, called at `:186`). `unattendedRun.ts:44` `folderDelete: false` is correct.
5. CONFIRMED. `folderGrants.ts:94-95`, `ManagerAssistantFolders.svelte:31`.
6. CONFIRMED. `scriptHost.ts:78`, `script.worker.ts:8`; no platform or secure-context API in `M/script/`.
7. CONFIRMED. `utilityConversation.svelte.ts:2171`; no platform check in `M/appdata/`.
8. CONFIRMED state; weak citation. `memoryRecall.ts:1-5` are imports; the description of the index is in the doc comment that follows them.
9. CONFIRMED "partly works"; the sentence "The matrix predates speech servers" is WRONG (see F2).
10. CONFIRMED "partly works".
11. CONFIRMED. `scheduleStateNode.ts:84`, `ScheduledRunsSection.svelte:129-130`.
12. CONFIRMED. `unattendedRun.ts:36-45` (assistant folder, services, `subTasks: true`); #2612 CLOSED.

### Gaps
- V1 CONFIRMED. A Node page is not Tauri, so `transport.ts:107` selects the browser transport and `:60` onward is a plain `fetch`. `voiceView.ts:81` maps `network` to `failServer` (`en.ts:7475`). `server.cjs:1822-1823`, `libraryProxy.cjs:49` (`sameOriginOnly`), `untrustedFetch.ts:255` are correct. `/proxy-library` can carry the call by reading: `express.raw` POST body, upstream body piped unchanged, and `nodeLibraryFetch` returns a `Response` for POST. Not run. It adds a `addFetchLog` entry unless `log: false`. CORS and mixed content are browser rules, not reproduced.
- V2 CONFIRMED. `voiceStore.ts:239` writes through `getAppStore()` (server store on a Node page); `en.ts:7368` `serverOnly` says "for every browser that opens it" (`voiceView.ts:129-131`). `nativeSpeech.ts:197-198` returns `voice-unavailable`, shown as `failVoiceMissing` (`voiceView.ts:86`, `en.ts:7474`). MC-13850 item 2 matches ("no silent fallback to the system default", `Maintainer-Context.md:56370`). "Usually fails on a phone" is an inference about engine voice ids, not observed.
- N1 CONFIRMED. `utilityWaitingNotice.ts:34`. MC-13417 text matches: desktop and Android named, browser not named. Note for the group: MC-13418 is satisfied by "notification or Home badge", so N1 is an enhancement, not a breach of a ruling.
- N2 CONFIRMED on source, INCOMPLETE on issues. `reminderTimer.ts:78` `post` discards the object, and `deps.post` returns void, so no caller can attach a handler; the waiting notice has `onclick` at `utilityWaitingNotice.ts:22`. See F4.
- N3 CONFIRMED. `grep -ciE "remind|notif" server/node/readme.md` = 0. `pageCanNotify.ts:51-55`; `canRemind: canNotify().ok` (`utilityConversation.svelte.ts:2184`).
- N4 facts CONFIRMED (`pageCanNotify.ts:52`, `platform.ts:21`, `remindArmsLocal.ts:20`); framing INCOMPLETE (F1).

### Group table
INCOMPLETE for group C (F1). A and B: CONFIRMED. #2923 and #2924 open. PR #2975 is OPEN and changes `reminderTimer.ts` and `pageCanNotify.ts`, not `utilityWaitingNotice.ts`, and adds no page click handler in the diff hunks read. The loopback prohibition is at `Agents/Hybrid-Voice-Proposal.md:341`.

### Open-issue claim
CONFIRMED with a caveat. `gh issue list --state open --limit 200` returned 60 issues (under the limit, so complete by title; bodies read for about 10). None duplicates V1, V2, N1, N3 or N4. No closed issue found that rules a gap out (targeted searches only, not all closed issues). #2192 (open) is relevant to N2 and is not named (F4). "No issue exists" for the redirect-refusing proxy is consistent with `Maintainer-Context.md:56648` ("none found").

## Required corrections

F1 SUBSTANTIVE. N4 and group C omit the rulings that decided the current behaviour. MC-13294, amendment (`Maintainer-Context.md:55243`): the Node page notifies only while the tab is open and secure, the tool is offered only then, otherwise list-only, and "reminders missed while closed show as missed". MC-13201 (`:54562-54570`): "D (web push) was not chosen" for reminder delivery. So N4 is ruled behaviour and group C would reopen it. As written, a maintainer or designer reads it as an open defect waiting only on #2459. Smallest correction: in N4 and the group C row, cite both, state that this is the ruled behaviour, and that web push for reminders needs a new maintainer decision (with #2459, which is MC-14858 for waiting approvals only, as a prerequisite and not an authorisation). Also cite MC-13294 in N3 (plain http list-only was stated in the ruling's question context).

F2 EDITORIAL (factual). "The matrix predates speech servers" is false. The speech adapter with server support landed 2026-12-20 (`477d03703`, #2368); the matrix row was added 2026-12-22 (`e8a6d9e1a`). Correction: "The matrix row did not account for speech servers."

F3 EDITORIAL. Row 4: drop `,181` from the `folderDeleteSwitch.ts` citation. Row 8: cite the doc comment below the imports instead of `:1-5`.

F4 EDITORIAL. N2 should cite MC-12892 ("a notification that opens the conversation") and open #2192, whose issue text states it; #2934 records that #2192's remaining stages are Android only. This makes N2 a gap against a ruling, not only an inconsistency with the waiting notice. Add #2192 to the "Close by" list.

## Optional notes
- OMISSION (EDITORIAL), same class as N2: the scheduled-run "tools were blocked" notice also reaches Node pages through `canNotify()` and posts `new Notification` with no click handler (`scheduleToolReport.ts:122`). It falls in the "Reminders and notices" row. Smallest correction: add it to N2 or state that it is excluded.
- A computer browser needs granted permission as well as a secure page; Settings > Reminders offers the request (`RemindersSettings.svelte:101-103`). Group B's readme text should say so.
- Not checked: browser autoplay policy for auto-read on a Node page (`player.ts` resumes an `AudioContext`); Chrome local-network permission prompts for a public https page calling a loopback speech server; anything that needs a running browser.

## VERIFIED claims
Coverage; rows 1-7, 10-12 states; row 8 and 9 states; V1, V2, N1, N3 as stated; groups A and B; open-issue claim.

## OMISSIONS
MC-13294 and MC-13201 (F1); #2192 and MC-12892 (F4); the unclickable scheduled-run notice.
