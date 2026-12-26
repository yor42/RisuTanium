// @vitest-environment node
/**
 * A module's program end to end: the page's own `mcp.ts`, `modules`, admission and link against the real
 * `server/node/server.cjs` and the synthetic MCP program of `mcp/tests/fixtures/syntheticMcpServer.cjs`, with no
 * schedule runner paired. They protect: a module program starts only after a yes on this server, with the setting on,
 * and it ends with the last page and with a restore.
 *
 * MOCKED: the platform flags, the dialog's answer, the approvals' byte store (the audit's), the data the module list is
 * read from and the network modules the page code imports.
 */
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { writable } from 'svelte/store'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import { startNodeServer, type NodeServerFixture } from 'src/ts/storage/tests/nodeServerFixture'
import { FAST_RUNNER_POLL } from 'src/ts/storage/tests/nodeScheduleKeys'
import type { Database } from '../../storage/database.svelte'
import type { ByteStore } from '../../storage/store/contract'
import { createMemoryByteStore } from '../files/tests/memoryByteStore'

//#region module mocks

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    prompts: [] as string[],
    choice: 'remember',
}))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../platform', () => ({ isTauri: false, isNodeServer: true }))
vi.mock('../../storage/characterSaveMarks', () => ({ markCharacterForSave: () => {} }))
vi.mock('../../storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('../../stores.svelte', () => {
    const state = { db: {} as unknown as Database }
    return {
        DBState: state, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    }
})
vi.mock('../mcp/toolApproval', () => ({ TOOL_SUMMARY_LIMIT: 800, askToolApproval: vi.fn(async () => 'once') }))
vi.mock('../../alert', () => ({
    alertError: vi.fn(), alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(),
    alertStdioConsent: vi.fn(async (view: { details: string, question: string }) => {
        h.prompts.push(`${view.details}\n\n${view.question}`)
        return h.choice
    }),
    alertConfirm: vi.fn(async () => true),
    alertClear: vi.fn(), alertModuleSelect: vi.fn(async () => -1), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(), waitUnreadNotice: vi.fn(async () => {}),
}))
vi.mock('../../globalApi.svelte', () => ({
    fetchNative: vi.fn(), globalFetch: vi.fn(async () => ({ ok: true, data: {} })), openURL: vi.fn(),
    addFetchLog: vi.fn(() => ({ success: true, response: '' })), fetchLogRedactor: () => (_field: string, text: string) => text,
    textifyReadableStream: vi.fn(), readImage: vi.fn(), aiWatermarkingLawApplies: vi.fn(() => false), getFileSrc: vi.fn(async () => ''),
    forageStorage: { keys: vi.fn(async () => []), getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) },
    AppendableBuffer: class {}, LocalWriter: class {}, VirtualWriter: class {}, downloadFile: vi.fn(), saveAsset: vi.fn(async () => ''),
}))
vi.mock('../../tokenizer', () => ({
    ChatTokenizer: class { constructor(_a: number, _b: string) {} async tokenizeChat() { return 1 } },
    tokenize: vi.fn(async (s: string) => (s?.length ?? 0)), tokenizeNum: vi.fn(async () => [] as number[]),
}))
vi.mock('../../characters', () => ({ createBlankChar: vi.fn(() => ({ name: '', chaId: '' })), getCharImage: vi.fn() }))
vi.mock('../command', () => ({ processMultiCommand: vi.fn(async () => {}) }))
vi.mock('../files/inlays', () => ({
    getInlayAsset: vi.fn(), getInlayAssetBlob: vi.fn(async () => undefined), writeInlayImage: vi.fn(async () => 'x'), supportsInlayImage: vi.fn(() => false),
}))
vi.mock('../../media', () => ({ compressImage: vi.fn(async (v: unknown) => v) }))
vi.mock('../tts', () => ({ sayTTS: vi.fn() }))
vi.mock('../../plugins/plugins.svelte', () => ({
    pluginV2: {
        editdisplay: new Set(), editoutput: new Set(), editprocess: new Set(), editinput: new Set(), chatOutput: new Set(),
        replacerbeforeRequest: new Set(), replacerafterRequest: new Set(), providers: new Map(),
    },
    pluginProcess: vi.fn(),
}))
vi.mock('../transformers', () => ({ runTransformers: vi.fn(async () => ({ generated_text: '' })), runImageEmbedding: vi.fn() }))
vi.mock('../../util', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../util')>()),
    sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
}))
vi.mock('../../storage/database.svelte', async () => {
    const stores = await import('../../stores.svelte')
    const state = stores.DBState as unknown as { db: { characters?: Array<{ chatPage: number, chats?: unknown[] }> } }
    const getCurrentCharacter = () => {
        let id = -1
        stores.selectedCharID.subscribe((v: number) => { id = v })()
        return state.db.characters?.[id]
    }
    const getCurrentChat = () => { const c = getCurrentCharacter(); return c?.chats?.[c.chatPage] }
    return {
        appVer: '0.0.0', presetTemplate: {}, changeToPreset: vi.fn(), setCurrentChat: vi.fn(), setDatabase: vi.fn(),
        getDatabase: vi.fn(() => state.db), getCurrentCharacter: vi.fn(getCurrentCharacter), getCurrentChat: vi.fn(getCurrentChat),
    }
})

