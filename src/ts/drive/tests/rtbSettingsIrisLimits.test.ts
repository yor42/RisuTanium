/**
 * A settings-only `.rtb` carries the Iris tool rounds (`irisToolRounds`): the real settings writer puts the value in
 * the file, the reader reads it back, and a restore sets it. A file without the field leaves the device's value unchanged, and a
 * stored value outside the range travels as stored and is read clamped. The restore runs for real over a reactive database
 * stand-in; only the page-level calls are replaced.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from 'src/ts/storage/database.svelte'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = { db: {} as unknown as Database }
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    downloadFile: vi.fn(),
    saveAsset: vi.fn(),
    readImage: vi.fn(),
    isSaveClean: vi.fn(() => true),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

const keep = vi.hoisted(() => ({ open: undefined as undefined | (() => Promise<unknown>) }))
vi.mock('src/ts/storage/presetKeep/idb', () => ({ getPresetKeepStore: () => keep.open!() }))

import { DBState } from 'src/ts/stores.svelte'
import { createPresetKeepStore } from 'src/ts/storage/presetKeep/adapter'
import { createMemoryBackend } from 'src/ts/storage/presetKeep/memory'
import { changeToPreset, saveCurrentPreset } from 'src/ts/storage/database.svelte'
import { applySettingsRestore, type SettingsRestoreDeps } from 'src/ts/drive/rtbSettingsRestore'
import { keepBeforeImport } from 'src/ts/storage/presetKeep/importCapture'
import { buildSettingsRecords, DEVICE_LIST_KEYS, readSettingsPayload, type SettingsPayloadInput } from 'src/ts/drive/rtb/settingsPayload'
import { SETTINGS_FIELDS } from 'src/ts/drive/rtb/settingsFields'
import { verifyRtb } from 'src/ts/drive/rtb/rtbVerify'
import { settingsSource } from 'src/ts/drive/rtbSettingsSource.svelte'
import { readIrisToolRounds } from 'src/ts/iris/irisLimits'
import { settingsFile } from './rtb/settingsFileKit'
import { inputOf, realisticDb, sourceOf } from './rtb/settingsTestKit'

type Fields = Record<string, unknown>
const asRecord = (value: object): Fields => value as unknown as Fields

function liveLists(): ReturnType<SettingsRestoreDeps['lists']> {
    const source = settingsSource(DEVICE_LIST_KEYS)
    return {
        botPresets: source.get('botPresets'),
        botPresetsId: source.get('botPresetsId'),
        presetFolders: source.get('presetFolders'),
        hypaV3Presets: source.get('hypaV3Presets'),
        hypaV3PresetId: source.get('hypaV3PresetId'),
        translatorPresets: source.get('translatorPresets'),
        translatorPresetId: source.get('translatorPresetId'),
    }
}

function deps(): SettingsRestoreDeps {
    return {
        lists: liveLists,
        db: () => DBState.db,
        confirm: async () => true,
        error: async () => { },
        notice: async () => { },
        saveCurrentPreset,
        changeToPreset,
        tick: async () => { },
        saveFirst: async () => { },
        keepBeforeImport,
        isSaveClean: () => true,
        writeUiPref: () => { },
        markReload: () => { },
        reload: async () => { },
    }
}

function install(setup: (db: Database) => void): void {
    const db = realisticDb()
    setup(db)
    DBState.db = db
}

/** The settings of `db` written by the real writer to a file, verified from the bytes and read back as a restore reads them. */
async function throughFile(db: Database): Promise<SettingsPayloadInput> {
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
    return inputOf(built.records)
}

