// @vitest-environment node
/**
 * The base record as the page reads it (#410 S3b): the summary and the table bytes from `base_read`, with `missing` and
 * `damaged` told apart for the record and for the table. The folder is the recording fake; the byte layout of the reply is
 * checked against the layout `base_read` writes. Synthetic data only.
 */
import { describe, expect, test } from 'vitest'
import { readBase, tableUsable } from '../baseRecord'
import { decodeBaseRead, SyncNativeError } from '../syncNative'
import { FakeSyncNative } from './syncNativeFake'

const FOLDER = 'f'.repeat(26)
const snap = (c: string): string => c.repeat(26)

async function opened(): Promise<{ native: FakeSyncNative, token: number }> {
    const native = new FakeSyncNative(FOLDER)
    const reply = await native.sessionOpen(new Uint8Array(32), new Uint8Array(32), FOLDER)
    return { native, token: reply.token }
}

describe('S3b base record', () => {
    test('no record is missing and a record Rust could not parse is damaged', async () => {
        const { native, token } = await opened()
        expect(await readBase(native, token)).toEqual({ kind: 'missing' })
        native.recordDamaged = true
        expect(await readBase(native, token)).toEqual({ kind: 'damaged' })
    })

    test('a newer record stops with the newer code', async () => {
        const { native, token } = await opened()
        native.recordNewer = true
        await expect(readBase(native, token)).rejects.toMatchObject({ code: 'newer' })
        await expect(readBase(native, token)).rejects.toBeInstanceOf(SyncNativeError)
    })

    test('a record with no base has no table and is usable', async () => {
        const { native, token } = await opened()
        native.ensureRecord()
        const read = await readBase(native, token)
        expect(read).toMatchObject({ kind: 'ok', table: 'none', record: { base: null, pending: null, verifyFailed: [] } })
        if (read.kind === 'ok') {
            expect(tableUsable(read)).toBe(true)
        }
    })

    test('the base summary and its table bytes come back together', async () => {
        const { native, token } = await opened()
        native.setBase(snap('a'), 'st-a', Uint8Array.of(1, 2, 3))
        const read = await readBase(native, token)
        expect(read).toMatchObject({ kind: 'ok', table: 'ok', record: { base: { snapId: snap('a'), state: 'st-a' } } })
        if (read.kind === 'ok') {
            expect(Array.from(read.tableBytes)).toEqual([1, 2, 3])
            expect(tableUsable(read)).toBe(true)
        }
    })

    test('a table that is gone or fails its check has no bytes and is not usable while a base exists', async () => {
        const { native, token } = await opened()
        native.setBase(snap('a'), 'st-a', null)
        const gone = await readBase(native, token)
        expect(gone).toMatchObject({ kind: 'ok', table: 'missing' })
        native.setBase(snap('a'), 'st-a', Uint8Array.of(9))
        native.rottedTables.add(1)
        const rotted = await readBase(native, token)
        expect(rotted).toMatchObject({ kind: 'ok', table: 'damaged' })
        for (const read of [gone, rotted]) {
            if (read.kind === 'ok') {
                expect(read.tableBytes).toHaveLength(0)
                expect(tableUsable(read)).toBe(false)
            }
        }
    })

    test('a summary that is not the shape Rust writes is damaged, not trusted', async () => {
        const { native, token } = await opened()
        native.baseRead = async () => ({ status: 'ok', summary: { v: 1, folderId: FOLDER, base: { snapId: 'x' }, pending: null, verifyFailed: [], table: 'none' }, table: new Uint8Array(0) })
        expect(await readBase(native, token)).toEqual({ kind: 'damaged' })
        native.baseRead = async () => ({ status: 'ok', summary: { v: 2 }, table: new Uint8Array(0) })
        expect(await readBase(native, token)).toEqual({ kind: 'damaged' })
    })

    test('the pending push and verifyFailed are carried through', async () => {
        const { native, token } = await opened()
        const record = native.ensureRecord()
        record.verifyFailed.push(snap('v'))
        await native.pushBegin(token, snap('b'), { ask: 'restore' })
        const read = await readBase(native, token)
        expect(read).toMatchObject({
            kind: 'ok',
            record: { verifyFailed: [snap('v')], pending: { kind: 'push', snapId: snap('b'), choice: { ask: 'restore' }, tableGen: null } },
        })
    })
})

describe('S3b base_read wire layout', () => {
    test('status, summary length, summary and table follow each other as Rust writes them', () => {
        const summary = new TextEncoder().encode('{"v":1}')
        const reply = new Uint8Array([0, summary.length, 0, 0, 0, ...summary, 7, 8])
        expect(decodeBaseRead(reply)).toEqual({ status: 'ok', summary: { v: 1 }, table: Uint8Array.of(7, 8) })
        expect(decodeBaseRead(Uint8Array.of(1, 0, 0, 0, 0))).toEqual({ status: 'missing', summary: null, table: new Uint8Array(0) })
        expect(decodeBaseRead(Uint8Array.of(2, 0, 0, 0, 0)).status).toBe('damaged')
        expect(() => decodeBaseRead(Uint8Array.of(0, 9, 0, 0, 0, 1))).toThrow()
        expect(() => decodeBaseRead(Uint8Array.of(7, 0, 0, 0, 0))).toThrow()
    })
})
