// @vitest-environment jsdom

/**
 * The Skills section of the workspace manager: row states, Remove, Accept update, Add from library and Copy into workspace.
 * (R) = regression reproducer: fails when the rule it names is removed; (G) = guard.
 *
 * REAL: the manager, the sheet, the config module and its resolver, the workspace model, the import planner. MOCKED: `DBState`
 * (a `$state` object), the dialogs, the file chooser, the tool grant store, the bundled skill registry (the app ships no
 * workspace-audience skill) and the library zip reader (its spy shows the memo is dropped after every Copy). A real zip read
 * is covered by the library read tests.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database, UtilityWorkspace } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    confirm: vi.fn(async (_message: string) => true),
    select: vi.fn(async (_options: string[], _display?: string, _cancel?: { cancel?: string }) => '0'),
    readEntry: vi.fn(),
    clearMemo: vi.fn(),
    bundled: [] as Array<{ name: string, description: string, version?: string, body: string, audience: string[], hash: string }>,
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm, alertSelect: h.select }))
vi.mock('src/ts/globalApi.svelte', () => ({ downloadFile: vi.fn(async () => true), requestSaveNow: vi.fn() }))
vi.mock('src/ts/util', () => ({ selectMultipleFileObjects: vi.fn(async () => null), selectSingleFileObject: vi.fn(async () => null) }))
vi.mock('src/ts/process/mcp/toolGrants', () => ({ removeWorkspaceToolGrants: vi.fn() }))
vi.mock('src/ts/skills/registry', () => ({ bundledFor: (audience: string) => h.bundled.filter((skill) => skill.audience.includes(audience)) }))
vi.mock('src/ts/process/utility/library/libraryRead', () => ({ readLibraryEntry: h.readEntry, clearLibraryReadMemo: h.clearMemo }))

import { language } from 'src/lang'
import { listFiles, readText } from 'src/ts/process/utility/workspace/workspaceModel.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import WorkspaceManager from '../WorkspaceManager.svelte'

const lib = language.utility.library
const H1 = 'a'.repeat(64)
const H2 = 'b'.repeat(64)

const mounted: Array<{ instance: object, target: HTMLElement }> = []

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

function byId(root: HTMLElement, testId: string): HTMLElement {
    const found = root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
    if (!found) {
        throw new Error(`no element ${testId}`)
    }
    return found
}

function all(root: HTMLElement, testId: string): HTMLElement[] {
    return Array.from(root.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`))
}

function buttonIn(root: HTMLElement, label: string): HTMLButtonElement {
    const found = Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === label)
    if (!found) {
        throw new Error(`no button "${label}"`)
    }
    return found
}

function record(id: string, name: string, hash: string): Record<string, unknown> {
    return {
        v: 1, id, kind: 'skill', name, description: `about ${name}`, hash, bytes: 10, files: 1, importedAt: 1,
        source: { type: 'zip', name: 'a.zip' }, asset: `assets/sk-${'c'.repeat(64)}.risuskill`,
    }
}

const userRef = (id: string, hash: string, at = 1): Record<string, unknown> => ({ src: 'user', id, hash, at })

function install(config: unknown, library?: unknown, files: UtilityWorkspace['files'] = []): void {
    const workspace = { id: 'w1', name: 'Notes', createdAt: 1, files, ...(config === undefined ? {} : { config }) } as unknown as UtilityWorkspace
    DBState.db = { utilityWorkspaces: [workspace], ...(library === undefined ? {} : { utilityLibrary: library }) } as unknown as Database
}

const liveConfig = (): { enabledSkills: Array<Record<string, unknown>> } & Record<string, unknown> =>
    DBState.db.utilityWorkspaces![0].config as unknown as { enabledSkills: Array<Record<string, unknown>> }

beforeEach(() => {
    for (const mock of [h.confirm, h.select, h.readEntry, h.clearMemo]) {
        mock.mockReset()
    }
    h.confirm.mockResolvedValue(true)
    h.select.mockResolvedValue('0')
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

describe('rows and badges', () => {
    test('(R) each reference shows its name, source and state; a repeated reference is flagged', () => {
        install(
            { v: 1, enabledSkills: [userRef('r-ok', H1), userRef('r-upd', H1), userRef('gone', H1), userRef('r-bad', H1), userRef('r-ok', H1, 2)] },
            [record('r-ok', 'ok-skill', H1), record('r-upd', 'upd-skill', H2), { v: 9, id: 'r-bad' }],
        )
        const root = open()
        const rows = all(root, 'workspace-skill')
        expect(rows).toHaveLength(5)
        const states = rows.map((row) => row.querySelector('[data-testid="workspace-skill-state"]')?.textContent)
        expect(states).toEqual([lib.skills.state.ok, lib.skills.state.updated, lib.skills.state.missing, lib.skills.state.unreadable, lib.skills.state.ok])
        expect(rows[0].querySelector('[data-testid="workspace-skill-name"]')?.textContent).toBe('ok-skill')
        expect(rows[0].querySelector('[data-testid="workspace-skill-source"]')?.textContent).toBe(lib.skills.sourceLibrary)
        expect(rows[0].querySelector('[data-testid="workspace-skill-shadowed"]')).toBeNull()
        expect(rows[4].querySelector('[data-testid="workspace-skill-shadowed"]')?.textContent).toBe(lib.skills.shadowed)
        expect(rows[1].textContent).toContain(lib.skills.updatedNote)
    })

    test('(R) a deleted or unreadable library skill is labelled, never named by its internal id', () => {
        const goneId = '4f1c9a2e-7b3d-4e6a-9c1d-2b8e5f0a7d31'
        const badId = '9d2e7c4b-1a6f-4b3e-8c5d-0e7a2f9b1c64'
        install(
            { v: 1, enabledSkills: [userRef(goneId, H1), userRef(badId, H1)] },
            [{ v: 9, id: badId }],
        )
        const root = open()
        const rows = all(root, 'workspace-skill')
        expect(rows).toHaveLength(2)
        const names = rows.map((row) => row.querySelector('[data-testid="workspace-skill-name"]')?.textContent)
        expect(names).toEqual([lib.skills.deletedName, lib.skills.unreadableName])
        expect(root.textContent).not.toContain(goneId)
        expect(root.textContent).not.toContain(badId)
        expect(rows[0].querySelector('[data-testid="workspace-skill-state"]')?.textContent).toBe(lib.skills.state.missing)
    })

    test('(R) a built-in reference shows its source and resolves against the workspace skills', () => {
        h.bundled.push({ name: 'helper', description: 'built in', body: 'Body', audience: ['workspace'], hash: H1 })
        install({ v: 1, enabledSkills: [{ src: 'bundled', id: 'helper', hash: H1, at: 1 }] })
        const root = open()
        const row = all(root, 'workspace-skill')[0]
        expect(row.querySelector('[data-testid="workspace-skill-source"]')?.textContent).toBe(lib.skills.sourceBundled)
        expect(row.querySelector('[data-testid="workspace-skill-state"]')?.textContent).toBe(lib.skills.state.ok)
    })

    test('(R) an unreadable config shows a read-only notice naming the workspace, lists nothing and offers no mutator', () => {
        install({ v: 2, enabledSkills: [userRef('r-ok', H1)] }, [record('r-ok', 'ok-skill', H1)])
        const root = open()
        expect(byId(root, 'workspace-config-unreadable').textContent).toBe(lib.skills.configUnreadable('Notes'))
        expect(root.querySelector('[data-testid="workspace-skills-none"]')).toBeNull()
        expect(root.querySelector('[data-testid="workspace-skill"]')).toBeNull()
        expect(buttonIn(root, lib.skills.addFromLibrary).disabled).toBe(true)
        expect(buttonIn(root, lib.deny.add).disabled).toBe(true)
        expect(root.querySelector('#workspace-preset-label + select')).toBeNull()
    })

    test('(R) a workspace with no config lists no skills with the empty note', () => {
        install(undefined)
        const root = open()
        expect(byId(root, 'workspace-skills-none').textContent).toBe(lib.skills.none)
        expect(root.querySelector('[data-testid="workspace-config-unreadable"]')).toBeNull()
    })
})

describe('Remove, Accept update and Add', () => {
    test('(R) Remove drops only that reference and keeps the others', () => {
        install({ v: 1, enabledSkills: [userRef('r-ok', H1), userRef('r-upd', H1)] }, [record('r-ok', 'ok-skill', H1), record('r-upd', 'upd-skill', H1)])
        const root = open()
        buttonIn(all(root, 'workspace-skill')[0], lib.skills.remove).click()
        flushSync()
        expect(liveConfig().enabledSkills.map((ref) => ref.id)).toEqual(['r-upd'])
        expect(all(root, 'workspace-skill')).toHaveLength(1)
    })

    test('(R) Accept update moves the reference to the current hash and clears the badge', () => {
        install({ v: 1, enabledSkills: [userRef('r-upd', H1)] }, [record('r-upd', 'upd-skill', H2)])
        const root = open()
        buttonIn(root, lib.skills.acceptUpdate).click()
        flushSync()
        expect(liveConfig().enabledSkills[0].hash).toBe(H2)
        expect(byId(root, 'workspace-skill-state').textContent).toBe(lib.skills.state.ok)
        expect(Array.from(root.querySelectorAll('button')).some((button) => button.textContent?.trim() === lib.skills.acceptUpdate)).toBe(false)
    })

    test('(R) Add from library enables the skill in one tap and then shows Added', () => {
        install({ v: 1 }, [record('r-ok', 'ok-skill', H1)])
        const root = open()
        buttonIn(root, lib.skills.addFromLibrary).click()
        flushSync()
        buttonIn(byId(root, 'library-sheet'), lib.sheet.add).click()
        flushSync()
        expect(liveConfig().enabledSkills).toMatchObject([{ src: 'user', id: 'r-ok', hash: H1 }])
        expect(byId(root, 'library-sheet-added').textContent).toBe(lib.sheet.added)
        expect(all(root, 'workspace-skill')).toHaveLength(1)
    })

    test('(R) a refused change says why and leaves the config alone', () => {
        install({ v: 1, enabledSkills: [userRef('r-ok', H1)] }, [record('r-ok', 'ok-skill', H1)])
        const root = open()
        setPageStorageMode({ kind: 'read-only', reason: 'server-capability' })
        buttonIn(root, lib.skills.remove).click()
        flushSync()
        expect(byId(root, 'workspace-config-notice').textContent).toBe(lib.skills.refusal['read-only'])
        expect(liveConfig().enabledSkills).toHaveLength(1)
    })
})

describe('Copy into workspace', () => {
    function fileSet(): Array<{ path: string, text: string }> {
        return [{ path: 'SKILL.md', text: '---\nname: ok-skill\ndescription: d\n---\nBody' }, { path: 'notes/extra.txt', text: 'more' }]
    }

    async function settled(root: HTMLElement): Promise<void> {
        await vi.waitFor(() => {
            flushSync()
            expect(root.querySelector('[data-testid="workspace-notice"]')).not.toBeNull()
        })
    }

    test('(R) a library skill is copied under skills/<name>/ and the read memo is dropped afterwards', async () => {
        h.readEntry.mockResolvedValue({ ok: true, files: fileSet() })
        install({ v: 1, enabledSkills: [userRef('r-ok', H1)] }, [record('r-ok', 'ok-skill', H1)])
        const root = open()
        buttonIn(root, lib.skills.copy).click()
        await settled(root)
        expect(listFiles('w1').map((file) => file.path).sort()).toEqual(['skills/ok-skill/SKILL.md', 'skills/ok-skill/notes/extra.txt'])
        expect(readText('w1', 'skills/ok-skill/notes/extra.txt')).toEqual({ state: 'ok', text: 'more' })
        expect(byId(root, 'workspace-notice').textContent).toBe(lib.skills.copied('ok-skill', 2))
        expect(h.clearMemo).toHaveBeenCalledTimes(1)
    })

    test('(R) a failed read says why, copies nothing and still drops the read memo', async () => {
        h.readEntry.mockResolvedValue({ ok: false, reason: 'damaged' })
        install({ v: 1, enabledSkills: [userRef('r-ok', H1)] }, [record('r-ok', 'ok-skill', H1)])
        const root = open()
        buttonIn(root, lib.skills.copy).click()
        await settled(root)
        expect(byId(root, 'workspace-notice').textContent).toBe(lib.skills.copyFailed(lib.skills.readFailure.damaged))
        expect(listFiles('w1')).toHaveLength(0)
        expect(h.clearMemo).toHaveBeenCalledTimes(1)
    })

    test('(R) a read that throws is reported as unreadable and still drops the read memo', async () => {
        h.readEntry.mockRejectedValue(new Error('boom'))
        install({ v: 1, enabledSkills: [userRef('r-ok', H1)] }, [record('r-ok', 'ok-skill', H1)])
        const root = open()
        buttonIn(root, lib.skills.copy).click()
        await settled(root)
        expect(byId(root, 'workspace-notice').textContent).toBe(lib.skills.copyFailed(lib.skills.readFailure.readFailed))
        expect(h.clearMemo).toHaveBeenCalledTimes(1)
        expect(listFiles('w1')).toHaveLength(0)
    })

    test('(R) existing files are asked about once; cancelling copies nothing and keeping leaves the old text', async () => {
        h.readEntry.mockResolvedValue({ ok: true, files: fileSet() })
        install(
            { v: 1, enabledSkills: [userRef('r-ok', H1)] }, [record('r-ok', 'ok-skill', H1)],
            [{ id: 'f0', path: 'skills/ok-skill/notes/extra.txt', text: 'old', size: 3, mtime: 1 }],
        )
        const root = open()

        h.select.mockResolvedValueOnce('2')
        buttonIn(root, lib.skills.copy).click()
        await vi.waitFor(() => expect(h.clearMemo).toHaveBeenCalledTimes(1))
        expect(h.select).toHaveBeenCalledTimes(1)
        expect(listFiles('w1').map((file) => file.path)).toEqual(['skills/ok-skill/notes/extra.txt'])
        expect(readText('w1', 'skills/ok-skill/notes/extra.txt')).toEqual({ state: 'ok', text: 'old' })

        h.select.mockResolvedValueOnce('1')
        buttonIn(root, lib.skills.copy).click()
        await settled(root)
        expect(readText('w1', 'skills/ok-skill/notes/extra.txt')).toEqual({ state: 'ok', text: 'old' })
        expect(readText('w1', 'skills/ok-skill/SKILL.md').state).toBe('ok')
        expect(h.clearMemo).toHaveBeenCalledTimes(2)
    })

    test('(R) a copy over the workspace file cap is refused with the cap cause and drops the read memo', async () => {
        h.readEntry.mockResolvedValue({ ok: true, files: fileSet() })
        const crowded = Array.from({ length: 499 }, (_, index) => ({ id: `f${index}`, path: `f${index}.txt`, text: 'x', size: 1, mtime: 1 }))
        install({ v: 1, enabledSkills: [userRef('r-ok', H1)] }, [record('r-ok', 'ok-skill', H1)], crowded)
        const root = open()
        buttonIn(root, lib.skills.copy).click()
        await settled(root)
        expect(byId(root, 'workspace-notice').textContent).toBe(lib.skills.copyFailed(language.utility.workspaces.caps['too-many-files']))
        expect(listFiles('w1')).toHaveLength(499)
        expect(h.clearMemo).toHaveBeenCalledTimes(1)
    })

    test('(R) a built-in skill is copied from the registry with no library read and the memo is still dropped', async () => {
        h.bundled.push({ name: 'helper', description: 'built "in"', version: '2', body: 'Body\n', audience: ['workspace'], hash: H1 })
        install({ v: 1, enabledSkills: [{ src: 'bundled', id: 'helper', hash: H1, at: 1 }] })
        const root = open()
        buttonIn(root, lib.skills.copy).click()
        await settled(root)
        expect(h.readEntry).not.toHaveBeenCalled()
        const copied = readText('w1', 'skills/helper/SKILL.md')
        expect(copied).toEqual({ state: 'ok', text: '---\nname: "helper"\ndescription: "built \\"in\\""\nversion: "2"\n---\nBody\n' })
        expect(h.clearMemo).toHaveBeenCalledTimes(1)
    })
})

describe('skill-supplied text in the manager', () => {
    test('(R) a bidi control in a skill name is escaped in the row, and the sheet escapes description and version', () => {
        h.bundled.push({ name: 'helper', description: 'x\u202Ey', version: '1\u202E2', body: 'B', audience: ['workspace'], hash: H1 })
        install({ v: 1, enabledSkills: [userRef('r-bidi', H1), userRef('gone\u202Eid', H1)] }, [{ ...record('r-bidi', 'evil\u202Ename', H1), description: 'd\u202Ee', version: 'v\u202E1' }])
        const root = open()
        for (const name of all(root, 'workspace-skill-name')) {
            expect(name.textContent).not.toContain('\u202E')
        }
        expect(all(root, 'workspace-skill-name').some((name) => name.textContent === lib.skills.deletedName)).toBe(true)
        buttonIn(root, lib.skills.addFromLibrary).click()
        flushSync()
        expect(root.textContent).not.toContain('\u202E')
    })
})