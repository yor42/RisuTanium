// @vitest-environment happy-dom
/**
 * The Android page's sync rounds with the reminder host: the real rounds, list writer, state-file writer, hash, restore clear and
 * list commands over the host channel fake, fake timers and a memory byte store. FAKE: the host behind the channel (its replies
 * have the encoder's shapes), the launch-settled promise, the restore and busy signals. A passing test says nothing about the
 * Kotlin side.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'
import { createHostChannelFake, type HostChannelFake } from 'src/ts/android/hostChannelFake'

const realSetTimeout = globalThis.setTimeout

const rig = vi.hoisted(() => ({
    store: null as unknown,
    transport: 'android' as 'android' | 'desktop',
    restoring: false,
    busy: [] as string[],
    settled: Promise.resolve() as Promise<void>,
    hashGate: null as Promise<void> | null,
    requested: 0,
}))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return { AppStoreUnavailableError, getAppStore: async () => rig.store, getAppStoreKind: async () => 'tauri' }
})
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    transportKind: () => rig.transport,
}))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => rig.restoring }))
vi.mock('src/ts/process/memory/busyActions', () => ({ busyKinds: () => rig.busy }))
vi.mock('src/ts/android/launchTarget', () => ({ whenLaunchSettled: () => rig.settled }))
vi.mock('src/ts/gui/notificationPermission', () => ({
    readNotificationStatus: () => 'granted',
    requestNotifications: async () => { rig.requested += 1; return 'granted' },
}))
vi.mock('src/ts/assetHash', async (importOriginal) => {
    const original = await importOriginal<typeof import('src/ts/assetHash')>()
    return {
        ...original,
        sha256Hex: async (bytes: Uint8Array) => {
            await rig.hashGate
            return await original.sha256Hex(bytes)
        },
    }
})

import { language } from 'src/lang'
import {
    REMIND_HOST_TIMEOUT_MS, markRemindOwed, remindOwed, remindPhase, remindReply, resetRemindHostForTests,
} from 'src/ts/android/remindHost'
import { hostChannelPresent } from 'src/ts/android/hostBridge'
import type { Database } from 'src/ts/storage/database.svelte'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import { DBState } from '../../../../stores.svelte'
import { canNotify } from '../pageCanNotify'
import { remindArmHash } from '../remindArm'
import {
    createRemind, dismissAllMissed, dismissRemind, listRemind, type RemindListEntry,
} from '../remindCommands'
import { remindInstant, remindTag } from '../remindDue'
import { REMIND_MISSED_REASONS } from '../remindLedger'
import { readRemindFields } from '../remindRule'
import { requestRescan, resetRemindRuntimeForTests } from '../remindRuntime'
import { scanReminders, startReminders, stopReminderTimer } from '../reminderTimer'
import { runRemindRound, startRemindRounds, stopRemindRounds, type RemindRoundDeps } from '../reminderNative'
import { subscribeRemindChanges, writeRemindArm } from '../remindStore'
import { makeArm } from '../scheduleArmHash'
import { readSchedules, type ScheduleView } from '../scheduleList'
import { disarmSchedulesForRestore } from '../scheduleRestoreClear'
import { createSchedule, updateSchedule } from '../scheduleStore'
import { SCHEDULE_STATE_KEY, resetScheduleStateForTests } from '../scheduleState'
import { ledgerFor, remindRaw, utc } from './remindFixtures'

type SyncItem = { key: string, at: number, text: string, late: string, conversationId: string }
type Payload = { v: number, notify: boolean, title: string, items: SyncItem[] }
type Outcome = { key: string, state: 'notified' | 'missed', reason?: string, at: number, slotAt: number }
type Answer = Record<string, unknown> | 'hang' | 'auto'

/** The host behind the channel: it holds what a sync gives it that is still ahead, and keeps outcomes until they are acked. */
const host = {
    allowed: true,
    outcomes: [] as Outcome[],
    sync: 'auto' as Answer,
    ack: 'auto' as Answer,
    clear: 'auto' as Answer,
    runsClear: 'auto' as Answer,
    onAck: null as (() => void) | null,
    waiting: [] as { id: number, method: string, payload: Payload | null }[],
    log: [] as string[],
}

let fake: HostChannelFake
let store: MemoryByteStore
const toast = vi.fn()
const visibility = { shown: true }
const zone = { name: 'UTC', hook: null as (() => void) | null }
const NOW = utc('2026-12-19T08:00:00Z')

const enc = (text: string) => new TextEncoder().encode(text)
const dec = (bytes: Uint8Array | undefined) => (bytes === undefined ? undefined : new TextDecoder().decode(bytes))
const state = (): Record<string, unknown> => JSON.parse(dec(store.files.get(SCHEDULE_STATE_KEY)) ?? 'null') as Record<string, unknown>
const ledger = (): Record<string, Record<string, unknown>> => (state()?.ledger ?? {}) as Record<string, Record<string, unknown>>
const putState = (value: unknown) => store.files.set(SCHEDULE_STATE_KEY, enc(typeof value === 'string' ? value : JSON.stringify(value)))
const idle = () => new Promise<void>((resolve) => { realSetTimeout(resolve, 60) })

