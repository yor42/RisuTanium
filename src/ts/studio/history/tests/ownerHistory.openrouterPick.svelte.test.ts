// @vitest-environment jsdom
// The OpenRouter grid pick of a preset through the real history service, the real history model and the real preset adapter
// over a real `$state` database and the real `changeToPreset`: the builder's ops, label and unchanged refusal, the pair moving
// as one step through undo and redo, the routing by the live copy, and a restore that never writes the display name without
// the model. Outside changes are assigned to the database fields directly, the way the classic picker writes them.
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

const h = vi.hoisted(() => ({ marks: 0 }))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Record<string, unknown> })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        clearCharEmotionCache: vi.fn(),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    getSaveMarkCount: () => h.marks,
    downloadFile: vi.fn(),
    saveAsset: vi.fn(),
    readImage: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock('src/ts/alert', () => ({ alertSelect: vi.fn() }))

import { DBState } from 'src/ts/stores.svelte'
import { changeToPreset } from 'src/ts/storage/database.svelte'
import { resetOpenPresetFormForTests } from 'src/ts/studio/edit/openPresetForm.svelte'
import { openrouterPickBuild } from 'src/ts/studio/edit/presetOpenrouterPick'
import { presetAdapter, presetOwnerKey } from 'src/ts/studio/edit/presetTarget'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { resetStudioScreenForTests } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../ownerHistory.svelte'
import { isRestoreFollower, RESTORE_DISPLAY_ORDER, type LiveReader, type RestorePoint, type SetPath } from '../historyModel'
import type { OwnerKey } from '../ownerPhase'
import { createFakeClock } from './historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from './studioStoreDoubles'

const MODEL = 'presetOpenrouterRequestModel' as const
const NAME = 'presetOpenrouterRequestModelName' as const

let service: OwnerHistoryService
let ids: string[]
let keys: OwnerKey[]

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>

function build(): void {
    service = createOwnerHistoryService({
        store: createMemoryStudioStore({ pageSession: 'p1' }),
        claim: createClaimDouble(),
        clock: createFakeClock(1000),
        pageSession: 'p1',
        getVisitId: () => 'v1',
        getMarkCount: () => h.marks,
        registerLeaveFlush: () => () => {},
        openModuleId: () => 'M1',
    })
}

// Preset 0 is active and holds a model and a name; presets 1 and 2 hold neither.
function seed(): void {
    ids = seedPresetDb([presetNamed('A', 'a'), presetNamed('B', 'b'), presetNamed('C', 'c')], 0, 'a')
    keys = ids.map((id) => presetOwnerKey(id))
    dbBag().openrouterRequestModel = 'working/model'
    dbBag().openrouterRequestModelName = 'Stale'
}

beforeEach(() => {
    h.marks = 0
    resetStudioScreenForTests()
    resetOpenPresetFormForTests()
    seed()
    build()
})

afterEach(() => {
    resetStudioScreenForTests()
    resetOpenPresetFormForTests()
})

function pick(index: number, model: string, name: string) {
    const result = service.sessionEdit(keys[index], openrouterPickBuild(model, name))
    service.closeOpenStep(keys[index])
    flushSync()
    return result
}

// The reader the adapter hands a builder for the preset.
function reader(index: number): LiveReader {
    const resolved = presetAdapter.resolve(ids[index])
    if (resolved.ok === false) {
        throw new Error('preset does not resolve')
    }
    return resolved.target.reader
}

describe('T8: the pick builder', () => {
    test('two set ops, the model then the name, labelled as the model, never coalesced', () => {
        const built = openrouterPickBuild('acme/one', 'Acme One')(reader(0))
        expect(built).toMatchObject({
            ok: true,
            label: { kind: 'field', field: MODEL },
            coalesceKey: null,
            ops: [
                { op: 'set', path: MODEL, before: { had: true, value: 'working/model' }, after: { had: true, value: 'acme/one' } },
                { op: 'set', path: NAME, before: { had: true, value: 'Stale' }, after: { had: true, value: 'Acme One' } },
            ],
            writes: [
                { op: 'set', path: MODEL, value: { had: true, value: 'acme/one' } },
                { op: 'set', path: NAME, value: { had: true, value: 'Acme One' } },
            ],
        })
    })

    test('an equal model leaves the name op alone, an equal name leaves the model op alone, and an equal pair is unchanged', () => {
        const nameOnly = openrouterPickBuild('working/model', 'Acme One')(reader(0))
        expect(nameOnly).toMatchObject({ ok: true, ops: [{ op: 'set', path: NAME }] })
        const modelOnly = openrouterPickBuild('acme/one', 'Stale')(reader(0))
        expect(modelOnly).toMatchObject({ ok: true, ops: [{ op: 'set', path: MODEL }] })
        expect(openrouterPickBuild('working/model', 'Stale')(reader(0))).toEqual({ ok: false, reason: 'unchanged' })
    })
})

