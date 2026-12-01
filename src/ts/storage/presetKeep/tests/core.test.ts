// @vitest-environment node
// The planners and the store ops over the memory backend: caps and eviction order, protected points,
// marker replacement, restore stamps, purge expiry and the live-id guards. Stored bytes come from the
// store's own writers; only the "later producer" cases hand-edit a real index, and say so.
import { describe, expect, test } from 'vitest'
import type { botPreset } from 'src/ts/storage/database.svelte'
import { createPresetKeepStore, type PresetKeepStore } from '../adapter'
import { snapshotPreset } from '../fieldClass'
import {
    liveIdSet,
    loadState,
    deletedDaysAgo,
    listedMarkers,
    planPurge,
    pointsOf,
    preparePoints,
    type CaptureEntry,
} from '../core'
import {
    DAY_MS,
    HEADER_KEY,
    INDEX_KEY,
    TOTAL_CAP,
    isMarkerRow,
    isPointRow,
    markerKey,
    pointKey,
    serializeIndex,
    type MarkerRow,
    type PointRow,
} from '../layout'
import { createMemoryBackend, type MemoryKeepBackend } from '../memory'

const NONE: ReadonlySet<string> = new Set()
const MIB = 1024 * 1024

function preset(name: string, extra: Partial<botPreset> = {}): botPreset {
    return { name, mainPrompt: 'm', ...extra } as botPreset
}

function entry(pid: string, bytes = 0, kind = 'quiet'): CaptureEntry {
    return { pid, kind, name: pid, slot: preset(pid, { mainPrompt: 'x'.repeat(bytes) }) }
}

function setup(): { backend: MemoryKeepBackend; store: PresetKeepStore } {
    const backend = createMemoryBackend()
    return { backend, store: createPresetKeepStore(backend) }
}

async function points(store: PresetKeepStore): Promise<PointRow[]> {
    const index = await store.readIndex()
    if (!index.ok) {
        throw new Error('unreadable')
    }
    return index.rows.filter(isPointRow)
}

async function markers(store: PresetKeepStore): Promise<MarkerRow[]> {
    const index = await store.readIndex()
    if (!index.ok) {
        throw new Error('unreadable')
    }
    return index.rows.filter(isMarkerRow)
}

async function capture(store: PresetKeepStore, entries: CaptureEntry[], now = 1000, liveIds: ReadonlySet<string> = NONE, protect: { pid: string; n: number }[] = []) {
    return store.capture(entries, { now, liveIds, protect })
}

const ns = (rows: PointRow[], pid: string): number[] => rows.filter((r) => r.pid === pid).map((r) => r.n).sort((a, b) => a - b)

describe('capture and per-preset cap', () => {
    test('R5: the 11th point of a preset evicts its oldest and deletes that value key', async () => {
        const { backend, store } = setup()
        for (let i = 0; i < 11; i++) {
            await capture(store, [entry('a')])
        }
        expect(ns(await points(store), 'a')).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
        expect(backend.data.has(pointKey('a', 1))).toBe(false)
        expect(backend.data.has(pointKey('a', 2))).toBe(true)
    })

    test('R7b: eviction orders by n, never by the clock', async () => {
        const { store } = setup()
        for (let i = 0; i < 11; i++) {
            await capture(store, [entry('a')], 100000 - i * 1000)
        }
        expect(ns(await points(store), 'a')).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    })

    test('two concurrent captures allocate distinct n', async () => {
        const { store } = setup()
        const [one, two] = await Promise.all([capture(store, [entry('a')]), capture(store, [entry('b')])])
        expect(one.ok && two.ok).toBe(true)
        const all = (await points(store)).map((r) => r.n).sort()
        expect(all).toEqual([1, 2])
    })
})

