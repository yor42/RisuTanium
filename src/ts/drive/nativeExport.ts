/**
 * The page side of the native `.bin` export (`src-tauri/src/native_export.rs`, desktop and Android): Rust opens the file the person
 * picked, copies the asset keys the page pushed (the ones a full export selects) into it and appends the staged database last, so no asset byte travels through the
 * page. The page keeps the prompts, the omissions, the database encode and the notices; its own bytes (the database, the
 * inlays, cold payloads and stub entries) go through the shared chunked writer into `derived/export-staging/`, and Rust
 * appends them to the output. Everything here is a driver over nine commands with injected waits, so a test runs it over a
 * fake of the commands.
 *
 * Contracts the callers rely on:
 * - Every decided answer of a command is a JSON object; anything else, and a rejected invoke, is a failure to the caller
 *   (`NativeExportError`, `NativeExportRejected`), never a guess.
 * - `NativeExportWriter` hands the chunked writer only buffers it owns and never reuses one it handed, because the chunked
 *   writer keeps a view of the last piece it was given until its next call.
 * - The job flag is set while a job may exist and cleared only after a `released` close or an abort that answered, so the
 *   startup asset sweep, which reads the flag live, never deletes under a job that may still copy.
 * - A page that finds a job a previous page left `open` aborts it silently; `writing` or a terminal job is followed on a card.
 * - Notes carry counts and states only, never a name, a link or content.
 */
import { invoke } from '@tauri-apps/api/core'
import { language } from 'src/lang'
import { isNodeServer, isTauri } from 'src/ts/platform'
import { beginBusy, type BusyHandle } from '../process/memory/busyActions'
import { MEASURE } from '../process/memory/measureFlag'
import { createExportTask } from '../exportTask'
import { exportErrorText, type ExportByteWriter } from '../exportWriters'
import { CHUNK_MAX, createChunkedWriter, transportKind, type ChunkedWriter } from '../storage/tauriByteTransport'
import type { ExportShellCard } from './exportShell'
import { nativeExportJobActive, setNativeExportJob } from './nativeExportFlag'

// The flag lives in an import-free leaf; these re-exports keep the driver's callers on one module.
export { nativeExportJobActive, setNativeExportJob }

//#region constants and names

/** Where the page stages its own bytes; Rust rebuilds every staging path from its own base, the token and the index. */
export const EXPORT_STAGING_DIR = 'derived/export-staging/'
/** A page-entry piece is cut after this many bytes (not entry-aligned), finished, and handed to `native_export_take`. */
export const EXPORT_PIECE_BYTES = 32 * 1024 * 1024
export const NATIVE_EXPORT_POLL_MS = 500
/** The most keys and the most key text one `native_export_keys` call carries. */
export const NATIVE_EXPORT_KEYS_PER_CALL = 4096
export const NATIVE_EXPORT_KEY_TEXT_PER_CALL = 1024 * 1024

/** The staging key of the database file of `job`. */
export function exportDatabaseStagingKey(job: string): string {
    return `${EXPORT_STAGING_DIR}${job}-db.bin`
}

/** The staging key of page-entry piece `index` of `job`. */
export function exportPieceStagingKey(job: string, index: number): string {
    return `${EXPORT_STAGING_DIR}${job}-p${index}.bin`
}

/** `keys` cut into the calls `native_export_keys` accepts: at most a page of keys and a page of key text, in order. */
export function pageExportKeys(keys: readonly string[]): string[][] {
    const encoder = new TextEncoder()
    const pages: string[][] = []
    let page: string[] = []
    let text = 0
    for (const key of keys) {
        const size = encoder.encode(key).length
        if (page.length > 0 && (page.length >= NATIVE_EXPORT_KEYS_PER_CALL || text + size > NATIVE_EXPORT_KEY_TEXT_PER_CALL)) {
            pages.push(page)
            page = []
            text = 0
        }
        page.push(key)
        text += size
    }
    if (page.length > 0) {
        pages.push(page)
    }
    return pages
}

/** Measurement-build switches of the Android route, parsed from the stored knob; all false in a normal build. */
export interface NativeExportKnob {
    /** The page takes the refusal branch (`unavailable`, nothing touched) without calling the open. */
    refuseOpen: boolean
    /** The database staging rejects its first write after a real open. */
    rejectStaging: boolean
}

