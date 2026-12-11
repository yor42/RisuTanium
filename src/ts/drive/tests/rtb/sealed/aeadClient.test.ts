// @vitest-environment node
import { afterEach, describe, expect, test, vi } from 'vitest'
import { nobleAead, type AeadBackend } from 'src/ts/drive/rtb/sealed/aead'
import { createAeadWorkerClient, nobleWorkerAead, selectSealedAead, type AeadWorkerClientOptions } from 'src/ts/drive/rtb/sealed/aeadClient'
import { installFakeAeadWorker, withoutWorker, type FakeAeadFailure, type FakeAeadOptions } from '../../fakeAeadWorker'
import { seededBytes } from './sealedReference'

// Each test builds its own client and ends it in afterEach, so no worker, timer or handler outlives a test. The fake
// drives the real `handleAeadMessage` across a real structured clone, so the replies are the real worker's. Keys, data
// and plaintext are non-zero: a wipe check over zeros would pass without any wipe.

const KEY = new Uint8Array(seededBytes(32, 21))
const NONCE = new Uint8Array(seededBytes(12, 22))
const AAD = new Uint8Array(seededBytes(9, 23))
const PLAIN = new Uint8Array(seededBytes(2048, 24))
// A job of 1 KiB is already worth a round trip in these tests; the default threshold is tested on its own.
const MIN = 1024

const cleanups: Array<() => void> = []

afterEach(() => {
    for (const cleanup of cleanups.splice(0).reverse()) {
        cleanup()
    }
    vi.useRealTimers()
})

async function sealedPlain(): Promise<Uint8Array> {
    return await nobleAead().seal(KEY, NONCE, PLAIN, AAD)
}

/** True for zeroed bytes; a detached array holds none (and refuses `every`), so it counts as wiped. */
function allZero(bytes: Uint8Array): boolean {
    return bytes.byteLength === 0 || bytes.every((byte) => byte === 0)
}

/** A client over the fake worker, with an `inline` backend that records how many workers had been terminated at each redo. */
function setup(fakeOptions: FakeAeadOptions = {}, clientOptions: AeadWorkerClientOptions = {}) {
    const fake = installFakeAeadWorker(fakeOptions)
    const terminationsAtInline: number[] = []
    const real = nobleAead()
    const inline: AeadBackend = {
        name: 'noble',
        importKey: real.importKey,
        seal: (key, nonce, plaintext, aad) => {
            terminationsAtInline.push(fake.terminations())
            return real.seal(key, nonce, plaintext, aad)
        },
        open: (key, nonce, sealed, aad) => {
            terminationsAtInline.push(fake.terminations())
            return real.open(key, nonce, sealed, aad)
        },
    }
    const client = createAeadWorkerClient({ minBytes: MIN, inline, ...clientOptions })
    cleanups.push(() => {
        client.close()
        fake.uninstall()
    })
    return { fake, client, backend: nobleWorkerAead(client), terminationsAtInline }
}

/** Advances fake timers until the promise settles, so a reply the fake delivers by a timer arrives. */
async function drive<T>(promise: Promise<T>): Promise<T> {
    let done = false
    void promise.then(() => { done = true }, () => { done = true })
    for (let i = 0; i < 50 && !done; i++) {
        await vi.advanceTimersByTimeAsync(0)
    }
    return await promise
}

describe('exact copies (T3)', () => {
    test('a 100 KiB view of a 1 MiB buffer posts exactly its bytes, leaves the caller intact and wipes the key copy', async () => {
        const { fake, backend } = setup()
        const key = await backend.importKey(KEY)
        const big = seededBytes(1 << 20, 5)
        const chunk = big.subarray(0, 100 * 1024)
        const original = new Uint8Array(chunk)
        const keyBefore = new Uint8Array(key as Uint8Array)

        const sealed = await backend.seal(key, NONCE, chunk, AAD)

        expect(fake.sealJobs()).toBe(1)
        expect(fake.posts[0].length).toBe(100 * 1024)
        expect(fake.posts[0].bufferBytes).toBe(fake.posts[0].length)
        expect(new Uint8Array(chunk)).toEqual(original)
        expect(key).toEqual(keyBefore)
        expect(allZero(fake.sentKey[0])).toBe(true)
        expect(allZero(fake.sentData[0])).toBe(true)
        expect(sealed).toEqual(await nobleAead().seal(keyBefore, NONCE, original, AAD))
    })
})

/** A view whose copy fails the way an exhausted allocation does; its length still reads as the real one. */
function copyFails(real: Uint8Array): Uint8Array {
    return new Proxy(real, {
        get(target, prop) {
            if (prop === Symbol.iterator) {
                throw new RangeError('Array buffer allocation failed')
            }
            const value = Reflect.get(target, prop)
            return typeof value === 'function' ? value.bind(target) : value
        },
    })
}

