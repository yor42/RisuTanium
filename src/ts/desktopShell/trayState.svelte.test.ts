/**
 * The tray fact and its follower: the listener is registered before the window is asked, an event beats the answer, a
 * minimized window is not the tray and a failed query leaves the window visible. NEW behaviour: the module does not
 * exist on the base, so the evidence is the named mutants.
 */
import { flushSync } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { DESKTOP_WINDOW_HIDDEN_EVENT, followTray, type TrayBridge } from './desktopShellNative'
import { inTray, onTrayChange, setInTray, setWindowMinimized, windowMinimized } from './trayState.svelte'

function deferred<T>(): { promise: Promise<T>, resolve: (value: T) => void, reject: (error: Error) => void } {
    let resolve: (value: T) => void = () => {}
    let reject: (error: Error) => void = () => {}
    const promise = new Promise<T>((done, fail) => {
        resolve = done
        reject = fail
    })
    return { promise, resolve, reject }
}

async function flushMicrotasks(): Promise<void> {
    for (let i = 0; i < 10; i++) {
        await Promise.resolve()
    }
}

interface Rig {
    bridge: TrayBridge
    log: string[]
    listening: ReturnType<typeof deferred<void>>
    visible: ReturnType<typeof deferred<boolean>>
    minimized: ReturnType<typeof deferred<boolean>>
    emit: (payload: unknown) => void
    /** A resize or focus change of the window. */
    change: () => void
}

function rig(): Rig {
    const log: string[] = []
    const listening = deferred<void>()
    const visible = deferred<boolean>()
    const minimized = deferred<boolean>()
    let handler: ((event: { payload: unknown }) => void) | null = null
    let changed: (() => void) | null = null
    return {
        log,
        listening,
        visible,
        minimized,
        emit: (payload) => handler!({ payload }),
        change: () => changed!(),
        bridge: {
            onWindowChange: async (callback) => {
                changed = callback
            },
            listen: (event, callback) => {
                log.push(`listen ${event}`)
                handler = callback
                return listening.promise
            },
            isVisible: () => {
                log.push('isVisible')
                return visible.promise
            },
            isMinimized: () => {
                log.push('isMinimized')
                return minimized.promise
            },
        },
    }
}

async function answer(value: Rig, visible: boolean, minimized: boolean): Promise<void> {
    value.visible.resolve(visible)
    value.minimized.resolve(minimized)
    await flushMicrotasks()
}

afterEach(() => {
    setInTray(false)
    setWindowMinimized(false)
    vi.restoreAllMocks()
})

describe('followTray and a minimized window', () => {
    test.each([
        ['minimized', true],
        ['not minimized', false],
    ])('reads a %s window at the start', async (_name, minimized) => {
        const value = rig()
        value.listening.resolve()
        const done = followTray(value.bridge)
        await answer(value, true, minimized)
        await done
        expect(windowMinimized()).toBe(minimized)
    })

    test('asks again at each window change, and the tray fact stays as it was', async () => {
        const value = rig()
        value.listening.resolve()
        let minimized = false
        value.bridge.isMinimized = async () => minimized
        const done = followTray(value.bridge)
        value.visible.resolve(true)
        await done

        minimized = true
        value.change()
        await flushMicrotasks()
        expect(windowMinimized()).toBe(true)
        expect(inTray()).toBe(false)

        minimized = false
        value.change()
        await flushMicrotasks()
        expect(windowMinimized()).toBe(false)
    })

    test('only the latest question counts when the answers arrive out of order', async () => {
        const value = rig()
        value.listening.resolve()
        const answers: Array<ReturnType<typeof deferred<boolean>>> = []
        value.bridge.isMinimized = () => {
            const next = deferred<boolean>()
            answers.push(next)
            return next.promise
        }
        const done = followTray(value.bridge)
        await flushMicrotasks()
        value.change()
        answers[1].resolve(true)
        await flushMicrotasks()
        answers[0].resolve(false)
        value.visible.resolve(true)
        await done
        expect(windowMinimized()).toBe(true)

        value.change()
        value.change()
        answers[3].resolve(false)
        await flushMicrotasks()
        answers[2].resolve(true)
        await flushMicrotasks()
        expect(windowMinimized()).toBe(false)
    })

    test('a failed window-change registration leaves the tray followed', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const value = rig()
        value.listening.resolve()
        value.bridge.onWindowChange = () => Promise.reject(new Error('no events'))
        const done = followTray(value.bridge)
        await answer(value, false, false)
        await done
        expect(inTray()).toBe(true)
    })
})

