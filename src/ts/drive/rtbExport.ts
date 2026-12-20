/**
 * The `.rtb` export (CHORE-128 S8): save first, then one streamed write of the units, the side data, the
 * inlays and the assets, then the manifest. It writes nothing to any store.
 *
 * Contracts:
 *  - Refusals (a read-only, non-store2 or session-less page) run before anything registers busy, opens a
 *    writer or saves.
 *  - The wrapped connection keys are read and confirmed once, before the seal derivation and the writer; a decline
 *    writes nothing, and after the writer opens no vault call is made (the section comes from that snapshot).
 *  - Saved Utility conversations that could not be read are named in one confirm right after the key confirm and before
 *    the seal derivation and the writer; a decline writes nothing, and with nothing to name nothing is asked.
 *  - The scheduled replies this device holds outside the database are counted after one intake pass, before the key snapshot, and
 *    named in one confirm after the conversation confirm and before the seal derivation and the writer; a decline writes nothing.
 *  - Every store2 unit read of the walk happens while this export's busy entry is registered, and before the
 *    first `s/`, `i/` or `a/` entry is written. The automatic collection pass neither starts nor continues
 *    past a batch while busy, so the walk never reads a unit a pass removed.
 *  - `saveFirst` completes before the walk starts and before the file's clock is read; whether the page was
 *    fully saved is read after it.
 *  - `saved` is reported only after the writer's `close()` resolved. After a cancel or a failure the writer is
 *    never closed; the S7 shell reports what became of the file. The walk's promise always settles before the
 *    export returns, so nothing keeps running inside the busy entry.
 *  - Secrets in side data stay plaintext inside the plain archive; a password seals the whole file (MC-687 item 6).
 *  - With a password the key derivation runs before the writer opens, so a failed derivation leaves no file. The
 *    sealing sink is finished only after the archive's last byte and before `close()`; a cancel or a failure leaves by
 *    throw before it, so no file carries a last-flag chunk unless the export ran to its end.
 *  - Every exit after the derivation (saved, declined, failed or cancelled) abandons the prepared seal, so the key
 *    and the sealing sink's held plaintext are zeroed whether or not a sink was ever taken.
 */
import { nativeExportJobActive } from './nativeExportFlag'
import { withBusy } from '../process/memory/busyActions'
import { holdVectorPersist } from '../process/memory/chroMemory/vectorPersist'
import { getDatabase, appVer } from '../storage/database.svelte'
import { getPageStorageMode, type PageStorageMode } from '../storage/pageStorageMode'
import { getAppStore, getAppStoreKind } from '../storage/store/appStore'
import type { ByteStore } from '../storage/store/contract'
import type { Store2Backend } from '../storage/store2/backend/types'
import { yieldToEventLoop } from '../storage/saveYield'
import { getStore2BootSession } from '../storage/store2/bootActive'
import type { Committer } from '../storage/store2/commit'
import type { KeyEnv } from '../storage/store2/format/keys'
import { exportClosure, type ExportClosure } from '../storage/store2/rtb/exportClosure'
import type { AssetsReferenced, ReferencedNotice } from '../storage/store2/rtb/referencedSet'
import { CONVERSATION_ROWS } from '../storage/store2/rtb/rows'
import { assetBatchWriteMode, isAssetBatchReadAvailable, listAssetsSized, readAssetBatch } from '../storage/tauriAssetBatch'
import { ANDROID_EXPORT_PIECE_BYTES, ANDROID_PIECE_SOURCE, exportAssetPieceSource, exportTauriPieceSource, nodeAssetPieceSource } from './assetPieces'
import { moduleCommitVerdict, isSaveClean, type LocalWriter } from '../globalApi.svelte'
import { legacyInlayStore, listAppInlayKeys, withInlayLock } from '../process/files/inlayStore'
import { ensureGestureForWriter, openWriterOutsideBusy, runExport, type ExportSession, type ExportShellCard } from './exportShell'
import { liveRtbExportConversations, type RtbExportConversations } from './exportConversations'
import { liveRtbExportKeys, type RtbExportKeys } from './exportKeys'
import { liveRtbExportScheduledReplies, type RtbExportScheduledReplies } from './exportScheduledReplies'
import { openInlay } from './inlayBackupExport'
import type { ExportOmitted, ExportOutcome } from './operationEnd'
import { CoalescingSink } from './rtb/coalescingSink'
import type { OmittedEntry } from './rtb/manifest'
import { passwordBytes } from './rtb/sealed/password'
import { DEFAULT_SEAL_PARAMS, type SealParams } from './rtb/sealed/policy'
import { prepareSeal, type PreparedSeal, type SealDeps } from './rtb/sealed/sealWriter'
import { CONNECTION_KEYS_ID } from './rtb/entryNames'
import { writeRtb, type RtbWriteResult, type SideInput } from './rtb/rtbWriter'
import { defaultSideBackends, readSideStores, type SideBackends } from './rtb/sideStores'
import { RTB_SIDE_TAGS } from './rtb/sideTags'
import { createUnitBridge } from './rtb/unitBridge'
import {
    listRtbAssets, livePlatform, openRtbWriter, rtbAssetInputs, rtbBackupFileName, rtbInlayInputs,
    type RtbAssetDeps, type RtbExportProgress, type RtbInlayDeps, type RtbPlatform, type RtbSectionContext,
} from './rtbExportSources'
import { liveBlockDeflater, type BlockDeflaterHandle } from './rtbBlockClient'
import { liveRtbNativeDeps, RtbNativeExport, rtbNativeAssetItems, type RtbNativeDeps } from './rtbNative'
import { saveFirst, SAVE_FIRST_BOUND_MS } from './storeRestore'
import type { ExportCancelToken } from '../exportCancel'

