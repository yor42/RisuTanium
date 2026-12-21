import type { StreamResponseChunk } from './request'

/** The key an OpenAI-compatible stream chunk carries the last finish reason under, beside its numeric generation keys. */
export const FINISH_REASON_KEY = '__finish_reason'

/** True when the provider cut the generation off at the token limit instead of finishing it. */
export function isTruncatedFinishReason(reason?: string): boolean {
    return reason === 'length' || reason === 'max_tokens' || reason === 'MAX_TOKENS'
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

/** The finish reason a stream chunk carries, if any. */
export function stopReasonOf(chunk: StreamResponseChunk): string | undefined {
    const reason = chunk[FINISH_REASON_KEY]
    return typeof reason === 'string' && reason !== '' ? reason : undefined
}
