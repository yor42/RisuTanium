// @vitest-environment jsdom
// The undoable replacement of a stored list that is not an array (`objListSet`): the service round trip on every owner
// kind and list the owner holds, the planner's working-state rule, and the emptying-landing gate (phase refusal, keep
// check, save at once). Holders with a non-array list are built with the store2 save codec (`encodeWith` then
// `assembleDatabase`), which keeps such a value verbatim, so the fixtures are the producer's own output. The cap rows
// that need a record this service cannot reach on its own (a deleted item that fills the owner's share) seed the store
// through a second service with a larger cap.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { DBState, selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { assembleDatabase } from 'src/ts/storage/store2/codec'
import { dbWithCharacters, encodeWith, mulberry32, prosePool, seededEnv, sparseCharacter, storeOf } from 'src/ts/storage/tests/store2/codecFixtures'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { buildWrittenModule } from 'src/ts/studio/edit/studioSetters'
import { modeTemplate } from 'src/ts/studio/edit/triggerTemplates'
import { createOwnerHistoryService, type OwnerHistoryService } from '../ownerHistory.svelte'
import type { ObjListName } from '../objectLists'
import { type ObjDraft } from '../objectListOps'
import { chatOwnerKey, characterOwnerKey, moduleOwnerKey, SAVE_DEBOUNCE_MS, SAVE_MAX_WAIT_MS, type OwnerKey } from '../ownerPhase'
import { CAP_BYTES, OWNER_CAP_BYTES, type StudioHistoryStore } from '../studioHistoryStore'
import { createFakeClock, drainMicrotasks, type FakeClock } from './historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore, storedRecord, type ClaimDouble, type MemoryStudioStore } from './studioStoreDoubles'
import { makeCharacter, putCharacter, rows, textEdit } from './objService.test-helpers'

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
type Build = Parameters<OwnerHistoryService['objEdit']>[1]

const A = characterOwnerKey('A')
const C1 = chatOwnerKey('A', 'c1')
const M1 = moduleOwnerKey('M1')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
const ok = { ok: true }

// Deliberately unsorted keys: a copy that sorts them changes the bytes of an undo.
const STORED_TRIGGER = { z: 1, a: [2, { y: 'q', b: null }] }
const STORED_LORE = { g: 2, c: 'x', a: 1 }
const STORED_REGEX = 'not a list'
const STORED_CHAT_LORE = { l: 7, b: false }
const STORED_MODULE = { lorebook: { m: 1, a: 2 }, regex: 5, trigger: { t: 3, a: true } }

interface Fixture {
    character: Row
    module: Row
}

// The producer: a save of a database whose holders carry non-list values, read back through the assembler.
function producerFixture(): Fixture {
    const rng = mulberry32(5)
    const chat = { message: [{ role: 'user', data: 'x', time: 1 }], name: 'c', id: 'c1', localLore: STORED_CHAT_LORE }
    const sparse = sparseCharacter(rng, prosePool(rng, 5, 10, 40), 'A', 'Alice', [chat], [])
    Object.assign(sparse, { triggerscript: STORED_TRIGGER, customscript: STORED_REGEX, globalLore: STORED_LORE })
    const module = { id: 'M1', name: 'M', ...STORED_MODULE }
    const db = dbWithCharacters([sparse], { modules: [module] })
    const tree = encodeWith(db, { env: seededEnv(1) })
    const out = assembleDatabase(tree.manifest, storeOf(tree)) as unknown as { characters: Row[]; modules: Row[] }
    const stored = out.characters[0]
    const base = makeCharacter()
    const chats = stored.chats as Row[]
    return {
        character: {
            ...base,
            triggerscript: stored.triggerscript,
            customscript: stored.customscript,
            globalLore: stored.globalLore,
            chats: [{ ...base.chats[0], localLore: chats[0].localLore }],
        },
        module: out.modules[0],
    }
}

interface World {
    service: OwnerHistoryService
    store: MemoryStudioStore
    clock: FakeClock
    claim: ClaimDouble
}

let world: World

