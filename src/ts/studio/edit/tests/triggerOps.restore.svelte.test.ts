// @vitest-environment jsdom
// Restore from History across script modes with steps made by the real builders (TS15b, TS15c): the same cases as the
// SC-0 seam test `ownerHistory.triggerRestore.svelte.test.ts`, but each switch and delete is a `triggerOps` builder, so
// the ops carry what the builders emit (ascending template inserts, descending tagged removes, the live span) and the
// builders' own rules apply (a delete takes refs the caller renewed; an event delete never takes the last event). The
// display-only case (12) of that file does not involve a builder and is not repeated.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { DBState, selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { language } from 'src/lang'
import { objRefusalText } from '../objListCopy'
import { createOwnerHistoryService, type OwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import type { ObjDeletedItem } from 'src/ts/studio/history/objectListOps'
import { characterOwnerKey, SAVE_DEBOUNCE_MS } from 'src/ts/studio/history/ownerPhase'
import { createFakeClock, type FakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore, seedOwner, storedRecord, type MemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import { clone, makeCharacter, putCharacter } from 'src/ts/studio/history/tests/objService.test-helpers'
import { modeTemplate } from '../triggerTemplates'
import { deleteEffect, moveEffectUp } from '../triggerV2Blocks'
import { buildEventDelete, buildEventEffects, buildModeSwitch, buildV1RowDelete, switchOfferOf, triggerRowRef, type SwitchOffer, type TriggerOp } from '../triggerOps'
import { EVENT, HEADER, LUA_ROW, MIXED_V1_LUA, NO_EFFECT, NON_OBJECT_X, V1, type Row } from './triggerOpsFixtures.test-helpers'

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

const V2_LIST = (): Row[] => [HEADER(), EVENT('E1'), EVENT('E2')]
const ok = { ok: true }

// Each service is its own page session, so a step id never repeats across a reload.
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
const run = (op: TriggerOp) => service.objEdit(A, op.build)

const offerOf = (): SwitchOffer => {
    const offer = switchOfferOf(live())
    if (offer === null) throw new Error('no offer')
    return offer
}
const refOf = (index: number) => {
    const found = triggerRowRef(live(), index)
    if (found === null) throw new Error(`no ref for row ${index}`)
    return found
}

// The mode switch, with the offer taken from the list as it stands.
const switchTo = (mode: 'lua' | 'v2' | 'v1'): ReturnType<typeof run> => run(buildModeSwitch(mode, offerOf()))

// A delete the builder made; returns the deleted-item id the step landed with, which must agree with the item.
function deleteBy(op: TriggerOp): string {
    expect(run(op)).toEqual(ok)
    const id = op.landedDeletedId()
    if (id === null) throw new Error('the delete landed no id')
    expect(deleted().some((item) => item.id === id)).toBe(true)
    return id
}
const deleteEvents = (...indexes: number[]): string => deleteBy(buildEventDelete(indexes.map(refOf)))
const deleteV1 = (index: number): string => deleteBy(buildV1RowDelete(refOf(index)))

describe('TS15b: restore across modes, steps made by the builders', () => {
    test('(1) V2 to Lua, restore the V2 item: one step, the V2 list is back whole, the Lua list is item E with span list', async () => {
        await start(V2_LIST())
        const original = bytes()
        expect(switchTo('lua')).toEqual(ok)
        const [d] = deleted()
        expect(d).toMatchObject({ list: 'trigger', span: 'list' })
        expect(d.entries.map((entry) => entry.index)).toEqual([0, 1, 2])
        const steps = service.view(A).done.length
        expect(service.restoreDeleted(A, d.id)).toEqual(ok)
        expect(service.view(A).done).toHaveLength(steps + 1)
        expect(bytes()).toBe(original)
        expect(deleted()).toHaveLength(1)
        expect(deleted()[0]).toMatchObject({ list: 'trigger', span: 'list' })
        expect(deleted()[0].id).not.toBe(d.id)
        expect(deleted()[0].entries.map((entry) => entry.entry)).toEqual([LUA_ROW()])
    })

    test('(2) Lua to V2, restore the Lua item: the V2 list becomes item E', async () => {
        await start([LUA_ROW()])
        expect(switchTo('v2')).toEqual(ok)
        const v2Bytes = bytes()
        const [d] = deleted()
        expect(service.restoreDeleted(A, d.id)).toEqual(ok)
        expect(bytes()).toBe(JSON.stringify([LUA_ROW()]))
        expect(deleted()).toHaveLength(1)
        expect(JSON.stringify(deleted()[0].entries.map((entry) => entry.entry))).toBe(v2Bytes)
    })

    test('(3) a V2 event deleted, then V2 to Lua: restoring the event is refused as modeDiffers and writes nothing', async () => {
        await start(V2_LIST())
        const id = deleteEvents(2)
        expect(deleted()[0]).toMatchObject({ id, span: 'v2' })
        expect(switchTo('lua')).toEqual(ok)
        const before = bytes()
        const result = service.restoreDeleted(A, id)
        expect(result).toMatchObject({ ok: false, reason: 'precondition', obj: { list: 'trigger', kind: 'modeDiffers' } })
        expect(objRefusalText(result.ok === false ? result : {})).toBe(language.studioScriptRestoreModeDiffers)
        expect(bytes()).toBe(before)
    })

    test('(4) a V1 row deleted, emptying the list, restores with span v1', async () => {
        await start([V1('R0')])
        const id = deleteV1(0)
        expect(live()).toEqual([])
        expect(deleted()[0]).toMatchObject({ span: 'v1' })
        expect(service.restoreDeleted(A, id)).toEqual(ok)
        expect(live()).toEqual([V1('R0')])
        expect(deleted()).toEqual([])
    })

    test('(5) after (1), restoring E returns the Lua list whole and the V2 list becomes a new list item', async () => {
        await start(V2_LIST())
        const original = bytes()
        switchTo('lua')
        service.restoreDeleted(A, deleted()[0].id)
        const e = deleted()[0]
        expect(service.restoreDeleted(A, e.id)).toEqual(ok)
        expect(bytes()).toBe(JSON.stringify([LUA_ROW()]))
        expect(deleted()).toHaveLength(1)
        expect(deleted()[0]).toMatchObject({ span: 'list' })
        expect(deleted()[0].id).not.toBe(e.id)
        expect(JSON.stringify(deleted()[0].entries.map((entry) => entry.entry))).toBe(original)
    })

    test('(5a) the replaced rows get a freshly minted id, never one derived from the restored item', async () => {
        await start(V2_LIST())
        const original = bytes()
        switchTo('lua')
        const d = deleted()[0]
        await clock.advance(SAVE_DEBOUNCE_MS + 1)
        const shared = new Map(store.shared)
        const view = storedRecord(shared, A)
        if (view === null) throw new Error('the record was not saved')
        const seeded = { id: `${d.id}e`, at: 1, list: 'trigger', span: 'list', entries: [{ index: 0, entry: V1('seeded'), counts: { content: 1 } }] }
        seedOwner(shared, { ...view.record, deleted: [...view.record.deleted, seeded] } as never, 'w:9')
        await start(live(), shared)
        expect(deleted().map((item) => item.id).sort()).toEqual([d.id, `${d.id}e`].sort())
        expect(service.restoreDeleted(A, d.id)).toEqual(ok)
        expect(bytes()).toBe(original)
        const ids = deleted().map((item) => item.id)
        expect(ids).toContain(`${d.id}e`)
        expect(ids).toHaveLength(2)
        const fresh = deleted().find((item) => item.id !== `${d.id}e`)
        expect(fresh).toMatchObject({ span: 'list' })
        expect(fresh?.entries.map((entry) => entry.entry)).toEqual([LUA_ROW()])
    })

    test('(6) switch, undo, redo, then restore D: accepted as an inverse replace', async () => {
        await start(V2_LIST())
        const original = bytes()
        switchTo('lua')
        expect(service.undo(A)).toEqual(ok)
        expect(deleted()).toEqual([])
        expect(service.redo(A)).toEqual(ok)
        const d = deleted()[0]
        expect(service.restoreDeleted(A, d.id)).toEqual(ok)
        expect(bytes()).toBe(original)
        expect(deleted()).toHaveLength(1)
        expect(deleted()[0].entries.map((entry) => entry.entry)).toEqual([LUA_ROW()])
    })

    test('(7) undo of the restore lists D again with span list and consumes E; restoring D again is accepted', async () => {
        await start(V2_LIST())
        const original = bytes()
        switchTo('lua')
        const d = deleted()[0]
        service.restoreDeleted(A, d.id)
        expect(service.undo(A)).toEqual(ok)
        expect(deleted()).toHaveLength(1)
        expect(deleted()[0]).toMatchObject({ id: d.id, span: 'list' })
        expect(bytes()).toBe(JSON.stringify([LUA_ROW()]))
        expect(service.restoreDeleted(A, d.id)).toEqual(ok)
        expect(bytes()).toBe(original)
    })

    test('(8) the restore line across a switch and a whole restore returns the visit-start bytes and the same items', async () => {
        await start(V2_LIST())
        const original = bytes()
        const items = JSON.stringify(deleted())
        switchTo('lua')
        service.restoreDeleted(A, deleted()[0].id)
        expect(service.restore(A, new Set(), { lines: ['trigger'] }).ok).toBe(true)
        expect(bytes()).toBe(original)
        expect(JSON.stringify(deleted())).toBe(items)
    })

    test('(9) V1 [A without effects, B]: delete A, switch to V2, restoring A is refused as modeDiffers', async () => {
        await start([V1('A', []), V1('B')])
        const id = deleteV1(0)
        switchTo('v2')
        const before = bytes()
        expect(service.restoreDeleted(A, id)).toMatchObject({ ok: false, obj: { list: 'trigger', kind: 'modeDiffers' } })
        expect(bytes()).toBe(before)
    })

    test('(10) a V2 multi-delete is one v2 item: restored into its own V2 list, refused after a switch to V1 or Lua', async () => {
        const mixed = [HEADER(), EVENT('E1'), EVENT('E2'), EVENT('E3')]
        mixed[1].effect = [{ type: 'v2SetVar', var: 'x', value: '1', operator: '=', indent: 1 }]
        mixed[2].effect = [{ type: 'setvar', var: 'x', value: '1', operator: '=' }]
        await start(clone(mixed))
        const first = deleteEvents(1, 2)
        expect(deleted()).toHaveLength(1)
        expect(deleted()[0]).toMatchObject({ id: first, span: 'v2' })
        expect(service.restoreDeleted(A, first)).toEqual(ok)
        expect(live()).toEqual(mixed)
        const second = deleteEvents(1, 2)
        expect(live()).toEqual([HEADER(), EVENT('E3')])
        expect(switchTo('v1')).toEqual(ok)
        expect(service.restoreDeleted(A, second)).toMatchObject({ ok: false, obj: { kind: 'modeDiffers' } })
        expect(live()).toEqual([])
        expect(switchTo('lua')).toEqual(ok)
        expect(service.restoreDeleted(A, second)).toMatchObject({ ok: false, obj: { kind: 'modeDiffers' } })
    })

    test('(11) a list restore after another writer put a non-object row into the live list is refused as unreadable; a plain row without effect is accepted and kept in E', async () => {
        await start(V2_LIST())
        expect(switchTo('lua')).toEqual(ok)
        const d = deleted()[0]
        // Another writer changes the live list in place: a string row, as a card can carry.
        live().push(NON_OBJECT_X()[1] as never)
        const before = bytes()
        const refused = service.restoreDeleted(A, d.id)
        expect(refused).toMatchObject({ ok: false, reason: 'precondition', obj: { list: 'trigger', kind: 'unreadable' } })
        expect(objRefusalText(refused.ok === false ? refused : {})).toBe(language.studioScriptsUnreadableBlocks)
        expect(bytes()).toBe(before)
        live().splice(0, live().length, NO_EFFECT()[0])
        expect(service.restoreDeleted(A, d.id)).toEqual(ok)
        expect(live()).toEqual(V2_LIST())
        expect(deleted()[0].entries.map((entry) => entry.entry)).toEqual([NO_EFFECT()[0]])
    })

    test('(13) after (1), header undo then redo: E is listed again with span list, D consumed, the bytes as after (1)', async () => {
        await start(V2_LIST())
        switchTo('lua')
        const d = deleted()[0]
        service.restoreDeleted(A, d.id)
        const afterRestore = bytes()
        const e = deleted()[0]
        expect(service.undo(A)).toEqual(ok)
        expect(deleted().map((item) => item.id)).toEqual([d.id])
        expect(service.redo(A)).toEqual(ok)
        expect(bytes()).toBe(afterRestore)
        expect(deleted()).toHaveLength(1)
        expect(deleted()[0]).toMatchObject({ id: e.id, span: 'list' })
    })

    test('(14) the already move on the restore step lists what the applied route lists, in both directions', async () => {
        await start(V2_LIST())
        switchTo('lua')
        const d = deleted()[0]
        const luaData = clone(live())
        service.restoreDeleted(A, d.id)
        const e = deleted()[0]
        const v2Data = clone(live())
        await clock.advance(SAVE_DEBOUNCE_MS + 1)
        const withRestore = new Map(store.shared)
        await start(clone(luaData), withRestore)
        expect(service.undo(A)).toEqual({ ok: true, already: 'undo' })
        expect(deleted()).toHaveLength(1)
        expect(deleted()[0]).toMatchObject({ id: d.id, span: 'list' })
        await start(clone(v2Data), withRestore)
        expect(service.undo(A)).toMatchObject({ ok: true })
        await clock.advance(SAVE_DEBOUNCE_MS + 1)
        const undone = new Map(store.shared)
        await start(clone(v2Data), undone)
        expect(service.redo(A)).toEqual({ ok: true, already: 'redo' })
        expect(deleted()).toHaveLength(1)
        expect(deleted()[0]).toMatchObject({ id: e.id, span: 'list' })
    })

    test('(15) a V1 row whose first effect is Lua, restored at index 0 of an emptied V1 list, is refused as modeWouldChange', async () => {
        await start(MIXED_V1_LUA())
        const d1 = deleteV1(1)
        const d0 = deleteV1(0)
        expect(d0).not.toBe(d1)
        expect(live()).toEqual([])
        const result = service.restoreDeleted(A, d1)
        expect(result).toMatchObject({ ok: false, reason: 'precondition', obj: { list: 'trigger', kind: 'modeWouldChange' } })
        expect(objRefusalText(result.ok === false ? result : {})).toBe(language.studioScriptsModeWouldChange)
        expect(live()).toEqual([])
    })

    test('(16) T4 on replay: an outside append between a switch and its undo or redo makes the replay changed elsewhere', async () => {
        await start(V2_LIST())
        switchTo('lua')
        live().push(EVENT('outside'))
        const before = bytes()
        expect(service.undo(A)).toMatchObject({ ok: false, reason: 'precondition', obj: { list: 'trigger', kind: 'changed' } })
        expect(bytes()).toBe(before)
        await start(V2_LIST())
        switchTo('lua')
        expect(service.undo(A)).toEqual(ok)
        live().push(EVENT('outside'))
        const afterAppend = bytes()
        expect(service.redo(A)).toMatchObject({ ok: false, reason: 'precondition', obj: { list: 'trigger', kind: 'changed' } })
        expect(bytes()).toBe(afterAppend)
    })

    test('the switch templates are what a mode switch inserts: V2 gives the header and a first event', async () => {
        await start([])
        expect(run(buildModeSwitch('v2', { kind: 'empty' }))).toEqual(ok)
        expect(live()).toEqual(modeTemplate('v2'))
    })
})

describe('TS15c: same-list restores of rows of any content are accepted (compatibility guard; passes before and after)', () => {
    const SET = { type: 'v2SetVar', var: 'x', value: '1', operator: '=', indent: 1 }
    const LUA = { type: 'triggerlua', code: '' }

    test('(A) a V2 event [v2SetVar, triggerlua] with its triggerlua moved up, deleted and restored; the list stays V2', async () => {
        const event = EVENT('mix', [SET, LUA])
        await start([HEADER(), clone(event), EVENT('other')])
        const moved = moveEffectUp(clone(event.effect) as never, 1)
        if (moved === null) throw new Error('the block rules refused the move')
        expect(run(buildEventEffects(refOf(1), moved))).toEqual(ok)
        const after = bytes()
        const id = deleteEvents(1)
        expect(service.restoreDeleted(A, id)).toEqual(ok)
        expect(bytes()).toBe(after)
    })

    test('(B) an event [v2SetVar, setvar] with v2SetVar deleted, deleted and restored', async () => {
        const event = EVENT('mix', [SET, { type: 'setvar', var: 'x', value: '1', operator: '=' }])
        await start([HEADER(), clone(event), EVENT('other')])
        const trimmed = deleteEffect(clone(event.effect) as never, 0)
        if (trimmed === null) throw new Error('the block rules refused the delete')
        expect(run(buildEventEffects(refOf(1), trimmed))).toEqual(ok)
        const after = bytes()
        const id = deleteEvents(1)
        expect(service.restoreDeleted(A, id)).toEqual(ok)
        expect(bytes()).toBe(after)
    })

    test('(C) a V1 row holding a V2 effect, deleted and restored into its V1 list', async () => {
        const row = V1('v1 with v2', [SET])
        await start([V1('first'), clone(row)])
        const id = deleteV1(1)
        expect(service.restoreDeleted(A, id)).toEqual(ok)
        expect(live()[1]).toEqual(row)
    })
})
