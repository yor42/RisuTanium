// @vitest-environment happy-dom
/**
 * The folder steps of the tool gate (#1269 T6-2a): the real `authorizeToolCall`, grants, audit and folder consent over an
 * in-memory byte store, with the folder commands answered at the invoke wire. Every `config.denyPaths` is a plain
 * workspace record. A call that is refused before the root check records no folder command at all.
 *
 * (NR) = new rule: it fails until the folder steps exist. (CG) = compatibility guard.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import cases from '../../../../../src-tauri/tests/fixtures/folder-floor-cases.json'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { newToolLoop, advertisedToolKey, denyListedToolContent, folderMissingToolContent, refusedToolContent, type ToolLoopState, type ToolStep } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'
import type { RPCToolCallContent } from '../mcplib'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as ToolApprovalRequest[],
    answer: 'once' as ToolDecision,
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: ToolApprovalRequest): Promise<ToolDecision> => {
        h.asked.push(request)
        return h.answer
    }),
}))

import { DBState } from 'src/ts/stores.svelte'
import { authorizeToolCall } from '../toolAuthorize'
import { addToolGrant, resetToolGrantsForTests } from '../toolGrants'
import { resetServerChatGrantsForTests } from '../serverChatGrants.svelte'
import { flushAudit, listAudit, resetToolAuditForTests } from '../toolAudit'
import { bindFolder, FOLDER_CONSENT_KEY, resetFolderConsentForTests, unbindFolder } from '../folder/folderConsent'
import { installFolderWire, RejectWith, type FolderWire } from '../folder/tests/folderWire'
import { FolderWriteFake } from '../folder/tests/folderWriteFake'

const FOLDER = 'internal:folder'
const CANARY = 'CANARY-ROOT-9d3f2a'
const CANON = `C:\\work\\${CANARY}`
const ALL_TOOLS = ['folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit', 'folder_move', 'folder_delete']

type Config = { v: 1, denyPaths?: unknown, denyTools?: unknown }
type FloorRow = { op: string, path: string, to?: string, verdict: string }
const rows: FloorRow[] = cases.ops

let store: MemoryByteStore
let fw: FolderWire

function seed(config?: Config): void {
    DBState.db = { utilityWorkspaces: [{ id: 'ws1', name: 'A', createdAt: 1, config, files: [] }] } as unknown as Database
}

function loopFor(steps: ToolStep[] = [], canon = CANON): ToolLoopState {
    const loop = newToolLoop(null)
    loop.workspace = { id: 'ws1' }
    loop.folder = { workspaceId: 'ws1', canon }
    loop.advertised = new Set(ALL_TOOLS.map((name) => advertisedToolKey(name, FOLDER)))
    loop.onStep = (step) => { steps.push(step) }
    return loop
}

async function call(name: string, args: unknown, loop: ToolLoopState = loopFor()): Promise<RPCToolCallContent[] | null> {
    return await authorizeToolCall(name, args, { mcpURL: FOLDER, toolLoop: loop })
}

/** The tool and arguments a fixture operation row maps to, as the model would call it. */
function callOf(row: FloorRow): [string, Record<string, unknown>] {
    switch (row.op) {
        case 'read': return ['folder_read', { path: row.path }]
        case 'write': return ['folder_write', { path: row.path, text: 'x' }]
        case 'delete': return ['folder_delete', { path: row.path }]
        case 'move': return ['folder_move', { from: row.path, to: row.to }]
        case 'list': return ['folder_list', { dir: row.path }]
        default: return ['folder_search', { query: 'q', path_prefix: row.path }]
    }
}

const textOf = (content: RPCToolCallContent[] | null): string => content === null ? '' : content.map((part) => part.type === 'text' ? part.text : '').join('')
const checkRoots = () => fw.callsOf('folder_check_root')

