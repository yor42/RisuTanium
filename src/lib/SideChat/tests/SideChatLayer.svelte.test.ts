// @vitest-environment jsdom

/**
 * The side-chat layer (#2647 stage A): header, markers, picker, plain-text turns, the suggestion cards, the composer, the
 * held Utility questions, the ways out and the reading chip with the send-target clear. R = regression reproducer (the new
 * component has no base: each row is proven by a scratch mutant that removes its rule), C = compatibility guard.
 *
 * REAL: the layer, the chip, the cards, the conversation engine and writer, the assistant store, the entries and the layer
 * state. MOCKED: the model request, the desktop-transport probe, the confirm and notice dialogs, the character picker and
 * `DBState` (a `$state` object, as the page holds it).
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    confirm: vi.fn(async (_message: string) => true),
    notice: vi.fn(),
    opened: [] as Array<[string, number]>,
}))

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const state = $state({ db: {} as unknown as Database })
    const selection = $state({ selId: -1 })
    return {
        DBState: state,
        selIdState: selection,
        alertStore: writable({ type: 'none', msg: '' }),
        selectedCharID: writable(-1),
        settingsOpen: writable(false),
        SettingsMenuIndex: writable(-1),
        MobileGUI: writable(false),
        clearCharEmotionCache: () => {},
        peerWaitingStatus: writable<boolean | 'question'>(false),
    }
})
vi.mock(import('src/ts/globalApi.svelte'), async (importOriginal) => ({
    ...(await importOriginal()),
    downloadFile: vi.fn(),
    getSaveMarkCount: () => 0,
    requestSaveNow: () => {},
    getFileSrc: async (key: string) => `data:image/png;base64,${key.slice(7, 11)}`,
}) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock('../../Utility/assistantImageStill', () => ({ drawStillFrame: async () => true }))
vi.mock('src/ts/characterPick', () => ({
    changeCharOrAlert: async (source: string, index: number) => { h.opened.push([source, index]); return true },
}))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/alert', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/alert')>()), alertConfirm: h.confirm, alertNormal: h.notice }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return { LLMFormat: types.LLMFormat, getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }), isResolvedModelId: () => true }
})

import { language } from 'src/lang'
import { toolCallStartOf, type ToolLoopState } from 'src/ts/process/request/toolLoop'
import { TOOL_ROUND_KEY } from 'src/ts/process/request/finishReason'
import { assistantStatusLabel } from 'src/ts/manager/assistantImageText'
import { dispatchBack, resetBackHandlersForTests } from 'src/ts/backHandlers'
import { CHAT_PARTS, SIDE_CHAT_PARTS } from 'src/ts/themePack/areaParts'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { alertStore, DBState, peerWaitingStatus, selIdState } from 'src/ts/stores.svelte'
import { BUILTIN_IRIS_ID } from 'src/ts/process/utility/assistants/builtinIris'
import type { Conversation, SideChatKey, Turn } from 'src/ts/process/utility/conversations/conversationModel'
import { getSavedConversation, newConversationRecord, readableConversations, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { findSideChatIn } from 'src/ts/process/utility/conversations/sideChat'
import { clearAppDataReading } from 'src/ts/process/utility/appDataReading.svelte'
import { heldUtilityPrompts } from 'src/ts/process/utility/utilityPromptHost'
import { PARKING_PROMPTS, parkedCount, resetParkedQuestions } from 'src/ts/process/utility/utilityParkedQuestions.svelte'
import { resetLocalDraftsForTest, hasLocalDrafts } from 'src/ts/localDrafts'
import {
    deleteSavedConversation, getUtilitySideChat, newUtilityConversation, openSideChat, openUtilityConversation, sendUtility,
    setUtilityPrompts, startFreshSideChat, stopUtility, utilityConversation, utilitySelection,
} from 'src/ts/process/utility/utilityConversation.svelte'
import { assembled, conversation as codecConversation, dbWith, turn as codecTurn } from 'src/ts/storage/tests/store2/conversationFixtures'
import { roundTrip } from 'src/ts/storage/tests/store2/codecFixtures'
import { irisCardsMember, type IrisCardDraft } from 'src/ts/process/utility/conversations/irisCards'
import { createIrisCardSink } from 'src/ts/iris/irisCardSink'
import { evictIrisCards } from 'src/ts/iris/irisCardLive'
import { parseProposalArgs, snapshotProposal } from 'src/ts/iris/irisProposal'
import type { character } from 'src/ts/storage/database.svelte'
import { enterQuickChatConversation } from '../../Utility/hybridEntry'
import { openChatSideChat, openSideChatEntry } from '../sideChatEntry'
import { hideSideChatLayer, showSideChatLayer, sideChatLayer } from '../sideChatLayerState.svelte'
import SideChatLayer from '../SideChatLayer.svelte'
import ToastHostView from '../../Nexus/pattern/ToastHost.svelte'
import { holdModalLayer, modalLayerOpen } from '../../Nexus/pattern/modalLayers.svelte'
import { createToastHost, type ToastClock } from 'src/ts/toast/toastHost.svelte'

type Db = Record<string, unknown> & { characters: Array<Record<string, unknown>>, utilityAssistants: Array<Record<string, unknown>>, utilityConversations?: Conversation[] }
const db = () => DBState.db as unknown as Db
const KIB = 1024
const IMAGE = `assets/${'7'.repeat(64)}.gif`
const PRESET = { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Voice.' }

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function show(): HTMLElement {
    showSideChatLayer()
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(SideChatLayer, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    return target
}

async function settle(): Promise<void> {
    for (let spin = 0; spin < 20; spin++) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        flushSync()
    }
}

const byTestId = (root: ParentNode, id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const buttonWithText = (root: ParentNode, text: string) => Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === text)
const input = (root: ParentNode) => byTestId(root, 'side-chat-input') as HTMLTextAreaElement
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()

function type(root: ParentNode, value: string): void {
    const field = input(root)
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}

function press(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    window.dispatchEvent(event)
    flushSync()
    return event
}

function fresh(chaId: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        type: 'character', chaId, name: `Name ${chaId}`, desc: 'd0', firstMessage: 'f0', systemPrompt: 's0', creatorNotes: '', backgroundHTML: '', alternateGreetings: [], chats: [], chatPage: 0,
        customscript: [], globalLore: [], triggerscript: [], ...extra,
    }
}

const X: SideChatKey = { k: 'character', id: 'A' }

function pair(id: string, key: SideChatKey, assistantId: string, content = 'a', extra: Record<string, unknown> = {}): Conversation {
    const turns: Turn[] = [{ id: `${id}-1`, role: 'user', content: 'q', at: 1 }, { id: `${id}-2`, role: 'assistant', content: content, at: 2, state: 'done' }]
    const record = newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: id, at: 1, assistantId, sideChatOf: key })
    return { id, record: { ...record, ...extra }, turns }
}

async function openSaved(list: Conversation[], id: string): Promise<void> {
    db().utilityConversations = list
    expect(await openUtilityConversation(id, async () => true)).toBe('opened')
}

/**
 * Requests stay open until released, so a send is held with its run live. A release before the request is sent still counts:
 * a run has its id some awaits before it sends its request.
 */
