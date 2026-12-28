// @vitest-environment jsdom

/**
 * The switch and Stop commands on the state-file port (A2-j, A2-k, A2-T38, A2-T39). The probe is the page's real one with no
 * channel behind it, so it answers `unavailable` and every revocation passes without a call. REAL: the commands, the boot module,
 * the claim port over the state chain, the registry, the runner of the harness and the state-file writers over a memory byte
 * store. MOCKED: the page runner's factory (a spy, for the boot rows), the model request, the save loop and the byte store's
 * module. The mutants "switch on without a start", "the local abort is removed from Stop", "the local abort is removed from
 * switch off", "Stop aborts every run", "switch on writes after the start" and "the switch is written before the revocation"
 * turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'
import { rig } from './scheduledRunRig'

const runner = vi.hoisted(() => ({
    created: vi.fn(),
    started: vi.fn(async () => { }),
    triggered: vi.fn(async () => { }),
}))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('../../../request/request', () => ({ requestChatDataMain: rig.request, requestChatData: rig.outer }))
vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
    transportKind: () => 'desktop',
}))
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
vi.mock('../../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: () => 128_000,
}))
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))
// The harness builds its own runner from `createScheduledRunner`; only the page's factory is replaced.
vi.mock('../scheduledRun', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../scheduledRun')>()),
    createPageScheduledRunner: (port: unknown) => {
        runner.created(port)
        return { start: runner.started, stop: () => { }, trigger: runner.triggered }
    },
}))

import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { resetInFlightForTest } from '../../../inFlightWork'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import { DBState } from '../../../../stores.svelte'
import { appendUserTurn, recordPresetOf, settleAssistantTurn } from '../../conversations/conversationStore'
import type { TaskPreset } from '../../taskPreset'
import { createRun, editRun, listRuns, prepareRun, runArmHashOf, setScheduleSwitch, stopRun } from '../runCommands'
import { isArmed, scheduleArmHash } from '../scheduleArmHash'
import { resetScheduleClaimsForTests } from '../scheduleClaimRegistry'
import { readSchedules, type ScheduleView } from '../scheduleList'
import { forbiddenMemberPaths, introducedForbidden } from '../scheduleRecordGuard'
import { scheduleRunModel } from '../scheduleRunTarget'
import { resetScheduleRevokeForTests } from '../scheduleRevoke'
import { resetScheduledRunBootForTests, scheduledRunsAtBoot } from '../scheduledRunBoot'
import { SCHEDULE_STATE_KEY, clearScheduleArmsForRestore, resetScheduleStateForTests } from '../scheduleState'
import { CONVERSATION_ID, ITEM_ID, NOW, setup, streamOf, until, type Harness } from './scheduledRunHarness'

const stateOf = (store: MemoryByteStore): Record<string, unknown> => JSON.parse(new TextDecoder().decode(store.files.get(SCHEDULE_STATE_KEY))) as Record<string, unknown>

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
    resetInFlightForTest()
    resetScheduleRevokeForTests()
    resetScheduledRunBootForTests()
    runner.created.mockReset()
    runner.started.mockClear()
    runner.triggered.mockClear()
})

afterEach(() => {
    abortAllUtilityRuns()
    resetScheduleStateForTests()
    resetScheduleClaimsForTests()
    vi.restoreAllMocks()
})

describe('A2-T38 switch on starts the runner on the state-file port', () => {
    test('with the switch off at boot no runner exists; the switch-on command writes runs.on and starts one runner', async () => {
        const store = createMemoryByteStore()
        rig.store = store
        rig.kind = 'tauri'
        resetScheduleStateForTests()
        resetScheduleClaimsForTests()
        store.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify({ v: 1 })))

        await scheduledRunsAtBoot()
        expect(runner.created).not.toHaveBeenCalled()

        expect(await setScheduleSwitch(true)).toEqual({ ok: true })
        await vi.waitFor(() => expect(runner.started).toHaveBeenCalledTimes(1))

        expect(stateOf(store).runs).toEqual({ on: true })
        expect(runner.created).toHaveBeenCalledTimes(1)
    })

    test('switching on again asks the running runner for a pass and creates no second runner', async () => {
        const store = createMemoryByteStore()
        rig.store = store
        rig.kind = 'tauri'
        resetScheduleStateForTests()
        resetScheduleClaimsForTests()
        store.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, runs: { on: true } })))
        await scheduledRunsAtBoot()
        expect(runner.created).toHaveBeenCalledTimes(1)

        await setScheduleSwitch(true)
        await vi.waitFor(() => expect(runner.triggered).toHaveBeenCalled())

        expect(runner.created).toHaveBeenCalledTimes(1)
    })

    test('a state file whose runs member is not an object refuses the switch and writes nothing', async () => {
        const store = createMemoryByteStore()
        rig.store = store
        rig.kind = 'tauri'
        resetScheduleStateForTests()
        store.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, runs: 7 })))
        const writes = store.writes.length

        expect(await setScheduleSwitch(true)).toEqual({ ok: false, reason: 'state-unreadable' })

        expect(store.writes.length).toBe(writes)
        expect(runner.created).not.toHaveBeenCalled()
    })
})

describe('A2-T39 Stop and switch off abort locally', () => {
    let h: Harness
    let release: () => void

    async function holdARun(): Promise<{ running: Promise<void> }> {
        h = await setup()
        const held = new Promise<void>((resolve) => { release = resolve })
        rig.request.mockImplementation(async () => {
            await held
            return streamOf(['reply'])
        })
        const running = h.runner.trigger()
        await until(() => rig.request.mock.calls.length > 0)
        return { running }
    }

    test('(a) Stop on its id aborts the run in flight and it records stopped; another id is left alone', async () => {
        const { running } = await holdARun()

        expect(await stopRun('another-id')).toEqual({ ok: true })
        release()
        await running
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })

    test('(a) Stop on the id of the run in flight ends it failed stopped', async () => {
        const { running } = await holdARun()

        expect(await stopRun(ITEM_ID)).toEqual({ ok: true })
        release()
        await running

        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'stopped' })
    })

    test('(b) switch off writes runs.on false and aborts the run in flight', async () => {
        const { running } = await holdARun()

        expect(await setScheduleSwitch(false)).toEqual({ ok: true })
        expect(h.file().runs).toEqual({ on: false })
        release()
        await running

        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'stopped' })
    })
})

describe('T3b-1 T3b-31 T3b-32 the authority a Save writes, through the real commands and a real state file', () => {
    let h: Harness
    const DEPS = { now: () => NOW, zone: () => 'UTC', newId: () => 'new1' }
    const BASE = { conversationId: CONVERSATION_ID, text: 'tick', h: 12, m: 10, repeat: { kind: 'daily' } } as const

    const storedItem = (id = 'new1'): JsonObject => (DBState.db.utilitySchedules as JsonObject[]).find((item) => item.id === id) as JsonObject
    const armOf = (id = 'new1'): Record<string, unknown> => (h.file().arms as Record<string, Record<string, unknown>>)[id]
    const viewOf = (id = 'new1'): ScheduleView => {
        const list = readSchedules(DBState.db.utilitySchedules)
        if (list.kind !== 'list') {
            throw new Error('no list')
        }
        return list.items.find((item) => item.status !== 'unreadable' && item.envelope.id === id) as ScheduleView
    }
    /** The hash the runner's own reading gives: the item and the harness-style model, hashed by the same module the harness arms with. */
    const independentHash = async (raw: JsonObject): Promise<string | null> =>
        await scheduleArmHash(raw, scheduleRunModel(DBState.db, (DBState.db.taskPresets as TaskPreset[])[0]))

    beforeEach(async () => {
        h = await setup({ armed: false })
        // An attended send gives the conversation the preset a new run is created on.
        expect(appendUserTurn(CONVERSATION_ID, { id: 't3', role: 'user', content: 'an attended send', at: NOW - 2_000 }, recordPresetOf({ id: 'p1', name: 'Fixer' })).ok).toBe(true)
        expect(settleAssistantTurn(CONVERSATION_ID, { id: 't4', role: 'assistant', content: 'its answer', at: NOW - 1_000, state: 'done' }, 100_000).ok).toBe(true)
    })

    test('T3b-1 without authority the stored item is exactly the base item and its arm hash is the hash of that literal', async () => {
        expect(await createRun({ ...BASE }, DEPS)).toEqual({ ok: true, id: 'new1', armed: true })
        const literal = {
            v: 1, id: 'new1', action: 'run', target: { kind: 'utility', conversationId: CONVERSATION_ID },
            trigger: { kind: 'wall', time: { h: 12, m: 10 }, repeat: { kind: 'daily' } }, run: { presetId: 'p1' }, text: 'tick',
            createdAt: NOW, updatedAt: NOW,
        }
        expect(storedItem()).toEqual(literal)
        expect(armOf()).toEqual({ hv: 1, hash: await independentHash(literal as JsonObject), at: NOW })
    })

    test('T3b-1 with authority the members enter the hash; the page and the runner agree; an arm with auth is armed for the stored item', async () => {
        expect(await createRun({ ...BASE, authority: { tools: true, files: true, onException: 'skip' } }, DEPS)).toEqual({ ok: true, id: 'new1', armed: true })
        const item = storedItem()
        const stored = armOf()
        const runner = await independentHash(item)
        expect(stored.hash).toBe(runner)
        expect((await runArmHashOf(DBState.db, item)).hash).toBe(runner)
        expect(isArmed(stored, runner)).toBe(true)
        const hashOf = async (extra: JsonObject): Promise<string | null> => await independentHash({ ...item, ...extra })
        expect(runner).not.toBe(await independentHash(Object.fromEntries(Object.entries(item).filter(([name]) => name !== 'tools' && name !== 'onException'))))
        expect(runner).not.toBe(await hashOf({ onException: 'deny' }))
        expect(runner).not.toBe(await hashOf({ onException: 'notify' }))
    })

    test('a save with the app-data switch writes it into the arm, outside the item and its hash, and an edit keeps it', async () => {
        const authority = { tools: true, files: false, onException: 'deny' as const, appData: true as const }
        expect(await createRun({ ...BASE, authority }, DEPS)).toMatchObject({ ok: true })
        expect(armOf().auth).toEqual({ tools: true, files: false, appData: true })
        expect(storedItem()).not.toHaveProperty('appData')
        const hash = armOf().hash
        expect((await editRun(viewOf(), { ...BASE, authority }, DEPS)).ok).toBe(true)
        expect(armOf().auth).toEqual({ tools: true, files: false, appData: true })
        expect(armOf().hash).toBe(hash)
        expect((await editRun(viewOf(), { ...BASE, authority: { tools: true, files: false, onException: 'deny' } }, DEPS)).ok).toBe(true)
        expect(armOf().auth).toEqual({ tools: true, files: false })
    })

    test('a save with the delete switch writes it into the arm only; a list entry that carries it, and an edit without it, give nothing', async () => {
        const authority = { tools: true, files: true, onException: 'deny' as const, deletes: true as const }
        expect(await createRun({ ...BASE, authority }, DEPS)).toMatchObject({ ok: true })
        expect(armOf().auth).toEqual({ tools: true, files: true, deletes: true })
        expect(storedItem()).not.toHaveProperty('deletes')
        expect((await editRun(viewOf(), { ...BASE, authority: { tools: true, files: false, onException: 'deny', deletes: true } }, DEPS)).ok).toBe(true)
        expect(armOf().auth).toEqual({ tools: true, files: false })

        Object.assign(storedItem(), { deletes: true, auth: { tools: true, files: true, deletes: true } })
        expect((await editRun(viewOf(), { ...BASE, authority: { tools: true, files: true, onException: 'deny' } }, DEPS)).ok).toBe(true)
        expect(armOf().auth).toEqual({ tools: true, files: true })
    })

    test('T5 (RR) a create with picked servers writes them into the arm, reads them back and leaves the item and its hash unchanged', async () => {
        const services = [{ id: 'srv-1', hash: 'a'.repeat(64) }]
        expect(await createRun({ ...BASE, authority: { tools: true, files: false, onException: 'deny' } }, { ...DEPS, newId: () => 'plain' })).toMatchObject({ ok: true })
        expect(await createRun({ ...BASE, authority: { tools: true, files: false, onException: 'deny', services } }, DEPS)).toMatchObject({ ok: true })

        expect(armOf().auth).toEqual({ tools: true, files: false, services })
        const rows = (await listRuns({ now: () => NOW, zone: () => 'UTC' })).entries
        expect(rows.find((entry) => entry.view.status !== 'unreadable' && entry.view.envelope.id === 'new1')?.auth).toEqual({ tools: true, files: false, services })
        const { id: _id, ...picked } = storedItem()
        const { id: _plainId, ...plain } = storedItem('plain')
        expect(picked).toEqual(plain)
        expect(JSON.stringify(storedItem())).not.toContain('srv-1')
        expect(armOf().hash).toBe(await independentHash(storedItem()))
        expect(introducedForbidden(null, h.file())).toEqual([])
    })

    test('T3b-31 create writes tools and onException into the item, never files or auth, and auth into the arm', async () => {
        expect(await createRun({ ...BASE, authority: { tools: true, files: true, onException: 'notify' } }, DEPS)).toMatchObject({ ok: true })
        const item = storedItem()
        expect(item).toMatchObject({ tools: true, onException: 'notify' })
        expect(Object.keys(item)).not.toContain('files')
        expect(Object.keys(item)).not.toContain('auth')
        expect(armOf().auth).toEqual({ tools: true, files: true })
        expect(introducedForbidden(null, item)).toEqual([])
        expect(introducedForbidden(null, h.file())).toEqual([])
    })

    test('T3b-31 files with tools off writes neither the members nor an auth; the item hash does not depend on files', async () => {
        expect(await createRun({ ...BASE, authority: { tools: false, files: true, onException: 'skip' } }, DEPS)).toMatchObject({ ok: true })
        expect(Object.keys(storedItem())).not.toContain('tools')
        expect(Object.keys(storedItem())).not.toContain('onException')
        expect(Object.keys(armOf())).not.toContain('auth')
        const withFiles = await createRun({ ...BASE, authority: { tools: true, files: true, onException: 'deny' } }, { ...DEPS, newId: () => 'f1' })
        expect(withFiles.ok).toBe(true)
        const hashWithFiles = armOf('f1').hash
        expect(armOf('f1').auth).toEqual({ tools: true, files: true })
        const edited = await editRun(viewOf('f1'), { ...BASE, authority: { tools: true, files: false, onException: 'deny' } }, DEPS)
        expect(edited).toMatchObject({ ok: true })
        expect(armOf('f1').hash).toBe(hashWithFiles)
        expect(armOf('f1').auth).toEqual({ tools: true, files: false })
    })

    test('T3b-31 edit without authority keeps the members and writes an arm without auth; tools off deletes both members', async () => {
        await createRun({ ...BASE, authority: { tools: true, files: true, onException: 'notify' } }, DEPS)
        expect(await editRun(viewOf(), { text: 'tock', h: 12, m: 10, repeat: { kind: 'daily' } }, DEPS)).toEqual({ ok: true, armed: true })
        expect(storedItem()).toMatchObject({ text: 'tock', tools: true, onException: 'notify' })
        expect(Object.keys(armOf())).not.toContain('auth')
        expect(await editRun(viewOf(), { text: 'tock', h: 12, m: 10, repeat: { kind: 'daily' }, authority: { tools: true, files: true, onException: 'skip' } }, DEPS)).toMatchObject({ ok: true })
        expect(storedItem()).toMatchObject({ tools: true, onException: 'skip' })
        expect(armOf().auth).toEqual({ tools: true, files: true })
        expect(await editRun(viewOf(), { text: 'tock', h: 12, m: 10, repeat: { kind: 'daily' }, authority: { tools: false, files: false, onException: 'deny' } }, DEPS)).toMatchObject({ ok: true })
        expect(Object.keys(storedItem())).not.toContain('tools')
        expect(Object.keys(storedItem())).not.toContain('onException')
        expect(Object.keys(armOf())).not.toContain('auth')
        expect(armOf().hash).toBe(await independentHash(storedItem()))
    })

    test('T3b-32 an active row carries the arm auth; a needs-confirmation row whose stale arm has auth carries off', async () => {
        await createRun({ ...BASE, authority: { tools: true, files: true, onException: 'deny' } }, DEPS)
        const active = (await listRuns({ now: () => NOW, zone: () => 'UTC' })).entries.find((entry) => entry.view.status !== 'unreadable' && entry.view.envelope.id === 'new1')
        expect(active?.group).toBe('active')
        expect(active?.auth).toEqual({ tools: true, files: true })
        storedItem().text = 'changed outside the card'
        const stale = (await listRuns({ now: () => NOW, zone: () => 'UTC' })).entries.find((entry) => entry.view.status !== 'unreadable' && entry.view.envelope.id === 'new1')
        expect(stale?.group).toBe('needs-confirmation')
        expect(stale?.auth).toEqual({ tools: false, files: false })
    })

    test('T3b-9 a restore clear leaves no auth behind', async () => {
        await createRun({ ...BASE, authority: { tools: true, files: true, onException: 'deny' } }, DEPS)
        expect(armOf().auth).toEqual({ tools: true, files: true })
        await clearScheduleArmsForRestore()
        expect(JSON.stringify(h.file())).not.toContain('"auth"')
    })

    test('T3b-3 real producer output passes the record guard', async () => {
        await createRun({ ...BASE, authority: { tools: true, files: true, onException: 'notify' } }, DEPS)
        expect(forbiddenMemberPaths(storedItem())).toEqual([])
        expect(forbiddenMemberPaths(h.file(), ['arms', 'ledger'])).toEqual([])
    })
})

