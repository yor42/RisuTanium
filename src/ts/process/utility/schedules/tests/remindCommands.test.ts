// @vitest-environment happy-dom
/**
 * The reminder commands over the real list writer, the real state-file writer and the real Node arm store: R-T2r, R-T4b,
 * R-T14, R-T15 and R-T49. The mutants "Edit arms a disarmed item", "Edit drops an armed item's arm", "the cap counts only armed
 * items, counts Missed ones or is skipped", "cleanup deletes Missed or 29-day items", "the duplicate note blocks", "Save accepts
 * 30 s ahead", "an unreadable arm store is treated as missing", "Turn on again accepts a past item", "Turn on again or an arm
 * write raises `updatedAt`" and "the Edit wrap is removed" turn these red.
 */
import { createRequire } from 'node:module'
import * as nodeFs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'
import { FakeLockManagerCore, FakeTabLockManagerView } from '../../../../storage/tests/fakeWebLocks'

const rig = vi.hoisted(() => ({
    kind: 'tauri' as 'tauri' | 'node' | 'none',
    store: null as unknown,
    can: { ok: true } as { ok: true, denied?: boolean } | { ok: false, reason: 'host' | 'app' },
    editThrows: false,
    pushCheck: 'on' as 'on' | 'later',
    pushChecks: 0,
}))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async () => rig.store,
        getAppStoreKind: async () => {
            if (rig.kind === 'none') {
                throw new Error('no store')
            }
            return rig.kind
        },
    }
})

vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('src/ts/push/pushClient', () => ({ checkPush: async () => { rig.pushChecks += 1; return rig.pushCheck } }))
vi.mock('../pageCanNotify', () => ({
    canNotify: () => rig.can,
    markNotificationThrew: () => { rig.can = { ok: false, reason: 'app' } },
}))
vi.mock('../scheduleStore', async (importOriginal) => {
    const original = await importOriginal<typeof import('../scheduleStore')>()
    return {
        ...original,
        updateSchedule: (...args: Parameters<typeof original.updateSchedule>) => {
            if (rig.editThrows) {
                throw new Error('updateSchedule threw')
            }
            return original.updateSchedule(...args)
        },
    }
})

import { sha256Hex } from 'src/ts/assetHash'
import type { Database } from 'src/ts/storage/database.svelte'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import { activateStore2Save, resetStore2SaveForTest, type Store2SaveContext } from 'src/ts/storage/store2/saveActive'
import { canonicalJson } from 'src/ts/storage/store2/format/canonicalJson'
import { DBState } from '../../../../stores.svelte'
import { REMIND_NODE_KEY } from '../remindArmsLocal'
import { remindArmHash } from '../remindArm'
import {
    cleanupNotified, countMissed, createRemind, deleteRemind, dismissAllMissed, dismissRemind, editRemind, listRemind, setSwitch,
    turnOnAgain, type RemindDeps,
} from '../remindCommands'
import { writePushMark } from 'src/ts/push/pushMark'
import { setNodeRunnerTransportForTests } from '../nodeRunnerTransport'
import { putServerReminder, resetRemindServerForTests, type ServerItem } from '../remindServer'
import { remindPutOf, resetRemindSyncForTests } from '../remindServerSync'
import { REMIND_MISSED_REASONS } from '../remindLedger'
import { resetRemindRuntimeForTests, setPageLifeStart } from '../remindRuntime'
import { readRemindSnapshot, writeRemindArm } from '../remindStore'
import { makeArm } from '../scheduleArmHash'
import { readSchedules, type ScheduleView } from '../scheduleList'
import { createSchedule } from '../scheduleStore'
import { SCHEDULE_STATE_KEY, clearScheduleArmsForRestore, resetScheduleStateForTests } from '../scheduleState'
import { DAY_MS, FakeStorage, ledgerFor, remindRaw, utc } from './remindFixtures'

const NOW = utc('2026-12-19T08:00:00Z')
const clock = { now: NOW }
let store: MemoryByteStore
let ids = 0
const asked = vi.fn(async (): Promise<unknown> => 'granted')

const deps = (extra: Partial<RemindDeps> = {}): Partial<RemindDeps> => ({
    now: () => clock.now, zone: () => 'UTC', newId: () => `id${++ids}`, askPermission: asked, canNotify: () => rig.can, ...extra,
})

const enc = (text: string) => new TextEncoder().encode(text)
const dec = (bytes: Uint8Array | undefined) => (bytes === undefined ? undefined : new TextDecoder().decode(bytes))
const state = (): Record<string, unknown> => JSON.parse(dec(store.files.get(SCHEDULE_STATE_KEY)) ?? 'null') as Record<string, unknown>
const putState = (value: unknown) => store.files.set(SCHEDULE_STATE_KEY, enc(typeof value === 'string' ? value : JSON.stringify(value)))
const arms = (): Record<string, { hash: string }> => (state()?.arms ?? {}) as Record<string, { hash: string }>
const list = (): unknown[] => ((DBState.db as unknown as { utilitySchedules?: unknown[] }).utilitySchedules ?? [])

function viewOf(id: string): ScheduleView {
    const read = readSchedules((DBState.db as unknown as { utilitySchedules?: unknown }).utilitySchedules)
    const found = read.kind === 'list' ? read.items.find((view) => view.status !== 'unreadable' && view.envelope.id === id) : undefined
    if (found === undefined) {
        throw new Error(`no entry ${id}`)
    }
    return found
}

/** Adds a reminder through the list writer; `armed` also writes its arm through the real arm writer. */
async function seed(raw: JsonObject, armed: boolean): Promise<ScheduleView> {
    expect(createSchedule(raw)).toEqual({ ok: true })
    const view = viewOf(raw.id as string)
    if (armed) {
        const written = await writeRemindArm(raw.id as string, makeArm((await remindArmHash(view.raw)) as string, NOW))
        expect(written.ok).toBe(true)
    }
    return view
}

function mergeState(patch: Record<string, unknown>): void {
    const current = (store.files.has(SCHEDULE_STATE_KEY) ? state() : { v: 1 })
    putState({ ...current, ...patch })
}

function installLocks(value: unknown): void {
    Object.defineProperty(globalThis.navigator, 'locks', { value, configurable: true, writable: true })
}

beforeEach(() => {
    store = createMemoryByteStore()
    rig.kind = 'tauri'
    rig.store = store
    rig.can = { ok: true }
    rig.editThrows = false
    clock.now = NOW
    ids = 0
    asked.mockClear()
    DBState.db = {} as unknown as Database
    resetScheduleStateForTests()
    resetRemindRuntimeForTests()
    setPageLifeStart(NOW)
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    resetStore2SaveForTest()
    resetScheduleStateForTests()
    vi.restoreAllMocks()
    installLocks(undefined)
})

const INPUT = { conversationId: 'conv-1', text: ' Water the plants ', date: '2026-12-19', h: 9, m: 0 }

