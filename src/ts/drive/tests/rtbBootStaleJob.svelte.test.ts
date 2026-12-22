/**
 * A start-up `.rtb` restore over a finished native job an earlier page left in the slot (MC-15044). The real boot shell
 * (`runRtbBootRestore`, copy defaults, `isTauri` on around the run) runs over the world of
 * `rtbBootRestoreRule7.svelte.test.ts`, with the native commands answered by the TypeScript fake of `native_rtb_restore_*`
 * (a model of Rust, not evidence about the native side). The earlier page's copy is represented by a slot the fake seeds as
 * `done`, which is the state the earlier page's copy leaves when its page reloaded before any follower closed it. The
 * next start is the real `nativeRtbRestoreAtBoot` with the alert spy: a follower that finds a job in the slot shows the
 * interrupted text.
 *
 * Labels: RK1, RK2 and RK4 are regression reproducers: on the pre-fix base the rerun lands but leaves the slot `done`, so
 * the next start follows it and shows the text although the restore landed. RK3's close-fails and close-busy variants are compatibility guards that pass before
 * and after (a failed or busy close never stops the restore); its status-read variant fails on the base and is post-fix behaviour.
 * RK8 drives the boot shell into the native copy (plan R8). GK2 lives in the Rule 7 suite.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { makeDb } from 'src/ts/storage/tests/saveLoopSupport'
import { createWorldKit, sleepReal, settled } from 'src/ts/storage/tests/saveLoopWorld'
import { startStore2, store2Boot, type Store2Kit } from 'src/ts/storage/tests/store2SaveKit'
import { FakeLockManagerCore, FakeTabLockManagerView } from 'src/ts/storage/tests/fakeWebLocks'
import { hooked } from 'src/ts/storage/tests/store2/commitFixtures'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { createMemoryBackend } from 'src/ts/storage/store2/backend'
import { exportClosure } from 'src/ts/storage/store2/rtb/exportClosure'
import { createListDerivation } from 'src/ts/storage/store2/lists'
import { freshOwnerId } from 'src/ts/storage/store2/owner'
import { createBootImportTarget, type BootImportEntry, type BootImportTarget } from 'src/ts/storage/store2/legacy/bootImport'
import { createClock as storeClock, testEnv as storeEnv } from 'src/ts/storage/tests/store2SaveKit'
import { invoke } from '@tauri-apps/api/core'
import { language } from 'src/lang'
import type { Database } from 'src/ts/storage/database.svelte'
import { writeRtbFile, type WorldLike } from './rtb/rtbRestoreFixtures'
import { FakeForage, MemoryByteStore } from './rtb/rtbInstallFixtures'
import { createNativeRtbRestoreFake } from './nativeRtbRestoreFake'
import type { ForageStoreConfig } from 'src/ts/drive/rtb/sideStoreConfig'
import type { RtbBootDeps } from 'src/ts/drive/rtbBootRestore'

vi.setConfig({ testTimeout: 60_000 })

vi.mock('src/ts/storage/tests/nodeServerFixture', () => ({ startNodeServer: vi.fn() }))

// False while the modules load and the world starts; the test turns it on around the restore and the next start only.
const platformBox = vi.hoisted(() => ({ tauri: false }))
vi.mock(import('src/ts/platform'), () => ({
    get isTauri() { return platformBox.tauri },
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

// The pipeline mode the copy's own `nativeOffered` default reads: the native copy is offered.
vi.mock('src/ts/drive/backuplocal', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/drive/backuplocal')>()),
    restoreAssetPipelineMode: async () => 'raw' as const,
}))

// The target's sized asset listing the plan skips against: empty unless a row says the asset is already present.
const listingBox = vi.hoisted(() => ({ items: [] as { key: string, size: number }[] }))
vi.mock('src/ts/storage/tauriAssetBatch', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriAssetBatch')>()),
    isAssetBatchReadAvailable: () => true,
    listAssetsSized: async () => listingBox.items,
}))

const KEY = 'derived/restore-interrupted/restore.flag'
const URI = 'content://example.invalid/document/restore-stale'
const MAIN = 'database/database.bin'
const backupKey = (time: number) => `database/dbbackup-${time}.bin`
const HASH = `${'a1'.repeat(32)}.png`
const ASSET_BYTES = new TextEncoder().encode('a synthetic asset body')

const worlds = createWorldKit({
    parked: h.parked,
    getDb: () => h.db,
    setDb: (db) => { h.db = db },
    nextId: () => ++h.worldCount,
})

const originalLocks = Object.getOwnPropertyDescriptor(window.navigator, 'locks')
const fakeFiles = new Map<string, Uint8Array>()
const fake = createNativeRtbRestoreFake(fakeFiles)

beforeAll(() => {
    class FakeChannel {
        onmessage: ((event: { data: unknown }) => void) | null = null
        constructor(public name: string) { h.channels.push(this) }
        postMessage(data: unknown) { h.broadcasts.push(data) }
        close() {}
    }
    Object.defineProperty(window, 'BroadcastChannel', { value: FakeChannel, configurable: true, writable: true })
    Object.defineProperty(globalThis, 'BroadcastChannel', { value: FakeChannel, configurable: true, writable: true })
})

beforeEach(() => {
    vi.clearAllMocks()
    platformBox.tauri = false
    listingBox.items = []
    fake.reset()
    h.broadcasts.length = 0
    h.channels.length = 0
    localStorage.clear()
    vi.doUnmock('src/ts/storage/dbChangeEffects.svelte')
    vi.doMock('src/ts/stores.svelte', async () => {
        const { proxy } = await import('svelte/internal/client')
        const { writable } = await import('svelte/store')
        return {
            DBState: proxy({ db: {} as Record<string, unknown> }),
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
    vi.doMock('src/ts/process/coldstorage.svelte', async () => ({
        getColdStorageItem: vi.fn(),
        getColdStorageBackupKey: (await import('src/ts/process/coldstorageData')).getColdStorageBackupKey,
        readColdStorageItem: async () => ({ status: 'missing' }),
        setColdStorageItem: vi.fn(async () => false),
    }))
    vi.spyOn(console, 'log').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'debug').mockImplementation(() => { })
})

afterEach(() => {
    platformBox.tauri = false
    worlds.parkAll()
    vi.doUnmock('src/ts/storage/store/appStore')
    vi.doUnmock('src/ts/drive/rtb/sideStores')
    vi.restoreAllMocks()
    if (originalLocks) {
        Object.defineProperty(window.navigator, 'locks', originalLocks)
    } else {
        Object.defineProperty(window.navigator, 'locks', { value: undefined, configurable: true })
    }
})

interface Boot {
    k: Store2Kit
    alert: typeof import('src/ts/alert')
    /** The page's byte store as the copy writes it. */
    bytes: MemoryByteStore
}

