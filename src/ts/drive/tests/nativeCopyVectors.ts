/**
 * Builder of the shared vectors of the native `.bin` import copy (`binGoldens/native-copy/vectors.bin` and
 * `vectors.json`). The producer-shaped entries are framed with the exporter's header layout and the database entry by `encodeRisuSaveLegacy`; a separately named section holds names
 * the exporter never writes. The expected plan and the expected import result are written out by hand below, so a
 * planner or an importer that drifts cannot make its own expectation drift with it. The suite test regenerates the bytes
 * from here and compares them with the committed files; `Agents/Tools/save-gen/nativeCopyVectors.harness.ts` writes them.
 */
import { createHash } from 'node:crypto'
import { encodeRisuSaveLegacy } from 'src/ts/storage/risuSave'
import type { Database } from 'src/ts/storage/database.svelte'

const encoder = new TextEncoder()

const HASH_A = 'a'.repeat(32) + 'b'.repeat(32)
const HASH_B = 'c'.repeat(32) + 'd'.repeat(32)
const HASH_PACK = 'e'.repeat(64)
const HASH_INLAY = 'f'.repeat(64)
const COLD_NAME = 'coldstorage_00000000-0000-4000-8000-0000000000a1.json'
const INLAY_NAME = `risu-inlay-${HASH_INLAY}-0.part`

/** Offset-sensitive bytes: period 251 is coprime with every power of two. */
function patterned(size: number, seed: number): Uint8Array {
    const out = new Uint8Array(size)
    for (let i = 0; i < size; i++) {
        out[i] = (i * 13 + seed) % 251
    }
    return out
}

function sha256(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex')
}

export type VectorSection = 'producer' | 'hand-placed'

export interface VectorEntry {
    /** The name bytes in the file, as text. */
    name: string
    /** The name the importer routes by: the file's name after `decodeEntryName` (a leading byte-order mark is dropped). */
    routingName: string
    section: VectorSection
    size: number
    sha256: string
}

/** What the planner answers for one entry; `key`, `compare` and `group` are present for an asset only. */
export interface VectorPlanRow {
    name: string
    kind: 'inlay' | 'tooLarge' | 'skip' | 'pack' | 'library' | 'asset'
    key?: string
    compare?: boolean
    group?: number
}

export interface Vectors {
    version: 1
    entries: VectorEntry[]
    /** The held store's listing for the plan with a judge. */
    held: { key: string, size: number }[]
    /** Entry names the page would leave out for size, in the plan only. */
    oversized: string[]
    /** The plan with the judge above, one row per entry in file order. */
    plan: VectorPlanRow[]
    /** The plan with no judge: every `compare` false, the same groups. */
    planNoJudge: VectorPlanRow[]
    /** The JS route over `vectors.bin`, no size flag, into a store that already holds the `heldPlanted` entries' bytes. */
    expected: {
        heldPlanted: string[]
        written: number
        present: number
        skipped: { name: string, reason: 'tooLarge' | 'invalidName' }[]
        /** Store key to sha256 of the bytes it ends up holding. */
        stored: Record<string, string>
    }
}

interface Spec {
    name: string
    section: VectorSection
    bytes: Uint8Array
    /** Whether the JS route stores it as an asset (the others are inlay, cold, pack, refused or the database). */
    stores: boolean
    /** Set only where the routing name differs from the file's name. */
    routing?: string
}

function specs(): Spec[] {
    return [
        { name: `${HASH_A}.png`, section: 'producer', bytes: patterned(300, 1), stores: true },
        { name: `${HASH_B}.webp`, section: 'producer', bytes: patterned(1024 * 1024 + 17, 2), stores: true },
        { name: INLAY_NAME, section: 'producer', bytes: patterned(120, 3), stores: false },
        { name: COLD_NAME, section: 'producer', bytes: encoder.encode('{"v":1}'), stores: false },
        { name: '﻿bom.png', section: 'hand-placed', bytes: patterned(40, 4), stores: true, routing: 'bom.png' },
        { name: 'café.png', section: 'hand-placed', bytes: patterned(50, 5), stores: true },
        { name: 'café.png', section: 'hand-placed', bytes: patterned(50, 6), stores: true },
        { name: 'Case.png', section: 'hand-placed', bytes: patterned(60, 7), stores: true },
        { name: 'case.png', section: 'hand-placed', bytes: patterned(60, 8), stores: true },
        { name: '.hidden.png', section: 'hand-placed', bytes: patterned(25, 9), stores: false },
        { name: `tp-${HASH_PACK}.png`, section: 'hand-placed', bytes: patterned(30, 10), stores: false },
        { name: 'listed-mismatch.png', section: 'hand-placed', bytes: patterned(70, 11), stores: true },
    ]
}

