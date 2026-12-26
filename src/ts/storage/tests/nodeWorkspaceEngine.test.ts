// @vitest-environment node
/**
 * server/node/workspaceFs.cjs, the Node assistant workspace engine, over real
 * temp directories. A recording and fault-injecting wrapper around the real
 * `fs` logs every call (`op path`), runs hooks before a call (swap a directory
 * for a link, plant a file), injects errors and overrides results, so each
 * ordering and race rule is observable on every host. Rows that need links skip
 * only when the host refuses to create them (unprivileged Windows cannot create
 * file symlinks; junctions need no right).
 */
import { createRequire } from 'node:module'
import * as nodeFs from 'node:fs'
import * as nodeOs from 'node:os'
import * as nodePath from 'node:path'
import { createHash } from 'node:crypto'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { linuxDisk } from './linuxDiskFs'

type Reply = { ok: boolean, code?: string } & Record<string, unknown>
interface Tally { files: number, bytes: number }
interface Engine {
    check(id: unknown): Promise<Reply>
    list(id: unknown, dir: unknown, cap: unknown): Promise<Reply>
    walk(id: unknown, prefix: unknown, caps: unknown): Promise<Reply>
    hash(id: unknown, rel: unknown): Promise<Reply>
    readMany(id: unknown, rels: unknown, budget: unknown): Promise<Reply>
    write(id: unknown, args: unknown, body: unknown): Promise<Reply>
    move(id: unknown, args: unknown): Promise<Reply>
    delete(id: unknown, args: unknown): Promise<Reply>
    removeTemp(id: unknown, args: unknown): Promise<Reply>
    ensureFolder(id: unknown): Promise<Reply>
    usage(id: unknown): Promise<Reply>
    removeWorkspace(id: unknown): Promise<Reply>
    scanRoot(): Promise<Reply>
    sweepAtStart(): Promise<Reply>
}
interface FakeHandle {
    stat(options: { bigint: true }): Promise<nodeFs.BigIntStats>
    read(buffer: Buffer, offset: number, length: number, position: number | null): Promise<{ bytesRead: number }>
    write(buffer: Uint8Array, offset: number, length: number, position: number | null): Promise<{ bytesWritten: number }>
    chmod(mode: number): Promise<void>
    sync(): Promise<void>
    close(): Promise<void>
}
interface FakeFs {
    constants: typeof nodeFs.constants
    realpath: () => never
    realpathSync: () => never
    promises: {
        lstat(target: string, options: { bigint: true }): Promise<nodeFs.BigIntStats>
        stat(target: string, options: { bigint: true }): Promise<nodeFs.BigIntStats>
        realpath(target: string): Promise<string>
        readdir(target: string, options?: { withFileTypes: true }): Promise<string[] | nodeFs.Dirent[]>
        open(target: string, flags: string | number, mode?: number): Promise<FakeHandle>
        mkdir(target: string): Promise<void>
        rename(from: string, to: string): Promise<void>
        unlink(target: string): Promise<void>
        rmdir(target: string): Promise<void>
    }
}
interface EngineOptions {
    fs: FakeFs
    realRoot: string
    caps: { maxBytes: number, maxFiles: number }
    isOn: (id: string) => boolean
    platform?: string
    path?: nodePath.PlatformPath
    now?: () => number
    log?: (line: string) => void
    tallies?: Map<string, Tally>
}
interface Module {
    createWorkspaceEngine(options: EngineOptions): Engine
    isWorkspaceId(value: unknown): boolean
    parseWriteArgs(header: unknown, bodyLength: number): { ok: boolean, code?: string, args?: Record<string, unknown> }
    CODES: string[]
    LIMITS: Record<string, number>
}
const mod = createRequire(import.meta.url)('../../../../server/node/workspaceFs.cjs') as Module

type Args = unknown[]
interface Rule {
    op: string
    /** Matches by target path (and the call's arguments). */
    match?: (target: string, args: Args) => boolean
    /** Fires only on the nth matching call. */
    nth?: number
    before?: (target: string, args: Args) => Promise<void> | void
    after?: (target: string) => void
    /** Throws an error with this errno code instead of calling through. */
    fault?: string
    map?: (value: unknown, target: string) => unknown
    hits: number
}
interface Env {
    root: string
    realRoot: string
    outside: string
    ws: string
    engine: Engine
    log: string[]
    rules: Rule[]
    isOnCalls: string[]
    on: Set<string>
    violations: string[]
    tallies: Map<string, Tally>
    lines: string[]
}

const WS = '11111111-1111-4111-8111-111111111111'
const OTHER_WS = '22222222-2222-4222-8222-222222222222'
const THIRD_WS = '33333333-3333-4333-8333-333333333333'
const LETTER_WS = 'abcdefab-cdef-4abc-8def-abcdefabcdef'
const WIN32 = process.platform === 'win32'
const MIB = 1024 * 1024

let env: Env
let created: string[] = []
let tmpCounter = 0

const sha = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex')
const nextTmp = (): string => `.rt-${(++tmpCounter).toString(16).padStart(16, '0')}.tmp`
const token = (): string => (++tmpCounter).toString(16).padStart(16, '0')

function label(target: string): string {
    const rel = nodePath.relative(env.realRoot, target).split(nodePath.sep).join('/')
    return (rel === '' ? 'R' : rel).replace(WS, 'W').replace(OTHER_WS, 'V').replace(/\.rt-[0-9a-f]{16}\.tmp/g, 'TMP')
}

function wsPath(...parts: string[]): string {
    return nodePath.join(env.realRoot, WS, ...parts)
}

function addRule(rule: Omit<Rule, 'hits'>): Rule {
    const full: Rule = { ...rule, hits: 0 }
    env.rules.push(full)
    return full
}

function errno(code: string): NodeJS.ErrnoException {
    return Object.assign(new Error(code), { code })
}

async function intercept<T>(op: string, target: string, args: Args, call: () => Promise<T>, to?: string): Promise<T> {
    env.log.push(to === undefined ? `${op} ${label(target)}` : `${op} ${label(target)} ${label(to)}`)
    const fired: Rule[] = []
    for (const rule of env.rules) {
        if (rule.op !== op || (rule.match !== undefined && !rule.match(target, args))) {
            continue
        }
        rule.hits += 1
        if (rule.nth !== undefined && rule.hits !== rule.nth) {
            continue
        }
        if (rule.before !== undefined) {
            await rule.before(target, args)
        }
        if (rule.fault !== undefined) {
            throw errno(rule.fault)
        }
        fired.push(rule)
    }
    let value: unknown = await call()
    for (const rule of fired) {
        if (rule.map !== undefined) {
            value = rule.map(value, target)
        }
        rule.after?.(target)
    }
    return value as T
}

function wrapHandle(handle: nodeFs.promises.FileHandle, target: string): FakeHandle {
    return {
        stat: (options) => intercept('fh.stat', target, [options], () => handle.stat(options)),
        read: (buffer, offset, length, position) => intercept('fh.read', target, [], () => handle.read(buffer, offset, length, position)),
        write: (buffer, offset, length, position) => intercept('fh.write', target, [], () => handle.write(buffer, offset, length, position)),
        chmod: (mode) => intercept('fh.chmod', target, [mode], () => handle.chmod(mode)),
        sync: () => intercept('fh.sync', target, [], () => handle.sync()),
        close: () => intercept('fh.close', target, [], () => handle.close()),
    }
}

function buildFs(real = nodeFs.promises): FakeFs {
    const forbidden = (name: string) => (): never => {
        env.violations.push(name)
        throw new Error(`${name} must not be called`)
    }
    return {
        constants: nodeFs.constants,
        realpath: forbidden('fs.realpath'),
        realpathSync: forbidden('fs.realpathSync'),
        promises: {
            lstat: (target, options) => intercept('lstat', target, [options], () => real.lstat(target, options)),
            stat: (target, options) => intercept('stat', target, [options], () => real.stat(target, options)),
            realpath: (target) => intercept('realpath', target, [], () => real.realpath(target)),
            readdir: (target, options) => intercept('readdir', target, [options], async () => (options === undefined ? await real.readdir(target) : await real.readdir(target, options))),
            open: (target, flags, mode) => intercept('open', target, [flags, mode], async () => wrapHandle(await real.open(target, flags, mode), target)),
            mkdir: (target) => intercept('mkdir', target, [], async () => { await real.mkdir(target) }),
            rename: (from, to) => intercept('rename', from, [from, to], () => real.rename(from, to), to),
            unlink: (target) => intercept('unlink', target, [], () => real.unlink(target)),
            rmdir: (target) => intercept('rmdir', target, [], () => real.rmdir(target)),
        },
    }
}

interface EnvOptions {
    throwingLog?: boolean
    caps?: { maxBytes: number, maxFiles: number }
    noWorkspace?: boolean
    now?: () => number
    tallies?: Map<string, Tally>
    platform?: string
    /** The engine runs as on Linux, over a disk that ignores or respects letter case. */
    disk?: 'folds' | 'respects'
}

function makeEnv(options: EnvOptions = {}): Env {
    const root = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'w1a-'))
    const outside = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'w1a-out-'))
    created.push(root, outside)
    const realRoot = nodeFs.realpathSync.native(root)
    const tallies = options.tallies ?? new Map<string, Tally>()
    const built: Env = {
        root,
        realRoot,
        outside: nodeFs.realpathSync.native(outside),
        ws: WS,
        engine: undefined as unknown as Engine,
        log: [],
        rules: [],
        isOnCalls: [],
        on: new Set([WS, OTHER_WS]),
        violations: [],
        tallies,
        lines: [],
    }
    env = built
    built.engine = mod.createWorkspaceEngine({
        fs: buildFs(options.disk === undefined ? undefined : linuxDisk(realRoot, options.disk)),
        realRoot,
        caps: options.caps ?? { maxBytes: 1024 * MIB, maxFiles: 100000 },
        isOn: (id) => {
            built.isOnCalls.push(id)
            return built.on.has(id)
        },
        platform: options.disk === undefined ? options.platform : 'linux',
        now: options.now,
        log: (line) => {
            built.lines.push(line)
            if (options.throwingLog === true) {
                throw new Error('log sink down')
            }
        },
        tallies,
    })
    if (options.noWorkspace !== true) {
        nodeFs.mkdirSync(nodePath.join(realRoot, WS))
    }
    return built
}

afterEach(() => {
    if (env !== undefined) {
        expect(env.violations).toEqual([])
    }
    for (const dir of created) {
        nodeFs.rmSync(dir, { recursive: true, force: true })
    }
    created = []
})

function put(rel: string, data: string | Buffer = 'x', mode?: number): string {
    const full = wsPath(...rel.split('/'))
    nodeFs.mkdirSync(nodePath.dirname(full), { recursive: true })
    nodeFs.writeFileSync(full, data)
    if (mode !== undefined) {
        nodeFs.chmodSync(full, mode)
    }
    return full
}

const read = (rel: string): string => nodeFs.readFileSync(wsPath(...rel.split('/')), 'utf8')
const exists = (full: string): boolean => nodeFs.existsSync(full)
const names = (dir: string): string[] => nodeFs.readdirSync(dir).sort()

function create(rel: string, data: string, extra: Record<string, unknown> = {}): Promise<Reply> {
    return env.engine.write(WS, { rel, expectPreHash: 'absent', tmp: nextTmp(), ...extra }, Buffer.from(data))
}

function replace(rel: string, hash: string, data: string): Promise<Reply> {
    return env.engine.write(WS, { rel, expectPreHash: hash, tmp: nextTmp() }, Buffer.from(data))
}

const invalid: Reply = { ok: false, code: 'invalid' }

function fieldsOf<T>(reply: Reply, key: string): T {
    return reply[key] as T
}

function decodeFrame(frame: Buffer): { header: { v: number, files: Array<{ rel: string, code?: string, size?: number, sha256?: string, offset?: number, len?: number }>, truncated: boolean }, section: Buffer } {
    const length = frame.readUInt32LE(0)
    return {
        header: JSON.parse(frame.subarray(4, 4 + length).toString('utf8')),
        section: frame.subarray(4 + length),
    }
}

interface Deferred { release: () => void, arrived: Promise<void>, hold: () => Promise<void> }
function gate(): Deferred {
    let release!: () => void
    let arrive!: () => void
    const open = new Promise<void>((resolve) => { release = resolve })
    const arrived = new Promise<void>((resolve) => { arrive = resolve })
    return { release, arrived, hold: async () => { arrive(); await open } }
}

async function settledWithin(promise: Promise<unknown>, ms = 80): Promise<boolean> {
    return Promise.race([promise.then(() => true, () => true), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), ms))])
}

function probeLinks(): { dir: boolean, file: boolean } {
    const probe = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'w1a-probe-'))
    const result = { dir: false, file: false }
    try {
        nodeFs.mkdirSync(nodePath.join(probe, 'target'))
        nodeFs.writeFileSync(nodePath.join(probe, 'target.txt'), 'x')
        try {
            nodeFs.symlinkSync(nodePath.join(probe, 'target'), nodePath.join(probe, 'dl'), WIN32 ? 'junction' : 'dir')
            result.dir = true
        } catch { /* host refuses directory links */ }
        try {
            nodeFs.symlinkSync(nodePath.join(probe, 'target.txt'), nodePath.join(probe, 'fl'), 'file')
            result.file = true
        } catch { /* unprivileged Windows cannot create file symlinks */ }
    } finally {
        nodeFs.rmSync(probe, { recursive: true, force: true })
    }
    return result
}
const links = probeLinks()
const dirLinkTest = test.skipIf(!links.dir)
const fileLinkTest = test.skipIf(!links.file)

function linkDir(at: string, target: string): void {
    nodeFs.symlinkSync(target, at, WIN32 ? 'junction' : 'dir')
}

/** Replaces the directory `at` by a link to `target` (the swap a racing process makes). */
function swapForLink(at: string, target: string): void {
    nodeFs.renameSync(at, `${at}.gone`)
    linkDir(at, target)
}

function plantOutside(): string {
    const sentinel = nodePath.join(env.outside, 'secret.txt')
    nodeFs.writeFileSync(sentinel, 'outside')
    return sentinel
}

function outsideTree(): string[] {
    const found: string[] = []
    const walk = (dir: string): void => {
        for (const entry of nodeFs.readdirSync(dir, { withFileTypes: true })) {
            const full = nodePath.join(dir, entry.name)
            found.push(`${nodePath.relative(env.outside, full).split(nodePath.sep).join('/')}:${entry.isDirectory() ? 'd' : nodeFs.readFileSync(full, 'utf8')}`)
            if (entry.isDirectory()) {
                walk(full)
            }
        }
    }
    walk(env.outside)
    return found.sort()
}

// ---------------------------------------------------------------------------
// W1-T1 grammar and pure checks
// ---------------------------------------------------------------------------

