// @vitest-environment jsdom
// Restore from History across script modes (MC-4114), the span, and T1 to T4 through the real service: ops are shaped
// the way the editor builders specify them (a switch removes every row under one `list` item and inserts the template
// rows untagged; a row delete is tagged with the live span), and the restore goes through the one obj-restore site.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { DBState, selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { language } from 'src/lang'
import { objItemPreview, objRefusalText, triggerStepText } from 'src/ts/studio/edit/objListCopy'
import { modeTemplate, v1RowTemplate, v2EventTemplate } from 'src/ts/studio/edit/triggerTemplates'
import { createOwnerHistoryService, type ObjBuildResult, type OwnerHistoryService } from '../ownerHistory.svelte'
import type { ObjAction, ObjDeletedItem, ObjDraft } from '../objectListOps'
import { characterOwnerKey, SAVE_DEBOUNCE_MS } from '../ownerPhase'
import { createFakeClock, type FakeClock } from './historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore, seedOwner, storedRecord, type MemoryStudioStore } from './studioStoreDoubles'
import { clone, makeCharacter, putCharacter } from './objService.test-helpers'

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

type Row = Record<string, unknown>
type Build = (id: string, live: Parameters<Parameters<OwnerHistoryService['objEdit']>[1]>[1]) => ObjBuildResult

const A = characterOwnerKey('A')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
let clock: FakeClock
let store: MemoryStudioStore
let service: OwnerHistoryService
let sessions = 0

const LUA_ROW = (): Row => modeTemplate('lua')[0] as unknown as Row
const HEADER = (): Row => modeTemplate('v2')[0] as unknown as Row
const EVENT = (name = 'New Event'): Row => ({ ...(v2EventTemplate() as unknown as Row), comment: name })
const V1 = (name: string, effect: Row[] = [{ type: 'setvar', var: '', value: '', operator: '=' }]): Row => ({ ...(v1RowTemplate() as unknown as Row), comment: name, effect })
const V2_LIST = (): Row[] => [HEADER(), EVENT('E1'), EVENT('E2')]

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
const label = (action: ObjAction, extra: Record<string, unknown> = {}): Extract<ObjBuildResult, { ok: true }>['label'] => ({ kind: 'obj', list: 'trigger', action, name: null, ...extra }) as never

// The mode switch: every live row removed under the step id with span `list`, then the template rows inserted untagged.
function switchTo(mode: 'lua' | 'v2' | 'v1'): Build {
    return (id, reader) => {
        const rows = reader.objList?.('trigger') ?? []
        const drafts: ObjDraft[] = []
        for (let index = rows.length - 1; index >= 0; index--) {
            drafts.push({ op: 'objRemove', list: 'trigger', index, deletedId: id, span: 'list' })
        }
        modeTemplate(mode).forEach((row, index) => drafts.push({ op: 'objInsert', list: 'trigger', index, entry: row }))
        return { ok: true, label: label('replace', { name: mode }), drafts, coalesceKey: null }
    }
}

// A row delete tagged with the live span; the highest index goes first.
function deleteRows(indexes: readonly number[], deletedId: string, span: 'v1' | 'v2'): Build {
    const ordered = [...indexes].sort((a, b) => b - a)
    return () => ({
        ok: true,
        label: label('delete', { count: ordered.length }),
        drafts: ordered.map((index): ObjDraft => ({ op: 'objRemove', list: 'trigger', index, deletedId, span })),
        coalesceKey: null,
    })
}

function append(row: Row): Build {
    return (_id, reader) => ({
        ok: true,
        label: label('add'),
        drafts: [{ op: 'objInsert', list: 'trigger', index: reader.objList?.('trigger')?.length ?? 0, entry: row }],
        coalesceKey: null,
    })
}

const editEffect = (index: number, value: unknown[]): Build => () => ({
    ok: true,
    label: label('edit', { field: 'effect' }),
    drafts: [{ op: 'objSet', list: 'trigger', index, field: 'effect', after: { had: true, value: value as never } }],
    coalesceKey: null,
})

const ok = { ok: true }

