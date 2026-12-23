// @vitest-environment node
/**
 * The page API of the server's assistant workspaces: the list, the switch, the delete and the restore clear, over the real
 * `server/node/server.cjs` where it can answer and over the fetch seam for the statuses it never produces. Grants are the
 * real writer over a memory byte store. (NR) = new-rule regression: each row fails on the base, which has no page API.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { startNodeServer, type NodeServerFixture } from 'src/ts/storage/tests/nodeServerFixture'
import { createMemoryByteStore } from '../../../files/tests/memoryByteStore'
import type { NodeFolderSource } from '../../../mcp/folder/folderBackendNode'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    mode: 'real' as 'real' | 'false' | 'throw',
    log: [] as string[],
    db: { utilityAssistants: [] as unknown[] },
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: h.db }, selIdState: { selId: 0 } }))
vi.mock('src/lang', () => ({ language: {} }))
vi.mock('../../../mcp/toolGrants', async (importOriginal) => {
    const real = await importOriginal<typeof import('../../../mcp/toolGrants')>()
    return {
        ...real,
        removeFolderTierGrant: async (id: string): Promise<boolean> => {
            h.log.push('take-back')
            if (h.mode === 'throw') {
                throw new Error('boom')
            }
            return h.mode === 'false' ? false : real.removeFolderTierGrant(id)
        },
    }
})

import { FOLDER_DELETE_KEY, FOLDER_TIER_KEY } from '../../../mcp/folder/folderTier'
import { addFolderTierGrant, listToolGrants, lookupFolderTierGrant } from '../../../mcp/toolGrants'
import { allowanceClasses, allowanceKey, grantAllowance } from '../../../mcp/toolAllowance.svelte'
import { newToolLoop, type ToolLoopState } from '../../../request/toolLoop'
import { clearWorkspaceSwitchesForRestore,deleteWorkspace, readWorkspaces, setSwitch } from '../nodeWorkspace'

const X = 'aaaaaaaa-1111-4111-8111-11111111111a'
const SCOPE_X = `assistant:${X}`
const ROOT_KEY = 'a'.repeat(64)
const EPOCH = 'b'.repeat(32)

let fixture: NodeServerFixture

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status })
}

function realSource(): NodeFolderSource {
    return {
        origin: fixture.baseUrl,
        authHeader: () => fixture.authHeader(),
        fetch: async (url, init) => {
            h.log.push(`${init.method} ${url.slice(fixture.baseUrl.length)} ${String(init.body ?? '')}`.trim())
            return await fetch(url, init)
        },
    }
}

/** A server that answers `answer()` to every request and records what was asked. */
function seam(answer: () => Response | Promise<Response>): NodeFolderSource {
    return {
        origin: 'http://h',
        authHeader: async () => 't',
        fetch: async (url, init) => {
            h.log.push(`${init.method} ${url.slice('http://h'.length)} ${String(init.body ?? '')}`.trim())
            return await answer()
        },
    }
}

function network(): never {
    throw new TypeError('down')
}

function addAssistant(id: string): void {
    h.db.utilityAssistants.push({ v: 1, id, presetId: 'p1' })
}

beforeAll(async () => {
    fixture = await startNodeServer()
}, 60_000)

afterAll(async () => {
    await fixture?.stop()
})

