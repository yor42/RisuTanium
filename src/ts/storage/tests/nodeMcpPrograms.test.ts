// @vitest-environment node
/**
 * The MCP program modules of the Node server (`server/node/mcpPrograms.cjs` and `mcpProgramLaunch.cjs`), with real
 * files in a temp folder and, where a row names it, an injected clock, `spawn` and platform. They protect: no program
 * starts without the setting and a yes for exactly what runs, no secret reaches a log line or an answer, programs end
 * by their rules, and the server is the one client of each program.
 *
 * `RISU_NODE_SERVER_SCRIPT` runs the rows against the modules beside another server script.
 */
import { spawn as realSpawn, spawnSync as realSpawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import * as nodeFs from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, test } from 'vitest'
import { stdioSpecHash } from 'src/ts/process/mcp/stdioSpec'
import { extractRelease } from './nodeLiveServerFixture'
import vectors from 'src/ts/process/mcp/tests/ownProgramVectors.json'

const serverDir = process.env.RISU_NODE_SERVER_SCRIPT !== undefined
    ? dirname(process.env.RISU_NODE_SERVER_SCRIPT)
    : fileURLToPath(new URL('../../../../server/node', import.meta.url))
const requireModule = createRequire(import.meta.url)

type Pair = [string, string]
interface Answer {
    status: number
    body: { ok?: boolean, code?: string, approved?: boolean, program?: string, removed?: number, unreadable?: boolean, ended?: boolean, rows?: { owner: string, hash: string, at: number }[], messages?: { n: number, text: string }[] }
}
interface Programs {
    load(): void
    approved(body: object): Answer
    approve(body: object): Answer
    start(body: object, from?: { runner: boolean }): Promise<Answer>
    send(body: object, from?: { runner: boolean }): Answer
    follow(body: object, from?: { runner: boolean }): Promise<Answer>
    stop(body: object, from?: { runner: boolean }): Answer
    setRun(body: object): Answer
    list(): Answer
    revoke(body: object): Answer
    restoreClear(): Answer
    ownList(): { status: number, body: { programs?: string[], unreadable?: boolean, code?: string } }
    ownCheck(body: object): { status: number, body: { ok: boolean, program?: string, reason?: string, code?: string } }
    ownAdd(body: object): { status: number, body: { ok: boolean, program?: string, reason?: string, code?: string } }
    ownRemove(body: object): { status: number, body: { ok: boolean, reason?: string, code?: string } }
    stopAll(): void
    sweep(): void
}
interface SpawnCall { file: string, args: string[], options: { shell: boolean, cwd: string, env: Record<string, string>, detached: boolean, stdio: string[] } }
interface Deps {
    enabled: boolean
    saveDir: string
    fs: typeof nodeFs
    spawn: unknown
    spawnSync: unknown
    kill: (pid: number, signal: string) => void
    env: Record<string, string | undefined>
    platform: string
    execPath: string
    homedir: string
    tmpdir: string
    now: () => number
    setInterval: (fn: () => void, ms: number) => object
    clearInterval: (handle: object) => void
    log: (line: string) => void
}

const launch = requireModule(join(serverDir, 'mcpProgramLaunch.cjs')) as {
    programHash(command: string, args: string[], pairs: Pair[]): string
    checkOwnProgram(text: string, windows: boolean): { ok: true, program: string } | { ok: false, reason: string }
    resolveLaunch(command: string, args: string[], options: { platform: string, execPath: string, env: Record<string, string>, fs: object, ownPrograms?: string[] }): { file: string, args: string[] } | 'not-allowed' | 'not-installed'
    childEnv(env: Record<string, string>, pairs: Pair[], options: { platform: string, execPath: string }): Record<string, string>
}
const { createMcpPrograms } = requireModule(join(serverDir, 'mcpPrograms.cjs')) as { createMcpPrograms: (deps: Deps) => Programs }

const MINUTE = 60_000
const MIB = 1024 * 1024
const FILE_NAME = '__mcp-programs.json'

class FakeStdin extends EventEmitter {
    written: string[] = []
    writableLength = 0
    write(text: string): boolean {
        this.written.push(text)
        return true
    }
}

class FakeChild extends EventEmitter {
    stdin = new FakeStdin()
    stdout = new EventEmitter()
    constructor(readonly pid: number) {
        super()
    }
    /** The messages the server wrote to the program. */
    received(): { id?: string | number, method?: string, result?: unknown, error?: { code: number } }[] {
        return this.stdin.written.map((line) => JSON.parse(line))
    }
    say(message: object): void {
        this.stdout.emit('data', Buffer.from(`${JSON.stringify(message)}\n`))
    }
}

const dirs: string[] = []
const made: Programs[] = []

afterEach(() => {
    for (const programs of made.splice(0)) {
        programs.stopAll()
    }
    for (const dir of dirs.splice(0)) {
        nodeFs.rmSync(dir, { recursive: true, force: true })
    }
})

function tempDir(): string {
    const dir = nodeFs.mkdtempSync(join(tmpdir(), 'risu-mcp-programs-'))
    dirs.push(dir)
    return dir
}

/** The dependencies of a module that starts nothing. */
function oldDeps(dir: string): Deps {
    return {
        enabled: true, saveDir: dir, fs: nodeFs, spawn: () => new FakeChild(1), spawnSync: () => ({ status: 0 }), kill: () => undefined,
        env: {}, platform: 'linux', execPath: '/opt/node/bin/node', homedir: dir, tmpdir: dir, now: () => 1,
        setInterval: () => ({}), clearInterval: () => undefined, log: () => undefined,
    }
}

interface World {
    programs: Programs
    children: FakeChild[]
    spawned: SpawnCall[]
    kills: number[]
    logs: string[]
    dir: string
    clock: { t: number }
}

function world(options: Partial<Deps> & { dir?: string, holdSpawn?: boolean } = {}): World {
    const { dir: given, holdSpawn, ...overrides } = options
    const dir = given ?? tempDir()
    const clock = { t: 1_000_000 }
    const children: FakeChild[] = []
    const spawned: SpawnCall[] = []
    const kills: number[] = []
    const logs: string[] = []
    const programs = createMcpPrograms({
        enabled: true,
        saveDir: dir,
        fs: nodeFs,
        spawn: (file: string, args: string[], spawnOptions: SpawnCall['options']) => {
            spawned.push({ file, args, options: spawnOptions })
            const child = new FakeChild(5000 + children.length)
            children.push(child)
            if (holdSpawn !== true) {
                queueMicrotask(() => child.emit('spawn'))
            }
            return child
        },
        spawnSync: () => ({ status: 0 }),
        kill: (pid) => {
            kills.push(pid)
        },
        env: { PATH: '/usr/bin' },
        platform: 'linux',
        execPath: '/opt/node/bin/node',
        homedir: dir,
        tmpdir: dir,
        now: () => clock.t,
        setInterval: () => ({}),
        clearInterval: () => undefined,
        log: (line) => logs.push(line),
        ...overrides,
    })
    made.push(programs)
    return { programs, children, spawned, kills, logs, dir, clock }
}

interface StartRequest { page: string, follower: string, owners: string[], command: string, args: string[], env: Pair[] }

function request(overrides: Partial<StartRequest> = {}): StartRequest {
    return { page: 'page-1', follower: 'f1', owners: ['ws:w1'], command: 'node', args: ['server.js'], env: [], ...overrides }
}

function hashOf(start: StartRequest): string {
    return launch.programHash(start.command, start.args, start.env)
}

function yes(w: World, start: StartRequest, choice: 'once' | 'session' | 'remember' = 'remember', owner = start.owners[0]): void {
    expect(w.programs.approve({ page: start.page, owner, hash: hashOf(start), choice }).status).toBe(200)
}

const RUNNER = { runner: true }
const PAGE = { runner: false }

function runRequest(overrides: Partial<StartRequest> = {}): StartRequest {
    return request({ page: 'hidden', owners: ['run:s1'], ...overrides })
}

/** A stored yes as the file holds it. */
function row(owner: string, start: StartRequest, at = 1): { owner: string, hash: string, at: number } {
    return { owner, hash: hashOf(start), at }
}

/** Puts rows into the file as another instance of the server would find them. */
function putRows(w: World, entries: { owner: string, hash: string, at: number }[]): void {
    nodeFs.writeFileSync(join(w.dir, FILE_NAME), JSON.stringify({ v: 1, entries }))
}

async function started(w: World, start: StartRequest, from?: { runner: boolean }): Promise<string> {
    const answer = await w.programs.start(start, from)
    expect(answer.body).toMatchObject({ program: expect.any(String) })
    return answer.body.program!
}

async function running(w: World, start = request()): Promise<{ id: string, child: FakeChild, start: StartRequest }> {
    yes(w, start)
    const id = await started(w, start)
    return { id, child: w.children[w.children.length - 1], start }
}

let messageNumber = 0

function send(w: World, program: string, follower: string, message: object, n = ++messageNumber): Answer {
    return w.programs.send({ program, follower, n, message })
}

async function follow(w: World, program: string, follower: string, after = 0, waitMs = 0): Promise<Answer> {
    return await w.programs.follow({ program, follower, after, waitMs })
}

async function messages(w: World, program: string, follower: string, after = 0): Promise<{ id?: string, result?: unknown, error?: unknown }[]> {
    return (await follow(w, program, follower, after)).body.messages!.map((item) => JSON.parse(item.text))
}

