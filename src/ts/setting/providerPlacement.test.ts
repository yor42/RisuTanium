import { describe, expect, test, vi } from 'vitest'
import { LLMFormat } from '../model/types'

// The model list module pulls the page store in; the module under test reads only `LLMFormat` from it, so it gets the
// real enum from where it is defined.
vi.mock('../model/modellist', async () => ({
    LLMFormat: (await vi.importActual<typeof import('../model/types')>('../model/types')).LLMFormat,
}))

import { OPENROUTER_LIST_ROWS, OPENROUTER_ROWS, isHordeKoboldModel, isOobaModel, isOobaParamsModel, isOpenrouterModel, isReverseProxyModel, openrouterPinnedItems, openrouterRowsFor, reverseProxyApiFormats, showsChatFormat, showsOpenrouterProviderLists, showsOpenrouterRequestModel } from './providerPlacement'
import { OPENROUTER_GOLDEN, OPENROUTER_MATRIX } from '../../lib/Setting/Pages/providerMatrix.test-helpers'

// Compatibility guards for the placement predicates the classic page and the Studio form share: each case is what the
// classic page's own conditions said before they moved here.
describe('the model predicates', () => {
    test('horde and kobold', () => {
        expect(['horde:::x', 'horde', 'kobold'].map(isHordeKoboldModel)).toEqual([true, true, true])
        expect(['kobold2', 'gpt4o', 'ooba', ''].map(isHordeKoboldModel)).toEqual([false, false, false, false])
    })

    test('the Ooba parameter models', () => {
        expect(['textgen_webui', 'mancer', 'local_x', 'hf:::x'].map(isOobaParamsModel)).toEqual([true, true, true, true])
        expect(['hf::x', 'mancer2', 'locals', 'ooba', 'gpt4o'].map(isOobaParamsModel)).toEqual([false, false, false, false, false])
    })

    test('ooba, openrouter and reverse proxy', () => {
        expect(isOobaModel('ooba')).toBe(true)
        expect(isOobaModel('ooba2')).toBe(false)
        expect(isOpenrouterModel('openrouter/x')).toBe(true)
        expect(isOpenrouterModel('xopenrouter')).toBe(false)
        expect(isReverseProxyModel('reverse_proxy', 'gpt4o')).toBe(true)
        expect(isReverseProxyModel('gpt4o', 'reverse_proxy')).toBe(true)
        expect(isReverseProxyModel('gpt4o', 'gpt4o')).toBe(false)
    })
})

describe('showsChatFormat', () => {
    test('shows for horde, kobold, the Ooba parameter models and Ooba whatever the instruct switch says', () => {
        for (const model of ['horde:::x', 'kobold', 'textgen_webui', 'mancer', 'local_x', 'hf:::x', 'ooba']) {
            expect(showsChatFormat(model, false), model).toBe(true)
            expect(showsChatFormat(model, true), model).toBe(true)
        }
    })

    test('OpenRouter needs the instruct prompt; reverse proxy and other models never show it', () => {
        expect(showsChatFormat('openrouter/x', true)).toBe(true)
        expect(showsChatFormat('openrouter/x', false)).toBe(false)
        expect(showsChatFormat('reverse_proxy', true)).toBe(false)
        expect(showsChatFormat('gpt4o', true)).toBe(false)
    })
})

describe('reverseProxyApiFormats', () => {
    test('lists the six classic formats with their real values, in order', () => {
        expect(reverseProxyApiFormats()).toEqual([
            { value: LLMFormat.OpenAICompatible, label: 'OpenAI Compatible' },
            { value: LLMFormat.OpenAIResponseAPI, label: 'OpenAI Response API' },
            { value: LLMFormat.Anthropic, label: 'Anthropic Claude' },
            { value: LLMFormat.Mistral, label: 'Mistral' },
            { value: LLMFormat.GoogleCloud, label: 'Google Cloud' },
            { value: LLMFormat.Cohere, label: 'Cohere' },
        ])
        expect(reverseProxyApiFormats().map((format) => format.value)).toEqual([0, 18, 2, 4, 5, 8])
    })
})

describe('the OpenRouter predicates and rows', () => {
    test('the request model shows for the exact name, as main or sub model, and for no prefix match', () => {
        expect(showsOpenrouterRequestModel('openrouter', 'gpt4o')).toBe(true)
        expect(showsOpenrouterRequestModel('gpt4o', 'openrouter')).toBe(true)
        for (const model of ['openrouter/x', 'openrouter-x', 'openrouter2', 'xopenrouter', '']) {
            expect(showsOpenrouterRequestModel(model, 'gpt4o'), model).toBe(false)
            expect(showsOpenrouterRequestModel('gpt4o', model), model).toBe(false)
        }
    })

    test('the provider lists follow the main model only, for every openrouter model', () => {
        expect(['openrouter', 'openrouter/x', 'openrouter-x'].map(showsOpenrouterProviderLists)).toEqual([true, true, true])
        expect(['gpt4o', 'xopenrouter', 'reverse_proxy', ''].map(showsOpenrouterProviderLists)).toEqual([false, false, false, false])
        expect(openrouterRowsFor('gpt4o', 'openrouter').map((row) => row.id)).toEqual(['requestModel'])
    })

    test('the pinned items keep their ids and order and are a fresh array every call', () => {
        expect(openrouterPinnedItems()).toEqual([
            { id: 'risu/free', displayName: 'Free Auto', providerName: 'Risu' },
            { id: 'openrouter/auto', displayName: 'OpenRouter Auto', providerName: 'OpenRouter' },
        ])
        const first = openrouterPinnedItems()
        first.pop()
        expect(openrouterPinnedItems()).toHaveLength(2)
    })

    test('the rows are the request model then the order, only and ignore lists, with their labels and help keys', () => {
        expect(OPENROUTER_ROWS.map((row) => [row.id, row.field, row.container, row.labelKey, row.helpKey])).toEqual([
            ['requestModel', 'openrouterRequestModel', null, 'studioPresetOpenrouterModel', null],
            ['order', 'order', 'openrouterProvider', 'openRouterProviderOrder', 'openRouterProviderOrder'],
            ['only', 'only', 'openrouterProvider', 'openRouterProviderOnly', 'openRouterProviderOnly'],
            ['ignore', 'ignore', 'openrouterProvider', 'openRouterProviderIgnore', 'openRouterProviderIgnore'],
        ])
        expect(OPENROUTER_LIST_ROWS.map((row) => row.field)).toEqual(['order', 'only', 'ignore'])
    })

    test('over the matrix the rows shown are the classic golden: request model when the grid mounts, lists when the block mounts', () => {
        for (const matrixRow of OPENROUTER_MATRIX) {
            const golden = OPENROUTER_GOLDEN[matrixRow.name]
            const ids = openrouterRowsFor(matrixRow.aiModel, matrixRow.subModel).map((row) => row.id)
            expect(ids, matrixRow.name).toEqual([
                ...(golden.requestModel.length > 0 ? ['requestModel'] : []),
                ...(golden.lists ? ['order', 'only', 'ignore'] : []),
            ])
        }
    })
})
