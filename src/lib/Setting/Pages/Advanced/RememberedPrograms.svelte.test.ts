// @vitest-environment jsdom

/**
 * The "Remembered programs" section of Advanced settings. All tests are acceptance tests.
 *
 * REAL: the component and the language table. MOCKED: the listing and the revoke (so a revoke is seen to change what is
 * listed next) and `DBState` (a `$state` object). The listing mock reads `DBState.db` before its first await, as a real
 * resolver does, so a call from a tracked context would be re-run by a database change.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { RememberedGroup, RememberedListing, RememberedRow } from 'src/ts/process/mcp/stdioApprovalList'

type Revoke = { ok: true } | { ok: false, reason: 'unwritable' | 'failed' }

const h = vi.hoisted(() => ({
    listing: { mode: 'loaded', groups: [] } as RememberedListing,
    /** When set, the next listing waits for it. */
    hold: null as Promise<void> | null,
    rejectList: false,
    revokeResult: { ok: true } as Revoke,
    /** What a successful revoke does to the listing. */
    onRevoke: null as null | ((ownerKey: string, hash: string) => void),
}))

vi.mock('src/ts/process/mcp/stdioApprovalList', async () => {
    const { DBState } = await import('src/ts/stores.svelte')
    return {
        listRememberedPrograms: vi.fn(async () => {
            // Read before the first await, like a resolver that touches the database first.
            void (DBState.db as { modules?: unknown[] }).modules
            void (DBState.db as { utilityWorkspaces?: Array<{ name: string }> }).utilityWorkspaces?.[0]?.name
            if (h.hold !== null) {
                await h.hold
            }
            if (h.rejectList) {
                throw new Error('listing failed with SECRET-ERROR-TEXT')
            }
            return structuredClone(h.listing)
        }),
    }
})
vi.mock('src/ts/process/mcp/stdioApproval', () => ({
    revokeStdioApproval: vi.fn(async (ownerKey: string, hash: string) => {
        if (h.revokeResult.ok) {
            h.onRevoke?.(ownerKey, hash)
        }
        return h.revokeResult
    }),
}))
vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})

import { language } from 'src/lang'
import { revokeStdioApproval } from 'src/ts/process/mcp/stdioApproval'
import { listRememberedPrograms } from 'src/ts/process/mcp/stdioApprovalList'
import { DBState } from 'src/ts/stores.svelte'
import RememberedPrograms from './RememberedPrograms.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []
const DAY = Date.UTC(2026, 10, 20, 12)
const text = language.utility.rememberedPrograms

async function settle() {
    for (let i = 0; i < 8; i++) {
        await Promise.resolve()
        flushSync()
    }
}

async function open(): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(RememberedPrograms, { target })
    mounted.push({ instance, target })
    await settle()
    return target
}

const all = (root: HTMLElement, id: string) => [...root.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)]

function row(over: Partial<RememberedRow> = {}): RememberedRow {
    return { ownerKey: 'm1', hash: 'h1', at: DAY, status: 'current', serverName: null, program: '"npx"', lines: ['Command: "npx"', 'Argument 1: "-y"'], auditUrl: 'stdio:{}', ...over }
}

function group(over: Partial<RememberedGroup> = {}): RememberedGroup {
    return { ownerKey: 'm1', kind: 'module', ownerName: 'Mod One', rows: [row()], ...over }
}

const listed = (...groups: RememberedGroup[]): RememberedListing => ({ mode: 'loaded', groups })