describe('createRemind', () => {
    test('writes the arm, then the item; the arm hash is the hand-computed definition hash with no model', async () => {
        const result = await createRemind(INPUT, deps())

        expect(result).toEqual({ ok: true, id: 'id1', armed: true, duplicate: false })
        const view = viewOf('id1')
        expect(view.status).toBe('readable')
        expect((view.raw as JsonObject).text).toBe('Water the plants')
        const { paused: _paused, updatedAt: _updatedAt, ...definition } = view.raw as JsonObject
        const expected = await sha256Hex(new TextEncoder().encode(canonicalJson({ hv: 1, item: definition })))
        expect(arms().id1.hash).toBe(expected)
        expect(asked).toHaveBeenCalledTimes(1)
    })

    test('arm first: while the arm write is pending there is no item; a failing arm write creates none', async () => {
        const realWrite = store.write.bind(store)
        let open = () => { }
        const gate = new Promise<void>((resolve) => { open = resolve })
        store.write = async (key, bytes, condition) => {
            await gate
            return await realWrite(key, bytes, condition)
        }

        const pending = createRemind(INPUT, deps())
        await new Promise((resolve) => setTimeout(resolve, 10))
        expect(list()).toEqual([])
        open()
        expect((await pending).ok).toBe(true)
        expect(list()).toHaveLength(1)

        store.write = realWrite
        store.failWrite = () => new Error('disk full')
        const failed = await createRemind({ ...INPUT, text: 'other', h: 10 }, deps())
        expect(failed).toMatchObject({ ok: false, reason: 'arm-failed' })
        expect(list()).toHaveLength(1)
    })

    test('a declined permission still creates and arms; a prompt that throws still creates', async () => {
        asked.mockResolvedValueOnce('denied')
        expect((await createRemind(INPUT, deps())).ok).toBe(true)
        asked.mockRejectedValueOnce(new Error('prompt'))
        const second = await createRemind({ ...INPUT, text: 'two', h: 10 }, deps())
        expect(second).toMatchObject({ ok: true, armed: true })
        expect(Object.keys(arms())).toHaveLength(2)
    })

    test('the arm is written wherever an arm store exists, whether or not this page can notify now', async () => {
        rig.can = { ok: false, reason: 'app' }

        expect(await createRemind(INPUT, deps())).toMatchObject({ ok: true, armed: true })
        expect(Object.keys(arms())).toEqual(['id1'])
    })

    test.each([
        ['an empty text', { text: '   ' }, 'empty-text'],
        ['a text of 4001 code points', { text: 'a'.repeat(4001) }, 'text-too-long'],
        ['an impossible date', { date: '2026-02-30' }, 'invalid-time'],
        ['an hour out of range', { h: 24 }, 'invalid-time'],
        ['a past time', { h: 7 }, 'past'],
        ['the current minute', { h: 8, m: 0 }, 'past'],
    ] as const)('refuses %s and writes nothing', async (_name, change, reason) => {
        expect(await createRemind({ ...INPUT, ...change }, deps())).toEqual({ ok: false, reason })
        expect(list()).toEqual([])
        expect(store.writes).toEqual([])
        expect(asked).not.toHaveBeenCalled()
    })

    test('4000 code points pass (counted as code points, not UTF-16 units)', async () => {
        expect((await createRemind({ ...INPUT, text: '😀'.repeat(4000) }, deps())).ok).toBe(true)
    })

    test('a time 30 seconds ahead is refused and exactly 1 minute ahead is accepted', async () => {
        clock.now = utc('2026-12-19T08:00:30Z')
        expect(await createRemind({ ...INPUT, h: 8, m: 1 }, deps())).toEqual({ ok: false, reason: 'too-soon' })
        clock.now = utc('2026-12-19T08:00:00Z')
        expect((await createRemind({ ...INPUT, h: 8, m: 1 }, deps())).ok).toBe(true)
    })

    test('the 51st upcoming is refused whatever its arm state, and past reminders do not count', async () => {
        for (let index = 0; index < 20; index += 1) {
            await seed(remindRaw(`p${index}`, '2026-12-19', 7, index), false)
        }
        for (let index = 0; index < 50; index += 1) {
            await seed(remindRaw(`f${index}`, '2026-12-20', Math.floor(index / 10), index % 10), index % 2 === 0)
        }

        expect(await createRemind(INPUT, deps())).toEqual({ ok: false, reason: 'cap-reached' })
        expect(list()).toHaveLength(70)
    })

    test('with 49 upcoming the 50th is accepted, Listed only (cannot notify) items included in the count', async () => {
        rig.can = { ok: false, reason: 'host' }
        for (let index = 0; index < 49; index += 1) {
            await seed(remindRaw(`f${index}`, '2026-12-20', Math.floor(index / 10), index % 10), false)
        }

        expect((await createRemind(INPUT, deps())).ok).toBe(true)
        expect(await createRemind({ ...INPUT, text: 'one more', h: 12 }, deps())).toEqual({ ok: false, reason: 'cap-reached' })
    })

    test('a duplicate is a non-blocking note: the reminder is created and the flag is returned', async () => {
        await createRemind(INPUT, deps())

        const again = await createRemind({ ...INPUT, text: 'Water the plants' }, deps())

        expect(again).toMatchObject({ ok: true, duplicate: true })
        expect(list()).toHaveLength(2)
    })

    test('a time that has passed during the permission prompt is refused after the await, with no item', async () => {
        asked.mockImplementationOnce(async () => {
            clock.now = utc('2026-12-19T09:30:00Z')
            return 'granted'
        })

        expect(await createRemind(INPUT, deps())).toEqual({ ok: false, reason: 'past' })
        expect(list()).toEqual([])
    })

    test.each([
        ['bytes that are not JSON', '{nope'],
        ['a newer version', JSON.stringify({ v: 2, arms: {} })],
        ['an `arms` that is not an object', JSON.stringify({ v: 1, arms: [] })],
    ])('an arm store with %s is refused, nothing is written and the person is not asked', async (_name, bytes) => {
        putState(bytes)

        expect(await createRemind(INPUT, deps())).toEqual({ ok: false, reason: 'arm-store-unreadable' })

        expect(dec(store.files.get(SCHEDULE_STATE_KEY))).toBe(bytes)
        expect(list()).toEqual([])
        expect(asked).not.toHaveBeenCalled()
    })

    test('a restore holding the clear refuses the creation', async () => {
        await clearScheduleArmsForRestore()

        expect(await createRemind(INPUT, deps())).toEqual({ ok: false, reason: 'sealed' })
        expect(list()).toEqual([])
    })

    test('a list container that is not an array refuses and keeps its value', async () => {
        ;(DBState.db as unknown as { utilitySchedules: unknown }).utilitySchedules = { not: 'a list' }

        expect(await createRemind(INPUT, deps())).toMatchObject({ ok: false, reason: 'list-refused', listReason: 'container' })
        expect((DBState.db as unknown as { utilitySchedules: unknown }).utilitySchedules).toEqual({ not: 'a list' })
    })
})

