// @vitest-environment happy-dom

/**
 * VOICEVOX (`sayTTS` and the speaker list in `./tts`) and the route its requests take. The release build's cleartext policy
 * refuses an `http:` fetch in the Android WebView.
 *
 * Invariants pinned here:
 *  - on Android an `http:` server is asked only through `fetchNative`, for the speakers, the audio query and the synthesis;
 *  - https on Android, and every address on a desktop or Node page, keep the page's own fetch with the same arguments;
 *  - a server that cannot be reached ends with one alert that carries the cause.
 *
 * `fetch`, `fetchNative`, the translator, the alert and `AudioContext` are recording fakes, and the operating-system plugin is
 * a box mock; nothing here touches a network or an audio device.
 */

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

//#region module mocks

const alertErrorMock = vi.hoisted(() => vi.fn())
const translateVoxMock = vi.hoisted(() => vi.fn(async (text: string): Promise<string> => text))
const fetchNativeMock = vi.hoisted(() => vi.fn())
const box = vi.hoisted(() => ({ os: 'android', url: 'http://voicevox.test' }))

vi.mock('@tauri-apps/plugin-os', () => ({
    type: () => {
        if (box.os === 'throw') {
            throw new Error('no operating-system plugin')
        }
        return box.os
    },
}))

vi.mock(import('../alert'), () => ({
    alertError: alertErrorMock,
}) as unknown as typeof import('../alert'))

vi.mock(import('../storage/database.svelte'), () => ({
    getCurrentCharacter: vi.fn(() => null),
    getDatabase: vi.fn(() => ({ voicevoxUrl: box.url })),
}) as unknown as typeof import('../storage/database.svelte'))

vi.mock(import('../translator/translator'), () => ({
    runTranslator: vi.fn(async (text: string): Promise<string> => text),
    translateVox: translateVoxMock,
}) as unknown as typeof import('../translator/translator'))

vi.mock(import('../globalApi.svelte'), () => ({
    fetchNative: fetchNativeMock,
    globalFetch: vi.fn(),
    loadAsset: vi.fn(),
}) as unknown as typeof import('../globalApi.svelte'))

vi.mock(import('./transformers'), () => ({
    runVITS: vi.fn(),
}) as unknown as typeof import('./transformers'))

vi.mock(import('../util'), () => ({
    sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
}) as unknown as typeof import('../util'))

//#endregion

import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { getVOICEVOXVoices, sayTTS } from './tts'
import type { character } from '../storage/database.svelte'

class FakeContext {
    destination = {}
    close = vi.fn(async () => {})
    decodeAudioData() { return Promise.resolve({ duration: 1 }) }
    createBufferSource() { return { connect: vi.fn(), start: vi.fn(), stop: vi.fn(), buffer: null } }
    createGain() { return { gain: { value: 1 }, connect: vi.fn() } }
}

const speaker = { chaId: 'c', type: 'character', ttsSpeech: 'v', ttsMode: 'VOICEVOX' } as unknown as character

let fetchMock: ReturnType<typeof vi.fn>

const replyFor = (url: string) => {
    const wav = String(url).includes('/synthesis')
    return {
        status: 200,
        headers: new Headers({ 'content-type': wav ? 'audio/wav' : 'application/json' }),
        arrayBuffer: async () => new ArrayBuffer(8),
        json: async () => String(url).endsWith('/speakers')
            ? [{ name: 'Test', styles: [{ name: 'Normal', id: 3 }] }]
            : { accent_phrases: [] },
    }
}

const alertTexts = () => alertErrorMock.mock.calls.map((call) => String(call[0]))

beforeEach(() => {
    box.os = 'android'
    box.url = 'http://voicevox.test'
    fetchNativeMock.mockImplementation(async (url: string) => replyFor(url))
    translateVoxMock.mockImplementation(async (text: string) => text)
    fetchMock = vi.fn(async (url: string) => replyFor(url))
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('AudioContext', FakeContext)
    vi.stubGlobal('speechSynthesis', { cancel: vi.fn() })
    vi.stubGlobal('SpeechSynthesisUtterance', class {})
})

afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
})

const failedAlert = fillLang(language.errors.ttsError, { error: 'Error: connection refused' })
const plainAlert = fillLang(language.errors.ttsError, { error: 'TypeError: Failed to fetch' })
const urls = (mock: ReturnType<typeof vi.fn>) => mock.mock.calls.map((call) => String(call[0]))

describe('VOICEVOX on Android with an http address', () => {
    test('L69 the query and the synthesis go through the native route, with a body on both, and the voice plays', async () => {
        const decoded = vi.spyOn(FakeContext.prototype, 'decodeAudioData')
        await sayTTS(speaker, 'Hello')

        expect(fetchMock).not.toHaveBeenCalled()
        expect(urls(fetchNativeMock)).toEqual([
            'http://voicevox.test/audio_query?text=Hello&speaker=v', 'http://voicevox.test/synthesis?speaker=v',
        ])
        const [query, synthesis] = fetchNativeMock.mock.calls.map((call) => call[1])
        expect(query).toMatchObject({ method: 'POST', body: '', logFetch: false })
        expect(JSON.parse(synthesis.body)).toMatchObject({ accent_phrases: [], speedScale: expect.any(Number) })
        expect(decoded).toHaveBeenCalledTimes(1)
        expect(alertTexts()).toEqual([])
    })

    test('L69 the speaker list goes through the native route', async () => {
        const voices = await getVOICEVOXVoices()

        expect(fetchMock).not.toHaveBeenCalled()
        expect(fetchNativeMock.mock.calls).toEqual([['http://voicevox.test/speakers', { method: 'GET', logFetch: false }]])
        expect(voices[1]).toEqual({ name: 'Test', list: JSON.stringify([{ name: 'Normal', id: '3' }]) })
    })

    test('a server that cannot be reached ends with one alert that carries the cause', async () => {
        fetchNativeMock.mockImplementation(async () => { throw new Error('connection refused') })

        await sayTTS(speaker, 'Hello')

        expect(alertTexts()).toEqual([failedAlert])
    })

    test('G5 a TypeError from the translation step keeps its own alert and no request is made', async () => {
        translateVoxMock.mockImplementation(async () => { throw new TypeError('Failed to fetch') })

        await sayTTS(speaker, 'Hello')

        expect(alertTexts()).toEqual([plainAlert])
        expect(fetchNativeMock).not.toHaveBeenCalled()
    })
})

describe('VOICEVOX everywhere else keeps the page fetch', () => {
    test.each([
        ['windows', 'http://voicevox.test'], ['throw', 'http://voicevox.test'], ['android', 'https://voicevox.test'],
    ])('on %s with %s', async (os, url) => {
        box.os = os
        box.url = url
        await sayTTS(speaker, 'Hello')
        await getVOICEVOXVoices()

        expect(fetchNativeMock).not.toHaveBeenCalled()
        expect(urls(fetchMock)).toEqual([`${url}/audio_query?text=Hello&speaker=v`, `${url}/synthesis?speaker=v`, `${url}/speakers`])
        expect(fetchMock.mock.calls[0][1]).not.toHaveProperty('body')
    })

    test('G4 a refusal on a desktop page keeps the alert it had', async () => {
        box.os = 'windows'
        fetchMock.mockImplementation(async () => { throw new TypeError('Failed to fetch') })

        await sayTTS(speaker, 'Hello')

        expect(alertTexts()).toEqual([plainAlert])
    })
})