async function start(options: { fixture?: Fixture; cap?: number; shared?: Map<string, string>; claim?: ClaimDouble; tauri?: boolean } = {}): Promise<World> {
    const fixture = options.fixture ?? producerFixture()
    putCharacter(fixture.character)
    DBState.db.modules = [fixture.module] as unknown as typeof DBState.db.modules
    const store = createMemoryStudioStore({ ...(options.cap === undefined ? {} : { capBytes: options.cap }), ...(options.shared ? { shared: options.shared } : {}) })
    const clock = createFakeClock()
    const claim = options.claim ?? createClaimDouble()
    const service = createOwnerHistoryService({
        store: store as StudioHistoryStore,
        claim,
        clock,
        pageSession: 'p1',
        getVisitId: () => 'v1',
        registerLeaveFlush: () => () => {},
        openModuleId: () => 'M1',
        ...(options.cap === undefined ? {} : { historyCapBytes: options.cap }),
        ...(options.tauri === undefined ? {} : { tauri: options.tauri }),
    })
    world = { service, store, clock, claim }
    await service.whenReady(A)
    await service.whenReady(C1)
    await service.whenReady(M1)
    return world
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

const character = (): Row => (DBState.db.characters as unknown as Row[])[0]
const chat = (): Row => (character().chats as Row[])[0]
const module = (): Row => (DBState.db.modules as unknown as Row[])[0]
const bytes = (value: unknown): string => JSON.stringify(value)

const resetBuild = (list: ObjListName): Build => () => ({ ok: true, label: { kind: 'obj', list, action: 'reset', name: null }, drafts: [{ op: 'objListSet', list, after: [] }], coalesceKey: null })

interface Holder {
    name: string
    owner: OwnerKey
    list: ObjListName
    read: () => Row
    property: string
    stored: unknown
}
const holders: Holder[] = [
    { name: 'character trigger', owner: A, list: 'trigger', read: character, property: 'triggerscript', stored: STORED_TRIGGER },
    { name: 'character lore', owner: A, list: 'lore', read: character, property: 'globalLore', stored: STORED_LORE },
    { name: 'character regex', owner: A, list: 'regex', read: character, property: 'customscript', stored: STORED_REGEX },
    { name: 'chat lore', owner: C1, list: 'lore', read: chat, property: 'localLore', stored: STORED_CHAT_LORE },
    { name: 'module trigger', owner: M1, list: 'trigger', read: module, property: 'trigger', stored: STORED_MODULE.trigger },
    { name: 'module lore', owner: M1, list: 'lore', read: module, property: 'lorebook', stored: STORED_MODULE.lorebook },
    { name: 'module regex', owner: M1, list: 'regex', read: module, property: 'regex', stored: STORED_MODULE.regex },
]

describe('RB2 and RB2b: reset, undo and redo on every owner kind and list the owner holds', () => {
    test.each(holders)('$name: the fixture is the producer verbatim, reset writes [], undo restores the exact bytes, redo writes [] again', async (holder) => {
        const { service } = await start()
        expect(holder.read()[holder.property]).toEqual(holder.stored)
        const wholeBefore = bytes(holder.read())
        const markBefore = h.marks
        const moduleBefore = module()
        expect(service.objEdit(holder.owner, resetBuild(holder.list))).toEqual(ok)
        expect(holder.read()[holder.property]).toEqual([])
        if (holder.owner === M1) {
            // A module write replaces the slot (that is its dirty mark); the old object is never mutated.
            expect(module()).not.toBe(moduleBefore)
            expect(moduleBefore[holder.property]).toEqual(holder.stored)
        } else {
            expect(h.marks).toBeGreaterThan(markBefore)
        }
        expect(service.undo(holder.owner)).toEqual(ok)
        expect(bytes(holder.read())).toBe(wholeBefore)
        expect(service.redo(holder.owner)).toEqual(ok)
        expect(holder.read()[holder.property]).toEqual([])
        expect(service.undo(holder.owner)).toEqual(ok)
        expect(bytes(holder.read())).toBe(wholeBefore)
    })

    test('the recorded before value keeps the stored key order (byte-exact copy)', async () => {
        const { service, store, clock } = await start()
        // Set with unsorted keys on purpose: a copy that sorts them changes the recorded bytes.
        character().triggerscript = { z: 1, a: [2, { y: 'q', b: null }] }
        const live = JSON.stringify(character().triggerscript)
        service.objEdit(A, resetBuild('trigger'))
        await clock.advance(SAVE_MAX_WAIT_MS)
        const saved = storedRecord(store.shared, A as Parameters<typeof storedRecord>[1])
        const op = saved?.record.done.at(-1)?.ops[0]
        expect(op).toMatchObject({ op: 'objListSet', list: 'trigger', after: [] })
        expect(JSON.stringify((op as { before: unknown }).before)).toBe(live)
    })

    // The copy is the save codec's own plain-JSON form, so only a value with no JSON form at all is refused.
    test.each([
        ['a bigint', () => ({ n: 1n })],
        ['a cycle', () => { const loop: Record<string, unknown> = {}; loop.self = loop; return loop }],
    ])('a value with no JSON form (%s) is refused and nothing is changed', async (_name, make) => {
        const { service } = await start()
        const value = make()
        character().triggerscript = value
        const marks = h.marks
        expect(service.objEdit(A, resetBuild('trigger'))).toMatchObject({ ok: false, reason: 'precondition' })
        expect(character().triggerscript).toBe(value)
        expect(h.marks).toBe(marks)
        expect(service.view(A).done).toHaveLength(0)
    })

    test('a reset of an array list or an absent one is refused and writes nothing', async () => {
        const fixture = producerFixture()
        fixture.character.triggerscript = []
        delete fixture.character.globalLore
        const { service } = await start({ fixture })
        const before = bytes(character())
        expect(service.objEdit(A, resetBuild('trigger'))).toMatchObject({ ok: false, reason: 'precondition' })
        expect(service.objEdit(A, resetBuild('lore'))).toMatchObject({ ok: false, reason: 'precondition' })
        expect(bytes(character())).toBe(before)
    })
})

describe('RB4: the unreadable carve-out is exact', () => {
    test('an insert on a non-array trigger list is still refused unreadable, the reset passes it', async () => {
        const { service } = await start()
        const insert: Build = () => ({ ok: true, label: { kind: 'obj', list: 'trigger', action: 'add', name: null }, drafts: [{ op: 'objInsert', list: 'trigger', index: 0, entry: { comment: 'x', type: 'start', conditions: [], effect: [] } }], coalesceKey: null })
        expect(service.objEdit(A, insert)).toMatchObject({ ok: false, reason: 'precondition', obj: { list: 'trigger', kind: 'unreadable' } })
        // The carve-out covers the reset draft only: an insert in the same step is still refused whole.
        const both: Build = () => ({
            ok: true,
            label: { kind: 'obj', list: 'trigger', action: 'reset', name: null },
            drafts: [{ op: 'objListSet', list: 'trigger', after: [] }, { op: 'objInsert', list: 'trigger', index: 0, entry: { comment: 'x', type: 'start', conditions: [], effect: [] } }],
            coalesceKey: null,
        })
        const whole = bytes(character())
        expect(service.objEdit(A, both)).toMatchObject({ ok: false, reason: 'precondition', obj: { list: 'trigger', kind: 'unreadable' } })
        expect(bytes(character())).toBe(whole)
        expect(service.objEdit(A, resetBuild('trigger'))).toEqual(ok)
        expect(service.undo(A)).toEqual(ok)
        expect(character().triggerscript).toEqual(STORED_TRIGGER)
    })

    test('an undo of an insert over a trigger list that became a non-array is refused naming unreadable', async () => {
        const fixture = producerFixture()
        fixture.character.triggerscript = []
        const { service } = await start({ fixture })
        const insert: Build = () => ({ ok: true, label: { kind: 'obj', list: 'trigger', action: 'add', name: null }, drafts: [{ op: 'objInsert', list: 'trigger', index: 0, entry: { comment: 'x', type: 'start', conditions: [], effect: [] } }], coalesceKey: null })
        expect(service.objEdit(A, insert)).toEqual(ok)
        character().triggerscript = { outside: 1 }
        expect(service.undo(A)).toMatchObject({ ok: false, reason: 'precondition', obj: { list: 'trigger', kind: 'unreadable' } })
        expect(character().triggerscript).toEqual({ outside: 1 })
    })

    test('redo is refused when the stored value changed, undo when the list is no longer empty', async () => {
        const { service } = await start()
        service.objEdit(A, resetBuild('trigger'))
        // Something outside History writes into the emptied list: the undo cannot put the old value back over it.
        ;(character().triggerscript as unknown[]).push('outside')
        expect(service.undo(A)).toMatchObject({ ok: false, reason: 'precondition' })
        expect(character().triggerscript).toEqual(['outside'])
        ;(character().triggerscript as unknown[]).length = 0
        expect(service.undo(A)).toEqual(ok)
        character().triggerscript = { z: 'other' }
        expect(service.redo(A)).toMatchObject({ ok: false, reason: 'precondition' })
        expect(character().triggerscript).toEqual({ z: 'other' })
    })

    test('an absent or null list is not the empty side of an undo', async () => {
        const { service } = await start()
        service.objEdit(A, resetBuild('trigger'))
        delete character().triggerscript
        expect(service.undo(A)).toMatchObject({ ok: false, reason: 'precondition' })
        expect('triggerscript' in character()).toBe(false)
        character().triggerscript = null
        expect(service.undo(A)).toMatchObject({ ok: false, reason: 'precondition' })
        expect(character().triggerscript).toBeNull()
    })
})

describe('RB5: the already witness', () => {
    test('an undo whose old value is already in place moves the step; a redo whose empty list is already there is refused', async () => {
        const { service } = await start()
        service.objEdit(A, resetBuild('trigger'))
        character().triggerscript = JSON.parse(bytes(STORED_TRIGGER))
        expect(service.undo(A)).toEqual({ ok: true, already: 'undo' })
        expect(bytes(character().triggerscript)).toBe(bytes(STORED_TRIGGER))
        // The step is in `undone`; the live list is `[]` by an edit made elsewhere: that proves nothing about the redo.
        character().triggerscript = []
        expect(service.redo(A)).toMatchObject({ ok: false, reason: 'precondition' })
    })
})

describe('RB6: a module holding a non-list property never records created', () => {
    test('reset, a V2 switch on the emptied list and the undo chain end at the old value with the property present', async () => {
        const { service } = await start()
        const before = bytes(module())
        expect(service.objEdit(M1, resetBuild('trigger'))).toEqual(ok)
        const switchToV2: Build = () => ({
            ok: true,
            label: { kind: 'obj', list: 'trigger', action: 'replace', name: 'v2' },
            drafts: modeTemplate('v2').map((entry, index): ObjDraft => ({ op: 'objInsert', list: 'trigger', index, entry })),
            coalesceKey: null,
        })
        expect(service.objEdit(M1, switchToV2)).toEqual(ok)
        expect(module().trigger).toEqual(modeTemplate('v2'))
        expect(service.undo(M1)).toEqual(ok)
        expect(Object.hasOwn(module(), 'trigger')).toBe(true)
        expect(module().trigger).toEqual([])
        expect(service.undo(M1)).toEqual(ok)
        expect(bytes(module())).toBe(before)
    })
})

describe('RB7: a revert and the restore line compose the replace with later edits on the same list', () => {
    const switchToV2: Build = () => ({
        ok: true,
        label: { kind: 'obj', list: 'trigger', action: 'replace', name: 'v2' },
        drafts: modeTemplate('v2').map((entry, index): ObjDraft => ({ op: 'objInsert', list: 'trigger', index, entry })),
        coalesceKey: null,
    })
    const anchorStep: Build = () => ({ ok: true, label: { kind: 'obj', list: 'regex', action: 'add', name: null }, drafts: [{ op: 'objInsert', list: 'regex', index: 0, entry: { comment: 'r', in: '', out: '', type: 'editinput' } }], coalesceKey: null })

    test.each([
        ['character', A, () => character()],
        ['module', M1, () => module()],
    ] as const)('%s: revert to the visit start restores the exact bytes', async (_name, owner, read) => {
        const fixture = producerFixture()
        // The anchor step edits a regex list the holder has as an array.
        fixture.character.customscript = []
        fixture.module.regex = []
        const { service } = await start({ fixture })
        const start0 = bytes(read())
        expect(service.objEdit(owner, anchorStep)).toEqual(ok)
        const anchor = service.view(owner).done[0].id
        const afterAnchor = bytes(read())
        expect(service.objEdit(owner, resetBuild('trigger'))).toEqual(ok)
        expect(service.objEdit(owner, switchToV2)).toEqual(ok)
        expect(service.revertTo(owner, anchor)).toEqual(ok)
        expect(bytes(read())).toBe(afterAnchor)
        expect(start0).not.toBe(afterAnchor)
    })

    test('the restore line of the trigger list returns the visit-start value', async () => {
        const { service } = await start()
        const before = bytes(character())
        expect(service.objEdit(A, resetBuild('trigger'))).toEqual(ok)
        expect(service.objEdit(A, switchToV2)).toEqual(ok)
        expect(service.restore(A, new Set(), { lines: ['trigger'] }).ok).toBe(true)
        expect(bytes(character())).toBe(before)
    })
})

describe('the module writer applies a replace in write order', () => {
    const extras = { folder: { kind: 'keep' as const }, retained: null }
    type LiveModule = Parameters<typeof buildWrittenModule>[0]
    const entry = { comment: 'r', in: '', out: '', type: 'editinput' }

    test('a replace followed by an insert on the same list ends with the inserted row; the live module is untouched', () => {
        const live = { id: 'M1', name: 'M', regex: { stored: 1 } } as unknown as LiveModule
        const next = buildWrittenModule(live, [{ op: 'objListSet', list: 'regex', value: [] }, { op: 'objInsert', list: 'regex', index: 0, entry }], extras)
        expect((next as unknown as Row).regex).toEqual([entry])
        expect((live as unknown as Row).regex).toEqual({ stored: 1 })
    })

    test('an insert followed by a replace back to the stored value ends with that value', () => {
        const live = { id: 'M1', name: 'M', regex: [] } as unknown as LiveModule
        const next = buildWrittenModule(live, [{ op: 'objInsert', list: 'regex', index: 0, entry }, { op: 'objListSet', list: 'regex', value: { stored: 1 } }], extras)
        expect((next as unknown as Row).regex).toEqual({ stored: 1 })
    })
})

describe('RA0 compatibility: existing obj ops are unchanged by the widened family', () => {
    test('an insert and a remove on an array list still round trip through undo and redo', async () => {
        const fixture = producerFixture()
        fixture.character.globalLore = rows(2)
        const { service } = await start({ fixture })
        const before = bytes(character().globalLore)
        const edit = textEdit(0, 'content', 'changed')
        expect(service.objEdit(A, edit)).toEqual(ok)
        expect((character().globalLore as Row[])[0].content).toBe('changed')
        expect(service.undo(A)).toEqual(ok)
        expect(bytes(character().globalLore)).toBe(before)
        expect(service.redo(A)).toEqual(ok)
        expect((character().globalLore as Row[])[0].content).toBe('changed')
    })
})

// ---------------------------------------------------------------- the emptying-landing gate

// A text of `length` characters: the recorded step is a little larger than the text.
const text = (length: number): string => 'x'.repeat(length)

describe('RB10: the keep check', () => {
    const CAP = 6000
    const OWNER_CAP = Math.floor(CAP / 2)

    function withValue(length: number): Fixture {
        const fixture = producerFixture()
        fixture.character.triggerscript = { big: text(length) }
        return fixture
    }

    test('row 1: a step between the owner cap and the store cap is refused, with nothing changed (the owner share is used)', async () => {
        const { service, store, clock } = await start({ fixture: withValue(1000), cap: CAP })
        const live = character().triggerscript
        const wholeBefore = bytes(character())
        const marks = h.marks
        const view = service.view(A)
        const doneBefore = view.done.length
        const savesBefore = store.counts.save
        const result = service.objEdit(A, resetBuild('trigger'))
        expect(result).toEqual({ ok: false, reason: 'precondition', obj: { list: 'trigger', kind: 'tooLarge' } })
        expect(character().triggerscript).toBe(live)
        expect(bytes(character())).toBe(wholeBefore)
        expect(h.marks).toBe(marks)
        expect(service.view(A).done).toHaveLength(doneBefore)
        expect(clock.pendingTimers()).toBe(0)
        await clock.advance(SAVE_MAX_WAIT_MS)
        expect(store.counts.save).toBe(savesBefore)
    })

    test('row 2: just under the cap lands', async () => {
        const { service } = await start({ fixture: withValue(500), cap: CAP })
        expect(service.objEdit(A, resetBuild('trigger'))).toEqual(ok)
        expect(character().triggerscript).toEqual([])
    })

    test('row 3: deleted items count against the share', async () => {
        const fixture = withValue(500)
        fixture.character.globalLore = [{ ...rows(1)[0], content: text(300) }, { ...rows(2)[1], content: text(300) }]
        const { service } = await start({ fixture, cap: CAP })
        const remove: Build = (id) => ({
            ok: true,
            label: { kind: 'obj', list: 'lore', action: 'delete', name: null, count: 2 },
            drafts: [1, 0].map((index) => ({ op: 'objRemove' as const, list: 'lore' as const, index, deletedId: id })),
            coalesceKey: null,
        })
        expect(service.objEdit(A, remove)).toEqual(ok)
        expect(service.view(A).deleted).toHaveLength(1)
        expect(service.objEdit(A, resetBuild('trigger'))).toEqual({ ok: false, reason: 'precondition', obj: { list: 'trigger', kind: 'tooLarge' } })
        expect(character().triggerscript).toEqual({ big: text(500) })
    })

    test('row 8: a lore list that is too large names its own list in the refusal', async () => {
        const fixture = producerFixture()
        fixture.character.globalLore = { big: text(1000) }
        const { service } = await start({ fixture, cap: CAP })
        expect(service.objEdit(A, resetBuild('lore'))).toEqual({ ok: false, reason: 'precondition', obj: { list: 'lore', kind: 'tooLarge' } })
    })

    // The redo and the undo-of-a-landed-step rows need a record this service cannot build alone: a second service with
    // a larger cap writes it to the shared store, and the service under test loads it.
    async function seeded(build: (first: World) => void | Promise<void>, fixture: Fixture, cap: number): Promise<World> {
        const shared = new Map<string, string>()
        const first = await start({ fixture, shared, cap: 400_000 })
        await build(first)
        await first.clock.advance(SAVE_MAX_WAIT_MS)
        await first.clock.advance(SAVE_MAX_WAIT_MS)
        expect(storedRecord(shared, A as Parameters<typeof storedRecord>[1])).not.toBeNull()
        return start({ fixture: { character: JSON.parse(bytes(character())), module: JSON.parse(bytes(module())) }, shared, cap })
    }

    const removeBig: Build = (id) => ({
        ok: true,
        label: { kind: 'obj', list: 'lore', action: 'delete', name: null, count: 1 },
        drafts: [{ op: 'objRemove', list: 'lore', index: 0, deletedId: id }],
        coalesceKey: null,
    })

    test('row 4: a redo whose step would no longer be kept is refused', async () => {
        const fixture = withValue(500)
        fixture.character.globalLore = [{ ...rows(1)[0], content: text(300) }]
        const second = await seeded(({ service }) => {
            expect(service.objEdit(A, removeBig)).toEqual(ok)
            expect(service.objEdit(A, resetBuild('trigger'))).toEqual(ok)
            expect(service.undo(A)).toEqual(ok)
        }, fixture, CAP)
        expect(second.service.redo(A)).toEqual({ ok: false, reason: 'precondition', obj: { list: 'trigger', kind: 'tooLarge' } })
        expect(character().triggerscript).toEqual({ big: text(500) })
    })

    test('row 7: the undo of the Reset lands where the Reset step no longer fits next to the deleted item (seeded record)', async () => {
        const fixture = withValue(500)
        fixture.character.globalLore = [{ ...rows(1)[0], content: text(300) }]
        const second = await seeded(({ service }) => {
            expect(service.objEdit(A, removeBig)).toEqual(ok)
            expect(service.objEdit(A, resetBuild('trigger'))).toEqual(ok)
        }, fixture, CAP)
        expect(second.service.undo(A)).toEqual(ok)
        expect(character().triggerscript).toEqual({ big: text(500) })
    })

    test('row 5: done = [Reset, Revert], two steps exceed the share: the undo of the revert lands', async () => {
        const fixture = withValue(1000)
        fixture.character.globalLore = rows(1)
        const { service } = await start({ fixture, cap: 8000 })
        const anchor: Build = textEdit(0, 'comment', 'anchor', null)
        expect(service.objEdit(A, anchor)).toEqual(ok)
        const anchorId = service.view(A).done[0].id
        expect(service.objEdit(A, resetBuild('trigger'))).toEqual(ok)
        expect(service.revertTo(A, anchorId)).toEqual(ok)
        expect(character().triggerscript).toEqual({ big: text(1000) })
        expect(service.undo(A)).toEqual(ok)
        expect(character().triggerscript).toEqual([])
    })

    test('row 6: an undo of a revert that re-empties is refused when the revert step does not fit', async () => {
        const fixture = withValue(300)
        fixture.character.globalLore = rows(1)
        const { service } = await start({ fixture, cap: 6000 })
        const anchor: Build = textEdit(0, 'comment', 'anchor', null)
        expect(service.objEdit(A, anchor)).toEqual(ok)
        const anchorId = service.view(A).done[0].id
        expect(service.objEdit(A, resetBuild('trigger'))).toEqual(ok)
        expect(service.objEdit(A, textEdit(0, 'content', text(600), null))).toEqual(ok)
        expect(service.revertTo(A, anchorId)).toEqual(ok)
        const whole = bytes(character())
        const result = service.undo(A)
        expect(result).toEqual({ ok: false, reason: 'precondition', obj: { list: 'trigger', kind: 'tooLarge' } })
        expect(bytes(character())).toBe(whole)
    })
})

describe('RB10 row 9: where History stores nothing, an emptying landing is refused before the write', () => {
    test('memoryOnly noLocks', async () => {
        const claim = createClaimDouble()
        claim.unsupported = true
        const { service } = await start({ claim, tauri: false })
        const whole = bytes(character())
        expect(service.view(A).phase).toBe('memoryOnly')
        expect(service.objEdit(A, resetBuild('trigger'))).toEqual({ ok: false, reason: 'asset-no-undo' })
        expect(bytes(character())).toBe(whole)
    })

    test('memoryOnly otherTab: character and module texts', async () => {
        const claim = createClaimDouble()
        claim.forced = 'held'
        const { service } = await start({ claim })
        const whole = bytes(character())
        const wholeModule = bytes(module())
        expect(service.objEdit(A, resetBuild('trigger'))).toEqual({ ok: false, reason: 'asset-other-tab-character' })
        expect(service.objEdit(M1, resetBuild('trigger'))).toEqual({ ok: false, reason: 'asset-other-tab-module' })
        expect(bytes(character())).toBe(whole)
        expect(bytes(module())).toBe(wholeModule)
    })

    test('ready with an unwritable store', async () => {
        const { service, store, clock } = await start()
        store.forcedSave = { kind: 'unwritable' }
        const outside: Build = textEdit(0, 'content', 'q')
        fixtureLore()
        expect(service.objEdit(A, outside)).toEqual(ok)
        await clock.advance(SAVE_MAX_WAIT_MS)
        expect(service.view(A).phase).toBe('ready')
        expect(service.objEdit(A, resetBuild('trigger'))).toEqual({ ok: false, reason: 'asset-no-undo' })
    })

    // The lore of the producer fixture is a non-list; this row needs an editable array.
    function fixtureLore(): void {
        character().globalLore = rows(1)
    }
})

describe('RB10 row 10: an emptying landing saves at once, any other edit waits for the debounce', () => {
    test('the emptying write reaches the store before the debounce elapses', async () => {
        const { service, store } = await start()
        const before = store.counts.save
        expect(service.objEdit(A, resetBuild('trigger'))).toEqual(ok)
        await drainMicrotasks()
        expect(store.counts.save).toBe(before + 1)
    })

    test('a non-emptying obj edit does not', async () => {
        const fixture = producerFixture()
        fixture.character.globalLore = rows(1)
        const { service, store, clock } = await start({ fixture })
        const before = store.counts.save
        expect(service.objEdit(A, textEdit(0, 'content', 'q', null))).toEqual(ok)
        await drainMicrotasks()
        expect(store.counts.save).toBe(before)
        await clock.advance(SAVE_DEBOUNCE_MS)
        expect(store.counts.save).toBe(before + 1)
    })
})

describe('RB12: the default cap is the store cap', () => {
    // A reset step of a {big: text} value costs about 1120 + 2 * length counted bytes.
    const LIMIT = Math.floor((OWNER_CAP_BYTES - 1120) / 2)
    test('with no injected cap, a step a few bytes over the owner share is refused and one under it lands', async () => {
        const fixture = producerFixture()
        fixture.character.triggerscript = { big: text(LIMIT + 200) }
        const refused = await start({ fixture })
        
        expect(refused.service.objEdit(A, resetBuild('trigger'))).toEqual({ ok: false, reason: 'precondition', obj: { list: 'trigger', kind: 'tooLarge' } })
        const small = producerFixture()
        small.character.triggerscript = { big: text(LIMIT - 200) }
        const landed = await start({ fixture: small })
        expect(landed.service.objEdit(A, resetBuild('trigger'))).toEqual(ok)
        expect(CAP_BYTES).toBe(OWNER_CAP_BYTES * 2)
    })
})
