// @vitest-environment jsdom
// The OpenRouter provider lists of the preset advanced form through the real history service, the real history model and
// the real preset adapter over a real `$state` database: each list operation (add, remove, move) of an active and of an
// inactive preset is one whole-list step that undo restores exactly and redo reapplies, an absent container reads as
// empty lists, and the first write creates the complete container without the view ever writing.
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
import { presetProviderView } from 'src/ts/studio/edit/presetProvider'
import { readPresetField, presetOwnerKey } from 'src/ts/studio/edit/presetTarget'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { resetStudioScreenForTests } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../ownerHistory.svelte'
import type { OwnerKey } from '../ownerPhase'
import type { SetPath } from '../historyModel'
import { createFakeClock } from './historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from './studioStoreDoubles'

// The paths as literals: the reproducer must not depend on anything the change adds besides the rows themselves.
const ORDER = 'presetOpenrouterOrder' as SetPath
const ONLY = 'presetOpenrouterOnly' as SetPath
const IGNORE = 'presetOpenrouterIgnore' as SetPath
const LISTS = [ORDER, ONLY, IGNORE] as const
const KEYS: Record<string, string> = { [ORDER]: 'order', [ONLY]: 'only', [IGNORE]: 'ignore' }

let service: OwnerHistoryService
let ids: string[]
let keys: OwnerKey[]

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>
const container = (index: number | 'db'): Record<string, string[]> | undefined =>
    (index === 'db' ? dbBag().openrouterProvider : slotBag(index).openrouterProvider) as Record<string, string[]> | undefined

function seed(): void {
    ids = seedPresetDb([presetNamed('A', 'a'), presetNamed('B', 'b'), presetNamed('C', 'c')], 0, 'a')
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

const step = (owner: OwnerKey, path: SetPath, value: string[]) => {
    const result = service.editField(owner, path, value, { coalesceKey: null })
    service.closeOpenStep(owner)
    return result
}

// The value of a path as the form reads it, active or not.
const read = (id: string, path: SetPath): unknown => readPresetField(id, path as never)

describe('R-b1: add, remove and move on a list of an active and of an inactive preset are one undoable step each', () => {
    for (const [label, index] of [['inactive', 1], ['active', 0]] as const) {
        const home = (): Record<string, string[]> | undefined => container(index === 0 ? 'db' : 1)
        for (const path of LISTS) {
            test(`${label} preset, ${path}: add, add, move, remove, then undo to the start and redo`, () => {
                const own = keys[index]
                const id = ids[index]
                const history: string[][] = [[]]
                const run = (next: string[]): void => {
                    expect(step(own, path, next)).toEqual({ ok: true })
                    history.push(next)
                    expect(read(id, path)).toEqual({ had: true, value: next })
                }
                run(['openai'])
                run(['openai', 'anthropic'])
                run(['anthropic', 'openai'])
                run(['openai'])
                expect(service.view(own).done).toHaveLength(4)
                // Only the written list changed; the container holds all three keys.
                const lists = home()
                expect(Object.keys(lists ?? {}).sort()).toEqual(['ignore', 'only', 'order'])
                for (const other of LISTS) {
                    expect(lists?.[KEYS[other]], other).toEqual(other === path ? ['openai'] : [])
                }
                for (let at = history.length - 2; at >= 0; at--) {
                    expect(service.undo(own)).toEqual({ ok: true })
                    expect(read(id, path)).toEqual({ had: true, value: history[at] })
                }
                expect(home()?.[KEYS[path]]).toEqual([])
                expect(service.redo(own)).toEqual({ ok: true })
                expect(read(id, path)).toEqual({ had: true, value: ['openai'] })
                // The other copy never moved: an inactive edit leaves the working settings, an active one the slot.
                if (index === 1) {
                    expect(dbBag().openrouterProvider).toBeUndefined()
                } else {
                    expect(slotBag(0).openrouterProvider).toBeUndefined()
                }
            })
        }
    }

    test('an edit that leaves the list as it is is no step and creates no container', () => {
        expect(step(keys[1], ORDER, [])).toEqual({ ok: true, unchanged: true })
        expect(service.view(keys[1]).done).toHaveLength(0)
        expect(slotBag(1).openrouterProvider).toBeUndefined()
    })
})

describe('R-b2: an absent container reads as empty lists, the first write creates the full container and a view writes nothing', () => {
    test('an inactive slot without the container reads present and empty on every list', () => {
        expect(slotBag(1).openrouterProvider).toBeUndefined()
        for (const path of LISTS) {
            expect(read(ids[1], path), path).toEqual({ had: true, value: [] })
        }
    })

    test('the first write creates all three keys, and undo leaves the complete container with the list empty', () => {
        expect(step(keys[1], ONLY, ['a'])).toEqual({ ok: true })
        expect(container(1)).toEqual({ order: [], only: ['a'], ignore: [] })
        expect(service.undo(keys[1])).toEqual({ ok: true })
        expect(container(1)).toEqual({ order: [], only: [], ignore: [] })
        expect(read(ids[1], ONLY)).toEqual({ had: true, value: [] })
        expect(service.redo(keys[1])).toEqual({ ok: true })
        expect(container(1)).toEqual({ order: [], only: ['a'], ignore: [] })
    })

    test('the active preset with db.openrouterProvider undefined creates the container on db', () => {
        expect(dbBag().openrouterProvider).toBeUndefined()
        expect(read(ids[0], IGNORE)).toEqual({ had: true, value: [] })
        expect(step(keys[0], IGNORE, ['x'])).toEqual({ ok: true })
        expect(container('db')).toEqual({ order: [], only: [], ignore: ['x'] })
        expect(slotBag(0).openrouterProvider).toBeUndefined()
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(container('db')).toEqual({ order: [], only: [], ignore: [] })
    })

    test('reading the lists, the view of the preset and every other path writes nothing and records no step', () => {
        const before = JSON.stringify(DBState.db)
        dbBag().aiModel = 'openrouter/x'
        slotBag(1).aiModel = 'openrouter/x'
        const afterModel = JSON.stringify(DBState.db)
        for (const id of ids) {
            presetProviderView(id)
            for (const path of LISTS) {
                read(id, path)
            }
        }
        expect(JSON.stringify(DBState.db)).toBe(afterModel)
        expect(before).not.toBe(afterModel)
        for (const own of keys) {
            expect(service.view(own).done).toHaveLength(0)
        }
        expect(dbBag().openrouterProvider).toBeUndefined()
        expect(slotBag(1).openrouterProvider).toBeUndefined()
    })
})
