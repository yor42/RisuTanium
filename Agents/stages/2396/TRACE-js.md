STATUS: COMPLETE (read-only trace, no execution, origin/main worktree rtbguardsize). Paths below relative to the worktree.

# Summary
- REFUTED premise (likely): the restore already takes both the foreground service and the screen hold. beginBusy('backupLoad') (src/ts/process/memory/busyActions.ts:132-135) begins an in-flight 'busy' token (maxAge 2h) AND holdKeepScreenOn(). The in-flight registry drives the Android keep-alive service (keepAliveService.ts, started once from src/main.ts:54). Every restore entry calls beginBusy('backupLoad'). So a restore started in the foreground already shows a "Working..." foreground notification (dataSync FGS) and keeps the screen on.
- What is NOT done: nothing pauses/aborts/resumes on visibility; the loop is page-driven and the page can still be frozen when hidden. Whether the real failure is (a) FGS never started / refused, (b) page JS frozen despite FGS, or (c) screen-off pagehide releasing the screen hold, needs a device observation (see UNCERTAIN).
- The restore's own copy says "Keep the screen on and this app in front until the restore finishes" (en.ts:885, restoreKeepLine.ts:5, only on Android) - text promises the user must keep app in front, i.e. the known stall is acknowledged in copy.

# 1. How the .rtb restore is driven (CONFIRMED, source)
- Entry: runRtbRestore, src/ts/drive/rtbRestoreEntry.ts:94. Callers (library, routed from backup router): rtbBootRestore.ts:150 (start-up/first-run), rtbRestoreEntry.ts:75 realRestoreDeps. Busy entry taken at :109 (`deps.beginBusy()` = beginBusy('backupLoad') at :75), ended in finally :168. Settings path: settingsRestore.ts:49 restoreFromBinFile -> loadBackupFromPicker({}, {card:true}).
- Sequence: settled() -> prepareRtbRestore (verify, hold, password) -> progress.phase('copy') :131 -> installRtbRestore (rtbRestoreInstall.ts:232) -> copyRtbEntries (rtbRestoreCopy.ts:558/586: copyAssets then copyInlays, opened writers via store.openWriter, pipeline from createPipeline) -> rereadUnits :294 -> commit via guarded committer (:418) -> finishRtbRestore.
- Page-driven: YES. JS in the page awaits source reads (importSource), optional block inflate in a Worker (rtbBlockClient.ts liveBlockInflater; falls back to calling thread when page hidden, :633-646) and native writes (tauriByteTransport/tauriStore2Batch, which switch to text/legacy commands when shouldBypassFrozenPagePaths(), tauriByteTransport.ts:1238, tauriStore2Batch.ts:130,151). Frozen-page defence exists in the transport (avoids timers/messages/raw fetch replies) so some hidden-page work is designed to proceed.
- Progress/counter state: in-memory only. CopyState counts submitted/equal/skipped/doneBytes/lastPercent (rtbRestoreCopy.ts:607-613); card via cardRestoreProgress/rtbCardDef (restoreProgress.ts; subtitle keepAppInFrontLine at :160-206); bytes callback progress.bytes('copy',...) (rtbRestoreEntry.ts:83).
- Persisted resume state: none found in the restore shell/copy. Copy appears idempotent (counts `equal` = already present are skipped) so a rerun re-diffs, but no persisted cursor. A restore marker exists for the commit (Store2 marker, rtbRestoreInstall.ts:41-45,275) - a crash guard, not a resume point. UNCERTAIN whether a killed copy is re-startable by user; not traced.
- Abort/cancel: RestoreProgress.cancelRequested checked before the copy (rtbRestoreEntry.ts:112); preparation "locks Cancel" at the copy start (:130, storeRestore.ts:311 lockCancel). So the copy is not user-cancellable. No AbortSignal.
- pagehide/visibilitychange: the restore shell and copy have NO handler (grep of rtbRestoreCopy.ts: none). Related only: rtbBlockClient pageFreezeWatch (:634) moves block inflate to main thread on hide; backuplocal export gzip same (:190); settingsRestore watchPickerReturn (picker only); rtbRestoreLog.ts:524 logs visibility (MEASURE only). keepScreenOn.ts:35 releases ALL screen holds on `pagehide` (releaseAll).
- Other restore drivers also beginBusy('backupLoad'): storeRestore.ts:213, backuplocal.ts:4045/4063, nativeImport.ts:971.

