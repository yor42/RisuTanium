// @vitest-environment jsdom
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../ts/stores.svelte', () => {
    const DBState = $state({ db: { newMessageButtonStyle: 'bottom-center' } })
    const additionalFloatingActionButtons = $state([{ id: 'plugin', name: 'Plugin action', icon: '', iconType: 'none' as const, callback: vi.fn() }])
    const chatPanelStore = $state([{ id: 'panel', pluginName: 'Plugin', html: '<b>Panel</b>' }])
    return { DBState, additionalFloatingActionButtons, chatPanelStore }
})
vi.mock('../../lang', () => ({ language: { chatShellJumpLatest: 'Jump to latest', chatShellNewCount: (count: number) => `${count} new`, chatShellJumpLatestWithNew: (jump: string, n: string) => `${jump}, ${n}`, utility: { sideChatOpen: 'Open side chat' } } }))
vi.mock('../Others/PluginDefinedIcon.svelte', () => ({ default: () => ({}) }))
// The onboarding button reads the GUI reload store and the parser; here it is a stand-in that shows the props it got.
vi.mock('../Others/OnboardingFloatingButton.svelte', () => ({
    default: (anchor: Comment, props: { onclick: () => void, buttonClass?: string }) => {
        const button = document.createElement('button')
        button.setAttribute('data-test', 'onboarding-float')
        button.className = props.buttonClass ?? ''
        button.addEventListener('click', () => props.onclick())
        anchor.before(button)
        return {}
    },
}))

async function render(props: { visible: boolean, count: number, onclick: () => void, iris?: (() => void) | null, onheight?: (px: number) => void }) {
    const { default: ShellFloatingButtons } = await import('./ShellFloatingButtons.svelte')
    const target = document.createElement('div')
    const app = mount(ShellFloatingButtons, { target, props })
    flushSync()
    return { target, app, button: () => target.querySelector<HTMLButtonElement>('[data-part="chat-new-message"]') }
}