function holdRequest(): () => void {
    let release: () => void = () => {}
    const released = new Promise<void>((resolve) => { release = resolve })
    h.request.mockImplementation(() => released.then(() => ({ type: 'success', result: 'late' })))
    return release
}

beforeEach(async () => {
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'reply' })
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    h.notice.mockReset()
    h.opened.length = 0
    resetPageStorageModeForTests()
    resetConversationWriter()
    resetBackHandlersForTests()
    resetParkedQuestions()
    resetLocalDraftsForTest()
    alertStore.set({ type: 'none', msg: '' } as never)
    DBState.db = {
        hideAllImages: false,
        taskPresets: [PRESET],
        utilityWorkspaces: [],
        utilityConversations: [],
        utilityAssistants: [
            { v: 1, id: BUILTIN_IRIS_ID, presetId: 'p1', name: 'Iris', readsAppData: true, icon: IMAGE },
            { v: 1, id: 'a1', presetId: 'p1', name: 'Scribe', readsAppData: true },
            { v: 1, id: 'a2', presetId: 'p1', name: 'Pip' },
        ],
        sideChatAssistantId: 'a1',
        characters: [fresh('A', { name: 'Alice' }), { type: 'group', chaId: 'G', name: 'Duo' }],
        customAPIFormat: 0,
        useInstructPrompt: false,
        visibleModes: ['rp', 'hybrid', 'utility'],
        hideUnusedModes: false,
    } as never
    selIdState.selId = 0
    setPageStorageMode({ kind: 'store2' })
    utilityConversation.mode = 'utility'
    await newUtilityConversation(async () => true)
    utilitySelection.presetId = 'p1'
    hideSideChatLayer()
    evictIrisCards('c1')
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    stopUtility()
    utilityConversation.runId = null
    utilityConversation.preparing = false
    utilityConversation.mode = 'utility'
    setUtilityPrompts(null)
    hideSideChatLayer()
    clearAppDataReading()
    resetParkedQuestions()
    resetBackHandlersForTests()
    resetPageStorageModeForTests()
    evictIrisCards('c1')
    document.body.replaceChildren()
})

describe('T7: the markup of the layer', () => {
    test('C: the parts are exactly SIDE_CHAT_PARTS (cards excluded), none belongs to the chat list, and the root is a modal dialog above the chain', async () => {
        db().utilityHistoryLimits = { conversationBytes: 64 * KIB }
        const full = pair('full', X, BUILTIN_IRIS_ID, 'x'.repeat(70 * KIB))
        await openSaved([full], 'full')
        const root = show()
        type(root, 'more')
        buttonWithText(root, language.utility.send)!.click()
        await settle()

        expect(byTestId(root, 'side-chat-full')).not.toBeNull()
        const parts = new Set(Array.from(root.querySelectorAll('[data-part]'))
            .map((node) => node.getAttribute('data-part')!)
            .filter((name) => !name.startsWith('utility-') && !name.startsWith('iris-')))
        // The chat view; the novel view's parts are covered by the novel test file.
        expect(parts).toEqual(new Set(Array.from(SIDE_CHAT_PARTS).filter((name) => !name.startsWith('side-chat-novel'))))
        for (const name of parts) {
            expect(CHAT_PARTS.has(name)).toBe(false)
        }
        const dialog = root.querySelector<HTMLElement>('[data-part="side-chat"]')!
        expect(dialog.getAttribute('role')).toBe('dialog')
        expect(dialog.getAttribute('aria-modal')).toBe('true')
        expect(dialog.style.zIndex).toBe('var(--pattern-z-layer)')
    })
})

