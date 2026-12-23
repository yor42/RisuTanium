// @vitest-environment node
/**
 * An assistant folder's saved file-changes row against the real Node server (`server/node/server.cjs`, one child process): the
 * epoch the switch mints at each turn-on is what the row is honoured under, so a restore (state file present or absent), an
 * off and on, and a writer that lands after a restore never leave an earlier-stamped row active. Each page is its own module
 * graph over its own HTTP store. (NR) = new rule, a security row; (CG) = compatibility guard.
 */
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { AsyncLocalStorage } from 'node:async_hooks'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { startNodeServer, type NodeServerFixture } from 'src/ts/storage/tests/nodeServerFixture'
import { realClockAuth } from 'src/ts/storage/tests/realClockAuth'
import type { NodeFolderSource } from '../folder/folderBackendNode'

const als = await vi.hoisted(async () => {
    const { Window } = await import('happy-dom')
    const { AsyncLocalStorage: Local } = await import('node:async_hooks')
    const browser = new Window({ url: 'http://localhost:3000/' })
    for (const [name, value] of Object.entries({ window: browser, document: browser.document, localStorage: browser.localStorage, location: browser.location })) {
        Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
    }
    return new Local<unknown>()
})

vi.mock('src/lang', () => ({ language: {} }))
vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertInput: vi.fn(), waitAlert: vi.fn(async () => { }) }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: vi.fn() }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('src/ts/storage/store/appStore', () => ({
    getAppStore: async () => {
        const store = (als as AsyncLocalStorage<ByteStore>).getStore()
        if (store === undefined) {
            throw new Error('no page is running')
        }
        return store
    },
}))

const KEY = 'consent/workspace-tool-grants.json'
const X = 'aaaaaaaa-1111-4111-8111-11111111111a'
const SCOPE = `assistant:${X}`
const ROOT = 'a'.repeat(64)

let fixture: NodeServerFixture

type Page = {
    grants: typeof import('../toolGrants')
    ws: typeof import('../../utility/nodeWorkspace/nodeWorkspace')
    run<T>(fn: () => Promise<T>): Promise<T>
    /** One-shot hold on the next write of the grants key by this page's store. */
    holdWrite(): { arrived: Promise<void>, release(): void }
}

async function newPage(): Promise<Page> {
    vi.resetModules()
    const { createNodeHttpStore } = await import('src/ts/storage/store/nodeHttpStore')
    const store = createNodeHttpStore({ baseUrl: fixture.baseUrl, authHeader: realClockAuth(fixture) })
    let hold: { gate: Promise<void>, signal: () => void } | null = null
    const inner = store.write.bind(store)
    store.write = async (key, bytes, condition) => {
        if (key === KEY && hold !== null) {
            const held = hold
            hold = null
            held.signal()
            await held.gate
        }
        return await inner(key, bytes, condition)
    }
    const grants = await import('../toolGrants')
    const ws = await import('../../utility/nodeWorkspace/nodeWorkspace')
    return {
        grants, ws,
        run: <T>(fn: () => Promise<T>): Promise<T> => (als as AsyncLocalStorage<ByteStore>).run(store, fn),
        holdWrite() {
            let open = () => { }
            let signal = () => { }
            const gate = new Promise<void>((resolve) => { open = resolve })
            const arrived = new Promise<void>((resolve) => { signal = resolve })
            hold = { gate, signal }
            return { arrived, release: open }
        },
    }
}

const source = (): NodeFolderSource => ({ origin: fixture.baseUrl, authHeader: () => fixture.authHeader() })

async function rawSwitch(id: string, on: boolean): Promise<void> {
    const response = await fetch(`${fixture.baseUrl}/api/workspace/${id}/switch`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'risu-auth': await fixture.authHeader() },
        body: JSON.stringify({ on }),
    })
    expect(response.status).toBe(200)
}

beforeAll(async () => {
    fixture = await startNodeServer()
}, 60_000)

afterAll(async () => {
    await fixture?.stop()
})

