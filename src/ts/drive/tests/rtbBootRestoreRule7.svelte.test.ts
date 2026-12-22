/**
 * Rule 7 on the start-up `.rtb` restore (#2505 S3, T21): the boot restore is a plain restore with no content link, and it
 * still asks both native job slots before its first asset write. `runRtbBootRestore` runs here with the copy's own defaults
 * (no `copy` option and no `assetJobs`) over the world of `rtbBootRestore.svelte.test.ts`: a `.rtb` written by `writeRtb`
 * from a real store2 page and installed by the real boot target over a memory backend. The platform reads Tauri only while
 * the restore runs, and `@tauri-apps/api/core` answers the status commands from a script. A scripted answer says nothing
 * about the native side.
 *
 * Labels: every row is a regression reproducer. On the base the boot copy never asks, so the status commands are never sent
 * (the first assertion of each row fails) and, in the refused rows, the asset would be written and the profile installed.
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
import type { ForageStoreConfig } from 'src/ts/drive/rtb/sideStoreConfig'

vi.setConfig({ testTimeout: 60_000 })

vi.mock('src/ts/storage/tests/nodeServerFixture', () => ({ startNodeServer: vi.fn() }))

// False while the modules load and the world starts; the test turns it on around the restore only.
const platformBox = vi.hoisted(() => ({ tauri: false }))
vi.mock(import('src/ts/platform'), () => ({
    get isTauri() { return platformBox.tauri },
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

// The world kit mocks `@tauri-apps/api/core` with an `invoke` that answers nothing; `armInvoke` gives it the status script.
const script: { log: string[], answers: Record<string, () => unknown> } = { log: [], answers: {} }

function armInvoke(): void {
    vi.mocked(invoke).mockImplementation(async (command: string) => {
        script.log.push(command)
        if (command !== 'native_rtb_restore_status' && command !== 'native_import_status') {
            return undefined
        }
        const answer = script.answers[command]
        return answer === undefined ? { state: 'none' } : answer()
    })
}

/** Every native job command the restore sent; the page's own `measure_*` telemetry commands are not native job commands. */
function nativeCommands(): string[] {
    return script.log.filter((command) => command.startsWith('native_'))
}

const worlds = createWorldKit({
    parked: h.parked,
    getDb: () => h.db,
    setDb: (db) => { h.db = db },
    nextId: () => ++h.worldCount,
})

type Entry = Record<string, unknown>

