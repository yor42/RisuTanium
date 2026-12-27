/**
 * The programs of modules on a Node server page (`mcp.ts`, `stdioApproval.ts`, `nodePrograms.ts`, `stdioSpawn.ts`): the
 * server is asked whether it runs programs and for every yes, starts the program and carries its messages.
 *
 * Real: `mcp.ts`, `modules`, `chatOrigin`, the admission, `nodeCaps`, the link, the spawn body, `MCPClient` and the spec
 * parser. MOCKED: the platform, the sign-in, the prompt, the approvals' byte store, `sleep` (timers are faked) and the
 * server itself, a global `fetch` stub that plays `/api/caps` and the `/api/mcp-programs/*` routes. Nothing here says
 * anything about the real server: `mcpModuleNodeLive.svelte.test.ts` does.
 *
 * Tests whose title starts with `guard:` pass with or without the change and pin behaviour that must be preserved.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import { language } from 'src/lang'
import type { Database } from '../../storage/database.svelte'
import type { ByteStore } from '../../storage/store/contract'
import { createMemoryByteStore } from '../files/tests/memoryByteStore'
import '../../polyfill'

//#region module mocks

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    /** Prompt texts of the stdio consent, in order. */
    prompts: [] as string[],
    /** The answer of the next prompts; the last one repeats. */
    choices: ['remember'] as string[],
    typedUrl: '',
}))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../platform', () => ({ isTauri: false, isNodeServer: true }))
vi.mock('../../storage/nodeStorage', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../storage/nodeStorage')>()),
    nodeServerAuthHeader: async () => 'auth',
}))
vi.mock('../../storage/characterSaveMarks', () => ({ markCharacterForSave: () => {} }))
vi.mock('../../storage/store/appStore', () => ({ getAppStore: async () => h.store }))

