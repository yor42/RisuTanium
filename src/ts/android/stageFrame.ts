/**
 * The binary frame of the measurement-only memory stage (#1696) and its ack. Pure: no host, no storage.
 *
 * Frame, little-endian: bytes 0-3 `RSTG`, 4 version 1, 5-7 zero, 8-15 the write id as 8 raw bytes (the id is 16
 * lowercase hex digits, read in byte order), 16-23 offset, 24-27 body length, 28-31 sequence number, then the body.
 * Rust (`chunk_stage.rs`) is the only parser and the one that enforces its caps; this encoder refuses what it
 * cannot represent before it allocates.
 */

export const STAGE_HEADER_BYTES = 32
/** The largest body one frame carries: the chunk size of `write_chunk`. */
export const STAGE_MAX_BODY_BYTES = 8 * 1024 * 1024

/** The most body bytes one streamed write frame carries; the probe frame has a body of this size. */
export const STAGE_FRAME_BYTES = 4 * 1024 * 1024

const MAX_SEQ = 0xFFFFFFFF
const ID_PATTERN = /^[0-9a-f]{16}$/

export function encodeStageFrame(seq: number, id: string, offset: number, piece: Uint8Array): ArrayBuffer {
    if (!Number.isInteger(seq) || seq < 1 || seq > MAX_SEQ) {
        throw new RangeError('stage seq must be an integer from 1 to 2^32-1')
    }
    if (!ID_PATTERN.test(id)) {
        throw new RangeError('stage write id must be 16 lowercase hex digits')
    }
    if (!Number.isSafeInteger(offset) || offset < 0) {
        throw new RangeError('stage offset must be a non-negative safe integer')
    }
    if (piece.byteLength > STAGE_MAX_BODY_BYTES) {
        throw new RangeError('stage body is larger than a chunk may be')
    }
    const buffer = new ArrayBuffer(STAGE_HEADER_BYTES + piece.byteLength)
    const view = new DataView(buffer)
    const bytes = new Uint8Array(buffer)
    bytes.set([0x52, 0x53, 0x54, 0x47, 1, 0, 0, 0], 0)
    for (let index = 0; index < 8; index++) {
        bytes[8 + index] = Number.parseInt(id.slice(index * 2, index * 2 + 2), 16)
    }
    view.setBigUint64(16, BigInt(offset), true)
    view.setUint32(24, piece.byteLength, true)
    view.setUint32(28, seq, true)
    bytes.set(piece, STAGE_HEADER_BYTES)
    return buffer
}

/**
 * The probe frame: a header with version 2 and a zero body of `STAGE_FRAME_BYTES`, one allocation. Rust refuses the
 * version at the header, before any reserve, and answers (seq, -3): that answer proves the channel carries a frame of
 * this size, and stages nothing.
 */
export function encodeStageProbeFrame(seq: number): ArrayBuffer {
    if (!Number.isInteger(seq) || seq < 1 || seq > MAX_SEQ) {
        throw new RangeError('stage seq must be an integer from 1 to 2^32-1')
    }
    const buffer = new ArrayBuffer(STAGE_HEADER_BYTES + STAGE_FRAME_BYTES)
    const view = new DataView(buffer)
    new Uint8Array(buffer).set([0x52, 0x53, 0x54, 0x47, 2, 0, 0, 0], 0)
    view.setUint32(24, STAGE_FRAME_BYTES, true)
    view.setUint32(28, seq, true)
    return buffer
}

export interface StageAck {
    seq: number
    status: number
    holdUs: number
}

/** The host's ack `{bridge:'chunkStage', method:'put', seq, status, holdUs}`, or null for anything else. */
export function parseStageAck(data: unknown): StageAck | null {
    if (typeof data !== 'string') {
        return null
    }
    let parsed: unknown
    try {
        parsed = JSON.parse(data)
    } catch {
        return null
    }
    if (typeof parsed !== 'object' || parsed === null) {
        return null
    }
    const record = parsed as Record<string, unknown>
    if (record.bridge !== 'chunkStage' || record.method !== 'put') {
        return null
    }
    const { seq, status, holdUs } = record
    if (!Number.isInteger(seq) || !Number.isInteger(status) || typeof holdUs !== 'number' || !Number.isFinite(holdUs)) {
        return null
    }
    return { seq: seq as number, status: status as number, holdUs }
}
