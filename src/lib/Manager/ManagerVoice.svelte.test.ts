// @vitest-environment jsdom

/**
 * The Voice section of the assistant editor and the "Voices on this device" dialog (#2369 stage B): store status, the controls
 * the voice supports, every confirm before a route switch (pick, device default, connection edit), Cancel and Escape writing
 * nothing, Save as copy moving only the editing assistant, per-connection allowPrivate through the real transport selection, the
 * dialog's keyboard and inert rules, and Test voice. All are regression reproducers of new components (the controls are absent
 * on the base).
 *
 * REAL: the manager screens, the voice store writers over a memory byte store (the fixtures are written by the real writers),
 * the voice view model, the adapter registry, the manual reader, the real transport selection and the browser transport.
 * MOCKED: `stores.svelte` (a `$state` `DBState`), the byte store module, `fetch`, the speech globals, the node-server flag and the app flag.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'

const rig = vi.hoisted(() => ({
    store: null as unknown,
    node: false,
    app: false,
    refuseProfile: null as ((id: string) => boolean) | null,
    channel: false,
    openSpeechSettings: vi.fn(async () => true),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    const popUpEditorStore = $state({ open: false, value: '', mode: 'default', language: 'markdown' })
    return { popUpEditorStore, disableHighlight: writable(true), DBState: state, settingsOpen: writable(false), alertStore: writable({ type: 'none', msg: '' }), selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertError: vi.fn() }))
vi.mock('../UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))
vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => 'tauri',
    }
})
vi.mock('src/ts/platform', async (importOriginal) => {
    const original = await importOriginal<typeof import('src/ts/platform')>()
    return { ...original, get isNodeServer() { return rig.node }, get isTauri() { return rig.app } }
})
vi.mock('src/ts/android/ttsBridge', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/android/ttsBridge')>()),
    canOpenSpeechSettings: () => rig.channel,
    onlineVoicesOffered: () => rig.channel,
    openSpeechSettings: rig.openSpeechSettings,
}))
vi.mock('src/ts/process/utility/speech/voiceStore', async (importOriginal) => {
    const original = await importOriginal<typeof import('src/ts/process/utility/speech/voiceStore')>()
    return {
        ...original,
        upsertProfile: (id: string, patch: Parameters<typeof original.upsertProfile>[1]) => rig.refuseProfile?.(id) === true
            ? Promise.resolve({ ok: false as const, reason: 'invalid' as const })
            : original.upsertProfile(id, patch),
    }
})

import { language } from 'src/lang'
import { languageChinese } from 'src/lang/cn'
import { languageGerman } from 'src/lang/de'
import { languageEnglish } from 'src/lang/en'
import { languageSpanish } from 'src/lang/es'
import { languageJapanese } from 'src/lang/ja'
import { languageKorean } from 'src/lang/ko'
import { languageVietnamese } from 'src/lang/vi'
import { languageChineseTraditional } from 'src/lang/zh-Hant'
import { resetBackHandlersForTests } from 'src/ts/backHandlers'
import { closeManager, openManager } from 'src/ts/manager/managerOpen'
import { resetAssistantDeleteSteps } from 'src/ts/process/utility/assistants/assistantLifecycle'
import { createAssistant } from 'src/ts/process/utility/assistants/assistantStore'
import { resetConversationWriter, setConversationHooks } from 'src/ts/process/utility/conversations/conversationStore'
import { resetManualReaderForTests } from 'src/ts/process/utility/speech/manualReader'
import { resetVoiceEventsForTests } from 'src/ts/process/utility/speech/voiceEvents'
import {
    resetVoiceStoreForTests, setBinding, setDefaultProfile, upsertConnection, upsertProfile,
} from 'src/ts/process/utility/speech/voiceStore'
import { VOICE_STORE_KEY } from 'src/ts/process/utility/speech/voiceTypes'
import { newUtilityConversation, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState, settingsOpen } from 'src/ts/stores.svelte'
import { studioOpen } from 'src/ts/studio/studioOpen'
import { utilityOpen } from '../Utility/utilityGate'
import ManagerCover from './ManagerCover.svelte'

const { setNodeLibrarySourceForTests } = await import('src/ts/network/untrustedFetch')
const t = language.utility.voice
const KEY = VOICE_STORE_KEY
const ORIGIN_B = 'http://192.168.1.20:8880'
const ORIGIN_A = 'http://192.168.1.21:8880'

const mounted: Array<{ instance: object, target: HTMLElement }> = []
let store: MemoryByteStore

class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
}

type Entry = Record<string, unknown>
interface FileShape {
    defaultProfileId?: string
    connections: Record<string, Entry & { settings?: Entry }>
    profiles: Record<string, Entry & { settings?: Entry }>
    bindings: Record<string, Entry>
}
const fileJson = (): FileShape => JSON.parse(new TextDecoder().decode(store.files.get(KEY))) as FileShape
const voiceWrites = (): number => store.writes.filter((key) => key === KEY).length

const byId = (root: ParentNode, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const all = (root: ParentNode, testId: string) => Array.from(root.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`))
const row = (root: ParentNode, testId: string, key: 'connection-id' | 'profile-id', id: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"][data-${key}="${id}"]`)
const tick = async () => {
    for (let round = 0; round < 8; round++) {
        await Promise.resolve()
        flushSync()
    }
}
async function click(element: HTMLElement | null | undefined): Promise<void> {
    expect(element).toBeTruthy()
    element!.click()
    await tick()
}
async function setValue(element: HTMLElement | null, value: string): Promise<void> {
    expect(element).toBeTruthy()
    const field = element as HTMLInputElement | HTMLSelectElement
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
    field.dispatchEvent(new Event('change', { bubbles: true }))
    await tick()
}
async function pressEscape(): Promise<void> {
    const target = document.activeElement ?? document.body
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await tick()
}

const SERVER_A = { baseUrl: `${ORIGIN_A}/v1`, model: 'tts-1', format: 'mp3', allowPrivate: true }
const SERVER_B = { baseUrl: `${ORIGIN_B}/v1`, model: 'tts-1', format: 'mp3', allowPrivate: false }

/** The voice file as the real writers make it: a device connection and voice, a speech server B (private blocked) and its voice, a server A (private allowed) and its voice. */
async function seedVoices(label = 'Device voice'): Promise<void> {
    await upsertConnection('dev', { adapter: 'device-speech', label: 'This device' })
    await upsertConnection('srvA', { adapter: 'openai-speech', label: 'Home A', settings: SERVER_A })
    await upsertConnection('srvB', { adapter: 'openai-speech', label: 'Home B', settings: { ...SERVER_B, keep: [1] } })
    await upsertProfile('V', { connectionId: 'dev', label, language: 'en-US', settings: { rate: 1.2 } })
    await upsertProfile('S', { connectionId: 'srvB', label: 'Server voice', voice: 'nova' })
    await upsertProfile('SA', { connectionId: 'srvA', label: 'Server A voice', voice: 'nova' })
}

function makeAssistant(name: string): string {
    const made = createAssistant({ presetId: 'p1', name })
    expect(made.ok).toBe(true)
    return (made as { id: string }).id
}

async function openDetail(id: string, request: Parameters<typeof openManager>[0] = {}): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(ManagerCover, { target, props: {} }), target })
    flushSync()
    expect(openManager({ tab: 'assistants', focusAssistantId: id, ...request })).toBe(true)
    await vi.waitFor(() => expect(byId(target, 'manager-voice-select')).not.toBeNull(), { timeout: 4000 })
    await tick()
    return target
}

async function openDialog(root: HTMLElement): Promise<HTMLElement> {
    await click(byId(root, 'manager-voice-manage'))
    await vi.waitFor(() => expect(byId(root, 'manager-voices-dialog')).not.toBeNull())
    await vi.waitFor(() => expect(byId(root, 'manager-voices-default')).not.toBeNull())
    await tick()
    return byId(root, 'manager-voices-dialog')!
}

interface SpeechRig {
    spoken: string[]
    constructed: { count: number }
    cancel: ReturnType<typeof vi.fn>
}
function installSpeech(options: { engine: boolean } = { engine: true }): SpeechRig {
    const spoken: string[] = []
    const constructed = { count: 0 }
    const cancel = vi.fn()
    class Utterance {
        text: string
        voice = null
        lang = ''
        rate = 1
        pitch = 1
        onend: (() => void) | null = null
        onerror: (() => void) | null = null
        constructor(text: string) {
            this.text = text
            constructed.count += 1
        }
    }
    vi.stubGlobal('SpeechSynthesisUtterance', Utterance)
    if (options.engine) vi.stubGlobal('speechSynthesis', { getVoices: () => [], speak: (utterance: { text: string }) => { spoken.push(utterance.text) }, cancel })
    return { spoken, constructed, cancel }
}

beforeAll(async () => {
    await import('./ManagerScreen.svelte')
}, 120_000)

beforeEach(async () => {
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
    DBState.db = {
        customAPIFormat: 0,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
    } as never
    localStorage.clear()
    store = createMemoryByteStore()
    rig.store = store
    rig.node = false
    rig.app = false
    rig.refuseProfile = null
    rig.channel = false
    rig.openSpeechSettings.mockClear()
    resetVoiceStoreForTests()
    resetVoiceEventsForTests()
    resetManualReaderForTests()
    resetAssistantDeleteSteps()
    resetBackHandlersForTests()
    resetPageStorageModeForTests()
    setPageStorageMode({ kind: 'store2' })
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: vi.fn(), fetchLogRedactor: () => (_field, text) => text })
    settingsOpen.set(false)
    studioOpen.set(false)
    utilityOpen.set(false)
    closeManager()
    utilitySelection.presetId = 'p1'
    await newUtilityConversation(async () => true)
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    closeManager()
    resetManualReaderForTests()
    resetAssistantDeleteSteps()
    resetBackHandlersForTests()
    resetPageStorageModeForTests()
    setConversationHooks(null)
    resetConversationWriter()
    utilityOpen.set(false)
    localStorage.clear()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('T-M3: the store status copy', () => {
    test('a persisted file shows the device-only line and no status line; a node-hosted page says the server keeps it', async () => {
        await seedVoices()
        const id = makeAssistant('Xena')
        const root = await openDetail(id)
        expect(byId(root, 'manager-voice-status')!.textContent).toContain(t.deviceOnly)
        expect(byId(root, 'manager-voice-status')!.textContent).not.toContain(t.statusSessionOnly)
        expect(byId(root, 'manager-voice-status')!.textContent).not.toContain(t.serverOnly)
    })

    test('a node-hosted page shows the server line', async () => {
        rig.node = true
        await seedVoices()
        const id = makeAssistant('Xena')
        const root = await openDetail(id)
        expect(byId(root, 'manager-voice-status')!.textContent).toContain(t.serverOnly)
        expect(byId(root, 'manager-voice-status')!.textContent).not.toContain(t.deviceOnly)
    })

    test('a byte store that cannot be read shows the session-only line', async () => {
        const id = makeAssistant('Xena')
        store.failRead = () => new Error('store down')
        const root = await openDetail(id)
        expect(byId(root, 'manager-voice-status')!.textContent).toContain(t.statusSessionOnly)
    })

    test('a file this version cannot read shows the unreadable line, and the file is left as it is', async () => {
        const id = makeAssistant('Xena')
        const raw = new Uint8Array([0xff, 0xfe, 0x00, 0x7b])
        store.files.set(KEY, raw)
        const root = await openDetail(id)
        expect(byId(root, 'manager-voice-status')!.textContent).toContain(t.statusUnreadable)
        expect(Array.from(store.files.get(KEY)!)).toEqual(Array.from(raw))
        expect(voiceWrites()).toBe(0)
    })
})

