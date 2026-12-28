// @vitest-environment happy-dom
/**
 * Confirm and Dismiss of a reminder card over the real list writer, the real conversation writer, the real state-file writer and
 * the real clear: R-T14 (Confirm at the cap), R-T42 and R-T48. The mutants "outcome before the item", "an arm failure still writes
 * the item", "Confirm checks only before the await", "no in-flight set", "the step-4 cap re-check removed", "the effective outcome
 * trusts the stored word" and "a restored confirmed card shown armed" turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'

const rig = vi.hoisted(() => ({
    kind: 'tauri' as 'tauri' | 'node' | 'none',
    store: null as unknown,
    can: { ok: true } as { ok: true, denied?: boolean } | { ok: false, reason: 'host' | 'app' },
    log: [] as string[],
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
vi.mock('../pageCanNotify', () => ({
    canNotify: () => rig.can,
    markNotificationThrew: () => { rig.can = { ok: false, reason: 'app' } },
}))
vi.mock('../scheduleStore', async (importOriginal) => {
    const original = await importOriginal<typeof import('../scheduleStore')>()
    return {
        ...original,
        createSchedule: (...args: Parameters<typeof original.createSchedule>) => {
            rig.log.push('item')
            return original.createSchedule(...args)
        },
    }
})
vi.mock('../../conversations/conversationStore', async (importOriginal) => {
    const original = await importOriginal<typeof import('../../conversations/conversationStore')>()
    return {
        ...original,
        writeReminderCardOutcome: (...args: Parameters<typeof original.writeReminderCardOutcome>) => {
            rig.log.push(`outcome:${args[3].state}`)
            return original.writeReminderCardOutcome(...args)
        },
    }
})
vi.mock('../remindStore', async (importOriginal) => {
    const original = await importOriginal<typeof import('../remindStore')>()
    return {
        ...original,
        writeRemindArm: (...args: Parameters<typeof original.writeRemindArm>) => {
            rig.log.push('arm')
            return original.writeRemindArm(...args)
        },
    }
})

import type { Database } from 'src/ts/storage/database.svelte'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import { resetStore2SaveForTest } from 'src/ts/storage/store2/saveActive'
import { DBState } from '../../../../stores.svelte'
import type { Conversation, Turn } from '../../conversations/conversationModel'
import { getSavedConversation, newConversationRecord, resetConversationWriter } from '../../conversations/conversationStore'
import { readReminderCards, type ReminderCard } from '../../conversations/reminderCards'
import {
    cardConfirmInFlight, confirmReminderCard, dismissReminderCard, readCardView, resetCardCommandsForTests, type CardRef,
} from '../remindCardCommands'
import { activateStore2Save } from 'src/ts/storage/store2/saveActive'
import { setNodeRunnerTransportForTests } from '../nodeRunnerTransport'
import { resetRemindServerForTests } from '../remindServer'
import { remindArmHash } from '../remindArm'
import type { RemindDeps } from '../remindCommands'
import { resetRemindRuntimeForTests, setPageLifeStart } from '../remindRuntime'
import { writeRemindArm } from '../remindStore'
import { makeArm } from '../scheduleArmHash'
import { readSchedules } from '../scheduleList'
import { createSchedule } from '../scheduleStore'
import { SCHEDULE_STATE_KEY, clearScheduleArmsForRestore, resetScheduleStateForTests } from '../scheduleState'
import { remindRaw, utc } from './remindFixtures'

const NOW = utc('2026-12-19T08:00:00Z')
const clock = { now: NOW }
let store: MemoryByteStore
const asked = vi.fn(async (): Promise<unknown> => 'granted')
const saved = vi.fn()

const deps = (extra: Partial<RemindDeps> & { requestSave?: () => void } = {}) => ({
    now: () => clock.now, zone: () => 'UTC', askPermission: asked, canNotify: () => rig.can, requestSave: saved, ...extra,
})

const enc = (text: string) => new TextEncoder().encode(text)
const dec = (bytes: Uint8Array | undefined) => (bytes === undefined ? undefined : new TextDecoder().decode(bytes))
const state = (): Record<string, unknown> => JSON.parse(dec(store.files.get(SCHEDULE_STATE_KEY)) ?? 'null') as Record<string, unknown>
const arms = (): Record<string, unknown> => ((state()?.arms ?? {}) as Record<string, unknown>)
const putState = (value: unknown) => store.files.set(SCHEDULE_STATE_KEY, enc(typeof value === 'string' ? value : JSON.stringify(value)))
const dbOf = () => DBState.db as unknown as { utilityConversations?: Conversation[], utilitySchedules?: unknown[] }
const items = () => {
    const read = readSchedules(dbOf().utilitySchedules)
    return read.kind === 'list' ? read.items : []
}
const itemIds = () => items().map((view) => (view.status === 'unreadable' ? '?' : view.envelope.id))

const card = (n: number, extra: Partial<ReminderCard> = {}): ReminderCard => ({
    n, reminderId: `rid-${n}`, text: `Call ${n}`, date: '2026-12-19', h: 9, m: 0, zone: 'UTC', state: 'pending', ...extra,
})
const turnOf = (id: string, role: 'user' | 'assistant', content: string, extra: Partial<Turn> = {}): Turn => ({ id, role, content, at: 1000, ...(role === 'assistant' ? { state: 'done' } : {}), ...extra })
const CONV = 'conv-1'
const ref = (n = 1): CardRef => ({ conversationId: CONV, turnId: 'a1', n })

function seedConversation(cards: ReminderCard[], member: unknown = { v: 1, items: cards }): void {
    dbOf().utilityConversations = [{
        id: CONV,
        record: newConversationRecord({ workspaceId: null, preset: null, firstText: 'hi', at: 1 }),
        turns: [turnOf('u1', 'user', 'hi'), turnOf('a1', 'assistant', 'ok', { reminderCards: member })],
    }]
}
const storedCards = (): ReminderCard[] => {
    const read = readReminderCards(getSavedConversation(CONV)!.turns[1])
    if (read.kind !== 'cards') {
        throw new Error('no readable cards')
    }
    return read.cards
}
const states = () => storedCards().map((item) => item.state)

async function seedItem(raw: JsonObject, armed: boolean): Promise<void> {
    expect(createSchedule(raw)).toEqual({ ok: true })
    if (armed) {
        const view = items().find((candidate) => candidate.status !== 'unreadable' && candidate.envelope.id === raw.id)!
        expect((await writeRemindArm(raw.id as string, makeArm((await remindArmHash(view.raw as JsonObject)) as string, NOW))).ok).toBe(true)
    }
}

/** Holds every state-file write until `open()`. */
function holdWrites(): { open: () => void } {
    const realWrite = store.write.bind(store)
    let open = () => { }
    const gate = new Promise<void>((resolve) => { open = resolve })
    store.write = async (key, bytes, condition) => {
        await gate
        return await realWrite(key, bytes, condition)
    }
    return { open }
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 10))

