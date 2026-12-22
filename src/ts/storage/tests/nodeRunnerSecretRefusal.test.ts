// @vitest-environment node
/**
 * N-7: `${NAME}` substitution refuses the schedule runner's key on the real
 * `server/node/server.cjs` (a child process) against a loopback target that
 * records what it receives. The runner key gets the existing coded 400 on
 * `/proxy`, `/proxy2` and the stream jobs, nothing is forwarded, a viewer key is
 * unchanged, a request with no reference never reads the runner binding, and an
 * unreadable binding refuses a reference with the same coded 400, logged once.
 */
import { request, createServer, type IncomingHttpHeaders, type OutgoingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
import { startNodeServer, type NodeServerFixture } from './nodeServerFixture'
import { FAST_RUNNER_POLL, createKeyPair, loginAndPair, type TestKeyPair } from './nodeScheduleKeys'

const SECRET = 'runner-guard-secret'
const SERVER_ENV = { ...FAST_RUNNER_POLL, RISU_X_KEY: SECRET }
const LOG_MARK = 'Runner write guard: could not read the runner binding'

interface Hit {
    url: string | undefined
    headers: IncomingHttpHeaders
}
interface Answer { status: number, headers: IncomingHttpHeaders, text: string }

let fx: NodeServerFixture
let runner: TestKeyPair
let target: Server
let targetUrl = ''
let hits: Hit[] = []
let scratchDirs: string[] = []
const extraFixtures: NodeServerFixture[] = []

beforeAll(async () => {
    fx = await startNodeServer({ env: SERVER_ENV })
    runner = await createKeyPair()
    await loginAndPair(fx.baseUrl, fx.saveDir, runner)
    target = createServer((incoming, response) => {
        incoming.resume()
        incoming.on('end', () => {
            hits.push({ url: incoming.url, headers: incoming.headers })
            response.writeHead(200, { 'content-type': 'text/plain' })
            response.end('ok')
        })
    })
    targetUrl = await new Promise<string>((resolve) => target.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(target.address() as AddressInfo).port}`)))
}, 60_000)

afterEach(async () => {
    hits = []
    for (const fixture of extraFixtures.splice(0)) {
        await fixture.stop()
    }
    for (const dir of scratchDirs) {
        await rm(dir, { recursive: true, force: true })
    }
    scratchDirs = []
}, 60_000)

afterAll(async () => {
    await fx?.stop()
    await new Promise<void>((resolve) => {
        target?.closeAllConnections()
        target?.close(() => resolve())
    })
}, 30_000)

function send(fixture: NodeServerFixture, method: string, path: string, headers: OutgoingHttpHeaders, body?: string): Promise<Answer> {
    const url = new URL(fixture.baseUrl)
    return new Promise((resolve, reject) => {
        const outgoing = request({ host: '127.0.0.1', port: Number(url.port), method, path, headers }, (response) => {
            const chunks: Buffer[] = []
            response.on('data', (chunk: Buffer) => chunks.push(chunk))
            response.on('end', () => resolve({ status: response.statusCode ?? 0, headers: response.headers, text: Buffer.concat(chunks).toString('utf-8') }))
        })
        outgoing.on('error', reject)
        outgoing.end(body)
    })
}

type Who = 'runner' | 'viewer'

async function auth(who: Who, fixture: NodeServerFixture): Promise<string> {
    return who === 'runner' ? await runner.token() : await fixture.authHeader()
}

async function proxy(who: Who, route: '/proxy' | '/proxy2', url: string, headers: Record<string, string>, fixture: NodeServerFixture = fx): Promise<Answer> {
    return send(fixture, 'POST', route, {
        'risu-auth': await auth(who, fixture),
        'risu-url': encodeURIComponent(url),
        'risu-header': encodeURIComponent(JSON.stringify(headers)),
        'content-type': 'application/json',
    }, '{"a":1}')
}

async function streamJob(who: Who, headers: Record<string, string>, url: string, fixture: NodeServerFixture = fx): Promise<Answer> {
    return send(fixture, 'POST', '/proxy-stream-jobs', { 'risu-auth': await auth(who, fixture), 'content-type': 'application/json' }, JSON.stringify({ url, method: 'POST', bodyBase64: '', headers }))
}

function expectCodedRefusal(answer: Answer, name: string) {
    expect(answer.status).toBe(400)
    expect(answer.headers['risu-secret-ref-error']).toBe('unavailable')
    expect(JSON.parse(answer.text)).toEqual({ error: 'Secret reference unavailable', code: 'SECRET_REF_UNAVAILABLE', name })
    expect(answer.text).not.toContain(SECRET)
}

async function settle(): Promise<void> {
    await new Promise<void>((resolve) => setTimeout(resolve, 300))
}

describe('the runner key resolves no reference', () => {
    test.each(['/proxy', '/proxy2'] as const)('%s: a header reference from the runner key is the coded 400 and nothing is forwarded', async (route) => {
        expectCodedRefusal(await proxy('runner', route, `${targetUrl}/t`, { authorization: 'Bearer ${RISU_X_KEY}' }), 'RISU_X_KEY')
        await settle()
        expect(hits).toHaveLength(0)
    }, 30_000)

    test('a query reference from the runner key is the coded 400 and nothing is forwarded', async () => {
        expectCodedRefusal(await proxy('runner', '/proxy2', `${targetUrl}/t?k=\${RISU_X_KEY}`, {}), 'RISU_X_KEY')
        await settle()
        expect(hits).toHaveLength(0)
    }, 30_000)

    test('a GET /proxy2 reference from the runner key is the coded 400', async () => {
        const answer = await send(fx, 'GET', '/proxy2', {
            'risu-auth': await auth('runner', fx),
            'risu-url': encodeURIComponent(`${targetUrl}/t`),
            'risu-header': encodeURIComponent(JSON.stringify({ 'x-api-key': '${RISU_X_KEY}' })),
        })
        expectCodedRefusal(answer, 'RISU_X_KEY')
        expect(hits).toHaveLength(0)
    }, 30_000)

    test('a stream job with a reference from the runner key is the coded 400 and no job starts', async () => {
        expectCodedRefusal(await streamJob('runner', { authorization: 'Bearer ${RISU_X_KEY}' }, `${targetUrl}/t`), 'RISU_X_KEY')
        await settle()
        expect(hits).toHaveLength(0)
    }, 30_000)

    test('a viewer key is unchanged: the reference is substituted on /proxy2 and in a stream job', async () => {
        const answer = await proxy('viewer', '/proxy2', `${targetUrl}/t`, { authorization: 'Bearer ${RISU_X_KEY}' })
        expect(answer.status).toBe(200)
        expect(hits[0].headers.authorization).toBe(`Bearer ${SECRET}`)
        hits = []
        const job = await streamJob('viewer', { 'x-api-key': '${RISU_X_KEY}' }, `${targetUrl}/t`)
        expect(job.status).toBe(200)
        await settle()
        expect(hits[0]?.headers['x-api-key']).toBe(SECRET)
    }, 30_000)

    test('the runner key with no reference is forwarded as before', async () => {
        const answer = await proxy('runner', '/proxy2', `${targetUrl}/t`, { 'x-plain': 'plain' })
        expect(answer.status).toBe(200)
        expect(hits).toHaveLength(1)
        expect(hits[0].headers['x-plain']).toBe('plain')
    }, 30_000)
})

describe('an unreadable binding', () => {
    async function withBindingDirectory(): Promise<NodeServerFixture> {
        const workDir = await mkdtemp(join(tmpdir(), 'risu-refusal-'))
        scratchDirs.push(workDir)
        await mkdir(join(workDir, 'save', '__schedule-runner.json'), { recursive: true })
        const fixture = await startNodeServer({ workDir, env: SERVER_ENV })
        extraFixtures.push(fixture)
        return fixture
    }

    const logged = (fixture: NodeServerFixture) => fixture.output().split(LOG_MARK).length - 1

    test('a reference is the coded 400, nothing is forwarded, and the failure is logged once across requests', async () => {
        const fixture = await withBindingDirectory()
        expectCodedRefusal(await proxy('viewer', '/proxy2', `${targetUrl}/t`, { authorization: 'Bearer ${RISU_X_KEY}' }, fixture), 'RISU_X_KEY')
        expectCodedRefusal(await streamJob('viewer', { 'x-api-key': '${RISU_X_KEY}' }, `${targetUrl}/t`, fixture), 'RISU_X_KEY')
        await settle()
        expect(hits).toHaveLength(0)
        expect(logged(fixture)).toBe(1)
    }, 60_000)

    test('a request with no reference reads no binding: it is forwarded and nothing is logged', async () => {
        const fixture = await withBindingDirectory()
        const answer = await proxy('viewer', '/proxy2', `${targetUrl}/t`, { 'x-plain': 'plain' }, fixture)
        expect(answer.status).toBe(200)
        expect(hits).toHaveLength(1)
        expect(logged(fixture)).toBe(0)
    }, 60_000)
})
