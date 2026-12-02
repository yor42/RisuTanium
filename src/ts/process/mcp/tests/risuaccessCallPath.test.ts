/**
 * A mutating `internal:risuai` call on the production path: `callMCPTool` runs the gate and hands the very same
 * arguments object to the real `RisuAccessClient`, and `callMCPToolByUser` (the Playground) marks its arguments
 * as the user's own call. Drives the real `mcp.ts`, gate, client and handlers; the approval dialog is a double
 * and the network MCP client is replaced by a bare fake. Nothing here says anything about a native backend.
 *
 * Titles beginning "guard:" pin behaviour that passes before and after the change; "new-rule" rows test a
 * rule that did not exist before.
 */
import { describe, test, expect, vi, beforeEach } from 'vitest'
import type { Database } from '../../../storage/database.svelte'
import '../../../polyfill'

const h = vi.hoisted(() => ({
    asked: 0,
    /** Runs while the approval is open, with the arguments object the call carries. */
    during: null as null | (() => void),
    /** The gate answers null without recording an approval (a lost record). */
    skipGate: false,
    /** The write planner the gate loads throws instead of planning. */
    planFails: false,
    marks: [] as string[],
}))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('katex', () => ({}))
vi.mock('src/ts/lite', () => ({}))
vi.mock('../../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../../storage/characterSaveMarks', () => ({ markCharacterForSave: (id: string) => { h.marks.push(id) } }))

vi.mock('../../../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} }, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    }
})

vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async () => { h.asked++; h.during?.(); return 'once' }),
}))

vi.mock('../toolAuthorize', async (importOriginal) => {
    const orig = await importOriginal<typeof import('../toolAuthorize')>()
    return { ...orig, authorizeToolCall: (...args: Parameters<typeof orig.authorizeToolCall>) => h.skipGate ? Promise.resolve(null) : orig.authorizeToolCall(...args) }
})

vi.mock('../risuaccess/writePlan', async (importOriginal) => {
    const orig = await importOriginal<typeof import('../risuaccess/writePlan')>()
    return {
        ...orig,
        planRisuaccessWrite: (...args: Parameters<typeof orig.planRisuaccessWrite>) => {
            if (h.planFails) {
                throw new Error('planner unavailable')
            }
            return orig.planRisuaccessWrite(...args)
        },
    }
})

vi.mock('../../../alert', () => ({
    alertError: vi.fn(), alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true), alertClear: vi.fn(), alertModuleSelect: vi.fn(async () => -1), alertWait: vi.fn(),
}))

vi.mock('../../../globalApi.svelte', () => ({
    fetchNative: vi.fn(), globalFetch: vi.fn(async () => ({ ok: false, data: {} })), addFetchLog: vi.fn(), textifyReadableStream: vi.fn(),
    readImage: vi.fn(), aiWatermarkingLawApplies: vi.fn(() => false), getFileSrc: vi.fn(async () => ''),
    forageStorage: { keys: vi.fn(async () => []), getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) },
    AppendableBuffer: class {}, LocalWriter: class {}, VirtualWriter: class {}, downloadFile: vi.fn(), saveAsset: vi.fn(async () => ''),
}))

vi.mock('../../../tokenizer', () => ({
    ChatTokenizer: class { constructor(_a: number, _b: string) {} async tokenizeChat() { return 1 } },
    tokenize: vi.fn(async (s: string) => (s?.length ?? 0)), tokenizeNum: vi.fn(async () => [] as number[]),
}))

vi.mock('../../../characters', () => ({ createBlankChar: vi.fn(() => ({ name: '', chaId: '' })), getCharImage: vi.fn() }))
vi.mock('../../command', () => ({ processMultiCommand: vi.fn(async () => {}) }))
vi.mock('../../files/inlays', () => ({
    getInlayAsset: vi.fn(), getInlayAssetBlob: vi.fn(async () => undefined), writeInlayImage: vi.fn(async () => 'x'), supportsInlayImage: vi.fn(() => false),
}))
vi.mock('../../../media', () => ({ compressImage: vi.fn(async (v: unknown) => v) }))
vi.mock('../../tts', () => ({ sayTTS: vi.fn() }))
vi.mock('../../../plugins/plugins.svelte', () => ({
    pluginV2: {
        editdisplay: new Set(), editoutput: new Set(), editprocess: new Set(), editinput: new Set(), chatOutput: new Set(),
        replacerbeforeRequest: new Set(), replacerafterRequest: new Set(), providers: new Map(),
    },
    pluginProcess: vi.fn(),
}))
vi.mock('../../transformers', () => ({ runTransformers: vi.fn(), runImageEmbedding: vi.fn() }))
// The parser registers a module-level effect on import; nothing in a risuaccess write reads it.
vi.mock('../../../parser/parser.svelte', () => ({ ParseMarkdown: vi.fn(async (text: string) => text), parseMarkdownSafe: vi.fn((text: string) => text) }))

vi.mock('../../../util', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../util')>()),
    sleep: async () => {},
}))

