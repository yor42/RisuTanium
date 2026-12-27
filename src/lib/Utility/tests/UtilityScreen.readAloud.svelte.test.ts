// @vitest-environment jsdom

/**
 * Read aloud on finished Hybrid replies in the Utility screen (#2369 stage C): the button exists only on a done, non-empty
 * assistant turn in Hybrid; nothing reads without a click; the reading belongs to its conversation, assistant and mode; the
 * reading bar offers owner Stop and Stop all speech; failure and repair copy; the projected text. All are regression
 * reproducers of new components (the controls are absent on the base), except the never-autoplay and
 * no-retry-on-focus assertions, which pass on the base too (they guard the new button).
 *
 * REAL: the screen, the conversation engine, the voice store writers over a memory byte store (fixtures come from the real
 * writers), the manual reader, the adapter registry, the real transport selection and browser transport (clip flows).
 * MOCKED: `stores.svelte` (a `$state` DBState), the byte store module, `fetch`, the speech and audio globals, `tts` (the
 * injected stop-everything function), and `openManager` (a spy).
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
    channel: false,
    openSpeechSettings: vi.fn(async () => true),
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
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: vi.fn() }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertError: vi.fn(), alertToast: vi.fn() }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return { LLMFormat: types.LLMFormat, getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }) }
})
vi.mock('../../UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))
vi.mock('src/ts/process/tts', () => ({ stopTTS: rig.stopTTS }))
vi.mock('src/ts/android/ttsBridge', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/android/ttsBridge')>()),
    canOpenSpeechSettings: () => rig.channel,
    openSpeechSettings: rig.openSpeechSettings,
}))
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
import { resetAssistantDeleteSteps } from 'src/ts/process/utility/assistants/assistantLifecycle'
import { createAssistant } from 'src/ts/process/utility/assistants/assistantStore'
import { resetConversationWriter, setConversationHooks } from 'src/ts/process/utility/conversations/conversationStore'
import { resetManualReaderForTests } from 'src/ts/process/utility/speech/manualReader'
import { resetVoiceEventsForTests } from 'src/ts/process/utility/speech/voiceEvents'
import { resetVoiceStoreForTests, setBinding, upsertConnection, upsertProfile } from 'src/ts/process/utility/speech/voiceStore'
import { VOICE_STORE_KEY } from 'src/ts/process/utility/speech/voiceTypes'
import { newUtilityConversation, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import UtilityScreen from '../UtilityScreen.svelte'

const t = language.utility.voice
const PRESET = { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Speak like a pirate.' }
const ORIGIN_A = 'http://192.168.1.21:8880'
const ORIGIN_B = 'http://192.168.1.20:8880'

// Loaded dynamically so that the suite also runs against a base that lacks the module, and then fails at its assertions.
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
async function click(element: HTMLElement | null | undefined): Promise<void> {
    expect(element).toBeTruthy()
    element!.click()
    await tick()
}
const voiceReads = () => store.reads.filter((key) => key === VOICE_STORE_KEY).length

interface Utterance { text: string, onend: (() => void) | null, onerror: ((event: { error?: string }) => void) | null }
interface SpeechRig { utterances: Utterance[], constructed: { count: number }, cancel: ReturnType<typeof vi.fn>, getterReads: { count: number } }

/** A speechSynthesis whose every read is counted, so a path that never reaches the engine shows 0 reads. */
function installSpeech(options: { engine: boolean } = { engine: true }): SpeechRig {
    const utterances: Utterance[] = []
    const constructed = { count: 0 }
    const getterReads = { count: 0 }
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
            constructed.count += 1
        }
    }
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance)
    if (options.engine) {
        const synth = { getVoices: () => [], speak: (utterance: Utterance) => { utterances.push(utterance) }, cancel }
        Object.defineProperty(globalThis, 'speechSynthesis', { configurable: true, get: () => { getterReads.count += 1; return synth } })
    }
    return { utterances, constructed, cancel, getterReads }
}

function stubAudioContext(): { count: number } {
    const made = { count: 0 }
    vi.stubGlobal('AudioContext', class {
        constructor() {
            made.count += 1
            throw new Error('no audio here')
        }
    })
    return made
}

const SERVER_A = { baseUrl: `${ORIGIN_A}/v1`, model: 'tts-1', format: 'mp3', allowPrivate: true }
const SERVER_B = { baseUrl: `${ORIGIN_B}/v1`, model: 'tts-1', format: 'mp3', allowPrivate: false }

async function seedVoices(): Promise<void> {
    await upsertConnection('dev', { adapter: 'device-speech', label: 'This device' })
    await upsertConnection('srvA', { adapter: 'openai-speech', label: 'Home A', settings: SERVER_A })
    await upsertConnection('srvB', { adapter: 'openai-speech', label: 'Home B', settings: SERVER_B })
    await upsertProfile('V', { connectionId: 'dev', label: 'Device voice' })
    await upsertProfile('S', { connectionId: 'srvB', label: 'Server voice', voice: 'nova' })
    await upsertProfile('SA', { connectionId: 'srvA', label: 'Server A voice', voice: 'nova' })
}

