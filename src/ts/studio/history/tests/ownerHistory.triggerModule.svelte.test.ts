// @vitest-environment jsdom
// A module that never had a `trigger` list: the first insert creates the property and records `created`; every inverse
// of it (undo, revert, the restore line) deletes the property again when the list ends empty, and redo recreates it.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { DBState, selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { modeTemplate, v2EventTemplate } from 'src/ts/studio/edit/triggerTemplates'
import { createOwnerHistoryService, type ObjBuildResult, type OwnerHistoryService } from '../ownerHistory.svelte'
import type { ObjDeletedItem, ObjDraft } from '../objectListOps'
import { characterOwnerKey, moduleOwnerKey, SAVE_DEBOUNCE_MS } from '../ownerPhase'
import { createFakeClock } from './historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore, type MemoryStudioStore } from './studioStoreDoubles'
import { makeCharacter, putCharacter } from './objService.test-helpers'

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

type Row = Record<string, unknown>

const A = characterOwnerKey('A')
const M1 = moduleOwnerKey('M1')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
let service: OwnerHistoryService

const mod = (): Row => (DBState.db.modules as unknown as Row[])[0]
const hasTrigger = (): boolean => Object.prototype.hasOwnProperty.call(mod(), 'trigger')
const trigger = (): Row[] => mod().trigger as Row[]
const deleted = (): ObjDeletedItem[] => service.view(M1).deleted.filter((item): item is ObjDeletedItem => 'entries' in item)
const ok = { ok: true }

// A module holding every key its producers write, with or without the `trigger` list, so a byte comparison shows that
// no other key moves.
const everyKeyModule = (withTrigger: Row[] | null): Row => ({
    id: 'M1',
    name: 'Every',
    description: 'all keys',
    namespace: 'ns-every',
    hideIcon: false,
    lowLevelAccess: false,
    backgroundEmbedding: '<div>bg</div>',
    lorebook: [{ key: 'k', secondkey: '', insertorder: 100, comment: 'c', content: 'x', mode: 'normal', alwaysActive: false, selective: false }],
    regex: [{ comment: 'r', in: 'a', out: 'b', type: 'editinput' }],
    ...(withTrigger ? { trigger: withTrigger } : {}),
    icon: 'icon.png',
    customModuleToggle: 'a=A',
    assets: [['smile', 'assets/smile.png', 'png']],
    cjs: 'return 1',
    mcp: { url: 'https://example.invalid/mcp' },
    risutanium_asset_folders: { v: 1, additional: { order: ['Faces'], of: [['smile', 'Faces']] } },
    risutanium_asset_retained: [['gone', 'assets/K.png']],
    x_upstream_future: { nested: [1] },
})
const bytes = (): string => JSON.stringify(mod())

