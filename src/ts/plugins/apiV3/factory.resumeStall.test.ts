// @vitest-environment jsdom

/**
 * Whole-path model of a page that is frozen in the background and resumed: the REAL guest bridge script (taken from the
 * iframe's srcdoc) runs against the REAL host `SandboxHost` heartbeat. The clock is manual so a freeze can be modelled
 * as the clock moving while no timer runs, which is what an Android WebView does; the first timers after the resume then
 * see the whole paused interval as one gap.
 *
 * Labels: R = regression reproducer (fails on the pre-fix code), G = guard (a genuinely slow plugin still warns).
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { SandboxHost } from './factory'
import type { HeartbeatEvent } from './pluginWatchdog'

type Msg = Record<string, unknown>

let clock = 0
let visibility: 'visible' | 'hidden' = 'visible'
const docListeners = new Map<string, Array<() => void>>()
const rigs: SandboxHost[] = []

if (!('sandbox' in HTMLIFrameElement.prototype)) {
    Object.defineProperty(HTMLIFrameElement.prototype, 'sandbox', {
        configurable: true,
        get() { return { add() {} } },
    })
}

beforeEach(() => {
    clock = 1000
    visibility = 'visible'
    docListeners.clear()
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
    vi.spyOn(performance, 'now').mockImplementation(() => clock)
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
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

/** Starts the real guest script in a fake iframe window and wires both directions to the host. */
function makeWholePath(onHealth: (e: HeartbeatEvent) => void, isHealthOn?: () => boolean) {
    const host = new SandboxHost({}, undefined, onHealth, isHealthOn)
    rigs.push(host)
    const container = document.createElement('div')
    document.body.appendChild(container)
    host.run(container, '')
    const iframe = container.querySelector('iframe') as HTMLIFrameElement
    const hostWin = iframe.contentWindow as Window
    const srcdoc = iframe.srcdoc
    const script = srcdoc.slice(srcdoc.indexOf('>', srcdoc.indexOf('<script')) + 1, srcdoc.lastIndexOf('</script>'))

    const guestHandlers: Array<(event: { source: unknown, data: Msg }) => void> = []
    const guestDocListeners = new Map<string, Array<() => void>>()
    const parent = {
        postMessage: (data: Msg) => {
            const event = new MessageEvent('message', { data })
            Object.defineProperty(event, 'source', { value: hostWin })
            window.dispatchEvent(event)
        },
    }
    const guestWindow = {
        parent,
        addEventListener: (type: string, handler: (event: { source: unknown, data: Msg }) => void) => {
            if (type === 'message') guestHandlers.push(handler);
        },
        removeEventListener: () => {},
    }
    const guestDocument = {
        get visibilityState() { return visibility },
        querySelector: () => null,
        addEventListener: (type: string, handler: () => void) => {
            guestDocListeners.set(type, [...(guestDocListeners.get(type) ?? []), handler])
        },
    }
    vi.spyOn(hostWin, 'postMessage').mockImplementation(((data: Msg) => {
        for (const handler of guestHandlers) handler({ source: parent, data })
    }) as unknown as typeof hostWin.postMessage)

    new Function('window', 'document', script)(guestWindow, guestDocument)
    return { guestDocListeners }
}

/** Real time passing: both clocks move together in small steps so every timer runs on time. */
async function elapse(ms: number) {
    for (let done = 0; done < ms; done += 100) {
        clock += 100
        await vi.advanceTimersByTimeAsync(100)
    }
}

/** The page is suspended as a whole: wall time passes, no timer runs. */
function freezeFor(ms: number) {
    clock += ms
}

function backgroundAndReturn(guestDocListeners: Map<string, Array<() => void>>, pausedMs: number) {
    visibility = 'hidden'
    freezeFor(pausedMs)
    visibility = 'visible'
    for (const handler of guestDocListeners.get('visibilitychange') ?? []) handler()
}

describe('slow-plugin warning after the page returns from a frozen background', () => {
    test.each([0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100, 1200, 1300, 1400])('R-a: no warning for an idle plugin when the host resume runs before the first timers (WebView order seen on a Note 9), phase %i ms', async (phase) => {
        const events: HeartbeatEvent[] = []
        const rig = makeWholePath((e) => events.push(e))
        await elapse(12000 + phase)
        expect(events).toEqual([])
        visibility = 'hidden'
        freezeFor(300000)
        visibility = 'visible'
        // The host's visibilitychange handler runs first; the page's own timers run after it.
        document.dispatchEvent(new Event('visibilitychange'))
        for (const handler of rig.guestDocListeners.get('visibilitychange') ?? []) handler()
        await elapse(30000)
        expect(events).toEqual([])
    })

    test('G-b: the same with a short pause (10 s), below any suspend-gap rule (passes before and after)', async () => {
        const events: HeartbeatEvent[] = []
        makeWholePath((e) => events.push(e))
        await elapse(12000)
        visibility = 'hidden'
        freezeFor(10000)
        visibility = 'visible'
        document.dispatchEvent(new Event('visibilitychange'))
        await elapse(30000)
        expect(events).toEqual([])
    })

    test('G-c: a plugin that blocks the page for 5.5 s after the return still warns', async () => {
        const events: HeartbeatEvent[] = []
        makeWholePath((e) => events.push(e))
        await elapse(12000)
        visibility = 'hidden'
        freezeFor(300000)
        visibility = 'visible'
        document.dispatchEvent(new Event('visibilitychange'))
        await elapse(30000)
        expect(events).toEqual([])
        freezeFor(5500)
        await elapse(15000)
        expect(events.some((e) => e.state === 'slow')).toBe(true)
    })
})

describe('slow-plugin warning after the switch is turned on again', () => {
    async function offThenOn(events: HeartbeatEvent[], whileOff: () => Promise<void>) {
        let on = true
        makeWholePath((e) => events.push(e), () => on)
        await elapse(12000)
        on = false
        await elapse(2000)
        await whileOff()
        on = true
        await elapse(15000)
    }

    // reproducer: red when the switch is ignored or the guest keeps its stall measure across the off period
    test('a stall that happened while off is not reported', async () => {
        const events: HeartbeatEvent[] = []
        await offThenOn(events, async () => {
            // Below the host's suspend-gap rule, so only the resume can discard it.
            freezeFor(8000)
            await elapse(5000)
        })
        expect(events).toEqual([])
    })

    // compatibility guard: passes before and after
    test('a plugin that blocks the page for 5.5 s after the switch is on again still warns', async () => {
        const events: HeartbeatEvent[] = []
        await offThenOn(events, async () => {})
        expect(events).toEqual([])
        freezeFor(5500)
        await elapse(15000)
        expect(events.some((e) => e.state === 'slow')).toBe(true)
    })
})
