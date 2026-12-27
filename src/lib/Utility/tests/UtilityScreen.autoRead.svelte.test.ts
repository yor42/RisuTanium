// @vitest-environment jsdom

/**
 * After reply reading on the Utility screen (#2372 stage D3): a finished Hybrid reply of an assistant whose voice is set to After
 * reply is read sentence by sentence without a click; every stop path ends it; manual and automatic readings supersede each
 * other; a failure shows one notice under the reply; nothing speaks on mount, for another binding level, in Utility mode, or
 * after the screen is left. T1, T3-T6, T19, T23 and T26 are regression reproducers (the base never speaks on its own); T7 is a
 * compatibility guard that passes before and after.
 *
 * REAL: the screen, the conversation engine, the voice store writers over a memory byte store, the speech player, the manual
 * reader, the adapter registry. MOCKED: `stores.svelte` (a `$state` DBState), the byte store module, the model request, the
 * speech and audio globals, `tts` and `openManager`.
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
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: rig.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertError: vi.fn(), alertToast: vi.fn() }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return { LLMFormat: types.LLMFormat, getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }), isResolvedModelId: () => true }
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
import { DBState } from 'src/ts/stores.svelte'
import UtilityScreen from '../UtilityScreen.svelte'

const t = language.utility.voice
const PRESET = { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Speak like a pirate.' }
const REPLY = 'First sentence. Second sentence.'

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

/** Sends `text` through the composer and waits until the run has ended. */
async function send(root: HTMLElement, text: string): Promise<void> {
    const input = byId(root, 'utility-input') as HTMLTextAreaElement
    input.value = text
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    const button = Array.from(root.querySelectorAll('button')).find((candidate) => candidate.textContent?.trim() === language.utility.send)
    expect(button).toBeTruthy()
    button!.click()
    flushSync()
    await vi.waitFor(() => expect(utilityConversation.turns.some((turn) => turn.role === 'assistant' && turn.state === 'done')).toBe(true))
    await vi.waitFor(() => expect(utilityConversation.runId).toBeNull())
    await tick()
}

async function afterReplyAssistant(profileId = 'V'): Promise<string> {
    await seedVoices()
    const id = makeAssistant('Xena')
    await setBinding(id, { selection: 'profile', profileId, mode: 'after-reply' })
    return id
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
        visibleModes: ['rp', 'hybrid', 'utility'],
        hideUnusedModes: false,
    } as never
    localStorage.clear()
    store = createMemoryByteStore()
    rig.store = store
    rig.gate = null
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
    setConversationHooks(null)
    resetConversationWriter()
    localStorage.clear()
    vi.unstubAllGlobals()
    delete (globalThis as { speechSynthesis?: unknown }).speechSynthesis
    vi.restoreAllMocks()
})

describe('T1: a finished reply is read sentence by sentence without a click', () => {
    test('the first sentence is the first utterance and the second waits for it to end; no utterance carries the whole reply', async () => {
        const speech = installSpeech()
        const id = await afterReplyAssistant()
        const root = open(id)
        await send(root, 'Hello')
        await vi.waitFor(() => expect(speech.utterances.map((utterance) => utterance.text)).toEqual(['First sentence.']))
        await tick()
        expect(byId(root, 'utility-reading-bar')).not.toBeNull()
        speech.utterances[0].onend?.()
        await vi.waitFor(() => expect(speech.utterances.map((utterance) => utterance.text)).toEqual(['First sentence.', 'Second sentence.']))
        speech.utterances[1].onend?.()
        await vi.waitFor(() => expect(byId(root, 'utility-reading-bar')).toBeNull())
        expect(speech.utterances.some((utterance) => utterance.text === REPLY)).toBe(false)
    })
})

describe('T2: Continue after a capped reply reads the resumed reply', () => {
    test('the resumed reply is read from its first sentence', async () => {
        const speech = installSpeech()
        const id = await afterReplyAssistant()
        const root = open(id)
        utilityConversation.turns = [
            { role: 'user', content: 'Hello' },
            { role: 'assistant', content: '', state: 'failed', error: 'cap', capped: 'rounds' },
        ]
        utilityConversation.turnMeta = [{ id: 'u1', at: 1 }, { id: 'a1', at: 2 }]
        await tick()
        await click(byId(root, 'utility-continue'))
        await vi.waitFor(() => expect(speech.utterances.map((utterance) => utterance.text)).toEqual(['First sentence.']))
    })
})

