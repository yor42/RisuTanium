/**
 * The used-memory member of a stored assistant turn: its read rules, its build, the trim that never shortens the reply, and
 * the retry without the member at both store guards. Every fixture goes through the real writers (`createConversation`,
 * `appendUserTurn`, `settleAssistantTurn`, `saveUnsavedWhole`, `writeReminderCardOutcome`) and the real builders
 * (`usedMemoryMember`, `reminderCardsMember`). MOCKED: `DBState` only.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { worstCaseEntry } from '../../../../storage/store2/codec/conversations'
import { utf8Length } from '../../../../storage/store2/codec/normalize'
import { canonicalJson } from '../../../../storage/store2/format/canonicalJson'
import { DBState } from '../../../../stores.svelte'
import type { RecalledItem } from '../../memory/memoryRecall'
import type { MemoryReader } from '../../memory/memorySources'
import { turnBytes, type Conversation, type Turn } from '../conversationModel'
import {
    appendUserTurn, createConversation, getSavedConversation, newConversationRecord, resetConversationWriter, saveUnsavedWhole, setConversationHooks,
    setConversationWriterParams, settleAssistantTurn, storedAssistantTurn, writeReminderCardOutcome,
} from '../conversationStore'
import { REMINDER_CARD_RESERVE_BYTES, readReminderCards, reminderCardsMember } from '../reminderCards'
import { fitUsedMemory, readUsedMemory, usedMemoryMember, USED_MEMORY_KEY, type UsedMemoryMember } from '../usedMemory'

type Db = { utilityConversations?: Conversation[] }
const db = () => DBState.db as unknown as Db

const reader: MemoryReader = { owner: { kind: 'assistant', assistantId: 'a-1' }, place: { kind: 'workspace', id: 'w1' } }

const noteItem = (id: string): RecalledItem => ({ kind: 'note', noteId: id, rawHash: `hash-${id}`, text: `TEXT-SECRET-${id}` })
const turnItem = (conversationId: string, turnId: string): RecalledItem => ({ kind: 'turn', conversationId, turnId, role: 'user', rawHash: `hash-${turnId}`, text: `TEXT-SECRET-${turnId}` })

/** Survivors in rank order: a personal note, a chat of the reader's own place, and a chat of another place. */
const survivors: RecalledItem[] = [noteItem('n1'), turnItem('c-same', 't-same'), turnItem('c-other', 't-other'), noteItem('n2'), turnItem('c-last', 't-last')]
const crosses = (item: RecalledItem): boolean => item.kind === 'note' || item.conversationId === 'c-other'

const turn = (id: string, role: 'user' | 'assistant', content: string, extra: Partial<Turn> = {}): Turn => ({ id, role, content, at: 1000, ...(role === 'assistant' ? { state: 'done' } : {}), ...extra })

const card = { n: 1, reminderId: 'r1', text: 'call', date: '2026-01-02', h: 9, m: 30, zone: 'UTC', state: 'pending' as const }

beforeEach(() => {
    DBState.db = {} as never
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: () => { }, fetchLogRedactor: () => (_field, text) => text })
})

afterEach(() => {
    setConversationHooks(null)
    resetConversationWriter()
})

describe('T15 the member records ids and hashes only, with the crossing marks', () => {
    test('items follow the survivors in rank order; x marks a crossing; cross counts them; no text is stored', () => {
        const member = usedMemoryMember(reader, survivors, crosses)

        expect(member).toEqual({
            v: 1,
            owner: { kind: 'assistant', assistantId: 'a-1' },
            total: 5,
            cross: 3,
            items: [
                { k: 'note', id: 'n1', h: 'hash-n1', x: 1 },
                { k: 'turn', c: 'c-same', t: 't-same', h: 'hash-t-same' },
                { k: 'turn', c: 'c-other', t: 't-other', h: 'hash-t-other', x: 1 },
                { k: 'note', id: 'n2', h: 'hash-n2', x: 1 },
                { k: 'turn', c: 'c-last', t: 't-last', h: 'hash-t-last' },
            ],
        })
        expect(JSON.stringify(member)).not.toContain('TEXT-SECRET')
    })

    test('cross is left out when nothing crosses, and x is absent on same-place items', () => {
        const member = usedMemoryMember(reader, [turnItem('c-same', 't-same')], () => false)

        expect(Object.hasOwn(member, 'cross')).toBe(false)
        expect(member.items).toEqual([{ k: 'turn', c: 'c-same', t: 't-same', h: 'hash-t-same' }])
    })
})

