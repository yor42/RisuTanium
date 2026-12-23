// @vitest-environment node
/**
 * The grants write is conditional where the store enforces versions: two pages over the real Node server (`server/node/server.cjs`,
 * one child process, each page its own module graph over its own HTTP store) never bring back a row the other revoked, a conflict
 * is retried a bounded number of times, and a store without conditional writes (or a full restore clear) stays unconditional.
 * (RR) = regression reproducer: it fails on the unconditional write. (NR) = new rule. (CG) = compatibility guard: it may pass before and after.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { AsyncLocalStorage } from 'node:async_hooks'
import type { ByteStore, StoreCondition } from 'src/ts/storage/store/contract'
import { startNodeServer, type NodeServerFixture } from 'src/ts/storage/tests/nodeServerFixture'
import { realClockAuth } from 'src/ts/storage/tests/realClockAuth'
import { baseCapability } from '../toolCapability'
import { createMemoryByteStore } from '../../files/tests/memoryByteStore'

// The server fixture needs the Node environment while some modules of the grants graph read `window`: a happy-dom window is
// installed as those globals before they load.
const als = await vi.hoisted(async () => {
    const { Window } = await import('happy-dom')
    const { AsyncLocalStorage: Local } = await import('node:async_hooks')
    const browser = new Window({ url: 'http://localhost:3000/' })
    for (const [name, value] of Object.entries({ window: browser, document: browser.document, localStorage: browser.localStorage, location: browser.location })) {
        Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
    }
    return new Local<unknown>()
})

const h = vi.hoisted(() => ({ fake: null as import('src/ts/storage/store/contract').ByteStore | null }))

vi.mock('src/lang', () => ({ language: {} }))
vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertInput: vi.fn(), waitAlert: vi.fn(async () => { }) }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: vi.fn() }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('src/ts/storage/store/appStore', () => ({
    getAppStore: async () => {
        if (h.fake !== null) {
            return h.fake
        }
        const store = (als as AsyncLocalStorage<ByteStore>).getStore()
        if (store === undefined) {
            throw new Error('no page is running')
        }
        return store
    },
}))

const KEY = 'consent/workspace-tool-grants.json'
const ROOT = 'a'.repeat(64)
const text = (bytes: Uint8Array | null) => bytes === null ? '' : new TextDecoder().decode(bytes)

type Gate = { arrived: Promise<void>, release(): void }

type Page = {
    store: ByteStore
    grants: typeof import('../toolGrants')
    /** Runs `fn` as this page: its grants calls reach this page's store. */
    run<T>(fn: () => Promise<T>): Promise<T>
    /** One-shot hold on the next write of the grants key by this page's store, until released. */
    holdWrite(): Gate
}

let fixture: NodeServerFixture

async function newPage(): Promise<Page> {
    vi.resetModules()
    // The store comes from this page's own module graph, so its conflict error is the class the page's grants module tests for.
    const { createNodeHttpStore } = await import('src/ts/storage/store/nodeHttpStore')
    const store = createNodeHttpStore({ baseUrl: fixture.baseUrl, authHeader: realClockAuth(fixture) })
    let hold: { gate: Promise<void>, open: () => void, signal: () => void } | null = null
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
    const run = <T>(fn: () => Promise<T>): Promise<T> => (als as AsyncLocalStorage<ByteStore>).run(store, fn)
    return {
        store, grants, run,
        holdWrite() {
            let open = () => { }
            let signal = () => { }
            const gate = new Promise<void>((resolve) => { open = resolve })
            const arrived = new Promise<void>((resolve) => { signal = resolve })
            hold = { gate, open, signal }
            return { arrived, release: open }
        },
    }
}

beforeEach(() => {
    h.fake = null
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    h.fake = null
    vi.restoreAllMocks()
})

describe('T3b-8 two pages over the real Node server', () => {
    beforeAll(async () => {
        fixture = await startNodeServer()
    }, 60_000)

    afterAll(async () => {
        await fixture?.stop()
    })

    beforeEach(async () => {
        await fixture.clearKeys()
    })

    test('(RR) a revoke made by the other page between this page\'s read and write is not undone by the write', async () => {
        const a = await newPage()
        const b = await newPage()
        const cap = baseCapability('internal:workspace', 'write_file')
        expect(await a.run(() => a.grants.addToolGrant('ws1', 'internal:workspace', 'write_file'))).toBe(true)

        // A's add reads the file with the row, and waits before writing.
        const held = a.holdWrite()
        const adding = a.run(() => a.grants.addFolderTierGrant('ws2', ROOT))
        await held.arrived
        // B revokes the row meanwhile.
        expect(await b.run(() => b.grants.revokeToolGrant('ws1', 'internal:workspace', 'write_file'))).toBe(true)
        held.release()
        expect(await adding).toBe(true)

        const fresh = await newPage()
        expect(await fresh.run(() => fresh.grants.lookupToolGrant('ws1', 'internal:workspace', 'write_file', cap))).toBe('none')
        expect(await fresh.run(() => fresh.grants.lookupFolderTierGrant('ws2', ROOT))).toBe('active')
    })
})

type Versioned = ByteStore & { writes: Array<{ key: string, condition: StoreCondition }>, conflicts: number, failWith: Error | null }

