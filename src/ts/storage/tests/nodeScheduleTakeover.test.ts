// @vitest-environment node
/**
 * Two real server processes on one working directory (one `save/` directory) and
 * the schedule lease between them. Every row is a new rule proven by a mutant;
 * the base has no schedule lease. The periods are shortened through the
 * `RISU_SCHEDULE_LOCK_*` variables; the waits are several stale or fence periods
 * long so a slow CI host does not decide a row.
 *
 * Rows: T1-5f a live holder keeps its lock against a contender, T1-4 takeover of
 * a dead holder with the sweep after acquisition, R-4 a non-holder refuses every
 * kind and an absent-doc restore-clear takes no lock.
 */
import { createRequire } from 'node:module'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { startNodeServer, type NodeServerFixture } from './nodeServerFixture'

const requireCjs = createRequire(import.meta.url)
const { encodeLock } = requireCjs('../../../../server/node/scheduleLease.cjs') as {
    encodeLock(input: { nonce: string, lockBeat: number, refreshMs: number, staleMs: number, pid: number, host: string, startedAt: number }): string
}

const STATE_NAME = '__schedule-state.json'
const LOCK_NAME = '__schedule.lock'
const STRAY = '__schedule-state.json.tmp-0123456789abcdef'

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

async function startOn(workDir: string | undefined, env: Record<string, string>): Promise<NodeServerFixture> {
    const fixture = await startNodeServer({ workDir, env })
    fixtures.push(fixture)
    return fixture
}

async function newWorkDir(): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'risu-schedule-pair-'))
    scratchDirs.push(dir)
    return dir
}

interface Reply {
    status: number
    json: Record<string, unknown>
}

