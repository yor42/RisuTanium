// @vitest-environment jsdom
/**
 * Undo on an applied settings, persona or preset card: the old values the card keeps on itself in the chat, the room they need,
 * the live state compared each time, and the writes of the Undo. Cards are stored by the run's own sink from the real tools,
 * travel the store2 codec, and presets write through the real owner history service over a `$state` database.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ marks: 0 }))

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
vi.mock('src/ts/globalApi.svelte', () => {
    const known: Record<string, unknown> = { getSaveMarkCount: () => h.marks, requestSaveNow: () => {} }
    return new Proxy(known, { get: (target, key) => (typeof key === 'string' && key !== 'then' ? (target[key] ?? (() => undefined)) : undefined), has: () => true })
})
vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({ vaultKnownPlaintexts: () => [] }))
vi.mock('src/ts/alert', () => ({ alertSelect: vi.fn() }))
vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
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

import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { DBState } from 'src/ts/stores.svelte'
import { setDatabase } from 'src/ts/storage/database.svelte'
import { getModelList } from 'src/ts/model/modellist'
import { editPersona } from 'src/ts/personaList'
import { setModuleGlobal } from 'src/ts/process/moduleListOps'
import { assembled, dbWith } from 'src/ts/storage/tests/store2/conversationFixtures'
import { roundTrip } from 'src/ts/storage/tests/store2/codecFixtures'
import { canonicalJson } from 'src/ts/storage/store2/format/canonicalJson'
import { conversationBytes, getSavedConversation, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { irisCardReserve, irisCardsMember, readIrisCardShapes, type DecidedIrisItem, type IrisCardDraft } from 'src/ts/process/utility/conversations/irisCards'
import { irisCardNotes, irisCardOutcomeText } from 'src/ts/process/utility/conversations/irisCardNote'
import { HARD_TURN_BYTES, turnBytes, type Conversation } from 'src/ts/process/utility/conversations/conversationModel'
import { createOwnerHistoryService, type OwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import { presetOwnerKey } from 'src/ts/studio/edit/presetTarget'
import { clearOpenPresetId, publishOpenPresetId, resetOpenPresetFormForTests, withdrawOpenPresetId } from 'src/ts/studio/edit/openPresetForm.svelte'
import { createFakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { resetStudioScreenForTests } from 'src/ts/studio/studioScreen.svelte'
import { abortAllUtilityRuns, startUtilityRun } from 'src/ts/process/utility/utilityRuns.svelte'
import { applyHybridCard, autoApplyTurnCards, undoHybridCard, type HybridCardDeps } from '../irisCardApply'
import { createIrisCardSink } from '../irisCardSink'
import { evictIrisCards, readIrisCard } from '../irisCardLive'
import { applyOwnedCard, type OwnedApplyContext, type OwnedOps } from '../irisOwnedApply'
import { callOwnedTool } from '../irisOwnedTools'
import { undoStateOf } from '../irisUndoState'
import { irisUndoSignal } from '../irisUndoSignal.svelte'
import { undoUpperBound, type IrisUndoRecord } from '../irisUndoRecord'

type Row = Record<string, unknown>
const SETTINGS = 'iris-propose-settings-edit'
const PERSONA = 'iris-propose-persona-edit'
const PRESET = 'iris-propose-preset-edit'
const REGEX = 'iris-propose-preset-regex-edit'
const TEMPLATE = 'iris-propose-preset-template-edit'
const KIB = 1024

const db = (): Row => DBState.db as unknown as Row
const slot = (index: number): Row => (DBState.db.botPresets as unknown as Row[])[index]
const personas = (): Row[] => db().personas as Row[]
const plainOf = <T>(value: unknown): T => JSON.parse(JSON.stringify(value)) as T

let ids: string[]
let service: OwnerHistoryService

const script = (comment: string, extra: Row = {}): Row => ({ comment, in: `${comment}+`, out: 'o', type: 'editinput', ableFlag: false, ...extra })
const entry = (text: string, extra: Row = {}): Row => ({ type: 'plain', type2: 'normal', text, role: 'system', name: `n-${text}`, ...extra })
const baseTemplate = (): Row[] => [entry('one'), { type: 'persona', innerFormat: 'x', role2: 'system' }, entry('three')]

function build(): OwnerHistoryService {
    return createOwnerHistoryService({
        store: createMemoryStudioStore({ pageSession: 'p1' }),
        claim: createClaimDouble(),
        clock: createFakeClock(1000),
        pageSession: 'p1',
        getVisitId: () => 'v1',
        getMarkCount: () => h.marks,
        registerLeaveFlush: () => () => {},
        openModuleId: () => null,
    })
}

async function draftOf(tool: string, args: Record<string, unknown>): Promise<IrisCardDraft> {
    const sink = createIrisCardSink({ limit: 9, storedPending: 0, turnBytesLimit: 262144, signal: new AbortController().signal, allowed: () => true })
    const out = await callOwnedTool(tool, args, { sink: sink.sink })
    if (sink.items().length !== 1) throw new Error(`not stored: ${out.map((part) => (part.type === 'text' ? part.text : '')).join('')}`)
    return sink.items()[0]
}

/** Stores one finished turn holding `drafts` as conversation `id`, through the store2 codec. */
function seed(id: string, drafts: IrisCardDraft[], userText = 'suggest'): void {
    const made = {
        id,
        record: { mode: 'utility', workspaceId: null, preset: null, title: id, createdAt: 1, updatedAt: 2 },
        turns: [{ id: 'u1', role: 'user', content: userText, at: 1 }, { id: 'a1', role: 'assistant', content: 'proposed', at: 2, state: 'done', irisCards: irisCardsMember(drafts) }],
    }
    const held = plainOf<{ id: string }[]>(db().utilityConversations ?? []).filter((other) => other.id !== id)
    db().utilityConversations = assembled(roundTrip(dbWith([...held, made])).first) as unknown as Conversation[]
}