/** A store that enforces versions like the Node store: `conflicts` counts guarded writes that meet another writer first. */
/** Conflict is the class of the page's own module graph, which the grants module tests for. */
function versionedStore(conditionalWrites: boolean, Conflict: typeof import('src/ts/storage/store/errors').StoreVersionConflictError): Versioned {
    const memory = createMemoryByteStore()
    const versions = new Map<string, number>()
    const store = {
        ...memory,
        writes: [] as Array<{ key: string, condition: StoreCondition }>,
        conflicts: 0,
        failWith: null as Error | null,
        capabilities: { conditionalWrites },
        async read(key: string) {
            const { bytes } = await memory.read(key)
            return { bytes, version: conditionalWrites ? versions.get(key) ?? 0 : null }
        },
        async write(key: string, bytes: Uint8Array, condition: StoreCondition) {
            store.writes.push({ key, condition })
            if (store.failWith !== null) {
                throw store.failWith
            }
            if (condition !== 'unconditional') {
                if (store.conflicts > 0) {
                    store.conflicts--
                    throw new Conflict(key, versions.get(key) ?? 0)
                }
                if (condition.ifVersion !== (versions.get(key) ?? 0)) {
                    throw new Conflict(key, versions.get(key) ?? 0)
                }
            }
            await memory.write(key, bytes, 'unconditional')
            const version = (versions.get(key) ?? 0) + 1
            versions.set(key, version)
            return { version: conditionalWrites ? version : null }
        },
    } as unknown as Versioned
    return store
}

describe('T3b-8c the retry of a conflicting write', () => {
    let store: Versioned
    let grants: typeof import('../toolGrants')

    beforeEach(async () => {
        vi.resetModules()
        store = versionedStore(true, (await import('src/ts/storage/store/errors')).StoreVersionConflictError)
        h.fake = store
        grants = await import('../toolGrants')
        grants.resetToolGrantsForTests()
    })

    const grantWrites = () => store.writes.filter((write) => write.key === KEY)

    test('(RR) one forced conflict: the second attempt writes with a fresh version and the add lands', async () => {
        store.conflicts = 1
        expect(await grants.addFolderTierGrant('ws1', ROOT)).toBe(true)
        expect(grantWrites()).toHaveLength(2)
        expect(grantWrites().every((write) => write.condition !== 'unconditional')).toBe(true)
        expect(await grants.lookupFolderTierGrant('ws1', ROOT)).toBe('active')
    })

    test('(NR) a persistent conflict is tried exactly 5 times, then the add reports false', async () => {
        store.conflicts = Number.POSITIVE_INFINITY
        expect(await grants.addFolderTierGrant('ws1', ROOT)).toBe(false)
        expect(grantWrites()).toHaveLength(5)
    })

    test('(NR) an I/O error is not retried: one write, then false', async () => {
        store.failWith = new Error('disk full')
        expect(await grants.addFolderTierGrant('ws1', ROOT)).toBe(false)
        expect(grantWrites()).toHaveLength(1)
    })
})

describe('T3b-8b stores that cannot guard, and the restore clear', () => {
    test('(CG) a store without conditional writes is written unconditionally (passes before and after)', async () => {
        vi.resetModules()
        const store = versionedStore(false, (await import('src/ts/storage/store/errors')).StoreVersionConflictError)
        h.fake = store
        const grants = await import('../toolGrants')
        expect(await grants.addFolderTierGrant('ws1', ROOT)).toBe(true)
        const writes = store.writes.filter((write) => write.key === KEY)
        expect(writes).toHaveLength(1)
        expect(writes[0].condition).toBe('unconditional')
        expect(text((await store.read(KEY)).bytes)).toContain('"ws1"')
    })

    test('(CG) a store that reports versions but no conditional writes still gets only unconditional writes (passes before and after)', async () => {
        vi.resetModules()
        const store = versionedStore(false, (await import('src/ts/storage/store/errors')).StoreVersionConflictError)
        const plainRead = store.read.bind(store)
        store.read = async (key: string) => ({ bytes: (await plainRead(key)).bytes, version: 7 })
        h.fake = store
        const grants = await import('../toolGrants')
        expect(await grants.addFolderTierGrant('ws1', ROOT)).toBe(true)
        expect(await grants.addFolderTierGrant('ws2', ROOT)).toBe(true)
        const writes = store.writes.filter((write) => write.key === KEY)
        expect(writes.length).toBeGreaterThanOrEqual(2)
        expect(writes.every((write) => write.condition === 'unconditional')).toBe(true)
    })

    test('(CG) the restore clear stays unconditional on a store that enforces versions (passes before and after)', async () => {
        vi.resetModules()
        const store = versionedStore(true, (await import('src/ts/storage/store/errors')).StoreVersionConflictError)
        h.fake = store
        const grants = await import('../toolGrants')
        expect(await grants.addFolderTierGrant('ws1', ROOT)).toBe(true)
        store.writes.length = 0
        const cleared = await grants.clearToolGrantsForRestore()
        expect(cleared.ok).toBe(true)
        const writes = store.writes.filter((write) => write.key === KEY)
        expect(writes).toHaveLength(1)
        expect(writes[0].condition).toBe('unconditional')
        grants.resetToolGrantsForTests()
    })
})
