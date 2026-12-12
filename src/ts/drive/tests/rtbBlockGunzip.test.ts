/**
 * The `gunzip` and `decompress` operations of the `.rtb` block worker (`drive/rtbBlockWorker.ts`) and their page side
 * (`drive/rtbBlockClient.ts`), run against the fake worker (`tests/fakeBlockWorker.ts`), which executes the real handler
 * across a structured-clone boundary with transfer.
 *
 * Invariants under test: the worker pushes each request into its `Gunzip` once and reports facts only, so its output
 * pieces equal those of a reference `Gunzip` fed the same slices; every worker failure of any kind, and every
 * `inflateError`, resolves to "the calling thread must take over", never to a verdict; the caller's bytes are never
 * detached; a whole-body inflate that the worker cannot give is `null`; every spawn is terminated and no timer outlives it.
 *
 * Labels: every test here covers an operation that has no pre-fix base, so each is new behaviour (compatibility guard of
 * new code, not a regression reproducer).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
    createBlockGunzipper,
    decompressOffMain,
    pageFreezeWatch,
    type BlockGunzipperHandle,
    type GunzipSession,
    type GunzipStep,
} from 'src/ts/drive/rtbBlockClient'
import { blockReplyTransfer, createBlockHandler, type BlockReply } from 'src/ts/drive/rtbBlockWorker'
import type { GzipFreezeWatch } from 'src/ts/drive/exportGzipClient'
import { installFakeBlockWorker, type FakeBlockController, type FakeBlockFailure, type FakeBlockOptions } from 'src/ts/drive/tests/fakeBlockWorker'

const transport = vi.hoisted(() => ({ frozen: false }))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()
    return { ...actual, shouldBypassFrozenPagePaths: () => transport.frozen }
})
vi.mock(import('src/ts/alert'), () => ({
    alertClear: vi.fn(),
    alertWait: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return { alertStore: writable(null) } as unknown as typeof import('src/ts/stores.svelte')
})

const { Gunzip, gzipSync, gunzipSync, zlibSync, deflateSync, decompressSync } = await vi.importActual<typeof import('fflate')>('fflate')

const SLICE = 64 * 1024

let restores: (() => void)[] = []

beforeEach(() => {
    vi.useFakeTimers()
    transport.frozen = false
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
    restores.push(() => controller.uninstall())
    return controller
}

/** Text that compresses little, so a body of this size spans several slices. */
function seededText(length: number): Uint8Array {
    let state = 0x9E3779B9
    const raw = new Uint8Array(Math.ceil((length * 3) / 4))
    for (let i = 0; i < raw.length; i++) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0
        raw[i] = state >>> 24
    }
    return new TextEncoder().encode(Buffer.from(raw).toString('base64').slice(0, length))
}

function same(actual: Uint8Array, expected: Uint8Array) {
    expect(actual.length).toBe(expected.length)
    expect(Buffer.from(actual).equals(Buffer.from(expected))).toBe(true)
}

function concat(parts: Uint8Array[]): Uint8Array {
    return Buffer.concat(parts)
}

function slicesOf(bytes: Uint8Array, size = SLICE): Uint8Array[] {
    const out: Uint8Array[] = []
    for (let at = 0; at < bytes.length; at += size) {
        out.push(bytes.subarray(at, Math.min(at + size, bytes.length)))
    }
    return out
}

const text = seededText(300 * 1024)
const gz = gzipSync(text, { level: 6, mtime: 0 })

/** The output pieces, member flags and final flags of a reference `Gunzip` fed `slices` one push each. */
function referenceRun(slices: Uint8Array[]): { pieces: number[][], members: boolean[], finals: boolean[] } {
    const pieces: number[][] = []
    const members: boolean[] = []
    const finals: boolean[] = []
    let current: number[] = []
    let member = false
    let final = false
    const gunzip = new Gunzip((chunk, isFinal) => {
        current.push(chunk.length)
        if (isFinal) final = true
    })
    gunzip.onmember = () => {
        member = true
    }
    slices.forEach((slice, index) => {
        gunzip.push(slice, index === slices.length - 1)
        pieces.push(current)
        members.push(member)
        finals.push(final)
        current = []
        member = false
        final = false
    })
    return { pieces, members, finals }
}

