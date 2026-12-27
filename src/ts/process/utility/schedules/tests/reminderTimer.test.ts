// @vitest-environment happy-dom
/**
 * R-T11, R-T11b and the timer-facing rows of R-T10 on the Tauri page: the real timer over the real list writer, the real
 * state-file writer, fake timers and a stubbed `Notification`. The mutants "the timer runs where `canNotify()` is false", "the
 * start posts items due before this page life", "a late due in this life is recorded Missed", "a late post without the due
 * time", "the tag omits slot or rev", "no posted set", "deliver uses the arms read before the step", "deliver skips the item
 * identity re-check" and "switch off disarms" turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'

const realSetTimeout = globalThis.setTimeout

const rig = vi.hoisted(() => ({
    store: null as unknown,
    can: { ok: true } as { ok: true, denied?: boolean } | { ok: false, reason: 'host' | 'app' },
    zone: 'UTC',
    visible: true,
}))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return { AppStoreUnavailableError, getAppStore: async () => rig.store, getAppStoreKind: async () => 'tauri' }
})
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
const entry = vi.hoisted(() => ({ open: vi.fn(async () => true), leave: vi.fn(async () => {}) }))
vi.mock('src/lib/Utility/hybridEntry', () => ({ openHomeConversation: entry.open, openWaitingQuestions: entry.leave }))
vi.mock('src/lib/Utility/utilityGate', () => ({ utilityVisible: () => true }))
const host = vi.hoisted(() => ({ os: 'windows', invoke: vi.fn() }))
vi.mock('@tauri-apps/plugin-os', () => ({ type: () => host.os }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: host.invoke }))
vi.mock('../pageCanNotify', () => ({
    canNotify: () => rig.can,
    markNotificationThrew: () => { rig.can = { ok: false, reason: 'app' } },
}))

import type { Database } from 'src/ts/storage/database.svelte'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import { DBState } from '../../../../stores.svelte'
import { remindArmHash } from '../remindArm'
import { createRemind, editRemind, listRemind, setSwitch } from '../remindCommands'
import { setInTray } from '../../../../desktopShell/trayState.svelte'
import { defaultReminderTimerDeps, nextCheck, rescanReminders, startReminderTimer, stopReminderTimer, type ReminderTimerDeps } from '../reminderTimer'
import { requestRescan, resetRemindRuntimeForTests } from '../remindRuntime'
import { writeRemindArm } from '../remindStore'
import { makeArm } from '../scheduleArmHash'
import { readSchedules, type ScheduleView } from '../scheduleList'
import { createSchedule, updateSchedule } from '../scheduleStore'
import { SCHEDULE_STATE_KEY, clearScheduleArmsForRestore, resetScheduleStateForTests } from '../scheduleState'
import { remindRaw, utc } from './remindFixtures'

class FakeNotification {
    static permission: NotificationPermission = 'granted'
    static calls: { title: string, options: { body: string, tag: string } }[] = []
    static throws: Error | null = null
    static instances: FakeNotification[] = []
    onclick: (() => void) | null = null
    constructor(title: string, options: { body: string, tag: string }) {
        if (FakeNotification.throws !== null) {
            throw FakeNotification.throws
        }
        FakeNotification.calls.push({ title, options })
        FakeNotification.instances.push(this)
    }
}

let store: MemoryByteStore
const toast = vi.fn()
const enc = (text: string) => new TextEncoder().encode(text)
const dec = (bytes: Uint8Array | undefined) => (bytes === undefined ? undefined : new TextDecoder().decode(bytes))
const state = (): Record<string, unknown> => JSON.parse(dec(store.files.get(SCHEDULE_STATE_KEY)) ?? 'null') as Record<string, unknown>
const ledger = (): Record<string, Record<string, unknown>> => (state()?.ledger ?? {}) as Record<string, Record<string, unknown>>
const idle = () => new Promise<void>((resolve) => { realSetTimeout(resolve, 150) })
const posts = () => FakeNotification.calls

const deps = (extra: Partial<ReminderTimerDeps> = {}): Partial<ReminderTimerDeps> => ({
    zone: () => rig.zone, canNotify: () => rig.can, isVisible: () => rig.visible, toast, ...extra,
})

function viewOf(id: string): ScheduleView {
    const read = readSchedules((DBState.db as unknown as { utilitySchedules?: unknown }).utilitySchedules)
    const found = read.kind === 'list' ? read.items.find((view) => view.status !== 'unreadable' && view.envelope.id === id) : undefined
    if (found === undefined) {
        throw new Error(`no entry ${id}`)
    }
    return found
}

async function seed(id: string, date: string, h: number, m: number, armed = true, zone = 'UTC'): Promise<ScheduleView> {
    expect(createSchedule(remindRaw(id, date, h, m, { zone, made: Date.now() - 1000 }))).toEqual({ ok: true })
    const view = viewOf(id)
    if (armed) {
        expect((await writeRemindArm(id, makeArm((await remindArmHash(view.raw)) as string, Date.now()))).ok).toBe(true)
    }
    return view
}

const rev = (id: string) => (viewOf(id).raw as JsonObject).updatedAt as number
const at = (iso: string) => vi.setSystemTime(utc(iso))

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.setSystemTime(utc('2026-12-19T08:00:00Z'))
    store = createMemoryByteStore()
    rig.store = store
    rig.can = { ok: true }
    rig.zone = 'UTC'
    rig.visible = true
    FakeNotification.permission = 'granted'
    FakeNotification.calls = []
    FakeNotification.throws = null
    FakeNotification.instances = []
    entry.open.mockClear()
    entry.leave.mockClear()
    host.os = 'windows'
    host.invoke.mockReset().mockResolvedValue({ off: false, visible: true })
    vi.stubGlobal('Notification', FakeNotification)
    toast.mockClear()
    DBState.db = {} as unknown as Database
    resetScheduleStateForTests()
    resetRemindRuntimeForTests()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    stopReminderTimer()
    vi.unstubAllGlobals()
    vi.useRealTimers()
    vi.restoreAllMocks()
    resetScheduleStateForTests()
})

describe('nextCheck', () => {
    test('waits for the nearest future instant, never more than 60 seconds and never less than 1 ms', () => {
        expect(nextCheck(1000, [31_000, 200_000])).toBe(30_000)
        expect(nextCheck(1000, [500_000])).toBe(60_000)
        expect(nextCheck(1000, [])).toBe(60_000)
        expect(nextCheck(1000, [1001])).toBe(1)
        expect(nextCheck(1000, [900, 1000])).toBe(60_000)
    })
})

describe('where this page cannot notify', () => {
    test('no timer runs, nothing is posted, toasted or written, even with an item due', async () => {
        rig.can = { ok: false, reason: 'app' }
        await seed('a', '2026-12-19', 9, 0)
        await seed('old', '2026-12-19', 7, 0)
        store.writes.length = 0

        startReminderTimer(deps())
        await idle()
        at('2026-12-19T09:30:00Z')
        await vi.advanceTimersByTimeAsync(10 * 60_000)
        await idle()

        expect(vi.getTimerCount()).toBe(0)
        expect(posts()).toEqual([])
        expect(toast).not.toHaveBeenCalled()
        expect(store.writes).toEqual([])
    })

    test('the same items read Listed only', async () => {
        rig.can = { ok: false, reason: 'app' }
        await seed('a', '2026-12-19', 9, 0)

        expect((await listRemind({ canNotify: () => rig.can, zone: () => 'UTC' })).entries[0].derived).toMatchObject({ kind: 'listed', reason: 'app' })
    })
})

describe('the due time', () => {
    test('one post at the due time, tagged with id, slot and rev, and recorded notified with the same slot and rev', async () => {
        await seed('a', '2026-12-19', 9, 0)
        at('2026-12-19T08:59:00Z')
        startReminderTimer(deps())
        await idle()
        expect(posts()).toEqual([])
        expect(vi.getTimerCount()).toBe(1)

        await vi.advanceTimersByTimeAsync(60_000)
        await idle()

        expect(posts()).toEqual([{ title: 'Reminder', options: { body: 'text a', tag: `rem:a:2026-12-19T09:00:${rev('a')}` } }])
        expect(ledger().a).toMatchObject({ state: 'notified', slot: '2026-12-19T09:00', rev: rev('a') })
        expect(toast).not.toHaveBeenCalled()
        const listing = await listRemind(deps())
        expect(listing.entries[0].derived.kind).toBe('notified')
    })

    test('70 seconds late posts without the due time; 30 minutes late in the same page life carries it', async () => {
        await seed('a', '2026-12-19', 9, 0)
        await seed('b', '2026-12-19', 9, 0)
        at('2026-12-19T08:59:00Z')
        startReminderTimer(deps())
        await idle()

        at('2026-12-19T09:01:10Z')
        await rescanReminders()
        const slightlyLate = posts().map((call) => call.options.body)
        expect(slightlyLate).toEqual(['text a', 'text b'])

        FakeNotification.calls = []
        await seed('c', '2026-12-19', 9, 0)
        at('2026-12-19T09:30:00Z')
        await rescanReminders()
        expect(posts().map((call) => call.options.body)).toEqual(['text c\n(due 09:00)'])
    })

    test('a time that passed before this page life is recorded Missed (the app was closed) with one toast for all, and never posted', async () => {
        await seed('x1', '2026-12-19', 7, 0)
        await seed('x2', '2026-12-19', 7, 10)
        await seed('x3', '2026-12-19', 7, 20)

        startReminderTimer(deps())
        await idle()

        expect(posts()).toEqual([])
        expect(toast).toHaveBeenCalledTimes(1)
        expect(toast.mock.calls[0][0]).toContain('3 reminders')
        expect(Object.values(ledger()).map((entry) => `${entry.state}:${entry.reason}`)).toEqual(Array(3).fill('missed:the app wasn\'t open'))
        await rescanReminders()
        expect(toast).toHaveBeenCalledTimes(1)
    })

    test('a time that falls due in this page life is posted, never recorded Missed, and shows Upcoming until then', async () => {
        await seed('a', '2026-12-19', 8, 30)
        startReminderTimer(deps())
        await idle()
        at('2026-12-19T08:45:00Z')
        const before = await listRemind(deps())
        expect(before.entries[0].derived.kind).toBe('upcoming')

        await rescanReminders()

        expect(posts()).toHaveLength(1)
        expect(ledger().a.state).toBe('notified')
    })

    test('items that are not armed never post', async () => {
        await seed('a', '2026-12-19', 9, 0, false)
        at('2026-12-19T08:59:00Z')
        startReminderTimer(deps())
        at('2026-12-19T09:10:00Z')
        await rescanReminders()

        expect(posts()).toEqual([])
        expect((await listRemind(deps())).entries[0].derived.kind).toBe('missed')
    })
})

describe('after a declined restore the clear stays silent', () => {
    test('nothing posts, no toast, the ledger is untouched, and the list reads Notified, Missed (not armed) and Needs confirmation', async () => {
        await seed('n', '2026-12-19', 8, 30)
        startReminderTimer(deps())
        await idle()
        at('2026-12-19T08:31:00Z')
        await rescanReminders()
        expect(ledger().n.state).toBe('notified')
        stopReminderTimer()
        FakeNotification.calls = []
        await seed('old', '2026-12-19', 8, 40)
        await seed('later', '2026-12-19', 12, 0)

        const clear = await clearScheduleArmsForRestore()
        expect(clear.ok).toBe(true)
        if (clear.ok) {
            clear.release()
        }
        const before = dec(store.files.get(SCHEDULE_STATE_KEY))
        at('2026-12-19T09:00:00Z')
        startReminderTimer(deps())
        await idle()
        await rescanReminders()

        expect(posts()).toEqual([])
        expect(toast).not.toHaveBeenCalled()
        expect(dec(store.files.get(SCHEDULE_STATE_KEY))).toBe(before)
        const kinds = new Map((await listRemind(deps())).entries.flatMap((entry) => (
            entry.view.status === 'unreadable' ? [] : [[entry.view.envelope.id, entry.derived] as const]
        )))
        expect(kinds.get('n')).toMatchObject({ kind: 'notified' })
        expect(kinds.get('old')).toMatchObject({ kind: 'missed', cause: 'not-armed' })
        expect(kinds.get('later')).toMatchObject({ kind: 'needs-confirmation' })
    })
})

describe('delivery rules', () => {
    test('two triggers at once make one post', async () => {
        await seed('a', '2026-12-19', 9, 0)
        at('2026-12-19T08:59:00Z')
        startReminderTimer(deps())
        await idle()
        at('2026-12-19T09:00:10Z')

        requestRescan()
        await Promise.all([rescanReminders(), rescanReminders()])
        document.dispatchEvent(new Event('visibilitychange'))
        await idle()

        expect(posts()).toHaveLength(1)
    })

    test('a visibility change scans at once, without the timer', async () => {
        await seed('a', '2026-12-19', 9, 0)
        at('2026-12-19T08:00:00Z')
        startReminderTimer(deps())
        await idle()
        at('2026-12-19T09:00:30Z')

        document.dispatchEvent(new Event('visibilitychange'))
        await idle()

        expect(posts()).toHaveLength(1)
    })

    test('a record write that fails leaves one post this page life: the key is not posted again and the item shows Notified', async () => {
        await seed('a', '2026-12-19', 9, 0)
        at('2026-12-19T08:59:00Z')
        startReminderTimer(deps())
        await idle()
        at('2026-12-19T09:00:05Z')
        store.failWrite = (key) => (key === SCHEDULE_STATE_KEY ? new Error('disk full') : null)

        await rescanReminders()
        expect(posts()).toHaveLength(1)
        expect(ledger().a).toBeUndefined()

        store.failWrite = null
        await rescanReminders()
        await rescanReminders()
        expect(posts()).toHaveLength(1)
        expect((await listRemind(deps())).entries[0].derived.kind).toBe('notified')
    })

    test('the switch off records "reminders off" and posts nothing; turning it on posts later items', async () => {
        await seed('a', '2026-12-19', 9, 0)
        await seed('b', '2026-12-19', 10, 0)
        await setSwitch(false)
        at('2026-12-19T08:59:00Z')
        startReminderTimer(deps())
        await idle()

        at('2026-12-19T09:00:05Z')
        await rescanReminders()
        expect(posts()).toEqual([])
        expect(ledger().a).toMatchObject({ state: 'missed', reason: 'reminders off' })
        const armsAfter = (state().arms ?? {}) as Record<string, unknown>
        expect(Object.keys(armsAfter).sort()).toEqual(['a', 'b'])

        await setSwitch(true)
        at('2026-12-19T10:00:05Z')
        await rescanReminders()
        expect(posts().map((call) => call.options.body)).toEqual(['text b'])
        await rescanReminders()
        expect(posts()).toHaveLength(1)
    })

    test('without permission a hidden page records missed and a visible page toasts and records notified', async () => {
        FakeNotification.permission = 'default'
        await seed('a', '2026-12-19', 9, 0)
        await seed('b', '2026-12-19', 10, 0)
        at('2026-12-19T08:59:00Z')
        rig.visible = false
        startReminderTimer(deps())
        await idle()

        at('2026-12-19T09:00:05Z')
        await rescanReminders()
        expect(ledger().a).toMatchObject({ state: 'missed', reason: 'notifications off' })
        expect(toast).not.toHaveBeenCalled()

        rig.visible = true
        at('2026-12-19T10:00:05Z')
        await rescanReminders()
        expect(posts()).toEqual([])
        expect(toast).toHaveBeenCalledWith('text b')
        expect(ledger().b.state).toBe('notified')
    })

    test('a denied permission behaves the same: hidden records missed, visible toasts', async () => {
        FakeNotification.permission = 'denied'
        rig.can = { ok: true, denied: true }
        await seed('a', '2026-12-19', 9, 0)
        at('2026-12-19T08:59:00Z')
        startReminderTimer(deps())
        await idle()
        at('2026-12-19T09:00:05Z')

        await rescanReminders()

        expect(posts()).toEqual([])
        expect(toast).toHaveBeenCalledTimes(1)
        expect(ledger().a.state).toBe('notified')
    })

    test('a constructor that throws records "can\'t show", stops the timer and is never retried', async () => {
        await seed('a', '2026-12-19', 9, 0)
        await seed('b', '2026-12-19', 9, 1)
        at('2026-12-19T08:59:00Z')
        startReminderTimer(deps())
        await idle()
        FakeNotification.throws = new Error('refused')

        at('2026-12-19T09:00:05Z')
        await rescanReminders()

        expect(ledger().a).toMatchObject({ state: 'missed', reason: 'this browser can\'t show notifications' })
        expect(rig.can).toEqual({ ok: false, reason: 'app' })
        expect(vi.getTimerCount()).toBe(0)
        FakeNotification.throws = null
        at('2026-12-19T09:05:00Z')
        await rescanReminders()
        expect(posts()).toEqual([])
    })

    test('an edited Notified item posts again at its new slot; a missed one there is recorded Missed', async () => {
        await seed('a', '2026-12-19', 9, 0)
        at('2026-12-19T08:59:00Z')
        startReminderTimer(deps())
        await idle()
        at('2026-12-19T09:00:05Z')
        await rescanReminders()
        expect(posts()).toHaveLength(1)
        const firstRev = rev('a')

        expect((await editRemind(viewOf('a'), { text: 'moved', date: '2026-12-19', h: 11, m: 0 }, { zone: () => 'UTC' })).ok).toBe(true)
        expect((await listRemind(deps())).entries[0].derived.kind).toBe('upcoming')
        at('2026-12-19T11:00:05Z')
        await rescanReminders()

        expect(posts().map((call) => call.options.tag)).toEqual([
            `rem:a:2026-12-19T09:00:${firstRev}`,
            `rem:a:2026-12-19T11:00:${rev('a')}`,
        ])
        expect(ledger().a).toMatchObject({ state: 'notified', slot: '2026-12-19T11:00', rev: rev('a') })

        await setSwitch(false)
        expect((await editRemind(viewOf('a'), { text: 'again', date: '2026-12-19', h: 12, m: 0 }, { zone: () => 'UTC' })).ok).toBe(true)
        at('2026-12-19T12:00:05Z')
        await rescanReminders()
        expect(posts()).toHaveLength(2)
        expect(ledger().a).toMatchObject({ state: 'missed', reason: 'reminders off', slot: '2026-12-19T12:00' })
    })

    test('a restore clear that lands between the scan and the delivery posts nothing: the arm is read again in the step', async () => {
        await seed('a', '2026-12-19', 9, 0)
        at('2026-12-19T08:59:00Z')
        startReminderTimer(deps())
        await idle()
        at('2026-12-19T09:00:05Z')
        let reads = 0
        store.failRead = (key) => {
            if (key === SCHEDULE_STATE_KEY) {
                reads += 1
                if (reads === 2) {
                    store.files.set(SCHEDULE_STATE_KEY, enc(JSON.stringify({ ...state(), arms: {} })))
                }
            }
            return null
        }

        await rescanReminders()

        expect(reads).toBe(2)
        expect(posts()).toEqual([])
        expect(ledger().a).toBeUndefined()
    })

    test('an item edited between the scan and the delivery posts nothing: the stored object is checked in the step', async () => {
        const view = await seed('a', '2026-12-19', 9, 0)
        at('2026-12-19T08:59:00Z')
        startReminderTimer(deps())
        await idle()
        at('2026-12-19T09:00:05Z')
        let reads = 0
        store.failRead = (key) => {
            if (key === SCHEDULE_STATE_KEY) {
                reads += 1
                if (reads === 2) {
                    expect(updateSchedule(view, (copy) => { copy.text = 'edited elsewhere' }, Date.now())).toEqual({ ok: true })
                }
            }
            return null
        }

        await rescanReminders()

        expect(reads).toBe(2)
        expect(posts()).toEqual([])
    })

    test('the zone is read again at every check: a zone change makes the item due at its new instant', async () => {
        rig.zone = 'Etc/GMT+1'
        await seed('a', '2026-12-19', 9, 0)
        at('2026-12-19T08:30:00Z')
        startReminderTimer(deps())
        await idle()
        rig.zone = 'UTC'
        at('2026-12-19T09:00:30Z')

        await vi.advanceTimersByTimeAsync(60_000)
        await idle()

        expect(posts()).toHaveLength(1)
    })
})

describe('a click on a reminder notice', () => {
    test('focuses the window and opens the reminder\'s conversation, then what lies over it is left', async () => {
        const focus = vi.spyOn(window, 'focus').mockImplementation(() => {})
        await seed('a', '2026-12-19', 9, 0)
        at('2026-12-19T08:59:00Z')
        startReminderTimer(deps())
        await idle()
        at('2026-12-19T09:00:05Z')
        await rescanReminders()
        expect(FakeNotification.instances).toHaveLength(1)

        FakeNotification.instances[0].onclick?.()

        expect(focus).toHaveBeenCalledTimes(1)
        // The modules of the open load in real time, which the fake clock does not measure.
        for (let round = 0; round < 40 && entry.leave.mock.calls.length === 0; round++) {
            await idle()
        }
        expect(entry.leave).toHaveBeenCalledTimes(1)
        expect(entry.open).toHaveBeenCalledTimes(1)
        expect(entry.open).toHaveBeenCalledWith('conv-1')
    })
})

describe('notifications turned off in the host', () => {
    const scanTwice = async (host: { off: boolean, visible: boolean }, pageVisible: boolean): Promise<void> => {
        rig.visible = pageVisible
        await seed('a', '2026-12-19', 9, 0)
        at('2026-12-19T08:59:00Z')
        startReminderTimer(deps({ hostNotices: async () => host }))
        await idle()
        at('2026-12-19T09:00:05Z')
        await rescanReminders()
        at('2026-12-19T09:05:00Z')
        await rescanReminders()
    }

    test('a hidden page posts and toasts nothing and records the miss', async () => {
        await scanTwice({ off: true, visible: false }, false)

        expect(posts()).toHaveLength(0)
        expect(toast).not.toHaveBeenCalled()
        expect(ledger().a).toMatchObject({ state: 'missed', reason: 'notifications off' })
    })

    test('a visible window toasts once, records notified and marks the reminder posted', async () => {
        await scanTwice({ off: true, visible: true }, true)

        expect(posts()).toHaveLength(0)
        expect(toast).toHaveBeenCalledTimes(1)
        expect(toast).toHaveBeenCalledWith('text a')
        expect(ledger().a).toMatchObject({ state: 'notified' })
    })

    test('a page that reads visible while the window does not records the miss', async () => {
        await scanTwice({ off: true, visible: false }, true)

        expect(posts()).toHaveLength(0)
        expect(toast).not.toHaveBeenCalled()
        expect(ledger().a).toMatchObject({ state: 'missed', reason: 'notifications off' })
    })

    test('notifications on: the post goes out as before, whatever the window shows', async () => {
        await scanTwice({ off: false, visible: false }, false)

        expect(posts()).toHaveLength(1)
        expect(ledger().a).toMatchObject({ state: 'notified' })
    })

    test('notifications on without permission: a window the host calls hidden records the miss', async () => {
        FakeNotification.permission = 'default'
        await scanTwice({ off: false, visible: false }, true)

        expect(toast).not.toHaveBeenCalled()
        expect(ledger().a).toMatchObject({ state: 'missed', reason: 'notifications off' })
    })

    test('the host is asked once per scan with something due, and not at all with nothing due and nothing untold', async () => {
        const asked = vi.fn(async () => ({ off: false, visible: true }))
        await seed('a', '2026-12-19', 9, 0)
        await seed('b', '2026-12-19', 9, 0)
        at('2026-12-19T08:59:00Z')
        startReminderTimer(deps({ hostNotices: asked }))
        await idle()
        expect(asked).not.toHaveBeenCalled()

        at('2026-12-19T09:00:05Z')
        await rescanReminders()
        await rescanReminders()

        expect(posts()).toHaveLength(2)
        expect(asked).toHaveBeenCalledTimes(1)
    })
})

describe('the default visibility in the tray', () => {
    test('a due reminder with notifications off and no answer from the host is missed, with no toast', async () => {
        const { isVisible } = defaultReminderTimerDeps()
        await seed('a', '2026-12-19', 9, 0)
        at('2026-12-19T08:59:00Z')
        setInTray(true)
        try {
            startReminderTimer(deps({ isVisible, hostNotices: async () => null }))
            await idle()
            FakeNotification.permission = 'default'
            at('2026-12-19T09:00:05Z')
            await rescanReminders()
        } finally {
            setInTray(false)
        }

        expect(toast).not.toHaveBeenCalled()
        expect(ledger().a).toMatchObject({ state: 'missed' })
    })
})

describe('the toast for reminders missed while the app was closed waits for a window that can be seen', () => {
    const told = () => toast.mock.calls.map((call) => call[0] as string)
    const windowState = (visible: boolean) => {
        const answer = { off: false, visible }
        return { answer, asked: vi.fn(async () => ({ ...answer })) }
    }

    test('a hidden window records the miss at once and toasts the full number once, at the first scan that finds it visible', async () => {
        const { answer, asked } = windowState(false)
        rig.visible = false
        await seed('x1', '2026-12-19', 7, 0)

        startReminderTimer(deps({ hostNotices: asked }))
        await idle()
        expect(ledger().x1).toMatchObject({ state: 'missed', reason: 'the app wasn\'t open' })
        expect(toast).not.toHaveBeenCalled()

        await vi.advanceTimersByTimeAsync(60_000)
        await idle()
        expect(asked).toHaveBeenCalledTimes(2)
        expect(toast).not.toHaveBeenCalled()

        answer.visible = true
        await vi.advanceTimersByTimeAsync(60_000)
        await idle()
        expect(told()).toEqual(['1 reminder was missed while the app was closed'])
        const askedUntilTold = asked.mock.calls.length

        await vi.advanceTimersByTimeAsync(5 * 60_000)
        await idle()
        expect(toast).toHaveBeenCalledTimes(1)
        expect(asked).toHaveBeenCalledTimes(askedUntilTold)
    })

    test('two missed reminders make one toast that names 2', async () => {
        const { answer, asked } = windowState(false)
        await seed('x1', '2026-12-19', 7, 0)
        await seed('x2', '2026-12-19', 7, 10)
        startReminderTimer(deps({ hostNotices: asked }))
        await idle()

        answer.visible = true
        await rescanReminders()
        await rescanReminders()

        expect(told()).toEqual(['2 reminders were missed while the app was closed'])
    })

    test('a miss found while the number waits adds to it: still one toast', async () => {
        const { answer, asked } = windowState(false)
        await seed('x1', '2026-12-19', 7, 0)
        await seed('x2', '2026-12-19', 7, 10)
        startReminderTimer(deps({ hostNotices: asked }))
        await idle()
        await seed('x3', '2026-12-19', 7, 20)
        await rescanReminders()
        expect(ledger().x3).toMatchObject({ state: 'missed' })
        expect(toast).not.toHaveBeenCalled()

        answer.visible = true
        await rescanReminders()

        expect(told()).toEqual(['3 reminders were missed while the app was closed'])
    })

    test('a host with no answer toasts in the first scan, also on a hidden page, once', async () => {
        rig.visible = false
        await seed('x1', '2026-12-19', 7, 0)

        startReminderTimer(deps({ hostNotices: async () => null }))
        await idle()
        expect(told()).toEqual(['1 reminder was missed while the app was closed'])

        await rescanReminders()
        expect(toast).toHaveBeenCalledTimes(1)
    })

    test('one scan with both a miss to tell and a due reminder asks the host once', async () => {
        const { asked } = windowState(true)
        await seed('x1', '2026-12-19', 7, 0)
        await seed('a', '2026-12-19', 9, 0)
        at('2026-12-19T09:00:05Z')

        startReminderTimer(deps({ hostNotices: asked }), utc('2026-12-19T08:00:00Z'))
        await idle()

        expect(posts()).toHaveLength(1)
        expect(told()).toEqual(['1 reminder was missed while the app was closed'])
        expect(asked).toHaveBeenCalledTimes(1)
    })
})

describe('the question to the Windows app', () => {
    const ask = () => defaultReminderTimerDeps().hostNotices()

    test('is not asked off Windows', async () => {
        host.os = 'linux'

        await expect(ask()).resolves.toBeNull()
        expect(host.invoke).not.toHaveBeenCalled()
    })

    test('is the command win_notice_state on Windows', async () => {
        host.invoke.mockResolvedValue({ off: true, visible: false })

        await expect(ask()).resolves.toEqual({ off: true, visible: false })
        expect(host.invoke).toHaveBeenCalledWith('win_notice_state')
    })

    test.each([
        ['nothing', undefined],
        ['null', null],
        ['a string', 'off'],
        ['a missing member', { off: true }],
        ['a member of the wrong type', { off: 'yes', visible: true }],
    ])('reads an answer of %s as no answer', async (_name, answer) => {
        host.invoke.mockResolvedValue(answer)

        await expect(ask()).resolves.toBeNull()
    })

    test('reads a failed call as no answer, and the reminder is then posted', async () => {
        host.invoke.mockRejectedValue(new Error('no command'))
        await expect(ask()).resolves.toBeNull()
        await seed('a', '2026-12-19', 9, 0)
        at('2026-12-19T08:59:00Z')
        startReminderTimer(deps())
        await idle()

        at('2026-12-19T09:00:05Z')
        await rescanReminders()

        expect(posts()).toHaveLength(1)
        expect(ledger().a).toMatchObject({ state: 'notified' })
    })
})

describe('a long reminder', () => {
    test('is cut at 500 code points before the due time is added', async () => {
        const text = 'a' + '\u{1F600}'.repeat(3999)
        expect(createSchedule(remindRaw('a', '2026-12-19', 9, 0, { made: Date.now() - 1000, text }))).toEqual({ ok: true })
        const view = viewOf('a')
        expect((await writeRemindArm('a', makeArm((await remindArmHash(view.raw)) as string, Date.now()))).ok).toBe(true)
        at('2026-12-19T08:59:00Z')
        startReminderTimer(deps())
        await idle()

        at('2026-12-19T09:30:00Z')
        await rescanReminders()

        expect(posts().map((call) => call.options.body)).toEqual(['a' + '\u{1F600}'.repeat(499) + '\n(due 09:00)'])
    })
})

describe('time zones and clock changes', () => {
    test('made in New York at 09:00 and shown in Tokyo, it posts at 09:00 Tokyo and keeps the creation zone', async () => {
        rig.zone = 'Asia/Tokyo'
        at('2026-12-18T20:00:00Z')
        const made = await createRemind(
            { conversationId: 'conv-1', text: 'call', date: '2026-12-19', h: 9, m: 0 },
            { zone: () => 'America/New_York', now: () => Date.now(), newId: () => 'z', askPermission: async () => 'granted', canNotify: () => rig.can },
        )
        expect(made.ok).toBe(true)
        expect((viewOf('z').raw as JsonObject).zone).toBe('America/New_York')
        startReminderTimer(deps())
        await idle()

        at('2026-12-18T23:59:00Z')
        await rescanReminders()
        expect(posts()).toEqual([])
        at('2026-12-19T00:00:00Z')
        await rescanReminders()
        expect(posts()).toHaveLength(1)
    })

    test('delivered at 09:00 in Seoul, then moved west to Bangkok before Bangkok 09:00: no second post', async () => {
        rig.zone = 'Asia/Seoul'
        at('2026-12-18T23:00:00Z')
        await seed('a', '2026-12-19', 9, 0)
        startReminderTimer(deps())
        await idle()
        at('2026-12-19T00:00:10Z')
        await rescanReminders()
        expect(posts()).toHaveLength(1)

        rig.zone = 'Asia/Bangkok'
        at('2026-12-19T02:01:00Z')
        await rescanReminders()
        await rescanReminders()

        expect(posts()).toHaveLength(1)
    })

    test('a wall time in a clock gap fires at the first instant after it', async () => {
        rig.zone = 'America/New_York'
        at('2026-03-08T06:50:00Z')
        await seed('a', '2026-03-08', 2, 30)
        startReminderTimer(deps())
        await idle()

        at('2026-03-08T06:59:59Z')
        await rescanReminders()
        expect(posts()).toEqual([])
        at('2026-03-08T07:00:00Z')
        await rescanReminders()
        expect(posts()).toHaveLength(1)
    })

    test('a wall time that happens twice fires at its first instance and not again at the second', async () => {
        rig.zone = 'America/New_York'
        at('2026-11-01T05:00:00Z')
        await seed('a', '2026-11-01', 1, 30)
        startReminderTimer(deps())
        await idle()

        at('2026-11-01T05:29:59Z')
        await rescanReminders()
        expect(posts()).toEqual([])
        at('2026-11-01T05:30:00Z')
        await rescanReminders()
        at('2026-11-01T06:30:00Z')
        await rescanReminders()

        expect(posts()).toHaveLength(1)
    })
})
