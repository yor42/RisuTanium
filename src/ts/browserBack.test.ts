// @vitest-environment jsdom
/**
 * The page's Back in a phone browser, against a model of the browser's history: `go` is asynchronous and counts from
 * the pending target, forward entries are kept until a push, and a user's Back skips entries that added another entry
 * without a touch (measured on a phone). The layers are a model too; the handlers' own tests cover the real ones.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { installBrowserBack, shouldInstallBrowserBack, SPARE_ENTRIES, type BrowserBackClock } from './browserBack'
import './caughtErrors'

// Every dependency is passed in; the real handlers would pull the whole app in.
vi.mock('./backHandlers', () => ({ dispatchLayers: () => false, openLayerCount: () => 0 }))

const clock: BrowserBackClock = {
    setTimeout: (fn, ms) => setTimeout(fn, ms) as unknown as number,
    clearTimeout: (id) => clearTimeout(id),
    setInterval: (fn, ms) => setInterval(fn, ms) as unknown as number,
    clearInterval: (id) => clearInterval(id),
}

interface FakeEntry {
    state: unknown
    skipped: boolean
}

class FakeHistory {
    /** Entry 0 is the page the user came from, entry 1 the app's first. */
    entries: FakeEntry[] = [{ state: null, skipped: false }, { state: null, skipped: false }]
    index = 1
    activated = false
    left = false
    goDelay = 1
    goCalls: number[] = []
    pushes = 0
    private pending: number | null = null

    get state(): unknown {
        return this.entries[this.index].state
    }

    pushState(state: unknown): void {
        if (!this.activated) {
            this.entries[this.index].skipped = true
        }
        this.entries.splice(this.index + 1)
        this.entries.push({ state, skipped: false })
        this.index++
        this.pushes++
    }

    replaceState(state: unknown): void {
        this.entries[this.index].state = state
    }

    go(delta: number): void {
        this.goCalls.push(delta)
        const target = (this.pending ?? this.index) + delta
        if (target < 0 || target >= this.entries.length) {
            return
        }
        this.pending = target
        setTimeout(() => {
            this.pending = null
            this.traverse(target)
        }, this.goDelay)
    }

    get moving(): boolean {
        return this.pending !== null
    }

    private traverse(target: number): void {
        this.index = target
        if (target === 0) {
            this.left = true
            return
        }
        window.dispatchEvent(new PopStateEvent('popstate', { state: this.entries[target].state }))
    }

    userBack(): void {
        this.activated = false
        let target = this.index - 1
        while (target > 0 && this.entries[target].skipped) {
            target--
        }
        this.traverse(target)
    }

    userForward(): void {
        if (this.index + 1 < this.entries.length) {
            this.activated = false
            this.traverse(this.index + 1)
        }
    }

    /** An in-page `#` link: the browser adds an entry with no state and reports it. */
    hashLink(): void {
        this.entries.splice(this.index + 1)
        this.entries.push({ state: null, skipped: false })
        this.index++
        window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
    }
}

interface Layer {
    /** 0 closes at once; otherwise the layer counts as open this long after its close starts. */
    closeMs: number
    /** A dialog that cannot be cancelled takes its presses and stays. */
    stubborn: boolean
    closing: boolean
}

class Layers {
    open: Layer[] = []
    dispatched = 0
    /** A registration that says it is open and takes no press. */
    silent = false

    add(layer: Partial<Layer> = {}): Layer {
        const added = { closeMs: 0, stubborn: false, closing: false, ...layer }
        this.open.push(added)
        return added
    }

    closeTop(): boolean {
        const top = this.open[this.open.length - 1]
        if (!top) {
            return false
        }
        if (top.stubborn || top.closing) {
            return true
        }
        if (top.closeMs > 0) {
            top.closing = true
            setTimeout(() => this.remove(top), top.closeMs)
        } else {
            this.remove(top)
        }
        return true
    }

