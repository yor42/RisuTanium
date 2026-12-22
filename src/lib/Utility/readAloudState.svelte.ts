/**
 * The page's Read aloud state for the Utility screen: which reply is being read, the phase, the one notice a failed or refused
 * read leaves, and the actions that start, stop and watch a reading. A reading starts only from `startReadAloud`, which the
 * Read aloud button calls on a click. The speech runtime, the assistant lookup and the stop-everything function load on that
 * first click, so the screen's static graph carries none of them. The reading object itself stays outside the reactive state: the
 * engine mutates it, and a proxy would break its identity.
 */
import { isTauri } from 'src/ts/platform'
import { nativeRestoreJobActive } from 'src/ts/drive/nativeRestoreFlag'
import type {
    ManualReading, ReadAloudResult, ReadingContext, ReadingEnd, ReadingSource,
} from 'src/ts/process/utility/speech/voiceUiEntry'
import type { FailureKey, SilentKey, UnusableKey } from 'src/ts/process/utility/speech/voiceView'
import type { AssistantLookup } from 'src/ts/process/utility/speech/voiceTypes'
import type { SpeechSession, SpeechSessionSnapshot } from 'src/ts/process/utility/speech/player'
import type { FinalReplyEvent } from 'src/ts/process/utility/utilityConversation.svelte'

type VoiceApi = typeof import('src/ts/process/utility/speech/voiceUiEntry')

export type NoticeKey = SilentKey | UnusableKey | FailureKey | 'nothingToRead'
/**
 * What the notice's button does: open the Voice section ('set-up', 'repair', 'settings'), read the reply again ('retry') or open
 * the device's text-to-speech settings ('tts-settings', offered only where the host can open them).
 */
export type NoticeAction = 'set-up' | 'repair' | 'settings' | 'retry' | 'tts-settings' | null

export interface ReadAloudNotice {
    turn: string
    key: NoticeKey
    action: NoticeAction
}

export interface ReadAloudUi {
    /** The turn key of the reply being read or prepared; null when idle. */
    turn: string | null
    phase: 'idle' | 'preparing' | 'playing'
    /** The polite status region's phase text; changes only when the phase does. */
    status: '' | 'preparing' | 'reading' | 'stopped'
    notice: ReadAloudNotice | null
    /** The turn the last start belonged to and what its text projection left out. */
    info: { turn: string, cut: boolean, skipped: boolean } | null
}

export const readAloudUi: ReadAloudUi = $state({ turn: null, phase: 'idle', status: '', notice: null, info: null })

interface Loaded {
    api: VoiceApi
    lookup: AssistantLookup
    stopAll: () => void
}

interface ManualLive {
    kind: 'manual'
    reading: ManualReading
    source: ReadingSource
    turn: string
}

/** An After reply reading: the session is null only while `start` has not returned yet; `ended` asks for a stop once it has. */
interface AutoLive {
    kind: 'auto'
    session: SpeechSession | null
    source: ReadingSource
    turn: string
    phase: 'preparing' | 'playing'
    ended: boolean
}

type Live = ManualLive | AutoLive
type FinalReply = Extract<FinalReplyEvent, { kind: 'final' }>

let loaded: Loaded | null = null
let loading: Promise<Loaded> | null = null
let unsubscribers: Array<() => void> = []
let live: Live | null = null
let starting = false
/** Bumped by every stop and every new automatic start: an automatic start that began under an older value is dropped. */
let autoGen = 0
let autoMounts = 0
let unsubscribeFinal: (() => void) | null = null

/**
 * Focus. A reply's Read aloud button is one element for the life of its component, so only three kinds of focusable element
 * leave the page with the state: the reading bar's two Stops (when the UI goes idle) and a notice's button (when the notice is
 * cleared or replaced). Each is handled at the write that removes it, synchronously, while the DOM is intact; there is no stored
 * focus target. The elements are recognised by data attributes, never by test ids, and never through a selector built from a key.
 */
function focusTurnButton(turn: string): void {
    for (const button of document.querySelectorAll<HTMLElement>('[data-read-aloud-turn]')) {
        if (button.dataset.readAloudTurn === turn) {
            button.focus({ preventScroll: true })
            return
        }
    }
}

function focusIsIn(selector: string): boolean {
    const active = document.activeElement
    return active instanceof HTMLElement && active.closest(selector) !== null
}

/** The UI is about to go idle: focus inside the bar, which disappears, goes to the button of the reply the UI shows. */
function leaveBarFocus(): void {
    if (readAloudUi.turn !== null && focusIsIn('[data-reading-bar]')) focusTurnButton(readAloudUi.turn)
}

