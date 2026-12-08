// @vitest-environment jsdom

/**
 * Recent folder changes in the workspace manager (#1269 T6-4 Part B). (NR) = new rule; (CG) = guard.
 *
 * REAL: the manager component, the run store, the undo engine, the folder consent and backend, and the write fake at the
 * invoke wire over the rig's in-memory journal store; the Utility conversation object is the real exported one.
 * MOCKED: `DBState`, the dialogs, the toast, the model request. The engine's entry points are wrapped in spies that call through.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { ByteStore } from 'src/ts/storage/store/contract'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertSelect: vi.fn(async () => '0'), alertToast: vi.fn() }))
vi.mock('src/ts/globalApi.svelte', () => ({ downloadFile: vi.fn(), saveAsset: vi.fn(), loadAsset: vi.fn(), getFileSrc: vi.fn(), readImage: vi.fn() }))
vi.mock('src/ts/util', () => ({ selectMultipleFileObjects: vi.fn(), selectSingleFileObject: vi.fn() }))
vi.mock('src/ts/process/mcp/toolGrants', () => ({ removeWorkspaceToolGrants: vi.fn(async () => undefined) }))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: vi.fn() }))
vi.mock('src/ts/process/mcp/folder/folderUndo', async (importOriginal) => {
    const real = await importOriginal<typeof import('src/ts/process/mcp/folder/folderUndo')>()
    return {
        ...real,
        precheckFolderUndo: vi.fn(real.precheckFolderUndo),
        executeFolderUndo: vi.fn(real.executeFolderUndo),
        cancelFolderUndo: vi.fn(real.cancelFolderUndo),
    }
})

import { language } from 'src/lang'
import { cancelFolderUndo, executeFolderUndo, journaledWrite, precheckFolderUndo } from 'src/ts/process/mcp/folder/folderUndo'
import { FOLDER_UNDO_BLOB_PREFIX } from 'src/ts/process/mcp/folder/folderUndoPlan'
import { createRig, entryOf, putIndex, sha, type Rig } from 'src/ts/process/mcp/folder/tests/folderUndoRig'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import { utilityConversation } from 'src/ts/process/utility/utilityConversation.svelte'
import WorkspaceManager from '../WorkspaceManager.svelte'

const text = language.utility.workspaces
// A copy in the page's own realm: the write fake checks `instanceof Uint8Array`, which a TextEncoder result fails under jsdom.
const enc = (value: string) => new Uint8Array(new TextEncoder().encode(value))
const mounted: Array<{ instance: object, target: HTMLElement }> = []
let rig: Rig

beforeAll(async () => {
    await import('src/ts/process/utility/utilityConversation.svelte')
}, 60000)

beforeEach(async () => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    setPageStorageMode({ kind: 'store2' })
    rig = createRig(h)
    await rig.bind()
    DBState.db = {
        utilityWorkspaces: [
            { id: 'ws1', name: 'One', createdAt: 1, files: [] },
            { id: 'ws2', name: 'Two', createdAt: 1, files: [] },
        ],
    } as unknown as Database
    vi.mocked(precheckFolderUndo).mockClear()
    vi.mocked(executeFolderUndo).mockClear()
    vi.mocked(cancelFolderUndo).mockClear()
    utilityConversation.runId = null
    utilityConversation.workspaceId = null
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => { })
        target.remove()
    }
    utilityConversation.runId = null
    utilityConversation.workspaceId = null
    rig.dispose()
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

const base = () => ({ ws: 'ws1', conv: 'c1', canon: rig.canon, undo: 'keep' as const, signal: new AbortController().signal })

async function edit(rel: string, from: string, to: string, run = 'r1'): Promise<string> {
    const result = await journaledWrite({ ...base(), run, op: { op: 'replace', rel, bytes: enc(to), preHash: sha(from), preImage: enc(from) } })
    if (!result.ok || result.entryId === null) {
        throw new Error(`setup edit failed: ${JSON.stringify(result)}`)
    }
    return result.entryId
}

function open(select = 'One'): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(WorkspaceManager, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    Array.from(target.querySelectorAll<HTMLElement>('[data-testid="workspace-row"]')).find((row) => row.textContent?.includes(select))?.click()
    flushSync()
    return target
}

const byId = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const items = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-testid="workspace-folder-recent-item"]')]
const undoButton = (item: HTMLElement) => [...item.querySelectorAll('button')].find((button) => button.textContent?.trim() === text.folderUndo) ?? null
const itemText = (item: HTMLElement) => item.querySelector('span')?.textContent?.trim() ?? ''
const quiet = () => new Promise<void>((resolve) => setTimeout(resolve, 100))
const fileText = (rel: string) => rig.fake.dump().files[rel]?.text

async function until(check: () => void): Promise<void> {
    await vi.waitFor(() => {
        flushSync()
        check()
    })
}

describe('where Recent folder changes is shown', () => {
    test('(NR) W10 it is listed in a bound folder, newest first, each with Undo', async () => {
        rig.fake.file('a.md', 'a0').file('b.md', 'b0')
        await edit('a.md', 'a0', 'a1')
        await edit('b.md', 'b0', 'b1')
        const root = open()

        await until(() => expect(items(root)).toHaveLength(2))

        expect(byId(root, 'workspace-folder-recent-heading')?.textContent).toBe(text.folderRecentChanges)
        expect(items(root).map(itemText)).toEqual(['Replace b.md', 'Replace a.md'])
        expect(items(root).every((item) => undoButton(item) !== null && !undoButton(item)!.disabled)).toBe(true)
        expect(byId(root, 'workspace-folder-recent-hidden')).toBeNull()
    })

    test('(NR) W10 a change made in a different folder is counted and not listed', async () => {
        rig.fake.file('a.md', 'a0')
        await edit('a.md', 'a0', 'a1')
        const index = JSON.parse(new TextDecoder().decode(rig.store.files.get('consent/folder-undo/index.json')!)) as { v: 1, entries: Parameters<typeof putIndex>[1] }
        putIndex(rig.store, [...index.entries, entryOf({ op: 'replace', rel: 'z.md', ws: 'ws1', rootKey: 'another-folder' })])
        const root = open()

        await until(() => expect(items(root)).toHaveLength(1))

        expect(byId(root, 'workspace-folder-recent-hidden')?.textContent).toBe(text.folderHiddenChanges(1))
        expect(itemText(items(root)[0])).toBe('Replace a.md')
    })

    test('(NR) W10 nothing is shown for a workspace with no folder, and nothing for an empty journal', async () => {
        rig.fake.file('a.md', 'a0')
        await edit('a.md', 'a0', 'a1')
        const unbound = open('Two')
        await quiet()
        flushSync()
        expect(byId(unbound, 'workspace-folder-recent-heading')).toBeNull()
        expect(items(unbound)).toHaveLength(0)
    })

    test('(NR) W10 nothing is shown while the folder can\'t be found', async () => {
        rig.fake.file('a.md', 'a0')
        await edit('a.md', 'a0', 'a1')
        rig.rootMissing(true)
        const root = open()

        await until(() => expect(byId(root, 'workspace-folder-missing')).not.toBeNull())
        await quiet()
        flushSync()

        expect(byId(root, 'workspace-folder-recent-heading')).toBeNull()
    })

    test('(CG) an empty journal renders no Recent section', async () => {
        const root = open()
        await until(() => expect(byId(root, 'workspace-folder-bound')).not.toBeNull())
        await quiet()
        flushSync()

        expect(byId(root, 'workspace-folder-recent-heading')).toBeNull()
    })

    test('(NR) W15 an entry whose undo copy can\'t be read shows its line and no Undo', async () => {
        rig.fake.file('a.md', 'a0')
        await edit('a.md', 'a0', 'a1')
        const blobKey = [...rig.store.files.keys()].find((key) => key.startsWith(FOLDER_UNDO_BLOB_PREFIX))!
        rig.store.files.set(blobKey, enc('damaged'))
        const root = open()

        await until(() => expect(items(root)).toHaveLength(1))

        const item = items(root)[0]
        expect(item.querySelector('[data-testid="workspace-folder-recent-unreadable"]')?.textContent).toBe(text.folderUndoCopyUnreadable)
        expect(undoButton(item)).toBeNull()
    })
})

describe('undoing from the list', () => {
    test('(NR) an Undo restores the file, shows the result and lists the undo as a new change', async () => {
        rig.fake.file('a.md', 'a0')
        await edit('a.md', 'a0', 'a1')
        const root = open()
        await until(() => expect(items(root)).toHaveLength(1))

        undoButton(items(root)[0])!.click()
        await until(() => expect(items(root)).toHaveLength(2))

        expect(fileText('a.md')).toBe('a0')
        expect(root.querySelector('[data-testid="folder-undo-status"]')?.textContent?.trim()).toBe('Restored 1 of 1 file.')
        expect(itemText(items(root)[0])).toBe('Undo of a.md')
        expect(undoButton(items(root)[0])).not.toBeNull()
        expect(undoButton(items(root)[1])).toBeNull()
    })

    test('(NR) W17 after a move\'s undo the list shows its undo entries, each with Undo, and no mark', async () => {
        rig.fake.file('a.md', 'a0')
        const moved = await journaledWrite({ ...base(), run: 'r1', op: { op: 'move', rel: 'a.md', to: 'b.md', preHash: sha('a0'), preImage: enc('a0') } })
        expect(moved.ok).toBe(true)
        const root = open()
        await until(() => expect(items(root)).toHaveLength(1))

        undoButton(items(root)[0])!.click()
        await until(() => expect(items(root).length).toBeGreaterThanOrEqual(2))

        expect(fileText('a.md')).toBe('a0')
        const undoEntries = items(root).filter((item) => itemText(item).startsWith('Undo of'))
        expect(undoEntries.length).toBe(2)
        expect(undoEntries.every((item) => undoButton(item) !== null)).toBe(true)
        expect(items(root).every((item) => !/mark/i.test(item.textContent ?? ''))).toBe(true)
    })

    test('(NR) a conflict opens the panel under the list and Cancel releases the ticket', async () => {
        rig.fake.file('a.md', 'a0')
        await edit('a.md', 'a0', 'a1')
        const root = open()
        await until(() => expect(items(root)).toHaveLength(1))
        rig.fake.file('a.md', 'external')

        undoButton(items(root)[0])!.click()
        await until(() => expect(byId(root, 'folder-undo-panel')).not.toBeNull())
        byId(root, 'folder-undo-cancel')!.click()
        flushSync()

        expect(byId(root, 'folder-undo-panel')).toBeNull()
        expect(vi.mocked(cancelFolderUndo)).toHaveBeenCalledTimes(1)
        expect(fileText('a.md')).toBe('external')
    })
})

describe('while a reply in the workspace runs (Q7, MC-9573)', () => {
    test('(NR) W31 (a)-(c) Undo is off during a run in this workspace, on in another one, and back when it ends', async () => {
        rig.fake.file('a.md', 'a0')
        await edit('a.md', 'a0', 'a1')
        const root = open()
        await until(() => expect(items(root)).toHaveLength(1))
        const button = () => undoButton(items(root)[0])!

        utilityConversation.runId = 'run-1'
        utilityConversation.workspaceId = 'ws1'
        flushSync()
        expect(button().disabled).toBe(true)
        button().click()
        flushSync()
        expect(vi.mocked(precheckFolderUndo)).not.toHaveBeenCalled()

        utilityConversation.workspaceId = 'ws2'
        flushSync()
        expect(button().disabled).toBe(false)

        utilityConversation.workspaceId = 'ws1'
        utilityConversation.runId = null
        flushSync()
        await quiet()
        expect(button().disabled).toBe(false)
        button().click()
        await until(() => expect(fileText('a.md')).toBe('a0'))
        expect(vi.mocked(precheckFolderUndo)).toHaveBeenCalledTimes(1)
    })

    test('(NR) W31 (d) with a conflict panel open, Restore anyway and Skip are off during a run and Cancel stays on', async () => {
        rig.fake.file('a.md', 'a0')
        await edit('a.md', 'a0', 'a1')
        const root = open()
        await until(() => expect(items(root)).toHaveLength(1))
        rig.fake.file('a.md', 'external')
        undoButton(items(root)[0])!.click()
        await until(() => expect(byId(root, 'folder-undo-panel')).not.toBeNull())

        utilityConversation.runId = 'run-1'
        utilityConversation.workspaceId = 'ws1'
        flushSync()
        expect(byId(root, 'folder-undo-restore-anyway')!.hasAttribute('disabled')).toBe(true)
        expect(byId(root, 'folder-undo-skip')!.hasAttribute('disabled')).toBe(true)
        expect(byId(root, 'folder-undo-cancel')!.hasAttribute('disabled')).toBe(false)
        byId(root, 'folder-undo-restore-anyway')!.click()
        flushSync()
        expect(vi.mocked(executeFolderUndo)).not.toHaveBeenCalled()

        utilityConversation.runId = null
        flushSync()
        await quiet()
        expect(byId(root, 'folder-undo-restore-anyway')!.hasAttribute('disabled')).toBe(false)
    })

    test('(NR) R3-E7 the list is taken again when a run in this workspace ends', async () => {
        rig.fake.file('a.md', 'a0').file('b.md', 'b0')
        await edit('a.md', 'a0', 'a1')
        const root = open()
        await until(() => expect(items(root)).toHaveLength(1))
        utilityConversation.runId = 'run-1'
        utilityConversation.workspaceId = 'ws1'
        flushSync()
        await quiet()

        await edit('b.md', 'b0', 'b1', 'run-1')
        expect(items(root)).toHaveLength(1)
        utilityConversation.runId = null
        flushSync()

        await until(() => expect(items(root)).toHaveLength(2))
    })
})
