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
