// @vitest-environment happy-dom
/**
 * A sub-task that uses the folders of its turn (#2679): `runSubTask` with a scripted request, whose calls go through the real
 * `callMCPTool`, gate, folder client and journal over the stateful write fake. The dialog and the native grant list are stubs.
 *
 * (NR) = new rule: fails on the pre-change base, where a sub-task holds no folder. (CG) = compatibility guard.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { newToolLoop, type ToolLoopGrantEntry, type ToolLoopState, type ToolStep, type UnattendedException } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'
import type { RPCToolCallContent } from '../mcplib'
import type { FolderGrantView } from '../folder/folderGrants'
import type { FolderRight } from '../folder/folderRights'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as ToolApprovalRequest[],
    answer: 'once' as ToolDecision,
}))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => {} }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn() }))
vi.mock('src/ts/util', () => ({ sleep: async () => {} }))
vi.mock('src/ts/process/modules', () => ({ getModuleMcpEntries: () => [], getModuleMcps: () => [] }))
vi.mock('../mcplib', () => ({ MCPClient: class {} }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} }, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    }
})
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: ToolApprovalRequest): Promise<ToolDecision> => {
        h.asked.push(request)
        return h.answer
    }),
}))

import { DBState } from 'src/ts/stores.svelte'
import { callMCPTool } from '../mcp'
import type { DelegateSink } from '../delegateSink'
import { DELEGATE_FOLDER_TOOL, DELEGATE_TOOL } from '../delegateclient'
import { resetToolGrantsForTests } from '../toolGrants'
import { resetServerChatGrantsForTests } from '../serverChatGrants.svelte'
import { auditRunId, bindAuditRunId, flushAudit, listAudit, resetToolAuditForTests } from '../toolAudit'
import { folderCoversUsed } from '../folder/folderTier'
import { FOLDER_CHANGED_CAP, FOLDER_PATH_CLOSED_TEXT, folderChangedContent } from '../folder/folderApproval'
import { grantRunChanges, settleFolderJournalForTests } from '../folder/folderUndo'
import { createRig, readIndexOf, type Rig } from '../folder/tests/folderUndoRig'
import { applyTurnScope, buildTurnScope } from '../../utility/turnScope'
import { runSubTask, SUB_TASK_CHANGES_HEAD, SUB_TASK_CHANGES_MAX, SUB_TASK_FOLDER_FRAME, SUB_TASK_FRAME, SUB_TASK_RESULT_FRAME } from '../../utility/subRun'

const FOLDER = 'internal:folder'
const HANDLE = 'a'.repeat(32)
const GRANT = 'b1'.repeat(16)
const ROOT_KEY = 'c'.repeat(64)
const SUB = { kind: 'assistant' as const, id: 'asst1' }
const ALL: FolderRight[] = ['discover', 'read', 'create', 'modify', 'move', 'delete']
const PURE = ['current_time', 'calculate', 'roll_dice', 'convert_units']
const LIMIT_KEY = 'consent/folder-change-limit.json'

let rig: Rig
let views: FolderGrantView[]
const steps: ToolStep[] = []

const textOf = (content: RPCToolCallContent[]): string => content.map((part) => part.type === 'text' ? part.text : '').join('')
const fileText = (rel: string): string | undefined => rig.fake.dump().files[rel]?.text
const write = (path: string, text = 'new\n') => ({ folder: 'docs', path, text })

function grantEntry(): ToolLoopGrantEntry {
    return { alias: 'docs', grant: GRANT, handle: HANDLE, rights: ALL, rootKey: ROOT_KEY, sub: SUB, duration: 'session' }
}

/** The root loop of a chat reply that holds one granted folder, scoped as its owner does it. */
function rootOfRun(over: { signal?: AbortSignal, folderDelete?: boolean, folders?: boolean, once?: boolean } = {}): ToolLoopState {
    const loop = newToolLoop(over.signal ?? null)
    const grants = over.folders === false ? null : { run: 'run1', entries: [{ ...grantEntry(), ...(over.once === true ? { duration: 'once' as const } : {}) }] }
    applyTurnScope(loop, buildTurnScope({ mode: 'utility', workspace: null, pure: true, delegate: true, checklist: true, grants, ...(over.folderDelete === undefined ? {} : { folderDelete: over.folderDelete }) }))
    loop.conversation = { key: 'utility:c1', mode: 'utility', assistantId: 'asst1', label: () => ['the chat'] }
    loop.onStep = (step) => { steps.push(step) }
    return loop
}

