// @vitest-environment node

/**
 * The speaking style and the mark's movement in an assistant's binding (#2925): the request body with and without a style,
 * what the file keeps and copies, and which change of a binding ends speech. The style rows are regression reproducers (the
 * base refuses the members and sends no instructions); "today's body without a style" and the unknown-member rows are
 * compatibility guards.
 *
 * REAL: the voice store writers over a memory byte store, the resolver, the adapter registry, automatic and manual reading and
 * the server adapter. FAKED: the transport, the audio context and the manual reader's clip.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'

const rig = vi.hoisted(() => ({ store: null as unknown }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => 'tauri',
    }
})

import { createOpenAIClipAdapter } from '../adapters/openaiClip'
import { prepareAutoReading, type AutoReadEnv } from '../autoRead'
import { resetManualReaderForTests } from '../manualReader'
import { previewVoice, readAloudTurn, readingShouldStop, type ReadAloudEnv, type ReadingSource } from '../readAloud'
import type { SpeechTransport } from '../transport'
import { adapterFeatures, DEVICE_SPEECH_ADAPTER, SPEECH_SERVER_ADAPTER } from '../voiceAdapters'
import { resetVoiceEventsForTests, subscribeVoiceEvents } from '../voiceEvents'
import { resolveVoice } from '../voiceResolve'
import { copyBinding, getVoiceSnapshot, refreshVoiceSnapshot, resetVoiceStoreForTests, setBinding, upsertConnection, upsertProfile, type BindingPatch } from '../voiceStore'
import { VOICE_STYLE_PRESETS, styleInstructions } from '../voiceStyles'
import { VOICE_STORE_KEY, type AssistantLookup, type VoiceEvent } from '../voiceTypes'
import { sectionView, speakingMoves } from '../voiceView'
import { cancelTTSPlayback } from '../../../ttsPlayback'
import { resetInFlightForTest } from '../../../inFlightWork'

const lookup: AssistantLookup = { find: () => 'ok' }
const SERVER = { baseUrl: 'https://tts.example.com/v1', model: 'tts-1', format: 'mp3', allowPrivate: false }
const BINDING: BindingPatch = { selection: 'profile', profileId: 'S', mode: 'after-reply', quickChat: 'off', content: 'conversation' }

let store: MemoryByteStore
let bodies: Array<Record<string, unknown>>

const transport: SpeechTransport = async (_url, request) => {
    bodies.push(JSON.parse(request.body) as Record<string, unknown>)
    return new Response(new Uint8Array([1, 2]), { status: 200, headers: { 'content-type': 'audio/mpeg' } })
}

const file = (): { bindings: Record<string, Record<string, unknown>> } => JSON.parse(new TextDecoder().decode(store.files.get(VOICE_STORE_KEY)))

async function seed(extra: BindingPatch = {}): Promise<void> {
    await upsertConnection('srv', { adapter: 'openai-speech', settings: SERVER })
    await upsertProfile('S', { connectionId: 'srv', voice: 'nova' })
    await setBinding('a1', { ...BINDING, ...extra })
}

const env = (): AutoReadEnv & ReadAloudEnv => ({
    inApp: false,
    nodePage: false,
    refresh: () => refreshVoiceSnapshot(),
    snapshot: getVoiceSnapshot,
    lookup,
    currentContext: () => ({ conversationId: 'c1', assistantId: 'a1', mode: 'hybrid' }),
    seams: { clip: { transport } },
})

const flush = async (): Promise<void> => { for (let turn = 0; turn < 60; turn += 1) await Promise.resolve() }

/** The request bodies of one automatic reading of the reply. */
async function autoBody(): Promise<Record<string, unknown>> {
    const prepared = await prepareAutoReading({ assistantId: 'a1', surface: 'hybrid', text: 'Hello there.', isCurrent: () => true }, env())
    if (prepared.kind !== 'ready') throw new Error(`not ready: ${prepared.kind}`)
    const built = createOpenAIClipAdapter({ baseUrl: SERVER.baseUrl, model: 'tts-1', voice: 'nova', format: 'mp3', key: null, allowPrivate: false }, { transport })
    if (!built.ok) throw new Error('adapter refused')
    bodies = []
    await built.adapter.start(prepared.items[0], new AbortController().signal)
    return bodies[0]
}

