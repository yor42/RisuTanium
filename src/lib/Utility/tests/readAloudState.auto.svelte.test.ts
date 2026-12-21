// @vitest-environment jsdom

/**
 * The page's automatic reading owner (#2372 stage D3), driven with synthetic final-reply events and a fake voice API, so each
 * rule of `attachAutoReading` and its start is exercised without the conversation engine or a speech engine.
 * New-export tests (red-before-green evidence is the named mutants, not a base run): mount counting, the stale and error
 * notices, the drop of a start a stop overtook, the load failure that stays silent, the end of a session on every path.
 *
 * REAL: readAloudState and the copy functions of voiceView. MOCKED: the lazy voice entry, the assistant lookup and the
 * stop-everything function.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { failureCopy, silentCopy, unusableCopy } from 'src/ts/process/utility/speech/voiceView'
import type { SpeechSessionSnapshot } from 'src/ts/process/utility/speech/player'
import type { FinalReplyEvent } from 'src/ts/process/utility/utilityConversation.svelte'

type State = typeof import('../readAloudState.svelte')
type Listener = (event: FinalReplyEvent) => void

const h = vi.hoisted(() => ({
    prepare: vi.fn(),
    stopManual: vi.fn(),
    readAloudTurn: vi.fn(),
    canOpenSpeechSettings: vi.fn(() => false),
}))

const SOURCE = { assistantId: 'a', profileId: 'p', connectionId: 'c' }

function fakeApi(): Record<string, unknown> {
    return {
        subscribeManualReading: () => () => {},
        subscribeVoiceEvents: () => () => {},
        readingShouldStop: () => false,
        stopManualReading: h.stopManual,
        sameReadingContext: () => true,
        readAloudTurn: h.readAloudTurn,
        stopAllSpeech: (stopAll: () => void) => stopAll(),
        refreshVoiceSnapshot: async () => {},
        getVoiceSnapshot: () => ({}),
        prepareAutoReading: h.prepare,
        canOpenSpeechSettings: h.canOpenSpeechSettings,
        failureCopy,
        silentCopy,
        unusableCopy,
    }
}

/** A fresh module graph with the voice entry mocked: `api` is its exports, or null to make its load reject. */
async function fresh(api: Record<string, unknown> | null = fakeApi()): Promise<State> {
    vi.resetModules()
    if (api === null) {
        vi.doMock('src/ts/process/utility/speech/voiceUiEntry', () => { throw new Error('the speech code is gone') })
    } else {
        vi.doMock('src/ts/process/utility/speech/voiceUiEntry', () => api)
    }
    vi.doMock('src/ts/process/utility/speech/voiceAssistantLookup', () => ({ liveAssistantLookup: () => ({}) }))
    vi.doMock('src/ts/process/tts', () => ({ stopTTS: vi.fn() }))
    return await import('../readAloudState.svelte')
}

function finalEvent(isCurrent: () => boolean = () => true): Extract<FinalReplyEvent, { kind: 'final' }> {
    return { kind: 'final', owner: { conversationId: 'c1', turnId: 't1', assistantId: 'a', mode: 'hybrid', epoch: 0 }, text: 'Hello there.', isCurrent }
}

/** `subscribe` for `attachAutoReading`: records the listener and counts the unsubscribes. */
function fakeSubscribe(): { subscribe: (listener: Listener) => () => void, listener: () => Listener, subscribed: ReturnType<typeof vi.fn>, unsubscribed: ReturnType<typeof vi.fn> } {
    let held: Listener | null = null
    const subscribed = vi.fn()
    const unsubscribed = vi.fn()
    return {
        subscribe: (listener) => {
            held = listener
            subscribed()
            return unsubscribed
        },
        listener: () => {
            if (held === null) throw new Error('no listener subscribed')
            return held
        },
        subscribed,
        unsubscribed,
    }
}

/** A ready result whose session records its stop; `change` delivers a snapshot to the page. */
function readyResult() {
    const stop = vi.fn()
    let onChange: ((snapshot: SpeechSessionSnapshot) => void) | undefined
    const start = vi.fn((options: { onChange?: (snapshot: SpeechSessionSnapshot) => void }) => {
        onChange = options.onChange
        return { stop }
    })
    return {
        result: { kind: 'ready', items: [], source: SOURCE, start },
        stop,
        start,
        change: (snapshot: SpeechSessionSnapshot) => onChange?.(snapshot),
    }
}

