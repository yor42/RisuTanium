// @vitest-environment happy-dom
/**
 * The real folder in a Utility or Hybrid send (`runSend`, #1269 T6-2b, #1919): the run owner resolves the folder from device
 * consent and the native root check, offers the folder tools to a run of either mode whose workspace has a usable folder, and
 * shows one toast when a bound folder cannot be found. On a Node page the owner also wires the assistant's folder on the server.
 *
 * Real: the conversation engine, `runSend`, `advertisedFor`, the folder consent over an in-memory byte store, the folder
 * backend and the gate, with the folder commands answered at the invoke wire (native reply shapes and codes).
 * MOCKED: the model request, the workspace-server listing, the toast, the byte store, the Node run-folder seam
 * (`resolveNodeRunFolder`).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    toast: vi.fn(),
    store: null as ByteStore | null,
    parked: false,
    stopped: false,
    approve: null as null | (() => void),
    node: vi.fn(),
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
vi.mock('../../../storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../storage/store2/saveLoop')>()),
    isSaveLoopParked: () => h.parked,
    isSaveLoopStopped: () => h.stopped,
}))
vi.mock('../../mcp/toolApproval', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../mcp/toolApproval')>()),
    askToolApproval: vi.fn(async () => {
        h.approve?.()
        return 'once' as const
    }),
}))
// The assistant's server folder is resolved by this seam on a Node page; its own rows are in nodeFolderBackendServer and folderConsentNode.
vi.mock('../nodeWorkspace/nodeWorkspace', () => ({ resolveNodeRunFolder: h.node }))
vi.mock('../runServerTools', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../runServerTools')>()),
    listWorkspaceServerTools: async () => ({ tools: [], notices: [] }),
}))

import { language } from 'src/lang'
import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import type { WireOs } from '../../../storage/tests/tauriWireFake'
import { DBState } from '../../../stores.svelte'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { bindFolder, FOLDER_CONSENT_KEY, resetFolderConsentForTests, unbindFolder } from '../../mcp/folder/folderConsent'
import { installFolderWire, RejectWith, type FolderWire } from '../../mcp/folder/tests/folderWire'
import { FOLDER_READ_TOOLS, FOLDER_WRITE_TOOLS } from '../../mcp/folderclient'
import { authorizeToolCall } from '../../mcp/toolAuthorize'
import { WORKSPACE_TOOLS } from '../../mcp/workspaceclient'
import { advertisedToolKey, refusedToolContent, type ToolLoopState } from '../../request/toolLoop'
import { setWorkspaceFolderLabel } from '../workspace/workspaceConfig'
import { createAssistant } from '../assistants/assistantStore'
import { newUtilityConversation, resolveRunFolder, sendUtility, setUtilityAssistant, setUtilityWorkspace, stopUtility, utilityConversation } from '../utilityConversation.svelte'
import { expectScopedRequests } from './requestScopeCheck'

type Sent = {
    formated: Array<{ role: string, content: string }>
    tools: Array<{ name: string, mcpURL?: string }>
    toolLoop?: ToolLoopState
}

const CANARY = 'CANARY-ROOT-9d3f2a'
const CANON = `C:\\work\\${CANARY}`
const FOLDER_NAMES = [...FOLDER_READ_TOOLS, ...FOLDER_WRITE_TOOLS].map((tool) => tool.name)

let store: MemoryByteStore
let fw: FolderWire
/** What a run saw at request time: the loop's folder and advertised set together. */
let atRequest: Array<{ folder: unknown, advertised: ReadonlySet<string> | undefined }> = []

function seedDb(): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'A persona.' }],
        utilityWorkspaces: [{ id: 'w1', name: 'W', createdAt: 1, files: [{ id: 'f0', path: 'AGENTS.md', text: 'Be brief.', size: 9, mtime: 1 }] }],
    }
}

const sent = (call = 0) => h.request.mock.calls[call][0] as Sent
const toolNames = (call = 0) => sent(call).tools.map((tool) => tool.name)
const checkRoots = () => fw.callsOf('folder_check_root')
/** The one native command a store2 page sends on its first consent call: the retain of an empty allow set. */
const FIRST_LOAD_RETAIN = [{ cmd: 'folder_retain', args: { keep: [] } }]
const folderTools = (call = 0) => sent(call).tools.filter((tool) => tool.mcpURL === 'internal:folder').map((tool) => tool.name)

