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
import { reverseProxyApiFormats } from 'src/ts/setting/providerPlacement'
import { PRESET_FIELDS } from '../presetFields'
import { chatTemplateOptions, presetProviderView } from '../presetProvider'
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

describe('presetProviderView', () => {
    test('a gone preset shows nothing', () => {
        expect(presetProviderView('missing')).toEqual({ chatFormat: false, jinja: false, reverseProxy: false })
    })

    test('the chat format and the Jinja text follow the preset\'s own model, instruct switch and template', () => {
        slotBag(1).aiModel = 'openrouter/x'
        expect(presetProviderView(ids[1])).toEqual({ chatFormat: false, jinja: false, reverseProxy: false })
        slotBag(1).useInstructPrompt = true
        expect(presetProviderView(ids[1])).toEqual({ chatFormat: true, jinja: false, reverseProxy: false })
        slotBag(1).instructChatTemplate = 'jinja'
        expect(presetProviderView(ids[1])).toEqual({ chatFormat: true, jinja: true, reverseProxy: false })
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
