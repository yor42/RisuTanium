// @vitest-environment jsdom

/**
 * The request fields a scheduled run and its preparer share. REAL: the runner, the preparer, the leaf. MOCKED: the byte store,
 * the model request (a spy that records the argument object), `DBState`, the save loop. The test fails when the runner and the
 * preparer ask for different requests, which would make the native copy differ from the page's.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig } from './scheduledRunRig'

const hoisted = vi.hoisted(() => ({ interceptors: [] as unknown[] }))

vi.mock('src/ts/android/keyVault', async () => {
    const harness = await import('./schedulePrepareHarness')
    return { wrapKey: harness.vaultFake.wrapKey, unwrapKey: harness.vaultFake.unwrapKey, watchdogFired: harness.vaultFake.watchdogFired }
})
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
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 }, bodyIntercepterStore: hoisted.interceptors }))
vi.mock('../../../mcp/library/mcpServerRecord', () => ({ readServerList: () => ({ ok: true, entries: [] }) }))
vi.mock('../../../mcp/library/mcpServerModel.svelte', () => ({ workspacesReferencing: () => [] }))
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
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { prepareDueEntry } from '../schedulePrepare'
import { scheduledRequestRest } from '../scheduledRequestRest'
import { streamOf } from './scheduledRunHarness'
import { prepSetup, type Prep } from './schedulePrepareHarness'

let p: Prep

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
})

afterEach(() => {
    p?.h.runner.stop()
    abortAllUtilityRuns()
    vi.restoreAllMocks()
})

describe('scheduledRequestRest', () => {
    test('S1 is one streamed reply with no tools and no JSON extraction, and does not block plugin models', () => {
        const loop = { rounds: 1, maxRounds: 1 } as never
        expect(scheduledRequestRest({ formated: [], maxTokens: 500, temperature: 0.4, toolLoop: loop, usagePurpose: 'utility' })).toEqual({
            formated: [], bias: {}, tools: [], toolLoop: loop, noMultiGen: true, useStreaming: true, forceStreaming: true, maxTokens: 500,
            temperatureOverride: 0.4, extractJson: '', noJsonSchema: true, usagePurpose: 'utility',
        })
    })

    test('carries a usage sink only when one is given', () => {
        const sink = vi.fn()
        const withSink = scheduledRequestRest({ formated: [], maxTokens: 1, temperature: undefined, toolLoop: {} as never, usagePurpose: 'hybrid', usageSink: sink })
        expect(withSink.usageSink).toBe(sink)
        expect('usageSink' in scheduledRequestRest({ formated: [], maxTokens: 1, temperature: undefined, toolLoop: {} as never, usagePurpose: 'hybrid' })).toBe(false)
    })
})

describe('A2-T9 the preview asks for what the runner asks for', () => {
    test('every request field of a page run equals the preview argument, apart from the sink, the preview flag and the loop signal', async () => {
        p = await prepSetup()
        const previewArgs: Array<Record<string, unknown>> = []
        p.script.seen = previewArgs
        const prepared = await prepareDueEntry(p.item, p.ctx)
        expect(prepared.ok).toBe(true)

        const runArgs: Array<Record<string, unknown>> = []
        rig.request.mockReset()
        rig.request.mockImplementation(async (arg: Record<string, unknown>) => {
            runArgs.push(arg)
            return streamOf(['ok'])
        })
        await p.h.runner.trigger()
        expect(runArgs).toHaveLength(1)

        const strip = (arg: Record<string, unknown>): Record<string, unknown> => {
            const { usageSink: _sink, previewBody: _preview, toolLoop, modelInfo: _modelInfo, aiModel: _aiModel, keyField: _kf, sentKeyField: _skf, useStreaming: _us, ...rest } = arg
            const loop = toolLoop as { rounds: number, maxRounds: number }
            return { ...rest, loop: { rounds: loop.rounds, maxRounds: loop.maxRounds } }
        }
        expect(strip(previewArgs[0])).toEqual(strip(runArgs[0]))
        expect(previewArgs[0].previewBody).toBe(true)
        expect(runArgs[0].previewBody).toBeUndefined()
    })
})