function useOs(os: WireOs): void {
    fw.uninstall()
    fw = installFolderWire(os)
}

/** What `check_root` answers: the reply of the native command, or a `RejectWith` of its code string. */
function answerCheckRoot(answer: unknown): void {
    fw.reply = (cmd) => cmd === 'folder_check_root' ? answer : { roots: 0, kept: true }
}

beforeEach(async () => {
    store = createMemoryByteStore()
    h.store = store
    h.request.mockReset()
    h.toast.mockReset()
    h.parked = false
    h.stopped = false
    h.approve = null
    h.node.mockReset()
    h.node.mockResolvedValue({ kind: 'unavailable' })
    atRequest = []
    h.request.mockImplementation(async (request: Sent) => {
        atRequest.push({ folder: request.toolLoop?.folder, advertised: request.toolLoop?.advertised })
        return { type: 'success', result: 'done' }
    })
    resetFolderConsentForTests()
    fw = installFolderWire('windows')
    seedDb()
    setPageStorageMode({ kind: 'store2' })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    utilityConversation.mode = 'utility'
    await newUtilityConversation(async () => true)
})

afterEach(() => {
    expectScopedRequests(h.request.mock.calls)
    fw.uninstall()
    utilityConversation.mode = 'utility'
    vi.restoreAllMocks()
})

describe('F12b the folder tools need device consent and a present root', () => {
    test('no binding: no folder tool, no folder on the loop, no native command besides the first-load reconcile, no toast; a model call to folder_read is refused no-folder', async () => {
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(toolNames()).toEqual([...WORKSPACE_TOOLS.map((tool) => tool.name), 'update_checklist'])
        expect(sent().toolLoop?.folder).toBeUndefined()
        expect(fw.calls).toEqual(FIRST_LOAD_RETAIN)
        expect(h.toast).not.toHaveBeenCalled()
        expect(await authorizeToolCall('folder_read', { path: 'a.txt' }, { mcpURL: 'internal:folder', toolLoop: sent().toolLoop })).toEqual(refusedToolContent('folder_read'))
    })

    test('M19 a label from another device without consent gives no folder, no tool and no native command besides the first-load reconcile', async () => {
        expect(setWorkspaceFolderLabel('w1', 'notes')).toEqual({ ok: true })
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(folderTools()).toEqual([])
        expect(sent().toolLoop?.folder).toBeUndefined()
        expect(fw.calls).toEqual(FIRST_LOAD_RETAIN)
        expect(h.toast).not.toHaveBeenCalled()
    })

    test('M54 consent that the native side does not honour (not-consented) gives no tool, no folder text and no toast', async () => {
        await bindFolder('w1', CANON)
        answerCheckRoot(new RejectWith('not-consented'))
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(checkRoots()).toHaveLength(1)
        expect(folderTools()).toEqual([])
        expect(sent().toolLoop?.folder).toBeUndefined()
        expect(sent().formated.map((message) => message.content).join('\n').toLowerCase()).not.toContain('folder')
        expect(h.toast).not.toHaveBeenCalled()
    })

    test('with consent and an ok check_root the read and write tools are offered after the workspace tools and the loop holds {workspace, canon}', async () => {
        await bindFolder('w1', CANON)
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(toolNames()).toEqual([...WORKSPACE_TOOLS.map((tool) => tool.name), ...FOLDER_NAMES, 'update_checklist'])
        expect(folderTools()).toEqual(['folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit', 'folder_move', 'folder_delete'])
        expect(sent().toolLoop?.folder).toEqual({ workspaceId: 'w1', canon: CANON })
        expect(checkRoots()).toHaveLength(1)
        expect(h.toast).not.toHaveBeenCalled()
    })

    test('an unbind after the run makes the next call no-folder', async () => {
        await bindFolder('w1', CANON)
        setUtilityWorkspace('w1')
        await sendUtility('p1', 'go')
        const loop = sent().toolLoop

        expect(await unbindFolder('w1')).toMatchObject({ ok: true })

        expect(await authorizeToolCall('folder_read', { path: 'a.txt' }, { mcpURL: 'internal:folder', toolLoop: loop })).toEqual(refusedToolContent('folder_read'))
    })
})

