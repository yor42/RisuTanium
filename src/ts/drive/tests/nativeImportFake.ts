/**
 * A TypeScript stand-in of the eight `native_import_*` commands (`src-tauri/src/native_import.rs`) over a byte array, for
 * the page-side tests of the native `.bin` copy. It lists the headers of the bytes it was given, serves sample windows,
 * records the plan, and writes the planned assets into the in-memory file model the test passes in. A mocked command is
 * not evidence about the native side: the Rust behaviour is covered by the `native_import` tests of `src-tauri`.
 *
 * The copy runs when a status call finds no `copying` poll left, so a test that looks at the file model before that poll
 * sees nothing written. Rejections are strings, as the Tauri bridge rejects.
 */

export interface FakePlanItem {
    ordinal: number
    key: string
    compare: boolean
    group: number
}

export interface FakeListed {
    ordinal: number
    offset: number
    nameLength: number
    dataLength: number
    name: Uint8Array
}

export interface NativeFakeCall {
    command: string
    args: Record<string, unknown>
}

type FakeState = 'opened' | 'listed' | 'planned' | 'copying' | 'done' | 'changed' | 'sourceRead' | 'failed'

interface FakeJob {
    token: string
    bytes: Uint8Array
    state: FakeState
    entries: FakeListed[]
    dataStarts: number[]
    cursor: number
    finished: boolean
    truncated: boolean
    /** The bytes end inside an entry: the listing of such a file ends `truncated`. */
    tailCut: boolean
    plan: FakePlanItem[]
    pollsLeft: number
    written: number
    present: number
    invalid: { ordinal: number, reason: string }[]
    bytesDone: number
    failure: string | null
    sizeReported: number
}

export interface NativeFakeControl {
    /** A command named here rejects with this string before it does anything. */
    refuse: Map<string, string>
    /** Every native command rejects as an unregistered command does. */
    missing: boolean
    /** The size `open_uri`, `open_path` and `status` report instead of the bytes' own. */
    sizeOverride: number | null
    /** Changes a sample window before it is returned. */
    windowTamper: ((index: number, bytes: Uint8Array) => Uint8Array) | null
    /** Changes a listed header before it is returned. */
    listTamper: ((entry: FakeListed) => FakeListed) | null
    /**
     * Replaces the framing the job finds in the bytes at open, as a native framer that parses a header inside an entry's body
     * does; the rows are renumbered, and the plan, the listing and the copy all follow the replaced rows.
     */
    reframe: ((rows: FakeListed[]) => FakeListed[]) | null
    listPageSize: number
    /** The listing ends `truncated` after this many entries. */
    truncateAfter: number | null
    /** The listing answers `end` after this many entries, as a listing that stops at a wrong place does. */
    endAfter: number | null
    /** Runs at the start of each native command, before it does anything; it may throw a string to refuse. */
    before: ((command: string, args: Record<string, unknown>) => void | Promise<void>) | null
    /** Status calls that answer `copying` before the copy ends. */
    copyingPolls: number
    /** The `measure` block a Rust build with the measure feature adds to the status; absent otherwise. */
    measure: (() => unknown) | null
    terminal: 'done' | 'changed' | 'sourceRead' | 'failed'
    failure: string | null
    /** Store keys the copy refuses by name. */
    invalidKeys: Set<string>
    invalidPageSize: number
    /** Runs at the `native_import_copy` call. */
    onCopy: ((plan: readonly FakePlanItem[]) => void) | null
}

function u32(bytes: Uint8Array, at: number): number {
    return new DataView(bytes.buffer, bytes.byteOffset + at, 4).getUint32(0, true)
}

function toBase64(bytes: Uint8Array): string {
    return Buffer.from(bytes).toString('base64')
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
    return a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0
}

function walk(bytes: Uint8Array): { entries: FakeListed[], dataStarts: number[], end: number } {
    const entries: FakeListed[] = []
    const dataStarts: number[] = []
    let at = 0
    while (at + 4 <= bytes.length) {
        const nameLength = u32(bytes, at)
        const dataAt = at + 4 + nameLength
        if (dataAt + 4 > bytes.length) {
            break
        }
        const dataLength = u32(bytes, dataAt)
        if (dataAt + 4 + dataLength > bytes.length) {
            break
        }
        entries.push({ ordinal: entries.length, offset: at, nameLength, dataLength, name: bytes.slice(at + 4, dataAt) })
        dataStarts.push(dataAt + 4)
        at = dataAt + 4 + dataLength
    }
    return { entries, dataStarts, end: at }
}