export type { RtbExportProgress } from './rtbExportSources'

/** The steps of the run's task card, by the ids the core reports; the entry owns their labels. */
export type RtbStep = 'prepare' | 'save' | 'units' | 'side' | 'inlays' | 'assets' | 'finish'

/** What a run with a task card needs from its caller: the card, and how a saved run ends on it. The core holds no text. */
export interface RtbExportCard {
    readonly def: ExportShellCard['def']
    /** A clean save shows `summary` on the done card; a save with a report closes the card and posts `notice`. */
    savedEnding(report: RtbExportReport): { summary: string[] } | { notice: string }
}

export interface RtbExportOptions {
    /** The run's task card. Without it the run is card-less: its progress is the wait dialog of `progressText`, and it posts no ending. */
    card?: RtbExportCard
    onProgress?: (event: RtbExportProgress) => void
    /**
     * The text the run's wait dialog shows for each progress event, in event order. Without it the run shows no wait
     * dialog, and so, on the web, offers no Cancel: the dialog is what carries the Cancel of the S7 shell's gate.
     */
    progressText?: (event: RtbExportProgress) => string
    /** The suggested name; `local-YYYYMMDD.rtb` of the device's local date when absent. */
    fileName?: string
    /**
     * Seals the file under this password. Text the sealed format refuses (empty, broken characters) makes the
     * guarded export reject with a TypeError before anything registers busy or opens; the caller validates first.
     */
    password?: string
}

