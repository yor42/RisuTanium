// @vitest-environment node
/**
 * The schedule runner routes of the real `server/node/server.cjs` (pairing,
 * heartbeat, status, unpair) over a real child process and a real save
 * directory. Every row is a new rule proven by a mutant: the base has no runner
 * route. Keys come from `nodeScheduleKeys.ts`, pairing goes through the
 * supervisor's own file (`__schedule-runner-code.request`).
 *
 * Rows: T3-1r pairing over HTTP, T3-2 isMe, T3-7s heartbeat and no widening,
 * T3-13 unpair, T3-B2 binding errors, E2 fresh outbox directory, E3 and E4.
 */
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { startNodeServer, type NodeServerFixture, type NodeServerOptions } from './nodeServerFixture'
import { FAST_RUNNER_POLL, KEY_A, authedFetch, createKeyPair, enrolWithKey, loginAndPair, loginWithKey, mintCode, pairRunner, replyRequest, type TestKeyPair } from './nodeScheduleKeys'

const BINDING = '__schedule-runner.json'
const KEYS = '__known_public_key_hashes.json'
const CODE = '__schedule-runner-code'
const REPLACED = { error: 'Runner replaced', code: 'replaced' }
const REFUSED = { error: 'Pairing refused', code: 'schedule-enrol-refused' }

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
    const dir = await mkdtemp(join(tmpdir(), 'risu-runner-seed-'))
    scratchDirs.push(dir)
    await mkdir(join(dir, 'save'))
    return dir
}

