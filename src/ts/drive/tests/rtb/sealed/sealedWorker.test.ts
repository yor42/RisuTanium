// @vitest-environment node
import { afterEach, describe, expect, test, vi } from 'vitest'
import { rangeSourceFrom, type RangeSource } from 'src/ts/drive/rtb/rangeSource'
import { nobleAead, type AeadBackend } from 'src/ts/drive/rtb/sealed/aead'
import { createAeadWorkerClient, nobleWorkerAead, type AeadWorkerClientOptions } from 'src/ts/drive/rtb/sealed/aeadClient'
import { openSealedRtb, type AskReason, type DecryptingRangeSource } from 'src/ts/drive/rtb/sealed/decryptingSource'
import { RtbSealedAuthError } from 'src/ts/drive/rtb/sealed/errors'
import { V1_HEADER_LEN } from 'src/ts/drive/rtb/sealed/format'
import { deriveKek } from 'src/ts/drive/rtb/sealed/kdf'
import { prepareSeal, type PreparedSeal } from 'src/ts/drive/rtb/sealed/sealWriter'
import { sealedVerdict } from 'src/ts/drive/rtbSealedOpen'
import { installFakeAeadWorker, type FakeAeadOptions } from '../../fakeAeadWorker'
import { passwordOnce, referenceOpen, referenceSeal, seededBytes, sequenceRandom } from './sealedReference'

// The sealed writer and reader over the real AEAD client and the fake worker. Every test builds its own client and ends
// it in afterEach, so no worker, timer or handler outlives a test. Chunks are 4 KiB and the client sends a job of 1 KiB
// or more to the worker, so every chunk is a worker job and the 48-byte key unwrap stays inline. Each positive-path
// test asserts a worker job count above zero before its byte or verdict assertions: a run that fell back to the page
// thread would otherwise pass them all.

vi.mock('src/ts/alert', () => ({ alertClear: vi.fn() }))
vi.mock('src/ts/passwordPrompt', () => ({ askPassword: vi.fn() }))

const PASSWORD = 'pässwörd 한글 1'
const CHUNK = 4096
const MIN = 1024
const PLAINTEXT_LENGTH = 3 * CHUNK + 100
const SEAL_PARAMS = { m: 8, t: 1, chunkSize: CHUNK }

const cleanups: Array<() => void> = []

afterEach(() => {
    for (const cleanup of cleanups.splice(0).reverse()) {
        cleanup()
    }
    vi.useRealTimers()
})

function setup(fakeOptions: FakeAeadOptions = {}, clientOptions: AeadWorkerClientOptions = {}) {
    const fake = installFakeAeadWorker(fakeOptions)
    const client = createAeadWorkerClient({ minBytes: MIN, ...clientOptions })
    cleanups.push(() => {
        client.close()
        fake.uninstall()
    })
    return { fake, client, backend: nobleWorkerAead(client) }
}

function randoms(): (length: number) => Uint8Array {
    return sequenceRandom([seededBytes(32, 1), seededBytes(16, 2), seededBytes(12, 3), seededBytes(16, 4)])
}

function outerOf(bytes: Uint8Array): RangeSource {
    return rangeSourceFrom({ size: bytes.length, read: async (start, end) => bytes.slice(start, end) })
}

async function sealFile(aead: AeadBackend, plaintext: Uint8Array): Promise<Buffer> {
    const seal = await prepareSeal(PASSWORD, SEAL_PARAMS, { random: randoms(), kdf: deriveKek, aead })
    const parts: Uint8Array[] = []
    const sink = seal.sink((chunk) => {
        parts.push(chunk.slice())
    })
    await sink.write(plaintext)
    await sink.finish()
    return Buffer.concat(parts)
}

async function openOrThrow(file: Uint8Array, aead: AeadBackend): Promise<DecryptingRangeSource> {
    const opened = await openSealedRtb(outerOf(file), { askPassword: passwordOnce(PASSWORD), kdf: deriveKek, aead })
    if (opened.kind !== 'open') {
        throw new Error(`did not open: ${opened.class} ${opened.detail}`)
    }
    return opened.source
}

