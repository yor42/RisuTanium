// @vitest-environment jsdom
/**
 * The effect row menu on a 773px-high viewport: a lower row's menu opens upward so Delete stays inside the viewport.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../ts/studio/studioBack.svelte', () => ({ registerStudioBackLayer: () => {} }))
vi.mock('../../ts/process/triggers', async () => {
    const helpers = await import('../../ts/studio/studioFixtures.test-helpers')
    return helpers.lightTriggersMock()
})
vi.mock('../../lang', async () => {
    const english = await import('../../lang/en')
    return { language: english.languageEnglish }
})

import { v2DefaultEffect } from '../../ts/studio/edit/triggerV2Defaults'
import type { StudioResult } from '../../ts/studio/history/ownerHistory.svelte'
import { EVENT, HEADER } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import StudioTriggerEffects from './StudioTriggerEffects.svelte'

const mounted: { app: ReturnType<typeof mount>; host: HTMLElement }[] = []
const realHeight = window.innerHeight

afterEach(async () => {
    for (const entry of mounted.splice(0)) {
        await unmount(entry.app)
        entry.host.remove()
    }
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: realHeight })
})

describe('effect row menu placement', () => {
    test('a lower row opens its menu upward, with Delete rendered and inside the viewport', async () => {
        Object.defineProperty(window, 'innerHeight', { configurable: true, value: 773 })
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: 411 })
        const effects = [v2DefaultEffect('v2SetVar'), v2DefaultEffect('v2SetVar')]
        const rows = [HEADER(), EVENT('E1', effects)]
        const host = document.createElement('div')
        document.body.appendChild(host)
        const app = mount(StudioTriggerEffects, {
            target: host,
            props: { readRows: () => rows, eventIndex: 1, editable: true, lowLevel: true, run: (): StudioResult => ({ ok: true }), effectClip: null, onclip: () => {}, canEdit: () => true, onpick: () => {} },
        })
        mounted.push({ app, host })
        flushSync()
        const button = document.querySelector<HTMLElement>('[data-part="studio-scripts-effect-menu"][data-index="1"]')!
        button.getBoundingClientRect = () => ({ top: 656, bottom: 700, left: 360, right: 404, width: 44, height: 44, x: 360, y: 656, toJSON: () => ({}) })
        button.click()
        await Promise.resolve()
        flushSync()
        const menu = document.querySelector<HTMLElement>('[data-menu="effect"]')!
        expect(menu.querySelector('[data-action="delete"]')).not.toBeNull()
        expect(menu.style.bottom).toBe(`${773 - 656}px`)
        expect(menu.style.top).toBe('')
        expect(menu.style.maxHeight).not.toBe('')
        expect(menu.className).toContain('overflow-y-auto')
    })
})
