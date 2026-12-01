// @vitest-environment jsdom
// The list actions over the real database object with the production write hook, the real slot sync, the real keep store on
// the memory double and the real Studio field registry. Confirms are driven through the mocked `alertConfirm`.
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    open: undefined as undefined | (() => Promise<unknown>),
    confirm: undefined as undefined | ((message: string) => Promise<boolean>),
}))

vi.mock('src/ts/storage/presetKeep/idb', () => ({ getPresetKeepStore: () => mocks.open!() }))
vi.mock('src/ts/alert', () => ({ alertConfirm: (message: string) => mocks.confirm!(message) }))
// The parser's module-level effect reads selIdState while the stores module is still initialising; these tests never parse.
vi.mock('../../../parser/parser.svelte', () => ({
    hasher: vi.fn((s: string) => s),
    risuChatParser: vi.fn((text: string) => text ?? ''),
    assetRegex: /{{asset:[^}]+}}/g,
}))
vi.mock('../../../parser/chatML', () => ({ parseChatML: vi.fn(() => []) }))

import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { DBState } from '../../../stores.svelte'
import { realisticDb } from '../../../drive/tests/rtb/settingsTestKit'
import { registerStudioField } from '../../../studio/fieldFlush'
import { presetFromWorkingSettings, type Database, type botPreset } from '../../database.svelte'
import { installCharacterSaveMarks, markDbWrite, resetCharacterSaveMarksForTest } from '../../characterSaveMarks'
import { installDbWriteHook, uninstallDbWriteHook } from '../../dbWriteHook'
import { setBeforeActiveSlotOverwrite } from '../../presetOverwriteHook'
import { resetPresetSlotSyncForTests, syncActivePresetSlot, watchActivePreset } from '../../presetSlotSync.svelte'
import type { toSaveType } from '../../risuSave'
import { createPresetKeepStore, type PresetKeepStore } from '../adapter'
import { DAY_MS, isPointRow, markerKey, pointKey } from '../layout'
import { registerPresetKeepHooks } from '../overwriteHook'
import { createMemoryBackend, type MemoryKeepBackend } from '../memory'
import {
    confirmDeleteForever,
    confirmDeletePoint,
    confirmEmptyTrash,
    confirmRestorePoint,
    openTrashList,
    readPointList,
    restoreListedTrash,
    saveManualPoint,
} from '../listActions'
import { trashItems } from '../view'

// Resolved by a glob so this file never imports the module directly; its reset clears the open store, the pending timers and the flags.
const autoModules = import.meta.glob<{ resetAutoCaptureForTests?: () => void }>('../autoCapture.ts', { eager: true })

type Plain = Record<string, unknown>

const NOW = 1_000 * DAY_MS
const LIVE: ReadonlySet<string> = new Set(['id-a', 'id-b', 'id-c'])

function makeDb(): Database {
    const base = realisticDb()
    const mk = (id: string, name: string, prompt: string) => {
        const preset = presetFromWorkingSettings(base, name, '')
        preset.id = id
        preset.mainPrompt = prompt
        return preset
    }
    base.botPresets = [mk('id-a', 'A', 'a0'), mk('id-b', 'B', 'b0'), mk('id-c', 'C', 'c0')]
    base.botPresetsId = 0
    base.mainPrompt = 'a0'
    return base
}

let backend: MemoryKeepBackend
let real: PresetKeepStore
let capture: (...args: Parameters<PresetKeepStore['capture']>) => ReturnType<PresetKeepStore['capture']>
let stopWatcher: (() => void) | null = null
let unregister: Array<() => void> = []
let tracker: toSaveType
let confirms: string[]

const db = (): Plain => DBState.db as unknown as Plain
const slotOf = (index: number): Plain => (db().botPresets as Plain[])[index]

async function settle(): Promise<void> {
    for (let round = 0; round < 5; round++) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
}

function start(): void {
    resetPresetSlotSyncForTests()
    resetCharacterSaveMarksForTest()
    tracker = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
    installDbWriteHook(DBState, { sink: markDbWrite, onError: (error) => { throw error }, selectedChaId: () => undefined })
    DBState.db = makeDb()
    installCharacterSaveMarks({ tracker, schedule: () => { } })
    stopWatcher = $effect.root(() => { watchActivePreset() })
    flushSync()
    registerPresetKeepHooks()
}

function preset(name: string, id?: string): botPreset {
    return { name, mainPrompt: 'm', ...(id === undefined ? {} : { id }) } as botPreset
}

