// @vitest-environment jsdom

/**
 * The page's automatic reading owner (#2372 stage D3), driven with synthetic final-reply events and a fake voice API, so each
 * rule of `attachAutoReading` and its start is exercised without the conversation engine or a speech engine.
 * New-export tests (red-before-green evidence is the named mutants, not a base run): mount counting, the stale and error
 * notices, the drop of a start a stop overtook, the load failure that stays silent, the end of a session on every path.
 *
 * REAL: readAloudState, the copy functions of voiceView and, for early reading, the early reader and segmenter. MOCKED: the lazy voice entry, the assistant lookup and the
 * stop-everything function. The surface, move, cover and tray rows also run the real tray leaf and the real level functions.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { failureCopy, silentCopy, unusableCopy } from 'src/ts/process/utility/speech/voiceView'
import { effectiveLevel, type ReadingSurface } from 'src/ts/process/utility/speech/voiceResolve'
import { levelRank } from 'src/ts/process/utility/speech/voiceDoc'
import type { VoiceLevel } from 'src/ts/process/utility/speech/voiceTypes'
import { EARLY_PASS_MS, startEarlyReader } from 'src/ts/process/utility/speech/earlyRead'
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
    return { kind: 'final', owner: { conversationId: 'c1', turnId: 't1', assistantId: 'a', mode: 'hybrid', epoch: 0 }, text: 'Hello there.', isCurrent, quiet: false }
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

    test.each([
        ['redirect-refused', 'failRedirect'],
        ['server-blocked-private', 'failServerPrivate'],
        ['server-unreachable', 'failServerUnreachable'],
        ['browser-unreachable', 'failBrowserRoute'],
    ] as const)('T16: a failed snapshot of kind %s shows %s with the Voice settings action', async (kind, key) => {
        const ready = readyResult()
        h.prepare.mockResolvedValue(ready.result)
        const { fire } = await attached()
        fire(finalEvent())
        await settle()
        ready.change(snap('failed', { failure: { kind } }))
        expect(state.readAloudUi.notice).toEqual({ turn: 'c1:t1', key, action: 'settings' })
    })

    test('T16: a voice that is not on this device shows its notice with the picker action and the missing voice', async () => {
        const ready = readyResult()
        h.prepare.mockResolvedValue(ready.result)
        const { fire } = await attached()
        fire(finalEvent())
        await settle()
        ready.change(snap('failed', { failure: { kind: 'voice-not-here', voice: 'Alex' } }))
        expect(state.readAloudUi.notice).toEqual({ turn: 'c1:t1', key: 'failVoiceNotHere', action: 'choose-voice', voice: 'Alex' })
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

/**
 * Early reading of a reply that is still being written (#2923), with the real early reader and segmenter, a fake session whose
 * `begun` the test sets and a reply that is still open. NEW behaviour: the evidence is the named mutants, not a base run.
 */
type Column = 'preparing' | 'polling' | 'open' | 'heard'

const OWNER = { conversationId: 'c1', turnId: 't1', assistantId: 'a', mode: 'hybrid', epoch: 0 } as const
const nextPass = () => new Promise((resolve) => setTimeout(resolve, EARLY_PASS_MS + 90))

/** A session like the player's: its stop reports `stopped` at once, and only what has begun survives a withdraw. */
function fakeSession() {
    let begun = 0
    let count = 0
    let onChange: ((snapshot: SpeechSessionSnapshot) => void) | undefined
    let stopped = false
    const session = {
        stop: vi.fn(() => {
            if (stopped) return
            stopped = true
            onChange?.(snap('stopped'))
        }),
        append: vi.fn((items: unknown[]) => { count += items.length }),
        close: vi.fn(),
        withdraw: vi.fn(() => { count = begun; return begun }),
        begun: () => begun,
    }
    return {
        session,
        begin: (items = 1) => { begun = items },
        emit: (state: SpeechSessionSnapshot['state'], extra: Partial<SpeechSessionSnapshot> = {}) => onChange?.(snap(state, extra)),
        open: (items: unknown[], options: { onChange?: (snapshot: SpeechSessionSnapshot) => void }) => {
            count = items.length
            onChange = options.onChange
            return session
        },
    }
}

async function earlyRig() {
    const fake = fakeSession()
    let voiceListener: ((event: unknown) => void) | null = null
    const concerns = vi.fn(() => true)
    const open = vi.fn(fake.open)
    const requestsOf = vi.fn((sentence: string) => [{ text: sentence }])
    const ready = { kind: 'ready', source: SOURCE, requestsOf, open }
    const prepare = vi.fn(async (): Promise<unknown> => ready)
    const api = {
        ...fakeApi(),
        subscribeVoiceEvents: (listener: (event: unknown) => void) => { voiceListener = listener; return () => {} },
        readingShouldStop: concerns,
        prepareEarlyReading: prepare,
        startEarlyReader,
    }
    const mounted = await attached(api)
    const reply = { text: '' as string, current: true, failNext: false }
    const read = vi.fn((): string | null => {
        if (reply.failNext) throw new Error('the reply cannot be read')
        return reply.text
    })
    const streaming = (): Extract<FinalReplyEvent, { kind: 'streaming' }> => ({ kind: 'streaming', owner: OWNER, isCurrent: () => reply.current, read, quiet: false })
    const final = (text = reply.text): Extract<FinalReplyEvent, { kind: 'final' }> => ({ kind: 'final', owner: OWNER, text, isCurrent: () => true, quiet: false })
    h.prepare.mockResolvedValue({ kind: 'off' })
    return {
        ...mounted, fake, open, prepare, ready, requestsOf, concerns, reply, read, streaming, final,
        voice: (event: unknown = { type: 'profile-changed', profileId: 'p', affectedAssistants: [] }) => voiceListener?.(event),
        api,
    }
}

