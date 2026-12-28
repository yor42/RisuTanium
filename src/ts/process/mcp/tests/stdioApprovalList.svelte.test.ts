/**
 * The resolver of "Remembered programs" (`stdioApprovalList.ts`): it names each stored approval by re-hashing the current
 * module and workspace server configs, groups the rows by owner, and reads a secret only for a workspace row that no
 * secret-free server matched.
 *
 * Real: the approvals engine (`admitStdio`, `admitWorkspaceStdio`), `resolveWorkspaceStdio`, the record and reference
 * writers (`addServerRecord`, `enableMcpServer`, `removeMcpServer`), the audit, the language table and the consent
 * formatters. MOCKED: the prompt (answered Remember), the key reader (a recording map), the byte store (in memory),
 * platform and `DBState`. Rows come from the real producers; only the stub slots come from `stubModule`. Every test is an
 * acceptance test except R1, a compatibility guard.
 */
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../storage/database.svelte'
import type { ByteStore } from '../../../storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { stubModule } from '../../../studio/studioFixtures.test-helpers'
import '../../../polyfill'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    /** The prompt's answer. */
    choice: 'remember' as 'remember' | 'decline',
    /** Values of the secret slots by carrier id. */
    values: new Map<string, string>(),
    /** Per carrier id, an error the key reader throws instead of answering. */
    throws: new Map<string, Error>(),
    /** The carriers the listing's key reader was asked for. */
    listReads: [] as string[],
}))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../platform', () => ({ isTauri: true, isNodeServer: false }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()),
    isAndroidTransport: () => false,
}))
vi.mock('../../../storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('../../../drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../../skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../../../globalApi.svelte', () => ({ fetchNative: vi.fn(), globalFetch: vi.fn(), openURL: vi.fn() }))
vi.mock('../../../network/privateNetworkConsent', () => ({ getAllowPrivate: vi.fn(async () => false) }))
vi.mock('../../../network/mcpServerNetworkConsent', () => ({ hasServerLanConsent: vi.fn(async () => false) }))
vi.mock('../../modules', () => ({ getModuleMcpEntries: () => [], getModuleMcps: () => [] }))
vi.mock('../toolApproval', () => ({ TOOL_SUMMARY_LIMIT: 800, askToolApproval: vi.fn(async () => 'once') }))
vi.mock('../../../storage/database.svelte', () => ({ getDatabase: () => ({}) }))
vi.mock('../../../stores.svelte', async () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    }
})
vi.mock('../../../alert', () => ({
    alertError: vi.fn(), alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(),
    alertStdioConsent: vi.fn(async () => h.choice),
    alertConfirm: vi.fn(async () => true),
    alertClear: vi.fn(), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(), waitUnreadNotice: vi.fn(async () => {}),
}))
vi.mock('../../../util', () => ({ sleep: async () => {} }))
vi.mock('../../../connections/keyAccess', () => ({
    connectionKey: async (carrier: { id: string }) => h.values.get(carrier.id) ?? '',
}))

const CANARY = 'canary-secret-r1'
const KEY = 'consent/mcp-stdio-approvals.json'
const MODULE_URL = 'stdio:{"command":"npx","args":["-y","@x/mod"],"env":{"ZED":"1","ALPHA":"2"}}'
const OTHER_URL = 'stdio:{"command":"npx","args":["-y","@x/other"]}'

type Modules = {
    stores: typeof import('../../../stores.svelte')
    model: typeof import('../library/mcpServerModel.svelte')
    hash: typeof import('../library/mcpServerHash')
    config: typeof import('../../utility/workspace/workspaceConfig')
    approval: typeof import('../stdioApproval')
    list: typeof import('../stdioApprovalList')
    spec: typeof import('../stdioSpec')
    tools: typeof import('../../utility/runServerTools')
    audit: typeof import('../toolAudit')
    vault: typeof import('../../../connections/keyVaultStore.svelte')
    stub: typeof import('../../../storage/moduleStub')
    url: typeof import('../workspaceServerUrl')
}

