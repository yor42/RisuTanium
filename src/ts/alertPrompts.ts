import { get, writable, type Readable } from 'svelte/store'
import type { alertData } from './alert'
import { coversPage, escapeActionFor } from './alertEscape'
import { alertStore } from './stores.svelte'
import { taskShown } from './alertTask.svelte'

/**
 * The `msg` written by the stale-account notice's own OK button
 * (`AlertComp.svelte`) once the user acknowledges it -- the only value that
 * resolves `alertStaleAccountNotice()`'s wait. Defined here, in the light
 * module, so `alertPrompts.ts` never value-imports `alert.ts`; `alert.ts`
 * re-exports it under the same name.
 */
export const STALE_ACCOUNT_NOTICE_ACK = 'stale-account-notice-acknowledged'

/**
 * Prompts: the alerts whose caller waits for an answer. A prompt takes only its
 * own answer, never the close of another alert that covered it and never
 * another prompt's answer.
 *
 * `alertStore` keeps holding what is on screen. This module watches it and
 * keeps, beside it, the prompt that is current (shown, or covered by another
 * alert) and the prompts queued behind it in the order they were asked.
 * Nothing here touches `alertStore` at import: it is read or watched only when
 * a prompt is asked for or a caller asks about, or subscribes to, prompt state.
 *
 * The module also keeps the notice lane (`queueNotice`, `queueErrorNotice`): entries shown one at a
 * time, each staying current until the person closes it. An entry is a boot `normal` notice or a
 * reply `error`; both close with OK, Escape or Back, and code never closes either.
 */

/** How long an answer is discarded after a prompt appears on screen, however it got there: asked fresh, back from under a cover, or its turn arrived. */
export const ANSWER_GUARD_MS = 400

/**
 * A prompt is an alert that Escape leaves alone, bar `progress`. Total over `alertData['type']`, because the escape table is.
 * Re-classifying a type in the escape table also changes whether it counts as a prompt waiting for its own answer.
 */
export function isPromptType(type: alertData['type']): boolean {
    return type !== 'progress' && escapeActionFor(type) === 'ignore'
}

/** The prompts that defend their own place on screen (`tos`, `staleAccountNotice`). */
export function isConsentType(type: alertData['type']): boolean {
    return type === 'tos' || type === 'staleAccountNotice'
}

interface WaitingPrompt {
    data: alertData
    resolve: (answer: string) => void
    /** A `performance.now()` reading: an answer given before it is discarded and the prompt stays up. */
    guardUntil: number
    /** Asked again when the prompt's turn comes; false withdraws it unshown. */
    stillWanted?: () => boolean
}

let current: WaitingPrompt | null = null
let queue: WaitingPrompt[] = []
/** The last value this module saw on the store. */
let previous: alertData | null = null
let watching = false
let stopWatching: (() => void) | undefined
/** Notice-lane entries (boot notices and reply errors) not yet shown, in the order they were queued. */
let notices: alertData[] = []
/** The object last written to the store for the notice that is current; a notice is always written as a fresh object. */
let noticeCurrent: alertData | null = null
/** The template of the current notice (shown, or covered by another alert); null when none is current. */
let noticeEntry: alertData | null = null
let drainWaiters: Array<() => void> = []

/** The prompts asked through `askPrompt` and not yet settled, shown or queued. A headless ask is not counted. */
let unsettled = 0
const unsettledStore = writable(0)

/** How many prompts are waiting on a person, shown or queued. */
export const unsettledPrompts: Readable<number> = { subscribe: unsettledStore.subscribe }

const idleStore = writable(true)

/**
 * True while the store is `none`, no prompt is waiting and no boot notice is
 * current or queued. It is updated after
 * this module has processed each store value, so it never reports the
 * momentary `none` between a cover's close and its prompt's return, and a
 * reader of it does not depend on the order in which readers subscribed to the
 * store.
 */
export const alertIdle: Readable<boolean> = {
    subscribe(run, invalidate) {
        ensureWatching()
        return idleStore.subscribe(run, invalidate)
    },
}

function publishIdle(): void {
    idleStore.set(previous?.type === 'none' && current === null && queue.length === 0 && noticeEntry === null && notices.length === 0)
}

/** Puts the notice on screen as a fresh copy of its entry, so that every show restarts the answer pause that keys check. */
function showNotice(entry: alertData): void {
    noticeEntry = entry
    noticeCurrent = { ...entry }
    alertStore.set(noticeCurrent)
}

