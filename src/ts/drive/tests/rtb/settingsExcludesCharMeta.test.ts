/**
 * A settings-only `.rtb` never carries `risutaniumCharMeta`. The allowlist does not name it (a guard that passes before
 * and after), the exclusion list names it (the one reproducer: it fails without the documentation entry), and the records
 * built over a database that holds it hold neither the key nor its text (a guard). The full `.rtb` and the `.bin` carry
 * the field as an unknown root key; that is not this file's subject.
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

describe('a settings-only .rtb and the per-character meta', () => {
    test('G6\' guard: the allowlist does not name the field', () => {
        expect((SETTINGS_FIELDS as readonly string[]).includes('risutaniumCharMeta')).toBe(false)
    })

    test('G6\' reproducer: the exclusion list names the field, so the field classification keeps it out of every allowlist', () => {
        expect((EXCLUDED_FIELDS as readonly string[]).includes('risutaniumCharMeta')).toBe(true)
    })

    test('G6\' guard: the records built over a database with the field carry neither key nor text, and the key is never read', () => {
        const db = realisticDb()
        Object.assign(db, { risutaniumCharMeta: { v: 1, entries: [{ chaId: 'cha-main', memo: 'CHARMETAMARK memo', thumb: 'assets/metathumb0123456789.jpg' }] } })
        const reads: string[] = []
        const { records } = buildSettingsRecords(sourceOf(db as Database, reads))

        expect(records.length).toBeGreaterThan(0)
        expect(records.map((record) => record.key)).not.toContain('risutaniumCharMeta')
        expect(JSON.stringify(records)).not.toContain('CHARMETAMARK')
        expect(JSON.stringify(records)).not.toContain('metathumb0123456789')
        expect(reads).not.toContain('risutaniumCharMeta')
    })
})
