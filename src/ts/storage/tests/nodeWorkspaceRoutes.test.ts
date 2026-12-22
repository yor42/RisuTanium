// @vitest-environment node
/**
 * The workspace routes of the real `server/node/server.cjs`, over a real child
 * process, and the switch-state writer (`createWorkspaceState`) over an
 * in-memory recording filesystem. Every row is a new rule: the base has no
 * workspace route, so a row's red evidence is a named mutant of the new code.
 * State files come from the writer itself (switch on, then halt), edited only
 * where a row says so.
 */
import { createRequire } from 'node:module'
import nodePath from 'node:path'
import { request } from 'node:http'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { startNodeServer, type NodeServerFixture, type NodeServerOptions } from './nodeServerFixture'
import { FAST_RUNNER_POLL, authedFetch, createKeyPair, loginAndPair, type TestKeyPair } from './nodeScheduleKeys'

interface MutationAnswer {
    ok: boolean
    status?: number
    body?: Record<string, unknown>
    off?: number
}
interface WorkspaceState {
    load(): void
    isOn(id: string): boolean
    bound(): { on: string[], epochs: Record<string, string> }
    switchOn(id: string, ensure: () => Promise<{ ok: boolean, code?: string }>): Promise<MutationAnswer>
    switchOff(id: string): Promise<MutationAnswer>
    dropRow(id: string): Promise<MutationAnswer>
    clearAll(): Promise<MutationAnswer>
}
const requireCjs = createRequire(import.meta.url)
const { createWorkspaceState } = requireCjs('../../../../server/node/workspaceState.cjs') as {
    createWorkspaceState(options: Record<string, unknown>): WorkspaceState
}

const X = 'aaaaaaaa-1111-4111-8111-11111111111a'
const Y = 'bbbbbbbb-2222-4222-8222-22222222222b'
const Z = 'cccccccc-3333-4333-8333-33333333333c'
const STATE_NAME = '__workspace-state.json'
const EPOCH = /^[0-9a-f]{32}$/
const MIB = 1024 * 1024

function fsError(code: string): Error {
    return Object.assign(new Error(code), { code })
}

// ---- in-memory recording filesystem for the state writer ----

const SAVE = nodePath.join(nodePath.sep, 'mem', 'save')
const FILE = nodePath.join(SAVE, STATE_NAME)

function memFs(initial: Record<string, string | Buffer> = {}) {
    const files = new Map<string, Buffer>(Object.entries(initial).map(([name, content]) => [nodePath.join(SAVE, name), Buffer.from(content)]))
    const calls: string[] = []
    const faults = new Map<string, Error>()
    const fds = new Map<number, string>()
    const sizes = new Map<string, number>()
    let nextFd = 10
    const fail = (op: string) => {
        const error = faults.get(op)
        if (error !== undefined) {
            throw error
        }
    }
    const api = {
        statSync(target: string) {
            calls.push('stat')
            fail('stat')
            const bytes = files.get(target)
            if (bytes === undefined) {
                throw fsError('ENOENT')
            }
            return { isFile: () => true, size: sizes.get(target) ?? bytes.length }
        },
        readFileSync(target: string) {
            calls.push('read')
            fail('read')
            const bytes = files.get(target)
            if (bytes === undefined) {
                throw fsError('ENOENT')
            }
            return Buffer.from(bytes)
        },
        readdirSync(dir: string) {
            calls.push('readdir')
            fail('readdir')
            return [...files.keys()].filter((name) => nodePath.dirname(name) === dir).map((name) => nodePath.basename(name))
        },
        unlinkSync(target: string) {
            calls.push('unlink')
            fail('unlink')
            if (!files.delete(target)) {
                throw fsError('ENOENT')
            }
        },
        openSync(target: string, flag: string) {
            const fd = nextFd++
            if (target === SAVE) {
                calls.push('dirOpen')
                fail('dirOpen')
                fds.set(fd, SAVE)
                return fd
            }
            calls.push(`open:${nodePath.basename(target)}`)
            fail('open')
            if (flag === 'wx' && files.has(target)) {
                throw fsError('EEXIST')
            }
            files.set(target, Buffer.alloc(0))
            fds.set(fd, target)
            return fd
        },
        writeSync(fd: number, buffer: Buffer, offset: number, length: number) {
            calls.push('write')
            fail('write')
            const target = fds.get(fd) as string
            files.set(target, Buffer.concat([files.get(target) as Buffer, buffer.subarray(offset, offset + length)]))
            return length
        },
        fsyncSync(fd: number) {
            const op = fds.get(fd) === SAVE ? 'dirFsync' : 'fsync'
            calls.push(op)
            fail(op)
        },
        closeSync() {
            calls.push('close')
        },
        renameSync(from: string, to: string) {
            calls.push('rename')
            fail('rename')
            files.set(to, files.get(from) as Buffer)
            files.delete(from)
        },
    }
    return { api, files, calls, faults, sizes }
}

