// @vitest-environment jsdom
// The preset's own custom flag switch and flag list through the real history service, the real history model and the real
// preset adapter over a real `$state` database and the real producers. Regression reproducers (they fail on a staged base
// built by the mutant named in each block): the toggle order and the unknown entries (P-e2a), the foreign and absent
// readings (P-e2b), the list equality (P-e2c) and the routing of an edit to the copy that is live (P-e3a, P-e3b). The
// compatibility guard P-e3c: an edit of other keys gives a stored preset no default-filled key.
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
}) as unknown as typeof import('src/ts/globalApi.svelte')
)

vi.mock('src/ts/alert', () => ({ alertSelect: vi.fn() }))

import { DBState } from 'src/ts/stores.svelte'
import { changeToPreset, presetFromWorkingSettings, type Database } from 'src/ts/storage/database.svelte'
import { toggledFlags } from 'src/ts/setting/customFlagBlocks'
import { readPresetField, presetOwnerKey } from 'src/ts/studio/edit/presetTarget'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { resetStudioScreenForTests } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../ownerHistory.svelte'
import type { OwnerKey } from '../ownerPhase'
import type { SetPath } from '../historyModel'
import { createFakeClock } from './historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from './studioStoreDoubles'

// The paths as literals: the reproducer must not depend on anything the change adds besides the rows themselves.
const FLAGS = 'presetCustomFlags' as SetPath
const ENABLE = 'presetEnableCustomFlags' as SetPath

let service: OwnerHistoryService
let ids: string[]
let keys: OwnerKey[]

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>
const read = (id: string, path: SetPath): unknown => readPresetField(id, path as never)

// Slot 0 is active; slots 1 and 2 are the real producer's copy of the working settings.
function seed(): void {
    ids = seedPresetDb([presetNamed('A', 'a'), presetNamed('B', 'b'), presetNamed('C', 'c')], 0, 'a')
    dbBag().customFlags = []
    dbBag().enableCustomFlags = false
    for (const index of [1, 2]) {
        DBState.db.botPresets[index] = { ...presetFromWorkingSettings(DBState.db as unknown as Database, `P${index}`, ''), id: ids[index] }
    }
    keys = ids.map((id) => presetOwnerKey(id))
}

beforeEach(() => {
    h.marks = 0
    resetStudioScreenForTests()
    seed()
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
})

afterEach(() => {
    resetStudioScreenForTests()
})

function currentList(id: string): readonly number[] {
    const result = read(id, FLAGS) as { had: unknown; value?: unknown }
    return Array.isArray(result.value) ? (result.value as number[]) : []
}

// What the form does on a button click: the toggled list as one step of its own.
function toggle(index: number, flag: number) {
    const result = service.editField(keys[index], FLAGS, toggledFlags(currentList(ids[index]), flag), { coalesceKey: null })
    service.closeOpenStep(keys[index])
    return result
}

function setList(index: number, list: number[]) {
    const result = service.editField(keys[index], FLAGS, list, { coalesceKey: null })
    service.closeOpenStep(keys[index])
    return result
}

function setSwitch(index: number, next: boolean) {
    const result = service.editValue(keys[index], ENABLE, next, { coalesce: false })
    service.closeOpenStep(keys[index])
    return result
}

describe('P-e2a: the toggle order, through the real service and undo/redo', () => {
    test('an absent flag is appended, the order of the rest is kept', () => {
        dbBag().customFlags = [5, 2]
        expect(toggle(0, 7)).toEqual({ ok: true })
        expect(dbBag().customFlags).toEqual([5, 2, 7])
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(dbBag().customFlags).toEqual([5, 2])
        expect(service.redo(keys[0])).toEqual({ ok: true })
        expect(dbBag().customFlags).toEqual([5, 2, 7])
    })

    test('a present flag leaves with every equal entry, so [3,3,5] clicked on 3 is [5]', () => {
        dbBag().customFlags = [3, 3, 5]
        expect(toggle(0, 3)).toEqual({ ok: true })
        expect(dbBag().customFlags).toEqual([5])
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(dbBag().customFlags).toEqual([3, 3, 5])
        expect(service.redo(keys[0])).toEqual({ ok: true })
        expect(dbBag().customFlags).toEqual([5])
    })

    test('an unknown stored entry survives a toggle of another flag and keeps its place', () => {
        dbBag().customFlags = [99, 4, 11]
        expect(toggle(0, 4)).toEqual({ ok: true })
        expect(dbBag().customFlags).toEqual([99, 11])
        expect(toggle(0, 6)).toEqual({ ok: true })
        expect(dbBag().customFlags).toEqual([99, 11, 6])
    })

    test('the same on an inactive slot', () => {
        slotBag(1).customFlags = [3, 3, 5, 99]
        expect(toggle(1, 3)).toEqual({ ok: true })
        expect(slotBag(1).customFlags).toEqual([5, 99])
        expect(service.undo(keys[1])).toEqual({ ok: true })
        expect(slotBag(1).customFlags).toEqual([3, 3, 5, 99])
        expect(dbBag().customFlags, 'the working copy is untouched').toEqual([])
    })

    test('the switch is one step of its own and hiding never deletes the list', () => {
        dbBag().customFlags = [3]
        expect(setSwitch(0, true)).toEqual({ ok: true })
        expect(dbBag().enableCustomFlags).toBe(true)
        expect(setSwitch(0, false)).toEqual({ ok: true })
        expect(dbBag().enableCustomFlags).toBe(false)
        expect(dbBag().customFlags).toEqual([3])
        expect(service.view(keys[0]).done).toHaveLength(2)
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(dbBag().enableCustomFlags).toBe(true)
        expect(dbBag().customFlags).toEqual([3])
    })
})

