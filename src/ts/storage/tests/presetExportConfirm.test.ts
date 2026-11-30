// @vitest-environment happy-dom

/**
 * #954: every preset-file export (`.json`, `.risup`, the Realm `return` form, a bundle) names what the per-task translation
 * replaces or leaves out before anything is built or saved. Declining writes nothing and returns `cancelled`.
 *
 * Titles: `reproducer` fails on the pre-change base (no confirm exists); `guard` passes before and after.
 */

import { beforeEach, describe, expect, test, vi } from 'vitest'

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
    downloadFile: vi.fn(async () => true),
    saveAsset: vi.fn(async () => ''),
    forageStorage: {
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => {}),
    },
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock(import('src/ts/alert'), () => ({
    alertNormal: vi.fn(),
    alertConfirm: vi.fn(async () => true),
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
    safeStructuredClone: vi.fn((v: unknown) => v === undefined ? undefined : JSON.parse(JSON.stringify(v))),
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

import { DBState } from 'src/ts/stores.svelte'
import { alertConfirm } from 'src/ts/alert'
import { downloadFile } from 'src/ts/globalApi.svelte'
import { encryptBuffer } from 'src/ts/util'
import { downloadPreset } from 'src/ts/storage/database.svelte'
import { downloadPresetBundle } from 'src/ts/storage/presetBundleFlow'
import { presetExportTaskParameterLines } from 'src/ts/storage/presetExportConfirm'

type Loose = Record<string, unknown>

const MIX = { memory: 'own', emotion: 'same', translate: 'same', otherAx: 'same' }

function workingDb(extra: Loose = {}): Loose {
    const preset: Loose = {
        name: 'Src', id: 'p1', aiModel: 'gpt-x', temperature: 80, top_k: 40, repetition_penalty: 1.1, min_p: 0.1, top_a: 0.2, top_p: 0.9,
        frequencyPenalty: 30, PresensePenalty: 30, reasoningEffort: 2, thinkingTokens: 2048, verbosity: 2,
        seperateParametersEnabled: true,
        seperateParameters: { memory: { temperature: 11 }, emotion: { temperature: 12 }, translate: {}, otherAx: {}, overrides: {}, taskModes: { ...MIX } },
        ...extra,
    }
    return {
        botPresets: [preset], botPresetsId: 0, presetFolders: [], NAIsettings: {},
        proxyKey: '', forceReplaceUrl: '', google: { accessToken: '' }, mancerHeader: '',
        textgenWebUIBlockingURL: '', textgenWebUIStreamURL: '', koboldURL: '', openAIKey: '',
        additionalParams: [], ooba: {}, ainconfig: {}, reverseProxyOobaArgs: { mode: 'instruct' }, promptSettings: { assistantPrefill: '' },
        customAPIFormat: 0, customFlags: [], seperateModels: { memory: '', emotion: '', translate: '', otherAx: '' },
        fallbackModels: { memory: [], emotion: [], translate: [], otherAx: [], model: [] },
        modelTools: [], presetRegex: [], promptTemplate: null, mainPrompt: 'm', jailbreak: 'j', formatingOrder: [],
        apiType: 'x', maxContext: 4000, maxResponse: 300,
        ...preset,
    }
}

const FLAG_OFF = { seperateParametersEnabled: false }

beforeEach(() => {
    DBState.db = workingDb() as unknown as typeof DBState.db
    vi.mocked(alertConfirm).mockReset()
    vi.mocked(alertConfirm).mockResolvedValue(true)
    vi.mocked(downloadFile).mockClear()
    vi.mocked(encryptBuffer).mockClear()
})

describe('the entries the confirm names', () => {
    test('reproducer: a replaced block is named by preset, task and the replaced-block label', () => {
        const slots = (DBState.db as unknown as { botPresets: never[] }).botPresets
        expect(presetExportTaskParameterLines(slots)).toEqual(['Src / emotion / replaced block'])
    })

    test('guard: a flag-off preset names nothing', () => {
        DBState.db = workingDb(FLAG_OFF) as unknown as typeof DBState.db
        expect(presetExportTaskParameterLines((DBState.db as unknown as { botPresets: never[] }).botPresets)).toEqual([])
    })
})

describe('a single preset export gates on the confirm', () => {
    test.each(['json', 'risupreset', 'return'] as const)('reproducer: declining a %s export writes and builds nothing', async (kind) => {
        vi.mocked(alertConfirm).mockResolvedValue(false)

        const result = await downloadPreset(0, kind)

        expect(alertConfirm).toHaveBeenCalledTimes(1)
        expect(vi.mocked(alertConfirm).mock.calls[0][0]).toContain('Src / emotion / replaced block')
        expect(result.cancelled).toBe(true)
        expect(result.buf).toBeNull()
        expect(downloadFile).not.toHaveBeenCalled()
        expect(encryptBuffer).not.toHaveBeenCalled()
    })

    test.each(['json', 'risupreset'] as const)('guard: accepting a %s export saves the file', async (kind) => {
        const result = await downloadPreset(0, kind)

        expect(alertConfirm).toHaveBeenCalledTimes(1)
        expect(result.cancelled).toBeUndefined()
        expect(downloadFile).toHaveBeenCalledTimes(1)
    })

    test('guard: accepting a return export hands back the buffer', async () => {
        const result = await downloadPreset(0, 'return')

        expect(alertConfirm).toHaveBeenCalledTimes(1)
        expect(result.cancelled).toBeUndefined()
        expect(result.buf).not.toBeNull()
    })

    test.each(['json', 'risupreset', 'return'] as const)('guard: a %s export with nothing lost asks nothing', async (kind) => {
        DBState.db = workingDb(FLAG_OFF) as unknown as typeof DBState.db

        const result = await downloadPreset(0, kind)

        expect(alertConfirm).not.toHaveBeenCalled()
        expect(result.cancelled).toBeUndefined()
    })
})

describe('a bundle export gates on the confirm', () => {
    test('reproducer: declining writes nothing', async () => {
        vi.mocked(alertConfirm).mockResolvedValue(false)

        await downloadPresetBundle(['p1'])

        expect(alertConfirm).toHaveBeenCalledTimes(1)
        expect(downloadFile).not.toHaveBeenCalled()
    })

    test('guard: accepting saves one bundle file', async () => {
        await downloadPresetBundle(['p1'])

        expect(alertConfirm).toHaveBeenCalledTimes(1)
        expect(downloadFile).toHaveBeenCalledTimes(1)
    })

    test('guard: a bundle with nothing lost asks nothing', async () => {
        DBState.db = workingDb(FLAG_OFF) as unknown as typeof DBState.db

        await downloadPresetBundle(['p1'])

        expect(alertConfirm).not.toHaveBeenCalled()
        expect(downloadFile).toHaveBeenCalledTimes(1)
    })
})
