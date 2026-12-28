// @vitest-environment node
/**
 * Reminders by browser push on the real `server/node/server.cjs`, with the test preloads of nodePushRoutes.test.ts: every request
 * stays on this machine and `push.test` is a fake push service.
 *
 * A1 and A2 write the server's files by hand and use no reminder route, so that they also run against an earlier server
 * (`RISU_NODE_SERVER_SCRIPT`), which sends nothing.
 */
import { createRequire } from 'node:module'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
import { remindArmHash } from '../../process/utility/schedules/remindArm'
import { buildRemindItem, readRemindFields } from '../../process/utility/schedules/remindRule'
import { hexOfKey, startNodeServer, type NodeServerFixture } from './nodeServerFixture'
import { authedFetch, createKeyPair, FAST_RUNNER_POLL, loginAndPair, loginWithKey, type TestKeyPair } from './nodeScheduleKeys'
import { extractRelease } from './nodeLiveServerFixture'

type Browser = { p256dh: string, authText: string }
type Received = { path: string, headers: Record<string, string>, body: Buffer }
type FakeService = {
    answer: (n: number, request: Received) => number
    received: Received[]
    port: number
    stop(): Promise<void>
}

const requireCjs = createRequire(import.meta.url)
const { createBrowser, decrypt, startFakeService } = requireCjs('./nodePushFake.cjs') as {
    createBrowser(): Browser
    decrypt(browser: Browser, body: Buffer): string
    startFakeService(): Promise<FakeService>
}
const HERE = dirname(fileURLToPath(import.meta.url))
const GUARD = join(HERE, 'nodeNetGuard.cjs')
const FAKE = join(HERE, 'nodePushFake.cjs')
const NAMES = { 'push.test': [['93.184.216.34']] }
const PRIVATE_KEY = Buffer.alloc(32, 7).toString('base64url')
const HOUR = 3_600_000
const TEXT = 'REMINDER-TEXT-MARKER'
const CONVERSATION = 'CONVERSATION-MARKER'

let service: FakeService
const fixtures: NodeServerFixture[] = []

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
    service.answer = () => 201
    service.received.length = 0
}, 60_000)

/** A server with a signed-in page key; a runner key too where the routes' refusals need one. */
async function startRig(options: { runner?: boolean } = {}) {
    const fixture = await startNodeServer({
        nodeArgs: ['--require', GUARD, '--require', FAKE],
        env: { ...FAST_RUNNER_POLL, RISU_NET_GUARD_NAMES: JSON.stringify(NAMES), RISU_PUSH_FAKE_PORT: String(service.port) },
    })
    fixtures.push(fixture)
    let runner: TestKeyPair | null = null
    if (options.runner === true) {
        runner = await createKeyPair()
        await loginAndPair(fixture.baseUrl, fixture.saveDir, runner)
    }
    const viewer = await createKeyPair()
    expect((await loginWithKey(fixture.baseUrl, viewer)).status).toBe(200)
    const call = (method: string, path: string, body?: unknown) => authedFetch(fixture.baseUrl, viewer, method, path, body)
    return {
        fixture, viewer, runner, call,
        reminderFile: () => join(fixture.saveDir, '__push-reminders.json'),
        /** Writes `__push.json` with one device of the viewer. */
        writeDevice(): Browser {
            const browser = createBrowser()
            const devices = [{
                id: '1'.repeat(32), name: 'Chrome', keyHash: viewer.keyHash, endpoint: 'https://push.test/send/1',
                p256dh: browser.p256dh, auth: browser.authText, addedAt: 1, texts: { waiting: 'A run waits', blocked: 'A step was blocked' },
            }]
            writeFileSync(join(fixture.saveDir, '__push.json'), JSON.stringify({ v: 1, privateKey: PRIVATE_KEY, devices }))
            return browser
        },
    }
}

/** A `put` as the page builds it: from the reminder item and its hash. */
async function putOf(id: string, due: number, text = TEXT) {
    const item = buildRemindItem({ id, conversationId: CONVERSATION, date: '2026-12-28', h: 15, m: 0, zone: 'Europe/Berlin', text, now: 1000 })
    const fields = readRemindFields(item)
    const hash = await remindArmHash(item)
    if (fields === null || hash === null) {
        throw new Error('the reminder is not readable')
    }
    return { id: fields.id, rev: fields.updatedAt, hash, due, slot: fields.slot, text: fields.text, conversationId: fields.conversationId }
}

/** The stored entry of an earlier write, by hand. */
function entry(id: string, due: number) {
    return { id, rev: 1000, hash: 'c'.repeat(64), base: null, due, slot: '2026-12-28T15:00', text: TEXT, conversationId: CONVERSATION, state: 'waiting', at: due - HOUR }
}

