// @vitest-environment node
/**
 * The cross-language fixture of the native `.rtb` route: `rtbGoldens/native-rtb/vectors.json`, read by this file and by the
 * Rust test `r9_native_job_reproduces_the_page_route_fixture` (src-tauri/src/rtb_native.rs), which rebuilds the same file
 * from the same inputs and must reproduce its SHA-256 byte for byte.
 *
 * T9 (`headers`): the page's own local and descriptor headers around the 4 GiB offset and the CRC check value.
 * X1 (`export`): a page-route mini export (fixed clock and key environment, `vectorRandom`, chunk size 64, buffer limit 64,
 * bodies of 0, 63, 64, 65 and 300 bytes and one asset the native side cannot read). It records the bytes before the asset
 * section (`prefixHex`), the bodies, the bytes after it (`suffixHex`) and the SHA-256 of the plain and the sealed file.
 *
 * Both are compatibility guards that pass before and after. They compare only; the fixture is written only when
 * `RTB_NATIVE_GOLDENS_OUT` names a directory:
 * `RTB_NATIVE_GOLDENS_OUT=src/ts/drive/tests/rtbGoldens/native-rtb node node_modules/vitest/vitest.mjs run src/ts/drive/tests/rtbNativeVectors.test.ts`
 *
 * A failure of this test after a change that touched only the TypeScript builders means the fixture must be regenerated with
 * the command above; the Rust test R9 run against the regenerated fixture then decides whether the native side still
 * produces the page route's bytes. Regenerating without running R9 proves nothing.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import type { KeyEnv } from 'src/ts/storage/store2/format/keys'
import { assetEntryName } from 'src/ts/drive/rtb/assetName'
import { CRC32_INIT, crc32Final, crc32Update } from 'src/ts/drive/rtb/crc32Running'
import { webCryptoAead } from 'src/ts/drive/rtb/sealed/aead'
import { prepareSeal } from 'src/ts/drive/rtb/sealed/sealWriter'
import { writeRtb } from 'src/ts/drive/rtb/rtbWriter'
import { buildDescriptor, buildLocalHeader, dosStamp, type EntryRecord } from 'src/ts/drive/rtb/zip64Format'
import { vectorRandom, VECTOR_INPUT } from './rtb/sealed/sealedReference'

const GOLDEN_DIR = 'src/ts/drive/tests/rtbGoldens/native-rtb'
const GENERATE_DIR = process.env.RTB_NATIVE_GOLDENS_OUT ?? null

const CREATED = Date.UTC(2024, 1, 3, 4, 5, 6)
const ENV: KeyEnv = { random: (n) => Uint8Array.from({ length: n }, (_, i) => (i * 11 + 5) & 255), now: () => CREATED }
const BUFFER_LIMIT = 64
const SIZES = [0, 63, 64, 65, 300]
const MISSING_KEY = 'assets/missing.bin'

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex')
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

/** Deterministic bodies: no clock, no randomness. */
function bodyOf(size: number, seed: number): Uint8Array {
    const out = new Uint8Array(size)
    let state = (seed * 2654435761) >>> 0 || 1
    for (let i = 0; i < size; i++) {
        state ^= state << 13
        state >>>= 0
        state ^= state >>> 17
        state ^= state << 5
        state >>>= 0
        out[i] = state & 0xff
    }
    return out
}

function crcOf(bytes: Uint8Array): number {
    return crc32Final(crc32Update(CRC32_INIT, bytes))
}

const ASSETS = SIZES.map((size, index) => ({ key: `assets/f${index}.bin`, body: bodyOf(size, index + 1) }))

//#region headers (T9)

const HEADER_DOS = { time: 0x5678, date: 0x1234 }
const HEADER_NAME = 'a/k1'
const HEADER_BODY = new TextEncoder().encode('hello')
const HEADER_OFFSETS = [0x1234, 0xFFFFFFFE, 0xFFFFFFFF, 2 ** 32]

function headerRecord(form: 'local' | 'descriptor', offset: number): EntryRecord {
    const local = form === 'local'
    return {
        nameBytes: new TextEncoder().encode(HEADER_NAME),
        method: 0,
        form,
        offset,
        dos: HEADER_DOS,
        crc: local ? crcOf(HEADER_BODY) : 0,
        compressedSize: local ? HEADER_BODY.length : 0,
        uncompressedSize: local ? HEADER_BODY.length : 0,
    }
}

function buildHeaders() {
    return {
        dos: HEADER_DOS,
        name: HEADER_NAME,
        bodyHex: hex(HEADER_BODY),
        bodyCrc: crcOf(HEADER_BODY),
        checkCrc: hex(Uint8Array.from(Buffer.from(crcOf(new TextEncoder().encode('123456789')).toString(16).padStart(8, '0'), 'hex'))),
        local: HEADER_OFFSETS.map((offset) => ({ offset, hex: hex(buildLocalHeader(headerRecord('local', offset), false)) })),
        descriptor: HEADER_OFFSETS.map((offset) => ({ offset, hex: hex(buildLocalHeader(headerRecord('descriptor', offset), false)) })),
        descriptorRecordHex: hex(buildDescriptor(crcOf(HEADER_BODY), HEADER_BODY.length, HEADER_BODY.length)),
    }
}

//#endregion

//#region export (X1)

async function* iterate<T>(items: readonly T[]): AsyncGenerator<T> {
    for (const item of items) {
        yield item
    }
}

async function* once(bytes: Uint8Array): AsyncGenerator<Uint8Array> {
    yield bytes
}

