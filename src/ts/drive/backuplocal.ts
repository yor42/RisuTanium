import { alertError, alertNormalWait, alertStore, alertWait, alertConfirm } from "../alert";
import { TauriWriter, takeExportWriteStats, webWriterNeedsGesture, type ExportByteWriter, type ExportWriteCall } from "../exportWriters";
import { EXPORT_PIECE_BYTES, NativeExportError, NativeExportFileTarget, NativeExportRejected, NativeExportWriter, NativeStagingError, exportDatabaseStagingKey, exportPieceStagingKey, nativeBackupCard, nativeExportBoot, nativeExportClose, nativeExportEligible, nativeExportFailureOf, nativeExportJobActive, nativeExportKeys, nativeExportOpenPath, nativeExportOpenUri, nativeExportSeal, nativeExportStart, nativeExportTake, outcomeOfNativeFile, pageExportKeys, pollNativeExport, readNativeExportKnob, setNativeExportJob, type NativeExportFailure, type NativeExportKnob, type NativeExportOpen } from "./nativeExport";
import { ExportCancelledError, type ExportCancelToken } from "../exportCancel";
import { binCardDef, cardRestoreProgress, legacyRestoreProgress, restoreCleanupCardDef, type RestoreProgress } from "./restoreProgress";
import { localBackupFileName } from "./backupFileName";
import { assetDeletionSettled } from "../storage/assetDeleteHold";
import { LocalWriter, dbWriteLock, tabPresenceLockAcquired, acquireExclusiveStorageMigrationLock, locksSupported, noteAssetWrittenThisPage } from "../globalApi.svelte";
import { isAppInitiatedReload } from "../reloadGuard";
import { isNodeServer, isTauri } from "src/ts/platform"
import { backupNoticeHeader, downloadNotice } from "../exportNotice";
import type { StreamedRisuSave } from "../storage/risuSave";
import { startDatabaseGzip, type GzipFreezeWatch } from "./exportGzipClient";
import { planRisuSaveV0 } from "../storage/risuSaveV0";
import { startV0Gzip } from "./exportV0GzipClient";
import { assertNoModuleStubs } from "../storage/moduleStub";
import { translateTaskParameters, type TaskParameterLeaveOut } from "../storage/taskParameterModes";
import { assertNoForeignModuleStubs, snapshotModuleList } from "./exportModules";
import { BackupAssetChangedError, BackupAssetTooLargeError, confirmDuringExport, ensureGestureForWriter, openWriterOutsideBusy, runExport, type ExportSession, type ExportShellCard } from "./exportShell";
import type { RisuModule } from "../process/modules";
import { getAppStore, getAppStoreKind } from "../storage/store/appStore";
import type { ByteStore } from "../storage/store/contract";
import { StoreInvalidKeyError, UploadCapacityError, UploadGoneError } from "../storage/store/errors";
import { assetBatchWriteMode, isAssetBatchAvailable, isAssetBatchReadAvailable, listAssetsSized, readAssetBatch, writeAssetBatch, writeAssetBatchB64, type AssetBatchWriteMode, type AssetPutEntry, type AssetPutResult, type SizedAssetKey } from "../storage/tauriAssetBatch";
import { CHUNK_MAX, createChunkedWriter, shouldBypassFrozenPagePaths, takeRangeReadStats, transportKind, WRITE_CHUNK_BYTES, type ChunkedWriter } from "../storage/tauriByteTransport";
import { takeStore2BatchStats } from "../storage/tauriStore2Batch";
import { nodeAddressableViolation, nodeAssetRouteViolation, tauriAddressableViolation, tauriCreatableViolation } from "../storage/store/keyRules";
import { nodeServerAuthHeader, serverExportAvailable } from "../storage/nodeStorage";
import { ServerExportWriter, submitDownloadForm } from "./serverExportWriter";
import { ASSET_BATCH_MAX_ENTRIES, ASSET_MAX_STREAMS, ExportAssetReader, RestoreAssetPipeline, parseCopyMeasureKnob, streamAssetEntry, type AssetBatchLimits, type ExportAssetTake, type StreamedAssetEntry } from "./assetBatchPipeline";
import { MEASURE } from "../process/memory/measureFlag";
import { peekNetTickStats, residentCharacterCount, resetNetTickStats } from "../storage/measureExportHold";
import { NodeHttpError } from "../storage/store/nodeHttpStore";
import { selectedStoreIsNode, storeAssetLimitBytes } from "../storage/assetLimit";
import { createYieldBudget, yieldToEventLoop } from "../storage/saveYield";
import { getDatabase, type Database, type StoredDatabase } from "../storage/database.svelte";
import { keyStateOf, writeLegacyFromConnections } from "../connections/binTranslate";
import { migrateConnections } from "../connections/migrate";
import { exportKeyReader, type ExportKeyReader, type ExportKeySnapshot } from "../connections/keyVaultStore.svelte";
import { binKeySnapshot, confirmExportKeys, exportKeysLateText } from "./exportKeys";
import { confirmScheduledReplies, scheduledRepliesLeftOut } from "./exportScheduledReplies";
import { readArchivedUnitCharacter } from "./restoreReplace";
import { repairCharacterTree } from "../storage/characterTreeRepair";
import { language } from "src/lang";
import { readCharMeta } from "../characterMeta";
import { carriedCharId, collectCharMetaAssetRefs } from "../characterMetaRefs";
import { confirmRestoreWithoutTabCheck } from "./restoreNoLockWarning";
import { collectColdStorageBackupPayloads, confirmIncompleteColdStorageOperation, getColdStorageBackupKey, type ColdStorageBackupCollection } from "../process/coldstorage.svelte";
import { characterListNeedsRepair, kvBlockNamesOf, collectBackupColdStorage, inlinedCharacter, exportForkOnlyLabels, inlinedFromMinted, lateSettledKeys, mergePluginStorage, pluginStorageForExport, stubEntriesInTree, stubWithMintedKey, leaveOutOversizePayloads, entityStubAssetList, mintedStubAssetList, takeStubReadStats, beginModuleSnapshotMark, endModuleSnapshotMark, clearModuleSnapshotMarks, unpackStubEntry, UPSTREAM_HARD_LIMIT_BYTES, type BackupColdStorage, type ExportCollectionOptions, type MintedStubEntry, type OversizeItem } from "./exportInline";
import { listColdBackupRoots } from "../process/coldstorageData";
import { v4 } from "uuid";
import { BACKUP_ENCRYPTION_MARKER_NAME, BACKUP_NAME_PREFIX_BYTES, MAX_MARKER_NAME_BYTES, backupCopyWindowBytes, createBlobWindowReader, decodeEntryName, indexBackupEntries, parseBackupEntryHeader, type BackupEntryHeader, type BackupIndexEntry, type BackupWalkResult, type BinFile } from "./backupContainer";
import { binFileOfSource, type SourceBinFile } from "./binFileSource";
import { openDesktopImportSource, type ImportSource } from "../importSource";
import { getStartupCleanup } from "../storage/startupCleanupState";
import { refuseBackupLoadWhileBusy } from "./backupWorkGuard";
import { beginRestoreRun } from "./restoreInProgress";
import { refuseOnReadOnlyPage } from "../storage/readOnlyPage";
import { beginBusy, playToneForPageCopy, withBusy, type BusyHandle } from "../process/memory/busyActions";
import { inlayAttachmentLimit } from "../process/files/inlayStore";
import { parseInlayEntryName } from "./inlayBackupCodec";
import { ExportReadError, nodePieceOpener, openFirstPiece, writeInlaysToBackup, type PieceOpener, type ReadPiece } from "./inlayBackupExport";
import { createNativeImportPlanner } from "./nativeImportPlan";
import { assetCopyRunning } from "./nativeRtbRestore";
import { markRestoreEnded, markRestoreStarted } from "./restoreMarker";
import { armImportPickToken, takePickedLink } from "./importPickLink";
import { closeNativeJobQuietly, firstIndexDifference, nativeImportWorkers, openNativeImport, planNativeImport, readRoutingName, runNativeCopy, type NativeOpenResult, type NativePlanResult, type NativeSource } from "./nativeImport";
import { chainHeldPieces, createHeldAssetJudge, type HeldAssetJudge, type HeldListingEntry, type HeldSource } from "./binAssetHeld";
import { ANDROID_EXPORT_PIECE_BYTES, ANDROID_PIECE_SOURCE, DESKTOP_PIECE_SOURCE, desktopStreamingUsable, exportTauriPieceSource, nodeAssetPieceSource, nodePieceStore, type AssetPieceSource } from "./assetPieces";
import { findOversizeAssets, formatMiB, shownPromptNames, UPSTREAM_PROMPT_NAMES_SHOWN } from "./backupUpstreamSizes";
import { NO_LATE_ASSETS, filterAssetListing, lateAssetsOf, selectBinAssets, type AssetTopUp, type LateAssets } from "./binAssetSelection";
import { InlayRestoreCollector, listOversizedInlays, restoreCollectedInlays, type InlaySkipped } from "./inlayBackupImport";
import { RESTORE_EXCLUSIVE_LOCK_TIMEOUT_MS } from "./restoreLock";
import { reloadOntoRestoredState } from "./internalBackup";
import { saveFirst, SAVE_FIRST_BOUND_MS } from "./storeRestore";
import { getPageStorageMode } from "../storage/pageStorageMode";
import { getLegacyPartialSave, legacyPartialExportText } from "../storage/legacyPartialSave";
import { BinFileChangedError, type ColdEntryIndex } from "../storage/store2/legacy/binReader";
import type { BootImportEnd, BootImportTarget } from "../storage/store2/legacy/bootImport";
import { emptyImportFacts, outcomeOfBootFinish, type ExportOmitted, type ExportOutcome, type ImportFacts, type OperationCause, type OperationEnd, type OperationName, type OperationOutcome } from "./operationEnd";
import { clearDeviceConsentForImport, settleDeviceConsent, showConsentNotices, type ImportConsentClear, type ImportConsentOutcome } from "./deviceConsentClear";
import { disarmSchedulesForRestore, scheduleSealReleased } from "../process/utility/schedules/scheduleRestoreClear";
import { announceStore2Import, binChangeText, checkStore2Import, commitBootImport, commitStore2Import, confirmImportScale, confirmLeftOut, createBinImportReader, hasDatabaseEntry, IMPORT_COPY_PHASE_EVERY, noteImportPhase, readBinDatabaseOmitted, readBinDatabaseTree, scanBinForImport, UnsavedGuard, type Store2ImportTarget } from "./storeImport";

import { chatLabelKey, forkOnlyChatLabels, forkOnlyConfirmKey, forkOnlyConfirmKeys, lateForkOnlyChats, withoutForkOnlyChatData, type ForkOnlyChatLabel, type ForkOnlyKind } from "./exportAlternatives";
import { expandBranchChats, lateBranchLabels } from "./exportBranches";
import { isPackAssetName } from "../themePack/packRefs";
import { isLibraryAssetName } from "../process/utility/library/libraryRefs";
import { isForkOnlyHypaModel } from "../process/memory/embeddingModels";
import { hasUsageData, hasUsageKeys, withoutUsageKeys } from "../usage/usageLedger";
import { binLeaveOutSummary, type BinLeaveOutEntry } from "./binLeaveOut";
import { chroMemoryOn } from "../process/memory/memoryEngine";
import { forkOnlyLockIds } from "../storage/presetLocks";
import { vectorsPresent } from "../process/memory/chroMemory/vectorPersist";
import { irisHistoryPresent } from "../iris/irisDialogue";
import { isPlaceholder } from "../process/utility/conversations/conversationModel";
import { countChatDrafts } from "../chatDraftsModel";
import { flushPersistedDrafts } from "../draftContentOrphanGate";
import { readCustoms } from "../process/customCommands";
import { assistantsLeftOut as assistantsLeftOutOf } from "../process/utility/assistants/assistantModel";
import { memoryLeftOut } from "../process/utility/assistants/memoryModel";
import { schedulesLeftOut } from "../process/utility/schedules/scheduleList";

function getBasename(data:string){
    const baseNameRegex = /\\/g
    const splited = data.replace(baseNameRegex, '/').split('/')
    const lasts = splited[splited.length-1]
    return lasts
}

/**
 * Encodes the database entry and runs a second collection over the units it
 * refers to that the first collection did not settle: units first referenced
 * after it (for example a plugin storage key created while the assets were
 * copied), and error-text roots whose unit was absent then and may exist now.
 * The roots are listed from the very object that is encoded, with no await
 * between the listing and the encode (`startDatabaseGzip` encodes and copies every piece synchronously, so
 * that holds for the whole of it; the gzip itself may finish later on a worker), so every unit key the written database
 * holds is carried, reported, or an error-text root left out by rule (its
 * unit is absent, or its key is one a restore could not place). The caller writes the returned units before the
 * database entry. `stubPayloads` are the entries of the stubs that are in the encoded tree, in `stub` mode: an entry
 * exists exactly when a stub with its uuid is written, so a character loaded while the export ran leaves no orphan.
 * With `assetTopUp` (the full export), the assets the encoded tree references are selected again, synchronously from that
 * same tree before the encode starts, and every listed key the early selection dropped that the tree holds is returned
 * as `lateAssets`; the partial export passes none and computes nothing.
 */
async function encodeDatabaseWithLateColdStorage(db: Database, cold: BackupColdStorage, modules: RisuModule[] | null, confirmedForkOnly: ReadonlySet<string>, keys: ExportKeyReader, cancel: ExportCancelToken, onPendingWait?: () => void, assetTopUp?: AssetTopUp){
    const { tree: exportCopy, notice: repairNotice, omittedChatData, omittedConnectionKeys } = await exportCopyOf(db, cold.inlined, cold.stubEntries, modules, confirmedForkOnly, keys)
    // Plugin values of a store2 page become units here; the exported copy carries no plain key for them.
    const plugin = pluginStorageForExport(exportCopy, cold.collected.settledKeys)
    const dbWithoutAccount = plugin.tree
    const lateRoots = listColdBackupRoots(dbWithoutAccount).filter((root) => !plugin.ids.has(root.key))
    // Upstream's SaveKV namespaces can only travel in upstream's block format. The field is deleted from the
    // export copy (a present key with no value would still be written), so a tree without namespaces encodes
    // to the same bytes as a tree without the field.
    const kvBlocks = db.upstreamKvBlocks
    delete dbWithoutAccount.upstreamKvBlocks
    // From the tree that is encoded, with no await before the encode starts: a character that gained a reference after
    // the early selection is seen here, and every minted stub resolves through the list recorded when it was read.
    const lateAssets: LateAssets = assetTopUp === undefined
        ? NO_LATE_ASSETS
        : lateAssetsOf(assetTopUp, selectBinAssets({ pageMode: 'store2', db: dbWithoutAccount, modules: dbWithoutAccount.modules ?? modules, stubList: mintedStubAssetList(cold.stubEntries, cold.assetLists) }))
    // Both forms plan or encode synchronously and keep exact copies, then gzip on a worker while the late collection below
    // runs, so the tree may change after this call returns. The V0 form (upstream's block format) gzips each block.
    const gzipOptions = { disabled: MEASURE && exportGzipOnMainKnob(), freeze: exportGzipFreezeWatch() }
    const job = typeof kvBlocks === 'object' && kvBlocks !== null && Object.keys(kvBlocks).length > 0
        ? startV0Gzip(planRisuSaveV0(dbWithoutAccount, kvBlocks), gzipOptions)
        : startDatabaseGzip(dbWithoutAccount, gzipOptions)
    // From here on every exit, a throw or a cancel included, ends the job: a worker never outlives the export.
    try {
        cancel.onCancel(() => job.abort())
        const stubPayloads = stubEntriesInTree(dbWithoutAccount.characters, cold.stubEntries)
        // An entity the first collection could not read stays a stub in the copy; the late collection does not read it again.
        // A minted uuid names an entry this export writes, never a unit of the page's store.
        const lateCollected = await collectColdStorageBackupPayloads(dbWithoutAccount, {
            roots: lateRoots,
            settledKeys: lateSettledKeys(cold.collected, cold.failedKeys, cold.stubEntries),
        })
        const late = mergePluginStorage(lateCollected, plugin)
        // Fork-only chat data found only now (a character loaded or a unit first referenced after the prompts, or a kind a
        // named chat gained) was not named in them; each kind of each chat is judged on its own.
        const lateChats = lateForkOnlyChats([...omittedChatData, ...(late.omittedChatData ?? [])], confirmedForkOnly)
        const lateAlternatives = lateChats.alternatives
        const lateForkChatData = lateChats.other.map((chat) => forkChatDataLine(chat.text, chat.kinds))
        if (onPendingWait && job.pending()) {
            onPendingWait()
        }
        const gzipped: Promise<{ data: Uint8Array | StreamedRisuSave }> = job.result()
        const dbData = (await cancel.race(gzipped)).data
        if (MEASURE) {
            const gzip = await job.result()
            noteImportPhase(`export database gzip via=${gzip.via}${gzip.reason === undefined ? '' : ` reason=${gzip.reason}`} rawBytes=${gzip.rawBytes} compressed=${gzip.data.length}${'batches' in gzip ? ` batches=${gzip.batches} waitMs=${gzip.waitMs}` : ''}`)
        }
        return { dbData, late, repairNotice, stubPayloads, lateAlternatives, lateForkChatData, lateConnectionKeys: omittedConnectionKeys, lateAssets }
    } catch (e) {
        job.abort()
        throw e
    }
}

const GZIP_MEASURE_KEY = 'risu-measure-export-gzip'

/** Measurement builds only (`MEASURE`): whether the stored knob `main` keeps the database gzip on the main thread. */
function exportGzipOnMainKnob(): boolean {
    try {
        return typeof localStorage !== 'undefined' && localStorage.getItem(GZIP_MEASURE_KEY) === 'main'
    } catch {
        return false
    }
}

/** A hidden Android page may be frozen with its worker, so the gzip then stays on the main thread. */
function exportGzipFreezeWatch(): GzipFreezeWatch {
    return {
        frozen: shouldBypassFrozenPagePaths,
        onChange: (callback) => {
            if (typeof document === 'undefined') {
                return () => undefined
            }
            document.addEventListener('visibilitychange', callback)
            return () => document.removeEventListener('visibilitychange', callback)
        },
    }
}

/**
 * Writes the stub unit entries `encodeDatabaseWithLateColdStorage` returned and lets go of each one once it is written.
 * It runs only after that call has returned: the encode reads `cold.stubEntries` to put the minted keys on the stubs,
 * and no later step reads them, so the map is replaced at once and the array is emptied one entry per write. Only
 * references are dropped, never the bytes: a writer may hold the very body until it closes. The total is taken first,
 * because the array shrinks while the loop runs. A write that fails leaves the unwritten entries in place.
 * Each entry is unpacked just before its write, so at most one unpacked body exists here at a time; an entry that does
 * not unpack throws before anything of it is written, and the export fails as for any other write error.
 */
async function writeStubPayloadsAndRelease(
    writer: Pick<LocalWriter, 'writeBackup'>,
    cold: BackupColdStorage,
    stubEntries: MintedStubEntry[],
    progress: (done: number, total: number) => string,
    report: (done: number, total: number, text: string) => void,
): Promise<void> {
    cold.stubEntries = new Map()
    const total = stubEntries.length
    for (let i = 0; i < total; i++) {
        report(i, total, progress(i + 1, total))
        await writer.writeBackup(stubEntries[0].backupName, unpackStubEntry(stubEntries[0]))
        stubEntries.shift()
    }
}

/**
 * Writes the `database.risudat` entry. The V0 form is one buffer written as before. The streamed form is a header with
 * the total length, then each piece in order, and each piece's reference is dropped once it is written (only the
 * reference: a writer may hold the very bytes until it closes). The length is checked against the 4 GiB entry limit
 * `LocalWriter.writeBackup` applies, before any byte of the entry is written.
 */
async function writeDatabaseEntry(
    writer: Pick<LocalWriter, 'writeBackup' | 'writeBackupHeader' | 'write'>,
    dbData: Uint8Array | StreamedRisuSave,
): Promise<void> {
    if (dbData instanceof Uint8Array) {
        await writer.writeBackup('database.risudat', dbData)
        return
    }
    if (dbData.length > 0xFFFFFFFF) {
        throw new Error(`Backup entry "database.risudat" is too large to store (a single backup entry is limited to 4 GiB).`)
    }
    await writer.writeBackupHeader('database.risudat', dbData.length)
    const total = dbData.pieces.length
    for (let i = 0; i < total; i++) {
        await writer.write(dbData.pieces[0])
        dbData.pieces.shift()
    }
}

/**
 * Measurement builds only: the stub read and `read_range` counts since the export began, as phase-note fields.
 * `stubEncodeMs` leaves out the packing a worker did, so a difference between the worker arm and the main-thread arm
 * (`risu-measure-export-pack` = `main`) is not a saving; `stubPackWaitMs`, `stubPackDrainMs` and `stubLoopMs` show where the wait went.
 */
function describeReadMeasure(): string {
    try {
        const stubs = takeStubReadStats()
        const ranges = takeRangeReadStats()
        const batches = takeStore2BatchStats()
        const parts: string[] = []
        if (stubs) {
            parts.push(`stubChars=${stubs.characters} stubReadMs=${Math.round(stubs.readMs)} stubEncodeMs=${Math.round(stubs.encodeMs)} stubEncodeMsMax=${Math.round(stubs.encodeMsMax)} stubRawBytes=${stubs.rawBytes} stubPackedBytes=${stubs.packedBytes} stubAhead=${stubs.ahead} stubHeldMax=${stubs.heldMax} stubRetries=${stubs.retries} stubFailed=${stubs.failed} stubColdRootsMs=${Math.round(stubs.coldRootsMs)} stubLoopMs=${Math.round(stubs.loopMs)} legacyCollectMs=${Math.round(stubs.legacyCollectMs)} moduleSnapshotMs=${Math.round(stubs.moduleSnapshotMs)} moduleSnapshotCount=${stubs.moduleSnapshotCount} stubPackWaitMs=${Math.round(stubs.packWaitMs)} stubPackDrainMs=${Math.round(stubs.packDrainMs)} stubPackFallbacks=${stubs.packFallbacks} stubPackHeldMax=${stubs.packHeldMax}`)
        }
        if (ranges) {
            parts.push(`rangeReads=${ranges.reads} rangeMs=${Math.round(ranges.ms)} rangeWallMs=${Math.round(ranges.wallMs)} store2Reads=${ranges.store2Reads} store2Ms=${Math.round(ranges.store2Ms)} rangeMaxInFlight=${ranges.maxInFlight}`)
        }
        if (batches) {
            parts.push(`store2BatchCalls=${batches.calls} store2BatchFallbackKeys=${batches.fallbackKeys} store2BatchMs=${Math.round(batches.ms)} store2BatchOffCalls=${batches.offCalls}`)
        }
        return parts.join(' ')
    } catch {
        return ''
    }
}

/** Measurement builds only: the idle-net ticks held and run since the export began, and the residents it began with. */
function describeNetMeasure(): string {
    try {
        const net = peekNetTickStats()
        return ` netHeld=${net.held} netTicks=${net.ticks} netTickMs=${Math.round(net.tickMs)} residentsAtStart=${exportResidentsAtStart}`
    } catch {
        return ''
    }
}

let exportResidentsAtStart = 0

/** The most calls a phase note lists one by one; past it, only the cheapest and the dearest call are listed. */
const WRITE_CALLS_LISTED = 25

/** Measurement builds only: the `writeFile` calls since the last take, as phase-note fields. */
function describeWriteMeasure(): string {
    try {
        const stats = takeExportWriteStats()
        if (stats === null) {
            return ''
        }
        const round = (ms: number) => Math.round(ms * 10) / 10
        const label = (call: ExportWriteCall) => `${call.bytes}:${round(call.syncMs)}:${round(call.waitMs)}${call.append ? '' : ':new'}`
        let calls: string
        if (stats.records.length <= WRITE_CALLS_LISTED) {
            calls = `writeList=${stats.records.map(label).join(',')}`
        } else {
            const total = (call: ExportWriteCall) => call.syncMs + call.waitMs
            const cheapest = stats.records.reduce((low, call) => total(call) < total(low) ? call : low)
            const dearest = stats.records.reduce((high, call) => total(call) > total(high) ? call : high)
            calls = `writeLow=${label(cheapest)} writeHigh=${label(dearest)}`
        }
        const via = stats.calls === 0 ? 'none' : stats.appendCalls === 0 ? 'fs' : stats.appendCalls === stats.calls ? 'b64' : 'mixed'
        return `writeCalls=${stats.calls} writeVia=${via} writeBytes=${stats.bytes} writeSyncMs=${round(stats.syncMs)} writeWaitMs=${round(stats.waitMs)} writeCreates=${stats.creates} encodeMs=${round(stats.encodeMs)} closeMs=${round(stats.closeMs)} appendSynced=${stats.appendSynced === undefined ? 'none' : String(stats.appendSynced)} ${calls}`
    } catch {
        return ''
    }
}

/** The fork-only scheme name of a theme pack's own colours; PACK_SCHEME_NAME in gui/colorscheme.ts is the same literal (pinned by a test). */
const THEME_PACK_SCHEME_NAME = 'theme-pack'

/**
 * The database an export encodes: `db` without its account, with the character
 * list made one a reader can load. A list with nothing wrong is exported as it
 * is, byte for byte. Otherwise the export gets its own copy (the page's
 * characters are never changed): entries that are not characters are left out,
 * an id that cannot be saved is replaced with the lists that named it following,
 * and an archived character takes back the id its unit records, or, when the
 * unit cannot name one, a new id (its archived content then cannot be restored
 * from this export). A stub of a store2 entity is replaced by the whole character
 * read for it (`inlined`, `drive/exportInline.ts`), or, in `stub` mode, keeps its
 * place with the uuid minted for it (`stubEntries`); a minted stub that is trashed
 * when the tree is built, and every minted stub when the list then needs the id
 * repair, is inlined instead. This function never refuses;
 * `notice` says what was done.
 */
