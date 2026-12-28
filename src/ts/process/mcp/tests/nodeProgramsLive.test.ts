// @vitest-environment node
/**
 * The `/api/mcp-programs/*` routes of the real `server/node/server.cjs` with the synthetic MCP program of
 * `fixtures/syntheticMcpServer.cjs`. They protect: with the setting off nothing starts, no request without a known key is
 * read on any route, the schedule runner's key is read only on the four routes of a program and reaches only the programs
 * of its scheduled runs, on a yes it cannot give itself, a program and everything it started end with the last page or
 * with the server, and the page's own code (`spawnStdioClient` with the Node link) reaches it.
 *
 * L1 runs the real link, spawn body and `MCPClient`; platform, alert, language and network modules they import are mocked.
 */
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { startNodeServer, type NodeServerFixture } from 'src/ts/storage/tests/nodeServerFixture'
import { createKeyPair, FAST_RUNNER_POLL, loginAndPair, loginWithKey, type TestKeyPair } from 'src/ts/storage/tests/nodeScheduleKeys'
import { createNodeProgramLink, nodeAddOwnProgram, nodeApprove, nodeCheckOwnProgram, nodeListOwnPrograms, nodeRemoveOwnProgram, setNodeProgramsSourceForTests } from '../nodePrograms'
import { spawnStdioClient } from '../stdioSpawn'

vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: true }))
vi.mock('src/ts/util', () => ({ sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)) }))
vi.mock('src/ts/globalApi.svelte', () => ({ openURL: vi.fn() }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(), alertInput: vi.fn() }))
vi.mock('src/ts/network/untrustedFetch', () => ({ untrustedNativeFetch: vi.fn() }))
vi.mock('src/lang', () => ({ language: {} }))

const requireModule = createRequire(import.meta.url)
const launch = requireModule(fileURLToPath(new URL('../../../../../server/node/mcpProgramLaunch.cjs', import.meta.url))) as {
    childEnv(env: NodeJS.ProcessEnv, pairs: [string, string][], options: { platform: string, execPath: string }): Record<string, string>
    resolveLaunch(command: string, args: string[], options: object): { file: string, args: string[] } | string
}

const SERVER_PROGRAM = fileURLToPath(new URL('./fixtures/syntheticMcpServer.cjs', import.meta.url))
const ROUTES = ['approved', 'approve', 'run-approvals', 'start', 'send', 'follow', 'stop', 'list', 'revoke', 'restore-clear', 'own-list', 'own-check', 'own-add', 'own-remove'] as const
/** The routes the schedule runner's key is read on. */
const PROGRAM_ROUTES: readonly string[] = ['start', 'send', 'follow', 'stop']

interface Reply {
    status: number
    json: { code?: string, program?: string, ok?: boolean, messages?: { n: number, text: string }[], mcpPrograms?: number, approved?: boolean }
}

let fx: NodeServerFixture
let markers: string
const pids: number[] = []

