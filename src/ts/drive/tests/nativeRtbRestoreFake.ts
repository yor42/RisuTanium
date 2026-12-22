/**
 * A TypeScript stand-in of the seven `native_rtb_restore_*` commands (`src-tauri/src/native_rtb_restore.rs`) and of the import
 * slot's status command, for the page-side tests of the native `.rtb` restore copy. It mirrors the Rust contract the page
 * relies on: camelCase arguments (a wrong argument name rejects as Tauri's deserializer does), an empty slot answers
 * `{state:'none'}` to a status with no token and `noJob` to a status with one, `open` answers `changed` for a wrong size and
 * leaves no job, a refused plan page moves the job to `refused`, `start` checks `expect` against the planned totals, and
 * `close` answers `busy` while copying. The copy reads the planned entries out of the `.rtb` bytes it was given (a method 8
 * entry is inflated) and checks each local header, name CRC and body CRC before it writes into the in-memory file model the
 * test passes in. A mocked command is not evidence about the native side: the Rust behaviour is covered by the
 * `native_rtb_restore` tests of `src-tauri`. Rejections are strings, as the Tauri bridge rejects.
 */
import { inflateSync } from 'fflate'
import { CRC32_INIT, crc32Final, crc32Update } from '../rtb/crc32Running'

export interface RestoreFakeItem {
    entry: number
    offset: number
    limit: number
    nameLength: number
    nameCrc: number
    method: number
    compressedSize: number
    size: number
    crc: number
    key: string
    mode: number
    group: number
}

export interface RestoreFakeCall {
    command: string
    args: Record<string, unknown>
}

type FakeState = 'opened' | 'planned' | 'refused' | 'copying' | 'done' | 'changed' | 'sourceRead' | 'corrupt' | 'failed' | 'aborted'

interface FakeJob {
    token: string
    bytes: Uint8Array
    state: FakeState
    items: RestoreFakeItem[]
    invalid: { entry: number, reason: string }[]
    ingested: number
    ingestedBytes: number
    plannedBytes: number
    written: number
    present: number
    bytesDone: number
    pollsLeft: number
    failure: { cause: string, entry: number | null, detail: string } | null
    /** The sealed file's twin and key when the opened bytes are a sealed file; null for a plain one. */
    sealed: RestoreFakeSealed | null
    /** True from the open of a sealed file until a good unseal; a locked job refuses every plan page. */
    locked: boolean
    unsealTried: boolean
}

/** What a sealed `content://` source stands for: the plain `.rtb` its payload decrypts to and the key and geometry that open it. */
export interface RestoreFakeSealed {
    key: Uint8Array
    twin: Uint8Array
    headerLen: number
    chunkSize: number
}

export interface RestoreFakeHold {
    /** Resolves when the held call has arrived. */
    reached: Promise<void>
    release(): void
}

export interface RestoreFakeControl {
    /** The `k`-th call (1-based) of `command`, or of any restore command when `command` is null, rejects with `text`. */
    fail(command: string | null, k: number, text: string): void
    /** The `k`-th call of `command` runs, then rejects with `text`: the answer is lost, the effect stays. */
    lose(command: string, k: number, text: string): void
    /** The `k`-th call of `command` answers `value` as it is (a function is called with the arguments), without running. */
    reply(command: string, k: number, value: unknown): void
    /** The `k`-th call of `command` stays pending until released. */
    hold(command: string, k: number): RestoreFakeHold
    /** Status calls on a copying job that answer `copying` before the copy ends. */
    copyingPolls: number
    /** The `bytes` the copying polls report, one per poll, in order. */
    samples: number[]
    /** The state the copy ends in. */
    terminal: 'done' | 'changed' | 'sourceRead' | 'corrupt' | 'failed' | 'aborted'
    /** Store keys the plan refuses by name (invalid records). */
    invalidKeys: Set<string>
    /** The import slot's untokened status reply. */
    importStatus: unknown
    /** Every restore command rejects as an unregistered command does. */
    missing: boolean
    /** Runs at the `start` call after the checks, before the job becomes `copying`. */
    onStart: (() => void) | null
    /** `start` ends the job in this terminal state and answers with its code, as a source that moved does. */
    startRefuse: 'changed' | 'sourceRead' | null
    /** Added to the `written` count a status reports; a defect injection for the page's own count check. */
    countSkew: number
}

