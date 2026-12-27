// @vitest-environment node
/**
 * T24b and T25 over a record set that came back from a real full `.rtb` restore (the only producer of a refused address in a
 * record: the writers refuse every one of them). The source profile is built by the real record and ref writers
 * (`addServerRecord`, `enableMcpServer`); the file is written by the real `runRtbExportGuarded` and `writeRtb`, read back by
 * the real `readRtbFile`, `planRestore` and `commitRestore`; the listing then runs over the restored database.
 *
 * Hand-edited, and labelled in the test: the refused URLs (a restored record from another build can hold them) and the
 * `lanAllowed: true` field (no writer of this build writes it). Nothing else is edited.
 *
 * Real: the writers, the export, the restore, the listing, the transport, `MCPClient`, the LAN consent module over an
 * in-memory byte store. MOCKED: the native fetch (a recording seam), the global private-network toggle, the slot value reader,
 * the platform and the Tauri file writer. Nothing here says anything about the native side.
 *
 * Titles: `guard` passes before and after S3h (the export carries what it carries); the other rows are new mechanism.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import { language } from 'src/lang'
import { classifyRtb } from 'src/ts/drive/rtb/rtbClassify'
import { runRtbExportGuarded } from 'src/ts/drive/rtbExport'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { resetPageStorageModeForTests } from 'src/ts/storage/pageStorageMode'
import { omittedTailsOf, planRestore } from 'src/ts/storage/store2/rtb/restoreBuild'
import type { Ref } from 'src/ts/storage/store2/format'
import { rangeSourceOfBytes } from '../../../drive/tests/rtb/sparseSource'
import { buildSmall, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'
import { assembleStore, commitRestore, framesOfRtbFile, readRtbFile, rtbDeps as baseRtbDeps, rtbManifestOf, rtbWorld, type RtbDepsOptions } from 'src/ts/storage/tests/store2/rtbFixtures'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import type { ByteStore } from 'src/ts/storage/store/contract'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))

const h = vi.hoisted(() => ({ allowPrivate: false, consentStore: null as ByteStore | null, db: { modules: [] } as Record<string, unknown> }))

/** The fake program of a stdio server: its starts and kills in order, and the environment each start got. */
const sh = vi.hoisted(() => ({
    children: [] as Array<{ command: string, args: string[], env: Record<string, string> | undefined, killed: number, violations: string[] }>,
    log: [] as string[],
}))

vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }))
vi.mock('src/ts/globalApi.svelte', () => {
    class TauriWriter {
        touchedFile = true
        constructor(public path: string) { }
        async write(): Promise<void> { }
        async close(): Promise<void> { }
    }
    return { LocalWriter: class { }, TauriWriter, isSaveClean: () => true, moduleCommitVerdict: () => 'saved' as const, fetchNative: vi.fn(), globalFetch: vi.fn(), openURL: vi.fn() }
})
vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertNormal: vi.fn(), alertNormalWait: vi.fn(), alertClear: vi.fn(), alertWait: vi.fn(), alertInput: vi.fn(), alertConfirm: vi.fn(async () => true), alertStdioConsent: vi.fn(async () => 'remember'), waitUnreadNotice: vi.fn(async () => { }) }))
vi.mock('src/ts/stores.svelte', () => {
    const state = { db: {} as Record<string, unknown> }
    return { alertStore: writable({ type: 'none', msg: '' }), DBState: state, selectedCharID: writable(-1) }
})
vi.mock('@tauri-apps/plugin-fs', () => ({ remove: vi.fn(async () => { }), writeFile: vi.fn(async () => { }), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => undefined), convertFileSrc: (path: string) => path }))
vi.mock('src/ts/drive/exportModules', () => ({ ExportModuleUnreadableError: class extends Error { } }))
vi.mock('src/ts/drive/storeRestore', () => ({ saveFirst: vi.fn(async () => { }), SAVE_FIRST_BOUND_MS: 10_000 }))
vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => h.db, appVer: '0.0.0-test' }))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('src/ts/skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()
    return { ...actual, isAndroidTransport: () => false }
})
vi.mock('src/ts/process/files/inlayStore', () => ({
    fieldsOf: () => ({}),
    inlayBodyOf: async () => null,
    legacyInlayStore: { keys: async () => [], getItem: async () => null },
    listAppInlayKeys: async () => ({ ids: [], keys: new Set<string>() }),
    readAppInlayRecord: async () => null,
    withInlayLock: <T>(_id: string, work: () => Promise<T>) => work(),
}))
vi.mock('src/ts/storage/store/appStore', () => ({
    getAppStore: async () => {
        if (h.consentStore === null) {
            throw new Error('the page store is not part of this test')
        }
        return h.consentStore
    },
    getAppStoreKind: async () => 'tauri',
    pageStoreIsOpfsTransitional: async () => false,
}))
vi.mock('src/ts/util', () => ({ sleep: async () => { } }))
vi.mock('src/ts/network/privateNetworkConsent', () => ({ getAllowPrivate: vi.fn(async () => h.allowPrivate) }))
vi.mock('@tauri-apps/plugin-shell', async () => {
    const { createSdkStdin, stdoutEvents } = await import('src/ts/process/mcp/tests/stdioFraming')
    return {
        Command: {
            create: (command: string, args: string[], options?: { env?: Record<string, string> }) => {
                const index = sh.children.length
                const child = { command, args, env: options?.env, killed: 0, violations: [] as string[] }
                sh.children.push(child)
                sh.log.push(`create:${index}`)
                let onLine: ((line: string) => void) | null = null
                // The program reads its input like the SDK server (newline framed) and answers with one stdout line per message.
                const stdin = createSdkStdin((message) => {
                    const reply = (result: unknown) => { for (const event of stdoutEvents({ jsonrpc: '2.0', id: message.id, result }, '\n')) { onLine?.(event) } }
                    if (message.method === 'ping') {
                        reply({})
                    }
                    else if (message.method === 'initialize') {
                        reply({ protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 's', version: '1' } })
                    }
                    else if (message.method === 'tools/list') {
                        reply({ tools: [{ name: 'local_tool', description: 'does it', inputSchema: { type: 'object' } }] })
                    }
                }, (data) => { child.violations.push(data) })
                return {
                    stdout: { on: (_event: string, callback: (line: string) => void) => { onLine = callback } },
                    on: () => { },
                    spawn: async () => ({
                        write: async (data: string) => { stdin.write(data) },
                        kill: async () => { child.killed++; sh.log.push(`kill:${index}`) },
                    }),
                }
            },
        },
    }
})
vi.mock('src/ts/process/memory/chroMemory/vectorPersist', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/process/memory/chroMemory/vectorPersist')>()
    return { ...actual, holdVectorPersist: async () => () => { } }
})

import { DBState } from 'src/ts/stores.svelte'
import type { Database } from 'src/ts/storage/database.svelte'
import type { libraryNativeFetch } from 'src/ts/network/untrustedFetch'
import { addServerRecord } from '../../mcp/library/mcpServerModel.svelte'
import { defHash } from '../../mcp/library/mcpServerHash'
import type { McpServerRecord } from '../../mcp/library/mcpServerRecord'
import { endRunServerClients } from '../../mcp/runServerClients'
import { newToolLoop, type ToolLoopState } from '../../request/toolLoop'
import { enableMcpServer } from '../workspace/workspaceConfig'
import { listWorkspaceServerTools, type ServerListing } from '../runServerTools'

const KEY = 'consent/mcp-server-network.json'
const LAN_URL = 'http://192.168.1.2:8080/mcp'
const LAN_ORIGIN = 'http://192.168.1.2:8080'

/** The refused addresses, each on its own server, and the notice kind a restored record with it must give. */
const REFUSED: Array<{ id: string, url: string, kind: 'publicHttp' | 'needsConsent' | 'invalidAddress' }> = [
    { id: 'srv-nas', url: 'http://nas.local/mcp', kind: 'needsConsent' },
    { id: 'srv-single', url: 'http://printer/mcp', kind: 'needsConsent' },
    { id: 'srv-public', url: 'http://8.8.8.8/mcp', kind: 'publicHttp' },
    { id: 'srv-ftp', url: 'ftp://files.example.invalid/mcp', kind: 'invalidAddress' },
    { id: 'srv-userinfo', url: 'https://user:pw@a.example.invalid/mcp', kind: 'invalidAddress' },
    { id: 'srv-garbage', url: 'not a url', kind: 'invalidAddress' },
]

type Call = { url: string, origin: string, method: string, headers: Record<string, string>, rpc: string | undefined }
const calls: Call[] = []

const json = (value: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'Content-Type': 'application/json', ...headers },
})

