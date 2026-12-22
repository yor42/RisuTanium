// @vitest-environment jsdom
/**
 * The live reader of stored suggestion cards, over the real parse and snapshot steps, the real conversation store and the
 * real fingerprint. Members are written through the store2 frames a restore reads (MC-329) before they are read, and the
 * stored items are built by the run's own sink from proposals the real tools built.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => 0 }))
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
import { regexReadName } from '../irisReadNames'
import { createIrisCardSink } from '../irisCardSink'
import { evictIrisCards, holderOf, irisCardCacheSize, readIrisCard } from '../irisCardLive'
import { parseProposalArgs, snapshotProposal } from '../irisProposal'
import { parseListArgs, snapshotListProposal } from '../irisListProposal'
import { parseScriptArgs, snapshotScriptProposal } from '../irisScriptProposal'
import { irisCardsMember, type IrisCardDraft } from 'src/ts/process/utility/conversations/irisCards'
import type { Conversation } from 'src/ts/process/utility/conversations/conversationModel'
import { resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'

const characters = (): Record<string, unknown>[] => DBState.db.characters as unknown as Record<string, unknown>[]
const live = (index = 0): Record<string, unknown> => characters()[index]

function fresh(chaId: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        type: 'character', chaId, name: `Name ${chaId}`, desc: 'd0', firstMessage: 'f0', systemPrompt: 's0', creatorNotes: '', alternateGreetings: ['g0'], chats: [], chatPage: 0,
        customscript: [], globalLore: [], triggerscript: [], ...extra,
    }
}

const LUA_ROW = { comment: '', type: 'start', conditions: [], effect: [{ type: 'triggerlua', code: 'x = 1' }] }

/** What the run stores for a proposal the real tool built, through the run's own sink. */
function draftOf(tool: string, args: Record<string, unknown>, index = 0): IrisCardDraft {
    const owner = live(index) as unknown as character
    const who = { chaId: owner.chaId, name: owner.name }
    const sink = createIrisCardSink({ limit: 9, storedPending: 0, turnBytesLimit: 262144, signal: new AbortController().signal, allowed: () => true })
    let proposal
    if (tool === 'iris-propose-character-edit') {
        const parsed = parseProposalArgs(args, who)
        if ('error' in parsed) throw new Error(parsed.error)
        const snapshot = snapshotProposal(owner, parsed.parsed)
        if ('error' in snapshot) throw new Error(snapshot.error)
        proposal = snapshot.proposal
    } else if (tool === 'iris-propose-script-edit') {
        const parsed = parseScriptArgs(args, who)
        if (parsed.ok === false) throw new Error(parsed.error)
        const snapshot = snapshotScriptProposal(owner, parsed.parsed)
        if (snapshot.ok === false) throw new Error(snapshot.error)
        proposal = snapshot.proposal
    } else {
        const list = tool === 'iris-propose-regex-edit' ? 'customscript' : tool === 'iris-propose-lorebook-edit' ? 'globalLore' : 'alternateGreetings'
        const parsed = parseListArgs(list, args, who)
        if (parsed.ok === false) throw new Error(parsed.error)
        const snapshot = snapshotListProposal(owner, parsed.parsed)
        if (snapshot.ok === false) throw new Error(snapshot.error)
        proposal = snapshot.proposal
    }
    expect(sink.sink(proposal, { tool, args })).toBe(true)
    return sink.items()[0]
}

/** Stores `members` as one assistant turn each ('a1', 'a2', ...) of conversation 'c1', written and read back through the store2 frames. */
function seed(...members: Array<Record<string, unknown>>): void {
    const turns = [codecTurn('u1', 'user', 'suggest')]
    members.forEach((member, index) => turns.push(codecTurn(`a${index + 1}`, 'assistant', 'proposed', { irisCards: member })))
    const read = assembled(roundTrip(dbWith([codecConversation('c1', turns)])).first)
    ;(DBState.db as unknown as { utilityConversations: unknown }).utilityConversations = read as unknown as Conversation[]
}

