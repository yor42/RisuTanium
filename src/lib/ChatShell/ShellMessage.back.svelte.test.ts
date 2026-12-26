// @vitest-environment jsdom
/**
 * The new shell's message editor lies under the sidebar: a sidebar that covers the chat closes first, and the editor
 * closes on the press after it. The real row, editor controller and Back registry run.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { get } from 'svelte/store'
import type { Message } from '../../ts/storage/database.svelte'

const translation = vi.hoisted(() => ({ cached: 'cached translation' }))

vi.mock('../../ts/stores.svelte', async () => {
    const { writable: store } = await import('svelte/store')
    const DBState = $state({ db: {
        translator: '', translatorType: '', translateBeforeHTMLFormatting: true, askRemoval: false, instantRemove: false, language: '',
        characters: [{ chaId: 'c', type: 'character', chatPage: 0, chats: [{ id: 'room', message: [] as Message[] }] }],
    } })
    const selIdState = $state({ selId: 0 })
    return {
        DBState, selIdState, HideIconStore: store(false), alertStore: store({ type: 'none', msg: '' }),
        CurrentTriggerIdStore: store(null), ReloadChatPointer: store({}),
        selectedCharID: store(0), DynamicGUI: store(false), sideBarStore: store(false),
    }
})
vi.mock('../../ts/storage/database.svelte', () => ({ getCurrentCharacter: () => null, getDatabase: () => ({}), getCurrentChat: () => null }))
vi.mock('../../ts/alert', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../ts/alert')>()
    return {
        ...actual,
        alertConfirm: vi.fn(actual.alertConfirm),
        alertSelect: vi.fn(actual.alertSelect),
        alertError: vi.fn(),
        alertNormal: vi.fn(),
        alertRequestData: vi.fn(),
    }
})
vi.mock('../ChatScreens/chatSurface.svelte', () => {
    const chatSurface = $state({ hidden: false, rebuildEpoch: 0, closeEpoch: 0 })
    return { chatSurface, isChatSurfaceInstalled: () => false }
})
vi.mock('../../ts/translator/translator', () => ({
    getLLMCache: async () => translation.cached, setLLMCache: async () => {},
}))
vi.mock('../../ts/process/memory/measureFlag', () => ({ MEASURE: false }))
vi.mock('../../ts/process/chatPhaseRing', () => ({ noteEditConfirm: vi.fn() }))
vi.mock('../../ts/process/chatOrigin', () => ({
    beginWork: () => null, originStatus: () => 'live', writeAt: vi.fn(), originOf: () => null, isWriting: () => false,
}))
vi.mock('../../ts/process/memory/supaResume', () => ({ withSupaRepoint: (_chat: object, run: () => void) => run() }))
vi.mock('../../ts/process/chatTree', () => ({ siblingsAt: vi.fn(() => []) }))
vi.mock('../../ts/storage/characterSaveMarks', () => ({ markCharacterForSave: vi.fn() }))
vi.mock('../../ts/process/index.svelte', async () => {
    const { writable: store } = await import('svelte/store')
    return { doingChat: store(false) }
})
vi.mock('../../ts/process/composerActions.svelte', () => ({ stepSibling: vi.fn(), regenerateNewest: vi.fn(), isComposerBusy: () => false }))
vi.mock('../../ts/chatShell/stopDelete.svelte', () => ({ requestStopDelete: vi.fn(() => true), isStopDeletePending: () => false }))
vi.mock('../../ts/chatShell/haptics', () => ({ tickHaptic: vi.fn(), readHaptics: () => true }))
vi.mock('../../ts/globalApi.svelte', () => ({ aiLawApplies: () => false, getFileSrc: vi.fn(), changeChatTo: vi.fn(), foldChatToMessage: vi.fn() }))
vi.mock('../../ts/parser/parser.svelte', () => ({ ParseMarkdown: async (text: string) => text }))
vi.mock('../../ts/parser/chatML', () => ({}))
vi.mock('../../ts/process/moduleRefList', () => ({ hasModuleStubs: () => false }))
vi.mock('../../ts/process/moduleEnsure', () => ({ ensureCurrentModulesOrAlert: async () => true, ensureModulesOrAlert: async () => true }))
vi.mock('../../ts/process/ttsModes', () => ({ isTTSVoiceMode: () => false }))
vi.mock('../../ts/process/tts', () => ({ stopTTS: vi.fn(), sayTTS: vi.fn() }))
vi.mock('../../ts/process/ttsSpeechText', () => ({ speakerSpeechText: vi.fn() }))
vi.mock('../../ts/process/scripts', () => ({ risuChatParser: (text: string) => text }))
vi.mock('../../ts/process/displayParseOptions', () => ({ buildDisplayParseOptions: () => ({}) }))
vi.mock('../../ts/process/scriptings', () => ({ runLuaButtonTrigger: vi.fn(), runLuaInteractionTrigger: vi.fn() }))
vi.mock('../../ts/process/triggers', () => ({ runTrigger: vi.fn() }))
vi.mock('../../ts/util', () => ({ capitalize: (value: string) => value, getUserIcon: () => '', getUserName: () => 'User', sleep: async () => {} }))
vi.mock('../../ts/chatCopy', () => ({ copyPlainText: vi.fn(), stripThoughtsForCopy: (text: string) => text }))
vi.mock('../../ts/chatCard', () => ({ captureCardTheme: vi.fn(), noteNewerPlainCopy: vi.fn(), startCardCopy: vi.fn(), CARD_DEADLINE_MS: 3000, CARD_PENDING_MARGIN_MS: 2000 }))
vi.mock('../../ts/caughtErrors', () => ({ recordCaughtError: vi.fn() }))
vi.mock('../../ts/characters', () => ({ getCharImage: async () => null }))
vi.mock('../../ts/model/modellist', () => ({ getModelInfo: () => ({ shortName: 'model' }) }))
vi.mock('../ChatScreens/PartialEditController.svelte', () => ({ default: () => ({}) }))
vi.mock('../ChatScreens/ChatBody.svelte', () => ({ default: () => ({}) }))
vi.mock('./StreamingView.svelte', () => ({ default: () => ({}) }))

import { tick } from 'svelte'
import ShellMessage, { type ActionRequest } from './ShellMessage.svelte'
import ActionSheet from './ActionSheet.svelte'
import { DBState, DynamicGUI, sideBarStore } from '../../ts/stores.svelte'
import { dispatchLayers, registerBackHandler, resetBackHandlersForTests } from '../../ts/backHandlers'
import { hasMessageEditorDrafts, resetLocalDraftsForTest } from '../../ts/localDrafts'
import { language } from '../../lang'

/** Stands in for the sidebar's own handler: registered before the layers, as the mounted backdrop's is. */
function registerSidebar(): void {
    registerBackHandler(() => {
        if (!get(sideBarStore)) return false
        sideBarStore.set(false)
        return true
    }, () => get(sideBarStore))
}

