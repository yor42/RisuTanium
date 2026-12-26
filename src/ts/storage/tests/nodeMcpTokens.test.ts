// @vitest-environment node
/**
 * The server's MCP sign-in token store and its `/api/mcp-oauth/*` routes. The module rows run
 * `server/node/mcpTokens.cjs` with a real temp folder, a plain `http` request function and the strict fake provider; the
 * route rows run the real `server/node/server.cjs` (a child process with the `nodeNetGuard.cjs` preload). Every host is
 * 127.0.0.1 or a synthetic name and every token a synthetic string; a pass says nothing about a real provider.
 */
import { createHash } from 'node:crypto'
import * as realFs from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { createServer, request as httpRequest, type ClientRequest, type IncomingMessage } from 'node:http'
import { createRequire } from 'node:module'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { parseTokenResponse, refreshForm } from '../../process/mcp/library/mcpOAuthFlow'
import { hexOfKey, startNodeServer, type NodeServerFixture } from './nodeServerFixture'
import { FAST_RUNNER_POLL, createKeyPair, loginAndPair, type TestKeyPair } from './nodeScheduleKeys'
import { startFakeProvider, type FakeProvider } from './oauthFakeProvider'

const FILE = '__mcp-tokens.json'
const GUARD = join(dirname(fileURLToPath(import.meta.url)), 'nodeNetGuard.cjs')

interface Answer {
    status: number
    body: Record<string, unknown> & { token?: string, minted?: boolean, refresh?: string, code?: string, expiresInMs?: number | null, lifetimeMs?: number, entries?: unknown[] }
}

interface Tokens {
    load(): void
    token(body: unknown, options: { withRefresh: boolean }): Promise<Answer>
    sync(body: unknown): Answer
    forget(body: unknown): Promise<Answer>
}

interface Module {
    createMcpTokens(deps: Record<string, unknown>): Tokens
    parseTokenAnswer(status: number, contentType: string | null, text: string): unknown
}

const { createMcpTokens, parseTokenAnswer } = createRequire(import.meta.url)(
    fileURLToPath(new URL('../../../../server/node/mcpTokens.cjs', import.meta.url)),
) as Module

interface RequestArg {
    method: string
    headers: Record<string, string>
    body: Buffer
    signal: AbortSignal
}

function requestChecked(url: string, arg: RequestArg): Promise<{ status: number, headers: IncomingMessage['headers'], body: IncomingMessage }> {
    return new Promise((resolve, reject) => {
        const outgoing: ClientRequest = httpRequest(url, {
            method: arg.method,
            headers: { ...arg.headers, 'content-length': String(arg.body.length) },
            signal: arg.signal,
        }, (response) => resolve({ status: response.statusCode ?? 502, headers: response.headers, body: response }))
        outgoing.on('error', reject)
        outgoing.end(arg.body)
    })
}

let provider: FakeProvider
let dir: string
let lines: string[]
let clock: number

beforeEach(async () => {
    provider = await startFakeProvider()
    provider.issue('REFRESH-1')
    dir = await mkdtemp(join(tmpdir(), 'risu-mcp-tokens-'))
    lines = []
    clock = 1_000_000_000_000
})

afterEach(async () => {
    await provider.stop()
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})

function make(overrides: Record<string, unknown> = {}): Tokens {
    const tokens = createMcpTokens({
        fs: realFs,
        saveDir: dir,
        requestChecked,
        policy: {},
        maxRedirects: 5,
        log: (line: string) => lines.push(line),
        now: () => clock,
        ...overrides,
    })
    tokens.load()
    return tokens
}

function signIn(overrides: Record<string, unknown> = {}) {
    return { id: 'srv-1', url: 'http://mcp.test/mcp', clientId: 'client-1', tokenUrl: provider.tokenUrl, at: 1000, refresh: 'REFRESH-1', secret: '', ...overrides }
}

/** The sign-in as `sync` takes it: no secret. */
function item(overrides: Record<string, unknown> = {}) {
    const { secret: _secret, ...rest } = signIn(overrides)
    return rest
}

const read = (tokens: Tokens, overrides: Record<string, unknown> = {}) => tokens.token(signIn(overrides), { withRefresh: true })

function fileText(): string {
    return realFs.readFileSync(join(dir, FILE), 'utf-8')
}

function stored(): Array<Record<string, unknown>> {
    return (JSON.parse(fileText()) as { entries: Array<Record<string, unknown>> }).entries
}

const spent = () => provider.hits.map((hit) => hit.form.refresh_token)

