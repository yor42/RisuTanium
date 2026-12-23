// @vitest-environment jsdom

/**
 * The saved file-changes row of an assistant's server folder in the revoke list (#2608, T3b-19). REAL: the component, the
 * language table, the grants writer and reader over a memory byte store, the page's epoch read. MOCKED: `DBState` and the
 * server (the fetch seam, answering `fs/bound` in the server's `{ ok, on, epochs }` shape), and the consent lookup that names a
 * folder's canon. (RR) = regression reproducer: the base lists a row of another epoch as live, because the row is only
 * well-formed. (NR) = new rule. (CG) = guard.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'

const ID = 'aaaaaaaa-1111-4111-8111-11111111111a'
const GONE = 'bbbbbbbb-2222-4222-8222-22222222222b'
const h = vi.hoisted(() => ({ store: null as ByteStore | null, canons: {} as Record<string, string | null> }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: vi.fn() }))
vi.mock('src/ts/process/mcp/folder/folderConsent', () => ({ getFolderConsent: async (workspaceId: string) => h.canons[workspaceId] ?? null }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true) }))
vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})

import { language } from 'src/lang'
import { setNodeFolderSourceForTests } from 'src/ts/process/mcp/folder/folderBackendNode'
import { addFolderTierGrant, resetToolGrantsForTests } from 'src/ts/process/mcp/toolGrants'
import { DBState } from 'src/ts/stores.svelte'
import WorkspaceToolGrants from './WorkspaceToolGrants.svelte'

const E1 = '1'.repeat(32)
const E2 = '2'.repeat(32)
const GRANTS_KEY = 'consent/workspace-tool-grants.json'
const mounted: Array<{ instance: object, target: HTMLElement }> = []

/** What `fs/bound` answers: the epoch of each folder that is on, or a failure. */
let bound: { epochs: Record<string, string>, fail: boolean }

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status })
}

async function sha256Hex(text: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

const rootOf = (id: string): Promise<string> => sha256Hex(JSON.stringify(['node-workspace', id]))

async function settle() {
    for (let i = 0; i < 40; i++) {
        await new Promise((resolve) => setTimeout(resolve, 2))
        flushSync()
    }
}

/** `rowsExpected` false is for a list that stays empty: the empty notice shows before the list has loaded, so it proves nothing. */
async function open(rowsExpected = true): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(WorkspaceToolGrants, { target }), target })
    // The list is set only after several awaited reads and dynamic imports (cold in a worker that runs a whole directory), and
    // the empty notice shows from the first render, so wait for the row itself; the epochs are set before the rows, so a rendered row already shows its status.
    if (rowsExpected) {
        await vi.waitFor(() => {
            flushSync()
            expect(target.querySelector('[data-testid="tool-grants-row"]')).not.toBeNull()
        }, { timeout: 15_000, interval: 5 })
    }
    await settle()
    return target
}

const one = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const rowOf = (root: HTMLElement, text: string) => [...root.querySelectorAll<HTMLElement>('[data-testid="tool-grants-row"]')].find((row) => row.textContent?.includes(text))

/** The file-changes row of the assistant's folder, from the real writer: root of the folder, epoch given. */
async function addAssistantRow(id: string, epoch: string, root?: string): Promise<void> {
    expect(await addFolderTierGrant(`assistant:${id}`, root ?? await rootOf(id), 'folder-write', epoch)).toBe(true)
}

beforeEach(() => {
    h.store = createMemoryByteStore()
    resetToolGrantsForTests()
    bound = { epochs: { [ID]: E1 }, fail: false }
    h.canons = { [`assistant:${ID}`]: `node-workspace:${ID}`, [`assistant:${GONE}`]: `node-workspace:${GONE}` }
    DBState.db = { utilityAssistants: [{ v: 1, id: ID, presetId: 'p1', name: 'Ada' }], utilityWorkspaces: [] } as unknown as Database
    setNodeFolderSourceForTests({
        origin: 'http://h',
        authHeader: async () => 't',
        fetch: async (url, init) => {
            if (init.method === 'POST' && url === 'http://h/api/workspace/fs/bound') {
                return bound.fail ? json({}, 500) : json({ ok: true, on: Object.keys(bound.epochs), epochs: bound.epochs })
            }
            return json({}, 404)
        },
    })
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    for (const { instance, target } of mounted.splice(0)) {
        void unmount(instance)
        target.remove()
    }
    setNodeFolderSourceForTests()
    resetToolGrantsForTests()
    h.store = null
    vi.restoreAllMocks()
})

