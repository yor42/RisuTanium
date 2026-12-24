import { describe, expect, test } from 'vitest'
import { toPlainJson } from '../../store2/codec'
import { CodecInputError } from '../../store2/codec/types'

// A `$state` root hands out a fresh proxy for a back-reference on every read, so identity never matches an ancestor; the
// codec must still refuse the cycle quickly instead of recursing until the stack overflows.
describe('toPlainJson on cyclic input', () => {
    test('a one-key cyclic reactive container is refused as a CodecInputError in well under a second', () => {
        const raw: { self?: unknown } = {}
        raw.self = raw
        const root = $state<{ a: { self?: unknown } }>({ a: raw })
        const started = performance.now()
        expect(() => toPlainJson(root)).toThrow(CodecInputError)
        expect(performance.now() - started).toBeLessThan(1000)
    })

    test('a cyclic plain object is refused', () => {
        const a: { self?: unknown } = {}
        a.self = a
        expect(() => toPlainJson(a)).toThrow(CodecInputError)
    })

    test('shared but acyclic references normalize as copies', () => {
        const shared = { n: 1, list: [1, 2] }
        expect(toPlainJson({ x: shared, y: shared, z: [shared, shared] })).toEqual({
            x: { n: 1, list: [1, 2] }, y: { n: 1, list: [1, 2] }, z: [{ n: 1, list: [1, 2] }, { n: 1, list: [1, 2] }],
        })
    })

    test('nesting up to the bound is accepted and one level past it is refused', () => {
        const nested = (levels: number): unknown => {
            let value: unknown = 'leaf'
            for (let i = 0; i < levels; i++) {
                value = { child: value }
            }
            return value
        }
        let out = toPlainJson(nested(1000)) as { child: unknown } | string
        let depth = 0
        while (typeof out === 'object') {
            out = out.child as { child: unknown } | string
            depth++
        }
        expect(depth).toBe(1000)
        expect(out).toBe('leaf')
        expect(() => toPlainJson(nested(1001))).toThrow(CodecInputError)
    })
})