describe('T3: every stop path ends the automatic reading', () => {
    async function playing(): Promise<{ root: HTMLElement, speech: SpeechRig }> {
        const speech = installSpeech()
        const id = await afterReplyAssistant()
        const root = open(id)
        await send(root, 'Hello')
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        expect(byId(root, 'utility-reading-stop')).not.toBeNull()
        return { root, speech }
    }

    test('the bar\'s Stop ends it and leaves no speech token', async () => {
        const { root, speech } = await playing()
        await click(byId(root, 'utility-reading-stop'))
        expect(byId(root, 'utility-reading-bar')).toBeNull()
        expect(speech.cancel).toHaveBeenCalled()
        expect(inFlightKinds()).not.toContain('tts')
    })

    test('the reply\'s own Stop ends it', async () => {
        const { root } = await playing()
        await click(byId(root, 'utility-read-aloud-stop'))
        expect(byId(root, 'utility-reading-bar')).toBeNull()
        expect(inFlightKinds()).not.toContain('tts')
    })

    test('Stop all speech runs the stop-everything function and ends it', async () => {
        const { root } = await playing()
        await click(byId(root, 'utility-reading-stop-all'))
        expect(rig.stopTTS).toHaveBeenCalledTimes(1)
        expect(byId(root, 'utility-reading-bar')).toBeNull()
        expect(inFlightKinds()).not.toContain('tts')
    })
})

describe('T4: a manual and an automatic reading supersede each other', () => {
    test('a manual click on an earlier reply replaces the automatic reading, and the next reply\'s automatic reading replaces the manual one', async () => {
        const speech = installSpeech()
        const id = await afterReplyAssistant()
        const root = open(id)
        await send(root, 'Hello')
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await click(byId(root, 'utility-reading-stop'))
        await send(root, 'Again')
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(2))
        await tick()
        expect(all(root, 'utility-reading-bar')).toHaveLength(1)
        await click(all(root, 'utility-read-aloud')[0])
        await vi.waitFor(() => expect(speech.utterances.at(-1)?.text).toBe(REPLY))
        await tick()
        expect(all(root, 'utility-reading-bar')).toHaveLength(1)
        expect(currentManualReading()).not.toBeNull()
        // The automatic session is ended, not left to advance when its utterance ends.
        const spoken = speech.utterances.length
        speech.utterances[1].onend?.()
        await settle()
        expect(speech.utterances).toHaveLength(spoken)
        await send(root, 'Third')
        await vi.waitFor(() => expect(speech.utterances.length).toBeGreaterThan(spoken))
        expect(speech.utterances.at(-1)?.text).toBe('First sentence.')
        await tick()
        expect(all(root, 'utility-reading-bar')).toHaveLength(1)
        expect(currentManualReading()).toBeNull()
    })
})

describe('T5: a failure shows one notice under the reply', () => {
    test('a server voice whose audio cannot play shows the playback notice once', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'audio/mpeg' } })))
        stubAudioContext()
        const id = await afterReplyAssistant('SA')
        const root = open(id)
        await send(root, 'Hello')
        await vi.waitFor(() => expect(byId(root, 'utility-read-aloud-notice')?.textContent).toContain(t.failPlayback))
        await tick()
        expect(all(root, 'utility-read-aloud-notice')).toHaveLength(1)
        expect(byId(root, 'utility-reading-bar')).toBeNull()
    })

    test('a voice removed since it was set shows the repair notice and speaks nothing', async () => {
        const speech = installSpeech()
        const id = await afterReplyAssistant()
        const root = open(id)
        const state = await import('../readAloudState.svelte')
        await import('src/ts/process/utility/speech/voiceStore').then((voice) => voice.removeProfile('V'))
        await send(root, 'Hello')
        await vi.waitFor(() => expect(state.readAloudUi.notice).not.toBeNull())
        await tick()
        expect(all(root, 'utility-read-aloud-notice')).toHaveLength(1)
        expect(speech.utterances).toHaveLength(0)
    })
})

describe('T6: leaving the conversation ends the reading; a refused send stops nothing', () => {
    test('New conversation stops the playing reply', async () => {
        const speech = installSpeech()
        const id = await afterReplyAssistant()
        const root = open(id)
        await send(root, 'Hello')
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        expect(byId(root, 'utility-reading-stop')).not.toBeNull()
        const fresh = Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === language.utility.newConversation)
        await click(fresh)
        await vi.waitFor(() => expect(utilityConversation.turns).toHaveLength(0))
        await tick()
        expect(byId(root, 'utility-reading-bar')).toBeNull()
        expect(speech.cancel).toHaveBeenCalled()
    })

    test('a send with nothing typed is refused and leaves the reading playing', async () => {
        const speech = installSpeech()
        const id = await afterReplyAssistant()
        const root = open(id)
        await send(root, 'Hello')
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        const button = Array.from(root.querySelectorAll('button')).find((candidate) => candidate.textContent?.trim() === language.utility.send)
        button?.click()
        await tick()
        expect(byId(root, 'utility-reading-bar')).not.toBeNull()
        expect(speech.cancel).not.toHaveBeenCalled()
    })
})

