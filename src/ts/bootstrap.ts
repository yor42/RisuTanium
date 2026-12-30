import { appFsMkdirAll } from "./storage/appFs"
import { MEASURE } from "./process/memory/measureFlag"
import { installStageBench } from "./android/stageBench"
import { startBinaryStageProbe } from "./android/stageWriter"
import { bootMark } from "./bootMarks"
import { changeFullscreen, sleepForever } from "./util"
import { markAppInitiatedReload } from "./reloadGuard"
import localforage from "localforage"
import { get } from "svelte/store";
import { setDatabase, prepareDatabase, getDatabase, type Database } from "./storage/database.svelte";
import { applyUsageRetention } from "./usage/usageRetention";
import { reconcileChatDraftsAtBoot } from "./chatDraftStore";
import { sweepVectorsAtBoot } from "./process/memory/chroMemory/vectorPersist";
import { folderJournalAtBoot } from "./process/mcp/folder/folderUndo";
import { folderGrantsAtBoot, registerFolderGrantsDeleteStep } from "./process/mcp/folder/folderGrants";
import { startReminders } from "./process/utility/schedules/reminderTimer";
import { registerAssistantMemoryDeleteStep } from "./process/utility/assistants/memoryLifecycle";
import { registerNodeWorkspaceDeleteStep } from "./process/utility/nodeWorkspace/nodeWorkspace";
import { repairBootDatabase } from "./storage/bootRepair";
import { takePresetIdsMinted } from "./storage/presetMeta";
import { takeConnectionsMigrated } from "./connections/migrate";
import { takeStoredVertexTokenDropped } from "./storage/legacyVertexToken";
import { yieldToEventLoop } from "./chatShell/yieldToEventLoop";
import { whenVaultReady } from "./connections/keyVaultStore.svelte";
import { vaultBoot, type VaultBootHandle } from "./connections/vaultBoot";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { checkRisuUpdate } from "./update";
import { botMakerMode, selectedCharID, loadedStore, DBState, LoadingStatusState } from "./stores.svelte";
import { loadPlugins } from "./plugins/plugins.svelte";
import { loadRunnerPlugins } from "./plugins/apiV3/runnerPluginConsent.svelte";
import { askAboutPluginsFromLastStart } from "./plugins/pluginBootAsk";
import { alertError, alertMd, alertStaleAccountNotice, waitAlert, alertInput, alertToast } from "./alert";
import { queueNotice, noticesSettled, askPrompt } from "./alertPrompts";
import { handleWindowError } from "./windowErrorGuard";
import { characterURLImport, handlePendingRealmLink } from "./characterCards";
import { desktopLaunchImport } from "./desktopLaunch";
import { androidOpenedFilesImport } from "./android/openedFiles";
import { startLaunchNavigation } from "./android/launchTarget";
import { keepAliveHost } from "./android/hostBridge";
import { launchRestoreSignal, settlePackDecision, startLaunchOptions } from "./android/launchOptions";
import { desktopRestartSignal, startDesktopRestartQuery } from "./desktopRestart";
import { launchSignalFor, pageLaunchMarkerStore, runBootModulePreset, type LaunchPlatform } from "./process/modulePresetLaunch";
import { bootModulePresetResult } from "./process/modulePresets";
import { decodeRisuSave, decodeRisuSaveReporting, encodeRisuSaveLegacy, type SalvageOmittedBlock } from "./storage/risuSave";
import { legacyPartialFact, legacyPartialNoticeText, setLegacyPartialSave, type LegacyPartialSave } from "./storage/legacyPartialSave";
import { getPageStorageMode, pageMayGoLive, setPageStorageMode } from "./storage/pageStorageMode";
import { updateAnimationSpeed } from "./gui/animation";
import { bootThemePackStep } from "./themePack/packSafeMode.svelte";
import { language, loadLocale } from "src/lang";
import { markBootWrite } from "./bootWindow";
import { builtinIrisAtBoot } from "./process/utility/assistants/builtinIrisReconcile";
import { startObserveDom } from "./observer.svelte";
import { updateGuisize } from "./gui/guisize";
import { startRootAttributeMirror } from "./gui/rootAttributes";
import { startCharacterPutBack } from "./process/memory/characterPutBack";
import { startModulePutBack } from "./process/memory/modulePutBack";
import { moduleUpdate } from "./process/modules";
import { repairDatabaseIds } from "./process/chatIds";
import { repairCharacterTree } from "./storage/characterTreeRepair";
import { sweepAllWriteTemps } from "./storage/tauriAtomicWrite";
import { startInlayCopy } from "./process/files/inlayCopy";
import { queueInlayCleanupForCharacters } from "./process/files/inlayCleanup";
import { getAppStore, readMainFile } from "./storage/store/appStore";
import { StoreNotBinaryError } from "./storage/store/errors";
import { getStore2Boot, type Store2BootNotice, type Store2BootResult } from "./storage/store2/bootActive";
import { getActiveStore2Save } from "./storage/store2/saveActive";
import { scheduleAfterFirstFrame } from "./storage/store2/afterFirstFrame";
import { initRapidCBS } from "./parser/rapidcbs";
import { startStore2Maintenance } from "./storage/store2/maintenance";
import { nativeImportAtBoot } from "./drive/nativeImport";
import { nativeRtbRestoreAtBoot } from "./drive/nativeRtbRestore";
import { holdAdoptedClears, restoreInterruptedAtBoot, type SlotDecision } from "./drive/restoreMarker";
import { nativeExportAtBoot } from "./drive/nativeExport";
import { rtbNativeAtBoot } from "./drive/rtbNative";
import { clearBootScreen } from "./storage/store2/ui/bootScreen.svelte";
import { applyBootScreenLanguage, noticeText } from "./storage/store2/ui/bootText";
import { LEGACY_MAIN_FILE_KEY } from "./storage/blockKeys";
import { listBackupTimes } from "./drive/backupList";
import { clearArchiveMemo } from "./storage/bootArchiveMemo";
import { startAvatarThumbSweep } from "./media/avatarThumb";
import {
    afterNextSaveCommit,
    characterCommitVerdict,
    forageStorage,
    getCommittedSaveMarkCount,
    getSaveMarkCount,
    hasLiveSaveLoop,
    isSavingStopped,
    onSavingStopped,
    requestSaveNow,
    saveDb,
    checkCharOrder
} from "./globalApi.svelte";
import { flushSync } from "svelte";
import { flushPageBeforeLeaving } from "./process/saveOnHide";
import { confirmQuit, followTray, pageDesktopQuitDeps, registerDesktopQuit, registerTrayNavigation } from "./desktopShell/desktopShellNative";
import { startTrayMenuSync } from "./desktopShell/trayMenu.svelte";
import { installDialogWaitNotice } from "./dialogWaitNotice";
import { navigateFromTray, pageTrayNavigationDeps } from "./desktopShell/trayNavigation";
import { runQuitHandshake } from "./desktopShell/quitHandshake";
import { fillLang } from "./../lang/fill";
import { isAndroidTransport } from "./storage/tauriByteTransport";
import { markCharacterForSave } from "./storage/characterSaveMarks";
import { configurePageState, requestReconcile, setReconcileTrigger } from "./nativeReply/pageState";
import { installReplyCanceller } from "./nativeReply/retireOnDelete";
import { boundedRecoveredReplacers, createReconciler, recoveredReply, type ReconcileNotes } from "./nativeReply/reconcile";
import { reconcileGateOpen } from "./nativeReply/gate";
import { setParkedReplyAsker, showParkedReplies } from "./nativeReply/parkedDialog";
import { createReplyStore } from "./nativeReply/store";
import { isMobile, isNodeServer, isTauri } from "./platform";
import { isTauriDesktop } from "./tauriDesktop";
import { startQuickChatShortcut } from "./quickChat/shortcutController.svelte";
import { startQuickChatCompact } from "./quickChat/compactController.svelte";
import { maximizeAtBoot } from "./quickChat/compactNative";
import { defaultCall } from "./quickChat/shortcutNative";
import { registerModelDynamic } from "./model/modellist";
import { isRendererUnavailable } from "./parser/rendererChunk.svelte";
import { isRunnerPage } from "./process/utility/schedules/runnerPage";
import { loadNodeRunnerGate } from "./process/utility/schedules/nodeRunnerGate";

