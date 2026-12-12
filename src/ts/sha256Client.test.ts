// @vitest-environment node
/**
 * The SHA-256 worker client against the fake worker (`sha256WorkerFake.ts`), which crosses the boundary with
 * `structuredClone` and runs the real handler. Synthetic data; nothing here proves browser worker behaviour.
 */
import { createHash } from 'node:crypto'
import { afterEach, describe, expect, test } from 'vitest'
import { createSha256WorkerClient, SHA256_WORKER_MAX_BYTES, SHA256_WORKER_MIN_BYTES, type Sha256WorkerClientOptions } from './sha256Client'
import { hashOwnedYielding, HASH_PIECE_BYTES } from './sha256Core'
import { installFakeSha256Worker, type FakeSha256Controller, type FakeSha256Failure, type FakeSha256Options } from './sha256WorkerFake'

function reference(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex')
}

/** A deterministic byte stream: the same seed gives the same bytes. */
function randomBytes(length: number, seed: number): Uint8Array {
    const out = new Uint8Array(length)
    let state = seed >>> 0 || 1
    for (let i = 0; i < length; i++) {
        state ^= state << 13
        state >>>= 0
        state ^= state >>> 17
        state ^= state << 5
        state >>>= 0
        out[i] = state & 0xff
    }
    return out
}

const KIB = 1024
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

interface InlineCall {
    bytes: Uint8Array
    /** The array was still attached to its buffer when the redo started. */
    attached: boolean
    length: number
}

/** An `inline` seam that records each call as it starts and then hashes for real. */
function recordingInline(): { calls: InlineCall[], inline: (bytes: Uint8Array) => Promise<string> } {
    const calls: InlineCall[] = []
    return {
        calls,
        inline: (bytes) => {
            calls.push({ bytes, attached: bytes.buffer.byteLength > 0, length: bytes.length })
            return hashOwnedYielding(bytes)
        },
    }
}

/** A `copy` seam that counts its calls. */
function countingCopy(): { count: () => number, copy: (bytes: Uint8Array) => Uint8Array } {
    let copies = 0
    return {
        count: () => copies,
        copy: (bytes) => {
            copies += 1
            return new Uint8Array(bytes)
        },
    }
}

let installed: FakeSha256Controller | undefined
function install(options: FakeSha256Options = {}): FakeSha256Controller {
    installed = installFakeSha256Worker(options)
    return installed
}

afterEach(() => {
    installed?.uninstall()
    installed = undefined
})

