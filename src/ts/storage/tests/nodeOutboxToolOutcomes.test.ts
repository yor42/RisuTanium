// @vitest-environment node
/**
 * T3b-34 the server side of tool outcomes in the schedule outbox (`server/node/scheduleOutbox.cjs`) over the real lease and
 * state file: the `tool-outcomes` and `external-transfer` tokens are known, and a record of kind `exception-report` is accepted only with that token,
 * no body bytes and an empty body64; anything else of that kind, and any other token, stays refused at append and listed
 * `unreadable` when found on disk. Records come from a real `append` or the real `encodeRecord`; the header shape is the one
 * the runner's header builders write (kind, key, restoreGen, at, bodyBytes, needs, blob).
 * New rule: at the pre-change base the append of a `tool-outcomes` record is refused 400.
 */
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { change, cleanupTempDirs, createOutboxRig, outboxModule, type Answer, type OutboxRig } from './scheduleTestHarness'

afterEach(() => {
    cleanupTempDirs()
})

interface Item {
    key: string
    class: string
    header?: Record<string, unknown>
}

const keyOf = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`

function headerOf(key: string, body: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        v: 1,
        kind: 'reply',
        key,
        restoreGen: 0,
        at: 5,
        bodyBytes: Buffer.byteLength(body),
        blob: { kind: 'sched', v: 1, text: 'hello' },
        ...overrides,
    }
}

function reportHeader(key: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return headerOf(key, '', { kind: 'exception-report', needs: ['tool-outcomes'], bodyBytes: 0, ...overrides })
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

function classOf(rig: OutboxRig, key: string): string | undefined {
    return items(rig.outbox.list()).find((item) => item.key === key)?.class
}

function seedRecord(rig: OutboxRig, key: string, headerLine: string, body = ''): void {
    const dir = join(rig.dir, outboxModule.OUTBOX_DIR)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, `${key}.rec`), outboxModule.encodeRecord({
        epoch: rig.state.outboxView().epoch,
        storedAt: 1_700_000_001_000,
        headerLine,
        body: Buffer.from(body),
    }))
}

describe('T3b-34 the tool-outcomes token and the exception-report kind at append', () => {
    test('the token is known to this build', () => {
        expect(outboxModule.KNOWN_NEEDS).toEqual(['tool-outcomes', 'external-transfer', 'paused-call', 'paused-run', 'summary', 'checklist', 'cards'])
    })

    test('a reply naming tool-outcomes is stored and delivered with its body', () => {
        const rig = readyRig()
        const answer = rig.outbox.append(requestOf(headerOf(keyOf(1), 'reply', { needs: ['tool-outcomes'] }), 'reply'))
        expect(answer.status).toBe(200)
        expect(classOf(rig, keyOf(1))).toBe('deliver')
    })

    test('an exception-report with the token, no body bytes and an empty body64 is stored and listed deliver with its header', () => {
        const rig = readyRig()
        expect(rig.outbox.append(requestOf(reportHeader(keyOf(1)))).status).toBe(200)

        const listed = items(rig.outbox.list()).find((item) => item.key === keyOf(1))
        expect(listed?.class).toBe('deliver')
        expect(listed?.header).toMatchObject({ kind: 'exception-report', needs: ['tool-outcomes'], bodyBytes: 0 })
    })

    test.each([
        ['no needs', reportHeader(keyOf(1), { needs: undefined }), ''],
        ['an empty needs list', reportHeader(keyOf(1), { needs: [] }), ''],
        ['another token only', reportHeader(keyOf(1), { needs: ['future-token'] }), ''],
        ['the token and another token', reportHeader(keyOf(1), { needs: ['tool-outcomes', 'future-token'] }), ''],
        ['body bytes', reportHeader(keyOf(1), { bodyBytes: 1 }), 'x'],
        ['a body64 with no bodyBytes', reportHeader(keyOf(1)), 'x'],
    ])('an exception-report with %s is refused 400 with zero fs operations', (_label, header, body) => {
        const rig = readyRig()
        rig.rec.clearLog()
        const request = _label === 'a body64 with no bodyBytes'
            ? { header: JSON.stringify(header), body64: Buffer.from(body).toString('base64') }
            : requestOf(header, body)
        expect(rig.outbox.append(request)).toMatchObject({ status: 400, body: { code: 'schedule-outbox-bad-request' } })
        expect(rig.rec.log).toEqual([])
    })

    test('a kind other than reply and exception-report, and a token other than tool-outcomes on a reply, are still refused', () => {
        const rig = readyRig()
        expect(rig.outbox.append(requestOf(headerOf(keyOf(1), 'x', { kind: 'future' }), 'x')).status).toBe(400)
        expect(rig.outbox.append(requestOf(headerOf(keyOf(2), 'x', { needs: ['future-token'] }), 'x')).status).toBe(400)
    })
})

describe('T3b-34 records found on disk', () => {
    function rigWith(): OutboxRig {
        return readyRig()
    }

    test('a valid exception-report and a reply with the token list deliver', () => {
        const rig = rigWith()
        seedRecord(rig, keyOf(1), JSON.stringify(reportHeader(keyOf(1))))
        seedRecord(rig, keyOf(2), JSON.stringify(headerOf(keyOf(2), 'reply', { needs: ['tool-outcomes'] })), 'reply')
        expect(classOf(rig, keyOf(1))).toBe('deliver')
        expect(classOf(rig, keyOf(2))).toBe('deliver')
    })

    test.each([
        ['an exception-report with no needs', (key: string) => JSON.stringify(reportHeader(key, { needs: undefined })), ''],
        ['an exception-report with an unknown token', (key: string) => JSON.stringify(reportHeader(key, { needs: ['tool-outcomes', 'future-token'] })), ''],
        ['an exception-report that carries a body', (key: string) => JSON.stringify(reportHeader(key, { bodyBytes: 1 })), 'x'],
        ['a kind this build does not know', (key: string) => JSON.stringify(headerOf(key, '', { kind: 'future' })), ''],
    ])('%s lists unreadable and its bytes stay', (_label, headerLine, body) => {
        const rig = rigWith()
        seedRecord(rig, keyOf(1), headerLine(keyOf(1)), body)
        expect(classOf(rig, keyOf(1))).toBe('unreadable')
        const dir = join(rig.dir, outboxModule.OUTBOX_DIR)
        expect(existsSync(join(dir, `${keyOf(1)}.rec`))).toBe(true)
        expect(readdirSync(dir)).toEqual([`${keyOf(1)}.rec`])
        rmSync(join(dir, `${keyOf(1)}.rec`))
    })
})

describe('T3 a record that reports picked servers names external-transfer', () => {
    test('a reply and an exception-report naming both tokens are stored and listed with their headers', () => {
        const rig = readyRig()
        const needs = ['tool-outcomes', 'external-transfer']
        expect(rig.outbox.append(requestOf(headerOf(keyOf(1), 'reply', { needs }), 'reply'))).toMatchObject({ status: 200 })
        expect(rig.outbox.append(requestOf(reportHeader(keyOf(2), { needs })))).toMatchObject({ status: 200 })
        const listed = items(rig.outbox.list())
        expect(listed.map((item) => item.class)).toEqual(['deliver', 'deliver'])
        expect(listed.map((item) => item.header?.needs)).toEqual([needs, needs])
    })
})