const snap = (state: SpeechSessionSnapshot['state'], extra: Partial<SpeechSessionSnapshot> = {}): SpeechSessionSnapshot => ({ state, index: 0, count: 1, ...extra })
const settle = () => new Promise((resolve) => setTimeout(resolve, 15))

let errors: ReturnType<typeof vi.spyOn>
let state: State

beforeEach(() => {
    h.prepare.mockReset()
    h.stopManual.mockReset()
    h.readAloudTurn.mockReset()
    h.canOpenSpeechSettings.mockReset()
    h.canOpenSpeechSettings.mockReturnValue(false)
    errors = vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    state?.resetReadAloudForTests()
    vi.doUnmock('src/ts/process/utility/speech/voiceUiEntry')
    vi.doUnmock('src/ts/process/utility/speech/voiceAssistantLookup')
    vi.doUnmock('src/ts/process/tts')
    errors.mockRestore()
})

async function attached(api: Record<string, unknown> | null = fakeApi()) {
    state = await fresh(api)
    const subscription = fakeSubscribe()
    const detach = state.attachAutoReading(subscription.subscribe)
    return { subscription, detach, fire: (event: FinalReplyEvent) => subscription.listener()(event) }
}

describe('T24: failures of the start', () => {
    test('T24a: a speech code that fails to load logs once, shows no notice and rejects nothing', async () => {
        const { fire } = await attached(null)
        fire(finalEvent())
        await settle()
        expect(state.readAloudUi.notice).toBeNull()
        expect(state.readAloudUi.phase).toBe('idle')
        expect(errors).toHaveBeenCalledTimes(1)
        expect(String(errors.mock.calls[0][0])).toContain('Automatic reading could not start')
    })

    test('T24b: an error after the opt-in was known, still current, shows one generic failure with Try again', async () => {
        h.prepare.mockResolvedValue({ kind: 'error' })
        const { fire } = await attached()
        fire(finalEvent())
        await settle()
        expect(state.readAloudUi.notice).toEqual({ turn: 'c1:t1', key: 'failGeneric', action: 'retry' })
        expect(state.readAloudUi.phase).toBe('idle')
    })

    test('T24c: the same error for a reply that is no longer current, or after a cancel, shows nothing', async () => {
        let current = true
        h.prepare.mockImplementation(async () => {
            current = false
            return { kind: 'error' }
        })
        const first = await attached()
        first.fire(finalEvent(() => current))
        await settle()
        expect(state.readAloudUi.notice).toBeNull()

        let release: (value: { kind: string }) => void = () => {}
        h.prepare.mockImplementation(() => new Promise((resolve) => { release = resolve }))
        first.fire(finalEvent())
        await settle()
        first.fire({ kind: 'cancel', reason: 'cleared' })
        release({ kind: 'error' })
        await settle()
        expect(state.readAloudUi.notice).toBeNull()
    })

    test('a notifying silent, an unusable and an unavailable result each show one notice for the reply', async () => {
        const cases: Array<[Record<string, unknown>, string, string | null]> = [
            [{ kind: 'silent', reason: 'profile-missing', repair: 'repair', notify: true }, silentCopy('profile-missing', 'repair').key, 'repair'],
            [{ kind: 'unusable', reason: 'unknown-adapter' }, unusableCopy('unknown-adapter').key, 'repair'],
            [{ kind: 'unavailable' }, 'failNoDeviceSpeech', 'settings'],
        ]
        const { fire } = await attached()
        for (const [result, key, action] of cases) {
            h.prepare.mockResolvedValue(result)
            fire(finalEvent())
            await settle()
            expect(state.readAloudUi.notice).toEqual({ turn: 'c1:t1', key, action })
        }
    })

    test('off, a quiet silent, empty and dropped show nothing and start nothing', async () => {
        const { fire } = await attached()
        for (const result of [{ kind: 'off' }, { kind: 'silent', reason: 'voice-off', repair: 'none', notify: false }, { kind: 'empty' }, { kind: 'dropped' }]) {
            h.prepare.mockResolvedValue(result)
            fire(finalEvent())
            await settle()
            expect(state.readAloudUi.notice).toBeNull()
            expect(state.readAloudUi.phase).toBe('idle')
        }
    })
})

