/**
 * `sayTTS` (`./tts`) for VOICEVOX: the `audio_query` text parameter is percent-encoded, so `&`, `#`, `%` and `+` in the
 * sentence reach the engine intact instead of ending or mangling the parameter.
 *
 * `directFetch`, the translator and the alert are recording fakes; nothing here touches a network.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const directFetchMock = vi.hoisted(() => vi.fn())

vi.mock(import('../network/androidHttp'), async (importOriginal) => ({
    ...(await importOriginal()),
    directFetch: directFetchMock,
}) as unknown as typeof import('../network/androidHttp'))
vi.mock(import('../alert'), () => ({ alertError: vi.fn() }) as unknown as typeof import('../alert'))
vi.mock(import('../storage/database.svelte'), () => ({
    getCurrentCharacter: vi.fn(() => null),
    getDatabase: vi.fn(() => ({ voicevoxUrl: 'http://voicevox.test' })),
}) as unknown as typeof import('../storage/database.svelte'))
vi.mock(import('../translator/translator'), () => ({
    runTranslator: vi.fn(async (text: string): Promise<string> => text),
    translateVox: vi.fn(async (text: string): Promise<string> => text),
}) as unknown as typeof import('../translator/translator'))
vi.mock(import('../globalApi.svelte'), () => ({
    globalFetch: vi.fn(),
    loadAsset: vi.fn(),
}) as unknown as typeof import('../globalApi.svelte'))
vi.mock(import('./transformers'), () => ({ runVITS: vi.fn() }) as unknown as typeof import('./transformers'))
vi.mock(import('../util'), () => ({
    sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
}) as unknown as typeof import('../util'))

import { sayTTS } from './tts'
import type { character } from '../storage/database.svelte'

describe('sayTTS VOICEVOX audio_query', () => {
    beforeEach(() => {
        directFetchMock.mockReset()
        // A non-200 reply ends the flow right after the request is built.
        directFetchMock.mockResolvedValue({ status: 500 })
    })

    it('percent-encodes reserved characters in the text parameter', async () => {
        const text = '売上は100%増、R&D部門 #1 は 1+1=2 です'
        await sayTTS({ ttsMode: 'VOICEVOX', ttsSpeech: '1', chaId: 'c1' } as unknown as character, text)

        const call = directFetchMock.mock.calls.find((c) => String(c[0]).includes('/audio_query'))
        expect(call).toBeDefined()
        const url = new URL(String(call![0]))
        expect(url.searchParams.get('text')).toBe(text)
        expect(url.searchParams.get('speaker')).toBe('1')
    })
})