/** Brings the announced reply to `column`; `release` ends a held preparation. */
async function reach(column: Column) {
    const rig = await earlyRig()
    let release: () => void = () => {}
    if (column === 'preparing') {
        rig.prepare.mockImplementation(() => new Promise((resolve) => { release = () => resolve(rig.ready) }))
    }
    if (column === 'open' || column === 'heard') rig.reply.text = 'Alpha one. Beta'
    rig.fire(rig.streaming())
    await nextPass()
    if (column === 'open' || column === 'heard') expect(rig.open).toHaveBeenCalledTimes(1)
    else expect(rig.open).not.toHaveBeenCalled()
    if (column === 'heard') rig.fake.begin()
    return { ...rig, release: () => release() }
}

type Rig = Awaited<ReturnType<typeof reach>>

function startManualReadingOfPage(rig: Rig): Promise<void> {
    void rig
    h.readAloudTurn.mockResolvedValue({
        kind: 'reading', reading: { id: 1, phase: 'playing', ended: new Promise<never>(() => { }) }, source: SOURCE, cut: false, skipped: false,
    })
    const context = { conversationId: 'c1', assistantId: 'a', mode: 'hybrid' } as const
    return state.startReadAloud({ turn: 'c1:manual', assistantId: 'a', content: 'manual text', context, currentContext: () => context })
}

const CAUSES: Record<string, (rig: Rig, column: Column) => void | Promise<void>> = {
    stop: () => state.stopOwnReading(),
    leave: () => state.leaveReading(),
    replaced: (rig) => startManualReadingOfPage(rig),
    outside: (rig) => rig.fake.emit('stopped'),
    voice: (rig) => rig.voice(),
    hidden: (rig) => rig.fake.emit('failed', { failure: { kind: 'hidden' } }),
    failure: async (rig, column) => {
        if (column === 'open' || column === 'heard') {
            rig.fake.emit('failed', { failure: { kind: 'rejected' } })
        } else if (column === 'polling') {
            rig.reply.failNext = true
            await nextPass()
            rig.reply.failNext = false
        } else {
            rig.prepare.mockRejectedValue(new Error('cannot prepare'))
        }
    },
}

/** `once`: the finished reply is read by the after-reply path; `silent`: nothing more; `failed`: silent with the held notice. */
type Result = 'once' | 'silent' | 'failed'

const TABLE: Array<[string, Column, Result]> = [
    ['stop', 'preparing', 'once'], ['stop', 'polling', 'once'], ['stop', 'open', 'silent'], ['stop', 'heard', 'silent'],
    ['leave', 'preparing', 'once'], ['leave', 'polling', 'once'], ['leave', 'open', 'once'], ['leave', 'heard', 'silent'],
    ['replaced', 'preparing', 'once'], ['replaced', 'polling', 'once'], ['replaced', 'open', 'silent'], ['replaced', 'heard', 'silent'],
    ['outside', 'open', 'silent'], ['outside', 'heard', 'silent'],
    ['voice', 'preparing', 'once'], ['voice', 'polling', 'once'], ['voice', 'open', 'once'], ['voice', 'heard', 'silent'],
    ['hidden', 'open', 'once'], ['hidden', 'heard', 'silent'],
    ['failure', 'polling', 'once'], ['failure', 'open', 'once'], ['failure', 'heard', 'failed'],
]