describe('W1-T1 grammar and pure checks', () => {
    const segmentsOf = (lengths: number[]): string => lengths.map((n) => 'x'.repeat(n)).join('/')
    const badRels: Array<[string, string]> = [
        ['dot-dot', '..'],
        ['dot-dot nested', 'a/../b'],
        ['dot', 'a/./b'],
        ['absolute', '/abs'],
        ['trailing slash', 'a/'],
        ['empty segment', 'a//b'],
        ['drive letter', 'C:x'],
        ['backslash', 'a\\b'],
        ['NUL', 'a\u0000b'],
        ['control', 'a\u0001b'],
        ['DEL', 'a\u007fb'],
        ['wildcards', 'a*b'],
        ['reserved stem', 'con.txt'],
        ['reserved stem upper', 'COM1'],
        ['superscript device', 'com¹.log'],
        ['dollar device', 'conin$'],
        ['trailing dot', 'a.'],
        ['trailing space', 'a '],
        ['non-NFC', 'é.txt'],
        ['lone surrogate', '\ud800.txt'],
        ['256-byte segment', 'x'.repeat(256)],
        ['1025-byte path', segmentsOf([255, 255, 255, 128, 128])],
        ['depth 33', Array.from({ length: 33 }, () => 'a').join('/')],
        ['empty', ''],
    ]

    test.each(badRels)('hash refuses %s with no fs call and no switch read', async (_name, rel) => {
        makeEnv()
        expect(await env.engine.hash(WS, rel)).toEqual(invalid)
        expect(env.log).toEqual([])
        expect(env.isOnCalls).toEqual([])
    })

    test.each([
        ['255-byte segment', 'x'.repeat(255)],
        ['1024-byte path', segmentsOf([255, 255, 255, 128, 127])],
        ['depth 32', Array.from({ length: 32 }, () => 'a').join('/')],
        ['reserved stem as non-stem', 'console.txt'],
    ])('hash accepts the boundary %s (reaches the file system)', async (_name, rel) => {
        makeEnv()
        const reply = await env.engine.hash(WS, rel)
        expect(reply).toEqual({ ok: false, code: 'not-found' })
        expect(env.log.length).toBeGreaterThan(0)
    })

    test('list and walk take the empty directory but not a malformed one', async () => {
        makeEnv()
        expect((await env.engine.list(WS, '', 10)).ok).toBe(true)
        expect((await env.engine.walk(WS, '', { maxFiles: 10, maxBytes: 1000, ms: 1000 })).ok).toBe(true)
        env.log.length = 0
        for (const dir of ['a/', '/a', 'a//b', '..']) {
            expect(await env.engine.list(WS, dir, 10)).toEqual(invalid)
            expect(await env.engine.walk(WS, dir, { maxFiles: 1, maxBytes: 1, ms: 1 })).toEqual(invalid)
        }
        expect(await env.engine.list(WS, '', 1.5)).toEqual(invalid)
        expect(await env.engine.list(WS, '', '5')).toEqual(invalid)
        expect(await env.engine.walk(WS, '', { maxFiles: -1, maxBytes: 1, ms: 1 })).toEqual(invalid)
        expect(await env.engine.walk(WS, '', null)).toEqual(invalid)
        expect(env.log).toEqual([])
        expect(env.isOnCalls.length).toBe(2)
    })

    test('every operation refuses a bad workspace id with no fs call and no switch read', async () => {
        makeEnv()
        const body = Buffer.from('x')
        const calls: Array<(id: unknown) => Promise<Reply>> = [
            (id) => env.engine.check(id),
            (id) => env.engine.list(id, '', 10),
            (id) => env.engine.walk(id, '', { maxFiles: 1, maxBytes: 1, ms: 1 }),
            (id) => env.engine.hash(id, 'a.txt'),
            (id) => env.engine.readMany(id, ['a.txt'], { perFile: 10, total: 10 }),
            (id) => env.engine.write(id, { rel: 'a.txt', expectPreHash: 'absent', tmp: nextTmp() }, body),
            (id) => env.engine.move(id, { from: 'a', to: 'b', expectPreHash: sha('x'), token: token() }),
            (id) => env.engine.delete(id, { rel: 'a', expectPreHash: sha('x'), token: token() }),
            (id) => env.engine.removeTemp(id, { dir: '', tmp: nextTmp(), token: token() }),
            (id) => env.engine.ensureFolder(id),
            (id) => env.engine.usage(id),
            (id) => env.engine.removeWorkspace(id),
        ]
        for (const bad of ['', 'nope', LETTER_WS.toUpperCase(),`${WS}x`, `../${WS}`, 7, null, undefined]) {
            for (const call of calls) {
                expect(await call(bad)).toEqual(invalid)
            }
        }
        expect(env.log).toEqual([])
        expect(env.isOnCalls).toEqual([])
        expect(mod.isWorkspaceId(LETTER_WS)).toBe(true)
        expect(mod.isWorkspaceId(LETTER_WS.toUpperCase())).toBe(false)
    })

    test('write arguments: tmp, hash, mode, temp-named leaf, size and body bounds', async () => {
        makeEnv()
        const ok = { rel: 'a.txt', expectPreHash: 'absent', tmp: nextTmp() }
        const body = Buffer.from('x')
        const cases: Array<[string, unknown, unknown]> = [
            ['bad tmp', { ...ok, tmp: '.rt-zz.tmp' }, body],
            ['upper-hex tmp', { ...ok, tmp: '.rt-0123456789ABCDEF.tmp' }, body],
            ['tmp not a string', { ...ok, tmp: 7 }, body],
            ['bad hash', { ...ok, expectPreHash: 'abc' }, body],
            ['upper-hex hash', { ...ok, expectPreHash: sha('x').toUpperCase() }, body],
            ['mode with a hash', { ...ok, expectPreHash: sha('x'), mode: 0o600 }, body],
            ['mode above 0o777', { ...ok, mode: 0o1000 }, body],
            ['negative mode', { ...ok, mode: -1 }, body],
            ['fractional mode', { ...ok, mode: 1.5 }, body],
            ['temp-named leaf', { ...ok, rel: 'd/.rt-abc.tmp' }, body],
            ['full temp-named leaf', { ...ok, rel: `d/${nextTmp()}` }, body],
            ['body not bytes', ok, 'text'],
            ['args not an object', 'x', body],
            ['args null', null, body],
        ]
        for (const [name, args, data] of cases) {
            expect(await env.engine.write(WS, args, data), name).toEqual(invalid)
        }
        expect(await env.engine.write(WS, ok, Buffer.alloc(mod.LIMITS.WRITE_MAX + 1))).toEqual({ ok: false, code: 'too-large' })
        expect(env.log).toEqual([])
        expect(env.isOnCalls).toEqual([])
    })

    test('move: bad token, hash, from equal to, temp-named leaf', async () => {
        makeEnv()
        put('a.txt', 'hello')
        const good = { from: 'a.txt', to: 'b.txt', expectPreHash: sha('hello'), token: token() }
        for (const patch of [
            { token: 'zz' },
            { token: token().toUpperCase().replace(/[0-9]/g, 'A') },
            { token: 7 },
            { expectPreHash: 'absent' },
            { expectPreHash: 'abc' },
            { to: 'a.txt' },
            { to: '.rt-0123456789abcdef.tmp' },
            { from: '../a.txt' },
        ]) {
            expect(await env.engine.move(WS, { ...good, ...patch }), JSON.stringify(patch)).toEqual(invalid)
        }
        expect(await env.engine.move(WS, null)).toEqual(invalid)
        expect(env.log).toEqual([])
        expect(read('a.txt')).toBe('hello')
    })

    test('delete: bad token and hash', async () => {
        makeEnv()
        put('a.txt', 'hello')
        const good = { rel: 'a.txt', expectPreHash: sha('hello'), token: token() }
        for (const patch of [{ token: 'zz' }, { token: undefined }, { expectPreHash: 'absent' }, { rel: 'a/' }]) {
            expect(await env.engine.delete(WS, { ...good, ...patch }), JSON.stringify(patch)).toEqual(invalid)
        }
        expect(env.log).toEqual([])
        expect(read('a.txt')).toBe('hello')
    })

    test('removeTemp: bad token, tmp and dir', async () => {
        makeEnv()
        const temp = put(nextTmp(), 'x')
        const good = { dir: '', tmp: nodePath.basename(temp), token: token() }
        for (const patch of [{ token: 'zz' }, { token: null }, { tmp: '.rt-zz.tmp' }, { tmp: 'a.txt' }, { dir: 'a/' }]) {
            expect(await env.engine.removeTemp(WS, { ...good, ...patch }), JSON.stringify(patch)).toEqual(invalid)
        }
        expect(env.log).toEqual([])
        expect(exists(temp)).toBe(true)
    })

    test('readMany: a malformed entry fails only itself at its index; the call shape is checked purely', async () => {
        makeEnv()
        put('a.txt', 'aa')
        put('b.txt', 'bb')
        const reply = await env.engine.readMany(WS, ['a.txt', '../x', 'con.txt', 'b.txt', 'a//b'], { perFile: 100, total: 1000 })
        expect(reply.ok).toBe(true)
        const { header, section } = decodeFrame(fieldsOf<Buffer>(reply, 'frame'))
        expect(header.files.map((file) => [file.rel, file.code ?? 'ok'])).toEqual([
            ['a.txt', 'ok'], ['../x', 'invalid'], ['con.txt', 'invalid'], ['b.txt', 'ok'], ['a//b', 'invalid'],
        ])
        expect(section.toString('utf8')).toBe('aabb')
        for (const rel of ['../x', 'con.txt', 'a//b']) {
            expect(env.log.some((line) => line.includes(rel))).toBe(false)
        }
        env.log.length = 0
        expect(await env.engine.readMany(WS, Array.from({ length: 257 }, () => 'a.txt'), { perFile: 1, total: 1 })).toEqual(invalid)
        expect(await env.engine.readMany(WS, 'a.txt', { perFile: 1, total: 1 })).toEqual(invalid)
        expect(await env.engine.readMany(WS, ['a.txt', 7], { perFile: 1, total: 1 })).toEqual(invalid)
        expect(await env.engine.readMany(WS, ['a.txt'], { perFile: -1, total: 1 })).toEqual(invalid)
        expect(await env.engine.readMany(WS, ['a.txt'], null)).toEqual(invalid)
        expect(env.log).toEqual([])
    })

    test('parseWriteArgs reads the header and refuses a size mismatch or a malformed header', () => {
        const args = { root: WS, rel: 'a.txt', expectPreHash: 'absent', tmp: nextTmp(), size: 3, mode: 0o600 }
        const header = encodeURIComponent(JSON.stringify(args))
        expect(mod.parseWriteArgs(header, 3)).toEqual({ ok: true, args: { root: WS, rel: 'a.txt', expectPreHash: 'absent', tmp: args.tmp, mode: 0o600 } })
        expect(mod.parseWriteArgs(header, 4)).toEqual(invalid)
        expect(mod.parseWriteArgs('%E0%A4%A', 3)).toEqual(invalid)
        expect(mod.parseWriteArgs('not json', 3)).toEqual(invalid)
        expect(mod.parseWriteArgs(undefined, 3)).toEqual(invalid)
        expect(mod.parseWriteArgs(encodeURIComponent(JSON.stringify({ ...args, size: '3' })), 3)).toEqual(invalid)
        expect(mod.parseWriteArgs(encodeURIComponent(JSON.stringify([args])), 3)).toEqual(invalid)
        expect(mod.parseWriteArgs(encodeURIComponent(JSON.stringify({ ...args, rel: 5 })), 3)).toEqual(invalid)
    })

    test('the code vocabulary is the thirteen documented codes', () => {
        expect([...mod.CODES].sort()).toEqual([
            'changed', 'in-use', 'invalid', 'io', 'link', 'not-consented', 'not-exact', 'not-found', 'read-only',
            'root-missing', 'too-large', 'unsupported-fs', 'workspace-full',
        ])
    })
})

// ---------------------------------------------------------------------------
// Reads and writes, plain behaviour
// ---------------------------------------------------------------------------

describe('reads', () => {
    test('check, root-missing, a file in place of the workspace folder', async () => {
        makeEnv()
        expect(await env.engine.check(WS)).toEqual({ ok: true })
        expect(await env.engine.check(OTHER_WS)).toEqual({ ok: false, code: 'root-missing' })
        expect(await env.engine.hash(OTHER_WS, 'a.txt')).toEqual({ ok: false, code: 'root-missing' })
        expect(await env.engine.readMany(OTHER_WS, ['a.txt'], { perFile: 1, total: 1 })).toEqual({ ok: false, code: 'root-missing' })
        nodeFs.writeFileSync(nodePath.join(env.realRoot, OTHER_WS), 'x')
        expect(await env.engine.check(OTHER_WS)).toEqual({ ok: false, code: 'link' })
    })

    test('list: sorted, temps hidden, sizes, large, link-free, truncated at the cap, JSON-safe', async () => {
        makeEnv()
        put('b.txt', 'bb')
        put('a/inner.txt', 'i')
        put('big.bin', Buffer.alloc(MIB + 1))
        put(nextTmp(), 'temp')
        put('.rt-abc.tmp', 'loose temp')
        const reply = await env.engine.list(WS, '', 100)
        expect(JSON.parse(JSON.stringify(reply))).toEqual({
            ok: true,
            truncated: false,
            entries: [
                { name: 'a', kind: 'dir', size: 0 },
                { name: 'b.txt', kind: 'file', size: 2 },
                { name: 'big.bin', kind: 'file', size: MIB + 1, large: true },
            ],
        })
        expect(await env.engine.list(WS, 'a', 5)).toEqual({ ok: true, truncated: false, entries: [{ name: 'inner.txt', kind: 'file', size: 1 }] })
        const capped = await env.engine.list(WS, '', 2)
        expect(fieldsOf<unknown[]>(capped, 'entries').length).toBe(2)
        expect(capped.truncated).toBe(true)
        const exact = await env.engine.list(WS, '', 3)
        expect(exact.truncated).toBe(false)
        expect((await env.engine.list(WS, '', 0)).truncated).toBe(true)
        expect((await env.engine.list(WS, '', 999999)).ok).toBe(true)
        expect(await env.engine.list(WS, 'missing', 5)).toEqual({ ok: false, code: 'not-found' })
        expect(await env.engine.list(WS, 'b.txt', 5)).toEqual({ ok: false, code: 'not-found' })
    })

    test.skipIf(WIN32)('list marks a name the grammar refuses as unaddressable', async () => {
        makeEnv()
        put('a:b.txt', 'x')
        put('ok.txt', 'x')
        const entries = fieldsOf<Array<{ name: string, unaddressable?: boolean }>>(await env.engine.list(WS, '', 10), 'entries')
        expect(entries).toEqual([
            { name: 'a:b.txt', kind: 'file', size: 1, unaddressable: true },
            { name: 'ok.txt', kind: 'file', size: 1 },
        ])
        const walked = fieldsOf<Array<{ rel: string }>>(await env.engine.walk(WS, '', { maxFiles: 10, maxBytes: 1000, ms: 1000 }), 'files')
        expect(walked.map((file) => file.rel)).toEqual(['ok.txt'])
    })

    test('walk: nested files in name order, skips .git, node_modules, temps; caps truncate; the deadline truncates', async () => {
        makeEnv()
        put('a/deep/f.txt', '12345')
        put('b.txt', 'bb')
        put('.git/config', 'g')
        put('node_modules/m/i.js', 'm')
        put('a/.GIT/x', 'g')
        put(nextTmp(), 'temp')
        const all = await env.engine.walk(WS, '', { maxFiles: 100, maxBytes: 1000, ms: 5000 })
        expect(JSON.parse(JSON.stringify(all))).toEqual({
            ok: true,
            truncated: false,
            files: [{ rel: 'a/deep/f.txt', size: 5 }, { rel: 'b.txt', size: 2 }],
        })
        expect(fieldsOf<Array<{ rel: string }>>(await env.engine.walk(WS, 'a', { maxFiles: 100, maxBytes: 1000, ms: 5000 }), 'files').map((f) => f.rel)).toEqual(['a/deep/f.txt'])
        const byFiles = await env.engine.walk(WS, '', { maxFiles: 1, maxBytes: 1000, ms: 5000 })
        expect(fieldsOf<unknown[]>(byFiles, 'files').length).toBe(1)
        expect(byFiles.truncated).toBe(true)
        const byBytes = await env.engine.walk(WS, '', { maxFiles: 100, maxBytes: 6, ms: 5000 })
        expect(fieldsOf<unknown[]>(byBytes, 'files').length).toBe(1)
        expect(byBytes.truncated).toBe(true)
        expect((await env.engine.walk(WS, '', { maxFiles: 10 ** 9, maxBytes: 10 ** 12, ms: 10 ** 9 })).ok).toBe(true)
        let clock = 0
        makeEnv({ now: () => (clock += 1000) })
        put('a.txt', 'x')
        const late = await env.engine.walk(WS, '', { maxFiles: 10, maxBytes: 100, ms: 5 })
        expect(late).toEqual({ ok: true, files: [], truncated: true })
    })

    test('walk stops at depth 32 and lists large files', async () => {
        makeEnv()
        put(`${Array.from({ length: 30 }, () => 'd').join('/')}/f.txt`, 'x')
        put(`${Array.from({ length: 31 }, () => 'd').join('/')}/g.txt`, 'x')
        put('big.bin', Buffer.alloc(MIB + 1))
        const files = fieldsOf<Array<{ rel: string, large?: boolean }>>(await env.engine.walk(WS, '', { maxFiles: 100, maxBytes: 100 * MIB, ms: 5000 }), 'files')
        expect(files.map((file) => file.rel)).toEqual(['big.bin', `${Array.from({ length: 30 }, () => 'd').join('/')}/f.txt`, `${Array.from({ length: 31 }, () => 'd').join('/')}/g.txt`].sort())
        expect(files.find((file) => file.rel === 'big.bin')?.large).toBe(true)
        put(`${Array.from({ length: 32 }, () => 'd').join('/')}/h.txt`, 'x')
        const deep = fieldsOf<Array<{ rel: string }>>(await env.engine.walk(WS, '', { maxFiles: 100, maxBytes: 100 * MIB, ms: 5000 }), 'files')
        expect(deep.some((file) => file.rel.endsWith('h.txt'))).toBe(false)
    })

    test('hash: digest, size, mode; a directory is invalid; no size bound', async () => {
        makeEnv()
        put('a.txt', 'hello', 0o640)
        put('d/x', 'x')
        const reply = JSON.parse(JSON.stringify(await env.engine.hash(WS, 'a.txt')))
        expect(reply).toEqual({ ok: true, hash: sha('hello'), size: 5, mode: WIN32 ? null : 0o640 })
        expect(await env.engine.hash(WS, 'd')).toEqual({ ok: false, code: 'invalid' })
        expect(await env.engine.hash(WS, 'nope.txt')).toEqual({ ok: false, code: 'not-found' })
        expect(await env.engine.hash(WS, 'a.txt/b')).toEqual({ ok: false, code: 'not-found' })
        expect(await env.engine.hash(WS, 'nodir/b')).toEqual({ ok: false, code: 'not-found' })
        const big = Buffer.alloc(6 * MIB, 7)
        put('big.bin', big)
        expect(await env.engine.hash(WS, 'big.bin')).toEqual({ ok: true, hash: sha(big), size: big.length, mode: WIN32 ? null : nodeFs.statSync(wsPath('big.bin')).mode & 0o777 })
    })

    test('readMany: frame, per-file and total bounds, request order', async () => {
        makeEnv()
        put('a.txt', 'aaaa')
        put('b.txt', 'bb')
        put('c.txt', 'cccccc')
        put('big.txt', 'xxxxxxxxxxxx')
        const reply = await env.engine.readMany(WS, ['a.txt', 'missing.txt', 'big.txt', 'b.txt', 'c.txt', 'a.txt'], { perFile: 10, total: 9 })
        expect(reply.ok).toBe(true)
        const { header, section } = decodeFrame(fieldsOf<Buffer>(reply, 'frame'))
        expect(header.v).toBe(1)
        expect(header.truncated).toBe(true)
        expect(header.files).toEqual([
            { rel: 'a.txt', size: 4, sha256: sha('aaaa'), offset: 0, len: 4 },
            { rel: 'missing.txt', code: 'not-found' },
            { rel: 'big.txt', code: 'too-large' },
            { rel: 'b.txt', size: 2, sha256: sha('bb'), offset: 4, len: 2 },
            { rel: 'c.txt', code: 'too-large' },
            { rel: 'a.txt', code: 'too-large' },
        ])
        expect(section.toString('utf8')).toBe('aaaabb')
        const roomy = decodeFrame(fieldsOf<Buffer>(await env.engine.readMany(WS, ['c.txt'], { perFile: 100, total: 100 }), 'frame'))
        expect(roomy.header.truncated).toBe(false)
        expect(decodeFrame(fieldsOf<Buffer>(await env.engine.readMany(WS, [], { perFile: 1, total: 1 }), 'frame')).header.files).toEqual([])
        const dirEntry = decodeFrame(fieldsOf<Buffer>(await env.engine.readMany(WS, ['nodir'], { perFile: 1, total: 1 }), 'frame'))
        expect(dirEntry.header.files).toEqual([{ rel: 'nodir', code: 'not-found' }])
    })
})