async function readAll(source: DecryptingRangeSource): Promise<Buffer> {
    return Buffer.from(await source.read(0, source.size))
}

/** True for zeroed bytes; a detached array holds none (and refuses `every`), so it counts as wiped. */
function allZero(bytes: Uint8Array): boolean {
    return bytes.byteLength === 0 || bytes.every((byte) => byte === 0)
}

describe('export and restore over the AEAD worker are the same bytes as the reference (T10)', () => {
    test('the sealed file equals the inline-noble file and the Node reference opens it; the restore reads the plaintext back', async () => {
        const { fake, backend } = setup()
        const plaintext = seededBytes(PLAINTEXT_LENGTH, 7)

        const file = await sealFile(backend, plaintext)
        expect(fake.sealJobs()).toBeGreaterThan(0)
        expect(file.equals(await sealFile(nobleAead(), plaintext))).toBe(true)
        expect(referenceOpen(file, PASSWORD).equals(plaintext)).toBe(true)

        const source = await openOrThrow(file, backend)
        const read = await readAll(source)
        expect(fake.openJobs()).toBeGreaterThan(0)
        expect(read.equals(plaintext)).toBe(true)
    })

    test('a file the Node reference sealed is restored through the worker', async () => {
        const { fake, backend } = setup()
        const plaintext = seededBytes(PLAINTEXT_LENGTH, 8)
        const reference = referenceSeal({
            password: PASSWORD,
            salt: seededBytes(16, 40),
            m: 8,
            t: 1,
            p: 1,
            master: seededBytes(32, 41),
            wrapNonce: seededBytes(12, 42),
            fileId: seededBytes(16, 43),
            C: CHUNK,
            plaintext,
        }).file

        const read = await readAll(await openOrThrow(reference, backend))

        expect(fake.openJobs()).toBeGreaterThan(0)
        expect(read.equals(plaintext)).toBe(true)
    })
})

describe('a restore over the AEAD worker keeps the sealed reader\'s verdicts (T11)', () => {
    const plaintext = seededBytes(PLAINTEXT_LENGTH, 9)

    test('a worker that answers with an error from the first job still gives correct reads', async () => {
        const { fake, backend } = setup({ failure: 'errorReply' })
        const file = await sealFile(nobleAead(), plaintext)
        const source = await openOrThrow(file, backend)

        const head = Buffer.from(await source.read(0, 10))

        expect(fake.openJobs()).toBe(1)
        expect(fake.terminations()).toBe(1)
        expect(head.equals(plaintext.subarray(0, 10))).toBe(true)
        expect((await readAll(source)).equals(plaintext)).toBe(true)
    })

    test('a wrong password asks again, and the key unwrap made no worker job', async () => {
        const { fake, backend } = setup()
        const file = await sealFile(nobleAead(), plaintext)
        const reasons: AskReason[] = []
        const answers = ['not the password', null]

        const opened = await openSealedRtb(outerOf(file), {
            askPassword: async (reason) => {
                reasons.push(reason)
                return answers.shift() ?? null
            },
            kdf: deriveKek,
            aead: backend,
        })

        expect(reasons).toEqual(['first', 'wrong'])
        expect(opened).toMatchObject({ kind: 'ended', class: 'canceled' })
        expect(fake.openJobs()).toBe(0)
        expect(fake.spawnAttempts()).toBe(0)
    })

    test('a flipped byte in chunk 1 is an authentication failure and a damaged verdict, and the worker is not latched', async () => {
        const { fake, backend } = setup()
        const file = Buffer.from(await sealFile(nobleAead(), plaintext))
        file[V1_HEADER_LEN + (CHUNK + 16) + 5] ^= 1
        const source = await openOrThrow(file, backend)

        const error = await source.read(CHUNK, 10).then(() => null, (thrown: unknown) => thrown)

        expect(fake.openJobs()).toBeGreaterThan(0)
        expect(error).toBeInstanceOf(RtbSealedAuthError)
        expect(source.authFailure?.chunk).toBe(1)
        const read = { kind: 'could-not-read' as const, message: 'sealed chunk 1 failed authentication' }
        expect(sealedVerdict({ kind: 'open', source, sealed: source }, read)).toMatchObject({ kind: 'damaged' })
        expect(fake.terminations()).toBe(0)
    })

    test('a worker that falsely reports an authentication failure on every job does not make an intact file damaged', async () => {
        const { fake, backend } = setup({ failure: 'falseAuth' })
        const file = await sealFile(nobleAead(), plaintext)
        const source = await openOrThrow(file, backend)

        const read = await readAll(source)

        expect(fake.openJobs()).toBeGreaterThan(0)
        expect(read.equals(plaintext)).toBe(true)
        expect(source.authFailure).toBeNull()
        expect(fake.terminations()).toBe(1)
    })
})

