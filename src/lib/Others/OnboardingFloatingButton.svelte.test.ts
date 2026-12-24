// @vitest-environment jsdom
/**
 * The onboarding floating button: a custom HTML button re-renders when a chat variable changes, at most once per
 * throttle interval plus one trailing run; the default button uses theme tokens. The HTML pipeline is a stub that
 * returns the author's HTML plus the variable it was asked to show, so these rows do not prove the sanitizer.
 *
 * Labels: R = regression reproducer (its paired scratch mutant is the evidence: the module is new), G = guard.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { character, CharacterOnboarding } from 'src/ts/storage/database.svelte'

const spies = vi.hoisted(() => ({ parse: vi.fn() }))

vi.mock(import('src/ts/stores.svelte'), () => ({
    ReloadGUIPointer: writable(0),
} as unknown as typeof import('src/ts/stores.svelte')))
vi.mock('src/ts/parser/parser.svelte', () => ({ parseOnboardingHTML: spies.parse }))

import OnboardingFloatingButton from './OnboardingFloatingButton.svelte'

let host: HTMLElement
let mounted: ReturnType<typeof mount> | null = null

async function settle() {
    for (let i = 0; i < 6; i++) {
        await vi.advanceTimersByTimeAsync(0)
        flushSync()
    }
}

function setup(floatingButtonHTML: string) {
    const state = $state({
        char: { chatPage: 0, chats: [{ scriptstate: { $hp: '1' } as Record<string, string> }] } as unknown as character,
    })
    const onboarding = { enabled: true, mode: 'html', questions: [], floatingButton: true, floatingButtonHTML, title: 'Intro' } as CharacterOnboarding
    mounted = mount(OnboardingFloatingButton, { target: host, props: { get char() { return state.char }, onboarding, onclick: vi.fn() } })
    return state
}

beforeEach(() => {
    vi.useFakeTimers()
    host = document.createElement('div')
    document.body.append(host)
    spies.parse.mockReset()
    spies.parse.mockImplementation(async (html: string, char: character) => `${html}${char.chats[0].scriptstate?.$hp}`)
})

afterEach(() => {
    if (mounted) {
        unmount(mounted)
        mounted = null
    }
    host.remove()
    vi.useRealTimers()
})

describe('custom HTML button', () => {
    it('R F1t: ten variable writes within the throttle give at most two renders and show the last value', async () => {
        const state = setup('<b>hp:</b>')
        await settle()
        expect(spies.parse).toHaveBeenCalledTimes(1)
        for (let i = 2; i <= 11; i++) {
            state.char.chats[0].scriptstate!.$hp = String(i)
            await vi.advanceTimersByTimeAsync(10)
            flushSync()
        }
        await vi.advanceTimersByTimeAsync(1000)
        await settle()
        expect(spies.parse.mock.calls.length).toBeLessThanOrEqual(3)
        expect(host.textContent).toContain('hp:11')
    })

    it('R F1t: a variable change re-renders the button', async () => {
        const state = setup('<b>hp:</b>')
        await settle()
        expect(host.textContent).toContain('hp:1')
        state.char.chats[0].scriptstate!.$hp = '7'
        await vi.advanceTimersByTimeAsync(1000)
        await settle()
        expect(host.textContent).toContain('hp:7')
    })
})

describe('default button', () => {
    it('G: renders a themed button without blue palette classes and parses nothing', async () => {
        setup('')
        await settle()
        const button = host.querySelector('button')!
        expect(button).not.toBeNull()
        expect(button.className).not.toMatch(/blue-|green-/)
        expect(button.getAttribute('aria-label')).toBe('Intro')
        expect(spies.parse).not.toHaveBeenCalled()
    })

    it('G: buttonClass replaces the default classes', async () => {
        const state = $state({ char: { chatPage: 0, chats: [{}] } as unknown as character })
        const onboarding = { enabled: true, mode: 'html', questions: [], floatingButtonHTML: '' } as CharacterOnboarding
        mounted = mount(OnboardingFloatingButton, { target: host, props: { get char() { return state.char }, onboarding, onclick: vi.fn(), buttonClass: 'my-fab' } })
        await settle()
        expect(host.querySelector('button')!.className).toBe('my-fab')
    })
})
