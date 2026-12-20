STATUS: DONE (read-only trace, no execution, no device run). Ticket #2396, worktree rtbguardsize.
Paths: K = src-tauri/gen/android/app/src/main/java/io/github/yor42/risutanium ; M = src-tauri/gen/android/app/src/main/AndroidManifest.xml

## Summary (blocking caveats first)
1. REFUTED premise (if assumed): "the .rtb restore is a native job". It is page-driven JS. The Rust native import (native_import.rs, copiedBytes poll) is the .bin ASSET copy only. NativeImportKeepAlive therefore cannot see the .rtb restore's progress today.
2. A foreground service ALREADY runs during an .rtb restore, by an indirect route (busy in-flight token -> page keep-alive consumer -> KeepAliveService, state "working"). The measured stall (Findings-2026-12-16) happened with that machinery supposedly present, but whether the service/notification was actually up during that run is NOT recorded: UNMEASURED. This decides the whole ticket.
3. Wake lock is only taken for native import/export bytes, never for the page-driven restore.

## 1. Kotlin findings

### Manifest (M)
- M:4-7 permissions FOREGROUND_SERVICE, FOREGROUND_SERVICE_DATA_SYNC, WAKE_LOCK, POST_NOTIFICATIONS.
- M:117-121 KeepAliveService: exported=false, stopWithTask="true", foregroundServiceType="dataSync". (stopWithTask: swiping the app from recents stops the service.)
- KeepAliveService.kt:227-231 startForeground with FOREGROUND_SERVICE_TYPE_DATA_SYNC on API>=Q, plain on older. startForeground refusal -> stopSelf (233-236).
- KeepAliveService.kt:374-380 onTimeout (API 35 dataSync time limit): serviceGone(), stopSelf(), MainActivity.deliverKeepAliveTimeout() tells the page. So on API 35 a restore longer than the dataSync budget loses the service (dataSync cap is a platform rule; the exact figure is not in repo: UNMEASURED/unsourced here).

### Channel / text
- Channel id "keepalive", IMPORTANCE_LOW, name from R.string.keepalive_channel_name (KeepAliveService.kt:129-135, const 524). Notification id 7421 (:525).
- All card text is page-supplied (KeepAliveNotice.kt:7-8 "native holds no strings of its own"); v1 start = title+stopLabel strings, v2 = JSON notice (KeepAliveBridge.kt:47-61, 102-128). Empty title falls back to app_name (:479).
- Page text sources: src/ts/android/keepAliveService.ts (noticeFor :286-296; stateOf :259-279 returns 'working' when only busy/other kinds). Stop label is empty unless chat/utility/tts in flight (:291-294), so a restore card has NO Stop action.

### Jobs covered
- Service is a pure mirror of the page in-flight registry: "holds no work of its own" (KeepAliveService.kt:26-29). Header of keepAliveService.ts:1-8 lists reply, speech, image, translation, import, export.
- Page busy entries (busyActions.ts:132) call beginInFlight('busy', maxAge 2h :69) for every beginBusy, incl. 'backupLoad' (.rtb restore: rtbRestoreEntry.ts:75,109; .bin: backuplocal.ts:4045,4063; nativeImport.ts:971; storeRestore.ts:213; rtbBootRestore.ts:150). keepAliveService.ts consumes inFlightKinds (imports :13-16). So an .rtb restore does start the foreground service. CONFIRMED by reading; not confirmed by execution.
- Consequence: the busy token self-ends after 2 h (BUSY_TOKEN_MAX_AGE_MS, busyActions.ts:69), so a restore longer than 2 h would drop the keep-alive page-side. The 450k-asset run took ~hours on Note 9 (Findings 12-16) so this limit is reachable.
- Native import copy (.bin assets) and native export write: KeepAliveService.kt:561-577 builds NativeImportKeepAlive with nativeJobBytes(importCopiedBytes, exportActiveBytes). JNI: lib.rs:813-830 -> native_import::copied_bytes (native_import.rs:307-314, -1 unless slot.copying) and native_export::active_bytes.
- Replies: native reply notice arm/poll (NativeReplyNoticePolicy.kt; NativeStreams.setHostVisibility/armReplyNotice/pollReplyOutcome lib.rs:777-806). Stop tap cancels chat streams natively (KeepAliveService.kt:240-262, NativeStreams.cancelChatStreamsOrNone). Not relevant to restore.

