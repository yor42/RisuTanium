// @vitest-environment jsdom

/**
 * The Utility screen's picker for a conversation bound to an assistant (#2290, M4 stage B). The select holds an Assistants
 * group and a Presets group; an assistant pick binds the chat and selects the assistant's preset, a preset pick unbinds it,
 * and the screen's readiness and persona hints follow the binding. Rows are driven through the real <select> with a change
 * event. Classes: (G) guard, passes before and after; (D) diagnostic whose evidence is a scratch mutant.
 *
 * REAL: the screen, the conversation engine, the writers and the run registry. MOCKED: the model request, the desktop
 * transport probe, the confirm dialog, `downloadFile`, `DBState` (a `$state` object, as the page holds it) and the model picker.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/globalApi.svelte'), async (importOriginal) => ({ ...(await importOriginal()), downloadFile: vi.fn() }) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async (_message: string) => true) }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return { LLMFormat: types.LLMFormat, getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }), isResolvedModelId: () => true }
})
vi.mock('../../UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))

import { language } from 'src/lang'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { clearAssistantDeleting, markAssistantDeleting } from 'src/ts/process/utility/assistants/assistantModel'
import { createAssistant, setAssistantPersona, setAssistantPreset } from 'src/ts/process/utility/assistants/assistantStore'
import {
    getUtilityMode, newUtilityConversation, setUtilityAssistant, setUtilityMode, utilityConversation, utilitySelection,
} from 'src/ts/process/utility/utilityConversation.svelte'
import { DBState } from 'src/ts/stores.svelte'
import { closeManager } from 'src/ts/manager/managerOpen'
import UtilityScreen from '../UtilityScreen.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(UtilityScreen as never, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    return target
}

const VOICE = { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Speak like a pirate.' }
const OTHER = { id: 'p2', name: 'Other', instructions: 'Other task.', model: 'gpt4omini', persona: 'Other voice.' }
const PLAIN = { id: 'p3', name: 'Plain', instructions: 'Plain task.', model: 'gpt4omini' }

let voiced = ''
let plain = ''

function seed(): void {
    DBState.db = {
        hideAllImages: false,
        taskPresets: [VOICE, OTHER, PLAIN],
        utilityWorkspaces: [],
        customAPIFormat: 0,
        useInstructPrompt: false,
        visibleModes: ['rp', 'hybrid', 'utility'],
        hideUnusedModes: false,
    } as never
    const first = createAssistant({ presetId: 'p2', name: 'Ann' })
    const second = createAssistant({ presetId: 'p3', name: 'Bob' })
    if (!first.ok || !second.ok) {
        throw new Error('assistants were not created')
    }
    voiced = first.id
    plain = second.id
}

const selectOf = (root: HTMLElement) => root.querySelector<HTMLSelectElement>('select')!
const optionOf = (root: HTMLElement, value: string) =>
    Array.from(selectOf(root).options).find((option) => option.value === value)!
const assistantValue = (id: string) => `assistant:${id}`
const maybe = (root: HTMLElement, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const statusTexts = (root: HTMLElement) => Array.from(root.querySelectorAll('[role="status"]')).map((node) => node.textContent ?? '').filter((text) => text !== '')
const modeRadios = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLInputElement>('input[name="utility-mode"]'))

function choose(root: HTMLElement, value: string): void {
    const select = selectOf(root)
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
}

async function settle(): Promise<void> {
    flushSync()
    await tick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    flushSync()
}

function buttonWithText(root: HTMLElement, text: string): HTMLButtonElement {
    const found = Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === text)
    if (!found) {
        throw new Error(`no button "${text}"`)
    }
    return found
}

function type(root: HTMLElement, text: string): void {
    const input = root.querySelector<HTMLTextAreaElement>('[data-testid="utility-input"]')!
    input.value = text
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}

async function sendLine(root: HTMLElement, text: string): Promise<void> {
    const turnsBefore = utilityConversation.turns.length
    type(root, text)
    buttonWithText(root, language.utility.send).click()
    flushSync()
    // The turns first: no run exists yet while the send is being prepared, so an empty run id alone does not mean it ended.
    await vi.waitFor(() => expect(utilityConversation.turns.length).toBeGreaterThanOrEqual(turnsBefore + 2))
    await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
    flushSync()
}

beforeEach(async () => {
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'reply' })
    resetPageStorageModeForTests()
    resetConversationWriter()
    seed()
    setPageStorageMode({ kind: 'store2' })
    utilityConversation.mode = 'utility'
    await newUtilityConversation(async () => true)
    utilitySelection.presetId = 'p1'
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    clearAssistantDeleting(voiced)
    clearAssistantDeleting(plain)
    utilityConversation.mode = 'utility'
    closeManager()
    resetPageStorageModeForTests()
})

describe('T4.13 (D): the persona hint of a Utility chat', () => {
    test('shows in Utility only while the effective persona is not blank, bound or not', () => {
        const root = open()
        expect(maybe(root, 'utility-persona-hybrid-only')!.textContent).toBe(language.utility.personaHybridOnly)

        utilitySelection.presetId = 'p3'
        flushSync()
        expect(maybe(root, 'utility-persona-hybrid-only')).toBeNull()

        // The assistant's own persona counts: Bob is on the plain preset.
        expect(setAssistantPersona(plain, 'Bob speaks.').ok).toBe(true)
        expect(setUtilityAssistant(plain)).toBe(true)
        flushSync()
        expect(maybe(root, 'utility-persona-hybrid-only')).not.toBeNull()
    })

    test('does not show in Hybrid, where the persona is used', () => {
        const root = open()
        expect(setUtilityMode('hybrid')).toBe(true)
        flushSync()
        expect(getUtilityMode()).toBe('hybrid')
        expect(maybe(root, 'utility-persona-hybrid-only')).toBeNull()
        expect(maybe(root, 'utility-hybrid-no-persona')).toBeNull()
    })

    test('the Hybrid no-persona hint reads the effective persona: an assistant persona clears it, none leaves it', () => {
        expect(setUtilityMode('hybrid')).toBe(true)
        expect(setUtilityAssistant(plain)).toBe(true)
        const root = open()
        expect(maybe(root, 'utility-hybrid-no-persona')).not.toBeNull()

        expect(setAssistantPersona(plain, 'Bob speaks.').ok).toBe(true)
        flushSync()
        expect(maybe(root, 'utility-hybrid-no-persona')).toBeNull()
    })
})

describe('T4.13b (D): the notice after the mode radio unbinds an assistant (MC-13551)', () => {
    test('Hybrid on an assistant with no persona unbinds it, keeps the preset selection and says why', () => {
        const root = open()
        expect(setUtilityAssistant(plain)).toBe(true)
        utilitySelection.presetId = 'p3'
        flushSync()

        modeRadios(root)[1].click()
        flushSync()

        expect(getUtilityMode()).toBe('hybrid')
        expect(utilityConversation.assistantId).toBeNull()
        expect(utilitySelection.presetId).toBe('p3')
        expect(statusTexts(root)).toEqual([language.utility.manager.startHybridNeedsPersona])
    })

    test('control: an assistant with a persona stays bound and no notice shows', () => {
        const root = open()
        expect(setUtilityAssistant(voiced)).toBe(true)
        flushSync()

        modeRadios(root)[1].click()
        flushSync()

        expect(getUtilityMode()).toBe('hybrid')
        expect(utilityConversation.assistantId).toBe(voiced)
        expect(statusTexts(root)).not.toContain(language.utility.manager.startHybridNeedsPersona)
    })
})

describe('T4.15 (G): an unbound, locked chat still changes preset through the select', () => {
    test('after one turn, the select changes to p2 and the next send uses p2', async () => {
        const root = open()
        await sendLine(root, 'first')
        expect(selectOf(root).disabled).toBe(false)

        choose(root, 'p2')
        expect(utilitySelection.presetId).toBe('p2')
        h.request.mockClear()
        await sendLine(root, 'second')

        expect(JSON.stringify(h.request.mock.calls[0][0])).toContain('Other task.')
        expect(JSON.stringify(h.request.mock.calls[0][0])).not.toContain('Fix it.')
    })
})

describe('T4.16 (D): what the select shows and enables', () => {
    test('while bound it shows the assistant option, in an Assistants group before a Presets group', () => {
        expect(setUtilityAssistant(voiced)).toBe(true)
        const root = open()

        expect(selectOf(root).value).toBe(assistantValue(voiced))
        const groups = Array.from(selectOf(root).querySelectorAll('optgroup')).map((group) => group.label)
        expect(groups).toEqual([language.utility.manager.tabAssistants, language.utility.manager.tabPresets])
    })

    test('bound and locked: preset options are disabled; unbound and locked: preset options are enabled and assistants are not', async () => {
        const root = open()
        // Unbound and locked while the reply is out; a saved chat may take an assistant again once its run has ended.
        let reply: (value: unknown) => void = () => {}
        h.request.mockReturnValueOnce(new Promise((resolve) => { reply = resolve }))
        const sent = sendLine(root, 'first')
        await vi.waitFor(() => expect(h.request).toHaveBeenCalledTimes(1))
        flushSync()
        for (const id of ['p1', 'p2', 'p3']) {
            expect(optionOf(root, id).disabled).toBe(false)
        }
        expect(optionOf(root, assistantValue(voiced)).disabled).toBe(true)
        expect(optionOf(root, assistantValue(plain)).disabled).toBe(true)
        reply({ type: 'success', result: 'reply' })
        await sent
        expect(optionOf(root, assistantValue(voiced)).disabled).toBe(false)

        // A bound chat is locked the same way once it has turns.
        utilityConversation.assistantId = voiced
        flushSync()
        for (const id of ['p1', 'p2', 'p3']) {
            expect(optionOf(root, id).disabled).toBe(true)
        }
    })

    test('in Hybrid an assistant with no persona is disabled and one with a persona is not', () => {
        expect(setUtilityMode('hybrid')).toBe(true)
        const root = open()

        expect(optionOf(root, assistantValue(plain)).disabled).toBe(true)
        expect(optionOf(root, assistantValue(voiced)).disabled).toBe(false)
        expect(optionOf(root, assistantValue(plain)).textContent?.trim()).toBe('Bob')
    })

    test('an assistant whose deletion has begun is disabled in Utility mode', () => {
        markAssistantDeleting(voiced)
        const root = open()

        expect(optionOf(root, assistantValue(voiced)).disabled).toBe(true)
        expect(optionOf(root, assistantValue(plain)).disabled).toBe(false)
    })

    test('while bound, the screen follows the assistant\'s current preset, not the stale selection', () => {
        expect(setUtilityAssistant(voiced)).toBe(true)
        utilitySelection.presetId = 'p3'
        const root = open()
        // Ann is on p2, which has a persona.
        expect(maybe(root, 'utility-persona-hybrid-only')).not.toBeNull()

        expect(setAssistantPreset(voiced, 'p3').ok).toBe(true)
        flushSync()
        expect(maybe(root, 'utility-persona-hybrid-only')).toBeNull()
    })
})

describe('T4.16b (D): the select handler writes', () => {
    test('(a) an assistant pick binds it and selects the assistant\'s preset, never the option value', () => {
        const root = open()
        expect(utilitySelection.presetId).toBe('p1')

        choose(root, assistantValue(voiced))

        expect(utilityConversation.assistantId).toBe(voiced)
        expect(utilitySelection.presetId).toBe('p2')
        expect(utilitySelection.presetId).not.toContain('assistant:')
        expect(selectOf(root).value).toBe(assistantValue(voiced))
    })

    test('(b) a preset pick in a bound, unlocked chat unbinds it and selects that preset', () => {
        expect(setUtilityAssistant(voiced)).toBe(true)
        const root = open()

        choose(root, 'p3')

        expect(utilityConversation.assistantId).toBeNull()
        expect(utilitySelection.presetId).toBe('p3')
        expect(selectOf(root).value).toBe('p3')
    })

    test('(c) a refused assistant pick leaves the binding and the selection, and the select shows them again', async () => {
        const root = open()
        markAssistantDeleting(voiced)

        choose(root, assistantValue(voiced))
        await settle()

        expect(utilityConversation.assistantId).toBeNull()
        expect(utilitySelection.presetId).toBe('p1')
        expect(selectOf(root).value).toBe('p1')
    })

    test('an unlisted value writes nothing', async () => {
        const root = open()
        const select = selectOf(root)
        const stray = document.createElement('option')
        stray.value = 'assistant:no-such-assistant'
        select.appendChild(stray)
        const strayPreset = document.createElement('option')
        strayPreset.value = 'no-such-preset'
        select.appendChild(strayPreset)

        choose(root, 'assistant:no-such-assistant')
        await settle()

        expect(utilityConversation.assistantId).toBeNull()
        expect(utilitySelection.presetId).toBe('p1')

        choose(root, 'no-such-preset')
        await settle()

        expect(utilityConversation.assistantId).toBeNull()
        expect(utilitySelection.presetId).toBe('p1')
    })
})
