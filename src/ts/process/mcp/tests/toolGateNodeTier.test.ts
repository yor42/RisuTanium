// @vitest-environment happy-dom
/**
 * The saved "always" of an assistant's server folder at the gate (Node workspace S3b-1b): the file-changes row is looked up and
 * offered only under the epoch the server reports now (`fs/bound`, read once per call and once more after the save), a null
 * epoch is never honoured, and the delete slot opens exactly as it does on the desktop. Everything is the real gate, grants store,
 * allowance, journal and folder client over the stateful write fake; the server's answer is the fetch seam, shaped as the real
 * `bound()` answer, and rows come from the real dialog answer.
 *
 * (RR) = regression reproducer: it fails on the base, whose gate keeps the assistant scope's tier closed. (NR) = new rule.
 * (CG) = compatibility guard: it may pass before and after.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { Database } from 'src/ts/storage/database.svelte'
import { advertisedToolKey, newToolLoop, type ToolLoopState } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'
import type { RPCToolCallContent } from '../mcplib'

const SCOPE = 'assistant:0b6f4f3e-1c1d-4f6e-9d51-3c8d2f6a7b10'
const ASSISTANT = '0b6f4f3e-1c1d-4f6e-9d51-3c8d2f6a7b10'

const h = vi.hoisted(() => ({
    store: null as import('src/ts/storage/store/contract').ByteStore | null,
    asked: [] as ToolApprovalRequest[],
    answer: 'once' as ToolDecision,
    notices: [] as string[],
    scopeCanon: null as string | null,
    /** Successive answers of `fs/bound`, the last repeating: an epoch, null for the folder off, 'fail' for a failed request. */
    epochs: [] as Array<string | null | 'fail'>,
    epochReads: 0,
    readThrows: false,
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
vi.mock('../../utility/nodeWorkspace/nodeWorkspace', async (importOriginal) => {
    const original = await importOriginal<typeof import('../../utility/nodeWorkspace/nodeWorkspace')>()
    return {
        ...original,
        readNodeWorkspaceEpoch: async (id: string) => {
            if (h.readThrows) {
                throw new Error('the epoch module failed')
            }
            return await original.readNodeWorkspaceEpoch(id)
        },
    }
})

import { DBState } from 'src/ts/stores.svelte'
import { authorizeToolCall } from '../toolAuthorize'
import { addFolderTierGrant, listToolGrants, resetToolGrantsForTests } from '../toolGrants'
import { resetServerChatGrantsForTests } from '../serverChatGrants.svelte'
import { flushAudit, listAudit, resetToolAuditForTests } from '../toolAudit'
import { FolderClient } from '../folderclient'
import { setNodeFolderSourceForTests } from '../folder/folderBackendNode'
import { folderRootKey, settleFolderJournalForTests } from '../folder/folderUndo'
import { FOLDER_DELETE_SWITCH_KEY, resetFolderDeleteSwitchForTests } from '../folder/folderDeleteSwitch'
import { createRig, type Rig } from '../folder/tests/folderUndoRig'

const FOLDER = 'internal:folder'
const ALL_TOOLS = ['folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit', 'folder_move', 'folder_delete']
const GRANTS_KEY = 'consent/workspace-tool-grants.json'
const E1 = '1'.repeat(32)
const E2 = '2'.repeat(32)
const SWITCH_EPOCH = '0123456789abcdef0123456789abcdef'
const enc = (text: string) => new TextEncoder().encode(text)
const dec = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

let rig: Rig

