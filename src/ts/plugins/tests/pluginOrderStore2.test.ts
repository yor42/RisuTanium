// @vitest-environment node
/**
 * The plugin list order is stored order (compatibility guard, passes before and after the change): the store2 plugin units
 * are positional, so a list in a new order encodes and assembles back in that order, every entry byte-equal, disabled and
 * `2.1` entries and the keys plugin-manager stored on them included. The store is the real producer's (`encodeDatabase`).
 */
import { describe, expect, test } from 'vitest'
import { assembleDatabase, unitMapSource } from 'src/ts/storage/store2/codec'
import { asDatabase, buildSmall, encodeWith, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'

function entries(): Obj[] {
    const base = (name: string, over: Obj = {}): Obj => ({
        name, script: '// plugin', version: '3.0', arguments: { mode: ['a', 'b'] }, realArg: { mode: 'b' }, customLink: [], argMeta: {}, enabled: true, ...over,
    })
    return [
        base('Alpha', { alias: 'Mine', displayOrder: 0, __pmPresets__: [{ name: 'p', values: { mode: 'a' } }], argDescriptions: { mode: 'Pick a mode' } }),
        base('Beta', { enabled: false, displayOrder: 100 }),
        base('Legacy', { version: '2.1', enabled: true, displayOrder: 200 }),
        base('Delta', { displayOrder: 300 }),
    ]
}

function assembledNames(plugins: Obj[]): { names: string[], list: unknown } {
    const db = asDatabase({ ...(JSON.parse(JSON.stringify(buildSmall(2))) as Obj), plugins })
    const tree = encodeWith(db)
    const assembled = assembleDatabase(tree.manifest, unitMapSource(tree.units)) as unknown as { plugins: Obj[] }
    return { names: assembled.plugins.map((plugin) => String(plugin.name)), list: assembled.plugins }
}

describe('plugin list order in the store2 plugin units', () => {
    test('A1 guard: a reordered list assembles in the new order with every entry byte-equal', () => {
        const original = entries()
        const reordered = [original[2], original[0], original[3], original[1]]

        const before = assembledNames(original)
        const after = assembledNames(reordered)

        expect(before.names).toEqual(['Alpha', 'Beta', 'Legacy', 'Delta'])
        expect(after.names).toEqual(['Legacy', 'Alpha', 'Delta', 'Beta'])
        expect(after.list).toEqual(reordered)
    })

    test('A1 guard: a swap of two neighbours changes only their positions', () => {
        const original = entries()
        const swapped = [original[0], original[2], original[1], original[3]]
        expect(assembledNames(swapped).list).toEqual(swapped)
    })
})
