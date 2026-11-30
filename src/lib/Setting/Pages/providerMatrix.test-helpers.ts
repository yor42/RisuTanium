// The model matrix the classic provider placement and the Studio provider section are compared over. `CLASSIC_GOLDEN`
// is what the classic BotSettings page rendered for each row before the placement predicates were extracted: how often
// it mounted the chat format block directly, whether it mounted the Ooba block (and in instruction mode), whether it
// mounted the OpenRouter block, and whether it showed the reverse-proxy rows.

export interface MatrixRow {
    name: string
    aiModel: string
    subModel: string
    reverseProxyOobaMode: boolean
    useInstructPrompt: boolean
    instructChatTemplate: string
}

export interface ClassicObservation {
    chatFormatMounts: number
    ooba: boolean | null
    openrouter: boolean
    proxyRows: boolean
}

function row(name: string, aiModel: string, extra: Partial<MatrixRow> = {}): MatrixRow {
    return { name, aiModel, subModel: 'gpt4o', reverseProxyOobaMode: false, useInstructPrompt: false, instructChatTemplate: 'chatml', ...extra }
}

export const MATRIX: readonly MatrixRow[] = [
    row('gpt4o', 'gpt4o'),
    row('horde', 'horde:::x'),
    row('kobold', 'kobold'),
    row('kobold-jinja', 'kobold', { instructChatTemplate: 'jinja' }),
    row('textgen_webui', 'textgen_webui'),
    row('mancer', 'mancer'),
    row('local', 'local_x'),
    row('hf', 'hf:::x'),
    row('ooba', 'ooba'),
    row('ooba-jinja', 'ooba', { instructChatTemplate: 'jinja' }),
    row('reverse_proxy', 'reverse_proxy'),
    row('reverse_proxy-ooba-mode', 'reverse_proxy', { reverseProxyOobaMode: true }),
    row('openrouter', 'openrouter/x'),
    row('openrouter-instruct', 'openrouter/x', { useInstructPrompt: true }),
    row('sub-horde', 'gpt4o', { subModel: 'horde:::x' }),
    row('sub-kobold', 'gpt4o', { subModel: 'kobold' }),
    row('sub-ooba', 'gpt4o', { subModel: 'ooba' }),
    row('sub-reverse_proxy', 'gpt4o', { subModel: 'reverse_proxy' }),
]

// The classic page shows the chat format block when it mounts it itself, through the Ooba block in instruction mode, or
// through the OpenRouter block while the preset uses the instruct prompt.
export function classicShowsChatFormat(observed: ClassicObservation, matrixRow: MatrixRow): boolean {
    return observed.chatFormatMounts > 0 || observed.ooba === true || (observed.openrouter && matrixRow.useInstructPrompt)
}

// The option values and texts of the classic reverse-proxy format select, in order.
export const CLASSIC_FORMATS: readonly (readonly [string, string])[] = [
    ['0', 'OpenAI Compatible'],
    ['18', 'OpenAI Response API'],
    ['2', 'Anthropic Claude'],
    ['4', 'Mistral'],
    ['5', 'Google Cloud'],
    ['8', 'Cohere'],
]

// Recorded by running the classic page on the unmodified base (see BotSettings.chatFormatPlacement.svelte.test.ts).
export const CLASSIC_GOLDEN: Readonly<Record<string, ClassicObservation>> = {
    'gpt4o': { chatFormatMounts: 0, ooba: null, openrouter: false, proxyRows: false },
    horde: { chatFormatMounts: 1, ooba: null, openrouter: false, proxyRows: false },
    kobold: { chatFormatMounts: 1, ooba: null, openrouter: false, proxyRows: false },
    'kobold-jinja': { chatFormatMounts: 1, ooba: null, openrouter: false, proxyRows: false },
    textgen_webui: { chatFormatMounts: 1, ooba: null, openrouter: false, proxyRows: false },
    mancer: { chatFormatMounts: 1, ooba: null, openrouter: false, proxyRows: false },
    local: { chatFormatMounts: 1, ooba: null, openrouter: false, proxyRows: false },
    hf: { chatFormatMounts: 1, ooba: null, openrouter: false, proxyRows: false },
    ooba: { chatFormatMounts: 0, ooba: true, openrouter: false, proxyRows: false },
    'ooba-jinja': { chatFormatMounts: 0, ooba: true, openrouter: false, proxyRows: false },
    reverse_proxy: { chatFormatMounts: 0, ooba: null, openrouter: false, proxyRows: true },
    'reverse_proxy-ooba-mode': { chatFormatMounts: 0, ooba: false, openrouter: false, proxyRows: true },
    openrouter: { chatFormatMounts: 0, ooba: null, openrouter: true, proxyRows: false },
    'openrouter-instruct': { chatFormatMounts: 0, ooba: null, openrouter: true, proxyRows: false },
    'sub-horde': { chatFormatMounts: 0, ooba: null, openrouter: false, proxyRows: false },
    'sub-kobold': { chatFormatMounts: 0, ooba: null, openrouter: false, proxyRows: false },
    'sub-ooba': { chatFormatMounts: 0, ooba: null, openrouter: false, proxyRows: false },
    'sub-reverse_proxy': { chatFormatMounts: 0, ooba: null, openrouter: false, proxyRows: true },
}

