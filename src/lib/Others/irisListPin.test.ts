// @vitest-environment jsdom
/**
 * `pinListToEnd` keeps a scrolling list on its newest line while its own box shrinks. Compatibility guard for a new seam (on the base the
 * module does not exist, so a red base run would be an import failure and proves nothing). jsdom has no layout: the scroll metrics are
 * defined on the element and a stub ResizeObserver hands the test its callback.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { pinListToEnd } from './irisListPin'

type Callback = () => void
const observers: Array<{ callback: Callback, observed: Element[], disconnected: boolean }> = []

class StubResizeObserver {
    record: { callback: Callback, observed: Element[], disconnected: boolean }
    constructor(callback: Callback) {
        this.record = { callback, observed: [], disconnected: false }
        observers.push(this.record)
    }
    observe(el: Element) { this.record.observed.push(el) }
    disconnect() { this.record.disconnected = true }
    unobserve() {}
}

interface Metrics { scrollHeight: number, clientHeight: number, scrollTop: number }

function makeList(metrics: Metrics): HTMLElement {
    const el = document.createElement('div')
    Object.defineProperty(el, 'scrollHeight', { get: () => metrics.scrollHeight, configurable: true })
    Object.defineProperty(el, 'clientHeight', { get: () => metrics.clientHeight, configurable: true })
    Object.defineProperty(el, 'scrollTop', { get: () => metrics.scrollTop, set: (value: number) => { metrics.scrollTop = value }, configurable: true })
    return el
}

const fire = () => observers[observers.length - 1].callback()

beforeEach(() => {
    observers.length = 0
    vi.stubGlobal('ResizeObserver', StubResizeObserver)
})

afterEach(() => {
    vi.unstubAllGlobals()
    Object.defineProperty(window, 'visualViewport', { value: undefined, configurable: true })
})

describe('T4/T5 pinListToEnd', () => {
    test('a list resting at its end follows a shrinking box to the new end', () => {
        const metrics = { scrollHeight: 2000, clientHeight: 600, scrollTop: 1400 }
        const host = makeList(metrics)
        const stop = pinListToEnd(host)
        expect(observers[0].observed).toEqual([host])
        metrics.clientHeight = 330
        fire()
        expect(metrics.scrollTop).toBe(metrics.scrollHeight - metrics.clientHeight)
        stop()
    })

    test('a reader who scrolled up is not moved by a shrink', () => {
        const metrics = { scrollHeight: 2000, clientHeight: 600, scrollTop: 1400 }
        const host = makeList(metrics)
        const stop = pinListToEnd(host)
        metrics.scrollTop = 500
        host.dispatchEvent(new Event('scroll'))
        metrics.clientHeight = 330
        fire()
        expect(metrics.scrollTop).toBe(500)
        stop()
    })

    test('growth of the box never writes the scroll position', () => {
        const metrics = { scrollHeight: 2000, clientHeight: 330, scrollTop: 1670 }
        const host = makeList(metrics)
        const stop = pinListToEnd(host)
        metrics.clientHeight = 600
        fire()
        expect(metrics.scrollTop).toBe(1670)
        stop()
    })

    test('reaching the end again re-pins the list', () => {
        const metrics = { scrollHeight: 2000, clientHeight: 600, scrollTop: 1400 }
        const host = makeList(metrics)
        const stop = pinListToEnd(host)
        metrics.scrollTop = 500
        host.dispatchEvent(new Event('scroll'))
        metrics.scrollTop = 1399
        host.dispatchEvent(new Event('scroll'))
        metrics.clientHeight = 330
        fire()
        expect(metrics.scrollTop).toBe(1670)
        stop()
    })

    test('the disposer disconnects the observer and removes the scroll listener', () => {
        const metrics = { scrollHeight: 2000, clientHeight: 600, scrollTop: 1400 }
        const host = makeList(metrics)
        const removed = vi.spyOn(host, 'removeEventListener')
        const stop = pinListToEnd(host)
        stop()
        expect(observers[0].disconnected).toBe(true)
        expect(removed).toHaveBeenCalledWith('scroll', expect.any(Function))
    })

    test('without ResizeObserver nothing throws and the disposer still works', () => {
        vi.stubGlobal('ResizeObserver', undefined)
        const host = makeList({ scrollHeight: 100, clientHeight: 50, scrollTop: 50 })
        expect(() => pinListToEnd(host)()).not.toThrow()
    })

    test('a visual viewport resize re-pins a pinned list and leaves a scrolled-up list', () => {
        const listeners: Callback[] = []
        const viewport = { addEventListener: (_: string, cb: Callback) => listeners.push(cb), removeEventListener: vi.fn() }
        Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true })
        const metrics = { scrollHeight: 2000, clientHeight: 600, scrollTop: 1000 }
        const host = makeList(metrics)
        const stop = pinListToEnd(host)
        listeners[0]()
        expect(metrics.scrollTop).toBe(1400)
        metrics.scrollTop = 200
        host.dispatchEvent(new Event('scroll'))
        listeners[0]()
        expect(metrics.scrollTop).toBe(200)
        stop()
        expect(viewport.removeEventListener).toHaveBeenCalledWith('resize', listeners[0])
    })
})
