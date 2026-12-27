// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore } from '../../../files/tests/memoryByteStore'

const rig = vi.hoisted(() => ({ store: null as unknown }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => 'tauri',
    }
})

import type { NativeHost, NativeUtterance } from '../adapters/nativeSpeech'
import { currentManualReading, resetManualReaderForTests, type ReadingContext } from '../manualReader'
import { previewVoice, readAloudTurn, readingShouldStop, type ReadAloudEnv, type ReadingSource } from '../readAloud'
import { resetVoiceEventsForTests } from '../voiceEvents'
import { getVoiceSnapshot, refreshVoiceSnapshot, resetVoiceStoreForTests, setBinding, setDefaultProfile, upsertConnection, upsertProfile } from '../voiceStore'
import { VOICE_STORE_KEY, type AssistantLookup, type VoiceEvent } from '../voiceTypes'
import type { VoiceLevel } from '../voiceTypes'
import { cancelTTSPlayback } from '../../../ttsPlayback'
import { resetInFlightForTest } from '../../../inFlightWork'

const CONTEXT: ReadingContext = { conversationId: 'c1', assistantId: 'a1', mode: 'hybrid' }
const lookup: AssistantLookup = { find: () => 'ok' }
const flush = async (): Promise<void> => { for (let i = 0; i < 8; i += 1) await Promise.resolve() }

interface Rig {
    spoken: NativeUtterance[]
    host: NativeHost
    env: ReadAloudEnv
    context: { value: ReadingContext }
}

function makeRig(host: NativeHost | null = null): Rig {
    const spoken: NativeUtterance[] = []
    const fake: NativeHost = host ?? {
        synth: { getVoices: () => [], speak: (utterance) => { spoken.push(utterance) }, cancel: () => {} },
        Utterance: class implements NativeUtterance {
            voice = null
            lang = ''
            rate = 1
            pitch = 1
            onend: (() => void) | null = null
            onerror: ((event: { error?: string }) => void) | null = null
            constructor(public text: string) { }
        },
    }
    const context = { value: CONTEXT }
    return {
        spoken,
        host: fake,
        context,
        env: {
            inApp: false,
            nodePage: false,
            refresh: () => refreshVoiceSnapshot(),
            snapshot: getVoiceSnapshot,
            lookup,
            currentContext: () => context.value,
            seams: { native: { host: () => fake } },
        },
    }
}

/** Fixtures come from the real writers over a memory byte store. */
async function seed(mode: VoiceLevel = 'manual', quickChat: VoiceLevel = 'off'): Promise<void> {
    await upsertConnection('dev', { adapter: 'device-speech' })
    await upsertProfile('pdev', { connectionId: 'dev', voice: null, language: 'en-US', settings: { rate: 1.25 } })
    await setBinding('a1', { selection: 'profile', profileId: 'pdev', mode, quickChat, content: 'conversation' })
}

beforeEach(() => {
    rig.store = createMemoryByteStore()
    resetVoiceStoreForTests()
    resetVoiceEventsForTests()
    resetManualReaderForTests()
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    resetManualReaderForTests()
    cancelTTSPlayback()
    resetInFlightForTest()
    vi.unstubAllGlobals()
})

