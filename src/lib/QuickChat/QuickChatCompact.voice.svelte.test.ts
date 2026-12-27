// @vitest-environment jsdom

/**
 * Voice in the Quick Chat layer (#2924): its choice decides what is read by itself, closing it stops the sound, moving to the
 * full chat keeps it, and each finished reply has its Read aloud button and notice row. The finished-reply, early-reading,
 * button and early-work-judged-again rows are regression reproducers (the layer without its own reading is silent, has no
 * button, or lets the screen underneath speak); the silent rows are compatibility guards; the rest is new behaviour whose
 * evidence is the named mutants.
 *
 * REAL: the layer, the Utility screen, the conversation engine, the voice store writers over a memory byte store, the speech
 * player, the early and manual readers, the Quick Chat controller and the chat surface. MOCKED: `stores.svelte` (a `$state`
 * DBState and the flags the surface follows), the byte store module, the model request and the model entry, the speech and
 * audio globals, the native window call, `tts` and `openManager`.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'

const rig = vi.hoisted(() => ({
    store: null as unknown,
    openManager: vi.fn(() => true),
    stopTTS: vi.fn(),
    request: vi.fn(),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    const popUpEditorStore = $state({ open: false, value: '', mode: 'default', language: 'markdown' })
    return { popUpEditorStore, disableHighlight: writable(true), DBState: state, settingsOpen: writable(false), ReloadGUIPointer: writable(0), ReloadChatPointer: writable({}), alertStore: writable({ type: 'none', msg: '' }), selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/globalApi.svelte'), async (importOriginal) => ({ ...(await importOriginal()), downloadFile: vi.fn() }) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: rig.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertError: vi.fn(), alertToast: vi.fn() }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    const getModelInfo = (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible, provider: types.LLMProvider.OpenAI })
    return { LLMFormat: types.LLMFormat, getModelInfo, isResolvedModelId: () => true }
})
vi.mock('../UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))
vi.mock('src/ts/process/tts', () => ({ stopTTS: rig.stopTTS }))
vi.mock('src/ts/manager/managerOpen', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/manager/managerOpen')>()),
    openManager: rig.openManager,
}))
vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => 'tauri',
    }
})

import { language } from 'src/lang'
import { resetBackHandlersForTests } from 'src/ts/backHandlers'
import { inFlightKinds } from 'src/ts/process/inFlightWork'
import { resetAssistantDeleteSteps } from 'src/ts/process/utility/assistants/assistantLifecycle'
import { createAssistant } from 'src/ts/process/utility/assistants/assistantStore'
import { resetConversationWriter, setConversationHooks } from 'src/ts/process/utility/conversations/conversationStore'
import { currentManualReading, resetManualReaderForTests } from 'src/ts/process/utility/speech/manualReader'
import { resetSpeechPlayerForTest } from 'src/ts/process/utility/speech/player'
import { resetVoiceEventsForTests } from 'src/ts/process/utility/speech/voiceEvents'
import { resetVoiceStoreForTests, setBinding, upsertConnection, upsertProfile } from 'src/ts/process/utility/speech/voiceStore'
import type { VoiceLevel } from 'src/ts/process/utility/speech/voiceTypes'
import {
    newUtilityConversation, resetSpeechEventsForTests, sendUtility, setUtilityAssistant, subscribeFinalReplies, utilityConversation,
    utilitySelection, type FinalReplyEvent,
} from 'src/ts/process/utility/utilityConversation.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { setBuiltinToolsEnabled } from 'src/ts/process/utility/builtinToolsPref.svelte'
import { DBState, settingsOpen } from 'src/ts/stores.svelte'
import { managerOpen } from 'src/ts/manager/managerOpen'
import { studioOpen } from 'src/ts/studio/studioOpen'
import { chatSurface, installChatSurface, resetChatSurfaceForTests } from 'src/lib/ChatScreens/chatSurface.svelte'
import { createCompactController } from 'src/ts/quickChat/compactController.svelte'
import UtilityScreen from '../Utility/UtilityScreen.svelte'
import { readAloudUi, resetReadAloudForTests } from '../Utility/readAloudState.svelte'
import { utilityDraft } from '../Utility/utilityDraft.svelte'
import QuickChatCompact from './QuickChatCompact.svelte'

const t = language.utility.voice
const PRESET = { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Speak like a pirate.' }
const REPLY = 'First sentence. Second sentence. Third sentence.'
const SENTENCES = ['First sentence.', 'Second sentence.', 'Third sentence.']

const mounted: Array<{ instance: object, target: HTMLElement }> = []
let stopController: (() => void) | null = null
let store: MemoryByteStore

const byId = (root: ParentNode, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const all = (root: ParentNode, testId: string) => Array.from(root.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`))
const tick = async () => {
    for (let round = 0; round < 10; round++) {
        await Promise.resolve()
        flushSync()
    }
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 30))
const READ_PASS_MS = 250
const pause = (ms = READ_PASS_MS + 150) => new Promise((resolve) => setTimeout(resolve, ms))
async function click(element: HTMLElement | null | undefined): Promise<void> {
    expect(element).toBeTruthy()
    element!.click()
    await tick()
}

interface Utterance { text: string, onend: (() => void) | null, onerror: ((event: { error?: string }) => void) | null }
interface SpeechRig { utterances: Utterance[], cancel: ReturnType<typeof vi.fn> }

function installSpeech(): SpeechRig {
    const utterances: Utterance[] = []
    const cancel = vi.fn()
    class FakeUtterance implements Utterance {
        text: string
        voice = null
        lang = ''
        rate = 1
        pitch = 1
        onend: (() => void) | null = null
        onerror: ((event: { error?: string }) => void) | null = null
        constructor(text: string) {
            this.text = text
        }
    }
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance)
    const synth = { getVoices: () => [], speak: (utterance: Utterance) => { utterances.push(utterance) }, cancel }
    Object.defineProperty(globalThis, 'speechSynthesis', { configurable: true, get: () => synth })
    return { utterances, cancel }
}

const spokenTexts = (speech: SpeechRig) => speech.utterances.map((utterance) => utterance.text)

/** A server voice whose audio never arrives; records the signal of each request. */
function hangingServer(): AbortSignal[] {
    const signals: AbortSignal[] = []
    vi.stubGlobal('fetch', vi.fn((_url: unknown, init?: RequestInit) => {
        const signal = init!.signal as AbortSignal
        signals.push(signal)
        // As the real fetch does, the request settles when it is aborted.
        return new Promise<Response>((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        })
    }))
    return signals
}

