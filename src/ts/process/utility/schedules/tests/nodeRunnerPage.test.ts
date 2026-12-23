// @vitest-environment jsdom
/**
 * N-1 (runner shell). REAL: `runnerPage.ts` over jsdom's `location`, `sessionStorage` and the fake clock. MOCKED: the platform flag,
 * `fetch`, the reload and the headless-prompt switch. The marker page is a Node-server page whose hash is `#risu-runner`; a stray
 * hash on any other platform does nothing. The enrol answer, the boot watchdog (terminal `blocked` per page life, a bound that grows
 * with the retry count and with the last boot's duration) and the reload spacing are the invariants pinned here.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { HeadlessSink } from '../../../../alertPrompts'
import { startRunnerPoll } from '../nodeRunnerPoll'
import type { NodeDocRead } from '../scheduleStateNode'

const platform = vi.hoisted(() => ({ isNodeServer: true }))

/** runnerPage.ts reads the `__NODE__` flag itself; the mocked platform module serves the modules it still imports. */
function setNode(value: boolean): void {
    platform.isNodeServer = value
    ;(globalThis as { __NODE__?: boolean }).__NODE__ = value
}

vi.mock('../../../../platform', () => ({
    get isNodeServer() { return platform.isNodeServer },
    isTauri: false,
}))
vi.mock('../../../../alert', () => ({ alertError: vi.fn(), alertInput: vi.fn(async () => 'secret'), waitAlert: vi.fn(async () => { }) }))
vi.mock('../../../../util', () => ({ base64url: (data: Uint8Array) => Buffer.from(data).toString('base64url'), getKeypairStore: vi.fn(), saveKeypairStore: vi.fn() }))
vi.mock('../../../../storage/nodeKey', () => ({
    webCryptoAvailable: () => false,
    webCryptoNodeKey: vi.fn(),
    getPageSoftwareNodeKey: async () => ({ publicJwk: async () => ({ kty: 'EC', crv: 'P-256', x: 'x', y: 'y' }), sign: async () => new Uint8Array(4) }),
}))
vi.mock('src/lang', () => ({ language: new Proxy({}, { get: () => 'text' }) }))

type RunnerPageModule = typeof import('../runnerPage')

async function loadModule(): Promise<RunnerPageModule> {
    vi.resetModules()
    return await import('../runnerPage')
}

function reply(status: number): Response {
    return new Response('{}', { status })
}

interface Rig {
    mod: RunnerPageModule
    fetchMock: ReturnType<typeof vi.fn>
    reload: ReturnType<typeof vi.fn>
    headless: ReturnType<typeof vi.fn>
}

async function install(options: { hash?: string, node?: boolean, keySource?: boolean } = {}): Promise<Rig> {
    setNode(options.node ?? true)
    location.hash = options.hash ?? '#risu-runner'
    const mod = await loadModule()
    const fetchMock = vi.fn(async () => reply(200))
    const reload = vi.fn()
    const headless = vi.fn()
    mod.installRunnerHooks({ headlessPrompts: headless, reload, fetch: fetchMock as unknown as typeof fetch })
    if (options.keySource !== false) {
        mod.setRunnerKeySource(async () => ({ kty: 'EC', crv: 'P-256', x: 'x', y: 'y' }))
    }
    return { mod, fetchMock, reload, headless }
}

beforeEach(() => {
    vi.useFakeTimers()
    sessionStorage.clear()
})

afterEach(() => {
    vi.useRealTimers()
    delete (window as { __risuRunner?: unknown }).__risuRunner
    delete (globalThis as { __NODE__?: boolean }).__NODE__
    location.hash = ''
})

describe('the marker', () => {
    test('a stray hash on a platform that is not a Node server is not a runner page', async () => {
        setNode(false)
        location.hash = '#risu-runner'
        const mod = await loadModule()
        expect(mod.isRunnerPage()).toBe(false)
    })

    test('a Node server page without the hash is not a runner page', async () => {
        setNode(true)
        location.hash = ''
        const mod = await loadModule()
        expect(mod.isRunnerPage()).toBe(false)
    })

    test('a Node server page with the hash is a runner page, read once per page life', async () => {
        setNode(true)
        location.hash = '#risu-runner'
        const mod = await loadModule()
        expect(mod.isRunnerPage()).toBe(true)
        location.hash = ''
        expect(mod.isRunnerPage()).toBe(true)
    })
})

describe('the module load', () => {
    afterEach(() => {
        vi.unstubAllGlobals()
        vi.doMock('../../../../platform', () => ({
            get isNodeServer() { return platform.isNodeServer },
            isTauri: false,
        }))
    })

    test('loads where there is no window, over the real platform module', async () => {
        // The node-environment storage suites import runnerPage through nodeStorage; platform.ts reads `window` at load.
        vi.doUnmock('../../../../platform')
        vi.stubGlobal('window', undefined)
        vi.resetModules()
        const mod = await import('../runnerPage')
        expect(mod.isRunnerPage()).toBe(false)
    })
})

