/**
 * The reminder cards of an assistant turn (R-T40, R-T41): the settle stores every card pending, the store2 round trip keeps
 * the member, the turn bound keeps the cards and cuts content first, and the outcome writer moves only a pending card to
 * confirmed or dismissed. Guards of a new rule; evidence is the mutants they kill. Real writer and real codec.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { DBState } from '../../../../stores.svelte'
import { utf8Length } from '../../../../storage/store2/codec/normalize'
import { canonicalJson } from '../../../../storage/store2/format/canonicalJson'
import { assembled, conversation as codecConversation, dbWith, plain, turn as codecTurn } from '../../../../storage/tests/store2/conversationFixtures'
import { encodeWith } from '../../../../storage/tests/store2/codecFixtures'
import { turnBudget, turnBytes, type Conversation, type Placeholder, type Turn } from '../conversationModel'
import {
    createConversation, deleteConversation, getSavedConversation, newConversationRecord, resetConversationWriter, setConversationHooks, settleAssistantTurn, storedAssistantTurn,
    writeReminderCardOutcome,
} from '../conversationStore'
import {
    effectiveOutcome, readReminderCards, reminderCardsMember, REMINDER_CARD_RESERVE_BYTES, type ReminderCard,
} from '../reminderCards'

type Db = { utilityConversations?: Array<Conversation | Placeholder> }
const db = () => DBState.db as unknown as Db
const saveNow = vi.fn()

const card = (n: number, extra: Partial<ReminderCard> = {}): ReminderCard => ({
    n, reminderId: `rid-${n}`, text: `Call ${n}`, date: '2026-06-11', h: 9, m: 30, zone: 'Asia/Seoul', state: 'pending', ...extra,
})
const turn = (id: string, role: 'user' | 'assistant', content: string, extra: Partial<Turn> = {}): Turn => ({ id, role, content, at: 1000, ...(role === 'assistant' ? { state: 'done' } : {}), ...extra })
const conversation = (id: string, turns: Turn[], record: Partial<Conversation['record']> = {}): Conversation => ({
    id, record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: id, at: 1 }), ...record }, turns,
})
const seed = (...list: Array<Conversation | Placeholder>): void => { db().utilityConversations = list }
const bytesOfList = (): string => canonicalJson(JSON.parse(JSON.stringify(db().utilityConversations)))
const cardsOf = (id = 'c1', turnId = 'a1'): ReminderCard[] => {
    const found = getSavedConversation(id)!.turns.find(item => item.id === turnId)!
    const read = readReminderCards(found)
    if (read.kind !== 'cards') {
        throw new Error(`the turn holds no readable cards (${read.kind})`)
    }
    return read.cards
}
const withCards = (member: unknown): Conversation => conversation('c1', [turn('u1', 'user', 'hi'), turn('a1', 'assistant', 'ok', { reminderCards: member })])
const PENDING = { v: 1, items: [{ n: 1, reminderId: 'rid-1', text: 'Call', date: '2026-06-11', h: 9, m: 30, zone: 'Asia/Seoul', state: 'pending' }] }

beforeEach(() => {
    DBState.db = {} as never
    saveNow.mockReset()
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: saveNow, fetchLogRedactor: () => (_field, text) => text })
})

afterEach(() => {
    setConversationHooks(null)
    resetConversationWriter()
})

describe('R-T40 the settle stores pending cards and the bound keeps them', () => {
    test('a run whose own copy says confirmed or dismissed still stores every card pending, with no decision (MR26)', () => {
        const member = reminderCardsMember([card(1, { state: 'confirmed', decidedAt: 5 }), card(2, { state: 'dismissed', decidedAt: 6 })])
        expect(member).toEqual({
            v: 1,
            items: [
                { n: 1, reminderId: 'rid-1', text: 'Call 1', date: '2026-06-11', h: 9, m: 30, zone: 'Asia/Seoul', state: 'pending' },
                { n: 2, reminderId: 'rid-2', text: 'Call 2', date: '2026-06-11', h: 9, m: 30, zone: 'Asia/Seoul', state: 'pending' },
            ],
        })
        createConversation(conversation('c1', [turn('u1', 'user', 'hi')]))
        expect(settleAssistantTurn('c1', turn('a1', 'assistant', 'done', { reminderCards: member }), 0).ok).toBe(true)
        expect(cardsOf().map(item => item.state)).toEqual(['pending', 'pending'])
    })

    test('the member survives the store2 round trip and reads back the same cards', () => {
        const member = reminderCardsMember([card(1), card(2)])
        const stored = storedAssistantTurn(turn('a1', 'assistant', 'done', { reminderCards: member }), 0)
        const source = dbWith([codecConversation('c1', [codecTurn('u1', 'user', 'hi'), stored as never])])
        const read = assembled(encodeWith(source))
        expect(plain(read)).toEqual(plain(source.utilityConversations))
        expect(readReminderCards((read[0].turns as Turn[])[1])).toEqual({ kind: 'cards', cards: [card(1), card(2)] })
    })

    test('three maximal cards at the 16 KiB limit: the cards stay whole, the content is cut, the reserve is held (MR27)', () => {
        const limit = 16 * 1024
        const maximal = (n: number): ReminderCard => card(n, { text: '"'.repeat(500), zone: 'America/Argentina/ComodRivadavia' })
        const member = reminderCardsMember([maximal(1), maximal(2), maximal(3)])
        const stored = storedAssistantTurn(turn('a1', 'assistant', 'x'.repeat(40_000), { reminderCards: member }), limit)

        expect(stored.reminderCards).toEqual(member)
        expect(stored.truncated).toBe(true)
        expect(stored.content.length).toBeGreaterThan(0)
        expect(stored.content.length).toBeLessThan(40_000)
        expect(turnBytes(stored) + 3 * REMINDER_CARD_RESERVE_BYTES).toBeLessThanOrEqual(limit)
        expect(turnBytes(stored) + 3 * REMINDER_CARD_RESERVE_BYTES).toBeGreaterThan(limit - 16)
    })

    test('a turn that fits without the reserve but lies within the reserve of the budget is still cut (MR27 first check)', () => {
        const limit = 16 * 1024
        const member = reminderCardsMember([card(1), card(2), card(3)])
        const reserve = 3 * REMINDER_CARD_RESERVE_BYTES
        const base = turnBytes(turn('a1', 'assistant', '', { reminderCards: member }))
        const content = 'x'.repeat(turnBudget(limit) - base - 32)
        const fits = turn('a1', 'assistant', content, { reminderCards: member })
        expect(turnBytes(fits)).toBeLessThanOrEqual(turnBudget(limit))
        expect(turnBytes(fits) + reserve).toBeGreaterThan(turnBudget(limit))

        const stored = storedAssistantTurn(fits, limit)
        expect(stored.truncated).toBe(true)
        expect(stored.reminderCards).toEqual(member)
        expect(turnBytes(stored) + reserve).toBeLessThanOrEqual(turnBudget(limit))
    })

    test('an outcome write on a turn bounded at the limit never pushes it over (the reserve is enough)', () => {
        const limit = 16 * 1024
        const maximal = (n: number): ReminderCard => card(n, { text: '"'.repeat(500) })
        const stored = storedAssistantTurn(turn('a1', 'assistant', 'x'.repeat(40_000), { reminderCards: reminderCardsMember([maximal(1), maximal(2), maximal(3)]) }), limit)
        seed(conversation('c1', [turn('u1', 'user', 'hi'), stored]))
        for (const n of [1, 2, 3]) {
            expect(writeReminderCardOutcome('c1', 'a1', n, { state: n === 2 ? 'dismissed' : 'confirmed', decidedAt: 1_800_000_000_000 + n }).ok).toBe(true)
        }
        expect(turnBytes(getSavedConversation('c1')!.turns[1])).toBeLessThanOrEqual(limit)
    })

    test('a turn without cards is bounded exactly as before (no reserve)', () => {
        const limit = 4096
        const stored = storedAssistantTurn(turn('a1', 'assistant', 'y'.repeat(9000)), limit)
        expect(turnBytes(stored)).toBeLessThanOrEqual(limit)
        expect(turnBytes(stored)).toBeGreaterThan(limit - 8)
    })
})

describe('R-T41 the outcome writer', () => {
    test('pending to confirmed and pending to dismissed write the state and the time, and keep every other card', () => {
        seed(withCards({ v: 1, items: [PENDING.items[0], { ...PENDING.items[0], n: 2, reminderId: 'rid-2' }] }))
        expect(writeReminderCardOutcome('c1', 'a1', 2, { state: 'confirmed', decidedAt: 77 })).toEqual({ ok: true })
        expect(writeReminderCardOutcome('c1', 'a1', 1, { state: 'dismissed', decidedAt: 88 })).toEqual({ ok: true })
        expect(cardsOf()).toMatchObject([{ n: 1, state: 'dismissed', decidedAt: 88 }, { n: 2, state: 'confirmed', decidedAt: 77 }])
        expect(saveNow).not.toHaveBeenCalled()
    })

    test('unknown members at any depth are kept: the member, each card, and the turn', () => {
        const member = { v: 1, items: [{ ...PENDING.items[0], future: { deep: [1, { x: 2 }] } }], more: { k: 1 } }
        seed(conversation('c1', [turn('u1', 'user', 'hi'), turn('a1', 'assistant', 'ok', { reminderCards: member, turnExtra: { z: [1] } })]))
        expect(writeReminderCardOutcome('c1', 'a1', 1, { state: 'confirmed', decidedAt: 5 }).ok).toBe(true)
        const written = getSavedConversation('c1')!.turns[1]
        expect(written.reminderCards).toEqual({ v: 1, items: [{ ...PENDING.items[0], future: { deep: [1, { x: 2 }] }, state: 'confirmed', decidedAt: 5 }], more: { k: 1 } })
        expect(written.turnExtra).toEqual({ z: [1] })
    })

    test.each([
        ['confirmed to dismissed (MR28)', { state: 'confirmed', decidedAt: 1 }, 'dismissed'],
        ['confirmed to confirmed', { state: 'confirmed', decidedAt: 1 }, 'confirmed'],
        ['dismissed to confirmed', { state: 'dismissed', decidedAt: 1 }, 'confirmed'],
    ] as const)('%s is refused and the bytes are unchanged', (_name, stored, next) => {
        seed(withCards({ v: 1, items: [{ ...PENDING.items[0], ...stored }] }))
        const before = bytesOfList()
        const listBefore = db().utilityConversations
        expect(writeReminderCardOutcome('c1', 'a1', 1, { state: next, decidedAt: 9 })).toEqual({ ok: false, reason: 'not-pending' })
        expect(db().utilityConversations).toBe(listBefore)
        expect(bytesOfList()).toBe(before)
    })

    test('a v:2 member and a malformed member are refused and never rewritten (MR29)', () => {
        for (const member of [{ v: 2, items: PENDING.items, extra: true }, { v: 1, items: [{ n: 1 }] }, 'garbage', { v: 1, items: 'x' }]) {
            seed(withCards(member))
            const before = bytesOfList()
            expect(writeReminderCardOutcome('c1', 'a1', 1, { state: 'confirmed', decidedAt: 9 })).toEqual({ ok: false, reason: 'unreadable' })
            expect(bytesOfList()).toBe(before)
        }
    })

    test('a missing conversation, a placeholder, a missing turn, a user turn and a missing card are refused', () => {
        const placeholder: Placeholder = { id: 'p1', storedEntry: { id: 'p1' }, cause: 'damaged' }
        seed(withCards(PENDING), placeholder)
        const before = bytesOfList()
        const write = (id: string, turnId: string, n: number) => writeReminderCardOutcome(id, turnId, n, { state: 'confirmed', decidedAt: 9 })
        expect(write('nope', 'a1', 1)).toEqual({ ok: false, reason: 'absent' })
        expect(write('p1', 'a1', 1)).toEqual({ ok: false, reason: 'absent' })
        expect(write('c1', 'zz', 1)).toEqual({ ok: false, reason: 'no-turn' })
        expect(write('c1', 'u1', 1)).toEqual({ ok: false, reason: 'no-turn' })
        expect(write('c1', 'a1', 2)).toEqual({ ok: false, reason: 'no-card' })
        expect(bytesOfList()).toBe(before)
    })

    test('a turn without a cards member has no card to answer', () => {
        seed(conversation('c1', [turn('u1', 'user', 'hi'), turn('a1', 'assistant', 'ok')]))
        expect(writeReminderCardOutcome('c1', 'a1', 1, { state: 'confirmed', decidedAt: 9 })).toEqual({ ok: false, reason: 'no-card' })
    })

    test('a conversation of a newer mode is read-only: refused, bytes unchanged', () => {
        seed(conversation('c1', [turn('u1', 'user', 'hi'), turn('a1', 'assistant', 'ok', { reminderCards: PENDING })], { mode: 'future-mode' }))
        const before = bytesOfList()
        expect(writeReminderCardOutcome('c1', 'a1', 1, { state: 'confirmed', decidedAt: 9 })).toEqual({ ok: false, reason: 'read-only' })
        expect(bytesOfList()).toBe(before)
    })

    test('a conversation deleted in this session is refused (tombstone)', () => {
        seed(withCards(PENDING))
        expect(deleteConversation('c1')).toBe(true)
        seed(withCards(PENDING))
        expect(writeReminderCardOutcome('c1', 'a1', 1, { state: 'confirmed', decidedAt: 9 })).toEqual({ ok: false, reason: 'absent' })
    })

    test('copy-on-write: the previous list and turn objects are untouched', () => {
        const held = withCards(PENDING)
        seed(held)
        const turnBefore = held.turns[1]
        const listBefore = db().utilityConversations
        expect(writeReminderCardOutcome('c1', 'a1', 1, { state: 'dismissed', decidedAt: 3 }).ok).toBe(true)
        expect(db().utilityConversations).not.toBe(listBefore)
        expect(held.turns[1]).toBe(turnBefore)
        expect(utf8Length(canonicalJson(JSON.parse(JSON.stringify(turnBefore))))).toBe(utf8Length(canonicalJson(JSON.parse(JSON.stringify(withCards(PENDING).turns[1])))))
        expect(readReminderCards(turnBefore)).toMatchObject({ kind: 'cards', cards: [{ state: 'pending' }] })
    })
})

describe('the read rule and the effective outcome', () => {
    test('absent reads none; v1 reads cards; another version or a malformed member reads newer', () => {
        expect(readReminderCards(turn('a1', 'assistant', ''))).toEqual({ kind: 'none' })
        expect(readReminderCards(turn('a1', 'assistant', '', { reminderCards: PENDING }))).toMatchObject({ kind: 'cards' })
        for (const member of [{ v: 2, items: [] }, null, 'x', { v: 1 }, { v: 1, items: [{ ...PENDING.items[0], state: 'snoozed' }] }, { v: 1, items: [PENDING.items[0], PENDING.items[0]] }]) {
            expect(readReminderCards(turn('a1', 'assistant', '', { reminderCards: member }))).toEqual({ kind: 'newer' })
        }
    })

    test('only the list says a reminder exists (MR73)', () => {
        expect(effectiveOutcome(card(1), true)).toBe('confirmed')
        expect(effectiveOutcome(card(1, { state: 'dismissed' }), true)).toBe('confirmed')
        expect(effectiveOutcome(card(1, { state: 'confirmed' }), false)).toBe('confirmed-removed')
        expect(effectiveOutcome(card(1, { state: 'dismissed' }), false)).toBe('dismissed')
        expect(effectiveOutcome(card(1), false)).toBe('pending')
        expect(effectiveOutcome(card(1), false, true)).toBe('expired')
        expect(effectiveOutcome(card(1, { state: 'dismissed' }), false, true)).toBe('dismissed')
    })
})
