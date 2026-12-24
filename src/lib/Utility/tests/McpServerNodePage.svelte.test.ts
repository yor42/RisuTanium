// @vitest-environment jsdom

/**
 * The MCP server pages on a Node-served page: the library, the sheet, the workspace section and the editor hide what a
 * Node page cannot run (program servers, program starters, the kind choice, the page LAN permission) and name an
 * OAuth-bound server as needing sign-in. Everything is render-only: the stored records and workspace configs are compared
 * before and after.
 * (NM) = new-behaviour test; (CG) = compatibility guard (the desktop rows live in the existing suites of each page).
 *
 * REAL: the four pages, the row helper, the record writers, `signInServer` (it answers app-only off Tauri), the workspace
 * reference writers. MOCKED: `DBState` (a `$state` object), the platform flags (a Node page), `nodeCaps` (the server's
 * `privateProxy`), the dialogs, the consent stores (read counters), the key vault wrap and the restore and storage guards.
 */
import { writable } from 'svelte/store'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    confirm: vi.fn(async (_message: string) => true),
    notice: vi.fn(),
    grant: vi.fn(async () => ({ granted: true, persisted: true })),
    revoke: vi.fn(async () => ({ persisted: true })),
    allowPrivateReads: 0,
    consentReads: 0,
    privateProxy: false,
    capsFail: false,
    sent: 0,
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selectedCharID: writable(-1), selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/platform', async (importOriginal) => {
    const original = await importOriginal<typeof import('src/ts/platform')>()
    return { ...original, isTauri: false, isNodeServer: true }
})
vi.mock('src/ts/storage/nodeStorage', () => ({
    nodeCaps: async () => {
        if (h.capsFail) {
            throw new Error('caps failed')
        }
        return { ok: true, workspace: true, libraryProxy: true, privateProxy: h.privateProxy, serverClockOffset: 0 }
    },
    nodeServerAuthHeader: async () => 'auth',
}))
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm, alertNormal: h.notice, alertInput: vi.fn(), alertSelect: vi.fn() }))
vi.mock('src/ts/network/privateNetworkConsent', () => ({ getAllowPrivate: vi.fn(async () => { h.allowPrivateReads++; return false }) }))
vi.mock('src/ts/network/mcpServerNetworkConsent', () => ({
    revokeServerLanConsent: h.revoke,
    grantServerLanConsent: h.grant,
    hasServerLanConsent: vi.fn(async () => { h.consentReads++; return false }),
}))
vi.mock('src/ts/process/mcp/stdioSpawn', () => ({ stdioSpawnRefusal: () => 'not the desktop' }))
vi.mock('src/ts/process/mcp/stdioApproval', () => ({
    workspaceStdioDeclined: () => false,
    resetWorkspaceStdioDecline: vi.fn(),
}))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('src/ts/skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('src/ts/android/keyVault', () => ({
    wrapKey: vi.fn((plain: string) => Promise.resolve({ ok: true as const, value: Buffer.from('ENV:' + Buffer.from(plain).toString('hex')).toString('base64') })),
    unwrapKey: vi.fn((envelope: string) => Promise.resolve({
        ok: true as const,
        value: Buffer.from(Buffer.from(envelope, 'base64').toString().slice(4), 'hex').toString(),
    })),
    watchdogFired: () => false,
}))

import { language } from 'src/lang'
import { setNodeLibrarySourceForTests } from 'src/ts/network/untrustedFetch'
import { resetVaultStoreForTest } from 'src/ts/connections/keyVaultStore.svelte'
import { addServerRecord, writeServerRecord, type ModelSeams } from 'src/ts/process/mcp/library/mcpServerModel.svelte'
import { resetOAuthStoreForTests } from 'src/ts/process/mcp/library/mcpOAuthStore'
import { enableMcpServer } from 'src/ts/process/utility/workspace/workspaceConfig'
import { createWorkspace } from 'src/ts/process/utility/workspace/workspaceModel.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import McpServerEditor from '../McpServerEditor.svelte'
import McpServerLibrary from '../McpServerLibrary.svelte'
import McpServerSheet from '../McpServerSheet.svelte'
import WorkspaceServers from '../WorkspaceServers.svelte'

