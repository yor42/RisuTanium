// @vitest-environment happy-dom
/**
 * The grant undo controller (`startGrant`, `choose` on a grant panel) over the real grant client and the folder wire fake: one
 * undo run is opened for the pre-check and closed in `finally`, a conflict answer opens a fresh one for the execution and
 * closes it, a refused open ends with the refusal line, and the subject's run probe is read again after every await (MC-13512).
 * The undo engine is a recording stand-in: its own behaviour is proved by folderUndoGrant.test.ts.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { defaultFolderReply, installFolderWire, RejectWith, type FolderWire } from 'src/ts/process/mcp/folder/tests/folderWire'
import { resetFolderGrantsForTests, sealFolderGrants, setFolderGrantRunProbe, type GrantSubject } from 'src/ts/process/mcp/folder/folderGrants'
import { language } from 'src/lang'
import { grantRefusalLine, refusalLine, type UndoLine } from 'src/ts/process/mcp/folder/folderUndoUi'
import type { FolderUndoPrecheck, FolderUndoTicket } from 'src/ts/process/mcp/folder/folderUndo'
import { createFolderUndoController, folderGrantUndoBlocked, folderGrantUndoEpoch, folderUndoPanelBlocked, loadFolderUndoModules, type FolderUndoPanel } from '../folderUndoRun.svelte'
import FolderUndoPanelView from '../FolderUndoPanel.svelte'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    db: { db: {} as Record<string, unknown> },
    conversation: { runId: null as string | null, workspaceId: null as string | null },
    find: vi.fn(),
    precheck: vi.fn(),
    execute: vi.fn(),
    cancel: vi.fn(),
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: h.db, selIdState: { selId: 0 } }))
vi.mock('src/ts/process/mcp/folder/folderUndo', () => ({
    findFolderUndoGrant: (...args: unknown[]) => h.find(...args),
    precheckGrantFolderUndo: (...args: unknown[]) => h.precheck(...args),
    executeGrantFolderUndo: (...args: unknown[]) => h.execute(...args),
    cancelFolderUndo: (...args: unknown[]) => h.cancel(...args),
    precheckFolderUndo: vi.fn(),
    executeFolderUndo: vi.fn(),
}))
vi.mock('src/ts/process/mcp/folder/folderConsent', () => ({}))
vi.mock('src/ts/process/utility/utilityConversation.svelte', () => ({ utilityConversation: h.conversation }))

const SUB: GrantSubject = { kind: 'assistant', id: 'a1' }
const OTHER: GrantSubject = { kind: 'assistant', id: 'a2' }
const GRANT = 'a1'.repeat(16)
const ROOT_KEY = 'rk'
const SCOPE = { kind: 'step', id: 's1' } as const
const DONE: FolderUndoPrecheck = { kind: 'done', result: { restored: 1, total: 1, stop: null, skipped: [], noCopy: [] } }
const TICKET: FolderUndoTicket = { token: Symbol('t') }
const CHOOSE: FolderUndoPrecheck = { kind: 'choose', ticket: TICKET, conflicts: [{ rel: 'a.txt', reason: 'conflict' }], offer: 'restore-or-skip' }

let fw: FolderWire
let opened = 0
/** Replaces the default answer of one command for a test; a function receives the call's arguments. */
let replies: Partial<Record<string, unknown>>

function install(): void {
    fw?.uninstall()
    fw = installFolderWire('windows')
    fw.reply = (cmd, args) => {
        const set = replies[cmd]
        if (set !== undefined) {
            return typeof set === 'function' ? (set as (a: unknown) => unknown)(args) : set
        }
        switch (cmd) {
            case 'folder_grants_list': return { grants: [], store: 'loaded' }
            case 'folder_run_open': {
                opened += 1
                return { run: `r${opened}`, handles: [{ grant: GRANT, handle: `H${opened}`, rights: ['read', 'modify'] }], refused: [] }
            }
            default: return defaultFolderReply(cmd)
        }
    }
}

/**
 * A grant refusal for a lost access is its own sentence, never the workspace line. The text check runs first, so a regression
 * fails on the wording itself.
 */
