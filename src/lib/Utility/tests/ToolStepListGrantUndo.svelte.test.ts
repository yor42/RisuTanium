// @vitest-environment jsdom

/**
 * The grant undo surface of the step list (#2674, stage G). (NR) = new rule; (CG) = guard; (RR) = reproducer, which fails
 * on the code before the change for the defect it names.
 *
 * REAL: the component, the run store, the undo engine and journal, the grant client, the folder consent and the write fakes at
 * the invoke wire; the Utility conversation module is the real one, which registers the subject run probe the controls read.
 * MOCKED: `DBState`, the dialogs, the toast, the model request. Two granted folders are two write fakes behind two handle pairs;
 * the engine entry points are spies that call through.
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
        precheckGrantFolderUndo: vi.fn(real.precheckGrantFolderUndo),
        grantReplyUndoAvailable: vi.fn(real.grantReplyUndoAvailable),
    }
})

import { language } from 'src/lang'
import { DBState } from 'src/ts/stores.svelte'
import { refreshFolderGrants } from 'src/ts/manager/assistantFolders.svelte'
import { FOLDER_WRITE_ARGS_HEADER } from 'src/ts/process/mcp/folder/folderBackend'
import { unbindFolder } from 'src/ts/process/mcp/folder/folderConsent'
import { folderGrantRunEnded, folderGrantRunStarted, type GrantSubject } from 'src/ts/process/mcp/folder/folderGrants'
import { folderGrantWrite, folderRootKey, grantReplyUndoAvailable, journaledWrite, precheckFolderUndo, precheckGrantFolderUndo } from 'src/ts/process/mcp/folder/folderUndo'
import { createRig, readIndexOf, sha, type Rig } from 'src/ts/process/mcp/folder/tests/folderUndoRig'
import { FolderWriteFake } from 'src/ts/process/mcp/folder/tests/folderWriteFake'
import { defaultFolderReply } from 'src/ts/process/mcp/folder/tests/folderWire'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { utilityConversation } from 'src/ts/process/utility/utilityConversation.svelte'
import type { ToolStep } from 'src/ts/process/request/toolLoop'
import ToolStepList from '../ToolStepList.svelte'

const text = language.utility.workspaces
const enc = (value: string) => new Uint8Array(new TextEncoder().encode(value))
const ALL = ['discover', 'read', 'create', 'modify', 'move', 'delete'] as const
const SUB: GrantSubject = { kind: 'assistant', id: 'a1' }
const GRANT_1 = '1'.repeat(32)
const GRANT_2 = '2'.repeat(32)
const WRITE_1 = 'a'.repeat(32)
const UNDO_1 = 'b'.repeat(32)
const WRITE_2 = 'c'.repeat(32)
const UNDO_2 = 'd'.repeat(32)
const CANON_2 = 'C:\\work\\second'
const mounted: Array<{ instance: object, target: HTMLElement }> = []

let rig: Rig
let second: FolderWriteFake
let key1: string
let key2: string
let grantViews: unknown[]
let opened: number
const starts: GrantSubject[] = []
/** Every folder command sent after setup's writes, in order (the rig's own log sits below the router and misses run commands). */
const wireCalls: string[] = []

beforeAll(async () => {
    await import('src/ts/process/utility/utilityConversation.svelte')
}, 60000)

const view = (id: string, canon: string, over: Record<string, unknown> = {}) => ({
    id, subject: SUB, label: 'l', canon, rights: ['read'], duration: 'session', state: 'ok', at: 1, name: null, auto: null, always: { changes: false, delete: null }, ...over,
})
const liveGrants = () => [view(GRANT_1, rig.canon), view(GRANT_2, CANON_2)]

