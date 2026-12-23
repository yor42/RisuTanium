/**
 * A settings-only `.rtb` never carries the fork-only RapidCBS switch: it is a device preference, so restoring settings
 * on another device must not turn the engine on there. The allowlist does not name the key, the records built over a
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

describe('a settings-only .rtb and the RapidCBS switch', () => {
    test('the allowlist does not name the key', () => {
        expect((SETTINGS_FIELDS as readonly string[]).includes('rapidCbsEngine')).toBe(false)
    })

    test('records built over a database holding the switch carry neither key nor value, and the key is never read', () => {
        const db = realisticDb()
        Object.assign(db, { rapidCbsEngine: true, useExperimental: true })
        const reads: string[] = []
        const { records } = buildSettingsRecords(sourceOf(db as Database, reads))

        expect(records.length).toBeGreaterThan(0)
        expect(records.map((record) => record.key)).not.toContain('rapidCbsEngine')
        expect(JSON.stringify(records)).not.toContain('rapidCbsEngine')
        expect(reads).not.toContain('rapidCbsEngine')
    })

    test('a file carrying the key sets nothing and counts it as dropped', () => {
        const read = readSettingsPayload(inputOf([{ key: 'rapidCbsEngine', value: true }]))
        if ('refused' in read) {
            throw new Error(read.refused)
        }
        expect(Object.hasOwn(read.fields, 'rapidCbsEngine')).toBe(false)
        expect(read.dropped).toBe(1)
    })
})
