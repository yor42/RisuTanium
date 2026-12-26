// @vitest-environment happy-dom
/**
 * The one call of an unattended run that may wait for its owner's answer: a folder write no saved permission covers, in a run
 * whose root carries an approver. Everything is the real gate, grants store, journal, folder client, approval log and
 * `callMCPTool` over the stateful write fake; only the dialog is a spy, and it must never open for an unattended run.
 *
 * A1 each pausable tier miss reaches the approver with the call and the previewed hash. A2 the other refusals stay. A3 without
 * an approver nothing changes. A4 a refusing approver leaves the tier's refusal. A5 an approval lets the write go only after
 * its log entry is on disk. A6 a refusal after that entry adds `revoked`.
 */
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { advertisedToolKey, newToolLoop, type LoopAnswer, type LoopAsk, type ToolLoopState, type ToolStep, type UnattendedException, type UnattendedPolicy } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'
import type { RPCToolCallContent } from '../mcplib'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as ToolApprovalRequest[],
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
        return 'once'
    }),
}))

import { DBState } from 'src/ts/stores.svelte'
import { callMCPTool } from '../mcp'
import { addFolderTierGrant, resetToolGrantsForTests } from '../toolGrants'
import { resetServerChatGrantsForTests } from '../serverChatGrants.svelte'
import { flushAudit, listAudit, resetToolAuditForTests, TOOL_AUDIT_KEY, type AuditEntry } from '../toolAudit'
import { folderRootKey, settleFolderJournalForTests } from '../folder/folderUndo'
import { FOLDER_UNDO_BLOB_MAX, FOLDER_UNDO_INDEX_KEY } from '../folder/folderUndoPlan'
import { readFolderChangeLimit, reserveFolderCover } from '../folder/folderTier'
import { createRig, type Rig } from '../folder/tests/folderUndoRig'

const FOLDER = 'internal:folder'
const ALL_TOOLS = ['folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit', 'folder_move', 'folder_delete']
const enc = (text: string) => new TextEncoder().encode(text)
const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex')

let rig: Rig

type Harness = {
    loop: ToolLoopState
    asks: LoopAsk[]
    rows: UnattendedException[]
    steps: ToolStep[]
    abort: AbortController
    /** The authority the next read of the run answers. */
    authority: { tools: boolean, reads: number, onRead: ((read: number) => void) | null }
}

type Options = {
    answer?: LoopAnswer | null
    policy?: UnattendedPolicy
    unattended?: boolean
}

const ONCE: LoopAnswer = { decision: 'once', by: 'user' }

/** A loop over the rig's folder. `answer: null` leaves the loop without an approver. */
function harness(options: Options = {}): Harness {
    const asks: LoopAsk[] = []
    const rows: UnattendedException[] = []
    const steps: ToolStep[] = []
    const abort = new AbortController()
    const authority: Harness['authority'] = { tools: true, reads: 0, onRead: null }
    const loop = newToolLoop(abort.signal)
    loop.workspace = { id: 'ws1' }
    loop.folder = { workspaceId: 'ws1', canon: rig.canon }
    loop.advertised = new Set(ALL_TOOLS.map((name) => advertisedToolKey(name, FOLDER)))
    loop.onStep = (step) => { steps.push(step) }
    const answer = options.answer === undefined ? ONCE : options.answer
    if (answer !== null) {
        loop.approve = async (ask) => {
            asks.push(ask)
            return answer
        }
    }
    if (options.unattended !== false) {
        loop.unattended = {
            snapshot: async () => {
                authority.reads += 1
                authority.onRead?.(authority.reads)
                return { ok: true, tools: authority.tools, files: true }
            },
            policy: options.policy ?? 'deny',
            onException: (row) => { rows.push(row) },
        }
    }
    return { loop, asks, rows, steps, abort, authority }
}

async function call(target: Harness, name: string, args: unknown): Promise<RPCToolCallContent[]> {
    return await callMCPTool(name, args, { mcpURL: FOLDER, toolLoop: target.loop })
}

const textOf = (content: RPCToolCallContent[]): string => content.map((part) => part.type === 'text' ? part.text : '').join('')
const fileText = (path: string): string | undefined => rig.fake.dump().files[path]?.text
const mutations = () => rig.sent.filter((sent) => sent.cmd === 'folder_write' || sent.cmd === 'folder_delete' || sent.cmd === 'folder_move')