describe('T7: nothing is read unasked', () => {
    test.each([
        ['a manual binding', { selection: 'profile' as const, profileId: 'V', mode: 'manual' as const }],
        ['an off binding', { selection: 'profile' as const, profileId: 'V', mode: 'off' as const }],
        ['no binding', null],
    ])('%s: a finished reply is not read and shows no notice', async (_name, binding) => {
        const speech = installSpeech()
        await seedVoices()
        const id = makeAssistant('Xena')
        if (binding !== null) await setBinding(id, binding)
        const root = open(id)
        await send(root, 'Hello')
        await settle()
        await tick()
        expect(speech.utterances).toHaveLength(0)
        expect(byId(root, 'utility-reading-bar')).toBeNull()
        expect(byId(root, 'utility-read-aloud-notice')).toBeNull()
    })

    test('Utility mode and a screen mounted on an existing reply read nothing', async () => {
        const speech = installSpeech()
        const id = await afterReplyAssistant()
        utilityConversation.mode = 'hybrid'
        expect(setUtilityAssistant(id)).toBe(true)
        utilityConversation.turns = [{ role: 'user', content: 'Hi' }, { role: 'assistant', content: REPLY, state: 'done' }]
        const history = open(null)
        await settle()
        expect(speech.utterances).toHaveLength(0)
        await unmount(mounted[0].instance as never)
        mounted[0].target.remove()
        mounted.splice(0)
        await newUtilityConversation(async () => true)
        const root = open(null, 'utility')
        await send(root, 'Hello')
        await settle()
        expect(speech.utterances).toHaveLength(0)
        expect(byId(history, 'utility-reading-bar')).toBeNull()
    })
})

describe('T19: a change of the voice or the assistant ends the reading', () => {
    test('turning After reply off while the reply plays stops it', async () => {
        const speech = installSpeech()
        const id = await afterReplyAssistant()
        const root = open(id)
        await send(root, 'Hello')
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        expect(byId(root, 'utility-reading-bar')).not.toBeNull()
        await setBinding(id, { selection: 'profile', profileId: 'V', mode: 'off' })
        await tick()
        expect(byId(root, 'utility-reading-bar')).toBeNull()
        expect(speech.cancel).toHaveBeenCalled()
    })
})

describe('T23: leaving the screen while a start is preparing', () => {
    /** The model's answer holds the voice file read, so the automatic start waits there after the reply is done. */
    async function held(): Promise<{ root: HTMLElement, speech: SpeechRig, release: () => void }> {
        const speech = installSpeech()
        const id = await afterReplyAssistant()
        const root = open(id)
        let release: () => void = () => {}
        rig.request.mockImplementation(async () => {
            rig.gate = new Promise<void>((resolve) => { release = resolve })
            return { type: 'success', result: REPLY }
        })
        await send(root, 'Hello')
        return { root, speech, release: () => { rig.gate = null; release() } }
    }

    test('control: without leaving, the reply is read once the voice file read is released', async () => {
        const { speech, release } = await held()
        expect(speech.utterances).toHaveLength(0)
        release()
        await vi.waitFor(() => expect(speech.utterances.map((utterance) => utterance.text)).toEqual(['First sentence.']))
    })

    test('unmounting first: no utterance, no notice and no speech token after the release', async () => {
        const { root, speech, release } = await held()
        await unmount(mounted[0].instance as never)
        mounted[0].target.remove()
        mounted.splice(0)
        release()
        await settle()
        await tick()
        expect(speech.utterances).toHaveLength(0)
        expect(byId(root, 'utility-read-aloud-notice')).toBeNull()
        expect(inFlightKinds()).not.toContain('tts')
    })
})

describe('T26: an automatic start clears a stale notice from an earlier reply', () => {
    test('the notice of a failed reading on the first reply is gone when the next reply is read automatically', async () => {
        const speech = installSpeech()
        const id = await afterReplyAssistant()
        const root = open(id)
        await send(root, 'Hello')
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        speech.utterances[0].onerror?.({ error: 'synthesis-failed' })
        await vi.waitFor(() => expect(byId(root, 'utility-read-aloud-notice')).not.toBeNull())
        const spoken = speech.utterances.length
        await send(root, 'Again')
        await vi.waitFor(() => expect(speech.utterances.length).toBeGreaterThan(spoken))
        await tick()
        expect(byId(root, 'utility-read-aloud-notice')).toBeNull()
    })
})

describe('a minimized window is not the tray', () => {
    test('a page that turns hidden without the tray goes on reading', async () => {
        const speech = installSpeech()
        const id = await afterReplyAssistant()
        const root = open(id)
        await send(root, 'Hello')
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))

        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
        document.dispatchEvent(new Event('visibilitychange'))
        await tick()
        speech.utterances[0].onend?.()

        await vi.waitFor(() => expect(speech.utterances).toHaveLength(2))
    })
})
