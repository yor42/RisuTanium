// @vitest-environment node
/**
 * Browser push on the real `server/node/server.cjs`. Two test preloads keep every request on this machine: `nodeNetGuard.cjs`
 * answers the synthetic names and refuses any connection that leaves it, and `nodePushFake.cjs` sends the requests for `push.test`
 * to a fake push service after the server's own address check. Questions and records come from the real producers.
 *
 * A1 and A2 use no push route, so that they also run against an earlier server (`RISU_NODE_SERVER_SCRIPT`), which stores the
 * question and sends nothing.
 */
import { createECDH } from 'node:crypto'
import { createRequire } from 'node:module'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:net'
import type { AddressInfo } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
import { buildPauseEntry } from '../../process/utility/schedules/pausedCall'
import { schedRecordKey } from '../../process/utility/schedules/scheduleRecordKey'
import { exceptionReportHeader, toolsMember } from '../../process/utility/schedules/schedTools'
import { hexOfKey, startNodeServer, type NodeServerFixture } from './nodeServerFixture'
import { authedFetch, createKeyPair, FAST_RUNNER_POLL, loginAndPair, loginWithKey, type TestKeyPair } from './nodeScheduleKeys'
import { extractRelease } from './nodeLiveServerFixture'

type Browser = { p256dh: string, authText: string }
type Received = { method: string, path: string, headers: Record<string, string>, body: Buffer }
type FakeService = {
    answer: (n: number, request: Received) => number | { status: number, headers: Record<string, string> } | null
    received: Received[]
    port: number
    stop(): Promise<void>
}
type Fake = {
    createBrowser(): Browser
    decrypt(browser: Browser, body: Buffer): string
    verifyVapid(authorization: string): { claims: { aud: string, exp: number, sub: string }, publicKey: string }
    startFakeService(): Promise<FakeService>
}

const requireCjs = createRequire(import.meta.url)
const { createBrowser, decrypt, verifyVapid, startFakeService } = requireCjs('./nodePushFake.cjs') as Fake
const HERE = dirname(fileURLToPath(import.meta.url))
const GUARD = join(HERE, 'nodeNetGuard.cjs')
const FAKE = join(HERE, 'nodePushFake.cjs')
const NAMES = { 'push.test': [['93.184.216.34']], 'public.test': [['93.184.216.34']], 'lan.test': [['10.0.0.7']], 'loop.test': [['127.0.0.1']] }
const PRIVATE_KEY = Buffer.alloc(32, 7).toString('base64url')
const SERVER_KEY = (() => {
    const ecdh = createECDH('prime256v1')
    ecdh.setPrivateKey(Buffer.from(PRIVATE_KEY, 'base64url'))
    return ecdh.getPublicKey().toString('base64url')
})()
const ASSISTANT = '11111111-2222-4333-8444-555555555555'
const PUSH_HOST = 'https://push.test'
const keyOf = (n: number) => schedRecordKey(`item-${n}`, '2026-12-25T10:00', 1_000_000 + n, 6)

let service: FakeService
const fixtures: NodeServerFixture[] = []
const listeners: Server[] = []

beforeAll(async () => {
    service = await startFakeService()
})

afterAll(async () => {
    await service.stop()
})

afterEach(async () => {
    for (const fixture of fixtures.splice(0)) {
        await fixture.stop()
    }
    for (const listener of listeners.splice(0)) {
        await new Promise<void>((done) => listener.close(() => done()))
    }
    service.answer = () => 201
    service.received.length = 0
}, 60_000)

interface Rig {
    fixture: NodeServerFixture
    runner: TestKeyPair
    viewer: TestKeyPair
    as(pair: TestKeyPair | null, method: string, path: string, body?: unknown): Promise<Response>
    call(method: string, path: string, body?: unknown): Promise<Response>
    pauses(n: number, text?: string): Promise<Response>
    record(n: number, policy?: 'deny' | 'notify' | 'skip'): Promise<Response>
    pushFile(): string
    /** Writes `__push.json` with a device of the viewer for each address. */
    writeDevices(...addresses: string[]): { ids: string[], browsers: Browser[] }
}

function blobOf(text: string) {
    return { kind: 'sched', v: 1, id: 'item', slot: '2026-12-25T10:00', slotAt: 1_000_000, conversationId: 'conversation-7', stamp: 's', text }
}

