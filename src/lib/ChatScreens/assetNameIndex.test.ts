import { describe, expect, it, vi } from 'vitest'
import { buildAssetNameIndex, createAssetNameIndexCache, resolveAssetName, type AssetTuple } from './assetNameIndex'

// Levenshtein, the same recurrence as the engine's getDistance (kept local so the test needs no parser import).
function distance(a: string, b: string): number {
    const h = a.length + 1
    const w = b.length + 1
    const d = new Int16Array(h * w)
    for (let i = 0; i < h; i++) d[i * w] = i
    for (let i = 0; i < w; i++) d[i] = i
    for (let i = 1; i < h; i++) {
        for (let j = 1; j < w; j++) {
            d[i * w + j] = Math.min(
                d[(i - 1) * w + j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1),
                d[(i - 1) * w + j] + 1, d[i * w + j - 1] + 1,
            )
        }
    }
    return d[h * w - 1]
}

// The scan checkImg ran per row before the index existed: '' means no image.
function referenceResolve(assets: readonly AssetTuple[], name: string, max: number): string {
    const normalized = assets.map((a) => ({ name: a[0].toLocaleLowerCase(), path: a[1] }))
    const exact = new Map(normalized.map((a) => [a.name, a.path]))
    const found = exact.get(name)
    if (found) return found
    if (name.length < 3) return ''
    const prefixLoc = name.lastIndexOf('.')
    const prefix = prefixLoc > 0 ? name.substring(0, prefixLoc) : ''
    let currentDistance = 1000
    let currentFound = ''
    for (const asset of normalized) {
        if (!asset.name.startsWith(prefix)) continue
        const dist = distance(name, asset.name)
        if (dist < currentDistance) {
            currentDistance = dist
            currentFound = asset.path
        }
    }
    if (currentDistance > max) currentFound = ''
    return currentFound
}

function fixture(count: number): AssetTuple[] {
    const out: AssetTuple[] = []
    for (let i = 0; i < count; i++) {
        out.push([`Mood_${i}`, `p/mood${i}.png`, 'image'])
        out.push([`smile${i}.png`, `p/smile${i}.png`, 'image'])
    }
    out.push(['Dup', 'p/dup-first', 'image'], ['dup', 'p/dup-second', 'image'])
    out.push(['tie_a', 'p/tie-first', 'image'], ['tie_b', 'p/tie-second', 'image'])
    out.push(['empty', '', 'image'])
    return out
}

const NAMES = [
    'mood_3', 'MOOD_3'.toLowerCase(), 'mood_33', 'mod_3', 'smile4.png', 'smile4.jpg', 'smle4.png', 'dup', 'tie_c', 'tie',
    'empty', 'empt', 'zz', 'ab', 'nothing_like_it', 'mood_1.png', '.png', 'x.y.z',
]

function resolveVia(assets: readonly AssetTuple[], name: string, max: number): string {
    const r = resolveAssetName(buildAssetNameIndex(assets), name, max, distance)
    return r.kind === 'none' ? '' : r.path
}

describe('asset name index parity with the per-row scan', () => {
    const assets = fixture(40)
    for (const max of [0, 1, 2, 4, 10]) {
        it(`resolves every name like the scan at tolerance ${max}`, () => {
            const index = buildAssetNameIndex(assets)
            for (const name of NAMES) {
                const got = resolveAssetName(index, name, max, distance)
                expect(got.kind === 'none' ? '' : got.path, name).toBe(referenceResolve(assets, name, max))
                // A second lookup answers from the cache and must not change.
                const again = resolveAssetName(index, name, max, distance)
                expect(again, name).toEqual(got)
            }
        })
    }

    it('keeps the last exact duplicate and the first of equally close fuzzy names', () => {
        expect(resolveVia(assets, 'dup', 2)).toBe('p/dup-second')
        expect(resolveVia(assets, 'tie_c', 2)).toBe('p/tie-first')
    })

    it('answers a changed tolerance from the same cached scan', () => {
        const index = buildAssetNameIndex(assets)
        const spy = vi.fn(distance)
        expect(resolveAssetName(index, 'smile4.jpg', 0, spy).kind).toBe('none')
        const calls = spy.mock.calls.length
        expect(calls).toBeGreaterThan(0)
        expect(resolveAssetName(index, 'smile4.jpg', 3, spy).kind).toBe('fuzzy')
        expect(spy.mock.calls.length).toBe(calls)
    })
})

describe('asset name index cache', () => {
    it('builds once for the same module array and character tuples across rows', () => {
        const modules = fixture(10)
        const own: AssetTuple[] = [['own', 'p/own', 'image']]
        const cache = createAssetNameIndexCache()
        const first = cache(modules, own)
        expect(cache(modules, own)).toBe(first)
        // The same tuples in fresh arrays (an unmemoized module list, a reloaded character) still reuse it.
        expect(cache(modules.slice(), own.map((a) => [...a] as unknown as AssetTuple))).toBe(first)
    })

    it('does not rescan a name that an earlier row resolved', () => {
        const modules = fixture(30)
        const cache = createAssetNameIndexCache()
        const spy = vi.fn(distance)
        for (let row = 0; row < 5; row++) {
            resolveAssetName(cache(modules, []), 'smile4.jpg', 3, spy)
        }
        // One scan visits only the prefix-matching names; five rows must not multiply it.
        const perScan = spy.mock.calls.length
        const single = vi.fn(distance)
        resolveAssetName(buildAssetNameIndex(modules), 'smile4.jpg', 3, single)
        expect(perScan).toBe(single.mock.calls.length)
    })

    it('rebuilds when the character renames or repoints an asset in place, or the module set changes', () => {
        const modules = fixture(5)
        const own: AssetTuple[] = [['happy', 'p/happy', 'image']]
        const cache = createAssetNameIndexCache()
        const first = cache(modules, own)
        expect(resolveAssetName(first, 'happy', 2, distance)).toEqual({ kind: 'exact', path: 'p/happy' })

        const renamed: AssetTuple[] = [['glad', 'p/happy', 'image']]
        const second = cache(modules, renamed)
        expect(second).not.toBe(first)
        expect(resolveAssetName(second, 'happy', 0, distance).kind).toBe('none')
        expect(resolveAssetName(second, 'glad', 0, distance)).toEqual({ kind: 'exact', path: 'p/happy' })

        const repointed: AssetTuple[] = [['glad', 'p/other', 'image']]
        expect(resolveAssetName(cache(modules, repointed), 'glad', 0, distance)).toEqual({ kind: 'exact', path: 'p/other' })

        const moreModules = modules.concat([['extra', 'p/extra', 'image']])
        expect(resolveAssetName(cache(moreModules, repointed), 'extra', 0, distance)).toEqual({ kind: 'exact', path: 'p/extra' })
    })

    it('sees an in-place edit of the character tuple array that keeps its identity', () => {
        const modules = fixture(3)
        const own: AssetTuple[] = [['a1', 'p/a1', 'image']]
        const cache = createAssetNameIndexCache()
        expect(resolveAssetName(cache(modules, own), 'a1', 0, distance).kind).toBe('exact')
        own[0] = ['b1', 'p/b1', 'image']
        const after = cache(modules, own)
        expect(resolveAssetName(after, 'a1', 0, distance).kind).toBe('none')
        expect(resolveAssetName(after, 'b1', 0, distance).kind).toBe('exact')
    })
})
