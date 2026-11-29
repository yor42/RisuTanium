// @vitest-environment jsdom
// The trigger builders through the real history service on a character: completion, the planner, Rule K and the
// writers see what each builder emits. The refusal kind of a builder is read from `op.refusal()`, as the callers read it.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { DBState, selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { COALESCE_MS } from 'src/ts/studio/history/historyModel'
import { createOwnerHistoryService, type ObjBuildResult, type OwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import type { ObjDeletedItem } from 'src/ts/studio/history/objectListOps'
import { characterOwnerKey, SAVE_DEBOUNCE_MS } from 'src/ts/studio/history/ownerPhase'
import { createFakeClock, type FakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore, type MemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import { clone, makeCharacter, putCharacter } from 'src/ts/studio/history/tests/objService.test-helpers'
import { modeTemplate, v1ConditionTemplate, v1EffectTemplate, v1EffectTypeTemplate, v2EventTemplate } from '../triggerTemplates'
import {
    buildEventAdd,
    buildEventDelete,
    buildEventEffects,
    buildEventMove,
    buildEventPaste,
    buildEventRename,
    buildEventType,
    buildImport,
    buildLuaEdit,
    buildLuaPopupClose,
    buildModeSwitch,
    buildV1Array,
    buildV1Field,
    buildV1RowDelete,
    buildV1RowMove,
    switchOfferOf,
    triggerLuaKey,
    triggerRowRef,
    type SwitchOffer,
    type TriggerOp,
    type TriggerRowRef,
} from '../triggerOps'
import { EFFECT_STRING, EVENT, HEADER, HEADER_RUNTRIGGER, LUA_EXTRAS, LUA_ROW, MIXED_V1_CODE, MIXED_V1_HEADER, MIXED_V1_LUA, NO_EFFECT, V1, V1_LUA_SECOND, type Row } from './triggerOpsFixtures.test-helpers'

const h = vi.hoisted(() => ({ marks: 0 }))

vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => h.marks }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: { characters: [] } },
        selIdState: { selId: 0 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
    }
})

const A = characterOwnerKey('A')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
let clock: FakeClock
let store: MemoryStudioStore
let service: OwnerHistoryService
let sessions = 0

async function start(list: unknown, existing?: Map<string, string>): Promise<void> {
    putCharacter({ ...makeCharacter(), triggerscript: list })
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
    })
    await service.whenReady(A)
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
    DBState.db = { characters: [] } as unknown as typeof DBState.db
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
})

const live = (): Row[] => (DBState.db.characters as unknown as { triggerscript: Row[] }[])[0].triggerscript
const bytes = (): string => JSON.stringify(live())
const deleted = (): ObjDeletedItem[] => service.view(A).deleted.filter((item): item is ObjDeletedItem => 'entries' in item)
const steps = (): number => service.view(A).done.length
const ok = { ok: true }
const V2_LIST = (): Row[] => [HEADER(), EVENT('E1'), EVENT('E2')]
const V2_FOUR = (): Row[] => [HEADER(), EVENT('E1'), EVENT('E2'), EVENT('E3')]

const run = (op: TriggerOp) => service.objEdit(A, op.build)
const refOf = (index: number): TriggerRowRef => {
    const found = triggerRowRef(live(), index)
    if (found === null) throw new Error(`no ref for row ${index}`)
    return found
}
const offerOf = (): SwitchOffer => {
    const offer = switchOfferOf(live())
    if (offer === null) throw new Error('no offer')
    return offer
}

// Runs the op and expects it refused with `kind`, nothing written, no step added.
function expectRefused(op: TriggerOp, kind: string): void {
    const before = bytes()
    const count = steps()
    expect(run(op)).toMatchObject({ ok: false, reason: 'precondition' })
    expect(op.refusal()).toBe(kind)
    expect(bytes()).toBe(before)
    expect(steps()).toBe(count)
}