/** A streamable server with one tool, shaped like a real one (JSON-RPC bodies, a session header, 202 for notifications). */
const fetchSeam = (async (url: string, arg: Parameters<typeof libraryNativeFetch>[1]) => {
    const rpc = arg.body ? (JSON.parse(arg.body) as { method?: string }).method : undefined
    calls.push({ url, origin: new URL(url).origin, method: arg.method, headers: arg.headers, rpc })
    const id = arg.body ? (JSON.parse(arg.body) as { id?: string }).id : undefined
    if (id === undefined) {
        return new Response('', { status: 202 })
    }
    if (rpc === 'initialize') {
        return json({ jsonrpc: '2.0', id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 's', version: '1' } } }, { 'Mcp-Session-Id': 'session-1' })
    }
    if (rpc === 'tools/list') {
        return json({ jsonrpc: '2.0', id, result: { tools: [{ name: 'lan_tool', description: 'does it', inputSchema: { type: 'object' } }] } })
    }
    return json({ jsonrpc: '2.0', id, result: {} })
}) as typeof libraryNativeFetch

const connectionKey = async (carrier: { id: string }): Promise<string> => `value-of-${carrier.id}`

let vectorStore: MemoryByteStore = createMemoryByteStore()

function rtbDeps(options: RtbDepsOptions): ReturnType<typeof baseRtbDeps> {
    const built = baseRtbDeps(options)
    const backends = built.deps.sideBackends
    built.deps.sideBackends = { ...backends, vectors: backends.vectors ?? (async () => vectorStore) }
    return built
}

let seq = 0

function addHttp(id: string, name: string, url: string): void {
    const result = addServerRecord(
        { kind: 'http', name, url, slots: [{ slot: 'token', use: 'bearer' }] },
        { newId: () => id, newRev: () => `${(++seq).toString(16).padStart(32, '0')}`, now: () => 1 },
    )
    if (result.ok === false) {
        throw new Error(`fixture refused: ${result.reason}`)
    }
}

function enableOrThrow(id: string): void {
    const result = enableMcpServer('w', id, 1)
    if (result.ok === false) {
        throw new Error(`enable refused: ${result.reason}`)
    }
}

function recordOf(db: Obj, id: string): Obj {
    const found = (db.utilityMcpServers as Obj[]).find((record) => record.id === id)
    if (found === undefined) {
        throw new Error(`no record ${id}`)
    }
    return found
}

/**
 * The source profile: the real writers add every record with an admitted address and enable it in workspace `w`. Then the
 * hand edit: the refused URLs replace the admitted ones, the refs are re-pointed at the edited records' hashes (the refs a
 * restored workspace of the other build would hold), and one record carries `lanAllowed: true`.
 */
function buildSourceProfile(): Obj {
    DBState.db = {
        utilityWorkspaces: [{ id: 'w', name: 'W', createdAt: 1, files: [] }],
    } as unknown as Database
    for (const row of REFUSED) {
        addHttp(row.id, `Name ${row.id}`, 'https://a.example.invalid/mcp')
        enableOrThrow(row.id)
    }
    addHttp('srv-lan', 'Name srv-lan', LAN_URL)
    enableOrThrow('srv-lan')
    const database = JSON.parse(JSON.stringify(buildSmall(2))) as Obj
    database.utilityMcpServers = JSON.parse(JSON.stringify(DBState.db.utilityMcpServers)) as Obj[]
    database.utilityWorkspaces = JSON.parse(JSON.stringify(DBState.db.utilityWorkspaces)) as Obj[]
    // hand-edited: a restored record from another build can hold an address the writers of this build refuse.
    for (const row of REFUSED) {
        ;(recordOf(database, row.id).http as { url: string }).url = row.url
    }
    // hand-added: no writer of this build writes a LAN flag into a record.
    recordOf(database, 'srv-lan').lanAllowed = true
    const config = (database.utilityWorkspaces as Obj[])[0].config as { enabledMcp: Obj[] }
    for (const ref of config.enabledMcp) {
        ref.hash = defHash(recordOf(database, ref.id as string) as unknown as McpServerRecord)
    }
    return database
}

