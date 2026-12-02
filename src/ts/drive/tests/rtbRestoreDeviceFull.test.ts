/**
 * The copy stage of a `.rtb` restore (`copyRtbEntries`, `copyInlay`) when the store refuses an inlay's write: a disk-full
 * failure of the device's own storage is skipped as `deviceFull`, every other refusal stays `notStored`, and the copy goes on.
 *
 * Labels: reproducer (red before the change: the reason was always `notStored`), guard (passes before and after).
 * The store is an in-memory fake with an injected failure and the OS family is mocked; this says nothing about a real
 * device's error text.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { alertStore } from 'src/ts/stores.svelte'
import { copyRtbEntries, type CopyEnd } from 'src/ts/drive/rtbRestoreCopy'
import { beginBusy, type BusyHandle } from 'src/ts/process/memory/busyActions'
import { inlayMetaKey } from 'src/ts/process/files/inlayKeys'
import { readAppInlayBody } from 'src/ts/process/files/inlayStore'
import { resetAssetDeleteHoldForTests } from 'src/ts/storage/assetDeleteHold'
import { rtbWorld, type RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { inlayFixture, writeRtbFile } from './rtb/rtbRestoreFixtures'
import { MemoryByteStore, planOfBytes } from './rtb/rtbInstallFixtures'

const os = vi.hoisted(() => ({ family: 'android' as string }))
vi.mock('@tauri-apps/plugin-os', () => ({ type: () => os.family }))

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
// The world fixture's Node-server helper resolves a file URL that the DOM environment's URL class refuses; this file never starts a server.
vi.mock('src/ts/storage/tests/nodeServerFixture', () => ({ startNodeServer: vi.fn() }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} },
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        botMakerMode: writable(false),
        loadedStore: writable(false),
        LoadingStatusState: { text: '' },
        ReloadGUIPointer: writable(0),
        bodyIntercepterStore: writable(null),
        savingStoppedReason: writable(''),
        frozenSaveKeysStore: writable([]),
    } as unknown as typeof import('src/ts/stores.svelte')
})

const INLAY_A = '0123abcd-0123-4123-a123-0123456789ab'
const INLAY_B = '0123abcd-0123-4123-a123-0123456789cd'
const INLAY_C = '0123abcd-0123-4123-a123-0123456789ef'

let world: RtbWorld
const busyHandles: BusyHandle[] = []

beforeAll(async () => {
    world = await rtbWorld({ layout: 1 })
})

beforeEach(() => {
    os.family = 'android'
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    resetAssetDeleteHoldForTests()
    alertStore.set({ type: 'none', msg: '' })
})

afterEach(() => {
    for (const handle of busyHandles.splice(0)) {
        handle.end()
    }
    resetAssetDeleteHoldForTests()
    vi.restoreAllMocks()
})

/** Copies a `.rtb` of three inlays into a store whose write of INLAY_B's meta key fails with `fault`. */
async function copyWithRefusedInlay(fault: Error): Promise<{ end: CopyEnd, store: MemoryByteStore }> {
    const file = (await writeRtbFile({
        world,
        assets: {},
        inlays: [inlayFixture(INLAY_A, 'first'), inlayFixture(INLAY_B, 'second'), inlayFixture(INLAY_C, 'third')],
    })).bytes
    const refusedKey = inlayMetaKey(INLAY_B)
    const store = new MemoryByteStore({ failWrite: (key) => key === refusedKey ? fault : null })
    const plan = await planOfBytes(file)
    const busy = beginBusy('backupLoad')
    try {
        const end = await copyRtbEntries(plan, { busy }, {
            store: async () => store,
            createPipeline: async () => null,
            error: () => { },
            wait: () => { },
        })
        return { end, store }
    } finally {
        busy.end()
    }
}

function skippedOf(end: CopyEnd) {
    if (end.kind !== 'copied') {
        throw new Error(`the copy ended ${end.kind}`)
    }
    return { skipped: end.facts.inlays.skipped, written: end.facts.inlays.written }
}

describe('an inlay the store refuses while a .rtb is restored', () => {
    test.each([
        ['android', 'No space left on device (os error 28)'],
        ['windows', 'There is not enough space on the disk. (os error 112)'],
        ['linux', 'No space left on device (os error 28)'],
    ])('reproducer: on %s a disk-full failure is skipped as deviceFull and the copy goes on', async (family, message) => {
        os.family = family
        const { end, store } = await copyWithRefusedInlay(new Error(message))
        expect(skippedOf(end)).toEqual({ skipped: [{ label: INLAY_B, reason: 'deviceFull' }], written: 2 })
        expect(await readAppInlayBody(store, INLAY_C)).not.toBeNull()
    })

    test.each([
        ['android', 'Input/output error (os error 5)'],
        ['linux', 'Too many open files (os error 39)'],
        ['windows', 'No space left on device (os error 28)'],
        ['freebsd', 'No space left on device (os error 28)'],
        ['android', 'refused'],
    ])('guard: on %s "%s" stays notStored', async (family, message) => {
        os.family = family
        const { end } = await copyWithRefusedInlay(new Error(message))
        expect(skippedOf(end)).toEqual({ skipped: [{ label: INLAY_B, reason: 'notStored' }], written: 2 })
    })

    test('guard: a browser quota error stays notStored', async () => {
        const { end } = await copyWithRefusedInlay(new DOMException('full', 'QuotaExceededError') as unknown as Error)
        expect(skippedOf(end).skipped).toEqual([{ label: INLAY_B, reason: 'notStored' }])
    })
})
