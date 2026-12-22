// @vitest-environment node
/**
 * The device's leaf table (#410 S3a): its byte layout and its refusals, the restore signal's truth table, and the table
 * shortcut over a real store (S3-TABLE). Labels: "guard" has no pre-fix base and is falsified by the scratch mutant named
 * beside it (M9: a table hit is trusted without the Ref check).
 */
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { tailOfKey, UNIT_TYPE } from 'src/ts/storage/store2/format'
import { rtbWorld, type RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { id32ToText } from '../objectIds'
import { buildPortable, type PortableResult } from '../portable'
import { decodeSyncTable, encodeSyncTable, restoreSignal, TABLE_OID_LEN, TABLE_VERSION, type TableEntry } from '../syncTable'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))

const K_ID = new Uint8Array(32).map((_, i) => 100 + i)

function entry(seed: number, extra: Partial<TableEntry> = {}): TableEntry {
    return { oid: new Uint8Array(TABLE_OID_LEN).fill(seed), bytes: 1000 + seed, crc: 0xfffffff0 + seed, fmt: 1, ...extra }
}

describe('the table bytes (guard)', () => {
    test('the layout is pinned: header, entries sorted by tail bytes, little-endian integers', () => {
        const bytes = encodeSyncTable(new Map([['b', entry(2)], ['a', entry(1, { crc: 0x01020304, bytes: 5, fmt: 7 })]]))
        expect(Array.from(bytes.subarray(0, 10))).toEqual([0x52, 0x54, 0x53, 0x54, 1, 0, 2, 0, 0, 0])
        const first = bytes.subarray(10, 10 + 1 + 1 + 32 + 9)
        expect(first[0]).toBe(1)
        expect(first[1]).toBe('a'.charCodeAt(0))
        expect(Array.from(first.subarray(2, 34))).toEqual(new Array(32).fill(1))
        expect(Array.from(first.subarray(34))).toEqual([5, 0, 0, 0, 4, 3, 2, 1, 7])
        expect(bytes[10 + 43]).toBe(1)
        expect(bytes[10 + 43 + 1]).toBe('b'.charCodeAt(0))
        expect(bytes.length).toBe(10 + 43 + 43)
    })

    test('a round trip is exact and the encoding does not depend on insertion order', () => {
        const rows: [string, TableEntry][] = [['m-zz', entry(3)], ['m-aa', entry(1)], ['m-b', entry(2)]]
        const one = encodeSyncTable(new Map(rows))
        const two = encodeSyncTable(new Map([...rows].reverse()))
        expect(Array.from(one)).toEqual(Array.from(two))
        const read = decodeSyncTable(one)
        expect(read.status).toBe('ok')
        if (read.status === 'ok') {
            expect([...read.table.keys()]).toEqual(['m-aa', 'm-b', 'm-zz'])
            expect(read.table.get('m-zz')).toEqual(entry(3))
        }
    })

    test('an empty table is valid', () => {
        const read = decodeSyncTable(encodeSyncTable(new Map()))
        expect(read.status === 'ok' && read.table.size).toBe(0)
    })

    test('a version above 1 is newer; version 0 is damaged', () => {
        const bytes = encodeSyncTable(new Map([['a', entry(1)]]))
        const newer = Uint8Array.from(bytes)
        newer[4] = TABLE_VERSION + 1
        expect(decodeSyncTable(newer).status).toBe('newer')
        const zero = Uint8Array.from(bytes)
        zero[4] = 0
        expect(decodeSyncTable(zero).status).toBe('damaged')
    })

    test.each([
        ['bad magic', (b: Uint8Array) => { b[0] ^= 1; return b }],
        ['a cut-off header', (b: Uint8Array) => b.subarray(0, 9)],
        ['a cut-off entry', (b: Uint8Array) => b.subarray(0, b.length - 1)],
        ['a trailing byte', (b: Uint8Array) => Uint8Array.of(...b, 0)],
        ['a count above the bytes', (b: Uint8Array) => { b[6] = 200; return b }],
        ['a count below the entries', (b: Uint8Array) => { b[6] = 1; return b }],
        ['an empty tail', (b: Uint8Array) => { b[10] = 0; return b }],
        ['fmt 0', (b: Uint8Array) => { b[10 + 1 + 1 + 32 + 8] = 0; return b }],
    ])('%s is damaged', (_label, damage) => {
        const bytes = Uint8Array.from(encodeSyncTable(new Map([['a', entry(1)], ['b', entry(2)]])))
        const out = damage(bytes)
        expect(decodeSyncTable(out).status).toBe('damaged')
    })

    test('entries out of order or repeated are damaged', () => {
        const bytes = Uint8Array.from(encodeSyncTable(new Map([['a', entry(1)], ['b', entry(2)]])))
        const swapped = Uint8Array.from(bytes)
        swapped[11] = 'c'.charCodeAt(0)
        expect(decodeSyncTable(swapped).status).toBe('damaged')
        const repeated = Uint8Array.from(bytes)
        repeated[10 + 43 + 1] = 'a'.charCodeAt(0)
        expect(decodeSyncTable(repeated).status).toBe('damaged')
    })

    test('a tail that is not utf8 is damaged', () => {
        const bytes = Uint8Array.from(encodeSyncTable(new Map([['a', entry(1)]])))
        bytes[11] = 0xff
        expect(decodeSyncTable(bytes).status).toBe('damaged')
    })

    test('the encoder refuses values the layout cannot hold', () => {
        expect(() => encodeSyncTable(new Map([['a', entry(1, { fmt: 0 })]]))).toThrow(RangeError)
        expect(() => encodeSyncTable(new Map([['a', entry(1, { crc: 2 ** 32 })]]))).toThrow(RangeError)
        expect(() => encodeSyncTable(new Map([['a', entry(1, { oid: new Uint8Array(31) })]]))).toThrow(RangeError)
        expect(() => encodeSyncTable(new Map([['', entry(1)]]))).toThrow(RangeError)
    })
})