/** The real export of `database` and the real restore of its units; returns the assembled database and the file bytes. */
async function roundTrip(database: Obj): Promise<{ restored: Obj, bytes: Uint8Array }> {
    const world = await rtbWorld({ layout: 1, database })
    const backend = await world.open()
    const built = rtbDeps({ backend, env: world.env, files: {} })
    const result = await runRtbExportGuarded(built.deps, { fileName: 'test.rtb' })
    if (result.status !== 'ended' || result.outcome.status !== 'saved') {
        throw new Error('the export did not save')
    }
    const bytes = built.writer.bytes()
    expect((await classifyRtb(rangeSourceOfBytes(bytes))).kind).toBe('ok')
    const files = await readRtbFile(bytes)
    const manifest = rtbManifestOf(files)
    const store2 = manifest.sections.find((row) => row.id === 'store2')
    const request = planRestore({ frames: framesOfRtbFile(files), root: store2?.meta?.root as Ref, omitted: omittedTailsOf(manifest.omitted), target: { legacyKeep: null, req: [] } })
    const restored = await commitRestore(request)
    return { restored: assembleStore(restored.units, restored.manifestKey) as Obj, bytes }
}

let controller: AbortController
let toolLoop: ToolLoopState

function list(): Promise<ServerListing> {
    return listWorkspaceServerTools({ mode: 'utility', workspaceId: 'w', toolLoop }, { isTauri: true, desktop: true, fetch: fetchSeam, connectionKey })
}

const keys = (listing: ServerListing) => listing.notices.map((notice) => notice.key)

beforeEach(() => {
    vectorStore = createMemoryByteStore()
    resetBusyActionsForTest()
    resetPageStorageModeForTests()
    h.allowPrivate = false
    h.consentStore = null
    calls.length = 0
    sh.children.length = 0
    sh.log.length = 0
    controller = new AbortController()
    toolLoop = newToolLoop(controller.signal)
    vi.stubGlobal('document', new EventTarget())
    vi.spyOn(console, 'log').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'info').mockImplementation(() => { })
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    for (const child of sh.children) { expect(child.violations).toEqual([]) }
    endRunServerClients(toolLoop)
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.resetModules()
})

/** The consent module over `store`, loaded the way a page that has just started sees it. */
async function consentOf(store: ByteStore): Promise<typeof import('src/ts/network/mcpServerNetworkConsent')> {
    h.consentStore = store
    vi.resetModules()
    return await import('src/ts/network/mcpServerNetworkConsent')
}