describe('createRemind on a Node page', () => {
    let memory: FakeStorage
    let core: FakeLockManagerCore

    function activate(base: 'unknown' | { line: string, stamp: string | null, seq: number }): void {
        activateStore2Save({ session: { kind: 'node', committer: {} }, lineage: { base } } as unknown as Store2SaveContext)
    }

    beforeEach(() => {
        rig.kind = 'node'
        memory = new FakeStorage()
        Object.defineProperty(globalThis, 'localStorage', { value: memory, configurable: true, writable: true })
        core = new FakeLockManagerCore()
        installLocks(new FakeTabLockManagerView(core, 'A'))
        activate({ line: 'l', stamp: null, seq: 1 })
    })

    test('a secure page with a known baseline arms in this browser with the stamp', async () => {
        expect(await createRemind(INPUT, deps())).toMatchObject({ ok: true, armed: true })

        const stored = JSON.parse(memory.getItem(REMIND_NODE_KEY) ?? 'null') as { arms: Record<string, { stamp: unknown }> }
        expect(stored.arms.id1.stamp).toBeNull()
    })

    test('an unknown baseline creates the reminder unarmed and writes no arm', async () => {
        activate('unknown')

        expect(await createRemind(INPUT, deps())).toMatchObject({ ok: true, armed: false })
        expect(memory.sets).toEqual([])
    })

    test('a page with no Web Locks (not secure) has no arm store: the reminder is created unarmed', async () => {
        installLocks(undefined)

        expect(await createRemind(INPUT, deps())).toMatchObject({ ok: true, armed: false })
        expect(list()).toHaveLength(1)
    })

    test('an unreadable Node store is refused and kept byte for byte', async () => {
        memory.setItem(REMIND_NODE_KEY, '{nope')
        memory.sets.length = 0

        expect(await createRemind(INPUT, deps())).toEqual({ ok: false, reason: 'arm-store-unreadable' })
        expect(memory.getItem(REMIND_NODE_KEY)).toBe('{nope')
        expect(memory.sets).toEqual([])
        expect(list()).toEqual([])
    })
})

describe('editRemind', () => {
    test('an armed reminder gets the new arm first and then the item; updatedAt rises and the arm matches the new item', async () => {
        const view = await seed(remindRaw('a', '2026-12-19', 12, 0, { made: NOW }), true)
        const before = arms().a.hash
        const realWrite = store.write.bind(store)
        let open = () => { }
        const gate = new Promise<void>((resolve) => { open = resolve })
        store.write = async (key, bytes, condition) => {
            await gate
            return await realWrite(key, bytes, condition)
        }

        const pending = editRemind(view, { text: 'new text', date: '2026-12-19', h: 13, m: 30 }, deps())
        await new Promise((resolve) => setTimeout(resolve, 10))
        expect(viewOf('a').raw).toBe(view.raw)
        open()
        expect(await pending).toEqual({ ok: true, armed: true, duplicate: false })

        const edited = viewOf('a')
        expect((edited.raw as JsonObject).text).toBe('new text')
        expect((edited.raw as JsonObject).updatedAt).toBe(NOW + 1)
        expect(arms().a.hash).not.toBe(before)
        expect(arms().a.hash).toBe(await remindArmHash(edited.raw))
        const listing = await listRemind(deps())
        expect(listing.entries.find((entry) => entry.view.raw === edited.raw)?.derived.kind).toBe('upcoming')
    })

    test('a disarmed reminder is edited and no arm is written; it stays Needs confirmation', async () => {
        const view = await seed(remindRaw('a', '2026-12-19', 12, 0), false)
        store.writes.length = 0

        expect((await editRemind(view, { text: 'x', date: '2026-12-19', h: 14, m: 0 }, deps())).ok).toBe(true)

        expect(store.writes).toEqual([])
        expect(arms()).toEqual({})
        const listing = await listRemind(deps())
        expect(listing.entries[0].derived.kind).toBe('needs-confirmation')
    })

    test('an Edit keeps members this build does not know, at any depth', async () => {
        const raw = remindRaw('a', '2026-12-19', 12, 0)
        ;(raw.trigger as JsonObject).future = { deep: [1, { x: 2 }] }
        raw.unknownTop = { keep: true }
        const view = await seed(raw, true)

        await editRemind(view, { text: 'x', date: '2026-12-19', h: 14, m: 0 }, deps())

        const edited = viewOf('a').raw as JsonObject
        expect((edited.trigger as JsonObject).future).toEqual({ deep: [1, { x: 2 }] })
        expect(edited.unknownTop).toEqual({ keep: true })
    })

    test('a stale view is refused as absent and no arm is written', async () => {
        const view = await seed(remindRaw('a', '2026-12-19', 12, 0), true)
        await editRemind(view, { text: 'first', date: '2026-12-19', h: 13, m: 0 }, deps())
        const armsBefore = JSON.stringify(arms())

        expect(await editRemind(view, { text: 'second', date: '2026-12-19', h: 14, m: 0 }, deps())).toEqual({ ok: false, reason: 'absent' })
        expect(JSON.stringify(arms())).toBe(armsBefore)
    })

    test('an invalid or too-near edit is refused with nothing written', async () => {
        const view = await seed(remindRaw('a', '2026-12-19', 12, 0), true)
        store.writes.length = 0

        expect(await editRemind(view, { text: '', date: '2026-12-19', h: 14, m: 0 }, deps())).toEqual({ ok: false, reason: 'empty-text' })
        expect(await editRemind(view, { text: 'x', date: '2026-12-19', h: 7, m: 0 }, deps())).toEqual({ ok: false, reason: 'past' })
        expect(store.writes).toEqual([])
        expect(viewOf('a').raw).toBe(view.raw)
    })

    test('a past reminder moved to the future is refused at 50 others; a future one among exactly 50 may be edited', async () => {
        const past = await seed(remindRaw('past', '2026-12-19', 7, 0), false)
        for (let index = 0; index < 50; index += 1) {
            await seed(remindRaw(`f${index}`, '2026-12-20', Math.floor(index / 10), index % 10), false)
        }

        expect(await editRemind(past, { text: 'x', date: '2026-12-21', h: 9, m: 0 }, deps())).toEqual({ ok: false, reason: 'cap-reached' })
        const inside = viewOf('f3')
        expect((await editRemind(inside, { text: 'x', date: '2026-12-21', h: 9, m: 0 }, deps())).ok).toBe(true)
    })

    test('a duplicate is flagged and not refused', async () => {
        await seed(remindRaw('a', '2026-12-19', 12, 0, { text: 'same' }), false)
        const other = await seed(remindRaw('b', '2026-12-19', 13, 0, { text: 'other' }), false)

        expect(await editRemind(other, { text: 'same', date: '2026-12-19', h: 12, m: 0 }, deps())).toMatchObject({ ok: true, duplicate: true })
    })

    test('an unreadable arm store lets a disarmed reminder be edited and nothing is written to it', async () => {
        const view = await seed(remindRaw('a', '2026-12-19', 12, 0), false)
        putState('{nope')

        expect((await editRemind(view, { text: 'x', date: '2026-12-19', h: 14, m: 0 }, deps())).ok).toBe(true)
        expect(dec(store.files.get(SCHEDULE_STATE_KEY))).toBe('{nope')
    })

    test('R-T49: an updateSchedule that throws answers a failure, leaves the list as it was and never throws', async () => {
        const view = await seed(remindRaw('a', '2026-12-19', 12, 0), true)
        const listBefore = (DBState.db as unknown as { utilitySchedules: unknown }).utilitySchedules
        rig.editThrows = true

        const result = await editRemind(view, { text: 'x', date: '2026-12-19', h: 14, m: 0 }, deps())

        expect(result).toEqual({ ok: false, reason: 'edit-failed' })
        expect((DBState.db as unknown as { utilitySchedules: unknown }).utilitySchedules).toBe(listBefore)
        rig.editThrows = false
        const listing = await listRemind(deps())
        expect(listing.entries[0].derived.kind).toBe('needs-confirmation')
    })
})

