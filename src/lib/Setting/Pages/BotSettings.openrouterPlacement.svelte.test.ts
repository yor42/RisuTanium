// @vitest-environment happy-dom

/**
 * Where the classic `BotSettings.svelte` page places the OpenRouter request-model grid and the OpenRouter block (the
 * provider lists), over the OpenRouter matrix of `providerMatrix.test-helpers.ts`. Compatibility guard: it passes before
 * and after the OpenRouter predicates and pinned items move into `providerPlacement.ts`, because the golden was recorded
 * on the page as it was before the move; it fails only if the move changes what the classic page renders.
 *
 * MOCKED: the same modules as the chat format placement test; `ModelGrid` records the pinned ids and its props, the
 * OpenRouter block records its mounts. The request-model grid is the one whose pinned items carry `openrouter/auto`;
 * the picker mounts it once and flips its `loading` prop when the model fetch settles, so the observation reads the
 * final `loading` of each mount.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    grids: [] as Array<{ props: { loading?: boolean }, pinnedIds: string[] }>,
    openrouter: 0,
}))

vi.mock(import('src/ts/alert'), () => {
    const stub: Record<string, unknown> = { alertStore: writable({ type: 'none', msg: '' }) }
    return new Proxy(stub, {
        get: (t, k) => (k in t ? t[k as string] : k === 'then' ? undefined : vi.fn()),
        has: () => true,
    }) as unknown as typeof import('src/ts/alert')
})

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(0),
        openPresetList: writable(false),
        SettingsMenuIndex: writable(-1),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    downloadFile: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/process/request/secretKey'), () => ({
    currentKey: vi.fn(() => ''),
    currentKeyForUi: vi.fn(() => ''),
}) as unknown as typeof import('src/ts/process/request/secretKey'))

vi.mock(import('src/ts/util'), () => ({
    selectSingleFile: vi.fn(),
}) as unknown as typeof import('src/ts/util'))

vi.mock(import('src/ts/tokenizer'), () => ({
    tokenizeAccurate: vi.fn(async () => 0),
    tokenizerList: [],
}) as unknown as typeof import('src/ts/tokenizer'))

vi.mock(import('src/ts/plugins/plugins.svelte'), () => ({
    customProviderStore: writable([]),
}) as unknown as typeof import('src/ts/plugins/plugins.svelte'))

vi.mock(import('src/ts/model/openrouter'), () => ({
    getOpenRouterModels: vi.fn(async () => []),
    toModelGridItem: vi.fn(),
}) as unknown as typeof import('src/ts/model/openrouter'))

vi.mock(import('src/ts/model/nanogpt'), () => ({
    getNanoGPTModels: vi.fn(async () => []),
    getNanoGPTSubscriptionModels: vi.fn(async () => []),
    toModelGridItem: vi.fn(),
}) as unknown as typeof import('src/ts/model/nanogpt'))

vi.mock(import('src/ts/model/ollama'), () => ({
    getOllamaModels: vi.fn(async () => []),
}) as unknown as typeof import('src/ts/model/ollama'))

vi.mock(import('src/ts/model/modellist'), async () => {
    const types = await vi.importActual<typeof import('src/ts/model/types')>('src/ts/model/types')
    return {
        getModelInfo: vi.fn(() => ({ name: 'stub', flags: [], provider: -1, format: -1 })),
        LLMFlags: {},
        LLMFormat: types.LLMFormat,
        LLMProvider: {},
    } as unknown as typeof import('src/ts/model/modellist')
})

vi.mock(import('src/ts/setting/botSettingsParamsData'), () => ({
    allBasicParameterItems: [],
}) as unknown as typeof import('src/ts/setting/botSettingsParamsData'))

vi.mock('src/lib/Others/Help.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/UI/ModelList.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/SideBars/DropList.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/UI/ModelGrid.svelte', () => ({
    default: (_anchor: unknown, props: { loading?: boolean, pinnedItems?: Array<{ id: string }> }) => {
        h.grids.push({ props, pinnedIds: (props.pinnedItems ?? []).map((item) => item.id) })
    },
}))
vi.mock('src/lib/UI/NanoGPTDashboard.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/UI/NanoGPTProviderPicker.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/UI/Accordion.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/UI/GUI/TextAreaInput.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/SideBars/Scripts/RegexList.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/Setting/SettingRenderer.svelte', () => ({ default: () => {} }))
vi.mock('./OobaSettings.svelte', () => ({ default: () => {} }))
vi.mock('./OpenrouterSettings.svelte', () => ({ default: () => { h.openrouter += 1 } }))
vi.mock('./ChatFormatSettings.svelte', () => ({ default: () => {} }))
vi.mock('./PromptSettings.svelte', () => ({ default: () => {} }))
vi.mock('./SeparateParametersSection.svelte', () => ({ default: () => {} }))
vi.mock('./Model/AuxModelSelectors.svelte', () => ({ default: () => {} }))
vi.mock('./Model/ModelDataRefresh.svelte', () => ({ default: () => {} }))

import { DBState } from 'src/ts/stores.svelte'
import BotSettings from './BotSettings.svelte'
import { OPENROUTER_GOLDEN, OPENROUTER_MATRIX, type MatrixRow, type OpenrouterObservation } from './providerMatrix.test-helpers'

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []

function mountPage(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(BotSettings, { target, props: {} }) as unknown as Record<string, unknown>
    mounted.push({ app, target })
    flushSync()
    return target
}

function seedDb(matrixRow: MatrixRow): void {
    DBState.db = {
        useLegacyGUI: true,
        aiModel: matrixRow.aiModel,
        subModel: matrixRow.subModel,
        reverseProxyOobaMode: matrixRow.reverseProxyOobaMode,
        useInstructPrompt: matrixRow.useInstructPrompt,
        instructChatTemplate: matrixRow.instructChatTemplate,
        customAPIFormat: 0,
        customProxyRequestModel: '',
        hideApiKey: true,
        nanogptRequestModel: '',
        nanogptRequestModelName: '',
        nanogptUseSubscriptionEndpoint: false,
        nanogptKey: '',
        openrouterRequestModel: '',
        thinkingType: '',
        mainPrompt: '',
        jailbreak: '',
        globalNote: '',
        textgenWebUIStreamURL: '',
        textgenWebUIBlockingURL: '',
        ooba: { formating: {} },
        NAIsettings: {},
        bias: [],
        additionalParams: [],
        customFlags: [],
        modelTools: [],
        localStopStrings: [],
        ollamaRequestFormat: 0,
        ainconfig: {},
        reverseProxyOobaArgs: {},
        google: {},
    } as unknown as Database
}

// Each row gets its own page, as in the chat format placement test.
async function observe(matrixRow: MatrixRow): Promise<OpenrouterObservation> {
    h.grids = []
    h.openrouter = 0
    seedDb(matrixRow)
    mountPage()
    await new Promise((resolve) => setTimeout(resolve, 10))
    flushSync()
    const requestGrids = h.grids.filter((grid) => grid.pinnedIds.includes('openrouter/auto'))
    const result: OpenrouterObservation = {
        requestModel: requestGrids.map((grid) => grid.props.loading === true ? 'pending' : 'loaded'),
        pinnedIds: requestGrids.length === 0 ? [] : requestGrids[0].pinnedIds,
        lists: h.openrouter > 0,
    }
    await unmountAll()
    return result
}

async function unmountAll(): Promise<void> {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
}

beforeEach(() => {
    seedDb(OPENROUTER_MATRIX[0])
})

afterEach(unmountAll)

describe('the classic page places the OpenRouter request model and lists as it did before the predicates moved', () => {
    test('golden over the OpenRouter matrix', async () => {
        const recorded: Record<string, OpenrouterObservation> = {}
        for (const matrixRow of OPENROUTER_MATRIX) {
            recorded[matrixRow.name] = await observe(matrixRow)
        }
        if (Object.keys(OPENROUTER_GOLDEN).length === 0) {
            console.log('OPENROUTER_GOLDEN_RECORDING ' + JSON.stringify(recorded))
        }
        expect(recorded).toEqual(OPENROUTER_GOLDEN)
    })
})
