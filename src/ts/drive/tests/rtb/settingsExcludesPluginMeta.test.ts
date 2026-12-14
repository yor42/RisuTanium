/**
 * A settings-only `.rtb` never carries `risutaniumPluginMeta` (it leaves the plugins out, and the display names go with
 * them). The allowlist does not name it (a guard that passes before and after), the exclusion list names it (the list-check
 * reproducer, as precedent G6' of the character meta: it fails without the entry), and the records built over a database
 * that holds it hold neither the key nor its text (a guard). The full `.rtb` and the `.bin` carry the field as an unknown
 * root key; that is not this file's subject.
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

describe('a settings-only .rtb and the plugin display names', () => {
    test('guard: the allowlist does not name the field (passes before and after)', () => {
        expect((SETTINGS_FIELDS as readonly string[]).includes('risutaniumPluginMeta')).toBe(false)
    })

    test('list-check reproducer (M14): the exclusion list names the field', () => {
        expect((EXCLUDED_FIELDS as readonly string[]).includes('risutaniumPluginMeta')).toBe(true)
    })

    test('guard: the records built over a database with the field carry neither key nor text, and the key is never read', () => {
        const db = realisticDb()
        Object.assign(db, { risutaniumPluginMeta: { v: 1, aliases: [{ name: 'PM Plugin', alias: 'PLUGINMETAMARK alias' }] } })
        const reads: string[] = []
        const { records } = buildSettingsRecords(sourceOf(db as Database, reads))

        expect(records.length).toBeGreaterThan(0)
        expect(records.map((record) => record.key)).not.toContain('risutaniumPluginMeta')
        expect(JSON.stringify(records)).not.toContain('PLUGINMETAMARK')
        expect(reads).not.toContain('risutaniumPluginMeta')
    })
})
