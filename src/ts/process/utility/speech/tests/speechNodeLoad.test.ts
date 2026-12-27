// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

/**
 * Without a window (the Node server, Node tests) loading the speech modules reads no window, navigator,
 * audio or speech-synthesis global and loads neither the platform module, the native fetch nor the app's
 * global API. Those load only inside transport selection, and only where a window exists.
 */
const loads = vi.hoisted(() => ({ names: [] as string[] }))
vi.mock('src/ts/platform', () => {
    loads.names.push('platform')
    return { isTauri: false, isNodeServer: false }
})
vi.mock('src/ts/network/untrustedFetch', () => {
    loads.names.push('untrustedFetch')
    return { libraryNativeFetch: vi.fn(), NativeDestinationError: class extends Error {} }
})
vi.mock('src/ts/globalApi.svelte', () => {
    loads.names.push('globalApi.svelte')
    return {}
})
vi.mock('src/ts/storage/database.svelte', () => {
    loads.names.push('database.svelte')
    return {}
})

vi.mock('src/ts/process/tts', () => {
    loads.names.push('tts')
    return {}
})
vi.mock('../playback', () => {
    loads.names.push('playback')
    return {}
})
vi.mock('src/ts/stores.svelte', () => {
    loads.names.push('stores.svelte')
    return {}
})
vi.mock('src/ts/storage/store/appStore', () => {
    loads.names.push('appStore')
    return {}
})

// The preview and read-aloud paths create no chat, conversation, memory item or run: none of those modules loads with the barrel.
vi.mock('src/ts/process/utility/utilityConversation.svelte', () => {
    loads.names.push('utilityConversation')
    return {}
})
vi.mock('src/ts/process/utility/memory/memoryRecall', () => {
    loads.names.push('memoryRecall')
    return {}
})
vi.mock('src/ts/process/utility/memory/memorySources', () => {
    loads.names.push('memorySources')
    return {}
})
vi.mock('src/ts/process/utility/schedules/scheduledRun', () => {
    loads.names.push('scheduledRun')
    return {}
})

describe('speech modules in a context without a window', () => {
    it('loads every module and runs a request to its typed unavailable result without loading a lazy module', async () => {
        expect(typeof window).toBe('undefined')
        const types = await import('../types')
        const policy = await import('../clipPolicy')
        const preview = await import('../capabilityPreview')
        const transport = await import('../transport')
        const clip = await import('../adapters/openaiClip')
        expect(types).toBeDefined()
        expect(policy.speechEndpoint).toBeTypeOf('function')
        expect(preview.previewAdapterChange).toBeTypeOf('function')

        const selection = await transport.selectTransport({ allowPrivate: false, keyed: false })
        expect(!selection.ok && selection.failure.kind).toBe('unavailable')

        const built = clip.createOpenAIClipAdapter({
            baseUrl: 'https://tts.example.com/v1', model: 'm', voice: 'v', format: 'mp3', key: null, allowPrivate: false,
        })
        if (!built.ok) throw new Error('adapter refused')
        expect(built.adapter.capabilities().availability).toBe('unavailable')
        const result = await built.adapter.start({ text: 'Hi.' }, new AbortController().signal)
        expect(!result.ok && result.failure.kind).toBe('unavailable')

        const player = await import('../player')
        const model = await import('../playerModel')
        expect(model.initial).toBeTypeOf('function')
        const empty = player.startSpeechSession(built.adapter, [])
        expect(empty.snapshot()).toEqual({ state: 'done', index: 0, count: 0 })
        const one = player.startSpeechSession(built.adapter, [{ text: 'Hi.' }])
        await vi.dynamicImportSettled()
        expect(one.snapshot()).toMatchObject({ state: 'failed', index: 0, failure: { kind: 'unavailable' } })
        one.stop()
        player.resetSpeechPlayerForTest()

        await vi.dynamicImportSettled()
        expect(loads.names).toEqual([])
    })
})

