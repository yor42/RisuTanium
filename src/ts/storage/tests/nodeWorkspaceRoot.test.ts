// @vitest-environment node
/**
 * The workspace root rules of the Node server: the pure `checkWorkspaceRoot`
 * table, the `prepareWorkspaceRoot` sequence over recording seams, and the real
 * `server/node/server.cjs` started with `RISU_WORKSPACE_ROOT` set. Every row is
 * a new rule: the base has no workspace root, so a row's red evidence is a named
 * mutant of the new code, not a pre-fix run. Rows that need POSIX permissions
 * skip on Windows and are proved by Linux CI.
 */
import { createRequire } from 'node:module'
import nodePath from 'node:path'
import { chmodSync, existsSync, mkdirSync, readdirSync, symlinkSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { startNodeServer, type NodeServerFixture } from './nodeServerFixture'

type PathApi = typeof nodePath.posix
interface RootArguments {
    root: string
    savePath: string
    distPath: string
    codeDir: string
    platform: string
    path: PathApi
    realpath: (target: string) => string
    lstat: (target: string) => unknown
}
type Verdict = { ok: true } | { ok: false, rule: string, cause: string }

const requireCjs = createRequire(import.meta.url)
const { checkWorkspaceRoot, prepareWorkspaceRoot } = requireCjs('../../../../server/node/workspaceState.cjs') as {
    checkWorkspaceRoot(options: RootArguments): Verdict
    prepareWorkspaceRoot(options: Record<string, unknown>): { ok: true, realRoot: string } | { ok: false }
}
const CODE_DIR = fileURLToPath(new URL('../../../../server/node', import.meta.url))

function fsError(code: string): Error {
    return Object.assign(new Error(code), { code })
}

// ---- checkWorkspaceRoot table ----

interface Win32Seam {
    map: Record<string, string>
    throws: Record<string, Error>
    links: string[]
}

function win32Key(target: string): string {
    const lowered = target.toLowerCase()
    const trimmed = lowered.replace(/[\\/]+$/, '')
    return /^[a-z]:$/.test(trimmed) ? `${trimmed}\\` : trimmed
}

function baseWin32(): Win32Seam {
    return {
        map: {
            'c:\\': 'C:\\',
            'd:\\': 'D:\\',
            'e:\\': 'E:\\',
            'c:\\risu': 'C:\\Risu',
            'c:\\risu\\save': 'C:\\Risu\\save',
            'c:\\risu\\server': 'C:\\Risu\\server',
            'c:\\risu\\server\\node': 'C:\\Risu\\server\\node',
        },
        throws: {},
        links: [],
    }
}

function check(seam: Win32Seam, root: string, over: Partial<RootArguments> = {}): Verdict {
    return checkWorkspaceRoot({
        root,
        savePath: 'c:\\risu\\save',
        distPath: 'c:\\risu\\dist',
        codeDir: 'c:\\risu\\server\\node',
        platform: 'win32',
        path: nodePath.win32,
        realpath: (target) => {
            const key = win32Key(target)
            if (seam.throws[key] !== undefined) {
                throw seam.throws[key]
            }
            const answer = seam.map[key]
            if (answer === undefined) {
                throw fsError('ENOENT')
            }
            return answer
        },
        lstat: (target) => {
            if (seam.links.includes(win32Key(target))) {
                return {}
            }
            throw fsError('ENOENT')
        },
        ...over,
    })
}

function expectRule(verdict: Verdict, rule: string | null): void {
    if (rule === null) {
        expect(verdict).toEqual({ ok: true })
    } else {
        expect(verdict).toMatchObject({ ok: false, rule })
    }
}

describe('W1-T15 checkWorkspaceRoot', () => {
    test.each([
        ['c:\\RISU\\save\\__exports', 'inside-save'],
        ['C:\\risu\\SAVE', 'inside-save'],
        ['c:\\risu', 'save'],
        ['C:\\Risu\\DIST\\x', 'dist'],
        ['c:\\risu\\save\\__workspaces\\sub', 'inside-save'],
        ['c:\\risu\\save\\__workspaces', null],
        ['c:\\risu\\save2\\ws', null],
        // A missing dist resolves through its parent.
        ['c:\\risu\\dist\\x', 'dist'],
    ])('design row %s', (root, rule) => {
        expectRule(check(baseWin32(), root), rule)
    })

    test('a filesystem root above the save directory is refused as save', () => {
        const seam = baseWin32()
        Object.assign(seam.map, { 'd:\\risu': 'D:\\Risu', 'd:\\risu\\save': 'D:\\Risu\\save', 'd:\\risu\\server': 'D:\\Risu\\server', 'd:\\risu\\server\\node': 'D:\\Risu\\server\\node' })
        const over = { savePath: 'd:\\risu\\save', distPath: 'd:\\risu\\dist', codeDir: 'd:\\risu\\server\\node' }
        expectRule(check(seam, 'D:\\', over), 'save')
    })

    test('L-S: a save directory reached through a link to another drive', () => {
        const seam = baseWin32()
        Object.assign(seam.map, { 'c:\\risu\\save': 'E:\\data\\save', 'e:\\data': 'E:\\data', 'e:\\data\\save': 'E:\\data\\save' })
        expectRule(check(seam, 'E:\\data\\save\\__exports'), 'inside-save')
        expectRule(check(seam, 'c:\\risu\\save\\__exports'), 'inside-save')
        expectRule(check(seam, 'E:\\data'), 'save')
        expectRule(check(seam, 'E:\\data\\save\\__workspaces'), null)
    })

    test('L-D: a dist directory reached through a link to another drive', () => {
        const seam = baseWin32()
        Object.assign(seam.map, { 'c:\\risu\\dist': 'E:\\build\\dist', 'e:\\build': 'E:\\build', 'e:\\build\\dist': 'E:\\build\\dist' })
        expectRule(check(seam, 'E:\\build\\dist\\x'), 'dist')
        expectRule(check(seam, 'E:\\build\\dist'), 'dist')
        expectRule(check(seam, 'E:\\build'), 'dist')
        expectRule(check(seam, 'E:\\build2'), null)
    })

    test('L-C: a code directory reached through a link to another drive', () => {
        const seam = baseWin32()
        Object.assign(seam.map, { 'c:\\risu\\server\\node': 'E:\\code\\node', 'e:\\code': 'E:\\code', 'e:\\code\\node': 'E:\\code\\node' })
        expectRule(check(seam, 'E:\\code'), 'code')
        expectRule(check(seam, 'E:\\code\\node\\x'), 'code')
        expectRule(check(seam, 'E:\\code\\node'), 'code')
        expectRule(check(seam, 'E:\\codex'), null)
    })

    test('a trailing separator is trimmed from a path the filesystem echoes with one', () => {
        const seam = baseWin32()
        seam.map['c:\\risu\\save\\__workspaces'] = 'C:\\Risu\\save\\__workspaces\\'
        expectRule(check(seam, 'c:\\risu\\save\\__workspaces\\'), null)
    })

    test('an error on the root itself refuses it; its resolvable ancestors do not', () => {
        const seam = baseWin32()
        seam.map['e:\\locked'] = 'E:\\locked'
        seam.throws['e:\\locked\\ws'] = fsError('EACCES')
        seam.throws['e:\\locked\\isdir'] = fsError('EISDIR')
        expectRule(check(seam, 'E:\\locked\\ws'), 'resolve')
        expectRule(check(seam, 'E:\\locked\\isdir'), 'resolve')
        expectRule(check(seam, 'E:\\locked\\free'), null)
    })

    test('a dangling link refuses, as the root and as an intermediate component', () => {
        const seam = baseWin32()
        seam.map['e:\\locked'] = 'E:\\locked'
        seam.links.push('e:\\locked\\dang', 'e:\\lnk')
        expectRule(check(seam, 'E:\\locked\\dang'), 'resolve')
        expectRule(check(seam, 'E:\\lnk\\ws'), 'resolve')
    })

    test('a resolution error with no code is a refusal, never a throw', () => {
        const seam = baseWin32()
        seam.throws['e:\\plain'] = new Error('boom')
        expect(() => check(seam, 'E:\\plain')).not.toThrow()
        expectRule(check(seam, 'E:\\plain'), 'resolve')
    })

    test('linux compares exactly, and the filesystem root is refused', () => {
        const over: Partial<RootArguments> = { savePath: '/Risu/save', distPath: '/Risu/dist', codeDir: '/Risu/server/node', platform: 'linux', path: nodePath.posix, realpath: (target) => target, lstat: () => { throw fsError('ENOENT') } }
        const verdict = (root: string) => check(baseWin32(), root, over)
        expectRule(verdict('/Risu/SAVE/x'), null)
        expectRule(verdict('/Risu/save/__exports'), 'inside-save')
        expectRule(verdict('/'), 'save')
    })
})

// ---- prepareWorkspaceRoot ----

interface Recording {
    calls: string[]
    logs: string[]
    options: Record<string, unknown>
}

function recording(over: Record<string, unknown> = {}, realpathFor: (target: string, calls: string[]) => string = (target) => target): Recording {
    const calls: string[] = []
    const logs: string[] = []
    const options: Record<string, unknown> = {
        root: '/ws/root',
        savePath: '/Risu/save',
        distPath: '/Risu/dist',
        codeDir: '/Risu/server/node',
        platform: 'linux',
        path: nodePath.posix,
        realpath: (target: string) => realpathFor(target, calls),
        lstat: () => { throw fsError('ENOENT') },
        mkdirSync: (target: string) => { calls.push(`mkdir:${target}`) },
        openSync: (target: string, flag: string) => { calls.push(`open:${flag}:${target}`); return 7 },
        closeSync: () => { calls.push('close') },
        unlinkSync: (target: string) => { calls.push(`unlink:${target}`) },
        randomBytes: () => Buffer.from('0123456789abcdef', 'hex'),
        log: (line: string) => { logs.push(line) },
        ...over,
    }
    return { calls, logs, options }
}

describe('W1b-P prepareWorkspaceRoot', () => {
    test('a refusal before mkdir creates nothing and logs one line that says to restart', () => {
        const run = recording({ root: '/Risu/save' })
        expect(prepareWorkspaceRoot(run.options)).toEqual({ ok: false })
        expect(run.calls.filter((call) => call.startsWith('mkdir'))).toEqual([])
        expect(run.logs).toHaveLength(1)
        expect(run.logs[0]).toContain('restart')
        expect(run.logs[0]).toContain('inside-save')
    })

    test('a pass runs mkdir, then the probe: open wx, close, unlink', () => {
        const run = recording({}, (target) => target === '/ws/root' ? '/ws/real' : target)
        expect(prepareWorkspaceRoot(run.options)).toEqual({ ok: true, realRoot: '/ws/real' })
        expect(run.calls).toEqual(['mkdir:/ws/root', 'open:wx:/ws/real/.rt-probe-0123456789abcdef', 'close', 'unlink:/ws/real/.rt-probe-0123456789abcdef'])
        expect(run.logs).toEqual([])
    })

    test('a root that resolves into the exports directory after mkdir is refused', () => {
        let made = false
        const run = recording({}, (target) => made && target === '/ws/root' ? '/Risu/save/__exports' : target)
        const mkdir = run.options.mkdirSync as (target: string) => void
        run.options.mkdirSync = (target: string) => { mkdir(target); made = true }
        expect(prepareWorkspaceRoot(run.options)).toEqual({ ok: false })
        expect(run.logs[0]).toContain('inside-save')
        expect(run.calls.some((call) => call.startsWith('open'))).toBe(false)
    })

    test('A3: one realpath after mkdir serves the recheck, the probe and the result', () => {
        let made = false
        let afterMkdir = 0
        const run = recording({}, (target) => {
            if (made && target === '/ws/root') {
                afterMkdir += 1
                return afterMkdir === 1 ? '/ws/a' : '/Risu/save/__exports'
            }
            return target
        })
        const mkdir = run.options.mkdirSync as (target: string) => void
        run.options.mkdirSync = (target: string) => { mkdir(target); made = true }
        expect(prepareWorkspaceRoot(run.options)).toEqual({ ok: true, realRoot: '/ws/a' })
        expect(afterMkdir).toBe(1)
        expect(run.calls.some((call) => call.startsWith('open:wx:/ws/a/'))).toBe(true)
    })

    test('A2: a failing seam refuses and never throws', () => {
        const eacces = recording({}, (target) => {
            if (target === '/ws/real') {
                throw fsError('EACCES')
            }
            return target === '/ws/root' ? '/ws/real' : target
        })
        expect(prepareWorkspaceRoot(eacces.options)).toEqual({ ok: false })
        expect(eacces.logs).toHaveLength(1)

        const throwingLog = recording({ root: '/Risu/save', log: () => { throw new Error('sink') } })
        expect(() => prepareWorkspaceRoot(throwingLog.options)).not.toThrow()
        expect(prepareWorkspaceRoot(throwingLog.options)).toEqual({ ok: false })

        const stringMkdir = recording({ mkdirSync: () => { throw 'plain text' } })
        expect(prepareWorkspaceRoot(stringMkdir.options)).toEqual({ ok: false })

        const openFails = recording({ openSync: () => { throw fsError('EACCES') } })
        expect(prepareWorkspaceRoot(openFails.options)).toEqual({ ok: false })
        expect(openFails.logs[0]).toContain('EACCES')

        const unlinkFails = recording({ unlinkSync: () => { throw fsError('EPERM') } })
        expect(prepareWorkspaceRoot(unlinkFails.options)).toEqual({ ok: false })
    })
})

// ---- the real server ----

let fixtures: NodeServerFixture[] = []
let scratch: string[] = []

afterEach(async () => {
    for (const fixture of fixtures) {
        await fixture.stop()
    }
    fixtures = []
    for (const dir of scratch) {
        await rm(dir, { recursive: true, force: true })
    }
    scratch = []
}, 60_000)

async function scratchDir(label: string): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), `risu-ws-${label}-`))
    scratch.push(dir)
    return dir
}