describe('writes', () => {
    test('create makes the levels, writes the bytes and answers flushed', async () => {
        makeEnv()
        const reply = JSON.parse(JSON.stringify(await create('d/e/new.txt', 'fresh')))
        expect(reply.ok).toBe(true)
        expect(typeof reply.flushed).toBe('boolean')
        if (!WIN32) {
            expect(reply.flushed).toBe(true)
        }
        expect(read('d/e/new.txt')).toBe('fresh')
        expect(names(wsPath('d/e'))).toEqual(['new.txt'])
        expect(await create('d/e/new.txt', 'again')).toEqual({ ok: false, code: 'changed' })
        expect(await create('d/e/new.txt/deeper', 'x')).toEqual({ ok: false, code: 'changed' })
        expect(read('d/e/new.txt')).toBe('fresh')
    })

    test.skipIf(WIN32)('create applies the exact mode bits; replace keeps the target mode; hash reports it', async () => {
        makeEnv()
        expect((await create('p.sh', '#!', { mode: 0o755 })).ok).toBe(true)
        expect(nodeFs.statSync(wsPath('p.sh')).mode & 0o777).toBe(0o755)
        expect((await create('q.txt', 'q', { mode: 0o600 })).ok).toBe(true)
        expect(nodeFs.statSync(wsPath('q.txt')).mode & 0o777).toBe(0o600)
        expect((await replace('q.txt', sha('q'), 'qq')).ok).toBe(true)
        expect(nodeFs.statSync(wsPath('q.txt')).mode & 0o777).toBe(0o600)
        expect(await env.engine.hash(WS, 'q.txt')).toMatchObject({ mode: 0o600 })
    })

    test('replace swaps the bytes; a wrong or stale hash is changed; read-only is refused', async () => {
        makeEnv()
        put('a.txt', 'one')
        expect((await replace('a.txt', sha('one'), 'two')).ok).toBe(true)
        expect(read('a.txt')).toBe('two')
        expect(await replace('a.txt', sha('one'), 'three')).toEqual({ ok: false, code: 'changed' })
        expect(read('a.txt')).toBe('two')
        expect(await replace('missing.txt', sha('x'), 'y')).toEqual({ ok: false, code: 'changed' })
        expect(await replace('nodir/f.txt', sha('x'), 'y')).toEqual({ ok: false, code: 'changed' })
        put('d/x', 'x')
        expect(await replace('d', sha('x'), 'y')).toEqual({ ok: false, code: 'invalid' })
        put('ro.txt', 'locked', 0o444)
        expect(await replace('ro.txt', sha('locked'), 'new')).toEqual({ ok: false, code: 'read-only' })
        expect(read('ro.txt')).toBe('locked')
        expect(names(env.realRoot + nodePath.sep + WS).filter((name) => name.startsWith('.rt-'))).toEqual([])
    })

    test('move creates destination levels, never replaces, checks the hash', async () => {
        makeEnv()
        put('a.txt', 'hello')
        put('b.txt', 'other')
        const move = (from: string, to: string, hash: string) => env.engine.move(WS, { from, to, expectPreHash: hash, token: token() })
        expect(await move('a.txt', 'b.txt', sha('hello'))).toEqual({ ok: false, code: 'changed' })
        expect(await move('a.txt', 'x/y/c.txt', sha('wrong'))).toEqual({ ok: false, code: 'changed' })
        expect(await move('nope.txt', 'c.txt', sha('hello'))).toEqual({ ok: false, code: 'changed' })
        const done = await move('a.txt', 'x/y/c.txt', sha('hello'))
        expect(done.ok).toBe(true)
        expect(typeof done.flushed).toBe('boolean')
        expect(exists(wsPath('a.txt'))).toBe(false)
        expect(read('x/y/c.txt')).toBe('hello')
        expect(read('b.txt')).toBe('other')
    })

    test('delete removes the file once the hash matches, not a read-only one', async () => {
        makeEnv()
        put('a.txt', 'hello')
        put('ro.txt', 'locked', 0o444)
        const del = (rel: string, hash: string) => env.engine.delete(WS, { rel, expectPreHash: hash, token: token() })
        expect(await del('a.txt', sha('wrong'))).toEqual({ ok: false, code: 'changed' })
        expect(exists(wsPath('a.txt'))).toBe(true)
        expect((await del('a.txt', sha('hello'))).ok).toBe(true)
        expect(exists(wsPath('a.txt'))).toBe(false)
        expect(await del('a.txt', sha('hello'))).toEqual({ ok: false, code: 'changed' })
        expect(await del('ro.txt', sha('locked'))).toEqual({ ok: false, code: 'read-only' })
        expect(exists(wsPath('ro.txt'))).toBe(true)
    })

    test('removeTemp: removes a temp, answers removed:false for a missing temp or directory, refuses a directory temp', async () => {
        makeEnv()
        const tmp = nextTmp()
        put(`d/${tmp}`, 'temp')
        const call = (dir: string, name: string) => env.engine.removeTemp(WS, { dir, tmp: name, token: token() })
        expect(await call('d', nextTmp())).toEqual({ ok: true, removed: false, flushed: true })
        expect(await call('nodir', tmp)).toEqual({ ok: true, removed: false, flushed: true })
        expect(await call('d/x/y', tmp)).toEqual({ ok: true, removed: false, flushed: true })
        const removed = await call('d', tmp)
        expect(removed.ok).toBe(true)
        expect(removed.removed).toBe(true)
        expect(exists(wsPath('d', tmp))).toBe(false)
        const dirTemp = nextTmp()
        nodeFs.mkdirSync(wsPath('d', dirTemp))
        expect(await call('d', dirTemp)).toEqual({ ok: false, code: 'invalid' })
        expect(await env.engine.removeTemp(OTHER_WS, { dir: '', tmp, token: token() })).toEqual({ ok: false, code: 'root-missing' })
    })

    test('operations in one workspace run in order; a second workspace is independent', async () => {
        makeEnv()
        nodeFs.mkdirSync(nodePath.join(env.realRoot, OTHER_WS))
        const first = gate()
        addRule({ op: 'rename', match: (target) => target.includes('.rt-') && target.includes(WS), before: first.hold })
        const slow = create('slow.txt', 'slow')
        await first.arrived
        const queued = create('next.txt', 'next')
        const other = env.engine.write(OTHER_WS, { rel: 'o.txt', expectPreHash: 'absent', tmp: nextTmp() }, Buffer.from('o'))
        expect((await other).ok).toBe(true)
        expect(await settledWithin(queued)).toBe(false)
        first.release()
        expect((await slow).ok).toBe(true)
        expect((await queued).ok).toBe(true)
        expect(env.log.filter((line) => line.startsWith('rename ')).map((line) => line.split(' ')[2])).toEqual(['W/slow.txt', 'V/o.txt', 'W/next.txt'])
    })

    test('ensureFolder, usage and scanRoot', async () => {
        makeEnv({ noWorkspace: true })
        expect(await env.engine.ensureFolder(WS)).toEqual({ ok: true, created: true })
        expect(await env.engine.ensureFolder(WS)).toEqual({ ok: true, created: false })
        nodeFs.writeFileSync(nodePath.join(env.realRoot, OTHER_WS), 'a file')
        expect(await env.engine.ensureFolder(OTHER_WS)).toEqual({ ok: false, code: 'link' })
        nodeFs.mkdirSync(nodePath.join(env.realRoot, 'unknown-dir'))
        nodeFs.writeFileSync(nodePath.join(env.realRoot, 'file.txt'), 'x')
        nodeFs.mkdirSync(nodePath.join(env.realRoot, `.trash-${OTHER_WS}-${'a'.repeat(16)}`))
        expect(await env.engine.scanRoot()).toEqual({ ok: true, folders: [WS], unknown: [OTHER_WS, 'file.txt', 'unknown-dir'] })
        expect(await env.engine.usage(WS)).toEqual({ ok: true, files: 0, bytes: 0 })
        expect(await env.engine.usage(THIRD_WS)).toEqual({ ok: false, code: 'root-missing' })
    })

    test('the engine never rejects: a throwing switch and an unusable root still answer', async () => {
        makeEnv()
        const engine = mod.createWorkspaceEngine({
            fs: buildFs(),
            realRoot: nodePath.join(env.realRoot, 'missing-root'),
            caps: { maxBytes: 1, maxFiles: 1 },
            isOn: () => { throw new Error('switch store failed') },
        })
        const reply = await engine.hash(WS, 'a.txt')
        expect(reply).toEqual({ ok: false, code: 'io' })
        expect(await engine.scanRoot()).toEqual({ ok: false, code: 'not-found' })
        expect(await engine.sweepAtStart()).toEqual({ ok: false, code: 'not-found' })
    })
})

// ---------------------------------------------------------------------------
// W1-T2 links, hard links, identity
// ---------------------------------------------------------------------------

