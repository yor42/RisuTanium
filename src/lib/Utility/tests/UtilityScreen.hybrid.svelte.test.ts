// @vitest-environment jsdom

/**
 * The Utility screen in Hybrid (#1271 S2). RR = regression reproducer (red on the pre-flip base by assertion), CG =
 * compatibility guard (passes before and after), NEW-API = needs an export the base lacks.
 *
 * REAL: the screen, the workspace picker, History, the conversation engine and the run registry, the
 * page-mode store. MOCKED: the model request, the desktop-transport probe (so a non-desktop page can be simulated), the
 * confirm dialog, `downloadFile`, `DBState` (a `$state` object, as the page holds it) and the model picker.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    desktop: true,
    request: vi.fn(),
    confirm: vi.fn(async (_message: string) => true),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/globalApi.svelte'), async (importOriginal) => ({ ...(await importOriginal()), downloadFile: vi.fn() }) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => h.desktop,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return { LLMFormat: types.LLMFormat, getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }) }
})
vi.mock('../../UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))

import { language } from 'src/lang'
import { downloadFile } from 'src/ts/globalApi.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { newConversationRecord, resetConversationWriter, getSavedConversation } from 'src/ts/process/utility/conversations/conversationStore'
import type { Conversation, Turn } from 'src/ts/process/utility/conversations/conversationModel'
import {
    getUtilityMode, newUtilityConversation, setUtilityMode, setUtilityWorkspace, utilityConversation, utilitySelection,
} from 'src/ts/process/utility/utilityConversation.svelte'
import { DBState } from 'src/ts/stores.svelte'
import { closeManager, takeManagerRequest } from 'src/ts/manager/managerOpen'
import ConversationHistory from '../ConversationHistory.svelte'
import UtilityScreen, { utilityMarkdown } from '../UtilityScreen.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(component: typeof UtilityScreen | typeof ConversationHistory = UtilityScreen): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(component as never, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    return target
}

const PLAIN = { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }
const VOICE = { ...PLAIN, persona: 'Speak like a pirate.' }
const WORKSPACE = { id: 'w1', name: 'Notes', createdAt: 1, files: [] }

type ModeToggle = { visibleModes: string[], hideUnusedModes: boolean }
const ALL_MODES: ModeToggle = { visibleModes: ['rp', 'hybrid', 'utility'], hideUnusedModes: false }
const NO_HYBRID: ModeToggle = { visibleModes: ['rp', 'utility'], hideUnusedModes: true }

function seed(presets: Array<Record<string, unknown>>, toggle: ModeToggle = ALL_MODES, extra: Record<string, unknown> = {}) {
    DBState.db = {
        hideAllImages: false,
        taskPresets: presets,
        utilityWorkspaces: [WORKSPACE],
        customAPIFormat: 0,
        useInstructPrompt: false,
        ...toggle,
        ...extra,
    } as never
}

function byId<T extends HTMLElement>(root: HTMLElement, testId: string): T {
    const found = root.querySelector<T>(`[data-testid="${testId}"]`)
    if (!found) {
        throw new Error(`no element ${testId}`)
    }
    return found
}

const maybe = (root: HTMLElement, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)

function buttonWithText(root: HTMLElement, text: string): HTMLButtonElement {
    const found = Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === text)
    if (!found) {
        throw new Error(`no button "${text}"`)
    }
    return found
}

const titleOf = (root: HTMLElement) => root.querySelector('h1')!.textContent
const modeRadios = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLInputElement>('input[name="utility-mode"]'))

function type(root: HTMLElement, text: string): void {
    const input = byId<HTMLTextAreaElement>(root, 'utility-input')
    input.value = text
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}

async function sendOnce(root: HTMLElement, text: string): Promise<void> {
    utilitySelection.presetId = 'p1'
    flushSync()
    type(root, text)
    buttonWithText(root, language.utility.send).click()
    flushSync()
    await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
    await vi.waitFor(() => expect(utilityConversation.turns.length).toBeGreaterThan(0))
    flushSync()
}

beforeEach(async () => {
    h.desktop = true
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'reply' })
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    resetPageStorageModeForTests()
    resetConversationWriter()
    seed([VOICE])
    setPageStorageMode({ kind: 'store2' })
    utilityConversation.mode = 'utility'
    await newUtilityConversation(async () => true)
    utilitySelection.presetId = ''
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    utilityConversation.mode = 'utility'
    closeManager()
    resetPageStorageModeForTests()
})

describe('U5 (RR): the title and the mode switch', () => {
    test('RR: the title is Hybrid in Hybrid and Utility otherwise', () => {
        const root = open()
        expect(titleOf(root)).toBe(language.utility.title)

        expect(setUtilityMode('hybrid')).toBe(true)
        flushSync()
        expect(titleOf(root)).toBe(language.utility.titleHybrid)
        expect(language.utility.titleHybrid).not.toBe(language.utility.title)
    })

    test('RR: an empty conversation shows the switch when the toggle includes Hybrid and Utility is visible; choosing Hybrid sets the mode', () => {
        const root = open()

        const radios = modeRadios(root)
        expect(radios.map((radio) => radio.value)).toEqual(['utility', 'hybrid'])
        expect(radios.map((radio) => radio.disabled)).toEqual([false, false])
        expect(radios.map((radio) => radio.checked)).toEqual([true, false])
        expect(maybe(root, 'utility-mode-locked')).toBeNull()

        radios[1].click()
        flushSync()
        expect(getUtilityMode()).toBe('hybrid')
        expect(modeRadios(root).map((radio) => radio.checked)).toEqual([false, true])
        expect(titleOf(root)).toBe(language.utility.titleHybrid)
    })

    test('RR: the visibility rule: toggle off hides it in Utility, an open Hybrid keeps it, a page without Utility hides it', () => {
        seed([VOICE], NO_HYBRID)
        const hiddenToggle = open()
        expect(maybe(hiddenToggle, 'utility-mode-switch')).toBeNull()

        expect(setUtilityMode('hybrid')).toBe(true)
        flushSync()
        expect(maybe(hiddenToggle, 'utility-mode-switch')).not.toBeNull()

        utilityConversation.mode = 'utility'
        seed([VOICE], ALL_MODES)
        h.desktop = false
        const noUtility = open()
        expect(maybe(noUtility, 'utility-mode-switch')).toBeNull()
    })

    test('RR: with turns the switch is disabled and says why; New keeps Hybrid and unlocks it', async () => {
        const root = open()
        expect(setUtilityMode('hybrid')).toBe(true)
        flushSync()

        await sendOnce(root, 'hello')

        expect(modeRadios(root).map((radio) => radio.disabled)).toEqual([true, true])
        expect(byId(root, 'utility-mode-locked').textContent).toBe(language.utility.mode.locked)
        // The disabled radios point at the visible reason, so a screen reader reaches it with the "disabled" state.
        expect(byId(root, 'utility-mode-locked').id).toBe('utility-mode-locked')
        for (const radio of modeRadios(root)) {
            expect(radio.getAttribute('aria-describedby')).toBe('utility-mode-locked')
        }
        expect(getUtilityMode()).toBe('hybrid')

        buttonWithText(root, language.utility.newConversation).click()
        await vi.waitFor(() => expect(utilityConversation.turns).toHaveLength(0))
        flushSync()
        expect(getUtilityMode()).toBe('hybrid')
        expect(modeRadios(root).map((radio) => radio.disabled)).toEqual([false, false])
        expect(maybe(root, 'utility-mode-locked')).toBeNull()
        for (const radio of modeRadios(root)) {
            expect(radio.hasAttribute('aria-describedby')).toBe(false)
        }
        expect(titleOf(root)).toBe(language.utility.titleHybrid)
    })

    test('RR: the screen exports the transcript under the Hybrid heading in Hybrid and the Utility heading otherwise', async () => {
        const root = open()
        expect(setUtilityMode('hybrid')).toBe(true)
        flushSync()
        await sendOnce(root, 'hello')
        vi.mocked(downloadFile).mockClear()

        buttonWithText(root, language.utility.saveMarkdown).click()
        await vi.waitFor(() => expect(downloadFile).toHaveBeenCalledTimes(1))

        const hybridText = vi.mocked(downloadFile).mock.calls[0][1] as string
        expect(hybridText.split('\n')[0]).toBe(`# ${language.utility.markdownTitleHybrid}: Fixer`)
    })

    test('CG: the screen exports under the Utility heading in Utility', async () => {
        const root = open()
        await sendOnce(root, 'hello')
        vi.mocked(downloadFile).mockClear()

        buttonWithText(root, language.utility.saveMarkdown).click()
        await vi.waitFor(() => expect(downloadFile).toHaveBeenCalledTimes(1))

        expect((vi.mocked(downloadFile).mock.calls[0][1] as string).split('\n')[0]).toBe(`# ${language.utility.markdownTitle}: Fixer`)
    })

    test('NEW-API: the Markdown heading follows the mode', () => {
        expect(utilityMarkdown(null, []).split('\n')[0]).toBe(`# ${language.utility.markdownTitle}`)
        expect(utilityMarkdown('Fixer', [], 'utility').split('\n')[0]).toBe(`# ${language.utility.markdownTitle}: Fixer`)
        expect(utilityMarkdown('Fixer', [], 'hybrid').split('\n')[0]).toBe(`# ${language.utility.markdownTitleHybrid}: Fixer`)
    })
})

describe('U6 (RR): the Hybrid notes are plain text, never alerts', () => {
    const noWorkspace = () => language.utility.hybridNoWorkspace
    const noPersona = () => language.utility.hybridNoPersona

    test('RR: no workspace and a persona-less preset show both notes, neither an alert, and Send stays enabled', () => {
        seed([PLAIN])
        const root = open()
        expect(setUtilityMode('hybrid')).toBe(true)
        utilitySelection.presetId = 'p1'
        flushSync()

        const workspaceNote = byId(root, 'utility-hybrid-no-workspace')
        const personaNote = byId(root, 'utility-hybrid-no-persona')
        expect(workspaceNote.textContent).toBe(noWorkspace())
        expect(personaNote.textContent).toBe(noPersona())
        for (const note of [workspaceNote, personaNote]) {
            expect(note.getAttribute('role')).toBeNull()
            expect(note.closest('[role="alert"]')).toBeNull()
        }
        type(root, 'hello')
        expect(buttonWithText(root, language.utility.send).disabled).toBe(false)
    })

    test('RR: a bound workspace and a persona preset show neither note', () => {
        const root = open()
        expect(setUtilityMode('hybrid')).toBe(true)
        expect(setUtilityWorkspace('w1')).toBe(true)
        utilitySelection.presetId = 'p1'
        flushSync()

        expect(maybe(root, 'utility-hybrid-no-workspace')).toBeNull()
        expect(maybe(root, 'utility-hybrid-no-persona')).toBeNull()
    })

    test('CG: Utility shows neither note, whatever the workspace or preset', () => {
        seed([PLAIN])
        const root = open()
        utilitySelection.presetId = 'p1'
        flushSync()

        expect(getUtilityMode()).toBe('utility')
        expect(maybe(root, 'utility-hybrid-no-workspace')).toBeNull()
        expect(maybe(root, 'utility-hybrid-no-persona')).toBeNull()
        expect(root.textContent).not.toContain(noWorkspace())
        expect(root.textContent).not.toContain(noPersona())
    })
})

describe('U7: the empty-preset state', () => {
    test('RR: Hybrid with no presets says so and offers a create button; mounting creates nothing', () => {
        seed([])
        const root = open()
        expect(setUtilityMode('hybrid')).toBe(true)
        flushSync()

        expect(byId(root, 'utility-no-presets').textContent).toBe(language.utility.hybridNoPresets)
        expect(buttonWithText(root, language.utility.createPersonaPreset)).toBeDefined()
        expect(DBState.db.taskPresets).toHaveLength(0)
        expect(maybe(root, 'task-preset-fields')).toBeNull()
    })

    test('RR: tapping create opens the manager on a new preset; the screen shows no editor and adds nothing itself', () => {
        seed([])
        const root = open()
        expect(setUtilityMode('hybrid')).toBe(true)
        flushSync()

        buttonWithText(root, language.utility.createPersonaPreset).click()
        flushSync()

        expect(DBState.db.taskPresets).toHaveLength(0)
        expect(maybe(root, 'task-preset-fields')).toBeNull()
        expect(root.querySelector('#task-preset-name')).toBeNull()
        expect(takeManagerRequest()).toEqual({ tab: 'presets', mode: 'hybrid', newPreset: true })
    })

    test('RR: Manage presets opens the manager in the screen\'s mode and adds no preset', () => {
        seed([PLAIN])
        const root = open()
        expect(setUtilityMode('hybrid')).toBe(true)
        flushSync()

        buttonWithText(root, language.utility.manager.manage).click()
        flushSync()

        expect(DBState.db.taskPresets).toHaveLength(1)
        expect(takeManagerRequest()).toEqual({ tab: 'presets', mode: 'hybrid' })
    })

    test('CG: Utility with no presets keeps the plain message and offers no create button', () => {
        seed([])
        const root = open()

        expect(byId(root, 'utility-no-presets').textContent).toBe(language.utility.noPresets)
        expect(Array.from(root.querySelectorAll('button')).some((button) => button.textContent?.trim() === language.utility.createPersonaPreset)).toBe(false)
        expect(DBState.db.taskPresets).toHaveLength(0)
    })
})

describe('U9 (CG, post-flip guard): the preset selector stays usable once the conversation has turns', () => {
    test('CG: enabled with turns, the option text is the preset name', async () => {
        const root = open()
        expect(setUtilityMode('hybrid')).toBe(true)
        flushSync()
        await sendOnce(root, 'hello')

        const select = root.querySelector<HTMLSelectElement>('select')!
        expect(select.disabled).toBe(false)
        expect(Array.from(select.options).map((option) => option.textContent?.trim())).toContain('Fixer')
        expect(select.selectedOptions[0].textContent?.trim()).toBe('Fixer')
    })
})

describe('U15 (CG, post-flip guard): the History render of a Hybrid record with an unknown req token writes nothing', () => {
    test('CG: the row shows the Hybrid badge and the stored bytes are identical after the render', () => {
        const turns: Turn[] = [
            { id: 'a', role: 'user', content: 'q', at: 1 },
            { id: 'b', role: 'assistant', content: 'r', at: 2, state: 'done' },
        ]
        const seeded: Conversation = {
            id: 'r1',
            record: { ...newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: 'title r1', at: 1 }), req: ['x-future-token'] },
            turns,
        }
        seed([VOICE], ALL_MODES, { utilityConversations: [seeded] })
        const before = JSON.stringify(getSavedConversation('r1'))
        expect(before).toContain('x-future-token')

        const root = open(ConversationHistory)

        expect(byId(root, 'history-badge').textContent).toBe(language.utility.history.modeHybrid)
        expect(byId(root, 'history-resume').textContent).toBe(language.utility.history.openReadOnly)
        expect(JSON.stringify(getSavedConversation('r1'))).toBe(before)
    })
})

describe('server notices are rendered (NM, #1602)', () => {
    test('every notice of the last listing shows its text, needsSignIn and desktopOnly included, and a new conversation clears them', async () => {
        const servers = language.utility.servers
        utilityConversation.serverNotices = [
            { key: 'needsSignIn:a', text: servers.needsSignIn('Docs') },
            { key: 'desktopOnly:b', text: servers.desktopOnly('Filesystem') },
            { key: 'redirectRefused:c', text: servers.redirectRefused('Moved') },
        ]
        const root = open()
        const items = Array.from(root.querySelectorAll('[data-testid="utility-server-notice"]')).map((item) => item.textContent)
        expect(items).toEqual([servers.needsSignIn('Docs'), servers.desktopOnly('Filesystem'), servers.redirectRefused('Moved')])
        utilityConversation.serverNotices = []
        flushSync()
        expect(root.querySelector('[data-testid="utility-server-notices"]')).toBeNull()
    })

    test('two notices with the same key both render', () => {
        utilityConversation.serverNotices = [{ key: 'k', text: 'one' }, { key: 'k', text: 'two' }]
        const root = open()
        expect(root.querySelectorAll('[data-testid="utility-server-notice"]')).toHaveLength(2)
    })
})

describe('T41: the used-memory footer on a shown reply', () => {
    const stored = {
        v: 1 as const,
        owner: { kind: 'casual' as const },
        total: 9,
        items: [{ k: 'turn' as const, c: 'c1', t: 't1', h: 'h1' }, { k: 'turn' as const, c: 'c1', t: 't2', h: 'h2' }],
    }

    test('a reply whose stored member holds two items shows the count of those items, and a user turn shows none', () => {
        utilityConversation.turns = [
            { role: 'user', content: 'Hello' },
            { role: 'assistant', content: 'Hi', state: 'done' },
        ]
        utilityConversation.turnMeta = [{ id: 'u1', at: 1, usedMemory: stored }, { id: 'a1', at: 2, usedMemory: stored }]
        const root = open()

        const toggles = Array.from(root.querySelectorAll('[data-testid="used-memory-toggle"]'))
        expect(toggles.map((node) => node.textContent)).toEqual([language.utility.memory.usedCount(2)])
        expect(toggles[0].closest('[data-testid="utility-turns"] > div')?.textContent).toContain('Hi')
    })

    test('a reply with no stored member shows none', () => {
        utilityConversation.turns = [{ role: 'user', content: 'Hello' }, { role: 'assistant', content: 'Hi', state: 'done' }]
        utilityConversation.turnMeta = [{ id: 'u1', at: 1 }, { id: 'a1', at: 2 }]
        const root = open()

        expect(maybe(root, 'used-memory-toggle')).toBeNull()
    })
})
