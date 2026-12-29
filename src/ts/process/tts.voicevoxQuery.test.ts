/**
 * `sayTTS` (`./tts`) for VOICEVOX: the `audio_query` text parameter is percent-encoded, so `&`, `#`, `%` and `+` in the
 * sentence reach the engine intact instead of ending or mangling the parameter. A character without a style speaks with its
 * speaker's first one, and one without a speaker, or an answer without audio, ends in exactly one message.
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

import { language } from 'src/lang'
import { alertError } from '../alert'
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

describe('sayTTS VOICEVOX style and failures', () => {
    const STYLES = JSON.stringify([{ name: 'Normal', id: '3' }, { name: 'Sweet', id: '1' }])
    const say = (fields: Record<string, unknown>) => sayTTS({ ttsMode: 'VOICEVOX', chaId: 'c1', ...fields } as unknown as character, 'Hello')
    const answer = (status: number, type = 'application/json') => ({
        status, headers: new Headers({ 'content-type': type }), json: async () => ({ accent_phrases: [] }), arrayBuffer: async () => new ArrayBuffer(8),
    })
    const speakers = () => directFetchMock.mock.calls.map((call) => new URL(String(call[0])).searchParams.get('speaker'))
    const alerts = () => vi.mocked(alertError).mock.calls.map((call) => call[0])

    beforeEach(() => {
        vi.mocked(alertError).mockClear()
        directFetchMock.mockReset()
        directFetchMock.mockImplementation(async (url: string) => (url.includes('/synthesis') ? answer(500) : answer(200)))
    })

    it.each([
        ['no style', '', '3'],
        ['an absent style', undefined, '3'],
        ['a style of another speaker', '42', '3'],
        ['a chosen style', '1', '1'],
    ])('%s: both requests name the style that is spoken', async (_label, ttsSpeech, expected) => {
        const config = { speaker: STYLES }
        await say({ ttsSpeech, voicevoxConfig: config })
        expect(speakers()).toEqual([expected, expected])
        expect(config).toEqual({ speaker: STYLES })
    })

    it.each([['null', null], ['no styles', '[]'], ['not JSON', '{'], ['absent', undefined]])('a speaker that is %s and no style: one message and no request', async (_label, speaker) => {
        await say({ ttsSpeech: '', voicevoxConfig: { speaker } })
        expect(alerts()).toEqual([language.errors.voicevoxNoSpeaker])
        expect(directFetchMock).not.toHaveBeenCalled()
    })

    it('guard: a chosen style without a readable speaker is still spoken', async () => {
        await say({ ttsSpeech: '7' })
        expect(speakers()).toEqual(['7', '7'])
    })

    it.each([
        ['the query is refused', 422, 'audio/wav', 422, 1],
        ['the synthesis is refused', 200, 'application/json', 500, 2],
        ['the synthesis answers something else than audio', 200, 'text/html', 200, 2],
    ])('%s: one message with the status', async (_label, query, type, status, requests) => {
        directFetchMock.mockImplementation(async (url: string) => (url.includes('/synthesis') ? answer(status, type) : answer(query)))
        await say({ ttsSpeech: '1' })
        expect(alerts()).toEqual([language.errors.voicevoxNoAudio(status)])
        expect(directFetchMock).toHaveBeenCalledTimes(requests)
    })
})
