// @vitest-environment jsdom
// The repair remove of an inert trigger row through the real history service, on a character and on a module: the
// deleted item exists exactly where a span can name the row, an untagged step is brought back by Undo alone, and every
// stored step reads back from the per-step store. Lists come from the shared fixtures, which the card decoder keeps as
// written (`triggerOps.cardFixture.test.ts`).
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { DBState, selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { COALESCE_MS } from 'src/ts/studio/history/historyModel'
import { createOwnerHistoryService, type ObjBuildResult, type OwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import type { ObjDeletedItem } from 'src/ts/studio/history/objectListOps'
import { characterOwnerKey, moduleOwnerKey, SAVE_DEBOUNCE_MS, type OwnerKey } from 'src/ts/studio/history/ownerPhase'
import { createFakeClock, type FakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore, type MemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import { makeCharacter, putCharacter } from 'src/ts/studio/history/tests/objService.test-helpers'
import { buildUnreadableRemove, buildV1RowAdd, type RepairOp, type TriggerOp } from '../triggerOps'
import {
    DAMAGED_THEN_LUA,
    DAMAGED_TWICE,
    EFFECT_STRING,
    HEADER,
    HEADER_ONLY_DAMAGED,
    LEGACY_NONHEAD,
    LUA_NONHEAD,
    LUA_ROW,
    LUA_ROW0_DAMAGED,
    NON_OBJECT_X,
    ONE_DAMAGED,
    V1,
    V1_DAMAGED,
    V1_ROW0_DAMAGED,
    V2_ROW0_DAMAGED,
    X_LUA_DAMAGED,
    type Row,
} from './triggerOpsFixtures.test-helpers'

const h = vi.hoisted(() => ({ marks: 0 }))

vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => h.marks }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: { characters: [], modules: [] } },
        selIdState: { selId: 0 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        clearCharEmotionCache: () => {},
    }
})

const A = characterOwnerKey('A')
const M1 = moduleOwnerKey('M1')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
const ok = { ok: true }

type Kind = 'character' | 'module'
let kind: Kind = 'character'
let owner: OwnerKey = A
let clock: FakeClock
let store: MemoryStudioStore
let service: OwnerHistoryService
let sessions = 0

async function start(list: unknown, existing?: Map<string, string>, on: Kind = 'character'): Promise<void> {
    kind = on
    owner = on === 'character' ? A : M1
    if (on === 'character') {
        putCharacter({ ...makeCharacter(), triggerscript: list })
    } else {
        putCharacter(makeCharacter())
        DBState.db.modules = [{ id: 'M1', name: 'm', description: '', lorebook: [], regex: [], trigger: list }] as unknown as typeof DBState.db.modules
    }
    clock = createFakeClock()
    store = createMemoryStudioStore({ shared: existing })
    sessions += 1
    service = createOwnerHistoryService({
        store,
        claim: createClaimDouble(),
        clock,
        pageSession: `p${sessions}`,
        getVisitId: () => 'v1',
        registerLeaveFlush: () => () => {},
        openModuleId: () => 'M1',
        onModuleSlotReplaced: () => {},
    })
    await service.whenReady(A)
    if (on === 'module') await service.whenReady(M1)
}

beforeEach(() => {
    h.marks = 0
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    selIdState.selId = 0
    studioScreen.chaId = 'A'
})

afterEach(() => {
    DBState.db = { characters: [], modules: [] } as unknown as typeof DBState.db
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
})

const live = (): Row[] => (kind === 'character'
    ? (DBState.db.characters as unknown as { triggerscript: Row[] }[])[0].triggerscript
    : (DBState.db.modules as unknown as { trigger: Row[] }[])[0].trigger)
const bytes = (): string => JSON.stringify(live())
const deleted = (): ObjDeletedItem[] => service.view(owner).deleted.filter((item): item is ObjDeletedItem => 'entries' in item)
const steps = (): number => service.view(owner).done.length
const run = (op: TriggerOp) => service.objEdit(owner, op.build)
// The expected row is a copy: the caller's own view of the row, which an outside edit of the live row does not change.
const repair = (index: number, list: unknown[] = live()): RepairOp => buildUnreadableRemove(index, JSON.parse(JSON.stringify(list[index])))

// A hand-built draft step: the shape `buildUnreadableRemove` emits, written without the builder.
function handRemove(index: number, nonEntry: boolean): Parameters<OwnerHistoryService['objEdit']>[1] {
    return (): ObjBuildResult => ({
        ok: true,
        label: { kind: 'obj', list: 'trigger', action: 'delete', name: null, count: 1 },
        drafts: [{ op: 'objRemove', list: 'trigger', index, ...(nonEntry ? { nonEntry: true as const } : {}) }],
        coalesceKey: null,
    })
}