const appWindow = isTauriDesktop ? getCurrentWebviewWindow() : null

/**
 * Loads the application data.
 */
export async function loadData() {
    if (MEASURE) installStageBench()
    if (MEASURE) bootMark('loadData-start')
    const loaded = get(loadedStore)
    if (!loaded) {
        // Compiles the wasm while storage loads; the promise never rejects, and a failed init leaves every parse on the JS parser.
        const rapidCBSInit = initRapidCBS()
        // The workspace step (order 50) of an assistant delete comes first, in its own guard; it does nothing off a Node page.
        try {
            registerNodeWorkspaceDeleteStep()
        } catch (error) {
            console.error(error)
        }
        // Before any dialog of the boot can be asked, so one that waits on an unseen app announces itself on every platform.
        try {
            installDialogWaitNotice()
        } catch (error) {
            console.error(error)
        }
        // The grants step of an assistant delete is registered here, at app init and on every platform, so no delete can run
        // before it exists. Its removal guards the native call itself.
        try {
            registerFolderGrantsDeleteStep()
        } catch (error) {
            console.error(error)
        }
        // The memory step (order 200) joins the same registry in its own guard, so a failure of either leaves the other.
        try {
            registerAssistantMemoryDeleteStep()
        } catch (error) {
            console.error(error)
        }
        // What a read-only legacy page installed that is not the whole current save (a partly decoded main file, or a
        // numbered backup), kept for the export and told once after the page may go live. Null for everything else.
        let legacyPartial: LegacyPartialSave | null = null
        // The notices the store2 boot dispatch raised, posted after the database is installed so they are in its language.
        let store2Notices: readonly Store2BootNotice[] = []
        // What the character list of the installed tree needed before it was
        // installed: entries that are not characters left out, ids that are
        // missing or cannot be saved replaced. Told once, after the install.
        const bootRepairs: BootRepairs = { dropped: 0, changed: 0 }
        // What the store2 install pass repaired and left open, or null on a legacy read-only page.
        let installRecord: { purged: Database['characters'], questionPending: boolean } | null = null
        // What the early native job checks found in the .bin and .rtb slots, kept for the interrupted-restore check after the
        // install. A check that never ran keeps the marker.
        let binSlot: SlotDecision = 'status-failed'
        let rtbSlot: SlotDecision = 'status-failed'
        try {
            // First, before any store is touched: a page that is neither Tauri nor served by the Node server has no
            // byte store to open, so it refuses, reads and writes nothing, and stays unloaded. The UI language is not
            // loaded yet, so the text is the English default.
            if (!isTauri && !isNodeServer) {
                throw language.staticBuildUnsupported
            }
            // A page with no dispatch has no profile to open, so it reports this and stays unloaded.
            if (getStore2Boot() === null) {
                throw missingStore2BootError()
            }
            if (isTauri) {
                // Holds the page pack-free, then asks the Android host how the app was started (the "Start without theme
                // pack" shortcut) and whether touch exploration is on. Not awaited here: the boot waits for the decision
                // at the theme step (`settlePackDecision`), and an answer after that acts live.
                if (isAndroidTransport()) {
                    startLaunchOptions(keepAliveHost())
                } else {
                    // The desktop answer to "was this process started by a restart" settles during the boot awaits below.
                    try {
                        startDesktopRestartQuery()
                    } catch (error) {
                        console.error(error)
                    }
                }
                LoadingStatusState.text = "Checking Files..."
                const bootWindow = maximizeAtBoot(appWindow, defaultCall)
                // Creating is idempotent, so no existence check precedes it: one call per directory.
                await appFsMkdirAll('')
                await appFsMkdirAll('database')
                await appFsMkdirAll('assets')
                // Must stay before the first write to any store key in this
                // page load: a temp file found here is not from a write of
                // this page load. It is a leftover, or at worst the orphaned
                // write of an earlier page load or an exiting process, whose
                // loss never affects the target. Atomic and chunked writes
                // alike leave `risu-write-<id>.tmp` next to their key, so every
                // directory a key can live in is swept, nested ones included
                // (`assets/` subfolders, and `blocks/<gen>/c/` of pre-store2 data), and the AppData
                // root itself (a key without a slash). A directory a write has
                // not created yet is skipped. While a native import job exists
                // the native sweep command leaves `assets/` out, so a reload
                // never removes the temp of a copy that is still writing.
                await sweepAllWriteTemps()
                // A copy a previous page of this app left running is found right after the sweep and before the boot dispatch, so
                // its job flag, its busy entry (which refuses a boot-screen restore) and its reattach card exist before any boot
                // screen or the install. Each check asks the native side for its status once, closes a job that never started
                // copying and never throws. The hold keeps the first follower from deleting the interrupted-restore marker
                // before the second slot has been read.
                const releaseClears = holdAdoptedClears()
                try {
                    binSlot = await nativeImportAtBoot({ beforeFollow: applyBootScreenLanguage })
                    rtbSlot = await nativeRtbRestoreAtBoot({ beforeFollow: applyBootScreenLanguage })
                } finally {
                    releaseClears()
                }
                if (isAndroidTransport()) startBinaryStageProbe()
                const store2Boot = await runStore2Boot()
                if (store2Boot.kind === 'stopped') {
                    await sleepForever()
                    return
                }
                store2Notices = store2Boot.notices
                if (store2Boot.kind === 'store2') {
                    installRecord = await installStore2Profile(store2Boot, bootRepairs)
                } else {
                    // The legacy profile is only read, never written: no numbered backup is pruned.
                    LoadingStatusState.text = "Reading Save File..."
                    setPageStorageMode({ kind: 'read-only', reason: store2Boot.reason })
                    // Any main-file read that fails leaves the file as it is and takes the backup route below.
                    let readed: Uint8Array | null = null
                    try {
                        readed = (await readMainFile()).bytes
                    } catch (error) {
                        console.error(error)
                    }
                    let installed = false
                    if (readed !== null) {
                        let decodedTree: Database | null = null
                        let decodedOmitted: ReadonlyMap<string, SalvageOmittedBlock> = new Map()
                        try {
                            LoadingStatusState.text = "Decoding Save File..."
                            const decoded = await decodeMainFile(readed)
                            // A tree that reads the setting off clears the device records of the retired archive notices,
                            // so turning the setting off and on again starts from empty records.
                            if (decoded.tree.archiveCharacters === false) {
                                clearArchiveMemo()
                            }
                            decodedTree = decoded.tree
                            decodedOmitted = decoded.omitted
                        } catch (error) {
                            decodedTree = null
                        }
                        if (decodedTree !== null) {
                            try {
                                await repairBootTree(decodedTree, bootRepairs)
                                await loadLocale(decodedTree.language)
                                setDatabase(decodedTree)
                                installed = true
                                legacyPartial = legacyPartialFact(null, decodedOmitted)
                            } catch (error) {
                                console.error(error)
                            }
                        }
                    }
                    if (!installed) {
                        LoadingStatusState.text = "Reading Backup Files..."
                        const backups = await listBackupTimes()
                        let backupLoaded = false
                        for (const backup of backups) {
                            if (!backupLoaded) {
                                try {
                                    LoadingStatusState.text = `Reading Backup File ${backup}...`
                                    const backupData = await readBackupBytes(backup)
                                    const backupDecoded = await decodeRisuSaveReporting(backupData)
                                    await repairBootTree(backupDecoded.db, bootRepairs)
                                    await loadLocale(backupDecoded.db.language)
                                    setDatabase(backupDecoded.db)
                                    backupLoaded = true
                                    legacyPartial = legacyPartialFact(backup, backupDecoded.omitted)
                                } catch (error) {
                                    console.error(error)
                                }
                            }
                        }
                        if (!backupLoaded) {
                            throw "Your save file is corrupted"
                        }
                    }
                }
                assertPageMayGoLive()
                // Informational notices are queued, not awaited: the boot goes on while the person reads them, and the
                // notice queue shows them one at a time. An update question asked below takes the screen over a notice.
                postStore2Notices(store2Notices)
                postLegacyPartialNotice(legacyPartial)
                LoadingStatusState.text = "Checking Update..."
                if (MEASURE) bootMark('updateCheck-start')
                await checkRisuUpdate()
                if (MEASURE) bootMark('updateCheck-end')
                // The leave and maximize started at the top of this branch settle before the saved fullscreen setting is applied.
                await bootWindow
                await changeFullscreen()
                if (MEASURE) bootMark('fullscreen-end')

            }
            else {
                await forageStorage.Init()
                await getAppStore()
                // The Node schedule gate settles before the store2 boot can set the page mode, so every reader that also
                // requires store2 sees the settled answer. The runner page never opens the attended gate.
                if (!isRunnerPage()) {
                    await loadNodeRunnerGate(async () => (await import('./storage/nodeStorage')).nodeCaps())
                }
                const store2Boot = await runStore2Boot()
                if (store2Boot.kind === 'stopped') {
                    await sleepForever()
                    return
                }
                store2Notices = store2Boot.notices
                if (store2Boot.kind === 'store2') {
                    installRecord = await installStore2Profile(store2Boot, bootRepairs)
                } else {
                    // The legacy profile is only read, never written: no numbered backup is pruned.
                    LoadingStatusState.text = "Loading Local Save File..."
                    setPageStorageMode({ kind: 'read-only', reason: store2Boot.reason })
                    // Only an absent main file is replaced by an empty profile, and that profile is only installed, never
                    // written. A zero-length file, or a stored value that is not bytes, is an undecodable main file and
                    // takes the backup route.
                    let gotStorage: Uint8Array | null = null
                    let mainReadable = true
                    try {
                        gotStorage = (await readMainFile()).bytes
                        if (gotStorage === null) {
                            gotStorage = encodeRisuSaveLegacy({})
                        }
                    } catch (error) {
                        if (!(error instanceof StoreNotBinaryError)) {
                            throw error
                        }
                        console.error(error)
                        mainReadable = false
                    }
                    LoadingStatusState.text = "Decoding Local Save File..."
                    let installed = false
                    if (mainReadable) {
                        let decodedTree: Database | null = null
                        let decodedOmitted: ReadonlyMap<string, SalvageOmittedBlock> = new Map()
                        try {
                            const decoded = await decodeMainFile(gotStorage as Uint8Array)
                            // The file's bytes are not kept past the decode.
                            gotStorage = null
                            console.log(decoded.tree)
                            // A tree that reads the setting off clears the device records of the retired archive notices,
                            // so turning the setting off and on again starts from empty records.
                            if (decoded.tree.archiveCharacters === false) {
                                clearArchiveMemo()
                            }
                            decodedTree = decoded.tree
                            decodedOmitted = decoded.omitted
                        } catch (error) {
                            console.error(error)
                            decodedTree = null
                        }
                        if (decodedTree !== null) {
                            try {
                                await repairBootTree(decodedTree, bootRepairs)
                                await loadLocale(decodedTree.language)
                                setDatabase(decodedTree)
                                installed = true
                                legacyPartial = legacyPartialFact(null, decodedOmitted)
                            } catch (error) {
                                console.error(error)
                            }
                        }
                    }
                    if (!installed) {
                        const backups = await listBackupTimes()
                        let backupLoaded = false
                        for (const backup of backups) {
                            if (backupLoaded) {
                                break
                            }
                            try {
                                LoadingStatusState.text = `Reading Backup File ${backup}...`
                                const backupData = await readBackupBytes(backup)
                                const backupDecoded = await decodeRisuSaveReporting(backupData)
                                await repairBootTree(backupDecoded.db, bootRepairs)
                                await loadLocale(backupDecoded.db.language)
                                setDatabase(backupDecoded.db)
                                backupLoaded = true
                                legacyPartial = legacyPartialFact(backup, backupDecoded.omitted)
                            } catch (error) { }
                        }
                        if (!backupLoaded) {
                            throw "Forage: Your save file is corrupted"
                        }
                    }
                }
                assertPageMayGoLive()

                // The dispatch's notices and then the legacy-partial notice are
                // queued in that order. The notice queue shows them one at a
                // time in FIFO order, never overwrites one with another, and
                // ends each only by the person's own close. They are not
                // awaited here: the boot goes on behind them.
                postStore2Notices(store2Notices)
                postLegacyPartialNotice(legacyPartial)

                // I6: a returning RisuAccount-sync profile (AutoStorage.Init()
                // detected `accountst === 'able'`) never boots past this point
                // silently. The queued notices are drained first, so the consent
                // is never shown over one; the consent is blocking and re-posts
                // itself against any other alertStore write, and only its own OK
                // acknowledges it. Acknowledging removes the three account-sync
                // keys and reloads -- this page life never reaches
                // characterURLImport, plugins, loadedStore or saveDb below.
                if (forageStorage.staleAccountProfile) {
                    await noticesSettled()
                    void alertStaleAccountNotice().then(() => {
                        localStorage.removeItem('accountst')
                        localStorage.removeItem('dosync')
                        localStorage.removeItem('fallbackRisuToken')
                        markAppInitiatedReload()
                        location.reload()
                    })
                    return
                }
                // No stale profile was detected: any leftover sync flags from an
                // earlier, already-resolved migration attempt are stale too, and
                // are dropped without a notice. `dosync` and `fallbackRisuToken`
                // are read and removed only on this branch -- a Tauri boot never
                // touches either.
                localStorage.removeItem('dosync')
                localStorage.removeItem('fallbackRisuToken')

                if (getDatabase().didFirstSetup) {
                    characterURLImport()
                }
            }
            // Both boot branches reach here on the non-stale path of a life
            // that stays (the stale-profile notice above returns before this
            // point). Drops the leftovers of two upstream services this app does
            // not offer: the
            // account-sync LocalForage instance named "risuaiAccountCached",
            // and the Google Drive backup's last-saved timestamp
            // (`risu_lastsaved`) and save/load flag (`localStorage['backup']`,
            // removed only when it still holds the value one of Drive's own
            // buttons wrote -- the key name is otherwise generic). Nothing in
            // this app reads or writes any of them, so this cleanup is
            // best-effort and never awaited -- a boot must never fail or
            // stall on it. The drop goes through a named `createInstance`
            // handle rather than the module-level `localforage.dropInstance`,
            // which would initialize LocalForage's own default database as a
            // side effect before ever touching this one. `dropInstance()`
            // itself is given an explicit `{ name }` with no `storeName`:
            // localforage 1.10.0's IndexedDB driver deletes the whole named
            // database only for that shape. Called with no options, it fills
            // in `storeName` from this instance's config, and any
            // `storeName` makes it delete just that object store, leaving an
            // empty "risuaiAccountCached" database behind.
            localStorage.removeItem('risu_lastsaved')
            if (localStorage.getItem('backup') === 'save' || localStorage.getItem('backup') === 'load') {
                localStorage.removeItem('backup')
            }
            try {
                void localforage.createInstance({ name: 'risuaiAccountCached' }).dropInstance({ name: 'risuaiAccountCached' }).catch(() => { })
            } catch (error) { }
            // Never awaited: the copy of the old inlay database must not delay the app.
            startInlayCopy()

            LoadingStatusState.text = "Listing Stored Files..."

            LoadingStatusState.text = "Loading Plugins..."
            try {
                await askAboutPluginsFromLastStart()
            } catch (error) {
                console.error(error)
            }
            if (MEASURE) bootMark('pluginAsk-end')
            // The runner's permission answers come from this file, so it is read before any plugin starts.
            if (isRunnerPage()) {
                await loadRunnerPlugins()
            }
            try {
                await loadPlugins()
            } catch (error) { }
            if (MEASURE) bootMark('loadPlugins-end')
            try {
                //@ts-expect-error navigator.standalone is iOS Safari non-standard property, not in Navigator interface
                const isInStandaloneMode = (window.matchMedia('(display-mode: standalone)').matches) || (window.navigator.standalone) || document.referrer.includes('android-app://');
                if (isInStandaloneMode) {
                    await navigator.storage.persist()
                }
            } catch (error) {

            }
            if (MEASURE) bootMark('storagePersist-end')
            LoadingStatusState.text = "Checking For Format Update..."
            if (MEASURE) bootMark('checkNewFormat-start')
            // A store2 install already ran the repairs on the raw tree. The live pass runs only on a legacy read-only
            // page or when the install pass left a lorebook question, which is asked here, after the page may go live.
            if (installRecord !== null && !installRecord.questionPending) {
                finishBootRepairs(installRecord.purged)
            } else {
                if (MEASURE) bootMark('bootRepair-live')
                await checkNewFormat(installRecord?.purged ?? [])
            }
            if (MEASURE) bootMark('checkNewFormat-end')
            // Starts the connection-key vault right after the boot repairs and the last boot install; its budget bounds the wait before `loadedStore`.
            let vault: VaultBootHandle | undefined
            try {
                vault = vaultBoot()
            } catch (error) {
                console.error(error)
            }
            // The one place the boot waits for the host: no pack may paint before it has said whether the app starts
            // without one, and the wait is bounded and counted from here.
            await settlePackDecision()
            // The module preset boot apply. It stays after the boot repairs and the last boot install (it must see the
            // installed database) and before `loadedStore` and the first save; nothing awaits between the host wait
            // above and this step, so the launch answer is the one the wait produced.
            if (getPageStorageMode().kind !== 'read-only') {
                try {
                    const platform: LaunchPlatform = isAndroidTransport() ? 'android' : isTauri ? 'desktop' : 'other'
                    const outcome = runBootModulePreset(
                        getDatabase(),
                        isMobile,
                        pageLaunchMarkerStore(),
                        launchSignalFor(platform, launchRestoreSignal, desktopRestartSignal),
                        bootModulePresetResult,
                    )
                    if (outcome === 'written') {
                        markBootWrite()
                    }
                    console.info('[modulePresets] boot', outcome)
                } catch (error) {
                    console.error(error)
                }
            }
            // The built-in Iris seed: one synchronous step after the module preset apply, before `loadedStore` and the first save,
            // so a seed it writes is saved by that save (`markBootWrite`). It writes only with Iris on and a writable page.
            try {
                builtinIrisAtBoot()
            } catch (error) {
                console.error(error)
            }
            const db = getDatabase();

            LoadingStatusState.text = "Updating States..."
            // The pack element is inserted before #customcss, so it sits after the app's sheets and before Custom CSS in document order.
            // Boot does not wait for the judge: a chat shown first has the built-in look until the pack is applied.
            // The escape banner is offered before the driver chunk is requested, so a chunk that fails still shows it.
            bootThemePackStep(db, () => import('./themePack/activePack.svelte'))
            startRootAttributeMirror(window, document)
            updateAnimationSpeed()
            updateHeightMode()
            updateErrorHandling()
            updateGuisize()
            if (!localStorage.getItem('nightlyWarned') && import.meta.env.VITE_RISU_NIGHTLY_BUILD === 'TRUE') {
                alertMd(language.nightlyWarning)
                await waitAlert()
                localStorage.setItem('nightlyWarned', 'true')
            }
            if (bootRepairs.dropped > 0 || bootRepairs.changed > 0) {
                alertToast(language.saveRepairedEntriesNotice(bootRepairs.dropped, bootRepairs.changed))
            }
            if (db.botSettingAtStart) {
                botMakerMode.set(true)
            }
            await rapidCBSInit
            if (MEASURE) bootMark('rapidcbs-init-end')
            if (MEASURE) bootMark('vault-wait-start')
            await whenVaultReady()
            // The vault wait resolves inside an IndexedDB callback task. The first Home mount that loadedStore starts must not run in that task:
            // the yield ends the callback first, lets input run before the mount, and makes the mount the long task on its own. Nothing is persisted or reordered here.
            await yieldToEventLoop()
            if (MEASURE) bootMark('loadedStore-set')
            // A native `.rtb` job a previous page left is disposed before any UI exists. The command leaves synchronously, only
            // when a route cell is on or the measurement knob forces native, and the call is never awaited.
            if (isTauri) {
                void rtbNativeAtBoot()
            }
            loadedStore.set(true)
            if (isTauriDesktop) {
                void startQuickChatShortcut().catch(console.error)
                void startQuickChatCompact().catch(console.error)
            }
            // The acknowledged encoding of the stored tree is built after the first Home frame; a hidden page never
            // paints, and the save loop's first iteration builds it instead.
            scheduleAfterFirstFrame(() => {
                if (MEASURE) bootMark('home-first-frame')
                getActiveStore2Save()?.deferredPrevious?.settle('frame')
            })
            void vault?.afterLoad()
            selectedCharID.set(-1)
            startObserveDom()
            assignIds()
            // A store2 page starts the put-back too: it unloads a loaded, unchanged character through the residency.
            if (getPageStorageMode().kind !== 'read-only') {
                try {
                    startCharacterPutBack()
                } catch (error) {
                    console.error(error)
                }
                // Modules leave memory the same way, through their own verdict and the same switch.
                try {
                    startModulePutBack()
                } catch (error) {
                    console.error(error)
                }
            }
            registerModelDynamic()
            if (getPageStorageMode().kind !== 'read-only') {
                saveDb()
                // A read-only legacy page saves nothing, so it does not prune at start; a writable page applies the retention
                // setting once at start (the record path applies it again when the local month changes).
                try {
                    if (!isRunnerPage()) {
                        applyUsageRetention(getDatabase(), new Date(), { force: true })
                    }
                } catch (error) {
                    console.error(error)
                }
                // After the boot trash purge and `assignIds`: drops the unsent edits of chats this profile no longer has
                // (a purged character, or chats an imported profile lacks). A trashed character keeps its own.
                try {
                    if (!isRunnerPage()) {
                        reconcileChatDraftsAtBoot()
                    }
                } catch (error) {
                    console.error(error)
                }
                // The same ownership rule for the saved search vectors: an engine or retrieval that is off, a deleted owner or a
                // deleted chat loses its folder; cold stubs and trashed characters keep theirs. Queued, never awaited.
                try {
                    if (!isRunnerPage()) {
                        void sweepVectorsAtBoot(getDatabase().characters)
                    }
                } catch (error) {
                    console.error(error)
                }
                // The soft size cap of the saved embedding vectors: evicts the least recently used ones. Writable page only,
                // loaded on demand and never awaited, and a throw never reaches the outer catch.
                try {
                    void import('./process/memory/hypaVectorCache').then((cache) => cache.sweepHypaVectorsAtBoot()).catch(console.error)
                } catch (error) {
                    console.error(error)
                }
                // The folder undo journal: the age trim, the caps, the orphan-blob sweep and the resolution of entries a
                // previous launch left pending. Runs on a desktop or Android page and on a Node page whose server offers the workspace,
                // never on a runner page; never awaited (no `await` may sit between it and the module update below), and a throw never
                // reaches the outer catch.
                try {
                    void folderJournalAtBoot()
                } catch (error) {
                    console.error(error)
                }
                // The folder grants of this page: the page reset (a failure refuses grant use until a later call succeeds) and
                // the revoke of grants whose assistant is gone. Desktop store2 only, never awaited, and a throw never reaches
                // the outer catch.
                try {
                    void folderGrantsAtBoot()
                } catch (error) {
                    console.error(error)
                }
                // The reminder timer and the removal of delivered reminders older than 30 days. Writable page only, never
                // awaited, and a throw never reaches the outer catch.
                try {
                    if (!isRunnerPage()) {
                        void startReminders()
                    }
                } catch (error) {
                    console.error(error)
                }
                // The scheduled runs of this page: the abandoned-claim pass, and the runner only when the device switch is on.
                // Loaded on demand and never awaited, so boot neither waits for it nor pulls the runner into its graph.
                try {
                    void import('./process/utility/schedules/scheduledRunBoot').then((boot) => boot.scheduledRunsAtBoot()).catch(console.error)
                } catch (error) {
                    console.error(error)
                }
                // The one question about the battery setting, in the Android app only. Loaded on demand and never awaited.
                try {
                    if (!isRunnerPage()) {
                        void import('./process/utility/schedules/batteryNotice').then((notice) => notice.askAboutBattery()).catch(console.error)
                    }
                } catch (error) {
                    console.error(error)
                }
                // The copy-import of the Iris history buckets into History. It must follow saveDb(): saveDb() registers the
                // change effects synchronously, so the import's write is marked as a change; a write before them would join
                // the effects' first-run baseline and never be saved. Loaded on demand and never awaited. The module holds
                // the switch, which is on; the pass itself checks the gates (Utility available, no restore) before it reads.
                try {
                    if (!isRunnerPage()) {
                        void import('./iris/irisImport').then((boot) => boot.irisImportAtBoot()).catch(console.error)
                    }
                } catch (error) {
                    console.error(error)
                }
                // The newest MCP sign-in tokens the Node server holds go into the saved data. It must follow saveDb(), so
                // the write is marked as a change. Never awaited, and a throw never reaches the outer catch.
                try {
                    if (isNodeServer && !isRunnerPage()) {
                        void import('./process/mcp/library/mcpOAuthStore').then((store) => store.copyNodeTokens(10_000, true)).catch(console.error)
                    }
                } catch (error) {
                    console.error(error)
                }
                // After saving has started: the reconcile appends replies the native side received while this page
                // could not see them, and their saves are waited for through the commits saveDb makes.
                startNativeReply()
            }
            // After the writable/read-only branch, whose saveDb() has installed the save loop: the quit listener is
            // registered first and the page then reports ready. A read-only page registers the same way and its handler
            // confirms at once (no live loop). Never awaited, so a slow bridge cannot hold up boot.
            if (isTauriDesktop) {
                void followTray()
                void registerDesktopQuit(pageDesktopQuitDeps(() => runQuitHandshake({
                    flushPage: flushPageBeforeLeaving,
                    settle: flushSync,
                    getMarkCount: getSaveMarkCount,
                    getCommittedMarkCount: getCommittedSaveMarkCount,
                    isStopped: isSavingStopped,
                    hasLiveLoop: hasLiveSaveLoop,
                    requestSaveNow,
                    onStopped: onSavingStopped,
                    afterNextCommit: afterNextSaveCommit,
                    confirm: () => { void confirmQuit().catch(console.error) },
                }))).then(async () => {
                    // After ready, because Rust takes the menu only from a ready page. The navigation listener comes first so
                    // no item is offered before something can answer it.
                    await registerTrayNavigation((target) => { navigateFromTray(target, pageTrayNavigationDeps()) })
                    startTrayMenuSync()
                }).catch(console.error)
            }
            moduleUpdate()
            if (isTauri) {
                // A restore a previous process left unfinished shows its one text now, unless a native slot is still followed.
                // The slots were read before the boot dispatch; the text needs the installed page mode, so it runs here.
                await restoreInterruptedAtBoot([binSlot, rtbSlot])
                // The same rule for an export a previous page left writing: its flag keeps the asset sweep stopped.
                await nativeExportAtBoot()
            }
            // Recording attaches handlers to the promise, which marks a failure
            // as handled so it never reaches the `unhandledrejection` handler;
            // it is reported here the same way. The call stays un-awaited.
            // A store2 page that found its profile ready deletes the old-format files after its first quiet moment; the runner
            // starts nothing on any other page, keeps its own try/catch and is never awaited.
            // The runner page starts none of the three below: they write or delete server files, and the runner never does.
            if (!isRunnerPage()) {
                startStore2Maintenance({ store: getAppStore, listBackupTimes })
                // Detached: its own store, its own try/catch, never awaited so a
                // slow or failing sweep can't hold up boot.
                void startAvatarThumbSweep()
                // Drains a `?realm=` link recorded as pending before the
                // upstream-services agreement was given: not awaited,
                // so boot never blocks on the user's answer.
                void handlePendingRealmLink()
            }
            // Files and deep links the operating system passed in; not
            // awaited, and a boot before first setup leaves them queued.
            if (isTauri && getDatabase().didFirstSetup) {
                void desktopLaunchImport()
            }
            // Files other Android apps opened or shared; not awaited. The
            // drain itself holds them until first setup is done, so this
            // runs before it too. A no-op without the Android host.
            if (isTauri) {
                androidOpenedFilesImport()
            }
            // Last in the boot, after the saved state is installed and the launch drains have started, so
            // the restore is a pick like a user's and every arrival that can be known here has been seen.
            // Not awaited; it never throws.
            void startLaunchNavigation()

        } catch (error) {
            alertError(error)
        }
    }
}