describe('T8: the header', () => {
    test('the built-in mark shows only for the built-in assistant, with the assistant name', async () => {
        await openSideChat(X, BUILTIN_IRIS_ID, async () => true)
        const root = show()
        expect(text(byTestId(root, 'side-chat-assistant'))).toBe('Iris')
        expect(text(byTestId(root, 'side-chat-builtin'))).toBe(language.utility.manager.assistantBuiltinMark)

        await openSideChat(X, 'a1', async () => true)
        flushSync()
        expect(text(byTestId(root, 'side-chat-assistant'))).toBe('Scribe')
        expect(byTestId(root, 'side-chat-builtin')).toBeNull()
    })

    test('the subject: the character, a removed character, a removed group, a group and the general chat', async () => {
        await openSideChat(X, 'a1', async () => true)
        const root = show()
        expect(text(byTestId(root, 'side-chat-subject'))).toBe('Alice')
        expect(byTestId(root, 'side-chat-removed')).toBeNull()

        await openSideChat({ k: 'character', id: 'gone' }, 'a1', async () => true)
        flushSync()
        expect(text(byTestId(root, 'side-chat-removed'))).toBe(language.utility.sideChatRemovedCharacter)

        await openSideChat({ k: 'group', id: 'lost' }, 'a1', async () => true)
        flushSync()
        expect(text(byTestId(root, 'side-chat-removed'))).toBe(language.utility.sideChatRemovedGroup)

        await openSideChat({ k: 'group', id: 'G' }, 'a1', async () => true)
        flushSync()
        expect(text(byTestId(root, 'side-chat-subject'))).toBe('Duo')
        expect(byTestId(root, 'side-chat-removed')).toBeNull()

        await openSideChat({ k: 'general' }, 'a1', async () => true)
        flushSync()
        expect(text(byTestId(root, 'side-chat-subject'))).toBe(language.utility.sideChatGeneralTitle)
    })

    test('an earlier record of the pair is marked; the one the pair opens is not', async () => {
        db().utilityConversations = [pair('first', X, 'a1'), pair('second', X, 'a1')]
        expect(await openUtilityConversation('first', async () => true)).toBe('opened')
        const root = show()
        expect(text(byTestId(root, 'side-chat-earlier'))).toBe(language.utility.sideChatEarlier)

        expect(await openUtilityConversation('second', async () => true)).toBe('opened')
        flushSync()
        expect(byTestId(root, 'side-chat-earlier')).toBeNull()
    })
})

describe('T9: every way out of a side chat hides the layer', () => {
    test.each([
        ['New', async () => { await newUtilityConversation(async () => true) }],
        ['a Quick Chat entry', async () => { await enterQuickChatConversation() }],
        ['the delete of the open record', async () => { await deleteSavedConversation('rec', async () => true) }],
    ])('%s', async (_name, leave) => {
        await openSaved([pair('rec', X, 'a1')], 'rec')
        show()
        expect(sideChatLayer.shown).toBe(true)

        await leave()
        flushSync()

        expect(getUtilitySideChat()).toEqual({ kind: 'none' })
        expect(sideChatLayer.shown).toBe(false)
    })
})

describe('T10: the layer holds the Utility questions', () => {
    test('held while mounted, released with it', async () => {
        expect(heldUtilityPrompts()).toBeNull()
        await openSideChat(X, 'a1', async () => true)
        const root = show()
        void root
        expect(heldUtilityPrompts()).not.toBeNull()

        await unmount(mounted[0].instance as never)
        mounted.shift()
        expect(heldUtilityPrompts()).toBeNull()
    })

    test('a question parked before the layer mounted is asked once the layer holds', async () => {
        await openSideChat(X, 'a1', async () => true)
        const answer = PARKING_PROMPTS.confirmCap({ phase: 'pre-send', used: 600_000, limit: 500_000 })
        expect(parkedCount()).toBe(1)
        expect(h.confirm).not.toHaveBeenCalled()

        show()

        await vi.waitFor(() => expect(h.confirm).toHaveBeenCalledTimes(1))
        expect(await answer).toBe(true)
        expect(parkedCount()).toBe(0)
    })
})