describe('W1-T2 links never followed', () => {
    function plantLinks(): void {
        const sentinel = plantOutside()
        put('orig.txt', 'orig')
        nodeFs.linkSync(wsPath('orig.txt'), wsPath('hard.txt'))
        linkDir(wsPath('dlink'), env.outside)
        if (links.file) {
            nodeFs.symlinkSync(sentinel, wsPath('flink'), 'file')
        }
    }

    const readOnlyOps: Array<[string, (rel: string) => Promise<Reply>]> = [
        ['hash', (rel) => env.engine.hash(WS, rel)],
        ['replace', (rel) => replace(rel, sha('orig'), 'new')],
        ['delete', (rel) => env.engine.delete(WS, { rel, expectPreHash: sha('orig'), token: token() })],
        ['move', (rel) => env.engine.move(WS, { from: rel, to: 'moved.txt', expectPreHash: sha('orig'), token: token() })],
    ]

    test('a hard-linked file is link for every operation and in listings', async () => {
        makeEnv()
        plantLinks()
        for (const [name, run] of readOnlyOps) {
            expect(await run('hard.txt'), name).toEqual({ ok: false, code: 'link' })
            expect(await run('orig.txt'), name).toEqual({ ok: false, code: 'link' })
        }
        const entries = fieldsOf<Array<{ name: string, link?: boolean, size: number, kind: string }>>(await env.engine.list(WS, '', 50), 'entries')
        expect(entries.find((entry) => entry.name === 'hard.txt')).toEqual({ name: 'hard.txt', kind: 'file', size: 0, link: true })
        const frame = decodeFrame(fieldsOf<Buffer>(await env.engine.readMany(WS, ['hard.txt'], { perFile: 100, total: 100 }), 'frame'))
        expect(frame.header.files).toEqual([{ rel: 'hard.txt', code: 'link' }])
        const walked = fieldsOf<Array<{ rel: string }>>(await env.engine.walk(WS, '', { maxFiles: 50, maxBytes: 1000, ms: 5000 }), 'files')
        expect(walked.map((file) => file.rel)).not.toContain('hard.txt')
        expect(read('orig.txt')).toBe('orig')
        expect(exists(wsPath('moved.txt'))).toBe(false)
    })

    dirLinkTest('a directory link or junction is link for every operation, listed as link, skipped by walk, never written through', async () => {
        makeEnv()
        plantLinks()
        for (const [name, run] of readOnlyOps) {
            expect(await run('dlink/secret.txt'), name).toEqual({ ok: false, code: 'link' })
        }
        expect(await create('dlink/new.txt', 'x')).toEqual({ ok: false, code: 'link' })
        expect(await create('dlink/sub/new.txt', 'x')).toEqual({ ok: false, code: 'link' })
        expect(await env.engine.list(WS, 'dlink', 10)).toEqual({ ok: false, code: 'link' })
        expect(await env.engine.walk(WS, 'dlink', { maxFiles: 10, maxBytes: 100, ms: 100 })).toEqual({ ok: false, code: 'link' })
        expect(await env.engine.removeTemp(WS, { dir: 'dlink', tmp: nextTmp(), token: token() })).toEqual({ ok: false, code: 'link' })
        expect(await env.engine.move(WS, { from: 'orig.txt', to: 'dlink/m.txt', expectPreHash: sha('orig'), token: token() })).toMatchObject({ ok: false })
        const entries = fieldsOf<Array<{ name: string, link?: boolean, kind: string, size: number }>>(await env.engine.list(WS, '', 50), 'entries')
        expect(entries.find((entry) => entry.name === 'dlink')).toEqual({ name: 'dlink', kind: 'file', size: 0, link: true })
        const walked = fieldsOf<Array<{ rel: string }>>(await env.engine.walk(WS, '', { maxFiles: 50, maxBytes: 1000, ms: 5000 }), 'files')
        expect(walked.map((file) => file.rel).filter((rel) => rel.includes('secret'))).toEqual([])
        expect(outsideTree()).toEqual(['secret.txt:outside'])
    })

    fileLinkTest('a file symlink is link for every operation, listed as link, skipped by walk', async () => {
        makeEnv()
        plantLinks()
        for (const [name, run] of readOnlyOps) {
            expect(await run('flink'), name).toEqual({ ok: false, code: 'link' })
        }
        const entries = fieldsOf<Array<{ name: string, link?: boolean, kind: string, size: number }>>(await env.engine.list(WS, '', 50), 'entries')
        expect(entries.find((entry) => entry.name === 'flink')).toEqual({ name: 'flink', kind: 'file', size: 0, link: true })
        const frame = decodeFrame(fieldsOf<Buffer>(await env.engine.readMany(WS, ['flink'], { perFile: 100, total: 100 }), 'frame'))
        expect(frame.header.files).toEqual([{ rel: 'flink', code: 'link' }])
        const walked = fieldsOf<Array<{ rel: string }>>(await env.engine.walk(WS, '', { maxFiles: 50, maxBytes: 1000, ms: 5000 }), 'files')
        expect(walked.map((file) => file.rel)).not.toContain('flink')
        expect(await env.engine.removeTemp(WS, { dir: '', tmp: 'flink', token: token() })).toEqual(invalid)
        expect(outsideTree()).toEqual(['secret.txt:outside'])
    })

    fileLinkTest('a temp-named symlink is link for removeTemp and stays', async () => {
        makeEnv()
        const sentinel = plantOutside()
        const tmp = nextTmp()
        nodeFs.symlinkSync(sentinel, wsPath(tmp), 'file')
        expect(await env.engine.removeTemp(WS, { dir: '', tmp, token: token() })).toEqual({ ok: false, code: 'link' })
        expect(nodeFs.lstatSync(wsPath(tmp)).isSymbolicLink()).toBe(true)
        expect(outsideTree()).toEqual(['secret.txt:outside'])
    })

    test('a non-file non-directory is link everywhere (injected FIFO), skipped by list and walk', async () => {
        makeEnv()
        put('fifo', 'x')
        put('plain.txt', 'p')
        addRule({
            op: 'lstat',
            match: (target) => target === wsPath('fifo'),
            map: (value) => Object.create(value as object, {
                isFile: { value: () => false },
                isDirectory: { value: () => false },
                isSymbolicLink: { value: () => false },
            }),
        })
        expect(await env.engine.hash(WS, 'fifo')).toEqual({ ok: false, code: 'link' })
        expect(await replace('fifo', sha('x'), 'y')).toEqual({ ok: false, code: 'link' })
        expect(await env.engine.delete(WS, { rel: 'fifo', expectPreHash: sha('x'), token: token() })).toEqual({ ok: false, code: 'link' })
        expect(await env.engine.move(WS, { from: 'fifo', to: 'z', expectPreHash: sha('x'), token: token() })).toEqual({ ok: false, code: 'link' })
        expect(await env.engine.removeTemp(WS, { dir: '', tmp: 'fifo', token: token() })).toEqual(invalid)
        const entries = fieldsOf<Array<{ name: string }>>(await env.engine.list(WS, '', 10), 'entries')
        expect(entries.map((entry) => entry.name)).toEqual(['plain.txt'])
        const walked = fieldsOf<Array<{ rel: string }>>(await env.engine.walk(WS, '', { maxFiles: 10, maxBytes: 100, ms: 5000 }), 'files')
        expect(walked.map((file) => file.rel)).toEqual(['plain.txt'])
        const temp = nextTmp()
        put(temp, 'x')
        addRule({
            op: 'lstat',
            match: (target) => target === wsPath(temp),
            map: (value) => Object.create(value as object, {
                isFile: { value: () => false },
                isDirectory: { value: () => false },
                isSymbolicLink: { value: () => false },
            }),
        })
        expect(await env.engine.removeTemp(WS, { dir: '', tmp: temp, token: token() })).toEqual({ ok: false, code: 'link' })
    })

    test('a directory whose lstat reports nlink 2 is still walked and listed as a directory', async () => {
        makeEnv()
        put('sub/deep.txt', 'd')
        addRule({
            op: 'lstat',
            match: (target) => target === wsPath('sub'),
            map: (value) => Object.create(value as object, { nlink: { value: 2n } }),
        })
        const walked = fieldsOf<Array<{ rel: string }>>(await env.engine.walk(WS, '', { maxFiles: 10, maxBytes: 100, ms: 5000 }), 'files')
        expect(walked.map((file) => file.rel)).toEqual(['sub/deep.txt'])
        const entries = fieldsOf<Array<{ name: string, kind: string, link?: boolean }>>(await env.engine.list(WS, '', 10), 'entries')
        expect(entries).toEqual([{ name: 'sub', kind: 'dir', size: 0 }])
        expect(await env.engine.hash(WS, 'sub/deep.txt')).toMatchObject({ ok: true })
    })

    dirLinkTest('a directory swapped for a link to an outside twin between the walk and the real-path check is link', async () => {
        makeEnv()
        nodeFs.mkdirSync(nodePath.join(env.outside, 'twin'))
        nodeFs.writeFileSync(nodePath.join(env.outside, 'twin', 't.txt'), 'twin')
        put('mid/t.txt', 'real')
        addRule({
            op: 'realpath',
            match: (target) => target === wsPath('mid', 't.txt'),
            nth: 1,
            before: () => swapForLink(wsPath('mid'), nodePath.join(env.outside, 'twin')),
        })
        expect(await env.engine.hash(WS, 'mid/t.txt')).toEqual({ ok: false, code: 'link' })
        expect(outsideTree()).toEqual(['twin/t.txt:twin', 'twin:d'])
    })

    test('a file renamed over the target between the walk and the open is changed', async () => {
        makeEnv()
        put('t.txt', 'first')
        put('other.txt', 'second')
        addRule({
            op: 'open',
            match: (target) => target === wsPath('t.txt'),
            nth: 1,
            before: () => nodeFs.renameSync(wsPath('other.txt'), wsPath('t.txt')),
        })
        expect(await env.engine.hash(WS, 't.txt')).toEqual({ ok: false, code: 'changed' })
    })

    test('a device mismatch between the walk and the open is changed', async () => {
        makeEnv()
        put('t.txt', 'first')
        addRule({
            op: 'lstat',
            match: (target) => target === wsPath('t.txt'),
            map: (value) => Object.create(value as object, { dev: { value: (value as nodeFs.BigIntStats).dev + 1n } }),
        })
        expect(await env.engine.hash(WS, 't.txt')).toEqual({ ok: false, code: 'changed' })
    })

    test('identity compares ino as bigint: ids that differ only above 2^53 are changed', async () => {
        makeEnv()
        put('t.txt', 'first')
        const wide = 2n ** 60n
        addRule({
            op: 'lstat',
            match: (target) => target === wsPath('t.txt'),
            map: (value) => Object.create(value as object, { ino: { value: wide } }),
        })
        addRule({
            op: 'fh.stat',
            match: (target) => target === wsPath('t.txt'),
            map: (value) => Object.create(value as object, { ino: { value: wide + 1n } }),
        })
        expect(await env.engine.hash(WS, 't.txt')).toEqual({ ok: false, code: 'changed' })
        env.rules.length = 0
        addRule({
            op: 'lstat',
            match: (target) => target === wsPath('t.txt'),
            map: (value) => Object.create(value as object, { ino: { value: wide } }),
        })
        addRule({
            op: 'fh.stat',
            match: (target) => target === wsPath('t.txt'),
            map: (value) => Object.create(value as object, { ino: { value: wide } }),
        })
        expect(await env.engine.hash(WS, 't.txt')).toMatchObject({ ok: true })
    })

    dirLinkTest('removeWorkspace with a link inside removes the link, never its target', async () => {
        makeEnv()
        plantOutside()
        put('a.txt', 'a')
        put('sub/b.txt', 'b')
        linkDir(wsPath('sub', 'dlink'), env.outside)
        const reply = await env.engine.removeWorkspace(WS)
        expect(reply.ok).toBe(true)
        await (reply.cleanup as Promise<void>)
        expect(exists(nodePath.join(env.realRoot, WS))).toBe(false)
        expect(names(env.realRoot)).toEqual([])
        expect(outsideTree()).toEqual(['secret.txt:outside'])
    })

    dirLinkTest('removeWorkspace with a link at the workspace folder removes the link only', async () => {
        makeEnv({ noWorkspace: true })
        plantOutside()
        linkDir(nodePath.join(env.realRoot, WS), env.outside)
        const reply = await env.engine.removeWorkspace(WS)
        expect(reply.folder).toBe('removed')
        await (reply.cleanup as Promise<void>)
        expect(names(env.realRoot)).toEqual([])
        expect(outsideTree()).toEqual(['secret.txt:outside'])
        expect(await env.engine.check(WS)).toEqual({ ok: false, code: 'root-missing' })
    })

    dirLinkTest('a link at the workspace folder is link for every operation', async () => {
        makeEnv({ noWorkspace: true })
        plantOutside()
        linkDir(nodePath.join(env.realRoot, WS), env.outside)
        expect(await env.engine.hash(WS, 'secret.txt')).toEqual({ ok: false, code: 'link' })
        expect(await create('x.txt', 'x')).toEqual({ ok: false, code: 'link' })
        expect(await env.engine.list(WS, '', 5)).toEqual({ ok: false, code: 'link' })
        expect(outsideTree()).toEqual(['secret.txt:outside'])
    })
})

// ---------------------------------------------------------------------------
// W1-T3 exact spelling
// ---------------------------------------------------------------------------

describe('W1-T3 exact spelling', () => {
    test.skipIf(!WIN32)('win32: a case variant of an existing name is not-exact', async () => {
        makeEnv()
        put('A.txt', 'x')
        expect(await env.engine.hash(WS, 'a.txt')).toEqual({ ok: false, code: 'not-exact' })
        expect(await replace('a.txt', sha('x'), 'y')).toEqual({ ok: false, code: 'not-exact' })
        expect(read('A.txt')).toBe('x')
        expect(await env.engine.hash(WS, 'A.txt')).toMatchObject({ ok: true })
    })

    test.skipIf(WIN32 || process.platform === 'darwin')('linux: names differing only in case are separate files', async () => {
        makeEnv()
        put('A.txt', 'upper')
        put('a.txt', 'lower')
        expect(await env.engine.hash(WS, 'A.txt')).toMatchObject({ hash: sha('upper') })
        expect(await env.engine.hash(WS, 'a.txt')).toMatchObject({ hash: sha('lower') })
    })

    test('a real path spelled with another case, another normalization form or another name', async () => {
        makeEnv()
        put('a.txt', 'x')
        put('é.txt', 'x')
        const answer = (rel: string, spell: (real: string) => string) => {
            env.rules.length = 0
            addRule({
                op: 'realpath',
                match: (target) => target === wsPath(rel),
                map: (value) => spell(value as string),
            })
            return env.engine.hash(WS, rel)
        }
        expect(await answer('a.txt', (real) => real.replace(/a\.txt$/, 'A.txt'))).toEqual({ ok: false, code: 'not-exact' })
        expect(await answer('é.txt', (real) => real.replace(/é\.txt$/, 'é.txt'))).toEqual({ ok: false, code: 'not-exact' })
        expect(await answer('a.txt', (real) => real.replace(/a\.txt$/, 'b.txt'))).toEqual({ ok: false, code: 'link' })
        expect(await answer('a.txt', (real) => nodePath.join(env.outside, 'a.txt'))).toEqual({ ok: false, code: 'link' })
        expect(await answer('a.txt', (real) => real)).toMatchObject({ ok: true })
        expect(await answer('a.txt', (real) => real.replace(/a\.txt$/, 'A.txt'))).toEqual({ ok: false, code: 'not-exact' })
    })

    const notExact: Reply = { ok: false, code: 'not-exact' }
    const caps = { maxFiles: 99, maxBytes: 9999, ms: 5000 }
    const budget = { perFile: 99, total: 9999 }
    const codesOf = async (rels: string[]): Promise<Array<string | undefined>> =>
        decodeFrame(fieldsOf<Buffer>(await env.engine.readMany(WS, rels, budget), 'frame')).header.files.map((file) => file.code)

    test('(RR) S1 Linux, a disk that ignores case: no call opens, changes or removes a file by another spelling', async () => {
        makeEnv({ disk: 'folds' })
        put('README.md', 'x')
        expect(await env.engine.hash(WS, 'readme.md')).toEqual(notExact)
        expect(await codesOf(['readme.md', 'README.md'])).toEqual(['not-exact', undefined])
        expect(await replace('readme.md', sha('x'), 'y')).toEqual(notExact)
        expect(await env.engine.move(WS, { from: 'readme.md', to: 'new.md', expectPreHash: sha('x'), token: token() })).toEqual(notExact)
        expect(await env.engine.delete(WS, { rel: 'readme.md', expectPreHash: sha('x'), token: token() })).toEqual(notExact)
        expect(names(wsPath())).toEqual(['README.md'])
        expect(read('README.md')).toBe('x')
        expect((await replace('README.md', sha('x'), 'y')).ok).toBe(true)
        expect((await env.engine.delete(WS, { rel: 'README.md', expectPreHash: sha('y'), token: token() })).ok).toBe(true)
    })

    test('(RR) S2 Linux, a disk that ignores case: a folder of the path in another spelling is not-exact for every call', async () => {
        makeEnv({ disk: 'folds' })
        put('Docs/sub/a.md', 'x')
        put('b.md', 'b')
        for (const dir of ['docs/sub', 'Docs/Sub']) {
            expect(await env.engine.hash(WS, `${dir}/a.md`), dir).toEqual(notExact)
            expect(await codesOf([`${dir}/a.md`]), dir).toEqual(['not-exact'])
            expect(await env.engine.list(WS, dir, 9), dir).toEqual(notExact)
            expect(await env.engine.walk(WS, dir, caps), dir).toEqual(notExact)
            expect(await create(`${dir}/new.md`, 'n'), dir).toEqual(notExact)
            expect(await create(`${dir}/deep/new.md`, 'n'), dir).toEqual(notExact)
            expect(await env.engine.move(WS, { from: 'b.md', to: `${dir}/b.md`, expectPreHash: sha('b'), token: token() }), dir).toEqual(notExact)
            expect(await env.engine.delete(WS, { rel: `${dir}/a.md`, expectPreHash: sha('x'), token: token() }), dir).toEqual(notExact)
            const tmp = nextTmp()
            put(`Docs/sub/${tmp}`, 'half')
            expect(await env.engine.removeTemp(WS, { dir, tmp, token: token() }), dir).toEqual(notExact)
            expect((await env.engine.removeTemp(WS, { dir: 'Docs/sub', tmp, token: token() })).removed, dir).toBe(true)
        }
        expect(names(wsPath('Docs', 'sub'))).toEqual(['a.md'])
        expect(await env.engine.walk(WS, 'Docs/sub', caps)).toMatchObject({ ok: true, files: [{ rel: 'Docs/sub/a.md' }] })
    })

    test('(CG) S3 Linux, a disk that ignores case: a create or a move beside another spelling changes nothing', async () => {
        makeEnv({ disk: 'folds' })
        put('README.md', 'x')
        put('b.md', 'b')
        expect(await create('readme.md', 'new')).toEqual({ ok: false, code: 'changed' })
        for (const from of ['README.md', 'b.md']) {
            expect(await env.engine.move(WS, { from, to: 'readme.md', expectPreHash: sha(read(from)), token: token() })).toEqual({ ok: false, code: 'changed' })
        }
        expect(names(wsPath())).toEqual(['README.md', 'b.md'])
        expect(read('README.md')).toBe('x')
    })

    test('(RR) S4 Linux, a disk that ignores case: names without an ASCII letter are checked too, and exact ones open', async () => {
        makeEnv({ disk: 'folds' })
        put('ДОМ/1', 'x')
        put('소설/2024/제1장', 'y')
        expect(await env.engine.hash(WS, 'дом/1')).toEqual(notExact)
        expect(await env.engine.hash(WS, 'ДОМ/1')).toMatchObject({ hash: sha('x') })
        expect(await env.engine.hash(WS, '소설/2024/제1장')).toMatchObject({ hash: sha('y') })
    })

    test('(CG) S5 Linux, a disk that also ignores composition: a decomposed name still opens by its composed form', async () => {
        makeEnv({ disk: 'folds' })
        put('Café.txt'.normalize('NFD'), 'x')
        put('소설.txt'.normalize('NFD'), 'y')
        expect(await codesOf(['Café.txt', '소설.txt'])).toEqual([undefined, undefined])
        expect(await env.engine.hash(WS, 'Café.txt')).toMatchObject({ hash: sha('x') })
    })

    test('(CG) S6 Linux, a disk that respects case: an exact name costs one more lstat per level and no listing', async () => {
        makeEnv({ disk: 'respects' })
        put('docs/a.md', 'x')
        expect(await env.engine.hash(WS, 'docs/a.md')).toMatchObject({ ok: true })
        expect(await env.engine.hash(WS, 'Docs/a.md')).toEqual({ ok: false, code: 'not-found' })
        expect(env.log.filter((line) => line.startsWith('readdir '))).toEqual([])
        expect(env.log.filter((line) => line.startsWith('lstat ')).length).toBeLessThanOrEqual(5 + 2)
    })

    test('S7 Linux, a disk that ignores case: one read of many files lists each folder once, and later calls list anew', async () => {
        makeEnv({ disk: 'folds' })
        const rels = Array.from({ length: 20 }, (_, i) => `docs/f${i}.md`)
        rels.forEach((rel) => put(rel, 'x'))
        expect(await codesOf(rels)).toEqual(rels.map(() => undefined))
        expect(env.log.filter((line) => line.startsWith('readdir '))).toEqual(['readdir W', 'readdir W/docs'])
        expect((await create('new/a.md', 'a')).ok).toBe(true)
        expect((await create('more/a.md', 'a')).ok).toBe(true)
        expect(await codesOf(['new/a.md', 'more/a.md'])).toEqual([undefined, undefined])
    })
})

// ---------------------------------------------------------------------------
// W1-T4 durability order
// ---------------------------------------------------------------------------

