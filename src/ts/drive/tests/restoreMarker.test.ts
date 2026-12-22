/**
 * The interrupted-restore marker module (`restoreMarker.ts`): the key, the presence-only contract, the ownership rule, the
 * boot check and the bounds, over the in-memory byte store of the restore tests. A memory store says nothing about the native
 * store; the boot and the shells are covered by `restoreMarkerBoot.svelte.test.ts` and `restoreMarkerRuns.svelte.test.ts`.
 *
 * Labels: every row is a post-fix behaviour test of a new module (the pre-fix base has no module to fail), each naming the
 * scratch mutant it turns red on.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import type { BusyHandle } from 'src/ts/process/memory/busyActions'
import type { ReadResult } from 'src/ts/storage/store/contract'
import { MemoryByteStore } from './rtb/rtbInstallFixtures'

const KEY = 'derived/restore-interrupted/restore.flag'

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

const notices = vi.hoisted(() => [] as string[])
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: (text: string) => { notices.push(text) } }))

type Marker = typeof import('src/ts/drive/restoreMarker')

interface World {
    marker: Marker
    store: MemoryByteStore
    pageMode: typeof import('src/ts/storage/pageStorageMode')
}

/** A fresh module graph over a fresh store injected as the page's store of the given kind (none: injected without a kind). */
async function load(kind: 'tauri' | 'node' | null = 'tauri', store: MemoryByteStore = new MemoryByteStore(), mode: 'store2' | 'read-only' = 'store2'): Promise<World> {
    vi.resetModules()
    const appStore = await import('src/ts/storage/store/appStore')
    appStore.injectAppStore(store, kind)
    const pageMode = await import('src/ts/storage/pageStorageMode')
    pageMode.setPageStorageMode(mode === 'store2' ? { kind: 'store2' } : { kind: 'read-only', reason: 'backend-unavailable' })
    return { marker: await import('src/ts/drive/restoreMarker'), store, pageMode }
}

/** A busy handle is only compared by identity here, so each call makes a new one. */
const handle = (): BusyHandle => ({ kind: 'backupLoad', end: () => { } })

beforeEach(() => {
    notices.length = 0
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
})

const never = (): Promise<never> => new Promise<never>(() => { })

describe('the key and the bytes', () => {
    test('the key is the one shipped path, and the set writes only it, with a fixed ASCII constant that names nothing (M31 second key, M15 payload)', async () => {
        const { marker, store } = await load()
        expect(marker.RESTORE_INTERRUPTED_KEY).toBe(KEY)
        await marker.markRestoreStarted(handle())
        expect([...store.files.keys()]).toEqual([KEY])
        const text = new TextDecoder().decode(store.files.get(KEY))
        expect(text).toMatch(/^[ -~]+$/)
        expect(text).not.toMatch(/[0-9]|content:|\/|\\|\./)
        expect(store.log.filter((entry) => entry.startsWith('write:'))).toEqual([`write:${KEY}`])
    })
})

