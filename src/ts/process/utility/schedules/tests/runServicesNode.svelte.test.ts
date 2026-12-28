/**
 * The local programs picked for a scheduled run on the schedule runner's page of a Node server, through the run's own server
 * object.
 *
 * Real: the object, `spawnStdioClient`, `MCPClient`, the server link, the record writers, and the server's program module
 * (`mcpPrograms.cjs`) with its file and the synthetic MCP program as a real process. MOCKED: the platform flags, whether the page
 * is the runner's, the request sender (it calls the module directly, as the routes do), the vault, `sleep` (real time), alerts
 * and global API modules.
 */
import { spawn as realSpawn, spawnSync as realSpawnSync } from 'node:child_process'
import * as nodeFs from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, URL as NodeUrl } from 'node:url'
import { writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'
import type { ByteStore } from '../../../../storage/store/contract'

vi.mock(import('../../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selectedCharID: writable(-1), selIdState: { selId: -1 } } as typeof import('../../../../stores.svelte')
})

const h = vi.hoisted(() => ({ runner: true, store: null as ByteStore | null }))

vi.mock('../../../../platform', () => ({ isTauri: false, isNodeServer: true }))
vi.mock('../runnerPage', async (importOriginal) => ({ ...(await importOriginal<typeof import('../runnerPage')>()), isRunnerPage: () => h.runner }))
vi.mock('../../../../storage/tauriByteTransport', () => ({ isAndroidTransport: () => false, transportKind: () => 'other' }))
vi.mock(import('../../../../network/untrustedFetch'), async (importOriginal) => ({
    ...await importOriginal(),
    nodeLibraryCaps: async () => ({ ok: true, workspace: true, libraryProxy: true, privateProxy: false, scheduleRunner: true, serverClockOffset: 0, workspaceUndo: 'default' }),
    nodeLibraryAvailable: async () => true,
}))
vi.mock('../../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../../../storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('../../../../skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../../../../globalApi.svelte', () => ({
    fetchNative: vi.fn(), globalFetch: vi.fn(), openURL: vi.fn(),
    addFetchLog: vi.fn(() => ({ success: true, response: '' })),
    fetchLogRedactor: () => (_field: string, text: string) => text,
}))
vi.mock('../../../../alert', () => ({ alertInput: vi.fn(async () => ''), alertError: vi.fn(), waitUnreadNotice: vi.fn(async () => {}), alertConfirm: vi.fn(async () => false) }))
vi.mock('../../../../util', () => ({ sleep: async (ms: number) => { await new Promise<void>((resolve) => { setTimeout(resolve, ms) }) } }))

import { DBState } from '../../../../stores.svelte'
import { createMemoryByteStore } from '../../../files/tests/memoryByteStore'
import { setNodeProgramsSourceForTests } from '../../../mcp/nodePrograms'
import { libraryProgram } from '../../../mcp/stdioApprovalList'
import { defHash } from '../../../mcp/library/mcpServerHash'
import { createRunServices, type RunServices } from '../runServices'
import type { ScheduleArmAuth } from '../scheduleState'
import { addStdio, armOf, connectionKey, recordOf, resetWire, stdioUrlOf, wire } from './runServicesRig'

const requireModule = createRequire(import.meta.url)
const serverDir = fileURLToPath(new NodeUrl('../../../../../../server/node', import.meta.url))
const SERVER_PROGRAM = fileURLToPath(new NodeUrl('../../../mcp/tests/fixtures/syntheticMcpServer.cjs', import.meta.url))
const SCHEDULE = 'sched-1'
const OWNER = `run:${SCHEDULE}`
const ENV: [string, string][] = [['SYN_NO_CHILD', '1']]

type Answer = { status: number, body: unknown }
type Route = (body: unknown, from: { runner: boolean }) => Answer | Promise<Answer>
type Programs = {
    setRun: Route, start: Route, send: Route, follow: Route, stop: Route
    ownAdd: (body: { program: string }) => Answer
    stopAll: () => void
}
const { createMcpPrograms } = requireModule(join(serverDir, 'mcpPrograms.cjs')) as { createMcpPrograms: (deps: object) => Programs }

const made: Array<{ programs: Programs, dir: string }> = []
const services: RunServices[] = []
let children: number[]
let routes: string[]
let controller: AbortController
let current: ScheduleArmAuth | null

/** The server's program module, and the page's requests handed to it as the routes would. */
function serve(enabled = true): Programs {
    const dir = nodeFs.mkdtempSync(join(tmpdir(), 'risu-run-programs-'))
    const programs = createMcpPrograms({
        enabled, saveDir: dir, fs: nodeFs,
        spawn: (file: string, args: string[], options: object) => {
            const child = realSpawn(file, args, options)
            // The server also spawns the tools it ends a tree with.
                if (args.includes(SERVER_PROGRAM)) {
                    children.push(child.pid!)
                }
            return child
        },
        spawnSync: realSpawnSync, kill: (pid: number, signal: string) => process.kill(pid, signal), env: process.env,
        platform: process.platform, execPath: process.execPath, homedir: dir, tmpdir: dir, log: () => {},
    })
    made.push({ programs, dir })
    const handlers: Record<string, Route | undefined> = {
        'run-approvals': programs.setRun, start: programs.start, send: programs.send, follow: programs.follow, stop: programs.stop,
    }
    setNodeProgramsSourceForTests({
        authHeader: async () => 'auth',
        fetch: async (url, init) => {
            const route = url.slice(url.lastIndexOf('/') + 1)
            routes.push(route)
            const answer = await handlers[route]!(JSON.parse(String(init.body)), { runner: true })
            return new Response(JSON.stringify(answer.body), { status: answer.status })
        },
    })
    return programs
}