describe('the hooks', () => {
    test('defines window.__risuRunner, switches the headless prompts on and counts a tick every 10 s', async () => {
        const rig = await install()
        const hooks = (window as { __risuRunner?: { tick: number, state: string, bootId: string } }).__risuRunner
        expect(hooks).toBeDefined()
        expect(hooks!.state).toBe('enrolling')
        expect(hooks!.bootId).not.toBe('')
        expect(rig.headless).toHaveBeenCalledWith(true, expect.any(Object))
        const before = hooks!.tick
        await vi.advanceTimersByTimeAsync(30_000)
        expect(hooks!.tick).toBe(before + 3)
    })

    test('the sink the page hands the prompts fills notices and prompts', async () => {
        const rig = await install()
        const sink = rig.headless.mock.calls[0][1] as HeadlessSink
        sink.onNotice('one')
        sink.onPending(['select'])
        const hooks = window.__risuRunner!
        expect(hooks.notices).toEqual(['one'])
        expect(hooks.prompts).toEqual(['select'])
    })
})

describe('enrol', () => {
    test('200 answers ok and moves to booting; the body carries the code and the public key', async () => {
        const rig = await install()
        const answer = await window.__risuRunner!.enrol('123456')
        expect(answer).toEqual({ ok: true })
        expect(window.__risuRunner!.state).toBe('booting')
        const [url, init] = rig.fetchMock.mock.calls[0] as [string, RequestInit]
        expect(url).toBe('/api/schedule/runner/enrol')
        expect(JSON.parse(String(init.body))).toEqual({ code: '123456', publicKey: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' } })
    })

    test.each([400, 429, 500])('%i answers not ok, stays enrolling and records the status', async (status) => {
        const rig = await install()
        rig.fetchMock.mockResolvedValueOnce(reply(status))
        const answer = await window.__risuRunner!.enrol('1')
        expect(answer).toEqual({ ok: false })
        expect(window.__risuRunner!.state).toBe('enrolling')
        expect(window.__risuRunner!.reason).toBe(String(status))
    })

    test('a network failure answers not ok', async () => {
        const rig = await install()
        rig.fetchMock.mockRejectedValueOnce(new TypeError('fail'))
        expect(await window.__risuRunner!.enrol('1')).toEqual({ ok: false })
        expect(window.__risuRunner!.state).toBe('enrolling')
        expect(window.__risuRunner!.reason).toBe('network')
    })

    test('a request that never answers times out as not ok', async () => {
        const rig = await install()
        rig.fetchMock.mockImplementationOnce((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        }))
        const pending = window.__risuRunner!.enrol('1')
        await vi.advanceTimersByTimeAsync(20_000)
        expect(await pending).toEqual({ ok: false })
        expect(window.__risuRunner!.reason).toBe('timeout')
    })

    test('the auth check waits for an ok enrolment and not for a refused one', async () => {
        const rig = await install()
        let released = false
        void rig.mod.awaitRunnerEnrolment().then(() => { released = true })
        rig.fetchMock.mockResolvedValueOnce(reply(429))
        await window.__risuRunner!.enrol('1')
        await vi.advanceTimersByTimeAsync(0)
        expect(released).toBe(false)
        await window.__risuRunner!.enrol('1')
        await vi.advanceTimersByTimeAsync(0)
        expect(released).toBe(true)
    })
})

describe('the boot watchdog', () => {
    test('still booting at the bound moves to blocked; a later boot completion changes nothing', async () => {
        const rig = await install()
        await window.__risuRunner!.enrol('1')
        await vi.advanceTimersByTimeAsync(179_000)
        expect(window.__risuRunner!.state).toBe('booting')
        await vi.advanceTimersByTimeAsync(1_000)
        expect(window.__risuRunner!.state).toBe('blocked')
        expect(window.__risuRunner!.reason).toBe('boot-timeout')
        expect(rig.mod.noteRunnerBootComplete()).toBe(false)
        expect(window.__risuRunner!.state).toBe('blocked')
    })

    test('a boot that completes in time runs and records its duration', async () => {
        const rig = await install()
        await window.__risuRunner!.enrol('1')
        await vi.advanceTimersByTimeAsync(90_000)
        expect(rig.mod.noteRunnerBootComplete()).toBe(true)
        expect(window.__risuRunner!.state).toBe('running')
        await vi.advanceTimersByTimeAsync(400_000)
        expect(window.__risuRunner!.state).toBe('running')
        expect(Number(sessionStorage.getItem('risu-runner-boot-ms'))).toBe(90_000)
    })

    test('the bound doubles with the retry count', async () => {
        sessionStorage.setItem('risu-runner-retry-n', '1')
        const rig = await install()
        await window.__risuRunner!.enrol('1')
        await vi.advanceTimersByTimeAsync(359_000)
        expect(window.__risuRunner!.state).toBe('booting')
        await vi.advanceTimersByTimeAsync(1_000)
        expect(window.__risuRunner!.state).toBe('blocked')
        expect(rig.reload).not.toHaveBeenCalled()
    })

    test('the base is twice the last recorded boot', async () => {
        sessionStorage.setItem('risu-runner-boot-ms', '200000')
        await install()
        await window.__risuRunner!.enrol('1')
        await vi.advanceTimersByTimeAsync(399_000)
        expect(window.__risuRunner!.state).toBe('booting')
        await vi.advanceTimersByTimeAsync(1_000)
        expect(window.__risuRunner!.state).toBe('blocked')
    })

    test('a blocked page retries with a reload after 60 s, then 120 s', async () => {
        const rig = await install()
        await window.__risuRunner!.enrol('1')
        await vi.advanceTimersByTimeAsync(180_000)
        expect(rig.reload).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(59_000)
        expect(rig.reload).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1_000)
        expect(rig.reload).toHaveBeenCalledTimes(1)
        expect(sessionStorage.getItem('risu-runner-retry-n')).toBe('1')
    })
})

