// @vitest-environment node
// The frozen layout: exact keys and exact value strings for fixed inputs, and the never-overwrite-
// what-this-build-cannot-read rule for a later version. The golden literals are the contract; they are
// not recomputed from the code under test.
import { describe, expect, test } from 'vitest'
import type { botPreset } from 'src/ts/storage/database.svelte'
import { createPresetKeepStore, type PresetKeepStore } from '../adapter'
import { HEADER_KEY, INDEX_KEY, markerKey, pointKey } from '../layout'
import { createMemoryBackend, type MemoryKeepBackend } from '../memory'

const NONE: ReadonlySet<string> = new Set()
const PID = 'a/b c%'

function setup(): { backend: MemoryKeepBackend; store: PresetKeepStore } {
    const backend = createMemoryBackend()
    return { backend, store: createPresetKeepStore(backend) }
}

function preset(extra: Record<string, unknown>): botPreset {
    return { name: 'Prøset ✨', mainPrompt: 'hi', ...extra } as botPreset
}

function snapshotOf(backend: MemoryKeepBackend): Record<string, string> {
    return Object.fromEntries([...backend.data.entries()].sort(([a], [b]) => (a < b ? -1 : 1)))
}

describe('G1: golden keys and values', () => {
    test('a capture and a trash of an awkward id store exactly these keys and strings', async () => {
        const { backend, store } = setup()
        await store.capture(
            [{ pid: PID, kind: 'manual', name: 'Prøset ✨', slot: preset({ openAIKey: 'SECRET' }) }],
            { now: 1000, liveIds: NONE, protect: [] },
        )
        await store.trash({ pid: PID, preset: preset({ proxyKey: 'SECRET2' }), now: 2000 })
        const pointValue = '{"v":1,"name":"Prøset ✨","slot":{"name":"Prøset ✨","mainPrompt":"hi","openAIKey":""}}'
        const markerValue = '{"v":1,"preset":{"name":"Prøset ✨","mainPrompt":"hi","proxyKey":""}}'
        expect(snapshotOf(backend)).toEqual({
            'v1/del/a%2Fb%20c%25': markerValue,
            'v1/hdr': '{"v":1,"counter":1}',
            'v1/idx':
                '{"v":1,"rows":[{"k":"pt","pid":"a/b c%","n":1,"kind":"manual","at":1000,"bytes":' +
                '91' +
                '},{"k":"del","pid":"a/b c%","deletedAt":2000,"bytes":' +
                '71' +
                '}]}',
            'v1/pt/a%2Fb%20c%25/1': pointValue,
        })
        expect(pointKey(PID, 1)).toBe('v1/pt/a%2Fb%20c%25/1')
        expect(markerKey(PID)).toBe('v1/del/a%2Fb%20c%25')
        expect(new TextEncoder().encode(pointValue).length).toBe(91)
        expect(new TextEncoder().encode(markerValue).length).toBe(71)
    })

    test('the golden byte counts are UTF-8 lengths of the stored strings', async () => {
        const { backend, store } = setup()
        await store.capture([{ pid: 'p', kind: 'quiet', name: 'é', slot: preset({}) }], { now: 1, liveIds: NONE, protect: [] })
        const index = JSON.parse(backend.data.get(INDEX_KEY) ?? '') as { rows: { bytes: number }[] }
        expect(index.rows[0].bytes).toBe(new TextEncoder().encode(backend.data.get(pointKey('p', 1)) ?? '').length)
    })
})

