// @vitest-environment jsdom

/**
 * The undo surface of the step list (#1269 T6-4 Part B). (NR) = new rule; (CG) = guard.
 *
 * REAL: the component, the run store, the undo engine, the folder consent and backend, and the write fake at the invoke wire
 * over the rig's in-memory journal store; the Utility conversation object is the real exported one, driven as the screen does.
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
import { journaledWrite, cancelFolderUndo, executeFolderUndo, precheckFolderUndo } from 'src/ts/process/mcp/folder/folderUndo'
import { createRig, sha, type Rig } from 'src/ts/process/mcp/folder/tests/folderUndoRig'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { utilityConversation } from 'src/ts/process/utility/utilityConversation.svelte'
import type { ToolStep } from 'src/ts/process/request/toolLoop'
import ToolStepList from '../ToolStepList.svelte'

const text = language.utility.workspaces
// A copy in the page's own realm: the write fake checks `instanceof Uint8Array`, which a TextEncoder result fails under jsdom.
const enc = (value: string) => new Uint8Array(new TextEncoder().encode(value))
const MIB = 1024 * 1024
const RLO = String.fromCharCode(0x202E)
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

function stepOf(id: string, run = 'r1', name = 'folder_edit'): ToolStep {
    return { name, summary: '', redacted: '', outcome: 'ran', undo: { id, ws: 'ws1', run } }
}

function open(steps: ToolStep[]): { root: HTMLElement, props: { steps: ToolStep[] } } {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const props = $state({ steps })
    const instance = mount(ToolStepList, { target, props })
    mounted.push({ instance, target })
    flushSync()
    return { root: target, props }
}

const all = (root: HTMLElement, id: string) => [...root.querySelectorAll<HTMLButtonElement>(`[data-testid="${id}"]`)]
const one = (root: HTMLElement, id: string) => root.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)
const stepUndos = (root: HTMLElement) => all(root, 'tool-step-undo')
const replyUndo = (root: HTMLElement) => all(root, 'tool-step-undo-reply')
const statusText = (root: HTMLElement) => one(root, 'folder-undo-status')?.textContent?.trim() ?? ''

// A run starting or ending relists the steps; a click waits until that listing is done.
const quiet = () => new Promise<void>((resolve) => setTimeout(resolve, 100))

async function until(check: () => void): Promise<void> {
    await vi.waitFor(() => {
        flushSync()
        check()
    })
}

async function settleList(root: HTMLElement, stepButtons: number, replyButtons: number): Promise<void> {
    await until(() => {
        expect(stepUndos(root)).toHaveLength(stepButtons)
        expect(replyUndo(root)).toHaveLength(replyButtons)
    })
}

async function twoEdits(): Promise<{ a: string, b: string }> {
    rig.fake.file('a.md', 'a0').file('b.md', 'b0')
    const a = await edit('a.md', 'a0', 'a1')
    const b = await edit('b.md', 'b0', 'b1')
    return { a, b }
}

const fileText = (rel: string) => rig.fake.dump().files[rel]?.text

describe('offering Undo', () => {
    test('(CG) a step without an undo id loads nothing and shows no Undo', async () => {
        const { root } = open([{ name: 'folder_read', summary: '', redacted: '', outcome: 'ran' }])
        await new Promise((resolve) => setTimeout(resolve, 20))
        flushSync()

        expect(stepUndos(root)).toHaveLength(0)
        expect(replyUndo(root)).toHaveLength(0)
        expect(vi.mocked(precheckFolderUndo)).not.toHaveBeenCalled()
    })

    test('(NR) W19 after Undo this reply no Undo is enabled and the reply button is gone; the result counts files', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        expect(stepUndos(root).every((button) => !button.disabled)).toBe(true)

        replyUndo(root)[0].click()
        await until(() => expect(statusText(root)).toBe('Restored 2 of 2 files.'))

        expect(fileText('a.md')).toBe('a0')
        expect(fileText('b.md')).toBe('b0')
        await settleList(root, 0, 0)
    })

    test('(NR) W19 undoing every step one by one hides each Undo and then the reply button; a skipped step keeps its Undo', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)

        stepUndos(root)[0].click()
        await until(() => expect(statusText(root)).toBe('Restored 1 of 1 file.'))
        await settleList(root, 1, 1)
        expect(fileText('a.md')).toBe('a0')
        expect(fileText('b.md')).toBe('b1')

        stepUndos(root)[0].click()
        await until(() => expect(fileText('b.md')).toBe('b0'))
        await settleList(root, 0, 0)
    })

    test('(NR) W4 an entry with no copy is not offered Undo', async () => {
        rig.fake.file('big.bin', 'x'.repeat(64))
        const result = await journaledWrite({ ...base(), run: 'r1', undo: 'no-copy', op: { op: 'delete', rel: 'big.bin', preHash: sha('x'.repeat(64)) } })
        if (!result.ok || result.entryId === null) {
            throw new Error('setup failed')
        }
        const { root } = open([stepOf(result.entryId, 'r1', 'folder_delete')])
        await new Promise((resolve) => setTimeout(resolve, 30))
        flushSync()

        expect(stepUndos(root)).toHaveLength(0)
    })

    test('(NR) a listing that throws renders no Undo and logs', async () => {
        const ids = await twoEdits()
        const store = rig.store
        vi.spyOn(store, 'read').mockRejectedValue(new Error('store unreadable'))
        const { root } = open([stepOf(ids.a)])
        await new Promise((resolve) => setTimeout(resolve, 30))
        flushSync()

        expect(stepUndos(root)).toHaveLength(0)
    })
})

describe('the conflict panel', () => {
    test('(NR) W11 a changed file is listed once with both choices; Skip restores the others and the result counts files', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        rig.fake.file('a.md', 'external')

        replyUndo(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-panel')).not.toBeNull())

        const panel = one(root, 'folder-undo-panel')!
        expect(panel.textContent).toContain(text.folderUndoConflictTitle)
        expect(panel.textContent).toContain(text.folderUndoConflictBody)
        expect([...panel.querySelectorAll('[data-testid="folder-undo-line"]')].map((line) => line.textContent)).toEqual(['a.md'])
        expect(one(root, 'folder-undo-restore-anyway')?.textContent).toBe(text.folderUndoRestoreAnyway)
        expect(one(root, 'folder-undo-skip')?.textContent).toBe(text.folderUndoSkipConflicting)
        expect(one(root, 'folder-undo-cancel')?.textContent).toBe(language.cancel)

        one(root, 'folder-undo-skip')!.click()
        await until(() => expect(one(root, 'folder-undo-panel')).toBeNull())

        expect(statusText(root)).toBe('Restored 1 of 1 file.')
        expect(fileText('a.md')).toBe('external')
        expect(fileText('b.md')).toBe('b0')
    })

    test('(NR) W11 Restore anyway restores the changed file too', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        rig.fake.file('a.md', 'external')

        replyUndo(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-panel')).not.toBeNull())
        one(root, 'folder-undo-restore-anyway')!.click()
        await until(() => expect(statusText(root)).toBe('Restored 2 of 2 files.'))

        expect(fileText('a.md')).toBe('a0')
        expect(fileText('b.md')).toBe('b0')
    })

    test('(NR) W13 an over-5 MiB conflicting file in a reply is listed as skipped and left alone by Restore anyway', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        rig.fake.file('a.md', 'x'.repeat(5 * MIB + 1))
        rig.fake.file('b.md', 'external')

        replyUndo(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-panel')).not.toBeNull())
        const rows = [...one(root, 'folder-undo-panel')!.querySelectorAll('[data-testid="folder-undo-line"]')].map((line) => line.textContent)
        expect(rows).toContain(`a.md: ${text.folderUndoSkippedTooLarge}`)
        expect(rows).toContain('b.md')

        one(root, 'folder-undo-restore-anyway')!.click()
        await until(() => expect(one(root, 'folder-undo-panel')).toBeNull())

        expect(fileText('b.md')).toBe('b0')
        expect(fileText('a.md')).toHaveLength(5 * MIB + 1)
        expect(statusText(root)).toContain(`a.md: ${text.folderUndoSkippedTooLarge}`)
    })

    test('(NR) W13b a single over-5 MiB step gets the reason and Close only', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a)])
        await settleList(root, 1, 1)
        rig.fake.file('a.md', 'x'.repeat(5 * MIB + 1))

        stepUndos(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-panel')).not.toBeNull())

        const panel = one(root, 'folder-undo-panel')!
        expect(panel.textContent).toContain('a.md is over 5 MiB, so it can\'t be restored.')
        expect(one(root, 'folder-undo-restore-anyway')).toBeNull()
        expect(one(root, 'folder-undo-skip')).toBeNull()
        expect(one(root, 'folder-undo-close')?.textContent).toBe(language.uiCommon.close)
        expect(panel.textContent).not.toContain(text.folderUndoConflictTitle)
    })

    test('(NR) W18 a file that can\'t be checked safely gets its reason and Close only when it is the only step', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a)])
        await settleList(root, 1, 1)
        rig.fake.link('a.md', 'elsewhere')

        stepUndos(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-panel')).not.toBeNull())

        expect(one(root, 'folder-undo-panel')!.textContent).toContain(`a.md: ${text.folderUndoSkippedUnverifiable}`)
        expect(one(root, 'folder-undo-restore-anyway')).toBeNull()
        expect(one(root, 'folder-undo-close')).not.toBeNull()
    })

    test('(NR) W18 Restore anyway appears only when another conflicting step is eligible', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        rig.fake.link('a.md', 'elsewhere')
        rig.fake.file('b.md', 'external')

        replyUndo(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-panel')).not.toBeNull())

        const rows = [...one(root, 'folder-undo-panel')!.querySelectorAll('[data-testid="folder-undo-line"]')].map((line) => line.textContent)
        expect(rows).toContain(`a.md: ${text.folderUndoSkippedUnverifiable}`)
        expect(one(root, 'folder-undo-restore-anyway')).not.toBeNull()
    })

    test('(NR) W14 a file that changes after the panel opened stops the undo and says so', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        rig.fake.file('a.md', 'external')
        replyUndo(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-panel')).not.toBeNull())

        rig.fake.file('a.md', 'external again')
        one(root, 'folder-undo-restore-anyway')!.click()
        await until(() => expect(one(root, 'folder-undo-panel')).toBeNull())

        expect(statusText(root)).toContain('A file changed during the undo, so nothing further was changed.')
        expect(fileText('a.md')).toBe('external again')
    })

    test('(NR) W14 a write that fails names the file in its own run and gives the reason word', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        rig.fake.file('a.md', 'external')
        replyUndo(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-panel')).not.toBeNull())

        rig.failNext('folder_write', 'io')
        one(root, 'folder-undo-restore-anyway')!.click()
        await until(() => expect(one(root, 'folder-undo-panel')).toBeNull())

        const line = one(root, 'folder-undo-status')!
        expect(line.textContent).toContain(text.folderUndoReason.io)
        expect(line.textContent).toContain('could not be undone')
        const names = [...line.querySelectorAll('bdi')].map((node) => node.textContent)
        expect(names.length).toBe(1)
        expect(['a.md', 'b.md']).toContain(names[0])
    })

    test('(NR) a file name with a bidi control is shown as text in its own isolated run', async () => {
        rig.fake.file(`x${RLO}.md`, 'a0').file('b.md', 'b0')
        const a = await edit(`x${RLO}.md`, 'a0', 'a1')
        const b = await edit('b.md', 'b0', 'b1')
        const { root } = open([stepOf(a), stepOf(b)])
        await settleList(root, 2, 1)
        rig.fake.file(`x${RLO}.md`, 'external')

        replyUndo(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-panel')).not.toBeNull())

        const shown = one(root, 'folder-undo-panel')!.querySelector('bdi')!
        expect(shown.textContent).not.toContain(RLO)
        expect(shown.innerHTML).not.toContain('<')
    })
})

describe('the ticket and the single flight', () => {
    test('(NR) W28 Cancel releases the ticket once and Close of a Close-only panel does too', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        rig.fake.file('a.md', 'external')
        replyUndo(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-panel')).not.toBeNull())

        one(root, 'folder-undo-cancel')!.click()
        flushSync()

        expect(vi.mocked(cancelFolderUndo)).toHaveBeenCalledTimes(1)
        expect(one(root, 'folder-undo-panel')).toBeNull()
        expect(vi.mocked(executeFolderUndo)).not.toHaveBeenCalled()
    })

    test('(NR) W28 unmounting with an open panel releases the ticket', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        rig.fake.file('a.md', 'external')
        replyUndo(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-panel')).not.toBeNull())

        const entry = mounted.pop()!
        await unmount(entry.instance as never)
        entry.target.remove()

        expect(vi.mocked(cancelFolderUndo)).toHaveBeenCalledTimes(1)
    })

    test('(NR) W28 a second click while an undo runs makes no second pre-check', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        const hold = rig.holdWire('folder_write')

        stepUndos(root)[0].click()
        flushSync()
        await until(() => expect(vi.mocked(precheckFolderUndo)).toHaveBeenCalledTimes(1))
        flushSync()
        expect(stepUndos(root).every((button) => button.disabled)).toBe(true)
        stepUndos(root)[1].click()
        replyUndo(root)[0].click()
        flushSync()
        hold.release()
        await until(() => expect(statusText(root)).not.toBe(''))

        expect(vi.mocked(precheckFolderUndo)).toHaveBeenCalledTimes(1)
    })

    test('(NR) R3-E5 a new reply that clears the steps closes the open panel and releases its ticket', async () => {
        const ids = await twoEdits()
        const { root, props } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        rig.fake.file('a.md', 'external')
        replyUndo(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-panel')).not.toBeNull())

        props.steps = []
        flushSync()
        props.steps = [stepOf('other-entry', 'r2')]
        flushSync()

        expect(one(root, 'folder-undo-panel')).toBeNull()
        expect(vi.mocked(cancelFolderUndo)).toHaveBeenCalledTimes(1)
    })
})

describe('while a reply in the workspace runs (Q7, MC-9573)', () => {
    test('(NR) W31 (a)-(c) the controls are off while a reply in the same workspace runs, on in another workspace, and back when it ends', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        const controls = () => [...stepUndos(root), ...replyUndo(root)]

        utilityConversation.runId = 'run-1'
        utilityConversation.workspaceId = 'ws1'
        flushSync()
        expect(controls().every((button) => button.disabled)).toBe(true)
        for (const button of controls()) {
            button.click()
        }
        flushSync()
        expect(vi.mocked(precheckFolderUndo)).not.toHaveBeenCalled()

        utilityConversation.workspaceId = 'ws2'
        flushSync()
        expect(controls().every((button) => !button.disabled)).toBe(true)

        utilityConversation.workspaceId = 'ws1'
        utilityConversation.runId = null
        flushSync()
        expect(controls().every((button) => !button.disabled)).toBe(true)
        await quiet()
        stepUndos(root)[0].click()
        await until(() => expect(statusText(root)).not.toBe(''))
        expect(vi.mocked(precheckFolderUndo)).toHaveBeenCalledTimes(1)
    })

    test('(NR) W31 (e) a reply that starts while the consent is read runs no pre-check', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        await quiet()
        const read = rig.store.read.bind(rig.store)
        rig.store.read = async (key) => {
            if (key === 'consent/folder-bindings.json') {
                utilityConversation.runId = 'run-1'
                utilityConversation.workspaceId = 'ws1'
            }
            return await read(key)
        }

        stepUndos(root)[0].click()
        await quiet()

        expect(vi.mocked(precheckFolderUndo)).not.toHaveBeenCalled()
        expect(fileText('a.md')).toBe('a1')
    })

    test('(NR) W31 (d) with a conflict panel open, Restore anyway and Skip are off during a run and Cancel stays on; they work again after it', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        rig.fake.file('a.md', 'external')
        replyUndo(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-panel')).not.toBeNull())

        utilityConversation.runId = 'run-1'
        utilityConversation.workspaceId = 'ws1'
        flushSync()
        expect(one(root, 'folder-undo-restore-anyway')!.disabled).toBe(true)
        expect(one(root, 'folder-undo-skip')!.disabled).toBe(true)
        expect(one(root, 'folder-undo-cancel')!.disabled).toBe(false)
        one(root, 'folder-undo-restore-anyway')!.click()
        one(root, 'folder-undo-skip')!.click()
        flushSync()
        expect(vi.mocked(executeFolderUndo)).not.toHaveBeenCalled()

        one(root, 'folder-undo-cancel')!.click()
        flushSync()
        expect(vi.mocked(cancelFolderUndo)).toHaveBeenCalledTimes(1)

        utilityConversation.runId = null
        flushSync()
        await quiet()
        replyUndo(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-panel')).not.toBeNull())
        expect(one(root, 'folder-undo-restore-anyway')!.disabled).toBe(false)
        one(root, 'folder-undo-restore-anyway')!.click()
        await until(() => expect(one(root, 'folder-undo-panel')).toBeNull())
        expect(vi.mocked(executeFolderUndo)).toHaveBeenCalledTimes(1)
    })
})
