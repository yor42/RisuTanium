// @vitest-environment node
/**
 * The waiting calls of paused scheduled runs on the Node server: the store and the routes. Entries come from the real entry
 * builder (`pausedCall.ts`). Rows that need a clock, a fault or a held revision queue drive the real modules directly over a real
 * save directory; the others go through the routes of a real `server.cjs` child process. Edited entry files are what a newer
 * writer would leave.
 */
import { createRequire } from 'node:module'
import { existsSync, readFileSync, readdirSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { copyFile, rename, rm } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import {
    change, cleanupTempDirs, createOutboxRig, createRandom, createStateRig, errorWithCode, writeStateDoc, type StateRig,
} from '../../../../storage/tests/scheduleTestHarness'
import { startNodeServer, type NodeServerFixture } from '../../../../storage/tests/nodeServerFixture'
import { FAST_RUNNER_POLL, authedFetch, createKeyPair, loginAndPair, type TestKeyPair } from '../../../../storage/tests/nodeScheduleKeys'
import { irisCardsMember } from '../../conversations/irisCards'
import { cardsHeader, readCardsRecord } from '../cardsRecord'
import { buildPauseEntry, PAUSE_CARDS_BYTES, type PauseEntry, type PauseEntryInput } from '../pausedCall'
import { schedRecordKey } from '../scheduleRecordKey'

type Answer = { status: number, body: Record<string, unknown> }
type Outbox = {
    append(request: { header: string, body64: string }): Answer
    list(query: Record<string, unknown>): Answer
    consume(input: { key: string, as: string, restoreGen?: number }): Answer
}
type Pauses = {
    create(request: unknown, recheck?: () => Answer | null): Answer
    list(): Answer
    readOne(key: string): Promise<Answer>
    answer(key: string, request: unknown): Promise<Answer>
    claim(key: string, request: unknown): Promise<Answer>
    proceed(key: string, request: unknown): Promise<Answer>
    again(key: string, request: unknown): Promise<Answer>
    finish(key: string, request: unknown): Answer
    remove(key: string): Answer
    releaseEntry(key: string, landing?: boolean): boolean
}

const requireCjs = createRequire(import.meta.url)
const SERVER_DIR = '../../../../../../server/node'
const { createSchedulePauses } = requireCjs(`${SERVER_DIR}/schedulePauses.cjs`) as { createSchedulePauses(options: Record<string, unknown>): Pauses }
const { createScheduleOutbox, OUTBOX_LIMITS } = requireCjs(`${SERVER_DIR}/scheduleOutbox.cjs`) as {
    createScheduleOutbox(options: Record<string, unknown>): Outbox
    OUTBOX_LIMITS: Record<string, number>
}

const ASSISTANT = '11111111-2222-4333-8444-555555555555'
const HOUR = 3_600_000
const EPOCH = 'e'.repeat(32)
const PAUSES = '__schedule-pauses'
const GRANTS_HEX = Buffer.from('consent/workspace-tool-grants.json', 'utf-8').toString('hex')
const keyOf = (n: number) => schedRecordKey(`item-${n}`, '2026-12-25T10:00', 1_000_000 + n, 6)

function entryInput(overrides: Partial<PauseEntryInput> = {}): PauseEntryInput {
    return {
        blob: { kind: 'sched', v: 1, id: 'item', slot: '2026-12-25T10:00', slotAt: 1_000_000, conversationId: 'c', stamp: 's', text: 't' },
        arm: { hash: 'h'.repeat(64), at: 10 },
        itemAt: 20,
        assistant: ASSISTANT,
        call: { name: 'folder_write', url: 'internal:folder', args: { path: 'notes.txt', content: 'hello' }, pre: 'absent' },
        request: { summary: 'write notes.txt', kind: 'mutating', view: { action: [], instructionTarget: false, replacement: null, offerAlways: false } },
        report: { ran: 0, policy: 'deny', rows: [], overflow: 0, undo: null },
        external: null,
        ...overrides,
    }
}

function builtEntry(overrides: Partial<PauseEntryInput> = {}): PauseEntry {
    const entry = buildPauseEntry(entryInput(overrides))
    if (entry === null) {
        throw new Error('the entry builder refused')
    }
    return entry
}

const createBody = (key: string, extra: Record<string, unknown> = {}) => ({ key, restoreGen: 0, hours: 24, pause: builtEntry(), ...extra })

function landingHeader(key: string, extra: { call?: Record<string, unknown>, header?: Record<string, unknown> } = {}): string {
    return JSON.stringify({
        v: 1, kind: 'reply', key, restoreGen: 0, at: 5, needs: ['paused-call'], bodyBytes: 0,
        blob: { ...builtEntry().blob, call: extra.call ?? { name: 'folder_write', summary: 'notes.txt', outcome: 'ran' } },
        ...extra.header,
    })
}

const entryFile = (saveDir: string, key: string) => join(saveDir, PAUSES, `${key}.json`)
const readEntry = (saveDir: string, key: string) => JSON.parse(readFileSync(entryFile(saveDir, key), 'utf8')) as Record<string, unknown>
const bytesOf = (saveDir: string, key: string) => readFileSync(entryFile(saveDir, key), 'utf8')
const editEntry = (saveDir: string, key: string, edit: (entry: Record<string, unknown>) => void) => {
    const entry = readEntry(saveDir, key)
    edit(entry)
    writeFileSync(entryFile(saveDir, key), JSON.stringify(entry))
}

/* ------------------------------------------------------------- module rig */

interface ModuleRig {
    rig: StateRig
    pauses: Pauses
    outbox: Outbox
    now: { value: number }
    auth: { grants: number, epoch: string | null }
    transaction<T>(fn: () => T | Promise<T>): Promise<T>
    /** Makes the pause directory sync fail until cleared. */
    failPauseSync: { on: boolean }
    create(n: number, extra?: Record<string, unknown>): string
    answerOnce(key: string, question?: number): Promise<Answer>
}

function moduleRig(options: { restoreGen?: number, outboxCount?: number, onStored?: (question: unknown) => void } = {}): ModuleRig {
    const rig = createStateRig()
    writeStateDoc(rig.dir, 1, { restoreGen: options.restoreGen ?? 0 }, { outboxEpoch: EPOCH })
    const now = { value: 1_800_000_000_000 }
    const auth: ModuleRig['auth'] = { grants: 3, epoch: 'a'.repeat(32) }
    const failPauseSync = { on: false }
    const pauseDir = resolve(rig.dir, PAUSES)
    const PAUSE_FD = -77
    const base = rig.rec.fs
    const fs: typeof base = {
        ...base,
        openSync: (target, flags, mode) => (resolve(target) === pauseDir && flags === 'r' ? PAUSE_FD : base.openSync(target, flags, mode)),
        fsyncSync: (fd) => {
            if (fd !== PAUSE_FD) {
                base.fsyncSync(fd)
                return
            }
            rig.rec.log.push({ op: 'fsyncSync', label: 'pause-dir' })
            if (failPauseSync.on) {
                throw errorWithCode('EIO')
            }
        },
        closeSync: (fd) => {
            if (fd !== PAUSE_FD) {
                base.closeSync(fd)
            }
        },
    }
    let tail: Promise<unknown> = Promise.resolve()
    const transaction = <T,>(fn: () => T | Promise<T>): Promise<T> => {
        const result = tail.then(fn, fn)
        tail = result.then(() => undefined, () => undefined)
        return result
    }
    const releases: { pauses?: Pauses } = {}
    const outbox = createScheduleOutbox({
        fs, saveDir: rig.dir, lease: rig.lease, state: rig.state, randomBytes: createRandom(3),
        releaseEntry: (key: string, landing: boolean) => releases.pauses?.releaseEntry(key, landing) ?? false,
        limits: { ...OUTBOX_LIMITS, count: options.outboxCount ?? OUTBOX_LIMITS.count },
    })
    const pauses = createSchedulePauses({
        fs, saveDir: rig.dir, lease: rig.lease, state: rig.state, outbox, transaction, randomBytes: createRandom(5),
        grantsRevision: () => auth.grants, epochOf: () => auth.epoch, wallNow: () => now.value,
        ...(options.onStored === undefined ? {} : { onStored: options.onStored }),
    })
    releases.pauses = pauses
    return {
        rig, pauses, outbox, now, auth, transaction, failPauseSync,
        create(n, extra = {}) {
            const key = keyOf(n)
            expect(pauses.create(createBody(key, { restoreGen: options.restoreGen ?? 0, ...extra })).status).toBe(200)
            return key
        },
        answerOnce: (key, question = 1) => pauses.answer(key, { question, d: 'once', auth: { epoch: auth.epoch, grants: auth.grants } }),
    }
}

/* ------------------------------------------------------------- server rig */

let fixtures: NodeServerFixture[] = []

afterEach(async () => {
    for (const fixture of fixtures) {
        await fixture.stop()
    }
    fixtures = []
    cleanupTempDirs()
}, 60_000)

interface ServerRig {
    fixture: NodeServerFixture
    runner: TestKeyPair
    viewer(method: string, path: string, body?: unknown): Promise<Response>
    asRunner(method: string, path: string, body?: unknown): Promise<Response>
    create(n: number): Promise<string>
    full(key: string): Promise<Record<string, unknown> & { auth: { epoch: string | null, grants: number }, question: number, state: string }>
    answerOnce(key: string, auth?: unknown, question?: number): Promise<Response>
    claim(key: string, id?: string): Promise<Response>
    finish(key: string, id: string | null, extra?: Parameters<typeof landingHeader>[1]): Promise<Response>
    writeGrants(text: string): Promise<void>
    removeGrants(): Promise<void>
    folder(on: boolean): Promise<void>
    restart(): Promise<void>
}

async function serverRig(): Promise<ServerRig> {
    const fixture = await startNodeServer({ env: { ...FAST_RUNNER_POLL } })
    fixtures.push(fixture)
    const runner = await createKeyPair()
    await loginAndPair(fixture.baseUrl, fixture.saveDir, runner)
    const viewer = async (method: string, path: string, body?: unknown) => {
        const headers: Record<string, string> = { 'risu-auth': await fixture.authHeader() }
        if (body !== undefined) {
            headers['content-type'] = 'application/json'
        }
        return fetch(`${fixture.baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    }
    const asRunner = (method: string, path: string, body?: unknown) => authedFetch(fixture.baseUrl, runner, method, path, body)
    expect((await viewer('PUT', '/api/schedule/state', { kind: 'change', ifRev: 0, writeId: 'a'.repeat(32), doc: {} })).status).toBe(200)
    const storage = async (path: string, method: string, body?: string) => {
        const headers: Record<string, string> = { 'risu-auth': await fixture.authHeader(), 'file-path': GRANTS_HEX }
        if (body !== undefined) {
            headers['content-type'] = 'application/octet-stream'
        }
        expect((await fetch(`${fixture.baseUrl}${path}`, { method, headers, body })).status).toBe(200)
    }
    const self: ServerRig = {
        fixture, runner, viewer, asRunner,
        async create(n) {
            const key = keyOf(n)
            expect((await asRunner('POST', '/api/schedule/pauses', createBody(key))).status).toBe(200)
            return key
        },
        full: async (key) => await (await viewer('GET', `/api/schedule/pauses/${key}`)).json() as Awaited<ReturnType<ServerRig['full']>>,
        async answerOnce(key, auth, question = 1) {
            const shown = auth ?? (await self.full(key)).auth
            return viewer('POST', `/api/schedule/pauses/${key}/answer`, { question, d: 'once', auth: shown })
        },
        claim: (key, id = 'claim-1') => asRunner('POST', `/api/schedule/pauses/${key}/claim`, { claim: id }),
        finish: (key, id, extra) => asRunner('POST', `/api/schedule/pauses/${key}/finish`, { claim: id, header: landingHeader(key, extra) }),
        writeGrants: (text) => storage('/api/write', 'POST', text),
        removeGrants: () => storage('/api/remove', 'GET'),
        async folder(on) {
            expect((await viewer('PUT', `/api/workspace/${ASSISTANT}/switch`, { on })).status).toBe(200)
        },
        async restart() {
            await fixture.halt()
            await rm(join(fixture.saveDir, '__schedule.lock'), { force: true })
            await fixture.restart()
        },
    }
    await self.folder(true)
    await self.writeGrants('{"v":1}')
    return self
}

const codeOf = async (reply: Response) => (await reply.json() as { code?: string }).code

/** Sends the first bytes of a JSON body, runs `between`, then sends the rest. */
async function postInTwoParts(rig: ServerRig, path: string, body: unknown, between: () => Promise<void>): Promise<{ status: number, text: string }> {
    const token = await rig.runner.token()
    const buffer = Buffer.from(JSON.stringify(body))
    return new Promise((done, fail) => {
        const req = httpRequest(`${rig.fixture.baseUrl}${path}`, { method: 'POST', headers: { 'risu-auth': token, 'content-type': 'application/json', 'content-length': String(buffer.length) } }, (res) => {
            const chunks: Buffer[] = []
            res.on('data', (chunk: Buffer) => chunks.push(chunk))
            res.on('end', () => done({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf-8') }))
        })
        req.on('error', fail)
        req.write(buffer.subarray(0, 10))
        setTimeout(() => between().then(() => req.end(buffer.subarray(10)), fail), 300)
    })
}

/* ------------------------------------------------------------------- tests */

describe('the outbox token (O1)', () => {
    test('O1. a reply that needs paused-call is stored and an unknown token is still refused', () => {
        const rig = createOutboxRig()
        writeStateDoc(rig.dir, 1, { restoreGen: 0 }, { outboxEpoch: EPOCH })
        const append = (needs: string[], n: number) => rig.outbox.append({
            header: JSON.stringify({ v: 1, kind: 'reply', key: keyOf(n), restoreGen: 0, at: 1, needs, bodyBytes: 0, blob: {} }),
            body64: '',
        })
        expect(append(['paused-call'], 1).status).toBe(200)
        expect(append(['future-token'], 2).status).toBe(400)
    })
})

describe('what an entry holds (P1)', () => {
    test('P1. members a create does not list are not stored', () => {
        const rig = moduleRig()
        const key = keyOf(1)
        const pause = builtEntry()
        const marked = { apiKey: 'sk-PRIVATE-KEY', output: 'EARLIER-OUTPUT' }
        const request = createBody(key, { ...marked, pause: { ...pause, ...marked, arm: { ...pause.arm, ...marked }, ask: { ...pause.ask, ...marked } } })

        expect(rig.pauses.create(request).status).toBe(200)

        const stored = bytesOf(rig.rig.dir, key)
        expect(stored).toContain('hello')
        expect(stored).not.toContain('sk-PRIVATE-KEY')
        expect(stored).not.toContain('EARLIER-OUTPUT')
    })
})

describe('an entry this build cannot read, and unknown members (P2)', () => {
    test('P2. a newer version or an unknown state is kept byte for byte and never acted on', async () => {
        for (const edit of [(entry: Record<string, unknown>) => { entry.v = 2 }, (entry: Record<string, unknown>) => { entry.state = 'ran' }]) {
            const m = moduleRig()
            const key = m.create(1)
            editEntry(m.rig.dir, key, edit)
            const before = bytesOf(m.rig.dir, key)
            expect(m.pauses.list().body.items).toEqual([{ key, class: 'unreadable' }])
            expect((await m.pauses.readOne(key)).body).toEqual({ key, class: 'unreadable' })
            expect((await m.answerOnce(key)).body.code).toBe('pause-state')
            expect((await m.pauses.claim(key, { claim: 'c1' })).body.code).toBe('pause-state')
            expect(m.pauses.finish(key, { claim: null, header: landingHeader(key) }).body.code).toBe('pause-state')
            expect(m.pauses.create(createBody(key)).body.code).toBe('schedule-pause-conflict')
            expect(bytesOf(m.rig.dir, key)).toBe(before)
        }
    })

    test('P2. unknown members survive the answer and the claim', async () => {
        const m = moduleRig()
        const key = m.create(1)
        editEntry(m.rig.dir, key, (entry) => {
            entry.done = [{ step: 1 }]
            ;(entry.pause as { ask: Record<string, unknown> }).ask.later = 'x'
        })
        expect((await m.answerOnce(key)).status).toBe(200)
        expect(readEntry(m.rig.dir, key)).toMatchObject({ state: 'answered', done: [{ step: 1 }], pause: { ask: { later: 'x' } } })
        expect((await m.pauses.claim(key, { claim: 'c1' })).status).toBe(200)
        expect(readEntry(m.rig.dir, key)).toMatchObject({ state: 'resuming', done: [{ step: 1 }], pause: { ask: { later: 'x' } } })
    })
})

describe('roles (P3)', () => {
    test('P3. each role is refused on the other role\'s routes, and no token is refused on all', async () => {
        const r = await serverRig()
        const key = await r.create(1)
        const caps = await (await r.viewer('GET', '/api/caps')).json() as Record<string, unknown>
        expect(caps.schedulePause).toBe(1)
        expect(caps.scheduleContinue).toBe(1)
        const auth = (await r.full(key)).auth
        const before = bytesOf(r.fixture.saveDir, key)
        const runnerRefused = [
            ['POST', `/api/schedule/pauses/${key}/answer`, { question: 1, d: 'once', auth }],
            ['DELETE', `/api/schedule/pauses/${key}`, undefined],
        ] as const
        for (const [method, path, body] of runnerRefused) {
            const reply = await r.asRunner(method, path, body)
            expect(reply.status, path).toBe(403)
            expect(await codeOf(reply), path).toBe('schedule-runner-refused')
        }
        const viewerRefused = [
            ['POST', '/api/schedule/pauses', createBody(keyOf(2))],
            ['POST', `/api/schedule/pauses/${key}/claim`, { claim: 'c1' }],
            ['POST', `/api/schedule/pauses/${key}/finish`, { claim: null, header: landingHeader(key) }],
            ['POST', `/api/schedule/pauses/${key}/continue`, { claim: 'c1' }],
            ['POST', `/api/schedule/pauses/${key}/again`, { claim: 'c1', hours: 24, pause: pauseWithRun(runOf(2)) }],
        ] as const
        for (const [method, path, body] of viewerRefused) {
            const reply = await r.viewer(method, path, body)
            expect(reply.status, path).toBe(403)
            expect(await codeOf(reply), path).toBe('schedule-runner-only')
        }
        for (const [method, path] of [['GET', '/api/schedule/pauses'], ['GET', `/api/schedule/pauses/${key}`], ...viewerRefused, ...runnerRefused] as const) {
            expect((await fetch(`${r.fixture.baseUrl}${path}`, { method })).status, path).toBe(400)
        }
        for (const reply of [await r.asRunner('GET', '/api/schedule/pauses'), await r.viewer('GET', '/api/schedule/pauses'), await r.asRunner('GET', `/api/schedule/pauses/${key}`)]) {
            expect(reply.status).toBe(200)
            expect(reply.headers.get('cache-control')).toBe('no-store')
        }
        expect(bytesOf(r.fixture.saveDir, key)).toBe(before)
        expect(existsSync(entryFile(r.fixture.saveDir, keyOf(2)))).toBe(false)
    }, 90_000)

    test('P3. a runner key unbound while its body is read creates, claims and finishes nothing', async () => {
        const unpaired = async (path: (key: string) => string, body: (key: string) => unknown, check: (r: ServerRig, key: string) => void, prepare = true) => {
            const r = await serverRig()
            const key = keyOf(1)
            if (prepare) {
                await r.create(1)
                expect((await r.answerOnce(key)).status).toBe(200)
            }
            const reply = await postInTwoParts(r, path(key), body(key), async () => {
                expect((await r.viewer('DELETE', '/api/schedule/runner')).status).toBe(200)
            })
            expect(reply.status).toBe(403)
            expect(JSON.parse(reply.text)).toMatchObject({ code: 'schedule-runner-only' })
            check(r, key)
        }
        await unpaired(() => '/api/schedule/pauses', (key) => createBody(key), (r, key) => {
            expect(existsSync(entryFile(r.fixture.saveDir, key))).toBe(false)
        }, false)
        await unpaired((key) => `/api/schedule/pauses/${key}/claim`, () => ({ claim: 'c1' }), (r, key) => {
            expect(readEntry(r.fixture.saveDir, key).state).toBe('answered')
        })
        await unpaired((key) => `/api/schedule/pauses/${key}/finish`, (key) => ({ claim: null, header: landingHeader(key) }), (r, key) => {
            expect(existsSync(entryFile(r.fixture.saveDir, key))).toBe(true)
        })
    }, 120_000)
})

describe('durability (P4)', () => {
    const order = (ops: string[], first: RegExp, second: RegExp) => {
        const a = ops.findIndex((op) => first.test(op))
        const b = ops.findIndex((op) => second.test(op))
        expect(a, `${first}`).toBeGreaterThanOrEqual(0)
        expect(b, `${second}`).toBeGreaterThan(a)
    }

    test('P4. the temp file is synced before the rename and the directory after it, before the 200', async () => {
        const m = moduleRig()
        const key = keyOf(1)
        const check = async (run: () => Answer | Promise<Answer>) => {
            m.rig.rec.clearLog()
            expect((await run()).status).toBe(200)
            const ops = m.rig.rec.ops()
            order(ops, /^fsyncSync .*\.json\.tmp-/, /^renameSync .*\.json\.tmp-/)
            order(ops, /^renameSync .*\.json\.tmp-/, /^fsyncSync pause-dir$/)
        }
        await check(() => m.pauses.create(createBody(key)))
        await check(() => m.answerOnce(key))
        await check(() => m.pauses.claim(key, { claim: 'c1' }))
    })

    test('P4. a first try that failed at the directory sync is synced by the repeat, and fails again while the sync does', async () => {
        const m = moduleRig()
        const key = keyOf(1)
        const steps: (() => Answer | Promise<Answer>)[] = [
            () => m.pauses.create(createBody(key)),
            () => m.answerOnce(key),
            () => m.pauses.claim(key, { claim: 'c1' }),
        ]
        for (const step of steps) {
            m.failPauseSync.on = true
            expect((await step()).status).toBe(500)
            expect((await step()).status).toBe(500)
            m.failPauseSync.on = false
            m.rig.rec.clearLog()
            const repeat = await step()
            expect(repeat).toMatchObject({ status: 200, body: { exists: true } })
            expect(m.rig.rec.ops()).toContain('fsyncSync pause-dir')
        }
    })
})

describe('expiry, order of answers and repeats (P5)', () => {
    test('P5. the wait is clamped to 1 h and 7 d on the server clock', () => {
        const m = moduleRig()
        for (const [n, hours, expected] of [[1, 0.001, HOUR], [2, 5000, 7 * 24 * HOUR], [3, 24, 24 * HOUR]] as const) {
            const key = m.create(n, { hours })
            expect(readEntry(m.rig.dir, key)).toMatchObject({ storedAt: m.now.value, expires: m.now.value + expected, question: 1, state: 'waiting' })
        }
    })

    test('P5. a late answer and a late claim are refused', async () => {
        const m = moduleRig()
        const answered = m.create(1, { hours: 1 })
        expect((await m.answerOnce(answered)).status).toBe(200)
        const waiting = m.create(2, { hours: 1 })
        m.now.value += HOUR
        expect((await m.answerOnce(waiting)).body.code).toBe('pause-state')
        expect((await m.pauses.claim(answered, { claim: 'c1' })).body.code).toBe('pause-state')
        expect(readEntry(m.rig.dir, answered).state).toBe('answered')
    })

    test('P5. the first answer wins, the same one repeats as exists, and another question or a missing auth is refused', async () => {
        const m = moduleRig()
        const key = m.create(1)
        const auth = { epoch: m.auth.epoch, grants: m.auth.grants }
        expect((await m.pauses.answer(key, { question: 2, d: 'once', auth })).body.code).toBe('pause-state')
        expect((await m.pauses.answer(key, { question: 1, d: 'once' })).status).toBe(400)
        expect((await m.pauses.answer(key, { d: 'deny' })).status).toBe(400)
        expect((await m.answerOnce(key)).body).toMatchObject({ stored: true })
        expect((await m.pauses.answer(key, { question: 1, d: 'deny' })).body.code).toBe('pause-state')
        expect(readEntry(m.rig.dir, key)).toMatchObject({ answer: { d: 'once' } })
        expect((await m.answerOnce(key)).body).toMatchObject({ exists: true })
        expect((await m.pauses.claim(key, { claim: 'c1' })).status).toBe(200)
        expect((await m.answerOnce(key)).body).toMatchObject({ exists: true })
        expect((await m.pauses.claim(key, { claim: 'c1' })).body).toMatchObject({ exists: true })
        expect((await m.pauses.claim(key, { claim: 'other' })).body.code).toBe('pause-state')
    })
})

describe('revocation (P6)', () => {
    const revocations: [string, (r: ServerRig) => Promise<void>][] = [
        ['a row revoked', (r) => r.writeGrants('{"v":1,"rows":[]}')],
        ['revoke-all', (r) => r.writeGrants('{"v":1}')],
        ['revoked and the same row added again', async (r) => { await r.writeGrants('{"v":1,"rows":[]}'); await r.writeGrants('{"v":1}') }],
        ['the file removed', (r) => r.removeGrants()],
        ['revoked, then the server restarted', async (r) => { await r.writeGrants('{"v":1,"rows":[]}'); await r.restart() }],
        ['the folder off and on', async (r) => { await r.folder(false); await r.folder(true) }],
    ]

    test.each(revocations)('P6. %s: the approval reads as waiting with question 2 and only a new one is claimed', async (_name, revoke) => {
        const r = await serverRig()
        const key = await r.create(1)
        const shown = (await r.full(key)).auth
        expect((await r.answerOnce(key, shown)).status).toBe(200)
        await revoke(r)
        const listed = (await (await r.asRunner('GET', '/api/schedule/pauses')).json() as { items: Record<string, unknown>[] }).items
        expect(listed).toMatchObject([{ key, state: 'waiting', question: 2 }])
        expect(listed[0].answer).toBeUndefined()
        expect(await r.full(key)).toMatchObject({ state: 'waiting', question: 2 })
        expect(await codeOf(await r.claim(key))).toBe('pause-state')
        expect(await codeOf(await r.answerOnce(key, shown, 1))).toBe('pause-state')
        expect((await r.answerOnce(key, undefined, 2)).status).toBe(200)
        expect((await r.claim(key)).status).toBe(200)
    }, 90_000)

    test('P6. an approval shown before a revoke or a folder toggle, whose only request arrives after it, is refused', async () => {
        const r = await serverRig()
        const changes: ((rig: ServerRig) => Promise<void>)[] = [
            (rig) => rig.writeGrants('{"v":1,"rows":[]}'),
            async (rig) => { await rig.folder(false); await rig.folder(true) },
        ]
        for (const [index, change] of changes.entries()) {
            const key = await r.create(index + 1)
            const shown = (await r.full(key)).auth
            await change(r)
            expect(await codeOf(await r.answerOnce(key, shown))).toBe('pause-state')
            expect(await r.full(key)).toMatchObject({ state: 'waiting', question: 1 })
            expect((await r.answerOnce(key)).status).toBe(200)
            expect((await r.claim(key)).status).toBe(200)
        }
    }, 90_000)

    test('P6. a deny is accepted after a grants write and is never voided', async () => {
        const r = await serverRig()
        const key = await r.create(1)
        const shown = (await r.full(key)).auth
        await r.writeGrants('{"v":1,"rows":[]}')
        expect((await r.viewer('POST', `/api/schedule/pauses/${key}/answer`, { question: 1, d: 'deny' })).status).toBe(200)
        await r.writeGrants('{"v":1}')
        expect(await r.full(key)).toMatchObject({ state: 'answered', question: 1, answer: { d: 'deny' } })
        expect(await codeOf(await r.answerOnce(key, shown))).toBe('pause-state')
        expect(await codeOf(await r.answerOnce(key))).toBe('pause-state')
        expect(await r.full(key)).toMatchObject({ answer: { d: 'deny' } })
    }, 90_000)

    test('P6. a copy of the same grants file on disk, and a plain restart, void nothing', async () => {
        const r = await serverRig()
        const key = await r.create(1)
        expect((await r.answerOnce(key)).status).toBe(200)
        const grants = join(r.fixture.saveDir, GRANTS_HEX)
        await copyFile(grants, `${grants}.copy`)
        await rename(`${grants}.copy`, grants)
        utimesSync(grants, new Date(2030, 0, 1), new Date(2030, 0, 1))
        expect(await r.full(key)).toMatchObject({ state: 'answered', question: 1 })
        await r.restart()
        expect(await r.full(key)).toMatchObject({ state: 'answered', question: 1 })
        expect((await r.claim(key)).status).toBe(200)
    }, 90_000)
})

describe('landing and the outbox (P7)', () => {
    const landed = (m: ModuleRig, key: string) => (m.outbox.list({}).body.items as { key: string }[]).map((item) => item.key).includes(key)

    test('P7. a removal that fails after the append leaves the record listed, and the consume removes the entry first', () => {
        const m = moduleRig()
        const key = m.create(1)
        m.rig.rec.fail('unlinkSync', `${key}.json`, { code: 'EPERM' })
        expect(m.pauses.finish(key, { claim: null, header: landingHeader(key) }).body).toMatchObject({ stored: true })
        expect(landed(m, key)).toBe(true)
        expect(m.pauses.list().body.items).toEqual([])
        expect(m.pauses.finish(key, { claim: null, header: landingHeader(key) }).body).toMatchObject({ exists: true })
        const refused = m.outbox.consume({ key, as: 'deliver', restoreGen: 0 })
        expect(refused.status).toBe(500)
        expect(landed(m, key)).toBe(true)
        m.rig.rec.clearFaults()
        expect(m.outbox.consume({ key, as: 'deliver', restoreGen: 0 }).body).toMatchObject({ result: 'removed' })
        expect(existsSync(entryFile(m.rig.dir, key))).toBe(false)
    })

    test('P7. a consume that is refused or finds no record leaves the entry', () => {
        const m = moduleRig()
        const key = m.create(1)
        expect(m.outbox.consume({ key, as: 'deliver', restoreGen: 0 }).body).toEqual({ result: 'absent' })
        expect(existsSync(entryFile(m.rig.dir, key))).toBe(true)
        expect(m.outbox.append({ header: landingHeader(key), body64: '' }).status).toBe(200)
        expect(m.outbox.consume({ key, as: 'dropped' }).body).toMatchObject({ code: 'schedule-outbox-deliverable' })
        expect(m.outbox.consume({ key, as: 'deliver', restoreGen: 1 }).body).toMatchObject({ code: 'schedule-outbox-dropped' })
        expect(existsSync(entryFile(m.rig.dir, key))).toBe(true)
    })

    test('P7. an append whose directory sync fails keeps the entry until a sync works', () => {
        const m = moduleRig()
        const key = m.create(1)
        m.rig.rec.fail('fsyncSync', 'outbox-dir', { code: 'EIO' })
        expect(m.pauses.finish(key, { claim: null, header: landingHeader(key) }).status).toBe(500)
        expect(m.pauses.list().body.items).toEqual([])
        expect(existsSync(entryFile(m.rig.dir, key))).toBe(true)
        expect(m.pauses.finish(key, { claim: null, header: landingHeader(key) }).status).toBe(500)
        expect(existsSync(entryFile(m.rig.dir, key))).toBe(true)
        m.rig.rec.clearFaults()
        expect(m.pauses.finish(key, { claim: null, header: landingHeader(key) }).body).toMatchObject({ exists: true })
        expect(existsSync(entryFile(m.rig.dir, key))).toBe(false)
    })

    const replyHeader = (key: string) => landingHeader(key, { header: { needs: undefined } })
    const absent = { result: 'absent' }

    test('P7. a reply with no waiting call is gone after one failed outbox directory sync', () => {
        const m = moduleRig()
        const key = keyOf(1)
        expect(m.outbox.append({ header: replyHeader(key), body64: '' }).status).toBe(200)
        m.rig.rec.fail('fsyncSync', 'outbox-dir', { code: 'EIO' }, true)

        expect(m.outbox.consume({ key, as: 'deliver', restoreGen: 0 })).toMatchObject({ status: 500, body: { code: 'schedule-outbox-flush-failed' } })
        expect(m.outbox.consume({ key, as: 'deliver', restoreGen: 0 }).body).toEqual(absent)
        expect(landed(m, key)).toBe(false)
    })

    test.each(['EIO', 'ENOTSUP', 'EACCES'])('P7. a reply with no waiting call still leaves an outbox whose directory sync always fails with %s', (code) => {
        const m = moduleRig()
        const key = keyOf(1)
        m.rig.rec.fail('fsyncSync', 'outbox-dir', { code })
        expect(m.outbox.append({ header: replyHeader(key), body64: '' }).status).toBe(500)
        expect(m.outbox.append({ header: replyHeader(key), body64: '' }).body).toMatchObject({ exists: true })

        expect(m.outbox.consume({ key, as: 'deliver', restoreGen: 0 })).toMatchObject({ status: 500, body: { code: 'schedule-outbox-flush-failed' } })
        expect(m.outbox.consume({ key, as: 'deliver', restoreGen: 0 }).body).toEqual(absent)
        expect(landed(m, key)).toBe(false)
    })

    test.each([['a landing record', landingHeader], ['a reply without the token', replyHeader]])('P7. %s whose entry file is there but unreadable never leaves before it', (_name, header) => {
        const m = moduleRig()
        const key = m.create(1)
        writeFileSync(entryFile(m.rig.dir, key), '{ torn')
        expect(m.outbox.append({ header: header(key), body64: '' }).status).toBe(200)
        m.rig.rec.fail('unlinkSync', `${key}.json`, { code: 'EPERM' })

        expect(m.outbox.consume({ key, as: 'deliver', restoreGen: 0 }).status).toBe(500)
        expect(landed(m, key)).toBe(true)
        expect(bytesOf(m.rig.dir, key)).toBe('{ torn')

        m.rig.rec.clearFaults()
        expect(m.outbox.consume({ key, as: 'deliver', restoreGen: 0 }).body).toMatchObject({ result: 'removed' })
        expect(existsSync(entryFile(m.rig.dir, key))).toBe(false)
    })

    test('P7. a landing record stays while the removal of its entry cannot be synced', () => {
        const m = moduleRig()
        const key = m.create(1)
        expect(m.pauses.finish(key, { claim: null, header: landingHeader(key) }).body).toMatchObject({ stored: true })
        expect(existsSync(entryFile(m.rig.dir, key))).toBe(false)
        m.failPauseSync.on = true

        expect(m.outbox.consume({ key, as: 'deliver', restoreGen: 0 }).status).toBe(500)
        expect(landed(m, key)).toBe(true)

        m.failPauseSync.on = false
        expect(m.outbox.consume({ key, as: 'deliver', restoreGen: 0 }).body).toMatchObject({ result: 'removed' })
    })

    test('P7. a full outbox keeps the entry', () => {
        const m = moduleRig({ outboxCount: 0 })
        const key = m.create(1)
        expect(m.pauses.finish(key, { claim: null, header: landingHeader(key) }).body).toMatchObject({ code: 'schedule-outbox-full' })
        expect(existsSync(entryFile(m.rig.dir, key))).toBe(true)
    })
})

describe('dropped entries (P8)', () => {
    test.each([['the restore generation', 1], ['the epoch alone', 0]])('P8. a restore clear that changes %s drops every entry', async (_name, restoreGen) => {
        const r = await serverRig()
        const answered = await r.create(1)
        expect((await r.answerOnce(answered)).status).toBe(200)
        const waiting = await r.create(2)
        const state = JSON.parse(readFileSync(join(r.fixture.saveDir, '__schedule-state.json'), 'utf8')) as { rev: number }
        const shown = (await r.full(waiting)).auth
        const cleared = await r.viewer('PUT', '/api/schedule/state', { kind: 'restore-clear', ifRev: state.rev, writeId: 'b'.repeat(32), doc: restoreGen === 0 ? {} : { restoreGen } })
        expect(cleared.status).toBe(200)
        const before = [bytesOf(r.fixture.saveDir, answered), bytesOf(r.fixture.saveDir, waiting)]
        const listed = (await (await r.viewer('GET', '/api/schedule/pauses')).json() as { items: { class: string }[] }).items
        expect(listed.map((item) => item.class)).toEqual(['dropped', 'dropped'])
        expect(await codeOf(await r.answerOnce(waiting, shown))).toBe('pause-state')
        expect(await codeOf(await r.claim(answered))).toBe('pause-state')
        expect(await codeOf(await r.finish(waiting, null, { header: { restoreGen } }))).toBe('schedule-outbox-stale')
        expect([bytesOf(r.fixture.saveDir, answered), bytesOf(r.fixture.saveDir, waiting)]).toEqual(before)
        expect((await r.viewer('DELETE', `/api/schedule/pauses/${waiting}`)).status).toBe(200)
        expect(existsSync(entryFile(r.fixture.saveDir, waiting))).toBe(false)
    }, 90_000)

    test('P8. answer and claim on an unreadable entry change no byte, and a live one cannot be deleted', async () => {
        const m = moduleRig()
        const key = m.create(1)
        expect(m.pauses.remove(key).body.code).toBe('pause-state')
        editEntry(m.rig.dir, key, (entry) => { entry.v = 9 })
        const before = bytesOf(m.rig.dir, key)
        expect((await m.answerOnce(key)).body.code).toBe('pause-state')
        expect((await m.pauses.claim(key, { claim: 'c1' })).body.code).toBe('pause-state')
        expect(m.pauses.remove(key).body.code).toBe('pause-state')
        expect(bytesOf(m.rig.dir, key)).toBe(before)
    })
})

describe('a create under the key of an outbox record', () => {
    const recordFile = (saveDir: string, key: string) => join(saveDir, '__schedule-outbox', `${key}.rec`)
    const restore = (m: ModuleRig) => expect(m.rig.state.put(change(1, { restoreGen: 1 }, 'restore-clear')).status).toBe(200)

    test('a record that a restore dropped is not a landed one: the create is refused and writes no entry', () => {
        const m = moduleRig()
        const key = keyOf(1)
        expect(m.outbox.append({ header: landingHeader(key, { header: { needs: undefined } }), body64: '' }).status).toBe(200)
        restore(m)
        const record = readFileSync(recordFile(m.rig.dir, key))

        const answer = m.pauses.create(createBody(key, { restoreGen: 1 }))

        expect(answer).toMatchObject({ status: 409, body: { code: 'schedule-pause-conflict' } })
        expect(existsSync(entryFile(m.rig.dir, key))).toBe(false)
        expect(readFileSync(recordFile(m.rig.dir, key))).toEqual(record)
    })

    test('an entry left beside a dropped record keeps its bytes, as does the record', () => {
        const m = moduleRig()
        const key = m.create(1)
        m.rig.rec.fail('unlinkSync', `${key}.json`, { code: 'EPERM' })
        expect(m.pauses.finish(key, { claim: null, header: landingHeader(key) }).body).toMatchObject({ stored: true })
        m.rig.rec.clearFaults()
        restore(m)
        const record = readFileSync(recordFile(m.rig.dir, key))
        const entry = bytesOf(m.rig.dir, key)

        const answer = m.pauses.create(createBody(key, { restoreGen: 1 }))

        expect(answer).toMatchObject({ status: 409, body: { code: 'schedule-pause-conflict' } })
        expect(existsSync(entryFile(m.rig.dir, key))).toBe(true)
        expect(bytesOf(m.rig.dir, key)).toBe(entry)
        expect(readFileSync(recordFile(m.rig.dir, key))).toEqual(record)
    })

    test('a record that can still be delivered answers exists and removes the entry it landed from', () => {
        const m = moduleRig()
        const key = m.create(1)
        m.rig.rec.fail('unlinkSync', `${key}.json`, { code: 'EPERM' })
        expect(m.pauses.finish(key, { claim: null, header: landingHeader(key) }).body).toMatchObject({ stored: true })
        m.rig.rec.clearFaults()
        expect(existsSync(entryFile(m.rig.dir, key))).toBe(true)

        const answer = m.pauses.create(createBody(key))

        expect(answer).toEqual({ status: 200, body: { exists: true } })
        expect(existsSync(entryFile(m.rig.dir, key))).toBe(false)
    })
})

describe('the cap (P9) and the generation (P10)', () => {
    test('P9. a ninth entry is refused; unreadable ones count and dropped ones do not', () => {
        const m = moduleRig()
        for (let n = 1; n <= 8; n++) {
            m.create(n)
        }
        const ninth = createBody(keyOf(9))
        expect(m.pauses.create(ninth).body.code).toBe('schedule-pause-full')
        expect(m.pauses.create(createBody(keyOf(1))).body).toMatchObject({ exists: true })
        editEntry(m.rig.dir, keyOf(1), (entry) => { entry.v = 2 })
        expect(m.pauses.create(ninth).body.code).toBe('schedule-pause-full')
        editEntry(m.rig.dir, keyOf(2), (entry) => { entry.epoch = 'f'.repeat(32) })
        expect(m.pauses.create(ninth).status).toBe(200)
        expect(readdirSync(join(m.rig.dir, PAUSES)).length).toBe(9)
    })

    test('P10. a create from before a restore is refused and writes nothing', () => {
        const m = moduleRig({ restoreGen: 2 })
        const reply = m.pauses.create(createBody(keyOf(1), { restoreGen: 1 }))
        expect(reply.body.code).toBe('schedule-outbox-stale')
        expect(existsSync(entryFile(m.rig.dir, keyOf(1)))).toBe(false)
        expect(m.pauses.create(createBody(keyOf(1), { restoreGen: 2 })).status).toBe(200)
    })
})

describe('finish (P11)', () => {
    test('P11. another key, a report, a body or a deny that was never given are refused and the entry stays', async () => {
        const r = await serverRig()
        const key = await r.create(1)
        const before = bytesOf(r.fixture.saveDir, key)
        const refusals: [string, Parameters<typeof landingHeader>[1], number][] = [
            ['another key', { header: { key: keyOf(2) } }, 400],
            ['a report', { header: { kind: 'exception-report', needs: ['tool-outcomes', 'paused-call'] } }, 400],
            ['a body', { header: { bodyBytes: 1 } }, 400],
            ['no token', { header: { needs: [] } }, 400],
            ['denied by the user without a deny', { call: { name: 'folder_write', summary: '', outcome: 'denied', reason: 'user' } }, 409],
        ]
        for (const [name, extra, status] of refusals) {
            expect((await r.finish(key, null, extra)).status, name).toBe(status)
        }
        expect((await r.finish(key, 'c1')).status).toBe(409)
        expect(bytesOf(r.fixture.saveDir, key)).toBe(before)
        expect(existsSync(join(r.fixture.saveDir, '__schedule-outbox'))).toBe(false)
        expect((await r.viewer('POST', `/api/schedule/pauses/${key}/answer`, { question: 1, d: 'deny' })).status).toBe(200)
        expect((await r.finish(key, null, { call: { name: 'folder_write', summary: '', outcome: 'denied', reason: 'user' } })).status).toBe(200)
        expect(existsSync(entryFile(r.fixture.saveDir, key))).toBe(false)
        expect(await (await r.finish(key, null)).json()).toMatchObject({ exists: true })
        expect(await (await r.finish(keyOf(3), null)).json()).toEqual({ absent: true })
    }, 90_000)

    test('P11. a resuming entry is finished only with its own claim id', async () => {
        const r = await serverRig()
        const key = await r.create(1)
        expect((await r.answerOnce(key)).status).toBe(200)
        expect((await r.claim(key)).status).toBe(200)
        expect((await r.finish(key, null)).status).toBe(409)
        expect((await r.finish(key, 'other')).status).toBe(409)
        expect((await r.finish(key, 'claim-1')).status).toBe(200)
    }, 90_000)
})

describe('a claim after expiry and after a revoke (P12)', () => {
    test('P12. the same claim id is refused after the deadline, and after a revoke repeats as exists while both reads say voided', async () => {
        const m = moduleRig()
        const expiring = m.create(1, { hours: 1 })
        expect((await m.answerOnce(expiring)).status).toBe(200)
        expect((await m.pauses.claim(expiring, { claim: 'c1' })).status).toBe(200)
        m.now.value += HOUR
        expect((await m.pauses.claim(expiring, { claim: 'c1' })).body.code).toBe('pause-state')

        const revoked = m.create(2)
        expect((await m.answerOnce(revoked)).status).toBe(200)
        expect((await m.pauses.claim(revoked, { claim: 'c2' })).status).toBe(200)
        expect((await m.pauses.readOne(revoked)).body).toMatchObject({ voided: false })
        m.auth.grants += 1
        expect((await m.pauses.claim(revoked, { claim: 'c2' })).body).toMatchObject({ exists: true })
        expect((await m.pauses.readOne(revoked)).body).toMatchObject({ state: 'resuming', voided: true })
        const items = m.pauses.list().body.items as Record<string, unknown>[]
        expect(items.find((item) => item.key === revoked)).toMatchObject({ state: 'resuming', voided: true, expired: false })
        expect(items.find((item) => item.key === expiring)).toMatchObject({ expired: true })
    })

    test('P12. the listing has no arguments and no card view, and the full read has both', async () => {
        const m = moduleRig()
        const key = m.create(1)
        const [item] = m.pauses.list().body.items as { pause: { ask: Record<string, unknown> } }[]
        expect(item.pause.ask).not.toHaveProperty('args')
        expect(item.pause.ask).not.toHaveProperty('view')
        const full = (await m.pauses.readOne(key)).body as { pause: { ask: Record<string, unknown> } }
        expect(full.pause.ask).toHaveProperty('args')
        expect(full.pause.ask).toHaveProperty('view')
    })
})

describe('the revision queue (P13)', () => {
    test('P13. a full read and an answer wait for a grants write that is taken back, and a later revoke voids the answer', async () => {
        const m = moduleRig()
        const key = m.create(1)
        const before = (await m.pauses.readOne(key)).body.auth as { epoch: string, grants: number }
        let release: () => void = () => undefined
        const held = new Promise<void>((done) => { release = done })
        const writing = m.transaction(async () => {
            m.auth.grants += 1
            await held
            m.auth.grants -= 1
        })
        await Promise.resolve()
        const reading = m.pauses.readOne(key)
        const answering = m.pauses.answer(key, { question: 1, d: 'once', auth: before })
        release()
        await writing
        expect((await reading).body.auth).toEqual(before)
        expect((await answering).status).toBe(200)
        m.auth.grants += 1
        expect((await m.pauses.readOne(key)).body).toMatchObject({ state: 'waiting', question: 2 })
    })
})

describe('an approval while the folder is off (P14)', () => {
    test('P14. with the folder off a once is refused and changes nothing, a deny is accepted', async () => {
        const r = await serverRig()
        const key = await r.create(1)
        const denied = await r.create(2)
        const shown = (await r.full(key)).auth
        await r.folder(false)
        const before = bytesOf(r.fixture.saveDir, key)
        expect((await r.full(key)).auth.epoch).toBeNull()
        expect(await codeOf(await r.answerOnce(key, shown))).toBe('pause-folder-off')
        expect(bytesOf(r.fixture.saveDir, key)).toBe(before)
        expect((await r.viewer('POST', `/api/schedule/pauses/${denied}/answer`, { question: 1, d: 'deny' })).status).toBe(200)
        await r.folder(true)
        expect((await r.answerOnce(key)).status).toBe(200)
        expect((await r.claim(key)).status).toBe(200)
    }, 90_000)

    test('P14. with the switch file unreadable a once is refused', async () => {
        const r = await serverRig()
        const key = await r.create(1)
        const shown = (await r.full(key)).auth
        writeFileSync(join(r.fixture.saveDir, '__workspace-state.json'), 'torn')
        await r.restart()
        expect(await codeOf(await r.answerOnce(key, shown))).toBe('pause-folder-off')
        expect((await r.full(key)).state).toBe('waiting')
    }, 90_000)
})

/* ------------------------------------------------ a run that goes on */

const ROW_RAN = { tool: 'folder_write', path: 'a.txt', outcome: 'ran', args: 'a'.repeat(64), made: true, byAnswer: true }
const ROW_MOVED = { tool: 'folder_move', path: 'a.txt', to: 'b.txt', outcome: 'denied', byAnswer: true }
const ROW_CALLED = { tool: 'mail_send', server: 'Mail', outcome: 'called' }

const runOf = (asked = 1, extra: Record<string, unknown> = {}) => ({ asked, rounds: 2, covers: 1, rows: [ROW_RAN, ROW_MOVED, ROW_CALLED], ...extra })
const pauseWithRun = (run: unknown, overrides: Partial<PauseEntryInput> = {}): Record<string, unknown> => ({ ...builtEntry(overrides), run })
const withRun = (run: unknown = runOf()) => ({ pause: pauseWithRun(run) })
const BODY = Buffer.from('a reply').toString('base64')
const bodyHeader = (key: string, needs: string[] = ['paused-call', 'paused-run']) => landingHeader(key, { header: { needs, bodyBytes: 7 } })
const agains = (claim: string, asked: number, extra: Record<string, unknown> = {}) => ({ claim, hours: 24, pause: pauseWithRun(runOf(asked)), ...extra })

/** An entry with a run, answered `once`, claimed and continued by `c1`. */
async function continued(m: ModuleRig, n = 1, run: unknown = runOf()): Promise<string> {
    const key = m.create(n, withRun(run))
    expect((await m.answerOnce(key)).status).toBe(200)
    expect((await m.pauses.claim(key, { claim: 'c1' })).status).toBe(200)
    expect((await m.pauses.proceed(key, { claim: 'c1' })).status).toBe(200)
    return key
}

describe('what a run did so far (T19a)', () => {
    test('a create stores the listed members of run only; the listing leaves run out and the full read has it', async () => {
        const m = moduleRig()
        const marked = { later: 'EARLIER-OUTPUT' }
        const run = runOf(1, { ...marked, rows: [{ ...ROW_RAN, ...marked }, { ...ROW_CALLED, ...marked, path: 'x' }, ROW_MOVED] })
        const key = m.create(1, withRun(run))

        expect((readEntry(m.rig.dir, key).pause as { run: unknown }).run).toEqual({ asked: 1, rounds: 2, covers: 1, rows: [ROW_RAN, ROW_CALLED, ROW_MOVED] })
        expect(bytesOf(m.rig.dir, key)).not.toContain('EARLIER-OUTPUT')
        const [item] = m.pauses.list().body.items as { pause: Record<string, unknown> }[]
        expect(item.pause).not.toHaveProperty('run')
        expect((await m.pauses.readOne(key)).body).toMatchObject({ pause: { run: { asked: 1 } } })
        expect(m.pauses.create(createBody(key, withRun(run))).body).toMatchObject({ exists: true })
        expect(m.pauses.create(createBody(key, withRun(runOf(1, { rounds: 9 })))).body.code).toBe('schedule-pause-conflict')
    })

    test.each<[string, unknown]>([
        ['not an object', 'run'],
        ['a fourth question', runOf(4)],
        ['question 0', runOf(0)],
        ['rounds missing', { asked: 1, covers: 0, rows: [] }],
        ['covers not a count', runOf(1, { covers: -1 })],
        ['rows not a list', runOf(1, { rows: {} })],
        ['a row without a tool', runOf(1, { rows: [{ ...ROW_RAN, tool: '' }] })],
        ['an unknown outcome', runOf(1, { rows: [{ ...ROW_RAN, outcome: 'maybe' }] })],
        ['a call without a server', runOf(1, { rows: [{ tool: 'x', outcome: 'called' }] })],
        ['a file row without a path', runOf(1, { rows: [{ tool: 'x', outcome: 'ran' }] })],
        ['a to that is no text', runOf(1, { rows: [{ ...ROW_MOVED, to: 1 }] })],
        ['args on a denied row', runOf(1, { rows: [{ ...ROW_MOVED, args: 'a'.repeat(64) }] })],
        ['args that are no hash', runOf(1, { rows: [{ ...ROW_RAN, args: 'hello' }] })],
        ['made that is not true', runOf(1, { rows: [{ ...ROW_RAN, made: false }] })],
        ['byAnswer that is not true', runOf(1, { rows: [{ ...ROW_RAN, byAnswer: 1 }] })],
        ['a count of 0', runOf(1, { rows: [{ ...ROW_CALLED, count: 0 }] })],
        ['a count that is not whole', runOf(1, { rows: [{ ...ROW_CALLED, count: 1.5 }] })],
        ['a count that is text', runOf(1, { rows: [{ ...ROW_CALLED, count: '2' }] })],
        ['a count past the safe integers', runOf(1, { rows: [{ ...ROW_CALLED, count: 2 ** 53 }] })],
    ])('a create with a run that is %s is refused and writes nothing', (_name, run) => {
        const m = moduleRig()
        expect(m.pauses.create(createBody(keyOf(1), withRun(run))).status).toBe(400)
        expect(existsSync(entryFile(m.rig.dir, keyOf(1)))).toBe(false)
    })

    test('a count of calls is kept by create and again, and left out when absent', async () => {
        const m = moduleRig()
        const counted = (asked: number) => runOf(asked, { rows: [{ ...ROW_CALLED, count: 3 }, ROW_CALLED] })
        const stored = (key: string) => (readEntry(m.rig.dir, key).pause as { run: { rows: unknown[] } }).run.rows
        const key = await continued(m, 1, counted(1))
        expect(stored(key)).toEqual([{ ...ROW_CALLED, count: 3 }, ROW_CALLED])

        expect((await m.pauses.again(key, agains('c1', 2, { pause: pauseWithRun(counted(2)) }))).status).toBe(200)
        expect(stored(key)).toEqual([{ ...ROW_CALLED, count: 3 }, ROW_CALLED])
    })

    test('again refuses a wrong count', async () => {
        const m = moduleRig()
        const key = await continued(m)
        const before = bytesOf(m.rig.dir, key)
        const wrong = pauseWithRun(runOf(2, { rows: [{ ...ROW_CALLED, count: 0 }] }))
        expect((await m.pauses.again(key, agains('c1', 2, { pause: wrong }))).status).toBe(400)
        expect(bytesOf(m.rig.dir, key)).toBe(before)
    })

    test('run has 16 KiB of its own beside the group limit, which is unchanged', () => {
        const m = moduleRig()
        const long = (bytes: number) => runOf(1, { rows: [{ tool: 't', path: 'p'.repeat(bytes), outcome: 'ran' }] })
        const nearGroup = builtEntry()
        nearGroup.blob = { ...nearGroup.blob, text: 't'.repeat(26_000) }

        expect(m.pauses.create(createBody(keyOf(1), { pause: { ...nearGroup, run: long(15_000) } })).status).toBe(200)
        expect(m.pauses.create(createBody(keyOf(2), { pause: { ...nearGroup, run: long(17_000) } })).body.code).toBe('schedule-pause-too-large')
        nearGroup.blob = { ...nearGroup.blob, text: 't'.repeat(29_000) }
        expect(m.pauses.create(createBody(keyOf(3), { pause: { ...nearGroup, run: long(10) } })).body.code).toBe('schedule-pause-too-large')
    })

    test('the create and again routes take the suggestions beside the call, and the finish route takes a reply', async () => {
        const r = await serverRig()
        const pad = (bytes: number) => ({ pad: 'x'.repeat(bytes) })
        const sized = async (path: string, body: Record<string, unknown>) => codeOf(await r.asRunner('POST', path, body))
        const key = keyOf(1)

        expect((await r.asRunner('POST', '/api/schedule/pauses', createBody(key, pad(770 * 1024)))).status).toBe(200)
        expect(await sized('/api/schedule/pauses', createBody(keyOf(2), pad(790 * 1024)))).toBe('schedule-pause-too-large')
        expect(await sized(`/api/schedule/pauses/${key}/again`, agains('c1', 2, pad(770 * 1024)))).toBe('pause-state')
        expect(await sized(`/api/schedule/pauses/${key}/again`, agains('c1', 2, pad(790 * 1024)))).toBe('schedule-pause-too-large')
        const bytes = 300 * 1024
        const header = landingHeader(key, { header: { needs: ['paused-call', 'paused-run'], bodyBytes: bytes } })
        const finished = { claim: null, header, body64: Buffer.alloc(bytes).toString('base64') }
        expect((await r.asRunner('POST', `/api/schedule/pauses/${key}/finish`, finished)).status).toBe(409)
        expect(await sized(`/api/schedule/pauses/${key}/finish`, { ...finished, ...pad(7 * 1024 * 1024) })).toBe('schedule-outbox-too-large')
    }, 90_000)
})

describe('the state continuing and the claim of a Deny (T19a)', () => {
    test('continuing needs an answer and a claim', async () => {
        const edits: ((entry: Record<string, unknown>) => void)[] = [(entry) => { delete entry.claim }, (entry) => { delete entry.answer }]
        for (const edit of edits) {
            const m = moduleRig()
            const key = await continued(m)
            expect(m.pauses.list().body.items).toMatchObject([{ key, class: 'live', state: 'continuing' }])
            editEntry(m.rig.dir, key, edit)
            expect(m.pauses.list().body.items).toEqual([{ key, class: 'unreadable' }])
        }
    })

    test.each<[string, unknown]>([['a text', 'x'], ['without rows', { asked: 1, rounds: 0, covers: 0 }], ['a row this build cannot use', runOf(1, { rows: [{ tool: 't', outcome: 'sent' }] })], ['a row with a count of 0', runOf(1, { rows: [{ ...ROW_CALLED, count: 0 }] })]])(
        'a stored run that is %s leaves the entry live: an approval is as before, and a Deny is not claimed', async (_name, run) => {
            const m = moduleRig()
            const approved = m.create(1, withRun())
            const denied = m.create(2, withRun())
            for (const key of [approved, denied]) {
                editEntry(m.rig.dir, key, (entry) => { (entry.pause as Record<string, unknown>).run = run })
            }
            expect((m.pauses.list().body.items as { class: string }[]).map((item) => item.class)).toEqual(['live', 'live'])
            expect((await m.answerOnce(approved)).status).toBe(200)
            expect((await m.pauses.claim(approved, { claim: 'c1' })).status).toBe(200)
            expect(readEntry(m.rig.dir, approved).state).toBe('resuming')
            expect((await m.pauses.answer(denied, { question: 1, d: 'deny' })).status).toBe(200)
            const before = bytesOf(m.rig.dir, denied)
            expect((await m.pauses.claim(denied, { claim: 'c1' })).body.code).toBe('pause-state')
            expect(bytesOf(m.rig.dir, denied)).toBe(before)
        })

    test('unknown members of run and of a row survive the answer, the claim and the continue, and a question count above 3 is read', async () => {
        const m = moduleRig()
        const key = m.create(1, withRun())
        editEntry(m.rig.dir, key, (entry) => {
            const run = (entry.pause as { run: { later?: string, asked: number, rows: Record<string, unknown>[] } }).run
            run.later = 'x'
            run.asked = 7
            run.rows[0].later = 'y'
        })
        const kept = { pause: { run: { asked: 7, later: 'x', rows: [{ later: 'y' }, {}, {}] } } }
        expect((await m.answerOnce(key)).status).toBe(200)
        expect((await m.pauses.claim(key, { claim: 'c1' })).status).toBe(200)
        expect((await m.pauses.proceed(key, { claim: 'c1' })).status).toBe(200)
        expect(readEntry(m.rig.dir, key)).toMatchObject({ v: 1, state: 'continuing', ...kept })

        const denied = m.create(2, withRun())
        editEntry(m.rig.dir, denied, (entry) => { (entry.pause as { run: { asked: number } }).run.asked = 7 })
        expect((await m.pauses.answer(denied, { question: 1, d: 'deny' })).status).toBe(200)
        expect((await m.pauses.claim(denied, { claim: 'c1' })).status).toBe(200)
    })

    test('a Deny with a run is claimed into continuing once, and not after the deadline or without a run', async () => {
        const m = moduleRig()
        const key = m.create(1, withRun())
        const late = m.create(2, { ...withRun(), hours: 1 })
        const bare = m.create(3)
        for (const each of [key, late, bare]) {
            expect((await m.pauses.answer(each, { question: 1, d: 'deny' })).status).toBe(200)
        }
        expect((await m.pauses.claim(bare, { claim: 'c1' })).body.code).toBe('pause-state')
        expect((await m.pauses.claim(key, { claim: 'c1' })).body).toMatchObject({ stored: true })
        expect(readEntry(m.rig.dir, key)).toMatchObject({ state: 'continuing', answer: { d: 'deny' }, claim: { id: 'c1' } })
        const stored = bytesOf(m.rig.dir, key)
        expect((await m.pauses.claim(key, { claim: 'c1' })).body.code).toBe('pause-state')
        expect((await m.pauses.answer(key, { question: 1, d: 'deny' })).body).toMatchObject({ exists: true })
        expect(bytesOf(m.rig.dir, key)).toBe(stored)
        m.now.value += HOUR
        expect((await m.pauses.claim(late, { claim: 'c1' })).body.code).toBe('pause-state')
        expect(readEntry(m.rig.dir, late).state).toBe('answered')
    })

    test('continue moves only a claim of its own out of resuming, without a deadline, and repeats as exists', async () => {
        const m = moduleRig()
        const key = m.create(1, { ...withRun(), hours: 1 })
        expect((await m.pauses.proceed(key, { claim: 'c1' })).body.code).toBe('pause-state')
        expect((await m.answerOnce(key)).status).toBe(200)
        expect((await m.pauses.proceed(key, { claim: 'c1' })).body.code).toBe('pause-state')
        expect((await m.pauses.claim(key, { claim: 'c1' })).status).toBe(200)
        expect((await m.pauses.proceed(key, { claim: 'other' })).body.code).toBe('pause-state')
        expect((await m.pauses.proceed(key, {})).status).toBe(400)
        m.now.value += HOUR
        expect((await m.pauses.proceed(key, { claim: 'c1' })).body).toMatchObject({ stored: true })
        expect(readEntry(m.rig.dir, key)).toMatchObject({ state: 'continuing', claim: { id: 'c1' }, answer: { d: 'once' } })
        expect((await m.pauses.proceed(key, { claim: 'c1' })).body).toMatchObject({ exists: true })
        expect((await m.pauses.proceed(key, { claim: 'other' })).body.code).toBe('pause-state')
        expect((await m.pauses.claim(key, { claim: 'c1' })).body.code).toBe('pause-state')
    })

    test('a claim of a Deny, a continue and an again whose directory sync failed repeat once a sync works', async () => {
        const m = moduleRig()
        const approved = m.create(1, withRun())
        expect((await m.answerOnce(approved)).status).toBe(200)
        expect((await m.pauses.claim(approved, { claim: 'c1' })).status).toBe(200)
        const steps: (() => Promise<Answer>)[] = [
            () => m.pauses.proceed(approved, { claim: 'c1' }),
            () => m.pauses.again(approved, agains('c1', 2)),
        ]
        for (const step of steps) {
            m.failPauseSync.on = true
            expect((await step()).status).toBe(500)
            expect((await step()).status).toBe(500)
            m.failPauseSync.on = false
            m.rig.rec.clearLog()
            expect(await step()).toMatchObject({ status: 200, body: { exists: true } })
            expect(m.rig.rec.ops()).toContain('fsyncSync pause-dir')
        }
        const denied = m.create(2, withRun())
        expect((await m.pauses.answer(denied, { question: 1, d: 'deny' })).status).toBe(200)
        m.failPauseSync.on = true
        expect((await m.pauses.claim(denied, { claim: 'c1' })).status).toBe(500)
        expect(readEntry(m.rig.dir, denied).state).toBe('continuing')
    })

    test('the continue and again writes sync the temp before the rename and the directory after it', async () => {
        const m = moduleRig()
        const key = m.create(1, withRun())
        expect((await m.answerOnce(key)).status).toBe(200)
        expect((await m.pauses.claim(key, { claim: 'c1' })).status).toBe(200)
        for (const run of [() => m.pauses.proceed(key, { claim: 'c1' }), () => m.pauses.again(key, agains('c1', 2))]) {
            m.rig.rec.clearLog()
            expect((await run()).status).toBe(200)
            const ops = m.rig.rec.ops()
            const temp = ops.findIndex((op) => /^fsyncSync .*\.json\.tmp-/.test(op))
            const renamed = ops.findIndex((op) => /^renameSync .*\.json\.tmp-/.test(op))
            expect(temp).toBeGreaterThanOrEqual(0)
            expect(renamed).toBeGreaterThan(temp)
            expect(ops.indexOf('fsyncSync pause-dir')).toBeGreaterThan(renamed)
        }
    })

    test('a restore generation change drops a continuing entry: nothing acts on it', async () => {
        const m = moduleRig()
        const key = await continued(m)
        expect(m.rig.state.put(change(1, { restoreGen: 1 }, 'restore-clear')).status).toBe(200)
        const before = bytesOf(m.rig.dir, key)

        expect(m.pauses.list().body.items).toMatchObject([{ key, class: 'dropped', state: 'continuing' }])
        expect((await m.pauses.proceed(key, { claim: 'c1' })).body.code).toBe('pause-state')
        expect((await m.pauses.again(key, agains('c1', 2))).body.code).toBe('pause-state')
        expect(m.pauses.finish(key, { claim: 'c1', header: bodyHeader(key), body64: BODY }).body.code).toBe('schedule-outbox-stale')
        expect(bytesOf(m.rig.dir, key)).toBe(before)
    })
})

describe('the next question of a run that went on (T19b)', () => {
    test('again asks under the same key with a new deadline, and only the new question is answered', async () => {
        const m = moduleRig()
        const key = await continued(m)
        const first = readEntry(m.rig.dir, key)
        m.now.value += HOUR

        expect((await m.pauses.again(key, agains('c1', 2, { hours: 2 }))).body).toMatchObject({ stored: true })

        const entry = readEntry(m.rig.dir, key)
        expect(entry).toMatchObject({ v: 1, state: 'waiting', question: 2, firstQuestion: 2, storedAt: first.storedAt, expires: m.now.value + 2 * HOUR, pause: { run: { asked: 2 } } })
        expect(entry.answer).toBeUndefined()
        expect(entry.claim).toBeUndefined()
        expect((await m.pauses.answer(key, { question: 1, d: 'deny' })).body.code).toBe('pause-state')
        expect((await m.answerOnce(key, 2)).status).toBe(200)
        expect((await m.pauses.claim(key, { claim: 'c2' })).status).toBe(200)
        expect((await m.pauses.proceed(key, { claim: 'c2' })).status).toBe(200)
        expect((await m.pauses.again(key, agains('c2', 3))).status).toBe(200)
        expect(readEntry(m.rig.dir, key)).toMatchObject({ question: 3, firstQuestion: 3 })
    })

    test('the number goes on from a question that was asked again after a revoke', async () => {
        const m = moduleRig()
        const key = m.create(1, withRun())
        expect((await m.answerOnce(key)).status).toBe(200)
        m.auth.grants += 1
        expect((await m.answerOnce(key, 2)).status).toBe(200)
        expect((await m.pauses.claim(key, { claim: 'c1' })).status).toBe(200)
        expect((await m.pauses.proceed(key, { claim: 'c1' })).status).toBe(200)
        expect((await m.pauses.again(key, agains('c1', 2))).status).toBe(200)
        expect(readEntry(m.rig.dir, key)).toMatchObject({ question: 3, firstQuestion: 3 })
    })

    test('an equal again repeats as exists in every later state, and a different one is refused', async () => {
        const m = moduleRig()
        const key = await continued(m)
        const request = agains('c1', 2)
        expect((await m.pauses.again(key, request)).status).toBe(200)
        const waiting = bytesOf(m.rig.dir, key)
        const repeat = async () => expect((await m.pauses.again(key, request)).body).toMatchObject({ exists: true })

        await repeat()
        expect(bytesOf(m.rig.dir, key)).toBe(waiting)
        expect((await m.pauses.again(key, agains('c1', 2, { pause: pauseWithRun(runOf(2, { rounds: 9 })) }))).body.code).toBe('pause-state')
        expect((await m.answerOnce(key, 2)).status).toBe(200)
        await repeat()
        expect((await m.pauses.claim(key, { claim: 'c2' })).status).toBe(200)
        await repeat()
        expect((await m.pauses.proceed(key, { claim: 'c2' })).status).toBe(200)
        await repeat()
        expect(readEntry(m.rig.dir, key).state).toBe('continuing')
    })

    test('a finish with the claim from before the stored again is refused and leaves the question', async () => {
        const m = moduleRig()
        const key = await continued(m)
        expect((await m.pauses.again(key, agains('c1', 2))).status).toBe(200)
        const before = bytesOf(m.rig.dir, key)

        expect(m.pauses.finish(key, { claim: 'c1', header: landingHeader(key, { header: { needs: ['paused-call', 'paused-run'] } }) }).body.code).toBe('pause-state')
        expect(bytesOf(m.rig.dir, key)).toBe(before)
        expect(m.outbox.list({}).body.items).toEqual([])
    })

    test('a wrong claim, state or question number is refused and changes nothing', async () => {
        const m = moduleRig()
        const key = m.create(1, withRun())
        const refused = async (request: unknown, status: number) => {
            const before = bytesOf(m.rig.dir, key)
            expect((await m.pauses.again(key, request)).status).toBe(status)
            expect(bytesOf(m.rig.dir, key)).toBe(before)
        }
        await refused(agains('c1', 2), 409)
        expect((await m.answerOnce(key)).status).toBe(200)
        expect((await m.pauses.claim(key, { claim: 'c1' })).status).toBe(200)
        await refused(agains('c1', 2), 409)
        expect((await m.pauses.proceed(key, { claim: 'c1' })).status).toBe(200)
        await refused(agains('other', 2), 409)
        await refused(agains('c1', 1, { pause: pauseWithRun(runOf(1, { rounds: 9 })) }), 409)
        await refused(agains('c1', 3), 409)
        await refused(agains('c1', 2, { hours: 'long' }), 400)
        await refused({ claim: 'c1', hours: 24, pause: builtEntry() }, 400)
        await refused(agains('c1', 2, { pause: pauseWithRun(runOf(2, { rows: [{ tool: 't', path: 'p'.repeat(17_000), outcome: 'ran' }] })) }), 413)
        editEntry(m.rig.dir, key, (entry) => { (entry.pause as Record<string, unknown>).run = 'x' })
        await refused(agains('c1', 2), 409)
    })

    test('a fourth question is refused', async () => {
        const m = moduleRig()
        const key = await continued(m, 1, runOf(3))
        const before = bytesOf(m.rig.dir, key)
        expect((await m.pauses.again(key, agains('c1', 4))).status).toBe(400)
        expect(bytesOf(m.rig.dir, key)).toBe(before)
    })
})

describe('a finish of a run that went on (T19b, T27)', () => {
    const records = (m: ModuleRig) => m.outbox.list({}).body.items as { key: string, class: string, header: { bodyBytes: number, needs: string[] } }[]

    test('a body is taken only from continuing and only with paused-run', async () => {
        const m = moduleRig()
        const key = m.create(1, withRun())
        const refused = (header: string, claim: string | null, status: number) => {
            const before = bytesOf(m.rig.dir, key)
            expect(m.pauses.finish(key, { claim, header, body64: BODY }).status).toBe(status)
            expect(bytesOf(m.rig.dir, key)).toBe(before)
            expect(records(m)).toEqual([])
        }
        refused(bodyHeader(key), null, 409)
        expect((await m.answerOnce(key)).status).toBe(200)
        refused(bodyHeader(key), null, 409)
        expect((await m.pauses.claim(key, { claim: 'c1' })).status).toBe(200)
        refused(bodyHeader(key), 'c1', 409)
        expect((await m.pauses.proceed(key, { claim: 'c1' })).status).toBe(200)
        refused(bodyHeader(key, ['paused-call']), 'c1', 400)
        refused(bodyHeader(key, ['paused-run']), 'c1', 400)
        refused(bodyHeader(key), 'other', 409)
        refused(bodyHeader(key), null, 409)

        expect(m.pauses.finish(key, { claim: 'c1', header: bodyHeader(key), body64: BODY }).body).toMatchObject({ stored: true })
        expect(records(m)).toMatchObject([{ key, header: { bodyBytes: 7, needs: ['paused-call', 'paused-run'] } }])
        expect(readFileSync(join(m.rig.dir, '__schedule-outbox', `${key}.rec`), 'utf8').endsWith('a reply')).toBe(true)
        expect(existsSync(entryFile(m.rig.dir, key))).toBe(false)
        expect(m.pauses.finish(key, { claim: 'c1', header: bodyHeader(key), body64: BODY }).body).toMatchObject({ exists: true })
    })

    test('an empty paused-run record is taken from any state, and a Deny lands from continuing', async () => {
        const m = moduleRig()
        const empty = (key: string) => landingHeader(key, { header: { needs: ['paused-call', 'paused-run'] } })
        const waiting = m.create(1, withRun())
        const resuming = m.create(2, withRun())
        expect((await m.answerOnce(resuming)).status).toBe(200)
        expect((await m.pauses.claim(resuming, { claim: 'c1' })).status).toBe(200)
        expect(m.pauses.finish(waiting, { claim: null, header: empty(waiting) }).body).toMatchObject({ stored: true })
        expect(m.pauses.finish(resuming, { claim: 'c1', header: empty(resuming) }).body).toMatchObject({ stored: true })

        const deniedCall = { call: { name: 'folder_write', summary: '', outcome: 'denied', reason: 'user' } }
        const denied = m.create(3, withRun())
        expect((await m.pauses.answer(denied, { question: 1, d: 'deny' })).status).toBe(200)
        expect((await m.pauses.claim(denied, { claim: 'c1' })).status).toBe(200)
        expect(m.pauses.finish(denied, { claim: null, header: landingHeader(denied, deniedCall) }).body.code).toBe('pause-state')
        expect(m.pauses.finish(denied, { claim: 'c1', header: landingHeader(denied, deniedCall) }).body).toMatchObject({ stored: true })

        const approved = await continued(m, 4)
        expect(m.pauses.finish(approved, { claim: 'c1', header: landingHeader(approved, deniedCall) }).body.code).toBe('pause-state')
    })

    test('a record that names paused-run is read by the outbox', () => {
        const rig = createOutboxRig()
        writeStateDoc(rig.dir, 1, { restoreGen: 0 }, { outboxEpoch: EPOCH })
        const key = keyOf(1)
        expect(rig.outbox.append({ header: bodyHeader(key), body64: BODY }).status).toBe(200)
        expect(rig.outbox.list({}).body.items).toMatchObject([{ key, class: 'deliver' }])
    })
})

describe('data written before runs could go on (T20, server part)', () => {
    // Both files were written by the server, runner and page of commit ccac28944: the entry as answered `once`, the header
    // line as that runner landed it.
    const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')

    test('the entry is claimed as before and the record is stored as it was posted', async () => {
        const r = await serverRig()
        const record = fixture('pause016Record.json')
        const key = (JSON.parse(record) as { key: string }).key
        await r.create(9)
        const epoch = readEntry(r.fixture.saveDir, keyOf(9)).epoch
        const old = JSON.parse(fixture('pause016Entry.json')) as { epoch: unknown, expires: number, answer: { auth: unknown } }
        writeFileSync(entryFile(r.fixture.saveDir, key), JSON.stringify({ ...old, epoch, expires: Date.now() + HOUR }))
        const auth = (await r.full(key)).auth
        writeFileSync(entryFile(r.fixture.saveDir, key), JSON.stringify({ ...old, epoch, expires: Date.now() + HOUR, answer: { ...old.answer, auth } }))

        const listed = (await (await r.asRunner('GET', '/api/schedule/pauses')).json() as { items: { key: string }[] }).items
        expect(listed.find((item) => item.key === key)).toMatchObject({ class: 'live', state: 'answered', question: 1 })
        expect((await r.claim(key)).status).toBe(200)
        expect(readEntry(r.fixture.saveDir, key).state).toBe('resuming')
        expect((await r.asRunner('POST', `/api/schedule/pauses/${key}/finish`, { claim: 'claim-1', header: record })).status).toBe(200)
        const stored = readFileSync(join(r.fixture.saveDir, '__schedule-outbox', `${key}.rec`), 'utf8').split('\n')
        expect(stored[1]).toBe(record)
        expect(existsSync(entryFile(r.fixture.saveDir, key))).toBe(false)
    }, 90_000)

    test('a Deny of such an entry is not claimed', async () => {
        const m = moduleRig()
        const old = JSON.parse(fixture('pause016Entry.json')) as Record<string, unknown>
        const key = m.create(1)
        writeFileSync(entryFile(m.rig.dir, key), JSON.stringify({ ...old, epoch: EPOCH, expires: m.now.value + HOUR, answer: { d: 'deny', at: 1 } }))
        expect((await m.pauses.claim(key, { claim: 'c1' })).body.code).toBe('pause-state')
        expect(readEntry(m.rig.dir, key).state).toBe('answered')
    })
})

describe('who hears of a stored question (the push hook)', () => {
    test('create and again tell of each stored question once; a repeat, a refusal, answer, claim and continue do not', async () => {
        const heard: unknown[] = []
        const m = moduleRig({ onStored: (question) => heard.push(question) })
        const key = m.create(1, withRun())
        const pause = readEntry(m.rig.dir, key).pause as { blob: unknown }
        expect(heard).toEqual([{ key, firstQuestion: 1, expires: m.now.value + 24 * HOUR, blob: pause.blob }])

        expect(m.pauses.create(createBody(key, withRun())).body).toMatchObject({ exists: true })
        expect(m.pauses.create(createBody(key)).status).toBe(409)
        expect((await m.answerOnce(key)).status).toBe(200)
        expect((await m.pauses.claim(key, { claim: 'c1' })).status).toBe(200)
        expect((await m.pauses.proceed(key, { claim: 'c1' })).status).toBe(200)
        expect(heard).toHaveLength(1)

        m.now.value += HOUR
        expect((await m.pauses.again(key, agains('c1', 2))).body).toMatchObject({ stored: true })
        expect(heard).toHaveLength(2)
        expect(heard[1]).toMatchObject({ key, firstQuestion: 2, expires: m.now.value + 24 * HOUR })
        expect((await m.pauses.again(key, agains('c1', 2))).body).toMatchObject({ exists: true })
        expect(heard).toHaveLength(2)
    })

    test('a question whose write failed is not told of', () => {
        const heard: unknown[] = []
        const m = moduleRig({ onStored: (question) => heard.push(question) })
        m.failPauseSync.on = true
        expect(m.pauses.create(createBody(keyOf(1))).status).toBe(500)
        expect(heard).toEqual([])
    })

    test('a hook that throws changes neither the answer of create nor of again', async () => {
        const m = moduleRig({ onStored: () => { throw new Error('the hook failed') } })
        expect(m.pauses.create(createBody(keyOf(1), withRun()))).toEqual({ status: 200, body: { stored: true, flushed: true } })
        const key = keyOf(1)
        expect((await m.answerOnce(key)).status).toBe(200)
        expect((await m.pauses.claim(key, { claim: 'c1' })).status).toBe(200)
        expect((await m.pauses.proceed(key, { claim: 'c1' })).status).toBe(200)
        expect(await m.pauses.again(key, agains('c1', 2))).toEqual({ status: 200, body: { stored: true, flushed: true } })
    })
})

describe('the suggestions of a paused run', () => {
    const SLOT = '2026-12-25T10:00'
    const RECORD_KEY = schedRecordKey('item', SLOT, 1_000_000, 11)
    const cardsOf = (description: string, readsEpoch = 'e1') => ({
        readsEpoch,
        member: irisCardsMember([{ tool: 'iris-propose-persona-edit', target: { k: 'persona', id: 'p' }, args: { persona: 'p', description }, fp: 'f' }]),
    })
    const withCards = (cards: unknown, asked = 1) => ({ pause: { ...pauseWithRun(runOf(asked)), cards } })
    const listedPause = (m: ModuleRig) => (m.pauses.list().body.items as { pause: Record<string, unknown> }[])[0].pause
    const outboxFile = (m: ModuleRig, key: string) => join(m.rig.dir, '__schedule-outbox', `${key}.rec`)
    /** The header line and the body of a stored record. */
    const recordOf = (m: ModuleRig, key: string) => {
        const [, header, ...body] = readFileSync(outboxFile(m, key), 'utf8').split('\n')
        return { header, body: body.join('\n') }
    }
    const outboxKeys = (m: ModuleRig) => (m.outbox.list({}).body.items as { key: string }[]).map((item) => item.key)

    async function goingOn(m: ModuleRig, cards: unknown = cardsOf('kept')): Promise<string> {
        const key = m.create(1, withCards(cards))
        expect((await m.answerOnce(key)).status).toBe(200)
        expect((await m.pauses.claim(key, { claim: 'c1' })).status).toBe(200)
        expect((await m.pauses.proceed(key, { claim: 'c1' })).status).toBe(200)
        return key
    }
    const replied = (key: string, extra: Record<string, unknown> = {}) => ({ claim: 'c1', header: bodyHeader(key), body64: BODY, ...extra })

    test('P1. create stores them, the listing leaves them out, a repeat compares them and again replaces them', async () => {
        const m = moduleRig()
        const cards = cardsOf('first')
        const key = m.create(1, withCards(cards))

        expect((readEntry(m.rig.dir, key).pause as Record<string, unknown>).cards).toEqual(cards)
        expect(listedPause(m)).not.toHaveProperty('cards')
        expect((await m.pauses.readOne(key)).body).toMatchObject({ pause: { cards } })
        expect(m.pauses.create(createBody(key, withCards(cards))).body).toMatchObject({ exists: true })
        expect(m.pauses.create(createBody(key, withCards(cardsOf('other')))).body.code).toBe('schedule-pause-conflict')

        expect((await m.answerOnce(key)).status).toBe(200)
        expect((await m.pauses.claim(key, { claim: 'c1' })).status).toBe(200)
        expect((await m.pauses.proceed(key, { claim: 'c1' })).status).toBe(200)
        expect((await m.pauses.again(key, { claim: 'c1', hours: 24, ...withCards(cardsOf('second'), 2) })).status).toBe(200)
        expect((readEntry(m.rig.dir, key).pause as Record<string, unknown>).cards).toEqual(cardsOf('second'))
    })

    test.each<[string, unknown]>([
        ['not an object', 'x'], ['no member', { readsEpoch: 'e1' }], ['a member that is a list', { readsEpoch: 'e1', member: [] }],
        ['an epoch that is a number', { ...cardsOf('x'), readsEpoch: 1 }], ['a third member', { ...cardsOf('x'), later: 1 }], ['null', null],
    ])('P1. cards that are %s are refused', (_name, cards) => {
        const m = moduleRig()
        const answer = m.pauses.create(createBody(keyOf(1), withCards(cards)))
        expect([answer.status, answer.body.code]).toEqual([400, 'schedule-pause-bad-request'])
        expect(existsSync(entryFile(m.rig.dir, keyOf(1)))).toBe(false)
    })

    test('P2. the largest call and cards at the limit go through every step, and the file stays under 1 MiB', async () => {
        const r = await serverRig()
        const key = keyOf(1)
        const overhead = Buffer.byteLength(JSON.stringify(cardsOf('')), 'utf8')
        const atLimit = cardsOf('x'.repeat(PAUSE_CARDS_BYTES - overhead))
        expect(Buffer.byteLength(JSON.stringify(atLimit), 'utf8')).toBe(PAUSE_CARDS_BYTES)
        const content = '"'.repeat((128 * 1024 - 100) / 2)
        const pauseOf = (asked: number, cards: unknown) => ({
            ...pauseWithRun(runOf(asked), { call: { name: 'folder_write', url: 'internal:folder', args: { path: 'notes.txt', content }, pre: 'absent' } }),
            cards,
        })
        const size = () => statSync(entryFile(r.fixture.saveDir, key)).size
        const step = async (reply: Promise<Response>) => {
            expect((await reply).status).toBe(200)
            expect(size()).toBeLessThan(1024 * 1024)
        }

        const over = cardsOf('x'.repeat(PAUSE_CARDS_BYTES - overhead + 1))
        const refused = await r.asRunner('POST', '/api/schedule/pauses', createBody(keyOf(2), { pause: pauseOf(1, over) }))
        expect([refused.status, await codeOf(refused)]).toEqual([413, 'schedule-pause-too-large'])
        await step(r.asRunner('POST', '/api/schedule/pauses', createBody(key, { pause: pauseOf(1, atLimit) })))
        expect(size()).toBeGreaterThan(700 * 1024)
        await step(r.answerOnce(key))
        await step(r.claim(key, 'c1'))
        await step(r.asRunner('POST', `/api/schedule/pauses/${key}/continue`, { claim: 'c1' }))
        await step(r.asRunner('POST', `/api/schedule/pauses/${key}/again`, { claim: 'c1', hours: 24, pause: pauseOf(2, atLimit) }))
        await step(r.answerOnce(key, undefined, 2))
        await step(r.claim(key, 'c2'))
        await step(r.asRunner('POST', `/api/schedule/pauses/${key}/continue`, { claim: 'c2' }))
        const finish = await r.asRunner('POST', `/api/schedule/pauses/${key}/finish`, { claim: 'c2', header: bodyHeader(key), body64: BODY, cards: atLimit })
        expect(finish.status).toBe(200)
        const items = (await (await r.viewer('GET', '/api/schedule/outbox?limit=20')).json() as { items: { key: string }[] }).items
        expect(items.map((item) => item.key).sort()).toEqual([key, RECORD_KEY].sort())
    }, 90_000)

    test('P4. a finish with a reply also writes the record a page reads, dated at the first question', async () => {
        const m = moduleRig()
        const key = await goingOn(m)
        const first = readEntry(m.rig.dir, key).storedAt as number
        m.now.value += HOUR
        const later = cardsOf('later')
        expect((await m.pauses.again(key, { claim: 'c1', hours: 24, ...withCards(later, 2) })).status).toBe(200)
        expect((await m.answerOnce(key, 2)).status).toBe(200)
        expect((await m.pauses.claim(key, { claim: 'c1' })).status).toBe(200)
        expect((await m.pauses.proceed(key, { claim: 'c1' })).status).toBe(200)
        m.now.value += HOUR

        expect(m.pauses.finish(key, replied(key)).status).toBe(200)

        expect(outboxKeys(m).sort()).toEqual([key, RECORD_KEY].sort())
        const record = recordOf(m, RECORD_KEY)
        expect(record.body).toBe(JSON.stringify(later.member))
        expect(record.header).toBe(cardsHeader({
            key: RECORD_KEY, restoreGen: 0, at: 5, bodyBytes: Buffer.byteLength(record.body),
            blob: { conversationId: 'c', reply: key, schedule: 'item', armHash: 'h'.repeat(64), assistantId: ASSISTANT, readsEpoch: 'e1', createdAt: first },
        }))
        expect(existsSync(entryFile(m.rig.dir, key))).toBe(false)
    })

    test('P5. cards handed over win over the entry\'s, and cards that cannot be read fall back to them', async () => {
        const handed = cardsOf('handed over', 'e2')
        const m = moduleRig()
        const key = await goingOn(m)
        expect(m.pauses.finish(key, replied(key, { cards: handed })).status).toBe(200)
        expect(recordOf(m, RECORD_KEY).body).toBe(JSON.stringify(handed.member))
        expect(JSON.parse(recordOf(m, RECORD_KEY).header).blob.readsEpoch).toBe('e2')

        for (const bad of [{ readsEpoch: 'e2', member: 'x' }, { ...handed, readsEpoch: 2 }, { ...handed, later: 1 }, null]) {
            const next = moduleRig()
            const other = await goingOn(next)
            expect(next.pauses.finish(other, replied(other, { cards: bad })).status, JSON.stringify(bad)).toBe(200)
            expect(recordOf(next, RECORD_KEY).body).toBe(JSON.stringify(cardsOf('kept').member))
        }
    })

    test('P6. a finish without a reply, from waiting and from continuing, writes a record of version 2', async () => {
        const waiting = moduleRig()
        const key = waiting.create(1, withCards(cardsOf('kept')))
        waiting.now.value += 48 * HOUR
        expect(waiting.pauses.finish(key, { claim: null, header: landingHeader(key) }).status).toBe(200)
        const on = moduleRig()
        const other = await goingOn(on)
        const empty = landingHeader(other, { header: { needs: ['paused-call', 'paused-run'] } })
        expect(on.pauses.finish(other, { claim: 'c1', header: empty }).status).toBe(200)

        for (const m of [waiting, on]) {
            const header = JSON.parse(recordOf(m, RECORD_KEY).header) as { blob: Record<string, unknown> }
            expect(header.blob).toMatchObject({ v: 2, replied: false })
            expect(Object.keys(header.blob).at(-1)).toBe('replied')
            const item = (m.outbox.list({}).body.items as { key: string }[]).find((each) => each.key === RECORD_KEY)
            expect(readCardsRecord(item)).toMatchObject({ key: RECORD_KEY, replied: false })
        }

        const none = moduleRig()
        const plain = none.create(1, withRun())
        expect(none.pauses.finish(plain, { claim: null, header: landingHeader(plain) }).status).toBe(200)
        expect(outboxKeys(none)).toEqual([plain])
    })

    test('P7. a record that cannot be stored changes nothing about the finish: one free place', async () => {
        const m = moduleRig({ outboxCount: 1 })
        const key = await goingOn(m)

        const answer = m.pauses.finish(key, replied(key))

        expect([answer.status, answer.body.stored]).toEqual([200, true])
        expect(outboxKeys(m)).toEqual([key])
        expect(existsSync(entryFile(m.rig.dir, key))).toBe(false)
    })

    test('P7. a record that cannot be stored changes nothing about the finish: its rename fails', async () => {
        const m = moduleRig()
        const key = await goingOn(m)
        m.rig.rec.fail('renameSync', `${RECORD_KEY}.rec`, { code: 'EIO' })

        const answer = m.pauses.finish(key, replied(key))

        expect([answer.status, answer.body.stored]).toEqual([200, true])
        expect(outboxKeys(m)).toEqual([key])
        expect(existsSync(entryFile(m.rig.dir, key))).toBe(false)
    })

    test('P7. a record that cannot even be built is logged and the finish answers as before', async () => {
        const m = moduleRig()
        const key = await goingOn(m)
        editEntry(m.rig.dir, key, (entry) => { delete (entry.pause as Record<string, unknown>).arm })

        expect(m.pauses.finish(key, replied(key)).status).toBe(200)

        expect(outboxKeys(m)).toEqual([key])
        expect(existsSync(entryFile(m.rig.dir, key))).toBe(false)
    })

    test('P8. a repeat of a finish writes no second record, also after a page removed the first', async () => {
        const m = moduleRig()
        const key = await goingOn(m)
        expect(m.pauses.finish(key, replied(key)).status).toBe(200)
        expect(m.outbox.consume({ key: RECORD_KEY, as: 'deliver', restoreGen: 0 }).status).toBe(200)

        expect(m.pauses.finish(key, replied(key, { cards: cardsOf('again') })).body).toMatchObject({ exists: true })

        expect(outboxKeys(m)).toEqual([key])
        expect(m.outbox.consume({ key, as: 'deliver', restoreGen: 0 }).status).toBe(200)
        expect(m.pauses.finish(key, replied(key, { cards: cardsOf('again') })).body).toEqual({ absent: true })
        expect(outboxKeys(m)).toEqual([])
    })

    test('P8. a repeat that still finds the entry, whose removal failed, writes no second record either', async () => {
        const m = moduleRig()
        const key = await goingOn(m)
        m.rig.rec.fail('unlinkSync', `${key}.json`, { code: 'EIO' }, true)
        expect(m.pauses.finish(key, replied(key)).status).toBe(200)
        expect(existsSync(entryFile(m.rig.dir, key))).toBe(true)
        expect(m.outbox.consume({ key: RECORD_KEY, as: 'deliver', restoreGen: 0 }).status).toBe(200)

        expect(m.pauses.finish(key, replied(key, { cards: cardsOf('again') })).body).toMatchObject({ exists: true })

        expect(outboxKeys(m)).toEqual([key])
    })

    test('P8. a refused finish writes no record: a full outbox, a wrong claim, after a restore', async () => {
        const full = moduleRig({ outboxCount: 1 })
        const key = await goingOn(full)
        expect(full.outbox.append({ header: JSON.stringify({ v: 1, kind: 'reply', key: keyOf(9), restoreGen: 0, at: 1, bodyBytes: 0, blob: {} }), body64: '' }).status).toBe(200)
        expect(full.pauses.finish(key, replied(key)).status).not.toBe(200)
        expect(outboxKeys(full)).toEqual([keyOf(9)])

        const claimed = moduleRig()
        const other = await goingOn(claimed)
        expect(claimed.pauses.finish(other, replied(other, { claim: 'x' })).status).toBe(409)
        expect(outboxKeys(claimed)).toEqual([])
        writeStateDoc(claimed.rig.dir, 2, { restoreGen: 1 }, { outboxEpoch: EPOCH })
        expect(claimed.pauses.finish(other, replied(other)).status).toBe(409)
        expect(outboxKeys(claimed)).toEqual([])
    })
})
