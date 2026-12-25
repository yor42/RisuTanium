// The negative cache unit: how a key is formed, and the bound with its least-recently-used eviction.
import { describe, expect, test } from 'vitest'
import { cacheKey, cacheSize, clearCache, fnv1a53, isCached, remember } from '../../rapidcbsNegativeCache'

describe('T15 the cache unit', () => {
    test('the key separates group, flags, text, length and owner', () => {
        const base = cacheKey('display', '10', 'abc', 'c1')
        expect(cacheKey('prompt', '10', 'abc', 'c1')).not.toBe(base)
        expect(cacheKey('display', '01', 'abc', 'c1')).not.toBe(base)
        expect(cacheKey('display', '10', 'abd', 'c1')).not.toBe(base)
        expect(cacheKey('display', '10', 'abc', 'c2')).not.toBe(base)
        expect(cacheKey('display', '10', 'abc', 'c1')).toBe(base)
        expect(fnv1a53('abc')).not.toBe(fnv1a53('abd'))
        expect(Number.isSafeInteger(fnv1a53('x'.repeat(5000)))).toBe(true)
    })

    test('the 257th entry evicts the least recently used one', () => {
        clearCache()
        for (let i = 0; i < 256; i++) remember(`k${i}`)
        expect(cacheSize()).toBe(256)
        expect(isCached('k0')).toBe(true)
        remember('k256')
        expect(cacheSize()).toBe(256)
        expect(isCached('k1')).toBe(false)
        expect(isCached('k0')).toBe(true)
        expect(isCached('k256')).toBe(true)
    })
})