describe('the restore signal (guard; M48)', () => {
    const table = new Map([['a', entry(1)]])

    test('fires only for an intact non-empty table with eligible leaves and not one hit', () => {
        expect(restoreSignal({ table, eligible: 3, hits: 0 })).toBe(true)
        expect(restoreSignal({ table, eligible: 3, hits: 1 })).toBe(false)
        expect(restoreSignal({ table, eligible: 0, hits: 0 })).toBe(false)
        expect(restoreSignal({ table: new Map(), eligible: 3, hits: 0 })).toBe(false)
        expect(restoreSignal({ table: null, eligible: 3, hits: 0 })).toBe(false)
    })
})

describe('S3-TABLE: the table shortcut over a real store (guard; M9)', () => {
    let world: RtbWorld
    let full: PortableResult

    beforeAll(async () => {
        world = await rtbWorld({ layout: 1 })
        full = await buildPortable({ backend: await world.open(), kId: K_ID, table: null })
    })

    const again = async (table: Map<string, TableEntry> | null): Promise<PortableResult> =>
        await buildPortable({ backend: await world.open(), kId: K_ID, table })

    const sameTree = (a: PortableResult, b: PortableResult): void => {
        expect(id32ToText(a.manifestOid)).toBe(id32ToText(b.manifestOid))
        expect([...a.sources.keys()]).toEqual([...b.sources.keys()])
        const rows = (r: PortableResult): unknown[] => [...r.table].map(([tail, e]) => [tail, id32ToText(e.oid), e.bytes, e.crc, e.fmt]).sort()
        expect(rows(a)).toEqual(rows(b))
    }

    test('an intact table answers every eligible leaf and gives the same tree', async () => {
        const hit = await again(new Map(full.table))
        expect(hit.hits).toBe(hit.eligible)
        expect(hit.eligible).toBeGreaterThan(0)
        sameTree(hit, full)
    })

    test('a missing table hashes everything and gives the same tree and the same new table', async () => {
        const none = await again(null)
        expect(none.hits).toBe(0)
        sameTree(none, full)
    })

    test.each([
        ['length', (e: TableEntry): TableEntry => ({ ...e, bytes: e.bytes + 1 })],
        ['checksum', (e: TableEntry): TableEntry => ({ ...e, crc: (e.crc ^ 1) >>> 0 })],
    ])('an entry whose %s no longer equals the Ref is hashed again; the wrong oid it holds is never used', async (_label, edit) => {
        const presetTail = tailOfKey(world.keysOfType(UNIT_TYPE.preset)[0])
        const edited = new Map(full.table)
        const original = edited.get(presetTail) as TableEntry
        edited.set(presetTail, { ...edit(original), oid: new Uint8Array(TABLE_OID_LEN).fill(0xee) })
        const result = await again(edited)
        sameTree(result, full)
        expect(result.hits).toBeLessThan(result.eligible)
    })

    test('every entry edited: nothing is trusted and the tree is still the same', async () => {
        const edited = new Map([...full.table].map(([tail, e]) => [tail, { ...e, bytes: e.bytes + 1, oid: new Uint8Array(TABLE_OID_LEN).fill(0xee) }]))
        const result = await again(edited)
        expect(result.hits).toBe(0)
        sameTree(result, full)
    })

    test('an entry for a tail the store no longer has changes nothing', async () => {
        const extra = new Map(full.table)
        extra.set('m-0000000000000000000000000000', entry(9))
        const result = await again(extra)
        sameTree(result, full)
        expect(result.table.has('m-0000000000000000000000000000')).toBe(false)
    })
})