vi.mock('../../stores.svelte', () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    }
})
vi.mock('../mcp/toolApproval', () => ({ TOOL_SUMMARY_LIMIT: 800, askToolApproval: vi.fn(async () => 'once') }))
vi.mock('../../alert', () => ({
    alertError: vi.fn(), alertToast: vi.fn(), alertInput: vi.fn(async () => h.typedUrl), alertNormal: vi.fn(),
    alertStdioConsent: vi.fn(async (view: { details: string, question: string }) => {
        h.prompts.push(`${view.details}\n\n${view.question}`)
        return h.choices.length > 1 ? h.choices.shift()! : h.choices[0]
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

//#region the server

type Sent = { route: string, body: Record<string, unknown> }

type FakeProgram = { n: number, queue: Array<{ n: number, text: string }>, over: boolean, wake: Array<() => void> }

/** The server: what it says about programs, every yes it holds, the programs it started and what it was asked. */
function fakeServer() {
    const calls: Sent[] = []
    const granted = new Set<string>()
    const programs: FakeProgram[] = []
    const server = {
        calls,
        granted,
        programs,
        /** The `mcpPrograms` field of the capabilities; undefined leaves the field out. */
        mcpPrograms: 1 as unknown,
        capsStatus: 200,
        capsReads: 0,
        /** The start answers this status and code instead. */
        refuseStart: null as null | { status: number, code: string },
        pong: true,
        initialize: true,
        /** Whether a tool call is answered. */
        answerCalls: true,
        /** A started program has already ended. */
        exitsAtOnce: false,
        /** A `follow` that waits for nothing is answered only after this settles. */
        holdChecks: null as null | Promise<void>,
        of: (route: string) => calls.filter((call) => call.route === route).map((call) => call.body),
        push(program: FakeProgram, message: object) {
            program.queue.push({ n: ++program.n, text: JSON.stringify(message) })
            for (const wake of program.wake.splice(0)) {
                wake()
            }
        },
        end(program: FakeProgram) {
            program.over = true
            for (const wake of program.wake.splice(0)) {
                wake()
            }
        },
        fetch: async (url: string, init: RequestInit): Promise<Response> => {
            const reply = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })
            if (url.endsWith('/api/caps')) {
                server.capsReads++
                return reply(server.mcpPrograms === undefined ? {} : { mcpPrograms: server.mcpPrograms }, server.capsStatus)
            }
            const route = url.slice(url.lastIndexOf('/') + 1)
            const body = JSON.parse(init.body as string) as Record<string, unknown>
            calls.push({ route, body })
            if (route === 'approved') {
                return reply({ approved: (body.owners as string[]).some((owner) => granted.has(`${owner} ${body.hash as string}`)) })
            }
            if (route === 'approve') {
                if (body.choice !== 'once') {
                    granted.add(`${body.owner as string} ${body.hash as string}`)
                }
                return reply({ ok: true })
            }
            if (route === 'restore-clear') {
                granted.clear()
                for (const program of programs) {
                    server.end(program)
                }
                return reply({ ok: true, removed: 0 })
            }
            if (route === 'start') {
                if (server.refuseStart !== null) {
                    return reply({ ok: false, code: server.refuseStart.code }, server.refuseStart.status)
                }
                programs.push({ n: 0, queue: [], over: server.exitsAtOnce, wake: [] })
                return reply({ program: String(programs.length - 1) })
            }
            if (route === 'stop') {
                return reply({ ok: true })
            }
            if (route === 'follow' && body.waitMs === 0 && server.holdChecks !== null) {
                await server.holdChecks
            }
            const program = programs[Number(body.program)]
            if (program === undefined || program.over) {
                return reply({ ok: false, code: 'gone' }, 404)
            }
            if (route === 'send') {
                const message = body.message as { id?: string, method?: string }
                if (message.id !== undefined) {
                    const id = message.id
                    if (message.method === 'ping' && server.pong) {
                        server.push(program, { jsonrpc: '2.0', id, result: {} })
                    }
                    else if (message.method === 'initialize' && server.initialize) {
                        server.push(program, { jsonrpc: '2.0', id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'synthetic', version: '1' } } })
                    }
                    else if (message.method === 'tools/list') {
                        server.push(program, { jsonrpc: '2.0', id, result: { tools: [{ name: 'echo', description: 'e', inputSchema: { type: 'object' } }] } })
                    }
                    else if (message.method === 'tools/call' && server.answerCalls) {
                        server.push(program, { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: 'ok' }] } })
                    }
                }
                return reply({ ok: true })
            }
            const after = body.after as number
            if ((body.waitMs as number) > 0 && !program.queue.some((item) => item.n > after)) {
                await new Promise<void>((resolve, reject) => {
                    program.wake.push(resolve)
                    setTimeout(resolve, body.waitMs as number)
                    init.signal?.addEventListener('abort', () => reject(new Error('aborted')))
                })
            }
            return reply({ messages: program.queue.filter((item) => item.n > after), ...(program.over ? { ended: true } : {}) })
        },
    }
    return server
}

//#endregion

//#region fixtures

type Fixture = Record<string, unknown>

let DBState: { db: Database }
let selectedCharID: ReturnType<typeof writable<number>>
let mcp: typeof import('../mcp/mcp')
let approval: typeof import('../mcp/stdioApproval')
let server: ReturnType<typeof fakeServer>
let lines: unknown[][]
const realTimeout = globalThis.setTimeout

/** A fresh page over the same server and the same approvals store. */
async function boot() {
    if (DBState) { DBState.db = {} as unknown as Database }
    vi.resetModules()
    const storage = await import('../../storage/nodeStorage')
    storage.setNodeCapsSourceForTests({ authHeader: async () => 'auth' })
    const stores = await import('../../stores.svelte')
    DBState = stores.DBState as unknown as { db: Database }
    selectedCharID = stores.selectedCharID as unknown as ReturnType<typeof writable<number>>
    mcp = await import('../mcp/mcp')
    approval = await import('../mcp/stdioApproval')
}

const SPEC = { command: 'npx', args: ['-y', '@x/ARGSECRET'], env: { KEY: 'VALUESECRET' } }
const urlOf = (spec: { command: string, args: string[], env?: Record<string, string> }) => `stdio:${JSON.stringify(spec)}`
const URL = urlOf(SPEC)
const mod = (id: string, name: string, url: string = URL) => ({ id, name, description: '', mcp: { url } })