function pauseBody(n: number, text = 'Tidy the folder\nSECRET-SECOND-LINE') {
    const entry = buildPauseEntry({
        blob: blobOf(text),
        arm: { hash: 'h'.repeat(64), at: 10 },
        itemAt: 20,
        assistant: ASSISTANT,
        call: { name: 'folder_write', url: 'internal:folder', args: { path: 'SECRET-FILE.txt', content: 'SECRET-ARGUMENT' }, pre: 'absent' },
        request: { summary: 'write SECRET-FILE.txt', kind: 'mutating', view: { action: [], instructionTarget: false, replacement: null, offerAlways: false } },
        report: { ran: 0, policy: 'deny', rows: [], overflow: 0, undo: null },
        external: null,
    })
    if (entry === null) {
        throw new Error('the entry builder refused')
    }
    return { key: keyOf(n), restoreGen: 0, hours: 24, pause: entry }
}

async function startRig(env: Record<string, string> = {}): Promise<Rig> {
    const fixture = await startNodeServer({
        nodeArgs: ['--require', GUARD, '--require', FAKE],
        env: { ...FAST_RUNNER_POLL, RISU_NET_GUARD_NAMES: JSON.stringify(NAMES), RISU_PUSH_FAKE_PORT: String(service.port), ...env },
    })
    fixtures.push(fixture)
    const runner = await createKeyPair()
    await loginAndPair(fixture.baseUrl, fixture.saveDir, runner)
    const viewer = await createKeyPair()
    expect((await loginWithKey(fixture.baseUrl, viewer)).status).toBe(200)
    const as: Rig['as'] = async (pair, method, path, body) => {
        if (pair !== null) {
            return authedFetch(fixture.baseUrl, pair, method, path, body)
        }
        return fetch(`${fixture.baseUrl}${path}`, { method, headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
    }
    const rig: Rig = {
        fixture, runner, viewer, as,
        call: (method, path, body) => as(viewer, method, path, body),
        pauses: (n, text) => as(runner, 'POST', '/api/schedule/pauses', pauseBody(n, text)),
        record: (n, policy = 'notify') => {
            const member = toolsMember({
                ran: 1, policy, overflow: 0, undo: null,
                rows: [
                    { tool: 'delete_everything', cap: 'folder-delete', outcome: 'denied', reason: 'class', n: 1 },
                    { tool: 'folder_move', cap: 'folder-write', outcome: 'denied', reason: 'change-limit', n: 1 },
                ],
            })
            const header = exceptionReportHeader(blobOf('Tidy the folder\nSECRET-SECOND-LINE'), keyOf(n), 0, Date.now(), member)
            return as(runner, 'POST', '/api/schedule/outbox', { header, body64: '' })
        },
        pushFile: () => join(fixture.saveDir, '__push.json'),
        writeDevices(...addresses) {
            const browsers = addresses.map(() => createBrowser())
            const ids = addresses.map((_address, index) => String(index + 1).repeat(32))
            const devices = addresses.map((endpoint, index) => ({
                id: ids[index], name: `DEVICE-NAME-MARKER ${index}`, keyHash: viewer.keyHash, endpoint,
                p256dh: browsers[index].p256dh, auth: browsers[index].authText, addedAt: 1, texts: { waiting: 'A run waits', blocked: 'A step was blocked' },
            }))
            writeFileSync(join(fixture.saveDir, '__push.json'), JSON.stringify({ v: 1, privateKey: PRIVATE_KEY, devices }))
            return { ids, browsers }
        },
    }
    expect((await rig.call('PUT', '/api/schedule/state', { kind: 'change', ifRev: 0, writeId: 'a'.repeat(32), doc: {} })).status).toBe(200)
    return rig
}

/** Waits until the fake service holds `count` requests, or `ms` passed. */
async function receivedCount(count: number, ms = 5000): Promise<number> {
    const until = Date.now() + ms
    while (service.received.length < count && Date.now() < until) {
        await new Promise((done) => setTimeout(done, 25))
    }
    return service.received.length
}

/** Time for a push that must not be sent to show up. */
const quiet = () => new Promise((done) => setTimeout(done, 500))

const attempts = (rig: Rig): string => {
    const file = join(rig.fixture.saveDir, '..', 'connect-attempts.jsonl')
    return existsSync(file) ? readFileSync(file, 'utf8') : ''
}

async function loopbackListener(): Promise<{ port: number, connections: () => number }> {
    let connections = 0
    const listener = createServer((socket) => {
        connections += 1
        socket.destroy()
    })
    listeners.push(listener)
    await new Promise<void>((done) => listener.listen(0, '127.0.0.1', done))
    return { port: (listener.address() as AddressInfo).port, connections: () => connections }
}

describe('a push for a stored question or record', { timeout: 90_000 }, () => {
    test('A1. a runner stores a question: one encrypted push with every header, and none for a repeat', async () => {
        const rig = await startRig()
        const { browsers } = rig.writeDevices(`${PUSH_HOST}/send/1`)

        const stored = await rig.pauses(1)
        expect([stored.status, await stored.json()]).toMatchObject([200, { stored: true }])
        expect(await receivedCount(1)).toBe(1)
        const [push] = service.received
        expect(push.method).toBe('POST')
        expect(push.path).toBe('/send/1')
        expect(push.headers['content-encoding']).toBe('aes128gcm')
        expect(push.headers['content-type']).toBe('application/octet-stream')
        expect(push.headers['content-length']).toBe(String(push.body.length))
        expect(push.headers.urgency).toBe('high')
        expect(push.headers.ttl).toMatch(/^\d+$/)
        expect(Number(push.headers.ttl)).toBeGreaterThan(24 * 3600 - 60)
        expect(Number(push.headers.ttl)).toBeLessThanOrEqual(24 * 3600)
        const token = verifyVapid(push.headers.authorization)
        expect(token.publicKey).toBe(SERVER_KEY)
        expect(token.claims.aud).toBe(PUSH_HOST)

        const text = decrypt(browsers[0], push.body)
        expect(JSON.parse(text)).toEqual({ v: 1, title: 'A run waits', body: 'Tidy the folder', tag: `risu-pause-${keyOf(1)}`, open: `pause:${keyOf(1)}` })
        expect(text).not.toContain('SECRET')

        expect(await (await rig.pauses(1)).json()).toMatchObject({ exists: true })
        await quiet()
        expect(service.received).toHaveLength(1)
    })

    test('A2. a blocked step of a notify schedule: one push with the name and no reason, none for deny or a repeat', async () => {
        const rig = await startRig()
        const { browsers } = rig.writeDevices(`${PUSH_HOST}/send/1`)

        const stored = await rig.record(1)
        expect([stored.status, await stored.json()]).toMatchObject([200, { stored: true }])
        expect(await receivedCount(1)).toBe(1)
        const [push] = service.received
        expect(push.headers.urgency).toBe('normal')
        expect(Number(push.headers.ttl)).toBeGreaterThan(24 * 3600 - 60)
        const text = decrypt(browsers[0], push.body)
        expect(JSON.parse(text)).toEqual({ v: 1, title: 'A step was blocked', body: 'Tidy the folder', tag: `risu-tools-${keyOf(1)}`, open: 'blocked:conversation-7' })
        for (const word of ['class', 'change-limit', 'delete_everything', 'folder_move', 'SECRET']) {
            expect(text).not.toContain(word)
        }

        expect((await rig.record(2, 'deny')).status).toBe(200)
        await quiet()
        expect(service.received).toHaveLength(1)
    })

    test('A7. a push service that never answers does not delay or change the runner\'s answer', async () => {
        const rig = await startRig()
        rig.writeDevices(`${PUSH_HOST}/send/1`)
        service.answer = () => null

        const started = Date.now()
        const reply = await rig.pauses(1)
        expect([reply.status, await reply.json()]).toEqual([200, { stored: true, flushed: expect.any(Boolean) }])
        expect(Date.now() - started).toBeLessThan(5000)
        expect(await receivedCount(1)).toBe(1)
    })
})

describe('the destination of a push (A9)', { timeout: 120_000 }, () => {
    const bad = [
        'http://push.test/send', 'https://me:pw@push.test/send', 'https://127.0.0.1/send', 'https://2130706433/send',
        'https://[::1]/send', 'https://[::ffff:10.0.0.1]/send', 'https://192.168.1.1/send',
    ]

    test.each([['without', {}], ['with', { RISU_PROXY_ALLOW_PRIVATE: '1' }]] as const)('%s RISU_PROXY_ALLOW_PRIVATE', async (_name, env) => {
        const rig = await startRig(env)
        expect((await rig.call('POST', '/api/push/key')).status).toBe(200)
        const before = readFileSync(rig.pushFile(), 'utf8')
        const browser = createBrowser()
        const { publicKey } = await (await rig.call('POST', '/api/push/key')).json() as { publicKey: string }
        for (const endpoint of bad) {
            const reply = await rig.call('POST', '/api/push/devices', { key: publicKey, endpoint, p256dh: browser.p256dh, auth: browser.authText, name: 'x', texts: { waiting: 'w', blocked: 'b' } })
            expect([endpoint, reply.status]).toEqual([endpoint, 400])
        }
        expect(readFileSync(rig.pushFile(), 'utf8')).toBe(before)

        // A stored device, as a hand-written or newer file may hold one.
        const local = await loopbackListener()
        const addresses = [
            `https://127.0.0.1:${local.port}/send`, `https://loop.test:${local.port}/send`, 'https://lan.test/send', 'http://public.test/send',
        ]
        const { ids } = rig.writeDevices(...addresses)
        for (const [index, id] of ids.entries()) {
            const reply = await rig.call('POST', `/api/push/devices/${id}/test`, { text: 't' })
            expect([addresses[index], await reply.json()]).toEqual([addresses[index], { result: 'blocked' }])
        }
        expect(local.connections()).toBe(0)
        expect(attempts(rig)).toBe('')
        expect(service.received).toEqual([])
    })

    test('a redirect of the push service is not followed', async () => {
        const rig = await startRig()
        const { ids } = rig.writeDevices(`${PUSH_HOST}/send/1`)
        service.answer = (n) => (n === 1 ? { status: 307, headers: { location: `${PUSH_HOST}/second` } } : 201)
        const reply = await rig.call('POST', `/api/push/devices/${ids[0]}/test`, { text: 't' })
        expect(await reply.json()).toEqual({ result: 'refused' })
        await quiet()
        expect(service.received.map((entry) => entry.path)).toEqual(['/send/1'])
    })
})

describe('the push routes are for signed-in pages only (A10)', { timeout: 90_000 }, () => {
    const id = '1'.repeat(32)
    const routes: Array<[string, string]> = [
        ['GET', '/api/push'], ['POST', '/api/push/key'], ['POST', '/api/push/devices'], ['POST', `/api/push/devices/${id}`],
        ['POST', `/api/push/devices/${id}/name`], ['POST', `/api/push/devices/${id}/test`], ['DELETE', `/api/push/devices/${id}`],
    ]

    test('no key, an unknown key and the runner\'s key are refused and nothing changes', async () => {
        const rig = await startRig()
        rig.writeDevices(`${PUSH_HOST}/send/1`)
        const before = readFileSync(rig.pushFile(), 'utf8')
        const stranger = await createKeyPair()
        for (const [method, path] of routes) {
            const body = method === 'POST' ? { name: 'x', text: 't' } : undefined
            const statuses = []
            for (const pair of [null, stranger, rig.runner]) {
                statuses.push((await rig.as(pair, method, path, body)).status)
            }
            expect([method, path, ...statuses]).toEqual([method, path, 400, 400, 403])
        }
        await quiet()
        expect(service.received).toEqual([])
        expect(readFileSync(rig.pushFile(), 'utf8')).toBe(before)
    })
})

describe('the routes end to end (A11, A13)', { timeout: 90_000 }, () => {
    test('GET creates nothing; a full round leaks no secret into an answer, a log or another route', async () => {
        const rig = await startRig()
        expect(await (await rig.call('GET', '/api/push')).json()).toEqual({ state: 'ok', devices: [] })
        expect(existsSync(rig.pushFile())).toBe(false)

        const answers: string[] = []
        const send = async (method: string, path: string, body?: unknown) => {
            const reply = await rig.call(method, path, body)
            const text = await reply.text()
            answers.push(text)
            return { status: reply.status, body: JSON.parse(text) as Record<string, string> }
        }
        const publicKey = (await send('POST', '/api/push/key')).body.publicKey
        const stored = JSON.parse(readFileSync(rig.pushFile(), 'utf8')) as { privateKey: string }
        const browser = createBrowser()
        const endpoint = `${PUSH_HOST}/send/ADDRESS-PATH-MARKER`
        const texts = { waiting: 'A run waits', blocked: 'A step was blocked' }
        const subscription = { key: publicKey, endpoint, p256dh: browser.p256dh, auth: browser.authText, texts }
        const added = await send('POST', '/api/push/devices', { ...subscription, name: 'DEVICE-NAME-MARKER' })
        expect(added.status).toBe(200)
        const id = added.body.id
        expect((await send('POST', `/api/push/devices/${id}`, subscription)).status).toBe(200)

        service.answer = () => 500
        await send('POST', `/api/push/devices/${id}/test`, { text: 'TEST-TEXT-MARKER' })
        await rig.pauses(1, 'SCHEDULE-NAME-MARKER')
        expect(await receivedCount(2)).toBeGreaterThanOrEqual(2)
        const token = service.received[0].headers.authorization.slice('vapid t='.length).split(',')[0]
        service.answer = () => 410
        expect(await send('POST', `/api/push/devices/${id}/test`, { text: 't' })).toMatchObject({ body: { result: 'gone' } })

        const malformed = await fetch(`${rig.fixture.baseUrl}/api/push/devices`, {
            method: 'POST', headers: { 'content-type': 'application/json', 'risu-auth': await rig.viewer.token() }, body: `{"auth":"${browser.authText}",`,
        })
        const malformedText = await malformed.text()
        expect([malformed.status, JSON.parse(malformedText).code]).toEqual([400, 'push-bad-request'])
        answers.push(malformedText)
        const tooLarge = await send('POST', '/api/push/devices', { pad: 'x'.repeat(17 * 1024) })
        expect(tooLarge.status).toBe(413)

        const log = rig.fixture.output()
        const secrets = [stored.privateKey, 'ADDRESS-PATH-MARKER', browser.authText, browser.p256dh, token]
        for (const secret of secrets) {
            expect(answers.join('\n')).not.toContain(secret)
            expect(log).not.toContain(secret)
        }
        for (const marker of ['DEVICE-NAME-MARKER', 'SCHEDULE-NAME-MARKER', 'TEST-TEXT-MARKER']) {
            expect(log).not.toContain(marker)
        }
        expect(log).toContain('[Push]')

        const read = await fetch(`${rig.fixture.baseUrl}/api/read`, { headers: { 'file-path': hexOfKey('__push.json'), 'risu-auth': await rig.viewer.token() } })
        expect(await read.text()).not.toContain(stored.privateKey)
        const listed = await fetch(`${rig.fixture.baseUrl}/api/list`, { headers: { 'risu-auth': await rig.viewer.token() } })
        expect(await listed.text()).not.toContain('__push')
        expect(await (await fetch(`${rig.fixture.baseUrl}/__push.json`)).text()).not.toContain(stored.privateKey)
    })
})

describe('A15. a published server leaves the push file alone', { timeout: 120_000 }, () => {
    test.each(['0.1.3', '0.1.5', '0.1.6'])('%s starts on it, lists and writes keys, and its bytes stay', async (version) => {
        const release = await extractRelease(version)
        try {
            const fixture = await startNodeServer({ serverScript: release.script })
            fixtures.push(fixture)
            const file = join(fixture.saveDir, '__push.json')
            const content = JSON.stringify({ v: 1, privateKey: PRIVATE_KEY, devices: [] })
            writeFileSync(file, content)
            await fixture.restart()

            const write = await fetch(`${fixture.baseUrl}/api/write`, { method: 'POST', headers: { 'file-path': hexOfKey('k'), 'content-type': 'application/octet-stream', 'risu-auth': await fixture.authHeader() }, body: Buffer.from('v') })
            expect(write.status).toBe(200)
            const listed = await fetch(`${fixture.baseUrl}/api/list`, { headers: { 'risu-auth': await fixture.authHeader() } })
            expect(listed.status).toBe(200)
            expect(await listed.text()).not.toContain('__push')
            expect(readFileSync(file, 'utf8')).toBe(content)
            await fixture.halt()
            fixtures.pop()
            await fixture.stop()
        } finally {
            await release.dispose()
        }
    })
})
