/**
 * The release build's check of the native listing against the page's own file (`src/ts/drive/nativeListingCheck.ts`): which
 * headers are re-read (`headerCheckOrdinals`) and how each is compared with its listed row (`checkListedHeaders`). The files
 * are framed here as the exporter frames them: name length, name, data length, data. Every case is a unit proof of the
 * module alone; the route tests prove it is wired into the restore.
 */
import { describe, test, expect } from 'vitest'
import { BACKUP_INDEX_SHORT_NAME_BYTES, type BinFile } from '../backupContainer'
import { inlayEntryName } from '../inlayBackupCodec'
import { NATIVE_HEADER_SAMPLES, checkListedHeaders, headerCheckOrdinals, nativeSampleRandom, type ListedHeader } from '../nativeListingCheck'

const encoder = new TextEncoder()

interface Spec {
    /** The name bytes in the file. */
    raw: Uint8Array
    /** The name the importer routes by, which the listing's row carries. */
    routing: string
    data: number
}

function named(name: string, data = 10): Spec {
    return { raw: encoder.encode(name), routing: name, data }
}

/** A producer-shaped asset name: 64 hex digits and an extension, 68 bytes. */
function filler(ordinal: number): string {
    return `${ordinal.toString(16).padStart(64, '0')}.png`
}

const HASH_A = 'a'.repeat(64)
const HASH_B = 'a'.repeat(63) + 'b'
const COLD_A = 'coldstorage_00000000-0000-4000-8000-0000000000a1.json'
const COLD_B = 'coldstorage_00000000-0000-4000-8000-0000000000b2.json'

function u32(value: number): Uint8Array {
    const out = new Uint8Array(4)
    new DataView(out.buffer).setUint32(0, value, true)
    return out
}

/** The framed bytes of `specs` and the rows an honest listing of them holds. */
function frame(specs: readonly Spec[]): { bytes: Uint8Array, rows: ListedHeader[] } {
    const parts: Uint8Array[] = []
    const rows: ListedHeader[] = []
    let at = 0
    for (const spec of specs) {
        const body = new Uint8Array(spec.data).map((_, i) => (i * 7 + 1) % 251)
        rows.push({ headerOffset: at, nameLength: spec.raw.length, dataLength: spec.data, headerLength: 8 + spec.raw.length, name: spec.routing })
        parts.push(u32(spec.raw.length), spec.raw, u32(spec.data), body)
        at += 8 + spec.raw.length + spec.data
    }
    const bytes = new Uint8Array(at)
    let write = 0
    for (const part of parts) {
        bytes.set(part, write)
        write += part.length
    }
    return { bytes, rows }
}

/** 40 entries: ordinal 20 the database, 22 a cold unit, 23 an 18-byte asset, 25 an inlay part, the rest 68-byte assets. */
function baseSpecs(): Spec[] {
    return Array.from({ length: 40 }, (_, ordinal) => {
        switch (ordinal) {
            case 20: return named('database.risudat')
            case 22: return named(COLD_A)
            case 23: return named('abcdefghijklmn.png')
            case 25: return named(inlayEntryName(HASH_A, 0))
            default: return named(filler(ordinal))
        }
    })
}

function fileOf(bytes: Uint8Array): File {
    return new File([bytes as unknown as Uint8Array<ArrayBuffer>], 'scratch.bin')
}

/** The file with a log of every slice's start. */
function logged(file: File): { file: BinFile, starts: number[] } {
    const starts: number[] = []
    return { starts, file: { size: file.size, slice: (start, end) => { starts.push(start); return file.slice(start, end) } } }
}

function listedRow(name: string): ListedHeader {
    const nameLength = encoder.encode(name).length
    return { headerOffset: 0, nameLength, dataLength: 0, headerLength: 8 + nameLength, name }
}