/** The page closes and opens again: the database travels as JSON, the chats through the codec, and nothing in memory stays. */
function restart(): void {
    const chats = plainOf<never[]>(db().utilityConversations)
    const rest = plainOf<Row>(DBState.db)
    DBState.db = { ...rest, utilityConversations: assembled(roundTrip(dbWith(chats)).first) } as unknown as typeof DBState.db
    resetConversationWriter()
    service = build()
    evictIrisCards('c1')
    evictIrisCards('c2')
    evictIrisCards('c3')
}

const ops: OwnedOps = { setModuleGlobal, editPersona: editPersona as OwnedOps['editPersona'], refreshLook: () => {} }
const deps = (extra: Partial<HybridCardDeps> = {}): HybridCardDeps => ({ requestSave: () => {}, now: () => 4242, loadService: async () => service, owned: { load: async () => ops }, ...extra })

const apply = (id = 'c1', n = 1, extra: Partial<HybridCardDeps> = {}) => applyHybridCard(id, 'a1', n, deps(extra))
const undo = (id = 'c1', n = 1, extra: Partial<HybridCardDeps> = {}) => undoHybridCard(id, 'a1', n, deps(extra))

function itemOf(id = 'c1', n = 1): DecidedIrisItem {
    const read = readIrisCardShapes(getSavedConversation(id)!.turns.find((turn) => turn.id === 'a1')!)
    const found = read.kind === 'items' ? read.items.find((item) => item.n === n) : undefined
    if (found === undefined || found.kind !== 'decided') throw new Error('not decided')
    return found.item
}
const recordOf = (id = 'c1', n = 1): IrisUndoRecord => plainOf<IrisUndoRecord>(itemOf(id, n).undo)
const stateOf = (id = 'c1', n = 1) => undoStateOf(itemOf(id, n))
const assistantTurn = (id = 'c1') => getSavedConversation(id)!.turns.find((turn) => turn.id === 'a1')!

async function proposalOf(id = 'c1') {
    const read = await readIrisCard(id, 'a1', 1)
    if (read.kind !== 'live-owned') throw new Error(`read ${read.kind}`)
    return read.proposal
}

