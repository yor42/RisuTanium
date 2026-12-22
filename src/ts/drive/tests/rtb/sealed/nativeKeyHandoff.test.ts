// @vitest-environment node
/**
 * The page's holder of a sealed file's payload key (#2506): `NativeKeyHandoff`. NP-K1 (the storage is the holder's, taken once,
 * wiped idempotently), NP-K5 (no serialization, cloning, enumeration or printing reaches the key), NP-K6 (the golden 5 handoff
 * carries the payload key of the committed vector file). All are guards of the new rule: the class does not exist on the base.
 */
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { inspect } from 'node:util'
import { afterEach, describe, expect, test } from 'vitest'
import { webCryptoAead } from 'src/ts/drive/rtb/sealed/aead'
import { openSealedRtb } from 'src/ts/drive/rtb/sealed/decryptingSource'
import { NativeKeyHandoff, overrideNativeKeyAllocationForTests } from 'src/ts/drive/rtb/sealed/nativeKeyHandoff'
import { rangeSourceOfBytes } from '../sparseSource'

const GEOMETRY = { outerSize: 96661, headerLen: 168, chunkSize: 4096, plainSize: 96109 }
const GOLDEN_DIR = resolve(process.env.RTB_GOLDENS_DIR ?? join(process.cwd(), 'src/ts/drive/tests/rtbGoldens'))
const VECTOR = JSON.parse(readFileSync(join(process.cwd(), 'src/ts/drive/tests/rtbGoldens/native-rtb/restore-sealed-golden5.json'), 'utf8')) as { payloadKeyHex: string }

/** 32 distinctive bytes that no geometry number or ordinary text can spell. */
const DISTINCT = Uint8Array.from({ length: 32 }, (_, i) => 0xc0 + i)

afterEach(() => {
    overrideNativeKeyAllocationForTests(null)
})

function held(): { handoff: NativeKeyHandoff, storage: Uint8Array } {
    let storage: Uint8Array | null = null
    overrideNativeKeyAllocationForTests(() => {
        storage = new Uint8Array(new ArrayBuffer(32))
        return storage
    })
    const handoff = new NativeKeyHandoff(DISTINCT, GEOMETRY)
    overrideNativeKeyAllocationForTests(null)
    return { handoff, storage: storage as unknown as Uint8Array }
}

/** The forms a key could leak in: hex, base64 and a decimal list. */
function keyForms(key: Uint8Array): string[] {
    return [Buffer.from(key).toString('hex'), Buffer.from(key).toString('base64'), Array.from(key).join(','), Array.from(key).join(', ')]
}

describe('NativeKeyHandoff custody (NP-K1)', () => {
    test('the handoff copies the key into its own storage and the caller keeps its bytes', () => {
        const source = DISTINCT.slice()
        const { handoff, storage } = held()
        expect(Array.from(storage)).toEqual(Array.from(DISTINCT))
        expect(storage.buffer.byteLength).toBe(32)
        expect(Array.from(source)).toEqual(Array.from(DISTINCT))
        handoff.wipe()
    })

    test('take returns that storage once, then null; wipe after a take zeroes nothing the caller holds', () => {
        const { handoff, storage } = held()
        const taken = handoff.take()
        expect(taken).toBe(storage)
        expect(handoff.take()).toBeNull()
        handoff.wipe()
        expect(Array.from(storage)).toEqual(Array.from(DISTINCT))
        storage.fill(0)
    })

    test('wipe zero-fills the storage, is idempotent, and leaves nothing to take', () => {
        const { handoff, storage } = held()
        handoff.wipe()
        expect(storage.every((byte) => byte === 0)).toBe(true)
        handoff.wipe()
        expect(handoff.take()).toBeNull()
    })

    test('a key that is not 32 bytes is refused', () => {
        expect(() => new NativeKeyHandoff(new Uint8Array(31), GEOMETRY)).toThrow(RangeError)
    })

    test('the geometry is public and is not secret', () => {
        const { handoff } = held()
        expect({ outer: handoff.outerSize, header: handoff.headerLen, chunk: handoff.chunkSize, plain: handoff.plainSize }).toEqual({ outer: 96661, header: 168, chunk: 4096, plain: 96109 })
        handoff.wipe()
    })
})

describe('no view of the handoff carries the key (NP-K5)', () => {
    test('JSON, structuredClone, enumeration, printing and inspection hold no key pattern, and no key property exists', () => {
        const { handoff } = held()
        const views: string[] = [
            JSON.stringify(handoff),
            JSON.stringify({ nativeSealed: handoff }),
            JSON.stringify(Object.entries(handoff)),
            JSON.stringify(Reflect.ownKeys(handoff).map(String)),
            JSON.stringify(Object.getOwnPropertyNames(handoff)),
            JSON.stringify(Object.getOwnPropertyDescriptors(handoff)),
            String(handoff),
            `${handoff}`,
            inspect(handoff, { showHidden: true, depth: 6 }),
            inspect({ nativeSealed: handoff }, { showHidden: true, depth: 6 }),
        ]
        try {
            const clone = structuredClone(handoff)
            views.push(JSON.stringify(clone), inspect(clone, { showHidden: true, depth: 6 }), JSON.stringify(Object.getOwnPropertyDescriptors(clone)))
        } catch (error) {
            views.push(String(error))
        }
        for (const view of views) {
            for (const form of keyForms(DISTINCT)) {
                expect(view).not.toContain(form)
            }
        }
        expect(Object.keys(handoff).sort()).toEqual(['chunkSize', 'headerLen', 'outerSize', 'plainSize'])
        expect('toJSON' in handoff).toBe(false)
        expect(Object.prototype.hasOwnProperty.call(NativeKeyHandoff.prototype, Symbol.toPrimitive)).toBe(false)
        handoff.wipe()
    })

    test('the storage never appears in an own value of the handoff', () => {
        const { handoff, storage } = held()
        for (const value of Object.values(handoff)) {
            expect(value).not.toBe(storage)
        }
        handoff.wipe()
    })
})

describe('the golden 5 handoff (NP-K6)', () => {
    test('openSealedRtb with keepNativeKey hands over exactly the payload key of the committed vector, with the file geometry', async () => {
        const sealed = new Uint8Array(readFileSync(join(GOLDEN_DIR, 'v1-sealed-small.rtb')))
        const opened = await openSealedRtb(rangeSourceOfBytes(sealed), { askPassword: async () => 'rtb-golden-pw', aead: webCryptoAead(), keepNativeKey: true })
        if (opened.kind !== 'open') {
            throw new Error(`the golden did not open: ${opened.class}`)
        }
        const handoff = opened.nativeKey
        expect(handoff).toBeDefined()
        expect({ outer: handoff!.outerSize, header: handoff!.headerLen, chunk: handoff!.chunkSize, plain: handoff!.plainSize }).toEqual({ outer: sealed.length, header: 168, chunk: 4096, plain: opened.source.size })
        const key = handoff!.take()
        expect(Buffer.from(key!).toString('hex')).toBe(VECTOR.payloadKeyHex)
        key!.fill(0)
    })

    test('without keepNativeKey no handoff exists', async () => {
        const sealed = new Uint8Array(readFileSync(join(GOLDEN_DIR, 'v1-sealed-small.rtb')))
        const opened = await openSealedRtb(rangeSourceOfBytes(sealed), { askPassword: async () => 'rtb-golden-pw', aead: webCryptoAead() })
        expect(opened.kind).toBe('open')
        expect(opened.kind === 'open' ? opened.nativeKey : 'ended').toBeUndefined()
    })
})
