// @vitest-environment jsdom

/**
 * Early reading on the Utility screen (#2923): a Hybrid reply of an assistant whose voice is set to "As the reply is written" is
 * read sentence by sentence while it streams. T1 and T29 (early mode) are regression reproducers (the base speaks only after the
 * reply finished); T2 is a compatibility guard; the rest is new behaviour whose evidence is the named mutants.
 *
 * REAL: the screen, the conversation engine, the voice store writers over a memory byte store, the speech player, the early and
 * manual readers, the adapter registry and the Gemini text composer. MOCKED: `stores.svelte` (a `$state` DBState), the byte
 * store module, the model request (a stream the test writes) and the model entry, the speech and audio globals, `tts` and
 * `openManager`.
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
    return { popUpEditorStore, disableHighlight: writable(true), DBState: state, settingsOpen: writable(false), alertStore: writable({ type: 'none', msg: '' }), selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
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

async function unmountScreen(): Promise<void> {
    const screen = mounted.pop()!
    await unmount(screen.instance as never)
    screen.target.remove()
}

/** Opens a screen on an eligible streamed reply held after its first complete sentence, which is being spoken. */
async function heardFirst(mode: 'streaming' | 'after-reply' = 'streaming') {
    const speech = installSpeech()
    const id = await assistant(mode)
    const root = open(id)
    const reply = answerHeld()
    await startSend(root)
    reply.push('First sentence. Second')
    await vi.waitFor(() => expect(spokenTexts(speech)).toEqual(['First sentence.']))
    await tick()
    return { speech, id, root, reply }
}

describe('T1 and T3: an eligible reply is read while it streams', () => {
    test('T1: the first sentence is spoken while the turn is still streaming', async () => {
        const { root } = await heardFirst()
        expect(lastTurn().state).toBe('streaming')
        expect(byId(root, 'utility-reading-bar')).not.toBeNull()
    })

    test('T3: repeated and empty snapshots add nothing; the spoken texts are the sentences of the finished reply, each once', async () => {
        const { speech, root, reply } = await heardFirst()
        for (const text of ['First sentence. Second', '', 'First sentence. Second sentence. Third', 'First sentence. Second sentence. Third', REPLY]) {
            reply.push(text)
            await pause()
        }
        speech.utterances[0].onend?.()
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(2))
        speech.utterances[1].onend?.()
        await pause()
        // Everything queued was spoken while the stream is still open: the bar stays until the reply finishes.
        expect(byId(root, 'utility-reading-bar')).not.toBeNull()
        reply.close()
        await ended()
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(3))
        speech.utterances[2].onend?.()
        await settle()
        await tick()
        expect(spokenTexts(speech)).toEqual(segmentSpeech(REPLY).map((segment) => segment.text))
        expect(byId(root, 'utility-reading-bar')).toBeNull()
        expect(inFlightKinds()).not.toContain('tts')
    })

    test('T2: with After each reply nothing is spoken until the reply is done, then every sentence once', async () => {
        const speech = installSpeech()
        const id = await assistant('after-reply')
        const root = open(id)
        const reply = answerHeld()
        await startSend(root)
        reply.push('First sentence. Second sentence. Third')
        await pause(600)
        expect(speech.utterances).toHaveLength(0)
        reply.push(REPLY)
        reply.close()
        await ended()
        await speakThrough(speech, 3)
        expect(spokenTexts(speech)).toEqual(SENTENCES)
    })

    test('T4: a stream that ends while the voice is still being prepared is read once, from the start', async () => {
        const speech = installSpeech()
        const id = await assistant()
        const root = open(id)
        const reply = answerHeld()
        let release: () => void = () => {}
        await startSend(root)
        rig.gate = new Promise<void>((resolve) => { release = resolve })
        reply.push(REPLY)
        reply.close()
        await ended()
        expect(speech.utterances).toHaveLength(0)
        rig.gate = null
        release()
        await speakThrough(speech, 3)
        await pause()
        expect(spokenTexts(speech)).toEqual(SENTENCES)
    })
})

const GEMINI_RULE: GeminiReadRule = {
    extractJson: null, jsonSchema: false, streamThoughts: false, saveSignatures: false, signatureSource: 'gem', signatureFormat: LLMFormat.GoogleCloud,
}
/** What a Gemini request shows for a raw reader snapshot. */
const gemini = (content: string, thoughts = '') => geminiDisplayText({ '0': content, '__thoughts': thoughts }, GEMINI_RULE, undefined, '')

