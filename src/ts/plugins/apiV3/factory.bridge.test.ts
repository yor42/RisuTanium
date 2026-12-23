// @vitest-environment jsdom

/**
 * The plugin sandbox bridge in `factory.ts`, both ends:
 *
 *  - host (`SandboxHost`): driven with synthetic `message` events whose `source`
 *    is the iframe window, because jsdom does not execute `srcdoc` scripts;
 *  - guest (`GUEST_BRIDGE_SCRIPT`): the script text is read back from the
 *    iframe `srcdoc` and evaluated against a fake window, so the real guest code
 *    runs with a controllable `FinalizationRegistry` and microtask queue.
 *
 * Labels: R = regression reproducer (fails on the pre-fix bridge), G =
 * compatibility guard (passes before and after).
 */
import v8 from 'node:v8'
import vm from 'node:vm'
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'

v8.setFlagsFromString('--expose-gc')
const gc = vm.runInNewContext('gc') as () => void

const busy = vi.hoisted(() => ({ begun: 0, ended: 0 }))

vi.mock('src/ts/process/memory/busyActions', () => ({
    beginChokePoint: vi.fn(() => {
        busy.begun += 1
        let done = false
        return () => {
            if (done) return
            done = true
            busy.ended += 1
        }
    }),
}))

import { SandboxHost } from './factory'
import { copyCharactersWithoutAlt, markPlainResult } from './pluginCopy.svelte'
import { pluginCallGate, resetPluginWriteTurnsForTest, setPluginWriteYieldForTest, withWriteTurn, type CallGate } from '../pluginWriteTurns'

//#region host driver

type Msg = Record<string, unknown>

type HostRig = {
    host: SandboxHost
    iframe: HTMLIFrameElement
    posted: Msg[]
    /** The transfer list of each posted message, in step with `posted`. */
    transfers: Transferable[][]
    /** Delivers one guest message to the host handler and lets it settle. */
    send: (data: Msg) => Promise<void>
    /** Sends a request and returns the RESPONSE with the same reqId. */
    request: (data: Msg) => Promise<Msg>
    /** Runs for each message the host posts to the iframe, after it is recorded. */
    onPost: ((message: Msg, transfer: Transferable[]) => void) | null
}

let reqCounter = 0
const rigs: HostRig[] = []

function makeHostRig(api: Record<string, unknown>, callGate?: CallGate): HostRig {
    const host = new SandboxHost(api, callGate)
    const container = document.createElement('div')
    document.body.appendChild(container)
    host.run(container, '')
    const iframe = container.querySelector('iframe') as HTMLIFrameElement
    const win = iframe.contentWindow as Window
    const posted: Msg[] = []
    const transfers: Transferable[][] = []
    let rig: HostRig
    vi.spyOn(win, 'postMessage').mockImplementation(((message: Msg, _target: string, transfer?: Transferable[]) => {
        posted.push(message)
        transfers.push(transfer ?? [])
        rig?.onPost?.(message, transfer ?? [])
    }) as unknown as typeof win.postMessage)

    const send = async (data: Msg) => {
        const event = new MessageEvent('message', { data })
        Object.defineProperty(event, 'source', { value: win })
        window.dispatchEvent(event)
        for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0))
    }
    const request = async (data: Msg) => {
        const reqId = `req_${++reqCounter}`
        await send({ ...data, reqId })
        const response = posted.find((m) => m.type === 'RESPONSE' && m.reqId === reqId)
        if (!response) throw new Error('no RESPONSE posted for ' + reqId)
        return response
    }
    rig = { host, iframe, posted, transfers, send, request, onPost: null }
    rigs.push(rig)
    return rig
}

type Remote = { __classType: 'REMOTE_REQUIRED', tag: string, ping(): string }

const makeRemote = (tag: string): Remote => ({
    __classType: 'REMOTE_REQUIRED',
    tag,
    ping() { return 'pong-' + tag },
})

const refIdOf = (response: Msg) => (response.result as { id: string }).id

// jsdom has no iframe `sandbox` token list; `run` only adds tokens to it.
if (!('sandbox' in HTMLIFrameElement.prototype)) {
    Object.defineProperty(HTMLIFrameElement.prototype, 'sandbox', {
        configurable: true,
        get() { return { add() {} } },
    })
}

beforeEach(() => {
    busy.begun = 0
    busy.ended = 0
    vi.stubGlobal('ImageBitmap', class {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
    for (const rig of rigs.splice(0)) rig.host.terminate()
    resetPluginWriteTurnsForTest()
    setPluginWriteYieldForTest(null)
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

//#endregion

describe('host bridge', () => {
    /**
     * U4 regression reproducer: a plain-HTTP origin has no `crypto.randomUUID`. `uuid` captures the native function when
     * it is first evaluated, so this proves `SandboxHost` no longer calls `crypto.randomUUID`; it does not prove the
     * library's own `getRandomValues` fallback.
     */
    test('U4: a host built without crypto.randomUUID uses one v4 nonce in the CSP and the script tag', () => {
        Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: undefined })
        try {
            const rig = makeHostRig({})
            const srcdoc = rig.iframe.srcdoc
            const scriptNonce = /<script nonce="([^"]+)"/.exec(srcdoc)?.[1]

            expect(scriptNonce).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
            expect(srcdoc).toContain(`script-src 'nonce-${scriptNonce}'`)
            expect(rig.iframe.getAttribute('csp')).toContain(`'nonce-${scriptNonce}'`)
        } finally {
            delete (crypto as { randomUUID?: unknown }).randomUUID
        }
    })

    test('R3: remote references get distinct ids even when Math.random is constant', async () => {
        vi.spyOn(Math, 'random').mockReturnValue(0.5)
        let n = 0
        const rig = makeHostRig({ make: () => makeRemote('r' + (++n)) })

        const a = await rig.request({ type: 'CALL_ROOT', method: 'make', args: [] })
        const b = await rig.request({ type: 'CALL_ROOT', method: 'make', args: [] })

        expect(refIdOf(a)).not.toBe(refIdOf(b))
        const pa = await rig.request({ type: 'CALL_INSTANCE', id: refIdOf(a), method: 'ping', args: [] })
        const pb = await rig.request({ type: 'CALL_INSTANCE', id: refIdOf(b), method: 'ping', args: [] })
        expect(pa.result).toBe('pong-r1')
        expect(pb.result).toBe('pong-r2')
    })

    test('R4: a batched RELEASE_INSTANCE with ids releases every listed instance; a single id still releases', async () => {
        let n = 0
        const rig = makeHostRig({ make: () => makeRemote('r' + (++n)) })
        const a = refIdOf(await rig.request({ type: 'CALL_ROOT', method: 'make', args: [] }))
        const b = refIdOf(await rig.request({ type: 'CALL_ROOT', method: 'make', args: [] }))
        const c = refIdOf(await rig.request({ type: 'CALL_ROOT', method: 'make', args: [] }))
        const d = refIdOf(await rig.request({ type: 'CALL_ROOT', method: 'make', args: [] }))

        await rig.send({ type: 'RELEASE_INSTANCE', ids: [a, b] })
        await rig.send({ type: 'RELEASE_INSTANCE', id: c })

        for (const gone of [a, b, c]) {
            const r = await rig.request({ type: 'CALL_INSTANCE', id: gone, method: 'ping', args: [] })
            expect(r.error).toBe('Instance not found or released')
        }
        const alive = await rig.request({ type: 'CALL_INSTANCE', id: d, method: 'ping', args: [] })
        expect(alive.result).toBe('pong-r4')
    })

    test('R5: an unknown REMOTE_REF argument answers an error, never reaches the function, and balances the chokepoint', async () => {
        const target = vi.fn(() => 'ran')
        const rig = makeHostRig({ target })

        const response = await rig.request({
            type: 'CALL_ROOT',
            method: 'target',
            args: [{ __type: 'REMOTE_REF', id: 'ref_unknown' }],
        })

        expect(response.error).toBe('Instance not found or released')
        expect(target).not.toHaveBeenCalled()
        expect(busy.begun).toBeGreaterThan(0)
        expect(busy.ended).toBe(busy.begun)
    })

    test('R5 companion: a known REMOTE_REF argument still resolves to the instance', async () => {
        const received: unknown[] = []
        const remote = makeRemote('known')
        const rig = makeHostRig({
            make: () => remote,
            take: (arg: unknown) => { received.push(arg); return 'ok' },
        })
        const id = refIdOf(await rig.request({ type: 'CALL_ROOT', method: 'make', args: [] }))

        const response = await rig.request({ type: 'CALL_ROOT', method: 'take', args: [{ __type: 'REMOTE_REF', id }] })

        expect(response.result).toBe('ok')
        expect(received[0]).toBe(remote)
        expect(busy.ended).toBe(busy.begun)
    })

    test('RELEASE_INSTANCE does not touch the chokepoint', async () => {
        const rig = makeHostRig({})
        await rig.send({ type: 'RELEASE_INSTANCE', ids: ['ref_x'] })
        expect(busy.begun).toBe(0)
    })

    test('R6 (host half) / G-a: a callback wrapper posts plain-data arguments unchanged and remote objects as REMOTE_REF', async () => {
        let remoteArg: Remote | undefined
        const rig = makeHostRig({
            register: async (cb: (...args: unknown[]) => Promise<unknown>) => {
                remoteArg = makeRemote('cbarg')
                void cb('text', 5, { a: 1 }, remoteArg)
                return 'registered'
            },
        })

        await rig.request({ type: 'CALL_ROOT', method: 'register', args: [{ __type: 'CALLBACK_REF', id: 'cb_1' }] })

        const invoke = rig.posted.find((m) => m.type === 'INVOKE_CALLBACK') as { id: string, args: unknown[] }
        expect(invoke.id).toBe('cb_1')
        expect(invoke.args.slice(0, 3)).toEqual(['text', 5, { a: 1 }])
        expect(invoke.args[3]).toMatchObject({ __type: 'REMOTE_REF' })
        expect(invoke.args[3]).not.toHaveProperty('tag')
    })

    describe('response transfer walk and logging', () => {
        const walkCount = () => vi.spyOn(
            SandboxHost.prototype as unknown as { collectTransferables: (obj: unknown, into?: Transferable[]) => Transferable[] },
            'collectTransferables',
        )
        const responseTransfer = (rig: HostRig, response: Msg) => rig.transfers[rig.posted.indexOf(response)]

        test('R9: a marked plain result is posted with an empty transfer list, unwalked, and equal to the unmarked result', async () => {
            const data = () => ({ characters: [{ chaId: 'a', chats: [{ id: 'c0', message: [{ data: 'hi' }] }] }], lineHeight: 1.5 })
            const rig = makeHostRig({ marked: () => markPlainResult(data()), unmarked: () => data() })
            const walk = walkCount()

            const marked = await rig.request({ type: 'CALL_ROOT', method: 'marked', args: [] })
            expect(walk).not.toHaveBeenCalled()
            expect(responseTransfer(rig, marked)).toEqual([])

            const unmarked = await rig.request({ type: 'CALL_ROOT', method: 'unmarked', args: [] })
            expect(walk).toHaveBeenCalled()
            expect(marked.result).toEqual(unmarked.result)
            expect(marked.result).toEqual(data())
        })

        test('G-c: an unmarked result still transfers its buffers', async () => {
            const buffer = new ArrayBuffer(8)
            const rig = makeHostRig({ unmarked: () => ({ buf: buffer }) })

            const response = await rig.request({ type: 'CALL_ROOT', method: 'unmarked', args: [] })

            expect(responseTransfer(rig, response)).toEqual([buffer])
        })

        test('R10: the handler logs nothing for a request', async () => {
            const rig = makeHostRig({ plain: () => ({ a: 1 }) })
            vi.mocked(console.log).mockClear()

            await rig.request({ type: 'CALL_ROOT', method: 'plain', args: [] })
            await rig.request({ type: 'CALL_ROOT', method: 'missing', args: [] })

            expect(console.log).not.toHaveBeenCalled()
        })
    })
})

//#region same-plugin call gate

type Held = { promise: Promise<void>, open: () => void }

const held = (): Held => {
    let open = () => {}
    const promise = new Promise<void>((resolve) => { open = resolve })
    return { promise, open }
}

const settleTimers = async () => {
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}

/** Sends a request with a fixed reqId and returns it; a held request has no RESPONSE yet. */
async function sendCall(rig: HostRig, data: Msg): Promise<string> {
    const reqId = `gate_req_${++reqCounter}`
    await rig.send({ ...data, reqId })
    return reqId
}

const responseOf = (rig: HostRig, reqId: string) => rig.posted.find((m) => m.type === 'RESPONSE' && m.reqId === reqId)

type TurnState = { marker: string, char: string }

/** Stand-in plugin API whose database write takes its turn through the production `withWriteTurn`. */
function turnApi(name: string, state: TurnState, holds: Record<string, Held>) {
    return {
        setDatabase: (marker: string, holdKey?: string, char?: string) => withWriteTurn(name, async () => {
            if (holdKey) await holds[holdKey].promise
            state.marker = marker
            if (char !== undefined) state.char = char
        }),
        getDatabase: () => state.marker,
        // Three awaited hops: a lower bound of the permission lookups before the real setChar edits the character.
        setChar: async (char: string) => {
            await Promise.resolve()
            await Promise.resolve()
            await Promise.resolve()
            state.char = char
        },
    }
}

