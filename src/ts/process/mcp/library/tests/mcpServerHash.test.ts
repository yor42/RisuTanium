import { describe, expect, test } from 'vitest'
import { defHash } from '../mcpServerHash'
import type { McpServerRecord } from '../mcpServerRecord'
import { WRITER_SHAPED, WRITER_SHAPED_ID, WRITER_SHAPED_STDIO, cloned } from './mcpServerFixtures'

/** T2: what the definition hash covers and what it leaves out. New module: compatibility rules, no pre-fix base. */

const BASE = defHash(WRITER_SHAPED)
const STDIO_BASE = defHash(WRITER_SHAPED_STDIO)

function changed(base: McpServerRecord, change: (record: McpServerRecord) => void): string {
    const record = cloned(base)
    change(record)
    return defHash(record)
}

describe('T2 defHash', () => {
    test('is 64 hex characters and stable for an equal record', () => {
        expect(BASE).toMatch(/^[0-9a-f]{64}$/)
        expect(defHash(cloned(WRITER_SHAPED))).toBe(BASE)
    })

    test('changes with the url, the command, the args order, an env value, the slot list, a slot use or header, and rev', () => {
        expect(changed(WRITER_SHAPED, r => { r.http!.url = 'https://other.invalid/mcp' })).not.toBe(BASE)
        expect(changed(WRITER_SHAPED, r => { r.rev = '00000000000000000000000000000001' })).not.toBe(BASE)
        expect(changed(WRITER_SHAPED, r => { r.secrets!.pop() })).not.toBe(BASE)
        expect(changed(WRITER_SHAPED, r => { r.secrets![1].header = 'X-Other' })).not.toBe(BASE)
        expect(changed(WRITER_SHAPED, r => { r.secrets![0].use = 'header'; r.secrets![0].header = 'X-A' })).not.toBe(BASE)
        expect(changed(WRITER_SHAPED, r => { r.secrets![0].slot = 'token2' })).not.toBe(BASE)
        expect(changed(WRITER_SHAPED_STDIO, r => { r.stdio!.command = 'node' })).not.toBe(STDIO_BASE)
        expect(changed(WRITER_SHAPED_STDIO, r => { r.stdio!.args = ['some-server', '-y'] })).not.toBe(STDIO_BASE)
        expect(changed(WRITER_SHAPED_STDIO, r => { r.stdio!.env[0][1] = 'debug' })).not.toBe(STDIO_BASE)
        expect(changed(WRITER_SHAPED_STDIO, r => { r.stdio!.env[0][0] = 'LOG_LEVELS' })).not.toBe(STDIO_BASE)
    })

    test('is unchanged by env order, the slot list order, the name, the slot values, oauth, OAuth slots, times and unknown keys', () => {
        const reordered = (base: McpServerRecord) => changed(base, r => { r.secrets!.reverse() })
        expect(reordered(WRITER_SHAPED)).toBe(BASE)
        expect(changed(WRITER_SHAPED_STDIO, r => { r.stdio!.env.unshift(['AAA', '1']); r.stdio!.env.push(['ZZZ', '2']) }))
            .toBe(changed(WRITER_SHAPED_STDIO, r => { r.stdio!.env.push(['ZZZ', '2'], ['AAA', '1']) }))
        expect(changed(WRITER_SHAPED, r => { r.name = 'Renamed'; r.secrets![0].name = 'Renamed (token)' })).toBe(BASE)
        expect(changed(WRITER_SHAPED, r => { r.secrets![0].key = 'another'; r.secrets![0].keyWrapped = 'wrapped' })).toBe(BASE)
        expect(changed(WRITER_SHAPED, r => { r.createdAt = 1; r.updatedAt = 2; r.starter = 'deepwiki'; r.futureKey = { a: 1 } })).toBe(BASE)
        // Hand-added reserved fields: `oauth` and two OAuth slots.
        expect(changed(WRITER_SHAPED, r => {
            r.oauth = { url: 'https://auth.invalid/', clientId: 'c', tokenUrl: 'https://auth.invalid/t', at: 1 }
            r.secrets!.push(
                { id: `mcp:${WRITER_SHAPED_ID}:r`, name: 'n', key: 'secret', slot: 'r', use: 'oauth-refresh' },
                { id: `mcp:${WRITER_SHAPED_ID}:c`, name: 'n', key: '', slot: 'c', use: 'oauth-client-secret' },
            )
        })).toBe(BASE)
    })

    test('the url of an http record and the command of a stdio record are not interchangeable', () => {
        expect(BASE).not.toBe(STDIO_BASE)
        expect(changed(WRITER_SHAPED, r => { r.kind = 'stdio'; r.stdio = { command: 'x', args: [], env: [] }; delete r.http; r.secrets = [] })).not.toBe(BASE)
    })
})