let M: Modules
let seq = 0
let store: MemoryByteStore
let consoleCalls: unknown[][] = []

async function boot() {
    vi.resetModules()
    store = createMemoryByteStore()
    h.store = store
    M = {
        stores: await import('../../../stores.svelte'),
        model: await import('../library/mcpServerModel.svelte'),
        hash: await import('../library/mcpServerHash'),
        config: await import('../../utility/workspace/workspaceConfig'),
        approval: await import('../stdioApproval'),
        list: await import('../stdioApprovalList'),
        spec: await import('../stdioSpec'),
        tools: await import('../../utility/runServerTools'),
        audit: await import('../toolAudit'),
        vault: await import('../../../connections/keyVaultStore.svelte'),
        stub: await import('../../../storage/moduleStub'),
        url: await import('../workspaceServerUrl'),
    }
    M.audit.resetToolAuditForTests()
    ;(M.stores.DBState as unknown as { db: Database }).db = {
        utilityWorkspaces: [
            { id: 'w1', name: 'WS One', createdAt: 1, files: [] },
            { id: 'w2', name: 'WS Two', createdAt: 1, files: [] },
        ],
        modules: [],
    } as unknown as Database
}

function db(): Record<string, unknown> & { modules: unknown[], utilityWorkspaces: Array<{ id: string, name: string, config?: { enabledMcp?: unknown[] } }>, utilityMcpServers: unknown[] } {
    return (M.stores.DBState as unknown as { db: never }).db
}

function recordOf(id: string) {
    const found = (db().utilityMcpServers as unknown as Array<import('../library/mcpServerRecord').McpServerRecord>).find((record) => record.id === id)
    if (found === undefined) {
        throw new Error(`no record ${id}`)
    }
    return found
}

/** A stdio record with one plain env entry, optionally one secret env slot, enabled in `workspaces`. */
function addStdio(id: string, workspaces: string[], options: { secret?: boolean, name?: string } = {}) {
    const result = M.model.addServerRecord(
        {
            kind: 'stdio', name: options.name ?? `Server ${id}`, command: 'npx', args: ['-y', `pkg-${id}`], env: [['MODE', 'fast']],
            slots: options.secret === true ? [{ slot: 'API_TOKEN', use: 'env' }] : [],
        },
        { newId: () => id, newRev: () => (++seq).toString(16).padStart(32, '0'), now: () => 1 },
    )
    if (result.ok === false) {
        throw new Error(`fixture refused: ${result.reason}`)
    }
    if (options.secret === true) {
        h.values.set(`mcp:${id}:API_TOKEN`, CANARY)
    }
    for (const ws of workspaces) {
        const enabled = M.config.enableMcpServer(ws, id, 1)
        if (enabled.ok === false) {
            throw new Error(`enable refused: ${enabled.reason}`)
        }
    }
}

const urlOf = (id: string) => `wsmcp:stdio/${id}/${M.hash.defHash(recordOf(id))}`

const fixtureKey = async (carrier: { id: string }) => h.values.get(carrier.id) ?? ''

/** Remembers the workspace server's program as the engine does: the spawn hash comes from the real resolution. */
async function rememberWorkspace(workspaceId: string, entryId: string): Promise<string> {
    const resolved = await M.tools.resolveWorkspaceStdio({
        workspaceId, entryId, hash: M.hash.defHash(recordOf(entryId)), signal: null, readKey: fixtureKey,
    })
    if (resolved.kind !== 'ready') {
        throw new Error(`fixture not ready: ${resolved.kind}`)
    }
    h.choice = 'remember'
    const admission = await M.approval.admitWorkspaceStdio({
        workspaceId, workspaceName: resolved.workspaceName, entryId, serverName: resolved.serverName, url: urlOf(entryId),
        consent: M.spec.consentViewOf(resolved.spec), spawnHash: resolved.spawnHash, signal: new AbortController().signal,
    })
    expect(admission).toBe('admitted')
    return resolved.spawnHash
}

