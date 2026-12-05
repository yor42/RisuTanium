/**
 * Decoder of the AWS event-stream framing that Bedrock `invoke-with-response-stream` answers with.
 *
 * A frame is: total length (4), headers length (4), CRC32 of those 8 bytes (4), headers, payload, CRC32 of everything
 * before it (4), all big-endian. Each frame is checked against both CRCs; a bad frame throws, because the bytes after it
 * cannot be trusted to start on a frame boundary.
 */

export interface AwsEventStreamMessage {
    /** `:message-type` header: `event` for data, `exception` for an in-band service error. */
    messageType: string
    /** `:event-type` header of an event, or `:exception-type` of an exception. */
    name: string
    payload: Uint8Array
}

const PRELUDE_LENGTH = 12
const TRAILER_LENGTH = 4
/** The service never sends more than this in one frame; a larger length is a corrupt prelude, not a big frame. */
const MAX_FRAME_LENGTH = 16 * 1024 * 1024

let crcTable: Uint32Array | null = null

function crc32(bytes: Uint8Array, start: number, end: number): number {
    if (crcTable === null) {
        crcTable = new Uint32Array(256)
        for (let n = 0; n < 256; n++) {
            let c = n
            for (let k = 0; k < 8; k++) {
                c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1)
            }
            crcTable[n] = c >>> 0
        }
    }
    let crc = 0xFFFFFFFF
    for (let i = start; i < end; i++) {
        crc = crcTable[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8)
    }
    return (crc ^ 0xFFFFFFFF) >>> 0
}

/** Reads the string-valued headers of a frame; other value types are skipped by their length. */
function readHeaders(bytes: Uint8Array, view: DataView, start: number, end: number): Record<string, string> {
    const headers: Record<string, string> = {}
    const text = new TextDecoder()
    let at = start
    while (at < end) {
        const nameLength = bytes[at++]
        const name = text.decode(bytes.subarray(at, at + nameLength))
        at += nameLength
        const type = bytes[at++]
        let size: number
        switch (type) {
            case 0: case 1: size = 0; break
            case 2: size = 1; break
            case 3: size = 2; break
            case 4: size = 4; break
            case 5: case 8: size = 8; break
            case 9: size = 16; break
            case 6: case 7:
                size = view.getUint16(at)
                at += 2
                break
            default:
                throw new Error('AWS event stream: unknown header type')
        }
        if (at + size > end) {
            throw new Error('AWS event stream: header overruns its block')
        }
        if (type === 7) {
            headers[name] = text.decode(bytes.subarray(at, at + size))
        }
        at += size
    }
    return headers
}

export interface AwsEventStreamDecoder {
    /** Adds the next bytes of the body and returns every frame they completed; a partial frame waits for the next read. */
    feed(bytes: Uint8Array): AwsEventStreamMessage[]
    /** Drops the partial frame, for a stream that starts over. */
    reset(): void
}

export function createAwsEventStreamDecoder(): AwsEventStreamDecoder {
    let pending: Uint8Array = new Uint8Array(0)

    return {
        feed(bytes) {
            if (pending.length === 0) {
                pending = bytes
            }
            else {
                const joined = new Uint8Array(pending.length + bytes.length)
                joined.set(pending, 0)
                joined.set(bytes, pending.length)
                pending = joined
            }
            const messages: AwsEventStreamMessage[] = []
            let at = 0
            while (pending.length - at >= PRELUDE_LENGTH) {
                const view = new DataView(pending.buffer, pending.byteOffset + at, pending.length - at)
                const total = view.getUint32(0)
                const headersLength = view.getUint32(4)
                if (crc32(pending, at, at + 8) !== view.getUint32(8)) {
                    throw new Error('AWS event stream: prelude checksum mismatch')
                }
                if (total < PRELUDE_LENGTH + TRAILER_LENGTH + headersLength || total > MAX_FRAME_LENGTH) {
                    throw new Error('AWS event stream: invalid frame length')
                }
                if (pending.length - at < total) {
                    break
                }
                if (crc32(pending, at, at + total - TRAILER_LENGTH) !== view.getUint32(total - TRAILER_LENGTH)) {
                    throw new Error('AWS event stream: message checksum mismatch')
                }
                const frame = pending.subarray(at, at + total)
                const headers = readHeaders(frame, view, PRELUDE_LENGTH, PRELUDE_LENGTH + headersLength)
                messages.push({
                    messageType: headers[':message-type'] ?? '',
                    name: headers[':event-type'] ?? headers[':exception-type'] ?? '',
                    payload: frame.slice(PRELUDE_LENGTH + headersLength, total - TRAILER_LENGTH),
                })
                at += total
            }
            pending = at === 0 ? pending : pending.slice(at)
            return messages
        },
        reset() {
            pending = new Uint8Array(0)
        },
    }
}

/**
 * The Anthropic event JSON a Bedrock frame carries. A `chunk` event holds `{"bytes": "<base64 of the Anthropic event>"}`;
 * an exception becomes an Anthropic `error` event with the service's message, so the reader reports it like an in-band
 * error. Anything else (unknown event types) carries no reply text and gives null.
 */
export function bedrockFrameEventJson(message: AwsEventStreamMessage): string | null {
    const decoder = new TextDecoder()
    if (message.messageType === 'exception' || message.messageType === 'error') {
        let detail = ''
        try {
            const parsed = JSON.parse(decoder.decode(message.payload))
            detail = typeof parsed?.message === 'string' ? parsed.message : ''
        }
        catch (error) {}
        return JSON.stringify({ type: 'error', error: { type: message.name, message: detail || message.name } })
    }
    if (message.messageType !== 'event' || message.name !== 'chunk') {
        return null
    }
    try {
        const parsed = JSON.parse(decoder.decode(message.payload))
        if (typeof parsed?.bytes !== 'string') {
            return null
        }
        const binary = atob(parsed.bytes)
        const raw = new Uint8Array(binary.length)
        for (let i = 0; i < binary.length; i++) {
            raw[i] = binary.charCodeAt(i)
        }
        return decoder.decode(raw)
    }
    catch (error) {
        return null
    }
}
