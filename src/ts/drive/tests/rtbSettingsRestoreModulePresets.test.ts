/**
 * A settings-only restore leaves the live `risutaniumModulePresets` byte-equal (guards that pass before and after): the
 * field is not in the allowlist, so neither a file without it nor a file that carries a copy of it changes the live
 * presets, readable or not. The apply runs for real over a reactive database stand-in; only the page-level calls are replaced.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { Database, botPreset } from 'src/ts/storage/database.svelte'

// A stand-in for the database holder: the apply writes through it.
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

// The keep store the merge saves restore points into; happy-dom has no indexedDB, so each test gets a fresh memory one.
const keep = vi.hoisted(() => ({ open: undefined as undefined | (() => Promise<unknown>) }))
vi.mock('src/ts/storage/presetKeep/idb', () => ({ getPresetKeepStore: () => keep.open!() }))

import { DBState } from 'src/ts/stores.svelte'
import { createPresetKeepStore, type PresetKeepStore } from 'src/ts/storage/presetKeep/adapter'
import { createMemoryBackend, type MemoryKeepBackend } from 'src/ts/storage/presetKeep/memory'
import { changeToPreset, presetFromWorkingSettings, saveCurrentPreset } from 'src/ts/storage/database.svelte'
import { applySettingsRestore, type SettingsRestoreDeps } from 'src/ts/drive/rtbSettingsRestore'
import { keepBeforeImport } from 'src/ts/storage/presetKeep/importCapture'
import { DEVICE_LIST_KEYS, type SettingsPayloadInput } from 'src/ts/drive/rtb/settingsPayload'
import { settingsSource } from 'src/ts/drive/rtbSettingsSource.svelte'
import { inputOf, realisticDb } from './rtb/settingsTestKit'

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

interface Harness {
    deps: SettingsRestoreDeps
    log: string[]
    uiWrites: { key: string, value: string }[]
    errors: string[]
    notices: string[]
    confirms: string[]
}

/** Deps over the live (stand-in) database; only the page-level calls (dialogs, save loop, reload) are replaced. */
function harness(over: Partial<SettingsRestoreDeps> = {}, clean = true): Harness {
    const h: Harness = { deps: undefined as unknown as SettingsRestoreDeps, log: [], uiWrites: [], errors: [], notices: [], confirms: [] }
    h.deps = {
        lists: liveLists,
        db: () => DBState.db,
        confirm: async (text) => { h.confirms.push(text); return true },
        error: async (text) => { h.errors.push(text) },
        notice: async (text) => { h.notices.push(text) },
        saveCurrentPreset,
        changeToPreset,
        tick: async () => {},
        saveFirst: async () => { h.log.push('saveFirst') },
        keepBeforeImport,
        isSaveClean: () => clean,
        writeUiPref: (key, value) => { h.uiWrites.push({ key, value }) },
        markReload: () => { h.log.push('markReload') },
        reload: async () => { h.log.push('reload') },
        ...over,
    }
    return h
}

function install(setup: (db: Database) => void): void {
    const db = realisticDb()
    setup(db)
    DBState.db = db
}

function presetOf(db: Database, id: string, name: string, over: Fields = {}): botPreset {
    const made = presetFromWorkingSettings(db, name, '')
    made.id = id
    Object.assign(made, over)
    return made
}

const PAIR_URLS = { X: 'http://kobold-x.invalid', F: 'http://kobold-f.invalid' }

/** Two presets X (selected, working koboldURL is X's) and F, each with its own endpoint. */
function installPair(): void {
    install((db) => {
        db.koboldURL = PAIR_URLS.F
        const f = presetOf(db, 'idF', 'F', { temperature: 0.2 })
        db.koboldURL = PAIR_URLS.X
        const x = presetOf(db, 'idX', 'X', { temperature: 0.1 })
        db.botPresets = [x, f]
        db.botPresetsId = 0
        db.temperature = 0.1
    })
}

const fileSelectingF = (): SettingsPayloadInput => inputOf([
    { key: 'botPresets', value: [{ id: 'idF', name: 'F', temperature: 0.9 }] },
    { key: 'botPresetsId', value: 0 },
    { key: 'theme', value: 'waifu' },
])


let keepBackend: MemoryKeepBackend
let keepStore: PresetKeepStore
beforeEach(() => {
    keepBackend = createMemoryBackend()
    keepStore = createPresetKeepStore(keepBackend)
    keep.open = async () => keepStore
})

const LIVE = { v: 1, presets: [{ name: 'Lean', modules: ['mod-a'] }], defaultMobile: 'Lean' }
const UNREADABLE = { v: 99, presets: [{ name: 'Lean', modules: [], extra: true }] }
const FILE_COPY = { v: 1, presets: [{ name: 'FromFile', modules: ['mod-z'] }] }

describe('a settings-only restore and the live module presets', () => {
    test.each([['readable', LIVE], ['unreadable', UNREADABLE]])('guard: a file without the field leaves a %s live value byte-equal', async (_title, live) => {
        installPair()
        Object.assign(asRecord(DBState.db), { risutaniumModulePresets: live })
        const before = JSON.stringify(live)

        const end = await applySettingsRestore(fileSelectingF(), {}, harness().deps)

        expect(end.outcome).toBe('committed')
        expect(DBState.db.theme).toBe('waifu')
        expect(asRecord(DBState.db).risutaniumModulePresets).toBe(live)
        expect(JSON.stringify(asRecord(DBState.db).risutaniumModulePresets)).toBe(before)
    })

    test('guard: a file that carries a copy of the field does not replace the live value', async () => {
        installPair()
        Object.assign(asRecord(DBState.db), { risutaniumModulePresets: LIVE })
        const before = JSON.stringify(LIVE)
        const input: SettingsPayloadInput = { ...fileSelectingF(), values: [...fileSelectingF().values, { key: 'risutaniumModulePresets', value: FILE_COPY }] }

        await applySettingsRestore(input, {}, harness().deps)

        expect(JSON.stringify(asRecord(DBState.db).risutaniumModulePresets)).toBe(before)
    })

    test('guard: a profile without the field gains none', async () => {
        installPair()

        await applySettingsRestore(fileSelectingF(), {}, harness().deps)

        expect('risutaniumModulePresets' in asRecord(DBState.db)).toBe(false)
    })
})