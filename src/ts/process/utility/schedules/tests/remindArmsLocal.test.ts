// @vitest-environment happy-dom
/**
 * R-T11d, the store-level rows: the Node arm store over a real `localStorage`, the shared per-tab Web Locks fake and the real
 * baseline accessor. Mutants "an arm ignores the stamp", "a write outside the lock", "the deliver ignores the seal", "a
 * non-object ledger is read as empty", "a patch naming `arms` is applied" and "the clear empties the ledger" turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createMemoryByteStore } from '../../../files/tests/memoryByteStore'
import { FakeLockManagerCore, FakeTabLockManagerView } from '../../../../storage/tests/fakeWebLocks'

const rig = vi.hoisted(() => ({ kind: 'node' as 'node' | 'tauri' | 'throws', store: null as unknown }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async () => rig.store,
        getAppStoreKind: async () => {
            if (rig.kind === 'throws') {
                throw new Error('no store')
            }
            return rig.kind
        },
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

import { activateStore2Save, resetStore2SaveForTest, type Store2SaveContext } from 'src/ts/storage/store2/saveActive'
import {
    REMIND_NODE_KEY, REMIND_NODE_LOCK, claimNodeDeliver, clearRemindArmsForRestore, readNodeRemind, subscribeRemindStore,
    updateNodeRemind, writeNodeArm,
} from '../remindArmsLocal'
import { clearScheduleArmsForRestore, resetScheduleStateForTests } from '../scheduleState'
import { resetNodeScheduleForTests, setNodeScheduleTransportForTests } from '../scheduleStateNode'

/** A Node page whose server has no schedule state: the Node backend answers `unsupported` and a Node restore clear has nothing to clear. */
const NO_SCHEDULE_SERVER = { fetch: async () => new Response('{}', { status: 200 }), authHeader: async () => 'auth', sleep: async () => { } }