/** Runs `call` synchronously and returns every `Uint8Array` constructed meanwhile, so a copy the client made and dropped can be inspected. */
function recordingCopies<T>(call: () => T): { result: T, created: Uint8Array[] } {
    const created: Uint8Array[] = []
    const Original = globalThis.Uint8Array
    class Recording extends Original {
        constructor(...args: ConstructorParameters<typeof Uint8Array>) {
            super(...args)
            created.push(this)
        }
    }
    ;(globalThis as { Uint8Array: unknown }).Uint8Array = Recording
    try {
        return { result: call(), created }
    } finally {
        ;(globalThis as { Uint8Array: unknown }).Uint8Array = Original
    }
}

describe('a copy that fails (T3b)', () => {
    test('a failing data copy rejects with its error, leaves no key copy holding the key and spawns no worker', async () => {
        vi.useFakeTimers()
        const { fake, client } = setup()
        const key = new Uint8Array(KEY)
        const { result, created } = recordingCopies(() => client.seal(key, NONCE, copyFails(new Uint8Array(PLAIN)), AAD))

        await expect(result).rejects.toBeInstanceOf(RangeError)

        const keyCopies = created.filter((bytes) => bytes.byteLength === KEY.length && Buffer.from(bytes).equals(Buffer.from(KEY)))
        expect(keyCopies).toEqual([])
        expect(fake.spawnAttempts()).toBe(0)
        expect(fake.spawns()).toBe(0)
        expect(vi.getTimerCount()).toBe(0)
        expect(key).toEqual(KEY)
    })

    test('a failing key copy on a seal wipes the plaintext copy already made and spawns no worker', async () => {
        vi.useFakeTimers()
        const { fake, client } = setup()
        const { result, created } = recordingCopies(() => client.seal(copyFails(new Uint8Array(KEY)), NONCE, PLAIN, AAD))

        await expect(result).rejects.toBeInstanceOf(RangeError)

        const dataCopies = created.filter((bytes) => bytes.byteLength === PLAIN.length && bytes !== PLAIN)
        expect(dataCopies.every(allZero)).toBe(true)
        expect(fake.spawnAttempts()).toBe(0)
        expect(vi.getTimerCount()).toBe(0)
    })

    test.each(['seal', 'open'] as const)('a worker that cannot be spawned after the copies were made leaves no key or plaintext copy on %s', async (op) => {
        vi.useFakeTimers()
        const { client } = setup({ throwOnSpawn: true })
        const key = new Uint8Array(KEY)
        const data = new Uint8Array(PLAIN)
        const { result, created } = recordingCopies(() => op === 'seal'
            ? client.seal(key, NONCE, data, AAD)
            : client.open(key, NONCE, data, AAD))

        await result

        const keyCopies = created.filter((bytes) => bytes.byteLength === KEY.length && bytes !== key)
        expect(keyCopies.filter((bytes) => Buffer.from(bytes).equals(Buffer.from(KEY)))).toEqual([])
        const dataCopies = created.filter((bytes) => bytes.byteLength === PLAIN.length && bytes !== data)
        expect(dataCopies.length).toBeGreaterThan(0)
        if (op === 'seal') {
            expect(dataCopies.every(allZero)).toBe(true)
        }
        expect(key).toEqual(KEY)
        expect(data).toEqual(PLAIN)
    })
})

describe('worker failures (T4a)', () => {
    type Row = { name: string, op: 'seal' | 'open', fake: FakeAeadOptions, spawned: boolean, reached: boolean }
    const failures: Array<[string, FakeAeadFailure]> = [
        ['error', 'error'],
        ['messageerror', 'messageerror'],
        ['errorReply', 'errorReply'],
        ['malformed id', { malformed: 'id' }],
        ['malformed out', { malformed: 'out' }],
        ['malformed length', { malformed: 'length' }],
    ]
    const rows: Row[] = []
    for (const op of ['seal', 'open'] as const) {
        for (const [name, failure] of failures) {
            rows.push({ name: `${name} on ${op}`, op, fake: { failure }, spawned: true, reached: true })
        }
        rows.push({ name: `throwOnSpawn on ${op}`, op, fake: { throwOnSpawn: true }, spawned: false, reached: false })
        rows.push({ name: `postThrowsAt on ${op}`, op, fake: { postThrowsAt: 1 }, spawned: true, reached: false })
    }
    rows.push({ name: 'authOnSeal on seal', op: 'seal', fake: { failure: 'authOnSeal' }, spawned: true, reached: true })

    test.each(rows)('$name gives the inline bytes, terminates before the redo and sends later jobs inline', async ({ op, fake: fakeOptions, spawned, reached }) => {
        const { fake, backend, terminationsAtInline } = setup(fakeOptions)
        const key = await backend.importKey(KEY)
        const sealed = await sealedPlain()
        const run = () => op === 'seal' ? backend.seal(key, NONCE, PLAIN, AAD) : backend.open(key, NONCE, sealed, AAD)
        const expected = op === 'seal' ? sealed : PLAIN

        const first = await run()
        expect(first).toEqual(expected)
        // Read after job 1: the redo of job 1 saw the worker already terminated (or never spawned).
        expect(terminationsAtInline).toEqual([spawned ? 1 : 0])
        expect(fake.sealJobs() + fake.openJobs() > 0).toBe(reached)

        const second = await run()
        expect(second).toEqual(expected)
        expect(fake.spawns()).toBe(spawned ? 1 : 0)
        expect(fake.spawnAttempts()).toBe(1)
        expect(fake.terminations()).toBe(spawned ? 1 : 0)
        if (fakeOptions.postThrowsAt !== undefined) {
            expect(fake.sentKey).toHaveLength(1)
            expect(allZero(fake.sentKey[0])).toBe(true)
            expect(fake.sentKey[0].length).toBe(32)
            if (op === 'seal') {
                expect(allZero(fake.sentData[0])).toBe(true)
                expect(fake.sentData[0].length).toBe(PLAIN.length)
            }
        }
    })
})

