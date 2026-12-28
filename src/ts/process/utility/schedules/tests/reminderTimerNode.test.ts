// @vitest-environment happy-dom
/**
 * R-T11d, the deliver rows: several tabs of one browser over one `localStorage`, one shared Web Locks core and a stubbed
 * `Notification`. Each tab is its own module graph (its own list copy, posted set, seal and timer), loaded through
 * `vi.resetModules()`. The mutants "the Node deliver posts before or outside the in-lock check", "the Node deliver ignores the
 * seal", "no re-derive on the `storage` event", "deliver skips on a matched `missed: the app wasn't open`", "deliver upgrades a
 * matched `missed: reminders off`" and "the timer runs where `canNotify()` is false" turn these red.
 */
import { createRequire } from 'node:module'
import * as nodeFs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
vi.mock('src/ts/alert', () => ({ alertToast: () => { }, alertPausedCall: async () => 'later' }))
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

type Answer = { status: number, body: Record<string, unknown> }
type Server = { list(): Answer, write(body: unknown): Answer, tick(): void }
type Push = { add(body: unknown, keyHash: string): Answer, publicKey(): Answer, reminderDevices(): unknown, hasStore(): boolean }

const requireCjs = createRequire(import.meta.url)
const SERVER_DIR = '../../../../../../server/node'
const { createPush } = requireCjs(`${SERVER_DIR}/push.cjs`) as { createPush(options: Record<string, unknown>): Push }
const { createPushReminders } = requireCjs(`${SERVER_DIR}/pushReminders.cjs`) as {
    createPushReminders(options: Record<string, unknown>): Server
}
const { createBrowser } = requireCjs('../../../../storage/tests/nodePushFake.cjs') as { createBrowser(): { p256dh: string, authText: string } }
const KEY = 'a'.repeat(64)

type Notice = { tag: string, data: { open: string } }

/**
 * A Node page over the server's real push and reminder modules. The mutants "the scan ignores a sent reminder", "a failed read
 * counts as no entry", "the post goes under another tag or past the worker", "the page posts over a newer version or a delete",
 * "a changed or deleted entry becomes unknown when a read fails" and "only the scan has the read limit" turn these red.
 */