describe('ShellFloatingButtons', () => {
    // MC-1761: the shell ignores newMessageButtonStyle, so the attribute that placed the old pill is gone for every style.
    test.each(['bottom-center', 'bottom-right', 'bottom-left', 'floating-circle', 'right-center', 'top-bar'])('A1-18: the shell button ignores the %s style', async (style) => {
        const { DBState } = await import('../../ts/stores.svelte')
        Object.assign(DBState.db, { newMessageButtonStyle: style })
        const { target, app, button } = await render({ visible: true, count: 0, onclick: vi.fn() })
        expect(target.querySelectorAll('[data-part="chat-new-message"]')).toHaveLength(1)
        expect(button()?.dataset.style).toBeUndefined()
        await unmount(app)
    })
    test('A1-18: the button is named by the jump label and calls onclick', async () => {
        const onclick = vi.fn()
        const { app, button } = await render({ visible: true, count: 0, onclick })
        expect(button()?.getAttribute('aria-label')).toBe('Jump to latest')
        expect(button()?.querySelector('.badge')).toBeNull()
        button()?.click()
        expect(onclick).toHaveBeenCalledOnce()
        await unmount(app)
    })
    test('A1-18: a count is in the accessible name and shown as a badge, capped at 99+', async () => {
        const three = await render({ visible: true, count: 3, onclick: vi.fn() })
        expect(three.button()?.getAttribute('aria-label')).toBe('Jump to latest, 3 new')
        expect(three.button()?.querySelector('.badge')?.textContent).toBe('3')
        await unmount(three.app)
        const many = await render({ visible: true, count: 150, onclick: vi.fn() })
        expect(many.button()?.querySelector('.badge')?.textContent).toBe('99+')
        await unmount(many.app)
    })
    test('A1-18: nothing renders for the button while not visible, and plugin panels and actions still do', async () => {
        const { target, app, button } = await render({ visible: false, count: 4, onclick: vi.fn() })
        expect(button()).toBeNull()
        expect(target.querySelector('[data-plugin-chat-panel]')?.textContent).toBe('Panel')
        expect(target.querySelector('[aria-label="Plugin action"]')).not.toBeNull()
        await unmount(app)
    })
    // T-HANDLE-R: the base component has no `iris` prop, so the handle never renders there.
    test('T-HANDLE-R: the Iris handle renders first in the floating column and calls the opener', async () => {
        const iris = vi.fn()
        const { target, app } = await render({ visible: false, count: 0, onclick: vi.fn(), iris })
        const column = target.querySelector('[data-part="chat-floating-actions"]')
        const handle = target.querySelector<HTMLButtonElement>('[data-part="chat-iris-handle"]')
        expect(handle?.getAttribute('aria-label')).toBe('Open side chat')
        // MC-7001: the handle is icon-only; the name and the tooltip carry the words.
        expect(handle?.textContent?.trim()).toBe('')
        expect(handle?.getAttribute('title')).toBe('Open side chat')
        const icon = handle?.firstElementChild
        expect(icon?.tagName.toLowerCase()).toBe('svg')
        expect(icon?.getAttribute('width')).toBe('20')
        expect(icon?.getAttribute('aria-hidden')).toBe('true')
        expect(column?.firstElementChild).toBe(handle)
        handle?.click()
        expect(iris).toHaveBeenCalledOnce()
        await unmount(app)
    })
    test('T20: the handle is named "Open side chat" and keeps the handle part', async () => {
        const iris = vi.fn()
        const { target, app } = await render({ visible: false, count: 0, onclick: vi.fn(), iris })
        const handle = target.querySelector<HTMLButtonElement>('[data-part="chat-iris-handle"]')
        expect(handle?.getAttribute('aria-label')).toBe('Open side chat')
        expect(handle?.getAttribute('title')).toBe('Open side chat')
        handle?.click()
        expect(iris).toHaveBeenCalledOnce()
        await unmount(app)
    })
    test('guard: without the opener there is no handle, and the plugin actions still render', async () => {
        const { target, app } = await render({ visible: false, count: 0, onclick: vi.fn(), iris: null })
        expect(target.querySelector('[data-part="chat-iris-handle"]')).toBeNull()
        expect(target.querySelector('[aria-label="Plugin action"]')).not.toBeNull()
        await unmount(app)
    })
    test('guard: a plugin action keeps its visible name and its callback beside the icon-only handle', async () => {
        const { additionalFloatingActionButtons } = await import('../../ts/stores.svelte')
        const { target, app } = await render({ visible: false, count: 0, onclick: vi.fn(), iris: vi.fn() })
        const plugin = target.querySelector<HTMLButtonElement>('[aria-label="Plugin action"]')
        expect(plugin?.textContent?.trim()).toBe('Plugin action')
        expect(plugin?.hasAttribute('title')).toBe(false)
        plugin?.click()
        expect(additionalFloatingActionButtons[0].callback).toHaveBeenCalledOnce()
        await unmount(app)
    })
})

