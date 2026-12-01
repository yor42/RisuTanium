// @vitest-environment jsdom
// Restoring a preset to a stored point over the real database object with the production write hook, the real slot
// sync, the real keep store on the memory double and the real Studio field registry.
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    open: undefined as undefined | (() => Promise<unknown>),
}))

vi.mock('src/ts/storage/presetKeep/idb', () => ({ getPresetKeepStore: () => mocks.open!() }))
vi.mock('src/ts/alert', () => ({ alertConfirm: async () => false }))
// The parser's module-level effect reads selIdState while the stores module is still initialising; these tests never parse.
vi.mock('../../../parser/parser.svelte', () => ({
    hasher: vi.fn((s: string) => s),
    risuChatParser: vi.fn((text: string) => text ?? ''),
    assetRegex: /{{asset:[^}]+}}/g,
}))
vi.mock('../../../parser/chatML', () => ({ parseChatML: vi.fn(() => []) }))

import { DBState } from '../../../stores.svelte'
import { realisticDb } from '../../../drive/tests/rtb/settingsTestKit'
import { registerStudioField } from '../../../studio/fieldFlush'
import { presetWriteGated, publishOpenPresetId, resetOpenPresetFormForTests, restoredPresetNotice } from '../../../studio/edit/openPresetForm.svelte'
import { changeToPreset, copyPreset, presetFromWorkingSettings, saveCurrentPreset, type Database, type botPreset } from '../../database.svelte'
import { installCharacterSaveMarks, markDbWrite, resetCharacterSaveMarksForTest } from '../../characterSaveMarks'
import type { SaveMarkKind } from '../../characterSaveMarks'
import { installDbWriteHook, uninstallDbWriteHook } from '../../dbWriteHook'
import { setBeforeActiveSlotOverwrite } from '../../presetOverwriteHook'
import { setLocked } from '../../presetLocks'
import { resetPresetSlotSyncForTests, syncActivePresetSlot, watchActivePreset } from '../../presetSlotSync.svelte'
import type { toSaveType } from '../../risuSave'
import { createPresetKeepStore, type PresetKeepStore } from '../adapter'
import { registerPresetKeepHooks } from '../overwriteHook'
import { createMemoryBackend, type MemoryKeepBackend } from '../memory'
import { isPointRow } from '../layout'
import { restorePresetPoint } from '../restorePoint'

// Resolved by a glob so this file never imports the module directly; its reset clears the open store, the pending timers and the flags.
const autoModules = import.meta.glob<{ resetAutoCaptureForTests?: () => void }>('../autoCapture.ts', { eager: true })

type Plain = Record<string, unknown>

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
let store: PresetKeepStore
let capture: (...args: Parameters<PresetKeepStore['capture']>) => ReturnType<PresetKeepStore['capture']>
let stopWatcher: (() => void) | null = null
let unregister: Array<() => void> = []
let tracker: toSaveType
let scheduled: Array<SaveMarkKind | undefined>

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
    scheduled = []
    installDbWriteHook(DBState, { sink: markDbWrite, onError: (error) => { throw error }, selectedChaId: () => undefined })
    DBState.db = makeDb()
    installCharacterSaveMarks({ tracker, schedule: (kind) => { scheduled.push(kind) } })
    stopWatcher = $effect.root(() => { watchActivePreset() })
    flushSync()
    registerPresetKeepHooks()
    tracker.botPreset = false
}

/** A point of `pid` holding the preset the way a snapshot stores it, with `over` on top. */
async function seedPoint(pid: string, over: Plain, deleteKeys: string[] = []): Promise<number> {
    const slot = { ...JSON.parse(JSON.stringify((db().botPresets as botPreset[]).find((preset) => preset.id === pid))), ...over } as Plain
    for (const key of deleteKeys) {
        delete slot[key]
    }
    const result = await real.capture([{ pid, kind: 'manual', name: 'Old name', slot: slot as unknown as botPreset }], { now: 1, liveIds: LIVE, protect: [] })
    if (!result.ok) {
        throw new Error('seed failed')
    }
    return result.written[0].n
}

