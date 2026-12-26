// @vitest-environment node
/**
 * The `/api/mcp-programs/*` routes of the real `server/node/server.cjs` with the synthetic MCP program of
 * `fixtures/syntheticMcpServer.cjs`, driven with plain requests. They protect: with the setting off nothing starts, and
 * no request without a signed-in page (the schedule runner's key included) is read on any route.
 */
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { startNodeServer, type NodeServerFixture } from 'src/ts/storage/tests/nodeServerFixture'
import { createKeyPair, FAST_RUNNER_POLL, loginAndPair, type TestKeyPair } from 'src/ts/storage/tests/nodeScheduleKeys'

const SERVER_PROGRAM = fileURLToPath(new URL('./fixtures/syntheticMcpServer.cjs', import.meta.url))
const ROUTES = ['approved', 'approve', 'start', 'send', 'follow', 'stop', 'list', 'revoke', 'restore-clear'] as const

interface Reply {
    status: number
    json: { code?: string, program?: string, ok?: boolean, messages?: { n: number, text: string }[], mcpPrograms?: number, approved?: boolean }
}

let fx: NodeServerFixture
let markers: string
const pids: number[] = []

async function post(route: string, body: unknown, auth?: string): Promise<Reply> {
    const response = await fetch(`${fx.baseUrl}/api/mcp-programs/${route}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'risu-auth': auth ?? await fx.authHeader() },
        body: JSON.stringify(body),
    })
    return { status: response.status, json: await response.json() as Reply['json'] }
}

async function caps(auth?: string): Promise<Reply> {
    const response = await fetch(`${fx.baseUrl}/api/caps`, { headers: { 'risu-auth': auth ?? await fx.authHeader() } })
    return { status: response.status, json: await response.json() as Reply['json'] }
}

function hashOf(args: string[], env: [string, string][]): string {
    const entries = [...env].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return createHash('sha256').update(JSON.stringify(['risu-mcp-stdio/1', 'node', args, entries])).digest('hex')
}

function alive(pid: number): boolean {
    try {
        process.kill(pid, 0)
        return true
    } catch {
        return false
    }
}

async function until(what: () => boolean): Promise<void> {
    const deadline = Date.now() + 15_000
    while (!what()) {
        if (Date.now() > deadline) {
            throw new Error('timed out')
        }
        await new Promise((resolve) => setTimeout(resolve, 50))
    }
}

beforeAll(async () => {
    markers = await mkdtemp(join(tmpdir(), 'risu-mcp-live-'))
    fx = await startNodeServer({ env: { ...FAST_RUNNER_POLL, RISU_MCP_PROGRAMS: '1' } })
}, 60_000)

afterAll(async () => {
    for (const pid of pids) {
        if (alive(pid)) {
            process.kill(pid, 'SIGKILL')
        }
    }
    await fx?.stop()
    await rm(markers, { recursive: true, force: true })
})

describe('L2: the setting', () => {
    test('on, the program starts, answers and is stopped with its child; off, nothing starts or is fed', async () => {
        const marker = join(markers, 'l2')
        const env: [string, string][] = [['SYN_MARKER', marker]]
        const args = [SERVER_PROGRAM]
        const owners = ['ws:00000000-0000-4000-8000-000000000001']
        const hash = hashOf(args, env)
        const start = { page: 'page', follower: 'f', owners, command: 'node', args, env }

        expect((await caps()).json.mcpPrograms).toBe(1)
        expect((await post('start', start)).json).toEqual({ ok: false, code: 'approval-needed' })
        expect((await post('approve', { page: 'page', owner: owners[0], hash, choice: 'remember' })).status).toBe(200)
        const begun = await post('start', start)
        expect(begun.status).toBe(200)
        const program = begun.json.program!
        await until(() => existsSync(marker))

        const message = { jsonrpc: '2.0', id: 'call', method: 'tools/call', params: { name: 'pids' } }
        expect((await post('send', { program, follower: 'f', n: 1, message })).status).toBe(200)
        const answered = await post('follow', { program, follower: 'f', after: 0, waitMs: 15_000 })
        const tool = JSON.parse(JSON.parse(answered.json.messages![0].text).result.content[0].text) as { pid: number, childPid: number }
        pids.push(tool.pid, tool.childPid)
        expect((await post('stop', { program, follower: 'f', now: true })).status).toBe(200)
        await until(() => !alive(tool.pid) && !alive(tool.childPid))

        await rm(marker)
        await fx.restart({ env: { ...FAST_RUNNER_POLL, RISU_MCP_PROGRAMS: '' } })
        expect((await caps()).json.mcpPrograms).toBe(0)
        for (const [route, body] of [
            ['approved', { page: 'page', owners, hash }],
            ['approve', { page: 'page', owner: owners[0], hash, choice: 'remember' }],
            ['start', start],
            ['send', { program, follower: 'f', n: 2, message }],
            ['follow', { program, follower: 'f', after: 0, waitMs: 0 }],
        ] as const) {
            expect((await post(route, body)).status, route).toBe(404)
        }
        expect(existsSync(marker)).toBe(false)
        expect((await post('list', {})).status).toBe(200)

        await fx.restart({ env: { ...FAST_RUNNER_POLL, RISU_MCP_PROGRAMS: 'yes-SECRET' } })
        expect(fx.output()).toContain('RISU_MCP_PROGRAMS is not 1')
        expect(fx.output()).not.toContain('yes-SECRET')
        await fx.restart({ env: { ...FAST_RUNNER_POLL, RISU_MCP_PROGRAMS: '1' } })
        expect(fx.output()).toContain('MCP programs] On')
    }, 90_000)

    test('a body that cannot be parsed is answered without its text, and nothing is logged of it', async () => {
        const response = await fetch(`${fx.baseUrl}/api/mcp-programs/start`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'risu-auth': await fx.authHeader() },
            body: '{"args":["SECRET-BODY"',
        })
        expect(response.status).toBe(400)
        expect(await response.json()).toEqual({ ok: false, code: 'bad-request' })
        expect(fx.output()).not.toContain('SECRET-BODY')
    })
})

/** Declares a large body, sends a part and never ends the request; the answer, if one comes first. */
function stalled(route: string, auth: string | undefined, part: string): Promise<{ status: number, body: string }> {
    return new Promise((resolve, reject) => {
        const headers: Record<string, string> = { 'content-type': 'application/json', 'content-length': String(1024 * 1024) }
        if (auth !== undefined) {
            headers['risu-auth'] = auth
        }
        const request = httpRequest(`${fx.baseUrl}/api/mcp-programs/${route}`, { method: 'POST', headers }, (response) => {
            let body = ''
            response.on('data', (chunk) => { body += chunk })
            response.on('end', () => {
                clearTimeout(timer)
                request.destroy()
                resolve({ status: response.statusCode ?? 0, body })
            })
        })
        const timer = setTimeout(() => {
            request.destroy()
            reject(new Error(`${route}: no answer before the body ended`))
        }, 5000)
        request.on('error', () => undefined)
        request.write(part)
    })
}

describe('L3: signed-in pages only', () => {
    let runner: TestKeyPair
    const owners = [['ws:00000000-0000-4000-8000-000000000002'], ['mod:a-module']]

    beforeAll(async () => {
        runner = await createKeyPair()
        await loginAndPair(fx.baseUrl, fx.saveDir, runner)
    }, 60_000)

    test('no header, a bad token and the runner\'s key are refused on all nine routes before the body is read', async () => {
        const stranger = await createKeyPair()
        const callers: [string, () => Promise<string | undefined>, number][] = [
            ['no header', async () => undefined, 400],
            ['a bad token', async () => await stranger.badSignatureToken(), 400],
            ['the runner', async () => await runner.token(), 403],
        ]
        for (const [label, auth, status] of callers) {
            for (const route of ROUTES) {
                for (const list of owners) {
                    const answer = await stalled(route, await auth(), `{"page":"p","owners":${JSON.stringify(list)},"owner":${JSON.stringify(list[0])},`)
                    expect(answer.status, `${label} ${route} ${list[0]}`).toBe(status)
                    if (status === 403) {
                        expect(answer.body).toContain('schedule-runner-refused')
                    }
                }
            }
        }
    }, 60_000)

    test('the runner\'s caps say 0 and a page\'s say 1', async () => {
        expect((await caps(await runner.token())).json.mcpPrograms).toBe(0)
        expect((await caps()).json.mcpPrograms).toBe(1)
    })

    test('a runner binding that cannot be read leaves caps answering with 0', async () => {
        const binding = join(fx.saveDir, '__schedule-runner.json')
        await rm(binding, { force: true })
        await mkdir(binding)
        const answer = await caps()
        expect(answer.status).toBe(200)
        expect(answer.json.mcpPrograms).toBe(0)
        await rm(binding, { recursive: true })
    })
})
