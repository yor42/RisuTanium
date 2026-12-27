import { DBState } from 'src/ts/stores.svelte'
import { transportKind } from 'src/ts/storage/tauriByteTransport'
import { postToast, type PlainToastInit } from 'src/ts/toast/toastHost.svelte'
import {
    clockChangedSummary, clockChangedText, noticeName, outcomeHeadlineFor, outcomesNotKeptText, outcomesSummary, prepareGroupOf, prepareRefusedSummary,
    prepareRefusedText,
} from './runCopy'
import type { ScheduleOutcomeReport } from './scheduleLedger'
import { readSchedules } from './scheduleList'
import { onScheduleRunEvent, type ScheduleRunEvent } from './scheduleRunEvents'
import { runToolsOf } from './scheduleRunRule'

/**
 * The app's one listener for what scheduled runs could not do: an outcome that failed, was skipped or was missed, a run the
 * device refused to prepare, and a clock set back. Installed once per page life from `App.svelte`, so it takes the events (and
 * the replay of reports that found no listener) whatever page is open. It takes nothing else: sync, probe, intake and
 * runner-status events are ignored.
 *
 * Notices are held in memory while the page is hidden and posted after it is visible again; a timer that fires while hidden
 * posts nothing and leaves them held. A notice the listener took is posted at most once. A page killed while hidden loses the
 * toast only: the row's last-outcome line remains.
 *
 * An outcome toast is `info` and ends on its own. The one exception stays until it is closed, as `warning`: on the desktop app a
 * failed run of an item marked `tools`, so a run that fell due while the person was away is still there when they look.
 *
 * Held notices are bounded: per bucket (outcomes, refusals, clock) a count and at most two items, since three or more are
 * posted as one summary that needs only the count. What a failed tools run changed with Undo still available is listed by the
 * carrier itself, at report time, in the held-runs notice (one task toast that stays; the carrier answers null), so a hidden page
 * holds nothing for it. Only the plain warnings of a failed tools run ("may have changed files", "Undo is no longer available")
 * come back as posting closures: at most CHANGES_MAX are kept (the oldest dropped), and they post after the three buckets, once,
 * only while the page is visible. The servers of a run that could send no record are held the same way by their own reader.
 * Imports stay clear of the runner, its boot and the run commands.
 */

const DEBOUNCE_MS = 400
const CAP_MS = 2000
const SUMMARY_FROM = 3
const KEPT_ITEMS = 2
const CHANGES_MAX = 8

type Item = { text: string, sub: string | null, stays: boolean }
/** `stays`: at least one of the counted notices would not end on its own. */
type Bucket = { count: number, items: Item[], stays: boolean }
type Buckets = { outcome: Bucket, refusal: Bucket, clock: Bucket }

export type RunNoticeDeps = {
    post: (init: PlainToastInit) => void
    visible: () => boolean
    /** Calls `cb` on every change of the page's visibility; returns the remover. */
    onVisible: (cb: () => void) => () => void
    /** Runs `fn` once after `ms`; returns the canceller. */
    after: (ms: number, fn: () => void) => () => void
    /** The name a notice gives a run, or null when it has none. Never needs to guard against its own throw. */
    nameOf: (id: string) => string | null
    /** What a failed outcome left changed: a closure that posts a plain warning, or null (nothing left, or already listed in the held-runs notice). Loads its module on demand. */
    changesOf: (report: ScheduleOutcomeReport) => Promise<(() => void) | null>
    /** Lists, in the held-servers notice, what a run that could send no record was let through to. Loads its module on demand. */
    serversOf: (report: ScheduleOutcomeReport) => Promise<void>
    /** Whether the toast of this outcome stays until it is closed; asked before the notice is held. */
    staysOf?: (report: ScheduleOutcomeReport) => boolean
}

/** On the desktop app, a failed outcome of an item marked `tools`. */
function defaultStaysOf(report: ScheduleOutcomeReport): boolean {
    try {
        if (report.state !== 'failed' || transportKind() !== 'desktop') {
            return false
        }
        const list = readSchedules(DBState.db.utilitySchedules)
        return list.kind === 'list' && list.items.some((view) => view.status !== 'unreadable' && view.envelope.id === report.id && runToolsOf(view.raw))
    } catch {
        // A store without a database yet knows of no tools item.
        return false
    }
}

function defaultNameOf(id: string): string | null {
    try {
        const list = readSchedules(DBState.db.utilitySchedules)
        if (list.kind !== 'list') {
            return null
        }
        for (const view of list.items) {
            if (view.status !== 'unreadable' && view.envelope.id === id) {
                const name = noticeName(view.envelope.text ?? '')
                return name === '' ? null : name
            }
        }
        return null
    } catch {
        // A store without a database yet has no names to give.
        return null
    }
}

const DEFAULT_DEPS: RunNoticeDeps = {
    post: (init) => { postToast(init) },
    visible: () => document.visibilityState === 'visible',
    onVisible: (cb) => {
        document.addEventListener('visibilitychange', cb)
        return () => { document.removeEventListener('visibilitychange', cb) }
    },
    after: (ms, fn) => {
        const handle = setTimeout(fn, ms)
        return () => { clearTimeout(handle) }
    },
    nameOf: defaultNameOf,
    changesOf: (report) => import('./scheduleToolReport').then((module) => module.reportRunChanges(report)),
    serversOf: (report) => import('./scheduleToolReport').then((module) => module.reportRunServers(report)),
    staysOf: defaultStaysOf,
}