describe('T-M4: the controls follow what the voice supports', () => {
    test('a device voice shows the speaking rate and the language; a server voice shows neither', async () => {
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = await openDetail(id)
        expect(byId(root, 'manager-voice-rate')).not.toBeNull()
        expect(byId(root, 'manager-voice-language')).not.toBeNull()
        expect((byId(root, 'manager-voice-language') as HTMLInputElement).value).toBe('en-US')

        await setValue(byId(root, 'manager-voice-select'), 'profile:S')
        await click(byId(root, 'manager-voice-confirm-continue'))
        await vi.waitFor(() => expect(byId(root, 'manager-voice-rate')).toBeNull())
        expect(byId(root, 'manager-voice-language')).toBeNull()
        expect(fileJson().profiles.V.language).toBe('en-US')
    })

    test('a stored level the section does not offer is shown as kept and nothing is written on render', async () => {
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V', mode: 'streaming' })
        const before = voiceWrites()
        const root = await openDetail(id)
        expect((byId(root, 'manager-voice-mode') as HTMLSelectElement).value).toBe('streaming')
        expect(voiceWrites()).toBe(before)
    })
})

describe('T18: After reply is offered under both selects', () => {
    test('the Read replies select offers After reply and writes it without touching the Quick Chat choice', async () => {
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = await openDetail(id)
        const mode = byId(root, 'manager-voice-mode') as HTMLSelectElement
        const quick = byId(root, 'manager-voice-quickchat') as HTMLSelectElement
        expect(Array.from(mode.options).map((option) => option.value)).toContain('after-reply')
        expect(Array.from(quick.options).map((option) => option.value)).toContain('after-reply')
        expect(Array.from(mode.options).find((option) => option.value === 'after-reply')!.textContent).toBe(t.levelAfterReply)

        await setValue(mode, 'after-reply')
        await vi.waitFor(() => expect(fileJson().bindings[id].mode).toBe('after-reply'))
        expect(mode.value).toBe('after-reply')
        expect(quick.value).toBe('manual')
        expect(fileJson().bindings[id].quickChat).toBe('manual')
    })

    test('a stored After reply shows as the chosen option, not as a kept level', async () => {
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V', mode: 'after-reply' })
        const root = await openDetail(id)
        expect((byId(root, 'manager-voice-mode') as HTMLSelectElement).value).toBe('after-reply')
    })
})

describe('the As the reply is written option of Read replies', () => {
    test('it is the fourth option, is written as streaming and shows its help while chosen', async () => {
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = await openDetail(id)
        const mode = byId(root, 'manager-voice-mode') as HTMLSelectElement
        const quick = byId(root, 'manager-voice-quickchat') as HTMLSelectElement
        expect(Array.from(mode.options).map((option) => option.value)).toEqual(['off', 'manual', 'after-reply', 'streaming'])
        expect(Array.from(mode.options)[3].textContent).toBe(t.levelStreaming)
        expect(Array.from(quick.options).map((option) => option.value)).toContain('streaming')
        expect(root.textContent).not.toContain(t.levelStreamingHelp)
        expect(mode.getAttribute('aria-describedby')).toBeNull()

        await setValue(mode, 'streaming')
        await vi.waitFor(() => expect(fileJson().bindings[id].mode).toBe('streaming'))
        expect(mode.value).toBe('streaming')
        const help = document.getElementById(mode.getAttribute('aria-describedby') ?? '')
        expect(help?.textContent).toBe(t.levelStreamingHelp)

        await setValue(mode, 'after-reply')
        await vi.waitFor(() => expect(fileJson().bindings[id].mode).toBe('after-reply'))
        expect(root.textContent).not.toContain(t.levelStreamingHelp)
    })
})

const LEVELS = ['off', 'manual', 'after-reply', 'streaming'] as const

describe('the Quick Chat level of an assistant (#2924)', () => {
    test('offers the four levels in order, shows a stored higher level as itself and writes the chosen one', async () => {
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V', mode: 'streaming', quickChat: 'after-reply' })
        const before = voiceWrites()
        const root = await openDetail(id)
        const quick = byId(root, 'manager-voice-quickchat') as HTMLSelectElement
        expect(Array.from(quick.options).map((option) => option.value)).toEqual([...LEVELS])
        expect(Array.from(quick.options).map((option) => option.textContent)).toEqual([t.levelOff, t.levelManual, t.levelAfterReply, t.levelStreaming])
        expect(Array.from(quick.options).some((option) => option.disabled)).toBe(false)
        expect(quick.value).toBe('after-reply')
        expect(voiceWrites()).toBe(before)

        for (const level of ['streaming', 'manual', 'after-reply'] as const) {
            await setValue(quick, level)
            await vi.waitFor(() => {
                flushSync()
                expect(fileJson().bindings[id].quickChat).toBe(level)
                expect(quick.disabled).toBe(false)
            })
            expect(quick.value).toBe(level)
        }
    })

    test('a file holding higher Quick Chat levels loads unchanged, and a new choice changes that member only', async () => {
        await seedVoices()
        const id = makeAssistant('Xena')
        const other = makeAssistant('Yara')
        await setBinding(id, { selection: 'profile', profileId: 'V', mode: 'after-reply', quickChat: 'streaming' })
        await setBinding(other, { selection: 'profile', profileId: 'S', quickChat: 'after-reply' })
        const stored = fileJson()
        const before = voiceWrites()
        const root = await openDetail(id)
        const quick = byId(root, 'manager-voice-quickchat') as HTMLSelectElement
        expect(quick.value).toBe('streaming')
        expect(voiceWrites()).toBe(before)

        await setValue(quick, 'after-reply')
        await vi.waitFor(() => expect(fileJson().bindings[id].quickChat).toBe('after-reply'))
        const expected: FileShape = { ...stored, bindings: { ...stored.bindings, [id]: { ...stored.bindings[id], quickChat: 'after-reply' } } }
        expect(fileJson()).toEqual(expected)
    })

    test('a line shows below the help only while Quick Chat is set higher than Read replies, and the select names it', async () => {
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V', mode: 'off', quickChat: 'off' })
        const root = await openDetail(id)
        const mode = byId(root, 'manager-voice-mode') as HTMLSelectElement
        const quick = byId(root, 'manager-voice-quickchat') as HTMLSelectElement
        const described = () => (quick.getAttribute('aria-describedby') ?? '').split(' ').map((element) => document.getElementById(element))
        const check = async (read: typeof LEVELS[number], chat: typeof LEVELS[number]) => {
            await vi.waitFor(() => expect(fileJson().bindings[id]).toMatchObject({ mode: read, quickChat: chat }))
            await tick()
            const above = LEVELS.indexOf(chat) > LEVELS.indexOf(read)
            expect(root.textContent!.includes(t.quickChatAboveReplies), `${read}/${chat}`).toBe(above)
            expect(described().every((element) => element !== null), `${read}/${chat}`).toBe(true)
            expect(described().map((element) => element!.textContent), `${read}/${chat}`)
                .toEqual(above ? [t.quickChatHelp, t.quickChatAboveReplies] : [t.quickChatHelp])
        }
        // A select is disabled while its write runs, so the next change waits for it.
        const choose = async (select: HTMLSelectElement, field: 'mode' | 'quickChat', level: typeof LEVELS[number]) => {
            await setValue(select, level)
            await vi.waitFor(() => {
                flushSync()
                expect(fileJson().bindings[id][field]).toBe(level)
                expect(select.disabled).toBe(false)
            })
        }
        // Every pair, reached once by changing the Quick Chat select and once by changing the Read replies select.
        for (const read of LEVELS) {
            await choose(mode, 'mode', read)
            for (const chat of LEVELS) {
                await choose(quick, 'quickChat', chat)
                await check(read, chat)
            }
        }
        for (const chat of LEVELS) {
            await choose(quick, 'quickChat', chat)
            for (const read of LEVELS) {
                await choose(mode, 'mode', read)
                await check(read, chat)
            }
        }
    })

    test('an assistant with no binding has no line', async () => {
        await seedVoices()
        const id = makeAssistant('Xena')
        const root = await openDetail(id)
        expect(root.textContent).not.toContain(t.quickChatAboveReplies)
    })

    test.each([
        ['en', languageEnglish], ['ko', languageKorean], ['cn', languageChinese], ['zh-Hant', languageChineseTraditional],
        ['vi', languageVietnamese], ['de', languageGerman], ['es', languageSpanish], ['ja', languageJapanese],
    ])('the line names the Read replies control of the %s table', (_code, table) => {
        expect(table.utility.voice.quickChatAboveReplies).toContain(table.utility.voice.readReplies)
    })
})

