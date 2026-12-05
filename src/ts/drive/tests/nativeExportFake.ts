/**
 * A stateful TypeScript stand-in of the Tauri side of a desktop `.bin` export, for the page-side tests of the native
 * export route (stage A of #1131). It answers the commands the JS export already uses by delegating to the desktop fake
 * of `src/ts/storage/tests/tauriDesktopFake.ts`, so the chunked staging writes land in the file model of the fake file
 * system like the real ones. A mocked command is not evidence about the native side: the Rust behaviour is covered by
 * the `native_export` tests of `src-tauri`.
 *
 * Records every `invoke` as a call-log row (command, argument summary, request/response payload lengths, and the keys of
 * watched assets whose bytes a payload holds). Staging files are the entries of the file model under
 * `derived/export-staging/`; `seal` runs the tiling check and unlinks the database staging name; `take` appends a piece to
 * the in-memory output through one framing parser that runs across pieces (a `database.risudat` entry in the page stream is
 * `badStaging`); `start` appends the framed assets in key order, then the sealed database. Every reply is `Ok(json)`
 * except an unknown command, which rejects with a string as Tauri rejects an unregistered one.
 */
import { encodeBackupEntryHeader } from 'src/ts/exportWriters'
import type { DesktopInvokeFake } from 'src/ts/storage/tests/tauriDesktopFake'
import type { FakeTauriFs } from 'src/ts/storage/tests/tauriFsFake'

export const STAGING_DIR = 'derived/export-staging/'
export const NATIVE_EXPORT_COMMANDS = [
    'native_export_open_path', 'native_export_open_uri', 'native_export_seal', 'native_export_keys', 'native_export_take', 'native_export_start',
    'native_export_status', 'native_export_boot', 'native_export_abort', 'native_export_close',
] as const

const KEYS_PER_CALL_MAX = 4096
const KEY_TEXT_PER_CALL_MAX = 1024 * 1024
const KEY_BOUND_BYTES = 192 * 1024 * 1024
const MISSING_PAGE = 256
const DB_ENTRY_NAME = 'database.risudat'

type JobState = 'open' | 'writing' | 'done' | 'failed' | 'changed' | 'tooLarge'
type FileOutcome = 'removed' | 'kept' | 'untouched'

export interface NativeExportCall {
    seq: number
    command: string
    summary: Record<string, unknown>
    requestBytes: number
    responseBytes: number
    /** Keys of the watched assets whose bytes appear in the request or the response payload. */
    assetBytes: string[]
    rejected?: string
}

export interface NativeExportFakeOptions {
    fs: FakeTauriFs
    desktop: DesktopInvokeFake
}

export interface NativeExportKnobs {
    /** Every `native_export_*` command rejects as Tauri rejects an unregistered command (the base build). */
    unknownCommands: boolean
    /** `native_export_open_path` answers `{ refused, touched }` and creates nothing. */
    refuseOpen: { reason: string, touched: 'none' | 'removed' | 'kept' } | null
    /** A chunk write whose decoded key matches fails with an out-of-space text. */
    rejectChunk: ((key: string) => boolean) | null
    /** `native_export_seal` answers `{ refused: 'io' }`. */
    sealRefusedIo: boolean
    /** `native_export_close` answers this value verbatim. */
    closeAnswer: unknown
    /** The terminal state the copy reaches. */
    outcome: 'done' | 'changed' | 'tooLarge' | { failed: string }
    /** The asset key a `changed` or `tooLarge` terminal state names; `null` names none. */
    outcomeKey: string | null
    /** Status polls answered `writing` after `start` before the terminal state shows. */
    writingPolls: number
    /** `native_export_keys` answers `{ refused: 'overBound' }`. */
    keysOverBound: boolean
}