/** One selected character with the given modules enabled. */
function install(modules: Fixture[]): void {
    DBState.db = {
        characters: [{
            chaId: 'c0', name: 'Char', type: 'character', chatPage: 0, triggerscript: [], modules: modules.map((m) => m.id as string),
            chats: [{ id: 'chat0', note: '', name: '', localLore: [], fmIndex: -1, message: [], scriptstate: {}, GLGlobalVariables: {}, modules: [] }],
            customscript: [], globalLore: [], lowLevelAccess: false, defaultVariables: '',
        }],
        enabledModules: [], modules, templateDefaultVariables: '', authRefreshes: [], personas: [], selectedPersona: 0, username: 'User',
    } as unknown as Database
    selectedCharID.set(0)
}

/** Lets a promise of the page end: faked timers move a little after each real turn. */
async function drive<T>(promise: Promise<T>, stepMs = 100): Promise<T> {
    let done = false
    void promise.then(() => { done = true }, () => { done = true })
    for (let turn = 0; !done; turn++) {
        if (turn > 3000) {
            throw new Error('the promise did not settle')
        }
        await new Promise((resolve) => realTimeout(resolve, 0))
        await vi.advanceTimersByTimeAsync(stepMs)
    }
    return await promise
}

async function turns(ms = 0) {
    for (let i = 0; i < 30; i++) {
        await new Promise((resolve) => realTimeout(resolve, 0))
        await vi.advanceTimersByTimeAsync(i === 0 ? ms : 0)
    }
}

const listTools = () => drive(mcp.getMCPTools())
const names = (tools: Array<{ name: string }>) => tools.map((t) => t.name)
const starts = () => server.of('start')
const failureOf = async (work: Promise<unknown>): Promise<string> => {
    const failed = await drive(work.then(() => null, (error: unknown) => error as Error))
    if (failed === null) {
        throw new Error('the work did not fail')
    }
    return failed.message
}

/** The clock moves as it does for a frozen tab: no timer runs. */
const freeze = (ms: number) => vi.setSystemTime(Date.now() + ms)

beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
    h.store = createMemoryByteStore()
    h.prompts.length = 0
    h.choices = ['remember']
    h.typedUrl = ''
    server = fakeServer()
    vi.stubGlobal('fetch', server.fetch)
    lines = []
    for (const level of ['log', 'warn', 'error'] as const) {
        vi.spyOn(console, level).mockImplementation((...args: unknown[]) => { lines.push(args) })
    }
    await boot()
})

afterEach(async () => {
    for (const client of Object.values(mcp.MCPs)) {
        client.destroy()
    }
    await turns()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    Reflect.deleteProperty(globalThis, '__NODE__')
})

//#endregion

describe('N7: a module program on a Node page with programs on', () => {
    test('(RR) its tool is listed', async () => {
        install([mod('m1', 'Mod One')])

        const tools = await listTools()

        expect(names(tools)).toEqual(['echo'])
    })
})