/** A localStorage that records and can refuse its writes (the browser's own object cannot be spied on reliably). */
class FakeStorage {
    private map = new Map<string, string>()
    sets: string[] = []
    failSet: Error | null = null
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
        if (this.failSet !== null) {
            throw this.failSet
        }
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

let memory: FakeStorage

const ARM = { hv: 1, hash: 'h1', at: 10 } as const
type Lineage = NonNullable<Store2SaveContext['lineage']>

let core: FakeLockManagerCore
let lineage: Lineage

function installLocks(value: unknown): void {
    Object.defineProperty(globalThis.navigator, 'locks', { value, configurable: true, writable: true })
}

function activate(base: Lineage['base']): void {
    lineage = { base }
    activateStore2Save({ session: { kind: 'node', committer: {} }, lineage } as unknown as Store2SaveContext)
}

function stored(): Record<string, unknown> | null {
    const text = localStorage.getItem(REMIND_NODE_KEY)
    return text === null ? null : JSON.parse(text) as Record<string, unknown>
}

function seed(value: unknown): void {
    localStorage.setItem(REMIND_NODE_KEY, typeof value === 'string' ? value : JSON.stringify(value))
}

beforeEach(async () => {
    memory = new FakeStorage()
    Object.defineProperty(globalThis, 'localStorage', { value: memory, configurable: true, writable: true })
    await import('src/ts/storage/store/appStore')
    rig.kind = 'node'
    rig.store = createMemoryByteStore()
    core = new FakeLockManagerCore()
    installLocks(new FakeTabLockManagerView(core, 'A'))
    resetScheduleStateForTests()
    resetNodeScheduleForTests()
    setNodeScheduleTransportForTests(NO_SCHEDULE_SERVER)
    activate({ line: 'l', stamp: null, seq: 1 })
})

afterEach(() => {
    resetStore2SaveForTest()
    resetNodeScheduleForTests()
    resetScheduleStateForTests()
    vi.restoreAllMocks()
    installLocks(undefined)
})

describe('where there is no Node store', () => {
    test('a Tauri page reads unavailable, refuses writes as unsupported and touches no storage', async () => {
        rig.kind = 'tauri'

        expect((await readNodeRemind()).mode).toBe('unavailable')
        expect(await writeNodeArm('a', ARM)).toEqual({ ok: false, reason: 'unsupported' })
        expect(await updateNodeRemind(() => ({ patch: { set: { remind: { notify: false } } }, result: 1 }))).toEqual({ ok: false, reason: 'unsupported' })
        expect(memory.sets).toEqual([])
    })

    test('a page without Web Locks refuses writes and its clear is a no-op that answers ok', async () => {
        installLocks(undefined)
        seed({ v: 1, arms: { a: { ...ARM, stamp: null } } })
        const before = localStorage.getItem(REMIND_NODE_KEY)

        expect(await writeNodeArm('b', ARM)).toEqual({ ok: false, reason: 'unsupported' })
        expect(await clearRemindArmsForRestore()).toEqual({ ok: true })
        expect(localStorage.getItem(REMIND_NODE_KEY)).toBe(before)
    })

    test('a store kind lookup that throws is a no-op, never a throw', async () => {
        rig.kind = 'throws'
        expect(await clearRemindArmsForRestore()).toEqual({ ok: true })
        expect((await readNodeRemind()).mode).toBe('unavailable')
    })
})

describe('arms and the baseline stamp', () => {
    test('an arm is written with the current stamp and counts while the stamp is unchanged', async () => {
        expect(await writeNodeArm('a', ARM)).toEqual({ ok: true, result: null })

        expect(stored()).toEqual({ v: 1, arms: { a: { hv: 1, hash: 'h1', at: 10, stamp: null } } })
        const read = await readNodeRemind()
        expect(read.mode).toBe('loaded')
        expect([...read.arms.keys()]).toEqual(['a'])
    })

    test('a save-mine key (new seq, same stamp) keeps the arm; an import key (new stamp) drops it', async () => {
        activate({ line: 'l', stamp: 'import-1', seq: 1 })
        await writeNodeArm('a', ARM)

        lineage.base = { line: 'l', stamp: 'import-1', seq: 2 }
        expect([...(await readNodeRemind()).arms.keys()]).toEqual(['a'])

        lineage.base = { line: 'l', stamp: 'import-2', seq: 3 }
        expect([...(await readNodeRemind()).arms.keys()]).toEqual([])
        expect(stored()?.arms).toEqual({ a: { hv: 1, hash: 'h1', at: 10, stamp: 'import-1' } })
    })

    test('an arm whose stored stamp is missing or of another type never counts', async () => {
        seed({ v: 1, arms: { a: { ...ARM }, b: { ...ARM, stamp: 7 }, c: { ...ARM, stamp: null } } })

        expect([...(await readNodeRemind()).arms.keys()]).toEqual(['c'])
    })

    test('an unknown baseline writes no arm and counts none', async () => {
        await writeNodeArm('a', ARM)
        activate('unknown')

        expect(await writeNodeArm('b', ARM)).toEqual({ ok: false, reason: 'unknown-baseline' })
        expect([...(await readNodeRemind()).arms.keys()]).toEqual([])
        expect(Object.keys(stored()?.arms as object)).toEqual(['a'])
    })

    test('removing an arm needs no known baseline and keeps the other members', async () => {
        seed({ v: 1, arms: { a: { ...ARM, stamp: null } }, ledger: { x: 1 }, future: { y: [1] } })
        activate('unknown')

        expect(await writeNodeArm('a', null)).toEqual({ ok: true, result: null })
        expect(stored()).toEqual({ v: 1, arms: {}, ledger: { x: 1 }, future: { y: [1] } })
    })

    test('two interleaved arm writes from two tabs are both kept', async () => {
        installLocks(new FakeTabLockManagerView(core, 'A'))
        const first = writeNodeArm('a', ARM)
        const second = writeNodeArm('b', { ...ARM, hash: 'h2' })
        await Promise.all([first, second])

        expect(Object.keys(stored()?.arms as object).sort()).toEqual(['a', 'b'])
    })
})

describe('an unreadable store', () => {
    const CASES: ReadonlyArray<[string, string]> = [
        ['not JSON', '{nope'],
        ['a newer version', JSON.stringify({ v: 2, arms: { a: { ...ARM, stamp: null } } })],
        ['an array', '[]'],
        ['an `arms` that is not an object', JSON.stringify({ v: 1, arms: [] })],
    ]

    test.each(CASES)('%s: kept byte for byte, nothing armed, every write refused, the clear answers ok', async (_name, bytes) => {
        seed(bytes)

        const read = await readNodeRemind()
        expect(read.mode).toBe('unreadable')
        expect(read.arms.size).toBe(0)
        expect(await writeNodeArm('a', ARM)).toEqual({ ok: false, reason: 'unreadable' })
        expect(await writeNodeArm('a', null)).toEqual({ ok: false, reason: 'unreadable' })
        expect(await updateNodeRemind(() => ({ patch: { set: { remind: { notify: false } } }, result: 1 }))).toEqual({ ok: false, reason: 'unreadable' })
        const decide = vi.fn(() => ({ record: null, result: 1 }))
        expect(await claimNodeDeliver(decide)).toEqual({ ok: false, reason: 'unreadable' })
        expect(decide).not.toHaveBeenCalled()
        expect(await clearRemindArmsForRestore()).toEqual({ ok: true })
        expect(localStorage.getItem(REMIND_NODE_KEY)).toBe(bytes)
    })
})

describe('the restore clear', () => {
    test('it empties `arms` and keeps the ledger, the switch and unknown members', async () => {
        seed({ v: 1, arms: { a: { ...ARM, stamp: null } }, ledger: { a: { slot: 's' } }, remind: { notify: false, extra: 1 }, future: { y: [1] } })

        expect(await clearRemindArmsForRestore()).toEqual({ ok: true })
        expect(stored()).toEqual({ v: 1, arms: {}, ledger: { a: { slot: 's' } }, remind: { notify: false, extra: 1 }, future: { y: [1] } })
    })

    test('with no key it writes nothing', async () => {

        expect(await clearRemindArmsForRestore()).toEqual({ ok: true })
        expect(memory.sets).toEqual([])
    })

    test('a lock that rejects is a failure with its detail, and the store is unchanged', async () => {
        seed({ v: 1, arms: { a: { ...ARM, stamp: null } } })
        const before = localStorage.getItem(REMIND_NODE_KEY)
        installLocks({ request: async () => { throw new Error('lock refused') } })
        vi.spyOn(console, 'error').mockImplementation(() => { })

        expect(await clearRemindArmsForRestore()).toEqual({ ok: false, detail: 'lock refused' })
        expect(localStorage.getItem(REMIND_NODE_KEY)).toBe(before)
    })

    test('a `setItem` that throws is a failure with its detail', async () => {
        seed({ v: 1, arms: { a: { ...ARM, stamp: null } } })
        memory.failSet = new Error('quota')
        vi.spyOn(console, 'error').mockImplementation(() => { })

        expect(await clearRemindArmsForRestore()).toEqual({ ok: false, detail: 'quota' })
    })
})

describe('the store lock', () => {
    test('a write waits for a lock another tab holds and lands after it is released', async () => {
        let release!: () => void
        const gate = new Promise<void>((resolve) => { release = resolve })
        const held = core.request('B', REMIND_NODE_LOCK, { mode: 'exclusive' }, async () => { await gate })

        const write = writeNodeArm('a', ARM)
        await new Promise<void>((resolve) => setTimeout(resolve, 20))
        expect(localStorage.getItem(REMIND_NODE_KEY)).toBeNull()

        release()
        await held
        expect(await write).toEqual({ ok: true, result: null })
        expect(stored()).not.toBeNull()
    })

    test('every write holds the lock named for the store while it stores', async () => {
        const names: string[] = []
        const view = new FakeTabLockManagerView(core, 'A')
        installLocks({
            request: (name: string, options: { mode?: 'exclusive' }, callback: (lock: unknown) => Promise<unknown>) => {
                names.push(name)
                return view.request(name, options, callback)
            },
        })
        await writeNodeArm('a', ARM)
        await updateNodeRemind(() => ({ patch: { set: { remind: { notify: false } } }, result: 1 }))
        await claimNodeDeliver(() => ({ record: null, result: 1 }))
        await clearRemindArmsForRestore()

        expect(names).toEqual(Array(4).fill(REMIND_NODE_LOCK))
    })
})

describe('the seal', () => {
    test('while a restore holds the clear, every Node write and claim is refused and writes nothing', async () => {
        const clear = await clearScheduleArmsForRestore()
        expect(clear.ok).toBe(true)
        const decide = vi.fn(() => ({ record: null, result: 1 }))

        expect(await writeNodeArm('a', ARM)).toEqual({ ok: false, reason: 'sealed' })
        expect(await updateNodeRemind(() => ({ patch: { set: { remind: { notify: false } } }, result: 1 }))).toEqual({ ok: false, reason: 'sealed' })
        expect(await claimNodeDeliver(decide)).toEqual({ ok: false, reason: 'sealed' })
        expect(decide).not.toHaveBeenCalled()
        expect(localStorage.getItem(REMIND_NODE_KEY)).toBeNull()
        if (clear.ok) {
            clear.release()
        }
        expect(await writeNodeArm('a', ARM)).toEqual({ ok: true, result: null })
    })

    test('a seal set while the write waits for the lock refuses it inside the callback', async () => {
        let release!: () => void
        const gate = new Promise<void>((resolve) => { release = resolve })
        const held = core.request('B', REMIND_NODE_LOCK, { mode: 'exclusive' }, async () => { await gate })
        const write = writeNodeArm('a', ARM)
        await new Promise<void>((resolve) => setTimeout(resolve, 20))

        const clear = await clearScheduleArmsForRestore()
        release()
        await held

        expect(await write).toEqual({ ok: false, reason: 'sealed' })
        expect(localStorage.getItem(REMIND_NODE_KEY)).toBeNull()
        if (clear.ok) {
            clear.release()
        }
    })
})

describe('the member rule and patches', () => {
    test('a patch keeps every member it does not name, arms and unknown members included', async () => {
        seed({ v: 1, arms: { a: { ...ARM, stamp: null } }, day: { d: 1 }, caps: { c: 2 }, future: { x: [1] }, remind: { notify: true } })

        const result = await updateNodeRemind(() => ({ patch: { set: { ledger: { a: { slot: 's' } } } }, result: 'ok' }))

        expect(result).toEqual({ ok: true, result: 'ok' })
        expect(stored()).toEqual({
            v: 1, arms: { a: { ...ARM, stamp: null } }, day: { d: 1 }, caps: { c: 2 }, future: { x: [1] }, remind: { notify: true },
            ledger: { a: { slot: 's' } },
        })
    })

    test('a patch naming `arms` or `v` is refused and writes nothing', async () => {
        seed({ v: 1, arms: {} })
        const before = localStorage.getItem(REMIND_NODE_KEY)

        expect(await updateNodeRemind(() => ({ patch: { set: { arms: { z: 1 } } }, result: 1 }))).toEqual({ ok: false, reason: 'failed' })
        expect(await updateNodeRemind(() => ({ patch: { remove: ['v'] }, result: 1 }))).toEqual({ ok: false, reason: 'failed' })
        expect(localStorage.getItem(REMIND_NODE_KEY)).toBe(before)
    })

    test('a step that mutates its argument leaks nothing into the write', async () => {
        seed({ v: 1, arms: { a: { ...ARM, stamp: null } }, day: { d: 1 } })

        const result = await updateNodeRemind((state) => {
            const own = state as Record<string, unknown>
            own.arms = {}
            own.day = { d: 99 }
            own.extra = true
            return { patch: { set: { remind: { notify: false } } }, result: 1 }
        })

        expect(result).toEqual({ ok: true, result: 1 })
        expect(stored()).toEqual({ v: 1, arms: { a: { ...ARM, stamp: null } }, day: { d: 1 }, remind: { notify: false } })
    })

    test('a patch of null and a step that throws write nothing', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => { })

        expect(await updateNodeRemind(() => ({ patch: null, result: 5 }))).toEqual({ ok: true, result: 5 })
        expect(await updateNodeRemind(() => { throw new Error('boom') })).toEqual({ ok: false, reason: 'failed' })
        expect(localStorage.getItem(REMIND_NODE_KEY)).toBeNull()
    })

