// @vitest-environment jsdom

/**
 * The recent-changes list and Undo of one granted folder in the assistant access manager (#2674, stage G). (NR) = new rule.
 *
 * REAL: the component, the run store, the undo engine and journal, the grant client, the folder consent, the write fake at the
 * invoke wire and the Utility conversation module (which registers the subject run probe the control reads).
 * MOCKED: `DBState`, the dialogs, the toast, the model request.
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

import { language } from 'src/lang'
import { DBState } from 'src/ts/stores.svelte'
import { refreshFolderGrants } from 'src/ts/manager/assistantFolders.svelte'
import { folderGrantRunEnded, folderGrantRunStarted, type FolderGrantView, type GrantSubject } from 'src/ts/process/mcp/folder/folderGrants'
import { folderGrantWrite, folderRootKey } from 'src/ts/process/mcp/folder/folderUndo'
import { createFolderUndoController } from 'src/lib/Utility/folderUndoRun.svelte'
import { createRig, sha, type Rig } from 'src/ts/process/mcp/folder/tests/folderUndoRig'
import { defaultFolderReply } from 'src/ts/process/mcp/folder/tests/folderWire'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import ManagerFolderUndo from './ManagerFolderUndo.svelte'

const text = language.utility.workspaces
const enc = (value: string) => new Uint8Array(new TextEncoder().encode(value))
const ALL = ['discover', 'read', 'create', 'modify', 'move', 'delete'] as const
const SUB: GrantSubject = { kind: 'assistant', id: 'a1' }
const GRANT = '1'.repeat(32)
const WRITE = 'a'.repeat(32)
const UNDO = 'b'.repeat(32)
const mounted: Array<{ instance: object, target: HTMLElement }> = []
const starts: GrantSubject[] = []
const wireCalls: string[] = []

let rig: Rig
let rootKey: string
let grantViews: unknown[]
let told: boolean[]

const row = (): FolderGrantView => ({
    id: GRANT, subject: SUB, label: 'docs', canon: rig.canon, rights: ['read'], duration: 'session', state: 'ok', at: 1, name: null, auto: null, always: { changes: false, delete: null },
})

beforeAll(async () => {
    await import('src/ts/process/utility/utilityConversation.svelte')
}, 60000)

beforeEach(async () => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    setPageStorageMode({ kind: 'store2' })
    Object.assign(DBState.db, { utilityAssistants: [{ v: 1, id: 'a1', presetId: 'p1' }] })
    rig = createRig(h)
    rig.fake.grant(WRITE, { rights: [...ALL] }).grant(UNDO, { rights: [...ALL] })
    rootKey = await folderRootKey(rig.canon)
    grantViews = [row()]
    told = []
    wireCalls.length = 0
    const prior = rig.fw.reply
    rig.fw.reply = (cmd, args, options) => {
        wireCalls.push(cmd)
        switch (cmd) {
            case 'folder_grants_list': return { grants: grantViews, store: 'loaded' }
            case 'folder_run_open': return { run: 'run1', handles: [{ grant: GRANT, handle: UNDO, rights: [...ALL] }], refused: [] }
            case 'folder_run_close':
            case 'folder_page_reset': return defaultFolderReply(cmd)
            default: return prior(cmd, args, options)
        }
    }
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => { })
        target.remove()
    }
    for (const sub of starts.splice(0)) {
        folderGrantRunEnded(sub)
    }
    rig.dispose()
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

async function edit(rel: string, from: string, to: string): Promise<string> {
    const result = await folderGrantWrite({
        handle: WRITE, rootKey, sub: SUB, conv: 'hybrid:c1', run: 'r1', undo: 'keep', signal: new AbortController().signal, holds: () => true,
        op: { op: 'replace', rel, bytes: enc(to), preHash: sha(from), preImage: enc(from) },
    })
    if (!result.ok || result.entryId === null) {
        throw new Error(`setup grant edit failed: ${JSON.stringify(result)}`)
    }
    return result.entryId
}

function show(disabled = false): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(ManagerFolderUndo as never, { target, props: { subject: SUB, row: row(), disabled, onundoable: (value: boolean) => { told.push(value) } } })
    mounted.push({ instance, target })
    flushSync()
    return target
}

const one = (root: ParentNode, id: string) => root.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)
const toggle = (root: ParentNode) => one(root, 'manager-folder-undo-toggle')
const undoButtons = (root: ParentNode) => [...root.querySelectorAll<HTMLButtonElement>('[data-testid="manager-folder-undo-button"]')]
const statusText = (root: ParentNode) => one(root, 'folder-undo-status')?.textContent?.trim() ?? ''
const fileText = (rel: string) => rig.fake.dump().files[rel]?.text
const quiet = () => new Promise<void>((resolve) => setTimeout(resolve, 100))

async function until(check: () => void): Promise<void> {
    await vi.waitFor(() => {
        flushSync()
        check()
    })
}

async function opened(root: HTMLElement): Promise<void> {
    await until(() => expect(toggle(root)).not.toBeNull())
    toggle(root)!.click()
    await until(() => expect(undoButtons(root)).toHaveLength(1))
    await until(() => expect(undoButtons(root)[0].disabled).toBe(false))
}

describe('the manager list of one granted folder', () => {
    test('(NR) manager_panel_undo: the list opens from a labelled toggle, tells the parent an Undo exists and undoes the change', async () => {
        rig.fake.file('a.md', 'a0')
        await edit('a.md', 'a0', 'a1')
        const root = show()
        await until(() => expect(toggle(root)).not.toBeNull())
        expect(toggle(root)!.getAttribute('aria-expanded')).toBe('false')
        expect(toggle(root)!.getAttribute('aria-label')).toBe(language.utility.manager.folders.recentChangesFor('docs'))
        expect(root.querySelector('[data-part="manager-folder-undo"]')).not.toBeNull()
        expect(told.at(-1)).toBe(true)
        expect(undoButtons(root)).toHaveLength(0)

        await opened(root)
        expect(toggle(root)!.getAttribute('aria-expanded')).toBe('true')
        undoButtons(root)[0].click()
        await until(() => expect(statusText(root)).toBe('Restored 1 of 1 file.'))

        expect(fileText('a.md')).toBe('a0')
        expect(wireCalls).toContain('folder_run_open')
    })

    test('(NR) another_surface_undo_relists_row: an Undo run by a second surface refreshes this row and its parent', async () => {
        rig.fake.file('a.md', 'a0')
        const id = await edit('a.md', 'a0', 'a1')
        const root = show()
        await opened(root)
        expect(root.querySelectorAll('[data-testid="manager-folder-undo-item"]')).toHaveLength(1)
        const other = createFolderUndoController(() => { })

        await other.startGrant(SUB, rootKey, { kind: 'step', id }, 'step-list')

        expect(fileText('a.md')).toBe('a0')
        await until(() => expect(root.querySelectorAll('[data-testid="manager-folder-undo-item"]')).toHaveLength(2))
        other.destroy()
    })

    test('(NR) no change and a revoked grant offer nothing and tell the parent so', async () => {
        const root = show()
        await until(() => expect(told.length).toBeGreaterThan(0))
        expect(told.at(-1)).toBe(false)
        expect(toggle(root)).toBeNull()

        rig.fake.file('a.md', 'a0')
        await edit('a.md', 'a0', 'a1')
        const withChange = show()
        await until(() => expect(toggle(withChange)).not.toBeNull())
        expect(told.at(-1)).toBe(true)

        grantViews = []
        await refreshFolderGrants()
        await until(() => expect(toggle(withChange)).toBeNull())
        expect(told.at(-1)).toBe(false)
    })

    test('(NR) manager_undo_waits_while_subject_runs: Undo is off while any run of the subject is live and back on after the last one ends', async () => {
        rig.fake.file('a.md', 'a0')
        await edit('a.md', 'a0', 'a1')
        const root = show()
        await opened(root)

        folderGrantRunStarted(SUB)
        starts.push(SUB)
        folderGrantRunStarted(SUB)
        starts.push(SUB)
        flushSync()
        expect(undoButtons(root)[0].disabled).toBe(true)
        folderGrantRunEnded(SUB)
        starts.pop()
        flushSync()
        expect(undoButtons(root)[0].disabled).toBe(true)
        undoButtons(root)[0].click()
        await quiet()
        expect(wireCalls).not.toContain('folder_run_open')
        expect(fileText('a.md')).toBe('a1')

        folderGrantRunEnded(SUB)
        starts.pop()
        await until(() => expect(undoButtons(root)[0].disabled).toBe(false))
    })

    test('(NR) a disabled section (a busy detail) turns the Undo off', async () => {
        rig.fake.file('a.md', 'a0')
        await edit('a.md', 'a0', 'a1')
        const root = show(true)
        await until(() => expect(toggle(root)).not.toBeNull())
        toggle(root)!.click()
        await until(() => expect(undoButtons(root)).toHaveLength(1))

        expect(undoButtons(root)[0].disabled).toBe(true)
        undoButtons(root)[0].click()
        await quiet()
        expect(wireCalls).not.toContain('folder_run_open')
    })

    test('(NR) a run of the subject that journals a change and ends tells the parent without opening the list', async () => {
        const root = show()
        await until(() => expect(told.length).toBeGreaterThan(0))
        expect(told.at(-1)).toBe(false)

        folderGrantRunStarted(SUB)
        starts.push(SUB)
        rig.fake.file('a.md', 'a0')
        await edit('a.md', 'a0', 'a1')
        folderGrantRunEnded(SUB)
        starts.pop()

        await until(() => expect(told.at(-1)).toBe(true))
        expect(toggle(root)).not.toBeNull()
        expect(text.folderRecentChanges).toBe(toggle(root)!.textContent?.trim())
    })
})