describe('W1-T4 create and replace order', () => {
    const upToRename = (): string[] => env.log.slice(0, env.log.findIndex((line) => line.startsWith('rename ')) + 1)

    test('create order: levels proved, cap checked before mkdir, temp proved, target absent again, rename last', async () => {
        makeEnv({ disk: 'respects' })
        await env.engine.usage(WS)
        env.log.length = 0
        const reply = await create('d/x.txt', 'bytes')
        expect(reply.ok).toBe(true)
        expect(upToRename()).toEqual([
            'lstat W',
            'lstat W/d',
            'realpath W',
            'mkdir W/d',
            'lstat W/d',
            'realpath W/d',
            'lstat W/D',
            'lstat W/d/TMP',
            'open W/d/TMP',
            'realpath W/d/TMP',
            'fh.write W/d/TMP',
            'fh.sync W/d/TMP',
            'fh.close W/d/TMP',
            'lstat W/d/x.txt',
            'rename W/d/TMP W/d/x.txt',
        ])
        const afterRename = env.log.slice(upToRename().length)
        expect(afterRename.every((line) => /^(open|fh\.sync|fh\.close) (W|W\/d)$/.test(line))).toBe(true)
        expect(afterRename.filter((line) => line.startsWith('open ')).sort()).toEqual(['open W', 'open W/d'])
    })

    test('create into an existing directory: the target is looked at before the cap and before any temp', async () => {
        makeEnv({ disk: 'respects' })
        put('d/keep.txt', 'k')
        await env.engine.usage(WS)
        env.log.length = 0
        expect((await create('d/x.txt', 'bytes')).ok).toBe(true)
        expect(upToRename().slice(0, 8)).toEqual(['lstat W', 'lstat W/d', 'realpath W/d', 'lstat W/D', 'lstat W/d/x.txt', 'realpath W/d', 'lstat W/D', 'lstat W/d/TMP'])
        env.log.length = 0
        expect(await create('d/x.txt', 'again')).toEqual({ ok: false, code: 'changed' })
        expect(env.log.some((line) => line.startsWith('open ') && line.includes('TMP'))).toBe(false)
        expect(env.log.some((line) => line.startsWith('rename '))).toBe(false)
        expect(read('d/x.txt')).toBe('bytes')
    })

    test('the reply of a create and of a replace waits for the rename', async () => {
        makeEnv()
        put('r.txt', 'old')
        for (const run of [() => create('c.txt', 'new'), () => replace('r.txt', sha('old'), 'newer')]) {
            const held = gate()
            const rule = addRule({ op: 'rename', before: held.hold })
            const pending = run()
            await held.arrived
            expect(await settledWithin(pending)).toBe(false)
            held.release()
            expect((await pending).ok).toBe(true)
            env.rules.splice(env.rules.indexOf(rule), 1)
        }
        expect(read('c.txt')).toBe('new')
        expect(read('r.txt')).toBe('newer')
    })

    test('a target planted after the temp is closed and before the rename is changed; planted bytes stay, temp gone', async () => {
        makeEnv()
        addRule({
            op: 'lstat',
            match: (target) => target === wsPath('x.txt'),
            nth: 2,
            before: () => nodeFs.writeFileSync(wsPath('x.txt'), 'planted'),
        })
        expect(await create('x.txt', 'mine')).toEqual({ ok: false, code: 'changed' })
        expect(read('x.txt')).toBe('planted')
        expect(names(wsPath())).toEqual(['x.txt'])
    })

    test('replace with a wrong hash leaves the bytes and no temp; a swap after staging is changed', async () => {
        makeEnv()
        put('r.txt', 'old')
        expect(await replace('r.txt', sha('not old'), 'new')).toEqual({ ok: false, code: 'changed' })
        expect(read('r.txt')).toBe('old')
        expect(names(wsPath())).toEqual(['r.txt'])
        addRule({
            op: 'fh.close',
            match: (target) => target.includes('.rt-'),
            after: () => nodeFs.writeFileSync(wsPath('r.txt'), 'edited by someone'),
        })
        expect(await replace('r.txt', sha('old'), 'new')).toEqual({ ok: false, code: 'changed' })
        expect(read('r.txt')).toBe('edited by someone')
        expect(names(wsPath())).toEqual(['r.txt'])
    })

    test('a failing rename leaves the old bytes and no temp, for create and for replace', async () => {
        makeEnv()
        put('r.txt', 'old')
        addRule({ op: 'rename', fault: 'EIO' })
        expect(await replace('r.txt', sha('old'), 'new')).toEqual({ ok: false, code: 'io' })
        expect(await create('c.txt', 'new')).toEqual({ ok: false, code: 'io' })
        expect(read('r.txt')).toBe('old')
        expect(names(wsPath())).toEqual(['r.txt'])
    })

    test('a temp-shaped file left by a crash does not change the target hash and is hidden; the sweep removes it', async () => {
        makeEnv()
        put('t.txt', 'target')
        const leftover = put(nextTmp(), 'half written')
        expect(await env.engine.hash(WS, 't.txt')).toMatchObject({ hash: sha('target') })
        expect(fieldsOf<Array<{ name: string }>>(await env.engine.list(WS, '', 10), 'entries').map((entry) => entry.name)).toEqual(['t.txt'])
        expect(await env.engine.sweepAtStart()).toEqual({ ok: true, trash: 0, temps: 1 })
        expect(exists(leftover)).toBe(false)
        expect(read('t.txt')).toBe('target')
    })

    test('a temp name that already exists is io and the existing entry stays; no temp is opened', async () => {
        makeEnv()
        const tmp = nextTmp()
        put(tmp, 'someone else')
        expect(await env.engine.write(WS, { rel: 'x.txt', expectPreHash: 'absent', tmp }, Buffer.from('x'))).toEqual({ ok: false, code: 'io' })
        expect(read(tmp)).toBe('someone else')
        expect(env.log.some((line) => line.startsWith('open ') && line.includes('TMP'))).toBe(false)
    })

    test('a temp whose real path is elsewhere is changed, nothing is renamed and no target appears', async () => {
        makeEnv()
        addRule({
            op: 'realpath',
            match: (target) => nodePath.basename(target).startsWith('.rt-'),
            map: () => nodePath.join(env.outside, 'elsewhere.tmp'),
        })
        expect(await create('x.txt', 'x')).toEqual({ ok: false, code: 'changed' })
        expect(env.log.some((line) => line.startsWith('rename '))).toBe(false)
        expect(exists(wsPath('x.txt'))).toBe(false)
        expect(names(wsPath()).filter((name) => name.startsWith('.rt-')).length).toBe(1)
    })

    dirLinkTest('a parent swapped for an outside link before the temp is opened writes no target outside', async () => {
        makeEnv()
        put('d/keep.txt', 'k')
        addRule({
            op: 'open',
            match: (target) => nodePath.basename(target).startsWith('.rt-'),
            before: () => swapForLink(wsPath('d'), env.outside),
        })
        const reply = await create('d/x.txt', 'payload')
        expect(reply).toEqual({ ok: false, code: 'changed' })
        expect(outsideTree().filter((entry) => !/^\.rt-[0-9a-f]{16}\.tmp:$/.test(entry))).toEqual([])
    })
})

// ---------------------------------------------------------------------------
// W1-T5 caps
// ---------------------------------------------------------------------------

describe('W1-T5 caps', () => {
    test('files cap, bytes cap, shrinking and deleting stay allowed', async () => {
        makeEnv({ caps: { maxFiles: 3, maxBytes: 100 } })
        expect((await create('a.txt', 'a'.repeat(10))).ok).toBe(true)
        expect((await create('b.txt', 'b'.repeat(10))).ok).toBe(true)
        expect((await create('c.txt', 'c'.repeat(10))).ok).toBe(true)
        expect(await create('d.txt', 'd')).toEqual({ ok: false, code: 'workspace-full' })
        expect(exists(wsPath('d.txt'))).toBe(false)
        expect(await replace('a.txt', sha('a'.repeat(10)), 'a'.repeat(95))).toEqual({ ok: false, code: 'workspace-full' })
        expect(read('a.txt')).toBe('a'.repeat(10))
        expect((await replace('a.txt', sha('a'.repeat(10)), 'a'.repeat(50))).ok).toBe(true)
        expect((await replace('a.txt', sha('a'.repeat(50)), 'a')).ok).toBe(true)
        expect(await env.engine.usage(WS)).toEqual({ ok: true, files: 3, bytes: 21 })
        expect((await env.engine.delete(WS, { rel: 'a.txt', expectPreHash: sha('a'), token: token() })).ok).toBe(true)
        expect(await env.engine.usage(WS)).toEqual({ ok: true, files: 2, bytes: 20 })
        expect((await create('e.txt', 'e'.repeat(80))).ok).toBe(true)
        expect(await create('f.txt', 'f'.repeat(1))).toEqual({ ok: false, code: 'workspace-full' })
    })

    test('host-added files over the cap: delete and shrink still pass', async () => {
        makeEnv({ caps: { maxFiles: 3, maxBytes: 100 } })
        for (const name of ['a', 'b', 'c', 'd', 'e']) {
            put(`${name}.txt`, 'x'.repeat(30))
        }
        expect(await create('f.txt', 'f')).toEqual({ ok: false, code: 'workspace-full' })
        expect((await replace('a.txt', sha('x'.repeat(30)), 'x')).ok).toBe(true)
        expect((await env.engine.delete(WS, { rel: 'b.txt', expectPreHash: sha('x'.repeat(30)), token: token() })).ok).toBe(true)
    })

    test('a tally at the cap re-counts once, so host deletions free room', async () => {
        makeEnv({ caps: { maxFiles: 3, maxBytes: 1000 } })
        for (const name of ['a', 'b', 'c']) {
            expect((await create(`${name}.txt`, name)).ok).toBe(true)
        }
        expect(await create('d.txt', 'd')).toEqual({ ok: false, code: 'workspace-full' })
        nodeFs.rmSync(wsPath('a.txt'))
        nodeFs.rmSync(wsPath('b.txt'))
        expect((await create('d.txt', 'd')).ok).toBe(true)
        expect(await env.engine.usage(WS)).toEqual({ ok: true, files: 2, bytes: 2 })
    })

    test('twenty concurrent creates at one below the cap: exactly one succeeds', async () => {
        makeEnv({ caps: { maxFiles: 3, maxBytes: 1000 } })
        put('a.txt', 'a')
        put('b.txt', 'b')
        const replies = await Promise.all(Array.from({ length: 20 }, (_unused, index) => create(`n${index}.txt`, 'n')))
        expect(replies.filter((reply) => reply.ok).length).toBe(1)
        expect(replies.filter((reply) => reply.code === 'workspace-full').length).toBe(19)
        expect(names(wsPath()).length).toBe(3)
    })

    test('usage counts host files and not temps; the count includes .git and links are not followed', async () => {
        makeEnv({ caps: { maxFiles: 3, maxBytes: 1000 } })
        put('a.txt', 'aa')
        put('.git/config', 'ggg')
        put(nextTmp(), 'temp')
        put('d/e/f.txt', 'f')
        expect(await env.engine.usage(WS)).toEqual({ ok: true, files: 3, bytes: 6 })
        expect(await create('z.txt', 'z')).toEqual({ ok: false, code: 'workspace-full' })
    })

    test('creates under .git reach the cap', async () => {
        makeEnv({ caps: { maxFiles: 2, maxBytes: 1000 } })
        expect((await create('.git/a', 'a')).ok).toBe(true)
        expect((await create('.git/b', 'b')).ok).toBe(true)
        expect(await create('c.txt', 'c')).toEqual({ ok: false, code: 'workspace-full' })
    })

    test('creates under a temp-shaped directory count toward the files and bytes caps', async () => {
        makeEnv({ caps: { maxFiles: 2, maxBytes: 1000 } })
        expect((await create('.rt-x.tmp/a.txt', 'a')).ok).toBe(true)
        expect((await create('.rt-x.tmp/b.txt', 'b')).ok).toBe(true)
        expect(await create('.rt-x.tmp/c.txt', 'c')).toEqual({ ok: false, code: 'workspace-full' })
        expect(await create('d.txt', 'd')).toEqual({ ok: false, code: 'workspace-full' })
        expect(await env.engine.usage(WS)).toEqual({ ok: true, files: 2, bytes: 2 })
        expect(names(wsPath('.rt-x.tmp'))).toEqual(['a.txt', 'b.txt'])
        makeEnv({ caps: { maxFiles: 100, maxBytes: 50 } })
        expect((await create('.rt-x.tmp/a.txt', 'a'.repeat(40))).ok).toBe(true)
        expect(await create('.rt-x.tmp/b.txt', 'b'.repeat(40))).toEqual({ ok: false, code: 'workspace-full' })
        expect(names(wsPath('.rt-x.tmp'))).toEqual(['a.txt'])
    })

    test('the tally never goes negative: deleting host-added files drops it and the next check recounts', async () => {
        makeEnv({ caps: { maxFiles: 2, maxBytes: 1000 } })
        expect((await create('seed.txt', 's')).ok).toBe(true)
        put('h1.txt', 'h')
        put('h2.txt', 'h')
        for (const rel of ['h1.txt', 'h2.txt']) {
            expect((await env.engine.delete(WS, { rel, expectPreHash: sha('h'), token: token() })).ok).toBe(true)
        }
        expect(await env.engine.usage(WS)).toEqual({ ok: true, files: 1, bytes: 1 })
        expect((await create('a.txt', 'a')).ok).toBe(true)
        expect(await create('b.txt', 'b')).toEqual({ ok: false, code: 'workspace-full' })
        expect(names(wsPath())).toEqual(['a.txt', 'seed.txt'])
    })

    test('usage follows removeWorkspace, ensureFolder and host-added files', async () => {
        makeEnv()
        expect((await create('a.txt', 'aa')).ok).toBe(true)
        expect(await env.engine.usage(WS)).toEqual({ ok: true, files: 1, bytes: 2 })
        const removed = await env.engine.removeWorkspace(WS)
        await (removed.cleanup as Promise<void>)
        expect(await env.engine.ensureFolder(WS)).toEqual({ ok: true, created: true })
        put('host.txt', 'hhh')
        expect(await env.engine.usage(WS)).toEqual({ ok: true, files: 1, bytes: 3 })
    })

    test('a log sink that throws never makes an operation reject', async () => {
        const tallies = new Map<string, Tally>()
        let armed = false
        const original = tallies.get.bind(tallies)
        tallies.get = (key: string): Tally | undefined => {
            if (armed) {
                throw new Error('tally store failed')
            }
            return original(key)
        }
        makeEnv({ tallies, throwingLog: true })
        await env.engine.usage(WS)
        addRule({ op: 'rename', after: () => { armed = true } })
        expect(await create('a.txt', 'abc')).toMatchObject({ ok: true, flushed: false })
        armed = false
        env.rules.length = 0
        addRule({ op: 'rmdir', fault: 'EIO' })
        const removed = await env.engine.removeWorkspace(WS)
        expect(removed.ok).toBe(true)
        await (removed.cleanup as Promise<void>)
        env.rules.length = 0
        addRule({ op: 'open', match: (target) => target === wsPath('zz.txt'), fault: 'EMFILE' })
        expect(await env.engine.hash(WS, 'zz.txt')).toEqual({ ok: false, code: 'root-missing' })
    })

    test('names containing U+FFFD count their real bytes, created or moved', async () => {
        makeEnv({ caps: { maxFiles: 100, maxBytes: 50 } })
        expect((await create('g\uFFFD0.txt', 'a'.repeat(40))).ok).toBe(true)
        expect(await create('g\uFFFD1.txt', 'b'.repeat(40))).toEqual({ ok: false, code: 'workspace-full' })
        expect(await env.engine.usage(WS)).toEqual({ ok: true, files: 1, bytes: 40 })
        makeEnv({ caps: { maxFiles: 100, maxBytes: 50 } })
        expect((await create('a.txt', 'a'.repeat(40))).ok).toBe(true)
        expect((await env.engine.move(WS, { from: 'a.txt', to: 'big\uFFFD.txt', expectPreHash: sha('a'.repeat(40)), token: token() })).ok).toBe(true)
        expect(await create('b.txt', 'b'.repeat(40))).toEqual({ ok: false, code: 'workspace-full' })
    })

    test('a model-made name holding U+FFFD lists as a normal file, walks, and an unresolvable one stays unaddressable', async () => {
        makeEnv()
        put('g\uFFFD0.txt', 'abc')
        put('d\uFFFD/in.txt', 'i')
        const entries = fieldsOf<Array<{ name: string, kind: string, size: number, unaddressable?: boolean }>>(await env.engine.list(WS, '', 10), 'entries')
        expect(entries).toEqual([
            { name: 'd\uFFFD', kind: 'dir', size: 0 },
            { name: 'g\uFFFD0.txt', kind: 'file', size: 3 },
        ])
        const walked = fieldsOf<Array<{ rel: string }>>(await env.engine.walk(WS, '', { maxFiles: 10, maxBytes: 100, ms: 5000 }), 'files')
        expect(walked.map((file) => file.rel)).toEqual(['d\uFFFD/in.txt', 'g\uFFFD0.txt'])
        addRule({ op: 'lstat', match: (target) => target.endsWith('g\uFFFD0.txt'), fault: 'ENOENT' })
        const hidden = fieldsOf<Array<{ name: string, unaddressable?: boolean }>>(await env.engine.list(WS, '', 10), 'entries')
        expect(hidden.find((entry) => entry.name === 'g\uFFFD0.txt')).toMatchObject({ unaddressable: true, size: 0 })
        const rest = fieldsOf<Array<{ rel: string }>>(await env.engine.walk(WS, '', { maxFiles: 10, maxBytes: 100, ms: 5000 }), 'files')
        expect(rest.map((file) => file.rel)).toEqual(['d\uFFFD/in.txt'])
    })

    dirLinkTest('usage never follows a directory link or junction to an outside tree', async () => {
        makeEnv()
        put('a.txt', 'aa')
        nodeFs.writeFileSync(nodePath.join(env.outside, 'large.bin'), Buffer.alloc(2 * MIB))
        nodeFs.mkdirSync(nodePath.join(env.outside, 'nested'))
        nodeFs.writeFileSync(nodePath.join(env.outside, 'nested', 'n.txt'), 'n')
        linkDir(wsPath('dlink'), env.outside)
        expect(await env.engine.usage(WS)).toEqual({ ok: true, files: 1, bytes: 2 })
        expect((await create('b.txt', 'b')).ok).toBe(true)
    })

    test('a name no lstat can resolve is counted as a file of size 0 by its dirent type', async () => {
        makeEnv()
        put('x\uFFFD.txt', 'abc')
        put('plain.txt', 'de')
        addRule({ op: 'lstat', match: (target) => target.includes('\uFFFD'), fault: 'ENOENT' })
        expect(await env.engine.usage(WS)).toEqual({ ok: true, files: 2, bytes: 2 })
    })

    test('the tally drops on each dimension going negative on its own', async () => {
        makeEnv({ caps: { maxFiles: 10, maxBytes: 1000 } })
        expect((await create('seed.txt', 'seeds')).ok).toBe(true)
        put('e1.txt', '')
        put('e2.txt', '')
        for (const rel of ['e1.txt', 'e2.txt']) {
            expect((await env.engine.delete(WS, { rel, expectPreHash: sha(''), token: token() })).ok).toBe(true)
        }
        expect(await env.engine.usage(WS)).toEqual({ ok: true, files: 1, bytes: 5 })
        makeEnv({ caps: { maxFiles: 10, maxBytes: 1000 } })
        expect((await create('seed.txt', 'ss')).ok).toBe(true)
        put('big.txt', 'h'.repeat(90))
        expect((await replace('big.txt', sha('h'.repeat(90)), 'x')).ok).toBe(true)
        expect(await env.engine.usage(WS)).toEqual({ ok: true, files: 2, bytes: 3 })
    })

    test('a tally that throws after the rename gives ok with flushed false and drops the tally', async () => {
        const tallies = new Map<string, Tally>()
        let armed = false
        const original = tallies.get.bind(tallies)
        tallies.get = (key: string): Tally | undefined => {
            if (armed) {
                throw new Error('tally store failed')
            }
            return original(key)
        }
        makeEnv({ tallies })
        await env.engine.usage(WS)
        addRule({ op: 'rename', after: () => { armed = true } })
        const reply = await create('a.txt', 'abc')
        armed = false
        expect(reply).toMatchObject({ ok: true, flushed: false })
        expect(read('a.txt')).toBe('abc')
        expect(tallies.has(WS)).toBe(false)
        expect(await env.engine.usage(WS)).toEqual({ ok: true, files: 1, bytes: 3 })
        expect(env.lines.some((line) => line.includes('tally'))).toBe(true)
    })
})

