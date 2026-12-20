// @vitest-environment jsdom

/**
 * The manager's preset editor edits the stored preset in place. (R) = regression reproducer for the editing rules it took
 * over from the retired task-preset editor (fails when the editor rebuilds a preset from its known fields, a key this build
 * does not know would be lost, or the range and persona rules go); (G) = guard that may pass before and after; (D) = unit
 * (diagnostic) test of the new Start chat, Duplicate and Delete controls (T1.11).
 *
 * REAL: the editor, the form components, the preset actions, the usage lookup, the start state, the manager flag.
 * MOCKED: `DBState` (a `$state` object, as the page holds it), the confirm dialog, the model picker (it reads the whole model
 * catalogue) and the Home entry's `startHomeConversation`, whose answer each test chooses.
 */
import { flushSync, mount, unmount } from 'svelte'
import { get } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { TaskPreset } from 'src/ts/process/utility/taskPreset'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    confirm: vi.fn(async (_message: string) => true),
    start: vi.fn(async (_mode: string, _target: { presetId: string }) => true),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm }))
vi.mock('../UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))
vi.mock('../Utility/hybridEntry', () => ({ startHomeConversation: h.start }))

import { language } from 'src/lang'
import { fieldNameProblems, unnamedControls, type FieldExpectation } from 'src/lib/a11yNames.test-helpers'
import { closeManager, managerOpen } from 'src/ts/manager/managerOpen'
import { createAssistant } from 'src/ts/process/utility/assistants/assistantStore'
import { DBState } from 'src/ts/stores.svelte'
import ManagerPresetEditor from './ManagerPresetEditor.svelte'

type Stored = TaskPreset & { persona?: unknown, futureKey?: { n: number[] } }

const mounted: Array<{ instance: object, target: HTMLElement }> = []
const removed = vi.fn()
const duplicated = vi.fn()

const stored = (): Stored[] => DBState.db.taskPresets as Stored[]

function open(preset: Record<string, unknown> = {}, extra: Record<string, unknown> = {}, mode?: 'utility' | 'hybrid'): HTMLElement {
    DBState.db = { taskPresets: [{ id: 'a', name: 'one', instructions: 'x', model: 'gpt4o', ...preset }], ...extra } as never
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(ManagerPresetEditor, { target, props: { preset: stored()[0], mode, onremoved: removed, onduplicated: duplicated } })
    mounted.push({ instance, target })
    flushSync()
    return target
}

const byId = (root: HTMLElement, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const field = <T extends HTMLElement>(root: HTMLElement, suffix: string) => root.querySelector<T>(`[id$="-${suffix}"]`)
const buttonWithText = (root: HTMLElement, text: string) => Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === text)!

function typeInto(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
}

beforeEach(() => {
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    h.start.mockReset()
    h.start.mockResolvedValue(true)
    removed.mockReset()
    duplicated.mockReset()
    managerOpen.set(true)
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    closeManager()
})

describe('editing a preset in place', () => {
    test('(R) renaming keeps a key this build does not know, and the object is the stored one', () => {
        const root = open({ futureKey: { n: [1] } })
        const preset = stored()[0]

        typeInto(field<HTMLInputElement>(root, 'name')!, 'renamed')

        expect(stored()[0]).toBe(preset)
        expect(preset.name).toBe('renamed')
        expect(preset.futureKey).toEqual({ n: [1] })
        expect(preset.instructions).toBe('x')
    })

    test('(R) the instructions field writes the stored instructions', () => {
        const root = open()

        typeInto(field<HTMLTextAreaElement>(root, 'instructions')!, 'Fix the grammar.')

        expect(stored()[0].instructions).toBe('Fix the grammar.')
    })
})

describe('the persona field', () => {
    const personaBox = (root: HTMLElement) => field<HTMLTextAreaElement>(root, 'persona')
    const countText = (root: HTMLElement) => byId(root, 'manager-preset-persona-count')!.textContent ?? ''

    test('(R) typing assigns preset.persona on the same object, and an existing persona shows and is replaced', () => {
        const root = open({ persona: 'Old voice.', futureKey: { n: [1] } })
        const preset = stored()[0]
        expect(personaBox(root)!.value).toBe('Old voice.')

        typeInto(personaBox(root)!, 'New voice.')

        expect(stored()[0]).toBe(preset)
        expect(preset.persona).toBe('New voice.')
        expect(preset.futureKey).toEqual({ n: [1] })
        typeInto(personaBox(root)!, '')
        expect(preset.persona).toBe('')
    })

    test('(R) opening, rendering and editing another field add no persona key', () => {
        const root = open()

        expect(personaBox(root)).not.toBeNull()
        expect(byId(root, 'manager-preset-persona-help')!.textContent).toBe(language.utility.editor.personaHelp)
        typeInto(field<HTMLInputElement>(root, 'name')!, 'renamed')

        expect('persona' in stored()[0]).toBe(false)
    })

    test('(R) the count is by code point, and a 100 KiB persona is accepted whole', () => {
        const root = open()

        typeInto(personaBox(root)!, '가나😀')
        expect(countText(root)).toContain('3 characters')

        const big = 'x'.repeat(100 * 1024)
        typeInto(personaBox(root)!, big)
        expect(stored()[0].persona).toBe(big)
    })

    test('(R) a persona that is not a string is not editable, is named, and stays the same value', () => {
        for (const odd of [{ v: 1 }, null, 3, ['a']]) {
            const root = open({ persona: odd })
            const held = stored()[0].persona

            expect(personaBox(root)).toBeNull()
            expect(byId(root, 'manager-preset-persona-unreadable')!.textContent).toBe(language.utility.editor.personaUnreadable)
            typeInto(field<HTMLInputElement>(root, 'name')!, 'renamed')

            expect(stored()[0].persona).toBe(held)
            expect(stored()[0].persona).toEqual(odd)
        }
    })
})

describe('temperature and max tokens', () => {
    test('(R) the global switch adds and removes the field, and a typed value is clamped into range', () => {
        const root = open()
        expect(field(root, 'temperature')).toBeNull()

        const boxes = root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
        boxes[0].click()
        flushSync()
        expect(stored()[0].temperature).toBe(1)

        const input = field<HTMLInputElement>(root, 'temperature')!
        input.value = '5'
        input.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()
        expect(stored()[0].temperature).toBe(2)

        boxes[0].click()
        flushSync()
        expect('temperature' in stored()[0]).toBe(false)
    })

    test('(R) max tokens is a whole number of at least 1, and a blank entry keeps the stored value', () => {
        const root = open({ maxTokens: 500 })
        const input = field<HTMLInputElement>(root, 'max-tokens')!

        input.value = '0.2'
        input.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()
        expect(stored()[0].maxTokens).toBe(1)

        input.value = ''
        input.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()
        expect(stored()[0].maxTokens).toBe(1)
    })

    test('(R) both rows take the sampler row shape: label and "Use global" in one head, the accent rule only while overriding', () => {
        const root = open({ maxTokens: 500 })
        const generation = byId(root, 'manager-preset-generation')!
        const rows = Array.from(generation.querySelectorAll<HTMLElement>(':scope > [data-part="manager-sampler"]'))
        expect(rows).toHaveLength(2)
        const [temperature, maxTokens] = rows

        for (const [row, label, accessible] of [
            [temperature, language.utility.editor.temperature, language.utility.editor.useGlobalTemperature],
            [maxTokens, language.utility.editor.maxTokens, language.utility.editor.useGlobalMaxTokens],
        ] as const) {
            const head = row.querySelector<HTMLElement>(':scope > [data-part="manager-sampler-head"]')!
            expect(head.querySelector('[data-part="manager-sampler-label"]')?.textContent?.trim()).toBe(label)
            const box = head.querySelector<HTMLInputElement>('input[type="checkbox"]')!
            expect(box.getAttribute('aria-label')).toBe(accessible)
            expect(box.closest('label')?.textContent?.trim()).toBe(language.utility.manager.samplers.useGlobal)
            expect(box.closest('label')?.classList.contains('min-h-11')).toBe(true)
        }

        // Temperature is on the global value, max tokens is the preset's own.
        expect(temperature.classList.contains('border-transparent')).toBe(true)
        expect(temperature.querySelector('input[type="number"]')).toBeNull()
        expect(maxTokens.classList.contains('border-borderc')).toBe(true)
        expect(maxTokens.querySelector<HTMLInputElement>('input[type="number"]')?.id).toMatch(/-max-tokens$/)
    })
})

describe('notes and the damaged-preset notice', () => {
    test('(G) the device-only and global-settings notes are shown', () => {
        const root = open()

        expect(byId(root, 'manager-preset-device-note')?.textContent).toBe(language.utility.editor.deviceOnlyNote)
        expect(byId(root, 'manager-preset-global-note')?.textContent).toBe(language.utility.editor.globalSettingsNote)
    })

    test('(R) a preset with a bad field shows the notice and names the problem; a good one shows none', () => {
        expect(byId(open(), 'manager-preset-damaged')).toBeNull()

        const notice = byId(open({ temperature: 9 }), 'manager-preset-damaged')
        expect(notice?.textContent).toContain(language.utility.damagedPreset)
        expect(notice?.textContent).toContain('temperature')
    })
})

describe('value controls are named', () => {
    function check(target: HTMLElement, expected: FieldExpectation[]): void {
        expect(fieldNameProblems(target, expected)).toEqual([])
        expect(unnamedControls(target, { fields: true, values: true })).toEqual([])
        // Every control is named by its visible label span; a lost labelId would fall back to a duplicate sr-only name.
        expect(target.querySelectorAll('span.sr-only')).toHaveLength(0)
    }

    test('global values render no number input; own values render both, named by their label spans', () => {
        check(open({}), [])
        check(open({ temperature: 0.5, maxTokens: 100 }), [
            { name: language.utility.editor.temperature },
            { name: language.utility.editor.maxTokens },
        ])
    })
})

describe('Duplicate and Delete (D)', () => {
    test('Duplicate adds a copy through the preset action and reports its id', () => {
        const root = open({ futureKey: { n: [1] } })

        buttonWithText(root, language.utility.manager.duplicate).click()
        flushSync()

        expect(stored()).toHaveLength(2)
        expect(stored()[1].futureKey).toEqual({ n: [1] })
        expect(duplicated).toHaveBeenCalledWith(stored()[1].id)
    })

    test('Delete asks naming the assistants that use the preset; declined keeps it, confirmed removes it and reports', async () => {
        const root = open({}, { utilityAssistants: [] })
        expect(createAssistant({ presetId: 'a', name: 'Helper' }).ok).toBe(true)
        h.confirm.mockResolvedValueOnce(false)

        buttonWithText(root, language.utility.editor.delete).click()
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalledTimes(1))
        expect(h.confirm.mock.calls[0][0]).toContain('one')
        expect(h.confirm.mock.calls[0][0]).toContain('Helper')
        expect(stored()).toHaveLength(1)
        expect(removed).not.toHaveBeenCalled()

        buttonWithText(root, language.utility.editor.delete).click()
        await vi.waitFor(() => expect(stored()).toHaveLength(0))
        expect(removed).toHaveBeenCalledTimes(1)
        expect(DBState.db.utilityAssistants).toHaveLength(1)
    })
})

