// @vitest-environment jsdom
// The presets a settings-file merge changes, kept as before-import points in one strict batch before the merge writes.
// The files are built the way a settings payload is read; the store is the real adapter over the memory double.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    open: undefined as undefined | (() => Promise<unknown>),
    opens: 0,
    state: { db: {} as unknown },
}))

vi.mock('src/ts/storage/presetKeep/idb', () => ({
    getPresetKeepStore: () => {
        mocks.opens++
        return mocks.open!()
    },
}))
vi.mock('src/ts/stores.svelte', () => ({ DBState: mocks.state, selectedCharID: { subscribe: () => () => {} }, selIdState: { selId: -1 } }))
vi.mock('src/ts/globalApi.svelte', () => ({ downloadFile: vi.fn(), saveAsset: vi.fn(), readImage: vi.fn() }))
vi.mock('src/ts/alert', () => ({ alertConfirm: async () => false }))

import { readSettingsPayload, type DeviceLists, type SettingsRead } from 'src/ts/drive/rtb/settingsPayload'
import { inputOf, realisticDb } from 'src/ts/drive/tests/rtb/settingsTestKit'
import { presetFromWorkingSettings, type Database } from 'src/ts/storage/database.svelte'
import { setLocked } from 'src/ts/storage/presetLocks'
import { createPresetKeepStore, type PresetKeepStore } from '../adapter'
import { changedPresets, keepBeforeImport } from '../importCapture'
import { isPointRow } from '../layout'
import { createMemoryBackend, type MemoryKeepBackend } from '../memory'

let backend: MemoryKeepBackend
let real: PresetKeepStore
let store: PresetKeepStore
let db: Database

function lists(): DeviceLists {
    return {
        botPresets: db.botPresets,
        botPresetsId: db.botPresetsId,
        presetFolders: db.presetFolders,
        hypaV3Presets: db.hypaV3Presets,
        hypaV3PresetId: db.hypaV3PresetId,
        translatorPresets: db.translatorPresets,
        translatorPresetId: db.translatorPresetId,
    }
}

/** A device whose preset i is `names[i]`, with id `id<name>` and temperature 0.1 + i / 100; the first is active. */
function device(names: string[]): void {
    db = realisticDb()
    db.temperature = 0.1
    db.botPresets = names.map((name, index) => {
        const preset = presetFromWorkingSettings(db, name, '')
        preset.id = `id${name}`
        preset.temperature = 0.1 + index / 100
        return preset
    })
    db.botPresetsId = 0
    db.temperature = db.botPresets[0].temperature as number
}

function fileOf(records: { key: string; value: unknown }[]): SettingsRead {
    const read = readSettingsPayload(inputOf(records))
    if ('refused' in read) {
        throw new Error(`the test file was refused: ${read.refused}`)
    }
    return read
}

const ids = (entries: { pid: string }[]): string[] => entries.map((entry) => entry.pid)

async function points(): Promise<{ pid: string; kind: string; temperature: unknown }[]> {
    const index = await real.readIndex()
    if (!index.ok) {
        throw new Error('the store is unreadable')
    }
    return Promise.all(index.rows.filter(isPointRow).map(async (row) => {
        const body = await real.readPoint(row.pid, row.n)
        return { pid: row.pid, kind: row.kind, temperature: body?.slot.temperature }
    }))
}