type Request = Parameters<DelegateSink['request']>[0]
type Call = (name: string, args: unknown, url?: string) => Promise<string>
type Answer = Awaited<ReturnType<DelegateSink['request']>>

/** Runs a sub-task of `root` whose model does what `script` does. */
async function helper(root: ToolLoopState, script: (call: Call, request: Request) => Promise<Answer | void>): Promise<string> {
    const sink: DelegateSink = {
        mode: 'utility', instructions: '', persona: '', usage: () => { }, progress: () => { },
        request: async (request) => {
            const call: Call = async (name, args, url = FOLDER) => textOf(await callMCPTool(name, args, { mcpURL: url, toolLoop: request.toolLoop }))
            return (await script(call, request) as Answer | undefined) ?? { type: 'success', result: 'finished' }
        },
    }
    return await runSubTask(root, sink, 'the task', '')
}

const direct = async (root: ToolLoopState, name: string, args: unknown): Promise<string> => textOf(await callMCPTool(name, args, { mcpURL: FOLDER, toolLoop: root }))

beforeEach(() => {
    steps.length = 0
    h.asked.length = 0
    h.answer = 'once'
    setPageStorageMode({ kind: 'store2' })
    resetToolGrantsForTests()
    resetToolAuditForTests()
    resetServerChatGrantsForTests()
    DBState.db = { utilityAssistants: [{ v: 1, id: 'asst1', presetId: 'p1' }], utilityWorkspaces: [] } as unknown as Database
    rig = createRig(h)
    rig.fake.grant(HANDLE, { rights: ALL })
    for (const rel of ['a.txt', 'b.txt', 'c.txt']) {
        rig.fake.file(rel, 'old\n')
    }
    views = [{ id: GRANT, subject: SUB, label: 'docs', canon: rig.canon, rights: [...ALL], duration: 'session', state: 'ok', at: 1, name: null, auto: null, always: { changes: false, delete: null } }]
    const inner = rig.fw.reply
    rig.fw.reply = (cmd, args, options) => cmd === 'folder_grants_list' ? { grants: views, store: 'loaded' } : inner(cmd, args, options)
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(async () => {
    await settleFolderJournalForTests()
    rig.dispose()
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

describe('what a sub-task is offered', () => {
    test('(NR) the pure tools and the folder tools of its turn, with the text that says so, and nothing else', async () => {
        const root = rootOfRun()
        let seen: Request | null = null
        await helper(root, async (_call, request) => { seen = request })

        const names = seen!.tools!.map((tool) => tool.name)
        expect(names).toEqual([...PURE, 'folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit', 'folder_move', 'folder_delete'])
        expect(seen!.toolLoop!.grants).toBe(root.grants)
        expect(seen!.formated[0].content).toBe(SUB_TASK_FOLDER_FRAME)
    })

    test('(NR) the turn is told that a sub-task can use its folders, and only a turn that holds one', () => {
        const grants = { run: 'run1', entries: [grantEntry()] }
        const described = (held: typeof grants | null) => buildTurnScope({ mode: 'utility', workspace: null, pure: true, delegate: true, grants: held }).tools.find((tool) => tool.name === 'delegate_task')?.description

        expect(described(grants)).toBe(DELEGATE_FOLDER_TOOL.description)
        expect(described(null)).toBe(DELEGATE_TOOL.description)
    })

    test('(CG) without a folder it has the pure tools and the plain text, and a folder call is refused', async () => {
        let answer = ''
        let seen: Request | null = null
        await helper(rootOfRun({ folders: false }), async (call, request) => {
            seen = request
            answer = await call('folder_read', { folder: 'docs', path: 'a.txt' })
        })

        expect(seen!.tools!.map((tool) => tool.name)).toEqual(PURE)
        expect(seen!.formated[0].content).toBe(SUB_TASK_FRAME)
        expect(answer).toBe('Tool folder_read is not available.')
        expect(rig.fw.calls).toEqual([])
    })

    test('(NR) the server folder of an assistant is passed on as the root holds it', async () => {
        const root = newToolLoop(null)
        const folder = { workspaceId: 'assistant:asst1', canon: rig.canon, policyWorkspaceId: null }
        applyTurnScope(root, buildTurnScope({ mode: 'utility', workspace: null, pure: true, delegate: true, folder, assistantFolder: folder }))
        let seen: Request | null = null
        await helper(root, async (_call, request) => { seen = request })

        expect(seen!.toolLoop!.folder).toBe(folder)
        expect(seen!.tools!.some((tool) => tool.name === 'folder_write')).toBe(true)
    })

    test('(NR) a tool its turn was not offered is neither offered to it nor run', async () => {
        let names: string[] = []
        let answer = ''
        await helper(rootOfRun({ folderDelete: false }), async (call, request) => {
            names = request.tools!.map((tool) => tool.name)
            answer = await call('folder_delete', { folder: 'docs', path: 'a.txt' })
        })

        expect(names).toContain('folder_write')
        expect(names).not.toContain('folder_delete')
        expect(answer).toBe('Tool folder_delete is not available.')
        expect(fileText('a.txt')).toBe('old\n')
    })

    test.each([['internal:checklist', 'update_checklist'], ['internal:delegate', 'delegate_task'], ['internal:workspace', 'write_file'], ['internal:risuai', 'risu-list-characters'], ['wsmcp:x', 'tool']])('(CG) %s %s stays refused, also when the set of the loop names it', async (url, name) => {
        let answer = ''
        await helper(rootOfRun(), async (call, request) => {
            request.toolLoop!.advertised = new Set([...request.toolLoop!.advertised!, `${url}\n${name}`])
            answer = await call(name, {}, url)
        })

        expect(answer).toBe(`Tool ${name} is not available.`)
    })
})

describe('what a sub-task shares with its turn', () => {
    test('(NR) a change is asked as the chat, journaled under the run and conversation of the turn and shown as its step with the Undo', async () => {
        const root = rootOfRun()
        bindAuditRunId(root, 'run-of-turn')
        let waits = 0
        root.onUserWait = () => { waits++; return () => { } }
        await direct(root, 'folder_write', write('a.txt'))
        await helper(root, async (call) => {
            await call('folder_write', write('b.txt'))
            await call('calculate', { expression: '1+1' }, 'internal:pure')
        })

        expect([fileText('a.txt'), fileText('b.txt')]).toEqual(['new\n', 'new\n'])
        expect(h.asked.map((request) => request.run)).toEqual([['the chat'], ['the chat']])
        expect(waits).toBe(2)
        const entries = readIndexOf(rig.store).entries
        expect(entries.map((entry) => [entry.rel, entry.run, entry.conv])).toEqual([['a.txt', 'run-of-turn', 'utility:c1'], ['b.txt', 'run-of-turn', 'utility:c1']])
        expect(steps.map((step) => [step.name, step.outcome, step.undo?.run])).toEqual([['folder_write', 'ran', 'run-of-turn'], ['folder_write', 'ran', 'run-of-turn']])
        expect((await grantRunChanges(SUB, 'run-of-turn'))?.length).toBe(1)
        await flushAudit()
        const logged = (await listAudit()) as unknown as { tool: string, run: string, conv: string, mode: string }[]
        expect(logged.filter((entry) => entry.tool === 'folder_write').map((entry) => [entry.run, entry.conv, entry.mode])).toEqual([['run-of-turn', 'utility:c1', 'utility'], ['run-of-turn', 'utility:c1', 'utility']])
    })

    test.each(['sub-task first', 'turn first'])('(NR) a "this reply" answer and the change limit hold for both, %s', async (order) => {
        rig.store.files.set(LIMIT_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, limit: 1 })))
        const root = rootOfRun()
        h.answer = 'run'
        const inHelper = async (rel: string) => { await helper(root, async (call) => { await call('folder_write', write(rel)) }) }
        const inTurn = async (rel: string) => { await direct(root, 'folder_write', write(rel)) }
        const [first, second] = order === 'sub-task first' ? [inHelper, inTurn] : [inTurn, inHelper]
        await first('a.txt')
        expect(h.asked).toHaveLength(1)
        await second('b.txt')
        // Covered by the answer given on the other side, and counted.
        expect(h.asked).toHaveLength(1)
        expect(folderCoversUsed(root)).toBe(1)
        h.answer = 'deny'
        await first('c.txt')

        expect(h.asked).toHaveLength(2)
        expect(h.asked[1].view?.capReached).toBe(1)
        expect([fileText('a.txt'), fileText('b.txt'), fileText('c.txt')]).toEqual(['new\n', 'new\n', 'old\n'])
    })

    test('(NR) the ceiling of the root judges a change of a sub-task', async () => {
        const root = rootOfRun()
        h.answer = 'run'
        await direct(root, 'folder_write', write('a.txt'))
        const judged: string[] = []
        root.authorityCeiling = ({ change }) => { judged.push(change?.rels[0] ?? ''); return false }
        h.answer = 'deny'
        await helper(root, async (call) => { await call('folder_write', write('b.txt')) })

        expect(judged).toContain('b.txt')
        expect(h.asked).toHaveLength(2)
        expect(fileText('b.txt')).toBe('old\n')
    })

    test('(NR) a path that kept changing stays closed in the next sub-task', async () => {
        const root = rootOfRun()
        const answers: string[] = []
        for (let n = 0; n <= FOLDER_CHANGED_CAP; n++) {
            if (n < FOLDER_CHANGED_CAP) {
                rig.failNext('folder_write', 'changed')
            }
            await helper(root, async (call) => { answers.push(await call('folder_write', write('a.txt'))) })
        }

        expect(answers.at(-1)).toBe(FOLDER_PATH_CLOSED_TEXT)
        expect(await direct(root, 'folder_write', write('a.txt'))).toBe(FOLDER_PATH_CLOSED_TEXT)
        expect(fileText('a.txt')).toBe('old\n')
    })
})

describe('what ends a sub-task\'s access', () => {
    test('(NR) access removed while it runs refuses its next call', async () => {
        const answers: string[] = []
        await helper(rootOfRun(), async (call) => {
            answers.push(await call('folder_read', { folder: 'docs', path: 'a.txt' }))
            rig.fake.expire(HANDLE)
            answers.push(await call('folder_write', write('a.txt')))
        })

        expect(answers[0]).toContain('old')
        expect(answers[1]).toBe(textOf(folderChangedContent('folder_write')))
        expect(h.asked).toHaveLength(0)
        expect(steps.at(-1)).toMatchObject({ name: 'folder_write', outcome: 'refused', reason: 'folder-changed' })
    })

    test('(NR) Stop while it runs refuses its next change, and its result still names the change it made', async () => {
        const controller = new AbortController()
        const result = await helper(rootOfRun({ signal: controller.signal }), async (call) => {
            await call('folder_write', write('a.txt'))
            controller.abort()
            await call('folder_write', write('b.txt'))
        })

        expect([fileText('a.txt'), fileText('b.txt')]).toEqual(['new\n', 'old\n'])
        expect(result).toBe(['Stopped before delegate_task finished.', SUB_TASK_CHANGES_HEAD, '- folder_write a.txt (docs)'].join('\n'))
    })
})

describe('a sub-task of a run nobody watches', () => {
    function unattended(over: Partial<ToolLoopState> = {}): { root: ToolLoopState, rows: UnattendedException[], auth: { files: boolean } } {
        const rows: UnattendedException[] = []
        const auth = { files: true }
        const root = rootOfRun({ folderDelete: false })
        root.unattended = { policy: 'deny', snapshot: async () => ({ ok: true, tools: true, files: auth.files }), onException: (row) => { rows.push(row) } }
        Object.assign(root, over)
        return { root, rows, auth }
    }

    test('(NR) a change no saved permission covers takes the policy, is reported once and asks nobody', async () => {
        const { root, rows } = unattended()
        await helper(root, async (call) => { await call('folder_write', write('a.txt')) })

        expect(h.asked).toHaveLength(0)
        expect(rows).toEqual([{ tool: 'folder_write', cap: 'folder-write', outcome: 'denied', reason: 'no-row' }])
        expect(fileText('a.txt')).toBe('old\n')
    })

    test('(NR) a saved permission covers it within the count of the run', async () => {
        views[0].always = { changes: true, delete: null }
        rig.store.files.set(LIMIT_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, limit: 2 })))
        const { root, rows } = unattended()
        await direct(root, 'folder_write', write('a.txt'))
        await helper(root, async (call) => {
            await call('folder_write', write('b.txt'))
            await call('folder_write', write('c.txt'))
        })

        expect([fileText('a.txt'), fileText('b.txt'), fileText('c.txt')]).toEqual(['new\n', 'new\n', 'old\n'])
        expect(rows.map((row) => row.reason)).toEqual(['change-limit'])
    })

    test('(NR) File operations turned off while it runs refuses its next read', async () => {
        const { root, rows, auth } = unattended()
        const answers: string[] = []
        await helper(root, async (call) => {
            answers.push(await call('folder_read', { folder: 'docs', path: 'a.txt' }))
            auth.files = false
            answers.push(await call('folder_read', { folder: 'docs', path: 'a.txt' }))
        })

        expect(answers[0]).toContain('old')
        expect(answers[1]).toBe('Not allowed in this scheduled run: folder_read')
        expect(rows.map((row) => row.reason)).toEqual(['files-off'])
    })

    test('(NR) the approver of the run is asked, never the dialog', async () => {
        const approve = vi.fn(async () => ({ decision: 'deny', by: 'policy' }) as const)
        const { root } = unattended({ approve })
        await helper(root, async (call) => { await call('folder_write', write('a.txt')) })

        expect(approve).toHaveBeenCalledTimes(1)
        expect(h.asked).toHaveLength(0)
        expect(fileText('a.txt')).toBe('old\n')
    })
})