describe('same-plugin call gate', () => {
    beforeEach(() => {
        setPluginWriteYieldForTest({ yieldFn: () => new Promise<void>((resolve) => setTimeout(resolve, 0)), skip: () => false })
    })

    test('G1: a gated call is not invoked until its gate resolves; the gate is asked once per call; callbacks, aborts and releases are processed meanwhile', async () => {
        const wait = held()
        const seen: string[] = []
        let n = 0
        const ping = vi.fn(() => 'pong')
        const gate = vi.fn<CallGate>((type, method) => (type === 'CALL_ROOT' && method === 'ping' ? wait.promise : null))
        const rig = makeHostRig({
            make: () => makeRemote('r' + (++n)),
            ping,
            register: async (cb: () => Promise<string>) => { void cb().then((v) => { seen.push(v) }); return 'registered' },
        }, gate)
        const id = refIdOf(await rig.request({ type: 'CALL_ROOT', method: 'make', args: [] }))
        await rig.request({ type: 'CALL_ROOT', method: 'register', args: [{ __type: 'CALLBACK_REF', id: 'cb_g1' }] })
        const invoke = rig.posted.find((m) => m.type === 'INVOKE_CALLBACK') as { reqId: string }
        gate.mockClear()

        const pingId = await sendCall(rig, { type: 'CALL_ROOT', method: 'ping', args: [] })

        expect(gate).toHaveBeenCalledTimes(1)
        expect(gate).toHaveBeenCalledWith('CALL_ROOT', 'ping')
        expect(ping).not.toHaveBeenCalled()
        expect(responseOf(rig, pingId)).toBeUndefined()

        await rig.send({ type: 'CALLBACK_RETURN', reqId: invoke.reqId, result: 'cbv' })
        await rig.send({ type: 'ABORT_SIGNAL', abortId: 'ab_unused' })
        await rig.send({ type: 'RELEASE_INSTANCE', id })
        const afterRelease = await rig.request({ type: 'CALL_INSTANCE', id, method: 'ping', args: [] })
        expect(seen).toEqual(['cbv'])
        expect(afterRelease.error).toBe('Instance not found or released')
        expect(ping).not.toHaveBeenCalled()

        wait.open()
        await settleTimers()
        expect(ping).toHaveBeenCalledTimes(1)
        expect(responseOf(rig, pingId)?.result).toBe('pong')
    })

    test('G3a: a RELEASE_INSTANCE that arrives while a CALL_INSTANCE is gated does not stop that call', async () => {
        let armed = false
        const wait = held()
        const gate: CallGate = () => (armed ? wait.promise : null)
        const rig = makeHostRig({ make: () => makeRemote('r1') }, gate)
        const id = refIdOf(await rig.request({ type: 'CALL_ROOT', method: 'make', args: [] }))
        armed = true

        const callId = await sendCall(rig, { type: 'CALL_INSTANCE', id, method: 'ping', args: [] })
        await rig.send({ type: 'RELEASE_INSTANCE', id })
        expect(responseOf(rig, callId)).toBeUndefined()
        wait.open()
        await settleTimers()
        armed = false

        expect(responseOf(rig, callId)?.error).toBeUndefined()
        expect(responseOf(rig, callId)?.result).toBe('pong-r1')
        const later = await rig.request({ type: 'CALL_INSTANCE', id, method: 'ping', args: [] })
        expect(later.error).toBe('Instance not found or released')
    })

    test('G3b: a REMOTE_REF argument resolved in the arrival task survives a RELEASE_INSTANCE that arrives while the call is gated', async () => {
        let armed = false
        const wait = held()
        const gate: CallGate = () => (armed ? wait.promise : null)
        const rig = makeHostRig({
            make: () => makeRemote('r1'),
            take: (arg: Remote) => arg.tag,
        }, gate)
        const id = refIdOf(await rig.request({ type: 'CALL_ROOT', method: 'make', args: [] }))
        armed = true

        const callId = await sendCall(rig, { type: 'CALL_ROOT', method: 'take', args: [{ __type: 'REMOTE_REF', id }] })
        await rig.send({ type: 'RELEASE_INSTANCE', id })
        expect(responseOf(rig, callId)).toBeUndefined()
        wait.open()
        await settleTimers()

        expect(responseOf(rig, callId)?.error).toBeUndefined()
        expect(responseOf(rig, callId)?.result).toBe('r1')
    })

    test('G3c: an ABORT_SIGNAL that arrives while a call is gated reaches the signal the member receives', async () => {
        let armed = false
        const wait = held()
        const gate: CallGate = () => (armed ? wait.promise : null)
        const seen: boolean[] = []
        const rig = makeHostRig({
            watch: (opts: { signal: AbortSignal }) => { seen.push(opts.signal.aborted); return 'watched' },
        }, gate)
        armed = true

        const callId = await sendCall(rig, {
            type: 'CALL_ROOT',
            method: 'watch',
            args: [{ signal: { __type: 'ABORT_SIGNAL_REF', abortId: 'ab1', aborted: false } }],
        })
        await rig.send({ type: 'ABORT_SIGNAL', abortId: 'ab1' })
        expect(seen).toEqual([])
        wait.open()
        await settleTimers()

        expect(seen).toEqual([true])
        expect(responseOf(rig, callId)?.result).toBe('watched')
    })

    test('R7b: a plugin\'s second write is not gated and keeps its arrival place before another plugin\'s write', async () => {
        const state: TurnState = { marker: '', char: '' }
        const holds = { w1: held() }
        const p = makeHostRig(turnApi('P', state, holds), pluginCallGate('P'))
        const q = makeHostRig(turnApi('Q', state, holds), pluginCallGate('Q'))

        const w1 = await sendCall(p, { type: 'CALL_ROOT', method: 'setDatabase', args: ['w1', 'w1'] })
        const w2 = await sendCall(p, { type: 'CALL_ROOT', method: 'setDatabase', args: ['w2'] })
        const w3 = await sendCall(q, { type: 'CALL_ROOT', method: 'setDatabase', args: ['w3'] })
        holds.w1.open()
        await settleTimers()
        await settleTimers()

        expect(responseOf(p, w1)).toBeDefined()
        expect(responseOf(p, w2)).toBeDefined()
        expect(responseOf(q, w3)).toBeDefined()
        expect(state.marker).toBe('w3')
    })

    test('R8b: a plugin\'s read and its character edit wait for its latest write, not an earlier one', async () => {
        const state: TurnState = { marker: '', char: '' }
        const holds = { w1: held(), w2: held() }
        const rig = makeHostRig(turnApi('P', state, holds), pluginCallGate('P'))

        await sendCall(rig, { type: 'CALL_ROOT', method: 'setDatabase', args: ['m1', 'w1'] })
        await sendCall(rig, { type: 'CALL_ROOT', method: 'setDatabase', args: ['m2', 'w2', 'fromW2'] })
        const read = await sendCall(rig, { type: 'CALL_ROOT', method: 'getDatabase', args: [] })
        const edit = await sendCall(rig, { type: 'CALL_ROOT', method: 'setChar', args: ['edit'] })

        holds.w1.open()
        await settleTimers()
        expect(responseOf(rig, read)).toBeUndefined()
        expect(responseOf(rig, edit)).toBeUndefined()

        holds.w2.open()
        await settleTimers()
        await settleTimers()

        expect(responseOf(rig, read)?.result).toBe('m2')
        expect(responseOf(rig, edit)).toBeDefined()
        expect(state.char).toBe('edit')
    })

    test('R8c: a gated call released by a landing finishes before the write queued behind that landing starts', async () => {
        const state: TurnState = { marker: '', char: '' }
        const holds = { w1: held() }
        const rig = makeHostRig(turnApi('P', state, holds), pluginCallGate('P'))

        await sendCall(rig, { type: 'CALL_ROOT', method: 'setDatabase', args: ['m1', 'w1'] })
        await sendCall(rig, { type: 'CALL_ROOT', method: 'setChar', args: ['X'] })
        await sendCall(rig, { type: 'CALL_ROOT', method: 'setDatabase', args: ['m2', undefined, 'Y'] })
        holds.w1.open()
        await settleTimers()
        await settleTimers()

        expect(state.char).toBe('Y')
    })

    test('R12b: a plugin\'s earlier write landing does not release a call gated on its later write', async () => {
        const state: TurnState = { marker: '', char: '' }
        const holds = { w1: held(), w2: held() }
        const rig = makeHostRig(turnApi('P', state, holds), pluginCallGate('P'))

        const w1 = await sendCall(rig, { type: 'CALL_ROOT', method: 'setDatabase', args: ['m1', 'w1'] })
        await sendCall(rig, { type: 'CALL_ROOT', method: 'setDatabase', args: ['m2', 'w2'] })
        holds.w1.open()
        await settleTimers()
        expect(responseOf(rig, w1)).toBeDefined()

        const read = await sendCall(rig, { type: 'CALL_ROOT', method: 'getDatabase', args: [] })
        await settleTimers()
        expect(responseOf(rig, read)).toBeUndefined()

        holds.w2.open()
        await settleTimers()
        await settleTimers()
        expect(responseOf(rig, read)?.result).toBe('m2')
    })
})

//#endregion
//#region guest driver

// Captured at load so the injected spy still reaches the real clone after a test replaces the global.
const realStructuredClone = structuredClone
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as new (...args: string[]) => (...a: unknown[]) => Promise<void>

type GuestEvent = { kind: 'post', message: Msg } | { kind: 'ping', n: number }

/**
 * Injectable stand-ins for the guest's bound globals: a message channel whose messages are tasks run by the test, a
 * `structuredClone` spy, a mutable `document` and a `setTimeout` that never fires, so a timer-based yield stalls.
 */
type FakeEnv = {
    tasks: (() => void)[]
    cloneCalls: unknown[]
    clone: (value: unknown, options?: StructuredSerializeOptions) => unknown
    MessageChannel: new () => { port1: { onmessage: ((event: { data: unknown }) => void) | null }, port2: { postMessage: (data: unknown) => void } }
    document: { visibilityState: string }
    setTimeout: (fn: () => void, ms?: number) => number
    timerCalls: number
}

function makeFakeEnv(): FakeEnv {
    const env: FakeEnv = {
        tasks: [],
        cloneCalls: [],
        clone: (value, options) => {
            env.cloneCalls.push(value)
            return realStructuredClone(value, options)
        },
        MessageChannel: class {
            port1: { onmessage: ((event: { data: unknown }) => void) | null } = { onmessage: null }
            port2 = { postMessage: (data: unknown) => { env.tasks.push(() => { this.port1.onmessage?.({ data }) }) } }
        },
        document: { visibilityState: 'visible' },
        setTimeout: () => { env.timerCalls += 1; return 0 },
        timerCalls: 0,
    }
    return env
}

type Guest = {
    posted: Msg[]
    /** Transfer lists of `posted`, in step. */
    transfers: Transferable[][]
    events: GuestEvent[]
    risuai: Record<string, (...args: unknown[]) => Promise<any>>
    deliver: (data: Msg) => Promise<void>
    registered: { target: unknown, held: unknown }[]
    runCleanup: (id: string) => void
    microtasks: (() => void)[]
    flushMicrotasks: () => void
    env: FakeEnv
    /** Makes a post throw when the predicate returns true for its message. */
    failPost: (predicate: ((message: Msg) => boolean) | null) => void
    /** Runs one queued task, then lets the microtasks it started settle. */
    runTask: () => Promise<void>
    /** Runs queued tasks (including those they queue) until none is left. */
    runAll: () => Promise<void>
    /** Queues a task that only records a ping in `events`. */
    ping: () => void
    /** Lets microtasks settle without running any queued task. */
    settle: () => Promise<void>
}

function readGuestScript(): string {
    const host = new SandboxHost({})
    const container = document.createElement('div')
    document.body.appendChild(container)
    host.run(container, '')
    const srcdoc = (container.querySelector('iframe') as HTMLIFrameElement).srcdoc
    host.terminate()
    const start = srcdoc.indexOf('await (async function() {')
    const endMarker = 'Object.freeze(window.postMessage);'
    const end = srcdoc.indexOf(endMarker)
    expect(start).toBeGreaterThan(-1)
    expect(end).toBeGreaterThan(start)
    return srcdoc.slice(start, end + endMarker.length) + '\n})();'
}

type GuestOptions = {
    /**
     * Makes the fake registry record only the held values, so the test can observe garbage collection of a proxy; by
     * default it keeps the targets, which the registration assertions need.
     */
    collectable?: boolean
    /** Scheduler and fakes for the bound globals; shadows them as parameters unless `shadow` is false. */
    env?: FakeEnv
    shadow?: boolean
    /** Receives every posted message with its transfer list, e.g. to relay it over a real channel. */
    forward?: (message: Msg, transfer: Transferable[]) => void
}

async function startGuest(options: GuestOptions = {}): Promise<Guest> {
    const script = readGuestScript()
    const handlers: ((event: Msg) => Promise<void>)[] = []
    const posted: Msg[] = []
    const transfers: Transferable[][] = []
    const events: GuestEvent[] = []
    const registered: { target: unknown, held: unknown }[] = []
    const microtasks: (() => void)[] = []
    const env = options.env ?? makeFakeEnv()
    let failPredicate: ((message: Msg) => boolean) | null = null
    let pings = 0
    let cleanup: (held: unknown) => void = () => {}
    const parent = {
        postMessage: (message: Msg, _target?: string, transfer: Transferable[] = []) => {
            if (failPredicate?.(message)) throw new Error('post failed')
            posted.push(message)
            transfers.push(transfer)
            events.push({ kind: 'post', message })
            options.forward?.(message, transfer)
            const reply = (result: unknown) => queueMicrotask(() => {
                void deliver({ type: 'RESPONSE', reqId: message.reqId, result })
            })
            if (message.type === 'CALL_ROOT' && message.method === '_getPropertiesForInitialization') reply({ list: [] })
            if (message.type === 'CALL_ROOT' && message.method === '_getAliases') reply({})
        },
    }
    const fakeWindow: Record<string, unknown> = {
        parent,
        postMessage: () => {},
        addEventListener: (type: string, handler: (event: Msg) => Promise<void>) => {
            if (type === 'message') handlers.push(handler)
        },
    }
    class FakeFinalizationRegistry {
        constructor(callback: (held: unknown) => void) { cleanup = callback }
        register(target: unknown, held: unknown) {
            registered.push({ target: options.collectable ? undefined : target, held })
        }
    }
    const deliver = async (data: Msg) => {
        for (const handler of handlers) await handler({ source: parent, data, ports: [] })
    }
    const shadow = options.env !== undefined && options.shadow !== false
    const names = ['window', 'FinalizationRegistry', 'queueMicrotask', 'ImageBitmap']
    const run = new AsyncFunction(...names, ...(shadow ? ['structuredClone', 'MessageChannel', 'document', 'setTimeout'] : []), script)
    // The guest queues its own microtasks only for release flushes; the
    // initialization replies use the real queue.
    const realQueue = globalThis.queueMicrotask.bind(globalThis)
    let capture = false
    const fakeQueue = (fn: () => void) => {
        if (capture) microtasks.push(fn)
        else realQueue(fn)
    }
    const startup = run(fakeWindow, FakeFinalizationRegistry, fakeQueue, class {}, ...(shadow ? [env.clone, env.MessageChannel, env.document, env.setTimeout] : []))
    await startup
    capture = true
    const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
    const runTask = async () => {
        env.tasks.shift()?.()
        await settle()
    }
    return {
        posted,
        transfers,
        events,
        risuai: (fakeWindow.risuai as Guest['risuai']),
        deliver,
        registered,
        runCleanup: (id) => cleanup(id),
        microtasks,
        flushMicrotasks: () => { for (const fn of microtasks.splice(0)) fn() },
        env,
        failPost: (predicate) => { failPredicate = predicate },
        runTask,
        runAll: async () => {
            for (let guard = 0; env.tasks.length > 0; guard++) {
                if (guard > 10000) throw new Error('task loop did not end')
                await runTask()
            }
        },
        ping: () => {
            const n = ++pings
            env.tasks.push(() => { events.push({ kind: 'ping', n }) })
        },
        settle,
    }
}

