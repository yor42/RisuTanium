// @vitest-environment happy-dom
/**
 * The restore step over the desktop's waiting calls (`consent/tool-pauses.json`). The file bytes are given literally, in the
 * format the desktop store writes. MOCKED: the page's byte store and the native schedule host.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'

const rig = vi.hoisted(() => ({ store: null as unknown, kind: 'tauri' }))

vi.mock('src/ts/android/schedHost', () => ({ clearScheduledRunsNative: async () => ({ ok: true }) }))
vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
        nodeAuthAvailable: async () => false,
    }
})
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} },
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        botMakerMode: writable(false),
        loadedStore: writable(false),
        LoadingStatusState: { text: '' },
        ReloadGUIPointer: writable(0),
        bodyIntercepterStore: writable(null),
        savingStoppedReason: writable(''),
        frozenSaveKeysStore: writable([]),
    } as unknown as typeof import('src/ts/stores.svelte')
})

import { disarmSchedulesForRestore } from '../scheduleRestoreClear'
import { resetScheduleStateForTests, scheduleStateSealed } from '../scheduleState'

const KEY = 'consent/tool-pauses.json'
const FIRST = '00000000-0000-5000-8000-000000000001'
const SECOND = '00000000-0000-5000-8000-000000000002'

const waiting = (id: string) => ({
    v: 1, storedAt: 1, expires: 2, state: 'waiting', question: 1,
    pause: {
        blob: { id }, assistant: '11111111-2222-4333-8444-555555555555',
        ask: { args: '{"path":"private-notes.txt","content":"secret words"}' },
    },
})

let store: MemoryByteStore

const plant = (value: string) => store.files.set(KEY, new TextEncoder().encode(value))
const text = () => new TextDecoder().decode(store.files.get(KEY))

async function disarm() {
    const result = await disarmSchedulesForRestore()
    if (result.ok === true) {
        result.release()
    }
    return result
}

beforeEach(() => {
    store = createMemoryByteStore()
    rig.store = store
    rig.kind = 'tauri'
    resetScheduleStateForTests()
})

describe('T3 a restore drops the waiting calls', () => {
    test('no path and no content stay; each call becomes a marker that names its schedule', async () => {
        plant(JSON.stringify({ v: 1, later: true, items: { [FIRST]: waiting('s1'), [SECOND]: { state: 'dropped', id: 's0' } } }))

        expect((await disarm()).ok).toBe(true)

        expect(text()).not.toContain('private-notes')
        expect(text()).not.toContain('secret words')
        expect(JSON.parse(text())).toEqual({ v: 1, later: true, items: { [FIRST]: { state: 'dropped', id: 's1' }, [SECOND]: { state: 'dropped', id: 's0' } } })
    })

    test('the seal is still held when the step answers', async () => {
        plant(JSON.stringify({ v: 1, items: { [FIRST]: waiting('s1') } }))

        const result = await disarmSchedulesForRestore()

        expect([result.ok, scheduleStateSealed()]).toEqual([true, true])
    })
})

describe('T16 the file parts of the restore clear', () => {
    test('no file is created', async () => {
        expect((await disarm()).ok).toBe(true)

        expect(store.files.has(KEY)).toBe(false)
    })

    test('a failed write stops the restore and lifts the seal', async () => {
        plant(JSON.stringify({ v: 1, items: { [FIRST]: waiting('s1') } }))
        store.failWrite = (key) => (key === KEY ? new Error('disk full') : null)

        const result = await disarmSchedulesForRestore()

        expect(result).toEqual({ ok: false, detail: 'disk full' })
        expect(scheduleStateSealed()).toBe(false)
        expect(text()).toContain('private-notes')
    })

    test('a failed read stops the restore', async () => {
        plant(JSON.stringify({ v: 1, items: { [FIRST]: waiting('s1') } }))
        store.failRead = (key) => (key === KEY ? new Error('locked') : null)

        expect(await disarmSchedulesForRestore()).toEqual({ ok: false, detail: 'locked' })
    })

    test('the Node server drops its own: nothing is read or written here', async () => {
        rig.kind = 'node'
        plant(JSON.stringify({ v: 1, items: { [FIRST]: waiting('s1') } }))

        await disarm()

        expect(store.reads).not.toContain(KEY)
        expect(store.writes).not.toContain(KEY)
    })
})

describe('T17 a restore leaves what it cannot read', () => {
    const KEPT: [string, string][] = [
        ['a newer version', `{"v":2,"items":{"${FIRST}":{"ask":"private-notes"}}}`],
        ['broken JSON', '{"v":1,"items":{'],
        ['one unreadable entry', `{"v":1,  "items":{"${FIRST}":{"v":2,"ask":"private-notes"}}}`],
    ]

    test.each(KEPT)('%s is kept byte for byte and the restore goes on', async (_name, stored) => {
        plant(stored)

        expect((await disarm()).ok).toBe(true)

        expect(text()).toBe(stored)
        expect(store.writes).not.toContain(KEY)
    })
})