async function entries(): Promise<AuditEntry[]> {
    await flushAudit()
    return (await listAudit()).reverse()
}

const decisions = async (): Promise<string[]> => (await entries()).map((entry) => entry.dec)

async function coverWrites(): Promise<void> {
    expect(await addFolderTierGrant('ws1', await folderRootKey(rig.canon))).toBe(true)
}

/** Runs `onWrite` while the approval log is being written, before the bytes land. */
function duringLogWrite(onWrite: () => void | Promise<void>): void {
    const write = rig.store.write.bind(rig.store)
    let done = false
    rig.store.write = async (key, bytes, condition) => {
        if (key === TOOL_AUDIT_KEY && !done) {
            done = true
            await onWrite()
        }
        return await write(key, bytes, condition)
    }
}

beforeEach(async () => {
    h.asked.length = 0
    setPageStorageMode({ kind: 'store2' })
    resetToolGrantsForTests()
    resetToolAuditForTests()
    resetServerChatGrantsForTests()
    DBState.db = { utilityWorkspaces: [{ id: 'ws1', name: 'A', createdAt: 1, files: [] }] } as unknown as Database
    rig = createRig(h)
    await rig.bind()
    rig.fw.calls.length = 0
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
}, 60_000)

afterEach(async () => {
    await settleFolderJournalForTests()
    rig.dispose()
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

type PausableCase = {
    reason: string
    path: string
    pre: string
    prepare: (target: Harness) => Promise<void>
}

const PAUSABLE: PausableCase[] = [
    {
        reason: 'no-row', path: 'a.txt', pre: sha256('old\n'),
        prepare: async () => { rig.fake.file('a.txt', 'old\n') },
    },
    {
        reason: 'change-limit', path: 'a.txt', pre: sha256('old\n'),
        prepare: async (target) => {
            await coverWrites()
            rig.fake.file('a.txt', 'old\n')
            const limit = await readFolderChangeLimit()
            for (let i = 0; i < limit; i++) {
                expect(reserveFolderCover(target.loop, limit)).toBe(true)
            }
        },
    },
    {
        reason: 'no-undo-copy', path: 'a.txt', pre: sha256('old\n'),
        prepare: async () => {
            rig.fake.file('a.txt', 'old\n')
            // An index of a newer build turns the journal off, so the change has no Undo copy.
            rig.store.files.set(FOLDER_UNDO_INDEX_KEY, enc('{"v":99}'))
        },
    },
    {
        reason: 'runnable-name', path: 'tool.sh', pre: 'absent',
        prepare: async () => { },
    },
]

describe('A1 a pausable tier miss reaches the approver', () => {
    test.each(PAUSABLE)('$reason: asked once, with the tool, the arguments and the previewed hash', async ({ reason, path, pre, prepare }) => {
        const target = harness({ answer: { decision: 'deny', by: 'user' } })
        await prepare(target)
        const args = { path, text: 'new\n' }

        await call(target, 'folder_write', args)

        expect(target.asks).toHaveLength(1)
        expect(target.asks[0].call).toEqual({ name: 'folder_write', url: FOLDER, cap: 'folder-write', args, pre })
        expect(target.asks[0].call.args).toBe(args)
        expect(target.rows.map((row) => row.reason)).toEqual([reason])
        expect(h.asked).toHaveLength(0)
        expect(mutations()).toEqual([])
    })

    test('an approval writes the file once, after a single log entry of the dialog\'s once, and the step shows it', async () => {
        rig.fake.file('a.txt', 'old\n')
        const target = harness()

        await call(target, 'folder_write', { path: 'a.txt', text: 'new\n' })

        expect(fileText('a.txt')).toBe('new\n')
        expect(mutations()).toHaveLength(1)
        expect(target.rows).toEqual([])
        expect(target.steps.map((step) => [step.outcome, step.via])).toEqual([['ran', 'dialog']])
        expect((await entries()).map((entry) => [entry.dec, entry.src, entry.cap, entry.tool, entry.tgt])).toEqual([['once', 'dialog', 'folder-write', 'folder_write', 'a.txt']])
    })
})

describe('a file too large for an Undo copy', () => {
    const large = 'x'.repeat(FOLDER_UNDO_BLOB_MAX + 1)

    test('a move of it reaches the approver as no-undo-copy', async () => {
        await coverWrites()
        rig.fake.file('big.txt', large)
        const target = harness({ answer: { decision: 'deny', by: 'user' } })

        await call(target, 'folder_move', { from: 'big.txt', to: 'moved.txt' })

        expect(target.asks).toHaveLength(1)
        expect(target.asks[0].call.name).toBe('folder_move')
        expect(target.rows.map((row) => row.reason)).toEqual(['no-undo-copy'])
        expect(mutations()).toEqual([])
    })

    test('a write over it never reaches the approver and changes nothing', async () => {
        await coverWrites()
        rig.fake.file('big.txt', large)
        const target = harness()

        await call(target, 'folder_write', { path: 'big.txt', text: 'new\n' })

        expect(target.asks).toHaveLength(0)
        expect(h.asked).toHaveLength(0)
        expect(mutations()).toEqual([])
        expect(fileText('big.txt')).toBe(large)
    })
})

describe('A2 other refusals stay refusals with an approver', () => {
    test('a log that cannot be written is never asked about', async () => {
        await coverWrites()
        rig.fake.file('a.txt', 'old\n')
        rig.store.failWrite = (key) => key === TOOL_AUDIT_KEY ? new Error('the disk is full') : null
        const target = harness()

        await call(target, 'folder_write', { path: 'a.txt', text: 'new\n' })

        expect(target.asks).toHaveLength(0)
        expect(target.rows.map((row) => row.reason)).toEqual(['log-unwritable'])
        expect(mutations()).toEqual([])
    })

    test.each([
        ['a delete', 'folder_delete', { path: 'a.txt' }],
        ['an instruction-file write', 'folder_write', { path: 'AGENTS.md', text: 'x\n' }],
    ])('%s is refused as class', async (_label, name, args) => {
        rig.fake.file('a.txt', 'old\n')
        const target = harness()

        await call(target, name, args)

        expect(target.asks).toHaveLength(0)
        expect(h.asked).toHaveLength(0)
        expect(target.rows.map((row) => row.reason)).toEqual(['class'])
        expect(mutations()).toEqual([])
    })
})

describe('A3 without an approver nothing changes', () => {
    test.each(['deny', 'notify', 'skip'] as const)('%s: the tier refusal, no dialog, no wait and no write', async (policy) => {
        rig.fake.file('a.txt', 'old\n')
        const target = harness({ answer: null, policy })
        const waited = vi.fn(() => () => { })
        target.loop.onUserWait = waited

        await call(target, 'folder_write', { path: 'a.txt', text: 'new\n' })

        expect(h.asked).toHaveLength(0)
        expect(waited).not.toHaveBeenCalled()
        expect(target.rows.map((row) => row.reason)).toEqual(['no-row'])
        expect(mutations()).toEqual([])
    })

    test('an attended run still opens the dialog', async () => {
        rig.fake.file('a.txt', 'old\n')
        const target = harness({ answer: null, unattended: false })

        await call(target, 'folder_write', { path: 'a.txt', text: 'new\n' })

        expect(h.asked).toHaveLength(1)
        expect(fileText('a.txt')).toBe('new\n')
    })

    test('an attended approver is asked without the previewed hash', async () => {
        rig.fake.file('a.txt', 'old\n')
        const target = harness({ unattended: false })

        await call(target, 'folder_write', { path: 'a.txt', text: 'new\n' })

        expect(Object.keys(target.asks[0].call).sort()).toEqual(['args', 'cap', 'name', 'url'])
        expect(fileText('a.txt')).toBe('new\n')
    })
})

describe('A4 a refusing approver leaves the tier refusal', () => {
    test.each([
        ['the user denies', { decision: 'deny', by: 'user' }],
        ['the policy denies', { decision: 'deny', by: 'policy' }],
    ] as Array<[string, LoopAnswer]>)('%s: one exception row with the tier reason and one refused entry', async (_label, answer) => {
        rig.fake.file('a.txt', 'old\n')
        const target = harness({ answer })

        const result = await call(target, 'folder_write', { path: 'a.txt', text: 'new\n' })

        expect(target.asks).toHaveLength(1)
        expect(target.rows).toEqual([{ tool: 'folder_write', cap: 'folder-write', outcome: 'denied', reason: 'no-row' }])
        expect(textOf(result)).toBe('Not allowed in this scheduled run: folder_write')
        expect(target.steps.map((step) => step.outcome)).toEqual(['denied'])
        expect(await decisions()).toEqual(['refused'])
        expect(mutations()).toEqual([])
    })
})

describe('A5 an approval needs its log entry on disk', () => {
    test('the log write fails: no write, log-unwritable, no once entry', async () => {
        rig.fake.file('a.txt', 'old\n')
        rig.store.failWrite = (key) => key === TOOL_AUDIT_KEY ? new Error('the disk is full') : null
        const target = harness()

        await call(target, 'folder_write', { path: 'a.txt', text: 'new\n' })

        expect(target.asks).toHaveLength(1)
        expect(mutations()).toEqual([])
        expect(fileText('a.txt')).toBe('old\n')
        expect(target.rows.map((row) => row.reason)).toEqual(['log-unwritable'])
        rig.store.failWrite = null
        expect(await decisions()).not.toContain('once')
    })

    test('the log write is held open: nothing is written until it has settled', async () => {
        rig.fake.file('a.txt', 'old\n')
        const target = harness()
        let reached = false
        let release = () => { }
        const held = new Promise<void>((resolve) => { release = resolve })
        duringLogWrite(async () => {
            reached = true
            await held
        })

        let settled = false
        const running = call(target, 'folder_write', { path: 'a.txt', text: 'new\n' }).then(() => { settled = true })
        await vi.waitFor(() => expect(reached).toBe(true))
        // Long enough for a call that did not wait for the entry to finish its write.
        await new Promise((resolve) => setTimeout(resolve, 1500))
        expect(mutations()).toEqual([])
        expect(settled).toBe(false)
        release()
        await running

        expect(fileText('a.txt')).toBe('new\n')
    })

    test('a stop while the log is still being read: stopped, and a later flush does not write the entry', async () => {
        rig.fake.file('a.txt', 'old\n')
        const target = harness()
        let reached = false
        let release = () => { }
        const held = new Promise<void>((resolve) => { release = resolve })
        const read = rig.store.read.bind(rig.store)
        rig.store.read = async (key) => {
            if (key === TOOL_AUDIT_KEY && !reached) {
                reached = true
                await held
            }
            return await read(key)
        }

        const running = call(target, 'folder_write', { path: 'a.txt', text: 'new\n' })
        await vi.waitFor(() => expect(reached).toBe(true))
        target.abort.abort()
        await running
        release()

        expect(await decisions()).not.toContain('once')
        expect(mutations()).toEqual([])
        expect(target.steps.map((step) => step.outcome)).toEqual(['stopped'])
        expect(target.rows).toEqual([])
    })
})

describe('A6 a refusal after the log entry takes it back', () => {
    test('tools switched off while the entry is written: no write, once then revoked', async () => {
        rig.fake.file('a.txt', 'old\n')
        const target = harness()
        duringLogWrite(() => { target.authority.tools = false })

        await call(target, 'folder_write', { path: 'a.txt', text: 'new\n' })

        expect(mutations()).toEqual([])
        expect(target.rows.map((row) => row.reason)).toEqual(['tools-off'])
        expect(await decisions()).toEqual(['once', 'revoked'])
    })

    test('the arguments move while the entry is written: no write, once then revoked', async () => {
        rig.fake.file('a.txt', 'old\n')
        const target = harness()
        const args = { path: 'a.txt', text: 'new\n' }
        duringLogWrite(() => { args.text = 'other\n' })

        await call(target, 'folder_write', args)

        expect(mutations()).toEqual([])
        expect(fileText('a.txt')).toBe('old\n')
        expect(target.steps.map((step) => step.outcome)).toEqual(['refused'])
        expect(await decisions()).toEqual(['once', 'revoked'])
    })

    test('a stop after the entry is on disk: no write, once then revoked, both on disk when the call ends', async () => {
        rig.fake.file('a.txt', 'old\n')
        const target = harness()
        // The second read of the authority is the one after the log entry.
        target.authority.onRead = (read) => {
            if (read === 2) {
                target.abort.abort()
            }
        }

        await call(target, 'folder_write', { path: 'a.txt', text: 'new\n' })

        const stored = JSON.parse(new TextDecoder().decode(rig.store.files.get(TOOL_AUDIT_KEY))) as { entries: AuditEntry[] }
        expect(stored.entries.map((entry) => entry.dec)).toEqual(['once', 'revoked'])
        expect(mutations()).toEqual([])
        expect(target.steps.map((step) => step.outcome)).toEqual(['stopped'])
        expect(target.rows).toEqual([])
    })
})