describe('T-M8: a pick that moves speech to a network destination asks first', () => {
    const starts: Array<[string, string, (id: string) => Promise<unknown>]> = [
        ['Off', 'off', (id) => setBinding(id, { selection: 'off' })],
        ['no binding', 'unset', async () => undefined],
        ['the device default while none is set', 'device-default', (id) => setBinding(id, { selection: 'device-default' })],
        ['a device voice', 'profile:V', (id) => setBinding(id, { selection: 'profile', profileId: 'V' })],
    ]

    test.each(starts)('from %s: the confirm names the origin, Cancel and Escape write nothing and show the stored choice, Continue writes once', async (_name, stored, start) => {
        await seedVoices()
        const id = makeAssistant('Xena')
        await start(id)
        const root = await openDetail(id)
        const select = byId(root, 'manager-voice-select') as HTMLSelectElement
        expect(select.value).toBe(stored)
        const base = voiceWrites()

        await setValue(select, 'profile:S')
        const confirm = byId(root, 'manager-voice-confirm')
        expect(confirm).not.toBeNull()
        expect(confirm!.textContent).toContain(ORIGIN_B)
        expect(confirm!.contains(document.activeElement)).toBe(true)
        await click(byId(root, 'manager-voice-confirm-cancel'))
        expect(byId(root, 'manager-voice-confirm')).toBeNull()
        expect(voiceWrites()).toBe(base)
        expect(select.value).toBe(stored)
        expect(document.activeElement).toBe(select)

        await setValue(select, 'profile:S')
        expect(byId(root, 'manager-voice-confirm')).not.toBeNull()
        await pressEscape()
        expect(byId(root, 'manager-voice-confirm')).toBeNull()
        expect(voiceWrites()).toBe(base)
        expect(select.value).toBe(stored)
        expect(document.activeElement).toBe(select)

        await setValue(select, 'profile:S')
        await click(byId(root, 'manager-voice-confirm-continue'))
        await vi.waitFor(() => expect(voiceWrites()).toBe(base + 1))
        expect(fileJson().bindings[id]).toMatchObject({ selection: 'profile', profileId: 'S' })
    })

    test('picking a device voice from Off needs no confirm and writes at once', async () => {
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'off' })
        const root = await openDetail(id)
        const base = voiceWrites()
        await setValue(byId(root, 'manager-voice-select'), 'profile:V')
        expect(byId(root, 'manager-voice-confirm')).toBeNull()
        await vi.waitFor(() => expect(voiceWrites()).toBe(base + 1))
        expect(fileJson().bindings[id]).toMatchObject({ selection: 'profile', profileId: 'V' })
    })

    test('the device default that is a server voice asks too, and Off never asks', async () => {
        await seedVoices()
        await setDefaultProfile('S')
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = await openDetail(id)
        const select = byId(root, 'manager-voice-select') as HTMLSelectElement
        await setValue(select, 'device-default')
        expect(byId(root, 'manager-voice-confirm')!.textContent).toContain(ORIGIN_B)
        await click(byId(root, 'manager-voice-confirm-cancel'))
        const base = voiceWrites()
        await setValue(select, 'off')
        expect(byId(root, 'manager-voice-confirm')).toBeNull()
        await vi.waitFor(() => expect(voiceWrites()).toBe(base + 1))
    })
})

describe('T-M5: a shared voice edit and Save as copy', () => {
    async function twoAssistants(selection: 'profile' | 'device-default'): Promise<{ x: string, y: string, root: HTMLElement }> {
        await seedVoices('a'.repeat(80))
        const x = makeAssistant('Xena')
        const y = makeAssistant('Yuri')
        if (selection === 'device-default') await setDefaultProfile('V')
        await setBinding(x, selection === 'profile' ? { selection, profileId: 'V' } : { selection })
        await setBinding(y, selection === 'profile' ? { selection, profileId: 'V' } : { selection })
        const root = await openDetail(x)
        return { x, y, root }
    }

    test('T-M5a: Save as copy moves only the editing assistant that used the profile directly', async () => {
        const { x, y, root } = await twoAssistants('profile')
        const before = fileJson()
        const base = voiceWrites()
        await setValue(byId(root, 'manager-voice-language'), 'fr-FR')
        const notice = byId(root, 'manager-voice-shared')
        expect(notice).not.toBeNull()
        expect(notice!.textContent).toContain('Yuri')
        expect(voiceWrites()).toBe(base)
        await click(byId(root, 'manager-voice-shared-copy'))
        await vi.waitFor(() => expect(fileJson().bindings[x].profileId).not.toBe('V'))
        const after = fileJson()
        const copyId = after.bindings[x].profileId as string
        expect(Object.keys(after.profiles).sort()).toEqual(['S', 'SA', 'V', copyId].sort())
        expect(after.profiles[copyId].language).toBe('fr-FR')
        expect((after.profiles[copyId].label as string).length).toBeLessThanOrEqual(80)
        expect(after.profiles[copyId].label).toMatch(/ \(copy\)$/)
        expect(after.profiles.V.language).toBe('en-US')
        expect(after.bindings[x]).toMatchObject({ selection: 'profile', profileId: copyId, mode: before.bindings[x].mode, quickChat: before.bindings[x].quickChat })
        expect(after.bindings[y]).toMatchObject({ selection: 'profile', profileId: 'V' })
        expect(after.defaultProfileId).toBeUndefined()
    })

    test('T-M5b: Save as copy of a voice reached through the device default moves only the editing assistant', async () => {
        const { x, y, root } = await twoAssistants('device-default')
        await setValue(byId(root, 'manager-voice-language'), 'fr-FR')
        expect(byId(root, 'manager-voice-shared')!.textContent).toContain('Yuri')
        await click(byId(root, 'manager-voice-shared-copy'))
        await vi.waitFor(() => expect(fileJson().bindings[x].selection).toBe('profile'))
        const after = fileJson()
        expect(after.bindings[x].profileId).not.toBe('V')
        expect(after.bindings[y]).toMatchObject({ selection: 'device-default' })
        expect(after.bindings[y].profileId).toBeUndefined()
        expect(after.defaultProfileId).toBe('V')
        expect(after.profiles.V.language).toBe('en-US')
    })

    test('T-M5c: a refused write of the edited copy leaves the editing assistant on the original and shows the failure', async () => {
        const { x, root } = await twoAssistants('profile')
        rig.refuseProfile = (id) => !['V', 'S', 'SA'].includes(id)
        await setValue(byId(root, 'manager-voice-language'), 'fr-FR')
        await click(byId(root, 'manager-voice-shared-copy'))
        await vi.waitFor(() => expect(byId(root, 'manager-voice-alert')).not.toBeNull())
        expect(byId(root, 'manager-voice-alert')!.textContent).toContain(t.writeFailed)
        expect(fileJson().bindings[x]).toMatchObject({ selection: 'profile', profileId: 'V' })
        expect(fileJson().profiles.V.language).toBe('en-US')
    })

    test('Change for all writes the edit to the shared voice', async () => {
        const { root } = await twoAssistants('profile')
        await setValue(byId(root, 'manager-voice-language'), 'fr-FR')
        await click(byId(root, 'manager-voice-shared-all'))
        await vi.waitFor(() => expect(fileJson().profiles.V.language).toBe('fr-FR'))
        expect(byId(root, 'manager-voice-shared')).toBeNull()
    })

    test('T-M5d: a dialog opened from an assistant that does not use the voice offers only Change for all', async () => {
        await seedVoices()
        const x = makeAssistant('Xena')
        const y = makeAssistant('Yuri')
        const z = makeAssistant('Zed')
        await setBinding(x, { selection: 'profile', profileId: 'V' })
        await setBinding(y, { selection: 'profile', profileId: 'V' })
        await setBinding(z, { selection: 'off' })
        const root = await openDetail(z)
        await openDialog(root)
        await click(byId(row(root, 'manager-voices-profile', 'profile-id', 'V'), 'manager-voices-profile-edit'))
        await setValue(byId(root, 'manager-voices-prof-language'), 'fr-FR')
        await click(byId(root, 'manager-voices-prof-save'))
        const notice = byId(root, 'manager-voice-shared')
        expect(notice).not.toBeNull()
        expect(notice!.textContent).toContain('Xena')
        expect(byId(root, 'manager-voice-shared-all')).not.toBeNull()
        expect(byId(root, 'manager-voice-shared-copy')).toBeNull()
    })
})

describe('Test voice', () => {
    test('T-U1: Play speaks the typed text once through the chosen voice and creates no conversation; Stop ends it', async () => {
        const speech = installSpeech()
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = await openDetail(id)
        const conversationBefore = utilityConversation.conversationId
        await setValue(byId(root, 'manager-voice-test-text'), 'Typed words.')
        await click(byId(root, 'manager-voice-test-play'))
        await vi.waitFor(() => expect(speech.spoken).toEqual(['Typed words.']))
        expect(utilityConversation.conversationId).toBe(conversationBefore)
        await click(byId(root, 'manager-voice-test-stop'))
        await vi.waitFor(() => expect(speech.cancel).toHaveBeenCalled())
        expect(speech.spoken).toHaveLength(1)
    })

    test('T-U8 (Voice section) and T4: with no speech engine the test says so and never builds an utterance', async () => {
        const speech = installSpeech({ engine: false })
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = await openDetail(id)
        await click(byId(root, 'manager-voice-test-play'))
        await vi.waitFor(() => expect(byId(root, 'manager-voice-test-notice')?.textContent).toContain(t.failNoDeviceSpeech))
        expect(speech.constructed.count).toBe(0)
    })

    /** A speech engine whose utterances the test can fail with an engine code. */
    function installFailingSpeech(): Array<{ onerror: ((event: { error?: string }) => void) | null }> {
        const utterances: Array<{ onerror: ((event: { error?: string }) => void) | null }> = []
        class Utterance {
            text: string
            voice = null
            lang = ''
            rate = 1
            pitch = 1
            onend: (() => void) | null = null
            onerror: ((event: { error?: string }) => void) | null = null
            constructor(text: string) { this.text = text }
        }
        vi.stubGlobal('SpeechSynthesisUtterance', Utterance)
        vi.stubGlobal('speechSynthesis', { getVoices: () => [], speak: (utterance: Utterance) => { utterances.push(utterance) }, cancel: vi.fn() })
        return utterances
    }

    async function failedTest(code: string): Promise<HTMLElement> {
        const utterances = installFailingSpeech()
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = await openDetail(id)
        await click(byId(root, 'manager-voice-test-play'))
        await vi.waitFor(() => expect(utterances).toHaveLength(1))
        utterances[0].onerror?.({ error: code })
        await tick()
        return root
    }

    test('T15: a language with no voice data shows the notice, and with a host channel a button that opens the speech settings', async () => {
        rig.channel = true
        const root = await failedTest('language-unavailable')
        await vi.waitFor(() => expect(byId(root, 'manager-voice-test-notice')?.textContent).toContain(t.failLanguageData))
        const action = byId(root, 'manager-voice-test-action')!
        expect(action.textContent?.trim()).toBe(t.openSpeechSettings)
        await click(action)
        expect(rig.openSpeechSettings).toHaveBeenCalledTimes(1)
    })

    test('T15: without a host channel the language notice has no button', async () => {
        rig.channel = false
        const root = await failedTest('language-unavailable')
        await vi.waitFor(() => expect(byId(root, 'manager-voice-test-notice')?.textContent).toContain(t.failLanguageData))
        expect(byId(root, 'manager-voice-test-action')).toBeNull()
    })

    test('T21: a hidden page ends the test stopped, with no notice', async () => {
        const root = await failedTest('hidden')
        expect(byId(root, 'manager-voice-test-notice')).toBeNull()
        expect((byId(root, 'manager-voice-test-play') as HTMLButtonElement).disabled).toBe(false)
        expect((byId(root, 'manager-voice-test-stop') as HTMLButtonElement).disabled).toBe(true)
    })

    test('without a voice the test asks for one and does not start', async () => {
        const speech = installSpeech()
        await seedVoices()
        const id = makeAssistant('Xena')
        const root = await openDetail(id)
        expect(byId(root, 'manager-voice-test')!.textContent).toContain(t.testNeedsVoice)
        await click(byId(root, 'manager-voice-test-play'))
        expect(speech.spoken).toEqual([])
    })
})

