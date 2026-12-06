// The provider placement of the preset form over a real `$state` database: what the form offers for the chat template and
// the API format is what classic offers, and the rows follow the preset's own settings. Compatibility guards for the
// option lists (they pass whenever the two lists agree); the placement cases are covered by the form test.
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Record<string, unknown> })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        clearCharEmotionCache: vi.fn(),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    downloadFile: vi.fn(),
    saveAsset: vi.fn(),
    readImage: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

import { DBState } from 'src/ts/stores.svelte'
import { languageEnglish } from 'src/lang/en'
import { chatFormatSettingsItems } from 'src/ts/setting/chatFormatSettingsData'
import { CUSTOM_FLAG_ROWS } from 'src/ts/setting/customFlagBlocks'
import { OPENROUTER_LIST_ROWS, OPENROUTER_REQUEST_MODEL_ROW, openrouterRowsFor, reverseProxyApiFormats } from 'src/ts/setting/providerPlacement'
import { PRESET_FIELDS } from '../presetFields'
import { chatTemplateOptions, openrouterPathOf, presetProviderView } from '../presetProvider'
import { presetNamed, seedPresetDb } from './presetFixture.test-helpers'

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>

let ids: string[]

beforeEach(() => {
    ids = seedPresetDb([presetNamed('A', 'a=A'), presetNamed('B', 'b=B')], 0, 'a=A')
    dbBag().aiModel = 'gpt4o'
    dbBag().subModel = 'gpt4o'
    dbBag().useInstructPrompt = false
    dbBag().instructChatTemplate = 'chatml'
})

describe('the option lists come from one source', () => {
    test('the chat templates the table accepts are the classic select options, in order, with classic labels', () => {
        const options = chatTemplateOptions()
        expect(PRESET_FIELDS.presetInstructChatTemplate.options).toEqual(options.map((option) => option.value))
        expect(options.map((option) => option.label)).toEqual(['ChatML', 'Llama3', 'GPT2', 'Gemma', 'Mistral', 'Llama2', 'Vicuna', 'Alpaca', languageEnglish.optCustomJinja])
    })

    test('the API formats the table accepts are the classic format list', () => {
        expect(PRESET_FIELDS.presetCustomApiFormat.options).toEqual(reverseProxyApiFormats().map((format) => format.value))
    })

    test('the chat format data carries the Jinja item the form follows, found by id', () => {
        const item = chatFormatSettingsItems.find((candidate) => candidate.id === 'chatFormat.jinjaTemplate')
        expect(item?.condition).toBeTypeOf('function')
    })
})

// The Ooba part of a view whose model carries neither Ooba block.
const NO_OOBA = { oobaParamRows: [], oobaInherited: false, oobaArgs: false, oobaArgsModeChoice: false, oobaArgRows: [], naiFlagRows: [], naiParamRows: [], naiInherited: false, ainParamRows: [], ainInherited: false, customFlagsOn: false, customFlagRows: [] }

describe('presetProviderView', () => {
    test('a gone preset shows nothing', () => {
        expect(presetProviderView('missing')).toEqual({ chatFormat: false, jinja: false, reverseProxy: false, openrouterRows: [], ...NO_OOBA })
    })

    test('the chat format and the Jinja text follow the preset\'s own model, instruct switch and template', () => {
        slotBag(1).aiModel = 'openrouter/x'
        expect(presetProviderView(ids[1])).toEqual({ chatFormat: false, jinja: false, reverseProxy: false, openrouterRows: [...OPENROUTER_LIST_ROWS], ...NO_OOBA })
        slotBag(1).useInstructPrompt = true
        expect(presetProviderView(ids[1])).toEqual({ chatFormat: true, jinja: false, reverseProxy: false, openrouterRows: [...OPENROUTER_LIST_ROWS], ...NO_OOBA })
        slotBag(1).instructChatTemplate = 'jinja'
        expect(presetProviderView(ids[1])).toEqual({ chatFormat: true, jinja: true, reverseProxy: false, openrouterRows: [...OPENROUTER_LIST_ROWS], ...NO_OOBA })
        delete slotBag(1).instructChatTemplate
        dbBag().instructChatTemplate = 'jinja'
        expect(presetProviderView(ids[1]).jinja).toBe(true)
    })

    test('the reverse-proxy rows follow the main or the sub model', () => {
        slotBag(1).subModel = 'reverse_proxy'
        expect(presetProviderView(ids[1]).reverseProxy).toBe(true)
        expect(presetProviderView(ids[0]).reverseProxy).toBe(false)
        dbBag().aiModel = 'reverse_proxy'
        expect(presetProviderView(ids[0]).reverseProxy).toBe(true)
    })
})

