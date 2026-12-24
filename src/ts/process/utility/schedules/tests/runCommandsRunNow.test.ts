// @vitest-environment jsdom

/**
 * T14 (listing rows), T15, T15b, T16, T16b, T17 to T21: Run now over the real commands, list, state-file claim port and report
 * store with a memory byte store behind the state file, and a scripted `send`. These are new tests: they fail before the change
 * only because the API is absent, and the mutants decide their worth. The send is a stand-in for `sendUtility`; a passing test
 * says nothing about the conversation engine or the host.
 *
 * The mutants this file kills: the record before the send (M13), no fresh check (M14), `prior` or a failed entry offered (M15),
 * no item guard (M11), no `pending` key (M12) or a key that is never removed, the record written when the send was refused.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { SendResult } from '../../utilityConversation.svelte'
import { rig } from './scheduledRunRig'

const boot = vi.hoisted(() => ({ active: null as null | { kind: 'native' | 'state-file', port: unknown } }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('../scheduledRunBoot', () => ({
    startScheduledRunsIfOn: async () => true,
    activeClaimPort: () => boot.active,
    runNowPort: () => boot.active === null ? null : boot.active.port,
}))
vi.mock('../../../request/request', () => ({ requestChatDataMain: rig.request, requestChatData: rig.outer }))
vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../../../globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../globalApi.svelte')>()),
    afterNextSaveCommit: vi.fn(),
    getCommittedSaveMarkCount: vi.fn(() => 0),
    getSaveMarkCount: vi.fn(() => 0),
    isSavingStopped: vi.fn(() => false),
    onSavingStopped: vi.fn(() => () => {}),
    requestSaveNow: vi.fn(),
}))
vi.mock('../../../../storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../storage/store2/saveLoop')>()),
    isSaveLoopStopped: () => rig.stopped,
    isSaveLoopParked: () => rig.parked,
}))
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))

import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { DBState } from '../../../../stores.svelte'
import { createRun, listRuns, runNow, type RunDeps } from '../runCommands'
import { buildRemindItem } from '../remindRule'
import { recordPatch } from '../remindLedger'
import { createStateFileClaimPort, type ScheduleClaimPort } from '../scheduleClaimPort'
import type { ScheduleOwner } from '../scheduleLedger'
import { createStateFileReportStore } from '../scheduleReportStore'
import { runNowEligibility, type RunNowTarget } from '../scheduleRunNow'
import { clearScheduleArmsForRestore, patchScheduleState, resetScheduleStateForTests } from '../scheduleState'
import { createSchedule } from '../scheduleStore'
import { NOW, buildWorld, fileOf, listOf, putFile, runRaw, stateWrites, type World } from './runCommandsFixture'
import { resetNodeScheduleForTests, setNodeScheduleTransportForTests } from '../scheduleStateNode'

/** A Node page whose server has no schedule state: the Node backend answers `unsupported` and a Node restore clear has nothing to clear. */
const NO_SCHEDULE_SERVER = { fetch: async () => new Response('{}', { status: 200 }), authHeader: async () => 'auth', sleep: async () => { } }

const OWNER: ScheduleOwner = { host: 'desktop', incarnation: 'inc-1', instance: 'ins-1' }
const S1 = { slot: '2026-12-19T11:59', slotAt: NOW - 60_000 }
const S2 = { slot: '2026-12-19T11:59:30', slotAt: NOW - 30_000 }
const INPUT = { conversationId: 'c1', text: 'Check the plants', h: 13, m: 0, repeat: { kind: 'daily' } as const }
const SENT: SendResult = { status: 'sent', saved: true }

let world: World
let port: ScheduleClaimPort
let ids = 0
const deps = (): Partial<RunDeps> => ({ now: () => NOW, zone: () => 'UTC', newId: () => `run${++ids}` })

type Stored = { ledger?: Record<string, Record<string, unknown>>, day?: Record<string, unknown>, runs?: Record<string, unknown> }
const stored = (): Stored => fileOf(world) as Stored
const entryNow = (id = 'run1') => stored().ledger?.[id]

function target(extra: Partial<RunNowTarget> = {}): RunNowTarget {
    return { id: 'run1', conversationId: 'c1', text: 'Check the plants', ...S1, state: 'missed', reason: 'late', ...extra }
}

async function recorded(slotRef: { slot: string, slotAt: number }, state: 'missed' | 'skipped' = 'missed', reason = 'late', id = 'run1'): Promise<void> {
    const result = await port.recordOutcome({ id, ...slotRef, state, reason })
    if (result.ok === false) {
        throw new Error(`recordOutcome refused: ${result.reason}`)
    }
}

function gate(): { promise: Promise<void>, open: () => void } {
    let open!: () => void
    const promise = new Promise<void>((resolve) => { open = resolve })
    return { promise, open }
}

