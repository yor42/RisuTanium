/**
 * R-T3 and R-T10 (matching), R-T14 (cleanup): the pure reminder ledger. The mutants "missed overwrites notified within one key",
 * "matchedEntry ignores slot", "matchedEntry ignores rev", "cleanup reads by id", "a new-key missed is refused because an
 * old-key notified exists", "a malformed notify reads as on" and "a non-object ledger reads as empty" turn these red.
 */
import { describe, expect, test } from 'vitest'
import {
    REMIND_MISSED_REASONS, matchedEntry, pruneLedgerPatch, readRemindEntry, readRemindLedger, readRemindSwitch, recordPatch, selectCleanup,
    settles, switchPatch, transitionLedger, type RemindRecord,
} from '../remindLedger'

const DAY = 24 * 60 * 60 * 1000
const item = { id: 'a', slot: '2026-12-19T09:00', updatedAt: 7 }
const rec = (extra: Partial<RemindRecord> = {}): RemindRecord => ({
    slot: '2026-12-19T09:00', slotAt: 1000, rev: 7, state: 'notified', at: 2000, ...extra,
})
const entryOf = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    slot: '2026-12-19T09:00', slotAt: 1000, state: 'notified', at: 2000, rev: 7, ...extra,
})

describe('member readers (F8)', () => {
    test('ledger: absent is empty; a plain object is itself; anything else is unreadable', () => {
        expect(readRemindLedger({ v: 1 })).toMatchObject({ kind: 'ok' })
        expect(readRemindLedger({ v: 1, ledger: { a: 1 } })).toMatchObject({ kind: 'ok', ledger: { a: 1 } })
        for (const ledger of [[], 'x', 3, null, true]) {
            expect(readRemindLedger({ v: 1, ledger })).toEqual({ kind: 'unreadable' })
        }
    })

    test('switch: absent means on; a boolean is itself; every other shape is unreadable', () => {
        expect(readRemindSwitch({ v: 1 })).toEqual({ kind: 'ok', notify: true })
        expect(readRemindSwitch({ v: 1, remind: {} })).toEqual({ kind: 'ok', notify: true })
        expect(readRemindSwitch({ v: 1, remind: { notify: false } })).toEqual({ kind: 'ok', notify: false })
        for (const remind of [[], 'x', null, { notify: 'yes' }, { notify: 1 }, { notify: null }]) {
            expect(readRemindSwitch({ v: 1, remind })).toEqual({ kind: 'unreadable' })
        }
    })

    test('a malformed single entry matches nothing and is not a member-level failure', () => {
        for (const bad of [null, 'x', [], entryOf({ state: 'claimed' }), entryOf({ at: 'x' }), entryOf({ rev: undefined }),
            entryOf({ slot: 4 }), entryOf({ reason: 4 }), entryOf({ slotAt: 'x' })]) {
            expect(readRemindEntry(bad)).toBeNull()
            expect(matchedEntry(item, { a: bad })).toBeNull()
        }
        expect(readRemindLedger({ v: 1, ledger: { a: 'x' } }).kind).toBe('ok')
    })

    test('an entry written by a native receiver, without slotAt, still reads', () => {
        const { slotAt: _slotAt, ...native } = entryOf()
        expect(readRemindEntry(native)).toMatchObject({ state: 'notified', slotAt: undefined })
    })
})

describe('matchedEntry', () => {
    test('matches only the same slot and the same rev', () => {
        expect(matchedEntry(item, { a: entryOf() })).toMatchObject({ state: 'notified' })
        expect(matchedEntry(item, { a: entryOf({ slot: '2026-12-19T10:00' }) })).toBeNull()
        expect(matchedEntry(item, { a: entryOf({ rev: 8 }) })).toBeNull()
        expect(matchedEntry(item, { b: entryOf() })).toBeNull()
        expect(matchedEntry({ ...item, slot: '2026-12-20T09:00' }, { a: entryOf() })).toBeNull()
    })

    test('an id such as __proto__ or constructor is an ordinary key', () => {
        expect(matchedEntry({ ...item, id: 'constructor' }, {})).toBeNull()
        expect(matchedEntry({ ...item, id: '__proto__' }, JSON.parse('{"__proto__":' + JSON.stringify(entryOf()) + '}'))).not.toBeNull()
    })
})

describe('settles', () => {
    test('notified settles; missed settles for every reason but "the app wasn\'t open"', () => {
        const read = (extra: Record<string, unknown>) => readRemindEntry(entryOf(extra))
        expect(settles(read({})!)).toBe(true)
        expect(settles(read({ state: 'missed', reason: REMIND_MISSED_REASONS.appNotOpen })!)).toBe(false)
        for (const reason of [REMIND_MISSED_REASONS.remindersOff, REMIND_MISSED_REASONS.cannotShow, REMIND_MISSED_REASONS.notificationsOff, undefined]) {
            expect(settles(read({ state: 'missed', reason })!)).toBe(true)
        }
    })
})