describe('T11: close, Back and Escape only hide', () => {
    test.each([
        ['the close button', (root: HTMLElement) => { byTestId(root, 'side-chat-close')!.click(); flushSync() }],
        ['Back', () => { expect(dispatchBack()).toBe(true) }],
        ['Escape', () => { expect(press('Escape').defaultPrevented).toBe(true) }],
    ])('%s hides the layer and a held send keeps running in the same conversation', async (_name, leave) => {
        await openSideChat(X, 'a1', async () => true)
        const root = show()
        const release = holdRequest()
        type(root, 'hold me')
        buttonWithText(root, language.utility.send)!.click()
        await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())
        await vi.waitFor(() => expect(h.request).toHaveBeenCalledTimes(1))
        const run = utilityConversation.runId
        const id = utilityConversation.conversationId

        leave(root)

        expect(sideChatLayer.shown).toBe(false)
        expect(utilityConversation.runId).toBe(run)
        expect(utilityConversation.conversationId).toBe(id)
        release()
        await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
        expect(utilityConversation.turns.at(-1)?.content).toBe('late')
    })

    test('Escape under a covering alert does not hide the layer, and IME composition keeps it', async () => {
        await openSideChat(X, 'a1', async () => true)
        show()
        alertStore.set({ type: 'ask', msg: 'sure?' } as never)

        expect(press('Escape').defaultPrevented).toBe(false)
        expect(sideChatLayer.shown).toBe(true)

        alertStore.set({ type: 'none', msg: '' } as never)
        expect(press('Escape', { isComposing: true }).defaultPrevented).toBe(false)
        expect(sideChatLayer.shown).toBe(true)
    })
})

describe('T12: the assistant picker', () => {
    const select = (root: ParentNode) => root.querySelector<HTMLSelectElement>('select')!

    async function pick(root: ParentNode, value: string): Promise<void> {
        const field = select(root)
        field.value = value
        field.dispatchEvent(new Event('change', { bubbles: true }))
        await settle()
    }

    test('another assistant opens its own draft and writes the pointer; the first assistant\'s saved side chat returns', async () => {
        await openSaved([pair('recA', X, 'a1')], 'recA')
        const root = show()

        await pick(root, 'a2')

        expect(utilityConversation.assistantId).toBe('a2')
        expect(utilityConversation.conversationId).not.toBe('recA')
        expect(getUtilitySideChat()).toEqual({ kind: 'key', key: X })
        expect(db().sideChatAssistantId).toBe('a2')

        await pick(root, 'a1')

        expect(utilityConversation.conversationId).toBe('recA')
        expect(db().sideChatAssistantId).toBe('a1')
    })

    test('a declined ask changes nothing: the pointer, the open chat and the select stay', async () => {
        db().utilityHistoryLimits = { totalBytes: 1024 * KIB }
        const big = (id: string): Conversation => ({
            id,
            record: newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: id, at: 1, assistantId: null }),
            turns: [{ id: `${id}-t`, role: 'user', content: 'x'.repeat(600 * KIB), at: 1 }],
        })
        db().utilityConversations = [big('big0'), big('big1')]
        await startFreshSideChat(X, 'a1', async () => true)
        setUtilityPrompts({ confirmDeleteOldest: async () => false, confirmCap: async () => false })
        expect(await sendUtility('p1', 'unsaved')).toMatchObject({ status: 'sent', saved: false })
        setUtilityPrompts(null)
        db().utilityHistoryLimits = {}
        const id = utilityConversation.conversationId
        const root = show()
        h.confirm.mockResolvedValue(false)

        await pick(root, 'a2')

        expect(utilityConversation.conversationId).toBe(id)
        expect(utilityConversation.assistantId).toBe('a1')
        expect(db().sideChatAssistantId).toBe('a1')
        expect(select(root).value).toBe('a1')
    })
})

describe('T13: a full side chat offers a fresh start', () => {
    test('the offer keeps the key and the assistant, and the full record stays as it was', async () => {
        db().utilityHistoryLimits = { conversationBytes: 64 * KIB }
        // Bound to an assistant other than the pointer's, so a fresh start through the pointer would be told apart.
        await openSaved([pair('full', X, 'a2', 'x'.repeat(70 * KIB))], 'full')
        const before = JSON.stringify(getSavedConversation('full'))
        const root = show()
        expect(byTestId(root, 'side-chat-full')).toBeNull()
        type(root, 'more')
        buttonWithText(root, language.utility.send)!.click()
        await settle()
        expect(text(byTestId(root, 'side-chat-full'))).toContain(language.utility.sideChatFull)

        buttonWithText(root, language.utility.sideChatStartFresh)!.click()
        await settle()

        expect(utilityConversation.conversationId).not.toBe('full')
        expect(getUtilitySideChat()).toEqual({ kind: 'key', key: X })
        expect(utilityConversation.assistantId).toBe('a2')
        expect(JSON.stringify(getSavedConversation('full'))).toBe(before)
        expect(byTestId(root, 'side-chat-full')).toBeNull()
    })

    test('a refusal that is not "full" shows its message and no offer', async () => {
        db().utilityHistoryLimits = { turnBytes: 1 }
        await openSideChat(X, 'a1', async () => true)
        const root = show()
        type(root, 'x'.repeat(600 * KIB))
        buttonWithText(root, language.utility.send)!.click()
        await settle()

        expect(byTestId(root, 'side-chat-full')).toBeNull()
        expect(byTestId(root, 'side-chat-notice')).not.toBeNull()
        expect(input(root).value).toBe('x'.repeat(600 * KIB))
    })

    test('C: a normal send shows no offer', async () => {
        await openSideChat(X, 'a1', async () => true)
        const root = show()
        type(root, 'hello')
        buttonWithText(root, language.utility.send)!.click()
        await settle()

        expect(byTestId(root, 'side-chat-full')).toBeNull()
        expect(utilityConversation.turns.map((turn) => turn.content)).toEqual(['hello', 'reply'])
    })
})