/** A page as a boot sees it, as `openBoot` of `rtbBootRestoreRule7.svelte.test.ts` builds it; its byte store is also the marker's store. */
async function openBoot(): Promise<Boot> {
    vi.doMock('src/ts/drive/rtb/sideStores', async (importOriginal) => ({
        ...await importOriginal<typeof import('src/ts/drive/rtb/sideStores')>(),
        defaultSideBackends: {
            forage: (_config: ForageStoreConfig) => new FakeForage() as unknown as LocalForage,
            local: () => localStorage,
        },
    }))
    const bytes = new MemoryByteStore()
    const store = await import('src/ts/storage/store/appStore')
    store.injectAppStore(bytes, 'tauri')
    vi.doMock('src/ts/storage/store/appStore', async (importOriginal) => ({
        ...await importOriginal<typeof import('src/ts/storage/store/appStore')>(),
        getAppStore: async () => bytes,
    }))
    const locks = new FakeLockManagerCore()
    Object.defineProperty(window.navigator, 'locks', { value: new FakeTabLockManagerView(locks, 'this'), configurable: true })
    h.db = makeDb('base', ['alpha'])
    const k = await startStore2({ db: h.db as unknown as Database })
    const w = await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: store2Boot(k) })
    const alert = await import('src/ts/alert')
    vi.mocked(alert.alertConfirm).mockImplementation(async () => true)
    vi.spyOn(alert.alertStore, 'set').mockImplementation(() => { })
    w.pageMode.setPageStorageMode({ kind: 'unset' })
    ;(await import('src/ts/storage/store2/residencyActive')).resetResidencyForTest()
    w.start()
    await sleepReal(100)
    await settled(w)
    return { k, alert, bytes }
}

