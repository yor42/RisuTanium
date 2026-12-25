import { alertError, alertWait } from '../alert'
import { language } from 'src/lang'
import { noteAndSettleAssetWrite, noteAssetWrittenThisPage } from '../globalApi.svelte'
import { playToneForPageCopy, type BusyHandle } from '../process/memory/busyActions'
import { InlayUnreadableError, inlayAttachmentLimit, withInlayLock, writeAppInlay, type InlayAsset } from '../process/files/inlayStore'
import { inlayMetaKey } from '../process/files/inlayKeys'
import { createYieldBudget, yieldToEventLoop, type YieldBudget } from '../storage/saveYield'
import { MEASURE } from '../process/memory/measureFlag'
import { isAppStorageFull } from '../storage/appStorageFull'
import { assetDeletionSettled } from '../storage/assetDeleteHold'
import { getAppStore } from '../storage/store/appStore'
import type { ByteStore, PieceWriter } from '../storage/store/contract'
import { StoreInvalidKeyError, UploadCapacityError, UploadGoneError } from '../storage/store/errors'
import { NodeHttpError } from '../storage/store/nodeHttpStore'
import { CHUNK_MAX } from '../storage/tauriByteTransport'
import type { RestoreAssetPipeline } from './assetBatchPipeline'
import { refuseBackupLoadWhileBusy } from './backupWorkGuard'
import { createRestoreAssetPipeline, restoreAssetPipelineMode } from './backuplocal'
import type { InlayRestoreResult, InlaySkipped } from './inlayBackupImport'
import { assetCopyRunning, runNativeRtbAssets, type NativeContentLink } from './nativeRtbRestore'
import { markRestoreStarted } from './restoreMarker'
import { unescAssetName } from './rtb/assetName'
import { crc32Final, crc32Update, CRC32_INIT } from './rtb/crc32Running'
import { decodeInlayMeta, type InlayPair } from './rtb/inlayEntries'
import { RtbCouldNotReadError, type RangeSource } from './rtb/rangeSource'
import { copyRanges } from './rtb/readAheadSource'
import { RtbSealedAuthError } from './rtb/sealed/errors'
import { readEntry, type ContainerFinding } from './rtb/zip64Reader'
import {
    noteRtbCopyEntries,
    noteRtbCopyStage,
    readRtbCopyNativeStatus,
    resetRtbCopyTimersAndNative,
    rtbCopyLogPage,
    rtbCopyResetGeneration,
    rtbCopySeriesSnapshot,
} from './rtbCopyTimers'
import { noteRestoreLogError, startRestoreLog, stopRestoreLog, type RestoreLogProgress } from './rtbRestoreLog'
import type { RestoreHold } from './rtbRestoreHold'
import type { RestorePlan } from './rtbRestorePlan'

/**
 * The copy stage of a `.rtb` restore (CHORE-128 S12a-1): the file's assets (C1) and inlays (C2) are written to the page's
 * stores before anything of the profile is committed. It never releases the hold; the caller's exit does. It shows its own
 * stop message, with the line that names what was already copied where the message does not say so itself, and resolves
 * with `shown: true`. Handled stops resolve `nothing-replaced`; an unexpected throw resolves `failed`. It does not reject
 * through its own handling.
 *
 * Invariants:
 * - Every `assets/` key is noted as written this page, and the deletion in flight settled, before its first read or write
 *   (the CHORE-830 contract), so the sweep never deletes under the copy.
 * - An entry's bytes reach their final key only after the entry's CRC-32 matched: the small path writes after `readEntry`
 *   returned `ok`, and the large path finishes its writer only then and aborts it otherwise.
 * - Nothing is written to the profile here, and no write of this stage is a commit.
 * - No asset copy starts while either native slot is copying (rule 7, checked right after the busy check). On a plain content
 *   link (a sealed one with its key handoff) Rust may copy the assets (`runNativeRtbAssets`); the in-page copy takes over only when the job is proven gone, and
 *   the asset pipeline is made after the native outcome, never before.
 * - The asset copy reads through at most one read-ahead source, made for that call (when the plan's source offers one) and
 *   dropped when it ends, so a window never serves bytes fetched for an earlier copy.
 */