function makeState(initial: Record<string, string | Buffer> = {}, options: { randomBytes?: (size: number) => Buffer } = {}) {
    const fs = memFs(initial)
    const logs: string[] = []
    const sizesAsked: number[] = []
    let counter = 0
    const state = createWorkspaceState({
        fs: fs.api,
        saveDir: SAVE,
        path: nodePath,
        randomBytes: options.randomBytes ?? ((size: number) => {
            sizesAsked.push(size)
            counter += 1
            return Buffer.alloc(size, counter)
        }),
        now: () => 1234,
        log: (line: string) => { logs.push(line) },
    })
    return { state, fs, logs, sizesAsked }
}

const okEnsure = async () => ({ ok: true })
const writes = (calls: string[]) => calls.filter((call) => call === 'rename').length
const stateText = (fs: ReturnType<typeof memFs>) => fs.files.get(FILE)?.toString('utf8')
const rowsOf = (text: string | undefined): Record<string, Record<string, unknown>> => (JSON.parse(text ?? '{}') as { on: Record<string, Record<string, unknown>> }).on
const GOOD_ROW = { at: 1, epoch: 'a'.repeat(32) }
const goodFile = (extraRows: Record<string, unknown> = {}) => JSON.stringify({ v: 1, on: { [X]: GOOD_ROW, ...extraRows } })

describe('W1b-S1 loading the switch file', () => {
    test('an absent file is empty and ok', async () => {
        const run = makeState()
        run.state.load()
        expect(run.state.bound()).toEqual({ on: [], epochs: {} })
        expect((await run.state.switchOn(X, okEnsure)).ok).toBe(true)
    })

    const unreadable: [string, () => ReturnType<typeof makeState>][] = [
        ['garbage', () => makeState({ [STATE_NAME]: 'garbage' })],
        ['an array', () => makeState({ [STATE_NAME]: '[]' })],
        ['a newer version', () => makeState({ [STATE_NAME]: '{"v":2,"on":{}}' })],
        ['on as an array', () => makeState({ [STATE_NAME]: '{"v":1,"on":[]}' })],
        ['a stat error', () => { const run = makeState({ [STATE_NAME]: goodFile() }); run.fs.faults.set('stat', fsError('EACCES')); return run }],
        ['an oversize stat', () => { const run = makeState({ [STATE_NAME]: goodFile() }); run.fs.sizes.set(FILE, 4 * MIB + 1); return run }],
        ['an oversize read', () => { const run = makeState({ [STATE_NAME]: Buffer.concat([Buffer.from(goodFile()), Buffer.alloc(4 * MIB, 0x20)]) }); run.fs.sizes.set(FILE, 10); return run }],
        ['a read error without a code', () => { const run = makeState({ [STATE_NAME]: goodFile() }); run.fs.faults.set('read', new Error('boom')); return run }],
    ]
    test.each(unreadable)('%s is kept: all off, every mutation refused but dropRow, no write', async (_label, build) => {
        const run = build()
        const before = run.fs.files.get(FILE)?.toString('utf8')
        run.state.load()
        expect(run.state.isOn(X)).toBe(false)
        expect(run.state.bound()).toEqual({ on: [], epochs: {} })
        for (const answer of [await run.state.switchOn(X, okEnsure), await run.state.switchOff(X), await run.state.clearAll()]) {
            expect(answer).toMatchObject({ ok: false, status: 409, body: { code: 'state-unreadable' } })
        }
        expect(await run.state.dropRow(X)).toEqual({ ok: true })
        expect(run.fs.calls.some((call) => call.startsWith('open:') || call === 'rename')).toBe(false)
        expect(run.fs.files.get(FILE)?.toString('utf8')).toBe(before)
    })

    test('an oversize stat never reads the file', () => {
        const run = makeState({ [STATE_NAME]: goodFile() })
        run.fs.sizes.set(FILE, 4 * MIB + 1)
        run.state.load()
        expect(run.fs.calls).not.toContain('read')
    })

    test('E1: a junk key never overrides a written row and is kept', async () => {
        const raw = `{"v":1,"on":{"${X}":true,"${X.toUpperCase()}":{"at":1},"note":"k","__proto__":{"a":1}},"z":2}`
        const run = makeState({ [STATE_NAME]: raw })
        run.state.load()
        expect(run.state.isOn(X)).toBe(false)
        expect(run.state.bound()).toEqual({ on: [], epochs: {} })
        expect((await run.state.switchOn(X, okEnsure)).ok).toBe(true)
        const text = stateText(run.fs) as string
        const on = rowsOf(text)
        expect(on[X]).toEqual({ at: 1234, epoch: run.state.bound().epochs[X] })
        expect(on[X.toUpperCase()]).toEqual({ at: 1 })
        expect(on.note).toBe('k')
        expect(Object.hasOwn(on, '__proto__')).toBe(true)
        expect(Object.getOwnPropertyDescriptor(on, '__proto__')?.value).toEqual({ a: 1 })
        expect((JSON.parse(text) as Record<string, unknown>).z).toBe(2)
        expect(text.split(`"${X}"`)).toHaveLength(2)
        expect((await run.state.switchOn(Y, okEnsure)).ok).toBe(true)
        expect((stateText(run.fs) as string).split(`"${X}"`)).toHaveLength(2)
        const fresh = makeState({ [STATE_NAME]: text })
        fresh.state.load()
        expect(fresh.state.bound().epochs[X]).toBe(run.state.bound().epochs[X])
    })

    test('unknown top-level and row members survive a write', async () => {
        const run = makeState({ [STATE_NAME]: JSON.stringify({ v: 1, on: { [X]: { ...GOOD_ROW, note: 'kept' } }, future: { a: 1 } }) })
        run.state.load()
        await run.state.switchOn(Y, okEnsure)
        const parsed = JSON.parse(stateText(run.fs) as string) as { on: Record<string, Record<string, unknown>>, future: unknown }
        expect(parsed.future).toEqual({ a: 1 })
        expect(parsed.on[X]).toEqual({ ...GOOD_ROW, note: 'kept' })
    })

    test('a throw while loading gives unreadable and never escapes', () => {
        const run = makeState({ [STATE_NAME]: goodFile() })
        run.fs.faults.set('read', new Error('plain'))
        expect(() => run.state.load()).not.toThrow()
        expect(run.state.isOn(X)).toBe(false)
    })
})