describe('a record set that came back from a real full .rtb restore', () => {
    test('guard: the restored database holds every refused address and the hand-added LAN flag as exported', async () => {
        const source = buildSourceProfile()
        const { restored } = await roundTrip(source)

        expect(restored.utilityMcpServers).toEqual(source.utilityMcpServers)
        expect(recordOf(restored, 'srv-nas').http).toEqual({ url: 'http://nas.local/mcp' })
        expect(recordOf(restored, 'srv-lan').lanAllowed).toBe(true)
        expect(((restored.utilityWorkspaces as Obj[])[0].config as { enabledMcp: unknown[] }).enabledMcp).toHaveLength(REFUSED.length + 1)
    })

    test('T24b every refused address gives its mapped notice with the global LAN toggle on, no request to it; the private IP literal lists', async () => {
        const { restored } = await roundTrip(buildSourceProfile())
        DBState.db = restored as unknown as Database
        h.allowPrivate = true

        const listing = await list()

        for (const row of REFUSED) {
            const notice = listing.notices.find((candidate) => candidate.key === `${row.kind}:${row.id}`)
            const textOf = { publicHttp: language.utility.servers.publicHttp, needsConsent: language.utility.servers.needsConsent, invalidAddress: language.utility.servers.invalidAddress }
            expect(notice?.text).toBe(textOf[row.kind](`Name ${row.id}`))
        }
        expect(keys(listing)).toHaveLength(REFUSED.length)
        expect(listing.tools.map((tool) => tool.name)).toEqual(['lan_tool'])
        expect(calls.length).toBeGreaterThan(0)
        expect(calls.every((call) => call.origin === LAN_ORIGIN)).toBe(true)
    })

    test('T25 the restore never arms LAN: the consent of the source page is not in the file, the restored record carries the flag, and the listing gives needsLan with no request', async () => {
        // The source page holds a real consent for the LAN server.
        const sourceStore = createMemoryByteStore()
        const sourceConsent = await consentOf(sourceStore)
        const granted = await sourceConsent.grantServerLanConsent('srv-lan', 'Name srv-lan', LAN_URL, async () => true)
        expect(granted).toEqual({ granted: true, persisted: true })
        expect(sourceStore.files.has(KEY)).toBe(true)

        const { restored, bytes } = await roundTrip(buildSourceProfile())

        // A guard on the exported bytes only: the consent store here is separate from the exported world, so this does not test the export's key selection (the .rtb allowlist in sideStoreConfig is the real guarantee).
        const latin1 = new TextDecoder('latin1').decode(bytes)
        expect(latin1).not.toContain('mcp-server-network')

        // The target page: a fresh store with the restored database.
        const targetStore = createMemoryByteStore()
        const targetConsent = await consentOf(targetStore)
        DBState.db = restored as unknown as Database
        expect(recordOf(restored, 'srv-lan').lanAllowed).toBe(true)
        expect(await targetConsent.hasServerLanConsent('srv-lan', LAN_URL)).toBe(false)

        const listing = await list()

        expect(listing.notices.find((notice) => notice.key === 'needsLan:srv-lan')?.text).toBe(language.utility.servers.needsLan('Name srv-lan'))
        expect(listing.tools).toEqual([])
        expect(calls.filter((call) => call.origin === LAN_ORIGIN)).toEqual([])
        expect(targetStore.writes).toEqual([])
    })

    test('T14b a stdio record restored from a real full .rtb that differs only in its secret value asks again, ends the old program first and starts the new one with the new value', async () => {
        DBState.db = {
            utilityWorkspaces: [{ id: 'w', name: 'W', createdAt: 1, files: [] }],
        } as unknown as Database
        const added = addServerRecord(
            { kind: 'stdio', name: 'Local', command: 'cmd-local', args: ['-y', 'x'], env: [['MODE', 'fast']], slots: [{ slot: 'API_TOKEN', use: 'env' }] },
            { newId: () => 'srv-local', newRev: () => '7'.repeat(32), now: () => 1 },
        )
        expect(added.ok).toBe(true)
        enableMcpServer('w', 'srv-local', 1)
        const source = JSON.parse(JSON.stringify({
            utilityMcpServers: DBState.db.utilityMcpServers, utilityWorkspaces: DBState.db.utilityWorkspaces,
        })) as Obj
        const database = JSON.parse(JSON.stringify(buildSmall(2))) as Obj
        database.utilityMcpServers = source.utilityMcpServers
        database.utilityWorkspaces = source.utilityWorkspaces
        const { restored } = await roundTrip(database)

        // A page that has only just loaded: one module graph for the owner, the approvals and the listing.
        const consentStore = createMemoryByteStore()
        h.consentStore = consentStore
        // A program outside the built-in names starts only from the device's own list.
        consentStore.files.set('consent/mcp-own-programs.json', new TextEncoder().encode(JSON.stringify({ v: 1, programs: ['cmd-local'] })))
        vi.resetModules()
        const stores = await import('src/ts/stores.svelte')
        const alert = await import('src/ts/alert')
        const loop = await import('../../request/toolLoop')
        const tools = await import('../runServerTools')
        const clients = await import('../../mcp/runServerClients')
        let secret = 'value-one'
        const seams = { isTauri: true, desktop: true, connectionKey: async () => secret }
        const run = async () => {
            const ctl = new AbortController()
            const state = loop.newToolLoop(ctl.signal)
            try {
                return await tools.listWorkspaceServerTools({ mode: 'utility', workspaceId: 'w', toolLoop: state }, seams)
            } finally {
                clients.endRunServerClients(state)
            }
        }

        stores.DBState.db = JSON.parse(JSON.stringify(source)) as unknown as Database
        const first = await run()
        expect(first.tools.map((offered) => offered.name)).toEqual(['local_tool'])
        expect(vi.mocked(alert.alertStdioConsent)).toHaveBeenCalledTimes(1)
        expect(sh.children[0].env).toMatchObject({ MODE: 'fast', API_TOKEN: 'value-one' })

        stores.DBState.db = restored as unknown as Database
        secret = 'value-two'
        const second = await run()

        expect(second.tools.map((offered) => offered.name)).toEqual(['local_tool'])
        expect(vi.mocked(alert.alertStdioConsent)).toHaveBeenCalledTimes(2)
        expect(sh.children).toHaveLength(2)
        expect(sh.children[1].env).toMatchObject({ MODE: 'fast', API_TOKEN: 'value-two' })
        expect(sh.log.indexOf('kill:0')).toBeGreaterThan(-1)
        expect(sh.log.indexOf('kill:0')).toBeLessThan(sh.log.indexOf('create:1'))
        expect(JSON.stringify(sh.log)).not.toContain('value-')
    }, 30_000)
})
