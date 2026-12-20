/**
 * `importScheduledPair` (A1-T19, A1-T27): a host-stored reply lands as one user turn and one assistant turn in one assignment of
 * the saved list; either turn id already present is `exists` and changes nothing. The database is a plain object here.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { DBState } from '../../../stores.svelte'
import type { Conversation, Placeholder, Turn } from './conversationModel'
import {
    getSavedConversation, importScheduledPair, newConversationRecord, resetConversationWriter, setConversationHooks,
} from './conversationStore'

type Db = { utilityConversations?: Array<Conversation | Placeholder> }
const db = () => DBState.db as unknown as Db

const user = (id = 'rk/u'): Turn => ({ id, role: 'user', content: 'ping', at: 1000, sched: { id: 'r1', slot: '2026-12-19T07:00' } })
const assistant = (id = 'rk/a'): Turn => ({ id, role: 'assistant', content: 'pong', at: 2000, state: 'done' })

function conversation(id: string, turns: Turn[] = []): Conversation {
    return { id, record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: id, at: 1 }), updatedAt: 10 }, turns }
}

beforeEach(() => {
    DBState.db = {} as never
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: vi.fn(), fetchLogRedactor: () => (_field, text) => text })
})

afterEach(() => {
    setConversationHooks(null)
    resetConversationWriter()
})

describe('importScheduledPair', () => {
    test('appends both turns in one assignment, user turn first with its sched marker and the slot time, and leaves the old objects alone', () => {
        const held = conversation('c1', [{ id: 't0', role: 'user', content: 'earlier', at: 5 }])
        db().utilityConversations = [held]
        const listBefore = db().utilityConversations
        let assignments = 0
        let list = db().utilityConversations
        Object.defineProperty(db(), 'utilityConversations', {
            configurable: true,
            get: () => list,
            set: (next: Array<Conversation | Placeholder>) => { assignments += 1; list = next },
        })

        expect(importScheduledPair('c1', user(), assistant(), { id: 'p1', name: 'P' }, 0)).toEqual({ ok: true })

        expect(assignments).toBe(1)
        expect(list).not.toBe(listBefore)
        const saved = getSavedConversation('c1')!
        expect(saved.turns.map(turn => turn.id)).toEqual(['t0', 'rk/u', 'rk/a'])
        expect(saved.turns[1]).toMatchObject({ role: 'user', content: 'ping', at: 1000, sched: { id: 'r1', slot: '2026-12-19T07:00' } })
        expect(saved.turns[2]).toMatchObject({ role: 'assistant', content: 'pong', state: 'done' })
        expect(saved.record.preset).toEqual({ id: 'p1', name: 'P' })
        expect(held.turns).toHaveLength(1)
    })

    test('either turn id already present is exists and nothing is assigned', () => {
        for (const present of ['rk/u', 'rk/a']) {
            db().utilityConversations = [conversation('c1', [{ id: present, role: present === 'rk/u' ? 'user' : 'assistant', content: 'x', at: 1 }])]
            const listBefore = db().utilityConversations
            expect(importScheduledPair('c1', user(), assistant(), null, 0)).toEqual({ ok: false, reason: 'exists' })
            expect(db().utilityConversations).toBe(listBefore)
        }
    })

    test('a repeated import adds no second pair', () => {
        db().utilityConversations = [conversation('c1')]
        expect(importScheduledPair('c1', user(), assistant(), null, 0).ok).toBe(true)
        expect(importScheduledPair('c1', user(), assistant(), null, 0)).toEqual({ ok: false, reason: 'exists' })
        expect(getSavedConversation('c1')!.turns).toHaveLength(2)
    })

    test('an absent conversation is refused without a write', () => {
        db().utilityConversations = []
        expect(importScheduledPair('nope', user(), assistant(), null, 0)).toEqual({ ok: false, reason: 'absent' })
        expect(db().utilityConversations).toEqual([])
    })
})