/** Starts a guest request and answers it with a REMOTE_REF; returns the proxy. */
async function receiveProxy(guest: Guest, refId: string) {
    const pending = guest.risuai.makeThing()
    const request = [...guest.posted].reverse().find((m) => m.type === 'CALL_ROOT' && m.method === 'makeThing')!
    await guest.deliver({ type: 'RESPONSE', reqId: request.reqId, result: { __type: 'REMOTE_REF', id: refId } })
    return await pending as Record<string, (...args: unknown[]) => Promise<unknown>> & { release: () => void }
}

//#endregion

describe('guest bridge', () => {
    test('R7: a REMOTE_REF callback argument reaches the callback as a proxy that addresses the host instance', async () => {
        const guest = await startGuest()
        const received: unknown[] = []
        void guest.risuai.watch((...args: unknown[]) => { received.push(...args) }).catch(() => {})
        const request = guest.posted.find((m) => m.type === 'CALL_ROOT' && m.method === 'watch')!
        const callbackId = ((request.args as Msg[])[0] as { id: string }).id

        await guest.deliver({ type: 'INVOKE_CALLBACK', id: callbackId, reqId: 'cbr', args: [{ __type: 'REMOTE_REF', id: 'ref_1' }] })

        expect(received).toHaveLength(1)
        expect(received[0]).not.toHaveProperty('__type')
        void (received[0] as Record<string, () => Promise<unknown>>).getTarget().catch(() => {})
        const call = guest.posted.find((m) => m.type === 'CALL_INSTANCE')!
        expect(call.id).toBe('ref_1')
        expect(call.method).toBe('getTarget')
    })

    test('G-a: plain-data callback arguments reach the guest callback unchanged', async () => {
        const guest = await startGuest()
        const received: unknown[] = []
        void guest.risuai.watch((...args: unknown[]) => { received.push(...args) }).catch(() => {})
        const request = guest.posted.find((m) => m.type === 'CALL_ROOT' && m.method === 'watch')!
        const callbackId = ((request.args as Msg[])[0] as { id: string }).id

        await guest.deliver({ type: 'INVOKE_CALLBACK', id: callbackId, reqId: 'cbr', args: ['s', 5, { a: [1, 2] }] })

        expect(received).toEqual(['s', 5, { a: [1, 2] }])
    })

    test('R8: cleanups of several proxies in one tick send one batched RELEASE_INSTANCE; the registry holds ids, not proxies', async () => {
        const guest = await startGuest()
        const p1 = await receiveProxy(guest, 'ref_1')
        const p2 = await receiveProxy(guest, 'ref_2')

        expect(guest.registered).toHaveLength(2)
        expect(guest.registered.map((r) => r.held)).toEqual(['ref_1', 'ref_2'])
        expect(guest.registered[0].target).not.toBe(guest.registered[0].held)
        void p1; void p2

        guest.runCleanup('ref_1')
        guest.runCleanup('ref_2')
        expect(guest.microtasks).toHaveLength(1)
        guest.flushMicrotasks()

        const releases = guest.posted.filter((m) => m.type === 'RELEASE_INSTANCE')
        expect(releases).toHaveLength(1)
        expect(releases[0].ids).toEqual(['ref_1', 'ref_2'])
    })

    test('R8 companions: a cleanup of an unrelated id never releases a live proxy; explicit release sends a single id', async () => {
        const guest = await startGuest()
        const p1 = await receiveProxy(guest, 'ref_1')

        guest.runCleanup('ref_other')
        guest.flushMicrotasks()
        const batch = guest.posted.filter((m) => m.type === 'RELEASE_INSTANCE')
        expect(batch).toHaveLength(1)
        expect(batch[0].ids).toEqual(['ref_other'])

        p1.release()
        const explicit = guest.posted.filter((m) => m.type === 'RELEASE_INSTANCE').pop()!
        expect(explicit.id).toBe('ref_1')
        expect(explicit.ids).toBeUndefined()
    })

    // A WeakRef target stays alive until the end of the job that created or
    // read it, so each round yields to a macrotask before collecting.
    const collect = async (ref: WeakRef<object>) => {
        for (let round = 0; round < 20 && ref.deref() !== undefined; round++) {
            await new Promise((resolve) => setTimeout(resolve, 0))
            gc()
        }
    }
    const proxyWeakRef = async (guest: Guest, refId: string) => new WeakRef(await receiveProxy(guest, refId))
    const proxyWithMethod = async (guest: Guest, refId: string) => {
        const proxy = await receiveProxy(guest, refId)
        return { ref: new WeakRef(proxy), method: proxy.someMethod }
    }

    test('G-h: a guest proxy that nothing references is collectable', async () => {
        const guest = await startGuest({ collectable: true })
        const ref = await proxyWeakRef(guest, 'ref_h')

        await collect(ref)

        expect(ref.deref()).toBeUndefined()
    })

    test('G-i: a method extracted from a proxy keeps the proxy alive until the method is dropped', async () => {
        const guest = await startGuest({ collectable: true })
        let held: { ref: WeakRef<object>, method: (...args: unknown[]) => Promise<unknown> } | null = await proxyWithMethod(guest, 'ref_i')

        await collect(held.ref)
        expect(held.ref.deref()).toBeDefined()
        void held.method().catch(() => {})
        const call = guest.posted.find((m) => m.type === 'CALL_INSTANCE')!
        expect(call.id).toBe('ref_i')
        expect(call.method).toBe('someMethod')

        const ref = held.ref
        held = null
        await collect(ref)
        expect(ref.deref()).toBeUndefined()
    })

    test('G-b: a proxy passed as an argument is serialized back to its REMOTE_REF', async () => {
        const guest = await startGuest()
        const proxy = await receiveProxy(guest, 'ref_7')

        void guest.risuai.useThing(proxy).catch(() => {})

        const request = guest.posted.find((m) => m.type === 'CALL_ROOT' && m.method === 'useThing')!
        expect((request.args as Msg[])[0]).toEqual({ __type: 'REMOTE_REF', id: 'ref_7' })
    })
})

//#region guest chunked write

/**
 * Guest side of the chunked database write. Labels: R = regression reproducer (fails on the pre-change bridge), G =
 * guard. Most guards need a transfer in flight, which the pre-change bridge never starts, so they fail there at their
 * first transport assertion. Only T12, T15b and T18b also pass on the pre-change bridge, where their data is carried by a single
 * message; T2, T8b, T14, T15 and T16 first assert that a transfer exists, so they fail there. The single-message cases under T6 are compatibility guards that pass on both.
 * The guest runs with an injected task scheduler: a channel message, a ping and the test's own steps are separate
 * tasks, and the injected `setTimeout` never fires.
 */