describe('P-e2b: absent and foreign readings', () => {
    test('absent keys read off and an empty list, a read never writes', () => {
        delete dbBag().customFlags
        delete dbBag().enableCustomFlags
        delete slotBag(1).customFlags
        delete slotBag(1).enableCustomFlags
        const before = JSON.stringify(DBState.db)
        for (const id of [ids[0], ids[1]]) {
            expect(read(id, FLAGS), id).toEqual({ had: true, value: [] })
            expect(read(id, ENABLE), id).toEqual({ had: true, value: false })
        }
        expect(JSON.stringify(DBState.db)).toBe(before)
    })

    test('the first edit of an absent list writes only that key and its undo puts the empty list back', () => {
        delete slotBag(1).customFlags
        const keysBefore = Object.keys(slotBag(1)).sort()
        expect(toggle(1, 3)).toEqual({ ok: true })
        expect(slotBag(1).customFlags).toEqual([3])
        expect(Object.keys(slotBag(1)).sort()).toEqual([...keysBefore, 'customFlags'].sort())
        expect(service.undo(keys[1])).toEqual({ ok: true })
        expect(slotBag(1).customFlags).toEqual([])
        expect(JSON.stringify(slotBag(1))).not.toContain('undefined')
    })

    test('a foreign list value is shown as foreign, an edit replaces it and an undo restores it exactly', () => {
        for (const foreign of ['x', null, [3, 'x'], { a: 1 }, 7] as const) {
            dbBag().customFlags = foreign
            expect(read(ids[0], FLAGS), String(JSON.stringify(foreign))).toEqual({ had: 'foreign', value: foreign })
            expect(setList(0, [3])).toEqual({ ok: true })
            expect(dbBag().customFlags).toEqual([3])
            expect(service.undo(keys[0])).toEqual({ ok: true })
            expect(Object.hasOwn(dbBag(), 'customFlags')).toBe(true)
            expect(dbBag().customFlags).toEqual(foreign)
        }
    })

    test('a foreign list value on an inactive slot goes back byte for byte', () => {
        slotBag(1).customFlags = [1, 'two']
        expect(read(ids[1], FLAGS)).toEqual({ had: 'foreign', value: [1, 'two'] })
        expect(setList(1, [2])).toEqual({ ok: true })
        expect(service.undo(keys[1])).toEqual({ ok: true })
        expect(slotBag(1).customFlags).toEqual([1, 'two'])
    })

    test('a non-boolean switch is foreign, replaced by an edit and restored by its undo', () => {
        dbBag().enableCustomFlags = 'yes'
        expect(read(ids[0], ENABLE)).toEqual({ had: 'foreign', value: 'yes' })
        expect(setSwitch(0, true)).toEqual({ ok: true })
        expect(dbBag().enableCustomFlags).toBe(true)
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(dbBag().enableCustomFlags).toBe('yes')
    })
})

describe('P-e2c: equality of lists is structural', () => {
    test('an edit to an equal list in a new array records no step', () => {
        dbBag().customFlags = [3, 5]
        expect(setList(0, [3, 5])).toEqual({ ok: true, unchanged: true })
        expect(service.view(keys[0]).done).toHaveLength(0)
    })

    test('an edit to a different list records one step, and so does a different order', () => {
        dbBag().customFlags = [3, 5]
        expect(setList(0, [5, 3])).toEqual({ ok: true })
        expect(service.view(keys[0]).done).toHaveLength(1)
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(dbBag().customFlags).toEqual([3, 5])
    })

    test('the recorded before and after never alias the live list', () => {
        dbBag().customFlags = [3, 5]
        const next = [3, 5, 7]
        expect(service.editField(keys[0], FLAGS, next, { coalesceKey: null })).toEqual({ ok: true })
        service.closeOpenStep(keys[0])
        next.push(99)
        expect(dbBag().customFlags).toEqual([3, 5, 7])
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(dbBag().customFlags).toEqual([3, 5])
        expect(service.redo(keys[0])).toEqual({ ok: true })
        expect(dbBag().customFlags).toEqual([3, 5, 7])
    })
})