const NATIVE_EXPORT_KNOB_OFF: NativeExportKnob = { refuseOpen: false, rejectStaging: false }
const NATIVE_EXPORT_KNOB_KEY = 'risu-measure-native-export'

/**
 * The knob a stored value names: a comma list of the exact lowercase tokens `refuse-open` and `reject-staging`; the token
 * `android` (the old opt-in to the Android route, now the default) is accepted and changes nothing, so a stored value from an
 * earlier measurement run keeps its other switches. Any other token, or an empty value, is no knob.
 * Outside a measurement build (`measure` false) the stored value is ignored.
 */
export function parseNativeExportKnob(measure: boolean, raw: string | null): NativeExportKnob {
    if (!measure || raw === null) {
        return NATIVE_EXPORT_KNOB_OFF
    }
    const tokens = raw.split(',')
    if (!tokens.every((token) => token === 'android' || token === 'refuse-open' || token === 'reject-staging')) {
        return NATIVE_EXPORT_KNOB_OFF
    }
    return { refuseOpen: tokens.includes('refuse-open'), rejectStaging: tokens.includes('reject-staging') }
}

/** Measurement builds only (`MEASURE`): the stored knob, read each time it is asked for, so once per export; off when absent or unreadable. */
export function readNativeExportKnob(): NativeExportKnob {
    if (!MEASURE) {
        return NATIVE_EXPORT_KNOB_OFF
    }
    try {
        return parseNativeExportKnob(true, typeof localStorage === 'undefined' ? null : localStorage.getItem(NATIVE_EXPORT_KNOB_KEY))
    } catch {
        return NATIVE_EXPORT_KNOB_OFF
    }
}

/**
 * The native route runs on the desktop app and on Android (a document opened by URI); never for a server export. When the
 * native open is refused the caller falls back to the JS route. The knob's switches only change what a measurement build
 * does after this answer.
 */
export function nativeExportEligible(serverExport: boolean = false): boolean {
    if (!isTauri || isNodeServer || serverExport) {
        return false
    }
    const kind = transportKind()
    return kind === 'desktop' || kind === 'android'
}

//#endregion

//#region commands

/** A command the native side answered with a refusal or an error, or an answer of a shape the contract does not name. */
export class NativeExportError extends Error {
    readonly reason: string
    constructor(reason: string, detail: string) {
        super(detail)
        this.name = 'NativeExportError'
        this.reason = reason
    }
}

/** The invoke itself rejected (an unregistered command, a failed blocking task): nothing says what Rust did. */
export class NativeExportRejected extends Error {
    readonly text: string
    constructor(command: string, cause: unknown) {
        const text = typeof cause === 'string' ? cause : cause instanceof Error ? cause.message : String(cause)
        super(`${command} was rejected: ${text}`, { cause })
        this.name = 'NativeExportRejected'
        this.text = text
    }
}

/** What the file at the output path became, as Rust reports it. */
export type NativeFile = 'removed' | 'kept' | 'untouched'
export type NativeExportState = 'none' | 'open' | 'writing' | 'done' | 'failed' | 'changed' | 'tooLarge'

export interface NativeExportStatus {
    /** The job's token; null when the slot is empty. */
    job: string | null
    state: NativeExportState
    total: number
    index: number
    written: number
    missing: number
    bytesWritten: number
    synced: boolean | null
    reason: string | null
    key: string | null
    file: NativeFile | null
    /** The missing keys from the requested start, at most one page. */
    missingKeys: string[]
    missingNext: number | null
}

const TERMINAL_STATES: ReadonlySet<NativeExportState> = new Set<NativeExportState>(['done', 'failed', 'changed', 'tooLarge'])

export function nativeExportTerminal(state: NativeExportState): boolean {
    return TERMINAL_STATES.has(state)
}

async function callRaw(command: string, args: Record<string, unknown>): Promise<unknown> {
    try {
        return await invoke<unknown>(command, args)
    } catch (error) {
        throw new NativeExportRejected(command, error)
    }
}

function asObject(command: string, reply: unknown): Record<string, unknown> {
    if (typeof reply !== 'object' || reply === null || Array.isArray(reply)) {
        throw new NativeExportError('badReply', `${command} answered something that is not an object`)
    }
    return reply as Record<string, unknown>
}

async function call(command: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    return asObject(command, await callRaw(command, args))
}

function refusalOf(reply: Record<string, unknown>): string | null {
    return typeof reply.refused === 'string' ? reply.refused : null
}