describe('G2: later or unknown data is never overwritten', () => {
    test('a v:2 point value reads as absent and a capture never touches its key', async () => {
        const { backend, store } = setup()
        const later = '{"v":2,"name":"x","slot":{}}'
        backend.data.set(pointKey('p', 7), later)
        expect(await store.readPoint('p', 7)).toBeNull()
        await store.capture([{ pid: 'p', kind: 'quiet', name: 'n', slot: preset({}) }], { now: 1, liveIds: NONE, protect: [] })
        expect(backend.data.get(pointKey('p', 7))).toBe(later)
    })

    test('a v:2 marker value refuses a trash of that preset and is left as it was', async () => {
        const { backend, store } = setup()
        const later = '{"v":2,"preset":{}}'
        backend.data.set(markerKey('m'), later)
        const before = snapshotOf(backend)
        expect(await store.trash({ pid: 'm', preset: preset({}), now: 1 })).toEqual({ ok: false, reason: 'unreadable' })
        expect(snapshotOf(backend)).toEqual(before)
    })

    test.each([
        ['header', HEADER_KEY, '{"v":2,"counter":4}'],
        ['index', INDEX_KEY, '{"v":2,"rows":[]}'],
        ['unparseable index', INDEX_KEY, '{"v":1,"rows":'],
        ['index with a primitive row', INDEX_KEY, '{"v":1,"rows":[7]}'],
    ])('a %s this build cannot read makes every write op refuse and write nothing', async (_name, key, bytes) => {
        const { backend, store } = setup()
        await store.capture([{ pid: 'p', kind: 'quiet', name: 'n', slot: preset({}) }], { now: 1, liveIds: NONE, protect: [] })
        backend.data.set(key, bytes)
        const before = snapshotOf(backend)
        const refused = { ok: false, reason: 'unreadable' }
        expect(await store.capture([{ pid: 'p', kind: 'quiet', name: 'n', slot: preset({}) }], { now: 2, liveIds: NONE, protect: [] })).toEqual(refused)
        expect(await store.trash({ pid: 'p', preset: preset({}), now: 2 })).toEqual(refused)
        expect(await store.stampRestore({ pid: 'p', now: 2 })).toEqual(refused)
        expect(await store.deleteMarkers({ pids: ['p'], liveIds: NONE })).toEqual(refused)
        expect(await store.purge({ now: 2, liveIds: NONE })).toEqual(refused)
        expect(await store.deletePoint({ pid: 'p', n: 1 })).toEqual(refused)
        expect(await store.readIndex()).toEqual(refused)
        expect(snapshotOf(backend)).toEqual(before)
    })

    test('unknown rows and extra properties of known rows survive a capture, a stamp and a purge that removes nothing', async () => {
        const { backend, store } = setup()
        await store.trash({ pid: 'd', preset: preset({}), now: 100 })
        await store.capture([{ pid: 'p', kind: 'quiet', name: 'n', slot: preset({}) }], { now: 200, liveIds: NONE, protect: [] })
        // A later producer's index: a row of an unknown kind and extra properties on known rows.
        const index = JSON.parse(backend.data.get(INDEX_KEY) ?? '') as { v: 1; rows: Record<string, unknown>[] }
        const del = index.rows.find((row) => row.k === 'del')!
        const pt = index.rows.find((row) => row.k === 'pt')!
        del.note = 'keep'
        pt.ext = { a: 1 }
        const foreign = { k: 'zz', extra: [1, 2] }
        index.rows.unshift(foreign)
        backend.data.set(INDEX_KEY, JSON.stringify(index))

        await store.capture([{ pid: 'q', kind: 'quiet', name: 'n', slot: preset({}) }], { now: 300, liveIds: NONE, protect: [] })
        await store.stampRestore({ pid: 'd', now: 400 })
        const afterStamp = await store.readIndex()
        expect(afterStamp.ok && afterStamp.rows).toEqual([
            foreign,
            { ...del, restoredAt: 400 },
            pt,
            expect.objectContaining({ k: 'pt', pid: 'q', n: 2 }),
        ])
        const bytes = snapshotOf(backend)
        await store.purge({ now: 500, liveIds: NONE })
        expect(snapshotOf(backend)).toEqual(bytes)
        // An expiring purge keeps the unknown row and the other presets' rows.
        await store.purge({ now: 100 + 31 * 86400000, liveIds: NONE })
        const rows = await store.readIndex()
        expect(rows.ok && rows.rows).toEqual([
            foreign,
            pt,
            expect.objectContaining({ k: 'pt', pid: 'q', n: 2 }),
        ])
    })
})