/**
 * The error of a page that registered no store2 boot dispatch. `loadData` throws it before any store is touched, so such
 * a page reports it and stays unloaded.
 */
function missingStore2BootError(): Error {
    return new Error('No store2 boot dispatch is registered: registerStore2Boot() must run before loadData(), and this page has no other boot path.')
}

/**
 * Asks the registered store2 boot what this page's profile is, before anything is read. The environment is the page's own
 * store and the questions the dispatch cannot answer itself (whether a main file exists, the numbered backups, the old
 * cold units); the numbered-backup listing never prunes.
 * Reports the save step: the dispatch reads and assembles the profile, and answers any conversion or recovery question,
 * while that text is up.
 */
async function runStore2Boot(): Promise<Store2BootResult> {
    const boot = getStore2Boot()
    if (boot === null) {
        // `loadData` checks the registration before it touches a store; this only narrows the type.
        throw missingStore2BootError()
    }
    const store = await getAppStore()
    // The save step marks the dispatch entry exactly. It is a text only: no await or yield follows it, so it adds no latency.
    LoadingStatusState.text = "Reading Save File..."
    if (MEASURE) bootMark('store2-boot-start')
    let result: Store2BootResult
    try {
        result = await boot({ store, upstreamMainFile: () => store.has(LEGACY_MAIN_FILE_KEY), listBackupTimes, readColdStorageItem: readColdUnitForConversion })
    } catch (error) {
        // A throw after an answer leaves the "Working" screen up; the page reports the error and must not keep telling the person to wait.
        clearBootScreen()
        throw error
    }
    if (MEASURE) bootMark('store2-boot-end')
    if (result.kind !== 'stopped') {
        // The boot goes on: whatever screen it showed has done its work, and the page must not keep it over the app.
        clearBootScreen()
    }
    return result
}

