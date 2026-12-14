/**
 * Two rows that have no real-rig form: Cancel between owners with archiving off (T5-N7) and the page-without-saving and
 * plugin-storage reads (T5-N20 / G1). They run over the real reader and restore on an in-memory page store (legacy units),
 * the real quiet access and the real character save marks, with a stand-in residency and a stand-in save loop (a request is
 * a mark, a commit is the callback set running). The archived-character rows that need the residency, the put-back and the
 * save loop (N10b, N11, N16 to N19, N34, B2) run over the real store2 rig in `runPutBackReal.svelte.test.ts`. A pass here
 * says nothing about a native backend.
 *
 * Labels: new behaviour; each test names the rule whose removal turns it red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import { compressSync } from 'fflate'

//#region module mocks

const h = vi.hoisted(() => ({
    units: new Map<string, Uint8Array>(),
    /** Runs while a unit is read: `(key, readsOfThatKey)`. */
    onRead: null as ((key: string, count: number) => void) | null,
    reads: new Map<string, number>(),
    commits: [] as Array<() => void>,
    marks: 0,
    committed: 0,
    stopped: false,
    auto: true,
    onCommit: null as (() => void) | null,
    verdicts: new Map<string, 'clean' | 'dirty' | 'unknown'>(),
    unsavable: new Set<string>(),
    normal: [] as string[],
    errors: [] as string[],
    confirm: [] as string[],
}))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: true,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/storage/store/appStore'), async () => {
    const { createForageBackedStore } = await import('src/ts/storage/tests/forageBackedStore')
    const store = createForageBackedStore({
        getItem: async (key) => {
            const count = (h.reads.get(key) ?? 0) + 1
            h.reads.set(key, count)
            h.onRead?.(key, count)
            return h.units.get(key) ?? null
        },
        setItem: async (key, value) => { h.units.set(key, value) },
        keys: async () => Array.from(h.units.keys()),
        removeItem: async (key) => { h.units.delete(key) },
    })
    return { getAppStore: async () => store } as unknown as typeof import('src/ts/storage/store/appStore')
})

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as import('src/ts/storage/database.svelte').Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        frozenSaveKeysStore: writable([]),
        savingStoppedReason: writable(''),
        alertStore: writable({ type: 'none', msg: '' }),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    afterNextSaveCommit: (callback: () => void) => { h.commits.push(callback) },
    isSaveClean: () => false,
    getSaveMarkCount: () => h.marks,
    getCommittedSaveMarkCount: () => h.committed,
    isSavingStopped: () => h.stopped,
    onSavingStopped: () => () => {},
    requestSaveNow: () => {},
    saveAsset: async () => 'assets/none.jpg',
    isCharacterUnsavable: (chaId: string) => h.unsavable.has(chaId),
    moduleCommitVerdict: () => 'saved',
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock(import('src/ts/process/chatOrigin'), () => ({
    isWriting: () => false,
}) as unknown as typeof import('src/ts/process/chatOrigin'))

vi.mock(import('src/ts/process/index.svelte'), () => ({
    doingChat: writable(false),
}) as unknown as typeof import('src/ts/process/index.svelte'))

vi.mock(import('src/ts/alert'), () => ({
    alertConfirm: vi.fn(async (message: string) => { h.confirm.push(message); return false }),
    alertError: vi.fn((message: string) => { h.errors.push(message) }),
    alertWait: vi.fn(),
    alertClear: vi.fn(),
    alertNormal: vi.fn((message: string) => { h.normal.push(message) }),
    alertToast: vi.fn((message: string) => { h.normal.push(message) }),
    waitAlert: vi.fn(async () => {}),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/characters'), () => ({
    characterFormatUpdate: vi.fn(),
}) as unknown as typeof import('src/ts/characters'))

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getCurrentCharacter: vi.fn(),
    getDatabase: vi.fn(),
}) as unknown as typeof import('src/ts/storage/database.svelte'))

//#endregion

import { DBState, selectedCharID } from 'src/ts/stores.svelte'
import { findChaIdHolders, loadedRecordOf, resetRetainedForTest, retainOnLoad } from 'src/ts/process/coldRetained'
import { resetPutBackForTest } from 'src/ts/process/memory/characterPutBack'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { resetRestoredBytesForTest } from 'src/ts/process/memory/restoredBytes'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { Residency } from 'src/ts/storage/store2/residency'
import { registerResidency, resetResidencyForTest } from 'src/ts/storage/store2/residencyActive'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { toSaveType } from 'src/ts/storage/risuSave'
import type { Database, character } from 'src/ts/storage/database.svelte'
import { ASSET_FOLDER_KEY } from 'src/ts/studio/assets/assetOwnerKeys'
import { writePluginStorageValue, writePluginUnitToDb } from 'src/ts/plugins/apiV3/pluginColdStorage'
import type { PluginColdStorageDb } from 'src/ts/plugins/apiV3/pluginColdStorage'
import { cancelPluginImport, pluginImportRunning, productionRunDeps, runPluginImport } from '../run'
import type { RunDeps } from '../run'
import type { RunCommitDeps } from '../commitWait'