describe('T15: the voice field of a voice form follows its connection kind', () => {
    interface FakeVoice { name: string, lang?: string, installed?: boolean, network?: boolean }
    function installVoices(voices: FakeVoice[]): void {
        class Utterance {
            voice = null
            lang = ''
            rate = 1
            pitch = 1
            onend = null
            onerror = null
            constructor(public text: string) {}
        }
        vi.stubGlobal('SpeechSynthesisUtterance', Utterance)
        vi.stubGlobal('speechSynthesis', { getVoices: () => voices, speak: () => {}, cancel: vi.fn() })
    }

    const DEVICE_VOICES: FakeVoice[] = [
        { name: 'Zed', lang: 'en-US' },
        { name: 'Amy', lang: 'en-US' },
        { name: 'Minjun', lang: 'ko-KR' },
        { name: 'Free' },
        { name: 'Net', lang: 'en-GB', network: true },
        { name: 'Nodata', lang: 'de-DE', installed: false },
    ]

    async function openForm(profileId: string | null, connectionId: string): Promise<{ root: HTMLElement, field: HTMLElement }> {
        await seedVoices()
        await upsertProfile('G', { connectionId: 'dev', label: 'Gone', voice: 'Gone voice' })
        const id = makeAssistant('Xena')
        const root = await openDetail(id)
        await openDialog(root)
        if (profileId === null) {
            await click(byId(root, 'manager-voices-add-profile'))
            await setValue(byId(root, 'manager-voices-prof-connection'), connectionId)
        } else {
            await click(byId(row(root, 'manager-voices-profile', 'profile-id', profileId), 'manager-voices-profile-edit'))
        }
        await tick()
        return { root, field: byId(root, 'manager-voices-prof-voice')! }
    }

    test('a device connection offers a select: the default first, then installed voices grouped by language, network and data-less voices left out', async () => {
        installVoices(DEVICE_VOICES)
        const { root } = await openForm(null, 'dev')
        await vi.waitFor(() => expect(byId(root, 'manager-voices-prof-voice')!.querySelectorAll('option').length).toBeGreaterThan(1))
        const field = byId(root, 'manager-voices-prof-voice') as HTMLSelectElement
        expect(field.tagName).toBe('SELECT')
        const options = Array.from(field.querySelectorAll('option'))
        expect(options.map((option) => option.value)).toEqual(['', 'Amy', 'Zed', 'Minjun', 'Free'])
        expect(options[0].textContent?.trim()).toBe(t.profileVoiceDefault)
        const groups = Array.from(field.querySelectorAll('optgroup'))
        expect(groups.map((group) => Array.from(group.querySelectorAll('option')).map((option) => option.value))).toEqual([['Amy', 'Zed'], ['Minjun']])
        expect(groups.every((group) => group.label.length > 0)).toBe(true)
        expect(options[1].textContent?.trim()).toBe(t.deviceVoiceOption('Amy', 'en-US'))
        expect(field.value).toBe('')
    })

    test('L70: online voices are listed only after the warning is accepted, and the switch is there only where the phone speaks', async () => {
        const { setOnlineVoicesAllowed, onlineVoicesAllowed } = await import('src/ts/process/utility/speech/onlineVoices')
        installVoices(DEVICE_VOICES)
        rig.channel = true
        try {
            const { root } = await openForm(null, 'dev')
            const values = () => Array.from(byId(root, 'manager-voices-prof-voice')!.querySelectorAll('option')).map((option) => option.value)
            const box = () => byId(root, 'manager-voices-prof-online') as HTMLInputElement
            await vi.waitFor(() => expect(values()).toContain('Amy'))
            expect(values()).not.toContain('Net')

            await click(box())
            expect(byId(root, 'manager-voice-confirm')!.textContent).toContain(t.onlineVoicesWarning)
            await click(byId(root, 'manager-voice-confirm-cancel'))
            expect(box().checked).toBe(false)
            expect(onlineVoicesAllowed()).toBe(false)

            await click(box())
            expect(onlineVoicesAllowed()).toBe(false)
            await click(byId(root, 'manager-voice-confirm-continue'))
            expect(onlineVoicesAllowed()).toBe(true)
            await vi.waitFor(() => expect(values()).toContain('Net'))
            expect(box().checked).toBe(true)
            const net = Array.from(byId(root, 'manager-voices-prof-voice')!.querySelectorAll('option')).find((option) => option.value === 'Net')
            expect(net?.textContent?.trim()).toBe(t.deviceVoiceOnline(t.deviceVoiceOption('Net', 'en-GB')))

            await click(box())
            expect(onlineVoicesAllowed()).toBe(false)
            await vi.waitFor(() => expect(values()).not.toContain('Net'))
        } finally {
            rig.channel = false
            setOnlineVoicesAllowed(false)
        }
    })

    test('a page without the phone\'s speech engine offers no switch for online voices', async () => {
        installVoices(DEVICE_VOICES)
        const { root } = await openForm(null, 'dev')
        expect(byId(root, 'manager-voices-prof-online')).toBeNull()
    })

    test('a server connection keeps the free text input for the voice name the server expects', async () => {
        installVoices(DEVICE_VOICES)
        const { field } = await openForm(null, 'srvB')
        expect(field.tagName).toBe('INPUT')
    })

    test('a stored voice the device no longer lists is kept and shown as missing; saving another edit keeps it', async () => {
        installVoices(DEVICE_VOICES)
        const { root } = await openForm('G', 'dev')
        await vi.waitFor(() => expect(byId(root, 'manager-voices-prof-voice')!.querySelectorAll('option').length).toBeGreaterThan(2))
        const field = byId(root, 'manager-voices-prof-voice') as HTMLSelectElement
        const missing = Array.from(field.querySelectorAll('option')).find((option) => option.value === 'Gone voice')
        expect(missing?.textContent?.trim()).toBe(t.deviceVoiceMissing('Gone voice'))
        expect(field.value).toBe('Gone voice')
        const base = voiceWrites()
        await setValue(byId(root, 'manager-voices-prof-name'), 'Renamed')
        await click(byId(root, 'manager-voices-prof-save'))
        await vi.waitFor(() => expect(voiceWrites()).toBe(base + 1))
        expect(fileJson().profiles.G.voice).toBe('Gone voice')
        expect(fileJson().profiles.G.label).toBe('Renamed')
    })

    test('a device with no listed voice says so and keeps the default choice', async () => {
        installVoices([])
        const { root } = await openForm(null, 'dev')
        await vi.waitFor(() => expect(byId(root, 'manager-voices-prof-voice-none')).not.toBeNull())
        expect(byId(root, 'manager-voices-prof-voice-none')!.textContent).toContain(t.deviceVoicesNone)
        expect((byId(root, 'manager-voices-prof-voice') as HTMLSelectElement).value).toBe('')
    })

    test('picking a listed voice saves its id', async () => {
        installVoices(DEVICE_VOICES)
        const { root } = await openForm(null, 'dev')
        await vi.waitFor(() => expect(byId(root, 'manager-voices-prof-voice')!.querySelectorAll('option').length).toBeGreaterThan(1))
        await setValue(byId(root, 'manager-voices-prof-voice'), 'Minjun')
        const base = voiceWrites()
        await click(byId(root, 'manager-voices-prof-save'))
        await vi.waitFor(() => expect(voiceWrites()).toBe(base + 1))
        expect(Object.values(fileJson().profiles).filter((profile) => profile.voice === 'Minjun')).toHaveLength(1)
    })
})

describe('T-M2: allowPrivate is a per-connection decision, through the real transport selection', () => {
    function stubFetch() {
        const fetcher = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'audio/mpeg' } }))
        vi.stubGlobal('fetch', fetcher)
        return fetcher
    }

    test('Test voice on a server that does not allow private addresses is blocked before any request; on the one that does, one request goes out', async () => {
        const fetcher = stubFetch()
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'S' })
        const root = await openDetail(id)
        await click(byId(root, 'manager-voice-test-play'))
        await vi.waitFor(() => expect(byId(root, 'manager-voice-test-notice')?.textContent).toContain(t.failPrivate))
        expect(fetcher).not.toHaveBeenCalled()
        await unmount(mounted[0].instance as never)
        mounted[0].target.remove()
        mounted.splice(0)

        await setBinding(id, { selection: 'profile', profileId: 'SA' })
        const again = await openDetail(id)
        await click(byId(again, 'manager-voice-test-play'))
        await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1))
    })

    test('toggling one connection\'s switch writes only that connection\'s settings', async () => {
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'SA' })
        const root = await openDetail(id)
        await openDialog(root)
        await click(byId(row(root, 'manager-voices-connection', 'connection-id', 'srvA'), 'manager-voices-connection-edit'))
        const toggle = byId(root, 'manager-voices-conn-allow-private')!
        expect(toggle.getAttribute('aria-checked')).toBe('true')
        const before = fileJson()
        await click(toggle)
        expect(toggle.getAttribute('aria-checked')).toBe('false')
        await click(byId(root, 'manager-voices-conn-save'))
        await vi.waitFor(() => expect(fileJson().connections.srvA.settings?.allowPrivate).toBe(false))
        const after = fileJson()
        expect(after.connections.srvA.settings).toEqual({ ...before.connections.srvA.settings, allowPrivate: false })
        expect(after.connections.srvB).toEqual(before.connections.srvB)
        expect(after.connections.srvB.settings).toMatchObject({ allowPrivate: false, keep: [1] })
    })
})

