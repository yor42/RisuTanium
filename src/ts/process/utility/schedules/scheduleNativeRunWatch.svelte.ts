import { peekNativeSyncState, schedLiveRuns, type SchedAnswer } from 'src/ts/android/schedHost'
import { restoreInProgress } from '../../../drive/restoreInProgress'
import { DBState } from '../../../stores.svelte'
import { utilityConversation } from '../utilityConversation.svelte'
import { liveUtilityConversationIds, onUtilityRunEnded } from '../utilityRuns.svelte'
import { consumeIntakeBusy, intakeBusyPending, onHostHidden, onHostVisible, runIntake } from './scheduleHostLifecycle'
import { readSchedules, runIdsOf } from './scheduleList'
import { scheduleStateSealed } from './scheduleState'

/**
 * The page's view of the scheduled runs the host is writing. The page cannot see a native job run, and nothing else runs the
 * intake when such a run ends while the page stays visible, so this asks the host which runs are live and acts on the change.
 *
 * - `shownIds`: the live ids whose run item writes into the followed conversation, for the screen's "being written" line.
 * - `run-ended` intake: asked when an id that was live is no longer live, when the first answer of a session finds nothing live
 *   while run items exist (a run may have ended while the page was away), and when a reply held for a busy conversation can be
 *   retried because the page's own runs ended.
 *
 * A session starts with the watcher, a visible event and a change of the followed conversation, and ends on hide. Each start and
 * stop bumps the generation: an answer that returns after the generation moved on is dropped, and so is one that returns into a
 * hidden, sealed or restoring page. At most one call is in flight. Polling runs only while the page is visible, the host probe is
 * `open`, the database has run items, and something is being watched; otherwise nothing is asked and `shownIds` is empty.
 * Only reads the host; it never writes.
 */

const POLL_MS = 2000

export const nativeRunWatch = $state<{ shownIds: string[] }>({ shownIds: [] })

let stops: Array<() => void> = []
let generation = 0
let followed: string | null = null
let sessionFollowed: string | null = null
let followQueued = false
let timer: ReturnType<typeof setTimeout> | null = null
let inFlight = false
let firstAskPending = false
/** The ids the last applied answer named live, or 'unknown' when no answer of this session was applied. */
let lastLive: ReadonlySet<string> | 'unknown' = 'unknown'

function pageVisible(): boolean {
    return typeof document === 'undefined' || document.visibilityState !== 'hidden'
}

function probeOpen(): boolean {
    return peekNativeSyncState() === 'open'
}

function pageGatesOpen(): boolean {
    return pageVisible() && probeOpen() && !scheduleStateSealed() && !restoreInProgress()
}

/** The conversation each run item of the database writes into. */
function runTargets(): Map<string, string> {
    const targets = new Map<string, string>()
    const list = readSchedules(DBState.db?.utilitySchedules)
    if (list.kind !== 'list') {
        return targets
    }
    for (const view of list.items) {
        if (view.status === 'unreadable' || view.envelope.action !== 'run') {
            continue
        }
        const target = view.raw.target
        if (typeof target === 'object' && target !== null && !Array.isArray(target) && typeof target.conversationId === 'string') {
            targets.set(view.envelope.id, target.conversationId)
        }
    }
    return targets
}

function busyNow(): boolean {
    return liveUtilityConversationIds().length > 0 || utilityConversation.preparing || utilityConversation.runId !== null
}

function clearTimer(): void {
    if (timer !== null) {
        clearTimeout(timer)
        timer = null
    }
}

function emptyView(): void {
    if (nativeRunWatch.shownIds.length > 0) {
        nativeRunWatch.shownIds = []
    }
}

/** Retries the intake once for replies held for a busy conversation, when nothing of the page is busy any more. */
function retryBusy(): void {
    if (!intakeBusyPending() || !pageVisible() || !probeOpen() || busyNow()) {
        return
    }
    // Consumed first: the retry's own count sets the flag again when a hold remains, so a pass that finds nothing cannot loop.
    consumeIntakeBusy()
    void runIntake('run-ended')
}

function watching(runItems: Map<string, string>): boolean {
    if (firstAskPending || intakeBusyPending()) {
        return true
    }
    if (lastLive !== 'unknown' && lastLive.size > 0) {
        return true
    }
    return followed !== null && [...runItems.values()].includes(followed)
}

function schedule(delay: number): void {
    clearTimer()
    timer = setTimeout(() => {
        timer = null
        void tick()
    }, delay)
}

function stopChain(): void {
    clearTimer()
    lastLive = 'unknown'
    emptyView()
}

function applyAnswer(answer: SchedAnswer<string[]>): void {
    if (answer.kind !== 'ok') {
        lastLive = 'unknown'
        emptyView()
        return
    }
    firstAskPending = false
    const live = new Set(answer.value)
    const runItems = runTargets()
    let ended = false
    if (lastLive === 'unknown') {
        ended = live.size === 0 && runItems.size > 0
    } else {
        ended = [...lastLive].some((id) => !live.has(id))
    }
    lastLive = live
    const shown = [...live].filter((id) => followed !== null && runItems.get(id) === followed)
    nativeRunWatch.shownIds = shown
    if (ended) {
        void runIntake('run-ended')
    }
}

async function tick(): Promise<void> {
    if (inFlight) {
        return
    }
    const runItems = runTargets()
    if (!pageGatesOpen() || runIdsOf(DBState.db).size === 0 || !watching(runItems)) {
        stopChain()
        return
    }
    retryBusy()
    const asked = generation
    inFlight = true
    let answer: SchedAnswer<string[]>
    try {
        answer = await schedLiveRuns()
    } catch {
        answer = { kind: 'lost' }
    } finally {
        inFlight = false
    }
    if (asked !== generation) {
        // A session started during the call sent nothing; its first ask follows now.
        emptyView()
        if (stops.length > 0) {
            schedule(0)
        }
        return
    }
    if (!pageGatesOpen()) {
        stopChain()
        return
    }
    applyAnswer(answer)
    schedule(POLL_MS)
}

function startSession(): void {
    generation += 1
    lastLive = 'unknown'
    firstAskPending = true
    sessionFollowed = followed
    emptyView()
    schedule(0)
}

function endSession(): void {
    generation += 1
    firstAskPending = false
    stopChain()
}

/**
 * Follows the runs that write into `conversationId` (null for none). Calls in one task coalesce: a session starts only when the
 * followed id differs from the running session's.
 */
export function followNativeRuns(conversationId: string | null): void {
    followed = conversationId
    if (followQueued) {
        return
    }
    followQueued = true
    queueMicrotask(() => {
        followQueued = false
        if (stops.length > 0 && followed !== sessionFollowed) {
            startSession()
        }
    })
}

/** Starts the watcher, once; the open boot calls it after the intake is registered. */
export function startNativeRunWatch(): void {
    if (stops.length > 0) {
        return
    }
    stops = [
        onHostVisible(startSession),
        onHostHidden(endSession),
        onUtilityRunEnded(retryBusy),
    ]
    if (pageVisible()) {
        startSession()
    }
}

/** Forgets the subscriptions, the timer and the state between tests. */
export function resetNativeRunWatchForTests(): void {
    for (const stop of stops) {
        stop()
    }
    stops = []
    clearTimer()
    generation += 1
    followed = null
    sessionFollowed = null
    followQueued = false
    inFlight = false
    firstAskPending = false
    lastLive = 'unknown'
    nativeRunWatch.shownIds = []
}