/** The page's cold-unit reader, loaded when a conversion first reads a unit, so a page that never converts does not load the module. */
async function readColdUnitForConversion(key: string) {
    const { readColdStorageItem } = await import('./process/coldstorage.svelte')
    return readColdStorageItem(key)
}

/**
 * Installs the open store2 profile. The repairs the legacy boot makes to a decoded tree apply to the assembled one the same way.
 * Reports the library step: the repairs, the install and the notices the caller posts after it run under that text.
 */
async function installStore2Profile(boot: Extract<Store2BootResult, { kind: 'store2' }>, repairs: BootRepairs): Promise<{ purged: Database['characters'], questionPending: boolean }> {
    LoadingStatusState.text = "Decoding Save File..."
    await repairBootTree(boot.database, repairs)
    // The saved language's table loads before the install so the first Home paint is in it; a failed chunk shows English.
    await loadLocale(boot.database.language)
    // The format repairs run on the raw decoded tree, so the install is the only walk of the library through the reactive
    // proxy. `prepareDatabase` runs first so the dialogs and toasts of the repairs are in the saved language, and so
    // the connections migration has run before a repair appends a preset. A lorebook question is not asked here; the
    // caller asks it on the live list.
    if (MEASURE) bootMark('bootRepair-start')
    prepareDatabase(boot.database)
    const { purged, questionPending } = await repairBootDatabase(boot.database, { ask: false })
    checkCharOrder(boot.database)
    if (MEASURE) bootMark('bootRepair-end')
    if (MEASURE) bootMark('setDatabase-start')
    // Nothing writes the raw tree after this install: once a proxy source exists, a raw write is hidden from it.
    setDatabase(boot.database)
    if (MEASURE) bootMark('setDatabase-end')
    return { purged, questionPending }
}

