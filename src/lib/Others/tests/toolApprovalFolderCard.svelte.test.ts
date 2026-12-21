// @vitest-environment jsdom

/**
 * The folder write approval card (#1269 T6-4 Part B). The view is built by the real gate and the real folder client over the
 * write fake, then rendered by the real prompt component. (NR) = new rule; (CG) = compatibility guard.
 * MOCKED: the dialog queue (it only records the view), the platform and the storage entry.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import type { ToolApprovalView } from 'src/ts/alert'
import { advertisedToolKey, newToolLoop, type ToolLoopState } from 'src/ts/process/request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from 'src/ts/process/mcp/toolApproval'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as { view: ToolApprovalView | undefined }[],
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('src/ts/process/mcp/toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: ToolApprovalRequest): Promise<ToolDecision> => {
        h.asked.push({ view: request.view === undefined ? undefined : { server: request.url, summary: request.summary, ...request.view } })
        return 'once'
    }),
}))

import { language } from 'src/lang'
import { DBState } from 'src/ts/stores.svelte'
import { authorizeToolCall } from 'src/ts/process/mcp/toolAuthorize'
import { resetToolGrantsForTests } from 'src/ts/process/mcp/toolGrants'
import { resetServerChatGrantsForTests } from 'src/ts/process/mcp/serverChatGrants.svelte'
import { resetToolAuditForTests } from 'src/ts/process/mcp/toolAudit'
import { FolderClient } from 'src/ts/process/mcp/folderclient'
import { settleFolderJournalForTests } from 'src/ts/process/mcp/folder/folderUndo'
import { createRig, type Rig } from 'src/ts/process/mcp/folder/tests/folderUndoRig'
import ToolApprovalPrompt from '../ToolApprovalPrompt.svelte'

const FOLDER = 'internal:folder'
const ALL_TOOLS = ['folder_list', 'folder_read', 'folder_search', 'folder_write', 'folder_edit', 'folder_move', 'folder_delete']
const mounted: Array<{ instance: object, target: HTMLElement }> = []
let rig: Rig

function loopFor(): ToolLoopState {
    const loop = newToolLoop(null)
    loop.workspace = { id: 'ws1' }
    loop.folder = { workspaceId: 'ws1', canon: rig.canon }
    loop.advertised = new Set(ALL_TOOLS.map((name) => advertisedToolKey(name, FOLDER)))
    return loop
}

async function cardFor(name: string, args: unknown): Promise<HTMLElement> {
    const loop = loopFor()
    h.asked.length = 0
    const refusal = await authorizeToolCall(name, args, { mcpURL: FOLDER, toolLoop: loop })
    if (!refusal) {
        await new FolderClient().callTool(name, args, { toolLoop: loop })
    }
    const view = h.asked[0]?.view
    if (view === undefined) {
        throw new Error('no dialog was asked')
    }
    const target = document.createElement('div')
    document.body.appendChild(target)
    const answers: string[] = []
    const instance = mount(ToolApprovalPrompt, { target, props: { view, messageId: 'm1', onanswer: (message: string) => { answers.push(message) } } })
    mounted.push({ instance, target })
    flushSync()
    return target
}

// Built at run time so the source file itself holds no bidi control.
const RLO = String.fromCharCode(0x202e)
const q = (root: HTMLElement, attr: string) => root.querySelector<HTMLElement>(`[${attr}]`)

beforeEach(async () => {
    h.asked.length = 0
    setPageStorageMode({ kind: 'store2' })
    resetToolGrantsForTests()
    resetToolAuditForTests()
    resetServerChatGrantsForTests()
    DBState.db = { utilityWorkspaces: [{ id: 'ws1', name: 'A', createdAt: 1, files: [] }] } as unknown as Database
    rig = createRig(h)
    await rig.bind()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => { })
        target.remove()
    }
    await settleFolderJournalForTests()
    rig.dispose()
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

describe('the folder write card', () => {
    test('(NR) W1 a replacing write shows the action line with the path isolated, the counts, the diff and one undo line', async () => {
        rig.fake.file('notes.md', 'one\ntwo\n')

        const root = await cardFor('folder_write', { path: 'notes.md', text: 'one\nthree\n' })

        const action = q(root, 'data-tool-approval-folder-action')!
        expect(action.textContent).toBe(language.toolApprovalReplaceFile.replace('{path}', 'notes.md'))
        expect(action.querySelector('bdi')?.textContent).toBe('notes.md')
        expect(q(root, 'data-tool-approval-folder-counts')?.textContent).toBe(language.toolApprovalDiffCounts(1, 1))
        const kinds = [...root.querySelectorAll<HTMLElement>('[data-diff-kind]')].map((line) => `${line.dataset.diffKind}:${line.textContent}`)
        expect(kinds).toContain('add:+ three')
        expect(kinds).toContain('del:- two')
        expect(root.querySelectorAll('[data-tool-approval-folder-undo]')).toHaveLength(1)
        expect(q(root, 'data-tool-approval-folder-undo')?.textContent).toBe(language.toolApprovalUndoAvailable)
    })

    test('(NR) W1 a delete has the buttons Allow once and Deny only', async () => {
        rig.fake.file('a.md', 'x\n')

        const root = await cardFor('folder_delete', { path: 'a.md' })

        expect([...root.querySelectorAll('button')].map((button) => button.textContent?.trim())).toEqual([language.toolApprovalAllowOnce, language.toolApprovalDeny])
    })

    test('(NR) W1 a plain change adds this reply and always, worded for file changes', async () => {
        rig.fake.file('a.md', 'x\n')

        const root = await cardFor('folder_write', { path: 'a.md', text: 'y\n' })

        expect([...root.querySelectorAll('button')].map((button) => button.textContent?.trim())).toEqual([
            language.toolApprovalAllowOnce, language.toolApprovalAllowRunFileChanges, language.toolApprovalAllowAlwaysFileChanges, language.toolApprovalDeny,
        ])
    })

    test('(NR) W1 a new file, an edit, a delete and a move each get their action sentence', async () => {
        rig.fake.file('e.md', 'old\n').file('d.md', 'bye\n').file('m.md', 'move\n')

        const created = await cardFor('folder_write', { path: 'new.md', text: 'hi\n' })
        const edited = await cardFor('folder_edit', { path: 'e.md', old_text: 'old', new_text: 'new' })
        const deleted = await cardFor('folder_delete', { path: 'd.md' })
        const moved = await cardFor('folder_move', { from: 'm.md', to: 'n.md' })

        expect(q(created, 'data-tool-approval-folder-action')?.textContent).toBe(language.toolApprovalCreateFile.replace('{path}', 'new.md'))
        expect(q(edited, 'data-tool-approval-folder-action')?.textContent).toBe(language.toolApprovalEditFile.replace('{path}', 'e.md'))
        expect(q(deleted, 'data-tool-approval-folder-action')?.textContent).toContain('d.md')
        const movedBdi = [...q(moved, 'data-tool-approval-folder-action')!.querySelectorAll('bdi')].map((node) => node.textContent)
        expect(movedBdi).toEqual(['m.md', 'n.md'])
    })

    test('(NR) W1 a write to AGENTS.md shows the instruction banner after the action line', async () => {
        rig.fake.file('AGENTS.md', 'a\n')

        const root = await cardFor('folder_write', { path: 'AGENTS.md', text: 'b\n' })

        const banner = q(root, 'data-tool-approval-instructions')
        expect(banner?.textContent).toBe(language.toolApprovalInstructionsWarning)
        const action = q(root, 'data-tool-approval-folder-action')!
        expect(action.compareDocumentPosition(banner!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    test('(NR) W9 a 1000-line change shows a clipped diff with a "more lines" line and Allow once stays enabled', async () => {
        rig.fake.file('big.txt', 'x\n')
        const text = Array.from({ length: 1000 }, (_, index) => `line ${index}`).join('\n') + '\n'

        const root = await cardFor('folder_write', { path: 'big.txt', text })

        const shown = root.querySelectorAll('[data-diff-kind]').length
        expect(shown).toBeGreaterThan(0)
        expect(shown).toBeLessThan(1000)
        const more = q(root, 'data-tool-approval-folder-more')
        expect(more).not.toBeNull()
        expect(more!.textContent).toMatch(/not shown/)
        expect(q(root, 'data-tool-approval-once')!.hasAttribute('disabled')).toBe(false)
    })

    test('(NR) W4 a 6 MiB delete says there is no undo for the file', async () => {
        rig.fake.file('big.bin', new Uint8Array(6 * 1024 * 1024).fill(0x61))

        const root = await cardFor('folder_delete', { path: 'big.bin' })

        expect(q(root, 'data-tool-approval-folder-undo')?.textContent).toBe(language.toolApprovalNoUndo)
    })

    test('(NR) a bidi control in a file name is escaped and the name sits in its own isolated run', async () => {
        rig.fake.file(`a${RLO}b.md`, 'x\n')

        const root = await cardFor('folder_write', { path: `a${RLO}b.md`, text: 'y\n' })

        const action = q(root, 'data-tool-approval-folder-action')!
        expect(action.textContent).not.toContain(RLO)
        expect(action.querySelector('bdi')?.textContent).toContain('\\u202e')
    })

    test('(CG) a call that is not a folder write has no folder section', () => {
        const target = document.createElement('div')
        document.body.appendChild(target)
        const view: ToolApprovalView = { server: 's', action: [], summary: 'call()', instructionTarget: false, offerAlways: false, replacement: null }
        const instance = mount(ToolApprovalPrompt, { target, props: { view, messageId: 'm2', onanswer: () => { } } })
        mounted.push({ instance, target })
        flushSync()

        expect(q(target, 'data-tool-approval-folder-action')).toBeNull()
        expect(q(target, 'data-tool-approval-folder-undo')).toBeNull()
    })
})