async function exportCopyOf(db: Database, inlined: ReadonlyMap<string, Database['characters'][number]>, stubEntries: ReadonlyMap<string, MintedStubEntry>, modules: RisuModule[] | null, confirmedForkOnly: ReadonlySet<string>, keys: ExportKeyReader): Promise<{ tree: Database, notice: string | null, omittedChatData: ForkOnlyChatLabel[], omittedConnectionKeys: string[] }> {
    const unaccounted = { ...db, account: undefined }
    const plain: StoredDatabase = unaccounted
    // The keys are translated back to upstream's legacy fields from a synchronous snapshot taken before any await, with
    // new arrays, so a preset or model added or deleted while the export runs cannot shift the indices the projection is
    // joined on. The migration over the projection sets no flag; the page's database is never changed.
    if (Array.isArray(plain.botPresets)) {
        // Upstream has no per-task mode: translateTaskParameters removes the fork-only modes key from each container and, with the
        // flag on, turns each `same` task's block into a copy of the record's main values. The copy is taken before this function's first
        // await; the export confirm judged the page earlier. A record that is translated is a new record with a new container, so the
        // page is never changed; a record that holds no key and needs no copy keeps the page's own object, as everywhere in this copy.
        plain.botPresets = plain.botPresets.map((preset) => translateTaskParameters(preset, 'slot').record)
    }
    const rootTranslated = translateTaskParameters(plain, 'working').record
    if (rootTranslated !== plain) {
        plain.seperateParameters = rootTranslated.seperateParameters
    }
    if (Array.isArray(plain.customModels)) {
        plain.customModels = [...plain.customModels]
    }
    const keyState = keyStateOf(plain)
    migrateConnections(keyState)
    // A `.bin` carries no task presets (the export confirm names them first); the key is removed, not set to undefined.
    delete plain.taskPresets
    // Utility workspaces live in the store and `.rtb` only; a `.bin` carries none (the export confirm names them first).
    delete plain.utilityWorkspaces
    // Installed theme packs and the active pack id are fork-only and device-local, and their files are never exported
    // (the export confirm names the packs first); both keys are removed, not set to undefined.
    delete plain.themePacks
    delete plain.activeThemePack
    // A `.bin` carries no theme pack, so it carries the scheme that turning the pack off would restore, never the fork-only
    // name or the snapshot. The page's own fields are never changed; `customColorScheme` is carried as it is.
    if (plain.colorSchemeName === THEME_PACK_SCHEME_NAME) {
        // Loaded only here: most tests of the export mock the colour scheme module with a narrow factory.
        const { schemeWithoutPack } = await import("../gui/colorscheme")
        const own = schemeWithoutPack(db)
        plain.colorSchemeName = own.colorSchemeName
        plain.colorScheme = own.colorScheme
    }
    delete plain.themePackSchemeSnapshot
    // Usage statistics (the `statics` ledger keys) and price overrides are fork-only and have no place in a `.bin` (the export
    // confirm names them first). A `statics` without usage keys keeps the page's own object; the page's values are never changed.
    if (hasUsageKeys(db.statics)) {
        plain.statics = withoutUsageKeys(db.statics)
    }
    delete plain.usagePriceOverrides
    // The fork-only preset field locks have no upstream field; they are always left out of a `.bin`, and the export names them first (confirmOmitPresetLocks).
    delete plain.presetFieldLocks
    // The statistics retention period is a fork-only device preference: left out silently, so an import ends with it off.
    delete plain.usageRetentionMonths
    // The Iris switch is a fork-only device preference: left out silently, so an import ends with Iris off.
    delete plain.irisEnabled
    // The RapidCBS switch is a fork-only device preference: left out silently, so an import ends with it off.
    delete plain.rapidCbsEngine
    // The slow-plugin warning switch is a fork-only device preference: left out silently, so an import ends with it off.
    delete plain.pluginSlowNotice
    // The assistant's voice setting is fork-only and has no place in a `.bin`; left out silently, so an import ends with Iris.
    delete plain.assistantPersona
    // The ChroMemory choice and its settings are fork-only and have no place in a `.bin` (the export confirm names the engine
    // first); both keys are removed, not set to undefined. The legacy engine fields stay as stored, and the page keeps its values.
    delete plain.ltmEngine
    delete plain.ltmSettings
    // Unsent message edits and the long-chat hint flags are fork-only and have no place in a .bin (the export confirm names them
    // first); the key is removed, not set to undefined, and the page keeps its value.
    delete plain.chatDrafts
    // Saved Utility conversations and their history limits are fork-only and have no place in a .bin (the export confirm names them
    // first); both keys are removed, not set to undefined, and the page keeps its values.
    delete plain.utilityConversations
    delete plain.utilityHistoryLimits
    // The Iris history import's record of removed imports is fork-only bookkeeping with no upstream equivalent; the key is
    // removed, not set to undefined, and the page keeps its value.
    delete plain.irisHistoryImports
    // The tool rounds per reply in Utility and Hybrid are fork-only and have no place in a .bin (the export confirm names them
    // first); the key is removed, not set to undefined, and the page keeps its value.
    delete plain.utilityToolRounds
    // The Iris limits (rounds, card limit and the higher-limits switch) are fork-only and have no place in a .bin (the export
    // confirm names them first); the keys are removed, not set to undefined, and the page keeps its values.
    delete plain.irisToolRounds
    delete plain.irisCardLimit
    delete plain.irisHigherLimits
    delete plain.irisPendingDeleteLimit
    delete plain.irisPendingCreateLimit
    // The skill library records and their limits are fork-only and have no place in a .bin (the export confirm names them first);
    // both keys are removed, not set to undefined, and the page keeps its values. The library's asset files are filtered from the
    // asset listing below.
    delete plain.utilityLibrary
    delete plain.utilityLibraryLimits
    // The MCP server records and their secret slots are fork-only and have no place in a .bin (the export confirm names them
    // first); the key is removed, not set to undefined, and the page keeps its value.
    delete plain.utilityMcpServers
    // The custom slash commands have no place in a .bin (the export confirm names them first); the key is removed, not set to
    // undefined, and the page keeps its value.
    delete plain.slashCommands
    // The Hybrid assistants and the default's id have no place in a .bin either (the export confirm names the list, never the
    // default id); both keys are removed, not set to undefined, and the page keeps its values.
    delete plain.utilityAssistants
    delete plain.defaultUtilityAssistantId
    delete plain.sideChatAssistantId
    // The assistant memory has no place in a .bin either (the export confirm names the notes only; the choice, the recall count
    // and the suppressions are dropped without being named); the key is removed, not set to undefined, and the page keeps its value.
    delete plain.utilityMemory
    // The reminders and scheduled runs have no place in a .bin either (the export confirm names them); the key is removed, not
    // set to undefined, and the page keeps its value.
    delete plain.utilitySchedules
    // Upstream resolves a loadout's preset by name only. A loadout whose preset id resolves carries that preset's current
    // name in the copy, so both builds select the same preset; the page's loadouts are never changed.
    if (Array.isArray(db.loadouts) && Array.isArray(db.botPresets)) {
        plain.loadouts = db.loadouts.map((loadout) => {
            const target = loadout.presetId ? db.botPresets.find((preset) => preset.id === loadout.presetId) : undefined
            return target?.name !== undefined && target.name !== loadout.presetName ? { ...loadout, presetName: target.name } : loadout
        })
    }
    // A fork-only embedding model key is unreadable upstream, so the copy omits it (silently); the page keeps its value.
    if (isForkOnlyHypaModel(plain.hypaModel)) {
        delete plain.hypaModel
    }
    // Upstream reads every emotionProcesser value except 'embedding' as 'submodel', and 'decision' is a fork-only method, so
    // the copy carries 'submodel' in its place (silently); the page keeps its value. A fork .bin restored into the fork
    // therefore resets the method to 'submodel'. Every other value travels verbatim.
    if (plain.emotionProcesser === 'decision') {
        plain.emotionProcesser = 'submodel'
    }
    // Set before either return below, so every encoder gets the module list read before the export opened, never the live one.
    if (modules !== null) {
        plain.modules = modules
    }
    // The namespaces are written as blocks beside the characters, and a character whose id is one of their block names
    // cannot be saved; the set is read from the page's field before the copy loses it.
    const reserved = kvBlockNamesOf(db.upstreamKvBlocks)
    if ((inlined.size > 0 || stubEntries.size > 0) && Array.isArray(db.characters)) {
        plain.characters = db.characters.map((slot) => stubWithMintedKey(slot, stubEntries) ?? inlinedFromMinted(slot, stubEntries) ?? inlinedCharacter(slot, inlined))
        // A stub's unit body is written only when the export tree's ids are the ones the body holds. The repair below
        // rewrites ids in the tree only, so a list that needs it (it changed after collection decided) carries every
        // minted stub inline instead.
        if (stubEntries.size > 0 && characterListNeedsRepair(plain.characters, reserved)) {
            plain.characters = db.characters.map((slot) => inlinedFromMinted(slot, stubEntries) ?? inlinedCharacter(slot, inlined))
        }
    }
    // A `.bin` carries no fork-only chat data (alternatives, interrupted-reply notes, memory coverage pointers). An
    // alternative the conversation continued from first becomes an extra chat, but only in a chat whose alternatives the
    // prompt named (`confirmedForkOnly`); every other chat is stripped. Only a character with some is copied; the page's
    // characters are never changed. The labels keep the keys of the unexpanded chats, which are the keys of the prompt.
    const omittedChatData: ForkOnlyChatLabel[] = []
    if (Array.isArray(plain.characters)) {
        const original = plain.characters
        const expanded = original.map((slot) => expandBranchChats(slot, (chat, index) => confirmedForkOnly.has(forkOnlyConfirmKey('alternatives', chatLabelKey(slot, chat, index))), v4))
        const bare = expanded.map((entry) => withoutForkOnlyChatData(entry.character))
        if (bare.some((slot, index) => slot !== original[index])) {
            omittedChatData.push(...original.flatMap((slot, index) => expanded[index].parents.length > 0 ? lateBranchLabels(slot, expanded[index]) : forkOnlyChatLabels(slot)))
            plain.characters = bare
        }
    }
    const list: unknown = plain.characters
    if (!Array.isArray(list) || !characterListNeedsRepair(list, reserved)) {
        writeLegacyFromConnections(keyState, plain, keys)
        return { tree: plain, notice: null, omittedChatData, omittedConnectionKeys: keys.late() }
    }
    const repair = await repairCharacterTree(plain, 'export', { readUnitCharacter: readArchivedUnitCharacter, reservedBlockNames: reserved })
    const count = (kind: string) => repair.notices.filter((notice) => notice.kind === kind).length
    const recovered = count('stub-id-recovered')
    const filled = count('id-filled')
    const replaced = count('id-replaced')
    const unrestorable = repair.notices.flatMap((notice) => notice.kind === 'stub-unrestorable' ? [`"${notice.name}"`] : [])
    writeLegacyFromConnections(keyState, plain, keys)
    return {
        tree: plain,
        notice: recovered + filled + replaced + unrestorable.length > 0
            ? language.exportIdsRepairedNotice(recovered, filled, replaced, unrestorable.join(', '))
            : null,
        omittedChatData,
        omittedConnectionKeys: keys.late(),
    }
}

/**
 * Whether an export's asset listing and reads may bypass the store's per-key
 * calls: the batched read and sized listing commands exist (the desktop and
 * Android apps) and the page's store is the files store they address.
 */
async function assetBatchReadUsable(): Promise<boolean> {
    if (!isAssetBatchReadAvailable()) {
        return false
    }
    try {
        return await getAppStoreKind() === 'tauri'
    } catch {
        return false
    }
}

/**
 * The asset keys of a full backup and, where the sized listing command
 * answers (the desktop and Android apps), their sizes in the same order. Any
 * failure of that command falls back to the store's own listing.
 */
async function listAssetsForBackup(store: ByteStore): Promise<{ keys: string[]; sized: SizedAssetKey[] | null }> {
    if (await assetBatchReadUsable()) {
        try {
            const sized = await listAssetsSized()
            return { keys: sized.map((item) => item.key), sized }
        } catch (e) {
            console.error(e)
        }
    }
    return { keys: await store.list('assets/'), sized: null }
}

/**
 * The listing without the theme packs' and the skill library's own files: a `.bin` never carries one, so none is written and
 * none is named by the left-out prompt. The upstream-oversize prompt filters pack keys itself, because on a Node page it lists
 * the server again instead of reading this listing. `keys` and `sized` stay index-aligned (the batch reader finds an asset by its index in the sized list):
 * where the sized listing answers, `keys` is derived from the filtered sized one.
 */
function withoutPackAssets(listing: { keys: string[]; sized: SizedAssetKey[] | null }): { keys: string[]; sized: SizedAssetKey[] | null } {
    if (listing.sized !== null) {
        const sized = listing.sized.filter((item) => !isPackAssetName(item.key) && !isLibraryAssetName(item.key))
        return { keys: sized.map((item) => item.key), sized }
    }
    return { keys: listing.keys.filter((key) => !isPackAssetName(key) && !isLibraryAssetName(key)), sized: null }
}

/** The sized asset listing where the desktop and Android command answers, else `null`; never falls back to the store's listing. */
async function sizedListingOrNull(): Promise<SizedAssetKey[] | null> {
    if (await assetBatchReadUsable()) {
        try {
            return await listAssetsSized()
        } catch (e) {
            console.error(e)
        }
    }
    return null
}

/**
 * The sized asset listing a `.bin` import judges held assets against, with the kind of store it came from: the files
 * store's batch command on the desktop and Android, `listSized` on a Node page whose store can also `touch`. Any other
 * page, a missing answer or a failure gives `null`, and the import then writes every asset as it always did.
 */
async function heldAssetListing(): Promise<{ kind: 'tauri' | 'node'; sized: HeldListingEntry[] } | null> {
    const tauri = await sizedListingOrNull()
    if (tauri !== null) {
        return { kind: 'tauri', sized: tauri }
    }
    try {
        if (await getAppStoreKind() !== 'node') {
            return null
        }
        const store = await getAppStore()
        if (store.listSized === undefined || store.touch === undefined) {
            return null
        }
        const sized = await store.listSized('assets/', 0)
        return sized === null ? null : { kind: 'node', sized }
    } catch (e) {
        console.error(e)
        return null
    }
}

/** The held value of a key as a piece source with its total, from a piece opener; `null` when the key is absent. */
function heldOpenerOf(open: PieceOpener): (key: string) => Promise<HeldSource | null> {
    return async (key) => {
        const pieces = open(key)
        const first = await pieces.next()
        if (first.done) {
            return null
        }
        const rest: AsyncIterator<Uint8Array> = {
            async next(): Promise<IteratorResult<Uint8Array>> {
                const step = await pieces.next()
                return step.done ? { done: true, value: undefined } : { done: false, value: (step.value as ReadPiece).bytes }
            },
            async return(): Promise<IteratorResult<Uint8Array>> {
                await pieces.return(undefined)
                return { done: true, value: undefined }
            },
        }
        const head = first.value as ReadPiece
        return { total: head.total, pieces: chainHeldPieces(head.bytes, rest) }
    }
}

/**
 * The held-asset judge of a page whose store is the Tauri files store: the listing and the reader of held values come from
 * the same store, and a page with no piece source gets no judge (nothing is compared, every asset is written). A judge keeps
 * the folds it has observed, so each route builds its own.
 */
async function buildTauriHeldJudge(listing: HeldListingEntry[], smallLimit: number): Promise<HeldAssetJudge | null> {
    const tauriPieces = await exportTauriPieceSource()
    if (tauriPieces === null) {
        return null
    }
    return createHeldAssetJudge({ listing, openHeld: heldOpenerOf(tauriPieces.open), smallLimit })
}

/** Large-entry streams at once on Android; the desktop stays at one, where the literal path runs. */
const ANDROID_ASSET_MAX_STREAMS = 2

/** Batch calls in flight at once on Android; they carry different files, so no file's chunk order is touched. */
const ANDROID_ASSET_MAX_FLIGHTS = 4

/**
 * Room a batch body keeps below the command's 8 MiB body cap for its frames: 8 bytes and the key per entry, at most
 * `ASSET_BATCH_MAX_ENTRIES` entries. 256 KiB covers keys averaging about 1 KiB; `writeAssetBatchB64` rejects a body
 * above the cap before the call.
 */
const ANDROID_BATCH_FRAME_RESERVE_BYTES = 256 * 1024

/**
 * The Android pipeline's limits. A call carries at most `batchBytes` of entry
 * bytes (one Android chunk less the frame reserve) as one binary frame where the
 * stage is usable, else as base64 text through the JSON bridge, and
 * `maxFlights` calls overlap beside two streams. A stream
 * reads slices of the writer's chunk size. The budget is `(maxFlights + 1)`
 * batches, so it never binds: the calls in flight and the batch being
 * assembled fit. What is held at once is those entry bytes (at most 40 MiB),
 * plus per call its base64 body and the bridge copy (about 2 x 10.4 MiB), plus
 * per stream one slice, the encoding of the chunk the writer holds back, the
 * encoding of the chunk in flight and its bridge copy (about 8 + 3 x 10.7 MiB, and one more
 * encoding while the next chunk is encoded;
 * the writer encodes the next chunk while one is in flight and lets go of the
 * bytes it encoded); see `androidAssetPeakBytes`.
 */
const ANDROID_ASSET_BATCH_BYTES = WRITE_CHUNK_BYTES - ANDROID_BATCH_FRAME_RESERVE_BYTES

export const ANDROID_ASSET_BATCH_LIMITS: AssetBatchLimits = {
    batchBytes: ANDROID_ASSET_BATCH_BYTES,
    budgetBytes: (ANDROID_ASSET_MAX_FLIGHTS + 1) * ANDROID_ASSET_BATCH_BYTES,
    maxEntries: ASSET_BATCH_MAX_ENTRIES,
    maxFlights: ANDROID_ASSET_MAX_FLIGHTS,
    maxStreams: ANDROID_ASSET_MAX_STREAMS,
    streamSliceBytes: WRITE_CHUNK_BYTES,
}

/**
 * The most bytes the Android restore holds at once under `limits`, counting every copy: entry bytes within the budget,
 * per flight the frames buffer (`encodePutFrames`, one batch), the base64 text (4/3 of the batch) and the bridge's copy of it (counted at one byte per character), per stream one slice, the base64 text of the chunk the
 * writer holds back, that of the chunk in flight and the bridge's copy. An upper bound, not a measurement.
 * It counts the base64 arm of a batch call, which bounds the binary arm too: a staged call holds the frames and, only
 * while it is posted, one stage copy; that copy is unreachable once the post returns, so a resend to base64 never holds
 * it beside the base64 text. The channel's own native copy of a posted frame is outside this model.
 */
export function androidAssetPeakBytes(limits: AssetBatchLimits): number {
    const base64 = (bytes: number): number => Math.ceil(bytes / 3) * 4
    const perFlight = limits.batchBytes + 2 * base64(limits.batchBytes)
    const perStream = limits.streamSliceBytes + 3 * base64(limits.streamSliceBytes)
    // One encode runs at a time (single JS thread) while a call is in flight: its text parts and the joined text are both live.
    const encodeTransient = base64(Math.max(limits.streamSliceBytes, limits.batchBytes))
    return limits.budgetBytes + limits.maxFlights * perFlight + limits.maxStreams * perStream + encodeTransient
}

/**
 * The Android export reader's limits, over the desktop defaults: a reply may
 * arrive through the bridge as a number array, so what is read ahead stays
 * within 8 MiB, in two calls at most. This bounds the batch reader only; an
 * asset above the batch size is read by the ranged reader in
 * `ANDROID_EXPORT_PIECE_BYTES` pieces. The batch size stays the desktop's.
 */
const ANDROID_EXPORT_READER_LIMITS: Partial<AssetBatchLimits> = {
    budgetBytes: 8 * 1024 * 1024,
    maxFlights: 2,
}

const COPY_MEASURE_KEY = 'risu-measure-copy'

/**
 * Measurement builds only (`MEASURE`): the limits the stored value under
 * `risu-measure-copy` asks for (`<streams>`, `<streams>,<flights>` or
 * `<streams>,<flights>,<sliceKiB>`), read for each restore. A normal build folds
 * the condition away and reads nothing; a malformed value changes nothing.
 */
function copyMeasureLimits(): Partial<AssetBatchLimits> {
    if (!MEASURE) {
        return {}
    }
    try {
        return parseCopyMeasureKnob(true, typeof localStorage === 'undefined' ? null : localStorage.getItem(COPY_MEASURE_KEY))
    } catch {
        return {}
    }
}

/**
 * The write mode of the restore's asset pipeline on this page, `none` where every asset goes through the store one call at
 * a time or the page's store is not the Tauri files store. The native route is offered on the same pages.
 */
export async function restoreAssetPipelineMode(): Promise<AssetBatchWriteMode> {
    // The raw mode is `isAssetBatchAvailable()` (the desktop's raw-body write); the base64 mode is Android's alone. The
    // export's reads use `isAssetBatchReadAvailable()`, which both apps satisfy.
    const mode: AssetBatchWriteMode = isAssetBatchAvailable() ? 'raw' : assetBatchWriteMode() === 'b64' ? 'b64' : 'none'
    if (mode === 'none') {
        return 'none'
    }
    try {
        if (await getAppStoreKind() !== 'tauri') {
            return 'none'
        }
    } catch {
        return 'none'
    }
    return mode
}

/** The restore's asset writer on the desktop and on Android, or `null` where every asset goes through the store one call at a time. */
export async function createRestoreAssetPipeline(): Promise<RestoreAssetPipeline | null> {
    const mode = await restoreAssetPipelineMode()
    if (mode === 'none') {
        return null
    }
    const store = await getAppStore()
    const writeEntry = async (entry: AssetPutEntry): Promise<AssetPutResult> => {
        try {
            await store.write(entry.key, entry.data, 'unconditional')
            return { k: 'ok' }
        } catch (error) {
            if (error instanceof StoreInvalidKeyError) {
                return { k: 'invalid', reason: error.message }
            }
            throw error
        }
    }
    if (mode === 'b64') {
        const limits = { ...ANDROID_ASSET_BATCH_LIMITS, ...copyMeasureLimits() }
        return new RestoreAssetPipeline({
            writeBatch: (entries) => writeAssetBatchB64(entries, limits.batchBytes),
            writeEntry,
            openStream: openAssetStream,
        }, limits)
    }
    return new RestoreAssetPipeline({
        writeBatch: (entries) => writeAssetBatch(entries, CHUNK_MAX),
        writeEntry,
        openStream: openAssetStream,
    }, { maxStreams: ASSET_MAX_STREAMS, streamSliceBytes: CHUNK_MAX, ...copyMeasureLimits() })
}

/**
 * A durable chunked write of an asset key. A name the store refuses throws
 * `StoreInvalidKeyError` before chunk 0: off Android the chunked writer applies
 * the key rule itself, and on Android (whose writer leaves the rule to the
 * native command) it is applied here, the rule `tauriFilesStore` uses for the
 * posix page store.
 */
function openAssetStream(key: string) {
    if (transportKind() === 'android') {
        const reason = tauriAddressableViolation(key, 'posix') ?? tauriCreatableViolation(key)
        if (reason !== null) {
            throw new StoreInvalidKeyError(key, reason)
        }
    }
    return createChunkedWriter(key, { durable: true })
}

/** The most bytes the 32-bit length field of a backup entry can state. */
const MAX_BACKUP_ENTRY_BYTES = 0xFFFFFFFF

/**
 * The largest asset body a restore on a Node page may store: the asset limit when the server takes pieces, one request
 * otherwise. `null` on any other store, where an asset's size is not checked up front. The capability is recorded
 * once here (`nodePieceStore`), so this limit and the streaming decision of the restore come from the same answer.
 * Non-asset entries (the database, cold-storage units) keep their own paths and the body limit. The page's store was
 * selected at boot, long before a restore; the selection is read here and never started, because starting it takes
 * the storage locks earlier than the restore's own lock attempt.
 */
async function nodeRestoreAssetLimit(): Promise<number | null> {
    if (!selectedStoreIsNode()) {
        return null
    }
    await nodePieceStore()
    return storeAssetLimitBytes()
}

/**
 * Writes the header of an asset entry whose `total` bytes of body follow. A size above `MAX_BACKUP_ENTRY_BYTES`
 * throws `BackupAssetTooLargeError` before anything of the entry is written. Every way an asset body reaches the file
 * (streamed by this page, or spliced in by the server) goes through here, so none of them can write a header whose
 * length field would wrap.
 */
async function writeAssetEntryHeader(writer: LocalWriter, key: string, total: number): Promise<void> {
    if (total > MAX_BACKUP_ENTRY_BYTES) {
        throw new BackupAssetTooLargeError(key, total)
    }
    await writer.writeBackupHeader(key, total)
}

/**
 * How an asset of a server-streamed export reaches the file: `missing` for a key the store cannot address (nothing is
 * written, as on the page's own path), `pin` when the server's asset route serves the key and the server splices the
 * body in, `page` for a key the route refuses, which keeps the page's own read.
 */
function serverAssetRoute(key: string): 'missing' | 'pin' | 'page' {
    if (nodeAddressableViolation(key) !== null) {
        return 'missing'
    }
    return nodeAssetRouteViolation(key) === null ? 'pin' : 'page'
}

/**
 * Writes one asset entry of a server-streamed export: the server pins the asset's file and reports its size, the page
 * writes the header, and the body is inserted by the server at the marked point. Resolves `missing` when the server
 * holds no such file, with nothing written.
 */
async function writeAssetSpliced(writer: LocalWriter, key: string): Promise<'written' | 'missing'> {
    const pinned = await writer.pinAsset(key)
    if (pinned === 'missing') {
        return 'missing'
    }
    await writeAssetEntryHeader(writer, key, pinned.size)
    writer.markSplice()
    return 'written'
}

/** Whether this export goes through the server's streamed export: only a Node-served page that is not the desktop app, whose server advertises it. */
async function pageServerExportAvailable(): Promise<boolean> {
    return isNodeServer && !isTauri && await serverExportAvailable()
}

