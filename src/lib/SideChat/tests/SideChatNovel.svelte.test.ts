// @vitest-environment jsdom

/**
 * The side chat's novel view (#2647 stage B): the toggle, the status image, the paged text box, the card strip and the
 * rule that the view asks no model for anything while the emotion method is off, and the emotion image with a method on
 * (#2385). R = regression reproducer (the new component has no base: each row is
 * proven by a scratch mutant that removes its rule), C = compatibility guard.
 *
 * REAL: the layer, the novel view, the cards, the conversation engine and writer, the assistant store, the entries and the
 * layer state. MOCKED: the model request, the desktop-transport probe, the confirm and notice dialogs, the emotion
 * decision (a spy that must stay untouched) and `DBState` (a `$state` object, as the page holds it).
 */
import { readFileSync } from 'node:fs'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    emotion: vi.fn(),
    classifier: vi.fn(),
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
        peerWaitingStatus: writable(false),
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
vi.mock('src/ts/characterPick', () => ({ changeCharOrAlert: async () => true }))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/alert', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/alert')>()), alertConfirm: async () => true, alertNormal: vi.fn() }))
vi.mock('src/ts/process/emotionDecision', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/process/emotionDecision')>()), runEmotionDecision: h.emotion }))
vi.mock('src/ts/process/emotionClassifier', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/process/emotionClassifier')>()), parseEmotionAnswer: h.classifier }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return { LLMFormat: types.LLMFormat, getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }), isResolvedModelId: () => true }
})

import { language } from 'src/lang'
import { toolCallStartOf, type ToolLoopState } from 'src/ts/process/request/toolLoop'
import { TOOL_ROUND_KEY } from 'src/ts/process/request/finishReason'
import { assistantStatusLabel } from 'src/ts/manager/assistantImageText'
import { resetBackHandlersForTests } from 'src/ts/backHandlers'
import { SIDE_CHAT_PARTS } from 'src/ts/themePack/areaParts'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { alertStore, DBState, selIdState } from 'src/ts/stores.svelte'
import type { Conversation, SideChatKey, Turn } from 'src/ts/process/utility/conversations/conversationModel'
import { newConversationRecord, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { clearAppDataReading } from 'src/ts/process/utility/appDataReading.svelte'
import { resetParkedQuestions } from 'src/ts/process/utility/utilityParkedQuestions.svelte'
import { resetLocalDraftsForTest } from 'src/ts/localDrafts'
import {
    newUtilityConversation, openSideChat, openUtilityConversation, setUtilityPrompts, stopUtility, utilityConversation, utilitySelection,
} from 'src/ts/process/utility/utilityConversation.svelte'
import { assembled, conversation as codecConversation, dbWith, turn as codecTurn } from 'src/ts/storage/tests/store2/conversationFixtures'
import { roundTrip } from 'src/ts/storage/tests/store2/codecFixtures'
import { irisCardsMember, type IrisCardDraft } from 'src/ts/process/utility/conversations/irisCards'
import { createIrisCardSink } from 'src/ts/iris/irisCardSink'
import { evictIrisCards } from 'src/ts/iris/irisCardLive'
import { parseProposalArgs, snapshotProposal } from 'src/ts/iris/irisProposal'
import type { character } from 'src/ts/storage/database.svelte'
import { hideSideChatLayer, showSideChatLayer, sideChatLayer } from '../sideChatLayerState.svelte'
import SideChatLayer from '../SideChatLayer.svelte'
import { resetSideChatEmotionForTests } from '../sideChatEmotion.svelte'

type Db = Record<string, unknown> & { characters: Array<Record<string, unknown>>, utilityAssistants: Array<Record<string, unknown>>, utilityConversations?: Conversation[] }
const db = () => DBState.db as unknown as Db
const THINKING = `assets/${'a'.repeat(64)}.jpg`
const DONE = `assets/${'b'.repeat(64)}.jpg`
const PRESET = { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Voice.' }
const X: SideChatKey = { k: 'character', id: 'A' }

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
const buttonWithText = (root: ParentNode, label: string) => Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === label)
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
const spriteSrc = (root: ParentNode) => byTestId(root, 'side-chat-novel-sprite')?.querySelector('img')?.getAttribute('src') ?? null
const line = (root: ParentNode) => text(byTestId(root, 'side-chat-novel-line'))

function toNovel(root: ParentNode): void {
    byTestId(root, 'side-chat-view-novel')!.click()
    flushSync()
}

function type(root: ParentNode, value: string): void {
    const field = byTestId(root, 'side-chat-input') as HTMLTextAreaElement
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}

function pair(id: string, content: string): Conversation {
    const turns: Turn[] = [{ id: `${id}-1`, role: 'user', content: 'q', at: 1 }, { id: `${id}-2`, role: 'assistant', content, at: 2, state: 'done' }]
    const record = newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: id, at: 1, assistantId: 'a1', sideChatOf: X })
    return { id, record, turns }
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