describe('an abandon or a refusal while a seal is in the worker (T12)', () => {
    type Handle = {
        fake: ReturnType<typeof setup>['fake']
        seal: PreparedSeal
        sink: ReturnType<PreparedSeal['sink']>
        parts: Uint8Array[]
        write: Promise<void>
        keys: Uint8Array[]
        timeoutMs: number
    }

    /** Starts a write of one byte more than a chunk, which leaves the first chunk's seal pending in the worker. */
    async function startPending(fakeOptions: FakeAeadOptions, timeoutMs = 60_000): Promise<Handle> {
        const { fake, backend } = setup(fakeOptions, { timeoutMs })
        const keys: Uint8Array[] = []
        const recording: AeadBackend = {
            ...backend,
            importKey: async (raw) => {
                const key = await backend.importKey(raw)
                keys.push(key as Uint8Array)
                return key
            },
        }
        const seal = await prepareSeal(PASSWORD, SEAL_PARAMS, { random: randoms(), kdf: deriveKek, aead: recording })
        const parts: Uint8Array[] = []
        const sink = seal.sink((chunk) => {
            parts.push(chunk.slice())
        })
        const write = sink.write(seededBytes(CHUNK + 1, 11))
        write.catch(() => undefined)
        expect(await fake.whenPending()).toBe(true)
        expect(fake.pendingCount()).toBe(1)
        expect(fake.sealJobs()).toBe(1)
        return { fake, seal, sink, parts, write, keys, timeoutMs }
    }

    function expectWiped(handle: Handle): void {
        expect(handle.parts).toHaveLength(1)
        expect(handle.parts[0]).toHaveLength(V1_HEADER_LEN)
        expect(allZero(handle.fake.sentKey[0])).toBe(true)
        expect(allZero(handle.fake.sentData[0])).toBe(true)
        expect(allZero(handle.keys[handle.keys.length - 1])).toBe(true)
    }

    test('abandon, then the reply: the write rejects, the target saw the header only, and every key and data copy is zero', async () => {
        const handle = await startPending({ policy: 'hold' })

        handle.seal.abandon()
        handle.fake.deliver()

        await expect(handle.write).rejects.toThrow('abandoned')
        expectWiped(handle)
    })

    test('an overlapping write is refused and wipes: the pending write rejects and the target saw the header only', async () => {
        const handle = await startPending({ policy: 'hold' })

        await expect(handle.sink.write(seededBytes(8, 12))).rejects.toThrow('overlapping')
        handle.fake.deliver()

        await expect(handle.write).rejects.toThrow()
        expectWiped(handle)
    })

    test('a worker that never answers: the abandon stands and the timeout redo reaches no target', async () => {
        vi.useFakeTimers()
        const handle = await startPending({ failure: 'silent' }, 5000)

        handle.seal.abandon()
        await vi.advanceTimersByTimeAsync(handle.timeoutMs)

        await expect(handle.write).rejects.toThrow('abandoned')
        expect(handle.fake.terminations()).toBe(1)
        expectWiped(handle)
    })
})
