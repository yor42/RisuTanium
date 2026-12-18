/**
 * The run keep-alive handle (#2195). Diagnostic tests of a new module: every dependency is injected and no timer is
 * ever advanced, so a release that waited for a page timer would fail them.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createRunKeepAlive } from '../runKeepAlive'

interface Rig {
    hidden: boolean
    live: number
    begun: number
    ends: Array<string | undefined>
    log: string[]
    notice: boolean
    fire: () => void
}

function rig() {
    const state: Rig = { hidden: false, live: 0, begun: 0, ends: [], log: [], notice: false, fire: () => { } }
    let listener: (() => void) | null = null
    const keepAlive = createRunKeepAlive({
        begin: () => {
            state.live += 1
            state.begun += 1
            state.log.push('begin')
            let ended = false
            return (outcome) => {
                if (ended) {
                    return
                }
                ended = true
                state.live -= 1
                state.ends.push(outcome)
                state.log.push('end')
            }
        },
        isHidden: () => state.hidden,
        onVisibility: (callback) => {
            listener = callback
            return () => {
                listener = null
            }
        },
        holdSave: () => {
            state.log.push(`hold(live=${state.live})`)
        },
        notifyNeedsYou: () => {
            state.notice = true
            state.log.push('notice')
        },
        cancelNeedsYou: () => {
            state.notice = false
            state.log.push('cancel')
        },
    })
    state.fire = () => listener?.()
    return { state, keepAlive, listening: () => listener !== null }
}

function setHidden(state: Rig, hidden: boolean): void {
    state.hidden = hidden
    state.fire()
}

beforeEach(() => {
    vi.useFakeTimers()
})

afterEach(() => {
    vi.useRealTimers()
})

describe('T6: the run handle', () => {
    test('begins one token at start while visible and none while hidden', () => {
        const hiddenRig = rig()
        hiddenRig.state.hidden = true
        hiddenRig.keepAlive.start()
        expect(hiddenRig.state.live).toBe(0)

        const visibleRig = rig()
        visibleRig.keepAlive.start()
        visibleRig.keepAlive.start()
        expect(visibleRig.state.live).toBe(1)
        expect(visibleRig.state.begun).toBe(1)
    })

    test('a wait that begins while hidden releases the token and posts the notice at once', () => {
        const { state, keepAlive } = rig()
        keepAlive.start()
        setHidden(state, true)
        expect(state.live).toBe(1)

        keepAlive.wait()

        expect(state.live).toBe(0)
        expect(state.notice).toBe(true)
        expect(vi.getTimerCount()).toBe(0)
    })

    test('a hide during a wait releases the token and posts the notice with no timer', () => {
        const { state, keepAlive } = rig()
        keepAlive.start()
        keepAlive.wait()
        expect(state.live).toBe(1)
        expect(state.notice).toBe(false)

        setHidden(state, true)

        expect(state.live).toBe(0)
        expect(state.notice).toBe(true)
        expect(vi.getTimerCount()).toBe(0)
    })

    test('a hide with no wait open keeps the token and posts nothing', () => {
        const { state, keepAlive } = rig()
        keepAlive.start()

        setHidden(state, true)

        expect(state.live).toBe(1)
        expect(state.notice).toBe(false)
    })

    test('becoming visible cancels the notice and takes the token again, once', () => {
        const { state, keepAlive } = rig()
        keepAlive.start()
        keepAlive.wait()
        setHidden(state, true)

        setHidden(state, false)
        state.fire()

        expect(state.notice).toBe(false)
        expect(state.live).toBe(1)
        expect(state.begun).toBe(2)
    })

    test('a wait that ends while hidden cancels the notice and stays released', () => {
        const { state, keepAlive } = rig()
        keepAlive.start()
        setHidden(state, true)
        const end = keepAlive.wait()

        end()

        expect(state.notice).toBe(false)
        expect(state.live).toBe(0)
        expect(state.begun).toBe(1)
    })

    test('a wait that ends while visible keeps the token and the end is idempotent', () => {
        const { state, keepAlive } = rig()
        keepAlive.start()
        const end = keepAlive.wait()
        const second = keepAlive.wait()

        end()
        end()
        expect(state.live).toBe(1)
        second()
        second()

        expect(state.live).toBe(1)
        expect(state.begun).toBe(1)
    })

    test('overlapping waits release at the first hidden wait and wait for the last end', () => {
        const { state, keepAlive } = rig()
        keepAlive.start()
        const first = keepAlive.wait()
        const second = keepAlive.wait()
        setHidden(state, true)
        expect(state.notice).toBe(true)

        first()
        expect(state.notice).toBe(true)
        second()
        expect(state.notice).toBe(false)
    })

    test('a wait before start posts the notice only while hidden and begins no token', () => {
        const { state, keepAlive } = rig()
        state.hidden = true

        const end = keepAlive.wait()
        expect(state.notice).toBe(true)
        expect(state.live).toBe(0)

        end()
        expect(state.notice).toBe(false)
        expect(state.live).toBe(0)
    })

    test('a wait before start does not begin a token when the page becomes visible without start', () => {
        const { state, keepAlive } = rig()
        keepAlive.wait()
        setHidden(state, true)
        setHidden(state, false)

        expect(state.live).toBe(0)
    })

    test('settled takes the save hold while hidden and holding a token, before the token ends', () => {
        const { state, keepAlive } = rig()
        keepAlive.start()
        setHidden(state, true)

        keepAlive.settled()
        keepAlive.finish()

        expect(state.log.indexOf('hold(live=1)')).toBeGreaterThan(-1)
        expect(state.log.indexOf('hold(live=1)')).toBeLessThan(state.log.indexOf('end'))
    })

    test('settled takes no hold while visible, or while the token is released', () => {
        const visible = rig()
        visible.keepAlive.start()
        visible.keepAlive.settled()
        expect(visible.state.log.some((entry) => entry.startsWith('hold'))).toBe(false)

        const released = rig()
        released.keepAlive.start()
        released.keepAlive.wait()
        setHidden(released.state, true)
        released.keepAlive.settled()
        expect(released.state.log.some((entry) => entry.startsWith('hold'))).toBe(false)
    })

    test('finish ends the token with the outcome, cancels the notice, unsubscribes and is idempotent', () => {
        const { state, keepAlive, listening } = rig()
        keepAlive.start()
        keepAlive.wait()
        setHidden(state, true)
        setHidden(state, false)
        keepAlive.wait()
        setHidden(state, true)

        keepAlive.finish('stopped')
        keepAlive.finish('failed')

        expect(state.notice).toBe(false)
        expect(state.live).toBe(0)
        expect(listening()).toBe(false)
        const finalEnds = state.ends.filter((outcome) => outcome !== undefined)
        expect(finalEnds).toEqual([])
    })

    test('finish while a token is held records the outcome once', () => {
        const { state, keepAlive } = rig()
        keepAlive.start()

        keepAlive.finish('stopped')
        keepAlive.finish('failed')

        expect(state.ends).toEqual(['stopped'])
    })

    test('nothing begins after finish, whatever the page or a wait does', () => {
        const { state, keepAlive } = rig()
        keepAlive.start()
        keepAlive.finish()

        keepAlive.start()
        setHidden(state, false)
        keepAlive.wait()()

        expect(state.begun).toBe(1)
        expect(state.live).toBe(0)
    })

    test('a hide while a wait is open before start posts the notice (the pre-send question)', () => {
        const { state, keepAlive } = rig()
        keepAlive.wait()

        setHidden(state, true)

        expect(state.notice).toBe(true)
        expect(state.live).toBe(0)
    })
})
