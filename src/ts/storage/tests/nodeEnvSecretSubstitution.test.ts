// @vitest-environment node
/**
 * `${NAME}` substitution on the real `server/node/server.cjs` (a child process)
 * against loopback targets that record what they receive. A whole header value
 * or query value that is a reference gets the server's environment value on
 * `/proxy`, `/proxy2` and the stream jobs, after the target URL parses; an
 * unresolvable reference answers a coded 400 before any connection; a
 * cross-origin redirect never carries a substituted header; and no answer, log
 * line or header carries the value.
 */
import { request, createServer, type IncomingHttpHeaders, type OutgoingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
import { startNodeServer, type NodeServerFixture } from './nodeServerFixture'

interface Hit {
    method: string | undefined
    url: string | undefined
    headers: IncomingHttpHeaders
}

const AMP_VALUE = 'a&b c+d/é'
const SERVER_ENV = {
    RISU_TEST_KEY: '  padded-secret  ',
    RISU_TEST_TOKEN: 'token-secret',
    RISU_AMP_KEY: AMP_VALUE,
    RISU_MULTILINE_KEY: 'line1\nline2',
    RISU_CTRL_KEY: 'ctrl\u0001secret',
    RISU_EMPTY_KEY: '   ',
    OPENAI_API_KEY: 'openai-secret',
    AWS_SECRET_ACCESS_KEY: 'aws-secret',
    RISU_ALLOWED_ENV: '',
}
const VALUE_FORMS = ['padded-secret', 'token-secret', 'openai-secret', 'aws-secret', 'ctrl', 'line1', AMP_VALUE, encodeURIComponent(AMP_VALUE), JSON.stringify(AMP_VALUE).slice(1, -1)]

let fixture: NodeServerFixture
let target: Server
let other: Server
let targetUrl = ''
let otherUrl = ''
let hits: Hit[] = []
let otherHits: Hit[] = []
const open: Array<() => void> = []

function listen(server: Server): Promise<string> {
    return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)))
}

beforeAll(async () => {
    fixture = await startNodeServer({ env: SERVER_ENV })
    other = createServer((incoming, response) => {
        incoming.resume()
        incoming.on('end', () => {
            otherHits.push({ method: incoming.method, url: incoming.url, headers: incoming.headers })
            response.writeHead(200, { 'content-type': 'text/plain' })
            response.end('other-ok')
        })
    })
    otherUrl = await listen(other)
    target = createServer((incoming, response) => {
        incoming.resume()
        incoming.on('end', () => {
            hits.push({ method: incoming.method, url: incoming.url, headers: incoming.headers })
            const path = (incoming.url ?? '').split('?')[0]
            if (path === '/redirect-cross') {
                response.writeHead(307, { location: `${otherUrl}/landed?from=a` })
            } else if (path === '/redirect-literal') {
                response.writeHead(307, { location: `${otherUrl}/landed?k=\${RISU_TEST_KEY}` })
            } else if (path === '/redirect-same') {
                response.writeHead(307, { location: '/t-after' })
            } else if (path === '/upstream-code') {
                response.writeHead(200, { 'content-type': 'text/plain', 'risu-secret-ref-error': 'unavailable' })
            } else if (path === '/slow') {
                open.push(() => response.destroy())
                return
            } else {
                response.writeHead(200, { 'content-type': 'text/plain' })
            }
            response.end('ok')
        })
    })
    targetUrl = await listen(target)
}, 60_000)

afterEach(() => {
    hits = []
    otherHits = []
    for (const close of open.splice(0)) {
        close()
    }
})

afterAll(async () => {
    await fixture?.stop()
    for (const server of [target, other]) {
        await new Promise<void>((resolve) => {
            server?.closeAllConnections()
            server?.close(() => resolve())
        })
    }
}, 30_000)

interface Answer { status: number, headers: IncomingHttpHeaders, text: string }