interface Job {
    token: string
    path: string
    /** `uri`: a document the save dialog returned; its failures report `kept` and it is never removed. */
    arm: 'path' | 'uri'
    state: JobState
    sealed: Uint8Array | null
    keys: string[]
    keyBytes: number
    nextIndex: number
    parser: FrameParser
    bytesWritten: number
    missing: number
    missingKeys: string[]
    index: number
    reason: string | null
    key: string | null
    file: FileOutcome | null
    pollsLeft: number
}

/** `[nameLength u32][name][dataLength u32][data]` parsed across pieces; it only watches names. */
class FrameParser {
    private head = new Uint8Array(0)
    private stage: 'nameLength' | 'name' | 'dataLength' | 'data' = 'nameLength'
    private remaining = 0
    private nameBytes = new Uint8Array(0)

    get midEntry(): boolean {
        return this.stage !== 'nameLength' || this.head.length > 0
    }

    /** Feeds one piece; false once a `database.risudat` header was seen. */
    feed(piece: Uint8Array): boolean {
        let at = 0
        while (at < piece.length) {
            if (this.stage === 'nameLength' || this.stage === 'dataLength') {
                const take = Math.min(4 - this.head.length, piece.length - at)
                const next = new Uint8Array(this.head.length + take)
                next.set(this.head, 0)
                next.set(piece.subarray(at, at + take), this.head.length)
                this.head = next
                at += take
                if (this.head.length < 4) {
                    break
                }
                const value = new DataView(this.head.buffer, this.head.byteOffset, 4).getUint32(0, true)
                this.head = new Uint8Array(0)
                this.remaining = value
                if (this.stage === 'nameLength') {
                    this.nameBytes = new Uint8Array(0)
                    this.stage = value === 0 ? 'dataLength' : 'name'
                } else {
                    this.stage = value === 0 ? 'nameLength' : 'data'
                }
            } else if (this.stage === 'name') {
                const take = Math.min(this.remaining, piece.length - at)
                const next = new Uint8Array(this.nameBytes.length + take)
                next.set(this.nameBytes, 0)
                next.set(piece.subarray(at, at + take), this.nameBytes.length)
                this.nameBytes = next
                at += take
                this.remaining -= take
                if (this.remaining === 0) {
                    if (new TextDecoder().decode(this.nameBytes) === DB_ENTRY_NAME) {
                        return false
                    }
                    this.stage = 'dataLength'
                }
            } else {
                const take = Math.min(this.remaining, piece.length - at)
                at += take
                this.remaining -= take
                if (this.remaining === 0) {
                    this.stage = 'nameLength'
                }
            }
        }
        return true
    }
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0))
    let at = 0
    for (const part of parts) {
        out.set(part, at)
        at += part.length
    }
    return out
}