### Wake lock
- Only PowerImportWakeLock, PARTIAL_WAKE_LOCK tag "risutanium:nativeImport" (KeepAliveService.kt:589-620, tag :534). Not reference counted (NativeImportKeepAlive.kt:58).
- NativeImportKeepAlive.poll (:64-82): every 15 s (NATIVE_IMPORT_POLL_MS :9; KeepAliveService.kt:96-111 chain; first poll 1 s :533). Acquires with 1 h timeout (:12) on first sight and on each change of bytes; releases when bytes==-1 or when count unchanged for 1 h. Only the Rust byte counters decide ("no page input takes the lock", :5-6).
- Therefore: no wake lock is held during an .rtb restore. The service holds process priority only.

### Page start/stop/Stop-tap
- start/startState -> ContextCompat.startForegroundService (KeepAliveService.kt:622-629), onStartCommand returns START_NOT_STICKY (:188). Stop via KeepAliveBridge.stop/stopAfter -> Context.stopService, deferred while a native job runs (KeepAliveBridge.kt:34-45, 75-90; NativeImportKeepAlive.pageStop :87-101). Page linger KEEP_ALIVE_LINGER_MS=10000 (keepAliveService.ts:77).
- Stop tap: ACTION_STOP -> display Stopping, page told via MainActivity.deliverKeepAliveStop (:247), 10 s foreground timeout (KeepAliveNotice.kt:28). Card has no action for busy-only work, so no Stop tap for a restore. Restore Cancel is a page card button, locked once the copy begins (rtbRestoreEntry.ts:130 comment "preparation has locked Cancel").
- Page suspended/activity backgrounded: service lives on (process foreground), ProcessLifecycleOwner ON_STOP only changes the card (dropped count line after 5 s; KeepAliveService.kt:115-121, KeepAliveNotice.kt:24); it never calls into the page and nothing restarts a frozen page. A hide polls at once (:321) for native jobs. The service does nothing to keep the WebView renderer running.

### Keep-screen-on host
- Page hold: busyActions.ts:71-72,133-135 holdKeepScreenOn() for kind 'backupLoad' (counted, keepScreenOn.ts:32-51; cleared on pagehide :35). Bridge KeepScreenOnBridge.set (KeepScreenOnBridge.kt:13-16) -> MainActivity.applyKeepScreenOn (MainActivity.kt:98-101) adds/clears FLAG_KEEP_SCREEN_ON on the window; cleared when a new page starts (:365). Window flag works only while the activity is visible/foreground: it does nothing for a user-pressed power button or Home.