const context = (over: Partial<OwnedApplyContext> = {}): OwnedApplyContext => ({ isLive: () => true, decide: () => true, load: async () => ops, loadService: async () => service, ...over })

beforeEach(() => {
    h.marks = 0
    resetConversationWriter()
    resetOpenPresetFormForTests()
    resetStudioScreenForTests()
    ids = seedPresetDb([presetNamed('A'), presetNamed('B')], 0)
    Object.assign(db(), {
        utilityConversations: [], aiModel: 'gpt35', temperature: 80, maxResponse: 300, swipe: true, modules: [{ id: 'M', name: 'Mod', description: '' }], enabledModules: [],
        personas: [
            { id: 'p1', name: 'Ann', personaPrompt: 'tall', note: 'n1', icon: 'i1' },
            { id: 'p2', name: 'Bob', personaPrompt: 'short', note: 'n2', icon: 'i2' },
        ],
        selectedPersona: 0, username: 'Ann', personaPrompt: 'tall', userNote: 'n1', userIcon: 'i1',
    })
    slot(0).temperature = 77
    slot(1).temperature = 55
    slot(1).regex = [script('one'), script('two', { type: 'editoutput' }), script('three')]
    slot(1).promptTemplate = baseTemplate()
    service = build()
    evictIrisCards('c1')
})

afterEach(() => {
    abortAllUtilityRuns()
    evictIrisCards('c1')
    evictIrisCards('c2')
    evictIrisCards('c3')
    resetOpenPresetFormForTests()
    resetStudioScreenForTests()
})