/** Opens the server's staging writer for an export; the progress of the download is shown on the export's wait dialog. */
function serverExportOpener(session: ExportSession): (fileName: string, cancel?: ExportCancelToken) => Promise<ExportByteWriter> {
    return (fileName) => ServerExportWriter.open(fileName, {
        fetch: (url, init) => globalThis.fetch(url, init),
        authHeader: nodeServerAuthHeader,
        sleep: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
        now: () => Date.now(),
        trigger: submitDownloadForm,
        ensureActivation: () => ensureGestureForWriter(session, true),
        onProgress: (sent, total) => session.progress.bytes('finish', sent, total, language.backupSaveDownloading(formatMiB(sent), formatMiB(total))),
    })
}

/**
 * Writes one asset entry from the ranged reader, piece by piece: the entry
 * header carries the size the first piece reported, and the pieces follow in
 * order. Nothing of the asset is held beyond the piece being written.
 * Resolves `missing` when the first piece cannot be read (the key is absent or
 * unreadable), with nothing written. On the Node store only an absent key or a
 * key refused for its shape is `missing`; a first range that fails twice throws
 * `ExportReadError`. A size above `MAX_BACKUP_ENTRY_BYTES`
 * throws `BackupAssetTooLargeError` before anything of the entry is written.
 * Once the header is out, a read that fails, or a file that changed size or
 * identity, throws `BackupAssetChangedError`; a failing writer throws its own
 * error.
 */
async function writeAssetStreamed(writer: LocalWriter, key: string, source: AssetPieceSource = DESKTOP_PIECE_SOURCE): Promise<'written' | 'missing'> {
    let pieces: AsyncGenerator<ReadPiece, void, undefined>
    let first: IteratorResult<ReadPiece, void>
    if (source.node) {
        // The Node store: absence and a refused key are `missing`; a first range that fails again after one re-send
        // throws `ExportReadError`, so a network failure never yields a backup without the asset.
        const opened = await openFirstPiece(source.open, key)
        if (opened === null) {
            return 'missing'
        }
        pieces = opened.pieces
        first = opened.first
    } else {
        pieces = source.open(key)
        try {
            first = await pieces.next()
        } catch (error) {
            console.error(error)
            return 'missing'
        }
    }
    try {
        if (first.done === true) {
            return 'missing'
        }
        const total = first.value.total
        await writeAssetEntryHeader(writer, key, total)
        await writer.write(first.value.bytes)
        let written = first.value.bytes.length
        for (;;) {
            let next: IteratorResult<ReadPiece, void>
            try {
                next = await pieces.next()
            } catch (error) {
                throw new BackupAssetChangedError(key, error)
            }
            if (next.done === true) {
                break
            }
            await writer.write(next.value.bytes)
            written += next.value.bytes.length
        }
        if (written !== total) {
            throw new BackupAssetChangedError(key, new Error(`${written} of ${total} bytes were read`))
        }
        return 'written'
    } finally {
        await pieces.return(undefined)
    }
}

// The outcome types live in `operationEnd.ts` with their mapping to an `OperationEnd`; re-exported so importers keep working.
export type { ExportDeclinedCause, ExportOutcome } from './operationEnd'

/**
 * Options for a full or partial export. `ExportCollectionOptions` decides how stubs of a store2 page are carried;
 * `limitBytes` is the size at which an item is named and left out (`UPSTREAM_HARD_LIMIT_BYTES`), which a test lowers to
 * exercise the pre-flight without 4 GiB of data.
 */
export interface BackupExportOptions extends ExportCollectionOptions {
    limitBytes?: number
    /**
     * Answers, in one question, what the per-kind fork-only prompts ask. Called at most once per export, where those
     * prompts are asked (after the size prompts, before the writer opens), and never with an empty list. `true` continues,
     * `false` declines with nothing written, and `null` means nobody answered: the per-kind prompts run instead, in their
     * usual order. Unset also runs the per-kind prompts. The answer never reaches the encode, so the file is the same either way.
     */
    askLeaveOut?: (summary: readonly BinLeaveOutEntry[]) => Promise<boolean | null>
}

/** `bytes` as GiB with two decimals, for the prompt that names an item too large for the file. */
function formatGiB(bytes: number): string {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GiB`
}

const describeOversize = (name: string, size: number): string => `${name} (${formatGiB(size)})`

/**
 * Asks, before the writer opens, whether to create the backup without the items that are too large for it. `true` when
 * there are none or the person confirms. Declining writes nothing: the writer has not been opened.
 */
async function confirmLeaveOut(items: readonly string[]): Promise<boolean> {
    return items.length === 0 || await alertConfirm(language.backupOversizeConfirm([...items]))
}

/** The left-out items as the prompt and the final report name them. */
function oversizeNames(assets: ReadonlyMap<string, { charName: string, assetName: string }>, oversizeAssets: readonly SizedAssetKey[], payloads: readonly OversizeItem[]): string[] {
    return [
        ...oversizeAssets.map((item) => describeOversize(describeBackupAsset(assets, item.key), item.size)),
        ...payloads.map((item) => describeOversize(item.name, item.size)),
    ]
}

/**
 * The assets of this backup that are larger than an upstream Node server takes in one
 * request, named with their sizes, measured before any writer opens. `keys` limits the assets judged (a partial
 * backup); `listing` is what the export already listed. An unknown store kind names nothing. Inlays are not judged: the
 * fork writes each as entries of at most 64 MiB, which an upstream Node server takes.
 */
async function upstreamOversizeNames(
    session: ExportSession,
    store: ByteStore,
    listing: { keys: readonly string[]; sized: readonly SizedAssetKey[] | null },
    keys: readonly string[] | null,
    assetMap: ReadonlyMap<string, { charName: string, assetName: string }>,
): Promise<string[]> {
    // The sized listing of the desktop and Android apps reports no count, so the step is marked here.
    session.progress.phase('sizes', null)
    let kind: Awaited<ReturnType<typeof getAppStoreKind>>
    try {
        kind = await getAppStoreKind()
    } catch {
        return []
    }
    const assets = await findOversizeAssets({
        kind,
        store,
        sized: listing.sized,
        keys,
    })
    return assets.filter((item) => !isPackAssetName(item.key) && !isLibraryAssetName(item.key)).map((item) => `${describeBackupAsset(assetMap, item.key)} (${formatMiB(item.size)})`)
}

/**
 * Asks, before the writer opens, whether to keep the items an upstream Node server cannot restore in the backup
 * (MC-532 2, MC-533 2). `true` when there are none or the person confirms; declining writes nothing.
 */
async function confirmUpstreamOversize(session: ExportSession, items: readonly string[]): Promise<boolean> {
    return await confirmDuringExport(session, items.length > 0, async () => items.length === 0 || await alertConfirm(language.backupUpstreamOversizeConfirm(items.length, shownPromptNames(items))))
}

/**
 * The desktop and Android apps size a backup's assets only from the sized listing, so when that command fails neither
 * size prompt can name anything (MC-223); that includes a page whose batch commands were marked unavailable, where no
 * listing is attempted. Asks, before the writer opens, whether to create the backup without the check. `true` where the
 * listing answered or the store is not the files store (a Node page asks its own server); declining writes nothing.
 */
async function confirmUncheckedSizes(session: ExportSession, sized: readonly SizedAssetKey[] | null): Promise<boolean> {
    let filesStore = false
    try {
        filesStore = await getAppStoreKind() === 'tauri'
    } catch {
        filesStore = false
    }
    const unchecked = sized === null && filesStore
    return await confirmDuringExport(session, unchecked, async () => !unchecked || await alertConfirm(language.backupSizesUncheckedConfirm))
}

/**
 * Asks, before the writer opens, whether to create the backup with the alternative replies of the named chats written
 * as extra chats where a conversation continued from them, and left out otherwise (a `.bin` has no place for them). Each
 * line says what that chat's alternatives become and the size the extra chats add. `true` when there are none or the
 * person confirms; declining writes nothing.
 */
async function confirmOmitAlternatives(session: ExportSession, labels: readonly ForkOnlyChatLabel[]): Promise<boolean> {
    return await confirmDuringExport(session, labels.length > 0, async () => labels.length === 0 || await alertConfirm(language.backupBranchesConfirm(labels.length, labels.slice(0, UPSTREAM_PROMPT_NAMES_SHOWN).map(branchesPromptLine))))
}

/** One line of the alternatives prompt: the chat's text, cut like every prompt name, then what its alternatives become. */
function branchesPromptLine(label: ForkOnlyChatLabel): string {
    const [text] = shownPromptNames([label.text])
    const branches = label.branches
    return branches === undefined ? language.backupBranchesLeftOutLine(text) : language.backupBranchesLine(text, branches.chats, branches.bytes, branches.omitted)
}

/** A chat and the kinds of fork-only data it loses, as one line of the prompt and of the notice: `Character / Chat (kind, kind)`. */
function forkChatDataLine(text: string, kinds: readonly ForkOnlyKind[]): string {
    return `${text} (${kinds.map((kind) => language.backupForkChatDataKind(kind)).join(', ')})`
}

/** The chats whose alternatives the export does not carry as they are; their prompt is the alternatives prompt. */
function alternativeChatLabels(labels: readonly ForkOnlyChatLabel[]): ForkOnlyChatLabel[] {
    return labels.filter((label) => label.kinds.includes('alternatives'))
}

/** One line per chat that loses a kind other than alternatives, naming those kinds. */
function forkChatDataLines(labels: readonly ForkOnlyChatLabel[]): string[] {
    return labels.flatMap((label) => {
        const kinds = label.kinds.filter((kind) => kind !== 'alternatives')
        return kinds.length > 0 ? [forkChatDataLine(label.text, kinds)] : []
    })
}

/**
 * Asks, before the writer opens, whether to create the backup without the fork-only chat data other than alternatives
 * (a `.bin` has no place for it) of the named chats. `true` when there are none or the person confirms; declining
 * writes nothing.
 */
async function confirmOmitForkChatData(session: ExportSession, lines: readonly string[]): Promise<boolean> {
    return await confirmDuringExport(session, lines.length > 0, async () => lines.length === 0 || await alertConfirm(language.backupForkChatDataConfirm(lines.length, shownPromptNames(lines))))
}

/** The labels of the task presets a `.bin` leaves out: each preset's name, or its position when it has no readable name. */
function taskPresetLabels(db: Database): string[] {
    const presets = Array.isArray(db.taskPresets) ? db.taskPresets : []
    return presets.map((preset, index) => typeof preset?.name === 'string' && preset.name.trim() !== '' ? preset.name : `#${index + 1}`)
}

/**
 * Asks, before the writer opens, whether to create the backup without the named task presets (a `.bin` has no place for
 * them). `true` when there are none or the person confirms; declining writes nothing.
 */
async function confirmOmitTaskPresets(session: ExportSession, labels: readonly string[]): Promise<boolean> {
    return await confirmDuringExport(session, labels.length > 0, async () => labels.length === 0 || await alertConfirm(language.backupTaskPresetsConfirm(labels.length, shownPromptNames(labels))))
}

/** The labels of the utility workspaces a `.bin` leaves out: each workspace's name, or its position when it has no readable name. */
function workspaceLabels(db: Database): string[] {
    const workspaces: unknown[] = Array.isArray(db.utilityWorkspaces) ? db.utilityWorkspaces : []
    return workspaces.map((workspace, index) => {
        const name = typeof workspace === 'object' && workspace !== null ? (workspace as { name?: unknown }).name : undefined
        return typeof name === 'string' && name.trim() !== '' ? name : `#${index + 1}`
    })
}

/**
 * The labels of the utility workspaces that carry a config (skills, MCP servers, deny rules or a preset), which a `.bin` leaves out with
 * the workspace: name, or position when there is no readable name. A config that is not an object and a record that is not
 * an object are counted too, because their content is kept as stored and cannot be shown to hold nothing.
 */
function configuredWorkspaceLabels(db: Database): string[] {
    const workspaces: unknown[] = Array.isArray(db.utilityWorkspaces) ? db.utilityWorkspaces : []
    const labels: string[] = []
    workspaces.forEach((workspace, index) => {
        const isObject = typeof workspace === 'object' && workspace !== null
        if (isObject && (workspace as { config?: unknown }).config === undefined) {
            return
        }
        const name = isObject ? (workspace as { name?: unknown }).name : undefined
        labels.push(typeof name === 'string' && name.trim() !== '' ? name : `#${index + 1}`)
    })
    return labels
}

/**
 * Asks, before the writer opens, whether to create the backup without the named utility workspaces (a `.bin` has no place
 * for them), and names the ones whose skills, MCP servers, deny rules or preset go with them. `true` when there are none or the person
 * confirms; declining writes nothing.
 */
async function confirmOmitWorkspaces(session: ExportSession, labels: readonly string[], configured: readonly string[]): Promise<boolean> {
    return await confirmDuringExport(session, labels.length > 0, async () => {
        if (labels.length === 0) {
            return true
        }
        const shown = shownPromptNames(configured)
        const configuredLine = configured.length > 0 ? `\n\n${language.settingsShellDataLeaveOutWorkspacesConfigured(configured.length, shown, configured.length - shown.length)}` : ''
        return await alertConfirm(language.backupWorkspacesConfirm(labels.length, shownPromptNames(labels)) + configuredLine)
    })
}

/** The labels of the theme packs a `.bin` leaves out: each entry's name, or its position when it has no readable name. */
function themePackLabels(db: Database): string[] {
    const packs: unknown[] = Array.isArray(db.themePacks) ? db.themePacks : []
    return packs.map((pack, index) => {
        const name = typeof pack === 'object' && pack !== null ? (pack as { name?: unknown }).name : undefined
        return typeof name === 'string' && name.trim() !== '' ? name : `#${index + 1}`
    })
}

/**
 * Asks, before the writer opens, whether to create the backup without the named theme packs (a `.bin` has no place for
 * them or their files). `true` when there are none or the person confirms; declining writes nothing.
 */
async function confirmOmitThemePacks(session: ExportSession, labels: readonly string[]): Promise<boolean> {
    return await confirmDuringExport(session, labels.length > 0, async () => labels.length === 0 || await alertConfirm(language.backupThemePacksConfirm(labels.length, shownPromptNames(labels))))
}

/**
 * Asks, before the writer opens, whether to create the backup without the usage statistics and the model prices the
 * person entered (a `.bin` has no place for them). `true` when the profile holds none or the person confirms; declining
 * writes nothing.
 */
async function confirmOmitUsageStats(session: ExportSession, present: boolean): Promise<boolean> {
    return await confirmDuringExport(session, present, async () => !present || await alertConfirm(language.backupUsageStatsConfirm))
}

/**
 * Asks, before the writer opens, whether to create the backup without the connection keys this device cannot read (a
 * `.bin` carries keys as plain text and never an envelope, so they are written empty). One confirm names both the keys
 * it can never read and the ones it cannot read right now. `true` when none is named or the person confirms; declining
 * writes nothing. It is a dialog of its own, also in leave-out sheet mode, and follows the fork-only consent.
 */
async function confirmOmitConnectionKeys(session: ExportSession, snapshot: ExportKeySnapshot): Promise<boolean> {
    return await confirmExportKeys(session, snapshot)
}

/**
 * Whether the export leaves ChroMemory out visibly: while the engine is selected, or while saved search vectors exist (they
 * are left out whatever the engine is, a newer version's folder included). Settings kept while another engine is selected
 * are left out silently, like the statistics retention period.
 */
function chroMemoryLeftOut(db: Database, vectors: boolean): boolean {
    return chroMemoryOn(db) || vectors
}

/**
 * Asks, before the writer opens, whether to create the backup without the ChroMemory choice and its settings (a `.bin` has
 * no place for them). `true` when ChroMemory is not selected or the person confirms; declining writes nothing.
 */
async function confirmOmitChroMemory(session: ExportSession, present: boolean): Promise<boolean> {
    return await confirmDuringExport(session, present, async () => !present || await alertConfirm(language.backupChroMemoryConfirm))
}

/**
 * What a `.bin` leaves out of the saved Utility conversations: those this build reads, those it keeps without reading (a
 * placeholder), and whether the limits field is present. Nothing is asked when all three are absent.
 */
function conversationsLeftOut(db: Database): { count: number, unreadable: number, limits: boolean } {
    const saved = Array.isArray(db.utilityConversations) ? db.utilityConversations : []
    const unreadable = saved.filter(isPlaceholder).length
    return { count: saved.length - unreadable, unreadable, limits: db.utilityHistoryLimits !== undefined }
}

/**
 * Asks, before the writer opens, whether to create the backup without the saved Utility conversations and their limits (a
 * `.bin` has no place for them; this device keeps them and a `.rtb` carries them). True when there are none or the person
 * confirms; declining writes nothing.
 */
async function confirmOmitConversations(session: ExportSession, left: { count: number, unreadable: number, limits: boolean }): Promise<boolean> {
    const present = left.count > 0 || left.unreadable > 0 || left.limits
    return await confirmDuringExport(session, present, async () => !present || await alertConfirm(language.backupConversationsConfirm(language.settingsShellDataLeaveOutConversations(left.count, left.unreadable, left.limits))))
}

/**
 * Whether the tool rounds field is stored, whatever its value: a stored junk or out-of-range value is fork data too, and a
 * `.bin` drops it. Nothing is asked when the field is absent.
 */
function toolRoundsLeftOut(db: Database): boolean {
    return db.utilityToolRounds !== undefined
}

/**
 * Asks, before the writer opens, whether to create the backup without the tool rounds per reply (a `.bin` has no place for
 * them; this device keeps them and a `.rtb` carries them). True when none are stored or the person confirms; declining
 * writes nothing.
 */
async function confirmOmitToolRounds(session: ExportSession, present: boolean): Promise<boolean> {
    return await confirmDuringExport(session, present, async () => !present || await alertConfirm(language.backupToolRoundsConfirm))
}

/**
 * What a `.bin` leaves out of the skill library: one label per record (name, or position when there is no readable name; an
 * unreadable record is counted too), the position label of a container that is not an array, and whether the limits field is
 * present. An absent field or an empty array names nothing. Nothing is asked when no label and no limits are present.
 */
function skillLibraryLeftOut(db: Database): { names: string[], limits: boolean } {
    const stored: unknown = db.utilityLibrary
    let names: string[] = []
    if (Array.isArray(stored)) {
        names = stored.map((record: unknown, index) => {
            const name = typeof record === 'object' && record !== null ? (record as { name?: unknown }).name : undefined
            return typeof name === 'string' && name.trim() !== '' ? name : `#${index + 1}`
        })
    } else if (stored !== undefined) {
        names = ['#1']
    }
    return { names, limits: db.utilityLibraryLimits !== undefined }
}

/**
 * Asks, before the writer opens, whether to create the backup without the skill library and its limits (a `.bin` has no
 * place for them or for their files; this device keeps them and a `.rtb` carries them). True when there are none or the
 * person confirms; declining writes nothing.
 */
async function confirmOmitSkillLibrary(session: ExportSession, left: { names: readonly string[], limits: boolean }): Promise<boolean> {
    const present = left.names.length > 0 || left.limits
    return await confirmDuringExport(session, present, async () => {
        if (!present) {
            return true
        }
        const shown = shownPromptNames(left.names)
        return await alertConfirm(language.backupSkillLibraryConfirm(language.settingsShellDataLeaveOutSkillLibrary(left.names.length, left.limits), shown, left.names.length - shown.length))
    })
}

/**
 * What a `.bin` leaves out of the MCP servers: one label per record (name, or position when there is no stored name; an
 * unreadable record is counted too) and the position label of a container that is not an array. An absent field or an
 * empty array names nothing, and then nothing is asked.
 */
function mcpServersLeftOut(db: Database): string[] {
    const stored: unknown = db.utilityMcpServers
    if (Array.isArray(stored)) {
        return stored.map((record: unknown, index) => {
            const name = typeof record === 'object' && record !== null ? (record as { name?: unknown }).name : undefined
            return typeof name === 'string' && name.trim() !== '' ? name : `#${index + 1}`
        })
    }
    return stored !== undefined ? ['#1'] : []
}

/**
 * Asks, before the writer opens, whether to create the backup without the MCP servers and their secrets (a `.bin` has no
 * place for them; this device keeps them and a `.rtb` carries them). True when there are none or the person confirms;
 * declining writes nothing.
 */
async function confirmOmitMcpServers(session: ExportSession, names: readonly string[]): Promise<boolean> {
    const present = names.length > 0
    return await confirmDuringExport(session, present, async () => {
        if (!present) {
            return true
        }
        const shown = shownPromptNames(names)
        return await alertConfirm(language.backupMcpServersConfirm(language.settingsShellDataLeaveOutMcpServers(names.length), shown, names.length - shown.length))
    })
}

/**
 * What a `.bin` leaves out of the custom slash commands: one label per record (name, or position when there is no readable
 * name), the position label of a container that is not an array, and how many of them this version cannot read (a container
 * that is not an array counts as one). An absent field or an empty array names nothing, and then nothing is asked.
 */
function slashCommandsLeftOut(db: Database): { names: string[], unreadable: number } {
    const stored: unknown = db.slashCommands
    if (Array.isArray(stored)) {
        const names = stored.map((record: unknown, index) => {
            const name = typeof record === 'object' && record !== null ? (record as { name?: unknown }).name : undefined
            return typeof name === 'string' && name.trim() !== '' ? name : `#${index + 1}`
        })
        return { names, unreadable: readCustoms(stored).filter((view) => !view.readable).length }
    }
    return stored !== undefined ? { names: ['#1'], unreadable: 1 } : { names: [], unreadable: 0 }
}

/**
 * Asks, before the writer opens, whether to create the backup without the custom slash commands (a `.bin` has no place for
 * them; this device keeps them and a `.rtb` carries them). True when there are none or the person confirms; declining
 * writes nothing.
 */
async function confirmOmitSlashCommands(session: ExportSession, left: { names: readonly string[], unreadable: number }): Promise<boolean> {
    const present = left.names.length > 0
    return await confirmDuringExport(session, present, async () => {
        if (!present) {
            return true
        }
        const shown = shownPromptNames(left.names)
        return await alertConfirm(language.backupSlashCommandsConfirm(language.settingsShellDataLeaveOutSlashCommands(left.names.length, left.unreadable), shown, left.names.length - shown.length))
    })
}

/**
 * What a `.bin` leaves out of the Hybrid assistants: one label per stored entry (name, else its preset's name, else position),
 * the position label of a container that is not an array, and how many entries this version cannot read. An absent field or an
 * empty list names nothing, and then nothing is asked; the default's id is never named.
 */
function assistantsLeftOut(db: Database): { names: string[], unreadable: number } {
    return assistantsLeftOutOf(db.utilityAssistants, (presetId) => db.taskPresets?.find((preset) => preset.id === presetId)?.name)
}

/**
 * Asks, before the writer opens, whether to create the backup without the Hybrid assistants (a `.bin` has no place for them;
 * this device keeps them and a `.rtb` carries them). True when there are none or the person confirms; declining writes nothing.
 */
async function confirmOmitAssistants(session: ExportSession, left: { names: readonly string[], unreadable: number }): Promise<boolean> {
    const present = left.names.length > 0
    return await confirmDuringExport(session, present, async () => {
        if (!present) {
            return true
        }
        const shown = shownPromptNames(left.names)
        return await alertConfirm(language.backupAssistantsConfirm(language.settingsShellDataLeaveOutAssistants(left.names.length, left.unreadable), shown, left.names.length - shown.length))
    })
}

/**
 * Asks, before the writer opens, whether to create the backup without the assistant memory notes (a `.bin` has no place for
 * them; this device keeps them and a `.rtb` carries them). True when there are none or the person confirms; declining writes
 * nothing. A container holding only the choice, the recall count or suppressions names nothing and asks nothing.
 */
async function confirmOmitAssistantMemory(session: ExportSession, left: { count: number, unreadable: number }): Promise<boolean> {
    const present = left.count > 0
    return await confirmDuringExport(session, present, async () => {
        return !present || await alertConfirm(language.backupAssistantMemoryConfirm(language.settingsShellDataLeaveOutAssistantMemory(left.count, left.unreadable)))
    })
}

/**
 * Asks, before the writer opens, whether to create the backup without the reminders and scheduled runs (a `.bin` has no place
 * for them; this device keeps them and a `.rtb` carries them). True when there are none or the person confirms; declining
 * writes nothing. An unreadable container counts as one.
 */
async function confirmOmitSchedules(session: ExportSession, left: { count: number, unreadable: number }): Promise<boolean> {
    const present = left.count > 0
    return await confirmDuringExport(session, present, async () => {
        return !present || await alertConfirm(language.backupSchedulesConfirm(language.settingsShellDataLeaveOutSchedules(left.count, left.unreadable)))
    })
}

/**
 * Whether any of the three Iris limit fields is stored, whatever its value: a stored junk or out-of-range value is fork data
 * too, and a `.bin` drops it. Nothing is asked when none is stored.
 */
function irisLimitsLeftOut(db: Database): boolean {
    return db.irisToolRounds !== undefined || db.irisCardLimit !== undefined || db.irisHigherLimits !== undefined
        || db.irisPendingDeleteLimit !== undefined || db.irisPendingCreateLimit !== undefined
}

/**
 * Asks, before the writer opens, whether to create the backup without the Iris limits (a `.bin` has no place for them; this
 * device keeps them and a `.rtb` carries them). True when none are stored or the person confirms; declining writes nothing.
 */
async function confirmOmitIrisLimits(session: ExportSession, present: boolean): Promise<boolean> {
    return await confirmDuringExport(session, present, async () => !present || await alertConfirm(language.backupIrisLimitsConfirm))
}

/**
 * Asks, before the writer opens, whether to create the backup without the Iris conversations (a `.bin` has no place for
 * them; this device keeps them and a `.rtb` carries them). True when there are none or the person confirms; declining
 * writes nothing.
 */
