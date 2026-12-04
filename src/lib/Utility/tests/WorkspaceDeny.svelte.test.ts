// @vitest-environment jsdom

/**
 * T50: the deny editor of the workspace manager. (R) = regression reproducer: fails when the rule it names is removed.
 *
 * REAL: the manager, the config module and its deny grammar. MOCKED: `DBState` (a `$state` object), the dialogs, the file
 * chooser, `downloadFile` and the tool grant store.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database, UtilityWorkspace } from 'src/ts/storage/database.svelte'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertSelect: vi.fn(async () => '0') }))
vi.mock('src/ts/globalApi.svelte', () => ({ downloadFile: vi.fn(async () => true), requestSaveNow: vi.fn() }))
vi.mock('src/ts/util', () => ({ selectMultipleFileObjects: vi.fn(async () => null), selectSingleFileObject: vi.fn(async () => null) }))
vi.mock('src/ts/process/mcp/toolGrants', () => ({ removeWorkspaceToolGrants: vi.fn() }))

import { language } from 'src/lang'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import WorkspaceManager from '../WorkspaceManager.svelte'

const lib = language.utility.library

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function byId(root: HTMLElement, testId: string): HTMLElement {
    const found = root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
    if (!found) {
        throw new Error(`no element ${testId}`)
    }
    return found
}

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(WorkspaceManager, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    byId(target, 'workspace-row').click()
    flushSync()
    return target
}

function install(config: unknown): void {
    const workspace = { id: 'w1', name: 'Notes', createdAt: 1, files: [], ...(config === undefined ? {} : { config }) } as unknown as UtilityWorkspace
    DBState.db = { utilityWorkspaces: [workspace] } as unknown as Database
}

const stored = (): Record<string, unknown> => DBState.db.utilityWorkspaces![0].config as unknown as Record<string, unknown>

/** The add row of a list: its text field and Add button sit after the list's heading. */
function addRow(root: HTMLElement, label: string): { input: HTMLInputElement, add: HTMLButtonElement } {
    const row = root.querySelector<HTMLElement>(`#workspace-deny-label-${label}`)!.parentElement!
    return { input: row.querySelector('input')!, add: Array.from(row.querySelectorAll('button')).find((button) => button.textContent?.trim() === lib.deny.add)! }
}

function type(input: HTMLInputElement, value: string): void {
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}

function entries(root: HTMLElement, list: 'tools' | 'paths'): string[] {
    return Array.from(root.querySelectorAll(`[data-testid="workspace-deny-${list}"] [data-testid="workspace-deny-entry"]`)).map((node) => node.textContent ?? '')
}