/** An asset the restore left out, in the shape the notice builder reads. */
export interface SkippedAssetFact {
    name: string
    reason: 'invalidName' | 'tooLarge'
}

export interface RtbInstallFacts {
    assetsWritten: number
    /** The plan's equal hash names plus the literal names whose CRC-32 matched at the copy. */
    assetsPresent: number
    skippedAssets: readonly SkippedAssetFact[]
    inlays: InlayRestoreResult
}

export type RtbCopyCause = 'busy' | 'no-writer' | 'corrupt-entry' | 'could-not-read' | 'node-refused' | 'write-failed'

export type CopyEnd =
    | { kind: 'copied', facts: RtbInstallFacts }
    | { kind: 'stopped', outcome: 'nothing-replaced' | 'failed', cause: RtbCopyCause, facts: RtbInstallFacts, shown: boolean }

/** The part of the plan this stage reads. */
export type RtbCopyPlan = Pick<RestorePlan, 'source' | 'index' | 'assets' | 'inlays' | 'native' | 'nativeSealed'>
export type RtbCopyHold = Pick<RestoreHold, 'busy'>
export type RtbAssetPipeline = Pick<RestoreAssetPipeline, 'batchBytes' | 'failure' | 'add' | 'drain' | 'invalidAssets' | 'stopStreams'>

/** The calls the copy makes outside the file; tests replace them to observe order and to keep the page out of it. */
export interface RtbCopyDeps {
    store(): Promise<ByteStore>
    createPipeline(): Promise<RtbAssetPipeline | null>
    noteAndSettle(key: string): Promise<void>
    refuseWhileBusy(own: BusyHandle): boolean
    /** Whether an asset copy runs in either native slot (rule 7). Required: a copy that skips it cannot start. */
    assetJobs(): Promise<boolean>
    /** Whether this page offers the native copy at all (the asset pipeline mode is not `none`). Required for the same reason. */
    nativeOffered(): Promise<boolean>
    /**
     * Closes a finished or never-started native `.rtb` job an earlier page left in the slot, after every refusal and before the
     * marker is set. It never throws and never refuses a run. Only the start-up shell passes the real closer; the default does nothing.
     */
    closeEndedNative(): Promise<void>
    /** Called right before assets are copied inside the page, never for a native copy (`playToneForPageCopy`). */
    playToneForPageCopy(own: BusyHandle): void
    inlayLimit(type: InlayAsset['type'] | undefined): number
    /** The largest entry compared by CRC-32 and, without a pipeline, written whole. */
    chunkMax: number
    yieldBudget(): YieldBudget
    /**
     * Reports the bytes copied so far out of the total, at each entry's end and at each chunk of the entry being read, in
     * place of the percent wait. Without it the copy reports only through `wait`, at whole-file percent changes.
     */
    bytes?(done: number, total: number): void
    error(text: string): void
    wait(text: string): void
}

const RESTORE_YIELD_INTERVAL_MS = 50
const SHOWN_NAME_CHARS = 100

function realCopyDeps(): RtbCopyDeps {
    return {
        store: getAppStore,
        createPipeline: createRestoreAssetPipeline,
        noteAndSettle: noteAndSettleAssetWrite,
        refuseWhileBusy: (own) => refuseBackupLoadWhileBusy(own),
        assetJobs: assetCopyRunning,
        nativeOffered: async () => await restoreAssetPipelineMode() !== 'none',
        closeEndedNative: async () => { },
        playToneForPageCopy,
        inlayLimit: (type) => inlayAttachmentLimit(type),
        chunkMax: CHUNK_MAX,
        yieldBudget: () => createYieldBudget({ budgetMs: RESTORE_YIELD_INTERVAL_MS, yieldFn: yieldToEventLoop }),
        error: alertError,
        wait: alertWait,
    }
}

/** A stop's message with the line that names what the copy already left on this device. */
export function withCopiedKept(text: string): string {
    return `${text}\n\n${language.rtbRestoreCopiedKept}`
}