describe('TS9: the Lua edit and the popup close', () => {
    test('typing coalesces, the popup close merges, a later edit is a second step, and every other key survives', async () => {
        await start(LUA_EXTRAS())
        const original = bytes()
        const key = triggerLuaKey('f1')
        expect(run(buildLuaEdit('a', key))).toEqual(ok)
        clock.tick(100)
        expect(run(buildLuaEdit('ab', key))).toEqual(ok)
        expect(steps()).toBe(1)
        // The popup opened on the list as it stands now.
        const open = { anchor: refOf(0).anchor, effects: clone(live()[0].effect) as never, code: 'ab' }
        clock.tick(100)
        expect(run(buildLuaPopupClose(open, 'abc', key))).toEqual(ok)
        expect(steps()).toBe(1)
        clock.tick(COALESCE_MS + 1)
        expect(run(buildLuaEdit('z', key))).toEqual(ok)
        expect(steps()).toBe(2)

        const rows = live()
        const effect = rows[0].effect as Row[]
        expect(effect[0]).toEqual({ type: 'triggerlua', x_eff: 1, code: 'z' })
        expect(JSON.stringify(rows[0].x_row)).toBe(JSON.stringify(LUA_EXTRAS()[0].x_row))
        expect(rows[0].lowLevelAccess).toBe(true)
        expect(JSON.stringify(effect[1])).toBe(JSON.stringify((LUA_EXTRAS()[0].effect as Row[])[1]))
        expect(JSON.stringify(rows[1])).toBe(JSON.stringify(LUA_EXTRAS()[1]))
        expect(service.undo(A)).toEqual(ok)
        expect((live()[0].effect as Row[])[0]).toEqual({ type: 'triggerlua', x_eff: 1, code: 'abc' })
        expect(service.undo(A)).toEqual(ok)
        expect(bytes()).toBe(original)
    })

    test('a legacy triggercode row 0 is refused changedElsewhere', async () => {
        await start([{ ...LUA_ROW(), effect: [{ type: 'triggercode', code: '' }] }])
        expectRefused(buildLuaEdit('x', 'k'), 'changedElsewhere')
    })
})