describe('W1b-S2 writing the switch file', () => {
    test('order: temp wx, write, fsync, close, rename, then the directory sync', async () => {
        const run = makeState()
        run.state.load()
        run.fs.calls.length = 0
        await run.state.switchOn(X, okEnsure)
        expect(run.fs.calls[0]).toMatch(/^open:__workspace-state\.json\.tmp-[0-9a-f]{16}$/)
        expect(run.fs.calls.slice(1)).toEqual(['write', 'fsync', 'close', 'rename', 'dirOpen', 'dirFsync', 'close'])
    })

    test.each(['open', 'write', 'fsync', 'rename'])('a %s failure answers 500, leaves the old file byte-equal and no temp, and memory unchanged', async (op) => {
        const run = makeState({ [STATE_NAME]: goodFile() })
        run.state.load()
        const before = stateText(run.fs)
        run.fs.faults.set(op, fsError('EIO'))
        expect(await run.state.switchOn(Y, okEnsure)).toMatchObject({ ok: false, status: 500, body: { code: 'workspace-state-write-failed' } })
        expect(run.state.isOn(Y)).toBe(false)
        expect(await run.state.switchOff(X)).toMatchObject({ ok: false, status: 500 })
        expect(run.state.isOn(X)).toBe(true)
        expect(run.state.bound().epochs[X]).toBe(GOOD_ROW.epoch)
        expect(stateText(run.fs)).toBe(before)
        expect([...run.fs.files.keys()].filter((name) => name.includes('.tmp-'))).toEqual([])
    })

    test('a directory sync failure is logged and the write still answers ok', async () => {
        const run = makeState()
        run.state.load()
        run.fs.faults.set('dirFsync', fsError('EIO'))
        expect((await run.state.switchOn(X, okEnsure)).ok).toBe(true)
        expect((await run.state.switchOn(Y, okEnsure)).ok).toBe(true)
        expect(run.logs).toHaveLength(2)
        expect(run.state.isOn(X)).toBe(true)
    })

    test('A5: an unsupported directory sync is logged once', async () => {
        const run = makeState()
        run.state.load()
        run.fs.faults.set('dirOpen', fsError('EPERM'))
        expect((await run.state.switchOn(X, okEnsure)).ok).toBe(true)
        expect((await run.state.switchOn(Y, okEnsure)).ok).toBe(true)
        expect(run.logs).toHaveLength(1)
    })
})

describe('W1b-S3 serialised mutations', () => {
    test('an on then an off queued behind a gated ensure end off, in call order', async () => {
        const run = makeState()
        run.state.load()
        let release: () => void = () => undefined
        const gate = new Promise<void>((resolve) => { release = resolve })
        const on = run.state.switchOn(X, async () => { await gate; return { ok: true } })
        const off = run.state.switchOff(X)
        release()
        await on
        await off
        expect(run.state.isOn(X)).toBe(false)
        expect(writes(run.fs.calls)).toBe(2)
        expect(rowsOf(stateText(run.fs))).toEqual({})
    })

    test('an ensure refusal answers 409 with its code and writes nothing', async () => {
        const run = makeState()
        run.state.load()
        const answer = await run.state.switchOn(X, async () => ({ ok: false, code: 'read-only' }))
        expect(answer).toMatchObject({ ok: false, status: 409, body: { ok: false, code: 'read-only' } })
        expect(writes(run.fs.calls)).toBe(0)
    })

    test('A4: an ensure that rejects answers 500 for that call and the next call still runs', async () => {
        const run = makeState()
        run.state.load()
        const answer = await run.state.switchOn(X, () => Promise.reject(new TypeError('bad')))
        expect(answer).toMatchObject({ ok: false, status: 500, body: { ok: false, code: 'workspace-io' } })
        expect(run.state.isOn(X)).toBe(false)
        expect(run.logs).toHaveLength(1)
        expect((await run.state.switchOn(Y, okEnsure)).ok).toBe(true)
        expect(writes(run.fs.calls)).toBe(1)
    })
})