async function rememberModule(id: string, name: string, url: string): Promise<string> {
    const parsed = M.spec.parseMcpUrl(url)
    if (parsed.kind !== 'stdio-spawn') {
        throw new Error('fixture url is not a program')
    }
    h.choice = 'remember'
    await M.approval.admitStdio(parsed.spec, [{ moduleId: id, moduleName: name }], url)
    return await M.spec.stdioSpecHash(parsed.spec)
}

function setModule(id: string, name: string, mcp: unknown) {
    db().modules.push({ id, name, mcp })
}

function setReader() {
    return { readKey: async (carrier: { id: string }) => { h.listReads.push(carrier.id); return await fixtureKey(carrier) } }
}

async function listing() {
    await barrier()
    const result = await M.list.listRememberedPrograms(setReader())
    if (result.mode !== 'loaded') {
        throw new Error('unexpected unwritable listing')
    }
    return result.groups
}

async function barrier() {
    await M.approval.revokeStdioApproval('no-such-owner', 'no-such-hash', { url: null })
}

/** The prompt's program lines: everything after the header and its blank line, up to the blank line before the question. */
function promptBlock(prompt: string): string[] {
    const lines = prompt.split('\n')
    return lines.slice(lines.indexOf('') + 1, lines.lastIndexOf(''))
}

beforeEach(async () => {
    h.values.clear()
    h.throws.clear()
    h.listReads.length = 0
    h.choice = 'remember'
    consoleCalls = []
    for (const method of ['log', 'warn', 'error'] as const) {
        vi.spyOn(console, method).mockImplementation((...args: unknown[]) => { consoleCalls.push(args) })
    }
    await boot()
})