beforeEach(async () => {
    store = createMemoryByteStore()
    h.store = store
    h.asked.length = 0
    h.answer = 'once'
    resetToolGrantsForTests()
    resetToolAuditForTests()
    resetServerChatGrantsForTests()
    resetFolderConsentForTests()
    fw = installFolderWire('windows')
    // A folder write is previewed before its dialog, so the rows that reach it find these files in the folder.
    new FolderWriteFake(CANON).file('src/main.rs', 'fn main() {}\n').file('a.txt', 'x\n').attach(fw)
    seed()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    await bindFolder('ws1', CANON)
    fw.calls.length = 0
})

afterEach(() => {
    fw.uninstall()
})

describe('step 3 and step 9 around the deny list', () => {
    test('(NR) F4 a read of a denied path is refused deny-list before any dialog or folder command', async () => {
        seed({ v: 1, denyPaths: ['secret'] })
        const steps: ToolStep[] = []

        const result = await call('folder_read', { path: 'secret/x' }, loopFor(steps))

        expect(result).toEqual(denyListedToolContent('folder_read'))
        expect(steps.map((step) => [step.outcome, step.reason])).toEqual([['refused', 'deny-list']])
        expect(h.asked).toHaveLength(0)
        expect(fw.calls).toEqual([])
    })

    test('(NR) F5 a read with consent, a present root and no deny rule is let through with no dialog and one root check', async () => {
        expect(await call('folder_read', { path: 'a.txt' })).toBeNull()

        expect(h.asked).toHaveLength(0)
        expect(checkRoots()).toHaveLength(1)
        expect(fw.calls[0].args).toEqual({ root: CANON })
    })

    test.each([
        ['an unparsable entry', [5]],
        ['1025 entries', Array.from({ length: 1025 }, () => 'x')],
    ])('(NR) F8 with deny-all paths (%s) a list and a search of the whole folder are refused deny-list', async (_label, entries) => {
        seed({ v: 1, denyPaths: entries })
        for (const [name, args] of [['folder_list', {}], ['folder_search', { query: 'needle' }]] as const) {
            const steps: ToolStep[] = []
            expect(await call(name, args, loopFor(steps)), name).toEqual(denyListedToolContent(name))
            expect(steps.map((step) => [step.outcome, step.reason]), name).toEqual([['refused', 'deny-list']])
        }
        expect(h.asked).toHaveLength(0)
        expect(fw.calls).toEqual([])
    })

    test('(NR) F4 a denied tool name is refused before the floor, the dialog and any folder command', async () => {
        seed({ v: 1, denyTools: ['folder_read'] })
        const steps: ToolStep[] = []

        expect(await call('folder_read', { path: 'a.txt' }, loopFor(steps))).toEqual(denyListedToolContent('folder_read'))

        expect(steps.map((step) => step.reason)).toEqual(['deny-list'])
        expect(fw.calls).toEqual([])
    })
})

