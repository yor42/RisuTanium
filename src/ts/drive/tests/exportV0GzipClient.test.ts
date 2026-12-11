import { createHash } from 'node:crypto'
import { gunzipSync } from 'fflate'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { handleV0GzipRequest } from '../exportV0GzipWorker'
import { startV0Gzip, v0GzipTimeoutMs } from '../exportV0GzipClient'
import { assembleRisuSaveV0, planRisuSaveV0, v0GzipInputs, writeRisuSaveV0 } from '../../storage/risuSaveV0'

/**
 * The V0 compat export entry must be the same bytes on every route (worker, main-thread fallback, `writeRisuSaveV0`):
 * the `.bin` travels to upstream's reader, so block order, framing and gzip parameters are the contract. The pinned
 * digest was taken from the main-thread writer before the worker route existed; a changed compression level or block
 * order changes it.
 */

const filler = 'The quick brown fox jumps over the lazy dog. '.repeat(400)
const DB = {
    botPresets: [{ name: 'p', text: filler }],
    modules: [{ id: 'm', text: filler }],
    characters: [{ chaId: 'c1', name: 'A', text: filler }, { chaId: 'c2', name: 'B', text: filler + 'x' }],
    plugins: [],
    other: { keep: true, text: filler },
}
const KV = { ns1: { a: filler }, ns2: { b: 2 } }
const EXPECTED_SHA256 = '063934682025f349af80242a890d703412b64d80ac05025f1172011f37aa6687'

function sha(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex')
}

interface Block { type: number, gzip: number, name: string, data: Uint8Array }
function parse(bytes: Uint8Array): Block[] {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const out: Block[] = []
    let at = 9
    while (at < bytes.length) {
        const nameLength = bytes[at + 2]
        const name = new TextDecoder().decode(bytes.subarray(at + 3, at + 3 + nameLength))
        const length = view.getUint32(at + 3 + nameLength, true)
        const start = at + 7 + nameLength
        out.push({ type: bytes[at], gzip: bytes[at + 1], name, data: bytes.subarray(start, start + length) })
        at = start + length
    }
    return out
}

class FakeWorker {
    static mode: 'ok' | 'error-reply' | 'malformed' | 'silent' | 'throw-ctor' | 'throw-post' = 'ok'
    static created = 0
    static terminated = 0
    onmessage: ((event: MessageEvent<unknown>) => void) | null = null
    onerror: (() => void) | null = null
    onmessageerror: (() => void) | null = null
    constructor() {
        if (FakeWorker.mode === 'throw-ctor') {
            throw new Error('no worker')
        }
        FakeWorker.created += 1
    }
    postMessage(message: unknown, transfer: ArrayBuffer[]) {
        if (FakeWorker.mode === 'throw-post') {
            throw new Error('post failed')
        }
        const cloned = structuredClone(message, { transfer })
        queueMicrotask(() => {
            if (FakeWorker.mode === 'silent') {
                return
            }
            const reply = FakeWorker.mode === 'malformed' ? { id: 1, pieces: [] } : FakeWorker.mode === 'error-reply' ? { id: 1, error: 'boom' } : handleV0GzipRequest(cloned)
            this.onmessage?.({ data: reply } as MessageEvent<unknown>)
        })
    }
    terminate() {
        FakeWorker.terminated += 1
    }
}

function install(mode: typeof FakeWorker.mode) {
    FakeWorker.mode = mode
    FakeWorker.created = 0
    FakeWorker.terminated = 0
    vi.stubGlobal('Worker', FakeWorker)
}

afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
})