function makeAssistant(name: string): string {
    const made = createAssistant({ presetId: 'p1', name })
    expect(made.ok).toBe(true)
    return (made as { id: string }).id
}

const REPLY = 'First sentence. Second sentence.'

/** Opens the screen on a Hybrid conversation bound to `assistantId` with the given turns. */
function open(assistantId: string | null, replies: Array<{ content: string, state?: 'done' | 'streaming' | 'stopped' | 'failed' }> = [{ content: REPLY, state: 'done' }], mode: 'hybrid' | 'utility' = 'hybrid'): HTMLElement {
    utilityConversation.mode = mode
    utilityConversation.assistantId = assistantId
    utilityConversation.turns = [
        { role: 'user', content: 'Hello' },
        ...replies.map((reply) => ({ role: 'assistant' as const, content: reply.content, state: reply.state ?? 'done' })),
    ]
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
        visibleModes: ['rp', 'hybrid', 'utility'],
        hideUnusedModes: false,
    } as never
    localStorage.clear()
    store = createMemoryByteStore()
    rig.store = store
    rig.gate = null
    rig.openManager.mockClear()
    rig.stopTTS.mockClear()
    rig.channel = false
    rig.openSpeechSettings.mockClear()
    resetVoiceStoreForTests()
    resetVoiceEventsForTests()
    resetManualReaderForTests()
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

describe('T-U2: the button, and no speech without a click', () => {
    test('only a done, non-empty assistant reply in Hybrid carries Read aloud; Utility mode and an unbound screen carry none', async () => {
        await seedVoices()
        const id = makeAssistant('Xena')
        const root = open(id, [
            { content: 'Finished reply.', state: 'done' },
            { content: 'Streaming reply', state: 'streaming' },
            { content: 'Stopped reply', state: 'stopped' },
            { content: 'Failed reply', state: 'failed' },
            { content: '   ', state: 'done' },
        ])
        expect(all(root, 'utility-read-aloud')).toHaveLength(1)
        await unmount(mounted[0].instance as never)
        mounted[0].target.remove()
        mounted.splice(0)
        expect(all(open(id, [{ content: 'Finished reply.', state: 'done' }], 'utility'), 'utility-read-aloud')).toHaveLength(0)
        expect(all(open(null), 'utility-read-aloud')).toHaveLength(0)
    })

    test('mount, history, focus, visibility and audio state changes read nothing and touch no voice file; one click reads once', async () => {
        const speech = installSpeech()
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = open(id)
        await tick()
        window.dispatchEvent(new Event('focus'))
        document.dispatchEvent(new Event('visibilitychange'))
        document.dispatchEvent(new Event('statechange'))
        await tick()
        store.reads.length = 0
        expect(speech.utterances).toHaveLength(0)
        expect(speech.constructed.count).toBe(0)
        expect(voiceReads()).toBe(0)
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(speech.utterances.map((utterance) => utterance.text)).toEqual([REPLY]))
        expect(voiceReads()).toBeGreaterThan(0)
    })
})

describe('T-U3: a failed read is retried only by a click', () => {
    test('a failure shows its copy and Try again; focus, visibility and audio events do not call the server again; the button does', async () => {
        const fetcher = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'audio/mpeg' } }))
        vi.stubGlobal('fetch', fetcher)
        const audio = stubAudioContext()
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'SA' })
        const root = open(id)
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(byId(root, 'utility-read-aloud-notice')?.textContent).toContain(t.failPlayback))
        expect(fetcher).toHaveBeenCalledTimes(1)
        window.dispatchEvent(new Event('focus'))
        document.dispatchEvent(new Event('visibilitychange'))
        document.dispatchEvent(new Event('statechange'))
        await tick()
        await new Promise((resolve) => setTimeout(resolve, 30))
        expect(fetcher).toHaveBeenCalledTimes(1)
        expect(audio.count).toBeGreaterThan(0)
    })
})

describe('T-U4: a reading never moves to another conversation, assistant or mode', () => {
    async function pending(): Promise<{ root: HTMLElement, release: () => void, fetcher: ReturnType<typeof vi.fn>, audio: { count: number }, id: string }> {
        let release: () => void = () => {}
        const gate = new Promise<void>((resolve) => { release = resolve })
        const fetcher = vi.fn(async () => {
            await gate
            return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'audio/mpeg' } })
        })
        vi.stubGlobal('fetch', fetcher)
        const audio = stubAudioContext()
        await seedVoices()
        const id = makeAssistant('Xena')
        makeAssistant('Other')
        await setBinding(id, { selection: 'profile', profileId: 'SA' })
        const root = open(id)
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1))
        expect(byId(root, 'utility-reading-bar')).not.toBeNull()
        return { root, release, fetcher, audio, id }
    }

    test.each([
        ['the conversation', () => { utilityConversation.conversationId = 'another-conversation' }],
        ['the assistant', () => { utilityConversation.assistantId = 'someone-else' }],
        ['the mode', () => { utilityConversation.mode = 'utility' }],
    ])('a change of %s ends the reading before any audio is built', async (_name, change) => {
        const { root, release, audio } = await pending()
        change()
        await tick()
        expect(byId(root, 'utility-reading-bar')).toBeNull()
        release()
        await new Promise((resolve) => setTimeout(resolve, 30))
        await tick()
        expect(audio.count).toBe(0)
    })
})