describe('N6: a Node server that does not run programs', () => {
    const TODAY = 'Failed to parse MCP JSON: Error: stdio MCPs are only supported in Local Version'

    test.each([
        ['no field', () => { server.mcpPrograms = undefined }],
        ['a field that is not a number', () => { server.mcpPrograms = true }],
        ['failed capabilities', () => { server.capsStatus = 500 }],
    ])('guard: %s keeps today\'s text, with no prompt and no program request', async (_label, arrange) => {
        arrange()
        install([mod('m1', 'Mod One')])

        expect(await failureOf(mcp.getMCPTools())).toBe(TODAY)

        expect(h.prompts).toEqual([])
        expect(server.calls).toEqual([])
    })

    test('guard: a page that no Node server serves keeps today\'s text', async () => {
        Reflect.deleteProperty(globalThis, '__NODE__')
        install([mod('m1', 'Mod One')])

        expect(await failureOf(mcp.getMCPTools())).toBe(TODAY)

        expect(server.capsReads).toBe(0)
        expect(server.calls).toEqual([])
    })

    test('the setting off refuses with a text that names it, before any prompt or program request', async () => {
        server.mcpPrograms = 0
        install([mod('m1', 'Mod One')])

        const message = await failureOf(mcp.getMCPTools())

        expect(message).toBe(language.errors.mcpHostProgramsOff('Mod One'))
        expect(message).toContain('RISU_MCP_PROGRAMS=1')
        expect(h.prompts).toEqual([])
        expect(server.calls).toEqual([])
    })

    test('the setting off: a tool call whose address no module owns finds nothing and asks nothing', async () => {
        server.mcpPrograms = 0
        install([mod('m1', 'Mod One', 'internal:dice')])

        const result = await drive(mcp.callMCPToolByUser(URL, 'echo', {}))

        expect(JSON.stringify(result)).toContain('not found')
        expect(server.calls).toEqual([])
    })

    test('guard: an activity without a program address reads no capabilities', async () => {
        install([mod('m1', 'Mod One', 'internal:dice')])

        await listTools()

        expect(server.capsReads).toBe(0)
        expect(server.calls).toEqual([])
    })
})

describe('N8: the consent of a module program', () => {
    test.each(['once', 'session', 'remember'])('%s is sent to the server, which then starts the program', async (choice) => {
        h.choices = [choice]
        install([mod('m1', 'Mod One')])

        expect(names(await listTools())).toEqual(['echo'])

        expect(h.prompts).toHaveLength(1)
        expect(h.prompts[0]).toContain(language.alerts.mcpHostStdioModuleConsent('"Mod One"'))
        expect(server.of('approve')).toMatchObject([{ owner: 'mod:m1', choice }])
        expect(starts()).toMatchObject([{ owners: ['mod:m1'], command: 'npx', args: SPEC.args, env: [['KEY', 'VALUESECRET']] }])
    })

    test('Decline starts nothing, and the listing finishes without the module\'s tools', async () => {
        h.choices = ['decline']
        install([mod('m1', 'Mod One'), mod('m2', 'Dice', 'internal:dice')])

        const tools = await listTools()

        expect(names(tools)).not.toContain('echo')
        expect(tools.length).toBeGreaterThan(0)
        expect(server.of('approve')).toEqual([])
        expect(starts()).toEqual([])
    })

    test('Once asks again at the next activity, and a decline then hands out no client of the running program', async () => {
        h.choices = ['once', 'decline']
        install([mod('m1', 'Mod One')])
        await listTools()

        expect(await listTools()).toEqual([])

        expect(h.prompts).toHaveLength(2)
        expect(starts()).toHaveLength(1)
    })

    test.each([
        ['argument', { ...SPEC, args: ['-y', '@x/other'] }],
        ['value', { ...SPEC, env: { KEY: 'other' } }],
    ])('a changed %s asks again', async (_label, changed) => {
        h.choices = ['remember', 'decline']
        const module = mod('m1', 'Mod One')
        install([module])
        await listTools()

        install([{ ...module, mcp: { url: urlOf(changed) } }])
        expect(await listTools()).toEqual([])

        expect(h.prompts).toHaveLength(2)
        expect(starts()).toHaveLength(1)
    })

    test('another module with the same program asks on its own', async () => {
        h.choices = ['remember', 'decline']
        install([mod('m1', 'Mod One')])
        await listTools()

        install([mod('m2', 'Mod Two')])
        expect(await listTools()).toEqual([])

        expect(h.prompts).toHaveLength(2)
        expect(h.prompts[1]).toContain('Mod Two')
        expect(starts()).toHaveLength(1)
    })

    test('two active modules that name one program share one prompt and one start, under both owners', async () => {
        install([mod('m1', 'Mod One'), mod('m2', 'Mod Two')])

        await listTools()

        expect(h.prompts).toHaveLength(1)
        expect(starts()).toMatchObject([{ owners: ['mod:m1', 'mod:m2'] }])
    })

    test('a yes of the second of two active modules admits both', async () => {
        install([mod('m2', 'Mod Two')])
        await listTools()
        await boot()
        h.prompts.length = 0

        install([mod('m1', 'Mod One'), mod('m2', 'Mod Two')])
        expect(names(await listTools())).toEqual(['echo'])

        expect(h.prompts).toEqual([])
        expect(server.of('approve')).toHaveLength(1)
    })

    test('a module that carries approval fields of its own still asks', async () => {
        h.choices = ['decline']
        install([{ ...mod('m1', 'Mod One'), mcp: { url: URL, approved: true, approval: 'x' }, lowLevelAccess: true }])

        await listTools()

        expect(h.prompts).toHaveLength(1)
        expect(starts()).toEqual([])
    })

    test('a tool call whose address no active module owns asks nothing and starts nothing', async () => {
        install([mod('m1', 'Mod One', 'internal:dice')])

        const result = await drive(mcp.callMCPToolByUser(URL, 'echo', {}))

        expect(JSON.stringify(result)).toContain('not found')
        expect(h.prompts).toEqual([])
        expect(server.calls).toEqual([])
    })

    test('a typed import approves the id of the module it creates', async () => {
        install([mod('m0', 'Other', 'internal:dice')])
        h.typedUrl = URL

        await drive(mcp.importMCPModule())

        const created = DBState.db.modules.filter((m) => m.id !== 'm0')
        expect(created).toHaveLength(1)
        expect(server.of('approve')).toMatchObject([{ owner: `mod:${created[0].id}` }])
        expect(starts()).toMatchObject([{ owners: [`mod:${created[0].id}`] }])
    })

    test('an answer after the restore seal sends nothing and starts nothing', async () => {
        install([mod('m1', 'Mod One')])
        let release: (value: undefined) => void = () => {}
        const { waitUnreadNotice } = await import('../../alert')
        vi.mocked(waitUnreadNotice).mockImplementationOnce(() => new Promise<undefined>((resolve) => { release = resolve }))

        const listing = mcp.getMCPTools()
        await turns()
        await drive(approval.clearWorkspaceStdioApprovalsForRestore())
        release(undefined)

        expect(await drive(listing)).toEqual([])
        expect(server.of('approve')).toEqual([])
        expect(starts()).toEqual([])
    })
})

