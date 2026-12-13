// @vitest-environment happy-dom

/**
 * The NovelAI parameter block, the NovelList parameter block and the two NovelAI flag checks of the classic
 * `BotSettings.svelte` page: the controls they mount in order (sliders with their id suffix, range, step, decimals and
 * margin, the two text inputs with their placeholder, the flag checks with their literal name), the value each control is
 * bound to, and the label spans in front of them, over the NovelAI and NovelList model matrix. Compatibility guard: it
 * passes before and after the blocks are rendered from `novelBlocks.ts`, because the golden was recorded on the page as it
 * was before the move; it fails if the move changes an id, a label text, a range, a binding, the order or the condition
 * that shows a block.
 *
 * MOCKED: the same modules as the Ooba parameter guard; `getModelInfo` answers from the NovelAI and NovelList rows of the
 * model list; `SliderInput`, `TextInput` and `CheckInput` record their props, and every stored key of the fixture holds its
 * own sentinel so a control bound to the wrong key shows up in the record.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import { NOVEL_GOLDEN, NOVEL_MATRIX, type MatrixRow, type NovelObservation } from './providerMatrix.test-helpers'

const h = vi.hoisted(() => ({
    controls: [] as string[],
}))

// The checks of the NovelAI flag block by their visible name; every other check on the page is not part of this guard.
const FLAG_NAMES = vi.hoisted(() => new Set(['Run as Text Adventure', 'Append Name on NAI']))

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

// The provider and format of the four NovelAI and NovelList models as the model list declares them; every other model is
// outside both blocks.
vi.mock(import('src/ts/model/modellist'), async () => {
    const types = await vi.importActual<typeof import('src/ts/model/types')>('src/ts/model/types')
    const byId: Record<string, { provider: number, format: number }> = {
        novelai: { provider: types.LLMProvider.NovelAI, format: types.LLMFormat.NovelAI },
        novelai_kayra: { provider: types.LLMProvider.NovelAI, format: types.LLMFormat.NovelAI },
        novellist: { provider: types.LLMProvider.NovelList, format: types.LLMFormat.NovelList },
        novellist_damsel: { provider: types.LLMProvider.NovelList, format: types.LLMFormat.NovelList },
    }
    return {
        getModelInfo: vi.fn((id: string) => ({ name: 'stub', flags: [], provider: -1, format: -1, ...byId[id] })),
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
vi.mock('src/lib/UI/Accordion.svelte', () => ({ default: () => {} }))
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
vi.mock('src/lib/UI/GUI/SliderInput.svelte', () => ({
    default: (_anchor: unknown, props: { labelId?: string, min?: number, max?: number, step?: number, fixed?: number, marginBottom?: boolean, value?: number }) => {
        const suffix = /-((?:nai|ain)[A-Z][A-Za-z]*)$/.exec(props.labelId ?? '')?.[1]
        if (suffix === undefined) return
        h.controls.push(`slider ${suffix} min=${props.min} max=${props.max} step=${props.step} fixed=${props.fixed} marginBottom=${props.marginBottom} value=${props.value}`)
    },
}))
vi.mock('src/lib/UI/GUI/TextInput.svelte', () => ({
    default: (_anchor: unknown, props: { labelId?: string, placeholder?: string, value?: string }) => {
        const suffix = /-(f13|f14)$/.exec(props.labelId ?? '')?.[1]
        if (suffix === undefined) return
        h.controls.push(`text ${suffix} placeholder=${JSON.stringify(props.placeholder)} value=${JSON.stringify(props.value)}`)
    },
}))
vi.mock('src/lib/UI/GUI/CheckInput.svelte', () => ({
    default: (_anchor: unknown, props: { name?: string, check?: boolean }) => {
        if (props.name === undefined || !FLAG_NAMES.has(props.name)) return
        h.controls.push(`flag name=${JSON.stringify(props.name)} check=${props.check}`)
    },
}))

import { language, switchLanguage } from 'src/lang'
import { DBState } from 'src/ts/stores.svelte'
import BotSettings from './BotSettings.svelte'

// A sentinel per stored key: the control mounted for a key shows the sentinel of that key, never another one.
const NAI_KEYS = ['topP', 'topK', 'topA', 'tailFreeSampling', 'typicalp', 'repetitionPenalty', 'repetitionPenaltyRange', 'repetitionPenaltySlope', 'frequencyPenalty', 'presencePenalty', 'mirostat_lr', 'mirostat_tau', 'cfg_scale'] as const
const AIN_KEYS = ['top_p', 'rep_pen', 'rep_pen_range', 'rep_pen_slope', 'top_k', 'top_a', 'typical_p'] as const

function sentinelNai(): Record<string, string | number> {
    const sentinels: Record<string, string | number> = { starter: 'starter-sentinel', seperator: 'seperator-sentinel' }
    NAI_KEYS.forEach((key, index) => { sentinels[key] = 1100 + index })
    return sentinels
}

function sentinelAin(): Record<string, number> {
    const sentinels: Record<string, number> = {}
    AIN_KEYS.forEach((key, index) => { sentinels[key] = 2200 + index })
    return sentinels
}

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []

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
        NAIsettings: sentinelNai(),
        NAIadventure: true,
        NAIappendName: false,
        bias: [],
        additionalParams: [],
        customFlags: [],
        modelTools: [],
        localStopStrings: [],
        ollamaRequestFormat: 0,
        ainconfig: sentinelAin(),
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

async function observe(matrixRow: MatrixRow): Promise<NovelObservation> {
    h.controls = []
    seedDb(matrixRow)
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(BotSettings, { target, props: {} }) as unknown as Record<string, unknown>
    mounted.push({ app, target })
    flushSync()
    await new Promise((resolve) => setTimeout(resolve, 10))
    flushSync()
    const labels = Array.from(target.querySelectorAll<HTMLElement>('span.text-textcolor'))
        .flatMap((span) => {
            const suffix = /-((?:nai|ain)[A-Z][A-Za-z]*|f13|f14)$/.exec(span.id)?.[1]
            return suffix === undefined ? [] : [`${suffix}=${span.textContent}${span.closest('div.bg-darkbg') ? ' in bg-darkbg' : ''}`]
        })
    const controls = h.controls.filter((c) => !c.startsWith('flag '))
    const flags = h.controls.filter((c) => c.startsWith('flag '))
    await unmountAll()
    return { controls, labels, flags }
}

beforeEach(() => {
    seedDb(NOVEL_MATRIX[0])
})

afterEach(unmountAll)

describe('the classic page renders the NovelAI, NovelList and flag blocks as it did before they moved into novelBlocks', () => {
    test('the flag names the guard records are the page texts', () => {
        expect([...FLAG_NAMES]).toEqual([language.textAdventureNAI, language.appendNameNAI])
        expect(language.settingsPage.starter).toBe('Starter')
        expect(language.settingsPage.seperator).toBe('Separator')
    })

    test('NovelList labels use the active language without changing slider bindings', async () => {
        const row = NOVEL_MATRIX.find((entry) => entry.name === 'novellist')
        if (!row) throw new Error('Missing NovelList fixture')
        try {
            await switchLanguage('ko')
            const { controls, labels } = await observe(row)
            expect(labels).toContain('ainRepPen=반복 페널티')
            expect(labels).toContain('ainRepPenRange=반복 페널티 범위')
            expect(labels).toContain('ainRepPenSlope=반복 페널티 기울기')
            expect(controls).toEqual(NOVEL_GOLDEN.novellist.controls)
        } finally {
            await switchLanguage('en')
        }
    })

    test('golden over the NovelAI and NovelList matrix', async () => {
        const recorded: Record<string, NovelObservation> = {}
        for (const matrixRow of NOVEL_MATRIX) {
            recorded[matrixRow.name] = await observe(matrixRow)
        }
        if (Object.keys(NOVEL_GOLDEN).length === 0) {
            console.log('NOVEL_PARAMS_GOLDEN_RECORDING ' + JSON.stringify(recorded))
        }
        expect(Object.keys(NOVEL_GOLDEN).length).toBeGreaterThan(0)
        expect(recorded).toEqual(NOVEL_GOLDEN)
    })

    test('the golden records the full NovelAI and NovelList blocks and the flags where the classic page shows them', () => {
        const naiRows = ['novelai', 'novelai_kayra']
        const ainRows = ['novellist', 'novellist_damsel']
        for (const name of naiRows) {
            expect(NOVEL_GOLDEN[name].controls.filter((c) => c.startsWith('slider nai')), name).toHaveLength(13)
            expect(NOVEL_GOLDEN[name].controls.filter((c) => c.startsWith('text ')), name).toHaveLength(2)
        }
        for (const name of ainRows) {
            expect(NOVEL_GOLDEN[name].controls.filter((c) => c.startsWith('slider ain')), name).toHaveLength(7)
        }
        const withFlags = Object.entries(NOVEL_GOLDEN).filter(([, observed]) => observed.flags.length > 0).map(([name]) => name)
        expect(withFlags).toEqual(['novelai', 'novelai_kayra', 'sub-novelai', 'novellist-sub-novelai', 'textgen_webui-sub-novelai'])
    })
})