function shownName(name: string): string {
    return name.length > SHOWN_NAME_CHARS ? `${name.slice(0, SHOWN_NAME_CHARS)}...` : name
}

/** A handled stop: what to show and how the restore ends. `text` already holds the copied-kept wording when `kept` is false. */
interface Halt {
    cause: RtbCopyCause
    text: string
    kept: boolean
}

interface CopyCounts {
    submitted: number
    equal: number
    skipped: SkippedAssetFact[]
    inlaysWritten: number
    inlaysSkipped: InlaySkipped[]
}

interface CopyState extends CopyCounts {
    plan: RtbCopyPlan
    deps: RtbCopyDeps
    store: ByteStore
    open(key: string): PieceWriter
    pipeline: RtbAssetPipeline | null
    isNode: boolean
    totalBytes: number
    doneBytes: number
    lastPercent: number
}

function freshCounts(): CopyCounts {
    return { submitted: 0, equal: 0, skipped: [], inlaysWritten: 0, inlaysSkipped: [] }
}

function factsOf(plan: RtbCopyPlan, state: CopyCounts): RtbInstallFacts {
    const skippedAssets: SkippedAssetFact[] = [
        ...plan.assets.uncreatable.map((item) => ({ name: item.key, reason: 'invalidName' as const })),
        ...plan.assets.oversize.map((item) => ({ name: item.key, reason: 'tooLarge' as const })),
        ...state.skipped,
    ]
    const inlayLimit = plan.inlays.limit ?? undefined
    return {
        assetsWritten: state.submitted,
        assetsPresent: plan.assets.present + state.equal,
        skippedAssets,
        inlays: {
            written: state.inlaysWritten,
            skipped: [...plan.inlays.oversize.map((pair): InlaySkipped => ({ label: pair.id, reason: 'tooLarge', limit: inlayLimit })), ...state.inlaysSkipped],
            changed: false,
        },
    }
}

/** The facts of a restore that landed, copied so the caller owns the lists. The install stage builds them after its commit returns. */
export function landedFactsOf(facts: RtbInstallFacts): RtbInstallFacts {
    return {
        assetsWritten: facts.assetsWritten,
        assetsPresent: facts.assetsPresent,
        skippedAssets: facts.skippedAssets.map((item) => ({ ...item })),
        inlays: { ...facts.inlays, skipped: facts.inlays.skipped.map((item) => ({ ...item })) },
    }
}

function showStop(deps: RtbCopyDeps, text: string): boolean {
    try {
        deps.error(text)
        return true
    } catch (error) {
        console.error(error)
        return false
    }
}

function progress(state: CopyState, bytes: number): void {
    state.doneBytes += bytes
    if (state.totalBytes <= 0) {
        return
    }
    if (state.deps.bytes !== undefined) {
        state.deps.bytes(state.doneBytes, state.totalBytes)
        return
    }
    const percent = Math.min(100, Math.floor(state.doneBytes * 100 / state.totalBytes))
    if (percent !== state.lastPercent) {
        state.lastPercent = percent
        state.deps.wait(language.rtbRestoreCopying(percent))
    }
}

/** A chunk of the entry being copied was read: only a run that reports bytes moves its line inside an entry. */
function reading(state: CopyState, readOfEntry: number): void {
    if (state.deps.bytes === undefined || state.totalBytes <= 0) {
        return
    }
    state.deps.bytes(Math.min(state.doneBytes + readOfEntry, state.totalBytes), state.totalBytes)
}

/** A chunk of an inlay body was written: the second half of its share of the line, never past the inlay's bytes. */
function writing(state: CopyState, bodySize: number, written: number, total: number): void {
    if (total <= 0) {
        return
    }
    const readHalf = Math.floor(bodySize / 2)
    const share = Math.floor(Math.min(written, total) * (bodySize - readHalf) / total)
    reading(state, readHalf + share)
}

/**
 * A chunk of a sealed file failed authentication during the copy: the bytes on disk are not the ones that were sealed. It
 * stops like a corrupt entry with the damaged text (MC-2531).
 */