/** A program that has answered `initialize`. */
async function initialized(w: World, start = request()): Promise<{ id: string, child: FakeChild }> {
    const { id, child } = await running(w, start)
    send(w, id, start.follower, { jsonrpc: '2.0', id: 'init', method: 'initialize', params: {} })
    child.say({ jsonrpc: '2.0', id: 'init', result: { serverInfo: { name: 'x' } } })
    return { id, child }
}

/** Contact from the follower without any use of the program. */
async function touch(w: World, program: string, follower = 'f1'): Promise<boolean> {
    const answer = await follow(w, program, follower, 100_000)
    return answer.status === 200 && answer.body.ended !== true
}

describe('P1: the setting', () => {
    test('off, a remembered yes starts nothing and no program is spawned', async () => {
        const on = world()
        yes(on, request())
        const off = world({ dir: on.dir, enabled: false })
        const answer = await off.programs.start(request())
        expect(answer).toEqual({ status: 404, body: { ok: false, code: 'off' } })
        expect(off.spawned).toHaveLength(0)
        expect(off.programs.approve({ page: 'p', owner: 'ws:w1', hash: hashOf(request()), choice: 'remember' }).status).toBe(404)
        expect(off.programs.approved({ page: 'p', owners: ['ws:w1'], hash: hashOf(request()) }).status).toBe(404)
    })

    test('off, the request is not even read', async () => {
        const off = world({ enabled: false })
        expect((await off.programs.start(null as unknown as object)).body.code).toBe('off')
    })

    test('only the exact value 1 turns it on', () => {
        const source = nodeFs.readFileSync(join(serverDir, 'server.cjs'), 'utf8')
        expect(source).toContain("process.env.RISU_MCP_PROGRAMS === '1'")
    })
})

describe('P2: a yes is for exactly what runs', () => {
    const base = request({ args: ['a', 'b'], env: [['K', 'v']] })
    test.each<[string, Partial<StartRequest>]>([
        ['a changed command', { command: 'npx' }],
        ['a changed argument', { args: ['a', 'c'] }],
        ['another argument order', { args: ['b', 'a'] }],
        ['a changed value', { env: [['K', 'w']] }],
        ['an added variable', { env: [['K', 'v'], ['L', 'x']] }],
        ['another owner', { owners: ['ws:w2'] }],
    ])('refuses %s', async (_label, change) => {
        const w = world({ fs: { ...nodeFs, statSync: () => ({ isFile: () => true, isDirectory: () => true }), accessSync: () => undefined } as unknown as typeof nodeFs })
        yes(w, base)
        const answer = await w.programs.start({ ...base, ...change })
        expect(answer).toEqual({ status: 403, body: { ok: false, code: 'approval-needed' } })
        expect(w.spawned).toHaveLength(0)
    })

    test('a hash that is not a string is refused and leaves the file readable', () => {
        const w = world()
        const hash = [hashOf(base)]
        expect(w.programs.approve({ page: 'p', owner: 'ws:w1', hash, choice: 'remember' })).toEqual({ status: 400, body: { ok: false, code: 'bad-request' } })
        expect(w.programs.approved({ page: 'p', owners: ['ws:w1'], hash }).status).toBe(400)
        expect(w.programs.revoke({ owner: 'ws:w1', hash }).status).toBe(400)
        const next = world({ dir: w.dir })
        next.programs.load()
        expect(next.programs.list().body).toEqual({ rows: [], unreadable: false })
    })

    test('the same request starts', async () => {
        const w = world()
        yes(w, base)
        await started(w, base)
        expect(w.spawned).toHaveLength(1)
    })
})

describe('P3: the three kinds of yes', () => {
    test('Once admits one start and a join needs a yes too', async () => {
        const w = world()
        yes(w, request(), 'once')
        await started(w, request())
        expect((await w.programs.start(request({ follower: 'f2' }))).body.code).toBe('approval-needed')
        yes(w, request(), 'once')
        expect((await w.programs.start(request({ follower: 'f2' }))).status).toBe(200)
        expect((await w.programs.start(request({ follower: 'f3' }))).body.code).toBe('approval-needed')
        expect(w.spawned).toHaveLength(1)
    })

    test('Once expires after 60 seconds', async () => {
        const w = world()
        yes(w, request(), 'once')
        w.clock.t += 60_000
        expect((await w.programs.start(request())).body.code).toBe('approval-needed')
        expect(w.spawned).toHaveLength(0)
        yes(w, request(), 'once')
        w.clock.t += 59_999
        expect((await w.programs.start(request())).status).toBe(200)
    })

    test('This session is bound to the page', async () => {
        const w = world()
        yes(w, request(), 'session')
        expect(w.programs.approved({ page: 'page-1', owners: ['ws:w1'], hash: hashOf(request()) }).body.approved).toBe(true)
        expect(w.programs.approved({ page: 'page-2', owners: ['ws:w1'], hash: hashOf(request()) }).body.approved).toBe(false)
        expect((await w.programs.start(request({ page: 'page-2' }))).body.code).toBe('approval-needed')
        await started(w, request())
    })

    test('Once is not reported as approved', () => {
        const w = world()
        yes(w, request(), 'once')
        expect(w.programs.approved({ page: 'page-1', owners: ['ws:w1'], hash: hashOf(request()) }).body.approved).toBe(false)
    })

    test('Remember survives a new module instance', async () => {
        const first = world()
        yes(first, request())
        const second = world({ dir: first.dir })
        second.programs.load()
        expect(second.programs.approved({ page: 'other', owners: ['ws:w1'], hash: hashOf(request()) }).body.approved).toBe(true)
        await started(second, request({ page: 'other' }))
        expect(second.programs.list().body.rows).toEqual([{ owner: 'ws:w1', hash: hashOf(request()), at: expect.any(Number) }])
        expect(second.programs.revoke({ owner: 'ws:w1', hash: hashOf(request()) }).status).toBe(200)
        expect((await second.programs.start(request({ page: 'other', follower: 'f9' }))).body.code).toBe('approval-needed')
    })

    test('the file holds only owner, hash and time', () => {
        const w = world()
        const start = request({ args: ['SECRET-ARG'], env: [['SECRET_NAME', 'SECRET-VALUE']] })
        yes(w, start)
        expect(nodeFs.readFileSync(join(w.dir, FILE_NAME), 'utf8')).not.toContain('SECRET')
    })
})

describe('P4: a file that cannot be used', () => {
    const entry = { owner: 'ws:w1', hash: hashOf(request()), at: 1 }
    test.each<[string, string]>([
        ['unreadable', '{"v":1,"entries":['],
        ['a newer version', JSON.stringify({ v: 2, entries: [entry] })],
        ['a wrong shape', JSON.stringify({ v: 1, entries: [{ owner: 'ws:w1' }] })],
    ])('%s: admits nothing and is kept, and Remember sets it aside', async (_label, text) => {
        const w = world()
        nodeFs.writeFileSync(join(w.dir, FILE_NAME), text)
        w.programs.load()
        expect((await w.programs.start(request())).body.code).toBe('approval-needed')
        expect(w.programs.list().body).toEqual({ rows: [], unreadable: true })
        expect(w.programs.revoke({ owner: 'ws:w1', hash: hashOf(request()) })).toEqual({ status: 409, body: { ok: false, code: 'unreadable' } })
        expect(nodeFs.readFileSync(join(w.dir, FILE_NAME), 'utf8')).toBe(text)
        yes(w, request())
        expect(nodeFs.readFileSync(join(w.dir, `${FILE_NAME}.unreadable`), 'utf8')).toBe(text)
        await started(w, request())
    })

    test('a failed write answers 500 and admits nothing', async () => {
        const failing = { ...nodeFs, renameSync: () => { throw Object.assign(new Error('x'), { code: 'EACCES' }) } } as unknown as typeof nodeFs
        const w = world({ fs: failing })
        expect(w.programs.approve({ page: 'page-1', owner: 'ws:w1', hash: hashOf(request()), choice: 'remember' })).toEqual({ status: 500, body: { ok: false, code: 'io' } })
        expect((await w.programs.start(request())).body.code).toBe('approval-needed')
        expect(nodeFs.readdirSync(w.dir)).toEqual([])
    })

    test('an I/O error admits nothing and is read again', async () => {
        const first = world()
        yes(first, request())
        let fail = true
        const flaky = { ...nodeFs, readFileSync: (path: string, encoding: BufferEncoding) => {
            if (fail) {
                throw Object.assign(new Error('x'), { code: 'EIO' })
            }
            return nodeFs.readFileSync(path, encoding)
        } } as unknown as typeof nodeFs
        const w = world({ dir: first.dir, fs: flaky })
        expect((await w.programs.start(request())).body.code).toBe('approval-needed')
        expect(w.programs.list().status).toBe(500)
        fail = false
        await started(w, request())
    })
})

