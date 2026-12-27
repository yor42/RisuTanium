// @vitest-environment jsdom

/**
 * `readAloudUi.speaking` (#2925): the assistant whose live reading can be heard, for automatic, early and manual reading, and
 * null after every end. All are regression reproducers (the field does not exist on the base).
 *
 * REAL: readAloudState, `readingShouldStop`, `speakingMoves` and, for early reading, the early reader and segmenter. MOCKED:
 * the lazy voice entry, the assistant lookup and the stop-everything function; the manual reading is a fake the test drives.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { readingShouldStop } from 'src/ts/process/utility/speech/readAloud'
import { failureCopy, silentCopy, speakingMoves, unusableCopy } from 'src/ts/process/utility/speech/voiceView'
import { EARLY_PASS_MS, startEarlyReader } from 'src/ts/process/utility/speech/earlyRead'
import type { ManualReading, ReadingEnd } from 'src/ts/process/utility/speech/manualReader'
import type { SpeechSessionSnapshot } from 'src/ts/process/utility/speech/player'
import type { VoiceEvent } from 'src/ts/process/utility/speech/voiceTypes'
import type { FinalReplyEvent } from 'src/ts/process/utility/utilityConversation.svelte'

type State = typeof import('../readAloudState.svelte')
type Listener = (event: FinalReplyEvent) => void
type Options = { onChange?: (snapshot: SpeechSessionSnapshot) => void, onAudible?: (audible: boolean) => void }

const SOURCE = { assistantId: 'a', profileId: 'p', connectionId: 'c' }
const CONTEXT = { conversationId: 'c1', assistantId: 'a', mode: 'hybrid' as const }
const settle = () => new Promise((resolve) => setTimeout(resolve, 15))

let voiceEvent: (event: VoiceEvent) => void
let manualListener: (reading: ManualReading) => void
let motion: boolean | undefined
let session: { stop: ReturnType<typeof vi.fn>, options: Options }
let manual: { -readonly [K in keyof ManualReading]: ManualReading[K] }
let endManual: (end: ReadingEnd) => void
let state: State
let turnStart: () => Promise<unknown>

function newSession(options: Options) {
    const stop = vi.fn(() => {
        options.onAudible?.(false)
        options.onChange?.({ state: 'stopped', index: 0, count: 1 })
    })
    session = { stop, options }
    return { stop, begun: () => 0, append: vi.fn(), close: vi.fn(), withdraw: () => 0 }
}

function newManual(): void {
    const ended = new Promise<ReadingEnd>((resolve) => { endManual = resolve })
    manual = { id: 1, context: CONTEXT, phase: 'preparing', end: null, audible: false, ended }
}

/** The fake manual reading's end, announced as the reader announces it: nothing audible before the listeners hear it. */
function finishManual(end: ReadingEnd): void {
    manual.phase = 'ended'
    manual.audible = false
    manualListener(manual)
    endManual(end)
}

function fakeApi(): Record<string, unknown> {
    return {
        subscribeManualReading: (listener: typeof manualListener) => { manualListener = listener; return () => {} },
        subscribeVoiceEvents: (listener: typeof voiceEvent) => { voiceEvent = listener; return () => {} },
        readingShouldStop,
        speakingMoves,
        stopManualReading: () => { finishManual({ kind: 'stopped' }) },
        sameReadingContext: () => true,
        readAloudTurn: () => turnStart(),
        stopAllSpeech: (stopAll: () => void) => { stopAll(); if (manual.phase !== 'ended') finishManual({ kind: 'stopped' }) },
        refreshVoiceSnapshot: async () => {},
        getVoiceSnapshot: () => ({ loaded: true, raw: { bindings: { a: motion === undefined ? {} : { speakingMotion: motion } } } }),
        prepareAutoReading: async () => ({ kind: 'ready', items: [], source: SOURCE, start: newSession }),
        prepareEarlyReading: async () => ({
            kind: 'ready', source: SOURCE, requestsOf: (text: string) => [{ text }],
            open: (_items: unknown, options: Options) => newSession(options),
        }),
        startEarlyReader,
        canOpenSpeechSettings: () => false,
        failureCopy,
        silentCopy,
        unusableCopy,
    }
}

