/**
 * Lands a waiting call in the conversation store the way the page does: the entry and header builders the runner uses, and the
 * real intake over a listing of the one record. FAKE: the transport of the listing, the save loop and the proof of the tree.
 * The test mocks what the page intake seams touch.
 */
import type { SchedAnswer, SchedOutboxPage, SchedOutcomeRow } from 'src/ts/android/schedHost'
import type { RunCommitDeps } from 'src/ts/storage/commitWait'
import { nodeIntakeSeams } from 'src/ts/process/utility/schedules/nodeIntakeHost'
import { buildPauseEntry, landingHeader, type PausedCallOutcome } from 'src/ts/process/utility/schedules/pausedCall'
import { createScheduleIntake } from 'src/ts/process/utility/schedules/scheduleIntake'
import type { RunSteps } from 'src/ts/process/utility/schedules/schedSteps'
import { schedRecordKey } from 'src/ts/process/utility/schedules/scheduleRecordKey'

export const LANDED_SLOT = '2026-12-22T08:00'
export const LANDED_SLOT_AT = 1_766_390_400_000

export type LandedCall = {
    conversationId: string
    /** The attempt of the record's key: a waiting call's is 6, a run's own record is 1 to 3. */
    attempt: number
    path: string
    outcome: PausedCallOutcome
    reason?: string
    /** The steps of the part of the run that asked, as the record names them after the asked call. */
    steps?: RunSteps
}

/** The run item the intake finds the record's schedule by. */
export const landedRunItem = (conversationId: string) => ({
    v: 1, id: 'r1', action: 'run', target: { kind: 'conversation', conversationId }, trigger: { kind: 'daily', at: '08:00' }, createdAt: 1,
    updatedAt: 1, text: 'ping',
})

/** Imports the record and answers the id of its assistant turn. */
export async function landCall(call: LandedCall): Promise<string> {
    const key = schedRecordKey('r1', LANDED_SLOT, LANDED_SLOT_AT, call.attempt)
    const entry = buildPauseEntry({
        blob: {
            v: 1, kind: 'sched', id: 'r1', slot: LANDED_SLOT, slotAt: LANDED_SLOT_AT, conversationId: call.conversationId, stamp: 's1', text: 'ping',
            preset: { id: 'p1', name: 'Fixer' }, format: 'm', readRule: { kind: 'node-text', v: 1, usage: null },
        },
        arm: { hash: 'h'.repeat(64), at: 10 },
        itemAt: 20,
        assistant: '11111111-2222-4333-8444-555555555555',
        call: { name: 'folder_write', url: 'internal:folder', args: { path: call.path, content: 'new' }, pre: 'absent' },
        request: { summary: 'write', kind: 'mutating', view: { action: [], instructionTarget: false, replacement: null, offerAlways: false } },
        report: { ran: 0, policy: 'deny', rows: [], overflow: 0, undo: null },
        external: null,
    })
    if (entry === null) {
        throw new Error('the entry builder refused')
    }
    const header = JSON.parse(landingHeader({
        key, restoreGen: 0, at: LANDED_SLOT_AT + 2000, stamp: 's1', entry, outcome: call.outcome,
        ...(call.reason === undefined ? {} : { reason: call.reason }),
        ...(call.steps === undefined ? {} : { steps: call.steps }),
    })) as { needs: string[], blob: Record<string, unknown> }
    let records = [{ claimKey: key, state: 'terminal' as const, outcome: 'done' as const, status: 200, blob: JSON.stringify(header.blob), needs: header.needs }]
    const ok = <T,>(value: T): SchedAnswer<T> => ({ kind: 'ok', value })
    let marks = 0
    let committed = 0
    const deps: RunCommitDeps = {
        getMarkCount: () => marks, getCommittedMarkCount: () => committed, afterNextCommit: () => { },
        // Like the live loop, a save request adds a mark and the commit covers it.
        requestSaveNow: () => { marks += 1; committed = marks }, isStopped: () => false, onStopped: () => () => { },
        setTimer: (callback) => setTimeout(callback, 0) as unknown as number, clearTimer: (handle) => clearTimeout(handle), now: () => Date.now(),
    }
    const intake = createScheduleIntake({
        ...nodeIntakeSeams(),
        host: {
            listOutcomes: async () => ok(records.map((record): SchedOutcomeRow => ({ claimKey: record.claimKey, id: 'r1', slot: LANDED_SLOT, slotAt: LANDED_SLOT_AT, state: 'done', at: LANDED_SLOT_AT }))),
            outboxList: async (): Promise<SchedAnswer<SchedOutboxPage>> => ok({ items: records.map(({ claimKey, ...record }) => ({ key: claimKey, ...record })), next: null }),
            outboxRead: async () => ok({ b64: '', total: 0 }),
            outboxConsume: async () => {
                records = []
                return ok({ result: 'removed', flushed: true })
            },
            ack: async () => ok(true),
        },
        commitDeps: () => deps,
        stamp: () => ({ known: true, stamp: 's1' }),
        cannotSave: () => null,
        proveDead: async (judge) => ({ current: true, value: judge() }),
        emit: () => { },
    })
    await intake.start('visible')
    return `${key}/a`
}