describe('P5: a restore clear', () => {
    test('empties the file and every grant of both kinds and ends every program', async () => {
        const w = world()
        const workspace = request({ args: ['ws'] })
        const module = request({ owners: ['mod:m1'], args: ['mod'], follower: 'f2' })
        const sessioned = request({ args: ['session'] })
        const single = request({ args: ['once'] })
        const a = await running(w, workspace)
        const b = await running(w, module)
        yes(w, sessioned, 'session')
        yes(w, single, 'once')
        expect(w.programs.restoreClear()).toEqual({ status: 200, body: { ok: true, removed: 2 } })
        expect(w.kills).toEqual([-a.child.pid, -b.child.pid])
        expect(JSON.parse(nodeFs.readFileSync(join(w.dir, FILE_NAME), 'utf8'))).toEqual({ v: 1, entries: [] })
        for (const start of [workspace, module, sessioned, single]) {
            expect((await w.programs.start(start)).body.code).toBe('approval-needed')
        }
        expect((await follow(w, a.id, 'f1')).body.ended).toBe(true)
        expect(w.spawned).toHaveLength(2)
    })

    test('also ends a program that is still starting', async () => {
        const w = world({ holdSpawn: true })
        yes(w, request())
        const pending = w.programs.start(request())
        w.programs.restoreClear()
        expect((await pending).body.code).toBe('start-failed')
        expect(w.kills).toEqual([-w.children[0].pid])
    })

    test('clears with the setting off', () => {
        const on = world()
        yes(on, request())
        const off = world({ dir: on.dir, enabled: false })
        expect(off.programs.restoreClear().body.removed).toBe(1)
        expect(off.programs.list().body.rows).toEqual([])
    })

    test('a failed write answers 500', () => {
        const first = world()
        yes(first, request())
        const failing = { ...nodeFs, renameSync: () => { throw Object.assign(new Error('x'), { code: 'EACCES' }) } } as unknown as typeof nodeFs
        expect(world({ dir: first.dir, fs: failing }).programs.restoreClear().status).toBe(500)
    })
})

/** A file system that holds exactly these files. */
function files(...paths: string[]) {
    const present = new Set(paths)
    return {
        statSync(file: string) {
            if (!present.has(file)) {
                throw Object.assign(new Error('missing'), { code: 'ENOENT' })
            }
            return { isFile: () => true }
        },
        accessSync() {},
    }
}

const WIN = { platform: 'win32', execPath: 'C:\\node\\node.exe', env: { Path: 'C:\\tools;C:\\other' } }
const NIX = { platform: 'linux', execPath: '/opt/node/bin/node', env: { PATH: '/usr/local/bin:/usr/bin' } }

describe('P6: what is run', () => {
    test('Windows runs npm and npx as scripts under the server\'s Node', () => {
        const npx = 'C:\\node\\node_modules\\npm\\bin\\npx-cli.js'
        const npm = 'C:\\tools\\node_modules\\npm\\bin\\npm-cli.js'
        const fs = files(npx, npm, 'C:\\other\\uvx.exe')
        expect(launch.resolveLaunch('npx', ['-y', 'p'], { ...WIN, fs })).toEqual({ file: WIN.execPath, args: [npx, '-y', 'p'] })
        expect(launch.resolveLaunch('npm', ['x'], { ...WIN, fs })).toEqual({ file: WIN.execPath, args: [npm, 'x'] })
        expect(launch.resolveLaunch('uvx', ['a b'], { ...WIN, fs })).toEqual({ file: 'C:\\other\\uvx.exe', args: ['a b'] })
        expect(launch.resolveLaunch('node', ['x&calc'], { ...WIN, fs })).toEqual({ file: WIN.execPath, args: ['x&calc'] })
    })

    test('Windows never takes a .cmd or a .bat', () => {
        const fs = files('C:\\tools\\docker.cmd', 'C:\\tools\\uvx.bat')
        expect(launch.resolveLaunch('docker', [], { ...WIN, fs })).toBe('not-installed')
        expect(launch.resolveLaunch('uvx', [], { ...WIN, fs })).toBe('not-installed')
    })

    test('Linux takes the npx beside Node, then PATH', () => {
        expect(launch.resolveLaunch('npx', ['a'], { ...NIX, fs: files('/opt/node/bin/npx', '/usr/bin/npx') })).toEqual({ file: '/opt/node/bin/npx', args: ['a'] })
        expect(launch.resolveLaunch('npx', [], { ...NIX, fs: files('/usr/bin/npx') })).toEqual({ file: '/usr/bin/npx', args: [] })
        expect(launch.resolveLaunch('docker', [], { ...NIX, fs: files('/opt/node/bin/docker') })).toBe('not-installed')
    })

    test('spawn gets no shell, the list unchanged and its own group', async () => {
        const w = world()
        const args = ['a b', 'x&calc', '"q"', '%PATH%', '^|>']
        await running(w, request({ args }))
        expect(w.spawned[0]).toMatchObject({ file: '/opt/node/bin/node', args, options: { shell: false, cwd: w.dir, detached: true, stdio: ['pipe', 'pipe', 'ignore'] } })
    })
})

describe('P7: only the five names', () => {
    test.each(['NPX', 'npx.cmd', './node', '/usr/bin/node', 'bash', '', 'Node'])('refuses %o', async (command) => {
        const fs = files('/usr/bin/bash', '/usr/bin/NPX', '/usr/bin/npx.cmd', '/usr/bin/node')
        expect(launch.resolveLaunch(command, [], { ...NIX, fs })).toBe('not-allowed')
        const w = world()
        const answer = await w.programs.start(request({ command }))
        expect(answer).toEqual({ status: 403, body: { ok: false, code: 'not-allowed' } })
    })

    test('an absent program is not-installed', async () => {
        expect(launch.resolveLaunch('uvx', [], { ...NIX, fs: files() })).toBe('not-installed')
        const w = world()
        expect(await w.programs.start(request({ command: 'uvx' }))).toEqual({ status: 409, body: { ok: false, code: 'not-installed' } })
    })
})

describe('P8: only absolute entries of the server\'s own PATH', () => {
    test('empty and relative entries are not searched', () => {
        const env = { PATH: ':.:rel:bin/' }
        const fs = files('uvx', './uvx', 'rel/uvx', 'bin/uvx')
        expect(launch.resolveLaunch('uvx', [], { platform: 'linux', execPath: NIX.execPath, env, fs })).toBe('not-installed')
        const windows = { Path: ';.;rel;\\rooted;C:drive' }
        const winFs = files('uvx.exe', '.\\uvx.exe', 'rel\\uvx.exe', '\\rooted\\uvx.exe', 'C:drive\\uvx.exe')
        expect(launch.resolveLaunch('uvx', [], { platform: 'win32', execPath: WIN.execPath, env: windows, fs: winFs })).toBe('not-installed')
    })

    test('the entry\'s own PATH is not searched', async () => {
        const w = world({ env: { PATH: '/nowhere' } })
        const dir = w.dir
        const answer = await w.programs.start(request({ command: 'uvx', env: [['PATH', dir]] }))
        expect(answer.body.code).toBe('not-installed')
        expect(w.spawned).toHaveLength(0)
    })
})

describe('P9: the environment of a program', () => {
    const hidden = { RISU_X_KEY: 's', NODE_OPTIONS: '--require x', HTTPS_PROXY: 'h', 'npm_config__authToken': 't', GITHUB_TOKEN: 'g' }

    test('Linux passes the listed names only, then the entry\'s own', () => {
        const env = { ...hidden, npm_config_cache: '/c', PATH: '/usr/bin', HOME: '/root', LC_ALL: 'C', XDG_CACHE_HOME: '/x', SystemRoot: 'C:\\Windows' }
        expect(launch.childEnv(env, [['A', '1'], ['HOME', '/h']], NIX)).toEqual({
            npm_config_cache: '/c', PATH: '/usr/bin:/opt/node/bin', HOME: '/h', LC_ALL: 'C', XDG_CACHE_HOME: '/x', A: '1',
        })
    })

    test('Windows matches names in any case and an entry variable replaces one of another case', () => {
        const env = { ...hidden, NPM_CONFIG_CACHE: 'c', Path: 'C:\\x', SYSTEMROOT: 'C:\\Windows', Temp: 't', HOME: '/root' }
        expect(launch.childEnv(env, [['TEMP', 'mine']], WIN)).toEqual({
            NPM_CONFIG_CACHE: 'c', Path: 'C:\\x;C:\\node', SYSTEMROOT: 'C:\\Windows', TEMP: 'mine',
        })
    })

    test('the folder of Node is not appended twice', () => {
        expect(launch.childEnv({ Path: 'c:\\NODE\\;C:\\x' }, [], WIN).Path).toBe('c:\\NODE\\;C:\\x')
        expect(launch.childEnv({}, [], NIX).PATH).toBe('/opt/node/bin')
    })

    test('spawn gets that environment', async () => {
        const w = world({ env: { PATH: '/usr/bin', ...hidden } })
        await running(w, request({ env: [['MINE', 'm']] }))
        expect(w.spawned[0].options.env).toEqual({ PATH: '/usr/bin:/opt/node/bin', MINE: 'm' })
    })
})

