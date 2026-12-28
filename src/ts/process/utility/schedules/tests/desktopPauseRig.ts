/**
 * What the desktop pause tests share: the real runner with the desktop boot's `pagePause`, over the real claim port, the
 * conversation writer, the tool loop, the gate, the local pause store and the folder client. FAKE: the model (the request seam
 * plays the provider's tool round), the native folder side behind the invoke wire, the byte store, the save loop and the
 * clock. The test file declares the module mocks and passes its `vi.hoisted` store holder in. Synthetic data only.
 * `appData` turns the schedule's app-data switch on, with two closed characters the assistant may always read.
 */
import { expect, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { recordBootBaseline, resetBootBaselineForTests } from '../../../../storage/store2/baselineStamp'
import { resetPageStorageModeForTests, setPageStorageMode } from '../../../../storage/pageStorageMode'
import { DBState } from '../../../../stores.svelte'
import type { OpenAIChat } from '../../../index.svelte'
import type { ToolLoopState } from '../../../request/toolLoop'
import { addReadGrant } from '../../../mcp/appdata/appDataReadGrants'
import type { UsageSinkEntry } from '../../../../usage/usageCapture'
import { resetAutoApproveForTests } from '../../../mcp/autoApprove.svelte'
import { folderGrantRunCount, folderGrantRunEnded, resetFolderGrantsForTests } from '../../../mcp/folder/folderGrants'
import { folderRootKey } from '../../../mcp/folder/folderUndo'
import { callMCPTool } from '../../../mcp/mcp'
import { resetToolAuditForTests } from '../../../mcp/toolAudit'
import { resetToolGrantsForTests } from '../../../mcp/toolGrants'
import { createRig, type Rig } from '../../../mcp/folder/tests/folderUndoRig'
import { defaultFolderReply } from '../../../mcp/folder/tests/folderWire'
import { getSavedConversation } from '../../conversations/conversationStore'
import type { Turn } from '../../conversations/conversationModel'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { createDesktopPagePause, createDesktopToolPauses, type DesktopPauseDeps } from '../desktopPauses'
import { resetPageRunMirrorForTests } from '../pageRunMirror.svelte'
import { pageMessageId, pageReplyId } from '../schedTools'
import { schedRecordKey } from '../scheduleRecordKey'
import { reportPageRun } from '../scheduleToolReport'
import { openRunFolders } from '../runFolderGrants'
import { createScheduledRunner, type PageRunReport, type ScheduledRunSeams, type ScheduledRunner } from '../scheduledRun'
import { TOOL_PAUSES_KEY, resetToolPausesForTests } from '../toolPausesFile'
import { unattendedLoopFor } from '../unattendedRun'
import { CONVERSATION_ID, ITEM_ID, NOW, OWNER, SLOT, SLOT_AT, setup, type Harness, type SetupOptions } from './scheduledRunHarness'

export const ASSISTANT = '11111111-2222-4333-8444-555555555555'
export const FOLDER = 'internal:folder'
export const ALL_RIGHTS = ['discover', 'read', 'create', 'modify', 'move', 'delete']
export const HANDLE = 'a'.repeat(32)
export const grantId = (n: number): string => String(n).repeat(32)
/** The key of the waiting call of the harness's item and slot. */
export const KEY = schedRecordKey(ITEM_ID, SLOT, SLOT_AT, 6)
/** The ids of the run's own message and of the landed pair. */
export const MESSAGE_ID = pageMessageId(ITEM_ID, SLOT, SLOT_AT)
export const REPLY_ID = pageReplyId(ITEM_ID, SLOT, SLOT_AT)
export const PAIR_IDS = [`${KEY}/u`, `${KEY}/a`]
export const SCHEDULE_TEXT = 'good morning'
export const HOUR = 3_600_000
export const TOOL_PAUSES_STORE_KEY = TOOL_PAUSES_KEY
/** The assistant's reads epoch of a rig with `appData`. */
export const EPOCH = 'e1'

/** A closed character of a rig with `appData`. */
const character = (chaId: string): Record<string, unknown> => ({
    type: 'character', chaId, name: `Name ${chaId}`, desc: 'd0', firstMessage: 'f0', systemPrompt: 's0', creatorNotes: '', backgroundHTML: '',
    chatPage: 0, chats: [{ id: `${chaId}-chat`, message: [], note: '', name: '', localLore: [] }],
    globalLore: [], customscript: [], alternateGreetings: ['g0'], triggerscript: [],
})

/** One remembered folder as `folder_grants_list` reports it. */
export type GrantRow = Record<string, unknown> & { id: string, label: string, canon: string, state: string }

/** One stored entry as it lies in the file. */
export type StoredEntry = Record<string, unknown> & {
    state: string
    question: number
    expires: number
    claim?: { id: string }
    pause: Record<string, unknown> & { folderKey?: string, blob: Record<string, unknown>, ask: Record<string, unknown> }
}

export type Sent = { formated: OpenAIChat[], toolLoop: ToolLoopState, usageSink?: (entry: UsageSinkEntry) => void }
export type Round = (loop: ToolLoopState, request: number) => Promise<unknown>

export const write = (loop: ToolLoopState, path = 'a.txt', text = 'new\n', folder = 'docs') =>
    callMCPTool('folder_write', { folder, path, text }, { mcpURL: FOLDER, toolLoop: loop })

export type RigStart = {
    round?: Round
    reply?: string
    itemExtra?: Record<string, unknown>
    setupExtra?: SetupOptions
    deps?: DesktopPauseDeps
    seams?: Partial<ScheduledRunSeams>
    appData?: boolean
}

export function createDesktopRig(h: { store: ByteStore | null }) {
    let harness: Harness
    let folder: Rig
    let runner: ScheduledRunner
    let seams: ScheduledRunSeams
    let round: Round = async (loop, request) => { if (request === 1) { await write(loop) } }
    let replyText = 'Done.'
    let pauseDeps: DesktopPauseDeps = {}
    let extraSeams: Partial<ScheduledRunSeams> = {}
    let prompts: OpenAIChat[][] = []
    let reports: PageRunReport[] = []
    let usage: (UsageSinkEntry | null)[] = []
    let failing = new Set<number>()

    const request = vi.fn(async (_copy: unknown, sent: Sent) => {
        prompts.push(sent.formated.map((message) => ({ ...message })))
        const n = prompts.length
        const entry = usage[n - 1]
        if (entry) {
            sent.usageSink?.(entry)
        }
        await round(sent.toolLoop, n)
        if (failing.has(n)) {
            return { type: 'fail', result: 'provider down', noRetry: true }
        }
        return sent.toolLoop.signal?.aborted === true ? { type: 'fail', result: 'stopped' } : { type: 'success', result: replyText }
    })

    const rig = {
        /** The remembered folders the native side lists; a row may be replaced or removed. */
        rows: [] as GrantRow[],
        row: (n: number, label: string, over: Record<string, unknown> = {}): GrantRow => ({
            id: grantId(n), subject: { kind: 'assistant', id: ASSISTANT }, label, canon: n === 1 ? folder.canon : `C:\\work\\${label}-${n}`, rights: ALL_RIGHTS,
            duration: 'remembered', state: 'ok', at: n, name: null, auto: null, always: { changes: false, delete: null }, ...over,
        }),
        get harness() { return harness },
        get folder() { return folder },
        get runner() { return runner },
        get seams() { return seams },
        get now() { return harness.clock.now },
        get reports() { return reports },
        prompts: () => prompts,
        providerRequests: () => prompts.length,
        /** The user turns of request `n`, counted from 1. */
        userTurns: (n: number): string[] => (prompts[n - 1] ?? []).filter((message) => message.role === 'user').map((message) => message.content),
        setRound(next: Round) { round = next },
        setReply(next: string) { replyText = next },
        /** Request `n`, counted from 1, fails after its round. */
        failRequest(n: number) { failing.add(n) },
        /** The usage request `n` reports, counted from 1. */
        setUsage(next: (UsageSinkEntry | null)[]) { usage = next },
        turns: (): Turn[] => getSavedConversation(CONVERSATION_ID)!.turns,
        turnIds: (): string[] => rig.turns().map((turn) => turn.id),
        writes: () => folder.sent.filter((sent) => sent.cmd === 'folder_write'),
        fileText: (path = 'a.txt') => folder.fake.dump().files[path]?.text,

        /** The store the window that asks would use. */
        pauses: () => createDesktopToolPauses(() => harness.clock.now),
        fileBytes: (): string | undefined => {
            const bytes = (h.store as ByteStore & { files: Map<string, Uint8Array> }).files.get(TOOL_PAUSES_KEY)
            return bytes === undefined ? undefined : new TextDecoder().decode(bytes)
        },
        entry: (key = KEY): StoredEntry | undefined => {
            const text = rig.fileBytes()
            return text === undefined ? undefined : (JSON.parse(text) as { items: Record<string, StoredEntry> }).items[key]
        },
        putEntry(entry: unknown, key = KEY) {
            const text = rig.fileBytes()
            const doc = text === undefined ? { v: 1, items: {} as Record<string, unknown> } : JSON.parse(text) as { v: number, items: Record<string, unknown> }
            doc.items[key] = entry
            ;(h.store as ByteStore & { files: Map<string, Uint8Array> }).files.set(TOOL_PAUSES_KEY, new TextEncoder().encode(JSON.stringify(doc)))
        },
        editEntry(edit: (entry: StoredEntry) => void, key = KEY) {
            const entry = rig.entry(key)!
            edit(entry)
            rig.putEntry(entry, key)
        },

        async answer(d: 'once' | 'deny' = 'once', key = KEY) {
            const store = rig.pauses()
            const read = (await store.read(key)).body as { question: number, auth: { epoch: string | null, grants: number } }
            const body = d === 'deny'
                ? { question: read.question, d }
                : { question: read.question, d, auth: { epoch: read.auth.epoch as string, grants: read.auth.grants } }
            return await store.answer(key, body)
        },

        /** A runner over the same page and conversation that keeps nothing in memory, as after a restart. */
        newRunner(): ScheduledRunner {
            runner?.stop()
            seams = {
                ...harness.seams,
                request: request as unknown as ScheduledRunSeams['request'],
                loopFor: (run) => unattendedLoopFor(run, openRunFolders),
                pageReport: async (report) => { reports.push(report); await reportPageRun(report) },
                pagePause: createDesktopPagePause(OWNER, { now: () => harness.clock.now, commitDeps: harness.loop.deps, report: async (report) => { reports.push(report) }, ...pauseDeps }),
                sleep: async (ms) => { harness.sleeps.push(ms); harness.clock.now += ms },
                ...extraSeams,
            }
            runner = createScheduledRunner(seams)
            return runner
        },

        /** Runs the first pass of a fresh runner and expects a stored question. */
        async pause() {
            await runner.trigger()
            expect(rig.entry()).toBeDefined()
            return rig.entry()!
        },

        async start(options: RigStart = {}): Promise<ScheduledRunner> {
            harness = await setup({
                itemExtra: { tools: true, onException: 'pause', pauseHours: 5, ...options.itemExtra },
                auth: { tools: true, files: true, ...(options.appData ? { appData: true } : {}) },
                conversationExtra: { assistantId: ASSISTANT, ...(options.appData ? { mode: 'hybrid' } : {}) },
                presetExtra: { model: 'gpt4o' },
                ...options.setupExtra,
            })
            folder = createRig(h)
            folder.fake.grant(HANDLE, { rights: ALL_RIGHTS as never })
            folder.fake.file('a.txt', 'old\n')
            rig.rows = [rig.row(1, 'docs')]
            const prior = folder.fw.reply
            folder.fw.reply = (cmd, args, wireOptions) => {
                switch (cmd) {
                    case 'folder_grants_list': return { grants: rig.rows, store: 'loaded' }
                    case 'folder_run_open': {
                        const { grants } = args as { grants: string[] }
                        const openable = grants.filter((grant) => rig.rows.some((row) => row.id === grant && row.state === 'ok'))
                        return {
                            run: 'run-1',
                            handles: openable.map((grant) => ({ grant, handle: grant === grantId(1) ? HANDLE : `f${grant.slice(1)}`, rights: ALL_RIGHTS, auto: null })),
                            refused: grants.filter((grant) => !openable.includes(grant)).map((grant) => ({ grant, code: 'root-missing' })),
                        }
                    }
                    case 'folder_run_close':
                    case 'folder_page_reset': return defaultFolderReply(cmd)
                    default: return prior(cmd, args, wireOptions)
                }
            }
            const db = DBState.db as unknown as { utilityAssistants: unknown[] }
            db.utilityAssistants = [{ v: 1, id: ASSISTANT, presetId: 'p1', name: 'Fixer', ...(options.appData ? { readsAppData: true, readsEpoch: EPOCH } : {}) }]
            if (options.appData) {
                Object.assign(DBState.db as unknown as Record<string, unknown>, {
                    characters: [character('C'), character('D')], characterOrder: ['C', 'D'], modules: [], enabledModules: [],
                    personas: [{ id: 'p', name: 'Me', personaPrompt: 'old persona', note: '', icon: '' }], selectedPersona: 0,
                    botPresets: [], botPresetsId: 0, loadouts: [], plugins: [], temperature: 80, username: 'Me', personaPrompt: 'old persona',
                })
                await addReadGrant(ASSISTANT, 'C', EPOCH)
                await addReadGrant(ASSISTANT, 'D', EPOCH)
            }
            round = options.round ?? (async (loop, n) => { if (n === 1) { await write(loop) } })
            replyText = options.reply ?? 'Done.'
            pauseDeps = options.deps ?? {}
            extraSeams = options.seams ?? {}
            return rig.newRunner()
        },

        /** The key of the folder of row `n`. */
        folderKey: async (n = 1): Promise<string> => await folderRootKey(rig.row(n, 'docs').canon),

        beforeEach() {
            setPageStorageMode({ kind: 'store2' })
            recordBootBaseline({ stamp: 'stamp-1' })
            resetToolGrantsForTests()
            resetToolAuditForTests()
            resetAutoApproveForTests()
            resetToolPausesForTests()
            resetFolderGrantsForTests()
            resetPageRunMirrorForTests()
            prompts = []
            reports = []
            usage = []
            failing = new Set()
            rig.rows = []
        },

        afterEach() {
            runner?.stop()
            abortAllUtilityRuns()
            const open = folderGrantRunCount({ kind: 'assistant', id: ASSISTANT })
            for (let left = open; left > 0; left--) {
                folderGrantRunEnded({ kind: 'assistant', id: ASSISTANT })
            }
            expect(open, 'runs still counted').toBe(0)
            folder?.dispose()
            resetBootBaselineForTests()
            resetPageStorageModeForTests()
            vi.restoreAllMocks()
        },

        openRuns: () => folderGrantRunCount({ kind: 'assistant', id: ASSISTANT }),
        NOW,
    }
    return rig
}

export type DesktopRig = ReturnType<typeof createDesktopRig>
