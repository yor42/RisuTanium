// @vitest-environment node

/**
 * The delete lifecycle of a voice binding through the real `deleteAssistant` (T10), the duplicate guard (T11) and the live
 * lookup. The conversation engine is stubbed (its stop and tier refresh are not under test); the assistant list, the delete
 * steps, the assistant writer and the voice store are real. The mutants "the binding survives a delete", "the live check is
 * skipped", "a no-op step writes", "a listener throw escapes the delete" and "the deleting state is not read" turn them red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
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
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../utilityConversation.svelte', () => ({ stopAssistantRun: vi.fn(), refreshAssistantTier: vi.fn() }))
vi.mock('../../utilityRuns.svelte', () => ({ utilityRunLive: () => false }))
vi.mock('../../conversations/conversationStore', () => ({ readableConversations: () => [] }))

import type { Database } from 'src/ts/storage/database.svelte'
import { DBState } from '../../../../stores.svelte'
import { resetAssistantDeleteSteps, registerAssistantDeleteStep } from '../../assistants/assistantDeleteSteps'
import { deleteAssistant } from '../../assistants/assistantLifecycle'
import { clearAssistantDeleting, findAssistant, isAssistantDeleting, markAssistantDeleting } from '../../assistants/assistantModel'
import { duplicateAssistant } from '../../assistants/assistantStore'
import { resetVoiceEventsForTests, subscribeVoiceEvents } from '../voiceEvents'
import { resolveVoice } from '../voiceResolve'
import {
    getVoiceSnapshot, refreshVoiceSnapshot, removeBindingAfterDelete, resetVoiceStoreForTests,
} from '../voiceStore'
import { liveAssistantLookup } from '../voiceAssistantLookup'
import { VOICE_STORE_KEY, type VoiceEvent } from '../voiceTypes'

let store: MemoryByteStore
let events: VoiceEvent[]
const KEY = VOICE_STORE_KEY

const SEED = '{"v":1,"foreign":{"keep":true},"connections":{"c1":{"adapter":"x"}},"profiles":{"p1":{"connectionId":"c1"}},'
    + '"bindings":{"a1":{"selection":"profile","profileId":"p1","mode":"streaming","quickChat":"after-reply","content":"conversation"},'
    + '"a2":{"selection":"profile","profileId":"p1","mode":"manual","quickChat":"manual","content":"conversation"}}}'

const yes = async (): Promise<boolean> => true
const fileJson = (): { foreign: unknown, bindings: Record<string, unknown> } => JSON.parse(new TextDecoder().decode(store.files.get(KEY))) as { foreign: unknown, bindings: Record<string, unknown> }
/** The unawaited removal loads the live lookup lazily before it joins the write chain, so wait for it, then for the chain. */
const settle = async (): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, 30))
    await refreshVoiceSnapshot()
}

function page(list: Array<Record<string, unknown>>): void {
    DBState.db = { utilityAssistants: list, taskPresets: [{ id: 'p1', name: 'One' }] } as unknown as Database
}

const record = (id: string, extra: Record<string, unknown> = {}) => ({ v: 1, id, presetId: 'p1', ...extra })

beforeEach(() => {
    store = createMemoryByteStore()
    rig.store = store
    resetVoiceStoreForTests()
    resetVoiceEventsForTests()
    resetAssistantDeleteSteps()
    events = []
    subscribeVoiceEvents((event) => { events.push(event) })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    page([record('a1'), record('a2'), record('a3')])
})

afterEach(async () => {
    await settle()
    resetAssistantDeleteSteps()
    clearAssistantDeleting('a1')
    DBState.db = {} as unknown as Database
})

describe('delete removes the binding after the record (T10)', () => {
    test('the binding of the deleted assistant goes, the others and the foreign members stay, and the order of events holds', async () => {
        store.files.set(KEY, new TextEncoder().encode(SEED))
        const atEvent: Record<string, { recordPresent: boolean, deleting: boolean }> = {}
        subscribeVoiceEvents((event) => {
            if (event.type === 'assistant-deleting' || event.type === 'assistant-removed') {
                atEvent[event.type] = { recordPresent: findAssistant('a1') !== undefined, deleting: isAssistantDeleting('a1') }
            }
        })
        expect(await deleteAssistant('a1', yes)).toEqual({ ok: true })
        await settle()
        expect(Object.keys(fileJson().bindings)).toEqual(['a2'])
        expect(fileJson().foreign).toEqual({ keep: true })
        expect(atEvent['assistant-deleting']).toEqual({ recordPresent: true, deleting: true })
        expect(atEvent['assistant-removed'].recordPresent).toBe(false)
        expect(events.map((event) => event.type)).toContain('assistant-removed')
        expect(events.map((event) => event.type).indexOf('assistant-deleting')).toBeLessThan(events.map((event) => event.type).indexOf('assistant-removed'))
    })

    test('a delete that fails at a step keeps the binding', async () => {
        store.files.set(KEY, new TextEncoder().encode(SEED))
        registerAssistantDeleteStep({ key: 'grants', order: 100, describe: () => null, invalidate: () => { }, remove: () => { throw new Error('step failed') } })
        const result = await deleteAssistant('a1', yes)
        expect(result).toEqual({ ok: false, reason: 'failed', failed: 'grants' })
        await settle()
        expect(Object.keys(fileJson().bindings)).toEqual(['a1', 'a2'])
        expect(findAssistant('a1')).toBeDefined()
        expect(store.writes).toEqual([])
    })

    test('a listener that throws on the deleting notice never stops the delete', async () => {
        store.files.set(KEY, new TextEncoder().encode(SEED))
        subscribeVoiceEvents(() => { throw new Error('listener bug') })
        expect(await deleteAssistant('a1', yes)).toEqual({ ok: true })
        expect(findAssistant('a1')).toBeUndefined()
        await settle()
        expect(Object.keys(fileJson().bindings)).toEqual(['a2'])
    })

    test('deleting an assistant that has no binding writes nothing and creates no file', async () => {
        expect(await deleteAssistant('a3', yes)).toEqual({ ok: true })
        await settle()
        expect(store.writes).toEqual([])
        expect(store.files.has(KEY)).toBe(false)
        expect(events.some((event) => event.type === 'assistant-removed')).toBe(false)
    })
})

