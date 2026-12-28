// @vitest-environment jsdom

/**
 * T3b-27 the header of a Node run's record, built by the real `deliverNode`, read by the real server's append rules
 * (`parseAppend` through the outbox module): a tool run carries `needs` and `tools`, a tool-free run's header is the S3a-2 one
 * byte for byte, and tools data never turns an acceptable reply into a refused one. REAL: the runner, the claim port, the
 * outbox. FAKE: the model request, the tool loop's report, the clock.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { change, cleanupTempDirs, createOutboxRig, type OutboxRig } from 'src/ts/storage/tests/scheduleTestHarness'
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
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { advertisedFor } from '../../advertisedFor'
import { newToolLoop } from '../../../request/toolLoop'
import { createScheduledRunner, type NodeRunnerSeams, type ScheduledRunSeams } from '../scheduledRun'
import { HEADER_LINE_BYTES, type ToolsReport } from '../schedTools'
import { ITEM_ID, setup, streamOf, type Harness } from './scheduledRunHarness'
import { addHttp, armOf } from './runServicesRig'

let h: Harness
let outbox: OutboxRig

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
    outbox = createOutboxRig({})
    expect(outbox.state.put(change(0, { a: 1 })).status).toBe(200)
})

afterEach(() => {
    h?.runner.stop()
    abortAllUtilityRuns()
    vi.restoreAllMocks()
    cleanupTempDirs()
})

const PURE_TOOLS = advertisedFor({ mode: 'utility', workspace: null, pure: true }).tools

type Sent = { headerLine: string, body64: string }

/** One run of the Node runner over the harness; answers the lines it appended. */
async function runOnce(text: string, report: ToolsReport | null, presetName = 'Fixer', picked = false): Promise<Sent[]> {
    h = await setup({ presetExtra: { name: presetName }, itemExtra: { text, ...(report === null ? {} : { tools: true }) }, ...(report === null ? {} : { auth: { tools: true, files: false } }) })
    const sent: Sent[] = []
    rig.request.mockImplementation(async (_copy: unknown, rest: { previewBody?: boolean }) => {
        if (rest.previewBody === true) {
            return { type: 'success', result: JSON.stringify({ url: 'https://api.example.test/v1/chat', headers: {}, body: {} }) }
        }
        return streamOf(['Good morning!'])
    })
    const node: NodeRunnerSeams = {
        append: async (headerLine, body64) => {
            sent.push({ headerLine, body64 })
            return { status: 200, code: null }
        },
        outboxFull: async () => false,
        restoreGen: async () => 0,
        plugins: async () => 'go',
        baselineStamp: () => ({ known: true, stamp: 'stamp-1' }),
    }
    const seams: ScheduledRunSeams = {
        ...h.seams, nodeRunner: node, storeKind: async () => 'node', sleep: async () => { },
        ...(report === null ? {} : {
            loopFor: async (run) => ({ state: newToolLoop(run.signal), executedTool: () => false, tools: PURE_TOOLS, report: () => report }),
        }),
    }
    const runner = createScheduledRunner(seams)
    if (picked) {
        addHttp('s1', 'Search')
        const file = h.file()
        const arms = file.arms as Record<string, Record<string, unknown>>
        arms[ITEM_ID].auth = armOf('s1')
        h.put(file)
    }
    await runner.trigger()
    runner.stop()
    return sent
}

const row = (tool: string, n = 1): ToolsReport['rows'][number] => ({ tool, cap: 'free', outcome: 'denied', reason: 'class', n })
const report = (rows: ToolsReport['rows']): ToolsReport => ({ ran: 2, policy: 'deny', rows, overflow: 0, undo: null })
const bytes = (text: string): number => new TextEncoder().encode(text).length
// The base header of a run is bounded by the item's text (4000 code points) and the preset's name, far under the header limit, so a run's
// header can only be pushed past it by the member itself; the fit rule's last resort (the tool-free header) is proved in schedTools.test.ts.

