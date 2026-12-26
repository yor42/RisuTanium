/**
 * The built-in Iris assistant: the seed, the preset it brings, the boot and toggle reconcile, and their gates. Records and
 * presets are written by the real store and preset writers; the page's stores, the toast, the boot notice and the boot-write
 * mark are mocked, and the desktop transport is on so the page counts as one that may use Utility. The id literals are
 * repeated on purpose so a changed constant fails here.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    toast: vi.fn(),
    notice: vi.fn(),
    bootWrite: vi.fn(),
    importAfterSeed: vi.fn(async () => ({ kind: 'off', imported: 0, waiting: 0, unreadable: 0 })),
}))

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
const grantsFile = vi.hoisted(() => ({ store: null as import('src/ts/storage/store/contract').ByteStore | null }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => grantsFile.store }))
vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../../alert', () => ({ alertToast: h.toast, alertConfirm: vi.fn(async () => true), alertError: vi.fn(), alertNormal: vi.fn() }))
vi.mock('../../../../alertPrompts', () => ({ queueNotice: h.notice }))
vi.mock('../../../../bootWindow', () => ({ markBootWrite: h.bootWrite }))
vi.mock('../../../../iris/irisImport', () => ({ irisImportAfterSeed: h.importAfterSeed }))

import type { Database } from 'src/ts/storage/database.svelte'
import { language } from 'src/lang'
import { addReadGrant, readGrantsOf } from '../../../mcp/appdata/appDataReadGrants'
import { createMemoryByteStore } from '../../../files/tests/memoryByteStore'
import { beginRestoreRun } from '../../../../drive/restoreInProgress'
import { BUILTIN_IRIS_VOICE } from '../builtinIrisVoice'
import { addSeededPreset, taskPresetCarriesId } from '../../../../manager/presetActions'
import { resetPageStorageModeForTests, setPageStorageMode } from '../../../../storage/pageStorageMode'
import { DBState } from '../../../../stores.svelte'
import { validateTaskPreset } from '../../taskPreset'
import { MAX_ASSISTANTS, readAssistants } from '../assistantModel'
import { createAssistant, precheckCreateAssistant, seedBuiltinIris } from '../assistantStore'
import { BUILTIN_IRIS_ID, BUILTIN_IRIS_PERSONA, BUILTIN_IRIS_PRESET_ID } from '../builtinIris'
import { builtinIrisAtBoot, irisToggled, reconcileBuiltinIris } from '../builtinIrisReconcile'

const ID = '0f3c9a52-7d1e-4b8a-9c21-5e6f4a7b8c90'
const PRESET = '6a2d4e81-3b5c-4f97-a0d8-1c2e3f4a5b6d'

type Rows = Array<Record<string, unknown>>

function page(extra: Record<string, unknown> = {}): void {
    DBState.db = { irisEnabled: true, subModel: 'sub-model', seperateModels: {}, ...extra } as unknown as Database
}

function assistants(): Rows {
    return (DBState.db.utilityAssistants ?? []) as unknown as Rows
}

function presets(): Rows {
    return (DBState.db.taskPresets ?? []) as unknown as Rows
}

function builtinRows(): Rows {
    return assistants().filter((entry) => entry.id === ID)
}

// The toggle leaves permission writes running; each test starts after the ones before it have finished.
beforeEach(async () => {
    h.toast.mockReset()
    h.notice.mockReset()
    h.bootWrite.mockReset()
    h.importAfterSeed.mockClear()
    grantsFile.store = createMemoryByteStore()
    await readGrantsOf(ID, 'e1')
    setPageStorageMode({ kind: 'store2' })
    page()
})
afterEach(() => {
    resetPageStorageModeForTests()
    DBState.db = {} as unknown as Database
})

describe('the constants', () => {
    test('the ids are the fixed literals and the persona is the shipped Iris voice', () => {
        expect(BUILTIN_IRIS_ID).toBe(ID)
        expect(BUILTIN_IRIS_PRESET_ID).toBe(PRESET)
        expect(BUILTIN_IRIS_PERSONA).toBe(BUILTIN_IRIS_VOICE)
    })
})

describe('E2-T2: an unreadable entry with the id blocks every seed path', () => {
    const junk = { id: ID }

    test.each(['toggle', 'boot'] as const)('reconcile %s keeps the entry verbatim and pushes no preset', (source) => {
        page({ utilityAssistants: [junk] })
        const result = reconcileBuiltinIris(source)
        expect(result.kind).toBe('present')
        expect(assistants()).toHaveLength(1)
        expect(assistants()[0]).toBe(junk)
        expect(presets()).toHaveLength(0)
    })

    test('seedBuiltinIris itself refuses as present', () => {
        page({ taskPresets: [{ id: PRESET, name: 'Iris' }], utilityAssistants: [junk] })
        expect(seedBuiltinIris({ readsAppData: false })).toEqual({ ok: false, reason: 'present' })
        expect(assistants()).toEqual([junk])
    })
})

describe('E2-T1/E2-T3: what a seed writes', () => {
    test('a toggle seed writes the record with reads on, the preset with the Iris model, and no default', () => {
        expect(reconcileBuiltinIris('toggle').kind).toBe('seeded')
        expect(builtinRows()).toEqual([{ v: 1, id: ID, presetId: PRESET, name: 'Iris', readsAppData: true, readsEpoch: expect.any(String) }])
        expect(presets()).toEqual([{ id: PRESET, name: 'Iris', instructions: '', model: 'sub-model' }])
        expect(DBState.db.defaultUtilityAssistantId).toBeUndefined()
    })

    test('a boot seed writes reads off', () => {
        expect(reconcileBuiltinIris('boot').kind).toBe('seeded')
        expect(builtinRows()[0].readsAppData).toBe(false)
    })

    test('a present record is never touched by a toggle reconcile: reads stay off', () => {
        reconcileBuiltinIris('boot')
        const before = JSON.stringify(DBState.db)
        expect(reconcileBuiltinIris('toggle').kind).toBe('present')
        expect(JSON.stringify(DBState.db)).toBe(before)
        expect(builtinRows()[0].readsAppData).toBe(false)
    })
})

describe('E2-T10: the bundled preset is repaired only while the built-in points at it', () => {
    test('the built-in on another preset: a deleted bundled preset is not re-created', () => {
        page({ taskPresets: [{ id: 'other', name: 'Other', instructions: '', model: 'm' }], utilityAssistants: [{ v: 1, id: ID, presetId: 'other', name: 'Iris' }] })
        expect(reconcileBuiltinIris('boot').kind).toBe('present')
        expect(taskPresetCarriesId(PRESET)).toBe(false)
    })

    test('the built-in pointing at the missing bundled preset: re-created once', () => {
        page({ taskPresets: [], utilityAssistants: [{ v: 1, id: ID, presetId: PRESET, name: 'Iris', readsAppData: true }] })
        expect(reconcileBuiltinIris('boot').kind).toBe('repaired')
        expect(presets()).toHaveLength(1)
        expect(reconcileBuiltinIris('boot').kind).toBe('present')
        expect(presets()).toHaveLength(1)
        expect(builtinRows()[0].readsAppData).toBe(true)
    })

    test('the repair branch counts an unreadable entry with the preset id as present, so nothing is pushed', () => {
        page({ taskPresets: [{ id: PRESET, name: 5 }], utilityAssistants: [{ v: 1, id: ID, presetId: PRESET, name: 'Iris' }] })
        expect(reconcileBuiltinIris('boot').kind).toBe('present')
        expect(presets()).toHaveLength(1)
    })
})

describe('E2-T15: an unreadable preset entry with the id blocks a second push', () => {
    test('the seed path keeps one preset and writes a record on it', () => {
        page({ taskPresets: [{ id: PRESET, name: 5 }] })
        expect(reconcileBuiltinIris('boot').kind).toBe('seeded')
        expect(presets()).toHaveLength(1)
        expect(presets()[0].name).toBe(5)
    })

    test('the preset helpers agree', () => {
        page({ taskPresets: [{ id: PRESET, name: 5 }] })
        expect(taskPresetCarriesId(PRESET)).toBe(true)
    })
})

describe('E2-T18: the seeded preset', () => {
    test('copies the OtherAx slot when set, else the sub model; it validates and carries no persona', () => {
        page({ seperateModels: { otherAx: 'slot-model' } })
        reconcileBuiltinIris('toggle')
        expect(presets()[0].model).toBe('slot-model')
        expect(validateTaskPreset(presets()[0])).toEqual([])
        expect(Object.hasOwn(presets()[0], 'persona')).toBe(false)
        page()
        reconcileBuiltinIris('toggle')
        expect(presets()[0].model).toBe('sub-model')
    })
})

describe('E2-T19: taskPresets that is not an array', () => {
    test('is refused as presets-unreadable and nothing is written', () => {
        page({ taskPresets: { not: 'a list' } })
        const before = JSON.stringify(DBState.db)
        expect(reconcileBuiltinIris('toggle')).toEqual({ kind: 'refused', reason: 'presets-unreadable' })
        expect(JSON.stringify(DBState.db)).toBe(before)
        expect(addSeededPreset(PRESET, 'm')).toBe(false)
    })
})

describe('E2-T17/E2-T12: the gates', () => {
    test('Iris off: nothing is seeded and no notice is queued', () => {
        page({ irisEnabled: false })
        builtinIrisAtBoot()
        expect(DBState.db.utilityAssistants).toBeUndefined()
        expect(DBState.db.taskPresets).toBeUndefined()
        expect(h.notice).not.toHaveBeenCalled()
        expect(h.bootWrite).not.toHaveBeenCalled()
    })

    test.each([
        ['absent', undefined],
        ['the string yes', 'yes'],
        ['the number 1', 1],
    ] as const)('Iris not on (irisEnabled %s): the boot step writes nothing, queues no notice and marks no write', (_label, value) => {
        page({ irisEnabled: value })
        if (value === undefined) {
            delete (DBState.db as unknown as Record<string, unknown>).irisEnabled
        }
        expect(Object.hasOwn(DBState.db, 'irisEnabled')).toBe(value !== undefined)
        builtinIrisAtBoot()
        expect(DBState.db.utilityAssistants).toBeUndefined()
        expect(DBState.db.taskPresets).toBeUndefined()
        expect(h.notice).not.toHaveBeenCalled()
        expect(h.bootWrite).not.toHaveBeenCalled()
    })

    test('a page that is not a writable store2 page seeds nothing', () => {
        setPageStorageMode({ kind: 'read-only', reason: 'too-new', source: 'main' } as never)
        expect(reconcileBuiltinIris('toggle').kind).toBe('unavailable')
        resetPageStorageModeForTests()
        expect(reconcileBuiltinIris('toggle').kind).toBe('unavailable')
        expect(DBState.db.utilityAssistants).toBeUndefined()
    })

    test('a restore in progress seeds nothing', () => {
        const run = beginRestoreRun()
        try {
            expect(reconcileBuiltinIris('toggle').kind).toBe('restoring')
            expect(DBState.db.utilityAssistants).toBeUndefined()
        }
        finally {
            run.end('cancelled' as never)
        }
    })
})

describe('E2-T8: the boot notice and the boot-write mark', () => {
    test('a boot seed marks the write and queues the notice once; a second boot does neither', () => {
        builtinIrisAtBoot()
        expect(h.bootWrite).toHaveBeenCalledTimes(1)
        expect(h.notice).toHaveBeenCalledTimes(1)
        expect(h.notice).toHaveBeenCalledWith(language.iris.builtinSeededNotice)
        builtinIrisAtBoot()
        expect(h.bootWrite).toHaveBeenCalledTimes(1)
        expect(h.notice).toHaveBeenCalledTimes(1)
    })

    test('a toggle seed marks nothing and queues nothing', () => {
        irisToggled(true)
        expect(builtinRows()).toHaveLength(1)
        expect(h.bootWrite).not.toHaveBeenCalled()
        expect(h.notice).not.toHaveBeenCalled()
    })

    test('a repair marks the write and queues no notice', () => {
        page({ taskPresets: [], utilityAssistants: [{ v: 1, id: ID, presetId: PRESET, name: 'Iris' }] })
        builtinIrisAtBoot()
        expect(h.bootWrite).toHaveBeenCalledTimes(1)
        expect(h.notice).not.toHaveBeenCalled()
    })
})

describe('E2-T14: a full list', () => {
    function fill(): void {
        page({ taskPresets: [{ id: 'p', name: 'P', instructions: '', model: 'm' }] })
        for (let index = 0; index < MAX_ASSISTANTS; index++) {
            expect(createAssistant({ presetId: 'p' }).ok).toBe(true)
        }
    }

    test('two boots write nothing and toast each; after one delete a third boot seeds one record and one preset', () => {
        fill()
        const before = JSON.stringify(DBState.db)
        builtinIrisAtBoot()
        builtinIrisAtBoot()
        expect(JSON.stringify(DBState.db)).toBe(before)
        expect(h.toast).toHaveBeenCalledTimes(2)
        expect(precheckCreateAssistant('p')).toBe('limit')
        DBState.db.utilityAssistants = assistants().slice(1) as unknown as Database['utilityAssistants']
        builtinIrisAtBoot()
        expect(builtinRows()).toHaveLength(1)
        expect(presets().filter((preset) => preset.id === PRESET)).toHaveLength(1)
    })
})

describe('E2-T16 (library level): the toggle off', () => {
    test('turns only the built-in reads off and keeps everything else; toggling on again leaves them off', () => {
        irisToggled(true)
        const second = createAssistant({ presetId: PRESET, name: 'Second' })
        expect(second.ok).toBe(true)
        const secondId = (second as { id: string }).id
        const list = assistants()
        list[list.length - 1].readsAppData = true
        DBState.db.irisEnabled = false
        irisToggled(false)
        expect(builtinRows()[0].readsAppData).toBe(false)
        expect(assistants().find((entry) => entry.id === secondId)!.readsAppData).toBe(true)
        expect(assistants()).toHaveLength(2)
        DBState.db.irisEnabled = true
        expect(reconcileBuiltinIris('toggle').kind).toBe('present')
        expect(builtinRows()[0].readsAppData).toBe(false)
        expect(presets()).toHaveLength(1)
    })
})

describe('the Iris toggle and remembered read permissions', () => {
    test('H2 turning Iris off forgets the built-in assistant\'s permissions', async () => {
        irisToggled(true)
        expect(await addReadGrant(ID, 'bob', 'e1')).toBe(true)
        DBState.db.irisEnabled = false
        irisToggled(false)
        expect([...(await readGrantsOf(ID, 'e1')).entries.keys()]).toEqual([])
    })
})

describe('E2-T11: a seed changes nothing else', () => {
    test('the default id and other records stay', () => {
        page({ taskPresets: [{ id: 'p', name: 'P', instructions: '', model: 'm' }], utilityAssistants: [{ v: 1, id: 'a-1', presetId: 'p' }], defaultUtilityAssistantId: 'a-1' })
        reconcileBuiltinIris('toggle')
        expect(DBState.db.defaultUtilityAssistantId).toBe('a-1')
        expect(readAssistants(DBState.db.utilityAssistants).filter((view) => view.readable).map((view) => view.id)).toEqual(['a-1', ID])
        expect(assistants()[0]).toEqual({ v: 1, id: 'a-1', presetId: 'p' })
    })
})

describe('T29: the toggle starts the Iris history import', () => {
    test('a seed and a present built-in start it once each; a toggle off, an off page and a refusal do not', async () => {
        irisToggled(true)
        await vi.waitFor(() => expect(h.importAfterSeed).toHaveBeenCalledTimes(1))
        irisToggled(true)
        await vi.waitFor(() => expect(h.importAfterSeed).toHaveBeenCalledTimes(2))

        irisToggled(false)
        DBState.db.irisEnabled = false
        irisToggled(true)
        page({ utilityAssistants: 'not a list' })
        irisToggled(true)
        await new Promise((resolve) => setTimeout(resolve, 20))
        expect(h.importAfterSeed).toHaveBeenCalledTimes(2)
    })

    test('a repaired built-in starts it', async () => {
        page({ taskPresets: [], utilityAssistants: [{ v: 1, id: ID, presetId: PRESET, name: 'Iris' }] })
        irisToggled(true)
        await vi.waitFor(() => expect(h.importAfterSeed).toHaveBeenCalledTimes(1))
    })

    test('a rejected import is logged, never thrown into the toggle', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
        h.importAfterSeed.mockRejectedValueOnce(new Error('boom'))
        expect(() => irisToggled(true)).not.toThrow()
        await vi.waitFor(() => expect(logged).toHaveBeenCalled())
        logged.mockRestore()
    })
})

describe('the reads epoch of the built-in', () => {
    test('R12 a toggle seed stores a token and a boot seed stores no key', () => {
        reconcileBuiltinIris('toggle')
        expect(builtinRows()[0].readsEpoch).toMatch(/^[0-9a-f-]{36}$/)
        page()
        reconcileBuiltinIris('boot')
        expect(Object.hasOwn(builtinRows()[0], 'readsEpoch')).toBe(false)
    })

    test('R10 the toggle off stores a fresh token', () => {
        irisToggled(true)
        const before = builtinRows()[0].readsEpoch
        expect(before).toMatch(/^[0-9a-f-]{36}$/)
        DBState.db.irisEnabled = false
        irisToggled(false)
        const after = builtinRows()[0].readsEpoch
        expect(after).toMatch(/^[0-9a-f-]{36}$/)
        expect(after).not.toBe(before)
    })
})
