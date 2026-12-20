// @vitest-environment jsdom

/**
 * The stdio consent dialog: the details and question render as text, never as markup; Remember carries the confirm
 * style as the default answer but is not focused; This session and Once carry a help line that names them; each button
 * writes its own answer; Back and any answer that is not a button decline through the real alert pipeline. Layout rules
 * (50vh scroll, 44 px buttons, wide dialog) are class names and data attributes jsdom cannot measure.
 */
import { get, writable } from 'svelte/store'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import type { alertData, StdioConsentAnswer, StdioConsentView } from 'src/ts/alert'

vi.mock(import('src/ts/stores.svelte'), () => ({
    alertStore: writable({ type: 'none', msg: '' }),
}) as unknown as typeof import('src/ts/stores.svelte'))
vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({})),
}) as unknown as typeof import('src/ts/storage/database.svelte'))
vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

import { alertStdioConsent } from 'src/ts/alert'
import { ANSWER_GUARD_MS, resetAlertPromptsForTests } from 'src/ts/alertPrompts'
import { dispatchBack, resetBackHandlersForTests } from 'src/ts/backHandlers'
import { alertStore } from 'src/ts/stores.svelte'
import StdioConsentPrompt from '../StdioConsentPrompt.svelte'

const HOSTILE = '<img src=x onerror="window.__stdioXss = true">'
const VIEW: StdioConsentView = {
    details: `The module "One" wants to start a program.\n\nCommand: "npx"\nArgument 1: "${HOSTILE}"\nArgument 2: "a||b"`,
    question: 'Start this program?',
}

const mountedTargets: HTMLElement[] = []
const mountedInstances: unknown[] = []

function mountPrompt(view: StdioConsentView, onanswer: (message: StdioConsentAnswer) => void = () => { }): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mountedTargets.push(target)
    mountedInstances.push(mount(StdioConsentPrompt, { target, props: { view, messageId: 'stdio-message', onanswer } }))
    flushSync()
    return target
}

function button(target: HTMLElement, label: string): HTMLButtonElement | undefined {
    return [...target.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.trim() === label)
}

beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000)
    resetBackHandlersForTests()
    resetAlertPromptsForTests()
    alertStore.set({ type: 'none', msg: '' })
})

afterEach(async () => {
    for (const instance of mountedInstances.splice(0)) {
        await unmount(instance as never).catch(() => { })
    }
    mountedTargets.splice(0).forEach(target => target.remove())
    document.body.replaceChildren()
    delete (window as unknown as Record<string, unknown>).__stdioXss
    resetBackHandlersForTests()
    resetAlertPromptsForTests()
    alertStore.set({ type: 'none', msg: '' })
    vi.useRealTimers()
})

describe('the dialog', () => {
    test('the details and question render as text in their own places, the details scrolling inside half the screen', () => {
        const target = mountPrompt(VIEW)
        const details = target.querySelector<HTMLElement>('[data-stdio-consent-details]')!
        expect(details.textContent).toBe(VIEW.details)
        expect(details.querySelector('img')).toBeNull()
        expect((window as unknown as Record<string, unknown>).__stdioXss).toBeUndefined()
        expect(details.className).toContain('max-h-[50vh]')
        expect(details.className).toContain('overflow-y-auto')
        expect(details.getAttribute('aria-label')).toBe(language.alerts.mcpStdioConsentDetails)
        expect(target.querySelector('[data-stdio-consent-question]')?.textContent).toBe(VIEW.question)
        // The buttons stay outside the scrolling part.
        expect(details.querySelector('button')).toBeNull()
    })

    test('four buttons in the order Remember, This session, Once, Decline; Remember alone carries the confirm style and is not focused', () => {
        const target = mountPrompt(VIEW)
        const labels = [...target.querySelectorAll('button')].map(b => b.textContent?.trim())
        expect(labels).toEqual([
            language.alerts.mcpStdioConsentRemember, language.alerts.mcpStdioConsentSession,
            language.alerts.mcpStdioConsentOnce, language.alerts.mcpStdioConsentDecline,
        ])
        const confirm = [...target.querySelectorAll('button[data-variant="confirm"]')]
        expect(confirm).toEqual([button(target, language.alerts.mcpStdioConsentRemember)])
        expect(document.activeElement).not.toBe(button(target, language.alerts.mcpStdioConsentRemember))
        for (const b of target.querySelectorAll('button')) {
            expect(b.className).toContain('min-h-[44px]')
        }
    })

    test('This session and Once are described by their help lines', () => {
        const target = mountPrompt(VIEW)
        for (const [label, help] of [
            [language.alerts.mcpStdioConsentSession, language.alerts.mcpStdioConsentSessionHelp],
            [language.alerts.mcpStdioConsentOnce, language.alerts.mcpStdioConsentOnceHelp],
        ]) {
            const b = button(target, label)!
            const id = b.getAttribute('aria-describedby')!
            expect(document.getElementById(id)?.textContent).toBe(help)
        }
    })

    test.each([
        ['mcpStdioConsentRemember', 'remember'],
        ['mcpStdioConsentSession', 'session'],
        ['mcpStdioConsentOnce', 'once'],
        ['mcpStdioConsentDecline', 'decline'],
    ] as const)('the %s button answers %s', (key, answer) => {
        const answers: StdioConsentAnswer[] = []
        const target = mountPrompt(VIEW, (message) => { answers.push(message) })
        button(target, language.alerts[key])!.click()
        expect(answers).toEqual([answer])
    })
})

describe('the prompt through the alert pipeline', () => {
    const shown = (): alertData => get(alertStore)

    test('the prompt is a stdioConsent alert carrying the view, with decline as its cancel answer', () => {
        void alertStdioConsent(VIEW)
        expect(shown().type).toBe('stdioConsent')
        expect(shown().stdioConsent).toEqual(VIEW)
        expect(shown().cancelAnswer).toBe('decline')
    })

    test('Back answers decline, even inside the answer guard', async () => {
        let value: string | undefined
        void alertStdioConsent(VIEW).then((answer) => { value = answer })
        expect(dispatchBack()).toBe(true)
        await vi.advanceTimersByTimeAsync(0)
        expect(value).toBe('decline')
        expect(shown().type).toBe('none')
    })

    test.each(['remember', 'session', 'once', 'decline'])('the answer %s comes back as written', async (answer) => {
        let value: string | undefined
        void alertStdioConsent(VIEW).then((out) => { value = out })
        await vi.advanceTimersByTimeAsync(ANSWER_GUARD_MS + 1)
        alertStore.set({ type: 'none', msg: answer })
        await vi.advanceTimersByTimeAsync(0)
        expect(value).toBe(answer)
    })

    test.each(['', '0', '3', 'Remember', '__proto__', 'always'])('any other answer %j declines', async (answer) => {
        let value: string | undefined
        void alertStdioConsent(VIEW).then((out) => { value = out })
        await vi.advanceTimersByTimeAsync(ANSWER_GUARD_MS + 1)
        alertStore.set({ type: 'none', msg: answer })
        await vi.advanceTimersByTimeAsync(0)
        expect(value).toBe('decline')
    })
})