describe('token', () => {
    test('S1 two calls at once renew once; later calls reuse the access token', async () => {
        const tokens = make()
        const [first, second] = await Promise.all([read(tokens), read(tokens)])
        expect(provider.hits).toHaveLength(1)
        expect(first.body).toMatchObject({ token: 'ACCESS-2', minted: true, refresh: 'REFRESH-2', expiresInMs: 3_600_000, lifetimeMs: 3_600_000 })
        expect(second.body).toMatchObject({ token: 'ACCESS-2', minted: false, refresh: 'REFRESH-2' })
        clock += 1000
        expect((await read(tokens)).body).toMatchObject({ token: 'ACCESS-2', minted: false, expiresInMs: 3_599_000 })
        expect(provider.hits).toHaveLength(1)
        // The margin is 30 s: inside it the cached token is not reused.
        clock += 3_600_000 - 1000 - 29_000
        expect((await read(tokens)).body).toMatchObject({ token: 'ACCESS-3', minted: true })
        expect(spent()).toEqual(['REFRESH-1', 'REFRESH-2'])
    })

    test('S2 the file holds the new refresh token when the answer is ready; client secret and access token are not written', async () => {
        const tokens = make()
        const onDisk = await read(tokens, { secret: 'SECRET-synthetic' }).then((answer) => {
            expect(answer.status).toBe(200)
            return fileText()
        })
        expect(onDisk).toContain('REFRESH-2')
        expect(onDisk).not.toContain('SECRET-synthetic')
        expect(onDisk).not.toContain('ACCESS-2')
        expect(stored()).toEqual([{ id: 'srv-1', url: 'http://mcp.test/mcp', clientId: 'client-1', tokenUrl: provider.tokenUrl, at: 1000, refresh: 'REFRESH-2', t: clock, known: ['REFRESH-1', 'REFRESH-2'].map((token) => createHash('sha256').update(token).digest('hex')) }])
        expect((await readdir(dir)).sort()).toEqual([FILE])
    })

    test('the file keeps unknown members and load removes leftover temps only', async () => {
        const entry = { id: 'other', url: 'u', clientId: 'c', tokenUrl: 'http://127.0.0.1:1/t', at: 1, refresh: 'R-other', t: 5, newerMember: { a: 1 } }
        await writeFile(join(dir, FILE), JSON.stringify({ v: 1, entries: [entry], newerTop: [true] }))
        await writeFile(join(dir, `${FILE}.tmp-0123456789abcdef`), 'x')
        await writeFile(join(dir, `${FILE}.keep`), 'x')
        const tokens = make()
        await read(tokens)
        const parsed = JSON.parse(fileText()) as { entries: unknown[], newerTop: unknown }
        expect(parsed.newerTop).toEqual([true])
        expect(parsed.entries[0]).toEqual(entry)
        expect(parsed.entries).toHaveLength(2)
        expect((await readdir(dir)).sort()).toEqual([FILE, `${FILE}.keep`])
    })

    test.each([
        ['at', { at: 2000 }],
        ['clientId', { clientId: 'client-2' }],
        ['url', { url: 'http://mcp.test/other' }],
        ['tokenUrl', { tokenUrl: 'other' }],
    ])('S4 a sign-in that differs in %s never gets the stored token, and leaves its entry unchanged', async (_name, change) => {
        const tokens = make()
        await read(tokens)
        const first = stored()[0]
        provider.issue('REFRESH-own')
        const overrides = 'tokenUrl' in change ? { tokenUrl: `${provider.url}/token2` } : change
        const answer = await read(tokens, { ...overrides, refresh: 'REFRESH-own' })
        expect(answer.body.minted).toBe(true)
        expect(spent()).toEqual(['REFRESH-1', 'REFRESH-own'])
        expect(stored()).toHaveLength(2)
        expect(stored()[0]).toEqual(first)
    })

    test('S5 a forget sent during a renewal leaves no entry', async () => {
        const tokens = make()
        const held = provider.hold()
        const renewal = read(tokens)
        await held.arrived
        const forgetting = tokens.forget({ id: 'srv-1' })
        await new Promise<void>((resolve) => setTimeout(resolve, 50))
        held.release()
        expect((await renewal).status).toBe(200)
        expect((await forgetting).status).toBe(200)
        expect(stored()).toEqual([])
        provider.issue('REFRESH-again')
        expect((await read(tokens, { refresh: 'REFRESH-again' })).body.minted).toBe(true)
        expect(spent()).toEqual(['REFRESH-1', 'REFRESH-again'])
    })

    test('S6 forget with keepAt keeps that sign-in and its cached token and drops the others', async () => {
        const tokens = make()
        provider.issue('REFRESH-new')
        provider.issue('REFRESH-else')
        await read(tokens)
        await read(tokens, { at: 2000, refresh: 'REFRESH-new' })
        await read(tokens, { id: 'srv-2', refresh: 'REFRESH-else' })
        expect((await tokens.forget({ id: 'srv-1', keepAt: 2000, signIn: true })).status).toBe(200)
        expect(stored().map((entry) => [entry.id, entry.at])).toEqual([['srv-1', 2000], ['srv-2', 1000]])
        expect((await read(tokens, { at: 2000, refresh: 'REFRESH-new' })).body.minted).toBe(false)
        const dropped = await read(tokens)
        expect(dropped.body.code).toBe('mcp-oauth-dead')
        expect(provider.hits).toHaveLength(4)
    })

    test('S7 a dead stored token falls back to the saved one once; when both are dead nothing is sent again', async () => {
        const saved = createHash('sha256').update('REFRESH-1').digest('hex')
        await writeFile(join(dir, FILE), JSON.stringify({ v: 1, entries: [{ ...item({ refresh: 'REFRESH-stale' }), t: clock, known: [saved] }] }))
        const tokens = make()
        expect((await read(tokens)).body).toMatchObject({ minted: true, refresh: 'REFRESH-2' })
        expect(spent()).toEqual(['REFRESH-stale', 'REFRESH-1'])

        clock += 4_000_000
        provider.override = () => ({ status: 400, headers: { 'content-type': 'application/json' }, body: '{"error":"invalid_grant"}' })
        const dead = await read(tokens, { refresh: 'REFRESH-saved' })
        expect(dead).toMatchObject({ status: 409, body: { code: 'mcp-oauth-dead' } })
        // A token this sign-in has not listed is tried before the stored one.
        expect(spent().slice(2)).toEqual(['REFRESH-saved', 'REFRESH-2'])
        expect(stored()[0]).toMatchObject({ refresh: '' })
        expect(typeof stored()[0].dead).toBe('string')
        expect(fileText()).not.toContain('REFRESH-saved')
        const sent = provider.hits.length
        expect((await read(make(), { refresh: 'REFRESH-saved' })).body.code).toBe('mcp-oauth-dead')
        expect(provider.hits).toHaveLength(sent)

        provider.override = undefined
        provider.issue('REFRESH-signed-in-again')
        expect((await read(make(), { at: 2000, refresh: 'REFRESH-signed-in-again' })).status).toBe(200)
    })

    test('S7 a different saved token is sent for a dead entry, and success clears the mark', async () => {
        const tokens = make()
        expect((await read(tokens, { refresh: 'REFRESH-gone' })).body.code).toBe('mcp-oauth-dead')
        provider.issue('REFRESH-other')
        expect((await read(tokens, { refresh: 'REFRESH-other' })).status).toBe(200)
        expect(stored()[0]).not.toHaveProperty('dead')
    })

    test.each([
        ['500', { status: 500, body: '{}' }, 'mcp-oauth-unavailable', 502],
        ['429', { status: 429, body: '{}' }, 'mcp-oauth-unavailable', 502],
        ['200 with HTML', { status: 200, headers: { 'content-type': 'text/html' }, body: '<p>no</p>' }, 'mcp-oauth-unavailable', 502],
        ['400 other', { status: 400, headers: { 'content-type': 'application/json' }, body: '{"error":"server_error"}' }, 'mcp-oauth-unavailable', 502],
        ['broken compressed data', { status: 200, headers: { 'content-type': 'application/json', 'content-encoding': 'gzip' }, body: '{"access_token":"a"}' }, 'mcp-oauth-unavailable', 502],
        ['an unknown encoding', { status: 200, headers: { 'content-type': 'application/json', 'content-encoding': 'compress' }, body: '{"access_token":"a"}' }, 'mcp-oauth-unavailable', 502],
        ['an answer over 64 KiB', { status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ access_token: 'a', pad: 'x'.repeat(70_000) }) }, 'mcp-oauth-unavailable', 502],
        ['invalid_client', { status: 401, headers: { 'content-type': 'application/json' }, body: '{"error":"invalid_client"}' }, 'mcp-oauth-refused', 409],
    ])('S8 %s changes nothing', async (_name, answer, code, status) => {
        const tokens = make()
        await read(tokens)
        clock += 4_000_000
        const before = realFs.readFileSync(join(dir, FILE))
        provider.override = () => answer
        const result = await read(tokens)
        expect(result).toMatchObject({ status, body: { code } })
        expect(realFs.readFileSync(join(dir, FILE))).toEqual(before)
        // Only `invalid_grant` moves on to the saved token.
        expect(provider.hits).toHaveLength(2)
        expect(lines.join('\n')).not.toMatch(/REFRESH-|ACCESS-|127\.0\.0\.1|srv-1/)
    })

    test('S8 a hanging provider and a refused connection change nothing', async () => {
        const tokens = make({ timeoutMs: 150 })
        await read(tokens)
        clock += 4_000_000
        const before = fileText()
        const held = provider.hold()
        expect((await read(tokens)).body.code).toBe('mcp-oauth-unavailable')
        held.release()

        const closed = createServer()
        await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve))
        const port = (closed.address() as AddressInfo).port
        await new Promise<void>((resolve) => closed.close(() => resolve()))
        const refused = await read(tokens, { tokenUrl: `http://127.0.0.1:${port}/token`, id: 'srv-2' })
        expect(refused.body.code).toBe('mcp-oauth-unavailable')
        expect(fileText()).toBe(before)
        expect(lines.join('\n')).toContain('ECONNREFUSED')
        expect(lines.join('\n')).not.toContain(String(port))
    })

    test('S9 without a new refresh token the used one stays, and no expiry means reuse until stale', async () => {
        provider.rotate = false
        provider.expiresIn = undefined
        const tokens = make()
        expect((await read(tokens)).body).toMatchObject({ token: 'ACCESS-2', expiresInMs: null, lifetimeMs: 0, refresh: 'REFRESH-1' })
        expect(stored()[0].refresh).toBe('REFRESH-1')
        clock += 30 * 24 * 3_600_000
        expect((await read(tokens)).body.minted).toBe(false)
        expect((await read(tokens, { stale: 'ACCESS-other' })).body.minted).toBe(false)
        expect(provider.hits).toHaveLength(1)
        expect((await read(tokens, { stale: 'ACCESS-2' })).body).toMatchObject({ token: 'ACCESS-3', minted: true })
        expect(provider.hits).toHaveLength(2)
    })

    test('S11 a failed write still answers, and a later call writes the kept token', async () => {
        let failRename = true
        const tokens = make({
            fs: {
                ...realFs,
                renameSync: (from: string, to: string) => {
                    if (failRename) {
                        failRename = false
                        throw Object.assign(new Error('synthetic'), { code: 'ENOSPC' })
                    }
                    realFs.renameSync(from, to)
                },
            },
        })
        expect((await read(tokens)).body).toMatchObject({ token: 'ACCESS-2', refresh: 'REFRESH-2' })
        expect(await readdir(dir)).toEqual([])
        expect(lines.join('\n')).toContain('ENOSPC')
        clock += 4_000_000
        expect((await read(tokens)).body.refresh).toBe('REFRESH-3')
        expect(spent()).toEqual(['REFRESH-1', 'REFRESH-2'])
        expect(stored()[0].refresh).toBe('REFRESH-3')
    })

    test('S11 the next call writes a token whose write failed, even when it answers from the cache', async () => {
        let failRename = true
        const tokens = make({
            fs: {
                ...realFs,
                renameSync: (from: string, to: string) => {
                    if (failRename) {
                        failRename = false
                        throw Object.assign(new Error('synthetic'), { code: 'ENOSPC' })
                    }
                    realFs.renameSync(from, to)
                },
            },
        })
        await read(tokens)
        expect((await read(tokens)).body.minted).toBe(false)
        expect(stored()[0].refresh).toBe('REFRESH-2')
    })

    test.each([
        ['bad JSON', '{"v":1,"entries":['],
        ['another version', '{"v":2,"entries":[]}'],
        ['a wrong shape', '{"v":1,"entries":[{"id":"srv-1"}]}'],
        ['a list of tokens that is none', '{"v":1,"entries":[{"id":"a","url":"u","clientId":"c","tokenUrl":"t","at":1,"refresh":"r","t":1,"known":"x"}]}'],
        ['a listed token that is not text', '{"v":1,"entries":[{"id":"a","url":"u","clientId":"c","tokenUrl":"t","at":1,"refresh":"r","t":1,"known":[1]}]}'],
    ])('S10 a file with %s is kept, and a new sign-in replaces it', async (_name, content) => {
        await writeFile(join(dir, FILE), content)
        const tokens = make()
        expect(await read(tokens)).toMatchObject({ status: 409, body: { code: 'mcp-oauth-unreadable' } })
        expect(tokens.sync({ entries: [item()], sweep: true })).toMatchObject({ status: 409, body: { code: 'mcp-oauth-unreadable' } })
        expect(await tokens.forget({ id: 'srv-1' })).toMatchObject({ status: 409, body: { code: 'mcp-oauth-unreadable' } })
        expect(fileText()).toBe(content)
        expect(provider.hits).toHaveLength(0)

        expect((await tokens.forget({ id: 'srv-1', keepAt: 1000, signIn: true })).status).toBe(200)
        expect(await readFile(join(dir, `${FILE}.unreadable`), 'utf-8')).toBe(content)
        expect(stored()).toEqual([])
        expect((await read(tokens)).status).toBe(200)
    })

    test('S10 a read error is not unreadable: the next call reads again', async () => {
        await writeFile(join(dir, FILE), JSON.stringify({ v: 1, entries: [] }))
        let failures = 2
        const tokens = make({
            fs: {
                ...realFs,
                readFileSync: (path: string, encoding: BufferEncoding) => {
                    if (failures > 0) {
                        failures -= 1
                        throw Object.assign(new Error('synthetic'), { code: 'EACCES' })
                    }
                    return realFs.readFileSync(path, encoding)
                },
            },
        })
        // The first failure is the one `load` met.
        expect(await read(tokens)).toMatchObject({ status: 500, body: { code: 'mcp-oauth-io' } })
        expect(provider.hits).toHaveLength(0)
        expect((await read(tokens)).status).toBe(200)
    })

    test('a forget that cannot be written answers an error and is written by the next call', async () => {
        let failRename = false
        const tokens = make({
            fs: {
                ...realFs,
                renameSync: (from: string, to: string) => {
                    if (failRename) {
                        throw Object.assign(new Error('synthetic'), { code: 'EIO' })
                    }
                    realFs.renameSync(from, to)
                },
            },
        })
        await read(tokens)
        failRename = true
        expect((await tokens.forget({ id: 'srv-1' })).body.code).toBe('mcp-oauth-io')
        failRename = false
        expect((await tokens.forget({ id: 'srv-1' })).status).toBe(200)
        expect(stored()).toEqual([])
    })

    test('a request with a wrong type or an over-long string is refused before anything is sent', async () => {
        const tokens = make()
        const bad: unknown[] = [
            null, [], {},
            signIn({ refresh: '' }), signIn({ id: '' }), signIn({ at: '1000' }), signIn({ secret: undefined }), signIn({ stale: 1 }),
            signIn({ url: 'u'.repeat(2049) }), signIn({ clientId: 'c'.repeat(1025) }), signIn({ refresh: 'r'.repeat(8193) }), signIn({ id: 'i'.repeat(8193) }),
        ]
        for (const body of bad) {
            expect(await tokens.token(body, { withRefresh: true })).toMatchObject({ status: 400, body: { code: 'mcp-oauth-bad-request' } })
        }
        expect(tokens.sync({ entries: Array.from({ length: 65 }, () => item()), sweep: false }).status).toBe(400)
        expect(tokens.sync({ entries: [item()] }).status).toBe(400)
        for (const body of [{}, { id: '' }, { id: 'a', keepAt: '1' }, { id: 'a', signIn: false }]) {
            expect((await tokens.forget(body)).status).toBe(400)
        }
        expect(provider.hits).toHaveLength(0)
    })

    test('S17 the form holds exactly the fields of the page\'s refreshForm', async () => {
        const tokens = make()
        provider.issue('REFRESH-secret')
        await read(tokens)
        await read(tokens, { at: 2000, refresh: 'REFRESH-secret', secret: 'SECRET-synthetic' })
        const base = { clientId: 'client-1', resource: 'http://mcp.test/mcp' }
        expect(provider.hits[0].form).toEqual(refreshForm({ ...base, refreshToken: 'REFRESH-1', clientSecret: '', authMethod: 'none' }).form)
        expect(provider.hits[1].form).toEqual(refreshForm({ ...base, refreshToken: 'REFRESH-secret', clientSecret: 'SECRET-synthetic', authMethod: 'client_secret_post' }).form)
        expect(provider.hits[0].headers).toMatchObject({ accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded', 'accept-encoding': 'identity', 'user-agent': 'node' })
        expect(provider.hits[0].headers.authorization).toBeUndefined()
    })
})

