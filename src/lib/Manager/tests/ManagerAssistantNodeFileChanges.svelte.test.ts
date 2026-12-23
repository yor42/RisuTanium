// @vitest-environment jsdom

/**
 * The "Make file changes without asking" switch under the workspace folder switch of the assistant detail (#2608, T3b-16).
 * REAL: the component, the page API, the grants writer and reader over a memory byte store. MOCKED: `stores.svelte` (a `$state`
 * `DBState`) and the server, which is the fetch seam (`fs/bound` answers in the server's `{ ok, on, epochs }` shape).
 * (NR) = new-rule regression: the base has no such switch. (CG) = guard.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: vi.fn() }))
vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})

import { language } from 'src/lang'
import { setNodeCapsSourceForTests } from 'src/ts/storage/nodeStorage'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import { setNodeFolderSourceForTests } from 'src/ts/process/mcp/folder/folderBackendNode'
import { addFolderTierGrant, lookupFolderTierGrant, resetToolGrantsForTests } from 'src/ts/process/mcp/toolGrants'
import ManagerAssistantNodeWorkspace from '../ManagerAssistantNodeWorkspace.svelte'

const ID = 'aaaaaaaa-1111-4111-8111-11111111111a'
const SCOPE = `assistant:${ID}`
const E1 = '1'.repeat(32)
const E2 = '2'.repeat(32)
const GRANTS_KEY = 'consent/workspace-tool-grants.json'
const mounted: Array<{ instance: object, target: HTMLElement }> = []

/** The stub server: the folder's switch, the epoch `fs/bound` reports for it (successive answers; the last repeats) and a failure mode. */
let server: { on: boolean, epochs: Array<string | 'down'>, boundCalls: number, listStatus: number }
let store: MemoryByteStore

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status })
}

function mountSwitch(props: { disabled?: boolean } = {}): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(ManagerAssistantNodeWorkspace, { target, props: { id: ID, ...props } }), target })
    flushSync()
    return target
}

const byId = (root: ParentNode, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const workspaceSwitch = (root: ParentNode) => byId(root, 'manager-node-workspace-switch') as HTMLButtonElement | null
const changesSwitch = (root: ParentNode) => byId(root, 'manager-node-file-changes-switch') as HTMLButtonElement | null

async function shown(root: HTMLElement): Promise<void> {
    await vi.waitFor(() => expect(workspaceSwitch(root)).not.toBeNull())
    await vi.waitFor(() => expect(root.querySelector('[data-testid="manager-node-workspace-read-failed"], [data-testid="manager-node-workspace-help"]')).not.toBeNull())
    await settled()
}

/** Lets the loads that follow a mount or a tap finish: the server answers are immediate, so a few macrotasks are enough. */
async function settled(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 30))
    flushSync()
}

function storedRows(): Record<string, Record<string, unknown>> {
    const file = store.files.get(GRANTS_KEY)
    if (file === undefined) {
        return {}
    }
    const parsed = JSON.parse(new TextDecoder().decode(file)) as { grants: Record<string, Record<string, Record<string, Record<string, unknown>>>> }
    return parsed.grants[SCOPE]?.['internal:folder'] ?? {}
}

async function sha256Hex(text: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

beforeEach(() => {
    server = { on: true, epochs: [E1], boundCalls: 0, listStatus: 200 }
    store = createMemoryByteStore()
    h.store = store
    resetToolGrantsForTests()
    ;(DBState as unknown as { db: unknown }).db = { utilityAssistants: [{ v: 1, id: ID, presetId: 'p1' }] }
    setPageStorageMode({ kind: 'store2' })
    Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
    setNodeFolderSourceForTests({
        origin: 'http://h',
        authHeader: async () => 't',
        fetch: async (url, init) => {
            const path = url.slice('http://h'.length)
            if (init.method === 'GET') {
                if (server.listStatus !== 200) {
                    return json({}, server.listStatus)
                }
                return json({ root: true, maxBytes: 1, maxFiles: 1, folders: [{ id: ID, on: server.on, files: 0, bytes: 0 }], unknown: [] })
            }
            if (init.method === 'PUT') {
                server.on = JSON.parse(String(init.body)).on
                return json({ ok: true, on: server.on })
            }
            if (init.method === 'POST' && path === '/api/workspace/fs/bound') {
                const answer = server.epochs[Math.min(server.boundCalls++, server.epochs.length - 1)]
                if (answer === 'down') {
                    return json({}, 500)
                }
                return json({ ok: true, on: server.on ? [ID] : [], epochs: server.on ? { [ID]: answer } : {} })
            }
            return json({}, 404)
        },
    })
    setNodeCapsSourceForTests({ fetch: async () => json({ workspace: 1, now: Date.now() }), authHeader: async () => 't' })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'error').mockImplementation(() => { })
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
    resetToolGrantsForTests()
    h.store = null
    vi.restoreAllMocks()
})

