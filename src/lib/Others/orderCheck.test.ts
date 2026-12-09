/**
 * `orderCheck.ts`: the manual Check order and its Repair over the saved `characterOrder`. Folders are built
 * with the real group operations of `sidebarOrder` (`groupIntoFolder`, `editFolder`), so their keys are the
 * ones the rail writes: `id`, `name`, `color`, `data` and, once a picture is set, `imgFile`.
 *
 * Classes (#1661 T1): N = new-behaviour guard (the evidence is the mutant that makes it fail), G = compatibility
 * guard that passes before and after. No regression reproducer applies: the module is new.
 */
import { describe, expect, test } from 'vitest'
import type { folder } from '../../ts/storage/database.svelte'
import { editFolder, groupIntoFolder, type OrderEntry } from '../SideBars/sidebarOrder'
import { checkOrder, repairOrder, type OrderCharacter } from './orderCheck'

const chars = (...ids: string[]): OrderCharacter[] => ids.map((id) => ({ chaId: id, name: `name-${id}` }))
const chRef = (id: string) => ({ kind: 'char' as const, id, occurrence: 0 })

/** A folder made by the real group operation, then given the colour and picture the folder menu would set. */
function withFolder(order: OrderEntry[], members: string[], id: string, extra: Partial<folder> = {}): OrderEntry[] {
    const grouped = groupIntoFolder(order, members.map(chRef), { id, name: `folder-${id}` })
    return editFolder(grouped, id, (copy) => {
        Object.assign(copy, extra)
    }) ?? grouped
}

const shape = (order: readonly OrderEntry[]): string[] =>
    order.map((entry) => (typeof entry === 'string' ? entry : entry === null ? 'null' : `${entry.id}[${entry.data.join(',')}]`))

const repaired = (order: readonly OrderEntry[], characters: OrderCharacter[]): readonly OrderEntry[] => {
    const result = repairOrder({ order, characters, savingHeld: false })
    if (!result.ok) {
        throw new Error('held')
    }
    return result.order
}

describe('checkOrder: what it reports', () => {
    test('(N) T1-N2 ghosts, duplicate ids with each place in stored order, and nothing else', () => {
        const order = withFolder(['A', 'B', 'C', 'D', 'Z'], ['B', 'C'], 'f1')
        // 'C' is also listed at the top level, 'ghost' has no character, 'A' is listed twice at the top level.
        const stored: OrderEntry[] = [...order, 'C', 'ghost', 'A']
        const result = checkOrder({ order: stored, characters: chars('A', 'B', 'C', 'D', 'Z'), savingHeld: false })
        expect(result.ok).toBe(true)
        if (!result.ok) {
            return
        }
        expect(result.report.ghosts).toEqual(['ghost'])
        expect(result.report.duplicates.map((item) => [item.id, item.places.map((place) => place.kind === 'root' ? 'root' : place.id)])).toEqual([
            ['A', ['root', 'root']],
            ['C', ['f1', 'root']],
        ])
        expect(result.report.sameName).toEqual([])
        expect(result.repairable).toBe(true)
    })

    test('(N) T1-N5 characters with the same name are reported and a repair leaves their entries alone', () => {
        const characters: OrderCharacter[] = [{ chaId: 'A', name: 'Twin' }, { chaId: 'B', name: 'Twin' }, { chaId: 'C', name: 'Solo' }]
        const order: OrderEntry[] = ['A', 'B', 'C']
        const result = checkOrder({ order, characters, savingHeld: false })
        expect(result.ok && result.report.sameName).toEqual([{ name: 'Twin', chaIds: ['A', 'B'] }])
        expect(result.ok && result.repairable).toBe(false)
        const done = repairOrder({ order, characters, savingHeld: false })
        expect(done.ok && done.changed).toBe(false)
        expect(done.ok && done.order).toBe(order)
    })

    test('(N) a trashed character is not live: its entry is a ghost and its name is not compared', () => {
        const characters: OrderCharacter[] = [{ chaId: 'A', name: 'Twin' }, { chaId: 'B', name: 'Twin', trashTime: 5 }]
        const result = checkOrder({ order: ['A', 'B'], characters, savingHeld: false })
        expect(result.ok && result.report.ghosts).toEqual(['B'])
        expect(result.ok && result.report.sameName).toEqual([])
    })

    test('(G) a clean order reports nothing and offers no repair', () => {
        const order = withFolder(['A', 'B', 'C'], ['B', 'C'], 'f1')
        const result = checkOrder({ order, characters: chars('A', 'B', 'C'), savingHeld: false })
        expect(result).toEqual({ ok: true, report: { ghosts: [], duplicates: [], sameName: [] }, repairable: false })
    })

    test('(N) T1-N3 nothing is checked while saving holds', () => {
        const result = checkOrder({ order: ['A', 'A'], characters: chars('A'), savingHeld: true })
        expect(result).toEqual({ ok: false, reason: 'saving' })
    })
})

