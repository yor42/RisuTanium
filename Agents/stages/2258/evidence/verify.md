CLAIMS: 74 checked, 63 VERIFIED, 11 need correction (0 blocking). Overall: PASS WITH FIXES.

## Summary
FEASIBILITY.md for #2258 is sound on its decision-critical points. Every cited repository and pinned-crate line opens and says what is claimed. The DOCS rows hold against the live pages fetched this session, with one WRONG row (P18). All MEASURED rows match the PC-side server logs, which carry every probe event line. The corrections are label upgrades and three dangling or unsupported citations. None changes the recommendation (T-A or T-B plus E1, no FGS). No lease token, signing-secret content or personal Windows path was found under Agents\stages\2258.

Snapshot: worktree C:\Projects\RisuAI\.claude\worktrees\n1feas, HEAD bc637622b, untracked only Agents/mc/n1feas.md and Agents/stages/2258/. origin/main has since moved to 3a259cdfe (irrelevant to the cited files; the cited files were read in the worktree). Method: Read/PowerShell line extraction for READ claims; Invoke-WebRequest of 20 pages, tag-stripped to %TEMP%\risu-b715\n1feas\pages\*.txt, for DOCS; Select/regex on evidence\run-n9\server-6280.log (501 lines) and run-tab\server-6340.log (493 lines) for MEASURED. Execution, not reasoning, for those three.

## DOCUMENTS
- Agents\stages\2258\FEASIBILITY.md (158 lines, full)
- evidence\code-facts.md, docs-A.md, docs-B.md, run-n9\result.md, run-tab\result.md, both server logs, run-n9\adb-commands.log (reboot/net-status lines), probe\README.md and probe\src (grep only)
- Agents\mc\n1feas.md (MC-13280, 13281), bgdir.md (MC-13200..13212), subrun.md (MC-13140..13149)
- Agents\stages\2193\DESIGN.md :156-162, :207-222; Agents\stages\hybrid-v2\D1-DESIGN.md :310-312, SUBAGENTS-RESEARCH.md (grep)
- Pinned crates, versions checked in src-tauri\Cargo.lock: tauri 2.12.7, tauri-runtime 2.12.4, tauri-runtime-wry 2.12.5, wry 0.57.4, tao 0.37.3, tauri-plugin-http 2.8.1 (all match code-facts and the registry dirs)

## CLAIMS CHECKED (totals: 74 = 28 READ, 19 DOCS, 18 MEASURED, 9 label/MC/hygiene; 63 VERIFIED, 11 need correction)