describe('headerCheckOrdinals: which headers are re-read', () => {
    /** 40 rows: 0 and 39 the ends, 10 database, 11 cold, 12 inlay, 13 a 64-byte name, 30 a 65-byte name, the rest 68-byte assets. */
    function rows(): ListedHeader[] {
        return Array.from({ length: 40 }, (_, ordinal) => {
            switch (ordinal) {
                case 10: return listedRow('database.risudat')
                case 11: return listedRow(COLD_A)
                case 12: return listedRow(inlayEntryName(HASH_A, 0))
                case 13: return listedRow('b'.repeat(BACKUP_INDEX_SHORT_NAME_BYTES))
                case 30: return listedRow('c'.repeat(BACKUP_INDEX_SHORT_NAME_BYTES + 1))
                default: return listedRow(filler(ordinal))
            }
        })
    }

    test('the first and last entry, every short name and every inlay part are always taken; a draw of 0 adds the 16 lowest others', () => {
        const fixed = [0, 10, 11, 12, 13, 39]
        const lowest = [1, 2, 3, 4, 5, 6, 7, 8, 9, 14, 15, 16, 17, 18, 19, 20]
        expect(NATIVE_HEADER_SAMPLES).toBe(16)
        expect(headerCheckOrdinals(rows(), () => 0)).toEqual([...fixed, ...lowest].sort((a, b) => a - b))
    })

    test('a 64-byte name is a short name and a 65-byte name is not', () => {
        for (const draw of [0, 0.999999]) {
            const taken = headerCheckOrdinals(rows(), () => draw)
            expect(taken).toContain(13)
            expect(taken).not.toContain(30)
        }
    })

    test('the random part follows the injected draw: a draw near 1 takes the last remaining ordinal first, then the lowest ones (partial Fisher-Yates)', () => {
        const fixed = [0, 10, 11, 12, 13, 39]
        // The remaining ordinals ascending: 1-9 and 14-38. A draw of ~1 picks 38, then each next step picks the element the swap left at the end: 1, 2, ... in order.
        const picked = [38, 1, 2, 3, 4, 5, 6, 7, 8, 9, 14, 15, 16, 17, 18, 19]
        expect(headerCheckOrdinals(rows(), () => 0.999999)).toEqual([...fixed, ...picked].sort((a, b) => a - b))
        expect(headerCheckOrdinals(rows(), () => 0.999999)).not.toEqual(headerCheckOrdinals(rows(), () => 0))
    })

    test('one draw is taken for each random pick', () => {
        let calls = 0
        headerCheckOrdinals(rows(), () => { calls += 1; return 0 })
        expect(calls).toBe(NATIVE_HEADER_SAMPLES)
    })

    test('with 16 or fewer left over, every ordinal is taken whatever the draw', () => {
        const small = Array.from({ length: 17 }, (_, ordinal) => listedRow(filler(ordinal)))
        const all = Array.from({ length: 17 }, (_, ordinal) => ordinal)
        expect(headerCheckOrdinals(small, () => 0)).toEqual(all)
        expect(headerCheckOrdinals(small, () => 0.999999)).toEqual(all)
        expect(headerCheckOrdinals(small, () => 0.5)).toEqual(all)
    })

    test('no rows takes nothing, one row takes it, the result is ascending without repeats', () => {
        expect(headerCheckOrdinals([], () => 0)).toEqual([])
        expect(headerCheckOrdinals([listedRow(filler(0))], () => 0)).toEqual([0])
        const many = Array.from({ length: 500 }, (_, ordinal) => listedRow(filler(ordinal)))
        for (const draw of [0, 0.3, 0.7, 0.999999]) {
            const taken = headerCheckOrdinals(many, () => draw)
            expect(taken).toHaveLength(2 + NATIVE_HEADER_SAMPLES)
            expect([...taken].sort((a, b) => a - b)).toEqual(taken)
            expect(new Set(taken).size).toBe(taken.length)
        }
    })

    test('nativeSampleRandom answers in [0, 1) and is not a constant', () => {
        const draws = Array.from({ length: 64 }, () => nativeSampleRandom())
        expect(draws.every((draw) => draw >= 0 && draw < 1)).toBe(true)
        expect(new Set(draws).size).toBeGreaterThan(1)
    })
})