/** A request with exactly these headers (fetch cannot send a raw browser header set). */
function send(method: string, path: string, headers: OutgoingHttpHeaders, body?: string, fx: NodeServerFixture = fixture): Promise<Answer> {
    const url = new URL(fx.baseUrl)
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

async function proxy(route: '/proxy' | '/proxy2', url: string, headers: Record<string, string>, extra: OutgoingHttpHeaders = {}, method: 'POST' | 'GET' = 'POST', fx: NodeServerFixture = fixture): Promise<Answer> {
    return send(method, route, {
        'risu-auth': await fx.authHeader(),
        'risu-url': encodeURIComponent(url),
        'risu-header': encodeURIComponent(JSON.stringify(headers)),
        ...(method === 'POST' ? { 'content-type': 'application/json' } : {}),
        ...extra,
    }, method === 'POST' ? '{"a":1}' : undefined, fx)
}

function expectNoValue(text: string) {
    for (const form of VALUE_FORMS) {
        expect(text).not.toContain(form)
    }
}

function expectCodedRefusal(answer: Answer, name: string) {
    expect(answer.status).toBe(400)
    expect(answer.headers['risu-secret-ref-error']).toBe('unavailable')
    expect(JSON.parse(answer.text)).toEqual({ error: 'Secret reference unavailable', code: 'SECRET_REF_UNAVAILABLE', name })
    expectNoValue(answer.text)
}

async function settle(): Promise<void> {
    await new Promise<void>((resolve) => setTimeout(resolve, 300))
}

async function createJob(body: Record<string, unknown>): Promise<Answer> {
    return send('POST', '/proxy-stream-jobs', { 'risu-auth': await fixture.authHeader(), 'content-type': 'application/json' }, JSON.stringify({ method: 'POST', bodyBase64: '', ...body }))
}

describe('header and query substitution', { timeout: 30_000 }, () => {
    test.each(['/proxy', '/proxy2'] as const)('S1-T2 %s: a header reference reaches the target as the trimmed value', async (route) => {
        const answer = await proxy(route, `${targetUrl}/t`, { authorization: 'Bearer ${RISU_TEST_KEY}', 'x-api-key': '${RISU_TEST_TOKEN}', 'x-keep': 'plain' })
        expect(answer.status).toBe(200)
        expect(hits).toHaveLength(1)
        expect(hits[0].headers.authorization).toBe('Bearer padded-secret')
        expect(hits[0].headers['x-api-key']).toBe('token-secret')
        expect(hits[0].headers['x-keep']).toBe('plain')
    })

    test('S1-T3 a query reference is replaced by the encoded value and the other pieces stay byte for byte', async () => {
        await proxy('/proxy2', `${targetUrl}/t?q=a+b%20c&key=\${RISU_AMP_KEY}&x=%7E`, {})
        await proxy('/proxy2', `${targetUrl}/t?q=a+b%20c&key=%24%7BRISU_AMP_KEY%7D&x=%7E`, {})
        expect(hits).toHaveLength(2)
        for (const hit of hits) {
            expect(hit.url).toBe(`/t?q=a+b%20c&key=${encodeURIComponent(AMP_VALUE)}&x=%7E`)
        }
    })

    test('S1-T4 GET /proxy2 substitutes, and /proxy GET without risu-header substitutes a raw client header', async () => {
        const viaMap = await proxy('/proxy2', `${targetUrl}/t?k=\${RISU_TEST_TOKEN}`, { authorization: 'Bearer ${RISU_TEST_KEY}' }, {}, 'GET')
        expect(viaMap.status).toBe(200)
        expect(hits[0].url).toBe('/t?k=token-secret')
        expect(hits[0].headers.authorization).toBe('Bearer padded-secret')
        hits = []
        const raw = await send('GET', '/proxy', { 'risu-auth': await fixture.authHeader(), 'risu-url': encodeURIComponent(`${targetUrl}/t`), 'x-api-key': '${RISU_TEST_TOKEN}' })
        expect(raw.status).toBe(200)
        expect(hits[0].headers['x-api-key']).toBe('token-secret')
    })

    test('S1-T8 guard (passes before and after): a value outside the grammar reaches the target as the exact literal', async () => {
        const literals = ['${risu_x}', '${RISU-X}', '${ RISU_X }', '${${RISU_TEST_KEY}}', 'Basic ${RISU_TEST_KEY}', '${RISU_TEST_KEY}x']
        for (const literal of literals) {
            hits = []
            const answer = await proxy('/proxy2', `${targetUrl}/t?k=${encodeURIComponent(literal)}`, { 'x-lit': literal })
            expect(answer.status, `${literal}: ${answer.text}`).toBe(200)
            expect(hits[0].headers['x-lit']).toBe(literal)
            expect(decodeURIComponent((hits[0].url ?? '').split('k=')[1].split('&')[0])).toBe(literal)
        }
    })
})

describe('fail closed', { timeout: 30_000 }, () => {
    test('S1-T6 an unset name answers the coded 400 and nothing reaches the target', async () => {
        expectCodedRefusal(await proxy('/proxy2', `${targetUrl}/t`, { authorization: 'Bearer ${RISU_MISSING_KEY}' }), 'RISU_MISSING_KEY')
        expectCodedRefusal(await proxy('/proxy', `${targetUrl}/t?k=\${RISU_MISSING_KEY}`, {}), 'RISU_MISSING_KEY')
        await settle()
        expect(hits).toHaveLength(0)
    })

    test.each([
        ['a system name', 'PATH'],
        ['a set name that is not listed', 'OPENAI_API_KEY'],
        ['an empty value', 'RISU_EMPTY_KEY'],
        ['a multiline value', 'RISU_MULTILINE_KEY'],
        ['a control character', 'RISU_CTRL_KEY'],
    ])('S1-T7 %s is refused like an unset name, in a header and in the query', async (_label, name) => {
        expectCodedRefusal(await proxy('/proxy2', `${targetUrl}/t`, { 'x-k': `\${${name}}` }), name)
        expectCodedRefusal(await proxy('/proxy2', `${targetUrl}/t?k=\${${name}}`, {}), name)
        await settle()
        expect(hits).toHaveLength(0)
    })

    test('S1-T7 RISU_ALLOWED_ENV admits a listed name and still refuses an unlisted one', async () => {
        const allowing = await startNodeServer({ env: { ...SERVER_ENV, RISU_ALLOWED_ENV: 'OPENAI_API_KEY' } })
        try {
            const listed = await proxy('/proxy2', `${targetUrl}/t`, { 'x-k': '${OPENAI_API_KEY}' }, {}, 'POST', allowing)
            expect(listed.status).toBe(200)
            expect(hits[0].headers['x-k']).toBe('openai-secret')
            hits = []
            expectCodedRefusal(await proxy('/proxy2', `${targetUrl}/t`, { 'x-k': '${AWS_SECRET_ACCESS_KEY}' }, {}, 'POST', allowing), 'AWS_SECRET_ACCESS_KEY')
            expect(hits).toHaveLength(0)
        } finally {
            await allowing.stop()
        }
    })

    test('S1-T13 a URL that does not parse substitutes nothing, reads no environment and answers the existing 400', async () => {
        for (const bad of ['http://exa mple.com/?key=${RISU_TEST_KEY}', 'http://[::1/?key=${RISU_TEST_KEY}', '/v1?key=${RISU_TEST_KEY}', 'ht!tp://h/?key=${RISU_TEST_KEY}']) {
            // An unset name: a server that substituted anyway would answer the coded refusal instead.
            const answer = await proxy('/proxy2', bad.replace('RISU_TEST_KEY', 'RISU_MISSING_KEY'), { 'x-k': '${RISU_MISSING_KEY}' })
            expect(answer.status).toBe(400)
            expect(answer.headers['risu-secret-ref-error']).toBeUndefined()
            expect(answer.text).not.toContain('SECRET_REF_UNAVAILABLE')
            expectNoValue(answer.text)
        }
        await settle()
        expect(hits).toHaveLength(0)
        expectNoValue(fixture.output())
    })
})

describe('stream jobs', { timeout: 30_000 }, () => {
    test('S1-T5 a job substitutes the headers and the query of the normalised URL', async () => {
        const created = await createJob({ url: `${targetUrl}/t?k=\${RISU_AMP_KEY}`, headers: { authorization: 'Bearer ${RISU_TEST_KEY}' } })
        expect(created.status).toBe(200)
        expect(JSON.parse(created.text)).toMatchObject({ jobId: expect.any(String) })
        await settle()
        expect(hits).toHaveLength(1)
        expect(hits[0].url).toBe(`/t?k=${encodeURIComponent(AMP_VALUE)}`)
        expect(hits[0].headers.authorization).toBe('Bearer padded-secret')
        expectNoValue(created.text)
    })

    test('S1-T5 an unset name answers a synchronous coded 400 with no job and no connection', async () => {
        const created = await createJob({ url: `${targetUrl}/t`, headers: { authorization: 'Bearer ${RISU_MISSING_KEY}' } })
        expectCodedRefusal(created, 'RISU_MISSING_KEY')
        expect(JSON.parse(created.text)).not.toHaveProperty('jobId')
        const inQuery = await createJob({ url: `${targetUrl}/t?k=\${RISU_MISSING_KEY}`, headers: {} })
        expectCodedRefusal(inQuery, 'RISU_MISSING_KEY')
        await settle()
        expect(hits).toHaveLength(0)
    })

    test('S1-T10 a job the policy refuses carries no value', async () => {
        const refused = await createJob({ url: 'http://8.8.8.8/?k=${RISU_TEST_KEY}', headers: { authorization: 'Bearer ${RISU_TEST_KEY}' } })
        expect(refused.status).toBeGreaterThanOrEqual(400)
        expectNoValue(refused.text)
        expectNoValue(JSON.stringify(refused.headers))
    })
})

describe('redirects', { timeout: 30_000 }, () => {
    test('S1-T9 a cross-origin hop drops every substituted header and uses the Location as it is', async () => {
        const answer = await proxy('/proxy2', `${targetUrl}/redirect-cross`, { authorization: 'Bearer ${RISU_TEST_KEY}', 'x-custom-key': '${RISU_TEST_TOKEN}', 'x-keep': 'plain' })
        expect(answer.status).toBe(200)
        expect(hits).toHaveLength(1)
        expect(hits[0].headers['x-custom-key']).toBe('token-secret')
        expect(otherHits).toHaveLength(1)
        expect(otherHits[0].url).toBe('/landed?from=a')
        expect(otherHits[0].headers.authorization).toBeUndefined()
        expect(otherHits[0].headers['x-custom-key']).toBeUndefined()
        expect(otherHits[0].headers['x-keep']).toBe('plain')
    })

    test('S1-T9 guard: a same-origin hop keeps the credential, and a reference in the Location reaches the next hop as a literal', async () => {
        await proxy('/proxy2', `${targetUrl}/redirect-same`, { authorization: 'Bearer ${RISU_TEST_KEY}' })
        expect(hits).toHaveLength(2)
        expect(hits[1].url).toBe('/t-after')
        expect(hits[1].headers.authorization).toBe('Bearer padded-secret')
        hits = []
        await proxy('/proxy2', `${targetUrl}/redirect-literal`, { authorization: 'Bearer ${RISU_TEST_KEY}' })
        expect(otherHits).toHaveLength(1)
        expect(otherHits[0].url).toBe('/landed?k=${RISU_TEST_KEY}')
    })
})

describe('non-disclosure', { timeout: 60_000 }, () => {
    test('S1-T11 an upstream risu-secret-ref-error header is not relayed', async () => {
        const answer = await proxy('/proxy2', `${targetUrl}/upstream-code`, {})
        expect(answer.status).toBe(200)
        expect(answer.headers['risu-secret-ref-error']).toBeUndefined()
    })

    test('S1-T10 success, policy refusal, timeout, closed port and refusal leave no value in an answer, a header or the output', async () => {
        const answers = [
            await proxy('/proxy2', `${targetUrl}/t`, { authorization: 'Bearer ${RISU_TEST_KEY}' }),
            await proxy('/proxy2', 'http://10.0.0.1/?k=${RISU_TEST_KEY}', { authorization: 'Bearer ${RISU_TEST_KEY}' }),
            await proxy('/proxy2', `${targetUrl}/slow?k=\${RISU_AMP_KEY}`, { authorization: 'Bearer ${RISU_TEST_KEY}' }, { 'risu-timeout-ms': '300' }),
            await proxy('/proxy2', 'http://127.0.0.1:1/?k=${RISU_AMP_KEY}', { authorization: 'Bearer ${RISU_TEST_KEY}' }),
            await proxy('/proxy2', `${targetUrl}/t`, { authorization: 'Bearer ${RISU_MISSING_KEY}', 'x-b': '${RISU_CTRL_KEY}' }),
            await proxy('/proxy2', `${targetUrl}/t`, { 'x-bad': 'a\nb', authorization: 'Bearer ${RISU_TEST_KEY}' }),
        ]
        expect(answers[1].status).toBeGreaterThanOrEqual(400)
        expect(answers[4].status).toBe(400)
        for (const answer of answers.slice(1)) {
            expectNoValue(answer.text)
            expectNoValue(JSON.stringify(answer.headers))
        }
        expectNoValue(answers[0].text)
        await settle()
        expectNoValue(fixture.output())
    })
})
