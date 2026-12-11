/**
 * The page side of the `.rtb` block worker (`drive/rtbBlockClient.ts`), run against the fake worker
 * (`tests/fakeBlockWorker.ts`), which executes the real handler across a structured-clone boundary with transfer.
 *
 * Invariant under test: whatever happens to the worker, the compressed bytes equal `deflateSync` at the same level, the
 * caller's buffer is never detached, a cancel never deflates on the calling thread, and the worker is terminated once.
 *
 * Labels: every test here covers a module that has no pre-fix base, so each is new behaviour.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ExportCancelToken, ExportCancelledError } from 'src/ts/exportCancel'
import {
    BLOCK_WORKER_MIN_BYTES,
    blockWorkerTimeoutMs,
    createBlockDeflater,
    createBlockInflater,
    type BlockDeflaterHandle,
    type BlockDeflaterOptions,
} from 'src/ts/drive/rtbBlockClient'
import { createBlockHandler, type BlockReply } from 'src/ts/drive/rtbBlockWorker'
import type { GzipFreezeWatch } from 'src/ts/drive/exportGzipClient'
import { installFakeBlockWorker, withoutWorker, type FakeBlockController, type FakeBlockOptions } from 'src/ts/drive/tests/fakeBlockWorker'

const probe = vi.hoisted(() => ({ inWorker: (): boolean => false, mainCalls: 0 }))
vi.mock('fflate', async (importOriginal) => {
    const actual = await importOriginal<typeof import('fflate')>()
    return {
        ...actual,
        deflateSync: (data: Uint8Array, options?: Parameters<typeof actual.deflateSync>[1]) => {
            if (!probe.inWorker()) {
                probe.mainCalls += 1
            }
            return actual.deflateSync(data, options)
        },
    }
})
vi.mock(import('src/ts/alert'), () => ({
    alertClear: vi.fn(),
    alertWait: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return { alertStore: writable(null) } as unknown as typeof import('src/ts/stores.svelte')
})

const { deflateSync: reference, Inflate: ReferenceInflate } = await vi.importActual<typeof import('fflate')>('fflate')

const MIB = 1024 * 1024

let restores: (() => void)[] = []

beforeEach(() => {
    vi.useFakeTimers()
    probe.mainCalls = 0
    probe.inWorker = () => false
})

afterEach(() => {
    for (const restore of restores.reverse()) {
        restore()
    }
    restores = []
    vi.useRealTimers()
    vi.restoreAllMocks()
})

function fake(options: FakeBlockOptions = {}): FakeBlockController {
    const controller = installFakeBlockWorker(options)
    probe.inWorker = controller.inWorker
    restores.push(() => controller.uninstall())
    return controller
}

function texty(length: number): Uint8Array {
    return new TextEncoder().encode('lorem ipsum dolor sit amet, '.repeat(Math.ceil(length / 28)).slice(0, length))
}

function same(actual: Uint8Array, expected: Uint8Array) {
    expect(actual.length).toBe(expected.length)
    expect(Buffer.from(actual).equals(Buffer.from(expected))).toBe(true)
}

interface FreezeProbe {
    watch: GzipFreezeWatch
    setFrozen(value: boolean): void
    fire(): void
    subscribed(): number
    unsubscribed(): number
}

function freezeProbe(): FreezeProbe {
    let frozen = false
    let callback: (() => void) | null = null
    let subscribed = 0
    let unsubscribed = 0
    return {
        watch: {
            frozen: () => frozen,
            onChange(next) {
                subscribed += 1
                callback = next
                return () => {
                    unsubscribed += 1
                }
            },
        },
        setFrozen: (value) => {
            frozen = value
        },
        fire: () => callback?.(),
        subscribed: () => subscribed,
        unsubscribed: () => unsubscribed,
    }
}

function deflater(options: BlockDeflaterOptions = {}): BlockDeflaterHandle {
    return createBlockDeflater({ minBytes: 0, ...options })
}

describe('T-C1 the worker deflates like the calling thread', () => {
    test.each([1, 6] as const)('level %i: the bytes equal deflateSync at that level', async (level) => {
        const controller = fake()
        const handle = deflater()
        const body = texty(300 * 1024)
        const job = handle.deflate(body, level)
        await vi.advanceTimersByTimeAsync(1)
        same(await job, reference(body, { level }))
        expect(controller.deflateJobs()).toBe(1)
        expect(controller.posts[0].level).toBe(level)
        expect(probe.mainCalls).toBe(0)
        handle.terminate()
    })

    test('a 4 MiB realistic block is identical at the writer\'s level', async () => {
        fake()
        const handle = deflater({ minBytes: BLOCK_WORKER_MIN_BYTES })
        const parts: Uint8Array[] = []
        for (let i = 0; i < 64; i++) {
            parts.push(texty(40_000 + i * 997), new Uint8Array(24_000).map((_, at) => (at * 31 + i * 7) & 0xFF))
        }
        const body = new Uint8Array(4 * MIB)
        let at = 0
        for (const part of parts) {
            body.set(part.subarray(0, Math.min(part.length, body.length - at)), at)
            at += part.length
            if (at >= body.length) {
                break
            }
        }
        const job = handle.deflate(body, 1)
        await vi.advanceTimersByTimeAsync(1)
        same(await job, reference(body, { level: 1 }))
        handle.terminate()
    })

    test('the handler answers a malformed message and an unknown operation with an error reply', () => {
        const handle = createBlockHandler()
        expect(handle(null)).toEqual({ id: -1, error: 'malformed block message' })
        expect(handle({ op: 'inflate', id: 4 })).toEqual({ id: 4, error: 'malformed block message' })
        expect(handle({ op: 'deflate', id: 5, bytes: new Uint8Array(3), level: 12 })).toEqual({ id: 5, error: 'malformed block message' })
    })
})

describe('T-C2 every worker failure gives the calling thread\'s bytes, silently, and the rest of the call stays on main', () => {
    const modes: { name: string, options: FakeBlockOptions, spawned: number }[] = [
        { name: 'error event', options: { failure: 'error' }, spawned: 1 },
        { name: 'messageerror event', options: { failure: 'messageerror' }, spawned: 1 },
        { name: 'error reply', options: { failure: 'errorReply' }, spawned: 1 },
        { name: 'reply with the wrong id', options: { failure: { malformed: 'id' } }, spawned: 1 },
        { name: 'reply with no bytes', options: { failure: { malformed: 'packed' } }, spawned: 1 },
        { name: 'reply with empty bytes', options: { failure: { malformed: 'empty' } }, spawned: 1 },
        { name: 'failed post', options: { postThrowsAt: 1 }, spawned: 1 },
        { name: 'throwing constructor', options: { throwOnSpawn: true }, spawned: 0 },
    ]
    for (const mode of modes) {
        test(mode.name, async () => {
            const controller = fake(mode.options)
            const handle = deflater()
            const body = texty(300 * 1024)
            const first = handle.deflate(body, 1)
            await vi.advanceTimersByTimeAsync(5)
            same(await first, reference(body, { level: 1 }))
            expect(controller.spawns()).toBe(mode.spawned)
            expect(controller.terminations()).toBe(mode.spawned)
            const second = handle.deflate(body, 1)
            same(await second, reference(body, { level: 1 }))
            expect(controller.spawns()).toBe(mode.spawned)
            expect(controller.deflateJobs()).toBe(mode.options.throwOnSpawn === true || mode.options.postThrowsAt !== undefined ? 0 : 1)
            expect(vi.getTimerCount()).toBe(0)
            expect(handle.stats().worker).toBe(0)
            expect(handle.stats().main).toBe(2)
            handle.terminate()
            expect(controller.terminations()).toBe(mode.spawned)
        })
    }

    test('a good job before the failure keeps its worker bytes; only later jobs go to main', async () => {
        const controller = fake({ failure: 'errorReply', failFrom: 2 })
        const handle = deflater()
        const body = texty(300 * 1024)
        const first = handle.deflate(body, 1)
        await vi.advanceTimersByTimeAsync(1)
        same(await first, reference(body, { level: 1 }))
        const second = handle.deflate(body, 1)
        await vi.advanceTimersByTimeAsync(1)
        same(await second, reference(body, { level: 1 }))
        const third = handle.deflate(body, 1)
        same(await third, reference(body, { level: 1 }))
        expect(controller.deflateJobs()).toBe(2)
        expect(controller.terminations()).toBe(1)
        expect(handle.stats()).toEqual({ worker: 1, main: 2, reason: 'reply' })
    })
})

describe('T-C3 the caller\'s buffer is never detached', () => {
    test('a view into a larger buffer stays attached and unchanged, and the posted buffer is exactly sized', async () => {
        const controller = fake()
        const handle = deflater()
        const backing = new Uint8Array(2 * MIB)
        backing.set(texty(400 * 1024), 1000)
        const data = backing.subarray(1000, 1000 + 400 * 1024)
        const before = Uint8Array.from(data)
        const job = handle.deflate(data, 1)
        await vi.advanceTimersByTimeAsync(1)
        same(await job, reference(before, { level: 1 }))
        expect(data.buffer.byteLength).toBe(2 * MIB)
        expect(data.length).toBe(400 * 1024)
        same(data, before)
        expect(controller.posts[0].length).toBe(400 * 1024)
        expect(controller.posts[0].bufferBytes).toBe(400 * 1024)
        handle.terminate()
    })
})

describe('T-C4 a silent worker costs one timeout, once', () => {
    test('the job waits exactly timeoutMs, then falls back; a later job does not wait', async () => {
        const controller = fake({ failure: 'silent' })
        const handle = deflater({ timeoutMs: 5000 })
        const body = texty(300 * 1024)
        let settled = false
        const first = handle.deflate(body, 1).then((bytes) => {
            settled = true
            return bytes
        })
        await vi.advanceTimersByTimeAsync(4999)
        expect(settled).toBe(false)
        await vi.advanceTimersByTimeAsync(1)
        same(await first, reference(body, { level: 1 }))
        expect(controller.terminations()).toBe(1)
        expect(handle.stats().reason).toBe('timeout')
        const second = await handle.deflate(body, 1)
        same(second, reference(body, { level: 1 }))
        expect(controller.spawns()).toBe(1)
        expect(vi.getTimerCount()).toBe(0)
    })

    test('the default wait is blockWorkerTimeoutMs of the body', async () => {
        fake({ failure: 'silent' })
        const handle = deflater()
        const body = texty(300 * 1024)
        let settled = false
        void handle.deflate(body, 1).then(() => {
            settled = true
        })
        await vi.advanceTimersByTimeAsync(blockWorkerTimeoutMs(body.length) - 1)
        expect(settled).toBe(false)
        await vi.advanceTimersByTimeAsync(1)
        expect(settled).toBe(true)
    })
})

describe('T-C5 a cancel never deflates on the calling thread', () => {
    function cancellable(options: FakeBlockOptions = { policy: 'hold' }) {
        const controller = fake(options)
        const token = new ExportCancelToken()
        const handle = deflater({ cancel: token })
        token.onCancel(() => handle.terminate())
        return { controller, token, handle }
    }

    test('a cancel before the job rejects without a spawn', async () => {
        const { controller, token, handle } = cancellable()
        token.cancel()
        await expect(handle.deflate(texty(300 * 1024), 1)).rejects.toBeInstanceOf(ExportCancelledError)
        expect(controller.spawns()).toBe(0)
        expect(probe.mainCalls).toBe(0)
    })

    test('a cancel while the job is held rejects as cancelled, terminates once and deflates nothing on main', async () => {
        const { controller, token, handle } = cancellable()
        const job = handle.deflate(texty(300 * 1024), 1)
        job.catch(() => undefined)
        expect(await controller.whenPending()).toBe(true)
        token.cancel()
        await expect(job).rejects.toBeInstanceOf(ExportCancelledError)
        expect(probe.mainCalls).toBe(0)
        expect(controller.terminations()).toBe(1)
    })

    test('a late timeout and a late reply after the cancel change nothing', async () => {
        const { controller, token, handle } = cancellable()
        const job = handle.deflate(texty(300 * 1024), 1)
        job.catch(() => undefined)
        await controller.whenPending()
        token.cancel()
        await expect(job).rejects.toBeInstanceOf(ExportCancelledError)
        controller.deliver()
        await vi.advanceTimersByTimeAsync(blockWorkerTimeoutMs(MIB) + 1)
        expect(probe.mainCalls).toBe(0)
        expect(controller.terminations()).toBe(1)
        expect(vi.getTimerCount()).toBe(0)
    })

    test('a cancel that arrives with a worker failure still rejects instead of deflating on main', async () => {
        const controller = fake({ failure: 'errorReply' })
        const token = new ExportCancelToken()
        const handle = deflater({ cancel: token })
        const job = handle.deflate(texty(300 * 1024), 1)
        job.catch(() => undefined)
        token.cancel()
        await vi.advanceTimersByTimeAsync(5)
        await expect(job).rejects.toBeInstanceOf(ExportCancelledError)
        expect(probe.mainCalls).toBe(0)
        expect(controller.spawns()).toBe(1)
    })
})

describe('T-C6 a hidden page', () => {
    test('frozen at the first job: main, no spawn, no latch; a later visible job uses the worker', async () => {
        const controller = fake()
        const freeze = freezeProbe()
        freeze.setFrozen(true)
        const handle = deflater({ freeze: freeze.watch })
        const body = texty(300 * 1024)
        same(await handle.deflate(body, 1), reference(body, { level: 1 }))
        expect(controller.spawns()).toBe(0)
        expect(freeze.subscribed()).toBe(0)
        freeze.setFrozen(false)
        const job = handle.deflate(body, 1)
        await vi.advanceTimersByTimeAsync(1)
        same(await job, reference(body, { level: 1 }))
        expect(controller.spawns()).toBe(1)
        expect(handle.stats().worker).toBe(1)
        handle.terminate()
        expect(freeze.unsubscribed()).toBe(1)
    })

    test('frozen while pending: the job falls back, the worker ends, the rest of the call stays on main', async () => {
        const controller = fake({ policy: 'hold' })
        const freeze = freezeProbe()
        const handle = deflater({ freeze: freeze.watch })
        const body = texty(300 * 1024)
        const first = handle.deflate(body, 1)
        await controller.whenPending()
        freeze.setFrozen(true)
        freeze.fire()
        same(await first, reference(body, { level: 1 }))
        expect(controller.terminations()).toBe(1)
        expect(freeze.unsubscribed()).toBe(1)
        freeze.setFrozen(false)
        same(await handle.deflate(body, 1), reference(body, { level: 1 }))
        expect(controller.spawns()).toBe(1)
        expect(handle.stats().reason).toBe('hidden')
    })

    test('a change to visible while pending does nothing', async () => {
        const controller = fake({ policy: 'hold' })
        const freeze = freezeProbe()
        const handle = deflater({ freeze: freeze.watch })
        const body = texty(300 * 1024)
        const job = handle.deflate(body, 1)
        await controller.whenPending()
        freeze.fire()
        expect(controller.terminations()).toBe(0)
        controller.deliver()
        await vi.advanceTimersByTimeAsync(1)
        same(await job, reference(body, { level: 1 }))
        handle.terminate()
    })
})

describe('T-C7 small bodies never reach the worker', () => {
    test('below the default threshold nothing spawns; at the threshold the worker is used', async () => {
        const controller = fake()
        const handle = createBlockDeflater()
        const small = texty(BLOCK_WORKER_MIN_BYTES - 1)
        same(await handle.deflate(small, 1), reference(small, { level: 1 }))
        expect(controller.spawns()).toBe(0)
        expect(handle.stats()).toEqual({ worker: 0, main: 1 })
        const exact = texty(BLOCK_WORKER_MIN_BYTES)
        const job = handle.deflate(exact, 1)
        await vi.advanceTimersByTimeAsync(1)
        same(await job, reference(exact, { level: 1 }))
        expect(controller.spawns()).toBe(1)
        handle.terminate()
    })

    test('without a Worker the job runs on main', async () => {
        restores.push(withoutWorker())
        const handle = deflater()
        const body = texty(300 * 1024)
        same(await handle.deflate(body, 1), reference(body, { level: 1 }))
        expect(handle.stats().reason).toBe('no-worker')
    })

    test('the disabled knob keeps every job on main', async () => {
        const controller = fake()
        const handle = deflater({ disabled: true })
        const body = texty(300 * 1024)
        same(await handle.deflate(body, 1), reference(body, { level: 1 }))
        expect(controller.spawns()).toBe(0)
    })
})

describe('T-C8 the timeout scales with the body', () => {
    test('30 s plus 250 ms per MiB', () => {
        expect(blockWorkerTimeoutMs(4 * MIB)).toBe(31_000)
        expect(blockWorkerTimeoutMs(1)).toBe(30_250)
    })
})

describe('terminate', () => {
    test('is idempotent, answers a pending job with the calling thread and refuses later spawns', async () => {
        const controller = fake({ policy: 'hold' })
        const handle = deflater()
        const body = texty(300 * 1024)
        const pending = handle.deflate(body, 1)
        await controller.whenPending()
        handle.terminate()
        handle.terminate()
        same(await pending, reference(body, { level: 1 }))
        same(await handle.deflate(body, 1), reference(body, { level: 1 }))
        expect(controller.spawns()).toBe(1)
        expect(controller.terminations()).toBe(1)
        expect(vi.getTimerCount()).toBe(0)
    })
})

/** Seeded pseudo-random base64 text: it compresses to a large fraction of its size, so a body spans several reads and slices. */
function seededText(length: number): Uint8Array {
    let state = 0x9E3779B9
    const raw = new Uint8Array(Math.ceil((length * 3) / 4))
    for (let i = 0; i < raw.length; i++) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0
        raw[i] = state >>> 24
    }
    return new TextEncoder().encode(Buffer.from(raw).toString('base64').slice(0, length))
}