describe('T7: a reply whose heard text changed', () => {
    async function gem() {
        DBState.db.taskPresets = [{ ...PRESET, model: 'gem' }]
        const speech = installSpeech()
        const id = await assistant()
        const root = open(id)
        const reply = answerHeld()
        await startSend(root)
        reply.push(gemini('First sentence. Second'))
        await vi.waitFor(() => expect(spokenTexts(speech)).toEqual(['First sentence.']))
        const state = await import('../readAloudState.svelte')
        return { speech, root, reply, state }
    }

    test('seen by a pass before the end: audio stops, the notice is held until the reply is done, and Try again reads it', async () => {
        const { speech, root, reply, state } = await gem()
        reply.push(gemini('First sentence. Second sentence.', 'Late thinking.'))
        await vi.waitFor(() => expect(byId(root, 'utility-reading-bar')).toBeNull())
        expect(speech.cancel).toHaveBeenCalled()
        expect(state.readAloudUi.notice).toBeNull()
        reply.close()
        await ended()
        await vi.waitFor(() => expect(byId(root, 'utility-read-aloud-notice')?.textContent).toContain(t.replyChanged))
        await pause()
        expect(all(root, 'utility-read-aloud-notice')).toHaveLength(1)
        expect(speech.utterances).toHaveLength(1)
        await click(byId(root, 'utility-read-aloud-action'))
        await vi.waitFor(() => expect(speech.utterances.at(-1)?.text).toBe('First sentence. Second sentence.'))
        expect(spokenTexts(speech).join(' ')).not.toContain('Late thinking')
    })

    test('seen only when the reply finishes: audio stops and exactly one notice appears', async () => {
        const { speech, root, reply } = await gem()
        reply.push(gemini('First sentence. Second sentence.', 'Late thinking.'))
        reply.close()
        await ended()
        await vi.waitFor(() => expect(byId(root, 'utility-read-aloud-notice')?.textContent).toContain(t.replyChanged))
        await pause()
        expect(all(root, 'utility-read-aloud-notice')).toHaveLength(1)
        expect(byId(root, 'utility-reading-bar')).toBeNull()
        expect(speech.cancel).toHaveBeenCalled()
        expect(speech.utterances).toHaveLength(1)
    })
})

describe('T8: a reply that does not finish stops its reading', () => {
    async function expectSilence(speech: SpeechRig, root: HTMLElement): Promise<void> {
        await vi.waitFor(() => expect(byId(root, 'utility-reading-bar')).toBeNull())
        expect(speech.cancel).toHaveBeenCalled()
        speech.utterances[0].onend?.()
        await pause()
        await tick()
        expect(spokenTexts(speech)).toEqual(['First sentence.'])
        expect(byId(root, 'utility-read-aloud-notice')).toBeNull()
        expect(inFlightKinds()).not.toContain('tts')
    }

    test('Stop of the generation', async () => {
        const { speech, root } = await heardFirst()
        const stop = Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === language.utility.stop)
        await click(stop)
        await ended('stopped')
        await expectSilence(speech, root)
    })

    test('a stream that fails', async () => {
        const { speech, root, reply } = await heardFirst()
        reply.fail(new Error('the connection dropped'))
        await ended('failed')
        await expectSilence(speech, root)
    })
})

/**
 * Focuses `element` as the keyboard or as a tap would. The test DOM does not answer `:focus-visible` from the focus alone, so the
 * answer is stubbed for that one selector on this element only.
 */
function focusBy(element: HTMLElement, input: 'keyboard' | 'pointer'): void {
    const matches = element.matches.bind(element)
    vi.spyOn(element, 'matches').mockImplementation((selector: string) => selector === ':focus-visible' ? input === 'keyboard' : matches(selector))
    element.focus()
    expect(document.activeElement).toBe(element)
}

describe('T23: a keyboard Stop while the reply streams', () => {
    test('focus goes to the composer', async () => {
        const { root } = await heardFirst()
        const stop = byId(root, 'utility-reading-stop')!
        focusBy(stop, 'keyboard')
        await click(stop)
        expect(document.activeElement).toBe(byId(root, 'utility-input'))
    })
})

describe('a tap on Stop while the reply streams', () => {
    test('a pointer-focused Stop leaves the composer unfocused', async () => {
        const { root } = await heardFirst()
        const stop = byId(root, 'utility-reading-stop')!
        focusBy(stop, 'pointer')
        await click(stop)
        expect(byId(root, 'utility-reading-stop')).toBeNull()
        expect(lastTurn().state).toBe('streaming')
        expect(document.activeElement).not.toBe(byId(root, 'utility-input'))
    })
})