describe('guest chunked write', () => {
    const PIECE = 1024 * 1024
    const KINDS = ['CHUNK_BEGIN', 'CHUNK_PIECE', 'CHUNK_END', 'CHUNK_ABORT']

    type Db = { meta: { title: string }, list: { id: string, text: string }[], [key: string]: unknown }

    const makeDb = (count = 60): Db => ({
        meta: { title: 'library' },
        list: Array.from({ length: count }, (_, i) => ({ id: 'c' + i, text: 'x'.repeat(100_000) })),
    })

    const types = (guest: Guest, from = 0) => guest.posted.slice(from).map((m) => m.type as string)
    const indexOfType = (guest: Guest, type: string, method?: string) =>
        guest.posted.findIndex((m) => m.type === type && (method === undefined || m.method === method))
    const encoded = (message: Msg) => JSON.stringify(message).length

    /** Starts a guest on the injected scheduler; `start` is the number of messages the bridge itself posted. */
    async function scheduled() {
        const env = makeFakeEnv()
        const guest = await startGuest({ env })
        return { guest, env, start: guest.posted.length }
    }

    /** Replays the guest's posts to a real host and returns what its `setDatabase` received. */
    async function landOnHost(guest: Guest, from: number) {
        const received: unknown[] = []
        const rig = makeHostRig({ setDatabase: (arg: unknown) => { received.push(arg) } })
        for (const message of guest.posted.slice(from)) await rig.send(message)
        return received
    }

    test('T1 (R): a write over the threshold starts with CHUNK_BEGIN and no message carries the whole argument', async () => {
        const { guest, start } = await scheduled()
        const db = makeDb(60)

        void guest.risuai.setDatabase(db).catch(() => {})
        await guest.runAll()

        const posts = guest.posted.slice(start)
        expect(posts[0].type).toBe('CHUNK_BEGIN')
        expect(Math.max(...posts.map(encoded))).toBeLessThan(2 * PIECE)
        expect(posts.some((m) => m.type === 'CALL_ROOT' && m.method === 'setDatabase')).toBe(false)
        expect(posts[posts.length - 1].type).toBe('CHUNK_END')
    })

    test('T1p (R): pieces post one per task turn, never in a burst and never through a timer', async () => {
        const { guest, env, start } = await scheduled()

        void guest.risuai.setDatabase(makeDb(60)).catch(() => {})
        expect(types(guest, start)).toEqual(['CHUNK_BEGIN'])
        // A fresh ping before every task: a piece posted in the same task as its predecessor has no ping between.
        for (let guard = 0; guard < 200 && !guest.posted.some((m) => m.type === 'CHUNK_END'); guard++) {
            guest.ping()
            await guest.runTask()
        }
        await guest.runAll()

        const log = guest.events.slice(guest.events.findIndex((e) => e.kind === 'post' && e.message.type === 'CHUNK_BEGIN'))
        const pieceIndexes = log.flatMap((e, i) => (e.kind === 'post' && e.message.type === 'CHUNK_PIECE' ? [i] : []))
        expect(pieceIndexes.length).toBeGreaterThanOrEqual(3)
        for (let k = 1; k < pieceIndexes.length; k++) {
            const between = log.slice(pieceIndexes[k - 1] + 1, pieceIndexes[k])
            expect(between.some((e) => e.kind === 'ping')).toBe(true)
        }
        expect(env.timerCalls).toBe(0)
    })

    test('T2 (G, compatibility guard of the chunked path, fails on base because no transfer starts there): the host receives a value equal to what a single message carries: key order, own __proto__, undefined, Date, integer-like key, shared objects inside one element', async () => {
        const { guest, start } = await scheduled()
        const db: Record<string, unknown> = {}
        const stamp = new Date(1_700_000_000_000)
        db.b = 'second'
        db['7'] = 'seven'
        db.list = Array.from({ length: 60 }, (_, i) => {
            const shared = { s: i }
            return { id: 'c' + i, text: 'x'.repeat(100_000), a: shared, b: shared, at: new Date(stamp.getTime() + i) }
        })
        Object.defineProperty(db, '__proto__', { value: { own: true }, enumerable: true, configurable: true, writable: true })
        db.u = undefined
        db.d = stamp
        const expected = structuredClone(db)

        void guest.risuai.setDatabase(db).catch(() => {})
        await guest.runAll()
        expect(guest.posted[start].type).toBe('CHUNK_BEGIN')
        expect(types(guest, start)).toContain('CHUNK_END')
        const [out] = await landOnHost(guest, start) as Record<string, any>[]

        expect(Reflect.ownKeys(out)).toEqual(Reflect.ownKeys(expected))
        expect(Object.getOwnPropertyDescriptor(out, '__proto__')?.value).toEqual({ own: true })
        expect(Object.getPrototypeOf(out)).toBe(Object.prototype)
        expect(Object.prototype.hasOwnProperty.call(out, 'u')).toBe(true)
        expect(out.d).toBeInstanceOf(Date)
        expect(out.d.getTime()).toBe(stamp.getTime())
        expect(out.list).toHaveLength(60)
        expect(out.list[3].a).toBe(out.list[3].b)
        expect(out.list[3].at).toBeInstanceOf(Date)
        expect(out.list[3].a.s).toBe(3)
        expect(out).toEqual(expected)
    })

    test('T4 (G): later reads and edits of the same plugin arrive after END', async () => {
        const { guest, start } = await scheduled()

        void guest.risuai.setDatabase(makeDb(60)).catch(() => {})
        void guest.risuai.getDatabase().catch(() => {})
        void guest.risuai.setChar('c').catch(() => {})
        expect(types(guest, start)).toEqual(['CHUNK_BEGIN'])
        await guest.runAll()

        const end = indexOfType(guest, 'CHUNK_END')
        expect(end).toBeGreaterThan(-1)
        expect(indexOfType(guest, 'CALL_ROOT', 'getDatabase')).toBeGreaterThan(end)
        expect(indexOfType(guest, 'CALL_ROOT', 'setChar')).toBeGreaterThan(indexOfType(guest, 'CALL_ROOT', 'getDatabase'))
        const lastPiece = guest.posted.map((m) => m.type).lastIndexOf('CHUNK_PIECE')
        expect(end).toBeGreaterThan(lastPiece)
    })

    describe('T6: writes that take the single-message path unchanged', () => {
        const variants: [string, (db: Db) => void][] = [
            ['typed array', (db) => { (db.list[3] as Record<string, unknown>).t = new Uint8Array(4) }],
            ['Map', (db) => { (db.list[3] as Record<string, unknown>).m = new Map() }],
            ['Set', (db) => { (db.list[3] as Record<string, unknown>).m = new Set() }],
            ['sparse top-level array', (db) => { db.holes = [1, , 3] }],
            ['top-level array with a hole and an extra property', (db) => { const a = [1, , 3] as unknown[] & { x?: number }; a.x = 1; db.holey = a }],
            ['top-level array with an extra property', (db) => { const a = [1, 2] as unknown[] & { x?: number }; a.x = 1; db.extra = a }],
            ['class instance', (db) => { (db.list[3] as Record<string, unknown>).k = new (class Box {})() }],
            ['function', (db) => { (db.list[3] as Record<string, unknown>).f = () => 1 }],
            ['symbol', (db) => { (db.list[3] as Record<string, unknown>).y = Symbol('s') }],
            ['Error', (db) => { (db.list[3] as Record<string, unknown>).e = new Error('x') }],
            ['cross-element alias', (db) => { (db.list[5] as Record<string, unknown>).peer = db.list[2] }],
            ['element refers to a non-split top-level value (N1)', (db) => { (db.list[3] as Record<string, unknown>).meta = db.meta }],
            ['non-split value refers to an element', (db) => { db.pick = db.list[4] }],
            ['one array under two keys (T6b)', (db) => { db.list2 = db.list }],
            ['one array of primitives under two keys (T6b)', (db) => { db.names = ['a', 'b']; db.names2 = db.names }],
            ['element refers to an array of primitives (T6a)', (db) => { db.names = ['a', 'b']; (db.list[3] as Record<string, unknown>).names = db.names }],
            ['same element twice in a split array (T6c)', (db) => { db.list.push(db.list[0]) }],
            ['shared Date across elements', (db) => { const d = new Date(5); (db.list[1] as Record<string, unknown>).d = d; (db.list[8] as Record<string, unknown>).d = d }],
            ['non-split total over one piece (T6d)', (db) => { db.blob = 'z'.repeat(PIECE + 1) }],
            ['no top-level array', (db) => { db.single = { items: db.list }; db.list = 'gone' as unknown as Db['list'] }],
        ]

        test.each(variants)('%s', async (_name, mutate) => {
            const { guest, env, start } = await scheduled()
            const db = makeDb(60)
            mutate(db)

            void guest.risuai.setDatabase(db).catch(() => {})
            await guest.runAll()

            const posts = guest.posted.slice(start)
            expect(posts).toHaveLength(1)
            expect(posts[0].type).toBe('CALL_ROOT')
            expect(posts[0].method).toBe('setDatabase')
            expect((posts[0].args as unknown[])[0]).toBe(db)
            expect(env.cloneCalls).toHaveLength(0)
            expect(env.tasks).toHaveLength(0)
        })

        // The single-message path walks the cycle in collectTransferables and overflows the stack; the planner must hand
        // such a write to it untouched rather than chunk it, whether the cycle runs through the root, a split array, one
        // element or one non-split value.
        test.each([
            ['an element refers to the root (T6a)', (db: Db) => { (db.list[3] as Record<string, unknown>).root = db }],
            ['an element refers to a split array (T6a)', (db: Db) => { (db.list[3] as Record<string, unknown>).all = db.list }],
            ['an element refers to itself (F1)', (db: Db) => { const el = db.list[3] as Record<string, unknown>; el.self = el }],
            ['a nested object of an element refers back to the element (F1)', (db: Db) => { const el = db.list[3] as Record<string, unknown>; el.inner = { up: el } }],
            ['a non-split value refers to itself (F1)', (db: Db) => { (db.meta as Record<string, unknown>).self = db.meta }],
        ])('%s', async (_name, mutate) => {
            const { guest, env, start } = await scheduled()
            const db = makeDb(60)
            mutate(db)

            await expect(guest.risuai.setDatabase(db)).rejects.toBeInstanceOf(RangeError)

            expect(guest.posted.slice(start)).toEqual([])
            expect(types(guest, start).some((t) => KINDS.includes(t))).toBe(false)
            expect(env.cloneCalls).toHaveLength(0)
            expect(env.tasks).toHaveLength(0)
        })

        test('a write under the threshold and a write of another method are posted as one message', async () => {
            const { guest, env, start } = await scheduled()
            const small = { list: [{ id: 'a', text: 'x' }] }
            const big = makeDb(60)

            void guest.risuai.setDatabase(small).catch(() => {})
            void guest.risuai.setDatabaseLite(small).catch(() => {})
            void guest.risuai.otherWrite(big).catch(() => {})
            void guest.risuai.setDatabase(big, 2).catch(() => {})
            await guest.runAll()

            expect(types(guest, start)).toEqual(['CALL_ROOT', 'CALL_ROOT', 'CALL_ROOT', 'CALL_ROOT'])
            expect(env.cloneCalls).toHaveLength(0)
        })

        test('an eligible setDatabaseLite write is chunked with its own method', async () => {
            const { guest, start } = await scheduled()

            void guest.risuai.setDatabaseLite(makeDb(60)).catch(() => {})
            await guest.runAll()

            expect(guest.posted[start].type).toBe('CHUNK_BEGIN')
            expect(guest.posted[start].method).toBe('setDatabaseLite')
        })
    })

    test('T6n (G): a write a getter makes while the bridge is idle is posted before BEGIN without a clone; the getter is read twice', async () => {
        const { guest, env, start } = await scheduled()
        const db = makeDb(60)
        let reads = 0
        let clonesAtNestedPost = -1
        Object.defineProperty(db.list[10], 'probe', {
            enumerable: true,
            get() {
                reads += 1
                void guest.risuai.setDatabase({ nested: reads }).catch(() => {})
                if (clonesAtNestedPost < 0) clonesAtNestedPost = env.cloneCalls.length
                return 'p'
            },
        })

        void guest.risuai.setDatabase(db).catch(() => {})

        const nested = guest.posted.slice(start).filter((m) => m.type === 'CALL_ROOT' && m.method === 'setDatabase')
        expect(clonesAtNestedPost).toBe(0)
        expect(nested.length).toBe(2)
        expect(reads).toBe(2)
        expect(types(guest, start).filter((t) => t === 'CHUNK_BEGIN')).toHaveLength(1)
        expect(guest.posted.slice(start).findIndex((m) => m.type === 'CHUNK_BEGIN')).toBe(2)
    })

    test('T7 (G): the write is a call-time snapshot; edits after the call never reach the host', async () => {
        const { guest, start } = await scheduled()
        const db = makeDb(60)
        const expected = structuredClone(db)

        void guest.risuai.setDatabase(db).catch(() => {})
        db.list[0].text = 'mutated'
        db.list.push({ id: 'late', text: 'late' })
        db.meta.title = 'changed'
        await guest.runAll()
        const [out] = await landOnHost(guest, start)

        expect(out).toEqual(expected)
    })

    test('T7b (G): a call queued behind the transfer is a call-time snapshot too, not a reference', async () => {
        const { guest, start } = await scheduled()
        const arg = { v: 1, nested: { w: 1 } }

        void guest.risuai.setDatabase(makeDb(60)).catch(() => {})
        void guest.risuai.other(arg).catch(() => {})
        arg.v = 2
        arg.nested.w = 2
        await guest.runAll()

        const call = guest.posted.slice(start).find((m) => m.type === 'CALL_ROOT' && m.method === 'other')!
        const sent = (call.args as Record<string, any>[])[0]
        expect(sent).toEqual({ v: 1, nested: { w: 1 } })
        expect(sent).not.toBe(arg)
    })

    test('T8 (G): a nested Proxy rejects the write as a single message would, and nothing is posted', async () => {
        const { guest, start } = await scheduled()
        const db = makeDb(60)
        ;(db.list[4] as Record<string, unknown>).p = new Proxy({}, {})

        const result = guest.risuai.setDatabase(db)
        await expect(result).rejects.toMatchObject({ name: 'DataCloneError' })

        expect(guest.posted.slice(start)).toEqual([])
        expect(guest.env.tasks).toHaveLength(0)

        // The failed preparation leaves the planner usable: the next valid large write is chunked again.
        void guest.risuai.setDatabase(makeDb(60)).catch(() => {})
        expect(guest.posted[start].type).toBe('CHUNK_BEGIN')
    })

    test('T21 (G): an error RESPONSE that arrives with the last piece stops END', async () => {
        const env = makeFakeEnv()
        let pieces = -1
        let refuse: ((reqId: unknown) => void) | null = null
        const guest = await startGuest({
            env,
            // Runs inside the post of the last piece, so the refusal lands between that piece and END.
            forward: (message) => {
                if (message.type === 'CHUNK_BEGIN') pieces = message.pieces as number
                if (message.type === 'CHUNK_PIECE' && message.seq === pieces - 1) refuse?.(message.reqId)
            },
        })
        refuse = (reqId) => { void guest.deliver({ type: 'RESPONSE', reqId, error: 'refused' }) }
        const start = guest.posted.length

        const rejected = expect(guest.risuai.setDatabase(makeDb(60))).rejects.toThrow('refused')
        await guest.runAll()
        await rejected

        expect(types(guest, start)).toContain('CHUNK_PIECE')
        expect(types(guest, start)).not.toContain('CHUNK_END')
    })

    test('T8b (G, compatibility guard of the chunked path, fails on base because no transfer starts there, MC-4321): a top-level Proxy over the threshold writes the values its traps report', async () => {
        const { guest, start } = await scheduled()
        const db = makeDb(60)
        const root = new Proxy(db, {
            get: (target, key, receiver) => (key === 'meta' ? { title: 'trapped root' } : Reflect.get(target, key, receiver)),
        })
        const list = new Proxy(db.list, {
            get: (target, key, receiver) => (key === '0' ? { id: 'trapped', text: 't' } : Reflect.get(target, key, receiver)),
        })

        void guest.risuai.setDatabase(root).catch(() => {})
        await guest.runAll()
        expect(guest.posted[start].type).toBe('CHUNK_BEGIN')
        const [out] = await landOnHost(guest, start) as Db[]
        expect(out.meta).toEqual({ title: 'trapped root' })

        const second = guest.posted.length
        void guest.risuai.setDatabase({ list, tail: 'x' }).catch(() => {})
        await guest.runAll()
        expect(guest.posted[second].type).toBe('CHUNK_BEGIN')
        const [out2] = await landOnHost(guest, second) as Db[]
        expect(out2.list[0]).toEqual({ id: 'trapped', text: 't' })
        expect(out2.list).toHaveLength(60)
    })

    test('T9 (G): a hidden page posts BEGIN, every piece and END at once, with no task turn', async () => {
        const { guest, env, start } = await scheduled()
        env.document.visibilityState = 'hidden'

        void guest.risuai.setDatabase(makeDb(60)).catch(() => {})

        const posts = types(guest, start)
        expect(posts[0]).toBe('CHUNK_BEGIN')
        expect(posts[posts.length - 1]).toBe('CHUNK_END')
        expect(posts.filter((t) => t === 'CHUNK_PIECE').length).toBeGreaterThanOrEqual(3)
        expect(env.tasks).toHaveLength(0)
    })

    test('T9b (G): a page that becomes hidden mid-transfer posts the rest when the pending turn arrives', async () => {
        const { guest, env, start } = await scheduled()

        void guest.risuai.setDatabase(makeDb(60)).catch(() => {})
        await guest.runTask()
        expect(types(guest, start)).toEqual(['CHUNK_BEGIN', 'CHUNK_PIECE'])
        env.document.visibilityState = 'hidden'
        await guest.runTask()

        const posts = types(guest, start)
        expect(posts[posts.length - 1]).toBe('CHUNK_END')
        expect(env.tasks).toHaveLength(0)
    })

    test('T10 (G): a post that fails mid-transfer aborts it, rejects the write and still posts what was queued', async () => {
        const { guest, start } = await scheduled()
        guest.failPost((m) => m.type === 'CHUNK_PIECE' && m.seq === 1)

        const write = guest.risuai.setDatabase(makeDb(60))
        void guest.risuai.after().catch(() => {})
        const rejected = expect(write).rejects.toThrow('post failed')
        await guest.runAll()
        await rejected

        const posts = types(guest, start)
        expect(posts.slice(0, 3)).toEqual(['CHUNK_BEGIN', 'CHUNK_PIECE', 'CHUNK_ABORT'])
        expect(posts).not.toContain('CHUNK_END')
        expect(posts[3]).toBe('CALL_ROOT')
        expect(guest.posted[start + 3].method).toBe('after')
    })

    test('T11 (G): two writes never interleave on the wire', async () => {
        const { guest, start } = await scheduled()

        void guest.risuai.setDatabase(makeDb(60)).catch(() => {})
        void guest.risuai.setDatabase(makeDb(60)).catch(() => {})
        await guest.runAll()

        const posts = types(guest, start)
        const firstEnd = posts.indexOf('CHUNK_END')
        const secondBegin = posts.indexOf('CHUNK_BEGIN', 1)
        expect(secondBegin).toBe(firstEnd + 1)
        expect(posts.filter((t) => t === 'CHUNK_BEGIN')).toHaveLength(2)
        expect(posts.filter((t) => t === 'CHUNK_END')).toHaveLength(2)
        const wire = guest.posted.slice(start).filter((m) => KINDS.includes(m.type as string))
        expect(new Set(wire.slice(0, firstEnd + 1).map((m) => m.reqId)).size).toBe(1)
        expect(new Set(wire.slice(firstEnd + 1).map((m) => m.reqId)).size).toBe(1)
    })

    test('T11b (G): a call a getter makes while the second write is prepared follows END of the first and precedes BEGIN of the second', async () => {
        const { guest, start } = await scheduled()
        const second = makeDb(60)
        let fired = false
        Object.defineProperty(second.list[7], 'probe', {
            enumerable: true,
            get() {
                if (!fired) {
                    fired = true
                    void guest.risuai.setChar('nested').catch(() => {})
                }
                return 'p'
            },
        })

        void guest.risuai.setDatabase(makeDb(60)).catch(() => {})
        void guest.risuai.setDatabase(second).catch(() => {})
        await guest.runAll()

        const posts = guest.posted.slice(start).map((m) => (m.type === 'CALL_ROOT' ? 'CALL:' + m.method : (m.type as string)))
        const firstEnd = posts.indexOf('CHUNK_END')
        expect(posts[firstEnd + 1]).toBe('CALL:setChar')
        expect(posts[firstEnd + 2]).toBe('CHUNK_BEGIN')
    })

    test('T12 (G, compatibility guard, also passes on base): after END and the drain the next message is posted synchronously, with no clone', async () => {
        const { guest, env } = await scheduled()

        void guest.risuai.setDatabase(makeDb(60)).catch(() => {})
        await guest.runAll()
        const clones = env.cloneCalls.length
        const posted = guest.posted.length
        void guest.risuai.later().catch(() => {})

        expect(guest.posted.length).toBe(posted + 1)
        expect(guest.posted[posted].method).toBe('later')
        expect(env.cloneCalls).toHaveLength(clones)
    })

    test('T13 (G): a CALL_INSTANCE queued behind the transfer is followed by the release, and the host still finds the instance', async () => {
        const { guest } = await scheduled()
        const proxy = await receiveProxy(guest, 'ref_13')
        const from = guest.posted.length

        void guest.risuai.setDatabase(makeDb(60)).catch(() => {})
        void proxy.work().catch(() => {})
        proxy.release()
        guest.runCleanup('ref_cleanup')
        guest.flushMicrotasks()
        await guest.runAll()

        const posts = guest.posted.slice(from).map((m) => m.type as string)
        const end = posts.indexOf('CHUNK_END')
        const call = posts.indexOf('CALL_INSTANCE')
        expect(end).toBeGreaterThan(-1)
        expect(call).toBeGreaterThan(end)
        expect(posts.indexOf('RELEASE_INSTANCE')).toBeGreaterThan(call)
        expect(posts.lastIndexOf('RELEASE_INSTANCE')).toBeGreaterThan(call)

        const working: string[] = []
        const rig = makeHostRig({ make: () => ({ __classType: 'REMOTE_REQUIRED', work: () => { working.push('ok'); return 1 } }) })
        const ref = refIdOf(await rig.request({ type: 'CALL_ROOT', method: 'make', args: [] }))
        for (const message of guest.posted.slice(from)) {
            if (message.type === 'CALL_INSTANCE') await rig.send({ ...message, id: ref })
            else if (message.type === 'RELEASE_INSTANCE' && message.id) await rig.send({ ...message, id: ref })
        }
        expect(working).toEqual(['ok'])
    })

    test('T14 (G, compatibility guard of the chunked path, fails on base because no transfer starts there): an AbortSignal call queued behind the transfer is followed by its ABORT, and the host aborts the controller', async () => {
        const { guest, start } = await scheduled()
        const controller = new AbortController()

        void guest.risuai.setDatabase(makeDb(60)).catch(() => {})
        void guest.risuai.watch({ signal: controller.signal }).catch(() => {})
        controller.abort()
        await guest.runAll()

        const call = indexOfType(guest, 'CALL_ROOT', 'watch')
        const abort = indexOfType(guest, 'ABORT_SIGNAL')
        expect(guest.posted[start].type).toBe('CHUNK_BEGIN')
        expect(indexOfType(guest, 'CHUNK_END')).toBeGreaterThan(-1)
        expect(call).toBeGreaterThan(indexOfType(guest, 'CHUNK_END'))
        expect(abort).toBeGreaterThan(call)

        // The signal was already aborted when serialized only if the abort came first; here it was live.
        // The call stays in flight, as an abortable request does, so its controller is still registered.
        const signals: AbortSignal[] = []
        const rig = makeHostRig({ watch: (opts: { signal: AbortSignal }) => { signals.push(opts.signal); return new Promise(() => {}) } })
        for (const message of guest.posted.slice(start)) {
            if (message.type === 'CALL_ROOT' && message.method === 'watch') await rig.send(message)
            if (message.type === 'ABORT_SIGNAL') await rig.send(message)
        }
        expect(signals).toHaveLength(1)
        expect(signals[0].aborted).toBe(true)
    })

    describe('with real channels', () => {
        type Received = { data: Msg, ports: unknown[] }

        function relay() {
            const channel = new MessageChannel()
            const received: Received[] = []
            channel.port2.onmessage = (event: MessageEvent) => {
                received.push({ data: event.data as Msg, ports: [...(event.ports ?? [])] })
            }
            const waitFor = async (predicate: () => boolean) => {
                for (let i = 0; i < 400 && !predicate(); i++) await new Promise((resolve) => setTimeout(resolve, 5))
                expect(predicate()).toBe(true)
            }
            return { channel, received, waitFor, close: () => { channel.port1.close(); channel.port2.close() } }
        }

        const callbackIdOf = (guest: Guest, method: string) => {
            const request = guest.posted.find((m) => m.type === 'CALL_ROOT' && m.method === method)!
            return ((request.args as Msg[])[0] as { id: string }).id
        }

        test('T15 (G, compatibility guard of the chunked path, fails on base because no transfer starts there): a callback that returns a ReadableStream during a transfer sends CALLBACK_RETURN after END with its port in the transfer list, and the stream pulls', async () => {
            const r = relay()
            try {
                const guest = await startGuest({ forward: (message, transfer) => r.channel.port1.postMessage(message, transfer) })
                void guest.risuai.watch(() => new ReadableStream({
                    start(controller) { controller.enqueue('chunk'); controller.close() },
                })).catch(() => {})
                const id = callbackIdOf(guest, 'watch')

                void guest.risuai.setDatabase(makeDb(60)).catch(() => {})
                await guest.deliver({ type: 'INVOKE_CALLBACK', id, reqId: 'cb15', args: [] })
                await r.waitFor(() => r.received.some((m) => m.data.type === 'CALLBACK_RETURN'))

                const order = r.received.map((m) => m.data.type as string)
                expect(order).toContain('CHUNK_BEGIN')
                expect(order).toContain('CHUNK_END')
                expect(order.indexOf('CALLBACK_RETURN')).toBeGreaterThan(order.indexOf('CHUNK_END'))
                const returned = r.received.find((m) => m.data.type === 'CALLBACK_RETURN')!
                expect(returned.ports).toHaveLength(1)
                const port = returned.ports[0] as MessagePort
                const chunks: unknown[] = []
                port.onmessage = (event: MessageEvent) => { chunks.push(event.data) }
                port.postMessage({ pull: true })
                await r.waitFor(() => chunks.length > 0)
                expect(chunks[0]).toEqual({ done: false, value: 'chunk' })
                port.close()
            } finally {
                r.close()
            }
        })

        test('T15b (G, compatibility guard, also passes on base): an ArrayBuffer returned during a transfer is detached at once, as a direct post would, and its bytes arrive intact', async () => {
            const r = relay()
            try {
                const guest = await startGuest({ forward: (message, transfer) => r.channel.port1.postMessage(message, transfer) })
                const bytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])
                const buffer = bytes.buffer
                void guest.risuai.watch(() => ({ buf: buffer })).catch(() => {})
                const id = callbackIdOf(guest, 'watch')

                void guest.risuai.setDatabase(makeDb(60)).catch(() => {})
                await guest.deliver({ type: 'INVOKE_CALLBACK', id, reqId: 'cb15b', args: [] })
                expect(buffer.byteLength).toBe(0)
                await r.waitFor(() => r.received.some((m) => m.data.type === 'CALLBACK_RETURN'))

                const returned = r.received.find((m) => m.data.type === 'CALLBACK_RETURN')!
                const result = returned.data.result as { buf: ArrayBuffer }
                expect([...new Uint8Array(result.buf)]).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
            } finally {
                r.close()
            }
        })

        test('N2 (G): a call made from inside a late-failure handler queues at the tail, behind entries already queued', async () => {
            const r = relay()
            try {
                const guest = await startGuest({ forward: (message, transfer) => r.channel.port1.postMessage(message, transfer) })
                let cancelled = false
                void guest.risuai.watch(() => new ReadableStream({
                    pull() {},
                    cancel() {
                        cancelled = true
                        void guest.risuai.fromCancel().catch(() => {})
                    },
                })).catch(() => {})
                const id = callbackIdOf(guest, 'watch')
                guest.failPost((m) => m.type === 'CALLBACK_RETURN' && m.result !== undefined)

                void guest.risuai.setDatabase(makeDb(60)).catch(() => {})
                await guest.deliver({ type: 'INVOKE_CALLBACK', id, reqId: 'cbn2', args: [] })
                void guest.risuai.queuedBefore().catch(() => {})
                await r.waitFor(() => r.received.some((m) => m.data.method === 'fromCancel'))
                await r.waitFor(() => r.received.some((m) => m.data.type === 'CALLBACK_RETURN' && m.data.error !== undefined))

                const order = r.received.map((m) => (m.data.type === 'CALL_ROOT' ? 'CALL:' + m.data.method : (m.data.type as string)))
                expect(cancelled).toBe(true)
                expect(order.indexOf('CALL:queuedBefore')).toBeGreaterThan(order.indexOf('CHUNK_END'))
                expect(order.indexOf('CALL:fromCancel')).toBeGreaterThan(order.indexOf('CALL:queuedBefore'))
            } finally {
                r.close()
            }
        })
    })

    test('T16 (G, compatibility guard of the chunked path, fails on base because no transfer starts there): EXECUTE_CODE during a transfer answers after END and after the calls the code made', async () => {
        const { guest, start } = await scheduled()

        void guest.risuai.setDatabase(makeDb(60)).catch(() => {})
        await guest.deliver({ type: 'EXECUTE_CODE', reqId: 'exec16', code: 'void window.risuai.getDatabase(); return 1' })
        await guest.runAll()

        const order = guest.posted.slice(start).map((m) => (m.type === 'CALL_ROOT' ? 'CALL:' + m.method : (m.type as string)))
        const end = order.indexOf('CHUNK_END')
        expect(order[0]).toBe('CHUNK_BEGIN')
        expect(end).toBeGreaterThan(-1)
        expect(order.indexOf('CALL:getDatabase')).toBeGreaterThan(end)
        expect(order.indexOf('EXEC_RESULT')).toBeGreaterThan(order.indexOf('CALL:getDatabase'))
    })

    test('T17 (G): an argument that cannot be cloned fails at the call while a transfer pumps, and the rest is unharmed', async () => {
        const { guest, start } = await scheduled()

        void guest.risuai.setDatabase(makeDb(60)).catch(() => {})
        const bad = guest.risuai.other({ f: () => 1 })
        await expect(bad).rejects.toMatchObject({ name: 'DataCloneError' })
        void guest.risuai.good().catch(() => {})
        await guest.runAll()

        const order = guest.posted.slice(start).map((m) => (m.type === 'CALL_ROOT' ? 'CALL:' + m.method : (m.type as string)))
        expect(order).not.toContain('CALL:other')
        expect(order).toContain('CALL:good')
    })

    test('T17b (G): a callback result that cannot be cloned answers with the error CALLBACK_RETURN, at the tail', async () => {
        const { guest, start } = await scheduled()
        void guest.risuai.watch(() => ({ f: () => 1 })).catch(() => {})
        const request = guest.posted.find((m) => m.type === 'CALL_ROOT' && m.method === 'watch')!
        const id = ((request.args as Msg[])[0] as { id: string }).id

        void guest.risuai.setDatabase(makeDb(60)).catch(() => {})
        await guest.deliver({ type: 'INVOKE_CALLBACK', id, reqId: 'cb17', args: [] })
        await guest.runAll()

        const returned = guest.posted.slice(start).filter((m) => m.type === 'CALLBACK_RETURN')
        expect(returned).toHaveLength(1)
        expect(String(returned[0].error)).toContain('Failed to post message to parent')
        expect(indexOfType(guest, 'CALLBACK_RETURN')).toBeGreaterThan(indexOfType(guest, 'CHUNK_END'))
    })

    test('T18 (G): a post that throws for one queued entry rejects that call and the later entries still post', async () => {
        const { guest, start } = await scheduled()

        void guest.risuai.setDatabase(makeDb(60)).catch(() => {})
        const a = guest.risuai.first()
        const b = guest.risuai.second()
        const c = guest.risuai.third()
        void c.catch(() => {})
        guest.failPost((m) => m.type === 'CALL_ROOT' && m.method === 'second')
        const rejected = expect(b).rejects.toThrow('post failed')
        void a.catch(() => {})
        await guest.runAll()
        await rejected

        const methods = guest.posted.slice(start).filter((m) => m.type === 'CALL_ROOT').map((m) => m.method)
        expect(methods).toEqual(['first', 'third'])
        expect(types(guest, start)).toContain('CHUNK_END')
    })

    test('T18b (G, compatibility guard, also passes on base): a callback return that fails after queueing sends the error return', async () => {
        const { guest, start } = await scheduled()
        void guest.risuai.watch(() => 'value').catch(() => {})
        const request = guest.posted.find((m) => m.type === 'CALL_ROOT' && m.method === 'watch')!
        const id = ((request.args as Msg[])[0] as { id: string }).id
        guest.failPost((m) => m.type === 'CALLBACK_RETURN' && m.result === 'value')

        void guest.risuai.setDatabase(makeDb(60)).catch(() => {})
        await guest.deliver({ type: 'INVOKE_CALLBACK', id, reqId: 'cb18', args: [] })
        await guest.runAll()

        const returned = guest.posted.slice(start).filter((m) => m.type === 'CALLBACK_RETURN')
        expect(returned).toHaveLength(1)
        expect(String(returned[0].error)).toContain('post failed')
    })

    test('T19 (G): an error RESPONSE to BEGIN stops the pieces and END, and the next queued entry posts', async () => {
        const { guest, start } = await scheduled()

        const write = guest.risuai.setDatabase(makeDb(60))
        void guest.risuai.after().catch(() => {})
        const rejected = expect(write).rejects.toThrow('refused')
        const begin = guest.posted[start]
        expect(begin.type).toBe('CHUNK_BEGIN')
        await guest.deliver({ type: 'RESPONSE', reqId: begin.reqId, error: 'refused' })
        await guest.runAll()
        await rejected

        const posts = types(guest, start)
        expect(posts).toEqual(['CHUNK_BEGIN', 'CALL_ROOT'])
        expect(guest.posted[start + 1].method).toBe('after')
    })

    test('T20 (G): a plugin that replaces structuredClone and MessageChannel after the bridge started does not redirect the bridge', async () => {
        const env = makeFakeEnv()
        vi.stubGlobal('structuredClone', env.clone)
        vi.stubGlobal('MessageChannel', env.MessageChannel)
        const guest = await startGuest({ env, shadow: false })
        const start = guest.posted.length
        const hostile = vi.fn(() => { throw new Error('hostile') })
        vi.stubGlobal('structuredClone', hostile)
        vi.stubGlobal('MessageChannel', class { constructor() { throw new Error('hostile') } })

        void guest.risuai.setDatabase(makeDb(60)).catch(() => {})
        void guest.risuai.after().catch(() => {})
        await guest.runAll()

        expect(hostile).not.toHaveBeenCalled()
        expect(env.cloneCalls.length).toBeGreaterThan(0)
        expect(types(guest, start)[0]).toBe('CHUNK_BEGIN')
        expect(types(guest, start)).toContain('CHUNK_END')
        expect(types(guest, start)).toContain('CALL_ROOT')
    })
})

