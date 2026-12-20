// @vitest-environment node

/**
 * The file-level guards hold on every writer path, and a stored file's deep members survive a write: an edit applied while the
 * file cannot be read goes through the same secret-name and size guards as a write (S1), a refused or late-refused edit never
 * blocks unrelated later edits, and a member nested deeper than any clone bound is carried in full (S2). The mutants "the secret
 * check is skipped when the read fails", "the size check is skipped when the read fails" and "cloneOwn cuts off below 32 levels"
 * turn them red.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'

const rig = vi.hoisted(() => ({ store: null as unknown }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => 'tauri',
    }
})

import { resetVoiceEventsForTests } from '../voiceEvents'
import { cloneOwn } from '../voiceDoc'
import {
    getVoiceSnapshot, removeBinding, resetVoiceStoreForTests, setBinding, setDefaultProfile, upsertConnection, upsertProfile,
} from '../voiceStore'
import { VOICE_LIMITS, VOICE_STORE_KEY } from '../voiceTypes'

let store: MemoryByteStore
const KEY = VOICE_STORE_KEY
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text)
const fileText = (): string => new TextDecoder().decode(store.files.get(KEY))

beforeEach(() => {
    store = createMemoryByteStore()
    rig.store = store
    resetVoiceStoreForTests()
    resetVoiceEventsForTests()
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('edits held while the file cannot be read keep the guards (S1)', () => {
    test('a secret-named member is refused at call time and never reaches the disk through a later no-op step', async () => {
        store.failRead = () => new Error('disk gone')
        const refused = await upsertConnection('c1', { adapter: 'x', settings: { apiKey: 'sk-SYNTH' } })
        expect(refused).toEqual({ ok: false, reason: 'secret-like' })
        expect(JSON.stringify(getVoiceSnapshot().raw)).not.toContain('apiKey')
        store.failRead = null
        expect((await removeBinding('nobody')).ok).toBe(true)
        expect((await setDefaultProfile(null)).ok).toBe(true)
        expect(store.files.has(KEY) ? fileText() : '').not.toContain('apiKey')
    })

    test('a refused secret-named edit does not make later unrelated edits refuse', async () => {
        store.failRead = () => new Error('disk gone')
        await upsertConnection('c1', { adapter: 'x', settings: { apiKey: 'sk-SYNTH' } })
        expect((await setBinding('a1', { mode: 'manual' })).ok).toBe(true)
        expect((await setBinding('a2', { mode: 'manual' })).ok).toBe(true)
        store.failRead = null
        expect(await setBinding('a3', { mode: 'manual' })).toEqual({ ok: true, status: 'persisted' })
        const written = JSON.parse(fileText()) as { bindings: Record<string, unknown>, connections: Record<string, unknown> }
        expect(Object.keys(written.bindings).sort()).toEqual(['a1', 'a2', 'a3'])
        expect(Object.keys(written.connections)).toEqual([])
    })

    test('edits that together exceed the file bound are refused with limit, and later small edits persist', async () => {
        store.failRead = () => new Error('disk gone')
        const settings = { blob: 'x'.repeat(3900) }
        for (let index = 0; index < VOICE_LIMITS.connections; index += 1) {
            expect((await upsertConnection(`c${index}`, { adapter: 'x', settings })).ok).toBe(true)
        }
        // The profile count bound is 64; the file bound is reached well before it.
        let refusedAt = -1
        for (let index = 0; index < VOICE_LIMITS.profiles && refusedAt < 0; index += 1) {
            const result = await upsertProfile(`p${index}`, { connectionId: 'c0', settings })
            if (!result.ok) {
                expect(result).toEqual({ ok: false, reason: 'limit' })
                refusedAt = index
            }
        }
        expect(refusedAt).toBeGreaterThan(0)
        expect(refusedAt).toBeLessThan(VOICE_LIMITS.profiles - 1)
        expect((await setBinding('a1', { mode: 'manual' })).ok).toBe(true)
        store.failRead = null
        expect(await setBinding('a2', { mode: 'manual' })).toEqual({ ok: true, status: 'persisted' })
        expect(Object.keys((JSON.parse(fileText()) as { bindings: object }).bindings).sort()).toEqual(['a1', 'a2'])
    })
})

describe('a held edit is guarded again against the fresh file (S1)', () => {
    test('an edit that was fine against the old copy but would add a secret-like member to the fresh file is dropped, not written', async () => {
        store.files.set(KEY, bytes('{"v":1,"connections":{"c1":{"adapter":"x","settings":{"apiKey":"stored"}}},"profiles":{},"bindings":{}}'))
        expect((await setBinding('a0', {})).ok).toBe(true)
        store.failRead = () => new Error('disk gone')
        expect(await upsertConnection('c1', { adapter: 'x', settings: { apiKey: 'held' } })).toEqual({ ok: true, status: 'session-only' })
        store.failRead = null
        store.files.set(KEY, bytes('{"v":1,"connections":{},"profiles":{},"bindings":{}}'))
        expect(await setBinding('a1', { mode: 'manual' })).toEqual({ ok: true, status: 'persisted' })
        expect(fileText()).not.toContain('held')
        expect(fileText()).not.toContain('apiKey')
        expect(await setBinding('a2', { mode: 'manual' })).toEqual({ ok: true, status: 'persisted' })
    })
})

describe('a stored member deeper than any clone bound is carried in full (S2)', () => {
    const nested = (depth: number): string => '{"k":'.repeat(depth) + '"deepleaf"' + '}'.repeat(depth)

    test.each([40, 1000])('an unknown top-level member %i levels deep survives a write', async (depth) => {
        const text = nested(depth)
        store.files.set(KEY, bytes(`{"v":1,"future":${text},"connections":{},"profiles":{},"bindings":{}}`))
        expect(await setBinding('a1', { mode: 'manual' })).toEqual({ ok: true, status: 'persisted' })
        expect(fileText()).toContain(text)
    })

    test('a member too deep for the serializer is never truncated: the file is carried in full or its bytes stay', async () => {
        const original = bytes(`{"v":1,"future":${nested(30000)},"connections":{},"profiles":{},"bindings":{}}`)
        store.files.set(KEY, original.slice())
        await setBinding('a1', { mode: 'manual' })
        const now = store.files.get(KEY) as Uint8Array
        expect(now.length === original.length || new TextDecoder().decode(now).includes('deepleaf')).toBe(true)
        if (now.length === original.length) {
            expect(now).toEqual(original)
        }
    })

    test('deep adapter settings of a stored connection survive a write', async () => {
        const text = nested(40)
        store.files.set(KEY, bytes(`{"v":1,"connections":{"c1":{"adapter":"x","settings":${text}}},"profiles":{},"bindings":{}}`))
        expect((await setBinding('a1', { mode: 'manual' })).ok).toBe(true)
        expect(fileText()).toContain(text)
    })

    test('deep arrays survive a write', async () => {
        const text = '['.repeat(40) + '"deepleaf"' + ']'.repeat(40)
        store.files.set(KEY, bytes(`{"v":1,"future":${text},"connections":{},"profiles":{},"bindings":{}}`))
        expect((await setBinding('a1', { mode: 'manual' })).ok).toBe(true)
        expect(fileText()).toContain(text)
    })

    test('cloneOwn copies a very deep value without recursion and keeps every level', () => {
        let value: unknown = 'leaf'
        for (let index = 0; index < 100000; index += 1) {
            value = { k: value }
        }
        const copy = cloneOwn(value)
        expect(copy === value).toBe(false)
        let cursor: unknown = copy
        let levels = 0
        while (typeof cursor === 'object' && cursor !== null) {
            cursor = (cursor as Record<string, unknown>).k
            levels += 1
        }
        expect(levels).toBe(100000)
        expect(cursor).toBe('leaf')
    })
})
