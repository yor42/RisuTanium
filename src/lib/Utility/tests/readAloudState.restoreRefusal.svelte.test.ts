// @vitest-environment jsdom

/**
 * A read-aloud press during the native restore copy (#2546) is refused with the restore-running line before anything
 * changes: the voice code is not loaded, no reading starts and the status stays idle. REAL: readAloudState and the flag.
 * MOCKED: the lazy voice entry and the toast.
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ toast: vi.fn(), readAloudTurn: vi.fn(async () => ({ kind: 'dropped' })) }))

vi.mock('src/ts/alert', () => ({ alertToast: h.toast, alertError: vi.fn() }))

function fakeApi(): Record<string, unknown> {
    return {
        subscribeManualReading: () => () => {},
        subscribeVoiceEvents: () => () => {},
        readingShouldStop: () => false,
        stopManualReading: vi.fn(),
        sameReadingContext: () => true,
        readAloudTurn: h.readAloudTurn,
        stopAllSpeech: (stopAll: () => void) => stopAll(),
        refreshVoiceSnapshot: async () => {},
        getVoiceSnapshot: () => ({}),
        canOpenSpeechSettings: () => false,
        failureCopy: () => 'failGeneric',
        silentCopy: () => 'silent',
        unusableCopy: () => 'unusable',
    }
}

const context = { conversationId: 'c1', assistantId: 'a', mode: 'hybrid' } as never
const request = () => ({ turn: 'c1:t1', assistantId: 'a', content: 'Hello.', context, currentContext: () => context })

beforeEach(() => {
    vi.resetModules()
    h.toast.mockClear()
    h.readAloudTurn.mockClear()
    vi.doMock('src/ts/process/utility/speech/voiceUiEntry', () => fakeApi())
    vi.doMock('src/ts/process/utility/speech/voiceAssistantLookup', () => ({ liveAssistantLookup: () => ({}) }))
    vi.doMock('src/ts/process/tts', () => ({ stopTTS: vi.fn() }))
})
let setNativeRestoreJob: (on: boolean) => void = () => {}
afterEach(() => setNativeRestoreJob(false))

test('a press is refused while the copy runs and reads again once the flag clears', async () => {
    // Imported after the reset, so the flag the page code reads is the one set here.
    ;({ setNativeRestoreJob } = await import('src/ts/drive/nativeRestoreFlag'))
    const state = await import('../readAloudState.svelte')
    setNativeRestoreJob(true)
    await state.startReadAloud(request())
    expect(h.readAloudTurn).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(h.toast).toHaveBeenCalledExactlyOnceWith('A restore is running. Try again when it has finished.'))
    expect(state.readAloudUi.phase).not.toBe('preparing')
    setNativeRestoreJob(false)
    await state.startReadAloud(request())
    expect(h.readAloudTurn).toHaveBeenCalledOnce()
})