async function seedVoices(): Promise<void> {
    await upsertConnection('dev', { adapter: 'device-speech', label: 'This device' })
    await upsertConnection('srvA', { adapter: 'openai-speech', label: 'Home A', settings: { baseUrl: 'http://192.168.1.21:8880/v1', model: 'tts-1', format: 'mp3', allowPrivate: true } })
    await upsertProfile('V', { connectionId: 'dev', label: 'Device voice' })
    await upsertProfile('SA', { connectionId: 'srvA', label: 'Server A voice', voice: 'nova' })
}

/** An assistant with a voice, bound to the open Hybrid conversation. `quickChat` left out keeps the file's default. */
async function assistant(mode: VoiceLevel = 'after-reply', quickChat: VoiceLevel | null = 'after-reply', profileId = 'V'): Promise<string> {
    await seedVoices()
    const made = createAssistant({ presetId: 'p1', name: 'Xena' })
    expect(made.ok).toBe(true)
    const id = (made as { id: string }).id
    await setBinding(id, quickChat === null ? { selection: 'profile', profileId, mode } : { selection: 'profile', profileId, mode, quickChat })
    utilityConversation.mode = 'hybrid'
    expect(setUtilityAssistant(id)).toBe(true)
    return id
}

interface View { root: HTMLElement, close: () => Promise<void> }