/** A server that refuses every start with one code. */
function refuse(code: string, status: number): void {
    setNodeProgramsSourceForTests({
        authHeader: async () => 'auth',
        fetch: async () => new Response(JSON.stringify({ ok: false, code }), { status }),
    })
}

function addProgram(id = 'one', input: Parameters<typeof addStdio>[2] = {}): void {
    addStdio(id, 'Prog', { command: 'node', args: [SERVER_PROGRAM], env: ENV, ...input })
}

/** The tick and the save: the server holds a yes for exactly what the pick starts with now. */
async function allow(programs: Programs, ...ids: string[]): Promise<void> {
    const hashes: string[] = []
    for (const id of ids) {
        const found = await libraryProgram(id, defHash(recordOf(id)), connectionKey)
        hashes.push(found!.hash)
    }
    expect(await programs.setRun({ owner: OWNER, hashes, add: true }, { runner: false })).toMatchObject({ status: 200 })
}

function make(): RunServices {
    const made = createRunServices(controller.signal, { connectionKey }, SCHEDULE)
    made.sync(current)
    services.push(made)
    return made
}

const open = async (run: RunServices) => (await run.open(async () => current)).map((entry) => entry.name)
const whyOf = (run: RunServices) => run.report()!.servers[0].why
const alive = (pid: number): boolean => {
    try {
        process.kill(pid, 0)
        return true
    } catch {
        return false
    }
}

beforeAll(async () => {
    await Promise.all([
        import('../../../mcp/stdioSpawn'), import('../../../mcp/stdioSpec'), import('../../runServerTools'),
        import('../../../mcp/libraryTransport'), import('../../../mcp/mcplib'), import('../../advertisedFor'),
        import('../../../mcp/library/mcpOAuthStore'), import('../../../../connections/keyAccess'), import('../../../../secretRef'),
    ])
}, 120_000)

beforeEach(() => {
    Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
    DBState.db = {} as unknown as Database
    resetWire()
    h.runner = true
    h.store = createMemoryByteStore()
    controller = new AbortController()
    current = null
    children = []
    routes = []
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    for (const run of services.splice(0)) {
        run.close()
    }
    for (const { programs, dir } of made.splice(0)) {
        programs.stopAll()
        nodeFs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    }
    setNodeProgramsSourceForTests()
    Reflect.deleteProperty(globalThis, '__NODE__')
    vi.restoreAllMocks()
})

describe('T10 a picked program on the schedule runner\'s page', () => {
    test('it is offered, its tool answers, and its process is gone when the run closes', async () => {
        const programs = serve()
        addProgram()
        await allow(programs, 'one')
        current = armOf('one')
        const run = make()

        expect(await open(run)).toContain('counter')
        const answer = await run.call(stdioUrlOf('one'), 'counter', {})
        expect(answer.content).toEqual([{ type: 'text', text: '1' }])
        expect(whyOf(run)).toBeUndefined()
        expect(children).toHaveLength(1)

        run.close()

        await vi.waitFor(() => expect(alive(children[0])).toBe(false), { timeout: 10_000 })
    }, 60_000)

    test('a program the server lists as its own starts, though the page\'s own list does not hold it', async () => {
        const programs = serve()
        expect(programs.ownAdd({ program: process.execPath })).toMatchObject({ status: 200 })
        addProgram('one', { command: process.execPath })
        await allow(programs, 'one')
        current = armOf('one')
        const run = make()

        expect(await open(run)).toContain('pids')
    }, 60_000)

    test('a page that is not the runner\'s starts nothing and asks the server for nothing', async () => {
        const programs = serve()
        addProgram()
        await allow(programs, 'one')
        h.runner = false
        current = armOf('one')
        const run = make()

        expect(await open(run)).toEqual([])
        expect(whyOf(run)).toBe('program')
        expect(routes).toEqual([])
    })

    test('no yes: the program is not started and is reported as needing permission again', async () => {
        serve()
        addProgram()
        current = armOf('one')
        const run = make()

        expect(await open(run)).toEqual([])
        expect(whyOf(run)).toBe('program-save-again')
        expect(children).toEqual([])
    })

    test('a secret value changed after the save: the old yes does not fit it', async () => {
        const programs = serve()
        addProgram('one', { slots: [{ slot: 'API_TOKEN', use: 'env' }] })
        wire.keys.set('mcp:one:API_TOKEN', 'first')
        await allow(programs, 'one')
        current = armOf('one')
        const before = make()
        expect(await open(before)).toContain('counter')
        before.close()

        wire.keys.set('mcp:one:API_TOKEN', 'second')
        const after = make()

        expect(await open(after)).toEqual([])
        expect(whyOf(after)).toBe('program-save-again')
    }, 60_000)

    test('programs off on the server: reported as a program the run could not start', async () => {
        serve(false)
        addProgram()
        current = armOf('one')
        const run = make()

        expect(await open(run)).toEqual([])
        expect(whyOf(run)).toBe('program')
        expect(children).toEqual([])
    })
})

describe('T11 why the server would not start a program', () => {
    test.each([
        ['approval-needed', 403, 'program-save-again'],
        ['not-installed', 409, 'program-not-installed'],
        ['too-many', 429, 'program-limit'],
        ['not-allowed', 403, 'program-not-listed'],
        ['off', 404, 'program'],
        ['start-failed', 500, 'program-stopped'],
        ['bad-request', 400, 'program-stopped'],
    ])('%s is reported', async (code, status, why) => {
        refuse(code, status)
        addProgram()
        current = armOf('one')
        const run = make()

        expect(await open(run)).toEqual([])
        expect(whyOf(run)).toBe(why)
    })
})
