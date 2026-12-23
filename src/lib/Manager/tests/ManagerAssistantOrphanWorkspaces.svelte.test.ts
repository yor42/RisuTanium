// @vitest-environment jsdom

/**
 * The read-only list of server workspace folders no assistant owns (#2618). REAL: the component and the page API. MOCKED:
 * `stores.svelte` (a `$state` `DBState`) and the server, which is the fetch seam; the list's wire shape against the real
 * server is pinned in `nodeWorkspaceApi.test.ts`. (NR) = new-rule regression.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})

import { language } from 'src/lang'
import { setNodeCapsSourceForTests } from 'src/ts/storage/nodeStorage'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import { setNodeFolderSourceForTests } from 'src/ts/process/mcp/folder/folderBackendNode'
import ManagerAssistantOrphanWorkspaces from '../ManagerAssistantOrphanWorkspaces.svelte'

const OWNED = 'aaaaaaaa-1111-4111-8111-11111111111a'
const UNREADABLE = 'cccccccc-3333-4333-8333-33333333333c'
const ORPHAN = 'bbbbbbbb-2222-4222-8222-22222222222b'
const NULL_SIZE = 'dddddddd-4444-4444-8444-44444444444d'
const mounted: Array<{ instance: object, target: HTMLElement }> = []

let body: unknown
let status = 200
let requests: string[] = []

function json(value: unknown, code = 200): Response {
    return new Response(JSON.stringify(value), { status: code })
}

function folder(id: string, files: number | null, bytes: number | null) {
    return { id, on: false, files, bytes }
}

function mountList(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(ManagerAssistantOrphanWorkspaces, { target, props: {} }), target })
    flushSync()
    return target
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 30))
const rows = (root: ParentNode) => Array.from(root.querySelectorAll('[data-part="manager-orphan-row"]')).map((row) => row.textContent?.replace(/\s+/g, ' ').trim())

beforeEach(() => {
    requests = []
    status = 200
    body = { root: true, maxBytes: 1, maxFiles: 1, folders: [folder(OWNED, 1, 1), folder(UNREADABLE, 0, 0), folder(ORPHAN, 3, 3 * 1024 * 1024), folder(NULL_SIZE, null, null)], unknown: ['stray.txt'] }
    ;(DBState as unknown as { db: unknown }).db = { utilityAssistants: [{ v: 1, id: OWNED, presetId: 'p1' }, { v: 7, id: UNREADABLE, unknownShape: true }, 'junk', null] }
    setPageStorageMode({ kind: 'store2' })
    Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
    setNodeFolderSourceForTests({
        origin: 'http://h',
        authHeader: async () => 't',
        fetch: async (url, init) => {
            requests.push(`${init.method} ${url.slice('http://h'.length)}`)
            return json(body, status)
        },
    })
    setNodeCapsSourceForTests({ fetch: async () => json({ workspace: 1, now: Date.now() }), authHeader: async () => 't' })
})

afterEach(() => {
    for (const { instance, target } of mounted.splice(0)) {
        unmount(instance)
        target.remove()
    }
    setNodeFolderSourceForTests()
    setNodeCapsSourceForTests()
    Reflect.deleteProperty(globalThis, '__NODE__')
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

describe('T-UI2 the orphan list', () => {
    test('(NR) unowned folders are listed with their sizes, then the names that are not workspaces; owned ones, readable or not, are not', async () => {
        const root = mountList()
        await vi.waitFor(() => expect(rows(root).length).toBeGreaterThan(0))

        expect(rows(root)).toEqual([
            `${ORPHAN} ${language.utility.manager.orphanWorkspaceSize(3, 3 * 1024 * 1024)}`,
            `${NULL_SIZE} ${language.utility.manager.orphanWorkspaceSize(null, null)}`,
            `stray.txt ${language.utility.manager.orphanWorkspaceUnknown}`,
        ])
        expect(rows(root).join('\n')).not.toContain(OWNED)
        expect(rows(root).join('\n')).not.toContain(UNREADABLE)
        expect(language.utility.manager.orphanWorkspaceSize(null, null)).toBe('Size unknown')
        expect(root.textContent).toContain(language.utility.manager.orphanWorkspacesTitle)
        expect(root.textContent).toContain(language.utility.manager.orphanWorkspacesHint)
    })

    test('(NR) the list is text only and sends nothing but the one read', async () => {
        const root = mountList()
        await vi.waitFor(() => expect(rows(root).length).toBeGreaterThan(0))

        expect(root.querySelectorAll('button, a, input, select, textarea, [role="button"]')).toHaveLength(0)
        expect(requests).toEqual(['GET /api/workspace'])
    })

    test('(NR) a container that is not a list owns nothing, so every folder is listed', async () => {
        ;(DBState as unknown as { db: unknown }).db = { utilityAssistants: 'broken' }
        const root = mountList()
        await vi.waitFor(() => expect(rows(root).length).toBeGreaterThan(0))

        expect(rows(root).join('\n')).toContain(OWNED)
    })

    test.each([
        ['a refused root', () => { body = { root: false, folders: [{ id: ORPHAN, on: true }] } }],
        ['no unowned folder and no stray name', () => { body = { root: true, maxBytes: 1, maxFiles: 1, folders: [folder(OWNED, 0, 0)], unknown: [] } }],
        ['a list that cannot be read', () => { status = 500 }],
        ['a list that is malformed', () => { body = { root: true, folders: [{ id: 'nope', on: true, files: 0, bytes: 0 }], unknown: [] } }],
    ] as [string, () => void][])('(NR) %s shows nothing', async (_label, arrange) => {
        arrange()
        const root = mountList()
        await vi.waitFor(() => expect(requests).toEqual(['GET /api/workspace']))
        await settle()

        expect(root.querySelector('[data-testid="manager-orphan-workspaces"]')).toBeNull()
    })

    test('(NR) a page that is not a Node page shows nothing and asks nothing', async () => {
        Reflect.deleteProperty(globalThis, '__NODE__')
        const root = mountList()
        await settle()

        expect(root.querySelector('[data-testid="manager-orphan-workspaces"]')).toBeNull()
        expect(requests).toEqual([])
    })
})
