// @vitest-environment node

/**
 * T3b-33 page half: the run id the page derives for an imported scheduled reply equals the id the runner reports (`tools.undo.run`)
 * and journals, only the turn the intake wrote (`<record key>/a`) derives one, and a regenerated or attended reply derives none.
 * The turns have the shape `importOccurrence` gives them (user turn `<key>/u` with `sched` and the slot time, assistant turn
 * `<key>/a`); the end-to-end import through the real intake is in `nodeIntake.test.ts`.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('src/ts/toast/toastHost.svelte', () => ({ postToast: () => 1, postUndoToast: () => 1 }))

import type { Turn } from '../../conversations/conversationModel'
import { schedRecordKey } from '../scheduleRecordKey'
import { schedRunId, toolsMember } from '../schedTools'
import { scheduledReplyRun } from '../scheduleToolReport'

const SLOT = '2026-12-22T08:00'
const SLOT_AT = 1_766_390_400_000

function importedPair(attempt: number, over: { id?: string, slot?: string, at?: number } = {}): [Turn, Turn] {
    const key = schedRecordKey('r1', SLOT, SLOT_AT, attempt)
    return [
        { id: `${key}/u`, role: 'user', content: 'water the plants', at: over.at ?? SLOT_AT, sched: { id: over.id ?? 'r1', slot: over.slot ?? SLOT } },
        { id: `${key}/a`, role: 'assistant', content: 'done', at: SLOT_AT + 5_000, state: 'done' },
    ]
}

describe('scheduledReplyRun', () => {
    test('derives the runner\'s own run id, which is also what the record reports as tools.undo.run', () => {
        const run = schedRunId('r1', SLOT, SLOT_AT)
        const reported = toolsMember({ ran: 1, policy: 'deny', rows: [], overflow: 0, undo: { ws: 'assistant:x', run } })
        const turns = [...importedPair(1)]
        expect(scheduledReplyRun(turns, turns[1].id)).toBe(run)
        expect(scheduledReplyRun(turns, turns[1].id)).toBe(reported.undo?.run)
    })

    test('is 42 characters, never the 6-hex id of an attended run, and never an attempt\'s record key', () => {
        const run = scheduledReplyRun(importedPair(1), importedPair(1)[1].id)
        expect(run).toHaveLength(42)
        expect(run).not.toMatch(/^[0-9a-f]{6}$/)
        for (let attempt = 1; attempt <= 8; attempt++) {
            expect(run).not.toBe(schedRecordKey('r1', SLOT, SLOT_AT, attempt))
        }
    })

    test.each([1, 2, 3, 8])('every attempt key up to the intake\'s bound derives the same run (attempt %i)', (attempt) => {
        const pair = importedPair(attempt)
        expect(scheduledReplyRun([...pair], pair[1].id)).toBe(schedRunId('r1', SLOT, SLOT_AT))
    })

    test('an attempt key past the bound, and an attempt key of another occurrence, derive none', () => {
        const past = importedPair(9)
        expect(scheduledReplyRun([...past], past[1].id)).toBeNull()
        const other = importedPair(1, { slot: '2026-12-23T08:00' })
        const turns = [other[0], { ...other[1], id: `${schedRecordKey('r1', SLOT, SLOT_AT, 1)}/a` }]
        expect(scheduledReplyRun(turns, turns[1].id)).toBeNull()
    })

    test('a regenerated assistant turn after the same user turn gets no run, whatever the user turn carries', () => {
        const [user, assistant] = importedPair(1)
        const regenerated: Turn = { id: '5f0e1c2a-9d0b-4b53-8f7a-0a7e2d7d5c11', role: 'assistant', content: 'again', at: SLOT_AT + 9_000, state: 'done' }
        const turns = [user, assistant, regenerated]
        expect(scheduledReplyRun(turns, regenerated.id)).toBeNull()
        expect(scheduledReplyRun([user, regenerated], regenerated.id)).toBeNull()
        expect(scheduledReplyRun(turns, assistant.id)).toBe(schedRunId('r1', SLOT, SLOT_AT))
    })

    test('an attended reply, a user turn, the first turn and a missing turn derive none', () => {
        const attended: Turn[] = [
            { id: 'u1', role: 'user', content: 'hi', at: SLOT_AT },
            { id: `${schedRecordKey('r1', SLOT, SLOT_AT, 1)}/a`, role: 'assistant', content: 'hello', at: SLOT_AT + 1 },
        ]
        expect(scheduledReplyRun(attended, attended[1].id)).toBeNull()
        const pair = importedPair(1)
        expect(scheduledReplyRun([...pair], pair[0].id)).toBeNull()
        expect(scheduledReplyRun([pair[1]], pair[1].id)).toBeNull()
        expect(scheduledReplyRun([...pair], 'nobody')).toBeNull()
    })

    test('a user turn whose slot time was changed derives none: the key no longer matches', () => {
        const pair = importedPair(1, { at: SLOT_AT + 1 })
        expect(scheduledReplyRun([...pair], pair[1].id)).toBeNull()
    })
})
