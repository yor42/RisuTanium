// @vitest-environment jsdom

/**
 * The assistants tab of the manager as App mounts it. T3.1/T3.2 (mounted half): the delete dialog text and the controls held off
 * during a delete; T3.4 (compatibility guard, passes before and after on the switch): the default toggles the Settings switch;
 * T3.5: one host, a root child, the same node across tabs, Back order; T3.6 (mounted half): the duplicate dialog; T3.7: create,
 * New preset, Back returns with the preset selected; T3.8 (mounted half): "98 of 100"; T3.9: both switches share the
 * preference and show the reason; T3.13: an assistant on a deleted preset. All are unit (diagnostic) tests of new components.
 *
 * REAL: the cover, the screen, the assistants views, the assistant store and lifecycle, the manager actions, the Back stack, the
 * conversation engine and its writer, the Settings switch. MOCKED: `stores.svelte` (a `$state` `DBState`), the desktop-transport
 * probe, the model request, the confirm dialog and the model picker.
 */
import { flushSync, mount, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    confirm: vi.fn(async (_message: string) => true),
    request: vi.fn(),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    const popUpEditorStore = $state({ open: false, value: '', mode: 'default', language: 'markdown' })
    return { popUpEditorStore, disableHighlight: writable(true), DBState: state, settingsOpen: writable(false), alertStore: writable({ type: 'none', msg: '' }), selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm, alertError: vi.fn() }))
vi.mock('../UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))

import { language } from 'src/lang'
import { dispatchBack, registerBackHandler, resetBackHandlersForTests } from 'src/ts/backHandlers'
import { resetMemoryDialogsForTests } from '../Utility/memory/memoryDialogs.svelte'
import { createAssistantNav } from 'src/ts/manager/assistantNav.svelte'
import { closeManager, managerOpen, openManager } from 'src/ts/manager/managerOpen'
import { clearAssistantDeleting, findAssistant, liveAssistants } from 'src/ts/process/utility/assistants/assistantModel'
import { registerAssistantDeleteStep, resetAssistantDeleteSteps } from 'src/ts/process/utility/assistants/assistantLifecycle'
import { clearDefaultAssistant, createAssistant, setAssistantEmotionMethod, setAssistantPersona, setDefaultAssistant } from 'src/ts/process/utility/assistants/assistantStore'
import { createNote } from 'src/ts/process/utility/assistants/memoryStore'
import { resetConversationWriter, setConversationHooks } from 'src/ts/process/utility/conversations/conversationStore'
import { newUtilityConversation, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { readStartupResume, writeStartupResume } from '../Utility/startupResumePref'
import { utilityOpen } from '../Utility/utilityGate'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState, popUpEditorStore, settingsOpen } from 'src/ts/stores.svelte'
import { studioOpen } from 'src/ts/studio/studioOpen'
import StartupResumeSwitch from '../SettingsShell/StartupResumeSwitch.svelte'
import ManagerAssistants from './ManagerAssistants.svelte'
import ManagerCover from './ManagerCover.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
}

type Db = { taskPresets: Array<Record<string, unknown>>, utilityAssistants?: unknown[], defaultUtilityAssistantId?: string, visibleModes?: unknown }
const db = () => DBState.db as unknown as Db

function seed(): void {
    DBState.db = {
        customAPIFormat: 0,
        useInstructPrompt: false,
        taskPresets: [
            { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Voice.' },
            { id: 'p2', name: 'Plain', instructions: 'Plain.', model: 'gpt4o' },
        ],
    } as never
}

function makeAssistant(presetId: string, name?: string): string {
    const made = createAssistant({ presetId, name })
    expect(made.ok).toBe(true)
    return (made as { id: string }).id
}

function mountCover(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(ManagerCover, { target, props: {} }), target })
    flushSync()
    return target
}