function errorOf(reply: Record<string, unknown>): string | null {
    return typeof reply.error === 'string' ? reply.error : null
}

/** The reply of a command that must be `{ ok: true }`; a refusal or an error throws with its reason. */
function requireOk(command: string, reply: Record<string, unknown>): Record<string, unknown> {
    if (reply.ok === true) {
        return reply
    }
    const reason = refusalOf(reply) ?? errorOf(reply) ?? 'badReply'
    throw new NativeExportError(reason, `${command} did not succeed (${reason})`)
}

function numberField(value: unknown, what: string): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new NativeExportError('badReply', `${what} is not a number`)
    }
    return value
}

function fileField(value: unknown): NativeFile | null {
    return value === 'removed' || value === 'kept' || value === 'untouched' ? value : null
}

export type NativeExportOpen =
    | { kind: 'job', job: string }
    | { kind: 'refused', reason: string, touched: 'none' | 'removed' | 'kept' }

/** The reply of an open command: a job, or a refusal that says what Rust left at the output. */
function readOpenReply(command: string, raw: unknown): NativeExportOpen {
    if (raw === undefined || raw === null) {
        // Rust always answers an object; no answer at all is a host without the command, which created nothing.
        return { kind: 'refused', reason: 'unavailable', touched: 'none' }
    }
    const reply = asObject(command, raw)
    if (reply.ok === true && typeof reply.job === 'string') {
        return { kind: 'job', job: reply.job }
    }
    const reason = refusalOf(reply)
    const touched = reply.touched
    if (reason !== null && (touched === 'none' || touched === 'removed' || touched === 'kept')) {
        return { kind: 'refused', reason, touched }
    }
    throw new NativeExportError('badReply', `${command} answered neither a job nor a refusal`)
}

/** Opens the output at `path`. A refusal says what Rust left at the path; a rejected invoke throws `NativeExportRejected`. */
export async function nativeExportOpenPath(path: string): Promise<NativeExportOpen> {
    return readOpenReply('native_export_open_path', await callRaw('native_export_open_path', { path }))
}

/** Opens the Android save dialog's `content://` document `uri`; the answers are those of `nativeExportOpenPath`. */
export async function nativeExportOpenUri(uri: string): Promise<NativeExportOpen> {
    return readOpenReply('native_export_open_uri', await callRaw('native_export_open_uri', { uri }))
}

/** `refusedIo`: the staged database could not be read, with no output byte written (the page may fall back). */
export async function nativeExportSeal(job: string): Promise<'ok' | 'refusedIo'> {
    const reply = await call('native_export_seal', { job })
    if (reply.ok === true) {
        return 'ok'
    }
    if (refusalOf(reply) === 'io') {
        return 'refusedIo'
    }
    requireOk('native_export_seal', reply)
    return 'ok'
}

/** `overBound`: Rust holds as many keys as it accepts, with no output byte written (the page may fall back). */
export async function nativeExportKeys(job: string, keys: readonly string[]): Promise<{ kind: 'ok', total: number } | { kind: 'overBound' }> {
    const reply = await call('native_export_keys', { job, keys })
    if (refusalOf(reply) === 'overBound') {
        return { kind: 'overBound' }
    }
    return { kind: 'ok', total: numberField(requireOk('native_export_keys', reply).total, 'the key total') }
}

/** Appends staged piece `n` to the output; the answer is the output's byte count so far. */
export async function nativeExportTake(job: string, n: number): Promise<number> {
    const reply = requireOk('native_export_take', await call('native_export_take', { job, n }))
    return numberField(reply.bytesWritten, 'the output byte count')
}

export async function nativeExportStart(job: string): Promise<void> {
    requireOk('native_export_start', await call('native_export_start', { job }))
}

function readStatus(reply: Record<string, unknown>): NativeExportStatus {
    requireOk('native_export_status', reply)
    const state = reply.state
    if (state !== 'none' && state !== 'open' && state !== 'writing' && state !== 'done' && state !== 'failed' && state !== 'changed' && state !== 'tooLarge') {
        throw new NativeExportError('badReply', 'the native status names an unknown state')
    }
    const missingKeys = Array.isArray(reply.missingKeys) ? reply.missingKeys : []
    if (!missingKeys.every((key) => typeof key === 'string')) {
        throw new NativeExportError('badReply', 'a missing key is not text')
    }
    return {
        job: typeof reply.job === 'string' ? reply.job : null,
        state,
        total: numberField(reply.total, 'the total'),
        index: numberField(reply.index, 'the index'),
        written: numberField(reply.written, 'the written count'),
        missing: numberField(reply.missing, 'the missing count'),
        bytesWritten: numberField(reply.bytesWritten, 'the byte count'),
        synced: typeof reply.synced === 'boolean' ? reply.synced : null,
        reason: typeof reply.reason === 'string' ? reply.reason : null,
        key: typeof reply.key === 'string' ? reply.key : null,
        file: fileField(reply.file),
        missingKeys: missingKeys as string[],
        missingNext: typeof reply.missingNext === 'number' ? reply.missingNext : null,
    }
}