beforeEach(async () => {
    world = buildWorld()
    ids = 0
    resetNodeScheduleForTests()
    setNodeScheduleTransportForTests(NO_SCHEDULE_SERVER)
    setPageStorageMode({ kind: 'store2' })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    port = createStateFileClaimPort({ now: () => NOW, owner: OWNER })
    boot.active = { kind: 'state-file', port }
    expect(await createRun(INPUT, deps())).toMatchObject({ ok: true })
    putFile(world, { ...stored(), runs: { on: true }, day: { date: '2026-12-19', runs: 2, tokens: 50 } })
})

afterEach(() => {
    boot.active = null
    resetNodeScheduleForTests()
    resetScheduleStateForTests()
    vi.restoreAllMocks()
})

describe('T19 the send, then the record', () => {
    test('one send, then the entry is done by-you; pause, arm, day and caps stay', async () => {
        await recorded(S1)
        const before = stored()
        const send = vi.fn(async (): Promise<SendResult> => {
            expect(entryNow()).toMatchObject({ state: 'missed' })
            return SENT
        })

        await expect(runNow(target(), send)).resolves.toEqual({ ok: true, already: false })

        expect(send).toHaveBeenCalledTimes(1)
        expect(entryNow()).toMatchObject({ slot: S1.slot, state: 'done', reason: 'by-you', at: NOW })
        expect(stored().day).toEqual(before.day)
        expect(fileOf(world).arms).toEqual((before as Record<string, unknown>).arms)
        expect(stored().runs).toEqual({ on: true })
    })

    test('a skipped paused entry is run and recorded', async () => {
        await recorded(S1, 'skipped', 'paused')
        await expect(runNow(target({ state: 'skipped', reason: 'paused' }), async () => SENT)).resolves.toEqual({ ok: true, already: false })
        expect(entryNow()).toMatchObject({ state: 'done', reason: 'by-you' })
    })

    test('S6 with the switch off the record is still written and the day is unchanged', async () => {
        await recorded(S1)
        putFile(world, { ...stored(), runs: { on: false } })
        const day = JSON.stringify(stored().day)
        await expect(runNow(target(), async () => SENT)).resolves.toEqual({ ok: true, already: false })
        expect(entryNow()).toMatchObject({ state: 'done', reason: 'by-you' })
        expect(JSON.stringify(stored().day)).toBe(day)
        expect(stored().runs).toEqual({ on: false })
    })

    test('S5 a stale list after the record: the second tap is already-done and sends nothing', async () => {
        await recorded(S1)
        await runNow(target(), async () => SENT)
        const send = vi.fn(async () => SENT)
        await expect(runNow(target(), send)).resolves.toEqual({ ok: false, sent: false, reason: 'already-done' })
        expect(send).not.toHaveBeenCalled()
    })

    test('S7 an unshown earlier outcome is still reported after the newest is run', async () => {
        await recorded(S1)
        await recorded(S2)
        await runNow(target({ ...S2 }), async () => SENT)
        const read = await createStateFileReportStore().unreported(['run1'])
        expect(read).toEqual({ ok: true, reports: [expect.objectContaining({ slot: S1.slot, state: 'missed' })] })
    })
})

describe('T15 a send that did not store the message leaves everything as it was', () => {
    test.each<[string, () => Promise<SendResult | null>, SendResult | null]>([
        ['refused', async () => ({ status: 'refused', reason: 'busy', message: 'Wait' } as SendResult), { status: 'refused', reason: 'busy', message: 'Wait' } as SendResult],
        ['null (the conversation did not open)', async () => null, null],
        ['throwing', async () => { throw new Error('boom') }, null],
    ])('a %s send: not-sent, no write, still offered', async (_name, send, shown) => {
        await recorded(S1)
        const writes = stateWrites(world)
        const bytes = JSON.stringify(stored())
        await expect(runNow(target(), send)).resolves.toEqual({ ok: false, sent: false, reason: 'not-sent', send: shown })
        expect(stateWrites(world)).toBe(writes)
        expect(JSON.stringify(stored())).toBe(bytes)
        const listed = await listRuns(deps())
        expect(runNowEligibility(listed.entries.find((entry) => entry.view.status !== 'unreadable' && entry.view.envelope.id === 'run1')!)).toMatchObject({ ok: true })
    })

    test('T15b a stored message counts as sent and is recorded whatever becomes of the reply', async () => {
        await recorded(S1)
        // `sendUtility` resolves `sent` once the user turn is stored, whatever becomes of the reply.
        await expect(runNow(target(), async () => ({ status: 'sent', saved: true }))).resolves.toEqual({ ok: true, already: false })
        expect(entryNow()).toMatchObject({ state: 'done', reason: 'by-you' })
    })

    test('T15c a send that stored no turn is not recorded and leaves the run offered', async () => {
        await recorded(S1)
        const writes = stateWrites(world)
        const unsaved: SendResult = { status: 'sent', saved: false, notice: 'declined' }
        await expect(runNow(target(), async () => unsaved)).resolves.toEqual({ ok: false, sent: false, reason: 'not-sent', send: unsaved })
        expect(stateWrites(world)).toBe(writes)
        expect(entryNow()).toMatchObject({ state: 'missed' })
    })
})