describe('T27: leaving the screen and coming back before the reply ends', () => {
    test('heard: nothing more is read automatically, and Read aloud works', async () => {
        const { speech, reply } = await heardFirst()
        await unmountScreen()
        const root = open(null)
        reply.push(REPLY)
        reply.close()
        await ended()
        await pause()
        expect(spokenTexts(speech)).toEqual(['First sentence.'])
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(speech.utterances.at(-1)?.text).toBe(REPLY))
    })

    test('a server voice still loading its first audio: the reply is read exactly once from the start', async () => {
        const bodies: string[] = []
        vi.stubGlobal('fetch', vi.fn((_url: unknown, init?: RequestInit) => {
            bodies.push(String(init?.body))
            return new Promise<Response>(() => {})
        }))
        const id = await assistant('streaming', 'SA')
        const root = open(id)
        const reply = answerHeld()
        await startSend(root)
        reply.push('First sentence. Second')
        await vi.waitFor(() => expect(bodies).toHaveLength(1))
        await unmountScreen()
        const back = open(null)
        reply.push(REPLY)
        reply.close()
        await ended()
        await vi.waitFor(() => expect(bodies).toHaveLength(2))
        await pause()
        expect(bodies.filter((body) => body.includes('First sentence.'))).toHaveLength(2)
        expect(bodies).toHaveLength(2)
        expect(byId(back, 'utility-reading-bar')).not.toBeNull()
    })

    test('nothing complete before leaving: silent while the screen is closed, read once at the end', async () => {
        const speech = installSpeech()
        const id = await assistant()
        const root = open(id)
        const reply = answerHeld()
        await startSend(root)
        reply.push('First words without an end')
        // The reader has to be polling, or the case would test the preparation instead.
        await pause(900)
        await unmountScreen()
        reply.push('First words without an end. Second sentence. Third')
        await pause(600)
        expect(speech.utterances).toHaveLength(0)
        open(null)
        await pause(600)
        expect(speech.utterances).toHaveLength(0)
        reply.push('First words without an end. Second sentence. Third sentence.')
        reply.close()
        await ended()
        await speakThrough(speech, 3)
        await pause()
        expect(spokenTexts(speech)).toEqual(['First words without an end.', 'Second sentence.', 'Third sentence.'])
    })
})

describe('T29: a finished reply whose write was refused', () => {
    test.each(['streaming', 'after-reply'] as const)('%s: it is read to its end, once', async (mode) => {
        const speech = installSpeech()
        const id = await assistant(mode)
        const root = open(id)
        const reply = answerHeld()
        await startSend(root)
        reply.push('First sentence. Second')
        if (mode === 'streaming') await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        rig.refuseSettledWrite = true
        reply.push(REPLY)
        reply.close()
        await ended()
        expect(rig.refusedWrites).toBe(1)
        await speakThrough(speech, 3)
        expect(spokenTexts(speech)).toEqual(SENTENCES)
    })
})

describe('T30: a device voice and a hidden page', () => {
    /** The speech fakes behind the app's host, which refuses to speak while the page is hidden. */
    function hostSpeech(): void {
        rig.androidHost = {
            get synth() { return globalThis.speechSynthesis },
            get Utterance() { return globalThis.SpeechSynthesisUtterance },
            hidden: () => document.visibilityState === 'hidden',
        }
    }

    function visibility() {
        hostSpeech()
        const state = { value: 'visible' as DocumentVisibilityState }
        vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state.value)
        return (value: DocumentVisibilityState) => {
            state.value = value
            document.dispatchEvent(new Event('visibilitychange'))
        }
    }

    test('hidden and shown again while waiting for text: the next sentence is spoken', async () => {
        const set = visibility()
        const { speech, reply } = await heardFirst()
        speech.utterances[0].onend?.()
        await settle()
        set('hidden')
        await pause()
        set('visible')
        reply.push('First sentence. Second sentence. Third')
        await vi.waitFor(() => expect(spokenTexts(speech)).toEqual(['First sentence.', 'Second sentence.']))
    })

    test('a sentence arriving while hidden stops the reading with no notice, and nothing is read at the end', async () => {
        const set = visibility()
        const { speech, root, reply } = await heardFirst()
        speech.utterances[0].onend?.()
        await settle()
        set('hidden')
        reply.push('First sentence. Second sentence. Third')
        await vi.waitFor(() => expect(byId(root, 'utility-reading-bar')).toBeNull())
        set('visible')
        reply.push(REPLY)
        reply.close()
        await ended()
        await pause()
        expect(spokenTexts(speech)).toEqual(['First sentence.'])
        expect(byId(root, 'utility-read-aloud-notice')).toBeNull()
    })
})

describe('A12b: a device utterance that fails after it was handed to playback', () => {
    test('the held failure notice appears when the reply is done, and nothing is read again', async () => {
        const { speech, root, reply } = await heardFirst()
        speech.utterances[0].onerror?.({ error: 'synthesis-failed' })
        await vi.waitFor(() => expect(byId(root, 'utility-reading-bar')).toBeNull())
        expect(byId(root, 'utility-read-aloud-notice')).toBeNull()
        reply.push(REPLY)
        reply.close()
        await ended()
        await vi.waitFor(() => expect(byId(root, 'utility-read-aloud-notice')).not.toBeNull())
        await pause()
        expect(spokenTexts(speech)).toEqual(['First sentence.'])
        expect(all(root, 'utility-read-aloud-notice')).toHaveLength(1)
    })
})