//#endregion

describe('guest heartbeat and payload cap', () => {
    test('R-hb1: the guest announces itself, and answers a ping with the same sequence number, outside the outbox', async () => {
        const guest = await startGuest()
        expect(guest.posted.some((m) => m.type === 'HEARTBEAT_READY')).toBe(true)
        await guest.deliver({ type: 'HEARTBEAT_PING', seq: 7 })
        expect(guest.posted.filter((m) => m.type === 'HEARTBEAT_PONG')).toEqual([{ type: 'HEARTBEAT_PONG', seq: 7, stallMs: 0 }])
    })

    test('R-hb2: a call over the payload limit is rejected in the guest and never posted', async () => {
        const guest = await startGuest()
        const before = guest.posted.length
        await expect(guest.risuai.setArgument('k', 'x'.repeat(64 * 1024 * 1024 + 1))).rejects.toThrow(/larger than a plugin may send/)
        expect(guest.posted.slice(before).some((m) => m.type === 'CALL_ROOT' && m.method === 'setArgument')).toBe(false)
    })

    test('R-hb4: a pong reports the longest gap of the page timer since the last answer, and resets it', async () => {
        vi.useFakeTimers()
        let clock = 0
        vi.spyOn(performance, 'now').mockImplementation(() => clock)
        try {
            const guest = await startGuest()
            await guest.deliver({ type: 'HEARTBEAT_PING', seq: 1 })
            clock = 7000
            vi.advanceTimersByTime(1000)
            await guest.deliver({ type: 'HEARTBEAT_PING', seq: 2 })
            await guest.deliver({ type: 'HEARTBEAT_PING', seq: 3 })
            const pongs = guest.posted.filter((m) => m.type === 'HEARTBEAT_PONG')
            expect(pongs.map((m) => m.seq)).toEqual([1, 2, 3])
            expect(pongs[0].stallMs).toBe(0)
            expect(pongs[1].stallMs).toBe(7000)
            expect(pongs[2].stallMs).toBe(0)
        } finally {
            vi.useRealTimers()
        }
    })

    test('R-hb5: a 3.0 to 3.5 s block reaches the slow limit at every phase of the 1 s page timer', async () => {
        const { HEARTBEAT_SLOW_MS } = await import('./pluginWatchdog')
        vi.useFakeTimers()
        let clock = 0
        vi.spyOn(performance, 'now').mockImplementation(() => clock)
        try {
            for (const blockMs of [3000, 3250, 3500]) {
                for (const phaseMs of [0, 250, 500, 750, 999]) {
                    clock = 0
                    const guest = await startGuest()
                    await guest.deliver({ type: 'HEARTBEAT_PING', seq: 1 })
                    // The previous timer run was at 0; the block starts `phaseMs` later and delays the next run.
                    clock = phaseMs + blockMs
                    vi.advanceTimersByTime(1000)
                    await guest.deliver({ type: 'HEARTBEAT_PING', seq: 2 })
                    const pong = guest.posted.filter((m) => m.type === 'HEARTBEAT_PONG')[1]
                    expect(pong.stallMs as number, `block ${blockMs} phase ${phaseMs}`).toBeGreaterThanOrEqual(HEARTBEAT_SLOW_MS)
                }
            }
        } finally {
            vi.useRealTimers()
        }
    })

    test('G-hb5: a timer run that is on time or a little late reports no stall', async () => {
        vi.useFakeTimers()
        let clock = 0
        vi.spyOn(performance, 'now').mockImplementation(() => clock)
        try {
            const guest = await startGuest()
            await guest.deliver({ type: 'HEARTBEAT_PING', seq: 1 })
            clock = 1000
            vi.advanceTimersByTime(1000)
            await guest.deliver({ type: 'HEARTBEAT_PING', seq: 2 })
            expect(guest.posted.filter((m) => m.type === 'HEARTBEAT_PONG')[1].stallMs).toBe(0)
        } finally {
            vi.useRealTimers()
        }
    })

    test('G-hb3: a call under the limit is posted as before', async () => {
        const guest = await startGuest()
        void guest.risuai.setArgument('k', 'x'.repeat(1024 * 1024)).catch(() => {})
        await guest.settle()
        expect(guest.posted.some((m) => m.type === 'CALL_ROOT' && m.method === 'setArgument')).toBe(true)
    })
})

