// @vitest-environment node
import { gcm } from '@noble/ciphers/aes.js'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { rangeSourceFrom, type RangeSource } from 'src/ts/drive/rtb/rangeSource'
import { nobleAead } from 'src/ts/drive/rtb/sealed/aead'
import { openSealedRtb } from 'src/ts/drive/rtb/sealed/decryptingSource'
import { deriveKek } from 'src/ts/drive/rtb/sealed/kdf'
import { prepareSeal } from 'src/ts/drive/rtb/sealed/sealWriter'
import { passwordOnce, seededBytes, sequenceRandom } from './sealedReference'

// A page without crypto.subtle runs noble AES-GCM; this file is the only one that uses the sealed defaults, so the
// page-wide AEAD client starts unspawned. The stub Worker answers each job with noble itself and records what the
// page spawned and posted.

const PASSWORD = 'pässwörd 한글 1'
const CHUNK = 65_536
const PLAINTEXT_LENGTH = 200 * 1024

interface PostedJob {
    op: string
    dataLength: number
    bufferBytes: number
}

const spawnUrls: string[] = []
const posted: PostedJob[] = []

type MessageHandler = (event: { data: unknown }) => void

class StubWorker {
    onmessage: MessageHandler | null = null
    onerror: ((event: unknown) => void) | null = null
    onmessageerror: ((event: unknown) => void) | null = null
    private readonly listeners = new Map<string, Set<MessageHandler>>()

    constructor(url: string | URL) {
        spawnUrls.push(String(url))
    }

    addEventListener(type: string, handler: MessageHandler): void {
        const set = this.listeners.get(type) ?? new Set<MessageHandler>()
        set.add(handler)
        this.listeners.set(type, set)
    }

    removeEventListener(type: string, handler: MessageHandler): void {
        this.listeners.get(type)?.delete(handler)
    }

    postMessage(message: unknown, transferOrOptions?: Transferable[] | { transfer?: Transferable[] }): void {
        const transfer = Array.isArray(transferOrOptions) ? transferOrOptions : transferOrOptions?.transfer
        // The structured clone a real post makes; a transferred buffer is detached on the page.
        const job = structuredClone(message, { transfer }) as { id: number, op: string, key: Uint8Array, nonce: Uint8Array, data: Uint8Array, aad: Uint8Array }
        posted.push({ op: job.op, dataLength: job.data.length, bufferBytes: job.data.buffer.byteLength })
        let reply: { id: number, out: Uint8Array } | { id: number, auth: true }
        try {
            const cipher = gcm(job.key, job.nonce, job.aad)
            reply = { id: job.id, out: job.op === 'seal' ? cipher.encrypt(job.data) : cipher.decrypt(job.data) }
        } catch {
            reply = { id: job.id, auth: true }
        }
        const transferBack = 'out' in reply ? [reply.out.buffer as ArrayBuffer] : []
        const delivered = structuredClone(reply, { transfer: transferBack })
        setTimeout(() => {
            const event = { data: delivered }
            this.onmessage?.(event)
            for (const handler of this.listeners.get('message') ?? []) {
                handler(event)
            }
        }, 0)
    }

    terminate(): void {
        this.onmessage = null
        this.listeners.clear()
    }
}

function outerOf(bytes: Uint8Array): RangeSource {
    return rangeSourceFrom({ size: bytes.length, read: async (start, end) => bytes.slice(start, end) })
}

function randoms(): (length: number) => Uint8Array {
    return sequenceRandom([seededBytes(32, 1), seededBytes(16, 2), seededBytes(12, 3), seededBytes(16, 4)])
}

async function sealWith(aead: ReturnType<typeof nobleAead> | undefined, plaintext: Uint8Array): Promise<Buffer> {
    const seal = await prepareSeal(PASSWORD, { m: 8, t: 1, chunkSize: CHUNK }, { random: randoms(), kdf: deriveKek, ...(aead ? { aead } : {}) })
    const parts: Uint8Array[] = []
    const sink = seal.sink((chunk) => {
        parts.push(chunk.slice())
    })
    await sink.write(plaintext)
    await sink.finish()
    return Buffer.concat(parts)
}

describe('sealed AEAD on a page without crypto.subtle', () => {
    const originalWorker = Object.getOwnPropertyDescriptor(globalThis, 'Worker')
    const subtle = Object.getOwnPropertyDescriptor(globalThis.crypto, 'subtle')

    beforeEach(() => {
        spawnUrls.length = 0
        posted.length = 0
        Object.defineProperty(globalThis.crypto, 'subtle', { configurable: true, value: undefined })
        Object.defineProperty(globalThis, 'Worker', { configurable: true, writable: true, value: StubWorker })
    })

    afterEach(() => {
        if (subtle) {
            Object.defineProperty(globalThis.crypto, 'subtle', subtle)
        } else {
            delete (globalThis.crypto as { subtle?: SubtleCrypto }).subtle
        }
        if (originalWorker) {
            Object.defineProperty(globalThis, 'Worker', originalWorker)
        } else {
            delete (globalThis as { Worker?: unknown }).Worker
        }
    })

    test('the default seal and open run on one AEAD worker over exact copies, and the bytes are noble\'s', async () => {
        const plaintext = seededBytes(PLAINTEXT_LENGTH, 7)
        const file = await sealWith(undefined, plaintext)

        const opened = await openSealedRtb(outerOf(file), { askPassword: passwordOnce(PASSWORD), kdf: deriveKek })
        if (opened.kind !== 'open') {
            throw new Error(`did not open: ${opened.class} ${opened.detail}`)
        }
        const read = Buffer.from(await opened.source.read(0, opened.source.size))

        expect(spawnUrls).toHaveLength(1)
        expect(spawnUrls[0].endsWith('/aeadWorker.ts')).toBe(true)
        expect(posted.filter((job) => job.op === 'seal')).toHaveLength(3)
        expect(posted.filter((job) => job.op === 'open').length).toBeGreaterThanOrEqual(1)
        for (const job of posted) {
            expect(job.bufferBytes).toBe(job.dataLength)
        }
        expect(read.equals(plaintext)).toBe(true)
        expect(file.equals(await sealWith(nobleAead(), plaintext))).toBe(true)
    })
})