export interface RtbExportDeps {
    pageMode(): PageStorageMode
    session(): { committer: Committer | null, backend: Store2Backend | null } | null
    openWriter(session: ExportSession, fileName: string): Promise<LocalWriter | null>
    /** `quiet` leaves out the save's own wait dialog; the card route shows its progress on the card instead. */
    saveFirst(quiet: boolean): Promise<void>
    isSaveClean(): boolean
    /** The commit verdict of each module of the page. */
    moduleVerdicts(): Array<'saved' | 'unsavable' | 'blocked'>
    store(): Promise<ByteStore>
    sideBackends: SideBackends
    assets: RtbAssetDeps
    inlays: RtbInlayDeps
    writerInfo: { app: string, version: string, build: string }
    platform(): RtbPlatform
    clock(): number
    keyEnv?: KeyEnv
    /**
     * The Keystore-wrapped connection keys: read and confirmed before the seal derivation and the writer, then written as the
     * connection-keys section. `null` only for a caller that has no keys to carry (the section is then left out); it is required
     * so a new caller cannot drop the confirm and the section by omission.
     */
    keys: RtbExportKeys | null
    /**
     * The saved Utility conversations this build could not read: named in one confirm after the key confirm and before the seal
     * derivation and the writer, and left out of the file. `null` only for a caller that has none to name; it is required so a new
     * caller cannot drop the confirm by omission.
     */
    conversations: RtbExportConversations | null
    /**
     * The scheduled replies this device holds outside the database: one intake pass runs first (bounded, cancellable), then one
     * confirm after the conversation confirm and before the seal derivation and the writer names them; a decline writes nothing.
     * `null` only for a caller that has none to name; it is required so a new caller cannot drop the confirm by omission.
     */
    scheduledReplies: RtbExportScheduledReplies | null
    /**
     * The deflater of this export's store2 blocks and other local-form entries, built once the writer is about to run;
     * it is terminated on every exit. Without it the blocks deflate on the calling thread.
     */
    blockDeflater?: (cancel: ExportCancelToken) => BlockDeflaterHandle
    /** Tests only: runs between two unit batches, inside the walk. */
    afterUnitBatch?: () => Promise<void>
    /** Tests only: the key-derivation cost and the injected seams of the seal; live uses the policy defaults. */
    seal?: { params: SealParams } & SealDeps
    /** Tests only: the largest body held whole, passed to the writer; live uses the writer's default. */
    bufferLimit?: number
    /** Tests only: entries per native `assets` call; live uses the route's own bound. */
    nativeBatchKeys?: number
    /** The native `.rtb` route (`rtbNative.ts`); absent where only the page route exists, as in a test without it. */
    native?: RtbNativeDeps
}

export type RtbExportRefusal = 'read-only' | 'not-store2' | 'no-session' | 'export-running'

export interface RtbExportReport {
    fileName: string
    length: number
    snapshotId: string
    createdAt: number
    committedAt: number
    unsavedExcluded: boolean
    /** Exactly the manifest's list. */
    omitted: OmittedEntry[]
    referencedNotices: ReferencedNotice[]
    oldInlayStoreUnlisted: boolean
    /** Connections whose wrapped key was first found unreadable after the confirm: no line was written for them. */
    keysLeftOutLate: string[]
    /** The tails of the omitted units that belong to a saved Utility conversation, so the notice words them as conversations. */
    conversationUnits: string[]
    /** The ids of the saved Utility conversations those units belong to, each once: the count the notice words. */
    conversationIds: string[]
    counts: { units: number, inlays: number, assets: number }
}

export type RtbExportResult =
    | { status: 'refused', reason: RtbExportRefusal }
    /** `report` is set only when the outcome is `saved`. */
    | { status: 'ended', outcome: ExportOutcome, report: RtbExportReport | null }

async function refusalOf(deps: RtbExportDeps): Promise<RtbExportRefusal | null> {
    // A native `.bin` job that may still write (one a previous page left included) refuses every new export first.
    if (nativeExportJobActive()) {
        return 'export-running'
    }
    const mode = deps.pageMode()
    if (mode.kind === 'read-only') {
        return 'read-only'
    }
    if (mode.kind !== 'store2') {
        return 'not-store2'
    }
    const session = deps.session()
    if (session === null || session.committer === null || session.backend === null) {
        return 'no-session'
    }
    return null
}

/**
 * Why the page would refuse an export now, without opening, saving or registering anything: the same check, in the
 * same order, as the first step of `runRtbExportGuarded`. A caller that asks before it prompts uses this.
 */
export async function rtbExportRefusal(deps: RtbExportDeps = liveRtbExportDeps()): Promise<RtbExportRefusal | null> {
    return await refusalOf(deps)
}

/** A side input whose first pull announces its section and checks for a cancel. */
function announcedSide(id: string, input: SideInput, context: RtbSectionContext): SideInput {
    if ('unreadable' in input) {
        return input
    }
    const records = input.records
    return {
        records: (async function* () {
            context.cancel.throwIfCancelled()
            context.onProgress({ phase: 'side', section: id })
            yield* records
        })(),
    }
}

