// @vitest-environment jsdom

/**
 * The Servers section of a workspace: row states, run-time labels, Accept change, Remove, Ask again, desktop-only marking.
 * (NM) = new-behaviour test on new code; (CG) = compatibility guard.
 *
 * REAL: the section, the config module and its resolver and mutators, the record model and its writers (records are writer
 * output; a "newer" record is writer output plus a labelled key), the workspace model, the row helper. MOCKED: `DBState`
 * (a `$state` object), `stdioSpawnRefusal`, the page's LAN permission and the per-server consent store, and the decline set
 * (a plain map in the approval module; its own tests cover it).
 */
import { writable } from 'svelte/store'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    refusal: null as string | null,
    allowPrivate: false,
    consent: false,
    declined: new Set<string>(),
    reset: vi.fn(),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selectedCharID: writable(-1), selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/process/mcp/stdioSpawn', () => ({ stdioSpawnRefusal: () => h.refusal }))
vi.mock('src/ts/network/privateNetworkConsent', () => ({ getAllowPrivate: vi.fn(async () => h.allowPrivate) }))
vi.mock('src/ts/network/mcpServerNetworkConsent', () => ({ hasServerLanConsent: vi.fn(async () => h.consent) }))
vi.mock('src/ts/process/mcp/stdioApproval', () => ({
    workspaceStdioDeclined: (pair: { workspaceId: string, entryId: string }) => h.declined.has(`${pair.workspaceId}|${pair.entryId}`),
    resetWorkspaceStdioDecline: (pair: { workspaceId: string, entryId: string }) => {
        h.reset(pair)
        h.declined.delete(`${pair.workspaceId}|${pair.entryId}`)
    },
}))

import { language } from 'src/lang'
import { addServerRecord, writeServerRecord, type ModelSeams } from 'src/ts/process/mcp/library/mcpServerModel.svelte'
import { defHash } from 'src/ts/process/mcp/library/mcpServerHash'
import { readServerList } from 'src/ts/process/mcp/library/mcpServerRecord'
import { enableMcpServer } from 'src/ts/process/utility/workspace/workspaceConfig'
import { createWorkspace } from 'src/ts/process/utility/workspace/workspaceModel.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import WorkspaceServers from '../WorkspaceServers.svelte'
import serversSource from '../WorkspaceServers.svelte?raw'

const text = language.utility.servers.workspace
const lib = language.utility.library
const REV = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const ID_A = '0b9c1d2e-3f40-4a51-8b62-73c84d95e6f7'
const ID_B = '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d'
const ID_C = '7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f'
const BIDI = String.fromCharCode(0x202e)

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(workspaceId: string, name = 'Notes'): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(WorkspaceServers, { target, props: { workspaceId, workspaceName: name } })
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

function labels(row: Element): string[] {
    return Array.from(row.querySelectorAll('button')).map((button) => button.textContent?.trim() ?? '')
}

function press(row: Element, label: string): void {
    Array.from(row.querySelectorAll('button')).find((button) => button.textContent?.trim() === label)!.click()
    flushSync()
}

function seams(id: string, over: ModelSeams = {}): ModelSeams {
    return { newId: () => id, newRev: () => REV, now: () => 1700000000000, ...over }
}

function addHttp(id: string, name: string, url = 'https://docs.invalid/mcp'): void {
    expect(addServerRecord({ kind: 'http', name, url }, seams(id)).ok).toBe(true)
}

function addStdio(id: string, name: string): void {
    expect(addServerRecord({ kind: 'stdio', name, command: 'npx', args: ['-y', 'some-server'] }, seams(id)).ok).toBe(true)
}

function liveList(): unknown[] {
    return DBState.db.utilityMcpServers as unknown as unknown[]
}

function workspaceConfig(): { enabledMcp?: Array<Record<string, unknown>> } {
    return ($state.snapshot(DBState.db.utilityWorkspaces) as unknown as Array<{ config?: { enabledMcp?: Array<Record<string, unknown>> } }>)[0].config ?? {}
}

function enable(workspaceId: string, id: string): void {
    expect(enableMcpServer(workspaceId, id).ok).toBe(true)
}

function states(root: HTMLElement): Array<string | undefined> {
    return all(root, 'workspace-server').map((row) => row.querySelector('[data-testid="workspace-server-state"]')?.textContent ?? undefined)
}