describe('the owner rule', () => {
    test('only the run that set the marker deletes it; another run ending leaves it (M5 clear without the owner check)', async () => {
        const { marker, store } = await load()
        const first = handle()
        const other = handle()
        await marker.markRestoreStarted(first)
        await marker.markRestoreEnded(other)
        expect(store.files.has(KEY)).toBe(true)
        await marker.markRestoreEnded(first)
        expect(store.files.has(KEY)).toBe(false)
        // A second end of the same run is a no-op, never a delete of a later owner's marker.
        const later = handle()
        await marker.markRestoreStarted(later)
        await marker.markRestoreEnded(first)
        expect(store.files.has(KEY)).toBe(true)
    })

    test('a run whose set failed is not an owner: an older marker stays when it ends (M18 a failed set still owns)', async () => {
        const store = new MemoryByteStore({ failWrite: () => new Error('scratch: write failed') }, { [KEY]: new TextEncoder().encode('older') })
        const { marker } = await load('tauri', store)
        const run = handle()
        await expect(marker.markRestoreStarted(run)).resolves.toBeUndefined()
        await marker.markRestoreEnded(run)
        expect(store.files.has(KEY)).toBe(true)
    })

    test('the Node server does no marker I/O (M11 kind gate dropped)', async () => {
        const { marker, store } = await load('node')
        const run = handle()
        await marker.markRestoreStarted(run)
        await marker.markRestoreEnded(run)
        await marker.clearAdoptedRestoreMarker()
        await marker.restoreInterruptedAtBoot(['none'])
        expect(store.log).toEqual([])
        expect(notices).toEqual([])
    })

    test('a store injected without a kind never hangs the run: the set logs and the run proceeds as a non-owner', async () => {
        const { marker, store } = await load(null)
        await expect(marker.markRestoreStarted(handle())).resolves.toBeUndefined()
        expect(store.log).toEqual([])
    })

    test('the follower clears an adopted marker only while no live owner exists (M12)', async () => {
        const { marker, store } = await load()
        store.files.set(KEY, new TextEncoder().encode('adopted'))
        const owner = handle()
        await marker.markRestoreStarted(owner)
        await marker.clearAdoptedRestoreMarker()
        expect(store.files.has(KEY)).toBe(true)
        await marker.markRestoreEnded(owner)
        store.files.set(KEY, new TextEncoder().encode('adopted'))
        await marker.clearAdoptedRestoreMarker()
        expect(store.files.has(KEY)).toBe(false)
    })

    test('the last adopter to end deletes the marker, and only when one showed the text: an earlier end leaves it', async () => {
        const { marker, store } = await load()
        store.files.set(KEY, new TextEncoder().encode('adopted'))
        const first = marker.adoptRestoreMarker()
        const second = marker.adoptRestoreMarker()
        await first.end('shown')
        expect(store.files.has(KEY)).toBe(true)
        await second.end('shown')
        expect(store.files.has(KEY)).toBe(false)
    })

    test('an adopter that ended without the text keeps the marker, and the next launch round starts clean', async () => {
        const { marker, store } = await load()
        store.files.set(KEY, new TextEncoder().encode('adopted'))
        const first = marker.adoptRestoreMarker()
        const second = marker.adoptRestoreMarker()
        await first.end('kept')
        await second.end('shown')
        expect(store.files.has(KEY)).toBe(true)
        // The flags reset once the set emptied: a later round with one shown adopter deletes.
        await marker.adoptRestoreMarker().end('shown')
        expect(store.files.has(KEY)).toBe(false)
    })

    test('adopters that all ended neutral delete nothing, and a hold keeps an early shown end from deleting until it is released', async () => {
        const { marker, store } = await load()
        store.files.set(KEY, new TextEncoder().encode('adopted'))
        await marker.adoptRestoreMarker().end('none')
        expect(store.files.has(KEY)).toBe(true)
        const release = marker.holdAdoptedClears()
        await marker.adoptRestoreMarker().end('shown')
        expect(store.files.has(KEY)).toBe(true)
        release()
        await vi.waitFor(() => { expect(store.files.has(KEY)).toBe(false) })
    })

    test('an adopter ends once: a second end of the same adopter changes nothing (idempotent end)', async () => {
        const { marker, store } = await load()
        store.files.set(KEY, new TextEncoder().encode('adopted'))
        const first = marker.adoptRestoreMarker()
        const second = marker.adoptRestoreMarker()
        await first.end('shown')
        await first.end('shown')
        expect(store.files.has(KEY)).toBe(true)
        await second.end('shown')
        expect(store.files.has(KEY)).toBe(false)
    })

    test('the last adopter leaves the marker while a live owner exists', async () => {
        const { marker, store } = await load()
        const owner = handle()
        await marker.markRestoreStarted(owner)
        const first = marker.adoptRestoreMarker()
        const second = marker.adoptRestoreMarker()
        await first.end('shown')
        await second.end('shown')
        expect(store.files.has(KEY)).toBe(true)
    })

    test('set and delete run in the order requested even when the write is slow (one chain)', async () => {
        const store = new MemoryByteStore()
        const realWrite = store.write.bind(store)
        let release: () => void = () => { }
        const gate = new Promise<void>((resolve) => { release = resolve })
        store.write = async (key, bytes, condition) => {
            await gate
            return realWrite(key, bytes, condition)
        }
        const { marker } = await load('tauri', store)
        const run = handle()
        const started = marker.markRestoreStarted(run)
        const ended = marker.markRestoreEnded(run)
        release()
        await Promise.all([started, ended])
        expect(store.log.filter((entry) => entry.includes(KEY))).toEqual([`write:${KEY}`, `delete:${KEY}`])
        expect(store.files.has(KEY)).toBe(false)
    })

    test('a stuck store cannot hold a restore past the bound: the set gives up after 3 s and the run goes on as a non-owner', async () => {
        vi.useFakeTimers()
        const store = new MemoryByteStore()
        store.write = () => never()
        const { marker } = await load('tauri', store)
        let settled = false
        const set = marker.markRestoreStarted(handle()).then(() => { settled = true })
        await vi.advanceTimersByTimeAsync(2_999)
        expect(settled).toBe(false)
        await vi.advanceTimersByTimeAsync(2)
        await set
        expect(settled).toBe(true)
    })
})

