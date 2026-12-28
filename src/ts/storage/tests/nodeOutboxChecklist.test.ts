// @vitest-environment node
/**
 * S1 the server side of the checklist record in the schedule outbox (`server/node/scheduleOutbox.cjs`) over the real lease and
 * state file: stored only with the `checklist` token and no body, listed `deliver`, consumed, and `dropped` after a restore.
 * New rule: at the pre-change base the append of a checklist is refused 400.
 */
import { afterEach, describe, expect, test } from 'vitest'
import { change, cleanupTempDirs, createOutboxRig, nextWriteId, type Answer, type OutboxRig } from './scheduleTestHarness'

afterEach(() => {
    cleanupTempDirs()
})

interface Item {
    key: string
    class: string
    header?: Record<string, unknown>
}

const KEY = '00000000-0000-4000-8000-000000000001'

function headerOf(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        v: 1,
        kind: 'checklist',
        key: KEY,
        restoreGen: 0,
        at: 5,
        needs: ['checklist'],
        bodyBytes: 0,
        blob: { kind: 'sched-checklist', v: 1, conversationId: 'c1' },
        ...overrides,
    }
}

function requestOf(header: Record<string, unknown>, body = ''): { header: string, body64: string } {
    return { header: JSON.stringify(header), body64: Buffer.from(body).toString('base64') }
}

function readyRig(): OutboxRig {
    const rig = createOutboxRig({})
    expect(rig.state.put(change(0, { a: 1 })).status).toBe(200)
    return rig
}

function items(answer: Answer): Item[] {
    expect(answer.status).toBe(200)
    return answer.body.items as Item[]
}

describe('S1 a checklist record on the server', () => {
    test('it is stored, listed deliver with its header and consumed', () => {
        const rig = readyRig()
        expect(rig.outbox.append(requestOf(headerOf()))).toMatchObject({ status: 200 })
        const listed = items(rig.outbox.list())
        expect(listed.map((item) => item.class)).toEqual(['deliver'])
        expect(listed[0].header).toMatchObject({ kind: 'checklist', needs: ['checklist'] })
        expect(rig.outbox.consume({ key: KEY, as: 'deliver', restoreGen: 0 })).toMatchObject({ status: 200, body: { result: 'removed' } })
        expect(items(rig.outbox.list())).toEqual([])
    })

    test('after a restore it is dropped', () => {
        const rig = readyRig()
        expect(rig.outbox.append(requestOf(headerOf())).status).toBe(200)
        expect(rig.state.put({ kind: 'restore-clear', ifRev: 1, writeId: nextWriteId(), doc: {} }).status).toBe(200)
        expect(items(rig.outbox.list()).map((item) => item.class)).toEqual(['dropped'])
    })

    test.each([
        ['no needs', headerOf({ needs: undefined }), ''],
        ['an empty needs list', headerOf({ needs: [] }), ''],
        ['another known token only', headerOf({ needs: ['tool-outcomes'] }), ''],
        ['an unknown token beside it', headerOf({ needs: ['checklist', 'future-token'] }), ''],
        ['a body', headerOf({ bodyBytes: 1 }), 'x'],
    ])('a checklist with %s is refused 400', (_label, header, body) => {
        const rig = readyRig()
        expect(rig.outbox.append(requestOf(header, body))).toMatchObject({ status: 400, body: { code: 'schedule-outbox-bad-request' } })
        expect(items(rig.outbox.list())).toEqual([])
    })
})