function coverChat(): void {
    DynamicGUI.set(true)
    sideBarStore.set(true)
    flushSync()
}

let target: HTMLElement
let app: ReturnType<typeof ShellMessage> | undefined
let sheetApp: ReturnType<typeof ActionSheet> | undefined
let hostedRequest: ActionRequest | null = $state.raw(null)
let hostedOpen = $state(false)

beforeEach(() => {
    DynamicGUI.set(false)
    sideBarStore.set(false)
    const list = DBState.db.characters[0].chats[0].message
    list.splice(0, list.length, { role: 'user', data: 'Hi', chatId: 'u' }, { role: 'char', data: 'Reply', chatId: 'm' })
    registerSidebar()
    target = document.createElement('div')
    document.body.appendChild(target)
    app = mount(ShellMessage, { target, props: { idx: 0, chatId: 'u', name: 'Ari', message: list[0], onOpenActions: (request: ActionRequest) => { hostedRequest = request; hostedOpen = true } } })
    sheetApp = mount(ActionSheet, { target, props: {
        get open() { return hostedOpen },
        get opener() { return hostedRequest?.opener ?? null },
        get available() { return hostedOpen ? hostedRequest?.available() ?? [] : [] },
        get disabled() { return hostedOpen ? hostedRequest?.disabled() ?? [] : [] },
        get generating() { return hostedOpen && hostedRequest?.generating() === true },
        onaction: (id) => hostedRequest?.run(id),
        onclose: () => { hostedOpen = false },
    } })
    flushSync()
})

afterEach(async () => {
    hostedOpen = false
    await unmount(app!)
    await unmount(sheetApp!)
    target.remove()
    resetBackHandlersForTests()
    resetLocalDraftsForTest()
})

async function openEditor(): Promise<void> {
    target.querySelector<HTMLButtonElement>(`[aria-label="${language.chatShellMoreActions}"]`)!.click()
    flushSync()
    await tick()
    target.querySelector<HTMLButtonElement>('[role="menuitem"][data-action="edit"]')!.click()
    // The sheet's own registration goes with it.
    hostedOpen = false
    await vi.waitFor(() => {
        flushSync()
        expect(hasMessageEditorDrafts()).toBe(true)
    })
}

function back(): void {
    dispatchLayers()
    flushSync()
}

describe('ShellMessage editor under the sidebar', () => {
    test('closes on a press while nothing covers it', async () => {
        await openEditor()
        back()
        expect(hasMessageEditorDrafts()).toBe(false)
    })

    test('closes a sidebar that covers the chat first', async () => {
        await openEditor()
        coverChat()
        back()
        expect(get(sideBarStore)).toBe(false)
        expect(hasMessageEditorDrafts()).toBe(true)
        back()
        expect(hasMessageEditorDrafts()).toBe(false)
    })
})