//#endregion

const SERVER_PROGRAM = fileURLToPath(new URL('../mcp/tests/fixtures/syntheticMcpServer.cjs', import.meta.url))
const ON = { ...FAST_RUNNER_POLL, RISU_MCP_PROGRAMS: '1', RISU_MCP_PROGRAMS_GONE_MS: '5000' }

let fx: NodeServerFixture
let markers: string
const pids: number[] = []
let mcp: typeof import('../mcp/mcp')
let approval: typeof import('../mcp/stdioApproval')
let DBState: { db: Database }

function alive(pid: number): boolean {
    try {
        process.kill(pid, 0)
        return true
    } catch {
        return false
    }
}

async function until(what: () => boolean): Promise<void> {
    const deadline = Date.now() + 30_000
    while (!what()) {
        if (Date.now() > deadline) {
            throw new Error('timed out')
        }
        await new Promise((resolve) => setTimeout(resolve, 50))
    }
}

const specOf = (marker: string, args: string[] = []) => ({ command: 'node', args: [SERVER_PROGRAM, ...args], env: { SYN_MARKER: marker } })
const urlOf = (spec: ReturnType<typeof specOf>) => `stdio:${JSON.stringify(spec)}`

/** One selected character with one module that names `url`. */
async function install(url: string) {
    const stores = await import('../../stores.svelte')
    DBState = stores.DBState as unknown as { db: Database }
    DBState.db = {
        characters: [{
            chaId: 'c0', name: 'Char', type: 'character', chatPage: 0, triggerscript: [], modules: ['m1'],
            chats: [{ id: 'chat0', note: '', name: '', localLore: [], fmIndex: -1, message: [], scriptstate: {}, GLGlobalVariables: {}, modules: [] }],
            customscript: [], globalLore: [], lowLevelAccess: false, defaultVariables: '',
        }],
        enabledModules: [], modules: [{ id: 'm1', name: 'Mod One', description: '', mcp: { url } }],
        templateDefaultVariables: '', authRefreshes: [], personas: [], selectedPersona: 0, username: 'User',
    } as unknown as Database
    ;(stores.selectedCharID as unknown as ReturnType<typeof writable<number>>).set(0)
}

/** A fresh page of the server: its own page id and registry. */
async function newPage(url: string) {
    vi.resetModules()
    const storage = await import('../../storage/nodeStorage')
    storage.setNodeCapsSourceForTests({ url: `${fx.baseUrl}/api/caps`, authHeader: () => fx.authHeader() })
    const programs = await import('../mcp/nodePrograms')
    programs.setNodeProgramsSourceForTests({ url: `${fx.baseUrl}/api/mcp-programs`, authHeader: () => fx.authHeader() })
    mcp = await import('../mcp/mcp')
    approval = await import('../mcp/stdioApproval')
    await install(url)
}

/** The pids of the program behind `url`, taken from the running client. */
async function pidsOf(url: string): Promise<{ pid: number, childPid: number }> {
    const content = await mcp.callMCPTool('pids', {}, { mcpURL: url })
    const found = JSON.parse((content[0] as { text: string }).text) as { pid: number, childPid: number }
    pids.push(found.pid, found.childPid)
    return found
}

const destroyClients = () => {
    for (const client of Object.values(mcp.MCPs)) {
        client.destroy()
    }
}

beforeAll(async () => {
    Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
    markers = await mkdtemp(join(tmpdir(), 'risu-mcp-module-'))
    fx = await startNodeServer({ env: ON })
}, 60_000)

afterAll(async () => {
    for (const pid of pids) {
        if (alive(pid)) {
            process.kill(pid, 'SIGKILL')
        }
    }
    await fx?.stop()
    await rm(markers, { recursive: true, force: true })
    Reflect.deleteProperty(globalThis, '__NODE__')
})

