// @vitest-environment jsdom

/**
 * The built-in Iris in the assistant editor: its badge, its persona help, Reset (only with an own persona) and the Delete
 * refusal. REAL: the manager screens, the assistant store and the seed. MOCKED: `stores.svelte` (a `$state` `DBState`), the
 * desktop transport and the alert module.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    confirm: vi.fn(async (_text: string) => true),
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
vi.mock('src/ts/alert', () => ({ alertConfirm: (text: string) => h.confirm(text), alertError: vi.fn(), alertNormal: vi.fn() }))
vi.mock('../UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))

import { language } from 'src/lang'
import { resetBackHandlersForTests } from 'src/ts/backHandlers'
import { closeManager, openManager } from 'src/ts/manager/managerOpen'
import { resetAssistantDeleteSteps } from 'src/ts/process/utility/assistants/assistantLifecycle'
import { findAssistant } from 'src/ts/process/utility/assistants/assistantModel'
import { createAssistant, seedBuiltinIris, setAssistantPersona } from 'src/ts/process/utility/assistants/assistantStore'
import { BUILTIN_IRIS_ID, BUILTIN_IRIS_PRESET_ID } from 'src/ts/process/utility/assistants/builtinIris'
import { resetConversationWriter, setConversationHooks } from 'src/ts/process/utility/conversations/conversationStore'
import { newUtilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState, settingsOpen } from 'src/ts/stores.svelte'
import { studioOpen } from 'src/ts/studio/studioOpen'
import { utilityOpen } from '../Utility/utilityGate'
import ManagerCover from './ManagerCover.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
}

const byId = (root: ParentNode, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const tick = async () => {
    for (let round = 0; round < 6; round++) {
        await Promise.resolve()
        flushSync()
    }
}
const buttonByText = (root: ParentNode, label: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.trim() === label)

async function openEditor(id: string): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(ManagerCover, { target, props: {} }), target })
    flushSync()
    expect(openManager({ tab: 'assistants', focusAssistantId: id })).toBe(true)
    await vi.waitFor(() => expect(byId(target, 'manager-assistant-detail')).not.toBeNull(), { timeout: 5000 })
    flushSync()
    return target
}

function seeded(): void {
    expect(seedBuiltinIris({ readsAppData: false })).toEqual({ ok: true, id: BUILTIN_IRIS_ID })
}

beforeAll(async () => {
    await import('./ManagerScreen.svelte')
    // The assistant editor's Voice section imports this on mount and nothing awaits it; still loading at teardown, it fails the run.
    await import('src/ts/process/utility/speech/voiceUiEntry')
}, 120_000)

beforeEach(async () => {
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
    DBState.db = {
        customAPIFormat: 0,
        useInstructPrompt: false,
        taskPresets: [
            { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' },
            { id: BUILTIN_IRIS_PRESET_ID, name: 'Iris', instructions: '', model: 'gpt4o' },
        ],
    } as never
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
    utilityOpen.set(false)
    localStorage.clear()
    vi.unstubAllGlobals()
})

describe('E2-T20: the built-in marks', () => {
    test('the badge and the built-in persona help show only on the built-in; Reset is absent without an own persona', async () => {
        seeded()
        const root = await openEditor(BUILTIN_IRIS_ID)
        expect(byId(root, 'manager-assistant-builtin-mark')?.textContent).toBe(language.utility.manager.assistantBuiltinMark)
        expect(byId(root, 'manager-assistant-persona-help')?.textContent).toBe(language.utility.manager.assistantPersonaHelpBuiltin)
        expect(byId(root, 'manager-assistant-persona-reset')).toBeNull()
    })

    test('an ordinary assistant has no badge, the ordinary help and no Reset', async () => {
        const made = createAssistant({ presetId: 'p1', name: 'Alpha' }) as { id: string }
        setAssistantPersona(made.id, 'own text')
        const root = await openEditor(made.id)
        expect(byId(root, 'manager-assistant-builtin-mark')).toBeNull()
        expect(byId(root, 'manager-assistant-persona-help')?.textContent).toBe(language.utility.manager.assistantPersonaHelp)
        expect(byId(root, 'manager-assistant-persona-reset')).toBeNull()
    })

    test('Reset shows with an own persona and, after the confirm, removes it', async () => {
        seeded()
        setAssistantPersona(BUILTIN_IRIS_ID, 'my own voice')
        const root = await openEditor(BUILTIN_IRIS_ID)
        const reset = buttonByText(root, language.utility.manager.assistantPersonaReset)
        expect(reset).toBeTruthy()
        reset!.click()
        await tick()
        expect(h.confirm).toHaveBeenCalledWith(language.utility.manager.assistantPersonaResetConfirm)
        expect(findAssistant(BUILTIN_IRIS_ID)?.persona).toBe('')
        expect(byId(root, 'manager-assistant-persona-reset')).toBeNull()
    })

    test('a declined Reset keeps the persona', async () => {
        seeded()
        setAssistantPersona(BUILTIN_IRIS_ID, 'my own voice')
        h.confirm.mockResolvedValue(false)
        const root = await openEditor(BUILTIN_IRIS_ID)
        buttonByText(root, language.utility.manager.assistantPersonaReset)!.click()
        await tick()
        expect(findAssistant(BUILTIN_IRIS_ID)?.persona).toBe('my own voice')
    })
})

describe('E2-T4b: Delete on the built-in', () => {
    test('shows the built-in notice, asks nothing and keeps the record', async () => {
        seeded()
        const root = await openEditor(BUILTIN_IRIS_ID)
        buttonByText(root, language.utility.editor.delete)!.click()
        await tick()
        await vi.waitFor(() => expect(byId(root, 'manager-assistant-notice')?.textContent).toBe(language.utility.manager.deleteBuiltin))
        expect(h.confirm).not.toHaveBeenCalled()
        expect(findAssistant(BUILTIN_IRIS_ID)).toBeDefined()
    })
})
