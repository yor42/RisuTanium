/**
 * R-T10 (derived state), R-T11b (zone), R-T14 (cap, duplicate, lead time): the pure reminder due module. The mutants "the instant
 * is computed in the item's zone", "matching by instant", "a Listed only host shows Needs confirmation or Upcoming", "the cap
 * counts only armed items", "the cap counts Missed", "the duplicate check does not trim" and "a 30 second lead is accepted" turn
 * these red.
 */
import { describe, expect, test } from 'vitest'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import {
    REMIND_UPCOMING_CAP, checkLeadTime, countUpcoming, deriveRemindState, hasDuplicate, remindInstant, remindTag, upcomingCapReached,
    wallInstant, type RemindCanNotify, type RemindDerived, type RemindNativeView, type RemindPhase, type RemindReplyOutcome,
    type RemindServerFacts,
} from '../remindDue'
import { REMIND_MISSED_REASONS, matchedEntry } from '../remindLedger'
import { buildRemindItem, readRemindFields } from '../remindRule'
import { readSchedule } from '../scheduleList'

const utc = (y: number, mo: number, d: number, h: number, m: number) => Date.UTC(y, mo - 1, d, h, m)
const DUE = utc(2026, 12, 19, 9, 0)
const MIN = 60 * 1000

function remind(extra: { id?: string, date?: string, h?: number, m?: number, zone?: string, text?: string, now?: number } = {}): JsonObject {
    return buildRemindItem({ id: 'a', conversationId: 'c', date: '2026-12-19', h: 9, m: 0, zone: 'Asia/Seoul', text: 'Call', now: 7, ...extra })
}

type Opts = {
    now?: number, zone?: string, lifeStart?: number, canNotify?: RemindCanNotify, switchOn?: boolean, armed?: boolean,
    ledger?: Record<string, unknown>, posted?: string[], raw?: unknown, native?: RemindNativeView, server?: RemindServerFacts
}

function derive(opts: Opts = {}): RemindDerived {
    const raw = opts.raw ?? remind()
    const view = readSchedule(raw, 0)
    const fields = view.status === 'readable' ? readRemindFields(view.raw) : null
    return deriveRemindState({
        view, now: opts.now ?? DUE - 60 * MIN, zone: opts.zone ?? 'UTC', lifeStart: opts.lifeStart ?? DUE - 120 * MIN,
        canNotify: opts.canNotify ?? { ok: true }, switchOn: opts.switchOn ?? true, armed: opts.armed ?? true,
        matched: fields === null ? null : matchedEntry(fields, opts.ledger ?? {}),
        posted: new Set(opts.posted ?? []), native: opts.native, server: opts.server,
    })
}

const entry = (extra: Record<string, unknown> = {}) => ({
    slot: '2026-12-19T09:00', slotAt: DUE, state: 'notified', at: DUE, rev: 7, ...extra,
})

const TAG = 'rem:a:2026-12-19T09:00:7'

function host(phase: RemindPhase, extra: { covered?: boolean, pending?: boolean, outcome?: RemindReplyOutcome, noReply?: boolean } = {}): RemindNativeView {
    return {
        phase,
        reply: extra.noReply === true ? null : {
            covered: new Set(extra.covered === false ? [] : [TAG]),
            pending: new Set(extra.pending === false ? [] : [TAG]),
            outcomes: new Map(extra.outcome === undefined ? [] : [[TAG, extra.outcome]]),
            allowed: true,
        },
    }
}