describe('E8-T6: the header fresh start', () => {
    /** The control as the user taps it; the test id sits on the button itself. */
    const freshStart = (root: ParentNode) => byTestId(root, 'side-chat-fresh-start') as HTMLButtonElement | null

    test('E8-T6 a side chat that is not full offers a fresh start of at least 44 px; it opens an empty chat for the same key and assistant and leaves the earlier record listed and unchanged', async () => {
        await openSaved([pair('s1', X, 'a1', 'hi')], 's1')
        const before = JSON.stringify(getSavedConversation('s1'))
        const root = show()

        expect(freshStart(root)).not.toBeNull()
        expect(freshStart(root)!.disabled).toBe(false)
        expect(freshStart(root)!.className).toContain('min-h-11')
        expect(text(freshStart(root))).toBe(language.utility.sideChatStartFresh)
        expect(freshStart(root)!.hasAttribute('data-part')).toBe(false)

        freshStart(root)!.click()
        await settle()

        expect(utilityConversation.conversationId).not.toBe('s1')
        expect(getUtilitySideChat()).toEqual({ kind: 'key', key: X })
        expect(utilityConversation.assistantId).toBe('a1')
        expect(utilityConversation.turns).toHaveLength(0)
        expect(JSON.stringify(getSavedConversation('s1'))).toBe(before)
        expect(readableConversations().map((conversation) => conversation.id)).toContain('s1')

        type(root, 'next')
        buttonWithText(root, language.utility.send)!.click()
        await settle()

        expect(readableConversations().map((conversation) => conversation.id)).toContain('s1')
        expect(findSideChatIn(readableConversations(), X, 'a1')?.id).toBe(utilityConversation.conversationId)
        expect(utilityConversation.conversationId).not.toBe('s1')
    })

    test('E8-T6b a full side chat shows only the full-row offer; before it is full the header control shows', async () => {
        db().utilityHistoryLimits = { conversationBytes: 64 * KIB }
        await openSaved([pair('full', X, 'a2', 'x'.repeat(70 * KIB))], 'full')
        const root = show()
        expect(freshStart(root)).not.toBeNull()

        type(root, 'more')
        buttonWithText(root, language.utility.send)!.click()
        await settle()

        expect(byTestId(root, 'side-chat-full')).not.toBeNull()
        expect(freshStart(root)).toBeNull()
        expect(Array.from(root.querySelectorAll('button')).filter((button) => button.textContent?.trim() === language.utility.sideChatStartFresh)).toHaveLength(1)
    })

    test('E8-T6c while a reply runs the control is enabled and asks the discard question once; while a send is preparing it is disabled', async () => {
        await openSideChat(X, 'a1', async () => true)
        const root = show()
        const release = holdRequest()
        type(root, 'hold me')
        buttonWithText(root, language.utility.send)!.click()
        await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())
        flushSync()
        const heldId = utilityConversation.conversationId

        expect(freshStart(root)!.disabled).toBe(false)
        h.confirm.mockClear()
        freshStart(root)!.click()
        await settle()

        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(utilityConversation.conversationId).not.toBe(heldId)
        expect(getUtilitySideChat()).toEqual({ kind: 'key', key: X })
        expect(utilityConversation.assistantId).toBe('a1')
        expect(utilityConversation.turns).toHaveLength(0)
        expect(utilityConversation.runId).toBeNull()
        release()
        await settle()

        utilityConversation.preparing = true
        flushSync()
        expect(freshStart(root)!.disabled).toBe(true)
        utilityConversation.preparing = false
        flushSync()
        expect(freshStart(root)!.disabled).toBe(false)
    })

    test('E8-T6d an assistant that can no longer start Hybrid disables the control', async () => {
        await openSaved([pair('s1', X, 'a1', 'hi')], 's1')
        const root = show()
        expect(freshStart(root)!.disabled).toBe(false)

        db().taskPresets = []
        flushSync()

        expect(freshStart(root)!.disabled).toBe(true)
    })

    test('E8-T6e a full offer made for one subject does not follow the layer to another: the header control starts a fresh chat for the subject now shown and leaves the first conversation untouched', async () => {
        const Y: SideChatKey = { k: 'group', id: 'G' }
        db().utilityHistoryLimits = { conversationBytes: 64 * KIB }
        await openSaved([pair('full', X, 'a2', 'x'.repeat(70 * KIB))], 'full')
        const root = show()
        type(root, 'more')
        buttonWithText(root, language.utility.send)!.click()
        await settle()
        expect(byTestId(root, 'side-chat-full')).not.toBeNull()
        const before = JSON.stringify(getSavedConversation('full'))

        expect(await openSideChat(Y, 'a1', async () => true)).toBe('opened')
        await settle()
        expect(byTestId(root, 'side-chat-full')).toBeNull()
        expect(freshStart(root)).not.toBeNull()
        const shownId = utilityConversation.conversationId

        freshStart(root)!.click()
        await settle()

        expect(getUtilitySideChat()).toEqual({ kind: 'key', key: Y })
        expect(utilityConversation.conversationId).not.toBe(shownId)
        expect(utilityConversation.conversationId).not.toBe('full')
        expect(utilityConversation.turns).toHaveLength(0)
        expect(JSON.stringify(getSavedConversation('full'))).toBe(before)
    })
})