describe('parseTokenAnswer', () => {
    test('S13 agrees with parseTokenResponse', () => {
        const json = 'application/json; charset=utf-8'
        const table: Array<[number, string | null, string]> = [
            [200, json, '{"access_token":"a","token_type":"Bearer","refresh_token":"r","expires_in":3600}'],
            [201, 'application/vnd.api+json', '{"access_token":"a"}'],
            [200, json, '{"access_token":"a","token_type":"BEARER","refresh_token":"","expires_in":0}'],
            [200, json, '{"access_token":"a","refresh_token":7,"expires_in":"3600"}'],
            [200, json, '{"access_token":"a","token_type":"mac"}'],
            [200, json, '{"access_token":""}'],
            [200, json, '{}'],
            [200, json, '[]'],
            [200, json, 'not json'],
            [200, 'text/html', '{"access_token":"a"}'],
            [200, null, '{"access_token":"a"}'],
            [400, json, '{"error":"invalid_grant"}'],
            [401, json, '{"error":"invalid_grant"}'],
            [400, json, '{"error":"invalid_client"}'],
            [401, json, '{"error":"invalid_client"}'],
            [400, json, '{"error":"server_error"}'],
            [403, json, '{"error":"invalid_grant"}'],
            [500, json, '{"error":"invalid_grant"}'],
            [400, 'text/plain', 'invalid_grant'],
            [400, json, 'not json'],
            [302, null, ''],
        ]
        for (const [status, type, text] of table) {
            expect(parseTokenAnswer(status, type, text), `${status} ${type} ${text}`).toEqual(parseTokenResponse(status, type, text))
        }
    })
})

