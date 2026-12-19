// @vitest-environment node
/**
 * A `.rtb` library export of a profile whose Hybrid assistants carry images: the export's referenced set names the icon,
 * the state images (a still `.png`, an animated `.webp` and `.gif`) and every path-form string of a record this build
 * cannot read. The store is the real producer's (`encodeDatabase` with the real list derivation, `rtbFixtures.ts`). A
 * mocked backend says nothing about a native one.
 *
 * Titles: `reproducer` fails while the config asset list does not name the image.
 */
import { describe, expect, test, vi } from 'vitest'
import { exportClosure } from 'src/ts/storage/store2/rtb/exportClosure'
import { buildSmall, type Obj } from './codecFixtures'
import { rtbWorld } from './rtbFixtures'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))

const hashed = (seed: string, extension: string): string => `assets/${seed.repeat(32)}.${extension}`
const ICON = hashed('4f', 'png')
const STATE_WEBP = hashed('5a', 'webp')
const STATE_GIF = hashed('6b', 'gif')
const FUTURE = hashed('7c', 'jpg')

async function referencedHolds(assistants: unknown): Promise<(name: string) => boolean> {
    const database = JSON.parse(JSON.stringify(buildSmall(2))) as Obj
    database.utilityAssistants = assistants
    const world = await rtbWorld({ layout: 1, database })
    const closure = await exportClosure(await world.open(), { onUnits: async () => { } })
    expect(closure.referenced.notices).toEqual([])
    expect(closure.referenced.assets.mode).toBe('filter')
    if (closure.referenced.assets.mode !== 'filter') {
        throw new Error('The referenced set is not a filter.')
    }
    return closure.referenced.assets.holds
}

describe('the .rtb export of a profile whose assistants carry images', () => {
    test('T8 reproducer: the referenced set holds the icon and every state image of a readable record, and no other name', async () => {
        const holds = await referencedHolds([{ v: 1, id: 'assistant-one', presetId: 'preset-one', name: 'A', icon: ICON, states: { working: STATE_WEBP, done: STATE_GIF } }])
        expect(holds(ICON)).toBe(true)
        expect(holds(STATE_WEBP)).toBe(true)
        expect(holds(STATE_GIF)).toBe(true)
        expect(holds(hashed('8d', 'png'))).toBe(false)
    })

    test('T8 reproducer: a record this build cannot read keeps every path-form string it holds', async () => {
        const holds = await referencedHolds([
            { v: 1, id: 'assistant-one', presetId: 'preset-one', name: 'A', icon: ICON },
            { v: 9, id: 'assistant-future', presetId: 'preset-future', future: { pic: FUTURE } },
        ])
        expect(holds(ICON)).toBe(true)
        expect(holds(FUTURE)).toBe(true)
    })
})