describe('readAloudTurn (T-R1 to T-R8)', () => {
    it('T-R1: reads the projected reply through the resolved voice with its options, and reports a cut or a skip', async () => {
        await seed()
        const { env, spoken } = makeRig()
        const result = await readAloudTurn({ surface: 'hybrid', assistantId: 'a1', content: 'Hello there. See https://example.com now.', context: CONTEXT }, env)
        if (result.kind !== 'reading') throw new Error(result.kind)
        expect(result.skipped).toBe(true)
        expect(result.cut).toBe(false)
        expect(result.source).toEqual({ assistantId: 'a1', profileId: 'pdev', connectionId: 'dev' })
        await flush()
        expect(spoken).toHaveLength(1)
        expect(spoken[0].text).toBe('Hello there. See now.')
        expect(spoken[0].rate).toBe(1.25)
        expect(spoken[0].lang).toBe('en-US')
        expect(currentManualReading()).toBe(result.reading)
    })

    it('T-R1: gives the voice the answer only, never the thoughts', async () => {
        await seed()
        const { env, spoken } = makeRig()
        const content = '<Thoughts>\nThe user greets me.\n</Thoughts>\n\nHello there.'
        const result = await readAloudTurn({ surface: 'hybrid', assistantId: 'a1', content, context: CONTEXT }, env)
        if (result.kind !== 'reading') throw new Error(result.kind)
        expect(result.skipped).toBe(false)
        await flush()
        expect(spoken.map((utterance) => utterance.text)).toEqual(['Hello there.'])
    })

    it('T-R1: refreshes the voice file first, so an edit made by another page is honoured', async () => {
        await seed()
        const { env, spoken } = makeRig()
        const store = rig.store as ReturnType<typeof createMemoryByteStore>
        const edited = JSON.parse(new TextDecoder().decode(store.files.get(VOICE_STORE_KEY))) as { bindings: Record<string, { mode: string }> }
        edited.bindings.a1.mode = 'off'
        store.files.set(VOICE_STORE_KEY, new TextEncoder().encode(JSON.stringify(edited)))
        expect(await readAloudTurn({ surface: 'hybrid', assistantId: 'a1', content: 'Hi.', context: CONTEXT }, env))
            .toEqual({ kind: 'silent', reason: 'reading-off', repair: 'none' })
        expect(spoken).toHaveLength(0)
    })

    it('T-R2: no binding, an unset device default and Off are silent with their repair', async () => {
        const { env, spoken } = makeRig()
        const none = await readAloudTurn({ surface: 'hybrid', assistantId: 'a1', content: 'Hi.', context: CONTEXT }, env)
        expect(none).toEqual({ kind: 'silent', reason: 'no-binding', repair: 'set-up' })
        await setBinding('a1', { selection: 'device-default', mode: 'manual', quickChat: 'off', content: 'conversation' })
        const unset = await readAloudTurn({ surface: 'hybrid', assistantId: 'a1', content: 'Hi.', context: CONTEXT }, env)
        expect(unset).toEqual({ kind: 'silent', reason: 'default-unset', repair: 'set-up' })
        await setBinding('a1', { selection: 'off' })
        const off = await readAloudTurn({ surface: 'hybrid', assistantId: 'a1', content: 'Hi.', context: CONTEXT }, env)
        expect(off).toEqual({ kind: 'silent', reason: 'voice-off', repair: 'none' })
        expect(spoken).toHaveLength(0)
    })

    it('T-R3: Read replies Off is silent even with a voice; the device default is followed', async () => {
        await seed('off')
        const { env } = makeRig()
        expect(await readAloudTurn({ surface: 'hybrid', assistantId: 'a1', content: 'Hi.', context: CONTEXT }, env))
            .toEqual({ kind: 'silent', reason: 'reading-off', repair: 'none' })
        await setBinding('a1', { selection: 'device-default', mode: 'manual' })
        await setDefaultProfile('pdev')
        const result = await readAloudTurn({ surface: 'hybrid', assistantId: 'a1', content: 'Hi.', context: CONTEXT }, env)
        expect(result.kind).toBe('reading')
    })

    it('T-R5: a connection with a credential reference is unusable, never used anonymously', async () => {
        await upsertConnection('keyed', { adapter: 'openai-speech', credentialRef: 'ref-1', settings: { baseUrl: 'https://tts.example.com/v1', model: 'm', format: 'mp3', allowPrivate: false } })
        await upsertProfile('pk', { connectionId: 'keyed', voice: 'nova' })
        await setBinding('a1', { selection: 'profile', profileId: 'pk', mode: 'manual', quickChat: 'off', content: 'conversation' })
        const { env } = makeRig()
        expect(await readAloudTurn({ surface: 'hybrid', assistantId: 'a1', content: 'Hi.', context: CONTEXT }, env)).toEqual({ kind: 'unusable', reason: 'needs-key' })
        expect(currentManualReading()).toBeNull()
    })

    it('T-R6: an adapter that cannot speak here is unavailable and starts nothing', async () => {
        await seed()
        const none: NativeHost | null = null
        const { env } = makeRig()
        env.seams = { native: { host: () => none } }
        expect(await readAloudTurn({ surface: 'hybrid', assistantId: 'a1', content: 'Hi.', context: CONTEXT }, env)).toEqual({ kind: 'unavailable' })
        expect(currentManualReading()).toBeNull()
    })

    it('T-R7: a reply whose conversation, assistant or mode changed is dropped, before and after the awaited refresh', async () => {
        await seed()
        const { env, spoken, context } = makeRig()
        context.value = { ...CONTEXT, mode: 'utility' }
        expect(await readAloudTurn({ surface: 'hybrid', assistantId: 'a1', content: 'Hi.', context: CONTEXT }, env)).toEqual({ kind: 'dropped' })
        context.value = CONTEXT
        let moved = false
        env.refresh = async () => { if (!moved) { moved = true; context.value = { ...CONTEXT, conversationId: 'c2' } } }
        expect(await readAloudTurn({ surface: 'hybrid', assistantId: 'a1', content: 'Hi.', context: CONTEXT }, env)).toEqual({ kind: 'dropped' })
        expect(spoken).toHaveLength(0)
        expect(currentManualReading()).toBeNull()
    })

    it('T-R7: the context is checked again after the text is prepared, so a late change still drops the reply', async () => {
        await seed()
        const { env, spoken } = makeRig()
        let calls = 0
        env.currentContext = () => (calls++ === 0 ? CONTEXT : { ...CONTEXT, conversationId: 'c2' })
        expect(await readAloudTurn({ surface: 'hybrid', assistantId: 'a1', content: 'Hi.', context: CONTEXT }, env)).toEqual({ kind: 'dropped' })
        expect(calls).toBe(2)
        expect(spoken).toHaveLength(0)
        expect(currentManualReading()).toBeNull()
    })

    it('T-R7: a drop builds no adapter, so the speech globals are never read', async () => {
        await seed()
        let reads = 0
        Object.defineProperty(globalThis, 'speechSynthesis', { configurable: true, get() { reads += 1; return undefined } })
        try {
            const { env, context } = makeRig()
            env.seams = undefined
            context.value = { ...CONTEXT, assistantId: 'other' }
            expect(await readAloudTurn({ surface: 'hybrid', assistantId: 'a1', content: 'Hi.', context: CONTEXT }, env)).toEqual({ kind: 'dropped' })
            expect(reads).toBe(0)
            context.value = CONTEXT
            await readAloudTurn({ surface: 'hybrid', assistantId: 'a1', content: 'Hi.', context: CONTEXT }, env)
            expect(reads).toBeGreaterThan(0)
        } finally {
            delete (globalThis as { speechSynthesis?: unknown }).speechSynthesis
        }
    })

    it('T-R1: a reply longer than the voice accepts is cut at a sentence end, and the result says so', async () => {
        await upsertConnection('srv', { adapter: 'openai-speech', settings: { baseUrl: 'https://tts.example.com/v1', model: 'm', format: 'mp3', allowPrivate: false } })
        await upsertProfile('psrv', { connectionId: 'srv', voice: 'nova' })
        await setBinding('a1', { selection: 'profile', profileId: 'psrv', mode: 'manual', quickChat: 'off', content: 'conversation' })
        const bodies: string[] = []
        const { env } = makeRig()
        env.seams = {
            clip: {
                transport: async (_url, request) => {
                    bodies.push(request.body)
                    return new Response(new Uint8Array([1]), { headers: { 'content-type': 'audio/mpeg' } })
                },
            },
        }
        const sentence = 'This is one sentence of the reply. '
        const result = await readAloudTurn({ surface: 'hybrid', assistantId: 'a1', content: sentence.repeat(200), context: CONTEXT }, env)
        if (result.kind !== 'reading') throw new Error(result.kind)
        expect(result.cut).toBe(true)
        await flush()
        const sent = (JSON.parse(bodies[0]) as { input: string }).input
        expect(Array.from(sent).length).toBeLessThanOrEqual(4096)
        expect(sent.endsWith('reply.')).toBe(true)
    })

    it('T-R8: a reply of only code or addresses is empty and starts nothing', async () => {
        await seed()
        const { env } = makeRig()
        expect(await readAloudTurn({ surface: 'hybrid', assistantId: 'a1', content: '```\ncode\n```\nhttps://example.com', context: CONTEXT }, env)).toEqual({ kind: 'empty' })
        expect(currentManualReading()).toBeNull()
    })
})