describe('what the turn is told', () => {
    const LINES = [SUB_TASK_CHANGES_HEAD, '- folder_write a.txt (docs)']

    test.each<[string, (request: Request) => Answer]>([
        ['a success', () => ({ type: 'success', result: 'finished' })],
        ['a success cut short by the round limit', (request) => { request.toolLoop!.windDown = true; return { type: 'success', result: 'finished' } }],
        ['a failed request', () => ({ type: 'fail', result: 'the service is down' })],
        ['the round limit', (request) => { request.toolLoop!.childCapped = true; return { type: 'fail', result: 'cap' } }],
        ['the end of the turn', (request) => { request.toolLoop!.parent!.capped = true; return { type: 'fail', result: 'cap' } }],
    ])('(NR) %s names the files that changed, and only those, before any text of the sub-task', async (label, end) => {
        const result = await helper(rootOfRun(), async (call, request) => {
            await call('folder_read', { folder: 'docs', path: 'c.txt' })
            await call('folder_write', write('a.txt'))
            h.answer = 'deny'
            await call('folder_write', write('b.txt'))
            return end(request)
        })

        const lines = result.split('\n')
        const at = lines.indexOf(SUB_TASK_CHANGES_HEAD)
        expect(lines.slice(at, at + 2)).toEqual(LINES)
        const own = { 'a failed request': 'Reason: the service is down', 'the end of the turn': undefined }
        expect(lines[at + 2]).toBe(label in own ? own[label as keyof typeof own] : SUB_TASK_RESULT_FRAME)
        expect(result).not.toContain('b.txt')
        // The loop counts a failed sub-task by the start of its text.
        expect(result.startsWith('Error')).toBe(label === 'a failed request')
    })

    test('(NR) a change in a folder allowed once has no Undo and still names its folder', async () => {
        views[0] = { ...views[0], duration: 'once' }
        const result = await helper(rootOfRun({ once: true }), async (call) => { await call('folder_write', write('a.txt')) })

        expect(fileText('a.txt')).toBe('new\n')
        expect(steps[0].undo).toBeUndefined()
        expect(result.split('\n').slice(0, 2)).toEqual(LINES)
    })

    test('(NR) a long list is cut and counted', async () => {
        const result = await helper(rootOfRun(), async (call) => {
            for (let n = 0; n < SUB_TASK_CHANGES_MAX + 2; n++) {
                await call('folder_write', write(`n${n}.txt`))
            }
        })

        expect(result.split('\n').filter((line) => line.startsWith('- '))).toHaveLength(SUB_TASK_CHANGES_MAX)
        expect(result).toContain(`\n[2 more changes]\n${SUB_TASK_RESULT_FRAME}`)
    })
})