describe('Undo after a restart', () => {
    test('a persona card puts the old text back in the entry and the mirror, raises the signal and writes no chat', async () => {
        seed('c1', [await draftOf(PERSONA, { persona: 'p1', description: 'brand new', note: 'other' })])
        expect(await apply()).toMatchObject({ kind: 'decided', decision: 'applied' })
        restart()
        expect(stateOf()).toBe('offered')
        const chat = canonicalJson(plainOf(db().utilityConversations))
        const before = irisUndoSignal()
        const saves = vi.fn()
        expect(await undo('c1', 1, { requestSave: saves })).toBe('undone')
        expect(personas()[0]).toMatchObject({ personaPrompt: 'tall', note: 'n1' })
        expect(db().personaPrompt).toBe('tall')
        expect(db().userNote).toBe('n1')
        expect(irisUndoSignal()).toBe(before + 1)
        expect(saves).toHaveBeenCalled()
        expect(canonicalJson(plainOf(db().utilityConversations))).toBe(chat)
        expect(stateOf()).toBe('back')
        expect(await undo()).toBe('changed')
    })

    test('a settings card restores a number, removes a switch that had no value and switches the module back', async () => {
        delete db().sendWithEnter
        seed('c1', [await draftOf(SETTINGS, { temperature: 90, sendWithEnter: true, enableModules: ['M'] })])
        expect(await apply()).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(db().enabledModules).toEqual(['M'])
        restart()
        const looked: string[][] = []
        expect(await undo('c1', 1, { owned: { load: async () => ({ ...ops, refreshLook: (paths) => { looked.push([...paths]) } }) } })).toBe('undone')
        expect(db().temperature).toBe(80)
        expect(Object.hasOwn(db(), 'sendWithEnter')).toBe(false)
        expect(db().enabledModules).toEqual([])
        expect(looked).toEqual([['temperature', 'sendWithEnter']])
    })

    test('preset fields of an active and an inactive preset go back, including one that had no value', async () => {
        delete slot(1).min_p
        seed('c1', [await draftOf(PRESET, { preset: ids[0], temperature: 90, mainPrompt: 'new main' })])
        seed('c2', [await draftOf(PRESET, { preset: ids[1], temperature: 90, min_p: 0.5, name: 'Renamed' })])
        expect(await apply('c1')).toMatchObject({ decision: 'applied' })
        expect(await apply('c2')).toMatchObject({ decision: 'applied' })
        restart()
        expect([stateOf('c1'), stateOf('c2')]).toEqual(['offered', 'offered'])
        expect(await undo('c1')).toBe('undone')
        expect(await undo('c2')).toBe('undone')
        expect(db().temperature).toBe(80)
        expect(db().mainPrompt).toBe('working prompt')
        expect(slot(1).temperature).toBe(55)
        expect(slot(1).name).toBe('B')
        expect(Object.hasOwn(slot(1), 'min_p')).toBe(false)
    })

    const regexCases: [string, Row[]][] = [
        ['add', [{ op: 'add', comment: 'new', in: 'z', out: 'q' }]],
        ['change', [{ op: 'change', index: 1, name: 'two', out: 'B' }]],
        ['delete', [{ op: 'delete', index: 0, name: 'one' }]],
        ['move', [{ op: 'move', index: 2, name: 'three', before: 0 }]],
        ['mixed', [{ op: 'change', index: 0, name: 'one', out: 'B' }, { op: 'delete', index: 2, name: 'three' }, { op: 'add', comment: 'x', in: 'x', out: 'y' }, { op: 'add', comment: 'y', in: 'y', out: 'z' }]],
    ]
    test.each(regexCases)('a regex %s is undone to exactly the old list', async (_label, changes) => {
        const before = plainOf<Row[]>(slot(1).regex)
        seed('c1', [await draftOf(REGEX, { preset: ids[1], changes })])
        expect(await apply()).toMatchObject({ decision: 'applied' })
        expect(plainOf(slot(1).regex)).not.toEqual(before)
        restart()
        expect(await undo()).toBe('undone')
        expect(plainOf(slot(1).regex)).toEqual(before)
    })

    const templateCases: [string, Row[]][] = [
        ['change', [{ op: 'change', index: 2, type: 'plain', text: 'THREE' }]],
        ['move', [{ op: 'move', index: 2, type: 'plain', before: 0 }]],
        ['add and delete', [{ op: 'delete', index: 0, type: 'plain' }, { op: 'add', type: 'plain', text: 'added' }]],
    ]
    test.each(templateCases)('a template %s is undone to exactly the old list', async (_label, changes) => {
        const before = plainOf<Row[]>(slot(1).promptTemplate)
        seed('c1', [await draftOf(TEMPLATE, { preset: ids[1], changes })])
        expect(await apply()).toMatchObject({ decision: 'applied' })
        restart()
        expect(await undo()).toBe('undone')
        expect(plainOf(slot(1).promptTemplate)).toEqual(before)
    })

    test('a template still offers Undo after setDatabase has normalized the database', async () => {
        seed('c1', [await draftOf(TEMPLATE, { preset: ids[1], changes: [{ op: 'change', index: 0, type: 'plain', text: 'ONE' }] })])
        expect(await apply()).toMatchObject({ decision: 'applied' })
        restart()
        setDatabase(plainOf(DBState.db))
        expect(stateOf()).toBe('offered')
        expect(await undo()).toBe('undone')
    })

    test('a card applied by auto-approve keeps the old value and can be undone', async () => {
        seed('c1', [await draftOf(SETTINGS, { temperature: 90 })])
        await autoApplyTurnCards('c1', 'a1', async () => true, deps())
        expect(recordOf()).toMatchObject({ kept: true })
        restart()
        expect(await undo()).toBe('undone')
        expect(db().temperature).toBe(80)
    })
})