describe('Start chat (D, T1.11)', () => {
    const startButton = (root: HTMLElement, mode: 'utility' | 'hybrid') =>
        buttonWithText(root, mode === 'hybrid' ? language.utility.manager.startHybrid : language.utility.manager.startUtility)

    test('T1.11: Hybrid is shown and disabled, with its reason, for a preset without a persona; Utility is on', () => {
        const root = open()

        expect(startButton(root, 'hybrid').disabled).toBe(true)
        expect(byId(root, 'manager-start-reason-hybrid')!.textContent).toBe(language.utility.manager.startNeedsPersona)
        expect(startButton(root, 'utility').disabled).toBe(false)
        expect(byId(root, 'manager-start-reason-utility')).toBeNull()
    })

    test('T1.11: with a persona Hybrid is on, and the opening mode comes first', () => {
        const root = open({ persona: 'Voice.' }, {}, 'hybrid')

        expect(startButton(root, 'hybrid').disabled).toBe(false)
        const labels = Array.from(byId(root, 'manager-start')!.querySelectorAll('button')).map((button) => button.textContent?.trim())
        expect(labels).toEqual([language.utility.manager.startHybrid, language.utility.manager.startUtility])
    })

    test('T1.11: only the modes Home shows get a button', () => {
        const root = open({ persona: 'Voice.' }, { visibleModes: ['rp', 'utility'], hideUnusedModes: true })

        expect(Array.from(root.querySelectorAll('button')).some((button) => button.textContent?.trim() === language.utility.manager.startHybrid)).toBe(false)
        expect(startButton(root, 'utility')).toBeTruthy()
    })

    test('T1.11: a start that went through closes the manager', async () => {
        const root = open({ persona: 'Voice.' })

        startButton(root, 'hybrid').click()

        await vi.waitFor(() => expect(h.start).toHaveBeenCalledWith('hybrid', { presetId: 'a' }))
        await vi.waitFor(() => expect(get(managerOpen)).toBe(false))
    })

    test('T1.11: a declined ask keeps the manager open, and a disabled button starts nothing', async () => {
        h.start.mockResolvedValue(false)
        const root = open({ persona: 'Voice.' })

        startButton(root, 'utility').click()
        await vi.waitFor(() => expect(h.start).toHaveBeenCalledTimes(1))
        await Promise.resolve()

        expect(get(managerOpen)).toBe(true)

        const plain = open()
        startButton(plain, 'hybrid').click()
        await Promise.resolve()
        expect(h.start).toHaveBeenCalledTimes(1)
    })
})