describe('TS15: the mode switch through the service', () => {
    test('(1) a non-empty list: one step, every remove tagged with the landed id and span list, inserts untagged, undo restores', async () => {
        await start(V2_LIST())
        const original = bytes()
        const op = buildModeSwitch('lua', offerOf())
        expect(run(op)).toEqual(ok)
        expect(steps()).toBe(1)
        const [item] = deleted()
        expect(item).toMatchObject({ id: op.landedDeletedId(), list: 'trigger', span: 'list' })
        expect(item.entries).toHaveLength(3)
        const step = service.view(A).done[0]
        expect(step.label).toEqual({ kind: 'obj', list: 'trigger', action: 'replace', name: 'lua', count: 3 })
        const ops = step.ops as { op: string; deletedId?: string; span?: string }[]
        const removes = ops.filter((entry) => entry.op === 'objRemove')
        const inserts = ops.filter((entry) => entry.op === 'objInsert')
        expect(removes).toHaveLength(3)
        for (const remove of removes) expect(remove).toMatchObject({ deletedId: op.landedDeletedId(), span: 'list' })
        for (const insert of inserts) {
            expect(insert.deletedId).toBeUndefined()
            expect(insert.span).toBeUndefined()
        }
        expect(live()).toEqual(modeTemplate('lua'))
        expect(service.undo(A)).toEqual(ok)
        expect(bytes()).toBe(original)
    })

    test('(2) V1 on a non-empty list removes only; undo restores', async () => {
        await start(V2_LIST())
        const original = bytes()
        expect(run(buildModeSwitch('v1', offerOf()))).toEqual(ok)
        expect(live()).toEqual([])
        expect(service.undo(A)).toEqual(ok)
        expect(bytes()).toBe(original)
    })

    test('(3) a list changed while the confirm was open is refused changedElsewhere', async () => {
        for (const outside of [(): void => { live().push(EVENT('outside')) }, (): void => { live()[1].comment = 'edited outside' }]) {
            await start(V2_LIST())
            const op = buildModeSwitch('lua', offerOf())
            outside()
            expectRefused(op, 'changedElsewhere')
        }
    })

    test('(4) an empty list switched to Lua and to V2: one step of untagged inserts, nothing listed, undo restores []; every route agrees', async () => {
        for (const mode of ['lua', 'v2'] as const) {
            await start(V2_LIST())
            expect(run(buildModeSwitch('v1', offerOf()))).toEqual(ok)
            const emptied = steps()
            expect(live()).toEqual([])
            clock.tick(COALESCE_MS + 1)
            expect(run(buildModeSwitch(mode, { kind: 'empty' }))).toEqual(ok)
            expect(steps()).toBe(emptied + 1)
            const top = service.view(A).done[emptied]
            expect((top.ops as { op: string; deletedId?: string }[]).every((entry) => entry.op === 'objInsert' && entry.deletedId === undefined)).toBe(true)
            expect(deleted()).toHaveLength(1)
            const applied = bytes()
            expect(applied).toBe(JSON.stringify(modeTemplate(mode)))
            // undo and redo
            expect(service.undo(A)).toEqual(ok)
            expect(live()).toEqual([])
            expect(service.redo(A)).toEqual(ok)
            expect(bytes()).toBe(applied)
            // a revert to the step before the switch (the emptying switch) leaves the empty list
            const before = service.view(A).done[emptied - 1].id
            expect(service.revertTo(A, before)).toEqual(ok)
            expect(live()).toEqual([])
        }
    })

    test('(4) the already move on the switch step lists what the applied route lists, in both directions', async () => {
        await start(V2_LIST())
        run(buildModeSwitch('v1', offerOf()))
        clock.tick(COALESCE_MS + 1)
        run(buildModeSwitch('lua', { kind: 'empty' }))
        const applied = clone(live())
        await clock.advance(SAVE_DEBOUNCE_MS + 1)
        const withStep = new Map(store.shared)
        // The history kept the step but the data save did not: undo finds the empty list already in place.
        await start([], withStep)
        expect(service.undo(A)).toEqual({ ok: true, already: 'undo' })
        // Undo it for real, save, then reload with the data of the applied state: redo finds its result in place.
        await start(clone(applied), withStep)
        expect(service.undo(A)).toMatchObject({ ok: true })
        await clock.advance(SAVE_DEBOUNCE_MS + 1)
        const undone = new Map(store.shared)
        await start(clone(applied), undone)
        expect(service.redo(A)).toEqual({ ok: true, already: 'redo' })
    })

    test('(4) the restore line returns the visit start after an empty-list switch', async () => {
        await start(V2_LIST())
        const original = bytes()
        run(buildModeSwitch('v1', offerOf()))
        clock.tick(COALESCE_MS + 1)
        run(buildModeSwitch('v2', { kind: 'empty' }))
        expect(service.restore(A, new Set(), { lines: ['trigger'] }).ok).toBe(true)
        expect(bytes()).toBe(original)
    })

    test('(6) an empty offer on a list that became non-empty is refused changedElsewhere', async () => {
        await start([])
        const op = buildModeSwitch('v2', { kind: 'empty' })
        live().push(V1('outside'))
        expectRefused(op, 'changedElsewhere')
    })

    test('P2: a plain row without effect gets an offer and is kept in the deleted item byte for byte', async () => {
        await start(NO_EFFECT())
        expect(switchOfferOf(live())).not.toBeNull()
        expect(run(buildModeSwitch('v2', offerOf()))).toEqual(ok)
        expect(JSON.stringify(deleted()[0].entries[0].entry)).toBe(JSON.stringify(NO_EFFECT()[0]))
    })
})