async function attached() {
    vi.resetModules()
    vi.doMock('src/ts/process/utility/speech/voiceUiEntry', () => fakeApi())
    vi.doMock('src/ts/process/utility/speech/voiceAssistantLookup', () => ({ liveAssistantLookup: () => ({}) }))
    vi.doMock('src/ts/process/tts', () => ({ stopTTS: vi.fn() }))
    state = await import('../readAloudState.svelte')
    let held: Listener | null = null
    const detach = state.attachAutoReading((listener) => { held = listener; return () => {} })
    return { detach, fire: (event: FinalReplyEvent) => held!(event) }
}

const owner = (turnId = 't1') => ({ conversationId: 'c1', turnId, assistantId: 'a', mode: 'hybrid' as const, epoch: 0 })
const final = (): FinalReplyEvent => ({ kind: 'final', owner: owner(), text: 'Hello there.', isCurrent: () => true, quiet: false })
const streaming = (): FinalReplyEvent => ({ kind: 'streaming', owner: owner(), read: () => 'Hello there. More ', isCurrent: () => true, quiet: false })
const request = (turn = 'c1:t0') => ({ turn, assistantId: 'a', content: 'Hello.', context: CONTEXT, currentContext: () => CONTEXT })
const reading = () => ({ kind: 'reading', reading: manual, source: SOURCE, cut: false, skipped: false })
const snap = (value: SpeechSessionSnapshot['state']): SpeechSessionSnapshot => ({ state: value, index: 0, count: 1 })
const HEARD = { assistantId: 'a', moving: true }
const motionEvent: VoiceEvent = { type: 'binding-changed', assistantId: 'a', motionOnly: true }
const bindingEvent: VoiceEvent = { type: 'binding-changed', assistantId: 'a' }

beforeEach(() => {
    motion = undefined
    newManual()
    turnStart = async () => reading()
})

afterEach(() => {
    state?.resetReadAloudForTests()
    vi.doUnmock('src/ts/process/utility/speech/voiceUiEntry')
    vi.doUnmock('src/ts/process/utility/speech/voiceAssistantLookup')
    vi.doUnmock('src/ts/process/tts')
})

describe('automatic reading (T3)', () => {
    async function playing() {
        const mounted = await attached()
        mounted.fire(final())
        await settle()
        session.options.onChange?.(snap('running'))
        return mounted
    }

    test('names the assistant only while the session says it can be heard', async () => {
        await playing()
        expect(state.readAloudUi.speaking).toBeNull()
        session.options.onAudible?.(true)
        expect(state.readAloudUi.speaking).toEqual(HEARD)
        session.options.onAudible?.(false)
        expect(state.readAloudUi.speaking).toBeNull()
    })

    test.each([
        ['done', () => session.options.onChange?.(snap('done'))],
        ['a failure', () => session.options.onChange?.({ ...snap('failed'), failure: { kind: 'server' } })],
        ['Stop', () => state.stopOwnReading()],
        ['Stop all speech', () => state.stopAllReading()],
        ['a reset of the page state', () => state.resetReadAloudForTests()],
        ['the screen is left', () => state.leaveReading()],
    ] as const)('is null after %s', async (_name, end) => {
        await playing()
        session.options.onAudible?.(true)
        end()
        expect(state.readAloudUi.speaking).toBeNull()
    })

    test('a report of a reading that is no longer live changes nothing', async () => {
        await playing()
        const first = session.options
        state.stopOwnReading()
        first.onAudible?.(true)
        expect(state.readAloudUi.speaking).toBeNull()
    })

    test('a change of the movement only keeps the reading and reaches the mark at once; other changes end it (T6)', async () => {
        await playing()
        session.options.onAudible?.(true)
        motion = false
        voiceEvent(motionEvent)
        expect(session.stop).not.toHaveBeenCalled()
        expect(state.readAloudUi.speaking).toEqual({ assistantId: 'a', moving: false })
        motion = undefined
        voiceEvent(motionEvent)
        expect(state.readAloudUi.speaking).toEqual(HEARD)
        voiceEvent(bindingEvent)
        expect(session.stop).toHaveBeenCalledTimes(1)
        expect(state.readAloudUi.speaking).toBeNull()
    })
})