describe('previewVoice', () => {
    it('speaks a typed text with the Read replies level Off, in the preview context, without touching any binding', async () => {
        await seed('off')
        const { env, spoken } = makeRig()
        const before = JSON.stringify(getVoiceSnapshot().raw)
        const result = await previewVoice({ profileId: 'pdev', text: '  Testing, one two. https://example.com  ', assistantId: 'a1' }, env)
        if (result.kind !== 'reading') throw new Error(result.kind)
        expect(result.reading.context).toEqual({ conversationId: null, assistantId: 'a1', mode: 'preview' })
        await flush()
        expect(spoken[0].text).toBe('Testing, one two. https://example.com')
        expect(JSON.stringify(getVoiceSnapshot().raw)).toBe(before)
    })

    it('reports a missing profile, a blank text and an unusable voice without speaking', async () => {
        await seed()
        const { env } = makeRig()
        expect(await previewVoice({ profileId: 'nope', text: 'Hi' }, env)).toEqual({ kind: 'missing', reason: 'profile-missing' })
        expect(await previewVoice({ profileId: 'pdev', text: '   ' }, env)).toEqual({ kind: 'empty' })
        await upsertConnection('future', { adapter: 'future-kind' })
        await upsertProfile('pf', { connectionId: 'future' })
        expect(await previewVoice({ profileId: 'pf', text: 'Hi' }, env)).toEqual({ kind: 'unusable', reason: 'unknown-adapter' })
    })
})

