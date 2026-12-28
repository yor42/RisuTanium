// @vitest-environment jsdom

/**
 * The entry prepared for Android in the background from a chat that is too long: it holds the chat as stored, whole, and
 * after a summary the summary. REAL: the preparer, the claim port, the conversation engine, the vault store (over a fake
 * Keystore). MOCKED: the byte store (memory), the model request, `DBState`, the save loop. Synthetic data only.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig } from './scheduledRunRig'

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
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 }, bodyIntercepterStore: [] }))
vi.mock('../../../mcp/library/mcpServerRecord', () => ({
    readServerList: () => ({ ok: true, entries: [] }),
}))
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
vi.mock('../../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: () => 1_000,
}))

import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { writeRecordField } from '../../conversations/conversationStore'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { prepareDueEntry } from '../schedulePrepare'
import { CONVERSATION_ID } from './scheduledRunHarness'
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

async function contents(): Promise<string[]> {
    const result = await prepareDueEntry(p.item, p.ctx)
    if (result.ok === false) {
        throw new Error(`refused: ${result.reason}`)
    }
    const entry = result.entry as { request: { body: string } }
    return (JSON.parse(entry.request.body) as { messages: Array<{ content: string }> }).messages.map((message) => message.content)
}

describe('T21 the entry of a chat that is too long', () => {
    test('a chat over the window still gives an entry with all its turns, and after a summary the entry holds it', async () => {
        p = await prepSetup({ estimate: 10_000_000 })

        const before = await contents()
        expect(before).toEqual(expect.arrayContaining(['earlier question', 'earlier answer', 'good morning']))

        expect(writeRecordField(CONVERSATION_ID, { key: 'compaction', value: { summary: 'SUMMARY', through: 't2', createdAt: 1, modelKey: 'gpt4o' } }).ok).toBe(true)
        const after = await contents()
        expect(after.some((content) => content.includes('SUMMARY'))).toBe(true)
        expect(after).not.toContain('earlier question')
        expect(after).toContain('good morning')
    })
})
