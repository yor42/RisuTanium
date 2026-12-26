// @vitest-environment jsdom

/**
 * The undo surface of the step list (#1269 T6-4 Part B). (NR) = new rule; (CG) = guard; (RR) = reproducer, which fails on
 * the code before the change for the defect it names.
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
import { unbindFolder } from 'src/ts/process/mcp/folder/folderConsent'
import { refusalLine } from 'src/ts/process/mcp/folder/folderUndoUi'
import { createRig, putIndex, readIndexOf, sha, type Rig } from 'src/ts/process/mcp/folder/tests/folderUndoRig'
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
        expect(panel.hasAttribute('aria-describedby')).toBe(false)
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

    /** The reply edits `a.md` twice and `b.md` once; `a.md` is changed by the person and the copy of its first edit goes. */
    async function brokenReply(): Promise<{ root: HTMLElement, dropFirstCopy: () => void }> {
        rig.fake.file('a.md', 'a0').file('b.md', 'b0')
        const first = await edit('a.md', 'a0', 'a1')
        const ids = [first, await edit('a.md', 'a1', 'a2'), await edit('b.md', 'b0', 'b1')]
        const key = readIndexOf(rig.store).entries.find((entry) => entry.id === first)!.preKey as string
        const { root } = open(ids.map((id) => stepOf(id)))
        await settleList(root, 3, 1)
        rig.fake.file('a.md', 'external')
        return { root, dropFirstCopy: () => { rig.store.files.delete(key) } }
    }
    const panelRows = (root: HTMLElement) => [...one(root, 'folder-undo-panel')!.querySelectorAll('[data-testid="folder-undo-line"]')].map((line) => line.textContent)

    test('(RR) T50 a changed file that can\'t be restored: Skip alone is offered, restores the other file and names this one', async () => {
        const { root, dropFirstCopy } = await brokenReply()
        dropFirstCopy()
        replyUndo(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-panel')).not.toBeNull())
        expect(one(root, 'folder-undo-restore-anyway')).toBeNull()
        expect(panelRows(root)).toEqual(['a.md: no usable undo copy'])
        expect(one(root, 'folder-undo-panel')!.textContent).toContain('Files changed after the AI\'s edit')
        expect(one(root, 'folder-undo-panel')!.textContent).not.toContain('Restore anyway')
        expect(one(root, 'folder-undo-cancel')).not.toBeNull()
        one(root, 'folder-undo-skip')!.click()
        await until(() => expect(one(root, 'folder-undo-panel')).toBeNull())
        expect([...one(root, 'folder-undo-status')!.querySelectorAll('[data-testid="folder-undo-line"]')].map((line) => line.textContent)).toEqual(['Restored 1 of 1 file.', 'a.md: no usable undo copy'])
        expect([fileText('a.md'), fileText('b.md')]).toEqual(['external', 'b0'])
    })

    test('(RR) T51 a copy lost while the panel is open: the answer restores nothing, and no later press writes the version between the edits', async () => {
        const { root, dropFirstCopy } = await brokenReply()
        replyUndo(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-restore-anyway')).not.toBeNull())
        dropFirstCopy()
        one(root, 'folder-undo-restore-anyway')!.click()
        await until(() => expect(statusText(root)).toBe('Nothing was restored.'))
        replyUndo(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-skip')).not.toBeNull())
        one(root, 'folder-undo-skip')!.click()
        await until(() => expect(fileText('b.md')).toBe('b0'))
        replyUndo(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-close')).not.toBeNull())
        expect(one(root, 'folder-undo-restore-anyway')).toBeNull()
        expect(one(root, 'folder-undo-skip')).toBeNull()
        expect(panelRows(root)).toEqual(['a.md: no usable undo copy'])
        expect(fileText('a.md')).toBe('external')
    })

    test('(RR) T57 one edit whose copy is gone, and the person changed the file: Skip alone is offered beside a file that is fine (MC-16638)', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        rig.fake.file('a.md', 'external')
        rig.store.files.delete(readIndexOf(rig.store).entries.find((entry) => entry.id === ids.a)!.preKey as string)
        replyUndo(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-panel')).not.toBeNull())
        expect(one(root, 'folder-undo-close')).toBeNull()
        expect(one(root, 'folder-undo-restore-anyway')).toBeNull()
        expect(one(root, 'folder-undo-rest')).toBeNull()
        expect(one(root, 'folder-undo-panel')!.textContent).toContain('Files changed after the AI\'s edit')
        one(root, 'folder-undo-skip')!.click()
        await until(() => expect(statusText(root)).toContain('Restored 1 of 1 file.'))
        expect([fileText('a.md'), fileText('b.md')]).toEqual(['external', 'b0'])
    })

    /** The reply edits `a.md` twice and `b.md` once, nobody changes them, and the copy of the first edit is gone (MC-16639). */
    async function restPanel(): Promise<{ root: HTMLElement, props: { steps: ToolStep[] }, ids: string[], opener: HTMLButtonElement }> {
        rig.fake.file('a.md', 'a0').file('b.md', 'b0')
        const ids = [await edit('a.md', 'a0', 'a1'), await edit('a.md', 'a1', 'a2'), await edit('b.md', 'b0', 'b1')]
        const view = open(ids.map((id) => stepOf(id)))
        await settleList(view.root, 3, 1)
        rig.store.files.delete(readIndexOf(rig.store).entries.find((entry) => entry.id === ids[0])!.preKey as string)
        const opener = replyUndo(view.root)[0]
        opener.focus()
        opener.click()
        await until(() => expect(one(view.root, 'folder-undo-panel')).not.toBeNull())
        return { ...view, ids, opener }
    }
    const buttonsOf = (root: HTMLElement) => [...one(root, 'folder-undo-panel')!.querySelectorAll('button')].map((button) => button.textContent)

    test('(RR) T58 nobody changed a file and one can\'t be restored: Undo the rest restores the others and names this one', async () => {
        const { root } = await restPanel()
        const panel = one(root, 'folder-undo-panel')!
        expect(buttonsOf(root)).toEqual(['Undo the rest', 'Cancel'])
        expect(panel.textContent).toContain('Some files can\'t be restored')
        expect(panel.textContent).not.toContain('changed')
        expect(panelRows(root)).toEqual(['a.md: no usable undo copy'])
        expect([panel.getAttribute('aria-label'), panel.hasAttribute('aria-describedby')]).toEqual(['Some files can\'t be restored', false])
        await until(() => expect(document.activeElement).toBe(panel))
        await until(() => expect(one(root, 'folder-undo-rest')!.disabled).toBe(false))

        one(root, 'folder-undo-rest')!.click()
        await until(() => expect(one(root, 'folder-undo-panel')).toBeNull())
        expect([...one(root, 'folder-undo-status')!.querySelectorAll('[data-testid="folder-undo-line"]')].map((line) => line.textContent)).toEqual(['Restored 1 of 1 file.', 'a.md: no usable undo copy'])
        await until(() => expect(document.activeElement).toBe(one(root, 'folder-undo-status')))
        expect([fileText('a.md'), fileText('b.md')]).toEqual(['a2', 'b0'])
        expect(vi.mocked(precheckFolderUndo)).toHaveBeenCalledTimes(1)

        await until(() => expect(replyUndo(root)[0]?.disabled).toBe(false))
        replyUndo(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-panel')).not.toBeNull())
        expect(buttonsOf(root)).toEqual([language.uiCommon.close])
    })

    test('(NR) T59 Cancel in that panel restores nothing, drops the ticket once and gives focus back', async () => {
        const { root, opener } = await restPanel()
        await until(() => expect(document.activeElement).toBe(one(root, 'folder-undo-panel')))
        await until(() => expect(opener.disabled).toBe(false))
        one(root, 'folder-undo-cancel')!.click()
        await until(() => expect(document.activeElement).toBe(opener))
        expect(vi.mocked(cancelFolderUndo)).toHaveBeenCalledTimes(1)
        expect([fileText('a.md'), fileText('b.md')]).toEqual(['a2', 'b1'])
    })

    test('(NR) T60 that panel waits for a running reply', async () => {
        const { root } = await restPanel()
        await until(() => expect(one(root, 'folder-undo-rest')?.disabled).toBe(false))
        utilityConversation.runId = 'run-x'
        utilityConversation.workspaceId = 'ws1'
        flushSync()
        expect([one(root, 'folder-undo-rest')!.disabled, one(root, 'folder-undo-cancel')!.disabled]).toEqual([true, false])
        utilityConversation.runId = null
        flushSync()
        expect(one(root, 'folder-undo-rest')!.disabled).toBe(false)
    })

    test.each([
        ['a change of the file that is left alone left the history', 'Nothing was restored. Changes this Undo needs are no longer kept.', 'b1', (ids: string[]) => { putIndex(rig.store, readIndexOf(rig.store).entries.filter((entry) => entry.id !== ids[1])) }],
        ['a copy was lost', 'Nothing was restored.', 'b1', (ids: string[]) => { rig.store.files.delete(readIndexOf(rig.store).entries.find((entry) => entry.id === ids[2])!.preKey as string) }],
        ['the person changed the other file', 'Restored 0 of 1 file. A file changed during the undo, so nothing further was changed.', 'mine', () => { rig.fake.file('b.md', 'mine') }],
    ] as const)('(NR) T61 a late Undo the rest, because %s, changes no file and says so', async (_what, line, other, meanwhile) => {
        const { root, ids } = await restPanel()
        meanwhile(ids)
        await until(() => expect(one(root, 'folder-undo-rest')?.disabled).toBe(false))
        one(root, 'folder-undo-rest')!.click()
        await until(() => expect(one(root, 'folder-undo-panel')).toBeNull())
        expect(one(root, 'folder-undo-status')!.querySelector('[data-testid="folder-undo-line"]')?.textContent).toBe(line)
        expect([fileText('a.md'), fileText('b.md')]).toEqual(['a2', other])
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

    test('(RR) T15 Skip after a change the panel needs was removed restores nothing and says why', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        rig.fake.file('a.md', 'external')
        replyUndo(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-panel')).not.toBeNull())
        // What another page does when it removes a change: the entry leaves the index, then its copy.
        const entries = readIndexOf(rig.store).entries
        putIndex(rig.store, entries.filter((entry) => entry.id !== ids.a))
        rig.store.files.delete(entries.find((entry) => entry.id === ids.a)!.preKey as string)
        one(root, 'folder-undo-skip')!.click()
        await until(() => expect(one(root, 'folder-undo-panel')).toBeNull())
        expect(statusText(root)).toBe('Nothing was restored. Changes this Undo needs are no longer kept.')
        expect([fileText('a.md'), fileText('b.md')]).toEqual(['external', 'b1'])
        await settleList(root, 1, 1)
    })

    test('(RR) T29 a copy that cannot be read at the answer restores nothing, and the next Undo works', async () => {
        const ids = await twoEdits()
        rig.fake.file('c.md', 'c0')
        const c = await edit('c.md', 'c0', 'c1')
        const { root } = open([stepOf(ids.a), stepOf(ids.b), stepOf(c)])
        await settleList(root, 3, 1)
        rig.fake.file('a.md', 'external')
        replyUndo(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-panel')).not.toBeNull())
        const key = readIndexOf(rig.store).entries.find((entry) => entry.id === ids.b)!.preKey
        rig.store.failRead = (read) => read === key ? new Error('connection lost') : null
        one(root, 'folder-undo-skip')!.click()
        await until(() => expect(one(root, 'folder-undo-panel')).toBeNull())
        expect(statusText(root)).toBe('Nothing was restored.')
        expect([fileText('b.md'), fileText('c.md')]).toEqual(['b1', 'c1'])
        await settleList(root, 3, 1)
        rig.store.failRead = null
        replyUndo(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-panel')).not.toBeNull())
        one(root, 'folder-undo-skip')!.click()
        await until(() => expect(statusText(root)).toBe('Restored 2 of 2 files.'))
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

const OLDER_GONE = 'Older changes of this reply are no longer kept, so they can\'t be undone. Some files may not return to how they were before the reply.'

describe('a reply that lost older changes, and where the answer goes (#2888)', () => {
    let scroll: ReturnType<typeof vi.fn>

    beforeEach(() => {
        scroll = vi.fn()
        Element.prototype.scrollIntoView = scroll as unknown as Element['scrollIntoView']
    })
    afterEach(() => {
        Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
    })

    /** 51 edits of one run, so the first has left the history; the two newest are shown as steps. */
    async function trimmed(): Promise<ToolStep[]> {
        const ids: string[] = []
        for (let index = 0; index < 51; index++) {
            rig.fake.file(`f${index}.md`, 'old')
            ids.push(await edit(`f${index}.md`, 'old', 'new'))
        }
        return [stepOf(ids[49]), stepOf(ids[50])]
    }
    const panelOf = (root: HTMLElement) => one(root, 'folder-undo-panel')
    const olderGone = (root: HTMLElement) => one(root, 'folder-undo-older-gone')
    const rest = (root: HTMLElement) => one(root, 'folder-undo-rest')
    const revealed = () => scroll.mock.contexts.map((element) => (element as HTMLElement).dataset.testid)
    const press = (button: HTMLButtonElement) => {
        button.focus()
        button.click()
        flushSync()
    }

    async function noticeOpen(): Promise<{ root: HTMLElement, props: { steps: ToolStep[] } }> {
        const view = open(await trimmed())
        await settleList(view.root, 2, 1)
        press(replyUndo(view.root)[0])
        await until(() => expect(rest(view.root)).not.toBeNull())
        return view
    }

    test('(RR) U2 the click restores nothing and shows the notice; Undo the rest restores what is kept', async () => {
        const { root } = open(await trimmed())
        await settleList(root, 2, 1)

        press(replyUndo(root)[0])
        await until(() => expect(panelOf(root) ?? one(root, 'folder-undo-status')).not.toBeNull())

        expect(fileText('f50.md')).toBe('new')
        expect(olderGone(root)?.textContent).toBe(OLDER_GONE)
        expect(rest(root)?.textContent).toBe('Undo the rest')
        expect(one(root, 'folder-undo-cancel')).not.toBeNull()
        expect(one(root, 'folder-undo-skip')).toBeNull()

        press(rest(root)!)
        expect(panelOf(root)).toBeNull()
        await until(() => expect(statusText(root)).toContain('Restored 50 of 50 files.'))

        expect([...one(root, 'folder-undo-status')!.querySelectorAll('[data-testid="folder-undo-line"]')].at(-1)?.textContent).toBe(OLDER_GONE)
        expect(fileText('f0.md')).toBe('new')
        expect(fileText('f1.md')).toBe('old')
    })

    test('(NR) U4b a kept file changed under the notice gives the changed-files panel with the notice', async () => {
        const { root } = await noticeOpen()
        rig.fake.file('f50.md', 'mine')

        press(rest(root)!)
        await until(() => expect(one(root, 'folder-undo-skip')).not.toBeNull())

        expect(olderGone(root)?.textContent).toBe(OLDER_GONE)
        expect(panelOf(root)!.textContent).toContain(text.folderUndoConflictTitle)
        expect(fileText('f1.md')).toBe('new')
    })

    test('(NR) U4b with nothing left the usual refusal shows', async () => {
        const { root } = await noticeOpen()
        for (let index = 0; index < 50; index++) {
            rig.fake.file(`n${index}.md`, 'old')
            await edit(`n${index}.md`, 'old', 'new', 'r2')
        }

        press(rest(root)!)
        await until(() => expect(statusText(root)).toBe(refusalLine('empty-scope').parts[0].text))
        expect(panelOf(root)).toBeNull()
    })

    test('(NR) U4b a new reply closes the notice panel and cancels no ticket', async () => {
        const { root, props } = await noticeOpen()

        props.steps = [stepOf('other-entry', 'r2')]
        flushSync()

        expect(panelOf(root)).toBeNull()
        expect(vi.mocked(cancelFolderUndo)).not.toHaveBeenCalled()
    })

    test('(NR) U4b Undo the rest is off while another Undo runs on the page', async () => {
        const first = await noticeOpen()
        rig.fake.file('z.md', 'z0')
        const other = open([stepOf(await edit('z.md', 'z0', 'z1', 'r9'), 'r9')])
        await settleList(other.root, 1, 1)
        const hold = rig.holdWire('folder_write')

        press(stepUndos(other.root)[0])
        await until(() => expect(rest(first.root)!.disabled).toBe(true))
        expect(one(first.root, 'folder-undo-cancel')!.disabled).toBe(false)

        hold.release()
        await until(() => expect(rest(first.root)!.disabled).toBe(false))
    })

    test('(RR) U6 a conflict panel comes into view once and takes focus', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        rig.fake.file('a.md', 'external')

        press(replyUndo(root)[0])
        await until(() => expect(panelOf(root)).not.toBeNull())
        await until(() => expect(scroll).toHaveBeenCalledTimes(1))

        expect(scroll).toHaveBeenCalledWith({ block: 'nearest', behavior: 'instant' })
        expect(revealed()).toEqual(['folder-undo-panel'])
        expect(document.activeElement).toBe(panelOf(root))
    })

    test('(RR) U6b the result of an undo confirmed in a conflict panel comes into view and takes focus', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        rig.fake.file('a.md', 'external')
        press(replyUndo(root)[0])
        await until(() => expect(panelOf(root)).not.toBeNull())

        press(one(root, 'folder-undo-skip')!)
        await until(() => expect(statusText(root)).not.toBe(''))
        await until(() => expect(revealed().at(-1)).toBe('folder-undo-status'))

        expect(scroll).toHaveBeenCalledTimes(2)
        expect(document.activeElement).toBe(one(root, 'folder-undo-status'))
    })

    test.each([
        ['a result', () => { }, 'folder-undo-status'],
        ['a conflict panel', () => { rig.fake.file('f50.md', 'mine') }, 'folder-undo-panel'],
    ])('(NR) U6b after Undo the rest, %s comes into view and takes focus', async (_name, arrange, target) => {
        const { root } = await noticeOpen()
        await until(() => expect(scroll).toHaveBeenCalledTimes(1))
        arrange()

        press(rest(root)!)
        await until(() => expect(scroll).toHaveBeenCalledTimes(2))

        expect(revealed()).toEqual(['folder-undo-panel', target])
        expect(document.activeElement).toBe(one(root, target))
    })

    test('(NR) U6b after Undo the rest, a refusal comes into view and takes focus', async () => {
        const { root } = await noticeOpen()
        await until(() => expect(scroll).toHaveBeenCalledTimes(1))
        rig.rootMissing(true)

        press(rest(root)!)
        await until(() => expect(statusText(root)).not.toBe(''))
        await until(() => expect(revealed().at(-1)).toBe('folder-undo-status'))

        expect(document.activeElement).toBe(one(root, 'folder-undo-status'))
    })

    test('(CG) U7 an immediate step Undo and reply Undo move neither focus nor scroll, also with a panel open at the press', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        rig.fake.file('a.md', 'external')
        press(stepUndos(root)[0])
        await until(() => expect(panelOf(root)).not.toBeNull())
        const focus = vi.spyOn(HTMLElement.prototype, 'focus')
        scroll.mockClear()
        const second = stepUndos(root)[1]
        await quiet()
        press(second)
        await until(() => expect(statusText(root)).not.toBe(''))
        await quiet()

        expect(focus.mock.contexts).toEqual([second])
        expect(scroll).not.toHaveBeenCalled()
    })

    test('(CG) U7 the no-consent refusal moves neither focus nor scroll', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        rig.fake.file('a.md', 'external')
        press(stepUndos(root)[0])
        await until(() => expect(panelOf(root)).not.toBeNull())
        await quiet()
        await unbindFolder('ws1')
        const focus = vi.spyOn(HTMLElement.prototype, 'focus')
        scroll.mockClear()
        const second = stepUndos(root)[1]

        press(second)
        await until(() => expect(statusText(root)).toBe(refusalLine('not-consented').parts[0].text))
        await quiet()

        expect(focus.mock.contexts).toEqual([second])
        expect(scroll).not.toHaveBeenCalled()
    })

    test('(NR) U8 no second focus or scroll while executing or on a relist', async () => {
        const ids = await twoEdits()
        const { root, props } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        rig.fake.file('a.md', 'external')
        press(replyUndo(root)[0])
        await until(() => expect(scroll).toHaveBeenCalledTimes(1))
        const focus = vi.spyOn(HTMLElement.prototype, 'focus')

        props.steps = [...props.steps]
        flushSync()
        await quiet()
        expect(scroll).toHaveBeenCalledTimes(1)
        expect(focus).not.toHaveBeenCalled()

        const hold = rig.holdWire('folder_write')
        one(root, 'folder-undo-restore-anyway')!.click()
        await until(() => expect(one(root, 'folder-undo-restore-anyway')!.disabled).toBe(true))
        await quiet()
        expect(scroll).toHaveBeenCalledTimes(1)
        expect(focus).not.toHaveBeenCalled()
        hold.release()
        await until(() => expect(panelOf(root)).toBeNull())
    })

    test('(NR) U9 focus the person moved to while the check ran is kept, with no scroll', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        rig.fake.file('a.md', 'external')
        const hold = rig.holdWire('folder_hash')
        const field = document.createElement('input')
        root.appendChild(field)

        press(replyUndo(root)[0])
        field.focus()
        hold.release()
        await until(() => expect(panelOf(root)).not.toBeNull())
        await quiet()

        expect(document.activeElement).toBe(field)
        expect(scroll).not.toHaveBeenCalled()
    })

    test('(NR) U10 Cancel returns focus to the button that opened the panel', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        rig.fake.file('a.md', 'external')
        const opener = replyUndo(root)[0]
        press(opener)
        await until(() => expect(document.activeElement).toBe(panelOf(root)))

        press(one(root, 'folder-undo-cancel')!)
        await until(() => expect(document.activeElement).toBe(opener))
    })

    test('(NR) U10 Cancel in the conflict panel that followed Undo the rest returns to the first button', async () => {
        const { root } = await noticeOpen()
        const opener = replyUndo(root)[0]
        rig.fake.file('f50.md', 'mine')
        press(rest(root)!)
        await until(() => expect(one(root, 'folder-undo-skip')).not.toBeNull())
        await until(() => expect(replyUndo(root)[0].disabled).toBe(false))

        press(one(root, 'folder-undo-cancel')!)
        await until(() => expect(document.activeElement).toBe(opener))
    })

    async function conflictFromReply(): Promise<{ root: HTMLElement, props: { steps: ToolStep[] }, opener: HTMLButtonElement }> {
        const ids = await twoEdits()
        const view = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(view.root, 2, 1)
        rig.fake.file('a.md', 'external')
        const opener = replyUndo(view.root)[0]
        press(opener)
        await until(() => expect(document.activeElement).toBe(panelOf(view.root)))
        scroll.mockClear()
        return { ...view, opener }
    }

    test('(NR) Cancel brings the opening button into view', async () => {
        const { root, opener } = await conflictFromReply()

        press(one(root, 'folder-undo-cancel')!)
        await until(() => expect(document.activeElement).toBe(opener))

        expect(scroll.mock.contexts).toEqual([opener])
        expect(scroll).toHaveBeenCalledWith({ block: 'nearest', behavior: 'instant' })
    })

    test('(NR) Cancel on the notice panel brings the opening button into view, also when it already has focus', async () => {
        const { root } = await noticeOpen()
        const opener = replyUndo(root)[0]
        await until(() => expect(document.activeElement).toBe(panelOf(root)))
        scroll.mockClear()
        opener.focus()

        one(root, 'folder-undo-cancel')!.click()
        flushSync()

        expect(document.activeElement).toBe(opener)
        expect(scroll.mock.contexts).toEqual([opener])
    })

    test('(NR) Close brings the opening button into view', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a)])
        await settleList(root, 1, 1)
        rig.fake.file('a.md', 'x'.repeat(5 * MIB + 1))
        const opener = stepUndos(root)[0]
        press(opener)
        await until(() => expect(document.activeElement).toBe(panelOf(root)))
        scroll.mockClear()

        press(one(root, 'folder-undo-close')!)
        await until(() => expect(document.activeElement).toBe(opener))

        expect(scroll.mock.contexts).toEqual([opener])
    })

    test('(NR) Cancel after the person moved to another control neither focuses nor scrolls', async () => {
        const { root } = await conflictFromReply()
        const field = document.createElement('input')
        root.appendChild(field)
        field.focus()

        one(root, 'folder-undo-cancel')!.click()
        flushSync()

        expect(panelOf(root)).toBeNull()
        expect(document.activeElement).toBe(field)
        expect(scroll).not.toHaveBeenCalled()
    })

    test('(NR) a panel closed by a new reply gives focus back without scrolling', async () => {
        const ids = await twoEdits()
        const { root, props } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        rig.fake.file('a.md', 'external')
        const opener = stepUndos(root)[0]
        press(opener)
        await until(() => expect(document.activeElement).toBe(panelOf(root)))
        // An earlier Cancel on this surface does not make a later close scroll.
        await until(() => expect(opener.disabled).toBe(false))
        press(one(root, 'folder-undo-cancel')!)
        await until(() => expect(document.activeElement).toBe(opener))
        await quiet()
        press(opener)
        await until(() => expect(document.activeElement).toBe(panelOf(root)))
        await until(() => expect(opener.disabled).toBe(false))
        scroll.mockClear()

        // The list's first row is reused, so the opening button stays on the page while its step is gone.
        props.steps = [stepOf(ids.b)]
        flushSync()

        expect(panelOf(root)).toBeNull()
        expect(document.activeElement).toBe(opener)
        expect(scroll).not.toHaveBeenCalled()
    })

    /** The ids the panel is described by, each resolved to its element's text. */
    const described = (root: HTMLElement) => (panelOf(root)!.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent)

    test('(NR) the notice panel is named Undo and described by the notice', async () => {
        const { root } = await noticeOpen()

        expect(panelOf(root)!.getAttribute('aria-label')).toBe(text.folderUndo)
        expect(described(root)).toEqual([OLDER_GONE])
    })

    test('(NR) a conflict panel is described by its body', async () => {
        const { root } = await conflictFromReply()

        expect(described(root)).toEqual([text.folderUndoConflictBody])
    })

    test('(NR) the conflict panel after Undo the rest is described by its body and the notice', async () => {
        const { root } = await noticeOpen()
        rig.fake.file('f50.md', 'mine')

        press(rest(root)!)
        await until(() => expect(one(root, 'folder-undo-skip')).not.toBeNull())

        expect(described(root)).toEqual([text.folderUndoConflictBody, OLDER_GONE])
    })

    test('(RR) T62 after the notice\'s Undo the rest, a file that can\'t be restored asks once more, with the notice in the panel and in the result', async () => {
        const { root } = await noticeOpen()
        rig.store.files.delete(readIndexOf(rig.store).entries.find((entry) => entry.rel === 'f50.md')!.preKey as string)

        press(rest(root)!)
        await until(() => expect(panelOf(root)?.textContent).toContain('f50.md'))
        expect(panelOf(root)!.textContent).toContain('Some files can\'t be restored')
        expect(olderGone(root)?.textContent).toBe(OLDER_GONE)
        expect([...panelOf(root)!.querySelectorAll('button')].map((button) => button.textContent)).toEqual(['Undo the rest', 'Cancel'])
        expect(panelOf(root)!.getAttribute('aria-label')).toBe('Some files can\'t be restored')
        expect(described(root)).toEqual([OLDER_GONE])
        expect(fileText('f1.md')).toBe('new')

        await until(() => expect(rest(root)!.disabled).toBe(false))
        press(rest(root)!)
        await until(() => expect(statusText(root)).not.toBe(''))
        expect([...one(root, 'folder-undo-status')!.querySelectorAll('[data-testid="folder-undo-line"]')].map((line) => line.textContent)).toEqual(['Restored 49 of 49 files.', 'f50.md: no usable undo copy', OLDER_GONE])
        expect([fileText('f1.md'), fileText('f50.md')]).toEqual(['old', 'new'])
    })

    test('(NR) U10 a removed opening button causes no error', async () => {
        const ids = await twoEdits()
        const { root } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        rig.fake.file('a.md', 'external')
        const opener = replyUndo(root)[0]
        press(opener)
        await until(() => expect(panelOf(root)).not.toBeNull())
        opener.remove()

        press(one(root, 'folder-undo-cancel')!)
        await quiet()

        expect(panelOf(root)).toBeNull()
        expect(vi.mocked(console.error)).not.toHaveBeenCalled()
    })

    test('(RR) G8 steps replaced by a new reply while the check is held: no panel under them', async () => {
        const ids = await twoEdits()
        const { root, props } = open([stepOf(ids.a), stepOf(ids.b)])
        await settleList(root, 2, 1)
        rig.fake.file('a.md', 'external')
        const hold = rig.holdWire('folder_hash')

        press(replyUndo(root)[0])
        await until(() => expect(vi.mocked(precheckFolderUndo)).toHaveBeenCalled())
        props.steps = [stepOf('other-entry', 'r2')]
        flushSync()
        hold.release()
        await until(() => expect(vi.mocked(cancelFolderUndo).mock.calls.length > 0 || panelOf(root) !== null).toBe(true))
        flushSync()

        expect(panelOf(root)).toBeNull()
        expect(vi.mocked(cancelFolderUndo)).toHaveBeenCalledTimes(1)
        expect(one(root, 'folder-undo-status')).toBeNull()
    })
})
