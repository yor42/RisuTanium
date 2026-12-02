/**
 * Pins what a `.bin` import does to the ChroMemory vector folders of the page it lands on: nothing. The real
 * `LoadLocalBackup` runs over the store2 world of `storeImportOpenedSource.svelte.test.ts` (the golden files, the real
 * committer and copy passes), and the page store the world injects is the store the vector prefix lives in. A page
 * that holds vector folders keeps every key and byte of them; a page that holds none gets none written. Stale folders
 * leave only through the boot sweep (`sweepVectorsAtBoot`), which this file does not run.
 *
 * This documents decided behaviour (a `.bin` carries no vectors, MC-4390) and is not an equality test. Whether an import
 * should clear the folders at once is a product choice that this pin does not make; if it changes, the first test turns
 * red and states the new rule. Labels: both tests are compatibility guards of the current behaviour (no pre-fix base).
 * A fake store's success says nothing about a native store.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { createHash } from 'node:crypto'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { makeDb } from 'src/ts/storage/tests/saveLoopSupport'
import { createWorldKit, settled, sleepReal, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { startStore2, store2Boot } from 'src/ts/storage/tests/store2SaveKit'
import { FakeLockManagerCore, FakeTabLockManagerView } from 'src/ts/storage/tests/fakeWebLocks'
import { importSourceOfBytes } from 'src/ts/importSource'
import type { Store2Session } from 'src/ts/storage/store2/session'
import type { Database } from 'src/ts/storage/database.svelte'
import type { LocalBackupEnd } from 'src/ts/drive/backuplocal'
import { PREFIX } from 'src/ts/process/memory/chroMemory/vectorPersist'
import { MODEL, noiseBytes, writeDamagedFolder, writeForeignFolder } from './rtb/vectorFixtures'

vi.setConfig({ testTimeout: 60_000 })

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

const worlds = createWorldKit({
    parked: h.parked,
    getDb: () => h.db,
    setDb: (db) => { h.db = db },
    nextId: () => ++h.worldCount,
})

type Entry = Record<string, unknown>

const originalLocks = Object.getOwnPropertyDescriptor(window.navigator, 'locks')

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
    h.broadcasts.length = 0
    h.channels.length = 0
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

afterEach(async () => {
    worlds.parkAll()
    vi.doMock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }))
    vi.restoreAllMocks()
    if (originalLocks) {
        Object.defineProperty(window.navigator, 'locks', originalLocks)
    } else {
        Object.defineProperty(window.navigator, 'locks', { value: undefined, configurable: true })
    }
})

interface Page {
    w: World
    alert: typeof import('src/ts/alert')
}

async function openPage(): Promise<Page> {
    const locks = new FakeLockManagerCore()
    Object.defineProperty(window.navigator, 'locks', { value: new FakeTabLockManagerView(locks, 'this'), configurable: true })
    h.db = makeDb('base', ['alpha', 'beta'])
    const k = await startStore2({ db: h.db as unknown as Database })
    const w = await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: store2Boot(k) })
    const stores = await import('src/ts/stores.svelte')
    ;(stores.DBState as { db: unknown }).db = h.db
    h.db = (stores.DBState as { db: unknown }).db as Entry
    const bootActive = await import('src/ts/storage/store2/bootActive')
    const page: Page = { w, alert: await import('src/ts/alert') }
    bootActive.setStore2BootSession({ kind: 'tauri', backend: k.counted.backend, committer: k.committer } as unknown as Store2Session)
    w.pageMode.setPageStorageMode({ kind: 'store2' })
    vi.mocked(page.alert.alertConfirm).mockImplementation(async () => true)
    vi.spyOn(page.alert.alertStore, 'set').mockImplementation(() => { })
    vi.spyOn(window.location, 'reload').mockImplementation(() => { })
    vi.spyOn(window.history, 'replaceState').mockImplementation(() => { })
    w.start()
    await sleepReal(150)
    await settled(w)
    return page
}

const GOLDEN_DIR = path.resolve(process.env.BIN_GOLDENS_DIR ?? path.join(process.cwd(), 'src/ts/drive/tests/binGoldens'))

function golden(name: string): Uint8Array {
    return new Uint8Array(fs.readFileSync(path.join(GOLDEN_DIR, name)))
}

async function importBin(bytes: Uint8Array): Promise<LocalBackupEnd> {
    const { LoadLocalBackup } = await import('src/ts/drive/backuplocal')
    return await LoadLocalBackup(undefined, { source: importSourceOfBytes('backup.bin', bytes), name: 'backup.bin', lastModified: 0 })
}

function vectorKeysOf(page: Page): string[] {
    return page.w.store.keys(PREFIX).sort()
}

function digestOf(bytes: Uint8Array | null): string {
    return bytes === null ? 'absent' : `${bytes.length}:${createHash('sha256').update(bytes).digest('hex')}`
}

/** Every key a write, delete or bulk delete named under the vector prefix after the store had `from` recorded operations. */
function vectorMutations(page: Page, from: number): string[] {
    const named: string[] = []
    for (const op of page.w.store.ops.slice(from)) {
        if (op.kind === 'write' || op.kind === 'delete') {
            named.push(op.key)
        } else if (op.kind === 'deleteMany') {
            named.push(...op.keys)
        }
    }
    return named.filter((key) => key.startsWith(PREFIX))
}

describe.each(['fork-full.bin', 'upstream-full.bin'] as const)('a .bin import of %s and the page\'s vector folders', (name) => {
    test('guard: a page that holds vector folders keeps every key and byte of them, a newer version\'s and a damaged one included', async () => {
        const page = await openPage()
        const store = page.w.store
        // The folders of a page with the engine on, hand-made: the import path never reads or writes them.
        const planted = new Map<string, Uint8Array>([
            [`${PREFIX}seg1/head`, new TextEncoder().encode(JSON.stringify({ f: 'chromemory-vectors', v: 1, g: 1, w: 't', owner: 'o', chat: 'c', model: MODEL, label: 'l', dim: 2, chunks: [1], at: 1 }))],
            [`${PREFIX}seg1/c1`, noiseBytes(4096, 11)],
            [`${PREFIX}seg1/x1`, Uint8Array.of(1, 1, 2, 3)],
        ])
        for (const [key, bytes] of planted) {
            store.plant(key, bytes)
        }
        await writeForeignFolder(store, 'newer-seg')
        await writeDamagedFolder(store, 'damaged-seg')
        const before = new Map(vectorKeysOf(page).map((key) => [key, digestOf(store.peek(key))]))
        expect(before.size).toBe(8)
        const opsBefore = store.ops.length

        const end = await importBin(golden(name))

        expect(end.outcome).toBe('committed')
        expect(store.ops.length).toBeGreaterThan(opsBefore)
        expect(vectorMutations(page, opsBefore)).toEqual([])
        expect(vectorKeysOf(page)).toEqual([...before.keys()])
        for (const [key, digest] of before) {
            expect(digestOf(store.peek(key)), key).toBe(digest)
        }
    })

    test('guard: a page with no vector folder holds none after the import, and no key under the prefix was written', async () => {
        const page = await openPage()
        expect(vectorKeysOf(page)).toEqual([])
        const opsBefore = page.w.store.ops.length

        const end = await importBin(golden(name))

        expect(end.outcome).toBe('committed')
        expect(page.w.store.ops.length).toBeGreaterThan(opsBefore)
        expect(vectorKeysOf(page)).toEqual([])
        expect(vectorMutations(page, opsBefore)).toEqual([])
    })
})
