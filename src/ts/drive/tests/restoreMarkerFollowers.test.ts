/**
 * One marker clear for two reattach followers (#2523, MC-15045): the `.bin` follower (`nativeImport.ts`) and the `.rtb`
 * follower (`nativeRtbRestore.ts`) run over the TypeScript fakes of their native commands (models of Rust, not evidence of
 * native behavior) and the real marker module over the in-memory byte store of the restore tests. The key is seeded under its
 * literal with arbitrary bytes, which is all the presence-only contract looks at.
 *
 * Labels: TB1 and TB2 (key assertions) are regression reproducers on the pre-fix base: they use no new export, and the
 * base's first follower text deletes the key. TB3 and TB5 are guards that pass before and after. TB6 is a guard of the new
 * adopter rule and uses the new adopter export.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { BusyHandle } from 'src/ts/process/memory/busyActions'
import { MemoryByteStore } from './rtb/rtbInstallFixtures'

const KEY = 'derived/restore-interrupted/restore.flag'

const rtbHarness = vi.hoisted(() => import('./nativeRtbRestoreFake').then((module) => module.createNativeRtbRestoreFake(new Map<string, Uint8Array>())))
const binHarness = vi.hoisted(() => import('./nativeImportFake').then((module) => module.createNativeImportFake(new Map<string, Uint8Array>())))

// The `.bin` commands go to the import fake; every other command goes to the restore fake.
vi.mock('@tauri-apps/api/core', async () => {
    const rtb = await rtbHarness
    const bin = await binHarness
    return {
        invoke: async (command: string, args?: unknown) => {
            const record = (args ?? {}) as Record<string, unknown>
            return bin.handles(command) ? bin.invoke(command, record) : rtb.invoke(command, record)
        },
    }
})

const platformBox = vi.hoisted(() => ({ tauri: true }))
vi.mock('src/ts/platform', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/platform')>()),
    get isTauri() { return platformBox.tauri },
}))

vi.mock('@tauri-apps/api/webviewWindow', () => ({
    getCurrentWebviewWindow: vi.fn(() => ({ maximize: vi.fn(async () => { }) })),
}))

vi.mock('@tauri-apps/api/event', () => ({
    listen: vi.fn(async () => () => { }),
    once: vi.fn(async () => () => { }),
    emit: vi.fn(async () => { }),
}))

const alerts = vi.hoisted(() => ({ normal: [] as string[] }))
vi.mock('../../alert', () => ({ alertNormal: (text: string) => { alerts.normal.push(text) } }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))

vi.mock('../restoreProgress', () => ({
    nativeReattachCardDef: () => ({}),
    cardRestoreProgress: () => ({ bytes: () => { }, leave: () => { } }),
}))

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

type Marker = typeof import('src/ts/drive/restoreMarker')
type NativeImport = typeof import('src/ts/drive/nativeImport')
type NativeRtb = typeof import('src/ts/drive/nativeRtbRestore')
type Busy = typeof import('src/ts/process/memory/busyActions')

interface World {
    marker: Marker
    bin: NativeImport
    rtb: NativeRtb
    busy: Busy
    store: MemoryByteStore
    /** Resolves the poll wait of the `.rtb` follower; until then each of its polls waits. */
    releaseRtbPolls: () => void
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** A fresh module graph over a fresh store that already holds the marker. */
async function load(): Promise<World> {
    vi.resetModules()
    const store = new MemoryByteStore({}, { [KEY]: new TextEncoder().encode('any bytes') })
    const appStore = await import('src/ts/storage/store/appStore')
    appStore.injectAppStore(store, 'tauri')
    const pageMode = await import('src/ts/storage/pageStorageMode')
    pageMode.setPageStorageMode({ kind: 'store2' })
    const marker = await import('src/ts/drive/restoreMarker')
    const bin = await import('src/ts/drive/nativeImport')
    const rtb = await import('src/ts/drive/nativeRtbRestore')
    const busy = await import('src/ts/process/memory/busyActions')
    busy.resetBusyActionsForTest()
    let releaseRtbPolls: () => void = () => { }
    const rtbPolls = new Promise<void>((resolve) => { releaseRtbPolls = resolve })
    rtb.overrideNativeRtbPollSleepForTests(() => rtbPolls)
    bin.overrideNativePollSleepForTests(tick)
    return { marker, bin, rtb, busy, store, releaseRtbPolls }
}

const handle = (): BusyHandle => ({ kind: 'backupLoad', end: () => { } })

/** Waits until every link queued so far on the marker chain has run: a non-owner end is a no-op link. */
async function settled(world: World): Promise<void> {
    await world.marker.markRestoreEnded(handle())
}

