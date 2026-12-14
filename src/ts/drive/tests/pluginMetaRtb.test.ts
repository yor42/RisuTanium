// @vitest-environment node
/**
 * A full `.rtb` library export of a profile whose `risutaniumPluginMeta` holds display names: the units the export
 * closure carries assemble to a database that holds the field and every plugin entry byte-equal, including the keys
 * plugin-manager stored on its entries. The store is the real producer's (`encodeDatabase` with the real list derivation,
 * `rtbFixtures.ts`). A mocked backend says nothing about a native one.
 *
 * Titles: `guard` passes before and after the change (the field is carried as an unknown config-root key).
 */
import { describe, expect, test, vi } from 'vitest'
import { exportClosure } from 'src/ts/storage/store2/rtb/exportClosure'
import { keyOfTail } from 'src/ts/storage/store2/format'
import { buildSmall, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'
import { assembleStore, captureExport, rtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))

/** Producer-shaped entries: plugin-manager's own keys beside the app's. */
function pluginEntries(): Obj[] {
    const base = (name: string, over: Obj = {}): Obj => ({
        name, script: '// plugin', version: '3.0', arguments: { mode: ['a', 'b'] }, realArg: { mode: 'b' }, customLink: [], argMeta: {}, enabled: true, ...over,
    })
    return [
        base('Alpha', { displayName: 'Alpha Plugin', alias: 'Mine', displayOrder: 0, __pmPresets__: [{ name: 'p', values: { mode: 'a' } }], argDescriptions: { mode: 'Pick a mode' } }),
        base('Plugin Manager', { displayOrder: 100, realArg: { global_presets: JSON.stringify([{ name: 'preset', values: {} }]) } }),
        base('Gamma', { displayOrder: 200 }),
    ]
}

const READABLE = { v: 1, aliases: [{ name: 'Alpha', alias: 'Mine' }, { name: 'Gamma', alias: 'G' }] }
const UNREADABLE = { v: 99, aliases: [{ name: 'Alpha', alias: 'x', extra: true }] }

async function exportedDatabase(meta: unknown): Promise<Record<string, unknown>> {
    const database = JSON.parse(JSON.stringify(buildSmall(2))) as Obj
    database.plugins = pluginEntries()
    database.risutaniumPluginMeta = meta
    const world = await rtbWorld({ layout: 1, database })
    const backend = await world.open()
    const captured = await captureExport(backend)
    // The export walk reaches every unit of the profile; the closure is complete when it assembles.
    expect((await exportClosure(backend, { onUnits: async () => { } })).omitted).toEqual([])
    const store = new Map([...captured.frames].map(([tail, bytes]) => [keyOfTail(tail), bytes]))
    return assembleStore(store, world.manifestKey) as Record<string, unknown>
}

describe('the full .rtb export of a profile that holds risutaniumPluginMeta', () => {
    test('guard: the exported units assemble to the field byte-equal and to every plugin entry with its extra keys', async () => {
        const assembled = await exportedDatabase(READABLE)
        expect(assembled.risutaniumPluginMeta).toEqual(READABLE)
        expect(assembled.plugins).toEqual(pluginEntries())
    })

    test('guard: a value this build cannot read travels as it is', async () => {
        expect((await exportedDatabase(UNREADABLE)).risutaniumPluginMeta).toEqual(UNREADABLE)
    })
})