describe('the voice UI modules in a context without a window (T-N1)', () => {
    it('loads the adapter registry, the reader, the read-aloud orchestration, the view and the barrel without a lazy module', async () => {
        expect(typeof window).toBe('undefined')
        const adapters = await import('../voiceAdapters')
        const text = await import('../readAloudText')
        const reader = await import('../manualReader')
        const readAloud = await import('../readAloud')
        const view = await import('../voiceView')
        const browserVoice = await import('../browserVoice')
        const entry = await import('../voiceUiEntry')
        expect(adapters.buildVoiceAdapter).toBeTypeOf('function')
        expect(text.projectReadAloudText).toBeTypeOf('function')
        expect(reader.startManualReading).toBeTypeOf('function')
        expect(readAloud.readAloudTurn).toBeTypeOf('function')
        expect(view.sectionView).toBeTypeOf('function')
        expect(entry.browserVoiceFor).toBe(browserVoice.browserVoiceFor)
        expect(browserVoice.browserVoiceFor('Alex')).toBeNull()
        expect(entry.upsertProfile).toBeTypeOf('function')
        expect(entry.readAloudTurn).toBe(readAloud.readAloudTurn)

        // reading the speech globals happens only inside a method, and a reader with no reading is inert
        expect(reader.currentManualReading()).toBeNull()
        expect(reader.stopReadingIfContextChanged({ conversationId: null, assistantId: null, mode: 'hybrid' })).toBe(false)
        const built = adapters.buildVoiceAdapter({ connectionId: 'c', voice: 'v' }, { adapter: 'device-speech' }, { inApp: false, nodePage: false })
        if (!built.ok) throw new Error('adapter refused')
        expect(built.caps.availability).toBe('unavailable')

        // the preview path of Test voice and the read-aloud path run end to end without those modules
        const env = { inApp: false, nodePage: false, refresh: async () => {}, snapshot: () => ({ loaded: true, raw: {} }), lookup: { find: () => 'unknown' as const }, currentContext: () => ({ conversationId: 'c', assistantId: 'a', mode: 'hybrid' as const }) }
        expect((await readAloud.previewVoice({ profileId: 'p', text: 'Hi.' }, env)).kind).toBe('missing')
        expect((await readAloud.readAloudTurn({ surface: 'hybrid', assistantId: 'a', content: 'Hi.', context: env.currentContext() }, env)).kind).toBe('silent')
        await vi.dynamicImportSettled()
        expect(loads.names).toEqual([])
    })
})

describe('the Android bridge modules in a context without a window (T12)', () => {
    it('loads the host bridge, the page shim and the adapter without a window, and draws the page nonce only when asked for', async () => {
        expect(typeof window).toBe('undefined')
        const draws = vi.spyOn(globalThis.crypto, 'getRandomValues')
        const hostBridge = await import('../../../../android/hostBridge')
        const bridge = await import('../../../../android/ttsBridge')
        const adapters = await import('../adapters/nativeSpeech')
        const entry = await import('../voiceUiEntry')
        const afterLoad = draws.mock.calls.length
        expect(bridge.androidTtsHost()).toBeNull()
        expect(bridge.canOpenSpeechSettings()).toBe(false)
        expect(await bridge.openSpeechSettings()).toBe(false)
        expect(adapters.createNativeSpeechAdapter({ voiceId: null }).capabilities().availability).toBe('unavailable')
        expect(await entry.listDeviceVoices(new AbortController().signal, { inApp: false, nodePage: true })).toEqual([])
        expect(hostBridge.hostChannelPresent()).toBe(false)
        expect(draws.mock.calls.length).toBe(afterLoad)
        expect(hostBridge.hostPageNonce()).toMatch(/^[A-Za-z0-9]{16,64}$/)
        expect(draws.mock.calls.length).toBe(afterLoad + 1)
        draws.mockRestore()
        await vi.dynamicImportSettled()
        expect(loads.names).toEqual([])
    })
})

describe('the automatic reading module in a context without a window', () => {
    it('loads through the barrel and prepares a reply to its typed result without a lazy module', async () => {
        expect(typeof window).toBe('undefined')
        const autoRead = await import('../autoRead')
        const earlyRead = await import('../earlyRead')
        const entry = await import('../voiceUiEntry')
        expect(entry.startEarlyReader).toBe(earlyRead.startEarlyReader)
        expect(entry.prepareEarlyReading).toBe(autoRead.prepareEarlyReading)
        expect(autoRead.prepareAutoReading).toBeTypeOf('function')
        expect(entry.prepareAutoReading).toBe(autoRead.prepareAutoReading)

        const env = { inApp: false, nodePage: false, refresh: async () => {}, snapshot: () => ({ loaded: true, raw: {} }), lookup: { find: () => 'ok' as const } }
        expect(await autoRead.prepareAutoReading({ surface: 'hybrid', assistantId: 'a', text: 'Hi.', isCurrent: () => true }, env)).toEqual({ kind: 'off' })
        await vi.dynamicImportSettled()
        expect(loads.names).toEqual([])
    })
})
