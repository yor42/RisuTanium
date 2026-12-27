import { describe, expect, test } from 'vitest'
import type { Connection } from '../../../../connections/connections'
import {
    admitServerUrl, isCodeEnvName, isMcpCarrierId, mcpSlotCarriers, readServerList, readServerRecord, validateServerDefinition,
    vaultCarriers, type McpServerRecord, type Slot,
} from '../mcpServerRecord'
import { WRITER_SHAPED, WRITER_SHAPED_ID, WRITER_SHAPED_STDIO, WRITER_SHAPED_STDIO_ID, cloned } from './mcpServerFixtures'

/**
 * Reader, code-env and URL-admission rules of the MCP server record. All rows are compatibility rules with no pre-fix
 * base (new module); each `unreadable` row names the single field it breaks.
 */

function http(change: (record: McpServerRecord) => void = () => { }): unknown {
    const record = cloned(WRITER_SHAPED)
    change(record)
    return record
}

function stdio(change: (record: McpServerRecord) => void = () => { }): unknown {
    const record = cloned(WRITER_SHAPED_STDIO)
    change(record)
    return record
}

function envSlot(slot: string, id = WRITER_SHAPED_STDIO_ID): Slot {
    return { id: `mcp:${id}:${slot}`, name: `Local files (${slot})`, key: '', slot, use: 'env' }
}