/** The status of `job`, or of whichever job holds the slot when none is named; `missingFrom` starts the missing-key page. */
export async function nativeExportStatus(job?: string, missingFrom?: number): Promise<NativeExportStatus> {
    return readStatus(await call('native_export_status', { job: job ?? null, missingFrom: missingFrom ?? null }))
}

/** The status of the job a previous page left, or `none`. Rust clears the staging folder on `none` and never aborts here. */
export async function nativeExportBoot(): Promise<NativeExportStatus> {
    return readStatus(await call('native_export_boot', {}))
}

/** `busy`: the job is writing and cannot be aborted. `gone`: no such job any more. */
export async function nativeExportAbort(job: string): Promise<NativeFile | 'busy' | 'gone'> {
    const reply = await call('native_export_abort', { job })
    if (reply.ok === true) {
        return fileField(reply.file) ?? 'kept'
    }
    const reason = refusalOf(reply)
    if (reason === 'busy') {
        return 'busy'
    }
    if (reason === 'noJob') {
        return 'gone'
    }
    throw new NativeExportError(reason ?? errorOf(reply) ?? 'badReply', 'native_export_abort did not succeed')
}

/** Only `released` lets the caller go on as if no job existed; every other answer is named so the caller aborts instead. */
export async function nativeExportClose(job: string): Promise<'released' | 'busy' | 'notEmpty' | 'noJob' | 'other'> {
    const reply = await call('native_export_close', { job })
    if (reply.ok === true && reply.closed === 'released') {
        return 'released'
    }
    const reason = refusalOf(reply)
    return reason === 'busy' || reason === 'notEmpty' || reason === 'noJob' ? reason : 'other'
}

//#endregion

//#region staging writer

/** A staging chunked writer rejected (creating it, a chunk, or its `finish`): the page's own side, not Rust's. */
export class NativeStagingError extends Error {
    constructor(cause: unknown) {
        super(exportErrorText(cause), { cause })
        this.name = 'NativeStagingError'
    }
}

export interface NativeExportWriterOptions {
    /** The staging key of the `index`-th file this writer fills. */
    keyOf: (index: number) => string
    /** Bytes after which the file is cut and the next write starts a new one; null for a single file. */
    pieceBytes: number | null
    /** Called once file `index` was finished and is complete on disk (the take of a piece). */
    onFinished: (index: number) => Promise<void>
}

/**
 * An `ExportByteWriter` over staging files, one chunked writer per file. Every write is copied into a buffer this writer
 * owns (`CHUNK_MAX` bytes); only a full buffer, and a file's final tail, is handed on, and a handed buffer is never reused
 * or changed, so the caller may overwrite its own array as soon as `write` resolves. A file is cut at `pieceBytes`
 * (not at an entry boundary), finished, and reported through `onFinished` before the next byte is staged, so a piece's
 * staging never overlaps the previous piece's take. `close` finishes the file in progress; a writer that staged nothing
 * after a cut ends there, and one that staged nothing at all still finishes one empty file (index 0).
 *
 * A rejection of the chunked writer ends the writer: it throws `NativeStagingError` (the same one again from every later
 * call), and the temp file of the failed write is already gone. An error of `onFinished` passes through unchanged.
 */
export class NativeExportWriter implements ExportByteWriter {
    private index = 0
    private chunked: ChunkedWriter | null = null
    private buffer: Uint8Array | null = null
    private fill = 0
    private pieceFill = 0
    private closed = false
    private failure: { error: unknown } | null = null

    constructor(private readonly options: NativeExportWriterOptions) {}

    /** The number of files finished so far. */
    get finishedFiles(): number {
        return this.index
    }

    private usable(): void {
        if (this.failure !== null) {
            throw this.failure.error
        }
        if (this.closed) {
            throw new Error('the native export writer is closed')
        }
    }

