// @vitest-environment happy-dom
/**
 * The assistant's folder grants in a Utility or Hybrid send (`runSend`, #2671): a run bound to an assistant, in a chat with no
 * workspace folder, lists the assistant's grants, opens one native run over the newest non-Once ones, advertises the grant
 * tools by alias, and closes the run in its `finally`. The probe answers "is the subject running" from the run count.
 *
 * Real: the conversation engine, `runSend`, `advertisedFor`, the folder consent, the grant module, the gate and the folder
 * client, with the folder commands answered at the invoke wire in the native reply shapes (`parseGrant`, `parseRunOpened`).
 * MOCKED: the model request, the workspace-server listing, the toast, the byte store. `listFolderGrants` is a spy over the real
 * function (it answers `folder-unsupported` without a native call, so the wire cannot show that it was skipped).
 * This rig never calls `resetFolderGrantsForTests` and never registers a probe: the probe under test is the one the conversation
 * module registers at load.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    toast: vi.fn(),
    store: null as ByteStore | null,
    rootKeyFails: false,
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../../alert', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../alert')>()), alertToast: h.toast }))
vi.mock('../../../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { DBState: { db: {} }, selIdState: { selId: -1 }, selectedCharID: writable(-1) }
})
vi.mock('../runServerTools', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../runServerTools')>()),
    listWorkspaceServerTools: async () => ({ tools: [], notices: [] }),
}))
vi.mock('../../mcp/folder/folderGrants', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../mcp/folder/folderGrants')>()
    return { ...actual, listFolderGrants: vi.fn(actual.listFolderGrants) }
})
vi.mock('../../mcp/folder/folderUndo', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../mcp/folder/folderUndo')>()
    return { ...actual, folderRootKey: async (canon: string) => h.rootKeyFails ? Promise.reject(new Error('root key')) : actual.folderRootKey(canon) }
})

import { language } from 'src/lang'
import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import type { WireOs } from '../../../storage/tests/tauriWireFake'
import { DBState } from '../../../stores.svelte'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { bindFolder, resetFolderConsentForTests } from '../../mcp/folder/folderConsent'
import { folderGrantSubjectRunning, listFolderGrants, type GrantSubject } from '../../mcp/folder/folderGrants'
import { defaultFolderReply, installFolderWire, RejectWith, type FolderWire } from '../../mcp/folder/tests/folderWire'
import { FolderClient } from '../../mcp/folderclient'
import { authorizeToolCall } from '../../mcp/toolAuthorize'
import { WORKSPACE_TOOLS } from '../../mcp/workspaceclient'
import type { RPCToolCallContent } from '../../mcp/mcplib'
import type { ToolLoopState } from '../../request/toolLoop'
import { createAssistant } from '../assistants/assistantStore'
import { grantsPausedFor, newUtilityConversation, sendUtility, setUtilityAssistant, setUtilityWorkspace, stopUtility, utilityConversation } from '../utilityConversation.svelte'
import { expectScopedRequests } from './requestScopeCheck'

type Sent = {
    formated: Array<{ role: string, content: string }>
    tools: Array<{ name: string, mcpURL?: string, inputSchema?: { properties?: Record<string, { enum?: string[], description?: string }> } }>
    toolLoop?: ToolLoopState
}

type OpenArgs = { subject: GrantSubject, grants: string[] }

const CANON = 'C:\\work\\ROOT-CANARY'
const gid = (n: number): string => n.toString(16).padStart(32, '0')
const handleOf = (grant: string): string => `f${grant.slice(1)}`

let store: MemoryByteStore
let fw: FolderWire
let assistantId = ''
let rows: Array<Record<string, unknown>> = []
let runSeq = 0
/** Per-test answers for the run commands; a promise answer holds that step. */
const hooks = {
    open: null as null | ((args: OpenArgs) => unknown),
    close: null as null | ((args: { run: string }) => void),
}

const sent = (call = 0) => h.request.mock.calls[call][0] as Sent
const grantToolNames = (call = 0) => sent(call).tools.filter((tool) => tool.mcpURL === 'internal:folder').map((tool) => tool.name)
const opens = () => fw.callsOf('folder_run_open').map((call) => call.args as OpenArgs)
const closes = () => fw.callsOf('folder_run_close').map((call) => call.args as { run: string })
const subject = (): GrantSubject => ({ kind: 'assistant', id: assistantId })