    remove(layer: Layer): void {
        const at = this.open.indexOf(layer)
        if (at !== -1) {
            this.open.splice(at, 1)
        }
    }

    dispatch = (): boolean => {
        this.dispatched++
        return this.closeTop()
    }

    count = (): number => this.open.length + (this.silent ? 1 : 0)
}

let history: FakeHistory
let layers: Layers
let uninstall: (() => void) | null = null

function install(): void {
    uninstall = installBrowserBack({ history, clock, dispatchLayers: layers.dispatch, openLayerCount: layers.count, isTrusted: () => true })
}

function fire(type: string, init: { key?: string } = {}): void {
    window.dispatchEvent(Object.assign(new Event(type), init))
}

/** A user's touch: it activates the page and reaches the module. */
function touch(type = 'click', init: { key?: string } = {}): void {
    history.activated = true
    fire(type, init)
}

function wait(ms: number): void {
    vi.advanceTimersByTime(ms)
}

const settle = (): void => wait(5000)

const caughtSites = (): string[] => (window.__risuTaniumErrors ?? []).map((record) => record.site)

/** Opens one layer by a tap and lets the module catch up. */
function tapOpen(layer: Partial<Layer> = {}): Layer {
    touch()
    const added = layers.add(layer)
    settle()
    return added
}

function depth(): number {
    return history.index - 1
}

beforeEach(() => {
    vi.useFakeTimers()
    history = new FakeHistory()
    layers = new Layers()
})

