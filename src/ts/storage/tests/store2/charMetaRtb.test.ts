// @vitest-environment node
/**
 * A `.rtb` library export of a profile whose `risutaniumCharMeta` holds a library thumbnail: the export's referenced set
 * names the thumbnail of a readable value, and every path-form string of a value this build cannot read. The store is
 * the real producer's (`encodeDatabase` with the real list derivation, `rtbFixtures.ts`). A mocked backend says nothing
 * about a native one.
 *
 * Titles: `reproducer` fails while the config asset list does not name the thumbnail.
 */
import { describe, expect, test, vi } from 'vitest'
import { exportClosure } from 'src/ts/storage/store2/rtb/exportClosure'
import { buildSmall, type Obj } from './codecFixtures'
import { rtbWorld } from './rtbFixtures'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))

const THUMB = 'assets/metathumb0123456789.jpg'
const EXTRA = 'assets/metaextra0123456789.png'

async function referencedHolds(meta: unknown): Promise<(name: string) => boolean> {
    const database = JSON.parse(JSON.stringify(buildSmall(2))) as Obj
    database.risutaniumCharMeta = meta
    const world = await rtbWorld({ layout: 1, database })
    const closure = await exportClosure(await world.open(), { onUnits: async () => { } })
    expect(closure.referenced.notices).toEqual([])
    expect(closure.referenced.assets.mode).toBe('filter')
    if (closure.referenced.assets.mode !== 'filter') {
        throw new Error('The referenced set is not a filter.')
    }
    return closure.referenced.assets.holds
}

describe('the .rtb export of a profile that holds risutaniumCharMeta', () => {
    test('R4 reproducer: the referenced set holds the thumbnail of a readable value and no other name', async () => {
        const holds = await referencedHolds({ v: 1, entries: [{ chaId: 'cha-main', thumb: THUMB }] })
        expect(holds(THUMB)).toBe(true)
        expect(holds('assets/metaother0123456789.jpg')).toBe(false)
    })

    test('R4 reproducer: a value this build cannot read keeps its thumb and a path outside entries[].thumb', async () => {
        const holds = await referencedHolds({ v: 99, entries: [{ chaId: 'cha-main', thumb: THUMB, x: { pic: EXTRA } }] })
        expect(holds(THUMB)).toBe(true)
        expect(holds(EXTRA)).toBe(true)
    })
})
