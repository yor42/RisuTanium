// @vitest-environment jsdom

/**
 * The page runner of scheduled runs, the remediation rows of Gate 2 rounds 1 and 2. REAL: the runner, the claim port over the state chain, the
 * conversation engine and writer, the run registry. MOCKED: the byte store (a memory store), the model request, `DBState`
 * (a plain object), the save loop (a fake) and the clock, zone and visibility (seams).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig } from './scheduledRunRig'

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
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
// A known context window, so the static checks reach the prompt estimate (the one await before a claim).
vi.mock('../../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: () => 128_000,
}))
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))

import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { inFlightKinds, resetInFlightForTest } from '../../../inFlightWork'
import { DBState } from '../../../../stores.svelte'
import type { UsageSinkEntry } from '../../../../usage/usageCapture'
import type { TaskPreset } from '../../taskPreset'
import { appendUserTurn, getSavedConversation } from '../../conversations/conversationStore'
import { addUsageTo } from '../../utilityConversation.svelte'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { makeArm, scheduleArmHash } from '../scheduleArmHash'
import type { ScheduleClaimPort } from '../scheduleClaimPort'
import { abortScheduledRunsForRestore } from '../scheduleClaimRegistry'
import { readSchedules, type ScheduleView } from '../scheduleList'
import { disarmSchedulesForRestore } from '../scheduleRestoreClear'
import { scheduleRunModel } from '../scheduleRunTarget'
import { createScheduledRunner, type ScheduledRunner } from '../scheduledRun'
import { createSchedule, setSchedulePaused, updateSchedule } from '../scheduleStore'
import { clearScheduleArmsForRestore } from '../scheduleState'
import { CONVERSATION_ID, ITEM_ID, NOW, SLOT_AT, flush, setup, streamOf, until, type Harness } from './scheduledRunHarness'

let h: Harness
let extra: ScheduledRunner | null = null

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
    resetInFlightForTest()
})

afterEach(() => {
    h?.runner.stop()
    extra?.stop()
    extra = null
    abortAllUtilityRuns()
    vi.restoreAllMocks()
})

type Arg = { usageSink?: (entry: UsageSinkEntry) => void }
const spend = (arg: Arg, tokens: number): void => {
    arg.usageSink?.({ modelKey: 'm', reported: { input: tokens, output: 0, cacheRead: 0, cacheWrite: 0 }, estimated: null })
}
const day = () => h.file().day as { tokens: number, runs: number } | undefined
const transientAfter = (tokens: number) => async (arg: Arg) => {
    spend(arg, tokens)
    return { type: 'fail', result: 'x', failByServerError: true }
}
const stateWrites = () => (h.store.writes as string[]).filter((key) => key.includes('schedule-state')).length
/** The runner over `h.seams` with some port methods replaced. */
const withPort = (replace: Partial<ScheduleClaimPort>): ScheduledRunner => {
    extra = createScheduledRunner({ ...h.seams, port: { ...h.port, ...replace } })
    return extra
}
const dropSched = (): void => {
    const saved = getSavedConversation(CONVERSATION_ID)!
    ;(saved.turns.at(-1) as { sched?: unknown }).sched = undefined
}

describe('F1: a retry that a noteAttempt carried is not carried again at the settle', () => {
    test('a Stop while noteAttempt is in flight leaves the first attempt in the day once', async () => {
        h = await setup()
        rig.request.mockImplementation(transientAfter(100))
        await withPort({
            noteAttempt: async (ticket, n, used) => {
                const result = await h.port.noteAttempt(ticket, n, used)
                abortAllUtilityRuns()
                return result
            },
        }).trigger()
        expect(rig.request).toHaveBeenCalledTimes(1)
        expect(day()?.tokens).toBe(100)
    })
})

describe('F2: a changed sched turn is reported as such, and a reply is never attached after it', () => {
    test('the sched mark removed during noteAttempt gives failed conversation changed with the tokens once', async () => {
        h = await setup()
        rig.request.mockImplementation(transientAfter(100))
        await withPort({
            noteAttempt: async (ticket, n, used) => {
                const result = await h.port.noteAttempt(ticket, n, used)
                dropSched()
                return result
            },
        }).trigger()
        expect(day()?.tokens).toBe(100)
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'conversation changed' })
    })

    test('the sched mark removed during the retry delay gives failed conversation changed', async () => {
        h = await setup()
        rig.request.mockImplementation(transientAfter(100))
        h.seams.sleep = async () => { dropSched() }
        await h.runner.trigger()
        expect(rig.request).toHaveBeenCalledTimes(1)
        expect(day()?.tokens).toBe(100)
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'conversation changed' })
    })

    test('a turn another writer appends during the request: nothing is stored, failed conversation changed', async () => {
        h = await setup()
        rig.request.mockImplementation(async () => {
            appendUserTurn(CONVERSATION_ID, { id: 'u9', role: 'user', content: 'meanwhile', at: NOW }, null)
            return streamOf(['reply'])
        })
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'conversation changed' })
        expect(getSavedConversation(CONVERSATION_ID)!.turns.map((turn) => turn.role)).toEqual(['user', 'assistant', 'user', 'user'])
    })
})