describe('repairOrder: the survivor, the folders and the checkCharOrder rules', () => {
    test('(N) T1-N2 the survivor is the first listing in stored order, a folder read at its own place', () => {
        // The top-level D comes first, the folder's D second: the top-level one stays.
        const first = editFolder(withFolder(['X', 'Y'], ['X', 'Y'], 'f1'), 'f1', (copy) => {
            copy.data.push('D')
        })!
        expect(shape(repaired(['D', ...first], chars('D', 'X', 'Y')))).toEqual(['D', 'f1[X,Y]'])
        // The folder holding D comes before the top-level D: the folder's one stays and the top-level one goes.
        const second = withFolder(['X', 'D'], ['X', 'D'], 'f2')
        expect(shape(repaired([...second, 'Y', 'D'], chars('D', 'X', 'Y')))).toEqual(['f2[X,D]', 'Y'])
        // A duplicate inside one folder keeps its first place, and the top-level entry before the folder wins.
        expect(shape(repaired(['Y', { id: 'f3', name: 'f3', color: '', data: ['Y', 'X', 'X'] }], chars('X', 'Y')))).toEqual(['Y', 'f3[X]'])
    })

    test('(N) T1-N2 a kept folder keeps its id, name, colour and picture and gains no key', () => {
        const order = withFolder(['A', 'B', 'C'], ['B', 'C'], 'f1', { color: 'red', imgFile: 'asset:pic' })
        const original = order.find((entry): entry is folder => typeof entry === 'object' && entry !== null)!
        const result = repaired([...order, 'B'], chars('A', 'B', 'C'))
        expect(shape(result)).toEqual(['A', 'f1[B,C]'])
        // 'B' only repeats at the end, so the folder itself is untouched.
        expect(result[1]).toBe(original)

        const trimmed = repaired([{ ...original, data: ['B', 'C', 'ghost'] }, 'A'], chars('A', 'B', 'C'))
        const kept = trimmed[0] as folder
        expect(kept.data).toEqual(['B', 'C'])
        expect(kept).toEqual({ ...original, data: ['B', 'C'] })
        expect(Object.keys(kept).sort()).toEqual(Object.keys(original).sort())
    })

    test('(G) T1-G1 the keys of a folder entry stay the upstream ones after the group operation and a repair', () => {
        const order = withFolder(['A', 'B'], ['A', 'B'], 'f1', { color: 'blue', imgFile: 'asset:pic' })
        const keys = (entry: OrderEntry): string[] => Object.keys(entry as folder).sort()
        const upstream = ['color', 'data', 'id', 'imgFile', 'name']
        expect(keys(order[0])).toEqual(upstream)
        const result = repaired([{ ...(order[0] as folder), data: ['A', 'B', 'ghost'] }], chars('A', 'B'))
        expect(keys(result[0])).toEqual(upstream)
    })

    test('(N) ghosts and the folders they leave empty are removed, as checkCharOrder removes them', () => {
        const order: OrderEntry[] = ['ghost', 'A', { id: 'e', name: 'e', color: '', data: [] }, { id: 'g', name: 'g', color: '', data: ['gone1', 'gone2'] }, null, 'B']
        const result = repairOrder({ order, characters: chars('A', 'B'), savingHeld: false })
        expect(result.ok && shape(result.order)).toEqual(['A', 'B'])
        expect(result.ok && result.removed).toEqual({ ghosts: 3, duplicates: 0, folders: 2 })
    })

    test('(G) a clean order comes back as the same array', () => {
        const order = withFolder(['A', 'B', 'C'], ['B', 'C'], 'f1')
        const result = repairOrder({ order, characters: chars('A', 'B', 'C'), savingHeld: false })
        expect(result.ok && result.changed).toBe(false)
        expect(result.ok && result.order).toBe(order)
    })

    test('(N) T1-N3 nothing is repaired while saving holds', () => {
        const order: OrderEntry[] = ['A', 'A', 'ghost']
        expect(repairOrder({ order, characters: chars('A'), savingHeld: true })).toEqual({ ok: false, reason: 'saving' })
        expect(order).toEqual(['A', 'A', 'ghost'])
    })

    test('(G) the input order and its folders are never mutated', () => {
        const order = withFolder(['A', 'B', 'C'], ['B', 'C'], 'f1')
        const snapshot = JSON.stringify(order)
        repaired([...order, 'C', 'ghost'], chars('A', 'B', 'C'))
        expect(JSON.stringify(order)).toBe(snapshot)
    })
})