describe('T18: how early reading ends, and what the finished reply gets', () => {
    test.each(TABLE)('%s while %s: the finished reply is %s', async (cause, column, result) => {
        const rig = await reach(column)
        await CAUSES[cause](rig, column)
        await settle()
        const appended = rig.fake.session.append.mock.calls.length
        const opened = rig.open.mock.calls.length
        rig.reply.text = 'Alpha one. Beta two. Gamma'
        await nextPass()
        expect(rig.open).toHaveBeenCalledTimes(opened)
        expect(rig.fake.session.append).toHaveBeenCalledTimes(appended)
        if (opened > 0 && cause !== 'outside') expect(rig.fake.session.stop).toHaveBeenCalled()
        expect(h.prepare).not.toHaveBeenCalled()

        rig.fire(rig.final())
        await settle()
        expect(h.prepare).toHaveBeenCalledTimes(result === 'once' ? 1 : 0)
        if (result === 'failed') {
            expect(state.readAloudUi.notice).toEqual({ turn: 'c1:t1', key: failureCopy({ kind: 'rejected' }), action: 'retry' })
        } else {
            expect(state.readAloudUi.notice).toBeNull()
        }
    })

    test('a preparation that fails or is not ready leaves the finished reply to be read, once and without a notice', async () => {
        for (const outcome of ['rejects', 'off'] as const) {
            const rig = await earlyRig()
            if (outcome === 'rejects') rig.prepare.mockRejectedValue(new Error('cannot prepare'))
            else rig.prepare.mockResolvedValue({ kind: 'off' })
            rig.fire(rig.streaming())
            await nextPass()
            h.prepare.mockClear()
            rig.fire(rig.final())
            await settle()
            expect(h.prepare).toHaveBeenCalledTimes(1)
            expect(state.readAloudUi.notice).toBeNull()
            state.resetReadAloudForTests()
        }
    })

    test('a late preparation after the screen was left opens no session, also with the reply still open', async () => {
        const rig = await reach('preparing')
        state.leaveReading()
        rig.reply.text = 'Alpha one. Beta'
        rig.release()
        await nextPass()
        expect(rig.open).not.toHaveBeenCalled()
        expect(rig.read).not.toHaveBeenCalled()
    })

    test.each(['preparing', 'polling'] as const)('a status-changed event while %s changes nothing', async (column) => {
        const rig = await reach(column)
        rig.voice({ type: 'status-changed', status: 'persisted' })
        rig.reply.text = 'Alpha one. Beta'
        rig.release()
        await nextPass()
        expect(rig.open).toHaveBeenCalledTimes(1)
    })

    test('a voice change that concerns another voice leaves an open reading alone', async () => {
        const rig = await reach('open')
        rig.concerns.mockReturnValue(false)
        rig.voice()
        await settle()
        expect(rig.fake.session.stop).not.toHaveBeenCalled()
    })

    test.each(['open', 'heard'] as const)('the final event of a %s reading hands it over: the session plays on and nothing is read twice', async (column) => {
        const rig = await reach(column)
        rig.fire(rig.final('Alpha one. Beta two.'))
        await settle()
        expect(rig.fake.session.append).toHaveBeenCalledWith([{ text: 'Beta two.' }])
        expect(rig.fake.session.close).toHaveBeenCalledTimes(1)
        expect(rig.fake.session.stop).not.toHaveBeenCalled()
        expect(h.prepare).not.toHaveBeenCalled()
        expect(state.readAloudUi.turn).toBe('c1:t1')
    })

    test('a revision of the heard text stops the reading, holds its notice until the final event and reads nothing after it', async () => {
        const rig = await reach('heard')
        rig.reply.text = 'Altered one. Beta'
        await nextPass()
        expect(rig.fake.session.stop).toHaveBeenCalled()
        expect(state.readAloudUi.phase).toBe('idle')
        expect(state.readAloudUi.notice).toBeNull()
        rig.fire(rig.final())
        await settle()
        expect(state.readAloudUi.notice).toEqual({ turn: 'c1:t1', key: 'replyChanged', action: 'retry' })
        expect(h.prepare).not.toHaveBeenCalled()
    })

    test('a change of unheard text is not an ending', async () => {
        const rig = await reach('open')
        rig.reply.text = 'Altered one. Beta'
        await nextPass()
        expect(rig.fake.session.stop).not.toHaveBeenCalled()
        expect(rig.fake.session.append).toHaveBeenLastCalledWith([{ text: 'Altered one.' }])
    })

    test.each([
        ['a revision', 'Altered one. Beta two.', 'replyChanged'],
        ['a throw', 'Alpha one. Beta two.', 'failGeneric'],
    ])('%s found by finish after the hand-over shows its notice at once', async (what, text, key) => {
        const rig = await reach('heard')
        if (what === 'a throw') rig.requestsOf.mockImplementation(() => { throw new Error('cannot cut') })
        rig.fire(rig.final(text))
        await settle()
        expect(state.readAloudUi.notice).toEqual({ turn: 'c1:t1', key, action: 'retry' })
        expect(state.readAloudUi.phase).toBe('idle')
        expect(rig.fake.session.stop).toHaveBeenCalled()
        expect(h.prepare).not.toHaveBeenCalled()
    })

    test('a session that cannot be opened is cleaned up without a notice and the finished reply is read', async () => {
        const rig = await earlyRig()
        rig.open.mockImplementation(() => { throw new Error('the player refused') })
        rig.reply.text = 'Alpha one. Beta'
        rig.fire(rig.streaming())
        await nextPass()
        expect(state.readAloudUi).toMatchObject({ turn: null, phase: 'idle', notice: null })
        rig.fire(rig.final())
        await settle()
        expect(h.prepare).toHaveBeenCalledTimes(1)
    })

    test.each(['preparing', 'polling', 'open', 'heard'] as const)('ended while %s drops the work, clears nothing for later and shows no notice', async (column) => {
        const rig = await reach(column)
        rig.fire({ kind: 'ended', owner: OWNER })
        rig.release()
        rig.reply.text = 'Alpha one. Beta two. Gamma'
        const opened = rig.open.mock.calls.length
        await nextPass()
        expect(rig.open).toHaveBeenCalledTimes(opened)
        if (opened > 0) expect(rig.fake.session.stop).toHaveBeenCalled()
        expect(state.readAloudUi.notice).toBeNull()
    })

    test('ended after a held revision never shows the notice; ended of another turn changes nothing', async () => {
        const rig = await reach('heard')
        rig.fire({ kind: 'ended', owner: { ...OWNER, turnId: 'other' } })
        expect(rig.fake.session.stop).not.toHaveBeenCalled()
        rig.reply.text = 'Altered one. Beta'
        await nextPass()
        rig.fire({ kind: 'ended', owner: OWNER })
        await settle()
        expect(state.readAloudUi.notice).toBeNull()
        rig.fire(rig.final())
        await settle()
        expect(state.readAloudUi.notice).toBeNull()
        expect(h.prepare).toHaveBeenCalledTimes(1)
    })

    test('a final event of another turn does not take over the open early session', async () => {
        const rig = await reach('open')
        const appended = rig.fake.session.append.mock.calls.length
        rig.fire({ ...rig.final('Alpha one. Beta two.'), owner: { ...OWNER, turnId: 'other' } })
        await settle()
        expect(rig.fake.session.append).toHaveBeenCalledTimes(appended)
        expect(rig.fake.session.close).not.toHaveBeenCalled()
        expect(rig.fake.session.stop).toHaveBeenCalled()
        expect(h.prepare).toHaveBeenCalledTimes(1)
    })

    test.each(['preparing', 'polling', 'open', 'heard'] as const)('a cancel while %s ends the work and leaves no notice', async (column) => {
        const rig = await reach(column)
        rig.fire({ kind: 'cancel', reason: 'cleared' })
        rig.release()
        rig.reply.text = 'Alpha one. Beta two. Gamma'
        const opened = rig.open.mock.calls.length
        await nextPass()
        expect(rig.open).toHaveBeenCalledTimes(opened)
        if (opened > 0) expect(rig.fake.session.stop).toHaveBeenCalled()
        expect(state.readAloudUi.notice).toBeNull()
    })
})

