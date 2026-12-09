// @vitest-environment happy-dom

/**
 * `buildThumbKeepSet` (the boot sweep of the library thumbnail store, `avatarThumb.ts`) over `risutaniumCharMeta`: the
 * keep set holds the thumbnail of a readable value and every path-form string of a value this build cannot read, beside
 * the profile and folder images; a memo that only looks like a path adds nothing. The values are literal v1 shapes and this
 * file imports no meta module.
 *
 * Titles: `reproducer` fails while the keep set does not read the field; `guard` passes before and after.
 * MOCKED: the same modules as `avatarThumb.test.ts`, purely so the module loads.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
            iterate: vi.fn(async () => {}),
        }),
    },
}))

vi.mock(
    import('../globalApi.svelte'),
    () =>
        ({
            readImage: vi.fn(async () => undefined),
            getFileSrc: vi.fn(async (loc: string) => `data:mock-image;loc=${loc}`),
            checkCharOrder: vi.fn(),
            requiresFullEncoderReload: { state: false },
            AppendableBuffer: class {},
            VirtualWriter: class {},
            LocalWriter: class {},
            BlankWriter: class {},
            downloadFile: vi.fn(),
            openURL: vi.fn(),
            loadAsset: vi.fn(),
            saveAsset: vi.fn(),
            globalFetch: vi.fn(),
            aiWatermarkingLawApplies: vi.fn(() => false),
            changeChatTo: vi.fn(),
            hubURL: '',
            getFetchLogs: vi.fn(() => []),
            getFetchData: vi.fn(() => ({})),
            aiLawApplies: vi.fn(() => false),
        }) as unknown as typeof import('../globalApi.svelte'),
)

vi.mock(
    import('../stores.svelte'),
    () =>
        ({
            DBState: { db: { characters: [], characterOrder: [] } },
            selIdState: { state: -1 },
        }) as unknown as typeof import('../stores.svelte'),
)

import { buildThumbKeepSet } from './avatarThumb'
import type { Database } from '../storage/database.svelte'

const THUMB = 'assets/metathumb0123456789.jpg'
const EXTRA = 'assets/metaextra0123456789.png'
const PROFILE = 'assets/profile0123456789.png'

function dbOf(meta: unknown): Database {
    const db: Record<string, unknown> = {
        characters: [{ chaId: 'cha-main', name: 'Main', image: PROFILE }],
        characterOrder: ['cha-main'],
    }
    if (meta !== undefined) {
        db.risutaniumCharMeta = meta
    }
    return db as unknown as Database
}

describe('buildThumbKeepSet over risutaniumCharMeta', () => {
    test('N18 reproducer: the thumbnail of a readable value is kept beside the profile image', () => {
        const keep = buildThumbKeepSet(dbOf({ v: 1, entries: [{ chaId: 'cha-main', thumb: THUMB }] }))
        expect([...keep].sort()).toEqual([PROFILE, THUMB].sort())
    })

    test('N18 reproducer: a value this build cannot read keeps its thumb and a path outside entries[].thumb', () => {
        const keep = buildThumbKeepSet(dbOf({ v: 99, entries: [{ chaId: 'cha-main', thumb: THUMB, x: { pic: EXTRA } }] }))
        expect(keep.has(THUMB)).toBe(true)
        expect(keep.has(EXTRA)).toBe(true)
    })

    test('G9 guard: a memo that only looks like a path adds nothing', () => {
        const memos = ['assets/ my note', 'assets/x', '가'.repeat(2000), 'assets/a.png and more']
        const keep = buildThumbKeepSet(dbOf({ v: 1, entries: memos.map((memo, i) => ({ chaId: `cha-${i}`, memo })) }))
        expect([...keep]).toEqual([PROFILE])
    })

    test('guard: an absent field, null and a non-object add nothing and do not throw', () => {
        for (const value of [undefined, null, 'x', 5, []]) {
            expect([...buildThumbKeepSet(dbOf(value))]).toEqual([PROFILE])
        }
    })
})