describe('T19 the read rules', () => {
    const asTurn = (member: unknown): Turn => turn('a', 'assistant', 'r', { [USED_MEMORY_KEY]: member })
    const good = { v: 1, owner: { kind: 'assistant', assistantId: 'a-1' }, total: 2, items: [{ k: 'note', id: 'n1', h: 'x' }] }

    test('absent reads none; a v1 member with a known owner reads a list', () => {
        expect(readUsedMemory(turn('a', 'assistant', 'r'))).toEqual({ kind: 'none' })
        expect(readUsedMemory(asTurn(good))).toEqual({ kind: 'list', member: good })
    })

    test('a casual member reads as casual, not newer, and keeps its unknown item keys', () => {
        const casual = { v: 1, owner: { kind: 'casual' }, total: 1, cross: 1, items: [{ k: 'turn', c: 'c', t: 't', h: 'h', x: 1 }] }

        expect(readUsedMemory(asTurn(casual))).toEqual({ kind: 'list', member: casual })
        expect(readUsedMemory(asTurn({ ...casual, owner: { kind: 'casual', extra: 1 } }))).toEqual({ kind: 'list', member: casual })
    })

    test('a casual reader builds a casual member', () => {
        const member = usedMemoryMember({ owner: { kind: 'casual' }, place: { kind: 'none' } }, [{ kind: 'turn', conversationId: 'c', turnId: 't', role: 'user', rawHash: 'h', text: 'x' }], () => false)

        expect(member.owner).toEqual({ kind: 'casual' })
        expect(member.total).toBe(1)
    })

    test('an item of an unknown kind is skipped and the member still reads as a list; unknown keys of a known item are kept', () => {
        const read = readUsedMemory(asTurn({
            ...good,
            items: [{ k: 'future', id: 'z', h: 'q' }, { k: 'turn', c: 'c', t: 't', h: 'h', later: { deep: [1] } }, { k: 'note', id: 'n1', h: 'x', x: 1 }],
        }))

        expect(read).toEqual({
            kind: 'list',
            member: { ...good, items: [{ k: 'turn', c: 'c', t: 't', h: 'h', later: { deep: [1] } }, { k: 'note', id: 'n1', h: 'x', x: 1 }] },
        })
    })

    test.each([
        ['another version', { ...good, v: 2 }],
        ['an unknown owner kind', { ...good, owner: { kind: 'casual-future' } }],
        ['an owner without an id', { ...good, owner: { kind: 'assistant' } }],
        ['no items array', { ...good, items: 'x' }],
        ['a total that is not a count', { ...good, total: -1 }],
        ['a text value', 'x'],
        ['an array', []],
        ['null', null],
    ])('%s reads newer', (_name, member) => {
        expect(readUsedMemory(asTurn(member))).toEqual({ kind: 'newer' })
    })

    test('a newer member passes through storedAssistantTurn unchanged and is never trimmed', () => {
        const newer = { v: 2, owner: { kind: 'assistant', assistantId: 'a-1' }, total: 9, items: Array.from({ length: 40 }, (_, index) => ({ k: 'note', id: `n${index}`, h: 'x' })) }

        const stored = storedAssistantTurn(asTurn(newer), 0)

        expect(stored[USED_MEMORY_KEY]).toEqual(newer)
    })

    test('the member survives the outcome write of a reminder card on the same turn, byte for byte', () => {
        const member = usedMemoryMember(reader, survivors, crosses)
        expect(createConversation({ id: 'c1', record: newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: 'q', at: 1 }), turns: [] }).ok).toBe(true)
        expect(appendUserTurn('c1', turn('u1', 'user', 'q'), null).ok).toBe(true)
        expect(settleAssistantTurn('c1', turn('a1', 'assistant', 'reply', { reminderCards: reminderCardsMember([card]), [USED_MEMORY_KEY]: member }), 0).ok).toBe(true)
        const before = JSON.stringify(getSavedConversation('c1')!.turns[1][USED_MEMORY_KEY])

        expect(writeReminderCardOutcome('c1', 'a1', 1, { state: 'confirmed', decidedAt: 5 })).toEqual({ ok: true })

        const after = getSavedConversation('c1')!.turns[1]
        expect(JSON.stringify(after[USED_MEMORY_KEY])).toBe(before)
        expect(readReminderCards(after)).toMatchObject({ kind: 'cards' })
    })
})