function appendToServer(sent: Sent): { status: number, body: Record<string, unknown> } {
    const answer = outbox.outbox.append({ header: sent.headerLine, body64: sent.body64 })
    return { status: answer.status, body: answer.body as Record<string, unknown> }
}

describe('T3b-27 the header of a tool run', () => {
    test('carries the token and the member, and the real append accepts it', async () => {
        const sent = await runOnce('good morning', report([row('delete_all', 2)]))
        expect(sent).toHaveLength(1)
        const header = JSON.parse(sent[0].headerLine) as { needs?: string[], blob: { tools?: unknown } }
        expect(header.needs).toEqual(['tool-outcomes'])
        expect(header.blob.tools).toEqual({ ran: 2, policy: 'deny', exceptions: [row('delete_all', 2)] })
        expect(appendToServer(sent[0]).status).toBe(200)
    })

    test('a run that dispatched and refused nothing writes the tool-free header, which has no needs and no tools', async () => {
        const sent = await runOnce('good morning', { ran: 0, policy: 'deny', rows: [], overflow: 0, undo: null })
        const header = JSON.parse(sent[0].headerLine) as Record<string, unknown> & { blob: Record<string, unknown> }
        expect(header).not.toHaveProperty('needs')
        expect(header.blob).not.toHaveProperty('tools')
    })

    test('the tool-free header of a tools item equals the one of an item without tools (golden computed from the same builder)', async () => {
        const plain = await runOnce('good morning', null)
        const idle = await runOnce('good morning', { ran: 0, policy: 'deny', rows: [], overflow: 0, undo: null })
        expect(idle[0].headerLine).toBe(plain[0].headerLine)
    })

    test('sixteen 10 KB model tool names do not cost the reply: names clipped, the record accepted', async () => {
        const rows = Array.from({ length: 16 }, (_unused, i) => row(`${i}`.padEnd(10_000, 'x')))
        const sent = await runOnce('good morning', report(rows))
        expect(sent).toHaveLength(1)
        expect(bytes(sent[0].headerLine)).toBeLessThanOrEqual(HEADER_LINE_BYTES)
        const tools = (JSON.parse(sent[0].headerLine) as { blob: { tools: { exceptions: Array<{ tool: string }> } } }).blob.tools
        expect(tools.exceptions.every((entry) => Array.from(entry.tool).length <= 64)).toBe(true)
        expect(appendToServer(sent[0]).status).toBe(200)
    })
})

describe('T30 the tokens of a record that reports picked servers', () => {
    const external = { v: 1, servers: [{ name: 'Search', calls: 0, failed: 0, bytes: 0, why: 'not-tried' }] }

    test('a tool run with picks names both tokens, carries both members, and the real append accepts it', async () => {
        const sent = await runOnce('good morning', report([row('delete_all', 2)]), 'Fixer', true)
        const header = JSON.parse(sent[0].headerLine) as { needs?: string[], blob: { tools?: unknown, external?: unknown } }
        expect(header.needs).toEqual(['tool-outcomes', 'external-transfer'])
        expect(header.blob.external).toEqual(external)
        expect(appendToServer(sent[0]).status).toBe(200)
    })

    test('a run with picks that called and refused nothing names external-transfer alone', async () => {
        const sent = await runOnce('good morning', { ran: 0, policy: 'deny', rows: [], overflow: 0, undo: null }, 'Fixer', true)
        const header = JSON.parse(sent[0].headerLine) as { needs?: string[], blob: Record<string, unknown> }
        expect(header.needs).toEqual(['external-transfer'])
        expect(header.blob).not.toHaveProperty('tools')
        expect(header.blob.external).toEqual(external)
        expect(appendToServer(sent[0]).status).toBe(200)
    })

    test('a services-off exception names external-transfer even with no picks', async () => {
        const sent = await runOnce('good morning', report([{ tool: 'find', cap: null, outcome: 'denied', reason: 'services-off', n: 1 }]))
        const header = JSON.parse(sent[0].headerLine) as { needs?: string[], blob: Record<string, unknown> }
        expect(header.needs).toEqual(['tool-outcomes', 'external-transfer'])
        expect(header.blob).not.toHaveProperty('external')
    })
})
