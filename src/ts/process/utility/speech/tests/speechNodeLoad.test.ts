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
    return { isTauri: false }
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
