/**
 * The page shim of the Android text-to-speech bridge. It gives the device speech adapter the `NativeHost` shape it already
 * drives for the browser's Web Speech API, but speaks through the host's `tts.*` commands over the main-frame channel, so the
 * adapter keeps its single owner, its playback era and its watchdog.
 *
 * Every command carries this document's page nonce first, and utterance ids are `<nonce>-<n>`: the host ends a page's speech
 * when a new nonce arrives and drops a command of a retired one. An event for any id but the current one changes nothing.
 * While the page is hidden nothing is posted: the utterance ends `hidden`, as the host would end it.
 *
 * Node-safe at load: the channel, the document and the nonce are read only when a method runs.
 */
import {
    hostChannelPresent, hostPageNonce, hostPost, hostRequest, subscribeTtsEvents, type HostRequest, type TtsHostEvent,
} from './hostBridge'
import type { NativeHost, NativeSynth, NativeUtterance, NativeVoice } from '../process/utility/speech/adapters/nativeSpeech'

/** The longest a caller waits for the engine to report ready, and for the host to open the settings screen. */
const BOUND_MS = 8_000

type EngineState = 'unknown' | 'ready' | 'failed'

class ShimUtterance implements NativeUtterance {
    voice: NativeVoice | null = null
    lang = ''
    pitchValue: number | null = null
    rateValue: number | null = null
    onstart: (() => void) | null = null
    onend: (() => void) | null = null
    onerror: ((event: { error?: string }) => void) | null = null

    constructor(public text: string) {}

    // An unset rate or pitch is sent as null, so the engine keeps the system's own default.
    get rate(): number {
        return this.rateValue ?? 1
    }

    set rate(value: number) {
        this.rateValue = value
    }

    get pitch(): number {
        return this.pitchValue ?? 1
    }

    set pitch(value: number) {
        this.pitchValue = value
    }
}

interface Current {
    id: string
    utterance: NativeUtterance
}

let engine: EngineState = 'unknown'
let voices: NativeVoice[] = []
let initRequest: HostRequest | null = null
let voicesRequest: HostRequest | null = null
let listening = false
let watching = false
let current: Current | null = null
let counter = 0
const voiceListeners = new Set<() => void>()
const changed = new Set<() => void>()

function notifyChanged(): void {
    for (const listener of [...changed]) {
        listener()
    }
}

function pageHidden(): boolean {
    return typeof document !== 'undefined' && document.visibilityState === 'hidden'
}

function readVoices(value: unknown): NativeVoice[] {
    if (!Array.isArray(value)) {
        return []
    }
    const read: NativeVoice[] = []
    for (const entry of value as unknown[]) {
        const candidate = entry as { name?: unknown, lang?: unknown, installed?: unknown, network?: unknown } | null
        if (typeof candidate?.name !== 'string' || candidate.name === '') {
            continue
        }
        read.push({
            name: candidate.name,
            ...(typeof candidate.lang === 'string' && candidate.lang !== '' ? { lang: candidate.lang } : {}),
            installed: candidate.installed === true,
            network: candidate.network === true,
        })
    }
    return read
}

function request(method: string): HostRequest | undefined {
    // The nonce is drawn only for a page that has a channel to tell it to.
    if (!hostChannelPresent()) {
        return undefined
    }
    return hostRequest('tts', method, [hostPageNonce()])
}

/** Asks the host to start its engine, once at a time. A rejected send is a failed engine, and a released channel is not. */
function startInit(): void {
    if (initRequest !== null || engine !== 'unknown') {
        return
    }
    const asked = request('init')
    if (!asked) {
        return
    }
    initRequest = asked
    const apply = (reply: Record<string, unknown> | null, rejected: boolean): void => {
        if (initRequest !== asked) {
            return
        }
        initRequest = null
        if (rejected) {
            engine = 'failed'
        } else if (reply === null) {
            engine = 'unknown'
        } else if (reply.ok === true) {
            voices = readVoices(reply.voices)
            engine = 'ready'
        } else {
            engine = 'failed'
        }
        notifyChanged()
    }
    asked.reply.then((reply) => apply(reply, false), () => apply(null, true))
}

/** Asks for the voices again, so a voice installed meanwhile is found; a listener of `voiceschanged` hears the new list. */
function refreshVoices(): void {
    if (voicesRequest !== null) {
        return
    }
    const asked = request('voices')
    if (!asked) {
        return
    }
    voicesRequest = asked
    asked.reply.then((reply) => {
        if (voicesRequest !== asked) {
            return
        }
        voicesRequest = null
        if (reply?.ok === true) {
            voices = readVoices(reply.voices)
            for (const listener of [...voiceListeners]) {
                listener()
            }
        }
    }, () => {
        if (voicesRequest === asked) {
            voicesRequest = null
        }
    })
}

function onVisibilityChange(): void {
    if (typeof document === 'undefined' || document.visibilityState !== 'visible') {
        return
    }
    if (engine === 'failed') {
        // The engine may have been installed or re-enabled while the user was away.
        engine = 'unknown'
        startInit()
    } else if (engine === 'ready') {
        refreshVoices()
    }
}

function watchVisibility(): void {
    if (watching || typeof document === 'undefined') {
        return
    }
    watching = true
    document.addEventListener('visibilitychange', onVisibilityChange)
}

/** The host's engine is gone or was never up: a cached ready is false, so the next ready asks the host again. */
function dropReady(code: string): void {
    if ((code === 'not-ready' || code === 'service') && engine === 'ready') {
        engine = 'unknown'
    }
}

function endCurrent(error: string): void {
    dropReady(error)
    const ended = current
    current = null
    try {
        ended?.utterance.onerror?.({ error })
    } catch {
        // The adapter's own callback failing leaves the shim with nothing current.
    }
}

