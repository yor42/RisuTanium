// @vitest-environment node
/**
 * The runner page's outbox append (`nodeRunnerTransport.outboxAppend`) against the real `server/node/server.cjs` over a real child
 * process: the header travels as the one-line JSON string the server stores and compares byte for byte. The transport is the page's
 * own; only its fetch and auth are pointed at the fixture, signed by the paired runner key. The header line has the shape
 * `deliverNode` builds (v, kind, key from `schedRecordKey`, restoreGen, at, bodyBytes, blob).
 */
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, test } from 'vitest'
import { startNodeServer, type NodeServerFixture } from './nodeServerFixture'
import { FAST_RUNNER_POLL, createKeyPair, loginAndPair, type TestKeyPair } from './nodeScheduleKeys'
import { outboxAppend, setNodeRunnerTransportForTests } from '../../process/utility/schedules/nodeRunnerTransport'
import { schedRecordKey } from '../../process/utility/schedules/scheduleRecordKey'

let fixtures: NodeServerFixture[] = []

/** The pair the real deliverNode posts, copied from 
odeRunnerRun.test.ts, which pins the copy to the producer's output. */
const DELIVERED_HEADER_LINE = '{"v":1,"kind":"reply","key":"75ba2ecf-5f91-59b5-98ee-85d38b0236c5","restoreGen":0,"at":1797681600000,"bodyBytes":13,"blob":{"kind":"sched","v":1,"id":"r1","slot":"2026-12-19T11:55","slotAt":1797681300000,"conversationId":"c1","stamp":"stamp-1","text":"good morning","preset":{"id":"p1","name":"Fixer"},"format":"gpt4o","readRule":{"kind":"node-text","v":1,"usage":null}}}'
const DELIVERED_BODY64 = 'R29vZCBtb3JuaW5nIQ=='

afterEach(async () => {
    setNodeRunnerTransportForTests(null)
    for (const fixture of fixtures) {
        await fixture.stop()
    }
    fixtures = []
}, 60_000)

async function pairedRunner(): Promise<{ fixture: NodeServerFixture, runner: TestKeyPair }> {
    const fixture = await startNodeServer({ env: { ...FAST_RUNNER_POLL } })
    fixtures.push(fixture)
    const runner = await createKeyPair()
    await loginAndPair(fixture.baseUrl, fixture.saveDir, runner)
    const put = await fetch(`${fixture.baseUrl}/api/schedule/state`, {
        method: 'PUT',
        headers: { 'risu-auth': await fixture.authHeader(), 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'change', ifRev: 0, writeId: 'a'.repeat(32), doc: {} }),
    })
    expect(put.status).toBe(200)
    setNodeRunnerTransportForTests({
        fetch: (url, init) => fetch(`${fixture.baseUrl}${url}`, init),
        authHeader: () => runner.token(),
    })
    return { fixture, runner }
}

function deliveryHeaderLine(text: string, at: number): { headerLine: string, body64: string, key: string } {
    const body = Buffer.from(text, 'utf-8')
    const key = schedRecordKey('item-1', '2026-12-22T08:00', 1_766_390_400_000, 1)
    const blob = {
        kind: 'sched', v: 1, id: 'item-1', slot: '2026-12-22T08:00', slotAt: 1_766_390_400_000, conversationId: 'conv-1', stamp: 'stamp-1',
        text: 'good morning', preset: null, format: 0, readRule: { kind: 'node-text', v: 1, usage: null },
    }
    const headerLine = JSON.stringify({ v: 1, kind: 'reply', key, restoreGen: 0, at, bodyBytes: body.length, blob })
    return { headerLine, body64: body.toString('base64'), key }
}

describe('the runner page appends its delivery to the real outbox', () => {
    test('a header line is accepted, an equal re-append is exists, and the record lists as deliver', async () => {
        const { fixture } = await pairedRunner()
        const { headerLine, body64, key } = deliveryHeaderLine('Good morning!', 1_766_390_401_000)
        const first = await outboxAppend(headerLine, body64)
        expect(first.status).toBe(200)
        expect(first.body).toMatchObject({ stored: true })
        const again = await outboxAppend(headerLine, body64)
        expect(again.status).toBe(200)
        expect(again.body).toEqual({ exists: true })
        const listed = await (await fetch(`${fixture.baseUrl}/api/schedule/outbox?class=deliver`, { headers: { 'risu-auth': await fixture.authHeader() } })).json() as { items: { key: string, class: string }[] }
        expect(listed.items).toMatchObject([{ key, class: 'deliver' }])
    }, 60_000)

    test('a different header for the same key is a conflict, not exists', async () => {
        await pairedRunner()
        const one = deliveryHeaderLine('Good morning!', 1_766_390_401_000)
        const other = deliveryHeaderLine('Good morning!', 1_766_390_402_000)
        expect((await outboxAppend(one.headerLine, one.body64)).status).toBe(200)
        const clash = await outboxAppend(other.headerLine, other.body64)
        expect(clash.status).toBe(409)
        expect(clash.body).toMatchObject({ code: 'schedule-outbox-conflict' })
    }, 60_000)

    test('the header line the real deliverNode builds is accepted, and the copy here is the one the run test pins', async () => {
        const { fixture } = await pairedRunner()
        const runTest = readFileSync(new URL('../../process/utility/schedules/tests/nodeRunnerRun.test.ts', import.meta.url), 'utf8')
        expect(runTest).toContain(DELIVERED_HEADER_LINE)
        const key = (JSON.parse(DELIVERED_HEADER_LINE) as { key: string }).key
        const first = await outboxAppend(DELIVERED_HEADER_LINE, DELIVERED_BODY64)
        expect(first.status).toBe(200)
        expect(first.body).toMatchObject({ stored: true })
        expect((await outboxAppend(DELIVERED_HEADER_LINE, DELIVERED_BODY64)).body).toEqual({ exists: true })
        const listed = await (await fetch(`${fixture.baseUrl}/api/schedule/outbox?class=deliver`, { headers: { 'risu-auth': await fixture.authHeader() } })).json() as { items: { key: string, class: string }[] }
        expect(listed.items).toMatchObject([{ key, class: 'deliver' }])
    }, 60_000)
})