async function confirmOmitIrisHistory(session: ExportSession, present: boolean): Promise<boolean> {
    return await confirmDuringExport(session, present, async () => !present || await alertConfirm(language.backupIrisHistoryConfirm))
}

/**
 * What the export leaves out of the unsent message edits and hint flags, counted over the entries a reader can key; both zero when
 * the profile holds none, so nothing is asked.
 */
function chatDraftsLeftOut(db: Database): { drafts: number, hintChats: number } {
    return countChatDrafts(db.chatDrafts)
}

/**
 * Asks, before the writer opens, whether to create the backup without the unsent message edits and the long-chat hints already
 * shown (a .bin has no place for them). True when the profile holds none or the person confirms; declining writes nothing.
 */
async function confirmOmitChatDrafts(session: ExportSession, left: { drafts: number, hintChats: number }): Promise<boolean> {
    const present = left.drafts > 0 || left.hintChats > 0
    return await confirmDuringExport(session, present, async () => !present || await alertConfirm(language.backupChatDraftsConfirm(left.drafts, left.hintChats)))
}

/**
 * Asks, before the writer opens, whether to create the backup without the preset field locks that have no upstream flag
 * (`exportCopyOf` drops `presetFieldLocks`; the three legacy locks travel as upstream's own flags). True when none is on
 * or the person confirms; declining writes nothing.
 */
async function confirmOmitPresetLocks(session: ExportSession, ids: readonly string[]): Promise<boolean> {
    const present = ids.length > 0
    return await confirmDuringExport(session, present, async () => !present || await alertConfirm(language.backupPresetLocksConfirm(ids)))
}

/**
 * What the per-task translation of `exportCopyOf` cannot carry, one line per preset, task and parameter (or replaced block),
 * from the same pure translation the copy runs. The working settings are named after the selected preset; the same line
 * from the working settings and from its saved slot is listed once. Both lists are empty when nothing is lost.
 */
function taskParameterLeaveOut(db: Database): { presets: string[], lines: string[] } {
    const presets = new Set<string>()
    const lines = new Set<string>()
    const add = (name: string, leftOut: readonly TaskParameterLeaveOut[]) => {
        for (const entry of leftOut) {
            presets.add(name)
            lines.add(`${name} / ${entry.task} / ${entry.parameter === 'replacedBlock' ? language.backupTaskParametersReplacedBlock : entry.parameter}`)
        }
    }
    const slots = Array.isArray(db.botPresets) ? db.botPresets : []
    add(String(slots[db.botPresetsId]?.name ?? ''), translateTaskParameters(db, 'working').leftOut)
    for (const slot of slots) {
        add(String(slot?.name ?? ''), translateTaskParameters(slot, 'slot').leftOut)
    }
    return { presets: [...presets], lines: [...lines] }
}

/**
 * Asks, before the writer opens, whether to create the backup with the per-task parameter translation (a `.bin` has no
 * per-task mode: `same` tasks are written as copies of the main values, a differing stored block is replaced, and a main value
 * upstream cannot hold is left out). True when nothing is lost or the person confirms; declining writes nothing.
 */
async function confirmOmitTaskParameters(session: ExportSession, left: { lines: readonly string[] }): Promise<boolean> {
    const present = left.lines.length > 0
    return await confirmDuringExport(session, present, async () => !present || await alertConfirm(language.backupTaskParametersConfirm(shownPromptNames(left.lines), left.lines.length)))
}

/**
 * The fork-only consent before the writer opens: the per-kind prompts, or one answer to `options.askLeaveOut` that
 * names every present kind. A summary with nothing in it asks nothing. An unanswered summary (`null`) falls back to the
 * per-kind prompts, so a sheet that could not be shown never turns the consent silent. `true` when the export may go on.
 */
async function confirmForkOnlyLeaveOut(session: ExportSession, options: BackupExportOptions, db: Database, forkOnlyLabels: readonly ForkOnlyChatLabel[]): Promise<boolean> {
    // Before anything is counted: a draft typed in the last idle window is part of what the warning names.
    try {
        flushPersistedDrafts()
    } catch (error) {
        console.error(error)
    }
    // Probed once, so both the per-kind prompt and the summary judge the same store.
    const vectors = await vectorsPresent()
    const irisHistory = await irisHistoryPresent()
    const perKind = async (): Promise<boolean> => await confirmOmitAlternatives(session, alternativeChatLabels(forkOnlyLabels))
        && await confirmOmitForkChatData(session, forkChatDataLines(forkOnlyLabels))
        && await confirmOmitTaskPresets(session, taskPresetLabels(db))
        && await confirmOmitWorkspaces(session, workspaceLabels(db), configuredWorkspaceLabels(db))
        && await confirmOmitThemePacks(session, themePackLabels(db))
        && await confirmOmitUsageStats(session, hasUsageData(db))
        && await confirmOmitChroMemory(session, chroMemoryLeftOut(db, vectors))
        && await confirmOmitChatDrafts(session, chatDraftsLeftOut(db))
        && await confirmOmitPresetLocks(session, forkOnlyLockIds(db))
        && await confirmOmitTaskParameters(session, taskParameterLeaveOut(db))
        && await confirmOmitIrisHistory(session, irisHistory)
        && await confirmOmitIrisLimits(session, irisLimitsLeftOut(db))
        && await confirmOmitConversations(session, conversationsLeftOut(db))
        && await confirmOmitToolRounds(session, toolRoundsLeftOut(db))
        && await confirmOmitSkillLibrary(session, skillLibraryLeftOut(db))
        && await confirmOmitMcpServers(session, mcpServersLeftOut(db))
        && await confirmOmitSlashCommands(session, slashCommandsLeftOut(db))
        && await confirmOmitAssistants(session, assistantsLeftOut(db))
        && await confirmOmitAssistantMemory(session, memoryLeftOut(db))
        && await confirmOmitSchedules(session, schedulesLeftOut(db))
    const ask = options.askLeaveOut
    if (ask === undefined) {
        return await perKind()
    }
    const summary = binLeaveOutSummary({ chats: forkOnlyLabels, taskPresets: taskPresetLabels(db), workspaces: workspaceLabels(db), workspacesConfigured: configuredWorkspaceLabels(db), themePacks: themePackLabels(db), usageStats: hasUsageData(db), chroMemory: chroMemoryLeftOut(db, vectors), chatDrafts: chatDraftsLeftOut(db), presetLocks: forkOnlyLockIds(db), taskParameters: taskParameterLeaveOut(db), irisHistory, irisLimits: irisLimitsLeftOut(db), utilityConversations: conversationsLeftOut(db), utilityToolRounds: toolRoundsLeftOut(db), skillLibrary: skillLibraryLeftOut(db), mcpServers: mcpServersLeftOut(db), slashCommands: slashCommandsLeftOut(db), utilityAssistants: assistantsLeftOut(db), assistantMemory: memoryLeftOut(db), schedules: schedulesLeftOut(db) })
    if (summary.length === 0) {
        return true
    }
    let unanswered = false
    const answer = await confirmDuringExport(session, true, async () => {
        const given = await ask(summary)
        if (given === null) {
            unanswered = true
            return true
        }
        return given
    }, 'sheet')
    return unanswered ? await perKind() : answer
}

/** A person's name for an asset of a backup, as the skip report gives it. */
function describeBackupAsset(assetMap: ReadonlyMap<string, { charName: string, assetName: string }>, key: string): string {
    const assetInfo = assetMap.get(key)
    return assetInfo ? `'${assetInfo.assetName}' from ${assetInfo.charName}` : `'${key}'`
}

function describeLateColdStorageKeys(late: ColdStorageBackupCollection): string {
    const keys = [...late.missingKeys, ...late.invalidKeys]
    if (keys.length === 0) {
        return ''
    }
    let message = 'The following cold storage units are not in the backup. They were first referenced while the backup ran, or they could not be read or were unusable when the backup reached them:\n\n'
    for (const key of keys) {
        message += `* **Cold storage unit**  \n  *Key: ${key}*\n`
    }
    return message
}

/**
 * The first prompt of a whole-save `.bin` export from a read-only legacy page that opened from a backup or without what it
 * could not read: whether to save that copy at all, asked before the cold-storage collection and before any writer opens. Answers true when the
 * page holds no such fact. An accepted prompt shows the export's own wait again, as the prompt took it off the screen.
 */
async function askLegacyPartialExport(session: ExportSession, waitText: string): Promise<boolean> {
    const fact = getLegacyPartialSave()
    if (fact === null) {
        return true
    }
    if (!await confirmDuringExport(session, true, () => alertConfirm(legacyPartialExportText(fact)))) {
        return false
    }
    session.progress.phase('collect', waitText)
    return true
}

/**
 * The card is back at the asset step as soon as the fork-only consent returns, before the server probe and the helper
 * wait, so a web export has its card with Cancel through them. Tauri desktop and Android go straight to the native save
 * dialog, which no card may cover, so they report nothing here.
 */
function reportWriterStepWeb(session: ExportSession): void {
    if (!isTauri) {
        session.progress.phase('assets', null)
    }
}

/** The card of a full `.bin` export; read where `language` is current, at the run. */
function fullBackupCard(): ExportShellCard {
    return {
        def: {
            title: language.backupTaskTitle,
            steps: [
                { id: 'collect', label: language.backupStepCollect },
                { id: 'sizes', label: language.backupStepSizes, noun: language.importNounAssets },
                { id: 'assets', label: language.exportStepAssets, noun: language.importNounAssets, mark: 'transfer_out' },
                { id: 'inlays', label: language.backupStepInlays, noun: language.backupNounInlays, mark: 'transfer_out' },
                { id: 'cold', label: language.backupStepColdData, noun: language.backupNounItems },
                { id: 'database', label: language.backupStepDatabase },
                { id: 'finish', label: language.exportStepWrite },
            ],
            doneHeadline: language.backupTaskDone,
            failedHeadline: language.backupTaskFailed,
        },
    }
}

/** The card of a partial `.bin` export: the full card without the inlays step. */
function partialBackupCard(): ExportShellCard {
    const full = fullBackupCard()
    return { def: { ...full.def, title: language.backupTaskPartialTitle, steps: full.def.steps.filter((step) => step.id !== 'inlays') } }
}

/** A refusal of the native side before any output byte exists: the export may fall back to the JS route. */
class NativeRouteRefusal extends Error {
    constructor(readonly reason: string) {
        super(`the native export route was refused (${reason})`)
        this.name = 'NativeRouteRefusal'
    }
}

/** A rejected invoke whose text says the command is not registered: a build without the native export. */
const NATIVE_COMMAND_UNAVAILABLE = /not found|not allowed|unknown command/i

/** Everything the native route needs of the export that ran before the writer opened. */
interface NativeBackupInput {
    db: Database
    modules: RisuModule[] | null
    cold: BackupColdStorage
    listing: { keys: string[] }
    /** The early selection and the unfiltered listing: the encode adds the keys it references that the early filter dropped. */
    assetTopUp: AssetTopUp
    leftOut: string[]
    assetMap: ReadonlyMap<string, { charName: string, assetName: string }>
    forkOnlyLabels: ReturnType<typeof exportForkOnlyLabels>
    keySnapshot: ExportKeySnapshot
    store: ByteStore
}

/** A `LocalWriter` over a staging writer, so the shared entry framing and the cancel switch apply to it. */
function stagingLocalWriter(staging: NativeExportWriter, session: ExportSession): LocalWriter {
    const local = new LocalWriter()
    local.writer = staging
    local.useCancel(session.cancel)
    return local
}

function nativeFailureError(failure: NativeExportFailure): Error {
    if (failure.kind === 'changed') {
        return new BackupAssetChangedError(failure.key, new Error('the native export reported the asset changed or unreadable'))
    }
    if (failure.kind === 'tooLarge') {
        return new BackupAssetTooLargeError(failure.key, 0x100000000)
    }
    return new NativeExportError('failed', `the native export failed (${failure.reason})`)
}

/**
 * A rejected open invoke is not a refusal: Rust may or may not hold a job. `boot` says which. An empty slot, or an
 * `open` job that `close` releases, lets the JS route run (a released job left a file it created or truncated, so the
 * JS writer counts as touched, and so does an empty slot on a `content://` document, whose `wt` open may have run before
 * the invoke failed); a build without the commands at all (both calls unregistered) is the JS route as well.
 * Anything else is a failure whose file outcome is whatever the abort of that job answers, `kept` when none can be asked.
 * Returns null for the JS route; throws otherwise.
 */
async function settleRejectedNativeOpen(local: LocalWriter, tauriWriter: TauriWriter, openError: NativeExportRejected): Promise<null> {
    let boot: Awaited<ReturnType<typeof nativeExportBoot>>
    try {
        boot = await nativeExportBoot()
    } catch (bootError) {
        if (bootError instanceof NativeExportRejected && NATIVE_COMMAND_UNAVAILABLE.test(bootError.text) && NATIVE_COMMAND_UNAVAILABLE.test(openError.text)) {
            noteImportPhase('native export: fallback (unavailable)')
            return null
        }
        console.error(bootError)
        const target = new NativeExportFileTarget(null)
        target.known = 'kept'
        local.writer = target
        throw openError
    }
    if (boot.state === 'none') {
        // The `wt` open of a content document may have run before the invoke failed and emptied it.
        if (tauriWriter.documentExists) {
            tauriWriter.claimTouched()
        }
        noteImportPhase('native export: fallback (open rejected)')
        return null
    }
    if (boot.state === 'open' && boot.job !== null) {
        setNativeExportJob(true)
        let released = false
        try {
            released = await nativeExportClose(boot.job) === 'released'
        } catch (closeError) {
            console.error(closeError)
        }
        if (released) {
            setNativeExportJob(false)
            tauriWriter.claimTouched()
            noteImportPhase('native export: fallback (open rejected)')
            return null
        }
    }
    if (boot.job !== null) {
        setNativeExportJob(true)
    }
    const target = new NativeExportFileTarget(boot.job)
    target.known = boot.job === null ? 'kept' : null
    local.writer = target
    throw openError
}

/**
 * The native `.bin` export, run after the JS writer opened the person's chosen target (a desktop path, or on Android a
 * `content://` document): Rust opens the same target, the database is encoded at once (the file is
 * the data as of that moment) and staged, `seal`ed and the asset keys are pushed; the page's own entries are staged in pieces and taken; Rust then copies the assets and appends the database
 * last. Returns the outcome, or null when no output byte exists and the JS route is to run over the same writer: a
 * refused open, a refused key push or seal, or a rejected staging write, each only while nothing was taken, and only once
 * `native_export_close` has answered `released` (any other answer aborts the job and fails the export, never two writers
 * on one target). Everything else is a failure thrown to `runExport`, whose file outcome is the abort's answer.
 */
async function writeNativeBackup(session: ExportSession, local: LocalWriter, tauriWriter: TauriWriter, input: NativeBackupInput, knob: NativeExportKnob): Promise<ExportOutcome | null> {
    const { db, modules, cold, listing, assetTopUp, leftOut, assetMap, forkOnlyLabels, keySnapshot, store } = input
    const documentArm = tauriWriter.documentExists
    let opened: NativeExportOpen
    try {
        // A `content://` document (Android save dialog) opens by URI; a desktop path opens by path. The refuse-open knob (document arm only) takes the refusal branch without any open.
        opened = documentArm && knob.refuseOpen
            ? { kind: 'refused', reason: 'unavailable', touched: 'none' }
            : await (documentArm ? nativeExportOpenUri(tauriWriter.path) : nativeExportOpenPath(tauriWriter.path))
    } catch (error) {
        if (error instanceof NativeExportRejected) {
            return await settleRejectedNativeOpen(local, tauriWriter, error)
        }
        // A reply of no known shape: Rust may have created the file, so the outcome is `kept`.
        const target = new NativeExportFileTarget(null)
        target.known = 'kept'
        local.writer = target
        throw error
    }
    if (opened.kind === 'refused' && opened.reason === 'exportBusy') {
        // Another export job still writes; the JS route would write the same file, so nothing runs and nothing was written.
        const target = new NativeExportFileTarget(null)
        target.known = 'untouched'
        local.writer = target
        throw new NativeExportError('exportBusy', 'another native export job is still writing')
    }
    if (opened.kind === 'refused') {
        noteImportPhase(`native export: fallback (${opened.reason})`)
        if (opened.touched === 'kept') {
            tauriWriter.claimTouched()
        }
        return null
    }
    const job = opened.job
    setNativeExportJob(true)
    const target = new NativeExportFileTarget(job)
    local.writer = target
    session.switchCard?.(nativeBackupCard())
    noteImportPhase('native export: opened')

    // The stub map as it stood before the encode and before any release replaces it; kept until the first output byte.
    let heldStubs: ReadonlyMap<string, MintedStubEntry> | null = cold.stubEntries
    let outputBytes = 0
    let started = false
    const staging: NativeExportWriter[] = []
    try {
        session.progress.phase('nativeDatabase', language.backupSaveDatabase)
        const encoded = await encodeDatabaseWithLateColdStorage(db, cold, modules, forkOnlyConfirmKeys(forkOnlyLabels), exportKeyReader(keySnapshot), session.cancel, undefined, assetTopUp)
        session.cancel.throwIfCancelled()
        noteImportPhase('export database encoded')
        const { dbData, late, repairNotice, stubPayloads, lateAlternatives, lateForkChatData, lateConnectionKeys, lateAssets } = encoded

        const databaseStage = new NativeExportWriter({ keyOf: () => exportDatabaseStagingKey(job), pieceBytes: null, onFinished: async () => { } })
        staging.push(databaseStage)
        const databaseWriter = stagingLocalWriter(databaseStage, session)
        if (documentArm && knob.rejectStaging) {
            // Measurement knob: the first staging write is rejected after a real open, which takes the in-window fallback.
            throw new NativeStagingError(new Error('the database staging write was rejected'))
        }
        await writeDatabaseEntry(databaseWriter, dbData)
        await databaseWriter.close()
        noteImportPhase('export database staged')
        if (await nativeExportSeal(job) === 'refusedIo') {
            throw new NativeRouteRefusal('seal')
        }
        // The keys the encode found referenced after the early selection follow the early ones; the two sets are disjoint.
        for (const page of pageExportKeys([...listing.keys, ...lateAssets.lateKeys])) {
            if ((await nativeExportKeys(job, page)).kind === 'overBound') {
                throw new NativeRouteRefusal('overBound')
            }
        }

        session.progress.phase('nativePageEntries', null)
        const pieceStage = new NativeExportWriter({
            keyOf: (index) => exportPieceStagingKey(job, index),
            pieceBytes: EXPORT_PIECE_BYTES,
            onFinished: async (index) => {
                outputBytes = await nativeExportTake(job, index)
                if (outputBytes > 0) {
                    heldStubs = null
                }
            },
        })
        staging.push(pieceStage)
        const pages = stagingLocalWriter(pieceStage, session)
        const tauriSource = await exportTauriPieceSource()
        const inlayResult = await writeInlaysToBackup(pages, store, {
            streaming: tauriSource !== null,
            onProgress: (done, total) => session.progress.count('nativePageEntries', done - 1, total, language.backupSaveInlays(done, total)),
        })
        session.cancel.throwIfCancelled()
        noteImportPhase('export inlays done')
        const payloads = cold.collected.payloads
        for (let i = 0; i < payloads.length; i++) {
            session.progress.count('nativePageEntries', i, payloads.length, language.backupSaveColdData(i + 1, payloads.length))
            await pages.writeBackup(payloads[i].backupName, payloads[i].encoded)
        }
        noteImportPhase('export cold payloads done')
        await writeStubPayloadsAndRelease(pages, cold, [...stubPayloads], (done, total) => language.backupSaveColdData(done, total), (done, total, text) => session.progress.count('nativePageEntries', done, total, text))
        for (let i = 0; i < late.payloads.length; i++) {
            session.progress.count('nativePageEntries', i, late.payloads.length, language.backupSaveColdData(i + 1, late.payloads.length))
            await pages.writeBackup(late.payloads[i].backupName, late.payloads[i].encoded)
        }
        await pages.close()
        noteImportPhase('export page entries staged')

        started = true
        await nativeExportStart(job)
        session.progress.phase('nativeAssets', null)
        const skippedLine = (missing: readonly string[]): string => {
            const items = missing.map((key) => {
                const info = assetMap.get(key)
                return info ? language.backupSaveSkippedAsset(info.assetName, info.charName) : `'${key}'`
            }).join(', ')
            return `\n${language.backupSaveSkipping(items)}`
        }
        const end = await pollNativeExport(job, (status, missing) => {
            const message = language.backupSaveProgress(Math.min(status.index + 1, status.total), status.total) + (missing.length > 0 ? skippedLine(missing) : '')
            session.progress.count('nativeAssets', status.index, status.total, message)
        })
        noteImportPhase(`export assets done, native state=${end.status.state} missing=${end.missing.length}`)
        const failure = nativeExportFailureOf(end.status)
        if (failure !== null) {
            target.known = outcomeOfNativeFile(end.status.file)
            throw nativeFailureError(failure)
        }
        session.progress.count('nativeAssets', end.status.total, end.status.total, null)
        session.progress.phase('nativeFinish', null)
        // A close that cannot be confirmed leaves a finished file the app cannot vouch for.
        target.known = 'kept'
        if (await nativeExportClose(job) !== 'released') {
            throw new NativeExportError('close', 'the native export job did not release after it finished')
        }
        target.known = null
        setNativeExportJob(false)
        noteImportPhase('export closed')
        return reportBackupSaved(session, { missingAssets: [...end.missing, ...lateAssets.lateTooLarge], assetMap, late, inlayResult, unavailableKeys: cold.unavailableKeys, leftOut, repairNotice, lateAlternatives, lateForkChatData, lateConnectionKeys, snapshotNote: true })
    } catch (error) {
        const inWindow = !started && outputBytes === 0 && (error instanceof NativeStagingError || error instanceof NativeRouteRefusal)
        // Live staging writers give up their temp files first, in the window or not.
        for (const stage of staging) {
            await stage.abort()
        }
        if (!inWindow) {
            throw error
        }
        if (await nativeExportClose(job) !== 'released') {
            throw new NativeExportError('close', 'the native export job did not release, so the JS route cannot run')
        }
        // Released with no output byte: Rust left an empty file it created or truncated, and the JS route writes it from scratch.
        setNativeExportJob(false)
        if (heldStubs !== null) {
            cold.stubEntries = heldStubs
        }
        tauriWriter.claimTouched()
        local.writer = tauriWriter
        session.switchCard?.(fullBackupCard())
        noteImportPhase(`native export: fallback (${error instanceof NativeRouteRefusal ? error.reason : 'staging'})`)
        return null
    }
}

/**
 * The gate every `.bin` export entry takes first: while a native export job may still write (including one a previous
 * page left), a new export is refused with one line, before any prompt, dialog or writer open, so nothing is written.
 */
function refusedWhileNativeExportRuns(): boolean {
    if (!nativeExportJobActive()) {
        return false
    }
    alertError(language.exportStillRunning)
    return true
}

export function SaveLocalBackup(options: BackupExportOptions = {}): Promise<ExportOutcome>{
    if (refusedWhileNativeExportRuns()) {
        return Promise.resolve({ status: 'declined', cause: 'save-dialog-cancelled' })
    }
    return withBusy('backupSave', (busy) => runExport((session) => writeLocalBackup(session, options), busy, fullBackupCard()))
}

async function writeLocalBackup(session: ExportSession, options: BackupExportOptions): Promise<ExportOutcome>{
    session.progress.phase('collect', language.backupSaveWait)
    // The export notes share the import's measurement hook and ring (`noteImportPhase`), under an `export ` prefix.
    noteImportPhase('export start')
    if (MEASURE) {
        // The counts of the notes below cover this export only.
        takeRangeReadStats()
        takeStore2BatchStats()
        takeExportWriteStats()
        resetNetTickStats()
    }
    clearModuleSnapshotMarks()
    const db = getDatabase()
    // Every module body is read before anything is opened; a module that cannot be read stops the export here.
    const moduleSnapshotAt = beginModuleSnapshotMark()
    const moduleSnapshot = await snapshotModuleList(db)
    if (MEASURE) {
        endModuleSnapshotMark(moduleSnapshotAt, moduleSnapshot.modules?.length ?? 0)
    }
    return await writeLocalBackupWithModules(session, options, db, moduleSnapshot.modules)
}