afterEach(async () => {
    await M.audit.flushAudit()
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('programDetailLines', () => {
    test('R1: the lines equal the prompt block of a module spec (two arguments, a bidi character, two unsorted env entries)', () => {
        const parsed = M.spec.parseMcpUrl('stdio:{"command":"npx","args":["-y","a\\u202eb"],"env":{"ZED":"1","ALPHA":"2"}}')
        if (parsed.kind !== 'stdio-spawn') {
            throw new Error('fixture')
        }
        const lines = M.spec.programDetailLines({ command: parsed.spec.command, args: parsed.spec.args, plainEnv: Object.entries(parsed.spec.env), secretNames: [] })
        expect(lines).toEqual(promptBlock(M.spec.formatStdioConsent('Mod', parsed.spec)))
        expect(lines).toHaveLength(5)
        expect(lines.some((line) => line.includes('\\u202e'))).toBe(true)
    })

    test('R1: the lines equal the prompt block of a workspace view with plain environment and two secret names', () => {
        const view = M.spec.consentViewOf({
            command: 'npx', args: ['-y', 'pkg'], plainEnv: [['MODE', 'fast'], ['A', 'b']], secretEnv: [['API_TOKEN', CANARY], ['OTHER', CANARY]],
        })
        const lines = M.spec.programDetailLines(view)
        expect(lines).toEqual(promptBlock(M.spec.formatWorkspaceStdioConsent('WS', 'Server', view)))
        expect(lines).toHaveLength(7)
        expect(JSON.stringify(lines)).not.toContain(CANARY)
    })
})

describe('module rows', () => {
    test('R2: a current module row shows the prompt lines in the module prompt order and names the URL; edited, deleted and workspace-URL modules are no longer set up', async () => {
        setModule('m1', 'Mod One', { url: MODULE_URL })
        setModule('m2', 'Mod Two', { url: OTHER_URL })
        setModule('m4', 'Mod Four', { url: OTHER_URL })
        const hash1 = await rememberModule('m1', 'Mod One', MODULE_URL)
        await rememberModule('m2', 'Mod Two', OTHER_URL)
        await rememberModule('m3', 'Mod Three', OTHER_URL)
        await rememberModule('m4', 'Mod Four', OTHER_URL)
        const m2 = db().modules[1] as { mcp: { url: string } }
        m2.mcp.url = 'stdio:{"command":"npx","args":["-y","@x/edited"]}'
        const m4 = db().modules[2] as { mcp: { url: string } }
        m4.mcp.url = `wsmcp:stdio/srv/${'a'.repeat(64)}`

        const groups = await listing()

        expect(groups.map((group) => [group.ownerKey, group.kind, group.ownerName])).toEqual([
            ['m1', 'module', 'Mod One'], ['m2', 'module', 'Mod Two'], ['m4', 'module', 'Mod Four'], ['m3', 'module', null],
        ])
        const current = groups[0].rows[0]
        expect(current).toMatchObject({ hash: hash1, status: 'current', auditUrl: MODULE_URL, program: '"npx"', serverName: null })
        const parsed = M.spec.parseMcpUrl(MODULE_URL)
        if (parsed.kind !== 'stdio-spawn') {
            throw new Error('fixture')
        }
        expect(current.lines).toEqual(promptBlock(M.spec.formatStdioConsent('Mod One', parsed.spec)))
        expect(Object.keys(parsed.spec.env)).toEqual(['ZED', 'ALPHA'])
        for (const group of groups.slice(1)) {
            expect(group.rows.map((row) => [row.status, row.lines, row.auditUrl])).toEqual([['notSetUp', [], null]])
        }
    })

    test('R3: a stub whose entry has an MCP configuration is not shown, and the slot stays a stub; a stub without one is no longer set up', async () => {
        db().modules.push(stubModule('s1', { mcp: true, name: 'Stub One' }), stubModule('s2', { name: 'Stub Two' }))
        await rememberModule('s1', 'Stub One', OTHER_URL)
        await rememberModule('s2', 'Stub Two', OTHER_URL)

        const groups = await listing()

        expect(groups.map((group) => [group.ownerName, group.rows[0].status])).toEqual([['Stub One', 'notLoaded'], ['Stub Two', 'notSetUp']])
        expect(groups[0].rows[0].lines).toEqual([])
        expect(M.stub.isModuleStub(db().modules[0])).toBe(true)
        expect(M.stub.isModuleStub(db().modules[1])).toBe(true)
    })

    test('R11: a module whose URL later became a number or an object, or whose configuration is not an object, lists as no longer set up and the listing still resolves', async () => {
        setModule('n1', 'Number', { url: OTHER_URL })
        setModule('n2', 'Object', { url: OTHER_URL })
        setModule('n3', 'Config', { url: OTHER_URL })
        setModule('ok', 'Fine', { url: MODULE_URL })
        for (const [id, name] of [['n1', 'Number'], ['n2', 'Object'], ['n3', 'Config']]) {
            await rememberModule(id, name, OTHER_URL)
        }
        await rememberModule('ok', 'Fine', MODULE_URL)
        db().modules[0] = { id: 'n1', name: 'Number', mcp: { url: 42 } }
        db().modules[1] = { id: 'n2', name: 'Object', mcp: { url: {} } }
        db().modules[2] = { id: 'n3', name: 'Config', mcp: 42 }

        const groups = await listing()

        expect(groups.map((group) => [group.ownerKey, group.rows[0].status])).toEqual([
            ['n1', 'notSetUp'], ['n2', 'notSetUp'], ['n3', 'notSetUp'], ['ok', 'current'],
        ])
    })
})

describe('workspace rows', () => {
    test('R4: a secret-free match reads no secret, and a workspace whose rows are matched or absent reads none either', async () => {
        addStdio('free1', ['w1'])
        addStdio('free2', ['w2'])
        addStdio('secret2', ['w2'], { secret: true })
        await rememberWorkspace('w1', 'free1')
        await rememberWorkspace('w2', 'free2')

        const groups = await listing()
        expect(groups.map((group) => group.rows.map((row) => [row.status, row.auditUrl]))).toEqual([
            [['current', urlOf('free1')]], [['current', urlOf('free2')]],
        ])
        expect(h.listReads).toEqual([])
    })

    test('R4: with no rows in the workspace that has the secret server, nothing is read', async () => {
        addStdio('free1', ['w1'])
        addStdio('secret2', ['w2'], { secret: true })
        await rememberWorkspace('w1', 'free1')

        const groups = await listing()

        expect(groups).toHaveLength(1)
        expect(h.listReads).toEqual([])
    })

    test('R5: an env-slot match is current with a secret line, reads only its server, and no secret value reaches the listing', async () => {
        addStdio('free1', ['w1'])
        addStdio('secret1', ['w1'], { secret: true, name: 'With secret' })
        await rememberWorkspace('w1', 'secret1')

        const groups = await listing()

        expect(h.listReads).toEqual(['mcp:secret1:API_TOKEN'])
        const row = groups[0].rows[0]
        expect(row).toMatchObject({ status: 'current', serverName: 'With secret', auditUrl: urlOf('secret1'), program: '"npx"' })
        expect(row.lines).toEqual([
            'Command: "npx"', 'Argument 1: "-y"', 'Argument 2: "pkg-secret1"', 'Environment "MODE": "fast"', 'Environment "API_TOKEN": (secret)',
        ])
        expect(JSON.stringify(groups)).not.toContain(CANARY)
    })

    test('R6: a changed secret is no longer set up; an unavailable key, another error and an empty value leave the row unidentified', async () => {
        addStdio('secret1', ['w1'], { secret: true })
        await rememberWorkspace('w1', 'secret1')
        h.values.set('mcp:secret1:API_TOKEN', 'another-secret')
        expect((await listing())[0].rows[0].status).toBe('notSetUp')

        h.values.set('mcp:secret1:API_TOKEN', CANARY)
        expect((await listing())[0].rows[0].status).toBe('current')

        const failing: Array<[string, (carrier: { id: string }) => Promise<string>]> = [
            ['unavailable', async () => { throw new M.vault.VaultKeyUnavailableError('sealed') }],
            ['error', async () => { throw new Error('read failed') }],
            ['empty', async () => ''],
        ]
        await barrier()
        for (const [name, readKey] of failing) {
            const result = await M.list.listRememberedPrograms({ readKey })
            if (result.mode !== 'loaded') {
                throw new Error('unwritable')
            }
            expect([name, result.groups[0].rows[0].status, result.groups[0].rows[0].lines]).toEqual([name, 'unidentified', []])
        }
    })

    test('R7: a workspace that no longer exists lists under an unknown owner with no read; a server no longer enabled there is no longer set up', async () => {
        addStdio('secret1', ['w1', 'w2'], { secret: true })
        await rememberWorkspace('w1', 'secret1')
        await rememberWorkspace('w2', 'secret1')
        db().utilityWorkspaces.splice(0, 1)
        const stored = db().utilityWorkspaces[0].config!.enabledMcp!
        const result = M.config.removeMcpServer('w2', 0, JSON.parse(JSON.stringify(stored[0])))
        expect(result.ok).toBe(true)

        const groups = await listing()

        expect(groups.map((group) => [group.ownerKey, group.kind, group.ownerName, group.rows.map((row) => row.status)])).toEqual([
            ['ws:w2', 'workspace', 'WS Two', ['notSetUp']], ['ws:w1', 'workspace', null, ['notSetUp']],
        ])
        expect(h.listReads).toEqual([])
    })

    test('a program of the chats without a workspace is listed under their own name', async () => {
        const { LOOSE_SCOPE } = await import('../../utility/library/looseRun')
        const { setLooseServer } = await import('../../utility/library/looseTools.svelte')
        const { language } = await import('../../../../lang')
        addStdio('free1', [])
        expect(await setLooseServer('free1', true)).toEqual({ ok: true })
        await rememberWorkspace(LOOSE_SCOPE, 'free1')

        const groups = await listing()

        expect(groups).toHaveLength(1)
        expect(groups[0].ownerKey).toBe(`ws:${LOOSE_SCOPE}`)
        expect(JSON.stringify(groups[0])).toContain(language.utility.looseTools.scopeName)
        expect(JSON.stringify(groups[0])).toContain('Server free1')
    })

    test('R12: owners are listed modules first, then workspaces, then owners that are gone; rows newest first', async () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        addStdio('free1', ['w1'])
        setModule('m1', 'Mod One', { url: MODULE_URL })
        vi.setSystemTime(1_000)
        await rememberModule('gone', 'Gone', OTHER_URL)
        // The workspace row is the newest, so insertion order alone would list it before the module.
        vi.setSystemTime(5_000)
        await rememberWorkspace('w1', 'free1')
        vi.setSystemTime(3_000)
        await rememberModule('m1', 'Mod One', MODULE_URL)
        vi.setSystemTime(4_000)
        await rememberModule('m1', 'Mod One', OTHER_URL)

        const groups = await listing()

        expect(groups.map((group) => group.ownerKey)).toEqual(['m1', 'ws:w1', 'gone'])
        expect(groups[0].rows.map((row) => row.at)).toEqual([4_000, 3_000])
    })

    test('R9: a __proto__ owner is its own group and one owner\'s rows form one group', async () => {
        setModule('m1', 'Mod One', { url: MODULE_URL })
        await rememberModule('m1', 'Mod One', MODULE_URL)
        await rememberModule('m1', 'Mod One', OTHER_URL)
        await rememberModule('__proto__', 'Proto', OTHER_URL)

        const groups = await listing()

        expect(groups.map((group) => [group.ownerKey, group.rows.length])).toEqual([['m1', 2], ['__proto__', 1]])
    })

    test('R10: an unreadable file lists nothing and reads nothing, though memory holds an answer', async () => {
        store.files.set(KEY, new TextEncoder().encode('{"v":2,"approvals":{}}'))
        setModule('m1', 'Mod', { url: OTHER_URL })
        await rememberModule('m1', 'Mod', OTHER_URL)

        const result = await M.list.listRememberedPrograms(setReader())

        expect(result).toEqual({ mode: 'unwritable' })
        expect(h.listReads).toEqual([])
        expect(store.writes).toEqual([])
    })

    test('R8: after a listing and a revoke, no log call, audit entry or written file holds a secret value', async () => {
        addStdio('secret1', ['w1'], { secret: true })
        const spawnHash = await rememberWorkspace('w1', 'secret1')
        const groups = await listing()
        const row = groups[0].rows[0]
        expect(row.status).toBe('current')

        expect(await M.approval.revokeStdioApproval(row.ownerKey, spawnHash, { url: row.auditUrl })).toEqual({ ok: true })
        await M.audit.flushAudit()

        expect(JSON.stringify(consoleCalls)).not.toContain(CANARY)
        expect(JSON.stringify(await M.audit.listAudit())).not.toContain(CANARY)
        for (const bytes of store.files.values()) {
            expect(new TextDecoder().decode(bytes)).not.toContain(CANARY)
        }
        const entry = (await M.audit.listAudit()).find((candidate) => candidate.dec === 'revoked')
        expect(entry).toMatchObject({ src: 'settings', cap: 'stdio-call', ws: 'w1', srv: `wsmcp:stdio/secret1/${M.hash.defHash(recordOf('secret1'))}` })
    })
})

describe('on a Node server page', () => {
    afterEach(() => {
        Reflect.deleteProperty(globalThis, '__NODE__')
    })

    /** The server of a Node page: it remembers what is approved with `remember`, lists it and revokes it. */
    async function nodeServer(options: { revokeStatus?: number } = {}) {
        Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
        const rows: Array<{ owner: string, hash: string, at: number }> = []
        const programs = await import('../nodePrograms')
        programs.setNodeProgramsSourceForTests({
            authHeader: async () => 'auth',
            fetch: async (url, init) => {
                const route = url.slice(url.lastIndexOf('/') + 1)
                const body = JSON.parse(init.body as string) as { owner: string, hash: string, choice: string }
                const reply = (value: object) => new Response(JSON.stringify(value), { status: 200 })
                if (route === 'approved') {
                    return reply({ approved: false })
                }
                if (route === 'approve' && body.choice === 'remember') {
                    rows.push({ owner: body.owner, hash: body.hash, at: rows.length + 1 })
                }
                if (route === 'list') {
                    return reply({ rows, unreadable: false })
                }
                if (route === 'revoke') {
                    if (options.revokeStatus !== undefined) {
                        return new Response('{}', { status: options.revokeStatus })
                    }
                    const at = rows.findIndex((row) => row.owner === body.owner && row.hash === body.hash)
                    if (at >= 0) {
                        rows.splice(at, 1)
                    }
                }
                return reply({ ok: true })
            },
        })
        return rows
    }

    test('the server\'s module and workspace rows are named by the current record, and no secret value is shown', async () => {
        const rows = await nodeServer()
        setModule('m1', 'Mod One', { url: MODULE_URL })
        addStdio('secret1', ['w1'], { secret: true })
        await rememberModule('m1', 'Mod One', MODULE_URL)
        const { stdioSpecHash } = M.spec
        const resolved = await M.tools.resolveWorkspaceStdio({
            workspaceId: 'w1', entryId: 'secret1', hash: M.hash.defHash(recordOf('secret1')), signal: null, readKey: fixtureKey,
        })
        if (resolved.kind !== 'ready') {
            throw new Error('fixture not ready')
        }
        const env = Object.fromEntries([...resolved.spec.plainEnv, ...resolved.spec.secretEnv])
        rows.push({ owner: 'ws:w1', hash: await stdioSpecHash({ command: resolved.spec.command, args: resolved.spec.args, env }), at: 9 })

        const groups = await listing()

        expect(groups.map((group) => [group.ownerKey, group.kind, group.ownerName, group.rows[0].status, group.rows[0].ownerKey])).toEqual([
            ['m1', 'module', 'Mod One', 'current', 'mod:m1'],
            ['ws:w1', 'workspace', 'WS One', 'current', 'ws:w1'],
        ])
        expect(groups[1].rows[0].serverName).toBe('Server secret1')
        expect(JSON.stringify(groups)).not.toContain(CANARY)
    })

    /** A stored yes of a schedule's run, hashed as the server hashes what it starts. */
    async function runRow(rows: Array<{ owner: string, hash: string, at: number }>, schedule: string, entryId: string, at: number) {
        const access = await M.tools.prepareStdioAccess({ id: entryId, hash: M.hash.defHash(recordOf(entryId)), stopped: () => false, stale: () => false, readKey: fixtureKey })
        if (access.ok === false) {
            throw new Error('fixture not ready')
        }
        const env = Object.fromEntries([...access.spec.plainEnv, ...access.spec.secretEnv])
        rows.push({ owner: `run:${schedule}`, hash: await M.spec.stdioSpecHash({ command: access.spec.command, args: access.spec.args, env }), at })
    }

    const scheduleItem = (id: string, message: string) => ({
        v: 1, id, action: 'run', target: { kind: 'utility', conversationId: 'c1' }, trigger: { kind: 'wall', time: { h: 1, m: 0 }, repeat: { kind: 'daily' } },
        run: { presetId: 'p1' }, text: message, createdAt: 1, updatedAt: 1,
    })

    test('a schedule\'s rows are grouped under its message, after modules and workspaces, with the program\'s lines and no secret value', async () => {
        const rows = await nodeServer()
        const message = 'Check the plants every morning. '.repeat(5)
        ;(db() as Record<string, unknown>).utilitySchedules = [scheduleItem('s1', message)]
        addStdio('secret1', [], { secret: true })
        addStdio('plain1', [])
        setModule('m1', 'Mod One', { url: MODULE_URL })
        rows.push({ owner: 'run:gone', hash: 'a'.repeat(64), at: 1 })
        await runRow(rows, 's1', 'secret1', 3)
        await runRow(rows, 's1', 'plain1', 2)
        await rememberModule('m1', 'Mod One', MODULE_URL)

        const groups = await listing()

        expect(groups.map((group) => [group.ownerKey, group.kind, group.ownerName])).toEqual([
            ['m1', 'module', 'Mod One'],
            ['run:s1', 'schedule', message.slice(0, 80)],
            ['run:gone', 'schedule', null],
        ])
        expect(groups[1].rows.map((row) => [row.status, row.serverName, row.ownerKey])).toEqual([
            ['current', 'Server secret1', 'run:s1'],
            ['current', 'Server plain1', 'run:s1'],
        ])
        expect(groups[1].rows[0].lines.join(' ')).toContain('API_TOKEN')
        expect(groups[2].rows[0].status).toBe('notSetUp')
        expect(JSON.stringify(groups)).not.toContain(CANARY)
    })

    /** The section mounted with the real engine and listing, after the last `boot`. */
    async function openSection() {
        const { mount, unmount, flushSync } = await import('svelte')
        const { default: RememberedPrograms } = await import('../../../../lib/Setting/Pages/Advanced/RememberedPrograms.svelte')
        const target = document.createElement('div')
        document.body.appendChild(target)
        const instance = mount(RememberedPrograms, { target })
        flushSync()
        return { target, close: async () => { await unmount(instance); target.remove() } }
    }

    const revokedEntries = async () => (await M.audit.listAudit()).filter((entry) => entry.dec === 'revoked')

    test('Revoke in the section asks the server, then writes one revoked entry, and shows no secret value', async () => {
        const rows = await nodeServer()
        setModule('m1', 'Mod One', { url: MODULE_URL })
        await rememberModule('m1', 'Mod One', MODULE_URL)
        const { language } = await import('../../../../lang')
        const { target, close } = await openSection()
        await vi.waitFor(() => expect(target.textContent).toContain('Mod One'))
        expect(target.textContent).toContain(language.utility.rememberedPrograms.helpHost)

        target.querySelector('button')!.click()
        await vi.waitFor(() => expect(target.textContent).toContain(language.utility.rememberedPrograms.empty))

        expect(rows).toEqual([])
        await M.audit.flushAudit()
        expect(await revokedEntries()).toEqual([expect.objectContaining({ src: 'settings', cap: 'stdio-call' })])
        expect(target.textContent).not.toContain(CANARY)
        await close()
    })

    test('a revoke the server refuses says so and writes no entry', async () => {
        const rows = await nodeServer({ revokeStatus: 500 })
        setModule('m1', 'Mod One', { url: MODULE_URL })
        await rememberModule('m1', 'Mod One', MODULE_URL)
        const { language } = await import('../../../../lang')
        const { target, close } = await openSection()
        await vi.waitFor(() => expect(target.querySelector('button')).not.toBeNull())

        target.querySelector('button')!.click()
        await vi.waitFor(() => expect(target.textContent).toContain(language.utility.rememberedPrograms.revokeFailed))

        expect(rows).toHaveLength(1)
        await M.audit.flushAudit()
        expect(await revokedEntries()).toEqual([])
        await close()
    })

    test('a server without the route lists nothing, and any other failure rejects', async () => {
        Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
        const programs = await import('../nodePrograms')
        let status = 404
        programs.setNodeProgramsSourceForTests({ authHeader: async () => 'auth', fetch: async () => new Response('', { status }) })

        expect(await M.list.listRememberedPrograms(setReader())).toEqual({ mode: 'loaded', groups: [] })
        status = 500
        await expect(M.list.listRememberedPrograms(setReader())).rejects.toThrow()
    })
})