beforeEach(() => {
    h.listing = listed()
    h.hold = null
    h.rejectList = false
    h.revokeResult = { ok: true }
    h.onRevoke = (ownerKey, hash) => {
        if (h.listing.mode !== 'loaded') {
            return
        }
        h.listing = listed(...h.listing.groups
            .map((candidate) => ({ ...candidate, rows: candidate.rows.filter((r) => !(candidate.ownerKey === ownerKey && r.hash === hash)) }))
            .filter((candidate) => candidate.rows.length > 0))
    }
    DBState.db = { utilityWorkspaces: [{ id: 'w1', name: 'Notes', createdAt: 0, files: [] }], modules: [] } as unknown as Database
    vi.mocked(revokeStdioApproval).mockClear()
    vi.mocked(listRememberedPrograms).mockClear()
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    for (const { instance, target } of mounted.splice(0)) {
        void unmount(instance)
        target.remove()
    }
    vi.restoreAllMocks()
})

describe('RememberedPrograms', () => {
    test('C1: it shows the loading text until a deferred listing settles', async () => {
        let release = () => {}
        h.hold = new Promise<void>((resolve) => { release = resolve })
        h.listing = listed(group())
        const root = await open()
        expect(all(root, 'remembered-programs-loading')[0].textContent).toBe(text.loading)
        expect(all(root, 'remembered-programs-row')).toHaveLength(0)

        release()
        await settle()
        expect(all(root, 'remembered-programs-loading')).toHaveLength(0)
        expect(all(root, 'remembered-programs-row')).toHaveLength(1)
    })

    test('C13: a schedule\'s group says it is a schedule, and one that is gone shows the unknown label with its id', async () => {
        h.listing = { mode: 'loaded', groups: [
            { ownerKey: 'run:s1', kind: 'schedule', ownerName: 'Check the plants', rows: [row({ ownerKey: 'run:s1' })] },
            { ownerKey: 'run:gone', kind: 'schedule', ownerName: null, rows: [row({ ownerKey: 'run:gone', hash: 'b'.repeat(64) })] },
        ] }
        const target = await open()

        const names = [...target.querySelectorAll('[data-testid="remembered-programs-owner-name"]')].map((node) => node.textContent)
        expect(names[0]).toContain(text.kindSchedule)
        expect(names[0]).toContain('Check the plants')
        expect(names[1]).toContain(text.unknownSchedule)
        expect(target.querySelector('[data-testid="remembered-programs-owner-id"]')!.textContent).toBe('gone')
    })

    test('C12: the help says where the approvals are kept: on this device, or on the host on a Node server page', async () => {
        const app = await open()
        expect(app.textContent).toContain(text.help)
        expect(app.textContent).not.toContain(text.helpHost)

        Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
        try {
            const node = await open()
            expect(node.textContent).toContain(text.helpHost)
            expect(node.textContent).not.toContain(text.help)
        } finally {
            Reflect.deleteProperty(globalThis, '__NODE__')
        }
    })

    test('C2: no rows shows the empty text and no button', async () => {
        const root = await open()
        expect(all(root, 'remembered-programs-empty')[0].textContent).toBe(text.empty)
        expect(root.querySelectorAll('button')).toHaveLength(0)
    })

    test('C3: an unreadable file shows only its notice, with no row and no button', async () => {
        h.listing = { mode: 'unwritable' }
        const root = await open()
        expect(all(root, 'remembered-programs-unreadable')[0].textContent).toBe(text.unreadable)
        expect(all(root, 'remembered-programs-row')).toHaveLength(0)
        expect(root.querySelectorAll('button')).toHaveLength(0)
    })

    test('C4: owners show their kind and name, an owner that is gone shows the unknown label with its raw id, and each row shows its status, lines and date', async () => {
        h.listing = listed(
            group({ rows: [row({ serverName: null }), row({ hash: 'h2', status: 'notSetUp', lines: [], program: null, auditUrl: null, at: 0 })] }),
            group({ ownerKey: 'ws:gone-id', kind: 'workspace', ownerName: null, rows: [row({ ownerKey: 'ws:gone-id', status: 'unidentified', lines: [], program: null })] }),
            group({ ownerKey: 'm2', ownerName: 'Stub', rows: [row({ ownerKey: 'm2', status: 'notLoaded', lines: [], program: null })] }),
            group({ ownerKey: 'ws:w1', kind: 'workspace', ownerName: 'Notes', rows: [row({ ownerKey: 'ws:w1', serverName: 'Local server' })] }),
            group({ ownerKey: 'gone-mod', ownerName: null, rows: [row({ ownerKey: 'gone-mod', status: 'notSetUp', lines: [], program: null })] }),
        )
        const root = await open()
        const owners = all(root, 'remembered-programs-owner')

        expect(owners.map((owner) => all(owner, 'remembered-programs-kind')[0].textContent)).toEqual([
            text.kindModule, text.kindWorkspace, text.kindModule, text.kindWorkspace, text.kindModule,
        ])
        expect(all(owners[0], 'remembered-programs-owner-name')[0].textContent).toContain('Mod One')
        expect(all(owners[1], 'remembered-programs-owner-name')[0].textContent).toContain(text.unknownWorkspace)
        expect(all(owners[1], 'remembered-programs-owner-id')[0].textContent).toBe('gone-id')
        expect(all(owners[4], 'remembered-programs-owner-name')[0].textContent).toContain(text.unknownModule)
        expect(all(owners[4], 'remembered-programs-owner-id')[0].textContent).toBe('gone-mod')
        expect(all(owners[0], 'remembered-programs-owner-id')).toHaveLength(0)

        const [first, second] = all(owners[0], 'remembered-programs-row')
        expect(all(first, 'remembered-programs-line').map((line) => line.textContent)).toEqual(['Command: "npx"', 'Argument 1: "-y"'])
        expect(all(first, 'remembered-programs-date')[0].textContent).toBe(text.rememberedOn(new Date(DAY).toLocaleDateString()))
        expect(all(first, 'remembered-programs-status')).toHaveLength(0)
        expect(all(second, 'remembered-programs-status')[0].textContent).toBe(text.noLongerSetUp)
        expect(all(second, 'remembered-programs-date')).toHaveLength(0)
        expect(all(owners[1], 'remembered-programs-status')[0].textContent).toBe(text.unidentified)
        expect(all(owners[2], 'remembered-programs-status')[0].textContent).toBe(text.notLoaded)
        expect(all(owners[3], 'remembered-programs-server')[0].textContent).toBe('Local server')
    })

    test('C5: Revoke calls the engine with the row\'s owner, hash and URL, then lists again without that row', async () => {
        h.listing = listed(group({ rows: [row({ hash: 'h1', auditUrl: 'stdio:{"a":1}' }), row({ hash: 'h2' })] }))
        const root = await open()
        expect(listRememberedPrograms).toHaveBeenCalledTimes(1)

        root.querySelectorAll('button')[0].click()
        await settle()

        expect(revokeStdioApproval).toHaveBeenCalledWith('m1', 'h1', { url: 'stdio:{"a":1}' })
        expect(listRememberedPrograms).toHaveBeenCalledTimes(2)
        expect(all(root, 'remembered-programs-row')).toHaveLength(1)
        expect(all(root, 'remembered-programs-revoke-failed')).toHaveLength(0)
    })

    test('C6: a failed revoke says so with role alert and keeps the row; a refused one lists again and so shows the notice', async () => {
        h.listing = listed(group())
        h.revokeResult = { ok: false, reason: 'failed' }
        const root = await open()
        root.querySelectorAll('button')[0].click()
        await settle()

        const failure = all(root, 'remembered-programs-revoke-failed')[0]
        expect(failure.textContent).toBe(text.revokeFailed)
        expect(failure.getAttribute('role')).toBe('alert')
        expect(all(root, 'remembered-programs-row')).toHaveLength(1)

        h.revokeResult = { ok: false, reason: 'unwritable' }
        h.listing = { mode: 'unwritable' }
        root.querySelectorAll('button')[0].click()
        await settle()
        expect(all(root, 'remembered-programs-revoke-failed')).toHaveLength(0)
        expect(all(root, 'remembered-programs-unreadable')).toHaveLength(1)
        expect(root.querySelectorAll('button')).toHaveLength(0)
    })

    test('C7: the visible Revoke is hidden from assistive technology and the accessible name names the program and its owner', async () => {
        h.listing = listed(group({ rows: [row({ program: '"npx"' }), row({ hash: 'h2', status: 'notSetUp', program: null, lines: [] })] }))
        const root = await open()
        const buttons = [...root.querySelectorAll('button')]

        expect(buttons[0].querySelector('[aria-hidden="true"]')!.textContent).toBe(text.revoke)
        expect(buttons[0].querySelector('.sr-only')!.textContent).toBe(text.revokeLabel('"npx"', 'Mod One'))
        expect(buttons[1].querySelector('.sr-only')!.textContent).toBe(text.revokeLabel(text.unnamedProgram, 'Mod One'))
        expect(buttons[0].className).toContain('min-h-11')
        expect(buttons[0].className).toContain('min-w-11')
    })

    test('C8: a command with markup renders as text in an isolating element, never as markup', async () => {
        const hostile = 'Command: "<img src=x onerror=x>"'
        h.listing = listed(group({ ownerName: '<b>Mod</b>', rows: [row({ lines: [hostile], serverName: '<i>Server</i>' })] }))
        const root = await open()

        const line = all(root, 'remembered-programs-line')[0]
        expect(line.textContent).toBe(hostile)
        expect(line.tagName).toBe('BDI')
        expect(root.querySelector('img')).toBeNull()
        expect(root.querySelector('b')).toBeNull()
        expect(root.querySelector('i')).toBeNull()
        expect(all(root, 'remembered-programs-owner-name')[0].textContent).toContain('<b>Mod</b>')
    })

    test('C9: there is one button per row and no bulk action', async () => {
        h.listing = listed(
            group({ rows: [row({ hash: 'h1' }), row({ hash: 'h2' })] }),
            group({ ownerKey: 'ws:w1', kind: 'workspace', ownerName: 'Notes', rows: [row({ ownerKey: 'ws:w1', hash: 'h3' })] }),
        )
        const root = await open()

        expect(root.querySelectorAll('button')).toHaveLength(3)
        expect(all(root, 'remembered-programs-row')).toHaveLength(3)
        expect(root.textContent).not.toMatch(/revoke all/i)
    })

    test('C10: the listing runs on mount and after a revoke only, not when the database changes', async () => {
        h.listing = listed(group())
        const root = await open()
        expect(listRememberedPrograms).toHaveBeenCalledTimes(1)

        DBState.db = { utilityWorkspaces: [{ id: 'w1', name: 'Renamed', createdAt: 0, files: [] }], modules: [{ id: 'x' }] } as unknown as Database
        await settle()
        ;(DBState.db as unknown as { utilityWorkspaces: Array<{ name: string }> }).utilityWorkspaces[0].name = 'Renamed again'
        await settle()
        expect(listRememberedPrograms).toHaveBeenCalledTimes(1)

        root.querySelectorAll('button')[0].click()
        await settle()
        expect(listRememberedPrograms).toHaveBeenCalledTimes(2)
    })

    test('C11: a listing that rejects ends the loading, says so with role alert, shows no row or button and logs a fixed message without the error', async () => {
        h.rejectList = true
        const root = await open()

        expect(all(root, 'remembered-programs-loading')).toHaveLength(0)
        const failure = all(root, 'remembered-programs-failed')[0]
        expect(failure.textContent).toBe(text.listFailed)
        expect(failure.getAttribute('role')).toBe('alert')
        expect(root.querySelectorAll('button')).toHaveLength(0)
        expect(vi.mocked(console.error).mock.calls).toEqual([['Remembered programs: the list could not be read.']])
        expect(root.textContent).not.toContain('SECRET-ERROR-TEXT')
    })
})
