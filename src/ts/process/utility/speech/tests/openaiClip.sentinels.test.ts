// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * The clip adapter has no app-wide key, hook, translator or interceptor path. Every module that could
 * supply one is mocked with a load counter and call spies; a request through the adapter must load none
 * of them, call none of them, and carry none of their sentinel values.
 */
const probes = vi.hoisted(() => ({
    loads: [] as string[],
    appKey: 'sk-SENTINEL-APP-WIDE',
    currentKey: vi.fn(),
    getDatabase: vi.fn(),
    runTranslator: vi.fn(),
    translateVox: vi.fn(),
    globalFetch: vi.fn(),
    fetchNative: vi.fn(),
}))

vi.mock('src/ts/storage/database.svelte', () => {
    probes.loads.push('database.svelte')
    const db = { openAIKey: probes.appKey, elevenLabKey: probes.appKey, google: { accessToken: probes.appKey } }
    probes.getDatabase.mockReturnValue(db)
    return { getDatabase: probes.getDatabase, setDatabase: vi.fn() }
})
vi.mock('src/ts/process/request/secretKey', () => {
    probes.loads.push('secretKey')
    probes.currentKey.mockResolvedValue(probes.appKey)
    return { currentKey: probes.currentKey, currentServiceKey: probes.currentKey, leaseRequestKey: probes.currentKey }
})
vi.mock('src/ts/translator/translator', () => {
    probes.loads.push('translator')
    return { runTranslator: probes.runTranslator, translateVox: probes.translateVox }
})
vi.mock('src/ts/globalApi.svelte', () => {
    probes.loads.push('globalApi.svelte')
    return { globalFetch: probes.globalFetch, fetchNative: probes.fetchNative }
})
vi.mock('src/ts/process/connections/connections', () => {
    probes.loads.push('connections')
    return {}
})

import { createOpenAIClipAdapter } from '../adapters/openaiClip'
import type { SpeechTransport } from '../transport'
import { getTTSPostprocessors, getTTSPreprocessors, registerTTSPostprocessor, registerTTSPreprocessor, unregisterTTSPostprocessor, unregisterTTSPreprocessor } from '../../../ttsHooks'
import { cancelTTSPlayback } from '../../../ttsPlayback'
import { resetInFlightForTest } from '../../../inFlightWork'

afterEach(() => {
    cancelTTSPlayback()
    resetInFlightForTest()
    vi.restoreAllMocks()
})

describe('clip adapter isolation from app-wide state', () => {
    it('loads, calls and carries none of the app-wide key, translator, global fetch or hook paths', async () => {
        const pre = vi.fn(async () => ({ text: 'REWRITTEN BY PRE' }))
        const post = vi.fn(async () => ({}))
        registerTTSPreprocessor(pre)
        registerTTSPostprocessor(post)
        expect(getTTSPreprocessors()).toHaveLength(1)
        expect(getTTSPostprocessors()).toHaveLength(1)
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('must not run'))
        const captured: { url: string, headers: Record<string, string>, body: string }[] = []
        const transport: SpeechTransport = async (url, request) => {
            captured.push({ url, headers: request.headers, body: request.body })
            return new Response(new Uint8Array([9]), { status: 200, headers: { 'content-type': 'audio/mpeg' } })
        }
        try {
            for (const key of [null, async () => 'sk-SENTINEL-CONN'] as const) {
                const built = createOpenAIClipAdapter({
                    baseUrl: 'https://tts.example.com/v1', model: 'm', voice: 'v', format: 'mp3', key, allowPrivate: false,
                }, { transport })
                if (!built.ok) throw new Error('adapter refused')
                const result = await built.adapter.start({ text: 'Spoken text only.' }, new AbortController().signal)
                expect(result.ok).toBe(true)
            }
        } finally {
            unregisterTTSPreprocessor(pre)
            unregisterTTSPostprocessor(post)
        }
        expect(captured).toHaveLength(2)
        const wire = JSON.stringify(captured)
        expect(wire).not.toContain(probes.appKey)
        expect(wire).not.toContain('REWRITTEN BY PRE')
        expect(JSON.parse(captured[0].body).input).toBe('Spoken text only.')
        expect(captured[0].headers.Authorization).toBeUndefined()
        expect(captured[1].headers.Authorization).toBe('Bearer sk-SENTINEL-CONN')
        expect(pre).not.toHaveBeenCalled()
        expect(post).not.toHaveBeenCalled()
        for (const spy of [probes.currentKey, probes.getDatabase, probes.runTranslator, probes.translateVox, probes.globalFetch, probes.fetchNative, fetchSpy]) {
            expect(spy).not.toHaveBeenCalled()
        }
        expect(probes.loads).toEqual([])
    })
})