async function post(route: string, body: unknown, auth?: string): Promise<Reply> {
    const response = await fetch(`${fx.baseUrl}/api/mcp-programs/${route}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'risu-auth': auth ?? await fx.authHeader() },
        body: JSON.stringify(body),
    })
    return { status: response.status, json: await response.json() as Reply['json'] }
}

async function caps(auth?: string): Promise<Reply> {
    const response = await fetch(`${fx.baseUrl}/api/caps`, { headers: { 'risu-auth': auth ?? await fx.authHeader() } })
    return { status: response.status, json: await response.json() as Reply['json'] }
}

function hashOf(args: string[], env: [string, string][]): string {
    const entries = [...env].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return createHash('sha256').update(JSON.stringify(['risu-mcp-stdio/1', 'node', args, entries])).digest('hex')
}

function alive(pid: number): boolean {
    try {
        process.kill(pid, 0)
        return true
    } catch {
        return false
    }
}

async function until(what: () => boolean): Promise<void> {
    const deadline = Date.now() + 15_000
    while (!what()) {
        if (Date.now() > deadline) {
            throw new Error('timed out')
        }
        await new Promise((resolve) => setTimeout(resolve, 50))
    }
}

beforeAll(async () => {
    markers = await mkdtemp(join(tmpdir(), 'risu-mcp-live-'))
    fx = await startNodeServer({ env: { ...FAST_RUNNER_POLL, RISU_MCP_PROGRAMS: '1' } })
}, 60_000)

afterAll(async () => {
    for (const pid of pids) {
        if (alive(pid)) {
            process.kill(pid, 'SIGKILL')
        }
    }
    await fx?.stop()
    await rm(markers, { recursive: true, force: true })
})

describe('L2: the setting', () => {
    test('on, the program starts, answers and is stopped with its child; off, nothing starts or is fed', async () => {
        const marker = join(markers, 'l2')
        const env: [string, string][] = [['SYN_MARKER', marker]]
        const args = [SERVER_PROGRAM]
        const owners = ['ws:00000000-0000-4000-8000-000000000001']
        const hash = hashOf(args, env)
        const start = { page: 'page', follower: 'f', owners, command: 'node', args, env }

        expect((await caps()).json.mcpPrograms).toBe(1)
        expect((await post('start', start)).json).toEqual({ ok: false, code: 'approval-needed' })
        expect((await post('approve', { page: 'page', owner: owners[0], hash, choice: 'remember' })).status).toBe(200)
        const begun = await post('start', start)
        expect(begun.status).toBe(200)
        const program = begun.json.program!
        await until(() => existsSync(marker))

        const message = { jsonrpc: '2.0', id: 'call', method: 'tools/call', params: { name: 'pids' } }
        expect((await post('send', { program, follower: 'f', n: 1, message })).status).toBe(200)
        const answered = await post('follow', { program, follower: 'f', after: 0, waitMs: 15_000 })
        const tool = JSON.parse(JSON.parse(answered.json.messages![0].text).result.content[0].text) as { pid: number, childPid: number }
        pids.push(tool.pid, tool.childPid)
        expect((await post('stop', { program, follower: 'f', now: true })).status).toBe(200)
        await until(() => !alive(tool.pid) && !alive(tool.childPid))

        await rm(marker)
        await fx.restart({ env: { ...FAST_RUNNER_POLL, RISU_MCP_PROGRAMS: '' } })
        expect((await caps()).json.mcpPrograms).toBe(0)
        for (const [route, body] of [
            ['approved', { page: 'page', owners, hash }],
            ['approve', { page: 'page', owner: owners[0], hash, choice: 'remember' }],
            ['start', start],
            ['send', { program, follower: 'f', n: 2, message }],
            ['follow', { program, follower: 'f', after: 0, waitMs: 0 }],
            ['own-list', {}],
            ['own-check', { program: 'python' }],
            ['own-add', { program: 'python' }],
            ['own-remove', { program: 'python' }],
        ] as const) {
            expect((await post(route, body)).status, route).toBe(404)
        }
        expect(existsSync(marker)).toBe(false)
        expect((await post('list', {})).status).toBe(200)

        await fx.restart({ env: { ...FAST_RUNNER_POLL, RISU_MCP_PROGRAMS: 'yes-SECRET' } })
        expect(fx.output()).toContain('RISU_MCP_PROGRAMS is not 1')
        expect(fx.output()).not.toContain('yes-SECRET')
        await fx.restart({ env: { ...FAST_RUNNER_POLL, RISU_MCP_PROGRAMS: '1' } })
        expect(fx.output()).toContain('MCP programs] On')
    }, 90_000)

    test('a body that cannot be parsed is answered without its text, and nothing is logged of it', async () => {
        const response = await fetch(`${fx.baseUrl}/api/mcp-programs/start`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'risu-auth': await fx.authHeader() },
            body: '{"args":["SECRET-BODY"',
        })
        expect(response.status).toBe(400)
        expect(await response.json()).toEqual({ ok: false, code: 'bad-request' })
        expect(fx.output()).not.toContain('SECRET-BODY')
    })
})

/** Declares a large body, sends a part and never ends the request; the answer, if one comes first. */
function stalled(route: string, auth: string | undefined, part: string): Promise<{ status: number, body: string }> {
    return new Promise((resolve, reject) => {
        const headers: Record<string, string> = { 'content-type': 'application/json', 'content-length': String(1024 * 1024) }
        if (auth !== undefined) {
            headers['risu-auth'] = auth
        }
        const request = httpRequest(`${fx.baseUrl}/api/mcp-programs/${route}`, { method: 'POST', headers }, (response) => {
            let body = ''
            response.on('data', (chunk) => { body += chunk })
            response.on('end', () => {
                clearTimeout(timer)
                request.destroy()
                resolve({ status: response.statusCode ?? 0, body })
            })
        })
        const timer = setTimeout(() => {
            request.destroy()
            reject(new Error(`${route}: no answer before the body ended`))
        }, 5000)
        request.on('error', () => undefined)
        request.write(part)
    })
}

describe('L3: signed-in pages only', () => {
    let runner: TestKeyPair
    const owners = [['ws:00000000-0000-4000-8000-000000000002'], ['mod:a-module']]

    beforeAll(async () => {
        runner = await createKeyPair()
        await loginAndPair(fx.baseUrl, fx.saveDir, runner)
    }, 60_000)

    test('no header and a bad token are refused on every route, and the runner\'s key on all but the four program routes, before the body is read', async () => {
        const stranger = await createKeyPair()
        const callers: [string, () => Promise<string | undefined>, number][] = [
            ['no header', async () => undefined, 400],
            ['a bad token', async () => await stranger.badSignatureToken(), 400],
            ['the runner', async () => await runner.token(), 403],
        ]
        for (const [label, auth, status] of callers) {
            for (const route of ROUTES) {
                if (status === 403 && PROGRAM_ROUTES.includes(route)) {
                    continue
                }
                for (const list of owners) {
                    const answer = await stalled(route, await auth(), `{"page":"p","owners":${JSON.stringify(list)},"owner":${JSON.stringify(list[0])},`)
                    expect(answer.status, `${label} ${route} ${list[0]}`).toBe(status)
                    if (status === 403) {
                        expect(answer.body).toContain('schedule-runner-refused')
                    }
                }
            }
        }
    }, 60_000)

    test('on the four program routes the runner\'s key is refused for a workspace and a module after the body', async () => {
        const auth: Caller = () => runner.token()
        for (const list of owners) {
            const start = { page: 'p', follower: 'f', owners: list, command: 'node', args: [SERVER_PROGRAM], env: [], runner: false }
            const answer = await request(fx, 'start', start, auth)
            expect([answer.status, answer.json.code], list[0]).toEqual([400, 'bad-request'])
        }
        const program = await startOn(fx, 'mod:a-module', 'page-follower')
        const calls: [string, object][] = [
            ['send', { program, follower: 'page-follower', n: 1, message: { jsonrpc: '2.0', id: 'x', method: 'ping' } }],
            ['follow', { program, follower: 'page-follower', after: 0, waitMs: 0 }],
            ['stop', { program, follower: 'page-follower', now: true }],
        ]
        for (const [route, body] of calls) {
            const answer = await request(fx, route, { ...body, runner: false }, auth)
            expect([answer.status, answer.json.code], route).toEqual([404, 'gone'])
        }
        expect((await request(fx, 'follow', { program, follower: 'page-follower', after: 0, waitMs: 0 })).status).toBe(200)
        expect((await request(fx, 'stop', { program, follower: 'page-follower', now: true })).status).toBe(200)
    }, 60_000)

    test('a runner binding that cannot be read refuses the four program routes to everybody', async () => {
        const binding = join(fx.saveDir, '__schedule-runner.json')
        const saved = await readFile(binding, 'utf8')
        await rm(binding, { force: true })
        await mkdir(binding)
        try {
            for (const route of PROGRAM_ROUTES) {
                const answer = await stalled(route, await fx.authHeader(), '{"page":"p",')
                expect(answer.status, route).toBe(500)
                expect(answer.body).toContain('schedule-runner-io')
            }
        } finally {
            await rm(binding, { recursive: true })
            await writeFile(binding, saved)
        }
    }, 60_000)

    test('the runner\'s caps say 0 and a page\'s say 1', async () => {
        expect((await caps(await runner.token())).json.mcpPrograms).toBe(0)
        expect((await caps()).json.mcpPrograms).toBe(1)
    })

    test('a runner binding that cannot be read leaves caps answering with 0', async () => {
        const binding = join(fx.saveDir, '__schedule-runner.json')
        await rm(binding, { force: true })
        await mkdir(binding)
        const answer = await caps()
        expect(answer.status).toBe(200)
        expect(answer.json.mcpPrograms).toBe(0)
        await rm(binding, { recursive: true })
    })
})

/** A sign-in of the fixture's key, or the header given. */
type Caller = () => Promise<string>

async function request(server: NodeServerFixture, route: string, body: unknown, auth: Caller = () => server.authHeader()): Promise<Reply> {
    const response = await fetch(`${server.baseUrl}/api/mcp-programs/${route}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'risu-auth': await auth() },
        body: JSON.stringify(body),
    })
    return { status: response.status, json: await response.json() as Reply['json'] }
}