function onEvent(event: TtsHostEvent | null): void {
    if (event === null) {
        // The channel went away: its host can no longer report anything, and a new one starts from nothing.
        listening = false
        engine = 'unknown'
        voices = []
        initRequest = null
        voicesRequest = null
        endCurrent('interrupted')
        notifyChanged()
        return
    }
    if (current === null || current.id !== event.id) {
        return
    }
    if (event.type === 'start') {
        try {
            current.utterance.onstart?.()
        } catch {
            // see endCurrent
        }
    } else if (event.type === 'done') {
        const ended = current
        current = null
        try {
            ended.utterance.onend?.()
        } catch {
            // see endCurrent
        }
    } else if (event.type === 'error') {
        endCurrent(event.code ?? 'synthesis')
    } else if (event.type === 'stop') {
        endCurrent(event.code === 'hidden' ? 'hidden' : 'interrupted')
    }
}

function listen(): void {
    if (listening) {
        return
    }
    listening = true
    subscribeTtsEvents(onEvent)
}

function finiteOrNull(value: number | null): number | null {
    return value !== null && Number.isFinite(value) ? value : null
}

const synth: NativeSynth = {
    getVoices: () => voices,
    speak(utterance: NativeUtterance): void {
        if (current !== null) {
            endCurrent('interrupted')
        }
        if (pageHidden()) {
            try {
                utterance.onerror?.({ error: 'hidden' })
            } catch {
                // see endCurrent
            }
            return
        }
        listen()
        const shim = utterance instanceof ShimUtterance ? utterance : null
        counter += 1
        const id = `${hostPageNonce()}-${counter}`
        current = { id, utterance }
        const posted = hostPost('tts', 'speak', [
            hostPageNonce(), id, utterance.text,
            utterance.voice ? utterance.voice.name : null,
            utterance.lang !== '' ? utterance.lang : null,
            finiteOrNull(shim ? shim.rateValue : null),
            finiteOrNull(shim ? shim.pitchValue : null),
            // The host speaks with an online voice only when the command says that the user allows it.
            ...(utterance.voice?.network === true ? [true] : []),
        ])
        if (!posted && current?.id === id) {
            endCurrent('service')
        }
    },
    cancel(): void {
        const stopping = current
        current = null
        if (stopping !== null) {
            hostPost('tts', 'stop', [hostPageNonce(), stopping.id])
        }
    },
    addEventListener(_type: 'voiceschanged', listener: () => void): void {
        voiceListeners.add(listener)
    },
    removeEventListener(_type: 'voiceschanged', listener: () => void): void {
        voiceListeners.delete(listener)
    },
}

/**
 * Resolves `ready` once the engine answered the init, or `no-engine` when it refused, never came up within the bound or the
 * caller aborted. A refusal or a timeout is kept until the page is visible again, so each later call answers at once.
 */
function ready(signal: AbortSignal): Promise<'ready' | 'no-engine'> {
    if (engine === 'ready') {
        return Promise.resolve('ready')
    }
    if (engine === 'failed' || signal.aborted) {
        return Promise.resolve('no-engine')
    }
    startInit()
    if (initRequest === null) {
        // There is no channel to ask.
        return Promise.resolve('no-engine')
    }
    return new Promise((resolve) => {
        let timer: ReturnType<typeof setTimeout> | undefined
        const finish = (result: 'ready' | 'no-engine'): void => {
            clearTimeout(timer)
            changed.delete(onChange)
            signal.removeEventListener('abort', onAbort)
            resolve(result)
        }
        const onChange = (): void => {
            if (engine === 'ready') {
                finish('ready')
            } else if (engine === 'failed' || initRequest === null) {
                finish('no-engine')
            }
        }
        const onAbort = (): void => finish('no-engine')
        changed.add(onChange)
        signal.addEventListener('abort', onAbort, { once: true })
        timer = setTimeout(() => {
            if (engine === 'unknown') {
                initRequest?.cancel()
                initRequest = null
                engine = 'failed'
            }
            notifyChanged()
            finish('no-engine')
        }, BOUND_MS)
    })
}

function availability(): 'available' | 'unavailable' | 'unknown' {
    // A hidden page never speaks, so a failed engine is not yet a verdict: the page decides when it is visible again.
    if (engine === 'failed' && pageHidden()) {
        return 'unknown'
    }
    return engine === 'ready' ? 'available' : engine === 'failed' ? 'unavailable' : 'unknown'
}

const host: NativeHost = { synth, Utterance: ShimUtterance, ready, availability, hidden: pageHidden }

/** The shim, or null where the host injected no channel (the caller then uses the browser's speech). */
export function androidTtsHost(): NativeHost | null {
    if (!hostChannelPresent()) {
        return null
    }
    listen()
    watchVisibility()
    startInit()
    return host
}

/** True when the host can open the system's text-to-speech settings. */
export function canOpenSpeechSettings(): boolean {
    return hostChannelPresent()
}

/** True where the phone's own speech engine speaks, whose online voices the user can allow. */
export function onlineVoicesOffered(): boolean {
    return hostChannelPresent()
}

/** Asks the host to open the text-to-speech settings: true when a screen opened, false when none did or the host did not answer in time. */
export async function openSpeechSettings(): Promise<boolean> {
    try {
        const asked = request('openSettings')
        if (!asked) {
            return false
        }
        let timer: ReturnType<typeof setTimeout> | undefined
        const bounded = new Promise<null>((resolve) => {
            timer = setTimeout(() => {
                asked.cancel()
                resolve(null)
            }, BOUND_MS)
        })
        try {
            const reply = await Promise.race([asked.reply, bounded])
            return reply?.ok === true
        } finally {
            clearTimeout(timer)
        }
    } catch {
        return false
    }
}
