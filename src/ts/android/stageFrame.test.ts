/**
 * The page encoder and ack parser of the measurement-only memory stage (#1696). The vectors file is shared with the Rust
 * parser test (`chunk_stage.rs`), so the two sides agree on one set of bytes. Every test here is a guard: the module is
 * new, so none can fail against a base that lacks it for the intended reason.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { encodeStageFrame, encodeStageProbeFrame, parseStageAck, STAGE_FRAME_BYTES, STAGE_HEADER_BYTES, STAGE_MAX_BODY_BYTES } from './stageFrame'

interface FrameVector {
    name: string
    seq: number
    id: string
    offset: number
    bodyHex: string
    frameHex: string
}

const vectors = JSON.parse(readFileSync(join(process.cwd(), 'src-tauri', 'src', 'chunk_stage_vectors.json'), 'utf8')) as FrameVector[]

function fromHex(hex: string): Uint8Array {
    const out = new Uint8Array(hex.length / 2)
    for (let index = 0; index < out.length; index++) {
        out[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16)
    }
    return out
}

function toHex(buffer: ArrayBuffer): string {
    return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

const ID = '0123456789abcdef'

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('encodeStageFrame vectors', () => {
    test('the vectors cover an offset above 2^32, an a-f id and both sequence extremes', () => {
        expect(vectors.some((vector) => vector.offset > 2 ** 32)).toBe(true)
        expect(vectors.some((vector) => /[a-f]/.test(vector.id))).toBe(true)
        expect(vectors.some((vector) => vector.seq === 1)).toBe(true)
        expect(vectors.some((vector) => vector.seq === 0xFFFFFFFE)).toBe(true)
    })

    test.each(vectors.map((vector) => [vector.name, vector] as const))('the encoder produces the vector frame: %s', (_name, vector) => {
        expect(toHex(encodeStageFrame(vector.seq, vector.id, vector.offset, fromHex(vector.bodyHex)))).toBe(vector.frameHex)
    })

    test('the largest safe offset is written little-endian over eight bytes', () => {
        const frame = new Uint8Array(encodeStageFrame(1, ID, Number.MAX_SAFE_INTEGER, new Uint8Array(0)))
        expect([...frame.subarray(16, 24)]).toEqual([0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x1f, 0x00])
        expect(frame.byteLength).toBe(STAGE_HEADER_BYTES)
    })

    test('a body of exactly the chunk size is accepted and the frame carries its length', () => {
        const frame = encodeStageFrame(1, ID, 0, new Uint8Array(STAGE_MAX_BODY_BYTES))
        expect(frame.byteLength).toBe(STAGE_HEADER_BYTES + STAGE_MAX_BODY_BYTES)
        expect(new DataView(frame).getUint32(24, true)).toBe(STAGE_MAX_BODY_BYTES)
    })
})

describe('encodeStageFrame refusals', () => {
    const arrayBufferConstructions = (): { count: () => number } => {
        let constructed = 0
        vi.stubGlobal('ArrayBuffer', new Proxy(ArrayBuffer, {
            construct(target, args, newTarget) {
                constructed++
                return Reflect.construct(target, args, newTarget)
            },
        }))
        return { count: () => constructed }
    }

    const refused: Array<[string, () => unknown]> = [
        ['an upper-case id', () => encodeStageFrame(1, '0123456789ABCDEF', 0, new Uint8Array(1))],
        ['a short id', () => encodeStageFrame(1, '0123456789abcde', 0, new Uint8Array(1))],
        ['a long id', () => encodeStageFrame(1, '0123456789abcdef0', 0, new Uint8Array(1))],
        ['a non-hex id', () => encodeStageFrame(1, '0123456789abcdeg', 0, new Uint8Array(1))],
        ['a negative offset', () => encodeStageFrame(1, ID, -1, new Uint8Array(1))],
        ['a fractional offset', () => encodeStageFrame(1, ID, 1.5, new Uint8Array(1))],
        ['an unsafe offset', () => encodeStageFrame(1, ID, 2 ** 53, new Uint8Array(1))],
        ['a NaN offset', () => encodeStageFrame(1, ID, Number.NaN, new Uint8Array(1))],
        ['seq 0', () => encodeStageFrame(0, ID, 0, new Uint8Array(1))],
        ['seq above 2^32-1', () => encodeStageFrame(2 ** 32, ID, 0, new Uint8Array(1))],
        ['a fractional seq', () => encodeStageFrame(1.5, ID, 0, new Uint8Array(1))],
    ]

    test.each(refused)('%s throws a RangeError before anything is allocated', (_name, run) => {
        const constructions = arrayBufferConstructions()
        expect(run).toThrow(RangeError)
        expect(constructions.count()).toBe(0)
    })

    test('a body above the chunk size throws a RangeError before the frame is allocated', () => {
        const piece = new Uint8Array(STAGE_MAX_BODY_BYTES + 1)
        const constructions = arrayBufferConstructions()
        expect(() => encodeStageFrame(1, ID, 0, piece)).toThrow(RangeError)
        expect(constructions.count()).toBe(0)
    })

    test('an accepted frame allocates exactly one buffer', () => {
        const constructions = arrayBufferConstructions()
        encodeStageFrame(1, ID, 0, new Uint8Array(3))
        expect(constructions.count()).toBe(1)
    })
})

describe('encodeStageProbeFrame', () => {
    test('the probe is one allocation: version 2, a zero body of the frame size, the seq at offset 28', () => {
        const constructions = (() => {
            let constructed = 0
            vi.stubGlobal('ArrayBuffer', new Proxy(ArrayBuffer, {
                construct(target, args, newTarget) {
                    constructed++
                    return Reflect.construct(target, args, newTarget)
                },
            }))
            return () => constructed
        })()
        const frame = encodeStageProbeFrame(77)
        expect(constructions()).toBe(1)
        const bytes = new Uint8Array(frame)
        expect(bytes.byteLength).toBe(STAGE_HEADER_BYTES + STAGE_FRAME_BYTES)
        expect([...bytes.subarray(0, 8)]).toEqual([0x52, 0x53, 0x54, 0x47, 2, 0, 0, 0])
        const view = new DataView(frame)
        expect(view.getUint32(24, true)).toBe(STAGE_FRAME_BYTES)
        expect(view.getUint32(28, true)).toBe(77)
        expect(bytes.subarray(STAGE_HEADER_BYTES).every((byte) => byte === 0)).toBe(true)
    })

    test.each([[0], [1.5], [2 ** 32]])('seq %s is refused before anything is allocated', (seq) => {
        expect(() => encodeStageProbeFrame(seq)).toThrow(RangeError)
    })
})

describe('parseStageAck', () => {
    const ack = (fields: Record<string, unknown>): string => JSON.stringify({ bridge: 'chunkStage', method: 'put', ...fields })

    test('an ack carries its seq, signed status and hold', () => {
        expect(parseStageAck(ack({ seq: 4294967294, status: -3, holdUs: 1234 }))).toEqual({ seq: 4294967294, status: -3, holdUs: 1234 })
        expect(parseStageAck(ack({ seq: 1, status: 0, holdUs: 0 }))).toEqual({ seq: 1, status: 0, holdUs: 0 })
    })

    test.each([
        ['a non-string', { bridge: 'chunkStage' }],
        ['null', null],
        ['undefined', undefined],
        ['invalid JSON', '{nope'],
        ['a JSON array', '[1]'],
        ['a JSON number', '7'],
        ['another bridge', ack({ bridge: 'vault', seq: 1, status: 0, holdUs: 0 })],
        ['another method', ack({ method: 'get', seq: 1, status: 0, holdUs: 0 })],
        ['a missing seq', ack({ status: 0, holdUs: 0 })],
        ['a fractional seq', ack({ seq: 1.5, status: 0, holdUs: 0 })],
        ['a string status', ack({ seq: 1, status: '0', holdUs: 0 })],
        ['a missing status', ack({ seq: 1, holdUs: 0 })],
        ['a string holdUs', ack({ seq: 1, status: 0, holdUs: '5' })],
        ['a null holdUs', ack({ seq: 1, status: 0, holdUs: null })],
    ] as Array<[string, unknown]>)('%s is not an ack', (_name, data) => {
        expect(parseStageAck(data)).toBeNull()
    })
})
