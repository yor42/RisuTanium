/**
 * A stand-in for the Android binary stage (`chunk_stage.rs`, `StageBridge.kt`) and the commands that drain it, for the
 * page-side writer tests (#1709). It is a host channel plus a mocked `invoke`, over the files of a `createFakeTauriFs`
 * and the commands of a `createChunkedInvoke`. It is never kinder than Rust:
 *
 * - A frame is parsed as `parse_header` does (magic and version `-3`, body length `-4`, body cap `-5`) and staged as
 *   `Stage::put_with` does, in this order: evict entries older than `maxAgeMs`, void the whole id on a duplicate
 *   (id, offset) and refuse it `-7`, then the per-id cap `-8`, the entry cap `-9` and the byte cap `-10`. A refused
 *   frame stages nothing. The ack is the Kotlin JSON `{bridge:'chunkStage', method:'put', seq, status, holdUs}`.
 * - `stage_commit_chunk` takes the staged entry first (the missing and the wrong-length faults of `stageContract.json`
 *   come before any disk step), then appends through the chunk fake's `write_chunk`, so the append rules are those of
 *   `write_chunk`: chunk 0 creates the temp and refuses an existing one, any other chunk must start at the temp's length
 *   and a failed append removes the temp. `abort_chunked` drops the id's staged entries first, then removes the temp.
 * - `stage_commit_assets_batch` takes the staged entry `(id, 0)` first, in the same order (the missing fault, then the
 *   wrong-length fault of `stageContract.json`, both as the string rejection Tauri gives), then answers one `{k:'ok'}` per
 *   frame of the taken body. `put_assets_batch_b64` decodes its text and answers the same way, so a staged batch and a
 *   base64 one can be compared. Neither writes files: the key rules and the files belong to the Rust tests.
 * - `stage_commit_store2_units` takes the staged entry `(id, 0)` first, with the same string faults, then runs the chunk fake's
 *   `put_store2_units_b64` on the taken bytes (as base64), so the chunk fake's refusals, files and reply apply to a staged
 *   store2 batch exactly as to a base64 one.
 * - Every other command goes to the chunk fake.
 *
 * API, for the tests that drive a writer through it:
 *
 * - `invoke(command, args)`: the mocked `@tauri-apps/api/core` invoke. `calls` is every invoke in order (the chunk
 *   fake's own `calls` also list the `write_chunk` a commit performs, so count `write_chunk` page invokes here),
 *   `callsOf(command)`, `trace` is the ordered log `invoke <command>@<offset>` / `answer <command>@<offset>`.
 * - `install()` / `uninstall()`: put the host channel on `window.__risuTaniumHost` (and `globalThis`). `host` is the
 *   channel. `posted` lists every posted message (`seq`, `id`, `offset`, `length`, `version`, `status`, `probe`);
 *   `frames()` is the posted frames that are not probes. `staged()` is `{entries, bytes}` now held.
 * - Acks: delivered on a microtask by default. `holdAcks(on)` holds each ack until `releaseAck(seq?)` (the oldest
 *   without a seq) or `releaseAcks()`; `heldAcks()` lists them. `sendAck(seq, status)` delivers one now (seq 0 is the
 *   unidentified-frame answer). `frameFault(fn)` decides per frame: `{ack: status}` refuses it (nothing staged, that
 *   status), `'silent'` stages it and never acks, `undefined` follows the rules. `postFault(fn)` makes
 *   `postMessage` throw the returned error before the frame is staged.
 * - Disk commands: `hold(command, on)` holds every invoke of `stage_commit_chunk`, `stage_commit_assets_batch`,
 *   `stage_commit_store2_units`, `write_chunk` or `abort_chunked` after its validation and before its effect; `held(command)` lists them (`answer()` runs the effect and resolves,
 *   `reject(message)` rejects without any effect). `releaseAll(command)` answers them all. `failInvoke(fn)` rejects
 *   the invokes for which `fn({command, args, nth})` returns a text, before any effect (the IPC-layer failure);
 *   `failInvokeText(fn)` does the same but rejects with the plain text, as Tauri gives a command's `Err(String)`.
 *   `rejectAfterEffect(command, text)` lets every invoke of `command` run its effect and then rejects it with the plain
 *   `text` (a join error after the write); `undefined` clears it.
 * - Wire order: a disk command (`stage_commit_chunk`, `stage_commit_assets_batch`, `stage_commit_store2_units`, `write_chunk`, `abort_chunked`) for an id that arrives while
 *   another disk command for that id is unanswered is recorded in `violations` (an `abort_chunked` only counts for an
 *   id that staged a frame). `assertWireOrder()` is the `afterEach` check.
 * - `reset()` clears the stage, logs, holds and faults; the caller resets the fs and the chunk fake.
 *
 * Also exported: `patterned`, `createManualClock` (an injectable clock and timers for `resetStageWriterForTests`), and
 * `createVisibilityStub` (hide and show the page, firing `visibilitychange`).
 */