beforeEach(() => {
    store = createMemoryByteStore()
    rig.store = store
    bodies = []
    resetVoiceStoreForTests()
    resetVoiceEventsForTests()
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    resetManualReaderForTests()
    cancelTTSPlayback()
    resetInFlightForTest()
    vi.restoreAllMocks()
})

describe('the request body (T5)', () => {
    const TODAY = { model: 'tts-1', voice: 'nova', input: 'Hello there.', response_format: 'mp3' }

    it('without a style is exactly today\'s', async () => {
        await seed()
        expect(await autoBody()).toEqual(TODAY)
    })

    it.each(['calm', 'warm', 'lively', 'serious'] as const)('with the preset %s adds only its instruction', async (preset) => {
        await seed({ style: preset })
        expect(await autoBody()).toEqual({ ...TODAY, instructions: VOICE_STYLE_PRESETS[preset] })
    })

    it('with custom text adds that text, and with a blank one adds nothing', async () => {
        await seed({ style: 'custom', styleText: 'Whisper like a secret.' })
        expect(await autoBody()).toEqual({ ...TODAY, instructions: 'Whisper like a secret.' })
        await setBinding('a1', { styleText: '  ' })
        expect(await autoBody()).toEqual(TODAY)
        await setBinding('a1', { styleText: null })
        expect(await autoBody()).toEqual(TODAY)
    })

    it('custom text is not sent while another style is chosen', async () => {
        await seed({ style: 'calm', styleText: 'Unused words.' })
        expect((await autoBody()).instructions).toBe(VOICE_STYLE_PRESETS.calm)
        await setBinding('a1', { style: null })
        expect(await autoBody()).toEqual(TODAY)
    })

    it('an adapter handed an empty style sends no instructions member', async () => {
        const built = createOpenAIClipAdapter({ baseUrl: SERVER.baseUrl, model: 'tts-1', voice: 'nova', format: 'mp3', key: null, allowPrivate: false }, { transport })
        if (!built.ok) throw new Error('adapter refused')
        await built.adapter.start({ text: 'Hello there.', options: { style: '' } }, new AbortController().signal)
        expect(Object.keys(bodies[0]).sort()).toEqual(['input', 'model', 'response_format', 'voice'])
    })

    it('a Read aloud and a Test voice speak with the binding\'s style', async () => {
        await seed({ style: 'warm' })
        const context = { conversationId: 'c1', assistantId: 'a1', mode: 'hybrid' as const }
        expect((await readAloudTurn({ assistantId: 'a1', surface: 'hybrid', content: 'Hello there.', context }, env())).kind).toBe('reading')
        await flush()
        expect(bodies.at(-1)?.instructions).toBe(VOICE_STYLE_PRESETS.warm)
        bodies = []
        await previewVoice({ profileId: 'S', text: 'Test.', assistantId: 'a1' }, env())
        await flush()
        expect(bodies.at(-1)?.instructions).toBe(VOICE_STYLE_PRESETS.warm)
        bodies = []
        await previewVoice({ profileId: 'S', text: 'Test.' }, env())
        await flush()
        expect(bodies.at(-1)).not.toHaveProperty('instructions')
    })

    it('only the server adapter supports a style', () => {
        expect(adapterFeatures(SPEECH_SERVER_ADAPTER).has('style')).toBe(true)
        expect(adapterFeatures(DEVICE_SPEECH_ADAPTER).has('style')).toBe(false)
    })
})