// ---------------------------------------------------------------------------
// W1-T6e queue and switch, W1-T7e removeWorkspace
// ---------------------------------------------------------------------------

describe('W1-T6e the switch is read when an operation leaves the queue', () => {
    test('a running walk completes; the three queued operations answer not-consented and touch nothing', async () => {
        makeEnv()
        put('a.txt', 'a')
        put('h.txt', 'h')
        const held = gate()
        addRule({ op: 'readdir', match: (target) => target === wsPath(), nth: 1, before: held.hold })
        const walking = env.engine.walk(WS, '', { maxFiles: 10, maxBytes: 100, ms: 5000 })
        await held.arrived
        const queuedHash = env.engine.hash(WS, 'zz-hash.txt')
        const queuedList = env.engine.list(WS, '', 10)
        const queuedWrite = create('zz-w.txt', 'w')
        env.on.delete(WS)
        held.release()
        expect((await walking).ok).toBe(true)
        expect(await queuedHash).toEqual({ ok: false, code: 'not-consented' })
        expect(await queuedList).toEqual({ ok: false, code: 'not-consented' })
        expect(await queuedWrite).toEqual({ ok: false, code: 'not-consented' })
        expect(env.log.some((line) => line.includes('zz-') || line.includes('TMP'))).toBe(false)
        expect(exists(wsPath('zz-w.txt'))).toBe(false)
        expect(read('h.txt')).toBe('h')
        expect(await env.engine.hash(WS, 'h.txt')).toEqual({ ok: false, code: 'not-consented' })
        env.on.add(WS)
        expect(await env.engine.hash(WS, 'h.txt')).toMatchObject({ ok: true })
    })

    test('ensureFolder, usage and removeWorkspace are not gated by the switch', async () => {
        makeEnv({ noWorkspace: true })
        env.on.clear()
        expect(await env.engine.ensureFolder(WS)).toEqual({ ok: true, created: true })
        expect(await env.engine.usage(WS)).toMatchObject({ ok: true })
        const removed = await env.engine.removeWorkspace(WS)
        expect(removed.folder).toBe('removed')
        await (removed.cleanup as Promise<void>)
    })
})

describe('W1-T7e removeWorkspace is queued and renames before it removes', () => {
    test('behind a gated write: the write rename first, then the trash rename; cleanup empties the trash', async () => {
        makeEnv()
        put('keep.txt', 'k')
        const held = gate()
        addRule({ op: 'rename', match: (target) => nodePath.basename(target).startsWith('.rt-'), before: held.hold })
        const writing = create('w.txt', 'w')
        await held.arrived
        const removing = env.engine.removeWorkspace(WS)
        expect(await settledWithin(removing)).toBe(false)
        held.release()
        expect((await writing).ok).toBe(true)
        const removed = await removing
        expect(removed.ok).toBe(true)
        expect(removed.folder).toBe('removed')
        const renames = env.log.filter((line) => line.startsWith('rename '))
        expect(renames.length).toBe(2)
        expect(renames[0]).toBe('rename W/TMP W/w.txt')
        expect(renames[1]).toMatch(/^rename W \.trash-W-[0-9a-f]{16}$/)
        await (removed.cleanup as Promise<void>)
        expect(names(env.realRoot)).toEqual([])
        expect(await env.engine.removeWorkspace(WS)).toMatchObject({ ok: true, folder: 'absent' })
    })

    test('the folder is gone from its name before the cleanup finishes', async () => {
        makeEnv()
        put('a/b/c.txt', 'x')
        const held = gate()
        addRule({ op: 'rmdir', match: (target) => target.includes('.trash-'), nth: 1, before: held.hold })
        const removed = await env.engine.removeWorkspace(WS)
        await held.arrived
        expect(await settledWithin(removed.cleanup as Promise<void>)).toBe(false)
        expect(exists(nodePath.join(env.realRoot, WS))).toBe(false)
        expect(await env.engine.check(WS)).toEqual({ ok: false, code: 'root-missing' })
        held.release()
        await (removed.cleanup as Promise<void>)
        expect(names(env.realRoot)).toEqual([])
    })

    test('rename errors map by code: EPERM in-use, EACCES read-only, other io', async () => {
        makeEnv()
        for (const [fault, code] of [['EPERM', 'in-use'], ['EBUSY', 'in-use'], ['EACCES', 'read-only'], ['EROFS', 'read-only'], ['EIO', 'io']]) {
            env.rules.length = 0
            addRule({ op: 'rename', fault })
            expect(await env.engine.removeWorkspace(WS), fault).toEqual({ ok: false, code })
            expect(exists(nodePath.join(env.realRoot, WS))).toBe(true)
        }
    })
})

// ---------------------------------------------------------------------------
// W1-T9 start sweep
// ---------------------------------------------------------------------------

describe('W1-T9 start sweep', () => {
    test('removes full-shape trash directories and full-shape temps inside workspaces only', async () => {
        makeEnv()
        const trash = nodePath.join(env.realRoot, `.trash-${OTHER_WS}-${'ab12'.repeat(4)}`)
        nodeFs.mkdirSync(nodePath.join(trash, 'inner'), { recursive: true })
        nodeFs.writeFileSync(nodePath.join(trash, 'inner', 'f.txt'), 'x')
        const tmp1 = put(nextTmp(), 'x')
        const tmp2 = put(`d/${nextTmp()}`, 'x')
        const tmp3 = put(`d/e/f/${nextTmp()}`, 'x')
        put('d/keep.txt', 'k')
        put('.rt-abc.tmp', 'loose')
        put('d/.rt-0123456789ABCDEF.tmp', 'upper')
        const keep: string[] = []
        const keepFile = (full: string, data = 'x'): void => {
            nodeFs.mkdirSync(nodePath.dirname(full), { recursive: true })
            nodeFs.writeFileSync(full, data)
            keep.push(full)
        }
        const oldTrashDir = nodePath.join(env.realRoot, '.trash-x')
        nodeFs.mkdirSync(oldTrashDir)
        keep.push(oldTrashDir)
        keepFile(nodePath.join(env.realRoot, `.trash-${OTHER_WS}-${'cd34'.repeat(4)}`).replace('.trash-', 'file-.trash-'))
        const trashShapedFile = nodePath.join(env.realRoot, `.trash-${OTHER_WS}-${'ef56'.repeat(4)}.txt`)
        keepFile(trashShapedFile)
        keepFile(nodePath.join(env.realRoot, nextTmp()))
        keepFile(nodePath.join(env.realRoot, 'unknown', nextTmp()))
        const trashFile = nodePath.join(env.realRoot, `.trash-${WS}-${'1234'.repeat(4)}`)
        keepFile(trashFile)
        const now = Date.now()
        for (const full of [tmp1, tmp2, tmp3]) {
            nodeFs.utimesSync(full, new Date(now), new Date(now))
        }
        expect(await env.engine.sweepAtStart()).toEqual({ ok: true, trash: 1, temps: 3 })
        expect(exists(trash)).toBe(false)
        for (const gone of [tmp1, tmp2, tmp3]) {
            expect(exists(gone)).toBe(false)
        }
        for (const kept of keep) {
            expect(exists(kept), kept).toBe(true)
        }
        expect(read('d/keep.txt')).toBe('k')
        expect(read('.rt-abc.tmp')).toBe('loose')
        expect(read('d/.rt-0123456789ABCDEF.tmp')).toBe('upper')
        expect(await env.engine.sweepAtStart()).toEqual({ ok: true, trash: 0, temps: 0 })
    })

    dirLinkTest('a link inside a workspace to an outside directory is not entered', async () => {
        makeEnv()
        const outsideTemp = nodePath.join(env.outside, nextTmp())
        nodeFs.writeFileSync(outsideTemp, 'outside temp')
        linkDir(wsPath('dlink'), env.outside)
        const trashLink = nodePath.join(env.realRoot, `.trash-${OTHER_WS}-${'ab12'.repeat(4)}`)
        linkDir(trashLink, env.outside)
        const unknownLink = nodePath.join(env.realRoot, 'unknown')
        linkDir(unknownLink, env.outside)
        expect(await env.engine.sweepAtStart()).toEqual({ ok: true, trash: 0, temps: 0 })
        expect(exists(outsideTemp)).toBe(true)
        expect(nodeFs.lstatSync(trashLink).isSymbolicLink()).toBe(true)
    })

    test('scanRoot lists workspace folders and unknown names, never trash', async () => {
        makeEnv()
        nodeFs.mkdirSync(nodePath.join(env.realRoot, '.trash-x'))
        nodeFs.mkdirSync(nodePath.join(env.realRoot, `.trash-${OTHER_WS}-${'ab12'.repeat(4)}`))
        expect(await env.engine.scanRoot()).toEqual({ ok: true, folders: [WS], unknown: ['.trash-x'] })
    })
})

// ---------------------------------------------------------------------------
// W1-T13 create through links
// ---------------------------------------------------------------------------

describe('W1-T13 create never writes outside', () => {
    dirLinkTest('a directory link as the parent, and as an ancestor of a level to make: link, outside unchanged', async () => {
        makeEnv()
        plantOutside()
        linkDir(wsPath('d'), env.outside)
        const before = outsideTree()
        expect(await create('d/x.txt', 'x')).toEqual({ ok: false, code: 'link' })
        expect(await create('d/sub/x.txt', 'x')).toEqual({ ok: false, code: 'link' })
        expect(outsideTree()).toEqual(before)
    })

    fileLinkTest('a dangling link as the parent is link and creates nothing', async () => {
        makeEnv()
        const dangling = nodePath.join(env.outside, 'nothing-here')
        nodeFs.symlinkSync(dangling, wsPath('d'), 'dir')
        expect(await create('d/x.txt', 'x')).toEqual({ ok: false, code: 'link' })
        expect(await create('d/sub/x.txt', 'x')).toEqual({ ok: false, code: 'link' })
        expect(exists(dangling)).toBe(false)
        expect(nodeFs.readdirSync(env.outside)).toEqual([])
    })

    dirLinkTest('an existing parent swapped before the first real-path check: link, no level made outside', async () => {
        makeEnv()
        put('d/keep.txt', 'k')
        addRule({
            op: 'realpath',
            match: (target) => target === wsPath('d'),
            nth: 1,
            before: () => swapForLink(wsPath('d'), env.outside),
        })
        expect(await create('d/e/x.txt', 'x')).toEqual({ ok: false, code: 'link' })
        expect(outsideTree()).toEqual([])
    })

    dirLinkTest('a made level swapped before the final real-path check: link, no temp written outside', async () => {
        makeEnv()
        addRule({
            op: 'realpath',
            match: (target) => target === wsPath('e'),
            before: () => swapForLink(wsPath('e'), env.outside),
        })
        expect(await create('e/x.txt', 'x')).toEqual({ ok: false, code: 'link' })
        expect(outsideTree()).toEqual([])
    })

    test('a level that appears between the existence check and mkdir is changed', async () => {
        makeEnv()
        addRule({ op: 'mkdir', before: () => nodeFs.mkdirSync(wsPath('e')) })
        expect(await create('e/x.txt', 'x')).toEqual({ ok: false, code: 'changed' })
        expect(names(wsPath('e'))).toEqual([])
    })

    test('a file in a directory slot: changed for writes, not-found for reads', async () => {
        makeEnv()
        put('f', 'file')
        expect(await create('f/x.txt', 'x')).toEqual({ ok: false, code: 'changed' })
        expect(await env.engine.hash(WS, 'f/x.txt')).toEqual({ ok: false, code: 'not-found' })
        expect(await env.engine.list(WS, 'f', 5)).toEqual({ ok: false, code: 'not-found' })
    })

    test('the engine calls only the promises API; fs.realpath and fs.realpathSync are never used', async () => {
        makeEnv()
        await create('a/b.txt', 'x')
        await env.engine.hash(WS, 'a/b.txt')
        await env.engine.list(WS, '', 5)
        await env.engine.walk(WS, '', { maxFiles: 5, maxBytes: 100, ms: 100 })
        expect(env.violations).toEqual([])
        expect(env.log.some((line) => line.startsWith('realpath '))).toBe(true)
    })
})

// ---------------------------------------------------------------------------
// W1-T14 faults
// ---------------------------------------------------------------------------