async function points(): Promise<{ pid: string; n: number; kind: string; mainPrompt: unknown }[]> {
    const index = await real.readIndex()
    if (!index.ok) {
        throw new Error('the store is unreadable')
    }
    return Promise.all(index.rows.filter(isPointRow).map(async (row) => {
        const body = await real.readPoint(row.pid, row.n)
        return { pid: row.pid, n: row.n, kind: row.kind, mainPrompt: body?.slot.mainPrompt }
    }))
}

beforeEach(() => {
    backend = createMemoryBackend()
    real = createPresetKeepStore(backend)
    capture = (...args) => real.capture(...args)
    store = { ...real, capture: (...args) => capture(...args) } as PresetKeepStore
    mocks.open = async () => store
    vi.spyOn(console, 'error').mockImplementation(() => { })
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
    resetOpenPresetFormForTests()
    vi.restoreAllMocks()
})

describe('restorePresetPoint: a preset that is not active', () => {
    test('R8 the point lands in the slot, identity and secrets stay, absent keys go, beforeRestore commits first and strict, the write is saved', async () => {
        start()
        slotOf(1).openAIKey = 'CURRENT-SECRET'
        slotOf(1).jailbreak = 'will be absent in the point'
        const n = await seedPoint('id-b', { mainPrompt: 'pointB', name: 'Old name', id: 'other', folderId: 'f9' }, ['jailbreak'])
        const slotWhenKept: unknown[] = []
        capture = async (...args) => {
            const result = await real.capture(...args)
            slotWhenKept.push(slotOf(1).mainPrompt)
            return result
        }
        const runsBefore = backend.runs.length
        tracker.botPreset = false
        expect(await restorePresetPoint('id-b', n)).toEqual({ ok: true })
        expect(slotWhenKept).toEqual(['b0'])
        expect(backend.runs.slice(runsBefore)).toEqual([{ durability: 'strict' }])
        expect(slotOf(1)).toMatchObject({ id: 'id-b', name: 'B', mainPrompt: 'pointB', openAIKey: 'CURRENT-SECRET' })
        expect(slotOf(1).folderId).toBeUndefined()
        expect(Object.hasOwn(slotOf(1), 'jailbreak')).toBe(false)
        expect(tracker.botPreset).toBe(true)
        expect((await points()).filter((point) => point.kind === 'beforeRestore')).toEqual([
            expect.objectContaining({ pid: 'id-b', mainPrompt: 'b0' }),
        ])
        // The active preset and its working copy are untouched.
        expect(db().mainPrompt).toBe('a0')
        expect(slotOf(0).mainPrompt).toBe('a0')
    })

    test('R8 refusals write nothing: not loaded, gone, no store, no such point', async () => {
        start()
        const n = await seedPoint('id-b', { mainPrompt: 'pointB' })
        const before = JSON.stringify(db().botPresets)
        expect(await restorePresetPoint('id-zzz', n)).toEqual({ ok: false, reason: 'gone' })
        expect(await restorePresetPoint('id-b', n + 50)).toEqual({ ok: false, reason: 'pointGone' })
        mocks.open = async () => null
        expect(await restorePresetPoint('id-b', n)).toEqual({ ok: false, reason: 'unavailable' })
        mocks.open = async () => store
        const list = db().botPresets
        db().botPresets = undefined
        expect(await restorePresetPoint('id-b', n)).toEqual({ ok: false, reason: 'notLoaded' })
        db().botPresets = list
        expect(JSON.stringify(db().botPresets)).toBe(before)
    })

    test('R8 a preset removed while the point is read is gone and nothing is written', async () => {
        start()
        const n = await seedPoint('id-b', { mainPrompt: 'pointB' })
        const pending = restorePresetPoint('id-b', n)
        ;(db().botPresets as Plain[]).splice(1, 1)
        expect(await pending).toEqual({ ok: false, reason: 'gone' })
        expect((await points()).filter((point) => point.kind === 'beforeRestore')).toEqual([])
    })
})