describe('E4 the folder and the advertised set are set together', () => {
    test('M-E4 at request time a run with a folder holds every read-tool key, and a run without one holds none', async () => {
        await bindFolder('w1', CANON)
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(atRequest[0].folder).toEqual({ workspaceId: 'w1', canon: CANON })
        for (const name of FOLDER_NAMES) {
            expect(atRequest[0].advertised?.has(advertisedToolKey(name, 'internal:folder')), name).toBe(true)
        }

        await unbindFolder('w1')
        await sendUtility('p1', 'again')

        expect(atRequest[1].folder).toBeUndefined()
        expect([...(atRequest[1].advertised ?? [])].some((key) => key.includes('folder_'))).toBe(false)
    })

    test('M-E4h a Hybrid run resolves its folder like a Utility run: one check_root, the folder on the loop and the seven folder tools, together', async () => {
        await bindFolder('w1', CANON)
        utilityConversation.mode = 'hybrid'
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(checkRoots()).toHaveLength(1)
        expect(sent().toolLoop?.folder).toEqual({ workspaceId: 'w1', canon: CANON })
        expect(folderTools()).toEqual(['folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit', 'folder_move', 'folder_delete'])
        expect(atRequest[0].folder).toEqual({ workspaceId: 'w1', canon: CANON })
        for (const name of FOLDER_NAMES) {
            expect(atRequest[0].advertised?.has(advertisedToolKey(name, 'internal:folder')), name).toBe(true)
        }
        expect(h.toast).not.toHaveBeenCalled()
    })

    test('M-E4h a Hybrid run with no binding gets no folder, no tool and no native command besides the first-load reconcile; an unbind makes the next send folder-less', async () => {
        utilityConversation.mode = 'hybrid'
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(fw.calls).toEqual(FIRST_LOAD_RETAIN)
        expect(sent().toolLoop?.folder).toBeUndefined()
        expect(folderTools()).toEqual([])

        await bindFolder('w1', CANON)
        await sendUtility('p1', 'again')
        expect(folderTools(1)).toHaveLength(7)
        await unbindFolder('w1')
        await sendUtility('p1', 'third')
        expect(folderTools(2)).toEqual([])
        expect(atRequest[2].folder).toBeUndefined()
    })

    test('M-E4h a Hybrid run without a workspace resolves no folder even with a binding', async () => {
        await bindFolder('w1', CANON)
        utilityConversation.mode = 'hybrid'

        await sendUtility('p1', 'go')

        expect(checkRoots()).toEqual([])
        expect(sent().toolLoop?.folder).toBeUndefined()
        expect(folderTools()).toEqual([])
    })
})

describe('F26/F27 a bound folder that cannot be found', () => {
    test.each([
        ['root-missing', new RejectWith('root-missing')],
        ['io', new RejectWith('io')],
        ['a malformed reply', 'nonsense'],
    ])('M53 check_root %s: the run goes on with no folder tool and settles done, with one toast', async (_name, answer) => {
        await bindFolder('w1', CANON)
        answerCheckRoot(answer)
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(h.toast).toHaveBeenCalledTimes(1)
        expect(h.toast).toHaveBeenCalledWith(language.utility.folderNotFoundNotice)
        expect(folderTools()).toEqual([])
        expect(sent().toolLoop?.folder).toBeUndefined()
        expect(utilityConversation.turns.at(-1)?.state).toBe('done')
    })

    test('M53 a Hybrid run whose bound folder is gone gets the same one toast and no folder tool', async () => {
        await bindFolder('w1', CANON)
        answerCheckRoot(new RejectWith('root-missing'))
        utilityConversation.mode = 'hybrid'
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(h.toast).toHaveBeenCalledTimes(1)
        expect(h.toast).toHaveBeenCalledWith(language.utility.folderNotFoundNotice)
        expect(folderTools()).toEqual([])
        expect(sent().toolLoop?.folder).toBeUndefined()
        expect(utilityConversation.turns.at(-1)?.state).toBe('done')
    })

    test('M-once each send that finds the folder missing toasts once', async () => {
        await bindFolder('w1', CANON)
        answerCheckRoot(new RejectWith('root-missing'))
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'one')
        await sendUtility('p1', 'two')

        expect(h.toast).toHaveBeenCalledTimes(2)
    })

    test('a Stop while the root is being checked ends the send with no request and no toast', async () => {
        await bindFolder('w1', CANON)
        let release: (value: unknown) => void = () => { }
        const held = new Promise<unknown>((resolve) => { release = resolve })
        fw.reply = (cmd) => cmd === 'folder_check_root' ? held : { roots: 0, kept: true }
        setUtilityWorkspace('w1')

        const pending = sendUtility('p1', 'go')
        await vi.waitFor(() => expect(checkRoots()).toHaveLength(1))
        stopUtility()
        release(new RejectWith('root-missing'))
        await pending

        expect(h.request).not.toHaveBeenCalled()
        expect(h.toast).not.toHaveBeenCalled()
    })
})