const page = language.utility.servers.page
const editorText = language.utility.servers.editor
const workspaceText = language.utility.servers.workspace
const REV = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const ID_HTTP = '0b9c1d2e-3f40-4a51-8b62-73c84d95e6f7'
const ID_STDIO = '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d'
const ID_OAUTH = '7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f'
const ID_LAN = '9e0f1a2b-3c4d-4e5f-8a6b-7c8d9e0f1a2b'
const LAN_URL = 'http://10.0.0.7:8080/mcp'
const BINDING = { url: 'https://auth.docs.invalid/mcp', clientId: 'client-1', tokenUrl: 'https://auth.docs.invalid/token', at: 5 }

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function mountInto(component: Parameters<typeof mount>[0], props: Record<string, unknown>): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(component, { target, props })
    mounted.push({ instance, target })
    flushSync()
    return target
}

const all = (root: HTMLElement, testId: string) => Array.from(root.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`))
const maybe = (root: HTMLElement, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)

function buttonIn(root: Element, label: string): HTMLButtonElement {
    const found = Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === label)
    if (!found) {
        throw new Error(`no button "${label}"`)
    }
    return found
}

function seams(id: string): ModelSeams {
    return { newId: () => id, newRev: () => REV, now: () => 1700000000000 }
}

function addHttp(id: string, name: string, url = 'https://docs.invalid/mcp'): void {
    expect(addServerRecord({ kind: 'http', name, url }, seams(id)).ok).toBe(true)
}

function addStdio(id: string, name: string): void {
    expect(addServerRecord({ kind: 'stdio', name, command: 'npx', args: ['-y', 'some-server'] }, seams(id)).ok).toBe(true)
}

/** A server the user signed in to, as the writer leaves it, with its refresh key held. */
function addSignedIn(id: string, name: string): void {
    addHttp(id, name, BINDING.url)
    expect(writeServerRecord(id, { oauth: BINDING, values: { refresh: 'REFRESH-1', clientSecret: 'SECRET-1' } }, 'oauth-write').ok).toBe(true)
}

const stored = () => JSON.stringify($state.snapshot(DBState.db.utilityMcpServers)) + JSON.stringify($state.snapshot(DBState.db.utilityWorkspaces))

beforeEach(() => {
    resetVaultStoreForTest()
    resetOAuthStoreForTests()
    h.confirm.mockClear()
    h.notice.mockClear()
    h.grant.mockClear()
    h.revoke.mockClear()
    h.allowPrivateReads = 0
    h.consentReads = 0
    h.privateProxy = false
    h.capsFail = false
    h.sent = 0
    setNodeLibrarySourceForTests({
        fetch: async () => { h.sent++; throw new Error('nothing may be sent') },
        authHeader: async () => 'auth',
    })
    DBState.db = {} as unknown as Database
    resetPageStorageModeForTests()
    setPageStorageMode({ kind: 'store2' })
})

afterEach(() => {
    while (mounted.length > 0) {
        const entry = mounted.pop()!
        unmount(entry.instance)
        entry.target.remove()
    }
    resetVaultStoreForTest()
    resetOAuthStoreForTests()
    resetPageStorageModeForTests()
    setNodeLibrarySourceForTests()
})

describe('M2-T8 the library on a Node page (NM)', () => {
    test('program records and the program starter are not shown; the web starter is; nothing is written', () => {
        addHttp(ID_HTTP, 'Docs')
        addStdio(ID_STDIO, 'Local files')
        const before = stored()
        const root = mountInto(McpServerLibrary, { onclose: () => {} })
        expect(all(root, 'server-name').map((node) => node.textContent)).toEqual(['Docs'])
        expect(all(root, 'server-kind').map((node) => node.textContent)).toEqual([page.kindHttp])
        expect(all(root, 'server-desktop-only')).toHaveLength(0)
        expect(all(root, 'server-starter')).toHaveLength(1)
        expect(root.textContent).toContain('DeepWiki')
        expect(root.textContent).not.toContain('Filesystem')
        expect(maybe(root, 'server-starter-folder-rights')).toBeNull()
        expect(stored()).toBe(before)
    })

    test('when every record is a program the list is empty, not the "no servers" line', () => {
        addStdio(ID_STDIO, 'Local files')
        const root = mountInto(McpServerLibrary, { onclose: () => {} })
        expect(maybe(root, 'server-empty')).toBeNull()
        expect(all(root, 'server-entry')).toHaveLength(0)
    })

    test('a readable duplicate program entry is hidden with the others', () => {
        addStdio(ID_STDIO, 'Local files')
        const list = DBState.db.utilityMcpServers as unknown as unknown[]
        list.push({ ...($state.snapshot(list[0]) as object), name: 'Copy' })
        const root = mountInto(McpServerLibrary, { onclose: () => {} })
        expect(all(root, 'server-entry')).toHaveLength(0)
    })

    test('a private-address library row shows the server-must-allow label when privateProxy is off, nothing when on, never the page permission', async () => {
        addHttp(ID_LAN, 'Lan', LAN_URL)
        const off = mountInto(McpServerLibrary, { onclose: () => {} })
        await vi.waitFor(() => expect(all(off, 'server-needs-server-lan').map((node) => node.textContent)).toEqual([page.needsServerLan]))
        h.privateProxy = true
        const on = mountInto(McpServerLibrary, { onclose: () => {} })
        await vi.waitFor(() => expect(all(on, 'server-entry')).toHaveLength(1))
        await Promise.resolve()
        expect(all(on, 'server-needs-server-lan')).toHaveLength(0)
        expect(h.allowPrivateReads).toBe(0)
        expect(h.consentReads).toBe(0)
    })

    test('a failed caps read shows the label; a public-address row never shows it', async () => {
        h.capsFail = true
        addHttp(ID_LAN, 'Lan', LAN_URL)
        addHttp(ID_HTTP, 'Docs')
        const root = mountInto(McpServerLibrary, { onclose: () => {} })
        await vi.waitFor(() => expect(all(root, 'server-needs-server-lan')).toHaveLength(1))
    })

    test('T6 an OAuth-bound server with its refresh key held reads signed-in, as in the app', () => {
        addSignedIn(ID_OAUTH, 'Auth')
        const root = mountInto(McpServerLibrary, { onclose: () => {} })
        expect(all(root, 'server-signin-badge').map((node) => node.textContent)).toEqual([page.signedIn])
    })
})

describe('M2-T8 the sheet on a Node page (NM)', () => {
    test('program records are not offered', () => {
        addHttp(ID_HTTP, 'Docs')
        addStdio(ID_STDIO, 'Local files')
        const workspaceId = createWorkspace('Notes')
        const root = mountInto(McpServerSheet, { workspaceId, onclose: () => {} })
        expect(all(root, 'server-sheet-name').map((node) => node.textContent)).toEqual(['Docs'])
    })
})

describe('M2-T8 the workspace section on a Node page (NM)', () => {
    function workspaceWith(...ids: string[]): string {
        const workspaceId = createWorkspace('Notes')
        for (const id of ids) {
            expect(enableMcpServer(workspaceId, id).ok).toBe(true)
        }
        return workspaceId
    }

    test('a program row is not shown and the config is untouched', async () => {
        addHttp(ID_HTTP, 'Docs')
        addStdio(ID_STDIO, 'Local files')
        const id = workspaceWith(ID_HTTP, ID_STDIO)
        const before = stored()
        const root = mountInto(WorkspaceServers, { workspaceId: id, workspaceName: 'Notes' })
        await vi.waitFor(() => expect(all(root, 'workspace-server-name').map((node) => node.textContent)).toEqual(['Docs']))
        expect(stored()).toBe(before)
    })

    test('a private-address row follows the server: needs the server to allow it when privateProxy is off, no label when on, the page permission never read', async () => {
        addHttp(ID_LAN, 'Lan', LAN_URL)
        const id = workspaceWith(ID_LAN)
        const off = mountInto(WorkspaceServers, { workspaceId: id, workspaceName: 'Notes' })
        await vi.waitFor(() => expect(all(off, 'workspace-server-run').map((node) => node.textContent)).toEqual([workspaceText.run.needsServerLan]))
        expect(workspaceText.run.needsServerLan).not.toBe(workspaceText.run.needsLan)
        h.privateProxy = true
        // The server's answer is read once per mount; a fresh mount reads the changed answer.
        const on = mountInto(WorkspaceServers, { workspaceId: id, workspaceName: 'Notes' })
        await vi.waitFor(() => expect(all(on, 'workspace-server-run')).toHaveLength(0))
        expect(h.allowPrivateReads).toBe(0)
        expect(h.consentReads).toBe(0)
    })

    test('a failed caps read leaves a private-address row needing the server to allow it, not allowed', async () => {
        h.capsFail = true
        addHttp(ID_LAN, 'Lan', LAN_URL)
        const id = workspaceWith(ID_LAN)
        const root = mountInto(WorkspaceServers, { workspaceId: id, workspaceName: 'Notes' })
        await vi.waitFor(() => expect(all(root, 'workspace-server-run').map((node) => node.textContent)).toEqual([workspaceText.run.needsServerLan]))
    })

    test('T6 an OAuth-bound row with its refresh key held reads signed-in, as in the app', async () => {
        addSignedIn(ID_OAUTH, 'Auth')
        const id = workspaceWith(ID_OAUTH)
        const root = mountInto(WorkspaceServers, { workspaceId: id, workspaceName: 'Notes' })
        // A signed-in row shows no run label.
        await vi.waitFor(() => expect(all(root, 'workspace-server-name')).toHaveLength(1))
        await new Promise((resolve) => setTimeout(resolve, 0))
        flushSync()
        expect(all(root, 'workspace-server-run').map((node) => node.textContent)).toEqual([])
    })
})

describe('M2-T8 the editor on a Node page (NM)', () => {
    test('a new server has no kind choice, only the web kind', () => {
        const root = mountInto(McpServerEditor, { entryId: null, onclose: () => {} })
        expect(maybe(root, 'server-editor-kind')).toBeNull()
        expect(maybe(root, 'server-editor-kind-label')?.textContent).toBe(page.kindHttp)
        expect(maybe(root, 'server-editor-url-label') ?? root.querySelector('#server-editor-url-label')).not.toBeNull()
    })

    test('a private-address server shows no LAN toggle', async () => {
        addHttp(ID_LAN, 'Lan', LAN_URL)
        const root = mountInto(McpServerEditor, { entryId: ID_LAN, onclose: () => {} })
        await Promise.resolve()
        flushSync()
        expect(maybe(root, 'server-editor-lan')).toBeNull()
        expect(h.consentReads).toBe(0)
    })

    test('T6e-i sign-in on a private-address server the host does not allow shows the server-LAN notice, asks no question and sends nothing', async () => {
        addHttp(ID_LAN, 'Lan', LAN_URL)
        const before = stored()
        const root = mountInto(McpServerEditor, { entryId: ID_LAN, onclose: () => {} })
        buttonIn(root, editorText.signIn).click()
        await vi.waitFor(() => expect(h.notice).toHaveBeenCalledWith(language.utility.servers.needsServerLan('Lan')))
        expect(h.sent).toBe(0)
        expect(h.confirm).not.toHaveBeenCalled()
        // The page consent answers no, so the question is reachable: a Node page must neither read nor write it.
        expect(h.allowPrivateReads).toBe(0)
        expect(h.consentReads).toBe(0)
        expect(h.grant).not.toHaveBeenCalled()
        expect(h.revoke).not.toHaveBeenCalled()
        expect(stored()).toBe(before)
    })

    test('T6e-ii the same server with the host allowing private addresses is probed through the server and, answering 200, needs no sign-in', async () => {
        h.privateProxy = true
        addHttp(ID_LAN, 'Lan', LAN_URL)
        setNodeLibrarySourceForTests({
            fetch: async () => { h.sent++; return new Response('{}', { status: 200 }) },
            authHeader: async () => 'auth',
        })
        const root = mountInto(McpServerEditor, { entryId: ID_LAN, onclose: () => {} })
        buttonIn(root, editorText.signIn).click()
        await vi.waitFor(() => expect(h.notice).toHaveBeenCalledWith(language.utility.servers.signIn.notNeeded('Lan')))
        expect(h.sent).toBe(1)
        expect(h.allowPrivateReads).toBe(0)
        expect(h.consentReads).toBe(0)
    })
})
