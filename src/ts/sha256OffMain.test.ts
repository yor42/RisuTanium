// @vitest-environment node
import { createHash } from 'node:crypto'
import { afterEach, describe, expect, test, vi } from 'vitest'

// `sha256Hex` on a page without crypto.subtle must hash a buffer of 64 KiB and more in the worker, not on the page.
// Every test resets the module graph and imports `./assetHash` afresh, so the page-wide client starts unspawned and
// the `Sha256` it spies on is the class that graph's hashing uses. The stub Worker answers each job with node:crypto
// and records what the page spawned and posted; it imports no module of the change under test.

const spawnUrls: string[] = []
const posted: { length: number, bufferBytes: number }[] = []

type MessageHandler = (event: { data: unknown }) => void

class StubWorker {
    onmessage: MessageHandler | null = null
    onerror: ((event: unknown) => void) | null = null
    onmessageerror: ((event: unknown) => void) | null = null

    constructor(url: string | URL) {
        spawnUrls.push(String(url))
    }

    postMessage(message: unknown, transferOrOptions?: Transferable[] | { transfer?: Transferable[] }): void {
        const transfer = Array.isArray(transferOrOptions) ? transferOrOptions : transferOrOptions?.transfer
        // The structured clone a real post makes; a transferred buffer is detached on the page.
        const job = structuredClone(message, { transfer }) as { id: number, bytes: Uint8Array }
        posted.push({ length: job.bytes.length, bufferBytes: job.bytes.buffer.byteLength })
        const hex = createHash('sha256').update(job.bytes).digest('hex')
        const delivered = structuredClone({ id: job.id, hex })
        setTimeout(() => this.onmessage?.({ data: delivered }), 0)
    }

    terminate(): void {
        this.onmessage = null
    }
}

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

function withoutSubtle(): void {
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) })
}

async function freshAssetHash(): Promise<typeof import('./assetHash')> {
    vi.resetModules()
    return await import('./assetHash')
}

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    spawnUrls.length = 0
    posted.length = 0
})

describe('sha256Hex on a page without crypto.subtle', () => {
    test('regression reproducer: a 1 MiB buffer is hashed by one worker, not by the page core', async () => {
        withoutSubtle()
        vi.stubGlobal('Worker', StubWorker)
        const { sha256Hex, Sha256 } = await freshAssetHash()
        const pageUpdate = vi.spyOn(Sha256.prototype, 'update')
        const bytes = randomBytes(1024 * 1024, 41)

        const hex = await sha256Hex(bytes)

        expect(hex).toBe(reference(bytes))
        expect(spawnUrls).toHaveLength(1)
        expect(spawnUrls[0].split(/[?#]/)[0].endsWith('/sha256Worker.ts')).toBe(true)
        expect(posted).toEqual([{ length: bytes.length, bufferBytes: bytes.length }])
        expect(pageUpdate).not.toHaveBeenCalled()
    })

    test('new behaviour: the caller\'s buffer, subarray view and Buffer view keep their length and bytes, and each post carries exactly its bytes', async () => {
        withoutSubtle()
        vi.stubGlobal('Worker', StubWorker)
        const { sha256Hex } = await freshAssetHash()
        const whole = randomBytes(100_000, 42)
        const backing = randomBytes(300_000, 43)
        const view = backing.subarray(1000, 71_000)
        const node = Buffer.from(randomBytes(80_000, 44))
        const before = [whole.slice(), view.slice(), node.slice()]

        expect(await sha256Hex(whole)).toBe(reference(before[0]))
        expect(await sha256Hex(view)).toBe(reference(before[1]))
        expect(await sha256Hex(node)).toBe(reference(before[2]))

        expect(posted).toEqual([
            { length: 100_000, bufferBytes: 100_000 },
            { length: 70_000, bufferBytes: 70_000 },
            { length: 80_000, bufferBytes: 80_000 },
        ])
        expect(whole.length).toBe(100_000)
        expect(view.length).toBe(70_000)
        expect(backing.length).toBe(300_000)
        expect(node.length).toBe(80_000)
        expect(Buffer.from(whole).equals(Buffer.from(before[0]))).toBe(true)
        expect(Buffer.from(view).equals(Buffer.from(before[1]))).toBe(true)
        expect(Buffer.from(node).equals(Buffer.from(before[2]))).toBe(true)
    })

    test.each([64 * 1024, 8 * 1024 * 1024])(
        'guard (passes before and after): with crypto.subtle a buffer of %i bytes never spawns a worker or posts',
        async (length) => {
            vi.stubGlobal('Worker', StubWorker)
            const { sha256Hex } = await freshAssetHash()
            const bytes = randomBytes(length, 45)

            expect(await sha256Hex(bytes)).toBe(reference(bytes))
            expect(spawnUrls).toHaveLength(0)
            expect(posted).toHaveLength(0)
        },
    )
})