describe('startup settle signal', () => {
    type Rig = { posted: Msg[], settleSignals: () => number }

    /**
     * Runs the whole `<script>` of a real `SandboxHost.run` srcdoc (bridge and user code) against a fake window
     * whose parent answers the bridge's initialization calls.
     */
    async function runSrcdoc(userCode: string, gate: Promise<void> = Promise.resolve()): Promise<Rig> {
        const host = new SandboxHost({})
        const container = document.createElement('div')
        document.body.appendChild(container)
        host.run(container, userCode)
        const srcdoc = (container.querySelector('iframe') as HTMLIFrameElement).srcdoc
        host.terminate()
        const match = /<script nonce="[^"]*">([\s\S]*)<\/script>/.exec(srcdoc)
        expect(match).not.toBeNull()
        const handlers: ((event: Msg) => Promise<void>)[] = []
        const posted: Msg[] = []
        const parent = {
            postMessage: (message: Msg) => {
                posted.push(message)
                const reply = (result: unknown) => queueMicrotask(() => {
                    for (const handler of handlers) void handler({ source: parent, data: { type: 'RESPONSE', reqId: message.reqId, result }, ports: [] })
                })
                if (message.type === 'CALL_ROOT' && message.method === '_getPropertiesForInitialization') reply({ list: [] })
                if (message.type === 'CALL_ROOT' && message.method === '_getAliases') reply({})
            },
        }
        const fakeWindow: Record<string, unknown> = {
            parent,
            gate,
            postMessage: () => {},
            addEventListener: (type: string, handler: (event: Msg) => Promise<void>) => {
                if (type === 'message') handlers.push(handler)
            },
        }
        class FakeFinalizationRegistry {
            register() {}
        }
        const run = new Function('window', 'FinalizationRegistry', 'ImageBitmap', match![1])
        run(fakeWindow, FakeFinalizationRegistry, class {})
        return { posted, settleSignals: () => posted.filter((m) => m.type === 'PLUGIN_SETTLED').length }
    }

    const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 30))

    test('R-settle1: the guest posts PLUGIN_SETTLED once its startup function resolves, and not before', async () => {
        let release: () => void = () => {}
        const gate = new Promise<void>((resolve) => { release = resolve })
        const rig = await runSrcdoc('await window.gate', gate)
        await tick()
        expect(rig.settleSignals()).toBe(0)

        release()
        await tick()

        expect(rig.settleSignals()).toBe(1)
    })

    test('R-settle2: a startup function that never settles posts nothing', async () => {
        const rig = await runSrcdoc('await new Promise(() => {})')
        await tick()
        expect(rig.settleSignals()).toBe(0)
    })

    test('R-settle3: a startup function that throws still posts PLUGIN_SETTLED, and its rejection stays unhandled', async () => {
        const unhandled: unknown[] = []
        const saved = process.listeners('unhandledRejection')
        process.removeAllListeners('unhandledRejection')
        const record = (reason: unknown) => { unhandled.push(reason) }
        process.on('unhandledRejection', record)
        try {
            const rig = await runSrcdoc("throw new Error('boom')")
            await tick()
            expect(rig.settleSignals()).toBe(1)
        } finally {
            process.removeListener('unhandledRejection', record)
            for (const listener of saved) process.on('unhandledRejection', listener)
        }
        expect(unhandled.map((reason) => (reason as Error).message)).toEqual(['boom'])
    })

    test('G-settle4: the signal is a type the host handler leaves alone', async () => {
        const rig = await runSrcdoc('')
        await tick()
        const signal = rig.posted.find((m) => m.type === 'PLUGIN_SETTLED')
        expect(signal).toEqual({ type: 'PLUGIN_SETTLED' })
    })
})

//#region piece-wise results

/**
 * End to end for the piece-wise delivery of large host results: a real `SandboxHost` answers a real guest, with every host
 * post relayed to the guest as a real structured clone. Labels: G* = guard of the new rule (fails on the pre-change bridge
 * only because it never sends or reads RESULT_*), G = compatibility guard (passes before and after). Marks go through
 * `markPlainResult`, so on the base the marked and the unmarked call are both one message.
 */
