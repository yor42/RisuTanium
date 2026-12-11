STATUS: DONE (read-only; partial gaps listed under UNCERTAIN)

# B4 reword: native reply ownership rows (#289 DV1-DV6, #296 DV1-DV7)

Checkout: C:\Projects\RisuAI\.claude\worktrees\1842, HEAD d1daf57d2. No device command run, no repo file edited. Scratch: only this report.
Labels: V = VERIFIED (read in source), I = INFERENCE.
Note: the #289 body in the issue lists only a summary of DV1-DV6 (no per-row text; "DV1-DV6 from the plan"). The row meanings below are reconstructed from the brief and the #289 "What changes" list, then checked against source. Row numbering is therefore a best mapping (I).

## Summary

1. REFUTED PREMISE: "ownership is only offered for a non-streaming send". Current source also owns a STREAMED OpenAI-compatible reply (`bindStreamGrant`, `ownedStream.ts`). `formatOwnsReply` returns true for OpenAICompatible regardless of streaming (src/ts/process/request/request.ts:637-643). The main send always asks for streaming (src/ts/process/index.svelte.ts:3059, `useStreaming: true`), and the DB switch `useStreaming` decides (request.ts:700). So either mode qualifies; the non-stream row texts still run if "Response Streaming" is OFF.
2. REFUTED/STALE: native success post writes NO logcat line. A "native post" cannot be confirmed from logcat today (details in section E). Only a skip-after-Stop line exists.
3. The mock has `--fail-every N` (HTTP 500) but NO mid-body drop. DV2b and any partial-body leg need a new flag (section B).
4. Which rows survive: all of #289 DV1-DV6 are meaningful but must be re-expressed (DV-dialog rows now use the Copy / Save as .txt / Discard / Later dialog and the reply error lane changed). #296 DV7 and DV5 race legs cannot run in a mock; DV5a/DV5b/DV5c are racy by design.

## A. Eligibility: how to make the synthetic chat qualify (V)