describe('TS16-2: renaming an event rewrites the targets from row 1 and leaves the header alone', () => {
    test('the header run trigger keeps its target; row 1 and row 2 follow the new name; undo restores', async () => {
        await start(HEADER_RUNTRIGGER())
        const original = bytes()
        const header = JSON.stringify(live()[0])
        const op = buildEventRename(refOf(1), 'E9')
        expect(run(op)).toEqual(ok)
        expect(steps()).toBe(1)
        expect(live()[1].comment).toBe('E9')
        expect((live()[2].effect as Row[])[0].target).toBe('E9')
        expect(JSON.stringify(live()[0])).toBe(header)
        expect(op.landed()).toBe(1)
        expect(service.undo(A)).toEqual(ok)
        expect(bytes()).toBe(original)
    })
})

describe('TS38b: V1 builders refuse a plan that flips the mode', () => {
    const FLIPPING: [string, () => Row[]][] = [['triggerlua', MIXED_V1_LUA], ['triggercode', MIXED_V1_CODE], ['v2Header', MIXED_V1_HEADER]]

    test.each(FLIPPING)('(i) deleting row 0 when row 1 starts with %s is modeWouldChange', async (_name, make) => {
        await start(make())
        expectRefused(buildV1RowDelete(refOf(0)), 'modeWouldChange')
    })

    test.each(FLIPPING)('(ii) moving row 0 down when row 1 starts with %s is modeWouldChange', async (_name, make) => {
        await start(make())
        expectRefused(buildV1RowMove(refOf(0), 1), 'modeWouldChange')
    })

    test.each(FLIPPING)('(iii) moving the %s row to index 0 is modeWouldChange', async (_name, make) => {
        await start(make())
        expectRefused(buildV1RowMove(refOf(1), 0), 'modeWouldChange')
    })

    test('(iv) an effect move that puts a Lua effect first on row 0 is modeWouldChange', async () => {
        await start(V1_LUA_SECOND())
        const effects = clone(live()[0].effect as never[]) as unknown[]
        const moved = [effects[1], effects[0]]
        expectRefused(buildV1Array(refOf(0), 'effect', moved as never), 'modeWouldChange')
    })

    test('(v) an effect delete that puts a Lua effect first on row 0 is modeWouldChange', async () => {
        await start(V1_LUA_SECOND())
        const effects = clone(live()[0].effect as never[]) as unknown[]
        expectRefused(buildV1Array(refOf(0), 'effect', [effects[1]] as never), 'modeWouldChange')
    })

    test('ordinary V1 edits pass', async () => {
        await start([V1('R0'), V1('R1')])
        expect(run(buildV1Field(refOf(0), 'comment', 'renamed'))).toEqual(ok)
        expect(run(buildV1Field(refOf(0), 'type', 'manual'))).toEqual(ok)
        const conditions = [...(live()[0].conditions as never[]), v1ConditionTemplate()]
        expect(run(buildV1Array(refOf(0), 'conditions', conditions))).toEqual(ok)
        const effect = [...(live()[0].effect as never[]), v1EffectTemplate('manual')]
        expect(run(buildV1Array(refOf(0), 'effect', effect))).toEqual(ok)
        const typed = [...(live()[0].effect as never[])]
        typed[0] = v1EffectTypeTemplate('command') as never
        expect(run(buildV1Array(refOf(0), 'effect', typed))).toEqual(ok)
        expect((live()[0].effect as Row[])[0]).toEqual({ type: 'command', value: '' })
    })

    test('Lua typing, V2 add and Trigger On, and import pass on a list of their own mode', async () => {
        await start([LUA_ROW()])
        expect(run(buildLuaEdit('x', 'k'))).toEqual(ok)
        await start(V2_LIST())
        expect(run(buildEventAdd())).toEqual(ok)
        expect(run(buildEventType(refOf(1), 'start'))).toEqual(ok)
        expect(run(buildImport([EVENT('imported')], refOf(0).anchor))).toEqual(ok)
    })
})

