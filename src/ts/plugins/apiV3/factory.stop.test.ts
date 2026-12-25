// @vitest-environment jsdom

/**
 * What a stopped `SandboxHost` answers the host code still waiting on one of its callbacks. The guest is never run:
 * its messages are dispatched by hand and its window's `postMessage` is recorded.
 *
 * Labels: R = regression reproducer (the callbacks hang, or the module is missing, on the base), G = guard.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { answerWhenStopped } from './callbackStopAnswers'
import { SandboxHost } from './factory'

type Callback = (...args: unknown[]) => Promise<unknown>

// jsdom has no iframe `sandbox` token list; `SandboxHost.run` only adds tokens to it.
if (!('sandbox' in HTMLIFrameElement.prototype)) {
    Object.defineProperty(HTMLIFrameElement.prototype, 'sandbox', {
        configurable: true,
        get() { return { add() {} } },
    })
}

beforeEach(() => {
    // jsdom lacks it, and the host tests each posted value against it.
    vi.stubGlobal('ImageBitmap', class {})
})

afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
    vi.restoreAllMocks()
})

/** A running host and the callback wrappers its page handed over, one per id. */
async function rig(ids: string[]) {
    const kept: Callback[] = []
    const host = new SandboxHost({ keep: (callback: Callback) => { kept.push(callback) } })
    const container = document.createElement('div')
    document.body.appendChild(container)
    host.run(container, '')
    const win = (container.querySelector('iframe') as HTMLIFrameElement).contentWindow as Window
    const posted: { type?: string }[] = []
    vi.spyOn(win, 'postMessage').mockImplementation(((message: { type?: string }) => {
        posted.push(message)
    }) as unknown as typeof win.postMessage)
    for (const id of ids) {
        const event = new MessageEvent('message', { data: { type: 'CALL_ROOT', method: 'keep', reqId: `r-${id}`, args: [{ __type: 'CALLBACK_REF', id }] } })
        Object.defineProperty(event, 'source', { value: win })
        window.dispatchEvent(event)
    }
    await vi.waitFor(() => expect(kept).toHaveLength(ids.length))
    const invokes = () => posted.filter((message) => message.type === 'INVOKE_CALLBACK').length
    return { host, kept, invokes }
}

describe('callbacks of a stopped host', () => {
    test('R1: a pending callback settles with undefined, or with the answer set for it', async () => {
        const { host, kept: [plain, answered], invokes } = await rig(['plain', 'answered'])
        answerWhenStopped(answered, (args) => args[0])

        const first = plain('a')
        const second = answered('b')
        expect(invokes()).toBe(2)
        host.terminate()

        await expect(first).resolves.toBeUndefined()
        await expect(second).resolves.toBe('b')
    })

    test('R1: an answer that throws rejects its own call only', async () => {
        const { host, kept: [broken, after] } = await rig(['broken', 'after'])
        answerWhenStopped(broken, () => { throw new Error('no answer') })
        answerWhenStopped(after, () => 'still settled')

        const first = broken()
        const second = after()
        const rejected = expect(first).rejects.toThrow('no answer')
        expect(() => host.terminate()).not.toThrow()

        await rejected
        await expect(second).resolves.toBe('still settled')
    })

    test('R2: a callback invoked after termination settles at once and posts nothing', async () => {
        const { host, kept: [plain, answered], invokes } = await rig(['late', 'late-answered'])
        answerWhenStopped(answered, (args) => args[0])
        host.terminate()

        await expect(plain('x')).resolves.toBeUndefined()
        await expect(answered('y')).resolves.toBe('y')
        expect(invokes()).toBe(0)
    })

    test('R2: the host still names its own callbacks after termination', async () => {
        const first = await rig(['mine'])
        const second = await rig(['theirs'])
        first.host.terminate()

        expect(first.host.ownsCallback(first.kept[0])).toBe(true)
        expect(first.host.ownsCallback(second.kept[0])).toBe(false)
        second.host.terminate()
    })
})