describe('T1 readServerRecord', () => {
    test('a writer-shaped http and stdio record read as they are', () => {
        const read = readServerRecord(cloned(WRITER_SHAPED))
        expect(read).toEqual({ ok: true, record: WRITER_SHAPED })
        expect(readServerRecord(cloned(WRITER_SHAPED_STDIO))).toEqual({ ok: true, record: WRITER_SHAPED_STDIO })
    })

    test('never throws on any value and refuses a non-object, a wrong version and an unknown kind', () => {
        for (const value of [undefined, null, 5, 'x', [], () => 1]) {
            expect(readServerRecord(value)).toEqual({ ok: false, reason: 'notAnObject' })
        }
        expect(readServerRecord(http(record => { (record as { v: number }).v = 2 }))).toEqual({ ok: false, reason: 'unknownVersion' })
        expect(readServerRecord(http(record => { (record as { kind: string }).kind = 'sse' }))).toEqual({ ok: false, reason: 'unknownKind' })
    })

    test('unknown top-level keys are kept and a nested unknown key makes the record unreadable', () => {
        // A newer build's additive key, hand-added.
        const kept = readServerRecord(http(record => { record.futureKey = { deep: [1] } }))
        expect(kept.ok && kept.record.futureKey).toEqual({ deep: [1] })
        for (const change of [
            (record: McpServerRecord) => { (record.http as Record<string, unknown>).extra = 1 },
            (record: McpServerRecord) => { (record.secrets![0] as unknown as Record<string, unknown>).extra = 1 },
            (record: McpServerRecord) => { record.oauth = { url: 'u', clientId: 'c', tokenUrl: 't', at: 1, extra: 1 } as McpServerRecord['oauth'] },
        ]) {
            expect(readServerRecord(http(change)).ok).toBe(false)
        }
        expect(readServerRecord(stdio(record => { (record.stdio as Record<string, unknown>).extra = 1 })).ok).toBe(false)
    })

    test('a bad id, rev or time is unreadable', () => {
        for (const id of ['', 'a:b', 'x'.repeat(129), 5]) {
            expect(readServerRecord(http(record => { (record as { id: unknown }).id = id })).ok, String(id)).toBe(false)
        }
        for (const rev of ['', 'ABCDEF0123456789ABCDEF0123456789', '0123', 5]) {
            expect(readServerRecord(http(record => { (record as { rev: unknown }).rev = rev })).ok, String(rev)).toBe(false)
        }
        expect(readServerRecord(http(record => { record.createdAt = Number.NaN })).ok).toBe(false)
        expect(readServerRecord(http(record => { (record as { updatedAt: unknown }).updatedAt = '1' })).ok).toBe(false)
    })

    test('the branch object of the other kind makes the record unreadable', () => {
        expect(readServerRecord(http(record => { record.stdio = { command: 'x', args: [], env: [] } })).ok).toBe(false)
        expect(readServerRecord(stdio(record => { record.http = { url: 'https://a.invalid/' } })).ok).toBe(false)
        expect(readServerRecord(http(record => { delete record.http })).ok).toBe(false)
        expect(readServerRecord(stdio(record => { delete record.stdio })).ok).toBe(false)
    })

    test('a slot id that is not mcp:<recordId>:<slot>, including another record\'s id, is unreadable', () => {
        expect(readServerRecord(http(record => { record.secrets![0].id = `mcp:${WRITER_SHAPED_STDIO_ID}:token` })).ok).toBe(false)
        expect(readServerRecord(http(record => { record.secrets![0].id = 'token' })).ok).toBe(false)
        expect(readServerRecord(http(record => { record.secrets![0].id = `mcp:${WRITER_SHAPED_ID}:other` })).ok).toBe(false)
    })

    test('slot uses are bound to the record kind, to a header name and to one bearer', () => {
        expect(readServerRecord(http(record => { record.secrets![0].use = 'env' })).ok).toBe(false)
        expect(readServerRecord(stdio(record => { record.secrets![0].use = 'bearer' })).ok).toBe(false)
        expect(readServerRecord(http(record => { delete record.secrets![1].header })).ok).toBe(false)
        expect(readServerRecord(http(record => { record.secrets![0].header = 'X-Extra' })).ok).toBe(false)
        expect(readServerRecord(http(record => {
            record.secrets!.push({ id: `mcp:${WRITER_SHAPED_ID}:second`, name: 'n', key: '', slot: 'second', use: 'bearer' })
        })).ok).toBe(false)
    })

    test('duplicate slot names are unreadable, and an env slot name is compared case-insensitively', () => {
        expect(readServerRecord(http(record => { record.secrets!.push({ ...record.secrets![1] }) })).ok).toBe(false)
        expect(readServerRecord(stdio(record => { record.secrets!.push(envSlot('api_token')) })).ok).toBe(false)
    })

    test('an env name repeats case-insensitively across stdio.env and an env slot', () => {
        expect(readServerRecord(stdio(record => { record.stdio!.env.push(['api_token', 'x']) })).ok).toBe(false)
        expect(readServerRecord(stdio(record => { record.stdio!.env.push(['LOG_LEVEL', 'x']) })).ok).toBe(false)
        expect(readServerRecord(stdio(record => { record.stdio!.env.push(['OTHER', 'x']) })).ok).toBe(true)
    })

    test('SR5: header names repeating case-insensitively are unreadable', () => {
        expect(readServerRecord(http(record => {
            record.secrets!.push({ id: `mcp:${WRITER_SHAPED_ID}:team2`, name: 'n', key: '', slot: 'team2', use: 'header', header: 'x-team' })
        })).ok).toBe(false)
    })

    test.each(['node_options', 'Path', 'Ld_Preload', 'SystemRoot', 'deno_dir', 'npm_config_registry', 'PYTHONPATH', 'GIT_SSH_COMMAND'])('a secret env slot named %s makes the record unreadable, a plain env of that name does not', (name) => {
        expect(readServerRecord(stdio(record => { record.secrets = [envSlot(name)] })).ok).toBe(false)
        expect(readServerRecord(stdio(record => { record.stdio!.env.push([name, 'x']); record.secrets = [] })).ok).toBe(true)
    })

    test('NODE_AUTH_TOKEN, DENO_AUTH_TOKENS and GOOGLE_API_KEY are not code-selecting', () => {
        for (const name of ['NODE_AUTH_TOKEN', 'DENO_AUTH_TOKENS', 'GOOGLE_API_KEY', 'API_TOKEN']) {
            expect(isCodeEnvName(name), name).toBe(false)
            expect(readServerRecord(stdio(record => { record.secrets = [envSlot(name)] })).ok, name).toBe(true)
        }
    })

    test('the reserved oauth object and the two OAuth slot uses are read and kept', () => {
        // Hand-added: no S1 writer produces them.
        const read = readServerRecord(http(record => {
            record.oauth = { url: 'https://auth.invalid/', clientId: 'c', tokenUrl: 'https://auth.invalid/t', at: 5 }
            record.secrets!.push(
                { id: `mcp:${WRITER_SHAPED_ID}:oauth-refresh`, name: 'n', key: 'r', keyWrapped: 'w', slot: 'oauth-refresh', use: 'oauth-refresh' },
                { id: `mcp:${WRITER_SHAPED_ID}:oauth-client`, name: 'n', key: '', slot: 'oauth-client', use: 'oauth-client-secret' },
            )
        }))
        expect(read.ok).toBe(true)
        expect(read.ok && read.record.oauth).toEqual({ url: 'https://auth.invalid/', clientId: 'c', tokenUrl: 'https://auth.invalid/t', at: 5 })
        expect(read.ok && read.record.secrets!.map(slot => slot.use)).toEqual(['bearer', 'header', 'oauth-refresh', 'oauth-client-secret'])
        // Only one of each OAuth use.
        expect(readServerRecord(http(record => {
            record.secrets!.push(
                { id: `mcp:${WRITER_SHAPED_ID}:a`, name: 'n', key: '', slot: 'a', use: 'oauth-refresh' },
                { id: `mcp:${WRITER_SHAPED_ID}:b`, name: 'n', key: '', slot: 'b', use: 'oauth-refresh' },
            )
        })).ok).toBe(false)
    })

    test('limits are writer-only: an oversize url and a long name stay readable', () => {
        expect(readServerRecord(http(record => { record.http!.url = `https://a.invalid/${'x'.repeat(5000)}`; record.name = 'n'.repeat(500) })).ok).toBe(true)
    })

    test('a URL the writer refuses today stays readable', () => {
        expect(readServerRecord(http(record => { record.http!.url = 'http://example.invalid/' })).ok).toBe(true)
    })
})

