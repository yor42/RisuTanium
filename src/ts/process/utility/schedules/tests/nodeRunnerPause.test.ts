// @vitest-environment node

/**
 * A scheduled run that stops at a file change and waits for an answer. REAL: the runner, the claim port, the tool loop of a
 * scheduled run, the gate, the grants store, the approval log, the folder client, the entry builder, the runner's transport and a
 * real `server.cjs`. FAKE: the model (the request seam plays the provider's tool round), the folder behind the wire, the
 * assistant folder's resolution, the clock and the sleeps, and, per test, single answers or held requests on the way to the
 * server.
 *
 * S1 the call is stored and the run ends `failed: paused` with no report. R6 one entry per run. R7 the entry carries what the run
 * did. R8 an unclear create, a Stop while the question is stored, and a clear refusal. Without the `pauses` seam the item is
 * a plain `deny`.
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import type { ToolLoopState, ToolStep } from '../../../request/toolLoop'
import { rig as runRig } from './scheduledRunRig'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))
// The real server fixture needs the node environment, where the page modules and the folder wire still need a DOM.
await vi.hoisted(async () => {
    const { Window } = await import('happy-dom')
    const page = new Window({ url: 'http://localhost/' })
    Object.defineProperty(globalThis, 'navigator', { value: page.navigator, configurable: true })
    Object.assign(globalThis, {
        window: globalThis, addEventListener: page.addEventListener.bind(page), removeEventListener: page.removeEventListener.bind(page),
        location: page.location, requestAnimationFrame: page.requestAnimationFrame.bind(page), document: page.document, localStorage: page.localStorage, matchMedia: page.matchMedia.bind(page),
        CustomEvent: page.CustomEvent, HTMLElement: page.HTMLElement, Node: page.Node,
    })
})

/** The schedule state lives in the run harness's store, everything else (consent, journal, approval log) in the folder rig's. */
vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    const pick = (key: unknown): ByteStore => (key === 'consent/schedule-state.json' ? runRig.store : h.store) as ByteStore
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => new Proxy({} as ByteStore, {
            get: (_target, name) => {
                if (name === 'then') {
                    return undefined
                }
                return (...args: unknown[]) => {
                    const store = pick(args[0]) as unknown as Record<string, (...rest: unknown[]) => unknown>
                    return store[name as string](...args)
                }
            },
        }),
        getAppStoreKind: async () => runRig.kind,
    }
})
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../request/request', () => ({ requestChatDataMain: runRig.request, requestChatData: runRig.outer }))
vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} }, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: -1 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    }
})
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
    isSaveLoopStopped: () => runRig.stopped,
    isSaveLoopParked: () => runRig.parked,
}))
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))
vi.mock('../../../../network/untrustedFetch', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../network/untrustedFetch')>()),
    libraryNativeFetch: (await import('./runServicesRig')).fetchSeam,
    nodeLibraryCaps: async () => ({ ok: true, workspace: true, libraryProxy: true, privateProxy: false, serverClockOffset: 0 }),
    nodeLibraryAvailable: async () => true,
}))
vi.mock('../../runScope', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../runScope')>()),
    resolveRunScopeFolders: async (input: { files: boolean }) => ({
        folder: null, folderState: null,
        assistantFolder: input.files ? { workspaceId: 'ws1', canon: folderCanon.value, policyWorkspaceId: null } : null,
        assistantState: null, missing: false,
    }),
}))
const folderCanon = vi.hoisted(() => ({ value: '' }))

