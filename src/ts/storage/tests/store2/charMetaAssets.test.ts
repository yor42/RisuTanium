/**
 * The asset collectors over the per-character meta field `risutaniumCharMeta`: the store2 config list
 * (`deriveConfigAssets`) and the boot-time keep list (`getUncleanablesSync`) name the thumbnail a readable value
 * holds, and every path-form string of a value this build cannot read, at any depth. A memo text that only looks like a
 * path adds nothing. The values are literal v1 shapes; this file imports no meta module, so it also runs on a build
 * without the field.
 *
 * Titles: `reproducer` fails while a collector does not read the field; `guard` passes before and after.
 */
import { describe, expect, test, vi } from 'vitest'

// The collector is a function of the database; the modules below only start effects that need a live UI.
vi.mock('../../../translator/translator', () => ({}))
vi.mock('../../../parser/parser.svelte', () => ({ risuChatParser: vi.fn() }))
vi.mock('../../../process/modules', () => ({ moduleUpdate: vi.fn() }))

import { getUncleanablesSync } from 'src/ts/globalApi.svelte'
import { AssetRefCollector, collectConfigAssets, deriveConfigAssets } from 'src/ts/storage/store2/lists'
import type { Database } from 'src/ts/storage/database.svelte'
import { listHolds } from './sweepFixtures'

const THUMB = 'assets/metathumb0123456789.jpg'
const THUMB_BASENAME = 'metathumb0123456789.jpg'
const EXTRA = 'assets/metaextra0123456789.png'
const EXTRA_BASENAME = 'metaextra0123456789.png'

type Slot = Record<string, unknown>

function dbOf(meta: unknown): Database {
    const db: Slot = { characters: [], modules: [], personas: [], characterOrder: [], customBackground: '', userIcon: '' }
    if (meta !== undefined) {
        db.risutaniumCharMeta = meta
    }
    return db as unknown as Database
}

const READABLE = () => ({ v: 1, entries: [{ chaId: 'cha-main', thumb: THUMB }] })
const UNREADABLE = () => ({ v: 99, entries: [{ chaId: 'cha-main', thumb: THUMB, x: { pic: EXTRA } }] })

describe('the store2 config list over risutaniumCharMeta', () => {
    test('R1 reproducer: the thumbnail of a readable value is a literal of the config list', () => {
        const list = deriveConfigAssets(dbOf(READABLE()), [])
        expect(listHolds(list, THUMB)).toBe(true)
        expect(list.l).toContain(THUMB_BASENAME)
    })

    test('R2b\' reproducer: a value this build cannot read keeps its thumb and a path outside entries[].thumb', () => {
        const list = deriveConfigAssets(dbOf(UNREADABLE()), [])
        expect(listHolds(list, THUMB)).toBe(true)
        expect(listHolds(list, EXTRA)).toBe(true)
    })

    test('G9 guard: a memo that only looks like a path adds nothing', () => {
        const memos = ['assets/ my note', 'assets/x', '가'.repeat(2000), 'assets/a.png and more']
        const list = deriveConfigAssets(dbOf({ v: 1, entries: memos.map((memo, i) => ({ chaId: `cha-${i}`, memo })) }), [])
        expect(list).toEqual(deriveConfigAssets(dbOf(undefined), []))
    })

    test('guard: an absent field, null and a non-object derive nothing and do not throw', () => {
        for (const value of [undefined, null, 'x', 5, []]) {
            const list = deriveConfigAssets(dbOf(value), [])
            expect(list.l).toEqual([])
        }
    })
})

const ASSISTANT_ICON = 'assets/assistanticon0123456789.png'
const ASSISTANT_STATE = 'assets/assistantstate0123456789.gif'
const ASSISTANT_FUTURE = 'assets/assistantfuture0123456789.webp'

function assistantDb(): Database {
    const db = dbOf(undefined) as unknown as Slot
    db.utilityAssistants = [
        { v: 1, id: 'assistant-one', presetId: 'preset-one', name: 'A', icon: ASSISTANT_ICON, states: { working: ASSISTANT_STATE } },
        { v: 9, id: 'assistant-future', presetId: 'preset-future', future: { pic: ASSISTANT_FUTURE } },
    ]
    return db as unknown as Database
}

describe('the collectors over utilityAssistants', () => {
    test('R5 reproducer: the config list names the icon, the state image and the key of a record this build cannot read', () => {
        const list = deriveConfigAssets(assistantDb(), [])
        for (const key of [ASSISTANT_ICON, ASSISTANT_STATE, ASSISTANT_FUTURE]) {
            expect(listHolds(list, key), key).toBe(true)
        }
    })

    test('R5 reproducer: the boot keep list keeps the same three', () => {
        expect(getUncleanablesSync(assistantDb()).sort()).toEqual(['assistanticon0123456789.png', 'assistantstate0123456789.gif', 'assistantfuture0123456789.webp'].sort())
    })

    test('guard: the scope that leaves assistants out names none of them and still names the other config fields', () => {
        const db = assistantDb() as unknown as Slot
        db.userIcon = 'assets/usericon0123456789.png'
        const collector = new AssetRefCollector()
        collectConfigAssets(collector, db, [], undefined, 'without-assistants')
        const list = collector.toList()

        expect(listHolds(list, 'assets/usericon0123456789.png')).toBe(true)
        for (const key of [ASSISTANT_ICON, ASSISTANT_STATE, ASSISTANT_FUTURE]) {
            expect(listHolds(list, key), key).toBe(false)
        }
    })

    test('guard: an absent field, null and a non-object derive nothing and do not throw', () => {
        for (const value of [undefined, null, 'x', 5, []]) {
            const db = dbOf(undefined) as unknown as Slot
            if (value !== undefined) {
                db.utilityAssistants = value
            }
            expect(deriveConfigAssets(db as unknown as Database, []).l).toEqual([])
            expect(getUncleanablesSync(db as unknown as Database)).toEqual([])
        }
    })
})

describe('getUncleanablesSync over risutaniumCharMeta', () => {
    test('R2 reproducer: the thumbnail of a readable value keeps its basename', () => {
        expect(getUncleanablesSync(dbOf(READABLE()))).toEqual([THUMB_BASENAME])
    })

    test('R2b\' reproducer: a value this build cannot read keeps its thumb and a path outside entries[].thumb', () => {
        const kept = getUncleanablesSync(dbOf(UNREADABLE()))
        expect(kept).toContain(THUMB_BASENAME)
        expect(kept).toContain(EXTRA_BASENAME)
    })

    test('G9 guard: a memo that only looks like a path adds nothing', () => {
        const memos = ['assets/ my note', 'assets/x', '가'.repeat(2000), 'assets/a.png and more']
        expect(getUncleanablesSync(dbOf({ v: 1, entries: memos.map((memo, i) => ({ chaId: `cha-${i}`, memo })) }))).toEqual([])
    })

    test('guard: an absent field, null and a non-object keep nothing and do not throw', () => {
        for (const value of [undefined, null, 'x', 5, []]) {
            expect(getUncleanablesSync(dbOf(value))).toEqual([])
        }
    })
})