Grant is issued only when ALL hold (src/ts/process/index.svelte.ts:3030-3036 and grant.ts:23-29):
- Android transport (`isAndroidTransport()`), Tauri (globalApi.svelte.ts:3179 `isTauri && !internal`).
- The chat owner is a single character, `nowChatroom.type === 'character'` (a group chat never owns).
- Not Continue, not preview, not prompt preview.
Then at request time (request.ts:412): grant is offered only on the first attempt of the first fallback and only when `tools.length === 0` (no tool/function offered: keep tools/MCP/toolbox off for the character). Format gate (request.ts:722-727, 637-643): OpenAICompatible always owns; Mistral/NanoGPT/Ollama etc. never; Responses/Anthropic/Google only streamed.
The page must also see the native arm host (`hasNativeArmHost`, replyNotice.ts:190) or the send arms nothing and the page posts the notice itself (#296 rows then behave like stage 2).

Profile (V for labels; I where marked):
- Settings > Bot settings: select model "Custom API" (modellist.ts:566-570, `reverse_proxy`, format OpenAICompatible).
- Fields appear (BotSettings.svelte:246-262): "URL" (inline literal label), "Key/Password" (`proxyAPIKey`, en.ts:2616; blank is allowed), "Request Model" (`proxyRequestModel`, en.ts:2617), "Format" (`format`, en.ts:4241) = "OpenAI Compatible" (providerPlacement.ts:55).
- URL: the device must reach the mock; with `adb reverse` it is `http://127.0.0.1:<port>`. With the setting `autofillRequestUrl` on, the app appends `/v1/chat/completions` (requests.ts:546-560); otherwise give the full path. The mock only serves `POST /v1/chat/completions` (mock-openai.mjs:217). Request Model any text.
- Streaming: the checkbox "Response Streaming" (`settingsPage.responseStreaming` = "Response {streaming}", en.ts:1293 + 2480; BotSettings.svelte:441). Turn it OFF to match the non-stream row text; ON also qualifies (I: the stream blob path; stage-3 rows were written for non-stream).
- Local network: 127.0.0.1 counts as a local-network host (localNetwork.ts:80) but only changes route when `localNetworkMode` ("Local network mode (experimental)") is on (shared.ts:10-12); leave off. A streamed request to localhost is only blocked on non-Tauri (requests.ts:617-624), so Android is fine.
- The mock logs every request as `event:"request"` JSON with path/status/stream/bodyBytes, no body text (mock-openai.mjs:81-88, header lines 12-13).
- Retry caution (I): a visible page may retry a failed request (`requestRetrys`); an announced failure is final (`endsTurn`, requests.ts:760-766, 673-676), a non-announced one is not. So the stub request count is 1 only when the native notice announced it (hidden + armed + opted in). On a visible page expect count > 1 for a 500; this is the row's own observable for DV2.
- Reply notifications opt-in: Settings > Display, toggle "Reply notifications" (en.ts:605, ReplyNotificationsToggle.svelte:31); Android system notifications must also be on (en.ts:607 "Notifications are off for RisuTanium in Android settings...").

## B. Mock endpoint capabilities (V, Agents/Tools/device/mock-openai.mjs)

Flags: --port, --delay-ms, --chunk-delay-ms, --fail-every, --seed, --log, --pid-file, --reply-bytes, --chunk-bytes, --tool-call, --tool-args (lines 1-3, 56-67).
- HTTP 500 on demand: `--fail-every N` answers the Nth, 2Nth... chat request with 500 `{"error":{"message":"mock failure"}}` (lines 229-233). `--fail-every 1` fails every request. There is no per-request/on-signal switch; "first request fails, second ok" is not possible, "second fails" is `--fail-every 2` after one ok request. Counter counts only POST chat completions (line 229).
- Latency: `--delay-ms N` waits N ms after the body is read, before replying (line 207); applies to non-streamed and streamed alike (it also delays /__ping). Use e.g. 70000 for a hidden >60 s leg (I that no client timeout fires earlier; not read).
- Mid-body drop: NOT supported. Streams always finish with `[DONE]` (line 189); non-stream always writes a complete body with Content-Length (line 142-143). Minimal missing flag (proposal only): `--drop-after-bytes <n>`: write the response head, write n bytes of the body (Content-Length set to the full size), then `response.destroy()`; for SSE, same cut after n bytes of the stream. This enables #296 DV2b (transport failure) and a partial-stream record leg.
- Stream with slow chunks for hide-during-stream legs: `--chunk-delay-ms`.

## C. Current behaviour per row

Common mechanism (V): the page offers a grant; `bindGrant`/`bindStreamGrant` binds it (requests.ts:638, 740); `globalFetch` takes it once, marks invoked and, when an arm payload exists, arms the native notice before the invoke (globalApi.svelte.ts:3179-3187). The record is consumed only after a commit that holds the reply (grant.ts header; ownedBody/ownedStream).
Reconcile (reconcile.ts): runs at launch and on every return to visible (bootstrap.ts:929-934); gate = Android, writable page, first setup done, visible (bootstrap.ts:868-872). Listing states handled at reconcile.ts:472-545: live (skipped), incomplete/dead -> note "{name}'s reply was cut off when the app closed" (en.ts:591) and consume; terminal+failed -> "{name}'s reply failed" (en.ts:589 `replyFailedElsewhere`), terminal+stopped -> "{name}'s reply was stopped" (en.ts:598); terminal+done: body read, `recoverText`; null text (non-2xx, error field, unreadable, empty) -> "{name}'s reply failed" and consume; text -> `placeFinished`.
Notes are queued through `queueNotice` (bootstrap.ts:873): they are the notice lane, shown one at a time, closed by the person (alertPrompts.ts:260; S5d d90a32583).
Important: these notes are the reconcile's "elsewhere" lane. A visible LIVE failure now follows S5d: the error is queued as "Character: chat" prefixed text (en.ts `replyErrorChatLabel` = "{name}: {chat}", line 600) in the same lane, closed only by the person.

### #289 (stage 2: page applies a reply the native store kept)

DV1 (page applies a reply the native kept; reconcile at launch).
 (a) V: Reply that ended natively while the page could not receive it and whose chat exists (state `ok`) -> `applyRecoveredReply` (index.svelte.ts:644-763): appended as a char message with key as `chatId`, output script pass, `reloadKeys`, save mark, output trigger and chat listeners run; no TTS/auto-continue/image gen; if the chat is not on screen the unseen mark is set (line 729-732) = chat-list dot "New reply" (en.ts:603 `chatNewReplyDot`). Record consumed only after the commit that saves it (`holdRecoveredReply`, line 743). If the message already exists -> consumed (reconcile.ts:317-319). No note on success.
 (b) How a tester gets "the page could not receive it" in a mock: the live path delivers when the page is merely hidden (`deliverWhileFrozen: true`, requests.ts:749), so hiding alone usually does NOT exercise the recovery. Candidate drivers (I, untested): (1) reload the page while the stub delays (CDP Page.reload, `beforeunload` handler may need a dialog accept; reloadGuard.ts); native process and request survive a page reload because the request is Rust-owned (I); (2) a real WebView freeze (screen off for long enough, device-dependent, not deterministic). Process death kills the native request too (leg = DV-cutoff below, not DV1).
   Flags: `--delay-ms 20000`; send; reload page during delay; wait for reply; after reload the launch reconcile appends it.
 (c) Verbs: reload page (CDP), optionally hide/screen off. Evidence: chat contents via CDP (message with the mock `[mock-reply]` marker, mock-openai.mjs:24); stub log shows exactly 1 request; no note; after reload the same message appears once (no duplicate: key = message chatId). Logcat: no tag for the apply.
 (d) Meaningful, keep (rebased on: recovered replacers now bounded to 60 s each, S7c 2ccc4932f, reconcile.ts:148-173; per-chat admission, S5a 105915cbe: a recovered apply defers while a send holds that chat, index.svelte.ts:659-661, then reruns on release, lines 616-630).

DV2 (consume only after a save commit that contains the reply).
 (a) V: record is consumed after `holdRecoveredReply` waits for a commit whose per-character verdict is saved; skipped/gone/absent handled by `characterCommitVerdict` (see #289 body; pageState.ts, characterSaved.ts not re-read in full).
 (b/c) Not observable from the chat UI; the record store is native. Needs a file listing of the app's reply store (not logcat). Mock cannot make a save commit fail. I: cannot be cleanly run on device; best proxy = after DV1, force-kill the app before the save commits (race, not repeatable) and relaunch: the reply must still be there or be re-applied, never lost.
 (d) Largely covered by unit tests; keep as "no loss after kill right after apply" leg only if cheap; otherwise merge into DV1 as an observation (reply present after relaunch).

DV3 (parked reply: chat deleted or in Trash).
 (a) V: for state `gone` or `trashed` the record is parked (`store.park`) and queued for the dialog (reconcile.ts:306-316). Dialog (bootstrap.ts:857-865 asks `askPrompt({type:'parkedReply', msg: language.parkedReplyTitle, ... ownScheme:'saveGuard'})`; ParkedReplyPrompt.svelte:48-61):
   - Title: "Reply could not be added" (en.ts:593)
   - Body: "{name}'s reply arrived after its chat was deleted or moved to Trash. It is kept on this device until you discard it." (en.ts:594), then the reply text as plain text.
   - Buttons: "Copy" (`language.copy`, en.ts:4487), "Save as .txt" (en.ts:595), status line ("Copied" or "<Error>: Copy failed"), then "Discard" (en.ts:596) and "Later" (en.ts:597, confirm-styled).
   Copy and Save as .txt leave the dialog open (ParkedReplyPrompt.svelte:6-11). File name is `<name>-reply.txt`, path chars replaced by `_` (line 26-29, 40). A failed save shows `<ErrorName>: Save as .txt` (line 43; the #289 known limit).
 (b) Steps: send with `--delay-ms 25000`, immediately delete the chat (or move character to Trash) and let the reply arrive. This needs the page's delete path to retire the key: deleting a chat while a send runs makes the page retire the key (isRetiredReply) and drop the record WITHOUT a note (reconcile.ts:477-480, `dropRetired`; applyRecoveredReply `retired`). So the live "delete during send" leg may never reach the dialog. To reach the parked dialog the page must not be the one that retired it: delete the chat while the page is reloaded/not tracking (I). Suggested: send, reload the page (reconcile idle), delete the chat via the second path only after the reload while the native request is still pending, wait for reply, background/foreground to trigger reconcile (visibilitychange, bootstrap.ts:929). UNCERTAIN whether this deterministic sequence parks (I).
 (c) Evidence: dialog text via CDP DOM (`[data-parked-reply]`, `[data-parked-reply-text]`, `[data-parked-reply-status]`). Verbs: reload, delete chat, hide/show app.
 (d) Meaningful.

DV4 (dialog answers).
 (a) V: Discard -> `store.discard(key)` (no confirm step); Later -> keep; Back/Escape/other exits -> `later` (alertBack.ts:41 `{kind:'answer', message:'later'}`, alertEscape.ts:30 ignore; bootstrap.ts:864). Items are shown one at a time ordered by `createdMs` (parkedDialog.ts:39). A failed discard keeps the record and tells the person (`discardFailed`). No asker installed -> nothing shows, record stays parked (parkedDialog.ts:36-38).
 (b) Steps: after DV3, press Back (hardware/gesture): dialog closes, relaunch: dialog returns once per launch (`reported` set, reconcile.ts:243, once()). Press Later: same. Press Discard: gone for good; relaunch shows nothing.
 (c) Verbs: Back, Later, Discard, force-stop + relaunch. Evidence: CDP DOM presence of `[data-parked-reply]`; one dialog per parked reply per launch.
 (d) Merge DV3+DV4 into one row "parked dialog: Copy, Save as .txt, Later, Back, Discard"; "Save as .txt" opens a system picker on Android, needs a real tap (I).

DV5 (cold character/chat is restored, never treated as gone).
 (a) V: `cold-character` -> `restoreCharacter` once per key per launch; `cold-chat` -> `preLoadChat` once (reconcile.ts:270-283). Still cold after the try: record kept for a later pass (lines 331-334).
 (b/c) Hard to make a character cold in a synthetic profile without a large library; I: depends on cold-storage threshold. Evidence would be the same as DV1. (d) Keep only if a cold-storage fixture exists; else mark NOT RUN (low risk, unit-tested).

DV6 (unreadable records are kept, MC-350).
 (a) V: record whose blob/listing cannot be decoded -> note "A saved reply could not be read. It is kept on this device. ({key}: {problem})" (en.ts:592), once per launch (reconcile.ts:257-261).
 (b) Needs a corrupted record in the native store; the agent rules say never hand-edit app state on devices (memory: Device test never hand-edit app state). NOT RUNNABLE on device without breaking that rule; unit-tested. (d) Obsolete as a device row; drop or keep as "NOT RUN, covered by unit tests".

New leg worth adding (mock-runnable, not in the row list): DV-cutoff. Send with `--delay-ms 60000`, force-stop the app while it waits, relaunch: state incomplete/dead -> note "{name}'s reply was cut off when the app closed" (en.ts:591; reconcile.ts:503-507) and no reply appended. This replaces the "kill" legs that are possible; the native request dies with the process (I).

### #296 (stage 3: native done/failed notice)

Gate (V, reply_notice.rs:74-95): the native notice posts only when visibility is HIDDEN at the terminal moment, the arm carried the opt-in/enabled flag (Kotlin `armFlags`, NativeReplyNoticePolicy.kt:69-70), and the outcome is: stored 2xx done -> "done"; stored non-2xx done or transport failure -> "failed"; everything else quiet (Stop, incomplete etc.). Visible or Unknown visibility -> quiet, page posts as before.
Notification content (V, ReplyNotifier.kt:97-139; notice.ts:11-30; replyNotice.ts:170-182; en.ts:634-635, 627):
- Done: title = the character's name, text = "Replied" (`replyNoticeText`), public (locked-screen) title "New reply" (`replyNoticePublicTitle`). Sound only when the app is hidden at the post (NativeReplyNoticePolicy.kt:76-80 `postSilent`: done silent iff app visible at post). Visibility private, tap opens that chat (`chatIntent`, ReplyNotifier.kt:143-149). Channel `reply_chime_v1` (ReplyNotifier.kt:177).
- Failed: same title, text "Reply failed" (`keepAliveFailed`, en.ts:627; notice.ts:12-14), always silent.
- Keep-alive card ("Generating a reply...", en.ts:5119) after native done becomes "Finishing up..." (en.ts:5121) without the Stop button; after native failure the card shows "Reply failed" with "Open the app to see why." (en.ts:627-628) (NativeReplyNoticePolicy.kt:213-223).
- Poll every 500 ms (NativeReplyNotices.kt:22). An arm not bound within the unbound poll limit is dropped (`pollStep` code 4).
On return to the app the page, told `announced`, skips its own system notification and chime; it still shows an in-app toast "{name} replied" (replyNotice.ts:236-241; en.ts:588 `replyFinishedElsewhere`) (V).

DV1 (hidden, then 2xx).
 (a) V: as above: one chime (post is sounding because hidden), card "Finishing up...", no second chime on return (page records `chimedFor`, replyNotice.ts:212-215, 236-241), tap opens the chat.
 (b) Opt-in ON, notifications allowed; mock `--delay-ms 70000` (or a streamed variant with `--chunk-delay-ms`); send; press Home (app hidden); wait for reply; observe shade; return and tap. The row's ">60 s hidden" has no 60 s constant in the notice code I read (I: it exercises a frozen page; UNCERTAIN what exactly the 60 s distinguishes, it is not in Kotlin/Rust/TS notice code I searched).
 (c) Evidence: shade text (title = character name, "Replied"); stub log 1 request; return: toast "{name} replied", exactly one notification; chat has the reply (CDP). "Native post" confirmation: see E.
 (d) Meaningful, the core row.

DV2 (stub 500).
 (a) V: hidden + armed + stored 500 -> code failed -> silent notification "Reply failed" with character name; card closes as Failed; page returns with an announced non-2xx done => final, no retry (requests.ts:760-766 for non-stream; 673-676 stream). Stub request count 1.
 (b) `--fail-every 1`, send, hide. (c) Shade text, stub log count 1 (`grep -c '"path":"/v1/chat/completions"'` on the log, count lines with status 500). On return the live error also appears in the notice lane as "{name}: {chat}" error text (S5d), closed by the person.
 (d) Meaningful.

DV2b (stub drops mid-body while hidden).
 (a) V by source: transport failure (`ReplyDetail::Transport`) -> failed code (reply_notice.rs:92) => same silent "Reply failed".
 (b) BLOCKED in the mock: no drop flag (section B). Minimal missing flag: `--drop-after-bytes <n>`. (d) Keep once the flag exists, otherwise NOT RUN. Alternative without a flag: kill the mock process while the response is delayed (the delay is before the head, so the client sees a connection error with no head: also a transport failure, I). `Stop-Process` on the mock while `--delay-ms` waits gives a head-less reset; the row's wording "mid-body" is not met but the code path (Transport) is the same (I).

DV3 (hidden for under 60 s -> one post).
 (a/b) Same as DV1 with `--delay-ms 15000`. Expect one post. I: the row intended to prove no double post when the page is not frozen yet receives the result live; source: page skips its own post iff `announced` reached it (replyNotice.ts:210-241). Merge into DV1 as a second timing (short and long delay).

DV4 (notifications off at arm).
 (a) V: `armFlags(optedIn, enabled, hasNotice)` = 0 unless both opt-in and Android notifications enabled (NativeReplyNoticePolicy.kt:69-70); flags 0 -> announce quiet (reply_notice.rs:82-85) -> no native post; the page posts as before (a page-side post also needs opt-in/enabled, replyNotice.ts:246-258, so with notifications off there is no system notice at all and the keep-alive card stays until the page's outcome).
 (b) Turn off "Reply notifications" in Settings (en.ts:605) or the Android channel/app notifications; send; hide; wait. Evidence: no shade entry for the reply; card unchanged until return. (d) Meaningful; two sub-legs (app opt-in off, system off).

DV5a/DV5b/DV5c (Stop vs done race).
 (a) V: a Stop tap that enters Stopping marks held tokens; a done poll for a marked token is skipped (SKIP_STOPPED, NativeReplyNoticePolicy.kt:164) and logs "Reply notice skipped after Stop" (NativeReplyNotices.kt:104). A failure is not skipped. Stop on a Generating card marks every held token (stopPressedAll, lines 148-152, 189-193). A new send after the Stop gets a new token and posts once.
 (b) Mock cannot create a deterministic race: the Stop must land in the window between native end and the next 500 ms poll (about 0-500 ms), and the Stop button is on the keep-alive notification (outside the page). With `--delay-ms D` the done instant is known to the stub only by the clock; a tester would tap Stop at D-0.2 s. NOT deterministic; mark NOT RUN or "best effort, 3 attempts" (I). Practical, deterministic variant that IS runnable: tap Stop long before the reply (stub `--delay-ms 60000`): native cancels, expect no "Replied" notice and, on return, toast "{name}'s reply was stopped" (en.ts:598 is the reconcile note; live Stop shows the page's stopped outcome). This only proves "stop prevents a post", not the race.
 (c) Evidence: logcat tag `NativeReplyNotices` line "Reply notice skipped after Stop" appears ONLY when a done answer was skipped due to a mark (the one positive native-side logcat line). (d) DV5a = the race is NOT RUN (unstageable); DV5b (Stop then new send posts once) is runnable: Stop on a delayed reply, send again with a fast stub, hide, expect exactly one "Replied" for the second.

DV6 (latency and main-thread cost, screen on and screen off).
 (a) Polling cost: 500 ms main-thread handler per held token (NativeReplyNotices.kt:22, 91-108).
 (b) Needs perf measurement (gfxinfo/jank); mock can supply a long reply. Meaningful only as a perf observation; soft bar (memory: perf bars are soft).

DV7 (kill between the end and the post).
 (a) V: the end is durable before the publish (#296 body). I: a record that ended `done` with `announced` false and a stored 2xx, with the process killed before the post, on relaunch is a normal terminal+done record: reconcile places the reply silently via `applyRecoveredReply` (reconcile.ts:508-545); it is NOT noted (the #296 expectation "the relaunch notes it once" does not match the non-stream source: only incomplete/dead/failed/stopped get notes). UNCERTAIN: a note may come from the stream path (`handleStream`, endNote) for a failed/stopped outcome only.
 (b) CANNOT RUN in a mock: the window is microseconds between the Rust terminal write and the poll publish; no stub control reaches it. Would need a debug build with a fault-injection pause (design change, not a flag in the mock). Mark NOT RUN; unit-tested (Rust tests announce_table etc.).
 (d) Reword to: "force-stop the app while the reply is pending (incomplete/dead): relaunch shows '{name}'s reply was cut off when the app closed' once", which is the runnable DV-cutoff above.

## D. Rows that cannot run in a mock (summary)
- #289 DV2 (save-commit verdicts), DV6 (unreadable record; never hand-edit state), DV5 (cold) without a fixture.
- #296 DV7 (instant between end and post), DV5a (sub-500 ms Stop vs done race), DV2b literal mid-body drop (needs flag; a killed mock is a substitute).
- DV1 of #289 needs a page-lost condition (reload) because a hidden page still receives the reply live.

## E. Privacy-safe confirmation of a "native post" in logcat (V + proposal)
V: the native success path logs nothing. NativeReplyNotices.kt logs only "Reply notice skipped after Stop" (line 104); ReplyNotifier logs only warnings on failure (lines 88, 137, 161, 169); the page's own post goes through ReplyNotificationsBridge.notifyState to the same `ReplyNotifier.notifyState` (HostMessageListener.kt:198, ReplyNotificationsBridge.kt:55-58), so a notification looks identical whichever side posted it. KeepAliveService logs "Page notice <state>" only for page keep-alive updates (KeepAliveService.kt:390, KeepAliveNotice.kt:194).
Privacy-safe evidence available today (I): (1) timing: the notification's post time against the stub log's `t` (mock-openai.mjs:84) while the app is hidden and no `adb` CDP page activity is attached; the page may be frozen then; (2) count only: `adb shell dumpsys notification` grep for package + `reply_chime_v1` channel and count entries, never the text; (3) on return: exactly one notification and the page toast "{name} replied" without a page chime (page took the `nativeAnnounced` branch, replyNotice.ts:236-241); (4) negative evidence: no "Page notice" Finishing line is not enough. These are indirect.
Proposal (labelled design opinion, a repo change for the maintainer): add a text-free `Log.i(TAG, "Reply notice posted done|failed")` in NativeReplyNotices.pollHeld next to the existing skip log; carries no key, name or text, and gives a one-line positive native signal.

## F. UI labels collected (V, src/lang/en.ts)
Parked dialog: "Reply could not be added" (593), body (594), "Copy" (4487), "Save as .txt" (595), "Discard" (596), "Later" (597), "Copied"/"Copy failed" (copyFailed 2603; `copied` key not re-read). Notes: `replyFinishedElsewhere` "{name} replied" (588), `replyFailedElsewhere` "{name}'s reply failed" (589), `nativeReplyInterrupted` "{name}'s reply was cut off when the app closed" (591), `nativeReplyUnreadable` (592), `replyStoppedElsewhere` "{name}'s reply was stopped" (598), `replyErrorChatLabel` "{name}: {chat}" (600), `chatNewReplyDot` "New reply" (603), `chatReplyErrorDot` "Reply did not finish" (604), `chatWritingBadge` "Writing a reply" (602), "Reply notifications" (605). Notification: "Replied" (634), "New reply" public title (635), "Reply failed" (627), "Open the app to see why." (628), card "Generating a reply..." (5119), "Finishing up..." (5121), "Stop" (5123), "Stopping..." (626), "Stopped" (629), "{count} replies writing" (631).

## UNCERTAIN / observations needed
1. Whether a hidden-but-live WebView page receives the reply itself (so DV1 #289 needs a reload to force reconcile). Settle by one device observation: hide 30 s with `--delay-ms 20000`, return, check chat and whether the stamp `announced`/record was consumed.
2. What "60 s" in #296 DV1/DV3 meant: not found in current notice code.
3. DV7 relaunch note claim.
4. Parked dialog reachability via delete-during-send (key retirement drops it silently).
5. `useStreaming` default for a fresh synthetic profile not read; set it explicitly.
6. Whether the page can be reloaded via CDP without the `beforeunload` guard (reloadGuard.ts); handle the dialog.

## Files read (all under C:\Projects\RisuAI\.claude\worktrees\1842)
Agents/Tools/device/mock-openai.mjs; src/ts/nativeReply/{grant,parkedDialog,notice,reconcile}.ts; src/ts/process/index.svelte.ts (480-565, 560-763, 2995-3150, 3365-3395, 3540-3575); src/ts/process/request/request.ts (385-435, 625-645, 690-740); src/ts/process/request/openAI/requests.ts (532-562, 600-770); src/ts/process/replyNotice.ts; src/ts/globalApi.svelte.ts (3170-3210); src/ts/bootstrap.ts (837-935); src/lib/Others/ParkedReplyPrompt.svelte; src/lib/Setting/Pages/BotSettings.svelte (205-345); src/lang/en.ts; src-tauri/src/reply_notice.rs (66-110); src-tauri/gen/android/app/src/main/java/io/github/yor42/risutanium/{NativeReplyNotices,NativeReplyNoticePolicy,ReplyNotifier,KeepAliveService,KeepAliveNotice}.kt (excerpts).