function namesOf(omitted: readonly OmittedEntry[], kind: string): string[] {
    return omitted.filter((entry) => entry.kind === kind).map((entry) => entry.name)
}

function rowEntries(result: RtbWriteResult, id: string): number {
    return result.manifest.sections.find((row) => row.id === id)?.entries ?? 0
}

async function writeExport(deps: RtbExportDeps, options: RtbExportOptions, session: ExportSession, backend: Store2Backend, holder: { report: RtbExportReport | null }): Promise<ExportOutcome> {
    const emit = (event: RtbExportProgress): void => {
        options.onProgress?.(event)
        const text = options.progressText === undefined ? null : options.progressText(event)
        switch (event.phase) {
            case 'opening':
                session.progress.phase('prepare', text)
                break
            case 'saving':
                session.progress.phase('save', text)
                break
            case 'units':
                session.progress.phase('units', text)
                break
            case 'side':
                session.progress.phase('side', text)
                break
            case 'inlays':
                session.progress.count('inlays', event.done, event.total, text)
                break
            case 'assets':
                session.progress.count('assets', event.done, event.total, text)
                break
            case 'finishing':
                session.progress.phase('finish', text)
                break
        }
    }
    const fileName = options.fileName ?? rtbBackupFileName(new Date(deps.clock()))

    emit({ phase: 'opening' })
    session.cancel.throwIfCancelled()
    // The intake pass and its wait come first, so a reply it can import lands before the save and no wait sits between the last prompt and the writer.
    const scheduledReplies = deps.scheduledReplies === null ? null : await deps.scheduledReplies.leftOut(session)
    // The wrapped keys are read and confirmed before the seal derivation and every writer step, so a decline writes nothing
    // and no vault call is needed once the writer is open.
    const keySnapshot = deps.keys === null ? null : await deps.keys.snapshot()
    if (deps.keys !== null && keySnapshot !== null && !await deps.keys.confirm(session, keySnapshot)) {
        return { status: 'declined', cause: 'incomplete-data-declined' }
    }
    // Unreadable saved conversations are left out of the file; one confirm names them before anything is written.
    const unreadableConversations = deps.conversations === null ? [] : deps.conversations.unreadable()
    if (deps.conversations !== null && unreadableConversations.length > 0 && !await deps.conversations.confirm(session, unreadableConversations)) {
        return { status: 'declined', cause: 'incomplete-data-declined' }
    }
    if (deps.scheduledReplies !== null && scheduledReplies !== null && !await deps.scheduledReplies.confirm(session, scheduledReplies)) {
        return { status: 'declined', cause: 'incomplete-data-declined' }
    }
    session.cancel.throwIfCancelled()
    let seal: PreparedSeal | null = null
    // The native route of this export, or null for the page route; it holds nothing until the seal hook or the open runs.
    const native = RtbNativeExport.plan(deps.native, options.password !== undefined)
    // Taken after the save and released by the outer `finally`, so a cancel, a rejected store or a failed side read
    // leaves no hold behind; the vector records are read lazily inside `writeRtb`.
    let releaseVectorHold: (() => void) | null = null
    try {
        if (options.password !== undefined) {
            // The opening text paints before the derivation holds the thread, and the derivation precedes the writer so a
            // failed one leaves no file.
            await yieldToEventLoop()
            const { params, ...sealDeps } = deps.seal ?? { params: DEFAULT_SEAL_PARAMS }
            seal = await prepareSeal(options.password, params, native === null ? sealDeps : { ...sealDeps, onPayloadKey: native.onPayloadKey })
            session.cancel.throwIfCancelled()
        }
        await ensureGestureForWriter(session)
        const writer = await openWriterOutsideBusy(session, () => deps.openWriter(session, fileName))
        // A cancel that came while the writer opened has already aborted it; nothing else of the export may run.
        session.cancel.throwIfCancelled()
        if (writer === null) {
            return { status: 'declined', cause: 'save-dialog-cancelled' }
        }
        session.writer = writer

        emit({ phase: 'saving' })
        await deps.saveFirst(options.card !== undefined)
        // The vector cache writes nothing from here to the end of the export, so the section reads one stable folder set.
        releaseVectorHold = await holdVectorPersist()
        session.cancel.throwIfCancelled()
        const unsavedExcluded = !deps.isSaveClean() || deps.moduleVerdicts().some((verdict) => verdict !== 'saved')

        const store = await deps.store()
        const sides: Record<string, SideInput> = await readSideStores(deps.sideBackends)
        // A restore applies a line only to a connection whose envelope equals the line's, so a key typed since the stored frame
        // cannot be overwritten; building the lines after the save only makes the section as complete as the stored frame.
        const keyLines = deps.keys !== null && keySnapshot !== null ? deps.keys.lines(keySnapshot) : null
        if (keyLines !== null) {
            const records = keyLines.records
            sides[CONNECTION_KEYS_ID] = { records: (async function* () { yield* records })() }
        }
        const context: RtbSectionContext = { cancel: session.cancel, lateOmitted: [], onProgress: emit }
        const platform = deps.platform()
        const inlayState = { oldStoreUnlisted: false, unsupported: [] as string[] }

        const walk: { closure: ExportClosure | null, promise: Promise<void> | null, units: number } = { closure: null, promise: null, units: 0 }
        const bridge = createUnitBridge(() => {
            walk.promise = exportClosure(backend, {
                onUnits: async (batch) => {
                    walk.units += batch.length
                    await bridge.push(batch)
                },
                yield: async () => {
                    session.cancel.throwIfCancelled()
                    emit({ phase: 'units', units: walk.units })
                    await deps.afterUnitBatch?.()
                    // A cancel that came while the batch was handled stops the walk before it reads another one.
                    session.cancel.throwIfCancelled()
                },
            }).then(
                (closure) => {
                    walk.closure = closure
                    bridge.end()
                },
                (error: unknown) => {
                    bridge.fail(error)
                },
            )
        })
        const walked = (): ExportClosure => {
            if (walk.closure === null) {
                throw new Error('The unit walk had not finished when its result was needed.')
            }
            return walk.closure
        }

        async function* inlays() {
            yield* rtbInlayInputs(store, deps.inlays, walked().referenced.inlays, inlayState, context)
        }
        async function* assets() {
            yield* rtbAssetInputs(store, deps.assets, walked().referenced.assets, context)
        }

        // The native open comes after every read that can fail before a byte: nothing is written yet, so a refusal leaves the page
        // route (and its seal) untouched. After a successful open Rust seals and the page's seal is abandoned.
        const nativeWriter = native === null ? null : await native.open(writer, seal)
        const enc = seal === null || nativeWriter !== null ? null : seal.sink((sealed) => writer.write(sealed))
        const sink = new CoalescingSink((chunk) => (enc === null ? writer.write(chunk) : enc.write(chunk)))
        let result: RtbWriteResult
        // A cancel ends the worker at once, so a pending block deflate settles and rejects as cancelled.
        const blocks = deps.blockDeflater?.(session.cancel)
        if (blocks !== undefined) {
            session.cancel.onCancel(() => blocks.terminate())
        }
        try {
            result = await writeRtb({
                sink,
                deflate: blocks?.deflate,
                streamDeflate: blocks?.stream,
                writer: deps.writerInfo,
                clock: deps.clock,
                keyEnv: deps.keyEnv,
                bufferLimit: deps.bufferLimit,
                store2: {
                    units: bridge.iterable,
                    summary: () => {
                        const closure = walked()
                        const [tail, bytes, crc] = closure.root
                        return {
                            root: [tail, bytes, crc],
                            req: closure.req,
                            refs: closure.refRows,
                            units: closure.units,
                            omitted: closure.omitted.map(({ kind, name, reason }) => ({ kind, name, reason })),
                        }
                    },
                },
                late: () => ({
                    source: { device: { label: platform.label, platform: platform.platform }, committedAt: walked().committedAt, unsavedExcluded },
                    omitted: [...context.lateOmitted],
                }),
                sides: Object.fromEntries(Object.entries(sides).map(([id, input]) => [id, announcedSide(id, input, context)])),
                sideTags: RTB_SIDE_TAGS,
                inlays: inlays(),
                ...(nativeWriter === null
                    ? { assets: assets() }
                    : {
                        foreignAssets: rtbNativeAssetItems({
                            writer: nativeWriter,
                            batchKeys: deps.nativeBatchKeys,
                            cancel: session.cancel,
                            context,
                            flush: () => sink.flush(),
                            listing: async () => {
                                const listing = await listRtbAssets(store, deps.assets, walked().referenced.assets)
                                return { keys: listing.keys, sizes: listing.sized === null ? null : listing.sized.map((item) => item.size) }
                            },
                            pageReadable: (key) => pageAssetReadable(store, deps.assets, walked().referenced.assets, key, context),
                        }),
                    }),
            })
        } finally {
            blocks?.terminate()
            bridge.abort()
            await walk.promise
        }

        emit({ phase: 'finishing' })
        await sink.flush()
        nativeWriter?.checkPlain(result.length)
        if (enc !== null) {
            await enc.finish()
        }
        await writer.close()

        const closure = walked()
        const manifestOmitted = result.manifest.omitted
        const leftOutInlays = manifestOmitted
            .filter((entry) => entry.kind === 'inlay')
            .map((entry) => ({ id: entry.name, reason: inlayState.unsupported.includes(entry.name) ? 'unsupported' as const : 'unreadable' as const }))
        const omitted: ExportOmitted = {
            assets: namesOf(manifestOmitted, 'asset'),
            oversize: [],
            units: namesOf(manifestOmitted, 'unit'),
            inlays: leftOutInlays,
            oldStoreUnlisted: inlayState.oldStoreUnlisted,
            repaired: null,
        }
        holder.report = {
            fileName,
            length: nativeWriter !== null ? (nativeWriter.writtenLength ?? result.length) : enc === null ? result.length : enc.bytesWritten,
            snapshotId: result.snapshotId,
            createdAt: result.createdAt,
            committedAt: closure.committedAt,
            unsavedExcluded,
            omitted: [...manifestOmitted],
            referencedNotices: closure.referenced.notices,
            oldInlayStoreUnlisted: inlayState.oldStoreUnlisted,
            keysLeftOutLate: keyLines === null ? [] : [...keyLines.late],
            conversationUnits: closure.omitted.filter((entry) => CONVERSATION_ROWS.includes(entry.row)).map((entry) => entry.name),
            conversationIds: [...new Set(closure.omitted.flatMap((entry) => entry.conversation === undefined ? [] : [entry.conversation]))],
            // Writer v1 writes two entries per inlay (`i/*.meta` and `i/*.body`).
            counts: { units: closure.units, inlays: rowEntries(result, 'inlays') / 2, assets: rowEntries(result, 'assets') },
        }
        if (options.card !== undefined) {
            const ending = options.card.savedEnding(holder.report)
            if ('summary' in ending) {
                session.progress.done(ending.summary)
            } else {
                session.progress.notice('normal', ending.notice)
            }
        }
        return {
            status: 'saved',
            notices: [],
            suggestedName: fileName,
            omitted,
            inlays: { exported: rowEntries(result, 'inlays') / 2, leftOut: leftOutInlays, oldStoreUnlisted: inlayState.oldStoreUnlisted },
        }
    } finally {
        // Every exit wipes the payload key and the sealing sink's held plaintext; after a finished sink this wipes nothing more.
        seal?.abandon()
        releaseVectorHold?.()
        await native?.release()
    }
}

