// @vitest-environment jsdom

/**
 * The workspace folder switch of the assistant detail on a Node-served page (#2618). REAL: the component, the page API and the
 * consent seam of the Node backend. MOCKED: `stores.svelte` (a `$state` `DBState`) and the server, which is the fetch seam.
 * (NR) = new-rule regression: the base has no such component.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})

// The files panel has its own tests; here it would add its own requests to the exact request lists below.
vi.mock('../ManagerAssistantWorkspaceFiles.svelte', () => ({ default: function ManagerAssistantWorkspaceFilesStub() { } }))
vi.mock('../ManagerAssistantWorkspaceUndo.svelte', () => ({ default: function ManagerAssistantWorkspaceUndoStub() { } }))

import { language } from 'src/lang'
import { setNodeCapsSourceForTests } from 'src/ts/storage/nodeStorage'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import { setNodeFolderSourceForTests } from 'src/ts/process/mcp/folder/folderBackendNode'
import ManagerAssistantNodeWorkspace from '../ManagerAssistantNodeWorkspace.svelte'

const ID = 'aaaaaaaa-1111-4111-8111-11111111111a'
const mounted: Array<{ instance: object, target: HTMLElement }> = []

/** The stub server's view of the one assistant folder. */
let server: { on: boolean, files: number | null, listStatus: number, putStatus: number, putCode: string | null, entry: boolean }
let requests: string[] = []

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
const toggle = (root: ParentNode) => byId(root, 'manager-node-workspace-switch') as HTMLButtonElement | null

async function shown(root: HTMLElement): Promise<void> {
    await vi.waitFor(() => expect(toggle(root)).not.toBeNull())
    await vi.waitFor(() => expect(requests).toContain('GET /api/workspace'))
    await vi.waitFor(() => expect(root.querySelector('[data-testid="manager-node-workspace-read-failed"], [data-testid="manager-node-workspace-help"]')).not.toBeNull())
}

