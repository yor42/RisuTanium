// @vitest-environment jsdom

/**
 * Reading behind Settings, Studio and the manager, on the real screen and the real chat surface. A reply that finishes behind
 * one of them and is read on return is a regression reproducer (the base speaks it at once, behind the page); the rest guards
 * that a cover does not stop what can already be heard.
 *
 * REAL: the screen, `chatSurface` with the three page stores, the conversation engine, the voice store writers over a memory byte
 * store, the speech player, the early and manual readers. MOCKED: `stores.svelte` (a `$state` DBState and the flags the surface
 * follows), the byte store module, the model request and the model entry, the speech and audio globals, `tts` and `openManager`.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'

const rig = vi.hoisted(() => ({
    store: null as unknown,
    gate: null as Promise<void> | null,
    openManager: vi.fn(() => true),
    stopTTS: vi.fn(),
    request: vi.fn(),
    refuseSettledWrite: false,
    refusedWrites: 0,
    androidHost: null as unknown,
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
// The app's speech host answers only where a case installs one; only that host can say the page is hidden.
vi.mock('src/ts/android/ttsBridge', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/android/ttsBridge')>()),
    androidTtsHost: () => rig.androidHost,
}))
vi.mock('src/ts/process/utility/conversations/conversationStore', async (importOriginal) => {
    const real = await importOriginal<typeof import('src/ts/process/utility/conversations/conversationStore')>()
    return {
        ...real,
        settleAssistantTurn: (...args: Parameters<typeof real.settleAssistantTurn>): ReturnType<typeof real.settleAssistantTurn> => {
            if (!rig.refuseSettledWrite) return real.settleAssistantTurn(...args)
            rig.refusedWrites += 1
            return { ok: false } as ReturnType<typeof real.settleAssistantTurn>
        },
    }
})
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: rig.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertError: vi.fn(), alertToast: vi.fn() }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    const getModelInfo = (id: string) => id === 'gem'
        ? { id, format: types.LLMFormat.GoogleCloud, provider: types.LLMProvider.GoogleCloud }
        : { id, format: types.LLMFormat.OpenAICompatible, provider: types.LLMProvider.OpenAI }
    return { LLMFormat: types.LLMFormat, getModelInfo, isResolvedModelId: () => true }
})
vi.mock('../../UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))
vi.mock('src/ts/process/tts', () => ({ stopTTS: rig.stopTTS }))
vi.mock('src/ts/manager/managerOpen', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/manager/managerOpen')>()),
    openManager: rig.openManager,
}))
vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => {
            if (rig.gate !== null) await rig.gate
            return rig.store as ByteStore
        },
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
import {
    newUtilityConversation, resetSpeechEventsForTests, setUtilityAssistant, utilityConversation, utilitySelection,
} from 'src/ts/process/utility/utilityConversation.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { geminiDisplayText, type GeminiReadRule } from 'src/ts/process/request/geminiStreamTransform'
import { setBuiltinToolsEnabled } from 'src/ts/process/utility/builtinToolsPref.svelte'
import { segmentSpeech } from 'src/ts/process/utility/speech/segmenter'
import { LLMFormat } from 'src/ts/model/types'
import { DBState } from 'src/ts/stores.svelte'
import { settingsOpen } from 'src/ts/stores.svelte'
import { managerOpen } from 'src/ts/manager/managerOpen'
import { studioOpen } from 'src/ts/studio/studioOpen'
import { chatSurface, installChatSurface, resetChatSurfaceForTests } from 'src/lib/ChatScreens/chatSurface.svelte'
import UtilityScreen from '../UtilityScreen.svelte'

const t = language.utility.voice
const PRESET = { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Speak like a pirate.' }
const REPLY = 'First sentence. Second sentence. Third sentence.'
const SENTENCES = ['First sentence.', 'Second sentence.', 'Third sentence.']

let resetReadAloudForTests: () => void = () => {}
const mounted: Array<{ instance: object, target: HTMLElement }> = []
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

function stubAudioContext(): void {
    vi.stubGlobal('AudioContext', class {
        constructor() {
            throw new Error('no audio here')
        }
    })
}

async function seedVoices(): Promise<void> {
    await upsertConnection('dev', { adapter: 'device-speech', label: 'This device' })
    await upsertConnection('srvA', { adapter: 'openai-speech', label: 'Home A', settings: { baseUrl: 'http://192.168.1.21:8880/v1', model: 'tts-1', format: 'mp3', allowPrivate: true } })
    await upsertProfile('V', { connectionId: 'dev', label: 'Device voice' })
    await upsertProfile('SA', { connectionId: 'srvA', label: 'Server A voice', voice: 'nova' })
}

function makeAssistant(name: string): string {
    const made = createAssistant({ presetId: 'p1', name })
    expect(made.ok).toBe(true)
    return (made as { id: string }).id
}

/** Opens the screen on an empty conversation in `mode`, bound to `assistantId` in Hybrid. */
function open(assistantId: string | null, mode: 'hybrid' | 'utility' = 'hybrid'): HTMLElement {
    utilityConversation.mode = mode
    if (mode === 'hybrid' && assistantId !== null) expect(setUtilityAssistant(assistantId)).toBe(true)
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(UtilityScreen as never, { target, props: {} }), target })
    flushSync()
    return target
}