function damagedChunk(error: RtbSealedAuthError): Halt {
    console.error(error)
    return { cause: 'corrupt-entry', text: language.rtbRestoreDamaged, kept: true }
}

/** What a failed write means: a name the store refuses is skipped, a Node refusal stops, anything else is unexpected. */
function classifyWriteError(state: CopyState, error: unknown, name: string, whole: boolean): Halt | null {
    if (error instanceof RtbSealedAuthError) {
        return damagedChunk(error)
    }
    if (error instanceof RtbCouldNotReadError) {
        console.error(error)
        return { cause: 'could-not-read', text: language.backupFileChangedWhileReading, kept: false }
    }
    if (error instanceof StoreInvalidKeyError) {
        console.error(error)
        state.skipped.push({ name, reason: 'invalidName' })
        return null
    }
    if (state.isNode) {
        if (error instanceof NodeHttpError && error.status === 413 && (!whole || error.operation === 'write')) {
            console.error(error)
            return { cause: 'node-refused', text: language.restoreAssetRefusedTooLarge(shownName(name)), kept: false }
        }
        if (error instanceof UploadGoneError || error instanceof UploadCapacityError) {
            console.error(error)
            return { cause: 'node-refused', text: language.restoreAssetUploadStopped(shownName(name)), kept: false }
        }
    }
    throw error
}

const corruptEntry = (finding: ContainerFinding): Halt => {
    console.error(finding)
    return { cause: 'corrupt-entry', text: language.rtbRestoreDamaged, kept: true }
}

/** Whether the target already holds the entry's bytes: the same length and the same CRC-32. A failed read is "not equal". */
async function targetHolds(state: CopyState, key: string, size: number, crc: number): Promise<boolean> {
    try {
        const held = (await state.store.read(key)).bytes
        return held !== null && held.length === size && crc32Final(crc32Update(CRC32_INIT, held)) === crc
    } catch (error) {
        console.error(error)
        return false
    }
}

async function writeSmall(state: CopyState, source: RangeSource, i: number, key: string, name: string): Promise<Halt | null> {
    const { plan } = state
    const size = plan.index.entry(i).uncompressedSize
    const data = new Uint8Array(size)
    let at = 0
    const entryStarted = MEASURE ? performance.now() : 0
    try {
        const read = await readEntry(source, plan.index, i, (chunk) => {
            const sinkStarted = MEASURE ? performance.now() : 0
            if (at + chunk.length > size) {
                throw new RangeError(`the entry ${name} delivered more than its ${size} bytes`)
            }
            data.set(chunk, at)
            at += chunk.length
            reading(state, at)
            if (MEASURE) {
                noteRtbCopyStage('sink', performance.now() - sinkStarted)
            }
        })
        if (MEASURE) {
            noteRtbCopyStage('entry', performance.now() - entryStarted)
        }
        if (read.ok === false) {
            return corruptEntry(read.finding)
        }
    } catch (error) {
        return classifyWriteError(state, error, name, false)
    }
    const addStarted = MEASURE ? performance.now() : 0
    try {
        if (state.pipeline !== null) {
            await state.pipeline.add({ key, name, index: i, data })
        } else {
            await state.store.write(key, data, 'unconditional')
        }
        state.submitted++
    } catch (error) {
        return classifyWriteError(state, error, name, true)
    } finally {
        if (MEASURE) {
            noteRtbCopyStage('addWait', performance.now() - addStarted)
        }
    }
    return null
}

async function writeLarge(state: CopyState, source: RangeSource, i: number, key: string, name: string): Promise<Halt | null> {
    const { plan } = state
    // Entries that fold to one key are written in file order: what the pipeline holds lands first.
    await state.pipeline?.drain()
    let writer: PieceWriter
    try {
        writer = state.open(key)
    } catch (error) {
        return classifyWriteError(state, error, name, false)
    }
    let readOfEntry = 0
    try {
        const read = await readEntry(source, plan.index, i, (chunk) => {
            const written = writer.write(chunk.slice())
            readOfEntry += chunk.length
            reading(state, readOfEntry)
            return written
        })
        if (read.ok === false) {
            await writer.abort()
            return corruptEntry(read.finding)
        }
        await writer.finish()
        state.submitted++
    } catch (error) {
        await writer.abort()
        return classifyWriteError(state, error, name, false)
    }
    return null
}

