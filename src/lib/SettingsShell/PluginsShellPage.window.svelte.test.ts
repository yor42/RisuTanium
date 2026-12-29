// @vitest-environment jsdom

/**
 * The Plugins page with 200 plugins: only the rows near the view are in the page, an open row keeps what is typed in it
 * when it is scrolled away and back, Move up and Move down keep the focus on the moved row, and a drag names places in
 * the whole list while most rows are not mounted. The REAL page over a `$state` store; layout is faked the way the other
 * window tests do. "regression reproducer:" titles fail against the page that mounted every row; "guard:" titles hold
 * what that page already did.
 *
 * MOCKED: the plugin runtime, the alerts, `stores.svelte`, the toast host, the Plugin Manager offer and `fetch`.
 */
import 'src/ts/polyfill'
import { flushSync, mount, tick, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../ts/storage/database.svelte'
import type { RisuPlugin } from '../../ts/plugins/plugins.svelte'

vi.mock(import('../../ts/alert'), () => ({
    alertConfirm: vi.fn(async () => true),
    alertSelect: vi.fn(async () => '2'),
    alertError: vi.fn(),
    alertNormal: vi.fn(),
    alertInput: vi.fn(async () => ''),
    alertStore: writable({ type: 'none', msg: '' }),
}) as unknown as typeof import('../../ts/alert'))
vi.mock(import('../../ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selectedCharID: writable(0), hotReloading: [] as string[] } as unknown as typeof import('../../ts/stores.svelte')
})
vi.mock(import('../../ts/plugins/plugins.svelte'), () => ({
    importPlugin: vi.fn(), loadPlugins: vi.fn(), togglePluginEnabled: vi.fn(), updatePlugin: vi.fn(async () => true),
}) as unknown as typeof import('../../ts/plugins/plugins.svelte'))
vi.mock(import('../../ts/plugins/apiV3/developMode'), () => ({ hotReloadPluginFiles: vi.fn() }) as unknown as typeof import('../../ts/plugins/apiV3/developMode'))
vi.mock(import('../../ts/toast/toastHost.svelte'), () => ({ postUndoToast: vi.fn(), postToast: vi.fn() }) as unknown as typeof import('../../ts/toast/toastHost.svelte'))
vi.mock(import('../../ts/pluginImport/offer'), () => ({
    pluginManagerOfferState: () => 'hidden', importPluginManagerAliases: vi.fn(), dismiss: vi.fn(),
}) as unknown as typeof import('../../ts/pluginImport/offer'))
vi.mock(import('../../ts/pluginImport/run'), () => ({ pluginImportRunning: () => false }) as unknown as typeof import('../../ts/pluginImport/run'))

import { DBState } from '../../ts/stores.svelte'
import { setWindowGeometryForTests } from '../../ts/windowing/windowHost.svelte'
import Page from './PluginsShellPage.svelte'

const COUNT = 200
/** Row height in the faked layout: the page's own estimate for a row while arranging, so places and scroll agree. */
const PITCH = 110
let frames: (() => void)[] = []
let bandShift = 0
let scroller: HTMLElement
const mounted: Array<ReturnType<typeof mount>> = []

function plugin(index: number): RisuPlugin {
    return {
        // Two plugins may carry one name; the rows must still be told apart.
        name: index === 7 ? 'plugin-6' : `plugin-${index}`, displayName: `Plugin ${index}`, script: '', version: '3.0',
        arguments: { text: 'string' }, realArg: { text: `value ${index}` }, customLink: [], argMeta: {}, enabled: true,
    } as unknown as RisuPlugin
}

function runFrames(): void {
    const pending = frames
    frames = []
    for (const frame of pending) frame()
    flushSync()
}

async function settle(): Promise<void> {
    for (let round = 0; round < 4; round++) {
        flushSync()
        await tick()
        await Promise.resolve()
        runFrames()
    }
}

async function scrollTo(px: number): Promise<void> {
    bandShift = px
    window.dispatchEvent(new Event('scroll'))
    scroller.dispatchEvent(new Event('scroll'))
    await settle()
}

const rect = (top: number, height: number): DOMRect => ({ top, bottom: top + height, left: 0, right: 300, width: 300, height, x: 0, y: top, toJSON: () => ({}) })

async function mountPage(): Promise<HTMLElement> {
    scroller = document.createElement('div')
    scroller.setAttribute('data-part', 'settings-page-scroll')
    scroller.setPointerCapture = () => {}
    scroller.releasePointerCapture = () => {}
    scroller.hasPointerCapture = () => false
    document.body.appendChild(scroller)
    const target = document.createElement('div')
    scroller.appendChild(target)
    mounted.push(mount(Page, { target }))
    await settle()
    return target
}

const rows = (target: HTMLElement) => Array.from(target.querySelectorAll<HTMLElement>('[data-part="settings-plugins-item"]'))
const titleOf = (row: Element) => row.querySelector('[data-part="settings-plugin-name"]')!.textContent!
const row = (target: HTMLElement, index: number) => rows(target).find((entry) => titleOf(entry) === `Plugin ${index}`)
const part = (root: Element, name: string) => root.querySelector<HTMLElement>(`[data-part="${name}"]`)!
const order = () => DBState.db.plugins.map((entry) => entry.displayName)

async function arrange(target: HTMLElement): Promise<void> {
    part(target, 'settings-plugins-arrange').click()
    await settle()
}

beforeEach(() => {
    localStorage.clear()
    frames = []
    bandShift = 0
    DBState.db = { plugins: Array.from({ length: COUNT }, (_, index) => plugin(index)), currentPluginProvider: '' } as unknown as Database
    setWindowGeometryForTests({
        rectOf: () => ({ top: -bandShift, height: 600 }),
        viewport: () => 600,
        scrollBy: () => {},
        schedule: (callback) => {
            frames.push(callback)
            return () => { frames = frames.filter((frame) => frame !== callback) }
        },
    })
})

afterEach(async () => {
    for (const app of mounted.splice(0)) await unmount(app)
    document.body.innerHTML = ''
    setWindowGeometryForTests(undefined)
})

describe('the windowed plugin list', () => {
    test('regression reproducer: 200 plugins mount only the rows near the view, in list order, and say their place', async () => {
        const target = await mountPage()
        const names = rows(target).map(titleOf)
        expect(names.length).toBeGreaterThan(0)
        expect(names.length).toBeLessThan(30)
        expect(names).toEqual(names.map((_, index) => `Plugin ${index}`))
        const wrapper = rows(target)[1].closest('[role="listitem"]')!
        expect(wrapper.getAttribute('aria-posinset')).toBe('2')
        expect(wrapper.getAttribute('aria-setsize')).toBe(String(COUNT))
    })

    test('guard: an open row keeps its settings open and its unsaved text when it is scrolled away and back', async () => {
        const target = await mountPage()
        part(row(target, 2)!, 'settings-plugin-settings-toggle').click()
        await settle()
        const field = row(target, 2)!.querySelector<HTMLInputElement>('input[type="text"]')!
        field.value = 'typed'
        field.dispatchEvent(new Event('input', { bubbles: true }))

        await scrollTo(20000)
        await scrollTo(0)

        expect(row(target, 2)!.querySelector<HTMLInputElement>('input[type="text"]')).toBe(field)
        expect(field.value).toBe('typed')
        expect(part(row(target, 2)!, 'settings-plugin-settings-toggle').getAttribute('aria-expanded')).toBe('true')
        expect(DBState.db.plugins[2].realArg.text).toBe('value 2')
    })

    test('guard: an entry that leaves and returns (remove, Undo) and an updated entry come back closed', async () => {
        const target = await mountPage()
        part(row(target, 2)!, 'settings-plugin-settings-toggle').click()
        await settle()
        const entry = DBState.db.plugins[2]
        DBState.db.plugins = DBState.db.plugins.filter((other) => other !== entry)
        await settle()
        expect(row(target, 2)).toBeUndefined()
        DBState.db.plugins = [entry, ...DBState.db.plugins]
        await settle()
        expect(part(row(target, 2)!, 'settings-plugin-settings-toggle').getAttribute('aria-expanded')).toBe('false')

        part(row(target, 2)!, 'settings-plugin-settings-toggle').click()
        await settle()
        DBState.db.plugins[0] = plugin(2)
        await settle()
        expect(part(row(target, 2)!, 'settings-plugin-settings-toggle').getAttribute('aria-expanded')).toBe('false')
    })

    test('guard: text typed in an open row is saved when the row leaves the page with it', async () => {
        const target = await mountPage()
        part(row(target, 2)!, 'settings-plugin-settings-toggle').click()
        await settle()
        const field = row(target, 2)!.querySelector<HTMLInputElement>('input[type="text"]')!
        field.value = 'typed'
        field.dispatchEvent(new Event('input', { bubbles: true }))
        await arrange(target)
        expect(DBState.db.plugins[2].realArg.text).toBe('typed')
    })

    test('regression reproducer: Move down and Move up keep the focus on the moved row, also at the end of the list', async () => {
        const target = await mountPage()
        await arrange(target)
        const press = async (index: number, name: string) => {
            const button = part(row(target, index)!, name)
            button.focus()
            button.click()
            await settle()
        }
        await press(3, 'settings-plugin-move-down')
        expect(order().slice(2, 6)).toEqual(['Plugin 2', 'Plugin 4', 'Plugin 3', 'Plugin 5'])
        expect(document.activeElement).toBe(part(row(target, 3)!, 'settings-plugin-move-down'))

        await press(1, 'settings-plugin-move-up')
        expect(order()[0]).toBe('Plugin 1')
        // Move up is disabled on the first row, so its other button holds the focus.
        expect(document.activeElement).toBe(part(row(target, 1)!, 'settings-plugin-move-down'))
    })

    describe('dragging', () => {
        let spy: ReturnType<typeof vi.spyOn>
        beforeEach(() => {
            // Each mounted row sits at its place in the whole list, minus the scroll.
            spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
                if (this.getAttribute('data-part') !== 'settings-plugins-item') return rect(0, 600)
                return rect(order().indexOf(titleOf(this)) * PITCH - bandShift, PITCH - 10)
            })
        })
        afterEach(() => spy.mockRestore())

        function pointer(type: string, clientY: number): MouseEvent {
            const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY, button: 0 })
            Object.defineProperties(event, { pointerId: { value: 1 }, isPrimary: { value: true } })
            return event
        }

        test('guard: pressing and releasing a grip far down the list, with the rows above not mounted, moves nothing', async () => {
            const target = await mountPage()
            await arrange(target)
            await scrollTo(100 * PITCH)
            const list = DBState.db.plugins
            const grip = part(row(target, 102)!, 'settings-plugin-grip')
            grip.dispatchEvent(pointer('pointerdown', 2 * PITCH + 60))
            scroller.dispatchEvent(pointer('pointerup', 2 * PITCH + 60))
            await settle()
            expect(DBState.db.plugins).toBe(list)
        })

        test('guard: a row dragged to a place that was not mounted when the drag began lands there', async () => {
            const target = await mountPage()
            await arrange(target)
            part(row(target, 1)!, 'settings-plugin-grip').dispatchEvent(pointer('pointerdown', PITCH + 60))
            await scrollTo(150 * PITCH)
            // Just above the middle of row 153, so the drop is the line between 152 and 153.
            scroller.dispatchEvent(pointer('pointermove', 3 * PITCH + 30))
            scroller.dispatchEvent(pointer('pointerup', 3 * PITCH + 30))
            await settle()
            expect(order().slice(150, 154)).toEqual(['Plugin 151', 'Plugin 152', 'Plugin 1', 'Plugin 153'])
            expect(new Set(order()).size).toBe(COUNT)
        })
    })
})