describe('a Node page whose server sends reminders', () => {
    let dir: string
    let push: Push
    let server: Server
    let serverNow: number
    let outcome: 'accepted' | 'off'
    let sending: boolean
    let net: 'ok' | 'down' | 'hang'
    let shown: Notice[]
    let refuses: boolean

    const registration = {
        showNotification: async (title: string, options: { tag: string, data: Notice['data'] }) => {
            if (refuses) {
                throw new Error('refused')
            }
            shown = [...shown.filter((each) => each.tag !== options.tag), { tag: options.tag, data: options.data }]
        },
        getNotifications: async () => shown,
    }

    const routeFetch = async (_path: string, init: RequestInit): Promise<Response> => {
        if (net === 'down') {
            throw new TypeError('offline')
        }
        if (net === 'hang' && init.method === 'GET') {
            return await new Promise<Response>(() => { })
        }
        const answer = init.method === 'GET' ? server.list() : server.write(JSON.parse(String(init.body)))
        return { status: answer.status, text: async () => JSON.stringify(answer.body) } as unknown as Response
    }

    async function page(name = 'A', can: { value: Can } = { value: { ok: true } }) {
        const tab = await loadTab(name, can)
        const transport = await import('../nodeRunnerTransport')
        transport.setNodeRunnerTransportForTests({ fetch: routeFetch, authHeader: async () => 'auth' })
        const remote = await import('../remindServer')
        const sync = await import('../remindServerSync')
        return { ...tab, remote, sync }
    }
    type Page = Awaited<ReturnType<typeof page>>

    const entries = (): Record<string, { state: string, rev: number }> => Object.fromEntries(
        (server.list().body.items as { id: string, state: string, rev: number }[]).map((item) => [item.id, item]))

    /** What another page of this server stored for the item `id` of `tab`. */
    async function serverHas(tab: Page, id: string, more: { rev?: number, text?: string } = {}): Promise<void> {
        const raw = tab.viewOf(id).raw
        const put = tab.sync.remindPutOf(raw as JsonObject, await tab.arm.remindArmHash(raw), 'UTC')!
        expect(server.write({ epoch: '', base: null, put: [{ ...put, ...more, ...(more.text === undefined ? {} : { hash: 'f'.repeat(64) }) }] }).status).toBe(200)
    }

    async function serverSends(answer: 'accepted' | 'off', at: number): Promise<void> {
        serverNow = at
        sending = true
        outcome = answer
        server.tick()
        await idle()
        sending = false
    }

    function addDevice(): void {
        const browser = createBrowser()
        expect(push.add({
            key: push.publicKey().body.publicKey, endpoint: 'https://push.test/send/1', p256dh: browser.p256dh, auth: browser.authText,
            name: 'phone', texts: { waiting: 'w', blocked: 'b' }, reminders: true,
        }, KEY).status).toBe(200)
    }

    beforeEach(() => {
        dir = nodeFs.mkdtempSync(join(tmpdir(), 'risu-remind-timer-'))
        serverNow = utc('2026-12-19T08:00:00Z')
        outcome = 'accepted'
        sending = false
        net = 'ok'
        shown = []
        refuses = false
        push = createPush({
            fs: nodeFs, saveDir: dir, requestChecked: async () => { throw new Error('no network') },
            isKnownKey: (hash: string) => hash === KEY, log: () => { }, wallNow: () => serverNow,
            timers: { setTimeout: () => ({ unref() { } }) },
        })
        server = createPushReminders({
            fs: nodeFs, saveDir: dir,
            push: { reminderDevices: () => push.reminderDevices(), hasStore: () => push.hasStore(), remind: async () => outcome },
            lease: { ensure: () => undefined, isHolder: () => sending }, log: () => { },
            wallNow: () => serverNow, timers: { setTimeout: () => 1, clearTimeout: () => { } },
        })
        vi.stubGlobal('__NODE__', true)
        Object.defineProperty(navigator, 'serviceWorker', { value: { getRegistration: async () => registration }, configurable: true })
    })

    afterEach(() => {
        Reflect.deleteProperty(navigator, 'serviceWorker')
        nodeFs.rmSync(dir, { recursive: true, force: true })
    })

    /** A page with the armed item `x`, due 09:00, opened after the due time. */
    async function openedLate(): Promise<Page> {
        const tab = await page()
        await addItem(tab, 'x', 9, 0, true)
        at('2026-12-19T09:30:00Z')
        return tab
    }

    async function start(tab: Page, lifeStart?: string): Promise<void> {
        tab.timer.startReminderTimer(tab.deps(), lifeStart === undefined ? undefined : utc(lifeStart))
        await idle()
    }

    test('a page opened after the due time records Notified for a reminder the server sent', async () => {
        const tab = await openedLate()
        await serverHas(tab, 'x')
        await serverSends('accepted', utc('2026-12-19T09:00:05Z'))

        await start(tab)

        expect(ledger().x).toMatchObject({ state: 'notified' })
        expect(toast).not.toHaveBeenCalled()
        tab.timer.stopReminderTimer()
    })

    test.each(['waiting', 'no answer'] as const)('a page opened after the due time records nothing: %s', async (kind) => {
        const tab = await openedLate()
        if (kind === 'waiting') {
            await serverHas(tab, 'x')
        } else {
            net = 'down'
        }

        await start(tab)
        await tab.timer.rescanReminders()

        expect(ledger().x).toBeUndefined()
        expect(toast).not.toHaveBeenCalled()
        tab.timer.stopReminderTimer()
    })

    test('a miss the server recorded is recorded here', async () => {
        const tab = await openedLate()
        await serverHas(tab, 'x')
        await serverSends('off', utc('2026-12-19T09:00:05Z'))

        await start(tab)

        expect(ledger().x).toMatchObject({ state: 'missed' })
        tab.timer.stopReminderTimer()
    })

    test('with push on here the page posts through the worker under the tag of the push, which then replaces it', async () => {
        const tab = await page()
        await addItem(tab, 'x', 9, 0, true)
        memory.setItem('risu-push', JSON.stringify({ v: 1, id: 'd', key: 'k' }))
        await serverHas(tab, 'x')
        at('2026-12-19T09:00:05Z')

        await start(tab, '2026-12-19T08:59:00Z')

        const tag = `rem:x:2026-12-19T09:00:${(tab.viewOf('x').raw as JsonObject).updatedAt as number}`
        await vi.waitFor(() => { expect(shown).toHaveLength(1) })
        expect(shown[0]).toMatchObject({ tag, data: { open: 'remind:conv-1' } })
        expect(posts()).toEqual([])
        await registration.showNotification('Reminder', { tag, data: { open: 'remind:conv-1' } })
        expect(shown).toHaveLength(1)
        tab.timer.stopReminderTimer()
    })

    test('where the registration refuses, the page posts as it does without push', async () => {
        refuses = true
        const tab = await page()
        await addItem(tab, 'x', 9, 0, true)
        memory.setItem('risu-push', JSON.stringify({ v: 1, id: 'd', key: 'k' }))
        at('2026-12-19T09:00:05Z')

        await start(tab, '2026-12-19T08:59:00Z')

        await vi.waitFor(() => { expect(posts()).toHaveLength(1) })
        tab.timer.stopReminderTimer()
    })

    test('a read that hangs delays no post, list or card by more than 5 seconds', async () => {
        net = 'hang'
        const tab = await page()
        const cards = await import('../remindCardCommands')
        await addItem(tab, 'x', 9, 0, true)
        at('2026-12-19T09:00:05Z')
        tab.timer.startReminderTimer(tab.deps(), utc('2026-12-19T08:59:00Z'))
        let listed = false
        let carded = false
        void tab.commands.listRemind(tab.deps()).then(() => { listed = true })
        void cards.readCardView({ n: 1, reminderId: 'x', date: '2026-12-19', h: 9, m: 0, zone: 'UTC', text: 'text x', state: 'confirmed' } as never, tab.deps())
            .then(() => { carded = true })
        await idle()
        expect(posts()).toEqual([])

        await vi.advanceTimersByTimeAsync(5000)
        await idle()

        expect(posts()).toHaveLength(1)
        expect([listed, carded]).toEqual([true, true])
        tab.timer.stopReminderTimer()
    })

    test.each(['a newer version', 'a delete', 'a newer version, then a failed read', 'a delete, then a failed read'] as const)(
        'an old tab posts nothing over %s', async (kind) => {
            const tab = await page()
            await addItem(tab, 'x', 9, 0, true)
            await serverHas(tab, 'x', kind.startsWith('a newer') ? { rev: utc('2026-12-19T00:00:00Z'), text: 'other' } : {})
            if (kind.startsWith('a delete')) {
                expect(server.write({ epoch: '', base: null, gone: ['x'] }).status).toBe(200)
            }
            at('2026-12-19T08:59:00Z')
            if (kind.endsWith('failed read')) {
                await tab.commands.listRemind(tab.deps())
                net = 'down'
            }
            at('2026-12-19T09:00:05Z')

            await start(tab, '2026-12-19T08:59:00Z')

            expect(posts()).toEqual([])
            expect(ledger().x).toBeUndefined()
            tab.timer.stopReminderTimer()
        })

    test('the switch off here records nothing for a reminder the server waits for, and Notified once it was sent', async () => {
        const tab = await page()
        await addItem(tab, 'x', 9, 0, true)
        expect((await tab.commands.setSwitch(false)).ok).toBe(true)
        await serverHas(tab, 'x')
        at('2026-12-19T09:00:05Z')
        await start(tab, '2026-12-19T08:59:00Z')
        expect(ledger().x).toBeUndefined()

        await serverSends('accepted', utc('2026-12-19T09:00:05Z'))
        at('2026-12-19T09:00:30Z')
        await tab.timer.rescanReminders()

        expect(ledger().x).toMatchObject({ state: 'notified' })
        expect(posts()).toEqual([])
        tab.timer.stopReminderTimer()
    })

    test('the switch off here records no miss while the server\'s list cannot be read', async () => {
        const tab = await page()
        await addItem(tab, 'x', 9, 0, true)
        expect((await tab.commands.setSwitch(false)).ok).toBe(true)
        net = 'down'
        at('2026-12-19T09:00:05Z')

        await start(tab, '2026-12-19T08:59:00Z')

        expect(ledger().x).toBeUndefined()
        expect(posts()).toEqual([])
        tab.timer.stopReminderTimer()
    })

    test('a reminder the server waits for is posted as usual by a page open at the due time', async () => {
        const tab = await page()
        await addItem(tab, 'x', 9, 0, true)
        await serverHas(tab, 'x')
        at('2026-12-19T09:00:05Z')

        await start(tab, '2026-12-19T08:59:00Z')

        expect(posts()).toHaveLength(1)
        expect(ledger().x).toMatchObject({ state: 'notified' })
        tab.timer.stopReminderTimer()
    })

    test('the start and each showing of the page send what this browser confirmed', async () => {
        addDevice()
        // The pass reads the machine's zone, so the items are a day ahead in any zone.
        at('2026-12-17T08:00:00Z')
        const tab = await page()
        await addItem(tab, 'x', 9, 0, true)
        memory.setItem('risu-push', JSON.stringify({ v: 1, id: 'd', key: 'k' }))

        await tab.timer.startReminders(tab.deps())
        await vi.waitFor(() => { expect(entries().x).toMatchObject({ state: 'waiting' }) })

        await addItem(tab, 'y', 10, 0, true)
        document.dispatchEvent(new Event('visibilitychange'))
        await vi.waitFor(() => { expect(entries().y).toMatchObject({ state: 'waiting' }) })
        tab.timer.stopReminderTimer()
    })
})
