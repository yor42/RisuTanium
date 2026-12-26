// @vitest-environment node
/**
 * The permission file over the real Node server (`server/node/server.cjs`, one child process, each page its own module
 * graph over its own HTTP store): a removal on one page counts for the other's next read, and a write that raced a removal
 * does not bring the entry back. (NR) = new rule with no base behavior to reproduce.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { AsyncLocalStorage } from 'node:async_hooks'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { startNodeServer, type NodeServerFixture } from 'src/ts/storage/tests/nodeServerFixture'
import { realClockAuth } from 'src/ts/storage/tests/realClockAuth'

// The server fixture needs the Node environment while some modules of the store graph read `window`: a happy-dom window is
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

vi.mock('src/lang', () => ({ language: {} }))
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

const KEY = 'consent/appdata-read-grants.json'

let fixture: NodeServerFixture

async function newPage() {
    vi.resetModules()
    // The store comes from this page's own module graph, so its conflict error is the class the page's module tests for.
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
    const grants = await import('../appDataReadGrants')
    const run = <T>(fn: () => Promise<T>): Promise<T> => (als as AsyncLocalStorage<ByteStore>).run(store, fn)
    return {
        grants, run,
        holdWrite() {
            let release = (): void => { }
            let signal = (): void => { }
            const gate = new Promise<void>((resolve) => { release = resolve })
            const arrived = new Promise<void>((resolve) => { signal = resolve })
            hold = { gate, signal }
            return { arrived, release }
        },
    }
}

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('two pages over the real Node server', () => {
    beforeAll(async () => {
        fixture = await startNodeServer()
    }, 60_000)

    afterAll(async () => {
        await fixture?.stop()
    })

    beforeEach(async () => {
        await fixture.clearKeys()
    })

    test('S6 (NR) a removal on A is seen by B\'s next read, and B\'s add that raced it does not bring the entry back', async () => {
        const a = await newPage()
        const b = await newPage()
        expect(await a.run(() => a.grants.addReadGrant('as-1', 'bob', 'e1'))).toBe(true)
        expect([...(await b.run(() => b.grants.readGrantsOf('as-1', 'e1'))).entries.keys()]).toEqual(['bob'])

        // B's add reads the file with Bob, and waits before writing.
        const held = b.holdWrite()
        const adding = b.run(() => b.grants.addReadGrant('as-1', 'cara', 'e1'))
        await held.arrived
        expect(await a.run(() => a.grants.removeReadGrant('as-1', 'bob'))).toBe(true)
        held.release()
        expect(await adding).toBe(true)

        const fresh = await newPage()
        expect([...(await fresh.run(() => fresh.grants.readGrantsOf('as-1', 'e1'))).entries.keys()]).toEqual(['cara'])
    })
})