describe('T28: the order of the teardowns, two mounts and left-over state', () => {
    test.each([
        ['leaveReading then detach', 'heard', 0], ['leaveReading then detach', 'open', 1],
        ['detach then leaveReading', 'heard', 0], ['detach then leaveReading', 'open', 1],
    ] as const)('%s, %s: the finished reply is read %i times', async (order, column, reads) => {
        const rig = await reach(column)
        if (order === 'leaveReading then detach') {
            state.leaveReading()
            rig.detach()
        } else {
            rig.detach()
            state.leaveReading()
        }
        state.attachAutoReading(rig.subscription.subscribe)
        rig.fire(rig.final('Alpha one. Beta two.'))
        await settle()
        expect(h.prepare).toHaveBeenCalledTimes(reads)
    })

    test.each([['heard', 0], ['open', 1]] as const)('two mounts, one leaves (%s): the finished reply is read %i times', async (column, reads) => {
        const rig = await reach(column)
        const second = state.attachAutoReading(rig.subscription.subscribe)
        second()
        rig.fire(rig.final('Alpha one. Beta two.'))
        await settle()
        expect(h.prepare).toHaveBeenCalledTimes(reads)
    })

    test('a terminal event missed while the screen was away leaves another reply to be read', async () => {
        const rig = await reach('heard')
        rig.detach()
        state.attachAutoReading(rig.subscription.subscribe)
        rig.fire({ kind: 'final', owner: { ...OWNER, turnId: 't2' }, text: 'Later.', isCurrent: () => true, quiet: false })
        await settle()
        expect(h.prepare).toHaveBeenCalledTimes(1)
    })

    test('a manual reading playing when the screen is left is stopped', async () => {
        const rig = await earlyRig()
        await startManualReadingOfPage(rig as unknown as Rig)
        state.leaveReading()
        expect(h.stopManual).toHaveBeenCalledTimes(1)
    })
})

/**
 * One speaker for two surfaces: what a move, a close, a cover and the tray do to a reading, and the one record a finished reply
 * has. NEW behaviour: the evidence is the named mutants, not a base run.
 */
type Phase = 'preparing' | 'loading' | 'playing'

/** A finished-reply reading whose session the test steps; `begun` answers what has been handed to playback. */
function finishedRig() {
    const made: Array<{ stop: ReturnType<typeof vi.fn>, begin: () => void, change: (snapshot: SpeechSessionSnapshot) => void }> = []
    const start = vi.fn((options: { onChange?: (snapshot: SpeechSessionSnapshot) => void }) => {
        let begun = 0
        let stopped = false
        const stop = vi.fn(() => {
            if (stopped) return
            stopped = true
            options.onChange?.(snap('stopped'))
        })
        made.push({ stop, begin: () => { begun = 1 }, change: (snapshot) => options.onChange?.(snapshot) })
        return { stop, begun: () => begun }
    })
    return { result: { kind: 'ready', items: [], source: SOURCE, start }, start, made }
}

/** The tray leaf R reads; the same module instance as the one the fresh state imported. */
async function tray() {
    return await import('src/ts/desktopShell/trayState.svelte')
}

const quiet = vi.fn()

async function hybridAttached() {
    const finished = finishedRig()
    h.prepare.mockResolvedValue(finished.result)
    const mounted = await attached()
    return { ...mounted, ...finished }
}

const attachQuick = (subscription: ReturnType<typeof fakeSubscribe>) => state.attachAutoReading(subscription.subscribe, { surface: 'quick-chat', quiet })

/** The page's manual reading, which never ends by itself. */
function manualReading() {
    h.readAloudTurn.mockResolvedValue({
        kind: 'reading', reading: { id: 1, phase: 'playing', ended: new Promise<never>(() => { }) }, source: SOURCE, cut: false, skipped: false,
    })
    const context = { conversationId: 'c1', assistantId: 'a', mode: 'hybrid' } as const
    return state.startReadAloud({ turn: 'c1:manual', assistantId: 'a', content: 'manual text', context, currentContext: () => context })
}

