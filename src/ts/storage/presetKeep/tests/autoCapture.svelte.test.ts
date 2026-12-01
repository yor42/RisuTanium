// @vitest-environment jsdom
// The automatic captures over the real save pass, Studio adapter, preset switch, restore and delete flows, the real
// keep store on the memory double and fake timers: the first writing pass of a visit, the first Studio write into a
// preset that is not active, the ten-minute quiet point and the equality skip. The module under test is reached only
// through a glob and the registration, so on a base without it these cases fail on their own assertions.
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database, botPreset } from 'src/ts/storage/database.svelte'
import type { RisuEnvironmentLabel } from 'src/ts/platform'

//#region module mocks

const mocks = vi.hoisted(() => ({
    open: undefined as undefined | (() => Promise<unknown>),
    opens: 0,
}))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock(import('src/ts/globalApi.svelte'), async () => {
    const stub: Record<string, unknown> = {
        forageStorage: { keys: vi.fn(async () => []), getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) },
        getFileSrc: vi.fn(async (loc: string) => `data:mock-image;loc=${loc}`),
        checkCharOrder: vi.fn(),
        requiresFullEncoderReload: { state: false },
        AppendableBuffer: class {}, VirtualWriter: class {}, LocalWriter: class {}, BlankWriter: class {},
        downloadFile: vi.fn(), saveAsset: vi.fn(), readImage: vi.fn(), toGetter: vi.fn((o: unknown) => o),
        aiWatermarkingLawApplies: vi.fn(() => false), aiLawApplies: vi.fn(() => false),
        hubURL: '',
    }
    return new Proxy(stub, {
        get: (t, k) => (k in t ? t[k as string] : k === 'then' ? undefined : vi.fn()),
        has: () => true,
    }) as unknown as typeof import('src/ts/globalApi.svelte')
})

// The factories load the store helper themselves: the glob below pulls the module under test in ahead of this file's own imports.
vi.mock(import('src/ts/alert'), async () => {
    const { writable } = await import('svelte/store')
    const stub: Record<string, unknown> = {
        alertConfirm: async () => true,
        alertError: vi.fn(),
        alertStore: writable({ type: 'none', msg: '' }),
    }
    return new Proxy(stub, {
        get: (t, k) => (k in t ? t[k as string] : k === 'then' ? undefined : vi.fn()),
        has: () => true,
    }) as unknown as typeof import('src/ts/alert')
})

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false, isNodeServer: false, isIOS: () => false,
    getDetailedOSLabel: vi.fn(async () => 'test-os'), getFallbackOSLabel: vi.fn(() => 'test-os'),
    getRisuEnvironmentLabel: vi.fn((): RisuEnvironmentLabel => 'web'),
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(),
    remove: vi.fn(), readDir: vi.fn(async () => []), BaseDirectory: { AppData: 0 },
}))

vi.mock('src/ts/tokenizer', () => ({ tokenizeAccurate: vi.fn(async () => 0) }))

vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(0),
        MobileGUIStack: writable([]), CharEmotion: writable(new Map()),
        OpenRealmStore: writable({ isOpen: false }), MobileSearch: writable(''),
        alertStore: writable({ type: 'none', msg: '' }),
        selIdState: { selId: -1, state: -1 }, SettingsMenuIndex: writable(0), ShowRealmFrameStore: writable(false),
        settingsOpen: writable(false), botMakerMode: writable(false), DynamicGUI: writable(false),
        sideBarClosing: writable(false), sideBarStore: writable({ tab: 0 }), PlaygroundStore: writable({ open: false }),
        QuickSettings: writable([]), additionalHamburgerMenu: writable([]), CharConfigSubMenu: writable(0),
        MobileGUI: writable(false), hypaV3ModalOpen: writable(false), ReloadGUIPointer: writable(0),
        bookmarkListOpen: writable(false), alertGenerationInfoStore: writable(null),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock('src/ts/storage/presetKeep/idb', () => ({
    getPresetKeepStore: () => {
        mocks.opens++
        return mocks.open!()
    },
}))
// The parser's module-level effect reads selIdState while the stores module is still initialising; these tests never parse.
vi.mock('src/ts/parser/parser.svelte', () => ({
    hasher: vi.fn((s: string) => s),
    risuChatParser: vi.fn((text: string) => text ?? ''),
    assetRegex: /{{asset:[^}]+}}/g,
}))
vi.mock('src/ts/parser/chatML', () => ({ parseChatML: vi.fn(() => []) }))

