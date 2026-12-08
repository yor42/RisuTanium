import { describe, expect, test, vi } from 'vitest'
import cases from '../../../../../../src-tauri/tests/fixtures/folder-floor-cases.json'
import { floorRefuses, readFloor, writeFloor, type FolderFloorOp } from '../folderFloor'

vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))

type OpRow = { op: string, path: string, to?: string, verdict: string }
const ops: OpRow[] = cases.ops

describe('the floor against the shared fixture (F40)', () => {
    test('the table is the one the native tests read, and has the Kelvin row', () => {
        expect(cases.v).toBe(1)
        expect(ops.length).toBeGreaterThan(80)
        expect(ops.some((row) => row.path === 'a.\u212aEY' && row.verdict === 'floor')).toBe(true)
    })

    test.each(ops.map((row) => [`${row.op} ${row.path}${row.to === undefined ? '' : ` -> ${row.to}`}`, row] as const))(
        '%s',
        (_label, row) => {
            expect(floorRefuses(row.op as FolderFloorOp, row.path, row.to)).toBe(row.verdict === 'floor')
        },
    )

    test('the root is never floor, whatever the operation', () => {
        for (const op of ['read', 'list', 'walk', 'write', 'delete'] as const) {
            expect(floorRefuses(op, '')).toBe(false)
        }
        expect(readFloor([])).toBe(false)
        expect(writeFloor([])).toBe(false)
    })

    test('segments are folded to NFC and lower case before they are compared', () => {
        expect(readFloor(['.SSH'])).toBe(true)
        expect(readFloor(['dir', '.ENV'])).toBe(true)
        expect(readFloor(['a.\u212aEY'])).toBe(true)
    })

    test('a template env name stays open on every read-like operation, and only a .git segment closes a write', () => {
        expect(floorRefuses('read', '.env.example')).toBe(false)
        expect(floorRefuses('write', '.env.template')).toBe(false)
        expect(floorRefuses('read', '.git/HEAD')).toBe(false)
        expect(floorRefuses('write', '.git/HEAD')).toBe(true)
        expect(floorRefuses('move', 'a.txt', '.git/HEAD')).toBe(true)
    })
})