describe('total and byte caps', () => {
    async function fill(store: PresetKeepStore, live: ReadonlySet<string>): Promise<void> {
        for (const pid of ['L', 'x1', 'x2', 'x3', 'x4', 'x5', 'x6', 'x7', 'x8', 'x9']) {
            for (let i = 0; i < 10; i++) {
                await capture(store, [entry(pid)], 1000, live)
            }
        }
    }

    test('R6: the 101st point evicts the oldest point of a preset that is not live before a live one', async () => {
        const { store } = setup()
        const live = new Set(['L'])
        await fill(store, live)
        expect((await points(store)).length).toBe(100)
        await capture(store, [entry('y')], 1000, live)
        const rows = await points(store)
        expect(rows.length).toBe(100)
        expect(ns(rows, 'L').length).toBe(10)
        expect(ns(rows, 'x1')).toEqual([12, 13, 14, 15, 16, 17, 18, 19, 20])
    })

    test('R6: with every preset live the oldest point goes', async () => {
        const { store } = setup()
        const live = new Set(['L', 'x1', 'x2', 'x3', 'x4', 'x5', 'x6', 'x7', 'x8', 'x9', 'y'])
        await fill(store, live)
        await capture(store, [entry('y')], 1000, live)
        expect(ns(await points(store), 'L')).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10])
    })

    test('R14 store part: a batch above 100 keeps the first 100 and evicts only older points', async () => {
        const { backend, store } = setup()
        for (let i = 0; i < 5; i++) {
            await capture(store, [entry(`old${i}`)])
        }
        const batch = Array.from({ length: TOTAL_CAP + 1 }, (_, i) => entry(`b${i}`))
        const result = await capture(store, batch)
        expect(result.ok && result.written.length).toBe(TOTAL_CAP)
        const rows = await points(store)
        expect(rows.length).toBe(TOTAL_CAP)
        expect(rows.every((r) => r.pid.startsWith('b') && r.pid !== `b${TOTAL_CAP}`)).toBe(true)
        expect([...backend.data.keys()].filter((k) => k.includes('old')).length).toBe(0)
    })

    test('only the first 100 entries are cloned and serialized', () => {
        const entries: CaptureEntry[] = Array.from({ length: TOTAL_CAP }, (_, i) => entry(`p${i}`))
        entries.push({
            pid: 'late',
            kind: 'quiet',
            name: 'late',
            get slot(): botPreset {
                throw new Error('entry past the cut was read')
            },
        })
        expect(preparePoints(entries).length).toBe(TOTAL_CAP)
    })

    test('R7: the byte cap counts points only, never evicts rows of its own plan and never refuses a capture', async () => {
        const { store } = setup()
        await capture(store, [entry('a', 17 * MIB)])
        await capture(store, [entry('b', 17 * MIB)])
        expect((await points(store)).map((r) => r.pid)).toEqual(['b'])
        const both = await capture(store, [entry('c', 17 * MIB), entry('d', 17 * MIB)])
        expect(both.ok).toBe(true)
        expect((await points(store)).map((r) => r.pid).sort()).toEqual(['c', 'd'])
    })

    test('M22: a protected point survives byte-cap eviction', async () => {
        const { store } = setup()
        await capture(store, [entry('a', 17 * MIB)])
        await capture(store, [entry('b', 17 * MIB)], 1000, NONE, [{ pid: 'a', n: 1 }])
        expect((await points(store)).map((r) => r.pid).sort()).toEqual(['a', 'b'])
    })

    test('M22 per-preset pass: a beforeRestore capture of the oldest of 10 points keeps the protected point', async () => {
        const { store } = setup()
        for (let i = 0; i < 10; i++) {
            await capture(store, [entry('a')])
        }
        await capture(store, [entry('a', 0, 'beforeRestore')], 2000, NONE, [{ pid: 'a', n: 1 }])
        expect(ns(await points(store), 'a')).toEqual([1, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    })

    test('R7: a marker is never refused for size and its bytes do not count toward the point cap', async () => {
        const { store } = setup()
        const big = await store.trash({ pid: 'm', preset: preset('m', { mainPrompt: 'x'.repeat(33 * MIB) }), now: 1 })
        expect(big.ok).toBe(true)
        await capture(store, [entry('a', 1 * MIB)])
        await capture(store, [entry('b', 1 * MIB)])
        expect((await points(store)).length).toBe(2)
        expect((await markers(store)).length).toBe(1)
    })
})