async function startIn(workDir: string, env: Record<string, string> = {}): Promise<NodeServerFixture> {
    const fixture = await startNodeServer({ workDir, env })
    fixtures.push(fixture)
    return fixture
}

async function authed(fixture: NodeServerFixture, path: string): Promise<Record<string, unknown>> {
    const response = await fetch(`${fixture.baseUrl}${path}`, { headers: { 'risu-auth': await fixture.authHeader() } })
    return await response.json() as Record<string, unknown>
}

function refusalLines(fixture: NodeServerFixture): string[] {
    return fixture.output().split(/\r?\n/).filter((line) => line.includes('Workspace root refused'))
}

const DEFAULT_LIMITS_LINE = '[Workspace] Undo limits: 50 changes, 52428800 bytes, 30 days'

async function expectRefused(fixture: NodeServerFixture, rule: string): Promise<void> {
    const caps = await authed(fixture, '/api/caps')
    expect(caps).not.toHaveProperty('workspace')
    expect(caps).not.toHaveProperty('workspaceUndo')
    // The limits are logged whether or not the root is usable; the line can arrive after the ready line.
    await vi.waitFor(() => expect(fixture.output().split(/\r?\n/).filter((line) => line.includes('Undo limits:'))).toEqual([DEFAULT_LIMITS_LINE]), { timeout: 10_000 })
    expect(await authed(fixture, '/api/workspace')).toMatchObject({ root: false })
    const lines = refusalLines(fixture)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain(`(${rule})`)
}