describe('eligibility', () => {
    test('new behaviour: a buffer one byte under the minimum runs inline with no copy, and the minimum posts', async () => {
        const ctl = install()
        const { calls, inline } = recordingInline()
        const counter = countingCopy()
        const client = createSha256WorkerClient({ minBytes: 100, inline, copy: counter.copy })
        const small = randomBytes(99, 1)
        const exact = randomBytes(100, 2)

        expect(await client.hash(small)).toBe(reference(small))
        expect(ctl.posts).toHaveLength(0)
        expect(calls).toHaveLength(1)
        expect(counter.count()).toBe(0)

        expect(await client.hash(exact)).toBe(reference(exact))
        expect(ctl.posts).toHaveLength(1)
        expect(counter.count()).toBe(1)
        expect(calls).toHaveLength(1)
    })

    test('new behaviour: the maximum posts, and one byte over runs inline with no copy and no first reason', async () => {
        const ctl = install()
        const { calls, inline } = recordingInline()
        const counter = countingCopy()
        const client = createSha256WorkerClient({ maxBytes: 128 * KIB, inline, copy: counter.copy })
        const atMax = randomBytes(128 * KIB, 3)
        const over = randomBytes(128 * KIB + 1, 4)

        expect(await client.hash(atMax)).toBe(reference(atMax))
        expect(ctl.posts).toHaveLength(1)
        expect(counter.count()).toBe(1)

        expect(await client.hash(over)).toBe(reference(over))
        expect(ctl.posts).toHaveLength(1)
        expect(counter.count()).toBe(1)
        expect(calls).toHaveLength(1)
        expect(calls[0].bytes).toBe(over)
        expect(client.stats().reason).toBeUndefined()
    })

    test('new behaviour: a buffer over the maximum on a page without Worker names no reason either', async () => {
        const client = createSha256WorkerClient({ maxBytes: 128 * KIB })
        const over = randomBytes(128 * KIB + 1, 5)

        expect(await client.hash(over)).toBe(reference(over))
        expect(client.stats()).toEqual({ worker: 0, main: 1 })
    })

    test('new behaviour: a page without Worker hashes inline and names that reason', async () => {
        const client = createSha256WorkerClient()
        const bytes = randomBytes(70_000, 6)

        expect(await client.hash(bytes)).toBe(reference(bytes))
        expect(client.stats()).toEqual({ worker: 0, main: 1, reason: 'no-worker' })
    })

    test('new behaviour: while jobs fill the budget a further job runs inline with no copy and no latch, and posts again once they are answered', async () => {
        const ctl = install({ policy: 'hold' })
        const { calls, inline } = recordingInline()
        const counter = countingCopy()
        const client = createSha256WorkerClient({ maxBytes: 128 * KIB, inline, copy: counter.copy })
        const a = randomBytes(100 * KIB, 7)
        const b = randomBytes(64 * KIB, 8)
        const c = randomBytes(64 * KIB, 9)

        const first = client.hash(a)
        expect(await ctl.whenPending()).toBe(true)
        expect(await client.hash(b)).toBe(reference(b))
        expect(counter.count()).toBe(1)
        expect(calls).toHaveLength(1)
        expect(ctl.posts).toHaveLength(1)
        expect(client.stats().reason).toBeUndefined()

        ctl.deliver()
        expect(await first).toBe(reference(a))
        const third = client.hash(c)
        expect(ctl.posts).toHaveLength(2)
        ctl.deliver()
        expect(await third).toBe(reference(c))
        expect(counter.count()).toBe(2)
        expect(ctl.spawns()).toBe(1)
    })

    test('new behaviour: a copy that throws runs that job inline without a latch, and the next job posts', async () => {
        const ctl = install()
        const { calls, inline } = recordingInline()
        let throwOnce = true
        const client = createSha256WorkerClient({
            inline,
            copy: (bytes) => {
                if (throwOnce) {
                    throwOnce = false
                    throw new Error('out of memory')
                }
                return new Uint8Array(bytes)
            },
        })
        const first = randomBytes(70_000, 10)
        const second = randomBytes(70_000, 11)

        expect(await client.hash(first)).toBe(reference(first))
        expect(calls).toHaveLength(1)
        expect(client.stats().reason).toBe('copy')
        expect(ctl.spawnAttempts()).toBe(0)

        expect(await client.hash(second)).toBe(reference(second))
        expect(ctl.spawns()).toBe(1)
        expect(ctl.posts).toHaveLength(1)
        expect(calls).toHaveLength(1)
    })
})

describe('the worker path end to end', () => {
    test.each([0, 1, 55, 56, 63, 64, 65, 64 * KIB - 1, 64 * KIB, 2 * HASH_PIECE_BYTES + 123, 9 * 1024 * KIB])(
        'guard: a buffer of %i bytes through the fake worker has the node:crypto digest',
        async (length) => {
            const ctl = install()
            const client = createSha256WorkerClient({ minBytes: 0 })
            const bytes = randomBytes(length, length + 5)

            expect(await client.hash(bytes)).toBe(reference(bytes))
            expect(ctl.posts).toEqual([{ length, bufferBytes: length }])
            expect(client.stats()).toEqual({ worker: 1, main: 0 })
        },
    )
})

