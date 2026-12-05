// @vitest-environment jsdom

/**
 * The Hybrid persona field of the task-preset editor (#1271 S2). RR = regression reproducer (red on the pre-flip base by
 * assertion: the base has no persona control), CG = compatibility guard (passes before and after).
 *
 * REAL: the editor and the form components. MOCKED: `DBState` (a `$state` object, as the page holds it), the confirm
 * dialog and the model picker.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { TaskPreset } from 'src/ts/process/utility/taskPreset'
import type { Database } from 'src/ts/storage/database.svelte'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true) }))
vi.mock('../../UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))

import { language } from 'src/lang'
import { DBState } from 'src/ts/stores.svelte'
import TaskPresetEditor from '../TaskPresetEditor.svelte'

type Stored = TaskPreset & { persona?: unknown, futureKey?: { n: number[] } }

const mounted: Array<{ instance: object, target: HTMLElement }> = []

const stored = (): Stored[] => DBState.db.taskPresets as Stored[]

function openWith(preset: Record<string, unknown>): HTMLElement {
    DBState.db = { taskPresets: [{ id: 'a', name: 'one', instructions: 'x', model: 'gpt4o', ...preset }] } as never
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(TaskPresetEditor, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    Array.from(target.querySelectorAll('button')).find((button) => button.textContent?.trim() === 'one')!.click()
    flushSync()
    return target
}

const personaBox = (root: HTMLElement) => root.querySelector<HTMLTextAreaElement>('#task-preset-persona')
const countText = (root: HTMLElement) => root.querySelector('[data-testid="task-preset-persona-count"]')!.textContent ?? ''

function typeInto(input: HTMLTextAreaElement, value: string) {
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
})

describe('U8 (RR): the persona field writes the stored preset in place', () => {
    test('RR: typing assigns preset.persona on the same object, and a key this build does not know stays', () => {
        const root = openWith({ futureKey: { n: [1] } })
        const preset = stored()[0]

        typeInto(personaBox(root)!, 'Speak plainly.')

        expect(stored()[0]).toBe(preset)
        expect(preset.persona).toBe('Speak plainly.')
        expect(preset.futureKey).toEqual({ n: [1] })
        expect(preset.instructions).toBe('x')
    })

    test('RR: clearing the box after typing stores an empty persona, not the last text', () => {
        const root = openWith({})

        typeInto(personaBox(root)!, 'abc')
        expect(stored()[0].persona).toBe('abc')
        typeInto(personaBox(root)!, '')

        expect(stored()[0].persona).toBe('')
    })

    test('RR: an existing persona shows in the box and an edit replaces it', () => {
        const root = openWith({ persona: 'Old voice.' })

        expect(personaBox(root)!.value).toBe('Old voice.')
        typeInto(personaBox(root)!, 'New voice.')

        expect(stored()[0].persona).toBe('New voice.')
    })

    test('RR: opening and rendering add no persona key; the control and its help are visible', () => {
        const root = openWith({})

        expect(personaBox(root)).not.toBeNull()
        expect('persona' in stored()[0]).toBe(false)
        expect(root.querySelector('label[for="task-preset-persona"]')!.textContent).toBe(language.utility.editor.persona)
        const help = root.querySelector('#task-preset-persona-help')!
        expect(help.textContent).toBe(language.utility.editor.personaHelp)
        // Editing another field still adds no persona key.
        const name = root.querySelector<HTMLInputElement>('#task-preset-name')!
        name.value = 'renamed'
        name.dispatchEvent(new Event('input', { bubbles: true }))
        name.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()
        expect('persona' in stored()[0]).toBe(false)
    })

    test('RR: the count is by code point, not by UTF-16 unit, for ASCII and for Korean text with an emoji', () => {
        const root = openWith({})

        typeInto(personaBox(root)!, 'abc')
        expect(countText(root)).toContain('3 characters')

        typeInto(personaBox(root)!, '가나😀')
        expect(countText(root)).toContain('3 characters')
        expect('가나😀'.length).toBe(4)
    })

    test('RR: a 100 KiB persona is accepted whole, uncapped', () => {
        const root = openWith({})
        const big = 'x'.repeat(100 * 1024)

        typeInto(personaBox(root)!, big)

        expect(stored()[0].persona).toBe(big)
        expect(countText(root)).toContain(`${big.length} characters`)
    })

    test('RR: a persona that is not a string is not editable, is named, and stays the same object', () => {
        const odd = { v: 1 }
        const root = openWith({ persona: odd })
        const preset = stored()[0]
        const held = preset.persona

        expect(personaBox(root)).toBeNull()
        expect(root.querySelector('[data-testid="task-preset-persona-unreadable"]')!.textContent).toBe(language.utility.editor.personaUnreadable)
        // Interacting with another field keeps the value and its identity.
        const name = root.querySelector<HTMLInputElement>('#task-preset-name')!
        name.value = 'renamed'
        name.dispatchEvent(new Event('input', { bubbles: true }))
        name.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()

        expect(held).toEqual(odd)
        expect(preset.persona).toBe(held)
        expect(preset.persona).toEqual({ v: 1 })
    })

    test('CG: other non-string values are also left alone (null, number, array)', () => {
        for (const value of [null, 3, ['a']]) {
            const root = openWith({ persona: value })
            expect(personaBox(root)).toBeNull()
            expect(root.querySelector('[data-testid="task-preset-persona-unreadable"]')).not.toBeNull()
            expect(stored()[0].persona).toEqual(value)
        }
    })
})