beforeEach(() => {
    h.store = createMemoryByteStore()
    h.prompts.length = 0
    h.choice = 'remember'
})

describe('L7: a module program end to end', () => {
    test('one prompt, the tool is listed and answers, the tree ends with the last page and a second page is not asked', async () => {
        const url = urlOf(specOf(join(markers, 'l7'), ['l7-argument']))
        await newPage(url)

        const tools = await mcp.getMCPTools()

        expect(h.prompts).toHaveLength(1)
        expect(h.prompts[0]).toContain('"l7-argument"')
        expect(h.prompts[0]).toContain('"node"')
        expect(h.prompts[0]).toContain(JSON.stringify(join(markers, 'l7')))
        expect(tools.map((tool) => tool.name)).toContain('pids')
        const running = await pidsOf(url)

        destroyClients()
        await until(() => !alive(running.pid) && !alive(running.childPid))

        await newPage(url)
        h.prompts.length = 0
        expect((await mcp.getMCPTools()).map((tool) => tool.name)).toContain('pids')
        expect(h.prompts).toEqual([])
        await pidsOf(url)
        destroyClients()
    }, 90_000)
})

describe('L8: a module program that is refused', () => {
    test('(a) with the setting unset it is rejected with the text that names the setting, with no prompt and no process', async () => {
        const marker = join(markers, 'l8a')
        await fx.restart({ env: { ...FAST_RUNNER_POLL, RISU_MCP_PROGRAMS: '' } })
        await newPage(urlOf(specOf(marker)))

        await expect(mcp.getMCPTools()).rejects.toThrow(language.errors.mcpHostProgramsOff('Mod One'))

        expect(h.prompts).toEqual([])
        expect(existsSync(marker)).toBe(false)
        await fx.restart({ env: ON })
    }, 60_000)

    test('(b) a changed argument asks again, Decline starts nothing and a hand-written start is refused', async () => {
        const marker = join(markers, 'l8b')
        await newPage(urlOf(specOf(marker)))
        await mcp.getMCPTools()
        await until(() => existsSync(marker))
        await pidsOf(urlOf(specOf(marker)))
        destroyClients()
        await rm(marker)

        const changed = specOf(marker, ['changed'])
        await install(urlOf(changed))
        h.prompts.length = 0
        h.choice = 'decline'

        expect(await mcp.getMCPTools()).toEqual([])

        expect(h.prompts).toHaveLength(1)
        expect(h.prompts[0]).toContain('"changed"')
        expect(existsSync(marker)).toBe(false)
        const response = await fetch(`${fx.baseUrl}/api/mcp-programs/start`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'risu-auth': await fx.authHeader() },
            body: JSON.stringify({ page: 'hand', follower: 'f', owners: ['mod:m1'], command: 'node', args: changed.args, env: Object.entries(changed.env) }),
        })
        expect(response.status).toBe(403)
        expect(existsSync(marker)).toBe(false)
    }, 60_000)

    test('(c) a restore ends the program and the next listing asks again', async () => {
        const url = urlOf(specOf(join(markers, 'l8c')))
        await newPage(url)
        await mcp.getMCPTools()
        const running = await pidsOf(url)

        const cleared = await approval.clearWorkspaceStdioApprovalsForRestore()

        expect(cleared.ok).toBe(true)
        await until(() => !alive(running.pid) && !alive(running.childPid))
        await newPage(url)
        h.prompts.length = 0
        await mcp.getMCPTools()
        expect(h.prompts).toHaveLength(1)
        // Recorded so that the end of the file stops it: a server that is killed hard leaves its child running.
        await pidsOf(url)
        destroyClients()
    }, 60_000)
})

// Guards the hash the two sides agree on: the server's admission is the page's.
test('guard: the module\'s yes is kept for the hash of what the server starts', async () => {
    const spec = specOf(join(markers, 'hash'))
    await newPage(urlOf(spec))
    await mcp.getMCPTools()

    const hash = createHash('sha256').update(JSON.stringify(['risu-mcp-stdio/1', 'node', spec.args, Object.entries(spec.env)])).digest('hex')
    const response = await fetch(`${fx.baseUrl}/api/mcp-programs/approved`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'risu-auth': await fx.authHeader() },
        body: JSON.stringify({ page: 'hand', owners: ['mod:m1'], hash }),
    })

    expect(await response.json()).toEqual({ approved: true })
    await pidsOf(urlOf(spec))
    destroyClients()
}, 60_000)
