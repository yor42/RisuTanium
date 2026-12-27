// @vitest-environment node
/**
 * The schedule outbox routes of the real `server/node/server.cjs` (append by the
 * paired runner, list and ranged body read by every key, consume by the others) over a
 * real child process and a real save directory. Every row is a new rule proven
 * by a mutant: the base has no outbox route. Records are produced by the real
 * route or by the module's own `encodeRecord`; state files by the real PUT.
 *
 * Rows: T3-17 append gates and caps, T3-18 list, read and consume, T3-21s
 * restore discard, T3-24 records of a newer producer, T3-F3 caps, the route
 * re-check of the runner key during the body read.
 */
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { startNodeServer, type NodeServerFixture, type NodeServerOptions } from './nodeServerFixture'
import { FAST_RUNNER_POLL, KEY_A, KEY_B, authedFetch, createKeyPair, loginAndPair, replyRequest, type TestKeyPair } from './nodeScheduleKeys'

const requireCjs = createRequire(import.meta.url)
const { encodeRecord, OUTBOX_LIMITS } = requireCjs('../../../../server/node/scheduleOutbox.cjs') as {
    encodeRecord(input: { epoch: string, storedAt: number, headerLine: string, body: Buffer }): Buffer
    OUTBOX_LIMITS: { count: number, bodyBytes: number, headerBytes: number }
}
const { encodeStateFile } = requireCjs('../../../../server/node/scheduleState.cjs') as {
    encodeStateFile(input: { rev: number, doc: Record<string, unknown>, extra: Record<string, unknown> }): string
}
const OUTBOX = '__schedule-outbox'
const STATE = '__schedule-state.json'
const LOCK = '__schedule.lock'
const MIB = 1024 * 1024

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
    const fixture = await startNodeServer({ ...options, env: { ...FAST_RUNNER_POLL, ...options.env } })
    fixtures.push(fixture)
    return fixture
}

async function scratchWorkDir(): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'risu-outbox-seed-'))
    scratchDirs.push(dir)
    await mkdir(join(dir, 'save'))
    return dir
}

interface Rig {
    fixture: NodeServerFixture
    runner: TestKeyPair
    viewer(method: string, path: string, body?: unknown): Promise<Response>
    asRunner(method: string, path: string, body?: unknown): Promise<Response>
    outbox: string
}

