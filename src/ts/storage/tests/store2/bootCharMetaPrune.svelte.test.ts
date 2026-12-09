/**
 * The boot's data repair (`repairBootDatabase`) over `risutaniumCharMeta`, run on the raw decoded tree before it is
 * installed: the 30-day purge of a trashed character removes its entry, and an orphan entry no slot carries is cleared on
 * every boot, even when nothing is due for purge. A boot that changed the field marks the boot write so the normal first
 * save persists it, and a boot that changed nothing does not. The values are literal v1 shapes and this file imports no
 * meta module. A mocked `markBootWrite` says nothing about the save that follows it.
 *
 * Titles: `reproducer` fails while the repair does not clear the entries; `guard` passes before and after.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const boot = vi.hoisted(() => ({ marks: 0 }))

vi.mock(import('src/ts/bootWindow'), async (importOriginal) => ({
    ...(await importOriginal()),
    markBootWrite: vi.fn(() => { boot.marks++ }),
}))
vi.mock(import('src/ts/alert'), async (importOriginal) => ({
    ...(await importOriginal()),
    alertToast: vi.fn(),
}))
vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} },
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        botMakerMode: writable(false),
        loadedStore: writable(false),
        LoadingStatusState: { text: '' },
        ReloadGUIPointer: writable(0),
        bodyIntercepterStore: writable(null),
        savingStoppedReason: writable(''),
        frozenSaveKeysStore: writable([]),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/process/modules'), () => ({
    moduleUpdate: vi.fn(async () => { }),
    refreshModules: vi.fn(),
    bumpModuleGui: vi.fn(),
}) as unknown as typeof import('src/ts/process/modules'))

import { repairBootDatabase } from 'src/ts/storage/bootRepair'
import { buildSmall } from 'src/ts/storage/tests/store2/codecFixtures'
import type { Database } from 'src/ts/storage/database.svelte'

type Entry = Record<string, unknown>

const DAY = 24 * 60 * 60 * 1000

beforeEach(() => {
    boot.marks = 0
    vi.spyOn(console, 'log').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    vi.restoreAllMocks()
})

/**
 * A raw tree as the boot decodes it: three characters, the second trashed `trashedDaysAgo` days ago (or not trashed), a
 * preset list and a persona the repairs leave alone (so their own boot write marks stay out of the count), and the meta
 * value `meta` when given.
 */
function rawTree(trashedDaysAgo: number | null, meta?: unknown): { db: Database, ids: string[] } {
    const db = buildSmall(3) as unknown as Entry
    const characters = db.characters as Entry[]
    if (trashedDaysAgo !== null) {
        characters[1].trashTime = Date.now() - trashedDaysAgo * DAY
    }
    db.botPresets = [{ name: 'Kept', id: 'preset-kept', slot: 1 }]
    db.botPresetsId = 0
    db.personas = [{ name: 'Alone', personaPrompt: '', icon: '', note: '', largePortrait: false, id: 'persona-1' }]
    db.selectedPersona = 0
    db.formatversion = 5
    if (meta !== undefined) {
        db.risutaniumCharMeta = meta
    }
    return { db: db as unknown as Database, ids: characters.map((slot) => String(slot.chaId)) }
}

const metaOf = (...chaIds: string[]) => ({ v: 1, entries: chaIds.map((chaId) => ({ chaId, memo: `memo of ${chaId}` })) })
const entryIds = (db: Database) => ((db as unknown as { risutaniumCharMeta: { entries: { chaId: string }[] } }).risutaniumCharMeta.entries).map((entry) => entry.chaId)

/** The marks the repair's own steps make on this tree, measured on a tree without the field. */
async function baselineMarks(trashedDaysAgo: number | null): Promise<number> {
    boot.marks = 0
    await repairBootDatabase(rawTree(trashedDaysAgo).db, { ask: false })
    const marks = boot.marks
    boot.marks = 0
    return marks
}

describe('repairBootDatabase over risutaniumCharMeta', () => {
    test('R7c\' reproducer: the purge of a 31-day-trashed slot removes its entry on the raw tree and marks the boot write', async () => {
        const baseline = await baselineMarks(31)
        const { db, ids } = rawTree(31)
        ;(db as unknown as { risutaniumCharMeta: unknown }).risutaniumCharMeta = metaOf(ids[0], ids[1], ids[2])

        const result = await repairBootDatabase(db, { ask: false })

        expect(result.purged.map((slot) => slot.chaId)).toEqual([ids[1]])
        expect(entryIds(db)).toEqual([ids[0], ids[2]])
        expect(boot.marks).toBe(baseline + 1)
    })

    test('R7e reproducer: an orphan entry is removed on a boot with nothing due for purge, and the boot write is marked', async () => {
        const baseline = await baselineMarks(null)
        const { db, ids } = rawTree(null)
        ;(db as unknown as { risutaniumCharMeta: unknown }).risutaniumCharMeta = metaOf(ids[0], 'orphan-z', ids[2])

        const result = await repairBootDatabase(db, { ask: false })

        expect(result.purged).toEqual([])
        expect(entryIds(db)).toEqual([ids[0], ids[2]])
        expect(boot.marks).toBe(baseline + 1)
    })

    test('guard: a 29-day-trashed slot keeps its entry, and an unchanged field marks nothing more', async () => {
        const baseline = await baselineMarks(29)
        const { db, ids } = rawTree(29)
        const meta = metaOf(ids[0], ids[1], ids[2])
        ;(db as unknown as { risutaniumCharMeta: unknown }).risutaniumCharMeta = structuredClone(meta)

        await repairBootDatabase(db, { ask: false })

        expect((db as unknown as { risutaniumCharMeta: unknown }).risutaniumCharMeta).toEqual(meta)
        expect(boot.marks).toBe(baseline)
    })

    test('guard: a value this build cannot read, an absent field and a null field are left as they are, with no mark', async () => {
        const baseline = await baselineMarks(31)
        const unreadable = { v: 99, entries: [{ chaId: 'orphan-z', memo: 'm', x: 1 }] }
        for (const value of [unreadable, undefined, null]) {
            const { db } = rawTree(31)
            if (value !== undefined) {
                ;(db as unknown as { risutaniumCharMeta: unknown }).risutaniumCharMeta = structuredClone(value)
            }
            boot.marks = 0

            await repairBootDatabase(db, { ask: false })

            expect(Object.hasOwn(db, 'risutaniumCharMeta')).toBe(value !== undefined)
            expect((db as unknown as { risutaniumCharMeta?: unknown }).risutaniumCharMeta).toEqual(value)
            expect(boot.marks).toBe(baseline)
        }
    })
})