beforeEach(() => {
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

describe('the deny editor', () => {
    test('(R) the hint tells that patterns start at the root, and the advisory names read_skill and read', () => {
        install(undefined)
        const root = open()
        expect(byId(root, 'workspace-deny-hint').textContent).toBe(lib.deny.hint)
        expect(lib.deny.hint).toContain('**/')
        expect(byId(root, 'workspace-deny-advisory').textContent).toContain('read_skill')
        expect(byId(root, 'workspace-deny-advisory').textContent).toContain('read')
    })

    test('(R) adding a tool and a path stores them in the right lists, and Remove takes one out', () => {
        install(undefined)
        const root = open()
        const tools = addRow(root, 'tools')
        type(tools.input, 'write_file')
        tools.add.click()
        flushSync()
        const paths = addRow(root, 'paths')
        type(paths.input, '**/secrets/*.txt')
        paths.add.click()
        flushSync()

        expect(stored().denyTools).toEqual(['write_file'])
        expect(stored().denyPaths).toEqual(['**/secrets/*.txt'])
        expect(entries(root, 'tools')).toEqual(['write_file'])
        expect(entries(root, 'paths')).toEqual(['**/secrets/*.txt'])
        expect(addRow(root, 'tools').input.value).toBe('')

        const row = root.querySelector('[data-testid="workspace-deny-tools"] [data-testid="workspace-deny-row"]')!
        Array.from(row.querySelectorAll('button')).find((button) => button.textContent?.trim() === lib.deny.remove)!.click()
        flushSync()
        expect(stored().denyTools).toEqual([])
        expect(stored().denyPaths).toEqual(['**/secrets/*.txt'])
    })

    test('(R) a bad entry and a duplicate are refused with their reason and change nothing', () => {
        install({ v: 1, denyTools: ['write_file'] })
        const root = open()
        const tools = addRow(root, 'tools')
        type(tools.input, 'no spaces allowed')
        tools.add.click()
        flushSync()
        expect(byId(root, 'workspace-config-notice').textContent).toBe(lib.skills.refusal['bad-entry'])

        type(tools.input, 'WRITE_FILE')
        tools.add.click()
        flushSync()
        expect(byId(root, 'workspace-config-notice').textContent).toBe(lib.skills.refusal.duplicate)
        expect(stored().denyTools).toEqual(['write_file'])
    })

    test('(R) an unparsable entry is shown raw, flagged, and can be removed without touching the rest', () => {
        install({ v: 1, denyPaths: ['docs/**', { x: 1 }, '/rooted'] })
        const root = open()
        const rows = Array.from(root.querySelectorAll('[data-testid="workspace-deny-paths"] [data-testid="workspace-deny-row"]'))
        expect(rows).toHaveLength(3)
        expect(rows.map((row) => row.querySelector('[data-testid="workspace-deny-unparsable"]') !== null)).toEqual([false, true, true])
        expect(rows[1].querySelector('[data-testid="workspace-deny-entry"]')?.textContent).toBe('{"x":1}')
        expect(rows[2].querySelector('[data-testid="workspace-deny-entry"]')?.textContent).toBe('/rooted')

        Array.from(rows[1].querySelectorAll('button')).find((button) => button.textContent?.trim() === lib.deny.remove)!.click()
        flushSync()
        expect(stored().denyPaths).toEqual(['docs/**', '/rooted'])
    })

    test('(R) while the config is unreadable the editor is read-only and the stored value is untouched', () => {
        install({ v: 2, denyTools: ['write_file'] })
        const root = open()
        expect(addRow(root, 'tools').add.disabled).toBe(true)
        expect(addRow(root, 'paths').add.disabled).toBe(true)
        expect(addRow(root, 'tools').input.disabled).toBe(true)
        expect(root.querySelector('[data-testid="workspace-deny-row"]')).toBeNull()
        expect(byId(root, 'workspace-config-unreadable').textContent).toBe(lib.skills.configUnreadable('Notes'))
        expect(stored()).toEqual({ v: 2, denyTools: ['write_file'] })
    })
})

describe('the remembered preset', () => {
    test('(R) a stored preset that no longer exists is flagged and kept; picking None clears it', () => {
        install({ v: 1, presetId: 'deleted' })
        DBState.db.taskPresets = [{ id: 'p1', name: 'Fixer', instructions: 'x', model: 'm' }] as Database['taskPresets']
        const root = open()
        expect(byId(root, 'workspace-preset-missing').textContent).toBe(lib.preset.missing)
        const select = root.querySelector<HTMLSelectElement>('#workspace-preset-label ~ select')!
        expect(select.value).toBe('deleted')

        select.value = 'p1'
        select.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()
        expect(stored().presetId).toBe('p1')
        expect(root.querySelector('[data-testid="workspace-preset-missing"]')).toBeNull()

        select.value = ''
        select.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()
        expect(Object.hasOwn(stored(), 'presetId')).toBe(false)
    })
})

describe('a damaged deny list', () => {
    test.each([
        ['a non-array value (the config is unreadable, so both lists deny)', 'x', true],
        ['an over-ceiling array', Array.from({ length: 1025 }, (_, index) => `tool_${index}`), false],
    ])('(R) %s shows the deny-all notice, never "nothing is denied", keeps the stored value and disables Add', (_label, value, pathsDamaged) => {
        install({ v: 1, denyTools: value })
        const root = open()
        expect(byId(root, 'workspace-deny-damaged-tools').textContent).toBe(lib.deny.denyAll)
        expect(root.querySelector('[data-testid="workspace-deny-none-tools"]')).toBeNull()
        expect(entries(root, 'tools')).toEqual([])
        const tools = addRow(root, 'tools')
        expect(tools.add.disabled).toBe(true)
        expect(tools.input.disabled).toBe(true)
        expect(stored().denyTools).toEqual(value)
        if (pathsDamaged) {
            expect(byId(root, 'workspace-deny-damaged-paths').textContent).toBe(lib.deny.denyAll)
        } else {
            expect(root.querySelector('[data-testid="workspace-deny-damaged-paths"]')).toBeNull()
            expect(byId(root, 'workspace-deny-none-paths').textContent).toBe(lib.deny.none)
        }
    })
})