    test('an absent store gives the step an empty v1 and the write creates it', async () => {
        const seen = vi.fn()

        await updateNodeRemind((state) => { seen({ ...state }); return { patch: { set: { remind: { notify: false } } }, result: 1 } })

        expect(seen).toHaveBeenCalledWith({ v: 1 })
        expect(stored()).toEqual({ v: 1, remind: { notify: false } })
    })

    test('a ledger that is not an object, and a malformed `notify`, refuse the claim and leave the bytes', async () => {
        for (const bytes of [JSON.stringify({ v: 1, ledger: [] }), JSON.stringify({ v: 1, remind: { notify: 'yes' } }), JSON.stringify({ v: 1, remind: [] })]) {
            seed(bytes)
            const decide = vi.fn(() => ({ record: null, result: 1 }))

            expect(await claimNodeDeliver(decide)).toEqual({ ok: false, reason: 'unreadable' })
            expect(decide).not.toHaveBeenCalled()
            expect(localStorage.getItem(REMIND_NODE_KEY)).toBe(bytes)
            const read = await readNodeRemind()
            expect(read.mode === 'loaded' && (read.ledger.kind === 'unreadable' || read.notify.kind === 'unreadable')).toBe(true)
        }
    })
})

describe('the deliver claim', () => {
    const RECORD = { slot: '2030-01-01T09:00', slotAt: 5, rev: 1, state: 'notified', at: 6 } as const

    test('it hands the callback the counted arms, the ledger and the switch, and writes the record it answers, keeping the rest', async () => {
        seed({ v: 1, arms: { a: { ...ARM, stamp: null }, old: { ...ARM, stamp: 'other' } }, remind: { notify: false }, future: { y: 1 } })
        const seen = vi.fn()

        const result = await claimNodeDeliver((view) => {
            seen([...view.arms.keys()], view.notify, Object.keys(view.ledger))
            return { record: { id: 'a', record: RECORD }, result: 'posted' }
        })

        expect(result).toEqual({ ok: true, result: 'posted' })
        expect(seen).toHaveBeenCalledWith(['a'], false, [])
        expect(stored()).toEqual({
            v: 1, arms: { a: { ...ARM, stamp: null }, old: { ...ARM, stamp: 'other' } }, remind: { notify: false }, future: { y: 1 },
            ledger: { a: { slot: '2030-01-01T09:00', slotAt: 5, state: 'notified', at: 6, rev: 1 } },
        })
    })

    test('two tabs at one due: the second finds the first record and posts nothing', async () => {
        seed({ v: 1, arms: { a: { ...ARM, stamp: null } } })
        const post = vi.fn()
        const tab = (id: string) => {
            installLocks(new FakeTabLockManagerView(core, id))
            return claimNodeDeliver((view) => {
                if (Object.hasOwn(view.ledger, 'a')) {
                    return { record: null, result: 'found' }
                }
                post()
                return { record: { id: 'a', record: RECORD }, result: 'posted' }
            })
        }

        const results = await Promise.all([tab('A'), tab('B')])

        expect(post).toHaveBeenCalledTimes(1)
        expect(results.map((r) => (r.ok === true ? r.result : r.reason)).sort()).toEqual(['found', 'posted'])
    })

    test('a record write that fails answers failed after the callback ran', async () => {
        const decide = vi.fn(() => ({ record: { id: 'a', record: RECORD }, result: 1 }))
        memory.failSet = new Error('quota')
        vi.spyOn(console, 'error').mockImplementation(() => { })

        expect(await claimNodeDeliver(decide)).toEqual({ ok: false, reason: 'failed' })
        expect(decide).toHaveBeenCalledTimes(1)
    })
})

describe('subscribeRemindStore', () => {
    test('another tab\'s change to the key, or a cleared storage, calls back; another key and an unsubscribed listener do not', () => {
        const onChange = vi.fn()
        const stop = subscribeRemindStore(onChange)

        window.dispatchEvent(new StorageEvent('storage', { key: REMIND_NODE_KEY }))
        window.dispatchEvent(new StorageEvent('storage', { key: null }))
        window.dispatchEvent(new StorageEvent('storage', { key: 'other' }))
        expect(onChange).toHaveBeenCalledTimes(2)

        stop()
        window.dispatchEvent(new StorageEvent('storage', { key: REMIND_NODE_KEY }))
        expect(onChange).toHaveBeenCalledTimes(2)
    })
})
