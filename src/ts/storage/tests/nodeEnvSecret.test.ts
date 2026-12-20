// @vitest-environment node
/**
 * `/api/env-secret` against the real `server/node/server.cjs`, run as a child
 * process. The route is retired: an authorized caller gets one fixed 404 for
 * every body, so no environment value and no name's presence is ever returned
 * (references resolve inside the proxy routes instead). The route still sits
 * behind auth, and an old page bundle that calls it reads the 404 as
 * "unavailable".
 */
import { afterEach, describe, expect, test } from 'vitest'
import { startNodeServer, type NodeServerFixture } from './nodeServerFixture'

let fixture: NodeServerFixture | undefined

afterEach(async () => {
    await fixture?.stop()
    fixture = undefined
}, 30_000)

const SERVER_ENV = {
    RISU_TEST_KEY: '  padded-secret  ',
    RISU_TEST_TOKEN: 'token-secret',
    RISU_MULTILINE_KEY: 'line1\nline2',
    AWS_SECRET_ACCESS_KEY: 'aws-secret',
    OPENAI_API_KEY: 'openai-secret',
    RISU_ALLOWED_ENV: 'OPENAI_API_KEY',
}
const VALUES = ['padded-secret', 'token-secret', 'line1', 'aws-secret', 'openai-secret']

async function start(env: Record<string, string> = {}): Promise<NodeServerFixture> {
    fixture = await startNodeServer({ env: { ...SERVER_ENV, ...env } })
    return fixture
}

interface Answer { status: number, body: string, cacheControl: string | null }

async function ask(fx: NodeServerFixture, payload: unknown, authenticated = true): Promise<Answer> {
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    if (authenticated) {
        headers['risu-auth'] = await fx.authHeader()
    }
    const response = await fetch(`${fx.baseUrl}/api/env-secret`, {
        method: 'POST',
        headers,
        body: payload === undefined ? undefined : JSON.stringify(payload),
    })
    return { status: response.status, body: await response.text(), cacheControl: response.headers.get('cache-control') }
}

// Each test starts a server, whose launch alone may take up to the fixture's ready timeout.
describe('/api/env-secret', { timeout: 60_000 }, () => {
    test('refuses an unauthenticated request without revealing the value', async () => {
        const fx = await start()
        const answer = await ask(fx, { name: 'RISU_TEST_KEY' }, false)
        expect(answer.status).not.toBe(200)
        expect(answer.status).not.toBe(404)
        for (const value of VALUES) {
            expect(answer.body).not.toContain(value)
        }
    })

    test('answers the same 404 for a set key, an unset name, a listed name, a system name, a malformed name and any body', async () => {
        const fx = await start()
        const payloads: unknown[] = [
            { name: 'RISU_TEST_KEY' }, { name: 'RISU_TEST_TOKEN' }, { name: 'RISU_MISSING_KEY' }, { name: 'OPENAI_API_KEY' },
            { name: 'PATH' }, { name: 'AWS_SECRET_ACCESS_KEY' }, { name: 'RISU_MULTILINE_KEY' }, { name: 'risu_test_key' },
            { name: 'RISU-TEST-KEY' }, { name: 5 }, { name: ['RISU_TEST_KEY'] }, { name: null }, {}, undefined,
        ]
        const answers: Answer[] = []
        for (const payload of payloads) {
            answers.push(await ask(fx, payload))
        }
        for (const answer of answers) {
            expect(answer.status).toBe(404)
            expect(answer.body).toBe('{"error":"unavailable"}')
            expect(answer.cacheControl).toBe('no-store')
        }
        const output = fx.output()
        for (const value of VALUES) {
            expect(output).not.toContain(value)
        }
    })
})