describe('P-e3a: an edit of an inactive preset lands on its slot and follows the preset into the working copy', () => {
    test('edit, switch to the preset, undo on the working copy', () => {
        dbBag().customFlags = [1]
        dbBag().enableCustomFlags = false
        expect(toggle(1, 3)).toEqual({ ok: true })
        expect(setSwitch(1, true)).toEqual({ ok: true })
        expect(slotBag(1).customFlags).toEqual([3])
        expect(slotBag(1).enableCustomFlags).toBe(true)
        expect(dbBag().customFlags, 'the working copy is untouched while inactive').toEqual([1])
        expect(dbBag().enableCustomFlags).toBe(false)
        changeToPreset(1)
        expect(dbBag().customFlags).toEqual([3])
        expect(dbBag().enableCustomFlags).toBe(true)
        expect(service.undo(keys[1])).toEqual({ ok: true })
        expect(dbBag().enableCustomFlags).toBe(false)
        expect(service.undo(keys[1])).toEqual({ ok: true })
        expect(dbBag().customFlags).toEqual([])
        expect(slotBag(0).customFlags, 'the slot of the former active preset keeps what the switch saved').toEqual([1])
    })

    test('the read of an inactive preset follows its own slot, not the working copy', () => {
        dbBag().enableCustomFlags = true
        slotBag(1).enableCustomFlags = false
        slotBag(2).enableCustomFlags = true
        dbBag().enableCustomFlags = false
        expect(read(ids[1], ENABLE)).toEqual({ had: true, value: false })
        expect(read(ids[2], ENABLE)).toEqual({ had: true, value: true })
        expect(read(ids[0], ENABLE)).toEqual({ had: true, value: false })
    })
})

describe('P-e3b: an edit of the active preset lands on the working copy and follows it into its slot', () => {
    test('edit, switch away, undo on the slot, working copy of the new preset untouched', () => {
        expect(toggle(0, 3)).toEqual({ ok: true })
        expect(dbBag().customFlags).toEqual([3])
        expect(slotBag(0).customFlags, 'the slot is not written while active').toBeUndefined()
        changeToPreset(1)
        expect(slotBag(0).customFlags).toEqual([3])
        expect(dbBag().customFlags, 'the new active preset keeps its own list').toEqual([])
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(slotBag(0).customFlags).toEqual([])
        expect(dbBag().customFlags).toEqual([])
        expect(service.redo(keys[0])).toEqual({ ok: true })
        expect(slotBag(0).customFlags).toEqual([3])
    })

    test('the save and the switch back round-trip the edited lists', () => {
        expect(toggle(0, 3)).toEqual({ ok: true })
        expect(toggle(0, 5)).toEqual({ ok: true })
        expect(setSwitch(0, true)).toEqual({ ok: true })
        changeToPreset(1)
        changeToPreset(0)
        expect(dbBag().customFlags).toEqual([3, 5])
        expect(dbBag().enableCustomFlags).toBe(true)
        expect(slotBag(1).customFlags).toEqual([])
    })
})

describe('P-e3c: no default-filled key from an edit of other keys (compatibility guard, passes before and after)', () => {
    test('a stored preset without the keys keeps them absent when another key is edited', () => {
        delete slotBag(1).customFlags
        delete slotBag(1).enableCustomFlags
        const before = Object.keys(slotBag(1)).sort()
        expect(service.editText(keys[1], 'presetJsonSchema' as SetPath, 'schema', 'single')).toEqual({ ok: true })
        service.closeOpenStep(keys[1])
        expect(Object.keys(slotBag(1)).sort()).toEqual([...before, 'jsonSchema'].filter((key, index, all) => all.indexOf(key) === index).sort())
        expect(Object.hasOwn(slotBag(1), 'customFlags')).toBe(false)
        expect(Object.hasOwn(slotBag(1), 'enableCustomFlags')).toBe(false)
    })

    test('an edit of the list carries only that key', () => {
        delete slotBag(1).enableCustomFlags
        expect(toggle(1, 3)).toEqual({ ok: true })
        expect(Object.hasOwn(slotBag(1), 'enableCustomFlags')).toBe(false)
    })
})