describe('F19 / F28 where no folder is used', () => {
    const SAF = `saf:${'a1'.repeat(16)}`

    test('F19 android (S3): a run with a saf binding checks the root and offers the folder read and write tools, with no toast', async () => {
        useOs('android')
        await bindFolder('w1', SAF)
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(checkRoots().length).toBeGreaterThan(0)
        expect(folderTools()).toEqual(FOLDER_NAMES)
        expect(h.toast).not.toHaveBeenCalled()
    })

    test.each(['root-revoked', 'root-missing'])('F19 android (S2): a saf root that answers %s gives the folder-missing toast and no folder tool (MC-14733)', async (code) => {
        useOs('android')
        await bindFolder('w1', SAF)
        answerCheckRoot(new RejectWith(code))
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(await resolveRunFolder('w1')).toMatchObject({ kind: 'missing' })
        expect(h.toast).toHaveBeenCalledWith(language.utility.folderNotFoundNotice)
        expect(folderTools()).toEqual([])
    })

    test('a read-only storage mode is unavailable and reads no consent', async () => {
        await bindFolder('w1', CANON)
        setPageStorageMode({ kind: 'read-only' } as never)
        const reads = vi.spyOn(store, 'read')

        expect(await resolveRunFolder('w1')).toEqual({ kind: 'unavailable' })

        expect(reads).not.toHaveBeenCalled()
        // Only what the earlier bind on this store2 page sent: its first-load reconcile.
        expect(fw.calls).toEqual(FIRST_LOAD_RETAIN)
    })

    test('F18 a record whose folder value holds a path gives no folder and no tool', async () => {
        ;(DBState.db.utilityWorkspaces as unknown as Array<{ config?: unknown }>)[0].config = { v: 1, folder: { path: CANON } }
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(folderTools()).toEqual([])
        expect(sent().toolLoop?.folder).toBeUndefined()
        expect(fw.calls).toEqual(FIRST_LOAD_RETAIN)
    })
})

describe('resolveRunFolder', () => {
    test('maps consent plus the native check: bound, not-bound, missing', async () => {
        expect(await resolveRunFolder('w1')).toEqual({ kind: 'not-bound' })

        await bindFolder('w1', CANON)
        expect(await resolveRunFolder('w1')).toEqual({ kind: 'bound', folder: { workspaceId: 'w1', canon: CANON } })

        answerCheckRoot(new RejectWith('not-consented'))
        expect(await resolveRunFolder('w1')).toEqual({ kind: 'not-bound' })

        answerCheckRoot(new RejectWith('root-missing'))
        expect(await resolveRunFolder('w1')).toEqual({ kind: 'missing' })
    })

    test('a consent file this build cannot read is not-bound and never throws', async () => {
        store.files.set(FOLDER_CONSENT_KEY, new TextEncoder().encode('{nope'))

        expect(await resolveRunFolder('w1')).toEqual({ kind: 'not-bound' })
    })
})

describe('F20 the canon stays out of steps, records and the request text', () => {
    test('a bound run leaves no canary or leaf in the request messages, the shown turns, the steps or the stored records', async () => {
        await bindFolder('w1', CANON)
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(sent().toolLoop?.folder?.canon).toBe(CANON)
        const visible = JSON.stringify([sent().formated, sent().tools, utilityConversation.turns, utilityConversation.steps, DBState.db])
        expect(visible).not.toContain(CANARY)
        expect(visible).not.toContain('C:\\\\work')
    })
})