function fresh(chaId: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        type: 'character', chaId, name: `Name ${chaId}`, desc: 'd0', firstMessage: 'f0', systemPrompt: 's0', creatorNotes: '', backgroundHTML: '', alternateGreetings: [], chats: [], chatPage: 0,
        customscript: [], globalLore: [], triggerscript: [], ...extra,
    }
}

beforeEach(async () => {
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'reply' })
    h.emotion.mockReset()
    h.classifier.mockReset()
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
            { v: 1, id: 'a1', presetId: 'p1', name: 'Scribe', readsAppData: true, states: { thinking: THINKING, done: DONE } },
        ],
        sideChatAssistantId: 'a1',
        characters: [fresh('A', { name: 'Alice' })],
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
    sideChatLayer.theme = 'chat'
    evictIrisCards('c1')
    resetSideChatEmotionForTests()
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
    sideChatLayer.theme = 'chat'
    clearAppDataReading()
    resetParkedQuestions()
    resetBackHandlersForTests()
    resetPageStorageModeForTests()
    evictIrisCards('c1')
    document.body.replaceChildren()
})

describe('T28: the toggle and the status image', () => {
    test('the layer opens in the chat view; the toggle shows the novel view and back; the state is the in-memory view only', async () => {
        await openSideChat(X, 'a1', async () => true)
        const root = show()

        expect(byTestId(root, 'side-chat-novel')).toBeNull()
        expect(byTestId(root, 'side-chat-turns')).not.toBeNull()
        expect(byTestId(root, 'side-chat-view-chat')!.getAttribute('aria-pressed')).toBe('true')
        expect(byTestId(root, 'side-chat-view-novel')!.getAttribute('aria-pressed')).toBe('false')
        expect(text(byTestId(root, 'side-chat-view-novel'))).toBe(language.iris.novelView)
        expect(text(byTestId(root, 'side-chat-view-chat'))).toBe(language.iris.chatView)

        toNovel(root)

        expect(sideChatLayer.theme).toBe('novel')
        expect(byTestId(root, 'side-chat-novel')).not.toBeNull()
        expect(byTestId(root, 'side-chat-turns')).toBeNull()
        expect(byTestId(root, 'side-chat-view-novel')!.getAttribute('aria-pressed')).toBe('true')

        byTestId(root, 'side-chat-view-chat')!.click()
        flushSync()

        expect(sideChatLayer.theme).toBe('chat')
        expect(byTestId(root, 'side-chat-novel')).toBeNull()
        expect(byTestId(root, 'side-chat-turns')).not.toBeNull()
    })

    test('the sprite is the thinking image during a held send and the done image after it', async () => {
        await openSideChat(X, 'a1', async () => true)
        const root = show()
        toNovel(root)
        const release = holdRequest()
        type(root, 'hold me')
        buttonWithText(root, language.utility.send)!.click()
        await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())
        await settle()

        expect(spriteSrc(root)).toBe('data:image/png;base64,aaaa')
        expect(text(byTestId(root, 'side-chat-novel-text'))).toContain(language.utility.waiting)

        release()
        await settle()

        expect(utilityConversation.runId).toBeNull()
        expect(spriteSrc(root)).toBe('data:image/png;base64,bbbb')
    })

    test('the waiting line shows only while a send runs: none with no run and no assistant turn, one during a held send', async () => {
        await openSideChat(X, 'a1', async () => true)
        const root = show()
        toNovel(root)
        await settle()

        expect(utilityConversation.runId).toBeNull()
        expect(text(byTestId(root, 'side-chat-novel-text'))).not.toContain(language.utility.waiting)

        const release = holdRequest()
        type(root, 'hold me')
        buttonWithText(root, language.utility.send)!.click()
        await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())
        await settle()
        expect(text(byTestId(root, 'side-chat-novel-text'))).toContain(language.utility.waiting)

        release()
        await settle()
    })

    test('C: every part of the novel view is a registered side-chat part', async () => {
        await openSaved([pair('rec', 'One. Two.')], 'rec')
        const root = show()
        toNovel(root)
        await settle()

        const parts = Array.from(root.querySelectorAll('[data-part]')).map((node) => node.getAttribute('data-part')!).filter((part) => part.startsWith('side-chat'))
        expect(parts).toEqual(expect.arrayContaining(['side-chat-novel', 'side-chat-novel-sprite', 'side-chat-novel-text']))
        for (const part of parts) {
            expect(SIDE_CHAT_PARTS.has(part), part).toBe(true)
        }
    })
})

