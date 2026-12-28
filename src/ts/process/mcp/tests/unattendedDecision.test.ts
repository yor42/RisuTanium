// @vitest-environment happy-dom
/**
 * The unattended decision over the real gate, grants store, consent, journal, folder client and `callMCPTool`, with the
 * dialog a spy and the native folder answered by the stateful write fake. An unattended run is a loop whose root carries
 * `unattended`; nothing here imports the unattended module, so the rows that expect a refusal fail by assertion on the
 * pre-change base, where the member is ignored and the call asks.
 *
 * T3b-22 gate-refused classes reach no preview, tier, backend or dialog. T3b-23 each tier miss returns its own reason with the
 * dialog at zero. T3b-24 each refusal in the mapping domain takes the policy once, at decision or execution time, reads and writes.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { advertisedToolKey, newToolLoop, type ToolLoopState, type ToolStep, type UnattendedException, type UnattendedPolicy } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'
import type { RPCToolCallContent } from '../mcplib'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as ToolApprovalRequest[],
    notices: [] as string[],
    auditFails: false,
}))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: (text: string) => { h.notices.push(text) } }))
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
        return 'deny'
    }),
}))
vi.mock('../toolAudit', async (importOriginal) => {
    const original = await importOriginal<typeof import('../toolAudit')>()
    return {
        ...original,
        appendAuditAwaited: async (...args: Parameters<typeof original.appendAuditAwaited>) => h.auditFails ? false : await original.appendAuditAwaited(...args),
    }
})

import { DBState } from 'src/ts/stores.svelte'
import { callMCPTool } from '../mcp'
import { addFolderTierGrant, resetToolGrantsForTests } from '../toolGrants'
import { resetAutoApproveForTests, setAutoApprove, type AutoApproveMode } from '../autoApprove.svelte'
import { resetServerChatGrantsForTests } from '../serverChatGrants.svelte'
import { listAudit, resetToolAuditForTests } from '../toolAudit'
import { folderRootKey, settleFolderJournalForTests } from '../folder/folderUndo'
import { readFolderChangeLimit, reserveFolderCover } from '../folder/folderTier'
import { createRig, type Rig } from '../folder/tests/folderUndoRig'
import { RejectWith } from '../folder/tests/folderWire'

const FOLDER = 'internal:folder'
const ALL_TOOLS = ['folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit', 'folder_move', 'folder_delete']
const NET_URL = 'http://example.test/mcp'
const STDIO_URL = 'stdio:probe'

let rig: Rig

type Harness = { loop: ToolLoopState, rows: UnattendedException[], steps: ToolStep[], reads: { n: number } }

/** An unattended loop over the rig's folder, advertising every folder tool and a network and a stdio tool. */
function unattendedLoop(options: { policy?: UnattendedPolicy, tools?: boolean, files?: boolean, folder?: boolean, deletes?: () => boolean } = {}): Harness {
    const rows: UnattendedException[] = []
    const steps: ToolStep[] = []
    const reads = { n: 0 }
    const loop = newToolLoop(null)
    loop.workspace = { id: 'ws1' }
    if (options.folder !== false) {
        loop.folder = { workspaceId: 'ws1', canon: rig.canon }
    }
    loop.advertised = new Set([
        ...ALL_TOOLS.map((name) => advertisedToolKey(name, FOLDER)),
        advertisedToolKey('net_tool', NET_URL),
        advertisedToolKey('stdio_tool', STDIO_URL),
        advertisedToolKey('risu-set-character-info', 'internal:risuai'),
        advertisedToolKey('write_file', 'internal:workspace'),
        advertisedToolKey('update_checklist', 'internal:checklist'),
    ])
    loop.onStep = (step) => { steps.push(step) }
    // The member is set through the loop's own field; the run owner (Stage C) builds the same object.
    loop.unattended = {
        snapshot: async () => {
            reads.n += 1
            return { ok: true, tools: options.tools ?? true, files: options.files ?? true, ...(options.deletes?.() === true ? { deletes: true } : {}) }
        },
        policy: options.policy ?? 'deny',
        onException: (row) => { rows.push(row) },
    }
    return { loop, rows, steps, reads }
}

const textOf = (content: RPCToolCallContent[]): string => content.map((part) => part.type === 'text' ? part.text : '').join('')
const wireNames = () => rig.fw.calls.map((call) => call.cmd).filter((cmd) => cmd !== 'folder_check_root')