describe('P10: nothing secret in a log line or an answer', () => {
    const MARK = 'SECRET-MARK'

    test('start, failures, exit and refusal', async () => {
        const answers: Answer[] = []
        const dir = tempDir()
        const real = (overrides: Partial<Deps> = {}) => world({
            dir, platform: process.platform, execPath: process.execPath, env: { ...process.env },
            spawn: realSpawn, spawnSync: realSpawnSync, kill: (pid, signal) => process.kill(pid, signal as NodeJS.Signals), ...overrides,
        })
        const attempts: [World, StartRequest][] = [
            [real(), request({ args: [MARK], env: [['K', `${MARK}\0x`]] })],
            [real(), request({ args: [`${MARK}\0x`] })],
            [real(), request({ args: [`${MARK}${'x'.repeat(200_000)}`] })],
            [real({ execPath: join(dir, MARK, 'node') }), request({ args: [MARK] })],
        ]
        const logs: string[] = []
        for (const [w, start] of attempts) {
            yes(w, start)
            const answer = await w.programs.start(start)
            answers.push(answer)
            expect(answer).toEqual({ status: 502, body: { ok: false, code: 'start-failed' } })
            logs.push(...w.logs)
        }
        const ran = real()
        const exiting = request({ args: ['-e', `process.stdout.write('${MARK}\\n');process.exit(3)`], env: [[`${MARK}_NAME`, MARK]] })
        yes(ran, exiting)
        answers.push(await ran.programs.start(exiting))
        answers.push(await ran.programs.start(request({ command: `${MARK}` })))
        answers.push(await ran.programs.start(request({ args: [`${MARK}-other`] })))
        logs.push(...ran.logs)
        expect(logs.length).toBeGreaterThanOrEqual(4)
        expect(logs.join('\n')).not.toContain(MARK)
        expect(JSON.stringify(answers)).not.toContain(MARK)
    })
})

describe('P11: no lost and no doubled message', () => {
    test('unconfirmed answers are sent again and confirmed ones dropped', async () => {
        const w = world()
        const { id, child } = await initialized(w)
        send(w, id, 'f1', { jsonrpc: '2.0', id: 'a', method: 'tools/list' })
        child.say({ jsonrpc: '2.0', id: 'a', result: 1 })
        const first = (await follow(w, id, 'f1')).body.messages!
        expect(first.map((m) => m.n)).toEqual([1, 2])
        expect((await follow(w, id, 'f1')).body.messages).toEqual(first)
        expect((await follow(w, id, 'f1', 1)).body.messages!.map((m) => m.n)).toEqual([2])
        expect((await follow(w, id, 'f1', 2)).body.messages).toEqual([])
    })

    test('a repeated number is written once, and 2 before 1 writes both', async () => {
        const w = world()
        const { id, child } = await initialized(w)
        const call = (name: string, n: number) => expect(send(w, id, 'f1', { jsonrpc: '2.0', id: name, method: 'tools/call' }, n).status).toBe(200)
        const written = child.stdin.written.length
        call('b', 2001)
        call('a', 2000)
        call('b', 2001)
        call('a', 2000)
        expect(child.received().slice(written).map((m) => m.id)).toEqual(['b', 'a'])
    })

    test('a follower the server does not know gets 404 gone on send and follow', async () => {
        const w = world()
        const { id } = await initialized(w)
        expect(send(w, id, 'other', { jsonrpc: '2.0', id: 'z', method: 'ping' })).toEqual({ status: 404, body: { ok: false, code: 'gone' } })
        expect(await follow(w, id, 'other')).toEqual({ status: 404, body: { ok: false, code: 'gone' } })
        expect((await follow(w, 'nothing', 'f1')).body.code).toBe('gone')
    })

    test('a held poll returns as soon as the answer is there', async () => {
        const w = world()
        const { id, child } = await initialized(w)
        await follow(w, id, 'f1', 100)
        send(w, id, 'f1', { jsonrpc: '2.0', id: 'h', method: 'tools/list' })
        const held = follow(w, id, 'f1', 100, 20_000)
        child.say({ jsonrpc: '2.0', id: 'h', result: 'now' })
        expect((await held).body.messages!.map((m) => JSON.parse(m.text).result)).toEqual(['now'])
    })
})

describe('P12: two followers of one program', () => {
    test('one process, answers only to the asker, one initialize and one initialized', async () => {
        const w = world()
        const first = request()
        const { id, child } = await running(w, first)
        await started(w, request({ follower: 'f2' }))
        expect(w.spawned).toHaveLength(1)
        send(w, id, 'f1', { jsonrpc: '2.0', id: 'i1', method: 'initialize' })
        send(w, id, 'f2', { jsonrpc: '2.0', id: 'i2', method: 'initialize' })
        child.say({ jsonrpc: '2.0', id: 'i1', result: { serverInfo: { name: 'one' } } })
        send(w, id, 'f1', { jsonrpc: '2.0', method: 'notifications/initialized' })
        send(w, id, 'f2', { jsonrpc: '2.0', method: 'notifications/initialized' })
        expect(child.received().map((m) => m.method)).toEqual(['initialize', 'notifications/initialized'])
        expect(await messages(w, id, 'f1')).toEqual([{ jsonrpc: '2.0', id: 'i1', result: { serverInfo: { name: 'one' } } }])
        expect(await messages(w, id, 'f2')).toEqual([{ jsonrpc: '2.0', id: 'i2', result: { serverInfo: { name: 'one' } } }])

        await started(w, request({ follower: 'f3' }))
        send(w, id, 'f3', { jsonrpc: '2.0', id: 'i3', method: 'initialize' })
        expect(child.received()).toHaveLength(2)
        expect((await messages(w, id, 'f3'))[0].id).toBe('i3')

        send(w, id, 'f2', { jsonrpc: '2.0', id: 'c', method: 'tools/call' })
        child.say({ jsonrpc: '2.0', id: 'c', result: 'for f2' })
        child.say({ jsonrpc: '2.0', id: 'unknown', result: 'dropped' })
        expect(await messages(w, id, 'f1')).toHaveLength(1)
        expect(await messages(w, id, 'f2')).toHaveLength(2)
    })

    test('an error answer to initialize is not kept', async () => {
        const w = world()
        const { id, child } = await running(w)
        await started(w, request({ follower: 'f2' }))
        send(w, id, 'f1', { jsonrpc: '2.0', id: 'i1', method: 'initialize' })
        send(w, id, 'f2', { jsonrpc: '2.0', id: 'i2', method: 'initialize' })
        child.say({ jsonrpc: '2.0', id: 'i1', error: { code: -1, message: 'no' } })
        expect((await messages(w, id, 'f2'))[0]).toMatchObject({ id: 'i2', error: { code: -1 } })
        send(w, id, 'f1', { jsonrpc: '2.0', id: 'i3', method: 'initialize' })
        expect(child.received().map((m) => m.id)).toEqual(['i1', 'i3'])
    })
})

describe('P13: when a program ends by itself', () => {
    test('alive at 119 s without contact, ended at 120 s', async () => {
        const w = world()
        const { child } = await initialized(w)
        w.clock.t += 119_000
        w.programs.sweep()
        expect(w.kills).toEqual([])
        w.clock.t += 1000
        w.programs.sweep()
        expect(w.kills).toEqual([-child.pid])
    })

    test('a held poll counts as contact', async () => {
        const w = world()
        const { id, child } = await initialized(w)
        await follow(w, id, 'f1', 100)
        send(w, id, 'f1', { jsonrpc: '2.0', id: 'slow', method: 'tools/call' })
        const held = follow(w, id, 'f1', 100, 20_000)
        w.clock.t += 5 * MINUTE
        w.programs.sweep()
        expect(w.kills).toEqual([])
        child.say({ jsonrpc: '2.0', id: 'slow', result: 'done' })
        expect((await held).body.messages).toHaveLength(1)
    })

    test('ended after 30 minutes without use, whatever the program says by itself', async () => {
        const w = world()
        const { id, child } = await initialized(w)
        for (let minute = 1; minute < 30; minute++) {
            w.clock.t += MINUTE
            child.say({ jsonrpc: '2.0', method: 'notifications/message', params: {} })
            child.say({ jsonrpc: '2.0', id: 'srv', method: 'ping' })
            expect(await touch(w, id)).toBe(true)
            w.programs.sweep()
        }
        w.clock.t += MINUTE - 1
        expect(await touch(w, id)).toBe(true)
        w.programs.sweep()
        expect(w.kills).toEqual([])
        w.clock.t += 1
        await touch(w, id)
        w.programs.sweep()
        expect(w.kills).toEqual([-child.pid])
    })

    test('not ended while a call is pending', async () => {
        const w = world()
        const { id } = await initialized(w)
        send(w, id, 'f1', { jsonrpc: '2.0', id: 'long', method: 'tools/call' })
        for (let minute = 0; minute < 45; minute++) {
            w.clock.t += MINUTE
            expect(await touch(w, id)).toBe(true)
            w.programs.sweep()
        }
        expect(w.kills).toEqual([])
    })

    test('ended 11 minutes after the spawn, past the longest wait a page can be set to, when only pings were answered', async () => {
        const w = world()
        const { id, child } = await running(w)
        send(w, id, 'f1', { jsonrpc: '2.0', id: 'i', method: 'initialize' })
        for (let minute = 1; minute <= 10; minute++) {
            w.clock.t += MINUTE
            expect(await touch(w, id)).toBe(true)
            w.programs.sweep()
        }
        expect(w.kills).toEqual([])
        w.clock.t += 59_000
        send(w, id, 'f1', { jsonrpc: '2.0', id: 'p', method: 'ping' })
        child.say({ jsonrpc: '2.0', id: 'p', result: {} })
        w.programs.sweep()
        expect(w.kills).toEqual([])
        w.clock.t += 1000
        expect(await touch(w, id)).toBe(true)
        w.programs.sweep()
        expect(w.kills).toEqual([-child.pid])
    })

    test('a second start at 60 s joins', async () => {
        const w = world()
        const { id } = await running(w)
        w.clock.t += 60_000
        expect(await started(w, request({ follower: 'f2' }))).toBe(id)
        expect(w.spawned).toHaveLength(1)
    })

    test('a follower not heard from for 2 minutes is dropped while another goes on', async () => {
        const w = world()
        const { id } = await initialized(w)
        await started(w, request({ follower: 'f2' }))
        for (let i = 0; i < 3; i++) {
            w.clock.t += MINUTE
            expect(await touch(w, id, 'f2')).toBe(true)
            w.programs.sweep()
        }
        expect((await follow(w, id, 'f1')).body.code).toBe('gone')
        expect(await touch(w, id, 'f2')).toBe(true)
    })

    test('an ended program is kept 30 seconds for its queued answers', async () => {
        const w = world()
        const { id, child } = await initialized(w)
        child.emit('close')
        expect((await follow(w, id, 'f1')).body).toMatchObject({ ended: true, messages: [{ n: 1 }] })
        expect(send(w, id, 'f1', { jsonrpc: '2.0', id: 'z', method: 'ping' }).body.code).toBe('gone')
        w.clock.t += 30_000
        w.programs.sweep()
        expect((await follow(w, id, 'f1')).body.code).toBe('gone')
    })
})