/** A server with a paired runner and a state doc at `restoreGen` 0 (rev 1). */
async function rig(options: NodeServerOptions = {}): Promise<Rig> {
    const fixture = await start(options)
    const runner = await createKeyPair()
    await loginAndPair(fixture.baseUrl, fixture.saveDir, runner)
    const viewer = async (method: string, path: string, body?: unknown) => {
        const headers: Record<string, string> = { 'risu-auth': await fixture.authHeader() }
        if (body !== undefined) {
            headers['content-type'] = 'application/json'
        }
        return fetch(`${fixture.baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    }
    const put = await viewer('PUT', '/api/schedule/state', { kind: 'change', ifRev: 0, writeId: 'a'.repeat(32), doc: {} })
    expect(put.status).toBe(200)
    return {
        fixture,
        runner,
        viewer,
        asRunner: (method, path, body) => authedFetch(fixture.baseUrl, runner, method, path, body),
        outbox: join(fixture.saveDir, OUTBOX),
    }
}

const stateWrapper = async (fixture: NodeServerFixture) => JSON.parse(await readFile(join(fixture.saveDir, STATE), 'utf-8')) as { rev: number, doc: Record<string, unknown>, outboxEpoch: string }
const recordPath = (r: Rig, key: string) => join(r.outbox, `${key}.rec`)
const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`
const append = (r: Rig, key: string, restoreGen = 0, bodyText = 'hello', overrides: Record<string, unknown> = {}) => r.asRunner('POST', '/api/schedule/outbox', replyRequest(key, restoreGen, bodyText, overrides))
const clearDoc = async (r: Rig, restoreGen: number) => {
    const { rev } = await stateWrapper(r.fixture)
    const reply = await r.viewer('PUT', '/api/schedule/state', { kind: 'restore-clear', ifRev: rev, writeId: 'b'.repeat(32), doc: { restoreGen } })
    expect(reply.status).toBe(200)
}
const listItems = async (r: Rig, query = '') => (await (await r.viewer('GET', `/api/schedule/outbox${query}`)).json() as { items: { key: string, class: string, header?: Record<string, unknown> }[] }).items

/** Writes a record file as a producer would: the real `encodeRecord`, with a header built by hand. */
async function writeRecord(r: Rig, key: string, epoch: string, header: Record<string, unknown>, body = 'abc', mutate: (bytes: Buffer) => Buffer = (bytes) => bytes): Promise<Buffer> {
    await mkdir(r.outbox, { recursive: true })
    const bytes = mutate(encodeRecord({ epoch, storedAt: 1, headerLine: JSON.stringify(header), body: Buffer.from(body) }))
    await writeFile(recordPath(r, key), bytes)
    return bytes
}
const goodHeader = (key: string, extra: Record<string, unknown> = {}) => ({ v: 1, kind: 'reply', key, restoreGen: 0, at: 1, bodyBytes: 3, blob: {}, ...extra })

function postWithPartialBody(baseUrl: string, token: string, body: string, headSent: Promise<void>, finish: () => Promise<void>): Promise<{ status: number, text: string }> {
    return new Promise((resolve, reject) => {
        const buffer = Buffer.from(body)
        const req = request(`${baseUrl}/api/schedule/outbox`, { method: 'POST', headers: { 'risu-auth': token, 'content-type': 'application/json', 'content-length': String(buffer.length) } }, (res) => {
            const chunks: Buffer[] = []
            res.on('data', (chunk: Buffer) => chunks.push(chunk))
            res.on('end', () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf-8') }))
        })
        req.on('error', reject)
        req.write(buffer.subarray(0, 10))
        void headSent.then(finish).then(() => req.end(buffer.subarray(10)), reject)
    })
}

describe('append (T3-17)', () => {
    test('T3-17. the runner stores a record; the record, its server line and the epoch match; an equal re-append is exists; a different one is a conflict', async () => {
        const r = await rig()
        const stored = await append(r, KEY_A)
        expect(stored.status).toBe(200)
        expect(await stored.json()).toMatchObject({ stored: true })
        expect(stored.headers.get('cache-control')).toBe('no-store')
        const lines = (await readFile(recordPath(r, KEY_A))).toString('utf-8').split('\n')
        expect(JSON.parse(lines[0])).toMatchObject({ v: 1, epoch: (await stateWrapper(r.fixture)).outboxEpoch })
        expect(lines[1]).toBe(replyRequest(KEY_A, 0, 'hello').header)
        expect(lines[2]).toBe('hello')
        const again = await append(r, KEY_A)
        expect(again.status).toBe(200)
        expect(await again.json()).toEqual({ exists: true })
        const different = await append(r, KEY_A, 0, 'other')
        expect(different.status).toBe(409)
        expect(await different.json()).toMatchObject({ code: 'schedule-outbox-conflict' })
        expect((await readdir(r.outbox)).filter((name) => name.includes('.tmp-'))).toEqual([])
    }, 60_000)

    test('T3-17. a viewer key, no token and an unknown key cannot append; the runner key cannot be used as a viewer', async () => {
        const r = await rig()
        const viewer = await r.viewer('POST', '/api/schedule/outbox', replyRequest(KEY_A, 0, 'x'))
        expect(viewer.status).toBe(403)
        expect(await viewer.json()).toMatchObject({ code: 'schedule-runner-only' })
        expect((await fetch(`${r.fixture.baseUrl}/api/schedule/outbox`, { method: 'POST' })).status).toBe(400)
        expect(existsSync(r.outbox)).toBe(false)
    }, 60_000)

    test('T3-17. bad shapes are 400 with no file: key shape, header limits in UTF-8 bytes, kind, body length', async () => {
        const r = await rig()
        const good = replyRequest(KEY_A, 0, 'hello')
        const wide = JSON.stringify({ v: 1, kind: 'reply', key: KEY_A, restoreGen: 0, at: 1, bodyBytes: 5, blob: { pad: 'é'.repeat(OUTBOX_LIMITS.headerBytes / 2 + 20) } })
        expect(wide.length).toBeLessThan(OUTBOX_LIMITS.headerBytes)
        expect(Buffer.byteLength(wide)).toBeGreaterThan(OUTBOX_LIMITS.headerBytes)
        const cases: [string, unknown][] = [
            ['an upper-case key', replyRequest('00000000-0000-4000-8000-00000000000A', 0, 'x')],
            ['a path-like key', replyRequest('../../x', 0, 'x')],
            ['a header over 32 KiB of UTF-8 bytes', { header: wide, body64: good.body64 }],
            ['a header with a newline', { header: `${good.header}\n`, body64: good.body64 }],
            ['kind other than reply', replyRequest(KEY_A, 0, 'x', { kind: 'other' })],
            ['a body that is not bodyBytes long', { header: good.header, body64: Buffer.from('hello!').toString('base64') }],
            ['a non-object', []],
        ]
        for (const [name, body] of cases) {
            const reply = await r.asRunner('POST', '/api/schedule/outbox', body)
            expect(reply.status, name).toBe(400)
        }
        expect(existsSync(r.outbox)).toBe(false)
    }, 60_000)

    test('T3-17. a reply over the body limit and a request over 6 MiB are 413 schedule-outbox-too-large', async () => {
        const r = await rig()
        const declared = await r.asRunner('POST', '/api/schedule/outbox', { header: replyRequest(KEY_A, 0, 'x', { bodyBytes: OUTBOX_LIMITS.bodyBytes + 1 }).header, body64: '' })
        expect(declared.status).toBe(413)
        expect(await declared.json()).toMatchObject({ code: 'schedule-outbox-too-large' })
        const huge = await r.asRunner('POST', '/api/schedule/outbox', { header: replyRequest(KEY_A, 0, 'x').header, body64: 'A'.repeat(7 * MIB) })
        expect(huge.status).toBe(413)
        expect(await huge.json()).toMatchObject({ code: 'schedule-outbox-too-large' })
        expect(existsSync(r.outbox)).toBe(false)
    }, 60_000)

    test('T3-17. a stale restoreGen is 409 stale; a missing state doc is 409 stale', async () => {
        const r = await rig()
        expect((await append(r, KEY_A, 5)).status).toBe(409)
        expect(await (await append(r, KEY_A, 5)).json()).toMatchObject({ code: 'schedule-outbox-stale' })
        expect(existsSync(recordPath(r, KEY_A))).toBe(false)

        const fresh = await start()
        const runner = await createKeyPair()
        await loginAndPair(fresh.baseUrl, fresh.saveDir, runner)
        const noDoc = await authedFetch(fresh.baseUrl, runner, 'POST', '/api/schedule/outbox', replyRequest(KEY_A, 0, 'x'))
        expect(noDoc.status).toBe(409)
        expect(await noDoc.json()).toMatchObject({ code: 'schedule-outbox-stale' })
    }, 60_000)

    test('T3-17. a process that does not hold the lock refuses with 423 and writes nothing', async () => {
        const workDir = await scratchWorkDir()
        const first = await rig({ workDir })
        const second = await start({ workDir })
        const reply = await authedFetch(second.baseUrl, first.runner, 'POST', '/api/schedule/outbox', replyRequest(KEY_A, 0, 'x'))
        expect(reply.status).toBe(423)
        expect(existsSync(first.outbox)).toBe(false)
        const consume = await (async () => {
            expect((await append(first, KEY_A)).status).toBe(200)
            const headers = { 'risu-auth': await second.authHeader() }
            return fetch(`${second.baseUrl}/api/schedule/outbox/${KEY_A}?as=deliver&restoreGen=0`, { method: 'DELETE', headers })
        })()
        expect(consume.status).toBe(423)
        expect(existsSync(recordPath(first, KEY_A))).toBe(true)
    }, 90_000)

    test('T3-17. a runner key unbound while its body is being read gets 403 and no file', async () => {
        const r = await rig()
        const body = JSON.stringify(replyRequest(KEY_A, 0, 'x'))
        const token = await r.runner.token()
        let release: () => void = () => undefined
        const headSent = new Promise<void>((resolve) => { release = resolve })
        const pending = postWithPartialBody(r.fixture.baseUrl, token, body, headSent, async () => {
            expect((await r.viewer('DELETE', '/api/schedule/runner')).status).toBe(200)
        })
        await new Promise<void>((resolve) => setTimeout(resolve, 300))
        release()
        const answer = await pending
        expect(answer.status).toBe(403)
        expect(JSON.parse(answer.text)).toMatchObject({ code: 'schedule-runner-only' })
        expect(existsSync(recordPath(r, KEY_A))).toBe(false)
    }, 60_000)
})

describe('caps (T3-17, T3-F3)', () => {
    test('T3-F3. at 256 records full is true and a new append is 409 full, an equal one is still exists and a different one a conflict; consuming one reopens it', async () => {
        const r = await rig()
        expect((await append(r, uuid(0))).status).toBe(200)
        const gen = (await stateWrapper(r.fixture)).outboxEpoch
        expect(await (await r.viewer('GET', '/api/schedule/runner')).json()).toMatchObject({ outboxFull: false })
        // Seeded while no process runs: the totals are counted when the next process takes the lock.
        await r.fixture.halt()
        await rm(join(r.fixture.saveDir, LOCK), { force: true })
        for (let index = 1; index < OUTBOX_LIMITS.count - 1; index++) {
            await writeRecord(r, uuid(index), gen, goodHeader(uuid(index)))
        }
        await r.fixture.restart()
        expect(await (await r.viewer('GET', '/api/schedule/runner')).json()).toMatchObject({ outboxFull: false })
        expect((await append(r, uuid(1000))).status).toBe(200)
        expect(await (await r.viewer('GET', '/api/schedule/runner')).json()).toMatchObject({ outboxFull: true })
        const full = await append(r, uuid(1001))
        expect(full.status).toBe(409)
        expect(await full.json()).toMatchObject({ code: 'schedule-outbox-full' })
        expect(existsSync(recordPath(r, uuid(1001)))).toBe(false)
        const equal = await append(r, uuid(1000))
        expect(equal.status).toBe(200)
        expect(await equal.json()).toEqual({ exists: true })
        expect((await append(r, uuid(1000), 0, 'different')).status).toBe(409)
        const consumed = await r.viewer('DELETE', `/api/schedule/outbox/${uuid(1000)}?as=dropped`)
        expect(await consumed.json()).toMatchObject({ code: expect.stringMatching(/deliverable/) })
        const removed = await r.viewer('DELETE', `/api/schedule/outbox/${uuid(1000)}?as=deliver&restoreGen=0`)
        expect(removed.status).toBe(200)
        expect(await (await r.viewer('GET', '/api/schedule/runner')).json()).toMatchObject({ outboxFull: false })
        expect((await append(r, uuid(1001))).status).toBe(200)
    }, 120_000)
})

describe('list, body read and consume (T3-18)', () => {
    test('T3-18. the runner key lists and reads but is refused on consume; the viewer reads ranges and consumes once', async () => {
        const r = await rig()
        await append(r, KEY_A, 0, 'hello world')
        const listed = await r.asRunner('GET', '/api/schedule/outbox')
        expect(listed.status, 'runner list').toBe(200)
        expect(await listed.json()).toMatchObject({ items: [{ key: KEY_A, class: 'deliver' }] })
        const read = await r.asRunner('GET', `/api/schedule/outbox/${KEY_A}/body?offset=0&len=5`)
        expect(read.status, 'runner body').toBe(200)
        expect(await read.json()).toEqual({ b64: Buffer.from('hello').toString('base64'), total: 11 })
        for (const as of ['deliver&restoreGen=0', 'dropped']) {
            const refused = await r.asRunner('DELETE', `/api/schedule/outbox/${KEY_A}?as=${as}`)
            expect(refused.status, as).toBe(403)
            expect(await refused.json(), as).toMatchObject({ code: 'schedule-runner-refused' })
        }
        expect(existsSync(recordPath(r, KEY_A))).toBe(true)
        for (const path of ['/api/schedule/outbox', `/api/schedule/outbox/${KEY_A}/body?offset=0&len=5`]) {
            expect((await fetch(`${r.fixture.baseUrl}${path}`)).status, path).toBe(400)
        }
        const stranger = await createKeyPair()
        for (const path of ['/api/schedule/outbox', `/api/schedule/outbox/${KEY_A}/body?offset=0&len=5`]) {
            const unknown = await authedFetch(r.fixture.baseUrl, stranger, 'GET', path)
            expect(unknown.status, path).toBeGreaterThanOrEqual(400)
            expect(unknown.status, path).toBeLessThan(500)
        }
        expect(await listItems(r)).toMatchObject([{ key: KEY_A, class: 'deliver' }])
        const range = await r.viewer('GET', `/api/schedule/outbox/${KEY_A}/body?offset=6&len=5`)
        expect(await range.json()).toEqual({ b64: Buffer.from('world').toString('base64'), total: 11 })
        const removed = await r.viewer('DELETE', `/api/schedule/outbox/${KEY_A}?as=deliver&restoreGen=0`)
        expect(removed.status).toBe(200)
        expect(await removed.json()).toMatchObject({ result: 'removed' })
        expect(await (await r.viewer('DELETE', `/api/schedule/outbox/${KEY_A}?as=deliver&restoreGen=0`)).json()).toEqual({ result: 'absent' })
        expect((await r.viewer('GET', `/api/schedule/outbox/${KEY_A}/body?offset=0&len=5`)).status).toBe(404)
    }, 60_000)

    test('T3-18. bad len, offset, key, class and cursor are 400', async () => {
        const r = await rig()
        await append(r, KEY_A, 0, 'hello')
        for (const query of ['offset=0&len=0', 'offset=0&len=65537', 'offset=0&len=-1', 'offset=0&len=1.5', 'offset=6&len=1', 'offset=-1&len=1', 'len=1', 'offset=0']) {
            expect((await r.viewer('GET', `/api/schedule/outbox/${KEY_A}/body?${query}`)).status, query).toBe(400)
        }
        expect((await r.viewer('GET', '/api/schedule/outbox/not-a-key/body?offset=0&len=1')).status).toBe(400)
        expect((await r.viewer('DELETE', '/api/schedule/outbox/not-a-key?as=dropped')).status).toBe(400)
        expect((await r.viewer('DELETE', `/api/schedule/outbox/${KEY_A}?as=other`)).status).toBe(400)
        expect((await r.viewer('DELETE', `/api/schedule/outbox/${KEY_A}?as=deliver`)).status).toBe(400)
        for (const query of ['?class=other', '?limit=0', '?limit=257', '?cursor=zzz']) {
            expect((await r.viewer('GET', `/api/schedule/outbox${query}`)).status, query).toBe(400)
        }
        expect(existsSync(recordPath(r, KEY_A))).toBe(true)
    }, 60_000)

    test('T3-18. list pages by cursor and limit and filters by class', async () => {
        const r = await rig()
        for (const key of [KEY_B, KEY_A, uuid(3)]) {
            await append(r, key)
        }
        const first = await (await r.viewer('GET', '/api/schedule/outbox?limit=2')).json() as { items: { key: string }[], next: string | null }
        expect(first.items.map((item) => item.key)).toEqual([KEY_A, KEY_B])
        expect(first.next).toBe(KEY_B)
        const second = await (await r.viewer('GET', `/api/schedule/outbox?limit=2&cursor=${KEY_B}`)).json() as { items: { key: string }[], next: string | null }
        expect(second.items.map((item) => item.key)).toEqual([uuid(3)])
        expect(second.next).toBeNull()
        expect(await listItems(r, '?class=dropped')).toEqual([])
    }, 60_000)

    test('T3-21s. after a committed clear every record is dropped and still readable; deliver is refused, dropped removes; a post-clear append is deliver; a late append is stale', async () => {
        const r = await rig()
        await append(r, KEY_A, 0, 'old')
        await clearDoc(r, 1)
        expect(await listItems(r)).toMatchObject([{ key: KEY_A, class: 'dropped' }])
        expect(await (await r.viewer('GET', `/api/schedule/outbox/${KEY_A}/body?offset=0&len=3`)).json()).toEqual({ b64: Buffer.from('old').toString('base64'), total: 3 })
        for (const gen of [0, 1]) {
            const refused = await r.viewer('DELETE', `/api/schedule/outbox/${KEY_A}?as=deliver&restoreGen=${gen}`)
            expect(refused.status).toBe(409)
            expect(await refused.json()).toMatchObject({ code: 'schedule-outbox-dropped' })
        }
        expect((await append(r, KEY_B, 0)).status).toBe(409)
        expect((await append(r, KEY_B, 1, 'new')).status).toBe(200)
        expect(await listItems(r, '?class=deliver')).toMatchObject([{ key: KEY_B, class: 'deliver' }])
        const deliverable = await r.viewer('DELETE', `/api/schedule/outbox/${KEY_B}?as=dropped`)
        expect(deliverable.status).toBe(409)
        expect(await deliverable.json()).toMatchObject({ code: 'schedule-outbox-deliverable' })
        const staleN = await r.viewer('DELETE', `/api/schedule/outbox/${KEY_B}?as=deliver&restoreGen=0`)
        expect(staleN.status).toBe(409)
        expect(existsSync(recordPath(r, KEY_B))).toBe(true)
        const removed = await r.viewer('DELETE', `/api/schedule/outbox/${KEY_A}?as=dropped`)
        expect(await removed.json()).toMatchObject({ result: 'removed' })
        expect(existsSync(recordPath(r, KEY_A))).toBe(false)
    }, 60_000)

    test('T3-18. a consume with the doc rewritten on disk by another writer is 409 and unlinks nothing, also when only the epoch changed', async () => {
        const r = await rig()
        await append(r, KEY_A)
        const wrapper = await stateWrapper(r.fixture)
        await writeFile(join(r.fixture.saveDir, STATE), encodeStateFile({ rev: wrapper.rev, doc: wrapper.doc, extra: { outboxEpoch: 'f'.repeat(32) } }))
        const epochOnly = await r.viewer('DELETE', `/api/schedule/outbox/${KEY_A}?as=deliver&restoreGen=0`)
        expect(epochOnly.status).toBe(409)
        expect(existsSync(recordPath(r, KEY_A))).toBe(true)

        await writeFile(join(r.fixture.saveDir, STATE), 'torn')
        const torn = await r.viewer('DELETE', `/api/schedule/outbox/${KEY_A}?as=dropped`)
        expect(torn.status).toBe(409)
        const unreadable = await r.viewer('DELETE', `/api/schedule/outbox/${KEY_A}?as=dropped`)
        expect(unreadable.status).toBe(409)
        expect(await unreadable.json()).toMatchObject({ code: 'schedule-unreadable' })
        expect((await r.viewer('GET', '/api/schedule/outbox')).status).toBe(409)
        expect(existsSync(recordPath(r, KEY_A))).toBe(true)
    }, 60_000)
})

describe('records of a newer producer (T3-24)', () => {
    test('T3-24. each edited record lists unreadable, refuses both consume forms and the body read, and its bytes stay; unknown members still deliver', async () => {
        const r = await rig()
        const epoch = (await stateWrapper(r.fixture)).outboxEpoch
        const swapServerLine = (line: string) => (bytes: Buffer) => Buffer.concat([Buffer.from(`${line}\n`), bytes.subarray(bytes.indexOf(10) + 1)])
        const written = new Map<string, Buffer>()
        const unreadable: [number, string, Buffer][] = [
            [1, 'header v 2', await writeRecord(r, uuid(1), epoch, goodHeader(uuid(1), { v: 2 }))],
            [2, 'server v 2', await writeRecord(r, uuid(2), epoch, goodHeader(uuid(2)), 'abc', swapServerLine(JSON.stringify({ v: 2, epoch, storedAt: 1 })))],
            [3, 'kind x', await writeRecord(r, uuid(3), epoch, goodHeader(uuid(3), { kind: 'x' }))],
            [4, 'needs a token', await writeRecord(r, uuid(4), epoch, goodHeader(uuid(4), { needs: ['future-token'] }))],
            [5, 'an unparseable line', await writeRecord(r, uuid(5), epoch, goodHeader(uuid(5)), 'abc', swapServerLine('{torn'))],
            [6, 'a key mismatch', await writeRecord(r, uuid(6), epoch, goodHeader(uuid(7)))],
            [8, 'a size mismatch', await writeRecord(r, uuid(8), epoch, goodHeader(uuid(8)), 'abc', (bytes) => Buffer.concat([bytes, Buffer.from('x')]))],
        ]
        const unknownMembers = await writeRecord(r, uuid(9), epoch, goodHeader(uuid(9), { futureMember: { a: 1 } }), 'abc', swapServerLine(JSON.stringify({ v: 1, epoch, storedAt: 1, future: true })))
        for (const [n, , bytes] of unreadable) {
            written.set(uuid(n), bytes)
        }
        const items = await listItems(r)
        const classOf = (key: string) => items.find((item) => item.key === key)?.class
        for (const [n, name] of unreadable) {
            expect(classOf(uuid(n)), name).toBe('unreadable')
            const key = uuid(n)
            const body = await r.viewer('GET', `/api/schedule/outbox/${key}/body?offset=0&len=3`)
            expect(body.status, `${name} body`).toBe(409)
            expect(await body.json(), `${name} body`).toMatchObject({ code: 'schedule-outbox-unreadable' })
            for (const query of ['as=deliver&restoreGen=0', 'as=dropped']) {
                const reply = await r.viewer('DELETE', `/api/schedule/outbox/${key}?${query}`)
                expect(reply.status, `${name} ${query}`).toBe(409)
                expect(await reply.json(), `${name} ${query}`).toMatchObject({ code: 'schedule-outbox-unreadable' })
            }
            expect((await readFile(recordPath(r, key))).equals(written.get(key) as Buffer), `${name} bytes`).toBe(true)
        }
        expect(classOf(uuid(9))).toBe('deliver')
        expect((await readFile(recordPath(r, uuid(9)))).equals(unknownMembers)).toBe(true)
        expect((await r.viewer('GET', `/api/schedule/outbox/${uuid(9)}/body?offset=0&len=3`)).status).toBe(200)
    }, 60_000)

    test('T3-24. an outbox left by a clean shutdown and a lock removal is listed again after a restart', async () => {
        const r = await rig()
        await append(r, KEY_A)
        await r.fixture.halt()
        await rm(join(r.fixture.saveDir, LOCK), { force: true })
        await r.fixture.restart()
        expect(await listItems(r)).toMatchObject([{ key: KEY_A, class: 'deliver' }])
    }, 60_000)
})