beforeEach(() => {
    h.refusal = null
    h.allowPrivate = false
    h.consent = false
    h.declined.clear()
    h.reset.mockReset()
    DBState.db = {} as unknown as Database
    resetPageStorageModeForTests()
    setPageStorageMode({ kind: 'store2' })
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    resetPageStorageModeForTests()
})

describe('U15 rows, Accept change and Remove (NM)', () => {
    test('each reference shows its state; Accept change is offered only on a changed row and Remove on every row', () => {
        addHttp(ID_A, 'Docs')
        addHttp(ID_B, 'Edited')
        addHttp(ID_C, 'Gone')
        const workspaceId = createWorkspace('Notes')
        for (const id of [ID_A, ID_B, ID_C]) {
            enable(workspaceId, id)
        }
        expect(writeServerRecord(ID_B, { url: 'https://other.invalid/mcp' }, 'user-edit', seams(ID_B)).ok).toBe(true)
        DBState.db.utilityMcpServers = liveList().filter((entry) => (entry as { id: string }).id !== ID_C) as unknown as Database['utilityMcpServers']
        const root = open(workspaceId)
        const rows = all(root, 'workspace-server')
        expect(states(root)).toEqual([text.state.ok, text.state.changed, text.state.missing])
        expect(rows.map((row) => labels(row))).toEqual([
            [text.remove],
            [text.acceptChange, text.remove],
            [text.remove],
        ])
        expect(rows[1].textContent).toContain(text.changedNote)
        expect(rows[2].textContent).toContain(text.missingNote)
    })

    test('an unreadable record reads Unreadable, a repeated reference is flagged and has no Accept change', () => {
        addHttp(ID_A, 'Docs')
        const workspaceId = createWorkspace('Notes')
        enable(workspaceId, ID_A)
        DBState.db.utilityWorkspaces![0].config = { ...(workspaceConfig() as object), enabledMcp: [...workspaceConfig().enabledMcp!, { ...workspaceConfig().enabledMcp![0] }] } as unknown as typeof DBState.db.utilityWorkspaces[0]['config']
        const newer = { ...($state.snapshot(liveList()[0]) as object), id: ID_B, v: 2 }
        DBState.db.utilityMcpServers = [...liveList(), newer] as unknown as Database['utilityMcpServers']
        DBState.db.utilityWorkspaces![0].config = { ...(workspaceConfig() as object), enabledMcp: [...workspaceConfig().enabledMcp!, { id: ID_B, hash: 'b'.repeat(64), at: 2 }] } as unknown as typeof DBState.db.utilityWorkspaces[0]['config']
        const root = open(workspaceId)
        const rows = all(root, 'workspace-server')
        expect(states(root)).toEqual([text.state.ok, text.state.ok, text.state.unreadable])
        expect(maybe(rows[0], 'workspace-server-shadowed')).toBeNull()
        expect(maybe(rows[1], 'workspace-server-shadowed')?.textContent).toBe(text.shadowed)
        expect(rows[2].textContent).toContain(text.unreadableNote)
        expect(labels(rows[2])).toEqual([text.remove])
    })

    test('Accept change rewrites the reference hash to the current definition and the row reads Enabled', () => {
        addHttp(ID_A, 'Docs')
        const workspaceId = createWorkspace('Notes')
        enable(workspaceId, ID_A)
        expect(writeServerRecord(ID_A, { url: 'https://other.invalid/mcp' }, 'user-edit', seams(ID_A)).ok).toBe(true)
        const root = open(workspaceId)
        press(all(root, 'workspace-server')[0], text.acceptChange)
        const read = readServerList(DBState.db.utilityMcpServers)
        const record = (read as { ok: true, entries: Array<{ read: { ok: true, record: Parameters<typeof defHash>[0] } }> }).entries[0].read.record
        expect(workspaceConfig().enabledMcp![0].hash).toBe(defHash(record))
        expect(states(root)).toEqual([text.state.ok])
        expect(labels(all(root, 'workspace-server')[0])).toEqual([text.remove])
    })

    test('Remove drops that reference by index and the exact stored entry; the others stay', () => {
        addHttp(ID_A, 'Docs')
        addHttp(ID_B, 'Other')
        const workspaceId = createWorkspace('Notes')
        enable(workspaceId, ID_A)
        enable(workspaceId, ID_B)
        const root = open(workspaceId)
        press(all(root, 'workspace-server')[0], text.remove)
        expect(workspaceConfig().enabledMcp!.map((ref) => ref.id)).toEqual([ID_B])
        expect(all(root, 'workspace-server')).toHaveLength(1)
        // The record itself stays in the library.
        expect(liveList()).toHaveLength(2)
    })

    test('a refused Remove shows the refusal text (the list changed after the row was drawn)', () => {
        addHttp(ID_A, 'Docs')
        const workspaceId = createWorkspace('Notes')
        enable(workspaceId, ID_A)
        const root = open(workspaceId)
        const button = Array.from(all(root, 'workspace-server')[0].querySelectorAll('button')).find((item) => item.textContent?.trim() === text.remove)!
        // Another writer replaces the stored list before the click: the row's index and entry no longer match.
        const stored = workspaceConfig()
        const swapped = [{ id: ID_B, hash: 'b'.repeat(64), at: 5 }, { ...stored.enabledMcp![0] }]
        DBState.db.utilityWorkspaces![0].config = { ...(stored as object), enabledMcp: swapped } as unknown as typeof DBState.db.utilityWorkspaces[0]['config']
        button.click()
        flushSync()
        expect(maybe(root, 'workspace-servers-notice')?.textContent).toBe(lib.skills.refusal.changed)
        expect(workspaceConfig().enabledMcp).toHaveLength(2)
    })

    test('an unreadable workspace config shows the settings notice and no rows or buttons', () => {
        addHttp(ID_A, 'Docs')
        const workspaceId = createWorkspace('Notes')
        DBState.db.utilityWorkspaces![0].config = { v: 9, enabledMcp: [{ id: ID_A, hash: 'a'.repeat(64), at: 1 }] } as unknown as typeof DBState.db.utilityWorkspaces[0]['config']
        const root = open(workspaceId, 'Notes')
        expect(maybe(root, 'workspace-servers-config-unreadable')?.textContent).toBe(lib.skills.configUnreadable('Notes'))
        expect(all(root, 'workspace-server')).toHaveLength(0)
        expect(root.querySelectorAll('button')).toHaveLength(0)
    })

    test('an empty list shows the empty line', () => {
        const root = open(createWorkspace('Notes'))
        expect(maybe(root, 'workspace-servers-none')?.textContent).toBe(text.none)
    })
})