## 2. Rust restore writer
- .rtb restore copy = JS pipeline, not a native job (Findings-2026-12-16 section 3 lines 35-38, re-read in source): rtbRestoreCopy.ts copyAssets (:313 pipeline.add) -> createRestoreAssetPipeline (backuplocal.ts:726) -> storage/tauriAssetBatch.ts:220/261 invoke('put_assets_batch' / '_b64') -> asset_batch.rs (up to 4 threads, temp+sync+rename). Pipeline closes batches at ~8 MiB/256 entries, max 4 in flight. Page drives each batch; Rust holds no job and no state across calls (stateless commands). Store2 units are staged separately via store2_put_batch.rs (put_store2_units_b64, tauriStore2Batch.ts:400/413) in the install stage after the copy.
- Yield: createYieldBudget with 50 ms interval, yieldFn yieldToEventLoop, NO `skip` hook (rtbRestoreCopy.ts:100,111; saveYield.ts:18-22 documents skip for a hidden Android page whose loop the system may freeze mid-yield). Not in use by the restore.
- Progress counter: none in Rust for this path. The only Rust counters are native_import copied_bytes (.bin asset slot) and native_export active_bytes. NativeImportKeepAlive could see the restore only if (a) a new JNI atomic fed by put_assets_batch is added and nativeJobBytes gets a third term, or (b) the service takes a page signal (violates the "no page input" rule at NativeImportKeepAlive.kt:5-6). A page-driven restore frozen by the OS would not advance a native counter anyway, so a counter would only gate the wake lock, not unfreeze the page.
- Resume/persisted state: no restore-progress journal in Rust. Restart behaviour is plan-level idempotency: prepare lists existing assets (listAssetsSized via rtbRestorePlan.ts:214-216) and counts equal-hash names as present (rtbRestoreCopy.ts RtbInstallFacts.assetsPresent :65; "grows only on a resume" Findings :36). So a restart re-reads the file from zero but skips already-written equal assets; the commit (install) happens after the copy, and a restart state is guarded by hold/marker (rtbRestoreHold.ts, install invariants rtbRestoreInstall.ts:38-58). INTERPRETATION from reading; the full resume UX was not traced.
- Cancel/abort: Cancel locked from the copy start (rtbRestoreEntry.ts:130); stopStreams on pipeline (RtbAssetPipeline type rtbRestoreCopy.ts:79); no Rust abort for this path.

## 3. Process / renderer priority evidence
- Repo contains NO renderer priority policy: grep of src-tauri/gen/android/app/src/main for setRendererPriorityPolicy, onTrimMemory, oom, processState, freez returned only ExitRecord importance fields (ExitRecordFormat.kt:89,335; ExitRecorder.kt:61), which record exit info, not live priority. UNMEASURED: whether the dataSync FGS raises the WebView renderer's (separate sandboxed process) priority. Android ties a bound renderer to the visible/binding state of the app, not to the app's FGS; the repo has no source or measurement for this.
- Measured stall (Agents/Findings-2026-12-16-restore-slow-450k.md section 5 lines 74-91, Note 9, Android 10, WebView Chrome/156, release APK 0.1.1, n=1): with the screen off or app Home'd the Copy-files counter stayed flat 12 consecutive 30 s samples each, CDP reads still answered (so the page JS thread was alive: loop not frozen, just starved/throttled), resumed immediately with an identical 355.6/355.7 MiB burst on return. The restore held the busy entry (so by code the service should have been running), but the report does not say the service/notification was checked: UNMEASURED. The doc itself says where the stall sits is not established (candidates: the 50 ms yield, WebView background throttling, suspended bridge).
- Also not measured: export behaviour hidden (Findings SIZING F9, Agents/stages/410/SIZING.md:72); wake-lock effect on the restore; Fold 7 (section 6).
- Note: wake lock (not held for restore) and screen-off: the stall at screen-off may be CPU suspend or WebView timer/task throttling; the repo cannot tell which. A cheap discriminating observation: rerun run I with `dumpsys activity services` + `dumpsys power | grep risutanium` captured, and with a temp PARTIAL wake lock manually held (adb shell cmd or a scratch build), to separate suspend from throttling.

## Open observations needed
1. Was KeepAliveService running (dumpsys activity services io.github.yor42.risutanium) during the stalled run I? Decides whether the ticket is "add a service" (already there) or "make the service effective".
2. dumpsys (oom adj) of both the app process and the renderer process (`dumpsys activity processes`, ps) during a Home'd restore.
3. Does the stall persist with a wake lock held and the screen kept on via FLAG_KEEP_SCREEN_ON only for the screen-off arm? (Home arm cannot be fixed by either.)

## Scratch artifacts
None (only this file).