//#region fixtures

type Slot = Database['characters'][number]

let tracker: toSaveType

const residency: Residency = {
    entryOf: () => null,
    moduleEntryOf: () => null,
    readModule: async () => ({ status: 'error', reason: 'no-entry', error: new Error('unused') }),
    hydrateModule: () => { },
    storedPrintOf: () => null,
    moduleIsStored: () => false,
    readCharacter: async () => ({ status: 'error', error: new Error('unused') }),
    load: async () => ({ status: 'error', error: new Error('unused') }),
    hydrate: () => { },
    installed: () => { },
    flush: () => { },
    verdict: (slot) => h.verdicts.get(String((slot as { chaId?: unknown }).chaId)) ?? 'clean',
    moduleVerdict: () => ({ verdict: 'unknown' }),
    stubFor: (slot) => {
        const chaId = String((slot as { chaId?: unknown }).chaId)
        return { chaId, name: slot.name, type: 'character', coldstorage: `unit-${chaId}`, chatPage: 0 } as never
    },
}

const PNG = `data:image/png;base64,${btoa('synthetic')}`

/** The plugin's value as its producer stores it: parsed from text, so an own `__proto__` key is an own key. */
const assetGod = (folders: string): { assetGod: unknown } => ({ assetGod: JSON.parse(JSON.stringify({ folders: JSON.parse(folders) })) })

function fullCharacter(chaId: string, extra: Record<string, unknown> = {}): character {
    return {
        chaId, name: `Name ${chaId}`, type: 'character', chatPage: 0, desc: 'description',
        chats: [{ id: `${chaId}-chat`, message: [{ role: 'char', data: 'hello', time: 1 }], note: '', name: '', localLore: [] }],
        globalLore: [], lastInteraction: 100,
        additionalAssets: [['one', 'assets/one.png', 'png'], ['two', 'assets/two.png', 'png']],
        extentions: assetGod('{"one":"Fruit"}'),
        ...extra,
    } as unknown as character
}

function stubOf(source: character): Slot {
    return { chaId: source.chaId, name: source.name, type: 'character', coldstorage: `unit-${source.chaId}`, chats: [], chatPage: 0 } as unknown as Slot
}

function putUnit(source: character): void {
    h.units.set(`coldstorage/unit-${source.chaId}`, compressSync(new TextEncoder().encode(JSON.stringify({ character: source }))))
}

/** Archived characters: stubs in the list and their units in the store. */
function archive(sources: character[], extra: Record<string, unknown> = {}): void {
    DBState.db = { formatversion: 5, archiveCharacters: true, plugins: [], modules: [], characters: sources.map(stubOf), ...extra } as unknown as Database
    for (const source of sources) {
        putUnit(source)
    }
}

const slot = (chaId: string): Slot => DBState.db.characters[findChaIdHolders(chaId)[0]]
const isStub = (chaId: string): boolean => typeof slot(chaId).coldstorage === 'string'
const docOf = (chaId: string): { additional: { order: string[], of: [string, string][] } } | undefined =>
    (slot(chaId) as unknown as { extentions?: Record<string, unknown> }).extentions?.[ASSET_FOLDER_KEY] as never

async function putPlugin(key: string, value: unknown): Promise<void> {
    const plugin = DBState.db as unknown as PluginColdStorageDb
    await writePluginStorageValue(plugin, () => plugin, key, value, writePluginUnitToDb(() => plugin), () => `unit-${key}`, true)
}

function commit(): void {
    h.committed = h.marks
    h.onCommit?.()
    for (const callback of h.commits.splice(0)) {
        callback()
    }
}

/** The stand-in save loop: a request is a mark, and with `auto` a commit follows it on the next turn. */
function commitDeps(): RunCommitDeps {
    return {
        ...productionRunDeps().commit,
        getMarkCount: () => h.marks,
        getCommittedMarkCount: () => h.committed,
        afterNextCommit: (callback) => { h.commits.push(callback) },
        requestSaveNow: () => {
            h.marks++
            if (h.auto) {
                setTimeout(commit, 0)
            }
        },
        isStopped: () => h.stopped,
        onStopped: () => () => {},
    }
}