function expectGrantLine(lines: readonly UndoLine[]): void {
    expect(lines[0].parts[0].text).not.toBe(language.utility.workspaces.folderNotBound)
    expect(lines).toEqual([grantRefusalLine('not-consented')])
}

const opens = () => fw.callsOf('folder_run_open')
const closes = () => fw.callsOf('folder_run_close').map((call) => (call.args as { run: string }).run)

beforeEach(async () => {
    h.store = createMemoryByteStore()
    h.db.db = { utilityAssistants: [{ v: 1, id: 'a1', presetId: 'p1' }, { v: 1, id: 'a2', presetId: 'p1' }] }
    h.conversation.runId = null
    h.conversation.workspaceId = null
    h.find.mockReset().mockResolvedValue(GRANT)
    h.precheck.mockReset().mockResolvedValue(DONE)
    h.execute.mockReset().mockResolvedValue({ restored: 1, total: 1, stop: null, skipped: [], noCopy: [] })
    h.cancel.mockReset()
    opened = 0
    replies = {}
    resetFolderGrantsForTests()
    resetPageStorageModeForTests()
    install()
    setPageStorageMode({ kind: 'store2' })
    setFolderGrantRunProbe(() => false)
    await loadFolderUndoModules()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    fw.uninstall()
    setFolderGrantRunProbe(null)
    vi.restoreAllMocks()
})

