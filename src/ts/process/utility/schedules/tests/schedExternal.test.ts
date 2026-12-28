/**
 * T28 the size rule of a record that reports picked servers (`fitExternalHeader`) and the page's reader of the member. Names
 * are cleaned the way the producer cleans them (`clipToolName`). New rule: the module does not exist at the pre-change base.
 */
import { describe, expect, test } from 'vitest'
import { language } from '../../../../../lang'
import {
    EXTERNAL_MEMBER_BYTES, EXTERNAL_WHY, fitExternalHeader, readExternalMember, type ExternalMember, type ExternalServerRow, type ExternalWhy,
} from '../schedExternal'
import { clipToolName, HEADER_LINE_BYTES, toolsMember, type ToolsMember } from '../schedTools'

const bytes = (value: unknown): number => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value)).length
const WHY: ExternalWhy[] = ['permission-unread', 'private-address', 'not-needed']

type Shape = { name: (i: number) => string, tools: number, toolName: (i: number, t: number) => string }

function member({ name, tools, toolName }: Shape, count = 64): ExternalMember {
    const servers = Array.from({ length: count }, (_unused, i): ExternalServerRow => ({
        name: clipToolName(name(i)), calls: 1000 + i, failed: 100 + i, bytes: 1_234_567 + i, why: WHY[i % WHY.length],
        ...(tools === 0 ? {} : { tools: Array.from({ length: tools }, (_u, t) => ({ name: clipToolName(toolName(i, t)), calls: 100, failed: 10 })) }),
        left: 40,
    }))
    return { v: 1, servers }
}

/** The line a reply builds, with `pad` standing in for the item's text and the reply's own members. */
const lineOf = (pad: string) => (tools: ToolsMember | null, external: ExternalMember): string => JSON.stringify({ v: 1, kind: 'reply', blob: { pad, ...(tools === null ? {} : { tools }), external } })
const parse = (line: string): { blob: { tools?: ToolsMember, external: ExternalMember } } => JSON.parse(line)

const report = (rows: number): ToolsMember => toolsMember({
    ran: 2, policy: 'deny', overflow: 0, undo: null,
    rows: Array.from({ length: rows }, (_u, i) => ({ tool: `tool-${i}`.padEnd(64, 'x'), cap: 'free', outcome: 'denied', reason: 'class', n: 1 })),
})

const ordinary: Shape = { name: (i) => `Search server ${i}`, tools: 16, toolName: (i, t) => `search_documents_${i}_${t}` }
const hostile: Shape = { name: (i) => `${i}${'"\\'.repeat(20)}${'\u{1F600}'.repeat(30)}\u202E`, tools: 16, toolName: (_i, t) => `${t}${'\u{4E00}'.repeat(80)}` }

describe('T24 the words of a picked server left out (G)', () => {
    test('each word has a text of its own on the reply', () => {
        const words: Readonly<Record<string, string>> = language.scheduledRuns.serviceWhy
        expect(EXTERNAL_WHY.filter((why) => !Object.hasOwn(words, why) || words[why] === '')).toEqual([])
    })
})