//#endregion

import { realisticDb } from 'src/ts/drive/tests/rtb/settingsTestKit'
import { changeToPreset, copyPreset, presetFromWorkingSettings } from 'src/ts/storage/database.svelte'
import { rebaselineActivePreset, resetPresetSlotSyncForTests, syncActivePresetSlot, watchActivePreset } from 'src/ts/storage/presetSlotSync.svelte'
import { beforeInactivePresetWrite, setBeforeActiveSlotOverwrite } from 'src/ts/storage/presetOverwriteHook'
import { DBState } from 'src/ts/stores.svelte'
import { presetAdapter } from 'src/ts/studio/edit/presetTarget'
import { deletePresetById } from 'src/ts/studio/presetListActions'
import { createPresetKeepStore, type PresetKeepStore } from '../adapter'
import { isPointRow } from '../layout'
import { createMemoryBackend, type MemoryKeepBackend } from '../memory'
import { registerPresetKeepHooks } from '../overwriteHook'
import { restorePresetPoint } from '../restorePoint'
import { restoreFromTrash } from '../trashRestore'

// Resolved by a glob so this file never imports the module directly; on a base without it the glob is empty.
const autoModules = import.meta.glob<{ resetAutoCaptureForTests?: () => void }>('../autoCapture.ts', { eager: true })

type Plain = Record<string, unknown>
type View = [string, unknown][]

const QUIET = 600_000

function makeDb(): Database {
    const base = realisticDb()
    const mk = (id: string, name: string, prompt: string) => {
        const preset = presetFromWorkingSettings(base, name, '')
        preset.id = id
        preset.mainPrompt = prompt
        return preset
    }
    base.botPresets = [mk('id-a', 'A', 'm0'), mk('id-b', 'B', 'm0'), mk('id-c', 'C', 'c0')]
    base.botPresetsId = 0
    base.mainPrompt = 'm0'
    return base
}

let backend: MemoryKeepBackend
let real: PresetKeepStore
let store: PresetKeepStore
let capture: PresetKeepStore['capture']
let stopWatcher: (() => void) | null = null

const db = (): Plain => DBState.db as unknown as Plain
const slotOf = (index: number): Plain => (db().botPresets as Plain[])[index]

/** Five rounds of an empty timer advance: each yields a macrotask, so the memory double's promise chains complete. */
async function settle(): Promise<void> {
    for (let round = 0; round < 5; round++) {
        await vi.advanceTimersByTimeAsync(0)
    }
}

async function advance(ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms)
    await settle()
}

function pass(): boolean {
    const wrote = syncActivePresetSlot()
    flushSync()
    return wrote
}

function start(): void {
    resetPresetSlotSyncForTests()
    DBState.db = makeDb()
    stopWatcher = $effect.root(() => { watchActivePreset() })
    flushSync()
    registerPresetKeepHooks()
}

/** The stored points of one preset in n order, with their kind, n and the main prompt they hold. */
async function pointsOf(pid: string): Promise<{ n: number; kind: string; mainPrompt: unknown }[]> {
    const index = await real.readIndex()
    if (!index.ok) {
        throw new Error('the store is unreadable')
    }
    const rows = index.rows.filter(isPointRow).filter((row) => row.pid === pid).sort((a, b) => a.n - b.n)
    return Promise.all(rows.map(async (row) => {
        const body = await real.readPoint(row.pid, row.n)
        return { n: row.n, kind: row.kind, mainPrompt: body?.slot.mainPrompt }
    }))
}

