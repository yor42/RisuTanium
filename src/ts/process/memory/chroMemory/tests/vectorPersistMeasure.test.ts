// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ store: null as unknown }))
vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => ({ ltmEngine: true, ltmSettings: { retrieval: 'hybrid' } }), appVer: '9.9.9' }))
vi.mock('src/ts/storage/store/appStore', () => ({
    getAppStore: async () => {
        if (h.store === null) throw new Error('This page has no storage.')
        return h.store
    },
}))

import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { IMPORT_PHASE_RING_LIMIT } from 'src/ts/drive/importPhaseRing'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DenseStore } from '../dense'
import { flushVectorPersist, loadVectors, requestPersist, resetVectorPersistForTests } from '../vectorPersist'

type Ring = { snapshot(): { phase: string }[]; reset(): void }
const ring = (): Ring | undefined => (globalThis as { __risuImportPhases?: Ring }).__risuImportPhases

let mem: MemoryByteStore

function newStore(): DenseStore {
    const s = new DenseStore()
    s.bindPersist({ chaId: 'cha', chatId: 'chat' })
    s.useModel('modelA|u|c|tag')
    return s
}

async function loadedRows(): Promise<number> {
    const writer = newStore()
    for (let i = 0; i < 5; i++) writer.set({ key: `rec${i}\u0000h${i}`, ordinal: 0, off: 0, text: `t${i}` }, Float32Array.from({ length: 8 }, (_, d) => d + i + 1))
    requestPersist(writer)
    await flushVectorPersist()
    const reader = newStore()
    reader.loaded = false
    await loadVectors(reader)
    return reader.size
}

beforeEach(() => {
    mem = createMemoryByteStore()
    h.store = mem
    setPageStorageMode({ kind: 'store2' })
    resetVectorPersistForTests()
    ring()?.reset()
    localStorage.clear()
})
afterEach(() => {
    h.store = null
    resetPageStorageModeForTests()
    resetVectorPersistForTests()
    localStorage.clear()
    vi.restoreAllMocks()
})

describe('the vector-load measurement notes', () => {
    test('guard: with the note switch off the load records nothing and loads the same rows', async () => {
        expect(await loadedRows()).toBe(5)
        expect(ring()?.snapshot() ?? []).toEqual([])
    })

    test('with the note switch on the stages are noted in order and the load result is unchanged', async () => {
        localStorage.setItem('risu-measure-import', 'on')
        expect(await loadedRows()).toBe(5)
        await Promise.resolve()
        await new Promise((r) => setTimeout(r, 0))
        const phases = (ring()?.snapshot() ?? []).map((r) => r.phase.replace(/ [\d.]+ms.*$/, '').replace(/ reads=.*$/, ''))
        expect(phases).toEqual(['vector-load store-ready', 'vector-load head-read', 'vector-load chunk-read', 'vector-load chunk-decode', 'vector-load merge', 'vector-load import', 'vector-load total', 'vector-load invokes'])
        expect(IMPORT_PHASE_RING_LIMIT).toBeGreaterThan(phases.length)
    })
})