/** The bytes of numbered backup `backup`; a backup that is not stored is an error, as an undecodable one is. */
async function readBackupBytes(backup: number): Promise<Uint8Array> {
    const key = `database/dbbackup-${backup}.bin`
    const { bytes } = await (await getAppStore()).read(key)
    if (bytes === null) {
        throw new Error(`The backup ${key} is not in storage`)
    }
    return bytes
}

/**
 * Keeps the legacy-partial fact for the export and queues its notice once. Runs only after `assertPageMayGoLive`, so a page
 * that does not go live neither tells nor keeps it; the notice follows the notices that say why the page is read-only.
 */
function postLegacyPartialNotice(fact: LegacyPartialSave | null): void {
    setLegacyPartialSave(fact)
    if (fact !== null) {
        queueNotice(legacyPartialNoticeText(fact))
    }
}

/**
 * Throws unless the page may become interactive in the mode the dispatch left it in: a read-only page, or a store2 page
 * that holds its active save. Runs after the install and before any boot notice and before `loadedStore` is set, so a page
 * that could neither save nor refuse a write never goes live.
 */
function assertPageMayGoLive(): void {
    const mode = getPageStorageMode()
    const hasActiveSave = getActiveStore2Save() !== null
    if (!pageMayGoLive(mode, hasActiveSave)) {
        throw new Error(`The page storage mode is '${mode.kind}' and ${hasActiveSave ? 'a' : 'no'} store2 save is active, so the page cannot save or refuse a write and does not go live.`)
    }
}