describe('T28 the fit of a record with 64 servers', () => {
    test('ordinary names: all 64 rows with their reasons fit, no row is folded and nothing passes the limits', () => {
        const before = member(ordinary)
        const line = fitExternalHeader(lineOf('p'.repeat(4000)), report(16), before)!
        const fitted = parse(line).blob.external
        console.log('T28 ordinary', { memberBefore: bytes(before), member: bytes(fitted), line: bytes(line), servers: fitted.servers.length, rest: fitted.rest })
        expect(bytes(fitted)).toBeLessThanOrEqual(EXTERNAL_MEMBER_BYTES)
        expect(bytes(line)).toBeLessThanOrEqual(HEADER_LINE_BYTES)
        expect(fitted.servers).toHaveLength(64)
        expect(fitted.rest).toBeUndefined()
        expect(fitted.servers.map((row) => [row.name, row.why])).toEqual(before.servers.map((row) => [row.name, row.why]))
        expect(fitted.servers[0].calls).toBe(1000)
    })

    test('64-code-point escaped and multi-byte names: names are shortened before any row is folded and every reason stays', () => {
        const before = member(hostile)
        const line = fitExternalHeader(lineOf(''), null, before)!
        const fitted = parse(line).blob.external
        console.log('T28 hostile', { memberBefore: bytes(before), member: bytes(fitted), line: bytes(line), servers: fitted.servers.length, rest: fitted.rest })
        expect(bytes(fitted)).toBeLessThanOrEqual(EXTERNAL_MEMBER_BYTES)
        expect(bytes(line)).toBeLessThanOrEqual(HEADER_LINE_BYTES)
        const total = fitted.servers.reduce((sum, row) => sum + row.bytes, 0) + (fitted.rest?.bytes ?? 0)
        expect(total).toBe(before.servers.reduce((sum, row) => sum + row.bytes, 0))
        expect(fitted.servers.length + (fitted.rest?.servers ?? 0)).toBe(64)
        expect(fitted.servers.every((row) => Array.from(row.name).length <= 16 && row.why !== undefined && row.tools === undefined)).toBe(true)
    })

    test('a slightly large member loses tool rows of the last servers only', () => {
        const before = member({ name: (i) => `Server ${i}`, tools: 3, toolName: (i, t) => `tool_${i}_${t}` })
        const fitted = parse(fitExternalHeader(lineOf(''), null, before)!).blob.external
        expect(bytes(fitted)).toBeLessThanOrEqual(EXTERNAL_MEMBER_BYTES)
        expect(fitted.servers[0].tools).toHaveLength(3)
        expect(fitted.servers.at(-1)!.tools).toBeUndefined()
        expect(fitted.servers.at(-1)!.moreTools).toBe(3)
        expect(fitted.servers.at(-1)!.name).toBe('Server 63')
        expect(before.servers.at(-1)!.tools).toHaveLength(3)
    })

    test('a line too long for the header drops tool rows first, then exception rows, and keeps every server', () => {
        const small = member({ name: (i) => `S${i}`, tools: 2, toolName: (_i, t) => `t${t}` }, 4)
        const tools = report(16)
        const pad = 'p'.repeat(HEADER_LINE_BYTES - bytes(lineOf('')(tools, small)) + 600)
        const line = fitExternalHeader(lineOf(pad), tools, small)!
        const fitted = parse(line).blob
        expect(bytes(line)).toBeLessThanOrEqual(HEADER_LINE_BYTES)
        expect(fitted.external.servers.every((row) => row.tools === undefined && row.moreTools === 2)).toBe(true)
        expect(fitted.tools!.exceptions.length).toBeGreaterThan(0)
        expect(fitted.tools!.exceptions.length).toBeLessThan(16)
        expect(fitted.tools!.more).toBe(16 - fitted.tools!.exceptions.length)
        expect(tools.exceptions).toHaveLength(16)
    })

    test('a line with room for nothing but totals keeps them in rest', () => {
        const before = member(ordinary)
        const pad = 'p'.repeat(HEADER_LINE_BYTES - 400)
        const line = fitExternalHeader(lineOf(pad), null, before)!
        const fitted = parse(line).blob.external
        expect(bytes(line)).toBeLessThanOrEqual(HEADER_LINE_BYTES)
        expect(fitted.rest!.servers + fitted.servers.length).toBe(64)
        expect(fitted.rest!.calls + fitted.servers.reduce((sum, row) => sum + row.calls, 0)).toBe(before.servers.reduce((sum, row) => sum + row.calls, 0))
    })

    test('a line nothing can shrink answers null', () => {
        expect(fitExternalHeader(lineOf('p'.repeat(HEADER_LINE_BYTES)), null, member(ordinary, 2))).toBeNull()
    })

    test('a member over the byte limit is unreadable, although every field has the producer\'s shape', () => {
        const oversized = member(ordinary)
        expect(bytes(oversized)).toBeGreaterThan(EXTERNAL_MEMBER_BYTES)
        expect(readExternalMember({ ...oversized, servers: oversized.servers.slice(0, 2) })).not.toBeNull()

        expect(readExternalMember(oversized)).toBeNull()
    })

    test('what the producer fitted is read back unchanged by the page', () => {
        const fitted = parse(fitExternalHeader(lineOf(''), null, member(hostile))!).blob.external
        expect(readExternalMember(fitted)).toEqual(fitted)
    })
})