function view(instance: object, target: HTMLElement): View {
    const entry = { instance, target }
    mounted.push(entry)
    flushSync()
    return {
        root: target,
        close: async () => {
            const at = mounted.indexOf(entry)
            if (at < 0) return
            mounted.splice(at, 1)
            const done = unmount(instance as never)
            flushSync()
            await done
            target.remove()
            await tick()
        },
    }
}

function host(inert: boolean): HTMLElement {
    const target = document.createElement('div')
    if (inert) target.setAttribute('inert', '')
    document.body.appendChild(target)
    return target
}

/** The full screen; `inert` is how the app holds it while the layer lies over it. */
function openScreen(inert = false): View {
    const target = host(inert)
    return view(mount(UtilityScreen as never, { target, props: {} }), target)
}

function openQuick(props: { onopenfull?: () => void | Promise<void> } = {}): View {
    const target = host(false)
    const shown: { current: View | null } = { current: null }
    const instance = mount(QuickChatCompact, {
        target,
        props: { onclose: () => { void shown.current!.close() }, onopenfull: props.onopenfull ?? (() => {}) },
    })
    shown.current = view(instance, target)
    return shown.current
}

const quickInput = (root: ParentNode) => root.querySelector<HTMLTextAreaElement>('[data-testid="quick-chat-compact-input"]')!

/** Sends from the surface's own composer and returns as soon as the send was accepted or refused. */
function send(surface: View, text = 'Hello'): void {
    const quick = quickInput(surface.root)
    const field = quick ?? byId(surface.root, 'utility-input') as HTMLTextAreaElement
    field.value = text
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    if (quick !== null) {
        field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    } else {
        Array.from(surface.root.querySelectorAll('button')).find((button) => button.textContent?.trim() === language.utility.send)!.click()
    }
    flushSync()
}

const lastTurn = () => utilityConversation.turns.at(-1)!

async function streaming(): Promise<void> {
    await vi.waitFor(() => expect(utilityConversation.turns.at(-1)).toMatchObject({ role: 'assistant', state: 'streaming' }))
}

async function ended(): Promise<void> {
    await vi.waitFor(() => expect(lastTurn()?.state).toBe('done'))
    await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
    await tick()
}

/** A reply stream the test writes and ends itself; each push is the whole text so far. */
function answerHeld() {
    let controller!: ReadableStreamDefaultController<Record<string, string>>
    const stream = new ReadableStream<Record<string, string>>({ start(c) { controller = c } })
    rig.request.mockImplementation(async () => ({ type: 'streaming', result: stream }))
    return { push: (text: string) => controller.enqueue({ '0': text }), close: () => controller.close() }
}

/** Ends each utterance as it arrives, from the `from`th, until `count` more have been spoken. */
async function speakThrough(speech: SpeechRig, count: number, from = 0): Promise<void> {
    for (let index = from; index < from + count; index += 1) {
        await vi.waitFor(() => expect(speech.utterances.length).toBeGreaterThan(index))
        speech.utterances[index].onend?.()
    }
    await settle()
    await tick()
}

beforeAll(async () => {
    await import('../Utility/UtilityScreen.svelte')
}, 120_000)