describe('restorePresetPoint: the active preset', () => {
    test('R8 R8c the working copy follows, a locked group lands in the slot only, and the next pass and Copy take nothing', async () => {
        start()
        setLocked(DBState.db, 'sampling', true)
        flushSync()
        const workingTemperature = db().temperature
        const n = await seedPoint('id-a', { mainPrompt: 'pointA', temperature: 0.123 })
        const runsBefore = backend.runs.length
        expect(await restorePresetPoint('id-a', n)).toEqual({ ok: true })
        expect(slotOf(0)).toMatchObject({ id: 'id-a', name: 'A', mainPrompt: 'pointA', temperature: 0.123 })
        expect(db().mainPrompt).toBe('pointA')
        expect(db().temperature).toBe(workingTemperature)
        flushSync()
        const slotAfter = JSON.stringify(slotOf(0))
        expect(syncActivePresetSlot()).toBe(false)
        expect(JSON.stringify(slotOf(0))).toBe(slotAfter)
        // Unchanged since the restore: a Copy overwrites the slot with itself and keeps no first-change point.
        copyPreset(1)
        await settle()
        expect(backend.runs.length - runsBefore).toBe(1)
        expect((await points()).map((point) => point.kind).sort()).toEqual(['beforeRestore', 'manual'])
    })

    test('R8d the oldest of ten survives the restore, and the next edit and Copy capture the restored state', async () => {
        start()
        const first = await seedPoint('id-a', { mainPrompt: 'oldest' })
        // Nine seeds: the pass's hand-out is the tenth point, so the restore's own points are the first to evict.
        for (let i = 1; i < 9; i++) {
            await seedPoint('id-a', { mainPrompt: `p${i}` })
        }
        db().mainPrompt = 'edited'
        expect(syncActivePresetSlot()).toBe(true)
        expect(await restorePresetPoint('id-a', first)).toEqual({ ok: true })
        expect((await points()).some((point) => point.n === first)).toBe(true)
        expect(db().mainPrompt).toBe('oldest')
        db().mainPrompt = 'edited again'
        copyPreset(1)
        await settle()
        // The Copy's capture is unprotected, so it evicts the oldest seed, which is no longer the restore's point.
        const last = (await points()).filter((point) => point.kind === 'firstChange')
        expect(last).toEqual([
            expect.objectContaining({ pid: 'id-a', mainPrompt: 'a0' }),
            expect.objectContaining({ pid: 'id-a', mainPrompt: 'oldest' }),
        ])
    })

    test('RE4 a beforeRestore equal to the newest point is still written', async () => {
        start()
        const n = await seedPoint('id-b', { mainPrompt: 'pointB' })
        const same = await real.capture([{ pid: 'id-b', kind: 'manual', name: 'B', slot: slotOf(1) as unknown as botPreset }], { now: 2, liveIds: LIVE, protect: [] })
        expect(same.ok).toBe(true)
        expect(await restorePresetPoint('id-b', n)).toEqual({ ok: true })
        expect((await points()).map((point) => point.kind)).toEqual(['manual', 'manual', 'beforeRestore'])
    })

    test('R12b-r a pass during the restore claim hands out nothing of its own', async () => {
        start()
        const seed = await seedPoint('id-a', { mainPrompt: 'pointA' })
        db().mainPrompt = 'a1'
        let release!: () => void
        const gate = new Promise<void>((resolve) => { release = resolve })
        capture = async (...args) => {
            const result = await real.capture(...args)
            if (args[0].some((entry) => entry.kind === 'beforeRestore')) {
                await gate
            }
            return result
        }
        const pending = restorePresetPoint('id-a', seed)
        await settle()
        db().mainPrompt = 'a2'
        expect(syncActivePresetSlot()).toBe(true)
        release()
        expect(await pending).toEqual({ ok: true })
        await settle()
        expect((await points()).map((point) => [point.kind, point.mainPrompt])).toEqual([
            ['manual', 'pointA'],
            ['firstChange', 'a0'],
            ['beforeRestore', 'a1'],
        ])
    })

    test('R8e an unsaved edit: one run writes the first-change point and beforeRestore, and the point survives', async () => {
        start()
        const first = await seedPoint('id-a', { mainPrompt: 'oldest' })
        for (let i = 1; i < 10; i++) {
            await seedPoint('id-a', { mainPrompt: `p${i}` })
        }
        const runsBefore = backend.runs.length
        db().mainPrompt = 'unsaved'
        expect(await restorePresetPoint('id-a', first)).toEqual({ ok: true })
        expect(backend.runs.length - runsBefore).toBe(1)
        const all = await points()
        expect(all.some((point) => point.n === first)).toBe(true)
        expect(all.filter((point) => point.kind === 'firstChange' || point.kind === 'beforeRestore')).toEqual([
            expect.objectContaining({ kind: 'firstChange', mainPrompt: 'a0' }),
            expect.objectContaining({ kind: 'beforeRestore', mainPrompt: 'unsaved' }),
        ])
    })

    test('R8b a rejected capture writes nothing, reports failed and frees the flag, so the next Copy captures', async () => {
        start()
        const n = await seedPoint('id-a', { mainPrompt: 'pointA' })
        db().mainPrompt = 'edited'
        const before = JSON.stringify(db().botPresets)
        capture = () => Promise.reject(new Error('io'))
        expect(await restorePresetPoint('id-a', n)).toEqual({ ok: false, reason: 'failed' })
        expect(JSON.stringify(db().botPresets)).toBe(before)
        expect(db().mainPrompt).toBe('edited')
        capture = (...args) => real.capture(...args)
        copyPreset(1)
        await settle()
        expect((await points()).filter((point) => point.kind === 'firstChange')).toEqual([
            expect.objectContaining({ pid: 'id-a', mainPrompt: 'a0' }),
        ])
    })

    test('R8b an unreadable store is refused as failed and nothing is written', async () => {
        start()
        const n = await seedPoint('id-a', { mainPrompt: 'pointA' })
        backend.data.set('v1/idx', '\u0000')
        const before = JSON.stringify(db().botPresets)
        expect(await restorePresetPoint('id-a', n)).toEqual({ ok: false, reason: 'failed' })
        expect(JSON.stringify(db().botPresets)).toBe(before)
    })

    test('R8t an overwrite while the capture is held keeps the flag taken when the capture then fails', async () => {
        start()
        const n = await seedPoint('id-a', { mainPrompt: 'pointA' })
        db().mainPrompt = 'edited'
        let fail!: () => void
        const gate = new Promise<void>((resolve) => { fail = resolve })
        capture = async () => {
            await gate
            throw new Error('io')
        }
        const pending = restorePresetPoint('id-a', n)
        await settle()
        copyPreset(1)
        capture = vi.fn((...args: Parameters<PresetKeepStore['capture']>) => real.capture(...args))
        fail()
        expect(await pending).toEqual({ ok: false, reason: 'failed' })
        db().mainPrompt = 'edited again'
        copyPreset(1)
        await settle()
        expect(capture).not.toHaveBeenCalled()
    })
})