beforeEach(async () => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    setPageStorageMode({ kind: 'store2' })
    Object.assign(DBState.db, { utilityAssistants: [{ v: 1, id: 'a1', presetId: 'p1' }] })
    rig = createRig(h)
    await rig.bind()
    rig.fake.grant(WRITE_1, { rights: [...ALL] }).grant(UNDO_1, { rights: [...ALL] })
    second = new FolderWriteFake(CANON_2)
    second.grant(WRITE_2, { rights: [...ALL] }).grant(UNDO_2, { rights: [...ALL] })
    key1 = await folderRootKey(rig.canon)
    key2 = await folderRootKey(CANON_2)
    opened = 0
    grantViews = liveGrants()
    const prior = rig.fw.reply
    wireCalls.length = 0
    rig.fw.reply = (cmd, args, options) => {
        wireCalls.push(cmd)
        const headers = (options as { headers?: Record<string, string> } | undefined)?.headers
        const fields = cmd === 'folder_write' && headers?.[FOLDER_WRITE_ARGS_HEADER] !== undefined
            ? JSON.parse(decodeURIComponent(headers[FOLDER_WRITE_ARGS_HEADER])) as Record<string, unknown>
            : (args ?? {}) as Record<string, unknown>
        if (fields.handle === WRITE_2 || fields.handle === UNDO_2) {
            return second.reply(cmd, args, options)
        }
        switch (cmd) {
            case 'folder_grants_list': return { grants: grantViews, store: 'loaded' }
            case 'folder_run_open': {
                opened += 1
                const grant = (args as { grants: string[] }).grants[0]
                return { run: `run${opened}`, handles: [{ grant, handle: grant === GRANT_1 ? UNDO_1 : UNDO_2, rights: [...ALL] }], refused: [] }
            }
            case 'folder_run_close':
            case 'folder_page_reset': return defaultFolderReply(cmd)
            default: return prior(cmd, args, options)
        }
    }
    vi.mocked(precheckFolderUndo).mockClear()
    vi.mocked(precheckGrantFolderUndo).mockClear()
    vi.mocked(grantReplyUndoAvailable).mockClear()
    utilityConversation.runId = null
    utilityConversation.workspaceId = null
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => { })
        target.remove()
    }
    for (const sub of starts.splice(0)) {
        folderGrantRunEnded(sub)
    }
    utilityConversation.runId = null
    utilityConversation.workspaceId = null
    rig.dispose()
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

const holds = () => true
const signal = () => new AbortController().signal

async function grantEdit(which: 1 | 2, rel: string, from: string, to: string, run = 'r1'): Promise<string> {
    const result = await folderGrantWrite({
        handle: which === 1 ? WRITE_1 : WRITE_2, rootKey: which === 1 ? key1 : key2, sub: SUB, conv: 'hybrid:c1', run, undo: 'keep', signal: signal(), holds,
        op: { op: 'replace', rel, bytes: enc(to), preHash: sha(from), preImage: enc(from) },
    })
    if (!result.ok || result.entryId === null) {
        throw new Error(`setup grant edit failed: ${JSON.stringify(result)}`)
    }
    return result.entryId
}

async function workspaceEdit(rel: string, from: string, to: string, run: string): Promise<string> {
    const result = await journaledWrite({ ws: 'ws1', conv: 'c1', run, canon: rig.canon, undo: 'keep', signal: signal(), op: { op: 'replace', rel, bytes: enc(to), preHash: sha(from), preImage: enc(from) } })
    if (!result.ok || result.entryId === null) {
        throw new Error(`setup edit failed: ${JSON.stringify(result)}`)
    }
    return result.entryId
}

function grantStep(id: string, which: 1 | 2, run = 'r1'): ToolStep {
    return {
        name: 'folder_edit', summary: '', redacted: '', outcome: 'ran',
        undo: { kind: 'grant', id, sub: SUB, rootKey: which === 1 ? key1 : key2, run, alias: which === 1 ? 'Notes' : 'Docs' },
    }
}

const workspaceStep = (id: string, run: string): ToolStep => ({ name: 'folder_edit', summary: '', redacted: '', outcome: 'ran', undo: { id, ws: 'ws1', run } })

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
const replyUndos = (root: HTMLElement) => all(root, 'tool-step-undo-reply')
const statusText = (root: HTMLElement) => one(root, 'folder-undo-status')?.textContent?.trim() ?? ''
const fileText = (rel: string) => rig.fake.dump().files[rel]?.text
const secondText = (rel: string) => second.dump().files[rel]?.text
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
        expect(replyUndos(root)).toHaveLength(replyButtons)
    })
}

function startRun(): void {
    folderGrantRunStarted(SUB)
    starts.push(SUB)
}

function endRun(): void {
    folderGrantRunEnded(SUB)
    starts.pop()
}