/**
 * Queues each notice the store2 boot raised once, in order, on the notice queue, which shows them one at a time and ends
 * each only by the person's own close. It does not wait for them. It runs after the database is installed, so the text is
 * in the database's language; a notice that ended the boot has no text here.
 */
function postStore2Notices(notices: readonly Store2BootNotice[]): void {
    const posted = new Set<Store2BootNotice['name']>()
    for (const notice of notices) {
        const text = noticeText(notice)
        if (text === null || posted.has(notice.name)) {
            continue
        }
        posted.add(notice.name)
        queueNotice(text)
    }
}

/**
 * The main file decoded for boot: strictly first. A strict decode that fails
 * falls back to the lenient decode, whose tree may be missing blocks; either
 * tree is installed as it is. The caller is told what the lenient tree lacks: a strict tree lacks nothing.
 */
async function decodeMainFile(bytes: Uint8Array): Promise<{ tree: Database, strict: boolean, omitted: ReadonlyMap<string, SalvageOmittedBlock> }> {
    try {
        return { tree: await decodeRisuSave(bytes, { strict: true }), strict: true, omitted: new Map() }
    } catch (error) {
        const lenient = await decodeRisuSaveReporting(bytes)
        return { tree: lenient.db, strict: false, omitted: lenient.omitted }
    }
}