interface FreezeProbe {
    watch: GzipFreezeWatch
    setFrozen(value: boolean): void
    fire(): void
}

function freezeProbe(): FreezeProbe {
    let frozen = false
    let callback: (() => void) | null = null
    return {
        watch: {
            frozen: () => frozen,
            onChange(next) {
                callback = next
                return () => undefined
            },
        },
        setFrozen: (value) => {
            frozen = value
        },
        fire: () => callback?.(),
    }
}

function asStep(step: GunzipStep): Extract<GunzipStep, { kind: 'out' }> {
    if (step.kind !== 'out') {
        throw new Error('expected output')
    }
    return step
}

/** Pushes one slice and lets the fake worker answer. */
async function pushOne(session: GunzipSession, bytes: Uint8Array, final: boolean): Promise<GunzipStep> {
    const job = session.push(bytes, final)
    await vi.advanceTimersByTimeAsync(1)
    return job
}

function gunzipper(options: Parameters<typeof createBlockGunzipper>[0] = {}): BlockGunzipperHandle {
    return createBlockGunzipper({ minBytes: 0, ...options })
}

describe('G1 the handler gunzips a session push by push', () => {
    const request = (bytes: Uint8Array, final: boolean, session = 1) => ({ op: 'gunzip', id: 7, session, bytes, final })

    function runHandler(slices: Uint8Array[]) {
        const handle = createBlockHandler()
        const replies: BlockReply[] = []
        slices.forEach((slice, index) => {
            const reply = handle(request(slice, index === slices.length - 1))
            if (reply === null) throw new Error('no reply')
            replies.push(reply)
        })
        return replies
    }

    test('each reply holds the pieces, member flag and final flag of a reference Gunzip pushed the same slice', () => {
        const slices = slicesOf(gz)
        expect(slices.length).toBeGreaterThanOrEqual(3)
        const expected = referenceRun(slices)
        const replies = runHandler(slices)
        replies.forEach((reply, index) => {
            if (!('member' in reply)) throw new Error('expected a gunzip reply')
            expect(reply.id).toBe(7)
            expect(reply.parts.map((part) => part.length)).toEqual(expected.pieces[index])
            expect(reply.member).toBe(expected.members[index])
            expect(reply.final).toBe(expected.finals[index])
        })
        const out = concat(replies.flatMap((reply) => ('member' in reply ? reply.parts : [])))
        same(out, text)
        const last = replies[replies.length - 1]
        expect('member' in last && last.final).toBe(true)
    })

    test('a request is pushed once, whole, whatever its size', () => {
        const small = slicesOf(gz, 7000)
        const replies = runHandler(small)
        const expected = referenceRun(small)
        replies.forEach((reply, index) => {
            expect('parts' in reply && reply.parts.map((part) => part.length)).toEqual(expected.pieces[index])
        })
    })

    test('a second member is reported on the push that begins it', () => {
        const two = Buffer.concat([gzipSync(seededText(1000), { mtime: 0 }), gzipSync(seededText(1000), { mtime: 0 })])
        const replies = runHandler([two])
        const reply = replies[0]
        expect('member' in reply && reply.member).toBe(true)
    })

    test('the member and final flags describe one push only', () => {
        const first = gzipSync(seededText(1000), { mtime: 0 })
        const second = gzipSync(seededText(1000), { mtime: 0 })
        const handle = createBlockHandler()
        const a = handle(request(Buffer.concat([first, second.subarray(0, 20)]), false))
        expect(a !== null && 'member' in a && a.member).toBe(true)
        const b = handle(request(second.subarray(20), true))
        expect(b !== null && 'member' in b && b.member).toBe(false)
        expect(b !== null && 'member' in b && b.final).toBe(true)
        const c = handle(request(new Uint8Array(0), false))
        expect(c !== null && 'member' in c && c.final).toBe(false)
    })
    test('a stream fflate refuses is an inflateError and drops the session', () => {
        const handle = createBlockHandler()
        const bad = handle(request(new Uint8Array(40).fill(7), true, 3))
        expect(bad).toEqual({ id: 7, inflateError: expect.any(String) })
        // The session is gone: the same number starts a fresh stream.
        const ok = handle(request(gzipSync(seededText(500), { mtime: 0 }), true, 3))
        expect(ok !== null && 'member' in ok && ok.final).toBe(true)
    })

    test('a truncated stream at its final push is an inflateError', () => {
        const handle = createBlockHandler()
        const reply = handle(request(gz.subarray(0, gz.length - 100), true))
        expect(reply).toEqual({ id: 7, inflateError: expect.any(String) })
    })

    test('an end message drops the session and gets no reply', () => {
        const handle = createBlockHandler()
        const slices = slicesOf(gz)
        expect(handle(request(slices[0], false))).not.toBeNull()
        expect(handle({ op: 'end', session: 1 })).toBeNull()
        // Mid-stream bytes with no header now start a new stream and are refused.
        const reply = handle(request(slices[1], false))
        expect(reply).toEqual({ id: 7, inflateError: expect.any(String) })
    })

    test.each([
        { op: 'gunzip', id: 1, session: 1, bytes: 'x', final: false },
        { op: 'gunzip', id: 1, session: 1, bytes: new Uint8Array(1) },
        { op: 'gunzip', id: 1, session: 'a', bytes: new Uint8Array(1), final: false },
        { op: 'gunzip', session: 1, bytes: new Uint8Array(1), final: false },
    ])('a malformed gunzip message gets an error reply: %j', (message) => {
        const reply = createBlockHandler()(message)
        expect(reply).toEqual({ id: typeof message.id === 'number' ? message.id : -1, error: 'malformed block message' })
    })
})