async function worldOfKit(k: Store2Kit): Promise<WorldLike> {
    const store = new Map<string, Uint8Array>()
    const closure = await exportClosure(k.counted.memory, { onUnits: async (batch) => { for (const unit of batch) { store.set(unit.key, unit.bytes) } } })
    return { store, manifestKey: closure.manifestKey, refsByRow: new Map(closure.refRows.map((row) => [row, []])) }
}

/** A producer `.rtb` with one asset. */
async function producerFile(k: Store2Kit): Promise<File> {
    const built = await writeRtbFile({ world: await worldOfKit(k), assets: { [HASH]: ASSET_BYTES } })
    fake.sources.set(URI, Uint8Array.from(built.bytes))
    return new File([Uint8Array.from(built.bytes)], 'backup.rtb')
}

/** The boot's own installer over a memory backend that holds the old upstream files, as the recovery exit sees it. */
async function bootTarget(): Promise<BootImportTarget> {
    const memory = createMemoryBackend()
    const store = createMemoryByteStore()
    store.files.set(MAIN, new Uint8Array([1, 2, 3]))
    store.files.set(backupKey(100), new Uint8Array([4]))
    const recorded = hooked(memory)
    const commitRead = await memory.readCommit()
    const entry: BootImportEntry = { kind: 'exit', commitRead }
    return createBootImportTarget({
        backend: recorded.backend,
        entry,
        owner: freshOwnerId(storeEnv(storeClock(), 1)),
        lists: createListDerivation(),
        env: storeEnv(storeClock(), 4242),
        oldData: {
            store,
            listBackupTimes: async () => [...store.files.keys()]
                .map((key) => /^database\/dbbackup-(\d+)\.bin$/.exec(key))
                .filter((match): match is RegExpExecArray => match !== null)
                .map((match) => Number(match[1]))
                .sort((a, b) => b - a),
        },
        upstreamMainFile: async () => store.files.has(MAIN),
    }, async () => ({ status: 'missing' }))
}

function armInvoke(): void {
    vi.mocked(invoke).mockImplementation(async (command: string, args?: unknown) => {
        return fake.handles(command) ? fake.invoke(command, (args ?? {}) as Record<string, unknown>) : undefined
    })
}

/** Runs the real boot restore with the copy's own defaults while the platform reads Tauri. */
async function restoreAtBoot(file: File, link: boolean, options: Partial<RtbBootDeps> = {}) {
    const { runRtbBootRestore } = await import('src/ts/drive/rtbBootRestore')
    const { pickedRtbOf } = await import('src/ts/drive/rtbRestoreEntry')
    const target = await bootTarget()
    platformBox.tauri = true
    armInvoke()
    try {
        return await runRtbBootRestore(pickedRtbOf(file, link ? { kind: 'contentUri', uri: URI } : undefined), target, options)
    } finally {
        platformBox.tauri = false
        vi.mocked(invoke).mockImplementation(async () => undefined)
    }
}