beforeEach(async () => {
    DBState.db = {
        hideAllImages: false,
        taskPresets: [PRESET],
        utilityWorkspaces: [],
        customAPIFormat: 0,
        useInstructPrompt: false,
        useStreaming: true,
        visibleModes: ['rp', 'hybrid', 'utility'],
        hideUnusedModes: false,
    } as never
    localStorage.clear()
    store = createMemoryByteStore()
    rig.store = store
    rig.openManager.mockReset()
    rig.openManager.mockReturnValue(true)
    rig.stopTTS.mockClear()
    rig.request.mockReset()
    rig.request.mockResolvedValue({ type: 'success', result: REPLY })
    resetVoiceStoreForTests()
    resetVoiceEventsForTests()
    resetManualReaderForTests()
    resetSpeechPlayerForTest()
    resetSpeechEventsForTests()
    resetReadAloudForTests()
    resetAssistantDeleteSteps()
    resetBackHandlersForTests()
    resetPageStorageModeForTests()
    setPageStorageMode({ kind: 'store2' })
    settingsOpen.set(false)
    studioOpen.set(false)
    managerOpen.set(false)
    resetChatSurfaceForTests()
    installChatSurface()
    // A reply is read early only when its request offers no tool.
    setBuiltinToolsEnabled(false)
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: vi.fn(), fetchLogRedactor: () => (_field, text) => text })
    utilityConversation.mode = 'utility'
    utilitySelection.presetId = 'p1'
    utilityDraft.text = ''
    await newUtilityConversation(async () => true)
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(async () => {
    stopController?.()
    stopController = null
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    resetManualReaderForTests()
    resetSpeechPlayerForTest()
    resetSpeechEventsForTests()
    resetReadAloudForTests()
    resetAssistantDeleteSteps()
    resetBackHandlersForTests()
    resetPageStorageModeForTests()
    setBuiltinToolsEnabled(true)
    setConversationHooks(null)
    resetConversationWriter()
    localStorage.clear()
    vi.unstubAllGlobals()
    delete (globalThis as { speechSynthesis?: unknown }).speechSynthesis
    vi.restoreAllMocks()
})

