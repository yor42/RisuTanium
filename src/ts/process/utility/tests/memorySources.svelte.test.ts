// @vitest-environment jsdom

/**
 * NEW-UNIT: which saved turns may feed an assistant's memory. REAL: the conversation writers, the reader of the memory container,
 * the eligibility classifier. MOCKED: `DBState` only. Every fixture is made through the real writers (`createConversation`,
 * `appendUserTurn`, `settleAssistantTurn`, `continueCapped`).
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { rawHash } from '../../memory/chroMemory/records'
import { DBState } from '../../../stores.svelte'
import { type Conversation, type Placeholder, type Turn } from '../conversations/conversationModel'
import {
    appendUserTurn, continueCapped, createConversation, deleteConversation, newConversationRecord, resetConversationWriter, setConversationHooks, settleAssistantTurn,
} from '../conversations/conversationStore'
import { memorySourceTurns, turnIsStillSource, type MemoryReader } from '../memory/memorySources'

type Db = { utilityConversations?: Array<Conversation | Placeholder>, utilityMemory?: unknown }
const db = () => DBState.db as unknown as Db

const A = 'assistant-a'
const reader: MemoryReader = { owner: { kind: 'assistant', assistantId: A }, place: { kind: 'none' } }
const include = { v: 1, choice: 'include', at: 1 }

function seed(id: string, record: Record<string, unknown> = {}, userText = `question of ${id}`, replyText = `answer of ${id}`): string {
    const base = newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: userText, at: 1, assistantId: A })
    const merged = Object.fromEntries(Object.entries({ ...base, ...record }).filter(([, value]) => value !== undefined)) as typeof base
    expect(createConversation({ id, record: merged, turns: [] }).ok).toBe(true)
    expect(appendUserTurn(id, { id: `${id}-u`, role: 'user', content: userText, at: 2 } satisfies Turn, null).ok).toBe(true)
    expect(settleAssistantTurn(id, { id: `${id}-a`, role: 'assistant', content: replyText, at: 3, state: 'done' }, 1_000_000).ok).toBe(true)
    return id
}

const ids = () => [...new Set(memorySourceTurns(reader, 'asking').map((source) => source.conversationId))]

beforeEach(() => {
    ;(DBState as unknown as { db: Db }).db = { utilityMemory: { v: 1, legacyChats: include } }
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: () => { }, fetchLogRedactor: () => (_field, text) => text })
})

describe('T-B1: the sources of an assistant', () => {
    test('a bound chat of the assistant gives its user turn and its reply, never the asking chat', () => {
        seed('s1')
        seed('asking')

        const sources = memorySourceTurns(reader, 'asking')

        expect(sources.map((source) => [source.conversationId, source.role, source.text])).toEqual([['s1', 'user', 'question of s1'], ['s1', 'assistant', 'answer of s1']])
    })

    test.each([
        ['another assistant', { assistantId: 'assistant-b' }],
        ['no binding', { assistantId: undefined }],
        ['an unreadable binding', { assistantId: 7 }],
        ['an empty binding', { assistantId: '' }],
        ['an unbound Utility chat', { mode: 'utility', assistantId: undefined }],
        ['a Utility chat with an unreadable binding', { mode: 'utility', assistantId: 7 }],
        ['a bound Utility chat with a workspace', { mode: 'utility', workspaceId: 'w1' }],
        ['a workspace chat', { workspaceId: 'w1' }],
        ['a mode this build cannot run', { mode: 'x-future' }],
    ])('%s is not a source', (_name, record) => {
        seed('control')
        seed('other', record)

        expect(ids()).toEqual(['control'])
    })

    test('a Utility chat bound to the assistant, with no workspace, is a source like a Hybrid one', () => {
        seed('hybrid')
        seed('utility', { mode: 'utility' })
        seed('other-utility', { mode: 'utility', assistantId: 'assistant-b' })

        expect(ids()).toEqual(['hybrid', 'utility'])
        expect(memorySourceTurns(reader, 'asking').filter((source) => source.conversationId === 'utility').map((source) => source.role)).toEqual(['user', 'assistant'])
    })

    test('a read-only chat (unknown turn role) and a placeholder are not sources', () => {
        seed('control')
        seed('ro')
        const list = db().utilityConversations as Conversation[]
        list.find((item) => item.id === 'ro')!.turns[0] = { id: 'ro-u', role: 'system', content: 'x', at: 1 }
        db().utilityConversations = [...list, { id: 'ph', storedEntry: {}, cause: 'damaged' }]

        expect(ids()).toEqual(['control'])
    })

    test('a conversation deleted while the list still holds it is not a source', () => {
        seed('control')
        seed('gone')
        const stale = [...(db().utilityConversations as Conversation[])]
        expect(deleteConversation('gone')).toBe(true)
        db().utilityConversations = stale

        expect(ids()).toEqual(['control'])
    })

    test('file text never becomes a source: the assistant turns after the file-context boundary are left out', () => {
        seed('c1')
        const list = db().utilityConversations as Conversation[]
        const turns = list[0].turns
        turns[0] = { ...turns[0], fileCtx: 'task' }

        const sources = memorySourceTurns(reader, 'asking')

        expect(sources.map((source) => source.role)).toEqual(['user'])
    })
})

describe('T-B1: the legacy rule', () => {
    const present = (memory: unknown, record: Record<string, unknown>) => {
        db().utilityMemory = memory
        seed('s1', record)
        return memorySourceTurns(reader, 'asking').length > 0
    }

    test('a chat with no era is a source only with a readable include', () => {
        expect(present({ v: 1, legacyChats: include }, {})).toBe(true)
    })

    test.each([
        ['an absent choice', { v: 1 }],
        ['exclude', { v: 1, legacyChats: { v: 1, choice: 'exclude', at: 1 } }],
        ['an unreadable choice', { v: 1, legacyChats: { v: 2, choice: 'include', at: 1 } }],
        ['no container', undefined],
    ])('%s makes a legacy chat no source', (_name, memory) => {
        expect(present(memory, {})).toBe(false)
    })

    test('the era 1 is a source whatever the choice says', () => {
        expect(present({ v: 1, legacyChats: { v: 1, choice: 'exclude', at: 1 } }, { markerEra: 1 })).toBe(true)
    })

    test.each([[2], ['1'], [true], [null]])('the era %s is unknown: legacy, so an excluding choice drops it and an include keeps it', (era) => {
        expect(present({ v: 1, legacyChats: { v: 1, choice: 'exclude', at: 1 } }, { markerEra: era })).toBe(false)
        expect(memorySourceTurns(reader, 'asking')).toEqual([])
        db().utilityMemory = { v: 1, legacyChats: include }
        expect(memorySourceTurns(reader, 'asking').length).toBeGreaterThan(0)
    })

    test.each([
        ['a newer container', { v: 2, legacyChats: include }],
        ['a text container', 'x'],
        ['a v1 container with a non-array notes member', { v: 1, notes: {}, legacyChats: include }],
        ['a v1 container with a non-array suppressed member', { v: 1, suppressed: 'x', legacyChats: include }],
    ])('%s is inert and gives nothing, even for an era chat', (_name, memory) => {
        expect(present(memory, { markerEra: 1 })).toBe(false)
    })
})

describe('T-B1: suppression', () => {
    test('a suppression matches on assistant, conversation and text, not on the turn id: it survives Continue', () => {
        seed('s1')
        const failedReply: Turn = { id: 's1-f', role: 'assistant', content: 'half', at: 5, state: 'failed', capped: 'rounds' }
        expect(appendUserTurn('s1', { id: 's1-u2', role: 'user', content: 'second question', at: 4 }, null).ok).toBe(true)
        expect(settleAssistantTurn('s1', failedReply, 1_000_000).ok).toBe(true)
        db().utilityMemory = {
            v: 1,
            legacyChats: include,
            suppressed: [{ v: 1, assistantId: A, conversationId: 's1', rawHash: rawHash('second question'), turnId: 's1-u2', at: 1 }],
        }
        expect(memorySourceTurns(reader, 'asking').map((source) => source.text)).not.toContain('second question')

        expect(continueCapped('s1', 's1-u2', 's1-f', { id: 's1-u3', role: 'user', content: 'second question', at: 6 }).ok).toBe(true)

        expect(memorySourceTurns(reader, 'asking').map((source) => source.text)).not.toContain('second question')
        expect(memorySourceTurns(reader, 'asking').map((source) => source.text)).toContain('question of s1')
    })

    test('another assistant, another conversation or another text is not suppressed', () => {
        seed('s1')
        db().utilityMemory = {
            v: 1,
            legacyChats: include,
            suppressed: [
                { v: 1, assistantId: 'assistant-b', conversationId: 's1', rawHash: rawHash('question of s1'), at: 1 },
                { v: 1, assistantId: A, conversationId: 'other', rawHash: rawHash('question of s1'), at: 1 },
                { v: 1, assistantId: A, conversationId: 's1', rawHash: rawHash('different'), at: 1 },
                { v: 2, assistantId: A, conversationId: 's1', rawHash: rawHash('question of s1'), at: 1 },
            ],
        }

        expect(memorySourceTurns(reader, 'asking').map((source) => source.text)).toContain('question of s1')
    })

    test('turnIsStillSource follows deletion, rebinding, text change and suppression', () => {
        seed('s1')
        const hash = rawHash('question of s1')
        expect(turnIsStillSource(reader, 'asking', 's1', 's1-u', hash)).toBe(true)
        expect(turnIsStillSource(reader, 'asking', 's1', 's1-u', rawHash('changed'))).toBe(false)
        expect(turnIsStillSource(reader, 'asking', 's1', 'missing', hash)).toBe(false)
        expect(turnIsStillSource({ ...reader, owner: { kind: 'assistant', assistantId: 'assistant-b' } }, 'asking', 's1', 's1-u', hash)).toBe(false)
        db().utilityMemory = { v: 1, legacyChats: include, suppressed: [{ v: 1, assistantId: A, conversationId: 's1', rawHash: hash, at: 1 }] }
        expect(turnIsStillSource(reader, 'asking', 's1', 's1-u', hash)).toBe(false)
        db().utilityMemory = { v: 1, legacyChats: include }
        expect(deleteConversation('s1')).toBe(true)
        expect(turnIsStillSource(reader, 'asking', 's1', 's1-u', hash)).toBe(false)
    })
})