    private async dropChunked(): Promise<void> {
        const chunked = this.chunked
        this.chunked = null
        this.buffer = null
        this.fill = 0
        if (chunked !== null) {
            await chunked.abort()
        }
    }

    private async staged(work: () => Promise<void>): Promise<void> {
        try {
            await work()
        } catch (error) {
            const wrapped = new NativeStagingError(error)
            this.failure = { error: wrapped }
            await this.dropChunked()
            throw wrapped
        }
    }

    private chunkedWriter(): ChunkedWriter {
        this.chunked ??= createChunkedWriter(this.options.keyOf(this.index), { durable: false })
        return this.chunked
    }

    private async handBuffer(): Promise<void> {
        const full = this.buffer
        if (full === null) {
            return
        }
        this.buffer = null
        this.fill = 0
        await this.staged(() => this.chunkedWriter().write(full))
    }

    private async finishFile(): Promise<void> {
        const tail = this.buffer !== null && this.fill > 0 ? this.buffer.subarray(0, this.fill) : null
        await this.staged(async () => {
            const chunked = this.chunkedWriter()
            if (tail !== null) {
                await chunked.write(tail)
            }
            await chunked.finish()
        })
        const finished = this.index
        this.chunked = null
        this.buffer = null
        this.fill = 0
        this.pieceFill = 0
        this.index += 1
        try {
            await this.options.onFinished(finished)
        } catch (error) {
            this.failure = { error }
            throw error
        }
    }

    async write(data: Uint8Array): Promise<void> {
        this.usable()
        let at = 0
        while (at < data.length) {
            const limit = this.options.pieceBytes
            if (limit !== null && this.pieceFill >= limit) {
                await this.finishFile()
            }
            const room = limit === null ? data.length : limit - this.pieceFill
            const count = Math.min(data.length - at, room, CHUNK_MAX - this.fill)
            this.buffer ??= new Uint8Array(CHUNK_MAX)
            this.buffer.set(data.subarray(at, at + count), this.fill)
            this.fill += count
            this.pieceFill += count
            at += count
            if (this.fill === CHUNK_MAX) {
                await this.handBuffer()
            }
        }
    }

    async close(): Promise<void> {
        this.usable()
        if (this.index > 0 && this.pieceFill === 0 && this.chunked === null) {
            this.closed = true
            return
        }
        await this.finishFile()
        this.closed = true
    }

    async abort(): Promise<void> {
        this.closed = true
        await this.dropChunked()
    }
}

//#endregion

//#region file outcome

export type NativeFileOutcome = 'untouched' | 'deleted' | 'kept'

/** The failure outcome the shell reports for what Rust did to the file. */
export function outcomeOfNativeFile(file: NativeFile | null): NativeFileOutcome {
    return file === 'removed' ? 'deleted' : file === 'untouched' ? 'untouched' : 'kept'
}

/**
 * Stands in for the file writer of a failed export once the native job owns the output: `settle` releases the job
 * through `native_export_abort` (an `open` job's output is removed by Rust under its own checks, a terminal job just
 * releases) and answers what became of the file. A recorded outcome wins over the abort's answer; an abort that
 * cannot be asked, or a job that still writes, leaves the file `kept` and the job flag set, because Rust may still be
 * writing; the job is then handed to a quiet follow, which clears the flag once the slot has let go of the job.
 * It takes no page bytes.
 */
export class NativeExportFileTarget implements ExportByteWriter {
    job: string | null
    /** An outcome the route already knows (a terminal state's file, or `kept` when nothing can be asked). */
    known: NativeFileOutcome | null = null

    constructor(job: string | null) {
        this.job = job
    }

    async write(): Promise<void> {
        throw new Error('the native export target takes no bytes')
    }

    async close(): Promise<void> {
        // The job is closed through `nativeExportClose`, never here.
    }

    async settle(): Promise<NativeFileOutcome> {
        let answered: NativeFileOutcome = 'kept'
        const job = this.job
        if (job !== null) {
            let released = false
            try {
                const reply = await nativeExportAbort(job)
                if (reply !== 'busy') {
                    released = true
                    setNativeExportJob(false)
                    this.job = null
                    answered = reply === 'gone' ? 'kept' : outcomeOfNativeFile(reply)
                }
            } catch (error) {
                console.error(error)
            }
            if (!released) {
                void followNativeExport(null, job, { quiet: true })
                this.job = null
            }
        }
        return this.known ?? answered
    }
}

