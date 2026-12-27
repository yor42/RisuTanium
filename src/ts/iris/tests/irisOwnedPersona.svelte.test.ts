// @vitest-environment jsdom
/**
 * The persona card, from the propose tool to the write: only name, description and note, the persona found by its stable id
 * (never by position), the selected persona read from and written to the mirror as well as the entry, the outcome decided
 * before the write, and the proposal's own stale check. Items are stored by the run's own sink from the real tool.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
vi.mock('src/ts/globalApi.svelte', () => {
    const known: Record<string, unknown> = { getSaveMarkCount: () => 0, requestSaveNow: () => {} }
    return new Proxy(known, { get: (target, key) => (typeof key === 'string' && key !== 'then' ? (target[key] ?? (() => undefined)) : undefined), has: () => true })
})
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

import { DBState } from 'src/ts/stores.svelte'
import { language } from 'src/lang'
import { assembled, conversation as codecConversation, dbWith, turn as codecTurn } from 'src/ts/storage/tests/store2/conversationFixtures'
import { roundTrip } from 'src/ts/storage/tests/store2/codecFixtures'
import { encodeRisuSaveLegacy, decodeRisuSave } from 'src/ts/storage/risuSave'
import { editPersona } from 'src/ts/personaList'
import { saveUserPersona } from 'src/ts/persona'
import { getSavedConversation, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { irisCardsMember, readIrisCardShapes, type IrisCardDraft } from 'src/ts/process/utility/conversations/irisCards'
import { irisCardOutcomeText } from 'src/ts/process/utility/conversations/irisCardNote'
import type { Conversation } from 'src/ts/process/utility/conversations/conversationModel'
import { applyHybridCard, discardHybridCard, type HybridCardDeps } from '../irisCardApply'
import { createIrisCardSink } from '../irisCardSink'
import { evictIrisCards, readIrisCard } from '../irisCardLive'
import { applyOwnedCard, type OwnedApplyContext, type OwnedOps } from '../irisOwnedApply'
import { callOwnedTool } from '../irisOwnedTools'
import { parsePersonaArgs, snapshotPersona } from '../irisPersonaProposal'

type Row = Record<string, unknown>
const PERSONA = 'iris-propose-persona-edit'

const db = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const personas = (): Row[] => db().personas as Row[]

function setDb(extra: Row = {}): void {
    DBState.db = {
        characters: [], modules: [], enabledModules: [], utilityConversations: [],
        personas: [
            { id: 'p1', name: 'Ann', personaPrompt: 'tall', note: 'n1', icon: 'i1', largePortrait: true },
            { id: 'p2', name: 'Bob', personaPrompt: 'short', note: 'n2', icon: 'i2' },
        ],
        selectedPersona: 0, username: 'Ann', personaPrompt: 'tall', userNote: 'n1', userIcon: 'i1', ...extra,
    } as unknown as typeof DBState.db
}

async function propose(args: Record<string, unknown>): Promise<{ text: string, items: IrisCardDraft[] }> {
    const sink = createIrisCardSink({ limit: 9, storedPending: 0, turnBytesLimit: 262144, signal: new AbortController().signal, allowed: () => true })
    const out = await callOwnedTool(PERSONA, args, { sink: sink.sink })
    return { text: out.map((part) => (part.type === 'text' ? part.text : '')).join(''), items: sink.items() }
}

async function draftOf(args: Record<string, unknown>): Promise<IrisCardDraft> {
    const { text, items } = await propose(args)
    if (items.length !== 1) throw new Error(`not stored: ${text}`)
    return items[0]
}

function seed(...drafts: IrisCardDraft[]): void {
    const turns = [codecTurn('u1', 'user', 'suggest'), codecTurn('a1', 'assistant', 'proposed', { irisCards: irisCardsMember(drafts) })]
    const read = assembled(roundTrip(dbWith([codecConversation('c1', turns)])).first)
    ;(DBState.db as unknown as { utilityConversations: unknown }).utilityConversations = read as unknown as Conversation[]
}

function seedReadOnly(...drafts: IrisCardDraft[]): void {
    ;(DBState.db as unknown as { utilityConversations: unknown }).utilityConversations = [{
        id: 'c1',
        record: { mode: 'future', workspaceId: null, preset: null, title: 'c1', createdAt: 1, updatedAt: 2 },
        turns: [{ id: 'u1', role: 'user', content: 'suggest', at: 1 }, { id: 'a1', role: 'assistant', content: 'proposed', at: 2, state: 'done', irisCards: irisCardsMember(drafts) }],
    }] as unknown as Conversation[]
}

const stateOf = (n = 1) => {
    const read = readIrisCardShapes(getSavedConversation('c1')!.turns.find((turn) => turn.id === 'a1')!)
    return read.kind === 'items' ? read.items.find((item) => item.n === n) : undefined
}
const decidedOf = (n = 1) => {
    const found = stateOf(n)
    return found !== undefined && found.kind === 'decided' ? { state: found.item.state, outcome: found.item.outcome, target: found.item.target } : null
}

const ops: OwnedOps = { setModuleGlobal: () => {}, editPersona: editPersona as OwnedOps['editPersona'], refreshLook: () => {} }
const deps = (): HybridCardDeps => ({ requestSave: () => {}, now: () => 4242, owned: { load: async () => ops } })

function context(over: Partial<OwnedApplyContext> = {}): OwnedApplyContext & { decisions: string[] } {
    const decisions: string[] = []
    return { decisions, isLive: () => true, decide: (decision) => { decisions.push(decision); return true }, load: async () => ops, ...over }
}

beforeEach(() => {
    resetConversationWriter()
    setDb()
    evictIrisCards('c1')
})

afterEach(() => {
    evictIrisCards('c1')
})

describe('P-T1 what can be named', () => {
    test('icon, largePortrait, embeddedModule and risutaniumPersonaModules are refused; the three text fields are accepted', () => {
        for (const key of ['icon', 'largePortrait', 'embeddedModule', 'risutaniumPersonaModules', 'id']) {
            expect(parsePersonaArgs({ name: 'x', [key]: 'y' }).ok, key).toBe(false)
        }
        expect(parsePersonaArgs({ name: 'x' }).ok).toBe(true)
        expect(parsePersonaArgs({ description: 'x' }).ok).toBe(true)
        expect(parsePersonaArgs({ note: 'x' }).ok).toBe(true)
        expect(parsePersonaArgs({}).ok).toBe(false)
        expect(parsePersonaArgs({ name: '  ' }).ok).toBe(false)
        expect(parsePersonaArgs({ name: 'a\nb' }).ok).toBe(false)
    })

    test('an unknown persona is refused and an id held by two entries is refused', async () => {
        expect((await propose({ persona: 'nobody', description: 'x' })).items).toEqual([])
        setDb({ personas: [{ id: 'p1', name: 'Ann', personaPrompt: 'a', note: '' }, { id: 'p1', name: 'Ann', personaPrompt: 'b', note: '' }] })
        expect((await propose({ persona: 'p1', description: 'x' })).items).toEqual([])
        const direct = snapshotPersona('p1', { entries: [{ arg: 'description', text: 'x' }] })
        expect(direct.ok).toBe(false)
    })

    test('the persona is found by its id or its shown name, and the owner argument is not stored', async () => {
        const byId = await draftOf({ persona: 'p2', description: 'new' })
        expect(byId.target).toEqual({ k: 'persona', id: 'p2' })
        expect(byId.args).toEqual({ description: 'new' })
        const byName = await draftOf({ persona: 'Bob', note: 'new' })
        expect(byName.target).toEqual({ k: 'persona', id: 'p2' })
    })

    test('a change equal to the stored text is refused', async () => {
        expect((await propose({ persona: 'p2', description: 'short' })).items).toEqual([])
    })
})

describe('P-T2 the selected persona lives in the mirror and the entry', () => {
    test('the proposal reads the mirror, and Apply leaves both the entry and the mirror new', async () => {
        db().personaPrompt = 'mirror ahead'
        seed(await draftOf({ persona: 'p1', description: 'brand new' }))
        const read = await readIrisCard('c1', 'a1', 1)
        expect(read.kind === 'live-owned' && read.proposal.changes[0]).toMatchObject({ before: 'mirror ahead', after: 'brand new' })
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(personas()[0].personaPrompt).toBe('brand new')
        expect(db().personaPrompt).toBe('brand new')
        saveUserPersona()
        expect(personas()[0].personaPrompt).toBe('brand new')
        expect(db().personaPrompt).toBe('brand new')
    })

    test('a persona that is not selected is written in its entry only', async () => {
        seed(await draftOf({ persona: 'p2', name: 'Robert', note: 'fresh' }))
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(personas()[1]).toMatchObject({ name: 'Robert', note: 'fresh', icon: 'i2' })
        expect(db().username).toBe('Ann')
    })
})

describe('P-T3 the persona is addressed by id', () => {
    test('a reorder between propose and apply writes the same persona', async () => {
        seed(await draftOf({ persona: 'p2', description: 'moved' }))
        const list = personas()
        ;[list[0], list[1]] = [list[1], list[0]]
        db().selectedPersona = 1
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(list.find((entry) => entry.id === 'p2')!.personaPrompt).toBe('moved')
        expect(list.find((entry) => entry.id === 'p1')!.personaPrompt).toBe('tall')
    })
})

describe('P-T4 a stale card', () => {
    test('a hand edit reads changed; Discard settles it stale and keeps the persona target', async () => {
        seed(await draftOf({ persona: 'p2', description: 'new' }))
        expect((await readIrisCard('c1', 'a1', 1)).kind).toBe('live-owned')
        personas()[1].personaPrompt = 'edited by hand'
        expect(await readIrisCard('c1', 'a1', 1)).toEqual({ kind: 'changed' })
        expect(await discardHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'stale' })
        expect(decidedOf()).toEqual({ state: 'stale', outcome: 'stale', target: { k: 'persona', id: 'p2' } })
        expect(personas()[1].personaPrompt).toBe('edited by hand')
    })

    test('a persona that was deleted reads unusable', async () => {
        seed(await draftOf({ persona: 'p2', description: 'new' }))
        personas().splice(1, 1)
        expect(await readIrisCard('c1', 'a1', 1)).toEqual({ kind: 'unusable' })
    })

    test('a value that changes while Apply waits settles the card stale', async () => {
        seed(await draftOf({ persona: 'p2', description: 'new' }))
        const result = await applyHybridCard('c1', 'a1', 1, { ...deps(), owned: { load: async () => { personas()[1].personaPrompt = 'raced'; return ops } } })
        expect(result).toMatchObject({ kind: 'decided', decision: 'stale' })
        expect(personas()[1].personaPrompt).toBe('raced')
    })

    test('a persona whose id is now held twice is not written and nothing is decided', async () => {
        seed(await draftOf({ persona: 'p2', description: 'new' }))
        const read = await readIrisCard('c1', 'a1', 1)
        if (read.kind !== 'live-owned') throw new Error(read.kind)
        personas().push({ id: 'p2', name: 'Dup', personaPrompt: 'x', note: '' })
        const held = context()
        expect(await applyOwnedCard(read.proposal, held)).toEqual({ kind: 'ignored' })
        expect(held.decisions).toEqual([])
        expect(personas()[1].personaPrompt).toBe('short')
    })
})

describe('P-T5 the outcome is decided before the write', () => {
    test('a read-only record writes nothing', async () => {
        seedReadOnly(await draftOf({ persona: 'p2', description: 'new' }))
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toEqual({ kind: 'ignored' })
        expect(personas()[1].personaPrompt).toBe('short')
    })

    test('the old value is still there when the decision is made', async () => {
        seed(await draftOf({ persona: 'p2', description: 'new' }))
        const read = await readIrisCard('c1', 'a1', 1)
        if (read.kind !== 'live-owned') throw new Error(read.kind)
        let seen = ''
        const held = context({ decide: () => { seen = personas()[1].personaPrompt as string; return true } })
        expect(await applyOwnedCard(read.proposal, held)).toMatchObject({ decision: 'applied' })
        expect(seen).toBe('short')
        expect(personas()[1].personaPrompt).toBe('new')
    })
})

describe('P-C1 the applied persona in the upstream database block', () => {
    test('the entry and the mirror of an applied persona card survive the legacy block format', async () => {
        seed(await draftOf({ persona: 'p1', name: 'Anna', description: 'taller' }))
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        const keep = { personas: db().personas, selectedPersona: db().selectedPersona, username: db().username, personaPrompt: db().personaPrompt }
        const decoded = await decodeRisuSave(encodeRisuSaveLegacy({ ...keep, modules: [], characters: [] }))
        expect(decoded).toMatchObject({ username: 'Anna', personaPrompt: 'taller' })
        expect((decoded as unknown as { personas: Row[] }).personas[0]).toMatchObject({ id: 'p1', name: 'Anna', personaPrompt: 'taller', icon: 'i1', largePortrait: true })
    })
})

describe('N-T1 what the model is told', () => {
    test('the selected persona is named by its mirror name and the fields changed are listed', async () => {
        db().username = 'Mirror Ann'
        seed(await draftOf({ persona: 'p1', description: 'taller' }))
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        const found = stateOf()
        const item = found !== undefined && found.kind === 'decided' ? found.item : null
        expect(item).not.toBeNull()
        const text = irisCardOutcomeText(item!)
        expect(text).toContain('Mirror Ann')
        expect(text).toContain(language.description)
    })
})
