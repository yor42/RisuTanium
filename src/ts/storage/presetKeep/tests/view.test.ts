// @vitest-environment node
// The pure view model: rows come from the real store (captures and trashes on the memory double) read back through
// `readIndex`, the way the lists read them.
import { describe, expect, test } from 'vitest'
import type { botPreset } from 'src/ts/storage/database.svelte'
import { languageEnglish } from 'src/lang/en'
import { createPresetKeepStore, type MarkerHeads } from '../adapter'
import { DAY_MS, type IndexRow } from '../layout'
import { createMemoryBackend } from '../memory'
import {
    KIND_LABEL,
    deleteNotice,
    kindLabelKey,
    listNotice,
    listedPids,
    manualNotice,
    pointItems,
    restorePointNotice,
    trashItems,
    trashRestoreNotice,
    type PresetKeepNoticeKey,
} from '../view'

const NOW = 100 * DAY_MS
const NONE: ReadonlySet<string> = new Set()
const NO_HEADS: MarkerHeads = { names: new Map(), unreadable: new Set() }

function preset(name: string): botPreset {
    return { name, mainPrompt: 'm' } as botPreset
}

async function fixture() {
    const backend = createMemoryBackend()
    const store = createPresetKeepStore(backend)
    const index = async (): Promise<IndexRow[]> => {
        const result = await store.readIndex()
        if (!result.ok) {
            throw new Error('unreadable')
        }
        return result.rows
    }
    return { backend, store, index }
}

describe('pointItems', () => {
    test('T12 the points of one preset come newest n first, with their kind label', async () => {
        const { store, index } = await fixture()
        for (const [pid, kind] of [['a', 'firstChange'], ['b', 'manual'], ['a', 'quiet'], ['a', 'beforeRestore']] as const) {
            await store.capture([{ pid, kind, name: pid, slot: preset(pid) }], { now: 1, liveIds: NONE, protect: [] })
        }
        const items = pointItems(await index(), 'a')
        expect(items.map((item) => [item.n, item.kind, item.labelKey])).toEqual([
            [4, 'beforeRestore', 'presetPointKindBeforeRestore'],
            [3, 'quiet', 'presetPointKindQuiet'],
            [1, 'firstChange', 'presetPointKindFirstChange'],
        ])
    })

    test('T12 an unknown kind (also an inherited name) reads as the generic restore point', async () => {
        const { store, index } = await fixture()
        await store.capture([{ pid: 'a', kind: 'fromTheFuture', name: 'a', slot: preset('a') }], { now: 1, liveIds: NONE, protect: [] })
        expect(pointItems(await index(), 'a').map((item) => item.labelKey)).toEqual(['presetPointKindOther'])
        expect(kindLabelKey('__proto__')).toBe('presetPointKindOther')
        expect(kindLabelKey('toString')).toBe('presetPointKindOther')
        expect(kindLabelKey('manual')).toBe('presetPointKindManual')
    })

    test('T12 every label key is an English text', () => {
        for (const key of [...Object.values(KIND_LABEL), 'presetPointKindOther'] as const) {
            expect(typeof languageEnglish[key]).toBe('string')
        }
    })
})

describe('trashItems', () => {
    test('T12 newest deletion first, a tie by the later index, live ids excluded, names and unreadable carried', async () => {
        const { store, index } = await fixture()
        await store.trash({ pid: 'old', preset: preset('Old'), now: NOW - 10 * DAY_MS })
        await store.trash({ pid: 'tie1', preset: preset('Tie1'), now: NOW - 2 * DAY_MS })
        await store.trash({ pid: 'tie2', preset: preset('Tie2'), now: NOW - 2 * DAY_MS })
        await store.trash({ pid: 'live', preset: preset('Live'), now: NOW - DAY_MS })
        const heads: MarkerHeads = { names: new Map([['old', 'Old'], ['tie2', 'Tie2']]), unreadable: new Set(['tie1']) }
        const rows = await index()
        const items = trashItems(rows, new Set(['live']), heads, NOW)
        expect(items.map((item) => item.pid)).toEqual(['tie2', 'tie1', 'old'])
        expect(items[0]).toMatchObject({ name: 'Tie2', unreadable: false, daysAgo: 2 })
        expect(items[1]).toMatchObject({ name: null, unreadable: true })
        expect(items[2]).toMatchObject({ name: 'Old', daysAgo: 10 })
        expect(listedPids(rows, new Set(['live']))).toEqual(['old', 'tie1', 'tie2'])
    })

    test('T12 a deletion time in the future reads as zero days', async () => {
        const { store, index } = await fixture()
        await store.trash({ pid: 'future', preset: preset('F'), now: NOW + 5 * DAY_MS })
        expect(trashItems(await index(), NONE, NO_HEADS, NOW)[0].daysAgo).toBe(0)
    })

    test('T12 the English "Deleted ... ago" text reads today, 1 day and N days', () => {
        expect(languageEnglish.presetDeletedDaysAgo(0)).toBe('Deleted today')
        expect(languageEnglish.presetDeletedDaysAgo(1)).toBe('Deleted 1 day ago')
        expect(languageEnglish.presetDeletedDaysAgo(5)).toBe('Deleted 5 days ago')
    })
})

