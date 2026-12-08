// @vitest-environment jsdom

/**
 * Host side of the plugin heartbeat and the RPC payload cap in `factory.ts` (`SandboxHost`), driven with synthetic
 * `message` events whose `source` is the iframe window, because jsdom does not execute `srcdoc` scripts.
 *
 * Labels: R = regression reproducer (fails on the pre-change host), G = compatibility guard (passes before and after).
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { SandboxHost } from './factory'
import { HEARTBEAT_SLOW_MS, RPC_PAYLOAD_LIMIT, type HeartbeatEvent } from './pluginWatchdog'

type Msg = Record<string, unknown>

const rigs: SandboxHost[] = []

function makeRig(api: Record<string, unknown>, onHealth?: (e: HeartbeatEvent) => void) {
    const host = new SandboxHost(api, undefined, onHealth)
    rigs.push(host)
    const container = document.createElement('div')
    document.body.appendChild(container)
    host.run(container, '')
    const iframe = container.querySelector('iframe') as HTMLIFrameElement
    const win = iframe.contentWindow as Window
    const posted: Msg[] = []
    vi.spyOn(win, 'postMessage').mockImplementation(((message: Msg) => { posted.push(message) }) as unknown as typeof win.postMessage)
    const send = async (data: Msg) => {
        const event = new MessageEvent('message', { data })
        Object.defineProperty(event, 'source', { value: win })
        window.dispatchEvent(event)
        for (let i = 0; i < 5; i++) await Promise.resolve()
    }
    return { host, posted, send }
}

if (!('sandbox' in HTMLIFrameElement.prototype)) {
    Object.defineProperty(HTMLIFrameElement.prototype, 'sandbox', {
        configurable: true,
        get() { return { add() {} } },
    })
}

beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('ImageBitmap', class {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
})
afterEach(() => {
    for (const host of rigs.splice(0)) host.terminate()
    document.body.innerHTML = ''
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

const pings = (posted: Msg[]) => posted.filter((m) => m.type === 'HEARTBEAT_PING')

describe('heartbeat on the host', () => {
    test('R-a: no ping before the guest says it is ready; a ping once it is', async () => {
        const events: HeartbeatEvent[] = []
        const rig = makeRig({}, (e) => events.push(e))
        await vi.advanceTimersByTimeAsync(HEARTBEAT_SLOW_MS * 3)
        expect(pings(rig.posted)).toEqual([])
        expect(events).toEqual([])
        await rig.send({ type: 'HEARTBEAT_READY' })
        await vi.advanceTimersByTimeAsync(HEARTBEAT_SLOW_MS)
        expect(pings(rig.posted).length).toBe(1)
    })

    test('R-b: a guest that never answers is reported as slow, and an answer ends the wait', async () => {
        const events: HeartbeatEvent[] = []
        const rig = makeRig({}, (e) => events.push(e))
        await rig.send({ type: 'HEARTBEAT_READY' })
        await vi.advanceTimersByTimeAsync(HEARTBEAT_SLOW_MS * 3)
        expect(events).toEqual([{ state: 'slow', rttMs: null }])
        const seq = pings(rig.posted)[0].seq
        await rig.send({ type: 'HEARTBEAT_PONG', seq })
        // The late answer keeps the episode open; the next prompt answer closes it.
        for (let i = 0; i < 100 && pings(rig.posted).length < 2; i++) await vi.advanceTimersByTimeAsync(100)
        const next = pings(rig.posted)[1].seq
        await rig.send({ type: 'HEARTBEAT_PONG', seq: next })
        expect(events[events.length - 1].state).toBe('ok')
    })

    test('G-c: terminate stops the pings', async () => {
        const rig = makeRig({}, () => {})
        await rig.send({ type: 'HEARTBEAT_READY' })
        await vi.advanceTimersByTimeAsync(HEARTBEAT_SLOW_MS)
        const sent = pings(rig.posted).length
        rig.host.terminate()
        await vi.advanceTimersByTimeAsync(HEARTBEAT_SLOW_MS * 5)
        expect(pings(rig.posted).length).toBe(sent)
    })

    test('G-d: without a listener the host never pings, and the plugin keeps running', async () => {
        const rig = makeRig({})
        await rig.send({ type: 'HEARTBEAT_READY' })
        await vi.advanceTimersByTimeAsync(HEARTBEAT_SLOW_MS * 5)
        expect(pings(rig.posted)).toEqual([])
    })
})

describe('payload cap on the host', () => {
    const huge = 'x'.repeat(RPC_PAYLOAD_LIMIT + 1)

    test('R-e: an oversize call is answered with an error and never reaches the API', async () => {
        const fn = vi.fn(async () => 'ok')
        const rig = makeRig({ store: fn })
        await rig.send({ type: 'CALL_ROOT', reqId: 'r1', method: 'store', args: [huge] })
        const response = rig.posted.find((m) => m.type === 'RESPONSE' && m.reqId === 'r1')
        expect(String(response?.error)).toContain('larger than a plugin may send')
        expect(fn).not.toHaveBeenCalled()
    })

    test('G-f: a call under the cap, and the database write methods at any size, still reach the API', async () => {
        const store = vi.fn(async () => 'ok')
        const setDatabase = vi.fn(async () => 'ok')
        const rig = makeRig({ store, setDatabase })
        await rig.send({ type: 'CALL_ROOT', reqId: 'r2', method: 'store', args: ['x'.repeat(2 * 1024 * 1024)] })
        await rig.send({ type: 'CALL_ROOT', reqId: 'r3', method: 'setDatabase', args: [{ a: huge }] })
        expect(store).toHaveBeenCalledTimes(1)
        expect(setDatabase).toHaveBeenCalledTimes(1)
    })
})
