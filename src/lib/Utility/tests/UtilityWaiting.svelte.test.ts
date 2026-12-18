// @vitest-environment jsdom

/**
 * The shared waiting indicator (pill and badge) and the entry its tap runs (W-T8, W-T9 component part).
 * REAL: the registry, the component, `hybridEntry.openWaitingQuestions`, `utilityGate` and the screen-reset stores
 * (writables stand in for `stores.svelte`). SPIED: `abandonPendingSwitch`.
 */
import { flushSync, mount, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ abandon: vi.fn(), closeStudio: vi.fn() }))

vi.mock('../../../ts/storage/tauriByteTransport', () => ({
    isDesktopTransport: () => true,
    isAndroidTransport: () => false,
}))
vi.mock('../../../ts/stores.svelte', async () => {
    const { writable: store } = await import('svelte/store')
    return {
        selectedCharID: store(0),
        PlaygroundStore: store(1),
        settingsOpen: store(true),
        OpenRealmStore: store(true),
    }
})
vi.mock('../../../ts/studio/studioScreen.svelte', () => ({ closeStudio: h.closeStudio }))
vi.mock('../../../ts/chatShell/switchTarget.svelte', () => ({ abandonPendingSwitch: h.abandon }))

import { charGridOpen } from '../../../ts/charGridOpen'
import { PARKING_PROMPTS, resetParkedQuestions } from '../../../ts/process/utility/utilityParkedQuestions.svelte'
import { OpenRealmStore, PlaygroundStore, selectedCharID, settingsOpen } from '../../../ts/stores.svelte'
import { utilityOpen, utilityScreenMounts } from '../utilityGate'
import UtilityWaiting, { waitingLabel } from '../UtilityWaiting.svelte'

const store2 = { kind: 'store2' } as never
const mounts = () => utilityScreenMounts({ selectedCharID: get(selectedCharID), playground: get(PlaygroundStore), utilityOpen: get(utilityOpen), pageMode: store2 })
const park = () => PARKING_PROMPTS.confirmCap({ phase: 'pre-send', used: 1, limit: 1 })

let live: Array<{ app: Record<string, unknown>, target: HTMLElement }> = []

function show(kind: 'pill' | 'badge'): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(UtilityWaiting, { target, props: { kind } }) as unknown as Record<string, unknown>
    live.push({ app, target })
    flushSync()
    return target
}

beforeEach(() => {
    selectedCharID.set(0)
    PlaygroundStore.set(1)
    settingsOpen.set(true)
    OpenRealmStore.set(true)
    utilityOpen.set(false)
    charGridOpen.set(false)
    h.abandon.mockClear()
})

afterEach(async () => {
    for (const { app, target } of live.splice(0)) {
        await unmount(app as never)
        target.remove()
    }
    resetParkedQuestions()
})

describe('W-T8 the pill', () => {
    test('with nothing parked it renders nothing', () => {
        const target = show('pill')
        expect(target.querySelector('[data-part="utility-waiting-pill"]')).toBeNull()
        expect(target.querySelector('[data-part="utility-waiting-badge"]')).toBeNull()
    })

    test('one parked entry shows exactly one non-modal pill that follows the registry', () => {
        const target = show('pill')
        void park()
        flushSync()
        const pills = target.querySelectorAll('[data-part="utility-waiting-pill"]')
        expect(pills).toHaveLength(1)
        expect(pills[0].textContent).toBe('Waiting for you')
        expect(target.querySelector('[role="dialog"], [inert], [aria-modal]')).toBeNull()
        expect(target.querySelector('[data-part="utility-waiting-badge"]')).toBeNull()

        resetParkedQuestions()
        flushSync()
        expect(target.querySelector('[data-part="utility-waiting-pill"]')).toBeNull()
    })

    test('a tap leaves the roleplay chat, closes what covers the Utility screen and mounts it', async () => {
        const target = show('pill')
        void park()
        flushSync()
        expect(mounts()).toBe(false)
        const button = target.querySelector<HTMLButtonElement>('[data-part="utility-waiting-pill"]')!
        button.focus()
        button.click()
        await vi.waitFor(() => expect(get(utilityOpen)).toBe(true))
        expect(h.abandon).toHaveBeenCalledTimes(1)
        expect(get(selectedCharID)).toBe(-1)
        expect(get(PlaygroundStore)).toBe(0)
        expect(get(settingsOpen)).toBe(false)
        expect(get(OpenRealmStore)).toBe(false)
        expect(mounts()).toBe(true)
        expect(document.activeElement).toBe(button)
    })
})

describe('W-T9 the badge and the accessible name', () => {
    test('the badge shows the count, is hidden from assistive technology, and follows the registry', () => {
        const target = show('badge')
        expect(target.querySelector('[data-part="utility-waiting-badge"]')).toBeNull()
        void park()
        flushSync()
        let badge = target.querySelector('[data-part="utility-waiting-badge"]')!
        expect(badge.textContent).toBe('1')
        expect(badge.getAttribute('aria-hidden')).toBe('true')
        void park()
        flushSync()
        badge = target.querySelector('[data-part="utility-waiting-badge"]')!
        expect(badge.textContent).toBe('2')
        resetParkedQuestions()
        flushSync()
        expect(target.querySelector('[data-part="utility-waiting-badge"]')).toBeNull()
    })

    test('waitingLabel carries the count only while questions wait', () => {
        expect(waitingLabel('Home', 0)).toBe('Home')
        expect(waitingLabel('Home', 1)).toBe('Home, 1 question waiting')
        expect(waitingLabel('Home', 2)).toBe('Home, 2 questions waiting')
    })
})