import { expect } from 'vitest'
import contract from '../../android/stageContract.json'
import { STAGE_HEADER_BYTES } from '../../android/stageFrame'
import type { ChunkedInvokeFake } from './tauriChunkFake'
import type { FakeTauriFs } from './tauriFsFake'

const MAGIC = [0x52, 0x53, 0x54, 0x47]
const MAX_BODY_BYTES = 8 * 1024 * 1024
const DISK_COMMANDS = ['stage_commit_chunk', 'stage_commit_assets_batch', 'stage_commit_store2_units', 'write_chunk', 'abort_chunked'] as const
export type DiskCommand = typeof DISK_COMMANDS[number]

export const STATUS = {
    ok: 0,
    short: -2,
    badHeader: -3,
    lengthMismatch: -4,
    bodyTooLarge: -5,
    duplicate: -7,
    idCap: -8,
    entryCap: -9,
    byteCap: -10,
} as const

export interface FakeStageCaps {
    maxPerId: number
    maxEntries: number
    maxTotalBytes: number
    maxAgeMs: number
}

export interface PostedMessage {
    seq: number
    id: string
    offset: number
    length: number
    version: number
    status: number
    /** A frame with a version the host refuses at the header: the probe. */
    probe: boolean
}

export type FrameFault = { ack: number } | 'silent'

export interface HeldCall {
    command: DiskCommand
    args: Record<string, unknown>
    answer(): void
    reject(message: string): void
}

export interface HeldAck {
    seq: number
    status: number
}

export interface InvokeCall {
    command: string
    args: Record<string, unknown>
}

export interface AndroidStageFakeOptions {
    fs: FakeTauriFs
    chunk: ChunkedInvokeFake
    /** The stage's clock, for the entry age limit; share the writer's injected clock. */
    now?: () => number
    caps?: Partial<FakeStageCaps>
}

type AckListener = (event: { data: unknown }) => void

export function patterned(length: number): Uint8Array {
    return Uint8Array.from({ length }, (_, i) => (i * 7 + 3) % 251)
}

/** Lets pending microtasks and a macrotask run, so a promise that can settle has. */
export const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** An injectable clock and timers; `advance` moves the clock and fires every due timer in order. */
export function createManualClock() {
    let time = 0
    let nextHandle = 1
    const timers = new Map<number, { at: number, callback: () => void }>()
    return {
        now: (): number => time,
        setTimer: (callback: () => void, ms: number): ReturnType<typeof setTimeout> => {
            const handle = nextHandle++
            timers.set(handle, { at: time + ms, callback })
            return handle as unknown as ReturnType<typeof setTimeout>
        },
        clearTimer: (handle: ReturnType<typeof setTimeout>): void => {
            timers.delete(handle as unknown as number)
        },
        advance(ms: number): void {
            const target = time + ms
            for (;;) {
                let due: [number, { at: number, callback: () => void }] | null = null
                for (const entry of timers) {
                    if (entry[1].at <= target && (due === null || entry[1].at < due[1].at)) {
                        due = entry
                    }
                }
                if (due === null) {
                    break
                }
                timers.delete(due[0])
                time = Math.max(time, due[1].at)
                due[1].callback()
            }
            time = target
        },
        armed: (): number => timers.size,
    }
}