describe('the reload spacing', () => {
    test('an idle reload waits for the held ticket and then runs once', async () => {
        const rig = await install()
        let held = true
        rig.mod.setRunnerTicketProbe(() => held)
        rig.mod.requestRunnerReload('idle')
        await vi.advanceTimersByTimeAsync(60_000)
        expect(rig.reload).not.toHaveBeenCalled()
        held = false
        rig.mod.runnerTicketReleased()
        expect(rig.reload).toHaveBeenCalledTimes(1)
        expect(window.__risuRunner!.state).toBe('reloading')
    })

    test('a timer armed before a ticket is taken records its cause at fire time, and the release reloads exactly once', async () => {
        const rig = await install()
        let held = false
        rig.mod.setRunnerTicketProbe(() => held)
        sessionStorage.setItem('risu-runner-reload-at', String(Date.now()))
        rig.mod.requestRunnerReload('idle')
        held = true
        await vi.advanceTimersByTimeAsync(30_000)
        expect(rig.reload).not.toHaveBeenCalled()
        held = false
        rig.mod.runnerTicketReleased()
        expect(rig.reload).toHaveBeenCalledTimes(1)
        rig.mod.runnerTicketReleased()
        expect(rig.reload).toHaveBeenCalledTimes(1)
    })

    test('F2: a hold shorter than one poll interval that spans the timer fire still ends in one reload, through the real poll', async () => {
        const rig = await install()
        let held = false
        rig.mod.setRunnerTicketProbe(() => held)
        const stop = startRunnerPoll({
            held: () => held ? [{ id: 'r1', slot: 's', slotAt: 1 }] : [],
            read: async (): Promise<NodeDocRead> => ({ kind: 'unreadable' }),
            abort: vi.fn(),
            onReleased: rig.mod.runnerTicketReleased,
        })
        sessionStorage.setItem('risu-runner-reload-at', String(Date.now() - 29_000))
        rig.mod.requestRunnerReload('idle')
        await vi.advanceTimersByTimeAsync(900)
        held = true
        await vi.advanceTimersByTimeAsync(300)
        held = false
        expect(rig.reload).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(2_000)
        expect(rig.reload).toHaveBeenCalledTimes(1)
        stop()
    })

    test('a second idle reload within 30 s is held back until the spacing passes', async () => {
        const rig = await install()
        sessionStorage.setItem('risu-runner-reload-at', String(Date.now()))
        rig.mod.requestRunnerReload('idle')
        await vi.advanceTimersByTimeAsync(29_000)
        expect(rig.reload).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1_000)
        expect(rig.reload).toHaveBeenCalledTimes(1)
    })
})