describe('T1 to T3: the Quick Chat choice decides what is read by itself', () => {
    test('T1: at After each reply a finished reply sent from Quick Chat is read sentence by sentence, with the Stop bar', async () => {
        const speech = installSpeech()
        await assistant()
        const quick = openQuick()
        send(quick)
        await ended()
        await vi.waitFor(() => expect(spokenTexts(speech)).toEqual(['First sentence.']))
        await tick()
        expect(byId(quick.root, 'utility-reading-stop')).not.toBeNull()
        await speakThrough(speech, SENTENCES.length)
        expect(spokenTexts(speech)).toEqual(SENTENCES)
        expect(byId(quick.root, 'utility-reading-bar')).toBeNull()
    })

    test.each([
        ['the default', 'after-reply', null],
        ['On demand under As the reply is written', 'streaming', 'manual'],
        ['After each reply over a lower Read replies', 'manual', 'after-reply'],
    ] as const)('guard T2: silent with %s, also with the full screen underneath; Read aloud works', async (_name, mode, quickChat) => {
        const speech = installSpeech()
        await assistant(mode, quickChat)
        openScreen(true)
        const quick = openQuick()
        send(quick)
        await ended()
        await pause()
        expect(spokenTexts(speech)).toEqual([])
        await click(byId(quick.root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(spokenTexts(speech)).toEqual([REPLY]))
    })

    test('T3: at As the reply is written the first sentence is spoken while the reply streams', async () => {
        const speech = installSpeech()
        await assistant('streaming', 'streaming')
        const quick = openQuick()
        const reply = answerHeld()
        send(quick)
        await streaming()
        reply.push('First sentence. Second')
        await vi.waitFor(() => expect(spokenTexts(speech)).toEqual(['First sentence.']))
        expect(lastTurn().state).toBe('streaming')
        reply.push(REPLY)
        reply.close()
        await ended()
        await speakThrough(speech, SENTENCES.length)
        expect(spokenTexts(speech)).toEqual(SENTENCES)
    })

    test('After each reply under a Read replies of As the reply is written reads once the reply is finished', async () => {
        const speech = installSpeech()
        await assistant('streaming', 'after-reply')
        const quick = openQuick()
        const reply = answerHeld()
        send(quick)
        await streaming()
        reply.push('First sentence. Second')
        await pause(900)
        expect(spokenTexts(speech)).toEqual([])
        reply.push(REPLY)
        reply.close()
        await ended()
        await speakThrough(speech, SENTENCES.length)
        expect(spokenTexts(speech)).toEqual(SENTENCES)
    })
})

describe('T6: Read aloud under each finished reply', () => {
    test('every finished reply has the button, its key is the one the full screen uses past the tenth turn, and a streaming one has none', async () => {
        installSpeech()
        await assistant()
        utilityConversation.turns = Array.from({ length: 14 }, (_, index) => ({ role: index % 2 === 0 ? 'user' : 'assistant', content: `Turn ${index}.`, state: index % 2 === 0 ? undefined : 'done' }) as never)
        utilityConversation.turnMeta = Array.from({ length: 14 }, (_, index) => ({ id: `t${index}`, at: index }))
        const full = openScreen()
        const quick = openQuick()
        const keys = (root: ParentNode) => Array.from(root.querySelectorAll<HTMLElement>('[data-read-aloud-turn]')).map((button) => button.dataset.readAloudTurn)
        expect(keys(quick.root)).toHaveLength(5)
        expect(keys(quick.root)).toEqual(keys(full.root).slice(-5))
        expect(keys(quick.root)[0]).toBe(`${utilityConversation.conversationId}:t5`)

        utilityConversation.turns[13] = { role: 'assistant', content: 'Still being written', state: 'streaming' }
        flushSync()
        expect(keys(quick.root)).toHaveLength(4)
    })

    test('a turn with no saved id is keyed by its place in the whole conversation', async () => {
        installSpeech()
        await assistant()
        utilityConversation.turns = Array.from({ length: 12 }, (_, index) => ({ role: index % 2 === 0 ? 'user' : 'assistant', content: `Turn ${index}.`, state: index % 2 === 0 ? undefined : 'done' }) as never)
        utilityConversation.turnMeta = []
        const quick = openQuick()
        const button = quick.root.querySelector<HTMLElement>('[data-read-aloud-turn]')!
        expect(button.dataset.readAloudTurn).toBe(`${utilityConversation.conversationId}:3`)
    })

    test('with Quick Chat off, a tap says that reading is off in Quick Chat and requests nothing', async () => {
        const speech = installSpeech()
        await assistant('after-reply', 'off')
        const quick = openQuick()
        send(quick)
        await ended()
        await pause()
        expect(spokenTexts(speech)).toEqual([])
        await click(byId(quick.root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(byId(quick.root, 'utility-read-aloud-notice')?.textContent).toContain(t.silentQuickChatOff))
        expect(spokenTexts(speech)).toEqual([])
    })

    test('an unbound conversation has no button', async () => {
        installSpeech()
        utilityConversation.mode = 'hybrid'
        utilityConversation.turns = [{ role: 'assistant', content: 'Unbound.', state: 'done' }]
        const quick = openQuick()
        expect(byId(quick.root, 'utility-read-aloud')).toBeNull()
    })

    test('the notice under the last reply is scrolled into view, one under an earlier reply is not', async () => {
        installSpeech()
        await assistant()
        utilityConversation.turns = [
            { role: 'assistant', content: 'Earlier.', state: 'done' },
            { role: 'assistant', content: 'Later.', state: 'done' },
        ]
        utilityConversation.turnMeta = [{ id: 'a', at: 1 }, { id: 'b', at: 2 }]
        const quick = openQuick()
        const list = byId(quick.root, 'quick-chat-compact-turns')!
        Object.defineProperty(list, 'scrollHeight', { configurable: true, get: () => 500 })
        Object.defineProperty(list, 'scrollTop', { configurable: true, writable: true, value: 0 })

        readAloudUi.notice = { turn: `${utilityConversation.conversationId}:a`, key: 'failGeneric', action: 'retry' }
        flushSync()
        expect(list.scrollTop).toBe(0)
        readAloudUi.notice = { turn: `${utilityConversation.conversationId}:b`, key: 'failGeneric', action: 'retry' }
        flushSync()
        expect(list.scrollTop).toBe(500)
    })
})

describe('T7 (b): a send with no surface, as Run now makes it', () => {
    test('guard: it ends the reading like any new send and its reply is not read', async () => {
        const speech = installSpeech()
        await assistant()
        const quick = openQuick()
        send(quick)
        await ended()
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))

        const events: FinalReplyEvent['kind'][] = []
        const stop = subscribeFinalReplies((event) => { events.push(event.kind) })
        rig.request.mockResolvedValue({ type: 'success', result: 'Scheduled words.' })
        await sendUtility('p1', 'Run now')
        await tick()
        await pause()
        stop()

        expect(events).toEqual(['cancel'])
        expect(byId(quick.root, 'utility-reading-bar')).toBeNull()
        expect(spokenTexts(speech)).toEqual(['First sentence.'])
    })
})