function deps(): RemindRoundDeps {
    return {
        now: () => Date.now(),
        zone: () => {
            zone.hook?.()
            return zone.name
        },
        toast,
        isVisible: () => visibility.shown,
    }
}

const syncs = (): Payload[] => fake.postedTo('remind', 'sync').map((message) => JSON.parse((message.args as string[])[0]) as Payload)
const acks = (): string[][] => fake.postedTo('remind', 'ack').map((message) => JSON.parse((message.args as string[])[0]) as string[])
const asks = () => fake.postedTo('remind', 'askPermission')
const lastSync = (): Payload => syncs()[syncs().length - 1]

function reply(id: number, method: string, body: Record<string, unknown>): void {
    queueMicrotask(() => fake.deliver(JSON.stringify({ id, method: `remind.${method}`, ...body })))
}

function syncAnswer(payload: Payload): Record<string, unknown> {
    const settled = new Set(host.outcomes.map((outcome) => outcome.key))
    return {
        ok: true,
        pending: payload.items.filter((item) => item.at > Date.now() && !settled.has(item.key)).map((item) => item.key),
        outcomes: host.outcomes,
        allowed: host.allowed,
    }
}

function installChannel(): void {
    fake = createHostChannelFake()
    fake.channel.postMessage.mockImplementation((raw: string) => {
        const message = JSON.parse(raw) as { bridge: string, method: string, args: string[], id?: number }
        if (message.bridge !== 'remind' && message.bridge !== 'sched') {
            return
        }
        host.log.push(`${message.bridge}.${message.method}`)
        const id = message.id
        if (id === undefined) {
            return
        }
        if (message.bridge === 'sched') {
            const answer = host.runsClear === 'auto' ? { ok: true } : host.runsClear
            if (answer !== 'hang') {
                queueMicrotask(() => fake.deliver(JSON.stringify({ id, method: `sched.${message.method}`, ...answer })))
            }
            return
        }
        const payload = message.method === 'sync' ? JSON.parse(message.args[0]) as Payload : null
        const scripted = message.method === 'sync' ? host.sync : message.method === 'ack' ? host.ack : host.clear
        if (message.method === 'ack') {
            host.onAck?.()
        }
        if (scripted === 'hang') {
            host.waiting.push({ id, method: message.method, payload })
            return
        }
        if (message.method === 'ack' && scripted === 'auto') {
            const keys = JSON.parse(message.args[0]) as string[]
            host.outcomes = host.outcomes.filter((outcome) => !keys.includes(outcome.key))
        }
        reply(id, message.method, scripted !== 'auto' ? scripted : payload !== null ? syncAnswer(payload) : { ok: true })
    })
    window.__risuTaniumHost = fake.channel
}

/** Answers every held request as the host would now. */
function releaseHeld(): void {
    for (const held of host.waiting.splice(0)) {
        reply(held.id, held.method, held.payload !== null ? syncAnswer(held.payload) : { ok: true })
    }
}

function viewOf(id: string): ScheduleView {
    const read = readSchedules((DBState.db as unknown as { utilitySchedules?: unknown }).utilitySchedules)
    const found = read.kind === 'list' ? read.items.find((view) => view.status !== 'unreadable' && view.envelope.id === id) : undefined
    if (found === undefined) {
        throw new Error(`no entry ${id}`)
    }
    return found
}

function tagOf(id: string): string {
    return remindTag(readRemindFields(viewOf(id).raw as JsonObject)!)
}

async function arm(id: string): Promise<void> {
    expect((await writeRemindArm(id, makeArm((await remindArmHash(viewOf(id).raw)) as string, Date.now()))).ok).toBe(true)
}

/** A reminder at `h:m` today (UTC); `armed` writes its arm through the real writer. */
async function seed(id: string, h: number, m: number, options: { armed?: boolean, text?: string, paused?: boolean, date?: string } = {}): Promise<void> {
    const raw = remindRaw(id, options.date ?? '2026-12-19', h, m, { made: NOW - 1000, ...(options.text === undefined ? {} : { text: options.text }) })
    if (options.paused === true) {
        raw.paused = true
    }
    expect(createSchedule(raw)).toEqual({ ok: true })
    if (options.armed !== false) {
        await arm(id)
    }
}

const inZone = () => ({ zone: () => zone.name })
const entries = async (): Promise<Map<string, RemindListEntry>> => {
    const listing = await listRemind(inZone())
    return new Map(listing.entries.map((entry) => [entry.fields!.id, entry]))
}
const derivedOf = async (id: string) => (await entries()).get(id)!.derived