describe('T7d a folder write approved after the page can no longer save', () => {
    test('(R) the approved call reaches no folder command, its step is stopped and the turn fails with the cannot-save text', async () => {
        await bindFolder('w1', CANON)
        setUtilityWorkspace('w1')
        h.approve = () => { h.parked = true }
        fw.reply = (cmd) => cmd === 'folder_hash' ? new RejectWith('not-found') : cmd === 'folder_write' ? { flushed: true } : { ok: true }
        let content: unknown = null
        h.request.mockImplementation(async (request: Sent) => {
            const { callMCPTool } = await import('../../mcp/mcp')
            content = await callMCPTool('folder_write', { path: 'a.txt', text: 'x' }, { mcpURL: 'internal:folder', toolLoop: request.toolLoop })
            return { type: 'success', result: 'done' }
        })

        await sendUtility('p1', 'go')

        // The approval reads the file's hash first and the first consent read retains the bound root; the write command itself must never reach the wire.
        expect(fw.names().filter((cmd) => !['folder_check_root', 'folder_hash'].includes(cmd))).toEqual(['folder_retain'])
        expect(content).toEqual([{ type: 'text', text: 'Stopped before folder_write ran.' }])
        expect(utilityConversation.steps.map((step) => step.outcome)).toEqual(['stopped'])
        expect(utilityConversation.turns.at(-1)).toMatchObject({ state: 'failed', error: 'This tab can no longer save, so the reply was stopped.' })
    })
})

describe('W2-T26 the run owner wires the assistant folder', () => {
    const nodeFolderOf = (id: string, policy: string | null) => ({ workspaceId: `assistant:${id}`, canon: `node-workspace:${id}`, policyWorkspaceId: policy })

    async function boundAssistant(): Promise<string> {
        const made = createAssistant({ presetId: 'p1', name: 'Ann' })
        if (!made.ok) {
            throw new Error('the assistant was not created')
        }
        expect(setUtilityAssistant(made.id)).toBe(true)
        return made.id
    }

    beforeEach(() => {
        h.node.mockReset()
        h.node.mockImplementation(async (id: string, policy: string | null) => ({ kind: 'bound', folder: nodeFolderOf(id, policy) }))
    })

    test('(NR) a run of an assistant with no workspace is offered the folder tools and holds the assistant folder with no policy workspace', async () => {
        const id = await boundAssistant()

        await sendUtility('p1', 'go')

        expect(h.node).toHaveBeenCalledWith(id, null)
        expect(folderTools()).toEqual(expect.arrayContaining(FOLDER_NAMES))
        expect(atRequest[0].folder).toEqual(nodeFolderOf(id, null))
        expect(atRequest[0].advertised?.has(advertisedToolKey('folder_write', 'internal:folder'))).toBe(true)
    })

    test('(NR) a run of an assistant in workspace w1 with no folder of its own holds the assistant folder, judged by w1', async () => {
        const id = await boundAssistant()
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(h.node).toHaveBeenCalledWith(id, 'w1')
        expect(folderTools()).toEqual(expect.arrayContaining(FOLDER_NAMES))
        expect(atRequest[0].folder).toEqual(nodeFolderOf(id, 'w1'))
    })

    test('(NR) a run with no assistant never looks up an assistant folder', async () => {
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(h.node).not.toHaveBeenCalled()
        expect(folderTools()).toEqual([])
    })

    test('(NR) an assistant folder that cannot be reached gives one toast and no folder tools; an off switch gives neither', async () => {
        await boundAssistant()
        h.node.mockResolvedValue({ kind: 'missing' })

        await sendUtility('p1', 'go')

        expect(h.toast).toHaveBeenCalledTimes(1)
        expect(h.toast).toHaveBeenCalledWith(language.utility.folderNotFoundNotice)
        expect(folderTools()).toEqual([])
        expect(atRequest[0].folder).toBeUndefined()

        h.toast.mockClear()
        h.node.mockResolvedValue({ kind: 'off' })
        await sendUtility('p1', 'again')
        expect(h.toast).not.toHaveBeenCalled()
        expect(folderTools(1)).toEqual([])
    })
})
