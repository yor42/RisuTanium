// @vitest-environment happy-dom

/** The switch for online voices: off unless this device's own storage says on, and held for the page where storage refuses it. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NativeHost, NativeUtterance } from '../adapters/nativeSpeech'
import { ONLINE_VOICES_KEY, onlineVoicesActive, onlineVoicesAllowed, setOnlineVoicesAllowed } from '../onlineVoices'
import { buildVoiceAdapter } from '../voiceAdapters'

const phone = vi.hoisted(() => ({ engine: true }))
vi.mock('src/ts/android/ttsBridge', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/android/ttsBridge')>()),
    onlineVoicesOffered: () => phone.engine,
}))

function memoryStorage(refuse = false): Storage {
    const values = new Map<string, string>()
    return {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => {
            if (refuse) throw new Error('refused')
            values.set(key, value)
        },
        removeItem: (key: string) => { values.delete(key) },
    } as unknown as Storage
}

beforeEach(() => { vi.stubGlobal('localStorage', memoryStorage()) })
afterEach(() => {
    phone.engine = true
    vi.stubGlobal('localStorage', memoryStorage())
    setOnlineVoicesAllowed(false)
    vi.unstubAllGlobals()
})

describe('online voices switch', () => {
    it('is off when absent or unknown, and is kept as one value of this device', () => {
        expect(onlineVoicesAllowed()).toBe(false)
        localStorage.setItem(ONLINE_VOICES_KEY, 'true')
        expect(onlineVoicesAllowed()).toBe(false)
        setOnlineVoicesAllowed(true)
        expect(localStorage.getItem(ONLINE_VOICES_KEY)).toBe('1')
        expect(onlineVoicesAllowed()).toBe(true)
        setOnlineVoicesAllowed(false)
        expect(localStorage.getItem(ONLINE_VOICES_KEY)).toBeNull()
        expect(onlineVoicesAllowed()).toBe(false)
    })

    it('holds for the page when storage refuses it', () => {
        vi.stubGlobal('localStorage', memoryStorage(true))
        setOnlineVoicesAllowed(true)
        expect(onlineVoicesAllowed()).toBe(true)
    })

    it('decides whether a stored online voice speaks, and is not read where the phone engine does not speak', async () => {
        const spoken: NativeUtterance[] = []
        const host: NativeHost = {
            synth: {
                getVoices: () => [{ name: 'Cloud', voiceURI: 'cloud', lang: 'en-US', installed: true, network: true }],
                speak: (utterance) => { spoken.push(utterance) },
                cancel: () => {},
            },
            Utterance: class { text: string; voice = null; lang = ''; rate = 1; pitch = 1; onend = null; onerror = null; constructor(text: string) { this.text = text } },
        }
        const start = async () => {
            const built = buildVoiceAdapter({ connectionId: 'dev', voice: 'cloud' }, { adapter: 'device-speech' }, { inApp: true, nodePage: false }, { native: { host: () => host } })
            if (!built.ok) throw new Error('not built')
            return built.adapter.start({ text: 'Hi.' }, new AbortController().signal)
        }
        expect(await start()).toMatchObject({ ok: false, failure: { kind: 'voice-unavailable' } })
        setOnlineVoicesAllowed(true)
        expect((await start()).ok).toBe(true)

        phone.engine = false
        const read = vi.spyOn(localStorage, 'getItem')
        expect(onlineVoicesActive()).toBe(false)
        expect(await start()).toMatchObject({ ok: false, failure: { kind: 'voice-unavailable' } })
        expect(read).not.toHaveBeenCalled()
        expect(spoken).toHaveLength(0)
    })
})