describe('turnOnAgain', () => {
    test('arms a future reminder after a restore and never writes the item: the list array and updatedAt stay as they were', async () => {
        const view = await seed(remindRaw('a', '2026-12-19', 12, 0), true)
        const release = (await clearScheduleArmsForRestore())
        if (release.ok) {
            release.release()
        }
        expect(arms()).toEqual({})
        const listBefore = (DBState.db as unknown as { utilitySchedules: unknown }).utilitySchedules
        const raw = JSON.stringify(view.raw)

        expect(await turnOnAgain(view, deps())).toEqual({ ok: true })

        expect(Object.keys(arms())).toEqual(['a'])
        expect((DBState.db as unknown as { utilitySchedules: unknown }).utilitySchedules).toBe(listBefore)
        expect(JSON.stringify(viewOf('a').raw)).toBe(raw)
        expect((await listRemind(deps())).entries[0].derived.kind).toBe('upcoming')
    })

    test('a past reminder is refused and stays Missed', async () => {
        const view = await seed(remindRaw('a', '2026-12-19', 7, 0), false)

        expect(await turnOnAgain(view, deps())).toEqual({ ok: false, reason: 'not-future' })
        expect(arms()).toEqual({})
        expect((await listRemind(deps())).entries[0].derived.kind).toBe('missed')
    })

    test('at 50 other upcoming reminders it is refused', async () => {
        const view = await seed(remindRaw('a', '2026-12-19', 12, 0), false)
        for (let index = 0; index < 50; index += 1) {
            await seed(remindRaw(`f${index}`, '2026-12-20', Math.floor(index / 10), index % 10), false)
        }

        expect(await turnOnAgain(view, deps())).toEqual({ ok: false, reason: 'cap-reached' })
        expect(arms()).toEqual({})
    })

    test('an unreadable arm store is refused and kept; a page with no store answers no-arm-store', async () => {
        const view = await seed(remindRaw('a', '2026-12-19', 12, 0), false)
        putState('{nope')
        expect(await turnOnAgain(view, deps())).toEqual({ ok: false, reason: 'arm-store-unreadable' })
        expect(dec(store.files.get(SCHEDULE_STATE_KEY))).toBe('{nope')

        rig.kind = 'none'
        expect(await turnOnAgain(view, deps())).toEqual({ ok: false, reason: 'no-arm-store' })
    })

    test('a restore holding the clear refuses it', async () => {
        const view = await seed(remindRaw('a', '2026-12-19', 12, 0), false)
        await clearScheduleArmsForRestore()

        expect(await turnOnAgain(view, deps())).toEqual({ ok: false, reason: 'sealed' })
    })
})

describe('Dismiss, Dismiss all and Delete', () => {
    async function mixed() {
        const missedArmed = remindRaw('m1', '2026-12-19', 7, 0)
        const missedViews = [await seed(missedArmed, true), await seed(remindRaw('m2', '2026-12-19', 6, 0), false)]
        const notified = remindRaw('n1', '2026-12-19', 5, 0)
        const notifiedView = await seed(notified, true)
        const future = await seed(remindRaw('f1', '2026-12-19', 12, 0), true)
        const garbage = 42
        ;(DBState.db as unknown as { utilitySchedules: unknown[] }).utilitySchedules.push(garbage)
        mergeState({
            ledger: {
                m1: ledgerFor(viewOf('m1').raw as JsonObject, 'missed', NOW, REMIND_MISSED_REASONS.appNotOpen),
                n1: ledgerFor(viewOf('n1').raw as JsonObject, 'notified', NOW - 1000),
                inert: { slot: 'x', state: 'notified', at: 1, rev: 1 },
            },
        })
        return { missedViews, notifiedView, future }
    }

    test('createSchedule refuses an inert entry, so the inert fixture is written beside the writer', async () => {
        const inertRaw = remindRaw('i1', '2026-12-19', 12, 0)
        ;(inertRaw.target as JsonObject).kind = 'daily'

        expect(createSchedule(inertRaw)).toEqual({ ok: false, reason: 'inert' })
    })

    test('Dismiss all removes only the readable Missed ones after the count matches, and keeps everything else as stored', async () => {
        const { missedViews, notifiedView, future } = await mixed()
        ;(DBState.db as unknown as { utilitySchedules: unknown[] }).utilitySchedules.push(
            { v: 1, id: 'inert', action: 'remind', target: { kind: 'daily' }, trigger: { kind: 'wall' }, text: 'x', createdAt: 1, updatedAt: 1, extra: { keep: 1 } },
        )
        const inertBefore = JSON.stringify(list()[list().length - 1])

        expect(await countMissed(deps())).toBe(2)
        expect(await dismissAllMissed(3, deps())).toEqual({ ok: false, reason: 'count-changed' })
        expect(list()).toHaveLength(6)
        expect(await dismissAllMissed(2, deps())).toEqual({ ok: true, deleted: 2 })

        expect(list()).toHaveLength(4)
        expect(list()).toContain(notifiedView.raw)
        expect(list()).toContain(future.raw)
        expect(list()).not.toContain(missedViews[0].raw)
        expect(list()).toContain(42)
        expect(JSON.stringify(list()[list().length - 1])).toBe(inertBefore)
        expect(Object.keys(arms()).sort()).toEqual(['f1', 'n1'])
        expect(Object.keys(state().ledger as object).sort()).toEqual(['inert', 'n1'])
    })

    test('Dismiss refuses a reminder that is not Missed, an inert one and a stale view', async () => {
        const { notifiedView, future } = await mixed()
        ;(DBState.db as unknown as { utilitySchedules: unknown[] }).utilitySchedules.push(
            { v: 1, id: 'inert', action: 'remind', target: { kind: 'daily' }, trigger: { kind: 'wall' }, text: 'x', createdAt: 1, updatedAt: 1 },
        )
        const inertView = (readSchedules(list()) as { items: ScheduleView[] }).items.at(-1) as ScheduleView

        expect(inertView.status).toBe('inert')
        expect(await dismissRemind(inertView, deps())).toEqual({ ok: false, reason: 'not-missed' })
        expect(await dismissRemind(notifiedView, deps())).toEqual({ ok: false, reason: 'not-missed' })
        expect(await dismissRemind(future, deps())).toEqual({ ok: false, reason: 'not-missed' })
        const garbage = (readSchedules(list()) as { items: ScheduleView[] }).items.find((view) => view.status === 'unreadable') as ScheduleView
        expect(await dismissRemind(garbage, deps())).toEqual({ ok: false, reason: 'not-missed' })
        expect(list()).toHaveLength(6)
    })

    test('Dismiss removes one Missed reminder with its arm and ledger entry', async () => {
        const { missedViews } = await mixed()

        expect(await dismissRemind(missedViews[0], deps())).toEqual({ ok: true })

        expect(list()).not.toContain(missedViews[0].raw)
        expect(arms().m1).toBeUndefined()
        expect((state().ledger as Record<string, unknown>).m1).toBeUndefined()
    })

    test('Delete removes a reminder of any status, an unreadable entry included', async () => {
        const { future } = await mixed()
        const garbage = (readSchedules(list()) as { items: ScheduleView[] }).items.find((view) => view.status === 'unreadable') as ScheduleView

        expect(await deleteRemind(future)).toEqual({ ok: true })
        expect(await deleteRemind(garbage)).toEqual({ ok: true })

        expect(list()).not.toContain(future.raw)
        expect(list()).not.toContain(42)
        expect(arms().f1).toBeUndefined()
        expect(await deleteRemind(future)).toMatchObject({ ok: false, reason: 'absent' })
    })
})