describe('the stored record', () => {
    test('holds no frozen object and no object of the proposal', async () => {
        const drafts: [string, Record<string, unknown>][] = [
            [TEMPLATE, { preset: ids[1], changes: [{ op: 'delete', index: 1, type: 'persona' }] }],
            [REGEX, { preset: ids[1], changes: [{ op: 'delete', index: 0, name: 'one' }] }],
        ]
        for (const [tool, args] of drafts) {
            seed('c1', [await draftOf(tool, args)])
            evictIrisCards('c1')
            const proposal = await proposalOf()
            const seen = new Set<unknown>()
            const walk = (value: unknown, visit: (inner: object) => void): void => {
                if (typeof value === 'object' && value !== null) {
                    visit(value)
                    for (const inner of Object.values(value)) walk(inner, visit)
                }
            }
            walk(proposal, (inner) => seen.add(inner))
            let kept: IrisUndoRecord | undefined
            expect(await applyOwnedCard(proposal, context({ hasRoom: () => true, decide: (_decision, record) => { kept = record; return true } }))).toMatchObject({ decision: 'applied' })
            expect(kept).toMatchObject({ kept: true })
            walk(kept, (inner) => {
                expect(Object.isFrozen(inner)).toBe(false)
                expect(seen.has(inner)).toBe(false)
            })
        }
    })

    test('the bound asked before a regex write is no smaller than the record of ten scripts added to an empty list', async () => {
        slot(1).regex = []
        const changes = Array.from({ length: 10 }, (_, k) => ({ op: 'add', comment: `s${k}`, in: `i${k}`, out: 'o' }))
        seed('c1', [await draftOf(REGEX, { preset: ids[1], changes })])
        const proposal = await proposalOf()
        const bound = undoUpperBound(proposal, [])
        expect(await apply()).toMatchObject({ decision: 'applied' })
        const actual = recordOf()
        expect(actual).toMatchObject({ changes: [{ at: 0, drop: 10, rows: [] }] })
        expect(canonicalJson(bound).length).toBeGreaterThanOrEqual(canonicalJson(actual).length)
    })
})