describe('the undo run of a grant pre-check and of its execution (T20)', () => {
    test('a pre-check opens one undo run, uses its handle and closes it', async () => {
        const controller = createFolderUndoController(() => { })

        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o1')

        expect(opens()).toHaveLength(1)
        expect(opens()[0].args).toEqual({ subject: { kind: 'assistant', id: 'a1' }, grants: [GRANT], undo: true })
        expect(h.precheck).toHaveBeenCalledTimes(1)
        expect(h.precheck.mock.calls[0][0]).toMatchObject({ sub: SUB, grant: GRANT, handle: 'H1', rootKey: ROOT_KEY })
        expect(h.precheck.mock.calls[0][1]).toEqual(SCOPE)
        expect(closes()).toEqual(['r1'])
        expect(controller.lines.length).toBeGreaterThan(0)
        expect(controller.panel).toBeNull()
    })

    test('a conflict answer opens a fresh run for the execution, closes it, and never reuses the pre-check handle', async () => {
        h.precheck.mockResolvedValue(CHOOSE)
        const controller = createFolderUndoController(() => { })
        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o1')
        expect(controller.panel?.owner).toEqual({ kind: 'grant', sub: SUB, grantId: GRANT })
        expect(controller.panel?.ws).toBeNull()
        expect(closes()).toEqual(['r1'])

        await controller.choose('restore-anyway')

        expect(opens()).toHaveLength(2)
        expect(h.execute).toHaveBeenCalledTimes(1)
        expect(h.execute.mock.calls[0][0]).toBe(TICKET)
        expect(h.execute.mock.calls[0][1]).toBe('restore-anyway')
        expect(h.execute.mock.calls[0][2]).toMatchObject({ sub: SUB, grant: GRANT, handle: 'H2' })
        expect(closes()).toEqual(['r1', 'r2'])
        expect(controller.panel).toBeNull()
    })

    test.each(['skip', 'rest', 'close'] as const)('(NR) T52 the panel of an assistant folder shows what the pre-check offers: %s', async (offer) => {
        h.precheck.mockResolvedValue({ ...CHOOSE, conflicts: [{ rel: 'a.txt', reason: 'unrestorable' }], offer })
        const controller = createFolderUndoController(() => { })
        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o1')
        const ask = controller.panel!.ask
        expect('view' in ask && ask.view.offer).toBe(offer)
    })

    test('a refused open ends with the refusal line, runs no pre-check and still closes the run that opened', async () => {
        replies.folder_run_open = { run: 'rx', handles: [], refused: [{ grant: GRANT, code: 'grant-expired' }] }
        const controller = createFolderUndoController(() => { })

        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o1')

        expect(h.precheck).not.toHaveBeenCalled()
        expectGrantLine(controller.lines)
        expect(closes()).toEqual(['rx'])
    })

    test('an open that fails for another reason than a gone grant says so in the workspace words, not as a lost access', async () => {
        replies.folder_run_open = new RejectWith('io')
        const controller = createFolderUndoController(() => { })

        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o1')

        expect(h.precheck).not.toHaveBeenCalled()
        expect(controller.lines).toEqual([refusalLine('expired')])
        expect(controller.lines[0].parts[0].text).not.toBe(language.utility.workspaces.folderUndoNoGrant)
        expect(closes()).toEqual([])
    })

    test('a run limit refusal of the grant is not a lost access either, and a missing folder keeps its own line', async () => {
        replies.folder_run_open = { run: 'rl', handles: [], refused: [{ grant: GRANT, code: 'run-limit' }] }
        const controller = createFolderUndoController(() => { })
        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o1')
        expect(controller.lines).toEqual([refusalLine('expired')])

        replies.folder_run_open = { run: 'rm', handles: [], refused: [{ grant: GRANT, code: 'root-missing' }] }
        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o2')
        expect(controller.lines).toEqual([refusalLine('root-missing')])
        expect(closes()).toEqual(['rl', 'rm'])
    })

    test('a finished grant undo bumps the shared epoch, and a refused open does not', async () => {
        const controller = createFolderUndoController(() => { })
        const before = folderGrantUndoEpoch()

        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o1')
        expect(folderGrantUndoEpoch()).toBe(before + 1)

        replies.folder_run_open = new RejectWith('io')
        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o2')
        expect(folderGrantUndoEpoch()).toBe(before + 1)

        replies.folder_run_open = undefined
        h.precheck.mockResolvedValue(CHOOSE)
        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o3')
        expect(folderGrantUndoEpoch()).toBe(before + 1)
        await controller.choose('skip')
        expect(folderGrantUndoEpoch()).toBe(before + 2)
    })

    test('no live grant shows the refusal line and opens nothing', async () => {
        h.find.mockResolvedValue(null)
        const controller = createFolderUndoController(() => { })

        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o1')

        expect(opens()).toHaveLength(0)
        expectGrantLine(controller.lines)
    })

    test('precheck_refused_not_consented_shows_grant_line', async () => {
        h.precheck.mockResolvedValue({ kind: 'refused', reason: 'not-consented' } satisfies FolderUndoPrecheck)
        const controller = createFolderUndoController(() => { })

        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o1')

        expectGrantLine(controller.lines)
        expect(closes()).toEqual(['r1'])
    })

    test('execute_refused_not_consented_shows_grant_line', async () => {
        h.precheck.mockResolvedValue(CHOOSE)
        h.execute.mockResolvedValue({ refused: 'not-consented' })
        const controller = createFolderUndoController(() => { })
        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o1')

        await controller.choose('skip')

        expect(h.execute).toHaveBeenCalledTimes(1)
        expectGrantLine(controller.lines)
    })

    test('a refused open at the execution cancels the ticket, shows the refusal line and closes what opened', async () => {
        h.precheck.mockResolvedValue(CHOOSE)
        const controller = createFolderUndoController(() => { })
        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o1')
        replies.folder_run_open = { run: 'rz', handles: [], refused: [{ grant: GRANT, code: 'grant-expired' }] }

        await controller.choose('skip')

        expect(h.execute).not.toHaveBeenCalled()
        expect(h.cancel).toHaveBeenCalledWith(TICKET)
        expectGrantLine(controller.lines)
        expect(closes()).toEqual(['r1', 'rz'])
        expect(controller.panel).toBeNull()
    })

    test('a run limit at the execution open is not a lost access: the ticket is cancelled with the workspace words', async () => {
        h.precheck.mockResolvedValue(CHOOSE)
        const controller = createFolderUndoController(() => { })
        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o1')
        replies.folder_run_open = { run: 'rz', handles: [], refused: [{ grant: GRANT, code: 'run-limit' }] }

        await controller.choose('skip')

        expect(h.execute).not.toHaveBeenCalled()
        expect(h.cancel).toHaveBeenCalledWith(TICKET)
        expect(controller.lines).toEqual([refusalLine('expired')])
        expect(controller.panel).toBeNull()
    })

    test('a failed close is logged and does not change the outcome', async () => {
        replies.folder_run_close = new RejectWith('io')
        const controller = createFolderUndoController(() => { })

        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o1')

        expect(controller.lines.length).toBeGreaterThan(0)
        expect(controller.panel).toBeNull()
    })

    test('the pre-check passes the real grant barrier: it holds while the grants are live and fails once a restore seals them', async () => {
        const controller = createFolderUndoController(() => { })
        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o1')
        const holds = h.precheck.mock.calls[0][0].holds as () => boolean

        expect(holds()).toBe(true)
        const release = sealFolderGrants()
        try {
            expect(holds()).toBe(false)
        }
        finally {
            release()
        }
    })

    test('the execution passes the real grant barrier: it holds while the grants are live and fails once a restore seals them', async () => {
        h.precheck.mockResolvedValue(CHOOSE)
        const controller = createFolderUndoController(() => { })
        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o1')
        await controller.choose('restore-anyway')
        const holds = h.execute.mock.calls[0][2].holds as () => boolean

        expect(holds()).toBe(true)
        const release = sealFolderGrants()
        try {
            expect(holds()).toBe(false)
        }
        finally {
            release()
        }
    })
})