describe('a worker failure is redone silently and latches', () => {
    async function failsWith(options: FakeSha256Options, reason: string, client?: Sha256WorkerClientOptions) {
        const ctl = install(options)
        const { calls, inline } = recordingInline()
        const sut = createSha256WorkerClient({ inline, ...client })
        const bytes = randomBytes(70_000, 12)
        const next = randomBytes(70_000, 13)

        expect(await sut.hash(bytes)).toBe(reference(bytes))
        expect(calls).toHaveLength(1)
        expect(calls[0].bytes).toBe(bytes)
        expect(calls[0].attached).toBe(true)
        expect(calls[0].length).toBe(70_000)
        expect(sut.stats().reason).toBe(reason)

        const attempts = ctl.spawnAttempts()
        expect(await sut.hash(next)).toBe(reference(next))
        expect(ctl.spawnAttempts()).toBe(attempts)
        expect(calls).toHaveLength(2)
        expect(calls[1].bytes).toBe(next)
        return ctl
    }

    test('new behaviour: a throwing constructor', async () => {
        const ctl = await failsWith({ throwOnSpawn: true }, 'spawn')

        expect(ctl.posts).toHaveLength(0)
    })

    test('new behaviour: an error event is cancelled so that it never reaches the window error guard', async () => {
        const ctl = await failsWith({ failure: 'error' }, 'error')

        expect(ctl.prevented()).toBe(1)
        expect(ctl.terminations()).toBe(1)
    })

    test('new behaviour: a messageerror event', async () => {
        await failsWith({ failure: 'messageerror' }, 'messageerror')
    })

    test('new behaviour: an error reply', async () => {
        await failsWith({ failure: 'errorReply' }, 'reply')
    })

    test.each<FakeSha256Failure>([
        { malformed: 'id' },
        { malformed: 'hexType' },
        { malformed: 'hexLength' },
        { malformed: 'hexCase' },
    ])('new behaviour: a malformed reply (%j)', async (failure) => {
        await failsWith({ failure }, 'reply')
    })

    test('new behaviour: a worker that stays silent past the job timeout', async () => {
        await failsWith({ failure: 'silent' }, 'timeout', { timeoutMs: 30 })
    })

    test('new behaviour: a post that throws', async () => {
        await failsWith({ postThrowsAt: 1 }, 'post')
    })

    test('new behaviour: a failure with several jobs pending answers every one with its digest, and ends one worker', async () => {
        const ctl = install({ policy: 'hold' })
        const { calls, inline } = recordingInline()
        const client = createSha256WorkerClient({ inline })
        const inputs = [randomBytes(70_000, 21), randomBytes(80_000, 22), randomBytes(90_000, 23)]
        const settled: string[] = []

        const jobs = inputs.map((bytes, index) => client.hash(bytes).then((hex) => {
            settled[index] = hex
        }))
        expect(ctl.posts).toHaveLength(3)
        expect(ctl.pendingCount()).toBe(3)

        ctl.fire('error')
        for (let tick = 0; tick < 5 && settled.filter((hex) => hex !== undefined).length < 3; tick++) {
            await sleep(0)
        }
        await Promise.all(jobs)

        expect(settled).toEqual(inputs.map(reference))
        expect(calls.map((call) => call.bytes)).toEqual(inputs)
        expect(ctl.terminations()).toBe(1)
    })
})

describe('idle end', () => {
    test('new behaviour: an idle worker is terminated without a latch, and the next eligible job respawns it', async () => {
        const ctl = install()
        const client = createSha256WorkerClient({ idleMs: 20 })
        const first = randomBytes(70_000, 31)
        const second = randomBytes(70_000, 32)

        expect(await client.hash(first)).toBe(reference(first))
        await sleep(80)
        expect(ctl.terminations()).toBe(1)

        expect(await client.hash(second)).toBe(reference(second))
        expect(ctl.spawns()).toBe(2)
        expect(client.stats()).toEqual({ worker: 2, main: 0 })
    })

    test('new behaviour: close ends the worker now and the client stays usable', async () => {
        const ctl = install()
        const client = createSha256WorkerClient()
        const bytes = randomBytes(70_000, 33)

        expect(await client.hash(bytes)).toBe(reference(bytes))
        client.close()
        expect(ctl.terminations()).toBe(1)

        expect(await client.hash(bytes)).toBe(reference(bytes))
        expect(ctl.spawns()).toBe(2)
        client.close()
    })
})

describe('worker size window', () => {
    // MC-11212: only buffers from 64 KiB to 64 MiB are copied to the worker, so its copy never adds more than 64 MiB.
    test('production bounds are 64 KiB and 64 MiB', () => {
        expect(SHA256_WORKER_MIN_BYTES).toBe(64 * 1024)
        expect(SHA256_WORKER_MAX_BYTES).toBe(64 * 1024 * 1024)
    })
})
