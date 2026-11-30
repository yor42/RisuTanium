// @vitest-environment jsdom
// The Ooba parameters and optional arguments of the preset advanced form through the real history service, the real
// history model and the real preset adapter over a real `$state` database and the real producers: an optional argument is
// switched off by a step that stores a foreign `null` and undone to exactly the state it had (a value, a classic-written
// `null`, another stored type, or absent); an absent `ooba` leaf of the active preset reads its working default so the first
// edit is undoable, while an inactive preset reads it absent and undo deletes it.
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
import { changeToPreset, defaultOoba, presetFromWorkingSettings, type Database } from 'src/ts/storage/database.svelte'
import { readPresetField, presetOwnerKey } from 'src/ts/studio/edit/presetTarget'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { resetStudioScreenForTests } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../ownerHistory.svelte'
import type { OwnerKey } from '../ownerPhase'
import type { SetPath } from '../historyModel'
import { createFakeClock } from './historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from './studioStoreDoubles'

// The paths as literals: the reproducer must not depend on anything the change adds besides the rows themselves.
const MIN_P = 'presetOobaArgMinP' as SetPath
const NAME1 = 'presetOobaArgName1' as SetPath
const TOP_A = 'presetOobaTopA' as SetPath
const REPETITION = 'presetOobaRepetitionPenalty' as SetPath
const SKIP_SPECIAL = 'presetOobaSkipSpecialTokens' as SetPath
const USE_NAME = 'presetOobaUseName' as SetPath

let service: OwnerHistoryService
let ids: string[]
let keys: OwnerKey[]

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>
const oobaOf = (holder: Record<string, unknown>): Record<string, unknown> => holder.ooba as Record<string, unknown>
const formatingOf = (holder: Record<string, unknown>): Record<string, unknown> => oobaOf(holder).formating as Record<string, unknown>
const argsOf = (holder: Record<string, unknown>): Record<string, unknown> => holder.reverseProxyOobaArgs as Record<string, unknown>
const read = (id: string, path: SetPath): unknown => readPresetField(id, path as never)

