// @vitest-environment jsdom
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../ts/stores.svelte', () => ({ MobileGUI: writable(false), DynamicGUI: writable(false), sideBarStore: writable(false), sideBarClosing: writable(false) }))
vi.mock('../Utility/hybridEntry', () => ({ openWaitingQuestions: vi.fn(async () => {}) }))

import { PARKING_PROMPTS, resetParkedQuestions } from '../../ts/process/utility/utilityParkedQuestions.svelte'
import ShellHeader from './ShellHeader.svelte'

/** W-T8 (a): the chat shell header carries the pill while a question waits, and nothing while the registry is empty. */
describe('ShellHeader waiting pill', () => {
    const live: Array<{ app: Record<string, unknown>, target: HTMLElement }> = []

    function show(): HTMLElement {
        const target = document.createElement('div')
        document.body.appendChild(target)
        const app = mount(ShellHeader, { target, props: { name: 'Seraphina', hidden: false, hardwareKeyboardSeen: false, onthischat: vi.fn() } }) as unknown as Record<string, unknown>
        live.push({ app, target })
        flushSync()
        return target
    }

    afterEach(async () => {
        for (const { app, target } of live.splice(0)) {
            await unmount(app as never)
            target.remove()
        }
        resetParkedQuestions()
    })

    test('an empty registry renders no pill', () => {
        expect(show().querySelector('[data-part="utility-waiting-pill"]')).toBeNull()
    })

    test('one parked entry shows exactly one non-modal pill inside the header, and it goes with the entry', () => {
        const target = show()
        void PARKING_PROMPTS.confirmCap({ phase: 'in-run', used: 1, limit: 1 })
        flushSync()
        const header = target.querySelector('[data-part="chat-header"]')!
        expect(header.querySelectorAll('[data-part="utility-waiting-pill"]')).toHaveLength(1)
        expect(header.querySelector('[role="dialog"], [inert]')).toBeNull()
        resetParkedQuestions()
        flushSync()
        expect(header.querySelector('[data-part="utility-waiting-pill"]')).toBeNull()
    })
})