function partsOf(reply: BlockReply | null): { size: number, overflow: boolean } {
    if (reply === null || !('parts' in reply)) {
        throw new Error(`expected an inflate output, got ${JSON.stringify(reply)}`)
    }
    return { size: reply.parts.reduce((sum, part) => sum + part.length, 0), overflow: reply.overflow }
}

/** What `Inflate` yields from `body` when no push is final. */
function inflatedWithoutFinal(body: Uint8Array): number {
    let size = 0
    const inflater = new ReferenceInflate((chunk) => {
        size += chunk.length
    })
    inflater.push(body, false)
    return size
}

describe('T-C9 the handler inflates a session read by read', () => {
    const text = texty(300 * 1024)
    const packed = reference(text, { level: 6 })
    const request = (bytes: Uint8Array, final: boolean, declared = text.length, session = 1) => ({ op: 'inflate', id: 7, session, declared, bytes, final })

    test('(a) output never passes the declared size and the overflow is reported', () => {
        const handle = createBlockHandler()
        const result = partsOf(handle(request(packed, true, 100_000)))
        expect(result).toEqual({ size: 100_000, overflow: true })
    })

    test('(b) a body cut by one byte inflates completely without final and is refused with it, and the session is dropped', () => {
        const cut = packed.subarray(0, packed.length - 1)
        expect(inflatedWithoutFinal(cut)).toBe(text.length)
        const handle = createBlockHandler()
        const reply = handle(request(cut, true))
        expect(reply).toEqual({ id: 7, inflateError: 'unexpected EOF' })
        // The dropped session starts afresh: a whole body on the same session number inflates in full.
        expect(partsOf(handle(request(packed, true)))).toEqual({ size: text.length, overflow: false })
    })

    test('(c) the same cut body with final false yields every byte', () => {
        const handle = createBlockHandler()
        expect(partsOf(handle(request(packed.subarray(0, packed.length - 1), false)))).toEqual({ size: text.length, overflow: false })
    })

    test('(d) a block type fflate refuses is an inflateError whether or not the read is final', () => {
        const handle = createBlockHandler()
        const broken = packed.slice()
        broken[0] = 0xFF
        expect(handle(request(broken, false))).toEqual({ id: 7, inflateError: 'invalid block type' })
    })

    test('(e) a body over 16 KiB compressed, pushed in one read with final, inflates in full', () => {
        const random = seededText(300 * 1024)
        const body = reference(random, { level: 6 })
        expect(body.length).toBeGreaterThan(16 * 1024)
        const handle = createBlockHandler()
        expect(partsOf(handle(request(body, true, random.length)))).toEqual({ size: random.length, overflow: false })
    })

    test('a body split across reads keeps its state, and final on the last read ends the stream', () => {
        const random = seededText(300 * 1024)
        const body = reference(random, { level: 6 })
        const first = Math.floor(body.length / 2)
        const handle = createBlockHandler()
        const one = partsOf(handle(request(body.subarray(0, first), false, random.length)))
        const two = partsOf(handle(request(body.subarray(first), true, random.length)))
        expect(one.size + two.size).toBe(random.length)
        expect(handle({ op: 'end', session: 1 })).toBeNull()
    })

    test('sessions are independent and an end message drops one without a reply', () => {
        const handle = createBlockHandler()
        const one = partsOf(handle(request(packed.subarray(0, 1000), false, text.length, 1)))
        const two = partsOf(handle(request(packed, true, text.length, 2)))
        expect(two).toEqual({ size: text.length, overflow: false })
        expect(one.overflow).toBe(false)
        expect(handle({ op: 'end', session: 1 })).toBeNull()
        expect(handle({ op: 'end', session: 99 })).toBeNull()
    })

    test('a malformed inflate message gets an error reply', () => {
        const handle = createBlockHandler()
        expect(handle({ op: 'inflate', id: 3, session: 1, declared: -1, bytes: packed, final: true })).toEqual({ id: 3, error: 'malformed block message' })
        expect(handle({ op: 'inflate', id: 3, session: 1, declared: 10, bytes: packed, final: 'yes' })).toEqual({ id: 3, error: 'malformed block message' })
    })
})

describe('T-C10 the inflater never detaches the caller buffer', () => {
    test('a view into a larger buffer stays attached and unchanged after the push', async () => {
        const controller = fake()
        const text = texty(300 * 1024)
        const packed = reference(text, { level: 6 })
        const backing = new Uint8Array(packed.length + 64)
        backing.set(packed, 32)
        const view = backing.subarray(32, 32 + packed.length)
        const before = Buffer.from(view)
        const handle = createBlockInflater({ minBytes: 0 })
        const session = handle.open(text.length)
        expect(session).not.toBeNull()
        const step = session!.push(view, true)
        await vi.advanceTimersByTimeAsync(1)
        const result = await step
        expect(result.kind).toBe('out')
        expect(view.buffer.byteLength).toBe(packed.length + 64)
        expect(view.length).toBe(packed.length)
        expect(Buffer.from(view).equals(before)).toBe(true)
        expect(controller.inflatePosts[0]).toEqual({ session: 1, declared: text.length, length: packed.length, final: true })
        session!.close()
        handle.terminate()
    })
})