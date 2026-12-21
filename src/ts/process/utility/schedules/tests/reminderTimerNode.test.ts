// @vitest-environment happy-dom
/**
 * R-T11d, the deliver rows: several tabs of one browser over one `localStorage`, one shared Web Locks core and a stubbed
 * `Notification`. Each tab is its own module graph (its own list copy, posted set, seal and timer), loaded through
 * `vi.resetModules()`. The mutants "the Node deliver posts before or outside the in-lock check", "the Node deliver ignores the
 * seal", "no re-derive on the `storage` event", "deliver skips on a matched `missed: the app wasn't open`", "deliver upgrades a
 * matched `missed: reminders off`" and "the timer runs where `canNotify()` is false" turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createMemoryByteStore } from '../../../files/tests/memoryByteStore'
import { FakeLockManagerCore, FakeTabLockManagerView } from '../../../../storage/tests/fakeWebLocks'

const realSetTimeout = globalThis.setTimeout

const rig = vi.hoisted(() => ({ store: null as unknown }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return { AppStoreUnavailableError, getAppStore: async () => rig.store, getAppStoreKind: async () => 'node' }
})
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../pageCanNotify', () => ({ canNotify: () => ({ ok: true }), markNotificationThrew: () => { } }))

import type { Database } from 'src/ts/storage/database.svelte'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import { REMIND_NODE_KEY } from '../remindArmsLocal'
import { readSchedules, type ScheduleView } from '../scheduleList'
import { FakeStorage, ledgerFor, remindRaw, utc } from './remindFixtures'

class FakeNotification {
    static permission: NotificationPermission = 'granted'
    static calls: { title: string, options: { body: string, tag: string } }[] = []
    constructor(title: string, options: { body: string, tag: string }) {
        FakeNotification.calls.push({ title, options })
    }
}

type Can = { ok: true } | { ok: false, reason: 'host' }
type Tab = Awaited<ReturnType<typeof loadTab>>

let memory: FakeStorage
let core: FakeLockManagerCore
const toast = vi.fn()
const idle = () => new Promise<void>((resolve) => { realSetTimeout(resolve, 25) })
const posts = () => FakeNotification.calls
const at = (iso: string) => vi.setSystemTime(utc(iso))
const stored = (): Record<string, unknown> => JSON.parse(memory.getItem(REMIND_NODE_KEY) ?? 'null') as Record<string, unknown>
const ledger = (): Record<string, Record<string, unknown>> => (stored()?.ledger ?? {}) as Record<string, Record<string, unknown>>

/** A Node page whose server has no schedule state: the Node backend answers `unsupported` and a Node restore clear has nothing to clear. */
const NO_SCHEDULE_SERVER = { fetch: async () => new Response('{}', { status: 200 }), authHeader: async () => 'auth', sleep: async () => { } }

async function loadTab(name: string, can: { value: Can } = { value: { ok: true } }) {
    vi.resetModules()
    // A fresh factory per tab: each tab holds its own list copy, as each browser tab holds its own page state.
    vi.doMock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
    const timer = await import('../reminderTimer')
    const commands = await import('../remindCommands')
    const store = await import('../remindStore')
    const sched = await import('../scheduleStore')
    const state = await import('../scheduleState')
    const arm = await import('../remindArm')
    const armHash = await import('../scheduleArmHash')
    const save = await import('src/ts/storage/store2/saveActive')
    const stores = await import('src/ts/stores.svelte')
    save.activateStore2Save({ session: { kind: 'node', committer: {} }, lineage: { base: { line: 'l', stamp: null, seq: 1 } } } as never)
    stores.DBState.db = {} as unknown as Database
    state.resetScheduleStateForTests()
    // A fresh module set per tab: the Node backend's capability answer is this tab's own.
    const nodeBackend = await import('../scheduleStateNode')
    nodeBackend.setNodeScheduleTransportForTests(NO_SCHEDULE_SERVER)
    return {
        name, can, timer, commands, store, sched, state, arm, armHash, save, db: stores.DBState,
        deps: () => ({ canNotify: () => can.value, zone: () => 'UTC', isVisible: () => true, toast }),
        viewOf(id: string): ScheduleView {
            const read = readSchedules((stores.DBState.db as unknown as { utilitySchedules?: unknown }).utilitySchedules)
            const found = read.kind === 'list' ? read.items.find((view) => view.status !== 'unreadable' && view.envelope.id === id) : undefined
            if (found === undefined) {
                throw new Error(`no entry ${id}`)
            }
            return found
        },
    }
}