describe('the subject run probe (MC-13512, T21)', () => {
    test('no registered probe: nothing is sent', async () => {
        setFolderGrantRunProbe(null)
        const controller = createFolderUndoController(() => { })

        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o1')

        expect(fw.calls).toHaveLength(0)
        expect(h.find).not.toHaveBeenCalled()
        expect(controller.lines).toEqual([])
    })

    test('a probe that says running: nothing is sent; a probe that says idle for that subject: it runs', async () => {
        setFolderGrantRunProbe((subject) => subject.id === 'a1')
        const controller = createFolderUndoController(() => { })
        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o1')
        expect(fw.calls).toHaveLength(0)

        await controller.startGrant(OTHER, ROOT_KEY, SCOPE, 'o1')

        expect(h.find).toHaveBeenCalledTimes(1)
        expect(h.find.mock.calls[0][0]).toEqual(OTHER)
    })

    test('folderUndoPanelBlocked follows the panel owner: the workspace reply for a workspace, the subject probe for a grant', () => {
        const base = { origin: 'o', ask: { ticket: TICKET, view: { offer: 'restore-or-skip' as const, title: null, body: null, rows: [] } }, notice: null, executing: false }
        const workspace: FolderUndoPanel = { ...base, ws: 'ws1', owner: { kind: 'workspace', ws: 'ws1' } }
        const grant: FolderUndoPanel = { ...base, ws: null, owner: { kind: 'grant', sub: SUB, grantId: GRANT } }

        expect(folderUndoPanelBlocked(workspace)).toBe(false)
        expect(folderUndoPanelBlocked(grant)).toBe(false)

        h.conversation.runId = 'run'
        h.conversation.workspaceId = 'ws1'
        expect(folderUndoPanelBlocked(workspace)).toBe(true)
        expect(folderUndoPanelBlocked(grant)).toBe(false)

        h.conversation.runId = null
        setFolderGrantRunProbe(() => true)
        expect(folderUndoPanelBlocked(workspace)).toBe(false)
        expect(folderUndoPanelBlocked(grant)).toBe(true)
        expect(folderGrantUndoBlocked(SUB)).toBe(true)
    })

    test('the open panel of a grant disables Restore anyway and Skip while its subject runs, and keeps Cancel on', async () => {
        h.precheck.mockResolvedValue(CHOOSE)
        const controller = createFolderUndoController(() => { })
        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o1')
        const buttons = (target: HTMLElement) => ({
            restore: target.querySelector<HTMLButtonElement>('[data-testid="folder-undo-restore-anyway"]')?.disabled,
            skip: target.querySelector<HTMLButtonElement>('[data-testid="folder-undo-skip"]')?.disabled,
            cancel: target.querySelector<HTMLButtonElement>('[data-testid="folder-undo-cancel"]')?.disabled,
        })

        const idleTarget = document.createElement('div')
        const idle = mount(FolderUndoPanelView, { target: idleTarget, props: { controller } })
        flushSync()
        expect(buttons(idleTarget)).toEqual({ restore: false, skip: false, cancel: false })
        unmount(idle)

        setFolderGrantRunProbe(() => true)
        const busyTarget = document.createElement('div')
        const busy = mount(FolderUndoPanelView, { target: busyTarget, props: { controller } })
        flushSync()
        expect(buttons(busyTarget)).toEqual({ restore: true, skip: true, cancel: false })
        unmount(busy)
    })

    test('F6 a run that starts while the grant is looked up: no run is opened and nothing is shown', async () => {
        let running = false
        setFolderGrantRunProbe(() => running)
        h.find.mockImplementation(async () => { running = true; return GRANT })
        const controller = createFolderUndoController(() => { })

        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o1')

        expect(opens()).toHaveLength(0)
        expect(h.precheck).not.toHaveBeenCalled()
        expect(controller.lines).toEqual([])
    })

    test('F6 a run that starts while the undo run opens: no pre-check, the opened run is closed, nothing is shown', async () => {
        let running = false
        setFolderGrantRunProbe(() => running)
        replies.folder_run_open = () => {
            running = true
            return { run: 'r7', handles: [{ grant: GRANT, handle: 'H7', rights: ['read'] }], refused: [] }
        }
        const controller = createFolderUndoController(() => { })

        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o1')

        expect(h.precheck).not.toHaveBeenCalled()
        expect(closes()).toEqual(['r7'])
        expect(controller.lines).toEqual([])
    })

    test('F6 a run that starts while the execution opens its run: no execution, the run is closed, and the panel stays for a later try', async () => {
        h.precheck.mockResolvedValue(CHOOSE)
        let running = false
        setFolderGrantRunProbe(() => running)
        const controller = createFolderUndoController(() => { })
        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o1')
        replies.folder_run_open = () => {
            running = true
            return { run: 'r8', handles: [{ grant: GRANT, handle: 'H8', rights: ['read'] }], refused: [] }
        }

        await controller.choose('restore-anyway')

        expect(h.execute).not.toHaveBeenCalled()
        expect(closes()).toEqual(['r1', 'r8'])
        expect(controller.panel).not.toBeNull()
        expect(controller.panel?.executing).toBe(false)
        expect(h.cancel).not.toHaveBeenCalled()
    })

    test('a panel whose subject is running cannot be chosen from', async () => {
        h.precheck.mockResolvedValue(CHOOSE)
        let running = false
        setFolderGrantRunProbe(() => running)
        const controller = createFolderUndoController(() => { })
        await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o1')
        running = true

        await controller.choose('skip')

        expect(opens()).toHaveLength(1)
        expect(h.execute).not.toHaveBeenCalled()
        expect(controller.panel).not.toBeNull()
    })
})