async function trashed(pid: string, name: string, at = NOW - DAY_MS): Promise<void> {
    const result = await real.trash({ pid, preset: preset(name, pid), now: at })
    expect(result.ok).toBe(true)
}

async function keptPoint(pid: string, kind = 'manual'): Promise<number> {
    const result = await real.capture([{ pid, kind, name: pid, slot: preset(pid, pid) }], { now: 1, liveIds: LIVE, protect: [] })
    if (!result.ok) {
        throw new Error('capture failed')
    }
    return result.written[0].n
}

async function points(pid: string): Promise<{ n: number; kind: string; mainPrompt: unknown }[]> {
    const index = await real.readIndex()
    if (!index.ok) {
        throw new Error('the store is unreadable')
    }
    return Promise.all(index.rows.filter(isPointRow).filter((row) => row.pid === pid).map(async (row) => {
        const body = await real.readPoint(row.pid, row.n)
        return { n: row.n, kind: row.kind, mainPrompt: body?.slot.mainPrompt }
    }))
}

function snapshotOfStore(): { data: [string, string][]; runs: number } {
    return { data: [...backend.data.entries()], runs: backend.runs.length }
}

/** A confirm that stays open until `answer` is called. */
function heldConfirm(): { answer: (value: boolean) => void } {
    let answer!: (value: boolean) => void
    mocks.confirm = (message) => {
        confirms.push(message)
        return new Promise<boolean>((resolve) => { answer = resolve })
    }
    return { answer: (value) => answer(value) }
}

beforeEach(() => {
    backend = createMemoryBackend()
    real = createPresetKeepStore(backend)
    capture = (...args) => real.capture(...args)
    const store = { ...real, capture: (...args: Parameters<PresetKeepStore['capture']>) => capture(...args) } as PresetKeepStore
    mocks.open = async () => store
    confirms = []
    mocks.confirm = async (message) => {
        confirms.push(message)
        return true
    }
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(Date, 'now').mockReturnValue(NOW)
})

afterEach(() => {
    stopWatcher?.()
    stopWatcher = null
    unregister.forEach((off) => off())
    unregister = []
    setBeforeActiveSlotOverwrite(null)
    Object.values(autoModules).forEach((mod) => mod.resetAutoCaptureForTests?.())
    uninstallDbWriteHook()
    resetCharacterSaveMarksForTest()
    resetPresetSlotSyncForTests()
    vi.restoreAllMocks()
})

describe('reading the lists', () => {
    test('T7 the point list answers each store failure with its reason', async () => {
        start()
        await keptPoint('id-b')
        const ok = await readPointList('id-b')
        expect(ok).toMatchObject({ ok: true })
        mocks.open = async () => null
        expect(await readPointList('id-b')).toEqual({ ok: false, reason: 'unavailable' })
        mocks.open = async () => { throw new Error('io') }
        expect(await readPointList('id-b')).toEqual({ ok: false, reason: 'unavailable' })
        mocks.open = async () => ({ ...real, readIndex: () => Promise.reject(new Error('io')) })
        expect(await readPointList('id-b')).toEqual({ ok: false, reason: 'failed' })
        mocks.open = async () => real
        backend.data.set('v1/idx', '\u0000')
        expect(await readPointList('id-b')).toEqual({ ok: false, reason: 'unreadable' })
    })

    test('T9 opening the list purges expired markers, after the list is loaded only', async () => {
        start()
        await trashed('old', 'Old', NOW - 31 * DAY_MS)
        await trashed('new', 'New', NOW - DAY_MS)
        const loaded = await openTrashList({ purge: true })
        expect(loaded.ok).toBe(true)
        expect(backend.data.has(markerKey('old'))).toBe(false)
        expect(backend.data.has(markerKey('new'))).toBe(true)
        if (loaded.ok) {
            expect(trashItems(loaded.rows, new Set(), loaded.heads, NOW).map((item) => [item.pid, item.name])).toEqual([['new', 'New']])
        }

        await trashed('older', 'Older', NOW - 40 * DAY_MS)
        const list = db().botPresets
        db().botPresets = undefined
        const before = snapshotOfStore()
        expect(await openTrashList({ purge: true })).toEqual({ ok: false, reason: 'notLoaded' })
        expect(snapshotOfStore()).toEqual(before)
        db().botPresets = list
        // A read that is not a list open purges nothing.
        const kept = await openTrashList({ purge: false })
        expect(kept.ok).toBe(true)
        expect(backend.data.has(markerKey('older'))).toBe(true)
    })

    test('T9 a purge that fails is recorded and the list is still read', async () => {
        start()
        await trashed('new', 'New')
        mocks.open = async () => ({ ...real, purge: () => Promise.reject(new Error('io')) })
        const loaded = await openTrashList({ purge: true })
        expect(loaded.ok).toBe(true)
    })

    test('T21 a marker value this build cannot read is listed unnamed and unreadable, and Restore is refused with no store call', async () => {
        start()
        await trashed('g', 'Gone')
        backend.data.set(markerKey('g'), JSON.stringify({ v: 2, preset: { name: 'Gone' } }))
        const loaded = await openTrashList({ purge: false })
        if (!loaded.ok) {
            throw new Error('list failed')
        }
        const [item] = trashItems(loaded.rows, new Set(), loaded.heads, NOW)
        expect(item).toMatchObject({ pid: 'g', name: null, unreadable: true })
        const before = snapshotOfStore()
        expect(await restoreListedTrash(item)).toEqual({ ok: false, reason: 'unreadable' })
        expect(snapshotOfStore()).toEqual(before)
        expect((db().botPresets as Plain[]).map((p) => p.id)).toEqual(['id-a', 'id-b', 'id-c'])
    })

    test('a readable marker is restored to the end of the list', async () => {
        start()
        await trashed('g', 'Gone')
        const loaded = await openTrashList({ purge: false })
        if (!loaded.ok) {
            throw new Error('list failed')
        }
        const [item] = trashItems(loaded.rows, new Set(), loaded.heads, NOW)
        expect(await restoreListedTrash(item)).toEqual({ ok: true, id: 'g' })
        expect((db().botPresets as Plain[]).map((p) => p.id)).toEqual(['id-a', 'id-b', 'id-c', 'g'])
    })
})