### 1. READ claims (28 checked: 25 CONFIRMED, 1 OVERSTATED label group, 2 UNSUPPORTED)
All CONFIRMED by opening the line:
- wry WryActivity.kt:26-33 `WryLifecycleObserver.onCreate` runs once, calls onFirstActivityCreate and onFirstActivityCreateWry. CONFIRMED.
- tao ndk_glue.rs:331-379 spawns thread, looper, `main()`. CONFIRMED.
- tauri-runtime-wry lib.rs:4259-4274: Destroyed, empty window set, emits ExitRequested, ControlFlow::Exit unless Prevent. CONFIRMED.
- src-tauri/src/lib.rs:1117-1171: only `#[cfg(desktop)]` ExitRequested handling (:1120-1121). Repo-wide Grep of src-tauri for prevent_exit/ExitRequested finds only lib.rs:1121 and a test in restart_marker.rs:347. CONFIRMED.
- tao android mod.rs:200-207: `run` = run_return then `std::process::exit`. CONFIRMED.
- wry binding.rs:109-116 (REQUEST_HANDLER miss returns null) and :413-421 (IPC miss silently dropped). CONFIRMED.
- wry main_pipe.rs:150-154 (CreateWebView needs ActivityProxy) and :308 (setContentView). CONFIRMED.
- globalApi.svelte.ts:3272-3291 `invoke('streamed_fetch', {... headers: JSON.stringify(headers) ...})`. CONFIRMED.
- reply_store.rs:1-36 record shape (ticket, part, body, end). lib.rs:614-690 streamed_fetch plus native_reply_list/read_body/read_partial/consume. CONFIRMED.
- KeystoreCipher.kt:26-47 no user-authentication or unlocked-device requirement; KeyGenParameterSpec has no setUserAuthenticationRequired. CONFIRMED.
- VaultPolicy.kt:204-220 `KeyVaultPolicy.unwrap(envelopeText)`; :259-261 `VaultService.shared` singleton. CONFIRMED. Note: the process singleton is VaultService.shared wrapping the policy, which matches the row's meaning.
- HostMessageListener.kt:214 `BridgeCommand.VaultUnwrap` is the only unwrap call path (Grep of src/main: VaultPolicy.kt:289 dispatch, HostMessageListener.kt:43-44 wiring). CONFIRMED.
- AndroidManifest.xml :3-10 permissions (no SCHEDULE_EXACT_ALARM, USE_EXACT_ALARM, RECEIVE_BOOT_COMPLETED); :116-120 KeepAliveService `stopWithTask=true`, `foregroundServiceType=dataSync`. CONFIRMED. Grep of src-tauri\gen\android for AlarmManager/WorkManager/JobScheduler/BOOT_COMPLETED/<receiver>: 0 matches.
- KeepAliveService.kt:188 `START_NOT_STICKY`; :376-380 `onTimeout` handled. CONFIRMED.
- app/build.gradle.kts:125-135 dependency list has no androidx.work. CONFIRMED as cited; minSdk 24 (:56) and targetSdk 36 (:57) CONFIRMED (uncited in the report; code-facts gives :51-57). Caveat: the Tauri-generated `tauri.build.gradle.kts` (applied at :137) is not in the worktree, so "no androidx.work" holds for the checked-in file only (code-facts already lists this as UNCERTAIN; the report does not repeat it).
- utilityConversation.svelte.ts `sendUtility` :1289, `persistSettled` :1461/:1864. session.ts:41-52 reflushKey compare-and-write. saveLoop.ts exists; peerUi.ts exists at src\ts\storage\store2\ui\peerUi.ts (the report gives no path). CONFIRMED.
- DESIGN.md :158-161, :160, :209, :221 content as described (B-2 constraints, DV-7 to DV-9, B-2 final). CONFIRMED.
- D1-DESIGN.md:312 says grants are never in the database, .rtb or .bin. The report's R19/R20 row says "grants never stored with schedules" with that cite. CONFIRMED only through MC-13207 "Still stands" (bgdir.md:91), which draws that reading and labels it a records reading. The cite alone does not say "no grants in unattended runs". Optional rewording.