const outcome = (id: string, over: Partial<Outcome> = {}): Outcome => (
    { key: tagOf(id), state: 'missed', reason: 'not-delivered', at: NOW, slotAt: NOW - 60_000, ...over }
)

async function start(): Promise<void> {
    await startRemindRounds(deps())
    await idle()
}

const advance = async (ms: number): Promise<void> => {
    await vi.advanceTimersByTimeAsync(ms)
    await idle()
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(NOW)
    store = createMemoryByteStore()
    rig.store = store
    rig.transport = 'android'
    rig.restoring = false
    rig.busy = []
    rig.settled = Promise.resolve()
    rig.hashGate = null
    rig.requested = 0
    Object.assign(host, { allowed: true, outcomes: [], sync: 'auto', ack: 'auto', clear: 'auto', runsClear: 'auto', onAck: null })
    host.waiting = []
    host.log = []
    visibility.shown = true
    zone.name = 'UTC'
    zone.hook = null
    toast.mockClear()
    DBState.db = {} as unknown as Database
    resetScheduleStateForTests()
    resetRemindRuntimeForTests()
    resetRemindHostForTests()
    installChannel()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    stopRemindRounds()
    stopReminderTimer()
    delete window.__risuTaniumHost
    vi.unstubAllGlobals()
    vi.useRealTimers()
    vi.restoreAllMocks()
    resetScheduleStateForTests()
})

describe('P1 the Android app never posts', () => {
    test('the launch sends a round, starts no page timer, makes no notification and records nothing as closed', async () => {
        const made = vi.fn()
        vi.stubGlobal('Notification', class { static permission = 'granted'; constructor() { made() } })
        await seed('past', 7, 0)

        await startReminders({ toast, zone: () => 'UTC' })
        await idle()
        await advance(5 * 60_000)

        expect(syncs().length).toBeGreaterThan(0)
        expect(made).not.toHaveBeenCalled()
        expect(ledger()).toEqual({})
        expect(await scanReminders({
            now: () => Date.now(), zone: () => 'UTC', canNotify: () => ({ ok: true }), toast, isVisible: () => true,
            permission: () => 'granted', post: made, labels: { title: 't', late: (text) => text, missedToast: () => 'm' },
            hostNotices: async () => null,
        })).toBeNull()
        expect(made).not.toHaveBeenCalled()
        expect(ledger()).toEqual({})
        expect(toast).not.toHaveBeenCalled()
    })
})

describe('P2 what a round sends', () => {
    test('armed, unpaused, unsettled reminders, past ones too, cut at 500 code points, with a late body naming date and time', async () => {
        const long = 'a'.repeat(499) + '\u{1F600}\u{1F600}'
        await seed('future', 9, 0, { text: long })
        await seed('past', 7, 0)
        await seed('unarmed', 9, 0, { armed: false })
        await seed('paused', 9, 0, { paused: true })
        await seed('done', 7, 30)
        putState({ ...state(), ledger: { done: ledgerFor(viewOf('done').raw as JsonObject, 'notified', NOW) } })

        await start()

        const payload = lastSync()
        expect(payload).toMatchObject({ v: 1, notify: true, title: language.reminders.notificationTitle })
        expect(payload.items.map((item) => item.key).sort()).toEqual([tagOf('future'), tagOf('past')].sort())
        const future = payload.items.find((item) => item.key === tagOf('future'))!
        expect(future).toEqual({
            key: tagOf('future'), at: utc('2026-12-19T09:00:00Z'), conversationId: 'conv-1',
            text: 'a'.repeat(499) + '\u{1F600}',
            late: language.reminders.notificationLate('a'.repeat(499) + '\u{1F600}', '2026-12-19 09:00'),
        })
    })

    test.each([
        ['alone', false],
        ['beside a sent item', true],
    ])('an armed paused reminder %s is not sent and does not read Upcoming', async (_name, other) => {
        await seed('later', 9, 0, { paused: true })
        await seed('earlier', 7, 0, { paused: true })
        if (other) {
            await seed('sent', 9, 0)
        }

        await start()

        expect(lastSync().items.map((item) => item.key)).toEqual(other ? [tagOf('sent')] : [])
        expect(await derivedOf('later')).toMatchObject({ kind: 'listed' })
        expect(await derivedOf('earlier')).toMatchObject({ kind: 'missed', reason: REMIND_MISSED_REASONS.notDelivered })
    })

    test('the switch travels with the list', async () => {
        await seed('a', 9, 0)
        putState({ ...state(), remind: { notify: false } })

        await start()

        expect(lastSync().notify).toBe(false)
    })
})

