/**
 * #1267 S3a: a settings-only `.rtb` never carries the skill library or its limits. The allowlist names neither key, the
 * exclusion list names both (the one reproducer; it fails without the exclusion), and the records built over a database that
 * holds both hold neither the keys nor their text. The other `guard` tests pass before and after.
 */
import { describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import { EXCLUDED_FIELDS, SETTINGS_FIELDS } from 'src/ts/drive/rtb/settingsFields'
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

describe('a settings-only .rtb and the skill library', () => {
    test('T19 guard: the allowlist names neither the library nor its limits', () => {
        expect((SETTINGS_FIELDS as readonly string[]).includes('utilityLibrary')).toBe(false)
        expect((SETTINGS_FIELDS as readonly string[]).includes('utilityLibraryLimits')).toBe(false)
    })

    test('T19 reproducer: the exclusion list names both, so the field classification keeps them out of every allowlist', () => {
        expect(EXCLUDED_FIELDS).toContain('utilityLibrary')
        expect(EXCLUDED_FIELDS).toContain('utilityLibraryLimits')
    })

    test('T19 guard: the records built over a database with a library carry neither key nor text, and the keys are never read', () => {
        const db = realisticDb()
        Object.assign(db, {
            utilityLibrary: [{ v: 1, id: 'sk-1', name: 'LIBRARYMARK skill' }],
            utilityLibraryLimits: { fileBytes: 1, note: 'LIBRARYMARK limit' },
        })
        const reads: string[] = []
        const { records } = buildSettingsRecords(sourceOf(db as Database, reads))

        expect(records.length).toBeGreaterThan(0)
        expect(records.map((record) => record.key)).not.toContain('utilityLibrary')
        expect(records.map((record) => record.key)).not.toContain('utilityLibraryLimits')
        expect(JSON.stringify(records)).not.toContain('LIBRARYMARK')
        expect(reads).not.toContain('utilityLibrary')
        expect(reads).not.toContain('utilityLibraryLimits')
    })
})