describe('sync', () => {
    test('S14 answers only what the page must change', async () => {
        const tokens = make()
        await read(tokens)
        const ask = (overrides: Record<string, unknown>) => tokens.sync({ entries: [item(overrides)], sweep: false }).body.entries
        expect(ask({})).toEqual([{ id: 'srv-1', refresh: 'REFRESH-2' }])
        expect(ask({ refresh: 'REFRESH-2' })).toEqual([])
        expect(ask({ refresh: '' })).toEqual([{ id: 'srv-1', refresh: 'REFRESH-2' }])
        expect(ask({ at: 2000 })).toEqual([])

        expect((await read(tokens, { at: 2000, refresh: 'REFRESH-gone' })).body.code).toBe('mcp-oauth-dead')
        expect(ask({ at: 2000, refresh: 'REFRESH-gone' })).toEqual([{ id: 'srv-1', dead: true }])
        expect(ask({ at: 2000, refresh: 'REFRESH-different' })).toEqual([])
        expect(ask({ at: 2000, refresh: '' })).toEqual([])
    })

    test('S14 the sweep drops unnamed entries older than a day, with their cached tokens', async () => {
        const tokens = make()
        provider.issue('REFRESH-named')
        provider.issue('REFRESH-young')
        await read(tokens)
        await read(tokens, { id: 'named', refresh: 'REFRESH-named' })
        clock += 25 * 3_600_000
        await read(tokens, { id: 'young', refresh: 'REFRESH-young' })
        const ids = () => stored().map((entry) => entry.id)
        tokens.sync({ entries: [item({ id: 'named' })], sweep: false })
        expect(ids()).toEqual(['srv-1', 'named', 'young'])
        tokens.sync({ entries: [item({ id: 'named' })], sweep: true })
        expect(ids()).toEqual(['named', 'young'])
        const sent = provider.hits.length
        provider.issue('REFRESH-back')
        expect((await read(tokens, { refresh: 'REFRESH-back' })).body.minted).toBe(true)
        expect(provider.hits).toHaveLength(sent + 1)
    })

    test('S14 the sweep tells two sign-ins of one server apart', async () => {
        const tokens = make()
        provider.issue('REFRESH-newer')
        await read(tokens)
        await read(tokens, { at: 2000, refresh: 'REFRESH-newer' })
        clock += 25 * 3_600_000
        tokens.sync({ entries: [item({ at: 2000 })], sweep: true })
        expect(stored().map((entry) => entry.at)).toEqual([2000])
    })
})