# 2. Keep-alive pieces (CONFIRMED)
- keepAliveService.ts (src/ts/android): createKeepAliveConsumer/startKeepAliveService (:798). Mirrors inFlightKinds() to host bridge: startState/updateState/stopAfterWithOutcome (v2) or start/update/stopAfter (v1). Native: KeepAliveService.kt, FGS type dataSync (AndroidManifest.xml:121, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC KeepAliveService.kt:228), onTimeout :376 -> window.__risuTaniumKeepAliveTimeout. 10 s linger (KEEP_ALIVE_LINGER_MS :77). Stop action only for chat/utility/tts; a 'busy' kind shows no Stop (noticeFor :286-296). State for busy-only = 'working' (stateOf :259-279), title language.keepAliveWorking ("Working..." en.ts:5411), closing "Finishing up..." (en.ts:5415). Elapsed chronometer: startedAtOf 'working' uses min since of request/embed/busy (:471-476). No progress/percent field in KeepAlivePayload (title, text, startedAt only; text only filled for generating chat).
- Keep-alive audio: src/ts/keepAliveAudio.ts createKeepAliveAudio(); used only by App.svelte:211, and App.svelte:203 returns early on Android (isAndroidTransport) - the tone is NOT used on Android; FGS replaces it.
- runKeepAlive.ts: per-Utility-run helper (token begin only while page visible; notice when waiting hidden). Not related to restore; no reuse needed. Its invariant (:6-7) matters: the system refuses an FGS started from the background.
- keepScreenOn.ts: counted holds; holdKeepScreenOn() -> host `set(true/false)`; releaseAll on pagehide. Used only by busyActions.ts:134 for 'backupLoad' (the only caller outside tests per grep).
- hostBridge.ts: keepAliveHost() :381, keepScreenOnHost() :367 (window objects or channel send). No wake-lock API in TS found (grep keepScreenOn/keepAlive only; no `wakeLock`/PowerManager search done on Kotlin side -> TODO(evidence)).
- Callers today of in-flight tokens: chat (process/index.svelte.ts:479), tts, utility, request (globalApi:1844), embed, save, busy (busyActions.ts:132). No busy-specific notification text.

Reuse verdict: a restore can reuse the existing service as is; the busy token already feeds it. Minimal call-site change, if device shows the gap is wording/visibility only: none in the call site; at most (a) a restore-specific title: add kind or title path (e.g. in-flight 'busy' with a restore label -> new language key in en.ts + 7 locales per MC-058) and/or (b) update restoreKeepAppInFront copy. If the gap is an FGS refused/frozen page, the call-site change is not enough (native/transport work).

# 3. Existing visibility-hidden handling in long jobs (CONFIRMED list)
- Transport: shouldBypassFrozenPagePaths users (tauriStore2Batch.ts:130,151; tauriByteTransport.ts:1244,1323; exportInline.ts:677; storage/store2/oldData/delete.ts:97 yield budget; pluginWriteTurns.ts:56).
- Block inflater worker fallback on hide (rtbBlockClient.ts:634); export gzip same (backuplocal.ts:190).
- Hidden reply save guard (process/hiddenReplySaveGuard.ts:145-161, 'save' token); saveOnHide.ts; denseIndexer.ts:30-60 and loreVectorFill.ts:112-184 (embeds pause/resume on hide), vectorPersist.ts:403,471; stageWriter.ts:338-400, schedHost.ts:352-388.
- The restore shell itself: none.

# BLAST RADIUS
- Changing beginBusy/inFlight 'busy' semantics affects every busy kind (import, export, backupSave, cleanup, hypaBulk, mcpWrite, themePack...). Count: beginBusy kinds in BusyKind = 14; 'backupLoad' begins at 8 sites (list above).
- keepScreenOn pagehide releaseAll applies to all holds.
- New language keys: en.ts + 7 locales, localeParity test (MC-058).

# LOAD-BEARING RISKS
- FGS start from background is refused by the system (runKeepAlive.ts:6); a boot-time/openedfile restore (rtbBootRestore.ts) or one started while hidden may never get the service. Native startForegroundNow returns bool (KeepAliveHandOff.kt:126,142).
- pagehide releases the screen hold: if screen-off/background counts as pagehide in this WebView, hold is dropped (keepScreenOn.ts:35) - the line "Keep the screen on" is then only advice.
- dataSync FGS has a system time limit (onTimeout KeepAliveService.kt:376); the busy token max age is 2 h (busyActions.ts:69), so a restore longer than 2 h loses its token even though the restore goes on.
- Copy is not cancellable and has no persisted resume point.

# UNCERTAIN (observation to settle)
1. Does a foreground-started restore on device, with app backgrounded, show the "Working..." notice and does the copy advance? Observe: adb logcat for KeepAliveService startForeground + window.__risuTaniumBusy snapshot + rtb restore log (MEASURE build, rtbRestoreLog.ts visibility events) across a background/screen-off.
2. Whether a killed/frozen copy can be rerun cheaply (not traced).
3. Native wake lock / Kotlin side (PowerManager) not inspected.

# Scratch artifacts
None besides this file. No repo edits.
