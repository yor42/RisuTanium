// @vitest-environment jsdom

/**
 * The revoke list of "always allow" workspace tool grants. (R) = regression reproducer; (G) = guard.
 *
 * REAL: the component and the language table. MOCKED: `DBState` (a `$state` object) and the grant store, which is a
 * small in-memory list so a revoke is seen to change what is listed next.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

type Grant = { workspaceId: string, url?: string, tool: string, at: number, cap?: string | null, exp?: number | null, status?: 'active' | 'stale' }
type Row = { workspaceId: string, url: string, tool: string, at: number, cap: string | null, exp: number | null, status: 'active' | 'stale' }
const h = vi.hoisted(() => ({
    grants: [] as Grant[],
    revokeResult: true,
    confirm: true,
    confirmAsked: [] as string[],
}))

/** A row as `listToolGrants` returns it: an unspecified field is that of an ordinary active write grant. */
const rowOf = (grant: Grant): Row => ({ url: 'internal:workspace', cap: 'workspace-write', exp: null, status: 'active', ...grant })

vi.mock('src/ts/process/mcp/toolGrants', () => ({
    listToolGrants: vi.fn(async () => h.grants.map(rowOf)),
    revokeToolGrant: vi.fn(async (workspaceId: string, url: string, tool: string) => {
        if (h.revokeResult) {
            h.grants = h.grants.filter((grant) => !(grant.workspaceId === workspaceId && rowOf(grant).url === url && grant.tool === tool))
        }
        return h.revokeResult
    }),
    revokeAllToolGrants: vi.fn(async () => {
        if (h.revokeResult) {
            h.grants = []
        }
        return h.revokeResult
    }),
}))
vi.mock('src/ts/alert', () => ({
    alertConfirm: vi.fn(async (message: string) => {
        h.confirmAsked.push(message)
        return h.confirm
    }),
}))
vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})

import { language } from 'src/lang'
import { revokeAllToolGrants, revokeToolGrant } from 'src/ts/process/mcp/toolGrants'
import { DBState } from 'src/ts/stores.svelte'
import WorkspaceToolGrants from './WorkspaceToolGrants.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []
const DAY = Date.UTC(2026, 10, 20, 12)

async function settle() {
    for (let i = 0; i < 5; i++) {
        await Promise.resolve()
        flushSync()
    }
}

async function open(): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(WorkspaceToolGrants, { target })
    mounted.push({ instance, target })
    await settle()
    return target
}

const all = (root: HTMLElement, id: string) => [...root.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)]

beforeEach(() => {
    h.grants = []
    h.revokeResult = true
    h.confirm = true
    h.confirmAsked.length = 0
    DBState.db = { utilityWorkspaces: [{ id: 'ws1', name: 'Notes', createdAt: 0, files: [] }] } as unknown as Database
    vi.mocked(revokeToolGrant).mockClear()
    vi.mocked(revokeAllToolGrants).mockClear()
})

afterEach(() => {
    for (const { instance, target } of mounted.splice(0)) {
        void unmount(instance)
        target.remove()
    }
})

