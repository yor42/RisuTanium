/**
 * The page side of the native `.rtb` export (`src-tauri/src/rtb_native.rs`, Android and desktop): one stateful native
 * job owns the output from its open to its finish. The page builds every byte that is not an asset body and sends it with
 * `put`; Rust copies, frames and CRCs the assets and, in sealed mode, seals every byte it writes. The sealed payload key
 * crosses once, inside `prepareSeal`, and lives only in that job.
 *
 * Contracts the callers rely on:
 * - Every route cell is off in this build (`RTB_NATIVE_ROUTE`); a measurement build can force a platform with the stored
 *   knob. With every cell off and no knob no `rtb_native_*` command is ever invoked, boot included.
 * - A refusal from `begin` or from an opener (any reason) is a silent fall back to the page route. An unknown reply, a
 *   rejected invoke or a disagreement of any count at or after the open fails the export with the file kept: there is
 *   never a page-route write over an output the native job may own.
 * - The archive bytes equal the page route's: the page builds the same central records, and every length, offset and form
 *   Rust reports is checked against the page's own count.
 * - On desktop a `put` whose body Rust refuses as not raw (`not-raw:`, before it touches the job) is resent as base64,
 *   and the rest of that export's pieces go as base64; any other rejection fails the export.
 * - Neither a reply nor a log line carries the key; the page's raw copy is zeroed by `prepareSeal`.
 */
import { invoke } from '@tauri-apps/api/core'
import { isNodeServer, isTauri } from 'src/ts/platform'
import { ExportCancelledError, type ExportCancelToken } from '../exportCancel'
import { TauriWriter, type ExportByteWriter } from '../exportWriters'
import type { LocalWriter } from '../globalApi.svelte'
import { MEASURE } from '../process/memory/measureFlag'
import { bytesToBase64, transportKind } from '../storage/tauriByteTransport'
import { BackupAssetChangedError } from './exportShell'
import type { RtbExportProgress, RtbSectionContext } from './rtbExportSources'
import { assetEntryNameOrNull, type ForeignAssetItem } from './rtb/rtbWriter'
import type { DosStamp, EntryForm } from './rtb/zip64Format'
import { foreignEntryLength, type ForeignView } from './rtb/zip64Writer'

//#region route table and knob

export type RtbNativePlatform = 'android' | 'desktop'
export type RtbNativeMode = 'plain' | 'sealed'
export type RtbNativeTable = Readonly<Record<RtbNativePlatform, Readonly<Record<RtbNativeMode, boolean>>>>

/** A cell is on only when its rows measured the native route faster; every cell is off until its own flip commit. */
export const RTB_NATIVE_ROUTE: RtbNativeTable = {
    android: { plain: false, sealed: false },
    desktop: { plain: false, sealed: false },
}

export type RtbNativeKnob = 'force-native' | 'force-page' | null

const RTB_NATIVE_KNOB_KEY = 'risu-measure-native-rtb'

/** The knob a stored value names: exactly `force-native` or `force-page`. Outside a measurement build, or for any other value, there is no knob. */
export function parseRtbNativeKnob(measure: boolean, raw: string | null): RtbNativeKnob {
    if (!measure || raw === null) {
        return null
    }
    return raw === 'force-native' || raw === 'force-page' ? raw : null
}

/** Measurement builds only: the stored knob, read each time it is asked for; none when absent or unreadable. */
export function readRtbNativeKnob(): RtbNativeKnob {
    if (!MEASURE) {
        return null
    }
    try {
        return parseRtbNativeKnob(true, typeof localStorage === 'undefined' ? null : localStorage.getItem(RTB_NATIVE_KNOB_KEY))
    } catch {
        return null
    }
}

/** The native platform this page can use, or `null` (web, a Node server page, any other shell). */
export function rtbNativePlatform(): RtbNativePlatform | null {
    if (!isTauri || isNodeServer) {
        return null
    }
    const kind = transportKind()
    return kind === 'android' || kind === 'desktop' ? kind : null
}