describe('T9: both components mounted', () => {
    test('opening Quick Chat requests nothing again, its Stop ends the reading, and focus stays on the copy that is not inert', async () => {
        const signals = hangingServer()
        await assistant('after-reply', 'after-reply', 'SA')
        const full = openScreen()
        send(full)
        await ended()
        await vi.waitFor(() => expect(signals).toHaveLength(1))

        full.root.setAttribute('inert', '')
        const quick = openQuick()
        await pause()
        expect(signals).toHaveLength(1)
        expect(signals[0].aborted).toBe(false)

        const stop = byId(quick.root, 'utility-reading-stop')!
        stop.focus()
        await click(stop)
        await vi.waitFor(() => expect(signals[0].aborted).toBe(true))
        expect(byId(quick.root, 'utility-reading-bar')).toBeNull()
        expect(byId(full.root, 'utility-reading-bar')).toBeNull()
        expect(quick.root.contains(document.activeElement)).toBe(true)
        expect((document.activeElement as HTMLElement).dataset.readAloudTurn).toBeDefined()
    })

    test('a keyboard Stop while the reply streams returns focus to the Quick Chat composer', async () => {
        const speech = installSpeech()
        await assistant('streaming', 'streaming')
        openScreen(true)
        const quick = openQuick()
        const reply = answerHeld()
        send(quick)
        await streaming()
        reply.push('First sentence. Second')
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()

        const stop = byId(quick.root, 'utility-reading-stop')!
        const matches = stop.matches.bind(stop)
        vi.spyOn(stop, 'matches').mockImplementation((selector: string) => selector === ':focus-visible' || matches(selector))
        stop.focus()
        await click(stop)

        expect(document.activeElement).toBe(quickInput(quick.root))
        reply.close()
        await ended()
    })

    test('a manual reading in Quick Chat ends when the conversation is left', async () => {
        const speech = installSpeech()
        await assistant('manual', 'manual')
        const quick = openQuick()
        send(quick)
        await ended()
        await click(byId(quick.root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))

        await newUtilityConversation(async () => true)
        await tick()

        await vi.waitFor(() => expect(currentManualReading()).toBeNull())
        expect(speech.cancel).toHaveBeenCalled()
    })
})

const BELOW = [['with no screen underneath', false], ['over the full screen', true]] as const

describe('T12: closing Quick Chat stops the sound', () => {
    describe.each(BELOW)('%s', (_where, below) => {
        test.each(['a heard automatic reading', 'a manual reading', 'a reading still preparing'] as const)('%s is stopped', async (phase) => {
            const speech = installSpeech()
            const signals = hangingServer()
            const manual = phase === 'a manual reading'
            await assistant(manual ? 'manual' : 'after-reply', manual ? 'manual' : 'after-reply', phase === 'a reading still preparing' ? 'SA' : 'V')
            const full = below ? openScreen(true) : null
            const quick = openQuick()
            send(quick)
            await ended()
            if (manual) await click(byId(quick.root, 'utility-read-aloud'))
            if (phase === 'a reading still preparing') await vi.waitFor(() => expect(signals).toHaveLength(1))
            else await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
            await tick()
            expect(byId(quick.root, 'utility-reading-bar')).not.toBeNull()

            await click(byId(quick.root, 'quick-chat-compact-close'))

            await vi.waitFor(() => expect(readAloudUi.phase).toBe('idle'))
            await vi.waitFor(() => expect(inFlightKinds()).not.toContain('tts'))
            if (phase === 'a reading still preparing') expect(signals[0].aborted).toBe(true)
            else expect(speech.cancel).toHaveBeenCalled()
            if (full !== null) expect(byId(full.root, 'utility-reading-bar')).toBeNull()
        })
    })
})