Needs correction:
- C1. OVERSTATED label. Section 1 item 2 says "(READ, section 2)" and the section 2 table header is READ. In code-facts these are INFERRED, not READ: (a) "swiping the task away ends the process through this path" (code-facts Q1c: INFERRED; UNCERTAIN item 1 says no device observation of Activity-finished-with-process-alive); (b) "a second android.webkit.WebView made from a Service ... gets neither asset protocol nor IPC" (code-facts Q1b: INFERRED; UNCERTAIN item 2 says a 20-line spike would show it). The READ part is only the registry lookups (binding.rs, main_pipe.rs). Relabel those two cells INFERRED from the READ lines, or add the device observation (pidof before and after back-press finish).
- C2. UNSUPPORTED citation. Section 4a T-A: "the documented Doze pattern, appendix H P-12". No "appendix H" or P-12 referent exists in Agents\stages\hybrid-v2, 2193, bgdir or mc (Grep). The only P-12 hits are unrelated (#1447). The Doze page does document `setAndAllowWhileIdle` firing in Doze (P13) but not "receiver enqueues expedited work". Replace with DOCS P13 and say the alarm-to-expedited-work chain is MEASURED (N-D, T5) rather than "documented".
- C3. UNSUPPORTED. Section 4b E4: "`SUBAGENTS-RESEARCH.md` called it the largest". SUBAGENTS-RESEARCH.md says "architecture change", "Tier 2 critical", "native run loop" (:12, :193, :237, :250-251); nothing calls it the largest. Cite those lines or drop "called it the largest".

### 2. DOCS rows P1..P19 (19 checked: 17 CONFIRMED, 1 WRONG, 1 UNSUPPORTED sub-claim in section 5)
Fetched myself from developer.android.com and support.google.com (20 pages, all HTTP OK). Spot-check list from the brief marked (*).
- P1 (*) CONFIRMED. fgs/restrictions-bg-start: "Apps that target Android 12 (API level 31) or higher can't start foreground services while the app is running in the background, except for a few special cases".
- P2 (*) CONFIRMED. The page lists "Your app invokes an exact alarm to complete an action that the user requests", the BOOT_COMPLETED/LOCKED_BOOT_COMPLETED/MY_PACKAGE_REPLACED receipt, "The user turns off battery optimizations for your app", high-priority FCM, notification/widget interaction, and SYSTEM_ALERT_WINDOW with the Android 15 visible-overlay note.
- P3 CONFIRMED. The full exemption text has no inexact-alarm, WorkManager or expedited entry (regex for expedited|WorkManager|JobScheduler|inexact|alarm hits only nav and the exact-alarm bullet). define-work page: "setForeground() can throw runtime exceptions on Android 12, and might throw an exception if the launch was restricted".
- P4 (*) CONFIRMED. AlarmManager reference: setAlarmClock and setExactAndAllowWhileIdle each carry "Alarms scheduled via this API will be allowed to start a foreground service even if the app is in the background". The third "allowed to start" hit is the permission-state broadcast.
- P5 (*) CONFIRMED. a14: "SCHEDULE_EXACT_ALARM ... is no longer being pre-granted to most newly installed apps targeting Android 13 and higher (will be set to denied by default). If the user transfers app data to a device running Android 14 through a backup-and-restore operation, the permission will still be denied." AM setAlarmClock still requires it for target 31+; a14 lists setAlarmClock among the APIs that throw SecurityException without it. Play (answer 13161072): USE_EXACT_ALARM "is a restricted permission ... for dedicated alarm, timer, or calendar applications".
- P6 CONFIRMED for the type/permission rules, dataSync prerequisites and specialUse review. The shortService "subject to the background-start rule" part is an inference from the types page ("can only change to another service type if the app is currently eligible to start a new foreground service") that docs-B itself marks PARTLY. Wording nit only.
- P7 (*) CONFIRMED. fgs/timeout: "If an app targets Android 15 or higher ... dataSync and mediaProcessing ... a total of 6 hours in a 24-hour period"; "shared by all of an app's foreground services of the specified type"; "if the user brings the app to the foreground, the timer resets".
- P8 (*) CONFIRMED. behavior-changes-15: "BOOT_COMPLETED receivers are not allowed to launch the following types of foreground services: dataSync camera mediaPlayback phoneCall mediaProjection microphone". The service-types page adds "Apps that target Android 15 or higher".
- P9 CONFIRMED. Play answer 13392821 dataSync rows: "Use for specifically user-initiated features"; "The video cannot show fully automatic or background backup or recovery".
- P10 CONFIRMED. persistent page: "WorkManager takes care of ensuring that this work persists and is rescheduled across device reboots"; define-work: periodic minimum 15 minutes, expedited quota "based on the standby bucket and process importance".
- P11 CONFIRMED. behavior-changes-all for Android 16: jobs concurrent with an FGS, and jobs started while visible that continue after, adhere to the job runtime quota; long-running page: "long running workers (which use foreground services) can exhaust your app's job quota".
- P12 CONFIRMED. power-details table values match (alarms 10/2/1 per hour and one per day; jobs 20 min per 60 min, 10 min per 4 h, 12 h, 24 h, once per day for 10 min; network "Disabled" for rare and restricted). Charging lifts limits ("a device in the charging state is given unrestricted resource access regardless of its app standby bucket"). Standby page: "Every manufacturer can set their own criteria". Restricted bucket added in Android 12.
- P13 CONFIRMED. doze-standby: "Defers standard AlarmManager alarms, including setExact() and setWindow(), to the next maintenance window"; "Alarms set with setAlarmClock() continue to fire normally"; "once per nine minutes"; power page "7 per hour"; AM "such as 15 minutes".
- P14 CONFIRMED. alarms page: "By default, all alarms are canceled when a device shuts down"; RECEIVE_BOOT_COMPLETED "only works if the app has already been launched by the user at least once".
- P15 (*) CONFIRMED. behavior-changes-all (Android 15): "the system also cancels all pending intents when the app enters the stopped state on a device running Android 15. When the user's actions remove the app from the stopped state, the ACTION_BOOT_COMPLETED broadcast is delivered". The report's "Android 15+ (earlier versions not stated)" is accurate. Related OVERSTATED claims are under C5 and C10 below.
- P16 CONFIRMED. background-starts: "started from a PendingIntent that was sent by the system (for example, from a notification tap)", SYSTEM_ALERT_WINDOW, visible window; no full-screen-intent exemption.
- P17 CONFIRMED. uidt: "User initiated jobs must be scheduled while the application is visible to the user (or in one of the allowed conditions)".
- P18 (*) WRONG (C4). The report says WebView "should always be instantiated with an Activity Context" "(no consequence stated)", and docs-B says "behaviour with a service context is NOT FOUND in docs". The live WebView reference page states the consequence: "If instantiated with an Application Context, WebView will be unable to provide several features, such as JavaScript dialogs and autofill." The constructor parameter text also reads "an Activity Context to access application assets". `pauseTimers` text is correct (pauses "all layout, parsing, and JavaScript timers for all WebViews", a global request). Correction: add the quoted consequence. It does not hurt the measured result, since the probe's WebView(applicationContext) ran fine without dialogs or autofill, but the doc claim is wrong as written and the "assets" wording is relevant to E2.
- P19 (*) CONFIRMED. doze-standby: "Google Play policies prohibit apps from requesting direct exemption from Power Management features--Doze and App Standby--in Android 6.0 and above unless the core function of the app is adversely affected"; table row "Task automation app. App's core function is scheduling automated actions ... Acceptable".

### 3. MEASURED rows (18 checked: 16 CONFIRMED, 2 OVERSTATED)
Compared FEASIBILITY section 1/4/5/6 numbers with run-n9\result.md, run-tab\result.md and the server logs. Drift recomputed from every `evt=js tick` line: Note 9 pid 25410 36 ticks max 5; pid 26892 23 ticks max 5; pid 7279 11 ticks max 5; Tab pid 26327 35 ticks max 4, pid 28929 23 ticks max 5, pid 30941 23 ticks max 5. Ping errors: 0 in both logs.
- N-A CONFIRMED: alarm latenessMs=71440 ("71 s late"); fgs_start_ok; 60/60 chunks; PSS 70347 KB to 83580 KB (70 and 84 MB); run_done; self_kill pid 25090 then new pid 25410.
- N-B, N-C CONFIRMED as observations (14 min and 7.5 min with no work_start, network=true). The "no network" explanation is OVERSTATED (C6, below).
- N-D CONFIRMED: latenessMs=966, work_start 0.48 s after alarm_fired (report says 0.5 s), 23 ticks, 60/60 chunks, PSS 72173 to 87075 KB.
- N-E CONFIRMED: work due 19:12:21 started 19:12:21; alarm 57936 ms late; deep state IDLE at three checks; phone on USB.
- N-F CONFIRMED with a 2 s nit: proc_start 19:29:11, BOOT_COMPLETED at 19:30:12 (61 s after proc_start), rearmed with the original at=1797590105235, work at 19:33:08 ran the page (11 ticks, 58 chunks, stream error at destroy), re-armed alarm fired latenessMs=220382. "Process started 63 s after the reboot command": adb-commands.log shows reboot intent 10:28:10.786Z and proc_start 10:29:11.511Z, so about 61 s; result.md also says 63. Immaterial.
- N-G CONFIRMED: armed pid 16842, force-stop, no alarm_fired through the 5 min wait and after the later launch; BootReceiver is the only re-arm path (Alarms.arm with rearm=true), so "the probe does not re-arm on launch" is supported by source.
- N-H CONFIRMED: bucket 40 (rare), work and alarm on time, same pid 17246.
- T0 CONFIRMED (sdk=36, canScheduleExact=false, ignoringBatteryOpt=false, standbyBucket=10, notificationsEnabled=false).
- T1 CONFIRMED: new pid 26327 at 09:33:56.670Z after self_kill of 26168 at 09:33:56.444Z (0.23 s); alarm latenessMs=90014; fgs_start_ok; 60/60 chunks; PSS 90252 to 113420 KB. Minor evidence inconsistency: Tab result.md says "No run_done line appeared" but the server log has `run_done reason=hold_elapsed ... pss_kb=91001` at 09:40:23.698Z.
- T2 CONFIRMED (exact_denied). T3 CONFIRMED (no work_start, no later lines for that work). T4 CONFIRMED: enqueue 09:51:20.665Z, work_start 09:54:24.949Z (184 s), setfg_refused `ForegroundServiceStartNotAllowedException ... mAllowStartForeground false`, stream 60/60, work_end stopped=false, PSS 53820 to 74064 KB. T5 CONFIRMED: latenessMs=90239, work_start 0.19 s after alarm, work_end stopped=false, PSS 56860 to 78645 KB.
- Section 1 aggregate claims CONFIRMED: "JS timers kept 5 ms or less of drift", localStorage and IndexedDB ok, stream ok, "54 to 113 MB PSS" (min 53820 KB in T4, max 113420 KB in T1).
- Section 6 header facts CONFIRMED: Note 9 SM-N960N Android 10 WebView 156, Wi-Fi off at start, after reboot and at end per net-status; Tab SM-X916N sdk 36 WebView 158; WorkManager 2.10.0, minSdk 24, target 36 (probe README:3); headless page is `WebView(ctx.applicationContext)` (PageHost.kt:43); 5000 ms tick (probe.html:39-46).
- OVERSTATED (C5). Section 1 item 4: "Reboot and force-stop behave as documented on the Note 9". The force-stop documentation fetched is Android 15 and later ("earlier versions not stated", P15). The Note 9 runs Android 10, so N-G measured an older platform against text that does not cover it. No Android 15 or later force-stop row was run (MC-13280 grants no force-stop on the Tab). Say "consistent with" and name the version gap. The reboot half (alarm lost, BOOT_COMPLETED re-arm) matches P14 and is fine.
- OVERSTATED (C6). Section 6 N-B, N-C: "the phone had no network (Wi-Fi off by policy), so the constraint was unmet". The only network evidence is the reduced `net-status wifi_enabled=off associated=no validated=no` line (adb-commands.log:7-11; "output reduced on the host"). Mobile data and a SIM were not checked. The Tab's T3 (network=true, no work_start in 10 min) and T4 (network=true, ran after 184 s) did not behave consistently either, so the constraint explanation is not established. The report already says "No conclusion about the host", so only the causal sentence needs "probably".
- Evidence-set gap (see OMISSIONS).

### 4. Label and MC checks
- MC-13281 and section 8 Q-N1: CONFIRMED consistent. MC-13281 answer is "Final for tool-free (Recommended)"; effect "A headless page (E2) or a Tauri patch (E3) is considered only if tool runs or FR-3 need them later". Section 1 item 3, section 5 N6 and section 7 row 2 say the same.
- MC-13146 item 1 and addendum: CONFIRMED consistent, with one wording problem (C7). Item 1's test is "if a service-owned WebView can boot store2 and unwrap the key, build it; if not, fall back to notify-to-run and return to the maintainer". Section 8 says N1 "measured that a service-owned WebView runs in a job ... but cannot reach the app's assets or IPC without the E2 shim". The first half is measured (N-D, N-F, T4, T5). The second half is INFERRED from the wry reads (C1) and was not measured. Store2 boot and key unwrap inside a WebView were not tested at all. The report correctly flags that putting the spike after E1 is its recommendation and not a ruling, and Q-N1 was asked, so this is a labeling fix, not a contradiction.
- MC-13146 addendum (inexact for runs, no exact-alarm prompt) and item 3 (boot re-arm only): CONFIRMED consistent with sections 4a (T-C "belongs to N2", T-D "re-arm only") and 7 row 1.
- MC-13204 (no force-stop guarantee, delays accepted): CONFIRMED consistent with R10 and R14. R14 adds "(and jobs)" to "Force-stop cancels alarms", which no fetched page and no probe row supports (C8, UNSUPPORTED; N-G tested an alarm only, P15 says "pending intents"). Drop "(and jobs)" or mark INFERRED.
- MC-13211 and T-E: the report says FCM is "Out: a new cloud dependency". MC-13211 says a push channel "is not approved by this direction and needs its own maintainer decision". Fine as a recommendation; "Not approved" would be exact (optional, C9).
- MC-13212 five fields: CONFIRMED present for every section 5 row (scenario, OS/arch/policy kind, mitigations, cost, T/P/O status).
- MC-13280 (Tab S9 probe, guard scope file, maintainer removes the probe): CONFIRMED consistent with section 6 header and Leftovers.
- MC-13200 (no pre-approved dependency, runtime or permission): section 7 and the T-B row route WorkManager and the boot permission through their own Gate 1. CONFIRMED consistent.
- Section 1 item 6 (T1 anomaly) is honestly labeled one rep, unexplained; the claim "fetched docs list no exemption for that case" CONFIRMED (P3 check). I could not verify any AOSP-side explanation from the fetched docs; do not add one without a source.
- Label upgrades found: C1 (INFERRED shown as READ), C7 (INFERRED shown as measured), C5 and C6 (above). No other INFERRED/UNVERIFIED claim is labeled higher than its evidence. T-B "JobScheduler setPersisted needs RECEIVE_BOOT_COMPLETED (INFERRED from the API, not fetched)" is correctly labeled.

### 5. Hygiene (item 5): PASS
Grep over all of Agents\stages\2258 (including both server logs and both adb-commands.log files) for `C:\Users`, `\Users\`, `yor42` (only the public package `io.github.yor42.*`), `lease`, `token`, `nonce`, `key.txt`, `keystore`, `password`, `secret`: no lease token, no signing-secret path or content, no personal Windows path. Hits are the word "Keystore" in prose, `%USERPROFILE%\AppData\...` in env-var form (reset-*-evidence.md), the request id `n1feas-n9a` (not a token), and `src-tauri` source cites. Device serials 29f3cde9193f7ece and R54WA00L3WH appear in result.md files; not secrets, but worth deliberate acceptance.

## Required corrections (none blocks the investigation record; fix before commit)
1. C4 (WRONG): P18 and docs-B: add the WebView doc's stated consequence for an Application Context (no JavaScript dialogs, autofill; "Activity Context to access application assets").
2. C1: relabel the swipe-away-kills-process and second-WebView-from-Service outcomes as INFERRED in section 1 item 2 and section 2, or add the device observation.
3. C7: section 8 and section 1 item 2: say "cannot reach assets or IPC" is read from wry source, not measured; store2 boot and key unwrap in a WebView were not tested.
4. C5: section 1 item 4: force-stop is "consistent with" the Android 15+ text, measured on Android 10 only.
5. C2: remove or replace the dangling "appendix H P-12" citation.
6. C3: replace "SUBAGENTS-RESEARCH.md called it the largest" with what the file says, or drop it.
7. C8: R14 "(and jobs)": remove or label INFERRED.
8. C6: N-B/N-C "the phone had no network": soften to "probably" (only Wi-Fi state was recorded, in reduced form).

## Optional notes
- C9: T-E wording "Out" could read "not approved (MC-13211 needs its own decision)".
- N-F "63 s after the reboot command" is about 61 s by PC timestamps (nit).
- Tab result.md T1 "No run_done line appeared" contradicts its own server log (`run_done` at 09:40:23.698Z); fix result.md or ignore (FEASIBILITY does not use it).
- The "no androidx.work" statement is bounded to app/build.gradle.kts; the generated tauri.build.gradle.kts is not in the tree (state it once in code-facts or section 2).
- Base `bc637622b` is correct for the worktree but origin/main is now 3a259cdfe; no cited file changed meaning from that (not diffed).

## VERIFIED claims (63): see section lists above
READ 25, DOCS 18 (P1-P17 and P19, with the P6 shortService nit), MEASURED 16, MC/label/hygiene 4 (MC-13281, MC-13146 addendum and item 3, MC-13204 apart from "(and jobs)", MC-13212 fields, MC-13280, MC-13200 handling counted together; hygiene PASS).

## OMISSIONS
- Evidence completeness: run-n9\result.md names per-row raw files that are not in the evidence folder: events-N-A.txt, events-N-B.txt, events-N-B2.txt, events-N-C.txt, events-N-C2.txt, events-N-D.txt, events-N-E.txt (and -mid), events-N-F-pre.txt, events-N-F.txt, events-N-G.txt, census-*.txt; run-tab names T3-raw.txt, T4-raw.txt, T5-raw.txt. Only events-N-H.txt, both server logs, both adb-commands.log files and the reset evidence are present. The server logs hold every devlog line, so all MEASURED numbers were still verifiable, but the "raw logs" the FEASIBILITY header implies are partly missing from the tracked set. Either add the files, or reword result.md to say the server logs are the raw record. Not a safety item.
- No Android 15+ force-stop measurement and no Android 12+ BOOT_COMPLETED measurement exist; the report states both as not measured or as documented, which is consistent (see C5).
- No device row covers the Tab S9 after a reboot or force-stop (MC-13280 forbids); the report lists these as unmeasured. Consistent.