describe('TS15b: restore across modes', () => {
    test('(1) V2 to Lua, restore the V2 item: one step, the V2 list is back whole, the Lua list is item E with span list', async () => {
        await start(V2_LIST())
        const original = bytes()
        expect(service.objEdit(A, switchTo('lua'))).toEqual(ok)
        const [d] = deleted()
        expect(d).toMatchObject({ list: 'trigger', span: 'list' })
        expect(d.entries.map((entry) => entry.index)).toEqual([0, 1, 2])
        const steps = service.view(A).done.length
        expect(service.restoreDeleted(A, d.id)).toEqual(ok)
        expect(service.view(A).done).toHaveLength(steps + 1)
        expect(bytes()).toBe(original)
        // Exactly one new listed item, not one per replaced row.
        expect(deleted()).toHaveLength(1)
        expect(deleted()[0]).toMatchObject({ list: 'trigger', span: 'list' })
        expect(deleted()[0].id).not.toBe(d.id)
        expect(deleted()[0].entries.map((entry) => entry.entry)).toEqual([LUA_ROW()])
    })

    test('(2) Lua to V2, restore the Lua item: the V2 list becomes item E', async () => {
        await start([LUA_ROW()])
        expect(service.objEdit(A, switchTo('v2'))).toEqual(ok)
        const v2Bytes = bytes()
        const [d] = deleted()
        expect(service.restoreDeleted(A, d.id)).toEqual(ok)
        expect(bytes()).toBe(JSON.stringify([LUA_ROW()]))
        expect(deleted()).toHaveLength(1)
        expect(JSON.stringify(deleted()[0].entries.map((entry) => entry.entry))).toBe(v2Bytes)
    })

    test('(3) a V2 event deleted, then V2 to Lua: restoring the event is refused as modeDiffers and writes nothing', async () => {
        await start(V2_LIST())
        expect(service.objEdit(A, deleteRows([2], 'DE', 'v2'))).toEqual(ok)
        expect(deleted()[0]).toMatchObject({ id: 'DE', span: 'v2' })
        expect(service.objEdit(A, switchTo('lua'))).toEqual(ok)
        const before = bytes()
        const result = service.restoreDeleted(A, 'DE')
        expect(result).toMatchObject({ ok: false, reason: 'precondition', obj: { list: 'trigger', kind: 'modeDiffers' } })
        expect(objRefusalText(result.ok === false ? result : {})).toBe(language.studioScriptRestoreModeDiffers)
        expect(bytes()).toBe(before)
    })

    test('(4) a V1 row deleted, emptying the list, restores with span v1', async () => {
        await start([V1('R0')])
        expect(service.objEdit(A, deleteRows([0], 'D1', 'v1'))).toEqual(ok)
        expect(live()).toEqual([])
        expect(deleted()[0]).toMatchObject({ span: 'v1' })
        expect(service.restoreDeleted(A, 'D1')).toEqual(ok)
        expect(live()).toEqual([V1('R0')])
        expect(deleted()).toEqual([])
    })

    test('(5) after (1), restoring E returns the Lua list whole and the V2 list becomes a new list item', async () => {
        await start(V2_LIST())
        const original = bytes()
        service.objEdit(A, switchTo('lua'))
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
        service.objEdit(A, switchTo('lua'))
        const d = deleted()[0]
        await clock.advance(SAVE_DEBOUNCE_MS + 1)
        // A listed trigger item whose id is the restored id plus a letter: a derived id would collide with it.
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
        service.objEdit(A, switchTo('lua'))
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
        service.objEdit(A, switchTo('lua'))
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
        service.objEdit(A, switchTo('lua'))
        service.restoreDeleted(A, deleted()[0].id)
        expect(service.restore(A, new Set(), { lines: ['trigger'] }).ok).toBe(true)
        expect(bytes()).toBe(original)
        expect(JSON.stringify(deleted())).toBe(items)
    })

    test('(9) V1 [A without effects, B]: delete A, switch to V2, restoring A is refused as modeDiffers', async () => {
        await start([V1('A', []), V1('B')])
        service.objEdit(A, deleteRows([0], 'DA', 'v1'))
        service.objEdit(A, switchTo('v2'))
        const before = bytes()
        expect(service.restoreDeleted(A, 'DA')).toMatchObject({ ok: false, obj: { list: 'trigger', kind: 'modeDiffers' } })
        expect(bytes()).toBe(before)
    })

    test('(10) a V2 multi-delete is one v2 item: restored into its own V2 list, refused after a switch to V1 or Lua', async () => {
        const mixed = [HEADER(), EVENT('E1'), EVENT('E2')]
        mixed[1].effect = [{ type: 'v2SetVar', var: 'x', value: '1', operator: '=', indent: 1 }]
        mixed[2].effect = [{ type: 'setvar', var: 'x', value: '1', operator: '=' }]
        await start(clone(mixed))
        service.objEdit(A, deleteRows([1, 2], 'DM', 'v2'))
        expect(deleted()).toHaveLength(1)
        expect(deleted()[0]).toMatchObject({ id: 'DM', span: 'v2' })
        expect(service.restoreDeleted(A, 'DM')).toEqual(ok)
        expect(live()).toEqual(mixed)
        service.objEdit(A, deleteRows([1, 2], 'DM2', 'v2'))
        service.objEdit(A, switchTo('v1'))
        expect(service.restoreDeleted(A, 'DM2')).toMatchObject({ ok: false, obj: { kind: 'modeDiffers' } })
        expect(live()).toEqual([])
        service.objEdit(A, switchTo('lua'))
        expect(service.restoreDeleted(A, 'DM2')).toMatchObject({ ok: false, obj: { kind: 'modeDiffers' } })
    })

    test('(11) a list restore with a non-object live row is refused as unreadable; a plain row without effect is accepted and kept in E', async () => {
        await start(V2_LIST())
        service.objEdit(A, switchTo('lua'))
        const d = deleted()[0]
        live().push('junk' as never)
        const before = bytes()
        const refused = service.restoreDeleted(A, d.id)
        expect(refused).toMatchObject({ ok: false, reason: 'precondition', obj: { list: 'trigger', kind: 'unreadable' } })
        expect(objRefusalText(refused.ok === false ? refused : {})).toBe(language.studioScriptsUnreadableBlocks)
        expect(bytes()).toBe(before)
        live().splice(0, live().length, { comment: 'plain' })
        expect(service.restoreDeleted(A, d.id)).toEqual(ok)
        expect(live()).toEqual(V2_LIST())
        expect(deleted()[0].entries.map((entry) => entry.entry)).toEqual([{ comment: 'plain' }])
    })

    test('(13) after (1), header undo then redo: E is listed again with span list, D consumed, the bytes as after (1)', async () => {
        await start(V2_LIST())
        service.objEdit(A, switchTo('lua'))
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
        service.objEdit(A, switchTo('lua'))
        const d = deleted()[0]
        const luaData = clone(live())
        service.restoreDeleted(A, d.id)
        const e = deleted()[0]
        const v2Data = clone(live())
        await clock.advance(SAVE_DEBOUNCE_MS + 1)
        const withRestore = new Map(store.shared)
        // The history kept the restore but the data save did not: undo finds the pre-restore data already in place.
        await start(clone(luaData), withRestore)
        expect(service.undo(A)).toEqual({ ok: true, already: 'undo' })
        expect(deleted()).toHaveLength(1)
        expect(deleted()[0]).toMatchObject({ id: d.id, span: 'list' })
        // Undo it for real, save, then reload with the data of the restored state: redo finds its result in place.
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
        await start([V1('R0'), V1('R1', [{ type: 'triggerlua', code: '' }])])
        service.objEdit(A, deleteRows([1], 'D1', 'v1'))
        service.objEdit(A, deleteRows([0], 'D0', 'v1'))
        expect(live()).toEqual([])
        const result = service.restoreDeleted(A, 'D1')
        expect(result).toMatchObject({ ok: false, reason: 'precondition', obj: { list: 'trigger', kind: 'modeWouldChange' } })
        expect(objRefusalText(result.ok === false ? result : {})).toBe(language.studioScriptsModeWouldChange)
        expect(live()).toEqual([])
    })

    test('(16) T4 on replay: an outside append between a switch and its undo or redo makes the replay changed elsewhere', async () => {
        await start(V2_LIST())
        service.objEdit(A, switchTo('lua'))
        live().push(EVENT('outside'))
        const before = bytes()
        expect(service.undo(A)).toMatchObject({ ok: false, reason: 'precondition', obj: { list: 'trigger', kind: 'changed' } })
        expect(bytes()).toBe(before)
        // Undo cleanly first, then append and redo.
        await start(V2_LIST())
        service.objEdit(A, switchTo('lua'))
        expect(service.undo(A)).toEqual(ok)
        live().push(EVENT('outside'))
        const afterAppend = bytes()
        expect(service.redo(A)).toMatchObject({ ok: false, reason: 'precondition', obj: { list: 'trigger', kind: 'changed' } })
        expect(bytes()).toBe(afterAppend)
    })
})