describe('TS38x: a V2 builder whose list left V2 outside after the input started is refused changedElsewhere', () => {
    type Make = () => TriggerOp
    const BUILDERS: [string, Make][] = [
        ['add', () => buildEventAdd()],
        ['delete', () => buildEventDelete([refOf(1)])],
        ['move', () => buildEventMove(refOf(1), 2)],
        ['paste', () => buildEventPaste(refOf(1), [v2EventTemplate()])],
        ['rename', () => buildEventRename(refOf(1), 'N')],
        ['type', () => buildEventType(refOf(1), 'start')],
        ['effects', () => buildEventEffects(refOf(1), [])],
    ]
    const OUTSIDE: [string, () => void][] = [
        ['L: row 0 holds a Lua effect', () => { (live()[0].effect as Row[])[0] = { type: 'triggerlua', code: '' } }],
        ['E: row 0 has no effect', () => { live()[0].effect = [] }],
    ]
    const cells = BUILDERS.flatMap(([name, make]) => OUTSIDE.map(([variant, write]): [string, Make, () => void] => [`${name} / ${variant}`, make, write]))

    test.each(cells)('%s', async (_name, make, write) => {
        await start(V2_FOUR())
        const op = make()
        write()
        expectRefused(op, 'changedElsewhere')
    })
})

describe('TS-B2: a move is an untagged remove and insert', () => {
    test.each([
        ['event', (): Row[] => V2_FOUR(), (): TriggerOp => buildEventMove(refOf(1), 3)],
        ['V1 row', (): Row[] => [V1('R0'), V1('R1'), V1('R2')], (): TriggerOp => buildV1RowMove(refOf(2), 0)],
    ])('%s', async (_name, list, make) => {
        await start(list())
        const op = make()
        expect(run(op)).toEqual(ok)
        const ops = service.view(A).done[0].ops as { op: string; deletedId?: string; span?: string }[]
        expect(ops.map((entry) => entry.op)).toEqual(['objRemove', 'objInsert'])
        for (const entry of ops) {
            expect(entry.deletedId).toBeUndefined()
            expect(entry.span).toBeUndefined()
        }
        expect(deleted()).toEqual([])
        expect(op.landedDeletedId()).toBeNull()
    })
})

describe('TS-B4: import', () => {
    const incoming = (): Row[] => [EVENT('i1'), EVENT('i2')]

    test('an unchanged header gives the inserts at the end, labelled import', async () => {
        await start(V2_LIST())
        expect(run(buildImport(incoming(), refOf(0).anchor))).toEqual(ok)
        expect(live().map((row) => row.comment)).toEqual(['', 'E1', 'E2', 'i1', 'i2'])
        expect(service.view(A).done[0].label).toEqual({ kind: 'obj', list: 'trigger', action: 'import', name: null, count: 2 })
    })

    test('row 0 replaced outside, by a Lua switch or by emptying the list, is changedElsewhere', async () => {
        await start(V2_LIST())
        const anchor = refOf(0).anchor
        expect(run(buildModeSwitch('lua', offerOf()))).toEqual(ok)
        expectRefused(buildImport(incoming(), anchor), 'changedElsewhere')
        await start(V2_LIST())
        const second = refOf(0).anchor
        live().splice(0, live().length)
        expectRefused(buildImport(incoming(), second), 'changedElsewhere')
    })
})

describe('TS-B4 (regression reproducer for the import row-0 recheck, MC-5450)', () => {
    test('a header rewritten in place as another V2 header keeps the mode, so only the anchor recheck refuses the import', async () => {
        await start(V2_LIST())
        const anchor = refOf(0).anchor
        live()[0].comment = 'another header'
        expect((live()[0].effect as Row[])[0].type).toBe('v2Header')
        expectRefused(buildImport([EVENT('i1')], anchor), 'changedElsewhere')
    })
})