describe('cleanupNotified', () => {
    test('deletes readable items whose matched entry is notified and older than 30 days; keeps the rest as stored', async () => {
        const old = await seed(remindRaw('old', '2026-11-01', 9, 0), true)
        const recent = await seed(remindRaw('recent', '2026-11-20', 9, 0), true)
        const edited = await seed(remindRaw('edited', '2026-11-01', 9, 0), true)
        const missed = await seed(remindRaw('missed', '2026-11-01', 9, 0), true)
        const boundary = await seed(remindRaw('boundary', '2026-11-19', 9, 0), true)
        const raws = (id: string) => viewOf(id).raw as JsonObject
        const stale = ledgerFor(raws('edited'), 'notified', NOW - 40 * DAY_MS)
        mergeState({
            ledger: {
                old: ledgerFor(raws('old'), 'notified', NOW - 31 * DAY_MS),
                recent: ledgerFor(raws('recent'), 'notified', NOW - 29 * DAY_MS),
                edited: { ...stale, rev: 1 },
                missed: ledgerFor(raws('missed'), 'missed', NOW - 90 * DAY_MS, REMIND_MISSED_REASONS.appNotOpen),
                boundary: ledgerFor(raws('boundary'), 'notified', NOW - 30 * DAY_MS),
            },
        })

        expect(await cleanupNotified(deps())).toBe(1)

        expect(list()).not.toContain(old.raw)
        for (const kept of [recent, edited, missed, boundary]) {
            expect(list()).toContain(kept.raw)
        }
        expect(arms().old).toBeUndefined()
        expect((state().ledger as Record<string, unknown>).old).toBeUndefined()
    })

    test('an unreadable ledger member deletes nothing', async () => {
        const old = await seed(remindRaw('old', '2026-11-01', 9, 0), true)
        mergeState({ ledger: [] })

        expect(await cleanupNotified(deps())).toBe(0)
        expect(list()).toContain(old.raw)
    })
})

describe('the switch', () => {
    test('defaults to on; off only stops posting: arms and the list are kept and the reminder stays Upcoming', async () => {
        await seed(remindRaw('a', '2026-12-19', 12, 0), true)
        expect((await listRemind(deps())).switchOn).toBe(true)

        expect(await setSwitch(false)).toEqual({ ok: true })

        expect(state().remind).toEqual({ notify: false })
        expect(Object.keys(arms())).toEqual(['a'])
        const listing = await listRemind(deps())
        expect(listing.switchOn).toBe(false)
        expect(listing.entries[0].derived).toMatchObject({ kind: 'upcoming', remindersOff: true })
        expect(await setSwitch(true)).toEqual({ ok: true })
        expect((await readRemindSnapshot())).toMatchObject({ mode: 'ok', notify: true })
    })

    test('a remind member that is not an object is refused and kept', async () => {
        mergeState({ remind: 'weird' })

        expect(await setSwitch(false)).toMatchObject({ ok: false, reason: 'store-refused' })
        expect(state().remind).toBe('weird')
    })

    test('a stored `notify` of another type reads unreadable, not on', async () => {
        mergeState({ remind: { notify: 'no' } })

        const listing = await listRemind(deps())
        expect(listing.ledgerUnreadable).toBe(true)
    })
})

describe('the listing', () => {
    test('a page that cannot notify lists a future reminder as Listed only whatever its arm; it is Needs confirmation where it can and is unarmed', async () => {
        await seed(remindRaw('armed', '2026-12-19', 12, 0), true)
        await seed(remindRaw('bare', '2026-12-19', 13, 0), false)
        rig.can = { ok: false, reason: 'app' }
        const off = await listRemind(deps())
        expect(off.entries.map((entry) => entry.derived.kind)).toEqual(['listed', 'listed'])

        rig.can = { ok: true }
        const on = await listRemind(deps())
        expect(on.entries.map((entry) => entry.derived.kind)).toEqual(['upcoming', 'needs-confirmation'])
    })

    test('a past armed reminder due before this page life reads Missed; due after it, still Upcoming until the timer records it', async () => {
        await seed(remindRaw('early', '2026-12-19', 7, 0), true)
        await seed(remindRaw('late', '2026-12-19', 7, 59), true)
        setPageLifeStart(utc('2026-12-19T07:30:00Z'))
        const listing = await listRemind(deps())

        expect(listing.entries.map((entry) => entry.derived.kind)).toEqual(['missed', 'upcoming'])
    })

    test('a restored same-id item at another slot ignores the old ledger entry', async () => {
        const view = await seed(remindRaw('a', '2026-12-19', 7, 0), true)
        const stale = ledgerFor(view.raw as JsonObject, 'notified', NOW - 1000)
        mergeState({ ledger: { a: { ...stale, slot: '2026-12-18T07:00' } } })

        expect((await listRemind(deps())).entries[0].derived.kind).toBe('missed')
    })
})

