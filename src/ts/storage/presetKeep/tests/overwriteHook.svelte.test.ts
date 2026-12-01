// @vitest-environment jsdom
// The first-change point of a visit, taken at the first overwrite of the active slot: the real watcher, the real
// `saveCurrentPreset` and the real hook over the real keep store on the memory double.
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    open: undefined as undefined | (() => Promise<unknown>),
    opens: 0,
}))

vi.mock('src/ts/storage/presetKeep/idb', () => ({
    getPresetKeepStore: () => {
        mocks.opens++
        return mocks.open!()
    },
}))
// The factory loads the store helper itself: the glob below pulls the module under test in ahead of this file's own imports.
vi.mock(import('../../../stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    const state = $state({ db: {} as unknown })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
    } as unknown as typeof import('../../../stores.svelte')
})
vi.mock(import('../../../globalApi.svelte'), () => ({
    downloadFile: vi.fn(),
    saveAsset: vi.fn(),
    readImage: vi.fn(),
}) as unknown as typeof import('../../../globalApi.svelte'))
vi.mock('src/ts/alert', () => ({ alertConfirm: async () => false }))

import { DBState } from '../../../stores.svelte'
import { realisticDb } from '../../../drive/tests/rtb/settingsTestKit'
import { changeToPreset, copyPreset, presetFromWorkingSettings, saveCurrentPreset, type Database } from '../../database.svelte'
import { setBeforeActiveSlotOverwrite } from '../../presetOverwriteHook'
import { setLocked } from '../../presetLocks'
import { resetPresetSlotSyncForTests, syncActivePresetSlot, watchActivePreset } from '../../presetSlotSync.svelte'
import { createPresetKeepStore, type PresetKeepStore } from '../adapter'
import { withDeleteSkip } from '../deleting'
import { createMemoryBackend, type MemoryKeepBackend } from '../memory'
import { isPointRow } from '../layout'
import { registerPresetKeepHooks } from '../overwriteHook'

// Resolved by a glob so this file never imports the module directly; its reset clears the open store, the pending timers and the flags.
const autoModules = import.meta.glob<{ resetAutoCaptureForTests?: () => void }>('../autoCapture.ts', { eager: true })

type Plain = Record<string, unknown>

function makeDb(): Database {
    const base = realisticDb()
    const mk = (id: string, name: string, prompt: string) => {
        const preset = presetFromWorkingSettings(base, name, '')
        preset.id = id
        preset.mainPrompt = prompt
        return preset
    }
    base.botPresets = [mk('id-a', 'A', 'm0'), mk('id-b', 'B', 'second'), mk('id-c', 'C', 'third')]
    base.botPresetsId = 0
    base.mainPrompt = 'm0'
    return base
}

let backend: MemoryKeepBackend
let store: PresetKeepStore
let capture: ReturnType<typeof vi.fn>
let stopWatcher: (() => void) | null = null

const db = (): Plain => DBState.db as unknown as Plain
const slotOf = (index: number): Plain => (db().botPresets as Plain[])[index]

async function settle(): Promise<void> {
    for (let round = 0; round < 5; round++) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
}

function pass(): boolean {
    const wrote = syncActivePresetSlot()
    flushSync()
    return wrote
}

async function points(): Promise<{ pid: string; kind: string; name: string; mainPrompt: unknown }[]> {
    const index = await store.readIndex()
    if (!index.ok) {
        throw new Error('the store is unreadable')
    }
    const rows = index.rows.filter(isPointRow)
    return Promise.all(rows.map(async (row) => {
        const body = await store.readPoint(row.pid, row.n)
        return { pid: row.pid, kind: row.kind, name: body?.name ?? '', mainPrompt: body?.slot.mainPrompt }
    }))
}

function start(): void {
    resetPresetSlotSyncForTests()
    DBState.db = makeDb()
    stopWatcher = $effect.root(() => { watchActivePreset() })
    flushSync()
    registerPresetKeepHooks()
}