vi.mock('../../../storage/database.svelte', async () => {
    const stores = await import('../../../stores.svelte')
    const { get } = await import('svelte/store')
    const state = stores.DBState as unknown as { db: { characters?: Array<{ chatPage: number, chats?: unknown[] }> } }
    const getCurrentCharacter = () => state.db.characters?.[get(stores.selectedCharID)]
    return {
        appVer: '0.0.0', presetTemplate: {}, changeToPreset: vi.fn(), setCurrentChat: vi.fn(), setDatabase: vi.fn(),
        getDatabase: vi.fn(() => state.db), getCurrentCharacter: vi.fn(getCurrentCharacter),
        getCurrentChat: vi.fn(() => { const c = getCurrentCharacter(); return c?.chats?.[c.chatPage] }),
    }
})

vi.mock('../mcplib', async (importOriginal) => {
    const orig = await importOriginal<Record<string, unknown>>()
    class FakeMCPClient {
        url: string
        serverInfo = { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '1' } }
        destroyedFlag = false
        onDestroy: (() => void) | null = null
        registerRefreshToken: unknown = null
        getRefreshToken: unknown = null
        constructor(url: string) { this.url = url }
        async checkHandshake() { return this.serverInfo }
        async getToolList() { return [] }
        async callTool() { return [] }
        destroy() { this.destroyedFlag = true }
    }
    return { ...orig, MCPClient: FakeMCPClient }
})

const URL = 'internal:risuai'

type Mcp = typeof import('../mcp')
let mcp: Mcp
let db: { characters: Array<Record<string, unknown>>, modules: unknown[], enabledModules: string[] }

// The modules are imported once for the whole file: the gate and the client must share one approvalBinding
// instance, or the gate's approval record never reaches the client and the args binding is not exercised.
beforeEach(async () => {
    h.asked = 0
    h.during = null
    h.skipGate = false
    h.planFails = false
    h.marks.length = 0
    const stores = await import('../../../stores.svelte')
    db = {
        characters: [{
            chaId: 'c1', name: 'Alice', type: 'character', desc: 'old', chatPage: 0,
            chats: [{ id: 'chat', message: [], note: '', name: '', localLore: [] }],
            globalLore: [], customscript: [], additionalAssets: [], triggerscript: [],
        }],
        modules: [],
        enabledModules: [],
    }
    ;(stores.DBState as unknown as { db: Database }).db = db as unknown as Database
    mcp = await import('../mcp')
}, 60_000)

const textOf = (result: Array<{ type: string, text?: string }>) => result.map((part) => part.text ?? '').join('\n')

describe('the model-driven path', () => {
    test('R13-p2 guard: an approved, unchanged call writes and the result is no Error', async () => {
        const result = await mcp.callMCPTool('risu-set-character-info', { id: 'c1', data: { description: 'written' } }, { mcpURL: URL })

        expect(h.asked).toBe(1)
        expect(textOf(result)).not.toMatch(/^Error/)
        expect(db.characters[0].desc).toBe('written')
    })

    test('R13-p: arguments changed while the approval is open write nothing', async () => {
        const args = { id: 'c1', data: { description: 'approved' } }
        h.during = () => { args.data.description = 'mutated' }

        const result = await mcp.callMCPTool('risu-set-character-info', args, { mcpURL: URL })

        expect(textOf(result)).toMatch(/^Error: the target changed/)
        expect(db.characters[0].desc).toBe('old')
        expect(h.marks).toEqual([])
    })

    test('R13-q: a lost approval record refuses the write (new-rule)', async () => {
        h.skipGate = true

        const result = await mcp.callMCPTool('risu-set-character-info', { id: 'c1', data: { description: 'x' } }, { mcpURL: URL })

        expect(textOf(result)).toMatch(/^Error: this change was not approved/)
        expect(db.characters[0].desc).toBe('old')
    })

    test('R13-r: a planner that cannot be loaded or run gives no plain prompt and no write (new-rule)', async () => {
        h.planFails = true
        const args = { id: 'c1', data: { description: 'x' } }

        const outcome = await mcp.callMCPTool('risu-set-character-info', args, { mcpURL: URL }).then((result) => result, () => 'rejected' as const)

        expect(outcome).not.toBeNull()
        expect(h.asked).toBe(0)
        expect(db.characters[0].desc).toBe('old')

        const { RisuAccessClient } = await import('../risuaccess')
        const direct = textOf(await new RisuAccessClient().callTool('risu-set-character-info', args))

        expect(direct).toMatch(/^Error: this change was not approved/)
        expect(db.characters[0].desc).toBe('old')
        expect(h.marks).toEqual([])
    })
})

describe('the Playground path', () => {
    test('G6 guard: a user call writes and asks nothing', async () => {
        const result = await mcp.callMCPToolByUser(URL, 'risu-set-character-info', { id: 'c1', data: { name: 'x' } })

        expect(h.asked).toBe(0)
        expect(textOf(result)).not.toMatch(/^Error/)
        expect(db.characters[0].name).toBe('x')
    })
})