const viewerFetch = async (fixture: NodeServerFixture, method: string, path: string, body?: unknown) => {
    const headers: Record<string, string> = { 'risu-auth': await fixture.authHeader() }
    if (body !== undefined) {
        headers['content-type'] = 'application/json'
    }
    return fetch(`${fixture.baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
}

const putDoc = (fixture: NodeServerFixture, kind: 'change' | 'restore-clear', ifRev: number, doc: Record<string, unknown>) => viewerFetch(fixture, 'PUT', '/api/schedule/state', { kind, ifRev, writeId: 'a'.repeat(32), doc })

const heartbeat = (fixture: NodeServerFixture, pair: TestKeyPair, token?: Promise<string>) => (async () => {
    const headers = { 'risu-auth': await (token ?? pair.token()), 'content-type': 'application/json' }
    return fetch(`${fixture.baseUrl}/api/schedule/runner/heartbeat`, { method: 'POST', headers, body: JSON.stringify({ zone: 'Asia/Seoul' }) })
})()

/** A heartbeat that promises a body and never sends it: the answer must come without one. */
function heartbeatWithoutBody(baseUrl: string, token: string): Promise<{ status: number, text: string }> {
    return new Promise((resolve, reject) => {
        const req = request(`${baseUrl}/api/schedule/runner/heartbeat`, { method: 'POST', headers: { 'risu-auth': token, 'content-type': 'application/json', 'content-length': '100' } }, (res) => {
            const chunks: Buffer[] = []
            res.on('data', (chunk: Buffer) => chunks.push(chunk))
            res.on('end', () => {
                req.destroy()
                resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf-8') })
            })
        })
        req.on('error', reject)
        setTimeout(() => {
            req.destroy()
            reject(new Error('no answer before the body'))
        }, 5000)
        req.flushHeaders()
    })
}

const knownKeys = async (fixture: NodeServerFixture) => JSON.parse(await readFile(join(fixture.saveDir, KEYS), 'utf-8')) as string[]

describe('pairing over HTTP (T3-1r)', () => {
    test('T3-1r. a code from the request file pairs the key: request and code files are gone, caps report paired, the heartbeat answers 204', async () => {
        const fixture = await start()
        const runner = await createKeyPair()
        expect((await loginWithKey(fixture.baseUrl, runner)).status).toBe(200)
        const enrol = await pairRunner(fixture.baseUrl, fixture.saveDir, runner)
        expect(enrol.status).toBe(200)
        expect(existsSync(join(fixture.saveDir, CODE))).toBe(false)
        expect(existsSync(join(fixture.saveDir, '__schedule-runner-code.request'))).toBe(false)
        const binding = JSON.parse(await readFile(join(fixture.saveDir, BINDING), 'utf-8')) as { v: number, keyHash: string }
        expect(binding).toMatchObject({ v: 1, keyHash: runner.keyHash })
        expect(await (await viewerFetch(fixture, 'GET', '/api/caps')).json()).toMatchObject({ scheduleRunner: true })
        expect((await heartbeat(fixture, runner)).status).toBe(204)
    }, 60_000)

    test('T3-1r. the loopback check reads the socket address: with a trusted proxy header naming another host, the loopback socket still pairs', async () => {
        const fixture = await start({ env: { TRUST_PROXY: 'loopback' } })
        const runner = await createKeyPair()
        expect((await loginWithKey(fixture.baseUrl, runner)).status).toBe(200)
        const code = await mintCode(fixture.saveDir)
        const reply = await fetch(`${fixture.baseUrl}/api/schedule/runner/enrol`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.0.0.5' },
            body: JSON.stringify({ code, publicKey: runner.publicJwk }),
        })
        expect(reply.status).toBe(200)
        expect(await reply.json()).toEqual({ ok: true })
        expect(JSON.parse(await readFile(join(fixture.saveDir, BINDING), 'utf-8'))).toMatchObject({ keyHash: runner.keyHash })
    }, 60_000)

    test('T3-1r. a used, wrong, malformed or missing code and a non-object or absent public key all get the same 400 body', async () => {
        const fixture = await start()
        const runner = await createKeyPair()
        await loginWithKey(fixture.baseUrl, runner)
        const code = await mintCode(fixture.saveDir)
        const other = await createKeyPair()
        const wrong = await enrolWithKey(fixture.baseUrl, '0'.repeat(64), other)
        expect(wrong.status).toBe(400)
        expect(await wrong.json()).toEqual(REFUSED)
        const bodies: string[] = []
        for (const attempt of [
            () => enrolWithKey(fixture.baseUrl, 'xyz', other),
            () => enrolWithKey(fixture.baseUrl, code, other, 'not an object'),
            () => enrolWithKey(fixture.baseUrl, code, other, null),
            () => enrolWithKey(fixture.baseUrl, code, other, undefined),
            () => enrolWithKey(fixture.baseUrl, code, other, [1]),
        ]) {
            const reply = await attempt()
            expect(reply.status).toBe(400)
            bodies.push(await reply.text())
        }
        expect(new Set(bodies)).toEqual(new Set([JSON.stringify(REFUSED)]))
        // None of those consumed the held code.
        expect((await enrolWithKey(fixture.baseUrl, code, runner)).status).toBe(200)
        const reused = await enrolWithKey(fixture.baseUrl, code, runner)
        expect(reused.status).toBe(400)
        expect(await reused.json()).toEqual(REFUSED)
    }, 60_000)

    test('T3-1r. a restart refuses the old code, and the leftover code file goes once the process holds the lock again', async () => {
        const fixture = await start()
        const runner = await createKeyPair()
        await loginWithKey(fixture.baseUrl, runner)
        const code = await mintCode(fixture.saveDir)
        // A stopped process leaves its lock; removing it stands for a clean shutdown.
        await fixture.halt()
        await rm(join(fixture.saveDir, '__schedule.lock'), { force: true })
        await fixture.restart()
        const reply = await enrolWithKey(fixture.baseUrl, code, runner)
        expect(reply.status).toBe(400)
        expect(await reply.json()).toEqual(REFUSED)
        expect(existsSync(join(fixture.saveDir, BINDING))).toBe(false)
        // A first state write makes this process the holder; its next poll sweeps the file.
        expect((await putDoc(fixture, 'change', 0, {})).status).toBe(200)
        const deadline = Date.now() + 10_000
        while (existsSync(join(fixture.saveDir, CODE)) && Date.now() < deadline) {
            await new Promise<void>((resolve) => setTimeout(resolve, 100))
        }
        expect(existsSync(join(fixture.saveDir, CODE))).toBe(false)
        expect((await enrolWithKey(fixture.baseUrl, code, runner)).status).toBe(400)
    }, 60_000)

    test('T3-1r. an enrol burst gets 429 on its own bucket while login still answers', async () => {
        const fixture = await start()
        const other = await createKeyPair()
        const statuses: number[] = []
        for (let index = 0; index < 14; index++) {
            statuses.push((await enrolWithKey(fixture.baseUrl, '0'.repeat(64), other)).status)
        }
        expect(statuses).toContain(429)
        expect((await loginWithKey(fixture.baseUrl, other)).status).toBe(200)
    }, 60_000)

    test('T3-1r. a new key replaces the old one: the old key is no longer known and appears once in no list, the same key stays', async () => {
        const fixture = await start()
        const first = await createKeyPair()
        const second = await createKeyPair()
        await loginAndPair(fixture.baseUrl, fixture.saveDir, first)
        expect(await knownKeys(fixture)).toContain(first.keyHash)
        await loginWithKey(fixture.baseUrl, first)
        expect((await knownKeys(fixture)).filter((hash) => hash === first.keyHash)).toHaveLength(2)

        expect((await pairRunner(fixture.baseUrl, fixture.saveDir, first)).status).toBe(200)
        expect(await knownKeys(fixture)).toContain(first.keyHash)

        expect((await pairRunner(fixture.baseUrl, fixture.saveDir, second)).status).toBe(200)
        const keys = await knownKeys(fixture)
        expect(keys).not.toContain(first.keyHash)
        expect(keys.filter((hash) => hash === second.keyHash)).toHaveLength(1)
        const refused = await authedFetch(fixture.baseUrl, first, 'GET', '/api/caps')
        expect(refused.status).toBe(400)
        expect(await refused.json()).toEqual({ error: 'Unknown Public Key' })
        expect((await heartbeat(fixture, second)).status).toBe(204)
    }, 60_000)
})

describe('status and role (T3-2)', () => {
    test('T3-2. isMe is true only for the paired key; no binding gives paired false', async () => {
        const fixture = await start()
        const runner = await createKeyPair()
        const before = await viewerFetch(fixture, 'GET', '/api/schedule/runner')
        expect(before.headers.get('cache-control')).toBe('no-store')
        expect(await before.json()).toEqual({ paired: false, isMe: false, heartbeatAgeMs: null, zone: null, holder: false, outboxFull: false })
        await loginAndPair(fixture.baseUrl, fixture.saveDir, runner)
        expect((await heartbeat(fixture, runner)).status).toBe(204)
        const asRunner = await (await authedFetch(fixture.baseUrl, runner, 'GET', '/api/schedule/runner')).json() as Record<string, unknown>
        expect(asRunner).toMatchObject({ paired: true, isMe: true, holder: true, zone: 'Asia/Seoul', outboxFull: false })
        expect(typeof asRunner.heartbeatAgeMs).toBe('number')
        const asViewer = await (await viewerFetch(fixture, 'GET', '/api/schedule/runner')).json()
        expect(asViewer).toMatchObject({ paired: true, isMe: false, holder: true })
    }, 60_000)
})

describe('heartbeat and the key list (T3-7s)', () => {
    test('T3-7s. the bound key gets 204; a known unbound key and a never-known key get the same 403, before any body', async () => {
        const fixture = await start()
        const runner = await createKeyPair()
        const stranger = await createKeyPair()
        await loginAndPair(fixture.baseUrl, fixture.saveDir, runner)
        expect((await heartbeat(fixture, runner)).status).toBe(204)

        const viewer = await heartbeatWithoutBody(fixture.baseUrl, await fixture.authHeader())
        const unknown = await heartbeatWithoutBody(fixture.baseUrl, await stranger.token())
        expect(viewer.status).toBe(403)
        expect(JSON.parse(viewer.text)).toEqual(REPLACED)
        expect(unknown).toEqual(viewer)
    }, 60_000)

    test('T3-7s. a never-known key: a bad signature is 400 Invalid Signature, an expired token 400 Token Expired, an unparseable header 400', async () => {
        const fixture = await start()
        const stranger = await createKeyPair()
        const bad = await heartbeat(fixture, stranger, stranger.badSignatureToken())
        expect(bad.status).toBe(400)
        expect(await bad.json()).toEqual({ error: 'Invalid Signature' })
        const past = Math.floor(Date.now() / 1000) - 10
        const expired = await heartbeat(fixture, stranger, stranger.token({ iat: past - 100, exp: past }))
        expect(expired.status).toBe(400)
        expect(await expired.json()).toEqual({ error: 'Token Expired' })
        const garbage = await heartbeat(fixture, stranger, Promise.resolve('abc'))
        expect(garbage.status).toBe(400)
        expect(await garbage.json()).toEqual({ error: 'Invalid Token' })
        const none = await fetch(`${fixture.baseUrl}/api/schedule/runner/heartbeat`, { method: 'POST' })
        expect(none.status).toBe(400)
    }, 60_000)

    test('T3-7s. no widening: the same never-known valid token is 400 Unknown Public Key on every other route', async () => {
        const fixture = await start()
        const stranger = await createKeyPair()
        for (const [method, path] of [['GET', '/api/schedule/runner'], ['GET', '/api/caps'], ['GET', '/api/list'], ['GET', '/api/schedule/outbox'], ['DELETE', '/api/schedule/runner'], ['PUT', '/api/schedule/state']] as const) {
            const reply = await authedFetch(fixture.baseUrl, stranger, method, path, method === 'PUT' ? { kind: 'change', ifRev: 0, writeId: 'a'.repeat(32), doc: {} } : undefined)
            expect(reply.status, `${method} ${path}`).toBe(400)
            expect(await reply.json(), `${method} ${path}`).toEqual({ error: 'Unknown Public Key' })
        }
        const enrol = await authedFetch(fixture.baseUrl, stranger, 'POST', '/api/schedule/outbox', {})
        expect(enrol.status).toBe(400)
        expect(await enrol.json()).toEqual({ error: 'Unknown Public Key' })
    }, 60_000)

    test('T3-7s. a bound key that is no longer on the key list gets 403 and no 204', async () => {
        const fixture = await start()
        const runner = await createKeyPair()
        await loginAndPair(fixture.baseUrl, fixture.saveDir, runner)
        const keys = (await knownKeys(fixture)).filter((hash) => hash !== runner.keyHash)
        await fixture.halt()
        await writeFile(join(fixture.saveDir, KEYS), JSON.stringify(keys))
        await fixture.restart()
        const reply = await heartbeat(fixture, runner)
        expect(reply.status).toBe(403)
        expect(await reply.json()).toEqual(REPLACED)
    }, 60_000)

    test('T3-7s. the heartbeat also answers on a process that does not hold the lock', async () => {
        const workDir = await scratchWorkDir()
        const first = await start({ workDir })
        const runner = await createKeyPair()
        await loginAndPair(first.baseUrl, first.saveDir, runner)
        const second = await start({ workDir })
        expect(await (await viewerFetch(second, 'GET', '/api/schedule/state')).json()).toMatchObject({ holder: false })
        expect((await heartbeat(second, runner)).status).toBe(204)
    }, 90_000)

    test('T3-7s. a malformed zone is 400 for the bound key', async () => {
        const fixture = await start()
        const runner = await createKeyPair()
        await loginAndPair(fixture.baseUrl, fixture.saveDir, runner)
        const reply = await authedFetch(fixture.baseUrl, runner, 'POST', '/api/schedule/runner/heartbeat', { zone: 'bad zone!' })
        expect(reply.status).toBe(400)
        expect(await reply.json()).toMatchObject({ code: 'schedule-runner-zone' })
    }, 60_000)
})

describe('unpair (T3-13)', () => {
    test('T3-13. the runner key gets 403, a viewer unpairs: key removed, caps false, heartbeat 403; a second unpair is absent; records stay listable', async () => {
        const fixture = await start()
        const runner = await createKeyPair()
        await loginAndPair(fixture.baseUrl, fixture.saveDir, runner)
        expect((await putDoc(fixture, 'change', 0, {})).status).toBe(200)
        expect((await authedFetch(fixture.baseUrl, runner, 'POST', '/api/schedule/outbox', replyRequest(KEY_A, 0, 'hello'))).status).toBe(200)

        const refused = await authedFetch(fixture.baseUrl, runner, 'DELETE', '/api/schedule/runner')
        expect(refused.status).toBe(403)
        expect(await refused.json()).toMatchObject({ code: 'schedule-runner-refused' })
        expect(existsSync(join(fixture.saveDir, BINDING))).toBe(true)

        const unpair = await viewerFetch(fixture, 'DELETE', '/api/schedule/runner')
        expect(unpair.status).toBe(200)
        expect(await unpair.json()).toEqual({ result: 'removed' })
        expect(existsSync(join(fixture.saveDir, BINDING))).toBe(false)
        expect(await knownKeys(fixture)).not.toContain(runner.keyHash)
        expect(await (await viewerFetch(fixture, 'GET', '/api/caps')).json()).toMatchObject({ scheduleRunner: false })
        const beat = await heartbeat(fixture, runner)
        expect(beat.status).toBe(403)
        expect(await beat.json()).toEqual(REPLACED)
        expect(await (await viewerFetch(fixture, 'DELETE', '/api/schedule/runner')).json()).toEqual({ result: 'absent' })

        const list = await (await viewerFetch(fixture, 'GET', '/api/schedule/outbox')).json() as { items: { key: string, class: string }[] }
        expect(list.items.map((item) => [item.key, item.class])).toEqual([[KEY_A, 'deliver']])
    }, 60_000)

    test('T3-13. a process that does not hold the lock answers 423 and changes nothing', async () => {
        const workDir = await scratchWorkDir()
        const first = await start({ workDir })
        const runner = await createKeyPair()
        await loginAndPair(first.baseUrl, first.saveDir, runner)
        const second = await start({ workDir })
        const reply = await viewerFetch(second, 'DELETE', '/api/schedule/runner')
        expect(reply.status).toBe(423)
        expect(existsSync(join(second.saveDir, BINDING))).toBe(true)
        expect(await knownKeys(second)).toContain(runner.keyHash)
    }, 90_000)
})

describe('binding errors (T3-B2)', () => {
    async function seeded(content: string | null): Promise<NodeServerFixture> {
        const workDir = await scratchWorkDir()
        if (content === null) {
            await mkdir(join(workDir, 'save', BINDING))
        } else {
            await writeFile(join(workDir, 'save', BINDING), content)
        }
        return start({ workDir })
    }

    for (const [name, content] of [['unparseable', 'not json {{'], ['newer version', JSON.stringify({ v: 2, keyHash: 'a'.repeat(64), pairedAt: 1 })]] as const) {
        test(`T3-B2. an ${name} binding reads as not paired, is kept byte for byte, and no key is the runner`, async () => {
            const fixture = await seeded(content)
            const runnerLike = await createKeyPair()
            await loginWithKey(fixture.baseUrl, runnerLike)
            expect(await (await viewerFetch(fixture, 'GET', '/api/caps')).json()).toMatchObject({ scheduleRunner: false })
            for (const pair of [runnerLike]) {
                expect(await (await authedFetch(fixture.baseUrl, pair, 'GET', '/api/schedule/runner')).json()).toMatchObject({ paired: false, isMe: false })
            }
            expect(await (await viewerFetch(fixture, 'GET', '/api/schedule/runner')).json()).toMatchObject({ paired: false, isMe: false })
            await writeFile(join(fixture.saveDir, '__schedule-runner-code.request'), '')
            await new Promise<void>((resolve) => setTimeout(resolve, 600))
            expect(await readFile(join(fixture.saveDir, BINDING), 'utf-8')).toBe(content)
        }, 60_000)
    }

    test('T3-B2. a directory in place of the binding: caps stay 200 with false and the outbox list still answers, every other runner or viewer route answers 500 schedule-runner-io and does nothing', async () => {
        const fixture = await seeded(null)
        const runner = await createKeyPair()
        await loginWithKey(fixture.baseUrl, runner)
        const caps = await viewerFetch(fixture, 'GET', '/api/caps')
        expect(caps.status).toBe(200)
        expect(await caps.json()).toMatchObject({ scheduleRunner: false })
        for (const [method, path, body] of [
            ['GET', '/api/schedule/runner', undefined],
            ['DELETE', '/api/schedule/runner', undefined],
            ['POST', '/api/schedule/outbox', replyRequest(KEY_A, 0, 'x')],
            ['POST', '/api/schedule/runner/heartbeat', { zone: 'UTC' }],
        ] as const) {
            const reply = await viewerFetch(fixture, method, path, body)
            expect(reply.status, `${method} ${path}`).toBe(500)
            expect(await reply.json(), `${method} ${path}`).toMatchObject({ code: 'schedule-runner-io' })
        }
        // Reading the outbox takes any signed-in key, so it does not ask the binding.
        expect((await viewerFetch(fixture, 'GET', '/api/schedule/outbox')).status).toBe(200)
        expect((await readdir(fixture.saveDir)).filter((name) => name.startsWith('__schedule-outbox'))).toEqual([])
        expect((await heartbeat(fixture, runner)).status).toBe(500)
    }, 60_000)

    test('T3-B2. an outbox path that is a file: caps 200 and GET runner reports outboxFull true', async () => {
        const workDir = await scratchWorkDir()
        await writeFile(join(workDir, 'save', '__schedule-outbox'), 'not a directory')
        const fixture = await start({ workDir })
        expect((await viewerFetch(fixture, 'GET', '/api/caps')).status).toBe(200)
        const reply = await viewerFetch(fixture, 'GET', '/api/schedule/runner')
        expect(reply.status).toBe(200)
        expect(await reply.json()).toMatchObject({ outboxFull: true })
    }, 60_000)
})

describe('a fresh install has no outbox directory (E2)', () => {
    test('E2. GET runner reports outboxFull false, the list is empty, the first append creates the directory', async () => {
        const fixture = await start()
        const runner = await createKeyPair()
        await loginAndPair(fixture.baseUrl, fixture.saveDir, runner)
        expect(existsSync(join(fixture.saveDir, '__schedule-outbox'))).toBe(false)
        expect(await (await viewerFetch(fixture, 'GET', '/api/schedule/runner')).json()).toMatchObject({ outboxFull: false })
        expect(await (await viewerFetch(fixture, 'GET', '/api/schedule/outbox')).json()).toEqual({ restoreGen: 0, items: [], next: null })
        expect(existsSync(join(fixture.saveDir, '__schedule-outbox'))).toBe(false)
        expect((await putDoc(fixture, 'change', 0, {})).status).toBe(200)
        expect((await authedFetch(fixture.baseUrl, runner, 'POST', '/api/schedule/outbox', replyRequest(KEY_A, 0, 'first'))).status).toBe(200)
        expect(existsSync(join(fixture.saveDir, '__schedule-outbox', `${KEY_A}.rec`))).toBe(true)
    }, 60_000)
})