describe('a grant step is offered Undo and runs through the grant controller', () => {
    test('(NR) grant_undo_runs_via_controller: the step Undo restores the file through the undo run and the reply Undo is plain for one folder', async () => {
        rig.fake.file('a.md', 'a0')
        const id = await grantEdit(1, 'a.md', 'a0', 'a1')
        const { root } = open([grantStep(id, 1)])
        await settleList(root, 1, 1)
        expect(replyUndos(root)[0].textContent?.trim()).toBe(text.folderUndoThisReply)

        stepUndos(root)[0].click()
        await until(() => expect(statusText(root)).toBe('Restored 1 of 1 file.'))

        expect(fileText('a.md')).toBe('a0')
        expect(vi.mocked(precheckGrantFolderUndo)).toHaveBeenCalledTimes(1)
        expect(vi.mocked(precheckFolderUndo)).not.toHaveBeenCalled()
        expect(wireCalls).toContain('folder_run_open')
        await settleList(root, 0, 0)
    })

    test('(NR) grant_undo_runs_via_controller: the reply Undo restores every step of the reply in that folder', async () => {
        rig.fake.file('a.md', 'a0').file('b.md', 'b0')
        const a = await grantEdit(1, 'a.md', 'a0', 'a1')
        const b = await grantEdit(1, 'b.md', 'b0', 'b1')
        const { root } = open([grantStep(a, 1), grantStep(b, 1)])
        await settleList(root, 2, 1)

        replyUndos(root)[0].click()
        await until(() => expect(statusText(root)).toBe('Restored 2 of 2 files.'))

        expect(fileText('a.md')).toBe('a0')
        expect(fileText('b.md')).toBe('b0')
    })

    test('(NR) mixed_list_routes_by_kind: a workspace step and a grant step each reach their own engine', async () => {
        rig.fake.file('a.md', 'a0').file('w.md', 'w0')
        const g = await grantEdit(1, 'a.md', 'a0', 'a1', 'rg')
        const w = await workspaceEdit('w.md', 'w0', 'w1', 'rw')
        const { root } = open([grantStep(g, 1, 'rg'), workspaceStep(w, 'rw')])
        await settleList(root, 2, 2)

        stepUndos(root)[0].click()
        await until(() => expect(statusText(root)).toBe('Restored 1 of 1 file.'))
        expect(fileText('a.md')).toBe('a0')
        expect(fileText('w.md')).toBe('w1')
        expect(vi.mocked(precheckGrantFolderUndo)).toHaveBeenCalledTimes(1)
        expect(vi.mocked(precheckFolderUndo)).not.toHaveBeenCalled()

        await quiet()
        stepUndos(root)[0].click()
        await until(() => expect(fileText('w.md')).toBe('w0'))
        expect(vi.mocked(precheckFolderUndo)).toHaveBeenCalledTimes(1)
        expect(vi.mocked(precheckGrantFolderUndo)).toHaveBeenCalledTimes(1)
    })
})

describe('the reply listing asks once per reply and folder', () => {
    test('(NR) reply_availability_asked_once_per_key: many steps of one reply and folder make one native list call per relist', async () => {
        const steps = ['s1', 's2', 's3', 's4', 's5'].map((id) => grantStep(id, 1))
        open(steps)
        await quiet()

        const calls = vi.mocked(grantReplyUndoAvailable).mock.calls
        expect(calls.length).toBeGreaterThan(0)
        expect(calls.length).toBeLessThan(steps.length)
    })
})

describe('a reply that changed several granted folders (MC-15250)', () => {
    async function twoFolders(): Promise<{ root: HTMLElement }> {
        rig.fake.file('a.md', 'a0')
        second.file('c.md', 'c0')
        const a = await grantEdit(1, 'a.md', 'a0', 'a1')
        const c = await grantEdit(2, 'c.md', 'c0', 'c1')
        const opened = open([grantStep(a, 1), grantStep(c, 2)])
        await settleList(opened.root, 2, 2)
        return { root: opened.root }
    }

    test('(NR) two_folder_reply_one_named_button_per_folder', async () => {
        const { root } = await twoFolders()

        expect(replyUndos(root).map((button) => button.textContent?.trim())).toEqual(['Undo this reply in Notes', 'Undo this reply in Docs'])
    })

    test('(NR) named_button_undoes_only_its_folder', async () => {
        const { root } = await twoFolders()
        const docs = replyUndos(root).find((button) => button.textContent?.includes('Docs'))!

        docs.click()
        await until(() => expect(statusText(root)).toBe('Restored 1 of 1 file.'))

        expect(secondText('c.md')).toBe('c0')
        expect(fileText('a.md')).toBe('a1')
        expect(vi.mocked(precheckGrantFolderUndo)).toHaveBeenCalledTimes(1)
        expect(vi.mocked(precheckGrantFolderUndo).mock.calls[0][0].rootKey).toBe(key2)
    })

    test('(NR) one_folder_reply_plain_label: the folder name is not shown when the reply changed one folder', async () => {
        rig.fake.file('a.md', 'a0').file('b.md', 'b0')
        const a = await grantEdit(1, 'a.md', 'a0', 'a1')
        const b = await grantEdit(1, 'b.md', 'b0', 'b1')
        const { root } = open([grantStep(a, 1), grantStep(b, 1)])
        await settleList(root, 2, 1)

        expect(replyUndos(root)[0].textContent?.trim()).toBe(text.folderUndoThisReply)
    })
})