describe('TS15c: same-list restores of rows of any content are accepted', () => {
    test('(A) a V2 event [v2SetVar, triggerlua] with its triggerlua moved up, deleted and restored; the list stays V2', async () => {
        const event = EVENT('mix')
        event.effect = [{ type: 'v2SetVar', var: 'x', value: '1', operator: '=', indent: 1 }, { type: 'triggerlua', code: '' }]
        await start([HEADER(), clone(event)])
        service.objEdit(A, editEffect(1, [{ type: 'triggerlua', code: '' }, { type: 'v2SetVar', var: 'x', value: '1', operator: '=', indent: 1 }]))
        const moved = bytes()
        service.objEdit(A, deleteRows([1], 'DA', 'v2'))
        expect(service.restoreDeleted(A, 'DA')).toEqual(ok)
        expect(bytes()).toBe(moved)
    })

    test('(B) an event [v2SetVar, setvar] with v2SetVar deleted, deleted and restored', async () => {
        const event = EVENT('mix')
        event.effect = [{ type: 'setvar', var: 'x', value: '1', operator: '=' }]
        await start([HEADER(), clone(event)])
        service.objEdit(A, deleteRows([1], 'DB', 'v2'))
        expect(service.restoreDeleted(A, 'DB')).toEqual(ok)
        expect(live()[1]).toEqual(event)
    })

    test('(C) a V1 row holding a V2 effect, deleted and restored into its V1 list', async () => {
        const row = V1('v1 with v2', [{ type: 'v2SetVar', var: 'x', value: '1', operator: '=', indent: 1 }])
        await start([V1('first'), clone(row)])
        service.objEdit(A, deleteRows([1], 'DC', 'v1'))
        expect(service.restoreDeleted(A, 'DC')).toEqual(ok)
        expect(live()[1]).toEqual(row)
    })
})