describe.each(['character', 'module'] as const)('RA0: an untagged remove of any row through the service, %s owner', (on) => {
    // Compatibility guard on the history core: these shapes are accepted without any change to it.
    const cases: [string, () => unknown[], number, boolean][] = [
        ['a non-object row', NON_OBJECT_X, 1, true],
        ['an object row 0 of a V2 list', V2_ROW0_DAMAGED, 0, false],
        ['an object row 2 of a Lua list', () => [LUA_ROW(), V1('R'), { comment: 'd' }], 2, false],
    ]
    test.each(cases)('%s: plan, undo and redo bytes, the stored record round trip and already', async (_name, make, index, nonEntry) => {
        await start(make(), undefined, on)
        const original = bytes()
        expect(service.objEdit(owner, handRemove(index, nonEntry))).toEqual(ok)
        expect(steps()).toBe(1)
        expect(deleted()).toHaveLength(0)
        const removed = bytes()
        expect(JSON.parse(removed)).toHaveLength(make().length - 1)
        expect(service.undo(owner)).toEqual(ok)
        expect(bytes()).toBe(original)
        expect(service.redo(owner)).toEqual(ok)
        expect(bytes()).toBe(removed)

        // The saved record reads back and undoes to the original bytes.
        await clock.advance(SAVE_DEBOUNCE_MS + 1)
        const saved = new Map(store.shared)
        await start(JSON.parse(removed), saved, on)
        expect(service.view(owner).done).toHaveLength(1)
        expect(service.undo(owner)).toMatchObject({ ok: true })
        expect(bytes()).toBe(original)

        if (nonEntry) {
            // A non-object row has no identity, so its undo cannot be told from a fresh insert; the redo of the remove
            // on a list that already lacks the row is refused whole and writes nothing.
            await start(JSON.parse(removed), saved, on)
            expect(service.undo(owner)).toEqual(ok)
            await clock.advance(SAVE_DEBOUNCE_MS + 1)
            const undone = new Map(store.shared)
            await start(JSON.parse(removed), undone, on)
            expect(service.redo(owner)).toMatchObject({ ok: false })
            expect(bytes()).toBe(removed)
        } else {
            // The step kept but the data not saved: undo finds the original in place.
            await start(JSON.parse(original), saved, on)
            expect(service.undo(owner)).toEqual({ ok: true, already: 'undo' })
            // Undone and saved, then the data of the applied state: redo finds its result in place.
            await start(JSON.parse(removed), saved, on)
            expect(service.undo(owner)).toMatchObject({ ok: true })
            await clock.advance(SAVE_DEBOUNCE_MS + 1)
            const undone = new Map(store.shared)
            await start(JSON.parse(removed), undone, on)
            expect(service.redo(owner)).toEqual({ ok: true, already: 'redo' })
        }
    })
})