import { DBState } from '../../../../stores.svelte'
import { LLMFormat, LLMProvider, LLMTokenizer } from '../../../../model/modellist'
import { customV3ProviderMetaStore } from '../../../../plugins/apiV3/v3.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from '../../../../storage/pageStorageMode'
import { callMCPTool } from '../../../mcp/mcp'
import { resetToolGrantsForTests } from '../../../mcp/toolGrants'
import { resetServerChatGrantsForTests } from '../../../mcp/serverChatGrants.svelte'
import { flushAudit, listAudit, resetToolAuditForTests } from '../../../mcp/toolAudit'
import { settleFolderJournalForTests } from '../../../mcp/folder/folderUndo'
import { createRig, type Rig as FolderRig } from '../../../mcp/folder/tests/folderUndoRig'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { createScheduledRunner, type NodeRunnerSeams, type ScheduledRunSeams } from '../scheduledRun'
import { createNodePauseSeams } from '../nodePauses'
import { unattendedLoopFor } from '../unattendedRun'
import { abortScheduledRuns } from '../scheduleClaimRegistry'
import { schedRecordKey } from '../scheduleRecordKey'
import { schedRunId } from '../schedTools'
import { outboxAppend, setNodeRunnerTransportForTests } from '../nodeRunnerTransport'
import { startNodeServer, type NodeServerFixture } from '../../../../storage/tests/nodeServerFixture'
import { FAST_RUNNER_POLL, createKeyPair, loginAndPair, type TestKeyPair } from '../../../../storage/tests/nodeScheduleKeys'
import { CONVERSATION_ID, ITEM_ID, NOW, SLOT, SLOT_AT, setup, type Harness } from './scheduledRunHarness'
import { addHttp, armOf, originOf, resetWire, streamable, wire } from './runServicesRig'

const ASSISTANT = '11111111-2222-4333-8444-555555555555'
const PAUSE_KEY = schedRecordKey(ITEM_ID, SLOT, SLOT_AT, 6)
const FOLDER = 'internal:folder'
/** Text that only the file content holds; it must reach the entry and never a record. */
const MARK = 'PRIVATE-CONTENT-MARK'
const ARGS = { path: 'a.txt', text: `${MARK}\n` }

let server: NodeServerFixture
let runner: TestKeyPair
let harness: Harness
let folder: FolderRig

type Hook = (url: string, init: RequestInit, forward: () => Promise<Response>) => Promise<Response>
let hook: Hook = (_url, _init, forward) => forward()

const isCreate = (url: string, init: RequestInit) => url.endsWith('/api/schedule/pauses') && init.method === 'POST'
const isFinish = (url: string) => url.endsWith('/finish')
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