function settleDrainWaiters(): void {
    if (noticeEntry !== null || notices.length > 0) {
        return
    }
    const waiters = drainWaiters
    drainWaiters = []
    for (const resolve of waiters) {
        resolve()
    }
}

/** A cover the user has no way to close: a progress bar, or a wait notice without a Cancel. */
function isCloseless(value: alertData): boolean {
    return value.type === 'progress' || (value.type === 'wait' && !value.onCancel)
}

/** Puts a prompt on screen as one that has come back or reached its turn: answers are discarded for a moment. */
function show(prompt: WaitingPrompt): void {
    prompt.guardUntil = performance.now() + ANSWER_GUARD_MS
    alertStore.set(prompt.data)
}

/** Makes the first queued prompt current when nothing else is waiting. */
function advance(): void {
    if (current !== null || queue.length === 0) {
        return
    }
    if (isPromptType(get(alertStore).type)) {
        return
    }
    // A prompt whose caller no longer wants it when its turn comes is answered with its cancel answer and never shown.
    while (queue.length > 0) {
        const next = queue.shift()!
        if (next.stillWanted && !next.stillWanted()) {
            next.resolve(next.data.cancelAnswer ?? '')
            continue
        }
        current = next
        show(current)
        return
    }
    publishIdle()
}

function onValue(value: alertData): void {
    const before = previous
    previous = value
    if (value.type === 'none') {
        if (current === null) {
            advance()
        } else if (before === current.data) {
            if (performance.now() < current.guardUntil) {
                alertStore.set(current.data)
            } else {
                const answered = current
                current = null
                answered.resolve(value.msg)
                advance()
            }
        } else {
            show(current)
        }
        // Only the person's close can write this `none` for the current notice: the code paths
        // refuse to close a notice that is on screen.
        if (noticeEntry !== null && before === noticeCurrent) {
            noticeEntry = null
            noticeCurrent = null
        }
        // The raw store is read because the prompt branch above may have put a prompt back.
        if (current === null && queue.length === 0 && get(alertStore).type === 'none') {
            const next = noticeEntry ?? notices.shift()
            if (next !== undefined) {
                showNotice(next)
            }
        }
        settleDrainWaiters()
    }
    publishIdle()
}

function ensureWatching(): void {
    if (watching) {
        return
    }
    watching = true
    stopWatching = alertStore.subscribe(onValue)
}

export interface AskPromptOptions {
    /** When it aborts, the prompt is withdrawn from the queue or the screen and resolves with its `cancelAnswer` (empty when it has none). */
    signal?: AbortSignal | null
    /**
     * Asked when the prompt's turn comes, before it is shown. False resolves it with its `cancelAnswer` (empty when it
     * has none) and never shows it, so a prompt that waited behind another is not put up for a question that no longer applies.
     */
    stillWanted?: () => boolean
}

/**
 * Takes a prompt back without anyone answering it. Queued: removed. Shown: closed with its cancel
 * answer, skipping the answer guard. Covered: no longer current, so the cover's close does not bring
 * it back and moves on to the next prompt. Other prompts are untouched.
 */
function withdrawPrompt(prompt: WaitingPrompt): void {
    const cancel = prompt.data.cancelAnswer ?? ''
    const queued = queue.indexOf(prompt)
    if (queued !== -1) {
        queue.splice(queued, 1)
        prompt.resolve(cancel)
        publishIdle()
        return
    }
    if (current !== prompt) {
        return
    }
    if (get(alertStore) === prompt.data) {
        prompt.guardUntil = 0
        alertStore.set({ type: 'none', msg: cancel })
        return
    }
    current = null
    prompt.resolve(cancel)
    publishIdle()
}

//#region headless mode

/** Where a headless page reports what it did with its alerts. */
export interface HeadlessSink {
    /** A notice that was acknowledged without anyone reading it. */
    onNotice: (text: string) => void
    /** The types of the prompts that are waiting with no answer to give, after every change. */
    onPending: (types: string[]) => void
}

const HEADLESS_FIRST_DELAY_MS = 1000
const HEADLESS_MAX_DELAY_MS = 5 * 60_000
const HEADLESS_QUIET_RESET_MS = 10 * 60_000
const HEADLESS_NOTICE_ACK_MS = 1000

let headlessSink: HeadlessSink | null = null
let stopHeadlessNotices: (() => void) | undefined
/** Per prompt type: the wait the next answer gets, and when the type was last asked. */
const headlessBackoff = new Map<alertData['type'], { delay: number, lastAskAt: number }>()
/** Prompts with no answer to give: never answered, only withdrawn by their own signal. */
const headlessPending = new Set<WaitingPrompt>()