describe('followTray', () => {
    test('asks the window only after the listener is registered', async () => {
        const value = rig()
        const done = followTray(value.bridge)
        await flushMicrotasks()
        expect(value.log).toEqual([`listen ${DESKTOP_WINDOW_HIDDEN_EVENT}`])
        expect(DESKTOP_WINDOW_HIDDEN_EVENT).toBe('desktop-window-hidden')
        value.listening.resolve()
        await flushMicrotasks()
        expect(value.log).toEqual([`listen ${DESKTOP_WINDOW_HIDDEN_EVENT}`, 'isVisible', 'isMinimized'])
        await answer(value, true, false)
        await done
    })

    test.each([
        ['hidden', false, false, true],
        ['minimized and reported not visible', false, true, false],
        ['visible', true, false, false],
    ])('reads a %s window', async (_name, visible, minimized, expected) => {
        const value = rig()
        value.listening.resolve()
        const done = followTray(value.bridge)
        await answer(value, visible, minimized)
        await done
        expect(inTray()).toBe(expected)
    })

    test.each([
        ['hidden', true, true],
        ['shown', false, false],
    ])('an event that says %s during the query wins over the answer', async (_name, payload, expected) => {
        const value = rig()
        value.listening.resolve()
        const done = followTray(value.bridge)
        await flushMicrotasks()
        value.emit(payload)
        // The answer says the opposite.
        await answer(value, payload, false)
        await done
        expect(inTray()).toBe(expected)
    })

    test('a later event moves the fact, and a payload that is not a boolean is ignored', async () => {
        const value = rig()
        value.listening.resolve()
        const done = followTray(value.bridge)
        await answer(value, true, false)
        await done
        value.emit(true)
        expect(inTray()).toBe(true)
        value.emit('yes')
        value.emit(undefined)
        expect(inTray()).toBe(true)
        value.emit(false)
        expect(inTray()).toBe(false)
    })

    test('a failed query is logged and leaves the window visible, and events still count', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
        const value = rig()
        value.listening.resolve()
        const done = followTray(value.bridge)
        await flushMicrotasks()
        value.visible.reject(new Error('no permission'))
        value.minimized.resolve(false)
        await done
        expect(inTray()).toBe(false)
        expect(logged).toHaveBeenCalledOnce()
        value.emit(true)
        expect(inTray()).toBe(true)
    })

    test('a failed registration is logged and leaves the window visible', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
        const value = rig()
        const done = followTray(value.bridge)
        value.listening.reject(new Error('no bridge'))
        await done
        expect(inTray()).toBe(false)
        expect(value.log).toEqual([`listen ${DESKTOP_WINDOW_HIDDEN_EVENT}`])
        expect(logged).toHaveBeenCalledOnce()
    })
})

describe('the tray fact', () => {
    test('notifies once per change, not for a repeated value, and not after removal', () => {
        const seen: boolean[] = []
        const off = onTrayChange((value) => seen.push(value))
        setInTray(false)
        setInTray(true)
        setInTray(true)
        setInTray(false)
        expect(seen).toEqual([true, false])
        off()
        setInTray(true)
        expect(seen).toEqual([true, false])
    })

    test('is reactive', () => {
        const seen: boolean[] = []
        const stop = $effect.root(() => {
            $effect(() => {
                seen.push(inTray())
            })
        })
        flushSync()
        setInTray(true)
        flushSync()
        stop()
        expect(seen).toEqual([false, true])
    })
})
