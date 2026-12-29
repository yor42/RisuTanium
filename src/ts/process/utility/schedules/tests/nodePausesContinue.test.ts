// @vitest-environment node
/** The transport and the seam of a run that goes on: the requests the server's routes take, and the capability. */
import { afterEach, describe, expect, test } from 'vitest'
import { createNodePauseSeams, type NodePauseSeams } from '../nodePauses'
import { scheduleContinueCapable, setNodeRunnerTransportForTests } from '../nodeRunnerTransport'
import { chargeScheduleDay } from '../scheduleClaimPort'
import type { PauseEntry } from '../pausedCall'

type Sent = { url: string, method: string, body: unknown }

function server(caps: Record<string, unknown> | 'throw'): Sent[] {
    const sent: Sent[] = []
    setNodeRunnerTransportForTests({
        fetch: async (url, init) => {
            if (url === '/api/caps') {
                sent.push({ url, method: 'GET', body: undefined })
                if (caps === 'throw') {
                    throw new Error('down')
                }
                return new Response(JSON.stringify(caps))
            }
            sent.push({ url, method: String(init.method), body: JSON.parse(String(init.body)) })
            return new Response('{}')
        },
        authHeader: async () => 'auth',
        sleep: async () => { },
    })
    return sent
}

async function seams(): Promise<NodePauseSeams> {
    const made = await createNodePauseSeams(new Map())
    if (made === null) {
        throw new Error('no pauses seam')
    }
    return made
}

afterEach(() => {
    setNodeRunnerTransportForTests(null)
})

describe('the pauses seam of a run that goes on', () => {
    test.each<[Record<string, unknown>, boolean]>([
        [{ schedulePause: 1, scheduleContinue: 1 }, true],
        [{ schedulePause: 1 }, false],
    ])('reads %j with one request', async (caps, goesOn) => {
        const sent = server(caps)

        expect((await seams()).goesOn).toBe(goesOn)
        expect(await scheduleContinueCapable()).toBe(goesOn)
        expect(sent).toHaveLength(1)
    })

    test('a server that did not answer is not one that goes on', async () => {
        server('throw')
        expect(await scheduleContinueCapable()).toBe(false)
    })

    test('posts continue, again and finish as the routes take them', async () => {
        const sent = server({ schedulePause: 1, scheduleContinue: 1 })
        const pauses = await seams()
        const pause = { blob: {} } as unknown as PauseEntry

        await pauses.proceed('k 1', 'c1')
        await pauses.again('k', 'c1', 24, pause)
        await pauses.finish('k', 'c1', '{"h":1}', 'cG9uZw==')
        await pauses.finish('k', null, '{"h":1}')

        expect(sent.slice(1)).toEqual([
            { url: '/api/schedule/pauses/k%201/continue', method: 'POST', body: { claim: 'c1' } },
            { url: '/api/schedule/pauses/k/again', method: 'POST', body: { claim: 'c1', hours: 24, pause: { blob: {} } } },
            { url: '/api/schedule/pauses/k/finish', method: 'POST', body: { claim: 'c1', header: '{"h":1}', body64: 'cG9uZw==' } },
            { url: '/api/schedule/pauses/k/finish', method: 'POST', body: { claim: null, header: '{"h":1}' } },
        ])
    })

    test('charges the day through the state file', async () => {
        server({ schedulePause: 1 })
        expect((await seams()).chargeDay).toBe(chargeScheduleDay)
    })
})

describe('a waiting call with suggestions', () => {
    const cards = { readsEpoch: 'e1', member: { v: 1, items: [] } }
    const pause = { blob: {}, cards } as unknown as PauseEntry
    const bare = { blob: {} }

    /** A server that answers the posts with the statuses given, in order, then 200. */
    function refusing(statuses: number[]): Sent[] {
        const sent = server({ schedulePause: 1, scheduleContinue: 1 })
        let posts = 0
        setNodeRunnerTransportForTests({
            fetch: async (url, init) => {
                if (url === '/api/caps') {
                    return new Response(JSON.stringify({ schedulePause: 1, scheduleContinue: 1 }))
                }
                sent.push({ url, method: String(init.method), body: JSON.parse(String(init.body)) })
                return new Response('{}', { status: statuses[posts++] ?? 200 })
            },
            authHeader: async () => 'auth',
            sleep: async () => { },
        })
        return sent
    }

    test.each([413, 400])('a create and an again answered %i are sent once more without the suggestions', async (status) => {
        const sent = refusing([status, 200, status, 500])
        const pauses = await seams()

        expect((await pauses.create({ key: 'k', restoreGen: 0, hours: 24, pause })).status).toBe(200)
        expect((await pauses.again('k', 'c1', 24, pause)).status).toBe(500)

        expect(sent.map((each) => (each.body as { pause: unknown }).pause)).toEqual([
            { blob: {}, cards }, bare, { blob: {}, cards }, bare,
        ])
        expect(sent[1]!.body).toEqual({ key: 'k', restoreGen: 0, hours: 24, pause: bare })
        expect(sent[3]!.body).toEqual({ claim: 'c1', hours: 24, pause: bare })
    })

    test('a call without suggestions, and another refusal, are sent once', async () => {
        const sent = refusing([413, 413, 409])
        const pauses = await seams()

        expect((await pauses.create({ key: 'k', restoreGen: 0, hours: 24, pause: bare as unknown as PauseEntry })).status).toBe(413)
        expect((await pauses.again('k', 'c1', 24, bare as unknown as PauseEntry)).status).toBe(413)
        expect((await pauses.create({ key: 'k', restoreGen: 0, hours: 24, pause })).status).toBe(409)

        expect(sent).toHaveLength(3)
    })

    test('finish posts the suggestions it is given, and no such member without them', async () => {
        const sent = refusing([])
        const pauses = await seams()

        await pauses.finish('k', 'c1', '{}', undefined, cards)
        await pauses.finish('k', 'c1', '{}')

        expect(sent.map((each) => each.body)).toStrictEqual([{ claim: 'c1', header: '{}', cards }, { claim: 'c1', header: '{}' }])
    })
})