describe('saveManualPoint', () => {
    test('T8 two saves with no edit in between store two manual points (the point is never equality-skipped)', async () => {
        start()
        expect(await saveManualPoint('id-a')).toEqual({ ok: true })
        expect(await saveManualPoint('id-a')).toEqual({ ok: true })
        expect(await saveManualPoint('id-b')).toEqual({ ok: true })
        expect(await saveManualPoint('id-b')).toEqual({ ok: true })
        expect((await points('id-a')).map((p) => p.kind)).toEqual(['manual', 'manual'])
        expect((await points('id-b')).map((p) => p.kind)).toEqual(['manual', 'manual'])
        expect(backend.runs.every((run) => run?.durability === 'strict')).toBe(true)
    })

    test('T8 an unsaved edit of the active preset: the pre-edit point comes first, then the manual point of the edit', async () => {
        start()
        db().mainPrompt = 'edited'
        expect(await saveManualPoint('id-a')).toEqual({ ok: true })
        const stored = await points('id-a')
        expect(stored.map((p) => [p.kind, p.mainPrompt])).toEqual([['firstChange', 'a0'], ['manual', 'edited']])
        // The flag is taken: a second save adds no pre-edit point.
        expect(await saveManualPoint('id-a')).toEqual({ ok: true })
        expect((await points('id-a')).map((p) => p.kind)).toEqual(['firstChange', 'manual', 'manual'])
    })

    test('T8 a failed save frees the visit flag, so the next writing pass still captures the pre-edit point', async () => {
        start()
        db().mainPrompt = 'edited'
        capture = () => Promise.reject(new Error('io'))
        expect(await saveManualPoint('id-a')).toEqual({ ok: false, reason: 'failed' })
        capture = (...args) => real.capture(...args)
        expect(await points('id-a')).toEqual([])
        db().mainPrompt = 'edited again'
        expect(syncActivePresetSlot()).toBe(true)
        await settle()
        expect((await points('id-a')).map((p) => [p.kind, p.mainPrompt])).toEqual([['firstChange', 'a0']])
    })

    test('T8 an unreadable store is refused as unreadable, and the flag is freed', async () => {
        start()
        db().mainPrompt = 'edited'
        backend.data.set('v1/idx', '\u0000')
        expect(await saveManualPoint('id-a')).toEqual({ ok: false, reason: 'unreadable' })
        backend.data.delete('v1/idx')
        db().mainPrompt = 'edited again'
        expect(syncActivePresetSlot()).toBe(true)
        await settle()
        expect((await points('id-a')).map((p) => p.kind)).toEqual(['firstChange'])
    })

    test('T8 text held by a Studio field lands in the point', async () => {
        start()
        unregister.push(registerStudioField(() => { slotOf(1).mainPrompt = 'held text' }))
        expect(await saveManualPoint('id-b')).toEqual({ ok: true })
        expect((await points('id-b')).map((p) => p.mainPrompt)).toEqual(['held text'])
    })

    test('T7 refusals: not loaded, gone, no store', async () => {
        start()
        expect(await saveManualPoint('id-zzz')).toEqual({ ok: false, reason: 'gone' })
        mocks.open = async () => null
        expect(await saveManualPoint('id-b')).toEqual({ ok: false, reason: 'unavailable' })
        mocks.open = async () => real
        const list = db().botPresets
        db().botPresets = undefined
        expect(await saveManualPoint('id-b')).toEqual({ ok: false, reason: 'notLoaded' })
        db().botPresets = list
        expect(backend.runs.length).toBe(0)
    })
})

