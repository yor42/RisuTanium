/**
 * The page's Read aloud state, the one speaker of the Hybrid screen and Quick Chat: which reply is being read, the phase, the
 * one notice a failed or refused read leaves, and the actions that start, stop and watch a reading. A manual reading starts only
 * from `startReadAloud`, which the Read aloud button calls on a click; an automatic one starts from the reply events
 * `attachAutoReading` listens to, and ends only through `endAuto` with a named cause, or through its own player's end.
 *
 * Which surface shows the chat decides whose level applies: Quick Chat over the Hybrid screen, none in the tray or behind
 * Settings, Studio and the manager. A move between the two surfaces ends nothing that has started. Nothing starts by itself in
 * the tray, behind Settings, Studio and the manager, or with no surface attached: a heard reading goes on behind the three
 * screens, and a reply that finishes there unheard is held and read once when the chat shows again.
 *
 * The speech runtime, the assistant lookup
 * and the stop-everything function load on the first use, so the screen's static graph carries none of them. The reading object itself stays outside the reactive state: the
 * engine mutates it, and a proxy would break its identity.
 */
import { untrack } from 'svelte'
import { inTray, onTrayChange } from 'src/ts/desktopShell/trayState.svelte'
import { defaultIsKeyboardFocused } from 'src/ts/hotkeyYield'
import { isNodeServer, isTauri } from 'src/ts/platform'
import { nativeRestoreJobActive } from 'src/ts/drive/nativeRestoreFlag'
import type {
    EarlyReader, ManualReading, ReadAloudResult, ReadingContext, ReadingEnd, ReadingSource,
} from 'src/ts/process/utility/speech/voiceUiEntry'
import type { FailureKey, SilentKey, UnusableKey } from 'src/ts/process/utility/speech/voiceView'
import type { AssistantLookup } from 'src/ts/process/utility/speech/voiceTypes'
import type { ReadingSurface } from 'src/ts/process/utility/speech/voiceResolve'
import type { SpeechSession, SpeechSessionSnapshot } from 'src/ts/process/utility/speech/player'
import type { FinalReplyEvent } from 'src/ts/process/utility/utilityConversation.svelte'

type VoiceApi = typeof import('src/ts/process/utility/speech/voiceUiEntry')

export type NoticeKey = SilentKey | UnusableKey | FailureKey | 'nothingToRead' | 'replyChanged'
/**
 * What the notice's button does: open the Voice section ('set-up', 'repair', 'settings'), read the reply again ('retry') or open
 * the device's text-to-speech settings ('tts-settings', offered only where the host can open them). 'choose-voice' shows a
 * voice picker for this browser in place of the button.
 */
export type NoticeAction = 'set-up' | 'repair' | 'settings' | 'retry' | 'tts-settings' | 'choose-voice' | null

export interface ReadAloudNotice {
    turn: string
    key: NoticeKey
    action: NoticeAction
    /** The missing device voice of a 'choose-voice' notice. */
    voice?: string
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
    /**
     * A voice picked in a notice and not yet stored, for the missing voice it replaces. It lives here because an automatic
     * reading removes the notice and its picker while the user may still be choosing.
     */
    pick: { voice: string, value: string } | null
    /**
     * The assistant whose voice can be heard now, and whether its speaking mark may move; null while the live reading is
     * not audible and while none is live.
     */
    speaking: { assistantId: string, moving: boolean } | null
}

export const readAloudUi: ReadAloudUi = $state({ turn: null, phase: 'idle', status: '', notice: null, info: null, pick: null, speaking: null })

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
    /** The bar has been told that the reading plays; later reports are about what can be heard. */
    announced: boolean
}

/** An automatic reading: the session is null only while `start` has not returned yet; `ended` asks for a stop once it has. */
interface AutoLive {
    kind: 'auto'
    session: SpeechSession | null
    source: ReadingSource
    turn: string
    phase: 'preparing' | 'playing'
    ended: boolean
    /** What the session last said about being heard. */
    audible: boolean
    /** The record of the finished reply this session reads; null while the reply is still being written. */
    record: ReplyRecord | null
}

