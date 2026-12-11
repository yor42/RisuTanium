/**
 * C-4(i) (#1709, S3): while a staged asset batch waits for its ack, its stage copy (the buffer `encodeStageFrame`
 * built) is unreachable, so a base64 resend afterwards holds only `frames` and the base64 text, never the copy beside
 * them. The probe is a WeakRef to the buffer handed to `postMessage` and a forced collection. It is its own file because
 * it exposes `gc`, as the other collection tests do, and it uses no spies (`vi.fn` would retain the frame in its calls).
 *
 * Class: new-rule guard. The control case holds the posted buffer strongly and must see it alive, which shows the probe
 * can see retention; the control is diagnostic.
 */
import v8 from 'node:v8'
import vm from 'node:vm'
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

v8.setFlagsFromString('--expose-gc')
const gc = vm.runInNewContext('gc') as () => void

/** Three rounds of a macrotask and a collection, so a buffer only a settled promise chain kept is collected. */
async function settleAndCollect(): Promise<void> {
    for (let round = 0; round < 3; round++) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        gc()
    }
}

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

async function run(holdStrongly: boolean): Promise<{ alive: boolean, base64DuringWait: number }> {
    // A 16-byte streamed write kicks the probe and its answer turns the stage on.
    const warm = transport.createChunkedWriter(WARM_KEY, { durable: false })
    await warm.write(patterned(16))
    await warm.finish()
    await settle()
    expect(h.stage.posted.filter((message) => message.probe).map((message) => message.status)).toEqual([-3])

    let reference: WeakRef<ArrayBuffer> | null = null
    let strong: ArrayBuffer | null = null
    h.stage.host.postMessage = (message: string | ArrayBuffer): void => {
        if (typeof message !== 'string') {
            reference = new WeakRef(message)
            if (holdStrongly) {
                strong = message
            }
        }
        originalPost(message)
    }
    // The ack is held and then refused, so the batch ends in a base64 resend.
    h.stage.frameFault(() => ({ ack: -9 }))
    h.stage.holdAcks(true)
    const entries = [0, 1, 2].map((i) => ({ key: `assets/c4i-${i}`, data: patterned(MIB) }))
    const pending = batch.writeAssetBatchB64(entries, BATCH_ENTRY_BYTES)
    for (let round = 0; round < 20 && h.stage.frames().length === 0; round++) {
        await settle()
    }
    expect(h.stage.frames()).toHaveLength(1)
    await settleAndCollect()
    expect(reference, 'the probe never captured a posted frame').not.toBeNull()
    const alive = (reference as WeakRef<ArrayBuffer> | null)?.deref() !== undefined
    const base64DuringWait = h.stage.callsOf('put_assets_batch_b64').length

    h.stage.releaseAcks()
    await expect(pending).resolves.toHaveLength(3)
    const bodies = h.stage.callsOf('put_assets_batch_b64').map((call) => call.args.body)
    expect(bodies).toEqual([Buffer.from(batch.encodePutFrames(entries)).toString('base64')])
    void strong
    return { alive, base64DuringWait }
}

describe('C-4(i) the stage copy of a batch', () => {
    test('is unreachable while the ack is awaited, so a resend never holds it', async () => {
        const { alive, base64DuringWait } = await run(false)
        expect(base64DuringWait).toBe(0)
        expect(alive, 'the stage copy is still reachable during the ack wait').toBe(false)
    })

    test('control: a buffer held strongly is seen alive by the same probe', async () => {
        const { alive } = await run(true)
        expect(alive).toBe(true)
    })
})