describe('G2 the handler decompresses a whole body', () => {
    const body = seededText(200 * 1024)

    test.each([
        ['gzip', gzipSync(body, { mtime: 0 })],
        ['zlib', zlibSync(body)],
        ['raw deflate', deflateSync(body)],
    ] as const)('%s: the inflated bytes equal decompressSync and sit in a buffer of exactly their size', (_name, packed) => {
        const reply = createBlockHandler()({ op: 'decompress', id: 4, bytes: packed })
        if (reply === null || !('inflated' in reply)) throw new Error('expected inflated')
        expect(reply.id).toBe(4)
        same(reply.inflated, decompressSync(packed))
        expect(reply.inflated.buffer.byteLength).toBe(reply.inflated.length)
    })

    test('a body fflate refuses is an inflateError, and a whole-file gzip with a second member is decompressSync\'s own result', () => {
        const garbage = createBlockHandler()({ op: 'decompress', id: 4, bytes: new Uint8Array(64).fill(0xAB) })
        expect(garbage).toEqual({ id: 4, inflateError: expect.any(String) })
        const two = Buffer.concat([gzipSync(seededText(900), { mtime: 0 }), gzipSync(seededText(900), { mtime: 0 })])
        const reply = createBlockHandler()({ op: 'decompress', id: 5, bytes: two })
        if (reply === null || !('inflated' in reply)) throw new Error('expected inflated')
        same(reply.inflated, decompressSync(two))
    })

    test('a malformed decompress message gets an error reply', () => {
        expect(createBlockHandler()({ op: 'decompress', id: 4, bytes: 'x' })).toEqual({ id: 4, error: 'malformed block message' })
    })

    test('the reply moves the inflated buffer by transfer', () => {
        const inflated = new Uint8Array([1, 2, 3])
        expect(blockReplyTransfer({ id: 1, inflated })).toEqual([inflated.buffer])
        expect(blockReplyTransfer({ id: 1, parts: [inflated], overflow: false, member: false, final: false })).toEqual([inflated.buffer])
    })
})