afterEach(() => {
    uninstall?.()
    uninstall = null
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('shouldInstallBrowserBack', () => {
    const phone = { isNodeServer: true, isTauri: false, isMobile: true, isIOS: false, isRunner: false }

    test('a phone browser on the server build takes over Back, on iOS too', () => {
        expect(shouldInstallBrowserBack(phone)).toBe(true)
        expect(shouldInstallBrowserBack({ ...phone, isMobile: false, isIOS: true })).toBe(true)
    })

    test.each([
        ['a desktop browser', { isMobile: false }],
        ['a Tauri app', { isTauri: true }],
        ['a page without the server', { isNodeServer: false }],
        ['the runner page', { isRunner: true }],
    ])('%s is left alone', (_name, change) => {
        expect(shouldInstallBrowserBack({ ...phone, ...change })).toBe(false)
    })
})

describe('entries', () => {
    test('the install marks the current entry and keeps its other state', () => {
        history.entries[1].state = { other: 'x' }
        install()
        expect(history.state).toEqual({ other: 'x', risuBack: 0 })
        expect(history.index).toBe(1)
    })

    test('a touch with a layer open adds the layers plus the spare entries, in the next task', () => {
        install()
        layers.add()
        touch()
        expect(depth()).toBe(0)
        wait(0)
        expect(depth()).toBe(1 + SPARE_ENTRIES)
    })

    test('a touch with nothing open adds nothing', () => {
        install()
        touch()
        settle()
        expect(history.pushes).toBe(0)
        expect(history.goCalls).toEqual([])
    })

    test('a layer that no touch opened adds nothing', () => {
        install()
        layers.add()
        settle()
        expect(history.pushes).toBe(0)
    })

    test.each(['pointerup', 'touchend', 'keydown'])('%s counts as a touch, so a swipe with no click does', (type) => {
        install()
        layers.add()
        touch(type, { key: 'a' })
        wait(0)
        expect(depth()).toBe(1 + SPARE_ENTRIES)
    })

    test('Escape is no touch', () => {
        install()
        layers.add()
        touch('keydown', { key: 'Escape' })
        settle()
        expect(history.pushes).toBe(0)
    })

    test('an event that the user did not make is no touch', () => {
        uninstall = installBrowserBack({ history, clock, dispatchLayers: layers.dispatch, openLayerCount: layers.count })
        layers.add()
        touch()
        settle()
        expect(history.pushes).toBe(0)
    })

    test('a click whose handler stops propagation still counts', () => {
        install()
        const button = document.createElement('button')
        button.addEventListener('click', (event) => {
            event.stopPropagation()
            layers.add()
        })
        document.body.appendChild(button)
        history.activated = true
        button.click()
        wait(0)
        expect(depth()).toBe(1 + SPARE_ENTRIES)
        button.remove()
    })

    test('a layer that opens later, after a touch, gets its entries from the page check', () => {
        install()
        touch()
        wait(700)
        layers.add()
        wait(500)
        expect(depth()).toBe(1 + SPARE_ENTRIES)
    })

    test('a hidden page is not checked', () => {
        install()
        touch()
        wait(0)
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
        layers.add()
        settle()
        expect(history.pushes).toBe(0)
    })

    test('closing everything by a tap removes the entries, so one Back leaves', () => {
        install()
        const layer = tapOpen()
        touch()
        layers.remove(layer)
        settle()
        expect(depth()).toBe(0)
        history.userBack()
        expect(history.left).toBe(true)
    })

    test('uninstall stops listening and checking', () => {
        install()
        uninstall?.()
        uninstall = null
        layers.add()
        touch()
        history.userBack()
        settle()
        expect(history.pushes).toBe(0)
        expect(layers.dispatched).toBe(0)
    })
})

describe('Back', () => {
    test('closes the topmost layer and keeps the page', () => {
        install()
        tapOpen()
        const top = tapOpen()
        history.userBack()
        settle()
        expect(layers.open).toHaveLength(1)
        expect(layers.open).not.toContain(top)
        expect(history.left).toBe(false)
    })

    test('nothing is added inside a Back, so the next Back closes the next layer', () => {
        install()
        tapOpen()
        tapOpen()
        tapOpen()
        for (let left = 2; left >= 0; left--) {
            history.userBack()
            expect(history.left).toBe(false)
            expect(layers.open).toHaveLength(left)
        }
    })

    test.each([['at once', 0], ['after its closing animation', 300]])('after Back closed the last layer %s, exactly one more Back leaves', (_name, closeMs) => {
        install()
        tapOpen({ closeMs })
        history.userBack()
        settle()
        expect(history.left).toBe(false)
        expect(layers.open).toEqual([])
        history.userBack()
        expect(history.left).toBe(true)
    })

    test('after Back closed the last layer the entries go at once, without waiting for the page check', () => {
        install()
        tapOpen()
        history.userBack()
        wait(history.goDelay)
        expect(depth()).toBe(0)
    })

    test('a press that takes several steps uses the spare entries', () => {
        install()
        tapOpen({ stubborn: true })
        for (let press = 0; press < 1 + SPARE_ENTRIES - 1; press++) {
            history.userBack()
        }
        expect(history.left).toBe(false)
    })

    test('without a touch a dialog that stays can only take a bounded number of presses', () => {
        install()
        tapOpen({ stubborn: true })
        let presses = 0
        while (!history.left && presses < 20) {
            history.userBack()
            settle()
            presses++
        }
        expect(history.left).toBe(true)
        expect(presses).toBeLessThanOrEqual(1 + SPARE_ENTRIES + 1)
    })

    test('a press that nothing took, although a layer counts as open, clears the entries until the next touch', () => {
        install()
        layers.silent = true
        touch()
        settle()
        history.userBack()
        settle()
        expect(depth()).toBe(0)
        history.userBack()
        expect(history.left).toBe(true)
    })

    test('a touch adds entries again after such a press', () => {
        install()
        layers.silent = true
        touch()
        settle()
        history.userBack()
        settle()
        touch()
        wait(0)
        expect(depth()).toBe(1 + SPARE_ENTRIES)
    })
})

describe('the module’s own move', () => {
    test('while it is pending nothing is added and no second move starts', () => {
        install()
        const layer = tapOpen()
        history.goDelay = 900
        layers.remove(layer)
        wait(400)
        expect(history.goCalls).toHaveLength(1)
        const pushes = history.pushes
        touch()
        layers.add()
        wait(400)
        expect(history.pushes).toBe(pushes)
        expect(history.goCalls).toHaveLength(1)
        settle()
        expect(depth()).toBe(1 + SPARE_ENTRIES)
    })

    test('it does not erase the touch that is opening a layer', () => {
        install()
        const first = tapOpen()
        layers.remove(first)
        history.goDelay = 30
        // The tap's layer opens only after an await, so the first check finds nothing open and clears the entries.
        touch()
        wait(1)
        expect(history.moving).toBe(true)
        wait(100)
        expect(depth()).toBe(0)
        layers.add()
        wait(500)
        expect(depth()).toBe(1 + SPARE_ENTRIES)
        history.userBack()
        expect(history.left).toBe(false)
        expect(layers.open).toEqual([])
    })

    test('a check between touchend and click does not lose the click', () => {
        install()
        const first = tapOpen()
        layers.remove(first)
        history.goDelay = 30
        touch('touchend')
        wait(1)
        expect(history.moving).toBe(true)
        layers.add()
        fire('click')
        settle()
        expect(depth()).toBe(1 + SPARE_ENTRIES)
    })

    test('a Back that lands above the first entry while the move is pending closes the topmost layer', () => {
        install()
        const first = tapOpen()
        history.goDelay = 900
        layers.remove(first)
        wait(400)
        expect(history.moving).toBe(true)
        layers.add()
        history.userBack()
        expect(layers.open).toEqual([])
        expect(history.left).toBe(false)
        settle()
        expect(depth()).toBe(0)
        history.userBack()
        expect(history.left).toBe(true)
    })

    test('a move whose popstate never comes is tried again after a while', () => {
        install()
        const layer = tapOpen()
        const go = vi.spyOn(history, 'go').mockImplementation(() => {})
        layers.remove(layer)
        wait(400)
        expect(go).toHaveBeenCalledTimes(1)
        wait(600)
        expect(go).toHaveBeenCalledTimes(1)
        wait(1000)
        expect(go.mock.calls.length).toBeGreaterThan(1)
    })
})

describe('other entries', () => {
    test('a reload keeps the mark, and with nothing open the first check clears the entries', () => {
        history.activated = true
        for (let at = 1; at <= 3; at++) {
            history.pushState({ risuBack: at })
        }
        install()
        wait(500)
        expect(history.goCalls).toEqual([-3])
        settle()
        history.userBack()
        expect(history.left).toBe(true)
    })

    test('an in-page link is no Back, and the Back after it is one', () => {
        install()
        tapOpen()
        history.hashLink()
        settle()
        expect(layers.dispatched).toBe(0)
        history.userBack()
        expect(layers.dispatched).toBe(1)
        expect(layers.open).toEqual([])
    })

    test('Forward reopens nothing and closes nothing', () => {
        install()
        tapOpen()
        tapOpen()
        history.userBack()
        history.userForward()
        settle()
        expect(layers.dispatched).toBe(1)
        expect(layers.open).toHaveLength(1)
    })
})

describe('a history call that fails', () => {
    test('a refused push is recorded and nothing is thrown', () => {
        install()
        vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.spyOn(history, 'pushState').mockImplementation(() => { throw new Error('too many calls') })
        layers.add()
        touch()
        expect(() => settle()).not.toThrow()
        expect(caughtSites()).toContain('back.browserHistory')
    })

    test('a refused move is recorded, and a later check moves again', () => {
        install()
        const layer = tapOpen()
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const go = vi.spyOn(history, 'go').mockImplementationOnce(() => { throw new Error('refused') })
        layers.remove(layer)
        wait(1000)
        expect(go.mock.calls.length).toBeGreaterThan(1)
        expect(caughtSites()).toContain('back.browserHistory')
    })
})

describe('seeded random order of events', () => {
    function random(seed: number): () => number {
        let value = seed
        return () => {
            value = (value + 0x6D2B79F5) | 0
            let mixed = Math.imul(value ^ (value >>> 15), 1 | value)
            mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
            return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
        }
    }

    function run(seed: number): void {
        history = new FakeHistory()
        layers = new Layers()
        install()
        const next = random(seed)
        const pick = (n: number) => Math.floor(next() * n)
        const closeMs = () => (pick(3) === 0 ? pick(500) : 0)
        let mostOpen = 0
        let links = 0
        // Whether a touch has come since the user's last Back or Forward, tracked here and never read from the module.
        let touchedSince = false
        const tap = (type?: string) => { touchedSince = true; touch(type) }
        const steps = 1 + pick(20)
        for (let step = 0; step < steps && !history.left; step++) {
            history.goDelay = 1 + (pick(3) === 0 ? pick(900) : 0)
            switch (pick(11)) {
                case 0: tap(); layers.add({ closeMs: closeMs() }); break
                case 1: { tap(); setTimeout(() => layers.add({ closeMs: closeMs() }), pick(1500)); break }
                case 2: tap(pick(2) === 0 ? 'touchend' : 'click'); break
                case 3: { tap(); const top = layers.open[layers.open.length - 1]; if (top) layers.remove(top); break }
                case 4: tap(); layers.closeTop(); break
                case 5: layers.add({ stubborn: pick(4) === 0 }); break
                // The user does not navigate inside the instant a move of the module's own is pending: a press that
                // lands on mark 0 cannot be told apart from it (the recorded residue of the plan).
                case 6: if (!history.moving) { touchedSince = false; history.userBack() } break
                case 7: if (!history.moving) { touchedSince = false; history.userForward() } break
                case 8: if (!history.moving) { history.hashLink(); links++ } break
                case 9: {
                    // Everything closes and the next tap's layer opens late.
                    layers.open.length = 0
                    tap()
                    setTimeout(() => layers.add(), 50 + pick(1500))
                    break
                }
                default: wait(pick(1200))
            }
            mostOpen = Math.max(mostOpen, layers.open.length)
            wait(pick(3) === 0 ? pick(500) : pick(3))
        }
        history.goDelay = 1
        settle()
        settle()
        mostOpen = Math.max(mostOpen, layers.open.length)
        if (history.left) {
            return
        }
        if (layers.open.length === 0) {
            history.userBack()
            expect(history.left, `seed ${seed}: nothing open, one Back leaves`).toBe(true)
        } else if (touchedSince) {
            const top = layers.open[layers.open.length - 1]
            history.userBack()
            settle()
            expect(history.left, `seed ${seed}: a layer and a touch, Back stays`).toBe(false)
            if (!top.stubborn) {
                expect(layers.open, `seed ${seed}: Back closes the topmost layer`).not.toContain(top)
            }
        } else if (seed % 2 === 0) {
            const added = tapOpen()
            history.userBack()
            settle()
            expect(history.left, `seed ${seed}: a layer opened by a tap, Back stays`).toBe(false)
            expect(layers.open, `seed ${seed}: Back closes the topmost layer`).not.toContain(added)
        } else {
            const bound = mostOpen + SPARE_ENTRIES + links + 1
            let presses = 0
            while (!history.left && presses <= bound) {
                history.userBack()
                settle()
                presses++
            }
            expect(history.left, `seed ${seed}: without a touch ${bound} presses leave`).toBe(true)
        }
    }

    test('nothing open leaves in one Back, a tapped layer closes first, and Back alone always leaves', () => {
        for (let seed = 1; seed <= 600; seed++) {
            run(seed)
            uninstall?.()
            uninstall = null
            vi.clearAllTimers()
        }
    }, 30_000)
})