async function start(module: Row = everyKeyModule(null)): Promise<void> {
    putCharacter(makeCharacter())
    DBState.db.modules = [module] as unknown as typeof DBState.db.modules
    service = createOwnerHistoryService({
        store: createMemoryStudioStore(),
        claim: createClaimDouble(),
        clock: createFakeClock(),
        pageSession: 'p1',
        getVisitId: () => 'v1',
        registerLeaveFlush: () => () => {},
        openModuleId: () => 'M1',
    })
    await service.whenReady(A)
    await service.whenReady(M1)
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

const labelOf = (action: 'replace' | 'add' | 'delete', name: string | null = null): ObjBuildResult extends infer R ? (R extends { ok: true; label: infer L } ? L : never) : never =>
    ({ kind: 'obj', list: 'trigger', action, name }) as never

// The switch to V2 on an absent list: the template rows go in untagged, there is nothing to remove.
const switchToV2: Parameters<OwnerHistoryService['objEdit']>[1] = () => ({
    ok: true,
    label: labelOf('replace', 'v2'),
    drafts: modeTemplate('v2').map((entry, index): ObjDraft => ({ op: 'objInsert', list: 'trigger', index, entry })),
    coalesceKey: null,
})

// The switch to Lua on a populated list: every row is removed (one `list` span) and the template row goes in.
const switchToLua: Parameters<OwnerHistoryService['objEdit']>[1] = (id, reader) => {
    const rows = reader.objList?.('trigger') ?? []
    const drafts: ObjDraft[] = []
    for (let index = rows.length - 1; index >= 0; index--) {
        drafts.push({ op: 'objRemove', list: 'trigger', index, deletedId: id, span: 'list' })
    }
    modeTemplate('lua').forEach((entry, index) => drafts.push({ op: 'objInsert', list: 'trigger', index, entry }))
    return { ok: true, label: labelOf('replace', 'lua'), drafts, coalesceKey: null }
}

const regexStep: Parameters<OwnerHistoryService['objEdit']>[1] = () => ({
    ok: true,
    label: { kind: 'obj', list: 'regex', action: 'add', name: null } as never,
    drafts: [{ op: 'objInsert', list: 'regex', index: 0, entry: { comment: 'r', in: '', out: '', type: 'editinput' } }],
    coalesceKey: null,
})

const appendOutside: Parameters<OwnerHistoryService['objEdit']>[1] = (_id, reader) => ({
    ok: true,
    label: labelOf('add'),
    drafts: [{ op: 'objInsert', list: 'trigger', index: reader.objList?.('trigger')?.length ?? 0, entry: v2EventTemplate() as unknown as Row as never }],
    coalesceKey: null,
})

describe('TS14a: an absent module list is created by the first insert and deleted by its inverse', () => {
    test('undo deletes the property, redo recreates it', async () => {
        await start()
        const before = bytes()
        expect(hasTrigger()).toBe(false)
        expect(service.objEdit(M1, switchToV2)).toEqual(ok)
        expect(hasTrigger()).toBe(true)
        expect(trigger()).toEqual(modeTemplate('v2'))
        expect(service.undo(M1)).toEqual(ok)
        expect(hasTrigger()).toBe(false)
        expect(bytes()).toBe(before)
        expect(service.redo(M1)).toEqual(ok)
        expect(hasTrigger()).toBe(true)
        expect(trigger()).toEqual(modeTemplate('v2'))
    })

    test('reverting to the creating step keeps the list; reverting to a step before it and the restore line delete the property', async () => {
        await start()
        service.objEdit(M1, switchToV2)
        const first = service.view(M1).done[0].id
        service.objEdit(M1, appendOutside)
        expect(service.revertTo(M1, first)).toEqual(ok)
        expect(hasTrigger()).toBe(true)
        expect(trigger()).toEqual(modeTemplate('v2'))

        for (const how of ['revert', 'line'] as const) {
            await start()
            expect(service.objEdit(M1, regexStep)).toEqual(ok)
            const anchor = service.view(M1).done[0].id
            const before = bytes()
            expect(service.objEdit(M1, switchToV2)).toEqual(ok)
            expect(service.objEdit(M1, appendOutside)).toEqual(ok)
            expect(hasTrigger(), how).toBe(true)
            const result = how === 'revert' ? service.revertTo(M1, anchor) : service.restore(M1, new Set(), { lines: ['trigger'] })
            expect(result.ok, how).toBe(true)
            expect(hasTrigger(), how).toBe(false)
            expect(bytes(), how).toBe(before)
        }
    })
})

describe('TS14a: reverting across a revert keeps the created stamp', () => {
    test('revert to before the creating switch, revert back to it, then undo deletes the property', async () => {
        await start()
        expect(service.objEdit(M1, regexStep)).toEqual(ok)
        const anchor = service.view(M1).done[0].id
        const before = bytes()
        expect(service.objEdit(M1, switchToV2)).toEqual(ok)
        const switchId = service.view(M1).done[1].id
        expect(service.revertTo(M1, anchor)).toEqual(ok)
        expect(hasTrigger()).toBe(false)
        expect(service.revertTo(M1, switchId)).toEqual(ok)
        expect(hasTrigger()).toBe(true)
        expect(service.undo(M1)).toEqual(ok)
        expect(hasTrigger()).toBe(false)
        expect(bytes()).toBe(before)
    })
})

describe('TS14b: a row appended outside the switch stays when the switch is undone', () => {
    test('header undo, the restore line and revert each remove the template rows only', async () => {
        for (const how of ['undo', 'line', 'revert'] as const) {
            await start()
            expect(service.objEdit(M1, regexStep)).toEqual(ok)
            const anchor = service.view(M1).done[0].id
            service.objEdit(M1, switchToV2)
            const row = v2EventTemplate() as unknown as Row
            trigger().push(row)
            const result = how === 'undo' ? service.undo(M1) : how === 'line' ? service.restore(M1, new Set(), { lines: ['trigger'] }) : service.revertTo(M1, anchor)
            expect(result.ok, how).toBe(true)
            expect(hasTrigger(), how).toBe(true)
            expect(trigger(), how).toEqual([row])
            expect(trigger()).toContain(row)
        }
    })
})

describe('TS14c: a list item restored into an absent module list', () => {
    test('restoring a list item lists no replacement item, and its undo deletes the property again', async () => {
        await start(everyKeyModule(modeTemplate('v2') as unknown as Row[]))
        expect(service.objEdit(M1, switchToLua)).toEqual(ok)
        const item = deleted()
        expect(item).toHaveLength(1)
        delete mod().trigger
        const before = bytes()
        expect(service.restoreDeleted(M1, item[0].id)).toEqual(ok)
        // The restored list item consumes the listing and lists nothing new.
        expect(deleted()).toEqual([])
        expect(trigger()).toEqual(modeTemplate('v2'))
        expect(service.undo(M1)).toEqual(ok)
        expect(hasTrigger()).toBe(false)
        expect(bytes()).toBe(before)
    })
})

describe('TS14a: an own trigger key holding undefined is an absent list', () => {
    test('the first insert records created, and its undo deletes the key', async () => {
        await start({ ...everyKeyModule(null), trigger: undefined })
        expect(service.objEdit(M1, switchToV2)).toEqual(ok)
        expect(trigger()).toEqual(modeTemplate('v2'))
        expect(service.undo(M1)).toEqual(ok)
        expect(hasTrigger()).toBe(false)
    })
})

describe('TS14d: a switch on an absent list lists no deleted item', () => {
    test('nothing was removed, so the switch lists no item', async () => {
        await start()
        service.objEdit(M1, switchToV2)
        service.undo(M1)
        expect(hasTrigger()).toBe(false)
        expect(deleted()).toEqual([])
    })
})

describe('TS-RK: Rule K refuses a step whose removes share a deleted id with different spans', () => {
    test('a v1 and a v2 remove under one deleted id is refused as a precondition and writes nothing', async () => {
        const rows = [0, 1, 2].map((n) => ({ ...(v2EventTemplate() as unknown as Row), comment: `row ${n}` }))
        await start(everyKeyModule(rows))
        const before = bytes()
        const result = service.objEdit(M1, (id) => ({
            ok: true,
            label: { kind: 'obj', list: 'trigger', action: 'delete', name: null, count: 2 } as never,
            drafts: [
                { op: 'objRemove', list: 'trigger', index: 2, deletedId: id, span: 'v1' },
                { op: 'objRemove', list: 'trigger', index: 1, deletedId: id, span: 'v2' },
            ],
            coalesceKey: null,
        }))
        expect(result).toMatchObject({ ok: false, reason: 'precondition' })
        expect(bytes()).toBe(before)
        expect(service.view(M1).done).toEqual([])
    })
})

describe('TS-RN: a module owner\'s earlier-visit restore point carries the trigger note', () => {
    test('a field restore point from an earlier visit lists lore, regex and trigger as not covered', async () => {
        let visit = 'v1'
        let sessions = 0
        let store: MemoryStudioStore | null = null
        const clock = createFakeClock()
        const create = (shared?: Map<string, string>): OwnerHistoryService => {
            store = createMemoryStudioStore({ shared })
            sessions += 1
            return createOwnerHistoryService({
                store,
                claim: createClaimDouble(),
                clock,
                pageSession: `p${sessions}`,
                getVisitId: () => visit,
                registerLeaveFlush: () => () => {},
                openModuleId: () => 'M1',
            })
        }
        putCharacter(makeCharacter())
        DBState.db.modules = [{ id: 'M1', name: 'M1', assets: [] }] as unknown as typeof DBState.db.modules
        service = create()
        await service.whenReady(A)
        await service.whenReady(M1)
        expect(service.editText(M1, 'customModuleToggle', 'a=B', 'single')).toEqual(ok)
        await clock.advance(SAVE_DEBOUNCE_MS + 1)
        visit = 'v2'
        service = create(new Map(store!.shared))
        await service.whenReady(M1)
        const view = service.view(M1)
        expect(Object.keys(view.restore?.fields ?? {})).toContain('customModuleToggle')
        expect(view.restoreNotes).toEqual(['lore', 'regex', 'trigger'])
    })
})