describe('piece-wise results', () => {
    const makeMessage = (i: number, len: number) => ({
        role: i % 2 === 0 ? 'char' : 'user',
        data: String(i).padStart(5, '0') + ' ' + 'x'.repeat(len - 6),
        time: 1_700_000_000_000 + i,
    })
    const makeChat = (id: number, count: number, len: number) => ({
        id: 'chat' + id,
        name: 'Chat ' + id,
        message: Array.from({ length: count }, (_, i) => makeMessage(i, len)),
        localLore: [] as unknown[],
        note: '',
    })
    const makeCharacter = (i: number, chats: ReturnType<typeof makeChat>[]): Record<string, unknown> => {
        const scalars: Record<string, unknown> = {}
        for (let k = 0; k < 60; k++) scalars['k' + k] = k % 3 === 0 ? 'value' + k : k
        return { chaId: 'c' + i, name: 'Character ' + i, ...scalars, tags: ['a', 'b'], chats }
    }
    /** The result of `getDatabase`: characters copied without alt, the other keys structured-cloned. */
    const makeCopy = (characters: Record<string, unknown>[]): Record<string, unknown> => {
        const source: Record<string, unknown> = {
            characters,
            modules: [{ id: 'm1', name: 'one' }, { id: 'm2', name: 'two' }, { id: 'm3', name: 'three' }],
            emptyList: [],
            lineHeight: 1.5,
        }
        const copy: Record<string, unknown> = {}
        for (const key of Object.keys(source)) copy[key] = key === 'characters' ? copyCharactersWithoutAlt(source[key]) : structuredClone(source[key])
        return copy
    }
    const BIG = 7
    const makeF = () => makeCopy(Array.from({ length: 120 }, (_, i) => makeCharacter(i, [makeChat(0, 20, 600), makeChat(1, 20, 600)])))
    const makeSkew = () => makeCopy(Array.from({ length: 60 }, (_, i) => makeCharacter(i, i === BIG ? [makeChat(0, 6000, 600)] : [makeChat(0, 20, 600), makeChat(1, 20, 600)])))
    const characterOf = (copy: Record<string, unknown>, i: number) => (copy.characters as Record<string, unknown>[])[i]
    const bigChat = (copy: Record<string, unknown>) => (characterOf(copy, BIG).chats as ReturnType<typeof makeChat>[])[0]

    /** The values a structured clone treats specially, with an object shared inside the one unit that holds them. */
    const edgeValues = (): Record<string, unknown> => {
        const shared = { s: 1 }
        const nullProto = Object.create(null) as Record<string, unknown>
        nullProto.n = 1
        // eslint-disable-next-line no-sparse-arrays
        return { arr: [1, , undefined], nz: -0, nan: NaN, big: 1n, date: new Date(1_700_000_000_000), re: /ab+c/gi, nullProto, a: shared, b: shared, u: undefined }
    }
    const expectEdges = (edge: Record<string, unknown>) => {
        const arr = edge.arr as unknown[]
        expect(arr).toHaveLength(3)
        expect(1 in arr).toBe(false)
        expect(2 in arr).toBe(true)
        expect(Object.is(edge.nz, -0)).toBe(true)
        expect(Number.isNaN(edge.nan)).toBe(true)
        expect(edge.big).toBe(1n)
        expect(edge.date).toBeInstanceOf(Date)
        expect(edge.re).toBeInstanceOf(RegExp)
        expect(edge.a).toBe(edge.b)
        expect('u' in edge).toBe(true)
    }
    /** F-plus: edge values in a character and in a message, which both travel in a piece, and odd top-level keys. */
    const makeFPlus = () => {
        const copy = makeF()
        characterOf(copy, 3).edge = edgeValues()
        const chat = (characterOf(copy, 5).chats as ReturnType<typeof makeChat>[])[0]
        ;(chat.message[0] as Record<string, unknown>).edge = edgeValues()
        copy['2'] = 'two'
        copy['10'] = 'ten'
        copy.u = undefined
        return copy
    }
    /** F-skew-plus: the edge values sit in the opened character's layout and in messages of the opened chat. */
    const makeSkewPlus = () => {
        const copy = makeSkew()
        const big = characterOf(copy, BIG)
        big.edge = edgeValues()
        Object.defineProperty(big, '__proto__', Object.getOwnPropertyDescriptor(JSON.parse('{"__proto__":{"x":1}}'), '__proto__') as PropertyDescriptor)
        // The message holds two keys that share one object.
        const message = bigChat(copy).message[0] as Record<string, unknown>
        message.edge = edgeValues()
        const both = { t: 1 }
        message.sA = both
        message.sB = both
        return copy
    }

    const sameKeyOrder = (a: unknown, b: unknown, seen = new WeakSet<object>()): boolean => {
        if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return true
        if (seen.has(a)) return true
        seen.add(a)
        const keysA = Object.keys(a)
        const keysB = Object.keys(b)
        if (keysA.length !== keysB.length || keysA.some((k, i) => k !== keysB[i])) return false
        return keysA.every((k) => sameKeyOrder((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], seen))
    }

    const beginOf = (rig: HostRig) => rig.posted.find((m) => m.type === 'RESULT_BEGIN')
    const pathsOf = (begin: Msg) => (begin.slots as { path: (string | number)[] }[]).map((s) => JSON.stringify(s.path))

    beforeEach(() => {
        setPluginWriteYieldForTest({ yieldFn: () => new Promise<void>((resolve) => setTimeout(resolve, 0)), skip: () => false })
    })

    /** A real host answering a real guest: each guest post reaches the host, each host post the guest as a structured clone. */
    async function endToEnd(api: Record<string, unknown>) {
        const host = makeHostRig(api)
        let relay = false
        const guest = await startGuest({ forward: (message) => { if (relay) void host.send(message) } })
        relay = true
        host.onPost = (message, transfer) => {
            void guest.deliver((transfer.length > 0 ? realStructuredClone(message, { transfer }) : realStructuredClone(message)) as Msg)
        }
        return { host, guest }
    }

    /** The shape of a split result in the assertions below: indexable, nested to any depth. */
    interface Slot { [key: string]: Slot }
    const slotsOf = (value: unknown) => value as Slot

    test('T2 (G*): a uniform split equals the single path in value, key order, holes, -0, identity and descriptors', async () => {
        const expected = realStructuredClone(makeFPlus())
        const { host, guest } = await endToEnd({ marked: () => markPlainResult(makeFPlus()), unmarked: () => makeFPlus() })

        const single = slotsOf(await guest.risuai.unmarked())
        const split = slotsOf(await guest.risuai.marked())

        expect(beginOf(host)).toBeDefined()
        expect(split).toStrictEqual(single)
        expect(split).toStrictEqual(expected)
        expect(sameKeyOrder(split, single)).toBe(true)
        expect(Object.keys(split).slice(0, 2)).toEqual(['2', '10'])
        expect('u' in split).toBe(true)
        expectEdges(split.characters[3].edge)
        expectEdges(split.characters[5].chats[0].message[0].edge)
        // Every index of a split slot has the descriptor an index of a cloned array has.
        for (const index of [0, 60, 119]) {
            expect(Object.getOwnPropertyDescriptor(split.characters, index)).toEqual(Object.getOwnPropertyDescriptor(single.characters, index))
        }
        expect(Object.getOwnPropertyDescriptor(split.characters, 0)).toMatchObject({ writable: true, enumerable: true, configurable: true })
    })

    test('T2s (G*): a skewed split with an opened character and chat equals the single path, and keeps an own __proto__', async () => {
        const probe = makeSkewPlus()
        expect(Object.hasOwn(characterOf(probe, BIG), '__proto__')).toBe(true)
        expect(Object.getPrototypeOf(characterOf(probe, BIG))).toBe(Object.prototype)
        const expected = realStructuredClone(makeSkewPlus())
        const { host, guest } = await endToEnd({ marked: () => markPlainResult(makeSkewPlus()), unmarked: () => makeSkewPlus() })

        const single = slotsOf(await guest.risuai.unmarked())
        const split = slotsOf(await guest.risuai.marked())

        const paths = pathsOf(beginOf(host)!)
        expect(paths).toContain(JSON.stringify(['characters', BIG, 'chats']))
        expect(paths).toContain(JSON.stringify(['characters', BIG, 'chats', 0, 'message']))
        expect(split).toStrictEqual(single)
        expect(split).toStrictEqual(expected)
        expect(sameKeyOrder(split, single)).toBe(true)
        const big = split.characters[BIG]
        expect(Object.hasOwn(big, '__proto__')).toBe(true)
        expect(Object.getPrototypeOf(big)).toBe(Object.prototype)
        expectEdges(big.edge)
        const message = big.chats[0].message[0]
        expectEdges(message.edge)
        expect(message.sA).toBe(message.sB)
        expect(Object.getOwnPropertyDescriptor(big.chats[0].message, 5999)).toEqual(Object.getOwnPropertyDescriptor(single.characters[BIG].chats[0].message, 5999))
    })

    test('T2c (G*): a character root and a chat root split by their own arrays and equal the single path', async () => {
        const rootCharacter = () => {
            const root = structuredClone(characterOf(makeSkew(), BIG))
            root.edge = edgeValues()
            return root
        }
        const rootChat = () => {
            const root = structuredClone(bigChat(makeSkew()))
            ;(root.message[0] as Record<string, unknown>).edge = edgeValues()
            return root
        }
        const { host, guest } = await endToEnd({
            charMarked: () => markPlainResult(rootCharacter()),
            charPlain: () => rootCharacter(),
            chatMarked: () => markPlainResult(rootChat()),
            chatPlain: () => rootChat(),
        })

        const charSplit = slotsOf(await guest.risuai.charMarked())
        const charSingle = slotsOf(await guest.risuai.charPlain())
        const chatSplit = slotsOf(await guest.risuai.chatMarked())
        const chatSingle = slotsOf(await guest.risuai.chatPlain())

        const begins = host.posted.filter((m) => m.type === 'RESULT_BEGIN')
        expect(begins).toHaveLength(2)
        expect(pathsOf(begins[0])).toEqual(expect.arrayContaining([JSON.stringify(['chats']), JSON.stringify(['chats', 0, 'message'])]))
        expect(pathsOf(begins[1])).toEqual([JSON.stringify(['message'])])
        expect(charSplit).toStrictEqual(charSingle)
        expect(chatSplit).toStrictEqual(chatSingle)
        expect(sameKeyOrder(charSplit, charSingle)).toBe(true)
        expectEdges(charSplit.edge)
        expectEdges(chatSplit.message[0].edge)
    })

    test('T2b (G*): a top-level STREAM_PORT-shaped value rejects with the same message on both paths', async () => {
        const make = () => Object.assign(makeF(), { streamish: { __type: 'STREAM_PORT', portIndex: 0 } })
        const { host, guest } = await endToEnd({ marked: () => markPlainResult(make()), unmarked: () => make() })

        const single = await guest.risuai.unmarked().then(() => 'resolved', (error: Error) => error.message)
        const split = await guest.risuai.marked().then(() => 'resolved', (error: Error) => error.message)

        expect(beginOf(host)).toBeDefined()
        expect(single).toBe('Stream port at index 0 not received')
        expect(split).toBe(single)
    })

    test('T2v (G): top-level sparse and extra-key arrays stay one message with their holes and properties', async () => {
        // The extra key brings Object.keys to the length, so only the per-index check sees the hole.
        const sparse = () => {
            // eslint-disable-next-line no-sparse-arrays
            const hole = [1, , 3] as number[] & { x?: number }
            hole.x = 1
            return Object.assign(makeF(), { sparse: hole })
        }
        const extra = () => {
            const copy = makeF()
            copy.extra = Object.assign([1, 2, 3], { y: 2 })
            return copy
        }
        const { host, guest } = await endToEnd({ sparse: () => markPlainResult(sparse()), extra: () => markPlainResult(extra()) })

        const a = slotsOf(await guest.risuai.sparse())
        const b = slotsOf(await guest.risuai.extra())

        expect(host.posted.filter((m) => m.type === 'RESPONSE')).toHaveLength(2)
        expect(1 in a.sparse).toBe(false)
        expect(a.sparse.x).toBe(1)
        expect(b.extra.y).toBe(2)
    })

    test('T3 and T3d (G*): identity survives an alias between characters, across a piece boundary, across slots and in a whole item', async () => {
        const shared = () => {
            const copy = makeF()
            const s = { a: 1 }
            characterOf(copy, 0).s = s
            characterOf(copy, 9).s = s
            return copy
        }
        const far = () => {
            const copy = makeSkew()
            const chat = bigChat(copy)
            chat.message[5999] = chat.message[4]
            return copy
        }
        const twoSlots = () => {
            const copy = makeSkew()
            const chat = bigChat(copy)
            chat.localLore[0] = chat.message[4]
            return copy
        }
        const twoKeys = () => {
            const copy = makeF()
            copy.emptyA = []
            copy.emptyB = copy.emptyA
            copy.tagsA = ['p']
            copy.tagsB = copy.tagsA
            return copy
        }
        const inChat = () => {
            const copy = makeSkew()
            const chat = bigChat(copy)
            const s = { x: 1 }
            ;(chat.message[3] as Record<string, unknown>).ref = s
            ;(chat.message[8] as Record<string, unknown>).ref = s
            return copy
        }
        const selfRef = () => {
            const copy = makeSkew()
            const big = characterOf(copy, BIG)
            big.self = big
            return copy
        }
        const { host, guest } = await endToEnd({
            shared: () => markPlainResult(shared()),
            far: () => markPlainResult(far()),
            twoSlots: () => markPlainResult(twoSlots()),
            twoKeys: () => markPlainResult(twoKeys()),
            inChat: () => markPlainResult(inChat()),
            selfRef: () => markPlainResult(selfRef()),
        })

        const t3 = slotsOf(await guest.risuai.shared())
        const t3a = slotsOf(await guest.risuai.far())
        const t3b = slotsOf(await guest.risuai.twoSlots())
        const t3c = slotsOf(await guest.risuai.twoKeys())
        const t3i = slotsOf(await guest.risuai.inChat())
        const t3s = slotsOf(await guest.risuai.selfRef())

        expect(t3.characters[0].s).toBe(t3.characters[9].s)
        expect(t3a.characters[BIG].chats[0].message[4]).toBe(t3a.characters[BIG].chats[0].message[5999])
        expect(t3b.characters[BIG].chats[0].localLore[0]).toBe(t3b.characters[BIG].chats[0].message[4])
        expect(t3c.emptyA).toBe(t3c.emptyB)
        expect(t3c.tagsA).toBe(t3c.tagsB)
        expect(t3i.characters[BIG].chats[0].message[3].ref).toBe(t3i.characters[BIG].chats[0].message[8].ref)
        expect(t3s.characters[BIG].self).toBe(t3s.characters[BIG])
        // The aliased results that can still split do so, so the identity above crossed the real piece path.
        expect(host.posted.filter((m) => m.type === 'RESULT_BEGIN')).toHaveLength(4)
    })

    describe('a malformed transfer rejects that one request', () => {
        type Outcome = { value: unknown } | { error: Error } | { pending: true }
        const outcomeOf = (outcome: Promise<Outcome>): Promise<Outcome> =>
            Promise.race([outcome, new Promise<Outcome>((resolve) => setTimeout(() => resolve({ pending: true }), 25))])

        async function pendingCall(guest: Guest) {
            const call = guest.risuai.getDatabase()
            const outcome: Promise<Outcome> = call.then((value) => ({ value }), (error: Error) => ({ error }))
            const request = [...guest.posted].reverse().find((m) => m.type === 'CALL_ROOT' && m.method === 'getDatabase')!
            return { reqId: request.reqId as string, outcome }
        }
        const begin = (reqId: string, extra: Msg = {}): Msg => ({
            type: 'RESULT_BEGIN', reqId, pieces: 2, root: { v: 1, a: [] }, slots: [{ path: ['a'], count: 2 }], ...extra,
        })
        const piece = (reqId: string, seq: number, items: unknown[], slot = 0): Msg => ({ type: 'RESULT_PIECE', reqId, seq, slot, items })
        const endMsg = (reqId: string): Msg => ({ type: 'RESULT_END', reqId })
        const expectMalformed = async (outcome: Promise<Outcome>) => {
            const result = await outcomeOf(outcome)
            expect(result).toHaveProperty('error')
            expect((result as { error: Error }).error.message).toMatch(/Malformed result transfer/)
        }

        test('T8a (G*): a piece out of order', async () => {
            const guest = await startGuest()
            const { reqId, outcome } = await pendingCall(guest)
            await guest.deliver(begin(reqId))
            await guest.deliver(piece(reqId, 1, [1]))
            await expectMalformed(outcome)
        })

        test('T8b (G*): a slot that does not exist, and items that are not an array', async () => {
            const guest = await startGuest()
            const first = await pendingCall(guest)
            await guest.deliver(begin(first.reqId))
            await guest.deliver(piece(first.reqId, 0, [1], 3))
            await expectMalformed(first.outcome)

            const second = await pendingCall(guest)
            await guest.deliver(begin(second.reqId))
            await guest.deliver({ type: 'RESULT_PIECE', reqId: second.reqId, seq: 0, slot: 0, items: { length: 1, 0: 1 } })
            await expectMalformed(second.outcome)
        })

        test('T8c (G*): more items than the slot declares', async () => {
            const guest = await startGuest()
            const { reqId, outcome } = await pendingCall(guest)
            await guest.deliver(begin(reqId, { pieces: 1, slots: [{ path: ['a'], count: 1 }] }))
            await guest.deliver(piece(reqId, 0, [1, 2]))
            await expectMalformed(outcome)
        })

        test('T8d (G*): END before every piece has arrived', async () => {
            const guest = await startGuest()
            const { reqId, outcome } = await pendingCall(guest)
            await guest.deliver(begin(reqId))
            await guest.deliver(piece(reqId, 0, [1, 2]))
            await guest.deliver(endMsg(reqId))
            await expectMalformed(outcome)
        })

        test('T8e (G*): END with an incomplete array', async () => {
            const guest = await startGuest()
            const { reqId, outcome } = await pendingCall(guest)
            await guest.deliver(begin(reqId, { pieces: 1, slots: [{ path: ['a'], count: 3 }] }))
            await guest.deliver(piece(reqId, 0, [1, 2]))
            await guest.deliver(endMsg(reqId))
            await expectMalformed(outcome)
        })

        test('T8f-a (G*, guard only): a piece whose path names a missing step', async () => {
            const guest = await startGuest()
            const { reqId, outcome } = await pendingCall(guest)
            await guest.deliver(begin(reqId, { pieces: 1, slots: [{ path: ['missing'], count: 1 }] }))
            await guest.deliver(piece(reqId, 0, [1]))
            await expectMalformed(outcome)
        })

        test('T8f-b (G*): a piece whose path names an inherited array', async () => {
            const guest = await startGuest()
            const inherited: unknown[] = []
            ;(Object.prototype as Record<string, unknown>).__risuT8f = inherited
            try {
                const { reqId, outcome } = await pendingCall(guest)
                await guest.deliver(begin(reqId, { pieces: 1, root: {}, slots: [{ path: ['__risuT8f'], count: 1 }] }))
                await guest.deliver(piece(reqId, 0, [1]))
                await expectMalformed(outcome)
                expect(inherited).toHaveLength(0)
            } finally {
                delete (Object.prototype as Record<string, unknown>).__risuT8f
            }
        })

        test('T8g (G*): a BEGIN whose root is not an object', async () => {
            const guest = await startGuest()
            const first = await pendingCall(guest)
            await guest.deliver(begin(first.reqId, { root: 'text' }))
            await expectMalformed(first.outcome)

            const second = await pendingCall(guest)
            await guest.deliver(begin(second.reqId, { root: [] }))
            await expectMalformed(second.outcome)
        })

        test('T8h (G*): PIECE and END after the request is gone are dropped without a throw', async () => {
            const env = makeFakeEnv()
            const guest = await startGuest({ env })
            const writeStart = guest.posted.length
            const db = { meta: { title: 'library' }, list: Array.from({ length: 60 }, (_, i) => ({ id: 'c' + i, text: 'x'.repeat(100_000) })) }
            const write = guest.risuai.setDatabase(db).then(() => 'resolved', (error: Error) => error.message)
            const reqId = guest.posted[writeStart].reqId as string
            // A transfer is open for the pending write; the next chunk post fails, which abandons the write and its request.
            await guest.deliver(begin(reqId, { pieces: 1, slots: [{ path: ['a'], count: 1 }] }))
            guest.failPost((message) => message.type === 'CHUNK_PIECE')
            await guest.runAll()
            expect(await write).toBe('post failed')

            await expect(guest.deliver(piece(reqId, 0, [1]))).resolves.toBeUndefined()
            await expect(guest.deliver(endMsg(reqId))).resolves.toBeUndefined()
            // A new BEGIN for a request that is no longer pending is ignored too.
            await expect(guest.deliver(begin(reqId, { pieces: 1, slots: [{ path: ['a'], count: 1 }] }))).resolves.toBeUndefined()
            await expect(guest.deliver(piece(reqId, 0, [1]))).resolves.toBeUndefined()
        })

        test('T8h (G*), second route: PIECE and END after a malformed reject change nothing', async () => {
            const guest = await startGuest()
            const { reqId, outcome } = await pendingCall(guest)
            await guest.deliver(begin(reqId))
            await guest.deliver(piece(reqId, 1, [1]))
            await expectMalformed(outcome)

            await expect(guest.deliver(piece(reqId, 0, [1, 2]))).resolves.toBeUndefined()
            await expect(guest.deliver(endMsg(reqId))).resolves.toBeUndefined()
            await expectMalformed(outcome)
        })

        test('T9 (G): a host error RESPONSE in the middle of a transfer rejects, and later pieces are ignored', async () => {
            const guest = await startGuest()
            const { reqId, outcome } = await pendingCall(guest)
            await guest.deliver(begin(reqId))
            await guest.deliver(piece(reqId, 0, [1]))

            await guest.deliver({ type: 'RESPONSE', reqId, error: 'host refused' })
            await expect(guest.deliver(piece(reqId, 1, [2]))).resolves.toBeUndefined()
            await expect(guest.deliver(endMsg(reqId))).resolves.toBeUndefined()

            const result = await outcomeOf(outcome)
            expect((result as { error: Error }).error.message).toBe('host refused')
        })

        test('T9b (G*): after a host error RESPONSE in the middle of a transfer, a later transfer under the same request id is not refused as open', async () => {
            // A fixed non-trivial value makes every request id equal.
            vi.spyOn(Math, 'random').mockReturnValue(0.123456789012345)
            const guest = await startGuest()
            const first = await pendingCall(guest)
            await guest.deliver(begin(first.reqId))
            await guest.deliver(piece(first.reqId, 0, [1]))
            await guest.deliver({ type: 'RESPONSE', reqId: first.reqId, error: 'host refused' })
            expect((await outcomeOf(first.outcome) as { error: Error }).error.message).toBe('host refused')

            const second = await pendingCall(guest)
            expect(second.reqId).toBe(first.reqId)
            await guest.deliver(begin(second.reqId))
            await guest.deliver(piece(second.reqId, 0, [1]))
            await guest.deliver(piece(second.reqId, 1, [2]))
            await guest.deliver(endMsg(second.reqId))

            expect(await outcomeOf(second.outcome)).toEqual({ value: { v: 1, a: [1, 2] } })
        })

        test('T8i (G*, guard only): a slot path that names a non-empty array', async () => {
            const guest = await startGuest()
            const { reqId, outcome } = await pendingCall(guest)
            await guest.deliver(begin(reqId, { pieces: 1, root: { a: [0] }, slots: [{ path: ['a'], count: 2 }] }))
            await guest.deliver(piece(reqId, 0, [1]))
            await guest.deliver(endMsg(reqId))
            await expectMalformed(outcome)
        })
        test('T13 (G*): a forged BEGIN, PIECE or END for an unknown request is ignored, and a real request still resolves', async () => {
            const guest = await startGuest()
            const { reqId, outcome } = await pendingCall(guest)

            await expect(guest.deliver(begin('nobody'))).resolves.toBeUndefined()
            await expect(guest.deliver(piece('nobody', 0, [1]))).resolves.toBeUndefined()
            await expect(guest.deliver(endMsg('nobody'))).resolves.toBeUndefined()
            await guest.deliver(begin(reqId))
            await guest.deliver(piece(reqId, 0, [1]))
            await guest.deliver(piece(reqId, 1, [2]))
            await guest.deliver(endMsg(reqId))

            const result = await outcomeOf(outcome)
            expect(result).toEqual({ value: { v: 1, a: [1, 2] } })
        })

        test('T13b (G*): a ping, a callback and another response between pieces are each handled, and the transfer resolves', async () => {
            const guest = await startGuest()
            const callbackRuns: unknown[] = []
            void guest.risuai.watch((...args: unknown[]) => { callbackRuns.push(...args) }).catch(() => {})
            const watchRequest = guest.posted.find((m) => m.type === 'CALL_ROOT' && m.method === 'watch')!
            const callbackId = ((watchRequest.args as Msg[])[0] as { id: string }).id
            const other = guest.risuai.other().then((value: unknown) => ({ value }))
            const otherRequest = [...guest.posted].reverse().find((m) => m.type === 'CALL_ROOT' && m.method === 'other')!
            const { reqId, outcome } = await pendingCall(guest)

            await guest.deliver(begin(reqId))
            await guest.deliver(piece(reqId, 0, [1]))
            await guest.deliver({ type: 'HEARTBEAT_PING', seq: 3 })
            await guest.deliver({ type: 'INVOKE_CALLBACK', id: callbackId, reqId: 'cbr', args: ['ran'] })
            await guest.deliver({ type: 'RESPONSE', reqId: otherRequest.reqId, result: 'other done' })
            await guest.deliver(piece(reqId, 1, [2]))
            await guest.deliver(endMsg(reqId))

            expect(guest.posted.filter((m) => m.type === 'HEARTBEAT_PONG')).toEqual([{ type: 'HEARTBEAT_PONG', seq: 3, stallMs: 0 }])
            expect(callbackRuns).toEqual(['ran'])
            expect(await other).toEqual({ value: 'other done' })
            expect(await outcomeOf(outcome)).toEqual({ value: { v: 1, a: [1, 2] } })
        })
    })

    test('T12 (G*): two large results at once interleave and each resolves to its own data', async () => {
        const one = () => Object.assign(makeF(), { which: 'one' })
        const two = () => Object.assign(makeCopy(Array.from({ length: 100 }, (_, i) => makeCharacter(i + 500, [makeChat(0, 25, 600), makeChat(1, 25, 600)]))), { which: 'two' })
        const expectedOne = realStructuredClone(one())
        const expectedTwo = realStructuredClone(two())
        const { host, guest } = await endToEnd({ one: () => markPlainResult(one()), two: () => markPlainResult(two()) })

        const [a, b] = await Promise.all([guest.risuai.one(), guest.risuai.two()])

        const order = host.posted.map((m) => String(m.type))
        const lastBegin = order.lastIndexOf('RESULT_BEGIN')
        expect(order.indexOf('RESULT_END')).toBeGreaterThan(lastBegin)
        expect(order.filter((t) => t === 'RESULT_BEGIN')).toHaveLength(2)
        expect(a).toStrictEqual(expectedOne)
        expect(b).toStrictEqual(expectedTwo)
    })
})

