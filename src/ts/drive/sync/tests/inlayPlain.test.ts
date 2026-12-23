// @vitest-environment node
/**
 * The inlay plaintext of the sync folder (#410 S3a): `u32le metaLen || canonical meta || body`. Labels: "guard" has no
 * pre-fix base and is falsified by the scratch mutant named beside it.
 */
import { describe, expect, test } from 'vitest'
import { decodeInlayHead, decodeInlayPlain, encodeInlayPlain, inlayOid, inlayPlainOf, KIND_INLAY, type InlayInput } from '../inlayPlain'
import { oidOf } from '../objectIds'

const K_ID = new Uint8Array(32).map((_, i) => 9 + i)
const hexOf = (bytes: Uint8Array): string => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
const body = Uint8Array.from([1, 2, 3, 4, 5])
const meta = { id: 'inlay-1', repr: 'blob' as const, mime: 'image/png', fields: { name: 'a.png', w: 3 } }

describe('the plaintext layout (guard; mutant: meta fields left out of the bytes)', () => {
    test('a little-endian length, the canonical meta, then the body', () => {
        const plain = encodeInlayPlain(meta, body)
        const metaText = '{"fields":{"name":"a.png","w":3},"id":"inlay-1","mime":"image/png","repr":"blob","v":1}'
        const metaLen = new DataView(plain.buffer).getUint32(0, true)
        expect(metaLen).toBe(metaText.length)
        expect(new TextDecoder().decode(plain.subarray(4, 4 + metaLen))).toBe(metaText)
        expect(Array.from(plain.subarray(4 + metaLen))).toEqual([1, 2, 3, 4, 5])
    })

    test('a changed meta field changes the oid while the body stays', () => {
        const one = inlayOid(K_ID, encodeInlayPlain(meta, body))
        const two = inlayOid(K_ID, encodeInlayPlain({ ...meta, fields: { name: 'b.png', w: 3 } }, body))
        const three = inlayOid(K_ID, encodeInlayPlain({ ...meta, mime: 'image/jpeg' }, body))
        expect(new Set([hexOf(one), hexOf(two), hexOf(three)]).size).toBe(3)
        expect(hexOf(one)).toBe(hexOf(oidOf(K_ID, KIND_INLAY, encodeInlayPlain(meta, body))))
    })

    test('key order in the fields does not matter', () => {
        const a = encodeInlayPlain({ ...meta, fields: { a: 1, b: 2 } }, body)
        const b = encodeInlayPlain({ ...meta, fields: { b: 2, a: 1 } }, body)
        expect(hexOf(a)).toBe(hexOf(b))
    })

    test('an empty body is legal', () => {
        const decoded = decodeInlayPlain(encodeInlayPlain(meta, new Uint8Array(0)))
        expect(decoded?.body.length).toBe(0)
    })
})

describe('reading a source and decoding back (guard)', () => {
    function source(bytes: Uint8Array, claimed = bytes.length): { input: InlayInput, closed: () => number } {
        let closes = 0
        let at = 0
        return {
            closed: () => closes,
            input: {
                repr: meta.repr, mime: meta.mime, fields: meta.fields, len: claimed,
                source: {
                    async take(count: number): Promise<Uint8Array> {
                        const out = bytes.slice(at, at + count)
                        at += count
                        return out
                    },
                    async close(): Promise<void> {
                        closes++
                    },
                },
            },
        }
    }

    test('the whole body is read, the source closed once, and the plaintext decodes to the same meta and body', async () => {
        const fake = source(body)
        const plain = await inlayPlainOf(meta.id, fake.input)
        expect(fake.closed()).toBe(1)
        const decoded = decodeInlayPlain(plain)
        expect(decoded?.meta).toEqual(meta)
        expect(Array.from(decoded?.body ?? [])).toEqual(Array.from(body))
    })

    test('a body shorter than its record says is refused and the source is still closed', async () => {
        const fake = source(body, body.length + 3)
        await expect(inlayPlainOf(meta.id, fake.input)).rejects.toThrow(RangeError)
        expect(fake.closed()).toBe(1)
    })

    test('a plaintext that is not exactly what the encoder writes does not decode', () => {
        const plain = encodeInlayPlain(meta, body)
        expect(decodeInlayPlain(plain.subarray(0, 3))).toBeNull()
        const longMeta = plain.slice()
        new DataView(longMeta.buffer).setUint32(0, plain.length, true)
        expect(decodeInlayPlain(longMeta)).toBeNull()
        const spaced = new TextEncoder().encode(' {"v":1}')
        const raw = new Uint8Array(4 + spaced.length)
        new DataView(raw.buffer).setUint32(0, spaced.length, true)
        raw.set(spaced, 4)
        expect(decodeInlayPlain(raw)).toBeNull()
    })
})

describe('the head of an inlay plaintext, read from a prefix (S4a, T9; guard; mutant MA34)', () => {
    const plain = encodeInlayPlain(meta, body)
    const headLen = 4 + new DataView(plain.buffer).getUint32(0, true)

    function raw(metaText: string, tail: Uint8Array = new Uint8Array(0)): Uint8Array {
        const bytes = new TextEncoder().encode(metaText)
        const out = new Uint8Array(4 + bytes.length + tail.length)
        new DataView(out.buffer).setUint32(0, bytes.length, true)
        out.set(bytes, 4)
        out.set(tail, 4 + bytes.length)
        return out
    }

    test('the head alone gives the meta and where the body starts, the same as the whole plaintext does', () => {
        expect(decodeInlayHead(plain.subarray(0, headLen))).toEqual({ status: 'ok', meta, bodyAt: headLen })
        expect(decodeInlayHead(plain)).toEqual({ status: 'ok', meta, bodyAt: headLen })
        expect(decodeInlayPlain(plain)?.meta).toEqual(meta)
    })

    test('a prefix that ends inside the head is short and names how many bytes the head needs', () => {
        expect(decodeInlayHead(plain.subarray(0, 3))).toEqual({ status: 'short', need: null })
        expect(decodeInlayHead(plain.subarray(0, headLen - 1))).toEqual({ status: 'short', need: headLen })
    })

    test('a head that is not exactly what the encoder writes is invalid', () => {
        const canonical = '{"fields":{},"id":"x","mime":"m","repr":"blob","v":1}'
        expect(decodeInlayHead(raw(canonical)).status).toBe('ok')
        expect(decodeInlayHead(raw(' ' + canonical)).status).toBe('invalid')
        expect(decodeInlayHead(raw('{"id":"x","fields":{},"mime":"m","repr":"blob","v":1}')).status).toBe('invalid')
        expect(decodeInlayHead(raw(canonical.replace('"v":1', '"v":2'))).status).toBe('invalid')
        expect(decodeInlayHead(raw(canonical.replace('"blob"', '"other"'))).status).toBe('invalid')
        expect(decodeInlayHead(raw('not json')).status).toBe('invalid')
        expect(decodeInlayHead(raw('[]')).status).toBe('invalid')
    })

    test('the body is not part of the head: any bytes may follow it', () => {
        const result = decodeInlayHead(raw('{"fields":{},"id":"x","mime":"m","repr":"blob","v":1}', Uint8Array.of(0xff, 0xfe)))
        expect(result.status).toBe('ok')
    })
})