describe('Recently Deleted markers', () => {
    test('R4d: trashing over an existing marker leaves one row, counts its bytes once and clears restoredAt', async () => {
        const { backend, store } = setup()
        await store.trash({ pid: 'p', preset: preset('first'), now: 10 })
        await store.stampRestore({ pid: 'p', now: 20 })
        const second = preset('second', { mainPrompt: 'y'.repeat(500) })
        await store.trash({ pid: 'p', preset: second, now: 30 })
        const rows = await markers(store)
        expect(rows).toEqual([{ k: 'del', pid: 'p', deletedAt: 30, bytes: new TextEncoder().encode(backend.data.get(markerKey('p')) ?? '').length }])
        expect(backend.data.get(markerKey('p'))).toContain('"second"')
        expect([...backend.data.keys()].filter((k) => k.startsWith('v1/del/')).length).toBe(1)
    })

    test('L8: a preset without an id is refused and nothing is written', async () => {
        const { backend, store } = setup()
        const result = await store.trash({ pid: '', preset: preset('x'), now: 1 })
        expect(result).toEqual({ ok: false, reason: 'noId' })
        expect(backend.data.size).toBe(0)
    })

    test('R9 store part: a stamp on an absent marker is gone and writes nothing; a stamp keeps the marker', async () => {
        const { backend, store } = setup()
        expect(await store.stampRestore({ pid: 'p', now: 5 })).toEqual({ ok: false, reason: 'gone' })
        expect(backend.data.size).toBe(0)
        await store.trash({ pid: 'p', preset: preset('p'), now: 10 })
        const stamped = await store.stampRestore({ pid: 'p', now: 20 })
        expect(stamped.ok && stamped.preset.name).toBe('p')
        const rows = await markers(store)
        expect(rows.length).toBe(1)
        expect(rows[0].restoredAt).toBe(20)
        expect(backend.data.has(markerKey('p'))).toBe(true)
    })

    test('a stamp on a marker value of a later version answers gone and writes nothing', async () => {
        const { backend, store } = setup()
        await store.trash({ pid: 'm', preset: preset('m'), now: 1 })
        backend.data.set(markerKey('m'), '{"v":2,"preset":{}}')
        const before = JSON.stringify([...backend.data])
        expect(await store.stampRestore({ pid: 'm', now: 2 })).toEqual({ ok: false, reason: 'gone' })
        expect(JSON.stringify([...backend.data])).toBe(before)
    })

    test('R9b: a stamped marker survives purge and deleteMarkers while its preset is live, and is listed again when it is not', async () => {
        const { store } = setup()
        await store.trash({ pid: 'p', preset: preset('p'), now: 0 })
        await store.stampRestore({ pid: 'p', now: 29 * DAY_MS })
        const live = new Set(['p'])
        await store.purge({ now: 31 * DAY_MS, liveIds: live })
        await store.deleteMarkers({ pids: ['p'], liveIds: live })
        expect((await markers(store)).length).toBe(1)
        const rows = await markers(store)
        expect(listedMarkers(rows, NONE).map((r) => r.pid)).toEqual(['p'])
        expect(listedMarkers(rows, live)).toEqual([])
    })

    test('R9c / M20: expiry counts from the newer of deletion and restore stamp', async () => {
        const { store } = setup()
        await store.trash({ pid: 'p', preset: preset('p'), now: 0 })
        await store.stampRestore({ pid: 'p', now: 29.99 * DAY_MS })
        await store.purge({ now: 30.01 * DAY_MS, liveIds: NONE })
        expect((await markers(store)).length).toBe(1)
        await store.purge({ now: (29.99 + 30) * DAY_MS, liveIds: NONE })
        expect((await markers(store)).length).toBe(0)
    })

    test('R9d / M17 / M19: a live preset survives deleteMarkers with its points; a non-live one loses marker, value and points', async () => {
        const { backend, store } = setup()
        await store.trash({ pid: 'p', preset: preset('p'), now: 0 })
        await capture(store, [entry('p'), entry('q')])
        await store.deleteMarkers({ pids: ['p'], liveIds: new Set(['p']) })
        expect((await markers(store)).length).toBe(1)
        expect(ns(await points(store), 'p')).toEqual([1])
        const gone = await store.deleteMarkers({ pids: ['p'], liveIds: NONE })
        expect(gone).toEqual({ ok: true, removed: ['p'] })
        expect((await markers(store)).length).toBe(0)
        expect(backend.data.has(markerKey('p'))).toBe(false)
        expect(backend.data.has(pointKey('p', 1))).toBe(false)
        expect(ns(await points(store), 'q')).toEqual([2])
    })

    test('R9e: an expired marker of a live preset goes, its points stay', async () => {
        const { store } = setup()
        await store.trash({ pid: 'p', preset: preset('p'), now: 0 })
        await capture(store, [entry('p')])
        await store.purge({ now: 30 * DAY_MS, liveIds: new Set(['p']) })
        expect((await markers(store)).length).toBe(0)
        expect(ns(await points(store), 'p')).toEqual([1])
        await store.trash({ pid: 'p', preset: preset('p'), now: 31 * DAY_MS })
        await store.purge({ now: 61 * DAY_MS, liveIds: NONE })
        expect(ns(await points(store), 'p')).toEqual([])
    })

    test('R10: a backward clock expires nothing and the age line clamps at zero', async () => {
        const { store } = setup()
        await store.trash({ pid: 'p', preset: preset('p'), now: 1e12 })
        await store.purge({ now: 0, liveIds: NONE })
        expect((await markers(store)).length).toBe(1)
        expect(deletedDaysAgo(0, 1e12)).toBe(0)
        expect(deletedDaysAgo(3 * DAY_MS + 1, 0)).toBe(3)
    })

    test('a purge with nothing expired plans no write at all', async () => {
        const { backend, store } = setup()
        await store.trash({ pid: 'p', preset: preset('p'), now: 100 })
        const state = loadState(new Map([[HEADER_KEY, backend.data.get(HEADER_KEY)], [INDEX_KEY, backend.data.get(INDEX_KEY)]]))
        expect(state).not.toBeNull()
        const plan = planPurge(state!, { now: 200, liveIds: NONE })
        expect(plan.hdr).toBeUndefined()
        expect(plan.idx).toBeUndefined()
        expect(plan.puts).toEqual([])
        expect(plan.deletes).toEqual([])
    })
})