/** Whether this mode takes the native route on `platform`: the knob decides when it is set, the table otherwise. */
export function rtbNativeCellOn(table: RtbNativeTable, platform: RtbNativePlatform, mode: RtbNativeMode, knob: RtbNativeKnob): boolean {
    if (knob === 'force-native') {
        return true
    }
    if (knob === 'force-page') {
        return false
    }
    return table[platform][mode]
}

//#endregion

//#region commands

/** `invoke` with the optional raw-body header options; a test replaces it with a fake of the Rust commands. */
export type RtbNativeInvoke = (command: string, args?: Record<string, unknown> | Uint8Array, options?: { headers: Record<string, string> }) => Promise<unknown>

/** The shape of a command's answer is not one the contract names. */
export class RtbNativeError extends Error {
    readonly reason: string
    constructor(reason: string, detail: string) {
        super(detail)
        this.name = 'RtbNativeError'
        this.reason = reason
    }
}

/** The invoke itself rejected: nothing says what Rust did. */
export class RtbNativeRejected extends Error {
    constructor(command: string, cause: unknown) {
        const text = typeof cause === 'string' ? cause : cause instanceof Error ? cause.message : String(cause)
        super(`${command} was rejected: ${text}`, { cause })
        this.name = 'RtbNativeRejected'
    }
}

/** What `rtb_native_put_raw` answers with when its body did not arrive as raw bytes; Rust touched nothing. */
const NOT_RAW_PREFIX = 'not-raw:'

/** The text of what the invoke rejected with. */
function rejectionText(error: RtbNativeRejected): string {
    const cause = error.cause
    return typeof cause === 'string' ? cause : cause instanceof Error ? cause.message : String(cause)
}

type Reply = Record<string, unknown>

async function call(invokeCommand: RtbNativeInvoke, command: string, args?: Record<string, unknown> | Uint8Array, options?: { headers: Record<string, string> }): Promise<Reply> {
    let reply: unknown
    try {
        reply = await invokeCommand(command, args, options)
    } catch (error) {
        throw new RtbNativeRejected(command, error)
    }
    if (typeof reply !== 'object' || reply === null || Array.isArray(reply)) {
        throw new RtbNativeError('badReply', `${command} answered something that is not an object`)
    }
    return reply as Reply
}

function numberField(reply: Reply, name: string, command: string): number {
    const value = reply[name]
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
        throw new RtbNativeError('badReply', `${command} answered a ${name} that is not a count`)
    }
    return value
}

function errorReason(reply: Reply): string | null {
    return typeof reply.error === 'string' ? reply.error : null
}

/** What `begin` and the openers answer: a job, a refusal that says what Rust left at the output, or a stop that landed during the open. */
export type RtbNativeStart =
    | { kind: 'job', job: string }
    | { kind: 'refused', reason: string, touched: 'none' | 'removed' | 'kept' }
    | { kind: 'cancelled' }

function readStart(command: string, reply: Reply): RtbNativeStart {
    if (reply.ok === true && typeof reply.job === 'string') {
        return { kind: 'job', job: reply.job }
    }
    if (reply.cancelled === true) {
        return { kind: 'cancelled' }
    }
    const touched = reply.touched
    if (typeof reply.refused === 'string' && (touched === 'none' || touched === 'removed' || touched === 'kept')) {
        return { kind: 'refused', reason: reply.refused, touched }
    }
    throw new RtbNativeError(errorReason(reply) ?? 'badReply', `${command} answered neither a job nor a refusal`)
}

/** Starts a keyed job; the payload key leaves the page here, once, as base64. */
export async function rtbNativeBegin(invokeCommand: RtbNativeInvoke, key: Uint8Array, header: Uint8Array, chunkSize: number): Promise<RtbNativeStart> {
    return readStart('rtb_native_begin', await call(invokeCommand, 'rtb_native_begin', { key: bytesToBase64(key), header: bytesToBase64(header), chunkSize }))
}

export async function rtbNativeOpen(invokeCommand: RtbNativeInvoke, target: { uri: string } | { path: string }, job: string | null): Promise<RtbNativeStart> {
    if ('uri' in target) {
        return readStart('rtb_native_open_uri', await call(invokeCommand, 'rtb_native_open_uri', { uri: target.uri, job }))
    }
    return readStart('rtb_native_open_path', await call(invokeCommand, 'rtb_native_open_path', { path: target.path, job }))
}