describe('W1-T8 the server refuses forbidden roots', () => {
    test('each forbidden root answers no workspace, one refusal line and creates nothing', async () => {
        const workDir = await scratchDir('t8')
        const save = join(workDir, 'save')
        const created = [join(save, '__x'), join(save, '__workspaces', 'sub'), join(workDir, 'dist', 'x')]
        const rows: [string, string][] = [
            [save, 'inside-save'],
            [workDir, 'save'],
            [join(save, '__exports'), 'inside-save'],
            [join(save, '__x'), 'inside-save'],
            [join(save, '__workspaces', 'sub'), 'inside-save'],
            [join(workDir, 'dist', 'x'), 'dist'],
            [CODE_DIR, 'code'],
            [nodePath.dirname(CODE_DIR), 'code'],
        ]
        const fixture = await startIn(workDir, { RISU_WORKSPACE_ROOT: rows[0][0] })
        for (const [root, rule] of rows) {
            await fixture.restart({ env: { RISU_WORKSPACE_ROOT: root } })
            await expectRefused(fixture, rule)
        }
        for (const target of created) {
            expect(existsSync(target)).toBe(false)
        }
    }, 120_000)

    test('the default root and a relative root pass and leave no probe file', async () => {
        const workDir = await scratchDir('t8-pass')
        const fixture = await startIn(workDir)
        expect(await authed(fixture, '/api/caps')).toMatchObject({ workspace: 1 })
        await fixture.restart({ env: { RISU_WORKSPACE_ROOT: 'ws' } })
        expect(await authed(fixture, '/api/caps')).toMatchObject({ workspace: 1 })
        expect(existsSync(join(workDir, 'ws'))).toBe(true)
        expect(readdirSync(join(workDir, 'ws')).filter((name) => name.startsWith('.rt-probe-'))).toEqual([])
        expect(readdirSync(join(workDir, 'save', '__workspaces')).filter((name) => name.startsWith('.rt-probe-'))).toEqual([])
    }, 60_000)

    test('a save directory that is a link refuses both spellings of its exports directory', async () => {
        const workDir = await scratchDir('t8-save')
        const target = await scratchDir('t8-save-target')
        symlinkSync(target, join(workDir, 'save'), 'junction')
        const fixture = await startIn(workDir, { RISU_WORKSPACE_ROOT: join(target, '__exports') })
        await expectRefused(fixture, 'inside-save')
        await fixture.restart({ env: { RISU_WORKSPACE_ROOT: join(workDir, 'save', '__exports') } })
        await expectRefused(fixture, 'inside-save')
        await fixture.restart({ env: { RISU_WORKSPACE_ROOT: '' } })
        expect(await authed(fixture, '/api/caps')).toMatchObject({ workspace: 1 })
    }, 90_000)

    test('W1-T8d a dist directory that is a link refuses a root under its target', async () => {
        const workDir = await scratchDir('t8d')
        const target = await scratchDir('t8d-target')
        const other = await scratchDir('t8d-other')
        symlinkSync(target, join(workDir, 'dist'), 'junction')
        const fixture = await startIn(workDir, { RISU_WORKSPACE_ROOT: join(target, 'x') })
        await expectRefused(fixture, 'dist')
        expect(existsSync(join(target, 'x'))).toBe(false)
        await fixture.restart({ env: { RISU_WORKSPACE_ROOT: join(other, 'ws') } })
        expect(await authed(fixture, '/api/caps')).toMatchObject({ workspace: 1 })
    }, 90_000)

    test.skipIf(process.platform !== 'win32')('W1-T8w a case variant of the working directory is still refused', async () => {
        const workDir = await scratchDir('t8w')
        const upper = workDir.toUpperCase()
        const fixture = await startIn(workDir, { RISU_WORKSPACE_ROOT: `${upper}\\SAVE\\__EXPORTS` })
        await expectRefused(fixture, 'inside-save')
        await fixture.restart({ env: { RISU_WORKSPACE_ROOT: `${upper}\\SAVE\\__WORKSPACES` } })
        expect(await authed(fixture, '/api/caps')).toMatchObject({ workspace: 1 })
    }, 90_000)

    test.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('W1-T8u a root the server cannot write is refused', async () => {
        const workDir = await scratchDir('t8u')
        const readOnly = join(workDir, 'ro')
        mkdirSync(readOnly, { mode: 0o555 })
        chmodSync(readOnly, 0o555)
        const fixture = await startIn(workDir, { RISU_WORKSPACE_ROOT: readOnly })
        expect(await authed(fixture, '/api/caps')).not.toHaveProperty('workspace')
        expect(refusalLines(fixture)).toHaveLength(1)
        chmodSync(readOnly, 0o755)
    }, 60_000)
})