//#endregion

//#region abort lifetime of streamed results

/**
 * Bridge abort lifetime, both ends: the abort controllers a call registered for its AbortSignal arguments stay
 * registered while a ReadableStream that call returned is still open across the bridge, and are released once every
 * such stream has ended, been cancelled or rolled back after a failed post, or the host is disposed. A result without
 * a stream releases them as soon as the call settles.
 */
describe('abort lifetime of streamed results', () => {
    const signalRef = (abortId: string) => ({ __type: 'ABORT_SIGNAL_REF', abortId, aborted: false })
    /** A stream that stays open: nothing is ever enqueued. */
    const openStream = () => new ReadableStream({ pull() {} })
    const endingStream = () => new ReadableStream({ start(controller) { controller.enqueue('only'); controller.close() } })

    const waitFor = async (predicate: () => boolean) => {
        for (let i = 0; i < 400 && !predicate(); i++) await new Promise((resolve) => setTimeout(resolve, 5))
        expect(predicate()).toBe(true)
    }
    const openPorts: MessagePort[] = []
    afterEach(() => {
        for (const port of openPorts.splice(0)) port.close()
    })

    /** Pulls the stream behind `port` to its end; resolves once the end message has arrived. */
    async function drain(port: MessagePort) {
        const chunks: { done: boolean }[] = []
        port.onmessage = (event: MessageEvent) => {
            chunks.push(event.data)
            if (!event.data.done) port.postMessage({ pull: true })
        }
        port.postMessage({ pull: true })
        await waitFor(() => chunks.some((chunk) => chunk.done))
    }

    /** Cancels the stream behind `port` from the receiving side and lets the sending side see it. */
    async function cancelPort(port: MessagePort, sent: { cancelled: number }, expected: number) {
        port.postMessage({ cancel: true })
        await waitFor(() => sent.cancelled >= expected)
        await new Promise((resolve) => setTimeout(resolve, 5))
    }

    describe('host', () => {
        async function streamCall(rig: HostRig, method: string, abortId: string) {
            const response = await rig.request({ type: 'CALL_ROOT', method, args: [{ signal: signalRef(abortId) }] })
            expect(response.error).toBeUndefined()
            const ports = rig.transfers[rig.posted.indexOf(response)] as MessagePort[]
            openPorts.push(...ports)
            return ports
        }
        const registered = (rig: HostRig) => (rig.host as unknown as { abortControllers: Map<string, AbortController> }).abortControllers

        test('AL1 (R): an ABORT_SIGNAL that arrives after the RESPONSE of a streamed result aborts the signal the member received', async () => {
            const signals: AbortSignal[] = []
            const rig = makeHostRig({ stream: (opts: { signal: AbortSignal }) => { signals.push(opts.signal); return openStream() } })

            const ports = await streamCall(rig, 'stream', 'hs1')
            expect(ports).toHaveLength(1)
            await rig.send({ type: 'ABORT_SIGNAL', abortId: 'hs1' })

            expect(signals[0].aborted).toBe(true)
        })

        test('AL2 (G): a result without a stream releases its controller when the call settles', async () => {
            const signals: AbortSignal[] = []
            const rig = makeHostRig({ plain: (opts: { signal: AbortSignal }) => { signals.push(opts.signal); return 'done' } })

            const ports = await streamCall(rig, 'plain', 'hp1')
            expect(ports).toHaveLength(0)
            expect(registered(rig).size).toBe(0)
            await rig.send({ type: 'ABORT_SIGNAL', abortId: 'hp1' })

            expect(signals[0].aborted).toBe(false)
        })

        test('AL3 (R): with two streams, cancelling one keeps the controller; cancelling both releases it', async () => {
            const signals: AbortSignal[] = []
            const sent = { cancelled: 0 }
            const counted = () => new ReadableStream({ pull() {}, cancel() { sent.cancelled++ } })
            const rig = makeHostRig({ pair: (opts: { signal: AbortSignal }) => { signals.push(opts.signal); return { a: counted(), b: counted() } } })

            const ports = await streamCall(rig, 'pair', 'hd1')
            expect(ports).toHaveLength(2)
            await cancelPort(ports[0], sent, 1)
            expect(registered(rig).has('hd1')).toBe(true)
            await cancelPort(ports[1], sent, 2)

            expect(registered(rig).size).toBe(0)
            await rig.send({ type: 'ABORT_SIGNAL', abortId: 'hd1' })
            expect(signals[0].aborted).toBe(false)
        })

        test('AL4 (G): a stream that ends releases the controller', async () => {
            const signals: AbortSignal[] = []
            const rig = makeHostRig({ stream: (opts: { signal: AbortSignal }) => { signals.push(opts.signal); return endingStream() } })

            const ports = await streamCall(rig, 'stream', 'he1')
            await drain(ports[0])
            await new Promise((resolve) => setTimeout(resolve, 5))

            expect(registered(rig).size).toBe(0)
            await rig.send({ type: 'ABORT_SIGNAL', abortId: 'he1' })
            expect(signals[0].aborted).toBe(false)
        })

        test('AL5 (G): a RESPONSE that fails to post rolls its stream back and releases the controller', async () => {
            const signals: AbortSignal[] = []
            let cancelled = false
            const rig = makeHostRig({ stream: (opts: { signal: AbortSignal }) => { signals.push(opts.signal); return new ReadableStream({ pull() {}, cancel() { cancelled = true } }) } })
            rig.onPost = (message) => {
                if (message.type === 'RESPONSE' && message.result !== undefined) throw new Error('post failed')
            }

            const response = await rig.request({ type: 'CALL_ROOT', method: 'stream', args: [{ signal: signalRef('hf1') }] })
            const failure = rig.posted.filter((m) => m.type === 'RESPONSE' && m.reqId === response.reqId).at(-1)!

            expect(String(failure.error)).toContain('Failed to post message to iframe')
            expect(cancelled).toBe(true)
            expect(registered(rig).size).toBe(0)
            await rig.send({ type: 'ABORT_SIGNAL', abortId: 'hf1' })
            expect(signals[0].aborted).toBe(false)
        })

        test('AL6 (R): disposing the host while a streamed result is open cancels the stream and leaves no controller', async () => {
            let cancelled = false
            const rig = makeHostRig({ stream: () => new ReadableStream({ pull() {}, cancel() { cancelled = true } }) })

            await streamCall(rig, 'stream', 'hx1')
            expect(registered(rig).has('hx1')).toBe(true)
            rig.host.terminate()
            await new Promise((resolve) => setTimeout(resolve, 0))

            expect(cancelled).toBe(true)
            expect(registered(rig).size).toBe(0)
        })
    })

    describe('guest', () => {
        async function invokeWithSignal(guest: Guest, method: string, abortId: string) {
            const request = guest.posted.find((m) => m.type === 'CALL_ROOT' && m.method === method)!
            const id = ((request.args as Msg[])[0] as { id: string }).id
            const reqId = 'cb_' + abortId
            await guest.deliver({ type: 'INVOKE_CALLBACK', id, reqId, args: [signalRef(abortId)] })
            const index = guest.posted.findIndex((m) => m.type === 'CALLBACK_RETURN' && m.reqId === reqId)
            const ports = (index === -1 ? [] : guest.transfers[index]) as MessagePort[]
            openPorts.push(...ports)
            return { index, ports }
        }

        test('AL7 (R): an ABORT_SIGNAL that arrives after the CALLBACK_RETURN of a streamed result aborts the signal the callback received', async () => {
            const guest = await startGuest()
            const signals: AbortSignal[] = []
            void guest.risuai.watch((signal: AbortSignal) => { signals.push(signal); return openStream() }).catch(() => {})

            const { index, ports } = await invokeWithSignal(guest, 'watch', 'gs1')
            expect(guest.posted[index].error).toBeUndefined()
            expect(ports).toHaveLength(1)
            await guest.deliver({ type: 'ABORT_SIGNAL', abortId: 'gs1' })

            expect(signals[0].aborted).toBe(true)
        })

        test('AL8 (G): a callback result without a stream releases its controller when the callback settles', async () => {
            const guest = await startGuest()
            const signals: AbortSignal[] = []
            void guest.risuai.watch((signal: AbortSignal) => { signals.push(signal); return 'done' }).catch(() => {})

            const { ports } = await invokeWithSignal(guest, 'watch', 'gp1')
            expect(ports).toHaveLength(0)
            await guest.deliver({ type: 'ABORT_SIGNAL', abortId: 'gp1' })

            expect(signals[0].aborted).toBe(false)
        })

        test('AL9 (R): with two streams, cancelling one keeps the controller; cancelling both releases it', async () => {
            const guest = await startGuest()
            const signals: AbortSignal[] = []
            const sent = { cancelled: 0 }
            const counted = () => new ReadableStream({ pull() {}, cancel() { sent.cancelled++ } })
            void guest.risuai.watch((signal: AbortSignal) => { signals.push(signal); return { a: counted(), b: counted() } }).catch(() => {})

            const { ports } = await invokeWithSignal(guest, 'watch', 'gd1')
            expect(ports).toHaveLength(2)
            await cancelPort(ports[0], sent, 1)
            await guest.deliver({ type: 'ABORT_SIGNAL', abortId: 'gd1' })
            expect(signals[0].aborted).toBe(true)

            void guest.risuai.again((signal: AbortSignal) => { signals.push(signal); return { a: counted(), b: counted() } }).catch(() => {})
            const pair = await invokeWithSignal(guest, 'again', 'gd2')
            await cancelPort(pair.ports[0], sent, 2)
            await cancelPort(pair.ports[1], sent, 3)
            await guest.deliver({ type: 'ABORT_SIGNAL', abortId: 'gd2' })
            expect(signals[1].aborted).toBe(false)
        })

        test('AL10 (G): a stream that ends releases the controller', async () => {
            const guest = await startGuest()
            const signals: AbortSignal[] = []
            void guest.risuai.watch((signal: AbortSignal) => { signals.push(signal); return endingStream() }).catch(() => {})

            const { ports } = await invokeWithSignal(guest, 'watch', 'ge1')
            await drain(ports[0])
            await new Promise((resolve) => setTimeout(resolve, 5))
            await guest.deliver({ type: 'ABORT_SIGNAL', abortId: 'ge1' })

            expect(signals[0].aborted).toBe(false)
        })

        test('AL11 (G): a CALLBACK_RETURN that fails to post rolls its stream back and releases the controller', async () => {
            const guest = await startGuest()
            const signals: AbortSignal[] = []
            let cancelled = false
            void guest.risuai.watch((signal: AbortSignal) => {
                signals.push(signal)
                return new ReadableStream({ pull() {}, cancel() { cancelled = true } })
            }).catch(() => {})
            guest.failPost((m) => m.type === 'CALLBACK_RETURN' && m.result !== undefined)

            const { index } = await invokeWithSignal(guest, 'watch', 'gf1')
            expect(String(guest.posted[index].error)).toContain('Failed to post message to parent')
            await new Promise((resolve) => setTimeout(resolve, 0))
            expect(cancelled).toBe(true)
            await guest.deliver({ type: 'ABORT_SIGNAL', abortId: 'gf1' })

            expect(signals[0].aborted).toBe(false)
        })
    })
})

//#endregion
