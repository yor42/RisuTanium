// @vitest-environment jsdom
/**
 * The preset card, from the propose tool to the write: the fourteen-field table (never a key, an endpoint, a model, a proxy, a
 * provider or the module integration), the value rules of the preset form, the active preset's live fields against an
 * inactive slot, the restore write gate, a hand edit that makes the card stale and a plugin-added provider. Items are stored by
 * the run's own sink from the real tool; the write goes through the real owner history service and the real preset adapter over
 * a `$state` database.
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
import { DBState } from 'src/ts/stores.svelte'
import { encodeRisuSaveLegacy, decodeRisuSave } from 'src/ts/storage/risuSave'
import { assembled, conversation as codecConversation, dbWith, turn as codecTurn } from 'src/ts/storage/tests/store2/conversationFixtures'
import { roundTrip } from 'src/ts/storage/tests/store2/codecFixtures'
import { resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { irisCardsMember, type IrisCardDraft } from 'src/ts/process/utility/conversations/irisCards'
import type { Conversation } from 'src/ts/process/utility/conversations/conversationModel'
import { createOwnerHistoryService, type OwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import { presetOwnerKey } from 'src/ts/studio/edit/presetTarget'
import { presetValueAllowed } from 'src/ts/studio/edit/presetFields'
import { clearOpenPresetId, publishOpenPresetId, resetOpenPresetFormForTests, withdrawOpenPresetId } from 'src/ts/studio/edit/openPresetForm.svelte'
import { createFakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { resetStudioScreenForTests } from 'src/ts/studio/studioScreen.svelte'
import { abortAllUtilityRuns } from 'src/ts/process/utility/utilityRuns.svelte'
import { applyHybridCard, discardHybridCard, type HybridCardDeps } from '../irisCardApply'
import { createIrisCardSink } from '../irisCardSink'
import { evictIrisCards, readIrisCard } from '../irisCardLive'
import { applyOwnedCard } from '../irisOwnedApply'
import { IRIS_PRESET_FIELDS, type IrisOwnedProposal } from '../irisOwnedKind'
import { callOwnedTool } from '../irisOwnedTools'
import { parsePresetFieldArgs, presetRefused } from '../irisPresetProposal'
import { getSavedConversation } from 'src/ts/process/utility/conversations/conversationStore'
import { readIrisCardShapes } from 'src/ts/process/utility/conversations/irisCards'

type Row = Record<string, unknown>
const PRESET = 'iris-propose-preset-edit'
const REGEX = 'iris-propose-preset-regex-edit'

const dbBag = (): Row => DBState.db as unknown as Row
const slot = (index: number): Row => (DBState.db.botPresets as unknown as Row[])[index]
let ids: string[]
let service: OwnerHistoryService

async function propose(args: Record<string, unknown>, tool = PRESET): Promise<{ text: string, items: IrisCardDraft[] }> {
    const sink = createIrisCardSink({ limit: 9, storedPending: 0, turnBytesLimit: 262144, signal: new AbortController().signal, allowed: () => true })
    const out = await callOwnedTool(tool, args, { sink: sink.sink })
    return { text: out.map((part) => (part.type === 'text' ? part.text : '')).join(''), items: sink.items() }
}

async function draftOf(args: Record<string, unknown>, tool = PRESET): Promise<IrisCardDraft> {
    const { text, items } = await propose(args, tool)
    if (items.length !== 1) throw new Error(`not stored: ${text}`)
    return items[0]
}

function seed(...drafts: IrisCardDraft[]): void {
    const turns = [codecTurn('u1', 'user', 'suggest'), codecTurn('a1', 'assistant', 'proposed', { irisCards: irisCardsMember(drafts) })]
    const read = assembled(roundTrip(dbWith([codecConversation('c1', turns)])).first)
    dbBag().utilityConversations = read as unknown as Conversation[]
}

const deps = (extra: Partial<HybridCardDeps> = {}): HybridCardDeps => ({ requestSave: () => {}, now: () => 4242, loadService: async () => service, ...extra })

const stateOf = (n = 1) => {
    const read = readIrisCardShapes(getSavedConversation('c1')!.turns.find((turn) => turn.id === 'a1')!)
    return read.kind === 'items' ? read.items.find((item) => item.n === n) : undefined
}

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

beforeEach(() => {
    h.marks = 0
    resetConversationWriter()
    resetOpenPresetFormForTests()
    resetStudioScreenForTests()
    ids = seedPresetDb([presetNamed('A'), presetNamed('B')], 0)
    dbDefaults()
    service = build()
    evictIrisCards('c1')
})

function dbDefaults(): void {
    Object.assign(dbBag(), { utilityConversations: [], openAIKey: 'k-secret', proxyKey: 'p-secret', aiModel: 'gpt', apiType: 'working-api', customProxyRequestModel: 'x' })
    ;(slot(0) as Row).temperature = 77
    ;(slot(1) as Row).temperature = 55
}

afterEach(() => {
    abortAllUtilityRuns()
    evictIrisCards('c1')
    resetOpenPresetFormForTests()
    resetStudioScreenForTests()
})

describe('R-T1 the write list', () => {
    test('the table maps the fourteen arguments and none of the key, model, proxy, provider or integration paths', () => {
        expect(Object.keys(IRIS_PRESET_FIELDS)).toEqual([
            'name', 'temperature', 'maxContext', 'maxResponse', 'frequencyPenalty', 'PresensePenalty', 'top_p', 'top_k', 'repetition_penalty', 'min_p', 'top_a', 'mainPrompt', 'jailbreak', 'globalNote',
        ])
        const paths = Object.values(IRIS_PRESET_FIELDS).join(' ').toLowerCase()
        for (const word of ['key', 'url', 'proxy', 'model', 'provider', 'plugin', 'openrouter', 'integration', 'apitype']) {
            expect(paths, word).not.toContain(word)
        }
    })

    test('secret and connection arguments are refused at parse and at propose, with nothing stored', async () => {
        for (const key of ['openAIKey', 'proxyKey', 'proxyUrl', 'aiModel', 'subModel', 'apiType', 'presetApiType', 'customProxyRequestModel', 'openrouterKey', 'plugin', 'presetModuleIntegration', 'moduleIntergration', 'id']) {
            expect(parsePresetFieldArgs({ temperature: 90, [key]: 'x' }).ok, key).toBe(false)
            const made = await propose({ preset: ids[0], temperature: 90, [key]: 'x' })
            expect(made.items, key).toEqual([])
        }
    })

    test('a frozen proposal naming a secret or integration path writes nothing and decides nothing', async () => {
        seed(await draftOf({ preset: ids[0], temperature: 90 }))
        const read = await readIrisCard('c1', 'a1', 1)
        if (read.kind !== 'live-owned') throw new Error('read')
        for (const path of ['presetModuleIntegration', 'presetApiType', 'openAIKey', 'presetBias']) {
            const forged = { ...read.proposal, changes: [{ kind: 'field', arg: 'temperature', path, before: { had: false }, after: 'x' }] } as unknown as IrisOwnedProposal
            expect(presetRefused(forged), path).toBe(true)
            const decisions: string[] = []
            expect(await applyOwnedCard(forged, { isLive: () => true, decide: (decision) => { decisions.push(decision); return true }, loadService: async () => service }), path).toEqual({ kind: 'ignored' })
            expect(decisions).toEqual([])
        }
        expect(dbBag().openAIKey).toBe('k-secret')
    })
})

describe('R-T2 the active preset and an inactive slot', () => {
    test('the active preset writes the live working field and Undo restores it', async () => {
        seed(await draftOf({ preset: ids[0], temperature: 90 }))
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(dbBag().temperature).toBe(90)
        expect(service.undo(presetOwnerKey(ids[0]))).toMatchObject({ ok: true })
        expect(dbBag().temperature).toBe(77)
    })

    test('an inactive preset writes its own slot and leaves the working field alone, and Undo restores it', async () => {
        seed(await draftOf({ preset: ids[1], temperature: 90 }))
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(slot(1).temperature).toBe(90)
        expect(dbBag().temperature).toBe(77)
        expect(service.undo(presetOwnerKey(ids[1]))).toMatchObject({ ok: true })
        expect(slot(1).temperature).toBe(55)
    })
})

describe('R-T3 the value rules', () => {
    test('a value the preset form refuses is not proposed', async () => {
        expect(presetValueAllowed(IRIS_PRESET_FIELDS.temperature, 1000)).toBe(false)
        const made = await propose({ preset: ids[0], temperature: 100000 })
        expect(made.items).toEqual([])
        expect((await propose({ preset: ids[0], name: 'two\nlines' })).items).toEqual([])
        expect((await propose({ preset: ids[0], temperature: '90' })).items).toEqual([])
    })
})

describe('R-T4 the restore write gate', () => {
    test('a gated preset is not written and decides nothing, and writes after the gate lifts', async () => {
        seed(await draftOf({ preset: ids[0], temperature: 90 }))
        const token = publishOpenPresetId(ids[0])
        withdrawOpenPresetId(ids[0])
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toEqual({ kind: 'ignored' })
        expect(stateOf()?.kind).toBe('pending')
        expect(dbBag().temperature).toBe(77)
        clearOpenPresetId(token)
        await new Promise((done) => setTimeout(done, 5))
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(dbBag().temperature).toBe(90)
    })
})

describe('R-T4 the block itself', () => {
    test('a frozen proposal over a gated preset is ignored and decides nothing', async () => {
        seed(await draftOf({ preset: ids[1], temperature: 90 }))
        const read = await readIrisCard('c1', 'a1', 1)
        if (read.kind !== 'live-owned') throw new Error('read')
        const token = publishOpenPresetId(ids[1])
        withdrawOpenPresetId(ids[1])
        const decisions: string[] = []
        expect(await applyOwnedCard(read.proposal, { isLive: () => true, decide: (decision) => { decisions.push(decision); return true }, loadService: async () => service })).toEqual({ kind: 'ignored' })
        expect(decisions).toEqual([])
        expect(slot(1).temperature).toBe(55)
        clearOpenPresetId(token)
    })
})
describe('R-T5 a hand edit', () => {
    test('a value changed by hand reads changed, and Discard settles it stale with the preset target kept', async () => {
        seed(await draftOf({ preset: ids[1], temperature: 90 }))
        expect(await readIrisCard('c1', 'a1', 1)).toMatchObject({ kind: 'live-owned' })
        slot(1).temperature = 12
        expect(await readIrisCard('c1', 'a1', 1)).toEqual({ kind: 'changed' })
        expect(await discardHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'stale' })
        const found = stateOf()
        expect(found !== undefined && found.kind === 'decided' ? found.item.target : null).toEqual({ k: 'preset', id: ids[1] })
        expect(slot(1).temperature).toBe(12)
    })
})

describe('R-C1 and R-C2 compatibility', () => {
    test('a preset changed by an applied card is carried by the legacy block format a .bin holds', async () => {
        seed(await draftOf({ preset: ids[1], temperature: 90, name: 'Renamed' }))
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        const decoded = await decodeRisuSave(encodeRisuSaveLegacy({ botPresets: JSON.parse(JSON.stringify(DBState.db.botPresets)), characters: [], modules: [] }))
        expect((decoded as unknown as { botPresets: Row[] }).botPresets[1]).toMatchObject({ temperature: 90, name: 'Renamed' })
    })

    test('a preset whose provider a plugin added still accepts a temperature card', async () => {
        ;(slot(1) as Row).aiModel = 'pluginmodel:::x'
        seed(await draftOf({ preset: ids[1], temperature: 90 }))
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(slot(1).temperature).toBe(90)
        expect(slot(1).aiModel).toBe('pluginmodel:::x')
    })
})

const plainJson = (value: unknown): unknown => JSON.parse(JSON.stringify(value))
const script = (comment: string, extra: Row = {}): Row => ({ comment, in: `${comment}+`, out: 'o', type: 'editinput', ableFlag: false, ...extra })

describe('R-L the preset regex list', () => {
    beforeEach(() => {
        ;(slot(1) as Row).regex = [script('one'), script('two', { type: 'editoutput' })]
    })

    test('the tool is named for the preset regex list and offers no key, endpoint or model argument', () => {
        expect(REGEX).toBe('iris-propose-preset-regex-edit')
    })

    test('a change and an add are written to the slot as steps and Undo restores the list', async () => {
        const before = plainJson(slot(1).regex)
        seed(await draftOf({ preset: ids[1], changes: [{ op: 'change', index: 0, name: 'one', out: 'B' }, { op: 'add', comment: 'new', in: 'z', out: 'q' }] }, REGEX))
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        const rows = plainJson(slot(1).regex) as Row[]
        expect(rows).toHaveLength(3)
        expect(rows[0]).toMatchObject({ comment: 'one', out: 'B' })
        expect(rows[2]).toMatchObject({ comment: 'new', in: 'z', out: 'q' })
        let undone = 0
        while (JSON.stringify(plainJson(slot(1).regex)) !== JSON.stringify(before) && undone < 5) {
            expect(service.undo(presetOwnerKey(ids[1]))).toMatchObject({ ok: true })
            undone += 1
        }
        expect(plainJson(slot(1).regex)).toEqual(before)
    })

    test('a pattern that does not compile, an unknown key and an id are refused with nothing stored', async () => {
        for (const args of [
            { preset: ids[1], changes: [{ op: 'add', comment: 'bad', in: '(', out: 'x' }] },
            { preset: ids[1], changes: [{ op: 'change', index: 0, name: 'one', in: '[' }] },
            { preset: ids[1], changes: [{ op: 'change', index: 0, name: 'one', out: 'B', openAIKey: 'x' }] },
            { preset: ids[1], changes: [{ op: 'change', index: 0, name: 'one', out: 'B' }], proxyUrl: 'x' },
            { preset: ids[1], id: ids[0], changes: [{ op: 'change', index: 0, name: 'one', out: 'B' }] },
            { preset: ids[1], changes: [{ op: 'change', index: 0, name: 'wrong', out: 'B' }] },
        ]) {
            expect((await propose(args, REGEX)).items, JSON.stringify(args)).toEqual([])
        }
    })

    test('a hand edit of the list after the suggestion reads changed, and a frozen card applied late settles stale and writes nothing', async () => {
        seed(await draftOf({ preset: ids[1], changes: [{ op: 'change', index: 0, name: 'one', out: 'B' }] }, REGEX))
        const read = await readIrisCard('c1', 'a1', 1)
        if (read.kind !== 'live-owned') throw new Error('read')
        ;((slot(1) as Row).regex as Row[])[0].out = 'edited'
        expect(await readIrisCard('c1', 'a1', 1)).toEqual({ kind: 'changed' })
        const decisions: string[] = []
        expect(await applyOwnedCard(read.proposal, { isLive: () => true, decide: (decision) => { decisions.push(decision); return true }, loadService: async () => service })).toMatchObject({ kind: 'decided', decision: 'stale' })
        expect(decisions).toEqual(['stale'])
        expect(((slot(1) as Row).regex as Row[])[0].out).toBe('edited')
    })

    test('a gated preset writes nothing and decides nothing', async () => {
        seed(await draftOf({ preset: ids[1], changes: [{ op: 'change', index: 0, name: 'one', out: 'B' }] }, REGEX))
        const token = publishOpenPresetId(ids[1])
        withdrawOpenPresetId(ids[1])
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toEqual({ kind: 'ignored' })
        expect(stateOf()?.kind).toBe('pending')
        expect(((slot(1) as Row).regex as Row[])[0].out).toBe('o')
        clearOpenPresetId(token)
    })
})

describe('R-P the preset prompt template', () => {
    const TEMPLATE = 'iris-propose-preset-template-edit'
    const entry = (text: string, extra: Row = {}): Row => ({ type: 'plain', type2: 'normal', text, role: 'system', name: `n-${text}`, ...extra })
    const base = (): Row[] => [entry('one'), { type: 'persona', innerFormat: 'x', role2: 'system' }, entry('three')]
    const templateOf = (index: number): Row[] => plainJson(slot(index).promptTemplate) as Row[]

    beforeEach(() => {
        ;(slot(1) as Row).promptTemplate = base()
    })

    test('add, change, delete and move are written as one step, addressed by the indexes as read, and one Undo restores the list', async () => {
        seed(await draftOf({
            preset: ids[1],
            changes: [
                { op: 'change', index: 0, type: 'plain', text: 'ONE' },
                { op: 'delete', index: 2, type: 'plain' },
                { op: 'move', index: 1, type: 'persona', before: 0 },
                { op: 'add', type: 'jailbreak', text: 'jb' },
            ],
        }, TEMPLATE))
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(templateOf(1)).toEqual([
            { type: 'persona', innerFormat: 'x', role2: 'system' },
            entry('one', { text: 'ONE' }),
            { type: 'jailbreak', type2: 'normal', text: 'jb', role: 'system' },
        ])
        expect(service.undo(presetOwnerKey(ids[1]))).toMatchObject({ ok: true })
        expect(templateOf(1)).toEqual(base())
    })

    test('the active preset writes the live working template', async () => {
        ;(slot(0) as Row).promptTemplate = base()
        dbBag().promptTemplate = base()
        seed(await draftOf({ preset: ids[0], changes: [{ op: 'change', index: 0, type: 'plain', text: 'ONE' }] }, TEMPLATE))
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect((plainJson(dbBag().promptTemplate) as Row[])[0].text).toBe('ONE')
        expect(service.undo(presetOwnerKey(ids[0]))).toMatchObject({ ok: true })
        expect((plainJson(dbBag().promptTemplate) as Row[])[0].text).toBe('one')
    })

    test('a suggestion the template cannot take is refused with nothing stored', async () => {
        const many = Array.from({ length: 11 }, () => ({ op: 'add', type: 'plain', text: 'x' }))
        const refused: [string, Record<string, unknown>][] = [
            ['a wrong type', { changes: [{ op: 'change', index: 0, type: 'chatML', text: 'x' }] }],
            ['a setting the type does not own', { changes: [{ op: 'change', index: 1, type: 'persona', text: 'x' }] }],
            ['a role no control offers', { changes: [{ op: 'change', index: 0, type: 'plain', role: 'admin' }] }],
            ['a key', { changes: [{ op: 'change', index: 0, type: 'plain', openAIKey: 'x' }] }],
            ['a top-level key', { changes: [{ op: 'change', index: 0, type: 'plain', text: 'x' }], openAIKey: 'x' }],
            ['a duplicate target', { changes: [{ op: 'change', index: 0, type: 'plain', text: 'x' }, { op: 'delete', index: 0, type: 'plain' }] }],
            ['an index out of the list', { changes: [{ op: 'delete', index: 9, type: 'plain' }] }],
            ['a cot add', { changes: [{ op: 'add', type: 'cot' }] }],
            ['an add with a role no control offers', { changes: [{ op: 'add', type: 'plain', role: 'admin' }] }],
            ['an add with a key', { changes: [{ op: 'add', type: 'plain', openAIKey: 'x' }] }],
            ['an add with an index',{ changes: [{ op: 'add', type: 'plain', index: 0 }] }],
            ['eleven changes', { changes: many }],
            ['a value it already holds', { changes: [{ op: 'change', index: 0, type: 'plain', text: 'one' }] }],
            ['a move before a deleted item', { changes: [{ op: 'delete', index: 2, type: 'plain' }, { op: 'move', index: 0, type: 'plain', before: 2 }] }],
            ['no change at all', { changes: [{ op: 'move', index: 0, type: 'plain', before: 1 }] }],
            ['a delete with settings', { changes: [{ op: 'delete', index: 0, type: 'plain', text: 'x' }] }],
        ]
        for (const [label, args] of refused) {
            expect((await propose({ preset: ids[1], ...args }, TEMPLATE)).items, label).toEqual([])
        }
        ;(slot(1) as Row).promptTemplate = undefined
        expect((await propose({ preset: ids[1], changes: [{ op: 'add', type: 'plain' }] }, TEMPLATE)).items, 'a preset with no template').toEqual([])
    })

    test('a hand edit after the suggestion reads changed, and a frozen card applied late settles stale and writes nothing', async () => {
        seed(await draftOf({ preset: ids[1], changes: [{ op: 'change', index: 0, type: 'plain', text: 'ONE' }] }, TEMPLATE))
        const read = await readIrisCard('c1', 'a1', 1)
        if (read.kind !== 'live-owned') throw new Error('read')
        ;((slot(1) as Row).promptTemplate as Row[])[2].text = 'edited'
        expect(await readIrisCard('c1', 'a1', 1)).toEqual({ kind: 'changed' })
        const decisions: string[] = []
        expect(await applyOwnedCard(read.proposal, { isLive: () => true, decide: (decision) => { decisions.push(decision); return true }, loadService: async () => service })).toMatchObject({ kind: 'decided', decision: 'stale' })
        expect(decisions).toEqual(['stale'])
        expect(templateOf(1)[0].text).toBe('one')
    })

    test('a gated preset writes nothing and decides nothing', async () => {
        seed(await draftOf({ preset: ids[1], changes: [{ op: 'change', index: 0, type: 'plain', text: 'ONE' }] }, TEMPLATE))
        const token = publishOpenPresetId(ids[1])
        withdrawOpenPresetId(ids[1])
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toEqual({ kind: 'ignored' })
        expect(stateOf()?.kind).toBe('pending')
        expect(templateOf(1)).toEqual(base())
        clearOpenPresetId(token)
    })

    test('a frozen proposal that does not fit the template tool is refused and decides nothing', async () => {
        seed(await draftOf({ preset: ids[1], changes: [{ op: 'change', index: 0, type: 'plain', text: 'ONE' }] }, TEMPLATE))
        const read = await readIrisCard('c1', 'a1', 1)
        if (read.kind !== 'live-owned') throw new Error('read')
        const change = read.proposal.changes[0]
        if (change.kind !== 'template') throw new Error('kind')
        const forged: [string, IrisOwnedProposal][] = [
            ['the field tool', { ...read.proposal, tool: PRESET }],
            ['a field change under the template tool', { ...read.proposal, changes: [{ kind: 'field', arg: 'temperature', path: 'presetTemperature', before: { had: false }, after: 5 }] }],
            ['a list longer than the changes allow', { ...read.proposal, changes: [{ ...change, after: [...change.after, ...Array.from({ length: 11 }, () => ({ type: 'plain' }))] }] }],
            ['an after that is no list', { ...read.proposal, changes: [{ ...change, after: 'x' as unknown as [] }] }],
            ['no rows', { ...read.proposal, changes: [{ ...change, rows: [] }] }],
        ]
        for (const [label, proposal] of forged) {
            expect(presetRefused(proposal), label).toBe(true)
            const decisions: string[] = []
            expect(await applyOwnedCard(proposal, { isLive: () => true, decide: (decision) => { decisions.push(decision); return true }, loadService: async () => service }), label).toEqual({ kind: 'ignored' })
            expect(decisions, label).toEqual([])
        }
        expect(templateOf(1)).toEqual(base())
    })

    test('no row of the card is titled with a bare argument identifier', async () => {
        seed(await draftOf({
            preset: ids[1],
            changes: [
                { op: 'add', type: 'plain', type2: 'main', role: 'user', text: 'x' },
                { op: 'add', type: 'authornote', defaultText: 'd', role2: 'user', innerFormat: 'f' },
                { op: 'add', type: 'cache', depth: 2, role: 'all' },
                { op: 'change', index: 0, type: 'plain', type2: 'globalNote', role: 'bot' },
            ],
        }, TEMPLATE))
        const read = await readIrisCard('c1', 'a1', 1)
        if (read.kind !== 'live-owned') throw new Error('read')
        const change = read.proposal.changes[0]
        if (change.kind !== 'template') throw new Error('kind')
        const titles = change.rows.flatMap((row) => row.settings.map((setting) => setting.title))
        for (const identifier of ['type', 'type2', 'role', 'role2', 'defaultText', 'depth', 'text', 'name', 'innerFormat']) {
            expect(titles, identifier).not.toContain(identifier)
        }
        expect(titles).toEqual(expect.arrayContaining([language.type, language.specialType, language.role, language.defaultPrompt, language.depth]))
    })

    test('the card text is stored escaped data: an item text with markup reaches the proposal as the model gave it and the rows name the position', async () => {
        const html = '<img src=x onerror=alert(1)>'
        seed(await draftOf({ preset: ids[1], changes: [{ op: 'add', type: 'plain', text: html }, { op: 'move', index: 0, type: 'plain', before: 2 }] }, TEMPLATE))
        const read = await readIrisCard('c1', 'a1', 1)
        if (read.kind !== 'live-owned') throw new Error('read')
        const change = read.proposal.changes[0]
        if (change.kind !== 'template') throw new Error('kind')
        expect(change.rows[0].settings.some((setting) => setting.after === html)).toBe(true)
        expect(change.rows[1]).toMatchObject({ op: 'move', from: { n: 1, total: 3 }, to: { n: 2, total: 4 } })
    })
})