describe('P3 the record comes before the acknowledgement', () => {
    test('the outcome is in the ledger when the ack is posted, with one toast for a delivery missed', async () => {
        await seed('a', 7, 0)
        host.outcomes = [outcome('a')]
        let recordedAtAck: unknown = null
        host.onAck = () => { recordedAtAck = ledger().a }

        await start()

        expect(recordedAtAck).toMatchObject({ state: 'missed', reason: REMIND_MISSED_REASONS.notDelivered, slot: '2026-12-19T07:00' })
        expect(acks()).toEqual([[tagOf('a')]])
        expect(toast.mock.calls).toEqual([[language.reminders.missedNotDeliveredToast(1)]])
        expect(language.reminders.missedNotDeliveredToast(1)).toBe('1 reminder was missed')
        expect(language.reminders.missedNotDeliveredToast(3)).toBe('3 reminders were missed')
    })

    test('a failed write sends no ack; the next round records it once and toasts once, also when the ack then fails', async () => {
        await seed('a', 7, 0)
        host.outcomes = [outcome('a')]
        store.failWrite = (key) => (key === SCHEDULE_STATE_KEY ? new Error('disk full') : null)

        await start()

        expect(acks()).toEqual([])
        expect(toast).not.toHaveBeenCalled()
        expect(ledger()).toEqual({})

        store.failWrite = null
        host.ack = { ok: false, code: 'io' }
        await advance(60_000)
        expect(toast).toHaveBeenCalledTimes(1)
        expect(remindOwed()).toBe(false)
        store.writes.length = 0
        requestRescan()
        await idle()

        expect(acks()).toEqual([[tagOf('a')], [tagOf('a')]])
        expect(store.writes).toEqual([])
        expect(toast).toHaveBeenCalledTimes(1)
    })
})

describe('P4 a zone change and a delivery', () => {
    test('the same key goes with the new instant at the next tick, and a delivered reminder is not sent again', async () => {
        await seed('a', 9, 0)
        await seed('b', 12, 0)
        await start()
        const first = lastSync().items.find((item) => item.key === tagOf('a'))!

        zone.name = 'Asia/Seoul'
        await advance(60_000)

        const moved = lastSync().items.find((item) => item.key === tagOf('a'))!
        expect(moved.at).toBe(utc('2026-12-19T00:00:00Z'))
        expect(moved.at).not.toBe(first.at)

        host.outcomes = [outcome('a', { state: 'notified', reason: undefined })]
        requestRescan()
        await idle()
        requestRescan()
        await idle()
        expect(lastSync().items.map((item) => item.key)).toEqual([tagOf('b')])
        expect(ledger().a).toMatchObject({ state: 'notified' })
    })

    test('visibility starts a round, and a tick with nothing owed, moved or due does not', async () => {
        await seed('a', 9, 0)
        await start()
        const count = syncs().length

        await advance(60_000)
        expect(syncs()).toHaveLength(count)

        visibility.shown = false
        document.dispatchEvent(new Event('visibilitychange'))
        await idle()
        expect(syncs()).toHaveLength(count)
        visibility.shown = true
        document.dispatchEvent(new Event('visibilitychange'))
        await idle()
        expect(syncs()).toHaveLength(count + 1)
        window.__risuTaniumRemindChanged?.()
        await idle()
        expect(syncs()).toHaveLength(count + 2)
    })

    test('a tick runs a round when a reminder the host holds has come due', async () => {
        await seed('a', 8, 1)
        await start()
        const count = syncs().length

        await advance(60_000)

        expect(syncs()).toHaveLength(count + 1)
    })

    test('a hidden page runs no tick round even when one is owed', async () => {
        await seed('a', 9, 0)
        await start()
        const count = syncs().length
        markRemindOwed()
        visibility.shown = false

        await advance(60_000)

        expect(syncs()).toHaveLength(count)
    })
})

