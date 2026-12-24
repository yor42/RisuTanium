// @vitest-environment jsdom

/**
 * The Undo history of an assistant's Node workspace (#2624, #2823). REAL: the component, the grouping module, the run store
 * (`folderUndoRun.svelte`) with its controller, and `FolderUndoPanel`. MOCKED: `stores.svelte`, the four modules the run store
 * loads lazily (the journal engine, the consent, the conversation and the grants) and the Node folder source of the parent.
 * Every test starts from unloaded run-store modules: the module graph is reset and nothing calls `loadFolderUndoModules()` in
 * setup, so a component that lists without loading them leaves Undo disabled. (NR) = new-rule test: the base has no such component.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { FolderUndoItem } from 'src/ts/process/mcp/folder/folderUndo'
import { schedRunId } from 'src/ts/process/utility/schedules/schedTools'

const engine = vi.hoisted(() => ({
    listFolderUndo: vi.fn(),
    precheckFolderUndo: vi.fn(),
    cancelFolderUndo: vi.fn(),
    executeFolderUndo: vi.fn(),
    getFolderConsent: vi.fn(),
}))

vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('src/ts/process/mcp/folder/folderUndo', () => ({
    listFolderUndo: engine.listFolderUndo,
    precheckFolderUndo: engine.precheckFolderUndo,
    cancelFolderUndo: engine.cancelFolderUndo,
    executeFolderUndo: engine.executeFolderUndo,
}))
vi.mock('src/ts/process/mcp/folder/folderConsent', () => ({ getFolderConsent: engine.getFolderConsent }))
vi.mock('src/ts/process/mcp/folder/folderGrants', () => ({}))
// The factory runs once per file, but `vi.resetModules()` gives every test a new svelte runtime: each test binds a map made by
// that runtime, so the component and the conversation state share one reactive graph.
vi.mock('src/ts/process/utility/utilityConversation.svelte', () => {
    const holder: { state: Map<string, string | null> } = { state: new Map<string, string | null>() }
    return {
        utilityConversation: {
            get runId() { return holder.state.get('runId') ?? null },
            get assistantId() { return holder.state.get('assistantId') ?? null },
            get workspaceId() { return holder.state.get('workspaceId') ?? null },
        },
        bindStateForTests: (state: Map<string, string | null>) => { holder.state = state },
        setRunForTests: (runId: string | null, assistantId: string | null) => {
            holder.state.set('runId', runId)
            holder.state.set('assistantId', assistantId)
        },
    }
})
vi.mock('../ManagerAssistantWorkspaceFiles.svelte', () => ({ default: function ManagerAssistantWorkspaceFilesStub() { } }))

const ID = 'aaaaaaaa-1111-4111-8111-11111111111a'
const OTHER = 'bbbbbbbb-2222-4222-8222-22222222222b'
const WS = `assistant:${ID}`
const CANON = `node-workspace:${ID}`
const DONE = { kind: 'done', result: { restored: 1, total: 1, stop: null, skipped: [], noCopy: [] } }

function item(id: string, run: string | null, extra: Partial<FolderUndoItem> = {}): FolderUndoItem {
    return { id, at: 1_700_000_000_000, run, conv: null, op: 'replace', rel: `${id}.txt`, isUndo: false, undoable: 'yes', ...extra }
}

type Loaded = Awaited<ReturnType<typeof load>>
const mounted: Array<() => void> = []

async function load() {
    vi.resetModules()
    const svelte = await import('svelte')
    const { language } = await import('src/lang')
    const component = (await import('../ManagerAssistantWorkspaceUndo.svelte')).default
    const { SvelteMap } = await import('svelte/reactivity')
    const conversation = await import('src/ts/process/utility/utilityConversation.svelte') as unknown as {
        bindStateForTests: (state: Map<string, string | null>) => void
        setRunForTests: (runId: string | null, assistantId: string | null) => void
    }
    conversation.bindStateForTests(new SvelteMap<string, string | null>())
    return { svelte, language, component, setRun: conversation.setRunForTests }
}

async function settle(): Promise<void> {
    for (let index = 0; index < 5; index++) {
        await new Promise((resolve) => setTimeout(resolve, 0))
    }
}

async function mountUndo(loaded: Loaded, props: { id?: string, disabled?: boolean } = {}): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = loaded.svelte.mount(loaded.component, { target, props: { id: ID, ...props } })
    mounted.push(() => {
        loaded.svelte.unmount(instance)
        target.remove()
    })
    loaded.svelte.flushSync()
    await settle()
    loaded.svelte.flushSync()
    return target
}

const byId = (root: ParentNode, testId: string) => root.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`)
const allById = (root: ParentNode, testId: string) => [...root.querySelectorAll<HTMLButtonElement>(`[data-testid="${testId}"]`)]

function listing(items: FolderUndoItem[]): void {
    engine.listFolderUndo.mockResolvedValue({ status: 'ok', items, hiddenOtherFolder: 0 })
}

beforeEach(() => {
    for (const fn of Object.values(engine)) {
        fn.mockReset()
    }
    engine.getFolderConsent.mockResolvedValue(CANON)
    engine.precheckFolderUndo.mockResolvedValue(DONE)
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    for (const close of mounted.splice(0)) {
        close()
    }
    vi.restoreAllMocks()
})

describe('U-T3 the list reads the journal only after the run-store modules are loaded', () => {
    test('(NR) with no reply running, rows show with Undo enabled and no waiting line; the journal is read for this assistant only', async () => {
        listing([item('s1', null), item('s2', null, { rel: 'dir/b.txt' })])
        const loaded = await load()
        const root = await mountUndo(loaded)

        expect(engine.listFolderUndo).toHaveBeenCalledWith(WS, CANON)
        expect(allById(root, 'manager-node-undo-row')).toHaveLength(2)
        const buttons = allById(root, 'manager-node-undo-button')
        expect(buttons).toHaveLength(2)
        expect(buttons.every((button) => button.disabled === false)).toBe(true)
        expect(byId(root, 'manager-node-undo-waiting')).toBeNull()
        expect(root.textContent).toContain(loaded.language.utility.workspaces.folderRecentChanges)
    })

    test('(NR) a reply of this assistant disables Undo and shows the waiting line; another assistant\'s reply does not', async () => {
        listing([item('s1', null)])
        const loaded = await load()
        const root = await mountUndo(loaded)
        expect(byId(root, 'manager-node-undo-button')?.disabled).toBe(false)

        loaded.setRun('run-1', ID)
        loaded.svelte.flushSync()
        expect(byId(root, 'manager-node-undo-button')?.disabled).toBe(true)
        expect(byId(root, 'manager-node-undo-waiting')?.textContent).toBe(loaded.language.utility.manager.nodeUndoWaiting)

        loaded.setRun('run-2', OTHER)
        loaded.svelte.flushSync()
        expect(byId(root, 'manager-node-undo-button')?.disabled).toBe(false)
        expect(byId(root, 'manager-node-undo-waiting')).toBeNull()
    })

    test('(NR) step Undo asks the pre-check for the step; Undo this reply asks it for the run', async () => {
        listing([item('s1', null), item('g1', 'r-a'), item('g2', 'r-a')])
        const loaded = await load()
        const root = await mountUndo(loaded)

        const reply = allById(root, 'manager-node-undo-reply')
        expect(reply).toHaveLength(1)
        expect(reply[0].textContent?.trim()).toBe(loaded.language.utility.workspaces.folderUndoThisReply)
        reply[0].click()
        await settle()
        expect(engine.precheckFolderUndo).toHaveBeenLastCalledWith(WS, CANON, { kind: 'reply', run: 'r-a' })

        allById(root, 'manager-node-undo-button')[0].click()
        await settle()
        expect(engine.precheckFolderUndo).toHaveBeenLastCalledWith(WS, CANON, { kind: 'step', id: 's1' })
    })

    test('(NR) an Undo\'s own run shows no Undo this reply, and a one-item run shows only its step Undo', async () => {
        listing([item('u2', 'u-aa', { isUndo: true }), item('u1', 'u-aa', { isUndo: true }), item('solo', 'r-solo')])
        const loaded = await load()
        const root = await mountUndo(loaded)

        expect(allById(root, 'manager-node-undo-reply')).toHaveLength(0)
        expect(allById(root, 'manager-node-undo-run')).toHaveLength(0)
        expect(allById(root, 'manager-node-undo-row')).toHaveLength(3)
        expect(allById(root, 'manager-node-undo-button')).toHaveLength(3)
    })

    test('(NR) the list is read again after an Undo finishes, and a row with no live effect then reads Undone', async () => {
        listing([item('s1', null)])
        const loaded = await load()
        const root = await mountUndo(loaded)
        expect(engine.listFolderUndo).toHaveBeenCalledTimes(1)

        listing([item('s1', null, { undoable: 'no-live-effect' })])
        byId(root, 'manager-node-undo-button')?.click()
        await settle()
        loaded.svelte.flushSync()

        expect(engine.listFolderUndo).toHaveBeenCalledTimes(2)
        expect(byId(root, 'manager-node-undo-button')).toBeNull()
        expect(byId(root, 'manager-node-undo-status')?.textContent).toBe(loaded.language.utility.manager.nodeUndoUndone)
    })

    test('(NR) a row with no copy or an unreadable copy has no Undo and says why', async () => {
        listing([item('n1', null, { undoable: 'no-copy' }), item('n2', null, { undoable: 'copy-unreadable' })])
        const loaded = await load()
        const root = await mountUndo(loaded)

        expect(allById(root, 'manager-node-undo-button')).toHaveLength(0)
        expect(allById(root, 'manager-node-undo-status').map((node) => node.textContent)).toEqual([
            loaded.language.utility.manager.nodeUndoNoCopy,
            loaded.language.utility.workspaces.folderUndoCopyUnreadable,
        ])
    })

    test('(NR) a disabled journal or an empty listing renders no list, and a bad id lists nothing', async () => {
        engine.listFolderUndo.mockResolvedValue({ status: 'disabled', items: [], hiddenOtherFolder: 0 })
        const loaded = await load()
        const off = await mountUndo(loaded)
        expect(byId(off, 'manager-node-undo-list')).toBeNull()

        listing([])
        const empty = await mountUndo(loaded)
        expect(byId(empty, 'manager-node-undo-list')).toBeNull()

        engine.listFolderUndo.mockClear()
        listing([item('s1', null)])
        const bad = await mountUndo(loaded, { id: 'not-a-uuid' })
        expect(byId(bad, 'manager-node-undo-list')).toBeNull()
        expect(engine.listFolderUndo).not.toHaveBeenCalled()
    })

    test('(NR) a busy detail disables every Undo and starts nothing', async () => {
        listing([item('s1', null), item('g1', 'r-a'), item('g2', 'r-a')])
        const loaded = await load()
        const root = await mountUndo(loaded, { disabled: true })

        expect(allById(root, 'manager-node-undo-button').every((button) => button.disabled)).toBe(true)
        expect(allById(root, 'manager-node-undo-reply').every((button) => button.disabled)).toBe(true)
        allById(root, 'manager-node-undo-button')[0].click()
        await settle()
        expect(engine.precheckFolderUndo).not.toHaveBeenCalled()
    })
})

describe('scheduled runs in the list', () => {
    const RUN = schedRunId('schedule-1', '09:00', 1_700_000_000_000)

    test('(NR) a scheduled group has one label and Undo this run, which asks the pre-check for the run', async () => {
        listing([item('g1', RUN), item('g2', RUN)])
        const loaded = await load()
        const root = await mountUndo(loaded)

        const labels = allById(root, 'manager-node-undo-scheduled')
        expect(labels).toHaveLength(1)
        expect(labels[0].textContent).toBe(loaded.language.utility.manager.nodeUndoScheduledRun)
        expect(labels[0].getAttribute('data-part')).toBe('manager-node-undo-status')
        expect(labels[0].closest('[data-testid="manager-node-undo-row"]')).toBeNull()

        const reply = allById(root, 'manager-node-undo-reply')
        expect(reply).toHaveLength(1)
        expect(reply[0].textContent?.trim()).toBe(loaded.language.utility.manager.nodeUndoThisRun)
        reply[0].click()
        await settle()
        expect(engine.precheckFolderUndo).toHaveBeenLastCalledWith(WS, CANON, { kind: 'reply', run: RUN })
    })

    test('(NR) a one-item scheduled run is labelled and offers its step Undo only', async () => {
        listing([item('s1', RUN)])
        const loaded = await load()
        const root = await mountUndo(loaded)

        expect(allById(root, 'manager-node-undo-scheduled')).toHaveLength(1)
        expect(allById(root, 'manager-node-undo-reply')).toHaveLength(0)
        expect(allById(root, 'manager-node-undo-button')).toHaveLength(1)
    })

    test('(NR) a scheduled group with nothing left to undo is still labelled once and has no group button', async () => {
        listing([item('g1', RUN, { undoable: 'no-live-effect' }), item('g2', RUN, { undoable: 'no-live-effect' })])
        const loaded = await load()
        const root = await mountUndo(loaded)

        const labels = allById(root, 'manager-node-undo-scheduled')
        expect(labels).toHaveLength(1)
        expect(labels[0].textContent).toBe(loaded.language.utility.manager.nodeUndoScheduledRun)
        expect(allById(root, 'manager-node-undo-row')).toHaveLength(2)
        expect(allById(root, 'manager-node-undo-reply')).toHaveLength(0)
    })

    test('(NR) an attended group keeps Undo this reply, and neither it nor an Undo row is labelled', async () => {
        listing([item('g1', '0a1b2c'), item('g2', '0a1b2c'), item('s1', '3d4e5f'), item('u1', RUN, { isUndo: true })])
        const loaded = await load()
        const root = await mountUndo(loaded)

        expect(allById(root, 'manager-node-undo-reply').map((button) => button.textContent?.trim())).toEqual([
            loaded.language.utility.workspaces.folderUndoThisReply,
        ])
        expect(allById(root, 'manager-node-undo-scheduled')).toHaveLength(0)
    })

    test('(NR) a held run makes an open list read the journal again, past the notice\'s bound too', async () => {
        listing([item('s1', null)])
        const loaded = await load()
        const { holdRun, HELD_RUNS_MAX, resetHeldRunsForTests } = await import('src/ts/process/utility/schedules/heldRunChanges.svelte')
        const root = await mountUndo(loaded)
        expect(engine.listFolderUndo).toHaveBeenCalledTimes(1)
        const held = (run: string) => ({ run, assistantId: ID, text: 'changed files', name: '' })
        const relist = async () => {
            loaded.svelte.flushSync()
            await settle()
            loaded.svelte.flushSync()
        }

        listing([item('n1', RUN), item('s1', null)])
        holdRun(held(RUN))
        await relist()
        expect(engine.listFolderUndo).toHaveBeenCalledTimes(2)
        expect(allById(root, 'manager-node-undo-row')).toHaveLength(2)
        expect(allById(root, 'manager-node-undo-scheduled')).toHaveLength(1)

        for (let index = 1; index < HELD_RUNS_MAX; index++) {
            holdRun(held(`${RUN}-${index}`))
        }
        await relist()
        const before = engine.listFolderUndo.mock.calls.length
        holdRun(held(`${RUN}-past`))
        await relist()
        expect(engine.listFolderUndo).toHaveBeenCalledTimes(before + 1)
        resetHeldRunsForTests()
    })
})

describe('U-T3 the list is mounted only while the workspace switch is on', () => {
    test('(NR) off: the section shows no Undo list and the journal is not read; on: the list shows', async () => {
        let switchOn = false
        const loaded = await load()
        const node = await import('src/ts/process/mcp/folder/folderBackendNode')
        const storage = await import('src/ts/storage/nodeStorage')
        const mode = await import('src/ts/storage/pageStorageMode')
        const parent = (await import('../ManagerAssistantNodeWorkspace.svelte')).default
        mode.setPageStorageMode({ kind: 'store2' })
        Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
        node.setNodeFolderSourceForTests({
            origin: 'http://h',
            authHeader: async () => 't',
            fetch: async (url, init) => {
                if (init.method === 'GET' || !url.includes('/fs/')) {
                    return new Response(JSON.stringify({ root: true, maxBytes: 1, maxFiles: 1, folders: [{ id: ID, on: switchOn, files: 0, bytes: 0 }], unknown: [] }))
                }
                return new Response('{}', { status: 404 })
            },
        })
        storage.setNodeCapsSourceForTests({ fetch: async () => new Response(JSON.stringify({ workspace: 1, now: Date.now() })), authHeader: async () => 't' })
        try {
            listing([item('s1', null)])
            const mountParent = async (): Promise<HTMLElement> => {
                const target = document.createElement('div')
                document.body.appendChild(target)
                const instance = loaded.svelte.mount(parent, { target, props: { id: ID } })
                mounted.push(() => {
                    loaded.svelte.unmount(instance)
                    target.remove()
                })
                loaded.svelte.flushSync()
                await new Promise((resolve) => setTimeout(resolve, 30))
                loaded.svelte.flushSync()
                return target
            }

            const off = await mountParent()
            expect(byId(off, 'manager-node-workspace-switch')).not.toBeNull()
            expect(byId(off, 'manager-node-undo')).toBeNull()
            expect(engine.listFolderUndo).not.toHaveBeenCalled()

            switchOn = true
            const on = await mountParent()
            expect(byId(on, 'manager-node-undo')).not.toBeNull()
            expect(engine.listFolderUndo).toHaveBeenCalledWith(WS, CANON)
        } finally {
            node.setNodeFolderSourceForTests()
            storage.setNodeCapsSourceForTests()
            Reflect.deleteProperty(globalThis, '__NODE__')
            mode.resetPageStorageModeForTests()
        }
    }, 60_000)
})