describe('T25: mounts are counted', () => {
    test('attach twice, detach once: the registration stays and a final still starts; the second detach removes it; a repeated detach is a no-op', async () => {
        h.prepare.mockResolvedValue({ kind: 'off' })
        state = await fresh()
        const subscription = fakeSubscribe()
        const first = state.attachAutoReading(subscription.subscribe)
        const second = state.attachAutoReading(subscription.subscribe)
        expect(subscription.subscribed).toHaveBeenCalledTimes(1)
        first()
        first()
        expect(subscription.unsubscribed).not.toHaveBeenCalled()
        subscription.listener()(finalEvent())
        await settle()
        expect(h.prepare).toHaveBeenCalledTimes(1)
        second()
        expect(subscription.unsubscribed).toHaveBeenCalledTimes(1)
    })
})

describe('the live session', () => {
    async function playing() {
        const ready = readyResult()
        h.prepare.mockResolvedValue(ready.result)
        const mounted = await attached()
        mounted.fire(finalEvent())
        await settle()
        return { ...mounted, ready }
    }

    test('a ready result shows the reply preparing, then playing on the running snapshot, and idle on done', async () => {
        const { ready } = await playing()
        expect(state.readAloudUi).toMatchObject({ turn: 'c1:t1', phase: 'preparing', status: 'preparing' })
        ready.change(snap('running'))
        expect(state.readAloudUi).toMatchObject({ phase: 'playing', status: 'reading' })
        ready.change(snap('done'))
        expect(state.readAloudUi).toMatchObject({ turn: null, phase: 'idle', status: '' })
    })

    test('a failed snapshot posts one notice for the reply, goes idle and stops the session; the later stopped snapshot is ignored', async () => {
        const { ready } = await playing()
        ready.change(snap('running'))
        ready.change(snap('failed', { failure: { kind: 'rejected' } }))
        expect(state.readAloudUi.notice).toMatchObject({ turn: 'c1:t1', key: failureCopy({ kind: 'rejected' }) })
        expect(state.readAloudUi.phase).toBe('idle')
        expect(ready.stop).toHaveBeenCalledTimes(1)
        ready.change(snap('stopped'))
        expect(state.readAloudUi.status).toBe('')
    })

    test('T4b: a failed snapshot of kind engine-unavailable shows the no-device-speech notice with the Voice settings action', async () => {
        const { ready } = await playing()
        ready.change(snap('running'))
        ready.change(snap('failed', { failure: { kind: 'engine-unavailable' } }))
        expect(state.readAloudUi.notice).toEqual({ turn: 'c1:t1', key: 'failNoDeviceSpeech', action: 'settings' })
    })

    test('T5: a failed snapshot of kind language-unavailable shows the language-data notice; its action opens the speech settings only with a host channel', async () => {
        h.canOpenSpeechSettings.mockReturnValue(true)
        const withChannel = await playing()
        withChannel.ready.change(snap('running'))
        withChannel.ready.change(snap('failed', { failure: { kind: 'language-unavailable' } }))
        expect(state.readAloudUi.notice).toEqual({ turn: 'c1:t1', key: 'failLanguageData', action: 'tts-settings' })
    })

    test('T5b: without a host channel the language-data notice has no action', async () => {
        h.canOpenSpeechSettings.mockReturnValue(false)
        const { ready } = await playing()
        ready.change(snap('running'))
        ready.change(snap('failed', { failure: { kind: 'language-unavailable' } }))
        expect(state.readAloudUi.notice).toEqual({ turn: 'c1:t1', key: 'failLanguageData', action: null })
    })

    test('T23: a reading that is not a device voice goes on while the page is hidden: the owner gates nothing on visibility', async () => {
        const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
        try {
            const { ready } = await playing()
            ready.change(snap('running'))
            expect(state.readAloudUi).toMatchObject({ turn: 'c1:t1', phase: 'playing', status: 'reading', notice: null })
            expect(ready.stop).not.toHaveBeenCalled()
            ready.change(snap('done'))
            expect(state.readAloudUi).toMatchObject({ turn: null, phase: 'idle', status: '', notice: null })
        } finally {
            hidden.mockRestore()
        }
    })

    test('T20: a failed snapshot of kind hidden, while running or at the first item, ends stopped with no notice and stops the session once', async () => {
        const running = await playing()
        running.ready.change(snap('running'))
        running.ready.change(snap('failed', { failure: { kind: 'hidden' } }))
        expect(state.readAloudUi).toMatchObject({ turn: null, phase: 'idle', status: 'stopped', notice: null })
        expect(running.ready.stop).toHaveBeenCalledTimes(1)
        running.ready.change(snap('stopped'))
        expect(state.readAloudUi.status).toBe('stopped')

        state.resetReadAloudForTests()
        const first = readyResult()
        h.prepare.mockResolvedValue(first.result)
        const { fire } = await attached()
        fire(finalEvent())
        await settle()
        first.change(snap('failed', { index: 0, failure: { kind: 'hidden' } }))
        expect(state.readAloudUi).toMatchObject({ turn: null, phase: 'idle', status: 'stopped', notice: null })
        expect(first.stop).toHaveBeenCalledTimes(1)
    })

    test('a cancel event stops the playing session and the stopped snapshot leaves the status stopped', async () => {
        const { ready, fire } = await playing()
        fire({ kind: 'cancel', reason: 'new-send' })
        expect(ready.stop).toHaveBeenCalledTimes(1)
        ready.change(snap('stopped'))
        expect(state.readAloudUi).toMatchObject({ turn: null, phase: 'idle', status: 'stopped' })
    })

    test('detach ends the reading on its own, without the screen\'s teardown', async () => {
        const { ready, detach } = await playing()
        detach()
        expect(ready.stop).toHaveBeenCalledTimes(1)
    })

    test('a start that a stop overtook while preparing starts no session', async () => {
        let release: (value: unknown) => void = () => {}
        h.prepare.mockImplementation(() => new Promise((resolve) => { release = resolve }))
        const { fire } = await attached()
        fire(finalEvent())
        await settle()
        fire({ kind: 'cancel', reason: 'opened' })
        const ready = readyResult()
        release(ready.result)
        await settle()
        expect(ready.start).not.toHaveBeenCalled()
        expect(state.readAloudUi.phase).toBe('idle')
    })

    test('a session that reports before start returns is owned already; one that failed meanwhile is stopped once start returns', async () => {
        const stop = vi.fn()
        const start = vi.fn((options: { onChange?: (snapshot: SpeechSessionSnapshot) => void }) => {
            options.onChange?.(snap('running'))
            return { stop }
        })
        h.prepare.mockResolvedValue({ kind: 'ready', items: [], source: SOURCE, start })
        const { fire } = await attached()
        fire(finalEvent())
        await settle()
        expect(state.readAloudUi).toMatchObject({ phase: 'playing', status: 'reading' })

        const endsEarly = vi.fn((options: { onChange?: (snapshot: SpeechSessionSnapshot) => void }) => {
            options.onChange?.(snap('done'))
            return { stop }
        })
        h.prepare.mockResolvedValue({ kind: 'ready', items: [], source: SOURCE, start: endsEarly })
        fire(finalEvent())
        await settle()
        expect(state.readAloudUi).toMatchObject({ turn: null, phase: 'idle' })

        const failsEarly = vi.fn((options: { onChange?: (snapshot: SpeechSessionSnapshot) => void }) => {
            options.onChange?.(snap('failed', { failure: { kind: 'rejected' } }))
            return { stop }
        })
        stop.mockClear()
        h.prepare.mockResolvedValue({ kind: 'ready', items: [], source: SOURCE, start: failsEarly })
        fire(finalEvent())
        await settle()
        expect(stop).toHaveBeenCalledTimes(1)
        expect(state.readAloudUi).toMatchObject({ turn: null, phase: 'idle' })
        expect(state.readAloudUi.notice).not.toBeNull()
    })

    test('a start that throws after the reading was installed leaves the bar idle, not preparing, shows one notice and logs', async () => {
        const start = vi.fn(() => { throw new Error('the player refused') })
        h.prepare.mockResolvedValue({ kind: 'ready', items: [], source: SOURCE, start })
        const { fire } = await attached()
        fire(finalEvent())
        await settle()
        expect(state.readAloudUi.phase).toBe('idle')
        expect(state.readAloudUi.turn).toBeNull()
        expect(state.readAloudUi.notice).toMatchObject({ turn: 'c1:t1', key: 'failGeneric', action: 'retry' })
        expect(errors).toHaveBeenCalledTimes(1)
    })

    test('a ready result clears a notice left by an earlier reply', async () => {
        const ready = readyResult()
        h.prepare.mockResolvedValue(ready.result)
        state = await fresh()
        const subscription = fakeSubscribe()
        state.attachAutoReading(subscription.subscribe)
        await state.startReadAloud({
            turn: 'c1:old', assistantId: 'a', content: 'old', context: { conversationId: 'c1', assistantId: 'a', mode: 'hybrid' },
            currentContext: () => { throw new Error('boom') },
        })
        expect(state.readAloudUi.notice?.key).toBe('failGeneric')
        subscription.listener()(finalEvent())
        await settle()
        expect(state.readAloudUi.notice).toBeNull()
        expect(state.readAloudUi.turn).toBe('c1:t1')
    })
})