describe('T29: the novel view asks no model for anything', () => {
    test('one provider request per send, and the emotion modules are never called', async () => {
        await openSideChat(X, 'a1', async () => true)
        const root = show()
        toNovel(root)
        type(root, 'hello')
        buttonWithText(root, language.utility.send)!.click()
        await settle()

        expect(utilityConversation.turns.map((turn) => turn.content)).toEqual(['hello', 'reply'])
        expect(h.request).toHaveBeenCalledTimes(1)
        expect(h.emotion).not.toHaveBeenCalled()
        expect(h.classifier).not.toHaveBeenCalled()
    })

    test('C: the view source imports neither emotion module', () => {
        const source = readFileSync('src/lib/SideChat/SideChatNovel.svelte', 'utf8')
        expect(source).not.toMatch(/emotionDecision|emotionClassifier/)
    })
})

describe('T30: the text box and the card strip', () => {
    test('a reply with markup is literal text and creates no element', async () => {
        const hostile = '<img src=x onerror="window.__pwn=1"><script>x()</script>'
        await openSaved([pair('rec', hostile)], 'rec')
        const root = show()
        toNovel(root)
        await settle()

        const box = byTestId(root, 'side-chat-novel-text')!
        expect(box.querySelector('img')).toBeNull()
        expect(box.querySelector('script')).toBeNull()
        expect(text(box)).toContain('<img src=x')
        expect((window as unknown as { __pwn?: number }).__pwn).toBeUndefined()
    })

    test('the reply is paged by sentence; a tap shows the next line, and the last line has no next hint', async () => {
        await openSaved([pair('rec', 'One. Two. Three.')], 'rec')
        const root = show()
        toNovel(root)
        await settle()
        const box = byTestId(root, 'side-chat-novel-text') as HTMLButtonElement

        expect(line(root)).toBe('One.')
        expect(text(byTestId(root, 'side-chat-novel-next'))).toBe(language.utility.sideChatNextLine)
        expect(box.disabled).toBe(false)

        box.click()
        flushSync()
        expect(line(root)).toBe('Two.')

        box.click()
        flushSync()
        expect(line(root)).toBe('Three.')
        expect(byTestId(root, 'side-chat-novel-next')).toBeNull()
        expect(box.disabled).toBe(true)
    })

    test('a new reply starts again at its first sentence', async () => {
        await openSideChat(X, 'a1', async () => true)
        h.request.mockResolvedValueOnce({ type: 'success', result: 'First. Second.' })
        const root = show()
        toNovel(root)
        type(root, 'one')
        buttonWithText(root, language.utility.send)!.click()
        await settle()
        byTestId(root, 'side-chat-novel-text')!.click()
        flushSync()
        expect(line(root)).toBe('Second.')

        h.request.mockResolvedValueOnce({ type: 'success', result: 'Third. Fourth.' })
        type(root, 'two')
        buttonWithText(root, language.utility.send)!.click()
        await settle()

        expect(line(root)).toBe('Third.')
    })

    test('the latest saved turn\'s cards sit in the strip and stay reachable', async () => {
        const owner = db().characters[0] as unknown as character
        const parsed = parseProposalArgs({ description: 'new desc' }, { chaId: owner.chaId, name: owner.name })
        if ('error' in parsed) throw new Error(parsed.error)
        const snapshot = snapshotProposal(owner, parsed.parsed)
        if ('error' in snapshot) throw new Error(snapshot.error)
        const sink = createIrisCardSink({ limit: 9, storedPending: 0, turnBytesLimit: 262144, signal: new AbortController().signal, allowed: () => true })
        expect(sink.sink(snapshot.proposal, { tool: 'iris-propose-character-edit', args: { description: 'new desc' } })).toBe(true)
        const draft: IrisCardDraft = sink.items()[0]
        const turns = [codecTurn('u1', 'user', 'suggest'), codecTurn('a1', 'assistant', 'proposed', { irisCards: irisCardsMember([draft]) })]
        const read = assembled(roundTrip(dbWith([codecConversation('c1', turns, { mode: 'hybrid', sideChatOf: X, assistantId: 'a1' })])).first)
        db().utilityConversations = read as unknown as Conversation[]
        expect(await openUtilityConversation('c1', async () => true)).toBe('opened')
        const root = show()
        toNovel(root)
        await settle()

        const strip = byTestId(root, 'side-chat-novel-cards')!
        expect(strip).not.toBeNull()
        expect(strip.querySelector('[data-part="iris-proposal"]')).not.toBeNull()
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
    test('T34 (RR) the novel view: the line stands below the text while a tool is used and while the model is waited for', async () => {
        const reply = writtenReply()
        await openSideChat(X, 'a1', async () => true)
        const root = show()
        toNovel(root)
        type(root, 'go')
        buttonWithText(root, language.utility.send)!.click()
        const card = () => byTestId(root, 'side-chat-novel-text')!.textContent ?? ''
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

const JOY = `assets/${'c'.repeat(64)}.jpg`
const CALM = `assets/${'d'.repeat(64)}.jpg`
const DONE_SRC = 'data:image/png;base64,bbbb'
const JOY_SRC = 'data:image/png;base64,cccc'
const CALM_SRC = 'data:image/png;base64,dddd'

const spriteAlt = (root: ParentNode) => byTestId(root, 'side-chat-novel-sprite')?.querySelector('[role="img"]')?.getAttribute('aria-label') ?? null
const emotionRequests = () => h.request.mock.calls.filter((call) => call[1] === 'emotion').length

function withEmotions(): void {
    db().utilityAssistants[0].emotionMethod = 'model'
    db().utilityAssistants[0].states = { thinking: THINKING, done: DONE, joy: JOY, calm: CALM }
}

/** Replies answer at once with `reply`; each emotion request waits until the test answers it. */
function holdPicks(reply: () => { type: string, result: string } = () => ({ type: 'success', result: 'Hello there.' })): Array<(label: string) => void> {
    const picks: Array<(label: string) => void> = []
    h.request.mockImplementation((_arg: unknown, mode: string) => mode === 'emotion'
        ? new Promise((resolve) => { picks.push((label) => resolve({ type: 'success', result: label })) })
        : Promise.resolve(reply()))
    return picks
}

async function send(root: ParentNode, value: string): Promise<void> {
    type(root, value)
    buttonWithText(root, language.utility.send)!.click()
    await settle()
}

function toChat(root: ParentNode): void {
    byTestId(root, 'side-chat-view-chat')!.click()
    flushSync()
}

async function novel(): Promise<HTMLElement> {
    await openSideChat(X, 'a1', async () => true)
    const root = show()
    toNovel(root)
    return root
}

describe('T16: the emotion image after a reply', () => {
    test('done, then the emotion under its name; the next send shows thinking and the next reply done before its own pick', async () => {
        withEmotions()
        const picks = holdPicks()
        const root = await novel()

        await send(root, 'one')
        await vi.waitFor(() => expect(picks).toHaveLength(1))
        expect(spriteSrc(root)).toBe(DONE_SRC)
        expect(spriteAlt(root)).toBe(language.utility.manager.images.status.done)

        picks[0]('joy')
        await settle()
        expect(spriteSrc(root)).toBe(JOY_SRC)
        expect(spriteAlt(root)).toBe('joy')

        const release = holdRequest()
        type(root, 'two')
        buttonWithText(root, language.utility.send)!.click()
        await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())
        await settle()
        expect(spriteSrc(root)).toBe('data:image/png;base64,aaaa')

        const next = holdPicks()
        release()
        await settle()
        await vi.waitFor(() => expect(next).toHaveLength(1))
        expect(spriteSrc(root)).toBe(DONE_SRC)
    })

    test('a second reply shows done before its own pick, then its own emotion', async () => {
        withEmotions()
        const picks = holdPicks()
        const root = await novel()

        await send(root, 'one')
        await vi.waitFor(() => expect(picks).toHaveLength(1))
        picks[0]('joy')
        await settle()
        await send(root, 'two')
        await vi.waitFor(() => expect(picks).toHaveLength(2))
        expect(spriteSrc(root)).toBe(DONE_SRC)

        picks[1]('calm')
        await settle()
        expect(spriteSrc(root)).toBe(CALM_SRC)
    })
})

describe('T17: the pick across the two views', () => {
    test('a reply that ended in the chat view is not classified', async () => {
        withEmotions()
        holdPicks()
        await openSideChat(X, 'a1', async () => true)
        const root = show()

        await send(root, 'one')
        toNovel(root)
        await settle()

        expect(emotionRequests()).toBe(0)
        expect(spriteSrc(root)).toBe(DONE_SRC)
    })

    test('a pick stays over the chat view and back, with no new request', async () => {
        withEmotions()
        const picks = holdPicks()
        const root = await novel()
        await send(root, 'one')
        await vi.waitFor(() => expect(picks).toHaveLength(1))
        picks[0]('joy')
        await settle()

        toChat(root)
        toNovel(root)
        await settle()

        expect(spriteSrc(root)).toBe(JOY_SRC)
        expect(emotionRequests()).toBe(1)
    })

    test('a pick that lands while the chat view shows is there on return', async () => {
        withEmotions()
        const picks = holdPicks()
        const root = await novel()
        await send(root, 'one')
        await vi.waitFor(() => expect(picks).toHaveLength(1))

        toChat(root)
        picks[0]('joy')
        await settle()
        toNovel(root)
        await settle()

        expect(spriteSrc(root)).toBe(JOY_SRC)
        expect(emotionRequests()).toBe(1)
    })

    test('a send being prepared shows thinking over the pick, and the emotion returns when it is refused', async () => {
        withEmotions()
        const picks = holdPicks()
        const root = await novel()
        await send(root, 'one')
        await vi.waitFor(() => expect(picks).toHaveLength(1))
        picks[0]('joy')
        await settle()

        utilityConversation.preparing = true
        await settle()
        expect(spriteSrc(root)).toBe('data:image/png;base64,aaaa')

        utilityConversation.preparing = false
        await settle()
        expect(spriteSrc(root)).toBe(JOY_SRC)
    })

    test('a failed reply and a stopped one ask for no emotion', async () => {
        withEmotions()
        holdPicks(() => ({ type: 'fail', result: 'boom' }))
        const root = await novel()
        await send(root, 'one')
        expect(utilityConversation.turns.at(-1)?.state).toBe('failed')

        const release = holdRequest()
        type(root, 'two')
        buttonWithText(root, language.utility.send)!.click()
        await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())
        await settle()
        stopUtility()
        release()
        await settle()

        expect(utilityConversation.turns.at(-1)?.state).toBe('stopped')
        expect(emotionRequests()).toBe(0)
    })

    test('turning the method off, or removing the image, returns the status image', async () => {
        withEmotions()
        const picks = holdPicks()
        const root = await novel()
        await send(root, 'one')
        await vi.waitFor(() => expect(picks).toHaveLength(1))
        picks[0]('joy')
        await settle()
        expect(spriteSrc(root)).toBe(JOY_SRC)

        db().utilityAssistants[0].emotionMethod = 'off'
        await settle()
        expect(spriteSrc(root)).toBe(DONE_SRC)

        db().utilityAssistants[0].emotionMethod = 'model'
        await settle()
        expect(spriteSrc(root)).toBe(JOY_SRC)

        db().utilityAssistants[0].states = { thinking: THINKING, done: DONE, calm: CALM }
        await settle()
        expect(spriteSrc(root)).toBe(DONE_SRC)
    })
})

describe('T23: one pick per conversation', () => {
    test('the pick of one side chat shows again after a pick in another, and its next send replaces it', async () => {
        withEmotions()
        db().characters.push(fresh('B', { name: 'Bob' }))
        const picks = holdPicks()
        const root = await novel()
        const first = utilityConversation.conversationId
        await send(root, 'one')
        await vi.waitFor(() => expect(picks).toHaveLength(1))
        picks[0]('joy')
        await settle()

        await openSideChat({ k: 'character', id: 'B' }, 'a1', async () => true)
        await settle()
        expect(utilityConversation.conversationId).not.toBe(first)
        await send(root, 'two')
        await vi.waitFor(() => expect(picks).toHaveLength(2))
        picks[1]('calm')
        await settle()
        expect(spriteSrc(root)).toBe(CALM_SRC)

        await openSideChat(X, 'a1', async () => true)
        await settle()
        expect(utilityConversation.conversationId).toBe(first)
        expect(spriteSrc(root)).toBe(JOY_SRC)
        expect(emotionRequests()).toBe(2)

        await send(root, 'three')
        await vi.waitFor(() => expect(picks).toHaveLength(3))
        expect(spriteSrc(root)).toBe(DONE_SRC)
        picks[2]('calm')
        await settle()
        expect(spriteSrc(root)).toBe(CALM_SRC)
    })
})