describe('W1b-S4 and W1b-S5', () => {
    test('dropRow, switchOff and clearAll with nothing to remove open no file', async () => {
        const run = makeState({ [STATE_NAME]: `{"v":1,"on":{"${Y}":true}}` })
        run.state.load()
        run.fs.calls.length = 0
        expect(await run.state.dropRow(X)).toEqual({ ok: true })
        expect(await run.state.switchOff(X)).toEqual({ ok: true })
        expect(await run.state.dropRow(Y)).toEqual({ ok: true })
        expect(run.fs.calls.some((call) => call.startsWith('open:'))).toBe(false)
        const empty = makeState()
        empty.state.load()
        empty.fs.calls.length = 0
        expect((await empty.state.clearAll()).ok).toBe(true)
        expect(empty.fs.calls.some((call) => call.startsWith('open:'))).toBe(false)
    })

    test('load removes only the exact temp shape', () => {
        const run = makeState({
            [STATE_NAME]: goodFile(),
            [`${STATE_NAME}.tmp-0123456789abcdef`]: '{}',
            [`${STATE_NAME}.tmp-x`]: '{}',
            __other: 'keep',
        })
        run.state.load()
        const names = [...run.fs.files.keys()].map((name) => nodePath.basename(name)).sort()
        expect(names).toEqual([STATE_NAME, `${STATE_NAME}.tmp-x`, '__other'].sort())
    })

    test('a crash between temp and rename leaves the old file in force', () => {
        const run = makeState({
            [STATE_NAME]: goodFile(),
            [`${STATE_NAME}.tmp-0123456789abcdef`]: JSON.stringify({ v: 1, on: { [Y]: GOOD_ROW } }),
        })
        run.state.load()
        expect(run.state.isOn(X)).toBe(true)
        expect(run.state.isOn(Y)).toBe(false)
        expect([...run.fs.files.keys()].some((name) => name.includes('.tmp-'))).toBe(false)
    })

    test('A2: a sweep error does not change the mode and is logged once', () => {
        const run = makeState({ [STATE_NAME]: goodFile() })
        run.fs.faults.set('readdir', fsError('EACCES'))
        expect(() => run.state.load()).not.toThrow()
        expect(run.state.isOn(X)).toBe(true)
        expect(run.logs).toHaveLength(1)
    })
})

describe('W1-T17u epochs', () => {
    test('a turn-on mints 16 random bytes as 32 hex and an on-to-on keeps it without a write', async () => {
        const run = makeState()
        run.state.load()
        await run.state.switchOn(X, okEnsure)
        expect(run.sizesAsked).toContain(16)
        const epoch = run.state.bound().epochs[X]
        expect(epoch).toMatch(EPOCH)
        const before = writes(run.fs.calls)
        await run.state.switchOn(X, okEnsure)
        expect(writes(run.fs.calls)).toBe(before)
        expect(run.state.bound().epochs[X]).toBe(epoch)
    })

    test('a row without a valid epoch mints one on a turn-on', async () => {
        const run = makeState({ [STATE_NAME]: JSON.stringify({ v: 1, on: { [X]: { at: 5, epoch: 'short' } } }) })
        run.fs.faults.set('rename', fsError('EIO'))
        run.state.load()
        run.fs.faults.delete('rename')
        expect(run.state.bound()).toEqual({ on: [X], epochs: {} })
        await run.state.switchOn(X, okEnsure)
        expect(run.state.bound().epochs[X]).toMatch(EPOCH)
        expect(rowsOf(stateText(run.fs))[X].at).toBe(5)
    })

    test('off, dropRow and clearAll drop the epoch; a new turn-on gets a different one', async () => {
        const run = makeState()
        run.state.load()
        await run.state.switchOn(X, okEnsure)
        const first = run.state.bound().epochs[X]
        await run.state.switchOff(X)
        expect(run.state.bound().epochs).toEqual({})
        await run.state.switchOn(X, okEnsure)
        expect(run.state.bound().epochs[X]).not.toBe(first)
        await run.state.dropRow(X)
        expect(run.state.bound().epochs).toEqual({})
        await run.state.switchOn(X, okEnsure)
        await run.state.switchOn(Y, okEnsure)
        expect(await run.state.clearAll()).toEqual({ ok: true, off: 2 })
        expect(run.state.bound()).toEqual({ on: [], epochs: {} })
        expect(rowsOf(stateText(run.fs))).toEqual({})
    })

    test('the load mints for every row lacking one in one write', () => {
        const run = makeState({ [STATE_NAME]: JSON.stringify({ v: 1, on: { [X]: { at: 1 }, [Y]: { at: 2 } } }) })
        run.state.load()
        expect(writes(run.fs.calls)).toBe(1)
        const bound = run.state.bound()
        expect(Object.keys(bound.epochs).sort()).toEqual([X, Y])
        expect(bound.epochs[X]).not.toBe(bound.epochs[Y])
    })

    test('a failed load mint keeps the rows without epochs, logs once, and the next turn-on or start mints', async () => {
        const initial = { [STATE_NAME]: JSON.stringify({ v: 1, on: { [X]: { at: 1 } } }) }
        const run = makeState(initial)
        run.fs.faults.set('rename', fsError('EIO'))
        run.state.load()
        expect(run.state.bound()).toEqual({ on: [X], epochs: {} })
        expect(run.logs.filter((line) => line.includes('epochs'))).toHaveLength(1)
        run.fs.faults.delete('rename')
        await run.state.switchOn(X, okEnsure)
        expect(run.state.bound().epochs[X]).toMatch(EPOCH)
        const next = makeState(initial)
        next.state.load()
        expect(next.state.bound().epochs[X]).toMatch(EPOCH)
    })

    test('an unreadable or newer file gets no mint', () => {
        const run = makeState({ [STATE_NAME]: '{"v":2,"on":{}}' })
        run.state.load()
        expect(writes(run.fs.calls)).toBe(0)
    })

    test('the epochs answer is never ahead of its write', async () => {
        const run = makeState()
        run.state.load()
        run.fs.faults.set('rename', fsError('EIO'))
        await run.state.switchOn(X, okEnsure)
        expect(run.state.bound()).toEqual({ on: [], epochs: {} })
    })
})

