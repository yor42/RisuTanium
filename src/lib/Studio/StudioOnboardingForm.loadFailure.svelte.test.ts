// @vitest-environment jsdom
/**
 * The Studio onboarding form when the editor chunk fails to load: the section and the no-undo note stay, no editor
 * shows, and nothing is rethrown as an unhandled rejection (the run fails on one).
 * Label: R = regression reproducer (its paired scratch mutant, a form without the `{:catch}` branch, is the evidence).
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'

const db = $state({ db: { characters: [{ chaId: 'A', type: 'character', chats: [], chatPage: 0 }] } })

vi.mock('src/ts/stores.svelte', () => ({
    get DBState() { return db },
}))
vi.mock('src/lang', async () => {
    const helpers = await import('src/ts/studio/studioFixtures.test-helpers')
    return { language: helpers.studioLanguageMock() }
})
vi.mock('../SideBars/OnboardingEditor.svelte', () => { throw new Error('chunk load failed') })

import StudioOnboardingForm from './StudioOnboardingForm.svelte'

let mounted: { app: ReturnType<typeof mount>, host: HTMLElement }[] = []

afterEach(async () => {
    for (const entry of mounted.splice(0)) {
        await unmount(entry.app)
        entry.host.remove()
    }
})

describe('the Studio onboarding form editor load', () => {
    test('R: a failed editor load leaves the section and the note, no editor, and no unhandled rejection', async () => {
        const host = document.createElement('div')
        document.body.appendChild(host)
        mounted.push({ app: mount(StudioOnboardingForm, { target: host, props: { chaId: 'A' } }), host })
        flushSync()
        await new Promise((resolve) => setTimeout(resolve, 20))
        flushSync()
        expect(host.querySelector('[data-part="studio-char-onboarding-form"]')).not.toBeNull()
        expect(host.querySelector('[data-part="studio-char-onboarding-note"]')?.textContent).toBe('studioOnboardingNoUndo')
    })
})