beforeEach(() => {
    const backend = createMemoryBackend()
    const store = createPresetKeepStore(backend)
    keep.open = async () => store
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('S-I13 a settings-only .rtb and the tool rounds', () => {
    test('assertion red: the allowlist names the field', () => {
        for (const name of ['irisToolRounds', 'irisCardLimit', 'irisHigherLimits']) {
            expect((SETTINGS_FIELDS as readonly string[]).includes(name), name).toBe(true)
        }
    })

    test('assertion red: 40 written by the real writer is in the file and read back', async () => {
        const source = realisticDb()
        asRecord(source).irisToolRounds = 40
        asRecord(source).irisCardLimit = 5
        asRecord(source).irisHigherLimits = true
        const built = buildSettingsRecords(sourceOf(source))
        expect(built.records.find((record) => record.key === 'irisToolRounds')?.value).toBe(40)
        expect(built.records.find((record) => record.key === 'irisCardLimit')?.value).toBe(5)
        expect(built.records.find((record) => record.key === 'irisHigherLimits')?.value).toBe(true)

        const file = await settingsFile({ settings: built.records })
        const verdict = await verifyRtb(file.source)
        if (verdict.kind !== 'settings') {
            throw new Error(`the file verified as ${verdict.kind}`)
        }
        const read = readSettingsPayload(verdict.verified)
        if ('refused' in read) {
            throw new Error(read.refused)
        }
        expect((read.fields as Fields).irisToolRounds).toBe(40)
        expect((read.fields as Fields).irisCardLimit).toBe(5)
        expect((read.fields as Fields).irisHigherLimits).toBe(true)
    })

    test('assertion red: a restore sets the value of the file on the device', async () => {
        const source = realisticDb()
        asRecord(source).irisToolRounds = 40
        const input = await throughFile(source)
        install(() => { })

        const end = await applySettingsRestore(input, {}, deps())

        expect(end.outcome).toBe('committed')
        expect(asRecord(DBState.db).irisToolRounds).toBe(40)
    })

    test('guard: a file without the field leaves the device\'s value unchanged', async () => {
        install((db) => { asRecord(db).irisToolRounds = 40 })

        const end = await applySettingsRestore(inputOf([{ key: 'theme', value: 'waifu' }]), {}, deps())

        expect(end.outcome).toBe('committed')
        expect(DBState.db.theme).toBe('waifu')
        expect(asRecord(DBState.db).irisToolRounds).toBe(40)
    })

    test('assertion red: a file with 400 and the switch on stores both, and 400 is read as 250', async () => {
        install(() => { })

        await applySettingsRestore(inputOf([{ key: 'irisToolRounds', value: 400 }, { key: 'irisHigherLimits', value: true }]), {}, deps())

        expect(asRecord(DBState.db).irisToolRounds).toBe(400)
        expect(readIrisToolRounds(DBState.db)).toBe(250)
    })

    test('assertion red: a file with 40.5 and the switch on stores 40.5, and it is read as 40', async () => {
        install(() => { })

        await applySettingsRestore(inputOf([{ key: 'irisToolRounds', value: 40.5 }, { key: 'irisHigherLimits', value: true }]), {}, deps())

        expect(asRecord(DBState.db).irisToolRounds).toBe(40.5)
        expect(readIrisToolRounds(DBState.db)).toBe(40)
    })

    test('assertion red: a file with 40 and the switch missing stores 40 and it is read as 25', async () => {
        install(() => { })

        await applySettingsRestore(inputOf([{ key: 'irisToolRounds', value: 40 }]), {}, deps())

        expect(asRecord(DBState.db).irisToolRounds).toBe(40)
        expect(readIrisToolRounds(DBState.db)).toBe(25)
    })

    test('assertion red: all three fields written by the real writer are restored', async () => {
        const source = realisticDb()
        asRecord(source).irisToolRounds = 40
        asRecord(source).irisCardLimit = 5
        asRecord(source).irisHigherLimits = true
        const input = await throughFile(source)
        install(() => { })

        await applySettingsRestore(input, {}, deps())

        expect(asRecord(DBState.db).irisCardLimit).toBe(5)
        expect(asRecord(DBState.db).irisHigherLimits).toBe(true)
        expect(readIrisToolRounds(DBState.db)).toBe(40)
    })

    test('E5-T8c reproducer: the allowlist names both pending limits and the real writer carries them to a restore', async () => {
        for (const name of ['irisPendingDeleteLimit', 'irisPendingCreateLimit']) {
            expect((SETTINGS_FIELDS as readonly string[]).includes(name), name).toBe(true)
        }
        const source = realisticDb()
        asRecord(source).irisPendingDeleteLimit = 5
        asRecord(source).irisPendingCreateLimit = 4
        const built = buildSettingsRecords(sourceOf(source))
        expect(built.records.find((record) => record.key === 'irisPendingDeleteLimit')?.value).toBe(5)
        expect(built.records.find((record) => record.key === 'irisPendingCreateLimit')?.value).toBe(4)
        const input = await throughFile(source)
        install(() => { })

        await applySettingsRestore(input, {}, deps())

        expect(asRecord(DBState.db).irisPendingDeleteLimit).toBe(5)
        expect(asRecord(DBState.db).irisPendingCreateLimit).toBe(4)
    })

    test('guard: a pending limit of the wrong type is not carried', async () => {
        install((db) => { asRecord(db).irisPendingDeleteLimit = 5 })

        await applySettingsRestore(inputOf([{ key: 'irisPendingDeleteLimit', value: '9' }, { key: 'theme', value: 'waifu' }]), {}, deps())

        expect(asRecord(DBState.db).irisPendingDeleteLimit).toBe(5)
    })
    test('guard: a file without the card limit and the switch leaves the device\'s values unchanged', async () => {
        install((db) => { asRecord(db).irisCardLimit = 5; asRecord(db).irisHigherLimits = true })

        await applySettingsRestore(inputOf([{ key: 'theme', value: 'waifu' }]), {}, deps())

        expect(asRecord(DBState.db).irisCardLimit).toBe(5)
        expect(asRecord(DBState.db).irisHigherLimits).toBe(true)
    })

    test('guard: a switch or card limit of the wrong type is not carried', async () => {
        install((db) => { asRecord(db).irisCardLimit = 5; asRecord(db).irisHigherLimits = true })

        await applySettingsRestore(inputOf([{ key: 'irisCardLimit', value: '9' }, { key: 'irisHigherLimits', value: 'yes' }, { key: 'theme', value: 'waifu' }]), {}, deps())

        expect(asRecord(DBState.db).irisCardLimit).toBe(5)
        expect(asRecord(DBState.db).irisHigherLimits).toBe(true)
    })

    test('guard: a value that is not a number is not carried', async () => {
        install((db) => { asRecord(db).irisToolRounds = 40 })

        await applySettingsRestore(inputOf([{ key: 'irisToolRounds', value: '7' }, { key: 'theme', value: 'waifu' }]), {}, deps())

        expect(asRecord(DBState.db).irisToolRounds).toBe(40)
    })
})
