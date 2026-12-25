// @vitest-environment node
/**
 * Folders that stop answering, on the real `server/node/server.cjs` with a real
 * thread pool. `nodeHeldCalls.cjs` makes a chosen call occupy one pool thread
 * until the test releases it, so "the server still answers" means a thread was
 * free. L1, L2, L3, L5 and L7 are regression reproducers, L4 is a compatibility
 * guard and L6 pins an accepted consequence.
 */
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { startNodeServer, type NodeServerFixture } from './nodeServerFixture'

const PRELOAD = fileURLToPath(new URL('./nodeHeldCalls.cjs', import.meta.url))
const POOL_VARIABLE = 'UV_THREADPOOL_SIZE'
/** How long the server's 15 s limit on one file call lasts in the rows that wait for it. */
const SHORT_STALL = { RISU_TEST_STALL_MS: '1500' }
/** The bound on anything that must happen; generous, so a slow machine does not fail a row. */
const MUST_HAPPEN_MS = 10_000
/** How long a request that must be waiting for a thread is watched before the thread is released. */
const STAYS_WAITING_MS = 1_500
/** How long a server without the bound is given to hold more calls than a bounded one does. */
const MORE_HELD_MS = 1_000
const TEST_TIMEOUT_MS = 90_000

const folderId = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`
const A = folderId(1)
const B = folderId(2)
const C = folderId(3)
const D = folderId(4)

interface Answer {
    status: number
    body: unknown
}

interface Listing {
    folders: { id: string, on: boolean, files: number | null, bytes: number | null }[]
}

let server: NodeServerFixture | undefined
let inheritedPoolSize: string | undefined

beforeEach(() => {
    // The fixture passes this process's environment on, and a row that sets no
    // size needs the server to choose one itself.
    inheritedPoolSize = process.env[POOL_VARIABLE]
    delete process.env[POOL_VARIABLE]
})

afterEach(async () => {
    if (inheritedPoolSize !== undefined) {
        process.env[POOL_VARIABLE] = inheritedPoolSize
    }
    const running = server
    server = undefined
    if (running === undefined) {
        return
    }
    // A blocked read holds up the server's exit, so every held call is released first.
    try {
        rmSync(markerPath(running), { force: true })
        running.endStdin()
    } finally {
        await running.stop()
    }
})

async function start(env: Record<string, string> = {}): Promise<NodeServerFixture> {
    server = await startNodeServer({
        nodeArgs: ['--require', PRELOAD],
        env: { RISU_WORKSPACE_ROOT: '', ...env },
        pipeStdin: true,
    })
    return server
}

const markerPath = (fixture: NodeServerFixture) => join(fixture.saveDir, '..', 'hold-calls.json')
const folderPath = (fixture: NodeServerFixture, id: string) => join(fixture.saveDir, '__workspaces', id)

function hold(fixture: NodeServerFixture, marker: { ids?: string[], jobs?: number }): void {
    writeFileSync(markerPath(fixture), JSON.stringify(marker))
}

// The marker goes first, so a call made after the release is not held again.
function release(fixture: NodeServerFixture, count: number): void {
    rmSync(markerPath(fixture), { force: true })
    fixture.writeStdin('x'.repeat(count))
}

const lines = (fixture: NodeServerFixture) => fixture.output().split(/\r?\n/)
const heldCount = (fixture: NodeServerFixture) => lines(fixture).filter((line) => line.startsWith('HELD ')).length

/** Whether `condition` became true within `ms`. */
async function becomes(condition: () => boolean, ms: number = MUST_HAPPEN_MS): Promise<boolean> {
    const deadline = Date.now() + ms
    while (!condition()) {
        if (Date.now() >= deadline) {
            return false
        }
        await new Promise((resolve) => setTimeout(resolve, 20))
    }
    return true
}

/** The answer if it arrives within `ms`, else undefined. */
async function answerWithin(pending: Promise<Answer>, ms: number = MUST_HAPPEN_MS): Promise<Answer | undefined> {
    let timer: NodeJS.Timeout | undefined
    const late = new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), ms) })
    try {
        return await Promise.race([pending, late])
    } finally {
        clearTimeout(timer)
    }
}

function send(fixture: NodeServerFixture, method: string, path: string, body?: unknown): Promise<Answer> {
    const pending = (async (): Promise<Answer> => {
        const response = await fetch(`${fixture.baseUrl}${path}`, {
            method,
            headers: { 'content-type': 'application/json', 'risu-auth': await fixture.authHeader() },
            body: body === undefined ? undefined : JSON.stringify(body),
        })
        const answer: unknown = await response.json()
        return { status: response.status, body: answer }
    })()
    // A request left waiting is cut off when the server stops; the row that left it has already failed.
    pending.catch(() => undefined)
    return pending
}

const check = (fixture: NodeServerFixture, id: string) => send(fixture, 'POST', '/api/workspace/fs/check', { root: `node-workspace:${id}` })
const listKeys = (fixture: NodeServerFixture) => send(fixture, 'GET', '/api/list')
const listWorkspaces = (fixture: NodeServerFixture) => send(fixture, 'GET', '/api/workspace')
const setSwitch = (fixture: NodeServerFixture, id: string, on: boolean) => send(fixture, 'PUT', `/api/workspace/${id}/switch`, { on })

async function turnOn(fixture: NodeServerFixture, ids: string[]): Promise<void> {
    for (const id of ids) {
        expect(await setSwitch(fixture, id, true)).toMatchObject({ status: 200 })
    }
}

function folderIn(answer: Answer | undefined, id: string): Listing['folders'][number] | undefined {
    return (answer?.body as Listing | undefined)?.folders.find((folder) => folder.id === id)
}

const OK = { status: 200, body: { ok: true } }

/** One check per folder, held at its first look at the folder; a server with no bound holds them all. */
async function checkHeld(fixture: NodeServerFixture, ids: string[]): Promise<Promise<Answer>[]> {
    hold(fixture, { ids })
    const checks = ids.map((id) => check(fixture, id))
    expect(await becomes(() => heldCount(fixture) >= 2), 'two calls were never held').toBe(true)
    await becomes(() => heldCount(fixture) >= ids.length, MORE_HELD_MS)
    return checks
}

/** With `threads` pool threads, one fewer held read leaves a request answered and the last one makes it wait. */
async function expectPoolOf(fixture: NodeServerFixture, threads: number): Promise<void> {
    hold(fixture, { jobs: threads - 1 })
    expect(await becomes(() => heldCount(fixture) === threads - 1), 'the reads were not started').toBe(true)
    expect((await answerWithin(listKeys(fixture)))?.status, `no answer with ${threads - 1} threads held`).toBe(200)

    hold(fixture, { jobs: threads })
    expect(await becomes(() => heldCount(fixture) === threads), 'the last read was not started').toBe(true)
    const waiting = listKeys(fixture)
    expect(await answerWithin(waiting, STAYS_WAITING_MS), `answered with ${threads} threads held`).toBeUndefined()
    release(fixture, threads)
    expect((await answerWithin(waiting))?.status).toBe(200)
}

describe('folders that stop answering, on the real server', () => {
    test('L1: with four threads and four folders not answering, a request that needs no folder is answered', { timeout: TEST_TIMEOUT_MS }, async () => {
        const fixture = await start({ [POOL_VARIABLE]: '4' })
        const ids = [A, B, C, D]
        await turnOn(fixture, ids)
        const checks = await checkHeld(fixture, ids)

        expect((await answerWithin(listKeys(fixture)))?.status, 'no answer while the folder calls were held').toBe(200)

        release(fixture, ids.length)
        for (const pending of checks) {
            expect(await answerWithin(pending)).toMatchObject(OK)
        }
        expect(await answerWithin(check(fixture, A))).toMatchObject(OK)
        expect(fixture.exitStatus()).toBeUndefined()
    })

    test('L2: with no pool size set, the server has eight threads', { timeout: TEST_TIMEOUT_MS }, async () => {
        await expectPoolOf(await start(), 8)
    })

    test('L3: eight folders not answering still leave a thread, which the larger pool alone would not', { timeout: TEST_TIMEOUT_MS }, async () => {
        const fixture = await start()
        const ids = [1, 2, 3, 4, 5, 6, 7, 8].map(folderId)
        await turnOn(fixture, ids)
        const checks = await checkHeld(fixture, ids)

        expect((await answerWithin(listKeys(fixture)))?.status, 'no answer while the folder calls were held').toBe(200)

        release(fixture, ids.length)
        for (const pending of checks) {
            expect(await answerWithin(pending)).toMatchObject(OK)
        }
    })

    test('L4: a pool size the operator set is kept', { timeout: TEST_TIMEOUT_MS }, async () => {
        await expectPoolOf(await start({ [POOL_VARIABLE]: '5' }), 5)
    })

    test('L5: one folder that does not answer is listed without counts, refused with io, and can be turned off', { timeout: TEST_TIMEOUT_MS }, async () => {
        const fixture = await start(SHORT_STALL)
        await turnOn(fixture, [A, B, C])
        writeFileSync(join(folderPath(fixture, B), 'keep.txt'), 'xyz')
        rmSync(folderPath(fixture, C), { recursive: true })
        hold(fixture, { ids: [A] })

        // This list's own look at the folder is the call that does not return.
        const first = await answerWithin(listWorkspaces(fixture))
        expect(first?.status, 'the first list did not answer').toBe(200)
        expect(folderIn(first, A)).toEqual({ id: A, on: true, files: null, bytes: null })
        expect(folderIn(first, B)).toEqual({ id: B, on: true, files: 1, bytes: 3 })
        expect(heldCount(fixture)).toBe(1)

        const second = await answerWithin(listWorkspaces(fixture))
        expect(second?.status).toBe(200)
        expect(folderIn(second, A)).toEqual({ id: A, on: true, files: null, bytes: null })
        expect(folderIn(second, B)).toEqual({ id: B, on: true, files: 1, bytes: 3 })
        expect(await answerWithin(check(fixture, A))).toMatchObject({ status: 409, body: { ok: false, code: 'io' } })
        expect(await answerWithin(check(fixture, C))).toMatchObject({ status: 409, body: { ok: false, code: 'root-missing' } })
        expect(await answerWithin(setSwitch(fixture, A, false))).toMatchObject({ status: 200, body: { ok: true, on: false } })
        expect(heldCount(fixture), 'a refused request took a thread').toBe(1)

        release(fixture, 1)
        expect(await becomes(() => fixture.output().includes(`Workspace ${A} answered again.`))).toBe(true)
        expect(folderIn(await answerWithin(listWorkspaces(fixture)), A)).toEqual({ id: A, on: false, files: 0, bytes: 0 })
    })

    test('L6: with two folders not answering, deleting a healthy assistant keeps its folder and the list fails', { timeout: TEST_TIMEOUT_MS }, async () => {
        const fixture = await start(SHORT_STALL)
        await turnOn(fixture, [A, B, C])
        const file = join(folderPath(fixture, C), 'keep.txt')
        writeFileSync(file, 'x')
        const checks = await checkHeld(fixture, [A, B])
        expect(await becomes(() => fixture.output().includes('Folder work is refused for every workspace'))).toBe(true)

        expect(await answerWithin(send(fixture, 'DELETE', `/api/workspace/${C}`))).toMatchObject({ status: 200, body: { ok: true, folder: 'kept' } })
        expect(existsSync(file)).toBe(true)
        expect(await answerWithin(listWorkspaces(fixture))).toMatchObject({ status: 500 })

        release(fixture, 2)
        for (const pending of checks) {
            expect(await answerWithin(pending)).toMatchObject(OK)
        }
    })

    test('L7: the server output names each folder that hangs, the refusal of all folder work and each recovery', { timeout: TEST_TIMEOUT_MS }, async () => {
        const fixture = await start(SHORT_STALL)
        await turnOn(fixture, [A, B])
        const hangs = (id: string) => `[Workspace] A file call in workspace ${id} has not answered for 15 s; further work there is refused until it does.`
        const all = '[Workspace] Folder work is refused for every workspace until a file call returns.'
        const again = (id: string) => `[Workspace] Workspace ${id} answered again.`
        const logged = () => lines(fixture).filter((line) => /has not answered|is refused for every|answered again/.test(line))

        const checks = await checkHeld(fixture, [A, B])
        expect(await becomes(() => logged().includes(all)), `no refusal line in:\n${fixture.output()}`).toBe(true)
        expect(logged().slice(0, 2).sort()).toEqual([hangs(A), hangs(B)])
        expect(logged().slice(2)).toEqual([all])

        release(fixture, 2)
        for (const pending of checks) {
            expect(await answerWithin(pending)).toMatchObject(OK)
        }
        expect(await becomes(() => logged().length >= 5)).toBe(true)
        expect(logged().slice(3).sort()).toEqual([again(A), again(B)])
    })
})
