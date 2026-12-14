// @vitest-environment node
/**
 * A full `.rtb` library export of a profile whose `risutaniumPersonaModules` holds sets: the units the export closure
 * carries assemble to a database that holds the field byte-equal, readable or not. The store is the real producer's
 * (`encodeDatabase` with the real list derivation, `rtbFixtures.ts`). A mocked backend says nothing about a native one.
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

const READABLE = { v: 1, sets: [{ persona: 'persona-p', modules: ['mod-a', 'ns-b'] }, { persona: 'persona-q', modules: [] }] }
const UNREADABLE = { v: 99, sets: [{ persona: 'persona-p', modules: [], extra: true }] }

async function exportedDatabase(sets: unknown): Promise<Record<string, unknown>> {
    const database = JSON.parse(JSON.stringify(buildSmall(2))) as Obj
    database.risutaniumPersonaModules = sets
    const world = await rtbWorld({ layout: 1, database })
    const backend = await world.open()
    const captured = await captureExport(backend)
    // The export walk reaches every unit of the profile; the closure is complete when it assembles.
    expect((await exportClosure(backend, { onUnits: async () => { } })).omitted).toEqual([])
    const store = new Map([...captured.frames].map(([tail, bytes]) => [keyOfTail(tail), bytes]))
    return assembleStore(store, world.manifestKey) as Record<string, unknown>
}

describe('the full .rtb export of a profile that holds risutaniumPersonaModules', () => {
    test('guard: the exported units assemble to the field byte-equal', async () => {
        expect((await exportedDatabase(READABLE)).risutaniumPersonaModules).toEqual(READABLE)
    })

    test('guard: a value this build cannot read travels as it is', async () => {
        expect((await exportedDatabase(UNREADABLE)).risutaniumPersonaModules).toEqual(UNREADABLE)
    })
})