describe('Undo waits while the subject runs (MC-13512)', () => {
    test('(NR) waits_while_any_run_of_subject_live and rendered_undo_reenables_after_second_close', async () => {
        rig.fake.file('a.md', 'a0')
        const id = await grantEdit(1, 'a.md', 'a0', 'a1')
        const { root } = open([grantStep(id, 1)])
        await settleList(root, 1, 1)
        const controls = () => [...stepUndos(root), ...replyUndos(root)]
        expect(controls().every((button) => !button.disabled)).toBe(true)

        startRun()
        startRun()
        flushSync()
        expect(controls().every((button) => button.disabled)).toBe(true)

        endRun()
        flushSync()
        expect(controls().every((button) => button.disabled)).toBe(true)
        for (const button of controls()) {
            button.click()
        }
        flushSync()
        await quiet()
        expect(vi.mocked(precheckGrantFolderUndo)).not.toHaveBeenCalled()
        expect(wireCalls).not.toContain('folder_run_open')

        endRun()
        flushSync()
        expect(controls().every((button) => !button.disabled)).toBe(true)
    })
})

describe('Undo needs a live grant of the subject at the folder (MC-12541)', () => {
    test('(NR) revoke_relists_step_list: the buttons go once the grant is revoked and the list refreshed', async () => {
        rig.fake.file('a.md', 'a0')
        const id = await grantEdit(1, 'a.md', 'a0', 'a1')
        const { root } = open([grantStep(id, 1)])
        await settleList(root, 1, 1)

        grantViews = []
        await refreshFolderGrants()

        await settleList(root, 0, 0)
    })

    test('(NR) stale_click_shows_grant_line: a click that outlives the grant shows the grant sentence and opens no run', async () => {
        rig.fake.file('a.md', 'a0')
        const id = await grantEdit(1, 'a.md', 'a0', 'a1')
        const { root } = open([grantStep(id, 1)])
        await settleList(root, 1, 1)
        const stale = stepUndos(root)[0]
        grantViews = []

        stale.click()
        await until(() => expect(statusText(root)).not.toBe(''))

        expect(statusText(root)).not.toBe(text.folderNotBound)
        expect(statusText(root)).toBe(text.folderUndoNoGrant)
        expect(wireCalls).not.toContain('folder_run_open')
        expect(fileText('a.md')).toBe('a1')
    })

    test('(CG) workspace_lost_consent_keeps_workspace_line: a workspace step whose folder was unlinked still says so', async () => {
        rig.fake.file('w.md', 'w0')
        const w = await workspaceEdit('w.md', 'w0', 'w1', 'rw')
        const { root } = open([workspaceStep(w, 'rw')])
        await settleList(root, 1, 1)
        await unbindFolder('ws1')

        stepUndos(root)[0].click()
        await until(() => expect(statusText(root)).not.toBe(''))

        expect(statusText(root)).toBe(text.folderNotBound)
    })
})