/**
 * A manual reading and an automatic session are two independent clips here, each with its own stop counter, so a superseded one
 * is observable (the device engine is single flight and would hide which side ended the other).
 */
describe('manual and automatic readings supersede each other', () => {
    const CONTEXT = { conversationId: 'c1', assistantId: 'a', mode: 'hybrid' } as const

    /** A manual reading that never ends by itself; stopping it only counts. */
    function liveManual() {
        const reading = { id: 1, context: CONTEXT, phase: 'playing', end: null, ended: new Promise<never>(() => { }) }
        h.readAloudTurn.mockResolvedValue({ kind: 'reading', reading, source: SOURCE, cut: false, skipped: 0 })
        return reading
    }

    function startManual() {
        return state.startReadAloud({ turn: 'c1:manual', assistantId: 'a', content: 'manual text', context: CONTEXT, currentContext: () => CONTEXT })
    }

    test('an automatic reading that becomes ready stops the live manual reading and owns the UI', async () => {
        const manual = liveManual()
        const ready = readyResult()
        h.prepare.mockResolvedValue(ready.result)
        const { fire } = await attached()
        await startManual()
        expect(state.readAloudUi).toMatchObject({ turn: 'c1:manual', phase: 'playing' })
        expect(h.stopManual).not.toHaveBeenCalled()

        fire(finalEvent())
        await settle()

        expect(h.stopManual).toHaveBeenCalledTimes(1)
        expect(h.stopManual).toHaveBeenCalledWith(manual)
        expect(ready.start).toHaveBeenCalledTimes(1)
        expect(state.readAloudUi).toMatchObject({ turn: 'c1:t1', phase: 'preparing' })
        expect(ready.stop).not.toHaveBeenCalled()
    })

    test('a manual start while an automatic session is live stops that session', async () => {
        const ready = readyResult()
        h.prepare.mockResolvedValue(ready.result)
        const { fire } = await attached()
        fire(finalEvent())
        await settle()
        ready.change(snap('running'))
        expect(state.readAloudUi).toMatchObject({ turn: 'c1:t1', phase: 'playing' })
        const manual = liveManual()

        await startManual()

        expect(ready.stop).toHaveBeenCalledTimes(1)
        expect(h.stopManual).not.toHaveBeenCalled()
        expect(state.readAloudUi).toMatchObject({ turn: 'c1:manual', phase: 'playing' })
        // The manual reading is the live one now: its own Stop reaches it, not the replaced session.
        state.stopOwnReading()
        expect(h.stopManual).toHaveBeenCalledWith(manual)
    })
})
