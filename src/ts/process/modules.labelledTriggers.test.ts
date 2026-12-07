/**
 * `getLabelledModuleTriggers` in `src/ts/process/modules.ts` builds a module's labelled trigger copies once and hands the
 * same copies to every later call until the module's trigger list, name, id, `lowLevelAccess` or a trigger's own
 * top-level field changes.
 *
 * The real `modules.ts` and `runShared.ts` run; the module list and everything around the file are replaced by recorders,
 * as in `modules.background.test.ts`.
 *
 * Labels: (RR) fails on the tree before the cache; (CG) compatibility guard that holds before and after.
 */

import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    db: { modules: [] as unknown[], enabledModules: [] as string[] },
    list: [] as unknown[],
}))

vi.mock('uuid', () => ({ v4: () => 'uuid' }))
vi.mock(import('src/ts/alert'), () => ({
    alertClear: vi.fn(), alertConfirm: vi.fn(), alertError: vi.fn(), alertModuleSelect: vi.fn(), alertNormal: vi.fn(),
    alertStore: { set: vi.fn(), subscribe: vi.fn(), update: vi.fn() }, alertWait: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getCurrentCharacter: vi.fn(), getCurrentChat: vi.fn(), getDatabase: vi.fn(() => h.db), setCurrentCharacter: vi.fn(), setDatabase: vi.fn(),
}) as unknown as typeof import('src/ts/storage/database.svelte'))
vi.mock(import('src/ts/globalApi.svelte'), () => ({
    AppendableBuffer: class {}, LocalWriter: class {}, VirtualWriter: class {}, downloadFile: vi.fn(), forageStorage: {}, readImage: vi.fn(), saveAsset: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock(import('src/ts/util'), () => ({ checkPersonaBinded: vi.fn(), selectFileByDom: vi.fn(), sleep: vi.fn() }) as unknown as typeof import('src/ts/util'))
vi.mock(import('src/ts/process/lorebook.svelte'), () => ({ convertExternalLorebook: vi.fn(() => []) }) as unknown as typeof import('src/ts/process/lorebook.svelte'))
vi.mock(import('src/ts/media'), () => ({ compressImage: vi.fn() }) as unknown as typeof import('src/ts/media'))
vi.mock(import('src/ts/rpack/rpack_js'), () => ({ decodeRPack: vi.fn(), encodeRPack: vi.fn() }) as unknown as typeof import('src/ts/rpack/rpack_js'))
vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { get db() { return h.db } }, HideIconStore: { set: vi.fn() }, moduleBackgroundEmbedding: { set: vi.fn() }, ReloadGUIPointer: writable(0),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/interchangeability'), () => ({ convertCharacterToModule: vi.fn(), convertModuleToCharacter: vi.fn() }) as unknown as typeof import('src/ts/interchangeability'))
vi.mock(import('src/ts/characterCards'), () => ({ exportCharacterCard: vi.fn(), importCharacterFile: vi.fn() }) as unknown as typeof import('src/ts/characterCards'))
vi.mock(import('src/ts/bootWindow'), () => ({ markBootWrite: vi.fn() }) as unknown as typeof import('src/ts/bootWindow'))
vi.mock(import('src/ts/process/moduleRefList'), () => ({
    moduleRefIdsOf: vi.fn(() => ['m']),
    moduleListOf: vi.fn(() => h.list),
}) as unknown as typeof import('src/ts/process/moduleRefList'))

import { getLabelledModuleTriggers, getModuleTriggers, type RisuModule } from 'src/ts/process/modules'
import { triggerSourceOf } from 'src/ts/process/runShared'
import type { triggerscript } from 'src/ts/storage/database.svelte'

type Trig = triggerscript

function trig(comment: string): Trig {
    return { comment, type: 'manual', conditions: [], effect: [] }
}

function moduleWith(triggers: Trig[], extra: Partial<RisuModule> = {}): RisuModule {
    return { name: 'Mod', description: '', id: 'm', trigger: triggers, lowLevelAccess: false, ...extra } as unknown as RisuModule
}

beforeEach(() => {
    h.db = { modules: [], enabledModules: [] }
    h.list = []
})

describe('getLabelledModuleTriggers keeps a module\'s copies between calls', () => {
    test('(RR) two calls on unchanged modules return the same copies', () => {
        const mod = moduleWith([trig('a'), trig('b')])
        h.list = [mod]
        const first = getLabelledModuleTriggers()
        const second = getLabelledModuleTriggers()
        expect(first.map((e) => e.trigger)).toEqual(second.map((e) => e.trigger))
        expect(second[0].trigger).toBe(first[0].trigger)
        expect(second[1].trigger).toBe(first[1].trigger)
        expect(second).not.toBe(first)
    })

    test('(CG) a copy carries its module\'s lowLevelAccess and source label, and is not the definition', () => {
        const mod = moduleWith([trig('a')], { lowLevelAccess: true })
        h.list = [mod]
        const [entry] = getLabelledModuleTriggers()
        expect(entry.trigger).not.toBe(mod.trigger![0])
        expect(entry.trigger.lowLevelAccess).toBe(true)
        expect(triggerSourceOf(entry.trigger)).toEqual({ key: 'module:m', kind: 'module', name: 'Mod' })
        expect(getModuleTriggers()[0]).toBe(entry.trigger)
    })

    test('(CG) a changed top-level field of a trigger rebuilds its copy', () => {
        const mod = moduleWith([trig('a')])
        h.list = [mod]
        const before = getLabelledModuleTriggers()[0].trigger
        ;(mod.trigger![0] as unknown as Trig).comment = 'edited'
        const after = getLabelledModuleTriggers()[0].trigger
        expect(after).not.toBe(before)
        expect(after.comment).toBe('edited')
    })

    test('(CG) an added or removed top-level field rebuilds the copy', () => {
        const mod = moduleWith([trig('a')])
        h.list = [mod]
        const before = getLabelledModuleTriggers()[0].trigger
        ;(mod.trigger![0] as unknown as Record<string, unknown>).extra = 1
        const added = getLabelledModuleTriggers()[0].trigger
        expect(added).not.toBe(before)
        expect((added as unknown as Record<string, unknown>).extra).toBe(1)
        delete (mod.trigger![0] as unknown as Record<string, unknown>).extra
        expect(getLabelledModuleTriggers()[0].trigger).not.toBe(added)
    })

    test('(CG) a replaced or lengthened trigger list, a rename and a lowLevelAccess change each rebuild', () => {
        const mod = moduleWith([trig('a')])
        h.list = [mod]
        let last = getLabelledModuleTriggers()[0].trigger

        mod.trigger = [trig('a')]
        let next = getLabelledModuleTriggers()[0].trigger
        expect(next).not.toBe(last)
        last = next

        mod.trigger.push(trig('b'))
        const both = getLabelledModuleTriggers()
        expect(both).toHaveLength(2)
        last = both[0].trigger

        mod.name = 'Renamed'
        next = getLabelledModuleTriggers()[0].trigger
        expect(next).not.toBe(last)
        expect(triggerSourceOf(next)?.name).toBe('Renamed')
        last = next

        mod.lowLevelAccess = true
        next = getLabelledModuleTriggers()[0].trigger
        expect(next).not.toBe(last)
        expect(next.lowLevelAccess).toBe(true)
    })

    test('(CG) a nested edit inside a trigger is seen through the shared reference', () => {
        const mod = moduleWith([trig('a')])
        h.list = [mod]
        const copy = getLabelledModuleTriggers()[0].trigger
        ;(mod.trigger![0].effect as unknown[]).push({ type: 'v2Test' })
        expect(getLabelledModuleTriggers()[0].trigger.effect).toHaveLength(1)
        expect(copy.effect).toHaveLength(1)
    })
})