const PLAN_PAGE_MAX = 4096
const RESTORE_PREFIX = 'native_rtb_restore_'
const ITEM_FIELDS = ['entry', 'offset', 'limit', 'nameLength', 'nameCrc', 'method', 'compressedSize', 'size', 'crc', 'key', 'mode', 'group']

function u16(bytes: Uint8Array, at: number): number {
    return new DataView(bytes.buffer, bytes.byteOffset + at, 2).getUint16(0, true)
}

function u32(bytes: Uint8Array, at: number): number {
    return new DataView(bytes.buffer, bytes.byteOffset + at, 4).getUint32(0, true)
}

function crcOf(bytes: Uint8Array): number {
    return crc32Final(crc32Update(CRC32_INIT, bytes))
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
    return a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0
}

export function createNativeRtbRestoreFake(files: Map<string, Uint8Array>) {
    /** The bytes a `content://` URI opens. */
    const sources = new Map<string, Uint8Array>()
    /** The sealed sources among `sources`, by URI; the source bytes are the sealed file as stored. */
    const sealedSources = new Map<string, RestoreFakeSealed>()
    const calls: RestoreFakeCall[] = []
    /** Every plan page the page sent, in order. */
    const planned: RestoreFakeItem[][] = []
    const counts = new Map<string, number>()
    let anyCount = 0
    let job: FakeJob | null = null
    let counter = 0
    let ctl: RestoreFakeControl = freshControl()
    const failures: { command: string | null, k: number, text: string }[] = []
    const replies: { command: string, k: number, value: unknown }[] = []
    const losses: { command: string, k: number, text: string }[] = []
    let started = 0
    const holds: { command: string, k: number, gate: Promise<void>, reach: () => void }[] = []

    function freshControl(): RestoreFakeControl {
        return {
            fail: (command, k, text) => { failures.push({ command, k, text }) },
            reply: (command, k, value) => { replies.push({ command, k, value }) },
            lose: (command, k, text) => { losses.push({ command, k, text }) },
            hold: (command, k) => {
                let release = (): void => { }
                let reach = (): void => { }
                const gate = new Promise<void>((resolve) => { release = resolve })
                const reached = new Promise<void>((resolve) => { reach = resolve })
                holds.push({ command, k, gate, reach })
                return { reached, release }
            },
            copyingPolls: 0,
            samples: [],
            terminal: 'done',
            invalidKeys: new Set(),
            importStatus: { state: 'none' },
            missing: false,
            onStart: null,
            startRefuse: null,
            countSkew: 0,
        }
    }

    function newToken(): string {
        counter += 1
        return (0xdef000 + counter).toString(16).padStart(16, '0')
    }

    function slotJob(token: unknown): FakeJob {
        if (job === null || job.token !== token) {
            throw 'noJob'
        }
        return job
    }

    function refuse(current: FakeJob, code: string, entry: number | null): never {
        current.state = 'refused'
        current.items = []
        current.failure = { cause: 'plan', entry, detail: code }
        throw code
    }

    function statusOf(current: FakeJob, invalidFrom: number, bytes: number): Record<string, unknown> {
        const page = current.invalid.slice(invalidFrom, invalidFrom + 1000)
        const shown = invalidFrom + page.length
        return {
            job: current.token,
            state: current.state,
            size: current.bytes.length,
            planned: current.ingested,
            plannedBytes: current.plannedBytes,
            counts: { written: current.written + ctl.countSkew, present: current.present, invalid: current.invalid.length },
            bytes,
            idleMs: current.state === 'copying' ? 0 : null,
            current: null,
            invalid: page,
            invalidNext: shown < current.invalid.length ? shown : null,
            flushFailed: false,
            failure: current.failure,
        }
    }

    /** The bytes of a raw deflate extent, or null for a stream fflate refuses (Rust ends such an entry corrupt as well). */
    function inflated(extent: Uint8Array): Uint8Array | null {
        try {
            return inflateSync(extent)
        } catch {
            return null
        }
    }

    /** Checks one planned entry against the file the way Rust does before it gives the final name; false ends the copy corrupt. */
    function copyOne(current: FakeJob, item: RestoreFakeItem): boolean {
        const { bytes } = current
        const at = item.offset
        if (at + 30 > bytes.length || u32(bytes, at) !== 0x04034b50) {
            return false
        }
        const nameLength = u16(bytes, at + 26)
        const extraLength = u16(bytes, at + 28)
        const name = bytes.subarray(at + 30, at + 30 + nameLength)
        if (nameLength !== item.nameLength || crcOf(name) !== item.nameCrc) {
            return false
        }
        const start = at + 30 + nameLength + extraLength
        if (start + item.compressedSize > item.limit) {
            return false
        }
        const body = item.method === 8 ? inflated(bytes.subarray(start, start + item.compressedSize)) : bytes.slice(start, start + item.size)
        if (body === null || body.length !== item.size || crcOf(body) !== item.crc) {
            return false
        }
        const held = files.get(item.key)
        if (item.mode === 1 && held !== undefined && held.length === item.size && crcOf(held) === item.crc && sameBytes(held, body)) {
            current.present += 1
        } else {
            files.set(item.key, body)
            current.written += 1
        }
        current.bytesDone += item.size
        return true
    }

    function finishCopy(current: FakeJob): void {
        if (ctl.terminal === 'done') {
            for (const item of current.items) {
                if (!copyOne(current, item)) {
                    current.state = 'corrupt'
                    current.failure = { cause: 'corrupt', entry: item.entry, detail: 'local-header' }
                    return
                }
            }
        } else if (ctl.terminal === 'corrupt') {
            current.failure = { cause: 'corrupt', entry: null, detail: 'crc' }
        } else if (ctl.terminal === 'failed') {
            current.failure = { cause: 'write', entry: null, detail: 'scratch: the copy failed' }
        } else if (ctl.terminal !== 'aborted') {
            current.failure = { cause: ctl.terminal, entry: null, detail: 'scratch' }
        }
        current.state = ctl.terminal
    }

    function requireArgs(args: Record<string, unknown>, names: string[]): void {
        const keys = Object.keys(args).sort()
        if (keys.join(',') !== [...names].sort().join(',')) {
            throw `invalid args: expected ${names.join(',')}`
        }
    }

    function run(command: string, args: Record<string, unknown>): unknown {
        switch (command) {
            case 'native_rtb_restore_open_uri': {
                requireArgs(args, ['uri', 'expectedSize'])
                if (typeof args.uri !== 'string' || typeof args.expectedSize !== 'number') {
                    throw 'invalid args: uri or expectedSize'
                }
                const bytes = sources.get(args.uri)
                if (bytes === undefined) {
                    throw 'refused-target: scratch'
                }
                if (job !== null && job.state === 'copying') {
                    throw 'busy'
                }
                if (bytes.length !== args.expectedSize) {
                    throw 'changed'
                }
                job = {
                    token: newToken(), bytes, state: 'opened', items: [], invalid: [], ingested: 0, ingestedBytes: 0, plannedBytes: 0,
                    written: 0, present: 0, bytesDone: 0, pollsLeft: 0, failure: null, sealed: sealedSources.get(args.uri) ?? null, locked: sealedSources.has(args.uri), unsealTried: false,
                }
                return { job: job.token, size: bytes.length }
            }
            case 'native_rtb_restore_plan': {
                requireArgs(args, ['job', 'entries'])
                const current = slotJob(args.job)
                if (current.state !== 'opened' && current.state !== 'planned') {
                    throw 'badState'
                }
                if (current.locked) {
                    refuse(current, 'unsupported', null)
                }
                const entries = args.entries as Record<string, unknown>[]
                if (!Array.isArray(entries)) {
                    throw 'invalid args: entries'
                }
                for (const row of entries) {
                    if (Object.keys(row).sort().join(',') !== [...ITEM_FIELDS].sort().join(',')) {
                        throw 'invalid args: unknown or missing item field'
                    }
                }
                if (entries.length > PLAN_PAGE_MAX) {
                    refuse(current, 'overBound', null)
                }
                const items = entries as unknown as RestoreFakeItem[]
                let last = current.items.length + current.invalid.length === 0 ? -1 : Math.max(...current.items.map((item) => item.entry), ...current.invalid.map((row) => row.entry))
                const queued: RestoreFakeItem[] = []
                const invalid: { entry: number, reason: string }[] = []
                let bytes = 0
                let queuedBytes = 0
                for (const item of items) {
                    if (item.method !== 0 && item.method !== 8) {
                        refuse(current, 'unsupported', item.entry)
                    }
                    if ((item.method === 0 && item.compressedSize !== item.size) || item.mode > 1) {
                        refuse(current, 'badItem', item.entry)
                    }
                    if (new TextEncoder().encode(item.key).length > 4096) {
                        refuse(current, 'badKey', item.entry)
                    }
                    if (item.entry <= last) {
                        refuse(current, 'badOrder', item.entry)
                    }
                    last = item.entry
                    bytes += item.size
                    if (ctl.invalidKeys.has(item.key)) {
                        invalid.push({ entry: item.entry, reason: 'invalid' })
                    } else {
                        queued.push(item)
                        queuedBytes += item.size
                    }
                }
                planned.push(items)
                current.items.push(...queued)
                current.invalid.push(...invalid)
                current.ingested += items.length
                current.ingestedBytes += bytes
                current.plannedBytes += queuedBytes
                current.state = 'planned'
                return { accepted: queued.length, refused: invalid.length }
            }
            case 'native_rtb_restore_unseal': {
                requireArgs(args, ['job', 'key', 'chunkSize', 'headerLen', 'plainSize'])
                const current = slotJob(args.job)
                if (current.state !== 'opened' || !current.locked || current.unsealTried || current.sealed === null) {
                    throw 'badState'
                }
                current.unsealTried = true
                const decoded = typeof args.key === 'string' ? Buffer.from(args.key, 'base64') : Buffer.alloc(0)
                const sealed = current.sealed
                const code = decoded.length !== 32 ? 'sealBad'
                    : args.chunkSize !== sealed.chunkSize || args.headerLen !== sealed.headerLen || args.plainSize !== sealed.twin.length ? 'sealHeader'
                        : !sameBytes(new Uint8Array(decoded), sealed.key) ? 'sealAuth' : null
                if (code !== null) {
                    // A refused unseal drops the source and ends the job `refused`, as the Rust command does.
                    current.state = 'refused'
                    current.bytes = new Uint8Array(0)
                    current.failure = { cause: 'plan', entry: null, detail: code }
                    throw code
                }
                current.bytes = sealed.twin
                current.locked = false
                return { sealed: true, size: sealed.twin.length }
            }
            case 'native_rtb_restore_start': {
                requireArgs(args, ['job', 'expect', 'workers'])
                const current = slotJob(args.job)
                if (current.state !== 'planned') {
                    throw 'badState'
                }
                const expect = args.expect as { items: number, bytes: number }
                if (expect.items !== current.ingested || expect.bytes !== current.ingestedBytes) {
                    current.state = 'refused'
                    current.items = []
                    current.failure = { cause: 'plan', entry: null, detail: 'badPlan' }
                    throw 'badPlan'
                }
                ctl.onStart?.()
                if (ctl.startRefuse !== null) {
                    current.state = ctl.startRefuse
                    current.items = []
                    current.failure = { cause: ctl.startRefuse, entry: null, detail: 'scratch' }
                    throw ctl.startRefuse
                }
                current.state = 'copying'
                started += 1
                current.pollsLeft = ctl.copyingPolls
                return { started: true }
            }
            case 'native_rtb_restore_status': {
                requireArgs(args, ['job', 'invalidFrom'])
                const invalidFrom = typeof args.invalidFrom === 'number' ? args.invalidFrom : 0
                if (args.job === null || args.job === undefined) {
                    if (job === null) {
                        return { state: 'none' }
                    }
                } else {
                    slotJob(args.job)
                }
                const current = job!
                let bytes = current.bytesDone
                if (current.state === 'copying') {
                    if (current.pollsLeft > 0) {
                        current.pollsLeft -= 1
                        bytes = ctl.samples.length > 0 ? ctl.samples.shift()! : current.bytesDone
                    } else {
                        finishCopy(current)
                        bytes = current.bytesDone
                    }
                }
                return statusOf(current, invalidFrom, bytes)
            }
            case 'native_rtb_restore_abort': {
                const current = slotJob(args.job)
                return current.state === 'copying' ? { stopping: true } : { stopping: false, state: current.state }
            }
            case 'native_rtb_restore_close': {
                requireArgs(args, ['job'])
                const current = slotJob(args.job)
                if (current.state === 'copying') {
                    throw 'busy'
                }
                job = null
                return null
            }
            case 'native_import_status':
                return ctl.importStatus
        }
        throw `Command ${command} not found`
    }

    return {
        sources,
        /** Registers a sealed file at `uri`: the stored bytes are `outer`, and a good unseal turns the job's source into `twin`. */
        sealSource(uri: string, outer: Uint8Array, sealed: RestoreFakeSealed): void {
            sources.set(uri, outer)
            sealedSources.set(uri, sealed)
        },
        files,
        calls,
        planned,
        get ctl(): RestoreFakeControl { return ctl },
        handles(command: string): boolean {
            return command.startsWith(RESTORE_PREFIX) || command === 'native_import_status'
        },
        async invoke(command: string, args: Record<string, unknown> = {}): Promise<unknown> {
            calls.push({ command, args })
            const own = command.startsWith(RESTORE_PREFIX)
            const k = (counts.get(command) ?? 0) + 1
            counts.set(command, k)
            if (own) {
                anyCount += 1
            }
            if (ctl.missing) {
                throw `Command ${command} not found`
            }
            const held = holds.find((hold) => hold.command === command && hold.k === k)
            if (held !== undefined) {
                held.reach()
                await held.gate
            }
            const failed = failures.find((row) => (row.command === command && row.k === k) || (row.command === null && own && row.k === anyCount))
            if (failed !== undefined) {
                throw failed.text
            }
            const scripted = replies.find((row) => row.command === command && row.k === k)
            if (scripted !== undefined) {
                return typeof scripted.value === 'function' ? (scripted.value as (args: Record<string, unknown>) => unknown)(args) : scripted.value
            }
            const result = run(command, args)
            const lost = losses.find((row) => row.command === command && row.k === k)
            if (lost !== undefined) {
                throw lost.text
            }
            return result
        },
        /** Puts a job in the slot as a previous page left it; the bytes may be empty when only the status matters. */
        seedSlot(seed: { state: FakeState, bytesDone?: number, plannedBytes?: number, copyingPolls?: number }): string {
            job = {
                token: newToken(), bytes: new Uint8Array(0), state: seed.state, items: [], invalid: [], ingested: 0, ingestedBytes: 0,
                plannedBytes: seed.plannedBytes ?? 0, written: 0, present: 0, bytesDone: seed.bytesDone ?? 0, pollsLeft: seed.copyingPolls ?? 0, failure: null,
                sealed: null, locked: false, unsealTried: false,
            }
            return job.token
        },
        /** Empties the slot as a restarted process would (the token then answers `noJob`). */
        emptySlot(): void {
            job = null
        },
        /** The state of the job now, or `none`. */
        slotState(): string {
            return job === null ? 'none' : job.state
        },
        /** How many starts Rust accepted. */
        get startedCount(): number { return started },
        /** How many times `command` was called. */
        countOf(command: string): number {
            return counts.get(command) ?? 0
        },
        reset(): void {
            sources.clear()
            sealedSources.clear()
            calls.length = 0
            planned.length = 0
            counts.clear()
            anyCount = 0
            failures.length = 0
            replies.length = 0
            losses.length = 0
            started = 0
            holds.length = 0
            job = null
            ctl = freshControl()
        },
    }
}

export type NativeRtbRestoreFake = ReturnType<typeof createNativeRtbRestoreFake>