/** The pids the `pids` tool of the synthetic program reports, asked as follower `follower`. */
async function pidsOf(server: NodeServerFixture, program: string, follower: string, id: string, n: number, auth?: Caller): Promise<{ pid: number, childPid: number | null }> {
    const message = { jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'pids' } }
    expect((await request(server, 'send', { program, follower, n, message }, auth)).status).toBe(200)
    const answer = await request(server, 'follow', { program, follower, after: n - 1, waitMs: 15_000 }, auth)
    const found = JSON.parse(JSON.parse(answer.json.messages![0].text).result.content[0].text) as { pid: number, childPid: number | null }
    pids.push(found.pid, ...(found.childPid === null ? [] : [found.childPid]))
    return found
}

/** One remembered and started program of `owner` on `server`. */
async function startOn(server: NodeServerFixture, owner: string, follower: string, env: [string, string][] = []): Promise<string> {
    const args = [SERVER_PROGRAM]
    const hash = hashOf(args, env)
    expect((await request(server, 'approve', { page: 'page', owner, hash, choice: 'remember' })).status).toBe(200)
    const begun = await request(server, 'start', { page: 'page', follower, owners: [owner], command: 'node', args, env })
    expect(begun.status).toBe(200)
    return begun.json.program!
}

const ON = { ...FAST_RUNNER_POLL, RISU_MCP_PROGRAMS: '1' }
const SHORT = { ...ON, RISU_MCP_PROGRAMS_GONE_MS: '5000' }
const gone = (...list: (number | null)[]) => until(() => list.every((pid) => pid === null || !alive(pid)))