/** The list in the Android app: every row, at a future instant and at a past one. */
describe('the states with the Android host', () => {
    const FUTURE = DUE - 60 * MIN
    const PAST = DUE + 60 * MIN
    const off: RemindCanNotify = { ok: false, reason: 'app' }
    const listedRow = { kind: 'listed', instant: DUE, reason: 'app' }
    const upcomingRow = { kind: 'upcoming', instant: DUE, remindersOff: false, notificationsOff: false }
    const missedRow = (cause: string, reason: string | null = null) => ({ kind: 'missed', instant: DUE, cause, reason })
    const notDelivered = missedRow('recorded', REMIND_MISSED_REASONS.notDelivered)
    const offOutcome: RemindReplyOutcome = { state: 'missed', reason: REMIND_MISSED_REASONS.remindersOff }

    test.each<[string, Opts, unknown, unknown]>([
        ['unreadable', { raw: { id: 'x' }, native: host('ok') }, { kind: 'unreadable' }, { kind: 'unreadable' }],
        ['a settled record over everything', { ledger: { a: entry({ state: 'missed', reason: REMIND_MISSED_REASONS.notDelivered }) }, native: host('ok', { outcome: { state: 'notified', reason: null } }) }, notDelivered, notDelivered],
        ['a notified record', { ledger: { a: entry() }, armed: false, native: host('failed'), canNotify: off }, { kind: 'notified', instant: DUE }, { kind: 'notified', instant: DUE }],
        ['an outcome not yet in the ledger', { native: host('ok', { outcome: offOutcome }) }, missedRow('recorded', 'reminders off'), missedRow('recorded', 'reminders off')],
        ['an outcome over an unarmed reminder', { armed: false, native: host('ok', { outcome: offOutcome }) }, missedRow('recorded', 'reminders off'), missedRow('recorded', 'reminders off')],
        ['a notified outcome', { native: host('failed', { outcome: { state: 'notified', reason: null } }), canNotify: off }, { kind: 'notified', instant: DUE }, { kind: 'notified', instant: DUE }],
        ['not armed', { armed: false, native: host('ok') }, { kind: 'needs-confirmation', instant: DUE }, missedRow('not-armed')],
        ['not armed, cannot notify', { armed: false, native: host('failed'), canNotify: off }, listedRow, missedRow('not-armed')],
        ['no message channel', { native: host('none', { pending: false }), canNotify: off }, listedRow, missedRow('cannot-notify')],
        ['covered and not held', { native: host('ok', { pending: false }) }, listedRow, notDelivered],
        ['covered and not held after a failed round', { native: host('failed', { pending: false }), canNotify: off }, listedRow, notDelivered],
        ['held and the last round failed', { native: host('failed'), canNotify: off }, listedRow, listedRow],
        ['held', { native: host('ok') }, upcomingRow, upcomingRow],
        ['not covered yet', { native: host('ok', { covered: false, pending: false }) }, upcomingRow, upcomingRow],
        ['no round has finished', { native: host('starting', { noReply: true }) }, upcomingRow, upcomingRow],
    ])('%s', (_name, opts, future, past) => {
        expect(derive({ ...opts, now: FUTURE })).toEqual(future)
        expect(derive({ ...opts, now: PAST })).toEqual(past)
    })

    test('the switch and a permission that is off flag a future reminder only', () => {
        const opts: Opts = { switchOn: false, canNotify: { ok: true, denied: true }, native: host('ok') }
        expect(derive({ ...opts, now: FUTURE })).toEqual({ kind: 'upcoming', instant: DUE, remindersOff: true, notificationsOff: true })
        expect(derive({ ...opts, now: PAST })).toEqual(upcomingRow)
    })

    test('a record that says the app was not open does not settle', () => {
        const ledger = { a: entry({ state: 'missed', reason: REMIND_MISSED_REASONS.appNotOpen }) }
        expect(derive({ ledger, now: FUTURE, native: host('ok') })).toEqual(upcomingRow)
    })
})

describe('instants', () => {
    test('wall time in a fixed-offset zone', () => {
        expect(wallInstant('2026-12-19', 9, 0, 'Asia/Seoul')).toBe(utc(2026, 12, 19, 0, 0))
        expect(wallInstant('2026-12-19', 9, 0, 'Asia/Bangkok')).toBe(utc(2026, 12, 19, 2, 0))
        expect(wallInstant('2026-12-19', 9, 0, 'UTC')).toBe(DUE)
    })

    test('an unknown zone and a date that does not exist have no instant', () => {
        expect(wallInstant('2026-12-19', 9, 0, 'Not/AZone')).toBeNull()
        expect(wallInstant('2026-02-30', 9, 0, 'UTC')).toBeNull()
    })

    test('a clock gap is the first valid instant after it', () => {
        // New York 2026-03-08: 02:00 EST jumps to 03:00 EDT at 07:00 UTC.
        for (const [h, m] of [[2, 0], [2, 30], [2, 59]]) {
            expect(wallInstant('2026-03-08', h, m, 'America/New_York')).toBe(utc(2026, 3, 8, 7, 0))
        }
        expect(wallInstant('2026-03-08', 3, 0, 'America/New_York')).toBe(utc(2026, 3, 8, 7, 0))
        expect(wallInstant('2026-03-08', 1, 59, 'America/New_York')).toBe(utc(2026, 3, 8, 6, 59))
    })

    test('a clock overlap is the first instance', () => {
        // New York 2026-11-01: 02:00 EDT falls back to 01:00 EST at 06:00 UTC, so 01:30 happens at 05:30 and 06:30 UTC.
        expect(wallInstant('2026-11-01', 1, 30, 'America/New_York')).toBe(utc(2026, 11, 1, 5, 30))
        expect(wallInstant('2026-11-01', 2, 0, 'America/New_York')).toBe(utc(2026, 11, 1, 7, 0))
    })

    test('the instant uses the page zone, never the zone stored on the item', () => {
        const fields = readRemindFields(remind({ zone: 'America/New_York' }))!
        expect(remindInstant(fields, 'Asia/Seoul')).toBe(utc(2026, 12, 19, 0, 0))
        expect(remindInstant(fields, 'Asia/Bangkok')).toBe(utc(2026, 12, 19, 2, 0))
    })

    test('the tag carries id, slot and updated time', () => {
        expect(remindTag(readRemindFields(remind())!)).toBe('rem:a:2026-12-19T09:00:7')
    })
})

