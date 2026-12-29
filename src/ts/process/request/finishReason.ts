import type { MessageGenerationInfo } from '../../storage/database.svelte'
import type { StreamResponseChunk } from './request'

/** The key an OpenAI-compatible stream chunk carries the last finish reason under, beside its numeric generation keys. */
export const FINISH_REASON_KEY = '__finish_reason'

/** The key a stream chunk carries while a tool round is running and the text after it has not come yet. */
export const TOOL_ROUND_KEY = '__tool_round'

/** True when the provider cut the generation off at the token limit instead of finishing it. */
export function isTruncatedFinishReason(reason?: string): boolean {
    return reason === 'length' || reason === 'max_tokens' || reason === 'MAX_TOKENS' || reason === 'max_output_tokens' || reason === 'model_context_window_exceeded'
}

/** The stop reasons of a reply the provider ended before it was finished. A reply cut at the length limit is not one. */
const UNFINISHED_STOP_REASONS: ReadonlySet<string> = new Set(['pause_turn', 'server_timeout', 'tool_use', 'tool_calls', 'function_call', 'TOO_MANY_TOOL_CALLS'])

/** True when the provider ended the reply before it was finished, while it waited for a further request. */
export function isUnfinishedStopReason(reason?: string): boolean {
    return reason !== undefined && UNFINISHED_STOP_REASONS.has(reason)
}

/**
 * The generation texts of a stream chunk, in enumeration order: exactly the numeric keys. Every other key (the finish
 * reason, tool calls) is metadata and never a reroll candidate.
 */
export function streamCandidates(chunk: StreamResponseChunk): string[] {
    const out: string[] = []
    for (const key of Object.keys(chunk)) {
        if (/^\d+$/.test(key)) {
            out.push(chunk[key])
        }
    }
    return out
}

/** A provider stop reason as a value: a non-empty string, otherwise undefined. */
export function finishReasonOf(value: unknown): string | undefined {
    return typeof value === 'string' && value !== '' ? value : undefined
}

/**
 * The generation info with the provider's stop reason recorded. It returns a new object and never mutates `info`, which a
 * recovery blob shares; with no reason it returns `info` itself, so a reply without a reason stores neither field.
 */
export function withStopReason(info: MessageGenerationInfo, reason?: string): MessageGenerationInfo {
    if(reason === undefined){
        return info
    }
    return { ...info, stopReason: reason, truncated: isTruncatedFinishReason(reason) }
}

/** The finish reason a stream chunk carries, if any. */
export function stopReasonOf(chunk: StreamResponseChunk): string | undefined {
    const reason = chunk[FINISH_REASON_KEY]
    return typeof reason === 'string' && reason !== '' ? reason : undefined
}