async function viewer(method: string, path: string, body?: unknown): Promise<Response> {
    const headers: Record<string, string> = { 'risu-auth': await server.authHeader() }
    if (body !== undefined) {
        headers['content-type'] = 'application/json'
    }
    return fetch(`${server.baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
}

type Entry = {
    state: string
    pause: {
        blob: Record<string, unknown> & { readRule: { usage: unknown } }
        arm: { hash: string, at: number }
        itemAt: number
        assistant: string
        ask: { tool: string, url: string, args: string, pre: string, view: { folder?: { undo?: string } } }
        tools: { ran: number, policy: string, exceptions: Array<{ tool: string, reason: string, n: number }>, undo?: unknown }
        external?: unknown
    }
}

/** The waiting calls the server lists, with their full entries. */
async function entries(): Promise<Entry[]> {
    const listed = await (await viewer('GET', '/api/schedule/pauses')).json() as { items: Array<{ key: string }> }
    return Promise.all(listed.items.map(async (item) => await (await viewer('GET', `/api/schedule/pauses/${item.key}`)).json() as Entry))
}

type OutboxRecord = { header: Record<string, unknown> & { needs?: string[], blob: Record<string, unknown> & { call?: unknown, tools?: unknown } } }

/** The records in the server's outbox. */
async function records(): Promise<OutboxRecord[]> {
    const listed = await (await viewer('GET', '/api/schedule/outbox?limit=20')).json() as { items: Array<{ header: string }> }
    return listed.items.map((item) => ({ header: typeof item.header === 'string' ? JSON.parse(item.header) : item.header }))
}

type Round = (loop: ToolLoopState, rest: ProviderRest) => Promise<void>
type ProviderRest = {
    previewBody?: boolean
    toolLoop: ToolLoopState
    usageSink?: (entry: { modelKey: string, reported: unknown, estimated: null }) => void
    usageProgress?: (soFar: { input: number, output: number, cacheRead: number, cacheWrite: number }) => void
}

type Started = {
    runner: ReturnType<typeof createScheduledRunner>
    steps: ToolStep[]
    creates: () => number
    appends: string[]
    seams: ScheduledRunSeams
}

const write = (loop: ToolLoopState, args: unknown = ARGS) => callMCPTool('folder_write', args, { mcpURL: FOLDER, toolLoop: loop })
const textOf = (parts: Awaited<ReturnType<typeof write>>) => parts.map((part) => part.type === 'text' ? part.text : '').join('')

const oneWrite: Round = async (loop) => { await write(loop) }

type Options = {
    round?: Round
    /** false: the runner has no `pauses` seam. */
    pauses?: boolean
    itemExtra?: Record<string, unknown>
    restoreGen?: number
    pickServer?: boolean
}

let createCount = 0

async function start(options: Options = {}): Promise<Started> {
    harness = await setup({
        itemExtra: { tools: true, onException: 'pause', pauseHours: 5, ...options.itemExtra },
        auth: { tools: true, files: true },
        conversationExtra: { assistantId: ASSISTANT },
    })
    folder = createRig(h)
    folderCanon.value = folder.canon
    const db = DBState.db as unknown as { utilityWorkspaces: unknown[], utilityAssistants: unknown[], openAIKey: string }
    db.utilityWorkspaces = [{ id: 'ws1', name: 'A', createdAt: 1, files: [] }]
    db.utilityAssistants = [{ v: 1, id: ASSISTANT, presetId: 'p1', name: 'Fixer' }]
    db.openAIKey = 'sk-PRIVATE-KEY-MARK'
    await folder.bind()
    folder.fake.file('a.txt', 'old\n')
    if (options.pickServer === true) {
        addHttp('s1', 'Search')
        const file = harness.file()
        const arms = file.arms as Record<string, Record<string, unknown>>
        arms[ITEM_ID].auth = { ...armOf('s1'), tools: true, files: true }
        harness.put(file)
        wire.handlers.set(originOf('s1'), streamable())
    }
    const steps: ToolStep[] = []
    const appends: string[] = []
    const round = options.round ?? oneWrite
    const request = vi.fn(async (_copy: unknown, rest: ProviderRest) => {
        if (rest.previewBody === true) {
            return { type: 'success', result: JSON.stringify({ url: 'https://api.example.test/v1/chat', headers: {}, body: {} }) }
        }
        rest.toolLoop.onStep = (step) => { steps.push(step) }
        await round(rest.toolLoop, rest)
        return rest.toolLoop.signal?.aborted === true ? { type: 'fail', result: 'stopped' } : { type: 'success', result: 'Good morning!' }
    })
    const node: NodeRunnerSeams = {
        append: async (headerLine, body64) => {
            appends.push(headerLine)
            const answer = await outboxAppend(headerLine, body64)
            return { status: answer.status, code: (answer.body as { code?: string } | null)?.code ?? null }
        },
        outboxFull: async () => false,
        restoreGen: async () => options.restoreGen ?? 0,
        plugins: async () => 'go',
        baselineStamp: () => ({ known: true, stamp: 'stamp-1' }),
        ...(options.pauses === false ? {} : { pauses: () => createNodePauseSeams(new Map()) }),
    }
    const seams: ScheduledRunSeams = {
        ...harness.seams,
        request: request as unknown as ScheduledRunSeams['request'],
        nodeRunner: node,
        storeKind: async () => 'node',
        loopFor: unattendedLoopFor,
        sleep: async (ms) => { harness.sleeps.push(ms); harness.clock.now += ms },
    }
    return { runner: createScheduledRunner(seams), steps, creates: () => createCount, appends, seams }
}

const decisions = async (): Promise<string[]> => {
    await flushAudit()
    return (await listAudit()).map((entry) => entry.dec)
}
const writes = () => folder.sent.filter((sent) => sent.cmd === 'folder_write')
const fileText = (path: string) => folder.fake.dump().files[path]?.text

/** A create held on its way to the server until `release` says what becomes of it. */
function holdCreate(): { reached: () => Promise<void>, release: (answer?: () => Promise<Response>) => void } {
    let reached = () => { }
    const arrived = new Promise<void>((resolve) => { reached = resolve })
    let release: (answer?: () => Promise<Response>) => void = () => { }
    const held = new Promise<(() => Promise<Response>) | undefined>((resolve) => { release = resolve })
    let once = false
    hook = async (url, init, forward) => {
        if (!isCreate(url, init) || once) {
            return forward()
        }
        once = true
        reached()
        const answer = await held
        return answer === undefined ? forward() : answer()
    }
    return { reached: () => arrived, release }
}

beforeAll(async () => {
    server = await startNodeServer({ env: { ...FAST_RUNNER_POLL } })
    runner = await createKeyPair()
    await loginAndPair(server.baseUrl, server.saveDir, runner)
    expect((await viewer('PUT', '/api/schedule/state', { kind: 'change', ifRev: 0, writeId: 'a'.repeat(32), doc: {} })).status).toBe(200)
}, 120_000)

afterAll(async () => {
    await server.stop()
}, 60_000)

beforeEach(async () => {
    await rm(join(server.saveDir, '__schedule-pauses'), { recursive: true, force: true })
    await rm(join(server.saveDir, '__schedule-outbox'), { recursive: true, force: true })
    setPageStorageMode({ kind: 'store2' })
    customV3ProviderMetaStore.length = 0
    customV3ProviderMetaStore.push({
        id: 'pluginmodel:::fake', name: 'Fake', shortName: 'Fake', fullName: 'Fake', internalID: 'pluginmodel:::fake', provider: LLMProvider.AsIs,
        format: LLMFormat.Plugin, flags: [], parameters: [], tokenizer: LLMTokenizer.Unknown,
    })
    resetToolGrantsForTests()
    resetToolAuditForTests()
    resetServerChatGrantsForTests()
    resetWire()
    createCount = 0
    hook = (_url, _init, forward) => forward()
    setNodeRunnerTransportForTests({
        fetch: (url, init) => {
            if (isCreate(url, init)) {
                createCount += 1
            }
            return hook(url, init, () => fetch(`${server.baseUrl}${url}`, { ...init, signal: undefined }))
        },
        authHeader: () => runner.token(),
        sleep: async () => { },
    })
}, 60_000)

afterEach(async () => {
    harness?.runner.stop()
    abortAllUtilityRuns()
    await settleFolderJournalForTests()
    folder?.dispose()
    setNodeRunnerTransportForTests(null)
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
}, 60_000)

describe('S1 and R1: a call is stored and the run ends', () => {
    test('one entry with the call as asked, no write, no report, no reply, and the run settled failed: paused', async () => {
        const r = await start()

        await r.runner.trigger()

        const [entry, ...rest] = await entries()
        expect(rest).toEqual([])
        expect(entry.state).toBe('waiting')
        expect(entry.pause.ask).toMatchObject({ tool: 'folder_write', url: FOLDER, pre: createHash('sha256').update('old\n').digest('hex') })
        expect(JSON.parse(entry.pause.ask.args)).toEqual(ARGS)
        expect(entry.pause.assistant).toBe(ASSISTANT)
        expect(entry.pause.itemAt).toBe(NOW - 2 * 86_400_000)
        expect(entry.pause.arm.at).toBe(NOW - 3 * 3_600_000)
        expect(entry.pause.arm.hash).toMatch(/^[0-9a-f]{64}$/)
        expect(entry.pause.tools).toEqual({ ran: 0, policy: 'deny', exceptions: [], undo: { ws: 'ws1', run: schedRunId(ITEM_ID, SLOT, SLOT_AT) } })
        expect(entry.pause.blob).toMatchObject({ kind: 'sched', id: ITEM_ID, slot: SLOT, slotAt: SLOT_AT, conversationId: CONVERSATION_ID, stamp: 'stamp-1' })
        expect(entry).toMatchObject({ question: 1 })
        expect((entry as unknown as { expires: number, storedAt: number }).expires - (entry as unknown as { storedAt: number }).storedAt).toBe(5 * 3_600_000)

        expect(writes()).toEqual([])
        expect(fileText('a.txt')).toBe('old\n')
        expect(await records()).toEqual([])
        expect(r.appends).toEqual([])
        expect(harness.ledger()).toMatchObject({ state: 'failed', reason: 'paused' })
        expect(r.creates()).toBe(1)
    })

    test('the stored bytes hold no key and no earlier tool output of the run', async () => {
        const r = await start({
            round: async (loop) => {
                folder.fake.file('b.txt', 'EARLIER-TOOL-OUTPUT-MARK\n')
                expect(textOf(await callMCPTool('folder_read', { path: 'b.txt' }, { mcpURL: FOLDER, toolLoop: loop }))).toContain('EARLIER-TOOL-OUTPUT-MARK')
                await write(loop)
            },
        })

        await r.runner.trigger()

        const [entry] = await entries()
        const stored = JSON.stringify(entry)
        expect(entry.pause.tools.ran).toBe(1)
        expect(stored).toContain(MARK)
        expect(stored).not.toContain('EARLIER-TOOL-OUTPUT-MARK')
        expect(stored).not.toContain('PRIVATE-KEY-MARK')
    })
})

describe('R6: one entry per run', () => {
    test('a second write of the same round is stopped, not stored', async () => {
        const r = await start({
            round: async (loop) => {
                await write(loop)
                await write(loop, { path: 'c.txt', text: 'two\n' })
            },
        })

        await r.runner.trigger()

        expect(await entries()).toHaveLength(1)
        expect(r.creates()).toBe(1)
        expect(r.steps.map((step) => step.outcome)).toEqual(['stopped', 'stopped'])
        expect(writes()).toEqual([])
        expect(await records()).toEqual([])
    })

    test('two writes under way at once make one create', async () => {
        const held = holdCreate()
        const calls: Array<Promise<unknown>> = []
        const r = await start({
            round: async (loop) => {
                calls.push(write(loop))
                await held.reached()
                calls.push(write(loop, { path: 'c.txt', text: 'two\n' }))
                await calls[1]
                held.release()
                await Promise.all(calls)
            },
        })

        await r.runner.trigger()

        expect(r.creates()).toBe(1)
        expect(await entries()).toHaveLength(1)
        expect(writes()).toEqual([])
    })
})

describe('R7: the entry carries what the run did', () => {
    test('the earlier refused call, the Undo scope, the server report and the usage of every attempt and of the one under way', async () => {
        let attempt = 0
        let refusals = 0
        hook = async (url, init, forward) => {
            if (isCreate(url, init) && refusals++ === 0) {
                return reply(413, { code: 'schedule-pause-too-large', error: 'x' })
            }
            return forward()
        }
        const r = await start({
            pickServer: true,
            round: async (loop, rest) => {
                attempt += 1
                if (attempt === 1) {
                    rest.usageSink?.({ modelKey: 'm', reported: { input: 100, output: 10, cacheRead: 1, cacheWrite: 2 }, estimated: null })
                    throw new Error('the provider dropped the reply')
                }
                rest.usageProgress?.({ input: 40, output: 4, cacheRead: 0, cacheWrite: 0 })
                await write(loop, { path: 'first.txt', text: 'one\n' })
                await write(loop)
            },
        })

        await r.runner.trigger()

        const [entry] = await entries()
        expect(entry.pause.tools.exceptions).toEqual([{ tool: 'folder_write', cap: 'folder-write', outcome: 'denied', reason: 'no-row', n: 1 }])
        expect(entry.pause.tools.undo).toEqual({ ws: 'ws1', run: schedRunId(ITEM_ID, SLOT, SLOT_AT) })
        expect(entry.pause.external).toEqual({ v: 1, servers: [{ name: 'Search', calls: 0, failed: 0, bytes: expect.any(Number), why: expect.any(String) }] })
        expect(entry.pause.blob.readRule.usage).toEqual({ input: 140, output: 14, cacheRead: 1, cacheWrite: 2 })
        expect(await records()).toEqual([])
        expect(harness.ledger()).toMatchObject({ state: 'failed', reason: 'paused' })
    })
})

describe('R8: a create without a clear answer', () => {
    test('nothing ran, the run ends not-delivered and no report is sent', async () => {
        let first = true
        hook = async (url, init, forward) => {
            if (isCreate(url, init)) {
                if (first) {
                    first = false
                    return reply(413, { code: 'schedule-pause-too-large', error: 'x' })
                }
                throw new Error('down')
            }
            return forward()
        }
        const r = await start({
            round: async (loop) => {
                await write(loop, { path: 'first.txt', text: 'one\n' })
                await write(loop)
            },
        })

        await r.runner.trigger()

        expect(harness.ledger()).toMatchObject({ state: 'failed', reason: 'not-delivered' })
        expect(r.creates()).toBe(4)
        expect(writes()).toEqual([])
        expect(r.appends).toEqual([])
        expect(await records()).toEqual([])
        expect(await entries()).toEqual([])
    })

    test('a create whose answer is lost after the server stored it ends the same way and keeps the question', async () => {
        hook = async (url, init, forward) => {
            const response = await forward()
            if (isCreate(url, init)) {
                throw new Error('lost')
            }
            return response
        }
        const r = await start()

        await r.runner.trigger()

        expect(harness.ledger()).toMatchObject({ state: 'failed', reason: 'not-delivered' })
        expect(await entries()).toHaveLength(1)
        expect(await records()).toEqual([])
        expect(writes()).toEqual([])
    })

    test('a schedule file that moved once is tried again and the call waits', async () => {
        let first = true
        hook = async (url, init, forward) => {
            if (isCreate(url, init) && first) {
                first = false
                return reply(409, { code: 'schedule-rev', error: 'x' })
            }
            return forward()
        }
        const r = await start()

        await r.runner.trigger()

        expect(r.creates()).toBe(2)
        expect(await entries()).toHaveLength(1)
        expect(harness.ledger()).toMatchObject({ state: 'failed', reason: 'paused' })
    })

    test('a restore found by the server ends the run interrupted with no report', async () => {
        const r = await start({ restoreGen: 7 })

        await r.runner.trigger()

        expect(harness.ledger()).toMatchObject({ state: 'failed', reason: 'interrupted' })
        expect(await entries()).toEqual([])
        expect(r.appends).toEqual([])
    })
})

describe('R8: a Stop while the question is being stored', () => {
    test('a stored question ends as stopped, and the claim is held until the create has ended', async () => {
        const held = holdCreate()
        const r = await start()

        const pass = r.runner.trigger()
        await held.reached()
        abortScheduledRuns('cancelled')
        await new Promise<void>((resolve) => { setTimeout(resolve, 100) })
        expect(harness.ledger()).toMatchObject({ state: 'claimed' })
        held.release()
        await pass

        expect(harness.ledger()).toMatchObject({ state: 'failed', reason: 'stopped' })
        expect(await entries()).toEqual([])
        const [record, ...rest] = await records()
        expect(rest).toEqual([])
        expect(record.header).toMatchObject({ kind: 'reply', key: PAUSE_KEY, needs: ['paused-call'], bodyBytes: 0 })
        expect(record.header.blob).toMatchObject({ kind: 'sched', id: ITEM_ID, stamp: 'stamp-1' })
        expect(record.header.blob.call).toEqual({ name: 'folder_write', summary: 'a.txt', outcome: 'stopped' })
        expect(record.header.blob).not.toHaveProperty('tools')
        expect(JSON.stringify(record.header)).not.toContain(MARK)
        expect(r.appends).toEqual([])
    })

    test('the landing record carries the earlier refused call, the server report and the usage', async () => {
        let refusals = 0
        let release: () => void = () => { }
        const held = new Promise<void>((resolve) => { release = resolve })
        let reached: () => void = () => { }
        const arrived = new Promise<void>((resolve) => { reached = resolve })
        hook = async (url, init, forward) => {
            if (!isCreate(url, init)) {
                return forward()
            }
            refusals += 1
            if (refusals === 1) {
                return reply(413, { code: 'schedule-pause-too-large', error: 'x' })
            }
            reached()
            await held
            return forward()
        }
        const r = await start({
            pickServer: true,
            round: async (loop, rest) => {
                rest.usageProgress?.({ input: 40, output: 4, cacheRead: 0, cacheWrite: 0 })
                await write(loop, { path: 'first.txt', text: 'one\n' })
                await write(loop)
            },
        })

        const pass = r.runner.trigger()
        await arrived
        abortScheduledRuns('cancelled')
        release()
        await pass

        const [record] = await records()
        expect(record.header.needs).toEqual(['tool-outcomes', 'external-transfer', 'paused-call'])
        expect(record.header.blob.tools).toMatchObject({ exceptions: [{ tool: 'folder_write', reason: 'no-row', n: 1 }] })
        expect(record.header.blob).toHaveProperty('external')
        expect(record.header.blob).toMatchObject({ readRule: { usage: { input: 40, output: 4 } } })
    })

    test('a kept record is sent with the claim id the server lists, also one this runner did not make', async () => {
        expect((await viewer('PUT', `/api/workspace/${ASSISTANT}/switch`, { on: true })).status).toBe(200)
        const held = holdCreate()
        const r = await start()
        const holding = hook
        let answering = false
        hook = async (url, init, forward) => (isFinish(url) && !answering ? reply(503, { error: 'x' }) : holding(url, init, forward))
        const pass = r.runner.trigger()
        await held.reached()
        abortScheduledRuns('cancelled')
        held.release()
        await pass
        expect(await records()).toEqual([])
        // The stored question is answered and claimed elsewhere before the runner's record arrives.
        const full = await (await viewer('GET', `/api/schedule/pauses/${PAUSE_KEY}`)).json() as { question: number, auth: unknown }
        expect((await viewer('POST', `/api/schedule/pauses/${PAUSE_KEY}/answer`, { question: full.question, d: 'once', auth: full.auth })).status).toBe(200)
        const elsewhere = await createNodePauseSeams(new Map())
        expect((await elsewhere?.claim(PAUSE_KEY, 'claim-of-another-page'))?.status).toBe(200)
        answering = true

        await r.runner.trigger()
        await r.runner.trigger()

        expect((await records()).map((record) => record.header.blob.call)).toEqual([{ name: 'folder_write', summary: 'a.txt', outcome: 'stopped' }])
        expect(await entries()).toEqual([])
        expect(writes()).toEqual([])
    })

    test('a finish that fails is kept and sent again by the next pass', async () => {
        const held = holdCreate()
        const r = await start()
        const holding = hook
        let finishes = 0
        hook = async (url, init, forward) => {
            if (isFinish(url)) {
                finishes += 1
                if (finishes <= 2) {
                    return reply(503, { error: 'x' })
                }
                return forward()
            }
            return holding(url, init, forward)
        }

        const pass = r.runner.trigger()
        await held.reached()
        abortScheduledRuns('cancelled')
        held.release()
        // The run's own try and the one of the pass that follows a claimed run fail.
        await pass
        expect(finishes).toBe(2)
        expect(await records()).toEqual([])
        expect(await entries()).toHaveLength(1)

        await r.runner.trigger()

        expect(finishes).toBe(3)
        expect((await records()).map((record) => record.header.key)).toEqual([PAUSE_KEY])
        expect(await entries()).toEqual([])
        await r.runner.trigger()
        expect(finishes).toBe(3)
    })

    test('a stop while a refused create is on its way reports the earlier refused call once', async () => {
        let calls = 0
        let release: () => void = () => { }
        const held = new Promise<void>((resolve) => { release = resolve })
        let reached: () => void = () => { }
        const arrived = new Promise<void>((resolve) => { reached = resolve })
        hook = async (url, init, forward) => {
            if (!isCreate(url, init)) {
                return forward()
            }
            calls += 1
            if (calls === 2) {
                reached()
                await held
            }
            return reply(413, { code: 'schedule-pause-too-large', error: 'x' })
        }
        const r = await start({
            round: async (loop) => {
                await write(loop, { path: 'first.txt', text: 'one\n' })
                await write(loop)
            },
        })

        const pass = r.runner.trigger()
        await arrived
        abortScheduledRuns('cancelled')
        await new Promise<void>((resolve) => { setTimeout(resolve, 100) })
        expect(harness.ledger()).toMatchObject({ state: 'claimed' })
        release()
        await pass

        expect(harness.ledger()).toMatchObject({ state: 'failed', reason: 'stopped' })
        const found = await records()
        expect(found.map((record) => record.header.kind)).toEqual(['exception-report'])
        expect(found[0].header.blob.tools).toMatchObject({ exceptions: [{ tool: 'folder_write', reason: 'no-row', n: 1 }] })
        expect(await entries()).toEqual([])
    })

    test('a clear refusal without a Stop lets the run go on as deny, and the reply reports once', async () => {
        hook = async (url, init, forward) => (isCreate(url, init) ? reply(409, { code: 'schedule-pause-full', error: 'x' }) : forward())
        const r = await start()

        await r.runner.trigger()

        expect(harness.ledger()).toMatchObject({ state: 'done' })
        const found = await records()
        expect(found.map((record) => record.header.kind)).toEqual(['reply'])
        expect(found[0].header.blob.tools).toMatchObject({ exceptions: [{ tool: 'folder_write', reason: 'no-row', n: 1 }] })
        expect(writes()).toEqual([])
        expect((await decisions()).filter((dec) => dec === 'refused')).toHaveLength(1)
    })
})

describe('a key that a restore left a record under', () => {
    test('the create is refused, so the run goes on as deny and reports the step instead of ending paused', async () => {
        const header = JSON.stringify({ v: 1, kind: 'reply', key: PAUSE_KEY, restoreGen: 0, at: NOW - 1, needs: ['paused-call'], bodyBytes: 0, blob: {} })
        const r = await start()
        // The server keeps what it made: a directory an earlier row removed is not made again by it.
        await mkdir(join(server.saveDir, '__schedule-outbox'), { recursive: true })
        expect((await outboxAppend(header, '')).status).toBe(200)
        const state = JSON.parse(await readFile(join(server.saveDir, '__schedule-state.json'), 'utf8')) as { rev: number }
        // A restore that clears the state under the same restore generation: the record is dropped by its epoch.
        expect((await viewer('PUT', '/api/schedule/state', { kind: 'restore-clear', ifRev: state.rev, writeId: 'b'.repeat(32), doc: {} })).status).toBe(200)

        await r.runner.trigger()

        expect(harness.ledger()).toMatchObject({ state: 'done' })
        const reply = (await records()).find((record) => record.header.key !== PAUSE_KEY)
        expect(reply?.header.kind).toBe('reply')
        expect(reply?.header.blob.tools).toMatchObject({ exceptions: [{ tool: 'folder_write', reason: 'no-row', n: 1 }] })
        expect(await entries()).toEqual([])
        expect(writes()).toEqual([])
    })
})

describe('a runner without the pauses seam', () => {
    test('a pause item runs as deny: no pause request, the refusal reported with the reply', async () => {
        const seen: string[] = []
        hook = async (url, init, forward) => {
            seen.push(url)
            return forward()
        }
        const r = await start({ pauses: false })

        await r.runner.trigger()

        expect(seen.filter((url) => url.includes('pauses') || url.endsWith('/api/caps'))).toEqual([])
        expect(harness.ledger()).toMatchObject({ state: 'done' })
        expect((await records()).map((record) => record.header.kind)).toEqual(['reply'])
        expect(writes()).toEqual([])
        expect(await entries()).toEqual([])
    })
})