describe('notice tables', () => {
    const english = (key: PresetKeepNoticeKey | null): string | null => key === null ? null : String(languageEnglish[key])

    test.each([
        [{ ok: true }, 'presetRestored'],
        [{ ok: false, reason: 'notLoaded' }, 'presetKeepUnavailable'],
        [{ ok: false, reason: 'unavailable' }, 'presetKeepUnavailable'],
        [{ ok: false, reason: 'gone' }, 'studioRefusalPresetGone'],
        [{ ok: false, reason: 'pointGone' }, 'presetRestorePointGone'],
        [{ ok: false, reason: 'failed' }, 'presetRestoreFailed'],
        [{ ok: false, reason: 'cancelled' }, null],
    ] as const)('T7 restore point %j', (result, key) => {
        expect(restorePointNotice(result)).toBe(key)
        expect(english(restorePointNotice(result))).toBe(key === null ? null : String(languageEnglish[key]))
    })

    test.each([
        [{ ok: true, id: 'g' }, 'presetRestored'],
        [{ ok: false, reason: 'notLoaded' }, 'presetKeepUnavailable'],
        [{ ok: false, reason: 'unavailable' }, 'presetKeepUnavailable'],
        [{ ok: false, reason: 'inList' }, 'presetTrashInList'],
        [{ ok: false, reason: 'gone' }, 'presetTrashGone'],
        [{ ok: false, reason: 'unreadable' }, 'presetKeepUnreadable'],
        [{ ok: false, reason: 'failed' }, 'presetTrashRestoreFailed'],
    ] as const)('T7 restore from trash %j', (result, key) => {
        expect(trashRestoreNotice(result)).toBe(key)
    })

    test.each([
        [{ ok: true }, 'presetRestorePointSaved'],
        [{ ok: false, reason: 'notLoaded' }, 'presetKeepUnavailable'],
        [{ ok: false, reason: 'unavailable' }, 'presetKeepUnavailable'],
        [{ ok: false, reason: 'gone' }, 'studioRefusalPresetGone'],
        [{ ok: false, reason: 'unreadable' }, 'presetKeepUnreadable'],
        [{ ok: false, reason: 'failed' }, 'presetRestorePointSaveFailed'],
    ] as const)('T7 manual save %j', (result, key) => {
        expect(manualNotice(result)).toBe(key)
    })

    test.each([
        [{ ok: true }, null],
        [{ ok: false, reason: 'unavailable' }, 'presetKeepUnavailable'],
        [{ ok: false, reason: 'notLoaded' }, 'presetKeepUnavailable'],
        [{ ok: false, reason: 'unreadable' }, 'presetKeepUnreadable'],
        [{ ok: false, reason: 'failed' }, 'presetKeepDeleteFailed'],
        [{ ok: false, reason: 'cancelled' }, null],
    ] as const)('T7 delete %j', (result, key) => {
        expect(deleteNotice(result)).toBe(key)
    })

    test.each([
        ['unavailable', 'presetKeepUnavailable'],
        ['notLoaded', 'presetKeepUnavailable'],
        ['failed', 'presetKeepUnavailable'],
        ['unreadable', 'presetKeepUnreadable'],
    ] as const)('T7 list read %s', (reason, key) => {
        expect(listNotice({ ok: false, reason })).toBe(key)
    })

    test('T7 every key a table answers is an English text', () => {
        const keys: PresetKeepNoticeKey[] = [
            'presetRestored', 'presetRestorePointSaved', 'presetRestoreFailed', 'presetRestorePointSaveFailed', 'presetRestorePointGone',
            'presetKeepUnavailable', 'presetKeepUnreadable', 'presetTrashInList', 'presetTrashGone', 'presetTrashRestoreFailed',
            'presetKeepDeleteFailed', 'studioRefusalPresetGone',
        ]
        for (const key of keys) {
            expect(typeof languageEnglish[key]).toBe('string')
        }
    })
})