type Answer = { status: number, body: Record<string, unknown> }
type Server = { list(): Answer, write(body: unknown): Answer, clear(): Answer, tick(): void }
type Push = { add(body: unknown, keyHash: string): Answer, publicKey(): Answer, reminderDevices(): unknown, hasStore(): boolean }

const requireCjs = createRequire(import.meta.url)
const SERVER_DIR = '../../../../../../server/node'
const { createPush } = requireCjs(`${SERVER_DIR}/push.cjs`) as { createPush(options: Record<string, unknown>): Push }
const { createPushReminders } = requireCjs(`${SERVER_DIR}/pushReminders.cjs`) as {
    createPushReminders(options: Record<string, unknown>): Server
}
const { createBrowser } = requireCjs('../../../../storage/tests/nodePushFake.cjs') as { createBrowser(): { p256dh: string, authText: string } }
const KEY = 'a'.repeat(64)

/**
 * A Node page over the server's real push and reminder modules. The mutants "Edit writes the store or the list before the put",
 * "delete goes on without asking", "delete anyway does not keep the id", "Edit uses the item's updatedAt plus 1 only", "only a
 * waiting entry counts as confirmed", "Edit judges on a view from before Save or falls back to the last one", "another
 * baseline counts as confirmed" and "a refusing store stops an Edit the server took" turn these red.
 */