describe('T17 the trim: the reply wins and the kept items are the maximal rank-order prefix', () => {
    const longReply = 'reply text '.repeat(40)
    const member: UsedMemoryMember = usedMemoryMember(reader, survivors, crosses)
    const withoutMember = (limit: number, content = longReply, extra: Partial<Turn> = {}) => storedAssistantTurn(turn('a1', 'assistant', content, extra), limit)
    const withKeep = (bounded: Turn, keep: number): Turn => ({ ...bounded, [USED_MEMORY_KEY]: { ...member, items: member.items.slice(0, keep) } })

    test.each([0, 1, 2, 3, 4, 5])('a limit that fits exactly %i items keeps exactly that prefix, whole content, total and cross untouched', (keep) => {
        const bounded = withoutMember(100_000)
        const limit = turnBytes(withKeep(bounded, keep))

        const stored = storedAssistantTurn(turn('a1', 'assistant', longReply, { [USED_MEMORY_KEY]: member }), limit)

        expect(stored.content).toBe(longReply)
        expect(stored.content).toBe(withoutMember(limit).content)
        const read = readUsedMemory(stored)
        expect(read.kind).toBe('list')
        const kept = (read as { member: UsedMemoryMember }).member
        expect(kept.items).toEqual(member.items.slice(0, keep))
        expect(kept.total).toBe(5)
        expect(kept.cross).toBe(3)
    })

    test('a trim that drops every crossing item still records cross from before the trim', () => {
        const crossingLast = usedMemoryMember(reader, [turnItem('c-same', 't1'), turnItem('c-other', 't2')], (item) => item.kind === 'turn' && item.conversationId === 'c-other')
        const bounded = withoutMember(100_000)
        const limit = turnBytes({ ...bounded, [USED_MEMORY_KEY]: { ...crossingLast, items: crossingLast.items.slice(0, 1) } })

        const kept = (readUsedMemory(storedAssistantTurn(turn('a1', 'assistant', longReply, { [USED_MEMORY_KEY]: crossingLast }), limit)) as { member: UsedMemoryMember }).member

        expect(kept.items).toHaveLength(1)
        expect(kept.items.some((item) => item.x === 1)).toBe(false)
        expect(kept.cross).toBe(1)
        expect(kept.total).toBe(2)
    })

    test('when not even an empty list fits, the key is omitted and the content is exactly the no-member content', () => {
        const limit = turnBytes(withoutMember(100_000))

        const stored = storedAssistantTurn(turn('a1', 'assistant', longReply, { [USED_MEMORY_KEY]: member }), limit)

        expect(Object.hasOwn(stored, USED_MEMORY_KEY)).toBe(false)
        expect(stored).toEqual(withoutMember(limit))
    })

    test('a reply already cut to the budget keeps the identical cut with a member offered', () => {
        const huge = 'long reply '.repeat(500)
        const limit = 1500

        const stored = storedAssistantTurn(turn('a1', 'assistant', huge, { [USED_MEMORY_KEY]: member }), limit)

        expect(stored.content).toBe(withoutMember(limit, huge).content)
        expect(stored.truncated).toBe(true)
        expect(turnBytes(stored)).toBeLessThanOrEqual(limit)
    })

    test('the reminder reserve is held back: the stored turn plus 64 bytes per card stays within the budget', () => {
        const cards = reminderCardsMember([card, { ...card, n: 2, reminderId: 'r2' }])
        const bounded = withoutMember(100_000, longReply, { reminderCards: cards })
        const limit = turnBytes(withKeep(bounded, 2)) + 2 * REMINDER_CARD_RESERVE_BYTES

        const stored = storedAssistantTurn(turn('a1', 'assistant', longReply, { reminderCards: cards, [USED_MEMORY_KEY]: member }), limit)

        expect(turnBytes(stored) + 2 * REMINDER_CARD_RESERVE_BYTES).toBeLessThanOrEqual(limit)
        expect((readUsedMemory(stored) as { member: UsedMemoryMember }).member.items).toEqual(member.items.slice(0, 2))
        expect(stored.content).toBe(longReply)
    })

    test('fitUsedMemory never changes the bounded turn other than adding the key', () => {
        const bounded = withoutMember(100_000)

        const fitted = fitUsedMemory(bounded, member, 100_000)

        const { [USED_MEMORY_KEY]: added, ...rest } = fitted
        expect(rest).toEqual(bounded)
        expect(added).toEqual(member)
    })
})

