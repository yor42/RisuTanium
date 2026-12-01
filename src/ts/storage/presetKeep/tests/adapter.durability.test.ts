// @vitest-environment node
// Durability of the keep store's writes: a trash (a delete's marker) is a strict transaction, a capture is
// not. A pid that cannot be keyed rejects the async op instead of throwing at its call site.
import { IDBDatabase, IDBFactory } from 'fake-indexeddb'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { botPreset } from 'src/ts/storage/database.svelte'
import { createPresetKeepStore } from '../adapter'
import { openPresetKeepIdb } from '../idb'
import { createMemoryBackend } from '../memory'

const NONE: ReadonlySet<string> = new Set()

function preset(name: string): botPreset {
    return { name, mainPrompt: 'm' } as botPreset
}

afterEach(() => {
    vi.restoreAllMocks()
})

describe('transaction durability', () => {
    test('a trash opens a strict transaction and a capture opens a default one', async () => {
        const backend = await openPresetKeepIdb(new IDBFactory())
        if (!backend) {
            throw new Error('open failed')
        }
        const store = createPresetKeepStore(backend)
        const spy = vi.spyOn(IDBDatabase.prototype, 'transaction')
        await store.capture([{ pid: 'a', kind: 'manual', name: 'n', slot: preset('one') }], { now: 1, liveIds: NONE, protect: [] })
        await store.trash({ pid: 'a', preset: preset('gone'), now: 2 })
        const writes = spy.mock.calls.filter((call) => call[1] === 'readwrite')
        expect(writes.map((call) => call[2])).toEqual([undefined, { durability: 'strict' }])
    })

    test('R4g-b: a capture asked to be strict opens a strict transaction, on IndexedDB and on the memory double', async () => {
        const backend = await openPresetKeepIdb(new IDBFactory())
        if (!backend) {
            throw new Error('open failed')
        }
        const entries = [{ pid: 'a', kind: 'beforeRestore', name: 'n', slot: preset('one') }]
        const spy = vi.spyOn(IDBDatabase.prototype, 'transaction')
        await createPresetKeepStore(backend).capture(entries, { now: 1, liveIds: NONE, protect: [], strict: true })
        await createPresetKeepStore(backend).capture(entries, { now: 2, liveIds: NONE, protect: [], strict: false })
        const writes = spy.mock.calls.filter((call) => call[1] === 'readwrite')
        expect(writes.map((call) => call[2])).toEqual([{ durability: 'strict' }, undefined])

        const memory = createMemoryBackend()
        await createPresetKeepStore(memory).capture(entries, { now: 1, liveIds: NONE, protect: [], strict: true })
        expect(memory.runs).toEqual([{ durability: 'strict' }])
    })

    test('the memory double records each run option, so the same expectation holds without IndexedDB', async () => {
        const backend = createMemoryBackend()
        const store = createPresetKeepStore(backend)
        await store.capture([{ pid: 'a', kind: 'manual', name: 'n', slot: preset('one') }], { now: 1, liveIds: NONE, protect: [] })
        await store.trash({ pid: 'a', preset: preset('gone'), now: 2 })
        await store.stampRestore({ pid: 'a', now: 3 })
        expect(backend.runs).toEqual([undefined, { durability: 'strict' }, undefined])
    })
})

describe('stampRestore with a pid that cannot be keyed', () => {
    test('rejects, and does not throw at the call site', async () => {
        const store = createPresetKeepStore(createMemoryBackend())
        let pending: Promise<unknown> | undefined
        expect(() => {
            pending = store.stampRestore({ pid: '\ud800', now: 1 })
        }).not.toThrow()
        await expect(pending).rejects.toThrow()
    })
})