describe('T16 one send per slot at a time', () => {
    test('a second tap while the first send is in flight is pending and sends nothing', async () => {
        await recorded(S1)
        const held = gate()
        const first = vi.fn(async () => { await held.promise; return SENT })
        const second = vi.fn(async () => SENT)
        const running = runNow(target(), first)
        await Promise.resolve()
        await expect(runNow(target(), second)).resolves.toEqual({ ok: false, sent: false, reason: 'pending' })
        expect(second).not.toHaveBeenCalled()
        held.open()
        await expect(running).resolves.toEqual({ ok: true, already: false })
        expect(first).toHaveBeenCalledTimes(1)
    })

    test('T16b a retry after a refused or a throwing send proceeds', async () => {
        await recorded(S1)
        await runNow(target(), async () => ({ status: 'refused', reason: 'busy', message: 'Wait' } as SendResult))
        await runNow(target(), async () => { throw new Error('boom') })
        const send = vi.fn(async () => SENT)
        await expect(runNow(target(), send)).resolves.toEqual({ ok: true, already: false })
        expect(send).toHaveBeenCalledTimes(1)
    })
})

describe('T17 the fresh check before the send', () => {
    test('S4 a newer slot written after the list: resolved, no send, no write', async () => {
        await recorded(S1)
        await recorded(S2)
        const writes = stateWrites(world)
        const send = vi.fn(async () => SENT)
        await expect(runNow(target(), send)).resolves.toEqual({ ok: false, sent: false, reason: 'resolved' })
        expect(send).not.toHaveBeenCalled()
        expect(stateWrites(world)).toBe(writes)
    })

    test('an entry that no longer matches (another state, or none) is changed, no send', async () => {
        const send = vi.fn(async () => SENT)
        await expect(runNow(target(), send)).resolves.toEqual({ ok: false, sent: false, reason: 'changed' })
        await recorded(S1, 'missed', 'late')
        await expect(runNow(target({ state: 'skipped', reason: 'paused' }), send)).resolves.toEqual({ ok: false, sent: false, reason: 'changed' })
        await expect(runNow(target({ reason: 'busy' }), send)).resolves.toEqual({ ok: false, sent: false, reason: 'changed' })
        expect(send).not.toHaveBeenCalled()
    })
})

describe('T18 only a readable run item of that conversation is run', () => {
    test('S10 a reminder id with a missed ledger entry is absent: no send, no write', async () => {
        createSchedule(buildRemindItem({ id: 'rem', conversationId: 'c1', date: '2026-12-25', h: 9, m: 0, zone: 'UTC', text: 'remind', now: NOW }))
        await patchScheduleState((state) => ({
            patch: recordPatch(state, 'rem', { slot: S1.slot, slotAt: S1.slotAt, rev: NOW, state: 'missed', reason: 'reminders off', at: NOW }).patch, result: null,
        }))
        const writes = stateWrites(world)
        const send = vi.fn(async () => SENT)
        await expect(runNow(target({ id: 'rem', reason: 'reminders off' }), send)).resolves.toEqual({ ok: false, sent: false, reason: 'absent' })
        expect(send).not.toHaveBeenCalled()
        expect(stateWrites(world)).toBe(writes)
    })

    test('a deleted run, an inert run and another conversation are absent', async () => {
        await recorded(S1)
        await recorded(S1, 'missed', 'late', 'gone')
        const inert = { ...runRaw('inert', 'c1'), trigger: { kind: 'elsewhere' } }
        ;(DBState.db as unknown as { utilitySchedules: unknown[] }).utilitySchedules = [...listOf(), inert]
        await recorded(S1, 'missed', 'late', 'inert')
        const send = vi.fn(async () => SENT)
        await expect(runNow(target({ id: 'gone' }), send)).resolves.toEqual({ ok: false, sent: false, reason: 'absent' })
        await expect(runNow(target({ id: 'inert' }), send)).resolves.toEqual({ ok: false, sent: false, reason: 'absent' })
        await expect(runNow(target({ conversationId: 'c2' }), send)).resolves.toEqual({ ok: false, sent: false, reason: 'absent' })
        expect(send).not.toHaveBeenCalled()
    })
})

