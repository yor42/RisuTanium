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
import { installFolderWire, readManyFrame, type FolderWire } from '../folder/tests/folderWire'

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