const originalLocks = Object.getOwnPropertyDescriptor(window.navigator, 'locks')
const HASH = `${'a1'.repeat(32)}.png`
const ASSET_BYTES = new TextEncoder().encode('a synthetic asset body')
const MAIN = 'database/database.bin'
const backupKey = (time: number) => `database/dbbackup-${time}.bin`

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
    script.log.length = 0
    script.answers = {}
    h.broadcasts.length = 0
    h.channels.length = 0
    localStorage.clear()
    vi.doUnmock('src/ts/storage/dbChangeEffects.svelte')
    vi.doMock('src/ts/stores.svelte', async () => {
        const { proxy } = await import('svelte/internal/client')
        const { writable } = await import('svelte/store')
        return {
            DBState: proxy({ db: {} as Entry }),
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

/** A page as a boot sees it, as `openBoot` of `rtbBootRestore.svelte.test.ts` builds it. */
async function openBoot(): Promise<Boot> {
    vi.doMock('src/ts/drive/rtb/sideStores', async (importOriginal) => ({
        ...await importOriginal<typeof import('src/ts/drive/rtb/sideStores')>(),
        defaultSideBackends: {
            forage: (_config: ForageStoreConfig) => new FakeForage() as unknown as LocalForage,
            local: () => localStorage,
        },
    }))
    const bytes = new MemoryByteStore()
    // The restore's marker asks the page's store for its kind; an injected store answers at once instead of selecting a real one.
    ;(await import('src/ts/storage/store/appStore')).injectAppStore(bytes, 'tauri')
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

/** Runs the real boot restore with the copy's own defaults while the platform reads Tauri. */
async function restoreAtBoot(boot: Boot, file: File) {
    const { runRtbBootRestore } = await import('src/ts/drive/rtbBootRestore')
    const { pickedRtbOf } = await import('src/ts/drive/rtbRestoreEntry')
    const target = await bootTarget()
    platformBox.tauri = true
    armInvoke()
    try {
        return await runRtbBootRestore(pickedRtbOf(file), target)
    } finally {
        platformBox.tauri = false
        vi.mocked(invoke).mockImplementation(async () => undefined)
    }
}

describe('rule 7 on the start-up restore (T21)', () => {
    test.each([
        ['the restore slot is copying', 'native_rtb_restore_status', () => ({ state: 'copying' })],
        ['the import slot is copying', 'native_import_status', () => ({ state: 'copying' })],
        ['the restore status reads undefined', 'native_rtb_restore_status', () => undefined],
        ['the import status rejects', 'native_import_status', () => { throw new Error('internal: scratch') }],
    ])('refused: %s; busy text, no asset write, no commit (M10d, M10e)', async (_name, command, answer) => {
        const boot = await openBoot()
        const file = await producerFile(boot.k)
        script.answers[command] = answer
        const end = await restoreAtBoot(boot, file)
        // The refusal is rule 7's own: the status commands were asked, and the run stopped before any asset write.
        expect(nativeCommands()[0]).toBe('native_rtb_restore_status')
        expect(end.kind).toBe('cancelled')
        expect([...boot.bytes.files.keys()]).toEqual([])
        expect(boot.bytes.log.filter((entry) => entry.startsWith('write:') || entry.startsWith('open:'))).toEqual([])
        expect(vi.mocked(boot.alert.alertError).mock.calls.map((call) => call[0])).toContain(language.backupLoadWorkInProgress)
        expect(nativeCommands().every((command) => command === 'native_rtb_restore_status' || command === 'native_import_status')).toBe(true)
    })

    test('an empty slot on both commands proceeds: the asset is written, the profile installed, and only the two status commands were sent', async () => {
        const boot = await openBoot()
        const file = await producerFile(boot.k)
        const end = await restoreAtBoot(boot, file)
        expect(vi.mocked(boot.alert.alertError).mock.calls.map((call) => call[0])).toEqual([])
        // Rule 7's two reads, then the closer's one status read of the empty slot (no close: nothing is there).
        expect(nativeCommands()).toEqual(['native_rtb_restore_status', 'native_import_status', 'native_rtb_restore_status'])
        expect(end.kind).toBe('finished')
        expect(boot.bytes.files.get(`assets/${HASH}`)).toEqual(ASSET_BYTES)
        expect(nativeCommands()).toEqual(['native_rtb_restore_status', 'native_import_status', 'native_rtb_restore_status'])
    })

    test('GK2: a run refused by rule 7 closes nothing, even when the restore slot holds a finished job (M34 closer above the checks; guard, passes before)', async () => {
        const boot = await openBoot()
        const file = await producerFile(boot.k)
        script.answers.native_rtb_restore_status = () => ({ state: 'done', job: 'job-1', size: 0, plannedBytes: 0, counts: { written: 0, present: 0, invalid: 0 }, bytes: 0, invalid: [], invalidNext: null, flushFailed: false })
        script.answers.native_import_status = () => ({ state: 'copying' })
        const end = await restoreAtBoot(boot, file)
        expect(end.kind).toBe('cancelled')
        expect(nativeCommands().every((command) => command === 'native_rtb_restore_status' || command === 'native_import_status')).toBe(true)
        expect(nativeCommands()).not.toContain('native_rtb_restore_close')
        expect([...boot.bytes.files.keys()]).toEqual([])
    })
})
