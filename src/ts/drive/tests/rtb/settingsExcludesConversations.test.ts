/**
 * T7: a settings-only `.rtb` never carries saved Utility conversations or their history limits. The allowlist names
 * neither key, and the records built over a database holding both hold neither the keys nor their text.
 */
import { describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import { SETTINGS_FIELDS } from 'src/ts/drive/rtb/settingsFields'
import { buildSettingsRecords } from 'src/ts/drive/rtb/settingsPayload'
import type { Database } from 'src/ts/storage/database.svelte'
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

describe('a settings-only .rtb and saved Utility conversations', () => {
    test('the allowlist names neither the conversations key nor the limits key', () => {
        const fields = SETTINGS_FIELDS as readonly string[]
        expect(fields.includes('utilityConversations')).toBe(false)
        expect(fields.includes('utilityHistoryLimits')).toBe(false)
    })

    test('the records built over a database holding both carry neither key nor text, and neither key is read', () => {
        const db = realisticDb()
        const extra = db as unknown as { utilityConversations: unknown[], utilityHistoryLimits: unknown }
        extra.utilityConversations = [{ id: 'c-0', title: 'CONVMARK title' }]
        extra.utilityHistoryLimits = { maxConversations: 7, marker: 'CONVMARK limits' }
        const reads: string[] = []
        const { records } = buildSettingsRecords(sourceOf(db as Database, reads))

        expect(records.length).toBeGreaterThan(0)
        const keys = records.map((record) => record.key)
        expect(keys).not.toContain('utilityConversations')
        expect(keys).not.toContain('utilityHistoryLimits')
        expect(JSON.stringify(records)).not.toContain('CONVMARK')
        expect(reads).not.toContain('utilityConversations')
        expect(reads).not.toContain('utilityHistoryLimits')
    })
})