beforeEach(() => {
    backend = createMemoryBackend()
    const real = createPresetKeepStore(backend)
    capture = vi.fn((...args: Parameters<PresetKeepStore['capture']>) => real.capture(...args))
    store = { ...real, capture } as PresetKeepStore
    mocks.opens = 0
    mocks.open = async () => store
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    stopWatcher?.()
    stopWatcher = null
    setBeforeActiveSlotOverwrite(null)
    Object.values(autoModules).forEach((mod) => mod.resetAutoCaptureForTests?.())
    resetPresetSlotSyncForTests()
    vi.restoreAllMocks()
})

describe('the first overwrite of a visit keeps the visit-start slot', () => {
    test('R11b an edit then a Copy captures one firstChange holding the pre-edit state, and a later overwrite takes none', async () => {
        start()
        db().mainPrompt = 'edited'
        copyPreset(1)
        await settle()
        expect(await points()).toEqual([{ pid: 'id-a', kind: 'firstChange', name: 'A', mainPrompt: 'm0' }])
        expect(pass()).toBe(false)
        db().mainPrompt = 'edited again'
        saveCurrentPreset()
        pass()
        await settle()
        expect(await points()).toHaveLength(1)
    })

    test('R11b a self-switch and the save a switch away starts with each capture the pre-edit state', async () => {
        start()
        db().mainPrompt = 'edited'
        changeToPreset(0)
        await settle()
        expect(await points()).toEqual([{ pid: 'id-a', kind: 'firstChange', name: 'A', mainPrompt: 'm0' }])
    })

    test('R11 an unchanged Copy, an unchanged self-switch and a switch that does not save take no point', async () => {
        start()
        copyPreset(1)
        changeToPreset(0)
        changeToPreset(1, false)
        await settle()
        expect(capture).not.toHaveBeenCalled()
        // The registration warm is the only open.
        expect(mocks.opens).toBe(1)
    })

    test('R11c a save inside the delete-skip scope takes no point', async () => {
        start()
        db().mainPrompt = 'edited'
        withDeleteSkip('id-a', () => saveCurrentPreset())
        await settle()
        expect(capture).not.toHaveBeenCalled()
    })

    test('R11e a change only in a locked group takes no point', async () => {
        start()
        setLocked(DBState.db, 'sampling', true)
        flushSync()
        db().temperature = 0.01
        saveCurrentPreset()
        await settle()
        expect(capture).not.toHaveBeenCalled()
    })

    test('R12a a pass then a Copy: one point, from the pass', async () => {
        start()
        db().mainPrompt = 'edited'
        expect(pass()).toBe(true)
        copyPreset(1)
        await settle()
        expect(await points()).toEqual([{ pid: 'id-a', kind: 'firstChange', name: 'A', mainPrompt: 'm0' }])
        expect(slotOf(0).mainPrompt).toBe('edited')
    })

    test('R11f a preset deleted while the store opens is not in the live ids of the capture', async () => {
        let open!: (value: unknown) => void
        mocks.open = () => new Promise((resolve) => { open = resolve })
        start()
        db().mainPrompt = 'edited'
        saveCurrentPreset()
        ;(db().botPresets as Plain[]).splice(2, 1)
        open(store)
        await settle()
        expect(capture).toHaveBeenCalledTimes(1)
        const opts = capture.mock.calls[0][1] as { liveIds: ReadonlySet<string> }
        expect([...opts.liveIds].sort()).toEqual(['id-a', 'id-b'])
    })

    test('R11g a failed capture leaves the flag taken: the next overwrite takes no point', async () => {
        capture = vi.fn(() => Promise.reject(new Error('io')))
        store = { ...store, capture } as PresetKeepStore
        start()
        db().mainPrompt = 'edited'
        saveCurrentPreset()
        await settle()
        db().mainPrompt = 'edited more'
        saveCurrentPreset()
        await settle()
        expect(capture).toHaveBeenCalledTimes(1)
        expect(await points()).toEqual([])
    })

    test('a store that cannot open takes no point and breaks nothing', async () => {
        mocks.open = async () => null
        start()
        db().mainPrompt = 'edited'
        saveCurrentPreset()
        await settle()
        expect(slotOf(0).mainPrompt).toBe('edited')
        expect(capture).not.toHaveBeenCalled()
    })
})