describe('P14: stop', () => {
    test('with now it ends the program for all', async () => {
        const w = world()
        const { id, child } = await running(w)
        await started(w, request({ follower: 'f2' }))
        expect(w.programs.stop({ program: id, follower: 'f1', now: true }).status).toBe(200)
        expect(w.kills).toEqual([-child.pid])
        expect((await follow(w, id, 'f2')).body.ended).toBe(true)
    })

    test('without now the other follower keeps it', async () => {
        const w = world()
        const { id } = await initialized(w)
        await started(w, request({ follower: 'f2' }))
        w.programs.stop({ program: id, follower: 'f1', now: false })
        expect(w.kills).toEqual([])
        expect((await follow(w, id, 'f1')).body.code).toBe('gone')
        expect(await touch(w, id, 'f2')).toBe(true)
        w.clock.t += 120_000
        w.programs.sweep()
        expect(w.kills).toHaveLength(1)
    })
})

describe('P15: at most 16 programs', () => {
    const nth = (i: number) => request({ args: [`p${i}`], follower: `f${i}` })

    async function fill(w: World): Promise<string[]> {
        const ids: string[] = []
        for (let i = 0; i < 16; i++) {
            w.clock.t += 1000
            ids.push((await running(w, nth(i))).id)
        }
        return ids
    }

    test('the 17th ends the longest unused', async () => {
        const w = world()
        const ids = await fill(w)
        // The first program is used again, so the second one is the oldest.
        send(w, ids[0], 'f0', { jsonrpc: '2.0', method: 'notifications/x' })
        yes(w, nth(16))
        await started(w, nth(16))
        expect(w.kills).toEqual([-w.children[1].pid])
    })

    test('with 16 answering it refuses too-many, and Once is kept for later', async () => {
        const w = world()
        const ids = await fill(w)
        ids.forEach((id, i) => send(w, id, `f${i}`, { jsonrpc: '2.0', id: `c${i}`, method: 'tools/call' }))
        yes(w, nth(16), 'once')
        expect(await w.programs.start(nth(16))).toEqual({ status: 429, body: { ok: false, code: 'too-many' } })
        expect(w.kills).toEqual([])
        w.programs.stop({ program: ids[0], follower: 'f0', now: true })
        await started(w, nth(16))
    })

    test('a run\'s program counts and is not ended for another start', async () => {
        const w = world()
        const run = runRequest({ follower: 'r' })
        putRows(w, [row('run:s1', run)])
        await started(w, run, RUNNER)
        for (let i = 0; i < 15; i++) {
            w.clock.t += 1000
            await running(w, nth(i))
        }
        // The run's program is the longest unused one.
        yes(w, nth(15))
        await started(w, nth(15))
        expect(w.kills).toEqual([-w.children[1].pid])
    })

    test('a run\'s start at the limit ends nothing', async () => {
        const w = world()
        await fill(w)
        const run = runRequest({ follower: 'r' })
        expect(w.programs.setRun({ owner: 'run:s1', hashes: [hashOf(run)], add: true }).status).toBe(200)
        expect(await w.programs.start(run, RUNNER)).toEqual({ status: 429, body: { ok: false, code: 'too-many' } })
        expect(w.kills).toEqual([])
        expect(w.spawned).toHaveLength(16)
    })
})

describe('P16: limits of one program', () => {
    test('a line over 16 MiB ends it, with or without a newline', async () => {
        for (const tail of ['', '\n']) {
            const w = world()
            const { child } = await running(w)
            child.stdout.emit('data', Buffer.alloc(16 * MIB, 'a'))
            expect(w.kills).toEqual([])
            child.stdout.emit('data', Buffer.from(`a${tail}`))
            expect(w.kills).toEqual([-child.pid])
        }
    })

    test('an answer that does not fit the queue becomes an error for that call', async () => {
        const w = world()
        const { id, child } = await initialized(w)
        await follow(w, id, 'f1', 1)
        for (const name of ['a', 'b', 'c']) {
            send(w, id, 'f1', { jsonrpc: '2.0', id: name, method: 'tools/call' })
            child.say({ jsonrpc: '2.0', id: name, result: 'x'.repeat(12 * MIB) })
        }
        const got = await messages(w, id, 'f1', 1)
        expect(got.map((m) => [m.id, m.result === undefined])).toEqual([['a', false], ['b', false], ['c', true]])
        expect(got[2]).toMatchObject({ error: { code: -32000 } })
        expect(w.kills).toEqual([])
    })

    test('more than 32 MiB waiting on stdin answers busy', async () => {
        const w = world()
        const { id, child } = await initialized(w)
        child.stdin.writableLength = 32 * MIB + 1
        expect(send(w, id, 'f1', { jsonrpc: '2.0', id: 'x', method: 'tools/call' }, 5000)).toEqual({ status: 429, body: { ok: false, code: 'busy' } })
        child.stdin.writableLength = 0
        expect(send(w, id, 'f1', { jsonrpc: '2.0', id: 'x', method: 'tools/call' }, 5000).status).toBe(200)
        expect(child.received().filter((m) => m.id === 'x')).toHaveLength(1)
    })

    test('a character split across two chunks arrives whole', async () => {
        const w = world()
        const { id, child } = await initialized(w)
        send(w, id, 'f1', { jsonrpc: '2.0', id: 'u', method: 'tools/call' })
        const line = Buffer.from(`${JSON.stringify({ jsonrpc: '2.0', id: 'u', result: '한글 テスト' })}\n`)
        const cut = line.indexOf(Buffer.from('한')) + 1
        child.stdout.emit('data', line.subarray(0, cut))
        child.stdout.emit('data', line.subarray(cut))
        expect((await messages(w, id, 'f1'))[1].result).toBe('한글 テスト')
    })

    test('a closed stdin does not throw, and a ping is answered while no page polls', async () => {
        const w = world()
        const { child } = await initialized(w)
        expect(() => child.stdin.emit('error', Object.assign(new Error('EPIPE'), { code: 'EPIPE' }))).not.toThrow()
        child.say({ jsonrpc: '2.0', id: 7, method: 'ping' })
        child.say({ jsonrpc: '2.0', id: 8, method: 'sampling/createMessage' })
        expect(child.received().slice(-2)).toEqual([{ jsonrpc: '2.0', id: 7, result: {} }, { jsonrpc: '2.0', id: 8, error: { code: -32601, message: 'Method not found' } }])
    })

    test('the exit hook ends every tree', async () => {
        const w = world()
        const a = await running(w, request({ args: ['a'] }))
        const b = await running(w, request({ args: ['b'] }))
        w.programs.stopAll()
        expect(w.kills).toEqual([-a.child.pid, -b.child.pid])
    })

    test('a root that exits by itself has its group killed', async () => {
        const w = world()
        const { child } = await running(w)
        child.emit('exit', 0)
        expect(w.kills).toEqual([-child.pid])
    })
})

describe('P17: the server and the page hash the same', () => {
    test.each<[string, string[], Record<string, string>]>([
        ['npx', ['-y', 'pkg'], {}],
        ['node', [], {}],
        ['uvx', ['한글', 'テスト', 'a b', '"q"', '😀'], { Z: '1', a: '2', A: '3', 'é': '4' }],
        ['docker', ['run'], { B: '', _: '\n' }],
    ])('%s', async (command, args, env) => {
        const pairs = Object.entries(env).reverse()
        expect(launch.programHash(command, args, pairs)).toBe(await stdioSpecHash({ command, args, env }))
    })
})