/**
 * Whether the page route reads one asset whole: the verdict for a key whose entry name the writer refuses, which the page
 * route names as left out for its name only when the read succeeded. The body is drained and dropped.
 */
async function pageAssetReadable(store: ByteStore, assets: RtbAssetDeps, referenced: AssetsReferenced, key: string, context: RtbSectionContext): Promise<boolean> {
    const only: AssetsReferenced = { mode: 'filter', holds: (name) => name === key && (referenced.mode === 'all' || referenced.holds(name)) }
    const scratch: RtbSectionContext = { cancel: context.cancel, lateOmitted: [], onProgress: () => { } }
    for await (const input of rtbAssetInputs(store, assets, only, scratch)) {
        for await (const piece of input.body) {
            void piece
        }
        return true
    }
    return false
}

/**
 * The guarded export: refusals, then the busy entry, then the S7 shell around the core. `withBusy` and `runExport`
 * are the production ones, so a test of this function exercises the real busy registry and shell.
 */
export async function runRtbExportGuarded(deps: RtbExportDeps, options: RtbExportOptions = {}): Promise<RtbExportResult> {
    if (options.password !== undefined) {
        const bytes = passwordBytes(options.password)
        if (typeof bytes === 'string') {
            throw new TypeError(`The backup password cannot be used: ${bytes}.`)
        }
        bytes.fill(0)
    }
    const reason = await refusalOf(deps)
    if (reason !== null) {
        return { status: 'refused', reason }
    }
    const backend = deps.session()?.backend
    if (backend === null || backend === undefined) {
        return { status: 'refused', reason: 'no-session' }
    }
    const holder: { report: RtbExportReport | null } = { report: null }
    const outcome = await withBusy('backupSave', (busy) => runExport((session) => writeExport(deps, options, session, backend, holder), busy, options.card ?? null))
    return { status: 'ended', outcome, report: outcome.status === 'saved' ? holder.report : null }
}