describe('F3: the item is re-read right before the claim', () => {
    /** Two armed items due in one pass; change runs once, while the first item's request is pending. */
    async function twoItems(change: (view: ScheduleView) => unknown): Promise<string[]> {
        h = await setup()
        const db = DBState.db
        expect(createSchedule({
            v: 1, id: 'r2', action: 'run', target: { kind: 'utility', conversationId: CONVERSATION_ID },
            trigger: { kind: 'wall', time: { h: 11, m: 56 }, repeat: { kind: 'daily' } }, run: { presetId: 'p1' }, text: 'second',
            createdAt: NOW - 2 * 86_400_000, updatedAt: NOW - 2 * 86_400_000,
        }).ok).toBe(true)
        const model = scheduleRunModel(db, (db.taskPresets as TaskPreset[])[0])
        const items = db.utilitySchedules as unknown[]
        const armed = (hash: string | null) => makeArm(hash as string, NOW - 3 * 3_600_000)
        h.put({ v: 1, runs: { on: true }, arms: { [ITEM_ID]: armed(await scheduleArmHash(items[0], model)), r2: armed(await scheduleArmHash(items[1], model)) } })
        const claimed: string[] = []
        let first = true
        rig.request.mockImplementation(async () => {
            if (first) {
                first = false
                const list = readSchedules(DBState.db.utilitySchedules)
                const view = list.kind === 'list' ? list.items.find((v) => v.status !== 'unreadable' && v.envelope.id === 'r2') : undefined
                expect(view).toBeDefined()
                expect(change(view!)).toEqual({ ok: true })
            }
            return streamOf(['reply'])
        })
        await withPort({ claim: async (args) => { claimed.push(args.id); return await h.port.claim(args) } }).trigger()
        return claimed
    }

    test('an item paused while an earlier item of the same pass runs is never claimed, and is skipped paused in the same trigger', async () => {
        const claimed = await twoItems((view) => setSchedulePaused(view, true))
        expect(claimed).toEqual([ITEM_ID])
        expect(rig.request).toHaveBeenCalledTimes(1)
        expect(day()?.runs).toBe(1)
        expect((h.file().ledger as Record<string, unknown>).r2).toMatchObject({ state: 'skipped', reason: 'paused' })
    })

    test('an item edited in that window is never claimed either', async () => {
        const claimed = await twoItems((view) => updateSchedule(view, (copy) => { copy.text = 'edited' }, NOW))
        expect(claimed).toEqual([ITEM_ID])
        expect(day()?.runs).toBe(1)
    })
})

describe('F3: an item that changes while its own static checks await', () => {
    /** The item changes inside the prompt estimate, the one await between the pass's read and the claim. */
    async function changedDuringEstimate(change: (view: ScheduleView) => unknown): Promise<{ claimed: string[], estimates: number }> {
        h = await setup()
        rig.request.mockImplementation(async () => streamOf(['reply']))
        const out = { claimed: [] as string[], estimates: 0 }
        h.seams.estimate = async () => {
            out.estimates += 1
            if (out.estimates === 1) {
                const list = readSchedules(DBState.db.utilitySchedules)
                const view = list.kind === 'list' ? list.items.find((v) => v.status !== 'unreadable' && v.envelope.id === ITEM_ID) : undefined
                expect(change(view!)).toEqual({ ok: true })
            }
            return 0
        }
        await withPort({ claim: async (args) => { out.claimed.push(args.id); return await h.port.claim(args) } }).trigger()
        return out
    }

    test('paused there: no claim, no request, and the fresh pass records skipped paused', async () => {
        const out = await changedDuringEstimate((view) => setSchedulePaused(view, true))
        expect(out.estimates).toBeGreaterThanOrEqual(1)
        expect(out.claimed).toEqual([])
        expect(rig.request).not.toHaveBeenCalled()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'paused' })
    })

    test('edited there: the stale arm hash is never claimed, so no run and no day count (the fresh pass records needs-confirmation)', async () => {
        const out = await changedDuringEstimate((view) => updateSchedule(view, (copy) => { copy.text = 'edited' }, NOW))
        expect(out.estimates).toBeGreaterThanOrEqual(1)
        expect(rig.request).not.toHaveBeenCalled()
        expect(day()).toBeUndefined()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'needs-confirmation' })
    })
})