function row(n: number, label: string, over: Record<string, unknown> = {}): Record<string, unknown> {
    return { id: gid(n), subject: { kind: 'assistant', id: assistantId }, label, canon: `C:\\work\\${label}`, rights: ['discover', 'read'], duration: 'session', state: 'active', at: n, name: null, auto: null, always: { changes: false, delete: null }, ...over }
}

/** What the native open answers for every named grant that has a row: one handle each, with the row's rights. */
function openAll(args: OpenArgs, run = `run-${++runSeq}`): unknown {
    return {
        run,
        handles: args.grants.map((grant) => ({ grant, handle: handleOf(grant), rights: rows.find((candidate) => candidate.id === grant)?.rights ?? [] })),
        refused: [],
    }
}

function installGrantWire(os: WireOs = 'windows'): void {
    fw?.uninstall()
    fw = installFolderWire(os)
    fw.reply = (cmd, args) => {
        switch (cmd) {
            case 'folder_page_reset':
                return {}
            case 'folder_grants_list':
                return { grants: rows, store: 'loaded' }
            case 'folder_run_open':
                return hooks.open === null ? openAll(args as OpenArgs) : hooks.open(args as OpenArgs)
            case 'folder_run_close':
                hooks.close?.(args as { run: string })
                return {}
            case 'folder_check_root':
                return { ok: true }
            default:
                return defaultFolderReply(cmd)
        }
    }
}

function seedDb(): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        taskPresets: [
            { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'A persona.' },
            { id: 'pp', name: 'Plug', instructions: 'Plug it.', model: 'custom' },
        ],
        utilityWorkspaces: [{ id: 'w1', name: 'W', createdAt: 1, files: [{ id: 'f0', path: 'AGENTS.md', text: 'Be brief.', size: 9, mtime: 1 }] }],
        characters: [],
    }
}

function deferred<T>(): { promise: Promise<T>, resolve: (value: T) => void } {
    let resolve: (value: T) => void = () => { }
    const promise = new Promise<T>((done) => { resolve = done })
    return { promise, resolve }
}

/** Runs the gate and then the client on the very arguments object, as the dispatcher does. */
async function callGrantTool(name: string, args: Record<string, unknown>, loop: ToolLoopState): Promise<RPCToolCallContent[]> {
    const refusal = await authorizeToolCall(name, args, { mcpURL: 'internal:folder', toolLoop: loop })
    return refusal ?? await new FolderClient().callTool(name, args, { toolLoop: loop })
}

beforeEach(async () => {
    store = createMemoryByteStore()
    h.store = store
    h.request.mockReset()
    h.toast.mockReset()
    h.request.mockImplementation(async () => ({ type: 'success', result: 'done' }))
    hooks.open = null
    hooks.close = null
    h.rootKeyFails = false
    rows = []
    runSeq = 0
    vi.mocked(listFolderGrants).mockClear()
    resetFolderConsentForTests()
    seedDb()
    setPageStorageMode({ kind: 'store2' })
    installGrantWire('windows')
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    utilityConversation.mode = 'hybrid'
    await newUtilityConversation(async () => true)
    const made = createAssistant({ presetId: 'p1' })
    expect(made.ok).toBe(true)
    assistantId = (made as { id: string }).id
    expect(setUtilityAssistant(assistantId)).toBe(true)
})

afterEach(() => {
    expectScopedRequests(h.request.mock.calls)
    fw.uninstall()
    utilityConversation.mode = 'utility'
    vi.restoreAllMocks()
})

