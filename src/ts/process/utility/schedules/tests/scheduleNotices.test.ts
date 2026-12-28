/**
 * The pure notice rules of the server-owned schedule doc: which displaced reports become notices, the per-id and total caps with
 * the `more` count, the listing a viewer reads and the removal of exactly what it showed. The mutants "the cap is removed",
 * "`more` is never counted", "a report the ledger still holds unshown is noticed anyway", "an entry replaced in place counts as
 * displaced" and "the removal drops the whole entry" turn these red.
 */
import { describe, expect, test } from 'vitest'
import type { ScheduleOutcomeReport } from '../scheduleLedger'
import {
    NOTICE_ITEMS_PER_ID, NOTICE_ITEMS_TOTAL, addClockNotice, clockNoticeKey, listNotices, mergeReportNotices, removeShownNotices, reportNoticeKey,
} from '../scheduleNotices'

type Doc = Record<string, unknown>

const report = (id: string, n: number, state: ScheduleOutcomeReport['state'] = 'missed'): ScheduleOutcomeReport => (
    { id, slot: `2026-12-19T10:${String(n).padStart(2, '0')}`, slotAt: 1_000 + n, state, at: 5_000 + n }
)

const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value))

function noticesOf(doc: Doc): Record<string, { items: Record<string, unknown>, more?: number }> {
    return json(doc.notices) as Record<string, { items: Record<string, unknown>, more?: number }>
}

describe('mergeReportNotices', () => {
    test('a displaced report becomes an item under its deterministic key, with the report fields', () => {
        const doc: Doc = { v: 1 }
        mergeReportNotices(doc, [{ ...report('a', 1, 'failed'), reason: 'interrupted' }])
        expect(noticesOf(doc)).toEqual({
            a: { items: { 'report:1001:failed': { id: 'a', slot: '2026-12-19T10:01', slotAt: 1001, state: 'failed', reason: 'interrupted', at: 5001 } } },
        })
        expect(reportNoticeKey(report('a', 1, 'failed'))).toBe('report:1001:failed')
        expect(clockNoticeKey(77)).toBe('clock:77')
    })

    test('a report the resulting ledger still holds unshown, as the entry or as its prior, is not noticed', () => {
        const held = report('a', 1)
        const asEntry: Doc = { v: 1, ledger: { a: { slot: held.slot, slotAt: held.slotAt, state: 'missed', at: held.at } } }
        const asPrior: Doc = { v: 1, ledger: { a: { slot: 's2', slotAt: 9, state: 'claimed', at: 9, prior: { slot: held.slot, slotAt: held.slotAt, state: 'missed', at: held.at } } } }
        mergeReportNotices(asEntry, [held])
        mergeReportNotices(asPrior, [held])
        expect(asEntry.notices).toBeUndefined()
        expect(asPrior.notices).toBeUndefined()
    })

    test('a ledger copy of the outcome that was shown (reported) does not hold it: the report is noticed', () => {
        const shown = report('a', 1)
        const doc: Doc = { v: 1, ledger: { a: { slot: shown.slot, slotAt: shown.slotAt, state: 'missed', at: shown.at, reported: true } } }
        mergeReportNotices(doc, [shown])
        expect(Object.keys(noticesOf(doc).a.items)).toEqual(['report:1001:missed'])
    })

    test('merging the same report again overwrites its item and leaves one: a re-decided step is idempotent', () => {
        const doc: Doc = { v: 1 }
        mergeReportNotices(doc, [report('a', 1)])
        const once = json(doc)
        mergeReportNotices(doc, [report('a', 1)])
        expect(json(doc)).toEqual(once)
    })

    test('the ninth item of one id raises more and the eight stay; an existing key at the cap is still overwritten', () => {
        const doc: Doc = { v: 1 }
        for (let n = 1; n <= NOTICE_ITEMS_PER_ID + 2; n++) {
            mergeReportNotices(doc, [report('a', n)])
        }
        const notices = noticesOf(doc)
        expect(Object.keys(notices.a.items)).toHaveLength(NOTICE_ITEMS_PER_ID)
        expect(notices.a.more).toBe(2)
        mergeReportNotices(doc, [report('a', 1)])
        expect(noticesOf(doc).a.more).toBe(2)
    })

    test('the total cap holds across ids: past 200 items only more grows, on the id that asked', () => {
        const doc: Doc = { v: 1 }
        const perId = NOTICE_ITEMS_TOTAL / NOTICE_ITEMS_PER_ID
        for (let id = 0; id < perId; id++) {
            for (let n = 1; n <= NOTICE_ITEMS_PER_ID; n++) {
                mergeReportNotices(doc, [report(`id${id}`, n)])
            }
        }
        mergeReportNotices(doc, [report('late', 1), report('late', 2)])
        const notices = noticesOf(doc)
        const total = Object.values(notices).reduce((sum, entry) => sum + Object.keys(entry.items).length, 0)
        expect(total).toBe(NOTICE_ITEMS_TOTAL)
        expect(notices.late).toEqual({ items: {}, more: 2 })
    })

    test('an id such as __proto__ is an ordinary key and the notices member of another shape reads empty', () => {
        const doc: Doc = { v: 1, notices: 'broken' }
        mergeReportNotices(doc, [report('__proto__', 1)])
        expect(Object.keys(doc.notices as object)).toEqual(['__proto__'])
        const arrayDoc: Doc = { v: 1, notices: { a: [1], b: { items: 5, more: 'x' } } }
        mergeReportNotices(arrayDoc, [report('a', 1)])
        expect(Object.keys(noticesOf(arrayDoc))).toEqual(['a'])
    })
})