describe('S2 prepareRun reports the bound assistant through the real conversation store', () => {
    beforeEach(() => {
        setPageStorageMode({ kind: 'store2' })
    })

    const prepared = async (assistantId: string | undefined, assistants: unknown[]): Promise<Awaited<ReturnType<typeof prepareRun>>> => {
        await setup({ armed: false, conversationExtra: { assistantId } })
        ;(DBState.db as unknown as { utilityAssistants: unknown[] }).utilityAssistants = assistants
        // An attended send gives the conversation the preset a run is prepared on.
        expect(appendUserTurn(CONVERSATION_ID, { id: 't3', role: 'user', content: 'an attended send', at: NOW - 2_000 }, recordPresetOf({ id: 'p1', name: 'Fixer' })).ok).toBe(true)
        expect(settleAssistantTurn(CONVERSATION_ID, { id: 't4', role: 'assistant', content: 'its answer', at: NOW - 1_000, state: 'done' }, 100_000).ok).toBe(true)
        return await prepareRun(CONVERSATION_ID)
    }

    test('a conversation with no bound assistant gives assistantName null', async () => {
        expect(await prepared(undefined, [{ v: 1, id: 'a1', presetId: 'p1', name: 'Ada' }])).toMatchObject({ ok: true, assistantName: null })
    })

    test('a conversation bound to a named assistant gives that name', async () => {
        expect(await prepared('a1', [{ v: 1, id: 'a1', presetId: 'p1', name: 'Ada' }])).toMatchObject({ ok: true, assistantName: 'Ada' })
    })

    test('an unnamed assistant is shown by its preset name, never by an empty string', async () => {
        expect(await prepared('a1', [{ v: 1, id: 'a1', presetId: 'p1', name: '' }])).toMatchObject({ ok: true, assistantName: 'Fixer' })
    })
})
