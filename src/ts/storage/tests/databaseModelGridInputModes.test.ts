// @vitest-environment happy-dom

/**
 * The model-picker input modes of a loaded database. A save written before the modes existed lacks them: the OpenRouter
 * mode and name default to list and empty, and the NanoGPT mode is derived from the model the user already saw (a model
 * without a display name was typed by hand, so it loads as manual). A stored mode is never overwritten, including one
 * this fork does not list.
 *
 * This drives the REAL `setDatabase`/`getDatabase` (`src/ts/storage/database.svelte.ts`) with the module mocks of
 * `databaseHypaModelDefault.test.ts`. An old save is the output of `setDatabase({})` with the three keys deleted, so it
 * has every other field a real boot gives it.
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

vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { db: {} as unknown as Record<string, unknown> },
    selectedCharID: { subscribe: vi.fn(), set: vi.fn() },
}) as unknown as typeof import('src/ts/stores.svelte'))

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

type Fields = Record<string, unknown>

const MODE_KEYS = ['openrouterRequestModelName', 'openrouterInputMode', 'nanogptInputMode']

/** An old save: a booted database with the three keys removed, then the given stored values laid over it. */
function oldSave(stored: Fields): Fields {
    const base = {} as Fields
    setDatabase(base as unknown as Database)
    for (const key of MODE_KEYS) {
        delete base[key]
    }
    return { ...JSON.parse(JSON.stringify(base)) as Fields, ...stored }
}

function loadWith(stored: Fields): Fields {
    setDatabase(oldSave(stored) as unknown as Database)
    return getDatabase() as unknown as Fields
}

describe('setDatabase model-picker input modes', () => {
    // regression reproducer: T1
    test('a NanoGPT model without a display name loads as manual', () => {
        expect(loadWith({ nanogptRequestModel: 'x', nanogptRequestModelName: '' }).nanogptInputMode).toBe('manual')
    })

    // regression reproducer: T1
    test('a NanoGPT model with a display name loads as list', () => {
        expect(loadWith({ nanogptRequestModel: 'x', nanogptRequestModelName: 'X' }).nanogptInputMode).toBe('list')
    })

    // regression reproducer: T1
    test('an empty NanoGPT save loads as list', () => {
        expect(loadWith({ nanogptRequestModel: '', nanogptRequestModelName: '' }).nanogptInputMode).toBe('list')
    })

    // regression reproducer: T1
    test('a save without any of the three keys loads with the OpenRouter defaults', () => {
        const db = loadWith({})
        expect(db.openrouterRequestModelName).toBe('')
        expect(db.openrouterInputMode).toBe('list')
        expect(db.nanogptInputMode).toBe('list')
    })

    // guard (passes before and after): T1, kills the unconditional assignment
    test('a stored list mode stays list although the model has no name', () => {
        expect(loadWith({ nanogptInputMode: 'list', nanogptRequestModel: 'x', nanogptRequestModelName: '' }).nanogptInputMode).toBe('list')
    })

    // compatibility guard: T1, passes before and after
    test.each([
        ['manual', 'manual'], ['list', 'list'], ['futureMode', 'futureMode'],
    ])('a stored OpenRouter mode %s is kept as saved', (stored, expected) => {
        expect(loadWith({ openrouterInputMode: stored }).openrouterInputMode).toBe(expected)
    })

    // compatibility guard: T1, passes before and after
    test('a stored OpenRouter model name is kept as saved', () => {
        expect(loadWith({ openrouterRequestModelName: 'Kept' }).openrouterRequestModelName).toBe('Kept')
    })

    // compatibility guard: T1, passes before and after
    test('a stored unknown NanoGPT mode is kept as saved', () => {
        expect(loadWith({ nanogptInputMode: 'futureMode', nanogptRequestModel: 'x', nanogptRequestModelName: '' }).nanogptInputMode).toBe('futureMode')
    })
})