describe('the pair moves as one step', () => {
    test('undo and redo move model and name together, and the step is not joined to a neighbour', () => {
        expect(pick(0, 'acme/one', 'Acme One')).toEqual({ ok: true })
        expect(pick(0, 'acme/two', 'Acme Two')).toEqual({ ok: true })
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect([dbBag().openrouterRequestModel, dbBag().openrouterRequestModelName]).toEqual(['acme/one', 'Acme One'])
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect([dbBag().openrouterRequestModel, dbBag().openrouterRequestModelName]).toEqual(['working/model', 'Stale'])
        expect(service.redo(keys[0])).toEqual({ ok: true })
        expect([dbBag().openrouterRequestModel, dbBag().openrouterRequestModelName]).toEqual(['acme/one', 'Acme One'])
    })

    test('T10: after another preset became active, an undo of the earlier pick writes the slot only', () => {
        expect(pick(0, 'acme/one', 'Acme One')).toEqual({ ok: true })
        changeToPreset(1)
        const working = [dbBag().openrouterRequestModel, dbBag().openrouterRequestModelName]
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect([dbBag().openrouterRequestModel, dbBag().openrouterRequestModelName]).toEqual(working)
        expect([slotBag(0).openrouterRequestModel, slotBag(0).openrouterRequestModelName]).toEqual(['working/model', 'Stale'])
    })
})

describe('T11: restore never writes the display name without the model', () => {
    const state = (): unknown[] => [dbBag().openrouterRequestModel, dbBag().openrouterRequestModelName]

    beforeEach(() => {
        expect(pick(0, 'acme/one', 'Acme One')).toEqual({ ok: true })
    })

    test('a: nothing changed elsewhere, both go back', () => {
        expect(service.restore(keys[0], new Set())).toMatchObject({ ok: true })
        expect(state()).toEqual(['working/model', 'Stale'])
    })

    test('b: both changed elsewhere and the model is kept, both stay at the outside values', () => {
        dbBag().openrouterRequestModel = 'ext/model'
        dbBag().openrouterRequestModelName = 'Ext'
        service.restore(keys[0], new Set([MODEL]))
        expect(state()).toEqual(['ext/model', 'Ext'])
    })

    test('c: only the model changed elsewhere and is kept, the name is not written', () => {
        dbBag().openrouterRequestModel = 'ext/model'
        service.restore(keys[0], new Set([MODEL]))
        expect(state()).toEqual(['ext/model', 'Acme One'])
    })

    test('d: only the name changed elsewhere and nothing is kept, both go back', () => {
        dbBag().openrouterRequestModelName = 'Ext'
        expect(service.restore(keys[0], new Set())).toMatchObject({ ok: true })
        expect(state()).toEqual(['working/model', 'Stale'])
    })

    test('e: only the name changed elsewhere and its own keep is named, both still go back', () => {
        dbBag().openrouterRequestModelName = 'Ext'
        expect(service.restore(keys[0], new Set([NAME]))).toMatchObject({ ok: true })
        expect(state()).toEqual(['working/model', 'Stale'])
    })

    test('f: a name-only step stands as its own restorable field', () => {
        expect(service.undo(keys[0])).toEqual({ ok: true })
        service.closeOpenStep(keys[0])
        expect(pick(0, 'working/model', 'Renamed')).toEqual({ ok: true })
        expect(service.restore(keys[0], new Set())).toMatchObject({ ok: true })
        expect(dbBag().openrouterRequestModelName).toBe('Stale')
    })
})

describe('T12: the follower relation', () => {
    const point = (paths: SetPath[]): RestorePoint => ({ fields: Object.fromEntries(paths.map((path) => [path, { before: { had: true, value: 'x' }, last: { had: true, value: 'y' } }])) }) as unknown as RestorePoint

    test('the name follows the model only while the point holds the model too', () => {
        expect(isRestoreFollower(NAME, point([MODEL, NAME]))).toBe(true)
        expect(isRestoreFollower(NAME, point([NAME]))).toBe(false)
        expect(isRestoreFollower(MODEL, point([MODEL, NAME]))).toBe(false)
    })

    test('the model is a display row and the name is registered with it', () => {
        expect(RESTORE_DISPLAY_ORDER).toContain(MODEL)
        expect(RESTORE_DISPLAY_ORDER).toContain(NAME)
    })
})

describe('the adapter and the absent name', () => {
    test('T9: an absent name on the active copy is refused, and on an inactive copy the key is deleted', () => {
        expect(presetAdapter.check(ids[0], [{ op: 'set', path: NAME, value: { had: false } }])).toBe('precondition')
        slotBag(1).openrouterRequestModelName = 'Held'
        expect(presetAdapter.check(ids[1], [{ op: 'set', path: NAME, value: { had: false } }])).toBe('ok')
        expect(presetAdapter.write(ids[1], [{ op: 'set', path: NAME, value: { had: false } }])).toBe(true)
        expect('openrouterRequestModelName' in slotBag(1)).toBe(false)
    })
})