async function copyAssets(state: CopyState): Promise<Halt | null> {
    const { plan, deps, pipeline } = state
    const smallLimit = pipeline?.batchBytes ?? deps.chunkMax
    const budget = deps.yieldBudget()
    let halt: Halt | null = null
    if (MEASURE) {
        resetRtbCopyTimersAndNative()
    }
    try {
        const source = plan.source.windowed?.(copyRanges(plan.index, plan.assets.copy)) ?? plan.source
        for (let n = 0; n < plan.assets.copy.length && halt === null; n++) {
            if (pipeline?.failure) {
                break
            }
            const i = plan.assets.copy[n]
            const entry = plan.index.entry(i)
            const name = unescAssetName(entry.name.slice(2))
            if (name === null) {
                throw new TypeError(`${entry.name} is not a canonical asset entry name.`)
            }
            const key = `assets/${name}`
            await deps.noteAndSettle(key)
            if (plan.assets.mode[n] === 1 && entry.uncompressedSize <= deps.chunkMax && await targetHolds(state, key, entry.uncompressedSize, entry.crc)) {
                state.equal++
            } else {
                halt = entry.uncompressedSize <= smallLimit
                    ? await writeSmall(state, source, i, key, name)
                    : await writeLarge(state, source, i, key, name)
            }
            progress(state, entry.uncompressedSize)
            const yieldStarted = MEASURE ? performance.now() : 0
            await budget.maybeYield()
            if (MEASURE) {
                noteRtbCopyStage('yield', performance.now() - yieldStarted)
                noteRtbCopyEntries(n + 1)
            }
        }
    } finally {
        // Every way out waits for the batches in flight, so no message shows over a write still running.
        if (pipeline !== null) {
            await pipeline.drain()
            const refused = pipeline.invalidAssets()
            for (const asset of refused) {
                state.skipped.push({ name: asset.name, reason: 'invalidName' })
            }
            state.submitted -= refused.length
        }
    }
    if (halt === null && pipeline?.failure) {
        throw pipeline.failure.error
    }
    return halt
}

function inlayTypeOf(fields: Record<string, unknown>): InlayAsset['type'] | undefined {
    const type = fields.type
    return type === 'image' || type === 'video' || type === 'audio' || type === 'signature' ? type : undefined
}

async function readWhole(state: CopyState, name: string): Promise<{ kind: 'ok', bytes: Uint8Array } | { kind: 'halt', halt: Halt }> {
    const { plan } = state
    const found = plan.index.find(name)
    if (found.length !== 1) {
        return { kind: 'halt', halt: { cause: 'could-not-read', text: language.backupFileChangedWhileReading, kept: false } }
    }
    const parts: Uint8Array[] = []
    let total = 0
    try {
        const read = await readEntry(plan.source, plan.index, found[0], (chunk) => {
            parts.push(chunk.slice())
            total += chunk.length
        })
        if (read.ok === false) {
            return { kind: 'halt', halt: corruptEntry(read.finding) }
        }
    } catch (error) {
        if (error instanceof RtbSealedAuthError) {
            return { kind: 'halt', halt: damagedChunk(error) }
        }
        if (error instanceof RtbCouldNotReadError) {
            console.error(error)
            return { kind: 'halt', halt: { cause: 'could-not-read', text: language.backupFileChangedWhileReading, kept: false } }
        }
        throw error
    }
    const bytes = new Uint8Array(total)
    let at = 0
    for (const part of parts) {
        bytes.set(part, at)
        at += part.length
    }
    return { kind: 'ok', bytes }
}