// ---- the real server ----

let fixtures: NodeServerFixture[] = []

afterEach(async () => {
    for (const fixture of fixtures) {
        await fixture.stop()
    }
    fixtures = []
}, 60_000)

async function start(options: NodeServerOptions = {}): Promise<NodeServerFixture> {
    const fixture = await startNodeServer(options)
    fixtures.push(fixture)
    return fixture
}

const ws = (id: string) => `node-workspace:${id}`
const rootOf = (fixture: NodeServerFixture) => join(fixture.saveDir, '__workspaces')

interface Reply {
    status: number
    json: Record<string, unknown>
    headers: Headers
}

async function api(fixture: NodeServerFixture, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> {
    const response = await fetch(`${fixture.baseUrl}${path}`, {
        method,
        headers: { 'risu-auth': await fixture.authHeader(), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    })
    const text = await response.text()
    let json: Record<string, unknown> = {}
    try {
        json = JSON.parse(text) as Record<string, unknown>
    } catch {
        // not JSON
    }
    return { status: response.status, json, headers: response.headers }
}

const turn = (fixture: NodeServerFixture, id: string, on: boolean) => api(fixture, 'PUT', `/api/workspace/${id}/switch`, { on })
const fsCall = (fixture: NodeServerFixture, op: string, body: Record<string, unknown>) => api(fixture, 'POST', `/api/workspace/fs/${op}`, body)
const hashOf = (text: string) => createHash('sha256').update(text).digest('hex')
const tmpName = () => `.rt-${randomBytes(8).toString('hex')}.tmp`

async function writeFileTo(fixture: NodeServerFixture, id: string, rel: string, text: string, expectPreHash = 'absent', extra: Record<string, unknown> = {}): Promise<Response> {
    const bytes = Buffer.from(text)
    const args = { root: ws(id), rel, expectPreHash, tmp: tmpName(), size: bytes.length, ...extra }
    return fetch(`${fixture.baseUrl}/api/workspace/fs/write`, {
        method: 'POST',
        headers: { 'risu-auth': await fixture.authHeader(), 'x-risu-folder-args': encodeURIComponent(JSON.stringify(args)) },
        body: bytes,
    })
}

describe('W1b-W the wire', () => {
    test('every fs operation round-trips with the desktop keys', async () => {
        const fixture = await start()
        expect((await turn(fixture, X, true)).status).toBe(200)
        const created = await writeFileTo(fixture, X, 'a.txt', 'hello')
        expect(created.status).toBe(200)
        expect(readFileSync(join(rootOf(fixture), X, 'a.txt'), 'utf8')).toBe('hello')
        const hashed = await fsCall(fixture, 'hash', { root: ws(X), rel: 'a.txt' })
        expect(hashed.json).toMatchObject({ ok: true, hash: hashOf('hello'), size: 5 })
        const replaced = await writeFileTo(fixture, X, 'a.txt', 'world!', hashOf('hello'))
        expect(replaced.status).toBe(200)
        expect(readFileSync(join(rootOf(fixture), X, 'a.txt'), 'utf8')).toBe('world!')
        expect((await fsCall(fixture, 'check', { root: ws(X) })).json).toMatchObject({ ok: true })
        const listed = await fsCall(fixture, 'list', { root: ws(X), dir: '', cap: 100 })
        expect(listed.json.entries).toHaveLength(1)
        const walked = await fsCall(fixture, 'walk', { root: ws(X), prefix: '', caps: { maxFiles: 20000, maxBytes: 2 ** 40, ms: 60000 } })
        expect(walked.status).toBe(200)
        expect(walked.json.files).toHaveLength(1)
        const frame = await fetch(`${fixture.baseUrl}/api/workspace/fs/read-many`, {
            method: 'POST',
            headers: { 'risu-auth': await fixture.authHeader(), 'content-type': 'application/json' },
            body: JSON.stringify({ root: ws(X), rels: ['a.txt'], options: { perFile: 1000, total: 10000 } }),
        })
        expect(frame.status).toBe(200)
        expect(frame.headers.get('content-type')).toContain('application/octet-stream')
        expect(Buffer.from(await frame.arrayBuffer()).includes(Buffer.from('world!'))).toBe(true)
        const hashAfter = await fsCall(fixture, 'hash', { root: ws(X), rel: 'a.txt' })
        const token = randomBytes(8).toString('hex')
        const moved = await fsCall(fixture, 'move', { root: ws(X), from: 'a.txt', to: 'b.txt', expectPreHash: hashAfter.json.hash, token })
        expect(moved.status).toBe(200)
        const deleted = await fsCall(fixture, 'delete', { root: ws(X), rel: 'b.txt', expectPreHash: hashOf('world!'), token })
        expect(deleted.status).toBe(200)
        const tmp = tmpName()
        const removed = await fsCall(fixture, 'remove-temp', { root: ws(X), dir: '', tmp, token })
        expect(removed.status).toBe(200)
    }, 60_000)

    test('the status map: a bad root is 400, an engine invalid is 400, a refusal is 409 with its code', async () => {
        const fixture = await start()
        expect((await fsCall(fixture, 'check', { root: 'node-workspace:NOPE' })).status).toBe(400)
        expect((await fsCall(fixture, 'check', {})).json).toEqual({ ok: false, code: 'invalid' })
        expect((await fsCall(fixture, 'list', { root: ws(X), dir: '../x', cap: 1 })).status).toBe(400)
        const notOn = await fsCall(fixture, 'check', { root: ws(X) })
        expect(notOn.status).toBe(409)
        expect(notOn.json).toEqual({ ok: false, code: 'not-consented' })
    })

    test('a write needs no content type, and a size that differs from the body is 400', async () => {
        const fixture = await start()
        await turn(fixture, X, true)
        expect((await writeFileTo(fixture, X, 'n.txt', 'abc')).status).toBe(200)
        expect((await writeFileTo(fixture, X, 'm.txt', 'abc', 'absent', { size: 99 })).status).toBe(400)
    })

    test('W1b-A a write without credentials is refused before its body is read', async () => {
        const fixture = await start()
        const status = await new Promise<number>((resolve, reject) => {
            const url = new URL(`${fixture.baseUrl}/api/workspace/fs/write`)
            const req = request({ hostname: url.hostname, port: url.port, path: url.pathname, method: 'POST', headers: { 'content-length': String(50 * MIB), 'x-risu-folder-args': '%7B%7D' } }, (res) => {
                resolve(res.statusCode ?? 0)
                req.destroy()
            })
            req.on('error', (error) => { if ((error as NodeJS.ErrnoException).code !== 'ECONNRESET') { reject(error) } })
            req.write(Buffer.alloc(1024))
        })
        expect([400, 401, 403]).toContain(status)
    })

    test('W1b-B the switch and delete routes check their input; GET is not cached', async () => {
        const fixture = await start()
        expect((await api(fixture, 'PUT', `/api/workspace/${X}/switch`, { on: 'yes' })).status).toBe(400)
        expect((await turn(fixture, X.toUpperCase(), true)).status).toBe(400)
        expect((await api(fixture, 'DELETE', `/api/workspace/${X.toUpperCase()}`)).status).toBe(400)
        const reply = await api(fixture, 'GET', '/api/workspace')
        expect(reply.headers.get('cache-control')).toBe('no-store')
    })
})

describe('W1-T5r and W1-T6r to W1-T9r', () => {
    test('the file cap answers workspace-full and the GET carries the caps', async () => {
        const fixture = await start({ env: { RISU_WORKSPACE_MAX_FILES: '2', RISU_WORKSPACE_MAX_BYTES: '4096' } })
        await turn(fixture, X, true)
        expect((await writeFileTo(fixture, X, 'a.txt', '1')).status).toBe(200)
        expect((await writeFileTo(fixture, X, 'b.txt', '2')).status).toBe(200)
        const third = await writeFileTo(fixture, X, 'c.txt', '3')
        expect(third.status).toBe(409)
        expect(await third.json()).toEqual({ ok: false, code: 'workspace-full' })
        expect((await api(fixture, 'GET', '/api/workspace')).json).toMatchObject({ root: true, maxFiles: 2, maxBytes: 4096 })
    })

    test('a turn-on creates the folder; a turn-off keeps its files; the GET lists both states', async () => {
        const fixture = await start()
        expect((await turn(fixture, X, true)).json).toEqual({ ok: true, on: true })
        expect(existsSync(join(rootOf(fixture), X))).toBe(true)
        await writeFileTo(fixture, X, 'a.txt', 'keep')
        expect((await turn(fixture, X, false)).json).toEqual({ ok: true, on: false })
        expect(readFileSync(join(rootOf(fixture), X, 'a.txt'), 'utf8')).toBe('keep')
        expect((await api(fixture, 'GET', '/api/workspace')).json).toMatchObject({ root: true, folders: [{ id: X, on: false, files: 1, bytes: 4 }] })
    })

    test('P-8 an on id whose folder was removed by hand is still listed on with zero counts', async () => {
        const fixture = await start()
        await turn(fixture, X, true)
        rmSync(join(rootOf(fixture), X), { recursive: true, force: true })
        expect((await api(fixture, 'GET', '/api/workspace')).json).toMatchObject({ root: true, folders: [{ id: X, on: true, files: 0, bytes: 0 }] })
    })

    test('P-9 deleting an id whose folder never existed answers 200 with folder removed', async () => {
        const fixture = await start()
        const deleted = await api(fixture, 'DELETE', `/api/workspace/${Z}`)
        expect(deleted.status).toBe(200)
        expect(deleted.json).toEqual({ ok: true, folder: 'removed' })
    })

    test.each(['garbage', 'v2'])('a %s state file is kept: switches and restore answer 409, a delete still removes the folder', async (kind) => {
        const fixture = await start()
        await turn(fixture, X, true)
        await writeFileTo(fixture, X, 'a.txt', 'data')
        await fixture.halt()
        const statePath = join(fixture.saveDir, STATE_NAME)
        const text = kind === 'garbage' ? 'not json at all' : JSON.stringify({ ...(JSON.parse(readFileSync(statePath, 'utf8')) as Record<string, unknown>), v: 2 })
        writeFileSync(statePath, text)
        await fixture.restart()
        expect((await turn(fixture, X, true)).json).toMatchObject({ ok: false, code: 'state-unreadable' })
        expect((await turn(fixture, X, false)).status).toBe(409)
        expect((await api(fixture, 'POST', '/api/workspace/restore-clear')).status).toBe(409)
        expect((await api(fixture, 'GET', '/api/workspace')).json).toMatchObject({ folders: [{ id: X, on: false }] })
        const deleted = await api(fixture, 'DELETE', `/api/workspace/${X}`)
        expect(deleted.status).toBe(200)
        expect(deleted.json).toMatchObject({ folder: 'removed' })
        expect(readFileSync(statePath, 'utf8')).toBe(text)
    }, 60_000)

    test('restore-clear turns everything off and touches no file', async () => {
        const fixture = await start()
        await turn(fixture, X, true)
        await turn(fixture, Y, true)
        await writeFileTo(fixture, X, 'a.txt', 'x1')
        await writeFileTo(fixture, Y, 'b.txt', 'y1')
        expect((await api(fixture, 'POST', '/api/workspace/restore-clear')).json).toMatchObject({ ok: true, off: 2 })
        expect(readFileSync(join(rootOf(fixture), X, 'a.txt'), 'utf8')).toBe('x1')
        expect(readFileSync(join(rootOf(fixture), Y, 'b.txt'), 'utf8')).toBe('y1')
        const folders = (await api(fixture, 'GET', '/api/workspace')).json.folders as { on: boolean }[]
        expect(folders.every((folder) => !folder.on)).toBe(true)
        const statePath = join(fixture.saveDir, STATE_NAME)
        const stateBytes = readFileSync(statePath)
        expect((await api(fixture, 'POST', '/api/workspace/restore-clear')).json).toMatchObject({ off: 0 })
        expect(readFileSync(statePath).equals(stateBytes)).toBe(true)
    })

    test('the start sweep removes interrupted trash and write temps only', async () => {
        const fixture = await start()
        await turn(fixture, X, true)
        await fixture.halt()
        const root = rootOf(fixture)
        const trash = join(root, `.trash-${Y}-0123456789abcdef`)
        mkdirSync(trash)
        writeFileSync(join(trash, 'f'), 'x')
        const temp = join(root, X, '.rt-0123456789abcdef.tmp')
        writeFileSync(temp, 'x')
        writeFileSync(join(root, 'notes.txt'), 'keep')
        await fixture.restart()
        expect(existsSync(trash)).toBe(false)
        expect(existsSync(temp)).toBe(false)
        expect(readFileSync(join(root, 'notes.txt'), 'utf8')).toBe('keep')
    })

    test('W1-T11 key routes never name the workspace root or the state file', async () => {
        const fixture = await start()
        await turn(fixture, X, true)
        for (const path of ['/api/list', '/api/list-prefix?prefix=']) {
            const reply = await api(fixture, 'GET', path)
            expect(JSON.stringify(reply.json)).not.toContain('workspace')
        }
    })
})

describe('W1-T10 runner key', () => {
    test('the runner reaches fs/bound, fs/check and fs/list only', async () => {
        const fixture = await start({ env: FAST_RUNNER_POLL })
        const runner: TestKeyPair = await createKeyPair()
        await loginAndPair(fixture.baseUrl, fixture.saveDir, runner)
        await turn(fixture, X, true)
        const asRunner = (method: string, path: string, body?: unknown) => authedFetch(fixture.baseUrl, runner, method, path, body)
        const bound = await asRunner('POST', '/api/workspace/fs/bound', {})
        expect(bound.status).toBe(200)
        expect(((await bound.json()) as { epochs: Record<string, string> }).epochs[X]).toMatch(EPOCH)
        expect((await asRunner('POST', '/api/workspace/fs/check', { root: ws(X) })).status).toBe(200)
        expect((await asRunner('POST', '/api/workspace/fs/list', { root: ws(X), dir: '', cap: 10 })).status).toBe(200)
        for (const [method, path, body] of [
            ['GET', '/api/workspace', undefined],
            ['PUT', `/api/workspace/${X}/switch`, { on: false }],
            ['DELETE', `/api/workspace/${X}`, undefined],
            ['POST', '/api/workspace/restore-clear', undefined],
        ] as const) {
            const reply = await asRunner(method, path, body)
            expect(reply.status, `${method} ${path}`).toBe(403)
            expect(((await reply.json()) as { code: string }).code).toBe('schedule-runner-refused')
        }
        const page = await fsCall(fixture, 'bound', {})
        expect(page.status).toBe(200)
    }, 60_000)
})

describe('W1-T16 a refused root', () => {
    test('switches and deletes keep working, fs answers 404 and the state is kept', async () => {
        const fixture = await start()
        await turn(fixture, X, true)
        await turn(fixture, Y, true)
        await writeFileTo(fixture, X, 'a.txt', 'x-data')
        await fixture.halt()
        const orphan = join(fixture.saveDir, Z)
        mkdirSync(orphan)
        writeFileSync(join(orphan, 'f.txt'), 'orphan')
        await fixture.restart({ env: { RISU_WORKSPACE_ROOT: fixture.saveDir } })
        expect((await api(fixture, 'GET', '/api/caps')).json).not.toHaveProperty('workspace')
        const listed = await api(fixture, 'GET', '/api/workspace')
        expect(listed.json).toEqual({ root: false, folders: [{ id: X, on: true }, { id: Y, on: true }] })
        expect((await turn(fixture, X, false)).status).toBe(200)
        const refusedOn = await turn(fixture, X, true)
        expect(refusedOn.status).toBe(409)
        expect(refusedOn.json).toEqual({ ok: false, code: 'root-refused' })
        for (const op of ['check', 'bound']) {
            const reply = await fsCall(fixture, op, { root: ws(X) })
            expect(reply.status).toBe(404)
            expect(reply.json).toEqual({ ok: false, code: 'workspace-unavailable' })
        }
        const dropped = await api(fixture, 'DELETE', `/api/workspace/${Y}`)
        expect(dropped.json).toMatchObject({ ok: true, folder: 'kept' })
        expect((await api(fixture, 'GET', '/api/workspace')).json).toEqual({ root: false, folders: [] })
        expect((await api(fixture, 'POST', '/api/workspace/restore-clear')).json).toMatchObject({ ok: true, off: 0 })
        await fixture.restart({ env: { RISU_WORKSPACE_ROOT: '' } })
        const back = (await api(fixture, 'GET', '/api/workspace')).json.folders as { id: string, on: boolean }[]
        expect(back.every((folder) => !folder.on)).toBe(true)
        expect(readFileSync(join(rootOf(fixture), X, 'a.txt'), 'utf8')).toBe('x-data')
    }, 90_000)
})

describe('W1-T17r epochs over HTTP', () => {
    test('a turn-on mints, an off and on renews, a restart keeps, a stripped epoch is minted and written', async () => {
        const fixture = await start()
        await turn(fixture, X, true)
        const first = ((await fsCall(fixture, 'bound', {})).json.epochs as Record<string, string>)[X]
        expect(first).toMatch(EPOCH)
        await turn(fixture, X, false)
        expect((await fsCall(fixture, 'bound', {})).json.epochs).toEqual({})
        await turn(fixture, X, true)
        const second = ((await fsCall(fixture, 'bound', {})).json.epochs as Record<string, string>)[X]
        expect(second).toMatch(EPOCH)
        expect(second).not.toBe(first)
        await fixture.restart()
        expect(((await fsCall(fixture, 'bound', {})).json.epochs as Record<string, string>)[X]).toBe(second)
        await fixture.halt()
        const statePath = join(fixture.saveDir, STATE_NAME)
        const parsed = JSON.parse(readFileSync(statePath, 'utf8')) as { on: Record<string, Record<string, unknown>> }
        delete parsed.on[X].epoch
        writeFileSync(statePath, JSON.stringify(parsed))
        await fixture.restart()
        const minted = ((await fsCall(fixture, 'bound', {})).json.epochs as Record<string, string>)[X]
        expect(minted).toMatch(EPOCH)
        expect(rowsOf(readFileSync(statePath, 'utf8'))[X].epoch).toBe(minted)
        await fixture.restart()
        expect(((await fsCall(fixture, 'bound', {})).json.epochs as Record<string, string>)[X]).toBe(minted)
    }, 90_000)
})

describe('W1b-L the limiter', () => {
    test('all 14 routes answer 429 once the bucket is spent, before auth, and /api/read is untouched', async () => {
        const fixture = await start({ env: { RISU_WORKSPACE_RATE_LIMIT_MAX: '3' } })
        for (let call = 0; call < 3; call++) {
            expect((await fsCall(fixture, 'bound', {})).status).toBe(200)
        }
        const bare = async (method: string, path: string): Promise<number> => (await fetch(`${fixture.baseUrl}${path}`, { method })).status
        const posts = ['check', 'bound', 'list', 'walk', 'hash', 'read-many', 'write', 'move', 'delete', 'remove-temp']
        for (const op of posts) {
            expect(await bare('POST', `/api/workspace/fs/${op}`), op).toBe(429)
        }
        expect(await bare('POST', '/api/workspace/restore-clear')).toBe(429)
        expect(await bare('GET', '/api/workspace')).toBe(429)
        expect(await bare('PUT', `/api/workspace/${X}/switch`)).toBe(429)
        expect(await bare('DELETE', `/api/workspace/${X}`)).toBe(429)
        const read = await api(fixture, 'GET', '/api/read', undefined, { 'file-path': Buffer.from('nothing').toString('hex') })
        expect(read.status).toBe(200)
    }, 60_000)
})