describe('P5 the round table', () => {
    async function goodThenEmpty(): Promise<void> {
        await seed('a', 9, 0)
        await start()
        expect(remindPhase()).toBe('ok')
    }

    async function expectFailedRound(): Promise<void> {
        expect(remindPhase()).toBe('failed')
        expect(remindReply()?.pending.has(tagOf('a'))).toBe(true)
        expect(remindOwed()).toBe(true)
        expect(canNotify()).toEqual({ ok: false, reason: 'app' })
        expect((await derivedOf('a')).kind).toBe('listed')
    }

    async function expectRecovery(): Promise<void> {
        host.sync = 'auto'
        zone.hook = null
        await advance(60_000)
        expect(remindPhase()).toBe('ok')
        expect(remindOwed()).toBe(false)
        expect((await derivedOf('a')).kind).toBe('upcoming')
    }

    test.each(['malformed', 'newer', 'io', 'alarm', 'busy'])('a refusal (%s) is a failed round, and the next tick restores Upcoming', async (code) => {
        await goodThenEmpty()
        host.sync = { ok: false, code }
        requestRescan()
        await idle()

        await expectFailedRound()
        await expectRecovery()
    })

    test('a reply that never comes times out as a failed round', async () => {
        await goodThenEmpty()
        host.sync = 'hang'
        requestRescan()
        await idle()
        expect(remindPhase()).toBe('ok')

        await advance(REMIND_HOST_TIMEOUT_MS)

        await expectFailedRound()
        host.waiting = []
        await expectRecovery()
    })

    test('a lost channel is a failed round', async () => {
        await goodThenEmpty()
        host.sync = 'hang'
        requestRescan()
        await idle()

        installChannel()
        hostChannelPresent()
        await idle()

        await expectFailedRound()
        await expectRecovery()
    })

    test('a send that throws is a failed round', async () => {
        await goodThenEmpty()
        const send = fake.channel.postMessage.getMockImplementation()!
        fake.channel.postMessage.mockImplementationOnce(() => { throw new Error('gone') })
        requestRescan()
        await idle()

        await expectFailedRound()
        fake.channel.postMessage.mockImplementation(send)
        await expectRecovery()
    })

    test('a round that throws is a failed round', async () => {
        await goodThenEmpty()
        zone.hook = () => { throw new Error('zone') }
        requestRescan()
        await idle()

        zone.hook = null
        await expectFailedRound()
        await expectRecovery()
    })

    test('a list that is not a list, a state that could not be read and a held seal send nothing and keep the last round', async () => {
        await goodThenEmpty()
        const count = syncs().length
        const list = DBState.db.utilitySchedules
        const kept = remindReply()

        DBState.db.utilitySchedules = 'broken' as unknown as Database['utilitySchedules']
        requestRescan()
        await idle()
        expect([syncs().length, remindPhase(), remindReply() === kept, remindOwed()]).toEqual([count, 'ok', true, true])
        DBState.db.utilitySchedules = list

        store.failRead = (key) => (key === SCHEDULE_STATE_KEY ? new Error('busy disk') : null)
        requestRescan()
        await idle()
        expect([syncs().length, remindPhase(), remindReply() === kept, remindOwed()]).toEqual([count, 'ok', true, true])
        store.failRead = null

        const release = await disarmSchedulesForRestore()
        requestRescan()
        await idle()
        expect([syncs().length, remindPhase(), remindOwed()]).toEqual([count, 'ok', true])
        if (release.ok) {
            release.release()
        }
    })

    test('a ledger write that fails replaces the view and stays owed; a failed ack does not', async () => {
        await goodThenEmpty()
        host.outcomes = [outcome('a')]
        store.failWrite = (key) => (key === SCHEDULE_STATE_KEY ? new Error('disk full') : null)
        requestRescan()
        await idle()
        expect([remindPhase(), remindReply()?.outcomes.has(tagOf('a')), remindOwed()]).toEqual(['ok', true, true])

        store.failWrite = null
        host.ack = { ok: false, code: 'io' }
        requestRescan()
        await idle()
        expect([remindPhase(), remindOwed()]).toEqual(['ok', false])
    })

    test('a mark set while a round runs survives its good end, and the next tick runs it', async () => {
        await goodThenEmpty()
        host.sync = 'hang'
        requestRescan()
        await idle()
        markRemindOwed()
        releaseHeld()
        await idle()
        expect([remindPhase(), remindOwed()]).toEqual(['ok', true])
        const count = syncs().length
        host.sync = 'auto'

        await advance(60_000)

        expect(syncs()).toHaveLength(count + 1)
    })

    test('a trigger during a round runs it once more', async () => {
        await goodThenEmpty()
        const count = syncs().length
        host.sync = 'hang'
        requestRescan()
        await idle()
        requestRescan()
        requestRescan()
        host.sync = 'auto'
        releaseHeld()
        await idle()

        expect(syncs()).toHaveLength(count + 2)
    })

    test('without the message channel nothing is sent or owed, and the list only lists', async () => {
        delete window.__risuTaniumHost
        await seed('a', 9, 0)
        await seed('b', 7, 0)
        markRemindOwed()

        await start()

        expect([remindPhase(), remindOwed()]).toEqual(['none', false])
        expect(canNotify()).toEqual({ ok: false, reason: 'app' })
        expect((await derivedOf('a')).kind).toBe('listed')
        expect(await derivedOf('b')).toMatchObject({ kind: 'missed', cause: 'cannot-notify' })
    })
})

