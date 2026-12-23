import type { FetchLogField } from "./requestLogRedact"

/** The part of a request-log row this module writes. */
export interface FetchLogResponseEntry {
    response: string
    success: boolean
    status?: number
}

export interface FetchLogResponseOptions {
    /** Most UTF-8 bytes of the redacted text kept in the row. */
    maxBytes?: number
    /** Extra raw bytes read past `maxBytes` so a secret straddling the cut is redacted whole before the cut. */
    marginBytes?: number
}

export const FETCH_LOG_MAX_BYTES = 2 * 1024 * 1024
export const FETCH_LOG_MARGIN_BYTES = 64 * 1024

const BINARY_CONTENT_TYPE = /^(?:image|audio|video)\/|^application\/(?:octet-stream|pdf|zip|x-protobuf)$/i
const NO_BODY_STATUS = new Set([204, 205, 304])

function isBinaryContentType(res: Response): boolean {
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim()
    return BINARY_CONTENT_TYPE.test(type)
}

/** Cuts text to at most `maxBytes` UTF-8 bytes without splitting a character. */
function cutToBytes(text: string, maxBytes: number): string {
    const bytes = new TextEncoder().encode(text)
    if (bytes.length <= maxBytes) {
        return text
    }
    let end = maxBytes
    while (end > 0 && (bytes[end] & 0xC0) === 0x80) {
        end--
    }
    return new TextDecoder().decode(bytes.subarray(0, end))
}

/**
 * Records the response of one log row and returns the response the caller reads.
 *
 * With a body, the returned response is a pull-driven copy: the source is read only at the caller's pace, and the row is
 * written once, when the body ends, errors or is cancelled (a cancel is passed on to the source). The captured text is
 * redacted first and only then cut to `maxBytes`, with the marker appended after redaction. A body without content, or a
 * binary content type, is not wrapped and the response is returned as it came.
 */
export function attachFetchLogResponse(
    entry: FetchLogResponseEntry,
    res: Response,
    redact: (field: FetchLogField, text: string) => string,
    opts: FetchLogResponseOptions = {},
): Response {
    const maxBytes = opts.maxBytes ?? FETCH_LOG_MAX_BYTES
    const captureLimit = maxBytes + (opts.marginBytes ?? FETCH_LOG_MARGIN_BYTES)
    entry.status = res.status
    entry.success = res.ok
    if (res.body === null || NO_BODY_STATUS.has(res.status)) {
        entry.response = ''
        return res
    }
    if (isBinaryContentType(res)) {
        entry.response = '[Binary Response]'
        return res
    }
    // A status outside 200-599 makes `new Response` throw, and a locked body cannot be read: both go back as they came.
    if (res.status < 200 || res.status > 599 || res.body.locked) {
        return res
    }

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let decoded = ''
    let captured = 0
    let seen = 0
    let finished = false

    const finish = () => {
        if (finished) {
            return
        }
        finished = true
        const redacted = redact('response', decoded + decoder.decode())
        entry.response = seen > maxBytes
            ? `${cutToBytes(redacted, maxBytes)}\n\n...[truncated after ${maxBytes} bytes]`
            : redacted
    }

    const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
            let result: ReadableStreamReadResult<Uint8Array>
            try {
                result = await reader.read()
            } catch (error) {
                finish()
                controller.error(error)
                return
            }
            if (result.done) {
                finish()
                controller.close()
                return
            }
            const chunk = result.value
            seen += chunk.byteLength
            if (captured < captureLimit) {
                const part = chunk.subarray(0, Math.min(chunk.byteLength, captureLimit - captured))
                captured += part.byteLength
                decoded += decoder.decode(part, { stream: true })
            }
            controller.enqueue(chunk)
        },
        cancel(reason) {
            finish()
            return reader.cancel(reason)
        },
    }, { highWaterMark: 0 })

    return new Response(stream, { status: res.status, statusText: res.statusText, headers: res.headers })
}