describe('Undo writes only while every value is still the applied one', () => {
    test('one later edit of two changed values leaves both untouched', async () => {
        seed('c1', [await draftOf(SETTINGS, { temperature: 90, maxResponse: 500 })])
        await apply()
        db().maxResponse = 600
        expect(stateOf()).toBe('moved')
        expect(await undo()).toBe('changed')
        expect([db().temperature, db().maxResponse]).toEqual([90, 600])
    })

    test('a deleted persona and a persona id held twice write nothing', async () => {
        seed('c1', [await draftOf(PERSONA, { persona: 'p2', description: 'new' })])
        await apply()
        personas().push({ id: 'p2', name: 'Twin', personaPrompt: 'new', note: '' })
        expect(stateOf()).toBe('moved')
        expect(await undo()).toBe('changed')
        personas().splice(1, 2)
        expect(await undo()).toBe('changed')
        expect(personas().map((held) => held.personaPrompt)).toEqual(['tall'])
    })

    test('two cards on one setting are undone newest first', async () => {
        seed('c1', [await draftOf(SETTINGS, { temperature: 90 })])
        await apply('c1')
        seed('c2', [await draftOf(SETTINGS, { temperature: 100 })])
        await apply('c2')
        expect([stateOf('c1'), stateOf('c2')]).toEqual(['moved', 'offered'])
        expect(await undo('c1')).toBe('changed')
        expect(await undo('c2')).toBe('undone')
        expect(db().temperature).toBe(90)
        expect(stateOf('c1')).toBe('offered')
        expect(await undo('c1')).toBe('undone')
        expect(db().temperature).toBe(80)
    })

    test('two persona cards on one field are undone newest first', async () => {
        seed('c1', [await draftOf(PERSONA, { persona: 'p2', description: 'B' })])
        await apply('c1')
        seed('c2', [await draftOf(PERSONA, { persona: 'p2', description: 'C' })])
        await apply('c2')
        expect([stateOf('c1'), stateOf('c2')]).toEqual(['moved', 'offered'])
        expect(await undo('c2')).toBe('undone')
        expect(await undo('c1')).toBe('undone')
        expect(personas()[1].personaPrompt).toBe('short')
    })

    test('a card offers Undo whenever the live value is exactly what it applied', async () => {
        seed('c1', [await draftOf(SETTINGS, { temperature: 90 })])
        await apply('c1')
        seed('c2', [await draftOf(SETTINGS, { temperature: 100 })])
        await apply('c2')
        seed('c3', [await draftOf(SETTINGS, { temperature: 90 })])
        await apply('c3')
        expect([stateOf('c1'), stateOf('c2'), stateOf('c3')]).toEqual(['offered', 'back', 'offered'])
    })

    test('a persona applied while selected is restored in its own entry only when another is selected', async () => {
        seed('c1', [await draftOf(PERSONA, { persona: 'p1', description: 'new' })])
        await apply()
        Object.assign(db(), { selectedPersona: 1, username: 'Bob', personaPrompt: 'short', userNote: 'n2', userIcon: 'i2' })
        expect(await undo()).toBe('undone')
        expect(personas()[0].personaPrompt).toBe('tall')
        expect(db().personaPrompt).toBe('short')
        expect(personas()[1].personaPrompt).toBe('short')
    })

    test('the user old values come back even when a suggestion could not have named them', async () => {
        db().aiModel = 'pluginmodel:::mine'
        db().temperature = 9999
        const listed = getModelList<false>().find((model) => model.id !== 'gpt35' && !model.id.startsWith('pluginmodel'))!
        seed('c1', [await draftOf(SETTINGS, { aiModel: listed.id, temperature: 90 })])
        expect(await apply()).toMatchObject({ decision: 'applied' })
        expect(await undo()).toBe('undone')
        expect(db().aiModel).toBe('pluginmodel:::mine')
        expect(db().temperature).toBe(9999)
    })

    test('a module that now has an MCP server blocks the whole Undo', async () => {
        db().enabledModules = ['M']
        seed('c1', [await draftOf(SETTINGS, { temperature: 90, disableModules: ['M'] })])
        await apply()
        ;(db().modules as Row[])[0].mcp = { url: 'https://mcp.invalid/a' }
        expect(await undo()).toBe('failed')
        expect(db().enabledModules).toEqual([])
        expect(db().temperature).toBe(90)
    })

    test.each<[string, string, Row]>([
        ['a secret key', SETTINGS, { k: 'value', key: 'openAIKey', had: true, old: 'x' }],
        ['a preset path on a settings card', SETTINGS, { k: 'value', key: 'presetApiType', had: true, old: 'x' }],
        ['a wrong type', SETTINGS, { k: 'value', key: 'temperature', had: true, old: '80' }],
    ])('forged data naming %s offers no Undo and writes nothing', async (_label, _tool, forged) => {
        db().openAIKey = 'k-secret'
        seed('c1', [await draftOf(SETTINGS, { temperature: 90 })])
        await apply()
        const record = recordOf() as { changes: Row[] }
        const chats = plainOf<Row[]>(db().utilityConversations)
        const items = ((chats[0].turns as Row[])[1].irisCards as { items: Row[] }).items
        items[0].undo = { v: 1, kept: true, changes: [{ ...forged, now: record.changes[0].now }] }
        db().utilityConversations = chats as unknown as Conversation[]
        expect(stateOf()).toBeNull()
        expect(await undo()).toBe('ignored')
        expect([db().openAIKey, db().temperature]).toEqual(['k-secret', 90])
    })

    test('a regex record whose rows do not rebuild the old list writes nothing', async () => {
        seed('c1', [await draftOf(REGEX, { preset: ids[1], changes: [{ op: 'change', index: 0, name: 'one', out: 'B' }] })])
        await apply()
        const chats = plainOf<Row[]>(db().utilityConversations)
        const items = ((chats[0].turns as Row[])[1].irisCards as { items: { undo: { changes: { rows: Row[] }[] } }[] }).items
        items[0].undo.changes[0].rows[0].out = 'forged'
        db().utilityConversations = chats as unknown as Conversation[]
        const applied = plainOf(slot(1).regex)
        expect(await undo()).toBe('failed')
        expect(plainOf(slot(1).regex)).toEqual(applied)
    })
})

