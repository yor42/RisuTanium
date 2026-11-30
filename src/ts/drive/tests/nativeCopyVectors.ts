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
    kind: 'inlay' | 'tooLarge' | 'skip' | 'pack' | 'asset'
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