async function receivedCount(count: number, ms = 5000): Promise<number> {
    const until = Date.now() + ms
    while (service.received.length < count && Date.now() < until) {
        await new Promise((done) => setTimeout(done, 25))
    }
    return service.received.length
}

const quiet = (ms = 1500) => new Promise((done) => setTimeout(done, ms))

type Entry = { id: string, state: string, reason?: string }
const stateOf = (path: string) => (JSON.parse(readFileSync(path, 'utf8')) as { items: Entry[] }).items

describe('a reminder that is due (A1, A2)', { timeout: 90_000 }, () => {
    test('A1. a reminder due while no page is open reaches the device once', async () => {
        const rig = await startRig()
        const browser = rig.writeDevice()
        writeFileSync(rig.reminderFile(), JSON.stringify({ v: 1, epoch: '', items: [entry('x', Date.now())] }))
        await rig.fixture.restart()

        expect(await receivedCount(1)).toBe(1)
        expect(JSON.parse(decrypt(browser, service.received[0].body))).toEqual({
            v: 1, title: 'Reminder', body: TEXT, tag: 'rem:x:2026-12-28T15:00:1000', open: `remind:${CONVERSATION}`,
        })
        await quiet()
        expect(service.received).toHaveLength(1)
        expect(stateOf(rig.reminderFile())[0]).toMatchObject({ state: 'sent' })
    })

    test('A2. 23 hours late is sent with the due time; 25 hours late is missed', async () => {
        const rig = await startRig()
        const browser = rig.writeDevice()
        const now = Date.now()
        writeFileSync(rig.reminderFile(), JSON.stringify({ v: 1, epoch: '', items: [entry('late', now - 23 * HOUR), entry('gone', now - 25 * HOUR)] }))
        await rig.fixture.restart()

        expect(await receivedCount(1)).toBe(1)
        await quiet()
        expect(service.received).toHaveLength(1)
        expect(JSON.parse(decrypt(browser, service.received[0].body))).toMatchObject({ body: `${TEXT}\n(due 2026-12-28 15:00)`, tag: 'rem:late:2026-12-28T15:00:1000' })
        expect(stateOf(rig.reminderFile())).toMatchObject([{ id: 'late', state: 'sent' }, { id: 'gone', state: 'missed', reason: 'too-late' }])
    })
})

describe('A17. a device that turns push on', { timeout: 90_000 }, () => {
    test('gets a waiting reminder within seconds, with the due time', async () => {
        const rig = await startRig()
        const { publicKey } = await (await rig.call('POST', '/api/push/key')).json() as { publicKey: string }
        const put = await putOf('x', Date.now() - 10 * 60_000)
        const stored = await rig.call('POST', '/api/push/reminders', { epoch: '', base: 'stamp', put: [put] })
        expect(stored.status).toBe(200)
        expect(await stored.json()).toMatchObject({ state: 'ok', devices: [], items: [{ id: 'x', state: 'waiting' }], refused: [] })
        // Past the look that follows the write, which found no device.
        await quiet(2000)
        expect(service.received).toEqual([])

        const browser = createBrowser()
        const added = await rig.call('POST', '/api/push/devices', {
            key: publicKey, endpoint: 'https://push.test/send/1', p256dh: browser.p256dh, auth: browser.authText, name: 'Phone',
            texts: { waiting: 'A run waits', blocked: 'A step was blocked', remind: 'Erinnerung', remindLate: '{text} ({due})' }, reminders: true,
        })
        expect(added.status).toBe(200)
        expect(await receivedCount(1)).toBe(1)
        expect(JSON.parse(decrypt(browser, service.received[0].body))).toMatchObject({ title: 'Erinnerung', body: `${TEXT} (2026-12-28 15:00)` })
        const listed = await (await rig.call('GET', '/api/push/reminders')).json() as { devices: unknown, items: Entry[] }
        expect(listed.devices).toEqual([{ id: expect.any(String), name: 'Phone', reminders: true }])
        expect(listed.items).toMatchObject([{ id: 'x', state: 'sent' }])
    })
})

