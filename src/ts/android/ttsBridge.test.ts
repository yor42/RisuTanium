// @vitest-environment happy-dom

/**
 * The page shim of the Android text-to-speech bridge against a fake channel. Every byte the page sends and every reply the
 * host sends is taken from the frozen fixture the Kotlin encoder test also reads, so a drift on either side fails a test.
 * A passing test says nothing about the native engine.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createHostChannelFake, type HostChannelFake } from './hostChannelFake'
import type { NativeHost, NativeUtterance } from '../process/utility/speech/adapters/nativeSpeech'

interface Fixture {
    page: string
    utterance: string
    pageToHost: Array<{ name: string, message: string }>
    hostToPage: Array<{ name: string, json: string }>
}

const fixture = JSON.parse(readFileSync(resolve(__dirname, '../../../src-tauri/gen/android/app/src/test/resources/tts-host-messages.json'), 'utf8')) as Fixture

function sent(name: string): string {
    const entry = fixture.pageToHost.find((candidate) => candidate.name === name)
    if (!entry) throw new Error(`fixture lacks ${name}`)
    return entry.message
}

function received(name: string): string {
    const entry = fixture.hostToPage.find((candidate) => candidate.name === name)
    if (!entry) throw new Error(`fixture lacks ${name}`)
    return entry.json
}

const PATTERN = [0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef]

type Bridge = typeof import('./ttsBridge')

let fake: HostChannelFake
let bridge: Bridge
let host: NativeHost
let visibility: 'visible' | 'hidden' = 'visible'
const watchers: Array<() => void> = []

/** A fresh module graph, so the shim's state and the page nonce start over; the random bytes spell the fixture's page nonce. */
async function load(): Promise<void> {
    vi.resetModules()
    vi.stubGlobal('crypto', {
        getRandomValues: <T extends ArrayBufferView>(array: T): T => {
            const view = array as unknown as Uint8Array
            for (let index = 0; index < view.length; index += 1) view[index] = PATTERN[index % PATTERN.length]
            return array
        },
    })
    bridge = await import('./ttsBridge')
    const created = bridge.androidTtsHost()
    if (!created) throw new Error('expected a host with a channel')
    host = created
}

function rawPosts(): string[] {
    return fake.channel.postMessage.mock.calls.map((call) => call[0])
}

function postsTo(method: string): string[] {
    return rawPosts().filter((message) => (JSON.parse(message) as { bridge: string, method: string }).bridge === 'tts' && (JSON.parse(message) as { method: string }).method === method)
}

/** The fixture's request bytes with the call id this page really used. */
function withId(message: string, actual: string): string {
    const id = (JSON.parse(actual) as { id: number }).id
    return message.replace(/"id":\d+\}$/, `"id":${id}}`)
}