async function copyInlay(state: CopyState, pair: InlayPair, ordinal: number): Promise<Halt | null> {
    const { plan, deps } = state
    const meta = await readWhole(state, pair.metaName)
    if (meta.kind === 'halt') {
        return meta.halt
    }
    const decoded = decodeInlayMeta(meta.bytes, pair.bodySize)
    if (decoded.kind === 'damaged') {
        // The directory was verified before the copy, so a meta that no longer decodes means the file changed.
        console.error(decoded.reason)
        return { cause: 'could-not-read', text: language.backupFileChangedWhileReading, kept: false }
    }
    const fields = decoded.meta
    const unknownCount = Object.keys(fields.unknown).length
    if (unknownCount > 0) {
        console.warn(`Inlay ${ordinal} of the backup carries ${unknownCount} meta field(s) this version does not restore.`)
    }
    const limit = deps.inlayLimit(inlayTypeOf(fields.fields))
    if (pair.bodySize > limit) {
        state.inlaysSkipped.push({ label: pair.id, reason: 'tooLarge', limit })
        return null
    }
    if (inlayMetaKey(pair.id) === null) {
        state.inlaysSkipped.push({ label: pair.id, reason: 'notStored' })
        return null
    }
    const bodyIndex = plan.index.find(pair.bodyName)
    if (bodyIndex.length !== 1) {
        return { cause: 'could-not-read', text: language.backupFileChangedWhileReading, kept: false }
    }
    const pieces: Blob[] = []
    let readOfBody = 0
    try {
        const read = await readEntry(plan.source, plan.index, bodyIndex[0], (chunk) => {
            pieces.push(new Blob([chunk.slice()]))
            readOfBody += chunk.length
            // The inlay's share of the line moves half while the body is read and half while it is written.
            reading(state, Math.floor(readOfBody / 2))
        })
        if (read.ok === false) {
            return corruptEntry(read.finding)
        }
    } catch (error) {
        if (error instanceof RtbSealedAuthError) {
            return damagedChunk(error)
        }
        if (error instanceof RtbCouldNotReadError) {
            console.error(error)
            return { cause: 'could-not-read', text: language.backupFileChangedWhileReading, kept: false }
        }
        throw error
    }
    const body = new Blob(pieces, { type: fields.repr === 'blob' ? fields.mime : '' })
    try {
        const textRepr = fields.repr === 'blob' ? undefined : fields.repr
        await withInlayLock(pair.id, async () => {
            await writeAppInlay(state.store, pair.id, { ...fields.fields, data: body }, { textRepr, onProgress: (written, total) => writing(state, pair.bodySize, written, total) })
        })
        state.inlaysWritten++
    } catch (error) {
        console.error(error)
        if (error instanceof InlayUnreadableError) {
            return { cause: 'could-not-read', text: language.backupFileChangedWhileReading, kept: false }
        }
        state.inlaysSkipped.push({ label: pair.id, reason: isAppStorageFull(error) ? 'deviceFull' : 'notStored' })
    }
    return null
}

async function copyInlays(state: CopyState): Promise<Halt | null> {
    const budget = state.deps.yieldBudget()
    const { copy } = state.plan.inlays
    for (let n = 0; n < copy.length; n++) {
        const halt = await copyInlay(state, copy[n], n)
        if (halt !== null) {
            return halt
        }
        progress(state, copy[n].bodySize)
        await budget.maybeYield()
    }
    return null
}

/**
 * The content link the native copy reads the file by, when every check of the decision holds, else null and the in-page copy
 * runs with no native call: a content link, no Node asset limit, the page offers the native route, there is an asset to copy,
 * and a verified plan's asset entries are stored or deflated, both of which the native copy handles (any other method or an
 * unequal stored size makes the file damaged before a plan exists, and the native ingest refuses them as a backstop). A null
 * answer wipes the sealed file's payload key, which only the native copy may take.
 */
async function nativeLinkOf(plan: RtbCopyPlan, all: RtbCopyDeps): Promise<NativeContentLink | null> {
    const link = await nativeLinkDecision(plan, all)
    if (link === null) {
        plan.nativeSealed?.wipe()
    }
    return link
}

