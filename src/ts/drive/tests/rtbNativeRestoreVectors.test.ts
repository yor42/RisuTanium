// @vitest-environment node
/**
 * The restore vector of the native `.rtb` route (#2506, stage S0): `rtbGoldens/native-rtb/restore-sealed-golden5.json`, the
 * payload key and the geometry of the committed sealed golden 5, derived by the product's own `openSealedRtb` with a recording
 * AEAD backend. The recorder copies the argument of every `importKey`; the first call carries the key-encryption key, the last
 * one the 32-byte payload key (`payloadKey(master, fixed)`), which is what a native reader needs to decrypt the chunks.
 *
 * V-S0 is a compatibility guard that passes before and after: it compares a fresh derivation with the committed file. The file
 * is written only when `RTB_NATIVE_GOLDENS_OUT` names a directory:
 * `RTB_NATIVE_GOLDENS_OUT=src/ts/drive/tests/rtbGoldens/native-rtb node node_modules/vitest/vitest.mjs run src/ts/drive/tests/rtbNativeRestoreVectors.test.ts`
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { webCryptoAead, type AeadBackend } from 'src/ts/drive/rtb/sealed/aead'
import { openSealedRtb } from 'src/ts/drive/rtb/sealed/decryptingSource'
import { FIXED_LEN, parseFixedPart } from 'src/ts/drive/rtb/sealed/format'
import { rangeSourceOfBytes } from './rtb/sparseSource'

const GOLDEN_DIR = 'src/ts/drive/tests/rtbGoldens/native-rtb'
const SEALED_PATH = resolve(process.env.RTB_GOLDENS_DIR ?? join(process.cwd(), 'src/ts/drive/tests/rtbGoldens'), 'v1-sealed-small.rtb')
const GOLDEN_PASSWORD = 'rtb-golden-pw'
const FILE = 'restore-sealed-golden5.json'
const GENERATE_DIR = process.env.RTB_NATIVE_GOLDENS_OUT ?? null

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex')
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

interface RestoreVector {
    version: 1
    file: string
    password: string
    payloadKeyHex: string
    headerLen: number
    chunkSize: number
    plaintextSize: number
    outerSize: number
    headerPrefixSha256: string
}

interface Derived {
    vector: RestoreVector
    keks: Uint8Array[]
    imported: Uint8Array[]
}

async function derive(): Promise<Derived> {
    const outerBytes = new Uint8Array(readFileSync(SEALED_PATH))
    const imported: Uint8Array[] = []
    const real = webCryptoAead()
    const recording: AeadBackend = {
        name: real.name,
        async importKey(raw) {
            imported.push(Uint8Array.from(raw))
            return await real.importKey(raw)
        },
        seal: (key, nonce, plaintext, aad) => real.seal(key, nonce, plaintext, aad),
        open: (key, nonce, sealed, aad) => real.open(key, nonce, sealed, aad),
    }
    const opened = await openSealedRtb(rangeSourceOfBytes(outerBytes), { askPassword: async () => GOLDEN_PASSWORD, aead: recording })
    if (opened.kind !== 'open') {
        throw new Error(`the golden did not open: ${opened.class} (${opened.detail})`)
    }
    const fixed = parseFixedPart(outerBytes.subarray(0, FIXED_LEN), outerBytes.length)
    if (fixed.kind !== 'ok') {
        throw new Error(`the golden header did not parse: ${fixed.row}`)
    }
    const payloadKey = imported[imported.length - 1]
    return {
        vector: {
            version: 1,
            file: 'v1-sealed-small.rtb',
            password: GOLDEN_PASSWORD,
            payloadKeyHex: hex(payloadKey),
            headerLen: fixed.value.headerLen,
            chunkSize: fixed.value.chunkSize,
            plaintextSize: opened.source.size,
            outerSize: outerBytes.length,
            headerPrefixSha256: sha256(outerBytes.subarray(0, FIXED_LEN)),
        },
        keks: imported.slice(0, -1),
        imported,
    }
}

function committed(): RestoreVector {
    return JSON.parse(readFileSync(join(GOLDEN_DIR, FILE), 'utf8')) as RestoreVector
}

describe('the restore vector of the native .rtb route (sealed golden 5)', () => {
    test('the generator writes the vector when asked, and never compares then', async () => {
        if (GENERATE_DIR === null) {
            return
        }
        mkdirSync(GENERATE_DIR, { recursive: true })
        writeFileSync(join(GENERATE_DIR, FILE), JSON.stringify((await derive()).vector, null, 2) + '\n')
    })

    test('V-S0: the committed vector equals a fresh derivation, and the key is the payload key, not the KEK', async () => {
        if (GENERATE_DIR !== null) {
            return
        }
        const fresh = await derive()
        expect(committed()).toEqual(fresh.vector)
        expect(fresh.imported.length).toBe(2)
        const payloadKey = fresh.imported[fresh.imported.length - 1]
        expect(payloadKey.length).toBe(32)
        expect(fresh.vector.payloadKeyHex).toMatch(/^[0-9a-f]{64}$/)
        for (const kek of fresh.keks) {
            expect(hex(kek)).not.toBe(fresh.vector.payloadKeyHex)
        }
        expect(fresh.vector.headerLen).toBeGreaterThan(FIXED_LEN)
        expect(fresh.vector.outerSize).toBeGreaterThan(fresh.vector.plaintextSize)
    })
})