//#endregion

//#region card

/** The card of a native `.bin` export: the pre-writer steps of the full card, then the native steps in real order. */
export function nativeBackupCard(): ExportShellCard {
    return {
        def: {
            title: language.backupTaskTitle,
            steps: [
                { id: 'collect', label: language.backupStepCollect },
                { id: 'sizes', label: language.backupStepSizes, noun: language.importNounAssets },
                { id: 'nativeDatabase', label: language.nativeBackupStepDatabase },
                { id: 'nativePageEntries', label: language.nativeBackupStepPageEntries, noun: language.backupNounItems, mark: 'transfer_out' },
                { id: 'nativeAssets', label: language.nativeBackupStepAssets, noun: language.importNounAssets, mark: 'transfer_out' },
                { id: 'nativeFinish', label: language.nativeBackupStepFinish },
            ],
            doneHeadline: language.backupTaskDone,
            failedHeadline: language.backupTaskFailed,
        },
    }
}

//#endregion

//#region poll

const realSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
let pollSleep: (ms: number) => Promise<void> = realSleep

/** Replaces the wait between two status polls; null restores the real one. For tests. */
export function overrideNativeExportPollSleepForTests(replacement: ((ms: number) => Promise<void>) | null): void {
    pollSleep = replacement ?? realSleep
}

/** How a terminal failure is told to the person: the asset form for `changed(key)` and `tooLarge(key)`, the plain form otherwise. */
export type NativeExportFailure =
    | { kind: 'changed', key: string }
    | { kind: 'tooLarge', key: string }
    | { kind: 'failed', reason: string }

/** The failure a terminal status stands for, or null for `done`. */
export function nativeExportFailureOf(status: NativeExportStatus): NativeExportFailure | null {
    if (status.state === 'changed' && status.key !== null) {
        return { kind: 'changed', key: status.key }
    }
    if (status.state === 'tooLarge' && status.key !== null) {
        return { kind: 'tooLarge', key: status.key }
    }
    if (status.state === 'done') {
        return null
    }
    return { kind: 'failed', reason: status.reason ?? status.state }
}

/** Consecutive rejected status reads after which the poll gives up (about 10 s at the poll interval). */
const POLL_REJECTIONS_MAX = 20

/**
 * Polls `job` until Rust ends it. Every poll reads the missing keys not seen yet (a page at a time), so `onStatus` always
 * holds the whole list so far. A status read the host rejects is read again on the next poll, and the
 * `POLL_REJECTIONS_MAX`th rejection in a row is thrown; any fully read status resets that count. A job that is gone, or
 * still `open` after `start`, or a reply that is not a status, throws at once. Returns the terminal status.
 */
export async function pollNativeExport(job: string, onStatus: (status: NativeExportStatus, missing: readonly string[]) => void): Promise<{ status: NativeExportStatus, missing: string[] }> {
    const missing: string[] = []
    let rejections = 0
    for (;;) {
        await pollSleep(NATIVE_EXPORT_POLL_MS)
        let status: NativeExportStatus
        try {
            status = await nativeExportStatus(job, missing.length)
            for (;;) {
                missing.push(...status.missingKeys)
                if (status.missingNext === null || status.missingKeys.length === 0) {
                    break
                }
                status = await nativeExportStatus(job, missing.length)
            }
        } catch (error) {
            if (!(error instanceof NativeExportRejected)) {
                throw error
            }
            console.error(error)
            rejections += 1
            if (rejections >= POLL_REJECTIONS_MAX) {
                throw error
            }
            continue
        }
        rejections = 0
        if (status.state === 'none' || status.state === 'open') {
            throw new NativeExportError('state', 'the native job is not copying after the start')
        }
        onStatus(status, missing)
        if (nativeExportTerminal(status.state)) {
            return { status, missing }
        }
    }
}

//#endregion

//#region reattach

export interface NativeExportFollowDeps {
    sleep?: (ms: number) => Promise<void>
    /** No card and no notice: the follow only closes the job and clears the flag. */
    quiet?: boolean
}

/** Close failures after a terminal state that the follower retries before it gives up and leaves the flag set. */
const FOLLOW_CLOSE_ATTEMPTS = 20

