// @vitest-environment node
/**
 * The restore's clear on a Node-served page: after the empty consent file is written it asks the server to switch every
 * workspace folder off (`restore-clear`), keyed on the page alone (never on page mode, caps or availability), and counts a
 * switch that was on as a removed binding. Real consent code over the memory store; the server is the real
 * `server/node/server.cjs` where it can answer and the fetch seam for the statuses it never produces. (RR) = regression
 * reproducer: it fails on the base, which sends no `restore-clear`. (NR) = new-rule regression.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { startNodeServer, type NodeServerFixture } from 'src/ts/storage/tests/nodeServerFixture'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'
import { createNodeFolderBackend, setNodeFolderSourceForTests, type NodeFolderSource } from '../folderBackendNode'
import { clearFolderConsentForRestore, FOLDER_CONSENT_KEY, resetFolderConsentForTests } from '../folderConsent'

// The caps the page's server reports; the real caps reader needs a browser window, which the server fixture's node environment lacks.
const h = vi.hoisted(() => ({ store: null as ByteStore | null, workspaceCap: (): Promise<boolean> => Promise.resolve(true) }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/storage/nodeStorage', () => ({
    nodeCaps: async () => ({ workspace: await h.workspaceCap().catch(() => false) }),
    nodeServerAuthHeader: async () => 't',
}))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('src/lang', () => ({ language: {} }))

const X = 'aaaaaaaa-1111-4111-8111-11111111111a'
const Y = 'bbbbbbbb-2222-4222-8222-22222222222b'
const TMP = '.rt-0123456789abcdef.tmp'
const EMPTY_V1 = JSON.stringify({ v: 1, bindings: {} })

let store: MemoryByteStore
let log: string[] = []

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status })
}

function useNodePage(mode: 'store2' | 'unset' = 'store2'): void {
    Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
    resetPageStorageModeForTests()
    if (mode === 'store2') {
        setPageStorageMode({ kind: 'store2' })
    }
}

/** The consent write and the restore-clear land in `log`, in the order they happen. */
function logConsentWrite(): void {
    const inner = store.write.bind(store)
    store.write = async (key, bytes, condition) => {
        if (key === FOLDER_CONSENT_KEY) {
            log.push('consent-write')
        }
        return await inner(key, bytes, condition)
    }
}

function seamSource(answer: () => Response | Promise<Response>): NodeFolderSource {
    return {
        origin: 'http://h',
        authHeader: async () => 't',
        fetch: async (url, init) => {
            if (url === 'http://h/api/workspace/restore-clear') {
                log.push('restore-clear')
                return await answer()
            }
            log.push(`${init.method} ${url}`)
            return json({ ok: true, on: [] })
        },
    }
}

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    log = []
    resetFolderConsentForTests()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    setNodeFolderSourceForTests()
    h.workspaceCap = () => Promise.resolve(true)
    Reflect.deleteProperty(globalThis, '__NODE__')
    resetPageStorageModeForTests()
    h.store = null
    vi.restoreAllMocks()
})

describe('T-RS1 the real server', () => {
    let fixture: NodeServerFixture

    beforeAll(async () => {
        fixture = await startNodeServer()
    }, 60_000)

    afterAll(async () => {
        await fixture?.stop()
    })

    async function setSwitch(id: string, on: boolean): Promise<void> {
        const response = await fetch(`${fixture.baseUrl}/api/workspace/${id}/switch`, {
            method: 'PUT',
            headers: { 'content-type': 'application/json', 'risu-auth': await fixture.authHeader() },
            body: JSON.stringify({ on }),
        })
        expect(response.status).toBe(200)
    }

    const switchOn = (id: string): Promise<void> => setSwitch(id, true)
    const switchOff = (id: string): Promise<void> => setSwitch(id, false)

    const source = (): NodeFolderSource => ({ origin: fixture.baseUrl, authHeader: () => fixture.authHeader() })

    /** The server's own list, read raw so the row does not depend on the page API: folder id to its switch. */
    async function switches(): Promise<Record<string, boolean>> {
        const response = await fetch(`${fixture.baseUrl}/api/workspace`, { headers: { 'risu-auth': await fixture.authHeader() } })
        const body = await response.json() as { folders: Array<{ id: string, on: boolean }> }
        return Object.fromEntries(body.folders.map((entry) => [entry.id, entry.on]))
    }

    test('(RR) a keep-sealed clear switches both folders off, keeps their files byte for byte and counts the switches as removed', async () => {
        useNodePage()
        setNodeFolderSourceForTests(source())
        await switchOn(X)
        await switchOn(Y)
        const backend = createNodeFolderBackend()
        expect(await backend.write(`node-workspace:${X}`, 'a.md', new TextEncoder().encode('hello'), 'absent', TMP)).toMatchObject({ ok: true })
        expect(await switches()).toMatchObject({ [X]: true, [Y]: true })

        const cleared = await clearFolderConsentForRestore({ onFailure: 'keep-sealed' })

        expect(cleared).toMatchObject({ ok: true, removed: true })
        expect(await switches()).toMatchObject({ [X]: false, [Y]: false })
        expect(await readFile(join(fixture.saveDir, '__workspaces', X, 'a.md'), 'utf8')).toBe('hello')
        expect(new TextDecoder().decode(store.files.get(FOLDER_CONSENT_KEY))).toBe(EMPTY_V1)
    })

    test('(CG) with no switch on the clear removes nothing (passes before and after)', async () => {
        useNodePage()
        setNodeFolderSourceForTests(source())
        await switchOff(X)
        await switchOff(Y)
        const cleared = await clearFolderConsentForRestore({ onFailure: 'keep-sealed' })
        const after = await switches()

        expect(cleared).toMatchObject({ ok: true, removed: false })
        expect(Object.values(after).every((on) => !on)).toBe(true)
    })

    test('(NR) a server whose root is refused still switches its rows off and counts them', async () => {
        useNodePage()
        setNodeFolderSourceForTests(source())
        await switchOn(X)
        await fixture.restart({ env: { RISU_WORKSPACE_ROOT: 'save/__exports' } })
        try {
            const cleared = await clearFolderConsentForRestore({ onFailure: 'keep-sealed' })
            expect(cleared).toMatchObject({ ok: true, removed: true })
        } finally {
            await fixture.restart({ env: {} })
        }
    }, 60_000)
})