describe('derived state', () => {
    test('unreadable and newer-version entries', () => {
        expect(derive({ raw: { id: 'x' } })).toEqual({ kind: 'unreadable' })
        expect(derive({ raw: { ...remind(), target: { kind: 'daily', conversationId: 'c' } } })).toEqual({ kind: 'newer' })
    })

    test('a future item is Upcoming when armed and able, Needs confirmation when unarmed', () => {
        expect(derive()).toEqual({ kind: 'upcoming', instant: DUE, remindersOff: false, notificationsOff: false })
        expect(derive({ armed: false })).toEqual({ kind: 'needs-confirmation', instant: DUE })
    })

    test('a future item where the host cannot notify is Listed only, armed or not, with its reason', () => {
        for (const reason of ['host', 'app'] as const) {
            for (const armed of [true, false]) {
                expect(derive({ canNotify: { ok: false, reason }, armed })).toEqual({ kind: 'listed', instant: DUE, reason })
            }
        }
    })

    test('the switch and a denied permission only flag an Upcoming item', () => {
        expect(derive({ switchOn: false, canNotify: { ok: true, denied: true } }))
            .toEqual({ kind: 'upcoming', instant: DUE, remindersOff: true, notificationsOff: true })
    })

    test('Notified only on a matched notified entry or a posted key', () => {
        const now = DUE + 5 * MIN
        expect(derive({ now, ledger: { a: entry() } })).toEqual({ kind: 'notified', instant: DUE })
        expect(derive({ now, posted: ['rem:a:2026-12-19T09:00:7'] })).toEqual({ kind: 'notified', instant: DUE })
        expect(derive({ now, posted: ['rem:a:2026-12-19T09:00:8'] }).kind).not.toBe('notified')
    })

    test('an entry of another slot or rev is ignored: an edited or restored same-id item is not Notified', () => {
        expect(derive({ ledger: { a: entry({ slot: '2026-12-18T09:00' }) } }).kind).toBe('upcoming')
        expect(derive({ ledger: { a: entry({ rev: 6 }) } }).kind).toBe('upcoming')
        expect(derive({ now: DUE + MIN, armed: false, ledger: { a: entry({ rev: 6 }) } }).kind).toBe('missed')
    })

    test('editing a Notified item to a later date makes it Upcoming', () => {
        const edited = { ...remind({ date: '2027-01-15' }), updatedAt: 99 }
        expect(derive({ raw: edited, now: DUE + MIN, ledger: { a: entry() } })).toMatchObject({ kind: 'upcoming' })
    })

    test('a delivery key survives a zone change: no second post, still Notified (matching is by key, not instant)', () => {
        const seoulInstant = wallInstant('2026-12-19', 9, 0, 'Asia/Seoul')!
        const ledger = { a: entry({ slotAt: seoulInstant }) }
        expect(derive({ zone: 'Asia/Bangkok', now: seoulInstant + 30 * MIN, ledger })).toMatchObject({ kind: 'notified' })
        expect(derive({ zone: 'Asia/Bangkok', now: seoulInstant + 30 * MIN, ledger: {} })).toMatchObject({ kind: 'upcoming' })
    })

    test('a past armed item due after the page started, not settled, with the timer able, stays Upcoming', () => {
        const now = DUE + 5 * MIN
        expect(derive({ now, lifeStart: DUE - MIN }).kind).toBe('upcoming')
        expect(derive({ now, lifeStart: DUE - MIN, ledger: { a: entry({ state: 'missed', reason: REMIND_MISSED_REASONS.appNotOpen }) } }).kind)
            .toBe('upcoming')
    })

    test('a past item is Missed with its recorded reason when the record settles it', () => {
        const now = DUE + 5 * MIN
        expect(derive({ now, lifeStart: DUE - MIN, ledger: { a: entry({ state: 'missed', reason: REMIND_MISSED_REASONS.remindersOff }) } }))
            .toEqual({ kind: 'missed', instant: DUE, cause: 'recorded', reason: REMIND_MISSED_REASONS.remindersOff })
    })

    test('a past item due before the page started, unarmed, or on a host that cannot notify is Missed with its cause', () => {
        const now = DUE + 5 * MIN
        expect(derive({ now, lifeStart: DUE + MIN })).toEqual({ kind: 'missed', instant: DUE, cause: 'not-open', reason: null })
        expect(derive({ now, lifeStart: DUE - MIN, armed: false })).toEqual({ kind: 'missed', instant: DUE, cause: 'not-armed', reason: null })
        expect(derive({ now, lifeStart: DUE - MIN, canNotify: { ok: false, reason: 'app' } }))
            .toEqual({ kind: 'missed', instant: DUE, cause: 'cannot-notify', reason: null })
        expect(derive({ now, lifeStart: DUE + MIN, ledger: { a: entry({ state: 'missed', reason: REMIND_MISSED_REASONS.appNotOpen }) } }))
            .toEqual({ kind: 'missed', instant: DUE, cause: 'recorded', reason: REMIND_MISSED_REASONS.appNotOpen })
    })

    test('the item\'s own zone never moves its instant (zone rows)', () => {
        const raw = remind({ zone: 'America/New_York' })
        expect(derive({ raw, zone: 'Asia/Seoul', now: utc(2026, 12, 19, 0, 0) + MIN, lifeStart: 0 }).kind).toBe('upcoming')
        expect(derive({ raw, zone: 'Asia/Seoul', now: utc(2026, 12, 19, 0, 0) - MIN }))
            .toMatchObject({ kind: 'upcoming', instant: utc(2026, 12, 19, 0, 0) })
    })
})