describe('checkListedHeaders: how each target is compared', () => {
    const noDraw = { random: () => 0 }

    test('an honest listing agrees, and the headers all come out of one window read', async () => {
        const { bytes, rows } = frame(baseSpecs())
        const run = logged(fileOf(bytes))
        const result = await checkListedHeaders(run.file, rows, noDraw)
        const expected = headerCheckOrdinals(rows, () => 0).length
        expect(result).toEqual({ kind: 'agreed', headers: expected, reads: 1 })
        expect(run.starts).toEqual([0])
    })

    test('headers beyond the window read again, in ascending offset order', async () => {
        const { bytes, rows } = frame([named('database.risudat'), named(filler(1), 300 * 1024), named(COLD_A), named(filler(3), 300 * 1024), named(filler(4))])
        const run = logged(fileOf(bytes))
        const result = await checkListedHeaders(run.file, rows, noDraw)
        expect(result.kind).toBe('agreed')
        expect(result.kind === 'agreed' && result.headers).toBe(5)
        expect(run.starts.length).toBeGreaterThan(1)
        expect([...run.starts].sort((a, b) => a - b)).toEqual(run.starts)
    })

    // Each mismatch is one field of one row of an otherwise honest listing; the row must be one the check reads on a draw of 0.
    const cases: { label: string, ordinal: number, change: (row: ListedHeader) => ListedHeader, field: string }[] = [
        { label: 'the database listed with a longer body', ordinal: 20, change: (row) => ({ ...row, dataLength: row.dataLength + 1 }), field: 'dataLength' },
        { label: 'the database listed with a longer name', ordinal: 20, change: (row) => ({ ...row, nameLength: row.nameLength + 1, headerLength: row.headerLength + 1 }), field: 'nameLength' },
        { label: 'a header length that is not 8 plus the name length', ordinal: 20, change: (row) => ({ ...row, headerLength: row.headerLength + 1 }), field: 'headerLength' },
        { label: 'the database listed under another name of the same length', ordinal: 20, change: (row) => ({ ...row, name: 'database.risudaX' }), field: 'name' },
        { label: 'a cold unit listed under another uuid of the same length', ordinal: 22, change: (row) => ({ ...row, name: COLD_B }), field: 'name' },
        { label: 'an 18-byte asset listed under another name of the same length', ordinal: 23, change: (row) => ({ ...row, name: 'abcdefghijklmx.png' }), field: 'name' },
        { label: 'an inlay part listed under another hash (its name is over 64 bytes)', ordinal: 25, change: (row) => ({ ...row, name: inlayEntryName(HASH_B, 0) }), field: 'name' },
        { label: 'the first entry listed with a shorter body', ordinal: 0, change: (row) => ({ ...row, dataLength: row.dataLength - 1 }), field: 'dataLength' },
        { label: 'the last entry listed with a longer body', ordinal: 39, change: (row) => ({ ...row, dataLength: row.dataLength + 1 }), field: 'dataLength' },
        { label: 'an entry listed past the end of the file', ordinal: 20, change: (row) => ({ ...row, headerOffset: 10_000_000 }), field: 'read' },
    ]
    for (const item of cases) {
        test(`${item.label} differs at ordinal ${item.ordinal} (${item.field})`, async () => {
            const { bytes, rows } = frame(baseSpecs())
            rows[item.ordinal] = item.change(rows[item.ordinal])
            const result = await checkListedHeaders(fileOf(bytes), rows, noDraw)
            expect(result).toEqual({ kind: 'differs', note: `header differs at ordinal ${item.ordinal} (${item.field})` })
        })
    }

    test('a name the listing reports as another 18 bytes while the file holds the encryption marker differs as the marker', async () => {
        const specs = baseSpecs()
        specs[23] = { raw: encoder.encode('encryption.risudat'), routing: 'abcdefghijklmn.png', data: 10 }
        const { bytes, rows } = frame(specs)
        const result = await checkListedHeaders(fileOf(bytes), rows, noDraw)
        expect(result).toEqual({ kind: 'differs', note: 'header differs at ordinal 23 (marker)' })
    })

    test('the marker behind a byte-order mark (21 bytes) differs as the marker as well', async () => {
        const specs = baseSpecs()
        specs[23] = { raw: new Uint8Array([0xef, 0xbb, 0xbf, ...encoder.encode('encryption.risudat')]), routing: 'abcdefghijklmnopqrstu', data: 10 }
        const { bytes, rows } = frame(specs)
        const result = await checkListedHeaders(fileOf(bytes), rows, noDraw)
        expect(result).toEqual({ kind: 'differs', note: 'header differs at ordinal 23 (marker)' })
    })

    test('a name behind a byte-order mark agrees with the listing\'s routing name', async () => {
        const specs = baseSpecs()
        specs[23] = { raw: new Uint8Array([0xef, 0xbb, 0xbf, ...encoder.encode('bom.png')]), routing: 'bom.png', data: 10 }
        const { bytes, rows } = frame(specs)
        expect((await checkListedHeaders(fileOf(bytes), rows, noDraw)).kind).toBe('agreed')
    })

    test('a long name that is not an inlay is compared byte for byte past the 64th byte', async () => {
        const longName = (tail: string) => `${'d'.repeat(69)}${tail}`
        const specs = [named('database.risudat'), named(filler(1)), named(longName('x')), named(filler(3)), named(filler(4))]
        const { bytes, rows } = frame(specs)
        rows[2] = { ...rows[2], name: longName('y') }
        const result = await checkListedHeaders(fileOf(bytes), rows, noDraw)
        expect(result).toEqual({ kind: 'differs', note: 'header differs at ordinal 2 (name)' })
    })

    test('a draw decides whether an entry outside the targeted set is read at all', async () => {
        const { bytes, rows } = frame(baseSpecs())
        rows[38] = { ...rows[38], dataLength: rows[38].dataLength + 1 }
        expect((await checkListedHeaders(fileOf(bytes), rows, { random: () => 0 })).kind).toBe('agreed')
        expect(await checkListedHeaders(fileOf(bytes), rows, { random: () => 0.999999 })).toEqual({ kind: 'differs', note: 'header differs at ordinal 38 (dataLength)' })
    })

    test('a read that comes back short is a disagreement', async () => {
        const { bytes, rows } = frame(baseSpecs())
        const whole = fileOf(bytes)
        const shortFile: BinFile = {
            size: whole.size,
            slice: (start, end) => {
                const part = whole.slice(start, end)
                return { size: part.size, slice: part.slice.bind(part), arrayBuffer: async () => (await part.arrayBuffer()).slice(0, 5) }
            },
        }
        expect(await checkListedHeaders(shortFile, rows, noDraw)).toEqual({ kind: 'differs', note: 'header differs at ordinal 0 (read)' })
    })

    test('a read that throws is a disagreement, not a throw', async () => {
        const { bytes, rows } = frame(baseSpecs())
        const whole = fileOf(bytes)
        const throwing: BinFile = {
            size: whole.size,
            slice: (start, end) => {
                const part = whole.slice(start, end)
                return { size: part.size, slice: part.slice.bind(part), arrayBuffer: async () => { throw new Error('scratch: the file changed') } }
            },
        }
        expect(await checkListedHeaders(throwing, rows, noDraw)).toEqual({ kind: 'differs', note: 'header differs at ordinal 0 (read)' })
        const syncThrow: BinFile = { size: whole.size, slice: () => { throw new Error('scratch: no slice') } }
        expect(await checkListedHeaders(syncThrow, rows, noDraw)).toEqual({ kind: 'differs', note: 'header differs at ordinal 0 (read)' })
    })

    test('a Cancel is honoured before the next header: answered canceled, with no further read', async () => {
        const { bytes, rows } = frame([named('database.risudat'), named(filler(1), 300 * 1024), named(COLD_A), named(filler(3), 300 * 1024), named(filler(4))])
        const run = logged(fileOf(bytes))
        let asked = 0
        const result = await checkListedHeaders(run.file, rows, { random: () => 0, cancelRequested: () => (asked += 1) >= 3 })
        expect(result).toEqual({ kind: 'canceled' })
        expect(asked).toBe(3)
        const full = logged(fileOf(bytes))
        await checkListedHeaders(full.file, rows, noDraw)
        expect(run.starts.length).toBeLessThan(full.starts.length)
    })

    test('a Cancel already pressed reads nothing', async () => {
        const { bytes, rows } = frame(baseSpecs())
        const run = logged(fileOf(bytes))
        expect(await checkListedHeaders(run.file, rows, { random: () => 0, cancelRequested: () => true })).toEqual({ kind: 'canceled' })
        expect(run.starts).toEqual([])
    })

    test('no rows agrees with nothing read', async () => {
        const run = logged(fileOf(new Uint8Array(0)))
        expect(await checkListedHeaders(run.file, [], noDraw)).toEqual({ kind: 'agreed', headers: 0, reads: 0 })
        expect(run.starts).toEqual([])
    })
})