describe('L1: the page\'s own code', () => {
    let server: NodeServerFixture

    beforeAll(async () => {
        server = await startNodeServer({ env: { ...SHORT, RISU_X_KEY: 'server-secret', NODE_OPTIONS: '' } })
    }, 60_000)

    afterAll(async () => {
        setNodeProgramsSourceForTests()
        await server?.stop()
    })

    test('starts, lists, calls, is joined by a new page with the same process and ends with the last page', async () => {
        setNodeProgramsSourceForTests({ url: `${server.baseUrl}/api/mcp-programs`, authHeader: () => server.authHeader() })
        const env = { SYN_MARKER: join(markers, 'l1') }
        const args = [SERVER_PROGRAM]
        const hash = hashOf(args, Object.entries(env))
        await nodeApprove('ws:l1', hash, 'remember')

        const page = async () => {
            const link = createNodeProgramLink({ owners: ['ws:l1'], endForAll: () => false })
            return await spawnStdioClient('wsmcp:stdio/l1', 'node', args, env, {
                client: { oauth: 'off' }, signal: new AbortController().signal, loadShell: link.loadShell, beforeCreate: () => true, onClose: () => {},
            })
        }
        const report = async <T>(client: Awaited<ReturnType<typeof page>>, name: string): Promise<T> => {
            const content = await client.callTool(name, {})
            return JSON.parse((content[0] as { text: string }).text) as T
        }

        const first = await page()
        expect((await first.getToolList()).map((tool) => tool.name)).toContain('pids')
        const before = await report<{ pid: number, childPid: number }>(first, 'pids')
        pids.push(before.pid, before.childPid)
        // The first page is left without a word, as a closed tab is.
        const second = await page()
        const after = await report<{ pid: number, childPid: number }>(second, 'pids')
        expect(after).toEqual(before)

        const allowed = new Set(Object.keys(launch.childEnv(process.env, [['SYN_MARKER', '']], { platform: process.platform, execPath: process.execPath })).map((name) => name.toLowerCase()))
        // Node's own spawn on Windows adds the variables a process cannot run without, LOGONSERVER among them.
        if (process.platform === 'win32') {
            allowed.add('logonserver')
        }
        const names = await report<string[]>(second, 'envNames')
        expect(names.map((name) => name.toLowerCase()).filter((name) => !allowed.has(name))).toEqual([])
        expect(names.filter((name) => name.startsWith('RISU_'))).toEqual([])

        await gone(before.pid, before.childPid)
        first.destroy()
        second.destroy()
    }, 60_000)
})