describe('transitionLedger', () => {
    test('a first record creates the entry with the full shape and keeps other ids', () => {
        const out = transitionLedger({ other: { x: 1 } }, 'a', rec({ state: 'missed', reason: 'reminders off' }))
        expect(out).toEqual({ other: { x: 1 }, a: { slot: '2026-12-19T09:00', slotAt: 1000, state: 'missed', reason: 'reminders off', at: 2000, rev: 7 } })
    })

    test('within one key missed becomes notified, keeping unknown members and dropping the reason', () => {
        const ledger = { a: entryOf({ state: 'missed', reason: REMIND_MISSED_REASONS.appNotOpen, owner: 'z', deep: { y: [1] } }) }
        const out = transitionLedger(ledger, 'a', rec({ at: 3000 }))
        expect(out).toEqual({ a: { slot: '2026-12-19T09:00', slotAt: 1000, state: 'notified', at: 3000, rev: 7, owner: 'z', deep: { y: [1] } } })
        expect(Object.hasOwn((out as Record<string, Record<string, unknown>>).a, 'reason')).toBe(false)
    })

    test('within one key notified never becomes missed and never changes', () => {
        expect(transitionLedger({ a: entryOf() }, 'a', rec({ state: 'missed', reason: 'reminders off', at: 9 }))).toBeNull()
        expect(transitionLedger({ a: entryOf() }, 'a', rec({ at: 9 }))).toBeNull()
    })

    test('within one key a second missed record changes nothing', () => {
        const ledger = { a: entryOf({ state: 'missed', reason: REMIND_MISSED_REASONS.remindersOff }) }
        expect(transitionLedger(ledger, 'a', rec({ state: 'missed', reason: REMIND_MISSED_REASONS.cannotShow }))).toBeNull()
    })

    test('a new-key record replaces the old key\'s notified entry, missed or notified', () => {
        const ledger = { a: entryOf({ extra: 1 }) }
        for (const next of [rec({ slot: '2026-12-20T09:00', state: 'missed', reason: 'reminders off' }), rec({ rev: 8 }), rec({ slot: '2026-12-20T09:00', rev: 8 })]) {
            const out = transitionLedger(ledger, 'a', next) as Record<string, Record<string, unknown>>
            expect(out.a.slot).toBe(next.slot)
            expect(out.a.rev).toBe(next.rev)
            expect(out.a.state).toBe(next.state)
            expect(Object.hasOwn(out.a, 'extra')).toBe(false)
        }
    })

    test('a malformed entry is replaced by the next record', () => {
        const out = transitionLedger({ a: 'junk' }, 'a', rec()) as Record<string, unknown>
        expect(out.a).toMatchObject({ state: 'notified', rev: 7 })
    })

    test('the input ledger is not mutated', () => {
        const ledger = { a: entryOf({ state: 'missed', reason: 'reminders off' }) }
        const before = JSON.stringify(ledger)
        transitionLedger(ledger, 'a', rec())
        expect(JSON.stringify(ledger)).toBe(before)
    })
})

describe('patches', () => {
    test('recordPatch sets ledger only; an unreadable ledger writes nothing; no change writes nothing', () => {
        expect(recordPatch({ v: 1 }, 'a', rec())).toMatchObject({ outcome: 'changed', patch: { set: { ledger: { a: { state: 'notified' } } } } })
        expect(recordPatch({ v: 1, ledger: [1] }, 'a', rec())).toEqual({ patch: null, outcome: 'unreadable' })
        expect(recordPatch({ v: 1, ledger: { a: entryOf() } }, 'a', rec())).toEqual({ patch: null, outcome: 'unchanged' })
    })

    test('switchPatch keeps other remind members; an unreadable switch writes nothing; an equal switch writes nothing', () => {
        expect(switchPatch({ v: 1, remind: { notify: true, keep: [1] } }, false))
            .toEqual({ patch: { set: { remind: { notify: false, keep: [1] } } }, outcome: 'changed' })
        expect(switchPatch({ v: 1 }, true)).toEqual({ patch: { set: { remind: { notify: true } } }, outcome: 'changed' })
        expect(switchPatch({ v: 1, remind: { notify: 'yes' } }, false)).toEqual({ patch: null, outcome: 'unreadable' })
        expect(switchPatch({ v: 1, remind: [] }, false)).toEqual({ patch: null, outcome: 'unreadable' })
        expect(switchPatch({ v: 1, remind: { notify: false } }, false)).toEqual({ patch: null, outcome: 'unchanged' })
    })

    test('pruneLedgerPatch drops only the named present ids', () => {
        expect(pruneLedgerPatch({ v: 1, ledger: { a: 1, b: 2, c: 3 } }, ['a', 'zz', 'c']))
            .toEqual({ patch: { set: { ledger: { b: 2 } } }, outcome: 'changed' })
        expect(pruneLedgerPatch({ v: 1, ledger: { a: 1 } }, ['zz'])).toEqual({ patch: null, outcome: 'unchanged' })
        expect(pruneLedgerPatch({ v: 1, ledger: 4 }, ['a'])).toEqual({ patch: null, outcome: 'unreadable' })
    })
})

describe('selectCleanup', () => {
    const now = 100 * DAY
    const at = (days: number) => now - days * DAY
    test('a matched notified entry older than 30 days is selected: 31 days yes, 30 and 29 no', () => {
        for (const [days, expected] of [[31, ['a']], [30, []], [29, []]] as const) {
            expect(selectCleanup([item], { a: entryOf({ at: at(days) }) }, now)).toEqual(expected)
        }
    })

    test('a missed entry, an unmatched old-key entry and an item without an entry are kept', () => {
        expect(selectCleanup([item], { a: entryOf({ at: at(40), state: 'missed', reason: 'reminders off' }) }, now)).toEqual([])
        expect(selectCleanup([item], { a: entryOf({ at: at(40), slot: '2026-12-01T09:00' }) }, now)).toEqual([])
        expect(selectCleanup([item], { a: entryOf({ at: at(40), rev: 1 }) }, now)).toEqual([])
        expect(selectCleanup([item], {}, now)).toEqual([])
    })
})
