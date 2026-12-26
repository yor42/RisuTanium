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