describe('L4: two signed-in clients', () => {
    let server: NodeServerFixture

    beforeAll(async () => {
        server = await startNodeServer({ env: ON })
    }, 60_000)

    afterAll(async () => {
        await server?.stop()
    })

    test('a yes of one admits the other; a restore clear ends the program and both must ask again', async () => {
        const other = await createKeyPair()
        expect((await loginWithKey(server.baseUrl, other)).status).toBe(200)
        const second: Caller = () => other.token()
        const owners = ['ws:l4']
        const args = [SERVER_PROGRAM]
        const program = await startOn(server, owners[0], 'a')
        const running = await pidsOf(server, program, 'a', 'one', 1)
        const hash = hashOf(args, [])
        const start = { page: 'other-page', follower: 'b', owners, command: 'node', args, env: [] }

        expect((await request(server, 'approved', { page: 'other-page', owners, hash }, second)).json.approved).toBe(true)
        expect((await request(server, 'start', start, second)).json.program).toBe(program)

        expect((await request(server, 'restore-clear', {}, second)).status).toBe(200)
        await gone(running.pid, running.childPid)
        for (const [auth, page] of [[second, 'other-page'], [() => server.authHeader(), 'page']] as const) {
            expect((await request(server, 'approved', { page, owners, hash }, auth)).json.approved).toBe(false)
            expect((await request(server, 'start', { ...start, page }, auth)).json.code).toBe('approval-needed')
        }
    }, 60_000)
})

describe('L5: the server ends', () => {
    let server: NodeServerFixture

    afterAll(async () => {
        await server?.stop()
    })

    /** A server that ends itself by `process.exit` when `trigger` appears, which runs its exit hooks. */
    async function exitingServer(trigger: string): Promise<NodeServerFixture> {
        const preload = join(markers, 'exit-on-file.cjs')
        await writeFile(preload, `const fs = require('fs'); setInterval(() => { if (fs.existsSync(${JSON.stringify(trigger)})) { process.exit(0) } }, 50).unref()\n`)
        return await startNodeServer({ env: ON, nodeArgs: ['--require', preload] })
    }

    test('`process.exit` with two running trees leaves no process', async () => {
        const trigger = join(markers, 'exit-now')
        server = await exitingServer(trigger)
        const one = await pidsOf(server, await startOn(server, 'ws:l5a', 'f'), 'f', 'a', 1)
        const two = await pidsOf(server, await startOn(server, 'ws:l5b', 'f'), 'f', 'b', 1)

        await writeFile(trigger, '')

        await gone(one.pid, one.childPid, two.pid, two.childPid)
        await server.stop()
    }, 60_000)

    test.skipIf(process.platform === 'win32')('SIGTERM leaves no process of the tree', async () => {
        server = await startNodeServer({ env: ON })
        const running = await pidsOf(server, await startOn(server, 'ws:l5', 'f'), 'f', 'a', 1)

        await server.halt('SIGTERM')

        await gone(running.pid, running.childPid)
        await server.stop()
    }, 60_000)

    test('a hard kill ends a program that ends when its input closes', async () => {
        server = await startNodeServer({ env: ON })
        // Without its stdin-ignoring child: after a hard kill nothing of the server runs to end one.
        const running = await pidsOf(server, await startOn(server, 'ws:l5', 'f', [['SYN_NO_CHILD', '1']]), 'f', 'a', 1)

        await server.halt('hard')

        await gone(running.pid)
        await server.stop()
    }, 60_000)
})