describe('G3 the gunzip client keeps the worker\'s facts and refuses on the calling thread', () => {
    test('every push of a stream is one request of the slice\'s own size and gives the reference pieces', async () => {
        const controller = fake()
        const handle = gunzipper()
        const session = handle.open(gz.length)
        if (session === null) throw new Error('expected a session')
        const slices = slicesOf(gz)
        const expected = referenceRun(slices)
        const outs: Uint8Array[] = []
        for (const [index, slice] of slices.entries()) {
            const step = asStep(await pushOne(session, slice, index === slices.length - 1))
            expect(step.parts.map((part) => part.length)).toEqual(expected.pieces[index])
            expect(step.member).toBe(expected.members[index])
            expect(step.final).toBe(expected.finals[index])
            outs.push(...step.parts)
        }
        same(concat(outs), text)
        expect(controller.gunzipPosts.map((post) => post.length)).toEqual(slices.map((slice) => slice.length))
        expect(controller.gunzipPosts.map((post) => post.final)).toEqual(slices.map((_, index) => index === slices.length - 1))
        expect(new Set(controller.gunzipPosts.map((post) => post.session)).size).toBe(1)
        expect(controller.gunzipJobs()).toBe(slices.length)
        expect(controller.spawns()).toBe(1)
        handle.terminate()
        expect(controller.terminations()).toBe(1)
        expect(vi.getTimerCount()).toBe(0)
    })

    test('the reply\'s buffers are transferred, and the caller\'s slice is neither detached nor changed', async () => {
        const controller = fake()
        const handle = gunzipper()
        const session = handle.open(gz.length)
        if (session === null) throw new Error('expected a session')
        const first = gz.slice(0, SLICE)
        const copy = first.slice()
        asStep(await pushOne(session, first, false))
        expect(first.buffer.byteLength).toBe(first.length)
        same(first, copy)
        expect(controller.replyTransfers.length).toBe(1)
        expect(controller.replyTransfers[0].length).toBeGreaterThan(0)
        handle.terminate()
    })

    test('a stream below minBytes, a disabled client and a frozen page take no worker', () => {
        const controller = fake()
        const small = createBlockGunzipper({ minBytes: 1000 })
        expect(small.open(999)).toBeNull()
        const disabled = gunzipper({ disabled: true })
        expect(disabled.open(5000)).toBeNull()
        const probe = freezeProbe()
        probe.setFrozen(true)
        const frozen = gunzipper({ freeze: probe.watch })
        expect(frozen.open(5000)).toBeNull()
        expect(frozen.stats().reason).toBe('hidden')
        expect(controller.spawns()).toBe(0)
        for (const handle of [small, disabled, frozen]) handle.terminate()
    })

    test('without a Worker the open is null and nothing spawns', () => {
        const previous = (globalThis as { Worker?: unknown }).Worker
        ;(globalThis as { Worker?: unknown }).Worker = undefined
        restores.push(() => {
            ;(globalThis as { Worker?: unknown }).Worker = previous
        })
        const handle = gunzipper()
        expect(handle.open(5000)).toBeNull()
        expect(handle.stats().reason).toBe('no-worker')
    })

    test('a constructor that throws gives a null open and a spawn reason', () => {
        const controller = fake({ throwOnSpawn: true })
        const handle = gunzipper()
        expect(handle.open(5000)).toBeNull()
        expect(handle.stats().reason).toBe('spawn')
        expect(controller.spawns()).toBe(0)
        handle.terminate()
    })
})