describe('the boot check', () => {
    test.each([
        ['garbage bytes', new Uint8Array([0xff, 0xfe, 0x00, 0x01])],
        ['empty bytes', new Uint8Array(0)],
        ['one MiB of bytes', new Uint8Array(1 << 20)],
    ])('%s count as present: the text is queued once and the key is deleted (M9, M16)', async (_name, bytes) => {
        const { marker, store } = await load('tauri', new MemoryByteStore({}, { [KEY]: bytes }))
        await marker.restoreInterruptedAtBoot(['none'])
        expect(notices).toEqual([language.nativeImportReattachDone])
        expect(store.files.has(KEY)).toBe(false)
        await marker.restoreInterruptedAtBoot(['none'])
        expect(notices).toHaveLength(1)
    })

    test('an absent key shows nothing', async () => {
        const { marker, store } = await load()
        await marker.restoreInterruptedAtBoot(['none', 'closed'])
        expect(notices).toEqual([])
        expect(store.log.filter((entry) => entry.startsWith('delete:'))).toEqual([])
    })

    test('a read that throws shows nothing and keeps the key (M9 read failure treated as unreadable)', async () => {
        const store = new MemoryByteStore({ failRead: () => new Error('scratch: read failed') }, { [KEY]: new TextEncoder().encode('x') })
        const { marker } = await load('tauri', store)
        await marker.restoreInterruptedAtBoot(['none'])
        expect(notices).toEqual([])
        expect(store.files.has(KEY)).toBe(true)
    })

    test('a read that never answers is given up after 3 s: no text, key kept', async () => {
        vi.useFakeTimers()
        const store = new MemoryByteStore({}, { [KEY]: new TextEncoder().encode('x') })
        store.read = (): Promise<ReadResult> => never()
        const { marker } = await load('tauri', store)
        const check = marker.restoreInterruptedAtBoot(['none'])
        await vi.advanceTimersByTimeAsync(3_001)
        await check
        expect(notices).toEqual([])
        expect(store.files.has(KEY)).toBe(true)
    })

    test.each([
        ['a followed slot', ['following'] as const],
        ['a slot whose status failed', ['status-failed'] as const],
        ['one followed slot among two', ['none', 'following'] as const],
    ])('%s: no read, no text, no delete (M4 following ignored, M8 status-failed as none, M26)', async (_name, slots) => {
        const { marker, store } = await load('tauri', new MemoryByteStore({}, { [KEY]: new TextEncoder().encode('x') }))
        await marker.restoreInterruptedAtBoot(slots)
        expect(store.log).toEqual([])
        expect(notices).toEqual([])
        expect(store.files.has(KEY)).toBe(true)
    })

    test('a read-only page neither reads, shows nor deletes (M10)', async () => {
        const { marker, store } = await load('tauri', new MemoryByteStore({}, { [KEY]: new TextEncoder().encode('x') }), 'read-only')
        await marker.restoreInterruptedAtBoot(['none'])
        expect(store.log).toEqual([])
        expect(notices).toEqual([])
    })

    test('a restore that sets its marker while the read is gated keeps it: no text, no delete (M12 live owner ignored)', async () => {
        const store = new MemoryByteStore({}, { [KEY]: new TextEncoder().encode('older') })
        const realRead = store.read.bind(store)
        let release: () => void = () => { }
        const gate = new Promise<void>((resolve) => { release = resolve })
        store.read = async (key) => {
            await gate
            return realRead(key)
        }
        const { marker } = await load('tauri', store)
        const check = marker.restoreInterruptedAtBoot(['none'])
        const run = handle()
        await marker.markRestoreStarted(run)
        release()
        await check
        expect(notices).toEqual([])
        expect(store.files.has(KEY)).toBe(true)
        await marker.markRestoreEnded(run)
        expect(store.files.has(KEY)).toBe(false)
    })
})