describe('R2-F1: every claimed run is followed by a fresh pass', () => {
    /** Two armed items on one conversation, both due in one pass. */
    async function twoOnOneConversation(): Promise<void> {
        h = await setup()
        const db = DBState.db
        ;(getSavedConversation(CONVERSATION_ID)!.record as Record<string, unknown>).cap = { tokens: 1000 }
        expect(createSchedule({
            v: 1, id: 'r2', action: 'run', target: { kind: 'utility', conversationId: CONVERSATION_ID },
            trigger: { kind: 'wall', time: { h: 11, m: 56 }, repeat: { kind: 'daily' } }, run: { presetId: 'p1' }, text: 'second',
            createdAt: NOW - 2 * 86_400_000, updatedAt: NOW - 2 * 86_400_000,
        }).ok).toBe(true)
        const model = scheduleRunModel(db, (db.taskPresets as TaskPreset[])[0])
        const items = db.utilitySchedules as unknown[]
        const armed = (hash: string | null) => makeArm(hash as string, NOW - 3 * 3_600_000)
        h.put({ v: 1, runs: { on: true }, arms: { [ITEM_ID]: armed(await scheduleArmHash(items[0], model)), r2: armed(await scheduleArmHash(items[1], model)) } })
    }

    test('a second item due in the same pass is judged on the conversation after the first run: the cap it reached skips it', async () => {
        await twoOnOneConversation()
        rig.request.mockImplementation(async (arg: Arg) => {
            spend(arg, 1500)
            return streamOf(['reply'])
        })
        await h.runner.trigger()
        expect(rig.request).toHaveBeenCalledTimes(1)
        expect((h.file().ledger as Record<string, unknown>).r2).toMatchObject({ state: 'skipped', reason: 'conversation-cap' })
        // Skipped by a fresh pass before any claim, so it used none of the day's runs.
        expect(day()?.runs).toBe(1)
    })
})

describe('R2-F1: the stretch repeats the conversation cap', () => {
    test('usage that lands between the claim and the stretch skips the slot: conversation-cap, no request', async () => {
        h = await setup()
        rig.request.mockImplementation(async () => streamOf(['reply']))
        await withPort({
            claim: async (args) => {
                const result = await h.port.claim(args)
                addUsageTo(CONVERSATION_ID, { modelKey: 'm', reported: { input: 2000, output: 0, cacheRead: 0, cacheWrite: 0 }, estimated: null })
                ;(getSavedConversation(CONVERSATION_ID)!.record as Record<string, unknown>).cap = { tokens: 1000 }
                return result
            },
        }).trigger()
        expect(rig.request).not.toHaveBeenCalled()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'conversation-cap' })
    })
})

describe('R2-E1: a pass that made no progress does not re-pass at once', () => {
    test('a list holding two entries with one id ends the trigger after a bounded number of passes with no request', async () => {
        h = await setup()
        const items = DBState.db.utilitySchedules as Record<string, unknown>[]
        ;(DBState.db as unknown as { utilitySchedules: unknown[] }).utilitySchedules = [{ ...items[0], action: 'later-action' }, items[0]]
        rig.request.mockImplementation(async () => streamOf(['reply']))
        let snapshots = 0
        await withPort({ snapshot: async (ids) => { snapshots += 1; return await h.port.snapshot(ids) } }).trigger()
        expect(snapshots).toBeLessThanOrEqual(3)
        expect(rig.request).not.toHaveBeenCalled()
    })
})

describe('R2-E2: the next pass is timed at the next slot, not at the fallback', () => {
    test('an idle item whose next slot is 30 s ahead leaves a 30 s timer as the last one', async () => {
        h = await setup({ itemExtra: { trigger: { kind: 'wall', time: { h: 12, m: 1 }, repeat: { kind: 'daily' } } } })
        h.clock.now = NOW + 30_000
        const timeouts: number[] = []
        const real = globalThis.setTimeout
        const spy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
            timeouts.push(ms ?? 0)
            return real(fn, ms)
        }) as typeof setTimeout)
        await h.runner.trigger()
        spy.mockRestore()
        expect(timeouts.filter((ms) => ms >= 1000).at(-1)).toBe(30_000)
    })
})