/** A finished reply at `phase`, fired at the attached state. */
async function readingAt(phase: Phase) {
    const rig = await hybridAttached()
    let release: () => void = () => {}
    if (phase === 'preparing') {
        h.prepare.mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve(rig.result) }))
    }
    rig.fire(finalEvent())
    await settle()
    if (phase === 'playing') {
        rig.made[0].begin()
        rig.made[0].change(snap('running'))
    }
    return { ...rig, release: () => release() }
}

describe('two surfaces and one speaker', () => {
    afterEach(async () => {
        quiet.mockReset()
        ;(await tray()).setInTray(false)
        document.body.innerHTML = ''
    })

    test.each(['preparing', 'loading', 'playing'] as const)('Quick Chat over the full screen while %s: the reading goes on, also when the screen under it leaves', async (phase) => {
        const rig = await readingAt(phase)
        attachQuick(rig.subscription)
        rig.detach()
        state.leaveReading()
        rig.release()
        await settle()

        expect(rig.start).toHaveBeenCalledTimes(1)
        expect(rig.made[0].stop).not.toHaveBeenCalled()
        expect(h.prepare).toHaveBeenCalledTimes(1)
    })

    test('with both attached, a finished reply is prepared for Quick Chat, and a manual reading goes on', async () => {
        const rig = await hybridAttached()
        attachQuick(rig.subscription)
        await manualReading()
        state.leaveReading()
        expect(h.stopManual).not.toHaveBeenCalled()

        h.prepare.mockResolvedValue({ kind: 'off' })
        rig.fire(finalEvent())
        await settle()
        expect(h.prepare.mock.calls.at(-1)?.[0]).toMatchObject({ surface: 'quick-chat' })
    })

    test.each(['open', 'heard'] as const)('Quick Chat over an early %s reading: the session goes on and is not prepared again', async (column) => {
        const rig = await reach(column)
        attachQuick(rig.subscription)
        rig.detach()
        await nextPass()
        expect(rig.fake.session.stop).not.toHaveBeenCalled()
        expect(rig.prepare).toHaveBeenCalledTimes(1)
        expect(rig.open).toHaveBeenCalledTimes(1)
    })

    test.each(['preparing', 'loading', 'playing'] as const)('Quick Chat closes while %s, with and without the screen below: the reading is stopped once and the reply marked quiet', async (phase) => {
        for (const below of [true, false]) {
            const rig = await readingAt(phase)
            const close = attachQuick(rig.subscription)
            if (!below) rig.detach()
            quiet.mockClear()
            close()
            close()
            rig.release()
            await settle()

            expect(quiet).toHaveBeenCalledTimes(1)
            expect(state.readAloudUi.phase).toBe('idle')
            if (phase === 'preparing') expect(rig.start).not.toHaveBeenCalled()
            else expect(rig.made[0].stop).toHaveBeenCalledTimes(1)
            state.resetReadAloudForTests()
        }
    })

    test('Quick Chat closing stops the manual reading of the page', async () => {
        const rig = await hybridAttached()
        const close = attachQuick(rig.subscription)
        await manualReading()
        close()
        expect(h.stopManual).toHaveBeenCalledTimes(1)
    })

    test.each(['open', 'heard'] as const)('Quick Chat closing stops an early %s reading', async (column) => {
        const rig = await reach(column)
        const close = attachQuick(rig.subscription)
        close()
        await nextPass()
        expect(rig.fake.session.stop).toHaveBeenCalledTimes(1)
    })

    test.each(['preparing', 'loading', 'playing'] as const)('the tray while %s stops the reading; nothing starts there, and nothing when the window is shown', async (phase) => {
        const rig = await readingAt(phase)
        attachQuick(rig.subscription)
        const { setInTray } = await tray()
        setInTray(true)
        rig.release()
        await settle()
        if (phase === 'preparing') expect(rig.start).not.toHaveBeenCalled()
        else expect(rig.made[0].stop).toHaveBeenCalledTimes(1)
        const starts = rig.start.mock.calls.length

        rig.fire(finalEvent())
        await settle()
        setInTray(false)
        await settle()
        expect(rig.start).toHaveBeenCalledTimes(starts)
        expect(h.prepare).toHaveBeenCalledTimes(1)
    })

    test('the tray stops the manual reading, also with no surface attached', async () => {
        const rig = await hybridAttached()
        await manualReading()
        rig.detach()
        const { setInTray } = await tray()
        setInTray(true)
        expect(h.stopManual).toHaveBeenCalledTimes(1)
    })

    test('a quiet reply reads nothing: neither announced, nor finished, nor held behind a cover', async () => {
        const rig = await earlyRig()
        rig.fire({ ...rig.streaming(), quiet: true })
        await nextPass()
        expect(rig.prepare).not.toHaveBeenCalled()
        rig.fire({ ...rig.final('Hello.'), quiet: true })
        await settle()
        expect(h.prepare).not.toHaveBeenCalled()

        state.coverReading(true)
        rig.fire({ ...rig.final('Hello.'), quiet: true })
        state.coverReading(false)
        await settle()
        expect(h.prepare).not.toHaveBeenCalled()
    })

    test('the focus moves to the copy of a control that is not inert', async () => {
        const rig = await hybridAttached()
        document.body.innerHTML = '<div inert><button data-read-aloud-turn="c1:t1">under</button><textarea data-reading-return></textarea></div>'
            + '<button data-read-aloud-turn="c1:t1">over</button><div data-reading-bar><button id="bar-stop">stop</button></div>'
        rig.fire(finalEvent())
        await settle()
        document.getElementById('bar-stop')!.focus()
        state.stopOwnReading()
        expect((document.activeElement as HTMLElement).textContent).toBe('over')
    })
})

