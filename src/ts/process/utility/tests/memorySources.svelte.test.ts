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
import { createAssistant } from '../assistants/assistantStore'
import { leaveOutChatMessage } from '../assistants/memoryStore'
import { leftOutRows, memorySourceTurns, ownerReadsMemory, turnIsStillSource, type MemoryReader } from '../memory/memorySources'

type Db = { utilityConversations?: Array<Conversation | Placeholder>, utilityMemory?: unknown, taskPresets?: unknown[] }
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

describe('S2a: the casual owner and the chat-keyed left-out list', () => {
    const casualReader: MemoryReader = { owner: { kind: 'casual' }, place: { kind: 'none' } }
    const casualOn = { v: 1, on: true, at: 1 }
    const memory = (extra: Record<string, unknown> = {}) => ({ v: 1, legacyChats: include, casualChats: casualOn, ...extra })
    const casualIds = () => [...new Set(memorySourceTurns(casualReader, 'asking').map((source) => source.conversationId))]

    test('T20: casual off, absent or unreadable gives no reader; on reads unbound chats of both modes only', () => {
        seed('unbound-hybrid', { assistantId: undefined })
        seed('unbound-utility', { assistantId: undefined, mode: 'utility' })
        seed('bound')
        seed('unreadable-binding', { assistantId: 7 })
        seed('empty-binding', { assistantId: '' })

        for (const stored of [undefined, { v: 1, legacyChats: include }, memory({ casualChats: { v: 1, on: false, at: 1 } }), memory({ casualChats: { v: 2, on: true, at: 1 } }), memory({ casualChats: 'on' })]) {
            db().utilityMemory = stored
            expect(ownerReadsMemory(casualReader.owner)).toBe(false)
        }
        db().utilityMemory = memory()
        expect(ownerReadsMemory(casualReader.owner)).toBe(true)
        expect(casualIds()).toEqual(['unbound-hybrid', 'unbound-utility'])
    })

    test('T20: the casual owner reads no notes, and an assistant never reads an unbound chat', () => {
        seed('unbound', { assistantId: undefined })
        seed('bound')

        expect(ids()).toEqual(['bound'])
        db().utilityMemory = memory({ notes: [{ v: 1, id: 'n1', assistantId: A, audience: 'private', author: { kind: 'user' }, text: 'a note', createdAt: 1, updatedAt: 1 }] })
        expect(memorySourceTurns(casualReader, 'asking').map((source) => source.conversationId)).toEqual(['unbound', 'unbound'])
        expect(casualIds()).toEqual(['unbound'])
    })

    test('T20: the legacy gate and the asking chat apply to the casual owner', () => {
        seed('legacy-era', { assistantId: undefined, markerEra: undefined })
        seed('asking', { assistantId: undefined })
        db().utilityMemory = memory({ legacyChats: { v: 1, choice: 'exclude', at: 1 } })

        expect(casualIds()).toEqual([])
        db().utilityMemory = memory()
        expect(casualIds()).toEqual(['legacy-era'])
    })

    test('T28: a left-out entry hides the turn from the casual owner, and, once the chat carries A, from A', () => {
        seed('s1', { assistantId: undefined })
        const hash = rawHash('question of s1')
        expect(leaveOutChatMessage({ conversationId: 's1', rawHash: hash })).toEqual({ ok: true })
        db().utilityMemory = memory(db().utilityMemory as Record<string, unknown>)

        expect(memorySourceTurns(casualReader, 'asking').map((source) => source.text)).toEqual(['answer of s1'])
        seed('s2')
        db().utilityMemory = memory({
            chatLeftOut: [{ v: 1, conversationId: 's2', rawHash: rawHash('question of s2'), at: 1 }],
        })
        expect(memorySourceTurns(reader, 'asking').map((source) => source.text)).toEqual(['answer of s2'])
    })

    test('T28: a suppression for A never applies to the casual owner', () => {
        seed('s1', { assistantId: undefined })
        db().utilityMemory = memory({ suppressed: [{ v: 1, assistantId: A, conversationId: 's1', rawHash: rawHash('question of s1'), at: 1 }] })

        expect(memorySourceTurns(casualReader, 'asking').map((source) => source.text)).toContain('question of s1')
    })

    test('T28b: an entry written after the recall drops the item at the last check, for a casual reader and an assistant reader', () => {
        seed('unbound', { assistantId: undefined })
        seed('bound')
        db().utilityMemory = memory()
        const unboundHash = rawHash('question of unbound')
        const boundHash = rawHash('question of bound')
        expect(turnIsStillSource(casualReader, 'asking', 'unbound', 'unbound-u', unboundHash)).toBe(true)
        expect(turnIsStillSource(reader, 'asking', 'bound', 'bound-u', boundHash)).toBe(true)

        db().utilityMemory = memory({
            chatLeftOut: [
                { v: 1, conversationId: 'unbound', rawHash: unboundHash, at: 1 },
                { v: 1, conversationId: 'bound', rawHash: boundHash, at: 1 },
            ],
        })

        expect(turnIsStillSource(casualReader, 'asking', 'unbound', 'unbound-u', unboundHash)).toBe(false)
        expect(turnIsStillSource(reader, 'asking', 'bound', 'bound-u', boundHash)).toBe(false)
    })

    test('M32 guard: a chat bound after the recall is no longer a source of the casual owner', () => {
        seed('s1', { assistantId: undefined })
        db().utilityMemory = memory()
        const hash = rawHash('question of s1')
        expect(turnIsStillSource(casualReader, 'asking', 's1', 's1-u', hash)).toBe(true)
        const list = db().utilityConversations as Conversation[]
        list.find((item) => item.id === 's1')!.record.assistantId = A

        expect(turnIsStillSource(casualReader, 'asking', 's1', 's1-u', hash)).toBe(false)
    })

    test('T29: the lists split the chat entries by the live owner of their chat; a suppression stays with its assistant', () => {
        db().taskPresets = [{ id: 'p-1', name: 'One' }]
        const live = (createAssistant({ presetId: 'p-1', name: 'live' }) as { id: string }).id
        seed('mine', { assistantId: live })
        seed('free', { assistantId: undefined })
        seed('orphan', { assistantId: 'deleted-assistant' })
        seed('broken', { assistantId: 7 })
        const entry = (conversationId: string) => ({ v: 1, conversationId, rawHash: 'h', at: 1 })
        db().utilityMemory = {
            v: 1,
            suppressed: [{ v: 1, assistantId: live, conversationId: 'mine', rawHash: 'own', at: 2 }, { v: 1, assistantId: 'other', conversationId: 'mine', rawHash: 'x', at: 2 }],
            chatLeftOut: [entry('mine'), entry('free'), entry('orphan'), entry('broken'), entry('deleted-chat'), 'junk'],
        }

        expect(leftOutRows({ kind: 'assistant', assistantId: live }).map((row) => [row.array, row.conversationId])).toEqual([['suppressed', 'mine'], ['chatLeftOut', 'mine']])
        expect(leftOutRows({ kind: 'casual' }).map((row) => row.conversationId)).toEqual(['free', 'orphan', 'broken', 'deleted-chat'])
        expect(leftOutRows({ kind: 'assistant', assistantId: 'deleted-assistant' })).toEqual([])
        db().utilityMemory = { v: 1, chatLeftOut: {} }
        expect(leftOutRows({ kind: 'casual' })).toEqual([])
    })
})