describe('restorePresetPoint: the pending quiet point', () => {
    test('E3 a restore whose capture fails leaves the quiet timer pending, so the quiet point is still stored', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        try {
            const flush = async (): Promise<void> => {
                for (let round = 0; round < 5; round++) {
                    await vi.advanceTimersByTimeAsync(0)
                }
            }
            start()
            await flush()
            const n = await seedPoint('id-a', { mainPrompt: 'pointA' })
            db().mainPrompt = 'edited'
            expect(syncActivePresetSlot()).toBe(true)
            await flush()
            let calls = 0
            capture = (...args) => (calls++ === 0 ? Promise.reject(new Error('io')) : real.capture(...args))
            expect(await restorePresetPoint('id-a', n)).toEqual({ ok: false, reason: 'failed' })
            await vi.advanceTimersByTimeAsync(600_000)
            await flush()
            expect((await points()).filter((point) => point.pid === 'id-a').map((point) => [point.kind, point.mainPrompt])).toEqual([
                ['manual', 'pointA'],
                ['firstChange', 'a0'],
                ['quiet', 'edited'],
            ])
        } finally {
            vi.useRealTimers()
        }
    })
})

describe('restorePresetPoint: changes while it waits', () => {
    test('R8-switch A to B during the held capture: only A\'s slot changes, B\'s working copy stays', async () => {
        start()
        const n = await seedPoint('id-a', { mainPrompt: 'pointA' })
        const hold = backend.holdNext()
        const pending = restorePresetPoint('id-a', n)
        await settle()
        changeToPreset(1)
        hold.release()
        expect(await pending).toEqual({ ok: true })
        expect(slotOf(0).mainPrompt).toBe('pointA')
        expect(db().mainPrompt).toBe('b0')
        expect(db().botPresetsId).toBe(1)
    })

    test('R8-switch B to A during the held capture: the working copy takes the restored slot', async () => {
        start()
        changeToPreset(1)
        const n = await seedPoint('id-a', { mainPrompt: 'pointA' })
        const hold = backend.holdNext()
        const pending = restorePresetPoint('id-a', n)
        await settle()
        changeToPreset(0)
        hold.release()
        expect(await pending).toEqual({ ok: true })
        expect(slotOf(0).mainPrompt).toBe('pointA')
        expect(db().mainPrompt).toBe('pointA')
    })

    test('R8 a reorder during the held capture still restores the same preset', async () => {
        start()
        const n = await seedPoint('id-b', { mainPrompt: 'pointB' })
        const hold = backend.holdNext()
        const pending = restorePresetPoint('id-b', n)
        await settle()
        const list = db().botPresets as Plain[]
        list.reverse()
        db().botPresetsId = 2
        hold.release()
        expect(await pending).toEqual({ ok: true })
        expect(list.find((preset) => preset.id === 'id-b')?.mainPrompt).toBe('pointB')
        expect(list.find((preset) => preset.id === 'id-c')?.mainPrompt).toBe('c0')
    })

    test('R8-switch-open an edit and a switch while the store opens: beforeRestore holds the edit', async () => {
        start()
        const n = await seedPoint('id-a', { mainPrompt: 'pointA' })
        const opens: Array<(value: unknown) => void> = []
        mocks.open = () => new Promise((resolve) => { opens.push(resolve) })
        const pending = restorePresetPoint('id-a', n)
        db().mainPrompt = 'edited while opening'
        changeToPreset(1)
        // The switch's own save asks for the store too; every pending open resolves.
        opens.forEach((open) => open(store))
        expect(await pending).toEqual({ ok: true })
        expect((await points()).filter((point) => point.kind === 'beforeRestore')).toEqual([
            expect.objectContaining({ pid: 'id-a', mainPrompt: 'edited while opening' }),
        ])
        expect(slotOf(0).mainPrompt).toBe('pointA')
        expect(db().mainPrompt).toBe('b0')
    })
})