describe('the dialog', () => {
    test('T-M1: a server address edit to another origin lists the destination; Cancel and Escape write nothing; Continue writes once', async () => {
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'S' })
        const root = await openDetail(id)
        await openDialog(root)
        await click(byId(row(root, 'manager-voices-connection', 'connection-id', 'srvB'), 'manager-voices-connection-edit'))
        const base = voiceWrites()
        const url = byId(root, 'manager-voices-conn-url') as HTMLInputElement
        await setValue(url, 'http://10.0.0.9:9000/v1')
        await click(byId(root, 'manager-voices-conn-save'))
        const confirm = byId(root, 'manager-voice-confirm')
        expect(confirm).not.toBeNull()
        expect(confirm!.textContent).toContain('http://10.0.0.9:9000')
        await click(byId(root, 'manager-voice-confirm-cancel'))
        expect(voiceWrites()).toBe(base)
        expect(byId(root, 'manager-voice-confirm')).toBeNull()

        await click(byId(root, 'manager-voices-conn-save'))
        expect(byId(root, 'manager-voice-confirm')).not.toBeNull()
        await pressEscape()
        expect(voiceWrites()).toBe(base)
        expect(byId(root, 'manager-voice-confirm')).toBeNull()
        expect(root.querySelector('[role="dialog"]')).not.toBeNull()
        expect(document.activeElement).toBe(url)

        await click(byId(root, 'manager-voices-conn-save'))
        await click(byId(root, 'manager-voice-confirm-continue'))
        await vi.waitFor(() => expect(voiceWrites()).toBe(base + 1))
        expect(fileJson().connections.srvB.settings).toMatchObject({ baseUrl: 'http://10.0.0.9:9000/v1', keep: [1] })
    })

    describe.each(['select', 'button'] as const)('T-M7: a device default change through the %s', (control) => {
        async function change(root: HTMLElement, profileId: string | null): Promise<void> {
            if (control === 'select') {
                await setValue(byId(root, 'manager-voices-default'), profileId ?? '')
            } else {
                await click(byId(row(root, 'manager-voices-profile', 'profile-id', profileId!), 'manager-voices-profile-make-default'))
            }
        }

        test.each([['a device voice', 'V'], ['none', null]])('from %s to a server voice: the confirm names the origin; Cancel writes nothing; Continue writes once', async (_name, from) => {
            await seedVoices()
            if (from !== null) await setDefaultProfile(from)
            const id = makeAssistant('Dee')
            await setBinding(id, { selection: 'device-default' })
            const root = await openDetail(id)
            await openDialog(root)
            const base = voiceWrites()
            await change(root, 'S')
            expect(byId(root, 'manager-voice-confirm')!.textContent).toContain(ORIGIN_B)
            await click(byId(root, 'manager-voice-confirm-cancel'))
            expect(voiceWrites()).toBe(base)
            expect(fileJson().defaultProfileId).toBe(from ?? undefined)
            expect((byId(root, 'manager-voices-default') as HTMLSelectElement).value).toBe(from ?? '')

            await change(root, 'S')
            await click(byId(root, 'manager-voice-confirm-continue'))
            await vi.waitFor(() => expect(voiceWrites()).toBe(base + 1))
            expect(fileJson().defaultProfileId).toBe('S')
        })

        test('making a device voice the default from a server voice shows no confirm', async () => {
            await seedVoices()
            await setDefaultProfile('S')
            const id = makeAssistant('Dee')
            await setBinding(id, { selection: 'device-default' })
            const root = await openDetail(id)
            await openDialog(root)
            const base = voiceWrites()
            await change(root, 'V')
            expect(byId(root, 'manager-voice-confirm')).toBeNull()
            await vi.waitFor(() => expect(voiceWrites()).toBe(base + 1))
            expect(fileJson().defaultProfileId).toBe('V')
        })
    })

    test('T-M9: a server voice with no voice name is refused and nothing is written', async () => {
        await seedVoices()
        const id = makeAssistant('Xena')
        const root = await openDetail(id)
        await openDialog(root)
        const base = voiceWrites()
        await click(byId(root, 'manager-voices-add-profile'))
        await setValue(byId(root, 'manager-voices-prof-connection'), 'srvB')
        await setValue(byId(root, 'manager-voices-prof-voice'), '')
        await click(byId(root, 'manager-voices-prof-save'))
        expect(byId(root, 'manager-voices-form-error')!.textContent).toContain(t.voiceRequired)
        expect(voiceWrites()).toBe(base)

        await setValue(byId(root, 'manager-voices-prof-voice'), 'alloy')
        await click(byId(root, 'manager-voices-prof-save'))
        await vi.waitFor(() => expect(voiceWrites()).toBe(base + 1))
        const made = Object.values(fileJson().profiles).filter((profile) => profile.voice === 'alloy')
        expect(made).toHaveLength(1)
        expect(made[0].connectionId).toBe('srvB')
    })

    test('T-M6: focus enters the dialog, its ancestors are never inert, the manager roots are, Escape closes the form then the dialog and focus returns', async () => {
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = await openDetail(id)
        const trigger = byId(root, 'manager-voice-manage')!
        await openDialog(root)
        const dialog = root.querySelector<HTMLElement>('[role="dialog"]')!
        expect(dialog.contains(document.activeElement)).toBe(true)
        for (let node: Element | null = dialog; node !== null; node = node.parentElement) {
            expect(node.hasAttribute('inert'), node.tagName).toBe(false)
        }
        for (const part of ['manager-header', 'manager-body']) {
            expect(root.querySelector(`[data-part="${part}"]`)!.hasAttribute('inert'), part).toBe(true)
        }
        expect(byId(root, 'manager-tabs')!.hasAttribute('inert')).toBe(true)

        const edit = byId(row(root, 'manager-voices-profile', 'profile-id', 'V'), 'manager-voices-profile-edit')!
        await click(edit)
        expect(byId(root, 'manager-voices-prof-save')).not.toBeNull()
        await pressEscape()
        expect(byId(root, 'manager-voices-prof-save')).toBeNull()
        expect(root.querySelector('[role="dialog"]')).not.toBeNull()
        expect(document.activeElement).toBe(edit)

        await pressEscape()
        expect(root.querySelector('[role="dialog"]')).toBeNull()
        expect(document.activeElement).toBe(trigger)
        expect(root.querySelector('[data-part="manager-body"]')!.hasAttribute('inert')).toBe(false)
    })

    test('a connection no profile uses is removed at once; a voice that assistants use asks who goes quiet first', async () => {
        await seedVoices()
        await upsertConnection('spare', { adapter: 'device-speech', label: 'Spare' })
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = await openDetail(id)
        await openDialog(root)
        await click(byId(row(root, 'manager-voices-connection', 'connection-id', 'spare'), 'manager-voices-connection-remove'))
        await vi.waitFor(() => expect(fileJson().connections.spare).toBeUndefined())

        await click(byId(row(root, 'manager-voices-profile', 'profile-id', 'V'), 'manager-voices-profile-remove'))
        expect(byId(root, 'manager-voice-confirm')!.textContent).toContain('Xena')
        expect(fileJson().profiles.V).toBeDefined()
        await click(byId(root, 'manager-voice-confirm-continue'))
        await vi.waitFor(() => expect(fileJson().profiles.V).toBeUndefined())
    })

    test('Repair: a request for the voice section focuses its heading once', async () => {
        await seedVoices()
        const id = makeAssistant('Xena')
        const root = await openDetail(id, { focusVoice: true })
        await vi.waitFor(() => expect(document.activeElement).toBe(byId(root, 'manager-voice-heading')))
    })
})

describe('Remediation r1: display integrity of the Voice section', () => {
    test('F2: an edit made while a pick confirm is open dismisses it and the select shows the stored voice again', async () => {
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = await openDetail(id)
        const select = byId(root, 'manager-voice-select') as HTMLSelectElement
        await setValue(select, 'profile:S')
        expect(byId(root, 'manager-voice-confirm')).not.toBeNull()
        await setValue(byId(root, 'manager-voice-language'), 'fr-FR')
        await vi.waitFor(() => expect(fileJson().profiles.V.language).toBe('fr-FR'))
        expect(byId(root, 'manager-voice-confirm')).toBeNull()
        expect(select.value).toBe('profile:V')
        expect(fileJson().bindings[id]).toMatchObject({ selection: 'profile', profileId: 'V' })
    })

    test('F2: a new pick that drops a staged shared edit puts the language input back to the stored value', async () => {
        await seedVoices()
        const x = makeAssistant('Xena')
        const y = makeAssistant('Yuri')
        await setBinding(x, { selection: 'profile', profileId: 'V' })
        await setBinding(y, { selection: 'profile', profileId: 'V' })
        const root = await openDetail(x)
        const input = byId(root, 'manager-voice-language') as HTMLInputElement
        await setValue(input, 'fr-FR')
        expect(byId(root, 'manager-voice-shared')).not.toBeNull()
        await setValue(byId(root, 'manager-voice-select'), 'off')
        await vi.waitFor(() => expect(fileJson().bindings[x].selection).toBe('off'))
        expect(byId(root, 'manager-voice-shared')).toBeNull()
        expect(input.value).toBe('en-US')
        expect(fileJson().profiles.V.language).toBe('en-US')
    })

    test('E5: a refused profile write puts the language and rate inputs back to the stored values', async () => {
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = await openDetail(id)
        rig.refuseProfile = (profile) => profile === 'V'
        const languageInput = byId(root, 'manager-voice-language') as HTMLInputElement
        await setValue(languageInput, 'fr-FR')
        await vi.waitFor(() => expect(byId(root, 'manager-voice-alert')).not.toBeNull())
        expect(languageInput.value).toBe('en-US')
        const rateInput = byId(root, 'manager-voice-rate') as HTMLInputElement
        await setValue(rateInput, '1.8')
        await vi.waitFor(() => expect(rateInput.value).toBe('1.2'))
        expect(fileJson().profiles.V.language).toBe('en-US')
    })

    test('V3: the speaking rate slider takes the theme accent, not the browser default', async () => {
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = await openDetail(id)
        expect(byId(root, 'manager-voice-rate')!.className).toContain('accent-selected')
    })

    test('E4: a Test voice still preparing when the section is torn down is stopped, not left speaking', async () => {
        const speech = installSpeech()
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'V' })
        const root = await openDetail(id)
        byId(root, 'manager-voice-test-play')!.click()
        await unmount(mounted[0].instance as never)
        mounted[0].target.remove()
        mounted.splice(0)
        await vi.waitFor(() => expect(speech.cancel).toHaveBeenCalled())
        expect(root.isConnected).toBe(false)
    })

    test('V2: with no connection Add voice stays reachable, says why and opens nothing', async () => {
        const id = makeAssistant('Xena')
        const root = await openDetail(id)
        await openDialog(root)
        const add = byId(root, 'manager-voices-add-profile')!
        expect(add.getAttribute('aria-disabled')).toBe('true')
        expect(add.hasAttribute('disabled')).toBe(false)
        const hint = byId(root, 'manager-voices-add-profile-hint')!
        expect(hint.textContent).toBe(t.addProfileNeedsConnection)
        expect(add.getAttribute('aria-describedby')).toBe(hint.id)
        await click(add)
        expect(byId(root, 'manager-voices-prof-save')).toBeNull()
    })
})