describe('TS7p: T1 on every route through the service', () => {
    const unreadable = { ok: false, reason: 'precondition', obj: { list: 'trigger', kind: 'unreadable' } }

    test('commit: any trigger draft on a non-array list refuses with kind unreadable', async () => {
        await start('broken')
        expect(service.objEdit(A, append(V1('x')))).toMatchObject(unreadable)
        expect(service.objEdit(A, switchTo('v2'))).toMatchObject(unreadable)
        expect(live()).toBe('broken')
    })

    test('undo, redo and revert refuse with kind unreadable', async () => {
        await start([V1('x')])
        service.objEdit(A, append(V1('y')))
        service.objEdit(A, append(V1('z')))
        const stepId = service.view(A).done[0].id
        ;(DBState.db.characters as unknown as { triggerscript: unknown }[])[0].triggerscript = 'broken'
        expect(service.undo(A)).toMatchObject(unreadable)
        expect(service.revertTo(A, stepId)).toMatchObject(unreadable)
        ;(DBState.db.characters as unknown as { triggerscript: unknown }[])[0].triggerscript = [V1('x'), V1('y'), V1('z')]
        expect(service.undo(A)).toEqual(ok)
        ;(DBState.db.characters as unknown as { triggerscript: unknown }[])[0].triggerscript = 'broken'
        expect(service.redo(A)).toMatchObject(unreadable)
    })

    test('Restore from History refuses with kind unreadable, ahead of the generic list check', async () => {
        await start([V1('x'), V1('y')])
        service.objEdit(A, deleteRows([1], 'D1', 'v1'))
        ;(DBState.db.characters as unknown as { triggerscript: unknown }[])[0].triggerscript = 'broken'
        expect(service.restoreDeleted(A, 'D1')).toMatchObject(unreadable)
    })

    test('the restore line reports the trigger line as refused and writes nothing', async () => {
        await start([V1('x')])
        service.objEdit(A, append(V1('y')))
        ;(DBState.db.characters as unknown as { triggerscript: unknown }[])[0].triggerscript = 'broken'
        const result = service.restore(A, new Set(), { lines: ['trigger'] })
        expect(result).toMatchObject({ ok: false, linesRefused: ['trigger'] })
        expect(live()).toBe('broken')
    })
})