describe('T3b-16 the file-changes switch', () => {
    test('(NR) a page with no server workspace shows no switch', async () => {
        Reflect.deleteProperty(globalThis, '__NODE__')
        const root = mountSwitch()
        await settled()

        expect(changesSwitch(root)).toBeNull()
        expect(byId(root, 'manager-node-file-changes-help')).toBeNull()
    })

    test('(NR) with the folder on and no saved row it shows its label and help, off', async () => {
        const root = mountSwitch()
        await shown(root)

        expect(changesSwitch(root)!.textContent).toContain('Make file changes without asking')
        expect(changesSwitch(root)!.textContent).toContain(language.utility.manager.nodeFileChangesSwitch)
        expect(byId(root, 'manager-node-file-changes-help')!.textContent).toBe(language.utility.manager.nodeFileChangesHelp)
        expect(byId(root, 'manager-node-file-changes-help')!.getAttribute('data-part')).toBe('manager-node-file-changes-help')
        expect(changesSwitch(root)!.getAttribute('aria-checked')).toBe('false')
        expect(changesSwitch(root)!.disabled).toBe(false)
    })

    test('(NR) with the workspace folder off it is disabled, reads off and a tap sends nothing', async () => {
        server.on = false
        const root = mountSwitch()
        await shown(root)

        expect(changesSwitch(root)!.disabled).toBe(true)
        expect(changesSwitch(root)!.getAttribute('aria-checked')).toBe('false')
        changesSwitch(root)!.click()
        await settled()
        expect(server.boundCalls).toBe(0)
        expect(storedRows()).toEqual({})
    })

    test('(NR) on writes the row for the folder root under the fresh epoch and shows on', async () => {
        const root = mountSwitch()
        await shown(root)

        changesSwitch(root)!.click()
        await vi.waitFor(() => expect(changesSwitch(root)!.getAttribute('aria-checked')).toBe('true'))

        const row = storedRows()['folder-write']
        expect(row).toMatchObject({ cap: 'folder-write', exp: null, epoch: E1 })
        expect(row.root).toBe(await sha256Hex(JSON.stringify(['node-workspace', ID])))
        expect(await lookupFolderTierGrant(SCOPE, row.root as string, 'folder-write', E1)).toBe('active')
        expect(byId(root, 'manager-node-workspace-notice')).toBeNull()
    })

    test('(NR) a row saved under the epoch the server reports now reads on at load; a row of another epoch reads off', async () => {
        await addFolderTierGrant(SCOPE, await sha256Hex(JSON.stringify(['node-workspace', ID])), 'folder-write', E1)
        const live = mountSwitch()
        await shown(live)
        expect(changesSwitch(live)!.getAttribute('aria-checked')).toBe('true')

        server.epochs = [E2]
        server.boundCalls = 0
        const dead = mountSwitch()
        await shown(dead)
        expect(changesSwitch(dead)!.getAttribute('aria-checked')).toBe('false')
    })

    test('(NR) when the epoch changes between the save and the re-read the switch shows off', async () => {
        server.epochs = [E1, E2]
        const root = mountSwitch()
        await shown(root)
        server.boundCalls = 0

        changesSwitch(root)!.click()
        await settled()

        expect(changesSwitch(root)!.getAttribute('aria-checked')).toBe('false')
    })

    test('(NR) a failed re-read after the save keeps the state the switch showed', async () => {
        server.epochs = [E1, 'down']
        const root = mountSwitch()
        await shown(root)
        server.boundCalls = 0

        changesSwitch(root)!.click()
        await settled()

        expect(storedRows()['folder-write']).toMatchObject({ epoch: E1 })
        expect(changesSwitch(root)!.getAttribute('aria-checked')).toBe('false')
        expect(byId(root, 'manager-node-workspace-notice')).toBeNull()
    })

    test('(NR) a re-read that fails after the save keeps the earlier value even when the reload then reads the saved row', async () => {
        server.epochs = [E1, 'down', E1]
        const root = mountSwitch()
        await shown(root)
        server.boundCalls = 0

        changesSwitch(root)!.click()
        await settled()

        expect(storedRows()['folder-write']).toMatchObject({ epoch: E1 })
        expect(server.boundCalls).toBeGreaterThanOrEqual(3)
        expect(changesSwitch(root)!.getAttribute('aria-checked')).toBe('false')
    })

    test('(NR) an epoch that cannot be read writes nothing and shows the failure alert', async () => {
        server.epochs = ['down']
        const root = mountSwitch()
        await shown(root)

        changesSwitch(root)!.click()
        await vi.waitFor(() => expect(byId(root, 'manager-node-workspace-notice')).not.toBeNull())

        expect(byId(root, 'manager-node-workspace-notice')!.textContent).toBe(language.utility.manager.nodeFileChangesFailed)
        expect(byId(root, 'manager-node-workspace-notice')!.getAttribute('data-part')).toBe('manager-alert')
        expect(storedRows()).toEqual({})
        expect(changesSwitch(root)!.getAttribute('aria-checked')).toBe('false')
    })

    test('(NR) off takes back the file-changes and the delete slot', async () => {
        const rootKey = await sha256Hex(JSON.stringify(['node-workspace', ID]))
        await addFolderTierGrant(SCOPE, rootKey, 'folder-write', E1)
        await addFolderTierGrant(SCOPE, rootKey, 'folder-delete', E1)
        const root = mountSwitch()
        await shown(root)
        expect(changesSwitch(root)!.getAttribute('aria-checked')).toBe('true')

        changesSwitch(root)!.click()
        await vi.waitFor(() => expect(changesSwitch(root)!.getAttribute('aria-checked')).toBe('false'))

        expect(storedRows()).toEqual({})
    })

    test('(NR) turning the workspace off makes the file-changes switch read off and disabled', async () => {
        const rootKey = await sha256Hex(JSON.stringify(['node-workspace', ID]))
        await addFolderTierGrant(SCOPE, rootKey, 'folder-write', E1)
        const root = mountSwitch()
        await shown(root)
        expect(changesSwitch(root)!.getAttribute('aria-checked')).toBe('true')

        workspaceSwitch(root)!.click()
        await vi.waitFor(() => expect(workspaceSwitch(root)!.getAttribute('aria-checked')).toBe('false'))
        await settled()

        expect(changesSwitch(root)!.getAttribute('aria-checked')).toBe('false')
        expect(changesSwitch(root)!.disabled).toBe(true)
    })

    test('(NR) a list that cannot be read disables the switch and reads off', async () => {
        server.listStatus = 500
        const root = mountSwitch()
        await vi.waitFor(() => expect(byId(root, 'manager-node-workspace-read-failed')).not.toBeNull())

        expect(changesSwitch(root)!.disabled).toBe(true)
        expect(changesSwitch(root)!.getAttribute('aria-checked')).toBe('false')
    })

    test('(CG) the switch is disabled while the assistant is being deleted', async () => {
        const root = mountSwitch({ disabled: true })
        await shown(root)

        expect(changesSwitch(root)!.disabled).toBe(true)
        changesSwitch(root)!.click()
        await settled()
        expect(storedRows()).toEqual({})
    })
})
