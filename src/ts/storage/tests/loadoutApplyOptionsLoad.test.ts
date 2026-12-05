// @vitest-environment happy-dom

/**
 * `loadoutApplyOptions` in a loaded database. The loadout dialog lists the
 * toggles by iterating the stored object's keys, so `setDatabase` must leave
 * every database with all four boolean keys; a missing key would hide its
 * toggle and the part would never be applied.
 *
 * This drives the REAL `setDatabase`/`getDatabase` with the module mocks of
 * `homeModesLoad.test.ts`.
 *
 * Labels in the titles:
 * - `reproducer`: fails on a base that keeps a partial object as stored.
 * - `guard`: holds with and without the fix.
 */

import { describe, expect, test, vi } from 'vitest'
//#region module mocks

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/util'), () => ({
    checkNullish: vi.fn((v: unknown) => v === null || v === undefined),
    decryptBuffer: vi.fn(async (d: unknown) => d),
    encryptBuffer: vi.fn(async (d: unknown) => d),
    selectSingleFile: vi.fn(async () => null),
}) as unknown as typeof import('src/ts/util'))

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    downloadFile: vi.fn(async () => {}),
    saveAsset: vi.fn(async () => ''),
    forageStorage: {
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => {}),
    },
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock(import('src/ts/alert'), () => ({
    alertNormal: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/gui/colorscheme'), () => ({
    defaultColorScheme: { bgcolor: '#000000' },
}) as unknown as typeof import('src/ts/gui/colorscheme'))

vi.mock(import('src/ts/process/memory/hypav3'), () => ({
    createHypaV3Preset: vi.fn((name: string, settings: unknown) => ({ name, settings })),
}) as unknown as typeof import('src/ts/process/memory/hypav3'))

vi.mock(import('src/ts/translator/presets'), () => ({
    normalizeTranslatorPresetState: vi.fn(),
}) as unknown as typeof import('src/ts/translator/presets'))

vi.mock(import('src/ts/polyfill'), () => ({
    safeStructuredClone: vi.fn((v: unknown) => JSON.parse(JSON.stringify(v))),
}) as unknown as typeof import('src/ts/polyfill'))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(async () => {}),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(async () => {}),
    readFile: vi.fn(async () => new Uint8Array()),
    BaseDirectory: { AppData: 0 },
}))

// A plain mutable object is enough for `setDatabaseLite`'s `DBState.db = data`
// assignment and `getDatabase()`'s read; no component reactivity is exercised.
vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { db: {} as unknown as Record<string, unknown> },
    selectedCharID: { subscribe: vi.fn(), set: vi.fn() },
}) as unknown as typeof import('src/ts/stores.svelte'))

// The enums live in the light `model/types.ts`; the real list pulls in the
// provider and plugin graph.
vi.mock(import('src/ts/model/modellist'), async () => {
    const types = await import('src/ts/model/types')
    return {
        LLMFlags: types.LLMFlags,
        LLMFormat: types.LLMFormat,
        LLMTokenizer: types.LLMTokenizer,
    }
})

vi.mock('src/ts/rpack/rpack_js.js', () => ({
    encodeRPack: vi.fn(async (data: Uint8Array) => data),
    decodeRPack: vi.fn(async (data: Uint8Array) => data),
}))

//#endregion

import { setDatabase, getDatabase, type Database } from 'src/ts/storage/database.svelte'

const ALL_ON = { modules: true, globalVariables: true, preset: true, persona: true }

function loadWith(fields: Record<string, unknown>): Database {
    setDatabase({ pluginCustomStorage: {}, ...fields } as unknown as Database)
    return getDatabase()
}

describe('setDatabase loadoutApplyOptions', () => {
    test('guard: a database without the field loads every option on', () => {
        expect(loadWith({}).loadoutApplyOptions).toEqual(ALL_ON)
    })

    test('reproducer: a partial object gets its missing keys on and keeps the present booleans', () => {
        expect(loadWith({ loadoutApplyOptions: { modules: false, preset: false } }).loadoutApplyOptions)
            .toEqual({ modules: false, globalVariables: true, preset: false, persona: true })
    })

    test('reproducer: an empty object loads every option on', () => {
        expect(loadWith({ loadoutApplyOptions: {} }).loadoutApplyOptions).toEqual(ALL_ON)
    })

    test.each([
        ['a string', 'x'],
        ['null', null],
        ['a number', 2],
    ])('reproducer: %s loads every option on', (_label, stored) => {
        expect(loadWith({ loadoutApplyOptions: stored }).loadoutApplyOptions).toEqual(ALL_ON)
    })

    test('reproducer: a non-boolean value for a key loads that option on', () => {
        expect(loadWith({ loadoutApplyOptions: { modules: 'no', globalVariables: false, preset: 0, persona: null } }).loadoutApplyOptions)
            .toEqual({ modules: true, globalVariables: false, preset: true, persona: true })
    })

    test('guard: a full object is kept as stored, also across a reload of the live database', () => {
        const stored = { modules: false, globalVariables: false, preset: true, persona: false }
        expect(loadWith({ loadoutApplyOptions: stored }).loadoutApplyOptions).toEqual(stored)
        setDatabase(getDatabase())
        expect(getDatabase().loadoutApplyOptions).toEqual(stored)
    })
})
