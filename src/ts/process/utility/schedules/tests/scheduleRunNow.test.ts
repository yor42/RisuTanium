/**
 * T14, new tests (they fail before the change only because the API is absent): the pure eligibility of one listed run for
 * Run now, over literal list entries. The mutants "offer `prior` or failed" and "drop the already-done check" (M15) turn these red;
 * the listing-backed rows are in `runCommandsRunNow.test.ts`.
 */
import { describe, expect, test } from 'vitest'
import type { RunFields, RunListEntry } from '../runCommands'
import type { ScheduleRunEntry } from '../scheduleLedger'
import { runNowEligibility } from '../scheduleRunNow'

const FIELDS: RunFields = { id: 'r1', conversationId: 'c1', presetId: 'p1', text: 'Check the plants', h: 13, m: 0, repeat: { kind: 'daily' } }

function last(extra: Partial<ScheduleRunEntry> = {}): ScheduleRunEntry {
    return { slot: '2026-12-19T13:00', slotAt: 1000, state: 'missed', reason: 'late', at: 2000, owner: null, ...extra }
}

function entryOf(over: Partial<RunListEntry> = {}): RunListEntry {
    return {
        view: {
            status: 'readable', index: 0, raw: {},
            envelope: { v: 1, id: 'r1', action: 'run', targetKind: 'utility', triggerKind: 'wall', createdAt: 1, updatedAt: 1, paused: false },
        },
        fields: FIELDS, title: 'Plants', conversationGone: false, presetName: 'Alpha', group: 'active', nextAt: null, last: last(), ...over,
    }
}

describe('runNowEligibility', () => {
    test('a missed newest entry is offered, and the target carries what the send and the record need', () => {
        expect(runNowEligibility(entryOf())).toEqual({
            ok: true,
            target: { id: 'r1', conversationId: 'c1', text: 'Check the plants', slot: '2026-12-19T13:00', slotAt: 1000, state: 'missed', reason: 'late' },
        })
    })

    test('a missed entry with no reason has a null reason', () => {
        const read = runNowEligibility(entryOf({ last: last({ reason: undefined }) }))
        expect(read.ok && read.target.reason).toBeNull()
    })

    test.each(['paused', 'needs-confirmation', 'preset', 'cap-runs', 'cap-tokens', 'prompt-too-long'])('a skipped %s entry is offered', (reason) => {
        const read = runNowEligibility(entryOf({ last: last({ state: 'skipped', reason }) }))
        expect(read).toMatchObject({ ok: true, target: { state: 'skipped', reason } })
    })

    test.each(['conversation', 'saving-stopped', 'conversation-full', 'conversation-cap', 'assistant', 'changed'])('a skipped %s entry is not offered', (reason) => {
        expect(runNowEligibility(entryOf({ last: last({ state: 'skipped', reason }) }))).toEqual({ ok: false, reason: 'not-offered' })
    })

    test.each(['failed', 'claimed', 'done'] as const)('a %s entry is not offered', (state) => {
        expect(runNowEligibility(entryOf({ last: last({ state, reason: state === 'failed' ? 'interrupted' : undefined }) }))).toEqual({ ok: false, reason: 'not-offered' })
    })

    test('a slot already done by you is already-done, not offered again', () => {
        expect(runNowEligibility(entryOf({ last: last({ state: 'done', reason: 'by-you' }) }))).toEqual({ ok: false, reason: 'already-done' })
    })

    test('an entry with no fields or an inert view is unreadable', () => {
        expect(runNowEligibility(entryOf({ fields: null }))).toEqual({ ok: false, reason: 'unreadable' })
        const inert = entryOf()
        expect(runNowEligibility({ ...inert, view: { ...inert.view, status: 'inert' } as RunListEntry['view'] })).toEqual({ ok: false, reason: 'unreadable' })
    })

    test('a conversation that is gone is refused before the ledger is looked at', () => {
        expect(runNowEligibility(entryOf({ conversationGone: true }))).toEqual({ ok: false, reason: 'conversation-gone' })
        expect(runNowEligibility(entryOf({ conversationGone: true, last: null }))).toEqual({ ok: false, reason: 'conversation-gone' })
    })

    test('no ledger entry (none, unreadable state or an entry that is not a run entry) is no-entry', () => {
        expect(runNowEligibility(entryOf({ last: null }))).toEqual({ ok: false, reason: 'no-entry' })
    })
})
