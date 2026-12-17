// @vitest-environment jsdom

/**
 * The activity grid: what it draws from the daily token keys, its text alternatives, and how it depends on `db.statics`.
 *
 * MOCKED: `stores.svelte` (a plain reactive `DBState`, deep like the real one) and `buildActivityGrid`, wrapped so the
 * tests can count how often the grid is rebuilt. The component, the model and the language strings are real.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../ts/storage/database.svelte'

vi.mock(import('../../../ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state } as unknown as typeof import('../../../ts/stores.svelte')
})
const builds = vi.hoisted(() => ({ count: 0 }))
vi.mock('../../../ts/usage/activityGrid', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../../ts/usage/activityGrid')>()
    return {
        ...actual,
        buildActivityGrid: (...args: Parameters<typeof actual.buildActivityGrid>) => {
            builds.count++
            return actual.buildActivityGrid(...args)
        },
    }
})

import { language } from '../../../lang'
import { DBState } from '../../../ts/stores.svelte'
import ActivityGrid from './ActivityGrid.svelte'

const mounted: Array<ReturnType<typeof mount>> = []

function render(variant: 'compact' | 'full'): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(ActivityGrid, { target, props: { variant } }))
    flushSync()
    return target
}

function setStatics(statics: Record<string, number>): void {
    DBState.db = { statics } as unknown as Database
}

const cells = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('.plot [data-day]')]

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    vi.setSystemTime(new Date(2026, 5, 10, 12, 0, 0))
    builds.count = 0
})

afterEach(async () => {
    for (const instance of mounted.splice(0)) {
        await unmount(instance)
    }
    document.body.replaceChildren()
    vi.useRealTimers()
})

describe('what the grid draws', () => {
    test('the full grid draws a year of weeks ending today, with the later days of this week left out', () => {
        setStatics({})
        const root = render('full')
        expect(root.querySelectorAll('.cells > .cell')).toHaveLength(53 * 7)
        expect(cells(root)).toHaveLength(52 * 7 + 4)
    })

    test('days with tokens carry a level and the rest level 0', () => {
        setStatics({ 'u2|2026-06-10|chat|i': 800, 'u2|2026-06-09|chat|o': 100 })
        const root = render('full')
        const level = (day: string) => root.querySelector(`[data-day="${day}"]`)?.getAttribute('data-level')
        expect(level('2026-06-10')).toBe('4')
        expect(level('2026-06-09')).toBe('2')
        expect(level('2026-06-08')).toBe('0')
    })

    test('the screen-reader label states range, total, active days and the busiest day, and no cell is focusable', () => {
        setStatics({ 'u2|2026-06-10|chat|i': 800, 'u2|2026-06-09|chat|o': 100 })
        const root = render('full')
        const label = root.querySelector('[role="img"]')!.getAttribute('aria-label')!
        expect(label).toContain('900')
        expect(label).toContain('2 days')
        expect(label).toContain('800')
        expect(root.querySelectorAll('[tabindex], button, a')).toHaveLength(0)
        expect(root.querySelector('.cells')!.getAttribute('aria-hidden')).toBe('true')
    })

    test('with no data the label and the line below explain that the history starts empty', () => {
        setStatics({})
        const root = render('compact')
        expect(root.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe(language.usageStats.activityEmpty)
        expect(root.querySelector('.detail')!.textContent).toBe(language.usageStats.activityEmpty)
    })

    test('tapping a cell shows its date and token total, and a day without usage says so', () => {
        setStatics({ 'u2|2026-06-10|chat|i': 800 })
        const root = render('full')
        const tap = (day: string) => {
            root.querySelector(`[data-day="${day}"]`)!.dispatchEvent(new Event('pointerdown', { bubbles: true }))
            flushSync()
            return root.querySelector('.detail')!.textContent!
        }
        expect(tap('2026-06-10')).toContain('800')
        expect(tap('2026-06-08')).toBe(language.usageStats.activityNoDay(tap('2026-06-08').split(':')[0]))
    })
})

describe('how the grid depends on statics', () => {
    test('an in-place write to statics, whether to a day key it shows or to any other key, does not rebuild the grid', () => {
        setStatics({ 'u2|2026-06-10|chat|i': 800, messages: 1 })
        const root = render('full')
        const before = builds.count
        expect(before).toBeGreaterThan(0)
        const statics = DBState.db.statics as unknown as Record<string, number>
        statics['u2|2026-06-10|chat|i'] += 100
        statics['u2|2026-06-10|chat|o'] = 5
        statics.messages = 2
        statics.somethingElse = 1
        flushSync()
        expect(builds.count).toBe(before)
        expect(root.querySelector('[role="img"]')!.getAttribute('aria-label')).toContain('800')
    })

    test('replacing the statics object, as a clear does, rebuilds the grid and empties it', () => {
        setStatics({ 'u2|2026-06-10|chat|i': 800 })
        const root = render('full')
        const before = builds.count
        setStatics({})
        flushSync()
        expect(builds.count).toBeGreaterThan(before)
        expect(root.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe(language.usageStats.activityEmpty)
    })

    test('coming back to the front re-reads the keys written in place, and the next midnight moves today', () => {
        setStatics({ 'u2|2026-06-10|chat|i': 800 })
        const root = render('full')
        ;(DBState.db.statics as unknown as Record<string, number>)['u2|2026-06-10|chat|i'] = 1234
        document.dispatchEvent(new Event('visibilitychange'))
        flushSync()
        expect(root.querySelector('[role="img"]')!.getAttribute('aria-label')).toContain('1,234')
        vi.advanceTimersByTime(12 * 3600 * 1000 + 2000)
        flushSync()
        expect(root.querySelector('[data-day="2026-06-11"]')).not.toBeNull()
    })

    test('unmounting removes the midnight timer and the page listeners', async () => {
        setStatics({})
        const before = vi.getTimerCount()
        const instance = mount(ActivityGrid, { target: document.body, props: { variant: 'full' } })
        flushSync()
        expect(vi.getTimerCount()).toBe(before + 1)
        await unmount(instance)
        expect(vi.getTimerCount()).toBe(before)
    })
})

describe('how the compact grid measures its width', () => {
    const widthOf = { value: 0 }
    const reads = { count: 0 }
    let observers: FakeObserver[] = []

    class FakeObserver {
        disconnected = false
        constructor(readonly callback: () => void) {
            observers.push(this)
        }
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {
            this.disconnected = true
        }
    }

    const columns = (root: HTMLElement) => root.querySelectorAll('.cells > .cell').length / 7

    beforeEach(() => {
        observers = []
        reads.count = 0
        widthOf.value = 230
        Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
            configurable: true,
            get() {
                reads.count++
                return widthOf.value
            },
        })
    })

    afterEach(() => {
        Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
        vi.unstubAllGlobals()
    })

    test('(R) with a ResizeObserver the mount reads no width, and the columns follow the width the observer reports', () => {
        vi.stubGlobal('ResizeObserver', FakeObserver)
        setStatics({})
        const root = render('compact')
        expect(reads.count).toBe(0)
        expect(observers).toHaveLength(1)
        expect(columns(root)).toBe(20)

        observers[0].callback()
        flushSync()
        expect(reads.count).toBe(1)
        expect(columns(root)).toBe(14)

        widthOf.value = 135
        observers[0].callback()
        flushSync()
        expect(columns(root)).toBe(7)
    })

    test('with a ResizeObserver a window resize alone changes nothing, and the observer is disconnected on destroy', async () => {
        vi.stubGlobal('ResizeObserver', FakeObserver)
        setStatics({})
        const root = render('compact')
        observers[0].callback()
        flushSync()
        widthOf.value = 135
        window.dispatchEvent(new Event('resize'))
        flushSync()
        expect(columns(root)).toBe(14)

        await unmount(mounted.pop()!)
        expect(observers[0].disconnected).toBe(true)
    })

    test('(G) without a ResizeObserver the width is read at mount and on every window resize', () => {
        vi.stubGlobal('ResizeObserver', undefined)
        setStatics({})
        const root = render('compact')
        expect(columns(root)).toBe(14)

        widthOf.value = 135
        window.dispatchEvent(new Event('resize'))
        flushSync()
        expect(columns(root)).toBe(7)
    })

    test('past a year of weeks the cells grow square to span the width, up to a ceiling, and the weekday rows follow', () => {
        vi.stubGlobal('ResizeObserver', FakeObserver)
        setStatics({})
        const root = render('compact')
        const plot = root.querySelector<HTMLElement>('.plot')!
        const weekdays = root.querySelector<HTMLElement>('.weekdays')!

        widthOf.value = 30 + 600
        observers[0].callback()
        flushSync()
        expect(plot.style.getPropertyValue('--activity-cell')).toBe('11px')
        expect(columns(root)).toBe(43)

        widthOf.value = 30 + 1200
        observers[0].callback()
        flushSync()
        expect(columns(root)).toBe(53)
        expect(plot.style.getPropertyValue('--activity-cell')).toBe('19px')
        expect(weekdays.style.getPropertyValue('--activity-cell')).toBe('19px')

        widthOf.value = 30 + 4000
        observers[0].callback()
        flushSync()
        expect(plot.style.getPropertyValue('--activity-cell')).toBe('28px')
    })

    test('the full grid keeps the base cell at any width', () => {
        vi.stubGlobal('ResizeObserver', FakeObserver)
        setStatics({})
        widthOf.value = 4000
        const root = render('full')
        expect(root.querySelector<HTMLElement>('.plot')!.style.getPropertyValue('--activity-cell')).toBe('11px')
    })

    test('the full grid creates no observer', () => {
        vi.stubGlobal('ResizeObserver', FakeObserver)
        setStatics({})
        render('full')
        expect(observers).toHaveLength(0)
    })
})