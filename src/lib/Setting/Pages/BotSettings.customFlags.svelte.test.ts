// @vitest-environment happy-dom

/**
 * The Custom Flags accordion of the classic `BotSettings.svelte` page: the 24 flag buttons in render order with their raw
 * flag name as label, which of them are pressed (`bg-darkbutton`) and which are not (`bg-transparent`) for each stored
 * list (duplicates and unknown ids included), that no button shows while `enableCustomFlags` is false, that the check is
 * bound to `DBState.db.enableCustomFlags`, and the stored list after a click on each button. Compatibility guard: it passes
 * before and after the buttons are rendered from `customFlagBlocks.ts`, because the expectations were recorded on the page
 * as it was before the move; it fails if the move changes a label, a flag id, the order, the pressed state or the click
 * result.
 *
 * MOCKED: the same neighbours as the NovelAI parameter guard, but `Accordion`, `Check` and `Button` are the real
 * components: the accordion is clicked open, the check is clicked, the buttons are clicked.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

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
        LLMProvider: types.LLMProvider,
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
vi.mock('src/lib/UI/GUI/TextAreaInput.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/SideBars/Scripts/RegexList.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/Setting/SettingRenderer.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/SettingsShell/connections/SlotKeyField.svelte', () => ({ default: () => {} }))
vi.mock('./OobaSettings.svelte', () => ({ default: () => {} }))
vi.mock('./OpenrouterSettings.svelte', () => ({ default: () => {} }))
vi.mock('./ChatFormatSettings.svelte', () => ({ default: () => {} }))
vi.mock('./PromptSettings.svelte', () => ({ default: () => {} }))
vi.mock('./SeparateParametersSection.svelte', () => ({ default: () => {} }))
vi.mock('./Model/AuxModelSelectors.svelte', () => ({ default: () => {} }))
vi.mock('./Model/ModelDataRefresh.svelte', () => ({ default: () => {} }))

import { language } from 'src/lang'
import { DBState } from 'src/ts/stores.svelte'
import BotSettings from './BotSettings.svelte'

// The buttons of the classic block in render order. Flags 5 (hasCache), 11 (poolSupported) and 25 to 28 have no button.
const BUTTONS: ReadonlyArray<readonly [string, number]> = [
    ['hasImageInput', 0], ['hasImageOutput', 1], ['hasAudioInput', 2], ['hasAudioOutput', 3], ['hasPrefill', 4],
    ['hasFullSystemPrompt', 6], ['hasFirstSystemPrompt', 7], ['hasStreaming', 8],
    ['requiresAlternateRole', 9], ['mustStartWithUserInput', 10], ['hasVideoInput', 12], ['OAICompletionTokens', 13],
    ['DeveloperRole', 14], ['geminiThinking', 15], ['geminiBlockOff', 16], ['deepSeekPrefix', 17],
    ['deepSeekThinkingInput', 18], ['deepSeekThinkingOutput', 19], ['noCivilIntegrity', 20], ['claudeThinking', 21],
    ['claudeAdaptiveThinking', 22], ['claudeXHighEffort', 23], ['deepSeekThinkingToggle', 24], ['claudeMidSystem', 1000], ['kimiK3PreservedThinking', 1001],
]

// Stored lists: empty, duplicates, unknown ids, and a mix of a known pair with an unknown id.
const STORED: Record<string, number[]> = {
    empty: [],
    dupes: [3, 3, 5],
    unknown: [11, 99],
    mixed: [24, 99, 0, 12],
}

// The stored list after one click on each button of BUTTONS, in the same order: an absent flag is appended, a present
// flag removes every equal entry, unknown entries and the order of the rest stay.
const CLICK_GOLDEN: Record<string, number[][]> = {
    empty: [[0], [1], [2], [3], [4], [6], [7], [8], [9], [10], [12], [13], [14], [15], [16], [17], [18], [19], [20], [21], [22], [23], [24], [1000], [1001]],
    dupes: [[3, 3, 5, 0], [3, 3, 5, 1], [3, 3, 5, 2], [5], [3, 3, 5, 4], [3, 3, 5, 6], [3, 3, 5, 7], [3, 3, 5, 8], [3, 3, 5, 9], [3, 3, 5, 10], [3, 3, 5, 12], [3, 3, 5, 13], [3, 3, 5, 14], [3, 3, 5, 15], [3, 3, 5, 16], [3, 3, 5, 17], [3, 3, 5, 18], [3, 3, 5, 19], [3, 3, 5, 20], [3, 3, 5, 21], [3, 3, 5, 22], [3, 3, 5, 23], [3, 3, 5, 24], [3, 3, 5, 1000], [3, 3, 5, 1001]],
    unknown: [[11, 99, 0], [11, 99, 1], [11, 99, 2], [11, 99, 3], [11, 99, 4], [11, 99, 6], [11, 99, 7], [11, 99, 8], [11, 99, 9], [11, 99, 10], [11, 99, 12], [11, 99, 13], [11, 99, 14], [11, 99, 15], [11, 99, 16], [11, 99, 17], [11, 99, 18], [11, 99, 19], [11, 99, 20], [11, 99, 21], [11, 99, 22], [11, 99, 23], [11, 99, 24], [11, 99, 1000], [11, 99, 1001]],
    mixed: [[24, 99, 12], [24, 99, 0, 12, 1], [24, 99, 0, 12, 2], [24, 99, 0, 12, 3], [24, 99, 0, 12, 4], [24, 99, 0, 12, 6], [24, 99, 0, 12, 7], [24, 99, 0, 12, 8], [24, 99, 0, 12, 9], [24, 99, 0, 12, 10], [24, 99, 0], [24, 99, 0, 12, 13], [24, 99, 0, 12, 14], [24, 99, 0, 12, 15], [24, 99, 0, 12, 16], [24, 99, 0, 12, 17], [24, 99, 0, 12, 18], [24, 99, 0, 12, 19], [24, 99, 0, 12, 20], [24, 99, 0, 12, 21], [24, 99, 0, 12, 22], [24, 99, 0, 12, 23], [99, 0, 12], [24, 99, 0, 12, 1000], [24, 99, 0, 12, 1001]],
}

// The pressed buttons (by flag) for each stored list.
const PRESSED_GOLDEN: Record<string, number[]> = {
    empty: [],
    dupes: [3],
    unknown: [],
    mixed: [0, 12, 24],
}

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []

function seedDb(enabled: boolean, stored: number[]): void {
    DBState.db = {
        useLegacyGUI: true,
        aiModel: 'stub',
        subModel: 'stub',
        reverseProxyOobaMode: false,
        useInstructPrompt: false,
        instructChatTemplate: '',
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
        moduleIntergration: '',
        textgenWebUIStreamURL: '',
        textgenWebUIBlockingURL: '',
        ooba: { formating: {} },
        NAIsettings: {},
        NAIadventure: false,
        NAIappendName: false,
        bias: [],
        additionalParams: [],
        enableCustomFlags: enabled,
        customFlags: [...stored],
        modelTools: [],
        localStopStrings: [],
        ollamaRequestFormat: 0,
        ainconfig: {},
        reverseProxyOobaArgs: {},
        google: {},
    } as unknown as Database
}

async function unmountAll(): Promise<void> {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
}

async function settle(): Promise<void> {
    flushSync()
    await new Promise((resolve) => setTimeout(resolve, 10))
    flushSync()
}

// Mounts the page and clicks the Custom Flags accordion open; returns the accordion's container.
async function mountOpen(enabled: boolean, stored: number[]): Promise<HTMLElement> {
    seedDb(enabled, stored)
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(BotSettings, { target, props: {} }) as unknown as Record<string, unknown>
    mounted.push({ app, target })
    await settle()
    const header = Array.from(target.querySelectorAll<HTMLButtonElement>('button'))
        .find((button) => button.textContent?.trim() === language.customFlags)
    if (header === undefined) throw new Error('Custom Flags accordion header not found')
    header.click()
    await settle()
    const container = header.parentElement
    if (container === null) throw new Error('Custom Flags accordion has no container')
    return container
}

// The flag buttons are the `button` elements after the header, in render order.
function flagButtons(container: HTMLElement): HTMLButtonElement[] {
    return Array.from(container.querySelectorAll<HTMLButtonElement>('button')).slice(1)
}

afterEach(unmountAll)

describe('the classic Custom Flags accordion renders as it did before it moved into customFlagBlocks', () => {
    test('the 24 buttons show the raw flag name in render order', async () => {
        const container = await mountOpen(true, [])
        const observed = flagButtons(container).map((button) => button.textContent?.trim())
        expect(observed).toEqual(BUTTONS.map(([name]) => name))
    })

    test.each(Object.keys(STORED))('pressed state for the stored list %s', async (key) => {
        const container = await mountOpen(true, STORED[key])
        const buttons = flagButtons(container)
        expect(buttons).toHaveLength(BUTTONS.length)
        const pressed: number[] = []
        buttons.forEach((button, index) => {
            const included = button.classList.contains('bg-darkbutton')
            const outlined = button.classList.contains('bg-transparent')
            expect(included !== outlined, BUTTONS[index][0]).toBe(true)
            if (included) pressed.push(BUTTONS[index][1])
        })
        expect(pressed).toEqual(PRESSED_GOLDEN[key])
    })

    test('no button shows while enableCustomFlags is false, and the stored list stays', async () => {
        const container = await mountOpen(false, [3, 3, 5])
        expect(flagButtons(container)).toHaveLength(0)
        expect(DBState.db.customFlags).toEqual([3, 3, 5])
    })

    test('the check is bound to db.enableCustomFlags', async () => {
        const container = await mountOpen(false, [3])
        const input = container.querySelector<HTMLInputElement>('input[type="checkbox"]')
        expect(input).not.toBeNull()
        expect(input?.checked).toBe(false)
        input?.click()
        await settle()
        expect(DBState.db.enableCustomFlags).toBe(true)
        expect(flagButtons(container)).toHaveLength(BUTTONS.length)
        input?.click()
        await settle()
        expect(DBState.db.enableCustomFlags).toBe(false)
        expect(flagButtons(container)).toHaveLength(0)
        expect(DBState.db.customFlags).toEqual([3])
    })

    test.each(Object.keys(STORED))('click result per button for the stored list %s', async (key) => {
        const container = await mountOpen(true, STORED[key])
        const results: number[][] = []
        for (let index = 0; index < BUTTONS.length; index++) {
            DBState.db.customFlags = [...STORED[key]] as never
            await settle()
            flagButtons(container)[index].click()
            await settle()
            results.push([...DBState.db.customFlags])
        }
        expect(results).toEqual(CLICK_GOLDEN[key])
    })
})
