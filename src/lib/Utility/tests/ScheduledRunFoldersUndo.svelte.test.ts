// @vitest-environment jsdom

/**
 * The Undo controls of a scheduled run in the desktop app (#2679): one for each folder the run changed, under its reply and in the
 * held-runs dialog.
 *
 * REAL: the components, the run store, the undo engine and journal, the grant client and the write fakes at the invoke wire.
 * MOCKED: the platform flags, `DBState`, the saved conversations, the dialogs, the toast, the model request. Synthetic data only.
 */
import { flushSync, mount, unmount, type Component } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { ByteStore } from 'src/ts/storage/store/contract'

const h = vi.hoisted(() => ({ store: null as ByteStore | null, tauriPage: false }))
const saved = vi.hoisted(() => ({ turns: [] as unknown[] }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ get isTauri() { return h.tauriPage }, isNodeServer: false }))
vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertSelect: vi.fn(async () => '0'), alertToast: vi.fn() }))
vi.mock('src/ts/globalApi.svelte', () => ({ downloadFile: vi.fn(), saveAsset: vi.fn(), loadAsset: vi.fn(), getFileSrc: vi.fn(), readImage: vi.fn() }))
vi.mock('src/ts/util', () => ({ selectMultipleFileObjects: vi.fn(), selectSingleFileObject: vi.fn() }))
vi.mock('src/ts/process/mcp/toolGrants', () => ({ removeWorkspaceToolGrants: vi.fn(async () => undefined) }))
vi.mock('src/ts/process/utility/conversations/conversationStore', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/utility/conversations/conversationStore')>()), getSavedConversation: (id: string) => ({ id, record: {}, turns: saved.turns }),
}))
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
import { schedRunId, pageReplyId } from 'src/ts/process/utility/schedules/schedTools'
import ScheduledReplyUndo from '../ScheduledReplyUndo.svelte'
import ScheduledRunFoldersUndo from '../ScheduledRunFoldersUndo.svelte'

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
    // The page modules read the platform once at load, where there is no native window; the reply control reads it later.
    await import('src/ts/process/utility/utilityConversation.svelte')
    await import('src/ts/globalApi.svelte')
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
    h.tauriPage = true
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

const SLOT = '2026-12-22T08:00'
const SLOT_AT = 1_766_390_400_000
const RUN = schedRunId('r1', SLOT, SLOT_AT)
const all = (root: HTMLElement, id: string) => [...root.querySelectorAll<HTMLButtonElement>(`[data-testid="${id}"]`)]
const buttons = (root: HTMLElement) => all(root, 'scheduled-folder-undo-button')
const goneLines = (root: HTMLElement) => all(root, 'scheduled-folder-undo-gone').map((line) => line.textContent?.trim())
const fileText = (rel: string) => rig.fake.dump().files[rel]?.text
const secondText = (rel: string) => second.dump().files[rel]?.text

async function until(check: () => void): Promise<void> {
    await vi.waitFor(() => {
        flushSync()
        check()
    }, { timeout: 5000 })
}

function show<Props extends Record<string, unknown>>(component: Component<Props>, props: Props): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(component, { target, props }), target })
    flushSync()
    return target
}

async function changeBoth(): Promise<void> {
    rig.fake.file('a.md', enc('v0'))
    second.file('b.md', enc('w0'))
    await grantEdit(1, 'a.md', 'v0', 'v1', RUN)
    await grantEdit(2, 'b.md', 'w0', 'w1', RUN)
}

describe('F9: Undo of a scheduled run, one for each folder', () => {
    test('each control restores its own folder only', async () => {
        await changeBoth()
        const root = show(ScheduledRunFoldersUndo, { assistantId: 'a1', run: RUN })
        await until(() => expect(buttons(root)).toHaveLength(2))
        expect(buttons(root)[1].textContent).toContain('l')

        buttons(root)[1].click()
        await until(() => expect(secondText('b.md')).toBe('w0'))
        await until(() => expect(buttons(root)).toHaveLength(1))
        expect(fileText('a.md')).toBe('v1')

        buttons(root)[0].click()
        await until(() => expect(fileText('a.md')).toBe('v0'))
        await until(() => expect(buttons(root)).toHaveLength(0))
        expect(goneLines(root)).toEqual([])
    })

    test('a folder the assistant may no longer use says that Undo is gone', async () => {
        await changeBoth()
        grantViews = [view(GRANT_2, CANON_2)]
        const root = show(ScheduledRunFoldersUndo, { assistantId: 'a1', run: RUN })
        await until(() => {
            expect(buttons(root)).toHaveLength(1)
            expect(goneLines(root)).toEqual([language.scheduledRuns.replyUndoGone])
        })
    })

    test('nothing can be undone while the assistant runs', async () => {
        await changeBoth()
        folderGrantRunStarted(SUB)
        starts.push(SUB)
        const root = show(ScheduledRunFoldersUndo, { assistantId: 'a1', run: RUN })
        await until(() => expect(buttons(root)).toHaveLength(2))
        expect(buttons(root).every((button) => button.disabled)).toBe(true)
    })

    test('under a reply only the turn the runner wrote has the controls', async () => {
        await changeBoth()
        const own = pageReplyId('r1', SLOT, SLOT_AT)
        saved.turns = [
            { id: 'u', role: 'user', content: 'go', at: 1, sched: { id: 'r1', slot: SLOT } }, { id: own, role: 'assistant', content: 'done', at: 2, state: 'done' },
            { id: 'regenerated', role: 'assistant', content: 'again', at: 3, state: 'done' },
        ]
        const root = show(ScheduledReplyUndo, { conversationId: 'c1', turnId: own, assistantId: 'a1' })
        await until(() => expect(buttons(root)).toHaveLength(2))
        const other = show(ScheduledReplyUndo, { conversationId: 'c1', turnId: 'regenerated', assistantId: 'a1' })
        const unbound = show(ScheduledReplyUndo, { conversationId: 'c1', turnId: own, assistantId: null })
        await new Promise<void>((resolve) => setTimeout(resolve, 100))
        flushSync()
        expect(other.textContent).toBe('')
        expect(unbound.textContent).toBe('')
    })
})