// #1250 item 1: the column publishes its measured height so the shell can clear the whole column at the top of the transcript.
describe('T2 the column publishes its measured height', () => {
    const callbacks: Array<() => void> = []
    const disconnects: number[] = []
    let height = 0
    class StubResizeObserver {
        constructor(callback: () => void) { callbacks.push(callback) }
        observe() {}
        disconnect() { disconnects.push(1) }
        unobserve() {}
    }

    beforeEach(async () => {
        callbacks.length = 0
        disconnects.length = 0
        height = 52
        vi.stubGlobal('ResizeObserver', StubResizeObserver)
        Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { get: () => height, configurable: true })
        const { additionalFloatingActionButtons } = await import('../../ts/stores.svelte')
        additionalFloatingActionButtons.length = 0
        additionalFloatingActionButtons.push({ id: 'plugin', name: 'Plugin action', icon: '', iconType: 'none' as const, callback: vi.fn() }, { id: 'second', name: 'Second action', icon: '', iconType: 'none' as const, callback: vi.fn() })
    })
    afterEach(() => {
        vi.unstubAllGlobals()
        delete (HTMLElement.prototype as unknown as Record<string, unknown>).offsetHeight
    })

    test('T2 a handle and two plugin buttons publish the offset height at mount and again on every observed resize, and 0 on unmount', async () => {
        const onheight = vi.fn()
        const { app } = await render({ visible: false, count: 0, onclick: vi.fn(), iris: vi.fn(), onheight })
        expect(onheight).toHaveBeenLastCalledWith(52)
        height = 150
        callbacks[callbacks.length - 1]()
        expect(onheight).toHaveBeenLastCalledWith(150)
        await unmount(app)
        expect(onheight).toHaveBeenLastCalledWith(0)
        expect(disconnects.length).toBeGreaterThan(0)
    })

    test('T2 a column that appears after mount attaches the observer and publishes (a plain element ref would never re-run)', async () => {
        const { additionalFloatingActionButtons } = await import('../../ts/stores.svelte')
        additionalFloatingActionButtons.length = 0
        const onheight = vi.fn()
        const { target, app } = await render({ visible: false, count: 0, onclick: vi.fn(), iris: null, onheight })
        expect(target.querySelector('[data-part="chat-floating-actions"]')).toBeNull()
        expect(callbacks).toHaveLength(0)
        expect(onheight).not.toHaveBeenCalled()
        height = 96
        additionalFloatingActionButtons.push({ id: 'late', name: 'Late action', icon: '', iconType: 'none' as const, callback: vi.fn() })
        flushSync()
        expect(target.querySelector('[data-part="chat-floating-actions"]')).not.toBeNull()
        expect(callbacks).toHaveLength(1)
        expect(onheight).toHaveBeenLastCalledWith(96)
        additionalFloatingActionButtons.length = 0
        flushSync()
        expect(onheight).toHaveBeenLastCalledWith(0)
        await unmount(app)
    })

    test('T2 without ResizeObserver the height is still published once and nothing throws', async () => {
        vi.stubGlobal('ResizeObserver', undefined)
        const onheight = vi.fn()
        const { app } = await render({ visible: false, count: 0, onclick: vi.fn(), iris: vi.fn(), onheight })
        expect(onheight).toHaveBeenCalledWith(52)
        await unmount(app)
        expect(onheight).toHaveBeenLastCalledWith(0)
    })
})

describe('SH2 the onboarding float in the shell column', () => {
    const character = { chaId: 'c', name: 'C', type: 'character' as const } as never
    const config = { enabled: true, mode: 'html' as const, questions: [], html: '<b>x</b>', floatingButton: true }

    beforeEach(async () => {
        const { additionalFloatingActionButtons } = await import('../../ts/stores.svelte')
        additionalFloatingActionButtons.length = 0
    })

    async function renderWith(onboarding: { char: never, config: typeof config } | null, onopenonboarding = vi.fn()) {
        const { default: ShellFloatingButtons } = await import('./ShellFloatingButtons.svelte')
        const target = document.createElement('div')
        const app = mount(ShellFloatingButtons, { target, props: { visible: false, count: 0, onclick: vi.fn(), onboarding, onopenonboarding } })
        flushSync()
        return { target, app, onopenonboarding }
    }

    test('SH2 R: the column exists for the onboarding float alone and a tap opens the onboarding', async () => {
        const { target, app, onopenonboarding } = await renderWith({ char: character, config })
        const column = target.querySelector('[data-part="chat-floating-actions"]')
        expect(column).not.toBeNull()
        const wrapper = column!.querySelector('[data-part="chat-onboarding-float"]')
        expect(wrapper).not.toBeNull()
        wrapper!.querySelector<HTMLButtonElement>('[data-test="onboarding-float"]')!.click()
        expect(onopenonboarding).toHaveBeenCalledOnce()
        await unmount(app)
    })

    test('SH2 G: without the prop there is no column and no float (passes before and after)', async () => {
        const { target, app } = await renderWith(null)
        expect(target.querySelector('[data-part="chat-floating-actions"]')).toBeNull()
        expect(target.querySelector('[data-part="chat-onboarding-float"]')).toBeNull()
        await unmount(app)
    })

    test('SH2 R: the float leads the column, ahead of the Iris handle', async () => {
        const { default: ShellFloatingButtons } = await import('./ShellFloatingButtons.svelte')
        const target = document.createElement('div')
        const app = mount(ShellFloatingButtons, { target, props: { visible: false, count: 0, onclick: vi.fn(), iris: vi.fn(), onboarding: { char: character, config }, onopenonboarding: vi.fn() } })
        flushSync()
        expect(target.querySelector('[data-part="chat-floating-actions"]')?.firstElementChild?.getAttribute('data-part')).toBe('chat-onboarding-float')
        await unmount(app)
    })
})