describe('cap, duplicate and lead time', () => {
    const views = (...raws: unknown[]) => raws.map((raw, index) => readSchedule(raw, index))
    const now = DUE - 60 * MIN

    test('the cap counts readable reminders with a future instant, whatever their arm state, and not Missed or inert ones', () => {
        const list = views(
            remind({ id: 'f1' }), remind({ id: 'f2', date: '2027-01-01' }), remind({ id: 'past', date: '2026-12-01' }),
            { ...remind({ id: 'inert' }), target: { kind: 'self' } }, { id: 'broken' },
        )
        expect(countUpcoming(list, now, 'UTC')).toBe(2)
    })

    test('the 51st is refused: 49 do not reach the cap, 50 do', () => {
        expect(REMIND_UPCOMING_CAP).toBe(50)
        expect(upcomingCapReached(49)).toBe(false)
        expect(upcomingCapReached(50)).toBe(true)
        const fifty = views(...Array.from({ length: 50 }, (_unused, index) => remind({ id: `r${index}` })))
        expect(upcomingCapReached(countUpcoming(fifty, now, 'UTC'))).toBe(true)
    })

    test('a duplicate has the same trimmed text, date and time; an Edit does not duplicate itself', () => {
        const list = views(remind({ id: 'a', text: 'Call' }))
        const candidate = { text: '  Call ', date: '2026-12-19', h: 9, m: 0 }
        expect(hasDuplicate(list, candidate)).toBe(true)
        expect(hasDuplicate(list, candidate, 'a')).toBe(false)
        expect(hasDuplicate(list, { ...candidate, m: 1 })).toBe(false)
        expect(hasDuplicate(list, { ...candidate, date: '2026-12-20' })).toBe(false)
        expect(hasDuplicate(list, { ...candidate, text: 'Call2' })).toBe(false)
    })

    test('the lead rule: past refused, 30 seconds ahead refused, exactly 1 minute accepted', () => {
        expect(checkLeadTime(null, now)).toBe('invalid')
        expect(checkLeadTime(now - 1, now)).toBe('past')
        expect(checkLeadTime(now, now)).toBe('past')
        expect(checkLeadTime(now + 30 * 1000, now)).toBe('too-soon')
        expect(checkLeadTime(now + MIN - 1, now)).toBe('too-soon')
        expect(checkLeadTime(now + MIN, now)).toBe('ok')
    })
})