describe('known tokens', () => {
    const hash = (token: string) => createHash('sha256').update(token, 'utf8').digest('hex')
    const known = () => stored()[0].known as string[]
    /** The runner: its answer holds no refresh token. */
    const run = (tokens: Tokens, stale?: string) => tokens.token(signIn({ stale }), { withRefresh: false })
    const copy = (tokens: Tokens, refresh: string) => tokens.sync({ entries: [item({ refresh })], sweep: false }).body.entries
    const newest = (refresh: string) => [{ id: 'srv-1', refresh }]

    test('a sent token is listed by the renewal it starts, and a token only the server saw is not', async () => {
        const tokens = make()
        let previous = (await run(tokens)).body.token
        expect(known()).toEqual([hash('REFRESH-1')])
        for (let n = 0; n < 3; n++) {
            previous = (await run(tokens, previous)).body.token
        }
        expect(known()).toEqual([hash('REFRESH-1')])
        expect(copy(make(), 'REFRESH-1')).toEqual(newest('REFRESH-5'))
    })

    test.each([
        ['a copy', async (tokens: Tokens) => {
            await run(tokens)
            expect(copy(tokens, 'REFRESH-1')).toEqual(newest('REFRESH-2'))
        }],
        ['a cached token', async (tokens: Tokens) => {
            await run(tokens)
            expect((await read(tokens)).body).toMatchObject({ minted: false, refresh: 'REFRESH-2' })
        }],
        ['a renewal', async (tokens: Tokens) => {
            expect((await read(tokens)).body).toMatchObject({ minted: true, refresh: 'REFRESH-2' })
        }],
    ])('a token handed to a page by %s is in the file at once and stays the page\'s after later renewals', async (_name, hand) => {
        const tokens = make()
        await hand(tokens)
        expect(known()).toContain(hash('REFRESH-2'))
        await run(tokens, 'ACCESS-2')
        expect(copy(make(), 'REFRESH-2')).toEqual(newest('REFRESH-3'))
    })

    test('a token sent for a copy is listed when it is the stored one', async () => {
        await writeFile(join(dir, FILE), JSON.stringify({ v: 1, entries: [{ ...item(), t: clock }] }))
        const tokens = make()
        expect(copy(tokens, 'REFRESH-1')).toEqual([])
        expect(known()).toEqual([hash('REFRESH-1')])
    })

    test('the list holds 1024 and drops the oldest first', async () => {
        const older = Array.from({ length: 1022 }, (_value, n) => hash(`OLD-${n}`))
        await writeFile(join(dir, FILE), JSON.stringify({ v: 1, entries: [{ ...item(), t: clock, known: older }] }))
        const tokens = make()
        const first = (await read(tokens)).body
        expect(known()).toEqual([...older, hash('REFRESH-1'), hash('REFRESH-2')])
        await read(tokens, { stale: first.token, refresh: first.refresh })
        expect(known()).toEqual([...older.slice(1), hash('REFRESH-1'), hash('REFRESH-2'), hash('REFRESH-3')])
    })

    test('a backup 300 page renewals old takes the newest token and never sends its own, to a provider that ends the sign-in on reuse', async () => {
        const used = new Set<string>()
        let ended = false
        provider.override = (hit) => {
            ended ||= used.has(hit.form.refresh_token)
            used.add(hit.form.refresh_token)
            return ended ? { status: 400, headers: { 'content-type': 'application/json' }, body: '{"error":"invalid_grant"}' } : undefined
        }
        const tokens = make()
        let page = (await read(tokens)).body
        const backup = page.refresh!
        for (let n = 0; n < 300; n++) {
            page = (await read(tokens, { stale: page.token, refresh: page.refresh })).body
        }
        const newestToken = page.refresh!
        expect(provider.hits).toHaveLength(301)

        expect(copy(tokens, backup)).toEqual(newest(newestToken))
        clock += 4_000_000
        const restored = (await read(tokens, { refresh: backup })).body
        expect(restored.minted).toBe(true)
        expect(spent().slice(301)).toEqual([newestToken])
        expect(ended).toBe(false)
        expect((await read(tokens, { stale: restored.token, refresh: restored.refresh })).body.minted).toBe(true)
        expect(new Set(spent()).size).toBe(spent().length)
    }, 30_000)

    test('nothing is written when nothing changed', async () => {
        let writes = 0
        const tokens = make({
            fs: {
                ...realFs,
                renameSync: (from: string, to: string) => {
                    writes += 1
                    realFs.renameSync(from, to)
                },
            },
        })
        await read(tokens)
        writes = 0
        await read(tokens)
        await run(tokens)
        copy(tokens, 'REFRESH-1')
        copy(tokens, 'REFRESH-2')
        copy(tokens, '')
        copy(tokens, 'REFRESH-elsewhere')
        tokens.sync({ entries: [item()], sweep: true })
        expect(writes).toBe(0)
    })

    test('a foreign token the provider refuses gives way to the stored one, and the next copy corrects the page', async () => {
        const tokens = make()
        await read(tokens)
        expect(copy(tokens, 'REFRESH-elsewhere')).toEqual([])
        expect((await read(tokens, { refresh: 'REFRESH-elsewhere' })).body).toMatchObject({ minted: true, refresh: 'REFRESH-3' })
        expect(spent()).toEqual(['REFRESH-1', 'REFRESH-elsewhere', 'REFRESH-2'])
        expect(copy(tokens, 'REFRESH-elsewhere')).toEqual(newest('REFRESH-3'))
    })

    test('a refused foreign token is listed even when the stored one cannot be tried out', async () => {
        const tokens = make()
        await read(tokens)
        const refused = { status: 400, headers: { 'content-type': 'application/json' }, body: '{"error":"invalid_grant"}' }
        provider.override = (hit) => hit.form.refresh_token === 'REFRESH-elsewhere' ? refused : { status: 500, body: '{}' }
        expect((await read(tokens, { refresh: 'REFRESH-elsewhere' })).body.code).toBe('mcp-oauth-unavailable')
        expect(copy(make(), 'REFRESH-elsewhere')).toEqual(newest('REFRESH-2'))
    })

    test.each([
        ['is down', { status: 500, body: '{}' }],
        ['refuses the client', { status: 401, headers: { 'content-type': 'application/json' }, body: '{"error":"invalid_client"}' }],
    ])('with a foreign token and a provider that %s nothing changes', async (_name, answer) => {
        const tokens = make()
        await read(tokens)
        const before = fileText()
        provider.override = () => answer
        expect((await read(tokens, { refresh: 'REFRESH-elsewhere' })).status).not.toBe(200)
        expect(spent()).toEqual(['REFRESH-1', 'REFRESH-elsewhere'])
        expect(fileText()).toBe(before)
        expect(copy(tokens, 'REFRESH-elsewhere')).toEqual([])
    })

    test('a sign-in that ended drops its cached access token', async () => {
        const tokens = make()
        await read(tokens)
        provider.override = () => ({ status: 400, headers: { 'content-type': 'application/json' }, body: '{"error":"invalid_grant"}' })
        expect((await read(tokens, { stale: 'ACCESS-2' })).body.code).toBe('mcp-oauth-dead')
        provider.override = undefined
        provider.issue('REFRESH-other')
        expect((await read(tokens, { refresh: 'REFRESH-other' })).body).toMatchObject({ token: 'ACCESS-3', minted: true })
    })
})

