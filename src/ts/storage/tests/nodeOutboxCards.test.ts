// @vitest-environment node
/**
 * The suggestion-cards record of the schedule outbox and the take a page needs before it acts on a record, over the real
 * `scheduleOutbox.cjs` and the routes of a real `server.cjs`. T2 is the append gate: before the change the kind is refused.
 * T5 is the take: a new rule; its expiry runs over the module with a moved clock, everything else over the server's route.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
import { startNodeServer, type NodeServerFixture } from './nodeServerFixture'
import { FAST_RUNNER_POLL, authedFetch, createKeyPair, loginAndPair, replyRequest, type TestKeyPair } from './nodeScheduleKeys'
import { change, cleanupTempDirs, createStateRig, outboxModule } from './scheduleTestHarness'

const PAGE_1 = '11111111-1111-4111-8111-111111111111'
const PAGE_2 = '22222222-2222-4222-8222-222222222222'
const keyOf = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`

function cardsRequest(key: string, body = '{"v":1,"items":[]}', overrides: Record<string, unknown> = {}): { header: string, body64: string } {
    const bytes = Buffer.from(body, 'utf-8')
    const header = { v: 1, kind: 'cards', key, restoreGen: 0, at: 5, needs: ['cards'], bodyBytes: bytes.length, blob: {}, ...overrides }
    return { header: JSON.stringify(header), body64: bytes.toString('base64') }
}

afterEach(() => {
    cleanupTempDirs()
})

describe('T2: the outbox takes a cards record', () => {
    function rigged() {
        const rig = createStateRig({})
        const outbox = outboxModule.createScheduleOutbox({ fs: rig.rec.fs, saveDir: rig.dir, lease: rig.lease, state: rig.state })
        expect(rig.state.put(change(0, { a: 1 })).status).toBe(200)
        return outbox
    }

    test('a cards header with a body is stored', () => {
        const answer = rigged().append(cardsRequest(keyOf(1)))

        expect(answer.status).toBe(200)
        expect(answer.body).toMatchObject({ stored: true })
    })

    test('a cards header without a body, or without its token, is refused', () => {
        const outbox = rigged()

        expect(outbox.append(cardsRequest(keyOf(1), '')).status).toBe(400)
        expect(outbox.append(cardsRequest(keyOf(2), '{}', { needs: ['summary'] })).status).toBe(400)
    })
})

describe('T5: the take', () => {
    let server: NodeServerFixture
    let runner: TestKeyPair

    beforeAll(async () => {
        server = await startNodeServer({ env: { ...FAST_RUNNER_POLL } })
        runner = await createKeyPair()
        await loginAndPair(server.baseUrl, server.saveDir, runner)
        expect((await viewer('PUT', '/api/schedule/state', { kind: 'change', ifRev: 0, writeId: 'a'.repeat(32), doc: {} })).status).toBe(200)
    }, 120_000)
    afterAll(async () => {
        await server.stop()
    }, 60_000)

    async function viewer(method: string, path: string, body?: unknown): Promise<Response> {
        const headers: Record<string, string> = { 'risu-auth': await server.authHeader() }
        if (body !== undefined) {
            headers['content-type'] = 'application/json'
        }
        return fetch(`${server.baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    }
    const append = async (key: string) => expect((await authedFetch(server.baseUrl, runner, 'POST', '/api/schedule/outbox', cardsRequest(key))).status).toBe(200)
    const take = async (key: string, by: string, extra: Record<string, unknown> = {}) => {
        const answer = await viewer('POST', `/api/schedule/outbox/${key}/take`, { by, restoreGen: 0, ...extra })
        return { status: answer.status, ...await answer.json() as { result?: string, code?: string } }
    }

    test('one page holds a record; it renews, another is busy, a free by the holder lets the other in at once', async () => {
        await append(keyOf(1))

        expect(await take(keyOf(1), PAGE_1)).toMatchObject({ status: 200, result: 'taken' })
        expect(await take(keyOf(1), PAGE_2)).toMatchObject({ result: 'busy' })
        expect(await take(keyOf(1), PAGE_1)).toMatchObject({ result: 'taken' })
        expect(await take(keyOf(1), PAGE_2, { free: true })).toMatchObject({ result: 'free' })
        expect(await take(keyOf(1), PAGE_2)).toMatchObject({ result: 'busy' })
        expect(await take(keyOf(1), PAGE_1, { free: true })).toMatchObject({ result: 'free' })
        expect(await take(keyOf(1), PAGE_2)).toMatchObject({ result: 'taken' })
    })

    test('a consumed record is absent and its take is forgotten; a key with no record is absent', async () => {
        await append(keyOf(2))
        expect(await take(keyOf(2), PAGE_1)).toMatchObject({ result: 'taken' })
        expect((await viewer('DELETE', `/api/schedule/outbox/${keyOf(2)}?as=deliver&restoreGen=0`)).status).toBe(200)

        expect(await take(keyOf(2), PAGE_2)).toMatchObject({ status: 200, result: 'absent' })
        await append(keyOf(2))
        expect(await take(keyOf(2), PAGE_2)).toMatchObject({ result: 'taken' })
    })

    test('a page id that is not a UUID is refused, and so is the runner key', async () => {
        await append(keyOf(3))

        expect(await take(keyOf(3), 'me')).toMatchObject({ status: 400 })
        const refused = await authedFetch(server.baseUrl, runner, 'POST', `/api/schedule/outbox/${keyOf(3)}/take`, { by: PAGE_1, restoreGen: 0 })
        expect(refused.status).toBe(403)
        expect(await refused.json()).toMatchObject({ code: 'schedule-runner-refused' })
    })

    test('a restore since the record drops it', async () => {
        await append(keyOf(4))
        const { rev } = await (await viewer('GET', '/api/schedule/state')).json() as { rev: number }
        expect((await viewer('PUT', '/api/schedule/state', { kind: 'restore-clear', ifRev: rev, writeId: 'b'.repeat(32), doc: { restoreGen: 1 } })).status).toBe(200)

        expect(await take(keyOf(4), PAGE_1)).toMatchObject({ status: 409, code: 'schedule-outbox-dropped' })
        expect(await take(keyOf(4), PAGE_1, { restoreGen: 1 })).toMatchObject({ status: 409, code: 'schedule-outbox-dropped' })
    })
})

describe('T5: a take ends by itself', () => {
    test('another page is busy up to 60 s after the last request of the holder, and takes it from then on', () => {
        let now = 1000
        const rig = createStateRig({})
        const outbox = outboxModule.createScheduleOutbox({ fs: rig.rec.fs, saveDir: rig.dir, lease: rig.lease, state: rig.state, monoNow: () => now })
        expect(rig.state.put(change(0, { a: 1 })).status).toBe(200)
        expect(outbox.append(cardsRequest(keyOf(1))).status).toBe(200)
        const take = (by: string): unknown => outbox.take({ key: keyOf(1), by, restoreGen: 0 }).body.result

        expect(take(PAGE_1)).toBe('taken')
        now += 30_000
        expect(take(PAGE_1)).toBe('taken')
        now += 59_999
        expect(take(PAGE_2)).toBe('busy')
        now += 1
        expect(take(PAGE_2)).toBe('taken')
        expect(take(PAGE_1)).toBe('busy')
    })
})

describe('the replies beside it', () => {
    test('a reply record is stored as before', () => {
        const rig = createStateRig({})
        const outbox = outboxModule.createScheduleOutbox({ fs: rig.rec.fs, saveDir: rig.dir, lease: rig.lease, state: rig.state })
        expect(rig.state.put(change(0, { a: 1 })).status).toBe(200)

        expect(outbox.append(replyRequest(keyOf(9), 0, 'hi')).status).toBe(200)
    })
})