describe('F11a the floor through the gate', () => {
    test('(NR) the fixture is the shared table', () => {
        expect(rows.length).toBeGreaterThan(80)
        expect(rows.some((row) => row.verdict === 'floor')).toBe(true)
        expect(rows.some((row) => row.verdict === 'ok')).toBe(true)
    })

    test.each(rows.filter((row) => row.verdict === 'floor').map((row) => [`${row.op} ${row.path}${row.to === undefined ? '' : ` -> ${row.to}`}`, row] as const))(
        '(NR) %s is refused floor with the deny-list text, an audit why and no folder command',
        async (_label, row) => {
            const [name, args] = callOf(row)
            const steps: ToolStep[] = []

            const result = await call(name, args, loopFor(steps))

            expect(result).toEqual(denyListedToolContent(name))
            expect(steps.map((step) => [step.outcome, step.reason])).toEqual([['refused', 'floor']])
            expect(h.asked).toHaveLength(0)
            expect(fw.calls).toEqual([])
            await flushAudit()
            expect((await listAudit()).map((entry) => [entry.dec, entry.why])).toEqual([['refused', 'floor']])
        },
    )

    test.each(rows.filter((row) => row.verdict === 'ok').map((row) => [`${row.op} ${row.path}${row.to === undefined ? '' : ` -> ${row.to}`}`, row] as const))(
        '(NR) %s is not refused by the floor',
        async (_label, row) => {
            const [name, args] = callOf(row)
            const steps: ToolStep[] = []

            expect(await call(name, args, loopFor(steps))).toBeNull()

            expect(steps.map((step) => step.reason)).not.toContain('floor')
            expect(steps.map((step) => step.outcome)).not.toContain('refused')
        },
    )

    test('(NR) a missing and an existing floor name are refused alike: the gate never reads the folder', async () => {
        fw.reply = (cmd) => cmd === 'folder_check_root' ? { ok: true } : new RejectWith('not-found')
        const a = await call('folder_read', { path: '.env' })
        fw.reply = (cmd) => cmd === 'folder_check_root' ? { ok: true } : { entries: [], truncated: false }
        const b = await call('folder_read', { path: 'sub/.env' })
        expect(a).toEqual(denyListedToolContent('folder_read'))
        expect(textOf(b)).toBe(textOf(denyListedToolContent('folder_read')))
        expect(fw.calls).toEqual([])
    })

    test('(NR) a floor name is refused when the answer is always and a grant row exists: no answer or grant lifts it', async () => {
        h.answer = 'always'
        await addToolGrant('ws1', FOLDER, 'folder_write')

        expect(await call('folder_write', { path: '.env', text: 'x' })).toEqual(denyListedToolContent('folder_write'))
        expect(await call('folder_edit', { path: 'keys/server.pem', old_text: 'a', new_text: 'b' })).toEqual(denyListedToolContent('folder_edit'))
        expect(h.asked).toHaveLength(0)
        expect(fw.calls).toEqual([])
    })

    test('(NR) the floor refuses an unnormalizable or missing required path and a bad optional one', async () => {
        for (const [name, args] of [
            ['folder_read', { path: '../x' }],
            ['folder_read', {}],
            ['folder_read', { path: 5 }],
            ['folder_write', { path: 'a/', text: 'x' }],
            ['folder_move', { from: 'a.txt' }],
            ['folder_list', { dir: '../x' }],
            ['folder_search', { query: 'q', path_prefix: 'a\\b' }],
        ] as const) {
            const steps: ToolStep[] = []
            expect(await call(name, args, loopFor(steps)), `${name} ${JSON.stringify(args)}`).toEqual(denyListedToolContent(name))
            expect(steps.map((step) => step.reason)).toEqual(['floor'])
        }
        expect(fw.calls).toEqual([])
    })

    test('(NR) an optional directory left out, not a string, or naming the root is the root and is not refused', async () => {
        for (const args of [{}, { dir: '' }, { dir: '/' }, { dir: '.' }, { dir: ['secret'] }, { dir: 5 }]) {
            expect(await call('folder_list', args), JSON.stringify(args)).toBeNull()
        }
    })
})

