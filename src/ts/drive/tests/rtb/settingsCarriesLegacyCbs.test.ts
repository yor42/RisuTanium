/**
 * A settings-only `.rtb` carries the upstream `useLegacyCBS` switch: the allowlist names it, the records built over a
 * database holding it carry key and value, and reading them back sets it with nothing dropped. A value of the wrong
 * kind is dropped, not applied.
 */
import { describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import { SETTINGS_FIELDS } from 'src/ts/drive/rtb/settingsFields'
import { buildSettingsRecords, readSettingsPayload } from 'src/ts/drive/rtb/settingsPayload'
import type { Database } from 'src/ts/storage/database.svelte'
import { inputOf, realisticDb, sourceOf } from './settingsTestKit'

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

describe('a settings-only .rtb and the legacy CBS switch', () => {
    // Regression reproducer: on the pre-fix base the key is not on the allowlist, so no record is built and a file
    // carrying it counts it as dropped.
    test('reproducer: the record is built and read back with nothing dropped', () => {
        expect((SETTINGS_FIELDS as readonly string[]).includes('useLegacyCBS')).toBe(true)
        const db = realisticDb()
        Object.assign(db, { useLegacyCBS: true })
        const { records } = buildSettingsRecords(sourceOf(db as Database))
        const record = records.find((r) => r.key === 'useLegacyCBS')
        expect(record?.value).toBe(true)

        const read = readSettingsPayload(inputOf(records))
        if ('refused' in read) {
            throw new Error(read.refused)
        }
        expect(read.fields.useLegacyCBS).toBe(true)
        expect(read.dropped).toBe(0)
    })

    test('reproducer: a value of the wrong kind is dropped and not applied', () => {
        const read = readSettingsPayload(inputOf([{ key: 'useLegacyCBS', value: 'yes' }]))
        if ('refused' in read) {
            throw new Error(read.refused)
        }
        expect(Object.hasOwn(read.fields, 'useLegacyCBS')).toBe(false)
        expect(read.dropped).toBe(1)
    })
})