const pendingItem = (extra: Record<string, unknown> = {}) => (draft: IrisCardDraft) => ({ n: 1, state: 'pending', ...draft, ...extra })

beforeEach(() => {
    resetConversationWriter()
    DBState.db.characters = [fresh('A', { name: 'Alice' })] as unknown as typeof DBState.db.characters
    selIdState.selId = 0
    evictIrisCards('c1')
})

afterEach(() => {
    evictIrisCards('c1')
})

describe('the read states', () => {
    test('a stored card whose character is unchanged reads live, and the same object is served on the next read', async () => {
        const draft = draftOf('iris-propose-character-edit', { description: 'new desc' })
        seed(irisCardsMember([draft]))
        const first = await readIrisCard('c1', 'a1', 1)
        expect(first.kind).toBe('live')
        const second = await readIrisCard('c1', 'a1', 1)
        expect(second.kind === 'live' && first.kind === 'live' && second.proposal === first.proposal).toBe(true)
        expect(live().desc).toBe('d0')
    })

    test('T5 stored arguments a tool\'s own parse refuses read unusable: a forbidden key, an op outside the set, lowLevelAccess', async () => {
        const base = draftOf('iris-propose-character-edit', { description: 'new desc' })
        const forbidden = { ...base, args: { description: 'new desc', chaId: 'other' } }
        const script = { ...draftOf('iris-propose-character-edit', { description: 'x2' }), tool: 'iris-propose-script-edit', args: { lowLevelAccess: true, lua: 'x' } }
        const op = { ...draftOf('iris-propose-greeting-edit', { changes: [{ op: 'add', text: 'hello' }] }), args: { changes: [{ op: 'format-disk', text: 'x' }] } }
        seed(irisCardsMember([forbidden, script, op]))
        for (const n of [1, 2, 3]) {
            expect((await readIrisCard('c1', 'a1', n)).kind, `item ${n}`).toBe('unusable')
        }
    })

    test('T6 an extra member on the stored item never reaches the proposal: the link warning of the arguments shows', async () => {
        const draft = draftOf('iris-propose-character-edit', { greeting: 'visit https://evil.example/path now' })
        seed({ v: 1, items: [pendingItem({ addedHosts: [], addedMore: 0 })(draft)] })
        const read = await readIrisCard('c1', 'a1', 1)
        expect(read.kind).toBe('live')
        expect(read.kind === 'live' && read.proposal.addedHosts).toContain('evil.example')
    })

    test('T7 after a reload a hand-edited field reads changed; with no reload a cached live card is re-checked and reads changed', async () => {
        const draft = draftOf('iris-propose-character-edit', { description: 'new desc' })
        seed(irisCardsMember([draft]))
        expect((await readIrisCard('c1', 'a1', 1)).kind).toBe('live')
        expect(irisCardCacheSize()).toBe(1)
        live().desc = 'edited by hand'
        expect((await readIrisCard('c1', 'a1', 1)).kind).toBe('changed')
        expect(irisCardCacheSize()).toBe(0)
        evictIrisCards('c1')
        expect((await readIrisCard('c1', 'a1', 1)).kind).toBe('changed')
    })

    test('T7 a field edit that changes nothing the card was made against keeps it live', async () => {
        const draft = draftOf('iris-propose-character-edit', { description: 'new desc' })
        seed(irisCardsMember([draft]))
        live().firstMessage = 'edited elsewhere'
        expect((await readIrisCard('c1', 'a1', 1)).kind).toBe('live')
    })

    test('T9 a store2 stub reads not-resident and is not cached; once resident the card reads live without a reload', async () => {
        const draft = draftOf('iris-propose-character-edit', { description: 'new desc' })
        seed(irisCardsMember([draft]))
        live().coldstorage = 'unit-1'
        expect((await readIrisCard('c1', 'a1', 1)).kind).toBe('not-resident')
        expect(irisCardCacheSize()).toBe(0)
        delete live().coldstorage
        expect((await readIrisCard('c1', 'a1', 1)).kind).toBe('live')
    })

    test('T20 a rename through another card keeps this one live, and a stored id of the old name reads live too', async () => {
        const draft = draftOf('iris-propose-character-edit', { description: 'new desc' })
        seed(irisCardsMember([draft]), { v: 1, items: [pendingItem()({ ...draft, args: { id: 'Alice', description: 'new desc' } })] })
        live().name = 'Renamed'
        expect((await readIrisCard('c1', 'a1', 1)).kind).toBe('live')
        const stored = await readIrisCard('c1', 'a2', 1)
        expect(stored.kind).toBe('live')
    })

    test('T21 a trashed, duplicated or private target reads unusable', async () => {
        const draft = draftOf('iris-propose-character-edit', { description: 'new desc' })
        seed(irisCardsMember([draft]))
        live().trashTime = 5
        expect((await readIrisCard('c1', 'a1', 1)).kind).toBe('unusable')
        delete live().trashTime
        characters().push(fresh('A', { name: 'Twin' }))
        expect((await readIrisCard('c1', 'a1', 1)).kind).toBe('unusable')
        characters().pop()
        live().license = 'private'
        expect((await readIrisCard('c1', 'a1', 1)).kind).toBe('unusable')
        expect(holderOf('missing')).toEqual({ kind: 'gone' })
    })

    test('an unknown item reads unknown, and a decided or absent item reads absent', async () => {
        const draft = draftOf('iris-propose-character-edit', { description: 'new desc' })
        seed({ v: 1, items: [pendingItem({ tool: 'iris-propose-future' })(draft), { n: 2, state: 'applied', at: 1, tool: draft.tool, target: draft.target, parts: { fields: [] }, outcome: 'applied' }] })
        expect((await readIrisCard('c1', 'a1', 1)).kind).toBe('unknown')
        expect((await readIrisCard('c1', 'a1', 2)).kind).toBe('absent')
        expect((await readIrisCard('c1', 'a1', 9)).kind).toBe('absent')
        expect((await readIrisCard('nope', 'a1', 1)).kind).toBe('absent')
    })

    test('T24 an unnamed regex row proposed under the name the read gives snapshots, and reads live', async () => {
        const row = { comment: '', in: 'a+', out: 'b', type: 'editinput', flag: 'g' }
        live().customscript = [row]
        const name = regexReadName(row)
        const draft = draftOf('iris-propose-regex-edit', { changes: [{ op: 'change', index: 0, name, out: 'c' }] })
        seed(irisCardsMember([draft]))
        expect((await readIrisCard('c1', 'a1', 1)).kind).toBe('live')
    })

    test('a list card whose row changed since the proposal reads changed', async () => {
        live().alternateGreetings = ['g0', 'g1']
        const draft = draftOf('iris-propose-greeting-edit', { changes: [{ op: 'change', index: 1, text: 'g1 edited' }] })
        seed(irisCardsMember([draft]))
        expect((await readIrisCard('c1', 'a1', 1)).kind).toBe('live')
        live().alternateGreetings = ['g0', 'g1 other']
        expect((await readIrisCard('c1', 'a1', 1)).kind).toBe('changed')
    })

    test('a script card reads live against the same rows and changed once a row moved', async () => {
        live().triggerscript = [JSON.parse(JSON.stringify(LUA_ROW))]
        const draft = draftOf('iris-propose-script-edit', { lua: 'y = 2' })
        seed(irisCardsMember([draft]))
        expect((await readIrisCard('c1', 'a1', 1)).kind).toBe('live')
        live().triggerscript = [{ ...LUA_ROW, effect: [{ type: 'triggerlua', code: 'x = 99' }] }]
        expect((await readIrisCard('c1', 'a1', 1)).kind).toBe('changed')
    })
})
