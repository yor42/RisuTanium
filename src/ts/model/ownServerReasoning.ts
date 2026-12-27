import type { LLMParameter } from '../process/request/shared'
import { LLMFormat } from './types'

/**
 * The reasoning settings a user can tick for a server of their own (the Custom API or a custom model). The app cannot know
 * what such a server understands, so nothing is sent until it is ticked.
 */
export const OWN_SERVER_REASONING = ['reasoning_effort', 'reasoning_effort_none', 'reasoning_effort_xhigh', 'reasoning_effort_max', 'verbosity'] as const satisfies readonly LLMParameter[]

export type OwnServerReasoning = typeof OWN_SERVER_REASONING[number]

/** The formats that have a place for these settings; in any other format they would be unknown fields. */
export function formatTakesOwnReasoning(format: LLMFormat): boolean {
    return format === LLMFormat.OpenAICompatible || format === LLMFormat.OpenAIResponseAPI
}

/** The ticked settings of a stored value of any shape. The effort levels count only together with the effort itself. */
export function ownServerReasoning(stored: unknown): OwnServerReasoning[] {
    if (!Array.isArray(stored)) {
        return []
    }
    const ticked = OWN_SERVER_REASONING.filter((parameter) => stored.includes(parameter))
    return ticked.includes('reasoning_effort') ? ticked : ticked.filter((parameter) => parameter === 'verbosity')
}

/** The parameters of a request in `format`: the ticked settings where the format takes them, none of them elsewhere. */
export function withOwnReasoning(parameters: readonly LLMParameter[], format: LLMFormat, stored: unknown): LLMParameter[] {
    const others = parameters.filter((parameter) => !(OWN_SERVER_REASONING as readonly LLMParameter[]).includes(parameter))
    return formatTakesOwnReasoning(format) ? [...others, ...ownServerReasoning(stored)] : others
}
