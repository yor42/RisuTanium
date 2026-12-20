// @vitest-environment node

/**
 * The store's failure and recovery behaviour over a memory byte store: an unreadable file is kept byte for byte (T7), an
 * unreachable or failing store holds the edit in memory and replays it later (T8), the core modules load in plain Node with no
 * store touched (T15), and the key stays out of the restore paths (T16). The mutants "an unreadable file is overwritten",
 * "`v:2` reads as loaded", "a read failure throws", "pending edits are not replayed" and "appStore imported at module load"
 * turn them red; T16 passes before and after by design.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'

const rig = vi.hoisted(() => ({ store: null as unknown, unavailable: false, factoryRuns: 0 }))

vi.mock('src/ts/storage/store/appStore', () => {
    rig.factoryRuns += 1
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => {
            if (rig.unavailable) {
                throw new AppStoreUnavailableError()
            }
            return rig.store as ByteStore
        },
        getAppStoreKind: async () => 'tauri',
    }
})

import { resetVoiceEventsForTests, subscribeVoiceEvents } from '../voiceEvents'
import * as voiceDoc from '../voiceDoc'
import * as voiceResolve from '../voiceResolve'
import * as voiceStore from '../voiceStore'
import * as voiceTypes from '../voiceTypes'
import {
    getVoiceSnapshot, refreshVoiceSnapshot, removeBinding, resetVoiceStoreForTests, setBinding, upsertProfile,
} from '../voiceStore'
import { VOICE_LIMITS, VOICE_STORE_KEY, type VoiceEvent } from '../voiceTypes'

describe('Node load (T15)', () => {
    test('the core modules import with no window and no store module, and no read happens before the first call', () => {
        expect(typeof window).toBe('undefined')
        expect(Object.keys(voiceDoc).length + Object.keys(voiceResolve).length + Object.keys(voiceTypes).length + Object.keys(voiceStore).length).toBeGreaterThan(0)
        expect(rig.factoryRuns).toBe(0)
        expect(getVoiceSnapshot().loaded).toBe(false)
    })
})

let store: MemoryByteStore
const KEY = VOICE_STORE_KEY
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text)
const fileText = (): string => new TextDecoder().decode(store.files.get(KEY))
const VALID = '{"v":1,"foreignTop":{"x":1},"connections":{},"profiles":{},"bindings":{"other":{"mode":"off","quickChat":"off","content":"conversation"}}}'

let statuses: string[]
beforeEach(() => {
    store = createMemoryByteStore()
    rig.store = store
    rig.unavailable = false
    resetVoiceStoreForTests()
    resetVoiceEventsForTests()
    statuses = []
    subscribeVoiceEvents((event: VoiceEvent) => { if (event.type === 'status-changed') { statuses.push(event.status) } })
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('an unreadable file is kept (T7)', () => {
    const unreadable: Array<[string, Uint8Array]> = [
        ['garbage', bytes('this is not json')],
        ['bytes that are not UTF-8', new Uint8Array([0xc3, 0x28, 0xff, 0x7b])],
        ['an array', bytes('[{"v":1}]')],
        ['a newer version with data', bytes('{"v":2,"connections":{"c":{"adapter":"x"}},"newer":{"members":true}}')],
    ]

    test.each(unreadable)('%s: the edit is held in memory, the bytes stay and nothing is written', async (_name, original) => {
        store.files.set(KEY, original.slice())
        const result = await setBinding('a1', { mode: 'streaming' })
        expect(result).toEqual({ ok: true, status: 'unreadable-kept' })
        expect(store.files.get(KEY)).toEqual(original)
        expect(store.writes).toEqual([])
        const snapshot = getVoiceSnapshot()
        expect(snapshot.status).toBe('unreadable-kept')
        expect((snapshot.raw.bindings as Record<string, { mode: string }>).a1.mode).toBe('streaming')
        expect((await refreshVoiceSnapshot()).status).toBe('unreadable-kept')
        expect((await upsertProfile('p1', { connectionId: 'c1' })).ok).toBe(true)
        expect(store.files.get(KEY)).toEqual(original)
        expect(store.writes).toEqual([])
        expect(Object.keys(getVoiceSnapshot().raw.bindings as object)).toEqual(['a1'])
        expect(statuses).toEqual(['unreadable-kept'])
    })

    test('a later step leaves the state once the file turns readable, and writes on top of the readable file', async () => {
        store.files.set(KEY, bytes('garbage'))
        await setBinding('a1', { mode: 'manual' })
        store.files.set(KEY, bytes(VALID))
        expect((await refreshVoiceSnapshot()).status).toBe('persisted')
        expect(await setBinding('a2', { mode: 'manual' })).toEqual({ ok: true, status: 'persisted' })
        const written = JSON.parse(fileText()) as { foreignTop: unknown, bindings: Record<string, unknown> }
        expect(written.foreignTop).toEqual({ x: 1 })
        expect(Object.keys(written.bindings).sort()).toEqual(['a2', 'other'])
        expect(statuses).toEqual(['unreadable-kept', 'persisted'])
    })

    test('a newer file is never read as loaded: removing a binding of its own does not touch it', async () => {
        const newer = bytes('{"v":2,"bindings":{"a1":{"mode":"manual"}}}')
        store.files.set(KEY, newer.slice())
        expect((await removeBinding('a1')).ok).toBe(true)
        expect(store.files.get(KEY)).toEqual(newer)
        expect(store.writes).toEqual([])
    })
})

describe('an unreachable or failing store (T8)', () => {
    test('a read that throws holds the edit, and the next successful step writes it with a foreign member', async () => {
        store.failRead = () => new Error('disk gone')
        const result = await setBinding('a1', { mode: 'manual' })
        expect(result).toEqual({ ok: true, status: 'session-only' })
        expect((getVoiceSnapshot().raw.bindings as Record<string, unknown>).a1).toBeDefined()
        expect(store.writes).toEqual([])
        expect((await refreshVoiceSnapshot()).status).toBe('session-only')
        store.failRead = null
        store.files.set(KEY, bytes(VALID))
        expect(await setBinding('a2', { mode: 'manual' })).toEqual({ ok: true, status: 'persisted' })
        const written = JSON.parse(fileText()) as { foreignTop: unknown, bindings: Record<string, unknown> }
        expect(written.foreignTop).toEqual({ x: 1 })
        expect(Object.keys(written.bindings).sort()).toEqual(['a1', 'a2', 'other'])
        expect(statuses).toEqual(['session-only', 'persisted'])
    })

    test('a store the page cannot reach is session-only and a refresh keeps the pending edit visible', async () => {
        rig.unavailable = true
        expect(await setBinding('a1', { mode: 'manual' })).toEqual({ ok: true, status: 'session-only' })
        expect(await upsertProfile('p1', { connectionId: 'c1' })).toEqual({ ok: true, status: 'session-only' })
        rig.unavailable = false
        const snapshot = await refreshVoiceSnapshot()
        expect(snapshot.status).toBe('session-only')
        expect(Object.keys(snapshot.raw.bindings as object)).toEqual(['a1'])
        expect(Object.keys(snapshot.raw.profiles as object)).toEqual(['p1'])
        expect(store.writes).toEqual([])
        expect(await setBinding('a2', {})).toEqual({ ok: true, status: 'persisted' })
        const written = JSON.parse(fileText()) as { bindings: Record<string, unknown>, profiles: Record<string, unknown> }
        expect(Object.keys(written.bindings).sort()).toEqual(['a1', 'a2'])
        expect(Object.keys(written.profiles)).toEqual(['p1'])
    })

    test('a write that throws holds the edit as session-only, and the next write persists it in order', async () => {
        store.failWrite = () => new Error('read-only')
        expect(await setBinding('a1', { mode: 'manual' })).toEqual({ ok: true, status: 'session-only' })
        expect(await setBinding('a1', { mode: 'streaming' })).toEqual({ ok: true, status: 'session-only' })
        expect(store.files.has(KEY)).toBe(false)
        expect((getVoiceSnapshot().raw.bindings as Record<string, { mode: string }>).a1.mode).toBe('streaming')
        store.failWrite = null
        expect(await setBinding('a2', { mode: 'manual' })).toEqual({ ok: true, status: 'persisted' })
        const written = JSON.parse(fileText()) as { bindings: Record<string, { mode: string }> }
        expect(written.bindings.a1.mode).toBe('streaming')
        expect(Object.keys(written.bindings)).toEqual(['a1', 'a2'])
    })

    test('no more than 256 edits are held pending while the store cannot be read either', async () => {
        store.failRead = () => new Error('disk gone')
        let refusedAt = -1
        for (let index = 0; index < 300 && refusedAt < 0; index += 1) {
            const result = await setBinding('a1', { mode: index % 2 === 0 ? 'manual' : 'streaming' })
            if (!result.ok) {
                expect(result).toEqual({ ok: false, reason: 'limit' })
                refusedAt = index
            }
        }
        expect(refusedAt).toBe(VOICE_LIMITS.pending)
        expect(getVoiceSnapshot().status).toBe('session-only')
    })

    test('no more than 256 edits are held pending after failed writes', async () => {
        store.failWrite = () => new Error('read-only')
        let refusedAt = -1
        for (let index = 0; index < 300 && refusedAt < 0; index += 1) {
            const result = await setBinding('a1', { mode: index % 2 === 0 ? 'manual' : 'streaming' })
            if (!result.ok) {
                expect(result).toEqual({ ok: false, reason: 'limit' })
                refusedAt = index
            }
        }
        expect(refusedAt).toBe(VOICE_LIMITS.pending)
    })
})

describe('the key stays out of the restore paths (T16)', () => {
    const root = join(process.cwd(), 'src')

    function sourceFiles(dir: string, out: string[] = []): string[] {
        for (const name of readdirSync(dir)) {
            const path = join(dir, name)
            if (statSync(path).isDirectory()) {
                if (name !== 'node_modules') {
                    sourceFiles(path, out)
                }
            } else if (/\.(ts|svelte|js)$/.test(name)) {
                out.push(path)
            }
        }
        return out
    }

    test('the key is named only inside the speech directory (a limited source-text guard; passes before and after the feature)', () => {
        const named = sourceFiles(root).filter((path) => readFileSync(path, 'utf8').includes('voice-profiles.json'))
        const outside = named.filter((path) => !path.replace(/\\/g, '/').includes('/src/ts/process/utility/speech/'))
        expect(outside).toEqual([])
    })

    test('the durable-write list does not name the key', () => {
        const durable = readFileSync(join(root, 'ts', 'storage', 'tauriDurableWrite.ts'), 'utf8')
        expect(durable).not.toContain('voice-profiles')
    })
})
