STATUS: PARTIAL-COMPLETE (all six questions answered; Q2 turn-loop and Q4 store2 internals read at header level only, see UNCERTAIN)

# N1 code facts (#2258), worktree n1feas @ origin/main bc637622b, read 2026-12-18

Labels: READ = I opened the line; INFERRED = reasoned from named READ lines. Paths: SRC = C:\Projects\RisuAI\.claude\worktrees\n1feas, REG = %USERPROFILE%\.cargo\registry\src\index.crates.io-1949cf8c6b5b557f, KT = SRC\src-tauri\gen\android\app\src\main\java\io\github\yor42\risutanium.

## Summary
- REFUTED premise: "the Rust runtime survives the Activity". In this build, destroying the last Activity (not a config change) makes tauri/tao exit the event loop and call process::exit (Q1c). A dead Activity with a live process is not a state this app has; a service-only process would have to be started with no Rust runtime at all, or the Tauri runtime must be kept alive by patching.
- A second WebView made from a Service cannot reach Tauri IPC or the `tauri://` protocol without patching wry or replacing both with own code (Q1b).
- Native code can decrypt connection keys without the page (Q3): Kotlin KeyVaultPolicy.unwrap needs only the envelope text, no user-auth. But the call path today runs only through MainActivity's WebView message listener, and the envelopes live in store2 (page-written).
- Android host has no AlarmManager, WorkManager, receiver, boot permission (Q5). One FGS, stopWithTask=true, START_NOT_STICKY.

## Q1 Tauri Android runtime lifecycle
Resolved versions, READ SRC\src-tauri\Cargo.lock: tauri 2.12.7 (l.4628), tauri-runtime 2.12.4, tauri-runtime-wry 2.12.5 (l.5009), wry 0.57.4 (l.6331), tao 0.37.3 (l.4560), tauri-plugin-http 2.8.1, jni 0.21.1/0.22.4. Registry has these exact dirs.

