// @vitest-environment jsdom

/**
 * The Add-server-from-library sheet. (NM) = new-behaviour test on new code; (CG) = compatibility guard.
 *
 * REAL: the sheet, the config module and its mutators, the record model and its writers (records are writer output; a "newer"
 * record is writer output plus a labelled key), the workspace model. MOCKED: `DBState` (a `$state` object) and
 * `stdioSpawnRefusal`.
 */
import { writable } from 'svelte/store'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selectedCharID: writable(-1), selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
const h = vi.hoisted(() => ({ refusal: null as string | null }))
vi.mock('src/ts/process/mcp/stdioSpawn', () => ({ stdioSpawnRefusal: () => h.refusal }))

import { language } from 'src/lang'
import { addServerRecord, type ModelSeams } from 'src/ts/process/mcp/library/mcpServerModel.svelte'
import { defHash } from 'src/ts/process/mcp/library/mcpServerHash'
import { readServerList } from 'src/ts/process/mcp/library/mcpServerRecord'
import { createWorkspace } from 'src/ts/process/utility/workspace/workspaceModel.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import McpServerSheet from '../McpServerSheet.svelte'
import sheetSource from '../McpServerSheet.svelte?raw'

const text = language.utility.servers.sheet
const page = language.utility.servers.page
const lib = language.utility.library
const REV = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const ID_A = '0b9c1d2e-3f40-4a51-8b62-73c84d95e6f7'
const ID_B = '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d'
const ID_C = '7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(workspaceId: string, onclose: () => void = () => {}): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(McpServerSheet, { target, props: { workspaceId, onclose } })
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

function buttonsIn(root: Element): HTMLButtonElement[] {
    return Array.from(root.querySelectorAll('button'))
}

function seams(id: string, over: ModelSeams = {}): ModelSeams {
    return { newId: () => id, newRev: () => REV, now: () => 1700000000000, ...over }
}

function addHttp(id: string, name: string, url = 'https://docs.invalid/mcp'): void {
    expect(addServerRecord({ kind: 'http', name, url }, seams(id)).ok).toBe(true)
}

function liveList(): unknown[] {
    return DBState.db.utilityMcpServers as unknown as unknown[]
}

function enabled(): Array<Record<string, unknown>> {
    const config = ($state.snapshot(DBState.db.utilityWorkspaces) as unknown as Array<{ config?: { enabledMcp?: Array<Record<string, unknown>> } }>)[0].config
    return config?.enabledMcp ?? []
}