const npx = launch.resolveLaunch('npx', [], { platform: process.platform, execPath: process.execPath, env: process.env, fs: requireModule('node:fs') })

describe('L6: npx with a local package', () => {
    let server: NodeServerFixture

    afterAll(async () => {
        await server?.stop()
    })

    test.skipIf(typeof npx === 'string')(`difficult arguments arrive unchanged and the tree ends${typeof npx === 'string' ? ' (skipped: npm is not installed next to Node)' : ''}`, async () => {
        server = await startNodeServer({ env: ON })
        const packageDir = join(markers, 'syn-package')
        await mkdir(packageDir)
        await writeFile(join(packageDir, 'package.json'), JSON.stringify({ name: 'risu-syn-mcp', version: '1.0.0', bin: 'bin.js' }))
        await writeFile(join(packageDir, 'bin.js'), `#!/usr/bin/env node\nrequire(${JSON.stringify(SERVER_PROGRAM)})\n`, { mode: 0o755 })
        const difficult = ['a b', 'x&calc', '"q"', '%PATH%', '^|>', 'C:\\t\\']
        const args = ['-y', '--offline', packageDir, ...difficult]
        const env: [string, string][] = [['npm_config_cache', join(markers, 'npm-cache')], ['SYN_NO_CHILD', '1']]
        const hash = createHash('sha256').update(JSON.stringify(['risu-mcp-stdio/1', 'npx', args, [...env].sort(([a], [b]) => (a < b ? -1 : 1))])).digest('hex')
        expect((await request(server, 'approve', { page: 'page', owner: 'ws:l6', hash, choice: 'remember' })).status).toBe(200)
        const begun = await request(server, 'start', { page: 'page', follower: 'f', owners: ['ws:l6'], command: 'npx', args, env })
        expect(begun.status).toBe(200)
        const program = begun.json.program!

        const message = { jsonrpc: '2.0', id: 'args', method: 'tools/call', params: { name: 'args' } }
        expect((await request(server, 'send', { program, follower: 'f', n: 1, message })).status).toBe(200)
        let answer = await request(server, 'follow', { program, follower: 'f', after: 0, waitMs: 20_000 })
        while (answer.json.messages?.length === 0) {
            answer = await request(server, 'follow', { program, follower: 'f', after: 0, waitMs: 20_000 })
        }
        expect(JSON.parse(JSON.parse(answer.json.messages![0].text).result.content[0].text)).toEqual(difficult)

        const running = await pidsOf(server, program, 'f', 'pids', 2)
        expect((await request(server, 'stop', { program, follower: 'f', now: true })).status).toBe(200)
        await gone(running.pid)
    }, 90_000)
})

