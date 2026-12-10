/**
 * T4-N16: where a clone lands in the saved order. Pure function; no pre-fix base (new rule).
 */
import { describe, expect, test, vi } from 'vitest'
import type { folder } from './storage/database.svelte'

vi.mock('./characters', () => ({ duplicateCharacter: vi.fn() }))
vi.mock('./alert', () => ({ alertNormal: vi.fn() }))

import { orderWithInsertedAfter } from './characterBulk'

function box(data: string[], extra: Partial<folder> = {}): folder {
    return { name: 'Box', data, color: '#fff', id: 'f1', ...extra }
}

describe('T4-N16: orderWithInsertedAfter', () => {
    test('a root source gets its clone right after it', () => {
        expect(orderWithInsertedAfter(['a', 'b', 'c'], 'b', 'b2')).toEqual(['a', 'b', 'b2', 'c'])
    })

    test('a folder member gets its clone right after it inside the folder; the folder keeps its other keys', () => {
        const folderEntry = box(['x', 'y'], { imgFile: 'img.png', img: 'data' })
        const out = orderWithInsertedAfter(['a', folderEntry, 'c'], 'x', 'x2')
        expect(out).toEqual(['a', { ...folderEntry, data: ['x', 'x2', 'y'] }, 'c'])
        expect(Object.keys(out[1] as folder).sort()).toEqual(Object.keys(folderEntry).sort())
        expect(folderEntry.data).toEqual(['x', 'y'])
    })

    test('an unlisted source leaves the order as it was', () => {
        const folderEntry = box(['x'])
        const order = ['a', folderEntry]
        const out = orderWithInsertedAfter(order, 'zzz', 'z2')
        expect(out).toEqual(order)
        expect(out).not.toBe(order)
    })

    test('the first occurrence wins when an id is listed twice', () => {
        expect(orderWithInsertedAfter(['a', 'b', 'a'], 'a', 'a2')).toEqual(['a', 'a2', 'b', 'a'])
    })
})