describe.each(['character', 'module'] as const)('RA1-RA5: the builder through the service, %s owner', (on) => {
    test('RA1: a string row of a V1 list: one step, no item, undo restores the bytes', async () => {
        await start(NON_OBJECT_X(), undefined, on)
        const original = bytes()
        expect(run(repair(1))).toEqual(ok)
        expect(steps()).toBe(1)
        expect(deleted()).toHaveLength(0)
        expect(live()).toEqual([V1('R0')])
        expect(service.view(owner).done[0].label).toEqual({ kind: 'obj', list: 'trigger', action: 'delete', name: null, count: 1 })
        expect(service.undo(owner)).toEqual(ok)
        expect(bytes()).toBe(original)
    })

    test('RA2: a damaged V2 event is a v2 item: Restore puts it back at its index; Undo works', async () => {
        await start(EFFECT_STRING(), undefined, on)
        const original = bytes()
        const op = repair(2)
        expect(run(op)).toEqual(ok)
        expect(op.landedSpan()).toBe('v2')
        const [item] = deleted()
        expect(item).toMatchObject({ id: op.landedDeletedId(), list: 'trigger', span: 'v2' })
        expect(live().map((row) => row.comment)).toEqual(['', 'E1', 'E3'])
        expect(service.restoreDeleted(owner, item.id)).toEqual(ok)
        expect(bytes()).toBe(original)
        expect(service.undo(owner)).toEqual(ok)
        expect(live()).toHaveLength(3)
        expect(service.undo(owner)).toEqual(ok)
        expect(bytes()).toBe(original)
    })

    test('RA3: a damaged object row of a V1 list is a v1 item that restores into the V1 list', async () => {
        await start(V1_DAMAGED(), undefined, on)
        const original = bytes()
        const op = repair(1)
        expect(run(op)).toEqual(ok)
        expect(deleted()).toHaveLength(1)
        expect(deleted()[0].span).toBe('v1')
        expect(service.restoreDeleted(owner, deleted()[0].id)).toEqual(ok)
        expect(bytes()).toBe(original)
    })

    test('RA4: removing row 0 lets the mode follow the new row 0; nothing is refused modeWouldChange', async () => {
        for (const [list, expectMode] of [[['x', V1('R1')], 'v1'], [[null, LUA_ROW()], 'lua']] as const) {
            await start([...list], undefined, on)
            const original = bytes()
            const op = repair(0)
            expect(run(op)).toEqual(ok)
            expect(op.refusal()).toBeNull()
            expect(live()).toHaveLength(1)
            const head = (live()[0].effect as Row[])[0]
            expect(head.type === 'triggerlua' ? 'lua' : 'v1').toBe(expectMode)
            expect(service.undo(owner)).toEqual(ok)
            expect(bytes()).toBe(original)
        }
    })

    test('RA5: a damaged V1 row 0 is a v1 item at index 0; Restore is accepted into a V1 list and into an empty list', async () => {
        for (const make of [V1_ROW0_DAMAGED, ONE_DAMAGED]) {
            await start(make(), undefined, on)
            const original = bytes()
            const op = repair(0)
            expect(run(op)).toEqual(ok)
            expect(op.landedSpan()).toBe('v1')
            expect(service.restoreDeleted(owner, deleted()[0].id)).toEqual(ok)
            expect(bytes()).toBe(original)
        }
    })

    test('RA6: the MC-6704 cells are untagged: no item, Undo gives the bytes back', async () => {
        const cells: [unknown[], number][] = [
            [V2_ROW0_DAMAGED(), 0],
            [LUA_ROW0_DAMAGED(), 0],
            [LUA_NONHEAD(), 3],
            [[{ ...LEGACY_NONHEAD()[0] as object }, { comment: 'd' }], 1],
        ]
        for (const [list, index] of cells) {
            const length = list.length
            await start(list, undefined, on)
            const original = bytes()
            const op = repair(index)
            expect(run(op)).toEqual(ok)
            expect(op.landedDeletedId()).toBeNull()
            expect(deleted()).toHaveLength(0)
            expect(JSON.parse(bytes())).toHaveLength(length - 1)
            expect(service.undo(owner)).toEqual(ok)
            expect(bytes()).toBe(original)
        }
    })

    test('RA6 control (F7): a damaged object at index 2 of ["x", Lua row, damaged] is tagged v1 and listed', async () => {
        await start(X_LUA_DAMAGED(), undefined, on)
        const op = repair(2)
        expect(run(op)).toEqual(ok)
        expect(op.landedSpan()).toBe('v1')
        expect(deleted()).toHaveLength(1)
    })

    test('RA7: the only damaged V2 event may be removed and leaves the header', async () => {
        await start(HEADER_ONLY_DAMAGED(), undefined, on)
        const original = bytes()
        expect(run(repair(1))).toEqual(ok)
        expect(live()).toEqual([HEADER()])
        expect(service.undo(owner)).toEqual(ok)
        expect(bytes()).toBe(original)
    })

    test('RA8: an outside insert above, or an outside change of the row, is changedElsewhere and writes nothing', async () => {
        for (const outside of [(): void => { live().unshift(V1('outside') as Row) }, (): void => { (live()[1] as Row).comment = 'edited' }]) {
            await start(V1_DAMAGED(), undefined, on)
            const op = repair(1)
            outside()
            const before = bytes()
            expect(run(op)).toMatchObject({ ok: false, reason: 'precondition' })
            expect(op.refusal()).toBe('changedElsewhere')
            expect(bytes()).toBe(before)
            expect(steps()).toBe(0)
        }
    })

    test('RA8: a readable row is notAllowed; a list that is not an array is unreadable', async () => {
        await start(V1_DAMAGED(), undefined, on)
        const readable = repair(0)
        expect(run(readable)).toMatchObject({ ok: false })
        expect(readable.refusal()).toBe('notAllowed')
        const list: unknown = { a: 1 }
        await start(list, undefined, on)
        const op = buildUnreadableRemove(0, 'x')
        expect(run(op)).toMatchObject({ ok: false })
        expect(op.refusal()).toBe('unreadable')
    })

    test('RA13: the restore line and a revert to the start undo the repair', async () => {
        await start(V1_DAMAGED(), undefined, on)
        const original = bytes()
        expect(run(repair(1))).toEqual(ok)
        clock.tick(COALESCE_MS + 1)
        expect(run(buildV1RowAdd())).toMatchObject({ ok: true })
        expect(service.restore(owner, new Set(), { lines: ['trigger'] }).ok).toBe(true)
        expect(bytes()).toBe(original)
    })

    test('the list after a repair is the original array minus one element, in the original key order', async () => {
        const list = DAMAGED_TWICE()
        await start(list, undefined, on)
        const expected = JSON.stringify([list[0], list[1]])
        expect(run(repair(2))).toEqual(ok)
        expect(bytes()).toBe(expected)
    })

    test('the two list heads that repair to another mode stay repairable: Lua after a damaged V1 row 0', async () => {
        await start(DAMAGED_THEN_LUA(), undefined, on)
        expect(run(repair(0))).toEqual(ok)
        expect(live()).toEqual([LUA_ROW()])
    })

    test('the repair step carries the reportStep id when asked', async () => {
        await start(NON_OBJECT_X(), undefined, on)
        const op = repair(1)
        const result = service.objEdit(owner, op.build, { reportStep: true })
        expect(result).toMatchObject({ ok: true, stepId: service.view(owner).done[0].id })
        await start(NON_OBJECT_X(), undefined, on)
        expect((service.objEdit(owner, repair(1).build) as { stepId?: string }).stepId).toBeUndefined()
    })
})