describe('P7 only the current version of a reminder is recorded', () => {
    test('a run item, an edited and a deleted reminder write nothing and are acked; other rows keep their bytes', async () => {
        await seed('a', 7, 0)
        await seed('edited', 7, 10)
        const run = { slot: 's', state: 'claimed', at: 1, rev: 1, extra: { nested: true } }
        const other = { slot: '2026-12-18T07:00', state: 'notified', at: 2, rev: 3 }
        putState({ ...state(), ledger: { run, other } })
        const stale = tagOf('edited')
        expect(updateSchedule(viewOf('edited'), (copy) => { copy.text = 'changed' }, NOW + 5)).toEqual({ ok: true })
        await arm('edited')
        const runKey = 'rem:run:s:1'
        const goneKey = 'rem:gone:2026-12-19T07:00:5'
        host.outcomes = [outcome('a', { state: 'notified', reason: undefined }),
            { key: stale, state: 'missed', reason: 'not-delivered', at: NOW, slotAt: NOW },
            { key: runKey, state: 'notified', at: NOW, slotAt: NOW },
            { key: goneKey, state: 'notified', at: NOW, slotAt: NOW }]

        await start()

        expect(Object.keys(ledger()).sort()).toEqual(['a', 'other', 'run'])
        expect(JSON.stringify(ledger().run)).toBe(JSON.stringify(run))
        expect(JSON.stringify(ledger().other)).toBe(JSON.stringify(other))
        expect(acks()).toEqual([[tagOf('a'), stale, runKey, goneKey]])
    })

    test('outcomes of no current reminder are acked without a write', async () => {
        await seed('a', 9, 0)
        store.writes.length = 0
        host.outcomes = [{ key: 'rem:gone:x:1', state: 'notified', at: NOW, slotAt: NOW }]

        await start()

        expect(store.writes).toEqual([])
        expect(acks()).toEqual([['rem:gone:x:1']])
    })
})

describe('P8 records that are damaged', () => {
    test('a list that is not a list sends no sync', async () => {
        DBState.db = { utilitySchedules: 'broken' } as unknown as Database

        await start()

        expect(syncs()).toEqual([])
    })

    test.each([
        ['the file', () => putState('not json')],
        ['the arms', () => putState({ ...state(), arms: 'x' })],
        ['the ledger', () => putState({ ...state(), ledger: 'x' })],
        ['the switch', () => putState({ ...state(), remind: { notify: 'x' } })],
    ])('damage to %s sends an empty list with the switch off, no ack, and no armed reminder reads Upcoming', async (_name, damage) => {
        await seed('a', 9, 0)
        await seed('b', 7, 0)
        damage()
        host.outcomes = [{ key: 'rem:gone:x:1', state: 'notified', at: NOW, slotAt: NOW }]

        await start()

        expect(lastSync()).toMatchObject({ notify: false, items: [] })
        expect(acks()).toEqual([])
        expect([remindPhase(), remindOwed()]).toEqual(['ok', false])
        expect((await derivedOf('a')).kind).not.toBe('upcoming')
        expect((await derivedOf('b')).kind).not.toBe('upcoming')
    })
})

describe('P9 a restore', () => {
    const posted = () => host.log.filter((entry) => entry === 'sched.clear' || entry === 'remind.clear' || entry === 'remind.sync')

    test('both native clears run even when the first fails, and either failure stops it', async () => {
        host.runsClear = { ok: false, code: 'io' }
        const first = await disarmSchedulesForRestore()
        expect(first).toEqual({ ok: false, detail: 'device-runs-io' })
        expect(posted()).toEqual(['sched.clear', 'remind.clear'])

        host.log = []
        host.runsClear = 'auto'
        host.clear = { ok: false, code: 'io' }
        const second = await disarmSchedulesForRestore()
        expect(second).toEqual({ ok: false, detail: 'device-reminders-io' })
        expect(posted()).toEqual(['sched.clear', 'remind.clear'])

        host.clear = 'auto'
        const third = await disarmSchedulesForRestore()
        expect(third.ok).toBe(true)
        if (third.ok) {
            third.release()
        }
    })

    test('a clear the host never answers stops it after the timeout', async () => {
        host.clear = 'hang'
        const pending = disarmSchedulesForRestore()
        await idle()

        await advance(REMIND_HOST_TIMEOUT_MS)

        expect(await pending).toEqual({ ok: false, detail: 'device-reminders-timeout' })
    })

    test('a round that the restore overtakes is not sent after the clear', async () => {
        await seed('a', 9, 0)
        let open = () => { }
        rig.hashGate = new Promise<void>((resolve) => { open = resolve })
        const running = startRemindRounds(deps())
        await idle()

        const restored = await disarmSchedulesForRestore()
        expect(restored.ok).toBe(true)
        open()
        await running
        await idle()

        expect(posted()).toEqual(['sched.clear', 'remind.clear'])
        expect(remindOwed()).toBe(true)
        if (restored.ok) {
            restored.release()
        }
    })

    test('after a refused restore, with no other trigger, the next tick sends the arms the page holds now', async () => {
        await seed('a', 9, 0)
        await start()
        host.log = []
        host.clear = { ok: false, code: 'io' }
        expect((await disarmSchedulesForRestore()).ok).toBe(false)
        const count = syncs().length

        await advance(60_000)

        expect(syncs()).toHaveLength(count + 1)
        expect(lastSync().items).toEqual([])
    })

    test('a restore that begins while a round is in flight still leaves a round owed', async () => {
        await seed('a', 9, 0)
        await start()
        host.sync = 'hang'
        requestRescan()
        await idle()
        host.clear = { ok: false, code: 'io' }
        expect((await disarmSchedulesForRestore()).ok).toBe(false)
        host.sync = 'auto'
        releaseHeld()
        await idle()
        const count = syncs().length
        expect(remindOwed()).toBe(true)

        await advance(60_000)

        expect(syncs()).toHaveLength(count + 1)
        expect(lastSync().items).toEqual([])
    })
})