describe('T3b-19 the row of an assistant folder', () => {
    test('(NR) a row under the epoch the server reports now shows neither "Needs approval again" nor "No longer applies"', async () => {
        await addAssistantRow(ID, E1)
        const root = await open()

        expect(one(root, 'tool-grants-tool')?.textContent).toBe(language.utility.toolGrants.classFolderChanges)
        expect(one(root, 'tool-grants-folder-scope')?.textContent).toBe(language.utility.toolGrants.assistantFolderScope)
        expect(one(root, 'tool-grants-no-longer')).toBeNull()
        expect(one(root, 'tool-grants-stale')).toBeNull()
    })

    test('(RR) a row of another epoch says it no longer applies and offers Revoke, which removes it', async () => {
        await addAssistantRow(ID, E2)
        const root = await open()

        expect(one(root, 'tool-grants-no-longer')?.textContent).toBe(language.utility.toolGrants.noLongerApplies)
        const revoke = [...root.querySelectorAll<HTMLButtonElement>('button')].find((node) => node.textContent?.includes(language.utility.toolGrants.revoke))
        revoke?.click()
        await settle()
        expect(one(root, 'tool-grants-row')).toBeNull()
    })

    test('(RR) a row of a folder that is off, and a row when the epoch cannot be read, say they no longer apply', async () => {
        await addAssistantRow(ID, E1)
        bound.epochs = {}
        const off = await open()
        expect(one(off, 'tool-grants-no-longer')).not.toBeNull()

        bound.epochs = { [ID]: E1 }
        bound.fail = true
        const failed = await open()
        expect(one(failed, 'tool-grants-no-longer')).not.toBeNull()
    })

    test('(NR) a row with no epoch says it no longer applies', async () => {
        await addAssistantRow(ID, E1)
        const stored = h.store as ReturnType<typeof createMemoryByteStore>
        const file = JSON.parse(new TextDecoder().decode(stored.files.get(GRANTS_KEY)!))
        delete file.grants[`assistant:${ID}`]['internal:folder']['folder-write'].epoch
        stored.files.set(GRANTS_KEY, new TextEncoder().encode(JSON.stringify(file)))
        const root = await open()

        expect(one(root, 'tool-grants-no-longer')).not.toBeNull()
        expect(one(root, 'tool-grants-stale')).toBeNull()
    })

    test('(NR) a row given for another folder than the one the assistant has now says it no longer applies, with a live epoch', async () => {
        await addAssistantRow(ID, E1, await rootOf(GONE))
        const root = await open()

        expect(one(root, 'tool-grants-no-longer')).not.toBeNull()
    })

    test('(NR) the group is named for the assistant, and an assistant that is gone reads "Unknown assistant" with its id', async () => {
        await addAssistantRow(ID, E1)
        await addAssistantRow(GONE, E1)
        const root = await open()

        const names = [...root.querySelectorAll('[data-testid="tool-grants-workspace-name"]')].map((node) => node.textContent?.replace(/\s+/g, ' ').trim())
        expect(names).toContain(language.utility.toolGrants.assistantFolderName('Ada'))
        expect(names).toContain(`${language.utility.toolGrants.unknownAssistant} assistant:${GONE}`)
        expect(rowOf(root, language.utility.toolGrants.classFolderChanges)).toBeDefined()
    })

    test('(CG) no assistant row means no epoch request', async () => {
        const requests: string[] = []
        setNodeFolderSourceForTests({ origin: 'http://h', authHeader: async () => 't', fetch: async (url) => { requests.push(url); return json({}, 404) } })
        const root = await open(false)

        expect(one(root, 'tool-grants-empty')).not.toBeNull()
        expect(requests).toEqual([])
    })
})