beforeAll(async () => {
    await import('../UtilityScreen.svelte')
    const state = await Object.values(import.meta.glob<{ resetReadAloudForTests: () => void }>('../readAloudState.svelte.ts'))[0]?.()
    resetReadAloudForTests = state?.resetReadAloudForTests ?? (() => {})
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
    rig.gate = null
    rig.refuseSettledWrite = false
    rig.refusedWrites = 0
    rig.androidHost = null
    rig.openManager.mockClear()
    rig.stopTTS.mockClear()
    rig.request.mockReset()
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
    await newUtilityConversation(async () => true)
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(async () => {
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

const READ_PASS_MS = 250
const pause = (ms = READ_PASS_MS + 150) => new Promise((resolve) => setTimeout(resolve, ms))
const spokenTexts = (speech: SpeechRig) => speech.utterances.map((utterance) => utterance.text)

/** A reply stream the test writes, ends or fails itself; each push is the whole text so far. */
function held() {
    let controller!: ReadableStreamDefaultController<Record<string, string>>
    const stream = new ReadableStream<Record<string, string>>({ start(c) { controller = c } })
    return {
        stream,
        push: (text: string) => controller.enqueue({ '0': text }),
        close: () => controller.close(),
        fail: (error: Error) => controller.error(error),
    }
}

function answerHeld(): ReturnType<typeof held> {
    const reply = held()
    rig.request.mockImplementation(async () => ({ type: 'streaming', result: reply.stream }))
    return reply
}

async function assistant(mode: 'streaming' | 'after-reply' = 'streaming', profileId = 'V'): Promise<string> {
    await seedVoices()
    const id = makeAssistant('Xena')
    await setBinding(id, { selection: 'profile', profileId, mode })
    return id
}

/** Sends `text` and returns while the run is still streaming. */
async function startSend(root: HTMLElement, text = 'Hello'): Promise<void> {
    const input = byId(root, 'utility-input') as HTMLTextAreaElement
    input.value = text
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    const button = Array.from(root.querySelectorAll('button')).find((candidate) => candidate.textContent?.trim() === language.utility.send)
    expect(button).toBeTruthy()
    button!.click()
    flushSync()
    await vi.waitFor(() => expect(utilityConversation.turns.at(-1)).toMatchObject({ role: 'assistant', state: 'streaming' }))
}

const lastTurn = () => utilityConversation.turns.at(-1)!

async function ended(state: 'done' | 'stopped' | 'failed' = 'done'): Promise<void> {
    await vi.waitFor(() => expect(lastTurn().state).toBe(state))
    await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
    await tick()
}

/** Ends each utterance as it arrives until `count` have been spoken. */
async function speakThrough(speech: SpeechRig, count: number): Promise<void> {
    for (let index = 0; index < count; index += 1) {
        await vi.waitFor(() => expect(speech.utterances.length).toBeGreaterThan(index))
        speech.utterances[index].onend?.()
    }
    await settle()
    await tick()
}

/** Opens a screen on a streamed reply held after its first complete sentence, which is being spoken. */
async function heardFirst() {
    const speech = installSpeech()
    const id = await assistant('streaming')
    const root = open(id)
    const reply = answerHeld()
    await startSend(root)
    reply.push('First sentence. Second')
    await vi.waitFor(() => expect(spokenTexts(speech)).toEqual(['First sentence.']))
    await tick()
    return { speech, id, root, reply }
}

/** The pages that cover the chat. */
const PAGES = [['Settings', settingsOpen], ['Studio', studioOpen], ['the manager', managerOpen]] as const

async function cover(page: typeof settingsOpen): Promise<void> {
    page.set(true)
    await tick()
    expect(chatSurface.hidden).toBe(true)
}

async function uncover(page: typeof settingsOpen): Promise<void> {
    page.set(false)
    await vi.waitFor(() => expect(chatSurface.hidden).toBe(false))
    await tick()
}

describe('a reply that finishes behind a page is read once on return', () => {
    test.each(['after-reply', 'streaming'] as const)('at %s: silent behind Settings, read when they close, not again at a second visit', async (mode) => {
        const speech = installSpeech()
        const id = await assistant(mode)
        const root = open(id)
        const reply = answerHeld()
        await startSend(root)
        await cover(settingsOpen)
        reply.push(REPLY)
        reply.close()
        await ended()
        await pause()
        expect(spokenTexts(speech)).toEqual([])

        await uncover(settingsOpen)
        await speakThrough(speech, SENTENCES.length)
        expect(spokenTexts(speech)).toEqual(SENTENCES)

        await cover(settingsOpen)
        await uncover(settingsOpen)
        await pause()
        expect(spokenTexts(speech)).toEqual(SENTENCES)
    })

    test.each(PAGES.slice(1))('the same behind %s', async (_name, page) => {
        const speech = installSpeech()
        const id = await assistant('after-reply')
        const root = open(id)
        const reply = answerHeld()
        await startSend(root)
        await cover(page)
        reply.push(REPLY)
        reply.close()
        await ended()
        await pause()
        expect(spokenTexts(speech)).toEqual([])

        await uncover(page)
        await speakThrough(speech, SENTENCES.length)
        expect(spokenTexts(speech)).toEqual(SENTENCES)
    })
})

describe('a cover does not stop what can be heard', () => {
    test.each(['streaming', 'after-reply'] as const)('a heard reading at %s goes on to its end and is not read again on return', async (mode) => {
        const speech = installSpeech()
        const id = await assistant(mode)
        const root = open(id)
        const reply = answerHeld()
        await startSend(root)
        reply.push('First sentence. Second')
        if (mode === 'after-reply') {
            reply.push(REPLY)
            reply.close()
            await ended()
        }
        await vi.waitFor(() => expect(spokenTexts(speech)).toEqual(['First sentence.']))
        await cover(settingsOpen)
        if (mode === 'streaming') {
            reply.push(REPLY)
            await pause()
            reply.close()
            await ended()
        }
        await speakThrough(speech, SENTENCES.length)
        expect(spokenTexts(speech)).toEqual(SENTENCES)

        await uncover(settingsOpen)
        await pause()
        expect(spokenTexts(speech)).toEqual(SENTENCES)
    })

    test('a manual reading goes on behind Settings', async () => {
        const speech = installSpeech()
        const id = await assistant('after-reply')
        const root = open(id)
        const reply = answerHeld()
        await startSend(root)
        reply.push(REPLY)
        reply.close()
        await ended()
        await speakThrough(speech, SENTENCES.length)
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(SENTENCES.length + 1))

        speech.cancel.mockClear()
        await cover(settingsOpen)
        await pause()

        expect(speech.cancel).not.toHaveBeenCalled()
        expect(byId(root, 'utility-reading-bar')).not.toBeNull()
    })

    test('the bar\'s Stop on an early reading, then a cover: the finished reply is not held', async () => {
        const { speech, root, reply } = await heardFirst()
        await click(byId(root, 'utility-reading-stop'))
        await cover(settingsOpen)
        reply.push(REPLY)
        reply.close()
        await ended()
        await uncover(settingsOpen)
        await pause()

        expect(spokenTexts(speech)).toEqual(['First sentence.'])
    })
})