describe('P10 a list and state written by the earlier build', () => {
    test('a future reminder is sent, a past one is not posted and reads Missed, and no arm is written', async () => {
        await seed('later', 9, 0)
        await seed('earlier', 7, 0)
        const before = dec(store.files.get(SCHEDULE_STATE_KEY))
        store.writes.length = 0

        await start()

        expect(lastSync().items.map((item) => item.key).sort()).toEqual([tagOf('earlier'), tagOf('later')].sort())
        expect(await derivedOf('later')).toMatchObject({ kind: 'upcoming' })
        expect(await derivedOf('earlier')).toMatchObject({ kind: 'missed', reason: REMIND_MISSED_REASONS.notDelivered })
        expect(store.writes).toEqual([])
        expect(dec(store.files.get(SCHEDULE_STATE_KEY))).toBe(before)
    })
})

describe('P11 asking at creation', () => {
    const INPUT = { conversationId: 'conv-1', text: 'call', date: '2026-12-19', h: 9, m: 0 }

    test('the Android app asks the host and does not wait for an answer, and a decline still saves', async () => {
        const made = createRemind(INPUT, { zone: () => 'UTC' })
        const first = await Promise.race([made, idle().then(() => 'waiting' as const)])

        expect(first).toMatchObject({ ok: true, armed: true })
        expect(asks()).toEqual([{ bridge: 'remind', method: 'askPermission', args: [] }])
        expect(rig.requested).toBe(0)
    })

    test('a desktop page still asks the web way and never the host', async () => {
        rig.transport = 'desktop'

        expect(await createRemind(INPUT, { zone: () => 'UTC' })).toMatchObject({ ok: true })

        expect(rig.requested).toBe(1)
        expect(asks()).toEqual([])
    })
})

describe('P17 the question at launch', () => {
    beforeEach(() => { host.allowed = false })

    test('it is posted once a good round holds an armed future reminder and notifications are not allowed', async () => {
        await seed('a', 9, 0)

        await start()

        expect(asks()).toHaveLength(1)
    })

    test.each([
        ['notifications are allowed', async () => { host.allowed = true; await seed('a', 9, 0) }],
        ['there is no reminder', async () => { }],
        ['the reminder is past', async () => { await seed('a', 7, 0) }],
        ['the reminder is not armed', async () => { await seed('a', 9, 0, { armed: false }) }],
        ['the reminder switch is off', async () => { await seed('a', 9, 0); putState({ ...state(), remind: { notify: false } }) }],
        ['the round failed', async () => { await seed('a', 9, 0); host.sync = { ok: false, code: 'io' } }],
        ['the host does not hold it', async () => { await seed('a', 9, 0); host.sync = { ok: true, pending: [], outcomes: [], allowed: false } }],
        ['the page is hidden', async () => { await seed('a', 9, 0); visibility.shown = false }],
        ['a restore runs', async () => { await seed('a', 9, 0); rig.restoring = true }],
        ['an import runs', async () => { await seed('a', 9, 0); rig.busy = ['import'] }],
        ['a backup load runs', async () => { await seed('a', 9, 0); rig.busy = ['backupLoad'] }],
    ])('it is not posted while %s', async (_name, arrange) => {
        await arrange()

        await start()

        expect(asks()).toEqual([])
    })

    test('it is posted at the next good round after the condition ends', async () => {
        await seed('a', 9, 0)
        rig.restoring = true
        await start()
        expect(asks()).toEqual([])

        rig.restoring = false
        requestRescan()
        await idle()

        expect(asks()).toHaveLength(1)
    })
})

describe('P18 the question waits for the launch', () => {
    beforeEach(() => { host.allowed = false })

    function held(): () => void {
        let open = () => { }
        rig.settled = new Promise<void>((resolve) => { open = resolve })
        return open
    }

    test('it is not posted until the launch has settled, then once; the round does not wait', async () => {
        const open = held()
        await seed('a', 9, 0)
        await start()
        expect(remindPhase()).toBe('ok')
        requestRescan()
        await idle()
        expect(asks()).toEqual([])

        open()
        await idle()

        expect(asks()).toHaveLength(1)
    })

    test('a restore that starts while it waits blocks it', async () => {
        const open = held()
        await seed('a', 9, 0)
        await start()
        rig.restoring = true

        open()
        await idle()

        expect(asks()).toEqual([])
    })

    test('a reminder that came due while it waited is no reason to ask', async () => {
        const open = held()
        await seed('a', 8, 1)
        await start()
        vi.setSystemTime(utc('2026-12-19T08:02:00Z'))

        open()
        await idle()

        expect(asks()).toEqual([])
    })
})