describe('T14 and T22: the cards and the plain-text turns', () => {
    function field(args: Record<string, unknown>): IrisCardDraft {
        const owner = db().characters[0] as unknown as character
        const parsed = parseProposalArgs(args, { chaId: owner.chaId, name: owner.name })
        if ('error' in parsed) throw new Error(parsed.error)
        const snapshot = snapshotProposal(owner, parsed.parsed)
        if ('error' in snapshot) throw new Error(snapshot.error)
        const sink = createIrisCardSink({ limit: 9, storedPending: 0, turnBytesLimit: 262144, signal: new AbortController().signal, allowed: () => true })
        expect(sink.sink(snapshot.proposal, { tool: 'iris-propose-character-edit', args })).toBe(true)
        return sink.items()[0]
    }

    async function seedCards(...drafts: IrisCardDraft[]): Promise<void> {
        const turns = [codecTurn('u1', 'user', 'suggest'), codecTurn('a1', 'assistant', 'proposed', { irisCards: irisCardsMember(drafts) })]
        const read = assembled(roundTrip(dbWith([codecConversation('c1', turns, { mode: 'hybrid', sideChatOf: X, assistantId: 'a1' })])).first)
        db().utilityConversations = read as unknown as Conversation[]
        expect(await openUtilityConversation('c1', async () => true)).toBe('opened')
    }

    test('X selected: the card has no Open chip', async () => {
        await seedCards(field({ description: 'new desc' }))
        const root = show()
        await settle()

        expect(root.querySelector('[data-part="iris-proposal"]')).not.toBeNull()
        expect(root.querySelector('[data-part="utility-iris-card-open"]')).toBeNull()
        expect(root.querySelector('[data-part="iris-proposal-apply"]')).not.toBeNull()
    })

    test('nothing selected: the Open chip changes the open character once, on a tap, and the layer stays', async () => {
        selIdState.selId = -1
        await seedCards(field({ description: 'new desc' }))
        const root = show()
        await settle()
        const chip = root.querySelector<HTMLButtonElement>('[data-part="utility-iris-card-open"]')!
        expect(chip).not.toBeNull()
        expect(h.opened).toEqual([])

        chip.click()
        await settle()

        expect(h.opened).toEqual([['utility.irisCard', 0]])
        expect(sideChatLayer.shown).toBe(true)
    })

    test('T22: a reply with markup is literal text and creates no element', async () => {
        const hostile = '<img src=x onerror="window.__pwn=1"><script>x()</script>'
        await openSaved([pair('rec', X, 'a1', hostile)], 'rec')
        const root = show()
        await settle()

        expect(root.querySelector('img')).toBeNull()
        expect(root.querySelector('script')).toBeNull()
        expect(text(root)).toContain(hostile)
        expect((window as unknown as { __pwn?: number }).__pwn).toBeUndefined()
    })
})