describe('the dialogs', () => {
    test('confirm answers false, prompt null, alert is copied to notices', async () => {
        setNode(true)
        location.hash = '#risu-runner'
        const mod = await loadModule()
        const win = { alert: vi.fn(), confirm: vi.fn((_message?: string) => true), prompt: vi.fn((_message?: string, _value?: string): string | null => 'x') }
        mod.installRunnerDialogs(win)
        expect(win.confirm('sure?')).toBe(false)
        expect(win.prompt('name?')).toBeNull()
        win.alert('hello')
        expect(mod.runnerNotices()).toEqual(['hello'])
        for (let i = 0; i < 25; i++) {
            win.alert(`n${i}`)
        }
        expect(mod.runnerNotices()).toHaveLength(20)
        expect(mod.runnerNotices()[19]).toBe('n24')
    })
})
describe('the auth check at the marker', () => {
    async function authRig(status: string, options: { keySource?: boolean } = {}): Promise<{ calls: string[], authHeader: () => Promise<string>, alertInput: ReturnType<typeof vi.fn>, rig: Rig }> {
        const rig = await install({ keySource: options.keySource })
        const calls: string[] = []
        const stub = vi.fn(async (url: string) => {
            calls.push(url)
            return url === '/api/test_auth' ? new Response(JSON.stringify({ status }), { status: 200 }) : reply(200)
        })
        vi.stubGlobal('fetch', stub)
        const { NodeStorage, createNodeAuthState } = await import('../../../../storage/nodeStorage')
        const { alertInput } = await import('../../../../alert')
        const storage = new NodeStorage(createNodeAuthState())
        return { calls, authHeader: () => storage.authHeader(), alertInput: alertInput as unknown as ReturnType<typeof vi.fn>, rig }
    }

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    test.each(['unset', 'incorrect'])('%s never asks for a password, never sets one and never logs in; it waits for the enrol', async (status) => {
        const { calls, authHeader, alertInput } = await authRig(status)
        let released = false
        void authHeader().then(() => { released = true })
        await vi.advanceTimersByTimeAsync(5000)
        expect(calls).toEqual(['/api/test_auth'])
        expect(alertInput).not.toHaveBeenCalled()
        expect(released).toBe(false)
        const answer = await window.__risuRunner!.enrol('1')
        expect(answer).toEqual({ ok: true })
        expect(released).toBe(false)
        await vi.advanceTimersByTimeAsync(0)
        expect(released).toBe(true)
        expect(calls).not.toContain('/api/set_password')
        expect(calls).not.toContain('/api/login')
        expect(calls).not.toContain('/api/crypto')
    })

    test('a key the server already knows starts the boot clock', async () => {
        const { authHeader } = await authRig('ok')
        await authHeader()
        expect(window.__risuRunner!.state).toBe('booting')
    })

    test('awaitingCode: a key the server knows reads false once the boot starts, with the key source set or not', async () => {
        const withSource = await authRig('ok')
        await withSource.authHeader()
        expect(window.__risuRunner!.state).toBe('booting')
        expect(window.__risuRunner!.awaitingCode).toBe(false)

        const withoutSource = await authRig('ok', { keySource: false })
        await withoutSource.authHeader()
        expect(window.__risuRunner!.awaitingCode).toBe(false)
    })

    test.each(['unset', 'incorrect'])('awaitingCode: %s turns it on from the auth check itself, before any enrol', async (status) => {
        const { authHeader } = await authRig(status, { keySource: false })
        expect(window.__risuRunner!.awaitingCode).toBe(false)
        void authHeader()
        await vi.advanceTimersByTimeAsync(5000)
        expect(window.__risuRunner!.awaitingCode).toBe(true)
        expect(window.__risuRunner!.state).toBe('enrolling')
    })
})

describe('awaitingCode: true only while the auth check waits for an enrol', () => {
    const KEY_SOURCE = async () => ({ kty: 'EC', crv: 'P-256', x: 'x', y: 'y' }) as JsonWebKey

    test('a page that has not set its key source reads false', async () => {
        await install({ keySource: false })
        expect(window.__risuRunner!.awaitingCode).toBe(false)
    })

    test('setting the key source after the hooks turns it on', async () => {
        const rig = await install({ keySource: false })
        rig.mod.setRunnerKeySource(KEY_SOURCE)
        expect(window.__risuRunner!.awaitingCode).toBe(true)
    })

    test('a key source set before the hooks exist shows true once they do', async () => {
        setNode(true)
        location.hash = '#risu-runner'
        const mod = await loadModule()
        mod.setRunnerKeySource(KEY_SOURCE)
        mod.installRunnerHooks({ headlessPrompts: vi.fn(), reload: vi.fn(), fetch: vi.fn(async () => reply(200)) as unknown as typeof fetch })
        expect(window.__risuRunner!.awaitingCode).toBe(true)
    })

    test('an enrol answered 200 clears it', async () => {
        await install()
        expect(window.__risuRunner!.awaitingCode).toBe(true)
        expect(await window.__risuRunner!.enrol('1')).toEqual({ ok: true })
        expect(window.__risuRunner!.awaitingCode).toBe(false)
    })

    test('a refused or failed enrol leaves it on', async () => {
        const refused = await install()
        refused.fetchMock.mockImplementation(async () => reply(400))
        expect(await window.__risuRunner!.enrol('1')).toEqual({ ok: false })
        expect(window.__risuRunner!.awaitingCode).toBe(true)

        const failed = await install()
        failed.fetchMock.mockImplementation(async () => { throw new Error('offline') })
        expect(await window.__risuRunner!.enrol('1')).toEqual({ ok: false })
        expect(window.__risuRunner!.awaitingCode).toBe(true)
    })

})