describe('confirmRestorePoint', () => {
    test('T7 the question names the live preset and the time; a cancel changes nothing', async () => {
        start()
        const n = await keptPoint('id-b')
        mocks.confirm = async (message) => {
            confirms.push(message)
            return false
        }
        const before = snapshotOfStore()
        expect(await confirmRestorePoint('id-b', n, 'noon')).toEqual({ ok: false, reason: 'cancelled' })
        expect(confirms).toEqual([fillLang(language.presetRestorePointConfirm, { name: 'B', time: 'noon' })])
        expect(snapshotOfStore()).toEqual(before)
        expect(slotOf(1).mainPrompt).toBe('b0')
    })

    test('a preset that is gone is not asked about', async () => {
        start()
        expect(await confirmRestorePoint('id-zzz', 1, 'noon')).toEqual({ ok: false, reason: 'gone' })
        expect(confirms).toEqual([])
    })
})

describe('deleting', () => {
    test('T16 Delete point: a cancel keeps the point and calls no store write; a confirm removes it', async () => {
        start()
        const n = await keptPoint('id-b')
        mocks.confirm = async (message) => {
            confirms.push(message)
            return false
        }
        const before = snapshotOfStore()
        expect(await confirmDeletePoint('id-b', n)).toEqual({ ok: false, reason: 'cancelled' })
        expect(snapshotOfStore()).toEqual(before)
        expect(confirms).toEqual([language.presetRestorePointDeleteConfirm])

        mocks.confirm = async (message) => {
            confirms.push(message)
            return true
        }
        expect(await confirmDeletePoint('id-b', n)).toEqual({ ok: true })
        expect(backend.data.has(pointKey('id-b', n))).toBe(false)
        expect(await points('id-b')).toEqual([])
        // Already gone counts as deleted.
        expect(await confirmDeletePoint('id-b', n)).toEqual({ ok: true })
    })

    test('T17 Delete permanently: a cancel keeps marker and points; a confirm removes both in one call, and the text names the preset', async () => {
        start()
        await trashed('g', 'Gone')
        await trashed('h', 'Other', NOW - 2 * DAY_MS)
        const pointN = await keptPoint('g')
        const otherN = await keptPoint('h')
        const listed = await openTrashList({ purge: false })
        if (!listed.ok) {
            throw new Error('list failed')
        }
        mocks.confirm = async (message) => {
            confirms.push(message)
            return false
        }
        const before = snapshotOfStore()
        expect(await confirmDeleteForever('g', 'Gone', listed.rows)).toEqual({ ok: false, reason: 'cancelled' })
        expect(snapshotOfStore()).toEqual(before)

        mocks.confirm = async (message) => {
            confirms.push(message)
            return true
        }
        expect(await confirmDeleteForever('g', 'Gone', listed.rows)).toEqual({ ok: true })
        expect(confirms).toEqual([fillLang(language.presetDeleteForeverConfirm, { name: 'Gone' }), fillLang(language.presetDeleteForeverConfirm, { name: 'Gone' })])
        expect(confirms[0]).toContain('"Gone"')
        expect(backend.data.has(markerKey('g'))).toBe(false)
        expect(backend.data.has(pointKey('g', pointN))).toBe(false)
        // Only the chosen preset goes: the other listed marker and its point stay.
        expect(backend.data.has(markerKey('h'))).toBe(true)
        expect(backend.data.has(pointKey('h', otherN))).toBe(true)
        expect(backend.runs.length - before.runs).toBe(1)
    })

    test('T18 Delete all: a cancel keeps everything; a confirm is one store call over the listed markers, and the text carries the count', async () => {
        start()
        await trashed('m1', 'One')
        await trashed('m2', 'Two')
        const point = await keptPoint('m1')
        const listed = await openTrashList({ purge: false })
        if (!listed.ok) {
            throw new Error('list failed')
        }
        mocks.confirm = async (message) => {
            confirms.push(message)
            return false
        }
        const before = snapshotOfStore()
        expect(await confirmEmptyTrash(listed.rows)).toEqual({ ok: false, reason: 'cancelled' })
        expect(snapshotOfStore()).toEqual(before)
        expect(confirms).toEqual([language.presetTrashEmptyConfirm(2)])

        mocks.confirm = async () => true
        expect(await confirmEmptyTrash(listed.rows)).toEqual({ ok: true })
        expect(backend.runs.length - before.runs).toBe(1)
        expect(backend.data.has(markerKey('m1'))).toBe(false)
        expect(backend.data.has(markerKey('m2'))).toBe(false)
        expect(backend.data.has(pointKey('m1', point))).toBe(false)
    })

    test('T10 an id restored while the Delete all confirm is open survives; the others go', async () => {
        start()
        await trashed('m1', 'One')
        await trashed('m2', 'Two')
        const listed = await openTrashList({ purge: false })
        if (!listed.ok) {
            throw new Error('list failed')
        }
        const held = heldConfirm()
        const pending = confirmEmptyTrash(listed.rows)
        await settle()
        ;(db().botPresets as Plain[]).push({ id: 'm1', name: 'One' })
        held.answer(true)
        expect(await pending).toEqual({ ok: true })
        expect(backend.data.has(markerKey('m1'))).toBe(true)
        expect(backend.data.has(markerKey('m2'))).toBe(false)
    })

    test('T10 an id restored while the Delete permanently confirm is open survives', async () => {
        start()
        await trashed('m1', 'One')
        const listed = await openTrashList({ purge: false })
        if (!listed.ok) {
            throw new Error('list failed')
        }
        const held = heldConfirm()
        const pending = confirmDeleteForever('m1', 'One', listed.rows)
        await settle()
        ;(db().botPresets as Plain[]).push({ id: 'm1', name: 'One' })
        held.answer(true)
        expect(await pending).toEqual({ ok: true })
        expect(backend.data.has(markerKey('m1'))).toBe(true)
    })

    test('T10 a marker written after the list was read is never touched', async () => {
        start()
        await trashed('m1', 'One')
        const listed = await openTrashList({ purge: false })
        if (!listed.ok) {
            throw new Error('list failed')
        }
        const held = heldConfirm()
        const pending = confirmEmptyTrash(listed.rows)
        await settle()
        await trashed('m3', 'Three')
        held.answer(true)
        expect(await pending).toEqual({ ok: true })
        expect(backend.data.has(markerKey('m1'))).toBe(false)
        expect(backend.data.has(markerKey('m3'))).toBe(true)
    })

    test('T18 Delete all over an empty list asks nothing and calls no store write', async () => {
        start()
        const before = snapshotOfStore()
        expect(await confirmEmptyTrash([])).toEqual({ ok: true })
        expect(confirms).toEqual([])
        expect(snapshotOfStore()).toEqual(before)
    })

    test('T7 delete refusals: no store (before any ask), not loaded, rejecting store, unreadable store', async () => {
        start()
        await trashed('m1', 'One')
        const listed = await openTrashList({ purge: false })
        if (!listed.ok) {
            throw new Error('list failed')
        }
        mocks.open = async () => null
        expect(await confirmDeleteForever('m1', 'One', listed.rows)).toEqual({ ok: false, reason: 'unavailable' })
        expect(await confirmEmptyTrash(listed.rows)).toEqual({ ok: false, reason: 'unavailable' })
        expect(await confirmDeletePoint('id-b', 1)).toEqual({ ok: false, reason: 'unavailable' })
        expect(confirms).toEqual([])
        mocks.open = async () => ({ ...real, deleteMarkers: () => Promise.reject(new Error('io')), deletePoint: () => Promise.reject(new Error('io')) })
        expect(await confirmDeleteForever('m1', 'One', listed.rows)).toEqual({ ok: false, reason: 'failed' })
        expect(await confirmDeletePoint('id-b', 1)).toEqual({ ok: false, reason: 'failed' })
        mocks.open = async () => real
        backend.data.set('v1/idx', '\u0000')
        expect(await confirmDeleteForever('m1', 'One', listed.rows)).toEqual({ ok: false, reason: 'unreadable' })
        backend.data.delete('v1/idx')
        const list = db().botPresets
        db().botPresets = undefined
        expect(await confirmEmptyTrash(listed.rows)).toEqual({ ok: false, reason: 'notLoaded' })
        db().botPresets = list
    })
})