describe('T-U5: the context is re-checked after the awaited voice file read', () => {
    test('a conversation change while the voice file is being read drops the click: no engine read, no utterance', async () => {
        const speech = installSpeech()
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = open(id)
        await tick()
        let release: () => void = () => {}
        rig.gate = new Promise<void>((resolve) => { release = resolve })
        speech.getterReads.count = 0
        await click(byId(root, 'utility-read-aloud'))
        utilityConversation.conversationId = 'another-conversation'
        await tick()
        rig.gate = null
        release()
        await new Promise((resolve) => setTimeout(resolve, 30))
        await tick()
        expect(speech.getterReads.count).toBe(0)
        expect(speech.constructed.count).toBe(0)
        expect(speech.utterances).toHaveLength(0)
    })

    test('a change of the default assistant or the selected character during the read does not stop it: it plays once', async () => {
        const speech = installSpeech()
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = open(id)
        await tick()
        let release: () => void = () => {}
        rig.gate = new Promise<void>((resolve) => { release = resolve })
        await click(byId(root, 'utility-read-aloud'))
        ;(DBState.db as unknown as Record<string, unknown>).defaultUtilityAssistantId = 'elsewhere'
        ;(DBState.db as unknown as Record<string, unknown>).characterIndex = 3
        await tick()
        rig.gate = null
        release()
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        expect(speech.utterances).toHaveLength(1)
    })
})

describe('T-U6: a reply that cannot be read says why and offers the one fix', () => {
    test('no voice set up: the notice follows the button directly, and its action opens the Voice section of that assistant', async () => {
        installSpeech()
        await seedVoices()
        const id = makeAssistant('Xena')
        const root = open(id)
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(byId(root, 'utility-read-aloud-notice')?.textContent).toContain(t.silentSetUp))
        const focusable = Array.from(root.querySelectorAll<HTMLElement>('button, input, select, textarea'))
        const action = byId(root, 'utility-read-aloud-action')!
        expect(action.textContent?.trim()).toBe(t.setUpVoice)
        expect(focusable.indexOf(action)).toBe(focusable.indexOf(byId(root, 'utility-read-aloud')!) + 1)
        expect(action.tagName).toBe('BUTTON')
        await click(action)
        expect(rig.openManager).toHaveBeenCalledWith(expect.objectContaining({ tab: 'assistants', focusAssistantId: id, mode: 'hybrid', focusVoice: true }))
    })

    test('a voice whose kind this version does not know offers Fix voice', async () => {
        installSpeech()
        await upsertConnection('odd', { adapter: 'some-future-kind', label: 'Odd' })
        await upsertProfile('P', { connectionId: 'odd', label: 'Odd voice' })
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'P' })
        const root = open(id)
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(byId(root, 'utility-read-aloud-notice')?.textContent).toContain(t.unknownKind))
        expect(byId(root, 'utility-read-aloud-action')!.textContent?.trim()).toBe(t.fixVoice)
    })

    test('Read aloud off for the assistant says so and offers no action', async () => {
        installSpeech()
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V', mode: 'off' })
        const root = open(id)
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(byId(root, 'utility-read-aloud-notice')?.textContent).toContain(t.silentReadingOff))
    })
})

describe('T-U7: server failures', () => {
    test('a server that does not answer shows the server copy and Try again, which reads again on a click', async () => {
        const fetcher = vi.fn(async () => { throw new TypeError('network down') })
        vi.stubGlobal('fetch', fetcher)
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'SA' })
        const root = open(id)
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(byId(root, 'utility-read-aloud-notice')?.textContent).toContain(t.failServer))
        expect(byId(root, 'utility-read-aloud-action')!.textContent?.trim()).toBe(t.tryAgain)
        const before = fetcher.mock.calls.length
        await click(byId(root, 'utility-read-aloud-action'))
        await vi.waitFor(() => expect(fetcher.mock.calls.length).toBeGreaterThan(before))
    })

    test('a private address the connection does not allow shows the private copy and sends no request', async () => {
        const fetcher = vi.fn()
        vi.stubGlobal('fetch', fetcher)
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'S' })
        const root = open(id)
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(byId(root, 'utility-read-aloud-notice')?.textContent).toContain(t.failPrivate))
        expect(fetcher).not.toHaveBeenCalled()
        expect(byId(root, 'utility-read-aloud-action')!.textContent?.trim()).toBe(t.voiceSettings)
    })
})

describe('T-U8: no speech engine', () => {
    test('T4: says the device has no speech engine, offers Voice settings and never builds an utterance', async () => {
        const speech = installSpeech({ engine: false })
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = open(id)
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(byId(root, 'utility-read-aloud-notice')?.textContent).toContain(t.failNoDeviceSpeech))
        expect(byId(root, 'utility-read-aloud-action')!.textContent?.trim()).toBe(t.voiceSettings)
        expect(speech.constructed.count).toBe(0)
    })
})

