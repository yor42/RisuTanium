// @vitest-environment happy-dom
/**
 * The consent seam on a Node page: a parsable assistant scope is answered from the server's switch (`fs/bound`), never from a
 * stored binding, and nothing Node-side is written to the consent file. Real consent code over the memory store; the server
 * is a fetch stub (the real routes are in `nodeFolderBackendServer.test.ts`).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { setNodeCapsSourceForTests } from 'src/ts/storage/nodeStorage'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'
import { setNodeFolderSourceForTests } from '../folderBackendNode'
import {
    clearFolderConsentForRestore, FOLDER_CONSENT_KEY, getFolderConsent, hasFolderConsent, listFolderBindings, resetFolderConsentForTests,
} from '../folderConsent'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('src/lang', () => ({ language: {} }))

const X = 'aaaaaaaa-1111-4111-8111-11111111111a'
const Y = 'bbbbbbbb-2222-4222-8222-22222222222b'
const SCOPE_X = `assistant:${X}`
const SCOPE_Y = `assistant:${Y}`

let store: MemoryByteStore
let bound: () => Response | Promise<Response>
let bytesAsked = 0
// The `restore-clear` requests; kept apart so `bytesAsked` still means "`fs/bound` was asked".
let restoreClears = 0

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status })
}

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
    store = createMemoryByteStore()
    h.store = store
    resetFolderConsentForTests()
    setPageStorageMode({ kind: 'store2' })
    Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
    bytesAsked = 0
    restoreClears = 0
    bound = () => json({ ok: true, on: [X], epochs: { [X]: 'not-even-hex' } })
    setNodeFolderSourceForTests({
        origin: 'http://h',
        authHeader: async () => 't',
        fetch: async (url) => {
            if (url === 'http://h/api/workspace/restore-clear') {
                restoreClears++
                return json({ ok: true, off: 0 })
            }
            bytesAsked++
            expect(url).toBe('http://h/api/workspace/fs/bound')
            return await bound()
        },
    })
    setNodeCapsSourceForTests({ fetch: async () => json({ workspace: 1, now: Date.now() }), authHeader: async () => 't' })
})

afterEach(() => {
    setNodeFolderSourceForTests()
    setNodeCapsSourceForTests()
    Reflect.deleteProperty(globalThis, '__NODE__')
    resetPageStorageModeForTests()
    h.store = null
    vi.restoreAllMocks()
})

describe('the Node scope answers from the server switch', () => {
    test('a switched-on assistant gets its canon and an off one gets null; `epochs` is not judged', async () => {
        expect(await getFolderConsent(SCOPE_X)).toBe(`node-workspace:${X}`)
        expect(await hasFolderConsent(SCOPE_X, `node-workspace:${X}`)).toBe(true)
        expect(await getFolderConsent(SCOPE_Y)).toBeNull()
        expect(await hasFolderConsent(SCOPE_Y, `node-workspace:${Y}`)).toBe(false)
    })

    test('each read asks the server again, so a switch that goes off is seen at once', async () => {
        expect(await getFolderConsent(SCOPE_X)).not.toBeNull()
        bound = () => json({ ok: true, on: [] })
        expect(await getFolderConsent(SCOPE_X)).toBeNull()
        expect(bytesAsked).toBe(2)
    })

    test.each([
        ['a 404', () => json({}, 404)],
        ['a 500', () => json({}, 500)],
        ['a network failure', () => { throw new TypeError('down') }],
        ['an `on` that is not a list', () => json({ ok: true, on: 'x' })],
        ['an `on` with a non-uuid id', () => json({ ok: true, on: ['nope'] })],
        ['an `on` with an uppercase id', () => json({ ok: true, on: [X.toUpperCase()] })],
        ['a body that is not json', () => new Response('x', { status: 200 })],
    ] as [string, () => Response][])('%s answers null and lists no Node entry', async (_label, answer) => {
        bound = answer
        expect(await getFolderConsent(SCOPE_X)).toBeNull()
        expect(await listFolderBindings()).toEqual([])
    })

    test('a scope that is not a lowercase uuid is never sent to the server', async () => {
        expect(await getFolderConsent('assistant:not-a-uuid')).toBeNull()
        expect(await getFolderConsent(`assistant:${X.toUpperCase()}`)).toBeNull()
        expect(bytesAsked).toBe(0)
    })

    test('a page whose caps say no workspace has no Node consent', async () => {
        setNodeCapsSourceForTests({ fetch: async () => json({ now: 1 }), authHeader: async () => 't' })
        expect(await getFolderConsent(SCOPE_X)).toBeNull()
        expect(bytesAsked).toBe(0)
    })

    test('a page that is not on store2 has no Node consent', async () => {
        resetPageStorageModeForTests()
        expect(await getFolderConsent(SCOPE_X)).toBeNull()
        expect(bytesAsked).toBe(0)
    })

    test('listFolderBindings appends one entry per switched-on id after the stored ones', async () => {
        bound = () => json({ ok: true, on: [X, Y] })
        expect(await listFolderBindings()).toEqual([
            { workspaceId: SCOPE_X, canon: `node-workspace:${X}` },
            { workspaceId: SCOPE_Y, canon: `node-workspace:${Y}` },
        ])
    })
})

describe('the seal and the stored bindings', () => {
    test('a sealed consent answers null and lists nothing, without asking the server', async () => {
        const cleared = await clearFolderConsentForRestore({ onFailure: 'keep-sealed' })
        expect(cleared.ok).toBe(true)
        expect(await getFolderConsent(SCOPE_X)).toBeNull()
        expect(await listFolderBindings()).toEqual([])
        expect(bytesAsked).toBe(0)
        expect(restoreClears).toBe(1)
    })

    test('a seal that lands while the server answers still wins', async () => {
        let answer: () => void = () => { }
        bound = () => new Promise<Response>((resolve) => { answer = () => resolve(json({ ok: true, on: [X] })) })
        const pending = getFolderConsent(SCOPE_X)
        await vi.waitFor(() => expect(bytesAsked).toBe(1))
        const sealing = clearFolderConsentForRestore({ onFailure: 'keep-sealed' })
        answer()
        expect(await pending).toBeNull()
        await sealing
    })

    test('nothing Node-side is written to the consent file, and a stored assistant binding is never honoured', async () => {
        store.files.set(FOLDER_CONSENT_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, bindings: { [SCOPE_Y]: { canon: '/stored/path', at: 1 } } })))
        const before = new TextDecoder().decode(store.files.get(FOLDER_CONSENT_KEY))
        expect(await getFolderConsent(SCOPE_Y)).toBeNull()
        expect(await getFolderConsent(SCOPE_X)).toBe(`node-workspace:${X}`)
        const listed = await listFolderBindings()
        expect(listed).toContainEqual({ workspaceId: SCOPE_Y, canon: '/stored/path' })
        expect(listed).toContainEqual({ workspaceId: SCOPE_X, canon: `node-workspace:${X}` })
        expect(new TextDecoder().decode(store.files.get(FOLDER_CONSENT_KEY))).toBe(before)
    })

    test('a stored binding of another workspace is answered as before', async () => {
        store.files.set(FOLDER_CONSENT_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, bindings: { ws1: { canon: '/work/proj', at: 1 } } })))
        expect(await getFolderConsent('ws1')).toBe('/work/proj')
        expect(bytesAsked).toBe(0)
    })

    test('a desktop page (not a Node page) asks no server and answers the assistant scope null', async () => {
        Reflect.deleteProperty(globalThis, '__NODE__')
        expect(await getFolderConsent(SCOPE_X)).toBeNull()
        expect(await listFolderBindings()).toEqual([])
        expect(bytesAsked).toBe(0)
    })
})

describe('W2-T17 the gate, the undo list and the run folder resolve the Node canon', () => {
    const CANON_X = `node-workspace:${X}`
    const CANON_Y = `node-workspace:${Y}`
    let on: string[]
    let checks: string[]

    beforeEach(() => {
        on = [X]
        checks = []
        setNodeFolderSourceForTests({
            origin: 'http://h',
            authHeader: async () => 't',
            fetch: async (url, init) => {
                if (url.endsWith('/fs/bound')) {
                    return json({ ok: true, on })
                }
                if (url.endsWith('/fs/check')) {
                    checks.push(String(init?.body ?? ''))
                    return json({ ok: true })
                }
                return json({}, 404)
            },
        })
    })

    test('(NR) folderConsentHolds is true for the on scope and its canon, false for another canon and once the switch goes off', async () => {
        const { folderConsentHolds } = await import('../folderGate')
        expect(await folderConsentHolds({ workspaceId: SCOPE_X, canon: CANON_X })).toBe(true)
        expect(await folderConsentHolds({ workspaceId: SCOPE_X, canon: CANON_Y })).toBe(false)
        expect(await folderConsentHolds({ workspaceId: SCOPE_Y, canon: CANON_Y })).toBe(false)
        on = []
        expect(await folderConsentHolds({ workspaceId: SCOPE_X, canon: CANON_X })).toBe(false)
    })

    test('(NR) the undo list of a Node scope is answered while the switch is on and empty once it goes off', async () => {
        const { encodeIndex, FOLDER_UNDO_INDEX_KEY } = await import('../folderUndoPlan')
        const { folderRootKey, listFolderUndo, replyUndoAvailable } = await import('../folderUndo')
        const rootKey = await folderRootKey(CANON_X)
        const entry = {
            id: 'k1-0000000000000001', at: Date.now(), state: 'done' as const, run: 'r1', conv: null, ws: SCOPE_X, rootKey, op: 'create' as const, rel: 'a.md',
            preKey: null, preHash: 'absent', postHash: 'h', mode: null, tmp: null, size: 0,
        }
        store.files.set(FOLDER_UNDO_INDEX_KEY, encodeIndex([entry]))
        const listed = await listFolderUndo(SCOPE_X, CANON_X)
        expect(listed.status).toBe('ok')
        expect(listed.items).toHaveLength(1)
        expect(await replyUndoAvailable(SCOPE_X, CANON_X, 'r1')).toBe(true)
        on = []
        expect(await listFolderUndo(SCOPE_X, CANON_X)).toMatchObject({ status: 'ok', items: [] })
        expect(await replyUndoAvailable(SCOPE_X, CANON_X, 'r1')).toBe(false)
    })

    test('(NR) with X and Y both on, the run of X gets X scope and canon and the run of Y gets Y; the policy workspace is passed through', async () => {
        on = [X, Y]
        const { resolveNodeRunFolder } = await import('../../../utility/nodeWorkspace/nodeWorkspace')
        const runX = await resolveNodeRunFolder(X, 'ws1')
        const runY = await resolveNodeRunFolder(Y, null)
        expect(runX).toEqual({ kind: 'bound', folder: { workspaceId: SCOPE_X, canon: CANON_X, policyWorkspaceId: 'ws1' } })
        expect(runY).toEqual({ kind: 'bound', folder: { workspaceId: SCOPE_Y, canon: CANON_Y, policyWorkspaceId: null } })
        expect(checks.join('\n')).toContain(X)
        expect(checks.join('\n')).toContain(Y)
    })

    test('(NR) the run folder is off when the switch is off, unavailable when the page has no workspace service, missing when the check fails', async () => {
        const { resolveNodeRunFolder } = await import('../../../utility/nodeWorkspace/nodeWorkspace')
        on = []
        expect(await resolveNodeRunFolder(X, null)).toEqual({ kind: 'off' })
        on = [X]
        setNodeFolderSourceForTests({
            origin: 'http://h', authHeader: async () => 't',
            fetch: async (url) => url.endsWith('/fs/bound') ? json({ ok: true, on: [X] }) : json({}, 500),
        })
        expect(await resolveNodeRunFolder(X, null)).toEqual({ kind: 'missing' })
        setNodeCapsSourceForTests({ fetch: async () => json({ now: 1 }), authHeader: async () => 't' })
        expect(await resolveNodeRunFolder(X, null)).toEqual({ kind: 'unavailable' })
        expect(await resolveNodeRunFolder('not-a-uuid', null)).toEqual({ kind: 'unavailable' })
    })
})