async function writeLocalBackupWithModules(session: ExportSession, options: BackupExportOptions, db: Database, modules: RisuModule[] | null): Promise<ExportOutcome>{
    // Only a foreign marker in the live list (not a recorded stub) stops the export here,
    // before it reads any unit or opens the file.
    assertNoForeignModuleStubs(db.modules, 'writeLocalBackup')
    // The snapshot keeps a stub only when the page has no residency; such a stub must not reach an encoder even if it has left the live list since.
    assertNoModuleStubs(modules, 'writeLocalBackup snapshot')
    if (!await askLegacyPartialExport(session, language.backupSaveWait)) {
        return { status: 'declined', cause: 'incomplete-data-declined' }
    }
    if (MEASURE) {
        exportResidentsAtStart = residentCharacterCount(db.characters)
    }
    let cold = await collectBackupColdStorage(db, options)
    noteImportPhase(MEASURE ? `export cold collected ${describeReadMeasure()}${describeNetMeasure()}` : 'export cold collected')
    if(!await confirmDuringExport(session, cold.unavailableKeys.length > 0, () => confirmIncompleteColdStorageOperation(db, cold.unavailableKeys, 'backup', cold.collected.owners))){
        return { status: 'declined', cause: 'incomplete-data-declined' }
    }

    const assetMap = new Map<string, { charName: string, assetName: string }>()
    session.describeAsset = (key) => describeBackupAsset(assetMap, key)
    if (db.characters) {
        for (const char of db.characters) {
            if (!char) continue
            const charName = char.name ?? 'Unknown Character'

            if (char.image) assetMap.set(char.image, { charName: charName, assetName: 'Main Image' })
            
            if (char.emotionImages) {
                for (const em of char.emotionImages) {
                    if (em && em[1]) assetMap.set(em[1], { charName: charName, assetName: em[0] })
                }
            }
            if (char.type !== 'group') {
                if (char.additionalAssets) {
                    for (const em of char.additionalAssets) {
                        if (em && em[1]) assetMap.set(em[1], { charName: charName, assetName: em[0] })
                    }
                }
                if (char.vits) {
                    const keys = Object.keys(char.vits.files)
                    for (const key of keys) {
                        const vit = char.vits.files[key]
                        if (vit) assetMap.set(vit, { charName: charName, assetName: key })
                    }
                }
                if (char.ccAssets) {
                    for (const asset of char.ccAssets) {
                        if (asset && asset.uri) assetMap.set(asset.uri, { charName: charName, assetName: asset.name })
                    }
                }
            }
        }
    }
    if (db.userIcon) {
        assetMap.set(db.userIcon, { charName: 'User Settings', assetName: 'User Icon' })
    }
    if (db.customBackground) {
        assetMap.set(db.customBackground, { charName: 'User Settings', assetName: 'Custom Background' })
    }
    const missingAssets: string[] = []

    // The store lists only keys that hold an entry. On the desktop and Android
    // that includes a symbolic link that resolves (a link to a directory is
    // listed too and is reported as missing when its read fails), and never the
    // temp file of an atomic write; a dangling link is not listed. A key that
    // reads as absent or fails to read is reported as missing and the backup goes on.
    const store = await getAppStore()
    // Before the left-out prompt, so no pack file is named in it and none is written; the upstream-oversize prompt filters pack keys itself.
    const fullListing = withoutPackAssets(await listAssetsForBackup(store))
    // On a store2 page the file carries only the assets the written data references; this one filtered listing feeds the
    // JS route, the Node pin route, both size prompts and the native push. A selection that cannot judge keeps every key.
    const early = selectBinAssets({ pageMode: getPageStorageMode().kind, db, modules, stubList: entityStubAssetList(cold.assetLists) })
    let listing = early.mode === 'filter' ? filterAssetListing(fullListing, early.holds) : fullListing
    // Counts and the mode only; a page that is not store2 keeps the plain note.
    noteImportPhase(`export listed, ${fullListing.keys.length} assets${early.mode === 'filter' ? `, selected ${listing.keys.length} referenced` : early.reason === 'page-not-store2' ? '' : `, selected all (${early.reason})`}`)
    if (!await confirmUncheckedSizes(session, listing.sized)) {
        return { status: 'declined', cause: 'oversize-declined' }
    }

    // Before the writer opens, name everything a backup entry cannot hold and ask. Assets are sized only where the
    // sized listing answers (the desktop and Android apps); the units and stub entries are sized from the bytes already in memory. Declining
    // writes nothing. Continuing leaves the items out, and the asset keys and sizes are filtered in one step because the
    // batch reader below finds an asset by its index in the sized list.
    const limitBytes = options.limitBytes ?? UPSTREAM_HARD_LIMIT_BYTES
    const assetTopUp: AssetTopUp = { early, fullListing, limitBytes }
    const oversizeAssets = listing.sized?.filter((item) => item.size >= limitBytes) ?? []
    const oversizePayloads = leaveOutOversizePayloads(cold, limitBytes)
    const leftOut = oversizeNames(assetMap, oversizeAssets, oversizePayloads.items)
    if (!await confirmDuringExport(session, leftOut.length > 0, () => confirmLeaveOut(leftOut))) {
        return { status: 'declined', cause: 'oversize-declined' }
    }
    cold = oversizePayloads.cold
    const coldStoragePayloads = cold.collected
    if (listing.sized !== null && oversizeAssets.length > 0) {
        const sized = listing.sized.filter((item) => item.size < limitBytes)
        listing = { keys: sized.map((item) => item.key), sized }
    }

    // Everything the 4 GiB prompt did not remove but an upstream Node server cannot restore (over 100 MiB) is named in
    // a second prompt before the writer opens; confirming keeps it in the file, declining writes nothing.
    const upstreamOversize = await upstreamOversizeNames(session, store, listing, early.mode === 'filter' ? listing.keys : null, assetMap)
    if (!await confirmUpstreamOversize(session, upstreamOversize)) {
        return { status: 'declined', cause: 'oversize-declined' }
    }

    // A `.bin` has no place for chat alternatives; name the chats whose alternatives become extra chats or are left out
    // before the writer opens.
    const forkOnlyLabels = exportForkOnlyLabels(db, cold)
    // The other fork-only data (interrupted-reply notes, memory coverage pointers, task presets, theme packs, usage
    // statistics) has no place in a `.bin` either; it is named in the same consent before the writer opens.
    // The wrapped connection keys are read here, before the fork-only and key prompts, so no wait sits between the last
    // prompt and the writer and the writer never needs a vault call; the key confirm follows the fork-only consent.
    const keySnapshot = await binKeySnapshot(db)
    // The intake pass and its wait come before every prompt of this export that follows, so none sits between the last prompt and the writer.
    const scheduledReplies = await scheduledRepliesLeftOut(session)
    session.cancel.throwIfCancelled()
    if (!await confirmForkOnlyLeaveOut(session, options, db, forkOnlyLabels)) {
        return { status: 'declined', cause: 'incomplete-data-declined' }
    }
    if (!await confirmOmitConnectionKeys(session, keySnapshot)) {
        return { status: 'declined', cause: 'incomplete-data-declined' }
    }
    if (!await confirmScheduledReplies(session, scheduledReplies)) {
        return { status: 'declined', cause: 'incomplete-data-declined' }
    }
    reportWriterStepWeb(session)

    session.cancel.throwIfCancelled()
    // Read once per export, after the last prompt: the gesture step and the writer open both follow this answer.
    const serverExport = await pageServerExportAvailable()
    session.cancel.throwIfCancelled()
    await ensureGestureForWriter(session, !serverExport && webWriterNeedsGesture())
    const writer = new LocalWriter()
    session.writer = writer
    const r = await openWriterOutsideBusy(session, () => writer.init(undefined, undefined, localBackupFileName(new Date()), session.cancel, serverExport ? serverExportOpener(session) : undefined))
    // A cancel that came while the writer opened has already aborted it; nothing else of the export may run.
    session.cancel.throwIfCancelled()
    if(!r){
        // A dismissed save dialog is the person's decline, not a failure: the export's own wait comes off the screen and
        // nothing is reported, as for a `.rtb`.
        session.progress.dismissed()
        return { status: 'declined', cause: 'save-dialog-cancelled' }
    }
    noteImportPhase('export writer opened')
    // Read once per export: the knob's switches follow the same answer.
    const nativeKnob = readNativeExportKnob()
    if (nativeExportEligible(serverExport) && writer.writer instanceof TauriWriter) {
        const native = await writeNativeBackup(session, writer, writer.writer, { db, modules, cold, listing, assetTopUp, leftOut, assetMap, forkOnlyLabels, keySnapshot, store }, nativeKnob)
        if (native !== null) {
            return native
        }
    }
    session.progress.phase('assets', null)

    const assetKeys = listing.keys
    // Where the listing is sized (the desktop and Android apps) the assets are read ahead of the writer in batches, and
    // any asset a batch did not deliver whole (or every asset, when there is no batch) is written from the ranged
    // reader. Every exit of the loop below, thrown or not, waits for the reads still outstanding.
    let numberArrayReplies = 0
    const noteReply = MEASURE ? (asNumberArray: boolean) => { if (asNumberArray) numberArrayReplies += 1 } : undefined
    const assetReader = listing.sized
        ? new ExportAssetReader(
            { readBatch: (keys) => readAssetBatch(keys, noteReply) },
            listing.sized,
            assetBatchWriteMode() === 'b64' ? ANDROID_EXPORT_READER_LIMITS : {},
        )
        : null
    const tauriSource = await exportTauriPieceSource()
    const streamAssets = tauriSource !== null
    const nodeSource = streamAssets ? null : await nodeAssetPieceSource()
    let batchedAssets = 0
    let fallbackAssets = 0
    // One asset entry: the bytes a batch delivered, else the route this export's reader takes (the server splice, the
    // streamed ranged reader, or the page's whole read). The late top-up passes no batch result, so a key it writes is
    // never read by index.
    const writeAssetEntry = async (key: string, taken: ExportAssetTake | null): Promise<'written' | 'missing'> => {
        const serverRoute = serverExport && writer.splices ? serverAssetRoute(key) : 'page'
        if (taken?.kind === 'bytes') {
            await writer.writeBackup(key, taken.bytes)
            return 'written'
        }
        if (taken?.kind === 'missing' || serverRoute === 'missing') {
            return 'missing'
        }
        if (serverRoute === 'pin') {
            return await writeAssetSpliced(writer, key)
        }
        if (tauriSource !== null || nodeSource !== null) {
            return await writeAssetStreamed(writer, key, tauriSource ?? nodeSource!)
        }
        let data: Uint8Array | null = null
        try {
            data = (await store.read(key)).bytes
        } catch (e) {
            console.error(e)
        }
        if (!data) {
            return 'missing'
        }
        await writer.writeBackup(key, data)
        return 'written'
    }
    try {
        for(let i=0;i<assetKeys.length;i++){
            const key = assetKeys[i]
            let message = language.backupSaveProgress(i + 1, assetKeys.length)
            if (missingAssets.length > 0) {
                const skippedItems = missingAssets.map(key => {
                    const assetInfo = assetMap.get(key);
                    return assetInfo ? language.backupSaveSkippedAsset(assetInfo.assetName, assetInfo.charName) : `'${key}'`;
                }).join(', ');
                message += `\n${language.backupSaveSkipping(skippedItems)}`;
            }
            session.cancel.throwIfCancelled()
            session.progress.count('assets', i, assetKeys.length, message)

            const taken = assetReader ? await assetReader.take(i) : null
            if (taken?.kind !== 'bytes' && taken?.kind !== 'missing') {
                fallbackAssets += 1
            }
            if (taken?.kind === 'bytes') {
                batchedAssets += 1
            }
            const outcome = await writeAssetEntry(key, taken)
            if (outcome === 'missing') {
                missingAssets.push(key)
            }
            if ((i + 1) % IMPORT_COPY_PHASE_EVERY === 0) {
                noteImportPhase(`export assets ${i + 1} of ${assetKeys.length}`)
            }
        }
    } finally {
        await assetReader?.close()
    }
    // Counts: keys a batch delivered, keys that went to the per-entry reader (a key it then failed to read is also
    // missing), keys reported missing, and batch replies that came as a number array.
    noteImportPhase(`export assets done, batched=${batchedAssets} fallback=${fallbackAssets} missing=${missingAssets.length} numberArrayReplies=${numberArrayReplies}`)
    session.progress.count('assets', assetKeys.length, assetKeys.length, null)

    // Inlays follow the assets and stay ahead of the database, which is last.
    const inlayResult = await writeInlaysToBackup(writer, store, {
        streaming: streamAssets,
        // Inlays are held one part at a time (up to 64 MiB); the piece size only bounds each read reply.
        pieceBytes: tauriSource === ANDROID_PIECE_SOURCE ? ANDROID_EXPORT_PIECE_BYTES : undefined,
        openPieces: nodeSource?.open,
        onProgress: (done, total) => session.progress.count('inlays', done - 1, total, language.backupSaveInlays(done, total)),
    })
    session.cancel.throwIfCancelled()
    noteImportPhase('export inlays done')

    for(let i=0;i<coldStoragePayloads.payloads.length;i++){
        const payload = coldStoragePayloads.payloads[i]
        let message = language.backupSaveColdData(i + 1, coldStoragePayloads.payloads.length)
        session.progress.count('cold', i, coldStoragePayloads.payloads.length, message)
        await writer.writeBackup(payload.backupName, payload.encoded)
    }
    noteImportPhase('export cold payloads done')

    if (MEASURE) {
        // The write counts of the notes below start here, so they hold the stub, late and database writes only.
        takeExportWriteStats()
    }
    const { dbData, late, repairNotice, stubPayloads, lateAlternatives, lateForkChatData, lateConnectionKeys, lateAssets } = await encodeDatabaseWithLateColdStorage(db, cold, modules, forkOnlyConfirmKeys(forkOnlyLabels), exportKeyReader(keySnapshot), session.cancel, () => session.progress.count('cold', coldStoragePayloads.payloads.length, coldStoragePayloads.payloads.length, language.backupSaveDatabase), assetTopUp)
    session.cancel.throwIfCancelled()
    noteImportPhase('export database encoded')
    // Keys the encoded data references that the early selection dropped: written before the stub payloads and the database,
    // by key (never by the batch reader's index). A late key at or over the limit is only reported.
    if (lateAssets.lateKeys.length > 0) {
        session.progress.phase('assets', null)
        for (let j = 0; j < lateAssets.lateKeys.length; j++) {
            session.cancel.throwIfCancelled()
            session.progress.count('assets', j, lateAssets.lateKeys.length, language.backupSaveProgress(j + 1, lateAssets.lateKeys.length))
            if (await writeAssetEntry(lateAssets.lateKeys[j], null) === 'missing') {
                missingAssets.push(lateAssets.lateKeys[j])
            }
        }
        session.progress.count('assets', lateAssets.lateKeys.length, lateAssets.lateKeys.length, null)
    }
    missingAssets.push(...lateAssets.lateTooLarge)
    await writeStubPayloadsAndRelease(writer, cold, stubPayloads, (done, total) => language.backupSaveColdData(done, total), (done, total, text) => session.progress.count('cold', done, total, text))
    for(let i=0;i<late.payloads.length;i++){
        const payload = late.payloads[i]
        session.progress.count('cold', i, late.payloads.length, language.backupSaveColdData(i + 1, late.payloads.length))
        await writer.writeBackup(payload.backupName, payload.encoded)
    }
    noteImportPhase(MEASURE ? `export stub and late payloads done ${describeWriteMeasure()}` : 'export stub and late payloads done')

    session.progress.phase('database', language.backupSaveDatabase)

    await writeDatabaseEntry(writer, dbData)
    noteImportPhase(MEASURE ? `export database written ${describeWriteMeasure()}` : 'export database written')
    session.progress.phase('finish', null)
    await writer.close()
    noteImportPhase(MEASURE ? `export closed ${describeWriteMeasure()}${describeNetMeasure()}` : 'export closed')

    return reportBackupSaved(session, { missingAssets, assetMap, late, inlayResult, unavailableKeys: cold.unavailableKeys, leftOut, repairNotice, lateAlternatives, lateForkChatData, lateConnectionKeys, snapshotNote: false })
}

/** What a finished full `.bin` export says about what it left out; both routes report through `reportBackupSaved`. */
interface BackupSavedReport {
    missingAssets: readonly string[]
    assetMap: ReadonlyMap<string, { charName: string, assetName: string }>
    late: EncodedBackupDatabase['late']
    inlayResult: Awaited<ReturnType<typeof writeInlaysToBackup>>
    unavailableKeys: readonly string[]
    leftOut: string[]
    repairNotice: EncodedBackupDatabase['repairNotice']
    lateAlternatives: EncodedBackupDatabase['lateAlternatives']
    lateForkChatData: EncodedBackupDatabase['lateForkChatData']
    lateConnectionKeys: EncodedBackupDatabase['lateConnectionKeys']
    /** The native route's export is the data at its start: the file says so, in the notice or the done summary. */
    snapshotNote: boolean
}

type EncodedBackupDatabase = Awaited<ReturnType<typeof encodeDatabaseWithLateColdStorage>>

/** Posts the end of a finished full `.bin` export: a notice that lists what was left out, or the plain saved summary. */
function reportBackupSaved(session: ExportSession, report: BackupSavedReport): ExportOutcome {
    const { missingAssets, assetMap, late, inlayResult, unavailableKeys, leftOut, repairNotice, lateAlternatives, lateForkChatData, lateConnectionKeys, snapshotNote } = report
    const lateColdStorageReport = describeLateColdStorageKeys(late)
    const leftOutInlayNames = inlayResult.leftOut.map((left) => left.id)
    const omitted: ExportOmitted = {
        assets: [...missingAssets],
        oversize: [...leftOut],
        units: [...new Set([...unavailableKeys, ...late.missingKeys, ...late.invalidKeys])],
        inlays: [...inlayResult.leftOut],
        oldStoreUnlisted: inlayResult.oldStoreUnlisted,
        repaired: repairNotice,
    }
    if (missingAssets.length > 0 || lateColdStorageReport || leftOutInlayNames.length > 0 || inlayResult.oldStoreUnlisted || repairNotice || leftOut.length > 0 || lateAlternatives.length > 0 || lateForkChatData.length > 0 || lateConnectionKeys.length > 0) {
        let message = backupNoticeHeader('full', missingAssets.length > 0
            ? 'missing'
            : (lateColdStorageReport || leftOutInlayNames.length > 0 || inlayResult.oldStoreUnlisted || leftOut.length > 0)
                ? 'leftOut'
                : 'none')
        for (const key of missingAssets) {
            const assetInfo = assetMap.get(key)
            if (assetInfo) {
                message += `* **${assetInfo.assetName}** (from *${assetInfo.charName}*)  \n  *File: ${key}*\n`
            } else {
                message += `* **Unknown Asset**  \n  *File: ${key}*\n`
            }
        }
        if (missingAssets.length > 0 && lateColdStorageReport) {
            message += '\n'
        }
        message += lateColdStorageReport
        if (leftOutInlayNames.length > 0) {
            if (missingAssets.length > 0 || lateColdStorageReport) {
                message += '\n\n'
            }
            message += language.backupInlaysLeftOut(leftOutInlayNames.length, shownSkippedNames(leftOutInlayNames))
        }
        if (inlayResult.oldStoreUnlisted) {
            if (missingAssets.length > 0 || lateColdStorageReport || leftOutInlayNames.length > 0) {
                message += '\n\n'
            }
            message += language.backupInlaysOldStoreUnlisted
        }
        if (repairNotice) {
            message += (message.endsWith('\n') ? '\n' : '\n\n') + repairNotice
        }
        if (leftOut.length > 0) {
            message += (message.endsWith('\n') ? '\n' : '\n\n') + language.backupOversizeLeftOut(leftOut)
        }
        if (lateAlternatives.length > 0) {
            message += (message.endsWith('\n') ? '\n' : '\n\n') + language.backupAlternativesLeftOut(lateAlternatives.length, shownPromptNames(lateAlternatives))
        }
        if (lateForkChatData.length > 0) {
            message += (message.endsWith('\n') ? '\n' : '\n\n') + language.backupForkChatDataLeftOut(lateForkChatData.length, shownPromptNames(lateForkChatData))
        }
        if (lateConnectionKeys.length > 0) {
            message += (message.endsWith('\n') ? '\n' : '\n\n') + exportKeysLateText(lateConnectionKeys)
        }
        if (snapshotNote) {
            message += (message.endsWith('\n') ? '\n' : '\n\n') + language.backupSnapshotNote
        }
        session.progress.notice('markdown', message)
        return { status: 'saved', notices: [message], omitted, inlays: inlayResult }
    }
    session.progress.done(snapshotNote ? [downloadNotice(language.rtbExportSaved), language.backupSnapshotNote] : [downloadNotice(language.rtbExportSaved)])
    return { status: 'saved', notices: [], omitted, inlays: inlayResult }
}

/**
 * Saves a partial local backup with only critical assets.
 * 
 * Differences from SaveLocalBackup:
 * - Only includes profile images for characters/groups (excludes emotion images, additional assets, VITS files, CC assets)
 * - Additionally includes: persona icons, folder images, bot preset images
 * - Processes only assets in assetMap (selective) instead of every file in the assets folder
 * - Faster and more efficient for quick backups
 * - Ideal for backing up core visual identity without bulk data
 */
export async function SavePartialLocalBackup(options: BackupExportOptions = {}, entry: { assetsExplained?: boolean } = {}): Promise<ExportOutcome>{
    if (refusedWhileNativeExportRuns()) {
        return { status: 'declined', cause: 'save-dialog-cancelled' }
    }
    // A caller that already told the person what a partial backup leaves out (the Data page chooser) skips the two
    // explanations; every other caller keeps both.
    if (entry.assetsExplained !== true) {
        // First confirmation: Explain the difference from regular backup
        const firstConfirm = await alertConfirm(language.partialBackupFirstConfirm)

        if (!firstConfirm) {
            return { status: 'declined', cause: 'partial-explanation-declined' }
        }

        // Second confirmation: Final warning about not saving assets
        const secondConfirm = await alertConfirm(language.partialBackupSecondConfirm)

        if (!secondConfirm) {
            return { status: 'declined', cause: 'partial-explanation-declined' }
        }
    }

    return withBusy('backupSave', (busy) => runExport((session) => writePartialLocalBackup(session, options), busy, partialBackupCard()))
}

/**
 * The export a parked Node page offers before it reloads: the partial-backup shape (the database, the characters and
 * the profile images, no other assets and no inlays) without the two explanatory confirms, because the person already
 * chose this export. It holds the same busy entry as the other exports. It does not pin this tab's unit references: a
 * unit that is gone surfaces through the incomplete-data prompt, and declining it returns `declined`.
 */
export function exportThisTabBackup(options: BackupExportOptions = {}): Promise<ExportOutcome>{
    if (refusedWhileNativeExportRuns()) {
        return Promise.resolve({ status: 'declined', cause: 'save-dialog-cancelled' })
    }
    return withBusy('backupSave', (busy) => runExport((session) => writePartialLocalBackup(session, options), busy))
}

async function writePartialLocalBackup(session: ExportSession, options: BackupExportOptions): Promise<ExportOutcome>{
    session.progress.phase('collect', language.backupSavePartialWait)
    clearModuleSnapshotMarks()
    const db = getDatabase()
    const moduleSnapshot = await snapshotModuleList(db)
    return await writePartialLocalBackupWithModules(session, options, db, moduleSnapshot.modules)
}