beforeEach(() => {
    requests = []
    server = { on: false, files: 0, listStatus: 200, putStatus: 200, putCode: null, entry: true }
    ;(DBState as unknown as { db: unknown }).db = { utilityAssistants: [{ v: 1, id: ID, presetId: 'p1' }] }
    setPageStorageMode({ kind: 'store2' })
    Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
    setNodeFolderSourceForTests({
        origin: 'http://h',
        authHeader: async () => 't',
        fetch: async (url, init) => {
            requests.push(`${init.method} ${url.slice('http://h'.length)}`)
            if (init.method === 'GET') {
                if (server.listStatus !== 200) {
                    return json({}, server.listStatus)
                }
                return json({ root: true, maxBytes: 1, maxFiles: 1, folders: server.entry ? [{ id: ID, on: server.on, files: server.files, bytes: 0 }] : [], unknown: [] })
            }
            if (init.method === 'PUT') {
                if (server.putStatus === 200) {
                    server.on = JSON.parse(String(init.body)).on
                    return json({ ok: true, on: server.on })
                }
                return json(server.putCode === null ? {} : { ok: false, code: server.putCode }, server.putStatus)
            }
            return json({}, 404)
        },
    })
    setNodeCapsSourceForTests({ fetch: async () => json({ workspace: 1, now: Date.now() }), authHeader: async () => 't' })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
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

describe('T-UI1 the switch row', () => {
    test('(NR) a page that is not a Node page shows nothing and asks nothing', async () => {
        Reflect.deleteProperty(globalThis, '__NODE__')
        const root = mountSwitch()
        await new Promise((resolve) => setTimeout(resolve, 20))

        expect(toggle(root)).toBeNull()
        expect(requests).toEqual([])
    })

    test('(NR) a server without the workspace cap shows nothing and asks nothing', async () => {
        setNodeCapsSourceForTests({ fetch: async () => json({ now: 1 }), authHeader: async () => 't' })
        const root = mountSwitch()
        await new Promise((resolve) => setTimeout(resolve, 20))

        expect(toggle(root)).toBeNull()
        expect(requests).toEqual([])
    })

    test('(NR) the row shows the switch off with the help text, which carries the undo-copies sentence', async () => {
        const root = mountSwitch()
        await shown(root)

        expect(toggle(root)!.getAttribute('aria-checked')).toBe('false')
        expect(toggle(root)!.textContent).toContain(language.utility.manager.nodeWorkspaceSwitch)
        expect(byId(root, 'manager-node-workspace-help')!.textContent).toBe(language.utility.manager.nodeWorkspaceHelp)
        expect(language.utility.manager.nodeWorkspaceHelp).toContain('Undo')
        expect(byId(root, 'manager-node-workspace-existing')).toBeNull()
    })

    test('(RR) the help text says the undo copies are shared with this assistant\'s scheduled runs, not with every assistant', async () => {
        const root = mountSwitch()
        await shown(root)

        const help = byId(root, 'manager-node-workspace-help')!.textContent
        expect(help).toContain("this assistant's scheduled runs")
        expect(help).not.toContain('every assistant')
    })

    test.each([[3, 3], [null, null]] as [number | null, number | null][])('(NR) a folder with %s files names them while the switch is off', async (files, count) => {
        server.files = files
        const root = mountSwitch()
        await shown(root)

        expect(byId(root, 'manager-node-workspace-existing')!.textContent).toBe(language.utility.manager.nodeWorkspaceExisting(count))
    })

    test('(NR) no line for an empty folder or a switch with no folder', async () => {
        server.files = 0
        const empty = mountSwitch()
        await shown(empty)
        expect(byId(empty, 'manager-node-workspace-existing')).toBeNull()

        server.entry = false
        const none = mountSwitch()
        await vi.waitFor(() => expect(none.querySelector('[data-testid="manager-node-workspace-help"]')).not.toBeNull())
        expect(byId(none, 'manager-node-workspace-existing')).toBeNull()
    })

    test('(NR) a switch that is on shows no existing-files line', async () => {
        server.on = true
        server.files = 3
        const root = mountSwitch()
        await shown(root)

        expect(toggle(root)!.getAttribute('aria-checked')).toBe('true')
        expect(byId(root, 'manager-node-workspace-existing')).toBeNull()
    })

    test('(NR) a tap sends the switch and reads the list again', async () => {
        const root = mountSwitch()
        await shown(root)
        requests.length = 0

        toggle(root)!.click()
        await vi.waitFor(() => expect(toggle(root)!.getAttribute('aria-checked')).toBe('true'))

        // The reload of a folder that is on also reads the epoch for the file-changes switch (the stub answers 404, which reads off).
        expect(requests).toEqual([`PUT /api/workspace/${ID}/switch`, 'GET /api/workspace', 'POST /api/workspace/fs/bound'])
        expect(byId(root, 'manager-node-workspace-notice')).toBeNull()
    })

    test.each([
        ['a refusal by the server', 409, 'root-refused', () => language.utility.manager.nodeWorkspaceServerRefused],
        ['any other failure', 500, null, () => language.utility.manager.nodeWorkspaceSwitchFailed],
    ] as [string, number, string | null, () => string][])('(NR) %s leaves the switch off and says so', async (_label, status, code, text) => {
        const root = mountSwitch()
        await shown(root)
        server.putStatus = status
        server.putCode = code

        toggle(root)!.click()
        await vi.waitFor(() => expect(byId(root, 'manager-node-workspace-notice')).not.toBeNull())

        expect(byId(root, 'manager-node-workspace-notice')!.textContent).toBe(text())
        expect(toggle(root)!.getAttribute('aria-checked')).toBe('false')
    })

    test('(NR) a list that cannot be read disables the switch and says so', async () => {
        server.listStatus = 500
        const root = mountSwitch()
        await vi.waitFor(() => expect(byId(root, 'manager-node-workspace-read-failed')).not.toBeNull())

        expect(byId(root, 'manager-node-workspace-read-failed')!.textContent).toBe(language.utility.manager.nodeWorkspaceReadFailed)
        expect(toggle(root)!.disabled).toBe(true)
        toggle(root)!.click()
        expect(requests.filter((request) => request.startsWith('PUT'))).toEqual([])
    })

    test('(NR) the switch is off while the assistant is being deleted', async () => {
        const root = mountSwitch({ disabled: true })
        await shown(root)

        expect(toggle(root)!.disabled).toBe(true)
        toggle(root)!.click()
        expect(requests.filter((request) => request.startsWith('PUT'))).toEqual([])
    })
})