beforeEach(() => {
    store = createMemoryByteStore()
    rig.kind = 'tauri'
    rig.store = store
    rig.can = { ok: true }
    rig.log.length = 0
    clock.now = NOW
    asked.mockClear()
    saved.mockClear()
    DBState.db = {} as unknown as Database
    resetConversationWriter()
    resetCardCommandsForTests()
    resetScheduleStateForTests()
    resetRemindRuntimeForTests()
    setPageLifeStart(NOW)
    seedConversation([card(1)])
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    resetStore2SaveForTest()
    resetScheduleStateForTests()
    resetCardCommandsForTests()
    resetConversationWriter()
    vi.restoreAllMocks()
})

describe('R-T42 Confirm', () => {
    test('writes the arm, then the item with the card id, then the outcome, then asks for a save; the card reads confirmed', async () => {
        const result = await confirmReminderCard(ref(), undefined, deps())

        expect(result).toEqual({ ok: true, id: 'rid-1', armed: true, duplicate: false, outcomeWritten: true })
        expect(rig.log).toEqual(['arm', 'item', 'outcome:confirmed'])
        expect(itemIds()).toEqual(['rid-1'])
        expect(Object.keys(arms())).toEqual(['rid-1'])
        expect(storedCards()[0]).toMatchObject({ state: 'confirmed', decidedAt: NOW })
        expect(saved).toHaveBeenCalledTimes(1)
        expect(asked).toHaveBeenCalledTimes(1)
        expect(cardConfirmInFlight('rid-1')).toBe(false)
    })

    test('an arm failure writes nothing else: no item, the card stays pending, no save', async () => {
        store.failWrite = () => new Error('disk full')

        expect(await confirmReminderCard(ref(), undefined, deps())).toMatchObject({ ok: false, reason: 'arm-failed' })

        expect(itemIds()).toEqual([])
        expect(states()).toEqual(['pending'])
        expect(saved).not.toHaveBeenCalled()
        expect(rig.log).not.toContain('item')
        expect(cardConfirmInFlight('rid-1')).toBe(false)
    })

    test.each([
        ['unreadable bytes', '{nope'],
        ['a newer version', JSON.stringify({ v: 2, arms: {} })],
    ])('an arm store with %s is refused: nothing is written, the card stays pending', async (_name, bytes) => {
        putState(bytes)

        expect(await confirmReminderCard(ref(), undefined, deps())).toEqual({ ok: false, reason: 'arm-store-unreadable' })

        expect(dec(store.files.get(SCHEDULE_STATE_KEY))).toBe(bytes)
        expect(itemIds()).toEqual([])
        expect(states()).toEqual(['pending'])
        expect(rig.log).toEqual([])
    })

    test('a page with no arm store creates the item unarmed and still confirms the card', async () => {
        rig.kind = 'none'

        expect(await confirmReminderCard(ref(), undefined, deps())).toMatchObject({ ok: true, armed: false })

        expect(itemIds()).toEqual(['rid-1'])
        expect(states()).toEqual(['confirmed'])
    })

    test('a second Confirm while the first is in flight is refused before anything is written', async () => {
        const held = holdWrites()
        const first = confirmReminderCard(ref(), undefined, deps())
        await settle()
        expect(cardConfirmInFlight('rid-1')).toBe(true)

        expect(await confirmReminderCard(ref(), undefined, deps())).toEqual({ ok: false, reason: 'in-flight' })
        expect(asked).toHaveBeenCalledTimes(1)

        held.open()
        expect((await first).ok).toBe(true)
        expect(itemIds()).toEqual(['rid-1'])
        expect(cardConfirmInFlight('rid-1')).toBe(false)
    })

    test('with the in-flight set bypassed, two Confirms write one item and the loser writes no outcome', async () => {
        const held = holdWrites()
        const first = confirmReminderCard(ref(), undefined, deps())
        await settle()
        resetCardCommandsForTests()
        const second = confirmReminderCard(ref(), undefined, deps())
        await settle()
        held.open()
        const results = [await first, await second]

        expect(results.filter((result) => result.ok)).toHaveLength(1)
        expect(results.filter((result) => !result.ok)).toEqual([{ ok: false, reason: 'not-pending' }])
        expect(itemIds()).toEqual(['rid-1'])
        expect(rig.log.filter((entry) => entry === 'outcome:confirmed')).toHaveLength(1)
        expect(rig.log.filter((entry) => entry === 'item')).toHaveLength(1)
        expect(states()).toEqual(['confirmed'])
    })

    test('two cards confirmed together at 49 upcoming write one item: the cap is checked again in the final step', async () => {
        for (let index = 0; index < 49; index++) {
            await seedItem(remindRaw(`seed${index}`, '2026-12-25', 9, 0, { text: `seed ${index}` }), false)
        }
        seedConversation([card(1), card(2, { text: 'Second' })])
        const held = holdWrites()

        const both = Promise.all([confirmReminderCard(ref(1), undefined, deps()), confirmReminderCard(ref(2), undefined, deps())])
        await settle()
        held.open()
        const [one, two] = await both

        expect([one.ok, two.ok].filter(Boolean)).toHaveLength(1)
        const loser = one.ok ? two : one
        expect(loser).toMatchObject({ ok: false, reason: 'cap-reached' })
        expect(itemIds()).toHaveLength(50)
        expect(states().filter((value) => value === 'confirmed')).toHaveLength(1)
        expect(states().filter((value) => value === 'pending')).toHaveLength(1)
    })

    test('a time that passes during the await is refused: no item, no outcome, the card stays pending', async () => {
        const held = holdWrites()
        const pending = confirmReminderCard(ref(), undefined, deps())
        await settle()
        clock.now = utc('2026-12-19T09:00:30Z')
        held.open()

        expect(await pending).toMatchObject({ ok: false, reason: 'past' })

        expect(itemIds()).toEqual([])
        expect(states()).toEqual(['pending'])
        expect(rig.log).not.toContain('item')
    })

    test('a card answered during the await is not confirmed over: the re-read stored card decides', async () => {
        const held = holdWrites()
        const pending = confirmReminderCard(ref(), undefined, deps())
        await settle()
        expect(dismissReminderCard(ref(), deps())).toEqual({ ok: false, reason: 'in-flight' })
        seedConversation([card(1, { state: 'dismissed', decidedAt: 3 })])
        held.open()

        expect(await pending).toEqual({ ok: false, reason: 'not-pending' })

        expect(itemIds()).toEqual([])
        expect(states()).toEqual(['dismissed'])
    })

    test('a card that became unreadable during the await is not confirmed over: nothing is written', async () => {
        const held = holdWrites()
        const pending = confirmReminderCard(ref(), undefined, deps())
        await settle()
        seedConversation([card(1)], { v: 2, items: [card(1)] })
        held.open()

        const result = await pending

        expect(result).toEqual({ ok: false, reason: 'not-pending' })
        expect(itemIds()).toEqual([])
    })

    test('a stored pending card whose item exists reads confirmed; a stored confirmed card with no item reads removed', async () => {
        await seedItem(remindRaw('rid-1', '2026-12-19', 9, 0, { zone: 'UTC' }), true)
        const pendingView = await readCardView(storedCards()[0], deps())
        expect(pendingView.outcome).toBe('confirmed')

        seedConversation([card(1, { state: 'confirmed', decidedAt: 5 })])
        dbOf().utilitySchedules = []
        expect((await readCardView(storedCards()[0], deps())).outcome).toBe('confirmed-removed')
    })

    test('a card with an unreadable member is refused and never written', async () => {
        seedConversation([card(1)], { v: 2, items: [card(1)] })
        expect(await confirmReminderCard(ref(), undefined, deps())).toEqual({ ok: false, reason: 'unreadable' })
        expect(itemIds()).toEqual([])
        expect(getSavedConversation(CONV)!.turns[1].reminderCards).toEqual({ v: 2, items: [card(1)] })
    })

    test('Edit then Save confirms with the edited values, also for a card whose own time has passed', async () => {
        seedConversation([card(1, { date: '2026-12-18' })])
        expect(await confirmReminderCard(ref(), undefined, deps())).toEqual({ ok: false, reason: 'past' })

        const result = await confirmReminderCard(ref(), { text: 'Edited', date: '2026-12-20', h: 10, m: 15 }, deps())

        expect(result).toMatchObject({ ok: true, id: 'rid-1' })
        const view = items()[0]
        expect(view.status === 'readable' && (view.raw as JsonObject).text).toBe('Edited')
        expect(states()).toEqual(['confirmed'])
    })

    test('Dismiss writes the outcome only: no item, no arm, final', () => {
        expect(dismissReminderCard(ref(), deps())).toEqual({ ok: true })
        expect(states()).toEqual(['dismissed'])
        expect(itemIds()).toEqual([])
        expect(store.files.has(SCHEDULE_STATE_KEY)).toBe(false)
        expect(saved).toHaveBeenCalledTimes(1)
        expect(dismissReminderCard(ref(), deps())).toEqual({ ok: false, reason: 'not-pending' })
    })

    test('a dismissed or confirmed card cannot be confirmed again', async () => {
        expect((await confirmReminderCard(ref(), undefined, deps())).ok).toBe(true)
        expect(await confirmReminderCard(ref(), undefined, deps())).toEqual({ ok: false, reason: 'not-pending' })
        seedConversation([card(1, { state: 'dismissed', decidedAt: 3 })])
        dbOf().utilitySchedules = []
        expect(await confirmReminderCard(ref(), undefined, deps())).toEqual({ ok: false, reason: 'not-pending' })
    })
})