describe('TS15b(12): the words of a trigger step and item', () => {
    const item = (span: ObjDeletedItem['span'], rows: Row[]): ObjDeletedItem => ({
        id: 'D',
        at: 1,
        list: 'trigger',
        span,
        entries: rows.map((entry, index) => ({ index, entry: entry as never, counts: { content: 1 } })),
    })

    test('a list item shows the localised mode label of its own row 0 and its count', () => {
        expect(objItemPreview(item('list', [LUA_ROW()]))).toBe(language.studioScriptDeletedList(language.studioScriptLua, 1))
        const legacy = { ...LUA_ROW(), effect: [{ type: 'triggercode', code: '' }] }
        expect(objItemPreview(item('list', [legacy, V1('x')]))).toBe(language.studioScriptDeletedList(language.studioScriptLegacy, 2))
        expect(objItemPreview(item('list', [HEADER(), EVENT()]))).toBe(language.studioScriptDeletedList(language.studioScriptV2, 2))
        expect(objItemPreview(item('list', [V1('x')]))).toBe(language.studioScriptDeletedList(language.studioScriptV1, 1))
        expect(language.studioScriptLegacy).not.toBe(language.studioScriptLua)
    })

    test('an event item shows its name and count', () => {
        expect(objItemPreview(item('v2', [EVENT('Greet')]))).toBe(language.studioScriptDeletedRows('Greet', 1))
        expect(objItemPreview(item('v2', [{ ...EVENT(''), comment: '' }, EVENT('b')]))).toBe(language.studioScriptDeletedRows(language.sidebarUi.unnamedTrigger, 2))
    })

    test('triggerStepText covers every action and the replace labels', () => {
        const step = language.studioScriptStep
        const text = (action: ObjAction, extra: Record<string, unknown> = {}): string => triggerStepText({ kind: 'obj', list: 'trigger', action, name: 'N', ...extra } as never)
        expect(text('edit', { field: 'lua' })).toBe(step.Lua())
        expect(text('edit', { field: 'comment' })).toBe(step.Rename('N'))
        expect(text('edit', { field: 'type' })).toBe(step.TriggerOn('N'))
        expect(text('edit', { field: 'effect' })).toBe(step.Effects('N'))
        expect(text('edit', { field: 'conditions' })).toBe(step.Conditions('N'))
        expect(text('add')).toBe(step.Add('N'))
        expect(text('delete', { count: 2 })).toBe(step.Delete('N', 2))
        expect(text('move')).toBe(step.Move('N'))
        expect(text('duplicate', { count: 2 })).toBe(step.Duplicate(2))
        expect(text('import', { count: 3 })).toBe(step.Import(3))
        expect(text('replace', { name: 'lua' })).toBe(step.Replace(language.studioScriptLua))
        expect(text('replace', { name: 'v2' })).toBe(step.Replace(language.studioScriptV2))
        expect(text('replace', { name: 'v1' })).toBe(step.Replace(language.studioScriptV1))
        expect(text('replace', { name: 'something else' })).toBe(step.Replace('something else'))
    })
})