/**
 * What the store2 restore records for a character it read from a residency (the put-back judges only those): the legacy unit
 * this suite restores from records nothing, so the same record is made when the run first sees the restored body.
 */
function recordingLive(): RunDeps['liveFullOwner'] {
    const real = productionRunDeps().liveFullOwner
    return (ref) => {
        const live = real(ref)
        if (live !== null && live.kind === 'character' && loadedRecordOf(live.holder) === undefined) {
            retainOnLoad(live.holder, String(live.holder.chaId), `unit-${live.holder.chaId}`)
        }
        return live
    }
}

function depsOf(over: Partial<RunDeps> = {}): RunDeps {
    return {
        ...productionRunDeps(),
        liveFullOwner: recordingLive(),
        commit: commitDeps(),
        thumb: {
            decode: async () => ({ source: {} as CanvasImageSource, width: 480, height: 640, release: () => {} }),
            encodeJpeg: async () => new Uint8Array(1000),
            save: async () => 'assets/thumb.jpg',
        },
        postUndo: vi.fn(),
        ...over,
    }
}

beforeEach(() => {
    h.units.clear()
    h.reads.clear()
    h.onRead = null
    h.commits.length = 0
    h.marks = 0
    h.committed = 0
    h.stopped = false
    h.auto = true
    h.onCommit = null
    h.verdicts.clear()
    h.unsavable.clear()
    h.normal.length = 0
    h.errors.length = 0
    h.confirm.length = 0
    resetRetainedForTest()
    resetPutBackForTest()
    resetBusyActionsForTest()
    resetRestoredBytesForTest()
    resetCharacterSaveMarksForTest()
    resetResidencyForTest()
    resetPageStorageModeForTests()
    setPageStorageMode({ kind: 'store2' })
    selectedCharID.set(-1)
    tracker = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
    // A mark the engine or the run makes is a mark the loop would count.
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks++ } })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'debug').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    cancelPluginImport()
    resetResidencyForTest()
    vi.restoreAllMocks()
})

const noticeOf = (): string => h.normal[h.normal.length - 1] ?? ''

//#endregion

describe('T5-N7 Cancel between owners', () => {
    test('owner 1 kept, owner 2 and 3 not reached, no done, the lock free, and a rerun completes', async () => {
        archive([fullCharacter('A'), fullCharacter('B'), fullCharacter('C')], { archiveCharacters: false })
        const deps = depsOf()
        let calls = 0
        const cancelling: RunDeps['liveFullOwner'] = (ref) => {
            const live = deps.liveFullOwner(ref)
            if (++calls === 1) {
                cancelPluginImport()
            }
            return live
        }
        // The first owner's own wait ends as cancelled, so the write has landed and the other two are not reached.
        const report = await runPluginImport({ deps: { ...deps, liveFullOwner: cancelling } })

        expect(report.stop).toBe('cancelled')
        expect(report.notReached).toBe(2)
        expect(docOf('A')).toBeDefined()
        expect(report.done).not.toContain('assetGod')
        expect(pluginImportRunning()).toBe(false)

        const again = await runPluginImport({ deps: depsOf() })

        expect(again.stop).toBeNull()
        expect(docOf('B')).toBeDefined()
        expect(docOf('C')).toBeDefined()
        expect(again.done).toContain('assetGod')
    })
})

describe('T5-N20 / G1 reads', () => {
    test('a page that cannot save reads nothing', async () => {
        archive([fullCharacter('A')])
        setPageStorageMode({ kind: 'unset' })

        const report = await runPluginImport({ deps: depsOf() })

        expect(report.status).toBe('saving-off')
        expect(h.reads.size).toBe(0)
        expect(h.normal).toHaveLength(1)
    })

    test('CMv5 memos and the plugin storage in the same run leave the plugin value byte-equal', async () => {
        archive([fullCharacter('A')])
        // The plugin value is read from the database on a page with a residency.
        registerResidency(residency)
        await putPlugin('cmv5_memos', JSON.parse('{"A":"note"}'))
        const before = JSON.stringify((DBState.db as unknown as { pluginCustomStorage?: unknown }).pluginCustomStorage)

        const report = await runPluginImport({ deps: depsOf() })

        expect(report.imported.memos).toBe(1)
        expect(JSON.stringify((DBState.db as unknown as { pluginCustomStorage?: unknown }).pluginCustomStorage)).toBe(before)
        expect(PNG.length).toBeGreaterThan(0)
    })
})