describe('T25 and T37: the reading chip and the send-target clear', () => {
    const chipText = (root: ParentNode) => text(byTestId(root, 'side-chat-reading'))
    const clearButton = (root: ParentNode) => byTestId(root, 'side-chat-reading-clear') as HTMLButtonElement | null
    const againButton = (root: ParentNode) => byTestId(root, 'side-chat-reading-again') as HTMLButtonElement | null

    test('"Reading X" with a clear button; a tap sets the flag and shows "Not reading X" with "Read X again"; a tap lifts it', async () => {
        await openSideChat(X, 'a1', async () => true)
        const root = show()

        expect(chipText(root)).toContain('Reading Alice')
        expect(clearButton(root)!.getAttribute('aria-label')).toBe('Clear Alice')

        clearButton(root)!.click()
        flushSync()
        expect(utilityConversation.sideChatTargetCleared).toBe(true)
        expect(chipText(root)).toContain('Not reading Alice')
        expect(text(againButton(root))).toBe('Read Alice again')

        againButton(root)!.click()
        flushSync()
        expect(utilityConversation.sideChatTargetCleared).toBe(false)
        expect(chipText(root)).toContain('Reading Alice')
    })

    test('while a send is held both buttons are disabled and a click leaves the flag', async () => {
        await openSideChat(X, 'a1', async () => true)
        const root = show()
        const release = holdRequest()
        type(root, 'hold me')
        buttonWithText(root, language.utility.send)!.click()
        await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())
        flushSync()

        expect(clearButton(root)!.disabled).toBe(true)
        clearButton(root)!.click()
        flushSync()
        expect(utilityConversation.sideChatTargetCleared).toBe(false)

        release()
        await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
        flushSync()
        clearButton(root)!.click()
        flushSync()
        expect(utilityConversation.sideChatTargetCleared).toBe(true)
        const release2 = holdRequest()
        type(root, 'hold again')
        buttonWithText(root, language.utility.send)!.click()
        await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())
        flushSync()
        expect(againButton(root)!.disabled).toBe(true)
        againButton(root)!.click()
        flushSync()
        expect(utilityConversation.sideChatTargetCleared).toBe(true)
        release2()
        await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
    })

    test('while a send is only preparing both buttons are disabled', async () => {
        await openSideChat(X, 'a1', async () => true)
        const root = show()
        expect(clearButton(root)!.disabled).toBe(false)

        utilityConversation.preparing = true
        flushSync()

        expect(clearButton(root)!.disabled).toBe(true)
        utilityConversation.preparing = false
        flushSync()
        clearButton(root)!.click()
        flushSync()
        expect(againButton(root)!.disabled).toBe(false)
        utilityConversation.preparing = true
        flushSync()
        expect(againButton(root)!.disabled).toBe(true)
    })

    test('no chip when the assistant does not read app data, for a general or group chat, or for a trashed character', async () => {
        await openSideChat(X, 'a2', async () => true)
        const root = show()
        expect(byTestId(root, 'side-chat-reading')).toBeNull()

        await openSideChat({ k: 'general' }, 'a1', async () => true)
        flushSync()
        expect(byTestId(root, 'side-chat-reading')).toBeNull()

        await openSideChat({ k: 'group', id: 'G' }, 'a1', async () => true)
        flushSync()
        expect(byTestId(root, 'side-chat-reading')).toBeNull()

        await openSideChat(X, 'a1', async () => true)
        flushSync()
        expect(byTestId(root, 'side-chat-reading')).not.toBeNull()
        db().characters[0].trashTime = 5
        flushSync()
        expect(byTestId(root, 'side-chat-reading')).toBeNull()
    })

    test('the clear belongs to one conversation: picking another assistant and coming back reads the character again', async () => {
        await openSaved([pair('recA', X, 'a1')], 'recA')
        const root = show()
        clearButton(root)!.click()
        flushSync()
        expect(chipText(root)).toContain('Not reading Alice')

        const field = root.querySelector<HTMLSelectElement>('select')!
        field.value = 'a2'
        field.dispatchEvent(new Event('change', { bubbles: true }))
        await settle()
        field.value = 'a1'
        field.dispatchEvent(new Event('change', { bubbles: true }))
        await settle()

        expect(utilityConversation.conversationId).toBe('recA')
        expect(chipText(root)).toContain('Reading Alice')
    })

    test('T37: the clear survives hiding the layer and opening the chat again', async () => {
        selIdState.selId = 0
        expect(await openChatSideChat()).toBe('opened')
        const root = show()
        clearButton(root)!.click()
        flushSync()
        hideSideChatLayer()

        expect(await openChatSideChat()).toBe('opened')
        flushSync()

        expect(sideChatLayer.shown).toBe(true)
        expect(chipText(root)).toContain('Not reading Alice')
    })

    test('T37: the entry over its own open side chat does not reset a mounted layer', async () => {
        await openSideChatEntry(X)
        const root = show()
        type(root, 'half typed')
        expect(hasLocalDrafts()).toBe(true)
        hideSideChatLayer()

        await openSideChatEntry(X)
        flushSync()

        expect(input(root).value).toBe('half typed')
    })
})

describe('the toast stack over the layer (#2789)', () => {
    function fakeClock(): ToastClock & { advance(ms: number): void } {
        let time = 0
        let nextKey = 1
        const timers = new Map<number, { at: number, run: () => void }>()
        return {
            now: () => time,
            after(ms, run) {
                const key = nextKey++
                timers.set(key, { at: time + ms, run })
                return () => { timers.delete(key) }
            },
            advance(ms) {
                time += ms
                for (const [key, timer] of [...timers]) {
                    if (timer.at <= time) {
                        timers.delete(key)
                        timer.run()
                    }
                }
            },
        }
    }

    function mountToasts(host: ReturnType<typeof createToastHost>): HTMLElement {
        const target = document.createElement('div')
        document.body.appendChild(target)
        mounted.push({ instance: mount(ToastHostView, { target, props: { host } }), target })
        flushSync()
        return target.querySelector<HTMLElement>('[data-part="toast-host"]')!
    }

    const undo = { id: 'u', run: () => ({ ok: true as const, text: 'Restored' }), failedText: 'FAILED' }

    test('R: with the layer open the toast stack is not paused or inert, its Undo is pressable and its timer runs', async () => {
        const clock = fakeClock()
        const host = createToastHost({ clock })
        const root = mountToasts(host)
        show()
        expect(modalLayerOpen()).toBe(true)
        host.postUndo({ text: 'Removed', actionLabel: 'Undo', action: undo })
        flushSync()

        expect(root.hasAttribute('data-paused')).toBe(false)
        expect(root.hasAttribute('inert')).toBe(false)
        expect(root.closest('[inert]')).toBeNull()
        const button = root.querySelector<HTMLButtonElement>('[data-part="toast-action"]')!
        expect(button.hasAttribute('aria-disabled')).toBe(false)
        // The toast expires on its normal window while the layer is open.
        clock.advance(60_000)
        flushSync()
        expect(host.visible).toHaveLength(0)
    })

    test('C: a dialog-like layer held over the open side chat pauses the stack again, and releasing it resumes', () => {
        const clock = fakeClock()
        const host = createToastHost({ clock })
        const root = mountToasts(host)
        show()
        host.postUndo({ text: 'Removed', actionLabel: 'Undo', action: undo })
        flushSync()
        const release = holdModalLayer()
        flushSync()
        expect(root.hasAttribute('data-paused')).toBe(true)
        clock.advance(60_000)
        expect(host.visible).toHaveLength(1)
        release()
        flushSync()
        expect(root.hasAttribute('data-paused')).toBe(false)
    })
})