describe('encoded answers', () => {
    const encoders: Array<[string, (data: string) => Buffer]> = [['gzip', gzipSync], ['deflate', deflateSync], ['br', brotliCompressSync]]
    const answer = (encoding: string, body: Buffer) => () => ({ status: 200, headers: { 'content-type': 'application/json', 'content-encoding': encoding }, body })

    test.each(encoders)('a %s answer is decoded', async (encoding, encode) => {
        provider.override = answer(encoding, encode('{"access_token":"a","refresh_token":"REFRESH-decoded"}'))
        const tokens = make()
        expect((await read(tokens)).body).toMatchObject({ token: 'a', refresh: 'REFRESH-decoded' })
    })

    test.each(encoders)('a small %s answer that expands over 64 KiB is refused', async (encoding, encode) => {
        const body = encode(JSON.stringify({ access_token: 'a', pad: 'x'.repeat(70_000) }))
        expect(body.length).toBeLessThan(1000)
        provider.override = answer(encoding, body)
        const tokens = make()
        expect((await read(tokens)).body.code).toBe('mcp-oauth-unavailable')
        expect(realFs.existsSync(join(dir, FILE))).toBe(false)
    })
})

describe('routes', () => {
    let fx: NodeServerFixture
    let runner: TestKeyPair

    beforeAll(async () => {
        fx = await startNodeServer({
            env: { ...FAST_RUNNER_POLL, RISU_NET_GUARD_NAMES: JSON.stringify({ 'private.test': [['10.0.0.7']] }) },
            nodeArgs: ['--require', GUARD],
        })
        runner = await createKeyPair()
        await loginAndPair(fx.baseUrl, fx.saveDir, runner)
    }, 60_000)

    afterAll(async () => {
        await fx?.stop()
    }, 30_000)

    type Who = 'page' | 'runner' | 'nobody'

    async function post(route: 'token' | 'sync' | 'forget', body: unknown, who: Who = 'page', signal?: AbortSignal): Promise<Answer & { cache: string | null }> {
        const headers: Record<string, string> = { 'content-type': 'application/json' }
        if (who !== 'nobody') {
            headers['risu-auth'] = who === 'runner' ? await runner.token() : await fx.authHeader()
        }
        const response = await fetch(`${fx.baseUrl}/api/mcp-oauth/${route}`, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body), signal })
        return { status: response.status, body: await response.json() as Answer['body'], cache: response.headers.get('cache-control') }
    }

    const diskText = () => {
        try {
            return realFs.readFileSync(join(fx.saveDir, FILE), 'utf-8')
        } catch {
            return ''
        }
    }

    test('S3 a renewal finishes after its caller left, and survives a hard stop', async () => {
        const id = 'S3'
        const held = provider.hold()
        const leaving = new AbortController()
        const gone = post('token', signIn({ id }), 'page', leaving.signal).then(() => 'answered', () => 'left')
        await held.arrived
        leaving.abort()
        expect(await gone).toBe('left')
        await new Promise<void>((resolve) => setTimeout(resolve, 200))
        held.release()
        const deadline = Date.now() + 10_000
        while (!diskText().includes('REFRESH-2') && Date.now() < deadline) {
            await new Promise<void>((resolve) => setTimeout(resolve, 20))
        }
        expect(diskText()).toContain('REFRESH-2')
        await fx.halt('hard')
        await fx.restart()
        const answer = await post('token', signIn({ id }))
        expect(answer).toMatchObject({ status: 200, body: { token: 'ACCESS-3', minted: true, refresh: 'REFRESH-3' } })
        expect(spent()).toEqual(['REFRESH-1', 'REFRESH-2'])
    }, 60_000)

    test('40 renewals by the runner leave the token a page saved able to take the newest one', async () => {
        const id = 'known-runner'
        let previous: string | undefined
        for (let n = 0; n < 40; n++) {
            const answer = await post('token', signIn({ id, stale: previous }), 'runner')
            expect(answer.status).toBe(200)
            previous = answer.body.token
        }
        expect(provider.hits).toHaveLength(40)
        expect(new Set(spent()).size).toBe(40)
        expect((await post('sync', { entries: [item({ id })], sweep: false })).body.entries).toEqual([{ id, refresh: 'REFRESH-41' }])
        const entry = (JSON.parse(diskText()) as { entries: Array<{ id: string, known: string[] }> }).entries.find((other) => other.id === id)!
        // What the runner sent and what the copy handed out; nothing only the server saw.
        expect(entry.known).toEqual(['REFRESH-1', 'REFRESH-41'].map((token) => createHash('sha256').update(token).digest('hex')))
    }, 60_000)

    test('a token handed out before a restart is still the page\'s after it, and a foreign one is still left alone', async () => {
        const id = 'known-restart'
        const first = await post('token', signIn({ id }), 'runner')
        const copy = async (refresh: string) => (await post('sync', { entries: [item({ id, refresh })], sweep: false })).body.entries
        expect(await copy('REFRESH-1')).toEqual([{ id, refresh: 'REFRESH-2' }])
        await fx.halt('hard')
        await fx.restart()
        expect((await post('token', signIn({ id, stale: first.body.token }), 'runner')).status).toBe(200)
        expect(await copy('REFRESH-2')).toEqual([{ id, refresh: 'REFRESH-3' }])
        expect(await copy('REFRESH-elsewhere')).toEqual([])
    }, 60_000)

    test('S12 a cross-origin redirect, a private name and an over-large answer are refused', async () => {
        const target = await startFakeProvider()
        try {
            provider.override = () => ({ status: 307, headers: { location: target.tokenUrl }, body: '' })
            expect(await post('token', signIn({ id: 'S12-redirect' }))).toMatchObject({ status: 502, body: { code: 'mcp-oauth-unavailable' } })
            expect(provider.hits).toHaveLength(1)
            expect(target.hits).toHaveLength(0)

            const port = new URL(provider.url).port
            expect(await post('token', signIn({ id: 'S12-private', tokenUrl: `http://private.test:${port}/token` }))).toMatchObject({ status: 502, body: { code: 'mcp-oauth-unavailable' } })
            expect(provider.hits).toHaveLength(1)
            expect(realFs.existsSync(join(fx.saveDir, '..', 'connect-attempts.jsonl'))).toBe(false)

            const json = { 'content-type': 'application/json' }
            provider.override = () => ({ status: 200, headers: json, body: JSON.stringify({ access_token: 'a', pad: 'x'.repeat(70_000) }) })
            expect(await post('token', signIn({ id: 'S12-large' }))).toMatchObject({ status: 502, body: { code: 'mcp-oauth-unavailable' } })
            // The control: the same answer under the limit is accepted.
            provider.override = () => ({ status: 200, headers: json, body: JSON.stringify({ access_token: 'a', pad: 'x'.repeat(1000) }) })
            expect(await post('token', signIn({ id: 'S12-small' }))).toMatchObject({ status: 200, body: { token: 'a' } })
        } finally {
            await target.stop()
        }
    }, 30_000)

    test('S15 no route reads a body before authorisation; the runner gets a token only', async () => {
        const huge = JSON.stringify({ pad: 'x'.repeat(3 * 1024 * 1024) })
        for (const route of ['token', 'sync', 'forget'] as const) {
            for (const body of ['{not json', huge]) {
                expect(await post(route, body, 'nobody')).toMatchObject({ status: 400, body: { error: 'No auth header' } })
            }
            expect(await post(route, '{not json')).toMatchObject({ status: 400, body: { code: 'mcp-oauth-bad-request' }, cache: 'no-store' })
            expect(await post(route, {})).toMatchObject({ status: 400, body: { code: 'mcp-oauth-bad-request' }, cache: 'no-store' })
        }
        expect(await post('forget', { id: 'x'.repeat(5000) })).toMatchObject({ status: 413, body: { code: 'mcp-oauth-bad-request' } })

        const forRunner = await post('token', signIn({ id: 'S15' }), 'runner')
        expect(forRunner).toMatchObject({ status: 200, body: { minted: true }, cache: 'no-store' })
        expect(forRunner.body).not.toHaveProperty('refresh')
        expect((await post('token', signIn({ id: 'S15' }))).body.refresh).toBe('REFRESH-2')
        expect((await post('token', signIn({ id: 'S15' }), 'runner')).body).not.toHaveProperty('refresh')
        for (const route of ['sync', 'forget'] as const) {
            const body = route === 'sync' ? { entries: [item({ id: 'S15' })], sweep: false } : { id: 'S15' }
            expect(await post(route, body, 'runner')).toMatchObject({ status: 403, body: { code: 'schedule-runner-refused' } })
        }
        expect(diskText()).toContain('REFRESH-2')
        expect(await post('sync', { entries: [item({ id: 'S15' })], sweep: false })).toMatchObject({ status: 200, body: { entries: [{ id: 'S15', refresh: 'REFRESH-2' }] }, cache: 'no-store' })
        expect(await post('forget', { id: 'S15' })).toMatchObject({ status: 200, body: { ok: true }, cache: 'no-store' })
        expect(diskText()).not.toContain('REFRESH-2')

        const binding = join(fx.saveDir, '__schedule-runner.json')
        const saved = await readFile(binding)
        await rm(binding)
        await mkdir(binding)
        try {
            provider.issue('REFRESH-unreadable')
            const answer = await post('token', signIn({ id: 'S15-binding', refresh: 'REFRESH-unreadable' }))
            expect(answer.status).toBe(200)
            expect(answer.body).not.toHaveProperty('refresh')
        } finally {
            await rm(binding, { recursive: true })
            await writeFile(binding, saved)
        }
        const caps = await (await fetch(`${fx.baseUrl}/api/caps`, { headers: { 'risu-auth': await fx.authHeader() } })).json() as { mcpTokens?: unknown }
        expect(caps.mcpTokens).toBe(1)
    }, 30_000)

    test('S16 the file is out of reach of the key routes, and no token or provider address is logged', async () => {
        const secretive = { id: 'ID-synthetic-16', secret: 'SECRET-synthetic' }
        expect((await post('token', signIn(secretive))).status).toBe(200)
        expect((await post('token', signIn({ ...secretive, at: 2000, refresh: 'REFRESH-never' }))).body.code).toBe('mcp-oauth-dead')
        const closed = createServer()
        await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve))
        const port = (closed.address() as AddressInfo).port
        await new Promise<void>((resolve) => closed.close(() => resolve()))
        expect((await post('token', signIn({ ...secretive, at: 3000, tokenUrl: `http://127.0.0.1:${port}/token` }))).body.code).toBe('mcp-oauth-unavailable')
        expect((await post('token', `{"refresh":"REFRESH-malformed", SECRET-synthetic`)).status).toBe(400)
        expect((await post('token', `REFRESH-malformed`)).status).toBe(400)

        const headers = { 'risu-auth': await fx.authHeader() }
        expect(realFs.existsSync(join(fx.saveDir, FILE))).toBe(true)
        for (const path of ['/api/list', '/api/list-prefix?prefix=']) {
            const listed = await (await fetch(`${fx.baseUrl}${path}`, { headers })).text()
            expect(listed, path).toContain('"success":true')
            expect(listed, path).not.toContain('mcp-tokens')
        }
        const plain = await fetch(`${fx.baseUrl}/api/read`, { headers: { ...headers, 'file-path': FILE } })
        expect(plain.status).toBe(400)
        const hexed = await fetch(`${fx.baseUrl}/api/read`, { headers: { ...headers, 'file-path': hexOfKey(FILE) } })
        expect(await hexed.text()).toBe('')

        await new Promise<void>((resolve) => setTimeout(resolve, 200))
        const output = fx.output()
        expect(output).toContain('[MCP sign-in] A renewal failed')
        for (const forbidden of ['REFRESH-', 'ACCESS-', 'SECRET-synthetic', 'ID-synthetic-16', 'provider-message-synthetic', `:${port}`, `:${new URL(provider.url).port}`]) {
            expect(output, forbidden).not.toContain(forbidden)
        }
    }, 30_000)
})
