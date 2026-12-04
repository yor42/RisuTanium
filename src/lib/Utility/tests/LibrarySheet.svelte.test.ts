// @vitest-environment jsdom

/**
 * The Add-from-library sheet. (R) = regression reproducer: fails when the rule it names is removed.
 *
 * REAL: the sheet, the config module, the library record reader. MOCKED: `DBState` (a `$state` object) and the bundled skill
 * registry (the app ships no workspace-audience skill).
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database, UtilityWorkspace } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    bundled: [] as Array<{ name: string, description: string, version?: string, body: string, audience: string[], hash: string }>,
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/skills/registry', () => ({ bundledFor: (audience: string) => h.bundled.filter((skill) => skill.audience.includes(audience)) }))

import { language } from 'src/lang'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import LibrarySheet from '../LibrarySheet.svelte'

const lib = language.utility.library
const H1 = 'a'.repeat(64)
const H2 = 'b'.repeat(64)

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(onclose: () => void = () => {}): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(LibrarySheet, { target, props: { workspaceId: 'w1', onclose } })
    mounted.push({ instance, target })
    flushSync()
    return target
}

function byId(root: HTMLElement, testId: string): HTMLElement {
    const found = root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
    if (!found) {
        throw new Error(`no element ${testId}`)
    }
    return found
}

function record(id: string, name: string, hash: string, version?: string): Record<string, unknown> {
    return {
        v: 1, id, kind: 'skill', name, description: `about ${name}`, hash, bytes: 10, files: 1, importedAt: 1,
        source: { type: 'zip', name: 'a.zip' }, asset: `assets/sk-${'c'.repeat(64)}.risuskill`,
        ...(version === undefined ? {} : { version }),
    }
}

function install(config: unknown, library?: unknown): void {
    const workspace = { id: 'w1', name: 'Notes', createdAt: 1, files: [], ...(config === undefined ? {} : { config }) } as unknown as UtilityWorkspace
    DBState.db = { utilityWorkspaces: [workspace], ...(library === undefined ? {} : { utilityLibrary: library }) } as unknown as Database
}

const refs = (): Array<Record<string, unknown>> =>
    ((DBState.db.utilityWorkspaces![0].config as unknown as { enabledSkills?: Array<Record<string, unknown>> }).enabledSkills ?? [])

function addButtons(root: HTMLElement): HTMLButtonElement[] {
    return Array.from(root.querySelectorAll('button')).filter((button) => button.textContent?.trim() === lib.sheet.add)
}

beforeEach(() => {
    h.bundled.length = 0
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

describe('the sheet', () => {
    test('(R) it lists the workspace-audience built-in skills and the readable library entries, each with a one-tap Add', () => {
        h.bundled.push({ name: 'helper', description: 'built in', version: '3', body: 'B', audience: ['workspace'], hash: H1 })
        h.bundled.push({ name: 'iris-only', description: 'x', body: 'B', audience: ['iris'], hash: H1 })
        install({ v: 1 }, [record('r1', 'mine', H2, '1.2')])
        const root = open()
        const names = Array.from(root.querySelectorAll('[data-testid="library-sheet-name"]')).map((node) => node.textContent)
        expect(names).toEqual(['helper', 'mine'])
        expect(addButtons(root)).toHaveLength(2)
    })

    test('(R) Add enables with the entry hash and version, and the row then reads Added', () => {
        h.bundled.push({ name: 'helper', description: 'built in', version: '3', body: 'B', audience: ['workspace'], hash: H1 })
        install({ v: 1 }, [record('r1', 'mine', H2, '1.2')])
        const root = open()
        addButtons(root)[0].click()
        flushSync()
        addButtons(root)[0].click()
        flushSync()
        expect(refs()).toMatchObject([
            { src: 'bundled', id: 'helper', hash: H1, version: '3' },
            { src: 'user', id: 'r1', hash: H2, version: '1.2' },
        ])
        expect(root.querySelectorAll('[data-testid="library-sheet-added"]')).toHaveLength(2)
        expect(addButtons(root)).toHaveLength(0)
    })

    test('(R) an unreadable record is shown as needing a newer version and cannot be added', () => {
        install({ v: 1 }, [{ v: 9, id: 'x' }, record('r1', 'mine', H2)])
        const root = open()
        expect(byId(root, 'library-sheet-unreadable').textContent).toContain(lib.sheet.needsNewer)
        expect(addButtons(root)).toHaveLength(1)
    })

    test('(R) a list that is not an array shows a notice and offers nothing from the library', () => {
        install({ v: 1 }, { not: 'a list' })
        const root = open()
        expect(byId(root, 'library-sheet-unreadable-list').textContent).toBe(lib.sheet.listUnreadable)
        expect(byId(root, 'library-sheet-empty').textContent).toBe(lib.sheet.empty)
    })

    test('(R) with an unreadable workspace config Add is off and says why', () => {
        install({ v: 2 }, [record('r1', 'mine', H2)])
        const root = open()
        expect(addButtons(root)[0].disabled).toBe(true)
        expect(byId(root, 'library-sheet-config-unreadable')).not.toBeNull()
        addButtons(root)[0].click()
        flushSync()
        expect(refs()).toEqual([])
    })

    test('(R) a refused Add shows the refusal reason and writes nothing', () => {
        install({ v: 1 }, [record('r1', 'mine', H2)])
        const root = open()
        setPageStorageMode({ kind: 'read-only', reason: 'server-capability' })
        addButtons(root)[0].click()
        flushSync()
        expect(byId(root, 'library-sheet-notice').textContent).toBe(lib.skills.refusal['read-only'])
        expect(refs()).toEqual([])
    })

    test('(G) Close calls the close handler', () => {
        install({ v: 1 })
        const onclose = vi.fn()
        const root = open(onclose)
        Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === lib.closeLibrary)!.click()
        expect(onclose).toHaveBeenCalledTimes(1)
    })
})

describe('skill-supplied text', () => {
    test('(R) bidi controls in a description and a version are escaped, never rendered raw', () => {
        install({ v: 1 }, [{ ...record('r1', 'mine', H2, '1.\u202E2'), description: 'safe \u202Egnp.exe' }])
        const root = open()
        const description = byId(root, 'library-sheet-description').textContent ?? ''
        expect(description).not.toContain('\u202E')
        expect(description).toContain('safe ')
        expect(root.textContent).not.toContain('\u202E')
    })
})