/** The one write of the notice: focus inside the notice that is cleared or replaced goes to the button of the notice's own reply. */
function setNotice(next: ReadAloudNotice | null): void {
    if (readAloudUi.notice !== null && focusIsIn('[data-read-aloud-notice]')) focusTurnButton(readAloudUi.notice.turn)
    readAloudUi.notice = next
}

/** The one write of the idle state: a reading ends, or a start that was not a reading leaves nothing to show. */
function goIdle(status: ReadAloudUi['status']): void {
    leaveBarFocus()
    readAloudUi.turn = null
    readAloudUi.phase = 'idle'
    readAloudUi.status = status
}

/**
 * A start is accepted for `turn`: focus on another Read aloud control of the page (another reply's button or a notice's button,
 * which the start is about to clear) goes to the starting reply's button. Focus anywhere else, or already on that button, stays.
 */
function takeFocusForStart(turn: string): void {
    const active = document.activeElement
    if (!(active instanceof HTMLElement) || active.dataset.readAloudTurn === turn) return
    if (active.dataset.readAloudTurn !== undefined || active.closest('[data-read-aloud-notice]') !== null) focusTurnButton(turn)
}

async function load(): Promise<Loaded> {
    if (loaded !== null) return loaded
    if (loading === null) {
        loading = (async () => {
            const [api, lookupModule, stopAll] = await Promise.all([
                import('src/ts/process/utility/speech/voiceUiEntry'),
                import('src/ts/process/utility/speech/voiceAssistantLookup'),
                import('src/ts/process/tts').then((module) => module.stopTTS, (error: unknown) => {
                    console.error('Read aloud: the stop-everything function failed to load:', error)
                    return (): void => {}
                }),
            ])
            const result: Loaded = { api, lookup: lookupModule.liveAssistantLookup(), stopAll }
            unsubscribers = [
                api.subscribeManualReading((reading) => {
                    if (live !== null && live.kind === 'manual' && live.reading === reading && reading.phase === 'playing') {
                        readAloudUi.phase = 'playing'
                        readAloudUi.status = 'reading'
                    }
                }),
                api.subscribeVoiceEvents((event) => {
                    if (live === null || !api.readingShouldStop(event, live.source)) return
                    if (live.kind === 'manual') api.stopManualReading(live.reading)
                    else stopAuto()
                }),
            ]
            loaded = result
            return result
        })()
        loading.catch(() => { loading = null })
    }
    return loading
}

function showNotice(turn: string, key: NoticeKey, action: NoticeAction): void {
    setNotice({ turn, key, action })
}

function actionOfFailure(api: VoiceApi, key: FailureKey): NoticeAction {
    if (key === 'failLanguageData') return api.canOpenSpeechSettings() ? 'tts-settings' : null
    return key === 'failVoiceMissing' || key === 'failPrivate' || key === 'failNoDeviceSpeech' ? 'settings' : 'retry'
}

function finish(api: VoiceApi, reading: ManualReading, turn: string, end: ReadingEnd): void {
    if (live === null || live.kind !== 'manual' || live.reading !== reading) return
    live = null
    // A reading's end resets the UI only while the UI still shows that reading: a superseded reading ends after the newer start
    // already owns the UI, and resetting it then would tear down the bar and the status text the newer start keeps.
    if (readAloudUi.turn !== turn) return
    if (end.kind === 'stopped') {
        goIdle('stopped')
    } else if (end.kind === 'failed') {
        goIdle('')
        const key = api.failureCopy(end.failure)
        showNotice(turn, key, actionOfFailure(api, key))
    } else {
        goIdle('')
    }
}

/** A start that did not become a reading leaves the earlier reading, if any, playing: the UI shows that reading again. */
function showLiveReading(): void {
    if (live === null) {
        goIdle('')
        return
    }
    const playing = live.kind === 'manual' ? live.reading.phase === 'playing' : live.phase === 'playing'
    readAloudUi.turn = live.turn
    readAloudUi.phase = playing ? 'playing' : 'preparing'
    readAloudUi.status = playing ? 'reading' : 'preparing'
}

