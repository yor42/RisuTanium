// @vitest-environment jsdom
/**
 * A card a schedule left as `overtaken` because a later run that waited set the same value: once that newer change is made it
 * is read against the value that is there now, so Apply is still offered and writes the older text. T19 and T20 fail on the
 * base (the card reads `changed` and Apply answers `ignored`); T21 is a guard: every other card still reads `changed`. Drafts
 * are made by the real tools and stored through the store2 frames a restore reads.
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

import { DBState, selIdState } from 'src/ts/stores.svelte'
import type { character } from 'src/ts/storage/database.svelte'
import { assembled, conversation as codecConversation, dbWith, turn as codecTurn } from 'src/ts/storage/tests/store2/conversationFixtures'
import { roundTrip } from 'src/ts/storage/tests/store2/codecFixtures'
import { editPersona } from 'src/ts/personaList'
import { createOwnerHistoryService, type OwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import { createFakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import { resetStudioScreenForTests } from 'src/ts/studio/studioScreen.svelte'
import { studioSwitch } from 'src/ts/studio/studioSwitch.svelte'
import { resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { irisCardsMember, type IrisCardDraft, type IrisLeftReason } from 'src/ts/process/utility/conversations/irisCards'
import type { Conversation } from 'src/ts/process/utility/conversations/conversationModel'
import { applyHybridCard, type HybridCardDeps } from '../irisCardApply'
import { createIrisCardSink } from '../irisCardSink'
import { evictIrisCards, readIrisCard } from '../irisCardLive'
import type { OwnedOps } from '../irisOwnedApply'
import { callOwnedTool } from '../irisOwnedTools'
import { parseProposalArgs, snapshotProposal } from '../irisProposal'

type Row = Record<string, unknown>

const character0 = (): Row => (DBState.db.characters as unknown as Row[])[0]
const persona0 = (): Row => (DBState.db as unknown as { personas: Row[] }).personas[0]
const db = (): Row => DBState.db as unknown as Row

let service: OwnerHistoryService
const ops: OwnedOps = { setModuleGlobal: () => {}, editPersona: editPersona as OwnedOps['editPersona'], refreshLook: () => {} }
const deps = (): HybridCardDeps => ({ loadService: async () => service, requestSave: () => {}, now: () => 4242, owned: { load: async () => ops } })

const sinkOf = () => createIrisCardSink({ limit: 9, storedPending: 0, turnBytesLimit: 262144, signal: new AbortController().signal, allowed: () => true })

function characterDraft(description: string): IrisCardDraft {
    const owner = character0() as unknown as character
    const sink = sinkOf()
    const parsed = parseProposalArgs({ description }, { chaId: owner.chaId, name: owner.name })
    if ('error' in parsed) throw new Error(parsed.error)
    const snapshot = snapshotProposal(owner, parsed.parsed)
    if ('error' in snapshot) throw new Error(snapshot.error)
    expect(sink.sink(snapshot.proposal, { tool: 'iris-propose-character-edit', args: { description } })).toBe(true)
    return sink.items()[0]
}

async function ownedDraft(tool: string, args: Record<string, unknown>): Promise<IrisCardDraft> {
    const sink = sinkOf()
    await callOwnedTool(tool, args, { sink: sink.sink })
    expect(sink.items()).toHaveLength(1)
    return sink.items()[0]
}

/** One assistant turn holding `draft`, left for `left`, written and read back through the store2 frames. */
function seed(draft: IrisCardDraft, left?: IrisLeftReason): void {
    const member = irisCardsMember([draft]) as { v: number, items: Row[] }
    if (left !== undefined) {
        member.items[0].left = left
    }
    const turns = [codecTurn('u1', 'user', 'suggest'), codecTurn('a1', 'assistant', 'proposed', { irisCards: member })]
    const read = assembled(roundTrip(dbWith([codecConversation('c1', turns)])).first)
    ;(DBState.db as unknown as { utilityConversations: unknown }).utilityConversations = read as unknown as Conversation[]
}