export const RTB_NATIVE_JOB_HEADER = 'x-risu-job'

/** The most bytes one `put` carries (the Android command's decoded bound). */
export const RTB_NATIVE_PUT_BYTES = 4 * 1024 * 1024

/** Entries per `assets` call and listed bytes per call; a larger single asset is a call of its own. Progress granularity only. */
export const RTB_NATIVE_BATCH_KEYS = 256
export const RTB_NATIVE_BATCH_BYTES = 64 * 1024 * 1024

export interface RtbNativeAssetEntry {
    key: string
    name: string
}

export type RtbNativeAssetReply =
    | { kind: 'missing' }
    | { kind: 'entry', form: EntryForm, crc: number, size: number }

export type RtbNativeAssets =
    | { kind: 'ok', plainEnd: number, entries: RtbNativeAssetReply[] }
    | { kind: 'changed', key: string }
    | { kind: 'cancelled' }

function readAssetReply(value: unknown): RtbNativeAssetReply {
    if (typeof value !== 'object' || value === null) {
        throw new RtbNativeError('badReply', 'rtb_native_assets answered an entry that is not an object')
    }
    const entry = value as Reply
    if (entry.missing === true) {
        return { kind: 'missing' }
    }
    const { form, crc, size } = entry
    if ((form !== 'local' && form !== 'descriptor') || typeof crc !== 'number' || !Number.isSafeInteger(crc) || crc < 0 || crc > 0xFFFFFFFF || typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) {
        throw new RtbNativeError('badReply', 'rtb_native_assets answered an entry of no known shape')
    }
    return { kind: 'entry', form, crc, size }
}

//#endregion

//#region writer

function jobHeaders(job: string): { headers: Record<string, string> } {
    return { headers: { [RTB_NATIVE_JOB_HEADER]: job } }
}

export interface RtbNativeWriterOptions {
    invoke: RtbNativeInvoke
    platform: RtbNativePlatform
    /** The sealed size of a plaintext length, or `null` for a plain job. */
    sealedSize: ((plainLength: number) => number) | null
}

/**
 * The `ExportByteWriter` of an export whose output a native job owns. `write` sends page bytes with `put`; the asset
 * section moves `plain` through `assets`; `close` finishes the job and checks its counts against the page's own. `abort`
 * is idempotent and asks Rust to dispose an idle job or stop a busy one; with no token known it asks for the boot disposal.
 * Every failure is a throw: nothing here falls back to another writer.
 */
export class RtbNativeWriter implements ExportByteWriter {
    /** The job's token; `null` until an open answered, or after a failed open that left it unknown. */
    job: string | null = null
    /** Plaintext bytes the page has handed over, by `put` and by foreign entries; Rust's count must equal it at every step. */
    plain = 0
    /** The on-disk length `finish` reported; set once the job finished. */
    writtenLength: number | null = null
    private done = false
    private aborted = false
    /** Set once `rtb_native_put_raw` refused a body that did not arrive raw; every later piece goes through `rtb_native_put_b64`. */
    private rawUnavailable = false

    constructor(private readonly options: RtbNativeWriterOptions) {}

    private requireJob(): string {
        if (this.job === null || this.done || this.aborted) {
            throw new RtbNativeError('noJob', 'the native job is not open')
        }
        return this.job
    }

    async write(data: Uint8Array): Promise<void> {
        for (let at = 0; at < data.length; at += RTB_NATIVE_PUT_BYTES) {
            const piece = data.subarray(at, Math.min(at + RTB_NATIVE_PUT_BYTES, data.length))
            const job = this.requireJob()
            this.afterPut(await this.put(job, piece), piece.length)
        }
    }