beforeEach(() => {
    backend = createMemoryBackend()
    real = createPresetKeepStore(backend)
    store = real
    mocks.opens = 0
    mocks.open = async () => store
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('which presets a merge changes', () => {
    test('R14a the preset the file changes is kept with its pre-import content; one it only repeats is not', async () => {
        device(['A', 'X', 'Y'])
        const read = fileOf([{ key: 'botPresets', value: [{ id: 'idX', name: 'X', temperature: 0.9 }, { id: 'idY', name: 'Y' }] }])
        expect(ids(changedPresets(lists, read, () => db))).toEqual(['idX'])
        expect(await keepBeforeImport(read, lists, () => db)).toBe('ok')
        expect(backend.runs).toEqual([{ durability: 'strict' }])
        expect(await points()).toEqual([{ pid: 'idX', kind: 'beforeImport', temperature: 0.11 }])
    })

    test('R14b the active preset is kept as it stands after the open, and a preset that changed meanwhile is kept too', async () => {
        device(['A', 'B'])
        const read = fileOf([{ key: 'botPresets', value: [
            { id: 'idA', name: 'A', temperature: 0.9 },
            { id: 'idZ', name: 'Z', temperature: 0.9 },
        ] }])
        let open!: (value: unknown) => void
        mocks.open = () => new Promise((resolve) => { open = resolve })
        const pending = keepBeforeImport(read, lists, () => db)
        // Edit the active preset and switch away, and insert a preset the file also changes.
        db.botPresets[0].mainPrompt = 'edited during the open'
        db.botPresetsId = 1
        const z = presetFromWorkingSettings(db, 'Z', '')
        z.id = 'idZ'
        z.temperature = 0.4
        db.botPresets.push(z)
        open(store)
        expect(await pending).toBe('ok')
        const index = await real.readIndex()
        const rows = index.ok ? index.rows.filter(isPointRow) : []
        expect(rows.map((row) => row.pid).sort()).toEqual(['idA', 'idZ'])
        const a = rows.find((row) => row.pid === 'idA')!
        expect((await real.readPoint('idA', a.n))?.slot.mainPrompt).toBe('edited during the open')
    })

    test('R14c an identical merge makes no store call and no ask, with a store that cannot open too', async () => {
        device(['A', 'X'])
        mocks.open = async () => null
        const read = fileOf([{ key: 'botPresets', value: [{ id: 'idX', name: 'X' }] }])
        expect(await keepBeforeImport(read, lists, () => db)).toBe('ok')
        expect(mocks.opens).toBe(0)
        expect(backend.runs).toEqual([])
    })

    test('D38 a set that empties during the open captures nothing', async () => {
        device(['A', 'X'])
        const read = fileOf([{ key: 'botPresets', value: [{ id: 'idX', name: 'X', temperature: 0.9 }] }])
        let open!: (value: unknown) => void
        mocks.open = () => new Promise((resolve) => { open = resolve })
        const pending = keepBeforeImport(read, lists, () => db)
        db.botPresets.splice(1, 1)
        open(store)
        expect(await pending).toBe('ok')
        expect(backend.runs).toEqual([])
    })

    test('R14d a store that cannot open, a rejected capture and an unreadable store each fail the batch', async () => {
        device(['A', 'X'])
        const read = fileOf([{ key: 'botPresets', value: [{ id: 'idX', name: 'X', temperature: 0.9 }] }])
        mocks.open = async () => null
        expect(await keepBeforeImport(read, lists, () => db)).toBe('failed')
        mocks.open = async () => ({ ...real, capture: () => Promise.reject(new Error('io')) })
        expect(await keepBeforeImport(read, lists, () => db)).toBe('failed')
        mocks.open = async () => real
        backend.data.set('v1/idx', '\u0000')
        expect(await keepBeforeImport(read, lists, () => db)).toBe('failed')
    })

    test('a throw while the set is computed fails the batch instead of rejecting', async () => {
        device(['A', 'X'])
        const read = fileOf([{ key: 'botPresets', value: [{ id: 'idX', name: 'X', temperature: 0.9 }] }])
        const broken = (): DeviceLists => { throw new Error('unreadable list') }
        expect(await keepBeforeImport(read, broken, () => db)).toBe('failed')
    })

    test('R14g 101 changed presets keep the first 100 in list order', async () => {
        device(Array.from({ length: 101 }, (_, index) => `P${index}`))
        const read = fileOf([{ key: 'botPresets', value: Array.from({ length: 101 }, (_, index) => ({ id: `idP${index}`, name: `P${index}`, temperature: 1.5 })) }])
        expect(changedPresets(lists, read, () => db)).toHaveLength(101)
        expect(await keepBeforeImport(read, lists, () => db)).toBe('ok')
        const kept = (await points()).map((point) => point.pid)
        expect(kept).toEqual(Array.from({ length: 100 }, (_, index) => `idP${index}`))
    })
})

describe('the top-level working fields of the file (S1)', () => {
    test('R14h a file with only a top-level field that reaches the active slot keeps the active preset at its old value', async () => {
        device(['X', 'F'])
        const read = fileOf([{ key: 'temperature', value: 0.55 }])
        expect(await keepBeforeImport(read, lists, () => db)).toBe('ok')
        expect(await points()).toEqual([{ pid: 'idX', kind: 'beforeImport', temperature: 0.1 }])
        expect(backend.runs).toEqual([{ durability: 'strict' }])
    })

    test('R14h with a null store the same file fails the batch', async () => {
        device(['X', 'F'])
        mocks.open = async () => null
        expect(await keepBeforeImport(fileOf([{ key: 'temperature', value: 0.55 }]), lists, () => db)).toBe('failed')
    })

    test('R14h a file with an F-only list and a top-level field keeps X and F', () => {
        device(['X', 'F'])
        const read = fileOf([{ key: 'temperature', value: 0.55 }, { key: 'botPresets', value: [{ id: 'idF', name: 'F', temperature: 0.9 }] }])
        expect(ids(changedPresets(lists, read, () => db))).toEqual(['idX', 'idF'])
    })

    test('R14h-eq a top-level value equal to the working one keeps nothing', () => {
        device(['X', 'F'])
        expect(changedPresets(lists, fileOf([{ key: 'temperature', value: 0.1 }]), () => db)).toEqual([])
    })

    test('R14h-lock a field in a group locked on the device, or locked by the file, keeps nothing', () => {
        device(['X', 'F'])
        setLocked(db, 'sampling', true)
        expect(changedPresets(lists, fileOf([{ key: 'temperature', value: 0.55 }]), () => db)).toEqual([])
        device(['X', 'F'])
        const read = fileOf([{ key: 'temperature', value: 0.55 }, { key: 'presetFieldLocks', value: ['sampling'] }])
        expect(changedPresets(lists, read, () => db)).toEqual([])
    })

    test('R14h-sel a file that selects another preset leaves the active slot unwritten', () => {
        device(['X', 'F'])
        const read = fileOf([
            { key: 'temperature', value: 0.55 },
            { key: 'botPresets', value: [{ id: 'idF', name: 'F', temperature: 0.9 }] },
            { key: 'botPresetsId', value: 0 },
        ])
        expect(ids(changedPresets(lists, read, () => db))).toEqual(['idF'])
    })

    test('a file that selects the active preset and differs at top level keeps it once', () => {
        device(['X', 'F'])
        const read = fileOf([
            { key: 'temperature', value: 0.55 },
            { key: 'botPresets', value: [{ id: 'idX', name: 'X', temperature: 0.9 }] },
            { key: 'botPresetsId', value: 0 },
        ])
        expect(ids(changedPresets(lists, read, () => db))).toEqual(['idX'])
    })
})