/** Defines `document.visibilityState` and fires `visibilitychange`, as the page sees a hide and a show. */
export function createVisibilityStub() {
    let hidden = false
    const apply = (): void => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') })
    }
    return {
        install(): void {
            hidden = false
            apply()
        },
        hide(): void {
            hidden = true
            apply()
            document.dispatchEvent(new Event('visibilitychange'))
        },
        show(): void {
            hidden = false
            apply()
            document.dispatchEvent(new Event('visibilitychange'))
        },
        restore(): void {
            delete (document as unknown as { visibilityState?: unknown }).visibilityState
        },
    }
}

function base64Of(bytes: Uint8Array): string {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')
}

/** One `{k:'ok'}` per frame of a batch body (`[u32 key length][key][u32 data length][data]`...); a body that does not end on a frame is `malformed:`. */
function batchOutcomes(body: Uint8Array): unknown[] {
    const view = new DataView(body.buffer, body.byteOffset, body.byteLength)
    const out: unknown[] = []
    let at = 0
    while (at < body.length) {
        if (body.length - at < 4) {
            throw 'malformed: a frame ends inside its key length'
        }
        at += 4 + view.getUint32(at, true)
        if (body.length - at < 4) {
            throw 'malformed: a frame ends inside its data length'
        }
        at += 4 + view.getUint32(at, true)
        if (at > body.length) {
            throw 'malformed: a frame ends inside its data'
        }
        out.push({ k: 'ok' })
    }
    return out
}