beforeEach(() => {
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

describe('the sheet marks program servers off the desktop (NM)', () => {
    afterEach(() => { h.refusal = null })

    test('a program server shows Desktop app only off the desktop and not on it; an HTTP server never does', () => {
        addHttp(ID_A, 'Docs')
        expect(addServerRecord({ kind: 'stdio', name: 'Prog', command: 'node', args: ['x.js'] }, seams(ID_B)).ok).toBe(true)
        const workspaceId = createWorkspace('Notes')
        h.refusal = 'stdio MCPs are only supported in the desktop app'
        const off = all(open(workspaceId), 'server-sheet-row')
        expect(off[0].textContent).not.toContain(page.desktopOnly)
        expect(off[1].querySelector('[data-testid="server-sheet-desktop-only"]')?.textContent).toBe(page.desktopOnly)
        h.refusal = null
        const on = all(open(workspaceId), 'server-sheet-row')
        expect(on[1].querySelector('[data-testid="server-sheet-desktop-only"]')).toBeNull()
    })
})

describe('U14 the server sheet (NM)', () => {
    test('Add writes a reference carrying the definition hash, then the row reads Added with no button', () => {
        addHttp(ID_A, 'Docs')
        const workspaceId = createWorkspace('Notes')
        const root = open(workspaceId)
        const row = all(root, 'server-sheet-row')[0]
        expect(row.textContent).toContain('Docs')
        expect(row.textContent).toContain('https://docs.invalid/mcp')
        const add = buttonsIn(row).find((button) => button.textContent?.trim() === text.add)!
        add.click()
        flushSync()
        const record = (readServerList(DBState.db.utilityMcpServers) as { ok: true, entries: Array<{ read: { ok: true, record: Parameters<typeof defHash>[0] } }> }).entries[0].read.record
        expect(enabled()).toHaveLength(1)
        expect(enabled()[0].id).toBe(ID_A)
        expect(enabled()[0].hash).toBe(defHash(record))
        expect(maybe(root, 'server-sheet-added')?.textContent).toBe(text.added)
        expect(buttonsIn(all(root, 'server-sheet-row')[0]).map((button) => button.textContent?.trim())).toEqual([])
    })

    test('an unreadable entry shows Needs a newer version and a repeated id shows the library duplicate label; neither has Add', () => {
        addHttp(ID_A, 'Docs')
        addHttp(ID_B, 'First')
        const newer = { ...($state.snapshot(liveList()[0]) as object), id: ID_C, v: 2 }
        const repeat = { ...($state.snapshot(liveList()[1]) as object), name: 'Second' }
        DBState.db.utilityMcpServers = [...liveList(), repeat, newer] as unknown as Database['utilityMcpServers']
        const root = open(createWorkspace('Notes'))
        expect(all(root, 'server-sheet-needs-newer').map((item) => item.textContent)).toEqual([text.needsNewer])
        expect(all(root, 'server-sheet-duplicate').map((item) => item.textContent)).toEqual([page.duplicate, page.duplicate])
        // Only the one readable, unshared record is offered.
        expect(all(root, 'server-sheet-row')).toHaveLength(1)
        expect(buttonsIn(root).filter((button) => button.textContent?.trim() === text.add)).toHaveLength(1)
        expect(root.textContent).not.toContain('Second')
    })

    test('an unreadable workspace config disables Add and says so; nothing is written', () => {
        addHttp(ID_A, 'Docs')
        const workspaceId = createWorkspace('Notes')
        DBState.db.utilityWorkspaces![0].config = { v: 9, enabledMcp: [] } as unknown as typeof DBState.db.utilityWorkspaces[0]['config']
        const root = open(workspaceId)
        expect(maybe(root, 'server-sheet-config-unreadable')?.textContent).toBe(lib.skills.refusal['config-unreadable'])
        const add = buttonsIn(root).find((button) => button.textContent?.trim() === text.add)!
        expect(add.disabled).toBe(true)
        add.click()
        flushSync()
        expect((DBState.db.utilityWorkspaces![0].config as unknown as { enabledMcp: unknown[] }).enabledMcp).toEqual([])
    })

    test('an unreadable server list shows its notice and offers nothing', () => {
        DBState.db.utilityMcpServers = {} as unknown as Database['utilityMcpServers']
        const root = open(createWorkspace('Notes'))
        expect(maybe(root, 'server-sheet-unreadable-list')?.textContent).toBe(text.listUnreadable)
        expect(buttonsIn(root).filter((button) => button.textContent?.trim() === text.add)).toHaveLength(0)
        expect(maybe(root, 'server-sheet-list')).toBeNull()
    })

    test('an empty library shows the empty line; the close button calls onclose', () => {
        const onclose = vi.fn()
        const root = open(createWorkspace('Notes'), onclose)
        expect(maybe(root, 'server-sheet-empty')?.textContent).toBe(text.empty)
        buttonsIn(root).find((button) => button.textContent?.trim() === page.close)!.click()
        expect(onclose).toHaveBeenCalledTimes(1)
    })

    test('a refused enable shows the refusal text and writes nothing', () => {
        addHttp(ID_A, 'Docs')
        const workspaceId = createWorkspace('Notes')
        const root = open(workspaceId)
        const add = buttonsIn(all(root, 'server-sheet-row')[0]).find((button) => button.textContent?.trim() === text.add)!
        // The record vanishes between render and click: the mutator answers not-found.
        DBState.db.utilityMcpServers = [] as unknown as Database['utilityMcpServers']
        add.click()
        flushSync()
        expect(maybe(root, 'server-sheet-notice')?.textContent).toBe(lib.skills.refusal['not-found'])
        expect(enabled()).toEqual([])
    })
})

describe('U17 layout rules (CG, source-style guard; the device check is the real one)', () => {
    test('every button has min-h-11, text blocks wrap and rows flex-wrap', () => {
        const buttons = (sheetSource.match(/<Button\b/g) ?? []).length
        expect(buttons).toBeGreaterThan(0)
        expect((sheetSource.match(/className="min-h-11"/g) ?? []).length).toBe(buttons)
        expect(sheetSource).toContain('flex flex-wrap')
        expect(sheetSource).toContain('min-w-0 break-words')
    })
})
