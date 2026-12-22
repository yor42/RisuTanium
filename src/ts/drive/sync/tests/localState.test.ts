// @vitest-environment node
/**
 * The local state values of the sync folder (#410 S3a, DESIGN 0.4). S3-LOCAL pure parts and S3-OMITLOOP, pure half: a
 * permanent omission is added back into `baseState` at the local oid this push built (M81), an unreadable side at the
 * sentinel whether carried or omitted (M98), and a changed or ordinarily carried item is not. Labels: "guard" has no
 * pre-fix base and is falsified by the scratch mutant named beside it.
 */
import { sha256 } from '@noble/hashes/sha2.js'
import { describe, expect, test } from 'vitest'
import { KIND_ASSET, assetOidFromName, type BucketItem } from '../buckets'
import { baseState, localState, type CarriedState, type PermanentOmissions } from '../localState'
import { oidOf } from '../objectIds'
import { unreadableSideOid } from '../syncSides'

const K_ID = new Uint8Array(32).map((_, i) => 11 * i + 5)
const filled = (seed: number): Uint8Array => new Uint8Array(32).fill(seed)
const hexOf = (bytes: Uint8Array): string => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
const NONE: PermanentOmissions = { assets: [], inlays: [], unreadableSides: [] }

function carried(extra: Partial<CarriedState> = {}): CarriedState {
    return {
        manifestOid: filled(1),
        assets: [{ key: 'literal.png', oid: filled(2), size: 4 }],
        inlays: [{ key: 'inlay-1', oid: filled(3), size: 9 }],
        sides: new Map([['side.iris', filled(4)], ['side.hypa-vector', filled(5)]]),
        ...extra,
    }
}

const goodBytes = new TextEncoder().encode('hash-named bytes')
const NAME = Array.from(sha256(goodBytes), byte => byte.toString(16).padStart(2, '0')).join('')
const HASH_KEY = `assets/${NAME}.png`

describe('baseState with nothing permanent equals the digest of the carried entries (guard)', () => {
    test('it is the same value as localState over the same items', () => {
        expect(baseState(K_ID, carried(), NONE)).toBe(localState(K_ID, carried()))
    })

    test('a changed or ordinarily carried item is not added back: baseState keeps the carried value, not the local one (L stays true)', () => {
        const heldLocally = carried({ sides: new Map([['side.iris', filled(40)], ['side.hypa-vector', filled(5)]]) })
        expect(baseState(K_ID, carried(), NONE)).not.toBe(localState(K_ID, heldLocally))
    })
})

describe('S3-OMITLOOP, pure half: a permanent omission is added back at the local oid (guard; M81)', () => {
    const local = (extra: Partial<CarriedState> = {}): CarriedState => carried({
        assets: [{ key: 'literal.png', oid: filled(2), size: 4 }, { key: HASH_KEY, oid: assetOidFromName(K_ID, HASH_KEY) as Uint8Array, size: 77 }],
        ...extra,
    })
    const omittedAsset: BucketItem = { key: HASH_KEY, oid: assetOidFromName(K_ID, HASH_KEY) as Uint8Array, size: 77 }

    test('the corrupted hash-named asset left out of the root, added back, makes baseState equal localState: no push loop', () => {
        expect(baseState(K_ID, carried(), { ...NONE, assets: [omittedAsset] })).toBe(localState(K_ID, local()))
    })

    test('without the add-back the states differ, so a loop would follow', () => {
        expect(baseState(K_ID, carried(), NONE)).not.toBe(localState(K_ID, local()))
    })

    test('the local oid is the name-derived one: the oid of the corrupted bytes would not match', () => {
        const corruptedOid = oidOf(K_ID, KIND_ASSET, new TextEncoder().encode('hash-named bytez'))
        expect(hexOf(corruptedOid)).not.toBe(hexOf(omittedAsset.oid))
        const wrong = { ...omittedAsset, oid: corruptedOid }
        expect(baseState(K_ID, carried(), { ...NONE, assets: [wrong] })).not.toBe(localState(K_ID, local()))
    })

    test('a too-large inlay is added back the same way', () => {
        const big: BucketItem = { key: 'inlay-big', oid: filled(60), size: 5_000_000_000 }
        expect(baseState(K_ID, carried(), { ...NONE, inlays: [big] })).toBe(localState(K_ID, carried({ inlays: [...carried().inlays, big] })))
    })
})

describe('S3-OMITLOOP row C1: an unreadable side counts at the sentinel, carried or omitted (guard; M98)', () => {
    test('omitted: the sentinel stands for it', () => {
        const held = carried({ sides: new Map([['side.iris', unreadableSideOid()], ['side.hypa-vector', filled(5)]]) })
        const root = carried({ sides: new Map([['side.hypa-vector', filled(5)]]) })
        expect(baseState(K_ID, root, { ...NONE, unreadableSides: ['side.iris'] })).toBe(localState(K_ID, held))
    })

    test('carried from the parent: baseState still takes the sentinel, not the carried oid', () => {
        const held = carried({ sides: new Map([['side.iris', unreadableSideOid()], ['side.hypa-vector', filled(5)]]) })
        expect(baseState(K_ID, carried(), { ...NONE, unreadableSides: ['side.iris'] })).toBe(localState(K_ID, held))
        expect(baseState(K_ID, carried(), NONE)).not.toBe(localState(K_ID, held))
    })

    test('when the store opens again its real oid differs from the sentinel, so L becomes true', () => {
        const recorded = baseState(K_ID, carried(), { ...NONE, unreadableSides: ['side.iris'] })
        expect(localState(K_ID, carried({ sides: new Map([['side.iris', filled(44)], ['side.hypa-vector', filled(5)]]) }))).not.toBe(recorded)
    })
})

describe('S3-LOCAL: the local state follows each part (guard)', () => {
    test('a side, an asset, an inlay and the manifest each change it', () => {
        const base = localState(K_ID, carried())
        expect(localState(K_ID, carried({ manifestOid: filled(90) }))).not.toBe(base)
        expect(localState(K_ID, carried({ assets: [{ key: 'literal.png', oid: filled(91), size: 4 }] }))).not.toBe(base)
        expect(localState(K_ID, carried({ inlays: [] }))).not.toBe(base)
        expect(localState(K_ID, carried({ sides: new Map([['side.iris', filled(4)]]) }))).not.toBe(base)
    })

    test('a permanent item with the same key as a carried one replaces it', () => {
        const twin: BucketItem = { key: 'literal.png', oid: filled(70), size: 4 }
        expect(baseState(K_ID, carried(), { ...NONE, assets: [twin] })).toBe(localState(K_ID, carried({ assets: [twin] })))
    })
})
