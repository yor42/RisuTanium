// @vitest-environment happy-dom
/**
 * The Import MCP prompt admits a URL only by what a URL parse reads: plain `http://` is for `localhost`, the
 * `127.0.0.0/8` literals and `[::1]`; `https:` and the in-app schemes pass; a `stdio:` value that carries an inner `url`
 * is judged by the same rule as a top-level URL. The check gates this prompt only, not modules that arrive in a file, a
 * plugin write or a restore.
 *
 * Drives the REAL `importMCPModule` (T9-MCP-URL) and the pure `admitMcpImportUrl` over the same table. MOCKED: the alert
 * (the prompt answers each case), the database, the module store and the MCP client, whose constructor counts calls.
 * `getMCPMeta` itself cannot be mocked: `importMCPModule` calls it through a binding inside `mcp.ts`.
 *
 * Labels: R = regression reproducer (fails on the pre-change prefix check); C = compatibility guard (passes before and
 * after). `http://xlocalhost/` is C because the old prefix check refuses it too.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    alertInput: vi.fn(),
    alertError: vi.fn(),
    alertNormal: vi.fn(),
    alertConfirm: vi.fn(async (_message: string) => false),
    clientBuilt: vi.fn(),
    grants: new Set<string>(),
    revoked: [] as string[],
}))

vi.mock('src/ts/alert', () => ({
    alertInput: h.alertInput,
    alertError: h.alertError,
    alertNormal: h.alertNormal,
    alertConfirm: h.alertConfirm,
}))
vi.mock('src/ts/network/untrustedFetch', () => ({ libraryNativeFetch: vi.fn(), untrustedNativeFetch: vi.fn() }))
vi.mock('src/ts/network/mcpServerNetworkConsent', () => ({
    plainHttpWarning: (url: string) => `warning ${new URL(url).origin}`,
    grantServerLanConsent: async (id: string, _name: string, url: string, confirm: (message: string) => Promise<boolean>, message: string) => {
        const granted = await confirm(message)
        if (granted) {
            h.grants.add(`${id} ${new URL(url).origin}`)
        }
        return { granted, persisted: granted }
    },
    hasServerLanConsent: async (id: string, url: string) => h.grants.has(`${id} ${new URL(url).origin}`),
    revokeServerLanConsent: async (id: string) => { h.revoked.push(id) },
}))
vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: vi.fn(() => ({ modules: [] })) }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} } }))
vi.mock('src/ts/process/modules', () => ({ getModuleMcpEntries: vi.fn(() => []), getModuleMcps: vi.fn(() => []) }))
vi.mock('src/ts/process/mcp/stdioApproval', () => ({ admitStdio: vi.fn() }))
vi.mock('src/ts/process/mcp/pluginmcp', () => ({ registeredCustomPluginMCPs: [] }))
vi.mock('src/ts/util', () => ({ sleep: vi.fn(async () => {}) }))
vi.mock('src/ts/process/mcp/mcplib', () => ({
    MCPClient: class {
        constructor() {
            h.clientBuilt()
        }
    },
}))

import { language } from 'src/lang'
import { admitMcpImportUrl, importMCPModule } from 'src/ts/process/mcp/mcp'
import { admitServerUrl } from 'src/ts/process/mcp/library/mcpServerRecord'

type Row = { url: string, label: 'R' | 'C' }

/** Refused: the old prefix check lets every R row through except `xlocalhost`, which it refuses as well. */
const REFUSED: Row[] = [
    { url: 'http://8.8.8.8/', label: 'R' },
    { url: 'http://localhost@evil.invalid/', label: 'R' },
    { url: 'http://127.0.0.1@evil.invalid/', label: 'R' },
    { url: 'stdio:{"url":"http://8.8.8.8/"}', label: 'R' },
    { url: 'stdio:{"url":"http://localhost@evil.invalid/"}', label: 'R' },
    { url: 'stdio:{"url":5}', label: 'R' },
]

/** Works after one warning that names the origin: a host name, a Tailscale address or a private address over http. */
const ASKED: { url: string, origin: string }[] = [
    { url: 'http://localhost.invalid/', origin: 'http://localhost.invalid' },
    { url: 'http://127.0.0.invalid/', origin: 'http://127.0.0.invalid' },
    { url: 'http://nas.local:3000/mcp', origin: 'http://nas.local:3000' },
    { url: 'http://100.101.102.103/mcp', origin: 'http://100.101.102.103' },
    { url: 'http://192.168.1.9:8000/mcp', origin: 'http://192.168.1.9:8000' },
    { url: 'stdio:{"url":"http://nas.local/"}', origin: 'http://nas.local' },
]

/** Admitted: all C but `[::1]`, which no old prefix matches. */
const ADMITTED: Row[] = [
    { url: 'http://localhost:8080/mcp', label: 'C' },
    { url: 'http://127.0.0.1:3000/', label: 'C' },
    { url: 'http://127.0.0.2/', label: 'C' },
    { url: 'http://[::1]:9/', label: 'R' },
    { url: 'https://a.invalid/', label: 'C' },
    { url: 'internal:dice', label: 'C' },
    { url: 'plugin:x', label: 'C' },
    { url: 'stdio:{"url":"http://127.0.0.1:1/"}', label: 'C' },
    { url: 'stdio:{"url":"https://a.invalid/"}', label: 'C' },
    { url: 'stdio:{"command":"node","args":["x.js"]}', label: 'C' },
]