type Live = ManualLive | AutoLive
type FinalReply = Extract<FinalReplyEvent, { kind: 'final' }>
type StreamingReply = Extract<FinalReplyEvent, { kind: 'streaming' }>

/** The work for the announced reply: preparing while `reader` is null, and without a session while `entry` is null. */
interface Early {
    turn: string
    reader: EarlyReader | null
    entry: AutoLive | null
    /** The announcement the work began from. */
    event: StreamingReply
}

interface HeldNotice {
    key: NoticeKey
    action: NoticeAction
    voice?: string
}

/**
 * What automatic reading still owes one reply; at most one exists, and it lives in memory only. `settled`: dealt with before
 * its final event, which then reads nothing and shows the held notice. `reading`: finished, and being prepared or read.
 * `held`: finished behind a cover, to be read once when the chat shows again. A record is never changed in place: whoever set
 * it may clear it only while it is still that object.
 */
type ReplyRecord =
    | { state: 'settled', turn: string, notice: HeldNotice | null }
    | { state: 'reading' | 'held', turn: string, event: FinalReply }

/** Why automatic reading ends. */
type EndCause =
    | 'stop' | 'leave' | 'replaced' | 'voice' | 'cancel' | 'ended' | 'final' | 'outside' | 'hidden' | 'failure' | 'revision'
    | 'closed'

/** How long "Open full chat" may take to show the Hybrid screen before the reading ends. */
const MOVE_LIMIT_MS = 5000

/** Matches no reply's context, so a manual start that compares it is dropped. */
const OVERTAKEN: ReadingContext = { conversationId: null, assistantId: null, mode: 'preview' }

let loaded: Loaded | null = null
let loading: Promise<Loaded> | null = null
let unsubscribers: Array<() => void> = []
let live: Live | null = null
let starting = false
let early: Early | null = null
let record: ReplyRecord | null = null
/** Bumped by every stop and every new automatic start: an automatic start that began under an older value is dropped. */
let autoGen = 0
/** Bumped by every stop of the manual reading, so a start still preparing is dropped too. */
let manualGen = 0
/** Attachments per surface. */
let attached: Record<ReadingSurface, number> = { hybrid: 0, 'quick-chat': 0 }
let unsubscribeFinal: (() => void) | null = null
let unsubscribeTray: (() => void) | null = null
/** Marks the reply being prepared or written as not to be read by itself. */
let quietReply: () => void = () => {}
/** Settings, Studio or the manager lies over the Hybrid screen. */
let covered = false
/** A pending move from Quick Chat to the full chat. */
let moving: { timer: ReturnType<typeof setTimeout>, done: Promise<void>, resolve: () => void } | null = null

/**
 * Focus. A reply's Read aloud button is one element for the life of its component, so only three kinds of focusable element
 * leave the page with the state: the reading bar's two Stops (when the UI goes idle) and a notice's button (when the notice is
 * cleared or replaced). Each is handled at the write that removes it, synchronously, while the DOM is intact; there is no stored
 * focus target. The elements are recognised by data attributes, never by test ids, and never through a selector built from a key.
 */
function focusTurnButton(turn: string): boolean {
    for (const button of document.querySelectorAll<HTMLElement>('[data-read-aloud-turn]')) {
        // The screen under Quick Chat holds a second, inert copy of each control.
        if (button.dataset.readAloudTurn === turn && button.closest('[inert]') === null) {
            button.focus({ preventScroll: true })
            return true
        }
    }
    return false
}

function focusIsIn(selector: string): boolean {
    const active = document.activeElement
    return active instanceof HTMLElement && active.closest(selector) !== null
}