describe('the binding (T7)', () => {
    it('writes the three members within bounds and refuses what is outside them', async () => {
        await seed()
        expect((await setBinding('a1', { style: 'custom', styleText: 'x'.repeat(500), speakingMotion: false })).ok).toBe(true)
        expect(file().bindings.a1).toMatchObject({ style: 'custom', styleText: 'x'.repeat(500), speakingMotion: false })
        for (const patch of [{ styleText: 'x'.repeat(501) }, { style: 'angry' as never }, { speakingMotion: 'no' as never }]) {
            expect((await setBinding('a1', patch)).ok).toBe(false)
        }
        expect(file().bindings.a1.styleText).toBe('x'.repeat(500))
        await setBinding('a1', { style: null, styleText: null, speakingMotion: null })
        expect(Object.keys(file().bindings.a1)).not.toEqual(expect.arrayContaining(['style', 'styleText', 'speakingMotion']))
    })

    it('reads an unknown style or movement value as none and keeps it through other writes', async () => {
        await seed()
        const held = file() as unknown as { bindings: Record<string, Record<string, unknown>> }
        Object.assign(held.bindings.a1, { style: 'sultry', speakingMotion: 'slow', future: { keep: [1] } })
        store.files.set(VOICE_STORE_KEY, new TextEncoder().encode(JSON.stringify(held)))
        await refreshVoiceSnapshot()
        const resolved = resolveVoice({ assistantId: 'a1', trigger: 'auto', surface: 'hybrid', snapshot: getVoiceSnapshot(), lookup })
        expect(resolved.kind).toBe('speak')
        expect(resolved).not.toHaveProperty('style')
        expect(speakingMoves(getVoiceSnapshot(), 'a1')).toBe(true)
        expect(sectionView(getVoiceSnapshot(), 'a1')).toMatchObject({ style: null, speakingMotion: true })
        await setBinding('a1', { mode: 'streaming' })
        expect(file().bindings.a1).toMatchObject({ style: 'sultry', speakingMotion: 'slow', future: { keep: [1] } })
    })

    it('turns the movement off only for a stored false', async () => {
        await seed()
        expect(speakingMoves(getVoiceSnapshot(), 'a1')).toBe(true)
        await setBinding('a1', { speakingMotion: false })
        expect(speakingMoves(getVoiceSnapshot(), 'a1')).toBe(false)
        expect(speakingMoves(getVoiceSnapshot(), 'nobody')).toBe(true)
    })

    it('styleInstructions answers for names outside the table without throwing', () => {
        for (const style of ['toString', '__proto__', 'constructor']) expect(styleInstructions({ style })).toBeNull()
    })

    it('a copied voice choice carries the three members', async () => {
        await seed({ style: 'custom', styleText: 'Slow and soft.', speakingMotion: false })
        expect((await copyBinding('a1', 'a2', lookup)).ok).toBe(true)
        expect(file().bindings.a2).toMatchObject({ style: 'custom', styleText: 'Slow and soft.', speakingMotion: false, mode: 'manual' })
    })
})

describe('which binding change ends speech (T6)', () => {
    const SOURCE: ReadingSource = { assistantId: 'a1', profileId: 'S', connectionId: 'srv' }

    async function changed(patch: BindingPatch): Promise<VoiceEvent[]> {
        const events: VoiceEvent[] = []
        const stop = subscribeVoiceEvents((event) => { if (event.type === 'binding-changed') events.push(event) })
        await setBinding('a1', patch)
        stop()
        return events
    }

    it('a change of only the movement ends no reading', async () => {
        await seed()
        const off = await changed({ speakingMotion: false })
        const on = await changed({ speakingMotion: null })
        for (const events of [off, on]) {
            expect(events).toHaveLength(1)
            expect(readingShouldStop(events[0], SOURCE)).toBe(false)
        }
    })

    it('every other change of the binding still ends it, also with the movement in the same write', async () => {
        await seed()
        for (const patch of [{ style: 'calm' }, { styleText: 'x' }, { mode: 'streaming' }, { speakingMotion: false, mode: 'manual' }] as BindingPatch[]) {
            const events = await changed(patch)
            expect(events).toHaveLength(1)
            expect(readingShouldStop(events[0], SOURCE)).toBe(true)
        }
    })

    it('a write that creates the binding is a change of the voice', async () => {
        await upsertConnection('srv', { adapter: 'openai-speech', settings: SERVER })
        await refreshVoiceSnapshot()
        const events = await changed({ speakingMotion: false })
        expect(readingShouldStop(events[0], SOURCE)).toBe(true)
    })
})
