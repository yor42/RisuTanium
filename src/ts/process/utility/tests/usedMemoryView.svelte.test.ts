// @vitest-environment jsdom

/**
 * NEW-UNIT: what a stored used-memory member shows now. REAL: the conversation writers, the memory container writers, the
 * workspace writers, the source rules, `forgetRecalled`. MOCKED: `DBState` only. Every fixture is made through the real
 * writers. M40 (a left-out turn reads `gone`) is killed here. The owner rule of M43 holds structurally, because the resolver takes
 * only the member's owner; the rows named T68 pin the resulting behaviour (source bound later reads `gone`, forget writes `chatLeftOut`).
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { rawHash } from '../../memory/chroMemory/records'
import { DBState } from '../../../stores.svelte'
import { forgetRecalled } from '../../../../lib/Utility/memory/memoryActions'
import { createAssistant, setAssistantMemory } from '../assistants/assistantStore'
import { createNote, leaveOutChatMessage, setNoteDisabled, suppressSource } from '../assistants/memoryStore'
import { type Conversation, type Turn } from '../conversations/conversationModel'
import {
    appendUserTurn, bindConversationAssistant, createConversation, deleteConversation, newConversationRecord, resetConversationWriter, setConversationHooks, settleAssistantTurn,
} from '../conversations/conversationStore'
import type { UsedMemoryItem, UsedMemoryMember, UsedMemoryOwner } from '../conversations/usedMemory'
import type { Place } from '../memory/memorySources'
import { resolveUsedMemory } from '../memory/usedMemoryView'
import { createWorkspace } from '../workspace/workspaceModel.svelte'
import { setWorkspaceMemorySwitch } from '../workspace/workspaceConfig'

type Db = { utilityConversations?: Conversation[], utilityMemory?: unknown, utilityWorkspaces?: unknown[], taskPresets?: unknown[] }
const db = () => DBState.db as unknown as Db

const include = { v: 1, choice: 'include', at: 1 }
const none: Place = { kind: 'none' }
let A = ''

function seed(id: string, record: Record<string, unknown> = {}, userText = `question of ${id}`, replyText = `answer of ${id}`): string {
    const base = newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: userText, at: 1, assistantId: A })
    const merged = Object.fromEntries(Object.entries({ ...base, title: `Title of ${id}`, ...record }).filter(([, value]) => value !== undefined)) as typeof base
    expect(createConversation({ id, record: merged, turns: [] }).ok).toBe(true)
    expect(appendUserTurn(id, { id: `${id}-u`, role: 'user', content: userText, at: 2 } satisfies Turn, null).ok).toBe(true)
    expect(settleAssistantTurn(id, { id: `${id}-a`, role: 'assistant', content: replyText, at: 3, state: 'done' }, 1_000_000).ok).toBe(true)
    return id
}

const turnItem = (id: string, text: string, which: 'u' | 'a' = 'u'): UsedMemoryItem => ({ k: 'turn', c: id, t: `${id}-${which}`, h: rawHash(text) })

function member(owner: UsedMemoryOwner, ...items: UsedMemoryItem[]): UsedMemoryMember {
    return { v: 1, owner, total: items.length, items }
}

const assistantOwner = (): UsedMemoryOwner => ({ kind: 'assistant', assistantId: A })
const statusOf = (m: UsedMemoryMember, place: Place = none) => resolveUsedMemory(m, 'asking text', place).map((row) => row.status)

beforeEach(() => {
    ;(DBState as unknown as { db: Db }).db = { utilityMemory: { v: 1, legacyChats: include }, taskPresets: [{ id: 'p-1', name: 'One' }] }
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: () => { }, fetchLogRedactor: () => (_field, text) => text })
    A = (createAssistant({ presetId: 'p-1', name: 'A' }) as { id: string }).id
    expect(setAssistantMemory(A, true).ok).toBe(true)
})

describe('T40: the rows of a stored member', () => {
    test('a live turn is in, with its role, raw title and own time; a reply reads as a reply', () => {
        seed('s1')

        const rows = resolveUsedMemory(member(assistantOwner(), turnItem('s1', 'question of s1'), turnItem('s1', 'answer of s1', 'a')), 'asking text', none)

        expect(rows.map((row) => [row.status, row.origin])).toEqual([
            ['in', { kind: 'turn', role: 'user', title: 'Title of s1', at: 2 }],
            ['in', { kind: 'turn', role: 'assistant', title: 'Title of s1', at: 3 }],
        ])
        expect(rows.map((row) => row.item)).toEqual([turnItem('s1', 'question of s1'), turnItem('s1', 'answer of s1', 'a')])
    })

    test('#2917 R: a turn of an Iris history import is named after its character', () => {
        ;(DBState.db as unknown as { characters: unknown[] }).characters = [{ chaId: 'here', name: 'Alice' }]
        seed('s1', { title: 'Iris history', importedFrom: 'dialogue:here' })

        const [row] = resolveUsedMemory(member(assistantOwner(), turnItem('s1', 'question of s1')), '', none)

        expect(row.origin).toEqual({ kind: 'turn', role: 'user', title: 'Iris history: Alice', at: 2 })
    })

    test('an empty stored title stays empty', () => {
        seed('s1', { title: '' })

        const [row] = resolveUsedMemory(member(assistantOwner(), turnItem('s1', 'question of s1')), '', none)

        expect(row.origin).toEqual({ kind: 'turn', role: 'user', title: '', at: 2 })
    })

    test('matched words keep query order, are unique, at most five, and come only from words the source holds', () => {
        const text = 'kiwi mango plum pear fig lime date'
        seed('s1', {}, text)

        const [row] = resolveUsedMemory(member(assistantOwner(), turnItem('s1', text)), 'date kiwi kiwi absent mango plum pear fig lime', none)

        expect(row.words).toEqual(['date', 'kiwi', 'mango', 'plum', 'pear'])
        const [few] = resolveUsedMemory(member(assistantOwner(), turnItem('s1', text)), 'lime absent kiwi', none)
        expect(few.words).toEqual(['lime', 'kiwi'])
    })

    test('no excerpt of the source text is returned anywhere', () => {
        const text = 'a distinctive sentence about kiwi orchards'
        seed('s1', { title: 'Plain title' }, text)

        const rows = resolveUsedMemory(member(assistantOwner(), turnItem('s1', text)), 'kiwi orchards', none)

        expect(JSON.stringify(rows)).not.toContain('distinctive')
        expect(JSON.stringify(rows)).not.toContain('sentence')
    })

    test('a turn whose text changed is gone, with no origin, no words and no title anywhere in the row', () => {
        seed('s1')
        const item = { ...turnItem('s1', 'question of s1'), h: rawHash('older text') }

        const [row] = resolveUsedMemory(member(assistantOwner(), item), 'question', none)

        expect(row).toEqual({ item, status: 'gone', origin: null, words: [] })
        expect(JSON.stringify(row)).not.toContain('Title of s1')
    })

    test('gone after the source chat is deleted', () => {
        seed('s1')
        const m = member(assistantOwner(), turnItem('s1', 'question of s1'))
        expect(statusOf(m)).toEqual(['in'])

        expect(deleteConversation('s1')).toBe(true)

        expect(statusOf(m)).toEqual(['gone'])
    })

    test('gone after the workspace switch that reached the source is turned off', () => {
        const w = createWorkspace('W')
        seed('s1', {}, 'question of s1', 'answer of s1')
        const m = member(assistantOwner(), turnItem('s1', 'question of s1'))
        const inW: Place = { kind: 'workspace', id: w }
        expect(setWorkspaceMemorySwitch(w, 'personalIn', true)).toEqual({ ok: true })
        expect(statusOf(m, inW)).toEqual(['in'])
        expect(setWorkspaceMemorySwitch(w, 'personalIn', false)).toEqual({ ok: true })

        expect(statusOf(m, inW)).toEqual(['gone'])
    })

    test('gone after the workspace of the source chat is deleted, for a reader in it and for a reader outside it', () => {
        const w = createWorkspace('W')
        seed('s1', { workspaceId: w })
        const m = member(assistantOwner(), turnItem('s1', 'question of s1'))
        expect(setWorkspaceMemorySwitch(w, 'chatsOut', true)).toEqual({ ok: true })
        expect(statusOf(m, none)).toEqual(['in'])
        expect(statusOf(m, { kind: 'workspace', id: w })).toEqual(['in'])

        db().utilityWorkspaces = []

        expect(statusOf(m, none)).toEqual(['gone'])
        expect(statusOf(m, { kind: 'workspace', id: w })).toEqual(['gone'])
    })

    test('left-out through a left-out chat message and through a suppression, and the row still shows its origin', () => {
        seed('s1')
        seed('s2')
        const m = member(assistantOwner(), turnItem('s1', 'question of s1'), turnItem('s2', 'question of s2'))
        expect(statusOf(m)).toEqual(['in', 'in'])
        expect(leaveOutChatMessage({ conversationId: 's1', rawHash: rawHash('question of s1') }).ok).toBe(true)
        expect(suppressSource(A, { conversationId: 's2', rawHash: rawHash('question of s2') }).ok).toBe(true)

        const rows = resolveUsedMemory(m, 'question', none)

        expect(rows.map((row) => row.status)).toEqual(['left-out', 'left-out'])
        expect(rows.map((row) => row.origin?.kind)).toEqual(['turn', 'turn'])
        expect(rows[0].words).toEqual(['question'])
    })

    test('a chat that no longer qualifies is gone, not left-out, even with a left-out entry', () => {
        seed('s1')
        expect(leaveOutChatMessage({ conversationId: 's1', rawHash: rawHash('question of s1') }).ok).toBe(true)
        const list = db().utilityConversations as Conversation[]
        list.find((item) => item.id === 's1')!.record.assistantId = 'someone-else'

        expect(statusOf(member(assistantOwner(), turnItem('s1', 'question of s1')))).toEqual(['gone'])
    })

    test('a note is in, off when disabled, and gone when edited, deleted or empty; the owner on/off is not part of it', () => {
        const made = createNote(A, 'The user likes kiwi.')
        expect(made.ok).toBe(true)
        const id = (made as { id: string }).id
        const item: UsedMemoryItem = { k: 'note', id, h: rawHash('The user likes kiwi.') }
        const m = member(assistantOwner(), item)
        expect(resolveUsedMemory(m, 'kiwi', none)).toEqual([{ item, status: 'in', origin: { kind: 'note' }, words: ['kiwi'] }])
        expect(setAssistantMemory(A, false).ok).toBe(true)
        expect(statusOf(m)).toEqual(['in'])
        expect(setNoteDisabled(A, id, true).ok).toBe(true)
        expect(resolveUsedMemory(m, 'kiwi', none)).toEqual([{ item, status: 'off', origin: { kind: 'note' }, words: ['kiwi'] }])

        expect(statusOf(member(assistantOwner(), { ...item, h: rawHash('other') }))).toEqual(['gone'])
        expect(statusOf(member({ kind: 'assistant', assistantId: 'someone-else' }, item))).toEqual(['gone'])
        expect(statusOf(member({ kind: 'casual' }, item))).toEqual(['gone'])
        expect(statusOf(member(assistantOwner(), { ...item, id: 'missing' }))).toEqual(['gone'])
    })

    test('a note read inside a workspace is in only with personal-in on', () => {
        const w = createWorkspace('W')
        const made = createNote(A, 'The user likes kiwi.')
        const item: UsedMemoryItem = { k: 'note', id: (made as { id: string }).id, h: rawHash('The user likes kiwi.') }
        const inW: Place = { kind: 'workspace', id: w }

        expect(statusOf(member(assistantOwner(), item), inW)).toEqual(['gone'])
        expect(setWorkspaceMemorySwitch(w, 'personalIn', true)).toEqual({ ok: true })
        expect(statusOf(member(assistantOwner(), item), inW)).toEqual(['in'])
    })

    test('rows come one per stored item in stored order, including items of a kind the row cannot resolve', () => {
        seed('s1')
        const items = [turnItem('s1', 'question of s1', 'u'), { k: 'note', id: 'x', h: 'h' } satisfies UsedMemoryItem, turnItem('missing', 'x')]

        expect(resolveUsedMemory(member(assistantOwner(), ...items), '', none).map((row) => row.status)).toEqual(['in', 'gone', 'gone'])
    })
})

describe('T68: a member keeps the owner that recalled it', () => {
    test('a source chat bound since the reply is gone for the casual member', () => {
        seed('s1', { assistantId: undefined })
        const m = member({ kind: 'casual' }, turnItem('s1', 'question of s1'))
        expect(statusOf(m)).toEqual(['in'])

        expect(bindConversationAssistant('s1', A, 9)).toEqual({ ok: true })

        expect(statusOf(m)).toEqual(['gone'])
    })

    test('a casual member resolves as the casual owner whatever the asking chat is bound to now, and forgetting writes chatLeftOut', () => {
        seed('s1', { assistantId: undefined })
        seed('asking')
        const m = member({ kind: 'casual' }, turnItem('s1', 'question of s1'))
        expect(statusOf(m)).toEqual(['in'])

        expect(forgetRecalled(m.owner, m.items[0])).toEqual({ ok: true })

        const state = db().utilityMemory as { chatLeftOut?: Array<{ conversationId: string }>, suppressed?: unknown[] }
        expect(state.chatLeftOut?.map((entry) => entry.conversationId)).toEqual(['s1'])
        expect(state.suppressed).toBeUndefined()
        expect(statusOf(m)).toEqual(['left-out'])
    })
})

describe('T42 flow: a forgotten item is no longer recalled', () => {
    test('an assistant turn is suppressed and reads left-out, and the left-out source drops out of the recall sources', async () => {
        seed('s1')
        const { memorySourceTurns } = await import('../memory/memorySources')
        const reader = { owner: assistantOwner(), place: none }
        const m = member(assistantOwner(), turnItem('s1', 'question of s1'))
        expect(memorySourceTurns(reader, 'asking').map((source) => source.turnId)).toContain('s1-u')

        expect(forgetRecalled(m.owner, m.items[0])).toEqual({ ok: true })

        expect((db().utilityMemory as { suppressed?: unknown[] }).suppressed).toHaveLength(1)
        expect(statusOf(m)).toEqual(['left-out'])
        expect(memorySourceTurns(reader, 'asking').map((source) => source.turnId)).not.toContain('s1-u')
    })
})
