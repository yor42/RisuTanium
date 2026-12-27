/**
 * `withdrawScheduledTurn`: the one writer that removes a single turn, the unanswered message of a paused scheduled run.
 * Conversations are built with the real writers. MOCKED: `DBState` only.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { DBState } from '../../../../stores.svelte'
import { readCompaction, type Conversation, type Turn } from '../../conversations/conversationModel'
import {
    appendUserTurn, createConversation, deleteConversation, getSavedConversation, newConversationRecord, resetConversationWriter, setConversationHooks,
    settleAssistantTurn, withdrawScheduledTurn, writeRecordField,
} from '../../conversations/conversationStore'

const CONVERSATION = 'c-1'
const SCHEDULE = { id: 'sched-item', slot: '2026-12-25T10:00' }
let saves = 0

const user = (id: string, content: string, extra: Record<string, unknown> = {}): Turn => ({ id, role: 'user', content, at: 1000, ...extra })
const own = (id = 'key/u') => user(id, 'Tidy notes', { sched: { ...SCHEDULE } })
const reply = (id: string): Turn => ({ id, role: 'assistant', content: 'Done.', at: 1001, state: 'done' })

function start(...turns: Turn[]): void {
    createConversation({ id: CONVERSATION, record: newConversationRecord({ workspaceId: null, preset: null, firstText: 'hi', at: 1 }), turns: [] })
    for (const turn of turns) {
        if (turn.role === 'assistant') {
            settleAssistantTurn(CONVERSATION, turn, 100_000)
        } else {
            appendUserTurn(CONVERSATION, turn, null)
        }
    }
    saves = 0
}

const held = () => getSavedConversation(CONVERSATION) as Conversation
const ids = () => held().turns.map((turn) => turn.id)
const compact = (through: string) => writeRecordField(CONVERSATION, { key: 'compaction', value: { summary: 'S', through, createdAt: 5, modelKey: 'm', extra: 1 } })

beforeEach(() => {
    DBState.db = {} as never
    resetConversationWriter()
    saves = 0
    setConversationHooks({ requestSaveNow: () => { saves += 1 }, fetchLogRedactor: () => (_field, text) => text })
})

afterEach(() => {
    setConversationHooks(null)
    resetConversationWriter()
})

describe('T10 withdrawScheduledTurn', () => {
    test('removes the message when it is last, and asks for a save', () => {
        start(user('a', 'one'), reply('b'), own())
        const before = held()

        expect(withdrawScheduledTurn(CONVERSATION, 'key/u', SCHEDULE)).toEqual({ ok: true })

        expect(ids()).toEqual(['a', 'b'])
        expect(held().record).toEqual(before.record)
        expect(held().turns[0]).toBe(before.turns[0])
        expect(saves).toBe(1)
    })

    test('removes the message from the middle and leaves the turns around it', () => {
        start(user('a', 'one'), own(), user('b', 'What is the weather?'), reply('c'))
        const before = held().turns

        expect(withdrawScheduledTurn(CONVERSATION, 'key/u', SCHEDULE)).toEqual({ ok: true })

        expect(held().turns).toEqual([before[0], before[2], before[3]])
    })

    test.each([
        ['another id', 'other/u', SCHEDULE],
        ['another slot', 'key/u', { ...SCHEDULE, slot: '2026-12-26T10:00' }],
        ['another schedule', 'key/u', { ...SCHEDULE, id: 'other' }],
        ['a turn the person wrote', 'typed', SCHEDULE],
        ['an assistant turn', 'b', SCHEDULE],
    ])('%s: nothing is assigned', (_name, turnId, scheduled) => {
        start(user('typed', 'one'), reply('b'), own())
        const list = DBState.db.utilityConversations

        expect(withdrawScheduledTurn(CONVERSATION, turnId, scheduled)).toEqual({ ok: false, reason: 'absent' })

        expect(DBState.db.utilityConversations).toBe(list)
        expect(saves).toBe(0)
    })

    test('a turn of another role that carries the schedule mark stays', () => {
        start(user('a', 'one'), { ...reply('marked'), sched: { ...SCHEDULE } })

        expect(withdrawScheduledTurn(CONVERSATION, 'marked', SCHEDULE)).toEqual({ ok: false, reason: 'absent' })

        expect(ids()).toEqual(['a', 'marked'])
    })

    test('every other turn keeps its file-context mark and is the same object', () => {
        start(user('a', 'one', { fileCtx: 'task' }), own(), user('b', 'two', { fileCtx: 'ctx' }), user('c', 'three'))
        const before = held().turns

        withdrawScheduledTurn(CONVERSATION, 'key/u', SCHEDULE)

        expect(held().turns.map((turn) => turn.fileCtx)).toEqual(['task', 'ctx', undefined])
        expect(held().turns[0]).toBe(before[0])
        expect(held().turns[1]).toBe(before[2])
        expect(held().turns[2]).toBe(before[3])
    })

    test('a read-only conversation is refused and nothing is assigned', () => {
        start(user('a', 'one'), own())
        held().record.req = ['a-newer-need']
        const before = held()

        expect(withdrawScheduledTurn(CONVERSATION, 'key/u', SCHEDULE)).toEqual({ ok: false, reason: 'read-only' })

        expect(held()).toBe(before)
        expect(ids()).toEqual(['a', 'key/u'])
        expect(saves).toBe(0)
    })

    test('an answered message stays', () => {
        start(own(), reply('b'))

        expect(withdrawScheduledTurn(CONVERSATION, 'key/u', SCHEDULE)).toEqual({ ok: false, reason: 'absent' })

        expect(ids()).toEqual(['key/u', 'b'])
    })

    test('a deleted or unknown conversation is left alone', () => {
        start(own())
        deleteConversation(CONVERSATION)
        const list = DBState.db.utilityConversations
        saves = 0

        expect(withdrawScheduledTurn(CONVERSATION, 'key/u', SCHEDULE)).toEqual({ ok: false, reason: 'absent' })
        expect(withdrawScheduledTurn('none', 'key/u', SCHEDULE)).toEqual({ ok: false, reason: 'absent' })

        expect(DBState.db.utilityConversations).toBe(list)
        expect(saves).toBe(0)
    })

    test('a compaction that ends at the message moves to the turn before it and keeps its summary', () => {
        start(user('a', 'one'), reply('b'), own(), user('c', 'later'))
        compact('key/u')

        withdrawScheduledTurn(CONVERSATION, 'key/u', SCHEDULE)

        expect(held().record.compaction).toEqual({ summary: 'S', through: 'b', createdAt: 5, modelKey: 'm', extra: 1 })
        expect(readCompaction(held())?.summary).toBe('S')
    })

    test('a compaction that covered only the message goes with it', () => {
        start(own(), user('c', 'later'))
        compact('key/u')

        withdrawScheduledTurn(CONVERSATION, 'key/u', SCHEDULE)

        expect(Object.hasOwn(held().record, 'compaction')).toBe(false)
        expect(ids()).toEqual(['c'])
    })

    test('a compaction that ends elsewhere is untouched', () => {
        start(user('a', 'one'), own())
        compact('a')
        const before = held().record

        withdrawScheduledTurn(CONVERSATION, 'key/u', SCHEDULE)

        expect(held().record).toEqual(before)
    })
})
