// @vitest-environment node
/**
 * S1 the server side of the summary record in the schedule outbox (`server/node/scheduleOutbox.cjs`) over the real lease and
 * state file: stored only with the `summary` token and a body, listed `deliver`, read, consumed, and `dropped` after a restore.
 * New rule: at the pre-change base the append of a summary is refused 400.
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

function headerOf(body: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        v: 1,
        kind: 'summary',
        key: KEY,
        restoreGen: 0,
        at: 5,
        needs: ['summary'],
        bodyBytes: Buffer.byteLength(body),
        blob: { kind: 'sched-summary', v: 1, conversationId: 'c1' },
        ...overrides,
    }
}

function requestOf(header: Record<string, unknown>, body: string): { header: string, body64: string } {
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

describe('S1 a summary record on the server', () => {
    test('it is stored, listed deliver with its header, read, and consumed', () => {
        const rig = readyRig()
        expect(rig.outbox.append(requestOf(headerOf('the summary'), 'the summary'))).toMatchObject({ status: 200 })
        const listed = items(rig.outbox.list())
        expect(listed.map((item) => item.class)).toEqual(['deliver'])
        expect(listed[0].header).toMatchObject({ kind: 'summary', needs: ['summary'] })
        const read = rig.outbox.readBody({ key: KEY, offset: 0, len: 1024 })
        expect(Buffer.from(read.body.b64 as string, 'base64').toString()).toBe('the summary')
        expect(rig.outbox.consume({ key: KEY, as: 'deliver', restoreGen: 0 })).toMatchObject({ status: 200, body: { result: 'removed' } })
        expect(items(rig.outbox.list())).toEqual([])
    })

    test('after a restore it is dropped', () => {
        const rig = readyRig()
        expect(rig.outbox.append(requestOf(headerOf('x'), 'x')).status).toBe(200)
        expect(rig.state.put({ kind: 'restore-clear', ifRev: 1, writeId: nextWriteId(), doc: {} }).status).toBe(200)
        expect(items(rig.outbox.list()).map((item) => item.class)).toEqual(['dropped'])
    })

    test.each([
        ['no needs', headerOf('x', { needs: undefined }), 'x'],
        ['an empty needs list', headerOf('x', { needs: [] }), 'x'],
        ['another known token only', headerOf('x', { needs: ['tool-outcomes'] }), 'x'],
        ['an unknown token beside it', headerOf('x', { needs: ['summary', 'future-token'] }), 'x'],
        ['no body', headerOf(''), ''],
    ])('a summary with %s is refused 400', (_label, header, body) => {
        const rig = readyRig()
        expect(rig.outbox.append(requestOf(header, body))).toMatchObject({ status: 400, body: { code: 'schedule-outbox-bad-request' } })
        expect(items(rig.outbox.list())).toEqual([])
    })
})