    /**
     * One piece to the native job. Desktop sends it raw; a `not-raw:` refusal (the body did not arrive raw, Rust touched
     * nothing) resends the same piece as base64, and every later piece of this export goes as base64 too.
     */
    private async put(job: string, piece: Uint8Array): Promise<Reply> {
        if (this.options.platform !== 'android' && !this.rawUnavailable) {
            try {
                return await call(this.options.invoke, 'rtb_native_put_raw', piece, jobHeaders(job))
            } catch (error) {
                if (!(error instanceof RtbNativeRejected) || !rejectionText(error).startsWith(NOT_RAW_PREFIX)) {
                    throw error
                }
                this.rawUnavailable = true
            }
        }
        return await call(this.options.invoke, 'rtb_native_put_b64', { job, data: bytesToBase64(piece) })
    }

    private afterPut(reply: Reply, length: number): void {
        if (reply.cancelled === true) {
            throw new ExportCancelledError()
        }
        if (reply.ok !== true) {
            throw new RtbNativeError(errorReason(reply) ?? 'badReply', 'rtb_native_put did not succeed')
        }
        const plain = numberField(reply, 'plain', 'rtb_native_put')
        if (plain !== this.plain + length) {
            throw new RtbNativeError('count', `the native job holds ${plain} bytes, the page sent ${this.plain + length}`)
        }
        this.plain = plain
    }

    /** One `assets` call. Its answer is validated by the caller against the page's own offsets. */
    async assets(plainStart: number, bufferLimit: number, dos: DosStamp, entries: readonly RtbNativeAssetEntry[]): Promise<RtbNativeAssets> {
        const job = this.requireJob()
        const reply = await call(this.options.invoke, 'rtb_native_assets', { job, plainStart, bufferLimit, dos: { time: dos.time, date: dos.date }, entries })
        if (reply.cancelled === true) {
            return { kind: 'cancelled' }
        }
        if (typeof reply.changed === 'string') {
            return { kind: 'changed', key: reply.changed }
        }
        if (reply.ok !== true || !Array.isArray(reply.entries)) {
            throw new RtbNativeError(errorReason(reply) ?? 'badReply', 'rtb_native_assets did not succeed')
        }
        return { kind: 'ok', plainEnd: numberField(reply, 'plainEnd', 'rtb_native_assets'), entries: (reply.entries as unknown[]).map(readAssetReply) }
    }

    async finish(): Promise<void> {
        const job = this.requireJob()
        const reply = await call(this.options.invoke, 'rtb_native_finish', { job })
        if (reply.ok !== true) {
            throw new RtbNativeError(errorReason(reply) ?? 'badReply', 'rtb_native_finish did not succeed')
        }
        // The job is gone once it answered; a later abort has nothing to ask.
        this.done = true
        const length = numberField(reply, 'length', 'rtb_native_finish')
        const expected = this.options.sealedSize === null ? this.plain : this.options.sealedSize(this.plain)
        if (length !== expected) {
            throw new RtbNativeError('length', `the native file is ${length} bytes, ${expected} were expected`)
        }
        // A numeric reopen size is the provider's own count of the finished document; a reopen code is not a failure.
        if (typeof reply.reopenSize === 'number' && reply.reopenSize !== length) {
            throw new RtbNativeError('reopen', `the saved file is ${reply.reopenSize} bytes, but ${length} bytes were written`)
        }
        this.writtenLength = length
    }

    async close(): Promise<void> {
        await this.finish()
    }

    /** The page's own plaintext count must be the writer's result length. */
    checkPlain(resultLength: number): void {
        if (this.plain !== resultLength) {
            throw new RtbNativeError('count', `the native job holds ${this.plain} bytes, the archive is ${resultLength}`)
        }
    }

    async abort(): Promise<void> {
        if (this.done || this.aborted) {
            return
        }
        this.aborted = true
        try {
            if (this.job !== null) {
                await call(this.options.invoke, 'rtb_native_abort', { job: this.job })
            } else {
                await call(this.options.invoke, 'rtb_native_boot', {})
            }
        } catch (error) {
            console.error(error)
        }
    }
}

//#endregion

//#region the export's native state

/** What the page needs to know about the output the person picked. */
export interface RtbNativeTarget {
    path: string
    /** A `content://` document, which exists from the moment the picker returned. */
    documentExists: boolean
    /** Records that something already created or truncated the file, so a page-route failure counts it as touched. */
    claimTouched(): void
}

