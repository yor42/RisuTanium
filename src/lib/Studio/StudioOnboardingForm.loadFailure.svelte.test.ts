// @vitest-environment jsdom
/**
 * The Studio onboarding form when the preview chunk fails to load: the form stays usable, no preview shows, and nothing
 * is rethrown as an unhandled rejection (the run fails on one).
 * Label: N = new behaviour (a form that does not catch the load is the scratch mutant that fails it).
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'

const db = $state({ db: { characters: [{ chaId: 'A', type: 'character', chats: [], chatPage: 0, onboarding: { enabled: true, mode: 'form', title: 't', questions: [] } }] } })

vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        get DBState() { return db },
        selIdState: { selId: 0 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        frozenSaveKeysStore: writable([]),
    }
})
vi.mock('src/lang', async () => {
    const helpers = await import('src/ts/studio/studioFixtures.test-helpers')
    return { language: helpers.studioLanguageMock() }
})
vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => 0 }))
vi.mock('../Others/Help.svelte', () => ({ default: () => ({}) }))
vi.mock('../Others/OnboardingModal.svelte', () => { throw new Error('chunk load failed') })

import StudioOnboardingForm from './StudioOnboardingForm.svelte'

let mounted: { app: ReturnType<typeof mount>, host: HTMLElement }[] = []

afterEach(async () => {
    for (const entry of mounted.splice(0)) {
        await unmount(entry.app)
        entry.host.remove()
    }
    vi.restoreAllMocks()
})

describe('the Studio onboarding preview load', () => {
    test('T22 N: a failed preview load leaves the form, no preview and no unhandled rejection', async () => {
        const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
        const host = document.createElement('div')
        document.body.appendChild(host)
        mounted.push({ app: mount(StudioOnboardingForm, { target: host, props: { chaId: 'A' } }), host })
        flushSync()
        const button = host.querySelector<HTMLButtonElement>('[data-part="studio-onboarding-preview"]')!
        button.click()
        await vi.waitFor(() => expect(errors).toHaveBeenCalled())
        flushSync()
        expect(host.querySelector('[data-part="studio-char-onboarding-form"]')).not.toBeNull()
        expect(host.querySelector('[data-part="studio-onboarding-title"]')).not.toBeNull()
        expect(host.querySelector('[data-part="studio-char-onboarding-note"]')).toBeNull()
    })
})