describe('speech route on a Node-served page', () => {
    const LOOP = 'http://127.0.0.1:8880'
    const PUBLIC = 'https://tts.example.com'

    const lines = (root: HTMLElement): string[] => Array.from(byId(root, 'manager-voice-confirm')!.querySelectorAll('p'), (line) => line.textContent ?? '')

    async function connectionDialog(): Promise<HTMLElement> {
        const id = makeAssistant('Xena')
        const root = await openDetail(id)
        await openDialog(root)
        return root
    }

    async function editConnection(root: HTMLElement, id: string): Promise<void> {
        await click(byId(row(root, 'manager-voices-connection', 'connection-id', id), 'manager-voices-connection-edit'))
    }

    /** A speech server connection as the writers store it, with a named voice that uses it. */
    async function seedRoute(address: string, route?: string): Promise<void> {
        await upsertConnection('r', {
            adapter: 'openai-speech',
            label: 'Route server',
            settings: { baseUrl: `${address}/v1`, model: 'tts-1', format: 'mp3', allowPrivate: true, ...(route === undefined ? {} : { route }) },
        })
        await upsertProfile('R', { connectionId: 'r', label: 'Route voice', voice: 'nova' })
    }

    const stored = (id = 'r') => fileJson().connections[id].settings

    async function added(root: HTMLElement, address: string): Promise<Entry | undefined> {
        const before = Object.keys(fileJson().connections)
        const base = voiceWrites()
        await click(byId(root, 'manager-voices-add-connection'))
        await setValue(byId(root, 'manager-voices-conn-kind'), 'server')
        await setValue(byId(root, 'manager-voices-conn-url'), address)
        await click(byId(root, 'manager-voices-conn-save'))
        await vi.waitFor(() => expect(voiceWrites()).toBe(base + 1))
        const id = Object.keys(fileJson().connections).find((key) => !before.includes(key))!
        return fileJson().connections[id].settings
    }

    test('T12a: a new speech server saved on a Node page goes through the server', async () => {
        rig.node = true
        await seedVoices()
        const root = await connectionDialog()
        expect(await added(root, `${PUBLIC}/v1`)).toMatchObject({ route: 'server' })
    })

    test('T12b and T12c: an edit that does not change the route names no route member', async () => {
        rig.node = true
        await seedRoute(PUBLIC)
        const root = await connectionDialog()
        await editConnection(root, 'r')
        await setValue(byId(root, 'manager-voices-conn-name'), 'Renamed')
        await click(byId(root, 'manager-voices-conn-save'))
        await vi.waitFor(() => expect(fileJson().connections.r.label).toBe('Renamed'))
        expect(stored()).not.toHaveProperty('route')
    })

    test('T12c: an unknown stored route shows "This browser" and survives a label and an address edit', async () => {
        rig.node = true
        await seedRoute(PUBLIC, 'someday')
        const root = await connectionDialog()
        await editConnection(root, 'r')
        expect((byId(root, 'manager-voices-conn-route') as HTMLSelectElement).value).toBe('browser')
        await setValue(byId(root, 'manager-voices-conn-name'), 'Renamed')
        await click(byId(root, 'manager-voices-conn-save'))
        await vi.waitFor(() => expect(fileJson().connections.r.label).toBe('Renamed'))
        expect(stored()).toMatchObject({ route: 'someday' })

        await editConnection(root, 'r')
        await setValue(byId(root, 'manager-voices-conn-url'), 'https://other.example.com/v1')
        await click(byId(root, 'manager-voices-conn-save'))
        await click(byId(root, 'manager-voice-confirm-continue'))
        await vi.waitFor(() => expect(stored()).toMatchObject({ baseUrl: 'https://other.example.com/v1' }))
        expect(stored()).toMatchObject({ route: 'someday' })
    })

    test('T12d and T12e: the select writes the route and its removal, and a change to device removes it', async () => {
        rig.node = true
        await seedRoute(PUBLIC)
        const root = await connectionDialog()

        await editConnection(root, 'r')
        await setValue(byId(root, 'manager-voices-conn-route'), 'server')
        await click(byId(root, 'manager-voices-conn-save'))
        await click(byId(root, 'manager-voice-confirm-continue'))
        await vi.waitFor(() => expect(stored()).toMatchObject({ route: 'server' }))

        await editConnection(root, 'r')
        await setValue(byId(root, 'manager-voices-conn-route'), 'browser')
        await click(byId(root, 'manager-voices-conn-save'))
        await click(byId(root, 'manager-voice-confirm-continue'))
        await vi.waitFor(() => expect(stored()).not.toHaveProperty('route'))

        await editConnection(root, 'r')
        await setValue(byId(root, 'manager-voices-conn-route'), 'server')
        await click(byId(root, 'manager-voices-conn-save'))
        await click(byId(root, 'manager-voice-confirm-continue'))
        await vi.waitFor(() => expect(stored()).toMatchObject({ route: 'server' }))

        await editConnection(root, 'r')
        await setValue(byId(root, 'manager-voices-conn-kind'), 'device')
        await click(byId(root, 'manager-voices-conn-save'))
        await click(byId(root, 'manager-voice-confirm-continue'))
        await vi.waitFor(() => expect(fileJson().connections.r.adapter).toBe('device-speech'))
        expect(stored() ?? {}).not.toHaveProperty('route')
    })

    test('T12: a new device connection stores no route', async () => {
        rig.node = true
        await seedVoices()
        const root = await connectionDialog()
        const before = Object.keys(fileJson().connections)
        await click(byId(root, 'manager-voices-add-connection'))
        await click(byId(root, 'manager-voices-conn-save'))
        await vi.waitFor(() => expect(Object.keys(fileJson().connections).length).toBe(before.length + 1))
        const id = Object.keys(fileJson().connections).find((key) => !before.includes(key))!
        expect(fileJson().connections[id].settings ?? {}).not.toHaveProperty('route')
    })

    test('T12f and T15: in an app there is no route control, a stored route is kept, and the confirm keeps its exact lines', async () => {
        await seedRoute(PUBLIC, 'server')
        const root = await connectionDialog()
        await editConnection(root, 'r')
        expect(byId(root, 'manager-voices-conn-route')).toBeNull()
        await setValue(byId(root, 'manager-voices-conn-url'), 'https://other.example.com/v1')
        await click(byId(root, 'manager-voices-conn-save'))
        expect(lines(root)).toEqual([
            t.confirmNetwork('https://other.example.com'),
            t.confirmDestination(PUBLIC, 'https://other.example.com'),
            t.confirmVoiceReset,
        ])
        await click(byId(root, 'manager-voice-confirm-continue'))
        await vi.waitFor(() => expect(stored()).toMatchObject({ baseUrl: 'https://other.example.com/v1' }))
        expect(stored()).toMatchObject({ route: 'server' })

        const fresh = await added(root, `${PUBLIC}/v1`)
        expect(fresh).not.toHaveProperty('route')
    })

    test('T14: the select asks in both directions, Cancel writes nothing, and the lines name the sender and the machine', async () => {
        rig.node = true
        await seedRoute(LOOP)
        const root = await connectionDialog()
        await editConnection(root, 'r')
        const select = byId(root, 'manager-voices-conn-route') as HTMLSelectElement
        const help = () => byId(root, 'manager-voices-conn-route-help')!.textContent
        expect(help()).toBe(t.loopbackBrowser)
        expect(select.getAttribute('aria-describedby')).toBe(byId(root, 'manager-voices-conn-route-help')!.id)
        await setValue(select, 'server')
        expect(help()).toBe(t.loopbackServer)
        expect(byId(root, 'manager-voices-conn-form')!.textContent).toContain(t.allowPrivateHelpServer)

        const base = voiceWrites()
        await click(byId(root, 'manager-voices-conn-save'))
        expect(lines(root)).toContain(t.confirmViaServer(LOOP))
        expect(lines(root)).toContain(t.loopbackServer)
        expect(lines(root)).toContain(t.confirmOffDevice)
        await click(byId(root, 'manager-voice-confirm-cancel'))
        expect(voiceWrites()).toBe(base)

        await click(byId(root, 'manager-voices-conn-save'))
        await click(byId(root, 'manager-voice-confirm-continue'))
        await vi.waitFor(() => expect(voiceWrites()).toBe(base + 1))
        expect(stored()).toMatchObject({ route: 'server' })

        await editConnection(root, 'r')
        await setValue(byId(root, 'manager-voices-conn-route'), 'browser')
        await click(byId(root, 'manager-voices-conn-save'))
        expect(lines(root)).toContain(t.confirmViaBrowser(LOOP))
        expect(lines(root)).toContain(t.loopbackBrowser)
        await click(byId(root, 'manager-voice-confirm-cancel'))
        expect(voiceWrites()).toBe(base + 1)
    })

    test('T14: a route change of a connection no voice uses saves at once', async () => {
        rig.node = true
        await upsertConnection('r', { adapter: 'openai-speech', settings: { baseUrl: `${PUBLIC}/v1`, model: 'tts-1', format: 'mp3', allowPrivate: false } })
        const root = await connectionDialog()
        await editConnection(root, 'r')
        const base = voiceWrites()
        await setValue(byId(root, 'manager-voices-conn-route'), 'server')
        await click(byId(root, 'manager-voices-conn-save'))
        expect(byId(root, 'manager-voice-confirm')).toBeNull()
        await vi.waitFor(() => expect(voiceWrites()).toBe(base + 1))
        expect(stored()).toMatchObject({ route: 'server' })
    })

    test('T14b: turning a device connection in use into a speech server asks first; naming the voice afterwards does not', async () => {
        rig.node = true
        await upsertConnection('d', { adapter: 'device-speech', label: 'Dev' })
        await upsertProfile('N', { connectionId: 'd', label: 'Nameless' })
        const root = await connectionDialog()

        await editConnection(root, 'd')
        await setValue(byId(root, 'manager-voices-conn-kind'), 'server')
        await setValue(byId(root, 'manager-voices-conn-url'), `${LOOP}/v1`)
        const base = voiceWrites()
        await click(byId(root, 'manager-voices-conn-save'))
        expect(byId(root, 'manager-voice-confirm')).not.toBeNull()
        expect(lines(root)).toContain(t.confirmViaServer(LOOP))
        expect(lines(root)).toContain(t.loopbackServer)
        await click(byId(root, 'manager-voice-confirm-cancel'))
        expect(voiceWrites()).toBe(base)
        await click(byId(root, 'manager-voices-conn-save'))
        await click(byId(root, 'manager-voice-confirm-continue'))
        await vi.waitFor(() => expect(voiceWrites()).toBe(base + 1))

        await editConnection(root, 'd')
        await setValue(byId(root, 'manager-voices-conn-route'), 'browser')
        await click(byId(root, 'manager-voices-conn-save'))
        expect(lines(root)).toContain(t.confirmViaBrowser(LOOP))
        expect(lines(root)).toContain(t.loopbackBrowser)
        await click(byId(root, 'manager-voice-confirm-continue'))
        await vi.waitFor(() => expect(voiceWrites()).toBe(base + 2))

        await click(byId(row(root, 'manager-voices-profile', 'profile-id', 'N'), 'manager-voices-profile-edit'))
        await setValue(byId(root, 'manager-voices-prof-voice'), 'alloy')
        await click(byId(root, 'manager-voices-prof-save'))
        expect(byId(root, 'manager-voice-confirm')).toBeNull()
        await vi.waitFor(() => expect(voiceWrites()).toBe(base + 3))
    })
})