function databaseEntry(): Uint8Array {
    const database = { characters: [], personas: [], characterOrder: [], botPresets: [] } as unknown as Database
    return encodeRisuSaveLegacy(database, 'noCompression')
}

/** [u32 LE name length][name][u32 LE data length], as the container writes a header ( is the exporter's own copy; the import of this file's output proves the framing). */
function entryHeader(name: Uint8Array, dataLength: number): Uint8Array {
    const header = new Uint8Array(8 + name.length)
    const view = new DataView(header.buffer)
    view.setUint32(0, name.length, true)
    header.set(name, 4)
    view.setUint32(4 + name.length, dataLength, true)
    return header
}

function concat(parts: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
    let offset = 0
    for (const part of parts) {
        out.set(part, offset)
        offset += part.length
    }
    return out
}

export function buildVectorBin(): Uint8Array {
    const parts: Uint8Array[] = []
    for (const spec of specs()) {
        parts.push(entryHeader(encoder.encode(spec.name), spec.bytes.length), spec.bytes)
    }
    const database = databaseEntry()
    parts.push(entryHeader(encoder.encode('database.risudat'), database.length), database)
    return concat(parts)
}

/** The bytes of the entry with this name, for a test that plants a held value. */
export function vectorBytes(name: string): Uint8Array {
    const found = specs().find((spec) => spec.name === name)
    if (found === undefined) {
        throw new Error(`no vector entry named ${name}`)
    }
    return found.bytes
}

export function buildVectorJson(): Vectors {
    const all = specs()
    const database = databaseEntry()
    const entries: VectorEntry[] = all.map((spec) => ({ name: spec.name, section: spec.section, routingName: spec.routing ?? spec.name, size: spec.bytes.length, sha256: sha256(spec.bytes) }))
    entries.push({ name: 'database.risudat', routingName: 'database.risudat', section: 'producer', size: database.length, sha256: sha256(database) })
    const big = `${HASH_B}.webp`
    // Fold groups are dense in plan order over the asset rows only: the oversized entry takes none.
    const row = (name: string, group: number, compare: boolean): VectorPlanRow => ({ name, kind: 'asset', key: 'assets/' + name, compare, group })
    const planWith = (compares: { a?: boolean, nfc?: boolean, caseUpper?: boolean }): VectorPlanRow[] => [
        row(`${HASH_A}.png`, 0, compares.a ?? false),
        { name: big, kind: 'tooLarge' },
        { name: INLAY_NAME, kind: 'inlay' },
        { name: COLD_NAME, kind: 'skip' },
        row('bom.png', 1, false),
        row('café.png', 2, compares.nfc ?? false),
        row('café.png', 2, false),
        row('Case.png', 3, compares.caseUpper ?? false),
        row('case.png', 3, false),
        row('.hidden.png', 4, false),
        { name: `tp-${HASH_PACK}.png`, kind: 'pack' },
        row('listed-mismatch.png', 5, false),
        { name: 'database.risudat', kind: 'skip' },
    ]
    const heldPlanted = [`${HASH_A}.png`]
    const stored: Record<string, string> = {}
    for (const spec of all) {
        if (spec.stores) {
            stored['assets/' + (spec.routing ?? spec.name)] = sha256(spec.bytes)
        }
    }
    return {
        version: 1,
        entries,
        held: [
            { key: `assets/${HASH_A}.png`, size: 300 },
            { key: 'assets/café.png', size: 50 },
            { key: 'assets/Case.png', size: 60 },
            { key: 'assets/listed-mismatch.png', size: 69 },
        ],
        oversized: [big],
        plan: planWith({ a: true, nfc: true, caseUpper: true }),
        planNoJudge: planWith({}),
        expected: {
            heldPlanted,
            written: Object.keys(stored).length - heldPlanted.length,
            present: heldPlanted.length,
            skipped: [{ name: '.hidden.png', reason: 'invalidName' }],
            stored,
        },
    }
}

//#region padded vectors

/**
 * Where the targets of the native listing's header check sit in `buildPaddedVectorBin()`: each is interior, outside the first
 * and the last entry, and outside the first sixteen unsampled ordinals, so a rule of the check that is dropped leaves the
 * target unread even when the random sample takes its lowest candidates.
 */
export const PADDED_ORDINALS = {
    /** The first filler. */
    first: 0,
    /** Ordinals 1 to 16 are the sample of a random draw of 0; 17 to 20 are not sampled by it. */
    unsampledFrom: 17,
    unsampledTo: 20,
    /** A valid single-part inlay entry. */
    inlay: 21,
    /** The cold-storage unit `COLD_NAME`. */
    cold: 22,
    /** An asset named by 18 bytes, the length of the encryption marker's name. */
    short: 23,
    database: 24,
    /** Ordinals 25 and 26 are unsampled too; the last is the file's end. */
    last: 27,
} as const

