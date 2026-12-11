/**
 * B-R1 (#1709): an Android write of 4 MiB on a probed, visible page goes through the binary stage: it posts frames,
 * invokes `stage_commit_chunk` and sends no `write_chunk`.
 *
 * Regression reproducer, designed and not demonstrated here: against the pre-S2b base the writer sends the 4 MiB as one
 * `write_chunk`, so the count below is 1. The transport module is imported only after the fake host is on the global
 * object, and nothing in this file imports the S2b modules statically: neither this file nor the fake names a symbol
 * that the base does not export, so a run against the base exercises the old writer and fails on the count, not on an
 * import. Mocked commands prove the page's wire, not the native bridge.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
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
const KEY = 'blocks/gen/c/6162'
const FOUR_MIB = 4 * 1024 * 1024

type TransportModule = typeof import('src/ts/storage/tauriByteTransport')

let transport: TransportModule

beforeEach(async () => {
    h.fs.reset()
    h.chunk.reset()
    h.stage.reset()
    vi.resetModules()
    h.stage.install()
    transport = await import('../tauriByteTransport')
})

afterEach(() => {
    h.stage.assertWireOrder()
    h.stage.uninstall()
})

describe('the production binary write path', () => {
    test('a second 4 MiB write, after the probe answered, posts frames and sends no write_chunk', async () => {
        // The first write warms the page: post-fix it kicks the probe and goes base64; pre-fix it is base64 too.
        const warm = transport.createChunkedWriter(WARM_KEY, { durable: false })
        await warm.write(patterned(16))
        await warm.finish()
        await settle()

        const writeChunksBefore = h.stage.callsOf('write_chunk').length
        const framesBefore = h.stage.frames().length
        const writer = transport.createChunkedWriter(KEY, { durable: false })
        await writer.write(patterned(FOUR_MIB))
        await writer.finish()

        const writeChunks = h.stage.callsOf('write_chunk').length - writeChunksBefore
        expect(writeChunks, `expected 0 write_chunk invokes, got ${writeChunks}`).toBe(0)
        expect(h.stage.frames().length - framesBefore).toBe(1)
        expect(h.stage.callsOf('stage_commit_chunk').length).toBe(1)
        expect(Array.from(h.fs.files.get(KEY) ?? [])).toEqual(Array.from(patterned(FOUR_MIB)))
    })
})