async function call(harness: Harness, url: string, name: string, args: unknown): Promise<RPCToolCallContent[]> {
    return await callMCPTool(name, args, { mcpURL: url, toolLoop: harness.loop })
}

async function coverWrites(): Promise<void> {
    expect(await addFolderTierGrant('ws1', await folderRootKey(rig.canon))).toBe(true)
}

beforeEach(async () => {
    h.asked.length = 0
    h.notices.length = 0
    h.auditFails = false
    setPageStorageMode({ kind: 'store2' })
    resetToolGrantsForTests()
    resetToolAuditForTests()
    resetAutoApproveForTests()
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

describe('T3b-22 a class the gate refuses reaches nothing', () => {
    const CASES: Array<[string, string, string, unknown]> = [
        ['folder_delete', FOLDER, 'folder_delete', { path: 'a.txt' }],
        ['an instruction-file write', FOLDER, 'folder_write', { path: 'AGENTS.md', text: 'x\n' }],
        ['a network tool', NET_URL, 'net_tool', {}],
        ['a stdio tool', STDIO_URL, 'stdio_tool', {}],
        ['a data write', 'internal:risuai', 'risu-set-character-info', {}],
        ['a virtual workspace write', 'internal:workspace', 'write_file', { path: 'a.txt', content: 'x' }],
        ['the checklist', 'internal:checklist', 'update_checklist', {}],
    ]

    test.each(CASES)('%s: refused with the policy text, no folder command, no dialog, no write', async (_label, url, name, args) => {
        rig.fake.file('a.txt', 'old\n')
        const harness = unattendedLoop()
        const result = await call(harness, url, name, args)

        expect(h.asked).toHaveLength(0)
        expect(textOf(result)).toBe(`Not allowed in this scheduled run: ${name}`)
        expect(wireNames().filter((cmd) => cmd !== 'folder_check_root')).toEqual([])
        expect(rig.fake.dump().files['a.txt']?.text).toBe('old\n')
        expect(harness.rows).toEqual([{ tool: name, cap: expect.any(String), outcome: 'denied', reason: 'class' }])
        expect(harness.steps.map((step) => step.outcome)).toEqual(['denied'])
    })

    test('tools off refuses even a folder read with tools-off; files off refuses a folder read with files-off', async () => {
        rig.fake.file('a.txt', 'old\n')
        const off = unattendedLoop({ tools: false })
        await call(off, FOLDER, 'folder_read', { path: 'a.txt' })
        const noFiles = unattendedLoop({ files: false })
        await call(noFiles, FOLDER, 'folder_read', { path: 'a.txt' })

        expect(off.rows.map((row) => row.reason)).toEqual(['tools-off'])
        expect(noFiles.rows.map((row) => row.reason)).toEqual(['files-off'])
        expect(wireNames().filter((cmd) => cmd !== 'folder_check_root')).toEqual([])
    })

    test('the loop outcome is denied for deny and notify and refused for skip, and the text says skipped', async () => {
        const deny = unattendedLoop({ policy: 'deny' })
        const notify = unattendedLoop({ policy: 'notify' })
        const skip = unattendedLoop({ policy: 'skip' })
        const skipped = await call(skip, FOLDER, 'folder_delete', { path: 'a.txt' })
        await call(deny, FOLDER, 'folder_delete', { path: 'a.txt' })
        await call(notify, FOLDER, 'folder_delete', { path: 'a.txt' })

        expect(deny.steps.map((step) => step.outcome)).toEqual(['denied'])
        expect(notify.steps.map((step) => step.outcome)).toEqual(['denied'])
        expect(skip.steps.map((step) => step.outcome)).toEqual(['refused'])
        expect(textOf(skipped)).toBe('Skipped in this scheduled run: folder_delete')
        expect(deny.rows[0].outcome).toBe('denied')
        expect(notify.rows[0].outcome).toBe('denied')
        expect(skip.rows[0].outcome).toBe('skipped')
    })
})

describe('T3b-23 each tier miss returns its own reason and never asks', () => {
    test('no saved row: no-row', async () => {
        rig.fake.file('a.txt', 'old\n')
        const harness = unattendedLoop()
        await call(harness, FOLDER, 'folder_write', { path: 'a.txt', text: 'new\n' })

        expect(harness.rows.map((row) => row.reason)).toEqual(['no-row'])
        expect(h.asked).toHaveLength(0)
        expect(rig.fake.dump().files['a.txt']?.text).toBe('old\n')
    })

    test('a runnable name: runnable-name, with or without a row', async () => {
        await coverWrites()
        const harness = unattendedLoop()
        await call(harness, FOLDER, 'folder_write', { path: 'tool.sh', text: 'echo\n' })

        expect(harness.rows.map((row) => row.reason)).toEqual(['runnable-name'])
        expect(h.asked).toHaveLength(0)
        expect(rig.fake.dump().files['tool.sh']).toBeUndefined()
    })

    test('the reply count spent: change-limit', async () => {
        await coverWrites()
        rig.fake.file('a.txt', 'old\n')
        const harness = unattendedLoop()
        const limit = await readFolderChangeLimit()
        for (let i = 0; i < limit; i++) {
            expect(reserveFolderCover(harness.loop, limit)).toBe(true)
        }
        await call(harness, FOLDER, 'folder_write', { path: 'a.txt', text: 'new\n' })

        expect(harness.rows.map((row) => row.reason)).toEqual(['change-limit'])
        expect(h.asked).toHaveLength(0)
        expect(rig.fake.dump().files['a.txt']?.text).toBe('old\n')
    })

    test('the cover entry cannot be written: log-unwritable', async () => {
        await coverWrites()
        rig.fake.file('a.txt', 'old\n')
        h.auditFails = true
        const harness = unattendedLoop()
        await call(harness, FOLDER, 'folder_write', { path: 'a.txt', text: 'new\n' })

        expect(harness.rows.map((row) => row.reason)).toEqual(['log-unwritable'])
        expect(h.asked).toHaveLength(0)
        expect(rig.fake.dump().files['a.txt']?.text).toBe('old\n')
    })

    test('a covered write goes through with no exception and no dialog', async () => {
        await coverWrites()
        rig.fake.file('a.txt', 'old\n')
        const harness = unattendedLoop()
        await call(harness, FOLDER, 'folder_write', { path: 'a.txt', text: 'new\n' })

        expect(harness.rows).toEqual([])
        expect(h.asked).toHaveLength(0)
        expect(rig.fake.dump().files['a.txt']?.text).toBe('new\n')
    })
})

describe('T3b-24 a refusal in the domain takes the policy once with its reason', () => {
    test('a folder call with no bound folder: workspace-off at decision time', async () => {
        const harness = unattendedLoop({ folder: false })
        await call(harness, FOLDER, 'folder_read', { path: 'a.txt' })

        expect(harness.rows).toEqual([{ tool: 'folder_read', cap: 'folder-read', outcome: 'denied', reason: 'workspace-off' }])
    })

    test('a folder that is missing: folder-missing at decision time', async () => {
        rig.rootMissing(true)
        const harness = unattendedLoop()
        await call(harness, FOLDER, 'folder_read', { path: 'a.txt' })

        expect(harness.rows).toEqual([{ tool: 'folder_read', cap: 'folder-read', outcome: 'denied', reason: 'folder-missing' }])
    })

    test('a preview that finds the workspace full: workspace-full, once', async () => {
        await coverWrites()
        rig.fake.file('a.txt', 'old\n')
        rig.failNext('folder_read_many', 'workspace-full')
        const harness = unattendedLoop()
        await call(harness, FOLDER, 'folder_write', { path: 'a.txt', text: 'new\n' })

        expect(harness.rows).toEqual([{ tool: 'folder_write', cap: 'folder-write', outcome: 'denied', reason: 'workspace-full' }])
        expect(rig.fake.dump().files['a.txt']?.text).toBe('old\n')
    })

    test('a write the backend refuses full at execution time: workspace-full, once, with the backend text kept and the loop outcome refused', async () => {
        await coverWrites()
        rig.fake.file('a.txt', 'old\n')
        rig.failNext('folder_write', 'workspace-full')
        const harness = unattendedLoop()
        const result = await call(harness, FOLDER, 'folder_write', { path: 'a.txt', text: 'new\n' })

        expect(harness.rows).toEqual([{ tool: 'folder_write', cap: 'folder-write', outcome: 'denied', reason: 'workspace-full' }])
        expect(textOf(result)).not.toMatch(/scheduled run/)
        expect(harness.steps.map((step) => step.outcome)).toEqual(['refused'])
    })

    test('a write the backend refuses as not consented at execution time: workspace-off, once', async () => {
        await coverWrites()
        rig.fake.file('a.txt', 'old\n')
        rig.failNext('folder_write', 'not-consented')
        const harness = unattendedLoop()
        await call(harness, FOLDER, 'folder_write', { path: 'a.txt', text: 'new\n' })

        expect(harness.rows.map((row) => row.reason)).toEqual(['workspace-off'])
        expect(harness.rows.map((row) => row.cap)).toEqual(['folder-write'])
    })

    test('a read the backend refuses with a missing root at execution time: folder-missing with the read class', async () => {
        rig.fake.file('a.txt', 'old\n')
        rig.failNext('folder_read_many', 'root-missing')
        const harness = unattendedLoop()
        await call(harness, FOLDER, 'folder_read', { path: 'a.txt' })

        expect(harness.rows).toEqual([{ tool: 'folder_read', cap: 'folder-read', outcome: 'denied', reason: 'folder-missing' }])
        expect(harness.steps.map((step) => step.outcome)).toEqual(['refused'])
    })

    test('a read the backend refuses as a link at execution time: refused', async () => {
        rig.fake.file('a.txt', 'old\n')
        rig.failNext('folder_read_many', 'link')
        const harness = unattendedLoop()
        await call(harness, FOLDER, 'folder_read', { path: 'a.txt' })

        expect(harness.rows.map((row) => row.reason)).toEqual(['refused'])
    })

    test('a refusal at decision time is not mapped a second time at execution time', async () => {
        rig.fake.file('a.txt', 'old\n')
        const harness = unattendedLoop()
        await call(harness, FOLDER, 'folder_write', { path: 'a.txt', text: 'new\n' })

        expect(harness.rows).toHaveLength(1)
    })

    test('the snapshot is read once per call, and a failing read refuses with tools-off', async () => {
        const harness = unattendedLoop()
        rig.fake.file('a.txt', 'old\n')
        await call(harness, FOLDER, 'folder_read', { path: 'a.txt' })
        await call(harness, FOLDER, 'folder_read', { path: 'a.txt' })
        expect(harness.reads.n).toBe(2)

        const broken = unattendedLoop()
        broken.loop.unattended = { snapshot: async () => { throw new RejectWith('io') }, policy: 'deny', onException: (row) => { broken.rows.push(row) } }
        await call(broken, FOLDER, 'folder_read', { path: 'a.txt' })
        expect(broken.rows.map((row) => row.reason)).toEqual(['tools-off'])
    })
})

describe('the delete switch of a schedule (MC-17491)', () => {
    const on = { deletes: () => true }

    test('a delete runs without a question or a saved approval, and past the limit on changes', async () => {
        const harness = unattendedLoop(on)
        const limit = await readFolderChangeLimit()
        for (let i = 0; i < limit; i++) {
            expect(reserveFolderCover(harness.loop, limit)).toBe(true)
        }
        rig.fake.file('a.txt', 'old\n')
        await call(harness, FOLDER, 'folder_delete', { path: 'a.txt' })

        expect(harness.rows).toEqual([])
        expect(rig.fake.dump().files['a.txt']).toBeUndefined()
        expect(harness.steps.map((step) => step.outcome)).toEqual(['ran'])
        expect(h.asked).toHaveLength(0)
        expect((await listAudit())[0]).toMatchObject({ dec: 'auto', src: 'settings', tool: 'folder_delete' })
    })

    test('it permits deletes only: a write without a saved approval and a delete of an instruction file stay refused', async () => {
        rig.fake.file('a.txt', 'old\n')
        rig.fake.file('AGENTS.md', 'rules\n')
        const harness = unattendedLoop(on)
        await call(harness, FOLDER, 'folder_write', { path: 'a.txt', text: 'new\n' })
        await call(harness, FOLDER, 'folder_delete', { path: 'AGENTS.md' })

        expect(harness.rows.map((row) => row.reason)).toEqual(['no-row', 'class'])
        expect(rig.fake.dump().files['a.txt']?.text).toBe('old\n')
        expect(rig.fake.dump().files['AGENTS.md']?.text).toBe('rules\n')
    })

    test('turned off during a run, the next delete is refused', async () => {
        rig.fake.file('a.txt', 'a\n')
        rig.fake.file('b.txt', 'b\n')
        let held = true
        const harness = unattendedLoop({ deletes: () => held })
        await call(harness, FOLDER, 'folder_delete', { path: 'a.txt' })
        held = false
        await call(harness, FOLDER, 'folder_delete', { path: 'b.txt' })

        expect(Object.keys(rig.fake.dump().files)).toEqual(['b.txt'])
        expect(harness.rows.map((row) => row.reason)).toEqual(['class'])
    })

    test('turned off while the log entry is written, the delete does not run and the log takes the approval back', async () => {
        rig.fake.file('a.txt', 'a\n')
        let reads = 0
        const harness = unattendedLoop({ deletes: () => ++reads === 1 })
        await call(harness, FOLDER, 'folder_delete', { path: 'a.txt' })

        expect(reads).toBe(2)
        expect(rig.fake.dump().files['a.txt']?.text).toBe('a\n')
        expect(harness.rows.map((row) => row.reason)).toEqual(['class'])
        expect((await listAudit()).map((entry) => entry.dec).sort()).toEqual(['auto', 'revoked'])
    })

    test('a delete whose log entry cannot be saved does not run', async () => {
        rig.fake.file('a.txt', 'a\n')
        const harness = unattendedLoop(on)
        h.auditFails = true
        await call(harness, FOLDER, 'folder_delete', { path: 'a.txt' })
        expect(harness.rows.map((row) => row.reason)).toEqual(['log-unwritable'])
        expect(rig.fake.dump().files['a.txt']?.text).toBe('a\n')
    })

    test('a delete the run\'s ceiling refuses never reaches the approver', async () => {
        rig.fake.file('a.txt', 'a\n')
        const harness = unattendedLoop(on)
        const approve = vi.fn(async () => ({ decision: 'once' as const, by: 'user' as const }))
        harness.loop.approve = approve
        harness.loop.authorityCeiling = () => false
        await call(harness, FOLDER, 'folder_delete', { path: 'a.txt' })
        expect(approve).not.toHaveBeenCalled()
        expect(harness.rows).toHaveLength(1)
        expect(rig.fake.dump().files['a.txt']?.text).toBe('a\n')
    })
})

describe('the auto-approve choice of the assistant in a scheduled run (MC-17071)', () => {
    async function chosen(mode: AutoApproveMode, options: Parameters<typeof unattendedLoop>[0] = {}): Promise<Harness> {
        expect(await setAutoApprove({ kind: 'assistant', id: 'as1' }, mode)).toBe('saved')
        const harness = unattendedLoop(options)
        harness.loop.conversation = { key: 'utility:run1', mode: 'utility', assistantId: 'as1' }
        return harness
    }

    test('Ask keeps the refusal; either automatic choice writes with no question, no saved approval and no limit on the count', async () => {
        const ask = await chosen('ask')
        await call(ask, FOLDER, 'folder_write', { path: 'n.txt', text: 'x\n' })
        expect(ask.rows.map((row) => row.reason)).toEqual(['no-row'])
        expect(rig.fake.dump().files['n.txt']).toBeUndefined()

        const harness = await chosen('files')
        const limit = await readFolderChangeLimit()
        for (let index = 0; index <= limit; index++) {
            await call(harness, FOLDER, 'folder_write', { path: `f${index}.txt`, text: 'x\n' })
        }
        expect(harness.rows).toEqual([])
        expect(rig.fake.dump().files[`f${limit}.txt`]?.text).toBe('x\n')
        expect(new Set(harness.steps.map((step) => `${step.outcome}:${step.via}`))).toEqual(new Set(['ran:auto']))
        expect(h.asked).toHaveLength(0)
        expect((await listAudit())[0]).toMatchObject({ dec: 'auto', src: 'settings' })
    }, 60_000)

    test('everything still never deletes, runs a program or writes an instruction file, and files off still refuses', async () => {
        rig.fake.file('a.txt', 'old\n')
        const harness = await chosen('everything')
        await call(harness, FOLDER, 'folder_delete', { path: 'a.txt' })
        await call(harness, FOLDER, 'folder_write', { path: 'AGENTS.md', text: 'x\n' })
        await call(harness, STDIO_URL, 'stdio_tool', {})
        const off = await chosen('everything', { files: false })
        await call(off, FOLDER, 'folder_write', { path: 'a.txt', text: 'x\n' })

        expect(harness.rows.map((row) => row.reason)).toEqual(['class', 'class', 'class'])
        expect(off.rows.map((row) => row.reason)).toEqual(['files-off'])
        expect(rig.fake.dump().files['a.txt']?.text).toBe('old\n')
        expect(h.asked).toHaveLength(0)
    })

    test('a write whose log entry cannot be saved does not run', async () => {
        const harness = await chosen('files')
        h.auditFails = true
        await call(harness, FOLDER, 'folder_write', { path: 'n.txt', text: 'x\n' })
        expect(harness.rows.map((row) => row.reason)).toEqual(['log-unwritable'])
        expect(rig.fake.dump().files['n.txt']).toBeUndefined()
    })
})
