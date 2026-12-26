// @vitest-environment jsdom

/**
 * A device voice this browser lacks, on a Node-served Utility screen (#2984): the notice under the reply offers this device's
 * voices, the choice stays in this browser and reads that reply, and it covers automatic and early reading. T24 and the first
 * case of T25 are regression reproducers; the rest is new behaviour.
 *
 * REAL: the screen, the conversation engine, the voice store writers over a memory byte store, the speech player, the early and
 * manual readers, the adapter registry. MOCKED: `stores.svelte` (a `$state` DBState), the byte store module, the model request
 * and the model entry, the node-server flag, the speech globals, `tts` and `openManager`.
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
    return { popUpEditorStore, disableHighlight: writable(true), DBState: state, settingsOpen: writable(false), alertStore: writable({ type: 'none', msg: '' }), selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/globalApi.svelte'), async (importOriginal) => ({ ...(await importOriginal()), downloadFile: vi.fn() }) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock('src/ts/platform', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/platform')>()), isNodeServer: true }))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: rig.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertError: vi.fn(), alertToast: vi.fn() }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return { LLMFormat: types.LLMFormat, getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible, provider: types.LLMProvider.OpenAI }), isResolvedModelId: () => true }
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
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => 'tauri',
    }
})

import { language } from 'src/lang'
import { resetBackHandlersForTests } from 'src/ts/backHandlers'
import { resetAssistantDeleteSteps } from 'src/ts/process/utility/assistants/assistantLifecycle'
import { createAssistant } from 'src/ts/process/utility/assistants/assistantStore'
import { resetConversationWriter, setConversationHooks } from 'src/ts/process/utility/conversations/conversationStore'
import { resetManualReaderForTests } from 'src/ts/process/utility/speech/manualReader'
import { resetSpeechPlayerForTest } from 'src/ts/process/utility/speech/player'
import { resetVoiceEventsForTests } from 'src/ts/process/utility/speech/voiceEvents'
import { resetVoiceStoreForTests, setBinding, upsertConnection, upsertProfile } from 'src/ts/process/utility/speech/voiceStore'
import { VOICE_STORE_KEY } from 'src/ts/process/utility/speech/voiceTypes'
import {
    newUtilityConversation, resetSpeechEventsForTests, setUtilityAssistant, utilityConversation, utilitySelection,
} from 'src/ts/process/utility/utilityConversation.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { setBuiltinToolsEnabled } from 'src/ts/process/utility/builtinToolsPref.svelte'
import { DBState } from 'src/ts/stores.svelte'
import UtilityScreen from '../UtilityScreen.svelte'

const t = language.utility.voice
const KEY = 'risutanium.speech.browserVoices.v1'
const PRESET = { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Speak like a pirate.' }
const REPLY = 'First reply here.'
const SECOND = 'Second reply here.'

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
const pause = () => new Promise((resolve) => setTimeout(resolve, 400))
async function click(element: HTMLElement | null | undefined): Promise<void> {
    expect(element).toBeTruthy()
    element!.click()
    await tick()
}
async function choose(element: HTMLElement | null, value: string): Promise<void> {
    expect(element).toBeTruthy()
    const select = element as HTMLSelectElement
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await tick()
}

interface Utterance { text: string, voice: { name: string } | null, onend: (() => void) | null, onerror: ((event: { error?: string }) => void) | null }

function installSpeech(): { utterances: Utterance[] } {
    const utterances: Utterance[] = []
    class FakeUtterance implements Utterance {
        voice = null
        lang = ''
        rate = 1
        pitch = 1
        onend: (() => void) | null = null
        onerror: ((event: { error?: string }) => void) | null = null
        constructor(public text: string) {}
    }
    const voices = [
        { name: 'Sam', voiceURI: 'Sam', lang: 'en-US' }, { name: 'Kim', voiceURI: 'Kim', lang: 'ko-KR' },
        { name: 'Cloud', voiceURI: 'Cloud', lang: 'en-US', localService: false },
    ]
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance)
    const synth = { getVoices: () => voices, speak: (utterance: Utterance) => { utterances.push(utterance) }, cancel: vi.fn() }
    Object.defineProperty(globalThis, 'speechSynthesis', { configurable: true, get: () => synth })
    return { utterances }
}

async function assistant(mode: 'manual' | 'after-reply' | 'streaming'): Promise<string> {
    await upsertConnection('dev', { adapter: 'device-speech', label: 'This device' })
    await upsertProfile('V', { connectionId: 'dev', label: 'Device voice', voice: 'Alex' })
    const made = createAssistant({ presetId: 'p1', name: 'Xena' })
    expect(made.ok).toBe(true)
    const id = (made as { id: string }).id
    await setBinding(id, { selection: 'profile', profileId: 'V', mode })
    return id
}

function open(assistantId: string): HTMLElement {
    utilityConversation.mode = 'hybrid'
    expect(setUtilityAssistant(assistantId)).toBe(true)
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(UtilityScreen as never, { target, props: {} }), target })
    flushSync()
    return target
}

function typeAndSend(root: HTMLElement, text: string): void {
    const input = byId(root, 'utility-input') as HTMLTextAreaElement
    input.value = text
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    const button = Array.from(root.querySelectorAll('button')).find((candidate) => candidate.textContent?.trim() === language.utility.send)
    expect(button).toBeTruthy()
    button!.click()
    flushSync()
}

const done = async (turns: number): Promise<void> => {
    await vi.waitFor(() => expect(utilityConversation.turns.filter((turn) => turn.role === 'assistant' && turn.state === 'done')).toHaveLength(turns))
    await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
    await tick()
}

/** The reply elements of the page, in order. */
const replies = (root: ParentNode) => all(root, 'utility-read-aloud-turn')
const pickers = (root: ParentNode) => Array.from(root.querySelectorAll<HTMLElement>('[data-testid="utility-read-aloud-turn"] select'))
const pickerSelect = async (reply: HTMLElement): Promise<HTMLSelectElement> => {
    await vi.waitFor(() => expect(reply.querySelector('select option[value="voice:Sam"]')).not.toBeNull())
    return reply.querySelector('select')!
}
const useButton = (reply: HTMLElement) => byId(reply, 'browser-voice-use') as HTMLButtonElement
const idle = (reply: HTMLElement) => useButton(reply).getAttribute('aria-disabled')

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
    rig.openManager.mockClear()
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