describe('F4: a pass that returns early still schedules the next one', () => {
    test('an unreadable state file leaves a pass timer behind', async () => {
        h = await setup()
        h.put('{broken')
        const timeouts: number[] = []
        const real = globalThis.setTimeout
        const spy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
            timeouts.push(ms ?? 0)
            return real(fn, ms)
        }) as typeof setTimeout)
        await h.runner.trigger()
        spy.mockRestore()
        expect(timeouts.filter((ms) => ms >= 1000).length).toBeGreaterThan(0)
    })
})

describe('F5: the keep-alive holds until the commit is confirmed', () => {
    test('the in-flight token is held while the commit is awaited and gone after it', async () => {
        h = await setup()
        h.loop.auto = false
        rig.request.mockImplementation(async () => streamOf(['reply']))
        const running = h.runner.trigger()
        await until(() => h.loop.waiters.length > 0)
        expect(inFlightKinds()).toContain('utility')
        h.loop.commit()
        await running
        expect(inFlightKinds()).not.toContain('utility')
    })
})

describe('F6: tokens after a noteAttempt that met the seal, with the seal lifted before the settle', () => {
    test('the settle adds none', async () => {
        h = await setup()
        rig.request.mockImplementation(transientAfter(100))
        let noted: unknown = null
        await withPort({
            noteAttempt: async (ticket, n, used) => {
                const clear = disarmSchedulesForRestore()
                const result = await h.port.noteAttempt(ticket, n, used)
                const done = await clear
                if (done.ok) {
                    done.release()
                }
                noted = result
                return result
            },
        }).trigger()
        expect(noted).toEqual({ ok: false, reason: 'sealed' })
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'interrupted' })
        expect(day()?.tokens).toBe(0)
    })
})

describe('F7: the calculator input, the clock event and the report rule', () => {
    test('a last slot after the current one emits one clock-changed event for the page life and writes nothing', async () => {
        h = await setup({ seed: { ledger: { [ITEM_ID]: { slot: '2026-12-19T12:55', slotAt: SLOT_AT + 3_600_000, state: 'done', at: NOW - 1 } } } })
        const before = stateWrites()
        await h.runner.trigger()
        await h.runner.trigger()
        expect(h.events).toEqual([{ kind: 'clock-changed', id: ITEM_ID, slotAt: SLOT_AT + 3_600_000 }])
        expect(rig.request).not.toHaveBeenCalled()
        expect(stateWrites()).toBe(before)
    })

    test('an unarmed daily item created after today\'s slot has no slot due: nothing is written', async () => {
        h = await setup({ armed: false, itemExtra: { createdAt: NOW - 60_000, updatedAt: NOW - 60_000 } })
        const before = stateWrites()
        await h.runner.trigger()
        expect(h.ledger()).toBeUndefined()
        expect(stateWrites()).toBe(before)
        expect(h.events).toEqual([])
    })

    test('a settle the port refuses delivers no report', async () => {
        h = await setup()
        rig.request.mockImplementation(async () => ({ type: 'fail', result: 'x' }))
        await withPort({ settle: async () => ({ ok: false, reason: 'declined' }) }).trigger()
        expect(h.reports()).toEqual([])
    })
})

describe('E1: a restore with only the seal, or only the abort', () => {
    test('a seal held when the stretch starts, with no abort, starts no run and ends failed interrupted', async () => {
        h = await setup()
        rig.request.mockImplementation(async () => streamOf(['reply']))
        let lift: (() => void) | null = null
        await withPort({
            claim: async (args) => {
                const result = await h.port.claim(args)
                const cleared = await clearScheduleArmsForRestore()
                if (cleared.ok) {
                    lift = cleared.release
                }
                return result
            },
            settle: async (ticket, decide) => {
                ;(lift as (() => void) | null)?.()
                return await h.port.settle(ticket, decide)
            },
        }).trigger()
        await flush()
        expect(rig.request).not.toHaveBeenCalled()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'interrupted' })
    })

    test('a claim aborted before the stretch starts no run and ends failed interrupted', async () => {
        h = await setup()
        rig.request.mockImplementation(async () => streamOf(['reply']))
        await withPort({
            claim: async (args) => {
                const result = await h.port.claim(args)
                abortScheduledRunsForRestore()
                return result
            },
        }).trigger()
        expect(rig.request).not.toHaveBeenCalled()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'interrupted' })
    })
})