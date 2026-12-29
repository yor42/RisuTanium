// @vitest-environment jsdom

/**
 * The scheduled-run commands over the real list writer, the real state-file writer and the real conversation engine, with a
 * memory byte store behind the state file. The mutants "createRun writes the item before the arm", "an `unsupported` arm answer
 * refuses creation", "a refused arm answer is treated like `unsupported`", "the maxSchedules check is removed, off by one or
 * counts the wrong entries", "the post-arm re-check is removed", "the builder adds a member", "the arm hash leaves out the
 * model", "editRun arms only an armed item or writes the item first or keeps the stored preset", "the `updateSchedule` wrap is
 * removed", "the limits Save drops unknown members, clamps, accepts non-integers or writes valid fields beside an invalid one",
 * "Reset creates the file or replaces a non-object `caps`", "the state read writes", "the day check is constant", "a writer sets
 * `runs`", "Delete keeps the arm", "the view ignores the hash", "the listing hashes without the model, ignores the binding,
 * refuses a deleted conversation or groups an unreadable state as Needs confirmation" and "the module imports the runner" turn
 * these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { sha256Hex } from 'src/ts/assetHash'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig } from './scheduledRunRig'

const hook = vi.hoisted(() => ({
    /** The one-shot answer `writeScheduleArm` gives instead of its own. */
    armAnswer: null as null | { ok: false, reason: 'sealed' | 'unreadable' | 'unsupported' | 'failed' },
    editThrows: false,
    /** When set, the host refuses every revoke with this code. */
    revokeRefusal: null as null | string,
    /** The known context size of each model id; a model not listed has none. */
    windows: {} as Record<string, number>,
}))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('../../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: (info: { id: string }) => hook.windows[info.id],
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
vi.mock('../scheduleState', async (importOriginal) => {
    const original = await importOriginal<typeof import('../scheduleState')>()
    return {
        ...original,
        writeScheduleArm: async (...args: Parameters<typeof original.writeScheduleArm>) => {
            const answer = hook.armAnswer
            if (answer !== null) {
                hook.armAnswer = null
                return answer
            }
            return await original.writeScheduleArm(...args)
        },
    }
})
vi.mock('../scheduleRevoke', async (importOriginal) => {
    const original = await importOriginal<typeof import('../scheduleRevoke')>()
    return {
        ...original,
        revoke: async (...args: Parameters<typeof original.revoke>) => {
            if (hook.revokeRefusal !== null) {
                return { ok: false as const, code: hook.revokeRefusal }
            }
            return await original.revoke(...args)
        },
    }
})
vi.mock('../scheduleStore', async (importOriginal) => {
    const original = await importOriginal<typeof import('../scheduleStore')>()
    return {
        ...original,
        updateSchedule: (...args: Parameters<typeof original.updateSchedule>) => {
            if (hook.editThrows) {
                throw new Error('updateSchedule threw')
            }
            return original.updateSchedule(...args)
        },
    }
})

import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { DBState } from '../../../../stores.svelte'
import { resetAutoApproveForTests, setAutoApprove } from '../../../mcp/autoApprove.svelte'
import {
    appendUserTurn, deleteConversation, getSavedConversation, importScheduledPair, recordPresetOf,
} from '../../conversations/conversationStore'
import {
    applyRunEdit, createRun, deleteRun, disarmConversationRuns, editRun, listRuns, prepareRun, readRunFields, readRunState, resetRunCaps, runArmHashOf,
    runPresetChoiceOf, runsSupported, saveRunCaps, setRunPaused, type RunDeps, type RunFailure, type RunInput,
} from '../runCommands'
import { buildRemindItem } from '../remindRule'
import { onRescanRequest } from '../remindRuntime'
import { makeArm, scheduleArmHash, scheduleArmHashInput } from '../scheduleArmHash'
import { createStateFileClaimPort } from '../scheduleClaimPort'
import type { ScheduleCaps } from '../scheduleLedger'
import { readSchedules } from '../scheduleList'
import { scheduleRunModel } from '../scheduleRunTarget'
import { patchScheduleState, clearScheduleArmsForRestore, resetScheduleStateForTests, writeScheduleArm } from '../scheduleState'
import { createSchedule } from '../scheduleStore'
import {
    KEY, NOW, P1_NAME, P2_NAME, buildWorld, db, enc, fileOf, listOf, presetOf, putFile, runRaw, stateWrites, viewOf, watchStateWrites,
    type World,
} from './runCommandsFixture'

let world: World
let ids = 0
const clock = { now: NOW }

const deps = (extra: Partial<RunDeps> = {}): Partial<RunDeps> => ({ now: () => clock.now, zone: () => 'UTC', newId: () => `run${++ids}`, ...extra })

const INPUT = { conversationId: 'c1', text: ' Check the plants ', h: 13, m: 0, repeat: { kind: 'daily' } as const }
const FIELDS = { text: 'Check the plants', h: 13, m: 0, repeat: { kind: 'daily' } as const }

beforeEach(() => {
    world = buildWorld()
    ids = 0
    clock.now = NOW
    hook.armAnswer = null
    hook.editThrows = false
    hook.revokeRefusal = null
    hook.windows = {}
    setPageStorageMode({ kind: 'store2' })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    resetScheduleStateForTests()
    vi.restoreAllMocks()
})

const armsOf = (): Record<string, { hash: string, at: number }> => (fileOf(world)?.arms ?? {}) as Record<string, { hash: string, at: number }>
const itemOf = (id: string): JsonObject => viewOf(id).raw as JsonObject
const reasonOf = (answer: { ok: boolean }): string | undefined => (answer.ok ? undefined : (answer as RunFailure).reason)

/** The hash the runner would confirm for a stored run on `presetId`, built from the producers. */
async function expectedHash(raw: unknown, presetId: string): Promise<string | null> {
    return await scheduleArmHash(raw, scheduleRunModel(db(), presetOf(presetId)))
}

/** Replaces the preset the database holds under `id` (for the changed-preset rows). */
function setConversationPreset(conversationId: string, presetId: string): void {
    const preset = presetOf(presetId)
    const turn = { id: `t-${conversationId}-${presetId}`, role: 'user' as const, content: 'later', at: NOW - 1000 }
    expect(appendUserTurn(conversationId, turn, recordPresetOf({ id: preset.id, name: preset.name })).ok).toBe(true)
}

describe('createRun: commit order and arm answers (A1, A3, I3)', () => {
    test('T-C1 the arm is written while the list is still as it was, then the item; the result is armed', async () => {
        const before = listOf()
        const log = watchStateWrites(world)

        const result = await createRun(INPUT, deps())

        expect(result).toEqual({ ok: true, id: 'run1', armed: true })
        expect(log).toHaveLength(1)
        expect(log[0]).toBe(before)
        expect(listOf()).not.toBe(before)
        expect(listOf()).toHaveLength(1)
        const stored = itemOf('run1')
        expect(armsOf().run1.hash).toBe(await expectedHash(stored, 'p1'))
    })

    test('T-C2 the stored item carries the rule\'s members only (MC-13207)', async () => {
        await createRun(INPUT, deps())

        const stored = itemOf('run1')
        expect(Object.keys(stored).sort()).toEqual(['action', 'createdAt', 'id', 'run', 'target', 'text', 'trigger', 'updatedAt', 'v'])
        expect(stored).toEqual(runRaw('run1', 'c1', { at: NOW, h: 13, m: 0 }))
        expect(Object.keys(stored.target as object).sort()).toEqual(['conversationId', 'kind'])
        expect(Object.keys(stored.trigger as object).sort()).toEqual(['kind', 'repeat', 'time'])
        expect(Object.keys(stored.run as object)).toEqual(['presetId'])
    })

    test('T-C3p a held seal and unreadable bytes refuse at the pre-read; nothing is written and no item is added', async () => {
        const before = listOf()
        const clear = await clearScheduleArmsForRestore()
        expect(clear.ok).toBe(true)

        expect(reasonOf(await createRun(INPUT, deps()))).toBe('sealed')

        if (clear.ok) {
            clear.release()
        }
        const saved = world.store.files.get(KEY)
        putFile(world, 'not json')
        expect(reasonOf(await createRun(INPUT, deps()))).toBe('state-unreadable')
        expect(new TextDecoder().decode(world.store.files.get(KEY))).toBe('not json')
        if (saved === undefined) {
            world.store.files.delete(KEY)
        } else {
            world.store.files.set(KEY, saved)
        }
        let reads = 0
        world.store.failRead = (key) => {
            if (key === KEY) {
                reads += 1
                return new Error('read refused')
            }
            return null
        }
        resetScheduleStateForTests()
        expect(reasonOf(await createRun(INPUT, deps()))).toBe('store-refused')
        expect(reads).toBe(1)

        expect(listOf()).toBe(before)
        expect(stateWrites(world)).toBe(0)
    })

    test('T-C3f an arm write that fails after an ok pre-read gives arm-failed and no item', async () => {
        const before = listOf()
        world.store.failWrite = (key) => (key === KEY ? new Error('disk full') : null)

        expect(reasonOf(await createRun(INPUT, deps()))).toBe('arm-failed')
        expect(listOf()).toBe(before)
    })

    test('T-C3u an arm write that finds the file unreadable gives state-unreadable and no item', async () => {
        const before = listOf()
        let reads = 0
        world.store.failRead = (key) => {
            if (key === KEY) {
                reads += 1
                if (reads === 2) {
                    world.store.files.set(KEY, enc('not json'))
                }
            }
            return null
        }

        expect(reasonOf(await createRun(INPUT, deps()))).toBe('state-unreadable')
        expect(reads).toBe(2)
        expect(listOf()).toBe(before)
    })

    test('T-C3s an arm answer of sealed after an ok pre-read gives sealed and no item', async () => {
        const before = listOf()
        hook.armAnswer = { ok: false, reason: 'sealed' }

        expect(reasonOf(await createRun(INPUT, deps()))).toBe('sealed')
        expect(listOf()).toBe(before)
    })

    test('T-C3n an arm answer of unsupported after an ok pre-read saves the item disarmed', async () => {
        hook.armAnswer = { ok: false, reason: 'unsupported' }

        expect(await createRun(INPUT, deps())).toEqual({ ok: true, id: 'run1', armed: false })
        expect(listOf()).toHaveLength(1)
        expect(armsOf().run1).toBeUndefined()
    })

    test('T-C4 a page with no arm store saves the item disarmed and creates no state file', async () => {
        rig.kind = 'node'

        expect(await createRun(INPUT, deps())).toEqual({ ok: true, id: 'run1', armed: false })
        expect(listOf()).toHaveLength(1)
        expect(world.store.files.has(KEY)).toBe(false)
    })
})

describe('createRun: fields and limits', () => {
    test.each([
        ['an empty text', { text: '   ' }, 'empty-text'],
        ['a text of 4001 code points', { text: 'a'.repeat(4001) }, 'text-too-long'],
        ['an hour of 24', { h: 24 }, 'invalid-time'],
        ['a minute of 60', { m: 60 }, 'invalid-time'],
        ['a date that does not exist', { repeat: { kind: 'once', date: '2026-02-30' } }, 'invalid-time'],
        ['a date in the past', { repeat: { kind: 'once', date: '2026-12-19' }, h: 11 }, 'past'],
        ['no days', { repeat: { kind: 'weekly', days: [] } }, 'invalid-days'],
        ['a repeated day', { repeat: { kind: 'weekly', days: [1, 1] } }, 'invalid-days'],
        ['a day of 7', { repeat: { kind: 'weekly', days: [7] } }, 'invalid-days'],
    ])('T-C5 %s is refused and nothing is written', async (_name, change, reason) => {
        const before = listOf()

        expect(reasonOf(await createRun({ ...INPUT, ...change } as typeof INPUT, deps()))).toBe(reason)
        expect(listOf()).toBe(before)
        expect(world.store.writes).toEqual([])
    })

    test('T-C5 a once run less than a minute ahead is too soon; a weekly run stores its days sorted', async () => {
        clock.now = NOW - 30_000
        const soon = await createRun({ ...INPUT, repeat: { kind: 'once', date: '2026-12-19' }, h: 12, m: 0 }, deps())
        expect(reasonOf(soon)).toBe('too-soon')

        clock.now = NOW
        const weekly = await createRun({ ...INPUT, repeat: { kind: 'weekly', days: [5, 1, 3] } }, deps())
        expect(weekly.ok).toBe(true)
        expect((itemOf('run1').trigger as { repeat: unknown }).repeat).toEqual({ kind: 'weekly', days: [1, 3, 5] })
    })

    test('T-C6 a list holding maxSchedules runs refuses, and nothing is written', async () => {
        putFile(world, { v: 1, caps: { maxSchedules: 2 } })
        createSchedule(runRaw('r1', 'c1'))
        createSchedule(runRaw('r2', 'c1'))
        const before = listOf()

        const refused = await createRun(INPUT, deps())
        expect(reasonOf(refused)).toBe('max-schedules')
        expect((refused as RunFailure).max).toBe(2)
        expect(listOf()).toBe(before)
        expect(world.store.writes).toEqual([])
    })

    test('a maxSchedules of 0 is no limit', async () => {
        putFile(world, { v: 1, caps: { maxSchedules: 0 } })
        for (let n = 0; n < 60; n++) {
            createSchedule(runRaw(`r${n}`, 'c1'))
        }

        expect((await createRun(INPUT, deps())).ok).toBe(true)
        expect(listOf()).toHaveLength(61)
    })

    test('T-C6 a run this build does not read counts toward the limit', async () => {
        putFile(world, { v: 1, caps: { maxSchedules: 2 } })
        createSchedule(runRaw('r1', 'c1'))
        const inert = { ...runRaw('r2', 'c1'), target: { kind: 'elsewhere', conversationId: 'c1' } }
        ;(DBState.db as unknown as { utilitySchedules: unknown[] }).utilitySchedules = [...listOf(), inert]

        expect(reasonOf(await createRun(INPUT, deps()))).toBe('max-schedules')
    })

    test('T-C6 a paused run counts toward the limit', async () => {
        putFile(world, { v: 1, caps: { maxSchedules: 2 } })
        createSchedule(runRaw('r1', 'c1', { paused: true }))
        createSchedule(runRaw('r2', 'c1'))

        expect(reasonOf(await createRun(INPUT, deps()))).toBe('max-schedules')
    })

    test('T-C6 reminders do not count toward the limit', async () => {
        putFile(world, { v: 1, caps: { maxSchedules: 2 } })
        createSchedule(runRaw('r1', 'c1'))
        for (const id of ['m1', 'm2', 'm3']) {
            createSchedule(buildRemindItem({ id, conversationId: 'c1', date: '2026-12-25', h: 9, m: 0, zone: 'UTC', text: 'remind', now: NOW }))
        }

        expect((await createRun(INPUT, deps())).ok).toBe(true)
    })

    test('T-C6b a run added between the arm and the item refuses at the re-check, and no item is added', async () => {
        putFile(world, { v: 1, caps: { maxSchedules: 2 } })
        createSchedule(runRaw('r1', 'c1'))
        let added = false
        world.store.failWrite = (key) => {
            if (key === KEY && !added) {
                added = true
                createSchedule(runRaw('r2', 'c1'))
            }
            return null
        }

        expect(reasonOf(await createRun(INPUT, deps()))).toBe('max-schedules')
        expect(added).toBe(true)
        expect(listOf()).toHaveLength(2)
    })

    test('T-C6c a once run whose time lapses during the arm write refuses at the re-check, and no item is added', async () => {
        const before = listOf()
        let advanced = false
        world.store.failWrite = (key) => {
            if (key === KEY && !advanced) {
                advanced = true
                clock.now = NOW + 90 * 60_000
            }
            return null
        }

        const result = await createRun({ ...INPUT, repeat: { kind: 'once', date: '2026-12-19' } }, deps())

        expect(advanced).toBe(true)
        expect(['too-soon', 'past']).toContain(reasonOf(result))
        expect(listOf()).toBe(before)
    })

    test('T-C7 the preset a new run stores:the record\'s, or the bound assistant\'s; a refusal names its reason', async () => {
        expect((await createRun({ ...INPUT, conversationId: 'c1' }, deps())).ok).toBe(true)
        expect((await createRun({ ...INPUT, conversationId: 'c3' }, deps())).ok).toBe(true)
        expect((itemOf('run1').run as { presetId: string }).presetId).toBe('p1')
        expect((itemOf('run2').run as { presetId: string }).presetId).toBe('p2')

        expect(reasonOf(await createRun({ ...INPUT, conversationId: 'c4' }, deps()))).toBe('no-preset')
        expect(reasonOf(await createRun({ ...INPUT, conversationId: 'c5' }, deps()))).toBe('assistant')
        expect(reasonOf(await createRun({ ...INPUT, conversationId: 'nobody' }, deps()))).toBe('conversation-gone')
    })

    test('T-C7 a record preset deleted from the presets is no-preset, and a damaged one is refused with its own text', async () => {
        const presets = (DBState.db as unknown as { taskPresets: { id: string, model: string }[] }).taskPresets
        presets.find((preset) => preset.id === 'p1')!.model = ''
        const refused = await createRun(INPUT, deps())
        expect(refused).toMatchObject({ ok: false, reason: 'preset-refused' })
        expect(typeof (refused as RunFailure).presetText).toBe('string')

        ;(DBState.db as unknown as { taskPresets: unknown[] }).taskPresets = presets.filter((preset) => preset.id !== 'p1')
        expect(reasonOf(await createRun(INPUT, deps()))).toBe('no-preset')
    })

    test('runPresetChoiceOf follows the binding only when the assistant is readable', () => {
        expect(runPresetChoiceOf(getSavedConversation('c1')!.record)).toBe('p1')
        expect(runPresetChoiceOf(getSavedConversation('c3')!.record)).toBe('p2')
        expect(runPresetChoiceOf(getSavedConversation('c4')!.record)).toBeNull()
    })
})

describe('editRun and Turn on again (A5, MC-13677)', () => {
    async function armedRun(): Promise<string> {
        const created = await createRun(INPUT, deps())
        expect(created.ok).toBe(true)
        return 'run1'
    }

    test('T-E1 an edit of a disarmed item writes the new arm, so the edited row lists active with the producers\' hash', async () => {
        createSchedule(runRaw('r1', 'c1'))
        expect(armsOf().r1).toBeUndefined()

        const result = await editRun(viewOf('r1'), { ...FIELDS, text: 'Water the plants' }, deps())

        expect(result).toEqual({ ok: true, armed: true })
        const stored = itemOf('r1')
        expect(stored.text).toBe('Water the plants')
        expect(armsOf().r1.hash).toBe(await expectedHash(stored, 'p1'))
        const listing = await listRuns(deps())
        expect(listing.entries.find((entry) => entry.fields?.id === 'r1')?.group).toBe('active')
    })

    test('T-E1o the new arm is written while the list still holds the old item, and the item changes after', async () => {
        const id = await armedRun()
        const before = listOf()
        const log = watchStateWrites(world)

        expect((await editRun(viewOf(id), { ...FIELDS, text: 'Water the plants' }, deps())).ok).toBe(true)

        expect(log).toHaveLength(1)
        expect(log[0]).toBe(before)
        expect(listOf()).not.toBe(before)
    })

    test('T-E2f an arm write that fails leaves the item, the list and the old arm as they were', async () => {
        const id = await armedRun()
        const before = listOf()
        const itemBefore = structuredClone(itemOf(id))
        const armBefore = structuredClone(armsOf()[id])
        world.store.failWrite = (key) => (key === KEY ? new Error('disk full') : null)

        expect(reasonOf(await editRun(viewOf(id), { ...FIELDS, text: 'Other' }, deps()))).toBe('arm-failed')
        expect(listOf()).toBe(before)
        expect(itemOf(id)).toEqual(itemBefore)
        expect(armsOf()[id]).toEqual(armBefore)
    })

    test('T-E2u an arm write that finds the file unreadable leaves the item as it was', async () => {
        const id = await armedRun()
        const before = listOf()
        let reads = 0
        world.store.failRead = (key) => {
            if (key === KEY) {
                reads += 1
                if (reads === 2) {
                    world.store.files.set(KEY, enc('not json'))
                }
            }
            return null
        }

        expect(reasonOf(await editRun(viewOf(id), { ...FIELDS, text: 'Other' }, deps()))).toBe('state-unreadable')
        expect(listOf()).toBe(before)
    })

    test('T-E2s an arm answer of sealed leaves the item as it was', async () => {
        const id = await armedRun()
        const before = listOf()
        hook.armAnswer = { ok: false, reason: 'sealed' }

        expect(reasonOf(await editRun(viewOf(id), { ...FIELDS, text: 'Other' }, deps()))).toBe('sealed')
        expect(listOf()).toBe(before)
    })

    test('T-E2p a held seal, unreadable bytes and a refused read refuse at the pre-read; the item and the list stay and no state is written', async () => {
        const id = await armedRun()
        const before = listOf()
        const itemBefore = structuredClone(itemOf(id))
        const view = viewOf(id)
        const clear = await clearScheduleArmsForRestore()
        expect(clear.ok).toBe(true)
        const afterClear = stateWrites(world)

        expect(reasonOf(await editRun(view, { ...FIELDS, text: 'Other' }, deps()))).toBe('sealed')
        if (clear.ok) {
            clear.release()
        }
        const saved = world.store.files.get(KEY)!
        putFile(world, 'not json')
        expect(reasonOf(await editRun(view, { ...FIELDS, text: 'Other' }, deps()))).toBe('state-unreadable')
        expect(new TextDecoder().decode(world.store.files.get(KEY))).toBe('not json')
        world.store.files.set(KEY, saved)
        let reads = 0
        world.store.failRead = (key) => {
            if (key === KEY) {
                reads += 1
                return new Error('read refused')
            }
            return null
        }
        resetScheduleStateForTests()
        expect(reasonOf(await editRun(view, { ...FIELDS, text: 'Other' }, deps()))).toBe('store-refused')
        expect(reads).toBe(1)

        expect(listOf()).toBe(before)
        expect(itemOf(id)).toEqual(itemBefore)
        expect(stateWrites(world)).toBe(afterClear)
    })

    test('T-E3 an updateSchedule that throws is edit-failed, never a rejection; the stored item stays and reads Needs confirmation', async () => {
        const id = await armedRun()
        const itemBefore = structuredClone(itemOf(id))
        hook.editThrows = true

        const result = await editRun(viewOf(id), { ...FIELDS, text: 'Other' }, deps())

        expect(reasonOf(result)).toBe('edit-failed')
        expect(itemOf(id)).toEqual(itemBefore)
        const listing = await listRuns(deps())
        expect(listing.entries[0].group).toBe('needs-confirmation')
    })

    test('T-E7 an edit with unchanged fields refreshes the preset to the conversation\'s current one', async () => {
        const id = await armedRun()
        setConversationPreset('c1', 'p2')

        expect((await editRun(viewOf(id), FIELDS, deps())).ok).toBe(true)

        const stored = itemOf(id)
        expect((stored.run as { presetId: string }).presetId).toBe('p2')
        const entry = (await listRuns(deps())).entries[0]
        expect(entry.group).toBe('active')
        expect(entry.presetName).toBe(P2_NAME)
        expect(armsOf()[id].hash).toBe(await expectedHash(stored, 'p2'))
    })

    test('T-E7 Turn on again of a bound conversation stores the assistant\'s changed preset', async () => {
        expect((await createRun({ ...INPUT, conversationId: 'c3' }, deps())).ok).toBe(true)
        expect((itemOf('run1').run as { presetId: string }).presetId).toBe('p2')
        ;(DBState.db as unknown as { utilityAssistants: { presetId: string }[] }).utilityAssistants[0].presetId = 'p3'
        expect((await listRuns(deps())).entries[0].group).toBe('needs-confirmation')

        expect((await editRun(viewOf('run1'), FIELDS, deps())).ok).toBe(true)

        expect((itemOf('run1').run as { presetId: string }).presetId).toBe('p3')
        expect((await listRuns(deps())).entries[0].group).toBe('active')
    })

    test('an edit of an item the list no longer holds is absent; a deleted conversation is refused', async () => {
        const id = await armedRun()
        const view = viewOf(id)
        deleteConversation('c1')
        expect(reasonOf(await editRun(view, FIELDS, deps()))).toBe('conversation-gone')
        const gone = viewOf(id)
        expect(await deleteRun(gone)).toEqual({ ok: true })
        expect(reasonOf(await editRun(gone, FIELDS, deps()))).toBe('absent')
    })

    test('N5 the repeat is edited in place: the old kind\'s member goes and an unknown member stays', async () => {
        const raw = runRaw('r1', 'c1', { repeat: { kind: 'weekly', days: [1, 2], extra: 7 } })
        createSchedule(raw)

        expect((await editRun(viewOf('r1'), { ...FIELDS, repeat: { kind: 'daily' } }, deps())).ok).toBe(true)
        expect((itemOf('r1').trigger as { repeat: unknown }).repeat).toEqual({ kind: 'daily', extra: 7 })

        expect((await editRun(viewOf('r1'), { ...FIELDS, repeat: { kind: 'once', date: '2026-12-25' } }, deps())).ok).toBe(true)
        expect((itemOf('r1').trigger as { repeat: unknown }).repeat).toEqual({ kind: 'once', date: '2026-12-25', extra: 7 })

        expect((await editRun(viewOf('r1'), { ...FIELDS, repeat: { kind: 'weekly', days: [3] } }, deps())).ok).toBe(true)
        expect((itemOf('r1').trigger as { repeat: unknown }).repeat).toEqual({ kind: 'weekly', days: [3], extra: 7 })
    })

    test('applyRunEdit keeps every member it does not assign', () => {
        const copy = runRaw('r1', 'c1') as JsonObject
        copy.futureMember = { z: 1 }
        applyRunEdit(copy, { text: 'T', h: 8, m: 5, repeat: { kind: 'weekdays' }, presetId: 'p9' })
        expect(copy).toMatchObject({ futureMember: { z: 1 }, text: 'T', run: { presetId: 'p9' } })
        expect((copy.trigger as { time: unknown }).time).toEqual({ h: 8, m: 5 })
    })
})

describe('what a save writes of the pause choice (T25, T26)', () => {
    const allowed = { tools: true, files: true }
    const storedRun = (id: string, extra: JsonObject): void => {
        expect(createSchedule({ ...runRaw(id, 'c1'), ...extra })).toEqual({ ok: true })
    }
    const memberOf = (id: string) => {
        const item = itemOf(id)
        return { tools: item.tools, onException: item.onException, pauseHours: item.pauseHours }
    }

    test.each([5, 500])('T25 an edit of the time leaves a stored pause and its %s hours as they are', async (hours) => {
        storedRun('r1', { tools: true, onException: 'pause', pauseHours: hours })
        const fields = readRunFields(itemOf('r1'))!

        const result = await editRun(viewOf('r1'), { ...FIELDS, h: 14, authority: { ...allowed, onException: fields.onException! } }, deps())

        expect(result).toEqual({ ok: true, armed: true })
        expect(itemOf('r1').trigger).toMatchObject({ time: { h: 14, m: 0 } })
        expect(memberOf('r1')).toEqual({ tools: true, onException: 'pause', pauseHours: hours })
    })

    test('the fields of a stored pause carry the hours the runner reads', () => {
        const raw = runRaw('r1', 'c1')
        expect(readRunFields({ ...raw, tools: true, onException: 'pause', pauseHours: 5 })).toMatchObject({ onException: 'pause', pauseHours: 5 })
        expect(readRunFields({ ...raw, tools: true, onException: 'pause', pauseHours: 500 })).toMatchObject({ onException: 'pause', pauseHours: 24 })
        expect(readRunFields({ ...raw, tools: true, onException: 'deny', pauseHours: 5 })).not.toHaveProperty('pauseHours')
    })

    test('T26 a new pause writes the shown hours, on a create and on an edit', async () => {
        const created = await createRun({ ...INPUT, conversationId: 'c3', authority: { ...allowed, onException: 'pause', pauseHours: 6 } }, deps())
        expect(created.ok).toBe(true)
        expect(memberOf('run1')).toEqual({ tools: true, onException: 'pause', pauseHours: 6 })

        storedRun('r1', { tools: true, onException: 'deny', pauseHours: 99 })
        expect((await editRun(viewOf('r1'), { ...FIELDS, authority: { ...allowed, onException: 'pause', pauseHours: 24 } }, deps())).ok).toBe(true)
        expect(memberOf('r1')).toEqual({ tools: true, onException: 'pause', pauseHours: 24 })
    })

    test('T26 changed hours replace the stored ones', async () => {
        storedRun('r1', { tools: true, onException: 'pause', pauseHours: 5 })
        expect((await editRun(viewOf('r1'), { ...FIELDS, authority: { ...allowed, onException: 'pause', pauseHours: 72 } }, deps())).ok).toBe(true)
        expect(memberOf('r1')).toEqual({ tools: true, onException: 'pause', pauseHours: 72 })
    })

    test('T21 the stored item of a run that pauses is byte for byte what it was before a run could go on', async () => {
        clock.now = NOW

        expect((await createRun({ ...INPUT, conversationId: 'c3', authority: { ...allowed, onException: 'pause', pauseHours: 6 } }, deps())).ok).toBe(true)

        expect(JSON.stringify(itemOf('run1'))).toBe('{"v":1,"id":"run1","action":"run","target":{"kind":"utility","conversationId":"c3"},"trigger":{"kind":"wall","time":{"h":13,"m":0},"repeat":{"kind":"daily"}},"run":{"presetId":"p2"},"text":"Check the plants","createdAt":1797681600000,"updatedAt":1797681600000,"tools":true,"onException":"pause","pauseHours":6}')
    })

    test.each(['deny', 'skip', 'notify'] as const)('T26 picking %s removes the hours', async (onException) => {
        storedRun('r1', { tools: true, onException: 'pause', pauseHours: 5 })
        expect((await editRun(viewOf('r1'), { ...FIELDS, authority: { ...allowed, onException } }, deps())).ok).toBe(true)
        expect(memberOf('r1')).toEqual({ tools: true, onException, pauseHours: undefined })
        expect(itemOf('r1')).not.toHaveProperty('pauseHours')
    })

    test('T26 tools turned off removes the choice and the hours', async () => {
        storedRun('r1', { tools: true, onException: 'pause', pauseHours: 5 })
        expect((await editRun(viewOf('r1'), { ...FIELDS, authority: { tools: false, files: false, onException: 'deny' } }, deps())).ok).toBe(true)
        expect(itemOf('r1')).not.toHaveProperty('tools')
        expect(itemOf('r1')).not.toHaveProperty('onException')
        expect(itemOf('r1')).not.toHaveProperty('pauseHours')
    })

    test('T26 a page that sets no authority touches neither member', async () => {
        storedRun('r1', { tools: true, onException: 'pause', pauseHours: 500 })
        expect((await editRun(viewOf('r1'), { ...FIELDS, text: 'Water the plants' }, deps())).ok).toBe(true)
        expect(memberOf('r1')).toEqual({ tools: true, onException: 'pause', pauseHours: 500 })
    })

    test('T26 a new run with another choice has no hours', async () => {
        const created = await createRun({ ...INPUT, conversationId: 'c3', authority: { ...allowed, onException: 'skip', pauseHours: 6 } }, deps())
        expect(created.ok).toBe(true)
        expect(itemOf('run1')).not.toHaveProperty('pauseHours')
    })
})

describe('what each old repeat kind stores (T14)', () => {
    test.each<[string, RunInput['repeat'], Record<string, unknown>, string]>([
        ['once', { kind: 'once', date: '2026-12-25' }, { kind: 'once', date: '2026-12-25' }, '83f7992ac3a54e4cf5253242ce8e05afc7152d71374de6a84610864d406763dd'],
        ['daily', { kind: 'daily' }, { kind: 'daily' }, '8d2d0642ee0a567b76b5ca919d3d571f04f42cdb3e62cb44089266adc40e6970'],
        ['weekdays', { kind: 'weekdays' }, { kind: 'weekdays' }, 'c4a063dbde84c03c372ccd616a2097e816ca4a2332ed1f76e0aedc6886a40cd4'],
        ['weekly', { kind: 'weekly', days: [3, 1] }, { kind: 'weekly', days: [1, 3] }, '1c83afdb472b86291afd4ad77e2337ba53152f6e674040cfee140c2b6654a125'],
    ])('T14 %s keeps its stored form and hash', async (_name, repeat, stored, hash) => {
        await createRun({ ...INPUT, repeat }, deps())

        expect(itemOf('run1').trigger).toEqual({ kind: 'wall', time: { h: 13, m: 0 }, repeat: stored })
        expect(await expectedHash(itemOf('run1'), 'p1')).toBe(hash)
        expect(armsOf().run1.hash).toBe(hash)
    })
})

describe('editing between repeat kinds (T13)', () => {
    const KINDS: Array<[string, RunInput['repeat']]> = [
        ['once', { kind: 'once', date: '2026-12-25' }],
        ['daily', { kind: 'daily' }],
        ['weekdays', { kind: 'weekdays' }],
        ['weekly', { kind: 'weekly', days: [1, 3] }],
        ['hours', { kind: 'hours', every: 4 }],
        ['monthly', { kind: 'monthly', day: 5 }],
    ]
    const pairs = KINDS.flatMap(([from, before]) => KINDS.filter(([to]) => to !== from).map(([to, after]) => ({ from, to, before, after })))

    test.each(pairs)('T13 $from to $to leaves no member of the old kind', async ({ before, after }) => {
        createSchedule(runRaw('r1', 'c1', { repeat: { ...before, extra: 1 } as JsonObject }))

        expect(await editRun(viewOf('r1'), { ...FIELDS, repeat: after }, deps())).toEqual({ ok: true, armed: true })

        expect((itemOf('r1').trigger as JsonObject).repeat).toEqual({ ...after, extra: 1 })
        const entry = (await listRuns(deps())).entries[0]
        expect(entry.group).toBe('active')
        expect(entry.nextAt).not.toBeNull()
    })

    test.each<[string, RunInput['repeat']]>([
        ['hours', { kind: 'hours', every: 5 }],
        ['monthly', { kind: 'monthly', day: 32 }],
    ])('a %s value outside the list is refused', async (_name, repeat) => {
        expect(reasonOf(await createRun({ ...INPUT, repeat }, deps()))).toBe('invalid-time')
    })
})

describe('an edit after a run that already happened (T3)', () => {
    test('T3 the row shows the new time instead of nothing', async () => {
        clock.now = Date.UTC(2026, 11, 19, 8, 0)
        await createRun({ ...INPUT, h: 9 }, deps())
        clock.now = Date.UTC(2026, 11, 19, 10, 0)
        putFile(world, {
            ...fileOf(world),
            ledger: { run1: { slot: '2026-12-19T09:00', slotAt: Date.UTC(2026, 11, 19, 9, 0), state: 'done', at: Date.UTC(2026, 11, 19, 9, 1) } },
        })

        expect((await editRun(viewOf('run1'), { ...INPUT, h: 18 }, deps())).ok).toBe(true)

        const entry = (await listRuns(deps())).entries[0]
        expect(entry.group).toBe('active')
        expect(entry.nextAt).toBe(Date.UTC(2026, 11, 19, 18, 0))
    })
})

describe('pause and delete (A6)', () => {
    test('T-D1 pause and resume keep the arm; delete removes the item and the arm and leaves the ledger entry', async () => {
        await createRun(INPUT, deps())
        const armBefore = structuredClone(armsOf().run1)
        putFile(world, { ...fileOf(world), ledger: { run1: { slot: '2026-12-18T13:00', slotAt: 1, state: 'done', at: 2 } } })

        expect(await setRunPaused(viewOf('run1'), true)).toEqual({ ok: true })
        expect(itemOf('run1').paused).toBe(true)
        expect(armsOf().run1).toEqual(armBefore)
        expect((await listRuns(deps())).entries[0].group).toBe('paused')

        expect(await setRunPaused(viewOf('run1'), false)).toEqual({ ok: true })
        expect((await listRuns(deps())).entries[0].group).toBe('active')

        expect(await deleteRun(viewOf('run1'))).toEqual({ ok: true })
        expect(listOf()).toEqual([])
        expect(armsOf().run1).toBeUndefined()
        expect((fileOf(world).ledger as Record<string, unknown>).run1).toBeDefined()
    })

    test('delete still removes the item when the arm cannot be dropped', async () => {
        await createRun(INPUT, deps())
        hook.armAnswer = { ok: false, reason: 'failed' }

        expect(await deleteRun(viewOf('run1'))).toEqual({ ok: true })
        expect(listOf()).toEqual([])
    })
})

describe('disarmConversationRuns (bind later, T63)', () => {
    test('T63 the runs of the chat lose their arms and stay listed; other chats keep theirs; an unchanged target needs the confirm again', async () => {
        await createRun(INPUT, deps())
        await createRun({ ...INPUT, conversationId: 'c2' }, deps())
        await createRun(INPUT, deps())
        expect(Object.keys(armsOf()).sort()).toEqual(['run1', 'run2', 'run3'])
        const listBefore = listOf()

        expect(await disarmConversationRuns('c1')).toEqual({ ok: true })

        expect(Object.keys(armsOf())).toEqual(['run2'])
        expect(listOf()).toBe(listBefore)
        const groups = new Map((await listRuns(deps())).entries.map((entry) => [entry.fields?.id, entry.group]))
        expect(groups.get('run1')).toBe('needs-confirmation')
        expect(groups.get('run3')).toBe('needs-confirmation')
        expect(groups.get('run2')).toBe('active')
    })

    test('T63 a successful disarm asks the runner to scan again, so a mounted list shows the runs as needing confirmation', async () => {
        await createRun(INPUT, deps())
        const rescan = vi.fn()
        const off = onRescanRequest(rescan)

        expect(await disarmConversationRuns('c1')).toEqual({ ok: true })
        off()

        expect(rescan).toHaveBeenCalledTimes(1)
    })
    test('T63 a refused revoke refuses the disarm with every arm kept', async () => {
        await createRun(INPUT, deps())
        hook.revokeRefusal = 'busy'

        const answer = await disarmConversationRuns('c1')

        expect(answer).toMatchObject({ ok: false, reason: 'native-refused', nativeCode: 'busy' })
        expect(Object.keys(armsOf())).toEqual(['run1'])
    })

    test('T63 a failed arm write answers its failure; a chat with no runs is a no-op', async () => {
        await createRun(INPUT, deps())
        hook.armAnswer = { ok: false, reason: 'failed' }

        expect(await disarmConversationRuns('c1')).toMatchObject({ ok: false, reason: 'arm-failed' })
        expect(await disarmConversationRuns('c2')).toEqual({ ok: true })
        expect(Object.keys(armsOf())).toEqual(['run1'])
    })
})

describe('the limits (A7, I5, I6)', () => {
    const VALID: ScheduleCaps = { replyTokens: 2000, minutes: 7, runsPerDay: 12, tokensPerDay: 300000, maxSchedules: 30, lateMinutes: 15 }
    /** The smallest value of each limit, and a value above the largest one builds up to 0.1.6 took. */
    const RANGES: Record<keyof ScheduleCaps, [number, number]> = {
        replyTokens: [100, 8001], minutes: [1, 16], runsPerDay: [1, 51], tokensPerDay: [1000, 2000001], maxSchedules: [1, 51], lateMinutes: [1, 100000],
    }

    test.each(Object.keys(RANGES) as (keyof ScheduleCaps)[])('T-K1 %s: below, unsafe, fractional and NaN are refused with that field only; 0 and large values are saved', async (name) => {
        const [min, above] = RANGES[name]
        for (const bad of [min === 1 ? -1 : min - 1, 2 ** 53, min + 0.5, Number.NaN]) {
            const result = await saveRunCaps({ ...VALID, [name]: bad })
            expect(result).toEqual({ ok: false, reason: 'caps-invalid', fields: [name] })
        }
        expect(world.store.writes).toEqual([])
        expect(world.store.files.has(KEY)).toBe(false)
        expect(await saveRunCaps({ ...VALID, [name]: min })).toEqual({ ok: true })
        expect(await saveRunCaps({ ...VALID, [name]: above })).toEqual({ ok: true })
        expect(await saveRunCaps({ ...VALID, [name]: 0 })).toEqual({ ok: true })
        expect(fileOf(world).caps).toEqual({ ...VALID, [name]: 0 })
        expect(await readRunState([])).toMatchObject({ caps: { ...VALID, [name]: 0 }, capNotes: { [name]: null } })
    })

    test('T-K1 one invalid field refuses the whole Save: the valid fields are not written either', async () => {
        putFile(world, { v: 1, caps: { replyTokens: 500 } })

        const result = await saveRunCaps({ ...VALID, replyTokens: 50, minutes: -1 })

        expect(result).toEqual({ ok: false, reason: 'caps-invalid', fields: ['replyTokens', 'minutes'] })
        expect(stateWrites(world)).toBe(0)
        expect(fileOf(world).caps).toEqual({ replyTokens: 500 })
    })

    async function realShapedState(): Promise<Record<string, unknown>> {
        expect((await writeScheduleArm('r9', makeArm('a'.repeat(64), 5))).ok).toBe(true)
        const patched = await patchScheduleState(() => ({
            patch: {
                set: {
                    runs: { on: false, flag: 'x' },
                    day: { date: '2026-12-19', runs: 1, tokens: 5, later: 1 },
                    ledger: { r9: { slot: '2026-12-19T13:00', slotAt: 1, state: 'done', at: 2, rev: 3 } },
                    remind: { notify: true },
                    caps: { replyTokens: 200, extra: { a: 1 } },
                    futureMember: { z: [1, 2] },
                },
            },
            result: null,
        }))
        expect(patched.ok).toBe(true)
        return structuredClone(fileOf(world))
    }

    test('T-K2 a valid Save keeps unknown caps members and every other member of the file', async () => {
        const before = await realShapedState()

        expect(await saveRunCaps(VALID)).toEqual({ ok: true })

        const after = fileOf(world)
        expect(after.caps).toEqual({ ...VALID, extra: { a: 1 } })
        const { caps: _before, ...restBefore } = before
        const { caps: _after, ...restAfter } = after
        expect(restAfter).toEqual(restBefore)
    })

    test('T-K3 Reset drops the limits and keeps unknown members; an absent file stays absent', async () => {
        const before = await realShapedState()
        await saveRunCaps(VALID)

        expect(await resetRunCaps()).toEqual({ ok: true })
        expect(fileOf(world).caps).toEqual({ extra: { a: 1 } })
        const { caps: _before, ...restBefore } = before
        const { caps: _after, ...restAfter } = fileOf(world)
        expect(restAfter).toEqual(restBefore)
    })

    test('T-K3 Reset on an absent file and on a file without caps writes nothing', async () => {
        expect(await resetRunCaps()).toEqual({ ok: true })
        expect(world.store.files.has(KEY)).toBe(false)
        expect(world.store.writes).toEqual([])

        putFile(world, { v: 1, arms: {} })
        expect(await resetRunCaps()).toEqual({ ok: true })
        expect(stateWrites(world)).toBe(0)
    })

    test('T-K3 a stored caps that is not an object is kept: Save and Reset refuse with caps-unreadable and write nothing', async () => {
        putFile(world, { v: 1, caps: 'junk' })

        expect(reasonOf(await resetRunCaps())).toBe('caps-unreadable')
        expect(reasonOf(await saveRunCaps(VALID))).toBe('caps-unreadable')
        expect(stateWrites(world)).toBe(0)
        expect(fileOf(world).caps).toBe('junk')
    })

    test('a sealed, unreadable or unsupported state refuses the limits writes', async () => {
        putFile(world, 'not json')
        expect(reasonOf(await saveRunCaps(VALID))).toBe('state-unreadable')
        expect(reasonOf(await resetRunCaps())).toBe('state-unreadable')
        rig.kind = 'node'
        expect(reasonOf(await saveRunCaps(VALID))).toBe('unsupported')
    })
})

describe('the read-only state (I6, A8)', () => {
    test('T-S1 reading never creates the file and never writes it', async () => {
        expect((await readRunState([])).ok).toBe(true)
        expect(world.store.files.has(KEY)).toBe(false)
        expect(world.store.writes).toEqual([])

        putFile(world, { v: 1, arms: { x: makeArm('a'.repeat(64), 1) }, caps: { minutes: 3 } })
        await readRunState([{ id: 'x', armHash: 'a'.repeat(64) }])
        await listRuns(deps())
        await prepareRun('c1')
        expect(stateWrites(world)).toBe(0)
    })

    test('T-S2 a malformed day is reported and left alone; the limits carry their notes', async () => {
        putFile(world, { v: 1, day: 'junk', caps: { replyTokens: 'x', runsPerDay: 99, tokensPerDay: 2.5, minutes: 5 } })

        const read = await readRunState([])

        expect(read).toMatchObject({
            ok: true, dayUnreadable: true, capsShape: 'object',
            capNotes: { replyTokens: 'default', runsPerDay: null, tokensPerDay: 'clamped', minutes: null, maxSchedules: null, lateMinutes: null },
        })
        expect(read.ok && read.caps).toEqual({ replyTokens: 1000, minutes: 5, runsPerDay: 99, tokensPerDay: 1000, maxSchedules: 20, lateMinutes: 15 })
        expect(stateWrites(world)).toBe(0)
        expect(fileOf(world).day).toBe('junk')

        putFile(world, { v: 1, day: { date: '2026-12-19', runs: 1, tokens: 5 }, caps: 'x' })
        expect(await readRunState([])).toMatchObject({ ok: true, dayUnreadable: false, capsShape: 'unreadable' })
        putFile(world, { v: 1 })
        expect(await readRunState([])).toMatchObject({ ok: true, dayUnreadable: false, capsShape: 'absent' })
    })

    test('T-S3 no writer touches runs: a stored value is kept as stored and an absent one stays absent', async () => {
        const stored = { on: false, flag: 'x' }
        putFile(world, { v: 1, runs: stored })
        const run = async (): Promise<void> => {
            const created = await createRun(INPUT, deps())
            expect(created.ok).toBe(true)
            await editRun(viewOf('run1'), { ...FIELDS, text: 'Other' }, deps())
            await setRunPaused(viewOf('run1'), true)
            await saveRunCaps({ replyTokens: 2000, minutes: 7, runsPerDay: 12, tokensPerDay: 300000, maxSchedules: 30, lateMinutes: 15 })
            await resetRunCaps()
            await deleteRun(viewOf('run1'))
        }
        await run()
        expect(fileOf(world).runs).toEqual(stored)

        world.store.files.clear()
        ids = 0
        putFile(world, { v: 1 })
        await run()
        expect(Object.hasOwn(fileOf(world), 'runs')).toBe(false)
        expect(Object.hasOwn(fileOf(world), 'day')).toBe(false)
    })

    test('T-S4 the views equal the claim port\'s snapshot for armed, wrong-hash, opaque and run entries', async () => {
        const hash = 'a'.repeat(64)
        const owner = { host: 'h', incarnation: 'i', instance: 'n' }
        const items = [
            { id: 'a1', armHash: hash }, { id: 'a2', armHash: hash }, { id: 'a3', armHash: hash }, { id: 'a4', armHash: null },
            { id: 'a5', armHash: hash }, { id: '__proto__', armHash: hash },
        ]
        const port = createStateFileClaimPort({ now: () => NOW, owner })
        const compare = async (): Promise<void> => {
            const mine = await readRunState(items)
            const theirs = await port.snapshot(items)
            expect(mine.ok && theirs.ok).toBe(true)
            if (mine.ok && theirs.ok) {
                expect(mine.switchOn).toBe(theirs.switchOn)
                expect(mine.caps).toEqual(theirs.caps)
                expect([...mine.views.keys()]).toEqual([...theirs.views.keys()])
                for (const [id, view] of theirs.views) {
                    expect(mine.views.get(id)).toEqual({ armAt: view.arm?.at ?? null, auth: { tools: false, files: false }, entry: view.entry })
                }
            }
        }
        putFile(world, {
            v: 1, runs: { on: true },
            arms: { a1: makeArm(hash, 5), a2: makeArm('b'.repeat(64), 6), a3: makeArm(hash, 7), a5: makeArm(hash, 8) },
            ledger: {
                a1: { slot: 's', slotAt: 10, state: 'done', at: 11 }, a3: 'junk',
                a5: { slot: 's', slotAt: 12, state: 'claimed', at: 13, owner },
            },
        })
        await compare()
        putFile(world, { v: 1, arms: { a1: makeArm(hash, 5) }, ledger: 'junk' })
        await compare()
        const mine = await readRunState(items)
        expect(mine.ok && mine.views.get('a1')).toEqual({ armAt: 5, auth: { tools: false, files: false }, entry: 'opaque' })
    })
})

describe('the listing (A1, A14, A15, E1)', () => {
    test('T-L1 groups by the state file; reminders are left out; nothing is written', async () => {
        await createRun({ ...INPUT, conversationId: 'c1' }, deps())
        await createRun({ ...INPUT, conversationId: 'c1', text: 'paused one' }, deps())
        await setRunPaused(viewOf('run2'), true)
        createSchedule(runRaw('unarmed', 'c1'))
        createSchedule(runRaw('opaque', 'c1'))
        createSchedule(buildRemindItem({ id: 'rem', conversationId: 'c1', date: '2026-12-25', h: 9, m: 0, zone: 'UTC', text: 'remind', now: NOW }))
        const inert = { ...runRaw('newer', 'c1'), target: { kind: 'elsewhere', conversationId: 'c1' } }
        ;(DBState.db as unknown as { utilitySchedules: unknown[] }).utilitySchedules = [...listOf(), inert]
        const state = fileOf(world)
        const hashOf = state.arms as Record<string, { hash: string, at: number }>
        putFile(world, {
            ...state,
            arms: { ...hashOf, opaque: makeArm(await expectedHash(itemOf('opaque'), 'p1') as string, 9) },
            ledger: { run1: { slot: '2026-12-18T13:00', slotAt: NOW - 82_800_000, state: 'done', at: NOW - 82_700_000 }, opaque: 'junk' },
        })
        world.store.writes.length = 0

        const listing = await listRuns(deps())

        const groups = Object.fromEntries(listing.entries.map((entry) => [entry.view.status === 'unreadable' ? '?' : entry.view.envelope.id, entry.group]))
        expect(groups).toEqual({ run1: 'active', run2: 'paused', unarmed: 'needs-confirmation', opaque: 'newer', newer: 'newer' })
        const active = listing.entries.find((entry) => entry.fields?.id === 'run1')!
        expect(active.nextAt).toBe(Date.UTC(2026, 11, 19, 13, 0))
        expect(active.last).toMatchObject({ state: 'done' })
        expect(active.title).toBe('conversation c1')
        const unarmed = listing.entries.find((entry) => entry.fields?.id === 'unarmed')!
        expect(unarmed.nextAt).not.toBeNull()
        const opaque = listing.entries.find((entry) => entry.fields?.id === 'opaque')!
        expect(opaque.nextAt).toBeNull()
        expect(opaque.last).toBeNull()
        expect(listing.entries.find((entry) => entry.group === 'paused')!.nextAt).toBeNull()
        expect(stateWrites(world)).toBe(0)
    })

    test.each([
        ['an unfinished reply', 'stopped', '2026-12-18T13:00', {}, true],
        ['a finished reply', 'done', '2026-12-18T13:00', {}, undefined],
        ['an unfinished reply of an earlier slot', 'stopped', '2026-12-17T13:00', {}, undefined],
        ['a slot the person ran by hand', 'stopped', '2026-12-18T13:00', { reason: 'by-you' }, undefined],
        ['a failed run', 'stopped', '2026-12-18T13:00', { state: 'failed' }, undefined],
    ] as const)('the last run with %s: the row is told from the stored reply', async (_label, state, slot, over, expected) => {
        await createRun({ ...INPUT, conversationId: 'c1' }, deps())
        const written = importScheduledPair(
            'c1', { id: 'k/u', role: 'user', content: 'ping', at: NOW, sched: { id: 'run1', slot } }, { id: 'k/a', role: 'assistant', content: 'words', at: NOW, state }, null, 100_000,
        )
        expect(written.ok).toBe(true)
        putFile(world, { ...fileOf(world), ledger: { run1: { slot: '2026-12-18T13:00', slotAt: NOW - 82_800_000, state: 'done', at: NOW - 82_700_000, ...over } } })

        const entry = (await listRuns(deps())).entries[0]

        expect(entry.last).not.toBeNull()
        expect(entry.lastUnfinished).toBe(expected)
    })

    test('T-L1 the next time floors at the arm\'s time, not the item\'s creation, as the runner does', async () => {
        await createRun(INPUT, deps())
        itemOf('run1').createdAt = NOW - 3 * 86_400_000
        putFile(world, { ...fileOf(world), arms: { run1: makeArm(await expectedHash(itemOf('run1'), 'p1') as string, NOW) } })

        const entry = (await listRuns(deps())).entries[0]

        expect(entry.group).toBe('active')
        expect(entry.nextAt).toBe(Date.UTC(2026, 11, 19, 13, 0))
    })

    test.each([
        ['a plain Utility conversation', 'c1'],
        ['a Hybrid conversation', 'c2'],
        ['a bound conversation whose assistant preset differs from the record\'s', 'c3'],
    ])('T-L2 a run created on %s lists active with a next time', async (_name, conversationId) => {
        expect((await createRun({ ...INPUT, conversationId }, deps())).ok).toBe(true)

        const entry = (await listRuns(deps())).entries[0]

        expect(entry.group).toBe('active')
        expect(entry.nextAt).not.toBeNull()
        expect(entry.conversationGone).toBe(false)
    })

    test('T-L3 an assistant whose preset changed after creation reads Needs confirmation, with the runner\'s hash for the new preset', async () => {
        await createRun({ ...INPUT, conversationId: 'c3' }, deps())
        ;(DBState.db as unknown as { utilityAssistants: { presetId: string }[] }).utilityAssistants[0].presetId = 'p3'

        expect((await listRuns(deps())).entries[0].group).toBe('needs-confirmation')

        const raw = itemOf('run1')
        const derived = await runArmHashOf(db(), raw)
        const input = scheduleArmHashInput(raw, scheduleRunModel(db(), presetOf('p3')))
        expect(derived.hash).toBe(await sha256Hex(new TextEncoder().encode(input as string)))
        expect(derived.hash).not.toBe(armsOf().run1.hash)
    })

    test('T-L4 a run whose conversation was deleted keeps its group by the runner\'s reading and says so', async () => {
        await createRun({ ...INPUT, conversationId: 'c1' }, deps())
        await createRun({ ...INPUT, conversationId: 'c3' }, deps())
        expect(deleteConversation('c1')).toBe(true)
        expect(deleteConversation('c3')).toBe(true)

        const listing = await listRuns(deps())

        expect(listing.entries.map((entry) => [entry.conversationGone, entry.group, entry.title])).toEqual([
            [true, 'active', null], [true, 'active', null],
        ])
        expect(listing.entries[1].presetName).toBe(P2_NAME)
    })

    test('T-L5 where the state cannot be read no row needs confirmation and none shows a next or last time', async () => {
        rig.kind = 'node'
        await createRun(INPUT, deps())
        await createRun({ ...INPUT, text: 'two' }, deps())
        await setRunPaused(viewOf('run2'), true)
        const inert = { ...runRaw('newer', 'c1'), target: { kind: 'elsewhere', conversationId: 'c1' } }
        ;(DBState.db as unknown as { utilitySchedules: unknown[] }).utilitySchedules = [...listOf(), inert]

        const node = await listRuns(deps())
        expect(node.state).toEqual({ ok: false, reason: 'unsupported' })
        expect(node.entries.map((entry) => entry.group)).toEqual(['active', 'paused', 'newer'])
        expect(node.entries.every((entry) => entry.nextAt === null && entry.last === null)).toBe(true)

        rig.kind = 'tauri'
        putFile(world, 'not json')
        const unreadable = await listRuns(deps())
        expect(unreadable.state).toEqual({ ok: false, reason: 'unreadable' })
        expect(unreadable.entries.map((entry) => entry.group)).toEqual(['active', 'paused', 'newer'])
        expect(unreadable.entries.every((entry) => entry.nextAt === null && entry.last === null)).toBe(true)
    })

    test('T-L6 a later send with another preset on an unbound conversation leaves the run active on its own preset', async () => {
        await createRun({ ...INPUT, conversationId: 'c1' }, deps())
        setConversationPreset('c1', 'p2')

        const entry = (await listRuns(deps())).entries[0]

        expect(entry.group).toBe('active')
        expect(entry.presetName).toBe(P1_NAME)
    })

    test('prepareRun says a plugin answers the preset only when one does', async () => {
        const preset = (world.db as unknown as { taskPresets: { model: string }[] }).taskPresets[0]
        expect(await prepareRun('c1')).not.toHaveProperty('pluginModel')
        expect(await prepareRun('c1')).not.toHaveProperty('pluginModelId')

        preset.model = 'custom'

        expect(await prepareRun('c1')).toMatchObject({ ok: true, pluginModel: true, pluginModelId: 'custom' })
    })

    test('prepareRun says when the chat\'s or the assistant\'s auto-approve choice holds for its runs (#2679)', async () => {
        try {
            expect(await prepareRun('c1')).not.toHaveProperty('autoApprove')
            const key = `${getSavedConversation('c1')!.record.mode === 'hybrid' ? 'hybrid' : 'utility'}:c1`
            await setAutoApprove({ kind: 'chat', id: key }, 'files')
            expect(await prepareRun('c1')).toMatchObject({ ok: true, autoApprove: true })
            await setAutoApprove({ kind: 'chat', id: key }, 'ask')
            expect(await prepareRun('c1')).not.toHaveProperty('autoApprove')

            const bound = await prepareRun('c3') as { assistantId: string }
            expect(bound).not.toHaveProperty('autoApprove')
            await setAutoApprove({ kind: 'assistant', id: bound.assistantId }, 'everything')
            expect(await prepareRun('c3')).toMatchObject({ ok: true, autoApprove: true })
        } finally {
            resetAutoApproveForTests()
        }
    })

    test('prepareRun says whether the context size of the run\'s model is known', async () => {
        hook.windows = { gpt4o: 128_000, gpt4_turbo: 0 }

        expect(await prepareRun('c1')).toMatchObject({ ok: true, knownWindow: true })
        expect(await prepareRun('c3')).not.toHaveProperty('knownWindow')
        hook.windows = {}
        expect(await prepareRun('c1')).not.toHaveProperty('knownWindow')
    })

    test('prepareRun says whether a run sends remembered notes or past messages', async () => {
        const db = DBState.db as unknown as { utilityAssistants: Array<{ memory?: boolean }>, utilityMemory?: unknown }
        expect(await prepareRun('c1')).toMatchObject({ ok: true, usesMemory: false })
        expect(await prepareRun('c3')).toMatchObject({ ok: true, usesMemory: false })

        db.utilityAssistants[0].memory = true
        expect(await prepareRun('c3')).toMatchObject({ ok: true, usesMemory: true })
        expect(await prepareRun('c1')).toMatchObject({ ok: true, usesMemory: false })

        db.utilityMemory = { v: 1, casualChats: { v: 1, on: true, at: 1 } }
        expect(await prepareRun('c1')).toMatchObject({ ok: true, usesMemory: true })
    })

    test('prepareRun names the preset and the limits a run would use; a refusal names its reason; it writes nothing', async () => {
        putFile(world, { v: 1, caps: { minutes: 3 } })

        expect(await prepareRun('c1')).toMatchObject({ ok: true, presetName: P1_NAME, caps: { minutes: 3 } })
        expect(await prepareRun('c3')).toMatchObject({ ok: true, presetName: P2_NAME })
        expect(reasonOf(await prepareRun('c4'))).toBe('no-preset')
        expect(reasonOf(await prepareRun('c5'))).toBe('assistant')
        expect(reasonOf(await prepareRun('nobody'))).toBe('conversation-gone')
        expect(stateWrites(world)).toBe(0)
    })

    test('readRunFields reads the stored fields and refuses a damaged item', () => {
        expect(readRunFields(runRaw('r1', 'c1', { repeat: { kind: 'weekly', days: [2, 4] } }))).toEqual({
            id: 'r1', conversationId: 'c1', presetId: 'p1', text: 'Check the plants', h: 13, m: 0, repeat: { kind: 'weekly', days: [2, 4] },
            tools: false, onException: 'deny',
        })
        expect(readRunFields({ ...runRaw('r1', 'c1'), tools: true, onException: 'notify' })).toMatchObject({ tools: true, onException: 'notify' })
        expect(readRunFields({ ...runRaw('r1', 'c1'), run: 'x' })).toBeNull()
    })

    test('runsSupported answers true on the Tauri kind and false elsewhere or when the kind cannot be read', async () => {
        expect(await runsSupported()).toBe(true)
        rig.kind = 'node'
        expect(await runsSupported()).toBe(false)
        rig.kind = 'tauri'
    })

    test('a list that is not an array refuses a create and lists nothing', async () => {
        ;(DBState.db as unknown as { utilitySchedules: unknown }).utilitySchedules = { not: 'a list' }

        expect(await createRun(INPUT, deps())).toMatchObject({ ok: false, reason: 'list-refused', listReason: 'container' })
        const listing = await listRuns(deps())
        expect(listing.listUnreadable).toBe(true)
        expect(listing.entries).toEqual([])
        expect(readSchedules(DBState.db.utilitySchedules).kind).toBe('container')
    })
})