describe('R-T14 Confirm at the cap', () => {
    test('the 51st upcoming reminder is refused before the person is asked, counting unarmed and Listed only', async () => {
        for (let index = 0; index < 50; index++) {
            await seedItem(remindRaw(`seed${index}`, '2026-12-25', 9, 0, { text: `seed ${index}` }), index % 2 === 0)
        }
        rig.can = { ok: false, reason: 'host' }

        expect(await confirmReminderCard(ref(), undefined, deps())).toEqual({ ok: false, reason: 'cap-reached' })

        expect(asked).not.toHaveBeenCalled()
        expect(itemIds()).toHaveLength(50)
        expect(states()).toEqual(['pending'])
    })

    test('the 50th is confirmed', async () => {
        for (let index = 0; index < 49; index++) {
            await seedItem(remindRaw(`seed${index}`, '2026-12-25', 9, 0, { text: `seed ${index}` }), false)
        }

        expect((await confirmReminderCard(ref(), undefined, deps())).ok).toBe(true)
        expect(itemIds()).toHaveLength(50)
    })
})

describe('R-T48 a restored profile', () => {
    test('a card confirmed elsewhere whose item came back disarmed reads confirmed and needs turning on', async () => {
        seedConversation([card(1, { state: 'confirmed', decidedAt: 5 })])
        await seedItem(remindRaw('rid-1', '2026-12-19', 9, 0, { zone: 'UTC' }), true)
        const cleared = await clearScheduleArmsForRestore()
        expect(cleared.ok).toBe(true)
        if (cleared.ok) {
            cleared.release()
        }
        expect(arms()).toEqual({})

        const view = await readCardView(storedCards()[0], deps())

        expect(view.outcome).toBe('confirmed')
        expect(view.derived).toMatchObject({ kind: 'needs-confirmation' })
    })

    test('a pending restored card confirmed here arms here', async () => {
        const cleared = await clearScheduleArmsForRestore()
        if (cleared.ok) {
            cleared.release()
        }

        expect(await confirmReminderCard(ref(), undefined, deps())).toMatchObject({ ok: true, armed: true })

        expect(Object.keys(arms())).toEqual(['rid-1'])
        expect((await readCardView(storedCards()[0], deps())).derived).toMatchObject({ kind: 'upcoming' })
    })

    test('where the host cannot notify a confirmed card is listed only, never plain confirmed', async () => {
        await seedItem(remindRaw('rid-1', '2026-12-19', 9, 0, { zone: 'UTC' }), true)
        rig.can = { ok: false, reason: 'host' }

        const view = await readCardView(storedCards()[0], deps())

        expect(view.outcome).toBe('confirmed')
        expect(view.listedOnly).toBe(true)
        expect(view.derived).toMatchObject({ kind: 'listed', reason: 'host' })

        rig.can = { ok: true }
        expect((await readCardView(storedCards()[0], deps())).listedOnly).toBe(false)
    })
})

describe('Confirm on a Node page whose server does not take the put', () => {
    afterEach(() => {
        setNodeRunnerTransportForTests(null)
        resetRemindServerForTests()
        vi.unstubAllGlobals()
    })

    test('the card is confirmed, the result says the server did not confirm it', async () => {
        vi.stubGlobal('__NODE__', true)
        activateStore2Save({ session: { kind: 'node', committer: {} }, lineage: { base: { line: 'l', stamp: null, seq: 1 } } } as never)
        const view = { state: 'ok', epoch: '', devices: [{ id: 'd', name: 'phone', reminders: true }], items: [] }
        setNodeRunnerTransportForTests({
            authHeader: async () => 'auth',
            fetch: async (_path, init) => ({
                status: init.method === 'GET' ? 200 : 500, text: async () => JSON.stringify(init.method === 'GET' ? view : {}),
            }) as unknown as Response,
        })

        expect(await confirmReminderCard(ref(), undefined, deps())).toMatchObject({ ok: true, outcomeWritten: true, notSent: true })
        expect(states()).toEqual(['confirmed'])
        expect(itemIds()).toEqual(['rid-1'])
    })
})
