/**
 * A settings-only `.rtb` never carries the fork-only RapidCBS or slow-plugin warning switch: both are device
 * preferences, so restoring settings on another device must not turn them on there. The allowlist does not name the key, the records built over a
 * database holding it carry neither key nor value, and a file that carries it sets nothing.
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

describe.each(['rapidCbsEngine', 'pluginSlowNotice'])('a settings-only .rtb and the %s switch', (key) => {
    test('the allowlist does not name the key', () => {
        expect((SETTINGS_FIELDS as readonly string[]).includes(key)).toBe(false)
    })

    test('records built over a database holding the switch carry neither key nor value, and the key is never read', () => {
        const db = realisticDb()
        Object.assign(db, { [key]: true, useExperimental: true })
        const reads: string[] = []
        const { records } = buildSettingsRecords(sourceOf(db as Database, reads))

        expect(records.length).toBeGreaterThan(0)
        expect(records.map((record) => record.key)).not.toContain(key)
        expect(JSON.stringify(records)).not.toContain(key)
        expect(reads).not.toContain(key)
    })

    test('a file carrying the key sets nothing and counts it as dropped', () => {
        const read = readSettingsPayload(inputOf([{ key, value: true }]))
        if ('refused' in read) {
            throw new Error(read.refused)
        }
        expect(Object.hasOwn(read.fields, key)).toBe(false)
        expect(read.dropped).toBe(1)
    })
})