describe('early reading (T3, T6)', () => {
    const pass = () => new Promise((resolve) => setTimeout(resolve, EARLY_PASS_MS + 100))

    test('is heard from its own session, and a change of the movement only keeps it', async () => {
        const mounted = await attached()
        mounted.fire(streaming())
        await pass()
        session.options.onAudible?.(true)
        expect(state.readAloudUi.speaking).toEqual(HEARD)
        voiceEvent(motionEvent)
        expect(session.stop).not.toHaveBeenCalled()
        voiceEvent(bindingEvent)
        expect(session.stop).toHaveBeenCalledTimes(1)
        expect(state.readAloudUi.speaking).toBeNull()
    })

    test('a change of the movement only keeps early work that has no session yet', async () => {
        const mounted = await attached()
        session = { stop: vi.fn(), options: {} }
        mounted.fire(streaming())
        await settle()
        voiceEvent(motionEvent)
        await pass()
        expect(state.readAloudUi.phase).toBe('preparing')
        expect(session.options.onAudible).toBeDefined()
    })

    test('another change of the binding drops early work that has no session yet', async () => {
        const mounted = await attached()
        session = { stop: vi.fn(), options: {} }
        mounted.fire(streaming())
        await settle()
        voiceEvent(bindingEvent)
        await pass()
        expect(session.options.onAudible).toBeUndefined()
    })
})

describe('manual reading (T3)', () => {
    async function started() {
        const mounted = await attached()
        await state.startReadAloud(request())
        return mounted
    }

    function hear(value: boolean): void {
        manual.phase = 'playing'
        manual.audible = value
        manualListener(manual)
    }

    test('follows the reading, and a reading already audible when it becomes live is named at once', async () => {
        await started()
        expect(state.readAloudUi.speaking).toBeNull()
        hear(true)
        expect(state.readAloudUi).toMatchObject({ phase: 'playing', speaking: HEARD })
        hear(false)
        expect(state.readAloudUi.speaking).toBeNull()

        state.resetReadAloudForTests()
        const mounted = await attached()
        newManual()
        manual.phase = 'playing'
        manual.audible = true
        await state.startReadAloud(request())
        expect(state.readAloudUi.speaking).toEqual(HEARD)
        mounted.detach()
    })

    test.each([
        ['done', () => finishManual({ kind: 'done' })],
        ['a failure', () => finishManual({ kind: 'failed', failure: { kind: 'server' } })],
        ['Stop', () => state.stopOwnReading()],
        ['Stop all speech', () => state.stopAllReading()],
    ] as const)('is null after %s', async (_name, end) => {
        await started()
        hear(true)
        end()
        expect(state.readAloudUi.speaking).toBeNull()
        await settle()
        expect(state.readAloudUi.speaking).toBeNull()
    })

    test('stays with the live reading while a newer start is still preparing, and takes no bar state from it', async () => {
        await started()
        hear(true)
        let release: (value: unknown) => void = () => {}
        turnStart = () => new Promise((resolve) => { release = resolve })
        const second = state.startReadAloud(request('c1:t9'))
        await settle()
        expect(state.readAloudUi).toMatchObject({ turn: 'c1:t9', phase: 'preparing', speaking: HEARD })
        hear(false)
        expect(state.readAloudUi.speaking).toBeNull()
        hear(true)
        expect(state.readAloudUi).toMatchObject({ turn: 'c1:t9', phase: 'preparing', speaking: HEARD })
        finishManual({ kind: 'done' })
        await settle()
        expect(state.readAloudUi.speaking).toBeNull()
        release({ kind: 'dropped' })
        await second
        expect(state.readAloudUi.speaking).toBeNull()
    })

    test('a change of the movement only keeps the reading', async () => {
        await started()
        hear(true)
        motion = false
        voiceEvent(motionEvent)
        expect(manual.phase).toBe('playing')
        expect(state.readAloudUi.speaking).toEqual({ assistantId: 'a', moving: false })
        voiceEvent(bindingEvent)
        expect(manual.phase).toBe('ended')
        expect(state.readAloudUi.speaking).toBeNull()
    })
})