describe('WorkspaceToolGrants', () => {
    test('(G) no grants shows the empty text and no rows', async () => {
        const root = await open()
        expect(all(root, 'tool-grants-empty')[0].textContent).toBe(language.utility.toolGrants.empty)
        expect(all(root, 'tool-grants-row')).toHaveLength(0)
    })

    test('(G) rows are grouped by workspace name with the tool and the grant date; a deleted workspace is labelled with its id', async () => {
        h.grants = [
            { workspaceId: 'ws1', tool: 'write_file', at: DAY },
            { workspaceId: 'ws1', tool: 'edit_file', at: DAY },
            { workspaceId: 'gone-id', tool: 'delete_file', at: DAY },
        ] satisfies Grant[]
        const root = await open()

        const groups = all(root, 'tool-grants-workspace')
        expect(groups).toHaveLength(2)
        expect(all(groups[0], 'tool-grants-workspace-name')[0].textContent).toContain('Notes')
        expect(all(groups[0], 'tool-grants-tool').map((node) => node.textContent)).toEqual(['write_file', 'edit_file'])
        expect(all(groups[1], 'tool-grants-workspace-name')[0].textContent).toContain(language.utility.toolGrants.deletedWorkspace)
        expect(all(groups[1], 'tool-grants-workspace-id')[0].textContent).toBe('gone-id')
        expect(all(root, 'tool-grants-date')[0].textContent).toBe(language.utility.toolGrants.grantedOn(new Date(DAY).toLocaleDateString()))
    })

    test('(R) revoke calls the store with the workspace and tool, and the row disappears', async () => {
        h.grants = [
            { workspaceId: 'ws1', tool: 'write_file', at: DAY },
            { workspaceId: 'ws1', tool: 'edit_file', at: DAY },
        ]
        const root = await open()
        root.querySelectorAll('button')[0].click()
        await settle()

        expect(revokeToolGrant).toHaveBeenCalledWith('ws1', 'internal:workspace', 'write_file')
        expect(all(root, 'tool-grants-tool').map((node) => node.textContent)).toEqual(['edit_file'])

        root.querySelectorAll('button')[0].click()
        await settle()
        expect(all(root, 'tool-grants-row')).toHaveLength(0)
        expect(all(root, 'tool-grants-empty')).toHaveLength(1)
    })

    test('(G) a revoke that fails says so and keeps the row', async () => {
        h.grants = [{ workspaceId: 'ws1', tool: 'write_file', at: DAY }]
        h.revokeResult = false
        const root = await open()
        root.querySelectorAll('button')[0].click()
        await settle()

        expect(all(root, 'tool-grants-failed')).toHaveLength(1)
        expect(all(root, 'tool-grants-row')).toHaveLength(1)
    })

    test('(G) the revoke button is at least 44px tall by class', async () => {
        h.grants = [{ workspaceId: 'ws1', tool: 'write_file', at: DAY }]
        const root = await open()
        expect(root.querySelector('button')!.className).toContain('min-h-11')
    })

    test('(N) each row names its class: localized for the two known classes, any other value as escaped raw text', async () => {
        h.grants = [
            { workspaceId: 'ws1', tool: 'write_file', at: DAY, cap: 'workspace-write' },
            { workspaceId: 'ws1', tool: 'delete_file', at: DAY, cap: 'workspace-delete' },
            { workspaceId: 'ws1', tool: 'odd', at: DAY, cap: '<img src=x onerror=alert(1)>', status: 'stale' },
        ]
        const root = await open()
        const classes = all(root, 'tool-grants-class')

        expect(classes.map((node) => node.textContent?.trim())).toEqual([
            language.utility.toolGrants.classWorkspaceWrite,
            language.utility.toolGrants.classWorkspaceDelete,
            '<img src=x onerror=alert(1)>',
        ])
        expect(classes[2].querySelector('bdi')).not.toBeNull()
        expect(classes[2].querySelector('img')).toBeNull()
    })

    test('(N) a stale row says it needs approval again and keeps its Revoke; an active row says nothing', async () => {
        h.grants = [
            { workspaceId: 'ws1', tool: 'write_file', at: DAY, status: 'stale', cap: null },
            { workspaceId: 'ws1', tool: 'edit_file', at: DAY },
        ]
        const root = await open()
        const rows = all(root, 'tool-grants-row')

        expect(all(rows[0], 'tool-grants-stale')[0].textContent).toBe(language.utility.toolGrants.stale)
        expect(rows[0].querySelector('button')).not.toBeNull()
        expect(all(rows[1], 'tool-grants-stale')).toHaveLength(0)
    })

    test('(N) a row with an expiry shows when it expires', async () => {
        h.grants = [{ workspaceId: 'ws1', tool: 'write_file', at: DAY, exp: DAY + 86_400_000 }]
        const root = await open()

        expect(all(root, 'tool-grants-expires')[0].textContent).toBe(language.utility.toolGrants.expiresOn(new Date(DAY + 86_400_000).toLocaleDateString()))
    })

    test('(N) the same tool at two urls lists two rows and revoking one leaves the other', async () => {
        h.grants = [
            { workspaceId: 'ws1', tool: 'write_file', at: DAY },
            { workspaceId: 'ws1', url: 'internal:other', tool: 'write_file', at: DAY },
        ]
        const root = await open()
        expect(all(root, 'tool-grants-row')).toHaveLength(2)

        root.querySelectorAll('button')[1].click()
        await settle()

        expect(revokeToolGrant).toHaveBeenCalledWith('ws1', 'internal:other', 'write_file')
        expect(all(root, 'tool-grants-row')).toHaveLength(1)
    })

    test('(N) Revoke all appears only with rows, is 44px by class, asks once, and a yes empties the list', async () => {
        const empty = await open()
        expect(all(empty, 'tool-grants-revoke-all')).toHaveLength(0)

        h.grants = [
            { workspaceId: 'ws1', tool: 'write_file', at: DAY },
            { workspaceId: 'ws1', tool: 'edit_file', at: DAY },
        ]
        const root = await open()
        const button = all(root, 'tool-grants-revoke-all')[0].closest('button')!
        expect(button.className).toContain('min-h-11')
        button.click()
        await settle()

        expect(h.confirmAsked).toEqual([language.utility.toolGrants.revokeAllConfirm])
        expect(revokeAllToolGrants).toHaveBeenCalledTimes(1)
        expect(all(root, 'tool-grants-row')).toHaveLength(0)
        expect(all(root, 'tool-grants-empty')).toHaveLength(1)
    })

    test('(N) declining the Revoke all confirm revokes nothing', async () => {
        h.grants = [{ workspaceId: 'ws1', tool: 'write_file', at: DAY }]
        h.confirm = false
        const root = await open()
        all(root, 'tool-grants-revoke-all')[0].closest('button')!.click()
        await settle()

        expect(revokeAllToolGrants).not.toHaveBeenCalled()
        expect(all(root, 'tool-grants-row')).toHaveLength(1)
    })

    test('(N) a failed Revoke all says so and keeps the rows', async () => {
        h.grants = [{ workspaceId: 'ws1', tool: 'write_file', at: DAY }]
        h.revokeResult = false
        const root = await open()
        all(root, 'tool-grants-revoke-all')[0].closest('button')!.click()
        await settle()

        expect(all(root, 'tool-grants-failed')).toHaveLength(1)
        expect(all(root, 'tool-grants-row')).toHaveLength(1)
    })
})