describe('A-T1 a run holds its assistant\'s grants', () => {
    test('grant_run_advertises_grant_tools_with_alias_enum: tools by right, alias enum, and a call reaches the right handle', async () => {
        rows = [row(1, 'docs'), row(2, 'notes', { rights: ['discover', 'read', 'create', 'modify'] })]

        await sendUtility('p1', 'go')

        expect(opens()).toHaveLength(1)
        expect(grantToolNames()).toEqual(['folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit'])
        for (const tool of sent().tools.filter((candidate) => candidate.mcpURL === 'internal:folder')) {
            expect(tool.inputSchema?.properties?.folder?.enum, tool.name).toEqual(['notes', 'docs'])
            expect(tool.inputSchema?.properties?.folder?.description, tool.name).toContain('docs: discover, read')
            expect(tool.inputSchema?.properties?.folder?.description, tool.name).toContain('notes: discover, read, create, modify')
        }
        const loop = sent().toolLoop as ToolLoopState
        expect(loop.grants?.entries.map((entry) => entry.alias)).toEqual(['notes', 'docs'])
        fw.calls.length = 0
        await callGrantTool('folder_list', { folder: 'docs' }, loop)
        expect(JSON.stringify(fw.callsOf('folder_list')[0].args)).toContain(handleOf(gid(1)))
        expect(JSON.stringify(fw.callsOf('folder_list')[0].args)).not.toContain(handleOf(gid(2)))
    })

    test('two_subject_list_keeps_own: another subject\'s grant and a Once grant are never named in the open', async () => {
        rows = [row(1, 'docs'), row(2, 'theirs', { subject: { kind: 'assistant', id: 'other-assistant' } }), row(3, 'once', { duration: 'once' }), row(4, 'mine')]

        await sendUtility('p1', 'go')

        expect(opens().map((args) => args.subject)).toEqual([subject()])
        expect(opens().map((args) => args.grants)).toEqual([[gid(4), gid(1)]])
        expect(sent().toolLoop?.grants?.entries.map((entry) => entry.grant)).toEqual([gid(4), gid(1)])
    })

    test('list_capped_newest_first: more than 32 grants open the newest 32, in order', async () => {
        rows = Array.from({ length: 40 }, (_, index) => row(index + 1, `f${index + 1}`))

        await sendUtility('p1', 'go')

        const named = opens()[0].grants
        expect(named).toHaveLength(32)
        expect(named).toEqual(Array.from({ length: 32 }, (_, index) => gid(40 - index)))
    })

    test('an unbound chat lists and opens nothing', async () => {
        rows = [row(1, 'docs')]
        expect(setUtilityAssistant(null)).toBe(true)

        await sendUtility('p1', 'go')

        expect(fw.callsOf('folder_grants_list')).toEqual([])
        expect(opens()).toEqual([])
        expect(grantToolNames()).toEqual([])
    })
})

describe('A-T2 a workspace folder pauses the grants', () => {
    test('workspace_folder_present_or_missing_pauses_grants: a present folder and a missing one list and open nothing', async () => {
        rows = [row(1, 'docs')]
        await bindFolder('w1', CANON)
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'present')

        expect(fw.callsOf('folder_grants_list')).toEqual([])
        expect(opens()).toEqual([])
        expect(sent().toolLoop?.grants).toBeUndefined()
        expect(sent().toolLoop?.folder).toEqual({ workspaceId: 'w1', canon: CANON })

        const base = fw.callsOf('folder_check_root').length
        const answer = fw.reply
        fw.reply = (cmd, args, options) => cmd === 'folder_check_root' ? new RejectWith('root-missing') : answer(cmd, args, options)
        await sendUtility('p1', 'missing')

        expect(fw.callsOf('folder_check_root').length).toBeGreaterThan(base)
        expect(fw.callsOf('folder_grants_list')).toEqual([])
        expect(opens()).toEqual([])
        expect(sent(1).toolLoop?.grants).toBeUndefined()
    })

    test('paused_reason_follows_resolved_kind', () => {
        expect(grantsPausedFor({ workspaceFolder: false, toolFree: false })).toBeNull()
        expect(grantsPausedFor({ workspaceFolder: true, toolFree: false })).toBe('workspace')
        expect(grantsPausedFor({ workspaceFolder: false, toolFree: true })).toBe('plugin-model')
        expect(grantsPausedFor({ workspaceFolder: true, toolFree: true })).toBe('plugin-model')
    })
})

describe('A-T3 a workspace with no folder on this device', () => {
    test('not_bound_workspace_run_gets_both_tool_sets', async () => {
        rows = [row(1, 'docs')]
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(opens()).toHaveLength(1)
        const names = sent().tools.map((tool) => tool.name)
        for (const tool of WORKSPACE_TOOLS) {
            expect(names).toContain(tool.name)
        }
        expect(grantToolNames()).toEqual(['folder_list', 'folder_read', 'folder_search'])
        expect(sent().toolLoop?.folder).toBeUndefined()
        expect(sent().toolLoop?.grants?.entries.map((entry) => entry.alias)).toEqual(['docs'])
    })
})