function hexOf(bytes: Uint8Array): string {
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function createAndroidStageFake(options: AndroidStageFakeOptions) {
    const { chunk } = options
    const now = options.now ?? ((): number => performance.now())
    const caps: FakeStageCaps = {
        maxPerId: contract.caps.maxPerId,
        maxEntries: contract.caps.maxEntries,
        maxTotalBytes: contract.caps.maxTotalBytes,
        maxAgeMs: contract.caps.maxAgeMs,
        ...options.caps,
    }

    const entries = new Map<string, { id: string, offset: number, bytes: Uint8Array, at: number }>()
    const listeners = new Set<AckListener>()
    const posted: PostedMessage[] = []
    const calls: InvokeCall[] = []
    const trace: string[] = []
    const violations: string[] = []
    const counts = new Map<string, number>()
    const outstanding = new Map<string, string[]>()
    const stagedIds = new Set<string>()
    const holding = new Set<DiskCommand>()
    const heldCalls: HeldCall[] = []
    const heldAckList: { seq: number, status: number, deliver: () => void }[] = []
    let holdingAcks = false
    let frameFaultFn: ((frame: PostedMessage) => FrameFault | undefined) | undefined
    let postFaultFn: ((frame: PostedMessage & { index: number }) => Error | undefined) | undefined
    let invokeFaultFn: ((call: { command: string, args: Record<string, unknown>, nth: number }) => string | undefined) | undefined
    let invokeTextFaultFn: ((call: { command: string, args: Record<string, unknown>, nth: number }) => string | undefined) | undefined
    const rejectAfter = new Map<string, string>()

    const keyOf = (id: string, offset: number): string => `${id}@${offset}`

    function totalBytes(): number {
        let total = 0
        for (const entry of entries.values()) {
            total += entry.bytes.length
        }
        return total
    }

    /** `Stage::put_with`: evict, void on a duplicate, then the caps, then insert. */
    function put(id: string, offset: number, body: Uint8Array): number {
        const at = now()
        for (const [key, entry] of [...entries]) {
            if (at - entry.at > caps.maxAgeMs) {
                entries.delete(key)
            }
        }
        if (entries.has(keyOf(id, offset))) {
            for (const [key, entry] of [...entries]) {
                if (entry.id === id) {
                    entries.delete(key)
                }
            }
            return STATUS.duplicate
        }
        if ([...entries.values()].filter((entry) => entry.id === id).length >= caps.maxPerId) {
            return STATUS.idCap
        }
        if (entries.size >= caps.maxEntries) {
            return STATUS.entryCap
        }
        if (totalBytes() + body.length > caps.maxTotalBytes) {
            return STATUS.byteCap
        }
        entries.set(keyOf(id, offset), { id, offset, bytes: Uint8Array.from(body), at })
        return STATUS.ok
    }

    function deliver(data: string): void {
        for (const listener of [...listeners]) {
            listener({ data })
        }
    }

    function ackJson(seq: number, status: number): string {
        return JSON.stringify({ bridge: 'chunkStage', method: 'put', seq, status, holdUs: 0 })
    }

    function queueAck(seq: number, status: number): void {
        const send = (): void => deliver(ackJson(seq, status))
        if (holdingAcks) {
            heldAckList.push({ seq, status, deliver: send })
            return
        }
        void Promise.resolve().then(send)
    }

    function postMessage(message: string | ArrayBuffer): void {
        if (typeof message === 'string') {
            throw new TypeError('the fake host takes binary frames only')
        }
        const bytes = new Uint8Array(message)
        if (bytes.length < STAGE_HEADER_BYTES) {
            queueAck(0, STATUS.short)
            return
        }
        const view = new DataView(message)
        const version = bytes[4]
        const length = view.getUint32(24, true)
        const seq = view.getUint32(28, true)
        const id = hexOf(bytes.subarray(8, 16))
        const offset = Number(view.getBigUint64(16, true))
        let status: number = STATUS.ok
        const goodHeader = MAGIC.every((byte, i) => bytes[i] === byte) && version === 1 && bytes[5] === 0 && bytes[6] === 0 && bytes[7] === 0
        if (!goodHeader) {
            status = STATUS.badHeader
        } else if (length !== bytes.length - STAGE_HEADER_BYTES) {
            status = STATUS.lengthMismatch
        } else if (length > MAX_BODY_BYTES) {
            status = STATUS.bodyTooLarge
        }
        const info: PostedMessage = { seq, id, offset, length, version, status, probe: !goodHeader }
        const fault = frameFaultFn?.(info)
        const error = postFaultFn?.({ ...info, index: posted.length })
        if (error !== undefined) {
            throw error
        }
        if (status === STATUS.ok && fault !== undefined && fault !== 'silent') {
            status = fault.ack
        } else if (status === STATUS.ok) {
            status = put(id, offset, bytes.subarray(STAGE_HEADER_BYTES))
            if (status === STATUS.ok) {
                stagedIds.add(id)
            }
        }
        info.status = status
        posted.push(info)
        if (fault !== 'silent') {
            queueAck(seq, status)
        }
    }

    const host = {
        postMessage,
        addEventListener(type: 'message', listener: AckListener): void {
            if (type === 'message') {
                listeners.add(listener)
            }
        },
        removeEventListener(type: 'message', listener: AckListener): void {
            if (type === 'message') {
                listeners.delete(listener)
            }
        },
    }

    function gate(command: DiskCommand, args: Record<string, unknown>): Promise<void> {
        if (!holding.has(command)) {
            return Promise.resolve()
        }
        return new Promise<void>((resolve, reject) => {
            const call: HeldCall = {
                command,
                args,
                answer: () => {
                    heldCalls.splice(heldCalls.indexOf(call), 1)
                    resolve()
                },
                reject: (message) => {
                    heldCalls.splice(heldCalls.indexOf(call), 1)
                    reject(new Error(message))
                },
            }
            heldCalls.push(call)
        })
    }

    function label(command: string, args: Record<string, unknown>): string {
        return `${command}@${typeof args.offset === 'number' ? args.offset : '-'}`
    }

    async function run(command: string, named: Record<string, unknown>): Promise<unknown> {
        const id = typeof named.id === 'string' ? named.id : ''
        switch (command) {
            case 'stage_commit_chunk': {
                const offset = named.offset as number
                const length = named.length as number
                const taken = entries.get(keyOf(id, offset))
                entries.delete(keyOf(id, offset))
                if (taken === undefined) {
                    throw new Error(contract.faults[0])
                }
                if (taken.bytes.length !== length) {
                    throw new Error(contract.faults[1])
                }
                await gate('stage_commit_chunk', named)
                return await chunk.invoke('write_chunk', {
                    key: named.key,
                    id,
                    offset,
                    data: base64Of(taken.bytes),
                    last: named.last === true,
                    durable: named.durable === true,
                    ...(typeof named.finalKey === 'string' ? { finalKey: named.finalKey } : {}),
                })
            }
            case 'write_chunk':
                await gate('write_chunk', named)
                return await chunk.invoke('write_chunk', named)
            case 'abort_chunked':
                await gate('abort_chunked', named)
                for (const [key, entry] of [...entries]) {
                    if (entry.id === id) {
                        entries.delete(key)
                    }
                }
                return await chunk.invoke('abort_chunked', named)
            case 'stage_commit_assets_batch': {
                const length = named.length as number
                const taken = entries.get(keyOf(id, 0))
                entries.delete(keyOf(id, 0))
                if (taken === undefined) {
                    throw contract.faults[0]
                }
                if (taken.bytes.length !== length) {
                    throw contract.faults[1]
                }
                await gate('stage_commit_assets_batch', named)
                return batchOutcomes(taken.bytes)
            }
            case 'stage_commit_store2_units': {
                const length = named.length as number
                const taken = entries.get(keyOf(id, 0))
                entries.delete(keyOf(id, 0))
                if (taken === undefined) {
                    throw contract.faults[0]
                }
                if (taken.bytes.length !== length) {
                    throw contract.faults[1]
                }
                await gate('stage_commit_store2_units', named)
                return await chunk.invoke('put_store2_units_b64', { body: base64Of(taken.bytes) })
            }
            case 'put_assets_batch_b64':
                return batchOutcomes(new Uint8Array(Buffer.from(named.body as string, 'base64')))
            default:
                return await chunk.invoke(command, named)
        }
    }

    async function invoke(command: string, args?: unknown): Promise<unknown> {
        const named = (args ?? {}) as Record<string, unknown>
        const nth = counts.get(command) ?? 0
        counts.set(command, nth + 1)
        calls.push({ command, args: named })
        const id = typeof named.id === 'string' ? named.id : null
        const isDisk = id !== null && (DISK_COMMANDS as readonly string[]).includes(command)
        const mark = label(command, named)
        if (isDisk) {
            const open = outstanding.get(id) ?? []
            if (open.length > 0 && (command !== 'abort_chunked' || stagedIds.has(id))) {
                violations.push(`${mark} for ${id} arrived while ${open.join(', ')} unanswered`)
            }
            outstanding.set(id, [...open, mark])
            trace.push(`invoke ${mark}`)
        }
        try {
            const fault = invokeFaultFn?.({ command, args: named, nth })
            if (fault !== undefined) {
                throw new Error(fault)
            }
            const textFault = invokeTextFaultFn?.({ command, args: named, nth })
            if (textFault !== undefined) {
                // Tauri rejects a command with the plain text its Rust side returned, not an Error.
                throw textFault
            }
            const reply = await run(command, named)
            const afterEffect = rejectAfter.get(command)
            if (afterEffect !== undefined) {
                throw afterEffect
            }
            return reply
        } finally {
            if (isDisk) {
                const open = outstanding.get(id) ?? []
                const at = open.indexOf(mark)
                outstanding.set(id, at < 0 ? open : [...open.slice(0, at), ...open.slice(at + 1)])
                trace.push(`answer ${mark}`)
            }
        }
    }

    function install(): void {
        const target = window as unknown as { __risuTaniumHost?: unknown }
        target.__risuTaniumHost = host
        ;(globalThis as unknown as { __risuTaniumHost?: unknown }).__risuTaniumHost = host
    }

    function uninstall(): void {
        delete (window as unknown as { __risuTaniumHost?: unknown }).__risuTaniumHost
        delete (globalThis as unknown as { __risuTaniumHost?: unknown }).__risuTaniumHost
    }

    return {
        invoke,
        host,
        install,
        uninstall,
        calls,
        trace,
        posted,
        violations,
        callsOf(command: string): InvokeCall[] {
            return calls.filter((call) => call.command === command)
        },
        /** The posted messages that are not probes. */
        frames(): PostedMessage[] {
            return posted.filter((message) => !message.probe)
        },
        staged(): { entries: number, bytes: number } {
            return { entries: entries.size, bytes: totalBytes() }
        },
        holdAcks(on = true): void {
            holdingAcks = on
        },
        heldAcks(): HeldAck[] {
            return heldAckList.map(({ seq, status }) => ({ seq, status }))
        },
        releaseAck(seq?: number): void {
            const at = seq === undefined ? 0 : heldAckList.findIndex((ack) => ack.seq === seq)
            if (at >= 0 && at < heldAckList.length) {
                heldAckList.splice(at, 1)[0].deliver()
            }
        },
        releaseAcks(): void {
            for (const ack of heldAckList.splice(0)) {
                ack.deliver()
            }
        },
        sendAck(seq: number, status: number): void {
            deliver(ackJson(seq, status))
        },
        frameFault(fn: ((frame: PostedMessage) => FrameFault | undefined) | undefined): void {
            frameFaultFn = fn
        },
        postFault(fn: ((frame: PostedMessage & { index: number }) => Error | undefined) | undefined): void {
            postFaultFn = fn
        },
        hold(command: DiskCommand, on = true): void {
            if (on) {
                holding.add(command)
            } else {
                holding.delete(command)
            }
        },
        held(command: DiskCommand): HeldCall[] {
            return heldCalls.filter((call) => call.command === command)
        },
        releaseAll(command: DiskCommand): void {
            for (const call of heldCalls.filter((entry) => entry.command === command)) {
                call.answer()
            }
        },
        /** Answers the oldest held call of `command`. */
        releaseNext(command: DiskCommand): void {
            heldCalls.find((entry) => entry.command === command)?.answer()
        },
        /** Rejects the oldest held call of `command` with `message`, without any effect. */
        rejectNext(command: DiskCommand, message: string): void {
            heldCalls.find((entry) => entry.command === command)?.reject(message)
        },
        failInvoke(fn: ((call: { command: string, args: Record<string, unknown>, nth: number }) => string | undefined) | undefined): void {
            invokeFaultFn = fn
        },
        /** Like `failInvoke`, but the rejection is the plain text itself, as Tauri gives a command's `Err(String)`. */
        failInvokeText(fn: ((call: { command: string, args: Record<string, unknown>, nth: number }) => string | undefined) | undefined): void {
            invokeTextFaultFn = fn
        },
        /** Every invoke of `command` runs its effect and then rejects with the plain `text`, as a join error after the write does; `undefined` clears it. */
        rejectAfterEffect(command: string, text: string | undefined): void {
            if (text === undefined) {
                rejectAfter.delete(command)
            } else {
                rejectAfter.set(command, text)
            }
        },
        assertWireOrder(): void {
            expect(violations).toEqual([])
        },
        reset(): void {
            entries.clear()
            listeners.clear()
            posted.length = 0
            calls.length = 0
            trace.length = 0
            violations.length = 0
            counts.clear()
            outstanding.clear()
            stagedIds.clear()
            holding.clear()
            heldCalls.length = 0
            heldAckList.length = 0
            holdingAcks = false
            frameFaultFn = undefined
            postFaultFn = undefined
            invokeFaultFn = undefined
            invokeTextFaultFn = undefined
            rejectAfter.clear()
        },
    }
}

export type AndroidStageFake = ReturnType<typeof createAndroidStageFake>