describe('the move from Quick Chat to the full chat', () => {
    afterEach(() => { vi.useRealTimers() })

    test.each(['preparing', 'loading', 'playing'] as const)('a move while %s with no full screen mounted yet goes on until the screen arrives', async (phase) => {
        const rig = await readingAt(phase)
        const close = attachQuick(rig.subscription)
        rig.detach()
        const moved = vi.fn()
        void state.handOverReading().then(moved)
        close()
        rig.release()
        await settle()
        expect(rig.start).toHaveBeenCalledTimes(1)
        expect(rig.made[0].stop).not.toHaveBeenCalled()
        expect(rig.subscription.unsubscribed).not.toHaveBeenCalled()
        expect(moved).not.toHaveBeenCalled()

        state.attachAutoReading(rig.subscription.subscribe)
        await settle()
        expect(moved).toHaveBeenCalledTimes(1)
        expect(rig.made[0].stop).not.toHaveBeenCalled()
    })

    test('a finished reply during the gap still reaches the open reader, which closes its session', async () => {
        const rig = await reach('heard')
        const close = attachQuick(rig.subscription)
        rig.detach()
        void state.handOverReading()
        close()
        expect(rig.subscription.unsubscribed).not.toHaveBeenCalled()
        rig.fire(rig.final('Alpha one. Beta two.'))
        await settle()
        expect(rig.fake.session.close).toHaveBeenCalledTimes(1)
        expect(rig.fake.session.stop).not.toHaveBeenCalled()
    })

    test.each(['automatic', 'manual'] as const)('a full screen that never appears ends the %s reading after five seconds, not before', async (kind) => {
        const rig = await readingAt('playing')
        const close = attachQuick(rig.subscription)
        rig.detach()
        if (kind === 'manual') await manualReading()
        const stopped = kind === 'manual' ? h.stopManual : rig.made[0].stop
        stopped.mockClear()
        vi.useFakeTimers()
        const moved = vi.fn()
        void state.handOverReading().then(moved)
        close()
        await vi.advanceTimersByTimeAsync(4999)
        expect(stopped).not.toHaveBeenCalled()
        expect(moved).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1)
        expect(stopped).toHaveBeenCalledTimes(1)
        expect(moved).toHaveBeenCalledTimes(1)
        expect(rig.subscription.unsubscribed).toHaveBeenCalledTimes(1)
    })

    test('a screen that arrives in time clears the timer: nothing ends later', async () => {
        const rig = await readingAt('playing')
        const close = attachQuick(rig.subscription)
        rig.detach()
        vi.useFakeTimers()
        void state.handOverReading()
        close()
        const detach = state.attachAutoReading(rig.subscription.subscribe)
        await vi.advanceTimersByTimeAsync(1000)
        detach()
        expect(rig.made[0].stop).toHaveBeenCalledTimes(1)
        // The next Quick Chat press is a close, not a leftover move.
        expect(vi.getTimerCount()).toBe(0)
    })

    test('Quick Chat opened again during the gap ends the move, so closing it stops the reading', async () => {
        const rig = await readingAt('playing')
        const close = attachQuick(rig.subscription)
        rig.detach()
        vi.useFakeTimers()
        void state.handOverReading()
        close()
        quiet.mockClear()
        const closeAgain = attachQuick(rig.subscription)
        expect(rig.made[0].stop).not.toHaveBeenCalled()
        closeAgain()
        expect(rig.made[0].stop).toHaveBeenCalledTimes(1)
        expect(quiet).toHaveBeenCalledTimes(1)
    })
})

/** The voice binding of a reply, resolved by the real level functions for whichever surface a preparation names. */
function levelled(rig: Awaited<ReturnType<typeof reach>>, binding: { mode: VoiceLevel, quickChat: VoiceLevel }) {
    const finished = finishedRig()
    rig.prepare.mockImplementation(async (input?: unknown) => effectiveLevel(binding, (input as { surface: ReadingSurface }).surface) === 'streaming' ? rig.ready : { kind: 'off' })
    h.prepare.mockImplementation(async (input: { surface: ReadingSurface }) =>
        levelRank(effectiveLevel(binding, input.surface)) >= levelRank('after-reply') ? finished.result : { kind: 'off' })
    return finished
}

