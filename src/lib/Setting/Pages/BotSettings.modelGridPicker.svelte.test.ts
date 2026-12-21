// @vitest-environment jsdom

/**
 * `BotSettings.svelte` renders the OpenRouter, NanoGPT and Ollama Cloud request models through the shared
 * `ModelGridPicker`, over the REAL picker, sources, `SegmentedControl` and `TextInput`: the persisted list/manual mode
 * decides the view, switching it never changes the model, NanoGPT loads only the list of the active endpoint, and a
 * rejected Ollama load keeps its message on screen. Only the providers, the grid itself and the key lookups are mocked;
 * every test uses its own API key id so the module-level list cache never serves another test.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    keyId: 'k0',
    grids: [] as Array<{ value?: string, loading?: boolean, items?: unknown[], labelOverride?: string, fallbackLabel?: string }>,
    providerPickers: 0,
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
        selIdState: { selId: 0 },
        disableHighlight: writable(false),
        popUpEditorStore: { open: false, value: '', mode: 'default', language: 'markdown' },
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    downloadFile: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isMobile: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/process/request/secretKey'), () => ({
    currentKey: vi.fn(() => ''),
    currentKeyForUi: vi.fn(() => h.keyId),
}) as unknown as typeof import('src/ts/process/request/secretKey'))

vi.mock(import('src/ts/util'), () => ({
    selectSingleFile: vi.fn(),
    sleep: vi.fn(async () => {}),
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

const catalog = vi.hoisted(() => {
    const LLMFormat = { OpenAICompatible: 0, OpenAIResponseAPI: 18, Anthropic: 2, Mistral: 4, GoogleCloud: 5, Cohere: 8, Ollama: 19, NovelAI: 9, NovelList: 7 }
    return { LLMFormat }
})

vi.mock(import('src/ts/model/modellist'), () => ({
    getModelInfo: vi.fn(() => ({ name: 'stub', flags: [], keyIdentifier: '', provider: -1, format: -1 })),
    LLMFlags: { hasStreaming: 8, geminiThinking: 15 },
    LLMFormat: catalog.LLMFormat,
    LLMProvider: {},
}) as unknown as typeof import('src/ts/model/modellist'))

vi.mock(import('src/ts/model/types'), () => ({
    LLMFormat: catalog.LLMFormat,
    resolveClaudeThinkingType: vi.fn((_flags: unknown, current: unknown) => current),
}) as unknown as typeof import('src/ts/model/types'))

vi.mock(import('src/ts/setting/botSettingsParamsData'), () => ({
    allBasicParameterItems: [],
}) as unknown as typeof import('src/ts/setting/botSettingsParamsData'))

vi.mock('src/ts/gui/guisize', () => ({
    textAreaSize: writable(0),
    textAreaTextSize: writable(1),
}))
vi.mock('src/ts/gui/highlight', () => ({
    highlighter: vi.fn(),
    getNewHighlightId: vi.fn(() => 1),
    removeHighlight: vi.fn(),
    AllCBS: ['random', 'randint'],
}))
vi.mock('src/ts/hotkey', () => ({
    hotkeyMatches: vi.fn(() => false),
}))

vi.mock('src/lib/UI/ModelList.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/SideBars/DropList.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/UI/ModelGrid.svelte', () => ({
    default: (_anchor: unknown, props: { value?: string, loading?: boolean, items?: unknown[], labelOverride?: string, fallbackLabel?: string }) => {
        h.grids.push(props)
    },
}))
vi.mock('src/lib/UI/NanoGPTDashboard.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/UI/NanoGPTProviderPicker.svelte', () => ({ default: () => { h.providerPickers += 1 } }))
vi.mock('src/lib/UI/GUI/KeyListInput.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/UI/GUI/SliderInput.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/SideBars/Scripts/RegexList.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/Setting/SettingRenderer.svelte', () => ({ default: () => {} }))
vi.mock('./OobaSettings.svelte', () => ({ default: () => {} }))
vi.mock('./OpenrouterSettings.svelte', () => ({ default: () => {} }))
vi.mock('./ChatFormatSettings.svelte', () => ({ default: () => {} }))
vi.mock('./PromptSettings.svelte', () => ({ default: () => {} }))
vi.mock('./SeparateParametersSection.svelte', () => ({ default: () => {} }))
vi.mock('./Model/AuxModelSelectors.svelte', () => ({ default: () => {} }))
vi.mock('./Model/ModelDataRefresh.svelte', () => ({ default: () => {} }))

import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { controlName } from 'src/lib/a11yNames.test-helpers'
import { getNanoGPTModels, getNanoGPTSubscriptionModels } from 'src/ts/model/nanogpt'
import { getOllamaModels } from 'src/ts/model/ollama'
import { SecretRefError } from 'src/ts/secretRef'
import { DBState } from 'src/ts/stores.svelte'
import BotSettings from './BotSettings.svelte'

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []
let keyCounter = 0

// The database as `setDatabase` yields it: every input mode is persisted.
function mountPage(aiModel: string, extra: Record<string, unknown> = {}): HTMLElement {
    DBState.db = {
        useLegacyGUI: true,
        aiModel,
        subModel: 'gpt4o',
        hideApiKey: false,
        hotkeys: [],
        longPressToPopupEditor: false,
        google: { accessToken: '', projectId: '' },
        vertexClientEmail: '',
        vertexPrivateKey: '',
        vertexRegion: 'global',
        vertexAccessToken: '',
        vertexAccessTokenExpires: 0,
        forceReplaceUrl: '',
        customProxyRequestModel: '',
        proxyKey: '',
        customAPIFormat: 0,
        ollamaURL: '',
        ollamaModel: '',
        ollamaCloudModel: '',
        ollamaCloudModelName: '',
        ollamaModelName: '',
        ollamaModelSource: 'local',
        ollamaApiKey: '',
        ollamaInputMode: 'list',
        ollamaRequestFormat: 0,
        ollamaThinkingMode: 'auto',
        nanogptKey: '',
        nanogptRequestModel: '',
        nanogptRequestModelName: '',
        nanogptInputMode: 'list',
        nanogptUseSubscriptionEndpoint: false,
        nanogptSubscriptionState: '',
        nanogptProvider: '',
        openrouterKey: '',
        openrouterRequestModel: '',
        openrouterRequestModelName: '',
        openrouterInputMode: 'list',
        koboldURL: '',
        echoMessage: '',
        echoDelay: 0,
        textgenWebUIBlockingURL: '',
        textgenWebUIStreamURL: '',
        hordeConfig: { apiKey: '' },
        reverseProxyOobaMode: false,
        useStreaming: false,
        streamGeminiThoughts: false,
        ooba: { formating: {} },
        localStopStrings: [],
        NAIsettings: { starter: '', seperator: '' },
        ainconfig: {},
        bias: [],
        additionalParams: [],
        customFlags: [],
        enableCustomFlags: false,
        modelTools: [],
        moduleIntergration: '',
        presetRegex: [],
        botPresets: [{ name: 'P', image: '' }],
        botPresetsId: 0,
        thinkingType: '',
        mainPrompt: '',
        jailbreak: '',
        globalNote: '',
        formatingOrder: [],
        promptPreprocess: false,
        auxModelUnderModelSettings: false,
        ...extra,
    } as unknown as Database
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(BotSettings, { target, props: {} }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    flushSync()
    return target
}

async function settle(): Promise<void> {
    for (let round = 0; round < 4; round++) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        flushSync()
        await tick()
    }
}

function textField(target: HTMLElement, name: string): HTMLInputElement | undefined {
    return Array.from(target.querySelectorAll<HTMLInputElement>('input[type="text"], input[type="password"]'))
        .find((field) => controlName(field) === name)
}

function modeButton(target: HTMLElement, label: string): HTMLButtonElement {
    const button = Array.from(target.querySelectorAll<HTMLButtonElement>('[data-segment-btn]'))
        .find((candidate) => candidate.textContent?.trim() === label)
    if (!button) throw new Error(`no mode button ${label}`)
    return button
}

beforeEach(() => {
    keyCounter += 1
    h.keyId = `key-${keyCounter}`
    h.grids = []
    h.providerPickers = 0
    vi.mocked(getNanoGPTModels).mockClear()
    vi.mocked(getNanoGPTSubscriptionModels).mockClear()
    vi.mocked(getOllamaModels).mockReset()
    vi.mocked(getOllamaModels).mockResolvedValue([])
})

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
})

describe('the OpenRouter request model', () => {
    test('regression reproducer: manual mode shows a field named after the provider and bound to the model', async () => {
        const target = mountPage('openrouter', { openrouterInputMode: 'manual', openrouterRequestModel: 'or/x', openrouterRequestModelName: 'X' })
        await settle()
        const field = textField(target, 'OpenRouter ' + language.model)
        expect(field?.value).toBe('or/x')

        field!.value = 'or/typed'
        field!.dispatchEvent(new Event('input', { bubbles: true }))
        flushSync()
        expect(DBState.db.openrouterRequestModel).toBe('or/typed')
        expect(DBState.db.openrouterRequestModelName).toBe('')
        expect(h.grids).toHaveLength(0)
    })
})

describe('the NanoGPT request model', () => {
    test('regression reproducer: the persisted manual mode shows the manual field even with a stored name', async () => {
        const target = mountPage('nanogpt', { nanogptInputMode: 'manual', nanogptRequestModel: 'm', nanogptRequestModelName: 'M' })
        await settle()
        expect(textField(target, 'NanoGPT ' + language.model)?.value).toBe('m')
        expect(h.grids).toHaveLength(0)
        expect(h.providerPickers).toBe(0)
    })

    test('regression reproducer: switching the mode keeps the model and the stored name', async () => {
        const target = mountPage('nanogpt', { nanogptRequestModel: 'm', nanogptRequestModelName: 'M' })
        await settle()
        expect(h.grids.length).toBeGreaterThan(0)
        expect(h.providerPickers).toBe(1)

        modeButton(target, language.modelGridManualInput).click()
        await settle()
        expect(DBState.db.nanogptInputMode).toBe('manual')
        expect(DBState.db.nanogptRequestModel).toBe('m')
        expect(DBState.db.nanogptRequestModelName).toBe('M')
        expect(textField(target, 'NanoGPT ' + language.model)?.value).toBe('m')

        modeButton(target, language.modelGridSelectFromList).click()
        await settle()
        expect(DBState.db.nanogptInputMode).toBe('list')
        expect(DBState.db.nanogptRequestModel).toBe('m')
    })

    test('regression reproducer: the regular endpoint loads only its own list', async () => {
        mountPage('nanogpt')
        await settle()
        expect(getNanoGPTModels).toHaveBeenCalledTimes(1)
        expect(getNanoGPTSubscriptionModels).not.toHaveBeenCalled()
        expect(h.providerPickers).toBe(1)
    })

    test('regression reproducer: the subscription endpoint loads only the subscription list and has no provider picker', async () => {
        mountPage('nanogpt', { nanogptUseSubscriptionEndpoint: true, nanogptSubscriptionState: 'active' })
        await settle()
        expect(getNanoGPTSubscriptionModels).toHaveBeenCalledWith(h.keyId)
        expect(getNanoGPTModels).not.toHaveBeenCalled()
        expect(h.providerPickers).toBe(0)
    })
})

describe('the Ollama Cloud request model', () => {
    test('compatibility guard: a rejected load keeps its message in place of the grid', async () => {
        const error = new SecretRefError('OLLAMA_KEY', 'unavailable')
        vi.mocked(getOllamaModels).mockRejectedValue(error)
        const target = mountPage('ollama-cloud')
        await settle()
        const message = target.querySelector('span.text-draculared')
        expect(message?.textContent).toBe(error.message)
    })

    test('keeps the model word as the manual placeholder', async () => {
        const manual = mountPage('ollama-cloud', { ollamaInputMode: 'manual' })
        await settle()
        expect(textField(manual, 'Ollama ' + language.model)?.placeholder).toBe(language.model)
    })

    test('keeps the localized cloud label for a set model', async () => {
        vi.mocked(getOllamaModels).mockResolvedValue([{
            id: 'm1', displayName: 'One', providerName: 'Cloud', description: '', context_length: 0, sortPrice: Infinity, prices: [],
        }])
        const listed = mountPage('ollama-cloud', { ollamaCloudModel: 'm1', ollamaCloudModelName: 'One' })
        await settle()
        const grid = h.grids[h.grids.length - 1]
        expect(grid.labelOverride).toBe(fillLang(language.settingsPage.cloudModelLabel, { name: 'One' }))
        expect(listed.querySelector('span.text-draculared')).toBeNull()
    })
})
