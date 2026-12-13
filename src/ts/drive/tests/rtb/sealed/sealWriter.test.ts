// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { nobleAead, webCryptoAead, type AeadBackend } from 'src/ts/drive/rtb/sealed/aead'
import { prepareSeal } from 'src/ts/drive/rtb/sealed/sealWriter'
import { seededBytes, sequenceRandom } from './sealedReference'

const PARAMS = { m: 8, t: 1, chunkSize: 64 }
const allZero = (bytes: Uint8Array) => bytes.every((byte) => byte === 0)

async function prepared() {
    const inner = nobleAead()
    const keys: Uint8Array[] = []
    const aead: AeadBackend = {
        ...inner,
        importKey: async (raw) => {
            const key = await inner.importKey(raw)
            keys.push(key as Uint8Array)
            return key
        },
    }
    const seal = await prepareSeal('password one', PARAMS, {
        random: sequenceRandom([seededBytes(32, 1), seededBytes(16, 2), seededBytes(12, 3), seededBytes(16, 4)]),
        kdf: async () => seededBytes(32, 9),
        aead,
    })
    // The second imported key is the payload key the sink would use.
    return { seal, payloadKey: keys[1] }
}

describe('PreparedSeal abandon', () => {
    test('with no sink taken it zeroes the payload key and sink() then throws', async () => {
        const { seal, payloadKey } = await prepared()
        expect(allZero(payloadKey)).toBe(false)
        seal.abandon()
        expect(allZero(payloadKey)).toBe(true)
        expect(() => seal.sink(() => undefined)).toThrow('abandoned')
    })

    test('a second abandon does not throw', async () => {
        const { seal } = await prepared()
        seal.abandon()
        expect(() => seal.abandon()).not.toThrow()
    })

    test('with a sink taken it poisons that sink and zeroes the key', async () => {
        const { seal, payloadKey } = await prepared()
        const sink = seal.sink(() => undefined)
        await sink.write(seededBytes(10, 5))
        seal.abandon()
        expect(allZero(payloadKey)).toBe(true)
        await expect(sink.write(seededBytes(1, 6))).rejects.toThrow('failed earlier')
        await expect(sink.finish()).rejects.toThrow('failed earlier')
    })
})

describe('the payload key hook (onPayloadKey)', () => {
    async function withHook(hook: (key: Uint8Array, header: Uint8Array, chunkSize: number) => void | Promise<void>, aead: AeadBackend = nobleAead()) {
        return await prepareSeal('password one', PARAMS, {
            random: sequenceRandom([seededBytes(32, 1), seededBytes(16, 2), seededBytes(12, 3), seededBytes(16, 4)]),
            kdf: async () => seededBytes(32, 9),
            aead,
            onPayloadKey: hook,
        })
    }

    test('the hook sees the raw key, the header and the chunk size once, and the key array is zero after prepareSeal', async () => {
        const seen: { key: Uint8Array, copy: string, header: Uint8Array, chunkSize: number }[] = []
        const seal = await withHook((key, header, chunkSize) => {
            seen.push({ key, copy: Buffer.from(key).toString('hex'), header: header.slice(), chunkSize })
        })
        expect(seen).toHaveLength(1)
        expect(seen[0].copy).toHaveLength(64)
        expect(allZero(Buffer.from(seen[0].copy, 'hex'))).toBe(false)
        expect(seen[0].chunkSize).toBe(PARAMS.chunkSize)
        expect(Buffer.from(seen[0].header).equals(Buffer.from(seal.header))).toBe(true)
        expect(allZero(seen[0].key)).toBe(true)
    })

    test('the key the hook was given is the payload key the sink seals with', async () => {
        const keys: Uint8Array[] = []
        const inner = nobleAead()
        const aead: AeadBackend = { ...inner, importKey: async (raw) => { const key = await inner.importKey(raw); keys.push(new Uint8Array(raw)); return key } }
        let given = ''
        await withHook((key) => { given = Buffer.from(key).toString('hex') }, aead)
        expect(given).toBe(Buffer.from(keys[1]).toString('hex'))
    })

    test('the WebCrypto payload key stays non-extractable', async () => {
        const inner = webCryptoAead()
        const imported: unknown[] = []
        const aead: AeadBackend = { ...inner, importKey: async (raw) => { const key = await inner.importKey(raw); imported.push(key); return key } }
        await withHook(() => undefined, aead)
        const payload = imported[1] as CryptoKey
        expect(payload.extractable).toBe(false)
        await expect(globalThis.crypto.subtle.exportKey('raw', payload)).rejects.toThrow()
    })

    test('a hook that rejects fails prepareSeal, and the key array is still zero', async () => {
        let held: Uint8Array | null = null
        await expect(withHook((key) => { held = key; throw new Error('the hook failed') })).rejects.toThrow('the hook failed')
        expect(held).not.toBeNull()
        expect(allZero(held as unknown as Uint8Array)).toBe(true)
    })

    test('without a hook nothing is handed out', async () => {
        const seal = await prepared()
        expect(seal.seal.header).toHaveLength(168)
    })
})