describe('W1-T14 faults and the commit', () => {
    test('rename errors map by code and leave the old bytes and no temp', async () => {
        makeEnv()
        put('r.txt', 'old')
        const cases: Array<[string, string]> = [
            ['EACCES', 'read-only'], ['EROFS', 'read-only'], ['EPERM', 'in-use'], ['EBUSY', 'in-use'],
            ['ENOENT', 'changed'], ['EXDEV', 'unsupported-fs'], ['ENOTSUP', 'unsupported-fs'], ['EOPNOTSUPP', 'unsupported-fs'], ['ENOSPC', 'io'], ['EIO', 'io'],
        ]
        for (const [fault, code] of cases) {
            env.rules.length = 0
            addRule({ op: 'rename', fault })
            expect(await replace('r.txt', sha('old'), 'new'), fault).toEqual({ ok: false, code })
            expect(await create('c.txt', 'new'), fault).toEqual({ ok: false, code })
            expect(read('r.txt')).toBe('old')
            expect(names(wsPath())).toEqual(['r.txt'])
        }
    })

    test('a temp write failing with ENOSPC is io and the temp is gone', async () => {
        makeEnv()
        addRule({ op: 'fh.write', fault: 'ENOSPC' })
        expect(await create('c.txt', 'new')).toEqual({ ok: false, code: 'io' })
        expect(names(wsPath())).toEqual([])
        put('r.txt', 'old')
        expect(await replace('r.txt', sha('old'), 'new')).toEqual({ ok: false, code: 'io' })
        expect(names(wsPath())).toEqual(['r.txt'])
        expect(read('r.txt')).toBe('old')
    })

    test('a temp sync failing is io and the temp is gone', async () => {
        makeEnv()
        addRule({ op: 'fh.sync', match: (target) => nodePath.basename(target).startsWith('.rt-'), fault: 'EIO' })
        expect(await create('c.txt', 'new')).toEqual({ ok: false, code: 'io' })
        expect(names(wsPath())).toEqual([])
    })

    test('unlink and open faults map by code', async () => {
        makeEnv()
        put('a.txt', 'a')
        addRule({ op: 'unlink', fault: 'EPERM' })
        expect(await env.engine.delete(WS, { rel: 'a.txt', expectPreHash: sha('a'), token: token() })).toEqual({ ok: false, code: 'in-use' })
        env.rules.length = 0
        addRule({ op: 'open', match: (target) => target === wsPath('a.txt'), fault: 'ELOOP' })
        expect(await env.engine.hash(WS, 'a.txt')).toEqual({ ok: false, code: 'link' })
        env.rules.length = 0
        addRule({ op: 'open', match: (target) => target === wsPath('a.txt'), fault: 'ENOENT' })
        expect(await env.engine.hash(WS, 'a.txt')).toEqual({ ok: false, code: 'not-found' })
        env.rules.length = 0
        addRule({ op: 'open', match: (target) => target === wsPath('a.txt'), fault: 'EMFILE' })
        expect(await env.engine.hash(WS, 'a.txt')).toEqual({ ok: false, code: 'io' })
        expect(env.lines.some((line) => line.includes('EMFILE'))).toBe(true)
    })

    const syncFaults: Array<[string, string]> = [['open', 'EIO'], ['open', 'EOPNOTSUPP'], ['fh.sync', 'EIO'], ['fh.sync', 'EOPNOTSUPP']]
    const isDirOpen = (target: string, args: Args): boolean => args[0] === 'r' && !nodePath.basename(target).startsWith('.rt-') && nodeFs.statSync(target).isDirectory()
    const isDirSync = (target: string): boolean => nodeFs.statSync(target).isDirectory()

    for (const [op, fault] of syncFaults) {
        test(`${op} ${fault} on a directory after the commit still answers ok with flushed false (write, move, delete, removeTemp)`, async () => {
            makeEnv()
            put('r.txt', 'old')
            put('m.txt', 'move me')
            put('x.txt', 'gone')
            const temp = nextTmp()
            put(temp, 'temp')
            addRule({ op, fault, match: (target, args) => (op === 'open' ? isDirOpen(target, args) : isDirSync(target)) })
            expect(await create('c.txt', 'new')).toMatchObject({ ok: true, flushed: false })
            expect(read('c.txt')).toBe('new')
            expect(await replace('r.txt', sha('old'), 'newer')).toMatchObject({ ok: true, flushed: false })
            expect(read('r.txt')).toBe('newer')
            expect(await env.engine.move(WS, { from: 'm.txt', to: 'n/m2.txt', expectPreHash: sha('move me'), token: token() })).toMatchObject({ ok: true, flushed: false })
            expect(read('n/m2.txt')).toBe('move me')
            expect(await env.engine.delete(WS, { rel: 'x.txt', expectPreHash: sha('gone'), token: token() })).toMatchObject({ ok: true, flushed: false })
            expect(exists(wsPath('x.txt'))).toBe(false)
            expect(await env.engine.removeTemp(WS, { dir: '', tmp: temp, token: token() })).toMatchObject({ ok: true, removed: true, flushed: false })
            expect(exists(wsPath(temp))).toBe(false)
        })
    }

    test('a sync fault on the first changed directory still tries every changed directory and counts the file', async () => {
        makeEnv()
        await env.engine.usage(WS)
        env.log.length = 0
        addRule({ op: 'open', match: (target, args) => args[0] === 'r' && target === wsPath(), fault: 'EIO' })
        const reply = await create('d/e/new.txt', 'abc')
        expect(reply).toMatchObject({ ok: true, flushed: false })
        const attempted = env.log.filter((line) => line.startsWith('open ') && !line.includes('TMP')).map((line) => line.slice(5))
        expect(attempted).toEqual(['W', 'W/d', 'W/d/e'])
        expect(await env.engine.usage(WS)).toEqual({ ok: true, files: 1, bytes: 3 })
    })

    test('the directories a move changed are all synced', async () => {
        makeEnv()
        put('a/m.txt', 'm')
        env.log.length = 0
        const reply = await env.engine.move(WS, { from: 'a/m.txt', to: 'b/c/m.txt', expectPreHash: sha('m'), token: token() })
        expect(reply.ok).toBe(true)
        const dirsOpened = env.log.filter((line) => /^open /.test(line)).map((line) => line.slice(5)).filter((entry) => !entry.includes('m.txt'))
        expect(dirsOpened.sort()).toEqual(['W', 'W/a', 'W/b', 'W/b/c'].sort())
    })
})

// ---------------------------------------------------------------------------
// Folders that do not answer
//
// A counting wrapper around the recording `fs` holds chosen calls, so "a call is
// out" and "the engine has nothing left to do" are conditions a row can wait
// for. Only the engine's own clock is faked; `advance` moves it.
// ---------------------------------------------------------------------------

const realSetTimeout = setTimeout
const A = WS
const B = OTHER_WS
const C = THIRD_WS
const D = LETTER_WS
const IO: Reply = { ok: false, code: 'io' }
const lineStalled = (id: string): string => `A file call in workspace ${id} has not answered for 15 s; further work there is refused until it does.`
const lineAnswered = (id: string): string => `Workspace ${id} answered again.`
const lineAll = 'Folder work is refused for every workspace until a file call returns.'

interface Hold { match: (op: string, target: string) => boolean, open: Promise<void>, release: () => void, held: number }
interface Net {
    live: number
    held: number
    max: number
    opens: number
    closes: number
    typed: number
    calls: string[]
    holds: Hold[]
    onCall?: (op: string, target: string) => Promise<void> | void
}
interface Switched { ok: boolean, status?: number, body?: Reply }
interface SwitchState {
    load(): void
    isOn(id: string): boolean
    switchOn(id: string, ensure: () => Promise<Reply>): Promise<Switched>
    switchOff(id: string): Promise<Switched>
}
const stateMod = createRequire(import.meta.url)('../../../../server/node/workspaceState.cjs') as {
    createWorkspaceState(options: { fs: typeof nodeFs, saveDir: string }): SwitchState
}

let net: Net

function countingFs(inner: FakeFs, counted: Net): FakeFs {
    const go = async <T>(op: string, target: string, call: () => Promise<T>): Promise<T> => {
        counted.live += 1
        counted.max = Math.max(counted.max, counted.live)
        counted.calls.push(`${op} ${label(target)}`)
        const hold = counted.holds.find((entry) => entry.match(op, target))
        try {
            if (counted.onCall !== undefined) {
                await counted.onCall(op, target)
            }
            if (hold !== undefined) {
                hold.held += 1
                counted.held += 1
                await hold.open
                hold.held -= 1
                counted.held -= 1
            }
            return await call()
        } finally {
            counted.live -= 1
        }
    }
    const wrap = (handle: FakeHandle, target: string): FakeHandle => ({
        stat: (options) => go('fh.stat', target, () => handle.stat(options)),
        read: (buffer, offset, length, position) => go('fh.read', target, () => handle.read(buffer, offset, length, position)),
        write: (buffer, offset, length, position) => go('fh.write', target, () => handle.write(buffer, offset, length, position)),
        chmod: (mode) => go('fh.chmod', target, () => handle.chmod(mode)),
        sync: () => go('fh.sync', target, () => handle.sync()),
        close: () => go('fh.close', target, () => {
            counted.closes += 1
            return handle.close()
        }),
    })
    const p = inner.promises
    return {
        ...inner,
        promises: {
            lstat: (target, options) => go('lstat', target, () => p.lstat(target, options)),
            stat: (target, options) => go('stat', target, () => p.stat(target, options)),
            realpath: (target) => go('realpath', target, () => p.realpath(target)),
            readdir: (target, options) => {
                if (options !== undefined) {
                    counted.typed += 1
                }
                return go('readdir', target, () => p.readdir(target, options))
            },
            open: (target, flags, mode) => go('open', target, async () => {
                const handle = await p.open(target, flags, mode)
                counted.opens += 1
                return wrap(handle, target)
            }),
            mkdir: (target) => go('mkdir', target, () => p.mkdir(target)),
            rename: (from, to) => go('rename', from, () => p.rename(from, to)),
            unlink: (target) => go('unlink', target, () => p.unlink(target)),
            rmdir: (target) => go('rmdir', target, () => p.rmdir(target)),
        },
    }
}

/**
 * Four workspaces, all switched on, and an engine whose calls are counted. It runs as on Linux over a disk that ignores
 * letter case, so the folder listings of the name check are calls too.
 */
function deadEnv(): Env {
    const built = makeEnv()
    built.on.add(C).add(D)
    for (const id of [B, C, D]) {
        nodeFs.mkdirSync(nodePath.join(built.realRoot, id))
    }
    net = { live: 0, held: 0, max: 0, opens: 0, closes: 0, typed: 0, calls: [], holds: [] }
    built.engine = mod.createWorkspaceEngine({
        fs: countingFs(buildFs(linuxDisk(built.realRoot, 'folds')), net),
        platform: 'linux',
        realRoot: built.realRoot,
        caps: { maxBytes: 1024 * MIB, maxFiles: 100000 },
        isOn: (id) => {
            built.isOnCalls.push(id)
            return built.on.has(id)
        },
        log: (line) => { built.lines.push(line) },
    })
    return built
}

const folderPath = (id: string): string => nodePath.join(env.realRoot, id)
const under = (id: string) => (_op: string, target: string): boolean => target === folderPath(id) || target.startsWith(folderPath(id) + nodePath.sep)
const exactly = (op: string, target: string) => (calledOp: string, calledTarget: string): boolean => calledOp === op && calledTarget === target
const everyCall = (): boolean => true

/** Holds each matching call from now on until `release`. */
function holdCalls(match: Hold['match']): Hold {
    let open!: () => void
    const counted = net
    const entry: Hold = {
        match,
        held: 0,
        open: new Promise<void>((resolve) => { open = resolve }),
        release: () => {
            counted.holds = counted.holds.filter((other) => other !== entry)
            open()
        },
    }
    counted.holds.push(entry)
    return entry
}

async function waitFor(condition: () => boolean, what: string): Promise<void> {
    const end = Date.now() + 8000
    while (!condition()) {
        if (Date.now() > end) {
            throw new Error(`timed out waiting for ${what}`)
        }
        await new Promise((resolve) => realSetTimeout(resolve, 1))
    }
}

/** Waits until every call that is out is a held one and the engine asks for no more. */
async function quiet(): Promise<void> {
    let same = 0
    const end = Date.now() + 8000
    while (same < 5) {
        await new Promise((resolve) => setImmediate(resolve))
        if (net.live === net.held) {
            same += 1
            continue
        }
        same = 0
        if (Date.now() > end) {
            throw new Error('the engine did not come to rest')
        }
        await new Promise((resolve) => realSetTimeout(resolve, 1))
    }
}

async function advance(ms: number): Promise<void> {
    vi.advanceTimersByTime(ms)
    await quiet()
}

function track<T>(promise: Promise<T>): { value?: T } {
    const seen: { value?: T } = {}
    void promise.then((value) => { seen.value = value })
    return seen
}

/** The result of `promise`, failing the row instead of hanging it. */
async function answer<T>(promise: Promise<T>): Promise<T> {
    const seen = track(promise)
    await waitFor(() => seen.value !== undefined, 'an answer')
    return seen.value as T
}

const createIn = (id: string, rel: string, data: string | Buffer = 'x'): Promise<Reply> =>
    env.engine.write(id, { rel, expectPreHash: 'absent', tmp: nextTmp() }, Buffer.from(data))

interface PageOp {
    prepare: () => void
    run: () => Promise<Reply>
    /** Whether the operation changed what it targets. */
    changed: () => boolean
}
const TEMP_A = '.rt-aaaaaaaaaaaaaaaa.tmp'
const TEMP_B = '.rt-bbbbbbbbbbbbbbbb.tmp'
const pageOps: Record<string, PageOp> = {
    create: {
        prepare: () => {},
        run: () => createIn(A, 'd/e/n.txt', 'new'),
        changed: () => exists(wsPath('d', 'e', 'n.txt')),
    },
    replace: {
        prepare: () => { put('r.txt', 'old') },
        run: () => replace('r.txt', sha('old'), 'new'),
        changed: () => read('r.txt') === 'new',
    },
    move: {
        prepare: () => { put('m.txt', 'old') },
        run: () => env.engine.move(A, { from: 'm.txt', to: 'x/y.txt', expectPreHash: sha('old'), token: token() }),
        changed: () => exists(wsPath('x', 'y.txt')),
    },
    delete: {
        prepare: () => { put('m.txt', 'old') },
        run: () => env.engine.delete(A, { rel: 'm.txt', expectPreHash: sha('old'), token: token() }),
        changed: () => !exists(wsPath('m.txt')),
    },
    removeTemp: {
        prepare: () => { put(TEMP_A, 'old') },
        run: () => env.engine.removeTemp(A, { dir: '', tmp: TEMP_A, token: token() }),
        changed: () => !exists(wsPath(TEMP_A)),
    },
    removeWorkspace: {
        prepare: () => {},
        run: () => env.engine.removeWorkspace(A),
        changed: () => !exists(folderPath(A)),
    },
}
const hashOp: PageOp = {
    prepare: () => { put('h.txt', 'hash me') },
    run: () => env.engine.hash(A, 'h.txt'),
    changed: () => false,
}

const tempsUnder = (dir: string): string[] => (nodeFs.readdirSync(dir, { recursive: true }) as string[]).filter((name) => /\.rt-[^\\/]*\.tmp$/.test(name))

/** The calls `op` makes when nothing is held. */
async function callsOf(op: PageOp): Promise<number> {
    deadEnv()
    op.prepare()
    expect((await answer(op.run())).ok).toBe(true)
    await quiet()
    return net.calls.length
}

