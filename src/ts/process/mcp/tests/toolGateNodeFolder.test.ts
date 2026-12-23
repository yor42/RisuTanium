// @vitest-environment happy-dom
/**
 * The gate over an assistant's server folder (Node workspace W2a): the loop's folder is addressed by the scope key
 * `assistant:<uuid>`, and its saved row is honoured only under a live epoch of the folder's switch. Every row here runs with the
 * server's epoch read failing, so no epoch is ever known; the rows with a live epoch are in toolGateNodeTier.test.ts. Everything is
 * the real gate, grants store, allowance and folder client over the stateful write fake; only the consent read answers the scope
 * from the rig's canon.
 *
 * (NR) = new-rule regression. (CG) = compatibility guard: it passes before and after. The W2-T5 rows were reproducers of the closed
 * tier; with the Node tier open they are guards of what stays true without an epoch.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { setNodeFolderSourceForTests } from '../folder/folderBackendNode'
import type { Database } from 'src/ts/storage/database.svelte'
import { advertisedToolKey, folderPolicyWorkspaceIdOf, newToolLoop, type ToolLoopState, type ToolStep } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'
import type { RPCToolCallContent } from '../mcplib'

const SCOPE = 'assistant:0b6f4f3e-1c1d-4f6e-9d51-3c8d2f6a7b10'

const h = vi.hoisted(() => ({
    store: null as import('src/ts/storage/store/contract').ByteStore | null,
    asked: [] as ToolApprovalRequest[],
    answer: 'once' as ToolDecision,
    onAsk: null as (() => void | Promise<void>) | null,
    notices: [] as string[],
    scopeCanon: null as string | null,
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: (text: string) => { h.notices.push(text) } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: ToolApprovalRequest): Promise<ToolDecision> => {
        h.asked.push(request)
        return h.answer
    }),
}))
vi.mock('../folder/folderConsent', async (importOriginal) => {
    const original = await importOriginal<typeof import('../folder/folderConsent')>()
    return {
        ...original,
        hasFolderConsent: async (ws: string, canon: string) => ws === 'assistant:0b6f4f3e-1c1d-4f6e-9d51-3c8d2f6a7b10' ? canon === h.scopeCanon : await original.hasFolderConsent(ws, canon),
        getFolderConsent: async (ws: string) => ws === 'assistant:0b6f4f3e-1c1d-4f6e-9d51-3c8d2f6a7b10' ? h.scopeCanon : await original.getFolderConsent(ws),
    }
})

import { DBState } from 'src/ts/stores.svelte'
import { authorizeToolCall } from '../toolAuthorize'
import { resetToolGrantsForTests } from '../toolGrants'
import { resetServerChatGrantsForTests } from '../serverChatGrants.svelte'
import { flushAudit, listAudit, resetToolAuditForTests } from '../toolAudit'
import { hookWorkspaceIdOf } from '../../utility/workspace/hookEngine'
import { FolderClient } from '../folderclient'
import { settleFolderJournalForTests } from '../folder/folderUndo'
import { createRig, type Rig } from '../folder/tests/folderUndoRig'

const FOLDER = 'internal:folder'
const ALL_TOOLS = ['folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit', 'folder_move', 'folder_delete']
const GRANTS_KEY = 'consent/workspace-tool-grants.json'
const enc = (text: string) => new TextEncoder().encode(text)
const dec = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

let rig: Rig

/** `policy` is the folder's policy workspace: a run's own workspace id, null for a run with none; absent for a desktop folder. */
function loopFor(ws: string, policy: string | null | undefined = ws === SCOPE ? null : undefined): ToolLoopState {
    const loop = newToolLoop(null)
    loop.workspace = ws === SCOPE ? (policy === null || policy === undefined ? null : { id: policy }) : { id: ws }
    loop.folder = policy === undefined ? { workspaceId: ws, canon: rig.canon } : { workspaceId: ws, canon: rig.canon, policyWorkspaceId: policy }
    loop.advertised = new Set(ALL_TOOLS.map((name) => advertisedToolKey(name, FOLDER)))
    return loop
}

async function run(name: string, args: unknown, loop: ToolLoopState): Promise<{ content: RPCToolCallContent[], via: string | null }> {
    let via: string | null = null
    const refusal = await authorizeToolCall(name, args, { mcpURL: FOLDER, toolLoop: loop, onVia: (v) => { via = v } })
    if (refusal) {
        return { content: refusal, via }
    }
    return { content: await new FolderClient().callTool(name, args, { toolLoop: loop }), via }
}

const lastAsked = () => h.asked[h.asked.length - 1]