async function viewOf(pid: string): Promise<View> {
    return (await pointsOf(pid)).map((point) => [point.kind, point.mainPrompt])
}

const editA = (value: string): void => { db().mainPrompt = value }

function writeStudio(id: string, value: string): boolean {
    return presetAdapter.write(id, [{ op: 'set', path: 'presetMainPrompt', value: { had: true, value } }])
}

/** The count of automatic-capture loss records; the ring is module-wide and capped, so a full ring would hide a delta. */
function lossRecords(): number {
    const records = window.__risuTaniumErrors ?? []
    expect(records.length).toBeLessThan(50)
    return records.filter((record) => record.site === 'presetKeep.auto').length
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    backend = createMemoryBackend()
    real = createPresetKeepStore(backend)
    capture = vi.fn((...args: Parameters<PresetKeepStore['capture']>) => real.capture(...args))
    store = { ...real, capture: (...args) => capture(...args) } as PresetKeepStore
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
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('the first writing pass of a visit', () => {
    test('R12a one firstChange point holds the pre-edit slot; later passes of the visit add none', async () => {
        start()
        await settle()
        editA('m1')
        expect(pass()).toBe(true)
        await settle()
        expect(await viewOf('id-a')).toEqual([['firstChange', 'm0']])
        editA('m2')
        expect(pass()).toBe(true)
        await settle()
        expect(await viewOf('id-a')).toEqual([['firstChange', 'm0']])
    })

    test('R12b a Copy takes the flag first: a later writing pass stores no point of its own', async () => {
        start()
        await settle()
        editA('m1')
        copyPreset(1)
        await settle()
        editA('m2')
        expect(pass()).toBe(true)
        await settle()
        expect(await viewOf('id-a')).toEqual([['firstChange', 'm0']])
    })

    test('R13 with the store warm, the capture run is created during the pass and the pass opens nothing', async () => {
        start()
        await settle()
        const runs = backend.runs.length
        const opens = mocks.opens
        editA('m1')
        expect(pass()).toBe(true)
        expect(backend.runs.length - runs).toBe(1)
        editA('m2')
        expect(pass()).toBe(true)
        expect(pass()).toBe(false)
        expect(backend.runs.length - runs).toBe(1)
        expect(mocks.opens).toBe(opens)
        await settle()
    })

    test('R12h with the store not yet open, the hand-out is kept as it stood at the pass', async () => {
        mocks.open = async () => null
        start()
        await settle()
        let release: ((value: PresetKeepStore) => void) | undefined
        mocks.open = () => new Promise<PresetKeepStore>((resolve) => { release = resolve })
        editA('m1')
        expect(pass()).toBe(true)
        slotOf(0).mainPrompt = 'm9'
        release?.(store)
        await settle()
        expect(await viewOf('id-a')).toEqual([['firstChange', 'm0']])
    })

    test('RW1 a rejected ready-store capture is retried once and the point is kept', async () => {
        start()
        await settle()
        let calls = 0
        capture = vi.fn((...args: Parameters<PresetKeepStore['capture']>) => (calls++ === 0 ? Promise.reject(new Error('io')) : real.capture(...args)))
        editA('m1')
        pass()
        await settle()
        expect(await viewOf('id-a')).toEqual([['firstChange', 'm0']])
        expect(capture).toHaveBeenCalledTimes(2)
    })

    test('RW2 a store that cannot open keeps the edit, takes no point and records the loss', async () => {
        mocks.open = async () => null
        start()
        await settle()
        const before = lossRecords()
        editA('m1')
        expect(pass()).toBe(true)
        await settle()
        expect(slotOf(0).mainPrompt).toBe('m1')
        expect(await pointsOf('id-a')).toEqual([])
        expect(lossRecords() - before).toBe(1)
    })
})

describe('the first Studio write into a preset that is not active', () => {
    test('R12d the first write stores the pre-edit slot, the second stores nothing', async () => {
        start()
        await settle()
        expect(writeStudio('id-b', 'm1')).toBe(true)
        expect(writeStudio('id-b', 'm2')).toBe(true)
        await settle()
        expect(await viewOf('id-b')).toEqual([['firstChange', 'm0']])
    })

    test('R12i a quiet capture and a later write that wait for the same open store do not both store the live slot', async () => {
        mocks.open = async () => null
        start()
        await settle()
        const before = lossRecords()
        writeStudio('id-b', 'm1')
        let resolve!: (value: PresetKeepStore) => void
        const shared = new Promise<PresetKeepStore>((done) => { resolve = done })
        mocks.open = () => shared
        await advance(QUIET)
        writeStudio('id-b', 'm2')
        resolve(store)
        await settle()
        expect(await viewOf('id-b')).toEqual([['quiet', 'm1']])
        expect(lossRecords() - before).toBe(1)
    })

    test('R12f-q a quiet capture that fails frees the flag, so the next write stores again', async () => {
        start()
        await settle()
        writeStudio('id-b', 'm1')
        await settle()
        expect(await viewOf('id-b')).toEqual([['firstChange', 'm0']])
        capture = vi.fn((...args: Parameters<PresetKeepStore['capture']>) =>
            args[0].some((entry) => entry.kind === 'quiet' && entry.pid === 'id-b') ? Promise.reject(new Error('io')) : real.capture(...args))
        await advance(QUIET)
        capture = vi.fn((...args: Parameters<PresetKeepStore['capture']>) => real.capture(...args))
        writeStudio('id-b', 'm2')
        await settle()
        expect(await viewOf('id-b')).toEqual([['firstChange', 'm0'], ['firstChange', 'm1']])
    })

    test('R12f-s a switch into the preset frees the flag, so its next non-active write stores again', async () => {
        start()
        await settle()
        writeStudio('id-b', 'm1')
        await settle()
        expect(await viewOf('id-b')).toEqual([['firstChange', 'm0']])
        const old = $state.snapshot(DBState.db) as Database
        changeToPreset(1)
        flushSync()
        DBState.db = old
        flushSync()
        writeStudio('id-b', 'm2')
        await settle()
        expect(await viewOf('id-b')).toEqual([['firstChange', 'm0'], ['firstChange', 'm1']])
    })

    test('R12f-r a restore frees the flag, so the next write stores a new first change', async () => {
        start()
        await settle()
        writeStudio('id-b', 'm1')
        await settle()
        const first = await pointsOf('id-b')
        expect(first.map((point) => [point.kind, point.mainPrompt])).toEqual([['firstChange', 'm0']])
        expect(await restorePresetPoint('id-b', first[0].n)).toEqual({ ok: true })
        writeStudio('id-b', 'm2')
        await settle()
        expect(await viewOf('id-b')).toEqual([['firstChange', 'm0'], ['beforeRestore', 'm1'], ['firstChange', 'm0']])
    })
})

describe('the Studio first-write hook inside an effect', () => {
    test('E4 the capture copy reads the slot untracked: a later field change does not re-run the effect', async () => {
        start()
        await settle()
        const slot = slotOf(1)
        let runs = 0
        const stop = $effect.root(() => {
            $effect(() => {
                runs++
                beforeInactivePresetWrite('id-b', slot)
            })
        })
        flushSync()
        expect(runs).toBe(1)
        slot.mainPrompt = 'changed'
        flushSync()
        expect(runs).toBe(1)
        stop()
        await settle()
        expect(await viewOf('id-b')).toEqual([['firstChange', 'm0']])
    })
})

describe('the quiet point', () => {
    const quietCount = async (pid: string): Promise<number> => (await viewOf(pid)).filter(([kind]) => kind === 'quiet').length

    test('RQ1 it fires ten minutes after the last write, not earlier, and each write restarts the timer', async () => {
        start()
        await settle()
        writeStudio('id-b', 'm1')
        await advance(QUIET - 1)
        expect(await quietCount('id-b')).toBe(0)
        await advance(1)
        expect(await quietCount('id-b')).toBe(1)
        writeStudio('id-b', 'm2')
        await advance(540_000)
        writeStudio('id-b', 'm3')
        await advance(QUIET - 1)
        expect(await quietCount('id-b')).toBe(1)
        await advance(1)
        expect(await quietCount('id-b')).toBe(2)
    })

    test('RQ2 the preset\'s own switch-out and switch-in cancel it', async () => {
        start()
        await settle()
        editA('m1')
        pass()
        changeToPreset(1)
        flushSync()
        await advance(QUIET)
        expect(await quietCount('id-a')).toBe(0)

        changeToPreset(1)
        flushSync()
        writeStudio('id-a', 'm5')
        changeToPreset(0)
        flushSync()
        await advance(QUIET)
        expect(await quietCount('id-a')).toBe(0)
    })

    test('RQ2b another preset\'s switch leaves it pending', async () => {
        start()
        await settle()
        writeStudio('id-b', 'm1')
        changeToPreset(2)
        flushSync()
        await advance(QUIET)
        expect(await quietCount('id-b')).toBe(1)
    })

    test('RQ2c a switch that does not save cancels it too', async () => {
        start()
        await settle()
        editA('m1')
        pass()
        changeToPreset(1, false)
        flushSync()
        await advance(QUIET)
        expect(await quietCount('id-a')).toBe(0)
    })

    test('RQ3 a delete cancels it, and restoring the preset from the trash does not bring it back', async () => {
        start()
        await settle()
        writeStudio('id-b', 'm1')
        expect((await deletePresetById('id-b')).ok).toBe(true)
        expect((await restoreFromTrash('id-b')).ok).toBe(true)
        await advance(QUIET)
        expect(await quietCount('id-b')).toBe(0)
    })

    test('RQ4 the active preset keeps its working state, and a free flag adds the pre-edit point first', async () => {
        start()
        await settle()
        editA('m1')
        pass()
        editA('m2')
        await advance(QUIET)
        expect(await viewOf('id-a')).toEqual([['firstChange', 'm0'], ['quiet', 'm2']])
        editA('m3')
        pass()
        rebaselineActivePreset()
        editA('m4')
        await advance(QUIET)
        expect(await viewOf('id-a')).toEqual([['firstChange', 'm0'], ['quiet', 'm2'], ['firstChange', 'm3'], ['quiet', 'm4']])
    })

    test('RQ5 a restore cancels it', async () => {
        start()
        await settle()
        const seed = await real.capture([{ pid: 'id-a', kind: 'manual', name: 'A', slot: { ...slotOf(0), mainPrompt: 'seed' } as unknown as botPreset }], { now: 1, liveIds: new Set(['id-a', 'id-b', 'id-c']), protect: [] })
        if (!seed.ok) {
            throw new Error('seed failed')
        }
        editA('m1')
        pass()
        expect(await restorePresetPoint('id-a', seed.written[0].n)).toEqual({ ok: true })
        await advance(QUIET)
        expect(await quietCount('id-a')).toBe(0)
    })

    test('RQ6 a tap on the active preset keeps it pending', async () => {
        start()
        await settle()
        editA('m1')
        pass()
        changeToPreset(0)
        flushSync()
        await advance(QUIET)
        expect(await quietCount('id-a')).toBe(1)
    })

    test('RQ7 the delete of the active preset leaves the other preset\'s timer cancelled by the switch sequence', async () => {
        start()
        await settle()
        writeStudio('id-b', 'm1')
        expect((await deletePresetById('id-a')).ok).toBe(true)
        await advance(QUIET)
        expect(await quietCount('id-b')).toBe(0)
    })
})

describe('the equality skip', () => {
    test('R12g the hand-out after a switch back equals the stored quiet point and is not stored again', async () => {
        start()
        await settle()
        editA('m1')
        pass()
        await advance(QUIET)
        changeToPreset(1)
        flushSync()
        changeToPreset(0)
        flushSync()
        editA('m2')
        pass()
        await settle()
        expect(await viewOf('id-a')).toEqual([['firstChange', 'm0'], ['quiet', 'm1']])
    })
})