describe('T1 readServerList', () => {
    test('absent is an empty list and any other non-array is unreadable', () => {
        expect(readServerList(undefined)).toEqual({ ok: true, entries: [] })
        for (const value of [null, {}, 'x', 5]) {
            expect(readServerList(value)).toEqual({ ok: false })
        }
    })

    test('N2: a duplicate id is found by the raw string id over readable and unreadable entries alike', () => {
        // A newer build's record sharing a readable record's id, hand-added.
        const newer = { v: 2, id: WRITER_SHAPED_ID, name: 'newer' }
        const list = readServerList([cloned(WRITER_SHAPED), newer, cloned(WRITER_SHAPED_STDIO)])
        expect(list.ok).toBe(true)
        if (list.ok === false) {
            return
        }
        expect(list.entries.map(entry => entry.shared)).toEqual([true, true, false])
        expect(list.entries.map(entry => entry.duplicateOf)).toEqual([undefined, 0, undefined])
        expect(list.entries[1].read.ok).toBe(false)
    })

    test('entries keep the raw value and index, and an idless entry is never a duplicate', () => {
        const list = readServerList([5, 5, { v: 1 }, { v: 1 }])
        expect(list.ok && list.entries.map(entry => [entry.index, entry.shared])).toEqual([[0, false], [1, false], [2, false], [3, false]])
        expect(list.ok && list.entries[0].raw).toBe(5)
    })
})