/**
 * Updates the error handling by adding custom handlers for errors and unhandled promise rejections.
 */
export function updateErrorHandling() {
    const errorHandler = (event: ErrorEvent) => {
        handleWindowError(event, {
            warn: (message) => console.warn(message),
            error: (error) => console.error(error),
            report: (error) => alertError(error),
        });
    };
    const rejectHandler = (event: PromiseRejectionEvent) => {
        // A renderer load failure was reported once, with its retry, when it happened; each row it leaves empty rejects
        // again without a second alert.
        if (isRendererUnavailable(event.reason)) {
            event.preventDefault();
            return;
        }
        console.error(event.reason);
        alertError(event.reason);
    };
    window.addEventListener('error', errorHandler);
    window.addEventListener('unhandledrejection', rejectHandler);
}

/**
 * Updates the height mode of the document based on the value stored in the database.
 */
function updateHeightMode() {
    const db = getDatabase()
    const root = document.querySelector(':root') as HTMLElement;
    switch (db.heightMode) {
        case 'auto':
            root.style.setProperty('--risu-height-size', '100%');
            break
        case 'vh':
            root.style.setProperty('--risu-height-size', '100vh');
            break
        case 'dvh':
            root.style.setProperty('--risu-height-size', '100dvh');
            break
        case 'lvh':
            root.style.setProperty('--risu-height-size', '100lvh');
            break
        case 'svh':
            root.style.setProperty('--risu-height-size', '100svh');
            break
        case 'percent':
            root.style.setProperty('--risu-height-size', '100%');
            break
    }
}

interface BootRepairs {
    dropped: number
    changed: number
}

/**
 * Makes the character list of a tree about to be installed one the save can
 * hold, before any plugin can read it: entries that are not characters are
 * dropped, a missing id is filled, and an id that cannot key a block is
 * replaced with the lists that named it following. No archived unit is read at
 * boot: an archived character with an unusable id is installed as it is, and
 * the save loop waits on it.
 */
async function repairBootTree(tree: unknown, tally: BootRepairs): Promise<void> {
    if (typeof tree !== 'object' || tree === null) {
        return
    }
    const result = await repairCharacterTree(tree as { characters?: unknown }, 'boot')
    for (const notice of result.notices) {
        if (notice.kind === 'entries-dropped') {
            tally.dropped += notice.count
        } else {
            tally.changed += 1
        }
    }
}