async function nativeLinkDecision(plan: RtbCopyPlan, all: RtbCopyDeps): Promise<NativeContentLink | null> {
    const link = plan.native
    if (link?.kind !== 'contentUri' || plan.assets.limit !== null) {
        return null
    }
    if (!await all.nativeOffered()) {
        return null
    }
    if (plan.assets.copy.length === 0) {
        return null
    }
    return link
}

/**
 * The asset half of the copy by Rust. `fallback`: `start` was never accepted and the job is gone, so the in-page copy may run
 * over the same state. `done`: the counts and the invalid names are in the state and the job is closed. A `Halt` is a handled
 * stop; a throw (a failed copy, a vanished job, a count that does not cover the plan, a page-side throw) reaches the copy's
 * own catch, after the driver settled who owns the job.
 */
async function copyAssetsNative(state: CopyState, link: NativeContentLink): Promise<'fallback' | 'done' | Halt> {
    const { plan, deps } = state
    const total = plan.assets.copyBytes
    let reported = 0
    // The line moves by the bytes the driver reports beyond what it already moved; a repeated or smaller report moves nothing.
    const reportTo = (bytes: number): void => {
        const delta = Math.min(bytes, total) - reported
        if (delta > 0) {
            reported += delta
            progress(state, delta)
        }
    }
    // A sealed file's native open names the file as stored, not its decrypted size.
    const end = await runNativeRtbAssets(link, plan, plan.nativeSealed?.outerSize ?? plan.source.size, deps.chunkMax, {
        onBytes: reportTo,
        noteWritten: noteAssetWrittenThisPage,
        deletionSettled: assetDeletionSettled,
    })
    if (end.kind === 'fallback') {
        return 'fallback'
    }
    if (end.kind === 'busy') {
        return { cause: 'busy', text: language.backupLoadWorkInProgress, kept: false }
    }
    if (end.state === 'changed' || end.state === 'sourceRead') {
        return { cause: 'could-not-read', text: language.backupFileChangedWhileReading, kept: false }
    }
    if (end.state === 'corrupt') {
        return { cause: 'corrupt-entry', text: language.rtbRestoreDamaged, kept: true }
    }
    state.submitted = end.status.counts.written
    state.equal = end.status.counts.present
    for (const row of end.invalid) {
        const name = unescAssetName(plan.index.name(row.entry).slice(2))
        if (name === null) {
            throw new TypeError(`${plan.index.name(row.entry)} is not a canonical asset entry name.`)
        }
        state.skipped.push({ name, reason: 'invalidName' })
    }
    if (end.status.flushFailed) {
        console.warn('The native restore could not flush the copied assets to disk.')
    }
    reportTo(total)
    return 'done'
}

/** Where the copy's state is visible to the measurement recorder's timer; filled once the state exists. */
interface CopyProgressBox {
    state: CopyState | null
}

function progressOf(box: CopyProgressBox): RestoreLogProgress {
    const state = box.state
    if (state === null) {
        return { entries: 0, bytes: 0 }
    }
    return {
        entries: state.submitted + state.equal + state.skipped.length + state.inlaysWritten + state.inlaysSkipped.length,
        bytes: state.doneBytes,
    }
}

/**
 * The copy, with the measurement recorder around it in a measurement build. The recorder is never awaited and guards
 * itself; a normal build calls the body directly. The recorder reads the timers only through the functions passed here. The
 * early return and the gated timer exports keep the recorder's and the timers' names out of a normal build; empty stub
 * functions of the timers remain.
 */
