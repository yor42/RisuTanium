/**
 * T4: the suggestion-cards record and its body (`cardsRecord.ts`). The body is what `irisCardsMember` makes. A new record, so
 * every row is a rule of its own.
 */
import { describe, expect, test } from 'vitest'
import { irisCardsMember, type IrisCardDraft } from '../../conversations/irisCards'
import { cardsHeader, isCardsItem, readCardsBody, readCardsRecord, type CardsBlob } from '../cardsRecord'

const KEY = '00000000-0000-4000-8000-000000000001'
const BLOB: CardsBlob = {
    conversationId: 'c1', reply: '00000000-0000-4000-8000-000000000002', schedule: 'r1', armHash: 'h', assistantId: 'as-1', readsEpoch: '', createdAt: 7,
}
const HEADER = '{"v":1,"kind":"cards","key":"00000000-0000-4000-8000-000000000001","restoreGen":3,"at":7,"needs":["cards"],"bodyBytes":9,"blob":{"kind":"sched-cards","v":1,"conversationId":"c1","reply":"00000000-0000-4000-8000-000000000002","schedule":"r1","armHash":"h","assistantId":"as-1","readsEpoch":"","createdAt":7}}'

const DRAFTS: IrisCardDraft[] = [
    { tool: 'iris-propose-persona-edit', target: { k: 'persona', id: 'p' }, args: { description: 'x' }, fp: 'f1' },
    { tool: 'iris-propose-character-delete', target: { k: 'character', id: 'C' }, args: {}, fp: 'f2', stamp: 's' },
]

const item = (header: unknown) => ({ key: KEY, class: 'deliver', header })
const encoded = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))

describe('the header', () => {
    test('is one line with the members in a fixed order', () => {
        expect(cardsHeader({ key: KEY, restoreGen: 3, at: 7, bodyBytes: 9, blob: BLOB })).toBe(HEADER)
    })

    test('reads back, with the restore generation of the header', () => {
        expect(readCardsRecord(item(JSON.parse(HEADER)))).toEqual({ key: KEY, restoreGen: 3, replied: true, blob: BLOB })
        expect(isCardsItem(item(JSON.parse(HEADER)))).toBe(true)
    })

    test('any other member reads as no record, and the kind is still recognised', () => {
        const base = JSON.parse(HEADER) as Record<string, unknown> & { blob: Record<string, unknown> }
        const wrong: unknown[] = [
            { ...base, v: 2 }, { ...base, needs: ['cards', 'x'] }, { ...base, needs: undefined }, { ...base, bodyBytes: 0 }, { ...base, restoreGen: -1 },
            { ...base, blob: { ...base.blob, v: 2 } }, { ...base, blob: { ...base.blob, kind: 'sched' } },
            ...['conversationId', 'reply', 'schedule', 'armHash', 'assistantId'].map((name) => ({ ...base, blob: { ...base.blob, [name]: '' } })),
            { ...base, blob: { ...base.blob, readsEpoch: null } }, { ...base, blob: { ...base.blob, createdAt: '7' } },
        ]
        for (const header of wrong) {
            expect(readCardsRecord(item(header)), JSON.stringify(header)).toBeNull()
            expect(isCardsItem(item(header))).toBe(true)
        }
        expect(readCardsRecord({ ...item(base), class: 'dropped' })).toBeNull()
    })
})

describe('a record of a run without a reply', () => {
    const base = JSON.parse(HEADER) as Record<string, unknown> & { blob: Record<string, unknown> }
    const withBlob = (blob: Record<string, unknown>) => item({ ...base, blob: { ...base.blob, ...blob } })

    test('blob v 2 with replied false reads as such, and v 1 stays replied', () => {
        expect(readCardsRecord(withBlob({ v: 2, replied: false }))).toEqual({ key: KEY, restoreGen: 3, replied: false, blob: BLOB })
        expect(readCardsRecord(withBlob({ replied: false }))?.replied).toBe(true)
    })

    test('v 2 without replied false, and a later version, read as no record', () => {
        for (const blob of [{ v: 2 }, { v: 2, replied: true }, { v: 2, replied: 'false' }, { v: 3, replied: false }]) {
            expect(readCardsRecord(withBlob(blob)), JSON.stringify(blob)).toBeNull()
        }
    })
})

describe('the body', () => {
    test('round-trips the member a run makes', () => {
        const member = irisCardsMember(DRAFTS, true)
        const read = readCardsBody(encoded(member))!

        expect(read.member).toEqual(member)
        expect(read.items.map((card) => [card.n, card.tool, card.state])).toEqual([[1, DRAFTS[0].tool, 'pending'], [2, DRAFTS[1].tool, 'pending']])
    })

    test('a decided item, an unknown tool, a newer member, no item or bytes that are not UTF-8 read as null', () => {
        const member = irisCardsMember(DRAFTS) as { items: Array<Record<string, unknown>> }
        const [first, second] = member.items
        expect(readCardsBody(encoded({ v: 1, items: [first, { ...second, state: 'applied', at: 1, parts: {}, outcome: 'applied' }] }))).toBeNull()
        expect(readCardsBody(encoded({ v: 1, items: [first, { ...second, tool: 'iris-propose-later' }] }))).toBeNull()
        expect(readCardsBody(encoded({ v: 2, items: [first] }))).toBeNull()
        expect(readCardsBody(encoded({ v: 1, items: [] }))).toBeNull()
        expect(readCardsBody(Uint8Array.of(0xff, 0xfe))).toBeNull()
    })
})