/**
 * Checks and updates the database format to the latest version on the installed tree: a legacy read-only page, or a
 * store2 boot whose lorebook question the install pass could not ask. `installPurged` are the characters the store2
 * install pass already purged; they are queued with this pass's own.
 */
async function checkNewFormat(installPurged: Database['characters']): Promise<void> {
    let db = getDatabase();
    const { purged } = await repairBootDatabase(db, { ask: true });
    setDatabase(db);
    checkCharOrder();
    finishBootRepairs([...installPurged, ...purged]);
}

/**
 * The tail every boot ends its repairs with, the only copy of it. Ids minted by any setDatabase of the boot, and the id
 * of a preset the repair appended, exist only in memory until the boot's normal save writes them; the mark makes it
 * write, so the ids are the same on the next load. The connections migration rewrites the config and preset units the
 * same way; the same mark persists it. Every purged character is queued for inlay cleanup once.
 */
function finishBootRepairs(purged: Database['characters']): void {
    const presetIdsMinted = takePresetIdsMinted();
    const connectionsMigrated = takeConnectionsMigrated();
    // A Vertex token an older build stored in plain text is cleared in memory by setDatabase; the mark writes that out.
    const vertexTokenDropped = takeStoredVertexTokenDropped();
    if (presetIdsMinted || connectionsMigrated || vertexTokenDropped) {
        markBootWrite();
    }
    queueInlayCleanupForCharacters(purged);
}

/**
 * Repairs `DBState.db.characters`' ids in place, as boot does: a missing
 * `chaId` or chat id gets a fresh one, and an id already seen (by any
 * character or chat of either kind, in array order) is treated as missing
 * too, so the first holder by position keeps it. Holds one id set for the
 * whole database.
 *
 * Boot-only: never call this at runtime. It reassigns any id it finds
 * already present twice to a fresh one, which would move that id out from
 * under a plugin, a draft, or anything else already addressing it.
 *
 * A backup load runs the same algorithm directly from `chatIds.ts` (see
 * `repairDatabaseIds`) on the decoded object, before it enters `$state`,
 * rather than through this export -- pulling this whole module in for that
 * one call would drag boot's entire module graph into every backup-load
 * caller. `chatIds.ts` imports nothing from the app store, so that direct
 * call never does either.
 */
export function assignIds() {
    repairDatabaseIds({ characters: DBState?.db?.characters })
}

let nativeReplyStarted = false

/**
 * Starts the native reply reconcile of an Android page: the page state that waits for saves, the reconcile that places
 * replies recorded while the page could not see them, and its triggers (launch and every return to visible). Other
 * platforms own no replies, so nothing is installed. Runs once, after saving has started.
 */
function startNativeReply(): void {
    if (nativeReplyStarted || !isAndroidTransport()) {
        return
    }
    nativeReplyStarted = true
    const store = createReplyStore()
    const notes: ReconcileNotes = {
        failedElsewhere: (name) => fillLang(language.replyFailedElsewhere, { name }),
        stoppedElsewhere: (name) => fillLang(language.replyStoppedElsewhere, { name }),
        interrupted: (name) => fillLang(language.nativeReplyInterrupted, { name }),
        unreadable: (key, problem) => fillLang(language.nativeReplyUnreadable, { key, problem }),
    }
    // Back and every other way out of the dialog answer `later`: only a press on Discard removes a record.
    setParkedReplyAsker(async (reply) => {
        const answer = await askPrompt({
            type: 'parkedReply',
            msg: language.parkedReplyTitle,
            parkedReply: { name: reply.name, text: reply.text },
            ownScheme: 'saveGuard',
        })
        return answer === 'discard' ? 'discard' : 'later'
    })
    const reconciler = createReconciler({
        store,
        gate: () => reconcileGateOpen({
            readOnly: getPageStorageMode().kind === 'read-only',
            didFirstSetup: getDatabase().didFirstSetup,
            visible: document.visibilityState === 'visible',
        }),
        notice: queueNotice,
        notes,
        recoverText: async (listing, blob, bodyText) => {
            const [{ risuEscape }, { pluginV2 }, { createRunSubject }] = await Promise.all([
                import('./parser/parser.svelte'),
                import('./plugins/plugins.svelte'),
                import('./process/chatOrigin'),
            ])
            return await recoveredReply(listing.status, bodyText, blob, {
                escape: risuEscape,
                replacers: boundedRecoveredReplacers(pluginV2.replacerafterRequest),
                subject: createRunSubject({ chaId: blob.target.chaId, chatId: blob.target.chatId }),
            })
        },
        apply: async (input) => (await import('./process/index.svelte')).applyRecoveredReply(input),
        replayStream: async (blob, bytes, complete) => {
            const [{ replayStreamRecord }, { createRunSubject }, { createUsageMeter }] = await Promise.all([
                import('./nativeReply/streamReplay'),
                import('./process/chatOrigin'),
                import('./usage/usageMeter'),
            ])
            const meter = createUsageMeter()
            const { modelText, signatures, stopReason, failed } = await replayStreamRecord(
                blob,
                bytes,
                complete,
                createRunSubject({ chaId: blob.target.chaId, chatId: blob.target.chatId }),
                meter,
            )
            return { modelText, meter, signatures, stopReason, failed }
        },
        applyStream: async (input) => (await import('./process/index.svelte')).applyRecoveredStreamReply(input),
        settleUsage: (blob, meter, how, modelText) => {
            void import('./usage/usageCapture').then(({ settleRecoveredUsage }) => settleRecoveredUsage(blob.usage, meter, how, modelText)).catch((error) => console.error(error))
        },
        restoreCharacter: async (chaId) => (await import('./process/coldMemberRestore')).restoreColdCharacterByChaId(chaId),
        preLoadChat: async (characterIndex, chatIndex) => (await import('./process/coldstorage.svelte')).preLoadChat(characterIndex, chatIndex),
        showParked: (items) => showParkedReplies(items, {
            discard: (key) => store.discard(key),
            discardFailed: (reply, error) => alertToast(`${reply.name}: ${error instanceof Error ? error.message : String(error)}`),
        }),
    })
    configurePageState({
        store,
        waiter: {
            committedMarkCount: getCommittedSaveMarkCount,
            markCount: getSaveMarkCount,
            verdict: characterCommitVerdict,
            afterNextCommit: afterNextSaveCommit,
            markCharacter: markCharacterForSave,
            requestSaveNow,
        },
        onUnreadable: reconciler.reportUnreadable,
    })
    installReplyCanceller(store)
    setReconcileTrigger(() => reconciler.request())
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
            requestReconcile()
        }
    })
    requestReconcile()
}
