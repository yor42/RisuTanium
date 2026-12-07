import { describe, expect, test } from 'vitest'
import {
    TOKEN_COUNT_CACHE_MAX_CHARS,
    TOKEN_COUNT_CACHE_MAX_ENTRIES,
    TOKEN_COUNT_CACHE_MAX_TEXT_CHARS,
    createTokenCountCache,
    tokenCountConfigKey,
} from './tokenCountCache'

const limits = { maxChars: 100, maxEntries: 4, maxTextChars: 40 }

function store(cache: ReturnType<typeof createTokenCountCache>, key: string, text: string, count: number) {
    const found = cache.lookup(key, text)
    if (!found.hit) found.put(count)
}

function has(cache: ReturnType<typeof createTokenCountCache>, key: string, text: string): number | undefined {
    const found = cache.lookup(key, text)
    return found.hit ? found.count : undefined
}

describe('createTokenCountCache bounds', () => {
    test('U-chars: chars never exceed the limit and the oldest is evicted', () => {
        const cache = createTokenCountCache({ ...limits, maxEntries: 1000 })
        for (let i = 0; i < 6; i++) {
            store(cache, 'k', String(i).repeat(30), i)
            expect(cache.stats().chars).toBeLessThanOrEqual(100)
        }
        expect(cache.stats().entries).toBe(3)
        expect(has(cache, 'k', '0'.repeat(30))).toBeUndefined()
        expect(has(cache, 'k', '5'.repeat(30))).toBe(5)
    })

    test('U-entries: at most maxEntries entries', () => {
        const cache = createTokenCountCache({ ...limits, maxChars: 1_000_000 })
        for (let i = 0; i < 10; i++) {
            store(cache, 'k', `t${i}`, i)
            expect(cache.stats().entries).toBeLessThanOrEqual(4)
        }
        expect(cache.stats().entries).toBe(4)
        expect(has(cache, 'k', 't0')).toBeUndefined()
    })

    test('U-pertext: a text over maxTextChars is never stored', () => {
        const cache = createTokenCountCache(limits)
        store(cache, 'k', 'x'.repeat(41), 1)
        expect(cache.stats()).toEqual({ entries: 0, chars: 0 })
        store(cache, 'k', 'x'.repeat(40), 1)
        expect(cache.stats().entries).toBe(1)
    })

    test('U-lru: a hit entry survives the eviction that removes an older unrefreshed one', () => {
        const cache = createTokenCountCache({ ...limits, maxChars: 1_000_000 })
        for (const t of ['a', 'b', 'c', 'd']) store(cache, 'k', t, 1)
        expect(has(cache, 'k', 'a')).toBe(1)
        store(cache, 'k', 'e', 1)
        expect(has(cache, 'k', 'a')).toBe(1)
        expect(has(cache, 'k', 'b')).toBeUndefined()
    })

    test('U-replace: putting the same text twice counts its length once', () => {
        const cache = createTokenCountCache(limits)
        const first = cache.lookup('k', 'hello')
        const second = cache.lookup('k', 'hello')
        if (first.hit || second.hit) throw new Error('expected misses')
        first.put(7)
        second.put(7)
        expect(cache.stats()).toEqual({ entries: 1, chars: 5 })
    })

    test('U-switch: a new configuration key drops the old bucket', () => {
        const cache = createTokenCountCache(limits)
        store(cache, 'a', 'text', 1)
        expect(has(cache, 'a', 'text')).toBe(1)
        expect(has(cache, 'b', 'text')).toBeUndefined()
        expect(cache.stats()).toEqual({ entries: 0, chars: 0 })
        expect(has(cache, 'a', 'text')).toBeUndefined()
    })

    test('U-stale: a handle from before a switch never lands in the new bucket', () => {
        const cache = createTokenCountCache(limits)
        const stale = cache.lookup('a', 'text')
        if (stale.hit) throw new Error('expected a miss')
        expect(has(cache, 'b', 'other')).toBeUndefined()
        stale.put(9)
        expect(has(cache, 'b', 'text')).toBeUndefined()
        expect(cache.stats().entries).toBe(0)
    })

    test('U-defaults: the defaults equal the documented constants', () => {
        expect(TOKEN_COUNT_CACHE_MAX_CHARS).toBe(8_000_000)
        expect(TOKEN_COUNT_CACHE_MAX_ENTRIES).toBe(50_000)
        expect(TOKEN_COUNT_CACHE_MAX_TEXT_CHARS).toBe(1_000_000)
        const cache = createTokenCountCache()
        store(cache, 'k', 'x'.repeat(1_000_000), 1)
        store(cache, 'k', 'x'.repeat(1_000_001), 1)
        expect(cache.stats().entries).toBe(1)
        for (let i = 0; i < 9; i++) store(cache, 'k', `${i}`.repeat(1_000_000 - 5) + i, 1)
        expect(cache.stats().chars).toBeLessThanOrEqual(8_000_000)
    })
})

describe('tokenCountConfigKey', () => {
    test('U-key: fields cannot shift into neighbours or collide across types', () => {
        expect(tokenCountConfigKey(['a::b', 'c'])).not.toBe(tokenCountConfigKey(['a', 'b::c']))
        expect(tokenCountConfigKey([false])).not.toBe(tokenCountConfigKey(['0']))
        expect(tokenCountConfigKey(['1'])).not.toBe(tokenCountConfigKey([true]))
        expect(tokenCountConfigKey(['a,b'])).not.toBe(tokenCountConfigKey(['a', 'b']))
    })
})