describe('V0 gzip bytes', () => {
    test('the writer keeps the pinned bytes, block order and per-block gzip', () => {
        const bytes = writeRisuSaveV0(DB, KV)
        expect(sha(bytes)).toBe(EXPECTED_SHA256)
        const blocks = parse(bytes)
        expect(blocks.map((block) => block.name)).toEqual(['preset', 'modules', 'plugins', 'c1', 'c2', 'kv:ns1', 'kv:ns2', 'config', 'root'])
        expect(blocks.map((block) => block.gzip)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 0])
        expect(JSON.parse(new TextDecoder().decode(gunzipSync(blocks[3].data)))).toEqual(DB.characters[0])
    })

    test('the worker route gives the same bytes as the writer', async () => {
        install('ok')
        const job = startV0Gzip(planRisuSaveV0(DB, KV))
        const result = await job.result()
        expect(result.via).toBe('worker')
        expect(sha(result.data)).toBe(EXPECTED_SHA256)
        expect(FakeWorker.terminated).toBe(1)
        expect(job.pending()).toBe(false)
    })

    test.each(['error-reply', 'malformed', 'throw-ctor', 'throw-post'] as const)('worker failure %s falls back to identical bytes', async (mode) => {
        install(mode)
        const result = await startV0Gzip(planRisuSaveV0(DB, KV)).result()
        expect(result.via).toBe('main')
        expect(sha(result.data)).toBe(EXPECTED_SHA256)
    })

    test('no Worker, a disabled knob and a frozen page gzip on the calling thread', async () => {
        vi.stubGlobal('Worker', undefined)
        expect(await startV0Gzip(planRisuSaveV0(DB, KV)).result()).toMatchObject({ via: 'main', reason: 'no-worker' })
        install('ok')
        expect(await startV0Gzip(planRisuSaveV0(DB, KV), { disabled: true }).result()).toMatchObject({ via: 'main', reason: 'disabled' })
        const frozen = startV0Gzip(planRisuSaveV0(DB, KV), { freeze: { frozen: () => true, onChange: () => () => undefined } })
        expect(await frozen.result()).toMatchObject({ via: 'main', reason: 'hidden' })
        expect(FakeWorker.created).toBe(0)
    })

    test('a silent worker times out onto the main thread', async () => {
        vi.useFakeTimers()
        install('silent')
        const job = startV0Gzip(planRisuSaveV0(DB, KV), { timeoutMs: 50 })
        expect(job.pending()).toBe(true)
        await vi.advanceTimersByTimeAsync(60)
        const result = await job.result()
        expect(result).toMatchObject({ via: 'main', reason: 'timeout' })
        expect(sha(result.data)).toBe(EXPECTED_SHA256)
        expect(FakeWorker.terminated).toBe(1)
    })

    test('a page that freezes while the worker runs falls back', async () => {
        install('silent')
        let listener = () => undefined as void
        let frozen = false
        const job = startV0Gzip(planRisuSaveV0(DB, KV), { freeze: { frozen: () => frozen, onChange: (callback) => { listener = callback; return () => undefined } } })
        frozen = true
        listener()
        expect(sha((await job.result()).data)).toBe(EXPECTED_SHA256)
    })

    test('abort terminates the worker and rejects', async () => {
        install('silent')
        const job = startV0Gzip(planRisuSaveV0(DB, KV))
        job.abort()
        await expect(job.result()).rejects.toThrow('aborted')
        expect(FakeWorker.terminated).toBe(1)
    })

    test('the plan is a snapshot: changing the tree after planning changes nothing', async () => {
        install('ok')
        const tree = structuredClone(DB)
        const plan = planRisuSaveV0(tree, KV)
        tree.characters[0].name = 'changed'
        const result = await startV0Gzip(plan).result()
        expect(sha(result.data)).toBe(EXPECTED_SHA256)
    })

    test('assemble refuses a gzip count that does not match the plan', () => {
        const plan = planRisuSaveV0(DB, KV)
        expect(() => assembleRisuSaveV0(plan, [])).toThrow()
        expect(() => assembleRisuSaveV0(plan, [...v0GzipInputs(plan), new Uint8Array(1)])).toThrow()
    })

    test('the timeout grows with the raw size', () => {
        expect(v0GzipTimeoutMs(10 * 1024 * 1024)).toBeGreaterThan(v0GzipTimeoutMs(0))
    })
})