describe('P18: owners', () => {
    const shared = (owners: string[], follower: string) => request({ owners, follower, args: ['shared'] })

    test('a yes of either module admits the start and both get one process', async () => {
        const w = world()
        yes(w, shared(['mod:a', 'mod:b'], 'f1'), 'remember', 'mod:b')
        const id = await started(w, shared(['mod:a', 'mod:b'], 'f1'))
        expect(await started(w, shared(['mod:b'], 'f2'))).toBe(id)
        yes(w, shared(['mod:c'], 'f3'))
        expect(await started(w, shared(['mod:c'], 'f3'))).toBe(id)
        expect(w.spawned).toHaveLength(1)
    })

    test('a module without a yes is refused although the program runs', async () => {
        const w = world()
        await running(w, shared(['mod:a'], 'f1'))
        expect((await w.programs.start(shared(['mod:b'], 'f2'))).body.code).toBe('approval-needed')
    })

    test('a workspace never shares a module program', async () => {
        const w = world()
        const id = (await running(w, shared(['mod:a'], 'f1'))).id
        yes(w, shared(['ws:a'], 'f2'))
        expect(await started(w, shared(['ws:a'], 'f2'))).not.toBe(id)
        expect(w.spawned).toHaveLength(2)
    })

    test('a module id that starts with ws: does not use the yes of that workspace', async () => {
        const w = world()
        yes(w, request({ owners: ['ws:x'] }))
        expect((await w.programs.start(request({ owners: ['mod:ws:x'] }))).body.code).toBe('approval-needed')
    })

    test.each<[string, string[]]>([
        ['mixed', ['ws:a', 'mod:b']],
        ['two workspaces', ['ws:a', 'ws:b']],
        ['empty list', []],
        ['no prefix', ['a']],
        ['empty id', ['mod:']],
    ])('%s owners are a bad request', async (_label, owners) => {
        const w = world()
        expect(await w.programs.start(request({ owners }))).toEqual({ status: 400, body: { ok: false, code: 'bad-request' } })
        expect(w.programs.approved({ page: 'p', owners, hash: hashOf(request()) }).status).toBe(400)
    })

    test('a repeated variable name is a bad request', async () => {
        const w = world()
        expect((await w.programs.start(request({ env: [['A', '1'], ['A', '2']] }))).body.code).toBe('bad-request')
    })
})

const OWN_FILE = '__mcp-own-programs.json'
const ownBytes = (dir: string) => nodeFs.readFileSync(join(dir, OWN_FILE), 'utf8')
const putOwn = (dir: string, text: string) => nodeFs.writeFileSync(join(dir, OWN_FILE), text)

/** An `fs` in which only the named files exist and are executable. */
function onlyFiles(...files: string[]): object {
    return {
        statSync: (file: string) => {
            if (!files.includes(file)) {
                throw Object.assign(new Error('missing'), { code: 'ENOENT' })
            }
            return { isFile: () => true }
        },
        accessSync: () => undefined,
    }
}

describe('P19: the rules of an own program', () => {
    test.each(vectors.map((vector) => [JSON.stringify(vector.input).slice(0, 40), vector] as const))('%s', (_label, vector) => {
        const input = vector.input.repeat(vector.repeat ?? 1)
        for (const [windows, expected] of [[true, vector.windows], [false, vector.posix]] as const) {
            const checked = launch.checkOwnProgram(input, windows)
            expect(checked.ok === true ? 'ok' : checked.reason, `windows=${windows}`).toBe(expected)
        }
    })
})

describe('P20: what an own program runs', () => {
    const linux = { platform: 'linux', execPath: '/opt/node/bin/node', env: { PATH: '/usr/bin:/opt/x' } }
    const win = { platform: 'win32', execPath: 'C:\\node\\node.exe', env: { PATH: 'C:\\tools' } }

    test('a listed bare name is found on the server\'s PATH with exactly the given arguments', () => {
        const options = { ...linux, fs: onlyFiles('/opt/x/python'), ownPrograms: ['python'] }
        expect(launch.resolveLaunch('python', ['-m', 'a b'], options)).toEqual({ file: '/opt/x/python', args: ['-m', 'a b'] })
        const windows = { ...win, fs: onlyFiles('C:\\tools\\python.exe'), ownPrograms: ['python', 'python.exe'] }
        expect(launch.resolveLaunch('python', ['x'], windows)).toEqual({ file: 'C:\\tools\\python.exe', args: ['x'] })
        expect(launch.resolveLaunch('python.exe', [], windows)).toEqual({ file: 'C:\\tools\\python.exe', args: [] })
    })

    test('a listed full path is that file only', () => {
        const options = { ...linux, fs: onlyFiles('/opt/x/my tool'), ownPrograms: ['/opt/x/my tool', '/opt/y/tool'] }
        expect(launch.resolveLaunch('/opt/x/my tool', ['1'], options)).toEqual({ file: '/opt/x/my tool', args: ['1'] })
        expect(launch.resolveLaunch('/opt/y/tool', [], options)).toBe('not-installed')
        const windows = { ...win, fs: onlyFiles('D:\\my apps\\t.exe'), ownPrograms: ['D:\\my apps\\t.exe'] }
        expect(launch.resolveLaunch('D:\\my apps\\t.exe', [], windows)).toEqual({ file: 'D:\\my apps\\t.exe', args: [] })
    })

    /** An `fs` that sees `alias` as the Microsoft Store leaves it: `stat` cannot open it, `lstat` sees a link. */
    const aliasAt = (alias: string): object => ({
        statSync: (file: string) => {
            throw Object.assign(new Error('refused'), { code: file === alias ? 'EACCES' : 'ENOENT' })
        },
        lstatSync: (file: string) => {
            if (file !== alias) {
                throw Object.assign(new Error('missing'), { code: 'ENOENT' })
            }
            return { isFile: () => false, isSymbolicLink: () => true }
        },
        accessSync: () => undefined,
    })

    test('a Windows app alias that stat cannot open is found, by bare name and by full path', () => {
        const alias = 'C:\\tools\\python.exe'
        const options = { ...win, fs: aliasAt(alias), ownPrograms: ['python', alias, 'other'] }
        expect(launch.resolveLaunch('python', ['a'], options)).toEqual({ file: alias, args: ['a'] })
        expect(launch.resolveLaunch(alias, [], options)).toEqual({ file: alias, args: [] })
        expect(launch.resolveLaunch('other', [], options)).toBe('not-installed')
    })

    test('the alias rule is for own programs on Windows only', () => {
        expect(launch.resolveLaunch('python', [], { ...linux, fs: aliasAt('/opt/x/python'), ownPrograms: ['python'] })).toBe('not-installed')
        expect(launch.resolveLaunch('docker', [], { ...win, fs: aliasAt('C:\\tools\\docker.exe') })).toBe('not-installed')
    })

    test('a name that is not listed exactly is refused, although the file exists', () => {
        const options = { ...linux, fs: onlyFiles('/opt/x/python', '/opt/x/Python'), ownPrograms: ['Python'] }
        expect(launch.resolveLaunch('python', [], options)).toBe('not-allowed')
        expect(launch.resolveLaunch('python', [], { ...linux, fs: onlyFiles('/opt/x/python') })).toBe('not-allowed')
    })

    test('a listed entry that breaks the rules is refused', () => {
        const script = { ...win, fs: onlyFiles('C:\\tools\\a.bat', 'C:\\tools\\a.bat.exe'), ownPrograms: ['a.bat', 'C:\\tools\\a.bat'] }
        expect(launch.resolveLaunch('a.bat', [], script)).toBe('not-allowed')
        expect(launch.resolveLaunch('C:\\tools\\a.bat', [], script)).toBe('not-allowed')
    })

    test('a built-in name does not need the list', () => {
        expect(launch.resolveLaunch('node', ['a'], { ...linux, fs: onlyFiles(), ownPrograms: [] })).toEqual({ file: '/opt/node/bin/node', args: ['a'] })
    })
})