async function writePartialLocalBackupWithModules(session: ExportSession, options: BackupExportOptions, db: Database, modules: RisuModule[] | null): Promise<ExportOutcome>{
    // Same invariant as writeLocalBackup: only a foreign marker left in the live list stops the export here, before any read or file.
    assertNoForeignModuleStubs(db.modules, 'writePartialLocalBackup')
    assertNoModuleStubs(modules, 'writePartialLocalBackup snapshot')
    if (!await askLegacyPartialExport(session, language.backupSavePartialWait)) {
        return { status: 'declined', cause: 'incomplete-data-declined' }
    }
    const collected = await collectBackupColdStorage(db, options)
    if(!await confirmDuringExport(session, collected.unavailableKeys.length > 0, () => confirmIncompleteColdStorageOperation(db, collected.unavailableKeys, 'backup', collected.collected.owners))){
        return { status: 'declined', cause: 'incomplete-data-declined' }
    }

    // Before the writer opens, name the units and stub entries a backup entry cannot hold and ask. The partial backup's
    // 4 GiB check lists no asset sizes (the 100 MiB check below judges the profile images), so an asset of 4 GiB or more still fails the export when it is reached, as before.
    const oversizePayloads = leaveOutOversizePayloads(collected, options.limitBytes ?? UPSTREAM_HARD_LIMIT_BYTES)
    const leftOut = oversizeNames(new Map(), [], oversizePayloads.items)
    if (!await confirmDuringExport(session, leftOut.length > 0, () => confirmLeaveOut(leftOut))) {
        return { status: 'declined', cause: 'oversize-declined' }
    }
    const cold = oversizePayloads.cold
    const coldStoragePayloads = cold.collected

    const assetMap = new Map<string, { charName: string, assetName: string }>()
    session.describeAsset = (key) => describeBackupAsset(assetMap, key)

    // Only collect main profile images for both characters and groups
    if (db.characters) {
        for (const char of db.characters) {
            if (!char) continue
            const charName = char.name ?? 'Unknown Character'
            
            // Save the main profile image (supports both character and group types)
            // Note: emotionImages are intentionally excluded from partial backup
            if (char.image) {
                assetMap.set(char.image, { charName: charName, assetName: 'Profile Image' })
            }
        }
    }
    
    // User icon
    if (db.userIcon) {
        assetMap.set(db.userIcon, { charName: 'User Settings', assetName: 'User Icon' })
    }
    
    // Persona icons
    if (db.personas) {
        for (const persona of db.personas) {
            if (persona && persona.icon) {
                assetMap.set(persona.icon, { charName: 'Persona', assetName: `${persona.name} Icon` })
            }
        }
    }
    
    // Custom background
    if (db.customBackground) {
        assetMap.set(db.customBackground, { charName: 'User Settings', assetName: 'Custom Background' })
    }
    
    // Folder images in characterOrder
    if (db.characterOrder) {
        for (const item of db.characterOrder) {
            if (typeof item !== 'string' && item.img) {
                assetMap.set(item.img, { charName: 'Folder', assetName: `${item.name} Folder Image` })
            }
            if (typeof item !== 'string' && item.imgFile) {
                assetMap.set(item.imgFile, { charName: 'Folder', assetName: `${item.name} Folder Image File` })
            }
        }
    }
    
    // Bot preset images
    if (db.botPresets) {
        for (const preset of db.botPresets) {
            if (preset && preset.image) {
                assetMap.set(preset.image, { charName: 'Preset', assetName: `${preset.name} Preset Image` })
            }
        }
    }

    // Library thumbnails of the per-character meta, after every other source: a thumbnail a character also uses as its
    // profile image keeps that label. A path of a value this build cannot read is listed too, under a generic name.
    const metaRead = readCharMeta(db.risutaniumCharMeta)
    collectCharMetaAssetRefs(db.risutaniumCharMeta, (path) => {
        if (assetMap.has(path)) {
            return
        }
        const entry = metaRead.kind === 'readable' ? metaRead.value.entries.find((candidate) => candidate.thumb === path) : undefined
        const slot = entry ? db.characters?.find((candidate) => candidate && carriedCharId(Reflect.get(candidate, 'chaId')) === entry.chaId) : undefined
        assetMap.set(path, { charName: slot ? (slot.name ?? 'Unknown Character') : 'Character', assetName: 'Library Thumbnail' })
    })

    const missingAssets: string[] = []

    const store = await getAppStore()
    const assetKeys = Array.from(assetMap.keys())

    // The profile images named above are judged by key from the same sources as a full backup; a partial backup writes
    // no inlays. The prompt comes before the writer opens, as in a full backup.
    const sized = await sizedListingOrNull()
    if (!await confirmUncheckedSizes(session, sized)) {
        return { status: 'declined', cause: 'oversize-declined' }
    }
    const upstreamOversize = await upstreamOversizeNames(session, store, { keys: [], sized }, assetKeys, assetMap)
    if (!await confirmUpstreamOversize(session, upstreamOversize)) {
        return { status: 'declined', cause: 'oversize-declined' }
    }

    // A `.bin` has no place for chat alternatives; name the chats whose alternatives become extra chats or are left out
    // before the writer opens.
    const forkOnlyLabels = exportForkOnlyLabels(db, cold)
    const keySnapshot = await binKeySnapshot(db)
    // The intake pass and its wait come before every prompt of this export that follows, so none sits between the last prompt and the writer.
    const scheduledReplies = await scheduledRepliesLeftOut(session)
    session.cancel.throwIfCancelled()
    if (!await confirmForkOnlyLeaveOut(session, options, db, forkOnlyLabels)) {
        return { status: 'declined', cause: 'incomplete-data-declined' }
    }
    if (!await confirmOmitConnectionKeys(session, keySnapshot)) {
        return { status: 'declined', cause: 'incomplete-data-declined' }
    }
    if (!await confirmScheduledReplies(session, scheduledReplies)) {
        return { status: 'declined', cause: 'incomplete-data-declined' }
    }
    reportWriterStepWeb(session)

    session.cancel.throwIfCancelled()
    // Read once per export, after the last prompt: the gesture step and the writer open both follow this answer.
    const serverExport = await pageServerExportAvailable()
    session.cancel.throwIfCancelled()
    await ensureGestureForWriter(session, !serverExport && webWriterNeedsGesture())
    const writer = new LocalWriter()
    session.writer = writer
    // Computed once: the name reported in the outcome is the one the writer was asked for, also across midnight.
    const suggestedName = localBackupFileName(new Date(), true)
    const r = await openWriterOutsideBusy(session, () => writer.init(undefined, undefined, suggestedName, session.cancel, serverExport ? serverExportOpener(session) : undefined))
    // A cancel that came while the writer opened has already aborted it; nothing else of the export may run.
    session.cancel.throwIfCancelled()
    if(!r){
        // A dismissed save dialog is the person's decline, not a failure: the export's own wait comes off the screen and
        // nothing is reported, as for a `.rtb`.
        session.progress.dismissed()
        return { status: 'declined', cause: 'save-dialog-cancelled' }
    }
    session.progress.phase('assets', null)

    const tauriSource = await exportTauriPieceSource()
    const streamAssets = tauriSource !== null
    const nodeSource = streamAssets ? null : await nodeAssetPieceSource()

    for(let i=0;i<assetKeys.length;i++){
        const key = assetKeys[i]
        let message = language.backupSavePartialProgress(i + 1, assetKeys.length)
        if (missingAssets.length > 0) {
            const skippedItems = missingAssets.map(key => {
                const assetInfo = assetMap.get(key);
                return assetInfo ? language.backupSaveSkippedAsset(assetInfo.assetName, assetInfo.charName) : `'${key}'`;
            }).join(', ');
            message += `\n${language.backupSaveSkipping(skippedItems)}`;
        }
        session.cancel.throwIfCancelled()
        session.progress.count('assets', i, assetKeys.length, message)

        // A referenced key outside assets/ is not an asset of this store.
        if(!key || !key.startsWith('assets/')){
            continue
        }

        // A referenced asset that is absent is reported as missing and the
        // backup goes on. On the Node store a first range that fails again
        // after one re-send fails the export instead; elsewhere an unreadable
        // asset is also reported as missing.
        const serverRoute = serverExport && writer.splices ? serverAssetRoute(key) : 'page'
        if (serverRoute === 'missing') {
            missingAssets.push(key)
            continue
        }
        if (serverRoute === 'pin') {
            if (await writeAssetSpliced(writer, key) === 'missing') {
                missingAssets.push(key)
            }
            continue
        }
        if (tauriSource !== null || nodeSource !== null) {
            if (await writeAssetStreamed(writer, key, tauriSource ?? nodeSource!) === 'missing') {
                missingAssets.push(key)
            }
            continue
        }
        let data: Uint8Array | null = null
        try {
            data = (await store.read(key)).bytes
        } catch (e) {
            console.error(e)
        }
        if (data) {
            await writer.writeBackup(key, data)
        } else {
            missingAssets.push(key)
        }
    }
    session.progress.count('assets', assetKeys.length, assetKeys.length, null)

    for(let i=0;i<coldStoragePayloads.payloads.length;i++){
        const payload = coldStoragePayloads.payloads[i]
        let message = language.backupSavePartialColdData(i + 1, coldStoragePayloads.payloads.length)
        session.progress.count('cold', i, coldStoragePayloads.payloads.length, message)
        await writer.writeBackup(payload.backupName, payload.encoded)
    }

    const { dbData, late, repairNotice, stubPayloads, lateAlternatives, lateForkChatData, lateConnectionKeys } = await encodeDatabaseWithLateColdStorage(db, cold, modules, forkOnlyConfirmKeys(forkOnlyLabels), exportKeyReader(keySnapshot), session.cancel, () => session.progress.count('cold', coldStoragePayloads.payloads.length, coldStoragePayloads.payloads.length, language.backupSavePartialDatabase))
    session.cancel.throwIfCancelled()
    await writeStubPayloadsAndRelease(writer, cold, stubPayloads, (done, total) => language.backupSavePartialColdData(done, total), (done, total, text) => session.progress.count('cold', done, total, text))
    for(let i=0;i<late.payloads.length;i++){
        const payload = late.payloads[i]
        session.progress.count('cold', i, late.payloads.length, language.backupSavePartialColdData(i + 1, late.payloads.length))
        await writer.writeBackup(payload.backupName, payload.encoded)
    }

    session.progress.phase('database', language.backupSavePartialDatabase)

    await writeDatabaseEntry(writer, dbData)
    session.progress.phase('finish', null)
    await writer.close()

    const lateColdStorageReport = describeLateColdStorageKeys(late)
    // The partial export writes no inlays, so it has none to list as left out.
    const omitted: ExportOmitted = {
        assets: [...missingAssets],
        oversize: [...leftOut],
        units: [...new Set([...cold.unavailableKeys, ...late.missingKeys, ...late.invalidKeys])],
        inlays: [],
        oldStoreUnlisted: false,
        repaired: repairNotice,
    }
    if (missingAssets.length > 0 || lateColdStorageReport || repairNotice || leftOut.length > 0 || lateAlternatives.length > 0 || lateForkChatData.length > 0 || lateConnectionKeys.length > 0) {
        let message = backupNoticeHeader('partial', missingAssets.length > 0
            ? 'missing'
            : (lateColdStorageReport || leftOut.length > 0)
                ? 'leftOut'
                : 'none')
        for (const key of missingAssets) {
            const assetInfo = assetMap.get(key)
            if (assetInfo) {
                message += `* **${assetInfo.assetName}** (from *${assetInfo.charName}*)  \n  *File: ${key}*\n`
            } else {
                message += `* **Unknown Asset**  \n  *File: ${key}*\n`
            }
        }
        if (missingAssets.length > 0 && lateColdStorageReport) {
            message += '\n'
        }
        message += lateColdStorageReport
        if (repairNotice) {
            message += `\n\n${repairNotice}`
        }
        if (leftOut.length > 0) {
            message += `\n\n${language.backupOversizeLeftOut(leftOut)}`
        }
        if (lateAlternatives.length > 0) {
            message += `\n\n${language.backupAlternativesLeftOut(lateAlternatives.length, shownPromptNames(lateAlternatives))}`
        }
        if (lateForkChatData.length > 0) {
            message += `\n\n${language.backupForkChatDataLeftOut(lateForkChatData.length, shownPromptNames(lateForkChatData))}`
        }
        if (lateConnectionKeys.length > 0) {
            message += `\n\n${exportKeysLateText(lateConnectionKeys)}`
        }
        message += `\n\n${language.partialBackupInlaysNotIncluded}`
        session.progress.notice('markdown', message)
        return { status: 'saved', notices: [message], omitted, inlays: null, suggestedName }
    }
    session.progress.done([downloadNotice(language.rtbExportSaved), language.partialBackupInlaysNotIncluded])
    return { status: 'saved', notices: [], omitted, inlays: null, suggestedName }
}

/** Re-exported so every existing importer keeps working; the constant and its rationale live in `restoreLock.ts`. */
export { RESTORE_EXCLUSIVE_LOCK_TIMEOUT_MS };

/** How many skipped asset names, and how many characters of each, the restore notice lists. */
const SKIPPED_ASSET_NAMES_SHOWN = 20;
const SKIPPED_ASSET_NAME_CHARS_SHOWN = 100;

/** The restore pass yields to the event loop once this much time has passed since its last yield. */
const RESTORE_YIELD_INTERVAL_MS = 50;

/** Entry names longer than this can be neither `database.risudat` nor a cold-storage unit, so the oversized-asset scan reads no more of them. */
const OVERSIZED_NAME_READ_BYTES = BACKUP_NAME_PREFIX_BYTES;

/** The bytes of the longest entry header whose name is the encryption marker: both length fields and the marker name with a byte-order mark. */
const MARKER_HEADER_BYTES = 4 + MAX_MARKER_NAME_BYTES + 4;

/** `bytes` itself when it is a whole buffer of its own, else a copy of it: what outlives a copy-pass iteration must not be a view into the window that held it. */
function ownedBytes(bytes: Uint8Array): Uint8Array {
    return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice();
}

/** Why a restore left an asset out: the store cannot hold its name, or the Node server cannot take a body that large. */
type SkippedAssetReason = 'invalidName' | 'tooLarge';
interface SkippedAsset { name: string; reason: SkippedAssetReason }

type IndexedEntryCheck =
    | { kind: 'ok'; header: BackupEntryHeader }
    | { kind: 'marker' }
    | { kind: 'changed' };

/**
 * Parses the bytes read for one indexed entry. A complete name that decodes to
 * the marker counts as the marker whether or not its data-length field or
 * body is present (the binding rule in backupContainer.ts), and is decided
 * before any comparison with the index. Otherwise the header must carry the
 * very lengths the walk indexed and `bytes` must be exactly `expectedLength`
 * long, or the file is not what the walk saw.
 */
function checkIndexedEntry(bytes: Uint8Array, entry: BackupIndexEntry, expectedLength: number): IndexedEntryCheck {
    const result = parseBackupEntryHeader(bytes);
    if (result.status !== 'ok') {
        if (result.stage === 'dataLength' && !result.nameSkipped
                && decodeEntryName(bytes, result.nameLength) === BACKUP_ENCRYPTION_MARKER_NAME) {
            return { kind: 'marker' };
        }
        return { kind: 'changed' };
    }
    const header = result.header;
    if (header.name === BACKUP_ENCRYPTION_MARKER_NAME) {
        return { kind: 'marker' };
    }
    if (header.nameLength !== entry.nameLength
            || header.dataLength !== entry.dataLength
            || header.headerLength !== entry.headerLength
            || bytes.length !== expectedLength) {
        return { kind: 'changed' };
    }
    return { kind: 'ok', header };
}

/**
 * The asset entries whose body is over what the Node server takes in one
 * request, with their names. Judged from the walk's index alone: a cold-storage
 * unit is stored compressed, so its length in the backup says nothing about
 * what is written, and the database is not an asset. An inlay part is not an
 * asset either: it is judged by `listOversizedInlays`. A theme pack's file is
 * not restored from a backup at all, so it is not listed. The walk kept the name
 * (its first `OVERSIZED_NAME_READ_BYTES` bytes for a longer one) of every
 * entry over `assetLimit` when it was asked to.
 */
function listOversizedAssets(entries: readonly BackupIndexEntry[], names: ReadonlyMap<number, string>, assetLimit: number): { entry: BackupIndexEntry; name: string }[] {
    const found: { entry: BackupIndexEntry; name: string }[] = [];
    for (const entry of entries) {
        if (entry.dataLength <= assetLimit) {
            continue;
        }
        const name = names.get(entry.headerOffset);
        if (name === undefined) {
            throw new Error(`The walk kept no name for the oversized entry at ${entry.headerOffset}.`);
        }
        // A pack or skill library file is never restored from a `.bin`, so an oversized one is not asked about either. Only a
        // whole name is judged: a name longer than the walk's bound is held as its prefix, and a prefix can look like a pack
        // name while the full name is an ordinary asset that the Node server cannot take.
        if (entry.nameLength <= OVERSIZED_NAME_READ_BYTES && (name === 'database.risudat' || getColdStorageBackupKey(name) || parseInlayEntryName(name) !== null || isPackAssetName(name) || isLibraryAssetName(name))) {
            continue;
        }
        found.push({ entry, name });
    }
    return found;
}

export function shownSkippedNames(names: readonly string[]): string[] {
    return names.slice(0, SKIPPED_ASSET_NAMES_SHOWN).map((name) => name.length > SKIPPED_ASSET_NAME_CHARS_SHOWN ? name.slice(0, SKIPPED_ASSET_NAME_CHARS_SHOWN) + '...' : name);
}

/**
 * What the restore of a `.bin` on a store2 page carries from its checks to its commit: the page's committer and
 * backend, where the cold-storage entries sit in the file, the database entry (read from the file and decoded again at
 * the commit, which may throw `BinFileChangedError`; no bytes or tree of it are kept here), and the guard that asks
 * about unsaved edits once.
 */
interface Store2BinImport {
    /** The page's committer and backend; null on a boot import, whose installer is `boot`. */
    target: Store2ImportTarget | null;
    boot: BootImportTarget | null;
    index: ColdEntryIndex;
    entry: BackupIndexEntry;
    guard: UnsavedGuard;
}

/**
 * The notices for the inlays left out as too large, one per distinct limit that applied (an Android video has a
 * smaller bound than other inlays), each printing the limit that was used.
 */
export function tooLargeInlayNotices(skippedInlays: readonly InlaySkipped[]): string[] {
    const byLimit = new Map<number, string[]>();
    for (const skipped of skippedInlays) {
        if (skipped.reason !== 'tooLarge') {
            continue;
        }
        const limit = skipped.limit ?? inlayAttachmentLimit();
        byLimit.set(limit, [...(byLimit.get(limit) ?? []), skipped.label]);
    }
    return Array.from(byLimit, ([limit, names]) => language.restoreInlaysTooLarge(names.length, shownSkippedNames(names), limit));
}

/** The notices of what a store2 import left out, in the order the block-era restore shows them; each is awaited before the reload takes the page away. */
export function skippedNoticesOf(skippedAssets: readonly SkippedAsset[], skippedInlays: readonly InlaySkipped[], assetLimit: number | null): string[] {
    const notices: string[] = [];
    const invalidNames = skippedAssets.filter((skipped) => skipped.reason === 'invalidName').map((skipped) => skipped.name);
    const tooLargeNames = skippedAssets.filter((skipped) => skipped.reason === 'tooLarge').map((skipped) => skipped.name);
    if (invalidNames.length > 0) {
        notices.push(language.restoreAssetsSkipped(invalidNames.length, shownSkippedNames(invalidNames)));
    }
    if (tooLargeNames.length > 0 && assetLimit !== null) {
        notices.push(language.restoreAssetsSkippedTooLarge(tooLargeNames.length, shownSkippedNames(tooLargeNames), assetLimit));
    }
    const inlayNames = (reason: InlaySkipped['reason']) => skippedInlays.filter((skipped) => skipped.reason === reason).map((skipped) => skipped.label);
    const invalidInlays = inlayNames('invalid');
    const notStoredInlays = inlayNames('notStored');
    const deviceFullInlays = inlayNames('deviceFull');
    if (invalidInlays.length > 0) {
        notices.push(language.restoreInlaysInvalid(invalidInlays.length, shownSkippedNames(invalidInlays)));
    }
    if (notStoredInlays.length > 0) {
        notices.push(language.restoreInlaysNotStored(notStoredInlays.length, shownSkippedNames(notStoredInlays)));
    }
    if (deviceFullInlays.length > 0) {
        notices.push(language.restoreInlaysDeviceFull(deviceFullInlays.length, shownSkippedNames(deviceFullInlays)));
    }
    notices.push(...tooLargeInlayNotices(skippedInlays));
    return notices;
}

/** A `.bin` import at start-up: the boot's installer, and the callback that ends the flow with what it came to. */
interface BootBinRun {
    target: BootImportTarget;
    done: (end: BootImportEnd) => void;
}

/** The accept rule of every backup picker: none on Android, whose picker may grey out `.rtb`; the content check makes any file safe. */
export function backupPickerAccept(): string | null {
    return transportKind() === 'android' ? null : '.bin,.rtb,application/vnd.risutanium.rtb';
}

/**
 * The start-up restore of a backup file (`.bin` or `.rtb`, chosen by content) over the boot's installer. Resolves once the
 * flow ends, unless a first-life `.rtb` restore reloads the page. `cancelled` means the profile was not installed and the
 * boot may ask again.
 */
export function loadBackupAtBoot(target: BootImportTarget): Promise<BootImportEnd> {
    return new Promise<BootImportEnd>((resolve) => {
        const cancelled = (): void => resolve({ kind: 'cancelled' });
        if (refuseBackupLoadWhileBusy()) {
            cancelled();
            return;
        }
        try {
            const input = document.createElement('input');
            input.type = 'file';
            const accept = backupPickerAccept();
            if (accept !== null) {
                input.accept = accept;
            }
            // Armed before the click in this same turn and never awaited: the host binds the chooser the click opens to this
            // token, and only this page can take the link it captured. Null off Android and where the host cannot capture;
            // the restore then runs the in-page copy.
            const pickToken = armImportPickToken();
            input.onchange = async () => {
                const file = input.files?.[0];
                input.remove();
                if (file === undefined) {
                    cancelled();
                    return;
                }
                try {
                    const native = pickToken === null ? undefined : await takePickedLink(pickToken);
                    const { routeBootPickedBackup } = await import('./backupRouter');
                    resolve(await routeBootPickedBackup(file, target, {}, native));
                } catch (error) {
                    // Only the router's own load can throw here; nothing was read or written.
                    console.error(error);
                    alertError(language.backupRestoreFailed);
                    cancelled();
                }
            };
            input.addEventListener('cancel', () => {
                input.remove();
                cancelled();
            });
            input.click();
        } catch (error) {
            console.error(error);
            alertError(language.backupRestoreFailed);
            cancelled();
        }
    });
}

/** Today's boot `.bin` flow over a file the router already picked and recognised. Never rejects. */
export function loadPickedBackupAtBoot(file: File, target: BootImportTarget): Promise<BootImportEnd> {
    return new Promise<BootImportEnd>((resolve) => {
        void loadLocalBackupWith({ target, done: resolve }, undefined, undefined, file);
    });
}

/**
 * Whether the page may take another opened file after `restoreOpenedBackup`: `pageEnding` when the restored data landed
 * (whether or not a reload was requested) or the write is unconfirmed, `pageLive` for a decline, a refusal or a failure
 * before anything was installed.
 */
export type OpenedRestoreEnd = 'pageLive' | 'pageEnding';

/**
 * Restores a backup (`.bin` or `.rtb`, chosen by content) another Android app opened, after one confirmation that names
 * the file. Never rejects. Nothing is opened or written until the person has confirmed: a busy app, a read-only page and
 * a decline each end it first. The restore takes its own busy entry, so none is held here, where it would refuse that very
 * restore; the probe reads after the open, inside the run, with no busy entry. The source is closed however this ends,
 * after the restore returned.
 */
export async function restoreOpenedBackup(entry: { name: string, path: string }): Promise<OpenedRestoreEnd> {
    let source: ImportSource | null = null;
    // The run makes a dropped file or a PWA launch refuse while this restore asks, works or ends the page.
    const run = beginRestoreRun();
    let runOutcome: OperationOutcome = 'canceled';
    try {
        if (refuseBackupLoadWhileBusy()) {
            return 'pageLive';
        }
        if (await refuseOnReadOnlyPage()) {
            return 'pageLive';
        }
        if (!await alertConfirm(language.restoreOpenedBackupConfirm(entry.name))) {
            return 'pageLive';
        }
        // A restore must not start while a recorded start-up clean-up still runs; the person may stop waiting.
        const startupCleanup = getStartupCleanup();
        if (startupCleanup) {
            const progress = cardRestoreProgress(restoreCleanupCardDef());
            try {
                await progress.race(startupCleanup);
            } catch (error) {
                if (!(error instanceof ExportCancelledError)) {
                    progress.leave();
                    throw error;
                }
            }
            // A Cancel that came in the turn the clean-up settled still wins: nothing was opened or written.
            if (progress.cancelRequested) {
                progress.cancelled();
                return 'pageLive';
            }
            // The routed restore opens its own card; this one only covered the wait.
            progress.leave();
        }
        try {
            source = await openDesktopImportSource(entry.path);
        } catch (error) {
            console.error(error);
            alertError(error);
            return 'pageLive';
        }
        let lastModified = 0;
        try {
            lastModified = (await source.stat()).modified ?? 0;
        } catch (error) {
            console.error(error);
        }
        runOutcome = 'failed';
        const { routeOpenedBackup } = await import('./backupRouter');
        // Only an Android content link is a file Rust can open itself; a desktop path keeps the JS route.
        const native: NativeSource | undefined = isTauri && transportKind() === 'android' && entry.path.startsWith('content://')
            ? { kind: 'contentUri', uri: entry.path }
            : undefined;
        const end = await routeOpenedBackup({ source, name: entry.name, lastModified, native }, {}, { card: true });
        runOutcome = end.outcome;
        switch (end.outcome) {
            case 'committed':
            case 'permitted-partial':
            case 'unknown':
                return 'pageEnding';
            case 'canceled':
            case 'nothing-replaced':
            case 'failed':
                return 'pageLive';
        }
    } catch (error) {
        console.error(error);
        alertError(error);
        return 'pageLive';
    } finally {
        if (source !== null) {
            try {
                await source.close();
            } catch (error) {
                console.error(error);
            }
        }
        run.end(runOutcome);
    }
}

/** A `.bin` another app handed to this one: the open source, the name to show, and its modification time (0 when unknown). */
export interface OpenedBin {
    source: ImportSource;
    name: string;
    lastModified: number;
    /** The content link or picked path the file was opened from, when the native copy may read it. */
    native?: NativeSource;
}

/** How a `.bin` import ended, for the shell's caller. */
export type LocalBackupEnd = OperationEnd<ImportFacts>;

/**
 * The Welcome screen's restore: the restored database persists `didFirstSetup = true`, so the reload that follows does not
 * show Welcome again. Only the picker restore accepts it.
 */
export interface FirstRunRestore {
    completeFirstSetup: true;
}

/** Marks a decoded tree as past first setup when the option is on, and returns the same tree. */
function withFirstSetupDone(tree: Database, on: boolean): Database {
    if (on) {
        tree.didFirstSetup = true;
    }
    return tree;
}

/**
 * The `.bin` import, from the picker to the reload. The returned promise never rejects and settles once, with how the
 * import ended; the shell's own alerts are unchanged and no caller needs the value. A successful import reloads the
 * page inside the shell, so in a real page the page is gone before a caller could read `committed`; it is settled
 * after the reload call returns, which is what a test with the reload replaced sees.
 *
 * The promise may stay pending: it settles on the picker's `change` or `cancel` event, and a browser that fires
 * neither on dismissal never settles it. No caller may hold a lock or a busy state across it.
 *
 * With `opened` (never together with `boot`) there is no picker: the same restore runs over the file the caller opened,
 * under a busy entry of its own, and the promise settles when the restore ends. The caller owns and closes the source.
 * `boot` takes a picked file or the picker's own, never an opened one.
 */
export function LoadLocalBackup(boot: undefined, opened: undefined, restore: FirstRunRestore): Promise<LocalBackupEnd>;
// Last, so `Parameters<typeof LoadLocalBackup>` stays the boot and opened pair every other caller uses.
export function LoadLocalBackup(boot?: BootBinRun, opened?: OpenedBin): Promise<LocalBackupEnd>;
export function LoadLocalBackup(boot?: BootBinRun, opened?: OpenedBin, restore?: FirstRunRestore): Promise<LocalBackupEnd> {
    return loadLocalBackupWith(boot, opened, restore, undefined);
}

/**
 * The `.bin` restore over a file another app opened, as `LoadLocalBackup(undefined, opened)`; with `options.card` the
 * running phases show on the task card, with Cancel offered until the first write. `options.restore` applies only with
 * `options.pickedSource`: a file the person picked in the desktop dialog and the router opened. A file another app opened
 * never carries it, so its own `didFirstSetup` always stays.
 */
export function LoadOpenedLocalBackup(opened: OpenedBin, options?: { card?: true, restore?: FirstRunRestore, pickedSource?: true }): Promise<LocalBackupEnd> {
    return loadLocalBackupWith(undefined, opened, options?.restore, undefined, options?.card === true, undefined, options?.pickedSource === true);
}

/**
 * The `.bin` restore over a file the backup router already picked and recognised, with no picker of its own. It runs the
 * same restore as the picker's own file, so the first-run option and every refusal behave as they do there.
 * With `options.card` the running phases show on the task card, with Cancel offered until the first write.
 */
export function LoadPickedLocalBackup(file: File, restore?: FirstRunRestore, options?: { card?: true, native?: NativeSource | null }): Promise<LocalBackupEnd> {
    return loadLocalBackupWith(undefined, undefined, restore, file, options?.card === true, options?.native);
}

/** The done message's note on how the assets were copied. It names no path, file or count. */
export function restoreRouteNote(nativeRan: boolean, nativeOffered: boolean): string {
    if (nativeRan) return language.store2ImportRouteNative;
    return nativeOffered ? language.store2ImportRouteFallback : language.store2ImportRouteStandard;
}

