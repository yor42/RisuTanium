// @vitest-environment jsdom
// The trigger builders on a module owner through the real history service: the module list is written copy-on-write,
// an absent list is created by the first insert and deleted by its inverse, a stub or a later copy of a shared id is
// refused before the builder runs, and each landed builder step replaces exactly one module slot.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { DBState, selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { stubModule } from 'src/ts/studio/studioFixtures.test-helpers'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import { characterOwnerKey, moduleOwnerKey, SAVE_DEBOUNCE_MS } from 'src/ts/studio/history/ownerPhase'
import { createFakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import { makeCharacter, putCharacter } from 'src/ts/studio/history/tests/objService.test-helpers'
import { modeTemplate, v2EventTemplate } from '../triggerTemplates'
import { buildEventAdd, buildLuaEdit, buildModeSwitch, type TriggerOp } from '../triggerOps'
import type { Row } from './triggerOpsFixtures.test-helpers'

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

let service: OwnerHistoryService
// What the host would do: the open module id is mutable, and each module slot replacement is counted.
let openModule: string | null = 'M1'
let replaced = 0

const modules = (): Row[] => DBState.db.modules as unknown as Row[]
const mod = (): Row => modules()[0]
const hasTrigger = (): boolean => Object.prototype.hasOwnProperty.call(mod(), 'trigger')
const trigger = (): Row[] => mod().trigger as Row[]
const bytes = (): string => JSON.stringify(mod())
const run = (op: TriggerOp) => service.objEdit(M1, op.build)

// A module holding every key its producers write, with or without the `trigger` list.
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
const v2Rows = (): Row[] => modeTemplate('v2') as unknown as Row[]
const luaRows = (): Row[] => modeTemplate('lua') as unknown as Row[]

async function start(...slots: Row[]): Promise<void> {
    putCharacter(makeCharacter())
    DBState.db.modules = slots as unknown as typeof DBState.db.modules
    replaced = 0
    service = createOwnerHistoryService({
        store: createMemoryStudioStore(),
        claim: createClaimDouble(),
        clock: createFakeClock(),
        pageSession: 'p1',
        getVisitId: () => 'v1',
        registerLeaveFlush: () => () => {},
        openModuleId: () => openModule,
        onModuleSlotReplaced: () => {
            replaced += 1
        },
    })
    await service.whenReady(A)
    await service.whenReady(M1)
}

beforeEach(() => {
    h.marks = 0
    openModule = 'M1'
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

describe('TS14a: an absent module list switched by the builder', () => {
    test.each(['v2', 'lua'] as const)('the first insert stamps created for %s: undo deletes the property, redo recreates it', async (mode) => {
        await start(everyKeyModule(null))
        const before = bytes()
        expect(run(buildModeSwitch(mode, { kind: 'empty' }))).toEqual(ok)
        expect(replaced).toBe(1)
        expect(hasTrigger()).toBe(true)
        expect(trigger()).toEqual(modeTemplate(mode))
        expect(service.undo(M1)).toEqual(ok)
        expect(hasTrigger()).toBe(false)
        expect(bytes()).toBe(before)
        expect(service.redo(M1)).toEqual(ok)
        expect(trigger()).toEqual(modeTemplate(mode))
    })

    test('a revert to the step before the switch and the restore line delete the property again', async () => {
        for (const [how, mode] of [['revert', 'v2'], ['line', 'v2'], ['revert', 'lua'], ['line', 'lua']] as const) {
            await start(everyKeyModule(null))
            const regexStep: Parameters<OwnerHistoryService['objEdit']>[1] = () => ({
                ok: true,
                label: { kind: 'obj', list: 'regex', action: 'add', name: null } as never,
                drafts: [{ op: 'objInsert', list: 'regex', index: 0, entry: { comment: 'r', in: '', out: '', type: 'editinput' } }],
                coalesceKey: null,
            })
            expect(service.objEdit(M1, regexStep)).toEqual(ok)
            const anchor = service.view(M1).done[0].id
            const before = bytes()
            expect(run(buildModeSwitch(mode, { kind: 'empty' }))).toEqual(ok)
            const result = how === 'revert' ? service.revertTo(M1, anchor) : service.restore(M1, new Set(), { lines: ['trigger'] })
            expect(result.ok, how).toBe(true)
            expect(hasTrigger(), how).toBe(false)
            expect(bytes(), how).toBe(before)
        }
    })
})

describe('TS15-4 module: the already move on the empty-list switch step of an absent list', () => {
    test.each(['v2', 'lua'] as const)('%s: undo finds the base in place, and redo finds the applied bytes in place', async (mode) => {
        const base = (): Row => ({ id: 'M1', name: 'm', description: '', lorebook: [], regex: [] })
        let store = createMemoryStudioStore()
        let clock = createFakeClock()
        let sessions = 0
        const startShared = async (module: Row, shared?: Map<string, string>): Promise<void> => {
            putCharacter(makeCharacter())
            DBState.db.modules = [module] as unknown as typeof DBState.db.modules
            clock = createFakeClock()
            store = createMemoryStudioStore({ shared })
            sessions += 1
            service = createOwnerHistoryService({
                store,
                claim: createClaimDouble(),
                clock,
                pageSession: `m${sessions}`,
                getVisitId: () => 'v1',
                registerLeaveFlush: () => () => {},
                openModuleId: () => 'M1',
            })
            await service.whenReady(A)
            await service.whenReady(M1)
        }
        await startShared(base())
        expect(run(buildModeSwitch(mode, { kind: 'empty' }))).toEqual(ok)
        const applied = JSON.parse(bytes()) as Row
        await clock.advance(SAVE_DEBOUNCE_MS + 1)
        const withStep = new Map(store.shared)
        // The history kept the step but the data save did not: undo finds the base module already in place.
        await startShared(base(), withStep)
        expect(service.undo(M1)).toEqual({ ok: true, already: 'undo' })
        // Undo for real, save, then reload with the applied data: redo finds its result in place.
        await startShared(JSON.parse(JSON.stringify(applied)) as Row, withStep)
        expect(service.undo(M1)).toMatchObject({ ok: true })
        await clock.advance(SAVE_DEBOUNCE_MS + 1)
        const undone = new Map(store.shared)
        await startShared(JSON.parse(JSON.stringify(applied)) as Row, undone)
        expect(service.redo(M1)).toEqual({ ok: true, already: 'redo' })
        expect(bytes()).toBe(JSON.stringify(applied))
    })
})

describe('TS14b: a row appended outside the switch stays when the switch is undone', () => {
    test('header undo removes the template rows only, and the property stays', async () => {
        await start(everyKeyModule(null))
        expect(run(buildModeSwitch('v2', { kind: 'empty' }))).toEqual(ok)
        const row = v2EventTemplate() as unknown as Row
        trigger().push(row)
        expect(service.undo(M1)).toEqual(ok)
        expect(hasTrigger()).toBe(true)
        expect(trigger()).toEqual([row])
    })
})

describe('TS14c: copy-on-write, and every other key kept', () => {
    test.each([
        ['an event add on a V2 module', (): Row => everyKeyModule(v2Rows()), buildEventAdd],
        ['a Lua edit on a Lua module', (): Row => everyKeyModule(luaRows()), () => buildLuaEdit('print(1)', 'k')],
    ] as const)('%s', async (_name, make, op) => {
        await start(make())
        const old = mod()
        const oldJson = JSON.stringify(old)
        expect(run(op())).toEqual(ok)
        expect(JSON.stringify(old)).toBe(oldJson)
        expect(mod()).not.toBe(old)
        expect(replaced).toBe(1)
        for (const key of Object.keys(old)) {
            if (key === 'trigger') continue
            expect(mod()[key], key).toEqual(old[key])
            if (typeof old[key] === 'object' && old[key] !== null) expect(mod()[key], `${key} reference`).toBe(old[key])
        }
        expect(mod().trigger).not.toBe(old.trigger)
    })
})

describe('TS14d-f: a slot that cannot take the write', () => {
    test('(d) a stub slot is gone: nothing is written and no slot is replaced', async () => {
        await start(stubModule('M1') as unknown as Row)
        const before = JSON.stringify(modules())
        expect(run(buildEventAdd())).toEqual({ ok: false, reason: 'gone' })
        expect(JSON.stringify(modules())).toBe(before)
        expect(replaced).toBe(0)
    })

    test('(e) the later copy of a shared id is not-selected for the builders alike', async () => {
        await start(everyKeyModule(v2Rows()), { ...everyKeyModule(luaRows()), name: 'second' })
        openModule = null
        const before = JSON.stringify(modules())
        expect(run(buildEventAdd())).toEqual({ ok: false, reason: 'not-selected' })
        expect(run(buildLuaEdit('x', 'k'))).toEqual({ ok: false, reason: 'not-selected' })
        expect(JSON.stringify(modules())).toBe(before)
        expect(replaced).toBe(0)
    })

    test('(f) a shared id is written at its first holder; the later copy keeps its identity and bytes', async () => {
        await start(everyKeyModule(v2Rows()), { ...everyKeyModule(v2Rows()), name: 'second' })
        const first = modules()[0]
        const copy = modules()[1]
        const copyJson = JSON.stringify(copy)
        expect(run(buildEventAdd())).toEqual(ok)
        expect(modules()[0]).not.toBe(first)
        expect(modules()[0].trigger as Row[]).toHaveLength(3)
        expect(modules()[1]).toBe(copy)
        expect(JSON.stringify(copy)).toBe(copyJson)
        expect(replaced).toBe(1)
    })
})