describe('T28 (MC-15471): imported Iris history feeds the built-in\'s recall', () => {
    const BUILTIN = '0f3c9a52-7d1e-4b8a-9c21-5e6f4a7b8c90'
    const builtinReader: MemoryReader = { owner: { kind: 'assistant', assistantId: BUILTIN }, place: { kind: 'none' } }

    test('C guard: the turns of an imported conversation bound to the built-in are sources, like an ordinary bound chat (passes before and after)', () => {
        seed('ordinary', { assistantId: BUILTIN })
        seed('imported-general', { assistantId: BUILTIN, importedFrom: 'current_dialogue' }, 'asked in the general chat', 'answered in the general chat')
        seed('imported-entry', { assistantId: BUILTIN, importedFrom: 'dialogue:abc' })
        seed('imported-other', { assistantId: 'assistant-b', importedFrom: 'dialogue:zzz' })

        const sources = memorySourceTurns(builtinReader, 'asking')

        expect(sources.map((source) => source.conversationId)).toEqual(['ordinary', 'ordinary', 'imported-general', 'imported-general', 'imported-entry', 'imported-entry'])
        expect(sources.filter((source) => source.conversationId === 'imported-general').map((source) => [source.role, source.text])).toEqual([
            ['user', 'asked in the general chat'],
            ['assistant', 'answered in the general chat'],
        ])
    })
})