describe('T18 a refusal at either store guard is retried without the member', () => {
    /**
     * A page holds two entries and the list allows one page, so two conversations are measured by entry size. The chunk cap
     * is the size of the list the reply makes without a member: the member alone pushes the reply into a second chunk, and
     * the larger entry then needs a second page.
     */
    function edge(): { member: UsedMemoryMember, plainReply: Turn, user: Turn, cap: number } {
        const member = usedMemoryMember(reader, survivors, crosses)
        const user = turn('u1', 'user', 'q')
        const plainReply = storedAssistantTurn(turn('a1', 'assistant', 'reply'), 0)
        const cap = utf8Length(canonicalJson([user, plainReply]))
        return { member, plainReply, user, cap }
    }

    function seedEdge(cap: number): void {
        const entries = [worstCaseEntry('other', 1), worstCaseEntry('c1', 1)]
        const body = 26 + entries.reduce((sum, entry) => sum + utf8Length(canonicalJson(entry)), 0) + 1
        setConversationWriterParams({ chunkCapBytes: cap, pageEntries: 2, pageCapBytes: body, maxPages: 1 })
        expect(createConversation({ id: 'other', record: newConversationRecord({ workspaceId: null, preset: null, firstText: 'o', at: 1 }), turns: [] }).ok).toBe(true)
    }

    test('settle: the reply with the member would need a page past the limit; it is stored without the member and the answer is ok', () => {
        const { member, user, cap } = edge()
        seedEdge(cap)
        expect(createConversation({ id: 'c1', record: newConversationRecord({ workspaceId: null, preset: null, firstText: 'q', at: 1 }), turns: [] }).ok).toBe(true)
        expect(appendUserTurn('c1', user, null).ok).toBe(true)
        // The control: the same reply without a member is accepted under these parameters.
        expect(settleAssistantTurn('c1', turn('a1', 'assistant', 'reply'), 0).ok).toBe(true)
        db().utilityConversations = db().utilityConversations!.map((item) => item.id === 'c1' ? { ...item, turns: [user] } : item)

        const result = settleAssistantTurn('c1', turn('a1', 'assistant', 'reply', { [USED_MEMORY_KEY]: member }), 0)

        expect(result).toEqual({ ok: true })
        const stored = getSavedConversation('c1')!.turns
        expect(stored.map((item) => item.id)).toEqual(['u1', 'a1'])
        expect(Object.hasOwn(stored[1], USED_MEMORY_KEY)).toBe(false)
        expect(stored[1].content).toBe('reply')
    })

    test('a guard refusal with no member in play is still refused, and a member-carrying settle into an absent chat answers absent', () => {
        const { member, cap } = edge()
        setConversationWriterParams({ chunkCapBytes: cap, pageEntries: 1, pageCapBytes: 10, maxPages: 1 })
        expect(createConversation({ id: 'other', record: newConversationRecord({ workspaceId: null, preset: null, firstText: 'o', at: 1 }), turns: [] }).ok).toBe(true)
        expect(createConversation({ id: 'c2', record: newConversationRecord({ workspaceId: null, preset: null, firstText: 'q', at: 1 }), turns: [] })).toEqual({ ok: false, reason: 'too-many-pages' })
        expect(settleAssistantTurn('absent', turn('a1', 'assistant', 'reply', { [USED_MEMORY_KEY]: member }), 0)).toEqual({ ok: false, reason: 'absent' })
    })

    test('save-whole: every assistant turn drops its member when the whole conversation would not fit, and the answer is ok', () => {
        const { member, user, plainReply, cap } = edge()
        seedEdge(cap)
        const withMember = storedAssistantTurn(turn('a1', 'assistant', 'reply', { [USED_MEMORY_KEY]: member }), 0)
        expect(Object.hasOwn(withMember, USED_MEMORY_KEY)).toBe(true)

        const result = saveUnsavedWhole({
            id: 'c1',
            record: newConversationRecord({ workspaceId: null, preset: null, firstText: 'q', at: 1 }),
            turns: [user, withMember],
        })

        expect(result).toEqual({ ok: true })
        expect(getSavedConversation('c1')!.turns).toEqual([user, plainReply])
    })

    test('save-whole without any member that does not fit is refused as before', () => {
        const { user, cap } = edge()
        seedEdge(cap)
        setConversationWriterParams({ chunkCapBytes: cap, pageEntries: 1, pageCapBytes: 10, maxPages: 1 })

        expect(saveUnsavedWhole({ id: 'c1', record: newConversationRecord({ workspaceId: null, preset: null, firstText: 'q', at: 1 }), turns: [user] })).toEqual({ ok: false, reason: 'too-many-pages' })
    })

    test('save-whole keeps a member that fits, trimmed by the same rule as a settle', () => {
        const { member, user } = edge()
        const bounded = storedAssistantTurn(turn('a1', 'assistant', 'reply'), 0)
        const limit = turnBytes({ ...bounded, [USED_MEMORY_KEY]: { ...member, items: member.items.slice(0, 2) } })
        const stored = storedAssistantTurn(turn('a1', 'assistant', 'reply', { [USED_MEMORY_KEY]: member }), limit)

        expect(saveUnsavedWhole({ id: 'c1', record: newConversationRecord({ workspaceId: null, preset: null, firstText: 'q', at: 1 }), turns: [user, stored] })).toEqual({ ok: true })

        const read = readUsedMemory(getSavedConversation('c1')!.turns[1])
        expect((read as { member: UsedMemoryMember }).member.items).toHaveLength(2)
        expect((read as { member: UsedMemoryMember }).member.total).toBe(5)
    })
})