describe('Quick Chat opens before the first sentence', () => {
    test.each([
        ['preparing', 'manual', 'silent'], ['polling', 'manual', 'silent'],
        ['preparing', 'after-reply', 'once'], ['polling', 'after-reply', 'once'],
        ['preparing', 'streaming', 'written'], ['polling', 'streaming', 'written'],
    ] as const)('while %s, Quick Chat at %s: the reply is %s', async (column, quickChat, outcome) => {
        const rig = await reach(column)
        const finished = levelled(rig, { mode: 'streaming', quickChat })
        attachQuick(rig.subscription)
        rig.release()
        await settle()
        rig.reply.text = 'Alpha one. Beta'
        await nextPass()
        expect(rig.open).toHaveBeenCalledTimes(outcome === 'written' ? 1 : 0)
        rig.fire(rig.final('Alpha one. Beta two.'))
        await settle()

        expect(finished.start).toHaveBeenCalledTimes(outcome === 'once' ? 1 : 0)
        expect(rig.open).toHaveBeenCalledTimes(outcome === 'written' ? 1 : 0)
        if (outcome === 'written') expect(rig.fake.session.append).toHaveBeenCalledWith([{ text: 'Beta two.' }])
    })
})

describe('behind Settings, Studio and the manager', () => {
    test('a reply that finishes covered is silent, then read once on return and not again at a second visit', async () => {
        const rig = await hybridAttached()
        state.coverReading(true)
        rig.fire(finalEvent())
        await settle()
        expect(h.prepare).not.toHaveBeenCalled()

        state.coverReading(false)
        await settle()
        expect(rig.start).toHaveBeenCalledTimes(1)
        rig.made[0].change(snap('done'))
        state.coverReading(true)
        state.coverReading(false)
        await settle()
        expect(rig.start).toHaveBeenCalledTimes(1)
    })

    test('a held reading that is heard after the return is not started again by a further visit', async () => {
        const rig = await hybridAttached()
        state.coverReading(true)
        rig.fire(finalEvent())
        state.coverReading(false)
        await settle()
        rig.made[0].begin()
        state.coverReading(true)
        state.coverReading(false)
        await settle()
        expect(rig.start).toHaveBeenCalledTimes(1)
    })

    test('an announcement behind a cover is ignored, and the finished reply is held', async () => {
        const rig = await earlyRig()
        const finished = finishedRig()
        h.prepare.mockResolvedValue(finished.result)
        state.coverReading(true)
        rig.fire(rig.streaming())
        await nextPass()
        expect(rig.prepare).not.toHaveBeenCalled()
        state.coverReading(false)
        await settle()
        expect(finished.start).not.toHaveBeenCalled()
        rig.fire(rig.final('Hello.'))
        await settle()
        expect(finished.start).toHaveBeenCalledTimes(1)
    })

    test('a heard reading goes on to its end, and is not read again on return', async () => {
        const rig = await readingAt('playing')
        state.coverReading(true)
        expect(rig.made[0].stop).not.toHaveBeenCalled()
        rig.made[0].change(snap('done'))
        state.coverReading(false)
        await settle()
        expect(rig.start).toHaveBeenCalledTimes(1)
    })

    test('a reading whose first audio still loads, though it says running, is stopped and read once on return', async () => {
        const rig = await readingAt('loading')
        rig.made[0].change(snap('running'))
        state.coverReading(true)
        expect(rig.made[0].stop).toHaveBeenCalledTimes(1)
        state.coverReading(false)
        await settle()
        expect(rig.start).toHaveBeenCalledTimes(2)
    })

    test('a preparation that is released after the cover leaves the hold alone: exactly one start on return', async () => {
        const rig = await readingAt('preparing')
        state.coverReading(true)
        rig.release()
        await settle()
        expect(rig.start).not.toHaveBeenCalled()
        state.coverReading(false)
        await settle()
        expect(rig.start).toHaveBeenCalledTimes(1)
    })

    test('a manual reading goes on', async () => {
        const rig = await hybridAttached()
        await manualReading()
        state.coverReading(true)
        expect(h.stopManual).not.toHaveBeenCalled()
        expect(rig.start).not.toHaveBeenCalled()
    })

    test.each(['open', 'heard'] as const)('an early %s reading: heard goes on to the final flush, unheard is dropped and read once on return', async (column) => {
        const rig = await reach(column)
        const finished = finishedRig()
        h.prepare.mockResolvedValue(finished.result)
        state.coverReading(true)
        rig.reply.text = 'Alpha one. Beta two. Gamma'
        await nextPass()
        rig.fire(rig.final('Alpha one. Beta two. Gamma'))
        await settle()
        state.coverReading(false)
        await settle()

        if (column === 'heard') {
            expect(rig.fake.session.stop).not.toHaveBeenCalled()
            expect(rig.fake.session.close).toHaveBeenCalledTimes(1)
            expect(finished.start).not.toHaveBeenCalled()
        } else {
            expect(rig.fake.session.stop).toHaveBeenCalledTimes(1)
            expect(finished.start).toHaveBeenCalledTimes(1)
        }
    })

    /** A held reply, then one end of it; on return nothing starts. */
    const HELD_ENDS: Array<[string, (rig: Awaited<ReturnType<typeof hybridAttached>>, reply: { current: boolean }) => void | Promise<void>]> = [
        ['a new send', (rig) => rig.fire({ kind: 'cancel', reason: 'new-send' })],
        ['New conversation', (rig) => rig.fire({ kind: 'cancel', reason: 'cleared' })],
        ['another conversation opened', (rig) => rig.fire({ kind: 'cancel', reason: 'opened' })],
        ['another assistant or mode', (_rig, reply) => { reply.current = false }],
        ['leaving the screen', (rig) => { rig.detach(); state.attachAutoReading(rig.subscription.subscribe) }],
        ['the tray', async () => { const leaf = await tray(); leaf.setInTray(true); leaf.setInTray(false) }],
        ['Quick Chat closed', (rig) => { h.prepare.mockResolvedValueOnce({ kind: 'off' }); attachQuick(rig.subscription)() }],
        ['a manual reading', () => manualReading()],
    ]

    test.each(HELD_ENDS)('a held reply is dropped by %s', async (_name, end) => {
        const rig = await hybridAttached()
        const reply = { current: true }
        state.coverReading(true)
        rig.fire(finalEvent(() => reply.current))
        await end(rig, reply)
        await settle()
        const prepared = h.prepare.mock.calls.length
        const starts = rig.start.mock.calls.length
        state.coverReading(false)
        await settle()
        expect(h.prepare).toHaveBeenCalledTimes(prepared)
        expect(rig.start).toHaveBeenCalledTimes(starts)
        ;(await tray()).setInTray(false)
    })

    test('a reply that finishes with no full screen mounted is not held', async () => {
        const rig = await hybridAttached()
        rig.detach()
        state.coverReading(true)
        rig.fire(finalEvent())
        state.attachAutoReading(rig.subscription.subscribe)
        state.coverReading(false)
        await settle()
        expect(h.prepare).not.toHaveBeenCalled()
    })

    test.each([['after-reply', 1], ['manual', 0]] as const)('Quick Chat over the covered screen reads the held reply by its own choice: %s', async (quickChat, reads) => {
        const rig = await reach('polling')
        rig.fire({ kind: 'cancel', reason: 'cleared' })
        const finished = levelled(rig, { mode: 'streaming', quickChat })
        state.coverReading(true)
        rig.fire(rig.final('Hello.'))
        const close = attachQuick(rig.subscription)
        await settle()
        expect(finished.start).toHaveBeenCalledTimes(reads)
        close()
        state.coverReading(false)
        await settle()
        expect(finished.start).toHaveBeenCalledTimes(reads)
    })

    test('a move from Quick Chat while still covered does not end until the cover is gone, and keeps a preparation alive', async () => {
        const rig = await hybridAttached()
        const close = attachQuick(rig.subscription)
        state.coverReading(true)
        let release: () => void = () => {}
        h.prepare.mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve(rig.result) }))
        rig.fire(finalEvent())
        await settle()
        const moved = vi.fn()
        void state.handOverReading().then(moved)
        close()
        await settle()
        expect(moved).not.toHaveBeenCalled()
        state.coverReading(false)
        release()
        await settle()
        expect(moved).toHaveBeenCalledTimes(1)
        expect(rig.start).toHaveBeenCalledTimes(1)
    })

    /** A reply that is dealt with before it finishes behind a cover is never held. */
    const DEALT: Array<[string, Column, (rig: Rig) => void | Promise<void>]> = [
        ['Stop on an open early reading', 'open', () => state.stopOwnReading()],
        ['Stop on a heard early reading', 'heard', () => state.stopOwnReading()],
        ['a voice edit after it was heard', 'heard', (rig) => { state.coverReading(true); rig.voice() }],
        ['Read aloud of an earlier reply', 'heard', (rig) => startManualReadingOfPage(rig)],
    ]

    test.each(DEALT)('%s: the reply finishing behind a cover is not held', async (_name, column, ending) => {
        const rig = await reach(column)
        await ending(rig)
        await settle()
        state.coverReading(true)
        const stops = h.stopManual.mock.calls.length
        rig.fire(rig.final('Alpha one. Beta two.'))
        state.coverReading(false)
        await settle()
        expect(h.prepare).not.toHaveBeenCalled()
        expect(rig.open).toHaveBeenCalledTimes(1)
        expect(h.stopManual).toHaveBeenCalledTimes(stops)
    })

    test('early work nothing was heard of, then a cover and the tray: the quiet reply is not held', async () => {
        const rig = await reach('open')
        const leaf = await tray()
        state.coverReading(true)
        leaf.setInTray(true)
        leaf.setInTray(false)
        rig.fire({ ...rig.final('Alpha one. Beta two.'), quiet: true })
        state.coverReading(false)
        await settle()
        expect(h.prepare).not.toHaveBeenCalled()
        expect(rig.open).toHaveBeenCalledTimes(1)
    })

    test('a finished heard reading ended by a voice edit behind a cover is not held again', async () => {
        const rig = await readyWithVoice()
        rig.fire(finalEvent())
        await settle()
        rig.made[0].begin()
        state.coverReading(true)
        rig.voice()
        for (let visit = 0; visit < 2; visit++) {
            state.coverReading(false)
            await settle()
            state.coverReading(true)
        }
        expect(h.prepare).toHaveBeenCalledTimes(1)
    })
})

/** A finished-reply reading with a voice-event channel. */
async function readyWithVoice() {
    let listener: ((event: unknown) => void) | null = null
    const finished = finishedRig()
    h.prepare.mockResolvedValue(finished.result)
    const mounted = await attached({
        ...fakeApi(),
        subscribeVoiceEvents: (next: (event: unknown) => void) => { listener = next; return () => {} },
        readingShouldStop: () => true,
    })
    return { ...mounted, ...finished, voice: () => listener?.({ type: 'profile-changed', profileId: 'p', affectedAssistants: [] }) }
}
