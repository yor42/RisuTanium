// @vitest-environment jsdom

/**
 * The MCP server library page: rows, remove with its confirm and LAN consent revoke, starters, bidi escaping.
 * (NM) = new-behaviour test on new code; (CG) = compatibility guard.
 *
 * REAL: the page, the editor it hosts, the record model and its writers (records are writer output; a "newer" record is
 * writer output plus a labelled key), the row helper, the workspace reference reader. MOCKED: `DBState` (a `$state` object),
 * the dialogs, the consent store (its own tests cover it), `stdioSpawnRefusal` and the restore and storage-mode guards.
 */
import { writable } from 'svelte/store'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    confirm: vi.fn(async (_message: string) => true),
    revoke: vi.fn(async (_id: string) => ({ persisted: true })),
    refusal: null as string | null,
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selectedCharID: writable(-1), selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm, alertNormal: vi.fn(), alertInput: vi.fn(), alertSelect: vi.fn() }))
vi.mock('src/ts/network/mcpServerNetworkConsent', () => ({
    revokeServerLanConsent: h.revoke,
    grantServerLanConsent: vi.fn(async () => ({ granted: false, persisted: false })),
    hasServerLanConsent: vi.fn(async () => false),
}))
vi.mock('src/ts/process/mcp/stdioSpawn', () => ({ stdioSpawnRefusal: () => h.refusal }))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('src/ts/storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('src/ts/skills/registry', () => ({ bundledFor: () => [] }))

import { language } from 'src/lang'
import {
    addServerRecord, writeServerRecord, type ModelSeams,
} from 'src/ts/process/mcp/library/mcpServerModel.svelte'
import { FILESYSTEM_STARTER_VERSION } from 'src/ts/process/mcp/library/mcpStarters'
import { resolveMcpRefs } from 'src/ts/process/utility/workspace/workspaceConfig'
import { DBState } from 'src/ts/stores.svelte'
import McpServerLibrary from '../McpServerLibrary.svelte'
import librarySource from '../McpServerLibrary.svelte?raw'

const page = language.utility.servers.page
const REV = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const ID_A = '0b9c1d2e-3f40-4a51-8b62-73c84d95e6f7'
const ID_B = '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d'
const ID_C = '7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(McpServerLibrary, { target, props: { onclose: () => {} } })
    mounted.push({ instance, target })
    flushSync()
    return target
}