describe('A-T4 the run is closed whichever way the send ends', () => {
    test('run_closed_on_abort_refusal_and_throw', async () => {
        rows = [row(1, 'docs')]

        // An abort while the open is held.
        const gate = deferred<unknown>()
        hooks.open = (args) => gate.promise.then(() => openAll(args, 'run-abort'))
        const aborted = sendUtility('p1', 'stop me')
        await vi.waitFor(() => expect(opens()).toHaveLength(1))
        stopUtility()
        gate.resolve(undefined)
        await aborted
        expect(closes()).toEqual([{ run: 'run-abort' }])
        expect(h.request).not.toHaveBeenCalled()

        // Every grant refused: no grant tool, and the run is still closed.
        hooks.open = () => ({ run: 'run-refused', handles: [], refused: [{ grant: gid(1), code: 'root-missing' }] })
        await sendUtility('p1', 'all refused')
        expect(grantToolNames()).toEqual([])
        expect(sent().toolLoop?.grants).toBeUndefined()
        expect(closes().map((close) => close.run)).toEqual(['run-abort', 'run-refused'])

        // The request throws after the run was opened.
        hooks.open = (args) => openAll(args, 'run-throw')
        h.request.mockImplementation(async () => { throw new Error('boom') })
        await sendUtility('p1', 'throws')
        expect(closes().map((close) => close.run)).toEqual(['run-abort', 'run-refused', 'run-throw'])
    })
})

describe('A-T4b the run is held before anything that can throw', () => {
    test('run_closed_when_the_entries_build_rejects_after_the_open: held_run_set_before_grantRunEntries', async () => {
        rows = [row(1, 'docs')]
        h.rootKeyFails = true

        await sendUtility('p1', 'go').catch(() => { })

        expect(opens()).toHaveLength(1)
        expect(closes()).toEqual([{ run: 'run-1' }])
        expect(folderGrantSubjectRunning(subject())).toBe(false)
    })
})

describe('A-T5 a plugin model holds no grants', () => {
    test('plugin_model_opens_no_run_and_paused_reason', async () => {
        // The assistant's own preset names the plugin model, so the run is bound to the assistant and still tool-free.
        const plug = createAssistant({ presetId: 'pp' })
        expect(plug.ok).toBe(true)
        assistantId = (plug as { id: string }).id
        rows = [row(1, 'docs')]
        await newUtilityConversation(async () => true)
        expect(setUtilityAssistant(assistantId)).toBe(true)

        const result = await sendUtility('pp', 'go')

        expect(result.status).toBe('sent')
        expect(fw.callsOf('folder_grants_list')).toEqual([])
        expect(opens()).toEqual([])
        expect(sent().tools).toEqual([])
        expect(sent().toolLoop?.grants).toBeUndefined()
        expect(grantsPausedFor({ workspaceFolder: false, toolFree: true })).toBe('plugin-model')
    })
})

describe('A-T7 the run probe', () => {
    test('run_probe_true_from_run_start_to_finally: true at the request and inside the close, false once the send settled', async () => {
        rows = [row(1, 'docs')]
        const during: boolean[] = []
        h.request.mockImplementation(async () => {
            during.push(folderGrantSubjectRunning(subject()))
            return { type: 'success', result: 'done' }
        })
        hooks.close = () => { during.push(folderGrantSubjectRunning(subject())) }
        expect(folderGrantSubjectRunning(subject())).toBe(false)

        await sendUtility('p1', 'go')

        expect(during).toEqual([true, true])
        expect(folderGrantSubjectRunning(subject())).toBe(false)
    })

    test('two_overlapping_runs_first_close_keeps_probe_true_second_clears and unwinding_aborted_run_plus_new_run_keeps_probe_true', async () => {
        rows = [row(1, 'docs')]
        const firstOpen = deferred<unknown>()
        const secondRequest = deferred<unknown>()
        hooks.open = (args) => opens().length === 1 ? firstOpen.promise.then(() => openAll(args, 'run-1')) : openAll(args, 'run-2')
        const first = sendUtility('p1', 'one')
        await vi.waitFor(() => expect(opens()).toHaveLength(1))
        expect(folderGrantSubjectRunning(subject())).toBe(true)
        stopUtility()
        await newUtilityConversation(async () => true)
        expect(setUtilityAssistant(assistantId)).toBe(true)

        h.request.mockImplementation(async () => {
            await secondRequest.promise
            return { type: 'success', result: 'done' }
        })
        const second = sendUtility('p1', 'two')
        await vi.waitFor(() => expect(h.request).toHaveBeenCalledTimes(1))
        expect(folderGrantSubjectRunning(subject())).toBe(true)

        firstOpen.resolve(undefined)
        await first
        expect(closes()).toEqual([{ run: 'run-1' }])
        expect(folderGrantSubjectRunning(subject())).toBe(true)

        secondRequest.resolve(undefined)
        await second
        expect(closes().map((close) => close.run)).toEqual(['run-1', 'run-2'])
        expect(folderGrantSubjectRunning(subject())).toBe(false)
    })

    test('refused_send_leaves_probe_false: a send the page cannot take never counts', async () => {
        rows = [row(1, 'docs')]
        setPageStorageMode({ kind: 'read-only' } as never)

        await sendUtility('p1', 'go')

        expect(h.request).not.toHaveBeenCalled()
        expect(folderGrantSubjectRunning(subject())).toBe(false)
    })
})