/** A native listing the page accepted: the open job and the page's index built from the listing. */
type NativeListed = Extract<NativeOpenResult, { kind: 'ready' }>;

/** What a restore holds once its questions are answered and before the lock: the file's index, the scan and the decisions. */
interface PreparedIndex {
    entries: BackupIndexEntry[];
    names: ReadonlyMap<number, string>;
    store2Import: Store2BinImport;
    oversizedAssetNames: Map<number, string>;
    inlayCollector: InlayRestoreCollector;
    /** The native listing the index was built from; null when the index is a walk's. */
    listed: NativeListed | null;
}

function isLocalBackupEnd(value: LocalBackupEnd | object): value is LocalBackupEnd {
    return 'operation' in value;
}

function loadLocalBackupWith(boot: BootBinRun | undefined, opened: OpenedBin | undefined, restore: FirstRunRestore | undefined, picked: File | undefined, card: boolean = false, pickedNative?: NativeSource | null, pickedSource: boolean = false): Promise<LocalBackupEnd> {
    // The link the native copy reads: an opened file's own, or the one the host captured for a picked file. `null` is a pick
    // that was armed and captured nothing; `undefined` is a restore the native route is not offered to.
    const nativeSource: NativeSource | null | undefined = opened !== undefined ? opened.native : pickedNative;
    // The option applies to a picker restore and to a source the person picked in the desktop dialog; a boot or an
    // OS-opened-file restore always keeps the file's own value.
    const completeFirstSetup = restore?.completeFirstSetup === true && boot === undefined && (opened === undefined || pickedSource);
    const operation: OperationName = boot === undefined ? 'import' : 'boot-import';
    // Created before anything can await, so the picker opens in this call's own turn.
    let resolveEnd: (end: LocalBackupEnd) => void = () => { };
    const pending = new Promise<LocalBackupEnd>((resolve) => { resolveEnd = resolve; });
    // Every exit ends here, however it ends; resolving twice is a no-op.
    const settle = (end: LocalBackupEnd): void => resolveEnd(end);
    const unfinished = (outcome: OperationOutcome, cause: OperationCause | null = null): LocalBackupEnd =>
        ({ operation, target: null, outcome, cause, detail: emptyImportFacts() });
    // A restore replaces the database under any work still writing into it.
    // It is refused before the picker opens, again when the picker returns,
    // and again immediately before the database write, since work can start
    // during any of the waits in between.
    if (refuseBackupLoadWhileBusy()) {
        boot?.done({ kind: 'cancelled' });
        settle(unfinished('nothing-replaced', 'busy'));
        return pending;
    }
    try {
        const input = opened === undefined && picked === undefined ? document.createElement('input') : null;
        if (input !== null) {
            input.type = 'file';
            input.accept = '.bin';
        }
        // What a boot import came to; `cancelled` until the boot's installer answers.
        let bootEnd: BootImportEnd = { kind: 'cancelled' };
        // The card is taken away however the restore leaves, so no exit can strand it in the slot.
        const restoreSelectedFile = async (busy: BusyHandle): Promise<LocalBackupEnd> => {
            const run = { progress: legacyRestoreProgress() };
            try {
                return await restoreFile(busy, run);
            } finally {
                run.progress.leave();
            }
        };
        const restoreFile = async (busy: BusyHandle, run: { progress: RestoreProgress }): Promise<LocalBackupEnd> => {
            const facts = emptyImportFacts();
            let target: string | null = null;
            // Set before the first asset or inlay write: from then on no exit is `canceled`.
            let writeMayHaveBegun = false;
            // The legacy route's raw waits until the card opens; a boot restore never opens one.
            let progress: RestoreProgress = run.progress;
            const ended = (outcome: OperationOutcome, cause: OperationCause | null = null): LocalBackupEnd => {
                progress.leave();
                return { operation, target, outcome, cause, detail: facts };
            };
            // A Cancel that came before the point of no return: nothing was written, so the run ends `canceled`.
            const cancelExit = (): LocalBackupEnd => {
                progress.cancelled();
                return ended('canceled');
            };
            const refused = (cause: OperationCause | null = null): LocalBackupEnd => ended('nothing-replaced', cause);
            // The person declined a question: nothing was replaced, and nothing was written only while no write may have begun.
            const declined = (): LocalBackupEnd => ended(writeMayHaveBegun ? 'nothing-replaced' : 'canceled');
            // What the restore reads: a picked `File`, or the adapter over a file another app opened or one picked in the desktop dialog (which can tell whether it changed).
            let file: BinFile;
            let openedFile: SourceBinFile | null = null;
            if (opened !== undefined) {
                openedFile = binFileOfSource(opened.source);
                file = openedFile;
                target = opened.name;
                facts.source = { kind: 'file', name: opened.name, size: opened.source.size, lastModified: opened.lastModified };
            } else {
                // A file the router already picked takes the place of the picker's own file.
                const chosen = picked ?? input?.files?.[0];
                if (chosen === undefined) {
                    input?.remove();
                    return ended('canceled');
                }
                input?.remove();
                file = chosen;
                target = chosen.name;
                facts.source = { kind: 'file', name: chosen.name, size: chosen.size, lastModified: chosen.lastModified };
            }
            // A picked file reports a change by failing its reads; an opened one is asked.
            const openedFileChanged = async (): Promise<boolean> => openedFile !== null && await openedFile.changed();

            // A read-only page writes nothing, and a restore is refused before it reads or writes anything.
            if (await refuseOnReadOnlyPage()) {
                return refused();
            }

            if (refuseBackupLoadWhileBusy(busy)) {
                return refused('busy');
            }

            // A native asset copy of either kind may be running outside this page's busy entries (a previous page's job).
            if (await assetCopyRunning()) {
                alertError(language.backupLoadWorkInProgress);
                return refused('busy');
            }

            // A page restore imports through `storeImport.ts`. Every precondition that can be known now is
            // checked before the file is read: the page runs on store2, the session, the committer, a bulk
            // marker of another page, and this tab's unsaved edits are saved first. A page in any other
            // mode is refused with nothing read, locked or written. A boot import (`boot`) has no page mode
            // yet and takes neither check; it never writes a legacy unit, because the old upstream
            // profile's units of the same ids are still the store's.
            let store2Target: Store2ImportTarget | null = null;
            if (boot === undefined) {
                const mode = getPageStorageMode();
                if (mode.kind !== 'store2') {
                    alertError(new Error(`A backup can only be restored on a store2 page; this page runs in mode ${mode.kind}.`));
                    return refused();
                }
                const checked = await checkStore2Import();
                if (checked.kind === 'refused') {
                    return refused(checked.cause);
                }
                store2Target = checked.target;
                if (card) {
                    progress = run.progress = cardRestoreProgress(binCardDef());
                }
                await saveFirst(SAVE_FIRST_BOUND_MS, card ? { quiet: true } : undefined);
                if (progress.cancelRequested) {
                    return cancelExit();
                }
            }

            // Every write below -- an asset or an inlay, and then the
            // store2 commit that carries the database -- must wait until the whole file is known to
            // carry no encryption.risudat entry (MC-081). On a native route the Rust listing, its
            // contiguity and the page's own re-read of the headers stand in for the walk; every other
            // route walks. A walk exception means the file could not be confirmed safe, so it is
            // treated the same as finding the marker: nothing is written. This scan takes no lock and
            // runs before the cross-tab guard below.
            const assetLimit = await nodeRestoreAssetLimit();

            // From here on, every exit that never lands the restored state
            // must show exactly one message, before releasing whatever hold
            // was taken below -- and every exit that DID land it, or could
            // not tell whether it landed, keeps that hold's write-lock
            // portion closed forever (a reload or restart is imminent),
            // reporting instead that the restore is saved if anything after
            // the replace fails.
            let releaseExclusiveHold: ((keepWriteLock?: boolean) => Promise<void>) | null = null;
            let releaseDbWriteLock: (() => void) | null = null;
            let restoreInstalled = false;
            // The device consent this import cleared, once it did; whether that happened on the boot path decides which notice
            // a throw shows. Settled as soon as the commit returns, so a later throw finds nothing left to settle.
            let importConsent: ImportConsentClear | null = null;
            let importConsentOnBoot = false;
            let writeLockStaysClosed = false;
            // The native import job this restore holds, from its open until a close that answered `closed`. The one `finally`
            // below closes it on every exit that still holds it.
            let nativeJob = null as string | null;
            // Read only: it feeds the route note of the done message and nothing else.
            let nativeOffered = false;
            try {
                // The 'check' line of the card: the walk's windows and the listing's pages report through the same text.
                const checkProgress = (throwOnCancel: boolean): ((scanned: number, total: number) => void) => {
                    let lastText: string | null = null;
                    return (scanned, total) => {
                        const percent = total > 0 ? Math.floor((scanned / total) * 100) : 100
                        const progressText = language.rtbRestoreChecking(percent);
                        const changed = progressText !== lastText;
                        lastText = progressText;
                        progress.bytes('check', scanned, total, changed ? progressText : null);
                        // The walk is read-only: a Cancel stops it between two entries, with nothing written.
                        if (throwOnCancel && progress.cancelRequested) {
                            throw new ExportCancelledError();
                        }
                    };
                };
                // The page's header walk, as it is: no judgement of what it finds.
                const rawWalk = (): Promise<BackupWalkResult> => indexBackupEntries(file, {
                    oversizeBodyBytes: assetLimit ?? undefined,
                    onProgress: checkProgress(true),
                });
                // The walk and its refusals: an unreadable file, a marker, a file that ends inside an entry or holds no
                // database, an empty file. A walk already made (the measurement walk) is judged instead of walking again.
                const walkAndJudge = async (made: BackupWalkResult | null): Promise<LocalBackupEnd | BackupWalkResult> => {
                    let walk: BackupWalkResult;
                    try {
                        walk = made ?? await rawWalk();
                        noteImportPhase(`walked, ${walk.entries.length} entries`);
                    } catch (e) {
                        // A Cancel that stopped the walk is the person's choice, not an unreadable file.
                        if (progress.cancelRequested) {
                            return cancelExit();
                        }
                        console.error(e);
                        alertError(language.backupFileUnreadable);
                        return refused();
                    }
                    if (progress.cancelRequested) {
                        return cancelExit();
                    }
                    if (walk.hasMarker) {
                        alertError(language.encryptedBackupRefused);
                        return refused();
                    }

                    // A file whose walk ends inside an entry, or that holds entries but
                    // no database, is refused on every route before any write. The
                    // measurement note carries counts and offsets only, never a name, id
                    // or content.
                    const lastCompleteEntry = walk.entries.length > 0 ? walk.entries[walk.entries.length - 1] : null;
                    const lastCompleteEnd = lastCompleteEntry === null
                        ? 0
                        : lastCompleteEntry.headerOffset + lastCompleteEntry.headerLength + lastCompleteEntry.dataLength;
                    const lacksDatabase = !hasDatabaseEntry(walk.entries, walk.names);
                    if (walk.truncatedTail || (lacksDatabase && walk.entries.length > 0)) {
                        noteImportPhase(`restore refused: ${walk.truncatedTail ? 'truncated tail' : 'no database entry'}, size ${file.size}, ${walk.entries.length} complete entries, last complete end ${lastCompleteEnd}`);
                        alertError(language.backupFileEndsEarly);
                        return refused();
                    }
                    if (lacksDatabase) {
                        alertError(language.backupRestoreFailed);
                        return refused();
                    }
                    return walk;
                };
                // Everything before the lock: the index of the file (the native listing when `offerNative` and the route
                // allows it, else a walk, or `judgedWalk` when the caller already has a judged one), the scan, the scale
                // question, the database decode and the left-out question. It only reads. The native job it opens is held
                // in `nativeJob`, so every exit of it closes in the `finally` below.
                const prepareIndex = async (offerNative: boolean, judgedWalk: BackupWalkResult | null): Promise<LocalBackupEnd | PreparedIndex> => {
                    let listed: NativeListed | null = null;
                    let measured: BackupWalkResult | null = null;
                    if (offerNative) {
                        // The native route: Rust lists, plans and copies the assets from the file's content link or local path and
                        // this page sends none. Its open, identity check, listing, header check and plan only read and all
                        // precede the point of no return below, so a refusal or a Cancel leaves nothing written and the JS route
                        // then runs over the same file.
                        if (nativeSource === null && picked !== undefined) {
                            noteImportPhase('native source: none captured');
                        }
                        if (nativeSource !== undefined && nativeSource !== null && boot === undefined && store2Target !== null && assetLimit === null && await restoreAssetPipelineMode() !== 'none') {
                            nativeOffered = true;
                            const opened = await openNativeImport({
                                source: nativeSource,
                                file,
                                cancelRequested: () => progress.cancelRequested,
                                note: noteImportPhase,
                                onProgress: checkProgress(false),
                                hasDatabase: hasDatabaseEntry,
                                measureWalk: rawWalk,
                            });
                            if (opened.kind === 'busy') {
                                // Never a fallback: another copy runs, and a second one must not start beside it.
                                alertError(language.backupLoadWorkInProgress);
                                return refused('busy');
                            }
                            if (opened.kind === 'canceled') {
                                return cancelExit();
                            }
                            if (opened.kind === 'ready') {
                                nativeJob = opened.job;
                                listed = opened;
                            } else {
                                measured = opened.walk ?? null;
                            }
                        }
                    }
                    let backupEntries: BackupIndexEntry[];
                    let backupNames: ReadonlyMap<number, string>;
                    if (listed !== null) {
                        backupEntries = listed.entries;
                        backupNames = listed.names;
                    } else {
                        const judged = judgedWalk ?? await walkAndJudge(measured);
                        if (isLocalBackupEnd(judged)) {
                            return judged;
                        }
                        backupEntries = judged.entries;
                        backupNames = judged.names;
                    }

                    // A store2 page cannot store the cold-storage entries (it keeps no
                    // legacy units), so they are indexed here and read from the file
                    // when the imported tree names them. The database entry is located
                    // now so that it is decoded, and a large one announced, before the
                    // first asset is written.
                    const scan = scanBinForImport(backupEntries, backupNames);
                    if (scan.database === null) {
                        alertError(language.backupRestoreFailed);
                        return refused();
                    }
                    const store2Import: Store2BinImport = { target: store2Target, boot: boot?.target ?? null, index: scan.index, entry: scan.database, guard: new UnsavedGuard() };
                    noteImportPhase('scanned');
                    if (progress.cancelRequested) {
                        return cancelExit();
                    }
                    if (!await confirmImportScale(file.size, backupEntries.length, store2Import.entry.dataLength, scan.index.estimatedUnitBytes)) {
                        return declined();
                    }

                    // On a Node server a body over the server's request limit can never
                    // be stored. Those assets are named before anything is written, and
                    // the restore goes on without them only if the user agrees.
                    const oversizedAssetNames = new Map<number, string>();
                    const inlayCollector = new InlayRestoreCollector(inlayAttachmentLimit);
                    if (assetLimit !== null) {
                        let oversizedInlays: { hash: string, id: string, limit: number }[];
                        try {
                            for (const { entry, name } of listOversizedAssets(backupEntries, backupNames, assetLimit)) {
                                oversizedAssetNames.set(entry.headerOffset, name);
                            }
                            oversizedInlays = await listOversizedInlays(file, backupEntries, inlayAttachmentLimit);
                        } catch (e) {
                            console.error(e);
                            alertError(language.backupFileUnreadable);
                            return refused();
                        }
                        if (progress.cancelRequested) {
                            return cancelExit();
                        }
                        if (oversizedAssetNames.size > 0 || oversizedInlays.length > 0) {
                            const names = Array.from(oversizedAssetNames.values());
                            const inlayNames = oversizedInlays.map((inlay) => inlay.id);
                            const question = oversizedInlays.length === 0
                                ? language.restoreOversizedAssetsConfirm(names.length, shownSkippedNames(names), assetLimit)
                                : names.length === 0
                                    ? language.restoreOversizedInlaysConfirm(inlayNames.length, shownSkippedNames(inlayNames), inlayAttachmentLimit())
                                    : language.restoreOversizedWithInlaysConfirm(names.length, shownSkippedNames(names), inlayNames.length, shownSkippedNames(inlayNames), inlayAttachmentLimit());
                            if (!await alertConfirm(question)) {
                                return declined();
                            }
                            for (const inlay of oversizedInlays) {
                                inlayCollector.preSkip(inlay.hash, inlay.id, inlay.limit);
                            }
                        }
                    }

                    // The database is read and decoded before the tab lock is taken and
                    // before the first asset is written: a file that cannot be decoded,
                    // or whose left-out blocks the person declines, changes nothing.
                    // No database bytes or tree are held across the copy that follows:
                    // the commit reads the entry from the file again.
                    progress.phase('read', language.backupRestoreReadingDatabase);
                    try {
                        const omitted = await readBinDatabaseOmitted(file, store2Import.entry);
                        noteImportPhase('database decoded');
                        if (progress.cancelRequested) {
                            return cancelExit();
                        }
                        if (!await confirmLeftOut(omitted)) {
                            return declined();
                        }
                        // The salvage map, kept after the person confirmed it; the decoded tree is never held here.
                        facts.omitted = omitted;
                    } catch (e) {
                        console.error(e);
                        alertError(e instanceof BinFileChangedError ? binChangeText(e) : language.backupRestoreFailed);
                        return refused();
                    }
                    return { entries: backupEntries, names: backupNames, store2Import, oversizedAssetNames, inlayCollector, listed };
                };
                const first = await prepareIndex(true, null);
                if (isLocalBackupEnd(first)) {
                    return first;
                }
                let prepared: PreparedIndex = first;

                // Nothing else on this browser origin may write the database, or
                // start its own exclusive storage operation, while this restore
                // runs (MC-093). Tauri is single-instance and skips this check
                // and its warning entirely. Once granted, `releaseExclusiveHold`
                // already holds `dbWriteLock` internally for the rest of this
                // restore -- the write below must NOT acquire it a second time,
                // which would deadlock against this same hold.
                if (progress.cancelRequested) {
                    return cancelExit();
                }
                if (!isTauri) {
                    if (locksSupported === false) {
                        if (!await confirmRestoreWithoutTabCheck()) {
                            return declined();
                        }
                    } else {
                        await tabPresenceLockAcquired;
                        progress.phase('tabs', language.restoreCheckingOtherTabs);
                        releaseExclusiveHold = await acquireExclusiveStorageMigrationLock(RESTORE_EXCLUSIVE_LOCK_TIMEOUT_MS);
                        if (!releaseExclusiveHold) {
                            // A reload already in flight (this attempt was overtaken
                            // by another tab's own exclusive operation, MC-091) needs
                            // no message of its own -- this page is already on its
                            // way out. Otherwise this is an ordinary refusal: another
                            // tab is genuinely open.
                            if (!isAppInitiatedReload()) {
                                alertError(language.restoreOtherTabRefused);
                            }
                            return refused();
                        }
                    }
                }
                // Inside the try, so the hold taken above is released on a Cancel.
                if (progress.cancelRequested) {
                    return cancelExit();
                }
                // With the tab lock held, the edits this tab could not save are
                // asked about before the copy, not after hours of it.
                if (prepared.store2Import.boot === null && releaseExclusiveHold && !await prepared.store2Import.guard.check()) {
                    return declined();
                }
                // The sized listing the held-asset skip judges against is fetched before the point of no return, so a
                // Cancel pressed meanwhile is still honoured; it only reads.
                const heldListing = await heldAssetListing();
                if (heldListing !== null) {
                    noteImportPhase(`held listing, ${heldListing.sized.length} keys`);
                }
                let nativePlanned: Extract<NativePlanResult, { kind: 'ready' }> | null = null;
                if (first.listed !== null) {
                    // A judge of its own: it keeps the folds it observed, so it is never shared with a JS pass that follows a fallback.
                    const nativeJudge = heldListing?.kind === 'tauri' ? await buildTauriHeldJudge(heldListing.sized, CHUNK_MAX) : null;
                    const planned = await planNativeImport(first.listed.job, first.listed.routingNames, {
                        judge: nativeJudge,
                        noteWritten: noteAssetWrittenThisPage,
                        tooLarge: (ordinal) => first.oversizedAssetNames.has(first.entries[ordinal].headerOffset),
                        entries: first.entries,
                        cancelRequested: () => progress.cancelRequested,
                        note: noteImportPhase,
                    });
                    if (planned.kind === 'canceled') {
                        return cancelExit();
                    }
                    if (planned.kind === 'ready') {
                        nativePlanned = planned;
                    } else {
                        // Rust refused the plan and the job is closed (a close that failed leaves `nativeJob` set, so the
                        // `finally` retries it). The JS pass must not run over an index only the listing vouches for: the file is
                        // walked, and the pass runs over the walk. A walk equal to the listing's index goes on at once; a
                        // different one restarts the questions from the walk. Nothing has been written.
                        if (nativeJob !== null && await closeNativeJobQuietly(nativeJob)) {
                            nativeJob = null;
                        }
                        const walked = await walkAndJudge(first.listed.walk ?? null);
                        if (isLocalBackupEnd(walked)) {
                            return walked;
                        }
                        const difference = firstIndexDifference(walked, first);
                        if (difference !== null) {
                            noteImportPhase(`native route: plan fallback walk differs, ${walked.entries.length} vs ${first.entries.length} entries, first at ordinal ${difference.ordinal}`);
                            const redone = await prepareIndex(false, walked);
                            if (isLocalBackupEnd(redone)) {
                                return redone;
                            }
                            prepared = redone;
                        }
                    }
                }
                const { entries: backupEntries, store2Import, oversizedAssetNames, inlayCollector } = prepared;
                // The point of no return: the first asset or inlay write follows. A Cancel that came first wins,
                // and once the lock is granted none can be accepted, so no cancelled card can follow a write.
                if (!progress.lockCancel()) {
                    return cancelExit();
                }
                const skippedAssets: SkippedAsset[] = [];
                const skippedInlays: InlaySkipped[] = [];
                // Whether the file held an inlay part: the inlays are written after the copy, under the files step.
                let sawInlayPart = false;
                // The copy and the inlay restore below write assets and inlays.
                // A sweep's delete in flight settles before the first asset of this restore is written.
                await assetDeletionSettled();
                writeMayHaveBegun = true;
                // The marker is set after every refusal above and before the first asset write, JS or native.
                await markRestoreStarted(busy);
                if (nativePlanned === null) {
                    playToneForPageCopy(busy);
                    const yieldBudget = createYieldBudget({ budgetMs: RESTORE_YIELD_INTERVAL_MS, yieldFn: yieldToEventLoop });
                    let lastProgressText: string | null = null;

                    // This pass reads the file in windows, header-first for an entry
                    // the window does not hold. The walk above cleared the file, but
                    // the file can still change under this pass, so every entry's
                    // header is checked again before anything of it is written: a
                    // marker stops the restore, and so does any header that differs
                    // from the index or a body that cannot be read.
                    //
                    // On the desktop and on Android the assets go out in byte-budgeted batches that
                    // overlap the reading of later entries. Every way out of the
                    // pass -- a stop with a message, a throw, an error answered by a
                    // batch, the end of the entries -- first waits for every batch
                    // in flight to settle, so no message is shown, no database is
                    // written and nothing returns while an asset is still being
                    // written. After a batch fails no further entry is read.
                    // Assets handed to the store; the written count is this less the names the pipeline refused, once it has drained.
                    let assetsSubmitted = 0;
                    const assetPipeline = await createRestoreAssetPipeline();
                    const desktopStreamLargeAssets = assetPipeline !== null || await desktopStreamingUsable();
                    // On a Node page whose server takes pieces, an entry above one chunk goes to the store through its
                    // chunked writer; the rest of the restore is unchanged.
                    const nodeRestoreStore = desktopStreamLargeAssets ? null : await nodePieceStore();
                    const streamLargeAssets = desktopStreamLargeAssets || nodeRestoreStore !== null;
                    const openRestoreStream = (key: string): ChunkedWriter => nodeRestoreStore !== null ? nodeRestoreStore.openWriter!(key) : openAssetStream(key);
                    // Assets the store already held byte for byte: not written, and counted apart from `written`.
                    let assetsPresent = 0;
                    // The listing and the reader always come from the same kind of store; either missing means no judge.
                    let heldJudge: HeldAssetJudge | null = null;
                    if (heldListing !== null) {
                        const smallLimit = assetPipeline?.batchBytes ?? CHUNK_MAX;
                        if (heldListing.kind === 'tauri') {
                            heldJudge = await buildTauriHeldJudge(heldListing.sized, smallLimit);
                        } else {
                            const nodeStore = await getAppStore();
                            const touch = nodeStore.touch?.bind(nodeStore);
                            if (touch !== undefined) {
                                heldJudge = createHeldAssetJudge({
                                    listing: heldListing.sized,
                                    openHeld: nodeRestoreStore !== null ? heldOpenerOf(nodePieceOpener(nodeRestoreStore)) : undefined,
                                    readWholeSmall: nodeRestoreStore !== null ? undefined : async (key) => (await nodeStore.read(key)).bytes,
                                    touch,
                                    smallLimit,
                                });
                            }
                        }
                    }
                    // The routing of every entry by name, shared with the native copy's plan; this loop never reads the fold group.
                    const planner = createNativeImportPlanner({ judge: heldJudge, noteWritten: noteAssetWrittenThisPage });
                    // A stream beside the loop failed or found its source changed: a compare in flight stops between pieces.
                    const heldHalted = (): boolean => Boolean(assetPipeline?.failure) || assetPipeline?.sourceChanged === true;
                    let stopMessage: string | null = null;
                    let passFailure: { error: unknown } | null = null;
                    let visitedEntries = 0;
                    // Pass 2 reads through a reader of its own, built only now: it
                    // shares no window with the walk, so every header below is
                    // compared with the file as it is after the walk finished.
                    const copyWindowBytes = backupCopyWindowBytes();
                    const copyReader = createBlobWindowReader(file, copyWindowBytes);
                    // The card's copy line: a running sum that only ever grows, so two streams reading beside the loop add up.
                    // The loop adds each entry it handles itself once it has passed it; a streamed asset adds its header when it
                    // is handed on and its body slice by slice as the streams read.
                    let copyDone = 0;
                    let pendingShare = 0;
                    const addCopied = (bytes: number): void => {
                        copyDone += bytes;
                        progress.bytes('copy', copyDone, file.size, null);
                    };
                    try {
                        for (const entry of backupEntries) {
                            addCopied(pendingShare);
                            pendingShare = 0;
                            if (assetPipeline?.failure) {
                                break;
                            }
                            // A stream running beside this loop found its source changed: nothing read from here on can be written.
                            if (assetPipeline?.sourceChanged) {
                                stopMessage = language.backupFileChangedWhileReading;
                                break;
                            }
                            visitedEntries++;
                            if (visitedEntries % IMPORT_COPY_PHASE_EVERY === 0) {
                                noteImportPhase(`copy ${visitedEntries} of ${backupEntries.length} entries`);
                            }
                            const entryEnd = entry.headerOffset + entry.headerLength + entry.dataLength;
                            const progressText = language.rtbRestoreCopying(Math.floor((entryEnd / file.size) * 100));
                            const textChanged = progressText !== lastProgressText;
                            lastProgressText = progressText;
                            progress.bytes('copy', copyDone, file.size, textChanged ? progressText : null);
                            pendingShare = entry.headerLength + entry.dataLength;

                            // The header is read and checked first; the data follows only
                            // for an entry that is not left out. For an asset left out for
                            // its size, only its header is read, padded to the first 29 bytes
                            // (MARKER_HEADER_BYTES) of the entry when the header is shorter,
                            // and never more than the entry holds: enough to
                            // see a whole marker header wherever the file now has one at
                            // this position, whatever header the index holds.
                            const isSkippedForSize = oversizedAssetNames.has(entry.headerOffset);
                            const dataStart = entry.headerOffset + entry.headerLength;
                            const headerReadLength = Math.min(entry.headerLength + entry.dataLength, Math.max(entry.headerLength, MARKER_HEADER_BYTES));
                            // An entry larger than a window is not worth a window of its own: its header is read exactly.
                            const fillsWindow = entry.headerLength + entry.dataLength <= copyWindowBytes;
                            let headerBytes: Uint8Array;
                            try {
                                headerBytes = await copyReader.view(entry.headerOffset, headerReadLength, fillsWindow);
                            } catch (error) {
                                console.error(error);
                                stopMessage = language.backupFileChangedWhileReading;
                                break;
                            }

                            const checked = checkIndexedEntry(headerBytes, entry, headerReadLength);
                            if (checked.kind === 'marker') {
                                stopMessage = language.encryptedBackupImportStopped;
                                break;
                            }
                            if (checked.kind === 'changed') {
                                stopMessage = language.backupFileChangedWhileReading;
                                break;
                            }
                            const name = checked.header.name;
                            if (name === undefined) {
                                // parseBackupEntryHeader is called with no name-length
                                // limit, so every entry name here is always decoded; this
                                // only narrows the type.
                                continue;
                            }
                            // The entry's name decides its route (nativeImportPlan.ts): an inlay part is routed ahead of the size
                            // rule and of every asset path, whatever its size: it is held as a slice of the file until all its
                            // parts are in, and is never an asset. An entry left out for its size is reported. The database was
                            // decoded above and the cold-storage entries are read from the file on demand: neither is read or
                            // stored by this pass. A backup never installs a theme pack's file, and the page's own file under that
                            // name is never replaced by one: the entry is dropped before it is noted, sent or written on any route
                            // below, and it is not reported as skipped.
                            const entryClass = planner.classify(name, isSkippedForSize);
                            if (entryClass.kind === 'inlay') {
                                sawInlayPart = true;
                                const partData = file.slice(dataStart, dataStart + entry.dataLength);
                                const added = partData.size === entry.dataLength
                                    ? await inlayCollector.add(name, entryClass.hash, entryClass.index, partData)
                                    : 'unreadable';
                                if (added === 'unreadable') {
                                    stopMessage = language.backupFileChangedWhileReading;
                                    break;
                                }
                                await yieldBudget.maybeYield();
                                continue;
                            }
                            if (entryClass.kind === 'tooLarge') {
                                skippedAssets.push({ name, reason: 'tooLarge' });
                                await yieldBudget.maybeYield();
                                continue;
                            }
                            if (entryClass.kind !== 'asset') {
                                await yieldBudget.maybeYield();
                                continue;
                            }
                            // Where streamLargeAssets holds (the desktop, and Android with
                            // a pipeline), an asset above the pipeline's batch size
                            // (CHUNK_MAX without a pipeline) is copied to the store in
                            // slices and is never read whole, and is never handed to
                            // `add`, which refuses it. The database entry and the
                            // cold-storage entries never reach this point: they are skipped above.
                            if (streamLargeAssets && entry.dataLength > (assetPipeline?.batchBytes ?? CHUNK_MAX)) {
                                // The entry is noted and observed in file order before any test, so a later entry of a fold
                                // is never judged against what an earlier one left in the store.
                                const { key: assetKey, observed: mayCompareHeld } = planner.planAsset(name, entry.dataLength);
                                // The header counts as the entry is handed on; its body counts slice by slice below.
                                pendingShare = 0;
                                addCopied(entry.headerLength);
                                // The body bytes counted so far: the compare's reads and the write's reads share it, so the
                                // line never counts a byte twice and a skipped entry fills it to the entry's end.
                                let bodyCounted = 0;
                                const streamed: StreamedAssetEntry = {
                                    key: assetKey,
                                    name,
                                    index: entry.headerOffset,
                                    size: entry.dataLength,
                                    readSlice: async (start, end) => {
                                        const slice = new Uint8Array(await file.slice(dataStart + start, dataStart + end).arrayBuffer());
                                        const reached = start + slice.length;
                                        if (reached > bodyCounted) {
                                            addCopied(reached - bodyCounted);
                                            bodyCounted = reached;
                                        }
                                        return slice;
                                    },
                                };
                                if (heldJudge !== null && mayCompareHeld) {
                                    const verdict = await heldJudge.judgeStreamed(assetKey, entry.dataLength, streamed.readSlice, heldHalted);
                                    if (verdict === 'held') {
                                        assetsPresent++;
                                        addCopied(entry.dataLength - bodyCounted);
                                        bodyCounted = entry.dataLength;
                                        await yieldBudget.maybeYield();
                                        continue;
                                    }
                                    if (verdict === 'source') {
                                        stopMessage = language.backupFileChangedWhileReading;
                                        break;
                                    }
                                    if (verdict === 'stopped') {
                                        // The loop-top checks end the pass; on the last entry the drain below does.
                                        continue;
                                    }
                                }
                                if (assetPipeline) {
                                    if (await assetPipeline.addStreamed(streamed)) {
                                        stopMessage = language.backupFileChangedWhileReading;
                                        break;
                                    }
                                    assetsSubmitted++;
                                } else {
                                    const outcome = await streamAssetEntry(streamed, openRestoreStream);
                                    if (outcome.k === 'stopped') {
                                        // No stop condition is passed here, so this cannot happen; it must not count as written.
                                        throw new Error('a stream stopped without a stop condition');
                                    }
                                    if (outcome.k === 'source') {
                                        console.error(outcome.error);
                                        stopMessage = language.backupFileChangedWhileReading;
                                        break;
                                    }
                                    if (outcome.k === 'sink') {
                                        const shownName = name.length > SKIPPED_ASSET_NAME_CHARS_SHOWN ? name.slice(0, SKIPPED_ASSET_NAME_CHARS_SHOWN) + '...' : name;
                                        if (nodeRestoreStore !== null && outcome.error instanceof NodeHttpError && outcome.error.status === 413) {
                                            console.error(outcome.error);
                                            stopMessage = language.restoreAssetRefusedTooLarge(shownName);
                                            break;
                                        }
                                        if (nodeRestoreStore !== null && (outcome.error instanceof UploadGoneError || outcome.error instanceof UploadCapacityError)) {
                                            console.error(outcome.error);
                                            stopMessage = language.restoreAssetUploadStopped(shownName);
                                            break;
                                        }
                                        throw outcome.error;
                                    }
                                    if (outcome.k === 'invalid') {
                                        console.error(`asset ${assetKey} was refused: ${outcome.reason}`);
                                        skippedAssets.push({ name, reason: 'invalidName' });
                                    } else {
                                        assetsSubmitted++;
                                    }
                                }
                                await yieldBudget.maybeYield();
                                continue;
                            }

                            let data: Uint8Array;
                            try {
                                data = await copyReader.view(dataStart, entry.dataLength, fillsWindow);
                            } catch (error) {
                                console.error(error);
                                stopMessage = language.backupFileChangedWhileReading;
                                break;
                            }
                            if (data.length !== entry.dataLength) {
                                stopMessage = language.backupFileChangedWhileReading;
                                break;
                            }

                            // The entry name comes from the file. A name the store
                            // cannot hold (a leading dot, a character the desktop
                            // file system forbids, a reserved temp name) skips that
                            // entry and is reported when the restore ends;
                            // a 413 for a body under the Node server's own limit
                            // means a proxy or the server refused the size, and the
                            // restore stops saying so; any other failure aborts the
                            // restore.
                            const { key: assetKey, observed: mayCompareHeld } = planner.planAsset(name, entry.dataLength)
                            if (heldJudge !== null && mayCompareHeld && await heldJudge.judgeBytes(assetKey, data) === 'held') {
                                assetsPresent++
                                await yieldBudget.maybeYield();
                                continue;
                            }
                            if (assetPipeline) {
                                // The header offset orders the skip report by position in the file.
                                // The pipeline holds the entry until its batch is sent, and counts the entry's own bytes
                                // against its budget, so it gets an owned copy, not a view of the window.
                                await assetPipeline.add({ key: assetKey, name, index: entry.headerOffset, data: ownedBytes(data) })
                                assetsSubmitted++
                            } else {
                                try {
                                    await (await getAppStore()).write(assetKey, data, 'unconditional')
                                    assetsSubmitted++
                                } catch (error) {
                                    if (error instanceof NodeHttpError && error.status === 413 && error.operation === 'write') {
                                        console.error(error)
                                        stopMessage = language.restoreAssetRefusedTooLarge(name.length > SKIPPED_ASSET_NAME_CHARS_SHOWN ? name.slice(0, SKIPPED_ASSET_NAME_CHARS_SHOWN) + '...' : name)
                                        break
                                    }
                                    if (!(error instanceof StoreInvalidKeyError)) {
                                        throw error
                                    }
                                    console.error(error)
                                    skippedAssets.push({ name, reason: 'invalidName' })
                                }
                            }
                            await yieldBudget.maybeYield();
                        }
                    } catch (error) {
                        passFailure = { error };
                    }
                    if (stopMessage === null && passFailure === null) {
                        addCopied(pendingShare);
                        pendingShare = 0;
                    }
                    if (assetPipeline) {
                        if (stopMessage !== null || passFailure !== null) {
                            // The loop ended for its own reason: streams still writing stop at their next chunk instead of finishing whole entries.
                            assetPipeline.stopStreams();
                        }
                        if (stopMessage === null && passFailure === null && assetPipeline.failure === null
                                && !assetPipeline.sourceChanged && assetPipeline.outstanding) {
                            // Every entry has been read; the percentage stays at its last value until the copies end.
                            progress.phase('files', language.backupRestoreFinishingFiles);
                        }
                        await assetPipeline.drain();
                        if (assetPipeline.sourceChanged && stopMessage === null) {
                            stopMessage = language.backupFileChangedWhileReading;
                        }
                    }
                    if (passFailure) {
                        throw passFailure.error;
                    }
                    if (stopMessage !== null) {
                        alertError(stopMessage);
                        return refused();
                    }
                    if (assetPipeline) {
                        if (assetPipeline.failure) {
                            throw assetPipeline.failure.error;
                        }
                        for (const refusedAsset of assetPipeline.invalidAssets()) {
                            skippedAssets.push({ name: refusedAsset.name, reason: 'invalidName' });
                        }
                    }
                    // Only now are the streams done, so the line fills here and not at the end of the loop.
                    progress.bytes('copy', file.size, file.size, null);
                    // The pipeline has drained: what it was handed less what the store refused by name.
                    facts.assets = { written: assetsSubmitted - (assetPipeline?.invalidAssets().length ?? 0), present: assetsPresent, skipped: skippedAssets };
                } else {
                    // Rust copies the planned assets and the job is closed, answer `closed`, before the first inlay is written
                    // and before the commit. A copy that cannot be followed to its end or closed throws: the restore then
                    // ends as failed and the job flag stays set while Rust may still be writing.
                    const planned = nativePlanned;
                    const copyTotal = Math.max(planned.plannedBytes, 1);
                    let lastNativeText: string | null = null;
                    progress.phase('copy', null);
                    const copied = await runNativeCopy(nativeJob!, {
                        workers: nativeImportWorkers(),
                        entryCount: backupEntries.length,
                        onBytes: (done) => {
                            const text = language.rtbRestoreCopying(Math.min(100, Math.floor((done / copyTotal) * 100)));
                            progress.bytes('copy', done, copyTotal, text !== lastNativeText ? text : null);
                            lastNativeText = text;
                        },
                        note: noteImportPhase,
                    });
                    nativeJob = null;
                    if (copied.state === 'changed' || copied.state === 'sourceRead') {
                        alertError(language.backupFileChangedWhileReading);
                        return refused();
                    }
                    if (copied.state === 'failed') {
                        throw new Error(copied.status.failure ?? 'native copy failed');
                    }
                    // The order of the JS route: the names left out for size in file order, then the refused keys by position in the file.
                    for (const name of planned.tooLargeNames) {
                        skippedAssets.push({ name, reason: 'tooLarge' });
                    }
                    for (const refusedRow of [...copied.invalid].sort((a, b) => a.ordinal - b.ordinal)) {
                        skippedAssets.push({ name: await readRoutingName(file, backupEntries[refusedRow.ordinal]), reason: 'invalidName' });
                    }
                    if (copied.status.flushFailed) {
                        noteImportPhase('native route: flush failed');
                    }
                    for (const part of planned.inlays) {
                        const inlayEntry = backupEntries[part.ordinal];
                        const partStart = inlayEntry.headerOffset + inlayEntry.headerLength;
                        const partData = file.slice(partStart, partStart + inlayEntry.dataLength);
                        const added = partData.size === inlayEntry.dataLength
                            ? await inlayCollector.add(part.name, part.hash, part.index, partData)
                            : 'unreadable';
                        if (added === 'unreadable') {
                            alertError(language.backupFileChangedWhileReading);
                            return refused();
                        }
                    }
                    sawInlayPart = planned.inlays.length > 0;
                    progress.bytes('copy', file.size, file.size, null);
                    facts.assets = { written: copied.status.counts.written, present: copied.status.counts.present, skipped: skippedAssets };
                }

                // Reached only for a walk that ended on an entry boundary and
                // holds a database, so every inlay part the file has is
                // complete; a part that is missing keeps its whole inlay out.
                // Additive, like the assets. A file another app opened is checked first: every part is read after the pass
                // that located it, so a file replaced meanwhile must stop the restore before an inlay is written.
                if (await openedFileChanged()) {
                    alertError(language.backupFileChangedWhileReading);
                    return refused();
                }
                if (sawInlayPart) {
                    // The inlays are written here, after the loop; their bytes move the line of this step.
                    progress.phase('files', null);
                }
                const inlayOutcome = await restoreCollectedInlays(inlayCollector, (done, total) => progress.bytes('files', done, total, null));
                if (inlayOutcome.changed) {
                    alertError(language.backupFileChangedWhileReading);
                    return refused();
                }
                skippedInlays.push(...inlayOutcome.skipped);
                facts.inlays = inlayOutcome;

                // The imported tree is the page's new profile, committed under
                // the write lock (the hold already holds it where there is one;
                // otherwise it is taken now, before the unsaved-edits check, the
                // commit-key read and the build). The commit keeps the state it
                // replaces as an earlier saved version.
                noteImportPhase('assets copied');
                const databaseEntry = store2Import.entry;
                if (!releaseExclusiveHold) {
                    releaseDbWriteLock = await dbWriteLock.acquire();
                }
                if (store2Import.boot !== null) {
                    // A boot import has no earlier saved state and no page to reload: the dispatch opens what was installed.
                    alertWait(language.backupRestoreLoading);
                    noteImportPhase('loading backup, boot');
                    // The reminders and scheduled runs are disarmed first: the questions of the index and the additive asset copy are
                    // done, and no other clear has run, so a failure leaves nothing of this import behind but the copied assets. The
                    // install still asks about incomplete items after it.
                    const bootSchedules = await disarmSchedulesForRestore();
                    if (bootSchedules.ok === false) {
                        console.error(bootSchedules.detail);
                        alertError(language.restoreSchedulesClearFailed(bootSchedules.detail));
                        return refused('schedule-arms-unwritable');
                    }
                    // The device consent clears land before the install starts.
                    importConsentOnBoot = true;
                    const bootConsent = await clearDeviceConsentForImport();
                    importConsent = bootConsent;
                    bootEnd = await commitBootImport({
                        target: store2Import.boot,
                        decode: () => readBinDatabaseTree(file, databaseEntry, facts.omitted),
                        stream: { file, entry: databaseEntry, omitted: facts.omitted },
                        reader: createBinImportReader(file, store2Import.index, store2Import.boot.readColdStorageItem),
                        onAccepted: (items) => { facts.incomplete = items; },
                    });
                    // Before the consent and skipped-asset notices: a kill while a notice waits must not show the interrupted text.
                    await markRestoreEnded(busy);
                    const bootOutcome: ImportConsentOutcome = bootEnd.kind === 'cancelled'
                        ? 'boot-cancelled'
                        : bootEnd.result.status === 'installed' ? 'boot-installed' : 'boot-kept';
                    const bootConsentNotices = settleDeviceConsent(bootConsent, bootOutcome).notices;
                    if (scheduleSealReleased(bootOutcome)) {
                        bootSchedules.release();
                    }
                    // Waits for a refusal message the install left on screen to be read first.
                    await showConsentNotices(bootConsentNotices);
                    // Only an install that landed has anything left out to report; each notice is awaited so the dispatch
                    // does not open the profile (or reload onto it) over an unread notice.
                    if (bootEnd.kind === 'finished' && bootEnd.result.status === 'installed') {
                        for (const notice of skippedNoticesOf(skippedAssets, skippedInlays, assetLimit)) {
                            await alertNormalWait(notice);
                        }
                    }
                    alertStore.set({ type: 'none', msg: '' });
                    if (bootEnd.kind === 'cancelled') {
                        return declined();
                    }
                    if (bootEnd.result.status === 'installed') {
                        facts.flushed = bootEnd.result.flushed;
                        facts.repair = bootEnd.result.repair;
                    }
                    const mapped = outcomeOfBootFinish(bootEnd.result);
                    return ended(mapped.outcome, mapped.cause);
                }
                if (store2Import.target === null) {
                    alertError(language.backupRestoreFailed);
                    return refused();
                }
                if (!await store2Import.guard.check()) {
                    return declined();
                }
                // The commit decodes the database and reads the units from the file again: it must still be the file that was walked.
                if (await openedFileChanged()) {
                    alertError(language.backupFileChangedWhileReading);
                    return refused();
                }
                progress.phase('load', language.backupRestoreLoading);
                noteImportPhase('loading backup');
                // The reminders and scheduled runs are disarmed first: the unsaved-edits and file-changed checks above are
                // done, and no other clear has run, so a failure leaves nothing of this import behind but the copied assets.
                // The commit still asks about incomplete items and checks busy after it.
                const pageSchedules = await disarmSchedulesForRestore();
                if (pageSchedules.ok === false) {
                    console.error(pageSchedules.detail);
                    alertError(language.restoreSchedulesClearFailed(pageSchedules.detail));
                    return refused('schedule-arms-unwritable');
                }
                // The device consent clears land before the commit, outside it (the old numbered backup shares the commit and
                // clears none).
                const pageConsent = await clearDeviceConsentForImport();
                importConsent = pageConsent;
                const end = await commitStore2Import({
                    target: store2Import.target,
                    busy,
                    decode: async () => withFirstSetupDone(await readBinDatabaseTree(file, databaseEntry, facts.omitted), completeFirstSetup),
                    stream: { file, entry: databaseEntry, omitted: facts.omitted, adjustRoot: (root) => withFirstSetupDone(root, completeFirstSetup) },
                    reader: createBinImportReader(file, store2Import.index),
                });
                switch (end.kind) {
                    case 'refused': {
                        const refusedNotices = settleDeviceConsent(pageConsent, 'page-refused').notices;
                        if (scheduleSealReleased('page-refused')) {
                            pageSchedules.release();
                        }
                        if (refusedNotices.length > 0) {
                            progress.leave();
                            // Waits for the refusal message to be read before the cleared-stores notice.
                            await showConsentNotices(refusedNotices);
                        }
                        return refused(end.cause);
                    }
                    case 'unconfirmed': {
                        // Which state is current is unknown: nothing may save from this page until a reload shows it.
                        const unconfirmedNotices = settleDeviceConsent(pageConsent, 'page-unconfirmed').notices;
                        writeLockStaysClosed = true;
                        progress.leave();
                        if (releaseExclusiveHold) {
                            await releaseExclusiveHold(true);
                        }
                        if (unconfirmedNotices.length > 0) {
                            await showConsentNotices(unconfirmedNotices);
                            // The notice replaced the wait the commit left; it returns for as long as the page is unusable.
                            alertWait(language.store2ImportUnconfirmed);
                        }
                        return ended('unknown');
                    }
                    case 'landed': {
                        restoreInstalled = true;
                        // Every seal stays until the reload; the notices go first, so the reload cannot take them away unread.
                        const landedConsentNotices = settleDeviceConsent(pageConsent, 'page-landed').notices;
                        writeLockStaysClosed = true;
                        facts.flushed = end.flushed;
                        facts.repair = end.repair;
                        facts.incomplete = end.incomplete;
                        // After the flags that keep the write lock closed, in the segment of the first notice.
                        progress.leave();
                        // Before the notices and the reload: announceStore2Import shows notices and then reloads, so the finally is too late.
                        await markRestoreEnded(busy);
                        await announceStore2Import(end, [...landedConsentNotices, ...skippedNoticesOf(skippedAssets, skippedInlays, assetLimit)], () => reloadOntoRestoredState(releaseExclusiveHold), restoreRouteNote(nativePlanned !== null, nativeOffered));
                        return ended('committed');
                    }
                }
            } catch (error) {
                console.error(error);
                if (restoreInstalled) {
                    if (importConsent !== null) {
                        // Landed: every seal stays until the reload, and nothing is shown.
                        settleDeviceConsent(importConsent, 'page-landed');
                    }
                    // The restored head already landed and the in-memory database is
                    // installed; a reload or restart is already in flight (or
                    // was attempted). Whatever failed after that must never be
                    // reported as "nothing happened" -- the write lock stays
                    // closed, since another write from this now-stale context
                    // must never follow a restore that already committed.
                    alertStore.set({
                        type: "wait",
                        msg: language.restoreSavedReloadOrRestart
                    });
                    return ended('committed');
                } else {
                    alertError(language.backupRestoreFailed);
                    if (importConsent !== null) {
                        // Which stores the commit reached is unknown: every seal stays, and the notice follows the failure message.
                        const threwNotices = settleDeviceConsent(importConsent, importConsentOnBoot ? 'boot-threw' : 'page-threw').notices;
                        if (threwNotices.length > 0) {
                            progress.leave();
                            await showConsentNotices(threwNotices);
                        }
                    }
                }
                if (bootEnd.kind === 'finished') {
                    // The dispatch is told this finished result, so the end names the same fact however the tail of the import threw.
                    const mapped = outcomeOfBootFinish(bootEnd.result);
                    return ended(mapped.outcome, mapped.cause);
                }
                return ended('failed');
            } finally {
                // First: a job still held here (a Cancel, a refusal, a throw) is closed before anything else is released. A
                // close Rust answers `busy` leaves the job flag set, which is right while the copy still runs.
                if (nativeJob !== null) {
                    await closeNativeJobQuietly(nativeJob);
                }
                // Every other reached end; a no-op when the landed or boot clear already ran. Before the busy entry ends.
                await markRestoreEnded(busy);
                if (!writeLockStaysClosed) {
                    if (releaseDbWriteLock) {
                        releaseDbWriteLock();
                    }
                    if (releaseExclusiveHold) {
                        await releaseExclusiveHold();
                    }
                }
            }
        };
        if (input === null) {
            // A file another app opened, or one the router picked: no picker. The busy entry is taken after the check above and ended however the restore leaves.
            const busy = beginBusy('backupLoad');
            void (async () => {
                let end: LocalBackupEnd = unfinished('failed');
                try {
                    end = await restoreSelectedFile(busy);
                } catch (error) {
                    console.error(error);
                    alertError(language.backupRestoreFailed);
                } finally {
                    busy.end();
                    boot?.done(bootEnd);
                    settle(end);
                }
            })();
            return pending;
        }
        // Registered on the picker's change event (never at picker open, which a cancelled pick never resolves), and ended however the restore leaves.
        input.onchange = async () => {
            const busy = beginBusy('backupLoad');
            // Stays `failed` only if the restore throws past its own handling, which then rejects this handler as before.
            let end: LocalBackupEnd = unfinished('failed');
            try {
                end = await restoreSelectedFile(busy);
            } finally {
                busy.end();
                boot?.done(bootEnd);
                settle(end);
            }
        };
        // A cancelled picker never fires `change`; the import ends so a boot can ask again and the returned promise settles.
        input.addEventListener('cancel', () => {
            boot?.done({ kind: 'cancelled' });
            settle(unfinished('canceled'));
        });

        input.click();
    } catch (error) {
        console.error(error);
        alertError(language.backupRestoreFailed)
        boot?.done({ kind: 'cancelled' });
        settle(unfinished('failed'));
    }
    return pending;
}
