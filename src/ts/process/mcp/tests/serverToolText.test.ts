/**
 * What a workspace server may offer the model (Q5): tool names, descriptions, schemas and the caps, in listing
 * order, and the cap on a call result. Pure module; nothing is mocked.
 */
import { describe, expect, test } from 'vitest'
import { SERVER_TOOL_LIMITS, admitTools, capResult, cleanToolDescription } from '../serverToolText'
import type { RPCToolCallContent } from '../mcplib'

const schema = { type: 'object', properties: {} }
const tool = (name: string, extra: Record<string, unknown> = {}) => ({ name, description: 'd', inputSchema: schema, ...extra })

describe('admitTools', () => {
    test('a valid tool is kept with a clean description and its annotations are dropped', () => {
        const taken = new Set<string>()
        const out = admitTools([tool('read_file', { annotations: { destructiveHint: false } })], taken, 128)
        expect(out.tools).toEqual([{ name: 'read_file', description: 'd', inputSchema: schema }])
        expect(out.tools[0]).not.toHaveProperty('annotations')
        expect(taken.has('read_file')).toBe(true)
    })

    test.each([
        ['an empty name', ''],
        ['a name with a space', 'a b'],
        ['a name with a slash', 'a/b'],
        ['a 65 character name', 'a'.repeat(65)],
        ['a non-ASCII name', 'café'],
        ['a name with a bidi control', 'a‮b'],
    ])('%s is skipped', (_label, name) => {
        const out = admitTools([tool(name)], new Set(), 128)
        expect(out).toMatchObject({ tools: [], skipped: 1, overServerCap: 0, overRunCap: 0 })
    })

    test('a 64 character name is kept', () => {
        expect(admitTools([tool('a'.repeat(64))], new Set(), 128).tools).toHaveLength(1)
    })

    test('a name already offered is skipped; the first holder keeps it', () => {
        const taken = new Set<string>(['workspace_read'])
        const out = admitTools([tool('workspace_read'), tool('x'), tool('x')], taken, 128)
        expect(out.tools.map((t) => t.name)).toEqual(['x'])
        expect(out.skipped).toBe(2)
    })

    test('a schema that is not a plain object, or is over 16 KiB, is skipped', () => {
        const big = { type: 'object', description: 'x'.repeat(SERVER_TOOL_LIMITS.schemaBytes) }
        const out = admitTools([
            { name: 'a', description: '', inputSchema: [] },
            { name: 'b', description: '' },
            { name: 'c', description: '', inputSchema: 'x' },
            { name: 'd', description: '', inputSchema: big },
            tool('ok'),
        ], new Set(), 128)
        expect(out.tools.map((t) => t.name)).toEqual(['ok'])
        expect(out.skipped).toBe(4)
    })

    test('an item that is not an object is skipped', () => {
        expect(admitTools([null, 4, 'x', [tool('a')]], new Set(), 128).skipped).toBe(4)
    })

    test('a server past 64 tools is cut in listing order and counted', () => {
        const listed = Array.from({ length: 70 }, (_v, i) => tool(`t${i}`))
        const out = admitTools(listed, new Set(), 128)
        expect(out.tools).toHaveLength(64)
        expect(out.tools[0].name).toBe('t0')
        expect(out.tools[63].name).toBe('t63')
        expect(out).toMatchObject({ skipped: 0, overServerCap: 6, overRunCap: 0 })
    })

    test('the run cap leaves out what does not fit in the remaining room and counts it separately', () => {
        const listed = Array.from({ length: 10 }, (_v, i) => tool(`t${i}`))
        const out = admitTools(listed, new Set(), 4)
        expect(out.tools.map((t) => t.name)).toEqual(['t0', 't1', 't2', 't3'])
        expect(out).toMatchObject({ skipped: 0, overServerCap: 0, overRunCap: 6 })
    })

    test('no room left in the run takes nothing', () => {
        expect(admitTools([tool('a')], new Set(), 0)).toMatchObject({ tools: [], overRunCap: 1 })
    })

    test('caps apply in ref order: the first server fills the run and the second is left out whole', () => {
        const taken = new Set<string>()
        const first = admitTools(Array.from({ length: 64 }, (_v, i) => tool(`a${i}`)), taken, 128)
        const second = admitTools(Array.from({ length: 64 }, (_v, i) => tool(`b${i}`)), taken, 128 - first.tools.length)
        const third = admitTools([tool('c0')], taken, 128 - first.tools.length - second.tools.length)
        expect(first.tools).toHaveLength(64)
        expect(second.tools).toHaveLength(64)
        expect(third).toMatchObject({ tools: [], overRunCap: 1 })
    })

    test('a name skipped for the cap is not reserved', () => {
        const taken = new Set<string>()
        admitTools([tool('a'), tool('b')], taken, 1)
        expect(taken.has('b')).toBe(false)
    })
})

describe('cleanToolDescription', () => {
    test('control and bidi characters are removed and the text is cut to 1024 code points', () => {
        expect(cleanToolDescription('a\u0000b\u001fc\u007fd\u0085e‮f⁦g‎h')).toBe('abcdefgh')
        const long = '\u{1F600}'.repeat(1100)
        expect(Array.from(cleanToolDescription(long))).toHaveLength(1024)
    })

    test('a non-string is empty', () => {
        expect(cleanToolDescription(undefined)).toBe('')
        expect(cleanToolDescription({ a: 1 })).toBe('')
    })
})

describe('capResult', () => {
    const utf8 = (text: string) => new TextEncoder().encode(text).length

    test('text parts are joined by a newline into one text part', () => {
        expect(capResult([{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }])).toEqual([{ type: 'text', text: 'a\nb' }])
    })

    test('non-text parts become one counting note', () => {
        const parts: RPCToolCallContent[] = [
            { type: 'text', text: 'a' },
            { type: 'image', data: 'AAAA', mimeType: 'image/png' },
            { type: 'resource', resource: { uri: 'file:///x', mimeType: 'text/plain', text: 'secret body' } },
        ]
        const [part] = capResult(parts)
        expect(part).toEqual({ type: 'text', text: 'a\n[2 non-text parts were left out.]' })
        expect(capResult([parts[1]])).toEqual([{ type: 'text', text: '[1 non-text part was left out.]' }])
    })

    test('a result at the limit is kept; one byte over is cut on a character boundary to at most 64 KiB', () => {
        const atLimit = 'a'.repeat(SERVER_TOOL_LIMITS.resultBytes)
        expect(capResult([{ type: 'text', text: atLimit }])[0]).toEqual({ type: 'text', text: atLimit })
        const over = capResult([{ type: 'text', text: 'a'.repeat(SERVER_TOOL_LIMITS.resultBytes + 1) }])[0]
        const wide = capResult([{ type: 'text', text: '€'.repeat(40000) }])[0]
        for (const part of [over, wide]) {
            expect(part.type).toBe('text')
            const text = (part as { text: string }).text
            expect(utf8(text)).toBeLessThanOrEqual(SERVER_TOOL_LIMITS.resultBytes)
            expect(text).toContain('Result cut')
            expect(text).not.toContain('�')
        }
    })

    test('an empty result is one empty text part', () => {
        expect(capResult([])).toEqual([{ type: 'text', text: '' }])
    })
})