beforeEach(async () => {
    alerts.normal.length = 0
    platformBox.tauri = true
    ;(await rtbHarness).reset()
    ;(await binHarness).reset()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('two reattach followers share one marker clear', () => {
    test('TB1: the .bin follower ends with its text while the .rtb copy still runs: the key stays until the .rtb text (regression reproducer)', async () => {
        const rtbFake = await rtbHarness
        const binFake = await binHarness
        const world = await load()
        binFake.seedSlot({ state: 'done' })
        rtbFake.seedSlot({ state: 'copying', copyingPolls: 3, plannedBytes: 10, bytesDone: 1 })
        // The .bin follower's close waits until the .rtb check has adopted its copy, so the .bin text cannot come first.
        let allowBinClose: () => void = () => { }
        const binClose = new Promise<void>((resolve) => { allowBinClose = resolve })
        binFake.ctl.before = async (command) => {
            if (command === 'native_import_close') {
                await binClose
            }
        }

        await expect(world.bin.nativeImportAtBoot()).resolves.toBe('following')
        await expect(world.rtb.nativeRtbRestoreAtBoot()).resolves.toBe('following')
        allowBinClose()
        await vi.waitFor(() => { expect(alerts.normal).toHaveLength(1) })
        await settled(world)
        expect(world.store.files.has(KEY)).toBe(true)

        world.releaseRtbPolls()
        await vi.waitFor(() => { expect(alerts.normal).toHaveLength(2) })
        await settled(world)
        expect(world.store.files.has(KEY)).toBe(false)
    })

    test('TB2: a follower that ended without its text keeps the key although the other follower showed its text (regression reproducer)', async () => {
        const rtbFake = await rtbHarness
        const binFake = await binHarness
        const world = await load()
        binFake.seedSlot({ state: 'done' })
        binFake.ctl.refuse.set('native_import_close', 'busy')
        rtbFake.seedSlot({ state: 'copying', copyingPolls: 3, plannedBytes: 10, bytesDone: 1 })

        await expect(world.bin.nativeImportAtBoot()).resolves.toBe('following')
        await expect(world.rtb.nativeRtbRestoreAtBoot()).resolves.toBe('following')
        // The .bin follower gives up after its bounded closes, with no text.
        await vi.waitFor(() => { expect(binFake.calls.filter((call) => call.command === 'native_import_close')).toHaveLength(20) })
        await vi.waitFor(() => { expect(world.busy.busySnapshot().entries.length).toBe(1) })
        world.releaseRtbPolls()
        await vi.waitFor(() => { expect(alerts.normal).toHaveLength(1) })
        await vi.waitFor(() => { expect(world.busy.busySnapshot().entries.length).toBe(0) })
        await settled(world)
        expect(world.store.files.has(KEY)).toBe(true)
    })

    test('TB3: one follower that showed its text deletes the key (guard: passes before and after)', async () => {
        const rtbFake = await rtbHarness
        const world = await load()
        rtbFake.seedSlot({ state: 'copying', copyingPolls: 3, plannedBytes: 10, bytesDone: 1 })

        await expect(world.rtb.nativeRtbRestoreAtBoot()).resolves.toBe('following')
        world.releaseRtbPolls()
        await vi.waitFor(() => { expect(alerts.normal).toHaveLength(1) })
        await settled(world)
        expect(world.store.files.has(KEY)).toBe(false)
    })

    test('TB5: a handover follower is no adopter: a reattach follower that showed its text deletes the key although the handover still runs (regression guard for the adopter rule)', async () => {
        const rtbFake = await rtbHarness
        const binFake = await binHarness
        const world = await load()
        rtbFake.seedSlot({ state: 'copying', copyingPolls: 3, plannedBytes: 10, bytesDone: 1 })
        world.rtb.handOverNativeRtbRestore()
        binFake.seedSlot({ state: 'done' })

        await expect(world.bin.nativeImportAtBoot()).resolves.toBe('following')
        await vi.waitFor(() => { expect(alerts.normal).toHaveLength(1) })
        await settled(world)
        expect(world.store.files.has(KEY)).toBe(false)

        world.releaseRtbPolls()
        await vi.waitFor(() => { expect(world.busy.busySnapshot().entries.length).toBe(0) })
        expect(alerts.normal).toHaveLength(1)
    })

    test('TB6: the .rtb follower adopts in its synchronous prologue: another adopter\'s shown end leaves the key while the first status read is still out', async () => {
        const rtbFake = await rtbHarness
        const world = await load()
        const hold = rtbFake.ctl.hold('native_rtb_restore_status', 1)
        const other = world.marker.adoptRestoreMarker()

        void world.rtb.followNativeRtbRestore(world.busy.beginBusy('backupLoad'), { card: 'reattach' })
        await hold.reached
        await other.end('shown')
        await settled(world)
        expect(world.store.files.has(KEY)).toBe(true)

        world.releaseRtbPolls()
        hold.release()
        await vi.waitFor(() => { expect(alerts.normal).toHaveLength(1) })
        await settled(world)
        expect(world.store.files.has(KEY)).toBe(false)
    })
})
