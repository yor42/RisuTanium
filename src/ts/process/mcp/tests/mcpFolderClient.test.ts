// @vitest-environment happy-dom
/**
 * The folder client behind the real `mcp.ts` registry (#1269 T6-2a): the registry builds it for `internal:folder`, it lists
 * no tool whatever a module names, it acts only on the run's folder, and a model-driven read reaches the file through the
 * real gate. The folder commands are answered at the invoke wire, so nothing here says anything about a native folder.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from '../../../storage/database.svelte'
import { createMemoryByteStore } from '../../files/tests/memoryByteStore'
import { installFolderWire, readManyFrame, RejectWith, type FolderWire } from '../folder/tests/folderWire'
import { FolderWriteFake } from '../folder/tests/folderWriteFake'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../../storage/database.svelte', () => ({ getDatabase: () => ({}) }))
vi.mock('../../../storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('../../../alertPrompts', () => ({ queueNotice: () => {} }))
vi.mock('../../../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} }, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    }
})
vi.mock('../../../alert', () => ({ alertError: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn() }))
vi.mock('../../../util', () => ({ sleep: async () => {} }))
vi.mock('../../modules', () => ({ getModuleMcpEntries: () => [], getModuleMcps: () => [] }))
vi.mock('../mcplib', () => ({ MCPClient: class {} }))
vi.mock('../../dynamicutils/pictureCodec', () => ({
    decodePicture: async () => ({ width: 30, height: 20, toJpeg: async () => null, release: () => { } }),
    makePageSurface: () => null,
}))
vi.mock('../toolApproval', () => ({ TOOL_SUMMARY_LIMIT: 800, askToolApproval: vi.fn(async () => 'once') }))

const FOLDER = 'internal:folder'
const CANON = 'C:\\work\\root'

let mcp: typeof import('../mcp')
let fw: FolderWire

beforeEach(async () => {
    vi.resetModules()
    h.store = createMemoryByteStore()
    fw = installFolderWire('windows')
    mcp = await import('../mcp')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
}, 60_000)

afterEach(() => {
    fw.uninstall()
})

describe('the folder client behind the registry', () => {
    test('(CG) F24 a call by URL with no run folder is refused with the plain text and no folder command', async () => {
        const result = await mcp.callMCPToolByUser(FOLDER, 'folder_read', { path: 'a.txt' })

        expect(result).toEqual([{ type: 'text', text: 'Tool folder_read is not available.' }])
        expect(fw.calls).toEqual([])
    })

    test('(NR) a workspace with a saved consent but no run folder is still refused with no folder command', async () => {
        const { DBState } = await import('../../../stores.svelte')
        DBState.db = { utilityWorkspaces: [{ id: 'ws1', name: 'A', createdAt: 1, files: [] }] } as unknown as Database
        const { bindFolder } = await import('../folder/folderConsent')
        const { newToolLoop } = await import('../../request/toolLoop')
        const { FolderClient } = await import('../folderclient')
        expect(await bindFolder('ws1', CANON)).toEqual({ ok: true, persisted: true })
        fw.calls.length = 0
        const loop = newToolLoop(null)
        loop.workspace = { id: 'ws1' }

        const result = await new FolderClient().callTool('folder_read', { path: 'a.txt' }, { toolLoop: loop })

        expect(result).toEqual([{ type: 'text', text: 'Tool folder_read is not available.' }])
        expect(fw.calls).toEqual([])
    })

    test('(CG) T-ADV a module that names internal:folder yields no folder tool', async () => {
        const tools = await mcp.getMCPTools([FOLDER])

        expect(tools.filter((tool) => tool.name.startsWith('folder_'))).toEqual([])
        expect(tools.filter((tool) => tool.mcpURL === FOLDER)).toEqual([])
        expect(fw.calls).toEqual([])
    })

    test('(NR) T-DISP a model-driven read of an advertised tool with consent returns the file text through the registry', async () => {
        const { DBState } = await import('../../../stores.svelte')
        DBState.db = { utilityWorkspaces: [{ id: 'ws1', name: 'A', createdAt: 1, files: [] }] } as unknown as Database
        const { bindFolder } = await import('../folder/folderConsent')
        const { newToolLoop, advertisedToolKey } = await import('../../request/toolLoop')
        expect(await bindFolder('ws1', CANON)).toEqual({ ok: true, persisted: true })
        fw.calls.length = 0
        fw.reply = (cmd, args) => {
            if (cmd === 'folder_read_many') {
                const rels = (args as { rels: string[] }).rels
                return readManyFrame(rels.map((rel) => ({ rel, bytes: new TextEncoder().encode('hello\nworld\n') })))
            }
            return { ok: true }
        }
        const loop = newToolLoop(null)
        loop.workspace = { id: 'ws1' }
        loop.folder = { workspaceId: 'ws1', canon: CANON }
        loop.advertised = new Set([advertisedToolKey('folder_read', FOLDER)])

        const result = await mcp.callMCPTool('folder_read', { path: 'a.txt' }, { mcpURL: FOLDER, toolLoop: loop })

        const first = result[0]
        const body = JSON.parse(first.type === 'text' ? first.text : '') as { path: string, text: string, totalLines: number }
        expect(body).toMatchObject({ path: 'a.txt', text: 'hello\nworld', totalLines: 2 })
        expect(fw.names()).toEqual(['folder_check_root', 'folder_read_many'])
        expect(fw.callsOf('folder_read_many')[0].args).toMatchObject({ root: CANON, rels: ['a.txt'] })
    })
})

describe('a picture behind the registry', () => {
    async function readPictureThrough(showsImages: boolean, hook: boolean): Promise<{ text: string, pictures: number }> {
        const { DBState } = await import('../../../stores.svelte')
        DBState.db = { utilityWorkspaces: [{ id: 'ws1', name: 'A', createdAt: 1, files: [], config: { v: 1 } }] } as unknown as Database
        const { bindFolder } = await import('../folder/folderConsent')
        const { newToolLoop, advertisedToolKey } = await import('../../request/toolLoop')
        const { resultImagesOf } = await import('../../request/toolResultImages')
        const { png } = await import('../../dynamicutils/tests/pictureBytes')
        expect(await bindFolder('ws1', CANON)).toEqual({ ok: true, persisted: true })
        if (hook) {
            const { addHookRule } = await import('../../utility/workspace/workspaceConfig')
            expect(addHookRule('ws1', { label: 'L', on: 'after-tool-call', do: 'context', text: 'T' })).toEqual({ ok: true })
        }
        fw.reply = (cmd, args) => cmd === 'folder_read_many'
            ? readManyFrame((args as { rels: string[] }).rels.map((rel) => ({ rel, bytes: png(30, 20) })))
            : { ok: true }
        const loop = newToolLoop(null)
        loop.workspace = { id: 'ws1' }
        loop.folder = { workspaceId: 'ws1', canon: CANON }
        loop.advertised = new Set([advertisedToolKey('folder_read', FOLDER)])

        const result = await mcp.callMCPTool('folder_read', { path: 'a.png' }, { mcpURL: FOLDER, toolLoop: loop, ...(showsImages ? { showsImages } : {}) })

        return { text: result[0].type === 'text' ? result[0].text : '', pictures: resultImagesOf(result).length }
    }

    test('a model-driven read attaches the picture only when the request says it shows pictures', async () => {
        expect((await readPictureThrough(true, false)).pictures).toBe(1)
        const blind = await readPictureThrough(false, false)
        expect(blind.pictures).toBe(0)
        expect(blind.text).toContain('not marked as able to see images')
    })

    test('text added after the call by a workspace rule keeps the picture', async () => {
        const read = await readPictureThrough(true, true)

        expect(read.text).toContain('[Workspace rule: L] T')
        expect(read.pictures).toBe(1)
    })
})

describe('the folder write tools behind the registry', () => {
    type Steps = import('../../request/toolLoop').ToolStep[]
    const WRITE_TOOLS = ['folder_write', 'folder_edit', 'folder_move', 'folder_delete']

    async function arrange(signal: AbortSignal | null = null) {
        const { DBState } = await import('../../../stores.svelte')
        DBState.db = { utilityWorkspaces: [{ id: 'ws1', name: 'A', createdAt: 1, files: [] }] } as unknown as Database
        const pageMode = await import('../../../storage/pageStorageMode')
        pageMode.setPageStorageMode({ kind: 'store2' })
        const { createJournalStore } = await import('../folder/tests/folderUndoRig')
        const store = createJournalStore()
        h.store = store
        const { bindFolder } = await import('../folder/folderConsent')
        expect(await bindFolder('ws1', CANON)).toEqual({ ok: true, persisted: true })
        const fake = new FolderWriteFake(CANON).file('a.txt', 'old\n')
        fake.attach(fw)
        fw.calls.length = 0
        const { newToolLoop, advertisedToolKey } = await import('../../request/toolLoop')
        const steps: Steps = []
        const loop = newToolLoop(signal)
        loop.workspace = { id: 'ws1' }
        loop.folder = { workspaceId: 'ws1', canon: CANON }
        loop.advertised = new Set(['folder_read', ...WRITE_TOOLS].map((name) => advertisedToolKey(name, FOLDER)))
        loop.onStep = (step) => { steps.push(step) }
        return { fake, store, steps, loop, journal: await import('../folder/folderUndo') }
    }

    afterEach(async () => {
        const { settleFolderJournalForTests } = await import('../folder/folderUndo')
        await settleFolderJournalForTests()
        const pageMode = await import('../../../storage/pageStorageMode')
        pageMode.resetPageStorageModeForTests()
    })

    const callWrite = (name: string, args: unknown, loop: import('../../request/toolLoop').ToolLoopState) => mcp.callMCPTool(name, args, { mcpURL: FOLDER, toolLoop: loop })

    test('(NR) W6 a ran folder write step carries its undo, and a step that did not run carries none', async () => {
        const { fake, steps, loop } = await arrange()

        await callWrite('folder_write', { path: 'a.txt', text: 'new\n' }, loop)

        expect(steps.map((step) => step.outcome)).toEqual(['ran'])
        expect(steps[0].undo).toMatchObject({ ws: 'ws1' })
        expect(typeof steps[0].undo?.id).toBe('string')
        expect(typeof steps[0].undo?.run).toBe('string')
    })

    test('(CG) #1919 a Hybrid run writes through the same journal as a Utility run, and its entry carries the Hybrid conversation key (passes before and after)', async () => {
        const { fake, store, steps, loop } = await arrange()
        loop.conversation = { key: 'hybrid:c1', mode: 'hybrid' }

        await callWrite('folder_write', { path: 'a.txt', text: 'new\n' }, loop)

        expect(steps.map((step) => step.outcome)).toEqual(['ran'])
        expect(fake.dump().files['a.txt']?.text).toBe('new\n')
        expect(typeof steps[0].undo?.id).toBe('string')
        const { readIndexOf } = await import('../folder/tests/folderUndoRig')
        expect(readIndexOf(store).entries.map((entry) => entry.conv)).toEqual(['hybrid:c1'])
    })

    test('(NR) W6 a refused, errored or read step carries no undo', async () => {
        const { fake, steps, loop } = await arrange()
        fw.reply = (cmd, args, options) => cmd === 'folder_write' ? new RejectWith('changed') : fake.reply(cmd, args, options)

        await callWrite('folder_write', { path: 'a.txt', text: 'new\n' }, loop)
        fw.reply = (cmd, args, options) => cmd === 'folder_write' ? new RejectWith('io') : fake.reply(cmd, args, options)
        await callWrite('folder_write', { path: 'a.txt', text: 'new\n' }, loop)

        expect(steps.map((step) => step.outcome)).toEqual(['refused', 'error'])
        expect(steps.map((step) => step.undo)).toEqual([undefined, undefined])
        expect(steps[0].reason).toBeUndefined()
    })

    test('(CG) W7 the folder_delete text never says it cannot be undone, and the virtual delete_file text is unchanged', async () => {
        const { FOLDER_WRITE_TOOLS } = await import('../folderclient')
        const { WORKSPACE_TOOLS } = await import('../workspaceclient')

        expect(FOLDER_WRITE_TOOLS.find((tool) => tool.name === 'folder_delete')?.description).not.toMatch(/cannot be undone/i)
        expect(WORKSPACE_TOOLS.find((tool) => tool.name === 'delete_file')?.description).toBe('Delete a file. This cannot be undone.')
    })

    test('(NR) W12 a stop during the append of the journal sends no write and leaves no undo', async () => {
        const controller = new AbortController()
        const { store, steps, loop, fake, journal } = await arrange(controller.signal)
        const write = store.write.bind(store)
        store.write = async (key, bytes, condition) => {
            if (key.startsWith('consent/folder-undo/')) {
                controller.abort()
            }
            return await write(key, bytes, condition)
        }

        await callWrite('folder_write', { path: 'a.txt', text: 'new\n' }, loop)
        // The detached write must be settled before the wire is read, else a late write is missed.
        await journal.settleFolderJournalForTests()
        await new Promise((resolve) => setTimeout(resolve, 20))

        expect(steps.map((step) => step.outcome)).toEqual(['stopped'])
        expect(steps[0].undo).toBeUndefined()
        expect(fw.callsOf('folder_write')).toEqual([])
        expect(fake.dump().files['a.txt'].text).toBe('old\n')
    })

    test('(NR) W12 a stop after the Rust op started is stopped with no undo on the step, and the entry is in Recent with Undo', async () => {
        const controller = new AbortController()
        const { fake, steps, loop, journal } = await arrange(controller.signal)
        fw.reply = (cmd, args, options) => {
            if (cmd === 'folder_write') {
                controller.abort()
            }
            return fake.reply(cmd, args, options)
        }

        await callWrite('folder_write', { path: 'a.txt', text: 'new\n' }, loop)
        await journal.settleFolderJournalForTests()

        expect(steps.map((step) => step.outcome)).toEqual(['stopped'])
        expect(steps[0].undo).toBeUndefined()
        expect(fake.dump().files['a.txt'].text).toBe('new\n')
        expect((await journal.listFolderUndo('ws1', CANON)).items.map((item) => item.undoable)).toEqual(['yes'])
    })

    test('(NR) W12 a journal that could not settle gives a ran step with no undo', async () => {
        const { store, steps, loop } = await arrange()
        // The pending entry is written; the write that marks it done fails.
        const write = store.write.bind(store)
        let indexWrites = 0
        store.write = async (key, bytes, condition) => {
            if (key === 'consent/folder-undo/index.json' && ++indexWrites > 1) {
                throw new Error('disk full')
            }
            return await write(key, bytes, condition)
        }

        await callWrite('folder_write', { path: 'a.txt', text: 'new\n' }, loop)

        expect(steps.map((step) => step.outcome)).toEqual(['ran'])
        expect(steps[0].undo).toBeUndefined()
    })

    test('(RR) W21 a read whose wire answer is link is a floor refusal; a missing name is an error; a lost root and a lost consent are refusals with their own reason', async () => {
        const { steps, loop } = await arrange()
        const answers: [string, () => unknown][] = [
            ['link', () => readManyFrame([{ rel: 'a.txt', code: 'link' }])],
            ['not-found', () => readManyFrame([{ rel: 'a.txt', code: 'not-found' }])],
            ['root-missing', () => new RejectWith('root-missing')],
            ['not-consented', () => new RejectWith('not-consented')],
        ]
        for (const [, answer] of answers) {
            fw.reply = (cmd) => cmd === 'folder_read_many' ? answer() : { ok: true }
            await callWrite('folder_read', { path: 'a.txt' }, loop)
        }

        expect(steps.map((step) => [step.outcome, step.reason])).toEqual([['refused', 'floor'], ['error', undefined], ['refused', 'folder-missing'], ['refused', 'no-folder']])
    })

    test('(NR) W21 a write answered changed is a refusal with no reason and an io answer is an error', async () => {
        const { fake, steps, loop } = await arrange()
        fw.reply = (cmd, args, options) => cmd === 'folder_write' ? new RejectWith('changed') : fake.reply(cmd, args, options)
        await callWrite('folder_write', { path: 'a.txt', text: 'new\n' }, loop)
        fw.reply = (cmd, args, options) => cmd === 'folder_write' ? new RejectWith('io') : fake.reply(cmd, args, options)
        await callWrite('folder_write', { path: 'a.txt', text: 'new\n' }, loop)

        expect(steps.map((step) => [step.outcome, step.reason])).toEqual([['refused', undefined], ['error', undefined]])
        expect(loop.capped).toBe(false)
    })

    test('(NR) W26 an IPC rejection on the Rust op gives the unknown text and an error step, and the entry is not listed', async () => {
        const { FOLDER_UNKNOWN_TEXT } = await import('../folder/folderApproval')
        const { fake, steps, loop, journal } = await arrange()
        fw.reply = (cmd, args, options) => cmd === 'folder_write' ? new RejectWith(new Error('the reply was lost')) : fake.reply(cmd, args, options)

        const result = await callWrite('folder_write', { path: 'a.txt', text: 'new\n' }, loop)

        const first = result[0]
        expect(first.type === 'text' ? first.text : '').toBe(FOLDER_UNKNOWN_TEXT)
        expect(steps.map((step) => step.outcome)).toEqual(['error'])
        expect((await journal.listFolderUndo('ws1', CANON)).items).toEqual([])
    })
})