const shown = async (): Promise<{ kind: string, text: string }> => {
    const read = await readIrisCard('c1', 'a1', 1)
    return { kind: read.kind, text: read.kind === 'live' || read.kind === 'live-owned' ? JSON.stringify(read.proposal.changes) : '' }
}

type Kind = { name: string, draft: () => Promise<IrisCardDraft>, newer: () => void, older: () => unknown, now: () => unknown }

const KINDS: Kind[] = [
    {
        name: 'a character description',
        draft: async () => characterDraft('older text'),
        newer: () => { character0().desc = 'newer text' },
        older: () => 'older text',
        now: () => character0().desc,
    },
    {
        name: 'a persona description',
        draft: () => ownedDraft('iris-propose-persona-edit', { persona: 'p1', description: 'older text' }),
        newer: () => { persona0().personaPrompt = 'newer text'; db().personaPrompt = 'newer text' },
        older: () => 'older text',
        now: () => persona0().personaPrompt,
    },
    {
        name: 'a setting',
        draft: () => ownedDraft('iris-propose-settings-edit', { temperature: 40 }),
        newer: () => { db().temperature = 55 },
        older: () => 40,
        now: () => db().temperature,
    },
]

beforeEach(() => {
    resetConversationWriter()
    resetStudioScreenForTests()
    DBState.db = {
        characters: [{
            type: 'character', chaId: 'A', name: 'Alice', desc: 'd0', firstMessage: 'f0', systemPrompt: 's0', creatorNotes: '', backgroundHTML: '',
            alternateGreetings: ['g0'], chats: [], chatPage: 0, customscript: [], globalLore: [], triggerscript: [],
        }],
        modules: [], enabledModules: [], utilityConversations: [], temperature: 80,
        personas: [{ id: 'p1', name: 'Ann', personaPrompt: 'tall', note: 'n1', icon: 'i1' }],
        selectedPersona: 0, username: 'Ann', personaPrompt: 'tall', userNote: 'n1', userIcon: 'i1',
    } as unknown as typeof DBState.db
    selIdState.selId = 0
    studioSwitch.enabled = true
    service = createOwnerHistoryService({
        store: createMemoryStudioStore({ pageSession: 'p1' }), claim: createClaimDouble(), clock: createFakeClock(1000), pageSession: 'p1',
        getVisitId: () => '', getMarkCount: () => 0, registerLeaveFlush: () => () => {},
    })
    evictIrisCards('c1')
})

afterEach(() => {
    evictIrisCards('c1')
    resetStudioScreenForTests()
    studioSwitch.enabled = false
})

describe.each(KINDS)('$name', (kind) => {
    test('T19 an overtaken card whose value was changed meanwhile is live with the current value, and Apply puts the older one in', async () => {
        seed(await kind.draft(), 'overtaken')
        kind.newer()

        const read = await shown()
        expect(read.kind).toBe(kind.name === 'a character description' ? 'live' : 'live-owned')
        expect(read.text).toContain(String(kind.now()))
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(kind.now()).toBe(kind.older())
    })

    test('T20 a card shown before the newer change shows the new value after it, and Apply does not settle it stale', async () => {
        const draft = await kind.draft()
        seed(draft, 'overtaken')
        const before = await shown()
        kind.newer()

        const after = await shown()

        expect(after.text).toContain(String(kind.now()))
        expect(after.text).not.toBe(before.text)
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(kind.now()).toBe(kind.older())
    })

    test.each([undefined, 'changed'] as const)('T21 the same change with left %s still reads changed and is not applied', async (left) => {
        seed(await kind.draft(), left)
        kind.newer()
        const newer = kind.now()

        expect((await shown()).kind).toBe('changed')
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toEqual({ kind: 'ignored' })
        expect(kind.now()).toBe(newer)
    })
})
