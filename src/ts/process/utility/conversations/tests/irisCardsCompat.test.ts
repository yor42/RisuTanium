/**
 * The persisted `irisCards` member: its read states, its single outcome writer and the store2 frames a `.rtb` carries.
 * The compat rows pass on the base too (extras ride turns); the writer and reader rows are new behaviour. Members are built
 * the way the run builds them (`irisCardsMember`) and the frames the way `reminderCardsCompat` builds them.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { toPlainJson } from '../../../../storage/store2/codec/normalize'
import { canonicalJson } from '../../../../storage/store2/format/canonicalJson'
import { assembled, conversation as codecConversation, dbWith, plain, turn as codecTurn } from '../../../../storage/tests/store2/conversationFixtures'
import { roundTrip } from '../../../../storage/tests/store2/codecFixtures'
import { DBState } from '../../../../stores.svelte'
import { boundAssistantTurn, turnBytes, type Conversation, type Turn } from '../conversationModel'
import {
    getSavedConversation, newConversationRecord, resetConversationWriter, setConversationHooks, writeIrisCardOutcome, noteIrisCardLeft,
} from '../conversationStore'
import {
    decidedItem, IRIS_CARD_RESERVE_BYTES, IRIS_CARDS_KEY, IRIS_DECISIONS, irisCardReserve, irisCardsMember, pendingCount, readIrisCardShapes, singleParts, type IrisCardDraft,
    type IrisDecision, type PendingIrisItem,
} from '../irisCards'
import { fitUsedMemory, USED_MEMORY_KEY, type UsedMemoryMember } from '../usedMemory'

const draft = (n: number, over: Partial<IrisCardDraft> = {}): IrisCardDraft => ({
    tool: 'iris-propose-character-edit', target: { k: 'character', id: `cha-${n}` }, args: { description: `text ${n}` }, fp: `fp-${n}`, ...over,
})

const member = (...drafts: IrisCardDraft[]) => irisCardsMember(drafts)
const turnWith = (extra: Record<string, unknown>): Turn => ({ id: 'a1', role: 'assistant', content: 'x', at: 1, state: 'done', ...extra })

describe('the read states of the member', () => {
    test('absent reads as none; a member of this build reads as items, all pending', () => {
        expect(readIrisCardShapes(turnWith({}))).toEqual({ kind: 'none' })
        const read = readIrisCardShapes(turnWith({ [IRIS_CARDS_KEY]: member(draft(1), draft(2)) }))
        expect(read).toMatchObject({ kind: 'items' })
        expect(read.kind === 'items' && read.items.map((item) => [item.kind, item.n])).toEqual([['pending', 1], ['pending', 2]])
    })

    test('T16c a member with two items sharing n, a repeated or non-integer n, or another version reads newer', () => {
        const base = member(draft(1), draft(2)) as { items: Array<Record<string, unknown>> }
        const duplicate = { v: 1, items: [base.items[0], { ...base.items[1], n: 1 }] }
        for (const bad of [duplicate, { v: 1, items: [{ ...base.items[0], n: 1.5 }] }, { v: 1, items: [{ ...base.items[0], n: undefined }] }, { v: 2, items: [] }, { v: 1, items: {} }, 'text', { v: 1, items: ['x'] }]) {
            expect(readIrisCardShapes(turnWith({ [IRIS_CARDS_KEY]: bad })), JSON.stringify(bad)).toEqual({ kind: 'newer' })
        }
    })

    test('an unknown tool, an unknown target kind or a malformed item reads unknown with its n; a decided item reads decided', () => {
        const pending = readIrisCardShapes(turnWith({ [IRIS_CARDS_KEY]: member(draft(1)) }))
        const first = pending.kind === 'items' && pending.items[0].kind === 'pending' ? pending.items[0].item : null
        expect(first).not.toBeNull()
        const decided = decidedItem(first as PendingIrisItem, 'applied', 5)
        const read = readIrisCardShapes(turnWith({
            [IRIS_CARDS_KEY]: {
                v: 1,
                items: [
                    { n: 1, state: 'pending', tool: 'iris-propose-future', target: { k: 'character', id: 'a' }, args: {}, fp: 'f' },
                    { n: 2, state: 'pending', tool: 'iris-propose-character-edit', target: { k: 'new-character' }, args: {}, fp: 'f' },
                    { n: 3, state: 'pending', tool: 'iris-propose-character-edit', target: { k: 'character', id: 'a' } },
                    { ...decided, n: 4 },
                ],
            },
        }))
        expect(read.kind === 'items' && read.items.map((item) => item.kind)).toEqual(['unknown', 'unknown', 'unknown', 'decided'])
    })

    test('E1 every decision a writer produces reads back as decided, never unknown, with its stored (state, outcome) pair', () => {
        const pending = readIrisCardShapes(turnWith({ [IRIS_CARDS_KEY]: member(draft(1)) }))
        const item = pending.kind === 'items' && pending.items[0].kind === 'pending' ? pending.items[0].item : null
        for (const decision of Object.keys(IRIS_DECISIONS) as IrisDecision[]) {
            const decided = decidedItem(item as PendingIrisItem, decision, 7)
            expect({ state: decided.state, outcome: decided.outcome }).toEqual(IRIS_DECISIONS[decision])
            const read = readIrisCardShapes(turnWith({ [IRIS_CARDS_KEY]: { v: 1, items: [JSON.parse(JSON.stringify(decided))] } }))
            expect(read.kind === 'items' && read.items[0].kind, decision).toBe('decided')
        }
        expect(IRIS_DECISIONS.failed).toEqual({ state: 'refused', outcome: 'failed' })
        expect(IRIS_DECISIONS.unusable).toEqual({ state: 'refused', outcome: 'unusable' })
        expect(IRIS_DECISIONS.stale).toEqual({ state: 'stale', outcome: 'stale' })
    })

    test('T14 a decided item keeps parts and outcome and drops args, fp and every extra member', () => {
        const pending: PendingIrisItem = { n: 2, state: 'pending', tool: 'iris-propose-character-edit', target: { k: 'character', id: 'c' }, args: { creatorNotes: { text: 'x', language: 'ko' }, name: 'N', id: 'Alice' }, fp: 'secret-fp' }
        const decided = decidedItem({ ...pending, extra: 'kept?' } as PendingIrisItem, 'partial', 9)
        expect(decided).toEqual({
            n: 2, state: 'partial', at: 9, tool: 'iris-propose-character-edit', target: { k: 'character', id: 'c' },
            parts: { fields: [{ arg: 'name' }, { arg: 'creatorNotes', language: 'ko' }] }, outcome: 'partial',
        })
        expect(JSON.stringify(decided)).not.toContain('secret-fp')
        expect(JSON.stringify(decided)).not.toContain('kept?')
        expect(decidedItem({ ...pending, tool: 'iris-propose-lorebook-edit', args: { changes: [{}, {}, {}] } }, 'applied', 1).parts).toEqual({ list: 'globalLore', count: 3 })
        expect(decidedItem({ ...pending, tool: 'iris-propose-script-edit', args: { lua: 'x', edit: [{}], delete: [1, 2] } }, 'applied', 1).parts).toEqual({ lua: true, count: 3 })
    })
})

describe('the reserve', () => {
    test('T12 irisCardReserve holds 128 bytes per readable item, none for a newer member, and boundAssistantTurn keeps it free', () => {
        expect(irisCardReserve(turnWith({}))).toBe(0)
        expect(irisCardReserve(turnWith({ [IRIS_CARDS_KEY]: member(draft(1), draft(2)) }))).toBe(2 * IRIS_CARD_RESERVE_BYTES)
        expect(irisCardReserve(turnWith({ [IRIS_CARDS_KEY]: { v: 2 } }))).toBe(0)
        const cards = member(draft(1), draft(2))
        const limit = 16384
        const bounded = boundAssistantTurn(turnWith({ content: 'y'.repeat(40_000), [IRIS_CARDS_KEY]: cards }), limit)
        expect(turnBytes(bounded) + 2 * IRIS_CARD_RESERVE_BYTES).toBeLessThanOrEqual(limit)
    })

    test('T12 an outcome write fits the reserve: a decided item of a tool\'s minimal arguments is at most its pending item plus the reserve', () => {
        const minimal: Array<[string, Record<string, unknown>]> = [
            ['iris-propose-character-edit', { name: 'N' }],
            ['iris-propose-lorebook-edit', { changes: [{ op: 'delete', index: 0, name: 'n' }] }],
            ['iris-propose-regex-edit', { changes: [{ op: 'delete', index: 0, name: 'n' }] }],
            ['iris-propose-greeting-edit', { changes: [{ op: 'delete', index: 0 }] }],
            ['iris-propose-script-edit', { delete: [0] }],
        ]
        for (const [tool, args] of minimal) {
            const pending: PendingIrisItem = { n: 1, state: 'pending', tool, target: { k: 'character', id: 'cha-1' }, args: args as never, fp: 'a'.repeat(64) }
            for (const decision of Object.keys(IRIS_DECISIONS) as IrisDecision[]) {
                const decided = decidedItem(pending, decision, Date.now())
                expect(canonicalJson(decided).length, `${tool} ${decision}`).toBeLessThanOrEqual(canonicalJson(pending).length + IRIS_CARD_RESERVE_BYTES)
            }
        }
    })

    test('fitUsedMemory holds the suggestion reserve back as well', () => {
        const memory: UsedMemoryMember = { v: 1, owner: { kind: 'assistant', id: 'a' } as never, total: 3, items: [{ id: 'i1' }, { id: 'i2' }, { id: 'i3' }] as never }
        const bounded = turnWith({ [IRIS_CARDS_KEY]: member(draft(1)) })
        const roomy = turnBytes({ ...bounded, [USED_MEMORY_KEY]: memory })
        const tight = fitUsedMemory(bounded, memory, roomy + IRIS_CARD_RESERVE_BYTES - 1)
        const tightMember = tight[USED_MEMORY_KEY] as UsedMemoryMember | undefined
        expect((tightMember?.items.length ?? 0)).toBeLessThan(3)
        const ample = fitUsedMemory(bounded, memory, roomy + IRIS_CARD_RESERVE_BYTES)
        expect((ample[USED_MEMORY_KEY] as UsedMemoryMember).items).toHaveLength(3)
    })
})

type Db = { utilityConversations?: Conversation[] }
const db = () => DBState.db as unknown as Db
const saveNow = vi.fn()

function seed(turns: Turn[]): void {
    const conversation: Conversation = { id: 'c1', record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: 'c1', at: 1 }), updatedAt: 10 }, turns }
    db().utilityConversations = [conversation]
}

const stored = (): Turn => getSavedConversation('c1')!.turns[1]
const itemJson = (n: number): string => canonicalJson(JSON.parse(JSON.stringify((stored()[IRIS_CARDS_KEY] as { items: Array<{ n: number }> }).items.find((item) => item.n === n))))

describe('the outcome writer', () => {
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

    const userTurn: Turn = { id: 'u1', role: 'user', content: 'hi', at: 1 }
    const pendingAt = (n: number): PendingIrisItem => ({ ...draft(n), n, state: 'pending' })

    test('only the named pending item is replaced; every other item, an unknown one included, is carried unchanged in content', () => {
        const unknownItem = { n: 3, state: 'pending', tool: 'iris-propose-future', target: { k: 'world' }, args: { deep: [1, { x: 2 }] }, fp: 'f', extra: true }
        const cards = { ...(member(draft(1), draft(2)) as object), items: [...(member(draft(1), draft(2)) as { items: unknown[] }).items, unknownItem], futureMember: { kept: 1 } }
        seed([userTurn, turnWith({ [IRIS_CARDS_KEY]: cards })])
        const before = JSON.parse(JSON.stringify(stored()[IRIS_CARDS_KEY])) as { items: unknown[] }
        const decided = decidedItem(pendingAt(1), 'applied', 99)
        const result = writeIrisCardOutcome('c1', 'a1', 1, decided, itemJson(1))
        expect(result).toEqual({ ok: true })
        const after = stored()[IRIS_CARDS_KEY] as { items: unknown[], futureMember: unknown }
        expect(after.items[0]).toEqual(decided)
        expect(after.items[1]).toEqual(before.items[1])
        expect(canonicalJson(JSON.parse(JSON.stringify(after.items[2])))).toBe(canonicalJson(unknownItem))
        expect(after.futureMember).toEqual({ kept: 1 })
        expect(canonicalJson(JSON.parse(JSON.stringify(stored().content)))).toBe(canonicalJson('x'))
    })

    test('T16c a member with a repeated n is refused as newer and nothing changes', () => {
        const items = (member(draft(1), draft(2)) as { items: Array<Record<string, unknown>> }).items
        const duplicate = { v: 1, items: [items[0], { ...items[1], n: 1 }] }
        seed([userTurn, turnWith({ [IRIS_CARDS_KEY]: duplicate })])
        const before = canonicalJson(JSON.parse(JSON.stringify(getSavedConversation('c1'))))
        expect(writeIrisCardOutcome('c1', 'a1', 1, decidedItem(pendingAt(1), 'applied', 1), itemJson(1))).toEqual({ ok: false, reason: 'newer' })
        expect(canonicalJson(JSON.parse(JSON.stringify(getSavedConversation('c1'))))).toBe(before)
    })

    test('it refuses absent, no-turn, no-card, not-pending, not-expected and read-only, assigning nothing', () => {
        seed([userTurn, turnWith({ [IRIS_CARDS_KEY]: member(draft(1), draft(2)) })])
        const expected = itemJson(1)
        const decided = decidedItem(pendingAt(1), 'discarded', 1)
        expect(writeIrisCardOutcome('nope', 'a1', 1, decided, expected)).toEqual({ ok: false, reason: 'absent' })
        expect(writeIrisCardOutcome('c1', 'zz', 1, decided, expected)).toEqual({ ok: false, reason: 'no-turn' })
        expect(writeIrisCardOutcome('c1', 'a1', 9, { ...decided, n: 9 }, expected)).toEqual({ ok: false, reason: 'no-card' })
        expect(writeIrisCardOutcome('c1', 'a1', 1, decided, 'not the stored item')).toEqual({ ok: false, reason: 'not-expected' })
        expect(writeIrisCardOutcome('c1', 'a1', 1, { ...decided, n: 2 }, expected)).toEqual({ ok: false, reason: 'not-pending' })
        expect(writeIrisCardOutcome('c1', 'a1', 1, decided, expected)).toEqual({ ok: true })
        expect(writeIrisCardOutcome('c1', 'a1', 1, decided, expected)).toEqual({ ok: false, reason: 'not-pending' })
        const conversation = getSavedConversation('c1')!
        db().utilityConversations = [{ ...conversation, record: { ...conversation.record, mode: 'future' } }]
        expect(writeIrisCardOutcome('c1', 'a1', 2, decidedItem(pendingAt(2), 'discarded', 1), itemJson(2))).toEqual({ ok: false, reason: 'read-only' })
    })

    test('pendingCount counts pending items across turns and ignores decided ones and a newer member', () => {
        seed([userTurn, turnWith({ [IRIS_CARDS_KEY]: member(draft(1), draft(2)) }), { ...turnWith({ [IRIS_CARDS_KEY]: { v: 2 } }), id: 'a2' }])
        expect(pendingCount(getSavedConversation('c1')!)).toBe(2)
        writeIrisCardOutcome('c1', 'a1', 1, decidedItem(pendingAt(1), 'applied', 1), itemJson(1))
        expect(pendingCount(getSavedConversation('c1')!)).toBe(1)
    })
})

const NEWER = { v: 2, items: [{ anything: true }], future: { deep: [1, 2, 3] } }
const withCards = () => {
    const decided = decidedItem({ ...draft(2), n: 2, state: 'pending' }, 'failed', 5)
    return dbWith([
        codecConversation('c1', [
            codecTurn('u1', 'user', 'suggest'),
            codecTurn('a1', 'assistant', 'proposed', { irisCards: { ...(member(draft(1)) as object), items: [...(member(draft(1)) as { items: unknown[] }).items, { ...decided, n: 2 }], extraMember: { kept: true } } }),
            codecTurn('a2', 'assistant', 'from a newer build', { irisCards: NEWER }),
        ]),
    ])
}

describe('T16b a turn with irisCards in the store2 frames a .rtb carries', () => {
    test('pending, decided and newer members come back whole and a second encode writes the very same bytes', () => {
        const source = withCards()
        const trip = roundTrip(source)
        const read = assembled(trip.first)
        expect(plain(read)).toEqual(plain(source.utilityConversations))
        const turns = read[0].turns as Turn[]
        const items = readIrisCardShapes(turns[1])
        expect(items.kind === 'items' && items.items.map((item) => item.kind)).toEqual(['pending', 'decided'])
        expect(readIrisCardShapes(turns[2])).toEqual({ kind: 'newer' })
        expect(turns[2].irisCards).toEqual(NEWER)
        const digests = (tree: typeof trip.first) => tree.units.map((unit) => `${unit.identity}:${unit.digest}`).sort()
        expect(digests(trip.second)).toEqual(digests(trip.first))
        expect(toPlainJson(source.utilityConversations)).toEqual(plain(source.utilityConversations))
    })
})

describe('E6 owned items in the member', () => {
    const settings = draft(1, { tool: 'iris-propose-settings-edit', target: { k: 'settings' }, args: { temperature: 90, enableModules: ['A'], disableModules: ['B'] } })
    const persona = draft(2, { tool: 'iris-propose-persona-edit', target: { k: 'persona', id: 'p1' }, args: { name: 'N', note: 'n' } })

    test('G-T2 each owned tool reads as pending with its own target kind and as unknown with any other', () => {
        const ok = readIrisCardShapes(turnWith({ [IRIS_CARDS_KEY]: member(settings, persona) }))
        expect(ok.kind === 'items' && ok.items.map((item) => item.kind)).toEqual(['pending', 'pending'])
        const mismatched = readIrisCardShapes(turnWith({
            [IRIS_CARDS_KEY]: member(
                { ...settings, target: { k: 'character', id: 'x' } }, { ...persona, target: { k: 'settings' } }, { ...persona, target: { k: 'persona', id: '' } }, { ...persona, target: { k: 'character', id: 'p1' } },
                { ...draft(4), target: { k: 'persona', id: 'p1' } }, { ...draft(5), target: { k: 'settings' } },
            ),
        }))
        expect(mismatched.kind === 'items' && mismatched.items.map((item) => item.kind)).toEqual(['unknown', 'unknown', 'unknown', 'unknown', 'unknown', 'unknown'])
    })

    test('a decided owned item keeps its target and a parts summary, and drops the arguments and the fingerprint', () => {
        const read = readIrisCardShapes(turnWith({ [IRIS_CARDS_KEY]: member(settings, persona) }))
        const items = read.kind === 'items' ? read.items.flatMap((item) => (item.kind === 'pending' ? [item.item] : [])) : []
        const first = decidedItem(items[0], 'applied', 3)
        const second = decidedItem(items[1], 'stale', 3)
        expect(first.target).toEqual({ k: 'settings' })
        expect(first.parts).toEqual({ keys: ['temperature'], on: 1, off: 1 })
        expect(second.target).toEqual({ k: 'persona', id: 'p1' })
        expect(second.parts).toEqual({ persona: ['name', 'note'] })
        for (const decided of [first, second]) {
            expect(JSON.stringify(decided)).not.toContain('fp-')
            expect(Object.keys(decided)).not.toContain('args')
        }
    })

    test('G-C1 an item of a tool this build does not know is carried byte-identical through a decision on another item', () => {
        const future = { n: 3, state: 'pending', tool: 'iris-propose-future-kind', target: { k: 'future', extra: [1, 2] }, args: { z: 1 }, fp: 'f', more: { deep: true } }
        const turns: Turn[] = [codecTurn('u1', 'user', 'x') as unknown as Turn, codecTurn('a1', 'assistant', 'y', { [IRIS_CARDS_KEY]: { v: 1, items: [...(member(settings) as { items: unknown[] }).items, future] } }) as unknown as Turn]
        const source = dbWith([codecConversation('c1', turns as never)])
        const read = assembled(roundTrip(source).first)
        const carried = ((read[0].turns as Turn[])[1].irisCards as { items: unknown[] }).items[1]
        expect(canonicalJson(plain(carried) as never)).toBe(canonicalJson(future as never))
    })
})

describe('an applied owned item with the old values it replaced', () => {
    const settings = draft(1, { tool: 'iris-propose-settings-edit', target: { k: 'settings' }, args: { temperature: 90 } })
    const undo = { v: 1, kept: true, changes: [{ k: 'value', key: 'temperature', had: true, old: 80, now: 'a'.repeat(64) }, { k: 'module', id: 'M', old: false }] }

    test('the old values survive the store2 round trip and the outcome write of another card', () => {
        const first: PendingIrisItem = { ...settings, n: 1, state: 'pending' }
        const applied = decidedItem(first, 'applied', 5, { undo })
        const items = [applied, (member(settings, draft(2)) as { items: unknown[] }).items[1]]
        const turns = [codecTurn('u1', 'user', 'suggest'), codecTurn('a1', 'assistant', 'proposed', { irisCards: { v: 1, items } })]
        const read = assembled(roundTrip(dbWith([codecConversation('c1', turns)])).first)
        ;(DBState.db as unknown as { utilityConversations: unknown }).utilityConversations = read
        const stored = () => (getSavedConversation('c1')!.turns[1][IRIS_CARDS_KEY] as { items: Array<Record<string, unknown>> }).items
        expect(plain(stored()[0].undo)).toEqual(undo)
        const second: PendingIrisItem = { ...draft(2), n: 2, state: 'pending' }
        expect(writeIrisCardOutcome('c1', 'a1', 2, decidedItem(second, 'discarded', 6), canonicalJson(plain(stored()[1]) as never))).toEqual({ ok: true })
        expect(plain(stored()[0].undo)).toEqual(undo)
        const shapes = readIrisCardShapes(getSavedConversation('c1')!.turns[1])
        expect(shapes.kind === 'items' && shapes.items[0].kind === 'decided' && plain(shapes.items[0].item.undo)).toEqual(undo)
    })

    test('old values are stored only on an applied item', () => {
        const pending: PendingIrisItem = { ...settings, n: 1, state: 'pending' }
        for (const decision of Object.keys(IRIS_DECISIONS) as IrisDecision[]) {
            expect(Object.hasOwn(decidedItem(pending, decision, 5, { undo }), 'undo'), decision).toBe(decision === 'applied')
        }
    })

    test.each<[string, IrisCardDraft['target'], IrisCardDraft['args']]>([
        ['iris-propose-settings-edit', { k: 'settings' }, { temperature: 1 }],
        ['iris-propose-persona-edit', { k: 'persona', id: 'p1' }, { name: 'N' }],
        ['iris-propose-preset-edit', { k: 'preset', id: 'p1' }, { name: 'N' }],
    ])('an item of %s whose old values were not kept stays within the reserve', (tool, target, args) => {
        const pending: PendingIrisItem = { ...draft(1, { tool, target, args: { ...args } }), n: 1, state: 'pending' }
        const grown = turnBytes(turnWith({ [IRIS_CARDS_KEY]: { v: 1, items: [decidedItem(pending, 'applied', Date.now(), { undo: { v: 1, kept: false } })] } }))
        const before = turnBytes(turnWith({ [IRIS_CARDS_KEY]: member(pending) }))
        expect(grown - before).toBeLessThanOrEqual(IRIS_CARD_RESERVE_BYTES)
    })
})

describe('T22 the delete stamp, the reason a schedule left a card and the full mark', () => {
    const stamped = draft(1, { tool: 'iris-propose-character-delete', stamp: 's'.repeat(64) })

    test('they survive the store2 round trip and the outcome write of another card', () => {
        const items = (irisCardsMember([stamped, draft(2)], true) as { items: Array<Record<string, unknown>> }).items
        const cards = { v: 1, full: true, items: [{ ...items[0], left: 'changed' }, items[1]] }
        const turns = [codecTurn('u1', 'user', 'suggest'), codecTurn('a1', 'assistant', 'proposed', { irisCards: cards })]
        const read = assembled(roundTrip(dbWith([codecConversation('c1', turns)])).first)
        ;(DBState.db as unknown as { utilityConversations: unknown }).utilityConversations = read
        resetConversationWriter()
        const storedTurn = () => getSavedConversation('c1')!.turns[1]
        const second: PendingIrisItem = { ...draft(2), n: 2, state: 'pending' }
        const expected = canonicalJson(plain((storedTurn()[IRIS_CARDS_KEY] as { items: unknown[] }).items[1]) as never)
        expect(writeIrisCardOutcome('c1', 'a1', 2, decidedItem(second, 'discarded', 6), expected)).toEqual({ ok: true })
        const shapes = readIrisCardShapes(storedTurn())
        expect(shapes).toMatchObject({ kind: 'items', full: true, items: [{ kind: 'pending', item: { stamp: 's'.repeat(64), left: 'changed' } }, { kind: 'decided' }] })
    })

    test('a left note is written over one item and keeps the full mark', () => {
        DBState.db = {} as never
        resetConversationWriter()
        const cards = irisCardsMember([stamped], true)
        seed([{ id: 'u1', role: 'user', content: 'hi', at: 1 }, turnWith({ [IRIS_CARDS_KEY]: cards })])
        expect(noteIrisCardLeft('c1', 'a1', 1, 'busy', itemJson(1))).toEqual({ ok: true })
        expect(readIrisCardShapes(stored())).toMatchObject({ full: true, items: [{ kind: 'pending', item: { left: 'busy', stamp: 's'.repeat(64) } }] })
    })

    test('an unknown reason code reads as no reason, and a member without them reads as before', () => {
        const items = (member(draft(1)) as { items: Array<Record<string, unknown>> }).items
        const read = readIrisCardShapes(turnWith({ [IRIS_CARDS_KEY]: { v: 1, full: 'yes', items: [{ ...items[0], left: 'something-new', stamp: 7 }] } }))
        expect(read.kind === 'items' && read.full).toBeFalsy()
        const item = read.kind === 'items' && read.items[0].kind === 'pending' ? read.items[0].item : null
        expect(item).not.toBeNull()
        expect(item?.left).toBeUndefined()
        expect(item?.stamp).toBeUndefined()
        const plainMember = irisCardsMember([draft(1)]) as Record<string, unknown>
        expect(Object.keys(plainMember).sort()).toEqual(['items', 'v'])
        expect(Object.keys((plainMember.items as Array<Record<string, unknown>>)[0]).sort()).toEqual(['args', 'fp', 'n', 'state', 'target', 'tool'])
    })
})

describe('the single values a card sets', () => {
    const parts = (tool: string, target: IrisCardDraft['target'], args: IrisCardDraft['args']) => singleParts({ tool, target, args })
    const A = { k: 'character', id: 'A' } as const
    const M = { k: 'module', id: 'm', cha: 'A' } as const

    test('are prefixed with what owns them', () => {
        expect(parts('iris-propose-character-edit', A, { name: 'n', description: 'd' })).toEqual(['character:A:name', 'character:A:description'])
        expect(parts('iris-propose-character-edit', A, { creatorNotes: { language: 'ko', text: 't' } })).toEqual(['character:A:creatorNotes:ko'])
        expect(parts('iris-propose-character-edit', A, { creatorNotes: 't' })).toEqual(['character:A:creatorNotes:en'])
        expect(parts('iris-propose-persona-edit', { k: 'persona', id: 'p' }, { note: 'n' })).toEqual(['persona:p:note'])
        expect(parts('iris-propose-settings-edit', { k: 'settings' }, { temperature: 40, enableModules: ['x'], disableModules: ['y'] }))
            .toEqual(['settings:temperature', 'settings:module:x', 'settings:module:y'])
        // A module's parts name the module, not the character that held it.
        expect(parts('iris-propose-module-edit', M, { name: 'n' })).toEqual(['module:m:name'])
        expect(parts('iris-propose-preset-edit', { k: 'preset', id: 'q' }, { temperature: 4 })).toEqual(['preset:q:temperature'])
    })

    test('are none for a list, a script, a create or a delete', () => {
        for (const tool of ['iris-propose-lorebook-edit', 'iris-propose-regex-edit', 'iris-propose-greeting-edit', 'iris-propose-script-edit', 'iris-propose-character-delete']) {
            expect(parts(tool, A, { changes: [] }), tool).toBeNull()
        }
        expect(parts('iris-propose-character-create', { k: 'new-character' }, { name: 'n' })).toBeNull()
        for (const tool of ['iris-propose-module-lorebook-edit', 'iris-propose-module-regex-edit']) {
            expect(parts(tool, M, { changes: [] }), tool).toBeNull()
        }
        for (const tool of ['iris-propose-preset-regex-edit', 'iris-propose-preset-template-edit']) {
            expect(parts(tool, { k: 'preset', id: 'q' }, { changes: [] }), tool).toBeNull()
        }
    })
})