describe('T-RS2 the order and the failures', () => {
    test('(NR) the restore-clear follows the consent write', async () => {
        useNodePage()
        logConsentWrite()
        setNodeFolderSourceForTests(seamSource(() => json({ ok: true, off: 0 })))

        expect(await clearFolderConsentForRestore({ onFailure: 'keep-sealed' })).toMatchObject({ ok: true })

        expect(log).toEqual(['consent-write', 'restore-clear'])
    })

    test('(NR) a consent write that fails sends no restore-clear', async () => {
        useNodePage()
        store.failWrite = (key) => (key === FOLDER_CONSENT_KEY ? new Error('disk full') : null)
        setNodeFolderSourceForTests(seamSource(() => json({ ok: true, off: 0 })))

        expect(await clearFolderConsentForRestore({ onFailure: 'keep-sealed' })).toMatchObject({ ok: false })

        expect(log).toEqual([])
    })

    test('(NR) a server without the route is `off` 0 and the clear is ok', async () => {
        useNodePage()
        setNodeFolderSourceForTests(seamSource(() => json({}, 404)))

        expect(await clearFolderConsentForRestore({ onFailure: 'keep-sealed' })).toMatchObject({ ok: true, removed: false })
    })

    test.each([
        ['a 500', () => json({}, 500), 'workspace_restore_clear: 500'],
        ['a 409', () => json({ ok: false, code: 'state-unreadable' }, 409), 'workspace_restore_clear: 409'],
        ['a 401', () => json({}, 401), 'workspace_restore_clear: 401'],
        ['a network failure', () => { throw new TypeError('down') }, 'workspace_restore_clear: network'],
        ['a 2xx without `off`', () => json({ ok: true }), 'workspace_restore_clear: malformed'],
        ['a negative `off`', () => json({ ok: true, off: -1 }), 'workspace_restore_clear: malformed'],
        ['an `off` that is a string', () => json({ ok: true, off: '2' }), 'workspace_restore_clear: malformed'],
    ] as [string, () => Response, string][])('(NR) %s fails the clear: keep-sealed keeps the seals, the plain clear releases them', async (_label, answer, detail) => {
        useNodePage()
        setNodeFolderSourceForTests(seamSource(answer))

        const kept = await clearFolderConsentForRestore({ onFailure: 'keep-sealed' })
        expect(kept).toMatchObject({ ok: false, detail })
        expect(typeof (kept as { release?: unknown }).release).toBe('function')
        ;(kept as { release: () => void }).release()

        const plain = await clearFolderConsentForRestore()
        expect(plain).toEqual({ ok: false, detail })
    })
})

describe('T-RS2u/c/w the clear never depends on page mode, caps or availability', () => {
    // What the caps reader answers: the workspace on, a read that fails, the workspace off.
    const caps: Record<string, () => Promise<boolean>> = {
        'page mode unset, caps with the workspace': () => Promise.resolve(true),
        'caps that cannot be read': () => Promise.reject(new TypeError('down')),
        'caps with the workspace off': () => Promise.resolve(false),
    }
    const modes: Record<string, 'store2' | 'unset'> = {
        'page mode unset, caps with the workspace': 'unset',
        'caps that cannot be read': 'store2',
        'caps with the workspace off': 'store2',
    }

    test.each(Object.keys(caps))('(NR) %s: one restore-clear is sent and a switch that was on is counted', async (label) => {
        useNodePage(modes[label])
        store.files.set(FOLDER_CONSENT_KEY, new TextEncoder().encode(EMPTY_V1))
        h.workspaceCap = caps[label]
        setNodeFolderSourceForTests(seamSource(() => json({ ok: true, off: 2 })))

        const cleared = await clearFolderConsentForRestore({ onFailure: 'keep-sealed' })

        expect(cleared).toMatchObject({ ok: true, removed: true })
        expect(log.filter((entry) => entry === 'restore-clear')).toHaveLength(1)
    })

    test.each(Object.keys(caps))('(NR) %s: `off` 0 is not a removed binding', async (label) => {
        useNodePage(modes[label])
        h.workspaceCap = caps[label]
        setNodeFolderSourceForTests(seamSource(() => json({ ok: true, off: 0 })))

        const cleared = await clearFolderConsentForRestore({ onFailure: 'keep-sealed' })

        expect(cleared).toMatchObject({ ok: true, removed: false })
        expect(log.filter((entry) => entry === 'restore-clear')).toHaveLength(1)
    })
})

describe('T-RS4 a page that is not a Node page', () => {
    test('(CG) sends no restore-clear (passes before and after)', async () => {
        resetPageStorageModeForTests()
        setPageStorageMode({ kind: 'store2' })
        setNodeFolderSourceForTests(seamSource(() => json({ ok: true, off: 5 })))

        expect(await clearFolderConsentForRestore({ onFailure: 'keep-sealed' })).toMatchObject({ ok: true, removed: false })

        expect(log).toEqual([])
    })
})