describe('T13: a reply closed in Quick Chat before it is finished stays silent', () => {
    describe.each(['the send is preparing', 'the reply is streaming', 'a reply that does not stream is awaited'] as const)('closed while %s', (when) => {
        test.each(['quick-chat', 'full'] as const)('reopened in %s: saved and silent, and the next reply is read', async (surface) => {
            const speech = installSpeech()
            const level = when === 'the reply is streaming' ? 'streaming' : 'after-reply'
            await assistant(level, level)
            const full = surface === 'full' ? openScreen(true) : null
            const quick = openQuick()
            const reply = answerHeld()
            let answer: () => void = () => {}
            if (when === 'a reply that does not stream is awaited') {
                DBState.db.useStreaming = false
                const waited = new Promise<{ type: 'success', result: string }>((resolve) => { answer = () => resolve({ type: 'success', result: REPLY }) })
                rig.request.mockImplementation(() => waited)
            }
            send(quick)
            if (when === 'the reply is streaming') {
                await streaming()
                reply.push('First words without an end')
                await pause(900)
            } else if (when === 'a reply that does not stream is awaited') {
                await vi.waitFor(() => expect(rig.request).toHaveBeenCalled())
            }

            await quick.close()
            let next: View
            if (full !== null) {
                full.root.removeAttribute('inert')
                next = full
            } else {
                next = openQuick()
            }
            if (when === 'a reply that does not stream is awaited') {
                answer()
            } else {
                await streaming()
                reply.push(REPLY)
                reply.close()
            }
            await ended()
            await pause()
            expect(lastTurn().content).toBe(REPLY)
            expect(spokenTexts(speech)).toEqual([])

            DBState.db.useStreaming = true
            rig.request.mockImplementation(async () => ({ type: 'success', result: 'Another one.' }))
            send(next, 'Again')
            await vi.waitFor(() => expect(spokenTexts(speech)).toEqual(['Another one.']))
        })
    })
})

describe('T33: Quick Chat opens before the first sentence of a reply', () => {
    test('at On demand the full screen\'s early work ends there: no utterance, also after the reply is finished', async () => {
        const speech = installSpeech()
        await assistant('streaming', 'manual')
        const full = openScreen()
        const reply = answerHeld()
        send(full)
        await streaming()
        reply.push('First words without an end')
        // The reader has to be polling, or the case would test the preparation instead.
        await pause(900)

        full.root.setAttribute('inert', '')
        openQuick()
        reply.push('First words without an end. Second sentence. Third')
        await pause(600)
        expect(spokenTexts(speech)).toEqual([])
        reply.push('First words without an end. Second sentence. Third sentence.')
        reply.close()
        await ended()
        await pause()
        expect(spokenTexts(speech)).toEqual([])
    })
})

/** Mounts and removes the layer as the app does, from the controller's view. */
function hostController(openFull: () => Promise<void>): { controller: ReturnType<typeof createCompactController>, layer: () => View | null } {
    const controller = createCompactController({
        call: async () => undefined,
        listen: async () => () => {},
        isDesktop: true,
        enterHybrid: async () => true,
        openFull,
        coveringShown: () => false,
        canCompact: async () => true,
    })
    let current: View | null = null
    stopController = $effect.root(() => {
        $effect(() => {
            const shown = controller.view.shown
            if (shown && current === null) {
                current = openQuick({ onopenfull: () => controller.openFull() })
            } else if (!shown && current !== null) {
                void current.close()
                current = null
            }
        })
    })
    return { controller, layer: () => current }
}