/** The staged database must be exactly one `database.risudat` entry whose declared length tiles the bytes. */
function tilesAsDatabase(bytes: Uint8Array): boolean {
    if (bytes.length < 8) {
        return false
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const nameLength = view.getUint32(0, true)
    if (4 + nameLength + 4 > bytes.length) {
        return false
    }
    if (new TextDecoder().decode(bytes.subarray(4, 4 + nameLength)) !== DB_ENTRY_NAME) {
        return false
    }
    const dataLength = view.getUint32(4 + nameLength, true)
    return dataLength > 0 && 4 + nameLength + 4 + dataLength === bytes.length
}

/** The frames of `get_assets_batch`: status byte, u32 length, body; 0 ok, 1 missing, 4 large, 5 deferred. */
function frames(keys: readonly string[], read: (key: string) => Uint8Array | undefined, budget: number): ArrayBuffer {
    const out: Uint8Array[] = []
    let served = 0
    let exhausted = false
    const push = (status: number, body: Uint8Array) => {
        const frame = new Uint8Array(5 + body.length)
        frame[0] = status
        new DataView(frame.buffer).setUint32(1, body.length, true)
        frame.set(body, 5)
        out.push(frame)
    }
    for (const key of keys) {
        const file = read(key)
        if (exhausted) {
            push(5, new Uint8Array(0))
        } else if (file === undefined) {
            push(1, new Uint8Array(0))
        } else if (file.length > budget) {
            push(4, new Uint8Array(0))
        } else if (served > 0 && served + file.length > budget) {
            exhausted = true
            push(5, new Uint8Array(0))
        } else {
            served += file.length
            push(0, file)
        }
    }
    return concat(out).buffer as ArrayBuffer
}

function contains(haystack: Uint8Array, needle: Uint8Array): boolean {
    return Buffer.from(haystack.buffer, haystack.byteOffset, haystack.byteLength).indexOf(needle) >= 0
}

function defaultKnobs(): NativeExportKnobs {
    return {
        unknownCommands: false,
        refuseOpen: null,
        rejectChunk: null,
        sealRefusedIo: false,
        closeAnswer: undefined,
        outcome: 'done',
        outcomeKey: null,
        writingPolls: 0,
        keysOverBound: false,
    }
}

export function createNativeExportFake(options: NativeExportFakeOptions) {
    const { fs, desktop } = options
    const log: NativeExportCall[] = []
    const watched = new Map<string, Uint8Array>()
    const knobs: NativeExportKnobs = defaultKnobs()
    let job: Job | null = null
    let counter = 0
    let output: Uint8Array[] = []
    let outputPath: string | null = null
    let outputExists = false
    let lastKnownJob: string | null = null

    function stagingKeys(): string[] {
        return [...fs.files.keys()].filter((key) => key.startsWith(STAGING_DIR))
    }

    function clearStaging(): void {
        for (const key of stagingKeys()) {
            fs.files.delete(key)
        }
    }

    function newToken(): string {
        counter += 1
        return (0xabc0000000000000n + BigInt(counter)).toString(16).padStart(16, '0')
    }

    function appendOutput(bytes: Uint8Array): void {
        output.push(bytes.slice())
        if (job) {
            job.bytesWritten += bytes.length
        }
    }

    function removeOutput(): FileOutcome {
        if (!outputExists) {
            return 'untouched'
        }
        output = []
        outputExists = false
        return 'removed'
    }

    function validAssetKey(key: string): boolean {
        return key.startsWith('assets/') && key.length > 'assets/'.length && !key.includes('..') && !key.includes('\\') && !key.includes('\0')
    }

    function failedFile(current: Job): FileOutcome {
        return current.arm === 'uri' ? 'kept' : removeOutput()
    }

    function finishCopy(current: Job): void {
        const outcome = knobs.outcome
        if (outcome === 'changed' || outcome === 'tooLarge') {
            current.state = outcome
            current.key = knobs.outcomeKey
            current.file = failedFile(current)
        } else if (typeof outcome === 'object') {
            current.state = 'failed'
            current.reason = outcome.failed
            current.file = failedFile(current)
        } else {
            current.state = 'done'
        }
    }

    function runCopy(current: Job): void {
        const encoder = new TextEncoder()
        let index = 0
        for (const key of current.keys) {
            const bytes = validAssetKey(key) ? fs.files.get(key) : undefined
            if (bytes === undefined) {
                current.missing += 1
                current.missingKeys.push(key)
            } else {
                appendOutput(encodeBackupEntryHeader(encoder.encode(key.slice(key.lastIndexOf('/') + 1)), bytes.length))
                appendOutput(bytes)
            }
            index += 1
        }
        current.index = index
        if (current.sealed !== null) {
            appendOutput(current.sealed)
        }
        current.state = 'writing'
        current.pollsLeft = knobs.writingPolls
        if (current.pollsLeft === 0) {
            finishCopy(current)
        }
    }

    function statusObject(current: Job | null, missingFrom: number | null): Record<string, unknown> {
        if (current === null) {
            return { ok: true, job: null, state: 'none', total: 0, index: 0, written: 0, missing: 0, bytesWritten: 0, synced: null, reason: null, key: null, file: null, missingKeys: [], missingNext: null }
        }
        if (current.state === 'writing' && current.pollsLeft > 0) {
            current.pollsLeft -= 1
            if (current.pollsLeft === 0) {
                finishCopy(current)
            }
        }
        const from = missingFrom ?? 0
        const slice = current.missingKeys.slice(from, from + MISSING_PAGE)
        return {
            ok: true,
            job: current.token,
            state: current.state,
            total: current.keys.length,
            index: current.index,
            written: current.index - current.missing,
            missing: current.missing,
            bytesWritten: current.bytesWritten,
            synced: current.state === 'done' ? true : null,
            reason: current.reason,
            key: current.key,
            file: current.file,
            missingKeys: slice,
            missingNext: from + slice.length < current.missingKeys.length ? from + slice.length : null,
        }
    }

    /** The part of an open both arms share: a stale open job is aborted, staging is cleared, and the output exists empty. */
    function openJob(path: string, arm: 'path' | 'uri'): unknown {
        if (job !== null && job.state === 'open' && job.arm === 'path') {
            removeOutput()
        }
        if (job !== null && job.state === 'open') {
            job = null
        }
        fs.directories.add('derived')
        fs.directories.add('derived/export-staging')
        clearStaging()
        output = []
        outputExists = true
        outputPath = path
        job = {
            token: newToken(), path, arm, state: 'open', sealed: null, keys: [], keyBytes: 0, nextIndex: 0, parser: new FrameParser(),
            bytesWritten: 0, missing: 0, missingKeys: [], index: 0, reason: null, key: null, file: null, pollsLeft: 0,
        }
        lastKnownJob = job.token
        return { ok: true, job: job.token }
    }

    function nativeCommand(command: string, args: Record<string, unknown> | undefined): unknown {
        const a = args ?? {}
        if (command === 'native_export_open_path') {
            const path = typeof a.path === 'string' ? a.path : ''
            if (knobs.refuseOpen !== null) {
                return { refused: knobs.refuseOpen.reason, touched: knobs.refuseOpen.touched }
            }
            if (path.length === 0 || path.includes('\0') || !(path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path))) {
                return { refused: 'path', touched: 'none' }
            }
            if (job !== null && job.state === 'writing') {
                return { refused: 'busy', touched: 'none' }
            }
            return openJob(path, 'path')
        }
        if (command === 'native_export_open_uri') {
            const uri = typeof a.uri === 'string' ? a.uri : ''
            if (knobs.refuseOpen !== null) {
                return { refused: knobs.refuseOpen.reason, touched: knobs.refuseOpen.touched }
            }
            if (!uri.startsWith('content://') || uri.includes('\0')) {
                return { refused: 'target', touched: 'none' }
            }
            if (job !== null && job.state === 'writing') {
                return { refused: 'busy', touched: 'none' }
            }
            return openJob(uri, 'uri')
        }
        if (command === 'native_export_status') {
            const token = typeof a.job === 'string' ? a.job : null
            if (token !== null && (job === null || job.token !== token)) {
                return { refused: 'noJob' }
            }
            const from = typeof a.missing_from === 'number' ? a.missing_from : typeof a.missingFrom === 'number' ? a.missingFrom : null
            return statusObject(job, from)
        }
        if (command === 'native_export_boot') {
            if (job === null) {
                clearStaging()
            }
            return statusObject(job, null)
        }
        const token = a.job
        if (typeof token !== 'string' || job === null || job.token !== token) {
            return { refused: 'noJob' }
        }
        const current = job
        switch (command) {
            case 'native_export_seal': {
                if (current.state !== 'open' || current.sealed !== null) {
                    return { error: 'state' }
                }
                if (knobs.sealRefusedIo) {
                    return { refused: 'io' }
                }
                const dbKey = `${STAGING_DIR}${current.token}-db.bin`
                const staged = fs.files.get(dbKey)
                if (staged === undefined) {
                    return { refused: 'io' }
                }
                if (!tilesAsDatabase(staged)) {
                    return { error: 'badStaging' }
                }
                current.sealed = staged.slice()
                fs.files.delete(dbKey)
                return { ok: true }
            }
            case 'native_export_keys': {
                if (current.state !== 'open') {
                    return { error: 'state' }
                }
                const keys = Array.isArray(a.keys) ? a.keys.filter((key): key is string => typeof key === 'string') : []
                const text = keys.reduce((n, key) => n + new TextEncoder().encode(key).length, 0)
                if (keys.length > KEYS_PER_CALL_MAX || text > KEY_TEXT_PER_CALL_MAX) {
                    return { error: 'page' }
                }
                if (knobs.keysOverBound || current.keyBytes + text > KEY_BOUND_BYTES) {
                    return { refused: 'overBound' }
                }
                current.keys.push(...keys)
                current.keyBytes += text
                return { ok: true, total: current.keys.length }
            }
            case 'native_export_take': {
                if (current.state !== 'open' || current.sealed === null) {
                    return { error: 'state' }
                }
                if (a.n !== current.nextIndex) {
                    return { error: 'index' }
                }
                const pieceKey = `${STAGING_DIR}${current.token}-p${current.nextIndex}.bin`
                const piece = fs.files.get(pieceKey)
                if (piece === undefined || !current.parser.feed(piece)) {
                    return { error: 'badStaging' }
                }
                appendOutput(piece)
                fs.files.delete(pieceKey)
                current.nextIndex += 1
                return { ok: true, bytesWritten: current.bytesWritten }
            }
            case 'native_export_start': {
                if (current.state !== 'open') {
                    return { error: 'state' }
                }
                if (current.sealed === null) {
                    return { error: 'notSealed' }
                }
                if (current.parser.midEntry) {
                    return { error: 'badStaging' }
                }
                runCopy(current)
                return { ok: true }
            }
            case 'native_export_abort': {
                if (current.state === 'writing') {
                    return { refused: 'busy' }
                }
                let file: FileOutcome
                if (current.state === 'open' && current.arm === 'uri') {
                    file = 'kept'
                } else if (current.state === 'open') {
                    file = current.bytesWritten === 0 ? 'untouched' : removeOutput()
                    outputExists = current.bytesWritten === 0 ? outputExists : false
                } else {
                    file = current.file ?? 'untouched'
                }
                clearStaging()
                job = null
                return { ok: true, file }
            }
            case 'native_export_close': {
                if (knobs.closeAnswer !== undefined) {
                    return knobs.closeAnswer
                }
                if (current.state === 'writing') {
                    return { refused: 'busy' }
                }
                if (current.state === 'open' && current.bytesWritten > 0) {
                    return { refused: 'notEmpty' }
                }
                clearStaging()
                job = null
                return { ok: true, closed: 'released' }
            }
            default:
                throw `Command ${command} not found`
        }
    }

    function payloadOf(args: unknown): Uint8Array | null {
        if (args instanceof Uint8Array) {
            return args
        }
        if (typeof args === 'object' && args !== null) {
            const data = (args as { data?: unknown }).data
            if (typeof data === 'string') {
                return Buffer.from(data, 'base64')
            }
        }
        return null
    }

    function summarize(command: string, args: unknown, invokeOptions: { headers?: Record<string, string> } | undefined): Record<string, unknown> {
        const headerKey = invokeOptions?.headers?.['x-risu-key']
        if (command === 'write_chunk_raw' && typeof headerKey === 'string') {
            return { key: decodeURIComponent(headerKey), last: invokeOptions?.headers?.['x-risu-last'] === '1' }
        }
        if (typeof args === 'object' && args !== null && !(args instanceof Uint8Array)) {
            const record = args as Record<string, unknown>
            const out: Record<string, unknown> = {}
            for (const name of ['key', 'keys', 'job', 'n', 'path', 'uri', 'id', 'last', 'offset', 'len']) {
                if (name in record) {
                    out[name] = record[name]
                }
            }
            return out
        }
        return {}
    }

    function assetsIn(bytes: Uint8Array | null): string[] {
        if (bytes === null) {
            return []
        }
        const found: string[] = []
        for (const [key, probe] of watched) {
            if (contains(bytes, probe)) {
                found.push(key)
            }
        }
        return found
    }

    async function invoke(command: string, args?: unknown, invokeOptions?: { headers?: Record<string, string> }): Promise<unknown> {
        const request = payloadOf(args)
        const row: NativeExportCall = {
            seq: log.length,
            command,
            summary: summarize(command, args, invokeOptions),
            requestBytes: request?.length ?? 0,
            responseBytes: 0,
            assetBytes: assetsIn(request),
        }
        log.push(row)
        try {
            if (command.startsWith('native_export_')) {
                if (knobs.unknownCommands) {
                    throw `Command ${command} not found`
                }
                return nativeCommand(command, args as Record<string, unknown> | undefined)
            }
            if (command === 'write_chunk_raw' || command === 'write_chunk') {
                const key = command === 'write_chunk_raw' ? String(row.summary.key) : String((args as { key?: unknown } | undefined)?.key)
                if (knobs.rejectChunk !== null && knobs.rejectChunk(key)) {
                    const message = 'No space left on device (os error 28)'
                    if (command === 'write_chunk_raw') {
                        return { k: 'error', message }
                    }
                    throw message
                }
            }
            if (command === 'list_assets_sized') {
                return fs.listing('assets').map((name) => [`assets/${name}`, fs.files.get(`assets/${name}`)?.length ?? 0])
            }
            if (command === 'get_assets_batch') {
                const keys = (args as { keys: string[] }).keys
                const reply = frames(keys, (key) => fs.files.get(key), 4 * 1024 * 1024)
                row.responseBytes = reply.byteLength
                row.assetBytes = [...new Set([...row.assetBytes, ...assetsIn(new Uint8Array(reply))])]
                return reply
            }
            const result = await desktop.invoke(command, args, invokeOptions as never)
            if (result instanceof ArrayBuffer) {
                row.responseBytes = result.byteLength
                row.assetBytes = [...new Set([...row.assetBytes, ...assetsIn(new Uint8Array(result))])]
            }
            return result
        } catch (error) {
            row.rejected = String(error)
            throw error
        }
    }

    return {
        invoke,
        knobs,
        log,
        commands: (): string[] => log.map((call) => call.command),
        callsOf: (command: string): NativeExportCall[] => log.filter((call) => call.command === command),
        /** Registers an asset's bytes so a payload that holds a slice of them is reported in `assetBytes`. */
        watchAsset(key: string, bytes: Uint8Array): void {
            if (bytes.length < 32) {
                throw new Error('a watched asset needs at least 32 bytes to be recognised')
            }
            const middle = Math.floor((bytes.length - 32) / 2)
            watched.set(key, bytes.slice(middle, middle + 32))
        },
        callsWithAssetBytes: (): NativeExportCall[] => log.filter((call) => call.assetBytes.length > 0),
        /** Adds a named row to the log, so a test can order a page-side event against the commands. */
        mark(name: string): void {
            log.push({ seq: log.length, command: `mark:${name}`, summary: {}, requestBytes: 0, responseBytes: 0, assetBytes: [] })
        },
        /** The output file as Rust left it, or `null` when no file exists. */
        outputBytes: (): Uint8Array | null => (outputExists ? concat(output) : null),
        outputExists: (): boolean => outputExists,
        outputPath: (): string | null => outputPath,
        currentJob: (): string | null => job?.token ?? null,
        lastJob: (): string | null => lastKnownJob,
        jobState: (): JobState | 'none' => job?.state ?? 'none',
        stagingKeys,
        reset(): void {
            log.length = 0
            watched.clear()
            Object.assign(knobs, defaultKnobs())
            job = null
            counter = 0
            output = []
            outputPath = null
            outputExists = false
            lastKnownJob = null
        },
    }
}

export type NativeExportFake = ReturnType<typeof createNativeExportFake>