function all(root: HTMLElement, testId: string): HTMLElement[] {
    return Array.from(root.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`))
}

function maybe(root: HTMLElement, testId: string): HTMLElement | null {
    return root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
}

function buttonIn(root: Element, label: string): HTMLButtonElement {
    const found = Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === label)
    if (!found) {
        throw new Error(`no button "${label}"`)
    }
    return found
}

function buttonsIn(root: Element): string[] {
    return Array.from(root.querySelectorAll('button')).map((button) => button.textContent?.trim() ?? '')
}

function seams(id: string, over: ModelSeams = {}): ModelSeams {
    return { newId: () => id, newRev: () => REV, now: () => 1700000000000, ...over }
}

function reset(): void {
    DBState.db = {} as unknown as Database
}

function addHttp(id: string, name: string, url = 'https://docs.invalid/mcp'): void {
    expect(addServerRecord({ kind: 'http', name, url }, seams(id)).ok).toBe(true)
}

function addStdio(id: string, name: string, command = 'npx'): void {
    expect(addServerRecord({ kind: 'stdio', name, command, args: ['-y', 'some-server'] }, seams(id)).ok).toBe(true)
}

function liveList(): unknown[] {
    return DBState.db.utilityMcpServers as unknown as unknown[]
}

/** A second entry holding the first entry's id: the writer's own output copied, with a different name. */
function repeatEntry(index: number, name: string): unknown {
    return { ...($state.snapshot(liveList()[index]) as object), name }
}

function ids(): unknown[] {
    return ($state.snapshot(DBState.db.utilityMcpServers) as unknown as Array<{ id?: unknown }>).map((entry) => entry.id)
}

function referencing(...names: Array<[string, string]>): void {
    const ref = { id: ID_A, hash: 'a'.repeat(64), at: 1 }
    DBState.db.utilityWorkspaces = names.map(([id, name]) => ({
        id, name, createdAt: 1, files: [], config: { v: 1, enabledMcp: [ref] },
    })) as unknown as Database['utilityWorkspaces']
}

beforeEach(() => {
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    h.revoke.mockReset()
    h.revoke.mockResolvedValue({ persisted: true })
    h.refusal = null
    reset()
})

afterEach(() => {
    while (mounted.length > 0) {
        const entry = mounted.pop()!
        unmount(entry.instance)
        entry.target.remove()
    }
})

describe('U6 library rows (NM)', () => {
    test('readable rows show name, address or command line, kind and Edit; Remove is always there', () => {
        addHttp(ID_A, 'Docs')
        addStdio(ID_B, 'Local files')
        const root = open()
        const rows = all(root, 'server-entry')
        expect(rows).toHaveLength(2)
        expect(rows[0].textContent).toContain('Docs')
        expect(rows[0].textContent).toContain('https://docs.invalid/mcp')
        expect(rows[0].textContent).toContain(page.kindHttp)
        expect(rows[1].textContent).toContain('npx -y some-server')
        expect(rows[1].textContent).toContain(page.kindStdio)
        for (const row of rows) {
            expect(buttonsIn(row)).toEqual([page.edit, page.remove])
        }
    })

    test('an unreadable entry and a repeated id show their label and offer Remove only', () => {
        addHttp(ID_A, 'Docs')
        addHttp(ID_B, 'First')
        // A newer build's record: writer output plus a labelled version bump.
        const newer = { ...($state.snapshot(liveList()[0]) as object), id: ID_C, v: 2 }
        DBState.db.utilityMcpServers = [...liveList(), repeatEntry(1, 'Second'), newer] as unknown as Database['utilityMcpServers']
        const root = open()
        const rows = all(root, 'server-entry')
        expect(rows).toHaveLength(4)
        expect(buttonsIn(rows[0])).toEqual([page.edit, page.remove])
        for (const row of [rows[1], rows[2]]) {
            expect(row.textContent).toContain(page.duplicate)
            expect(buttonsIn(row)).toEqual([page.remove])
        }
        expect(rows[3].textContent).toContain(page.unreadable)
        expect(buttonsIn(rows[3])).toEqual([page.remove])
    })

    test('an unreadable list shows its notice, with no Add server and no starters', () => {
        DBState.db.utilityMcpServers = {} as unknown as Database['utilityMcpServers']
        const root = open()
        expect(maybe(root, 'server-list-unreadable')?.textContent).toBe(page.listUnreadable)
        expect(buttonsIn(root)).not.toContain(page.add)
        expect(maybe(root, 'server-starters')).toBeNull()
        expect(maybe(root, 'server-entries')).toBeNull()
    })

    test('an empty library shows the empty line, Add server and the starters', () => {
        const root = open()
        expect(maybe(root, 'server-empty')?.textContent).toBe(page.none)
        expect(buttonsIn(root)).toContain(page.add)
        expect(all(root, 'server-starter')).toHaveLength(2)
    })

    test('a program server off the desktop is marked; on the desktop it is not', () => {
        addStdio(ID_B, 'Local files')
        h.refusal = 'stdio MCPs are only supported in the desktop app'
        const off = open()
        expect(maybe(off, 'server-desktop-only')?.textContent).toBe(page.desktopOnly)
        h.refusal = null
        const on = open()
        expect(maybe(on, 'server-desktop-only')).toBeNull()
    })

    test('the sign-in badge follows the refresh slot: signed in, then sign-in needed, then none', () => {
        addHttp(ID_A, 'Docs')
        const binding = { url: 'https://docs.invalid/mcp', clientId: 'client', tokenUrl: 'https://as.invalid/token', at: 1 }
        expect(writeServerRecord(ID_A, { oauth: binding, values: { refresh: 'refresh-value', clientSecret: '' } }, 'oauth-write', seams(ID_A)).ok).toBe(true)
        const root = open()
        expect(maybe(root, 'server-signin-badge')?.textContent).toBe(page.signedIn)
        expect(writeServerRecord(ID_A, { oauth: { ...binding, at: 2 }, values: { refresh: '', clientSecret: '' } }, 'oauth-write', seams(ID_A)).ok).toBe(true)
        flushSync()
        expect(maybe(root, 'server-signin-badge')?.textContent).toBe(page.needsSignIn)
        expect(writeServerRecord(ID_A, {}, 'sign-out', seams(ID_A)).ok).toBe(true)
        flushSync()
        expect(maybe(root, 'server-signin-badge')).toBeNull()
    })
})

describe('U7 remove (NM)', () => {
    test('the confirm names both workspaces, the record goes, the references resolve as missing, consent is revoked once', async () => {
        addHttp(ID_A, 'Docs')
        referencing(['w1', 'Alpha'], ['w2', 'Beta'])
        const root = open()
        buttonIn(all(root, 'server-entry')[0], page.remove).click()
        await vi.waitFor(() => expect(h.revoke).toHaveBeenCalled())
        const asked = h.confirm.mock.calls[0][0]
        expect(asked).toContain('Docs')
        expect(asked).toContain('Alpha')
        expect(asked).toContain('Beta')
        expect(liveList()).toEqual([])
        flushSync()
        expect(h.revoke).toHaveBeenCalledTimes(1)
        expect(h.revoke).toHaveBeenCalledWith(ID_A)
        expect(maybe(root, 'server-notice')?.textContent).toBe(page.removed)
        const config = (DBState.db.utilityWorkspaces as unknown as Array<{ config: unknown }>)[0].config
        expect(resolveMcpRefs(config, DBState.db.utilityMcpServers).map((row) => row.state)).toEqual(['missing'])
    })

    test('declining keeps the record and revokes nothing', async () => {
        addHttp(ID_A, 'Docs')
        h.confirm.mockResolvedValue(false)
        const root = open()
        buttonIn(all(root, 'server-entry')[0], page.remove).click()
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalled())
        await Promise.resolve()
        flushSync()
        expect(ids()).toEqual([ID_A])
        expect(h.revoke).not.toHaveBeenCalled()
        expect(maybe(root, 'server-notice')).toBeNull()
    })

    test('a list that changed while the question was open answers changed and revokes nothing', async () => {
        addHttp(ID_A, 'Docs')
        addHttp(ID_B, 'Other')
        h.confirm.mockImplementation(async () => {
            // A different element object takes the clicked entry's place, so the live element no longer matches.
            DBState.db.utilityMcpServers = [{ ...($state.snapshot(liveList()[0]) as object), replaced: true }, liveList()[1]] as unknown as Database['utilityMcpServers']
            return true
        })
        const root = open()
        buttonIn(all(root, 'server-entry')[0], page.remove).click()
        await vi.waitFor(() => expect(maybe(root, 'server-notice')).not.toBeNull())
        expect(maybe(root, 'server-notice')?.textContent).toBe(language.utility.servers.refusal.changed)
        expect(h.revoke).not.toHaveBeenCalled()
        expect(ids()).toEqual([ID_A, ID_B])
    })

    test('removing one of two entries that hold an id keeps the other one consented; removing the last revokes', async () => {
        addHttp(ID_B, 'First')
        DBState.db.utilityMcpServers = [...liveList(), repeatEntry(0, 'Second')] as unknown as Database['utilityMcpServers']
        const root = open()
        buttonIn(all(root, 'server-entry')[0], page.remove).click()
        await vi.waitFor(() => expect(ids()).toHaveLength(1))
        flushSync()
        await Promise.resolve()
        expect(h.revoke).not.toHaveBeenCalled()
        buttonIn(all(root, 'server-entry')[0], page.remove).click()
        await vi.waitFor(() => expect(h.revoke).toHaveBeenCalledWith(ID_B))
        expect(h.revoke).toHaveBeenCalledTimes(1)
        expect(ids()).toEqual([])
    })

    test('an entry without an id is removed with its own confirm and revokes nothing', async () => {
        DBState.db.utilityMcpServers = [{ v: 2, kind: 'future' }] as unknown as Database['utilityMcpServers']
        const root = open()
        buttonIn(all(root, 'server-entry')[0], page.remove).click()
        await vi.waitFor(() => expect(liveList()).toHaveLength(0))
        expect(h.confirm.mock.calls[0][0]).toBe(page.removeConfirmUnreadable)
        expect(h.revoke).not.toHaveBeenCalled()
    })
})

describe('U8 starters (NM)', () => {
    function folderInput(root: HTMLElement): HTMLInputElement {
        return root.querySelector<HTMLInputElement>('#server-starter-folder')!
    }

    function type(input: HTMLInputElement, value: string): void {
        input.value = value
        input.dispatchEvent(new Event('input', { bubbles: true }))
        flushSync()
    }

    function starterRow(root: HTMLElement, name: string): HTMLElement {
        return all(root, 'server-starter').find((row) => row.textContent?.includes(name))!
    }

    test('DeepWiki copies into the library', () => {
        const root = open()
        buttonIn(starterRow(root, 'DeepWiki'), page.starterAdd).click()
        flushSync()
        expect((ids()).length).toBe(1)
        expect(($state.snapshot(DBState.db.utilityMcpServers) as unknown as Array<{ starter?: string }>)[0].starter).toBe('deepwiki')
        expect(maybe(root, 'server-notice')?.textContent).toBe(page.starterAdded('DeepWiki'))
    })

    test('Filesystem needs a folder: empty writes nothing', () => {
        const root = open()
        for (const typed of ['', '   ']) {
            type(folderInput(root), typed)
            buttonIn(starterRow(root, 'Filesystem'), page.starterAdd).click()
            flushSync()
            expect(maybe(root, 'server-folder-notice')?.textContent).toBe(page.folderRequired)
            expect(DBState.db.utilityMcpServers).toBeUndefined()
        }
    })

    test('a folder starting with a dash is refused with its own line, also after trimming', () => {
        const root = open()
        for (const typed of ['-x', ' -x']) {
            type(folderInput(root), typed)
            buttonIn(starterRow(root, 'Filesystem'), page.starterAdd).click()
            flushSync()
            expect(maybe(root, 'server-folder-notice')?.textContent).toBe(page.folderDash)
            expect(DBState.db.utilityMcpServers).toBeUndefined()
        }
    })

    test('a folder is copied as the last argument of the pinned server, trimmed', () => {
        const root = open()
        type(folderInput(root), '  /data/shared  ')
        buttonIn(starterRow(root, 'Filesystem'), page.starterAdd).click()
        flushSync()
        const copied = ($state.snapshot(DBState.db.utilityMcpServers) as unknown as Array<{ kind: string, stdio: { command: string, args: string[] } }>)[0]
        expect(copied.kind).toBe('stdio')
        expect(copied.stdio.command).toBe('npx')
        expect(copied.stdio.args).toEqual(['-y', `@modelcontextprotocol/server-filesystem@${FILESYSTEM_STARTER_VERSION}`, '/data/shared'])
    })

    test('the Filesystem starter alone says the server runs with the user\'s rights outside folder access (#2174)', () => {
        const root = open()
        expect(page.folderRightsNote).toContain('not limited to the folders')
        expect(starterRow(root, 'Filesystem').querySelector('[data-testid="server-starter-folder-rights"]')?.textContent).toBe(page.folderRightsNote)
        expect(starterRow(root, 'DeepWiki').querySelector('[data-testid="server-starter-folder-rights"]')).toBeNull()
    })

    test('off the desktop the Filesystem starter is marked desktop only and still copyable', () => {
        h.refusal = 'stdio MCPs are only supported in the desktop app'
        const root = open()
        expect(starterRow(root, 'Filesystem').textContent).toContain(page.desktopOnly)
        expect(starterRow(root, 'DeepWiki').textContent).not.toContain(page.desktopOnly)
        type(folderInput(root), '/data/shared')
        buttonIn(starterRow(root, 'Filesystem'), page.starterAdd).click()
        flushSync()
        expect(ids()).toHaveLength(1)
    })
})

describe('U20 bidi escaping (NM)', () => {
    test('names, addresses and command lines show bidi controls as escapes', () => {
        const override = String.fromCharCode(0x202e)
        addHttp(ID_A, `Docs${override}gnp`, `https://docs.invalid/${override}x`)
        addStdio(ID_B, 'Local', `run${override}me`)
        const root = open()
        const rows = all(root, 'server-entry')
        expect(liveList()).toHaveLength(2)
        for (const row of rows) {
            expect(row.textContent).not.toContain(override)
            expect(row.textContent).toContain('\\u202e')
        }
        expect(all(root, 'server-name')[0].textContent).toBe('Docs\\u202egnp')
    })

    test('the remove confirm shows the name and the workspace names escaped', async () => {
        addHttp(ID_A, `Docs${String.fromCharCode(0x202e)}gnp`)
        referencing(['w1', `Alpha${String.fromCharCode(0x202e)}`])
        const root = open()
        buttonIn(all(root, 'server-entry')[0], page.remove).click()
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalled())
        expect(h.confirm.mock.calls[0][0]).not.toContain(String.fromCharCode(0x202e))
        expect(h.confirm.mock.calls[0][0]).toContain('Alpha\\u202e')
    })
})

describe('U17 layout rules (CG, source-style guard; the device check is the real one)', () => {
    test('every button has min-h-11, text blocks wrap, rows flex-wrap, and the folder input is named', () => {
        const buttons = (librarySource.match(/<Button\b/g) ?? []).length
        expect(buttons).toBeGreaterThan(0)
        expect((librarySource.match(/className="min-h-11"/g) ?? []).length).toBe(buttons)
        expect(librarySource).toContain('flex flex-wrap')
        expect(librarySource).toContain('min-w-0')
        expect(librarySource).toContain('break-words')
        expect(librarySource).toContain('labelId="server-starter-folder-label"')
    })
})