function settleStart(api: VoiceApi, turn: string, result: ReadAloudResult): void {
    if (result.kind === 'reading') {
        const reading = result.reading
        // An automatic reading, pending or playing, yields to the manual start before the manual reading becomes the live one.
        stopAuto()
        live = { kind: 'manual', reading, source: result.source, turn }
        readAloudUi.turn = turn
        readAloudUi.phase = reading.phase === 'playing' ? 'playing' : 'preparing'
        readAloudUi.status = reading.phase === 'playing' ? 'reading' : 'preparing'
        readAloudUi.info = { turn, cut: result.cut, skipped: result.skipped }
        void reading.ended.then((end) => finish(api, reading, turn, end))
        return
    }
    showLiveReading()
    if (result.kind === 'silent') {
        const copy = api.silentCopy(result.reason, result.repair)
        showNotice(turn, copy.key, copy.action)
    } else if (result.kind === 'unusable') {
        showNotice(turn, api.unusableCopy(result.reason).key, 'repair')
    } else if (result.kind === 'unavailable') {
        showNotice(turn, 'failNoDeviceSpeech', 'settings')
    } else if (result.kind === 'empty') {
        showNotice(turn, 'nothingToRead', null)
    }
}

export interface ReadAloudRequest {
    /** Names the reply: the conversation and the turn, so a notice never shows under another conversation's reply. */
    turn: string
    assistantId: string
    content: string
    /** The conversation, assistant and mode the reply was read in. */
    context: ReadingContext
    /** The conversation, assistant and mode the page shows now. */
    currentContext: () => ReadingContext
}

/** Starts reading one reply. Called by a click only; a second click while a start is still preparing does nothing. */
export async function startReadAloud(request: ReadAloudRequest): Promise<void> {
    if (starting) return
    // A press during the native restore copy is refused before anything changes; a reading already playing is untouched.
    // The toast code loads only for the refusal, so this module stays light.
    if (nativeRestoreJobActive()) {
        const { refuseStartWhileNativeRestore } = await import('src/ts/process/restoreSendRefusal')
        if (refuseStartWhileNativeRestore()) return
    }
    starting = true
    takeFocusForStart(request.turn)
    setNotice(null)
    readAloudUi.info = null
    readAloudUi.turn = request.turn
    readAloudUi.phase = 'preparing'
    readAloudUi.status = 'preparing'
    try {
        const { api, lookup } = await load()
        if (!api.sameReadingContext(request.context, request.currentContext())) {
            settleStart(api, request.turn, { kind: 'dropped' })
            return
        }
        const result = await api.readAloudTurn(
            { assistantId: request.assistantId, content: request.content, context: request.context },
            {
                inApp: isTauri,
                refresh: api.refreshVoiceSnapshot,
                snapshot: api.getVoiceSnapshot,
                lookup,
                currentContext: request.currentContext,
            },
        )
        settleStart(api, request.turn, result)
    } catch {
        showLiveReading()
        showNotice(request.turn, 'failGeneric', 'retry')
    } finally {
        starting = false
    }
}

/** Owner Stop: ends this page's reading only. */
export function stopOwnReading(): void {
    if (loaded !== null && live !== null && live.kind === 'manual') loaded.api.stopManualReading(live.reading)
    stopAuto()
}

/** Global Stop: the injected stop-everything function, then the reading ends stopped. */
export function stopAllReading(): void {
    try {
        if (loaded !== null) loaded.api.stopAllSpeech(loaded.stopAll)
    } finally {
        stopAuto()
    }
}

/** A reading never moves to another conversation, assistant or mode. A no-op while nothing was read. */
export function watchReadingContext(now: ReadingContext): void {
    if (loaded !== null && live !== null && live.kind === 'manual') loaded.api.stopReadingIfContextChanged(now)
}

/** Ends this page's automatic reading, pending or playing; a start still preparing is dropped when it resumes. */
function stopAuto(): void {
    autoGen++
    if (live === null || live.kind !== 'auto') return
    live.ended = true
    live.session?.stop()
}

function onAutoChange(api: VoiceApi, entry: AutoLive, snapshot: SpeechSessionSnapshot): void {
    if (live !== entry) return
    if (snapshot.state === 'running') {
        entry.phase = 'playing'
        readAloudUi.phase = 'playing'
        readAloudUi.status = 'reading'
    } else if (snapshot.state === 'done') {
        live = null
        goIdle('')
    } else if (snapshot.state === 'stopped') {
        live = null
        goIdle('stopped')
    } else if (snapshot.state === 'failed') {
        live = null
        entry.ended = true
        // A hidden page is a stop, not a failure: the reading ends Stopped and leaves no notice.
        if (snapshot.failure?.kind === 'hidden') {
            goIdle('stopped')
            entry.session?.stop()
            return
        }
        goIdle('')
        const key = snapshot.failure !== undefined ? api.failureCopy(snapshot.failure) : 'failGeneric'
        showNotice(entry.turn, key, actionOfFailure(api, key))
        // The player keeps a failed session pending; the stop releases it, and its later stopped snapshot is not ours any more.
        entry.session?.stop()
    }
}