export async function copyRtbEntries(plan: RtbCopyPlan, hold: RtbCopyHold, deps: Partial<RtbCopyDeps> = {}): Promise<CopyEnd> {
    if (!MEASURE) {
        return copyRtbEntriesUnlogged(plan, hold, deps)
    }
    const box: CopyProgressBox = { state: null }
    if (MEASURE) {
        startRestoreLog(
            () => ({ assets: plan.assets.copy.length, inlays: plan.inlays.copy.length, bytesTotal: plan.assets.copyBytes + plan.inlays.copyBytes, sourceSize: plan.source.size }),
            () => progressOf(box),
            { page: rtbCopyLogPage, series: rtbCopySeriesSnapshot, native: readRtbCopyNativeStatus, generation: rtbCopyResetGeneration },
        )
    }
    let end: CopyEnd
    try {
        end = await copyRtbEntriesUnlogged(plan, hold, deps, box)
    } catch (error) {
        if (MEASURE) {
            noteRestoreLogError(error)
            stopRestoreLog('threw')
        }
        throw error
    }
    if (MEASURE) {
        stopRestoreLog(end)
    }
    return end
}

async function copyRtbEntriesUnlogged(plan: RtbCopyPlan, hold: RtbCopyHold, deps: Partial<RtbCopyDeps>, box?: CopyProgressBox): Promise<CopyEnd> {
    const all: RtbCopyDeps = { ...realCopyDeps(), ...deps }
    let state: CopyState | null = null
    const stop = (outcome: 'nothing-replaced' | 'failed', cause: RtbCopyCause, text: string, shown: boolean | null): CopyEnd => ({
        kind: 'stopped',
        outcome,
        cause,
        facts: factsOf(plan, state ?? freshCounts()),
        shown: shown ?? showStop(all, text),
    })
    try {
        // C0: nothing is written before these checks.
        if (all.refuseWhileBusy(hold.busy)) {
            // The refusal showed its own message.
            return stop('nothing-replaced', 'busy', '', true)
        }
        // Rule 7: no asset copy starts while either native slot is copying, whoever started it.
        if (await all.assetJobs()) {
            return stop('nothing-replaced', 'busy', language.backupLoadWorkInProgress, null)
        }
        const store = await all.store()
        const openWriter = store.openWriter
        if (openWriter === undefined) {
            return stop('nothing-replaced', 'no-writer', language.rtbRestoreNeedsStore2, null)
        }
        const nativeLink = await nativeLinkOf(plan, all)
        // After every refusal: a refused run closes nothing and owns no marker. Before the set, so the slot holds no earlier
        // page's job when this run becomes the owner, whichever copy arm runs.
        await all.closeEndedNative()
        // The first write of the run comes after this call; the marker stays until the run's shell ends it.
        await markRestoreStarted(hold.busy)
        state = {
            plan, deps: all, store,
            open: (key) => openWriter.call(store, key),
            // The native route makes its pipeline only after its own outcome, so a refused or failed native copy leaves none behind.
            pipeline: nativeLink === null ? await all.createPipeline() : null,
            isNode: plan.assets.limit !== null,
            ...freshCounts(),
            totalBytes: plan.assets.copyBytes + plan.inlays.copyBytes, doneBytes: 0, lastPercent: -1,
        }
        if (MEASURE && box !== undefined) {
            box.state = state
        }
        const toneForPageCopy = (): void => {
            if (plan.assets.copy.length > 0) {
                all.playToneForPageCopy(hold.busy)
            }
        }
        let halt: Halt | null
        if (nativeLink === null) {
            toneForPageCopy()
            halt = await copyAssets(state)
        } else {
            const native = await copyAssetsNative(state, nativeLink)
            if (native === 'fallback' || native === 'done') {
                state.pipeline = await all.createPipeline()
                if (native === 'fallback') {
                    toneForPageCopy()
                }
                halt = native === 'fallback' ? await copyAssets(state) : null
            } else {
                halt = native
            }
        }
        halt = halt ?? await copyInlays(state)
        if (halt !== null) {
            return stop('nothing-replaced', halt.cause, halt.kept ? withCopiedKept(halt.text) : halt.text, null)
        }
        return { kind: 'copied', facts: factsOf(plan, state) }
    } catch (error) {
        console.error(error)
        if (MEASURE) {
            noteRestoreLogError(error)
        }
        return stop('failed', 'write-failed', language.restoreWriteFailed, null)
    } finally {
        // Whatever route ran, the payload key does not outlive the copy; the native copy has already taken it when it ran.
        plan.nativeSealed?.wipe()
    }
}