describe('G4 every worker failure is a failed step and the stream is never judged by it', () => {
    const kinds: [string, FakeBlockFailure][] = [
        ['error', 'error'],
        ['messageerror', 'messageerror'],
        ['errorReply', 'errorReply'],
        ['falseNegative', 'falseNegative'],
        ['malformed id', { malformed: 'id' }],
        ['malformed parts', { malformed: 'parts' }],
        ['malformed member', { malformed: 'member' }],
        ['malformed final', { malformed: 'final' }],
    ]

    test.each(kinds)('%s at the second push: that push is failed, every later push is failed without a post', async (_name, failure) => {
        const controller = fake({ failure, failFrom: 2 })
        const handle = gunzipper()
        const session = handle.open(gz.length)
        if (session === null) throw new Error('expected a session')
        const slices = slicesOf(gz)
        asStep(await pushOne(session, slices[0], false))
        expect(await pushOne(session, slices[1], false)).toEqual({ kind: 'failed' })
        const posted = controller.gunzipJobs()
        expect(await pushOne(session, slices[2], false)).toEqual({ kind: 'failed' })
        expect(controller.gunzipJobs()).toBe(posted)
        handle.terminate()
        expect(controller.spawns()).toBe(1)
        expect(controller.terminations()).toBe(1)
        expect(vi.getTimerCount()).toBe(0)
    })

    test('a post that throws is a failed step', async () => {
        const controller = fake({ postThrowsAt: 2 })
        const handle = gunzipper()
        const session = handle.open(gz.length)
        if (session === null) throw new Error('expected a session')
        const slices = slicesOf(gz)
        asStep(await pushOne(session, slices[0], false))
        expect(await pushOne(session, slices[1], false)).toEqual({ kind: 'failed' })
        handle.terminate()
        expect(controller.terminations()).toBe(controller.spawns())
    })

    test('a silent worker times out and the step is failed', async () => {
        const controller = fake({ failure: 'silent' })
        const handle = gunzipper({ timeoutMs: 50 })
        const session = handle.open(gz.length)
        if (session === null) throw new Error('expected a session')
        const job = session.push(gz.subarray(0, SLICE), false)
        await vi.advanceTimersByTimeAsync(49)
        expect(controller.terminations()).toBe(0)
        await vi.advanceTimersByTimeAsync(2)
        expect(await job).toEqual({ kind: 'failed' })
        expect(controller.terminations()).toBe(1)
        handle.terminate()
        expect(controller.terminations()).toBe(1)
        expect(vi.getTimerCount()).toBe(0)
    })

    test('a page that turns hidden while a push is pending fails it at once, without waiting for a timeout', async () => {
        const controller = fake({ policy: 'hold' })
        const probe = freezeProbe()
        const handle = gunzipper({ freeze: probe.watch })
        const session = handle.open(gz.length)
        if (session === null) throw new Error('expected a session')
        const job = session.push(gz.subarray(0, SLICE), false)
        expect(await controller.whenPending()).toBe(true)
        probe.setFrozen(true)
        probe.fire()
        expect(await job).toEqual({ kind: 'failed' })
        expect(controller.terminations()).toBe(1)
        handle.terminate()
        expect(vi.getTimerCount()).toBe(0)
    })

    test('a held reply is answered on delivery', async () => {
        const controller = fake({ policy: 'hold' })
        const handle = gunzipper()
        const session = handle.open(gz.length)
        if (session === null) throw new Error('expected a session')
        const job = session.push(gz.subarray(0, SLICE), false)
        expect(await controller.whenPending()).toBe(true)
        controller.deliver()
        asStep(await job)
        handle.terminate()
    })

    test('falseMember and falseFinal reach the caller as the facts they state, for the caller to check', async () => {
        const slices = slicesOf(gz)
        const member = fake({ failure: 'falseMember', failFrom: 2 })
        const handle = gunzipper()
        const session = handle.open(gz.length)
        if (session === null) throw new Error('expected a session')
        expect(asStep(await pushOne(session, slices[0], false)).member).toBe(false)
        expect(asStep(await pushOne(session, slices[1], false)).member).toBe(true)
        handle.terminate()
        expect(member.terminations()).toBe(1)
        member.uninstall()
        const final = fake({ failure: 'falseFinal', failFrom: 3 })
        const handle2 = gunzipper()
        const session2 = handle2.open(gz.length)
        if (session2 === null) throw new Error('expected a session')
        asStep(await pushOne(session2, slices[0], false))
        asStep(await pushOne(session2, slices[1], false))
        const last = asStep(await pushOne(session2, slices[2], false))
        expect(last.final).toBe(true)
        handle2.terminate()
        expect(final.terminations()).toBe(1)
    })

    test('an inflateError reply (a stream fflate refuses) is a failed step', async () => {
        fake()
        const handle = gunzipper()
        const session = handle.open(1000)
        if (session === null) throw new Error('expected a session')
        expect(await pushOne(session, new Uint8Array(100).fill(9), true)).toEqual({ kind: 'failed' })
        handle.terminate()
    })

    test('failInSpawn limits the failure to one spawn and counts that spawn\'s own jobs', async () => {
        const controller = fake({ failure: 'errorReply', failFrom: 2, failInSpawn: 2 })
        const slices = slicesOf(gz)
        const first = gunzipper()
        const firstSession = first.open(gz.length)
        if (firstSession === null) throw new Error('expected a session')
        asStep(await pushOne(firstSession, slices[0], false))
        asStep(await pushOne(firstSession, slices[1], false))
        first.terminate()
        const second = gunzipper()
        const secondSession = second.open(gz.length)
        if (secondSession === null) throw new Error('expected a session')
        asStep(await pushOne(secondSession, slices[0], false))
        expect(await pushOne(secondSession, slices[1], false)).toEqual({ kind: 'failed' })
        second.terminate()
        expect(controller.spawns()).toBe(2)
        expect(controller.terminations()).toBe(2)
    })
})