describe('P21: the own list', () => {
    test('add, list and remove keep the entries in the file', () => {
        const w = world()
        expect(w.programs.ownList().body).toEqual({ programs: [], unreadable: false })
        expect(w.programs.ownCheck({ program: ' python ' }).body).toEqual({ ok: true, program: 'python' })
        expect(nodeFs.existsSync(join(w.dir, OWN_FILE))).toBe(false)
        expect(w.programs.ownAdd({ program: 'python' }).body).toEqual({ ok: true, program: 'python' })
        expect(w.programs.ownAdd({ program: 'python' }).body).toEqual({ ok: false, reason: 'duplicate' })
        expect(w.programs.ownCheck({ program: 'a b' }).body).toEqual({ ok: false, reason: 'arguments' })
        expect(JSON.parse(ownBytes(w.dir))).toEqual({ v: 1, programs: ['python'] })
        expect(w.programs.ownRemove({ program: 'python' }).body).toEqual({ ok: true })
        expect(JSON.parse(ownBytes(w.dir))).toEqual({ v: 1, programs: [] })
    })

    test('the list is full at 100', () => {
        const w = world()
        putOwn(w.dir, JSON.stringify({ v: 1, programs: Array.from({ length: 100 }, (_, i) => `p${i}`) }))
        expect(w.programs.ownAdd({ program: 'python' }).body).toEqual({ ok: false, reason: 'full' })
    })

    test.each<[string, string]>([
        ['not JSON', 'garbage'],
        ['another version', '{"v":2,"programs":["python"]}'],
        ['a wrong shape', '{"v":1,"programs":"python"}'],
    ])('a file that is %s admits nothing and keeps its bytes', async (_label, text) => {
        const w = world()
        putOwn(w.dir, text)
        expect(w.programs.ownList().body).toEqual({ programs: [], unreadable: true })
        expect(w.programs.ownAdd({ program: 'other' }).body).toEqual({ ok: false, reason: 'unreadable' })
        expect(w.programs.ownRemove({ program: 'python' }).body).toEqual({ ok: false, reason: 'unreadable' })
        const start = request({ command: 'python' })
        yes(w, start)
        expect((await w.programs.start(start)).body.code).toBe('not-allowed')
        expect(w.spawned).toEqual([])
        expect(ownBytes(w.dir)).toBe(text)
        expect(nodeFs.readdirSync(w.dir).filter((name) => name.startsWith(OWN_FILE))).toEqual([OWN_FILE])
    })

    test('a read error admits nothing and is read again', () => {
        let failing = true
        const fs = {
            ...nodeFs,
            readFileSync: ((file: string, ...rest: []) => {
                if (failing && file.endsWith(OWN_FILE)) {
                    throw Object.assign(new Error('busy'), { code: 'EBUSY' })
                }
                return nodeFs.readFileSync(file, ...rest)
            }) as typeof nodeFs.readFileSync,
        }
        const w = world({ fs })
        putOwn(w.dir, '{"v":1,"programs":["python"]}')
        expect(w.programs.ownList().body.unreadable).toBe(true)
        failing = false
        expect(w.programs.ownList().body).toEqual({ programs: ['python'], unreadable: false })
    })

    test('a failed write is reported and keeps the file', () => {
        const fs = { ...nodeFs, renameSync: () => { throw Object.assign(new Error('full'), { code: 'ENOSPC' }) } }
        const w = world({ fs: fs as unknown as typeof nodeFs })
        putOwn(w.dir, '{"v":1,"programs":["python"]}')
        expect(w.programs.ownAdd({ program: 'other' }).body).toEqual({ ok: false, reason: 'not-saved' })
        expect(w.programs.ownRemove({ program: 'python' }).body).toEqual({ ok: false, reason: 'not-saved' })
        expect(ownBytes(w.dir)).toBe('{"v":1,"programs":["python"]}')
        expect(nodeFs.readdirSync(w.dir).filter((name) => name.includes('.tmp-'))).toEqual([])
    })

    test('a leftover temporary file is removed at load', () => {
        const w = world()
        nodeFs.writeFileSync(join(w.dir, `${OWN_FILE}.tmp-0123456789abcdef`), 'x')
        w.programs.load()
        expect(nodeFs.readdirSync(w.dir)).toEqual([])
    })

    test('a restore clear keeps the list', () => {
        const w = world()
        w.programs.ownAdd({ program: 'python' })
        const bytes = ownBytes(w.dir)
        yes(w, request({ command: 'python' }))
        expect(w.programs.restoreClear().status).toBe(200)
        expect(ownBytes(w.dir)).toBe(bytes)
    })

    test('with the setting off every route is refused and nothing is written', () => {
        const w = world({ enabled: false })
        for (const answer of [w.programs.ownList(), w.programs.ownCheck({ program: 'python' }), w.programs.ownAdd({ program: 'python' }), w.programs.ownRemove({ program: 'python' })]) {
            expect(answer).toEqual({ status: 404, body: { ok: false, code: 'off' } })
        }
        expect(nodeFs.readdirSync(w.dir)).toEqual([])
    })

    test('a removed program does not start again', async () => {
        const w = world({ fs: { ...nodeFs, statSync: ((file: string) => (file.endsWith('python') ? { isFile: () => true, isDirectory: () => false } : nodeFs.statSync(file))) as typeof nodeFs.statSync, accessSync: () => undefined } })
        w.programs.ownAdd({ program: 'python' })
        const start = request({ command: 'python', args: ['-m', 'x'] })
        yes(w, start)
        await started(w, start)
        expect(w.spawned).toMatchObject([{ args: ['-m', 'x'], options: { shell: false } }])
        w.programs.ownRemove({ program: 'python' })
        expect((await w.programs.start({ ...start, follower: 'f2' })).body.code).toBe('not-allowed')
    })

    test('no program name reaches a log line', async () => {
        const w = world()
        putOwn(w.dir, '{"v":1,"programs":["SECRET-PROGRAM"')
        await w.programs.start(request({ command: 'SECRET-PROGRAM' }))
        w.programs.ownAdd({ program: 'SECRET-PROGRAM' })
        expect(w.logs.length).toBeGreaterThan(0)
        expect(w.logs.join('\n')).not.toContain('SECRET-PROGRAM')
    })
})

