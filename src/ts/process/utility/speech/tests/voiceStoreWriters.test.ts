// @vitest-environment node

/**
 * The writers of the voice file over a memory byte store: unknown members survive every writer, a change-free step writes
 * nothing, bounds and the secret guard refuse what a write adds, and parallel and foreign writes are not lost. Reproducers
 * T6, T11 (copyBinding), T12 (round trip), T13 and T14 and the no-op rule; the mutants "a writer drops an unknown member at the
 * top, a connection, a profile or a binding", "`{}` maps", "bounds or secret guard off", "chain removed or a memoized read",
 * "copyBinding keeps mode or unknown members" and "a change-free step writes" turn them red.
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
import {
    copyBinding, copyProfile, getVoiceSnapshot, refreshVoiceSnapshot, removeBinding, removeConnection, removeProfile, resetVoiceStoreForTests,
    setBinding, setDefaultProfile, upsertConnection, upsertProfile,
} from '../voiceStore'
import { VOICE_LIMITS, VOICE_STORE_KEY, type AssistantLookup } from '../voiceTypes'

let store: MemoryByteStore

const SEED = '{"v":1,"future":{"keep":[1,2]},"defaultProfileId":"p1",'
    + '"connections":{"c1":{"adapter":"device-speech","cx":{"a":1},"settings":{"deep":{"n":1},"opaque":true}},"c2":{"adapter":"other","cy":2}},'
    + '"profiles":{"p1":{"connectionId":"c1","voice":"x","language":"en-GB","px":{"b":2},"settings":{"s":1}},"p2":{"connectionId":"c2"}},'
    + '"bindings":{"a1":{"selection":"profile","profileId":"p1","mode":"streaming","quickChat":"after-reply","content":"selection","bx":[1]},'
    + '"a2":{"selection":"off","mode":"manual","quickChat":"manual","content":"conversation"}}}'

const KEY = VOICE_STORE_KEY
const seed = (text: string = SEED): void => { store.files.set(KEY, new TextEncoder().encode(text)) }
const fileText = (): string => new TextDecoder().decode(store.files.get(KEY))
type Entry = Record<string, unknown>
interface FileShape {
    future?: unknown
    foreignTop?: unknown
    connections: Record<string, Entry>
    profiles: Record<string, Entry>
    bindings: Record<string, Entry>
}
const fileJson = (): FileShape => JSON.parse(fileText()) as FileShape
const live = (...ids: string[]): AssistantLookup => ({ find: (id) => ids.includes(id) ? 'ok' : 'unknown' })

beforeEach(() => {
    store = createMemoryByteStore()
    rig.store = store
    resetVoiceStoreForTests()
    resetVoiceEventsForTests()
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('unknown members survive every writer (T6)', () => {
    const writers: Array<[string, () => Promise<unknown>]> = [
        ['upsertConnection', () => upsertConnection('c1', { label: 'Main' })],
        ['upsertProfile', () => upsertProfile('p1', { voice: 'y' })],
        ['setBinding', () => setBinding('a1', { mode: 'manual' })],
        ['setDefaultProfile', () => setDefaultProfile('p2')],
        ['removeBinding', () => removeBinding('a2')],
        ['removeProfile', () => removeProfile('p2')],
        ['removeConnection', () => removeConnection('c2')],
        ['copyProfile', () => copyProfile('p1', { newId: 'p9' })],
        ['a new connection', () => upsertConnection('c3', { adapter: 'new' })],
        ['a new binding', () => setBinding('a3', { selection: 'device-default' })],
    ]

    test.each(writers)('%s keeps the unknown members of every level', async (_name, write) => {
        seed()
        const before = fileJson()
        await write()
        const after = fileJson()
        expect(after.future).toEqual(before.future)
        if (_name !== 'removeConnection') {
            expect(after.connections.c1.cx).toEqual({ a: 1 })
            expect(after.connections.c1.settings).toEqual(before.connections.c1.settings)
        }
        if (_name !== 'removeProfile') {
            expect(after.profiles.p1.px).toEqual({ b: 2 })
            expect(after.profiles.p1.settings).toEqual({ s: 1 })
            expect(after.profiles.p1.language).toBe('en-GB')
        }
        expect(after.bindings.a1.bx).toEqual([1])
        expect(after.connections.c2?.cy ?? 2).toBe(2)
    })

    test('a writer sets only the named fields: undefined keeps, null removes', async () => {
        seed()
        await upsertProfile('p1', { voice: undefined, language: null, label: 'Mine' })
        const profile = fileJson().profiles.p1
        expect(profile).toEqual({ connectionId: 'c1', voice: 'x', px: { b: 2 }, settings: { s: 1 }, label: 'Mine' })
        await setBinding('a1', { profileId: null, content: 'conversation' })
        expect(fileJson().bindings.a1).toEqual({ selection: 'profile', mode: 'streaming', quickChat: 'after-reply', content: 'conversation', bx: [1] })
    })

    test('copyProfile is a deep copy with the unknown members, under a new id, and leaves the original and the bindings alone', async () => {
        seed()
        const before = fileJson()
        const result = await copyProfile('p1', { newId: 'p9', label: 'Copy' })
        expect(result).toEqual({ ok: true, status: 'persisted', id: 'p9' })
        const after = fileJson()
        expect(after.profiles.p1).toEqual(before.profiles.p1)
        expect(after.profiles.p9).toEqual({ ...before.profiles.p1, label: 'Copy' })
        expect(after.bindings).toEqual(before.bindings)
        const generated = await copyProfile('p1')
        expect(generated.ok && typeof generated.id === 'string' && generated.id.length === 36).toBe(true)
        expect(await copyProfile('p1', { newId: 'p9' })).toEqual({ ok: false, reason: 'exists' })
        expect(await copyProfile('missing')).toEqual({ ok: false, reason: 'absent' })
    })

    test('an entry that is not a plain object is never overwritten by a writer, and a remove may delete it', async () => {
        seed('{"v":1,"connections":{"c1":5},"profiles":{"p1":[]},"bindings":{"a1":"x"}}')
        expect(await upsertConnection('c1', { label: 'x' })).toEqual({ ok: false, reason: 'malformed-entry' })
        expect(await upsertProfile('p1', { voice: 'x' })).toEqual({ ok: false, reason: 'malformed-entry' })
        expect(await setBinding('a1', { mode: 'manual' })).toEqual({ ok: false, reason: 'malformed-entry' })
        expect(store.writes).toEqual([])
        expect((await removeBinding('a1')).ok).toBe(true)
        expect(fileJson().bindings).toEqual({})
    })

    test('removing a connection keeps the profiles that name it and removing a profile keeps the bindings', async () => {
        seed()
        await removeConnection('c1')
        expect(fileJson().profiles.p1.connectionId).toBe('c1')
        await removeProfile('p1')
        expect(fileJson().bindings.a1.profileId).toBe('p1')
    })
})

describe('a change-free step writes nothing', () => {
    test('removing an absent binding or setting the same value creates no file and no write', async () => {
        expect(await removeBinding('a1')).toEqual({ ok: true, status: 'persisted' })
        expect(await removeProfile('p1')).toEqual({ ok: true, status: 'persisted' })
        expect(await setDefaultProfile(null)).toEqual({ ok: true, status: 'persisted' })
        expect(store.writes).toEqual([])
        expect(store.files.has(KEY)).toBe(false)
        seed()
        await setBinding('a2', { selection: 'off', mode: 'manual' })
        await upsertProfile('p2', { connectionId: 'c2' })
        await removeBinding('nobody')
        expect(store.writes).toEqual([])
        expect(fileText()).toBe(SEED)
    })

    test('a first real change creates the file as a v1 document', async () => {
        expect(await setBinding('a1', { selection: 'off' })).toEqual({ ok: true, status: 'persisted' })
        expect(fileJson()).toEqual({
            v: 1, connections: {}, profiles: {},
            bindings: { a1: { mode: 'manual', quickChat: 'manual', content: 'conversation', selection: 'off' } },
        })
    })
})

describe('copyBinding (T11)', () => {
    test('copies selection, profile and content only, forces manual and drops every unknown member', async () => {
        seed()
        expect(await copyBinding('a1', 'a9', live('a1', 'a9'))).toEqual({ ok: true, status: 'persisted' })
        expect(fileJson().bindings.a9).toEqual({ selection: 'profile', profileId: 'p1', mode: 'manual', quickChat: 'manual', content: 'selection' })
        await copyBinding('a2', 'a8', live('a2', 'a8'))
        expect(fileJson().bindings.a8).toEqual({ selection: 'off', mode: 'manual', quickChat: 'manual', content: 'conversation' })
    })

    test('a quick chat level at or below manual is kept', async () => {
        seed('{"v":1,"bindings":{"a1":{"selection":"off","mode":"streaming","quickChat":"off","content":"conversation"}}}')
        await copyBinding('a1', 'a2', live('a1', 'a2'))
        expect(fileJson().bindings.a2.quickChat).toBe('off')
    })

    test('refuses an unbound source, a bound or unknown or deleting target and a source copied onto itself', async () => {
        seed()
        expect(await copyBinding('zz', 'a9', live('a9'))).toEqual({ ok: false, reason: 'absent' })
        expect(await copyBinding('a1', 'a2', live('a1', 'a2'))).toEqual({ ok: false, reason: 'exists' })
        expect(await copyBinding('a1', 'ghost', live('a1'))).toEqual({ ok: false, reason: 'absent' })
        const deleting: AssistantLookup = { find: () => 'deleting' }
        expect(await copyBinding('a1', 'a9', deleting)).toEqual({ ok: false, reason: 'absent' })
        expect(await copyBinding('a1', 'a1', live('a1'))).toEqual({ ok: false, reason: 'exists' })
        expect(store.writes).toEqual([])
    })
})

describe('prototype-named ids (T12)', () => {
    test('connection, profile and binding ids __proto__ and constructor round trip through the store', async () => {
        for (const id of ['__proto__', 'constructor', 'toString']) {
            expect((await upsertConnection(id, { adapter: 'a' })).ok).toBe(true)
            expect((await upsertProfile(id, { connectionId: id })).ok).toBe(true)
            expect((await setBinding(id, { selection: 'profile', profileId: id })).ok).toBe(true)
        }
        const text = fileText()
        resetVoiceStoreForTests()
        const snapshot = await refreshVoiceSnapshot()
        for (const member of ['connections', 'profiles', 'bindings'] as const) {
            expect(Object.keys(snapshot.raw[member] as object)).toEqual(['__proto__', 'constructor', 'toString'])
        }
        await setBinding('another', { mode: 'off' })
        expect(fileText().startsWith(text.slice(0, text.indexOf('"bindings"')))).toBe(true)
        expect(({} as Record<string, unknown>).adapter).toBeUndefined()
        expect(({} as Record<string, unknown>).connectionId).toBeUndefined()
    })
})

describe('bounds and the secret guard on new values (T13)', () => {
    test('each limit plus one is refused and nothing more is written', async () => {
        for (let index = 0; index < VOICE_LIMITS.connections; index += 1) {
            expect((await upsertConnection(`c${index}`, { adapter: 'x' })).ok).toBe(true)
        }
        expect(await upsertConnection('over', { adapter: 'x' })).toEqual({ ok: false, reason: 'limit' })
        for (let index = 0; index < VOICE_LIMITS.profiles; index += 1) {
            expect((await upsertProfile(`p${index}`, { connectionId: 'c0' })).ok).toBe(true)
        }
        expect(await upsertProfile('over', { connectionId: 'c0' })).toEqual({ ok: false, reason: 'limit' })
        await Promise.all(Array.from({ length: VOICE_LIMITS.bindings }, (_unused, index) => setBinding(`a${index}`, {})))
        expect(await setBinding('over', {})).toEqual({ ok: false, reason: 'limit' })
        const written = store.writes.length
        expect(Object.keys(fileJson().bindings)).toHaveLength(VOICE_LIMITS.bindings)
        expect((await setBinding('a0', { mode: 'streaming' })).ok).toBe(true)
        expect(store.writes.length).toBe(written + 1)
    })

    test('an id, a label, a credentialRef and a settings value beyond their bound are refused', async () => {
        expect(await upsertConnection('x'.repeat(129), { adapter: 'x' })).toEqual({ ok: false, reason: 'invalid' })
        expect(await upsertConnection('', { adapter: 'x' })).toEqual({ ok: false, reason: 'invalid' })
        expect(await upsertConnection('c', { adapter: 'x', label: 'x'.repeat(81) })).toEqual({ ok: false, reason: 'invalid' })
        expect(await upsertConnection('c', { adapter: 'x', credentialRef: 'bad ref' })).toEqual({ ok: false, reason: 'invalid' })
        expect(await upsertConnection('c', { adapter: 'x', settings: { t: 'x'.repeat(5000) } })).toEqual({ ok: false, reason: 'invalid' })
        expect(await upsertConnection('c', {})).toEqual({ ok: false, reason: 'invalid' })
        expect(await upsertProfile('p', { voice: 'x'.repeat(201), connectionId: 'c' })).toEqual({ ok: false, reason: 'invalid' })
        expect(await upsertProfile('p', { connectionId: null as unknown as string })).toEqual({ ok: false, reason: 'invalid' })
        expect(await setBinding('a', { mode: 'loud' as never })).toEqual({ ok: false, reason: 'invalid' })
        expect(await setBinding('a', { unknown: 1 } as never)).toEqual({ ok: false, reason: 'invalid' })
        expect(await setDefaultProfile('')).toEqual({ ok: false, reason: 'invalid' })
        expect(store.writes).toEqual([])
    })

    test('a file that would pass 256 KB is refused as a limit and the stored file stays', async () => {
        const settings = { text: 'x'.repeat(4000) }
        let refused = false
        for (let index = 0; index < VOICE_LIMITS.connections && !refused; index += 1) {
            refused = (await upsertConnection(`c${index}`, { adapter: 'x', settings })).ok === false
        }
        for (let index = 0; index < VOICE_LIMITS.profiles && !refused; index += 1) {
            const result = await upsertProfile(`p${index}`, { connectionId: 'c0', settings })
            refused = result.ok === false && result.reason === 'limit'
        }
        expect(refused).toBe(true)
        expect(store.files.get(KEY)?.length).toBeLessThanOrEqual(VOICE_LIMITS.fileBytes)
    })

    test('a stored file beyond every limit still reads and keeps; only an added entry is refused', async () => {
        const connections = Object.fromEntries(Array.from({ length: VOICE_LIMITS.connections + 3 }, (_unused, index) => [`c${index}`, { adapter: 'x' }]))
        seed(JSON.stringify({ v: 1, connections, profiles: {}, bindings: {} }))
        const snapshot = await refreshVoiceSnapshot()
        expect(snapshot.status).toBe('persisted')
        expect(Object.keys(snapshot.raw.connections as object)).toHaveLength(VOICE_LIMITS.connections + 3)
        expect(await upsertConnection('added', { adapter: 'x' })).toEqual({ ok: false, reason: 'limit' })
        expect((await upsertConnection('c0', { label: 'edited' })).ok).toBe(true)
        expect(Object.keys(fileJson().connections)).toHaveLength(VOICE_LIMITS.connections + 3)
    })

    test('a secret-like member a write introduces is refused, one the stored file carries is kept', async () => {
        seed('{"v":1,"connections":{"c1":{"adapter":"x","apiKey":"stored"}},"profiles":{},"bindings":{}}')
        expect(await upsertConnection('c2', { adapter: 'x', settings: { apiKey: 'v' } })).toEqual({ ok: false, reason: 'secret-like' })
        expect(await upsertProfile('p1', { connectionId: 'c1', settings: { authToken: 'v' } })).toEqual({ ok: false, reason: 'secret-like' })
        expect(store.writes).toEqual([])
        expect((await upsertConnection('c1', { label: 'ok', credentialRef: 'vault:1' })).ok).toBe(true)
        expect(fileJson().connections.c1).toEqual({ adapter: 'x', apiKey: 'stored', label: 'ok', credentialRef: 'vault:1' })
    })
})

describe('concurrency (T14)', () => {
    test('ten parallel setBinding calls all land', async () => {
        const results = await Promise.all(Array.from({ length: 10 }, (_unused, index) => setBinding(`a${index}`, { mode: 'after-reply' })))
        expect(results.every((result) => result.ok)).toBe(true)
        expect(Object.keys(fileJson().bindings).sort()).toEqual(Array.from({ length: 10 }, (_unused, index) => `a${index}`).sort())
    })

    test('a write another page made between two steps survives the second step', async () => {
        await setBinding('a1', { mode: 'manual' })
        const foreign = fileJson()
        foreign.foreignTop = { from: 'other page' }
        foreign.bindings.other = { mode: 'off', quickChat: 'off', content: 'conversation' }
        seed(JSON.stringify(foreign))
        await setBinding('a2', { mode: 'manual' })
        const after = fileJson()
        expect(after.foreignTop).toEqual({ from: 'other page' })
        expect(Object.keys(after.bindings).sort()).toEqual(['a1', 'a2', 'other'])
    })

    test('the snapshot is not loaded before the first read and refresh never writes', async () => {
        expect(getVoiceSnapshot().loaded).toBe(false)
        await refreshVoiceSnapshot()
        expect(getVoiceSnapshot().loaded).toBe(true)
        expect(store.writes).toEqual([])
    })
})
