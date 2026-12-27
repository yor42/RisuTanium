// @vitest-environment jsdom

/**
 * The stored limits reach every write of the workspace manager: picked files, zip import and skill copy. Raised limits
 * let a write pass that the starting values refuse, and lowered ones refuse it. The writing tools are covered with the
 * client. REAL: the manager, the model, the zip engine and the limits over an in-memory byte store.
 */
import { zipSync } from 'fflate'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database, UtilityWorkspace } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore } from '../../../files/tests/memoryByteStore'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    pickMany: vi.fn(async (): Promise<File[] | null> => null),
    pickOne: vi.fn(async (): Promise<File | null> => null),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alert', () => ({ alertConfirm: async () => true, alertSelect: async () => '0' }))
vi.mock('src/ts/globalApi.svelte', () => ({ downloadFile: async () => true, requestSaveNow: () => {} }))
vi.mock('src/ts/util', () => ({ selectMultipleFileObjects: h.pickMany, selectSingleFileObject: h.pickOne }))
vi.mock('src/ts/process/mcp/toolGrants', () => ({ removeWorkspaceToolGrants: vi.fn() }))
vi.mock('src/ts/skills/registry', () => ({
    bundledFor: () => [{ name: 'helper', description: 'Helps.', body: 'Body.', audience: ['workspace'] }],
}))

import { language } from 'src/lang'
import { resetWorkspaceLimitsForTests, setWorkspaceLimit } from '../workspaceLimits'
import { readWorkspaceFiles } from '../workspaceModel.svelte'
import { DBState } from 'src/ts/stores.svelte'
import WorkspaceManager from '../../../../../lib/Utility/WorkspaceManager.svelte'

const text = language.utility.workspaces
const lib = language.utility.library
const MIB = 1024 * 1024
const BIG = new TextEncoder().encode('x'.repeat(MIB + 100))
const SMALL = new TextEncoder().encode('small')

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function seed(count: number): void {
    const files: UtilityWorkspace['files'] = Array.from({ length: count }, (_, index) => ({ id: `f${index}`, path: `f${index}.md`, text: '', size: 0, mtime: 1 }))
    DBState.db = {
        utilityWorkspaces: [{ id: 'w1', name: 'Notes', createdAt: 1, files, config: { v: 1, enabledSkills: [{ src: 'bundled', id: 'helper', hash: 'a'.repeat(64), at: 1 }] } }],
    } as unknown as Database
}

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(WorkspaceManager, { target, props: {} }), target })
    flushSync()
    target.querySelector<HTMLElement>('[data-testid="workspace-row"]')!.click()
    flushSync()
    return target
}

function press(root: HTMLElement, label: string): void {
    Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === label)!.click()
}

async function notice(root: HTMLElement): Promise<string> {
    await vi.waitFor(() => {
        flushSync()
        expect(root.querySelector('[data-testid="workspace-notice"]')).not.toBeNull()
    })
    return root.querySelector('[data-testid="workspace-notice"]')!.textContent!
}

const paths = () => readWorkspaceFiles('w1').map((file) => file.path)

const fileOf = (name: string, content: Uint8Array) => new File([content.slice().buffer], name)

beforeEach(() => {
    resetWorkspaceLimitsForTests()
    h.store = createMemoryByteStore()
    h.pickMany.mockReset()
    h.pickOne.mockReset()
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
})

describe('picked files', () => {
    test('a raised file limit lets a larger file in', async () => {
        seed(2)
        await setWorkspaceLimit('fileMiB', 2)
        h.pickMany.mockResolvedValue([fileOf('big.txt', BIG)])
        const root = open()
        press(root, text.addFiles)
        expect(await notice(root)).toBe(text.importDone(1, 0))
        expect(paths()).toContain('big.txt')
    })

    test('a lowered file count refuses the import', async () => {
        seed(2)
        await setWorkspaceLimit('workspaceFiles', 2)
        h.pickMany.mockResolvedValue([fileOf('new.txt', SMALL)])
        const root = open()
        press(root, text.addFiles)
        expect(await notice(root)).toBe(text.capsRefused(text.caps['too-many-files']))
        expect(paths()).toHaveLength(2)
    })
})

describe('zip import', () => {
    test('a raised file limit lets a larger file in', async () => {
        seed(2)
        await setWorkspaceLimit('fileMiB', 2)
        h.pickOne.mockResolvedValue(fileOf('a.zip', zipSync({ 'big.txt': BIG })))
        const root = open()
        press(root, text.importZip)
        expect(await notice(root)).toBe(text.importDone(1, 0))
        expect(paths()).toContain('big.txt')
    })

    test('a lowered file count refuses the import', async () => {
        seed(2)
        await setWorkspaceLimit('workspaceFiles', 2)
        h.pickOne.mockResolvedValue(fileOf('a.zip', zipSync({ 'new.txt': SMALL })))
        const root = open()
        press(root, text.importZip)
        expect(await notice(root)).toBe(text.capsRefused(text.caps['too-many-files']))
        expect(paths()).toHaveLength(2)
    })
})

describe('skill copy', () => {
    test('a raised file count lets the copy in', async () => {
        seed(500)
        await setWorkspaceLimit('workspaceFiles', 501)
        const root = open()
        press(root, lib.skills.copy)
        expect(await notice(root)).toBe(lib.skills.copied('helper', 1))
        expect(paths()).toContain('skills/helper/SKILL.md')
    })

    test('a lowered file count refuses the copy', async () => {
        seed(2)
        await setWorkspaceLimit('workspaceFiles', 2)
        const root = open()
        press(root, lib.skills.copy)
        expect(await notice(root)).toBe(lib.skills.copyFailed(text.caps['too-many-files']))
        expect(paths()).toHaveLength(2)
    })
})
