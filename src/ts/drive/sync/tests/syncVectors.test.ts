// @vitest-environment node
/**
 * S2-VEC, the page half. This side produces the `ts` section of `syncVectors.json` (keys,
 * oids and ids the Rust side must reproduce) and opens every envelope, the pack and the index
 * of the `rust` section, which Rust writes. Each producer regenerates its section in an
 * ordinary run and compares decoded values with the committed file; the file is written
 * only under `SYNC_VECTORS_WRITE=1`, so a CRLF checkout cannot fail the check.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { id32FromText, id32ToText, indexId32, oidOf, rootId32 } from '../objectIds'
import { deriveSyncKeys, wipeSyncKeys } from '../syncKeys'
import {
    KIND_INDEX,
    KIND_ROOT,
    chunkNonce,
    classifyEntry,
    classifyHeader,
    fromHex,
    hex,
    openInPack,
    openIndex,
    openPackObject,
    openSelf,
    type Entry,
} from './envelopeOpen'

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
type Obj = { [key: string]: Json }

const here = path.dirname(fileURLToPath(import.meta.url))
const VECTORS = path.join(here, 'syncVectors.json')

function sorted(value: Json): Json {
    if (Array.isArray(value)) {
        return value.map(sorted)
    }
    if (value !== null && typeof value === 'object') {
        const out: Obj = {}
        for (const key of Object.keys(value).sort()) {
            out[key] = sorted(value[key])
        }
        return out
    }
    return value
}

function readVectors(): Obj {
    return JSON.parse(readFileSync(VECTORS, 'utf8')) as Obj
}

function asObj(value: Json | undefined): Obj {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('an object was expected')
    }
    return value
}

function asArr(value: Json | undefined): Json[] {
    if (!Array.isArray(value)) {
        throw new Error('an array was expected')
    }
    return value
}

const str = (value: Json | undefined): string => {
    if (typeof value !== 'string') {
        throw new Error('a string was expected')
    }
    return value
}

const num = (value: Json | undefined): number => {
    if (typeof value !== 'number') {
        throw new Error('a number was expected')
    }
    return value
}

function entryOf(json: Json | undefined): Entry {
    const e = asObj(json)
    return { oid: fromHex(str(e.oid)), offset: num(e.offset), len: num(e.len), plainLen: num(e.plainLen), chunkSize: num(e.chunkSize), kind: num(e.kind) }
}

function pattern(len: number, seed: number): Uint8Array {
    return Uint8Array.from({ length: len }, (_, i) => (seed + i * 7) & 0xff)
}

/** The inputs and results the Rust side reproduces. */
function buildTsSection(): Obj {
    const fk = Uint8Array.from({ length: 32 }, (_, i) => 0x40 + i)
    const folderId = 'tsvectorfolder0000000000ab'
    const keys = deriveSyncKeys(fk, folderId)
    const samples: ReadonlyArray<readonly [number, Uint8Array]> = [
        [1, new Uint8Array(0)],
        [2, pattern(1, 3)],
        [3, pattern(100, 5)],
        [8, pattern(1000, 9)],
    ]
    const snapId = 'tssnapshot0000000000000000'
    const packId = 'tspack0000000000000000ab12'
    const section: Obj = {
        folderId,
        fk: hex(fk),
        keys: { id: hex(keys.id), enc: hex(keys.enc), commit: hex(keys.commit) },
        oids: samples.map(([kind, plain]) => {
            const oid = oidOf(keys.id, kind, plain)
            return { kind, plain: hex(plain), oid: hex(oid), oidText: id32ToText(oid) }
        }),
        rootId: { snapId, id32: hex(rootId32(keys.id, snapId)) },
        indexId: { packId, id32: hex(indexId32(keys.id, packId)) },
    }
    wipeSyncKeys(keys)
    return section
}

describe('S2-VEC producer (ts section)', () => {
    test('the ts section regenerates equal to the committed one', () => {
        const built = sorted(buildTsSection())
        if (process.env.SYNC_VECTORS_WRITE === '1') {
            let whole: Obj = {}
            try {
                whole = readVectors()
            } catch {
                whole = {}
            }
            whole.ts = built
            writeFileSync(VECTORS, `${JSON.stringify(sorted(whole), null, 2)}\n`)
        }
        expect(readVectors().ts).toEqual(built)
    })
})

