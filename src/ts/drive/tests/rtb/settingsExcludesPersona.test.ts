/**
 * X2 guard (passes before and after #1244): a settings-only `.rtb` never carries the assistant voice. The allowlist does not name the
 * key, and the records built over a database that holds it hold neither the key nor its value, and never read it.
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

describe('a settings-only .rtb and the assistant voice', () => {
    test('guard: the allowlist does not name the assistantPersona key', () => {
        expect((SETTINGS_FIELDS as readonly string[]).includes('assistantPersona')).toBe(false)
    })

    test('guard: the records built over a database holding the voice carry neither the key nor the value, and the key is never read', () => {
        const db = realisticDb()
        ;(db as unknown as { assistantPersona: string }).assistantPersona = 'PERSONAMARK'
        const reads: string[] = []
        const { records } = buildSettingsRecords(sourceOf(db as Database, reads))

        expect(records.length).toBeGreaterThan(0)
        expect(records.map((record) => record.key)).not.toContain('assistantPersona')
        expect(JSON.stringify(records)).not.toContain('PERSONAMARK')
        expect(reads).not.toContain('assistantPersona')
    })
})
