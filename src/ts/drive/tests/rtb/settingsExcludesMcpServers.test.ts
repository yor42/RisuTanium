/**
 * A settings-only `.rtb` never carries the MCP servers. The allowlist does not name the key (a behaviour guard, which passes
 * before and after), the exclusion list names it (the reproducer; it fails without the exclusion), and the records built over
 * a database that holds servers hold neither the key nor the server's URL or slot value.
 */
import { describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import { EXCLUDED_FIELDS, SETTINGS_FIELDS } from 'src/ts/drive/rtb/settingsFields'
import { buildSettingsRecords } from 'src/ts/drive/rtb/settingsPayload'
import type { Database } from 'src/ts/storage/database.svelte'
import { SLOT_KEY_CANARY, URL_CANARY, WRITER_SHAPED, cloned } from 'src/ts/process/mcp/library/tests/mcpServerFixtures'
import { realisticDb, sourceOf } from './settingsTestKit'

vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { db: {} },
    selectedCharID: writable(-1),
    selIdState: { selId: -1 },
}) as unknown as typeof import('src/ts/stores.svelte'))

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    downloadFile: vi.fn(),
    saveAsset: vi.fn(),
    readImage: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

describe('a settings-only .rtb and the MCP servers', () => {
    test('T6 guard: the allowlist does not name the field', () => {
        expect((SETTINGS_FIELDS as readonly string[]).includes('utilityMcpServers')).toBe(false)
    })

    test('T6 reproducer: the exclusion list names the field, so the field classification keeps it out of every allowlist', () => {
        expect(EXCLUDED_FIELDS).toContain('utilityMcpServers')
    })

    test('T9r guard: a signed-in server leaves no token or binding in the records', () => {
        const db = realisticDb()
        const signedIn = cloned(WRITER_SHAPED)
        signedIn.oauth = { url: URL_CANARY, clientId: 'client-1', tokenUrl: 'https://as.invalid/token', at: 1 }
        signedIn.secrets = [{ id: 'mcp:signed-in-1:oauth-refresh', name: 'x', key: 'REFRESH-CANARY-2625', slot: 'oauth-refresh', use: 'oauth-refresh' }]
        Object.assign(db, { utilityMcpServers: [signedIn] })
        const { records } = buildSettingsRecords(sourceOf(db as Database, []))
        expect(JSON.stringify(records)).not.toContain('REFRESH-CANARY-2625')
        expect(JSON.stringify(records)).not.toContain('as.invalid')
    })

    test('T6 guard: the records built over a database with servers carry no key, URL or slot value, and the key is never read', () => {
        const db = realisticDb()
        Object.assign(db, { utilityMcpServers: [cloned(WRITER_SHAPED)] })
        const reads: string[] = []
        const { records } = buildSettingsRecords(sourceOf(db as Database, reads))

        expect(records.length).toBeGreaterThan(0)
        expect(records.map((record) => record.key)).not.toContain('utilityMcpServers')
        expect(JSON.stringify(records)).not.toContain(URL_CANARY)
        expect(JSON.stringify(records)).not.toContain(SLOT_KEY_CANARY)
        expect(reads).not.toContain('utilityMcpServers')
    })
})