describe('A3: no voice data for the language', () => {
    async function languageFailure(): Promise<HTMLElement> {
        const speech = installSpeech()
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = open(id)
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        speech.utterances[0].onerror?.({ error: 'language-unavailable' })
        await vi.waitFor(() => expect(byId(root, 'utility-read-aloud-notice')?.textContent).toContain(t.failLanguageData))
        return root
    }

    test('T5: with a host channel the notice button opens the speech settings, not the Voice section', async () => {
        rig.channel = true
        const root = await languageFailure()
        const action = byId(root, 'utility-read-aloud-action')!
        expect(action.textContent?.trim()).toBe(t.openSpeechSettings)
        await click(action)
        expect(rig.openSpeechSettings).toHaveBeenCalledTimes(1)
        expect(rig.openManager).not.toHaveBeenCalled()
    })

    test('T5b: without a host channel the notice has no button', async () => {
        rig.channel = false
        const root = await languageFailure()
        expect(byId(root, 'utility-read-aloud-action')).toBeNull()
    })
})

describe('T-U9: the reading bar', () => {
    async function reading(): Promise<{ root: HTMLElement, speech: SpeechRig }> {
        const speech = installSpeech()
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = open(id)
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        return { root, speech }
    }

    test('while reading the bar sits outside the scrolling body, wraps, and puts Stop first', async () => {
        const { root } = await reading()
        const bar = byId(root, 'utility-reading-bar')!
        expect(bar).not.toBeNull()
        expect(byId(root, 'utility-body')!.contains(bar)).toBe(false)
        expect(bar.className).toContain('flex-wrap')
        const buttons = Array.from(bar.querySelectorAll('button'))
        expect(buttons[0].textContent?.trim()).toBe(t.stopReading)
        expect(buttons[1].textContent?.trim()).toBe(t.stopAllSpeech)
        expect(byId(root, 'utility-reading-status')!.textContent).toBe(t.reading)
    })

    test('Stop all speech runs the injected stop-everything function once and ends the reading', async () => {
        const { root } = await reading()
        await click(byId(root, 'utility-reading-stop-all'))
        expect(rig.stopTTS).toHaveBeenCalledTimes(1)
        expect(byId(root, 'utility-reading-bar')).toBeNull()
        expect(byId(root, 'utility-reading-status')!.textContent).toBe(t.stopped)
    })

    test('Stop ends only this reading and never runs the stop-everything function', async () => {
        const { root } = await reading()
        await click(byId(root, 'utility-reading-stop'))
        expect(rig.stopTTS).not.toHaveBeenCalled()
        expect(byId(root, 'utility-reading-bar')).toBeNull()
        expect(byId(root, 'utility-read-aloud')).not.toBeNull()
    })

    test('the reply\'s own Stop does the same, and a finished utterance clears the bar', async () => {
        const { root, speech } = await reading()
        await click(byId(root, 'utility-read-aloud-stop'))
        expect(byId(root, 'utility-reading-bar')).toBeNull()
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(2))
        speech.utterances[1].onend?.()
        await tick()
        await vi.waitFor(() => expect(byId(root, 'utility-reading-bar')).toBeNull())
    })

    test('leaving the screen stops the reading', async () => {
        const { speech } = await reading()
        await unmount(mounted[0].instance as never)
        mounted[0].target.remove()
        mounted.splice(0)
        await tick()
        expect(speech.cancel).toHaveBeenCalled()
    })
})

describe('T-U10: the text that is read', () => {
    test('a reply with a code block, a link and more than the voice accepts is sent without code and links, cut at a sentence, with both notes', async () => {
        const fetcher = vi.fn(async (_url: unknown, _init?: RequestInit) => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'audio/mpeg' } }))
        vi.stubGlobal('fetch', fetcher)
        stubAudioContext()
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'SA' })
        const long = 'Intro sentence here.\n```js\nconst secret = 1\n```\nSee https://example.com/page for more. ' + 'Alpha beta gamma delta. '.repeat(260)
        const root = open(id, [{ content: long, state: 'done' }])
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1))
        const body = JSON.parse(String(fetcher.mock.calls[0][1]?.body)) as { input: string }
        expect(body.input).not.toContain('```')
        expect(body.input).not.toContain('secret')
        expect(body.input).not.toContain('http')
        expect(body.input.startsWith('Intro sentence here.')).toBe(true)
        expect([...body.input].length).toBeLessThanOrEqual(4096)
        expect([...body.input].length).toBeLessThan([...long].length)
        expect(body.input.endsWith('.')).toBe(true)
        await vi.waitFor(() => expect(byId(root, 'utility-read-aloud-cut')?.textContent).toBe(t.readCut))
        expect(byId(root, 'utility-read-aloud-skipped')?.textContent).toBe(t.readSkipped)
    })

    test('a reply that is only code says there is nothing to read and starts nothing', async () => {
        const speech = installSpeech()
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = open(id, [{ content: '```\nonly code\n```', state: 'done' }])
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(byId(root, 'utility-read-aloud-notice')?.textContent).toContain(t.nothingToRead))
        expect(speech.utterances).toHaveLength(0)
    })
})