beforeEach(async () => {
    await fixture.clearKeys()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('T3b-7b the epoch after a restore and after off and on', () => {
    test('(NR) a restore with the state file present ends every row: after a later turn-on no earlier-stamped row is active', async () => {
        const a = await newPage()
        await rawSwitch(X, true)
        const e1 = await a.run(() => a.ws.readNodeWorkspaceEpoch(X, source()))
        expect(e1).not.toBeNull()
        expect(await a.run(() => a.grants.addFolderTierGrant(SCOPE, ROOT, 'folder-write', e1!))).toBe(true)

        const cleared = await a.run(() => a.ws.clearWorkspaceSwitchesForRestore(source()))
        expect(cleared).toEqual({ ok: true, off: 1 })
        expect(await a.run(() => a.grants.clearToolGrantsForRestore())).toMatchObject({ ok: true })
        // A row an earlier writer left behind, stamped before the restore.
        const later = await newPage()
        expect(await later.run(() => later.grants.addFolderTierGrant(SCOPE, ROOT, 'folder-write', e1!))).toBe(true)
        expect(await later.run(() => later.ws.readNodeWorkspaceEpoch(X, source()))).toBeNull()
        await rawSwitch(X, true)

        const e2 = await later.run(() => later.ws.readNodeWorkspaceEpoch(X, source()))
        expect(e2).not.toBeNull()
        expect(e2).not.toBe(e1)
        expect(await later.run(() => later.grants.lookupFolderTierGrant(SCOPE, ROOT, 'folder-write', e2!))).toBe('stale')
    })

    test('(NR) a restore with the state file absent: a folder turned on again gets another epoch, so the earlier row is not active', async () => {
        const a = await newPage()
        await rawSwitch(X, true)
        const e1 = await a.run(() => a.ws.readNodeWorkspaceEpoch(X, source()))
        expect(await a.run(() => a.grants.addFolderTierGrant(SCOPE, ROOT, 'folder-write', e1!))).toBe(true)

        await fixture.halt()
        await rm(join(fixture.saveDir, '__workspace-state.json'), { force: true })
        await fixture.restart()
        expect(await a.run(() => a.ws.clearWorkspaceSwitchesForRestore(source()))).toEqual({ ok: true, off: 0 })
        await rawSwitch(X, true)

        const e2 = await a.run(() => a.ws.readNodeWorkspaceEpoch(X, source()))
        expect(e2).not.toBeNull()
        expect(e2).not.toBe(e1)
        expect(await a.run(() => a.grants.lookupFolderTierGrant(SCOPE, ROOT, 'folder-write', e2!))).toBe('stale')
        expect(await a.run(() => a.grants.lookupFolderTierGrant(SCOPE, ROOT, 'folder-write', e1!))).toBe('active')
    }, 60_000)

    test('(NR) off and on again mints another epoch: the row stamped before the off is not active after the on', async () => {
        const a = await newPage()
        await rawSwitch(X, true)
        const e1 = await a.run(() => a.ws.readNodeWorkspaceEpoch(X, source()))
        expect(await a.run(() => a.grants.addFolderTierGrant(SCOPE, ROOT, 'folder-write', e1!))).toBe(true)

        await rawSwitch(X, false)
        expect(await a.run(() => a.ws.readNodeWorkspaceEpoch(X, source()))).toBeNull()
        await rawSwitch(X, true)

        const e2 = await a.run(() => a.ws.readNodeWorkspaceEpoch(X, source()))
        expect(e2).not.toBe(e1)
        expect(await a.run(() => a.grants.lookupFolderTierGrant(SCOPE, ROOT, 'folder-write', e2!))).toBe('stale')
    })

    test('(CG) turning on an already-on folder keeps its epoch (passes before and after)', async () => {
        const a = await newPage()
        await rawSwitch(X, true)
        const e1 = await a.run(() => a.ws.readNodeWorkspaceEpoch(X, source()))
        await rawSwitch(X, true)
        expect(await a.run(() => a.ws.readNodeWorkspaceEpoch(X, source()))).toBe(e1)
    })
})

describe('T3b-7c a writer answered before a restore and landing after it', () => {
    test('(NR) the row it brings back is dead after the folder is turned on again', async () => {
        const a = await newPage()
        const b = await newPage()
        await rawSwitch(X, true)
        const e1 = await a.run(() => a.ws.readNodeWorkspaceEpoch(X, source()))
        expect(e1).not.toBeNull()

        // Page A saves a row under E1 and is held just before its write lands.
        const held = a.holdWrite()
        const saving = a.run(() => a.grants.addFolderTierGrant(SCOPE, ROOT, 'folder-write', e1!))
        await held.arrived
        // Page B restores: the server's folders go off and its grants are cleared.
        expect(await b.run(() => b.ws.clearWorkspaceSwitchesForRestore(source()))).toEqual({ ok: true, off: 1 })
        expect(await b.run(() => b.grants.clearToolGrantsForRestore())).toMatchObject({ ok: true })
        held.release()
        await saving

        await rawSwitch(X, true)
        const fresh = await newPage()
        const e2 = await fresh.run(() => fresh.ws.readNodeWorkspaceEpoch(X, source()))
        expect(e2).not.toBe(e1)
        expect(await fresh.run(() => fresh.grants.lookupFolderTierGrant(SCOPE, ROOT, 'folder-write', e2!))).not.toBe('active')
    })
})