describe('G8 decompressOffMain', () => {
    const body = seededText(200 * 1024)
    const packed = gzipSync(body, { mtime: 0 })

    function freeSettings(extra: Partial<Parameters<typeof decompressOffMain>[1]> = {}) {
        return { minBytes: 0, freeze: freezeProbe().watch, disabled: false, ...extra }
    }

    async function run(bytes: Uint8Array, options: Parameters<typeof decompressOffMain>[1]): Promise<Uint8Array | null> {
        const job = decompressOffMain(bytes, options)
        await vi.advanceTimersByTimeAsync(1)
        return job
    }

    test('the worker\'s bytes equal decompressSync, the reply buffer is transferred and the caller\'s bytes are untouched', async () => {
        const controller = fake()
        const copy = packed.slice()
        const out = await run(packed, freeSettings())
        if (out === null) throw new Error('expected output')
        same(out, gunzipSync(packed))
        same(out, decompressSync(packed))
        same(packed, copy)
        expect(packed.buffer.byteLength).toBe(packed.length)
        expect(controller.decompressPosts).toEqual([{ length: packed.length, bufferBytes: packed.length }])
        expect(controller.decompressJobs()).toBe(1)
        expect(controller.replyTransfers).toEqual([[out.length]])
        expect(controller.spawns()).toBe(1)
        expect(controller.terminations()).toBe(1)
        expect(vi.getTimerCount()).toBe(0)
    })

    const failures: [string, FakeBlockFailure][] = [
        ['error', 'error'],
        ['messageerror', 'messageerror'],
        ['errorReply', 'errorReply'],
        ['falseNegative', 'falseNegative'],
        ['malformed id', { malformed: 'id' }],
        ['malformed inflated', { malformed: 'inflated' }],
    ]

    test.each(failures)('%s gives null, one spawn and one termination', async (_name, failure) => {
        const controller = fake({ failure })
        const copy = packed.slice()
        expect(await run(packed, freeSettings())).toBeNull()
        same(packed, copy)
        expect(controller.spawns()).toBe(1)
        expect(controller.terminations()).toBe(1)
        expect(vi.getTimerCount()).toBe(0)
    })

    test('a post that throws, a constructor that throws and a silent worker give null', async () => {
        const thrown = fake({ postThrowsAt: 1 })
        expect(await run(packed, freeSettings())).toBeNull()
        expect(thrown.terminations()).toBe(thrown.spawns())
        thrown.uninstall()
        const noSpawn = fake({ throwOnSpawn: true })
        expect(await run(packed, freeSettings())).toBeNull()
        expect(noSpawn.spawns()).toBe(0)
        noSpawn.uninstall()
        const silent = fake({ failure: 'silent' })
        const job = decompressOffMain(packed, freeSettings({ timeoutMs: 40 }))
        await vi.advanceTimersByTimeAsync(41)
        expect(await job).toBeNull()
        expect(silent.terminations()).toBe(1)
        expect(vi.getTimerCount()).toBe(0)
    })

    test('a body fflate refuses is null', async () => {
        const controller = fake()
        expect(await run(new Uint8Array(64).fill(0xAB), freeSettings())).toBeNull()
        expect(controller.terminations()).toBe(1)
    })

    test('a page that turns hidden while the job is pending gives null at once', async () => {
        const controller = fake({ policy: 'hold' })
        const probe = freezeProbe()
        const job = decompressOffMain(packed, { minBytes: 0, freeze: probe.watch, disabled: false })
        expect(await controller.whenPending()).toBe(true)
        probe.setFrozen(true)
        probe.fire()
        expect(await job).toBeNull()
        expect(controller.terminations()).toBe(1)
        expect(vi.getTimerCount()).toBe(0)
    })

    test('below minBytes, frozen at the start, disabled and with no Worker the result is null with no spawn', async () => {
        const controller = fake()
        expect(await run(packed, freeSettings({ minBytes: packed.length + 1 }))).toBeNull()
        const probe = freezeProbe()
        probe.setFrozen(true)
        expect(await run(packed, freeSettings({ freeze: probe.watch }))).toBeNull()
        expect(await run(packed, freeSettings({ disabled: true }))).toBeNull()
        expect(controller.spawns()).toBe(0)
        controller.uninstall()
        const previous = (globalThis as { Worker?: unknown }).Worker
        ;(globalThis as { Worker?: unknown }).Worker = undefined
        restores.push(() => {
            ;(globalThis as { Worker?: unknown }).Worker = previous
        })
        expect(await run(packed, freeSettings())).toBeNull()
    })

    test('with no freeze or disabled option the page defaults apply: a frozen page gives null and no spawn', async () => {
        const controller = fake()
        transport.frozen = true
        expect(await run(packed, { minBytes: 0 })).toBeNull()
        expect(controller.spawns()).toBe(0)
        transport.frozen = false
        const out = await run(packed, { minBytes: 0 })
        if (out === null) throw new Error('expected output')
        same(out, body)
        expect(controller.spawns()).toBe(1)
        expect(controller.terminations()).toBe(1)
    })
})

describe('G9 the page freeze watch reads the transport when asked, not when built', () => {
    test('frozen() follows the transport at each call', () => {
        const watch = pageFreezeWatch()
        transport.frozen = false
        expect(watch.frozen()).toBe(false)
        transport.frozen = true
        expect(watch.frozen()).toBe(true)
    })

    test('building the watch does not touch the transport module\'s export', async () => {
        vi.resetModules()
        vi.doMock('src/ts/storage/tauriByteTransport', () => ({}))
        try {
            const fresh = await import('src/ts/drive/rtbBlockClient')
            expect(() => fresh.pageFreezeWatch()).not.toThrow()
        } finally {
            vi.doUnmock('src/ts/storage/tauriByteTransport')
            vi.resetModules()
        }
    })
})
