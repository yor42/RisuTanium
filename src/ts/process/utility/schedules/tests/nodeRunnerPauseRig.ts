/**
 * What the resume rows share: a real `server.cjs` with a paired runner, the real schedule runner over it, the folder behind the
 * wire and the viewer's side of a waiting call. The test file that uses it declares the module mocks.
 */
import { readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import type { OpenAIChat } from '../../../index.svelte'
import type { requestDataResponse } from '../../../request/request'
import type { UsageSinkEntry } from '../../../../usage/usageCapture'
import type { ToolLoopState, ToolStep } from '../../../request/toolLoop'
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
import { abortAllUtilityRuns, onUtilityRunStarted } from '../../utilityRuns.svelte'
import { createConversation, getSavedConversation, newConversationRecord } from '../../conversations/conversationStore'
import { createNodeIntakeHost, importSetAside, nodeIntakeSeams } from '../nodeIntakeHost'
import { createScheduleIntake } from '../scheduleIntake'
import { createScheduledRunner, type NodeRunnerSeams, type ScheduledRunner, type ScheduledRunSeams } from '../scheduledRun'
import { createWaitingReplies } from '../waitingReplies'
import { runIdsOf } from '../scheduleList'
import { createNodePauseSeams, type NodePauseSeams } from '../nodePauses'
import { unattendedLoopFor } from '../unattendedRun'
import { createSchedule } from '../scheduleStore'
import { makeArm, scheduleArmHash } from '../scheduleArmHash'
import { scheduleRunModel } from '../scheduleRunTarget'
import { isInFlight, type ScheduleClaimTicket } from '../scheduleClaimRegistry'
import { schedRecordKey } from '../scheduleRecordKey'
import { outboxAppend, outboxBody, outboxList, setNodeRunnerTransportForTests } from '../nodeRunnerTransport'
import { startNodeServer, type NodeServerFixture } from '../../../../storage/tests/nodeServerFixture'
import { FAST_RUNNER_POLL, createKeyPair, loginAndPair, type TestKeyPair } from '../../../../storage/tests/nodeScheduleKeys'
import { CONVERSATION_ID, ITEM_ID, NOW, SLOT, SLOT_AT, setup, type Harness } from './scheduledRunHarness'
import { resetWire } from './runServicesRig'

export const ASSISTANT = '11111111-2222-4333-8444-555555555555'
export const FOLDER = 'internal:folder'
/** Text that only the file content holds; it must reach the entry and never a record. */
export const MARK = 'PRIVATE-CONTENT-MARK'
export const ARGS = { path: 'a.txt', text: `${MARK}\n` }
const GRANTS_HEX = Buffer.from('consent/workspace-tool-grants.json', 'utf-8').toString('hex')

export const keyOf = (itemId: string = ITEM_ID) => schedRecordKey(itemId, SLOT, SLOT_AT, 6)

export type Hook = (url: string, init: RequestInit, forward: () => Promise<Response>) => Promise<Response>
export const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
export const pass: Hook = (_url, _init, forward) => forward()

export const isClaim = (url: string) => url.endsWith('/claim')
export const isFinish = (url: string) => url.endsWith('/finish')

export type Request = { method: string, url: string }

export type OutboxRecord = { header: Record<string, unknown> & { key: string, needs?: string[], blob: Record<string, unknown> & { call?: { name: string, summary: string, outcome: string, reason?: string }, tools?: { ran: number, exceptions: unknown[] } } } }

export type Entry = {
    state: string
    question: number
    expired: boolean
    voided?: boolean
    claim?: { id: string }
    auth: { epoch: string | null, grants: number }
    pause: { ask: { args: string, pre: string }, blob: Record<string, unknown> }
}

export type Round = (loop: ToolLoopState) => Promise<void>

export const write = (loop: ToolLoopState, args: unknown = ARGS) => callMCPTool('folder_write', args, { mcpURL: FOLDER, toolLoop: loop })
export const oneWrite: Round = async (loop) => { await write(loop) }

/** The preset's model by default: a utility chat can use it, and its request format (Vertex) is not on the list a run goes on with. */
export const UNTESTED_MODEL = 'gemini-3.5-flash-vertex'
/** A model whose format a run goes on with; the fixtures of the earlier build were made with it. */
export const TESTED_MODEL = 'gpt4o'

export type StartOptions = {
    round?: Round
    itemExtra?: Record<string, unknown>
    caps?: Record<string, number>
    /** Uses a model a run goes on with after an answer. */
    goesOn?: boolean
}

/** What the request seam is given that a row may answer from. */
export type ProviderRest = { previewBody?: boolean, toolLoop: ToolLoopState, formated: OpenAIChat[], usageSink?: (entry: UsageSinkEntry) => void }
/** Answers request `request` (counted from 1) without playing the round; null leaves it to the round. */
export type Respond = (request: number, rest: ProviderRest) => requestDataResponse | null

/** A request held on its way to the server until `release`. Only the first one that matches is held. */
export type Held = { reached: () => Promise<void>, release: (answer?: () => Promise<Response>) => void }

export function createPauseRig(h: { store: ByteStore | null }, folders: { canon: string }) {
    let server: NodeServerFixture
    let runnerKey: TestKeyPair
    let harness: Harness
    let folder: FolderRig | undefined
    let hook: Hook = pass
    let requests: Request[] = []
    let started = 0
    let stopCounting = () => { }
    let providerRequests = 0
    let steps: ToolStep[] = []
    /** The loops whose step hook already also feeds `steps`; one loop serves every request of a run. */
    const hooked = new WeakSet<ToolLoopState>()
    let round: Round = oneWrite
    /** The prompt of each request the model was sent, previews not counted. */
    let prompts: OpenAIChat[][] = []
    let respond: Respond | null = null
    let wrapPauses: (seams: NodePauseSeams) => NodePauseSeams = (seams) => seams
    const tickets = new Map<string, ScheduleClaimTicket>()
    /** The requests sent to the server since it last started: its schedule limiter counts them. */
    let load = 0
    /** What the page's ticket probe answers, as the runner page's boot builds it. */
    const held = (): ScheduleClaimTicket[] => [...tickets].filter(([key]) => isInFlight(key)).map(([, ticket]) => ticket)

    async function viewer(method: string, path: string, body?: unknown): Promise<Response> {
        const headers: Record<string, string> = { 'risu-auth': await server.authHeader() }
        if (body !== undefined) {
            headers['content-type'] = 'application/json'
        }
        load += 1
        return fetch(`${server.baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    }

    const request = vi.fn(async (_copy: unknown, rest: ProviderRest) => {
        if (rest.previewBody === true) {
            return { type: 'success', result: JSON.stringify({ url: 'https://api.example.test/v1/chat', headers: {}, body: {} }) }
        }
        providerRequests += 1
        prompts.push(rest.formated.map((message) => ({ ...message })))
        const scripted = respond?.(providerRequests, rest)
        if (scripted !== undefined && scripted !== null) {
            return scripted
        }
        if (!hooked.has(rest.toolLoop)) {
            hooked.add(rest.toolLoop)
            const earlier = rest.toolLoop.onStep
            rest.toolLoop.onStep = (step) => {
                steps.push(step)
                earlier?.(step)
            }
        }
        await round(rest.toolLoop)
        return rest.toolLoop.signal?.aborted === true ? { type: 'fail', result: 'stopped' } : { type: 'success', result: 'Good morning!' }
    })

    const node: NodeRunnerSeams = {
        append: async (headerLine, body64) => {
            const answer = await outboxAppend(headerLine, body64)
            return { status: answer.status, code: (answer.body as { code?: string } | null)?.code ?? null }
        },
        outboxFull: async () => rig.outboxFull,
        restoreGen: async () => 0,
        plugins: async () => 'go',
        baselineStamp: () => ({ known: true, stamp: rig.stamp }),
        pauses: async () => {
            const made = await createNodePauseSeams(tickets)
            return made === null ? null : wrapPauses(made)
        },
    }

    let seams: ScheduledRunSeams

    /** The reader as the runner page's boot builds it, over the page's own database, whose tree is current here. */
    const waitingReader = (): NonNullable<NodeRunnerSeams['waitingReplies']> => createWaitingReplies({
        list: (cursor) => outboxList({ ...(cursor === undefined ? {} : { cursor }), limit: 64, cls: 'deliver' }),
        body: outboxBody,
        stamp: () => node.baselineStamp(),
        runIds: () => runIdsOf(DBState.db),
        saved: getSavedConversation,
        currentTree: async (judge) => ({ current: true, value: judge() }),
        sleep: async () => { },
        now: () => Date.now(),
    })

    /** The runner's own requests: its key, the row's hook and the request log. */
    const useRunnerTransport = (): void => {
        setNodeRunnerTransportForTests({
            fetch: (url, init) => {
                requests.push({ method: init.method ?? 'GET', url })
                load += 1
                return hook(url, init, () => fetch(`${server.baseUrl}${url}`, { ...init, signal: undefined }))
            },
            authHeader: () => runnerKey.token(),
            sleep: async () => { },
        })
    }

    const rig = {
        stamp: 'stamp-1',
        outboxFull: false,
        /** `loopFor` as the runner page starts it; a row may replace it. */
        loopFor: unattendedLoopFor as NonNullable<ScheduledRunSeams['loopFor']>,
        tickets,
        held,
        viewer,
        useRunnerTransport,
        get server() { return server },
        get harness() { return harness },
        get folder() { return folder as FolderRig },
        /** A token of the paired runner's key, as its requests carry it. */
        runnerToken: () => runnerKey.token(),
        get steps() { return steps },
        get seams() { return seams },
        get requests() { return requests },
        /** The requests the model was sent, previews not counted. */
        providerRequests: () => providerRequests,
        /** The last user turn of request `n`, counted from 1. */
        userTurn: (n: number): string | undefined => prompts[n - 1]?.filter((message) => message.role === 'user').at(-1)?.content,
        setResponse(next: Respond) { respond = next },
        /** Changes the server calls the runner gets. */
        setPauses(next: (seams: NodePauseSeams) => NodePauseSeams) { wrapPauses = next },
        runSlots: () => started,
        setHook(next: Hook) { hook = next },
        setRound(next: Round) { round = next },
        claims: () => requests.filter((sent) => sent.method === 'POST' && isClaim(sent.url)).length,
        finishes: () => requests.filter((sent) => sent.method === 'POST' && isFinish(sent.url)).length,
        writes: () => (folder as FolderRig).sent.filter((sent) => sent.cmd === 'folder_write'),
        fileText: (path: string) => (folder as FolderRig).fake.dump().files[path]?.text,

        async beforeAll() {
            server = await startNodeServer({ env: { ...FAST_RUNNER_POLL } })
            runnerKey = await createKeyPair()
            await loginAndPair(server.baseUrl, server.saveDir, runnerKey)
            expect((await viewer('PUT', '/api/schedule/state', { kind: 'change', ifRev: 0, writeId: 'a'.repeat(32), doc: {} })).status).toBe(200)
            expect((await viewer('PUT', `/api/workspace/${ASSISTANT}/switch`, { on: true })).status).toBe(200)
        },
        async afterAll() {
            await server.stop()
        },
        async beforeEach() {
            // A fresh process has a fresh request bucket, so no row meets the limit of another's requests.
            if (load > 250) {
                await server.halt()
                await rm(join(server.saveDir, '__schedule.lock'), { force: true })
                await server.restart()
                load = 0
            }
            // The files are removed and the directories kept: the server remembers that it made them.
            for (const name of ['__schedule-pauses', '__schedule-outbox']) {
                const dir = join(server.saveDir, name)
                for (const file of await readdir(dir).catch(() => [])) {
                    await rm(join(dir, file), { recursive: true, force: true })
                }
            }
            expect((await viewer('PUT', `/api/workspace/${ASSISTANT}/switch`, { on: true })).status).toBe(200)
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
            hook = pass
            requests = []
            started = 0
            providerRequests = 0
            steps = []
            round = oneWrite
            prompts = []
            respond = null
            wrapPauses = (seams) => seams
            rig.stamp = 'stamp-1'
            rig.outboxFull = false
            rig.loopFor = unattendedLoopFor
            tickets.clear()
            stopCounting = onUtilityRunStarted(() => { started += 1 })
            node.waitingReplies = waitingReader()
            useRunnerTransport()
        },
        async afterEach() {
            seams && rig.runner?.stop()
            stopCounting()
            abortAllUtilityRuns()
            await settleFolderJournalForTests()
            folder?.dispose()
            setNodeRunnerTransportForTests(null)
            resetPageStorageModeForTests()
            vi.restoreAllMocks()
        },

        runner: undefined as ScheduledRunner | undefined,
        /** A new runner over the same page: one that keeps nothing in memory. */
        newRunner: (): ScheduledRunner => createScheduledRunner(seams),

        async start(options: StartOptions = {}): Promise<ScheduledRunner> {
            harness = await setup({
                itemExtra: { tools: true, onException: 'pause', pauseHours: 5, ...options.itemExtra },
                auth: { tools: true, files: true },
                conversationExtra: { assistantId: ASSISTANT },
                presetExtra: { model: options.goesOn === true ? TESTED_MODEL : UNTESTED_MODEL },
            })
            folder = createRig(h)
            folders.canon = folder.canon
            const db = DBState.db as unknown as { utilityWorkspaces: unknown[], utilityAssistants: unknown[], openAIKey: string }
            db.utilityWorkspaces = [{ id: 'ws1', name: 'A', createdAt: 1, files: [] }]
            db.utilityAssistants = [{ v: 1, id: ASSISTANT, presetId: 'p1', name: 'Fixer' }]
            db.openAIKey = 'sk-PRIVATE-KEY-MARK'
            await folder.bind()
            folder.fake.file('a.txt', 'old\n')
            if (options.caps !== undefined) {
                harness.put({ ...harness.file(), caps: options.caps })
            }
            round = options.round ?? oneWrite
            seams = {
                ...harness.seams,
                request: request as unknown as ScheduledRunSeams['request'],
                nodeRunner: node,
                storeKind: async () => 'node',
                loopFor: (run) => rig.loopFor(run),
                sleep: async (ms) => { harness.sleeps.push(ms); harness.clock.now += ms },
            }
            rig.runner = createScheduledRunner(seams)
            return rig.runner
        },

        /** A second schedule item, in its own conversation when one is named; a member set to undefined is left out. */
        async addItem(id: string, extra: Record<string, unknown> = {}, conversation?: { id: string, assistantId: string }) {
            const db = DBState.db as Database
            if (conversation !== undefined) {
                const made = createConversation({
                    id: conversation.id, record: newConversationRecord({ workspaceId: null, preset: null, firstText: id, at: NOW - 86_400_000, assistantId: conversation.assistantId }), turns: [],
                })
                expect(made.ok).toBe(true)
            }
            const [first] = db.utilitySchedules as unknown as Array<Record<string, unknown>>
            const item = {
                ...JSON.parse(JSON.stringify(first)) as Record<string, unknown>, id,
                target: { kind: 'utility', conversationId: conversation?.id ?? CONVERSATION_ID }, ...extra,
            }
            const created = createSchedule(JSON.parse(JSON.stringify(item)) as Parameters<typeof createSchedule>[0])
            expect(created).toEqual({ ok: true })
            await rig.arm(id)
        },
        /** Arms the item `id` with its hash of now; `at` is what the arm says it was made at. */
        async arm(id: string, at: number = NOW - 3 * 3_600_000, auth = { tools: true, files: true }) {
            const db = DBState.db as Database
            const item = (db.utilitySchedules as unknown as Array<Record<string, unknown>>).find((candidate) => candidate.id === id)
            const model = scheduleRunModel(db, db.taskPresets[0])
            const hash = await scheduleArmHash(item, model) as string
            const file = harness.file()
            harness.put({ ...file, arms: { ...(file.arms as Record<string, unknown>), [id]: makeArm(hash, at, auth) } })
        },

        /** Runs a pass that stores a waiting call and answers its key. */
        async pause(runner: ScheduledRunner = rig.runner as ScheduledRunner): Promise<string> {
            await runner.trigger()
            expect(await rig.listed()).toContain(keyOf())
            return keyOf()
        },
        async listed(): Promise<string[]> {
            const body = await (await viewer('GET', '/api/schedule/pauses')).json() as { items: Array<{ key: string }> }
            return body.items.map((item) => item.key)
        },
        full: async (key: string): Promise<Entry> => await (await viewer('GET', `/api/schedule/pauses/${key}`)).json() as Entry,
        async answer(key: string, d: 'once' | 'deny' = 'once'): Promise<void> {
            const entry = await rig.full(key)
            const body = { question: entry.question, d, ...(d === 'once' ? { auth: entry.auth } : {}) }
            expect((await viewer('POST', `/api/schedule/pauses/${key}/answer`, body)).status).toBe(200)
        },
        /** Changes what the server stored of an entry, as time or a newer writer would. */
        async editEntry(key: string, edit: (entry: Record<string, unknown>) => void): Promise<void> {
            const path = join(server.saveDir, '__schedule-pauses', `${key}.json`)
            const entry = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>
            edit(entry)
            await writeFile(path, JSON.stringify(entry))
        },
        expire: (key: string) => rig.editEntry(key, (entry) => { entry.expires = 1 }),
        /** A write of the grants file, which raises its revision. */
        async writeGrants(): Promise<void> {
            const headers: Record<string, string> = { 'risu-auth': await server.authHeader(), 'file-path': GRANTS_HEX, 'content-type': 'application/octet-stream' }
            expect((await fetch(`${server.baseUrl}/api/write`, { method: 'POST', headers, body: '{"v":1,"grants":[]}' })).status).toBe(200)
        },
        async records(): Promise<OutboxRecord[]> {
            const listed = await (await viewer('GET', '/api/schedule/outbox?limit=20')).json() as { items: Array<{ header: string }> }
            return listed.items.map((item) => ({ header: typeof item.header === 'string' ? JSON.parse(item.header) : item.header }))
        },
        /** Imports the landing records into the page's conversation with the real intake, as the attended page does. */
        /** `lost` names requests of this import that get no answer, as for a page that was cut off there. */
        async importRecords(lost?: (url: string, init: RequestInit) => boolean): Promise<void> {
            setNodeRunnerTransportForTests({
                fetch: (url, init) => (lost?.(url, init) === true
                    ? Promise.reject(new TypeError('lost'))
                    : fetch(`${server.baseUrl}${url}`, { ...init, signal: undefined })),
                authHeader: () => server.authHeader(),
            })
            let marks = 0
            let committed = 0
            const commit = {
                getMarkCount: () => marks, getCommittedMarkCount: () => committed, afterNextCommit: () => { },
                requestSaveNow: () => { marks += 1; committed = marks }, isStopped: () => false, onStopped: () => () => { },
                setTimer: (callback: () => void) => setTimeout(callback, 0) as unknown as number, clearTimer: (handle: number) => clearTimeout(handle), now: () => Date.now(),
            }
            const host = createNodeIntakeHost()
            const seams = {
                ...nodeIntakeSeams(host),
                commitDeps: () => commit,
                stamp: () => ({ known: true as const, stamp: 'stamp-1' }),
                proveDead: async <T>(judge: () => T) => ({ current: true as const, value: judge() }),
                emit: () => { },
            }
            await createScheduleIntake(seams).start('visible')
            // As `startNodeScheduleIntake` does: the summaries and checklists of the same listing, after the replies.
            await importSetAside(host.takeSummaries(), { ...seams, currentTree: seams.proveDead, conversationGone: () => false })
        },
        turns: () => getSavedConversation(CONVERSATION_ID)!.turns,
        /** How many requests to a route of a waiting call (`claim`, `continue`, `finish`) were sent. */
        posts: (route: string) => requests.filter((sent) => sent.method === 'POST' && sent.url.endsWith(`/${route}`)).length,
        async decisions(): Promise<string[]> {
            await flushAudit()
            return (await listAudit()).map((entry) => entry.dec)
        },
        hold(match: (url: string, init: RequestInit) => boolean, then: Hook = pass): Held {
            let reached = () => { }
            const arrived = new Promise<void>((resolve) => { reached = resolve })
            let release: (answer?: () => Promise<Response>) => void = () => { }
            const held = new Promise<(() => Promise<Response>) | undefined>((resolve) => { release = resolve })
            let once = false
            hook = async (url, init, forward) => {
                if (once || !match(url, init)) {
                    return then(url, init, forward)
                }
                once = true
                reached()
                const answer = await held
                return answer === undefined ? forward() : answer()
            }
            return { reached: () => arrived, release }
        },
    }
    return rig
}

export type PauseRig = ReturnType<typeof createPauseRig>