(a) Where Rust starts. READ:
- REG\wry-0.57.4\src\android\kotlin\WryActivity.kt:26-33: `WryLifecycleObserver.onCreate` (ProcessLifecycleOwner, "only runs once") calls `Rust.onFirstActivityCreate()` and `Rust.onFirstActivityCreateWry()`. Registered at WryActivity.onCreate:135, after `Rust.onCreate(this)` (:134).
- Rust.kt:14-17 `System.loadLibrary` in `object Rust`; externals :20-44.
- REG\tao-0.37.3\src\platform_impl\android\ndk_glue.rs:331-379 `onFirstActivityCreate` spawns a thread, makes a looper, runs `main()` (the app's `run()`, which builds the tauri App, SRC\src-tauri\src\lib.rs:904-1117). So the Rust runtime is a process-global thread started at first Activity creation, not owned by an Activity object.
- wry onFirstActivityCreateWry (REG\wry-0.57.4\src\android\binding.rs:268-289) attaches the main-pipe fd to the UI looper.
- MainActivity : TauriActivity (KT\MainActivity.kt:38); TauriActivity extends WryActivity (REG\tauri-2.12.7\mobile\android-codegen\TauriActivity.kt:14).

(b) Binding of protocol and IPC to the Activity's WebView. READ:
- WebView creation: wry main_pipe.rs:149-313 `CreateWebView` needs `activity_proxy(activity_id)` (:150-154; returns silently "no activity found" otherwise), constructs `RustWebView(activity, initScripts, id)` (:187-197), calls `activity.setWebView` (:237), `setContentView` (:308).
- Custom protocol: RustWebViewClient.shouldInterceptRequest (RustWebViewClient.kt:29-58) calls `Rust.handleRequest(rustWebView.id, ...)`. binding.rs:109-116 looks up REQUEST_HANDLER by webview id string; absent returns null (no response). Registered in wry mod.rs:228 at webview build; removed on destroy mod.rs:90-98.
- IPC: Ipc.kt:15-28 `addWebMessageListener(webView, "ipc", ...)` -> `Rust.ipc(webView.id, url, m)`; binding.rs:413 `IPC.lock().get(&webview_id)`; unknown id is silently dropped (no else, :413-421).
- Init scripts (the `window.__TAURI_INTERNALS__` shim) are injected per RustWebView via document-start script (RustWebView.kt:28-32) from Rust-supplied list.
- Kotlin classes are generic over WebView id strings, but the Rust side registrations (REQUEST_HANDLER, IPC, URL_LOADING_OVERRIDE, ASSET_LOADER_DOMAIN, ...) are created only inside Rust's `WebviewBuilder` flow and keyed by the id Rust chose. INFERRED: a plain `android.webkit.WebView(applicationContext)` made by a Service has no id, no initScripts, no `ipc` listener, no interceptor; page load of `http://tauri.localhost/` would fail (no handler) and `invoke` has no transport. Even reusing `RustWebView`/`Ipc`/`RustWebViewClient` classes from a Service, they would need a Rust-registered webview id, and Rust only registers one via CreateWebView, which requires an ActivityProxy (main_pipe.rs:150) and an Activity context (RustWebView ctor takes Context but wry passes the activity; `setContentView` at :308 needs an Activity).
- A Tauri plugin's Kotlin side (PluginManager.onCreate(this) in TauriActivity.kt:19) is also activity-bound.

(c) Activity destroyed, process alive. READ:
- WryActivity.onDestroy (WryActivity.kt:174-178) -> `Rust.onDestroy` and `Rust.onWebviewDestroy`.
- tao ndk_glue.rs:726-747: if not `isChangingConfigurations`, wakes `WindowEvent::Destroyed`; removes context/window manager.
- wry binding.rs:292-319 -> main_pipe.rs:504-515: unless config change, `destroy_webview` (drops IPC/REQUEST_HANDLER... mod.rs:90-98) and removes the activity proxy.
- tauri-runtime-wry-2.12.5 lib.rs:4259-4274: on Destroyed, when the window set is empty, emits `RunEvent::ExitRequested` and sets `ControlFlow::Exit` unless the app callback prevents it.
- The app's run callback (SRC\src-tauri\src\lib.rs:1117-1171) handles ExitRequested only under `#[cfg(desktop)]` (:1120-1129); nothing calls prevent_exit on Android. Grep ExitRequested/prevent_exit in lib.rs: only :1121. So exit proceeds.
- tao android mod.rs:200-207 `run()` = `run_return` then `::std::process::exit(exit_code)`; :468-481 ExitWithCode returns the code.
- INFERRED: swiping the app away / finishing MainActivity kills the process through this path (consistent with the app's own comment "The service never outlives its activity", KT\MainActivity.kt:640, and `KeepAliveService.stop` in MainActivity.onDestroy :653). Also the manifest has stopWithTask=true. A back-press finish while process lives, then relaunch, would hit `onFirstActivityCreate` only once per process (ProcessLifecycleOwner onCreate) but the Rust thread has already exited: INFERRED risk that relaunch in the same process finds no runtime; the process.exit makes this moot because the process is gone. UNCERTAIN: no device observation of Activity-finished-with-process-alive; observation to settle it: finish MainActivity via back with adb logcat for `RunEvent::ExitRequested`/process death (adb shell pidof before/after).
- Rust can exist without an Activity only for non-window work, but the tao event loop thread is the one that exits; spawned tokio/std threads would be killed by process::exit too.

Conclusion Q1: Existing page code (tauri invoke, plugins, store2 via Tauri files store, streamed_fetch) CANNOT run in a WebView not owned by an Activity without changes. Needed (INFERRED, ordered by invasiveness):
1. Keep the Tauri runtime alive past Activity destroy: patch/fork tao+tauri-runtime-wry (Destroyed -> no Exit), or app-side `prevent_exit` on `RunEvent::ExitRequested` for android (small, app-level, but then tao event loop must tolerate zero windows and wry's CreateWebView still needs an ActivityProxy, so a window cannot be recreated without an Activity).
2. A second webview needs wry changes: CreateWebView from an Application/Service Context instead of an Activity (main_pipe.rs:150, :308 setContentView, RustWebChromeClient takes WryActivity), or an own Kotlin WebView plus own handlers.
3. Own bridge alternative (no wry change): a Service-owned `android.webkit.WebView` with own `WebViewAssetLoader` for the built page assets, a JS interface/WebMessageListener, and a shim exposing only the few invokes the run needs, backed by Kotlin (or JNI to non-tauri Rust). This replaces tauri `invoke`, plugins and store access; page code that imports @tauri-apps/api would need the shim to impersonate `__TAURI_INTERNALS__`.
4. A native (Kotlin/Rust) run loop with no WebView avoids all of the above but cannot reuse the TS turn/tool loop (Q2).

## Q2 Where a Hybrid/assistant model turn runs today
READ:
- Utility/Hybrid send: `sendUtility` SRC\src\ts\process\utility\utilityConversation.svelte.ts:1289; settle write `persistSettled` :1461, called :1864; run registry utilityRuns.svelte.ts:25 (`startUtilityRun`), :77 (`utilityRunLive`). Tool loop state type `ToolLoopState` in SRC\src\ts\process\request\toolLoop (imported by mcp/*). All TS, in the page, reading `DBState`.
- Provider request path: SRC\src\ts\process\request\request.ts -> per-provider files; streamed requests use `fetchNative` (globalApi.svelte.ts:3095); non-streamed use `globalFetch` (:1836). Per SUBAGENTS-RESEARCH.md:65-67 (READ by me, not re-verified in source): streamed turns go through fetchNative with `useStreaming: workspaceId === null`.
- Tauri path of fetchNative: `invoke('streamed_fetch', {id,url,headers: JSON.stringify(headers), body base64, ..., replyOwner})` (globalApi.svelte.ts:3272-3291). Rust `streamed_fetch` SRC\src-tauri\src\lib.rs:614; `reply_store::owned_reply_for` :632. Headers (incl. the plaintext key) are built by the page.
- reply_store.rs (module doc :1-36): Rust is the only writer of a per-request record `<app data>/native-reply/r/<key>/` (ticket.json before send; part.bin chunk-by-chunk; body.bin + end.json at terminal). Commands native_reply_list/read_body/read_partial/consume (lib.rs:661-690). So the HTTP exchange and its reply body can complete natively while the page is frozen, and survive page death as a record the next page lists. It does NOT run turns: request blob is page-supplied and opaque (:35-36), nothing decides tool calls, builds prompts, or writes the conversation.
- Kotlin side: NativeStreams.kt, NativeReplyNotices.kt, ReplyNotifier.kt (channel `reply_chime_v1`, ReplyNotifier.kt:177, IMPORTANCE_DEFAULT :34) exist; I did not read their bodies. They notify and cancel; INFERRED not a model loop.
- Verdict: no part of the turn loop (prompt assembly, tool loop, settle save) runs natively. Only transport and body capture are native. Plugin :http (tauri-plugin-http 2.8.1) is in the lock; the provider path above does not use it for streamed turns (UNCERTAIN for non-streamed globalFetch, not traced).

## Q3 Keys
READ:
- KT\KeystoreCipher.kt:26-29 comment "AES-256-GCM keys in the AndroidKeyStore: no user-authentication, StrongBox or unlocked-device requirement"; KeyGenParameterSpec :41-46 has no setUserAuthenticationRequired. Grep setUserAuthenticationRequired over src-tauri kt/kts/xml/rs: 0 matches.
- VaultPolicy.kt: `KeyVaultPolicy.unwrap(envelopeText)` :204-220 needs only a base64 v1 envelope (keyId inside) and the Keystore; "Never generates"; missing key -> INVALIDATED. Process singleton `VaultService.shared` :259-261 (plain Kotlin object, no Activity).
- Who calls it: `VaultRequestRunner.handle` :286-292 via KT\HostMessageListener.kt:214 (`BridgeCommand.VaultUnwrap`), a `WebViewCompat.WebMessageListener` on MainActivity's page WebView. TS caller: SRC\src\ts\android\keyVault.ts:131 `unwrapKey` <- keyVaultStore.svelte.ts:18, unwrapAllForBoot :494 (boot unwraps every envelope; vaultBoot.ts:89). Page then holds plaintext in memory (keyAccess.ts `connectionKey` :23).
- Envelope storage: connections carry `keyWrapped` (keyAccess.ts:15 comment) inside the page's database (store2); no Rust/Kotlin reader of it was found by me (UNCERTAIN: not searched in Rust).
- INFERRED: a native scheduled host can call `VaultService.shared.policy.unwrap(envelope)` from a Service with no page and no unlock, provided it can obtain the envelope text without the page (e.g. a native-side copy of the due schedule plus connection envelope, or reading store2 bytes). The store2 on-disk format is page-codec encoded (Q4), so a native reader is new work. Device-locked behaviour: key has no unlocked-device requirement, but File-Based Encryption: before first unlock after reboot, credential-encrypted app storage is unreadable regardless (INFERRED from platform knowledge, unverified; DV-8 would settle it).

## Q4 store2 and single-writer saves
READ (header level only):
- Byte store selection: SRC\src\ts\storage\store\appStore.ts:63-101 (`getAppStore()`; isTauri -> Tauri files store; isNodeServer -> Node store).
- Commits: SRC\src\ts\storage\store2\saveLoop.ts (commit key with `epoch`/`seq`, `CommitKey` from ./format; `PeerParkPrompt.reason: 'peer-commit'|'replaced'|'tree-replaced'|'ff-revert'` :49-50; tracker.epoch bumped :471; `lastOwnEpoch` / `committer.ownsEpoch` :937-938). session.ts:41-52 `reflushKey` is compare-and-write at a read token ("a peer's write in between is never overwritten").
- So the protocol is optimistic: no writer lease. A second writer is a "peer": the other page notices a foreign epoch, parks (stops saving) and asks the person (peerUi.ts, saveLoop `parkedClean`/`decide`). Marker staging has an `owner` (peerUi.ownScheme test: `Staging {owner:'peer-page',...}`).
- INFERRED collision: a second WebView/page committing (or a native writer rewriting the commit key) in the same process produces a foreign epoch to the visible page, which parks and raises the peer prompt; unattended, the headless page would itself be parked by the visible page's commits. Consent files (`consent/schedule-state.json`, DESIGN B2) are in the Tauri store set and are written through `getAppStore()` (DESIGN.md:109).
- #2235-relevant code: tests `SRC\src\lib\Utility\UtilityScreen.park.svelte.test.ts`, `SRC\src\ts\process\utility\tests\utilityParkRun.svelte.test.ts`, `SRC\src\ts\process\mcp\tests\dispatchGate.test.ts` (Utility/Hybrid runs on a page that cannot save, run parks, tool dispatch gated). The production code for park is saveLoop/peerUi (above). I did not trace the dispatch gate source.
- Not found: any Rust-side exclusive file lock for store2 (not searched deeply; UNCERTAIN).

## Q5 Manifest and native services (READ)
- Manifest SRC\src-tauri\gen\android\app\src\main\AndroidManifest.xml: permissions INTERNET, FOREGROUND_SERVICE, FOREGROUND_SERVICE_DATA_SYNC, WAKE_LOCK, POST_NOTIFICATIONS, VIBRATE, REQUEST_INSTALL_PACKAGES, ACCESS_NETWORK_STATE (:3-10). No SCHEDULE_EXACT_ALARM, USE_EXACT_ALARM, RECEIVE_BOOT_COMPLETED.
- Components: MainActivity (singleTask, exported, :20-26), PackSafeLaunchActivity (:100-106), ExitRecordActivity (:109-114), `.KeepAliveService` (`exported=false stopWithTask=true foregroundServiceType=dataSync`, :116-120), OwnFileProvider (:122-130). No `<receiver>`.
- KeepAliveService.kt: `onStartCommand` returns `START_NOT_STICKY` (:188); `onTimeout(startId,fgsType)` (:376-380) = serviceGone(), stopSelf(), MainActivity.deliverKeepAliveTimeout(); started via `ContextCompat.startForegroundService` (:626); `startForeground(..., FOREGROUND_SERVICE_TYPE_DATA_SYNC)` Q+ (:228); service channel `keepalive` IMPORTANCE_LOW (:524,:129-135); notification id 7421; PARTIAL wake lock only for native import/export (:589-620). `MainActivity.onDestroy` calls `KeepAliveService.stop` (MainActivity.kt:653). KeepAliveBridge.kt:73-74: a start from hidden throws on API 31+.
- Other channel: `reply_chime_v1` (ReplyNotifier.kt:177).
- Scheduling APIs: Grep `AlarmManager|WorkManager|JobScheduler|JobService|BOOT_COMPLETED|BroadcastReceiver|androidx.work|SCHEDULE_EXACT|RECEIVE_BOOT` over SRC\src-tauri (kt,kts,xml,gradle,toml,rs): 0 matches. ExitRecordWorker.kt is a plain class (:11), not androidx.work.
- Gradle SRC\src-tauri\gen\android\app\build.gradle.kts: compileSdk 36 (:51), minSdk 24 (:56), targetSdk 36 (:57); deps (:125-135): androidx.webkit 1.14.0, appcompat 1.7.1, activity-ktx 1.10.1, material 1.12.0, lifecycle-process 2.10.0, core-splashscreen 1.2.0. No androidx.work. (Tauri-generated tauri.build.gradle.kts, applied :137, not read; may add deps; UNCERTAIN.)
- Note: SUBAGENTS-RESEARCH.md:63 cites build.gradle.kts `:38-44` for sdk numbers; actual lines are :51-57 (stale citation).

## Q6 Documents
### Agents/stages/2193/DESIGN.md Part B
- :79 "Part B: #2194 scheduled runs"; :8 stage 1 = visible-only (MC-13141), Tauri-only, durable device file `consent/schedule-state.json`.
- :126 runner triggers: "boot, becoming visible, a <=60 s timer to the next due, the end of any Utility run. Nothing starts while `!isVisible()` (MC-13141) or unless `getAppStoreKind()` is 'tauri'".
- :99 schedule list key `utilitySchedules` (shared list, config root, byte bound 96 KiB :103); :109-110 state file shape v1 (arms, ledger, day, caps); :120 claim `owner` = page-instance id, boot turns foreign claimed -> `failed: interrupted`.
- :158-161 "B4 B-2: final behaviour on Android, consuming N1": mechanism left OPEN. "Facts (r1): no exact-alarm or boot permission; stopWithTask=true; START_NOT_STICKY (KeepAliveService.kt:188); no AlarmManager, WorkManager, receiver or second WebView. Candidates: BACKGROUND-DIRECTION.md section 3, plus a native request with a device-local outbox the page merges on its next start."
- :160 constraints N1 must meet: MC-13146(1); addendum (inexact for runs, no exact-alarm prompt); MC-13146(3) (boot receiver only re-arms); MC-13204; MC-13206 ("no second store2 writer depending on #2235; a headless page needs a hand-over both WebViews honour, SA C5"); B3 rules; a versioned due copy whose unreadable bytes are kept.
- :161 B-2 consumes N1's mechanism, trigger, due copy, re-arm, DV-7..9, lateness bound.
- :209 device rows DV-7 app swiped away -> reply persisted and notified, no tap; DV-8 after reboot; DV-9 Doze delay recorded. :221 feature complete only when B-2 passes DV-7..9.
- :234 table: "phone in a pocket at 08:00: missed ... OS (API 31+ refuses a background FGS start) + ARCH (no headless host)". :238 Node refusal #2235.
- :257 "no alarm, receiver or second WebView; key unwrap in the page; Android FGS and alarm rules (N1 confirms)".
- Catch-up: :8/:94 a disarmed due slot records skipped once; missed slots never auto-retry (MC-13144, :166 I-B8); narrow retries <=2 (:166).
Assumed/open: host mechanism, trigger, re-arm, lateness: OPEN (N1). Schedule record storage: assumed store2 config-root list + device file in Tauri store set, page-written; no native reader assumed. Key unwrap assumed in the page (:257).

### SUBAGENTS-RESEARCH.md (Agents/stages/hybrid-v2) Android-host claims
Section 1.6 (:61-72):
- :63 permissions present/absent; one service, stopWithTask, dataSync; no receiver/WorkManager/AlarmManager; targetSdk 36/minSdk 24 (cite stale, see Q5); service holds no work, START_NOT_STICKY; onTimeout (API 35+ dataSync limit); partial wake lock only for native import/export (MC-5419).
- :65 in-flight kinds `chat|tts|image|request|translate|embed|busy|save`; 10 s linger (`KEEP_ALIVE_LINGER_MS`, keepAliveService.ts:77); hidden start refused on API 31+ (KeepAliveBridge.kt:15-17,:47-60,:73-74); Utility/Hybrid/Iris call no beginInFlight.
- :66 non-streamed Utility/Hybrid request registers `request` only for the HTTP call; >10 s gap while hidden stops the service permanently for that run. :67 streamed requests via fetchNative register nothing. :68 settle write has no save guard. :69 notification Stop for request-only stops service not run.
- :72 device observation #2040: 45 s hide, 20/20; untested deep Doze, battery saver, restricted bucket, renderer freeze, process kill.
Section 3 (:144-185):
- :146 spec lines 50/111 (background network services; no automatic execution on resume).
- :154 B1 keep-alive registration must begin while visible (hidden start refused API 31+).
- :162 B2 dataSync 6 h per 24 h on Android 15+, shared budget across all dataSync starts; deep Doze untested; process death ends the run.
- :173 B3 Android exact alarms need SCHEDULE_EXACT_ALARM (denied by default Android 14+) or USE_EXACT_ALARM (Play policy); inexact setAndAllowWhileIdle or WorkManager periodic realistic, Doze shifts minutes to hours; page lives in MainActivity, no headless WebView; background activity starts restricted (Android 10+); FGS start from background restricted (Android 12+) with no exemption for inexact alarms/WorkManager ("docs knowledge, to confirm"); B3 needs service-hosted headless WebView or native (Rust) run loop = architecture change.
- :175 schedule record in store2 config-root list; restored schedule must not fire until re-confirmed.
- :184 B4 SAF/MediaStore observers die with the process.
- :257 (5.3 item 3) Android platform rules from docs knowledge to be confirmed against developer.android.com. (Doc-sourced claims in 1.6/3 about OS rules are unverified by me.)
- :250/:251 Q-B4/Q-Q1: any unattended run needs service-hosted headless WebView or native run loop.

## UNCERTAIN / observations that would settle them
1. Activity finished with process kept alive: not observed on device; settle with adb (pidof, logcat) after back-press finish. Source says process::exit (tao mod.rs:200-207) when window set empties and no prevent_exit.
2. Whether a Service-created plain WebView can load the bundled page: INFERRED no handler registered; a 20-line spike (WebViewAssetLoader + stub `__TAURI_INTERNALS__`) would show what the page needs.
3. Native reader for store2 bytes / connection envelopes: not searched in Rust.
4. Whether tauri.build.gradle.kts adds androidx.work: file not read.
5. FBE behaviour of the Keystore key before first unlock (DV-8).
6. Non-streamed globalFetch native path and utilityConversation's tool loop internals not traced beyond entry points.

## Scratch artifacts
None besides this file.