describe('L5: the own programs', () => {
    let server: NodeServerFixture
    const OWN_FILE = '__mcp-own-programs.json'
    const ownFile = () => join(server.saveDir, OWN_FILE)

    beforeAll(async () => {
        server = await startNodeServer({ env: ON })
    }, 60_000)

    afterAll(async () => {
        setNodeProgramsSourceForTests()
        await server?.stop()
    })

    test('the page adds, lists and removes; the key routes and the key list never reach the file, and a restore clear keeps it', async () => {
        setNodeProgramsSourceForTests({ url: `${server.baseUrl}/api/mcp-programs`, authHeader: () => server.authHeader() })
        const program = process.execPath
        expect(await nodeCheckOwnProgram(program)).toEqual({ ok: true, program })
        expect(existsSync(ownFile())).toBe(false)
        expect(await nodeAddOwnProgram(program)).toEqual({ ok: true, program })
        expect(await nodeListOwnPrograms()).toEqual({ state: 'loaded', programs: [program] })
        const bytes = await readFile(ownFile(), 'utf8')

        const headers = async (extra: Record<string, string>) => ({ 'risu-auth': await server.authHeader(), ...extra })
        const read = await fetch(`${server.baseUrl}/api/read`, { headers: await headers({ 'file-path': OWN_FILE }) })
        expect(read.status).toBe(400)
        const write = await fetch(`${server.baseUrl}/api/write`, {
            method: 'POST', headers: await headers({ 'file-path': OWN_FILE, 'content-type': 'application/octet-stream' }), body: 'x',
        })
        expect(write.status).toBe(400)
        const remove = await fetch(`${server.baseUrl}/api/remove`, { headers: await headers({ 'file-path': OWN_FILE }) })
        expect(remove.status).toBe(400)
        const list = await (await fetch(`${server.baseUrl}/api/list`, { headers: await headers({}) })).json() as { content: string[] }
        expect(list.content.filter((key) => key === '' || key.includes('own-programs'))).toEqual([])

        await request(server, 'restore-clear', {})
        expect(await readFile(ownFile(), 'utf8')).toBe(bytes)
        expect(await nodeRemoveOwnProgram(program)).toEqual({ ok: true })
        expect(await nodeListOwnPrograms()).toEqual({ state: 'loaded', programs: [] })
        expect(server.output()).not.toContain(program)
    }, 60_000)

    test('an added program starts after a yes and not after it is removed', async () => {
        setNodeProgramsSourceForTests({ url: `${server.baseUrl}/api/mcp-programs`, authHeader: () => server.authHeader() })
        const command = process.execPath
        const args = [SERVER_PROGRAM]
        const owner = 'ws:l5'
        const hash = createHash('sha256').update(JSON.stringify(['risu-mcp-stdio/1', command, args, []])).digest('hex')
        const start = { page: 'page', follower: 'f', owners: [owner], command, args, env: [] }
        expect((await request(server, 'approve', { page: 'page', owner, hash, choice: 'remember' })).status).toBe(200)
        expect((await request(server, 'start', start)).json.code).toBe('not-allowed')
        expect((await nodeAddOwnProgram(command)).ok).toBe(true)
        const begun = await request(server, 'start', start)
        expect(begun.status).toBe(200)
        expect((await nodeRemoveOwnProgram(command)).ok).toBe(true)
        expect((await request(server, 'start', { ...start, follower: 'g' })).json.code).toBe('not-allowed')
        await request(server, 'stop', { program: begun.json.program, follower: 'f', now: true })
    }, 60_000)
})