describe('a kept grant panel is not a new panel (#2888)', () => {
    test('(NR) U8 it comes back, also after a Cancel during the execution, without a second scroll or focus', async () => {
        const scroll = vi.fn()
        Element.prototype.scrollIntoView = scroll as unknown as Element['scrollIntoView']
        h.precheck.mockResolvedValue(CHOOSE)
        let running = false
        setFolderGrantRunProbe(() => running)
        const controller = createFolderUndoController(() => { })
        const target = document.createElement('div')
        document.body.appendChild(target)
        const view = mount(FolderUndoPanelView, { target, props: { controller } })
        try {
            await controller.startGrant(SUB, ROOT_KEY, SCOPE, 'o1')
            flushSync()
            expect(scroll).toHaveBeenCalledTimes(1)
            replies.folder_run_open = () => {
                running = true
                return { run: 'r8', handles: [{ grant: GRANT, handle: 'H8', rights: ['read'] }], refused: [] }
            }

            await controller.choose('restore-anyway')
            flushSync()
            expect(controller.panel).not.toBeNull()
            expect(scroll).toHaveBeenCalledTimes(1)

            running = false
            const going = controller.choose('restore-anyway')
            flushSync()
            controller.cancel()
            flushSync()
            await going
            flushSync()
            expect(controller.panel).not.toBeNull()
            expect(scroll).toHaveBeenCalledTimes(1)
        }
        finally {
            unmount(view)
            target.remove()
            Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
        }
    })
})
