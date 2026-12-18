// @vitest-environment jsdom
/**
 * V5: the Quick Chat shortcut section with the real component and the real controller. Only the native call is
 * injected, so the rendered text, the toggle and the recorder go through the real state.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { language } from 'src/lang'
import { createQuickChatController } from 'src/ts/quickChat/shortcutController.svelte'
import type { NativeCall } from 'src/ts/quickChat/shortcutNative'
import { readShortcutPrefs, writeShortcutPrefs } from 'src/ts/quickChat/shortcutPrefs'
import QuickChatShortcutSection from './QuickChatShortcutSection.svelte'

const mounted: Array<ReturnType<typeof mount>> = []

interface Fake {
    call: NativeCall
    log: string[]
    answers: Map<string, () => unknown>
    gate: { promise: Promise<void> | null }
}

function fake(): Fake {
    const state: Fake = { call: async () => null, log: [], answers: new Map(), gate: { promise: null } }
    state.call = async (command, args) => {
        const accelerator = typeof args?.accelerator === 'string' ? args.accelerator : ''
        state.log.push(accelerator === '' ? command : `${command} ${accelerator}`)
        if (state.gate.promise) {
            await state.gate.promise
        }
        const answer = state.answers.get(command)
        if (answer) {
            return answer()
        }
        return command === 'quick_chat_shortcut_status' || command === 'quick_chat_shortcut_clear' ? null : accelerator
    }
    return state
}

async function settle(): Promise<void> {
    for (let round = 0; round < 4; round++) {
        flushSync()
        await tick()
        await Promise.resolve()
    }
}

function show(controller: ReturnType<typeof createQuickChatController>): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(QuickChatShortcutSection, { target, props: { controller } }))
    flushSync()
    return target
}

const toggleOf = (target: HTMLElement) => target.querySelector<HTMLInputElement>('[data-quickchat-toggle]')!
const chordOf = (target: HTMLElement) => target.querySelector<HTMLButtonElement>('[data-quickchat-chord]')!
const statusOf = (target: HTMLElement) => target.querySelector('[data-quickchat-status]')!.textContent

function keydown(el: Element, init: KeyboardEventInit): KeyboardEvent {
    const ev = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
    el.dispatchEvent(ev)
    flushSync()
    return ev
}

beforeEach(() => localStorage.clear())

afterEach(async () => {
    for (const app of mounted.splice(0)) {
        await unmount(app)
    }
    document.body.replaceChildren()
})

describe('V5 section', () => {
    test('a fresh device shows the toggle off with the Ctrl+Shift+Space caps and no status', () => {
        const target = show(createQuickChatController({ call: fake().call, isDesktop: true }))
        expect(toggleOf(target).checked).toBe(false)
        expect([...chordOf(target).querySelectorAll('kbd')].map((kbd) => kbd.textContent)).toEqual(['Ctrl', 'Shift', 'Space'])
        expect(statusOf(target)).toBe('')
        expect(target.textContent).toContain(language.quickChatShortcutHelp)
    })

    test('turning the toggle on sets the chord and keeps the box checked', async () => {
        const native = fake()
        const target = show(createQuickChatController({ call: native.call, isDesktop: true }))
        toggleOf(target).click()
        await settle()
        expect(native.log).toEqual(['quick_chat_shortcut_set Ctrl+Shift+Space'])
        expect(toggleOf(target).checked).toBe(true)
        expect(readShortcutPrefs().enabled).toBe(true)
    })

    test('a rejected change shows the localized error and leaves the box unchecked', async () => {
        const native = fake()
        native.answers.set('quick_chat_shortcut_set', () => {
            throw { kind: 'register', detail: 'held elsewhere' }
        })
        const target = show(createQuickChatController({ call: native.call, isDesktop: true }))
        toggleOf(target).click()
        await settle()
        expect(toggleOf(target).checked).toBe(false)
        expect(statusOf(target)).toBe(language.quickChatShortcutRegister('Ctrl+Shift+Space'))
        expect(readShortcutPrefs().enabled).toBe(false)
    })

    test('a boot failure renders "Not active" with the reason while the toggle stays on', async () => {
        writeShortcutPrefs({ enabled: true, accelerator: 'Ctrl+Alt+Shift+F9' })
        const native = fake()
        native.answers.set('quick_chat_shortcut_set', () => {
            throw { kind: 'register', detail: 'held elsewhere' }
        })
        const controller = createQuickChatController({ call: native.call, isDesktop: true })
        const target = show(controller)
        await controller.start()
        await settle()
        expect(toggleOf(target).checked).toBe(true)
        expect(statusOf(target)).toBe(language.quickChatShortcutNotActive(language.quickChatShortcutRegister('Ctrl+Alt+Shift+F9')))
    })

    test('a later failed rebind still reads "Not active" while nothing is registered', async () => {
        writeShortcutPrefs({ enabled: true, accelerator: 'Ctrl+Alt+Shift+F9' })
        const native = fake()
        native.answers.set('quick_chat_shortcut_set', () => {
            throw { kind: 'refused', reason: 'reserved' }
        })
        const controller = createQuickChatController({ call: native.call, isDesktop: true })
        const target = show(controller)
        await controller.start()
        await controller.setChord('Alt+F4')
        await settle()
        expect(statusOf(target)).toBe(language.quickChatShortcutNotActive(language.quickChatShortcutReasonReserved))
    })

    test('a refused rebind while on names the refused chord, not the one still registered', async () => {
        const native = fake()
        const controller = createQuickChatController({ call: native.call, isDesktop: true })
        const target = show(controller)
        await controller.setEnabled(true)
        native.answers.set('quick_chat_shortcut_set', () => {
            throw { kind: 'register', detail: 'held elsewhere' }
        })
        await controller.setChord('Ctrl+Alt+Shift+F10')
        await settle()
        expect([...chordOf(target).querySelectorAll('kbd')].map((kbd) => kbd.textContent)).toEqual(['Ctrl', 'Shift', 'Space'])
        expect(statusOf(target)).toBe(language.quickChatShortcutRegister('Ctrl+Alt+Shift+F10'))
    })

    test('recording a key press asks the native side to check it and shows the canonical chord', async () => {
        const native = fake()
        const target = show(createQuickChatController({ call: native.call, isDesktop: true }))
        const button = chordOf(target)
        button.click()
        flushSync()
        expect(target.querySelector('[data-quickchat-recording]')!.textContent).toBe(language.settingsShellHkRecPrompt)
        const ev = keydown(button, { code: 'KeyJ', key: 'J', ctrlKey: true, shiftKey: true })
        expect(ev.defaultPrevented).toBe(true)
        await settle()
        expect(native.log).toEqual(['quick_chat_shortcut_check Ctrl+Shift+KeyJ'])
        expect([...chordOf(target).querySelectorAll('kbd')].map((kbd) => kbd.textContent)).toEqual(['Ctrl', 'Shift', 'J'])
        expect(target.querySelector('[data-quickchat-recording]')).toBeNull()
    })

    test('AltGraph while recording is refused on the page and nothing reaches the native side', async () => {
        const native = fake()
        const target = show(createQuickChatController({ call: native.call, isDesktop: true }))
        const button = chordOf(target)
        button.click()
        flushSync()
        keydown(button, { code: 'AltRight', key: 'AltGraph' })
        expect(target.querySelector('[data-quickchat-recording]')!.textContent).toBe(language.settingsShellHkAltGr)
        expect(native.log).toEqual([])
    })

    test('the controls are disabled while a change is running', async () => {
        const native = fake()
        let release: () => void = () => {}
        native.gate.promise = new Promise<void>((resolve) => {
            release = resolve
        })
        const target = show(createQuickChatController({ call: native.call, isDesktop: true }))
        toggleOf(target).click()
        await settle()
        expect(toggleOf(target).disabled).toBe(true)
        expect(chordOf(target).disabled).toBe(true)
        release()
        await settle()
        expect(toggleOf(target).disabled).toBe(false)
        expect(chordOf(target).disabled).toBe(false)
    })
})
