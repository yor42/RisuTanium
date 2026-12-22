import { peekNativeSyncState, rearmNow, setBusyConversations } from 'src/ts/android/schedHost'
import { liveUtilityConversationIds, onUtilityRunEnded, onUtilityRunStarted } from '../utilityRuns.svelte'

/**
 * The page's side of the host lifecycle for scheduled runs, one hub so later stages hang their work on it without importing
 * each other. It imports nothing from the content reconcile or the intake: both register here.
 *
 * - Hidden: the hidden subscribers run (not awaited), then the host is asked to re-arm its alarm and job.
 * - Visible: the visible subscribers run, then the intake runs.
 * - Busy: the conversations with a live Utility run are pushed to the host when a run starts or ends.
 *
 * The hub reacts only while the host probe answered `open`: before the flip, and on a page without the channel, it sends nothing
 * and starts nothing, whatever it was started with.
 */

export type IntakeTrigger = 'boot' | 'visible' | 'export' | 'report' | 'run-ended'
/**
 * What one finished pass found outside the database, in three disjoint sets: replies refused before any write (`held`), occurrences
 * whose record is still being written or not yet settled (`deferred`), and records the page cannot read, strays included
 * (`unreadable`). `busy` is present only when non-zero: the holds of `held` that waited for a conversation with a run of its own.
 */
export interface IntakeCount { held: number, deferred: number, unreadable: number, busy?: number }
/** Settles with the final pass's count, or null when that pass could not list the host. */
export type IntakeStart = (trigger: IntakeTrigger) => Promise<IntakeCount | null>

const visibleSubscribers = new Set<() => void>()
const hiddenSubscribers = new Set<() => void>()
let intake: IntakeStart | null = null
let stops: Array<() => void> = []
let busyPending = false

/** Whether the last finished pass left a reply held for a busy conversation. A pass that could not list the host leaves it as it was. */
export function intakeBusyPending(): boolean {
    return busyPending
}

/** Clears the busy flag; the retry calls it first, and the retry's own pass count sets it again when a hold remains. */
export function consumeIntakeBusy(): void {
    busyPending = false
}

function noteCount(count: IntakeCount | null): void {
    if (count !== null) {
        busyPending = (count.busy ?? 0) > 0
    }
}

function probeOpen(): boolean {
    return peekNativeSyncState() === 'open'
}

function callAll(subscribers: Set<() => void>, what: string): void {
    for (const subscriber of [...subscribers]) {
        try {
            subscriber()
        } catch (error) {
            console.error(`Schedules: A ${what} subscriber failed:`, error)
        }
    }
}

/** Calls `fn` whenever the page becomes visible with the probe open. Returns its unsubscribe. */
export function onHostVisible(fn: () => void): () => void {
    visibleSubscribers.add(fn)
    return () => {
        visibleSubscribers.delete(fn)
    }
}

/** Calls `fn` (not awaited) whenever the page becomes hidden with the probe open. Returns its unsubscribe. */
export function onHostHidden(fn: () => void): () => void {
    hiddenSubscribers.add(fn)
    return () => {
        hiddenSubscribers.delete(fn)
    }
}

/** Registers the intake's start. With none registered `runIntake` settles at once. */
export function registerIntake(start: IntakeStart | null): void {
    intake = start
    intakeDecided = start === null ? 'absent' : 'registered'
}

export type IntakeStatus = 'registered' | 'absent' | 'pending' | 'undecided'
let intakeDecided: IntakeStatus = 'undecided'

/** A Node page's boot calls this before it asks the server for its capabilities, so a reader waits instead of reading 'absent'. A page whose boot never asks stays `undecided`. */
export function markIntakePending(): void {
    intakeDecided = 'pending'
}

/** The boot's capabilities read failed: nothing is known, so a reader asks for itself instead of reading `absent`. */
export function markIntakeUndecided(): void {
    intakeDecided = 'undecided'
}

/** The boot found no outbox on the server: no intake will ever be registered on this page life. */
export function markIntakeAbsent(): void {
    intakeDecided = 'absent'
}

/** Whether an intake is registered, will never be (`absent`), or the boot has not decided yet (`pending`, or `undecided` before any boot asked). */
export function intakeStatus(): IntakeStatus {
    return intakeDecided
}

/** Runs the registered intake once and settles when its pass ends; a rejection is logged and counts as settled. */
export async function runIntake(trigger: IntakeTrigger): Promise<void> {
    if (intake === null) {
        return
    }
    try {
        noteCount(await intake(trigger))
    } catch (error) {
        console.error('Schedules: The intake pass failed:', error)
    }
}

/**
 * Runs the registered intake once and settles with its final pass's count: `'unregistered'` with no intake, null when the pass
 * could not list the host or rejected (logged). A caller reads neither of the last two as "nothing is held".
 */
export async function runIntakeForCount(trigger: IntakeTrigger): Promise<IntakeCount | null | 'unregistered'> {
    if (intake === null) {
        return 'unregistered'
    }
    try {
        const count = await intake(trigger)
        noteCount(count)
        return count
    } catch (error) {
        console.error('Schedules: The intake pass failed:', error)
        return null
    }
}

function pushBusy(): void {
    if (probeOpen()) {
        setBusyConversations(liveUtilityConversationIds())
    }
}

function onVisibility(): void {
    if (!probeOpen()) {
        return
    }
    if (document.visibilityState === 'hidden') {
        callAll(hiddenSubscribers, 'hide')
        rearmNow()
        return
    }
    callAll(visibleSubscribers, 'visible')
    void runIntake('visible')
}

/** Starts listening, once; the boot calls it on the open path only. The first busy set is pushed at once. */
export function startHostLifecycle(): void {
    if (stops.length > 0) {
        return
    }
    document.addEventListener('visibilitychange', onVisibility)
    stops = [
        () => document.removeEventListener('visibilitychange', onVisibility),
        onUtilityRunStarted(pushBusy),
        onUtilityRunEnded(pushBusy),
    ]
    pushBusy()
}

/** Forgets the listeners, subscribers and the intake between tests. */
export function resetHostLifecycleForTests(): void {
    for (const stop of stops) {
        stop()
    }
    stops = []
    visibleSubscribers.clear()
    hiddenSubscribers.clear()
    intake = null
    intakeDecided = 'undecided'
    busyPending = false
}