describe('addClockNotice', () => {
    test('a clock item is stored under clock:<slotAt> and shares the caps', () => {
        const doc: Doc = { v: 1 }
        addClockNotice(doc, 'a', 42)
        expect(noticesOf(doc)).toEqual({ a: { items: { 'clock:42': { id: 'a', slotAt: 42 } } } })
        for (let n = 0; n < NOTICE_ITEMS_PER_ID; n++) {
            addClockNotice(doc, 'a', 100 + n)
        }
        const notices = noticesOf(doc)
        expect(Object.keys(notices.a.items)).toHaveLength(NOTICE_ITEMS_PER_ID)
        expect(notices.a.more).toBe(1)
    })
})

describe('listNotices and removeShownNotices', () => {
    test('the listing has readable items by kind and the more count; an unreadable item is skipped and stays stored', () => {
        const doc: Doc = { v: 1 }
        mergeReportNotices(doc, [report('a', 1, 'failed')])
        addClockNotice(doc, 'a', 3)
        const stored = doc.notices as Record<string, { items: Record<string, unknown> }>
        stored.a.items['report:9:failed'] = { id: 'a' }
        const listing = listNotices(doc)
        expect(listing).toHaveLength(1)
        expect(listing[0].items.map((item) => item.key)).toEqual(['report:1001:failed', 'clock:3'])
        expect(listing[0].items[0]).toMatchObject({ kind: 'report', report: { id: 'a', state: 'failed', slotAt: 1001 } })
        expect(listing[0].items[1]).toEqual({ key: 'clock:3', kind: 'clock', id: 'a', slotAt: 3 })
        expect(listNotices({ v: 1 })).toEqual([])
        expect(listNotices({ v: 1, notices: [1] })).toEqual([])
    })

    test('the removal names exact keys and subtracts the shown more from the current value', () => {
        const doc: Doc = { v: 1 }
        for (let n = 1; n <= NOTICE_ITEMS_PER_ID + 3; n++) {
            mergeReportNotices(doc, [report('a', n)])
        }
        const shown = listNotices(doc)[0]
        expect(shown.more).toBe(3)
        // Another page adds an item under a new key and raises more after this viewer read the notices.
        removeShownNotices(doc, [{ id: 'a', keys: [shown.items[0].key], more: 0 }])
        expect(noticesOf(doc).a.more).toBe(3)
        mergeReportNotices(doc, [report('a', 50), report('a', 51), report('a', 52), report('a', 53)])
        const afterRace = noticesOf(doc).a
        expect(afterRace.more).toBeGreaterThanOrEqual(3)
        const moreBefore = afterRace.more ?? 0
        removeShownNotices(doc, [{ id: 'a', keys: shown.items.slice(1).map((item) => item.key), more: 3 }])
        const left = noticesOf(doc).a
        expect(Object.keys(left.items).sort()).toEqual(Object.keys(afterRace.items).filter((key) => !shown.items.slice(1).some((item) => item.key === key)).sort())
        expect(left.more ?? 0).toBe(moreBefore - 3)
    })

    test('an id with nothing left is dropped and so is notices; an unknown id and a negative more change nothing', () => {
        const doc: Doc = { v: 1 }
        mergeReportNotices(doc, [report('a', 1)])
        const before = json(doc)
        removeShownNotices(doc, [{ id: 'ghost', keys: ['x'], more: 4 }, { id: 'a', keys: [], more: -5 }])
        expect(json(doc)).toEqual(before)
        removeShownNotices(doc, [{ id: 'a', keys: ['report:1001:missed'], more: 0 }])
        expect('notices' in doc).toBe(false)
        expect(doc).toEqual({ v: 1 })
    })

    test('one removal clears every shown id at once', () => {
        const doc: Doc = { v: 1 }
        mergeReportNotices(doc, [report('a', 1), report('b', 2)])
        addClockNotice(doc, 'c', 5)
        removeShownNotices(doc, listNotices(doc).map((entry) => ({ id: entry.id, keys: entry.items.map((item) => item.key), more: entry.more })))
        expect('notices' in doc).toBe(false)
    })
})

