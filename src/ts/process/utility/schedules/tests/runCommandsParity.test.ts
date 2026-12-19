// @vitest-environment jsdom

/**
 * A run created by the command module is confirmed by the real runner: the arm the commands write is the one the runner's own
 * reading of the item accepts, for a plain, a Hybrid and a bound conversation, and after a later attended send changed the
 * conversation's own preset. REAL: the runner, the claim port over the state chain, the conversation engine and the commands.
 * MOCKED: the byte store, the model request, `DBState`, the save loop and the clock. The mutant "the arm hash leaves out the
 * model" turns these red.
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
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))

import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { DBState } from '../../../../stores.svelte'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { appendUserTurn, recordPresetOf, settleAssistantTurn } from '../../conversations/conversationStore'
import type { TaskPreset } from '../../taskPreset'
import { createRun } from '../runCommands'
import { CONVERSATION_ID, NOW, setup, streamOf, type Harness } from './scheduledRunHarness'

let h: Harness

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
})

afterEach(() => {
    h?.runner.stop()
    abortAllUtilityRuns()
    vi.restoreAllMocks()
})

const P2 = { id: 'p2', name: 'Other', instructions: 'Other instructions.', model: 'gpt4_turbo' } as TaskPreset
const MINUTE = 60_000

async function prepare(options: Parameters<typeof setup>[0] = {}): Promise<void> {
    h = await setup({ armed: false, ...options })
    const presets = DBState.db.taskPresets as TaskPreset[]
    presets.push(P2)
    ;(DBState.db.utilityAssistants as unknown[]).push({ v: 1, id: 'a1', name: 'A', presetId: 'p2' })
    expect(appendUserTurn(CONVERSATION_ID, { id: 't3', role: 'user', content: 'an attended send', at: NOW - 2_000 }, recordPresetOf({ id: 'p1', name: 'Fixer' })).ok).toBe(true)
    expect(settleAssistantTurn(CONVERSATION_ID, { id: 't4', role: 'assistant', content: 'its answer', at: NOW - 1_000, state: 'done' }, 100_000).ok).toBe(true)
    rig.request.mockImplementation(async () => streamOf(['Good ', 'morning!']))
}

/** Creates a daily run ten minutes ahead through the commands, moves the clock past its slot and runs passes until its ledger entry settles. */
async function runCreated(): Promise<Record<string, unknown> | undefined> {
    const created = await createRun(
        { conversationId: CONVERSATION_ID, text: 'tick', h: 12, m: 10, repeat: { kind: 'daily' } },
        { now: () => h.clock.now, zone: () => 'UTC', newId: () => 'new1' },
    )
    expect(created).toEqual({ ok: true, id: 'new1', armed: true })
    h.clock.now = NOW + 11 * MINUTE
    const ledger = (): Record<string, unknown> | undefined => (h.file().ledger as Record<string, Record<string, unknown>> | undefined)?.new1
    for (let pass = 0; pass < 4 && (ledger() === undefined || ledger()?.state === 'claimed'); pass++) {
        await h.runner.trigger()
    }
    return ledger()
}

describe('T-P1: the real runner accepts what the commands create', () => {
    test('a plain Utility conversation', async () => {
        await prepare()

        expect(await runCreated()).toMatchObject({ state: 'done', slot: '2026-12-19T12:10' })
        expect(rig.request).toHaveBeenCalled()
    })

    test('a Hybrid conversation', async () => {
        await prepare({ conversationExtra: { mode: 'hybrid' } })

        expect(await runCreated()).toMatchObject({ state: 'done' })
    })

    test('a conversation bound to an assistant whose preset differs in model', async () => {
        await prepare({ conversationExtra: { assistantId: 'a1' } })

        expect(await runCreated()).toMatchObject({ state: 'done' })
    })
})

describe('T-P1b: a later attended send does not unconfirm a run on an unbound conversation', () => {
    test('the conversation\'s own preset changes after creation and the run still runs on the confirmed one', async () => {
        await prepare()
        const created = await createRun(
            { conversationId: CONVERSATION_ID, text: 'tick', h: 12, m: 10, repeat: { kind: 'daily' } },
            { now: () => h.clock.now, zone: () => 'UTC', newId: () => 'new1' },
        )
        expect(created.ok).toBe(true)
        expect(appendUserTurn(CONVERSATION_ID, { id: 't5', role: 'user', content: 'a later send', at: NOW - 500 }, recordPresetOf({ id: 'p2', name: 'Other' })).ok).toBe(true)
        expect(settleAssistantTurn(CONVERSATION_ID, { id: 't6', role: 'assistant', content: 'answered', at: NOW - 400, state: 'done' }, 100_000).ok).toBe(true)
        h.clock.now = NOW + 11 * MINUTE

        for (let pass = 0; pass < 4; pass++) {
            const ledger = (h.file().ledger as Record<string, Record<string, unknown>> | undefined)?.new1
            if (ledger !== undefined && ledger.state !== 'claimed') {
                break
            }
            await h.runner.trigger()
        }

        const entry = (h.file().ledger as Record<string, Record<string, unknown>>).new1
        expect(entry).toMatchObject({ state: 'done' })
    })
})