// Slot 0 is active; slots 1 and 2 are the real producer's copy of the working settings, so each holds its own ooba and args.
function seed(): void {
    ids = seedPresetDb([presetNamed('A', 'a'), presetNamed('B', 'b'), presetNamed('C', 'c')], 0, 'a')
    dbBag().ooba = structuredClone(defaultOoba)
    dbBag().reverseProxyOobaArgs = { mode: 'instruct' }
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

const value = (owner: OwnerKey, path: SetPath, next: number | boolean) => {
    const result = service.editValue(owner, path, next, { coalesce: false })
    service.closeOpenStep(owner)
    return result
}

const off = (owner: OwnerKey, path: SetPath) => {
    const result = service.setNull(owner, path)
    service.closeOpenStep(owner)
    return result
}

describe('P-c4: an optional argument is switched off by a stored null and undone to the state it had', () => {
    // The off encoding is classic's `null` write (OptionalInput); the reproducer base is the plain not-set rule, where off
    // deletes the key, so an off from absent leaves the key absent and an undo from a stored null deletes it.
    test('off from a value stores null (not a deleted key) and undo restores the value', () => {
        argsOf(dbBag()).min_p = 0.5
        expect(off(keys[0], MIN_P)).toEqual({ ok: true })
        expect(Object.hasOwn(argsOf(dbBag()), 'min_p')).toBe(true)
        expect(argsOf(dbBag()).min_p).toBeNull()
        expect(read(ids[0], MIN_P)).toEqual({ had: 'foreign', value: null })
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(argsOf(dbBag()).min_p).toBe(0.5)
        expect(service.redo(keys[0])).toEqual({ ok: true })
        expect(argsOf(dbBag()).min_p).toBeNull()
    })

    test('off from absent stores null and undo makes the key absent again', () => {
        expect(read(ids[1], MIN_P)).toEqual({ had: false })
        expect(off(keys[1], MIN_P)).toEqual({ ok: true })
        expect(argsOf(slotBag(1)).min_p).toBeNull()
        expect(service.undo(keys[1])).toEqual({ ok: true })
        expect(Object.hasOwn(argsOf(slotBag(1)), 'min_p')).toBe(false)
    })

    test('a stored null reads off; off again changes nothing; on from null and its undo put the null back', () => {
        argsOf(dbBag()).min_p = null
        expect(read(ids[0], MIN_P)).toEqual({ had: 'foreign', value: null })
        expect(off(keys[0], MIN_P)).toEqual({ ok: true, unchanged: true })
        expect(service.view(keys[0]).done).toHaveLength(0)
        expect(value(keys[0], MIN_P, 0)).toEqual({ ok: true })
        expect(argsOf(dbBag()).min_p).toBe(0)
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(Object.hasOwn(argsOf(dbBag()), 'min_p')).toBe(true)
        expect(argsOf(dbBag()).min_p).toBeNull()
    })

    test('on from absent and its undo leave the key absent', () => {
        expect(value(keys[0], MIN_P, 0)).toEqual({ ok: true })
        expect(argsOf(dbBag()).min_p).toBe(0)
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(Object.hasOwn(argsOf(dbBag()), 'min_p')).toBe(false)
    })

    test('a stored string (a preset file converted by another tool) is put back by undo, byte for byte', () => {
        argsOf(dbBag()).min_p = '0.3'
        expect(read(ids[0], MIN_P)).toEqual({ had: 'foreign', value: '0.3' })
        expect(value(keys[0], MIN_P, 0.5)).toEqual({ ok: true })
        expect(argsOf(dbBag()).min_p).toBe(0.5)
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(argsOf(dbBag()).min_p).toBe('0.3')
    })

    test('a text argument is switched on and off the same way, and no step ever stores undefined', () => {
        expect(service.editText(keys[1], NAME1, '', 'single')).toEqual({ ok: true })
        expect(argsOf(slotBag(1)).name1).toBe('')
        expect(off(keys[1], NAME1)).toEqual({ ok: true })
        expect(argsOf(slotBag(1)).name1).toBeNull()
        expect(service.undo(keys[1])).toEqual({ ok: true })
        expect(argsOf(slotBag(1)).name1).toBe('')
        expect(JSON.stringify(slotBag(1).reverseProxyOobaArgs)).not.toContain('undefined')
        expect(JSON.stringify(dbBag().reverseProxyOobaArgs)).not.toContain('undefined')
    })
})

describe('P-c9: the null intent', () => {
    test('is refused on a path that does not keep foreign readings and on a path of no preset row', () => {
        expect(service.setNull(keys[0], 'presetTemperature' as SetPath)).toEqual({ ok: false, reason: 'precondition' })
        expect(service.setNull(keys[0], 'presetName' as SetPath)).toEqual({ ok: false, reason: 'precondition' })
        expect(service.setNull(keys[0], 'desc' as SetPath)).toEqual({ ok: false, reason: 'precondition' })
        expect(dbBag().temperature).toBe(77)
    })

    test('records the stored foreign null as the step\'s before, so an undo after a switch hits the working copy', () => {
        argsOf(slotBag(1)).min_p = 0.5
        expect(off(keys[1], MIN_P)).toEqual({ ok: true })
        expect(argsOf(slotBag(1)).min_p).toBeNull()
        changeToPreset(1)
        expect(argsOf(dbBag()).min_p).toBeNull()
        expect(service.undo(keys[1])).toEqual({ ok: true })
        expect(argsOf(dbBag()).min_p).toBe(0.5)
    })
})

describe('P-c4b: an absent ooba leaf of the active preset reads its working default, so the first edit is undoable', () => {
    // The reproducer base is the plain keeps rule (no working default): the leaf reads not set, the step records a not-set
    // before, and its undo is refused on the active copy, leaving the edited value.
    function dropLeaves(holder: Record<string, unknown>): void {
        delete oobaOf(holder).top_a
        delete oobaOf(holder).repetition_penalty
        delete oobaOf(holder).skip_special_tokens
        delete formatingOf(holder).useName
    }

    test('the reading is the working default, not the slider minimum', () => {
        dropLeaves(dbBag())
        expect(read(ids[0], TOP_A)).toEqual({ had: true, value: 0 })
        expect(read(ids[0], REPETITION)).toEqual({ had: true, value: 1.15 })
        expect(read(ids[0], SKIP_SPECIAL)).toEqual({ had: true, value: true })
        expect(read(ids[0], USE_NAME)).toEqual({ had: true, value: false })
    })

    test('the first edit of a slider is undone to the default (a present leaf) and redone', () => {
        dropLeaves(dbBag())
        expect(value(keys[0], TOP_A, 0.5)).toEqual({ ok: true })
        expect(oobaOf(dbBag()).top_a).toBe(0.5)
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(Object.hasOwn(oobaOf(dbBag()), 'top_a')).toBe(true)
        expect(oobaOf(dbBag()).top_a).toBe(0)
        expect(service.redo(keys[0])).toEqual({ ok: true })
        expect(oobaOf(dbBag()).top_a).toBe(0.5)
    })

    test('the first edit of a slider whose default is not its minimum undoes to the default', () => {
        dropLeaves(dbBag())
        expect(value(keys[0], REPETITION, 1.4)).toEqual({ ok: true })
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(oobaOf(dbBag()).repetition_penalty).toBe(1.15)
    })

    test('a check leaf and the nested check undo to their defaults', () => {
        dropLeaves(dbBag())
        expect(value(keys[0], SKIP_SPECIAL, false)).toEqual({ ok: true })
        expect(oobaOf(dbBag()).skip_special_tokens).toBe(false)
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(oobaOf(dbBag()).skip_special_tokens).toBe(true)
        expect(value(keys[0], USE_NAME, true)).toEqual({ ok: true })
        expect(formatingOf(dbBag()).useName).toBe(true)
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(formatingOf(dbBag()).useName).toBe(false)
    })

    test('an edit equal to the default is no step and leaves the leaf absent; no read ever writes', () => {
        dropLeaves(dbBag())
        const before = JSON.stringify(DBState.db)
        for (const path of [TOP_A, REPETITION, SKIP_SPECIAL, USE_NAME]) {
            read(ids[0], path)
        }
        expect(JSON.stringify(DBState.db)).toBe(before)
        expect(value(keys[0], TOP_A, 0)).toEqual({ ok: true, unchanged: true })
        expect(Object.hasOwn(oobaOf(dbBag()), 'top_a')).toBe(false)
        expect(service.view(keys[0]).done).toHaveLength(0)
    })

    test('an absent formating on the active copy reads not set and refuses the edit, writing nothing', () => {
        delete oobaOf(dbBag()).formating
        expect(read(ids[0], USE_NAME)).toEqual({ had: false })
        const before = JSON.stringify(DBState.db)
        expect(value(keys[0], USE_NAME, true)).toEqual({ ok: false, reason: 'precondition' })
        expect(JSON.stringify(DBState.db)).toBe(before)
        expect(oobaOf(dbBag()).formating).toBeUndefined()
    })
})

describe('P-c4c: an inactive own ooba lacking a leaf reads not set and undo deletes the leaf', () => {
    test('edit, undo and a switch', () => {
        delete oobaOf(slotBag(1)).top_a
        expect(read(ids[1], TOP_A)).toEqual({ had: false })
        expect(value(keys[1], TOP_A, 0.5)).toEqual({ ok: true })
        expect(oobaOf(slotBag(1)).top_a).toBe(0.5)
        expect(service.undo(keys[1])).toEqual({ ok: true })
        expect(Object.hasOwn(oobaOf(slotBag(1)), 'top_a')).toBe(false)
        changeToPreset(1)
        expect(oobaOf(dbBag()).top_a).toBeUndefined()
    })

    test('the nested useName undo deletes the leaf from formating, not from the ooba object', () => {
        delete formatingOf(slotBag(1)).useName
        expect(read(ids[1], USE_NAME)).toEqual({ had: false })
        expect(value(keys[1], USE_NAME, true)).toEqual({ ok: true })
        expect(formatingOf(slotBag(1)).useName).toBe(true)
        expect(service.undo(keys[1])).toEqual({ ok: true })
        expect(Object.hasOwn(formatingOf(slotBag(1)), 'useName')).toBe(false)
        expect(Object.hasOwn(oobaOf(slotBag(1)), 'useName')).toBe(false)
    })

    test('a step recorded while inactive is refused once the preset is active (the keeps rule), the value unchanged', () => {
        delete oobaOf(slotBag(1)).top_a
        expect(value(keys[1], TOP_A, 0.5)).toEqual({ ok: true })
        changeToPreset(1)
        expect(oobaOf(dbBag()).top_a).toBe(0.5)
        expect(service.undo(keys[1])).toEqual({ ok: false, reason: 'precondition' })
        expect(oobaOf(dbBag()).top_a).toBe(0.5)
    })
})

describe('P-c4d: an inactive slot without ooba reads the working leaf under the inactive rule', () => {
    test('an absent working leaf stays not set; the first edit copies the whole object and undo deletes only the leaf', () => {
        delete oobaOf(dbBag()).top_a
        delete slotBag(2).ooba
        expect(read(ids[2], TOP_A)).toEqual({ had: false })
        expect(value(keys[2], TOP_K, 33)).toEqual({ ok: true })
        const copy = oobaOf(slotBag(2))
        expect(copy.top_k).toBe(33)
        expect(Object.hasOwn(copy, 'top_a')).toBe(false)
        expect(copy.top_p).toBe(0.9)
        expect(value(keys[2], TOP_A, 0.5)).toEqual({ ok: true })
        expect(service.undo(keys[2])).toEqual({ ok: true })
        expect(Object.hasOwn(oobaOf(slotBag(2)), 'top_a')).toBe(false)
        expect(oobaOf(slotBag(2)).top_k, 'the container stays').toBe(33)
    })
})

const TOP_K = 'presetOobaTopK' as SetPath

describe('P-c4e: a stored null on an active ooba leaf is a foreign reading, never filled', () => {
    test('edit and undo put the null back', () => {
        oobaOf(dbBag()).top_a = null
        expect(read(ids[0], TOP_A)).toEqual({ had: 'foreign', value: null })
        expect(value(keys[0], TOP_A, 0.5)).toEqual({ ok: true })
        expect(oobaOf(dbBag()).top_a).toBe(0.5)
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(Object.hasOwn(oobaOf(dbBag()), 'top_a')).toBe(true)
        expect(oobaOf(dbBag()).top_a).toBeNull()
    })
})