describe('T24: the notice under a reply offers a voice for this browser', () => {
    test('a change of the select speaks nothing; the button keeps the choice, reads that reply with it and returns focus to the reply', async () => {
        const speech = installSpeech()
        const root = open(await assistant('manual'))
        typeAndSend(root, 'Hello')
        await done(1)
        const reply = replies(root)[0]
        await click(byId(reply, 'utility-read-aloud'))
        await vi.waitFor(() => expect(byId(reply, 'utility-read-aloud-notice')?.textContent).toBeTruthy())
        await settle()
        await tick()
        expect(reply.querySelector('select')).toBeTruthy()

        const select = await pickerSelect(reply)
        expect(reply.textContent).toContain(t.failVoiceNotHere)
        expect(reply.textContent).toContain(t.browserVoiceHelp)
        expect(byId(reply, 'utility-read-aloud-action')).toBeNull()
        expect(select.getAttribute('aria-label')).toBe(t.browserVoice)
        expect(select.value).toBe('')
        expect(select.querySelector('option[value="voice:Cloud"]')).toBeNull()
        expect(idle(reply)).toBe('true')
        await click(useButton(reply))
        expect(localStorage.getItem(KEY)).toBeNull()

        const writes = store.writes.filter((key) => key === VOICE_STORE_KEY).length
        await choose(select, 'voice:Sam')
        await settle()
        expect(speech.utterances).toHaveLength(0)
        // A started reading would remove the notice and its picker, even one that ends without a sound.
        expect(select.isConnected).toBe(true)
        expect(localStorage.getItem(KEY)).toBeNull()
        expect(idle(reply)).toBe('false')

        useButton(reply).focus()
        await click(useButton(reply))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        expect(speech.utterances[0].text).toBe(REPLY)
        expect(speech.utterances[0].voice?.name).toBe('Sam')
        expect(document.activeElement).toBe(reply.querySelector('[data-read-aloud-turn]'))
        expect(pickers(root)).toHaveLength(0)
        expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ v: 1, voices: [{ for: 'Alex', use: 'Sam' }] })
        expect(store.writes.filter((key) => key === VOICE_STORE_KEY)).toHaveLength(writes)

        // Remembered after the page's reading state is gone.
        speech.utterances[0].onend?.()
        await settle()
        await tick()
        await click(byId(reply, 'utility-read-aloud'))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(2))
        expect(speech.utterances[1].voice?.name).toBe('Sam')
    })
})