beforeEach(async () => {
    h.asked.length = 0
    h.answer = 'once'
    h.notices.length = 0
    setPageStorageMode({ kind: 'store2' })
    // The server's epoch read fails: an assistant folder's "always" is never offered nor honoured without an epoch.
    setNodeFolderSourceForTests({ origin: 'http://h', authHeader: async () => 't', fetch: async () => { throw new TypeError('down') } })
    resetToolGrantsForTests()
    resetToolAuditForTests()
    resetServerChatGrantsForTests()
    DBState.db = { utilityWorkspaces: [{ id: 'ws1', name: 'A', createdAt: 1, files: [] }] } as unknown as Database
    rig = createRig(h)
    await rig.bind()
    h.scopeCanon = rig.canon
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(async () => {
    await settleFolderJournalForTests()
    rig.dispose()
    setNodeFolderSourceForTests()
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

describe('W2-T5 the tier of a server-owned scope', () => {
    test('(CG) the card of a change in an assistant scope offers this reply but no saved always without an epoch', async () => {
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'deny'

        await run('folder_write', { path: 'a.txt', text: 'y\n' }, loopFor(SCOPE))

        const view = lastAsked().view
        expect(view?.offerRun).toBe(true)
        expect(view?.offerAlways).toBe(false)
    })

    test('(CG) the same card in a desktop workspace offers always, so the row above is the scope rule and not a setup gap', async () => {
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'deny'

        await run('folder_write', { path: 'a.txt', text: 'y\n' }, loopFor('ws1'))

        expect(lastAsked().view?.offerAlways).toBe(true)
    })

    test('(CG) a saved row planted under the scope, copied from a desktop workspace with no epoch, is not honoured: the card is asked', async () => {
        rig.fake.file('seed.txt', 'seed\n')
        h.answer = 'always'
        await run('folder_write', { path: 'seed.txt', text: 'seed2\n' }, loopFor('ws1'))
        h.answer = 'deny'
        h.asked.length = 0
        const stored = JSON.parse(dec(rig.store.files.get(GRANTS_KEY) ?? enc('{}')))
        stored.grants[SCOPE] = stored.grants.ws1
        rig.store.files.set(GRANTS_KEY, enc(JSON.stringify(stored)))

        const planted = await run('folder_write', { path: 'n.txt', text: 'n\n' }, loopFor(SCOPE))
        const honoured = await run('folder_write', { path: 'm.txt', text: 'm\n' }, loopFor('ws1'))

        expect(honoured.via).toBe('grant')
        expect(planted.via).not.toBe('grant')
        expect(h.asked).toHaveLength(1)
        expect(rig.fake.dump().files['n.txt']).toBeUndefined()
    })

    test('(CG) this reply still covers the next change of an assistant-scope run without an epoch', async () => {
        rig.fake.file('a.txt', 'x\n')
        const loop = loopFor(SCOPE)
        h.answer = 'run'
        await run('folder_write', { path: 'a.txt', text: 'y\n' }, loop)
        h.answer = 'deny'

        const second = await run('folder_write', { path: 'b.txt', text: 'new\n' }, loop)

        expect(second.via).toBe('run')
        expect(h.asked).toHaveLength(1)
    })
})

describe('W2-T18 the policy view of a server-owned scope', () => {
    const textOf = (content: RPCToolCallContent[]): string => content.map((part) => part.type === 'text' ? part.text : '').join('')
    const namesOf = (content: RPCToolCallContent[]): string[] => (JSON.parse(textOf(content)) as { entries: { name: string }[] }).entries.map((entry) => entry.name).sort()

    beforeEach(() => {
        DBState.db = { utilityWorkspaces: [{ id: 'ws1', name: 'A', createdAt: 1, config: { v: 1, denyPaths: ['secret'] }, files: [] }] } as unknown as Database
    })

    async function gate(name: string, args: unknown, loop: ToolLoopState): Promise<{ refused: boolean, reason: string | undefined }> {
        const steps: ToolStep[] = []
        loop.onStep = (step) => { steps.push(step) }
        const refusal = await authorizeToolCall(name, args, { mcpURL: FOLDER, toolLoop: loop })
        return { refused: refusal !== null, reason: steps.find((step) => step.outcome === 'refused')?.reason }
    }

    test('(NR) with a run workspace the scope folder is judged by that workspace: its deny rule refuses a path, a free path is asked', async () => {
        rig.fake.file('a.txt', 'x\n').file('secret/k.txt', 'x\n')
        h.answer = 'deny'
        expect(await gate('folder_write', { path: 'secret/k.txt', text: 'y\n' }, loopFor(SCOPE, 'ws1'))).toEqual({ refused: true, reason: 'deny-list' })
        expect(h.asked).toHaveLength(0)
        const free = await gate('folder_write', { path: 'a.txt', text: 'y\n' }, loopFor(SCOPE, 'ws1'))
        expect(free.reason).not.toBe('deny-list')
        expect(h.asked).toHaveLength(1)
    })

    test('(NR) with no run workspace no deny rule applies to the scope folder', async () => {
        rig.fake.file('secret/k.txt', 'x\n')
        h.answer = 'deny'
        const result = await gate('folder_write', { path: 'secret/k.txt', text: 'y\n' }, loopFor(SCOPE, null))
        expect(result.reason).not.toBe('deny-list')
        expect(h.asked).toHaveLength(1)
    })

    test('(CG) a desktop folder with no policy field is judged by its own workspace', async () => {
        rig.fake.file('secret/k.txt', 'x\n')
        expect(await gate('folder_write', { path: 'secret/k.txt', text: 'y\n' }, loopFor('ws1'))).toEqual({ refused: true, reason: 'deny-list' })
    })

    test('(NR) the folder client hides a denied name for the run workspace and hides nothing for a run without one', async () => {
        const inner = rig.fw.reply
        rig.fw.reply = (cmd, args, options) => cmd === 'folder_list'
            ? { entries: [{ name: 'a.txt', kind: 'file', size: 1 }, { name: 'secret', kind: 'dir', size: 0 }], truncated: false }
            : inner(cmd, args, options)
        expect(namesOf(await new FolderClient().callTool('folder_list', {}, { toolLoop: loopFor(SCOPE, 'ws1') }))).toEqual(['a.txt'])
        expect(namesOf(await new FolderClient().callTool('folder_list', {}, { toolLoop: loopFor(SCOPE, null) }))).toEqual(['a.txt', 'secret'])
        expect(namesOf(await new FolderClient().callTool('folder_list', {}, { toolLoop: loopFor('ws1') }))).toEqual(['a.txt'])
    })

    test('(NR) the policy workspace of a folder: absent means its own workspace, null means none, a value is that value', () => {
        expect(folderPolicyWorkspaceIdOf({ workspaceId: 'w', canon: 'c' })).toBe('w')
        expect(folderPolicyWorkspaceIdOf({ workspaceId: SCOPE, canon: 'c', policyWorkspaceId: null })).toBeUndefined()
        expect(folderPolicyWorkspaceIdOf({ workspaceId: SCOPE, canon: 'c', policyWorkspaceId: 'ws1' })).toBe('ws1')
        expect(hookWorkspaceIdOf(FOLDER, loopFor('ws1'))).toBe('ws1')
        expect(hookWorkspaceIdOf(FOLDER, loopFor(SCOPE, null))).toBeUndefined()
        expect(hookWorkspaceIdOf(FOLDER, loopFor(SCOPE, 'ws1'))).toBe('ws1')
        expect(hookWorkspaceIdOf(FOLDER, newToolLoop(null))).toBeUndefined()
    })
})

describe('W2-T20 the audit and the ceiling name the scope key', () => {
    test('(NR) an asked call of a scope run is audited under the scope key, not the canon', async () => {
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'once'
        await run('folder_write', { path: 'a.txt', text: 'y\n' }, loopFor(SCOPE))
        await flushAudit()
        const entries = (await listAudit()) as unknown as { ws: string | null, dec: string }[]
        expect(entries.length).toBeGreaterThan(0)
        expect(entries.every((entry) => entry.ws === SCOPE)).toBe(true)
    })
})

describe('W2-T5 the tier test is the address module', () => {
    test('(CG) a workspace id that merely starts with assistant: is not a scope key, so its tier stays open', async () => {
        const odd = 'assistant:not-a-uuid'
        await (await import('../folder/folderConsent')).unbindFolder('ws1')
        await rig.bind(odd)
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'deny'
        await run('folder_write', { path: 'a.txt', text: 'y\n' }, loopFor(odd, null))
        expect(lastAsked().view?.offerAlways).toBe(true)
    })

    test('(CG) a saved always row of such an id is read and honoured, since its tier is open', async () => {
        const odd = 'assistant:not-a-uuid'
        await (await import('../folder/folderConsent')).unbindFolder('ws1')
        await rig.bind(odd)
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'always'
        await run('folder_write', { path: 'a.txt', text: 'y\n' }, loopFor(odd, null))
        h.answer = 'deny'
        h.asked.length = 0
        const covered = await run('folder_write', { path: 'n.txt', text: 'n\n' }, loopFor(odd, null))
        expect(covered.via).toBe('grant')
        expect(h.asked).toHaveLength(0)
    })
})
