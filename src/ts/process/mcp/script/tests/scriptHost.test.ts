// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const factorySpy = vi.hoisted(() => ({ constructed: 0 }))

vi.mock('wasmoon', () => ({
    LuaFactory: class {
        constructor() {
            factorySpy.constructed++
        }
    },
}))

import { createScriptHost, SCRIPT_CAPS, type ScriptRunRequest, type ScriptRunResult, type ScriptWorkerPort } from '../scriptHost'
import type { SandboxRequest } from '../scriptSandbox'

class FakePort implements ScriptWorkerPort {
    posted: SandboxRequest[] = []
    terminated = 0
    private onReply: (reply: unknown) => void = () => undefined
    private onFailure: () => void = () => undefined
    post(message: SandboxRequest): void {
        this.posted.push(message)
    }
    listen(onReply: (reply: unknown) => void, onFailure: () => void): void {
        this.onReply = onReply
        this.onFailure = onFailure
    }
    terminate(): void {
        this.terminated++
    }
    reply(value: unknown): void {
        this.onReply(value)
    }
    fail(): void {
        this.onFailure()
    }
}

function req(over: Partial<ScriptRunRequest> = {}): ScriptRunRequest {
    return { source: 'return 1', args: {}, schema: { type: 'object', properties: {} }, caps: { ...SCRIPT_CAPS }, ...over }
}

function harness() {
    const ports: FakePort[] = []
    const host = createScriptHost({
        portFactory: () => {
            const port = new FakePort()
            ports.push(port)
            return port
        },
    })
    return { ports, host }
}

async function settle(): Promise<void> {
    await vi.advanceTimersByTimeAsync(0)
}

beforeEach(() => {
    vi.useFakeTimers()
    factorySpy.constructed = 0
})

afterEach(() => {
    vi.useRealTimers()
})