const emptyBucket = (): Bucket => ({ count: 0, items: [], stays: false })
const emptyBuckets = (): Buckets => ({ outcome: emptyBucket(), refusal: emptyBucket(), clock: emptyBucket() })

let installed: (() => void) | null = null

/** Installs the listener once; a second call returns the first uninstaller and changes nothing. */
export function installRunNotices(overrides: Partial<RunNoticeDeps> = {}): () => void {
    if (installed !== null) {
        return installed
    }
    const deps: RunNoticeDeps = { ...DEFAULT_DEPS, ...overrides }
    let held = emptyBuckets()
    let changes: Array<() => void> = []
    let cancelDebounce: (() => void) | null = null
    let cancelCap: (() => void) | null = null

    const isHeld = (): boolean => held.outcome.count + held.refusal.count + held.clock.count + changes.length > 0

    function cancelTimers(): void {
        cancelDebounce?.()
        cancelCap?.()
        cancelDebounce = null
        cancelCap = null
    }

    function safePost(init: PlainToastInit): void {
        try {
            deps.post(init)
        } catch (error) {
            console.error('Schedules: A scheduled-run notice could not be shown:', error)
        }
    }

    function postBucket(bucket: Bucket, summary: (count: number) => string): void {
        if (bucket.count >= SUMMARY_FROM) {
            safePost({ kind: bucket.stays ? 'warning' : 'info', text: summary(bucket.count) })
            return
        }
        for (const item of bucket.items) {
            const kind = item.stays ? 'warning' : 'info'
            safePost(item.sub === null ? { kind, text: item.text } : { kind, text: item.text, sub: item.sub })
        }
    }

    function flush(): void {
        cancelTimers()
        if (!deps.visible()) {
            return
        }
        // Taken out before anything is posted, so a throwing post can never make a later flush post the same notice again.
        const taken = held
        held = emptyBuckets()
        postBucket(taken.outcome, outcomesSummary)
        postBucket(taken.refusal, prepareRefusedSummary)
        postBucket(taken.clock, clockChangedSummary)
        const takenChanges = changes
        changes = []
        for (const post of takenChanges) {
            try {
                post()
            } catch (error) {
                console.error('Schedules: A scheduled-run notice could not be shown:', error)
            }
        }
    }

    function schedule(): void {
        if (!deps.visible()) {
            return
        }
        cancelDebounce?.()
        cancelDebounce = deps.after(DEBOUNCE_MS, flush)
        if (cancelCap === null) {
            cancelCap = deps.after(CAP_MS, flush)
        }
    }

    function nameOf(id: string): string | null {
        try {
            return deps.nameOf(id)
        } catch {
            return null
        }
    }

    function staysOf(report: ScheduleOutcomeReport): boolean {
        try {
            return deps.staysOf?.(report) === true
        } catch {
            return false
        }
    }

    function hold(bucket: Bucket, text: string, id: string, stays = false): void {
        bucket.count += 1
        bucket.stays ||= stays
        if (bucket.items.length < KEPT_ITEMS) {
            bucket.items.push({ text, sub: nameOf(id), stays })
        }
    }

    function holdChange(post: (() => void) | null): void {
        if (post === null) {
            return
        }
        changes.push(post)
        if (changes.length > CHANGES_MAX) {
            changes.shift()
        }
        schedule()
    }

    function take(event: ScheduleRunEvent): void {
        switch (event.kind) {
            case 'outcome': {
                const { state, reason, id } = event.report
                if (state !== 'failed' && state !== 'skipped' && state !== 'missed') {
                    return
                }
                // What a failed tools run changed is reported whatever ended it, the person's Stop included.
                if (state === 'failed') {
                    void Promise.resolve()
                        .then(() => deps.changesOf(event.report))
                        .then(holdChange)
                        .catch((error: unknown) => { console.error('Schedules: A scheduled-run change report failed:', error) })
                }
                // Only these two ends can leave a run without any record of its servers.
                if (state === 'failed' && (reason === 'interrupted' || reason === 'not-delivered')) {
                    void Promise.resolve()
                        .then(() => deps.serversOf(event.report))
                        .catch((error: unknown) => { console.error('Schedules: A scheduled-run server report failed:', error) })
                }
                // A run the person stopped (or deleted while it ran) needs no word, and neither does one that stopped to ask:
                // the question is shown on its own.
                if (state === 'failed' && (reason === 'stopped' || reason === 'paused')) {
                    return
                }
                hold(held.outcome, outcomeHeadlineFor(state, reason), id, staysOf(event.report))
                break
            }
            case 'prepare-refused': {
                const group = prepareGroupOf(event.reason)
                if (group === 'none') {
                    return
                }
                hold(held.refusal, prepareRefusedText(group), event.id)
                break
            }
            case 'outcomes-not-kept':
                if (event.count < 1) {
                    return
                }
                hold(held.outcome, outcomesNotKeptText(event.count), event.id)
                break
            case 'clock-changed':
                hold(held.clock, clockChangedText(), event.id)
                break
            default:
                return
        }
        schedule()
    }

    const stopEvents = onScheduleRunEvent(take)
    const stopVisible = deps.onVisible(() => {
        if (isHeld()) {
            schedule()
        }
    })

    installed = () => {
        stopEvents()
        stopVisible()
        cancelTimers()
        held = emptyBuckets()
        changes = []
        installed = null
    }
    return installed
}

/** Removes the listener and forgets every held notice between tests. */
export function resetRunNoticesForTests(): void {
    installed?.()
}