describe('Remediation r1: a start that is not a reading, and where focus goes', () => {
    const CODE_ONLY = '```js\nconst a = 1\n```'

    async function readingFirst(): Promise<{ root: HTMLElement, speech: SpeechRig, id: string }> {
        const speech = installSpeech()
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = open(id, [{ content: REPLY, state: 'done' }, { content: CODE_ONLY, state: 'done' }])
        await click(all(root, 'utility-read-aloud')[0])
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        return { root, speech, id }
    }

    test('F1: a Read aloud with nothing to read keeps the earlier reading, its bar and its Stop', async () => {
        const { root, speech } = await readingFirst()
        expect(all(root, 'utility-read-aloud')).toHaveLength(1)
        await click(all(root, 'utility-read-aloud')[0])
        await vi.waitFor(() => expect(byId(root, 'utility-read-aloud-notice')?.textContent).toContain(t.nothingToRead))
        expect(speech.cancel).not.toHaveBeenCalled()
        expect(byId(root, 'utility-reading-bar')).not.toBeNull()
        expect(all(root, 'utility-read-aloud-stop')).toHaveLength(1)
        expect(byId(root, 'utility-reading-status')!.textContent).toBe(t.reading)
        await click(byId(root, 'utility-reading-stop'))
        expect(byId(root, 'utility-reading-bar')).toBeNull()
    })

    test('F1: a start that throws keeps the earlier reading too', async () => {
        const { root, speech } = await readingFirst()
        const state = await import('../readAloudState.svelte')
        const failing = vi.fn(() => { throw new Error('boom') })
        await state.startReadAloud({
            turn: 'other', assistantId: 'x', content: REPLY,
            context: { conversationId: null, assistantId: 'x', mode: 'hybrid' }, currentContext: failing,
        })
        await tick()
        expect(speech.cancel).not.toHaveBeenCalled()
        expect(byId(root, 'utility-reading-bar')).not.toBeNull()
        expect(all(root, 'utility-read-aloud-stop')).toHaveLength(1)
    })

    test('E4: a click whose context changed while the speech runtime loaded reads no voice file and speaks nothing', async () => {
        const speech = installSpeech()
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        open(id)
        store.reads.length = 0
        const state = await import('../readAloudState.svelte')
        await state.startReadAloud({
            turn: 't', assistantId: id, content: REPLY,
            context: { conversationId: 'a', assistantId: id, mode: 'hybrid' },
            currentContext: () => ({ conversationId: 'b', assistantId: id, mode: 'hybrid' }),
        })
        expect(voiceReads()).toBe(0)
        expect(speech.utterances).toHaveLength(0)
    })

    async function focusRig(): Promise<{ root: HTMLElement, speech: SpeechRig }> {
        const speech = installSpeech()
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = open(id)
        return { root, speech }
    }

    test('V1: starting keeps focus on the turn: the Stop reading button takes it from the Read aloud button', async () => {
        const { root, speech } = await focusRig()
        byId(root, 'utility-read-aloud')!.focus()
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        await vi.waitFor(() => expect(document.activeElement).toBe(byId(root, 'utility-read-aloud-stop')))
    })

    test('V1: stopping from the turn, from the bar and by the reading ending return focus to the turn\'s Read aloud', async () => {
        const { root, speech } = await focusRig()
        byId(root, 'utility-read-aloud')!.focus()
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        await click(byId(root, 'utility-read-aloud-stop'))
        await vi.waitFor(() => expect(document.activeElement).toBe(byId(root, 'utility-read-aloud')))

        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(2))
        await tick()
        byId(root, 'utility-reading-stop')!.focus()
        await click(byId(root, 'utility-reading-stop'))
        await vi.waitFor(() => expect(document.activeElement).toBe(byId(root, 'utility-read-aloud')))

        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(3))
        await tick()
        byId(root, 'utility-reading-stop-all')!.focus()
        await click(byId(root, 'utility-reading-stop-all'))
        await vi.waitFor(() => expect(document.activeElement).toBe(byId(root, 'utility-read-aloud')))

        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(4))
        await tick()
        await vi.waitFor(() => expect(document.activeElement).toBe(byId(root, 'utility-read-aloud-stop')))
        speech.utterances[3].onend?.()
        await tick()
        await vi.waitFor(() => expect(document.activeElement).toBe(byId(root, 'utility-read-aloud')))
    })

    test('V1: focus the user moved elsewhere is not taken back when the reading ends', async () => {
        const { root, speech } = await focusRig()
        byId(root, 'utility-read-aloud')!.focus()
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        const elsewhere = document.createElement('input')
        document.body.appendChild(elsewhere)
        elsewhere.focus()
        speech.utterances[0].onend?.()
        await tick()
        expect(document.activeElement).toBe(elsewhere)
        elsewhere.remove()
    })

    test('V1: a Stop the user tabbed to also returns focus to the turn, even when the start did not place focus', async () => {
        const { root, speech } = await focusRig()
        const elsewhere = document.createElement('input')
        document.body.appendChild(elsewhere)
        elsewhere.focus()
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        expect(document.activeElement).toBe(elsewhere)
        byId(root, 'utility-read-aloud-stop')!.focus()
        await click(byId(root, 'utility-read-aloud-stop'))
        await vi.waitFor(() => expect(document.activeElement).toBe(byId(root, 'utility-read-aloud')))
        elsewhere.focus()
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(2))
        await tick()
        expect(document.activeElement).toBe(elsewhere)
        byId(root, 'utility-reading-stop')!.focus()
        await click(byId(root, 'utility-reading-stop'))
        await vi.waitFor(() => expect(document.activeElement).toBe(byId(root, 'utility-read-aloud')))
        elsewhere.remove()
    })

    const SECOND = 'Other reply here. Two.'
    const turnControl = (root: HTMLElement, index: number, testId: string) =>
        all(root, 'utility-read-aloud-turn')[index].querySelector<HTMLElement>(`[data-testid="${testId}"]`)

    test.each([[0, 1], [1, 0]])('F3: reading reply %i with focus placed, then activating reply %i, puts focus on the new reply\'s Stop reading', async (first, second) => {
        const speech = installSpeech()
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = open(id, [{ content: REPLY, state: 'done' }, { content: SECOND, state: 'done' }])
        turnControl(root, first, 'utility-read-aloud')!.focus()
        await click(turnControl(root, first, 'utility-read-aloud'))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        await vi.waitFor(() => expect(document.activeElement).toBe(turnControl(root, first, 'utility-read-aloud-stop')))
        turnControl(root, second, 'utility-read-aloud')!.focus()
        await click(turnControl(root, second, 'utility-read-aloud'))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(2))
        await tick()
        await new Promise((resolve) => setTimeout(resolve, 30))
        expect(document.activeElement).toBe(turnControl(root, second, 'utility-read-aloud-stop'))
        expect(all(root, 'utility-read-aloud-stop')).toHaveLength(1)
    })

    test('F1 variant: a code-only reply activated while another plays leaves focus on its own Read aloud and keeps the reading', async () => {
        const { root } = await readingFirst()
        turnControl(root, 0, 'utility-read-aloud-stop')!.focus()
        const second = turnControl(root, 1, 'utility-read-aloud')!
        second.focus()
        await click(second)
        await vi.waitFor(() => expect(byId(root, 'utility-read-aloud-notice')?.textContent).toContain(t.nothingToRead))
        await tick()
        await new Promise((resolve) => setTimeout(resolve, 30))
        expect(document.activeElement).not.toBe(document.body)
        expect(document.activeElement).toBe(turnControl(root, 1, 'utility-read-aloud'))
        expect(byId(root, 'utility-reading-bar')).not.toBeNull()
        expect(turnControl(root, 0, 'utility-read-aloud-stop')).not.toBeNull()
    })

    // The page's own focus moves are what these tests count; the test places focus through `userFocus`, which bypasses the spy.
    function spyFocus(): { calls: Array<{ target: HTMLElement, options: FocusOptions | undefined }>, userFocus: (element: HTMLElement | null) => void, restore: () => void } {
        const calls: Array<{ target: HTMLElement, options: FocusOptions | undefined }> = []
        const original = HTMLElement.prototype.focus
        const spy = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options?: FocusOptions) {
            calls.push({ target: this, options })
            original.call(this, options)
        })
        return { calls, userFocus: (element) => { expect(element).toBeTruthy(); original.call(element!) }, restore: () => spy.mockRestore() }
    }

    const turnButton = (root: HTMLElement, index: number) =>
        all(root, 'utility-read-aloud-turn')[index].querySelector<HTMLElement>('button')!
    const settle = () => new Promise((resolve) => setTimeout(resolve, 30))

    async function twoReplyRig(): Promise<{ root: HTMLElement, speech: SpeechRig }> {
        const speech = installSpeech()
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        return { root: open(id, [{ content: REPLY, state: 'done' }, { content: SECOND, state: 'done' }]), speech }
    }

    /** Reads `first` with focus on its button, then activates `second` while its voice file read is held; returns the release. */
    async function supersedeHeld(root: HTMLElement, speech: SpeechRig, first: number, second: number, activate: 'focus' | 'click'): Promise<() => Promise<void>> {
        turnButton(root, first).focus()
        await click(turnButton(root, first))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        let release: () => void = () => {}
        rig.gate = new Promise<void>((resolve) => { release = resolve })
        if (activate === 'focus') turnButton(root, second).focus()
        await click(turnButton(root, second))
        await settle()
        await tick()
        return async () => {
            rig.gate = null
            release()
            await vi.waitFor(() => expect(speech.utterances).toHaveLength(2))
            await tick()
            await settle()
            await tick()
        }
    }

    test.each([[0, 1], [1, 0]])('T1: a slow voice file read, reply %i read with focus placed, then reply %i: focus ends on the second reply\'s button showing Stop reading', async (first, second) => {
        const { root, speech } = await twoReplyRig()
        const release = await supersedeHeld(root, speech, first, second, 'focus')
        await release()
        expect(document.activeElement).toBe(turnButton(root, second))
        expect(turnButton(root, second).textContent).toBe(t.stopReading)
        expect(all(root, 'utility-read-aloud-stop')).toHaveLength(1)
    })

    test('T2: reply 1 activated without moving focus while focus is on reply 0\'s button: focus goes to reply 1\'s button', async () => {
        const { root, speech } = await twoReplyRig()
        turnButton(root, 0).focus()
        await click(turnButton(root, 0))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        await click(turnButton(root, 1))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(2))
        await tick()
        await settle()
        expect(document.activeElement).toBe(turnButton(root, 1))
        expect(turnButton(root, 1).textContent).toBe(t.stopReading)
    })

    test('T3: a code-only reply activated while another is read slowly keeps focus on its own button, the bar and the first Stop', async () => {
        const speech = installSpeech()
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = open(id, [{ content: REPLY, state: 'done' }, { content: CODE_ONLY, state: 'done' }])
        turnButton(root, 0).focus()
        await click(turnButton(root, 0))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        let release: () => void = () => {}
        rig.gate = new Promise<void>((resolve) => { release = resolve })
        turnButton(root, 1).focus()
        await click(turnButton(root, 1))
        await settle()
        await tick()
        rig.gate = null
        release()
        await vi.waitFor(() => expect(byId(root, 'utility-read-aloud-notice')?.textContent).toContain(t.nothingToRead))
        await tick()
        await settle()
        expect(document.activeElement).toBe(turnButton(root, 1))
        expect(turnButton(root, 1).textContent).toBe(t.readAloud)
        expect(byId(root, 'utility-reading-bar')).not.toBeNull()
        expect(turnButton(root, 0).textContent).toBe(t.stopReading)
    })

    test('T4: a supersede with the voice file read held keeps the bar, focus inside it and the status text', async () => {
        const { root, speech } = await twoReplyRig()
        turnButton(root, 0).focus()
        await click(turnButton(root, 0))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        let release: () => void = () => {}
        rig.gate = new Promise<void>((resolve) => { release = resolve })
        turnButton(root, 1).focus()
        await click(turnButton(root, 1))
        await settle()
        await tick()
        const bar = byId(root, 'utility-reading-bar')!
        const barStop = byId(root, 'utility-reading-stop')!
        barStop.focus()
        const statusSeen: string[] = []
        const observer = new MutationObserver(() => statusSeen.push(byId(root, 'utility-reading-status')!.textContent ?? ''))
        observer.observe(byId(root, 'utility-reading-status')!, { childList: true, characterData: true, subtree: true })
        rig.gate = null
        release()
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(2))
        await tick()
        await settle()
        await tick()
        observer.disconnect()
        expect(byId(root, 'utility-reading-bar')).toBe(bar)
        expect(bar.isConnected).toBe(true)
        expect(byId(root, 'utility-reading-stop')).toBe(barStop)
        expect(document.activeElement).toBe(barStop)
        expect(statusSeen).not.toContain('')
        expect(byId(root, 'utility-reading-status')!.textContent).toBe(t.reading)
    })

    test('T5: a reply\'s button is one connected element through preparing, playing, Stop, restart, natural end and a failure with its notice', async () => {
        const { root, speech } = await twoReplyRig()
        const button = turnButton(root, 0)
        const same = () => {
            expect(turnButton(root, 0)).toBe(button)
            expect(button.isConnected).toBe(true)
        }
        let release: () => void = () => {}
        rig.gate = new Promise<void>((resolve) => { release = resolve })
        await click(button)
        await tick()
        same()
        expect(button.textContent).toBe(t.stopReading)
        rig.gate = null
        release()
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        same()
        await click(button)
        same()
        expect(button.textContent).toBe(t.readAloud)
        await click(button)
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(2))
        await tick()
        same()
        speech.utterances[1].onend?.()
        await tick()
        same()
        expect(button.textContent).toBe(t.readAloud)
        await click(button)
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(3))
        await tick()
        speech.utterances[2].onerror?.({ error: 'synthesis-failed' })
        await vi.waitFor(() => expect(byId(root, 'utility-read-aloud-notice')).not.toBeNull())
        await tick()
        same()
        expect(button.textContent).toBe(t.readAloud)
    })

    test('T6: a focused start, supersede, inline Stop, restart and natural end make no focus call', async () => {
        const { root, speech } = await twoReplyRig()
        const focus = spyFocus()
        focus.userFocus(turnButton(root, 0))
        await click(turnButton(root, 0))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        focus.userFocus(turnButton(root, 1))
        await click(turnButton(root, 1))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(2))
        await tick()
        await click(turnButton(root, 1))
        await click(turnButton(root, 1))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(3))
        await tick()
        speech.utterances[2].onend?.()
        await tick()
        await settle()
        focus.restore()
        expect(focus.calls).toHaveLength(0)
        expect(document.activeElement).toBe(turnButton(root, 1))
    })

    test.each([['pressed', 'press'], ['ended', 'end']])('T7: reply 1 is read with focus in the bar\'s Stop; the Stop %s: focus is on reply 1\'s button, not reply 0\'s', async (_name, how) => {
        const { root, speech } = await twoReplyRig()
        turnButton(root, 1).focus()
        await click(turnButton(root, 1))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        byId(root, 'utility-reading-stop')!.focus()
        if (how === 'press') {
            await click(byId(root, 'utility-reading-stop'))
        } else {
            speech.utterances[0].onend?.()
            await tick()
        }
        await settle()
        await tick()
        expect(byId(root, 'utility-reading-bar')).toBeNull()
        expect(document.activeElement).toBe(turnButton(root, 1))
        expect(turnButton(root, 1).textContent).toBe(t.readAloud)
    })

    test('T8: every focus move the page makes keeps the scroll position', async () => {
        const { root, speech } = await twoReplyRig()
        const focus = spyFocus()
        focus.userFocus(turnButton(root, 0))
        await click(turnButton(root, 0))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        await click(turnButton(root, 1))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(2))
        await tick()
        const afterSupersede = focus.calls.length
        focus.userFocus(byId(root, 'utility-reading-stop'))
        await click(byId(root, 'utility-reading-stop'))
        await tick()
        const afterBar = focus.calls.length
        await click(turnButton(root, 1))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(3))
        await tick()
        speech.utterances[2].onerror?.({ error: 'synthesis-failed' })
        await vi.waitFor(() => expect(byId(root, 'utility-read-aloud-action')).not.toBeNull())
        await tick()
        focus.userFocus(byId(root, 'utility-read-aloud-action'))
        await click(byId(root, 'utility-read-aloud-action'))
        await tick()
        focus.restore()
        expect(afterSupersede).toBe(1)
        expect(afterBar).toBe(2)
        expect(focus.calls).toHaveLength(3)
        expect(focus.calls.every((call) => call.options?.preventScroll === true)).toBe(true)
    })

    test('T9: Try again pressed with focus on it: focus is on that reply\'s button, which now reads', async () => {
        const { root, speech } = await twoReplyRig()
        await click(turnButton(root, 0))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        speech.utterances[0].onerror?.({ error: 'synthesis-failed' })
        await vi.waitFor(() => expect(byId(root, 'utility-read-aloud-action')).not.toBeNull())
        await tick()
        byId(root, 'utility-read-aloud-action')!.focus()
        await click(byId(root, 'utility-read-aloud-action'))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(2))
        await tick()
        await settle()
        expect(document.activeElement).toBe(turnButton(root, 0))
        expect(turnButton(root, 0).textContent).toBe(t.stopReading)
        expect(byId(root, 'utility-read-aloud-notice')).toBeNull()
    })

    test('T10: a notice replaced while focus is on its button returns focus to the notice\'s own reply', async () => {
        const { root, speech } = await twoReplyRig()
        const state = await import('../readAloudState.svelte')
        await click(turnButton(root, 1))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        await state.startReadAloud({
            turn: turnButton(root, 0).dataset.readAloudTurn!, assistantId: 'x', content: REPLY,
            context: { conversationId: null, assistantId: 'x', mode: 'hybrid' }, currentContext: () => { throw new Error('boom') },
        })
        await tick()
        const retry = byId(root, 'utility-read-aloud-action')!
        retry.focus()
        speech.utterances[0].onerror?.({ error: 'synthesis-failed' })
        await vi.waitFor(() => expect(byId(root, 'utility-read-aloud-notice')?.closest('[data-testid="utility-read-aloud-turn"]')).toBe(all(root, 'utility-read-aloud-turn')[1]))
        await tick()
        expect(retry.isConnected).toBe(false)
        expect(document.activeElement).toBe(turnButton(root, 0))
    })

    test('a Stop from the bar while the focus is elsewhere does not move the focus', async () => {
        const { root, speech } = await focusRig()
        byId(root, 'utility-read-aloud')!.focus()
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(1))
        await tick()
        const messageBox = document.createElement('textarea')
        document.body.appendChild(messageBox)
        messageBox.focus()
        await click(byId(root, 'utility-reading-stop'))
        await new Promise((resolve) => setTimeout(resolve, 30))
        await tick()
        expect(byId(root, 'utility-reading-bar')).toBeNull()
        expect(document.activeElement).toBe(messageBox)
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(speech.utterances).toHaveLength(2))
        await tick()
        messageBox.blur()
        expect(document.activeElement).toBe(document.body)
        await click(byId(root, 'utility-reading-stop-all'))
        await new Promise((resolve) => setTimeout(resolve, 30))
        await tick()
        expect(byId(root, 'utility-reading-bar')).toBeNull()
        expect(document.activeElement).toBe(document.body)
        messageBox.remove()
    })
})

describe('a Stop while the voice is being looked up', () => {
    test.each(['utility-reading-stop', 'utility-reading-stop-all'])('%s during "Getting the voice ready" starts nothing', async (stop) => {
        const speech = installSpeech()
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = open(id)
        await tick()
        let release: () => void = () => {}
        rig.gate = new Promise<void>((resolve) => { release = resolve })
        await click(byId(root, 'utility-read-aloud'))
        await vi.waitFor(() => expect(byId(root, stop)).not.toBeNull())
        // The speech code has loaded and the voice file is being read.
        await new Promise((resolve) => setTimeout(resolve, 30))
        await click(byId(root, stop))
        rig.gate = null
        release()
        await new Promise((resolve) => setTimeout(resolve, 30))
        await tick()

        expect(speech.utterances).toHaveLength(0)
        expect(byId(root, 'utility-reading-bar')).toBeNull()
        expect(byId(root, 'utility-read-aloud-notice')).toBeNull()
    })
})