/**
 * What the list shows on a Node page whose server sends reminders, first match wins. The mutants "a failed read moves a reminder
 * of a server without push to Listed only", "the server's miss keeps the page's reason" and "a reminder the server does not hold
 * reads Upcoming on every device" turn these red.
 */
describe('the states with a server that sends', () => {
    const facts = (standing: RemindServerFacts['standing'], more: Partial<RemindServerFacts> = {}): RemindServerFacts => (
        { standing, down: false, push: true, reminding: true, missed: null, ...more }
    )
    const off: RemindCanNotify = { ok: false, reason: 'host' }
    const PAST = DUE + 60 * MIN
    const listed = (reason: string) => ({ kind: 'listed', instant: DUE, reason })
    const upcoming = { kind: 'upcoming', instant: DUE, remindersOff: false, notificationsOff: false }
    const notified = { kind: 'notified', instant: DUE }

    test.each<[string, Opts, unknown]>([
        ['posted here over a newer version', { posted: [TAG], server: facts('changed') }, notified],
        ['sent by the server', { armed: false, canNotify: off, server: facts('sent'), now: PAST }, notified],
        ['a newer version', { server: facts('changed') }, listed('changed')],
        ['a delete', { server: facts('deleted') }, listed('deleted')],
        ['a restore since the page opened', { server: facts('replaced') }, listed('replaced')],
        ['missed with every switch off', { server: facts('missed', { missed: 'off' }), now: PAST }, { kind: 'missed', instant: DUE, cause: 'server', reason: 'off' }],
        ['missed after 24 hours', { server: facts('missed', { missed: 'too-late' }), now: PAST }, { kind: 'missed', instant: DUE, cause: 'server', reason: 'too-late' }],
        ['waiting, on a page that cannot notify', { armed: false, canNotify: off, server: facts('waiting') }, upcoming],
        ['waiting past the due time', { armed: false, canNotify: off, server: facts('waiting'), now: PAST }, upcoming],
        ['waiting, no device on, this page can post', { server: facts('waiting', { reminding: false }) }, upcoming],
        ['waiting, no device on, this page cannot post', { canNotify: off, server: facts('waiting', { reminding: false }) }, listed('no-device')],
        ['waiting, no device on, not confirmed here', { armed: false, server: facts('waiting', { reminding: false }), now: PAST }, listed('no-device')],
        ['waiting, no device on, switch off here', { switchOn: false, server: facts('waiting', { reminding: false }) }, listed('no-device')],
        ['not on the server, confirmed here', { server: facts('none') }, { ...upcoming, onlyHere: true }],
        ['not on the server, not confirmed', { armed: false, server: facts('none') }, { kind: 'needs-confirmation', instant: DUE }],
        ['not on the server, this page cannot notify', { canNotify: off, server: facts('none') }, { kind: 'needs-confirmation', instant: DUE }],
        ['not on a server without push', { canNotify: off, server: facts('none', { push: false, reminding: false }) }, listed('host')],
        ['not on the server, past', { armed: false, server: facts('none'), now: PAST }, { kind: 'missed', instant: DUE, cause: 'not-armed', reason: null }],
        ['no answer: would need confirmation', { armed: false, server: facts('unknown', { down: true }) }, listed('server')],
        ['no answer: would be listed', { canNotify: off, server: facts('unknown', { down: true }) }, listed('server')],
        ['no answer: an unrecorded miss', { armed: false, server: facts('unknown', { down: true }), now: PAST }, listed('server')],
        ['no answer: confirmed here', { server: facts('unknown', { down: true }) }, upcoming],
        ['no answer: a recorded miss', { ledger: { a: entry({ state: 'missed', reason: REMIND_MISSED_REASONS.remindersOff }) }, server: facts('unknown', { down: true }), now: PAST },
            { kind: 'missed', instant: DUE, cause: 'recorded', reason: REMIND_MISSED_REASONS.remindersOff }],
        ['no answer from a server without push', { armed: false, server: facts('unknown', { down: false, push: false }) }, { kind: 'needs-confirmation', instant: DUE }],
    ])('%s', (_name, opts, expected) => {
        expect(derive(opts)).toEqual(expected)
    })
})