// The NovelAI and NovelList placement matrix. `NOVEL_GOLDEN` is what the classic BotSettings page rendered for each row
// before the NovelAI, NovelList and flag blocks were extracted: every control of the blocks in mount order with its id
// suffix, range, placeholder and the value it is bound to (the fixture gives each stored key its own sentinel), the label
// spans in front of them, and the two NovelAI flag checks.
export interface NovelObservation {
    controls: readonly string[]
    labels: readonly string[]
    flags: readonly string[]
}

export const NOVEL_MATRIX: readonly MatrixRow[] = [
    row('gpt4o', 'gpt4o'),
    row('novelai', 'novelai'),
    row('novelai_kayra', 'novelai_kayra'),
    row('novellist', 'novellist'),
    row('novellist_damsel', 'novellist_damsel'),
    row('sub-novelai', 'gpt4o', { subModel: 'novelai' }),
    row('sub-novellist', 'gpt4o', { subModel: 'novellist' }),
    row('novellist-sub-novelai', 'novellist', { subModel: 'novelai' }),
    row('textgen_webui-sub-novelai', 'textgen_webui', { subModel: 'novelai' }),
    row('ooba', 'ooba'),
]

// Recorded by running the classic page on the unmodified base (see BotSettings.novelParams.svelte.test.ts).
const NAI_BLOCK: NovelObservation = {
    controls: [
        'text f13 placeholder="⁂" value="starter-sentinel"',
        'text f14 placeholder="\\\\n" value="seperator-sentinel"',
        'slider naiTopP min=0 max=1 step=0.01 fixed=2 marginBottom=true value=1100',
        'slider naiTopK min=0 max=100 step=1 fixed=undefined marginBottom=true value=1101',
        'slider naiTopA min=0 max=1 step=0.01 fixed=2 marginBottom=true value=1102',
        'slider naiTailfree min=0 max=1 step=0.001 fixed=3 marginBottom=true value=1103',
        'slider naiTypicalP min=0 max=1 step=0.01 fixed=2 marginBottom=true value=1104',
        'slider naiRepetitionPenalty min=0 max=3 step=0.01 fixed=2 marginBottom=true value=1105',
        'slider naiRepetitionPenaltyRange min=0 max=8192 step=1 fixed=0 marginBottom=true value=1106',
        'slider naiRepetitionPenaltySlope min=0 max=10 step=0.01 fixed=2 marginBottom=true value=1107',
        'slider naiFrequencyPenalty min=-2 max=2 step=0.01 fixed=2 marginBottom=true value=1108',
        'slider naiPresencePenalty min=-2 max=2 step=0.01 fixed=2 marginBottom=true value=1109',
        'slider naiMirostatLr min=0 max=1 step=0.01 fixed=2 marginBottom=true value=1110',
        'slider naiMirostatTau min=0 max=6 step=0.01 fixed=2 marginBottom=true value=1111',
        'slider naiCfgScale min=1 max=3 step=0.01 fixed=2 marginBottom=true value=1112',
    ],
    labels: [
        'f13=Starter in bg-darkbg',
        'f14=Separator in bg-darkbg',
        'naiTopP=Top P',
        'naiTopK=Top K',
        'naiTopA=Top A',
        'naiTailfree=Tailfree Sampling',
        'naiTypicalP=Typical P',
        'naiRepetitionPenalty=Repetition Penalty',
        'naiRepetitionPenaltyRange=Repetition Penalty Range',
        'naiRepetitionPenaltySlope=Repetition Penalty Slope',
        'naiFrequencyPenalty=Frequency Penalty',
        'naiPresencePenalty=Presence Penalty',
        'naiMirostatLr=Mirostat LR',
        'naiMirostatTau=Mirostat Tau',
        'naiCfgScale=Cfg Scale',
    ],
    flags: [
        'flag name="Run as Text Adventure" check=true',
        'flag name="Append Name on NAI" check=false',
    ],
}