describe('P22: a yes of a scheduled run', () => {
    const fileText = (w: World) => nodeFs.readFileSync(join(w.dir, FILE_NAME), 'utf8')
    const rowsOf = (w: World) => (JSON.parse(fileText(w)) as { entries: { owner: string, hash: string, at: number }[] }).entries

    test('a stored yes starts the program for the runner', async () => {
        const w = world()
        putRows(w, [row('run:s1', runRequest())])
        await started(w, runRequest(), RUNNER)
        expect(w.spawned).toHaveLength(1)
    })

    test('a yes of one schedule does not start for another', async () => {
        const w = world()
        putRows(w, [row('run:s1', runRequest())])
        expect(await w.programs.start(runRequest({ owners: ['run:s2'] }), RUNNER))
            .toEqual({ status: 403, body: { ok: false, code: 'approval-needed' } })
        expect(w.spawned).toHaveLength(0)
    })

    test.each<[string, Partial<StartRequest>]>([
        ['another argument', { args: ['other.js'] }],
        ['another environment value', { env: [['K', 'w']] }],
        ['another command', { command: 'npx' }],
    ])('%s needs its own yes', async (_label, change) => {
        const w = world({ fs: { ...nodeFs, statSync: () => ({ isFile: () => true, isDirectory: () => true }), accessSync: () => undefined } as unknown as typeof nodeFs })
        const base = runRequest({ env: [['K', 'v']] })
        putRows(w, [row('run:s1', base)])
        expect((await w.programs.start({ ...base, ...change }, RUNNER)).body.code).toBe('approval-needed')
    })

    test('it starts beside the module\'s program of the same command and ends without it', async () => {
        const w = world()
        const module = request({ owners: ['mod:a'] })
        const run = runRequest()
        putRows(w, [row('mod:a', module), row('run:s1', run)])
        const first = await started(w, module)
        const second = await started(w, run, RUNNER)
        expect(second).not.toBe(first)
        expect(w.spawned).toHaveLength(2)
        expect(w.programs.stop({ program: second, follower: run.follower, now: true }, RUNNER).status).toBe(200)
        expect(w.kills).toEqual([-w.children[1].pid])
        expect((await w.programs.follow({ program: first, follower: module.follower, after: 0, waitMs: 0 })).body.ended).toBeUndefined()
    })

    test('two runs of one schedule get two processes, and the end of one leaves the other', async () => {
        const w = world()
        const one = runRequest({ follower: 'r1' })
        const two = runRequest({ follower: 'r2' })
        putRows(w, [row('run:s1', one)])
        const first = await started(w, one, RUNNER)
        const second = await started(w, two, RUNNER)
        expect(second).not.toBe(first)
        w.programs.stop({ program: first, follower: 'r1', now: true }, RUNNER)
        expect(w.kills).toEqual([-w.children[0].pid])
        expect((await w.programs.follow({ program: second, follower: 'r2', after: 0, waitMs: 0 }, RUNNER)).body.ended).toBeUndefined()
    })

    test('only the runner starts for a run, and only for a run', async () => {
        const w = world()
        const run = runRequest()
        const workspace = request({ args: ['ws'] })
        const module = request({ owners: ['mod:a'], args: ['mod'] })
        putRows(w, [row('run:s1', run), row('ws:w1', workspace), row('mod:a', module)])
        const bad = { status: 400, body: { ok: false, code: 'bad-request' } }
        expect(await w.programs.start(run, PAGE)).toEqual(bad)
        // No second argument is a page.
        expect(await w.programs.start(run)).toEqual(bad)
        expect(await w.programs.start(workspace, RUNNER)).toEqual(bad)
        expect(await w.programs.start(module, RUNNER)).toEqual(bad)
        // What the body says about the caller is not read.
        const claims = { runner: true, forRun: true }
        expect(await w.programs.start({ ...run, ...claims }, PAGE)).toEqual(bad)
        expect(await w.programs.start({ ...workspace, ...claims }, RUNNER)).toEqual(bad)
        expect(w.spawned).toHaveLength(0)
    })

    test('a page and the runner cannot reach each other\'s programs', async () => {
        const w = world()
        const run = runRequest({ follower: 'r' })
        const workspace = request()
        putRows(w, [row('run:s1', run), row('ws:w1', workspace)])
        const own = await started(w, workspace)
        const runs = await started(w, run, RUNNER)
        const gone = { status: 404, body: { ok: false, code: 'gone' } }
        const message = { jsonrpc: '2.0', id: 'm', method: 'tools/call' }
        for (const [program, follower, from] of [[runs, 'r', PAGE], [own, 'f1', RUNNER]] as const) {
            const claim = { runner: from === PAGE, forRun: from === PAGE }
            expect(w.programs.send({ program, follower, n: 1, message, ...claim }, from)).toEqual(gone)
            expect(await w.programs.follow({ program, follower, after: 0, waitMs: 0, ...claim }, from)).toEqual(gone)
            expect(w.programs.stop({ program, follower, now: true, ...claim }, from)).toEqual(gone)
            expect(w.programs.stop({ program, follower, now: false, ...claim }, from)).toEqual(gone)
        }
        expect(w.kills).toEqual([])
        expect(w.children.flatMap((child) => child.stdin.written)).toEqual([])
        for (const [program, follower, from] of [[runs, 'r', RUNNER], [own, 'f1', PAGE]] as const) {
            expect(w.programs.send({ program, follower, n: 2, message }, from).status).toBe(200)
            expect((await w.programs.follow({ program, follower, after: 0, waitMs: 0 }, from)).status).toBe(200)
            expect(w.programs.stop({ program, follower, now: true }, from).status).toBe(200)
        }
        expect(w.kills).toHaveLength(2)
    })

    test.each(['once', 'session', 'remember'])('approve gives no %s yes for a run', (choice) => {
        const w = world()
        expect(w.programs.approve({ page: 'p', owner: 'run:s1', hash: hashOf(runRequest()), choice }))
            .toEqual({ status: 400, body: { ok: false, code: 'bad-request' } })
        expect(nodeFs.readdirSync(w.dir)).toEqual([])
    })

    test('setRun replaces the rows of one schedule and keeps every other row', () => {
        const w = world()
        const a = runRequest({ args: ['a'] })
        const b = runRequest({ args: ['b'] })
        const c = runRequest({ args: ['c'] })
        const others = [row('ws:w1', a, 2), row('mod:m', a, 3), row('run:s2', a, 4), row('run:s10', a, 5)]
        putRows(w, [...others, row('run:s1', a, 6), row('run:s1', b, 7)])
        expect(w.programs.setRun({ owner: 'run:s1', hashes: [hashOf(a)], add: false }).status).toBe(200)
        expect(rowsOf(w)).toEqual([...others, row('run:s1', a, 6)])
        // `add: false` adds none.
        expect(w.programs.setRun({ owner: 'run:s1', hashes: [hashOf(a), hashOf(c)], add: false }).status).toBe(200)
        expect(rowsOf(w)).toEqual([...others, row('run:s1', a, 6)])
        w.clock.t = 50
        expect(w.programs.setRun({ owner: 'run:s1', hashes: [hashOf(a), hashOf(c), hashOf(c)], add: true }).status).toBe(200)
        expect(rowsOf(w)).toEqual([...others, row('run:s1', a, 6), row('run:s1', c, 50)])
        expect(w.programs.setRun({ owner: 'run:s1', hashes: [], add: false }).status).toBe(200)
        expect(rowsOf(w)).toEqual(others)
    })

    test('setRun writes nothing when nothing changes', () => {
        const writes: string[] = []
        const counting = { ...nodeFs, renameSync: (from: string, to: string) => { writes.push(to); nodeFs.renameSync(from, to) } } as unknown as typeof nodeFs
        const w = world({ fs: counting })
        const hashes = [hashOf(runRequest())]
        w.programs.setRun({ owner: 'run:s1', hashes: [], add: false })
        w.programs.setRun({ owner: 'run:s1', hashes, add: true })
        expect(writes).toHaveLength(1)
        w.programs.setRun({ owner: 'run:s1', hashes, add: true })
        w.programs.setRun({ owner: 'run:s1', hashes, add: false })
        expect(writes).toHaveLength(1)
    })

    test('a write error answers io and leaves the file', () => {
        const first = world()
        putRows(first, [row('run:s1', runRequest())])
        const text = fileText(first)
        const failing = { ...nodeFs, renameSync: () => { throw Object.assign(new Error('x'), { code: 'EACCES' }) } } as unknown as typeof nodeFs
        const w = world({ dir: first.dir, fs: failing })
        const io = { status: 500, body: { ok: false, code: 'io' } }
        expect(w.programs.setRun({ owner: 'run:s1', hashes: [], add: false })).toEqual(io)
        expect(w.programs.setRun({ owner: 'run:s2', hashes: [hashOf(runRequest())], add: true })).toEqual(io)
        expect(fileText(w)).toBe(text)
    })

    test('a read error answers io', () => {
        const flaky = { ...nodeFs, readFileSync: () => { throw Object.assign(new Error('x'), { code: 'EIO' }) } } as unknown as typeof nodeFs
        const w = world({ fs: flaky })
        expect(w.programs.setRun({ owner: 'run:s1', hashes: [], add: false }).status).toBe(500)
        expect(w.programs.setRun({ owner: 'run:s1', hashes: [], add: true }).status).toBe(500)
    })

    test('with programs off a yes is taken back and none is given', () => {
        const on = world()
        putRows(on, [row('run:s1', runRequest())])
        const off = world({ dir: on.dir, enabled: false })
        expect(off.programs.setRun({ owner: 'run:s1', hashes: [hashOf(runRequest())], add: true }))
            .toEqual({ status: 404, body: { ok: false, code: 'off' } })
        expect(off.programs.setRun({ owner: 'run:s1', hashes: [], add: false }).status).toBe(200)
        expect(rowsOf(off)).toEqual([])
    })

    test('an unreadable file is left alone by a removal and set aside by a yes', () => {
        const w = world()
        nodeFs.writeFileSync(join(w.dir, FILE_NAME), 'no json')
        expect(w.programs.setRun({ owner: 'run:s1', hashes: [], add: false }).status).toBe(200)
        expect(fileText(w)).toBe('no json')
        expect(w.programs.setRun({ owner: 'run:s1', hashes: [hashOf(runRequest())], add: true }).status).toBe(200)
        expect(nodeFs.readFileSync(join(w.dir, `${FILE_NAME}.unreadable`), 'utf8')).toBe('no json')
        expect(rowsOf(w)).toHaveLength(1)
    })

    test.each<[string, object]>([
        ['a workspace owner', { owner: 'ws:w1' }],
        ['a module owner', { owner: 'mod:m' }],
        ['an empty id', { owner: 'run:' }],
        ['no owner', { owner: undefined }],
        ['a hash that is not one', { hashes: ['x'] }],
        ['hashes that are not a list', { hashes: 'x' }],
        ['add that is not a boolean', { add: 'yes' }],
    ])('setRun refuses %s', (_label, change) => {
        const w = world()
        expect(w.programs.setRun({ owner: 'run:s1', hashes: [], add: false, ...change }))
            .toEqual({ status: 400, body: { ok: false, code: 'bad-request' } })
    })

    test('the yes can be listed and revoked', () => {
        const w = world()
        putRows(w, [row('run:s1', runRequest())])
        expect(w.programs.list().body.rows).toEqual([row('run:s1', runRequest())])
        expect(w.programs.revoke({ owner: 'run:s1', hash: hashOf(runRequest()) }).status).toBe(200)
        expect(rowsOf(w)).toEqual([])
    })

    test('a run\'s program ends without contact, at a restore clear and at exit', async () => {
        const run = runRequest()
        const swept = world()
        putRows(swept, [row('run:s1', run)])
        await started(swept, run, RUNNER)
        swept.clock.t += 120_000
        swept.programs.sweep()
        expect(swept.kills).toEqual([-swept.children[0].pid])

        const restored = world()
        putRows(restored, [row('run:s1', run)])
        await started(restored, run, RUNNER)
        expect(restored.programs.restoreClear().body.removed).toBe(1)
        expect(restored.kills).toEqual([-restored.children[0].pid])
        expect((await restored.programs.start(run, RUNNER)).body.code).toBe('approval-needed')

        const exiting = world()
        putRows(exiting, [row('run:s1', run)])
        await started(exiting, run, RUNNER)
        exiting.programs.stopAll()
        expect(exiting.kills).toEqual([-exiting.children[0].pid])
    })

    test('the module of 0.1.6 keeps the new rows, uses none and clears them', async () => {
        const release = await extractRelease('0.1.6')
        try {
            const old = createRequire(import.meta.url)(join(dirname(release.script), 'mcpPrograms.cjs')) as { createMcpPrograms: (deps: Deps) => Programs }
            const w = world()
            const workspace = request({ args: ['ws'] })
            const module = request({ owners: ['mod:m'], args: ['mod'] })
            const run = runRequest({ args: ['run'] })
            yes(w, workspace)
            yes(w, module)
            w.programs.setRun({ owner: 'run:s1', hashes: [hashOf(run)], add: true })
            const runRow = rowsOf(w)[2]

            const open = () => {
                const programs = old.createMcpPrograms(oldDeps(w.dir))
                made.push(programs)
                programs.load()
                return programs
            }
            const before = open()
            expect(before.list().body).toMatchObject({ unreadable: false, rows: [{ owner: 'ws:w1' }, { owner: 'mod:m' }, { owner: 'run:s1' }] })
            expect(before.approved({ page: 'p', owners: ['ws:w1'], hash: hashOf(workspace) }).body.approved).toBe(true)
            expect(before.approve({ page: 'p', owner: 'ws:w2', hash: hashOf(workspace), choice: 'remember' }).status).toBe(200)
            expect(before.revoke({ owner: 'ws:w1', hash: hashOf(workspace) }).status).toBe(200)
            expect(before.revoke({ owner: 'run:s1', hash: hashOf(run) }).status).toBe(400)
            expect((await before.start(run)).status).toBe(400)
            const after = open()
            expect(after.list().body.rows).toContainEqual(runRow)
            expect(rowsOf(w)).toContainEqual(runRow)
            expect(after.restoreClear().status).toBe(200)
            expect(rowsOf(w)).toEqual([])
        } finally {
            await release.dispose()
        }
    }, 60_000)
})