export interface RtbNativeDeps {
    platform(): RtbNativePlatform | null
    knob(): RtbNativeKnob
    table: RtbNativeTable
    invoke: RtbNativeInvoke
    /** Whether the page's asset store is the Tauri files store, the one Rust reads. */
    storeIsTauri(): Promise<boolean>
    target(writer: LocalWriter): RtbNativeTarget | null
}

const liveInvoke: RtbNativeInvoke = (command, args, options) => invoke<unknown>(command, args, options)

/** The page's own seams; `storeIsTauri` and the table come from the caller that owns the store. */
export function liveRtbNativeDeps(storeIsTauri: () => Promise<boolean>): RtbNativeDeps {
    return {
        platform: rtbNativePlatform,
        knob: readRtbNativeKnob,
        table: RTB_NATIVE_ROUTE,
        invoke: liveInvoke,
        storeIsTauri,
        target: (writer) => {
            const inner = writer.writer
            if (!(inner instanceof TauriWriter)) {
                return null
            }
            return { path: inner.path, documentExists: inner.documentExists, claimTouched: () => inner.claimTouched() }
        },
    }
}

/** The part of a prepared seal the native route needs once the open succeeded. */
export interface RtbNativeSeal {
    abandon(): void
    sealedSize(plainLength: number): number
}

/**
 * One export's native state: the keyed job begun inside `prepareSeal` (sealed mode), the open after the picker, and the
 * release on every exit. `plan` answers `null` where the page route runs: no deps, an ineligible platform or an off cell.
 */
export class RtbNativeExport {
    private job: string | null = null
    private writer: RtbNativeWriter | null = null

    private constructor(
        private readonly deps: RtbNativeDeps,
        readonly platform: RtbNativePlatform,
        readonly sealed: boolean,
    ) {}

    /** The native plan of an export, or `null` for the page route. Nothing is invoked here. */
    static plan(deps: RtbNativeDeps | undefined, sealed: boolean): RtbNativeExport | null {
        if (deps === undefined) {
            return null
        }
        const platform = deps.platform()
        if (platform === null || !rtbNativeCellOn(deps.table, platform, sealed ? 'sealed' : 'plain', deps.knob())) {
            return null
        }
        return new RtbNativeExport(deps, platform, sealed)
    }

    /**
     * The `onPayloadKey` hook of `prepareSeal`: begins the keyed job. It never throws; a refusal or any failure leaves the
     * export on the page route (the page seal is untouched), with a best-effort boot when Rust's state is unknown.
     */
    readonly onPayloadKey = async (key: Uint8Array, header: Uint8Array, chunkSize: number): Promise<void> => {
        try {
            const started = await rtbNativeBegin(this.deps.invoke, key, header, chunkSize)
            if (started.kind === 'job') {
                this.job = started.job
            }
        } catch (error) {
            // Rust's state is unknown (a rejected invoke or an unknown reply): the boot disposal clears whatever it holds.
            console.error(error)
            await this.bootQuietly()
        }
    }

    private async bootQuietly(): Promise<void> {
        try {
            await call(this.deps.invoke, 'rtb_native_boot', {})
        } catch (error) {
            console.error(error)
        }
    }

    private async abortQuietly(): Promise<void> {
        const job = this.job
        this.job = null
        if (job === null) {
            return
        }
        try {
            await call(this.deps.invoke, 'rtb_native_abort', { job })
        } catch (error) {
            console.error(error)
        }
    }