describe('timeouts and timers (T4b)', () => {
    test('a silent worker is cut off at timeoutMs, not before, and the answer is the inline one', async () => {
        vi.useFakeTimers()
        const { backend } = setup({ failure: 'silent' }, { timeoutMs: 5000 })
        const key = await backend.importKey(KEY)
        let settled = false
        const job = backend.open(key, NONCE, await sealedPlain(), AAD).then((result) => {
            settled = true
            return result
        })

        await vi.advanceTimersByTimeAsync(4999)
        expect(settled).toBe(false)
        await vi.advanceTimersByTimeAsync(1)
        await vi.advanceTimersByTimeAsync(0)
        expect(settled).toBe(true)
        expect(await job).toEqual(PLAIN)
        expect(vi.getTimerCount()).toBe(0)
    })

    test('an error reply leaves no timer behind', async () => {
        vi.useFakeTimers()
        const { fake, backend } = setup({ failure: 'errorReply' })
        const key = await backend.importKey(KEY)

        const result = await drive(backend.open(key, NONCE, await sealedPlain(), AAD))

        expect(fake.openJobs()).toBe(1)
        expect(result).toEqual(PLAIN)
        expect(fake.terminations()).toBe(1)
        expect(vi.getTimerCount()).toBe(0)
    })
})

describe('a latch answers every pending job (C1)', () => {
    test.each(['errorReply', 'falseAuth'] as const)('%s on job 1 answers a second pending job inline and leaves no timer', async (failure) => {
        vi.useFakeTimers()
        const { fake, backend } = setup({ policy: 'hold', failure })
        const key = await backend.importKey(KEY)
        const sealed = await sealedPlain()
        const settled = [false, false]
        const first = backend.open(key, NONCE, sealed, AAD).then((result) => {
            settled[0] = true
            return result
        })
        const second = backend.open(key, NONCE, sealed, AAD).then((result) => {
            settled[1] = true
            return result
        })
        await vi.advanceTimersByTimeAsync(0)
        expect(fake.openJobs()).toBe(2)

        fake.deliver()
        await vi.advanceTimersByTimeAsync(0)
        await vi.advanceTimersByTimeAsync(0)

        expect(settled).toEqual([true, true])
        expect(await first).toEqual(PLAIN)
        expect(await second).toEqual(PLAIN)
        expect(fake.terminations()).toBe(1)
        expect(vi.getTimerCount()).toBe(0)
    })
})

describe('a disproved auth verdict (T5)', () => {
    test('a false auth reply is overruled by the page, latches the client and sends later jobs inline', async () => {
        const { fake, backend, terminationsAtInline } = setup({ failure: 'falseAuth' })
        const key = await backend.importKey(KEY)
        const sealed = await sealedPlain()

        const first = await backend.open(key, NONCE, sealed, AAD)

        expect(fake.openJobs()).toBe(1)
        expect(first).toEqual(PLAIN)
        // Read after job 1: the confirm runs before the latch.
        expect(terminationsAtInline).toEqual([0])
        expect(fake.terminations()).toBe(1)

        expect(await backend.open(key, NONCE, sealed, AAD)).toEqual(PLAIN)
        expect(fake.spawns()).toBe(1)
        expect(fake.openJobs()).toBe(1)
    })

    test('a true auth failure is confirmed by the page, gives null and does not latch', async () => {
        const { fake, backend, terminationsAtInline } = setup()
        const key = await backend.importKey(KEY)
        const tampered = new Uint8Array(await sealedPlain())
        tampered[5] ^= 0x40

        expect(await backend.open(key, NONCE, tampered, AAD)).toBeNull()

        expect(fake.openJobs()).toBe(1)
        expect(terminationsAtInline).toEqual([0])
        expect(fake.terminations()).toBe(0)
    })
})