describe('folders that do not answer', { timeout: 60000 }, () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    })

    afterEach(async () => {
        try {
            for (const hold of [...(net?.holds ?? [])]) {
                hold.release()
            }
            if (net !== undefined) {
                net.onCall = undefined
                await quiet()
            }
        } finally {
            vi.useRealTimers()
        }
    })

    test('at most two calls are out for all folders, before and after they are overdue', async () => {
        deadEnv()
        const hold = holdCalls(everyCall)
        const replies = [A, B, C, D].map((id) => track(env.engine.check(id)))
        await quiet()
        expect(net.live).toBe(2)
        await advance(15000)
        track(env.engine.check(D))
        track(env.engine.scanRoot())
        await quiet()
        expect(net.live).toBe(2)
        hold.release()
        await quiet()
        expect(replies.map((reply) => reply.value?.ok)).toEqual([true, true, false, false])
        expect(net.max).toBe(2)
    })

    test('a read through an open handle takes a place like any other call', async () => {
        deadEnv()
        for (const id of [A, B]) {
            nodeFs.writeFileSync(nodePath.join(folderPath(id), 'f'), 'x')
        }
        const hold = holdCalls((op, target) => op === 'fh.read' || target === folderPath(D))
        const hashes = [A, B].map((id) => track(env.engine.hash(id, 'f')))
        await quiet()
        track(env.engine.check(C))
        track(env.engine.check(D))
        await quiet()
        expect(net.live).toBe(2)
        hold.release()
        await quiet()
        expect(hashes.map((reply) => reply.value?.ok)).toEqual([true, true])
    })

    test('after 15 s without a return, waiting and new work answers io and takes no call', async () => {
        deadEnv()
        const hold = holdCalls(everyCall)
        const a = track(env.engine.check(A))
        const b = track(env.engine.check(B))
        const c = track(env.engine.check(C))
        const queued = track(createIn(A, 'q'))
        await quiet()
        await advance(14999)
        expect([a.value, b.value, c.value, queued.value]).toEqual([undefined, undefined, undefined, undefined])
        await advance(1)
        expect([c.value, queued.value]).toEqual([IO, IO])
        const before = net.calls.length
        expect(await answer(env.engine.check(D))).toEqual(IO)
        expect(await answer(env.engine.scanRoot())).toEqual(IO)
        expect(await answer(createIn(A, 'r'))).toEqual(IO)
        expect(net.calls.length).toBe(before)
        hold.release()
        await quiet()
        expect([a.value?.ok, b.value?.ok]).toEqual([true, true])
        expect(net.calls.length).toBe(before)
    })

    test('a refused queued write never runs, and the same write succeeds after recovery', async () => {
        deadEnv()
        const hold = holdCalls(under(A))
        const running = track(env.engine.check(A))
        const queued = track(createIn(A, 'q'))
        await quiet()
        await advance(15000)
        expect(queued.value).toEqual(IO)
        const calls = net.calls.length
        const switchReads = env.isOnCalls.length
        hold.release()
        await quiet()
        expect(running.value?.ok).toBe(true)
        expect(net.calls.length).toBe(calls)
        expect(env.isOnCalls.length).toBe(switchReads)
        expect(exists(wsPath('q'))).toBe(false)
        expect((await answer(createIn(A, 'q'))).ok).toBe(true)
    })

    test('after a refusal, a new operation still waits for the running one', async () => {
        deadEnv()
        put('f', 'x')
        const reading = holdCalls((op) => op === 'fh.read')
        const stuck = holdCalls(exactly('lstat', folderPath(A)))
        const running = track(env.engine.hash(A, 'f'))
        const queued = track(createIn(A, 'q'))
        await quiet()
        await advance(15000)
        expect(queued.value).toEqual(IO)
        stuck.release()
        await quiet()
        expect(reading.held).toBe(1)
        const switchReads = env.isOnCalls.length
        const next = track(createIn(A, 'w'))
        await quiet()
        expect(env.isOnCalls.length).toBe(switchReads)
        expect(next.value).toBeUndefined()
        reading.release()
        await quiet()
        expect(running.value?.ok).toBe(true)
        expect(next.value?.ok).toBe(true)
        expect(exists(wsPath('q'))).toBe(false)
    })

    test('refused queued operations are not kept while the stuck call is out, and none of them runs', async () => {
        setFlagsFromString('--expose_gc')
        const collect = runInNewContext('gc') as () => void
        deadEnv()
        const hold = holdCalls(under(A))
        track(env.engine.check(A))
        const queue = (rel: string): { body: WeakRef<Buffer>, reply: { value?: Reply } } => {
            const body = Buffer.from(rel)
            return { body: new WeakRef(body), reply: track(env.engine.write(A, { rel, expectPreHash: 'absent', tmp: nextTmp() }, body)) }
        }
        const refused = ['q1', 'q2', 'q3'].map(queue)
        await quiet()
        await advance(15000)
        expect(refused.map((entry) => entry.reply.value)).toEqual([IO, IO, IO])
        for (let pass = 0; pass < 3; pass += 1) {
            await quiet()
            collect()
        }
        expect(hold.held).toBe(1)
        expect(refused.map((entry) => entry.body.deref())).toEqual([undefined, undefined, undefined])
        hold.release()
        await quiet()
        expect((await answer(createIn(A, 'next'))).ok).toBe(true)
        expect(names(folderPath(A))).toEqual(['next'])
    })

    test('one dead folder takes one place, stays in the scan and leaves the others working', async () => {
        deadEnv()
        const hold = holdCalls(exactly('lstat', folderPath(A)))
        track(env.engine.check(A))
        const scan = track(env.engine.scanRoot())
        await quiet()
        expect(net.live).toBe(1)
        await advance(15000)
        expect(scan.value).toEqual({ ok: true, folders: [A, B, C, D], unknown: [] })
        expect((await answer(createIn(B, 'w'))).ok).toBe(true)
        expect(await answer(env.engine.usage(A))).toEqual(IO)
        hold.release()
    })

    test('a scan whose own entry check does not return answers and keeps the folder', async () => {
        deadEnv()
        const hold = holdCalls(exactly('lstat', folderPath(A)))
        const scan = track(env.engine.scanRoot())
        await quiet()
        expect(hold.held).toBe(1)
        expect(scan.value).toBeUndefined()
        await advance(15000)
        expect(scan.value).toEqual({ ok: true, folders: [A, B, C, D], unknown: [] })
        expect(hold.held).toBe(1)
    })

    test('an entry error that is not a refusal still fails the scan', async () => {
        deadEnv()
        addRule({ op: 'lstat', match: (target) => target === folderPath(A), fault: 'EIO' })
        expect(await answer(env.engine.scanRoot())).toEqual(IO)
    })

    test('a folder that does not answer is io, a missing one stays root-missing', async () => {
        deadEnv()
        nodeFs.rmdirSync(folderPath(B))
        holdCalls(under(A))
        track(env.engine.check(A))
        await quiet()
        await advance(15000)
        const operations: Array<(id: string) => Promise<Reply>> = [
            (id) => env.engine.check(id),
            (id) => env.engine.list(id, '', 9),
            (id) => createIn(id, 'n'),
            (id) => env.engine.usage(id),
        ]
        for (const operation of operations) {
            expect(await answer(operation(A))).toEqual(IO)
            expect(await answer(operation(B))).toEqual({ ok: false, code: 'root-missing' })
        }
        expect(await answer(env.engine.removeTemp(A, { dir: '', tmp: TEMP_A, token: token() }))).toEqual(IO)
        expect(await answer(env.engine.removeWorkspace(A))).toEqual(IO)
        expect((await answer(env.engine.removeWorkspace(B))).folder).toBe('absent')
    })

    test('usage whose own count does not return answers io, and counts again later', async () => {
        deadEnv()
        put('f', 'xy')
        const hold = holdCalls(under(A))
        const usage = track(env.engine.usage(A))
        await quiet()
        await advance(14999)
        expect(usage.value).toBeUndefined()
        await advance(1)
        expect(usage.value).toEqual(IO)
        hold.release()
        await quiet()
        expect(await answer(env.engine.usage(A))).toEqual({ ok: true, files: 1, bytes: 2 })
    })

    test.each(Object.keys(pageOps))('%s answers truthfully when both places are overdue before any of its calls', async (name) => {
        const op = pageOps[name]
        const count = await callsOf(op)
        for (let k = 1; k <= count; k += 1) {
            const at = `${name} before call ${k}`
            deadEnv()
            op.prepare()
            const hold = holdCalls((o, target) => under(B)(o, target) || under(C)(o, target))
            const startOthers = (): void => {
                track(env.engine.check(B))
                track(env.engine.check(C))
            }
            let own = 0
            net.onCall = async (o, target) => {
                if (under(B)(o, target) || under(C)(o, target)) {
                    return
                }
                own += 1
                if (own === k - 1) {
                    startOthers()
                    await waitFor(() => hold.held >= 1, 'the first other call')
                }
            }
            if (k === 1) {
                startOthers()
                await waitFor(() => hold.held === 2, 'both other calls')
            }
            const reply = track(op.run())
            await waitFor(() => hold.held === 2, `both other calls (${at})`)
            await quiet()
            await advance(15000)
            const early = reply.value
            expect(early, at).toBeDefined()
            const changed = op.changed()
            expect(early?.ok, at).toBe(changed)
            if (early?.ok === false) {
                expect(early, at).toEqual(IO)
            }
            hold.release()
            await quiet()
            expect(op.changed(), at).toBe(changed)
            expect(net.opens, at).toBe(net.closes)
            expect(net.max, at).toBeLessThanOrEqual(2)
            if (name !== 'removeTemp' && tempsUnder(env.realRoot).length > 0) {
                // Only a temp whose real path was never proved may stay.
                expect(net.calls.filter((call) => !call.includes(B) && !call.includes(C))[k - 2], at).toMatch(/^open /)
            }
            expect((await answer(env.engine.check(B))).ok, at).toBe(true)
        }
    })

    test.each([...Object.keys(pageOps).filter((name) => name !== 'removeWorkspace'), 'hash'])('%s finishes when any one of its own calls returns late, and nothing queued behind it runs', async (name) => {
        const op = name === 'hash' ? hashOp : pageOps[name]
        const count = await callsOf(op)
        for (let k = 1; k <= count; k += 1) {
            const at = `${name} call ${k}`
            deadEnv()
            op.prepare()
            let own = 0
            let heldOp = ''
            const hold = holdCalls((o, target) => {
                if (!under(A)(o, target) || (own += 1) !== k) {
                    return false
                }
                heldOp = o
                return true
            })
            const reply = track(op.run())
            const queued = track(createIn(A, 'never.txt'))
            await waitFor(() => hold.held === 1, `its own call (${at})`)
            await quiet()
            await advance(15000)
            expect(queued.value, at).toEqual(IO)
            const closeBeforeCommit = name !== 'hash' && heldOp === 'fh.close' && !op.changed()
            expect((await answer(env.engine.check(B))).ok, at).toBe(true)
            hold.release()
            await quiet()
            if (closeBeforeCommit) {
                expect(reply.value, at).toEqual(IO)
                expect(op.changed(), at).toBe(false)
            } else {
                expect(reply.value?.ok, at).toBe(true)
                expect(op.changed(), at).toBe(name !== 'hash')
            }
            expect(exists(wsPath('never.txt')), at).toBe(false)
            expect(net.opens, at).toBe(net.closes)
        }
    })

    test('the close and temp removal of a stopped write run before later work of that folder', async () => {
        deadEnv()
        const others = holdCalls((op, target) => under(B)(op, target) || under(C)(op, target))
        let started = false
        net.onCall = async (op) => {
            if (op === 'fh.write' && !started) {
                started = true
                track(env.engine.check(B))
                track(env.engine.check(C))
                await waitFor(() => others.held >= 1, 'the first other call')
            }
        }
        const stopped = track(createIn(A, 'a'))
        await waitFor(() => others.held === 2, 'both other calls')
        await quiet()
        await advance(15000)
        expect(stopped.value).toEqual(IO)
        expect(net.opens - net.closes).toBe(1)
        const before = net.calls.length
        const closing = holdCalls((op) => op === 'fh.close')
        others.release()
        await quiet()
        const later = track(createIn(A, 'a', 'z'))
        await quiet()
        expect(later.value).toBeUndefined()
        expect(net.live).toBe(1)
        closing.release()
        await quiet()
        expect(later.value?.ok).toBe(true)
        expect(net.calls.slice(before).filter((call) => call.includes('W')).slice(0, 3).map((call) => call.split(' ')[0])).toEqual(['fh.close', 'unlink', 'lstat'])
        expect(names(folderPath(A))).toEqual(['a'])
        expect(net.opens).toBe(net.closes)
    })

    test('a turn-on whose mkdir does not return answers io and lets the next switch change run', async () => {
        deadEnv()
        nodeFs.rmdirSync(folderPath(A))
        const saveDir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'w1a-save-'))
        created.push(saveDir)
        const state = stateMod.createWorkspaceState({ fs: nodeFs, saveDir })
        state.load()
        expect((await answer(state.switchOn(B, () => env.engine.ensureFolder(B)))).ok).toBe(true)
        const hold = holdCalls((op) => op === 'mkdir')
        const on = track(state.switchOn(A, () => env.engine.ensureFolder(A)))
        const off = track(state.switchOff(B))
        await waitFor(() => hold.held === 1, 'the mkdir')
        await quiet()
        expect(on.value).toBeUndefined()
        await advance(15000)
        await waitFor(() => off.value !== undefined, 'the turn-off')
        expect(on.value?.body).toEqual(IO)
        expect(off.value?.ok).toBe(true)
        expect(state.isOn(A)).toBe(false)
        hold.release()
        await quiet()
        expect(state.isOn(A)).toBe(false)
        expect((await answer(state.switchOn(A, () => env.engine.ensureFolder(A)))).ok).toBe(true)
    })

    test('the start sweep skips a folder that does not answer and sweeps the others', async () => {
        deadEnv()
        for (const id of [A, B]) {
            for (const temp of [TEMP_A, TEMP_B]) {
                nodeFs.writeFileSync(nodePath.join(folderPath(id), temp), 'x')
            }
        }
        const hold = holdCalls(exactly('lstat', nodePath.join(folderPath(A), TEMP_A)))
        const sweep = track(env.engine.sweepAtStart())
        await waitFor(() => hold.held === 1, 'the temp check')
        await quiet()
        await advance(15000)
        await waitFor(() => sweep.value !== undefined, 'the sweep')
        expect(sweep.value).toEqual({ ok: true, trash: 0, temps: 2 })
        expect(env.lines.filter((line) => line.includes('skipped'))).toEqual([`Workspace sweep skipped ${A}: io`])
        hold.release()
        await quiet()
        expect(names(folderPath(A))).toEqual([TEMP_A, TEMP_B])
        expect((await answer(env.engine.check(A))).ok).toBe(true)
    })

    test('a start sweep whose root listing does not return answers io', async () => {
        deadEnv()
        const hold = holdCalls(everyCall)
        const sweep = track(env.engine.sweepAtStart())
        await quiet()
        await advance(15000)
        expect(sweep.value).toEqual(IO)
        expect(env.lines).toEqual([])
        hold.release()
    })

    test('ordinary names need no typed listing, and write temps are not counted', async () => {
        deadEnv()
        put('d/f', 'x')
        put(TEMP_A, 'x')
        put('.rt-x.tmp/g', 'yy')
        expect(await answer(env.engine.usage(A))).toEqual({ ok: true, files: 2, bytes: 3 })
        expect((await answer(env.engine.list(A, '', 9))).ok).toBe(true)
        expect((await answer(env.engine.walk(A, '', { maxFiles: 9, maxBytes: 99, ms: 5000 }))).ok).toBe(true)
        expect((await answer(env.engine.scanRoot())).ok).toBe(true)
        expect((await answer(env.engine.sweepAtStart())).ok).toBe(true)
        expect(net.typed).toBe(0)
    })

    test('the log names an overdue folder, the total refusal and each recovery, and nothing more', async () => {
        deadEnv()
        const holdA = holdCalls(under(A))
        const holdB = holdCalls(under(B))
        track(env.engine.check(A))
        await quiet()
        await advance(15000)
        expect(env.lines).toEqual([lineStalled(A)])
        for (let i = 0; i < 5; i += 1) {
            expect(await answer(env.engine.check(A))).toEqual(IO)
        }
        track(env.engine.check(B))
        await quiet()
        await advance(15000)
        for (let i = 0; i < 5; i += 1) {
            expect(await answer(env.engine.check(C))).toEqual(IO)
        }
        expect(env.lines).toEqual([lineStalled(A), lineStalled(B), lineAll])
        holdB.release()
        await quiet()
        holdA.release()
        await quiet()
        expect(env.lines).toEqual([lineStalled(A), lineStalled(B), lineAll, lineAnswered(B), lineAnswered(A)])
        expect((await answer(env.engine.check(A))).ok).toBe(true)
        expect(env.lines.length).toBe(5)
    })

    test('the root and a trash folder have no line of their own', async () => {
        deadEnv()
        const hold = holdCalls((_op, target) => target === env.realRoot || nodePath.basename(target).startsWith('.trash-'))
        track(env.engine.scanRoot())
        const removed = await answer(env.engine.removeWorkspace(A))
        expect(removed.folder).toBe('removed')
        await quiet()
        expect(net.live).toBe(2)
        await advance(15000)
        expect(env.lines).toEqual([lineAll])
        hold.release()
        await quiet()
        await answer((removed.cleanup as Promise<void>).then(() => true))
        expect(env.lines).toEqual([lineAll])
        expect(names(env.realRoot).filter((name) => name.startsWith('.trash'))).toEqual([])
    })

    test('a workspace under a drive or file system root is named by its whole id', async () => {
        deadEnv()
        const lines: string[] = []
        let asked = 0
        const inner = buildFs()
        const engine = mod.createWorkspaceEngine({
            fs: {
                ...inner,
                promises: {
                    ...inner.promises,
                    lstat: () => {
                        asked += 1
                        return new Promise<never>(() => {})
                    },
                },
            },
            realRoot: '/',
            path: nodePath.posix,
            caps: { maxBytes: 9, maxFiles: 9 },
            isOn: () => true,
            log: (line) => { lines.push(line) },
        })
        track(engine.check(A))
        await waitFor(() => asked === 1, 'the lstat')
        vi.advanceTimersByTime(15000)
        expect(lines).toEqual([lineStalled(A)])
    })

    test('slow calls that return, and many writes at once, are never refused', async () => {
        deadEnv()
        nodeFs.writeFileSync(nodePath.join(folderPath(A), 'big'), Buffer.alloc(640 * 1024))
        net.onCall = () => { vi.advanceTimersByTime(1000) }
        expect((await answer(env.engine.hash(A, 'big'))).ok).toBe(true)
        expect(net.calls.length).toBeGreaterThan(15)
        net.onCall = undefined
        const writes = [A, B, C, D].flatMap((id) => Array.from({ length: 20 }, (_, i) => createIn(id, `n${i}`)))
        const replies = await answer(Promise.all(writes))
        expect(replies.filter((reply) => !reply.ok)).toEqual([])
        expect(env.lines).toEqual([])
    })

    test('a call that fails gives its place back', async () => {
        deadEnv()
        addRule({ op: 'readdir', match: (target) => target !== env.realRoot, fault: 'EIO' })
        for (const id of [A, B, C, D]) {
            expect(await answer(env.engine.usage(id))).toEqual(IO)
        }
        env.rules.length = 0
        expect((await answer(env.engine.usage(D))).ok).toBe(true)
    })
})