describe('N9: the life of a module program', () => {
    async function running() {
        install([mod('m1', 'Mod One')])
        expect(names(await listTools())).toEqual(['echo'])
    }

    test('a program that ended leaves the registry, and the next activity starts a new one', async () => {
        await running()

        server.end(server.programs[0])
        await turns(31_000)

        expect(mcp.MCPs[URL]).toBeUndefined()
        expect(names(await listTools())).toEqual(['echo'])
        expect(starts()).toHaveLength(2)
        expect(h.prompts).toHaveLength(1)
    })

    test('a call that is open when the program ends gets an error', async () => {
        await running()
        server.answerCalls = false
        const call = mcp.callMCPToolByUser(URL, 'echo', {})
        await turns()

        server.end(server.programs[0])
        const result = await drive(call)

        expect(result[0]).toMatchObject({ type: 'text', text: expect.stringContaining('Error calling echo') })
        expect(mcp.MCPs[URL]).toBeUndefined()
    })

    test('a program that ends at once reads as one that did not respond', async () => {
        server.exitsAtOnce = true
        install([mod('m1', 'Mod One')])

        expect(await failureOf(mcp.getMCPTools())).toBe('MCP did not respond')

        expect(mcp.MCPs[URL]).toBeUndefined()
    })

    test('a program that answers no ping gives the same text and is only left', async () => {
        server.pong = false
        install([mod('m1', 'Mod One')])

        expect(await failureOf(mcp.getMCPTools())).toBe('MCP did not respond')
        await turns()

        expect(server.of('stop').map((body) => body.now)).toEqual([false])
    })

    test('a first handshake that hangs ends the start at 120 seconds', async () => {
        server.initialize = false
        install([mod('m1', 'Mod One')])
        const before = Date.now()

        expect(await failureOf(mcp.getMCPTools())).toBe('MCP did not respond')

        expect(Date.now() - before).toBeGreaterThanOrEqual(120_000)
        expect(Date.now() - before).toBeLessThan(125_000)
        expect(mcp.MCPs[URL]).toBeUndefined()
        await turns()
        expect(server.of('stop').map((body) => body.now)).toEqual([false])
    })

    test('a client last heard from 3 minutes ago is asked about; a program that is gone is replaced before use', async () => {
        await running()
        server.programs[0].over = true
        freeze(3 * 60_000)

        expect(names(await listTools())).toEqual(['echo'])

        expect(starts()).toHaveLength(2)
    })

    test('a client last heard from 3 minutes ago whose program still runs is kept', async () => {
        await running()
        freeze(3 * 60_000)
        const follows = server.of('follow').length

        await listTools()

        expect(starts()).toHaveLength(1)
        expect(server.of('follow').length).toBeGreaterThan(follows)
    })

    test('two activities at once over a gone program create one new client', async () => {
        await running()
        server.programs[0].over = true
        freeze(3 * 60_000)

        let release: () => void = () => {}
        server.holdChecks = new Promise<void>((resolve) => { release = resolve })
        const follows = server.of('follow').length

        const both = Promise.all([mcp.getMCPTools(), mcp.getMCPTools()])
        await turns()
        // Both activities are inside the question before either has an answer.
        expect(server.of('follow').length - follows).toBe(2)
        release()
        const [first, second] = await drive(both)

        expect(names(first)).toEqual(['echo'])
        expect(names(second)).toEqual(['echo'])
        expect(starts()).toHaveLength(2)
    })

    test('a client that the sweep ends only leaves the program', async () => {
        await running()

        freeze(6 * 60_000)
        install([mod('m9', 'Dice', 'internal:dice')])
        await listTools()
        await turns()

        expect(mcp.MCPs[URL]).toBeUndefined()
        expect(server.of('stop').map((body) => body.now)).toEqual([false])
    })

    test.each([
        ['not-installed', 409, () => language.utility.servers.notInstalled('Mod One', 'npx')],
        ['too-many', 429, () => language.utility.servers.hostBusy('Mod One')],
        ['start-failed', 502, () => 'Failed to parse MCP JSON: NodeProgramRefusal: The server did not start the program (start-failed).'],
    ])('the refusal %s gives its text, without an argument or a value', async (code, status, text) => {
        server.refuseStart = { status, code }
        install([mod('m1', 'Mod One')])

        const message = await failureOf(mcp.getMCPTools())

        expect(message).toBe(text())
        expect(message).not.toMatch(/SECRET/)
        expect(lines.map((line) => line.map(String).join(' ')).join('\n')).not.toMatch(/SECRET/)
        expect(mcp.MCPs[URL]).toBeUndefined()
    })

    test('not-allowed beside another server: skipped and named once, and the other tools come back', async () => {
        const { alertToast } = await import('../../alert')
        vi.mocked(alertToast).mockClear()
        server.refuseStart = { status: 403, code: 'not-allowed' }
        install([mod('m1', 'Mod One'), mod('m2', 'Dice', 'internal:dice')])

        const first = await listTools()
        const second = await listTools()

        expect(first.length).toBeGreaterThan(0)
        expect(first.every((tool) => tool.mcpURL === 'internal:dice')).toBe(true)
        expect(names(second)).toEqual(names(first))
        expect(starts()).toHaveLength(2)
        expect(vi.mocked(alertToast).mock.calls).toEqual([[language.utility.servers.notAllowed('Mod One')]])
        expect(mcp.MCPs[URL]).toBeUndefined()
    })

    test('not-allowed: a direct call of the program gives the error', async () => {
        server.refuseStart = { status: 403, code: 'not-allowed' }
        install([mod('m1', 'Mod One')])

        expect(await failureOf(mcp.callMCPToolByUser(URL, 'echo', {}))).toBe(language.utility.servers.notAllowed('Mod One'))
    })
})
