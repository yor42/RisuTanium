import { describe, test, expect } from 'vitest'
import { crc32 as crcPackage } from 'crc'
import { crc32, crc32Table, crc32UpdateRaw } from 'src/ts/storage/blockFrame'
import { CRC32_INIT, crc32Update, crc32Final } from 'src/ts/drive/rtb/crc32Running'

// Compatibility guard: the slicing-by-8 core must equal the byte-at-a-time form for every
// stored CRC (store2, .bin, .rtb). The behaviour checks pass before and after the change (the `crc32UpdateRaw` export is new); the evidence is
// that each broken variant of the core fails them.

function crcViaPackage(data: Uint8Array): number {
    return crcPackage(Buffer.from(data.buffer, data.byteOffset, data.length)) >>> 0
}

function bytewiseUpdate(state: number, data: Uint8Array): number {
    let crc = state
    for (let i = 0; i < data.length; i++) {
        crc = crc32Table[(crc ^ data[i]) & 0xFF] ^ (crc >>> 8)
    }
    return crc >>> 0
}

function bytewise(data: Uint8Array): number {
    return (bytewiseUpdate(0xFFFFFFFF, data) ^ 0xFFFFFFFF) >>> 0
}

function prng(seed: number): () => number {
    let state = seed >>> 0
    return () => {
        state = (state + 0x6D2B79F5) >>> 0
        let t = state
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

function randomBytes(length: number, next: () => number): Uint8Array {
    const out = new Uint8Array(length)
    for (let i = 0; i < length; i++) {
        out[i] = Math.floor(next() * 256)
    }
    return out
}

describe('crc32 slicing-by-8', () => {
    test('known vectors', () => {
        expect(crc32(new Uint8Array(0))).toBe(0)
        expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xCBF43926)
        for (const fill of [0x00, 0xFF]) {
            const big = new Uint8Array(1 << 20).fill(fill)
            expect(crc32(big)).toBe(bytewise(big))
            expect(crc32(big)).toBe(crcViaPackage(big))
        }
    })

    test('every length 0..80 at byteOffsets 0..9 matches the reference and the crc package', () => {
        const next = prng(1634)
        const backing = randomBytes(80 + 10, next)
        for (let offset = 0; offset <= 9; offset++) {
            for (let length = 0; length <= 80; length++) {
                const view = backing.subarray(offset, offset + length)
                const expected = bytewise(view)
                expect(crc32(view)).toBe(expected)
                expect(crcViaPackage(view)).toBe(expected)
                expect(crc32Update(CRC32_INIT, view)).toBe(bytewiseUpdate(CRC32_INIT, view))
                expect(crc32Final(crc32Update(CRC32_INIT, view))).toBe(expected)
            }
        }
    })

    test('high-bit bytes and high-bit starting states fold like the reference', () => {
        const next = prng(7)
        const data = new Uint8Array(37).fill(0xFF)
        for (const state of [0, 1, 0x80000000, 0xFFFFFFFF, 0x7FFFFFFF, 0xDEADBEEF, 0x12345678]) {
            expect(crc32UpdateRaw(state, data)).toBe(bytewiseUpdate(state, data))
            const random = randomBytes(53, next)
            expect(crc32Update(state, random)).toBe(bytewiseUpdate(state, random))
        }
    })

    test('crc32Update returns an unsigned 32-bit value', () => {
        // The all-0xFF register folded with a few random bytes lands in the high half often enough
        // that a signed result would show up as a negative number.
        const next = prng(99)
        let sawHighBit = false
        for (let n = 0; n < 200; n++) {
            const value = crc32Update(CRC32_INIT, randomBytes(n % 24, next))
            expect(value).toBeGreaterThanOrEqual(0)
            expect(value).toBeLessThanOrEqual(0xFFFFFFFF)
            if (value >= 0x80000000) sawHighBit = true
        }
        expect(sawHighBit).toBe(true)
        expect(crc32Update(CRC32_INIT, new Uint8Array(0))).toBe(0xFFFFFFFF)
    })

    test('random chunk splits of 1 MiB + 13 bytes equal the one-shot value', () => {
        const next = prng(2026)
        const data = randomBytes((1 << 20) + 13, next)
        const oneShot = bytewise(data)
        expect(crc32(data)).toBe(oneShot)
        for (const mode of ['small', 'mixed']) {
            let state = CRC32_INIT
            let position = 0
            while (position < data.length) {
                const size = mode === 'small'
                    ? Math.floor(next() * 16)
                    : (next() < 0.5 ? Math.floor(next() * 16) : Math.floor(next() * 70000))
                const end = Math.min(data.length, position + size)
                state = crc32Update(state, data.subarray(position, end))
                position = end
                if (size === 0) {
                    state = crc32Update(state, new Uint8Array(0))
                    if (next() < 0.5) {
                        position = Math.min(data.length, position + 1)
                        state = crc32Update(state, data.subarray(position - 1, position))
                    }
                }
            }
            expect(crc32Final(state)).toBe(oneShot)
        }
    })

    test('a non-initial starting state continues a previous run', () => {
        const next = prng(5)
        const head = randomBytes(1000, next)
        const tail = randomBytes(1013, next)
        const joined = new Uint8Array(head.length + tail.length)
        joined.set(head, 0)
        joined.set(tail, head.length)
        const mid = crc32Update(CRC32_INIT, head)
        expect(mid).not.toBe(CRC32_INIT)
        expect(crc32Final(crc32Update(mid, tail))).toBe(bytewise(joined))
    })
})