describe('L7: a scheduled run', () => {
    let server: NodeServerFixture
    let runner: TestKeyPair
    const env: [string, string][] = [['SYN_K', 'v']]
    const args = [SERVER_PROGRAM]
    const hash = hashOf(args, env)
    const FILE = '__mcp-programs.json'
    const rows = async () => (JSON.parse(await readFile(join(server.saveDir, FILE), 'utf8')) as { entries: { owner: string }[] }).entries
    const hidden: Caller = () => runner.token()
    const run = (owner = 'run:s1') => ({ page: 'hidden', follower: 'r', owners: [owner], command: 'node', args, env })

    beforeAll(async () => {
        server = await startNodeServer({ env: ON })
        runner = await createKeyPair()
        await loginAndPair(server.baseUrl, server.saveDir, runner)
        await writeFile(join(server.saveDir, FILE), JSON.stringify({ v: 1, entries: [{ owner: 'run:s1', hash, at: 1 }] }))
        await server.restart()
    }, 60_000)

    afterAll(async () => {
        await server?.stop()
    })

    test('the runner starts its ticked program beside a module\'s, and neither side reaches the other\'s', async () => {
        const begun = await request(server, 'start', run(), hidden)
        expect([begun.status, begun.json.code]).toEqual([200, undefined])
        const own = begun.json.program!
        const module = await startOn(server, 'mod:a', 'm', env)
        expect(module).not.toBe(own)
        const mine = await pidsOf(server, own, 'r', 'a', 1, hidden)
        const theirs = await pidsOf(server, module, 'm', 'b', 1)
        expect(theirs.pid).not.toBe(mine.pid)

        // A page's key, whatever the body claims.
        const claimed = await request(server, 'start', { ...run(), runner: true, forRun: true })
        expect([claimed.status, claimed.json.code]).toEqual([400, 'bad-request'])
        const message = { jsonrpc: '2.0', id: 'c', method: 'ping' }
        for (const [route, body] of [
            ['send', { program: own, follower: 'r', n: 5, message }],
            ['follow', { program: own, follower: 'r', after: 0, waitMs: 0 }],
            ['stop', { program: own, follower: 'r', now: true }],
        ] as const) {
            const answer = await request(server, route, { ...body, runner: true })
            expect([answer.status, answer.json.code], route).toEqual([404, 'gone'])
        }
        expect(alive(mine.pid)).toBe(true)

        const other = await request(server, 'start', run('run:s2'), hidden)
        expect([other.status, other.json.code]).toEqual([403, 'approval-needed'])

        expect((await request(server, 'stop', { program: own, follower: 'r', now: true }, hidden)).status).toBe(200)
        await gone(mine.pid, mine.childPid)
        await pidsOf(server, module, 'm', 'c', 2)
        expect((await request(server, 'stop', { program: module, follower: 'm', now: true })).status).toBe(200)
    }, 60_000)

    test('only a page gives and takes the yes', async () => {
        const body = { owner: 'run:s3', hashes: [hash], add: true }
        const refused = await request(server, 'run-approvals', body, hidden)
        expect([refused.status, refused.json.code]).toEqual([403, 'schedule-runner-refused'])
        expect((await rows()).map((row) => row.owner)).not.toContain('run:s3')
        expect((await request(server, 'start', run('run:s3'), hidden)).status).toBe(403)

        expect((await request(server, 'run-approvals', body)).status).toBe(200)
        const begun = await request(server, 'start', run('run:s3'), hidden)
        expect(begun.status).toBe(200)
        expect((await request(server, 'stop', { program: begun.json.program, follower: 'r', now: true }, hidden)).status).toBe(200)

        expect((await request(server, 'run-approvals', { owner: 'run:s3', hashes: [], add: false })).status).toBe(200)
        expect((await request(server, 'start', run('run:s3'), hidden)).status).toBe(403)
    }, 60_000)

    test('a restore clear takes the yes and ends the run\'s program', async () => {
        const begun = await request(server, 'start', run(), hidden)
        expect(begun.status).toBe(200)
        const running = await pidsOf(server, begun.json.program!, 'r', 'd', 1, hidden)
        expect((await request(server, 'restore-clear', {})).status).toBe(200)
        await gone(running.pid, running.childPid)
        expect(await rows()).toEqual([])
        expect((await request(server, 'start', run(), hidden)).json.code).toBe('approval-needed')
    }, 60_000)

    test('with the programs off nothing is given or started, and a yes is still taken back', async () => {
        expect((await request(server, 'run-approvals', { owner: 'run:s1', hashes: [hash], add: true })).status).toBe(200)
        await server.restart({ env: { ...FAST_RUNNER_POLL, RISU_MCP_PROGRAMS: '' } })
        expect((await request(server, 'start', run(), hidden)).json.code).toBe('off')
        expect((await request(server, 'run-approvals', { owner: 'run:s4', hashes: [hash], add: true })).json.code).toBe('off')
        expect((await request(server, 'run-approvals', { owner: 'run:s1', hashes: [], add: false })).status).toBe(200)
        expect(await rows()).toEqual([])
    }, 90_000)
})