/** Types a headless page watches and acknowledges: everything that is neither a prompt nor a cover that ends on its own. */
function isHeadlessNotice(type: alertData['type']): boolean {
    if (type === 'staleAccountNotice') {
        return true
    }
    return type !== 'none' && type !== 'toast' && type !== 'wait' && type !== 'progress' && !isPromptType(type)
}

/**
 * Switches headless mode on or off. On, `askPrompt` never shows anything: a prompt with a safe answer gets it after a macrotask,
 * every other prompt stays pending and is reported to `sink`, and each notice is copied to `sink` and acknowledged one second
 * after it shows. Off, prompts behave as for a person at the screen.
 */
export function setHeadlessPrompts(on: boolean, sink?: HeadlessSink): void {
    stopHeadlessNotices?.()
    stopHeadlessNotices = undefined
    headlessBackoff.clear()
    headlessPending.clear()
    headlessSink = on && sink !== undefined ? sink : null
    if (headlessSink === null) {
        return
    }
    const target = headlessSink
    stopHeadlessNotices = alertStore.subscribe((value) => {
        if (!isHeadlessNotice(value.type)) {
            return
        }
        target.onNotice(value.msg)
        setTimeout(() => {
            if (get(alertStore) === value) {
                // The stale-account wait resolves only on its own acknowledgement; any other `none` makes it post the notice again.
                alertStore.set({ type: 'none', msg: value.type === 'staleAccountNotice' ? STALE_ACCOUNT_NOTICE_ACK : '' })
            }
        }, HEADLESS_NOTICE_ACK_MS)
    })
}

/** The answer a headless page gives, or null when the prompt has no safe answer. */
function headlessAnswerFor(data: alertData): string | null {
    if (data.cancelAnswer !== undefined) {
        return data.cancelAnswer
    }
    return data.type === 'ask' ? 'no' : null
}

/**
 * The wait before the next answer of this type: one second, doubling with each ask, at most five minutes, and back to one second
 * once ten minutes pass with no ask of the type. The wait is fixed when the prompt is asked, so asks that arrive together get
 * increasing waits and a re-ask loop slows down.
 */
function headlessDelayFor(type: alertData['type']): number {
    const now = Date.now()
    let state = headlessBackoff.get(type)
    if (state === undefined || now - state.lastAskAt > HEADLESS_QUIET_RESET_MS) {
        state = { delay: HEADLESS_FIRST_DELAY_MS, lastAskAt: now }
        headlessBackoff.set(type, state)
    }
    const wait = state.delay
    state.delay = Math.min(state.delay * 2, HEADLESS_MAX_DELAY_MS)
    state.lastAskAt = now
    return wait
}

function publishHeadlessPending(): void {
    headlessSink?.onPending([...headlessPending].map((prompt) => prompt.data.type))
}

function askHeadless(data: alertData, signal: AbortSignal | null, settle: (answer: string) => void): void {
    const cancel = data.cancelAnswer ?? ''
    if (signal?.aborted === true) {
        settle(cancel)
        return
    }
    const answer = headlessAnswerFor(data)
    let timer: ReturnType<typeof setTimeout> | undefined
    const prompt: WaitingPrompt = { data, resolve: settle, guardUntil: 0 }
    const onAbort = () => {
        if (timer !== undefined) {
            clearTimeout(timer)
        }
        if (headlessPending.delete(prompt)) {
            publishHeadlessPending()
        }
        settle(cancel)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    if (answer === null) {
        headlessPending.add(prompt)
        console.warn(`headless: a "${data.type}" prompt has no safe answer and stays pending`)
        publishHeadlessPending()
        return
    }
    timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort)
        settle(answer)
    }, headlessDelayFor(data.type))
}

//#endregion

/**
 * Puts a prompt up and resolves with the `msg` of the `none` that answers it.
 * With no other prompt waiting it is the store's value when this returns,
 * replacing whatever notice was up. Otherwise it waits its turn.
 */