describe('U15 ext the changed row names the current target, bidi-escaped (NM)', () => {
    test('an http row shows the current URL and a stdio row the command line', () => {
        addHttp(ID_A, 'Docs')
        addStdio(ID_B, 'Local')
        const workspaceId = createWorkspace('Notes')
        enable(workspaceId, ID_A)
        enable(workspaceId, ID_B)
        // The URL writer percent-encodes a bidi control, so only the command line can carry one to the row.
        expect(writeServerRecord(ID_A, { url: 'https://other.invalid/x' }, 'user-edit', seams(ID_A)).ok).toBe(true)
        expect(writeServerRecord(ID_B, { args: ['-y', `evil${BIDI}`] }, 'user-edit', seams(ID_B)).ok).toBe(true)
        const root = open(workspaceId)
        const targets = all(root, 'workspace-server-changed-target').map((item) => item.textContent)
        expect(targets).toEqual([
            text.changedUrl('https://other.invalid/x'),
            text.changedCommand('npx -y evil\\u202e'),
        ])
        expect(root.textContent).not.toContain(BIDI)
    })

    test('an unchanged row shows no target line', () => {
        addHttp(ID_A, 'Docs')
        const workspaceId = createWorkspace('Notes')
        enable(workspaceId, ID_A)
        expect(maybe(open(workspaceId), 'workspace-server-changed-target')).toBeNull()
    })
})

