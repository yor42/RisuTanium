// @vitest-environment node
/**
 * The schedule state routes (`GET`/`PUT /api/schedule/state`) and the caps members
 * of the real `server/node/server.cjs`, over a real child process and a real save
 * directory. Every row is a new rule proven by a mutant: the base has no schedule
 * route, so no pre-change reproducer exists. Fixtures come from the real producers:
 * state files from `encodeStateFile`, locks from a real server's lease.
 *
 * Rows: R-1 stale ifRev, R-2 auth, R-3 size caps, R-5 writeId and since, R-6
 * unreadable files, R-8 caps, T1-6 write faults (through the
 * `nodeScheduleFaults.cjs` markers), T1-9 no lock without a trigger, T1-11 first
 * request after start, T1-13.i a directory in place of the state file.
 */
import { createRequire } from 'node:module'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, test } from 'vitest'
import { startNodeServer, type NodeServerFixture, type NodeServerOptions } from './nodeServerFixture'

const requireCjs = createRequire(import.meta.url)
const { encodeStateFile } = requireCjs('../../../../server/node/scheduleState.cjs') as {
    encodeStateFile(input: { rev: number, doc: Record<string, unknown>, extra: Record<string, unknown> }): string
}
const FAULTS = fileURLToPath(new URL('./nodeScheduleFaults.cjs', import.meta.url))
const MIB = 1024 * 1024
const STATE_NAME = '__schedule-state.json'
const LOCK_NAME = '__schedule.lock'

let fixtures: NodeServerFixture[] = []
let scratchDirs: string[] = []

afterEach(async () => {
    for (const fixture of fixtures) {
        await fixture.stop()
    }
    fixtures = []
    for (const dir of scratchDirs) {
        await rm(dir, { recursive: true, force: true })
    }
    scratchDirs = []
}, 60_000)

async function start(options: NodeServerOptions = {}): Promise<NodeServerFixture> {
    const fixture = await startNodeServer(options)
    fixtures.push(fixture)
    return fixture
}

/** A working directory whose `save/` already holds the named files (a Buffer or string is a file, `null` a directory). */
async function seededWorkDir(files: Record<string, Buffer | string | null>): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'risu-schedule-seed-'))
    scratchDirs.push(dir)
    await mkdir(join(dir, 'save'))
    for (const [name, content] of Object.entries(files)) {
        if (content === null) {
            await mkdir(join(dir, 'save', name))
        } else {
            await writeFile(join(dir, 'save', name), content)
        }
    }
    return dir
}

interface Reply {
    status: number
    json: Record<string, unknown>
    headers: Headers
}