describe('P19 the list while a round runs or fails', () => {
    async function twoOld(): Promise<void> {
        await seed('a', 7, 0)
        await seed('b', 7, 10)
        await start()
    }

    test('both read Missed while the next round hangs, and Dismiss of one, the other and Dismiss all work', async () => {
        await twoOld()
        await seed('c', 7, 20)
        requestRescan()
        await idle()
        host.sync = 'hang'
        requestRescan()
        await idle()

        for (const id of ['a', 'b', 'c']) {
            expect((await derivedOf(id)).kind).toBe('missed')
        }
        expect(await dismissRemind(viewOf('a'), inZone())).toEqual({ ok: true })
        expect((await derivedOf('b')).kind).toBe('missed')
        expect(await dismissRemind(viewOf('b'), inZone())).toEqual({ ok: true })
        expect(await dismissAllMissed(1, inZone())).toEqual({ ok: true, deleted: 1 })
        expect((await entries()).size).toBe(0)
    })

    test('a retry after a failed round never reads Upcoming, before, during or after', async () => {
        await seed('a', 9, 0)
        host.sync = { ok: false, code: 'newer' }
        await start()
        expect((await derivedOf('a')).kind).toBe('listed')

        host.sync = 'hang'
        await advance(60_000)
        expect((await derivedOf('a')).kind).toBe('listed')

        for (const held of host.waiting.splice(0)) {
            reply(held.id, held.method, { ok: false, code: 'newer' })
        }
        await idle()
        expect((await derivedOf('a')).kind).toBe('listed')
    })

    test('a Missed record reads Missed when the instant has moved into the future', async () => {
        await seed('a', 9, 0)
        putState({ ...state(), ledger: { a: ledgerFor(viewOf('a').raw as JsonObject, 'missed', NOW, REMIND_MISSED_REASONS.notDelivered) } })

        await start()

        expect(remindInstant(readRemindFields(viewOf('a').raw as JsonObject)!, 'UTC')!).toBeGreaterThan(Date.now())
        expect((await derivedOf('a')).kind).toBe('missed')
        expect(lastSync().items).toEqual([])
    })
})

describe('P20 a reply that could not be recorded, and a state that could not be read', () => {
    test('the list reads Notified without an ack, and the next tick records and acks with no toast', async () => {
        await seed('a', 7, 0)
        host.outcomes = [outcome('a', { state: 'notified', reason: undefined })]
        store.failWrite = (key) => (key === SCHEDULE_STATE_KEY ? new Error('disk full') : null)

        await start()

        expect((await derivedOf('a')).kind).toBe('notified')
        expect(acks()).toEqual([])
        store.failWrite = null

        await advance(60_000)

        expect(ledger().a).toMatchObject({ state: 'notified' })
        expect(acks()).toEqual([[tagOf('a')]])
        expect(toast).not.toHaveBeenCalled()
    })

    test('one failed read sends nothing; a round runs within a tick and still sends a reminder ten minutes late', async () => {
        await seed('a', 8, 5)
        await start()
        const count = syncs().length
        vi.setSystemTime(utc('2026-12-19T08:15:00Z'))
        let failures = 1
        store.failRead = (key) => (key === SCHEDULE_STATE_KEY && failures-- > 0 ? new Error('busy disk') : null)
        requestRescan()
        await idle()
        expect(syncs()).toHaveLength(count)

        await advance(60_000)

        expect(syncs()).toHaveLength(count + 1)
        expect(lastSync().items.map((item) => item.key)).toEqual([tagOf('a')])
    })
})

describe('an open list follows the rounds', () => {
    test('a subscriber hears a round that changes what the states rest on, one that only wrote the records, and no other', async () => {
        await seed('a', 7, 0)
        host.outcomes = [outcome('a', { state: 'notified', reason: undefined })]
        host.ack = { ok: false, code: 'io' }
        store.failWrite = (key) => (key === SCHEDULE_STATE_KEY ? new Error('disk full') : null)
        const changed = vi.fn()
        const stop = subscribeRemindChanges(changed)

        await start()
        expect(changed).toHaveBeenCalledTimes(1)

        // The host answers the same again; only the record is new.
        store.failWrite = null
        await runRemindRound()
        expect(ledger().a).toMatchObject({ state: 'notified' })
        expect(changed).toHaveBeenCalledTimes(2)

        // The settled reminder leaves the covered set once; after that the same answer changes nothing.
        await runRemindRound()
        expect(changed).toHaveBeenCalledTimes(3)
        await runRemindRound()
        expect(changed).toHaveBeenCalledTimes(3)

        stop()
        host.sync = { ok: false, code: 'io' }
        await runRemindRound()
        expect(remindPhase()).toBe('failed')
        expect(changed).toHaveBeenCalledTimes(3)
    })
})