describe('T24b admitServerUrl', () => {
    test('https passes for any host, an IPv4-mapped literal included, and the fragment is stripped', () => {
        expect(admitServerUrl('https://a.invalid/mcp#frag', false)).toEqual({ ok: true, url: 'https://a.invalid/mcp' })
        expect(admitServerUrl('https://[::ffff:c0a8:102]/', false).ok).toBe(true)
        expect(admitServerUrl('https://192.168.1.2/', false).ok).toBe(true)
    })

    test('loopback http is always admitted, and a hex or short IPv4 host is judged after parsing', () => {
        for (const url of ['http://localhost:8080/mcp', 'http://127.0.0.1/', 'http://127.0.0.2:3/', 'http://[::1]:9/', 'http://0x7f.1/']) {
            expect(admitServerUrl(url, false).ok, url).toBe(true)
        }
    })

    test('an http host name or a Tailscale address needs its own yes, which LAN does not replace; a public address stays refused', () => {
        for (const url of ['http://example.invalid/', 'http://nas.local/', 'http://nas/', 'http://localhost./', 'http://127.invalid/', 'http://100.64.0.1/', 'http://100.127.255.255:3000/mcp']) {
            expect(admitServerUrl(url, true), url).toEqual({ ok: false, reason: 'needs-consent' })
            expect(admitServerUrl(url, false), url).toEqual({ ok: false, reason: 'needs-consent' })
            expect(admitServerUrl(url, false, true).ok, url).toBe(true)
        }
        for (const url of ['http://8.8.8.8/', 'http://100.63.255.255/', 'http://100.128.0.1/', 'http://[2001:db8::1]/', 'http://[::ffff:6440:1]/']) {
            expect(admitServerUrl(url, true, true), url).toEqual({ ok: false, reason: 'public-http' })
        }
        expect(admitServerUrl('http://192.168.1.2/', false, true)).toEqual({ ok: false, reason: 'needs-lan' })
    })

    test('private IP literals need LAN: needs-lan without, admitted with', () => {
        for (const url of ['http://192.168.1.2/', 'http://10.0.0.5:80/', 'http://172.16.0.1/', 'http://172.31.255.255/', 'http://169.254.1.1/', 'http://[fd00::1]/', 'http://[fe80::1]/', 'http://[fc00::2]/']) {
            expect(admitServerUrl(url, false), url).toEqual({ ok: false, reason: 'needs-lan' })
            expect(admitServerUrl(url, true).ok, url).toBe(true)
        }
        for (const url of ['http://172.15.0.1/', 'http://172.32.0.1/', 'http://11.0.0.1/', 'http://[fec0::1]/', 'http://[2001:db8::1]/']) {
            expect(admitServerUrl(url, true).ok, url).toBe(false)
        }
    })

    test('an IPv4-mapped IPv6 literal is refused over http, even with LAN on', () => {
        expect(admitServerUrl('http://[::ffff:c0a8:102]/', true).ok).toBe(false)
        expect(admitServerUrl('http://[::ffff:7f00:1]/', true).ok).toBe(false)
    })

    test('userinfo, other schemes and unparsable text are refused with their own reason', () => {
        expect(admitServerUrl('https://user:pw@a.invalid/', true)).toEqual({ ok: false, reason: 'userinfo' })
        expect(admitServerUrl('http://localhost@evil.invalid/', true)).toEqual({ ok: false, reason: 'userinfo' })
        expect(admitServerUrl('ftp://a.invalid/', true)).toEqual({ ok: false, reason: 'scheme' })
        expect(admitServerUrl('not a url', true)).toEqual({ ok: false, reason: 'invalid' })
    })
})

describe('validateServerDefinition', () => {
    test('a writer-shaped definition passes', () => {
        expect(validateServerDefinition(WRITER_SHAPED)).toEqual({ ok: true })
        expect(validateServerDefinition(WRITER_SHAPED_STDIO)).toEqual({ ok: true })
    })

    test('each refusal names its reason', () => {
        const refuse = (draft: McpServerRecord) => { const result = validateServerDefinition(draft); return result.ok === true ? 'ok' : result.reason }
        expect(refuse({ ...cloned(WRITER_SHAPED), http: { url: 'http://8.8.8.8/' } })).toBe('not-admitted')
        expect(refuse({ ...cloned(WRITER_SHAPED), name: '' })).toBe('name')
        expect(refuse({ ...cloned(WRITER_SHAPED), name: 'a\u0007b' })).toBe('name')
        expect(refuse({ ...cloned(WRITER_SHAPED), kind: 'sse' as 'http' })).toBe('kind')
        expect(refuse({ ...cloned(WRITER_SHAPED), stdio: { command: 'x', args: [], env: [] } })).toBe('other-kind')
        expect(refuse(cloned(Object.assign(cloned(WRITER_SHAPED), { secrets: [{ id: 'x', name: 'n', key: '', slot: 'a', use: 'oauth-refresh' }] })))).toBe('slot-use')
        expect(refuse(cloned(Object.assign(cloned(WRITER_SHAPED_STDIO), { secrets: [envSlot('Path')] })))).toBe('code-env')
        expect(refuse(cloned(Object.assign(cloned(WRITER_SHAPED), { secrets: [{ id: 'x', name: 'n', key: '', slot: 'a', use: 'header', header: 'Authorization' }] })))).toBe('header')
        expect(refuse({ ...cloned(WRITER_SHAPED_STDIO), stdio: { command: 'x', args: [], env: [['1bad', 'v']] } })).toBe('env')
    })
})