describe('A10 the host over fake ports', () => {
    test('one Worker runs at a time and a later call spawns after the first ends', async () => {
        const { ports, host } = harness()
        const first = host.run(req())
        const second = host.run(req())
        await settle()
        expect(ports).toHaveLength(1)
        ports[0].reply({ type: 'done', text: 'one', cut: false })
        await expect(first).resolves.toEqual({ kind: 'ok', text: 'one', cut: false })
        await settle()
        expect(ports).toHaveLength(2)
        expect(ports[0].terminated).toBe(1)
        ports[1].reply({ type: 'done', text: 'two', cut: false })
        await expect(second).resolves.toEqual({ kind: 'ok', text: 'two', cut: false })
    })

    test.each<[string, (port: FakePort) => void, ScriptRunResult]>([
        ['a done reply', (p) => p.reply({ type: 'done', text: 'x', cut: false }), { kind: 'ok', text: 'x', cut: false }],
        ['a fail reply', (p) => p.reply({ type: 'fail', kind: 'lua-error', detail: 'boom' }), { kind: 'refused', reason: 'lua-error', detail: 'boom' }],
        ['a worker failure', (p) => p.fail(), { kind: 'refused', reason: 'unavailable' }],
        ['a malformed reply', (p) => p.reply({ type: 'done', text: 5 }), { kind: 'refused', reason: 'unavailable' }],
        ['a reply of no object', (p) => p.reply('done'), { kind: 'refused', reason: 'unavailable' }],
        ['a fail reply with an unknown kind', (p) => p.reply({ type: 'fail', kind: 'weird', detail: '' }), { kind: 'refused', reason: 'unavailable' }],
    ])('A10 %s ends the call with one terminate', async (_name, act, expected) => {
        const { ports, host } = harness()
        const running = host.run(req())
        await settle()
        act(ports[0])
        await expect(running).resolves.toEqual(expected)
        expect(ports[0].terminated).toBe(1)
        expect('close' in ports[0]).toBe(false)
    })

    test('A10 the timer ends the call at exactly timeMs from spawn, with one terminate', async () => {
        const { ports, host } = harness()
        let result: ScriptRunResult | null = null
        void host.run(req({ caps: { ...SCRIPT_CAPS, timeMs: 5000 } })).then((r) => { result = r })
        await settle()
        await vi.advanceTimersByTimeAsync(4999)
        expect(result).toBeNull()
        await vi.advanceTimersByTimeAsync(1)
        expect(result).toEqual({ kind: 'refused', reason: 'time-cap' })
        expect(ports[0].terminated).toBe(1)
    })

    test('A10 a queued call gets its own time from its own spawn', async () => {
        const { ports, host } = harness()
        const caps = { ...SCRIPT_CAPS, timeMs: 1000 }
        const first = host.run(req({ caps }))
        let second: ScriptRunResult | null = null
        void host.run(req({ caps })).then((r) => { second = r })
        await settle()
        await vi.advanceTimersByTimeAsync(1000)
        await expect(first).resolves.toEqual({ kind: 'refused', reason: 'time-cap' })
        expect(ports).toHaveLength(2)
        await vi.advanceTimersByTimeAsync(999)
        expect(second).toBeNull()
        await vi.advanceTimersByTimeAsync(1)
        expect(second).toEqual({ kind: 'refused', reason: 'time-cap' })
    })

    test('A10 a reply after the ending is ignored and nothing terminates twice', async () => {
        const { ports, host } = harness()
        const running = host.run(req())
        await settle()
        ports[0].reply({ type: 'done', text: 'first', cut: false })
        ports[0].reply({ type: 'done', text: 'late', cut: false })
        ports[0].fail()
        await vi.advanceTimersByTimeAsync(SCRIPT_CAPS.timeMs * 2)
        await expect(running).resolves.toEqual({ kind: 'ok', text: 'first', cut: false })
        expect(ports[0].terminated).toBe(1)
    })

    test('A10 an abort while running ends the call as stopped with one terminate', async () => {
        const { ports, host } = harness()
        const controller = new AbortController()
        const running = host.run(req(), controller.signal)
        await settle()
        controller.abort()
        await expect(running).resolves.toEqual({ kind: 'refused', reason: 'stopped' })
        expect(ports[0].terminated).toBe(1)
    })

    test('A10 an abort while queued gives stopped and spawns nothing for it', async () => {
        const { ports, host } = harness()
        const first = host.run(req())
        const controller = new AbortController()
        const queued = host.run(req(), controller.signal)
        await settle()
        controller.abort()
        await expect(queued).resolves.toEqual({ kind: 'refused', reason: 'stopped' })
        ports[0].reply({ type: 'done', text: 'x', cut: false })
        await first
        await settle()
        expect(ports).toHaveLength(1)
    })

    test('A10 the abort listener is removed when the call finishes', async () => {
        const { ports, host } = harness()
        const controller = new AbortController()
        const remove = vi.spyOn(controller.signal, 'removeEventListener')
        const running = host.run(req(), controller.signal)
        await settle()
        expect(remove).not.toHaveBeenCalled()
        ports[0].reply({ type: 'done', text: 'x', cut: false })
        await running
        expect(remove).toHaveBeenCalledWith('abort', expect.any(Function))
    })

    test('A10 a port factory that throws ends that call unavailable and the next queued call runs', async () => {
        const ports: FakePort[] = []
        let calls = 0
        const host = createScriptHost({
            portFactory: () => {
                calls++
                if (calls === 1) {
                    throw new Error('no worker')
                }
                const port = new FakePort()
                ports.push(port)
                return port
            },
        })
        const first = host.run(req())
        const second = host.run(req())
        await expect(first).resolves.toEqual({ kind: 'refused', reason: 'unavailable' })
        await settle()
        expect(ports).toHaveLength(1)
        ports[0].reply({ type: 'done', text: 'two', cut: false })
        await expect(second).resolves.toEqual({ kind: 'ok', text: 'two', cut: false })
    })

    test('A10 a call aborted before it starts never reaches the port factory', async () => {
        const factory = vi.fn(() => new FakePort())
        const host = createScriptHost({ portFactory: factory })
        const controller = new AbortController()
        controller.abort()
        await expect(host.run(req(), controller.signal)).resolves.toEqual({ kind: 'refused', reason: 'stopped' })
        expect(factory).not.toHaveBeenCalled()
    })

    test('A10 a null port is unavailable, with no engine on the page thread', async () => {
        const host = createScriptHost({ portFactory: () => null })
        await expect(host.run(req())).resolves.toEqual({ kind: 'refused', reason: 'unavailable' })
        expect(factorySpy.constructed).toBe(0)
    })

    test('A10 a port that throws on post is unavailable and terminated once', async () => {
        const port = new FakePort()
        port.post = () => {
            throw new Error('not cloneable')
        }
        const host = createScriptHost({ portFactory: () => port })
        await expect(host.run(req())).resolves.toEqual({ kind: 'refused', reason: 'unavailable' })
        expect(port.terminated).toBe(1)
    })

    test('A10 the posted message has exactly the five fields, and the caps exactly the three bounds', async () => {
        const { ports, host } = harness()
        const hostile = { ...req(), apiKey: 'secret', caps: { ...SCRIPT_CAPS, extra: 1 } } as unknown as ScriptRunRequest
        const running = host.run(hostile)
        await settle()
        const message = ports[0].posted[0]
        expect(Object.keys(message).sort()).toEqual(['args', 'caps', 'schema', 'source', 'type'])
        expect(Object.keys(message.caps).sort()).toEqual(['heapBytes', 'linearBytes', 'resultBytes'])
        ports[0].reply({ type: 'done', text: '', cut: false })
        await running
    })

    test.each<[string, string]>([
        ['memory', 'memory-cap'],
        ['lua-error', 'lua-error'],
        ['bad-result', 'bad-result'],
        ['unavailable', 'unavailable'],
    ])('A10 the worker kind %s maps to the refusal %s', async (kind, reason) => {
        const { ports, host } = harness()
        const running = host.run(req())
        await settle()
        ports[0].reply({ type: 'fail', kind, detail: 'd' })
        await expect(running).resolves.toEqual({ kind: 'refused', reason, detail: 'd' })
    })

    test('A10 the page caps a long result again and clips a long detail', async () => {
        const first = harness()
        const running = first.host.run(req())
        await settle()
        first.ports[0].reply({ type: 'done', text: 'a'.repeat(100_000), cut: false })
        const done = await running
        expect(done.kind).toBe('ok')
        if (done.kind === 'ok') {
            expect(new TextEncoder().encode(done.text).length).toBeLessThanOrEqual(65536)
            expect(done.cut).toBe(true)
        }
        const second = harness()
        const failing = second.host.run(req())
        await settle()
        second.ports[0].reply({ type: 'fail', kind: 'lua-error', detail: 'e'.repeat(5000) })
        const refused = await failing
        expect(refused.kind === 'refused' && Array.from(refused.detail ?? '').length).toBe(1000)
    })
})