const AIN_CONTROLS: readonly string[] = [
    'slider ainTopP min=0 max=2 step=0.01 fixed=2 marginBottom=true value=2200',
    'slider ainRepPen min=0 max=2 step=0.01 fixed=2 marginBottom=true value=2201',
    'slider ainRepPenRange min=0 max=2048 step=1 fixed=2 marginBottom=true value=2202',
    'slider ainRepPenSlope min=0 max=10 step=0.1 fixed=2 marginBottom=true value=2203',
    'slider ainTopK min=1 max=500 step=1 fixed=2 marginBottom=true value=2204',
    'slider ainTopA min=0 max=1 step=0.01 fixed=2 marginBottom=true value=2205',
    'slider ainTypicalP min=0 max=1 step=0.01 fixed=2 marginBottom=true value=2206',
]
const AIN_LABELS: readonly string[] = [
    'ainTopP=Top P',
    'ainRepPen=Reputation Penalty',
    'ainRepPenRange=Reputation Penalty Range',
    'ainRepPenSlope=Reputation Penalty Slope',
    'ainTopK=Top K',
    'ainTopA=Top A',
    'ainTypicalP=Typical P',
]
const FLAG_CHECKS: readonly string[] = [
    'flag name="Run as Text Adventure" check=true',
    'flag name="Append Name on NAI" check=false',
]
const NOTHING: NovelObservation = { controls: [], labels: [], flags: [] }
const AIN_BLOCK: NovelObservation = { controls: AIN_CONTROLS, labels: AIN_LABELS, flags: [] }

// A NovelAI model mounts the NovelAI block and, with a NovelAI provider on either side, the two flags; a NovelList
// model mounts the NovelList block; the Ooba parameter models take the branch before both blocks.
export const NOVEL_GOLDEN: Readonly<Record<string, NovelObservation>> = {
    gpt4o: NOTHING,
    novelai: NAI_BLOCK,
    novelai_kayra: NAI_BLOCK,
    novellist: AIN_BLOCK,
    novellist_damsel: AIN_BLOCK,
    'sub-novelai': { controls: [], labels: [], flags: FLAG_CHECKS },
    'sub-novellist': NOTHING,
    'novellist-sub-novelai': { controls: AIN_CONTROLS, labels: AIN_LABELS, flags: FLAG_CHECKS },
    'textgen_webui-sub-novelai': { controls: [], labels: [], flags: FLAG_CHECKS },
    ooba: NOTHING,
}

// The OpenRouter placement matrix. `OPENROUTER_GOLDEN` is what the classic BotSettings page and OpenrouterSettings block
// rendered for each row before the OpenRouter predicates were extracted: the request-model grid mounts (the pending grid,
// then the loaded one) with the pinned ids they carried, and whether the OpenRouter block (the provider lists) mounted.
export interface OpenrouterObservation {
    requestModel: readonly string[]
    pinnedIds: readonly string[]
    lists: boolean
}

export const OPENROUTER_MATRIX: readonly MatrixRow[] = [
    row('gpt4o', 'gpt4o'),
    row('main-openrouter', 'openrouter'),
    row('main-openrouter/x', 'openrouter/x'),
    row('main-openrouter-x', 'openrouter-x'),
    row('sub-openrouter', 'gpt4o', { subModel: 'openrouter' }),
    row('sub-openrouter/x', 'gpt4o', { subModel: 'openrouter/x' }),
    row('main-openrouter/x-sub-openrouter', 'openrouter/x', { subModel: 'openrouter' }),
    row('reverse_proxy-sub-openrouter', 'reverse_proxy', { subModel: 'openrouter' }),
    row('reverse_proxy-ooba-mode-sub-openrouter', 'reverse_proxy', { subModel: 'openrouter', reverseProxyOobaMode: true }),
    row('main-openrouter-sub-reverse_proxy', 'openrouter', { subModel: 'reverse_proxy' }),
    row('main-openrouter/x-instruct', 'openrouter/x', { useInstructPrompt: true }),
    row('kobold', 'kobold'),
]

// Recorded by running the classic page on the unmodified base (see BotSettings.openrouterPlacement.svelte.test.ts).
export const OPENROUTER_GOLDEN: Readonly<Record<string, OpenrouterObservation>> = {
    gpt4o: { requestModel: [], pinnedIds: [], lists: false },
    'main-openrouter': { requestModel: ['pending', 'loaded'], pinnedIds: ['risu/free', 'openrouter/auto'], lists: true },
    'main-openrouter/x': { requestModel: [], pinnedIds: [], lists: true },
    'main-openrouter-x': { requestModel: [], pinnedIds: [], lists: true },
    'sub-openrouter': { requestModel: ['pending', 'loaded'], pinnedIds: ['risu/free', 'openrouter/auto'], lists: false },
    'sub-openrouter/x': { requestModel: [], pinnedIds: [], lists: false },
    'main-openrouter/x-sub-openrouter': { requestModel: ['pending', 'loaded'], pinnedIds: ['risu/free', 'openrouter/auto'], lists: true },
    'reverse_proxy-sub-openrouter': { requestModel: ['pending', 'loaded'], pinnedIds: ['risu/free', 'openrouter/auto'], lists: false },
    'reverse_proxy-ooba-mode-sub-openrouter': { requestModel: ['pending', 'loaded'], pinnedIds: ['risu/free', 'openrouter/auto'], lists: false },
    'main-openrouter-sub-reverse_proxy': { requestModel: ['pending', 'loaded'], pinnedIds: ['risu/free', 'openrouter/auto'], lists: true },
    'main-openrouter/x-instruct': { requestModel: [], pinnedIds: [], lists: true },
    kobold: { requestModel: [], pinnedIds: [], lists: false },
}