describe('the reminder routes (R13)', { timeout: 90_000 }, () => {
    test('no key, an unknown key and the runner\'s key are refused and nothing changes', async () => {
        const rig = await startRig({ runner: true })
        rig.writeDevice()
        const content = JSON.stringify({ v: 1, epoch: '', items: [entry('x', Date.now() + HOUR)] })
        writeFileSync(rig.reminderFile(), content)
        const stranger = await createKeyPair()
        for (const [method, path] of [['GET', '/api/push/reminders'], ['POST', '/api/push/reminders'], ['POST', '/api/push/reminders/clear']] as const) {
            const body = method === 'POST' && !path.endsWith('clear') ? { epoch: '', base: 'b', gone: ['x'] } : undefined
            const none = await fetch(`${rig.fixture.baseUrl}${path}`, { method, headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
            const unknown = await authedFetch(rig.fixture.baseUrl, stranger, method, path, body)
            const runner = await authedFetch(rig.fixture.baseUrl, rig.runner!, method, path, body)
            expect([method, path, none.status, unknown.status, runner.status]).toEqual([method, path, 400, 400, 403])
        }
        expect(readFileSync(rig.reminderFile(), 'utf8')).toBe(content)
    })

    test('a body that is not a write is 400, one over 256 KB is 413, and one of 200 KB is taken', async () => {
        const rig = await startRig()
        const malformed = await fetch(`${rig.fixture.baseUrl}/api/push/reminders`, {
            method: 'POST', headers: { 'content-type': 'application/json', 'risu-auth': await rig.viewer.token() }, body: '{"epoch":',
        })
        expect([malformed.status, (await malformed.json() as { code: string }).code]).toEqual([400, 'push-bad-request'])
        expect((await rig.call('POST', '/api/push/reminders', { epoch: '' })).status).toBe(400)
        expect((await rig.call('POST', '/api/push/reminders', { epoch: '', base: null, pad: 'x'.repeat(257 * 1024) })).status).toBe(413)
        expect((await rig.call('POST', '/api/push/reminders', { epoch: '', base: null, pad: 'x'.repeat(200 * 1024) })).status).toBe(200)
        expect(existsSync(rig.reminderFile())).toBe(false)
    })

    test('a reminder text reaches the file and the push, and no log or answer', async () => {
        const rig = await startRig()
        const browser = rig.writeDevice()
        const answers: string[] = []
        const send = async (method: string, path: string, body?: unknown) => {
            const reply = await rig.call(method, path, body)
            const text = await reply.text()
            answers.push(text)
            return reply.status
        }
        const later = await putOf('later', Date.now() + HOUR)
        const now = await putOf('now', Date.now())
        expect(await send('POST', '/api/push/reminders', { epoch: '', base: 'stamp', put: [later, now] })).toBe(200)
        expect(await receivedCount(1)).toBe(1)
        expect(decrypt(browser, service.received[0].body)).toContain(TEXT)
        expect(await send('GET', '/api/push/reminders')).toBe(200)
        expect(await send('POST', '/api/push/reminders', { epoch: '', base: 'stamp', put: [{ ...later, rev: 1 }] })).toBe(200)
        expect(await send('POST', '/api/push/reminders', { epoch: 'other', base: 'stamp', put: [later] })).toBe(409)
        expect(readFileSync(rig.reminderFile(), 'utf8')).toContain(TEXT)

        const listed = await fetch(`${rig.fixture.baseUrl}/api/list`, { headers: { 'risu-auth': await rig.viewer.token() } })
        const names = await listed.text()
        expect(names).not.toContain('__push')
        answers.push(names)
        const read = await fetch(`${rig.fixture.baseUrl}/api/read`, { headers: { 'file-path': hexOfKey('__push-reminders.json'), 'risu-auth': await rig.viewer.token() } })
        answers.push(await read.text())
        answers.push(await (await fetch(`${rig.fixture.baseUrl}/__push-reminders.json`)).text())
        expect(await send('POST', '/api/push/reminders/clear')).toBe(200)

        const log = rig.fixture.output()
        for (const marker of [TEXT, CONVERSATION]) {
            expect(answers.join('\n')).not.toContain(marker)
            expect(log).not.toContain(marker)
        }
    })
})

describe('A14. a published server leaves the reminder file alone', { timeout: 120_000 }, () => {
    test.each(['0.1.3', '0.1.5', '0.1.6'])('%s starts on it, lists and writes keys, and its bytes stay', async (version) => {
        const release = await extractRelease(version)
        try {
            const fixture = await startNodeServer({ serverScript: release.script })
            fixtures.push(fixture)
            const file = join(fixture.saveDir, '__push-reminders.json')
            const content = JSON.stringify({ v: 1, epoch: '', items: [entry('x', Date.now())] })
            writeFileSync(file, content)
            await fixture.restart()

            const write = await fetch(`${fixture.baseUrl}/api/write`, { method: 'POST', headers: { 'file-path': hexOfKey('k'), 'content-type': 'application/octet-stream', 'risu-auth': await fixture.authHeader() }, body: Buffer.from('v') })
            expect(write.status).toBe(200)
            const listed = await fetch(`${fixture.baseUrl}/api/list`, { headers: { 'risu-auth': await fixture.authHeader() } })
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
