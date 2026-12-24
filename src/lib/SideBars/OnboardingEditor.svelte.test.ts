// @vitest-environment jsdom
/**
 * The onboarding editor writes the character named by `chaId`, never the selected one, marks that character for saving
 * after each write (the dirty tracker follows only the selected character), and renders nothing for a private,
 * missing or group character. Real editor and GUI inputs; the preview layer, the help popup and the save marks are
 * stubs. Labels: R = regression reproducer (its paired scratch mutant is the evidence: the editor is new),
 * G = guard.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const spies = vi.hoisted(() => ({ mark: vi.fn(), preview: vi.fn() }))

vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    const state = $state({ db: { characters: [] as unknown[] } })
    return { DBState: state, selectedCharID: writable(0), selIdState: { selId: 0 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/storage/characterSaveMarks', () => ({ markCharacterForSave: (chaId: string) => spies.mark(chaId) }))
vi.mock('../Others/Help.svelte', () => ({ default: () => ({}) }))
vi.mock('../Others/OnboardingModal.svelte', () => ({
    default: (_anchor: unknown, props: Record<string, unknown>) => { spies.preview(props); return {} },
}))

import { language } from 'src/lang'
import { DBState, selectedCharID } from 'src/ts/stores.svelte'
import OnboardingEditor from './OnboardingEditor.svelte'

interface CharShape {
    type: 'character' | 'group'
    chaId: string
    name: string
    license?: string
    onboarding?: Record<string, unknown>
}

const chars = () => DBState.db.characters as unknown as CharShape[]
function setCharacters(...list: CharShape[]) {
    DBState.db.characters = list as unknown as typeof DBState.db.characters
}
const plain = (chaId: string, extra: Partial<CharShape> = {}): CharShape => ({ type: 'character', chaId, name: chaId, ...extra })

let host: HTMLElement
let mounted: ReturnType<typeof mount> | null = null

async function settle() {
    for (let i = 0; i < 4; i++) {
        await tick()
        await Promise.resolve()
        flushSync()
    }
}
async function show(chaId: string) {
    mounted = mount(OnboardingEditor, { target: host, props: { chaId } })
    await settle()
}
const enableBox = () => host.querySelector<HTMLInputElement>(`input[aria-label="${language.charOnboardingEnable}"]`)
async function toggle(box: HTMLInputElement | null) {
    expect(box).not.toBeNull()
    box!.click()
    await settle()
}
const buttonByLabel = (label: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).filter((b) => b.getAttribute('aria-label') === label)

beforeEach(() => {
    host = document.createElement('div')
    document.body.append(host)
    spies.mark.mockReset()
    spies.preview.mockReset()
    selectedCharID.set(0)
})
afterEach(async () => {
    if (mounted) {
        await unmount(mounted)
        mounted = null
    }
    host.remove()
})

describe('OnboardingEditor', () => {
    it('E1t G: enabling creates the default onboarding; questions are added, moved and removed', async () => {
        setCharacters(plain('a'))
        await show('a')
        expect(chars()[0].onboarding).toBeUndefined()
        await toggle(enableBox())
        const created = chars()[0].onboarding as { enabled: boolean, mode: string, questions: Array<{ id: string }> }
        expect(created.enabled).toBe(true)
        expect(created.mode).toBe('form')

        const add = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes(language.charOnboardingAddQuestion))!
        add.click()
        await settle()
        add.click()
        await settle()
        expect(created.questions).toHaveLength(2)
        const [first, second] = created.questions.map((q) => q.id)

        buttonByLabel(language.charOnboardingMoveDown)[0].click()
        await settle()
        expect(created.questions.map((q) => q.id)).toEqual([second, first])

        buttonByLabel(language.charOnboardingRemoveQuestion)[0].click()
        await settle()
        expect(created.questions.map((q) => q.id)).toEqual([first])

        await toggle(enableBox())
        expect(created.enabled).toBe(false)
    })

    it('E1t G: the icon buttons carry an accessible name', async () => {
        setCharacters(plain('a', { onboarding: { enabled: true, mode: 'form', questions: [{ id: 'q1', title: '', type: 'single', varName: 'x', options: [{ label: 'a', value: '' }] }] } }))
        await show('a')
        for (const label of [language.charOnboardingMoveUp, language.charOnboardingMoveDown, language.charOnboardingRemoveQuestion, language.charOnboardingRemoveOption]) {
            expect(buttonByLabel(label), label).toHaveLength(1)
        }
    })

    it('E2t R: an edit lands on the chaId character, not the selected one, and marks it for saving', async () => {
        setCharacters(plain('a'), plain('b'))
        selectedCharID.set(0)
        await show('b')
        await toggle(enableBox())
        expect(chars()[1].onboarding).toMatchObject({ enabled: true, mode: 'form' })
        expect(chars()[0].onboarding).toBeUndefined()
        expect(spies.mark).toHaveBeenCalledWith('b')
        expect(spies.mark).not.toHaveBeenCalledWith('a')
    })

    it('E2t R: every later write marks again, and mounting an unedited character marks nothing', async () => {
        setCharacters(plain('a'), plain('b', { onboarding: { enabled: true, mode: 'form', title: '', description: '', questions: [] } }))
        selectedCharID.set(0)
        await show('b')
        expect(spies.mark).not.toHaveBeenCalled()
        Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes(language.charOnboardingAddQuestion))!.click()
        await settle()
        expect(spies.mark).toHaveBeenCalledTimes(1)
        expect(spies.mark).toHaveBeenLastCalledWith('b')
        const title = host.querySelector<HTMLInputElement>('input[type="text"], input:not([type])')!
        title.value = 'Hello'
        title.dispatchEvent(new Event('input', { bubbles: true }))
        await settle()
        expect(spies.mark.mock.calls.length).toBeGreaterThanOrEqual(2)
    })

    it('E2t R: a write is marked when the editor unmounts before the effect flush', async () => {
        setCharacters(plain('b', { onboarding: { enabled: true, mode: 'form', title: '', description: '', questions: [] } }))
        await show('b')
        ;(chars()[0].onboarding as { title: string }).title = 'late'
        await unmount(mounted!)
        mounted = null
        expect(spies.mark).toHaveBeenCalledWith('b')
    })

    it('E4t R: nothing renders for a private character, a group or a missing one', async () => {
        setCharacters(plain('p', { license: 'private' }), { type: 'group', chaId: 'g', name: 'g' })
        await show('p')
        expect(host.querySelector('input, button')).toBeNull()
        await unmount(mounted!)
        await show('g')
        expect(host.querySelector('input, button')).toBeNull()
        await unmount(mounted!)
        await show('missing')
        expect(host.querySelector('input, button')).toBeNull()
        expect(spies.mark).not.toHaveBeenCalled()
    })

    it('E4t G: a non-private character shows the editor', async () => {
        setCharacters(plain('a', { license: 'CC BY 4.0' }))
        await show('a')
        expect(enableBox()).not.toBeNull()
    })

    it('G: Preview mounts the layer in preview mode with the edited character', async () => {
        setCharacters(plain('a', { onboarding: { enabled: true, mode: 'form', title: '', description: '', questions: [] } }))
        await show('a')
        expect(spies.preview).not.toHaveBeenCalled()
        Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.includes(language.preview))!.click()
        await settle()
        expect(spies.preview).toHaveBeenCalledTimes(1)
        const props = spies.preview.mock.calls[0][0] as { preview: boolean, previewChar: unknown, onclose: () => void }
        expect(props.preview).toBe(true)
        expect(props.previewChar).toBe(chars()[0])
        expect(spies.mark).not.toHaveBeenCalled()
    })
})
