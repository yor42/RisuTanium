// @vitest-environment node

/**
 * The event channel and the events the writers raise (T9): a revoke fires synchronously at call time, before the returned
 * promise settles; a change fires after the working copy holds it; a listener that throws never stops the others; a
 * change-free step raises nothing. The mutants "revoke is emitted after the chain", "copyProfile mutates the original",
 * "a listener throw escapes" and "unsubscribe does nothing" turn them red.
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

import { emitVoiceEvent, resetVoiceEventsForTests, subscribeVoiceEvents } from '../voiceEvents'
import {
    copyProfile, getVoiceSnapshot, notifyAssistantDeleting, refreshVoiceSnapshot, removeBinding, removeConnection, removeProfile,
    resetVoiceStoreForTests, setBinding, setDefaultProfile, upsertConnection, upsertProfile,
} from '../voiceStore'
import { VOICE_STORE_KEY, type VoiceEvent } from '../voiceTypes'

let store: MemoryByteStore
let events: VoiceEvent[]

const SEED = '{"v":1,"defaultProfileId":"pd","connections":{"c1":{"adapter":"x"}},'
    + '"profiles":{"p1":{"connectionId":"c1"},"p2":{"connectionId":"c1"},"pd":{"connectionId":"c1"}},'
    + '"bindings":{"a1":{"selection":"profile","profileId":"p1","mode":"manual","quickChat":"manual","content":"conversation"},'
    + '"a2":{"selection":"profile","profileId":"p1","mode":"manual","quickChat":"manual","content":"conversation"},'
    + '"a3":{"selection":"device-default","mode":"manual","quickChat":"manual","content":"conversation"}}}'

beforeEach(async () => {
    store = createMemoryByteStore()
    store.files.set(VOICE_STORE_KEY, new TextEncoder().encode(SEED))
    rig.store = store
    resetVoiceStoreForTests()
    resetVoiceEventsForTests()
    await refreshVoiceSnapshot()
    events = []
    subscribeVoiceEvents((event) => { events.push(event) })
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

const types = (): string[] => events.map((event) => event.type)

describe('revoke and change timing', () => {
    test('removing a profile announces the revoke before the call returns and the change after the copy is updated', async () => {
        const seenAtChange: boolean[] = []
        subscribeVoiceEvents((event) => {
            if (event.type === 'profile-changed') {
                seenAtChange.push(Object.keys(getVoiceSnapshot().raw.profiles as object).includes('p1'))
            }
        })
        const pending = removeProfile('p1')
        expect(events).toEqual([{
            type: 'profile-revoked', profileId: 'p1',
            affectedAssistants: [{ assistantId: 'a1', via: 'profile' }, { assistantId: 'a2', via: 'profile' }],
        }])
        await pending
        expect(types()).toEqual(['profile-revoked', 'profile-changed'])
        expect(seenAtChange).toEqual([false])
    })

    test('removing a connection announces the profiles and every assistant they reach, once each', async () => {
        const pending = removeConnection('c1')
        expect(events).toHaveLength(1)
        const revoked = events[0]
        expect(revoked.type === 'connection-revoked' && revoked.profileIds).toEqual(['p1', 'p2', 'pd'])
        expect(revoked.type === 'connection-revoked' && revoked.affectedAssistants.map((entry) => entry.assistantId)).toEqual(['a1', 'a2', 'a3'])
        await pending
        expect(types()).toEqual(['connection-revoked', 'connection-changed'])
    })

    test('a revoke of an entry that does not exist, and a change-free step, raise nothing', async () => {
        await removeProfile('nope')
        await removeConnection('nope')
        await removeBinding('nobody')
        await upsertProfile('p1', { connectionId: 'c1' })
        await setBinding('a1', { mode: 'manual' })
        await setDefaultProfile('pd')
        expect(events).toEqual([])
    })

    test('changing the device default revokes the assistants that inherit the old one and announces both profiles', async () => {
        const pending = setDefaultProfile('p2')
        expect(events).toEqual([{ type: 'profile-revoked', profileId: 'pd', affectedAssistants: [{ assistantId: 'a3', via: 'device-default' }] }])
        await pending
        expect(events.filter((event) => event.type === 'profile-changed').map((event) => event.type === 'profile-changed' && event.profileId)).toEqual(['pd', 'p2'])
    })

    test('upserts and binding writes announce their change with the affected assistants', async () => {
        await upsertProfile('p1', { voice: 'v' })
        await upsertConnection('c1', { label: 'L' })
        await setBinding('a1', { mode: 'streaming' })
        await removeBinding('a2')
        expect(events).toEqual([
            { type: 'profile-changed', profileId: 'p1', affectedAssistants: [{ assistantId: 'a1', via: 'profile' }, { assistantId: 'a2', via: 'profile' }] },
            { type: 'connection-changed', connectionId: 'c1', profileIds: ['p1', 'p2', 'pd'] },
            { type: 'binding-changed', assistantId: 'a1' },
            { type: 'binding-changed', assistantId: 'a2' },
        ])
    })

    test('a change that could not be written still announces after the copy holds it, with the status change first', async () => {
        store.failWrite = () => new Error('read-only')
        await setBinding('a1', { mode: 'streaming' })
        expect(types()).toEqual(['status-changed', 'binding-changed'])
    })
})

describe('copyProfile (T9)', () => {
    test('the copy is independent of the original and the original is not changed', async () => {
        const before = JSON.stringify(getVoiceSnapshot().raw.profiles)
        const result = await copyProfile('p1', { newId: 'p9' })
        expect(result.ok).toBe(true)
        const profiles = getVoiceSnapshot().raw.profiles as Record<string, Record<string, unknown>>
        expect(profiles.p9).toEqual(profiles.p1)
        expect(profiles.p9).not.toBe(profiles.p1)
        await upsertProfile('p9', { voice: 'only the copy' })
        const after = getVoiceSnapshot().raw.profiles as Record<string, Record<string, unknown>>
        expect(after.p1.voice).toBeUndefined()
        expect(JSON.stringify({ ...after, p9: undefined, pd: undefined })).toContain('"p1":{"connectionId":"c1"}')
        expect(before).toContain('"p1"')
        expect(events[0]).toEqual({ type: 'profile-changed', profileId: 'p9', affectedAssistants: [] })
    })
})

describe('the channel', () => {
    test('a listener that throws is isolated, and an unsubscribed listener hears nothing more', () => {
        const heard: string[] = []
        subscribeVoiceEvents(() => { throw new Error('listener bug') })
        const stop = subscribeVoiceEvents((event) => { heard.push(event.type) })
        emitVoiceEvent({ type: 'binding-changed', assistantId: 'a1' })
        expect(heard).toEqual(['binding-changed'])
        expect(types()).toEqual(['binding-changed'])
        stop()
        emitVoiceEvent({ type: 'binding-changed', assistantId: 'a1' })
        expect(heard).toEqual(['binding-changed'])
    })

    test('the listener list is a snapshot per event', () => {
        const late: string[] = []
        subscribeVoiceEvents(() => { subscribeVoiceEvents((event) => { late.push(event.type) }) })
        emitVoiceEvent({ type: 'assistant-removed', assistantId: 'a1' })
        expect(late).toEqual([])
        emitVoiceEvent({ type: 'assistant-removed', assistantId: 'a1' })
        expect(late).toEqual(['assistant-removed'])
    })

    test('notifyAssistantDeleting emits and never throws, whatever a listener does', () => {
        subscribeVoiceEvents(() => { throw new Error('listener bug') })
        expect(() => notifyAssistantDeleting('a1')).not.toThrow()
        expect(events).toEqual([{ type: 'assistant-deleting', assistantId: 'a1' }])
    })
})