async function addItem(tab: Tab, id: string, h: number, m: number, armed: boolean): Promise<void> {
    expect(tab.sched.createSchedule(remindRaw(id, '2026-12-19', h, m))).toEqual({ ok: true })
    if (armed) {
        const raw = tab.viewOf(id).raw
        const hash = (await tab.arm.remindArmHash(raw)) as string
        expect((await tab.store.writeRemindArm(id, tab.armHash.makeArm(hash, utc('2026-12-18T00:00:00Z')))).ok).toBe(true)
    }
}

beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.setSystemTime(utc('2026-12-19T08:00:00Z'))
    memory = new FakeStorage()
    Object.defineProperty(globalThis, 'localStorage', { value: memory, configurable: true, writable: true })
    core = new FakeLockManagerCore()
    Object.defineProperty(globalThis.navigator, 'locks', { value: new FakeTabLockManagerView(core, 'A'), configurable: true, writable: true })
    rig.store = createMemoryByteStore()
    FakeNotification.permission = 'granted'
    FakeNotification.calls = []
    vi.stubGlobal('Notification', FakeNotification)
    toast.mockClear()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
    vi.restoreAllMocks()
    Object.defineProperty(globalThis.navigator, 'locks', { value: undefined, configurable: true, writable: true })
})

describe('two tabs of one browser', () => {
    test('two able tabs at the due time: one post and one record', async () => {
        const a = await loadTab('A')
        const b = await loadTab('B')
        await addItem(a, 'x', 9, 0, true)
        await addItem(b, 'x', 9, 0, false)
        at('2026-12-19T08:59:00Z')
        a.timer.startReminderTimer(a.deps())
        b.timer.startReminderTimer(b.deps())
        await idle()
        const writesBefore = memory.sets.length

        at('2026-12-19T09:00:05Z')
        await Promise.all([a.timer.rescanReminders(), b.timer.rescanReminders()])
        await idle()

        expect(posts()).toHaveLength(1)
        expect(ledger().x).toMatchObject({ state: 'notified', slot: '2026-12-19T09:00' })
        expect(memory.sets.length - writesBefore).toBe(1)
        a.timer.stopReminderTimer()
        b.timer.stopReminderTimer()
    })

    test('a tab that cannot notify posts and records nothing and runs no timer, while the able tab posts', async () => {
        const can = { value: { ok: false, reason: 'host' } as Can }
        const a = await loadTab('A')
        const b = await loadTab('B', can)
        await addItem(a, 'x', 9, 0, true)
        await addItem(b, 'x', 9, 0, false)
        at('2026-12-19T08:59:00Z')
        b.timer.startReminderTimer(b.deps())
        await idle()
        expect(vi.getTimerCount()).toBe(0)
        at('2026-12-19T09:00:05Z')
        await b.timer.rescanReminders()
        expect(posts()).toEqual([])
        expect(ledger().x).toBeUndefined()

        a.timer.startReminderTimer(a.deps(), utc('2026-12-19T08:59:00Z'))
        await idle()

        expect(posts()).toHaveLength(1)
        a.timer.stopReminderTimer()
        b.timer.stopReminderTimer()
    })

    test('a tab whose list copy predates another tab\'s Edit posts nothing, and one that never saw the item posts nothing', async () => {
        const a = await loadTab('A')
        const stale = await loadTab('B')
        const late = await loadTab('C')
        await addItem(a, 'x', 9, 0, true)
        await addItem(stale, 'x', 9, 0, false)
        at('2026-12-19T08:30:00Z')
        stale.timer.startReminderTimer(stale.deps())
        late.timer.startReminderTimer(late.deps())
        expect((await a.commands.editRemind(a.viewOf('x'), { text: 'moved', date: '2026-12-19', h: 10, m: 0 }, { zone: () => 'UTC' })).ok).toBe(true)

        at('2026-12-19T09:00:05Z')
        await Promise.all([stale.timer.rescanReminders(), late.timer.rescanReminders()])
        at('2026-12-19T10:00:05Z')
        await Promise.all([stale.timer.rescanReminders(), late.timer.rescanReminders()])

        expect(posts()).toEqual([])
        expect(ledger().x).toBeUndefined()
        a.timer.startReminderTimer(a.deps(), utc('2026-12-19T08:30:00Z'))
        await idle()
        expect(posts()).toHaveLength(1)
        expect(posts()[0].options.body).toBe('moved')
        stale.timer.stopReminderTimer()
        late.timer.stopReminderTimer()
        a.timer.stopReminderTimer()
    })

    test('another tab\'s stale write drops this tab\'s arm: on the `storage` event it shows Needs confirmation and posts nothing', async () => {
        const a = await loadTab('A')
        await addItem(a, 'x', 9, 0, true)
        at('2026-12-19T08:30:00Z')
        a.timer.startReminderTimer(a.deps())
        await idle()
        expect((await a.commands.listRemind(a.deps())).entries[0].derived.kind).toBe('upcoming')

        memory.setItem(REMIND_NODE_KEY, JSON.stringify({ ...stored(), arms: {} }))
        globalThis.dispatchEvent(Object.assign(new Event('storage'), { key: REMIND_NODE_KEY }))
        await idle()
        expect((await a.commands.listRemind(a.deps())).entries[0].derived.kind).toBe('needs-confirmation')

        at('2026-12-19T09:00:05Z')
        await a.timer.rescanReminders()
        expect(posts()).toEqual([])
        a.timer.stopReminderTimer()
    })

    test('after a declined restore: nothing posts, no toast, the stored ledger is untouched, and the list reads Notified, Missed (not armed) and Needs confirmation', async () => {
        const a = await loadTab('A')
        await addItem(a, 'n', 8, 30, true)
        at('2026-12-19T08:00:00Z')
        a.timer.startReminderTimer(a.deps())
        await idle()
        at('2026-12-19T08:31:00Z')
        await a.timer.rescanReminders()
        expect(ledger().n.state).toBe('notified')
        a.timer.stopReminderTimer()
        FakeNotification.calls = []
        await addItem(a, 'old', 8, 40, true)
        await addItem(a, 'later', 12, 0, true)

        const { disarmSchedulesForRestore } = await import('../scheduleRestoreClear')
        const clear = await disarmSchedulesForRestore()
        expect(clear.ok).toBe(true)
        if (clear.ok) {
            clear.release()
        }
        const before = memory.getItem(REMIND_NODE_KEY)
        at('2026-12-19T09:00:00Z')
        a.timer.startReminderTimer(a.deps())
        await idle()
        await a.timer.rescanReminders()

        expect(posts()).toEqual([])
        expect(toast).not.toHaveBeenCalled()
        expect(memory.getItem(REMIND_NODE_KEY)).toBe(before)
        const kinds = new Map((await a.commands.listRemind(a.deps())).entries.flatMap((entry) => (
            entry.view.status === 'unreadable' ? [] : [[entry.view.envelope.id, entry.derived] as const]
        )))
        expect(kinds.get('n')).toMatchObject({ kind: 'notified' })
        expect(kinds.get('old')).toMatchObject({ kind: 'missed', cause: 'not-armed' })
        expect(kinds.get('later')).toMatchObject({ kind: 'needs-confirmation' })
        a.timer.stopReminderTimer()
    })

    test('a `storage` event scans at once: an item that fell due while the timer slept is posted', async () => {
        const a = await loadTab('A')
        await addItem(a, 'x', 9, 0, true)
        at('2026-12-19T08:30:00Z')
        a.timer.startReminderTimer(a.deps())
        await idle()
        at('2026-12-19T09:00:30Z')

        globalThis.dispatchEvent(Object.assign(new Event('storage'), { key: REMIND_NODE_KEY }))
        await idle()

        expect(posts()).toHaveLength(1)
        a.timer.stopReminderTimer()
    })

    test('a tab opened after the due time records Missed, then the older tab posts and the record becomes Notified', async () => {
        const older = await loadTab('A')
        const newer = await loadTab('B')
        await addItem(older, 'x', 9, 0, true)
        await addItem(newer, 'x', 9, 0, false)
        at('2026-12-19T08:59:00Z')
        older.timer.startReminderTimer(older.deps())
        await idle()
        at('2026-12-19T09:00:30Z')

        newer.timer.startReminderTimer(newer.deps())
        await idle()
        expect(ledger().x).toMatchObject({ state: 'missed', reason: 'the app wasn\'t open' })
        expect(posts()).toEqual([])
        expect(toast).toHaveBeenCalledTimes(1)

        await older.timer.rescanReminders()
        await newer.timer.rescanReminders()

        expect(posts()).toHaveLength(1)
        expect(ledger().x).toMatchObject({ state: 'notified', slot: '2026-12-19T09:00' })
        older.timer.stopReminderTimer()
        newer.timer.stopReminderTimer()
    })

    test('a matched `missed: reminders off` is not upgraded by a tab that can post', async () => {
        const a = await loadTab('A')
        await addItem(a, 'x', 9, 0, true)
        const raw = a.viewOf('x').raw as JsonObject
        expect((await a.store.updateRemindState(() => ({
            patch: { set: { ledger: { x: ledgerFor(raw, 'missed', utc('2026-12-19T09:00:01Z'), 'reminders off') } } }, result: null,
        }))).ok).toBe(true)
        const before = memory.getItem(REMIND_NODE_KEY)
        at('2026-12-19T08:59:00Z')
        a.timer.startReminderTimer(a.deps())
        at('2026-12-19T09:05:00Z')

        await a.timer.rescanReminders()

        expect(posts()).toEqual([])
        expect(memory.getItem(REMIND_NODE_KEY)).toBe(before)
        a.timer.stopReminderTimer()
    })

    test('a sealed page posts and records nothing, and its arm and switch writes are refused; after the release it posts', async () => {
        const a = await loadTab('A')
        await addItem(a, 'x', 9, 0, true)
        at('2026-12-19T08:59:00Z')
        a.timer.startReminderTimer(a.deps())
        await idle()
        const cleared = await a.state.clearScheduleArmsForRestore()
        expect(cleared.ok).toBe(true)
        const before = memory.getItem(REMIND_NODE_KEY)
        at('2026-12-19T09:00:05Z')

        await a.timer.rescanReminders()

        expect(posts()).toEqual([])
        expect(memory.getItem(REMIND_NODE_KEY)).toBe(before)
        expect(await a.store.writeRemindArm('x', null)).toEqual({ ok: false, reason: 'sealed' })
        expect(await a.commands.setSwitch(false)).toMatchObject({ ok: false, reason: 'store-refused', storeReason: 'sealed' })
        expect(memory.getItem(REMIND_NODE_KEY)).toBe(before)

        if (cleared.ok) {
            cleared.release()
        }
        await a.timer.rescanReminders()
        expect(posts()).toHaveLength(1)
        a.timer.stopReminderTimer()
    })

    test('an unreadable Node store posts nothing and is kept byte for byte', async () => {
        const a = await loadTab('A')
        await addItem(a, 'x', 9, 0, true)
        memory.setItem(REMIND_NODE_KEY, '{nope')
        at('2026-12-19T08:59:00Z')
        a.timer.startReminderTimer(a.deps())
        at('2026-12-19T09:00:05Z')

        await a.timer.rescanReminders()

        expect(posts()).toEqual([])
        expect(memory.getItem(REMIND_NODE_KEY)).toBe('{nope')
        a.timer.stopReminderTimer()
    })
})