beforeEach(() => {
    h.alertInput.mockReset()
    h.alertError.mockReset()
    h.alertNormal.mockReset()
    h.clientBuilt.mockReset()
    h.alertConfirm.mockReset()
    h.alertConfirm.mockResolvedValue(false)
    h.grants.clear()
    h.revoked = []
})

describe('T9-MCP-URL: the real importMCPModule', () => {
    test.each(REFUSED)('refuses $url ($label): invalidUrl and no client', async ({ url }) => {
        h.alertInput.mockResolvedValue(url)

        await importMCPModule()

        expect(h.alertError).toHaveBeenCalledWith(language.errors.invalidUrl)
        expect(h.clientBuilt).not.toHaveBeenCalled()
    })

    test.each(ASKED)('$url: a no builds no client, stores nothing and shows no error', async ({ url, origin }) => {
        h.alertInput.mockResolvedValue(url)

        await importMCPModule()

        expect(h.alertConfirm.mock.calls).toEqual([[`warning ${origin}`]])
        expect(h.clientBuilt).not.toHaveBeenCalled()
        expect(h.alertError).not.toHaveBeenCalled()
        expect(h.grants.size).toBe(0)
    })

    test.each(ASKED)('$url: a yes is kept for this module and origin only, and is dropped when the import fails', async ({ url, origin }) => {
        h.alertInput.mockResolvedValue(url)
        h.alertConfirm.mockResolvedValue(true)

        await importMCPModule()

        expect(h.clientBuilt).toHaveBeenCalled()
        expect(h.alertError).not.toHaveBeenCalledWith(language.errors.invalidUrl)
        const [grant] = [...h.grants]
        expect(h.grants.size).toBe(1)
        expect(grant).toMatch(/^module:[0-9a-f-]{36} /)
        expect(grant.split(' ')[1]).toBe(origin)
        expect(h.revoked).toEqual([grant.split(' ')[0]])
    })

    test.each(ADMITTED)('admits $url ($label): never says invalidUrl', async ({ url }) => {
        h.alertInput.mockResolvedValue(url)

        await importMCPModule()

        expect(h.alertError).not.toHaveBeenCalledWith(language.errors.invalidUrl)
    })

    test.each(ADMITTED.filter((row) => row.url.startsWith('http')))('an admitted http(s) URL reaches the client layer: $url', async ({ url }) => {
        h.alertInput.mockResolvedValue(url)

        await importMCPModule()

        expect(h.clientBuilt).toHaveBeenCalled()
    })
})

/**
 * Parity rows only (T24p): cases the tables above do not hold, where `admitServerUrl` and `admitMcpImportUrl` must agree
 * (both pass before and after: compatibility guards). The stored-record rule re-implements the loopback rule so mcp.ts
 * stays untouched, and these rows keep the two from drifting.
 */
const PARITY_ONLY: string[] = [
    'http://0x7f.1/',
    'http://[::ffff:7f00:1]/',
    'http://localhost./',
    'https://192.168.1.2/',
]

describe('T24p parity: admitServerUrl and admitMcpImportUrl agree', () => {
    const withoutUserinfo = (url: string): boolean => /^https?:/.test(url) && !/^https?:\/\/[^/]*@/.test(url)
    const rows = [...REFUSED, ...ASKED, ...ADMITTED].map((row) => row.url).filter(withoutUserinfo).concat(PARITY_ONLY)

    test.each(rows)('agree on %s with LAN off', (url) => {
        expect(admitServerUrl(url, false).ok).toBe(admitMcpImportUrl(url))
    })

    test('the parity-only rows have the expected verdicts', () => {
        expect(admitMcpImportUrl('http://0x7f.1/')).toBe(true)
        expect(admitMcpImportUrl('http://[::ffff:7f00:1]/')).toBe(false)
        expect(admitMcpImportUrl('http://localhost./')).toBe(false)
        expect(admitMcpImportUrl('https://192.168.1.2/')).toBe(true)
    })
})

describe('T9-MCP-URL (unit): admitMcpImportUrl', () => {
    test.each(REFUSED)('refuses $url ($label)', ({ url }) => {
        expect(admitMcpImportUrl(url)).toBe(false)
    })

    test.each(ADMITTED)('admits $url ($label)', ({ url }) => {
        expect(admitMcpImportUrl(url)).toBe(true)
    })

    test('a text that is not a URL, and a scheme that is neither http nor https, is refused', () => {
        expect(admitMcpImportUrl('not-a-url')).toBe(false)
        expect(admitMcpImportUrl('ftp://localhost/')).toBe(false)
        expect(admitMcpImportUrl('')).toBe(false)
    })

    test('an invalid stdio body is admitted as before: it fails later with its own reason', () => {
        expect(admitMcpImportUrl('stdio:{not json')).toBe(true)
    })
})