describe('restorePresetPoint: held Studio text', () => {
    test('R15c text held before the call lands in beforeRestore, flushed in the synchronous block after the last wait', async () => {
        start()
        const n = await seedPoint('id-b', { mainPrompt: 'pointB' })
        unregister.push(registerStudioField(() => { slotOf(1).mainPrompt = 'held text' }))
        expect(await restorePresetPoint('id-b', n)).toEqual({ ok: true })
        expect((await points()).filter((point) => point.kind === 'beforeRestore')).toEqual([
            expect.objectContaining({ mainPrompt: 'held text' }),
        ])
        expect(slotOf(1).mainPrompt).toBe('pointB')
    })

    test('R15c-late text held during the deferred open lands in beforeRestore too', async () => {
        start()
        const n = await seedPoint('id-b', { mainPrompt: 'pointB' })
        let held = 'early'
        unregister.push(registerStudioField(() => { slotOf(1).mainPrompt = held }))
        let open!: (value: unknown) => void
        mocks.open = () => new Promise((resolve) => { open = resolve })
        const pending = restorePresetPoint('id-b', n)
        held = 'typed during the open'
        open(store)
        expect(await pending).toEqual({ ok: true })
        expect((await points()).filter((point) => point.kind === 'beforeRestore')).toEqual([
            expect.objectContaining({ mainPrompt: 'typed during the open' }),
        ])
    })

    test('R15d the open preset is gated in the block that writes the slot, and the notice names it', async () => {
        start()
        const n = await seedPoint('id-b', { mainPrompt: 'pointB' })
        publishOpenPresetId('id-b')
        expect(presetWriteGated('id-b')).toBe(false)
        expect(await restorePresetPoint('id-b', n)).toEqual({ ok: true })
        expect(presetWriteGated('id-b')).toBe(true)
        expect(presetWriteGated('id-c')).toBe(false)
        expect(restoredPresetNotice()).toBe('id-b')
    })

    test('a preset that is not open is not gated', async () => {
        start()
        const n = await seedPoint('id-b', { mainPrompt: 'pointB' })
        publishOpenPresetId('id-c')
        expect(await restorePresetPoint('id-b', n)).toEqual({ ok: true })
        expect(presetWriteGated('id-b')).toBe(false)
        expect(restoredPresetNotice()).toBeNull()
    })
})
