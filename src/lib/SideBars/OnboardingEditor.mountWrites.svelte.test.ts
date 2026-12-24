// @vitest-environment jsdom
/**
 * Mounting the classic onboarding editor in html mode leaves absent `html` and `floatingButtonHTML` absent while the
 * app's `disableHighlight` store is true, its value from the start. The editor's controls may write other absent keys
 * at mount; these two text keys stay absent. Real editor and real text area over a stand-in for the app stores; the
 * real store's starting value is read from its declaration, because loading the real stores needs the whole app graph.
 * Label: G = guard.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import storesSource from 'src/ts/stores.svelte.ts?raw'

vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    const state = $state({ db: { characters: [] as unknown[], hotkeys: [] as unknown[] } })
    return {
        DBState: state,
        selectedCharID: writable(0),
        selIdState: { selId: 0 },
        disableHighlight: writable(true),
        popUpEditorStore: { open: false, value: '', mode: 'default', language: 'markdown' },
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/storage/characterSaveMarks', () => ({ markCharacterForSave: () => {} }))
vi.mock('../Others/Help.svelte', () => ({ default: () => ({}) }))
vi.mock('../Others/OnboardingModal.svelte', () => ({ default: () => ({}) }))

import { DBState } from 'src/ts/stores.svelte'
import OnboardingEditor from './OnboardingEditor.svelte'

let host: HTMLElement | undefined
let mounted: ReturnType<typeof mount> | undefined

afterEach(async () => {
    if (mounted) await unmount(mounted)
    host?.remove()
})

describe('classic onboarding editor mount', () => {
    it('T27 G: the app store starts true and an html onboarding without its html texts gains neither key', async () => {
        expect(storesSource).toMatch(/export const disableHighlight = writable\(true\)/)
        const onboarding = { enabled: true, mode: 'html', title: 't', floatingButton: true }
        DBState.db.characters = [{ type: 'character', chaId: 'a', name: 'a', onboarding }] as unknown as typeof DBState.db.characters
        host = document.createElement('div')
        document.body.append(host)
        mounted = mount(OnboardingEditor, { target: host, props: { chaId: 'a' } })
        for (let i = 0; i < 4; i++) {
            await tick()
            flushSync()
        }
        expect(host.querySelectorAll('textarea')).toHaveLength(2)
        const after = (DBState.db.characters[0] as unknown as { onboarding: Record<string, unknown> }).onboarding
        expect(Object.hasOwn(after, 'html')).toBe(false)
        expect(Object.hasOwn(after, 'floatingButtonHTML')).toBe(false)
    })
})
