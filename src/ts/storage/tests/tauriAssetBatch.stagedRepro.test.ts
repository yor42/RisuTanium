/**
 * C-R1: a batch body of at least `BINARY_MIN_BYTES` (256 KiB; this case uses 3 MiB) on a probed, visible Android page goes to the native stage as one binary frame and is
 * committed by `stage_commit_assets_batch`; it is not sent as base64 text. The other staged-batch rules are in
 * `tauriAssetBatch.staged.test.ts`. This file imports only what existed before the staged route, so it runs against the
 * code without it.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { STAGE_HEADER_BYTES } from 'src/ts/android/stageFrame'
import { patterned, settle } from 'src/ts/storage/tests/androidStageFake'

const h = await vi.hoisted(async () => {
    const fs = (await import('src/ts/storage/tests/tauriFsFake')).createFakeTauriFs({ strict: true })
    const chunk = (await import('src/ts/storage/tests/tauriChunkFake')).createChunkedInvoke(fs)
    const stage = (await import('src/ts/storage/tests/androidStageFake')).createAndroidStageFake({ fs, chunk })
    return { fs, chunk, stage }
})

vi.mock('@tauri-apps/plugin-os', () => ({ type: () => 'android' }))
vi.mock('@tauri-apps/api/core', () => ({
    invoke: (command: string, args?: unknown) => h.stage.invoke(command, args),
}))

const WARM_KEY = 'blocks/gen/c/6161'
const MIB = 1024 * 1024
const BATCH_ENTRY_BYTES = 8 * MIB - 256 * 1024

type TransportModule = typeof import('src/ts/storage/tauriByteTransport')
type BatchModule = typeof import('src/ts/storage/tauriAssetBatch')

let transport: TransportModule
let batch: BatchModule
const originalPost = h.stage.host.postMessage

beforeEach(async () => {
    h.fs.reset()
    h.chunk.reset()
    h.stage.reset()
    h.stage.host.postMessage = originalPost
    vi.resetModules()
    h.stage.install()
    transport = await import('../tauriByteTransport')
    batch = await import('../tauriAssetBatch')
})

afterEach(() => {
    h.stage.host.postMessage = originalPost
    h.stage.assertWireOrder()
    h.stage.uninstall()
})

describe('C-R1 a staged asset batch', () => {
    test('a 3 MiB batch on a probed visible Android page is staged, not sent as base64', async () => {
        // A 16-byte streamed write kicks the probe; its answer turns the stage on.
        const warm = transport.createChunkedWriter(WARM_KEY, { durable: false })
        await warm.write(patterned(16))
        await warm.finish()
        await settle()
        expect(h.stage.posted.filter((message) => message.probe).map((message) => message.status)).toEqual([-3])

        const entries = [0, 1, 2].map((i) => ({ key: `assets/c-r1-${i}`, data: patterned(MIB) }))
        const framesBefore = h.stage.frames().length
        const postedBuffers: ArrayBuffer[] = []
        h.stage.host.postMessage = (message: string | ArrayBuffer): void => {
            if (typeof message !== 'string') {
                postedBuffers.push(message)
            }
            originalPost(message)
        }
        const results = await batch.writeAssetBatchB64(entries, BATCH_ENTRY_BYTES)

        const base64Invokes = h.stage.callsOf('put_assets_batch_b64').length
        expect(base64Invokes, `expected 0 put_assets_batch_b64 invokes, got ${base64Invokes}`).toBe(0)
        expect(h.stage.frames().length - framesBefore).toBe(1)
        expect(h.stage.callsOf('stage_commit_assets_batch')).toHaveLength(1)
        expect(results).toEqual([{ k: 'ok' }, { k: 'ok' }, { k: 'ok' }])
        // The frame carries the same bytes the base64 route would send.
        expect(postedBuffers).toHaveLength(1)
        expect(new Uint8Array(postedBuffers[0]).subarray(STAGE_HEADER_BYTES)).toEqual(batch.encodePutFrames(entries))
    })
})
