/**
 * The pure parts of a scheduled run's tool report (`schedTools.ts`): the run id the page derives again, the clipped names, the
 * `tools` member and the fit rule that keeps it from costing a reply its delivery.
 */
import { describe, expect, test } from 'vitest'
import { clipToolName, exceptionReportHeader, fitHeader, schedRunId, toolsMember, HEADER_LINE_BYTES, TOOLS_MEMBER_BYTES, type ToolsMember, type ToolsReport } from '../schedTools'
import { schedRecordKey } from '../scheduleRecordKey'

const report = (rows: ToolsReport['rows'], extra: Partial<ToolsReport> = {}): ToolsReport => ({ ran: 3, policy: 'deny', rows, overflow: 0, undo: null, ...extra })
const row = (tool: string, n = 1): ToolsReport['rows'][number] => ({ tool, cap: 'free', outcome: 'denied', reason: 'class', n })
const bytes = (text: string): number => new TextEncoder().encode(text).length

describe('T3b-33 schedRunId', () => {
    test('is pure, 42 characters, never an attended 6-hex id and never a record key', () => {
        const id = schedRunId('r1', '2026-12-19T11:55', 1797681300000)
        expect(id).toHaveLength(42)
        expect(id).toBe(schedRunId('r1', '2026-12-19T11:55', 1797681300000))
        expect(id).not.toMatch(/^[0-9a-f]{6}$/)
        for (let attempt = 1; attempt <= 3; attempt++) {
            expect(id).not.toContain(schedRecordKey('r1', '2026-12-19T11:55', 1797681300000, attempt))
        }
    })

    test('depends on the occurrence only: the item, the slot and its time', () => {
        const base = schedRunId('r1', 'a', 1)
        expect(schedRunId('r2', 'a', 1)).not.toBe(base)
        expect(schedRunId('r1', 'b', 1)).not.toBe(base)
        expect(schedRunId('r1', 'a', 2)).not.toBe(base)
    })
})

describe('T3b-27 clipToolName', () => {
    test('escapes bidi controls, drops C0 controls and keeps at most 64 code points', () => {
        expect(clipToolName('a‮b\u0000c\u001fd')).toBe('a\\u202ebcd')
        const long = '\u{1F600}'.repeat(100)
        expect(Array.from(clipToolName(long))).toHaveLength(64)
        expect(clipToolName('x'.repeat(10_000))).toHaveLength(64)
        expect(clipToolName('folder_write')).toBe('folder_write')
    })
})

describe('T3b-27 toolsMember', () => {
    test('clips names, keeps at most 16 rows and counts the rest in more', () => {
        const rows = Array.from({ length: 18 }, (_unused, i) => row(`tool-${i}`, 2))
        const member = toolsMember(report(rows, { overflow: 1 }))
        expect(member.exceptions).toHaveLength(16)
        expect(member.more).toBe(1 + 4)
        expect(member.ran).toBe(3)
        expect(member.undo).toBeUndefined()
        expect(member.end).toBeUndefined()
    })

    test('carries undo and the end cause only when there are some', () => {
        const member = toolsMember(report([], { undo: { ws: 'assistant:a', run: 'r' } }), 'day-tokens')
        expect(member).toEqual({ ran: 3, policy: 'deny', exceptions: [], undo: { ws: 'assistant:a', run: 'r' }, end: 'day-tokens' })
    })
})

describe('T3b-27 fitHeader', () => {
    const build = (blobPadding = ''): ((tools: ToolsMember | null) => string) => (tools) => JSON.stringify({
        v: 1, kind: 'reply', key: 'k', ...(tools === null ? {} : { needs: ['tool-outcomes'] }), blob: { pad: blobPadding, ...(tools === null ? {} : { tools }) },
    })

    test('a member that fits is sent whole', () => {
        const member = toolsMember(report([row('a'), row('b')]))
        const line = fitHeader(build(), member)
        expect(JSON.parse(line).blob.tools.exceptions).toHaveLength(2)
        expect(JSON.parse(line).needs).toEqual(['tool-outcomes'])
    })

    test('sixteen 10 KB model tool names do not cost the reply: the line fits, the names are clipped', () => {
        const rows = Array.from({ length: 16 }, (_unused, i) => row(`${i}`.padEnd(10_000, 'x')))
        const line = fitHeader(build(), toolsMember(report(rows)))
        expect(bytes(line)).toBeLessThanOrEqual(HEADER_LINE_BYTES)
        const sent = JSON.parse(line).blob.tools as ToolsMember
        expect(sent.exceptions.every((entry) => Array.from(entry.tool).length <= 64)).toBe(true)
        expect(bytes(JSON.stringify(sent))).toBeLessThanOrEqual(TOOLS_MEMBER_BYTES)
    })

    test('rows move into more, last first, while the member is over its own limit', () => {
        const rows = Array.from({ length: 16 }, (_unused, i) => ({ ...row(`t${i}`), cap: 'c'.repeat(400) }))
        const line = fitHeader(build(), toolsMember(report(rows)))
        const sent = JSON.parse(line).blob.tools as ToolsMember
        expect(bytes(JSON.stringify(sent))).toBeLessThanOrEqual(TOOLS_MEMBER_BYTES)
        expect(sent.exceptions.length).toBeLessThan(16)
        expect(sent.exceptions.length + (sent.more ?? 0)).toBe(16)
        expect(sent.exceptions.map((entry) => entry.tool)).toEqual(rows.slice(0, sent.exceptions.length).map((entry) => entry.tool))
    })

    test('a dropped row adds its own call count to more, on top of the overflow already counted', () => {
        const rows = Array.from({ length: 16 }, (_unused, i) => ({ ...row(`t${i}`, 3), cap: 'c'.repeat(400) }))
        const line = fitHeader(build(), toolsMember(report(rows, { overflow: 2 })))
        const sent = JSON.parse(line).blob.tools as ToolsMember
        const dropped = 16 - sent.exceptions.length
        expect(dropped).toBeGreaterThan(1)
        expect(sent.more).toBe(2 + 3 * dropped)
    })

    test('a header that cannot carry even the minimal member is the tool-free one; with no fallback it is null', () => {
        const near = build('p'.repeat(HEADER_LINE_BYTES - 150))
        const member = toolsMember(report([row('a')], { undo: { ws: 'assistant:abc', run: 'sched-x' } }))
        const line = fitHeader(near, member)
        expect(JSON.parse(line)).not.toHaveProperty('needs')
        expect(bytes(line)).toBeLessThanOrEqual(HEADER_LINE_BYTES)
        expect(fitHeader(near, member, false)).toBeNull()
    })

    test('no member is the tool-free header', () => {
        expect(JSON.parse(fitHeader(build(), null))).not.toHaveProperty('needs')
    })
})

describe('exceptionReportHeader', () => {
    test('is the one producer: kind, needs, no body and the same blob as the reply with the tools member', () => {
        const member = toolsMember(report([row('a')]))
        const line = exceptionReportHeader({ kind: 'sched', v: 1, id: 'r1' }, 'key-1', 2, 99, member)
        expect(JSON.parse(line)).toEqual({
            v: 1, kind: 'exception-report', key: 'key-1', restoreGen: 2, at: 99, needs: ['tool-outcomes'], bodyBytes: 0,
            blob: { kind: 'sched', v: 1, id: 'r1', tools: member },
        })
    })
})