describe('F12a consent per call', () => {
    test('(NR) a loop whose canon differs from the consent is refused no-folder with no folder command', async () => {
        const steps: ToolStep[] = []

        expect(await call('folder_read', { path: 'a.txt' }, loopFor(steps, 'C:\\work\\other'))).toEqual(refusedToolContent('folder_read'))

        expect(steps.map((step) => [step.outcome, step.reason])).toEqual([['refused', 'no-folder']])
        expect(fw.calls).toEqual([])
    })

    test('(NR) an unbind in the middle of a run refuses the next call no-folder and asks the native side nothing', async () => {
        const loop = loopFor()
        expect(await call('folder_read', { path: 'a.txt' }, loop)).toBeNull()
        expect(checkRoots()).toHaveLength(1)

        expect(await unbindFolder('ws1')).toEqual({ ok: true, persisted: true })
        fw.calls.length = 0
        const steps: ToolStep[] = []
        loop.onStep = (step) => { steps.push(step) }

        expect(await call('folder_read', { path: 'a.txt' }, loop)).toEqual(refusedToolContent('folder_read'))
        expect(steps.map((step) => step.reason)).toEqual(['no-folder'])
        expect(checkRoots()).toEqual([])
    })

    test('(NR) a workspace that never bound a folder is refused no-folder', async () => {
        resetFolderConsentForTests()
        store.files.delete(FOLDER_CONSENT_KEY)
        expect(await call('folder_read', { path: 'a.txt' })).toEqual(refusedToolContent('folder_read'))
        expect(fw.calls).toEqual([])
    })

    test('(CG) a loop with no folder is refused no-folder', async () => {
        const loop = loopFor()
        loop.folder = undefined
        expect(await call('folder_read', { path: 'a.txt' }, loop)).toEqual(refusedToolContent('folder_read'))
        expect(fw.calls).toEqual([])
    })
})

describe('F26a and G-S1 the root check', () => {
    test('(NR) F26a a root the native side cannot find is refused folder-missing with its own text and audit why', async () => {
        fw.reply = (cmd) => cmd === 'folder_check_root' ? new RejectWith('root-missing') : { ok: true }
        const steps: ToolStep[] = []

        const result = await call('folder_read', { path: 'a.txt' }, loopFor(steps))

        expect(result).toEqual(folderMissingToolContent('folder_read'))
        expect(textOf(result)).toBe("Tool folder_read was not run: this workspace's folder can't be found on this computer.")
        expect(steps.map((step) => [step.outcome, step.reason])).toEqual([['refused', 'folder-missing']])
        expect(h.asked).toHaveLength(0)
        await flushAudit()
        expect((await listAudit()).map((entry) => [entry.dec, entry.why])).toEqual([['refused', 'folder-missing']])
    })

    test('(NR) F26a a root the native side no longer consents to is refused no-folder, not folder-missing', async () => {
        fw.reply = (cmd) => cmd === 'folder_check_root' ? new RejectWith('not-consented') : { ok: true }
        const steps: ToolStep[] = []

        expect(await call('folder_read', { path: 'a.txt' }, loopFor(steps))).toEqual(refusedToolContent('folder_read'))

        expect(steps.map((step) => step.reason)).toEqual(['no-folder'])
    })

    test('(NR) F26a a write class is refused folder-missing before the dialog', async () => {
        fw.reply = (cmd) => cmd === 'folder_check_root' ? new RejectWith('root-missing') : { ok: true }
        expect(await call('folder_write', { path: 'a.txt', text: 'x' })).toEqual(folderMissingToolContent('folder_write'))
        expect(h.asked).toHaveLength(0)
    })

    test('(NR) T37 a root inside the sync folder is refused with its own text as a floor refusal, before any card', async () => {
        fw.reply = (cmd) => cmd === 'folder_check_root' ? new RejectWith('sync-folder') : { ok: true }
        const loop = loopFor()
        const steps: ToolStep[] = []
        loop.onStep = (step) => { steps.push(step) }

        for (const [name, args] of [['folder_read', { path: 'a.txt' }], ['folder_write', { path: 'a.txt', text: 'x' }]] as const) {
            expect(textOf(await call(name, args, loop))).toBe('This is the folder the app syncs backups to; it cannot be used by tools. Nothing was done.')
        }

        expect(steps.map((step) => [step.outcome, step.reason])).toEqual([['refused', 'floor'], ['refused', 'floor']])
        expect(h.asked).toHaveLength(0)
        expect(fw.callsOf('folder_read_many')).toEqual([])
        expect(loop.capped).toBe(false)
        await flushAudit()
        expect((await listAudit()).map((entry) => entry.why)).toEqual(['floor', 'floor'])
    })

    test.each([
        ['rejected with a value that is not a code', () => new RejectWith(new Error('boom'))],
        ['rejected with io', () => new RejectWith('io')],
        ['rejected with folder-unsupported', () => new RejectWith('folder-unsupported')],
        ['resolved with null', () => null],
        ['resolved with an empty object', () => ({})],
        ['resolved with ok false', () => ({ ok: false })],
        ['resolved with a string ok', () => ({ ok: 'true' })],
        ['rejected with root-revoked', () => new RejectWith('root-revoked')],
    ])('(NR) G-S1 a root check %s refuses as a folder that cannot be opened, never reads and does not cap the loop', async (_label, answer) => {
        fw.reply = (cmd) => cmd === 'folder_check_root' ? answer() : { ok: true }
        const loop = loopFor()
        const steps: ToolStep[] = []
        loop.onStep = (step) => { steps.push(step) }

        expect(textOf(await call('folder_read', { path: 'a.txt' }, loop))).toBe("Tool folder_read was not run: this workspace's folder can't be opened right now.")

        expect(steps.map((step) => step.reason)).toEqual(['folder-missing'])
        expect(fw.callsOf('folder_read_many')).toEqual([])
        expect(loop.capped).toBe(false)
        await flushAudit()
        expect((await listAudit()).map((entry) => entry.why)).toEqual(['folder-missing'])
    })

    test.each(['root-missing', 'identity-changed'])('(CG) a root check rejected with %s says the folder cannot be found', async (code) => {
        fw.reply = (cmd) => cmd === 'folder_check_root' ? new RejectWith(code) : { ok: true }
        const steps: ToolStep[] = []

        expect(textOf(await call('folder_read', { path: 'a.txt' }, loopFor(steps)))).toBe("Tool folder_read was not run: this workspace's folder can't be found on this computer.")

        expect(steps.map((step) => step.reason)).toEqual(['folder-missing'])
        expect(fw.callsOf('folder_read_many')).toEqual([])
    })
})