export function askPrompt(data: alertData, options?: AskPromptOptions): Promise<string> {
    ensureWatching()
    const signal = options?.signal ?? null
    return new Promise<string>((settle) => {
        if (headlessSink !== null) {
            askHeadless(data, signal, settle)
            return
        }
        if (signal?.aborted === true) {
            settle(data.cancelAnswer ?? '')
            return
        }
        const onAbort = () => withdrawPrompt(prompt)
        let counted = true
        const resolve = (answer: string) => {
            signal?.removeEventListener('abort', onAbort)
            settle(answer)
            if (counted) {
                counted = false
                unsettledStore.set(--unsettled)
            }
        }
        unsettledStore.set(++unsettled)
        const prompt: WaitingPrompt = { data, resolve, guardUntil: 0, stillWanted: options?.stillWanted }
        signal?.addEventListener('abort', onAbort, { once: true })
        if (current === null && !isPromptType(get(alertStore).type)) {
            current = prompt
            // A press meant for whatever was on screen must not answer this prompt.
            prompt.guardUntil = performance.now() + ANSWER_GUARD_MS
            alertStore.set(data)
            return
        }
        queue.push(prompt)
        if (current !== null) {
            const shown = get(alertStore)
            if (shown !== current.data && isCloseless(shown)) {
                show(current)
            }
        }
        publishIdle()
    })
}

/**
 * Queues a boot notice: a `normal` alert that nothing waits for. Notices are shown one at a time in
 * the order queued, each until the person closes it. A notice is never overwritten by another
 * notice or dropped: when another alert covers it, it is shown again as a fresh object once the
 * cover closes, and while a prompt is waiting the notices wait behind it. It is shown at once over
 * nothing, or over a cover the person cannot close.
 */
export function queueNotice(msg: string): void {
    enqueueEntry({ type: 'normal', msg })
}

/**
 * Queues a reply's error as an entry of the notice lane: it waits behind any alert the person can close and any
 * prompt, is shown again as a fresh copy after a cover closes, and only the person's close ends it. It keeps its
 * `submsg`, `stackTrace` and `link`.
 */
export function queueErrorNotice(data: alertData & { type: 'error' }): void {
    enqueueEntry(data)
}

function enqueueEntry(entry: alertData): void {
    ensureWatching()
    const shown = get(alertStore)
    if (noticeEntry === null && notices.length === 0 && current === null && queue.length === 0
        && (shown.type === 'none' || isCloseless(shown))) {
        showNotice(entry)
    } else {
        notices.push(entry)
    }
    publishIdle()
}

/** Resolves once no notice is current or queued: the person has closed every one queued so far. */
export function noticesSettled(): Promise<void> {
    if (noticeEntry === null && notices.length === 0) {
        return Promise.resolve()
    }
    return new Promise<void>((resolve) => {
        drainWaiters.push(resolve)
    })
}

/** Whether a queued notice is the value on screen right now. */
export function noticeShowing(): boolean {
    return noticeCurrent !== null && get(alertStore) === noticeCurrent
}

/**
 * Answers the prompt that is on screen right now with `message`, ignoring the answer guard for
 * this one write. Does nothing and returns false unless the raw store holds exactly the current
 * prompt's data object, so a prompt hidden under a cover, a consent alert and a notice are never
 * answered through it. The guard is restored when the write did not answer the prompt. With
 * `honourGuard` the answer is also discarded, and false returned, while the prompt is inside its guard.
 */
export function answerShownPrompt(message: string, honourGuard = false): boolean {
    const prompt = current
    if (prompt === null || get(alertStore) !== prompt.data) {
        return false
    }
    if (honourGuard && performance.now() < prompt.guardUntil) {
        return false
    }
    const guardUntil = prompt.guardUntil
    prompt.guardUntil = 0
    alertStore.set({ type: 'none', msg: message })
    if (current === prompt) {
        prompt.guardUntil = guardUntil
        return false
    }
    return true
}

/** Whether a prompt is waiting for its answer, shown or covered. */
export function promptWaiting(): boolean {
    return current !== null || queue.length > 0 || isPromptType(get(alertStore).type)
}

/** The one predicate for every key and Back path: a prompt is waiting, an alert covers the page, or a task card is up. A toast does not cover it. */
export function pageCovered(): boolean {
    return promptWaiting() || coversPage(get(alertStore).type) || taskShown()
}

/** Whether a prompt is the value on screen. */
export function promptShowing(): boolean {
    return isPromptType(get(alertStore).type)
}

/** Clears controller state between tests. */
export function resetAlertPromptsForTests(): void {
    setHeadlessPrompts(false)
    stopWatching?.()
    stopWatching = undefined
    watching = false
    current = null
    queue = []
    previous = null
    notices = []
    noticeCurrent = null
    noticeEntry = null
    drainWaiters = []
    unsettled = 0
    unsettledStore.set(0)
    idleStore.set(true)
}
