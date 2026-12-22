// @vitest-environment jsdom

/**
 * B-T4 and the chat half of B-T6 (G): the line that says an assistant's folder access is paused in this chat. Every case has
 * pre-fix base "none"; the evidence is the named mutant kill. Killed here: MB5 (the line without live grants: `!== 'no'`, or a
 * Once row counted) and MB16 (the off-desktop `'no'` removed).
 *
 * REAL: the screen, the conversation engine, the assistant store, the snapshot module, `grantsPausedFor`, `resolveRunFolder`
 * and the en.ts copy. MOCKED: the model request, the desktop transport probe, the list call (rows in the exact `parseList`
 * shape), `grantsAvailable`, `folderConsent` and `folderGate.folderRootCheck`, the model picker and `DBState` (a `$state` object).
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    available: true,
    grants: [] as unknown[],
    listFails: false,
    consent: null as null | string,
    rootCheck: 'ok' as string,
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
vi.mock('src/ts/alert', () => ({ alertConfirm: async () => true }))
vi.mock('src/ts/process/mcp/folder/folderGrants', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/mcp/folder/folderGrants')>()),
    grantsAvailable: () => h.available,
    listFolderGrants: async () => h.listFails ? { ok: false, code: 'io' } : { ok: true, grants: h.grants, store: 'loaded' },
}))
vi.mock('src/ts/process/mcp/folder/folderConsent', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/mcp/folder/folderConsent')>()),
    folderAvailable: () => true,
    getFolderConsent: async () => h.consent,
}))
vi.mock('src/ts/process/mcp/folder/folderGate', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/mcp/folder/folderGate')>()),
    folderRootCheck: async () => h.rootCheck,
}))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return { LLMFormat: types.LLMFormat, getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }), isResolvedModelId: () => true }
})
vi.mock('../../UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))

import { language } from 'src/lang'
import { refreshFolderGrants, resetFolderGrantsCacheForTests } from 'src/ts/manager/assistantFolders.svelte'
import { closeManager, takeManagerRequest } from 'src/ts/manager/managerOpen'
import { createAssistant } from 'src/ts/process/utility/assistants/assistantStore'
import { resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { newUtilityConversation, setUtilityAssistant, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import UtilityScreen from '../UtilityScreen.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

const NORMAL = { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Speak like a pirate.' }
const PLUGIN = { id: 'p2', name: 'Plugin', instructions: 'Plug.', model: 'pluginmodel:::custom', persona: 'Plug voice.' }

let ann = ''
let pia = ''

function seed(): void {
    DBState.db = {
        hideAllImages: false,
        taskPresets: [NORMAL, PLUGIN],
        utilityWorkspaces: [],
        customAPIFormat: 0,
        useInstructPrompt: false,
        visibleModes: ['rp', 'hybrid', 'utility'],
        hideUnusedModes: false,
    } as never
    const first = createAssistant({ presetId: 'p1', name: 'Ann' })
    const second = createAssistant({ presetId: 'p2', name: 'Pia' })
    if (!first.ok || !second.ok) {
        throw new Error('assistants were not created')
    }
    ann = first.id
    pia = second.id
}

function grantOf(assistantId: string, duration: 'once' | 'session' | 'remembered' = 'session') {
    return {
        id: `g-${assistantId}-${duration}`,
        subject: { kind: 'assistant', id: assistantId },
        label: 'docs',
        canon: 'C:\\docs',
        rights: ['discover', 'read'],
        duration,
        state: 'ok',
        at: 1,
        name: null,
        auto: null,
        always: { changes: false, delete: null },
    }
}

async function settle(): Promise<void> {
    for (let round = 0; round < 3; round++) {
        flushSync()
        await tick()
        await new Promise((resolve) => setTimeout(resolve, 0))
    }
    flushSync()
}

async function open(): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(UtilityScreen as never, { target, props: {} })
    mounted.push({ instance, target })
    await settle()
    return target
}

/** Binds a chat to `assistantId` (its preset selected), as the picker does for an unsaved chat. */
function bind(assistantId: string, presetId: string): void {
    expect(setUtilityAssistant(assistantId)).toBe(true)
    utilitySelection.presetId = presetId
}