describe('TS-B5: the Lua popup close', () => {
    test('unchanged text gives the builder result unchanged, and a row 0 edited outside refuses a changed close', async () => {
        await start([LUA_ROW()])
        const open = { anchor: refOf(0).anchor, effects: clone(live()[0].effect) as never, code: '' }
        const unchanged = buildLuaPopupClose(open, '', 'k')
        let seen: ObjBuildResult | null = null
        expect(service.objEdit(A, (id, reader) => (seen = unchanged.build(id, reader)))).toEqual({ ok: true, unchanged: true })
        expect(seen).toEqual({ ok: false, reason: 'unchanged' })
        expect(steps()).toBe(0)
        ;(live()[0].effect as Row[])[0].code = 'outside'
        expectRefused(buildLuaPopupClose(open, 'x', 'k'), 'changedElsewhere')
        // Unchanged text is not a refusal, whatever happened to row 0.
        const after = buildLuaPopupClose(open, '', 'k')
        let result: ObjBuildResult | null = null
        service.objEdit(A, (id, reader) => (result = after.build(id, reader)))
        expect(result).toEqual({ ok: false, reason: 'unchanged' })
        expect(after.refusal()).toBeNull()
    })
})

describe('TS-B5 legacy row', () => {
    test('a popup close on a legacy triggercode row 0 is refused changedElsewhere, as the Lua edit is', async () => {
        await start([{ ...LUA_ROW(), effect: [{ type: 'triggercode', code: 'old' }] }])
        const open = { anchor: refOf(0).anchor, effects: clone(live()[0].effect) as never, code: 'old' }
        expectRefused(buildLuaPopupClose(open, 'new', 'k'), 'changedElsewhere')
    })
})

describe('TS-B7: a field or array write on a row the editors cannot read is unreadable', () => {
    test('rename and Trigger On on a V2 event whose effect is a string are unreadable', async () => {
        await start(EFFECT_STRING())
        expectRefused(buildEventRename(refOf(2), 'Q'), 'unreadable')
        expectRefused(buildEventType(refOf(2), 'start'), 'unreadable')
    })

    test('an array write on a V1 row without effect is unreadable', async () => {
        await start(NO_EFFECT())
        expectRefused(buildV1Array(refOf(0), 'conditions', []), 'unreadable')
    })

    test('a Lua edit on a row 0 that has the Lua effect but no conditions is changedElsewhere', async () => {
        await start([{ comment: '', type: 'start', effect: [{ type: 'triggerlua', code: '' }] }])
        expectRefused(buildLuaEdit('x', 'k'), 'changedElsewhere')
    })

    test('a V2 event whose effect is a string refuses the effect write, but deletes and moves whole', async () => {
        await start(EFFECT_STRING())
        expectRefused(buildEventEffects(refOf(2), []), 'unreadable')
        expect(run(buildEventMove(refOf(2), 1))).toEqual(ok)
        expect(live()[1].comment).toBe('S')
        expect(run(buildEventDelete([refOf(1)]))).toEqual(ok)
        expect(live().map((row) => row.comment)).toEqual(['', 'E1', 'E3'])
    })

    test('a V1 row without effect refuses a comment edit', async () => {
        await start(NO_EFFECT())
        expectRefused(buildV1Field(refOf(0), 'comment', 'x'), 'unreadable')
    })
})

describe('the character list builders land whole steps', () => {
    test('add, paste and delete of events restore the bytes on undo', async () => {
        await start(V2_LIST())
        const original = bytes()
        expect(run(buildEventAdd())).toEqual(ok)
        expect(run(buildEventPaste(refOf(1), [EVENT('pasted')]))).toEqual(ok)
        expect(live().map((row) => row.comment)).toEqual(['', 'pasted', 'E1', 'E2', ''])
        expect(run(buildEventDelete([refOf(1)]))).toEqual(ok)
        expect(service.undo(A)).toEqual(ok)
        expect(service.undo(A)).toEqual(ok)
        expect(service.undo(A)).toEqual(ok)
        expect(bytes()).toBe(original)
    })
})