async function call(fixture: NodeServerFixture, method: 'GET' | 'PUT', path: string, body?: unknown): Promise<Reply> {
    const headers: Record<string, string> = { 'risu-auth': await fixture.authHeader() }
    if (body !== undefined) {
        headers['content-type'] = 'application/json'
    }
    const response = await fetch(`${fixture.baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: response.status, json: await response.json() as Record<string, unknown> }
}

type Kind = 'change' | 'notice' | 'restore-clear'
const put = (fixture: NodeServerFixture, kind: Kind, ifRev: number, doc: Record<string, unknown>) =>
    call(fixture, 'PUT', '/api/schedule/state', { kind, ifRev, writeId: randomBytes(16).toString('hex'), doc })
const get = (fixture: NodeServerFixture) => call(fixture, 'GET', '/api/schedule/state')

const lockPath = (fixture: NodeServerFixture) => join(fixture.saveDir, LOCK_NAME)
const readLock = (fixture: NodeServerFixture) => JSON.parse(readFileSync(lockPath(fixture), 'utf-8')) as { nonce: string, lockBeat: number }
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

describe('a live holder keeps its lock (T1-5f)', { timeout: 60_000 }, () => {
    // Refresh 200 ms, stale 3000 ms, poll 100 ms: the 10 s run is more than three stale periods.
    const env = { RISU_SCHEDULE_LOCK_REFRESH_MS: '200', RISU_SCHEDULE_LOCK_STALE_MS: '3000', RISU_SCHEDULE_LOCK_POLL_MS: '100' }

    test('T1-5f. a contender beside a live holder never takes over; the holder keeps its nonce and keeps refreshing', async () => {
        const workDir = await newWorkDir()
        const holder = await startOn(workDir, env)
        expect((await put(holder, 'change', 0, { a: 1 })).status).toBe(200)
        const before = readLock(holder)

        // Startup of the second process is never refused.
        const contender = await startOn(workDir, env)
        await sleep(10_000)

        const after = readLock(holder)
        expect(after.nonce).toBe(before.nonce)
        expect(after.lockBeat).toBeGreaterThanOrEqual(before.lockBeat + 25)
        expect((await put(holder, 'change', 1, { a: 2 })).status).toBe(200)
        expect((await get(contender)).json).toMatchObject({ holder: false })
        expect((await put(contender, 'change', 2, { a: 3 })).status).toBe(423)
    })

    test('T1-4. a contender beside a live holder never removes a seeded temp file', async () => {
        const workDir = await newWorkDir()
        const holder = await startOn(workDir, env)
        expect((await put(holder, 'change', 0, { a: 1 })).status).toBe(200)
        await writeFile(join(holder.saveDir, STRAY), 'stray')
        const contender = await startOn(workDir, env)
        await sleep(2000)
        expect((await get(contender)).json).toMatchObject({ holder: false })
        expect(existsSync(join(holder.saveDir, STRAY))).toBe(true)
    })
})

describe('takeover of a dead holder (T1-4)', { timeout: 60_000 }, () => {
    // Refresh 200 ms, stale 2000 ms (fence 1800 ms), poll 100 ms. The window before
    // the takeover leaves room for the restart; the run after it is longer than
    // three fence periods.
    const env = { RISU_SCHEDULE_LOCK_REFRESH_MS: '200', RISU_SCHEDULE_LOCK_STALE_MS: '2000', RISU_SCHEDULE_LOCK_POLL_MS: '100' }

    test('T1-4. rev 3 survives a hard stop; before stale a PUT is 423 and the stray stays; after the takeover a PUT is 200, the stray is swept and the new holder keeps refreshing', async () => {
        const fixture = await startOn(undefined, env)
        for (let rev = 0; rev < 3; rev++) {
            expect((await put(fixture, 'change', rev, { n: rev })).status).toBe(200)
        }
        await fixture.halt('hard')
        const stray = join(fixture.saveDir, STRAY)
        await writeFile(stray, 'stray')
        await fixture.restart()

        expect((await get(fixture)).json).toMatchObject({ mode: 'ok', rev: 3, holder: false })
        const early = await put(fixture, 'change', 3, { n: 3 })
        expect(early.status).toBe(423)
        expect(existsSync(stray)).toBe(true)

        let taken: Reply | undefined
        for (let attempt = 0; attempt < 100 && taken === undefined; attempt++) {
            await sleep(200)
            const reply = await put(fixture, 'change', 3, { n: 3 })
            if (reply.status === 200) {
                taken = reply
            }
        }
        expect(taken?.json).toMatchObject({ rev: 4 })
        expect(existsSync(stray)).toBe(false)

        const beat = readLock(fixture).lockBeat
        await sleep(6000)
        expect((await put(fixture, 'change', 4, { n: 4 })).status).toBe(200)
        expect(readLock(fixture).lockBeat).toBeGreaterThanOrEqual(beat + 5)
    })
})

describe('a foreign nonce on the lock (T1-5d)', { timeout: 60_000 }, () => {
    const foreignLock = () => encodeLock({ nonce: randomBytes(16).toString('hex'), lockBeat: 9, refreshMs: 60000, staleMs: 180000, pid: 1, host: 'other-host', startedAt: 1 })

    test('T1-5d. a foreign nonce written over the holder: the next PUT is 423 lost, nothing is renamed, the lock stays foreign', async () => {
        // Default periods: no refresh tick can run inside the test, so the write guard alone decides.
        const fixture = await startOn(undefined, {})
        expect((await put(fixture, 'change', 0, { a: 1 })).status).toBe(200)
        const stateBefore = readFileSync(join(fixture.saveDir, STATE_NAME))
        const foreign = foreignLock()
        writeFileSync(lockPath(fixture), foreign)
        const reply = await put(fixture, 'change', 1, { a: 2 })
        expect(reply.status).toBe(423)
        expect(reply.json).toMatchObject({ code: 'schedule-lock', kind: 'change', reason: 'lost' })
        expect(readFileSync(join(fixture.saveDir, STATE_NAME)).equals(stateBefore)).toBe(true)
        expect(readFileSync(lockPath(fixture), 'utf-8')).toBe(foreign)
    })

    test('T1-5d. a foreign nonce and several refresh ticks: the lock bytes stay foreign and the next PUT is 423', async () => {
        const fixture = await startOn(undefined, { RISU_SCHEDULE_LOCK_REFRESH_MS: '200', RISU_SCHEDULE_LOCK_STALE_MS: '3000', RISU_SCHEDULE_LOCK_POLL_MS: '100' })
        expect((await put(fixture, 'change', 0, { a: 1 })).status).toBe(200)
        const foreign = foreignLock()
        writeFileSync(lockPath(fixture), foreign)
        await sleep(900)
        expect(readFileSync(lockPath(fixture), 'utf-8')).toBe(foreign)
        expect((await put(fixture, 'change', 1, { a: 2 })).status).toBe(423)
    })
})

describe('a non-holder (R-4)', { timeout: 60_000 }, () => {
    test('R-4. change, notice and restore-clear with a doc present are each 423 naming the kind', async () => {
        const workDir = await newWorkDir()
        const holder = await startOn(workDir, {})
        expect((await put(holder, 'change', 0, { a: 1 })).status).toBe(200)
        const other = await startOn(workDir, {})
        expect((await get(other)).json).toMatchObject({ mode: 'ok', rev: 1, holder: false })
        for (const kind of ['change', 'notice', 'restore-clear'] as const) {
            const reply = await put(other, kind, 1, { a: 2 })
            expect(reply.status, kind).toBe(423)
            // The refusal comes from the holder check before any load or write, not from the write guard's later one.
            expect(reply.json, kind).toMatchObject({ code: 'schedule-lock', kind, reason: 'not-holder' })
        }
        expect(JSON.parse(readFileSync(join(holder.saveDir, STATE_NAME), 'utf-8')).rev).toBe(1)
    })

    test('R-4. restore-clear with the doc absent is 200 written:false and creates no lock file', async () => {
        const fixture = await startOn(undefined, {})
        const reply = await put(fixture, 'restore-clear', 0, {})
        expect(reply.status).toBe(200)
        expect(reply.json).toMatchObject({ written: false })
        expect(existsSync(lockPath(fixture))).toBe(false)
        expect(existsSync(join(fixture.saveDir, STATE_NAME))).toBe(false)
    })
})