describe('A-T8 a bind during a run changes no grant', () => {
    test('bind_mid_run_does_not_change_run_grants', async () => {
        rows = [row(1, 'docs')]
        let held: ToolLoopState['grants']
        let after: ToolLoopState['grants']
        h.request.mockImplementation(async (request: Sent) => {
            held = request.toolLoop?.grants
            setUtilityAssistant(null)
            fw.calls.length = 0
            after = request.toolLoop?.grants
            return { type: 'success', result: 'done' }
        })

        await sendUtility('p1', 'go')

        expect(held).toBeDefined()
        expect(after).toBe(held)
        expect(fw.callsOf('folder_run_open')).toEqual([])
    })
})

describe('A-T10 a grant the native side refuses is told once per chat', () => {
    test('open_failure_notice_named_once_per_chat', async () => {
        rows = [row(1, 'docs'), row(2, 'gone'), row(3, 'swapped'), row(4, 'locked')]
        hooks.open = () => ({
            run: 'run-n',
            handles: [{ grant: gid(1), handle: handleOf(gid(1)), rights: ['discover', 'read'] }],
            refused: [{ grant: gid(2), code: 'root-missing' }, { grant: gid(3), code: 'identity-changed' }, { grant: gid(4), code: 'io' }],
        })

        await sendUtility('p1', 'one')

        expect(utilityConversation.serverNotices.map((notice) => notice.text)).toEqual([
            language.utility.grantFolderMissingNotice('gone'),
            language.utility.grantFolderReplacedNotice('swapped'),
            language.utility.grantFolderFailedNotice('locked'),
        ])

        await sendUtility('p1', 'two')

        expect(utilityConversation.serverNotices).toEqual([])
    })

    test('a failing list or open gives one generic notice and the run goes on without grant tools', async () => {
        rows = [row(1, 'docs')]
        hooks.open = () => new RejectWith('run-limit')

        await sendUtility('p1', 'go')

        expect(utilityConversation.serverNotices.map((notice) => notice.text)).toEqual([language.utility.grantFoldersUnavailableNotice])
        expect(grantToolNames()).toEqual([])
        expect(h.request).toHaveBeenCalledTimes(1)
    })

    test('unsupported_skips_silently: an Android page lists nothing, opens nothing and tells nothing', async () => {
        rows = [row(1, 'docs')]
        installGrantWire('android')
        vi.mocked(listFolderGrants).mockClear()

        await sendUtility('p1', 'go')

        expect(listFolderGrants).not.toHaveBeenCalled()
        expect(fw.callsOf('folder_grants_list')).toEqual([])
        expect(opens()).toEqual([])
        expect(utilityConversation.serverNotices).toEqual([])
        expect(grantToolNames()).toEqual([])
    })

    test('a run that lost its conversation during the open does not swallow the notice for that chat on its next send', async () => {
        rows = [row(1, 'docs'), row(2, 'gone')]
        const gate = deferred<unknown>()
        const reply = () => ({
            run: `run-${++runSeq}`,
            handles: [{ grant: gid(1), handle: handleOf(gid(1)), rights: ['discover', 'read'] }],
            refused: [{ grant: gid(2), code: 'root-missing' }],
        })
        hooks.open = () => gate.promise.then(reply)
        const first = sendUtility('p1', 'one')
        await vi.waitFor(() => expect(opens()).toHaveLength(1))
        // A switch away from the chat clears the conversation's run claim before the open answers; the chat keeps its id.
        utilityConversation.runId = null
        gate.resolve(undefined)
        await first
        expect(utilityConversation.serverNotices).toEqual([])

        hooks.open = reply
        expect(setUtilityAssistant(assistantId)).toBe(true)
        await sendUtility('p1', 'two')
        expect(utilityConversation.serverNotices.map((notice) => notice.text)).toEqual([language.utility.grantFolderMissingNotice('gone')])
    })
})
