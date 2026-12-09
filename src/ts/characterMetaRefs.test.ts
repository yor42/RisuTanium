import { describe, expect, test } from 'vitest'
import { isUsableCharacterId as originalUsable } from './storage/characterIds'
import { CHAR_META_ASSET_PATH, carriedCharId, collectCharMetaAssetRefs, isUsableCharacterId } from './characterMetaRefs'

// 85 Hangul syllables are 255 UTF-8 bytes (usable); one more ASCII letter makes 256 (unusable).
const HANGUL_255 = '가'.repeat(85)
const HANGUL_256 = HANGUL_255 + 'a'

const IDS: unknown[] = [
    'a', 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', 'x'.repeat(80), 'x'.repeat(81),
    'root', 'config', 'preset', 'modules', 'loadouts', 'plugins', 'pluginStorage', '__proto__', 'constructor', 'toString',
    '', '\uD800', 'a\uDC00', HANGUL_255, HANGUL_256, 'has space', 'a/b',
    0, -1, 4242, 1.5, NaN, Infinity, -Infinity, null, undefined, {}, [], true,
]

describe('N30: the leaf predicate equals storage/characterIds.ts on every input', () => {
    test.each(IDS.map((id, index) => [index, id] as const))('id #%i', (_index, id) => {
        expect(isUsableCharacterId(id)).toBe(originalUsable(id))
    })

    test('the 255-byte and 256-byte Hangul ids sit on either side of the limit', () => {
        expect(isUsableCharacterId(HANGUL_255)).toBe(true)
        expect(isUsableCharacterId(HANGUL_256)).toBe(false)
    })

    test('carriedCharId returns String(id) exactly where the original is true, else null', () => {
        for (const id of IDS) {
            expect(carriedCharId(id)).toBe(originalUsable(id) ? String(id) : null)
        }
        expect(carriedCharId(4242)).toBe('4242')
        expect(carriedCharId(0)).toBeNull()
    })
})

describe('collectCharMetaAssetRefs', () => {
    function collect(value: unknown): string[] {
        const found: string[] = []
        collectCharMetaAssetRefs(value, (path) => found.push(path))
        return found
    }

    test('finds path-form strings anywhere in any shape, including an unreadable value', () => {
        expect(collect({ v: 99, entries: [{ chaId: 'a', thumb: 'assets/a1.png', x: { pic: 'assets/b2.webp' } }] }).sort())
            .toEqual(['assets/a1.png', 'assets/b2.webp'])
    })

    test('a memo that only starts with assets/ adds nothing', () => {
        expect(collect({ v: 1, entries: [{ chaId: 'a', memo: 'assets/a.png and more' }] })).toEqual([])
        expect(collect(['assets/ my note', 'assets/x', 'assets/a/b.png', 'assets/가.png'])).toEqual([])
    })

    test('the pattern has no state between calls and is anchored', () => {
        expect(CHAR_META_ASSET_PATH.global).toBe(false)
        expect(CHAR_META_ASSET_PATH.sticky).toBe(false)
        expect(CHAR_META_ASSET_PATH.test('xassets/a.png')).toBe(false)
        expect(CHAR_META_ASSET_PATH.test('assets/a.png\n')).toBe(false)
        expect(collect(['assets/a.png', 'assets/a.png'])).toEqual(['assets/a.png', 'assets/a.png'])
    })

    test('a cycle ends and a non-object adds nothing', () => {
        const cyc: Record<string, unknown> = { thumb: 'assets/c.png' }
        cyc.self = cyc
        expect(collect(cyc)).toEqual(['assets/c.png'])
        expect(collect('assets/a.png')).toEqual([])
        expect(collect(null)).toEqual([])
    })
})