describe('the largest live doc', () => {
    test('50 arms, 50 ledger entries with a prior, 200 notice items and 50 stop marks with 256-character ids stay under 2 MiB', () => {
        const ids = Array.from({ length: 50 }, (_, n) => `${String(n).padStart(3, '0')}${'x'.repeat(253)}`)
        const arms: Record<string, unknown> = {}
        const ledger: Record<string, unknown> = {}
        const cancels: Record<string, unknown> = {}
        const doc: Doc = { v: 1, runs: { on: true }, caps: { replyTokens: 8000, minutes: 15, runsPerDay: 50, tokensPerDay: 2000000, maxSchedules: 50, lateMinutes: 15 }, day: { date: '2026-12-19', runs: 50, tokens: 2000000 } }
        for (const id of ids) {
            arms[id] = { hv: 1, hash: 'h'.repeat(64), at: 1_700_000_000_000 }
            const owner = { host: 'h'.repeat(64), incarnation: 'i'.repeat(36), instance: 'n'.repeat(36) }
            ledger[id] = { slot: '2026-12-19T10:00', slotAt: 1_700_000_000_000, state: 'claimed', at: 1_700_000_000_000, owner, attempts: 3, reason: 'r'.repeat(64),
                prior: { slot: '2026-12-19T09:00', slotAt: 1_699_999_000_000, state: 'failed', at: 1_699_999_000_000, reason: 'r'.repeat(64), owner } }
            cancels[id] = { slot: '2026-12-19T10:00', slotAt: 1_700_000_000_000 }
        }
        doc.arms = arms
        doc.ledger = ledger
        doc.cancels = cancels
        for (const id of ids) {
            for (let n = 0; n < 4; n++) {
                mergeReportNotices(doc, [{ id, slot: `2026-12-19T08:0${n}`, slotAt: 1_699_000_000_000 + n, state: 'failed', reason: 'r'.repeat(64), at: 1_699_000_000_000 + n }])
            }
        }
        const items = Object.values(noticesOf(doc)).reduce((sum, entry) => sum + Object.keys(entry.items).length, 0)
        expect(items).toBe(NOTICE_ITEMS_TOTAL)
        const bytes = new TextEncoder().encode(JSON.stringify(doc)).length
        expect(bytes).toBeLessThan(2 * 1024 * 1024)
    })
})