beforeEach(() => {
    h.store = createMemoryByteStore()
    h.mode = 'real'
    h.log.length = 0
    h.db.utilityAssistants.length = 0
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('T-API1 readWorkspaces', () => {
    test('(NR) a real server lists a switched-on folder with its counts and the names that are not workspaces', async () => {
        addAssistant(X)
        expect(await setSwitch(X, true, realSource())).toEqual({ ok: true })
        const listed = await readWorkspaces(realSource())
        expect(listed.ok && listed.root).toBe(true)
        if (listed.ok && listed.root) {
            expect(listed.folders).toContainEqual({ id: X, on: true, files: 0, bytes: 0 })
            expect(Array.isArray(listed.unknown)).toBe(true)
        }
        expect(await setSwitch(X, false, realSource())).toEqual({ ok: true })
        const after = await readWorkspaces(realSource())
        expect(after.ok && after.root && after.folders.find((folder) => folder.id === X)?.on).toBe(false)
    })

    test('(NR) a refused root lists only the switches that are on', async () => {
        const listed = await readWorkspaces(seam(() => json({ root: false, folders: [{ id: X, on: true }] })))
        expect(listed).toEqual({ ok: true, root: false, ids: [X] })
    })

    test('(NR) a null count is kept and unknown names are returned', async () => {
        const listed = await readWorkspaces(seam(() => json({ root: true, maxBytes: 1, maxFiles: 1, folders: [{ id: X, on: false, files: null, bytes: null }], unknown: ['.rt-probe-ab'] })))
        expect(listed).toEqual({ ok: true, root: true, folders: [{ id: X, on: false, files: null, bytes: null }], unknown: ['.rt-probe-ab'] })
    })

    test.each([
        ['an uppercase id', { root: true, folders: [{ id: X.toUpperCase(), on: true, files: 0, bytes: 0 }], unknown: [] }],
        ['an `on` that is not a boolean', { root: true, folders: [{ id: X, on: 'yes', files: 0, bytes: 0 }], unknown: [] }],
        ['a negative count', { root: true, folders: [{ id: X, on: true, files: -1, bytes: 0 }], unknown: [] }],
        ['a fractional count', { root: true, folders: [{ id: X, on: true, files: 1.5, bytes: 0 }], unknown: [] }],
        ['a missing count', { root: true, folders: [{ id: X, on: true }], unknown: [] }],
        ['an `unknown` that is not a list of strings', { root: true, folders: [], unknown: [1] }],
        ['no `unknown`', { root: true, folders: [] }],
        ['a `root` that is neither true nor false', { root: 1, folders: [], unknown: [] }],
        ['folders that are not a list', { root: true, folders: {}, unknown: [] }],
    ])('(NR) %s is not read', async (_label, body) => {
        expect(await readWorkspaces(seam(() => json(body)))).toEqual({ ok: false })
    })

    test('(NR) a 500, a network failure and a body that is not json are not read', async () => {
        expect(await readWorkspaces(seam(() => json({ ok: false, code: 'workspace-io' }, 500)))).toEqual({ ok: false })
        expect(await readWorkspaces(seam(network))).toEqual({ ok: false })
        expect(await readWorkspaces(seam(() => new Response('x', { status: 200 })))).toEqual({ ok: false })
    })
})

describe('T-API2 switching off takes back the saved approvals (security)', () => {
    async function givenRows(): Promise<ToolLoopState> {
        expect(await addFolderTierGrant(SCOPE_X, ROOT_KEY, FOLDER_TIER_KEY, EPOCH)).toBe(true)
        expect(await addFolderTierGrant(SCOPE_X, ROOT_KEY, FOLDER_DELETE_KEY, EPOCH)).toBe(true)
        expect(await lookupFolderTierGrant(SCOPE_X, ROOT_KEY, FOLDER_TIER_KEY, EPOCH)).toBe('active')
        const loop = newToolLoop(null)
        grantAllowance(loop, allowanceKey(SCOPE_X, 'folder-write', 'internal:folder'))
        expect(allowanceClasses(loop)).toEqual(['folder-write'])
        return loop
    }

    test('(NR) after the server accepts the switch off both rows are gone, and the take-back follows the request', async () => {
        addAssistant(X)
        const loop = await givenRows()
        h.log.length = 0
        expect(await setSwitch(X, false, realSource())).toEqual({ ok: true })
        expect(allowanceClasses(loop)).toEqual([])
        expect(h.log.map((line) => line.split(' ').slice(0, 2).join(' '))).toEqual([`PUT /api/workspace/${X}/switch`, 'take-back'])
        expect(await lookupFolderTierGrant(SCOPE_X, ROOT_KEY, FOLDER_TIER_KEY, EPOCH)).toBe('none')
        expect(await lookupFolderTierGrant(SCOPE_X, ROOT_KEY, FOLDER_DELETE_KEY, EPOCH)).toBe('none')
        expect((await listToolGrants()).some((row) => row.workspaceId === SCOPE_X)).toBe(false)
    })

    test('(NR) a failed switch off takes nothing back', async () => {
        addAssistant(X)
        await givenRows()
        h.log.length = 0
        expect(await setSwitch(X, false, seam(() => json({ ok: false }, 500)))).toEqual({ ok: false, reason: 'failed' })
        expect(h.log.some((line) => line === 'take-back')).toBe(false)
        expect(await lookupFolderTierGrant(SCOPE_X, ROOT_KEY, FOLDER_TIER_KEY, EPOCH)).toBe('active')
    })

    test.each(['false', 'throw'] as const)('(NR) a take-back that %ss is logged and the switch stays off', async (mode) => {
        addAssistant(X)
        h.mode = mode
        expect(await setSwitch(X, false, seam(() => json({ ok: true, on: false })))).toEqual({ ok: true })
        expect(h.log).toContain('take-back')
        expect(console.warn).toHaveBeenCalled()
        for (const call of vi.mocked(console.warn).mock.calls) {
            expect(JSON.stringify(call)).not.toContain(X)
        }
    })
})

describe('T-API3 switching on and the server refusals', () => {
    test('(NR) an assistant that is being deleted or unknown is refused without a request', async () => {
        const source = seam(() => json({ ok: true, on: true }))
        expect(await setSwitch(X, true, source)).toEqual({ ok: false, reason: 'failed' })
        expect(h.log).toEqual([])
    })

    test('(NR) an id that is not a lowercase uuid sends nothing', async () => {
        expect(await setSwitch('nope', true, seam(() => json({ ok: true })))).toEqual({ ok: false, reason: 'failed' })
        expect(await setSwitch(X.toUpperCase(), false, seam(() => json({ ok: true })))).toEqual({ ok: false, reason: 'failed' })
        expect(h.log).toEqual([])
    })

    test.each([['root-refused'], ['state-unreadable']])('(NR) a 409 %s is a server refusal', async (code) => {
        addAssistant(X)
        expect(await setSwitch(X, true, seam(() => json({ ok: false, code }, 409)))).toEqual({ ok: false, reason: 'server' })
    })

    test('(NR) another failure and a network failure are plain failures', async () => {
        addAssistant(X)
        expect(await setSwitch(X, true, seam(() => json({}, 500)))).toEqual({ ok: false, reason: 'failed' })
        expect(await setSwitch(X, true, seam(() => json({ ok: false, code: 'other' }, 409)))).toEqual({ ok: false, reason: 'failed' })
        expect(await setSwitch(X, true, seam(network))).toEqual({ ok: false, reason: 'failed' })
    })
})

describe('T-API4 deleteWorkspace', () => {
    test('(NR) a real server removes the folder and answers removed', async () => {
        addAssistant(X)
        expect(await setSwitch(X, true, realSource())).toEqual({ ok: true })
        expect(await deleteWorkspace(X, realSource())).toEqual({ ok: true, folder: 'removed' })
    })

    test('(NR) a server whose root is refused keeps the folder and still answers ok', async () => {
        const refused = await startNodeServer({ env: { RISU_WORKSPACE_ROOT: 'save/__exports' } })
        try {
            const source: NodeFolderSource = { origin: refused.baseUrl, authHeader: () => refused.authHeader() }
            expect(await deleteWorkspace(X, source)).toEqual({ ok: true, folder: 'kept' })
        } finally {
            await refused.stop()
        }
    }, 60_000)

    test('(NR) any 2xx continues: an empty body or an unknown folder word is kept, never thrown', async () => {
        expect(await deleteWorkspace(X, seam(() => json({})))).toEqual({ ok: true, folder: 'kept' })
        expect(await deleteWorkspace(X, seam(() => json({ folder: 'x' })))).toEqual({ ok: true, folder: 'kept' })
        expect(await deleteWorkspace(X, seam(() => new Response(null, { status: 204 })))).toEqual({ ok: true, folder: 'kept' })
        expect(await deleteWorkspace(X, seam(() => json({ ok: true, folder: 'removed' })))).toEqual({ ok: true, folder: 'removed' })
    })

    test('(NR) a 404 is an absent route; 500 and a network failure fail with their detail', async () => {
        expect(await deleteWorkspace(X, seam(() => json({}, 404)))).toEqual({ ok: true, folder: 'absent-route' })
        expect(await deleteWorkspace(X, seam(() => json({}, 500)))).toEqual({ ok: false, detail: '500' })
        expect(await deleteWorkspace(X, seam(() => json({}, 409)))).toEqual({ ok: false, detail: '409' })
        expect(await deleteWorkspace(X, seam(network))).toEqual({ ok: false, detail: 'network' })
    })
})

describe('the restore clear', () => {
    test('(NR) a real server switches every folder off and counts them', async () => {
        addAssistant(X)
        expect(await setSwitch(X, true, realSource())).toEqual({ ok: true })
        expect(await clearWorkspaceSwitchesForRestore(realSource())).toEqual({ ok: true, off: 1 })
        const listed = await readWorkspaces(realSource())
        expect(listed.ok && listed.root && listed.folders.every((folder) => !folder.on)).toBe(true)
        expect(await clearWorkspaceSwitchesForRestore(realSource())).toEqual({ ok: true, off: 0 })
    })

    test('(NR) a missing route is `off` 0; every other answer that is not a whole count is a failure', async () => {
        expect(await clearWorkspaceSwitchesForRestore(seam(() => json({}, 404)))).toEqual({ ok: true, off: 0 })
        for (const status of [500, 409, 401]) {
            expect(await clearWorkspaceSwitchesForRestore(seam(() => json({}, status)))).toEqual({ ok: false, detail: `workspace_restore_clear: ${status}` })
        }
        expect(await clearWorkspaceSwitchesForRestore(seam(network))).toEqual({ ok: false, detail: 'workspace_restore_clear: network' })
        for (const body of [{ ok: true }, { ok: true, off: -1 }, { ok: true, off: '2' }, { ok: true, off: 1.5 }]) {
            expect(await clearWorkspaceSwitchesForRestore(seam(() => json(body)))).toEqual({ ok: false, detail: 'workspace_restore_clear: malformed' })
        }
    })
})
