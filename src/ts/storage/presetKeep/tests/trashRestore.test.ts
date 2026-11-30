// @vitest-environment node
// Restore from Recently Deleted over the real adapter and the memory double. The list is judged after the stamp
// commits, so each race below changes the list while the stamp is held.
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database, botPreset } from 'src/ts/storage/database.svelte'
import { createPresetKeepStore, type PresetKeepStore } from '../adapter'
import { listedMarkers } from '../core'
import { markerKey } from '../layout'
import { createMemoryBackend, type MemoryKeepBackend } from '../memory'
import { restoreFromTrash } from '../trashRestore'

const mocks = vi.hoisted(() => ({
    open: undefined as undefined | (() => Promise<unknown>),
    state: { db: {} as unknown },
}))

vi.mock('src/ts/storage/presetKeep/idb', () => ({ getPresetKeepStore: () => mocks.open!() }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: mocks.state }))
vi.mock('src/ts/alert', () => ({ alertConfirm: async () => false }))

function db(): Database {
    return mocks.state.db as Database
}

function preset(name: string, extra: Partial<botPreset> = {}): botPreset {
    return { name, mainPrompt: 'm', ...extra } as botPreset
}

let backend: MemoryKeepBackend
let store: PresetKeepStore

beforeEach(() => {
    backend = createMemoryBackend()
    store = createPresetKeepStore(backend)
    mocks.open = async () => store
    mocks.state.db = { botPresets: [preset('Other', { id: 'o', slot: 2 })], presetFolders: [{ id: 'f1', name: 'F' }] }
})

const deleted = (extra: Partial<botPreset> = {}) =>
    preset('Gone', { id: 'g', folderId: 'f1', slot: 1, openAIKey: 'SECRET', ...extra })

describe('restoreFromTrash', () => {
    test('R9: a deleted preset returns at the end, not active, with blank secrets, its folder and slot', async () => {
        await store.trash({ pid: 'g', preset: deleted(), now: 5 })
        expect(await restoreFromTrash('g')).toEqual({ ok: true, id: 'g' })
        const list = db().botPresets
        expect(list.map((p) => p.name)).toEqual(['Other', 'Gone'])
        expect(list[1]).toMatchObject({ id: 'g', folderId: 'f1', slot: 1, openAIKey: '' })
        expect(db().botPresetsId).toBeUndefined()
    })

    test('R9: refusals leave the list alone: not loaded, already in the list, no store, no marker, unreadable store', async () => {
        mocks.state.db = { botPresets: undefined }
        expect(await restoreFromTrash('g')).toEqual({ ok: false, reason: 'notLoaded' })

        mocks.state.db = { botPresets: [preset('Same', { id: 'g' })] }
        expect(await restoreFromTrash('g')).toEqual({ ok: false, reason: 'inList' })

        mocks.state.db = { botPresets: [] }
        mocks.open = async () => null
        expect(await restoreFromTrash('g')).toEqual({ ok: false, reason: 'unavailable' })

        mocks.open = async () => store
        expect(await restoreFromTrash('g')).toEqual({ ok: false, reason: 'gone' })
        expect(db().botPresets).toEqual([])

        backend.data.set('v1/idx', '\u0000')
        expect(await restoreFromTrash('g')).toEqual({ ok: false, reason: 'unreadable' })
    })

    test('R9: a rejected stamp is refused as failed', async () => {
        mocks.open = async () => ({ ...store, stampRestore: async () => Promise.reject(new Error('io')) })
        expect(await restoreFromTrash('g')).toEqual({ ok: false, reason: 'failed' })
        expect(db().botPresets).toHaveLength(1)
    })

    test('R9 (i): a preset with the same id inserted while the stamp is held is not duplicated and the marker stays', async () => {
        await store.trash({ pid: 'g', preset: deleted(), now: 5 })
        const hold = backend.holdNext()
        const pending = restoreFromTrash('g')
        await new Promise((resolve) => setTimeout(resolve, 5))
        db().botPresets.push(preset('Same', { id: 'g' }))
        hold.release()
        expect(await pending).toEqual({ ok: false, reason: 'inList' })
        expect(db().botPresets.map((p) => p.name)).toEqual(['Other', 'Same'])
        expect(backend.data.has(markerKey('g'))).toBe(true)
    })

    test('R9 (ii): a folder deleted and a hotkey slot taken while the stamp is held are dropped from the restored entry', async () => {
        await store.trash({ pid: 'g', preset: deleted(), now: 5 })
        const hold = backend.holdNext()
        const pending = restoreFromTrash('g')
        await new Promise((resolve) => setTimeout(resolve, 5))
        db().presetFolders = []
        db().botPresets.push(preset('Taker', { id: 't', slot: 1 }))
        hold.release()
        expect(await pending).toEqual({ ok: true, id: 'g' })
        const restored = db().botPresets[db().botPresets.length - 1]
        expect(restored.id).toBe('g')
        expect(restored).not.toHaveProperty('folderId')
        expect(restored).not.toHaveProperty('slot')
    })

    test('R9b: the marker survives a restore; it is not listed while the preset is live and listed again if it is not', async () => {
        await store.trash({ pid: 'g', preset: deleted(), now: 5 })
        await restoreFromTrash('g')
        const index = await store.readIndex()
        if (!index.ok) throw new Error('unreadable')
        expect(listedMarkers(index.rows, new Set(['g']))).toEqual([])
        expect(listedMarkers(index.rows, new Set()).map((row) => row.pid)).toEqual(['g'])
        // "Empty" removes the listed marker; the purge of a stamped marker counts from the restore.
        const removed = await store.deleteMarkers({ pids: ['g'], liveIds: new Set() })
        expect(removed).toEqual({ ok: true, removed: ['g'] })
        expect(backend.data.has(markerKey('g'))).toBe(false)
    })

    test('G3a: a trash and restore adds no preset key the preset did not have', async () => {
        const original = deleted()
        await store.trash({ pid: 'g', preset: original, now: 5 })
        await restoreFromTrash('g')
        const restored = db().botPresets[1]
        expect(Object.keys(restored).filter((key) => !(key in original))).toEqual([])
    })
})