/** Answers the latest request of one method with the fixture's reply bytes under that request's id. */
function answer(method: string, name: string): void {
    const posts = postsTo(method)
    const id = (JSON.parse(posts[posts.length - 1]) as { id: number }).id
    fake.deliver(received(name).replace(/^\{"id":\d+,/, `{"id":${id},`))
}

async function ready(): Promise<'ready' | 'no-engine'> {
    const pending = host.ready?.(new AbortController().signal)
    if (!pending) throw new Error('the shim has a ready')
    await Promise.resolve()
    return pending
}

async function readyOk(): Promise<void> {
    const pending = host.ready?.(new AbortController().signal)
    await Promise.resolve()
    answer('init', 'initOk')
    expect(await pending).toBe('ready')
}

function utterance(text: string): NativeUtterance {
    return new host.Utterance(text)
}

function setVisibility(state: 'visible' | 'hidden'): void {
    visibility = state
    document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(async () => {
    visibility = 'visible'
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
    // Each fresh module graph adds its own visibility listener; the previous graphs' listeners must not answer this test's events.
    const add = document.addEventListener.bind(document)
    vi.spyOn(document, 'addEventListener').mockImplementation((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
        if (type === 'visibilitychange') watchers.push(() => document.removeEventListener(type, listener))
        add(type, listener, options)
    })
    fake = createHostChannelFake()
    window.__risuTaniumHost = fake.channel
    await load()
})

afterEach(() => {
    for (const stop of watchers.splice(0)) stop()
    vi.restoreAllMocks()
    vi.useRealTimers()
    delete window.__risuTaniumHost
    Reflect.deleteProperty(document, 'visibilityState')
    vi.unstubAllGlobals()
})

describe('the host and its readiness', () => {
    test('there is no shim without a channel', async () => {
        delete window.__risuTaniumHost
        expect(bridge.androidTtsHost()).toBeNull()
        expect(bridge.canOpenSpeechSettings()).toBe(false)
        expect(await bridge.openSpeechSettings()).toBe(false)
    })

    test('T1/T24: init goes out as the fixture bytes, and the voices of the reply are the synchronous cache', async () => {
        expect(host.synth.getVoices()).toEqual([])
        expect(host.availability?.()).toBe('unknown')
        const pending = host.ready?.(new AbortController().signal)
        await Promise.resolve()
        expect(postsTo('init')).toHaveLength(1)
        expect(postsTo('init')[0]).toBe(withId(sent('init'), postsTo('init')[0]))
        answer('init', 'initOk')
        expect(await pending).toBe('ready')
        expect(host.availability?.()).toBe('available')
        expect(host.synth.getVoices()).toEqual([
            { name: 'en-us-x-sfg-local', lang: 'en-US', installed: true, network: false },
            { name: 'ko-kr-x-ism-network', lang: 'ko-KR', installed: false, network: true },
        ])
        expect(await ready()).toBe('ready')
        expect(postsTo('init')).toHaveLength(1)
    })

    test('T17: an init the engine refuses ends the wait as no-engine with nothing spoken, and availability is unavailable', async () => {
        const pending = host.ready?.(new AbortController().signal)
        await Promise.resolve()
        answer('init', 'initEngineMissing')
        expect(await pending).toBe('no-engine')
        expect(host.availability?.()).toBe('unavailable')
        expect(await ready()).toBe('no-engine')
        expect(postsTo('speak')).toHaveLength(0)
    })

    test('T8/T17: a host that never answers is no-engine at the 8 s bound and is not asked again until the page is visible again', async () => {
        vi.useFakeTimers()
        const pending = host.ready?.(new AbortController().signal)
        await vi.advanceTimersByTimeAsync(7999)
        let settled = false
        void pending?.then(() => { settled = true })
        await Promise.resolve()
        expect(settled).toBe(false)
        await vi.advanceTimersByTimeAsync(1)
        expect(await pending).toBe('no-engine')
        expect(host.availability?.()).toBe('unavailable')
        expect(await ready()).toBe('no-engine')
        expect(postsTo('init')).toHaveLength(1)
        expect(postsTo('speak')).toHaveLength(0)
    })

    test('T8/M51: after an engine failure a visible visibilitychange asks again, and the next ready is ready', async () => {
        const first = host.ready?.(new AbortController().signal)
        await Promise.resolve()
        answer('init', 'initEngineMissing')
        expect(await first).toBe('no-engine')
        setVisibility('hidden')
        expect(postsTo('init')).toHaveLength(1)
        setVisibility('visible')
        expect(postsTo('init')).toHaveLength(2)
        const second = host.ready?.(new AbortController().signal)
        await Promise.resolve()
        answer('init', 'initOk')
        expect(await second).toBe('ready')
        expect(host.availability?.()).toBe('available')
    })

    test('an engine-unavailable outcome (not-ready or service) drops the cached ready, so the next ready asks the host again; other errors keep it', async () => {
        for (const code of ['not-ready', 'service']) {
            fake = createHostChannelFake()
            window.__risuTaniumHost = fake.channel
            await load()
            await readyOk()
            const speaking = utterance('One.')
            const failed = vi.fn()
            speaking.onerror = failed
            host.synth.speak(speaking)
            fake.deliver(JSON.stringify({ event: 'tts', id: `${fixture.page}-1`, type: 'error', code }))
            expect(failed).toHaveBeenCalledWith({ error: code })
            expect(host.availability?.()).toBe('unknown')
            const again = host.ready?.(new AbortController().signal)
            await Promise.resolve()
            expect(postsTo('init')).toHaveLength(2)
            answer('init', 'initOk')
            expect(await again).toBe('ready')
        }
        fake = createHostChannelFake()
        window.__risuTaniumHost = fake.channel
        await load()
        await readyOk()
        host.synth.speak(utterance('One.'))
        fake.deliver(JSON.stringify({ event: 'tts', id: `${fixture.page}-1`, type: 'error', code: 'language-unavailable' }))
        expect(host.availability?.()).toBe('available')
        expect(await ready()).toBe('ready')
        expect(postsTo('init')).toHaveLength(1)
    })

    test('a hostPost that fails drops the cached ready too', async () => {
        await readyOk()
        const speaking = utterance('One.')
        const failed = vi.fn()
        speaking.onerror = failed
        fake.channel.postMessage.mockImplementationOnce(() => { throw new Error('closed') })
        host.synth.speak(speaking)
        expect(failed).toHaveBeenCalledWith({ error: 'service' })
        expect(host.availability?.()).toBe('unknown')
    })

    test('MC-14439: while the page is hidden a failed engine is not reported unavailable, and a visible page reports it again', async () => {
        const pending = host.ready?.(new AbortController().signal)
        await Promise.resolve()
        answer('init', 'initEngineMissing')
        expect(await pending).toBe('no-engine')
        expect(host.availability?.()).toBe('unavailable')
        expect(host.hidden?.()).toBe(false)
        visibility = 'hidden'
        expect(host.availability?.()).toBe('unknown')
        expect(host.hidden?.()).toBe(true)
    })

    test('a wait the caller aborts ends as no-engine without marking the engine failed', async () => {
        const controller = new AbortController()
        const pending = host.ready?.(controller.signal)
        await Promise.resolve()
        controller.abort()
        expect(await pending).toBe('no-engine')
        expect(host.availability?.()).toBe('unknown')
        const again = host.ready?.(new AbortController().signal)
        await Promise.resolve()
        answer('init', 'initOk')
        expect(await again).toBe('ready')
        expect(postsTo('init')).toHaveLength(1)
    })

    test('T9/M9: the voices are asked for again when the page is visible, and a listener hears the change', async () => {
        await readyOk()
        const heard = vi.fn()
        host.synth.addEventListener?.('voiceschanged', heard)
        setVisibility('visible')
        expect(postsTo('voices')).toHaveLength(1)
        expect(postsTo('voices')[0]).toBe(withId(sent('voices'), postsTo('voices')[0]))
        answer('voices', 'voicesNone')
        await Promise.resolve()
        expect(host.synth.getVoices()).toEqual([])
        expect(heard).toHaveBeenCalledTimes(1)
        host.synth.removeEventListener?.('voiceschanged', heard)
        setVisibility('visible')
        answer('voices', 'voicesNone')
        await Promise.resolve()
        expect(heard).toHaveBeenCalledTimes(1)
    })
})

describe('speaking, stopping and the host events', () => {
    test('T24: speak and stop go out as the fixture bytes, the page nonce first and ids counting from 1 under it', async () => {
        await readyOk()
        const named = utterance('Hello. 안녕하세요。')
        named.voice = { name: 'en-us-x-sfg-local' }
        named.rate = 1
        named.pitch = 1.5
        host.synth.speak(named)
        expect(postsTo('speak')[0]).toBe(sent('speakNamedVoice'))
        host.synth.cancel()
        expect(postsTo('stop')).toEqual([sent('stop')])
        const located = utterance('안녕')
        located.lang = 'ko-KR'
        host.synth.speak(located)
        expect(postsTo('speak')[1]).toBe(sent('speakLocale'))
        for (const message of rawPosts().map((raw) => JSON.parse(raw) as { bridge: string, args: unknown[] }).filter((entry) => entry.bridge === 'tts')) {
            expect(message.args[0]).toBe(fixture.page)
        }
    })

    test('an utterance with no rate, pitch, voice or language sends nulls, so the engine keeps the system defaults', async () => {
        await readyOk()
        host.synth.speak(utterance('Hi.'))
        expect((JSON.parse(postsTo('speak')[0]) as { args: unknown[] }).args.slice(3)).toEqual([null, null, null, null])
    })

    test('L70: only a network voice adds the online mark, as the last argument', async () => {
        await readyOk()
        const online = utterance('Hi.')
        online.voice = { name: 'ko-kr-x-ism-network', network: true }
        host.synth.speak(online)
        const local = utterance('Hi.')
        local.voice = { name: 'en-us-x-sfg-local', network: false }
        host.synth.speak(local)
        const args = postsTo('speak').map((raw) => (JSON.parse(raw) as { args: unknown[] }).args.slice(3))
        expect(args).toEqual([['ko-kr-x-ism-network', null, null, null, true], ['en-us-x-sfg-local', null, null, null]])
    })

    test('cancel with nothing speaking posts nothing', async () => {
        await readyOk()
        host.synth.cancel()
        expect(postsTo('stop')).toEqual([])
    })

    test('T7/M2: only the current id is heard; done ends, errors carry their code, a hidden stop is hidden and any other stop is interrupted', async () => {
        await readyOk()
        const first = utterance('One.')
        const ended = vi.fn()
        const failed = vi.fn()
        first.onend = ended
        first.onerror = failed
        host.synth.speak(first)
        const stale = received('eventDone').replace(fixture.utterance, `${fixture.page}-99`)
        fake.deliver(stale)
        expect(ended).not.toHaveBeenCalled()
        fake.deliver(received('eventStart'))
        expect(ended).not.toHaveBeenCalled()
        fake.deliver(received('eventDone'))
        expect(ended).toHaveBeenCalledTimes(1)
        fake.deliver(received('eventDone'))
        expect(ended).toHaveBeenCalledTimes(1)

        const second = utterance('Two.')
        second.onerror = failed
        host.synth.speak(second)
        fake.deliver(received('eventErrorLanguage').replace('-1"', '-2"'))
        expect(failed).toHaveBeenLastCalledWith({ error: 'language-unavailable' })

        const third = utterance('Three.')
        third.onerror = failed
        host.synth.speak(third)
        fake.deliver(received('eventStopHidden').replace('-1"', '-3"'))
        expect(failed).toHaveBeenLastCalledWith({ error: 'hidden' })

        const fourth = utterance('Four.')
        fourth.onerror = failed
        host.synth.speak(fourth)
        fake.deliver(JSON.stringify({ event: 'tts', id: `${fixture.page}-4`, type: 'stop', code: 'focus-lost' }))
        expect(failed).toHaveBeenLastCalledWith({ error: 'interrupted' })
        expect(failed).toHaveBeenCalledTimes(3)
    })

    test('T7: releasing the channel while an utterance speaks ends it interrupted, once', async () => {
        await readyOk()
        const speaking = utterance('One.')
        const failed = vi.fn()
        speaking.onerror = failed
        host.synth.speak(speaking)
        delete window.__risuTaniumHost
        bridge.androidTtsHost()
        expect(failed).toHaveBeenCalledTimes(1)
        expect(failed).toHaveBeenCalledWith({ error: 'interrupted' })
    })

    test('T22/M33: while the page is hidden nothing is posted and the utterance ends hidden', async () => {
        await readyOk()
        setVisibility('hidden')
        const speaking = utterance('One.')
        const failed = vi.fn()
        speaking.onerror = failed
        host.synth.speak(speaking)
        expect(postsTo('speak')).toEqual([])
        expect(failed).toHaveBeenCalledWith({ error: 'hidden' })
        setVisibility('visible')
        host.synth.speak(utterance('Two.'))
        expect(postsTo('speak')).toHaveLength(1)
    })

    test('a new speak ends the utterance it replaces as interrupted', async () => {
        await readyOk()
        const first = utterance('One.')
        const failed = vi.fn()
        first.onerror = failed
        host.synth.speak(first)
        host.synth.speak(utterance('Two.'))
        expect(failed).toHaveBeenCalledWith({ error: 'interrupted' })
        expect(postsTo('speak')).toHaveLength(2)
    })
})

describe('opening the system speech settings', () => {
    test('T24: the request is the fixture bytes and the reply says whether a screen opened', async () => {
        expect(bridge.canOpenSpeechSettings()).toBe(true)
        const opening = bridge.openSpeechSettings()
        await Promise.resolve()
        expect(postsTo('openSettings')[0]).toBe(withId(sent('openSettings'), postsTo('openSettings')[0]))
        answer('openSettings', 'settingsOk')
        expect(await opening).toBe(true)
        const refused = bridge.openSpeechSettings()
        await Promise.resolve()
        answer('openSettings', 'settingsNone')
        expect(await refused).toBe(false)
    })

    test('a host that never answers is false at the bound', async () => {
        vi.useFakeTimers()
        const opening = bridge.openSpeechSettings()
        await vi.advanceTimersByTimeAsync(8000)
        expect(await opening).toBe(false)
    })
})