describe('readingShouldStop', () => {
    const source: ReadingSource = { assistantId: 'a1', profileId: 'p1', connectionId: 'c1' }
    const event = (value: VoiceEvent): boolean => readingShouldStop(value, source)

    it('stops for its own profile, connection and assistant being revoked, changed or removed', () => {
        expect(event({ type: 'profile-revoked', profileId: 'p1', affectedAssistants: [] })).toBe(true)
        expect(event({ type: 'profile-revoked', profileId: 'other', affectedAssistants: [{ assistantId: 'a1', via: 'device-default' }] })).toBe(true)
        expect(event({ type: 'profile-changed', profileId: 'p1', affectedAssistants: [] })).toBe(true)
        expect(event({ type: 'connection-revoked', connectionId: 'c1', profileIds: [], affectedAssistants: [] })).toBe(true)
        expect(event({ type: 'connection-revoked', connectionId: 'x', profileIds: ['p1'], affectedAssistants: [] })).toBe(true)
        expect(event({ type: 'connection-changed', connectionId: 'c1', profileIds: [] })).toBe(true)
        expect(event({ type: 'binding-changed', assistantId: 'a1' })).toBe(true)
        expect(event({ type: 'assistant-deleting', assistantId: 'a1' })).toBe(true)
        expect(event({ type: 'assistant-removed', assistantId: 'a1' })).toBe(true)
    })

    it('ignores what does not concern it', () => {
        expect(event({ type: 'profile-revoked', profileId: 'other', affectedAssistants: [{ assistantId: 'a2', via: 'profile' }] })).toBe(false)
        expect(event({ type: 'profile-changed', profileId: 'other', affectedAssistants: [] })).toBe(false)
        expect(event({ type: 'connection-changed', connectionId: 'x', profileIds: ['p2'] })).toBe(false)
        expect(event({ type: 'binding-changed', assistantId: 'a2' })).toBe(false)
        expect(event({ type: 'assistant-deleting', assistantId: 'a2' })).toBe(false)
        expect(event({ type: 'status-changed', status: 'session-only' })).toBe(false)
        expect(readingShouldStop({ type: 'binding-changed', assistantId: 'a1' }, { ...source, assistantId: null })).toBe(false)
    })
})

describe('Read aloud by the surface it is tapped on (#2924)', () => {
    const LEVELS: readonly VoiceLevel[] = ['off', 'manual', 'after-reply', 'streaming']

    it('is refused in Quick Chat for a Quick Chat level of Off, with its own reason, and never on the full screen', async () => {
        for (const mode of LEVELS) {
            for (const quickChat of LEVELS) {
                await seed(mode, quickChat)
                for (const surface of ['hybrid', 'quick-chat'] as const) {
                    resetManualReaderForTests()
                    const { env } = makeRig()
                    const result = await readAloudTurn({ assistantId: 'a1', content: 'Hi.', context: CONTEXT, surface }, env)
                    const expected = mode === 'off' ? 'reading-off'
                        : surface === 'quick-chat' && quickChat === 'off' ? 'surface-denied' : 'reading'
                    expect([surface, mode, quickChat, result.kind === 'silent' ? result.reason : result.kind]).toEqual([surface, mode, quickChat, expected])
                }
            }
        }
    })
})