describe('a grant reply that lost older changes (#2888)', () => {
    test('(RR) U3 the click restores nothing; Undo the rest restores what is kept; each pre-check has its own undo run', async () => {
        const ids: string[] = []
        for (let index = 0; index < 51; index++) {
            rig.fake.file(`f${index}.md`, 'old')
            ids.push(await grantEdit(1, `f${index}.md`, 'old', 'new'))
        }
        const { root } = open([grantStep(ids[49], 1), grantStep(ids[50], 1)])
        await settleList(root, 2, 1)
        const commands = (name: string) => wireCalls.filter((cmd) => cmd === name).length

        replyUndos(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-panel') ?? one(root, 'folder-undo-status')).not.toBeNull())
        expect(fileText('f50.md')).toBe('new')
        expect(one(root, 'folder-undo-rest')).not.toBeNull()
        expect(one(root, 'folder-undo-older-gone')?.textContent).toBe('Older changes of this reply are no longer kept, so they can\'t be undone. Some files may not return to how they were before the reply.')
        await until(() => expect(commands('folder_run_close')).toBe(1))
        expect(commands('folder_run_open')).toBe(1)

        await quiet()
        one(root, 'folder-undo-rest')!.click()
        await until(() => expect(statusText(root)).toContain('Restored 50 of 50 files.'))
        expect(statusText(root)).toContain('Older changes of this reply are no longer kept')
        expect(fileText('f1.md')).toBe('old')
        await until(() => expect(commands('folder_run_close')).toBe(2))
        expect(commands('folder_run_open')).toBe(2)
    })
})

describe('a grant reply with a file that can\'t be restored (MC-16639)', () => {
    test('(RR) T63 Undo the rest restores the other file through an undo run of its own', async () => {
        rig.fake.file('a.md', 'a0').file('b.md', 'b0')
        const ids = [await grantEdit(1, 'a.md', 'a0', 'a1'), await grantEdit(1, 'b.md', 'b0', 'b1')]
        const { root } = open(ids.map((id) => grantStep(id, 1)))
        await settleList(root, 2, 1)
        rig.store.files.delete(readIndexOf(rig.store).entries.find((entry) => entry.id === ids[0])!.preKey as string)
        replyUndos(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-panel')).not.toBeNull())
        await until(() => expect(one(root, 'folder-undo-rest')?.disabled).toBe(false))
        expect(one(root, 'folder-undo-panel')!.textContent).toContain('Some files can\'t be restored')
        one(root, 'folder-undo-rest')!.click()
        await until(() => expect(one(root, 'folder-undo-status')).not.toBeNull())
        expect(statusText(root)).toContain('Restored 1 of 1 file.')
        expect([fileText('a.md'), fileText('b.md')]).toEqual(['a1', 'b0'])
        await until(() => expect(wireCalls.filter((cmd) => cmd === 'folder_run_close')).toHaveLength(2))
        expect(wireCalls.filter((cmd) => cmd === 'folder_run_open')).toHaveLength(2)
    })
})

describe('a grant result while focus is still in the closing panel (#2888)', () => {
    let scroll: ReturnType<typeof vi.fn>

    beforeEach(() => {
        scroll = vi.fn()
        Element.prototype.scrollIntoView = scroll as unknown as Element['scrollIntoView']
    })
    afterEach(() => {
        Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
    })

    test.each(['folder-undo-cancel', 'folder-undo-panel'])('(NR) with focus on %s the result gets focus, is scrolled to and keeps it', async (holder) => {
        rig.fake.file('a.md', 'a0')
        const id = await grantEdit(1, 'a.md', 'a0', 'a1')
        const { root } = open([grantStep(id, 1)])
        await settleList(root, 1, 1)
        rig.fake.file('a.md', 'external')
        stepUndos(root)[0].click()
        await until(() => expect(one(root, 'folder-undo-restore-anyway')).not.toBeNull())
        await quiet()
        // The execution's undo run stays open, so the panel is still there when the result is written.
        const reply = rig.fw.reply
        let release = () => { }
        const gate = new Promise<void>((resolve) => { release = resolve })
        rig.fw.reply = (cmd, args, options) => cmd === 'folder_run_close' ? gate.then(() => reply(cmd, args, options)) : reply(cmd, args, options)

        one(root, 'folder-undo-restore-anyway')!.click()
        flushSync()
        one(root, holder)!.focus()
        expect(document.activeElement).toBe(one(root, holder))
        scroll.mockClear()
        await until(() => expect(statusText(root)).not.toBe(''))
        await quiet()

        expect(one(root, 'folder-undo-panel')).not.toBeNull()
        const status = one(root, 'folder-undo-status')
        expect(document.activeElement).toBe(status)
        expect(scroll.mock.contexts).toEqual([status])

        release()
        await until(() => expect(one(root, 'folder-undo-panel')).toBeNull())
        await quiet()
        expect(document.activeElement).toBe(status)
    })
})