function loopFor(ws: string): ToolLoopState {
    const loop = newToolLoop(null)
    loop.workspace = ws === SCOPE ? null : { id: ws }
    loop.folder = ws === SCOPE ? { workspaceId: ws, canon: rig.canon, policyWorkspaceId: null } : { workspaceId: ws, canon: rig.canon }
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

const textOf = (content: RPCToolCallContent[]): string => content.map((part) => part.type === 'text' ? part.text : '').join('')
const lastAsked = () => h.asked[h.asked.length - 1]

/** The server's `fs/bound` answers in the shape of the real `bound()`: `{ ok, on, epochs }`. */
function serveEpochs(...answers: Array<string | null | 'fail'>): void {
    h.epochs = answers
    h.epochReads = 0
}

function storedGrants(): { grants: Record<string, Record<string, Record<string, Record<string, unknown>>>> } {
    return JSON.parse(dec(rig.store.files.get(GRANTS_KEY) ?? enc('{"v":2,"grants":{}}')))
}

const fileRow = () => storedGrants().grants[SCOPE]?.[FOLDER]?.['folder-write']
const deleteRow = () => storedGrants().grants[SCOPE]?.[FOLDER]?.['folder-delete']

async function auditDecisions(): Promise<string[]> {
    await flushAudit()
    return ((await listAudit()) as unknown as { dec: string }[]).map((entry) => entry.dec)
}

beforeEach(async () => {
    h.asked.length = 0
    h.answer = 'once'
    h.notices.length = 0
    h.readThrows = false
    serveEpochs(E1)
    setPageStorageMode({ kind: 'store2' })
    setNodeFolderSourceForTests({
        origin: 'http://h',
        authHeader: async () => 't',
        fetch: async (url) => {
            if (!url.endsWith('/api/workspace/fs/bound')) {
                return new Response('{}', { status: 404 })
            }
            const answer = h.epochs[Math.min(h.epochReads++, h.epochs.length - 1)]
            if (answer === 'fail') {
                throw new TypeError('down')
            }
            return new Response(JSON.stringify({ ok: true, on: answer === null ? [] : [ASSISTANT], epochs: answer === null ? {} : { [ASSISTANT]: answer } }), { status: 200 })
        },
    })
    resetToolGrantsForTests()
    resetToolAuditForTests()
    resetServerChatGrantsForTests()
    resetFolderDeleteSwitchForTests()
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

describe('T3b-20 (1) this reply with no row', () => {
    test('(RR) a change in an assistant folder offers this reply and always, flags the card, and "run" covers the next change', async () => {
        rig.fake.file('a.txt', 'x\n')
        const loop = loopFor(SCOPE)
        h.answer = 'run'

        await run('folder_write', { path: 'a.txt', text: 'y\n' }, loop)

        expect(lastAsked().view).toMatchObject({ offerRun: true, offerAlways: true, runClass: 'folder-write', assistantFolder: true })
        h.answer = 'deny'
        const second = await run('folder_write', { path: 'b.txt', text: 'new\n' }, loop)
        expect(second.via).toBe('run')
        expect(h.asked).toHaveLength(1)
    })
})

describe('T3b-20 (2) always needs a live epoch', () => {
    test.each([
        ['the folder switch is off', [null]],
        ['the read fails', ['fail']],
    ] as Array<[string, Array<string | null | 'fail'>]>)('(CG) %s: this reply is offered, always is not, and an always answer is denied and writes nothing (passes before and after; kills a K8 that offers always without an epoch)', async (_label, answers) => {
        serveEpochs(...answers)
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'always'

        const result = await run('folder_write', { path: 'a.txt', text: 'y\n' }, loopFor(SCOPE))

        expect(lastAsked().view).toMatchObject({ offerRun: true, offerAlways: false })
        expect(textOf(result.content)).toContain('Denied by the user')
        expect(fileRow()).toBeUndefined()
        expect(rig.store.files.has(GRANTS_KEY)).toBe(false)
        expect(rig.fake.dump().files['a.txt']?.text).toBe('x\n')
    })

    test('(NR) a rejecting epoch read is no epoch: always is not offered and the gate still asks', async () => {
        h.readThrows = true
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'deny'

        await run('folder_write', { path: 'a.txt', text: 'y\n' }, loopFor(SCOPE))

        expect(lastAsked().view).toMatchObject({ offerRun: true, offerAlways: false })
    })
})

describe('T3b-20 (3) the stamp and the re-read after the save', () => {
    test('(NR) an epoch that moves between the call and the save stamps the call\'s epoch, audits once, and the row never covers', async () => {
        serveEpochs(E1, E2)
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'always'

        const first = await run('folder_write', { path: 'a.txt', text: 'y\n' }, loopFor(SCOPE))

        expect(fileRow()).toMatchObject({ epoch: E1 })
        expect(textOf(first.content)).not.toContain('Denied')
        const decisions = await auditDecisions()
        expect(decisions).toContain('once')
        expect(decisions).not.toContain('always')
        h.answer = 'deny'
        h.asked.length = 0
        const next = await run('folder_write', { path: 'n.txt', text: 'n\n' }, loopFor(SCOPE))
        expect(next.via).not.toBe('grant')
        expect(h.asked).toHaveLength(1)
    })

    test('(NR) a failed re-read counts as a different epoch: the answer is a single approval', async () => {
        serveEpochs(E1, 'fail')
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'always'

        await run('folder_write', { path: 'a.txt', text: 'y\n' }, loopFor(SCOPE))

        const decisions = await auditDecisions()
        expect(decisions).toContain('once')
        expect(decisions).not.toContain('always')
    })

    test('(NR) an unchanged epoch makes the answer an always', async () => {
        serveEpochs(E1)
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'always'

        await run('folder_write', { path: 'a.txt', text: 'y\n' }, loopFor(SCOPE))

        expect(fileRow()).toMatchObject({ cap: 'folder-write', epoch: E1 })
        expect(await auditDecisions()).toContain('always')
    })
})

describe('T3b-20 (4) the row is honoured under its epoch only', () => {
    async function saveRow(): Promise<void> {
        serveEpochs(E1)
        rig.fake.file('seed.txt', 'seed\n')
        h.answer = 'always'
        await run('folder_write', { path: 'seed.txt', text: 'seed2\n' }, loopFor(SCOPE))
        h.answer = 'deny'
        h.asked.length = 0
        expect(fileRow()).toMatchObject({ epoch: E1 })
    }

    test('(NR) a row of the current epoch covers the next change with no card', async () => {
        await saveRow()

        const covered = await run('folder_write', { path: 'n.txt', text: 'n\n' }, loopFor(SCOPE))

        expect(covered.via).toBe('grant')
        expect(h.asked).toHaveLength(0)
    })

    test('(NR) a row of another epoch is stale, audited once, and the card is asked', async () => {
        await saveRow()
        serveEpochs(E2)

        const first = await run('folder_write', { path: 'n.txt', text: 'n\n' }, loopFor(SCOPE))
        const second = await run('folder_write', { path: 'm.txt', text: 'm\n' }, loopFor(SCOPE))

        expect(first.via).not.toBe('grant')
        expect(second.via).not.toBe('grant')
        expect(h.asked).toHaveLength(2)
        expect((await auditDecisions()).filter((entry) => entry === 'expired')).toHaveLength(1)
    })

    test('(NR) a null epoch looks nothing up: the card is asked and no stale entry is audited', async () => {
        await saveRow()
        serveEpochs(null)

        const result = await run('folder_write', { path: 'n.txt', text: 'n\n' }, loopFor(SCOPE))

        expect(result.via).not.toBe('grant')
        expect(h.asked).toHaveLength(1)
        expect(await auditDecisions()).not.toContain('expired')
    })

    test('(NR) a failed read looks nothing up either', async () => {
        await saveRow()
        serveEpochs('fail')

        const result = await run('folder_write', { path: 'n.txt', text: 'n\n' }, loopFor(SCOPE))

        expect(result.via).not.toBe('grant')
        expect(await auditDecisions()).not.toContain('expired')
    })

    test('(NR) a row planted without an epoch, or copied from a desktop workspace, is not honoured', async () => {
        await saveRow()
        const stored = storedGrants()
        delete stored.grants[SCOPE][FOLDER]['folder-write'].epoch
        rig.store.files.set(GRANTS_KEY, enc(JSON.stringify(stored)))
        resetToolGrantsForTests()

        const result = await run('folder_write', { path: 'n.txt', text: 'n\n' }, loopFor(SCOPE))

        expect(result.via).not.toBe('grant')
        expect(h.asked).toHaveLength(1)
    })

    test('(NR) a row given for another folder of the same scope is not honoured', async () => {
        serveEpochs(E1)
        expect(await addFolderTierGrant(SCOPE, await folderRootKey('node-workspace:' + ASSISTANT), 'folder-write', E1)).toBe(true)

        const result = await run('folder_write', { path: 'n.txt', text: 'n\n' }, loopFor(SCOPE))

        expect(result.via).not.toBe('grant')
        expect((await listToolGrants()).find((row) => row.workspaceId === SCOPE)?.epoch).toBe(E1)
    })
})

describe('T3b-20 (5) the delete slot', () => {
    const switchOn = () => rig.store.files.set(FOLDER_DELETE_SWITCH_KEY, enc(JSON.stringify({ v: 1, on: true, epoch: SWITCH_EPOCH })))

    test('(RR) with the delete switch on a delete offers this reply and always, and the row carries the switch epoch, not the folder\'s', async () => {
        switchOn()
        serveEpochs(E1)
        rig.fake.file('seed.txt', 'seed\n')
        h.answer = 'always'

        await run('folder_delete', { path: 'seed.txt' }, loopFor(SCOPE))

        expect(lastAsked().view).toMatchObject({ offerRun: true, offerAlways: true, runClass: 'folder-delete' })
        expect(deleteRow()).toMatchObject({ cap: 'folder-delete', epoch: SWITCH_EPOCH })
        h.answer = 'deny'
        h.asked.length = 0
        rig.fake.file('b.txt', 'b\n')
        const covered = await run('folder_delete', { path: 'b.txt' }, loopFor(SCOPE))
        expect(covered.via).toBe('grant')
        expect(h.asked).toHaveLength(0)
    })

    test('(RR) the delete does not need the folder\'s epoch: with the folder read failing it still offers always', async () => {
        switchOn()
        serveEpochs('fail')
        rig.fake.file('seed.txt', 'seed\n')
        h.answer = 'deny'

        await run('folder_delete', { path: 'seed.txt' }, loopFor(SCOPE))

        expect(lastAsked().view).toMatchObject({ offerRun: true, offerAlways: true })
    })

    test('(CG) with the switch off a delete asks the base card: nothing offered (passes before and after)', async () => {
        rig.fake.file('seed.txt', 'seed\n')
        h.answer = 'deny'

        await run('folder_delete', { path: 'seed.txt' }, loopFor(SCOPE))

        expect(lastAsked().view?.offerAlways).toBe(false)
        expect(lastAsked().view?.offerRun).toBeUndefined()
    })
})

describe('T3b-20 (6) the desktop is unchanged', () => {
    test('(CG) a desktop workspace offers always and sends no fs/bound request (passes before and after)', async () => {
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'always'

        await run('folder_write', { path: 'a.txt', text: 'y\n' }, loopFor('ws1'))

        expect(lastAsked().view?.offerAlways).toBe(true)
        expect(lastAsked().view?.assistantFolder).toBeUndefined()
        expect(Object.keys(storedGrants().grants.ws1[FOLDER]['folder-write']).sort()).toEqual(['at', 'cap', 'exp', 'root'])
        expect(h.epochReads).toBe(0)
    })

    test('(CG) a desktop row with a stray epoch is not honoured (passes before and after)', async () => {
        rig.fake.file('a.txt', 'x\n')
        h.answer = 'always'
        await run('folder_write', { path: 'a.txt', text: 'y\n' }, loopFor('ws1'))
        const stored = storedGrants()
        stored.grants.ws1[FOLDER]['folder-write'].epoch = E1
        rig.store.files.set(GRANTS_KEY, enc(JSON.stringify(stored)))
        resetToolGrantsForTests()
        h.answer = 'deny'
        h.asked.length = 0

        const result = await run('folder_write', { path: 'n.txt', text: 'n\n' }, loopFor('ws1'))

        expect(result.via).not.toBe('grant')
        expect(h.asked).toHaveLength(1)
    })
})