describe('T25: automatic and early reading', () => {
    test('After each reply speaks with a stored choice and shows no notice', async () => {
        localStorage.setItem(KEY, '{"v":1,"voices":[{"for":"Alex","use":"Sam"}]}')
        const speech = installSpeech()
        const root = open(await assistant('after-reply'))
        typeAndSend(root, 'Hello')
        await done(1)
        await vi.waitFor(() => expect(speech.utterances.map((utterance) => utterance.text)).toEqual([REPLY]))
        expect(speech.utterances[0].voice?.name).toBe('Sam')
        expect(byId(root, 'utility-read-aloud-notice')).toBeNull()
    })

    test('As the reply is written speaks early with a stored choice and shows no notice', async () => {
        localStorage.setItem(KEY, '{"v":1,"voices":[{"for":"Alex","use":"Sam"}]}')
        const speech = installSpeech()
        const root = open(await assistant('streaming'))
        let controller!: ReadableStreamDefaultController<Record<string, string>>
        const stream = new ReadableStream<Record<string, string>>({ start(c) { controller = c } })
        rig.request.mockResolvedValue({ type: 'streaming', result: stream })
        typeAndSend(root, 'Hello')
        await vi.waitFor(() => expect(utilityConversation.turns.at(-1)).toMatchObject({ role: 'assistant', state: 'streaming' }))
        controller.enqueue({ '0': 'First sentence. Second' })
        await vi.waitFor(() => expect(speech.utterances.map((utterance) => utterance.text)).toEqual(['First sentence.']))
        expect(speech.utterances[0].voice?.name).toBe('Sam')
        expect(utilityConversation.turns.at(-1)!.state).toBe('streaming')
        controller.close()
        await done(1)
        expect(byId(root, 'utility-read-aloud-notice')).toBeNull()
    })

    test('without a choice two finished replies leave one picker, under the second, and nothing is spoken', async () => {
        const speech = installSpeech()
        const root = open(await assistant('after-reply'))
        typeAndSend(root, 'Hello')
        await done(1)
        await vi.waitFor(() => expect(pickers(root)).toHaveLength(1))
        typeAndSend(root, 'Again')
        await done(2)
        await vi.waitFor(() => expect(replies(root)[1].querySelector('select')).not.toBeNull())
        expect(pickers(root)).toHaveLength(1)
        expect(speech.utterances).toHaveLength(0)
    })

    test('early without a choice: the earlier picker goes at the first sentence and one appears under the finished reply', async () => {
        const speech = installSpeech()
        const root = open(await assistant('streaming'))
        typeAndSend(root, 'Hello')
        await done(1)
        await vi.waitFor(() => expect(pickers(root)).toHaveLength(1))
        let controller!: ReadableStreamDefaultController<Record<string, string>>
        const stream = new ReadableStream<Record<string, string>>({ start(c) { controller = c } })
        rig.request.mockResolvedValue({ type: 'streaming', result: stream })
        typeAndSend(root, 'Again')
        await vi.waitFor(() => expect(utilityConversation.turns.at(-1)).toMatchObject({ role: 'assistant', state: 'streaming' }))
        controller.enqueue({ '0': 'Third sentence. Fourth' })
        await pause()
        await tick()
        expect(pickers(root)).toHaveLength(0)
        expect(speech.utterances).toHaveLength(0)
        controller.close()
        await done(2)
        await vi.waitFor(() => expect(replies(root)[1].querySelector('select')).not.toBeNull())
        expect(pickers(root)).toHaveLength(1)
        expect(speech.utterances).toHaveLength(0)
    })
})

describe('T26: a pick that is not saved survives the next reply', () => {
    test('the picker moves under the newer reply with the pick made, and focus goes to the earlier reply\'s button', async () => {
        const speech = installSpeech()
        const root = open(await assistant('after-reply'))
        typeAndSend(root, 'Hello')
        await done(1)
        await vi.waitFor(() => expect(pickers(root)).toHaveLength(1))
        let release!: () => void
        rig.request.mockImplementation(() => new Promise((resolve) => { release = () => resolve({ type: 'success', result: SECOND }) }))
        typeAndSend(root, 'Again')
        await vi.waitFor(() => expect(rig.request).toHaveBeenCalledTimes(2))
        const first = replies(root)[0]
        const select = await pickerSelect(first)
        select.focus()
        await choose(select, 'voice:Sam')
        expect(document.activeElement).toBe(select)
        release()
        await done(2)
        const second = replies(root)[1]
        await vi.waitFor(() => expect(second.querySelector('select option[value="voice:Sam"]')).not.toBeNull())
        await tick()
        expect(pickers(root)).toHaveLength(1)
        expect(second.querySelector('select')!.value).toBe('voice:Sam')
        expect(idle(second)).toBe('false')
        expect(document.activeElement).toBe(first.querySelector('[data-read-aloud-turn]'))
        expect(speech.utterances).toHaveLength(0)

        await click(useButton(second))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        expect(speech.utterances[0].text).toBe(SECOND)
        speech.utterances[0].onend?.()
        await settle()
        expect(speech.utterances).toHaveLength(1)
    })
})