describe('room for the old value', () => {
    const limits = (over: Row): void => { db().utilityHistoryLimits = { conversationBytes: 0, ...over } }

    async function personaCard(oldText: string, userText?: string): Promise<void> {
        db().personas = [{ id: 'p2', name: 'Bob', personaPrompt: oldText, note: '' }]
        Object.assign(db(), { selectedPersona: 0, username: 'Bob', personaPrompt: oldText, userNote: '' })
        seed('c1', [await draftOf(PERSONA, { persona: 'p2', description: 'new' })], userText)
    }

    test('an old text over the turn limit applies without it and the turn stays within the limit', async () => {
        limits({ turnBytes: 16 * KIB })
        await personaCard('x'.repeat(20 * KIB))
        expect(await apply()).toMatchObject({ decision: 'applied' })
        expect(recordOf()).toEqual({ v: 1, kept: false })
        expect(turnBytes(assistantTurn()) + irisCardReserve(assistantTurn())).toBeLessThanOrEqual(16 * KIB)
        expect(stateOf()).toBe('not-kept')
        expect(await undo()).toBe('ignored')
    })

    test('the room for the old text counts the reserve the card holds back from the turn', async () => {
        const old = 'x'.repeat(20 * KIB)
        limits({ turnBytes: 0 })
        await personaCard(old)
        await apply()
        const size = turnBytes(assistantTurn())
        const reserve = irisCardReserve(assistantTurn())
        expect(reserve).toBeGreaterThan(0)
        for (const [limit, kept] of [[size + reserve, true], [size + reserve - 1, false]] as const) {
            limits({ turnBytes: limit })
            await personaCard(old)
            expect(await apply()).toMatchObject({ decision: 'applied' })
            expect(recordOf()).toMatchObject({ kept })
        }
    })

    test('with the turn limit off an old text near the hard limit is still not kept', async () => {
        limits({ turnBytes: 0 })
        await personaCard('x'.repeat(HARD_TURN_BYTES - 200))
        expect(await apply()).toMatchObject({ decision: 'applied' })
        expect(recordOf()).toEqual({ v: 1, kept: false })
        expect(turnBytes(assistantTurn())).toBeLessThan(HARD_TURN_BYTES)
    })

    test('the chat total is below its limit after the old text is kept, and at the limit it is not kept', async () => {
        const old = 'x'.repeat(100 * KIB)
        limits({ turnBytes: 0 })
        await personaCard(old)
        await apply()
        const size = conversationBytes(getSavedConversation('c1')!)
        for (const [limit, kept] of [[size + 1, true], [size, false]] as const) {
            limits({ turnBytes: 0, conversationBytes: limit })
            await personaCard(old)
            expect(await apply()).toMatchObject({ decision: 'applied' })
            expect((recordOf() as { kept: boolean }).kept).toBe(kept)
            expect(conversationBytes(getSavedConversation('c1')!)).toBeLessThan(limit)
        }
    })

    test.each<[string, string, () => Row]>([
        ['a persona', PERSONA, () => ({ persona: 'p2', description: 'new' })],
        ['a settings', SETTINGS, () => ({ temperature: 90 })],
        ['a preset field', PRESET, () => ({ preset: ids[1], temperature: 90 })],
        ['a regex', REGEX, () => ({ preset: ids[1], changes: [{ op: 'change', index: 0, name: 'one', out: 'B' }] })],
        ['a template', TEMPLATE, () => ({ preset: ids[1], changes: [{ op: 'change', index: 0, type: 'plain', text: 'ONE' }] })],
    ])('requireUndo changes nothing for %s card without room, and applies it with room', async (_label, tool, args) => {
        limits({ conversationBytes: 64 * KIB })
        seed('c1', [await draftOf(tool, args())], 'x'.repeat(70 * KIB))
        const before = canonicalJson(plainOf(DBState.db))
        expect(await apply('c1', 1, { requireUndo: true })).toEqual({ kind: 'no-undo-room' })
        expect(canonicalJson(plainOf(DBState.db))).toBe(before)
        limits({ conversationBytes: 0 })
        expect(await apply('c1', 1, { requireUndo: true })).toMatchObject({ decision: 'applied' })
        expect(recordOf()).toMatchObject({ kept: true })
    })

    test('a stale card with requireUndo is decided stale', async () => {
        seed('c1', [await draftOf(SETTINGS, { temperature: 90 })])
        const proposal = await proposalOf()
        db().temperature = 12
        const decisions: string[] = []
        expect(await applyOwnedCard(proposal, context({ requireUndo: true, hasRoom: () => false, decide: (decision) => { decisions.push(decision); return true } }))).toMatchObject({ decision: 'stale' })
        expect(decisions).toEqual(['stale'])
    })
})

