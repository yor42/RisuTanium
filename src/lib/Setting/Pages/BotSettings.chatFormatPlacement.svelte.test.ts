// @vitest-environment happy-dom

/**
 * Where the classic `BotSettings.svelte` page places the chat format block, the Ooba and OpenRouter blocks and the
 * reverse-proxy rows, over the model matrix of `providerMatrix.test-helpers.ts`. Compatibility guard: it passes before
 * and after the placement predicates move into `providerPlacement.ts`, because the golden was recorded on the page as
 * it was before the move; it fails only if the move changes what the classic page renders.
 *
 * MOCKED: the same modules as the connections-link test, and the Ooba/OpenRouter/chat format blocks, which record
 * their mounts. `LLMFormat` is the real one, so the format list assertion has real option values.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    chatFormat: 0,
    ooba: [] as boolean[],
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
vi.mock('src/lib/UI/ModelGrid.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/UI/NanoGPTDashboard.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/UI/NanoGPTProviderPicker.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/UI/Accordion.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/UI/GUI/TextAreaInput.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/SideBars/Scripts/RegexList.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/Setting/SettingRenderer.svelte', () => ({ default: () => {} }))
vi.mock('./OobaSettings.svelte', () => ({ default: (_anchor: unknown, props: { instructionMode?: boolean }) => { h.ooba.push(props.instructionMode === true) } }))
vi.mock('./OpenrouterSettings.svelte', () => ({ default: () => { h.openrouter += 1 } }))
vi.mock('./ChatFormatSettings.svelte', () => ({ default: () => { h.chatFormat += 1 } }))
vi.mock('./PromptSettings.svelte', () => ({ default: () => {} }))
vi.mock('./SeparateParametersSection.svelte', () => ({ default: () => {} }))
vi.mock('./Model/AuxModelSelectors.svelte', () => ({ default: () => {} }))
vi.mock('./Model/ModelDataRefresh.svelte', () => ({ default: () => {} }))

import { DBState } from 'src/ts/stores.svelte'
import BotSettings from './BotSettings.svelte'
import { CLASSIC_FORMATS, CLASSIC_GOLDEN, MATRIX, type ClassicObservation, type MatrixRow } from './providerMatrix.test-helpers'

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

// Each row gets its own page: a page left mounted would re-render, and re-mount its blocks, when the next row replaces
// the database.
async function observe(matrixRow: MatrixRow): Promise<{ observed: ClassicObservation, formats: Array<[string, string]> }> {
    h.chatFormat = 0
    h.ooba = []
    h.openrouter = 0
    seedDb(matrixRow)
    const target = mountPage()
    const options = Array.from(target.querySelectorAll('option'))
    const result = {
        formats: options.map((option): [string, string] => [option.value, option.textContent?.trim() ?? '']),
        observed: {
            chatFormatMounts: h.chatFormat,
            ooba: h.ooba.length === 0 ? null : h.ooba[0],
            openrouter: h.openrouter > 0,
            proxyRows: options.some((option) => option.textContent?.trim() === 'OpenAI Response API'),
        },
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
    seedDb(MATRIX[0])
})

afterEach(unmountAll)

describe('the classic page places the provider blocks as it did before the predicates moved', () => {
    test('golden over the matrix', async () => {
        const recorded: Record<string, ClassicObservation> = {}
        for (const matrixRow of MATRIX) {
            recorded[matrixRow.name] = (await observe(matrixRow)).observed
        }
        if (Object.keys(CLASSIC_GOLDEN).length === 0) {
            console.log('CLASSIC_GOLDEN_RECORDING ' + JSON.stringify(recorded))
        }
        expect(recorded).toEqual(CLASSIC_GOLDEN)
    })

    test('the reverse-proxy format select lists the six formats with their real values, in order', async () => {
        const { formats } = await observe(MATRIX.find((matrixRow) => matrixRow.name === 'reverse_proxy') as MatrixRow)
        const start = formats.findIndex(([, text]) => text === CLASSIC_FORMATS[0][1])
        expect(start).toBeGreaterThanOrEqual(0)
        expect(formats.slice(start, start + CLASSIC_FORMATS.length)).toEqual(CLASSIC_FORMATS.map(([value, text]) => [value, text]))
    })
})
