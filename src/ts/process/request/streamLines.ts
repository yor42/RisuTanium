/**
 * Line ends of a stream read: CRLF, LF and a bare CR. A CR that is the last unit of a buffer may be the first half of a
 * CRLF, so it is not a line end until a later read shows what follows it; at flush (`final`) nothing follows, and it is one.
 * CR and LF never occur inside a multi-byte UTF-8 sequence, so a search over bytes never cuts a character.
 */
const CR = 0x0D
const LF = 0x0A

/** Splits text on every line end, CRLF first so that it counts once. No element is dropped. */
export const LINE_END = /\r\n|\r|\n/

/** Where the last line end of a buffer lies. */
export interface LastLineEnd {
    /** The index just after the last line end: the carry starts here. */
    end: number
    /** The index where that last line end begins (the CR of a final CRLF, otherwise the terminator itself). */
    termStart: number
}

/**
 * The last line end of `buffer`, or null when it has none. The complete lines are `[0, termStart)`, split with
 * `LINE_END`; a `termStart` of 0 leaves one blank line.
 */
export function lastLineEnd(buffer: Uint8Array | string, final = false): LastLineEnd | null {
    const length = buffer.length
    for (let i = length - 1; i >= 0; i--) {
        const unit = typeof buffer === 'string' ? buffer.charCodeAt(i) : buffer[i]
        if (unit === LF) {
            const before = i > 0 ? (typeof buffer === 'string' ? buffer.charCodeAt(i - 1) : buffer[i - 1]) : -1
            return { end: i + 1, termStart: before === CR ? i - 1 : i }
        }
        if (unit === CR && (final || i < length - 1)) {
            return { end: i + 1, termStart: i }
        }
    }
    return null
}