describe('the screens pass the page kind on a Node-served page', () => {
    const PUBLIC = 'https://tts.example.com'
    const lines = (root: HTMLElement): string[] => Array.from(byId(root, 'manager-voice-confirm')?.querySelectorAll('p') ?? [], (line) => line.textContent ?? '')

    async function seedSenders(): Promise<void> {
        const settings = { baseUrl: `${PUBLIC}/v1`, model: 'm', format: 'mp3', allowPrivate: false }
        await upsertConnection('b', { adapter: 'openai-speech', label: 'B', settings })
        await upsertConnection('s', { adapter: 'openai-speech', label: 'S', settings: { ...settings, route: 'server' } })
        await upsertProfile('bare', { connectionId: 's', label: 'Bare' })
        await upsertProfile('pb', { connectionId: 'b', label: 'PB', voice: 'nova' })
        await upsertProfile('ps', { connectionId: 's', label: 'PS', voice: 'nova' })
    }

    afterEach(() => setNodeLibrarySourceForTests())

    test("an assistant's pick asks about the server", async () => {
        rig.node = true
        await seedSenders()
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'pb' })
        const root = await openDetail(id)
        await setValue(byId(root, 'manager-voice-select'), 'profile:ps')
        expect(lines(root)).toEqual([t.confirmViaServer(PUBLIC)])
    })

    test('the device default asks about the server', async () => {
        rig.node = true
        await seedSenders()
        const root = await openDialog(await openDetail(makeAssistant('Xena')))
        await setValue(byId(root, 'manager-voices-default'), 'bare')
        expect(lines(root)).toContain(t.confirmViaServer(PUBLIC))
    })

    test('a voice moved to another connection asks about the server', async () => {
        rig.node = true
        await seedSenders()
        const root = await openDialog(await openDetail(makeAssistant('Xena')))
        await click(byId(row(root, 'manager-voices-profile', 'profile-id', 'pb'), 'manager-voices-profile-edit'))
        await setValue(byId(root, 'manager-voices-prof-connection'), 's')
        await click(byId(root, 'manager-voices-prof-save'))
        expect(lines(root)).toContain(t.confirmViaServer(PUBLIC))
    })

    test('Test voice of a server-route connection goes only through the server', async () => {
        rig.node = true
        await seedSenders()
        const urls: string[] = []
        const direct: string[] = []
        setNodeLibrarySourceForTests({ origin: 'http://page', authHeader: async () => 'x', fetch: async (url) => { urls.push(url); return new Response('no', { status: 404 }) } })
        vi.stubGlobal('fetch', async (url: string) => { direct.push(String(url)); throw new TypeError('x') })
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'ps' })
        const root = await openDetail(id)
        direct.length = 0
        await click(byId(root, 'manager-voice-test-play'))
        await vi.waitFor(() => expect(urls.length + direct.length).toBeGreaterThan(0))
        expect(urls).toEqual(['http://page/proxy-library'])
        expect(direct).toEqual([])
    })
})

describe('online browser voices on a Node-served page (MC-16698)', () => {
    function installMixed(): void {
        const voices = [{ name: 'Sam', lang: 'en-US', localService: true }, { name: 'Cloud', lang: 'en-US', localService: false }]
        vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} })
        vi.stubGlobal('speechSynthesis', { getVoices: () => voices, speak: () => {}, cancel: vi.fn() })
    }

    async function profileVoices(): Promise<string[]> {
        await upsertConnection('dev', { adapter: 'device-speech', label: 'This device' })
        await upsertProfile('G', { connectionId: 'dev', label: 'Plain device voice' })
        const root = await openDialog(await openDetail(makeAssistant('Xena')))
        await click(byId(row(root, 'manager-voices-profile', 'profile-id', 'G'), 'manager-voices-profile-edit'))
        const select = byId(root, 'manager-voices-prof-voice') as HTMLSelectElement
        await vi.waitFor(() => expect(select.querySelector('option[value="Sam"]')).not.toBeNull())
        return Array.from(select.options, (option) => option.value)
    }

    test('R: the voice form offers no online voice', async () => {
        rig.node = true
        installMixed()
        expect(await profileVoices()).toEqual(['', 'Sam'])
    })

    test('G: off a Node page the voice form offers it', async () => {
        installMixed()
        expect(await profileVoices()).toEqual(['', 'Cloud', 'Sam'])
    })

    test('R: the Voice section counts a saved online voice as missing and offers only installed ones', async () => {
        rig.node = true
        installMixed()
        await upsertConnection('dev', { adapter: 'device-speech', label: 'This device' })
        await upsertProfile('G', { connectionId: 'dev', label: 'Online', voice: 'Cloud' })
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId: 'G' })
        const root = await openDetail(id)
        await vi.waitFor(() => expect(byId(root, 'browser-voice-select')?.querySelector('option[value="voice:Sam"]')).not.toBeNull())
        expect(byId(root, 'browser-voice-select')!.querySelector('option[value="voice:Cloud"]')).toBeNull()
    })
})