describe('snapshot at entry (S1)', () => {
    test('A5: mutating the caller object after the call and before the transaction runs does not change the stored value', async () => {
        const { backend, store } = setup()
        const source = preset('before', { mainPrompt: 'original' })
        const hold = backend.holdNext()
        const pending = capture(store, [{ pid: 'p', kind: 'manual', name: 'n', slot: source }])
        source.mainPrompt = 'mutated'
        source.name = 'mutated'
        hold.release()
        await pending
        const stored = backend.data.get(pointKey('p', 1)) ?? ''
        expect(stored).toBe(JSON.stringify({ v: 1, name: 'n', slot: { name: 'before', mainPrompt: 'original' } }))
    })

    test('A5: the same holds for a trashed preset', async () => {
        const { backend, store } = setup()
        const source = preset('before', { mainPrompt: 'original' })
        const hold = backend.holdNext()
        const pending = store.trash({ pid: 'p', preset: source, now: 1 })
        source.mainPrompt = 'mutated'
        hold.release()
        await pending
        expect(backend.data.get(markerKey('p'))).toBe(JSON.stringify({ v: 1, preset: { name: 'before', mainPrompt: 'original' } }))
    })

    test('a preparation failure rejects instead of throwing at the call site', async () => {
        const { backend, store } = setup()
        const unserializable = { name: 'x', big: 1n } as unknown as botPreset
        let pending: Promise<unknown> | undefined
        expect(() => {
            pending = store.trash({ pid: 'x', preset: unserializable, now: 1 })
        }).not.toThrow()
        await expect(pending).rejects.toThrow()
        expect(() => {
            pending = store.capture([{ pid: 'x', kind: 'quiet', name: 'x', slot: unserializable }], { now: 1, liveIds: NONE, protect: [] })
        }).not.toThrow()
        await expect(pending).rejects.toThrow()
        expect(backend.data.size).toBe(0)
    })

    test('a run issued while another is held waits behind it', async () => {
        const { store, backend } = setup()
        const hold = backend.holdNext()
        const first = capture(store, [entry('a')])
        const second = capture(store, [entry('b')])
        hold.release()
        await Promise.all([first, second])
        const rows = await points(store)
        expect(rows.map((r) => `${r.pid}${r.n}`)).toEqual(['a1', 'b2'])
    })
})