/**
 * The UI is about to go idle: focus inside the bar, which disappears, goes to the button of the reply the UI shows. While that
 * reply, still being written, has none, only keyboard focus goes on to the composer: focus left by a tap stays off it, because
 * focusing the composer opens a phone's keyboard over the reply.
 */
function leaveBarFocus(): void {
    if (readAloudUi.turn === null || !focusIsIn('[data-reading-bar]') || focusTurnButton(readAloudUi.turn)) return
    const active = document.activeElement
    if (active === null || !defaultIsKeyboardFocused(active)) return
    Array.from(document.querySelectorAll<HTMLElement>('[data-reading-return]'))
        .find((element) => element.closest('[inert]') === null)?.focus({ preventScroll: true })
}

/**
 * `speaking` follows the live reading alone, whatever the bar shows: a newer start that is still preparing does not hide a
 * reading that can still be heard.
 */
function syncSpeaking(): void {
    // Some callers run inside a component's effect, which must not come to depend on the state written here.
    untrack(() => {
        const audible = live !== null && (live.kind === 'manual' ? live.reading.audible : live.audible)
        const assistantId = audible && live !== null ? live.source.assistantId : null
        const held = readAloudUi.speaking
        if (assistantId === null || loaded === null) {
            if (held !== null) readAloudUi.speaking = null
            return
        }
        const moving = loaded.api.speakingMoves(loaded.api.getVoiceSnapshot(), assistantId)
        if (held === null || held.assistantId !== assistantId || held.moving !== moving) readAloudUi.speaking = { assistantId, moving }
    })
}

/** The one write of the live reading. */
function setLive(next: Live | null): void {
    live = next
    syncSpeaking()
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
                    if (live === null || live.kind !== 'manual' || live.reading !== reading) return
                    if (reading.phase === 'playing' && !live.announced) {
                        live.announced = true
                        readAloudUi.phase = 'playing'
                        readAloudUi.status = 'reading'
                    }
                    syncSpeaking()
                }),
                api.subscribeVoiceEvents((event) => {
                    // A status report changes no voice, and the preparation's own refresh can send one.
                    if (event.type === 'status-changed') return
                    // Before a session there is no source to compare: any edit drops the work, and the finished reply takes the new
                    // setting. The mark's movement is no setting of the speech.
                    const motionOnly = event.type === 'binding-changed' && event.motionOnly === true
                    if (!motionOnly && early !== null && early.entry === null) endAuto('voice')
                    if (live !== null && api.readingShouldStop(event, live.source)) {
                        if (live.kind === 'manual') api.stopManualReading(live.reading)
                        else endAuto('voice')
                    }
                    syncSpeaking()
                }),
            ]
            loaded = result
            return result
        })()
        loading.catch(() => { loading = null })
    }
    return loading
}

function showNotice(turn: string, key: NoticeKey, action: NoticeAction, voice?: string): void {
    setNotice(voice === undefined ? { turn, key, action } : { turn, key, action, voice })
}

/** The failures whose fix is in the voice settings; reading again cannot help them. */
const SETTINGS_FAILURES: ReadonlySet<FailureKey> = new Set<FailureKey>([
    'failVoiceMissing', 'failPrivate', 'failNoDeviceSpeech',
    'failServerPrivate', 'failServerUnreachable', 'failBrowserRoute', 'failRedirect',
])

function actionOfFailure(api: VoiceApi, key: FailureKey): NoticeAction {
    if (key === 'failLanguageData') return api.canOpenSpeechSettings() ? 'tts-settings' : null
    if (key === 'failVoiceNotHere') return 'choose-voice'
    return SETTINGS_FAILURES.has(key) ? 'settings' : 'retry'
}