/** The failure text of a job a previous page started, from what Rust says about its file. */
function followFailureText(status: NativeExportStatus): string {
    const file = outcomeOfNativeFile(status.file)
    const asset = status.state === 'changed' && status.key !== null ? `'${status.key}'` : null
    if (status.state === 'tooLarge' && status.key !== null) {
        return language.backupFailedAssetTooLarge(`'${status.key}'`, file)
    }
    if (file === 'untouched') {
        return language.backupFailedNothingWritten()
    }
    return file === 'deleted' ? language.backupFailedFileDeleted(asset) : language.backupFailedFileKept(asset)
}

/**
 * Follows the export `job` a previous page left writing, or ended, on the native card from its asset step, until Rust ends it;
 * then closes that job (a close that does not answer `released` is retried), clears the flag, ends the busy entry and
 * tells the person how it ended. Only `job` is polled and closed: when the slot no longer holds it (`noJob`, for example
 * after a later open released it) the follow ends and clears the flag, which that job owned. A job that is writing is never
 * closed. A job that is still `open` is aborted, and the abort is asked again until it answers. Any other failure to read
 * the status keeps polling and keeps the busy entry. A quiet follow (`deps.quiet`, no busy entry) creates no card and
 * tells nothing; it only releases the job and clears the flag.
 */
export async function followNativeExport(busy: BusyHandle | null, job: string, deps: NativeExportFollowDeps = {}): Promise<void> {
    const task = deps.quiet === true ? null : createExportTask({ ...nativeBackupCard().def, cancelledFileKeptNotice: language.backupCancelledFileIncomplete })
    task?.useToken(null)
    task?.open()
    task?.step('nativeAssets')
    let closeFailures = 0
    try {
        for (;;) {
            let status: NativeExportStatus | null = null
            try {
                status = await nativeExportStatus(job)
            } catch (error) {
                if (error instanceof NativeExportError && error.reason === 'noJob') {
                    break
                }
                console.error(error)
            }
            if (status !== null) {
                if (status.state === 'none') {
                    break
                }
                setNativeExportJob(true)
                if (status.state === 'open') {
                    try {
                        if (await nativeExportAbort(job) !== 'busy') {
                            break
                        }
                    } catch (error) {
                        console.error(error)
                    }
                } else if (!nativeExportTerminal(status.state)) {
                    task?.count(status.index, status.total)
                } else {
                    let released = false
                    try {
                        released = await nativeExportClose(job) === 'released'
                    } catch (error) {
                        console.error(error)
                    }
                    if (released) {
                        setNativeExportJob(false)
                        busy?.end()
                        if (status.state === 'done') {
                            task?.done([language.backupFinishedAfterReload, language.backupSnapshotNote])
                        } else {
                            task?.failedWith(followFailureText(status), outcomeOfNativeFile(status.file) === 'kept')
                        }
                        return
                    }
                    closeFailures += 1
                    if (closeFailures >= FOLLOW_CLOSE_ATTEMPTS) {
                        busy?.end()
                        task?.close()
                        return
                    }
                }
            }
            await (deps.sleep ?? pollSleep)(NATIVE_EXPORT_POLL_MS)
        }
    } catch (error) {
        console.error(error)
        busy?.end()
        task?.close()
        return
    }
    setNativeExportJob(false)
    busy?.end()
    task?.close()
}

/**
 * Runs at boot before anything that reads the job flag or the busy entries. A job left `open` never wrote an output byte
 * the native side keeps: it is aborted at once, silently, with no card. A job that writes or has ended is followed on a
 * card; an empty slot shows nothing. Never throws.
 */
export async function nativeExportAtBoot(deps: NativeExportFollowDeps = {}): Promise<void> {
    try {
        let status: NativeExportStatus
        try {
            status = await nativeExportBoot()
        } catch (error) {
            console.error(error)
            return
        }
        if (status.state === 'none') {
            return
        }
        if (status.state === 'open') {
            if (status.job !== null) {
                try {
                    await nativeExportAbort(status.job)
                } catch (error) {
                    console.error(error)
                }
            }
            return
        }
        if (status.job === null) {
            // Rust names the token of every job it reports; without one there is nothing to follow.
            console.error(new NativeExportError('badReply', 'the native boot status has a job state and no token'))
            return
        }
        // Both before this function returns, so the maintenance step and the launch drains below see them.
        setNativeExportJob(true)
        const busy = beginBusy('backupSave')
        void followNativeExport(busy, status.job, deps)
    } catch (error) {
        console.error(error)
    }
}

//#endregion
