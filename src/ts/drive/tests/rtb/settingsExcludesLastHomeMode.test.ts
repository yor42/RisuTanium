/**
 * A settings-only `.rtb` never carries the remembered Home mode: it is this device's navigation state, not a display
 * setting, so restoring settings on another device must not change which Home that device opens. Both tests are
 * compatibility guards; they pass with the field typed or not.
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

const CANARY = 'last-home-mode-canary-token'

describe('a settings-only .rtb and the remembered Home mode', () => {
    test('guard: the allowlist does not name the field', () => {
        expect((SETTINGS_FIELDS as readonly string[]).includes('lastHomeMode')).toBe(false)
    })

    test.each(['hybrid', CANARY])('guard: the records built over a database holding %s carry neither the key nor the value, and the key is never read', (token) => {
        const db = realisticDb()
        Object.assign(db, { lastHomeMode: token })
        const reads: string[] = []
        const { records } = buildSettingsRecords(sourceOf(db as Database, reads))

        expect(records.length).toBeGreaterThan(0)
        expect(records.map((record) => record.key)).not.toContain('lastHomeMode')
        expect(JSON.stringify(records)).not.toContain('lastHomeMode')
        if (token === CANARY) {
            expect(JSON.stringify(records)).not.toContain(CANARY)
        }
        expect(reads).not.toContain('lastHomeMode')
    })
})