/** The next start: the real native `.rtb` boot check; resolves with the number of interrupted texts a follower showed once the slot is empty. */
async function nextStart(boot: Boot): Promise<number> {
    const { nativeRtbRestoreAtBoot, overrideNativeRtbPollSleepForTests } = await import('src/ts/drive/nativeRtbRestore')
    overrideNativeRtbPollSleepForTests(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
    vi.mocked(boot.alert.alertNormal).mockClear()
    platformBox.tauri = true
    armInvoke()
    try {
        await nativeRtbRestoreAtBoot()
        // A follower runs detached: give it the turns it needs to close a job and show its text.
        await sleepReal(150)
    } finally {
        platformBox.tauri = false
        overrideNativeRtbPollSleepForTests(null)
        vi.mocked(invoke).mockImplementation(async () => undefined)
    }
    return vi.mocked(boot.alert.alertNormal).mock.calls.filter((call) => call[0] === language.nativeImportReattachDone).length
}

describe('a start-up .rtb restore over a finished native job (MC-15044)', () => {
    test('RK1: nothing left to copy (every asset present, a content link): the rerun lands, the slot is empty afterwards and the next start shows no interrupted text', async () => {
        const boot = await openBoot()
        const file = await producerFile(boot.k)
        boot.bytes.files.set(`assets/${HASH}`, ASSET_BYTES)
        listingBox.items = [{ key: `assets/${HASH}`, size: ASSET_BYTES.length }]
        fake.seedSlot({ state: 'done' })
        const end = await restoreAtBoot(file, true)
        expect(end.kind).toBe('finished')
        expect(fake.countOf('native_rtb_restore_open_uri')).toBe(0)
        expect(fake.slotState()).toBe('none')
        expect(boot.bytes.files.has(KEY)).toBe(false)
        expect(await nextStart(boot)).toBe(0)
    })

    test('RK2: no content link (in-page copy): the rerun lands, the slot is empty afterwards and the next start shows no interrupted text', async () => {
        const boot = await openBoot()
        const file = await producerFile(boot.k)
        fake.seedSlot({ state: 'done' })
        const end = await restoreAtBoot(file, false)
        expect(end.kind).toBe('finished')
        expect(boot.bytes.files.get(`assets/${HASH}`)).toEqual(ASSET_BYTES)
        expect(fake.slotState()).toBe('none')
        expect(boot.bytes.files.has(KEY)).toBe(false)
        expect(await nextStart(boot)).toBe(0)
    })

    test('RK4: the native open falls back (open-failed leaves the old job): the in-page copy lands the asset, the slot is empty afterwards and the next start shows no interrupted text', async () => {
        const boot = await openBoot()
        const file = await producerFile(boot.k)
        fake.seedSlot({ state: 'done' })
        fake.ctl.fail('native_rtb_restore_open_uri', 1, 'open-failed')
        const end = await restoreAtBoot(file, true)
        expect(end.kind).toBe('finished')
        expect(fake.countOf('native_rtb_restore_open_uri')).toBe(1)
        expect(boot.bytes.files.get(`assets/${HASH}`)).toEqual(ASSET_BYTES)
        expect(fake.slotState()).toBe('none')
        expect(await nextStart(boot)).toBe(0)
    })

    test('RK5: the boot shell sets the marker before its first asset write and clears it before the entry ends, so a landed restore leaves no key (M1 set removed, M3 no clear; post-fix behaviour)', async () => {
        const boot = await openBoot()
        const file = await producerFile(boot.k)
        const end = await restoreAtBoot(file, false)
        expect(end.kind).toBe('finished')
        const writes = boot.bytes.log.filter((entry) => entry === `write:${KEY}` || entry.endsWith(`assets/${HASH}`))
        expect(writes[0]).toBe(`write:${KEY}`)
        expect(boot.bytes.log).toContain(`delete:${KEY}`)
        expect(boot.bytes.files.has(KEY)).toBe(false)
    })

    test('RK6: a boot restore that ends before the install (the reread finds the file changed) clears its marker at the shell\'s end (M3 no finally clear; post-fix behaviour)', async () => {
        const boot = await openBoot()
        const file = await producerFile(boot.k)
        const end = await restoreAtBoot(file, false, { reread: async () => ({ kind: 'changed', detail: 'scratch' }) })
        expect(end.kind).toBe('cancelled')
        expect(boot.bytes.log).toContain(`write:${KEY}`)
        expect(boot.bytes.files.has(KEY)).toBe(false)
    })

    test('RK7: a landed boot restore clears its marker before its first notice, so a notice that never closes cannot keep it (M2b clear after the notices; post-fix behaviour)', async () => {
        const boot = await openBoot()
        const file = await producerFile(boot.k)
        const seen: boolean[] = []
        const end = await restoreAtBoot(file, false, {
            applySides: async () => [{ id: 'side.iris', status: 'omitted', reason: 'scratch' }],
            notice: async () => { seen.push(boot.bytes.files.has(KEY)) },
        })
        expect(end.kind).toBe('finished')
        expect(seen).toEqual([false])
    })

    test.each([
        ['the close fails', () => fake.ctl.fail('native_rtb_restore_close', 1, 'internal: scratch')],
        ['the close answers busy', () => fake.ctl.fail('native_rtb_restore_close', 1, 'busy')],
        // The second status call of the run: the first is rule 7's own read. On the pre-fix base no closer exists, so the
        // injected failure lands on the next start's check and this variant fails there; it is a post-fix behaviour row.
        ['the closer\'s status read fails', () => fake.ctl.fail('native_rtb_restore_status', 2, 'internal: scratch')],
    ])('RK3: %s: the restore still lands, the job stays and the next start follows it with one text (the status-read variant is post-fix behaviour, the others guards)', async (_name, arm) => {
        const boot = await openBoot()
        const file = await producerFile(boot.k)
        fake.seedSlot({ state: 'done' })
        arm()
        const end = await restoreAtBoot(file, false)
        expect(end.kind).toBe('finished')
        expect(boot.bytes.files.get(`assets/${HASH}`)).toEqual(ASSET_BYTES)
        expect(fake.slotState()).toBe('done')
        expect(await nextStart(boot)).toBe(1)
    })

    test('RK8: with a content link the boot shell takes the native copy: the marker is present when Rust starts and gone after the commit (M-B: marker set only in the in-page arm)', async () => {
        fakeFiles.clear()
        const boot = await openBoot()
        const file = await producerFile(boot.k)
        const atStart: boolean[] = []
        const { runRtbBootRestore } = await import('src/ts/drive/rtbBootRestore')
        const { pickedRtbOf } = await import('src/ts/drive/rtbRestoreEntry')
        const target = await bootTarget()
        platformBox.tauri = true
        vi.mocked(invoke).mockImplementation(async (command: string, args?: unknown) => {
            if (command === 'native_rtb_restore_start') {
                atStart.push(boot.bytes.files.has(KEY))
            }
            return fake.handles(command) ? fake.invoke(command, (args ?? {}) as Record<string, unknown>) : undefined
        })
        let end: Awaited<ReturnType<typeof runRtbBootRestore>>
        try {
            end = await runRtbBootRestore(pickedRtbOf(file, { kind: 'contentUri', uri: URI }), target)
        } finally {
            platformBox.tauri = false
            vi.mocked(invoke).mockImplementation(async () => undefined)
        }
        expect(end.kind).toBe('finished')
        expect(fake.countOf('native_rtb_restore_open_uri')).toBe(1)
        expect(fake.countOf('native_rtb_restore_start')).toBe(1)
        expect(fakeFiles.get(`assets/${HASH}`)).toEqual(ASSET_BYTES)
        expect(boot.bytes.files.has(`assets/${HASH}`)).toBe(false)
        expect(atStart).toEqual([true])
        expect(fake.slotState()).toBe('none')
        expect(boot.bytes.files.has(KEY)).toBe(false)
    })
})