async function call(fixture: NodeServerFixture, method: 'GET' | 'PUT', path: string, body?: unknown, auth = true): Promise<Reply> {
    const headers: Record<string, string> = {}
    if (auth) {
        headers['risu-auth'] = await fixture.authHeader()
    }
    if (body !== undefined) {
        headers['content-type'] = 'application/json'
    }
    const response = await fetch(`${fixture.baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) })
    const text = await response.text()
    let json: Record<string, unknown> = {}
    try {
        json = JSON.parse(text) as Record<string, unknown>
    } catch {
        json = { text }
    }
    return { status: response.status, json, headers: response.headers }
}

const newWriteId = () => randomBytes(16).toString('hex')

type Kind = 'change' | 'notice' | 'restore-clear'
function put(fixture: NodeServerFixture, kind: Kind, ifRev: number, doc: Record<string, unknown>, extra: Record<string, unknown> = {}, writeId = newWriteId()): Promise<Reply> {
    return call(fixture, 'PUT', '/api/schedule/state', { kind, ifRev, writeId, doc, ...extra })
}
const get = (fixture: NodeServerFixture, query = '') => call(fixture, 'GET', `/api/schedule/state${query}`)

const stateFile = (fixture: NodeServerFixture) => join(fixture.saveDir, STATE_NAME)
const lockFile = (fixture: NodeServerFixture) => join(fixture.saveDir, LOCK_NAME)
const readLock = (fixture: NodeServerFixture) => JSON.parse(readFileSync(lockFile(fixture), 'utf-8')) as { nonce: string, lockBeat: number }

describe('caps (R-8)', () => {
    test('R-8. /api/caps carries scheduleState 1, scheduleLock 1 and scheduleRunner false', async () => {
        const fixture = await start()
        const reply = await call(fixture, 'GET', '/api/caps')
        expect(reply.status).toBe(200)
        expect(reply.json).toMatchObject({ scheduleState: 1, scheduleLock: 1, scheduleRunner: false, scheduleOutbox: 1 })
    })

    test('R-8. a bound runner key makes caps scheduleRunner true', async () => {
        const binding = JSON.stringify({ v: 1, keyHash: 'a'.repeat(64), pairedAt: 1 })
        const fixture = await start({ workDir: await seededWorkDir({ '__schedule-runner.json': binding }) })
        const reply = await call(fixture, 'GET', '/api/caps')
        expect(reply.status).toBe(200)
        expect(reply.json).toMatchObject({ scheduleRunner: true, scheduleOutbox: 1 })
    })
})

describe('auth and request shape (R-2)', () => {
    test('R-2. GET and PUT without a token are answered 400 and change nothing', async () => {
        const fixture = await start()
        const getReply = await call(fixture, 'GET', '/api/schedule/state', undefined, false)
        expect(getReply.status).toBe(400)
        const putReply = await call(fixture, 'PUT', '/api/schedule/state', { kind: 'change', ifRev: 0, writeId: newWriteId(), doc: {} }, false)
        expect(putReply.status).toBe(400)
        expect(existsSync(stateFile(fixture))).toBe(false)
        expect(existsSync(lockFile(fixture))).toBe(false)
    })

    test('a malformed body, query or kind is 400 schedule-bad-request', async () => {
        const fixture = await start()
        const base = { kind: 'change', ifRev: 0, writeId: newWriteId(), doc: {} }
        for (const body of [{ ...base, kind: 'other' }, { ...base, ifRev: -1 }, { ...base, writeId: 'xyz' }, { ...base, doc: [] }, { ...base, replaceUnreadable: true }]) {
            const reply = await call(fixture, 'PUT', '/api/schedule/state', body)
            expect(reply.status, JSON.stringify(body)).toBe(400)
            expect(reply.json.code).toBe('schedule-bad-request')
        }
        expect((await get(fixture, '?since=abc')).status).toBe(400)
        expect((await get(fixture, '?writeId=short')).status).toBe(400)
        expect(existsSync(lockFile(fixture))).toBe(false)
    })
})

describe('revision check and writeId (R-1, R-5)', () => {
    test('R-1. a stale ifRev is 409 with the current rev and the file is not touched', async () => {
        const fixture = await start()
        expect((await put(fixture, 'change', 0, { a: 1 })).json).toMatchObject({ rev: 1 })
        const before = readFileSync(stateFile(fixture))
        const stale = await put(fixture, 'change', 0, { a: 2 })
        expect(stale.status).toBe(409)
        expect(stale.json).toMatchObject({ code: 'schedule-rev', rev: 1, mode: 'ok' })
        expect(readFileSync(stateFile(fixture)).equals(before)).toBe(true)
        expect((await get(fixture)).json).toMatchObject({ mode: 'ok', rev: 1, doc: { a: 1 }, holder: true })
    })

    test('R-5. ?writeId reports applied writes, an unknown id is not applied, the 65th write evicts the first, ?since=rev is same', async () => {
        const fixture = await start()
        const ids: string[] = []
        for (let index = 0; index < 65; index++) {
            const writeId = newWriteId()
            ids.push(writeId)
            const reply = await put(fixture, 'change', index, { n: index }, {}, writeId)
            expect(reply.status, `write ${index}`).toBe(200)
            expect(reply.json.rev).toBe(index + 1)
        }
        expect((await get(fixture, `?writeId=${ids[0]}`)).json).toMatchObject({ applied: false })
        expect((await get(fixture, `?writeId=${ids[1]}`)).json).toMatchObject({ applied: true, rev: 2 })
        expect((await get(fixture, `?writeId=${ids[64]}`)).json).toMatchObject({ applied: true, rev: 65 })
        expect((await get(fixture, `?writeId=${newWriteId()}`)).json).toMatchObject({ applied: false, rev: 65 })
        expect((await get(fixture, '?since=65')).json).toEqual({ same: true })
        expect((await get(fixture, '?since=64')).json).toMatchObject({ mode: 'ok', rev: 65 })
    }, 60_000)
})

describe('size caps (R-3)', () => {
    test('R-3. a body of 4 MiB + 1 is a JSON 413', async () => {
        const fixture = await start()
        const body = JSON.stringify({ kind: 'change', ifRev: 0, writeId: newWriteId(), doc: { pad: 'x'.repeat(4 * MIB) } })
        expect(Buffer.byteLength(body)).toBeGreaterThan(4 * MIB)
        const reply = await call(fixture, 'PUT', '/api/schedule/state', body)
        expect(reply.status).toBe(413)
        expect(reply.headers.get('content-type')).toMatch(/json/)
        expect(existsSync(stateFile(fixture))).toBe(false)
    })

    test('R-3. a wrapper over the cap (large extra members already on disk) is 413 schedule-too-large and the file is kept', async () => {
        const fixture = await start()
        // Under the read cap on its own, so the file is readable; the next wrapper is not under it.
        const seeded = encodeStateFile({ rev: 1, doc: {}, extra: { pad: 'x'.repeat(4 * MIB - 400) } })
        expect(Buffer.byteLength(seeded)).toBeLessThan(4 * MIB)
        await writeFile(stateFile(fixture), seeded)
        const reply = await put(fixture, 'change', 1, { text: 'y'.repeat(1000) })
        expect(reply.status).toBe(413)
        expect(reply.json.code).toBe('schedule-too-large')
        expect(readFileSync(stateFile(fixture), 'utf-8')).toBe(seeded)
    })
})

describe('unreadable files are kept (R-6)', () => {
    async function unreadableCase(name: string, bytes: Buffer | string) {
        const fixture = await start({ workDir: await seededWorkDir({}) })
        const original = Buffer.from(bytes)
        await writeFile(stateFile(fixture), original)
        const read = await get(fixture)
        expect(read.json, name).toMatchObject({ mode: 'unreadable', rev: 0, doc: null })
        expect(readFileSync(stateFile(fixture)).equals(original), `${name}: bytes kept after GET`).toBe(true)
        const refused = await put(fixture, 'change', 0, { a: 1 })
        expect(refused.status, name).toBe(409)
        expect(refused.json.code).toBe('schedule-unreadable')
        expect(readFileSync(stateFile(fixture)).equals(original), `${name}: bytes kept after a refused change`).toBe(true)
        const bad = await put(fixture, 'change', 0, { a: 1 }, { replaceUnreadable: true })
        expect(bad.status).toBe(400)
        expect(readFileSync(stateFile(fixture)).equals(original)).toBe(true)
        const replaced = await put(fixture, 'restore-clear', 0, { a: 2 }, { replaceUnreadable: true })
        expect(replaced.status, name).toBe(200)
        expect(replaced.json.rev).toBe(1)
        expect((await get(fixture)).json).toMatchObject({ mode: 'ok', rev: 1, doc: { a: 2 } })
    }

    test('R-6. garbage bytes', () => unreadableCase('garbage', 'not json at all {{{'))
    test('R-6. a v:2 file', () => unreadableCase('v2', JSON.stringify({ v: 2, rev: 4, doc: { a: 1 } })))
    test('R-6. an oversize regular file is kept and replaced only by restore-clear with replaceUnreadable', async () => {
        const fixture = await start({ workDir: await seededWorkDir({}) })
        await writeFile(stateFile(fixture), Buffer.alloc(4 * MIB + 1, 0x61))
        expect((await get(fixture)).json).toMatchObject({ mode: 'unreadable', doc: null })
        expect((await put(fixture, 'change', 0, {})).json.code).toBe('schedule-unreadable')
        expect(statSync(stateFile(fixture)).size).toBe(4 * MIB + 1)
        expect((await put(fixture, 'restore-clear', 0, { a: 3 }, { replaceUnreadable: true })).status).toBe(200)
        expect(statSync(stateFile(fixture)).size).toBeLessThan(1000)
    })

    test('R-6. a replaced unreadable file is written at maxSeenRev + 1, never at a rev this process already used', async () => {
        const fixture = await start()
        expect((await put(fixture, 'change', 0, { a: 1 })).json.rev).toBe(1)
        expect((await put(fixture, 'change', 1, { a: 2 })).json.rev).toBe(2)
        await writeFile(stateFile(fixture), 'torn')
        // The holder's guard sees the file changed under it, reloads, and asks for another attempt.
        const reload = await put(fixture, 'change', 2, { a: 3 })
        expect(reload.status).toBe(409)
        expect(reload.json).toMatchObject({ code: 'schedule-rev', mode: 'unreadable' })
        const read = await get(fixture)
        expect(read.json).toMatchObject({ mode: 'unreadable', rev: 2 })
        const replaced = await put(fixture, 'restore-clear', 2, { a: 4 }, { replaceUnreadable: true })
        expect(replaced.json.rev).toBe(3)
    })
})

describe('write faults (T1-6)', () => {
    async function faultCase(marker: string) {
        const fixture = await start({ nodeArgs: ['--require', FAULTS] })
        const workDir = join(fixture.saveDir, '..')
        const writeId = newWriteId()
        await writeFile(join(workDir, marker), 'ENOSPC')
        const failed = await put(fixture, 'change', 0, { a: 1 }, {}, writeId)
        expect(failed.status).toBe(500)
        expect(failed.json.code).toBe('schedule-write-failed')
        expect((await readdir(fixture.saveDir)).filter((name) => name.includes('.tmp-') && name.startsWith('__schedule'))).toEqual([])
        expect(existsSync(stateFile(fixture))).toBe(false)
        expect((await get(fixture, `?writeId=${writeId}`)).json).toMatchObject({ applied: false, rev: 0 })
        await rm(join(workDir, marker))
        const retried = await put(fixture, 'change', 0, { a: 1 }, {}, writeId)
        expect(retried.status).toBe(200)
        expect(retried.json.rev).toBe(1)
        expect((await get(fixture, `?writeId=${writeId}`)).json).toMatchObject({ applied: true, rev: 1 })
    }

    test('T1-6. a temp write error is a 500, the temp is removed, nothing is applied', () => faultCase('inject-schedule-temp-write-fail'))
    test('T1-6. a rename error is a 500, the temp is removed, nothing is applied', () => faultCase('inject-schedule-rename-fail'))
})

describe('no lock without a trigger (T1-9)', () => {
    const SHORT = { RISU_SCHEDULE_LOCK_REFRESH_MS: '200', RISU_SCHEDULE_LOCK_STALE_MS: '3000', RISU_SCHEDULE_LOCK_POLL_MS: '100' }

    test('T1-9. no lock over 2 s of reads; the first PUT creates it; a restart with a doc present takes a fresh-nonce lock before any request', async () => {
        const fixture = await start({ env: SHORT })
        const until = Date.now() + 2000
        while (Date.now() < until) {
            expect((await get(fixture)).json).toMatchObject({ mode: 'absent', rev: 0 })
            await new Promise<void>((resolve) => setTimeout(resolve, 200))
        }
        expect(existsSync(lockFile(fixture))).toBe(false)
        expect((await put(fixture, 'change', 0, { a: 1 })).status).toBe(200)
        expect(existsSync(lockFile(fixture))).toBe(true)
        const firstNonce = readLock(fixture).nonce

        // A hard stop leaves the lock; removing it stands for a clean earlier shutdown.
        await fixture.halt('hard')
        await rm(lockFile(fixture), { force: true })
        await fixture.restart()
        expect(existsSync(lockFile(fixture))).toBe(true)
        const second = readLock(fixture)
        expect(second.nonce).not.toBe(firstNonce)
        expect(second.nonce).toMatch(/^[0-9a-f]{32}$/)
    }, 60_000)
})

describe('memory is valid for the first request after start (T1-11)', () => {
    const seededDoc = () => encodeStateFile({ rev: 3, doc: { member: [1, 2, 3] }, extra: {} })

    test('T1-11. a doc on disk at start: the first GET is mode ok rev 3', async () => {
        const fixture = await start({ workDir: await seededWorkDir({ [STATE_NAME]: seededDoc() }) })
        expect((await get(fixture)).json).toMatchObject({ mode: 'ok', rev: 3, doc: { member: [1, 2, 3] }, holder: true })
    })

    test('T1-11. a doc on disk at start: a first-request restore-clear writes rev 4, not written:false', async () => {
        const fixture = await start({ workDir: await seededWorkDir({ [STATE_NAME]: seededDoc() }) })
        const reply = await put(fixture, 'restore-clear', 3, {})
        expect(reply.status).toBe(200)
        expect(reply.json).toMatchObject({ rev: 4 })
        expect(reply.json.written).toBeUndefined()
        expect((await get(fixture)).json).toMatchObject({ mode: 'ok', rev: 4, doc: {} })
    })
})

describe('an error in the state path never refuses startup (T1-13.i)', () => {
    test('T1-13.i. a directory named like the state file: the server is ready, GET is 500 schedule-io, a lock exists', async () => {
        const fixture = await start({ workDir: await seededWorkDir({ [STATE_NAME]: null }) })
        const reply = await get(fixture)
        expect(reply.status).toBe(500)
        expect(reply.json.code).toBe('schedule-io')
        expect(existsSync(lockFile(fixture))).toBe(true)
    })
})
