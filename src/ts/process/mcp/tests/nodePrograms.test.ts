/**
 * The connection of a Node server page to one program (`createNodeProgramLink`) and the questions about approvals: when it
 * polls, that a lost message is repeated under the same number and one at a time, what it reports when the program is
 * gone, what a stop says and how long a request may take.
 *
 * Real: `nodePrograms.ts`. MOCKED: the server, a sender given through `setNodeProgramsSourceForTests`; timers are faked.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
    createNodeProgramLink, nodeApproved, NODE_APPROVAL_LIMIT_MS, NODE_START_LIMIT_MS, setNodeProgramsSourceForTests,
} from '../nodePrograms'
import type { ShellCommand } from '../stdioSpawn'

type Request = { route: string, body: Record<string, unknown>, at: number }

const rig = {
    requests: [] as Request[],
    /** What a route answers; `'hang'` never answers, `'drop'` fails in transit. */
    answer: new Map<string, () => Response | 'hang' | 'drop'>(),
}

const reply = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })
const of = (route: string) => rig.requests.filter((request) => request.route === route)
const follows = () => of('follow').map((request) => request.body.waitMs)

/** The queued answers a `follow` returns. */
let queue: Array<{ n: number, text: string }> = []

beforeEach(() => {
    vi.useFakeTimers()
    rig.requests = []
    rig.answer = new Map()
    queue = []
    setNodeProgramsSourceForTests({
        authHeader: async () => 'auth',
        fetch: async (url, init) => {
            const route = url.slice(url.lastIndexOf('/') + 1)
            const body = JSON.parse(init.body as string) as Record<string, unknown>
            rig.requests.push({ route, body, at: Date.now() })
            const scripted = rig.answer.get(route)?.()
            if (scripted === 'drop') {
                throw new TypeError('down')
            }
            if (scripted === 'hang') {
                await new Promise<void>((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted'))))
            }
            if (typeof scripted === 'object') {
                return scripted
            }
            if (route === 'start') {
                return reply({ program: 'p' })
            }
            if (route === 'follow') {
                const after = body.after as number
                const messages = queue.filter((item) => item.n > after)
                if (messages.length === 0 && (body.waitMs as number) > 0) {
                    await new Promise<void>((resolve, reject) => {
                        setTimeout(resolve, body.waitMs as number)
                        init.signal?.addEventListener('abort', () => reject(new Error('aborted')))
                    })
                }
                return reply({ messages: queue.filter((item) => item.n > after) })
            }
            return reply({ ok: true })
        },
    })
})

afterEach(() => {
    vi.useRealTimers()
    setNodeProgramsSourceForTests()
})

/** A started link, with what the program's shell reports in the order it came. */
async function started(endForAll: () => boolean = () => false) {
    const link = createNodeProgramLink({ owners: ['ws:w'], endForAll })
    const seen: string[] = []
    const command: ShellCommand = (await link.loadShell()).Command.create('node', ['a'], { env: { K: 'v' } })
    command.stdout.on('data', (line) => seen.push(line))
    command.on('close', () => seen.push('close'))
    const child = await command.spawn()
    return { link, seen, child }
}

const line = (message: object) => `${JSON.stringify(message)}\n`
const request = (id: string, method = 'tools/call') => line({ jsonrpc: '2.0', id, method })
const answer = (id: string) => ({ n: queue.length + 1, text: JSON.stringify({ jsonrpc: '2.0', id, result: {} }) })

describe('N3: when the page asks', () => {
    test('holds no poll while nothing is awaited, and sends one beat per 30 s', async () => {
        await started()

        await vi.advanceTimersByTimeAsync(95_000)

        expect(follows()).toEqual([0, 0, 0])
    })

    test('polls while an answer is awaited, and stops when it has arrived', async () => {
        const { child, seen } = await started()
        await child.write(request('a'))
        await vi.advanceTimersByTimeAsync(1000)
        expect(follows()).toEqual([20_000])

        queue.push(answer('a'))
        await vi.advanceTimersByTimeAsync(20_000)
        expect(seen).toHaveLength(1)
        await vi.advanceTimersByTimeAsync(25_000)

        expect(follows()).toEqual([20_000])
    })

    test('an answered ping ends the wait for earlier pings', async () => {
        const { child } = await started()
        await child.write(request('p1', 'ping'))
        await child.write(request('p2', 'ping'))
        queue.push(answer('p2'))

        await vi.advanceTimersByTimeAsync(25_000)

        expect(follows().filter((waitMs) => waitMs === 20_000)).toHaveLength(1)
    })
})

describe('N3: a repeated answer', () => {
    test('a message the server sends again is passed on once', async () => {
        const { child, seen } = await started()
        const messages = [answer('a'), { n: 2, text: JSON.stringify({ jsonrpc: '2.0', id: 'b', result: {} }) }]
        let asked = 0
        rig.answer.set('follow', () => reply({ messages: messages.slice(0, ++asked) }))

        await child.write(request('a'))
        await vi.advanceTimersByTimeAsync(1000)
        await child.write(request('b'))
        await vi.advanceTimersByTimeAsync(1000)

        expect(asked).toBe(2)
        expect(seen).toEqual(messages.map((message) => message.text))
    })
})

describe('N3: sending', () => {
    test('a request the server refuses is not waited for', async () => {
        const { child } = await started()
        rig.answer.set('send', () => reply({ code: 'too-large' }, 413))

        await expect(child.write(request('a'))).rejects.toThrow('413')
        await vi.advanceTimersByTimeAsync(95_000)

        expect(follows()).toEqual([0, 0, 0])
    })

    test('a message whose answer was lost is sent again under the same number', async () => {
        const { child } = await started()
        let dropped = false
        rig.answer.set('send', () => {
            if (dropped) {
                return reply({ ok: true })
            }
            dropped = true
            return 'drop'
        })

        const written = child.write(request('a'))
        await vi.advanceTimersByTimeAsync(5000)
        await written

        expect(of('send').map((entry) => entry.body.n)).toEqual([1, 1])
    })

    test('one message at a time: the next is not sent before the server confirmed the one before', async () => {
        const { child } = await started()
        rig.answer.set('send', () => 'hang')

        void child.write(request('a')).catch(() => {})
        void child.write(request('b')).catch(() => {})
        await vi.advanceTimersByTimeAsync(1000)

        expect(of('send').map((entry) => (entry.body.message as { id: string }).id)).toEqual(['a'])
    })
})

describe('N3: a program that is gone', () => {
    async function awaitingTwo() {
        const program = await started()
        await program.child.write(request('a'))
        await program.child.write(request('p', 'ping'))
        await vi.advanceTimersByTimeAsync(100)
        return program
    }

    function expectReported(seen: string[]) {
        expect(seen[0]).toBe('close')
        expect(seen.slice(1).map((text) => (JSON.parse(text) as { id: string, error: object }).id)).toEqual(['a'])
        expect((JSON.parse(seen[1]) as { error?: object }).error).toBeDefined()
    }

    test('reports close first, then an error for each awaited request but a ping, and a later write rejects', async () => {
        const { child, seen } = await awaitingTwo()
        rig.answer.set('follow', () => reply({ ok: false, code: 'gone' }, 404))

        await vi.advanceTimersByTimeAsync(25_000)

        expectReported(seen)
        await expect(child.write(request('b'))).rejects.toThrow()
        expect(of('send')).toHaveLength(2)
    })

    test('2 minutes without contact is the same end', async () => {
        const { child, seen } = await awaitingTwo()
        rig.answer.set('follow', () => 'drop')

        await vi.advanceTimersByTimeAsync(100_000)
        expect(seen).toEqual([])
        await vi.advanceTimersByTimeAsync(60_000)

        expectReported(seen)
        await expect(child.write(request('b'))).rejects.toThrow()
    })
})

describe('a stop', () => {
    test.each([[true], [false]])('reads `endForAll` inside `kill()`: %s', async (now) => {
        let value = !now
        const { child } = await started(() => value)
        value = now

        await child.kill()

        expect(of('stop').map((entry) => entry.body.now)).toEqual([now])
        await expect(child.write(request('a'))).rejects.toThrow()
        await vi.advanceTimersByTimeAsync(120_000)
        expect(follows()).toEqual([])
    })
})

describe('C15: time limits of their own', () => {
    test('a question about approvals gives up after its limit', async () => {
        rig.answer.set('approved', () => 'hang')
        const asked = nodeApproved(['ws:w'], 'h').then(() => 'answered', () => 'gave up')

        await vi.advanceTimersByTimeAsync(NODE_APPROVAL_LIMIT_MS - 1)
        expect(await Promise.race([asked, Promise.resolve('waiting')])).toBe('waiting')
        await vi.advanceTimersByTimeAsync(2)

        expect(await asked).toBe('gave up')
    })

    test('a start gives up after its limit', async () => {
        rig.answer.set('start', () => 'hang')
        const link = createNodeProgramLink({ owners: ['ws:w'], endForAll: () => false })
        const spawned = (await link.loadShell()).Command.create('node', [], {}).spawn().then(() => 'started', () => 'gave up')

        await vi.advanceTimersByTimeAsync(NODE_START_LIMIT_MS + 1)

        expect(await spawned).toBe('gave up')
    })
})
