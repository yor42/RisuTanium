// @vitest-environment happy-dom

/**
 * The Ooba parameter block of the classic `BotSettings.svelte` page: the controls it mounts in order (sliders with their
 * id suffix, range and step, checks with their literal name, the stop words check, the chat format block), and the label
 * spans in front of the sliders, over the Ooba model matrix. Compatibility guard: it passes before and after the block
 * is rendered from `oobaBlocks.ts`, because the golden was recorded on the page as it was before the move; it fails if the
 * move changes an id, a label text, a check name, a range or the order.
 *
 * MOCKED: the same modules as the OpenRouter placement test; `SliderInput` and `CheckInput` record their props, the chat
 * format block and the Ooba args block record their mounts.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    controls: [] as string[],
}))

// The checks of the Ooba parameter block by their visible name; every other check on the page is not part of this guard.
const OOBA_CHECK_NAMES = vi.hoisted(() => new Set(['Do Sample', 'Add BOS Token', 'Ban EOS Token', 'Skip Special Tokens', 'Custom stop words', 'Use Name Prefix']))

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
vi.mock('./OobaSettings.svelte', () => ({ default: () => { h.controls.push('oobaArgsBlock') } }))
vi.mock('./OpenrouterSettings.svelte', () => ({ default: () => {} }))
vi.mock('./ChatFormatSettings.svelte', () => ({ default: () => { h.controls.push('chatFormat') } }))
vi.mock('./PromptSettings.svelte', () => ({ default: () => {} }))
vi.mock('./SeparateParametersSection.svelte', () => ({ default: () => {} }))
vi.mock('./Model/AuxModelSelectors.svelte', () => ({ default: () => {} }))
vi.mock('./Model/ModelDataRefresh.svelte', () => ({ default: () => {} }))
vi.mock('src/lib/UI/GUI/SliderInput.svelte', () => ({
    default: (_anchor: unknown, props: { labelId?: string, min?: number, max?: number, step?: number, fixed?: number, marginBottom?: boolean }) => {
        const suffix = /(ooba[A-Za-z]+)$/.exec(props.labelId ?? '')?.[1]
        if (suffix === undefined) return
        h.controls.push(`slider ${suffix} min=${props.min} max=${props.max} step=${props.step} fixed=${props.fixed} marginBottom=${props.marginBottom}`)
    },
}))
vi.mock('src/lib/UI/GUI/CheckInput.svelte', () => ({
    default: (_anchor: unknown, props: { name?: string }) => {
        if (props.name === undefined || !OOBA_CHECK_NAMES.has(props.name)) return
        h.controls.push(`check name=${JSON.stringify(props.name)}`)
    },
}))

import { language } from 'src/lang'
import { DBState } from 'src/ts/stores.svelte'
import BotSettings from './BotSettings.svelte'

interface Row { name: string, aiModel: string, subModel: string, reverseProxyOobaMode: boolean, useInstructPrompt: boolean, instructChatTemplate: string }
interface Observation { controls: string[], labels: string[] }

function row(name: string, aiModel: string, extra: Partial<Row> = {}): Row {
    return { name, aiModel, subModel: 'gpt4o', reverseProxyOobaMode: false, useInstructPrompt: false, instructChatTemplate: 'chatml', ...extra }
}

const MATRIX: readonly Row[] = [
    row('gpt4o', 'gpt4o'),
    row('textgen_webui', 'textgen_webui'),
    row('textgen_webui-jinja', 'textgen_webui', { instructChatTemplate: 'jinja' }),
    row('mancer', 'mancer'),
    row('local', 'local_x'),
    row('hf', 'hf:::x'),
    row('ooba', 'ooba'),
    row('reverse_proxy', 'reverse_proxy'),
    row('reverse_proxy-ooba-mode', 'reverse_proxy', { reverseProxyOobaMode: true }),
    row('sub-textgen_webui', 'gpt4o', { subModel: 'textgen_webui' }),
]

// Recorded by running the classic page on the unmodified base: the five params models render the identical block; `ooba`
// and the reverse proxy with the Ooba switch mount the args block only; every other model renders neither.
const PARAMS_BLOCK: Observation = {
    controls: [
        'slider oobaRepetitionPenalty min=1 max=1.5 step=0.01 fixed=2 marginBottom=true',
        'slider oobaLengthPenalty min=-5 max=5 step=0.05 fixed=2 marginBottom=true',
        'slider oobaTopK min=0 max=100 step=1 fixed=undefined marginBottom=true',
        'slider oobaTopP min=0 max=1 step=0.01 fixed=2 marginBottom=true',
        'slider oobaTypicalP min=0 max=1 step=0.01 fixed=2 marginBottom=true',
        'slider oobaTopA min=0 max=1 step=0.01 fixed=2 marginBottom=true',
        'slider oobaNoRepeatNgram min=0 max=20 step=1 fixed=undefined marginBottom=true',
        'check name="Do Sample"',
        'check name="Add BOS Token"',
        'check name="Ban EOS Token"',
        'check name="Skip Special Tokens"',
        'check name="Custom stop words"',
        'chatFormat',
        'check name="Use Name Prefix"',
    ],
    labels: [
        'oobaRepetitionPenalty=Repetition Penalty',
        'oobaLengthPenalty=Length Penalty',
        'oobaTopK=Top K',
        'oobaTopP=Top P',
        'oobaTypicalP=Typical P',
        'oobaTopA=Top A',
        'oobaNoRepeatNgram=No Repeat n-gram Size',
    ],
}
const ARGS_ONLY: Observation = { controls: ['oobaArgsBlock'], labels: [] }
const NOTHING: Observation = { controls: [], labels: [] }
const GOLDEN: Readonly<Record<string, Observation>> = {
    gpt4o: NOTHING,
    textgen_webui: PARAMS_BLOCK,
    'textgen_webui-jinja': PARAMS_BLOCK,
    mancer: PARAMS_BLOCK,
    local: PARAMS_BLOCK,
    hf: PARAMS_BLOCK,
    ooba: ARGS_ONLY,
    reverse_proxy: NOTHING,
    'reverse_proxy-ooba-mode': ARGS_ONLY,
    'sub-textgen_webui': NOTHING,
}

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []

function seedDb(matrixRow: Row): void {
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

async function unmountAll(): Promise<void> {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
}

async function observe(matrixRow: Row): Promise<Observation> {
    h.controls = []
    seedDb(matrixRow)
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(BotSettings, { target, props: {} }) as unknown as Record<string, unknown>
    mounted.push({ app, target })
    flushSync()
    await new Promise((resolve) => setTimeout(resolve, 10))
    flushSync()
    const labels = Array.from(target.querySelectorAll<HTMLElement>('span.text-textcolor[id*="-ooba"]'))
        .map((span) => `${/(ooba[A-Za-z]+)$/.exec(span.id)?.[1]}=${span.textContent}`)
    const result: Observation = { controls: [...h.controls], labels }
    await unmountAll()
    return result
}

beforeEach(() => {
    seedDb(MATRIX[0])
})

afterEach(unmountAll)

describe('the classic page renders the Ooba parameter block as it did before it moved into oobaBlocks', () => {
    test('golden over the Ooba matrix', async () => {
        const recorded: Record<string, Observation> = {}
        for (const matrixRow of MATRIX) {
            recorded[matrixRow.name] = await observe(matrixRow)
        }
        if (Object.keys(GOLDEN).length === 0) {
            console.log('OOBA_PARAMS_GOLDEN_RECORDING ' + JSON.stringify(recorded))
        }
        expect(Object.keys(GOLDEN).length).toBeGreaterThan(0)
        expect(recorded).toEqual(GOLDEN)
    })

    test('the golden is not empty and records every Ooba parameter row for the params models', () => {
        const withBlock = Object.entries(GOLDEN).filter(([, observed]) => observed.labels.length > 0)
        expect(withBlock.length).toBeGreaterThan(0)
        for (const [, observed] of withBlock) {
            expect(observed.controls.filter((c) => c.startsWith('slider '))).toHaveLength(7)
            expect(observed.controls.filter((c) => c.startsWith('check '))).toContain(`check name=${JSON.stringify(language.useNamePrefix)}`)
        }
    })
})