describe('S2-VEC consumer (rust section)', () => {
    const rust = asObj(readVectors().rust)
    const fk = fromHex(str(rust.fk))
    const folderId = str(rust.folderId)
    const keys = deriveSyncKeys(fk, folderId)

    test('TS derives the keys and ids Rust recorded', () => {
        const recorded = asObj(rust.keys)
        expect(hex(keys.id)).toBe(str(recorded.id))
        expect(hex(keys.enc)).toBe(str(recorded.enc))
        expect(hex(keys.commit)).toBe(str(recorded.commit))
        const root = asObj(rust.rootId)
        expect(hex(rootId32(keys.id, str(root.snapId)))).toBe(str(root.id32))
        const index = asObj(rust.indexId)
        expect(hex(indexId32(keys.id, str(index.packId)))).toBe(str(index.id32))
    })

    test('TS opens every Rust envelope, in-pack and self-describing', async () => {
        const envelopes = asArr(rust.envelopes)
        expect(envelopes.length).toBeGreaterThanOrEqual(8)
        for (const raw of envelopes) {
            const e = asObj(raw)
            const bytes = fromHex(str(e.bytes))
            const opened = e.form === 'root'
                ? await openSelf(keys, KIND_ROOT, rootId32(keys.id, str(e.snapId)), bytes)
                : await openInPack(keys, entryOf(e.entry), bytes)
            expect(opened.kind, str(e.name)).toBe('ok')
            if (opened.kind === 'ok') {
                expect(hex(opened.value), str(e.name)).toBe(str(e.plain))
            }
        }
    })

    test('TS opens the Rust pack and its index, object by object', async () => {
        const pack = asObj(rust.pack)
        const packId = str(pack.packId)
        const rtp = fromHex(str(pack.rtp))
        const index = await openIndex(keys, packId, fromHex(str(pack.rti)))
        expect(index.kind).toBe('ok')
        if (index.kind !== 'ok') {
            return
        }
        expect(index.value.packLen).toBe(rtp.length)
        expect(index.value.entries).toEqual(asArr(pack.entries).map(entryOf))
        const objects = asArr(pack.objects)
        expect(objects.length).toBe(index.value.entries.length)
        for (let i = 0; i < objects.length; i++) {
            const opened = await openPackObject(keys, index.value, rtp, i)
            expect(opened.kind).toBe('ok')
            if (opened.kind === 'ok') {
                expect(hex(opened.value)).toBe(str(asObj(objects[i]).plain))
            }
        }
    })

    test('the header and entry tables classify the same in both languages', () => {
        for (const raw of asArr(rust.headers)) {
            const c = asObj(raw)
            expect(classifyHeader(fromHex(str(c.bytes)), num(c.fileKind)), str(c.name)).toEqual({ class: str(c.class), row: str(c.row) })
        }
        for (const raw of asArr(rust.entryCases)) {
            const c = asObj(raw)
            expect(classifyEntry(entryOf(c.entry)), str(c.name)).toEqual({ class: str(c.class), row: str(c.row) })
        }
    })

    test('every header byte of a Rust root, and a renamed root, is refused', async () => {
        const root = asObj(asArr(rust.envelopes).map(asObj).find(e => e.name === 'root-192'))
        const bytes = fromHex(str(root.bytes))
        const id = rootId32(keys.id, str(root.snapId))
        for (let at = 0; at < 68; at++) {
            const cut = bytes.slice()
            cut[at] ^= 1
            expect((await openSelf(keys, KIND_ROOT, id, cut)).kind, `byte ${at}`).toBe('refused')
        }
        const renamed = await openSelf(keys, KIND_ROOT, rootId32(keys.id, 'tssnapshot0000000000000001'), bytes)
        expect(renamed).toEqual({ kind: 'refused', class: 'damaged', row: 'id' })
        const asIndex = await openSelf(keys, KIND_INDEX, id, bytes)
        expect(asIndex).toMatchObject({ kind: 'refused', row: 'kind-file' })
    })

    test('a flipped body byte, a swapped chunk and a cut tail of an in-pack envelope are refused', async () => {
        const e = asObj(asArr(rust.envelopes).map(asObj).find(x => x.name === 'in-pack-192'))
        const entry = entryOf(e.entry)
        const bytes = fromHex(str(e.bytes))
        const flipped = bytes.slice()
        flipped[20] ^= 1
        expect(await openInPack(keys, entry, flipped)).toMatchObject({ kind: 'refused', row: 'auth' })
        const swapped = bytes.slice()
        swapped.set(bytes.subarray(16 + 80, 16 + 160), 16)
        swapped.set(bytes.subarray(16, 16 + 80), 16 + 80)
        expect(await openInPack(keys, entry, swapped)).toMatchObject({ kind: 'refused', row: 'auth' })
        expect((await openInPack(keys, entry, bytes.slice(0, bytes.length - 1))).kind).toBe('refused')
        expect(await openInPack(keys, { ...entry, chunkSize: 128 }, bytes)).toMatchObject({ kind: 'refused' })
        expect(await openInPack(keys, { ...entry, kind: entry.kind === 1 ? 2 : 1 }, bytes)).toMatchObject({ kind: 'refused', row: 'auth' })
    })
})

describe('ids and nonces', () => {
    test('the chunk nonce is big-endian with the last flag', () => {
        expect(Array.from(chunkNonce(1, true))).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1])
        expect(Array.from(chunkNonce(0x0102, false))).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 0])
    })

    test('oid text is canonical only', () => {
        const id = Uint8Array.from({ length: 32 }, (_, i) => (i * 37 + 5) & 0xff)
        const text = id32ToText(id)
        expect(text).toHaveLength(52)
        expect(Array.from(id32FromText(text) ?? [])).toEqual(Array.from(id))
        const last = text[51]
        const value = parseInt(last, 32) | 1
        const loose = text.slice(0, 51) + value.toString(32)
        expect(loose).not.toBe(text)
        expect(id32FromText(loose)).toBeNull()
        expect(id32FromText(text.toUpperCase())).toBeNull()
        expect(id32FromText(text.slice(0, 51))).toBeNull()
        expect(id32FromText(`${text}0`)).toBeNull()
    })

    test('the three id domains differ for one input', () => {
        const kId = new Uint8Array(32).fill(7)
        const id = 'tssnapshot0000000000000000'
        expect(hex(rootId32(kId, id))).not.toBe(hex(indexId32(kId, id)))
    })
})