describe('U15 Ask again and desktop-only marking (NM)', () => {
    test('Ask again shows only on a desktop program row holding a decline for that exact workspace and server', () => {
        addStdio(ID_A, 'Local')
        addStdio(ID_B, 'Other')
        addHttp(ID_C, 'Docs')
        const workspaceId = createWorkspace('Notes')
        for (const id of [ID_A, ID_B, ID_C]) {
            enable(workspaceId, id)
        }
        h.declined.add(`${workspaceId}|${ID_A}`)
        h.declined.add(`other-workspace|${ID_B}`)
        h.declined.add(`${workspaceId}|${ID_C}`)
        const root = open(workspaceId)
        const rows = all(root, 'workspace-server')
        expect(labels(rows[0])).toEqual([text.askAgain, text.remove])
        expect(labels(rows[1])).toEqual([text.remove])
        expect(labels(rows[2])).toEqual([text.remove])
    })

    test('Ask again resets exactly that pair, says it will ask next time and drops the button', () => {
        addStdio(ID_A, 'Local')
        addStdio(ID_B, 'Other')
        const workspaceId = createWorkspace('Notes')
        enable(workspaceId, ID_A)
        enable(workspaceId, ID_B)
        h.declined.add(`${workspaceId}|${ID_A}`)
        h.declined.add(`${workspaceId}|${ID_B}`)
        const root = open(workspaceId)
        press(all(root, 'workspace-server')[0], text.askAgain)
        expect(h.reset).toHaveBeenCalledTimes(1)
        expect(h.reset).toHaveBeenCalledWith({ workspaceId, entryId: ID_A })
        expect(maybe(root, 'workspace-servers-notice')?.textContent).toBe(text.askedAgain('Local'))
        const rows = all(root, 'workspace-server')
        expect(labels(rows[0])).toEqual([text.remove])
        expect(labels(rows[1])).toEqual([text.askAgain, text.remove])
    })

    test('off the desktop a program row is marked Desktop app only and offers no Ask again, even with a decline recorded', () => {
        h.refusal = 'stdio MCPs are only supported in the desktop app'
        addStdio(ID_A, 'Local')
        addHttp(ID_B, 'Docs')
        const workspaceId = createWorkspace('Notes')
        enable(workspaceId, ID_A)
        enable(workspaceId, ID_B)
        h.declined.add(`${workspaceId}|${ID_A}`)
        const root = open(workspaceId)
        const rows = all(root, 'workspace-server')
        expect(maybe(rows[0], 'workspace-server-run')?.textContent).toBe(text.run.desktopOnly)
        expect(labels(rows[0])).toEqual([text.remove])
        expect(maybe(rows[1], 'workspace-server-run')).toBeNull()
    })

    test('on the desktop a program row carries no desktop-only mark', () => {
        addStdio(ID_A, 'Local')
        const workspaceId = createWorkspace('Notes')
        enable(workspaceId, ID_A)
        expect(maybe(open(workspaceId), 'workspace-server-run')).toBeNull()
    })
})

describe('U15 run-time labels (NM)', () => {
    test('a private-address http row reads Needs local network access until the page or the server holds consent', async () => {
        addHttp(ID_A, 'Lan', 'http://192.168.1.2/mcp')
        const workspaceId = createWorkspace('Notes')
        enable(workspaceId, ID_A)
        const root = open(workspaceId)
        await vi.waitFor(() => expect(maybe(root, 'workspace-server-run')?.textContent).toBe(text.run.needsLan))
        h.consent = true
        const withConsent = open(workspaceId)
        // The consent answer arrives after a few microtasks; the label must not appear once it has.
        await new Promise((resolve) => setTimeout(resolve, 30))
        flushSync()
        expect(maybe(withConsent, 'workspace-server-run')).toBeNull()
        h.consent = false
        h.allowPrivate = true
        const withPage = open(workspaceId)
        await new Promise((resolve) => setTimeout(resolve, 30))
        flushSync()
        expect(maybe(withPage, 'workspace-server-run')).toBeNull()
    })

    test('a secret slot with no key reads Missing a secret', () => {
        expect(addServerRecord({ kind: 'http', name: 'Keyed', url: 'https://docs.invalid/mcp', slots: [{ slot: 'token', use: 'bearer' }] }, seams(ID_A)).ok).toBe(true)
        const workspaceId = createWorkspace('Notes')
        enable(workspaceId, ID_A)
        expect(maybe(open(workspaceId), 'workspace-server-run')?.textContent).toBe(text.run.needsSecret)
    })
})

describe('U17 layout rules (CG, source-style guard; the device check is the real one)', () => {
    test('every button has min-h-11, text blocks wrap and rows flex-wrap', () => {
        const buttons = (serversSource.match(/<Button\b/g) ?? []).length
        expect(buttons).toBeGreaterThan(0)
        expect((serversSource.match(/className="min-h-11"/g) ?? []).length).toBe(buttons)
        expect(serversSource).toContain('flex flex-wrap')
        expect(serversSource).toContain('min-w-0 break-words')
    })
})
