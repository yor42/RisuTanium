import { LLMFormat, LLMProvider } from '../../model/types'
import type { ToolLoopFolder, ToolLoopGrants, ToolLoopState } from '../request/toolLoop'
import { advertisedFor, type AdvertisedTool } from './advertisedFor'
import { isDeepSeekOwnService } from './typedThoughts'

/**
 * What a Utility or Hybrid request is built from: `advertisedFor`'s input (the caller decides `pure`), and an optional
 * streaming rule that replaces `streamingPolicy`.
 */
export type TurnScopeInput = Parameters<typeof advertisedFor>[0] & {
    streamingPolicy?: (tools: readonly AdvertisedTool[]) => boolean
}

/** The tools a request offers, the set the gate holds its calls to, the run's folder and whether the request streams. */
export type TurnScope = {
    readonly tools: AdvertisedTool[]
    readonly advertised: ReadonlySet<string>
    readonly folder: ToolLoopFolder | null
    readonly grants: ToolLoopGrants | null
    readonly useStreaming: boolean
    /** Whether the request is read-only: its loop refuses every tool outside the side-effect-free set. */
    readonly readOnly: boolean
    /** Whether the request is a sub-task: its loop refuses every tool outside the side-effect-free set and the folder tools. */
    readonly helper: boolean
}

/** The default streaming rule: a request streams only when it offers no tool. A caller replaces it through `streamingPolicy`. */
export function streamingPolicy(tools: readonly AdvertisedTool[]): boolean {
    return tools.length === 0
}

/** The routes whose streamed reply runs tools: the tool loop of each listed one is known to work while it streams. */
const STREAMS_WITH_TOOLS: ReadonlyArray<{ provider: LLMProvider, format: LLMFormat }> = [
    { provider: LLMProvider.OpenAI, format: LLMFormat.OpenAICompatible },
    // Anthropic's own service only: Bedrock and the legacy format differ in provider or format.
    { provider: LLMProvider.Anthropic, format: LLMFormat.Anthropic },
    // Google's own service and Vertex's own.
    { provider: LLMProvider.GoogleCloud, format: LLMFormat.GoogleCloud },
    { provider: LLMProvider.VertexAI, format: LLMFormat.VertexAIGemini },
]

export interface ToolStreamRoute {
    /** The preset's connection pin; null when it has none. */
    pin: object | null
    /** The model entry the request resolves to. */
    model: { id?: string, provider?: LLMProvider, format?: LLMFormat, endpoint?: string }
    /** The format a Custom API request of this preset is sent in; read for that model alone. */
    proxyFormat?: number
    /** The "Simplified tool usage" setting: with it on, text written before a tool call is taken back. */
    simplifiedToolUse?: boolean
}

/**
 * Whether a reply that offers tools may stream. The Custom API and custom models stream in OpenAI format, pinned or not,
 * as do OpenRouter, NanoGPT and DeepSeek's own service. Any other pin or own endpoint means another server, whose loop is unknown.
 */
export function streamsWithTools({ pin, model, proxyFormat, simplifiedToolUse }: ToolStreamRoute): boolean {
    if (simplifiedToolUse === true) {
        return false
    }
    if (model.id === 'reverse_proxy') {
        return proxyFormat === LLMFormat.OpenAICompatible
    }
    if (model.id?.startsWith('xcustom:::')) {
        return model.format === LLMFormat.OpenAICompatible
    }
    if (pin !== null) {
        return false
    }
    if (model.id === 'openrouter') {
        return model.format === LLMFormat.OpenAICompatible
    }
    if (model.id === 'nanogpt') {
        return model.format === LLMFormat.NanoGPT
    }
    if (isDeepSeekOwnService(model)) {
        return true
    }
    if (model.endpoint !== undefined) {
        return false
    }
    return STREAMS_WITH_TOOLS.some((route) => route.provider === model.provider && route.format === model.format)
}

/**
 * The scope of one Utility or Hybrid request. `tools` and `advertised` are exactly `advertisedFor`'s, so `advertised`
 * holds the keys of `tools` and nothing else. `folder` is the caller's folder as given, whether or not it earned folder
 * tools; `applyTurnScope` puts it on the loop. `grants` is the run's assistant folder grants as the owner opened them; a
 * read-only request never takes them.
 */
export function buildTurnScope(input: TurnScopeInput): TurnScope {
    const { tools, advertised } = advertisedFor(input)
    return { tools, advertised, folder: input.folder ?? null, grants: input.readOnly === true ? null : input.grants ?? null, useStreaming: (input.streamingPolicy ?? streamingPolicy)(tools), readOnly: input.readOnly === true, helper: input.helper !== undefined }
}

/**
 * The only writer of a Utility or Hybrid loop's `advertised` set and folder (MC-9281). It is synchronous and the owner
 * calls it in the same step as `buildTurnScope`, so no tool call sees the folder without the set that holds its tools,
 * and no workspace text read later can change what the run may call. A null folder leaves the loop's folder as it was.
 * Grants, when a turn takes them, are set here and nowhere else.
 */
export function applyTurnScope(toolLoop: ToolLoopState, scope: TurnScope): void {
    toolLoop.advertised = scope.advertised
    if (scope.readOnly) {
        toolLoop.readOnly = true
    }
    if (scope.helper) {
        toolLoop.helper = true
    }
    if (scope.folder !== null) {
        toolLoop.folder = scope.folder
    }
    if (scope.grants !== null) {
        toolLoop.grants = scope.grants
    }
}