describe('a voice for this browser in the Voice section (T27)', () => {
    const KEY_BROWSER = 'risutanium.speech.browserVoices.v1'
    const NAMES = ['Amy', 'Zed']

    function installVoices(names: string[]): { spoken: string[] } {
        const spoken: string[] = []
        class Utterance {
            voice = null
            lang = ''
            rate = 1
            pitch = 1
            onend = null
            onerror = null
            constructor(public text: string) {}
        }
        vi.stubGlobal('SpeechSynthesisUtterance', Utterance)
        vi.stubGlobal('speechSynthesis', { getVoices: () => names.map((name) => ({ name, lang: 'en-US' })), speak: (utterance: { text: string }) => { spoken.push(utterance.text) }, cancel: vi.fn() })
        return { spoken }
    }

    async function section(voice: string | null, profileId = 'G'): Promise<HTMLElement> {
        await seedVoices()
        await upsertProfile('G', { connectionId: 'dev', label: 'Gone', ...(voice === null ? {} : { voice }) })
        const id = makeAssistant('Xena')
        await setBinding(id, { selection: 'profile', profileId })
        return openDetail(id)
    }

    const stored = (voice: string, use: string | null) => localStorage.setItem(KEY_BROWSER, JSON.stringify({ v: 1, voices: [{ for: voice, use }] }))
    const select = (root: HTMLElement) => byId(root, 'browser-voice-select') as HTMLSelectElement
    const use = (root: HTMLElement) => byId(root, 'browser-voice-use') as HTMLButtonElement
    const idle = (root: HTMLElement) => use(root).getAttribute('aria-disabled')
    const listed = (root: HTMLElement) => vi.waitFor(() => expect(select(root)?.querySelector('option[value="voice:Zed"]')).not.toBeNull())
    const textAbove = (root: HTMLElement) => byId(root, 'manager-voice-browser')!.querySelector('p')!

    /** Replaces the page's storage with one whose writes go to `setItem`: in jsdom a spy on the real object only stores an item named after the method. */
    function writesThrough(setItem: (real: Storage, key: string, value: string) => void) {
        const real = localStorage
        const spy = vi.fn((key: string, value: string) => setItem(real, key, value))
        vi.stubGlobal('localStorage', {
            getItem: (key: string) => real.getItem(key),
            setItem: spy,
            removeItem: (key: string) => real.removeItem(key),
            clear: () => real.clear(),
        })
        return spy
    }

    test('an absent device voice shows the picker with the stored choice; the button stores and speaks nothing', async () => {
        rig.node = true
        const speech = installVoices(NAMES)
        stored('Gone voice', 'Amy')
        const root = await section('Gone voice')
        await vi.waitFor(() => expect(select(root)).not.toBeNull())
        await listed(root)
        await tick()
        expect(select(root).value).toBe('voice:Amy')
        expect(byId(root, 'manager-voice-browser')!.textContent).toContain(t.browserVoice)
        expect(byId(root, 'manager-voice-browser')!.textContent).toContain(t.browserVoiceHelp)
        expect(select(root).getAttribute('data-part')).toBe('manager-field')
        expect(idle(root)).toBe('true')
        const missing = textAbove(root)
        expect(missing.textContent).toBe(t.deviceVoiceMissing('Gone voice'))
        expect(missing.compareDocumentPosition(select(root)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(select(root).getAttribute('aria-describedby')!.split(' ')).toContain(missing.id)

        const writes = voiceWrites()
        await setValue(select(root), 'voice:Zed')
        expect(idle(root)).toBe('false')
        use(root).focus()
        await click(use(root))
        await tick()
        expect(JSON.parse(localStorage.getItem(KEY_BROWSER)!).voices).toEqual([{ for: 'Gone voice', use: 'Zed' }])
        expect(select(root).value).toBe('voice:Zed')
        expect(idle(root)).toBe('true')
        // A disabled button drops keyboard focus in a browser, so the idle button stays focusable and ignores the press.
        expect(use(root).disabled).toBe(false)
        expect(document.activeElement).toBe(use(root))
        const stores = writesThrough((real, key, value) => real.setItem(key, value))
        await click(use(root))
        expect(stores).not.toHaveBeenCalled()
        expect(speech.spoken).toEqual([])
        expect(voiceWrites()).toBe(writes)
        expect(byId(root, 'manager-voice-browser-unsaved')).toBeNull()
    })

    test('the text above the picker asks for a voice until one is chosen, then only names the missing one', async () => {
        rig.node = true
        installVoices(NAMES)
        const root = await section('Gone voice')
        await vi.waitFor(() => expect(select(root)).not.toBeNull())
        await listed(root)
        await tick()
        expect(textAbove(root).textContent).toBe(t.failVoiceNotHere)
        expect(select(root).getAttribute('aria-describedby')!.split(' ')).toContain(textAbove(root).id)
        await setValue(select(root), 'voice:Zed')
        expect(textAbove(root).textContent).toBe(t.failVoiceNotHere)
        await click(use(root))
        await tick()
        expect(textAbove(root).textContent).toBe(t.deviceVoiceMissing('Gone voice'))
        expect(select(root).getAttribute('aria-describedby')!.split(' ')).toContain(textAbove(root).id)
    })

    test('a stored voice that is gone too is shown as missing and cannot be used again', async () => {
        rig.node = true
        installVoices(NAMES)
        stored('Gone voice', 'Lost')
        const root = await section('Gone voice')
        await vi.waitFor(() => expect(select(root)).not.toBeNull())
        await listed(root)
        await tick()
        expect(select(root).value).toBe('voice:Lost')
        expect(select(root).selectedOptions[0].textContent).toBe(t.deviceVoiceMissing('Lost'))
        expect(idle(root)).toBe('true')
        await setValue(select(root), 'default')
        expect(idle(root)).toBe('false')
    })

    test.each([
        ['a device voice this browser has', true, 'Amy', 'G'],
        ['the device default voice', true, null, 'G'],
        ['a server voice', true, 'Gone voice', 'SA'],
        ['a page that is not served by the Node server', false, 'Gone voice', 'G'],
    ])('%s shows no picker', async (_name, node, voice, profileId) => {
        rig.node = node
        installVoices(NAMES)
        const root = await section(voice, profileId)
        await new Promise((resolve) => setTimeout(resolve, 30))
        await tick()
        expect(byId(root, 'manager-voice-browser')).toBeNull()
    })

    test('a storage that refuses the choice is reported', async () => {
        rig.node = true
        installVoices(NAMES)
        const root = await section('Refused voice')
        await vi.waitFor(() => expect(select(root)).not.toBeNull())
        await listed(root)
        const refused = writesThrough(() => { throw new Error('quota') })
        await setValue(select(root), 'voice:Zed')
        await click(use(root))
        await tick()
        expect(refused).toHaveBeenCalled()
        expect(byId(root, 'manager-voice-browser-unsaved')!.textContent).toBe(t.statusSessionOnly)
        expect(idle(root)).toBe('true')
    })
})

describe('a server voice without a voice name in the app', () => {
    const PUBLIC = 'https://tts.example.com'
    const OTHER = 'https://other.example.com'
    const settings = { baseUrl: `${PUBLIC}/v1`, model: 'tts-1', format: 'mp3', allowPrivate: false }
    const lines = (root: HTMLElement): string[] => Array.from(byId(root, 'manager-voice-confirm')?.querySelectorAll('p') ?? [], (line) => line.textContent ?? '')
    beforeEach(() => { rig.app = true })

    test('the connection form asks before a device connection becomes a speech server and before its address changes; naming the voice asks nothing', async () => {
        await upsertConnection('d', { adapter: 'device-speech', label: 'Dev' })
        await upsertProfile('N', { connectionId: 'd', label: 'Nameless' })
        const root = await openDetail(makeAssistant('Xena'))
        await openDialog(root)
        const editConn = () => click(byId(row(root, 'manager-voices-connection', 'connection-id', 'd'), 'manager-voices-connection-edit'))
        await editConn()
        await setValue(byId(root, 'manager-voices-conn-kind'), 'server')
        await setValue(byId(root, 'manager-voices-conn-url'), `${PUBLIC}/v1`)
        const base = voiceWrites()
        await click(byId(root, 'manager-voices-conn-save'))
        expect(lines(root)).toEqual([t.confirmNetwork(PUBLIC)])
        await click(byId(root, 'manager-voice-confirm-cancel'))
        expect(voiceWrites()).toBe(base)
        await click(byId(root, 'manager-voices-conn-save'))
        await click(byId(root, 'manager-voice-confirm-continue'))
        await vi.waitFor(() => expect(voiceWrites()).toBe(base + 1))
        await editConn()
        await setValue(byId(root, 'manager-voices-conn-url'), `${OTHER}/v1`)
        await click(byId(root, 'manager-voices-conn-save'))
        expect(lines(root)).toEqual([t.confirmNetwork(OTHER)])
        await click(byId(root, 'manager-voice-confirm-continue'))
        await vi.waitFor(() => expect(voiceWrites()).toBe(base + 2))
        await click(byId(row(root, 'manager-voices-profile', 'profile-id', 'N'), 'manager-voices-profile-edit'))
        await setValue(byId(root, 'manager-voices-prof-voice'), 'alloy')
        await click(byId(root, 'manager-voices-prof-save'))
        expect(byId(root, 'manager-voice-confirm')).toBeNull()
        await vi.waitFor(() => expect(voiceWrites()).toBe(base + 3))
    })
    test("an assistant's pick asks before it is stored", async () => {
        await upsertConnection('s', { adapter: 'openai-speech', label: 'S', settings })
        await upsertProfile('bare', { connectionId: 's', label: 'Bare' })
        const id = makeAssistant('Xena')
        const root = await openDetail(id)
        const base = voiceWrites()
        await setValue(byId(root, 'manager-voice-select'), 'profile:bare')
        expect(lines(root)).toEqual([t.confirmNetwork(PUBLIC)])
        expect(voiceWrites()).toBe(base)
        await click(byId(root, 'manager-voice-confirm-continue'))
        await vi.waitFor(() => expect(voiceWrites()).toBe(base + 1))
        expect(fileJson().bindings[id]).toMatchObject({ selection: 'profile', profileId: 'bare' })
    })
    test('the device default asks before it is stored', async () => {
        await upsertConnection('s', { adapter: 'openai-speech', label: 'S', settings })
        await upsertProfile('bare', { connectionId: 's', label: 'Bare' })
        const root = await openDialog(await openDetail(makeAssistant('Xena')))
        const base = voiceWrites()
        await setValue(byId(root, 'manager-voices-default'), 'bare')
        expect(lines(root)).toEqual([t.confirmNetwork(PUBLIC)])
        expect(voiceWrites()).toBe(base)
        await click(byId(root, 'manager-voice-confirm-continue'))
        await vi.waitFor(() => expect(fileJson().defaultProfileId).toBe('bare'))
    })
})

describe('the speaking style and the mark\'s movement (#2925)', () => {
    const styleSelect = (root: HTMLElement) => byId(root, 'manager-voice-style') as HTMLSelectElement | null
    const styleText = (root: HTMLElement) => byId(root, 'manager-voice-style-text') as HTMLInputElement | null
    const motion = (root: HTMLElement) => byId(root, 'manager-voice-motion') as HTMLInputElement | null

    async function open(selection: Parameters<typeof setBinding>[1]): Promise<{ id: string, root: HTMLElement }> {
        await seedVoices()
        const id = makeAssistant('Xena')
        await setBinding(id, selection)
        return { id, root: await openDetail(id) }
    }

    test('a server voice offers the styles and Custom shows its text field; each is written', async () => {
        const { id, root } = await open({ selection: 'profile', profileId: 'SA' })
        expect(Array.from(styleSelect(root)!.options).map((option) => option.textContent)).toEqual(
            [t.styleNone, t.styleCalm, t.styleWarm, t.styleLively, t.styleSerious, t.styleCustom])
        expect(styleSelect(root)!.value).toBe('')
        expect(styleText(root)).toBeNull()
        await setValue(styleSelect(root), 'calm')
        await vi.waitFor(() => expect(fileJson().bindings[id].style).toBe('calm'))
        expect(styleText(root)).toBeNull()
        await setValue(styleSelect(root), 'custom')
        await vi.waitFor(() => expect(styleText(root)).not.toBeNull())
        expect(styleText(root)!.maxLength).toBe(500)
        await setValue(styleText(root), 'Slow and soft.')
        await vi.waitFor(() => expect(fileJson().bindings[id].styleText).toBe('Slow and soft.'))
        await setValue(styleSelect(root), '')
        await vi.waitFor(() => expect(fileJson().bindings[id]).not.toHaveProperty('style'))
    })

    test('a device voice has no style, and the switch is on by default and writes only false', async () => {
        const { id, root } = await open({ selection: 'profile', profileId: 'V' })
        expect(styleSelect(root)).toBeNull()
        expect(styleText(root)).toBeNull()
        expect(motion(root)!.checked).toBe(true)
        expect(motion(root)!.closest('label')!.textContent).toContain(t.speakingMotion)
        await click(motion(root))
        await vi.waitFor(() => expect(fileJson().bindings[id].speakingMotion).toBe(false))
        await tick()
        expect(motion(root)!.checked).toBe(false)
        await click(motion(root))
        await vi.waitFor(() => expect(fileJson().bindings[id]).not.toHaveProperty('speakingMotion'))
    })

    test('with no voice chosen neither control shows', async () => {
        const { root } = await open({ selection: 'off' })
        expect(styleSelect(root)).toBeNull()
        expect(motion(root)).toBeNull()
    })

    test('Test voice sends the chosen style', async () => {
        const fetcher = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'audio/mpeg' } }))
        vi.stubGlobal('fetch', fetcher)
        const { root } = await open({ selection: 'profile', profileId: 'SA', style: 'lively' })
        await click(byId(root, 'manager-voice-test-play'))
        await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1))
        const body = JSON.parse(String((fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as Record<string, unknown>
        expect(body.instructions).toBe('Speak in a lively, upbeat and energetic tone.')
    })
})