describe('presetProviderView custom flags (#706 stage e)', () => {
    test('the flag rows follow the preset\'s own switch, never the working switch of another preset', () => {
        // Inactive slot on, working switch off.
        dbBag().enableCustomFlags = false
        slotBag(1).enableCustomFlags = true
        expect(presetProviderView(ids[1]).customFlagsOn).toBe(true)
        expect(presetProviderView(ids[1]).customFlagRows).toEqual(CUSTOM_FLAG_ROWS)
        expect(presetProviderView(ids[1]).customFlagRows.some((row) => row.flag === 5)).toBe(false)
        // Inactive slot off, working switch on.
        dbBag().enableCustomFlags = true
        slotBag(1).enableCustomFlags = false
        expect(presetProviderView(ids[1]).customFlagsOn).toBe(false)
        expect(presetProviderView(ids[1]).customFlagRows).toEqual([])
        // The active preset reads the working switch.
        expect(presetProviderView(ids[0]).customFlagsOn).toBe(true)
        dbBag().enableCustomFlags = false
        expect(presetProviderView(ids[0]).customFlagsOn).toBe(false)
    })

    test('a slot without the key or with a foreign switch value reads off', () => {
        delete slotBag(1).enableCustomFlags
        expect(presetProviderView(ids[1]).customFlagsOn).toBe(false)
        slotBag(1).enableCustomFlags = 'yes'
        expect(presetProviderView(ids[1]).customFlagsOn).toBe(false)
    })
})

describe('presetProviderView OpenRouter rows (#706 stage b)', () => {
    const rowIds = (id: string): string[] => presetProviderView(id).openrouterRows.map((row) => row.id)

    test('the rows follow the preset\'s own model pair and equal the shared module rows', () => {
        expect(rowIds(ids[1])).toEqual([])
        slotBag(1).aiModel = 'openrouter'
        expect(rowIds(ids[1])).toEqual(['requestModel', 'order', 'only', 'ignore'])
        slotBag(1).aiModel = 'openrouter/x'
        expect(rowIds(ids[1])).toEqual(['order', 'only', 'ignore'])
        slotBag(1).aiModel = 'gpt4o'
        slotBag(1).subModel = 'openrouter'
        expect(rowIds(ids[1])).toEqual(['requestModel'])
        expect(presetProviderView(ids[1]).openrouterRows).toEqual(openrouterRowsFor('gpt4o', 'openrouter'))
    })

    test('the working models of another preset never decide the rows of a preset', () => {
        slotBag(1).aiModel = 'gpt4o'
        dbBag().aiModel = 'openrouter'
        expect(rowIds(ids[1])).toEqual([])
        expect(rowIds(ids[0])).toEqual(['requestModel', 'order', 'only', 'ignore'])
        dbBag().aiModel = 'gpt4o'
        slotBag(1).aiModel = 'openrouter/x'
        expect(rowIds(ids[1])).toEqual(['order', 'only', 'ignore'])
        expect(rowIds(ids[0])).toEqual([])
    })

    test('every row has a preset path in the adapter table, looked up and not hand-mapped', () => {
        expect(openrouterPathOf(OPENROUTER_REQUEST_MODEL_ROW)).toBe('presetOpenrouterRequestModel')
        expect(OPENROUTER_LIST_ROWS.map((row) => openrouterPathOf(row))).toEqual(['presetOpenrouterOrder', 'presetOpenrouterOnly', 'presetOpenrouterIgnore'])
    })
})