describe('F36 and F20a what a refusal records', () => {
    test('(NR) F36 name, class, path, invalid-path and floor refusals record no folder command; a granted read records one root check', async () => {
        seed({ v: 1, denyTools: ['folder_delete'], denyPaths: ['secret'] })
        await call('folder_delete', { path: 'a.txt' })
        await call('folder_read', { path: 'secret/x' })
        await call('folder_read', { path: '../x' })
        await call('folder_read', { path: '.env' })
        await call('folder_move', { from: 'a.txt', to: '.git/HEAD' })
        const unadvertised = loopFor()
        unadvertised.advertised = new Set()
        await call('folder_read', { path: 'a.txt' }, unadvertised)
        expect(fw.calls).toEqual([])

        await call('folder_read', { path: 'a.txt' })
        expect(fw.names()).toEqual(['folder_check_root'])
    })

    test('(NR) F20a no byte of an audit entry carries the canon after refused, covered and asked calls', async () => {
        await call('folder_read', { path: '.env' })
        seed({ v: 1, denyPaths: ['secret'] })
        await call('folder_read', { path: 'secret/x' })
        seed()
        fw.reply = (cmd) => cmd === 'folder_check_root' ? new RejectWith('root-missing') : { ok: true }
        await call('folder_read', { path: 'a.txt' })
        new FolderWriteFake(CANON).file('a.txt', 'x\n').attach(fw)
        await call('folder_read', { path: 'a.txt' })
        await call('folder_write', { path: 'a.txt', text: 'x' })
        await call('folder_read', { path: 'a.txt' }, loopFor([], 'C:\\work\\other'))
        await flushAudit()

        const entries = await listAudit()
        expect(entries.length).toBeGreaterThanOrEqual(5)
        const decoder = new TextDecoder()
        for (const [key, bytes] of store.files) {
            if (key === FOLDER_CONSENT_KEY) {
                continue
            }
            expect(decoder.decode(bytes), key).not.toContain(CANARY)
        }
        expect(JSON.stringify(entries)).not.toContain(CANARY)
    })
})