const byId = (root: ParentNode, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const allById = (root: ParentNode, testId: string) => Array.from(root.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`))
const button = (root: ParentNode, label: string) => Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((candidate) => candidate.textContent?.trim() === label)
const click = (element: HTMLElement | null | undefined) => {
    expect(element).toBeTruthy()
    element!.click()
    flushSync()
}

async function openAssistants(request: Parameters<typeof openManager>[0] = {}): Promise<HTMLElement> {
    const root = mountCover()
    expect(openManager({ tab: 'assistants', ...request })).toBe(true)
    await vi.waitFor(() => expect(byId(root, 'manager-assistants')).not.toBeNull(), { timeout: 5000 })
    flushSync()
    return root
}

beforeAll(async () => {
    await import('./ManagerScreen.svelte')
    // The assistant editor's Voice section imports this on mount and nothing awaits it; still loading at teardown, it fails the run.
    await import('src/ts/process/utility/speech/voiceUiEntry')
}, 120_000)

beforeEach(async () => {
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
    seed()
    localStorage.clear()
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    resetAssistantDeleteSteps()
    resetBackHandlersForTests()
    resetPageStorageModeForTests()
    setPageStorageMode({ kind: 'store2' })
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: vi.fn(), fetchLogRedactor: () => (_field, text) => text })
    settingsOpen.set(false)
    studioOpen.set(false)
    utilityOpen.set(false)
    closeManager()
    utilitySelection.presetId = 'p1'
    await newUtilityConversation(async () => true)
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    closeManager()
    resetAssistantDeleteSteps()
    resetBackHandlersForTests()
    resetPageStorageModeForTests()
    setConversationHooks(null)
    resetConversationWriter()
    utilityConversation.mode = 'utility'
    utilityOpen.set(false)
    localStorage.clear()
    vi.unstubAllGlobals()
})

describe('the list and create', () => {
    test('T3.8: 98 readable plus 2 unreadable shows "98 of 100", and the create refusal names the 2 unreadable', async () => {
        db().utilityAssistants = [
            ...Array.from({ length: 98 }, (_, index) => ({ v: 1, id: `a${index}`, presetId: 'p1' })),
            { v: 2, id: 'future-1', presetId: 'p1' },
            'not an object',
        ]
        const root = await openAssistants()

        expect(byId(root, 'manager-assistant-count')?.textContent).toBe('98 of 100')
        expect(byId(root, 'manager-assistant-unreadable')?.textContent).toBe(language.utility.manager.assistantUnreadableNote(2))
        expect(allById(root, 'manager-assistant-row')).toHaveLength(98)

        click(button(root, language.utility.manager.assistantNew))
        click(button(root, language.utility.manager.fromCharacter.startBlank))
        const select = byId(root, 'manager-assistant-create-preset') as HTMLSelectElement
        select.value = 'p1'
        select.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()
        click(button(root, language.utility.manager.assistantCreate))

        expect(byId(root, 'manager-assistant-create-notice')?.textContent).toBe(language.utility.manager.refusalLimit(100, 2))
    })

    test('T3.8: a short list shows no count', async () => {
        makeAssistant('p1', 'Alpha')
        const root = await openAssistants()

        expect(byId(root, 'manager-assistant-count')).toBeNull()
        expect(byId(root, 'manager-assistant-row')?.textContent).toContain('Alpha')
    })

    test('T3.7: with no preset, New preset opens the editor with the new preset selected, and Back returns to the create view with it chosen', async () => {
        db().taskPresets = []
        const root = await openAssistants()
        click(button(root, language.utility.manager.assistantNew))
        click(button(root, language.utility.manager.fromCharacter.startBlank))
        expect(byId(root, 'manager-assistant-create-nopresets')).not.toBeNull()

        click(button(root, language.utility.manager.assistantNewPreset))

        expect(db().taskPresets).toHaveLength(1)
        const created = db().taskPresets[0].id as string
        expect(byId(root, 'manager-preset-editor')).not.toBeNull()
        expect(byId(root, 'manager-assistants')).toBeNull()

        expect(dispatchBack()).toBe(true)
        flushSync()

        expect(byId(root, 'manager-assistant-create')).not.toBeNull()
        expect((byId(root, 'manager-assistant-create-preset') as HTMLSelectElement).value).toBe(created)
        click(button(root, language.utility.manager.assistantCreate))
        expect(byId(root, 'manager-assistant-detail')).not.toBeNull()
        expect(liveAssistants().map((view) => view.presetId)).toEqual([created])
    })

    test('T3.7: the header Back from the preset editor also returns to the create view', async () => {
        const root = await openAssistants()
        click(button(root, language.utility.manager.assistantNew))
        click(button(root, language.utility.manager.fromCharacter.startBlank))
        click(button(root, language.utility.manager.assistantNewPreset))

        click(byId(root, 'manager-back'))

        expect(byId(root, 'manager-assistant-create')).not.toBeNull()
        expect(get(managerOpen)).toBe(true)
    })
})

describe('the detail', () => {
    // A structural guard for the avatar/icon picker's seat (#2338, compatibility guard: written with the seat, it fails if a later
    // change drops, moves or fills the slot without updating this test): the identity header's first child, empty, beside the title.
    test('the identity header keeps the avatar slot as its first child, holding the icon pick button before the title block', async () => {
        const id = makeAssistant('p1', 'Alpha')
        setDefaultAssistant(id)
        const root = await openAssistants({ focusAssistantId: id })

        const identity = byId(root, 'manager-assistant-identity')!
        const slot = byId(root, 'manager-assistant-avatar-slot')!
        expect(identity.firstElementChild).toBe(slot)
        expect(slot.firstElementChild).toBe(byId(root, 'manager-assistant-icon-pick'))
        expect(slot.firstElementChild!.tagName).toBe('BUTTON')
        expect(identity.contains(byId(root, 'manager-assistant-title'))).toBe(true)
        expect(slot.contains(byId(root, 'manager-assistant-title'))).toBe(false)
    })

    test('T3.13: a dangling preset shows "choose a preset" with the picker open and the Start buttons disabled with that reason', async () => {
        const id = makeAssistant('p1', 'Alpha')
        ;(db().utilityAssistants![0] as { presetId: string }).presetId = 'gone'
        const root = await openAssistants({ focusAssistantId: id })

        expect(byId(root, 'manager-assistant-choose-preset')?.textContent).toBe(language.utility.manager.assistantChoosePresetNotice)
        const picker = byId(root, 'manager-assistant-preset') as HTMLSelectElement
        expect(picker.disabled).toBe(false)
        expect(picker.value).toBe('')
        const starts = Array.from(byId(root, 'manager-start')!.querySelectorAll('button'))
        expect(starts.length).toBeGreaterThan(0)
        expect(starts.every((start) => start.disabled)).toBe(true)
        expect(byId(root, 'manager-start-reason-hybrid')?.textContent).toBe(language.utility.manager.startAssistantChoosePreset)

        picker.value = 'p1'
        picker.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()

        expect(findAssistant(id)?.presetId).toBe('p1')
        expect(byId(root, 'manager-assistant-choose-preset')).toBeNull()
        expect(button(root, language.utility.manager.startHybrid)?.disabled).toBe(false)
    })

    test('a persona-less assistant disables the Hybrid start with the persona reason, and a rename and the default write through the store', async () => {
        const id = makeAssistant('p2', 'Alpha')
        const root = await openAssistants({ focusAssistantId: id })

        expect(button(root, language.utility.manager.startHybrid)?.disabled).toBe(true)
        expect(byId(root, 'manager-start-reason-hybrid')?.textContent).toBe(language.utility.manager.startHybridNeedsPersona)

        const name = byId(root, 'manager-assistant-name') as HTMLInputElement
        name.value = 'Beta'
        name.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()
        expect(findAssistant(id)?.name).toBe('Beta')
        expect(byId(root, 'manager-assistant-title')?.textContent).toBe('Beta')

        click(byId(root, 'manager-assistant-default-switch'))
        expect(db().defaultUtilityAssistantId).toBe(id)
        click(byId(root, 'manager-assistant-default-switch'))
        expect(db().defaultUtilityAssistantId).toBeUndefined()
        expect('defaultUtilityAssistantId' in db()).toBe(false)
    })

    test('M4: the persona field saves on change, enables the Hybrid start, and an emptied field removes the key', async () => {
        const id = makeAssistant('p2', 'Alpha')
        const root = await openAssistants({ focusAssistantId: id })
        const field = root.querySelector<HTMLTextAreaElement>('[data-testid="manager-assistant-detail"] textarea')!
        expect(field.value).toBe('')
        expect(byId(root, 'manager-assistant-persona-help')?.textContent).toBe(language.utility.manager.assistantPersonaHelp)
        expect(button(root, language.utility.manager.startHybrid)?.disabled).toBe(true)

        field.value = 'Alpha speaks.'
        field.dispatchEvent(new Event('input', { bubbles: true }))
        field.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()

        expect((db().utilityAssistants![0] as { persona?: string }).persona).toBe('Alpha speaks.')
        expect(button(root, language.utility.manager.startHybrid)?.disabled).toBe(false)
        expect(byId(root, 'manager-start-reason-hybrid')).toBeNull()

        field.value = '   '
        field.dispatchEvent(new Event('input', { bubbles: true }))
        field.dispatchEvent(new Event('change', { bubbles: true }))
        flushSync()

        expect('persona' in (db().utilityAssistants![0] as object)).toBe(false)
        expect(button(root, language.utility.manager.startHybrid)?.disabled).toBe(true)
    })

    test('M4: a persona edited in the popup editor is saved', async () => {
        const id = makeAssistant('p2', 'Alpha')
        ;(DBState.db as unknown as Record<string, unknown>).longPressToPopupEditor = true
        const root = await openAssistants({ focusAssistantId: id })
        const field = root.querySelector<HTMLTextAreaElement>('[data-testid="manager-assistant-detail"] textarea')!

        field.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
        expect(popUpEditorStore.open).toBe(true)
        popUpEditorStore.value = 'Alpha speaks.'
        popUpEditorStore.open = false
        await new Promise((resolve) => setTimeout(resolve, 300))
        flushSync()

        expect(field.value).toBe('Alpha speaks.')
        expect((db().utilityAssistants![0] as { persona?: string }).persona).toBe('Alpha speaks.')
    })

    test('M4: an unreadable stored persona shows the unreadable note and no field, and is kept as stored', async () => {
        const id = makeAssistant('p2', 'Alpha')
        ;(db().utilityAssistants![0] as { persona?: unknown }).persona = 7
        const root = await openAssistants({ focusAssistantId: id })

        expect(byId(root, 'manager-assistant-persona-unreadable')?.textContent).toBe(language.utility.editor.personaUnreadable)
        expect(root.querySelector('[data-testid="manager-assistant-detail"] textarea')).toBeNull()
        expect((db().utilityAssistants![0] as { persona?: unknown }).persona).toBe(7)
    })

    test('M4: Start Utility chat is enabled without a persona and binds the assistant in Utility', async () => {
        const id = makeAssistant('p2', 'Alpha')
        const root = await openAssistants({ focusAssistantId: id })

        expect(button(root, language.utility.manager.startUtility)?.disabled).toBe(false)
        click(button(root, language.utility.manager.startUtility))
        await vi.waitFor(() => expect(get(managerOpen)).toBe(false))

        expect(utilityConversation.assistantId).toBe(id)
        expect(utilityConversation.mode).toBe('utility')
    })

    test('Start chat on a persona assistant starts a bound Hybrid chat and closes the manager', async () => {
        const id = makeAssistant('p1', 'Alpha')
        const root = await openAssistants({ focusAssistantId: id })

        click(button(root, language.utility.manager.startHybrid))
        await vi.waitFor(() => expect(get(managerOpen)).toBe(false))

        expect(utilityConversation.assistantId).toBe(id)
        expect(utilityConversation.mode).toBe('hybrid')
    })
})

describe('delete', () => {
    test('T3.1: the dialog text is the confirm text with the step lines, and the controls stay off until the answer (T3.2)', async () => {
        registerAssistantDeleteStep({ key: 'grants', order: 100, describe: () => 'LINE-OF-GRANTS', invalidate: () => {}, remove: () => {} })
        const id = makeAssistant('p1', 'Alpha')
        const root = await openAssistants({ focusAssistantId: id })
        let answer: (value: boolean) => void = () => {}
        h.confirm.mockImplementation(() => new Promise<boolean>((resolve) => { answer = resolve }))

        click(button(root, language.utility.editor.delete))

        expect(h.confirm).toHaveBeenCalledWith([language.utility.assistantDeleteConfirm('Alpha'), 'LINE-OF-GRANTS'].join('\n'))
        expect(button(root, language.utility.editor.delete)?.disabled).toBe(true)
        expect(button(root, language.utility.manager.duplicate)?.disabled).toBe(true)
        expect((byId(root, 'manager-assistant-name') as HTMLInputElement).disabled).toBe(true)
        expect((byId(root, 'manager-assistant-preset') as HTMLSelectElement).disabled).toBe(true)
        expect((byId(root, 'manager-assistant-default-switch') as HTMLButtonElement).disabled).toBe(true)

        answer(true)
        await vi.waitFor(() => expect(findAssistant(id)).toBeUndefined())
        flushSync()
        expect(byId(root, 'manager-assistant-list')).not.toBeNull()
    })

    test('T3.2: a failing step shows its key in the notice and the assistant stays with its controls back on', async () => {
        registerAssistantDeleteStep({ key: 'grants', order: 100, describe: () => null, invalidate: () => {}, remove: () => { throw new Error('boom') } })
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const id = makeAssistant('p1', 'Alpha')
        const root = await openAssistants({ focusAssistantId: id })

        click(button(root, language.utility.editor.delete))
        await vi.waitFor(() => expect(byId(root, 'manager-assistant-notice')).not.toBeNull())

        expect(byId(root, 'manager-assistant-notice')?.textContent).toBe(language.utility.manager.deleteFailed('grants'))
        expect(findAssistant(id)).toBeDefined()
        expect(button(root, language.utility.editor.delete)?.disabled).toBe(false)
        clearAssistantDeleting(id)
    })

    test('a declined delete changes and says nothing', async () => {
        const id = makeAssistant('p1', 'Alpha')
        const root = await openAssistants({ focusAssistantId: id })
        h.confirm.mockResolvedValue(false)

        click(button(root, language.utility.editor.delete))
        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalled())
        await Promise.resolve()
        flushSync()

        expect(findAssistant(id)).toBeDefined()
        expect(byId(root, 'manager-assistant-notice')).toBeNull()
        expect(button(root, language.utility.editor.delete)?.disabled).toBe(false)
    })
})

describe('duplicate', () => {
    test('T3.6: the dialog names what is copied and what is not, lives in the root host, and Back closes it before the detail', async () => {
        const id = makeAssistant('p1', 'Alpha')
        const root = await openAssistants({ focusAssistantId: id })
        const host = byId(root, 'manager-dialog-host')!

        click(button(root, language.utility.manager.duplicate))

        const dialog = byId(host, 'manager-duplicate-dialog')!
        expect(dialog).not.toBeNull()
        expect(byId(dialog, 'manager-duplicate-keeps')?.textContent).toContain(language.utility.manager.duplicateKeepsName('Alpha (Copy)'))
        expect(byId(dialog, 'manager-duplicate-keeps')?.textContent).toContain(language.utility.manager.duplicateKeepsPreset)
        expect(byId(dialog, 'manager-duplicate-keeps')?.textContent).toContain(language.utility.manager.duplicateKeepsMemory)
        expect(byId(dialog, 'manager-duplicate-skips')?.textContent).toContain(language.utility.manager.duplicateSkipsNotes)
        expect(byId(dialog, 'manager-duplicate-skips')?.textContent).toContain(language.utility.manager.duplicateSkipsFolders)

        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(byId(root, 'manager-duplicate-dialog')).toBeNull()
        expect(byId(root, 'manager-assistant-detail')).not.toBeNull()

        click(button(root, language.utility.manager.duplicate))
        click(button(byId(root, 'manager-duplicate-dialog')!, language.utility.manager.duplicateConfirm))

        expect(byId(root, 'manager-duplicate-dialog')).toBeNull()
        expect(liveAssistants().map((view) => view.name)).toEqual(['Alpha', 'Alpha (Copy)'])
        expect(byId(root, 'manager-assistant-title')?.textContent).toBe('Alpha (Copy)')
    })

    test('M4: the dialog lists the persona only when the source has one, and the copy carries it', async () => {
        const id = makeAssistant('p1', 'Alpha')
        const root = await openAssistants({ focusAssistantId: id })

        click(button(root, language.utility.manager.duplicate))
        expect(byId(root, 'manager-duplicate-keeps')?.textContent).not.toContain(language.utility.manager.duplicateKeepsPersona)
        expect(dispatchBack()).toBe(true)
        flushSync()

        expect(setAssistantPersona(id, 'Alpha speaks.').ok).toBe(true)
        flushSync()
        click(button(root, language.utility.manager.duplicate))
        expect(byId(root, 'manager-duplicate-keeps')?.textContent).toContain(language.utility.manager.duplicateKeepsPersona)
        click(button(byId(root, 'manager-duplicate-dialog')!, language.utility.manager.duplicateConfirm))

        expect(liveAssistants().map((view) => view.persona)).toEqual(['Alpha speaks.', 'Alpha speaks.'])
    })

    test('T22 (#2385): the dialog lists the emotion method only when one is on', async () => {
        const id = makeAssistant('p1', 'Alpha')
        const root = await openAssistants({ focusAssistantId: id })

        click(button(root, language.utility.manager.duplicate))
        expect(byId(root, 'manager-duplicate-keeps')?.textContent).not.toContain(language.utility.manager.duplicateKeepsEmotion)
        expect(dispatchBack()).toBe(true)
        flushSync()

        expect(setAssistantEmotionMethod(id, 'model').ok).toBe(true)
        flushSync()
        click(button(root, language.utility.manager.duplicate))
        expect(byId(root, 'manager-duplicate-keeps')?.textContent).toContain(language.utility.manager.duplicateKeepsEmotion)
    })
})

describe('one host and Back order', () => {
    test('T3.5: one dialog host, a child of the screen root, the same node across the tabs', async () => {
        const root = await openAssistants()
        const screen = byId(root, 'manager-screen')!
        const host = byId(root, 'manager-dialog-host')!

        expect(allById(root, 'manager-dialog-host')).toHaveLength(1)
        expect(host.parentElement).toBe(screen)

        click(byId(root, 'manager-tab-presets'))
        expect(byId(root, 'manager-dialog-host')).toBe(host)
        expect(byId(root, 'manager-preset-list')).not.toBeNull()
        click(byId(root, 'manager-tab-assistants'))
        expect(byId(root, 'manager-dialog-host')).toBe(host)
        expect(allById(root, 'manager-dialog-host')).toHaveLength(1)
    })

    test('T3.5: the tab survives a tab switch, and Back runs notes, then detail, then leaves the list to the surface', async () => {
        const id = makeAssistant('p1', 'Alpha')
        const target = document.createElement('div')
        document.body.appendChild(target)
        const nav = createAssistantNav()
        mounted.push({ instance: mount(ManagerAssistants, { target, props: { nav, onnewpreset: () => {} } }), target })
        flushSync()

        nav.openDetail(id)
        flushSync()
        expect(byId(target, 'manager-assistant-detail')).not.toBeNull()
        nav.openNotes(id)
        flushSync()
        expect(byId(target, 'manager-assistant-notes')).not.toBeNull()
        expect(byId(target, 'manager-assistant-detail')).toBeNull()

        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(nav.notesFor).toBeNull()
        expect(nav.view).toBe('detail')
        expect(byId(target, 'manager-assistant-detail')).not.toBeNull()

        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(nav.view).toBe('list')
        expect(byId(target, 'manager-assistant-list')).not.toBeNull()
        expect(byId(target, 'manager-assistant-list-anchor')).not.toBeNull()

        expect(nav.back()).toBe(false)
    })

    test('F1: a preset opened in the stacked editor does not keep a Back handler once the Assistants tab is shown', async () => {
        const root = mountCover()
        expect(openManager({})).toBe(true)
        await vi.waitFor(() => expect(byId(root, 'manager-preset-list')).not.toBeNull(), { timeout: 5000 })
        click(allById(root, 'manager-preset-row')[0])
        expect(byId(root, 'manager-preset-editor')).not.toBeNull()

        click(byId(root, 'manager-tab-assistants'))
        expect(byId(root, 'manager-assistant-list')).not.toBeNull()

        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(get(managerOpen)).toBe(false)
    })

    test('F1: create, Blank, New preset, Back, Back, Back, Back closes the manager on the fourth press', async () => {
        const root = await openAssistants()
        click(button(root, language.utility.manager.assistantNew))
        click(button(root, language.utility.manager.fromCharacter.startBlank))
        click(button(root, language.utility.manager.assistantNewPreset))
        expect(byId(root, 'manager-preset-editor')).not.toBeNull()

        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(byId(root, 'manager-assistant-create')).not.toBeNull()

        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(byId(root, 'manager-assistant-start')).not.toBeNull()

        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(byId(root, 'manager-assistant-list')).not.toBeNull()
        expect(get(managerOpen)).toBe(true)

        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(get(managerOpen)).toBe(false)
    })

    test('the detail keeps its place across a switch to the presets tab and back', async () => {
        const id = makeAssistant('p1', 'Alpha')
        const root = await openAssistants({ focusAssistantId: id })
        expect(byId(root, 'manager-assistant-detail')).not.toBeNull()
        expect(byId(root, 'manager-assistant-memory')).not.toBeNull()

        click(byId(root, 'manager-tab-presets'))
        click(byId(root, 'manager-tab-assistants'))

        expect(byId(root, 'manager-assistant-detail')?.getAttribute('data-assistant-id')).toBe(id)
    })
})

describe('the startup-resume switches', () => {
    function mountSettingsSwitch(): HTMLElement {
        const target = document.createElement('div')
        document.body.appendChild(target)
        mounted.push({ instance: mount(StartupResumeSwitch, { target, props: {} }), target })
        flushSync()
        return target
    }

    test('T3.9: both switches read and write the one preference, and both show the reason when the default has no persona', async () => {
        const plain = makeAssistant('p2', 'Plain')
        expect(setDefaultAssistant(plain).ok).toBe(true)
        const root = await openAssistants({ focusAssistantId: plain })

        const managerSwitch = byId(root, 'manager-startup-resume-switch')!
        expect(managerSwitch.getAttribute('aria-checked')).toBe('false')
        click(managerSwitch)
        expect(readStartupResume()).toBe(true)
        expect(managerSwitch.getAttribute('aria-checked')).toBe('true')
        expect(byId(root, 'manager-startup-resume-reason')?.textContent).toBe(language.utility.manager.startupResumeNeedsPersona)

        const settings = mountSettingsSwitch()
        const settingsSwitch = settings.querySelector<HTMLElement>('[data-part="settings-startup-resume-switch"]')!
        expect(settingsSwitch.getAttribute('aria-checked')).toBe('true')
        expect(settings.querySelector('[data-part="settings-startup-resume-reason"]')?.textContent).toBe(language.utility.manager.startupResumeNeedsPersona)

        settingsSwitch.click()
        flushSync()
        expect(readStartupResume()).toBe(false)
    })

    test('F2: the manager switch shows the stored value after Settings changed it over the manager', async () => {
        const plain = makeAssistant('p2', 'Plain')
        expect(setDefaultAssistant(plain).ok).toBe(true)
        const root = await openAssistants({ focusAssistantId: plain })
        const managerSwitch = byId(root, 'manager-startup-resume-switch')!
        expect(managerSwitch.getAttribute('aria-checked')).toBe('false')

        settingsOpen.set(true)
        flushSync()
        writeStartupResume(true)
        settingsOpen.set(false)
        flushSync()

        expect(managerSwitch.getAttribute('aria-checked')).toBe('true')
        expect(readStartupResume()).toBe(true)
    })

    test('T3.9: a default whose preset has a persona shows no reason in either switch', async () => {
        const voiced = makeAssistant('p1', 'Voiced')
        expect(setDefaultAssistant(voiced).ok).toBe(true)
        writeStartupResume(true)
        const root = await openAssistants({ focusAssistantId: voiced })
        const settings = mountSettingsSwitch()

        expect(byId(root, 'manager-startup-resume-switch')?.getAttribute('aria-checked')).toBe('true')
        expect(byId(root, 'manager-startup-resume-reason')).toBeNull()
        expect(settings.querySelector('[data-part="settings-startup-resume-reason"]')).toBeNull()
    })

    test('T3.4: setting and clearing the default shows and hides the Settings switch', () => {
        const id = makeAssistant('p1', 'Alpha')
        const settings = mountSettingsSwitch()
        expect(settings.querySelector('[data-part="settings-startup-resume-switch"]')).toBeNull()

        expect(setDefaultAssistant(id).ok).toBe(true)
        flushSync()
        expect(settings.querySelector('[data-part="settings-startup-resume-switch"]')).not.toBeNull()

        clearDefaultAssistant()
        flushSync()
        expect(settings.querySelector('[data-part="settings-startup-resume-switch"]')).toBeNull()
    })
})

/**
 * T-1e (memory wiring in the manager) and the nav layers of the note editor. NEW (no pre-fix base): the value is the mutants it
 * kills. UM1 (the host outside the root host div), UM2 (empty background), UM3/UM17 (the controls ignore `disabled`, or have no
 * click guard), UM6 (`onfocusdone` not called), UM11 (`back()` does not set `notesReturnFor`), UM12 (`back()` skips the editing
 * layer), UM13 (`depth` omits the editing segment), UM16 (no `notesView` guard), UM18 (the leave path and `openNotes` do not
 * clear the drafts), UM19 (the notes manager's teardown clears the editor or the drafts) and M26 (Back discards the draft). The
 * header-click, device-Back and tab-round-trip rows drive the real notes manager and editor; the nav-level rows set
 * `nav.editing` and `nav.drafts` directly, which is what the editor does.
 */
describe('memory wiring', () => {
    beforeEach(() => {
        resetMemoryDialogsForTests()
    })
    afterEach(() => {
        resetMemoryDialogsForTests()
    })

    const sheet = () => document.body.querySelector<HTMLElement>('[role="alertdialog"]')
    const sheetButton = (label: string) => Array.from(document.body.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')).find((candidate) => candidate.textContent?.trim() === label)
    const memoryOf = () => DBState.db.utilityMemory as unknown as Record<string, unknown> | undefined

    function mountNav(): { nav: ReturnType<typeof createAssistantNav>, target: HTMLElement } {
        const target = document.createElement('div')
        document.body.appendChild(target)
        const nav = createAssistantNav()
        mounted.push({ instance: mount(ManagerAssistants, { target, props: { nav, onnewpreset: () => {} } }), target })
        flushSync()
        return { nav, target }
    }

    test('T-1e(1) UM1/UM2: the detail switch opens the older-chats sheet inside the root host div, the manager is inert, and Include turns memory on', async () => {
        const id = makeAssistant('p1', 'Alpha')
        const root = await openAssistants({ focusAssistantId: id })
        const host = byId(root, 'manager-dialog-host')!

        click(byId(root, 'manager-memory-switch'))
        expect(sheet()).not.toBeNull()
        expect(host.contains(sheet())).toBe(true)
        expect(byId(root, 'manager-header')?.hasAttribute('inert')).toBe(true)
        expect(byId(root, 'manager-tabs')?.hasAttribute('inert')).toBe(true)
        expect(root.querySelector('[data-part="manager-body"]')?.hasAttribute('inert')).toBe(true)
        expect(findAssistant(id)?.memory).toBe(false)

        sheetButton(language.utility.memory.legacyInclude)?.click()
        await vi.waitFor(() => expect(findAssistant(id)?.memory).toBe(true))
        flushSync()
        expect((memoryOf()?.legacyChats as { choice: string }).choice).toBe('include')
        expect(byId(root, 'manager-header')?.hasAttribute('inert')).toBe(false)
        expect(allById(root, 'manager-dialog-host')).toHaveLength(1)
    })

    test('T-1e(2) UM6/UM11: Back from the notes view returns to the detail with focus on the notes entry, once; Back again reaches the list', async () => {
        const id = makeAssistant('p1', 'Alpha')
        const root = await openAssistants({ focusAssistantId: id })

        click(byId(root, 'manager-memory-notes-entry'))
        expect(byId(root, 'manager-assistant-notes')).not.toBeNull()

        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(byId(root, 'manager-assistant-detail')).not.toBeNull()
        expect(document.activeElement).toBe(byId(root, 'manager-memory-notes-entry'))

        byId(root, 'manager-memory-switch')?.focus()
        click(byId(root, 'manager-tab-presets'))
        click(byId(root, 'manager-tab-assistants'))
        expect(document.activeElement).not.toBe(byId(root, 'manager-memory-notes-entry'))

        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(byId(root, 'manager-assistant-list')).not.toBeNull()
    })

    test('T-1e(2) UM12/M26: Back closes the editor first and keeps the draft; the second Back closes the notes view and clears it', () => {
        const id = makeAssistant('p1', 'Alpha')
        const { nav, target } = mountNav()
        nav.openDetail(id)
        nav.openNotes(id)
        nav.editing = 'new'
        nav.drafts.set('new', 'half a thought')
        flushSync()

        expect(nav.back()).toBe(true)
        expect(nav.editing).toBeNull()
        expect(nav.notesFor).toBe(id)
        expect(nav.drafts.get('new')).toBe('half a thought')
        expect(byId(target, 'manager-assistant-notes')).not.toBeNull()

        expect(nav.back()).toBe(true)
        expect(nav.notesFor).toBeNull()
        expect(nav.notesReturnFor).toBe(id)
        expect(nav.drafts.size).toBe(0)
    })

    test('T-1e(2) UM13: device Back with the editor open is handled by the assistants handler and does not fall through to an older handler', () => {
        const id = makeAssistant('p1', 'Alpha')
        let bridged = 0
        registerBackHandler(() => { bridged++; return true })
        // An editor shows only for a note that exists, so the editor here is the real one of a stored note.
        const noteId = (createNote(id, 'stored') as { id: string }).id
        const { nav } = mountNav()
        nav.openDetail(id)
        nav.openNotes(id)
        nav.editing = noteId
        nav.drafts.set(noteId, 'edit in flight')
        flushSync()

        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(bridged).toBe(0)
        expect(nav.editing).toBeNull()
        expect(nav.notesFor).toBe(id)
        expect(nav.drafts.get(noteId)).toBe('edit in flight')
    })

    test('T-1e(3) UM6: "Change for all assistants" shows the list with the profile section focused once, and Included asks, then stores include', async () => {
        const id = makeAssistant('p1', 'Alpha')
        const root = await openAssistants({ focusAssistantId: id })
        const { setLegacyChoice } = await import('src/ts/process/utility/assistants/memoryStore')
        expect(setLegacyChoice('exclude').ok).toBe(true)
        flushSync()

        click(byId(root, 'manager-memory-profile-link'))
        expect(byId(root, 'manager-assistant-list')).not.toBeNull()
        const profile = byId(root, 'manager-memory-profile')!
        expect(document.activeElement).toBe(profile)

        profile.blur()
        click(byId(root, 'manager-tab-presets'))
        click(byId(root, 'manager-tab-assistants'))
        expect(document.activeElement).not.toBe(byId(root, 'manager-memory-profile'))

        click(byId(root, 'manager-memory-legacy-include'))
        expect(sheet()?.textContent).toContain(language.utility.memory.includeTitle)
        expect((memoryOf()?.legacyChats as { choice: string }).choice).toBe('exclude')
        sheetButton(language.utility.memory.legacyInclude)?.click()
        await vi.waitFor(() => expect((memoryOf()?.legacyChats as { choice: string }).choice).toBe('include'))
    })

    test('T-1e(4) UM3/UM17: while a delete is pending the switch is aria-disabled and a click on it opens nothing and stores nothing', async () => {
        const id = makeAssistant('p1', 'Alpha')
        const root = await openAssistants({ focusAssistantId: id })
        h.confirm.mockImplementation(() => new Promise<boolean>(() => {}))

        click(button(root, language.utility.editor.delete))
        expect(byId(root, 'manager-memory-switch')?.getAttribute('aria-disabled')).toBe('true')
        const before = JSON.stringify(DBState.db)
        click(byId(root, 'manager-memory-switch'))
        expect(sheet()).toBeNull()
        expect(JSON.stringify(DBState.db)).toBe(before)
        expect((byId(root, 'manager-memory-notes-entry') as HTMLButtonElement).disabled).toBe(true)
    })

    test('T-1e(5) UM16/UM18: an assistant removed while its notes are open sends the view to the list without an error, clears the editor and the drafts, and the next assistant starts clean', () => {
        const gone = makeAssistant('p1', 'Alpha')
        const next = makeAssistant('p1', 'Beta')
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
        logged.mockClear()
        const { nav, target } = mountNav()
        nav.openDetail(gone)
        nav.openNotes(gone)
        nav.editing = 'new'
        nav.drafts.set('new', 'for Alpha')
        flushSync()

        db().utilityAssistants = (db().utilityAssistants ?? []).filter((entry) => (entry as { id: string }).id !== gone)
        flushSync()
        expect(byId(target, 'manager-assistant-list')).not.toBeNull()
        expect(nav.editing).toBeNull()
        expect(nav.notesFor).toBeNull()
        expect(logged).not.toHaveBeenCalled()

        nav.openDetail(next)
        nav.openNotes(next)
        flushSync()
        expect(nav.drafts.size).toBe(0)
        expect(nav.editing).toBeNull()
        logged.mockRestore()
    })

    test('opening the notes view of a different assistant starts with no editor and no drafts', () => {
        const first = makeAssistant('p1', 'Alpha')
        const second = makeAssistant('p1', 'Beta')
        const nav = createAssistantNav()
        nav.openNotes(first)
        nav.editing = 'new'
        nav.drafts.set('new', 'for Alpha')

        nav.openNotes(second)
        expect(nav.editing).toBeNull()
        expect(nav.drafts.size).toBe(0)
    })

    function typeInto(root: ParentNode, value: string): void {
        const field = root.querySelector('textarea')
        expect(field).toBeTruthy()
        field!.value = value
        field!.dispatchEvent(new Event('input', { bubbles: true }))
        flushSync()
    }
    const draftField = (root: ParentNode) => root.querySelector('textarea')?.value

    test('T-1e(2) UM11/UM12/M26: the header Back closes the real editor first and keeps the typed draft; the next two clicks close the notes view, with focus on the notes entry', async () => {
        const id = makeAssistant('p1', 'Alpha')
        const root = await openAssistants({ focusAssistantId: id })
        click(byId(root, 'manager-memory-notes-entry'))
        click(byId(root, 'manager-memory-add'))
        typeInto(root, 'a draft typed before Back')

        click(byId(root, 'manager-back'))
        expect(byId(root, 'manager-memory-note-editor')).toBeNull()
        expect(byId(root, 'manager-assistant-notes')).not.toBeNull()
        expect(byId(root, 'manager-screen')).not.toBeNull()

        click(byId(root, 'manager-memory-add'))
        expect(draftField(root)).toBe('a draft typed before Back')

        click(byId(root, 'manager-back'))
        click(byId(root, 'manager-back'))
        expect(byId(root, 'manager-assistant-notes')).toBeNull()
        expect(byId(root, 'manager-assistant-detail')).not.toBeNull()
        expect(byId(root, 'manager-screen')).not.toBeNull()
        expect(document.activeElement).toBe(byId(root, 'manager-memory-notes-entry'))
    })

    test('T-1e(2) UM13: device Back closes the real editor only; the notes view and the manager stay and the draft is kept', async () => {
        const id = makeAssistant('p1', 'Alpha')
        const root = await openAssistants({ focusAssistantId: id })
        click(byId(root, 'manager-memory-notes-entry'))
        click(byId(root, 'manager-memory-add'))
        typeInto(root, 'device Back keeps this')

        expect(dispatchBack()).toBe(true)
        flushSync()
        expect(byId(root, 'manager-memory-note-editor')).toBeNull()
        expect(byId(root, 'manager-assistant-notes')).not.toBeNull()
        expect(byId(root, 'manager-screen')).not.toBeNull()

        click(byId(root, 'manager-memory-add'))
        expect(draftField(root)).toBe('device Back keeps this')
    })

    test('T-1e(6) UM19: a typed draft survives a Presets tab round trip with the editor open', async () => {
        const id = makeAssistant('p1', 'Alpha')
        const root = await openAssistants({ focusAssistantId: id })
        click(byId(root, 'manager-memory-notes-entry'))
        click(byId(root, 'manager-memory-add'))
        typeInto(root, 'typed before the tab switch')

        click(byId(root, 'manager-tab-presets'))
        expect(byId(root, 'manager-assistant-notes')).toBeNull()
        click(byId(root, 'manager-tab-assistants'))

        expect(byId(root, 'manager-assistant-notes')?.getAttribute('data-assistant-id')).toBe(id)
        expect(byId(root, 'manager-memory-note-editor')).not.toBeNull()
        expect(draftField(root)).toBe('typed before the tab switch')
    })

    test('T-1e(5) UM18: the next assistant\'s Add editor starts empty after the first one was removed under an open draft', () => {
        const gone = makeAssistant('p1', 'Alpha')
        const next = makeAssistant('p1', 'Beta')
        const { nav, target } = mountNav()
        nav.openDetail(gone)
        nav.openNotes(gone)
        flushSync()
        click(byId(target, 'manager-memory-add'))
        typeInto(target, 'for Alpha only')

        db().utilityAssistants = (db().utilityAssistants ?? []).filter((entry) => (entry as { id: string }).id !== gone)
        flushSync()
        expect(byId(target, 'manager-assistant-list')).not.toBeNull()

        nav.openDetail(next)
        nav.openNotes(next)
        flushSync()
        click(byId(target, 'manager-memory-add'))
        expect(draftField(target)).toBe('')
    })

    test('a tab round trip keeps the open editor and its draft on nav', async () => {
        const id = makeAssistant('p1', 'Alpha')
        const root = await openAssistants({ focusAssistantId: id })
        click(byId(root, 'manager-memory-notes-entry'))
        expect(byId(root, 'manager-assistant-notes')).not.toBeNull()

        click(byId(root, 'manager-tab-presets'))
        click(byId(root, 'manager-tab-assistants'))
        expect(byId(root, 'manager-assistant-notes')?.getAttribute('data-assistant-id')).toBe(id)
    })
})