describe('removeBindingAfterDelete checks the live list when it runs', () => {
    test('a still-present assistant is refused and its binding stays; once it is gone the key goes and only that key', async () => {
        store.files.set(KEY, new TextEncoder().encode(SEED))
        expect(await removeBindingAfterDelete('a2')).toEqual({ ok: false, reason: 'still-present' })
        expect(store.writes).toEqual([])
        page([record('a1'), record('a3')])
        expect(await removeBindingAfterDelete('a2')).toEqual({ ok: true, status: 'persisted' })
        expect(Object.keys(fileJson().bindings)).toEqual(['a1'])
        expect(fileJson().foreign).toEqual({ keep: true })
    })

    test('an assistant being deleted is still present, and the test override replaces the live check', async () => {
        store.files.set(KEY, new TextEncoder().encode(SEED))
        markAssistantDeleting('a1')
        expect(await removeBindingAfterDelete('a1')).toEqual({ ok: false, reason: 'still-present' })
        clearAssistantDeleting('a1')
        expect(await removeBindingAfterDelete('a1', { exists: () => true })).toEqual({ ok: false, reason: 'still-present' })
        expect((await removeBindingAfterDelete('a1', { exists: () => false })).ok).toBe(true)
        expect(Object.keys(fileJson().bindings)).toEqual(['a2'])
    })

    test('it never rejects, even with a store that fails', async () => {
        rig.store = null
        await expect(removeBindingAfterDelete('gone')).resolves.toBeDefined()
    })
})

describe('duplicate and the live lookup (T11)', () => {
    test('a duplicated assistant has a new id and no binding, and the bindings file is unchanged', async () => {
        store.files.set(KEY, new TextEncoder().encode(SEED))
        const copy = duplicateAssistant('a1')
        expect(copy.ok).toBe(true)
        const copyId = (copy as { id: string }).id
        expect(copyId).not.toBe('a1')
        await refreshVoiceSnapshot()
        expect(store.writes).toEqual([])
        const result = resolveVoice({
            assistantId: copyId, trigger: 'manual', surface: 'hybrid', snapshot: getVoiceSnapshot(), lookup: liveAssistantLookup(),
        })
        expect(result).toEqual({ kind: 'silent', reason: 'no-binding', repair: 'set-up' })
        const original = resolveVoice({
            assistantId: 'a1', trigger: 'manual', surface: 'hybrid', snapshot: getVoiceSnapshot(), lookup: liveAssistantLookup(),
        })
        expect(original.kind).toBe('speak')
    })

    test('the lookup separates ok, unknown, duplicate and deleting; a rename or a preset change does not move the voice', async () => {
        store.files.set(KEY, new TextEncoder().encode(SEED))
        await refreshVoiceSnapshot()
        page([record('a1'), record('a1'), record('a2')])
        const lookup = liveAssistantLookup()
        expect(lookup.find('a1')).toBe('duplicate')
        expect(lookup.find('a2')).toBe('ok')
        expect(lookup.find('zz')).toBe('unknown')
        markAssistantDeleting('a2')
        expect(lookup.find('a2')).toBe('deleting')
        clearAssistantDeleting('a2')
        page([record('a1', { name: 'Renamed', presetId: 'other' }), record('a2', { name: 'a1' })])
        const input = { trigger: 'manual', surface: 'hybrid', snapshot: getVoiceSnapshot(), lookup: liveAssistantLookup() } as const
        expect(resolveVoice({ ...input, assistantId: 'a1' }).kind).toBe('speak')
        const second = resolveVoice({ ...input, assistantId: 'a2' })
        expect(second.kind === 'speak' && second.assistantId).toBe('a2')
    })
})