const lineOf = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-testid="utility-grants-paused"]')

beforeEach(async () => {
    h.request.mockReset()
    h.available = true
    h.grants = []
    h.listFails = false
    h.consent = null
    h.rootCheck = 'ok'
    resetFolderGrantsCacheForTests()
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
    utilityConversation.workspaceId = null
    utilityConversation.runId = null
    utilityConversation.preparing = false
    utilityConversation.mode = 'utility'
    closeManager()
    takeManagerRequest()
    resetPageStorageModeForTests()
})

describe('B-T4: the paused line', () => {
    test('chat_line_workspace_and_plugin_reasons: a consented workspace folder whose root is missing, then a plugin model; a tap opens the manager on the section', async () => {
        h.grants = [grantOf(ann), grantOf(pia)]
        h.consent = 'C:\\workspace'
        h.rootCheck = 'folder-missing'
        bind(ann, 'p1')
        utilityConversation.workspaceId = 'w1'
        const root = await open()

        // The workspace folder resolves through lazily imported modules, so the line appears after them.
        await vi.waitFor(() => expect(lineOf(root)?.textContent).toBe(language.utility.grantsPaused.workspace))
        lineOf(root)!.click()
        flushSync()
        expect(takeManagerRequest()).toEqual({ tab: 'assistants', focusAssistantId: ann, focusFolders: true })
        closeManager()

        utilityConversation.workspaceId = null
        bind(pia, 'p2')
        await settle()
        expect(lineOf(root)!.textContent).toBe(language.utility.grantsPaused.pluginModel)
    })

    test('no_line_without_live_grants: a Once row only, another assistant\'s rows, a failed list and a chat with nothing paused show none', async () => {
        // A plugin model pauses at once (no lazy import), so each absence below is caused by the grants alone.
        bind(pia, 'p2')

        h.grants = [grantOf(pia, 'once')]
        const once = await open()
        expect(lineOf(once)).toBeNull()

        resetFolderGrantsCacheForTests()
        h.grants = [grantOf(ann)]
        await refreshFolderGrants()
        await settle()
        expect(lineOf(once)).toBeNull()

        resetFolderGrantsCacheForTests()
        h.grants = [grantOf(pia)]
        h.listFails = true
        const failed = await open()
        expect(lineOf(failed)).toBeNull()

        h.listFails = false
        bind(ann, 'p1')
        h.grants = [grantOf(ann)]
        resetFolderGrantsCacheForTests()
        const unpaused = await open()
        expect(lineOf(unpaused)).toBeNull()
    })

    // An unreadable record resolves to no view, hence no preset, so the plugin-model reason cannot resolve. The workspace reason needs no preset and is not covered here.
    test('no_line_for_unreadable_bound_assistant: once the bound assistant cannot be read the line is gone, though its grants remain', async () => {
        h.grants = [grantOf(pia)]
        bind(pia, 'p2')
        const root = await open()
        expect(lineOf(root)).not.toBeNull()

        DBState.db.utilityAssistants = [{ garbage: true }] as never
        await settle()

        expect(lineOf(root)).toBeNull()
    })
})

describe('B-T6 (chat): off the desktop app the line is absent', () => {
    test('chat_line_absent_off_desktop: a ready snapshot with the assistant\'s grant is applied first, then grants become unavailable', async () => {
        h.grants = [grantOf(pia)]
        bind(pia, 'p2')
        const root = await open()
        expect(lineOf(root)).not.toBeNull()

        h.available = false
        await refreshFolderGrants()
        await settle()

        expect(lineOf(root)).toBeNull()
    })
})