describe('a reply the client cannot match (T6)', () => {
    test('an unknown-id reply is zeroed, latches the client and the job is redone inline', async () => {
        const { fake, backend } = setup({ failure: { malformed: 'id' } })
        const key = await backend.importKey(KEY)

        const result = await backend.open(key, NONCE, await sealedPlain(), AAD)

        expect(fake.openJobs()).toBe(1)
        expect(result).toEqual(PLAIN)
        expect(fake.deliveredOut).toHaveLength(1)
        expect(fake.deliveredOut[0].length).toBe(PLAIN.length)
        expect(allZero(fake.deliveredOut[0])).toBe(true)
        expect(fake.terminations()).toBe(1)
    })
})

describe('which jobs go to the worker (T7)', () => {
    test('small jobs, short keys and the key wrap stay on the calling thread, and the default threshold is 64 KiB', async () => {
        const { fake, backend } = setup({}, { minBytes: undefined })
        const key = await backend.importKey(KEY)
        const short = new Uint8Array(seededBytes(16, 3))

        const wrapped = await backend.seal(key, NONCE, new Uint8Array(seededBytes(32, 4)), AAD)
        expect(wrapped).toHaveLength(48)
        expect(await backend.open(key, NONCE, wrapped, AAD)).toEqual(new Uint8Array(seededBytes(32, 4)))
        const almost = new Uint8Array(seededBytes(65_535, 5))
        expect(await backend.seal(key, NONCE, almost, AAD)).toEqual(await nobleAead().seal(KEY, NONCE, almost, AAD))
        const large = new Uint8Array(seededBytes(70_000, 6))
        const shortKeyed = await backend.seal(await backend.importKey(short), NONCE, large, AAD)
        expect(shortKeyed).toEqual(await nobleAead().seal(short, NONCE, large, AAD))
        expect(fake.spawnAttempts()).toBe(0)

        const exact = new Uint8Array(seededBytes(65_536, 7))
        expect(await backend.seal(key, NONCE, exact, AAD)).toEqual(await nobleAead().seal(KEY, NONCE, exact, AAD))
        expect(fake.spawnAttempts()).toBe(1)
        expect(fake.sealJobs()).toBe(1)
    })
})

describe('the idle end (T8)', () => {
    test('a worker with no job for idleMs is terminated with no timer left, and the next job respawns', async () => {
        vi.useFakeTimers()
        const { fake, backend } = setup({}, { idleMs: 5000 })
        const key = await backend.importKey(KEY)

        await drive(backend.seal(key, NONCE, PLAIN, AAD))
        expect(fake.sealJobs()).toBe(1)
        await vi.advanceTimersByTimeAsync(4999)
        expect(fake.terminations()).toBe(0)
        await vi.advanceTimersByTimeAsync(1)
        expect(fake.terminations()).toBe(1)
        expect(vi.getTimerCount()).toBe(0)

        expect(await drive(backend.seal(key, NONCE, PLAIN, AAD))).toEqual(await sealedPlain())
        expect(fake.spawns()).toBe(2)
        expect(fake.sealJobs()).toBe(2)
    })
})

describe('no worker (T9)', () => {
    test('without a Worker global the backend seals and opens inline with the noble bytes', async () => {
        const restore = withoutWorker()
        cleanups.push(restore)
        const client = createAeadWorkerClient({ minBytes: MIN })
        cleanups.push(() => client.close())
        const backend = nobleWorkerAead(client)
        const key = await backend.importKey(KEY)

        const sealed = await backend.seal(key, NONCE, PLAIN, AAD)

        expect(backend.name).toBe('noble')
        expect(sealed).toEqual(await sealedPlain())
        expect(await backend.open(key, NONCE, sealed, AAD)).toEqual(PLAIN)
        expect(client.stats().worker).toBe(0)
    })

    test('the sealed default is WebCrypto where the page has crypto.subtle and the noble backend where it has not', () => {
        expect(selectSealedAead({}).name).toBe('noble')
        expect(selectSealedAead({ crypto: {} }).name).toBe('noble')
        expect(selectSealedAead({ crypto: { subtle: globalThis.crypto.subtle } }).name).toBe('webcrypto')
    })

    test('a WebCrypto key is refused with the noble backend\'s own error', async () => {
        const { backend } = setup()
        await expect(backend.seal({} as CryptoKey, NONCE, PLAIN, AAD)).rejects.toThrow('a WebCrypto key was given to the noble backend')
    })
})