describe('the model is told', () => {
    test('an undone card says changed back, and no note holds the old text', async () => {
        db().personas = [{ id: 'p2', name: 'Bob', personaPrompt: 'secret old words', note: '' }]
        Object.assign(db(), { username: 'Bob', personaPrompt: 'secret old words', userNote: '' })
        seed('c1', [await draftOf(PERSONA, { persona: 'p2', description: 'new' })])
        await apply()
        const sources = { conversationId: 'c1', priorIds: ['u1', 'a1'], through: null }
        const values = { name: 'Bob', fields: language.description }
        expect(irisCardNotes(sources).byTurn.get('a1')).toBe(`[Note] ${fillLang(language.iris.noteApplied, values)}`)
        await undo()
        expect(irisCardNotes(sources).byTurn.get('a1')).toBe(`[Note] ${fillLang(language.iris.noteChangedBack, values)}`)
        expect(irisCardOutcomeText(itemOf())).not.toContain('secret old words')
        expect(JSON.stringify([...irisCardNotes(sources).byTurn])).not.toContain('secret old words')
    })
})

describe('mixing with Studio', () => {
    async function presetCard(): Promise<void> {
        seed('c1', [await draftOf(PRESET, { preset: ids[1], temperature: 90 })])
        await apply()
    }

    test('a Studio Undo after the card Undo puts the applied value back', async () => {
        await presetCard()
        expect(await undo()).toBe('undone')
        expect(service.undo(presetOwnerKey(ids[1]))).toMatchObject({ ok: true })
        expect(slot(1).temperature).toBe(90)
        expect(stateOf()).toBe('offered')
    })

    test('after a Studio Undo the card reads back and writes nothing', async () => {
        await presetCard()
        expect(service.undo(presetOwnerKey(ids[1]))).toMatchObject({ ok: true })
        expect(stateOf()).toBe('back')
        expect(await undo()).toBe('changed')
        expect(slot(1).temperature).toBe(55)
    })

    test('an edit of another field in between survives the card Undo', async () => {
        await presetCard()
        expect(service.editField(presetOwnerKey(ids[1]), 'presetName', 'Mine', { coalesceKey: null })).toMatchObject({ ok: true })
        expect(await undo()).toBe('undone')
        expect([slot(1).temperature, slot(1).name]).toEqual([55, 'Mine'])
    })

    test('a refusal at the second field keeps every applied value', async () => {
        seed('c1', [await draftOf(PRESET, { preset: ids[1], temperature: 90, mainPrompt: 'new main' })])
        await apply()
        let calls = 0
        const real = service
        service = { ...real, editField: (...given: Parameters<OwnerHistoryService['editField']>) => (++calls === 2 ? { ok: false as const, reason: 'precondition' as const } : real.editField(...given)) }
        expect(await undo()).toBe('failed')
        expect([slot(1).temperature, slot(1).mainPrompt]).toEqual([90, 'new main'])
    })

    test('a gated preset is not written and is undone after the gate lifts', async () => {
        await presetCard()
        const token = publishOpenPresetId(ids[1])
        withdrawOpenPresetId(ids[1])
        expect(await undo()).toBe('failed')
        expect(slot(1).temperature).toBe(90)
        clearOpenPresetId(token)
        await new Promise((done) => setTimeout(done, 5))
        expect(await undo()).toBe('undone')
        expect(slot(1).temperature).toBe(55)
    })
})

describe('where Undo is allowed', () => {
    test('a read-only conversation is ignored and a live run is not', async () => {
        seed('c1', [await draftOf(SETTINGS, { temperature: 90 })])
        await apply()
        const chats = plainOf<Row[]>(db().utilityConversations)
        const mode = (chats[0].record as Row).mode
        ;(chats[0].record as Row).mode = 'future'
        db().utilityConversations = chats as unknown as Conversation[]
        expect(await undo()).toBe('ignored')
        expect(db().temperature).toBe(90)
        ;(chats[0].record as Row).mode = mode
        db().utilityConversations = chats as unknown as Conversation[]
        startUtilityRun('c1')
        expect(await undo()).toBe('undone')
        expect(db().temperature).toBe(80)
    })
})
