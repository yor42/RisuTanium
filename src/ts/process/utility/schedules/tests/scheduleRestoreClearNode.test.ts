// @vitest-environment happy-dom
/**
 * R-T5r: the restore step composed with the Node arm store, over the real clear of both stores. The mutants "a Node failure
 * keeps the seal", "a Node failure answers ok:true", "the Node clear runs before the state clear" and "the Node clear empties
 * the ledger or the switch" turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'
import { FakeLockManagerCore, FakeTabLockManagerView } from '../../../../storage/tests/fakeWebLocks'

const rig = vi.hoisted(() => ({ kind: 'node' as 'node' | 'tauri', store: null as unknown }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async () => rig.store,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} },
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        loadedStore: writable(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})

import { REMIND_NODE_KEY, REMIND_NODE_LOCK } from '../remindArmsLocal'
import { disarmSchedulesForRestore } from '../scheduleRestoreClear'
import { SCHEDULE_STATE_KEY, resetScheduleStateForTests, scheduleStateSealed } from '../scheduleState'

class FakeStorage {
    private map = new Map<string, string>()
    sets: string[] = []
    get length(): number {
        return this.map.size
    }
    key(index: number): string | null {
        return [...this.map.keys()][index] ?? null
    }
    getItem(key: string): string | null {
        return this.map.get(key) ?? null
    }
    setItem(key: string, value: string): void {
        this.sets.push(key)
        this.map.set(key, value)
    }
    removeItem(key: string): void {
        this.map.delete(key)
    }
    clear(): void {
        this.map.clear()
    }
}

const NODE_STORE = {
    v: 1,
    arms: { a: { hv: 1, hash: 'h', at: 1, stamp: null } },
    ledger: { a: { slot: '2030-01-01T09:00', state: 'notified', at: 2, rev: 1 } },
    remind: { notify: false },
    future: { y: [1] },
}

let memory: FakeStorage
let state: MemoryByteStore

function installLocks(value: unknown): void {
    Object.defineProperty(globalThis.navigator, 'locks', { value, configurable: true, writable: true })
}

function nodeStored(): Record<string, unknown> | null {
    const text = memory.getItem(REMIND_NODE_KEY)
    return text === null ? null : JSON.parse(text) as Record<string, unknown>
}

function stateFile(): unknown {
    const bytes = state.files.get(SCHEDULE_STATE_KEY)
    return bytes === undefined ? undefined : JSON.parse(new TextDecoder().decode(bytes))
}

beforeEach(async () => {
    memory = new FakeStorage()
    Object.defineProperty(globalThis, 'localStorage', { value: memory, configurable: true, writable: true })
    rig.kind = 'node'
    state = createMemoryByteStore()
    rig.store = state
    installLocks(new FakeTabLockManagerView(new FakeLockManagerCore(), 'A'))
    resetScheduleStateForTests()
    await import('src/ts/storage/store/appStore')
})

afterEach(() => {
    resetScheduleStateForTests()
    vi.restoreAllMocks()
    installLocks(undefined)
})

describe('disarmSchedulesForRestore with a Node arm store', () => {
    test('it empties the arms of both stores, keeps the ledger, the switch and unknown members, and holds one seal until released', async () => {
        memory.setItem(REMIND_NODE_KEY, JSON.stringify(NODE_STORE))
        state.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, arms: { s: { hv: 1, hash: 'h', at: 1 } }, ledger: { s: 1 } })))

        const result = await disarmSchedulesForRestore()

        expect(result.ok).toBe(true)
        expect(nodeStored()).toEqual({ ...NODE_STORE, arms: {} })
        expect(stateFile()).toEqual({ v: 1, arms: {}, ledger: { s: 1 } })
        expect(scheduleStateSealed()).toBe(true)
        if (result.ok) {
            result.release()
        }
        expect(scheduleStateSealed()).toBe(false)
    })

    test('the seal is already set when the Node clear runs', async () => {
        memory.setItem(REMIND_NODE_KEY, JSON.stringify(NODE_STORE))
        const seen: boolean[] = []
        const view = new FakeTabLockManagerView(new FakeLockManagerCore(), 'A')
        installLocks({
            request: (name: string, options: { mode?: 'exclusive' }, callback: (lock: unknown) => Promise<unknown>) => {
                expect(name).toBe(REMIND_NODE_LOCK)
                return view.request(name, options, async (lock) => {
                    seen.push(scheduleStateSealed())
                    return await callback(lock)
                })
            },
        })

        await disarmSchedulesForRestore()

        expect(seen).toEqual([true])
    })

    test('a Node clear that fails answers ok:false with its detail, lifts the seal and leaves the state file cleared', async () => {
        memory.setItem(REMIND_NODE_KEY, JSON.stringify(NODE_STORE))
        state.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, arms: { s: { hv: 1, hash: 'h', at: 1 } } })))
        installLocks({ request: async () => { throw new Error('lock refused') } })
        vi.spyOn(console, 'error').mockImplementation(() => { })

        const result = await disarmSchedulesForRestore()

        expect(result).toEqual({ ok: false, detail: 'lock refused' })
        expect(scheduleStateSealed()).toBe(false)
        expect(stateFile()).toEqual({ v: 1, arms: {} })
        expect(nodeStored()).toEqual(NODE_STORE)
    })

    test('a state clear that fails answers ok:false and leaves the Node store untouched', async () => {
        memory.setItem(REMIND_NODE_KEY, JSON.stringify(NODE_STORE))
        state.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, arms: {} })))
        state.failWrite = (key) => (key === SCHEDULE_STATE_KEY ? new Error('disk full') : null)
        vi.spyOn(console, 'error').mockImplementation(() => { })
        const writesBefore = memory.sets.length

        const result = await disarmSchedulesForRestore()

        expect(result).toEqual({ ok: false, detail: 'disk full' })
        expect(scheduleStateSealed()).toBe(false)
        expect(memory.sets.length).toBe(writesBefore)
        expect(nodeStored()).toEqual(NODE_STORE)
    })

    test('an unreadable Node store is kept byte for byte and the step still answers ok', async () => {
        const bytes = JSON.stringify({ v: 2, arms: { a: 1 } })
        memory.setItem(REMIND_NODE_KEY, bytes)

        const result = await disarmSchedulesForRestore()

        expect(result.ok).toBe(true)
        expect(memory.getItem(REMIND_NODE_KEY)).toBe(bytes)
    })

    test.each([
        ['a Tauri page', () => { rig.kind = 'tauri' }],
        ['a page without Web Locks', () => { installLocks(undefined) }],
    ])('%s: the Node clear is a no-op and the step answers ok', async (_name, arrange) => {
        memory.setItem(REMIND_NODE_KEY, JSON.stringify(NODE_STORE))
        arrange()
        const writesBefore = memory.sets.length

        const result = await disarmSchedulesForRestore()

        expect(result.ok).toBe(true)
        expect(memory.sets.length).toBe(writesBefore)
        expect(nodeStored()).toEqual(NODE_STORE)
    })

    test('with no Node key it writes nothing to the Node store', async () => {
        const result = await disarmSchedulesForRestore()

        expect(result.ok).toBe(true)
        expect(memory.sets).toEqual([])
    })
})