// T-U: new module code, so these rows have no pre-change base (new-behaviour rows).
describe('T-U mcpSlotCarriers and vaultCarriers', () => {
    // A newer build's record, hand-added: no S1 writer produces a `v: 2` record. Its slot id collides with the writer's.
    function newerNeighbour(): Record<string, unknown> {
        return {
            v: 2, id: 'other', kind: 'http', name: 'Newer', http: { url: 'https://newer.invalid/mcp' },
            secrets: [{ id: `mcp:${WRITER_SHAPED_ID}:token`, name: 'Newer (token)', key: 'NEIGHBOUR-KEY', slot: 'token', use: 'bearer' }],
            rev: '0123456789abcdef0123456789abcdef', createdAt: 1, updatedAt: 1,
        }
    }

    test('yields the live raw slot objects, never the reader copies', () => {
        const record = cloned(WRITER_SHAPED)
        const db = { utilityMcpServers: [record] }
        const carriers = mcpSlotCarriers(db)
        expect(carriers).toHaveLength(2)
        expect(carriers[0]).toBe(record.secrets![0])
        expect(carriers[1]).toBe(record.secrets![1])
        const list = readServerList(db.utilityMcpServers)
        const copy = list.ok && list.entries[0].read.ok ? list.entries[0].read.record.secrets![0] : undefined
        expect(copy).toEqual(carriers[0])
        expect(copy).not.toBe(carriers[0])
    })

    test('an unreadable neighbour yields nothing, even holding the same slot id', () => {
        const neighbour = newerNeighbour()
        const record = cloned(WRITER_SHAPED)
        const carriers = mcpSlotCarriers({ utilityMcpServers: [neighbour, record] })
        expect(carriers).toEqual(record.secrets)
        expect(carriers[0]).toBe(record.secrets![0])
        expect(carriers).not.toContain((neighbour.secrets as unknown[])[0])
    })

    test('records whose id is held by more than one entry yield nothing for any holder', () => {
        const first = cloned(WRITER_SHAPED)
        const second = cloned(WRITER_SHAPED)
        const other = cloned(WRITER_SHAPED_STDIO)
        expect(mcpSlotCarriers({ utilityMcpServers: [first, second, other] })).toEqual(other.secrets)
    })

    test('a list that is not an array, and a record without a slot array, yield nothing', () => {
        expect(mcpSlotCarriers({})).toEqual([])
        expect(mcpSlotCarriers({ utilityMcpServers: { not: 'a list' } })).toEqual([])
        const bare = cloned(WRITER_SHAPED)
        delete bare.secrets
        expect(mcpSlotCarriers({ utilityMcpServers: [bare] })).toEqual([])
    })

    test('the union lists connections first, then slots, and the first holder of an id wins', () => {
        const record = cloned(WRITER_SHAPED)
        const connection: Connection = { id: 'conn-1', name: 'Conn', provider: 'openai', key: '' }
        const crafted: Connection = { id: `mcp:${WRITER_SHAPED_ID}:token`, name: 'Crafted', provider: 'openai', key: '' }
        const plain = vaultCarriers({ connections: [connection], utilityMcpServers: [record] })
        expect(plain).toHaveLength(3)
        expect(plain[0]).toBe(connection)
        expect(plain[1]).toBe(record.secrets![0])
        expect(plain[2]).toBe(record.secrets![1])
        const hidden = vaultCarriers({ connections: [connection, crafted], utilityMcpServers: [record] })
        expect(hidden.map(carrier => carrier.id)).toEqual(['conn-1', crafted.id, `mcp:${WRITER_SHAPED_ID}:team`])
        expect(hidden[1]).toBe(crafted)
        expect(hidden).not.toContain(record.secrets![0])
    })

    test('isMcpCarrierId tells a slot id from a connection id', () => {
        expect(isMcpCarrierId(`mcp:${WRITER_SHAPED_ID}:token`)).toBe(true)
        expect(isMcpCarrierId('conn-1')).toBe(false)
    })
})