describe('a Node page whose server sends reminders', () => {
    let dir: string
    let push: Push
    let server: Server
    let serverNow: number
    let sending: boolean
    let outcome: 'accepted' | 'off'
    let memory: FakeStorage
    let net: 'ok' | 'down' | 'read-down' | 'write-500'
    let onWrite: (body: { gone: string[], put: { id: string }[] }) => void
    let writes: { gone: string[], put: { id: string, rev: number }[] }[]

    const routeFetch = async (_path: string, init: RequestInit): Promise<Response> => {
        const read = init.method === 'GET'
        if (net === 'down' || (read && net === 'read-down')) {
            throw new TypeError('offline')
        }
        let answer: Answer
        if (read) {
            answer = server.list()
        } else if (net === 'write-500') {
            answer = { status: 500, body: { code: 'push-reminders-write-failed' } }
        } else {
            const body = JSON.parse(String(init.body)) as (typeof writes)[number]
            writes.push(body)
            onWrite(body)
            answer = server.write(body)
        }
        return { status: answer.status, text: async () => JSON.stringify(answer.body) } as unknown as Response
    }

    function addDevice(reminders = true, name = 'phone'): void {
        const browser = createBrowser()
        expect(push.add({
            key: push.publicKey().body.publicKey, endpoint: `https://push.test/send/${name}`, p256dh: browser.p256dh,
            auth: browser.authText, name, texts: { waiting: 'w', blocked: 'b' }, reminders,
        }, KEY).status).toBe(200)
    }

    const entries = (): Record<string, ServerItem> => Object.fromEntries(
        (server.list().body.items as ServerItem[]).map((item) => [item.id, item]))

    /** What another page of this server stored for `raw`. */
    async function serverHas(raw: JsonObject, more: { rev?: number, base?: string | null } = {}): Promise<void> {
        const put = remindPutOf(raw, await remindArmHash(raw), 'UTC')!
        const doc = server.list().body as { epoch: string }
        const answer = server.write({ epoch: doc.epoch, base: more.base === undefined ? null : more.base, put: [{ ...put, rev: more.rev ?? put.rev }] })
        expect(answer.status).toBe(200)
    }

    /** The server's timer at `at`, sending what is due with the given answer of the push services. */
    async function serverSends(answer: 'accepted' | 'off', at: number): Promise<void> {
        serverNow = at
        sending = true
        outcome = answer
        server.tick()
        await Promise.resolve()
        await Promise.resolve()
        sending = false
        serverNow = NOW
    }

    /** The listing once the server's last answer is no longer reused. */
    async function listed(extra: Partial<RemindDeps> = {}) {
        vi.advanceTimersByTime(11_000)
        return await listRemind(deps(extra))
    }
    const derived = async (id: string) => (await listed()).entries.find((entry) => entry.fields?.id === id)?.derived
    const item = (id: string) => viewOf(id).raw as JsonObject
    const http = () => installLocks(undefined)
    const keptKey = (id: string) => `risutanium.remind.gone.v1:${id}`
    const later = (id: string, text = `text ${id}`) => remindRaw(id, '2026-12-19', 9, 0, { text })
    const change = { text: 'changed', date: '2026-12-19', h: 11, m: 0 }

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
        vi.setSystemTime(NOW)
        dir = nodeFs.mkdtempSync(join(tmpdir(), 'risu-remind-press-'))
        serverNow = NOW
        sending = false
        outcome = 'accepted'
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
        memory = new FakeStorage()
        Object.defineProperty(globalThis, 'localStorage', { value: memory, configurable: true, writable: true })
        installLocks(new FakeTabLockManagerView(new FakeLockManagerCore(), 'A'))
        vi.stubGlobal('__NODE__', true)
        rig.kind = 'node'
        rig.pushCheck = 'on'
        rig.pushChecks = 0
        net = 'ok'
        onWrite = () => { }
        writes = []
        setNodeRunnerTransportForTests({ fetch: routeFetch, authHeader: async () => 'auth' })
        resetRemindServerForTests()
        resetRemindSyncForTests()
        activateStore2Save({ session: { kind: 'node', committer: {} }, lineage: { base: { line: 'l', stamp: null, seq: 1 } } } as unknown as Store2SaveContext)
    })

    afterEach(() => {
        resetRemindSyncForTests()
        resetRemindServerForTests()
        setNodeRunnerTransportForTests(null)
        vi.unstubAllGlobals()
        vi.useRealTimers()
        nodeFs.rmSync(dir, { recursive: true, force: true })
    })

    test('a page that cannot notify lists a reminder the server waits for as Upcoming', async () => {
        rig.can = { ok: false, reason: 'host' }
        addDevice()
        const view = await seed(later('a'), false)
        await serverHas(view.raw as JsonObject)

        expect(await derived('a')).toMatchObject({ kind: 'upcoming' })
    })

    test('a page without locks or subtle crypto confirms with the hash an https page computes, and keeps nothing here', async () => {
        addDevice()
        http()
        const subtle = globalThis.crypto.subtle
        Object.defineProperty(globalThis.crypto, 'subtle', { value: undefined, configurable: true })
        try {
            expect(await createRemind(INPUT, deps())).toEqual({ ok: true, id: 'id1', armed: false, duplicate: false })
        } finally {
            Object.defineProperty(globalThis.crypto, 'subtle', { value: subtle, configurable: true })
        }

        expect(entries().id1).toMatchObject({ state: 'waiting' })
        expect(entries().id1.hash).toBe(await remindArmHash(item('id1')))
        expect(memory.getItem(REMIND_NODE_KEY)).toBeNull()
    })

    test('an Edit puts first: the list and the arm are still the old ones while the server takes it', async () => {
        addDevice()
        const view = await seed(later('a'), true)
        const armBefore = memory.getItem(REMIND_NODE_KEY)
        const seen: { text: unknown, arm: string | null }[] = []
        onWrite = () => { seen.push({ text: item('a').text, arm: memory.getItem(REMIND_NODE_KEY) }) }

        expect(await editRemind(view, change, deps())).toEqual({ ok: true, armed: true, duplicate: false })

        expect(seen).toEqual([{ text: 'text a', arm: armBefore }])
        expect(item('a').text).toBe('changed')
        expect(memory.getItem(REMIND_NODE_KEY)).not.toBe(armBefore)
        expect(entries().a).toMatchObject({ rev: item('a').updatedAt, state: 'waiting' })
    })

    test('a put the server does not take leaves the list and the arm untouched and says so', async () => {
        addDevice()
        const view = await seed(later('a'), true)
        const armBefore = memory.getItem(REMIND_NODE_KEY)
        net = 'write-500'

        expect(await editRemind(view, change, deps())).toEqual({ ok: false, reason: 'server-failed' })

        expect(item('a').text).toBe('text a')
        expect(memory.getItem(REMIND_NODE_KEY)).toBe(armBefore)
    })

    test('an Edit of a reminder nobody confirmed changes the list only, and is refused while the server does not answer', async () => {
        addDevice()
        const view = await seed(later('a'), false)

        expect(await editRemind(view, change, deps())).toEqual({ ok: true, armed: false, duplicate: false })
        expect(writes).toEqual([])
        expect(item('a').text).toBe('changed')

        net = 'down'
        expect(await editRemind(viewOf('a'), { ...change, text: 'again' }, deps())).toEqual({ ok: false, reason: 'server-failed' })
        expect(item('a').text).toBe('changed')
    })

    test('a browser store that refuses after the accepted put does not stop the Edit', async () => {
        addDevice()
        const view = await seed(later('a'), true)
        onWrite = () => { memory.failSet = new Error('quota') }

        expect(await editRemind(view, change, deps())).toMatchObject({ ok: true, armed: false })

        expect(item('a').text).toBe('changed')
        expect(entries().a.rev).toBe(item('a').updatedAt)
    })

    test('an Edit is refused after a restore emptied the server list', async () => {
        addDevice()
        const view = await seed(later('a'), true)
        await listed()
        expect(server.clear().status).toBe(200)

        expect(await editRemind(view, change, deps())).toEqual({ ok: false, reason: 'server-replaced' })
        expect(item('a').text).toBe('text a')
    })

    test('Delete tells the server first; unreachable or failing, it asks and changes nothing', async () => {
        addDevice()
        const view = await seed(later('a'), true)
        await serverHas(view.raw as JsonObject)
        const armBefore = memory.getItem(REMIND_NODE_KEY)
        for (const failure of ['down', 'write-500'] as const) {
            await listed()
            net = failure
            expect(await deleteRemind(view)).toEqual({ ok: false, reason: 'server-not-told' })
            expect(list()).toHaveLength(1)
            expect(memory.getItem(REMIND_NODE_KEY)).toBe(armBefore)
            net = 'ok'
        }
        let listedThen = 0
        onWrite = () => { listedThen = list().length }

        expect(await deleteRemind(view)).toEqual({ ok: true })

        expect(listedThen).toBe(1)
        expect(list()).toEqual([])
        expect(entries().a.state).toBe('gone')
        expect(memory.getItem(keptKey('a'))).toBeNull()
    })

    test('Dismiss all tells the server first and asks as Delete does', async () => {
        addDevice()
        await seed(remindRaw('a', '2026-12-18', 9, 0), false)
        await seed(remindRaw('b', '2026-12-18', 10, 0), false)
        await listed()
        net = 'write-500'

        expect(await dismissAllMissed(2, deps())).toEqual({ ok: false, reason: 'server-not-told' })
        expect(list()).toHaveLength(2)
        net = 'ok'
        expect(await dismissAllMissed(2, deps())).toEqual({ ok: true, deleted: 2 })
        expect([entries().a.state, entries().b.state]).toEqual(['gone', 'gone'])
    })

    test('a creation the server does not take stays in the list and says so, and Turn on again sends it', async () => {
        addDevice()
        http()
        net = 'write-500'

        expect(await createRemind(INPUT, deps())).toEqual({ ok: true, id: 'id1', armed: false, duplicate: false, notSent: true })
        expect(list()).toHaveLength(1)
        expect(await derived('id1')).toMatchObject({ kind: 'needs-confirmation' })
        expect(await turnOnAgain(viewOf('id1'), deps())).toEqual({ ok: false, reason: 'server-failed' })

        net = 'ok'
        expect(await turnOnAgain(viewOf('id1'), deps())).toEqual({ ok: true })
        expect(entries().id1).toMatchObject({ state: 'waiting', rev: item('id1').updatedAt })
        expect(await derived('id1')).toMatchObject({ kind: 'upcoming' })
    })

    test('Turn on again the server does not take writes nothing here', async () => {
        addDevice()
        const view = await seed(later('a'), false)
        const armBefore = memory.getItem(REMIND_NODE_KEY)
        net = 'write-500'

        expect(await turnOnAgain(view, deps())).toEqual({ ok: false, reason: 'server-failed' })

        expect(memory.getItem(REMIND_NODE_KEY)).toBe(armBefore)
        expect(await derived('a')).toMatchObject({ kind: 'needs-confirmation' })
    })

    test('a creation while the server does not answer is not put and says so', async () => {
        addDevice()
        await listed()
        net = 'down'
        vi.advanceTimersByTime(11_000)

        expect(await createRemind(INPUT, deps())).toMatchObject({ ok: true, armed: true, notSent: true })
        expect(writes).toEqual([])
    })

    test('a server with no device and no entry: nothing is put, and a failed read leaves the states as they were', async () => {
        await seed(remindRaw('old', '2026-12-18', 9, 0), false)
        await seed(later('a'), false)
        rig.can = { ok: false, reason: 'host' }
        expect(await createRemind({ ...INPUT, h: 10 }, deps())).not.toHaveProperty('notSent')
        const before = (await listed()).entries.map((entry) => entry.derived)
        net = 'down'

        const after = await listed()

        expect(writes).toEqual([])
        expect(after.entries.map((entry) => entry.derived)).toEqual(before)
        expect(after.server).toEqual({ devices: [], push: false, unreadable: false })
    })

    test('the listing names the devices with reminders on, also after a failed read', async () => {
        addDevice(true, 'phone')
        addDevice(false, 'tablet')
        expect((await listed()).server).toEqual({ devices: ['phone'], push: true, unreadable: false })
        net = 'down'

        expect((await listed()).server).toEqual({ devices: ['phone'], push: true, unreadable: false })
    })

    test('a reminder the server sent is removed 30 days later, on a page without a browser store too', async () => {
        addDevice()
        http()
        const view = await seed(later('a'), false)
        await serverHas(view.raw as JsonObject)
        await serverSends('accepted', utc('2026-12-19T09:00:05Z'))
        const sentAt = entries().a.at
        clock.now = sentAt + 29 * DAY_MS
        expect(await cleanupNotified(deps())).toBe(0)

        clock.now = sentAt + 31 * DAY_MS
        vi.advanceTimersByTime(11_000)
        expect(await cleanupNotified(deps())).toBe(1)

        expect(list()).toEqual([])
        expect(entries().a.state).toBe('gone')
    })

    test('delete anyway removes, keeps the id and tells the server once it is back', async () => {
        addDevice()
        const view = await seed(later('a'), true)
        await serverHas(view.raw as JsonObject)
        net = 'down'
        expect(await deleteRemind(view)).toEqual({ ok: false, reason: 'server-not-told' })

        expect(await deleteRemind(view, { anyway: true })).toEqual({ ok: true })

        expect(list()).toEqual([])
        expect(memory.getItem(keptKey('a'))).not.toBeNull()
        await vi.advanceTimersByTimeAsync(1000)
        net = 'ok'
        await vi.advanceTimersByTimeAsync(61_000)
        await vi.waitFor(() => { expect(entries().a.state).toBe('gone') })
        expect(memory.getItem(keptKey('a'))).toBeNull()
    })

    test('with no good answer yet a delete asks; after one without devices it does not, and is kept all the same', async () => {
        const first = await seed(later('a'), true)
        net = 'down'
        expect(await deleteRemind(first)).toEqual({ ok: false, reason: 'server-not-told' })
        net = 'ok'
        await listed()
        net = 'down'

        expect(await deleteRemind(first)).toEqual({ ok: true })
        expect(memory.getItem(keptKey('a'))).not.toBeNull()
    })

    test('an Edit of an item the server has a newer version of makes the newest one, stored with the same updatedAt', async () => {
        addDevice()
        const view = await seed(later('a'), false)
        const newer = NOW + 100_000
        await serverHas(view.raw as JsonObject, { rev: newer })
        expect(await derived('a')).toMatchObject({ kind: 'listed', reason: 'changed' })

        expect(await editRemind(view, { text: 'text a', date: '2026-12-19', h: 9, m: 0 }, deps())).toMatchObject({ ok: true })

        expect(entries().a.rev).toBe(newer + 1)
        expect(item('a').updatedAt).toBe(newer + 1)
        expect(await derived('a')).toMatchObject({ kind: 'upcoming' })
    })

    test('a delete on the server is final: Edit is refused, Delete removes, no version is taken again', async () => {
        addDevice()
        const view = await seed(later('a'), true)
        await serverHas(view.raw as JsonObject)
        expect(server.write({ epoch: '', base: null, gone: ['a'] }).status).toBe(200)
        expect(await derived('a')).toMatchObject({ kind: 'listed', reason: 'deleted' })

        expect(await editRemind(view, change, deps())).toEqual({ ok: false, reason: 'server-deleted' })
        const put = remindPutOf(view.raw as JsonObject, await remindArmHash(view.raw), 'UTC')!
        expect(await putServerReminder({ ...put, rev: NOW * 2 })).toEqual({ ok: false, reason: 'gone' })
        expect(await deleteRemind(view)).toEqual({ ok: true })
        expect(list()).toEqual([])
    })

    test('a miss the server recorded stays Missed when the read fails, and Dismiss asks and then removes it', async () => {
        addDevice()
        const view = await seed(later('a'), false)
        await serverHas(view.raw as JsonObject)
        await serverSends('off', utc('2026-12-19T09:00:05Z'))
        clock.now = utc('2026-12-19T09:30:00Z')
        expect(await derived('a')).toMatchObject({ kind: 'missed', cause: 'server', reason: 'off' })
        net = 'down'
        expect(await derived('a')).toMatchObject({ kind: 'missed', cause: 'server' })

        expect(await dismissRemind(viewOf('a'), deps())).toEqual({ ok: false, reason: 'server-not-told' })
        expect(await deleteRemind(viewOf('a'), { anyway: true })).toEqual({ ok: true })
        expect(list()).toEqual([])
    })

    describe('Edit judges at Save, on a page without a browser store', () => {
        beforeEach(() => {
            addDevice()
            http()
        })

        async function editsInto(view: ScheduleView): Promise<void> {
            const before = entries().a.rev!
            expect(await editRemind(view, change, deps())).toEqual({ ok: true, armed: false, duplicate: false })
            expect(entries().a).toMatchObject({ state: 'waiting' })
            expect(entries().a.rev).toBeGreaterThan(before)
            expect(item('a').updatedAt).toBe(entries().a.rev)
        }

        test('a reminder the server holds as missed is put again', async () => {
            const view = await seed(later('a'), false)
            await serverHas(view.raw as JsonObject)
            await serverSends('off', utc('2026-12-19T09:00:05Z'))

            await editsInto(view)
        })

        test('one that was sent while the editor was open is put again', async () => {
            const view = await seed(later('a'), false)
            await serverHas(view.raw as JsonObject)
            expect(await derived('a')).toMatchObject({ kind: 'upcoming' })
            await serverSends('accepted', utc('2026-12-19T09:00:05Z'))

            await editsInto(view)
        })

        test('one confirmed on another page since the last answer is put', async () => {
            const view = await seed(later('a'), false)
            await listed()
            await serverHas(view.raw as JsonObject)

            await editsInto(view)
        })

        test('an entry of another baseline confirms nothing', async () => {
            const view = await seed(later('a'), false)
            await serverHas(view.raw as JsonObject, { base: 'before' })

            expect(await editRemind(view, change, deps())).toMatchObject({ ok: true })

            expect(writes).toEqual([])
            expect(item('a').text).toBe('changed')
        })

        test('with no answer at Save, an old view does not decide: refused, nothing put or written', async () => {
            const view = await seed(later('a'), false)
            await listed()
            net = 'read-down'

            expect(await editRemind(view, change, deps())).toEqual({ ok: false, reason: 'server-failed' })

            expect(writes).toEqual([])
            expect(item('a').text).toBe('text a')
        })
    })

    test('the switch stays as set when the server cannot be told, and says so', async () => {
        writePushMark({ id: 'd', key: 'k' })
        rig.pushCheck = 'later'

        expect(await setSwitch(false)).toEqual({ ok: false, reason: 'switch-not-told' })
        expect((await listed()).switchOn).toBe(false)

        rig.pushCheck = 'on'
        expect(await setSwitch(true)).toEqual({ ok: true })
        expect(rig.pushChecks).toBe(2)
    })
})