describe('the port is needed and readable before the send', () => {
    test('no active port is not-ready', async () => {
        boot.active = null
        const send = vi.fn(async () => SENT)
        await expect(runNow(target(), send)).resolves.toEqual({ ok: false, sent: false, reason: 'not-ready' })
        expect(send).not.toHaveBeenCalled()
    })

    test('a seal, an unreadable file and a store that is not Tauri are refused before the send', async () => {
        await recorded(S1)
        const send = vi.fn(async () => SENT)
        const clear = await clearScheduleArmsForRestore()
        await expect(runNow(target(), send)).resolves.toEqual({ ok: false, sent: false, reason: 'sealed' })
        if (clear.ok) {
            clear.release()
        }
        rig.kind = 'node'
        await expect(runNow(target(), send)).resolves.toEqual({ ok: false, sent: false, reason: 'unsupported' })
        rig.kind = 'tauri'
        putFile(world, '{ not json')
        await expect(runNow(target(), send)).resolves.toEqual({ ok: false, sent: false, reason: 'state-unreadable' })
        expect(send).not.toHaveBeenCalled()
    })
})

describe('T20 and T21 the record after the send', () => {
    test('T20 a seal that stands after the send is refused, nothing written, and the message counts as sent', async () => {
        await recorded(S1)
        let clearing: ReturnType<typeof clearScheduleArmsForRestore> | null = null
        const result = await runNow(target(), async () => {
            clearing = clearScheduleArmsForRestore()
            return SENT
        })
        expect(result).toEqual({ ok: false, sent: true, reason: 'not-recorded', code: 'sealed' })
        const clear = await clearing!
        if (clear.ok) {
            clear.release()
        }
        expect(entryNow()).toMatchObject({ state: 'missed', reason: 'late' })
    })

    test('T20 a record the port refuses after the send is not-recorded with the port code', async () => {
        await recorded(S1)
        const result = await runNow(target(), async () => {
            await patchScheduleState(() => ({ patch: { set: { ledger: { run1: { slot: S1.slot, slotAt: S1.slotAt, state: 'failed', reason: 'interrupted', at: NOW } } } }, result: null }))
            return SENT
        })
        expect(result).toEqual({ ok: false, sent: true, reason: 'not-recorded', code: 'changed' })
    })

    test('T21 a newer slot recorded during the reply: resolved after the send, the entry is unchanged', async () => {
        await recorded(S1)
        const result = await runNow(target(), async () => {
            await recorded(S2, 'missed', 'busy')
            return SENT
        })
        expect(result).toEqual({ ok: false, sent: true, reason: 'not-recorded', code: 'resolved' })
        expect(entryNow()).toMatchObject({ slot: S2.slot, state: 'missed', reason: 'busy' })
    })
})

describe('T14 the listing decides what is offered', () => {
    async function offered(id = 'run1') {
        const listing = await listRuns(deps())
        return runNowEligibility(listing.entries.find((entry) => entry.view.status !== 'unreadable' && entry.view.envelope.id === id)!)
    }

    test('a missed newest entry is offered, with the target the command takes', async () => {
        await recorded(S1)
        expect(await offered()).toEqual({ ok: true, target: target() })
    })

    test('a skipped reason outside the ruling and a failed entry are not offered', async () => {
        await recorded(S1, 'skipped', 'conversation')
        expect(await offered()).toEqual({ ok: false, reason: 'not-offered' })
        putFile(world, { ...stored(), ledger: { run1: { ...S1, state: 'failed', reason: 'interrupted', at: NOW } } })
        expect(await offered()).toEqual({ ok: false, reason: 'not-offered' })
    })

    test('an unshown prior is never offered: only the newest entry is', async () => {
        await recorded(S1)
        await recorded(S2, 'skipped', 'conversation')
        expect(await offered()).toEqual({ ok: false, reason: 'not-offered' })
    })

    test('a done-by-you entry is already-done, no entry or an entry that is not a run entry is no-entry', async () => {
        await recorded(S1)
        await runNow(target(), async () => SENT)
        expect(await offered()).toEqual({ ok: false, reason: 'already-done' })
        putFile(world, { ...stored(), ledger: { run1: 'junk' } })
        expect(await offered()).toEqual({ ok: false, reason: 'no-entry' })
        putFile(world, { ...stored(), ledger: {} })
        expect(await offered()).toEqual({ ok: false, reason: 'no-entry' })
    })

    test('a run whose conversation is gone and a run this build does not read are refused', async () => {
        createSchedule(runRaw('lost', 'no-such-conversation'))
        expect(await offered('lost')).toEqual({ ok: false, reason: 'conversation-gone' })
        const inert = { ...runRaw('inert', 'c1'), trigger: { kind: 'elsewhere' } }
        ;(DBState.db as unknown as { utilitySchedules: unknown[] }).utilitySchedules = [...listOf(), inert]
        expect(await offered('inert')).toEqual({ ok: false, reason: 'unreadable' })
    })
})
