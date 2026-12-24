import { noteNodeStateRevision } from './nodeStateRevision'
import { listNotices, removeShownNotices, type NoticeListing, type NoticeShown } from './scheduleNotices'
import { emitScheduleRunEvent, requestReportDrain, showReport } from './scheduleRunEvents'
import { updateScheduleState } from './scheduleState'
import type { NodePoll } from './scheduleStateNode'

/**
 * The Node page's viewer of the server-owned notices (outcomes and clock changes a page could not show itself). Loaded only by
 * the boot of a Node page, which gives it no claim port and no runner.
 *
 * The poll asks the server for the doc revision every `POLL_MS` while the page is visible, and never while it is hidden: the
 * timer is cancelled on hide and a poll runs at once on show. An unchanged revision (`same`) drains nothing; a new one is
 * remembered and asks for a report drain. A failed poll waits for the next tick.
 *
 * The notice drain lists the notices, shows every item this page life has not shown, and then removes exactly the shown keys and
 * subtracts the shown `more` in one compare-and-set step, so an item or a count another page added in between stays. An item
 * is shown once per page life even when its removal failed (the next drain removes it without showing it again), and an item no
 * listener took stays stored and unshown. A second page removing an item this page already removed finds nothing to remove.
 */

const POLL_MS = 5000

export type NoticePoll = NodePoll

export interface NoticeViewerDeps {
    visible: () => boolean
    /** Calls `cb` on every change of the page's visibility; returns the remover. */
    onVisible: (cb: () => void) => () => void
    /** Runs `fn` once after `ms`; returns the canceller. */
    after: (ms: number, fn: () => void) => () => void
    /** Asks the server whether the doc moved past `since` (null: no revision known yet). Never rejects. */
    poll: (since: number | null) => Promise<NoticePoll>
    /** Called (not awaited) after the viewer saw a new revision, before its drain; the Node page runs its intake and dropped drain here. */
    onRevision?: () => void
}

const DEFAULT_DEPS: NoticeViewerDeps = {
    visible: () => document.visibilityState === 'visible',
    onVisible: (cb) => {
        document.addEventListener('visibilitychange', cb)
        return () => { document.removeEventListener('visibilitychange', cb) }
    },
    after: (ms, fn) => {
        const handle = setTimeout(fn, ms)
        return () => { clearTimeout(handle) }
    },
    poll: async (since) => await (await import('./scheduleStateNode')).pollNodeState(since),
}

const shownKeys = new Set<string>()
/** The `more` count of each id this page life showed and has not yet removed. */
const shownMore = new Map<string, number>()

const keyOf = (id: string, key: string): string => JSON.stringify([id, key])

/** Shows what this page life has not shown; true for an item that needs removal (shown now or earlier, or nobody's to tell). */
function showItem(listing: NoticeListing, item: NoticeListing['items'][number]): boolean {
    const mark = keyOf(listing.id, item.key)
    if (shownKeys.has(mark)) {
        return true
    }
    if (item.kind === 'report') {
        const answer = showReport(item.report)
        if (answer === 'not-taken') {
            return false
        }
    } else if (!emitScheduleRunEvent({ kind: 'clock-changed', id: item.id, slotAt: item.slotAt })) {
        return false
    }
    shownKeys.add(mark)
    return true
}

/** One notice drain; never rejects. A refused read or removal leaves every notice stored. */
export async function drainNotices(): Promise<void> {
    const refusals = { sealed: null, unsupported: null, unreadable: null, failed: null }
    const listed = await updateScheduleState<NoticeListing[] | null>((view) => ({ next: null, result: listNotices(view) }), refusals)
    if (listed === null || listed.length === 0) {
        return
    }
    const shown: NoticeShown[] = []
    for (const listing of listed) {
        const keys: string[] = []
        for (const item of listing.items) {
            if (showItem(listing, item)) {
                keys.push(item.key)
            }
        }
        const fresh = listing.more - (shownMore.get(listing.id) ?? 0)
        if (fresh > 0 && emitScheduleRunEvent({ kind: 'outcomes-not-kept', id: listing.id, count: fresh })) {
            shownMore.set(listing.id, listing.more)
        }
        const more = shownMore.get(listing.id) ?? 0
        if (keys.length > 0 || more > 0) {
            shown.push({ id: listing.id, keys, more })
        }
    }
    if (shown.length === 0) {
        return
    }
    const removed = await updateScheduleState<'removed' | 'kept'>((view) => {
        const before = JSON.stringify(view.notices ?? null)
        removeShownNotices(view, shown)
        return { next: JSON.stringify(view.notices ?? null) === before ? null : view, result: 'removed' }
    }, { sealed: 'kept', unsupported: 'kept', unreadable: 'kept', failed: 'kept' })
    if (removed === 'removed') {
        for (const part of shown) {
            shownMore.set(part.id, Math.max(0, (shownMore.get(part.id) ?? 0) - part.more))
        }
    }
}

/**
 * Starts the poll; the first poll runs at once when the page is visible. Returns the stopper, which cancels the timer and the
 * visibility listener.
 */
export function startNoticeViewer(overrides: Partial<NoticeViewerDeps> = {}): () => void {
    const deps: NoticeViewerDeps = { ...DEFAULT_DEPS, ...overrides }
    let cancelTimer: (() => void) | null = null
    let stopped = false
    let polling = false
    let lastRev: number | null = null

    function clearTimer(): void {
        cancelTimer?.()
        cancelTimer = null
    }

    function arm(): void {
        if (stopped || cancelTimer !== null || !deps.visible()) {
            return
        }
        cancelTimer = deps.after(POLL_MS, () => {
            cancelTimer = null
            void tick()
        })
    }

    async function tick(): Promise<void> {
        if (stopped || polling || !deps.visible()) {
            return
        }
        polling = true
        try {
            const answer = await deps.poll(lastRev)
            // A poll answered after the page was hidden is not acted on: the revision stays unseen, so the next visible poll drains it.
            if (!stopped && deps.visible() && answer.kind === 'changed') {
                lastRev = answer.rev
                noteNodeStateRevision()
                try {
                    deps.onRevision?.()
                } catch (error) {
                    console.error('Schedules: The revision hook failed:', error)
                }
                await requestReportDrain(null)
            }
        } finally {
            polling = false
            arm()
        }
    }

    const stopVisible = deps.onVisible(() => {
        clearTimer()
        if (deps.visible()) {
            void tick()
        }
    })
    void tick()

    return () => {
        stopped = true
        clearTimer()
        stopVisible()
    }
}

/** Forgets what this page life showed between tests. */
export function resetNoticeViewerForTests(): void {
    shownKeys.clear()
    shownMore.clear()
}