describe('reads and small planners', () => {
    test('pointsOf orders by n, newest first; deletePoint removes one point and its value', async () => {
        const { backend, store } = setup()
        await capture(store, [entry('a'), entry('a'), entry('b')])
        expect(pointsOf(await points(store), 'a').map((r) => r.n)).toEqual([2, 1])
        expect(await store.deletePoint({ pid: 'a', n: 1 })).toEqual({ ok: true, removed: true })
        expect(backend.data.has(pointKey('a', 1))).toBe(false)
        expect(await store.deletePoint({ pid: 'a', n: 1 })).toEqual({ ok: true, removed: false })
        expect((await store.readPoint('a', 2))?.name).toBe('a')
        expect(await store.readPoint('a', 1)).toBeNull()
    })

    test('L1: liveIdSet is null unless botPresets is an array, and keeps only non-empty string ids', () => {
        expect(liveIdSet(undefined)).toBeNull()
        expect(liveIdSet({ length: 1 })).toBeNull()
        expect(liveIdSet([{ id: 'a' }, { id: '' }, { id: 3 }, null, 'x', {}])).toEqual(new Set(['a']))
    })

    test('a point row index survives a round trip through serializeIndex unchanged', () => {
        const rows = [{ k: 'pt', pid: 'a', n: 1, kind: 'quiet', at: 1, bytes: 2 }]
        expect(JSON.parse(serializeIndex({ v: 1, rows }))).toEqual({ v: 1, rows })
    })
})

describe('skipIfSame: the equality skip of automatic captures', () => {
    const same = (pid: string, slot: botPreset, kind = 'quiet'): CaptureEntry => ({ pid, kind, name: slot.name, slot, skipIfSame: true })
    const body = (extra: Partial<botPreset> = {}): botPreset => preset('N', { jailbreak: 'j', ...extra })

    test('RE1 an equal newest point is not stored again; without the flag it is', async () => {
        const { store } = setup()
        const first = await capture(store, [same('p', body())])
        const second = await capture(store, [same('p', body())])
        expect(first.ok && first.written).toHaveLength(1)
        expect(second).toEqual({ ok: true, written: [] })
        expect(ns(await points(store), 'p')).toEqual([1])
        await capture(store, [{ pid: 'p', kind: 'quiet', name: 'N', slot: body() }])
        expect(ns(await points(store), 'p')).toEqual([1, 2])
    })

    test('RE2 only the newest point counts, and an earlier entry of the same batch is the newest', async () => {
        const { store } = setup()
        await capture(store, [same('p', body({ mainPrompt: 'one' }))])
        await capture(store, [same('p', body({ mainPrompt: 'two' }))])
        await capture(store, [same('p', body({ mainPrompt: 'one' }))])
        expect(ns(await points(store), 'p')).toEqual([1, 2, 3])
        await capture(store, [same('q', body()), same('q', body()), same('q', body({ mainPrompt: 'other' })), same('q', body())])
        expect(ns(await points(store), 'q')).toEqual([4, 5, 6])
    })

    test('RE3 a newest value of another version or one that does not parse is never skipped over', async () => {
        const { backend, store } = setup()
        await capture(store, [same('p', body())])
        const key = pointKey('p', 1)
        const stored = backend.data.get(key) as string
        backend.data.set(key, stored.replace('"v":1', '"v":2'))
        await capture(store, [same('p', body())])
        expect(ns(await points(store), 'p')).toEqual([1, 2])
        backend.data.set(pointKey('p', 2), 'x'.repeat(stored.length))
        await capture(store, [same('p', body())])
        expect(ns(await points(store), 'p')).toEqual([1, 2, 3])
    })

    test('RE6 the same content in another key order, with an own undefined key in the entry, is skipped', async () => {
        const { store } = setup()
        // The test setup stubs the clone with a JSON round trip, which drops an undefined key; production keeps it.
        const stubbed = globalThis.safeStructuredClone
        globalThis.safeStructuredClone = <T>(value: T): T => structuredClone(value)
        try {
            const one = { name: 'N', mainPrompt: 'p', jailbreak: 'j' } as botPreset
            const two = { jailbreak: 'j', mainPrompt: 'p', name: 'N', rtTestUndefined: undefined } as unknown as botPreset
            expect(JSON.stringify(one)).not.toBe(JSON.stringify(two))
            expect(JSON.stringify(one)).toHaveLength(JSON.stringify(two).length)
            expect(Object.hasOwn(snapshotPreset(two), 'rtTestUndefined')).toBe(true)
            await capture(store, [same('p', one)])
            await capture(store, [same('p', two)])
            expect(await points(store)).toHaveLength(1)
        } finally {
            globalThis.safeStructuredClone = stubbed
        }
    })
})
