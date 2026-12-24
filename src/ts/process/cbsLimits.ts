/**
 * The size, in characters, past which the fork stops CBS from growing a text further. The passes of one regex-script call
 * may add this many in total, except a first parse outside the prompt, which stands at any size; `refusesCbsResult`
 * applies it to the length of one result. Upstream has neither limit.
 */
export const CBS_TEXT_LIMIT = 8 * 1024 * 1024

/** Whether `text` is exactly what the CBS engine returns in place of a whole text when it hits its own limit. */
export function isCbsEngineError(text: string): boolean {
    return text === 'ERROR: Allocation limit reached' || text === 'ERROR: Call stack limit reached'
}

/**
 * Whether a stored message or a prompt text keeps `text` instead of `parsed`: the engine reported a limit, or the text
 * would grow past the size limit while it still holds tags and so grow again at the next parse. A large result without
 * tags is not refused.
 */
export function refusesCbsResult(text: string, parsed: string): boolean {
    return isCbsEngineError(parsed)
        || (parsed.length > CBS_TEXT_LIMIT && parsed.length > text.length && parsed.includes('{{'))
}

/** `parsed`, or `text` when the result is refused. */
export function keepOnCbsError(text: string, parsed: string): string {
    return refusesCbsResult(text, parsed) ? text : parsed
}