/** The page route's plain file, with the byte positions where its asset section starts and ends. */
async function pagePlainFile(): Promise<{ bytes: Uint8Array, plainStart: number, plainEnd: number }> {
    const parts: Uint8Array[] = []
    let length = 0
    let plainStart = -1
    let plainEnd = -1
    const assets = async function* () {
        plainStart = length
        for (const asset of ASSETS) {
            yield { key: asset.key.slice('assets/'.length), size: asset.body.length, body: once(asset.body) }
        }
        plainEnd = length
    }
    await writeRtb({
        sink: { write: (chunk) => { parts.push(chunk.slice()); length += chunk.length } },
        bufferLimit: BUFFER_LIMIT,
        clock: () => CREATED,
        keyEnv: ENV,
        writer: { app: 'risutanium', version: '1.0.0', build: 'test' },
        late: () => ({
            source: { device: { label: 'pc', platform: 'web' }, committedAt: CREATED - 1000, unsavedExcluded: false },
            omitted: [{ kind: 'asset', name: MISSING_KEY.slice('assets/'.length), reason: 'unreadable' }],
        }),
        store2: { units: iterate([]), root: ['t0', 40, 7], req: [], refs: [] },
        assets: assets(),
    })
    return { bytes: new Uint8Array(Buffer.concat(parts)), plainStart, plainEnd }
}

async function sealedFile(plain: Uint8Array): Promise<{ sealed: Uint8Array, keyHex: string, headerHex: string }> {
    let keyHex = ''
    const seal = await prepareSeal(VECTOR_INPUT.password, { m: VECTOR_INPUT.m, t: VECTOR_INPUT.t, chunkSize: VECTOR_INPUT.C }, {
        random: vectorRandom(),
        aead: webCryptoAead(),
        onPayloadKey: (key) => { keyHex = hex(key) },
    })
    const parts: Uint8Array[] = []
    const sink = seal.sink((chunk) => { parts.push(chunk.slice()) })
    await sink.write(plain)
    await sink.finish()
    return { sealed: new Uint8Array(Buffer.concat(parts)), keyHex, headerHex: hex(seal.header) }
}

async function buildExport() {
    const plain = await pagePlainFile()
    const sealed = await sealedFile(plain.bytes)
    return {
        plainStart: plain.plainStart,
        prefixHex: hex(plain.bytes.subarray(0, plain.plainStart)),
        assets: ASSETS.map((asset) => ({ key: asset.key, name: assetEntryName(asset.key.slice('assets/'.length)), bodyHex: hex(asset.body) })),
        missingKey: MISSING_KEY,
        suffixHex: hex(plain.bytes.subarray(plain.plainEnd)),
        keyHex: sealed.keyHex,
        headerHex: sealed.headerHex,
        chunkSize: VECTOR_INPUT.C,
        bufferLimit: BUFFER_LIMIT,
        dos: dosStamp(CREATED),
        plainLength: plain.bytes.length,
        sealedLength: sealed.sealed.length,
        plainSha256: sha256(plain.bytes),
        sealedSha256: sha256(sealed.sealed),
    }
}

//#endregion

interface Fixture {
    version: 1
    headers: ReturnType<typeof buildHeaders>
    export: Awaited<ReturnType<typeof buildExport>>
}

async function build(): Promise<Fixture> {
    return { version: 1, headers: buildHeaders(), export: await buildExport() }
}

function committed(): Fixture {
    return JSON.parse(readFileSync(join(GOLDEN_DIR, 'vectors.json'), 'utf8')) as Fixture
}

describe('the cross-language fixture of the native .rtb route', () => {
    test('the generator writes the fixture when asked, and never compares then', async () => {
        if (GENERATE_DIR === null) {
            return
        }
        mkdirSync(GENERATE_DIR, { recursive: true })
        writeFileSync(join(GENERATE_DIR, 'vectors.json'), JSON.stringify(await build(), null, 2) + '\n')
    })

    test('T9: the page headers equal the committed headers at every boundary offset', async () => {
        if (GENERATE_DIR !== null) {
            return
        }
        const fixture = committed()
        expect(buildHeaders()).toEqual(fixture.headers)
        // The check value of the CRC every reader and the native side share.
        expect(fixture.headers.checkCrc).toBe('cbf43926')
        const byOffset = new Map(fixture.headers.local.map((entry) => [entry.offset, entry.hex]))
        // A local header at or above 0xFFFFFFFF needs version 45 and no extra; below it version 20.
        expect(byOffset.get(0xFFFFFFFE)?.slice(8, 12)).toBe('1400')
        expect(byOffset.get(0xFFFFFFFF)?.slice(8, 12)).toBe('2d00')
        expect(byOffset.get(2 ** 32)?.slice(8, 12)).toBe('2d00')
        for (const entry of fixture.headers.descriptor) {
            expect(entry.hex.slice(8, 12)).toBe('2d00')
        }
    })

    test('X1: the page route reproduces the committed export vectors', async () => {
        if (GENERATE_DIR !== null) {
            return
        }
        const fixture = committed()
        const built = await buildExport()
        expect(built).toEqual(fixture.export)
        // The recorded pieces are consistent with the hashes: the prefix ends where the asset section starts.
        expect(fixture.export.prefixHex.length / 2).toBe(fixture.export.plainStart)
        expect(fixture.export.assets.map((asset) => asset.bodyHex.length / 2)).toEqual(SIZES)
        expect(fixture.export.sealedLength).toBe(fixture.export.headerHex.length / 2 + fixture.export.plainLength + Math.ceil(fixture.export.plainLength / fixture.export.chunkSize) * 16)
    })
})