/**
 * Reads one finished reply. Never rejects. A failure before the opt-in is known (a load rejection, a throw inside
 * prepareAutoReading) is logged only; a failure after the reading was installed ends it and shows one notice.
 */
async function startAuto(event: FinalReply): Promise<void> {
    const gen = ++autoGen
    const turn = `${event.owner.conversationId}:${event.owner.turnId}`
    const stale = (): boolean => gen !== autoGen || !event.isCurrent()
    let entry: AutoLive | null = null
    try {
        const { api, lookup } = await load()
        if (stale()) return
        const prepared = await api.prepareAutoReading(
            { assistantId: event.owner.assistantId, text: event.text, isCurrent: () => !stale() },
            { inApp: isTauri, refresh: api.refreshVoiceSnapshot, snapshot: api.getVoiceSnapshot, lookup },
        )
        if (stale()) return
        if (prepared.kind === 'ready') {
            if (live !== null && live.kind === 'manual') {
                const manual = live
                live = null
                api.stopManualReading(manual.reading)
            }
            setNotice(null)
            readAloudUi.info = null
            const started: AutoLive = { kind: 'auto', session: null, source: prepared.source, turn, phase: 'preparing', ended: false }
            entry = started
            live = started
            readAloudUi.turn = turn
            readAloudUi.phase = 'preparing'
            readAloudUi.status = 'preparing'
            // `live` is set first: the session may report a change before `start` returns.
            started.session = prepared.start({ onChange: (snapshot) => onAutoChange(api, started, snapshot) })
            if (started.ended) started.session.stop()
            return
        }
        if (prepared.kind === 'silent' && prepared.notify) {
            showLiveReading()
            const copy = api.silentCopy(prepared.reason, prepared.repair)
            showNotice(turn, copy.key, copy.action)
        } else if (prepared.kind === 'unusable') {
            showLiveReading()
            showNotice(turn, api.unusableCopy(prepared.reason).key, 'repair')
        } else if (prepared.kind === 'unavailable') {
            showLiveReading()
            showNotice(turn, 'failNoDeviceSpeech', 'settings')
        } else if (prepared.kind === 'error') {
            showLiveReading()
            showNotice(turn, 'failGeneric', 'retry')
        }
    } catch (error) {
        // Reached by a load rejection or a throw before the opt-in is known (log only, no notice), or by a throw after the reading
        // was installed: then the bar must not stay on "preparing" and the still-current reading shows one notice.
        console.error('Automatic reading could not start:', error)
        if (entry !== null && live === entry) {
            live = null
            entry.ended = true
            goIdle('')
            showNotice(entry.turn, 'failGeneric', 'retry')
            entry.session?.stop()
        }
    }
}

function onFinalReply(event: FinalReplyEvent): void {
    if (event.kind === 'cancel') stopAuto()
    else void startAuto(event)
}

/**
 * Starts listening for the finished Hybrid replies; `subscribe` is injected so this module's graph never holds the conversation
 * module. Mounts are counted: the registration is shared and removed with the last detach. The returned detach is once-only and
 * ends this page's automatic reading.
 */
export function attachAutoReading(subscribe: (listener: (event: FinalReplyEvent) => void) => () => void): () => void {
    autoMounts++
    if (autoMounts === 1) unsubscribeFinal = subscribe(onFinalReply)
    let attached = true
    return () => {
        if (!attached) return
        attached = false
        stopAuto()
        autoMounts--
        if (autoMounts === 0 && unsubscribeFinal !== null) {
            unsubscribeFinal()
            unsubscribeFinal = null
        }
    }
}

export function resetReadAloudForTests(): void {
    stopAuto()
    if (unsubscribeFinal !== null) unsubscribeFinal()
    unsubscribeFinal = null
    autoMounts = 0
    autoGen = 0
    for (const unsubscribe of unsubscribers) unsubscribe()
    unsubscribers = []
    loaded = null
    loading = null
    live = null
    starting = false
    readAloudUi.turn = null
    readAloudUi.phase = 'idle'
    readAloudUi.status = ''
    readAloudUi.notice = null
    readAloudUi.info = null
}