    /**
     * Opens the output the person picked. Returns the writer that now stands in for `local`'s, or `null` where the page route
     * runs (nothing was written, and the page's own writer and seal are untouched). A refusal is a silent fall back; an
     * unknown answer or a rejected invoke installs the native writer (so the shell reports the file as kept) and throws.
     */
    async open(local: LocalWriter, seal: RtbNativeSeal | null): Promise<RtbNativeWriter | null> {
        const target = this.deps.target(local)
        if (
            target === null
            || target.documentExists !== (this.platform === 'android')
            || (this.sealed && this.job === null)
            || !await this.deps.storeIsTauri()
        ) {
            await this.abortQuietly()
            return null
        }
        const writer = new RtbNativeWriter({
            invoke: this.deps.invoke,
            platform: this.platform,
            sealedSize: this.sealed && seal !== null ? (length) => seal.sealedSize(length) : null,
        })
        let started: RtbNativeStart
        try {
            started = await rtbNativeOpen(this.deps.invoke, this.platform === 'android' ? { uri: target.path } : { path: target.path }, this.job)
        } catch (error) {
            // Rust may or may not hold an opened job: the export fails with the file kept and the release asks Rust.
            writer.job = this.job
            this.writer = writer
            local.writer = writer
            throw error
        }
        if (started.kind === 'refused') {
            if (started.touched === 'kept') {
                target.claimTouched()
            }
            await this.abortQuietly()
            return null
        }
        writer.job = started.kind === 'job' ? started.job : this.job
        this.writer = writer
        local.writer = writer
        if (started.kind === 'cancelled') {
            throw new ExportCancelledError()
        }
        if (this.job !== null && started.job !== this.job) {
            throw new RtbNativeError('job', 'the opener answered another job than the keyed one')
        }
        this.job = writer.job
        // From here Rust owns the output and the sealing: the page's key and held plaintext are not needed again.
        seal?.abandon()
        return writer
    }

    /** Every exit of the export: disposes whatever the native side still holds. Idempotent. */
    async release(): Promise<void> {
        if (this.writer !== null) {
            await this.writer.abort()
        } else {
            await this.abortQuietly()
        }
    }
}

//#endregion

//#region the asset section

export interface RtbNativeAssetListing {
    /** Store keys (with their `assets/` folder) in listing order. */
    keys: readonly string[]
    /** Index-aligned listed sizes, or `null` when the listing carries none. */
    sizes: readonly number[] | null
}

export interface RtbNativeSection {
    writer: RtbNativeWriter
    /** Tests only: entries per `assets` call; the route's own bound when absent. */
    batchKeys?: number
    cancel: ExportCancelToken
    context: RtbSectionContext
    /** Hands every byte the page still holds to the writer; called before every `assets` call. */
    flush(): Promise<void>
    listing(): Promise<RtbNativeAssetListing>
    /** The page route's own read of one key: whether it can be read whole (the verdict for a key whose entry name the writer refuses). */
    pageReadable(storeKey: string): Promise<boolean>
}

const STORE_ASSET_PREFIX = 'assets/'

function writerKeyOf(storeKey: string): string {
    return storeKey.startsWith(STORE_ASSET_PREFIX) ? storeKey.slice(STORE_ASSET_PREFIX.length) : storeKey
}

/**
 * The `foreignAssets` producer of the native route. Per batch it checks for a cancel, flushes the page's held bytes,
 * asserts that Rust's count equals the page's position, copies the batch natively and checks every answer against the
 * page's own arithmetic before it yields the entries. A key the native copy could not read is named in `lateOmitted` in
 * listing order, as the page's own read names it; a key whose entry name the writer refuses is read by the page route.
 */