function finish(api: VoiceApi, reading: ManualReading, turn: string, end: ReadingEnd): void {
    if (live === null || live.kind !== 'manual' || live.reading !== reading) return
    setLive(null)
    // A reading's end resets the UI only while the UI still shows that reading: a superseded reading ends after the newer start
    // already owns the UI, and resetting it then would tear down the bar and the status text the newer start keeps.
    if (readAloudUi.turn !== turn) return
    if (end.kind === 'stopped') {
        goIdle('stopped')
    } else if (end.kind === 'failed') {
        goIdle('')
        const key = api.failureCopy(end.failure)
        showNotice(turn, key, actionOfFailure(api, key), end.failure.voice)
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
        endAuto('replaced')
        setLive({ kind: 'manual', reading, source: result.source, turn, announced: reading.phase === 'playing' })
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
    const gen = manualGen
    const overtaken = (): boolean => gen !== manualGen
    const currentContext = (): ReadingContext => overtaken() ? OVERTAKEN : request.currentContext()
    const surface = shownSurface() ?? 'hybrid'
    takeFocusForStart(request.turn)
    setNotice(null)
    readAloudUi.info = null
    readAloudUi.turn = request.turn
    readAloudUi.phase = 'preparing'
    readAloudUi.status = 'preparing'
    try {
        const { api, lookup } = await load()
        if (overtaken() || !api.sameReadingContext(request.context, currentContext())) {
            settleStart(api, request.turn, { kind: 'dropped' })
            return
        }
        const result = await api.readAloudTurn(
            { assistantId: request.assistantId, content: request.content, context: request.context, surface },
            {
                inApp: isTauri,
                nodePage: isNodeServer,
                refresh: api.refreshVoiceSnapshot,
                snapshot: api.getVoiceSnapshot,
                lookup,
                currentContext,
            },
        )
        if (overtaken() && result.kind === 'reading') api.stopManualReading(result.reading)
        settleStart(api, request.turn, overtaken() ? { kind: 'dropped' } : result)
    } catch {
        showLiveReading()
        if (!overtaken()) showNotice(request.turn, 'failGeneric', 'retry')
    } finally {
        starting = false
    }
}

function stopManualOfPage(): void {
    manualGen++
    if (loaded !== null && live !== null && live.kind === 'manual') loaded.api.stopManualReading(live.reading)
}

/** Owner Stop: ends this page's reading only. */
export function stopOwnReading(): void {
    stopManualOfPage()
    endAuto('stop')
}

/**
 * The screen is left: ends this page's reading; an automatic one nothing was heard of is still read when the reply finishes.
 * While Quick Chat shows, or a move to the full chat is pending, the screen's end changes nothing.
 */
export function leaveReading(): void {
    if (attached['quick-chat'] > 0 || moving !== null) return
    stopManualOfPage()
    endAuto('leave')
}

/** Global Stop: the injected stop-everything function, then the reading ends stopped. */
export function stopAllReading(): void {
    manualGen++
    try {
        if (loaded !== null) loaded.api.stopAllSpeech(loaded.stopAll)
    } finally {
        endAuto('stop')
    }
}

/** A reading never moves to another conversation, assistant or mode. A no-op while nothing was read. */
export function watchReadingContext(now: ReadingContext): void {
    if (loaded !== null && live !== null && live.kind === 'manual') loaded.api.stopReadingIfContextChanged(now)
}

/** Whether a reply with an open session stays settled, so its final event reads nothing. */
function settles(cause: EndCause, heard: boolean): boolean {
    switch (cause) {
        case 'stop':
        case 'replaced':
        case 'outside':
            return true
        case 'leave':
        case 'hidden':
        case 'voice':
        case 'failure':
        case 'revision':
            return heard
        case 'ended':
        case 'cancel':
        case 'final':
        case 'closed':
            return false
    }
}

/**
 * Ends this page's automatic reading, pending or playing; a start still preparing is dropped when it resumes. Early work with
 * no session is always dropped: nothing of its reply is on the bar yet. A second cause finds no work and changes nothing.
 */
function endAuto(cause: EndCause, notice: HeldNotice | null = null): void {
    autoGen++
    const work = early
    // Taken off before the session stops: the stopped report arrives at once and is not one from outside.
    early = null
    // Every cause ends what a finished reply is owed; a settled one stays unless the reply itself is over.
    if (record !== null && (record.state !== 'settled' || cause === 'ended' || cause === 'cancel' || cause === 'closed')) record = null
    if (work !== null) {
        if (work.entry !== null && settles(cause, work.reader?.heard() ?? false)) record = { state: 'settled', turn: work.turn, notice }
        work.reader?.stop()
    }
    if (live === null || live.kind !== 'auto') return
    live.ended = true
    live.session?.stop()
}

/** Clears the record only while it is still the one the caller set. */
function release(mine: ReplyRecord | null): void {
    if (mine !== null && record === mine) record = null
}

function onAutoChange(api: VoiceApi, entry: AutoLive, snapshot: SpeechSessionSnapshot): void {
    if (live !== entry) return
    const isEarly = early !== null && early.entry === entry
    if (snapshot.state === 'running') {
        entry.phase = 'playing'
        readAloudUi.phase = 'playing'
        readAloudUi.status = 'reading'
    } else if (snapshot.state === 'done') {
        release(entry.record)
        setLive(null)
        goIdle('')
    } else if (snapshot.state === 'stopped') {
        release(entry.record)
        setLive(null)
        goIdle('stopped')
        if (isEarly) endAuto('outside')
    } else if (snapshot.state === 'failed') {
        release(entry.record)
        setLive(null)
        entry.ended = true
        // A hidden page is a stop, not a failure: the reading ends Stopped and leaves no notice.
        if (snapshot.failure?.kind === 'hidden') {
            goIdle('stopped')
            if (isEarly) endAuto('hidden')
            entry.session?.stop()
            return
        }
        goIdle('')
        const key = snapshot.failure !== undefined ? api.failureCopy(snapshot.failure) : 'failGeneric'
        // A notice needs the finished reply to sit under, so before the final event it is held.
        const voice = snapshot.failure?.voice
        if (isEarly) endAuto('failure', { key, action: actionOfFailure(api, key), voice })
        else showNotice(entry.turn, key, actionOfFailure(api, key), voice)
        // The player keeps a failed session pending; the stop releases it, and its later stopped snapshot is not ours any more.
        entry.session?.stop()
    }
}

/** Makes an automatic reading of `turn` the page's live one, before its session exists: it may report before its start returns. */
function takeOver(api: VoiceApi, source: ReadingSource, turn: string): AutoLive {
    if (live !== null && live.kind === 'manual') {
        const manual = live
        setLive(null)
        api.stopManualReading(manual.reading)
    }
    setNotice(null)
    readAloudUi.info = null
    const entry: AutoLive = { kind: 'auto', session: null, source, turn, phase: 'preparing', ended: false, audible: false, record: null }
    setLive(entry)
    readAloudUi.turn = turn
    readAloudUi.phase = 'preparing'
    readAloudUi.status = 'preparing'
    return entry
}

function onAutoAudible(entry: AutoLive, audible: boolean): void {
    entry.audible = audible
    if (live === entry) syncSpeaking()
}

function turnKey(owner: FinalReply['owner']): string {
    return `${owner.conversationId}:${owner.turnId}`
}

/**
 * Reads one finished reply, whose record is `mine`, at the level of `surface`. Never rejects. A failure before the opt-in is known (a load rejection, a throw inside
 * prepareAutoReading) is logged only; a failure after the reading was installed ends it and shows one notice.
 */
async function startAuto(event: FinalReply, surface: ReadingSurface, mine: ReplyRecord): Promise<void> {
    const gen = ++autoGen
    const turn = turnKey(event.owner)
    const stale = (): boolean => gen !== autoGen || !event.isCurrent()
    let entry: AutoLive | null = null
    try {
        const { api, lookup } = await load()
        if (stale()) {
            release(mine)
            return
        }
        const prepared = await api.prepareAutoReading(
            { assistantId: event.owner.assistantId, text: event.text, surface, isCurrent: () => !stale() },
            { inApp: isTauri, nodePage: isNodeServer, refresh: api.refreshVoiceSnapshot, snapshot: api.getVoiceSnapshot, lookup },
        )
        if (stale()) {
            release(mine)
            return
        }
        if (prepared.kind === 'ready') {
            const started = takeOver(api, prepared.source, turn)
            entry = started
            started.record = mine
            started.session = prepared.start({
                onChange: (snapshot) => onAutoChange(api, started, snapshot),
                onAudible: (audible) => onAutoAudible(started, audible),
            })
            if (started.ended) started.session.stop()
            return
        }
        release(mine)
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
        release(mine)
        if (entry !== null && live === entry) {
            setLive(null)
            entry.ended = true
            goIdle('')
            showNotice(entry.turn, 'failGeneric', 'retry')
            entry.session?.stop()
        }
    }
}

/**
 * Reads the announced reply while it is written, for the Streaming level. Never rejects. Anything that keeps it from
 * starting leaves the reply to the reading after it finishes, without a notice.
 */
async function startEarly(event: StreamingReply, surface: ReadingSurface): Promise<void> {
    endAuto('cancel')
    const turn = turnKey(event.owner)
    const work: Early = { turn, reader: null, entry: null, event }
    early = work
    const gen = autoGen
    const stale = (): boolean => gen !== autoGen || !event.isCurrent()
    try {
        const { api, lookup } = await load()
        if (stale()) return
        const prepared = await api.prepareEarlyReading(
            { assistantId: event.owner.assistantId, surface, isCurrent: () => !stale() },
            { inApp: isTauri, nodePage: isNodeServer, refresh: api.refreshVoiceSnapshot, snapshot: api.getVoiceSnapshot, lookup },
        )
        if (stale()) return
        if (prepared.kind !== 'ready') {
            early = null
            return
        }
        work.reader = api.startEarlyReader({
            read: event.read,
            requestsOf: prepared.requestsOf,
            open: (items) => {
                const entry = takeOver(api, prepared.source, turn)
                work.entry = entry
                try {
                    const session = prepared.open(items, {
                        onChange: (snapshot) => onAutoChange(api, entry, snapshot),
                        onAudible: (audible) => onAutoAudible(entry, audible),
                    })
                    entry.session = session
                    if (entry.ended) session.stop()
                    return session
                } catch (error) {
                    work.entry = null
                    if (live === entry) {
                        setLive(null)
                        entry.ended = true
                        goIdle('')
                    }
                    throw error
                }
            },
            report: (cause) => endEarlyRead(work, cause),
        })
    } catch (error) {
        console.error('Early reading could not start:', error)
        if (early === work) endAuto('failure')
    }
}

/** The reader ended itself. Before the final event the notice is held; after it the reading has its reply to sit under. */
function endEarlyRead(work: Early, cause: 'revision' | 'failure'): void {
    const notice: HeldNotice = { key: cause === 'revision' ? 'replyChanged' : 'failGeneric', action: 'retry' }
    if (early === work) {
        endAuto(cause, notice)
        return
    }
    const entry = work.entry
    if (entry === null || live !== entry) return
    release(entry.record)
    setLive(null)
    entry.ended = true
    goIdle('')
    showNotice(entry.turn, notice.key, notice.action)
    entry.session?.stop()
}

/**
 * The surface that shows the chat now, whose level decides what starts by itself; null in the tray, with no surface attached,
 * and while only a covered Hybrid screen is.
 */
function shownSurface(): ReadingSurface | null {
    if (inTray()) return null
    if (attached['quick-chat'] > 0) return 'quick-chat'
    if (moving !== null) return 'hybrid'
    return attached.hybrid > 0 && !covered ? 'hybrid' : null
}

/** The order of these checks is what keeps a dealt-with or quiet reply from being held or read. */
function onFinal(event: FinalReply): void {
    const turn = turnKey(event.owner)
    if (event.quiet) {
        if (early !== null) endAuto('closed')
        record = null
        return
    }
    if (record !== null && record.state === 'settled' && record.turn === turn) {
        const held = record.notice
        record = null
        if (held !== null) showNotice(turn, held.key, held.action, held.voice)
        return
    }
    const work = early
    if (work !== null && work.turn === turn && work.entry !== null && work.reader !== null) {
        // The hand-over: from here the work is an ordinary automatic reading, also for what `finish` reports.
        early = null
        if (live === work.entry) {
            record = { state: 'reading', turn, event }
            work.entry.record = record
        }
        work.reader.finish(event.text)
        return
    }
    const surface = shownSurface()
    endAuto('final')
    if (surface === null) {
        if (attached.hybrid > 0 && covered && !inTray()) record = { state: 'held', turn, event }
        return
    }
    const mine: ReplyRecord = { state: 'reading', turn, event }
    record = mine
    void startAuto(event, surface, mine)
}

/** The chat shows again: a held reply is judged like a new one, once, by the surface that shows now. */
function readHeld(): void {
    if (record === null || record.state !== 'held') return
    const surface = shownSurface()
    if (surface === null) return
    const { turn, event } = record
    if (!event.isCurrent()) {
        record = null
        return
    }
    const mine: ReplyRecord = { state: 'reading', turn, event }
    record = mine
    void startAuto(event, surface, mine)
}

/** A cover lets a heard reading go on. Anything unheard ends, and a finished reply being prepared waits for the return. */
function applyCover(): void {
    if (attached['quick-chat'] > 0 || moving !== null || inTray()) return
    if (live !== null && live.kind === 'auto' && (live.session?.begun() ?? 0) > 0) return
    const pending = record !== null && record.state === 'reading' ? record : null
    if (early === null && pending === null && (live === null || live.kind !== 'auto')) return
    endAuto('leave')
    if (pending !== null) record = { state: 'held', turn: pending.turn, event: pending.event }
}

/** Says whether Settings, Studio or the manager lies over the Hybrid screen. */
export function coverReading(value: boolean): void {
    if (covered === value) return
    covered = value
    if (value) {
        applyCover()
        return
    }
    checkArrival()
    readHeld()
}

function endMove(): void {
    if (moving === null) return
    const { timer, resolve } = moving
    clearTimeout(timer)
    moving = null
    resolve()
    unsubscribeIfUnused()
}

/** The move has arrived once Quick Chat is gone and the Hybrid screen is attached and not covered. */
function checkArrival(): void {
    if (attached['quick-chat'] === 0 && attached.hybrid > 0 && !covered) endMove()
}

function moveTimedOut(): void {
    const unused = attached.hybrid === 0 && attached['quick-chat'] === 0
    if (unused) {
        stopManualOfPage()
        endAuto('leave')
    }
    endMove()
    if (covered && attached.hybrid > 0) applyCover()
}

/**
 * Quick Chat calls this just before it opens the full chat, so that its own end is a move and not a close. The promise
 * resolves when the full chat shows, or after `MOVE_LIMIT_MS`, when a reading with no screen to show it on has ended.
 */
export function handOverReading(): Promise<void> {
    if (moving !== null) return moving.done
    let resolve: () => void = () => {}
    const done = new Promise<void>((ready) => { resolve = ready })
    moving = { done, resolve, timer: setTimeout(moveTimedOut, MOVE_LIMIT_MS) }
    return done
}

/** The window went to the tray: the sound stops, and the reply being made is not read later by itself. */
function onTray(hidden: boolean): void {
    if (!hidden) return
    quietReply()
    stopManualOfPage()
    endAuto('closed')
}

function onFinalReply(event: FinalReplyEvent): void {
    switch (event.kind) {
        case 'cancel':
            endAuto('cancel')
            return
        case 'streaming': {
            const surface = shownSurface()
            if (!event.quiet && surface !== null) void startEarly(event, surface)
            return
        }
        case 'ended': {
            const turn = turnKey(event.owner)
            if (early?.turn === turn || record?.turn === turn) endAuto('ended')
            return
        }
        case 'final':
            onFinal(event)
            return
        default: {
            const unhandled: never = event
            return unhandled
        }
    }
}

function unsubscribeIfUnused(): void {
    if (attached.hybrid > 0 || attached['quick-chat'] > 0 || moving !== null || unsubscribeFinal === null) return
    unsubscribeFinal()
    unsubscribeFinal = null
}

/**
 * Quick Chat now shows the chat. A held reply is read by its level, and early work that has no session yet is judged again
 * by it; a session that exists goes on.
 */
function quickChatShows(): void {
    endMove()
    if (inTray()) return
    readHeld()
    if (early !== null && early.entry === null) void startEarly(early.event, 'quick-chat')
}

export interface AttachOptions {
    /** The surface that attaches. */
    surface?: ReadingSurface
    /** Marks the reply being prepared or written as not to be read by itself. */
    quiet?: () => void
}

/**
 * Attaches a surface that shows the chat and listens for the replies; `subscribe` is injected so this module's graph never holds
 * the conversation module. Attachments are counted per surface: the registration is shared and removed with the last detach.
 * The returned detach is once-only. A Hybrid screen's detach ends this page's automatic reading unless Quick Chat shows or a
 * move is pending; Quick Chat's ends the reading and marks the reply quiet, unless it is moving to the full chat.
 */
export function attachAutoReading(subscribe: (listener: (event: FinalReplyEvent) => void) => () => void, options: AttachOptions = {}): () => void {
    const { surface = 'hybrid', quiet } = options
    // Called from a component's effect, which must not run again for what is read here.
    untrack(() => {
        if (quiet !== undefined) quietReply = quiet
        attached[surface]++
        if (unsubscribeFinal === null) unsubscribeFinal = subscribe(onFinalReply)
        // Kept for the page's life: a reading behind another screen, or a held reply, must still end in the tray.
        if (unsubscribeTray === null) unsubscribeTray = onTrayChange(onTray)
        if (surface === 'hybrid') checkArrival()
        else if (attached['quick-chat'] === 1) quickChatShows()
    })
    let detached = false
    return () => {
        if (detached) return
        detached = true
        attached[surface]--
        if (surface === 'quick-chat') {
            if (attached['quick-chat'] === 0) {
                if (moving !== null) {
                    checkArrival()
                } else {
                    quietReply()
                    stopManualOfPage()
                    endAuto('closed')
                }
            }
        } else if (attached['quick-chat'] === 0 && moving === null) {
            endAuto('leave')
        }
        unsubscribeIfUnused()
    }
}

export function resetReadAloudForTests(): void {
    endAuto('cancel')
    early = null
    record = null
    if (moving !== null) clearTimeout(moving.timer)
    moving = null
    covered = false
    quietReply = () => {}
    if (unsubscribeFinal !== null) unsubscribeFinal()
    unsubscribeFinal = null
    if (unsubscribeTray !== null) unsubscribeTray()
    unsubscribeTray = null
    attached = { hybrid: 0, 'quick-chat': 0 }
    autoGen = 0
    manualGen = 0
    for (const unsubscribe of unsubscribers) unsubscribe()
    unsubscribers = []
    loaded = null
    loading = null
    live = null
    starting = false
    readAloudUi.speaking = null
    readAloudUi.turn = null
    readAloudUi.phase = 'idle'
    readAloudUi.status = ''
    readAloudUi.notice = null
    readAloudUi.info = null
    readAloudUi.pick = null
}
