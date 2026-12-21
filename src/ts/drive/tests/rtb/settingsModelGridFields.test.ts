import { describe, test, expect, vi } from 'vitest'
import { writable } from 'svelte/store'

// The real `setDatabase`, `presetFromWorkingSettings` and the settings writer and reader run; only the modules whose
// import graph would start effects (the reactive stores and the global API) are replaced by plain stand-ins.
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

import { presetFromWorkingSettings, type Database } from 'src/ts/storage/database.svelte'
import { PRESET_FIELD_RULE, SETTINGS_FIELDS } from 'src/ts/drive/rtb/settingsFields'
import { buildSettingsRecords, readSettingsPayload } from 'src/ts/drive/rtb/settingsPayload'
import { verifyRtb } from 'src/ts/drive/rtb/rtbVerify'
import { settingsFile } from './settingsFileKit'
import { realisticDb, sourceOf } from './settingsTestKit'

type Fields = Record<string, unknown>

const asRecord = (value: object): Fields => value as unknown as Fields

/** The settings of `db` written to a file, verified from the bytes and read back the way a restore reads them. */
async function throughFile(db: Database) {
    const built = buildSettingsRecords(sourceOf(db))
    const file = await settingsFile({ settings: built.records })
    const verdict = await verifyRtb(file.source)
    if (verdict.kind !== 'settings') {
        throw new Error(`the file verified as ${verdict.kind}`)
    }
    const read = readSettingsPayload(verdict.verified)
    if ('refused' in read) {
        throw new Error(read.refused)
    }
    return { built, read }
}

describe('the model-picker fields in a settings file', () => {
    // regression reproducer: the fields are off the allowlist on the base, so the read drops them
    test('T4 the three fields and the preset name read back intact', async () => {
        const db = realisticDb()
        const record = asRecord(db)
        record.openrouterRequestModel = 'or/model'
        record.openrouterRequestModelName = 'N'
        record.openrouterInputMode = 'manual'
        record.nanogptInputMode = 'manual'
        const saved = presetFromWorkingSettings(db, 'Active', '')
        saved.id = 'active-id'
        db.botPresets = [saved]
        db.botPresetsId = 0

        const { built, read } = await throughFile(db)

        expect(built.skipped).toEqual([])
        expect(read.dropped).toBe(0)
        const carried = read.fields as Fields
        expect(carried.openrouterRequestModelName).toBe('N')
        expect(carried.openrouterInputMode).toBe('manual')
        expect(carried.nanogptInputMode).toBe('manual')
        expect(asRecord(read.presets![0]).openrouterRequestModelName).toBe('N')
    })

    test('T4(ii) the name is a value rule of the working fields and of the preset record', () => {
        expect(SETTINGS_FIELDS).toContain('openrouterRequestModelName')
        expect(SETTINGS_FIELDS).toContain('openrouterInputMode')
        expect(SETTINGS_FIELDS).toContain('nanogptInputMode')
        expect(PRESET_FIELD_RULE.openrouterRequestModelName).not.toBe('omit')
    })
})