const ANDROID_EXPORT_READER_LIMITS = { budgetBytes: 8 * 1024 * 1024, maxFlights: 2 }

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

export function liveRtbExportDeps(): RtbExportDeps {
    return {
        pageMode: getPageStorageMode,
        session: getStore2BootSession,
        openWriter: openRtbWriter,
        saveFirst: (quiet) => (quiet ? saveFirst(SAVE_FIRST_BOUND_MS, { quiet: true }) : saveFirst(SAVE_FIRST_BOUND_MS)),
        isSaveClean,
        moduleVerdicts: () => (getDatabase().modules ?? []).map((module) => moduleCommitVerdict(module.id)),
        store: getAppStore,
        sideBackends: defaultSideBackends,
        assets: {
            listSized: async () => {
                if (!await assetBatchReadUsable()) {
                    return null
                }
                try {
                    return await listAssetsSized()
                } catch (error) {
                    console.error(error)
                    return null
                }
            },
            readBatch: (keys) => readAssetBatch(keys),
            readerLimits: assetBatchWriteMode() === 'b64' ? ANDROID_EXPORT_READER_LIMITS : {},
            pieceSource: exportAssetPieceSource,
        },
        inlays: {
            legacyKeys: () => legacyInlayStore.keys(),
            appIds: async (store) => (await listAppInlayKeys(store)).ids,
            open: openInlay,
            withLock: withInlayLock,
            options: async () => {
                const tauri = await exportTauriPieceSource()
                const node = tauri === null ? await nodeAssetPieceSource() : null
                return {
                    streaming: tauri !== null,
                    openPieces: node?.open,
                    pieceBytes: tauri === ANDROID_PIECE_SOURCE ? ANDROID_EXPORT_PIECE_BYTES : undefined,
                }
            },
        },
        writerInfo: { app: 'risutanium', version: appVer, build: import.meta.env.MODE },
        platform: livePlatform,
        clock: Date.now,
        keys: liveRtbExportKeys(),
        conversations: liveRtbExportConversations(),
        scheduledReplies: liveRtbExportScheduledReplies(),
        blockDeflater: liveBlockDeflater,
        native: liveRtbNativeDeps(async () => {
            try {
                return await getAppStoreKind() === 'tauri'
            } catch {
                return false
            }
        }),
    }
}

export function exportRtb(options: RtbExportOptions = {}): Promise<RtbExportResult> {
    return runRtbExportGuarded(liveRtbExportDeps(), options)
}