export const PADDED_ENTRY_COUNT = 28

/** With `decoy`, the filler after the database (an unsampled ordinal) holds `PADDED_DECOY_PREFIX` bytes and then a whole database entry. */
export const PADDED_DECOY_ORDINAL = 25
export const PADDED_DECOY_PREFIX = 11

/** The id of the padded vector's inlay. */
export const PADDED_INLAY_ID = 'padded-vector-inlay'

/** The 18-byte asset name of `PADDED_ORDINALS.short`; `encryption.risudat` is 18 bytes too. */
export const PADDED_SHORT_NAME = 'abcdefghijklmn.png'

export interface PaddedEntry {
    name: string
    headerOffset: number
    nameLength: number
    dataLength: number
    headerLength: number
    bytes: Uint8Array
}

export interface PaddedVector {
    bin: Uint8Array
    entries: PaddedEntry[]
    /** The asset key and the sha256 of its bytes for every entry the JS route stores as an asset. */
    stored: Record<string, string>
}

function paddedInlayHash(): string {
    return createHash('sha256').update(Buffer.from(PADDED_INLAY_ID, 'utf16le')).digest('hex')
}

/** The padded vector's inlay entry: a one-part body in the format the inlay codec reads. */
function paddedInlayData(): Uint8Array {
    const body = patterned(64, 77)
    const header = encoder.encode(JSON.stringify({
        v: 1, id: PADDED_INLAY_ID, repr: 'blob', mime: 'image/x', fields: { name: PADDED_INLAY_ID, ext: 'bin', type: 'image' }, len: body.length, parts: 1,
    }))
    const data = new Uint8Array(4 + header.length + body.length)
    new DataView(data.buffer).setUint32(0, header.length, true)
    data.set(header, 4)
    data.set(body, 4 + header.length)
    return data
}

/** The name of the inlay entry in the padded vector. */
export function paddedInlayName(): string {
    return `risu-inlay-${paddedInlayHash()}-0.part`
}

function fillerName(ordinal: number): string {
    return `${createHash('sha256').update(`padded-filler-${ordinal}`).digest('hex')}.png`
}

/**
 * A 28-entry file framed as the exporter frames it, for the native listing's header check: producer-shaped filler assets
 * around an inlay part, a cold-storage unit, an 18-byte asset name and the database. `marker` names the 18-byte asset entry
 * `encryption.risudat`, as an account-sync backup carries that entry. `buildVectorBin` is not touched.
 */
export function buildPaddedVectorBin(options: { marker?: boolean, decoy?: boolean } = {}): PaddedVector {
    const rows: { name: string, bytes: Uint8Array, stores: boolean }[] = []
    for (let ordinal = 0; ordinal < PADDED_ENTRY_COUNT; ordinal++) {
        if (ordinal === PADDED_ORDINALS.inlay) {
            rows.push({ name: paddedInlayName(), bytes: paddedInlayData(), stores: false })
        } else if (ordinal === PADDED_ORDINALS.cold) {
            rows.push({ name: COLD_NAME, bytes: encoder.encode('{"v":1}'), stores: false })
        } else if (ordinal === PADDED_ORDINALS.short) {
            rows.push({ name: options.marker === true ? 'encryption.risudat' : PADDED_SHORT_NAME, bytes: patterned(33, 90), stores: options.marker !== true })
        } else if (ordinal === PADDED_ORDINALS.database) {
            rows.push({ name: 'database.risudat', bytes: databaseEntry(), stores: false })
        } else if (options.decoy === true && ordinal === PADDED_DECOY_ORDINAL) {
            // A filler whose body ends in a whole database entry: a framer that parses a header inside a body lists it.
            const inner = databaseEntry()
            rows.push({
                name: fillerName(ordinal),
                bytes: concat([patterned(PADDED_DECOY_PREFIX, 20 + ordinal), entryHeader(encoder.encode('database.risudat'), inner.length), inner]),
                stores: true,
            })
        } else {
            rows.push({ name: fillerName(ordinal), bytes: patterned(40 + ordinal, 20 + ordinal), stores: true })
        }
    }
    const parts: Uint8Array[] = []
    const entries: PaddedEntry[] = []
    const stored: Record<string, string> = {}
    let at = 0
    for (const row of rows) {
        const nameBytes = encoder.encode(row.name)
        const header = entryHeader(nameBytes, row.bytes.length)
        entries.push({ name: row.name, headerOffset: at, nameLength: nameBytes.length, dataLength: row.bytes.length, headerLength: header.length, bytes: row.bytes })
        parts.push(header, row.bytes)
        at += header.length + row.bytes.length
        if (row.stores) {
            stored['assets/' + row.name] = sha256(row.bytes)
        }
    }
    return { bin: concat(parts), entries, stored }
}

//#endregion
