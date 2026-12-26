// @vitest-environment jsdom

/**
 * The "Read app data" row of the assistant detail and its line in the duplicate dialog (#2374 E3). T-UI1: the switch shows the
 * stored flag, a tap writes it through the real store and the help text is shown. T-DUP1 (dialog half): the dialog lists the
 * switch among what the copy does not get. REAL: the manager cover and screen, the assistant store, the conversation engine and
 * its writer. MOCKED: `stores.svelte` (a `$state` `DBState`), the desktop-transport probe, the model request, the confirm dialog
 * and the model picker.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { resetReadGrantsForTests } from 'src/ts/process/mcp/appdata/appDataReadGrants'

const h = vi.hoisted(() => ({
    confirm: vi.fn(async (_message: string) => true),
    request: vi.fn(),
    store: null as ByteStore | null,
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))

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
vi.mock('../../UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))

import { language } from 'src/lang'
import { resetBackHandlersForTests } from 'src/ts/backHandlers'
import { closeManager, openManager } from 'src/ts/manager/managerOpen'
import { findAssistant } from 'src/ts/process/utility/assistants/assistantModel'
import { resetAssistantDeleteSteps } from 'src/ts/process/utility/assistants/assistantLifecycle'
import { createAssistant } from 'src/ts/process/utility/assistants/assistantStore'
import { resetConversationWriter, setConversationHooks } from 'src/ts/process/utility/conversations/conversationStore'
import { newUtilityConversation, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { utilityOpen } from '../../Utility/utilityGate'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState, settingsOpen } from 'src/ts/stores.svelte'
import { studioOpen } from 'src/ts/studio/studioOpen'
import ManagerCover from '../ManagerCover.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
}

type Db = { utilityAssistants?: Array<Record<string, unknown>> }
const db = () => DBState.db as unknown as Db

function makeAssistant(name: string): string {
    const made = createAssistant({ presetId: 'p1', name })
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
const button = (root: ParentNode, label: string) => Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((candidate) => candidate.textContent?.trim() === label)
const click = (element: HTMLElement | null | undefined) => {
    expect(element).toBeTruthy()
    element!.click()
    flushSync()
}

async function openDetail(id: string): Promise<HTMLElement> {
    const root = mountCover()
    expect(openManager({ tab: 'assistants', focusAssistantId: id })).toBe(true)
    await vi.waitFor(() => expect(byId(root, 'manager-assistant-detail')).not.toBeNull(), { timeout: 5000 })
    flushSync()
    return root
}

beforeAll(async () => {
    await import('../ManagerScreen.svelte')
    // The assistant editor's Voice section imports this on mount and nothing awaits it; still loading at teardown, it fails the run.
    await import('src/ts/process/utility/speech/voiceUiEntry')
}, 120_000)

beforeEach(async () => {
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
    DBState.db = {
        customAPIFormat: 0,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Voice.' }],
    } as never
    localStorage.clear()
    h.store = createMemoryByteStore()
    resetReadGrantsForTests()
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

describe('T-UI1 the Read app data row', () => {
    test('it starts off, shows the help, and a tap writes the flag and a second tap clears it', async () => {
        const id = makeAssistant('Alpha')
        const root = await openDetail(id)
        const row = byId(root, 'manager-reads-app-data-switch')!
        expect(row).not.toBeNull()
        expect(row.textContent).toContain(language.utility.manager.assistantReadsAppData)
        expect(row.getAttribute('aria-checked')).toBe('false')
        expect(byId(root, 'manager-reads-app-data-help')?.textContent).toBe(language.utility.manager.assistantReadsAppDataHelp)

        click(row)
        expect(db().utilityAssistants![0].readsAppData).toBe(true)
        expect(findAssistant(id)?.readsAppData).toBe(true)
        expect(byId(root, 'manager-reads-app-data-switch')?.getAttribute('aria-checked')).toBe('true')

        click(byId(root, 'manager-reads-app-data-switch'))
        expect(findAssistant(id)?.readsAppData).toBe(false)
        expect(byId(root, 'manager-reads-app-data-switch')?.getAttribute('aria-checked')).toBe('false')
    })
})

describe('U1 the list of always allowed characters', () => {
    test('(NR) it stands under the switch only while reading is on', async () => {
        const id = makeAssistant('Alpha')
        const root = await openDetail(id)
        expect(byId(root, 'manager-read-grants')).toBeNull()

        click(byId(root, 'manager-reads-app-data-switch'))
        const list = byId(root, 'manager-read-grants')!
        expect(list).not.toBeNull()
        expect(byId(root, 'manager-assistant-reads-app-data')?.contains(list)).toBe(true)
        await vi.waitFor(() => expect(byId(list, 'manager-read-grants-empty')?.textContent).toBe(language.utility.manager.readGrants.empty))

        click(byId(root, 'manager-reads-app-data-switch'))
        expect(byId(root, 'manager-read-grants')).toBeNull()
    })
})

describe('T-DUP1 the duplicate dialog', () => {
    test('it lists the Read app data switch among what the copy does not get', async () => {
        const id = makeAssistant('Alpha')
        const root = await openDetail(id)
        click(button(root, language.utility.manager.duplicate))
        const dialog = byId(root, 'manager-duplicate-dialog')!
        expect(byId(dialog, 'manager-duplicate-skips')?.textContent).toContain(language.utility.manager.duplicateSkipsReadsAppData)
        expect(byId(dialog, 'manager-duplicate-keeps')?.textContent).not.toContain(language.utility.manager.duplicateSkipsReadsAppData)
    })
})