/** A streamed reply the test writes itself; `loop` is the request's tool loop. A marked chunk says a tool round is running. */
function writtenReply() {
    let controller!: ReadableStreamDefaultController<Record<string, string>>
    let loop: ToolLoopState | undefined
    const stream = new ReadableStream<Record<string, string>>({ start(c) { controller = c } })
    h.request.mockImplementation(async (arg: { toolLoop?: ToolLoopState }) => {
        loop = arg.toolLoop
        return { type: 'streaming', result: stream }
    })
    return {
        push: (content: string, marked = false) => controller.enqueue(marked ? { '0': content, [TOOL_ROUND_KEY]: '1' } : { '0': content }),
        close: () => controller.close(),
        loop: () => loop,
    }
}

describe('the tool line', () => {
    test('T34 (RR) the side chat: the line stands below the text while a tool is used and while the model is waited for', async () => {
        const reply = writtenReply()
        await openSideChat(X, 'a1', async () => true)
        const root = show()
        type(root, 'go')
        buttonWithText(root, language.utility.send)!.click()
        const card = () => Array.from(root.querySelectorAll('[data-testid="side-chat-turn-text"]')).at(-1)!.parentElement!.textContent ?? ''
        reply.push('Answer.')
        await vi.waitFor(() => expect(utilityConversation.turns.at(-1)?.content).toBe('Answer.'))
        flushSync()
        expect(card()).not.toContain(assistantStatusLabel('working'))
        expect(card()).not.toContain(language.utility.waiting)

        const endCall = toolCallStartOf(reply.loop())
        flushSync()
        expect(card()).toContain(assistantStatusLabel('working'))
        expect(card().indexOf(assistantStatusLabel('working'))).toBeGreaterThan(card().indexOf('Answer.'))

        endCall()
        reply.push('Answer.', true)
        await vi.waitFor(() => { flushSync(); expect(card()).toContain(language.utility.waiting) })
        expect(card()).not.toContain(assistantStatusLabel('working'))

        reply.push('Answer. More.')
        await vi.waitFor(() => { flushSync(); expect(card()).toContain('More.') })
        expect(card()).not.toContain(language.utility.waiting)
        expect(card()).not.toContain(assistantStatusLabel('working'))

        reply.close()
        await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
    })
})

describe('the tool line scrolls into view', () => {
    test('T43 (RR) a call that starts without new text keeps the list at its end', async () => {
        const reply = writtenReply()
        await openSideChat(X, 'a1', async () => true)
        const root = show()
        type(root, 'go')
        buttonWithText(root, language.utility.send)!.click()
        reply.push('Answer.')
        await vi.waitFor(() => expect(utilityConversation.turns.at(-1)?.content).toBe('Answer.'))
        flushSync()
        const list = root.querySelector<HTMLElement>('[data-testid="side-chat-turns"]')!
        Object.defineProperty(list, 'scrollHeight', { configurable: true, get: () => 500 })
        Object.defineProperty(list, 'scrollTop', { configurable: true, writable: true, value: 0 })

        const endCall = toolCallStartOf(reply.loop())
        flushSync()
        expect(list.scrollTop).toBe(500)

        endCall()
        reply.close()
        await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
    })
})

describe('the waiting line of the save loop in the layer (MC-16840)', () => {
    test('SP2 it stands in the flow between the header and the text, in both views, and covers nothing', async () => {
        await openSideChat(X, 'a1', async () => true)
        const root = show()
        expect(byTestId(root, 'peer-waiting-strip')).toBeNull()
        for (const view of ['chat', 'novel'] as const) {
            sideChatLayer.theme = view
            peerWaitingStatus.set('question')
            flushSync()
            const strip = byTestId(root, 'peer-waiting-strip')!
            expect(text(strip)).toBe(language.store2Boot.peerWaitingQuestion)
            expect(strip.parentElement).toBe(byTestId(root, 'side-chat-layer'))
            expect(strip.previousElementSibling).toBe(byTestId(root, 'side-chat-header'))
            expect(strip.className).not.toMatch(/(^|\s)(fixed|absolute|sticky|z-\S+|-m\S+)(\s|$)/)
            peerWaitingStatus.set(true)
            flushSync()
            expect(text(byTestId(root, 'peer-waiting-strip'))).toBe(language.store2Boot.peerWaitingSend)
            peerWaitingStatus.set(false)
            flushSync()
            expect(byTestId(root, 'peer-waiting-strip')).toBeNull()
        }
        sideChatLayer.theme = 'chat'
    })
})