export function createNativeImportFake(files: Map<string, Uint8Array>) {
    /** The bytes a `content://` URI opens, or a picked desktop path (`open_path`). */
    const sources = new Map<string, Uint8Array>()
    const calls: NativeFakeCall[] = []
    let job: FakeJob | null = null
    let counter = 0
    const ctl: NativeFakeControl = freshControl()

    function freshControl(): NativeFakeControl {
        return {
            refuse: new Map(),
            missing: false,
            sizeOverride: null,
            windowTamper: null,
            listTamper: null,
            reframe: null,
            listPageSize: 4096,
            truncateAfter: null,
            endAfter: null,
            before: null,
            copyingPolls: 0,
            measure: null,
            terminal: 'done',
            failure: null,
            invalidKeys: new Set(),
            invalidPageSize: 1000,
            onCopy: null,
        }
    }

    function newToken(): string {
        counter += 1
        return (0xabc000 + counter).toString(16).padStart(16, '0')
    }

    function slotJob(token: unknown): FakeJob {
        if (job === null || job.token !== token) {
            throw 'noJob'
        }
        return job
    }

    function statusOf(current: FakeJob, invalidFrom: number): Record<string, unknown> {
        const page = current.invalid.slice(invalidFrom, invalidFrom + ctl.invalidPageSize)
        const shown = invalidFrom + page.length
        return {
            job: current.token,
            state: current.state,
            size: current.sizeReported,
            listed: current.entries.length,
            planned: current.plan.length,
            counts: { written: current.written, present: current.present, invalid: current.invalid.length },
            bytes: current.bytesDone,
            current: null,
            invalid: page,
            invalidNext: shown < current.invalid.length ? shown : null,
            flushFailed: false,
            failure: current.failure,
            ...(ctl.measure === null ? {} : { measure: ctl.measure() }),
        }
    }

    function finishCopy(current: FakeJob): void {
        if (ctl.terminal === 'done') {
            for (const item of current.plan) {
                const start = current.dataStarts[item.ordinal]
                const body = current.bytes.slice(start, start + current.entries[item.ordinal].dataLength)
                if (ctl.invalidKeys.has(item.key)) {
                    current.invalid.push({ ordinal: item.ordinal, reason: 'invalidName' })
                } else {
                    const held = files.get(item.key)
                    if (item.compare && held !== undefined && sameBytes(held, body)) {
                        current.present += 1
                    } else {
                        files.set(item.key, body)
                        current.written += 1
                    }
                }
                current.bytesDone += body.length
            }
        } else if (ctl.terminal === 'failed') {
            current.failure = ctl.failure ?? 'scratch: the copy failed'
        }
        current.state = ctl.terminal
    }

    function openJob(bytes: Uint8Array): { job: string, size: number } {
        if (job !== null && job.state === 'copying') {
            throw 'busy'
        }
        const walked = walk(bytes)
        const { end } = walked
        let { entries, dataStarts } = walked
        if (ctl.reframe !== null) {
            entries = ctl.reframe(entries).map((row, ordinal) => ({ ...row, ordinal }))
            dataStarts = entries.map((row) => row.offset + 8 + row.nameLength)
        }
        const reported = ctl.sizeOverride ?? bytes.length
        job = {
            token: newToken(), bytes, state: 'opened', entries, dataStarts, cursor: 0, finished: false, truncated: false, tailCut: end < bytes.length,
            plan: [], pollsLeft: 0, written: 0, present: 0, invalid: [], bytesDone: 0, failure: null, sizeReported: reported,
        }
        return { job: job.token, size: reported }
    }

    async function run(command: string, args: Record<string, unknown>): Promise<unknown> {
        switch (command) {
            case 'native_import_open_uri': {
                const bytes = sources.get(String(args.uri))
                if (bytes === undefined) {
                    throw 'refused-target: scratch'
                }
                return openJob(bytes)
            }
            case 'native_import_open_path': {
                // The same sources map, keyed by the picked path; a path nothing serves is out of the native scope.
                const bytes = sources.get(String(args.path))
                if (bytes === undefined) {
                    throw 'refused-path: not in scope'
                }
                return openJob(bytes)
            }
            case 'native_import_sample': {
                const current = slotJob(args.job)
                const offsets = args.offsets as number[]
                return offsets.map((offset, index) => {
                    const window = current.bytes.slice(offset, Math.min(offset + 4096, current.bytes.length))
                    return toBase64(ctl.windowTamper === null ? window : ctl.windowTamper(index, window))
                })
            }
            case 'native_import_list': {
                const current = slotJob(args.job)
                if (args.cursor !== current.cursor || current.truncated) {
                    throw 'badCursor'
                }
                const first = current.entries.findIndex((entry) => entry.offset === current.cursor)
                const from = first < 0 ? current.entries.length : first
                const limit = ctl.truncateAfter === null ? current.entries.length : Math.min(ctl.truncateAfter, current.entries.length)
                const to = Math.min(from + ctl.listPageSize, limit, ctl.endAfter ?? Infinity)
                const page = current.entries.slice(from, to).map((entry) => ctl.listTamper === null ? entry : ctl.listTamper(entry))
                // `endAfter` answers `end` early, as a listing that stops at a wrong place; a file whose last entry is cut ends `truncated`.
                const endsEarly = ctl.endAfter !== null && to >= ctl.endAfter
                const ended = to >= current.entries.length || endsEarly
                const cut = !endsEarly && ((!ended && to >= limit) || (ended && current.tailCut))
                current.cursor = ended ? current.bytes.length : to < current.entries.length ? current.entries[to].offset : current.bytes.length
                current.finished = ended
                current.truncated = cut
                current.state = 'listed'
                return {
                    entries: page.map((entry) => ({
                        ordinal: entry.ordinal, offset: entry.offset, nameLength: entry.nameLength, dataLength: entry.dataLength, name: toBase64(entry.name),
                    })),
                    status: cut ? 'truncated' : ended ? 'end' : 'next',
                    cursor: current.cursor,
                }
            }
            case 'native_import_plan': {
                const current = slotJob(args.job)
                if (!current.finished || current.truncated) {
                    throw 'badState'
                }
                const items = args.entries as FakePlanItem[]
                const last = current.plan.length === 0 ? -1 : current.plan[current.plan.length - 1].ordinal
                let previous = last
                for (const item of items) {
                    if (item.ordinal <= previous || item.ordinal >= current.entries.length) {
                        throw 'badOrdinal'
                    }
                    previous = item.ordinal
                }
                current.plan.push(...items)
                current.state = 'planned'
                return { accepted: items.length }
            }
            case 'native_import_copy': {
                const current = slotJob(args.job)
                if (current.state !== 'planned') {
                    throw 'badState'
                }
                ctl.onCopy?.(current.plan)
                current.state = 'copying'
                current.pollsLeft = ctl.copyingPolls
                return { started: true }
            }
            case 'native_import_status': {
                const invalidFrom = typeof args.invalidFrom === 'number' ? args.invalidFrom : 0
                if (args.job === undefined || args.job === null) {
                    if (job === null) {
                        return { state: 'none' }
                    }
                } else {
                    slotJob(args.job)
                }
                const current = job!
                if (current.state === 'copying') {
                    if (current.pollsLeft > 0) {
                        current.pollsLeft -= 1
                    } else {
                        finishCopy(current)
                    }
                }
                return statusOf(current, invalidFrom)
            }
            case 'native_import_close': {
                const current = slotJob(args.job)
                if (current.state === 'copying') {
                    throw 'busy'
                }
                job = null
                return null
            }
        }
        throw `Command ${command} not found`
    }

    return {
        sources,
        calls,
        ctl,
        handles(command: string): boolean {
            return command.startsWith('native_import_')
        },
        async invoke(command: string, args: Record<string, unknown> = {}): Promise<unknown> {
            calls.push({ command, args })
            if (ctl.missing) {
                throw `Command ${command} not found`
            }
            await ctl.before?.(command, args)
            const refused = ctl.refuse.get(command)
            if (refused !== undefined) {
                throw refused
            }
            return run(command, args)
        },
        /** Puts a job in the slot as a previous page left it; the bytes may be empty when only the status matters. */
        seedSlot(seed: { state: FakeState, bytes?: Uint8Array, copyingPolls?: number, bytesDone?: number }): string {
            const bytes = seed.bytes ?? new Uint8Array(0)
            const { entries, dataStarts } = walk(bytes)
            job = {
                token: newToken(), bytes, state: seed.state, entries, dataStarts, cursor: 0, finished: true, truncated: false, tailCut: false,
                plan: [], pollsLeft: seed.copyingPolls ?? 0, written: 0, present: 0, invalid: [], bytesDone: seed.bytesDone ?? 0, failure: null,
                sizeReported: bytes.length,
            }
            return job.token
        },
        /** The state of the job now, or `none`. */
        slotState(): string {
            return job === null ? 'none' : job.state
        },
        reset(): void {
            sources.clear()
            calls.length = 0
            job = null
            Object.assign(ctl, freshControl())
        },
    }
}

export type NativeImportFake = ReturnType<typeof createNativeImportFake>