describe('T19: a notice button in Quick Chat', () => {
    /** A heard reading in Quick Chat with a settings notice under the reply, the controller's full chat still to be mounted. */
    async function withNotice(action: 'settings' | 'retry', openFull: () => Promise<void>) {
        const speech = installSpeech()
        await assistant()
        const hosted = hostController(openFull)
        await hosted.controller.onPress()
        flushSync()
        const quick = hosted.layer()!
        send(quick)
        await ended()
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        const turn = quick.root.querySelector<HTMLElement>('[data-read-aloud-turn]')!.dataset.readAloudTurn!
        readAloudUi.notice = { turn, key: 'failGeneric', action }
        flushSync()
        return { speech, hosted, quick }
    }

    test.each([0, 300])('the settings open over the full chat once it shows, %i ms after it was asked for, and the heard reading goes on', async (chunkDelay) => {
        const screens: boolean[] = []
        rig.openManager.mockImplementation(() => {
            screens.push(document.querySelector('[data-testid="utility-screen"]') !== null)
            managerOpen.set(true)
            return true
        })
        const openFull = vi.fn(async () => { setTimeout(() => { openScreen() }, chunkDelay) })
        const { speech, hosted, quick } = await withNotice('settings', openFull)

        await click(byId(quick.root, 'utility-read-aloud-action'))
        await vi.waitFor(() => expect(rig.openManager).toHaveBeenCalledTimes(1))

        expect(openFull).toHaveBeenCalledTimes(1)
        expect(screens).toEqual([true])
        expect(hosted.controller.view.shown).toBe(false)
        await vi.waitFor(() => expect(chatSurface.hidden).toBe(true))
        await speakThrough(speech, SENTENCES.length)
        expect(spokenTexts(speech)).toEqual(SENTENCES)
        expect(speech.cancel).not.toHaveBeenCalled()
    })

    test('Try again reads in Quick Chat and leaves it shown', async () => {
        const openFull = vi.fn(async () => {})
        const { speech, hosted, quick } = await withNotice('retry', openFull)

        await click(byId(quick.root, 'utility-read-aloud-action'))
        await vi.waitFor(() => expect(spokenTexts(speech)).toContain(REPLY))

        expect(openFull).not.toHaveBeenCalled()
        expect(hosted.controller.view.shown).toBe(true)
    })

    test('the settings open even when the full chat cannot be opened, and the failure is logged', async () => {
        installSpeech()
        await assistant()
        utilityConversation.turns = [{ role: 'assistant', content: 'Done.', state: 'done' }]
        utilityConversation.turnMeta = [{ id: 'a', at: 1 }]
        const onopenfull = vi.fn(async () => { throw new Error('the screen is gone') })
        const quick = openQuick({ onopenfull })
        readAloudUi.notice = { turn: `${utilityConversation.conversationId}:a`, key: 'failGeneric', action: 'settings' }
        flushSync()

        await click(byId(quick.root, 'utility-read-aloud-action'))
        await vi.waitFor(() => expect(rig.openManager).toHaveBeenCalledTimes(1))

        expect(onopenfull).toHaveBeenCalledTimes(1)
        expect(console.error).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ message: 'the screen is gone' }))
    })

    test('a failing Open full chat is logged and leaves no unhandled rejection', async () => {
        const onopenfull = vi.fn(async () => { throw new Error('no full chat') })
        const quick = openQuick({ onopenfull })
        const button = Array.from(quick.root.querySelectorAll('button')).find((candidate) => candidate.textContent?.trim() === language.quickChatOpenFull)!

        await click(button)
        await settle()

        expect(console.error).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ message: 'no full chat' }))
    })

    test('Open full chat moves a heard reading to the full chat', async () => {
        const speech = installSpeech()
        await assistant()
        const hosted = hostController(async () => { openScreen() })
        await hosted.controller.onPress()
        flushSync()
        const quick = hosted.layer()!
        send(quick)
        await ended()
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))

        await click(Array.from(quick.root.querySelectorAll('button')).find((candidate) => candidate.textContent?.trim() === language.quickChatOpenFull)!)
        await speakThrough(speech, SENTENCES.length)

        expect(spokenTexts(speech)).toEqual(SENTENCES)
        expect(speech.cancel).not.toHaveBeenCalled()
    })
})