export function rtbNativeAssetItems(section: RtbNativeSection): (view: ForeignView) => AsyncGenerator<ForeignAssetItem> {
    const { writer, cancel, context } = section
    return async function* (view: ForeignView): AsyncGenerator<ForeignAssetItem> {
        const listing = await section.listing()
        const total = listing.keys.length
        let done = 0
        const progress = (): void => {
            const event: RtbExportProgress = { phase: 'assets', done, total }
            context.onProgress(event)
        }
        progress()
        let batch: { key: string, name: string }[] = []
        let batchBytes = 0

        async function* runBatch(): AsyncGenerator<ForeignAssetItem> {
            const pending = batch
            batch = []
            batchBytes = 0
            if (pending.length === 0) {
                return
            }
            cancel.throwIfCancelled()
            await section.flush()
            const plainStart = view.position
            if (writer.plain !== plainStart) {
                throw new RtbNativeError('count', `the native job holds ${writer.plain} bytes, the archive is at ${plainStart}`)
            }
            const reply = await writer.assets(plainStart, view.bufferLimit, view.dos, pending)
            if (reply.kind === 'cancelled') {
                throw new ExportCancelledError()
            }
            if (reply.kind === 'changed') {
                throw new BackupAssetChangedError(reply.key, new Error('the asset changed while it was copied'))
            }
            if (reply.entries.length !== pending.length) {
                throw new RtbNativeError('count', `rtb_native_assets answered ${reply.entries.length} entries for ${pending.length} keys`)
            }
            // The page's own arithmetic: where every entry starts and where the batch must end.
            const items: ForeignAssetItem[] = []
            let at = plainStart
            for (let i = 0; i < pending.length; i++) {
                const answer = reply.entries[i]
                if (answer.kind === 'missing') {
                    context.lateOmitted.push({ kind: 'asset', name: writerKeyOf(pending[i].key), reason: 'unreadable' })
                    continue
                }
                if ((answer.form === 'local') !== (answer.size <= view.bufferLimit)) {
                    throw new RtbNativeError('form', `${pending[i].name}: ${answer.size} bytes cannot be in ${answer.form} form`)
                }
                items.push({ entry: { name: pending[i].name, form: answer.form, crc: answer.crc, size: answer.size, offset: at } })
                at += foreignEntryLength(new TextEncoder().encode(pending[i].name).length, answer.form, answer.size)
            }
            if (at !== reply.plainEnd) {
                throw new RtbNativeError('count', `the native batch ended at ${reply.plainEnd}, the page counts ${at}`)
            }
            for (const item of items) {
                yield item
            }
            if (view.position !== reply.plainEnd) {
                throw new RtbNativeError('count', `the archive is at ${view.position}, the native batch ended at ${reply.plainEnd}`)
            }
            writer.plain = reply.plainEnd
            done += pending.length
            progress()
        }

        for (let i = 0; i < total; i++) {
            const storeKey = listing.keys[i]
            const name = assetEntryNameOrNull(writerKeyOf(storeKey))
            if (name === null) {
                // The writer names this key as left out for its name only if the page can read it; keep listing order.
                yield* runBatch()
                cancel.throwIfCancelled()
                if (await section.pageReadable(storeKey)) {
                    yield { nameProblem: writerKeyOf(storeKey) }
                } else {
                    context.lateOmitted.push({ kind: 'asset', name: writerKeyOf(storeKey), reason: 'unreadable' })
                }
                done += 1
                progress()
                continue
            }
            const size = listing.sizes === null ? 0 : listing.sizes[i]
            if (batch.length > 0 && (batch.length >= (section.batchKeys ?? RTB_NATIVE_BATCH_KEYS) || batchBytes + size > RTB_NATIVE_BATCH_BYTES)) {
                yield* runBatch()
            }
            batch.push({ key: storeKey, name })
            batchBytes += size
            if (size >= RTB_NATIVE_BATCH_BYTES) {
                yield* runBatch()
            }
        }
        yield* runBatch()
    }
}

//#endregion

//#region boot

/**
 * A page load: asks the native side to dispose an idle job or stop a busy one a previous page left. Runs only where the
 * platform is eligible and a cell is on, or the knob forces the native route, so with every cell off no command is ever
 * invoked. It checks and invokes synchronously (nothing is awaited before the command leaves), never throws, takes no busy
 * entry and sets no flag; the caller does not await it.
 */
export async function rtbNativeAtBoot(deps: Pick<RtbNativeDeps, 'platform' | 'knob' | 'table' | 'invoke'> = liveRtbNativeBootDeps()): Promise<void> {
    try {
        const platform = deps.platform()
        if (platform === null) {
            return
        }
        const row = deps.table[platform]
        if (!row.plain && !row.sealed && deps.knob() !== 'force-native') {
            return
        }
        await call(deps.invoke, 'rtb_native_boot', {})
    } catch (error) {
        console.error(error)
    }
}

function liveRtbNativeBootDeps(): Pick<RtbNativeDeps, 'platform' | 'knob' | 'table' | 'invoke'> {
    return { platform: rtbNativePlatform, knob: readRtbNativeKnob, table: RTB_NATIVE_ROUTE, invoke: liveInvoke }
}

//#endregion
