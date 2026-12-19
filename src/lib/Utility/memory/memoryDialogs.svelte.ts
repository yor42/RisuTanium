import type { PatternAnswer, PatternWarningDef } from '../../Nexus/pattern/patternWarning'

/**
 * The dialogs of the assistant memory. One host component serves a page: it registers a token, shows the one pending request
 * and reports the user's button through `answerRequest`. Every request resolves to a closed string union, never a boolean, so
 * a caller writes only on strict equality with a consent value (`'include'`, `'exclude'`, `'confirm'`). Every other value
 * (cancel, Escape, Back, the host's unmount, a second request while one is pending, no host at all) is a non-consent outcome
 * and stores nothing. The module also holds the per-assistant busy flag, so a screen can read it reactively.
 */

export type LegacyAnswer = 'include' | 'exclude' | 'dismiss' | 'no-host'
export type IncludeAnswer = 'include' | 'cancel' | 'no-host'
export type ConfirmAnswer = 'confirm' | 'cancel' | 'no-host'

/** The definition of a confirm or danger sheet, as `requestConfirm` takes it. */
export type ConfirmDef = PatternWarningDef

/** The element that opened the dialog; focus returns to it on close. */
export type DialogTrigger = HTMLElement | null

export type MemoryRequest =
    | { kind: 'legacy', trigger: DialogTrigger }
    | { kind: 'include', trigger: DialogTrigger }
    | { kind: 'confirm', def: PatternWarningDef, trigger: DialogTrigger }

/** Identifies one host component instance. */
export type HostToken = object

interface Pending {
    request: MemoryRequest
    /** Resolves the request's promise with the value mapped for `answer`; a request settles once. */
    settle: (answer: PatternAnswer) => void
}

let host: HostToken | null = null
let pending: Pending | null = $state.raw(null)
let busy: ReadonlySet<string> = $state.raw(new Set<string>())

/** The request the registered host shows now, or null. */
export function pendingRequest(): MemoryRequest | null {
    return pending === null ? null : pending.request
}

/** Records the first host and returns true. A second, different host is refused and logged; the first stays. */
export function registerHost(token: HostToken): boolean {
    if (host !== null && host !== token) {
        console.error('memoryDialogs: a second dialog host was refused; one host serves the page')
        return false
    }
    host = token
    return true
}

/** Acts only for the registered token: settles a pending request to its non-consent value and clears the registration. */
export function unregisterHost(token: HostToken): void {
    if (host === null || host !== token) {
        return
    }
    const open = pending
    pending = null
    host = null
    open?.settle('cancel')
}

/** The registered host's answer to the pending request. An unknown token or no pending request does nothing. */
export function answerRequest(token: HostToken, value: PatternAnswer): void {
    if (host === null || host !== token || pending === null) {
        return
    }
    const open = pending
    pending = null
    open.settle(value)
}

function ask<Answer extends string>(request: MemoryRequest, map: (answer: PatternAnswer) => Answer, nonConsent: Answer, noHost: Answer): Promise<Answer> {
    if (host === null) {
        console.error('memoryDialogs: no dialog host is registered; the request stores nothing')
        return Promise.resolve(noHost)
    }
    if (pending !== null) {
        return Promise.resolve(nonConsent)
    }
    return new Promise<Answer>((resolve) => {
        pending = { request, settle: (answer) => resolve(map(answer)) }
    })
}

/** The first-enable question. Consent values: `'include'`, `'exclude'`. */
export function requestLegacyAnswer(trigger: DialogTrigger = null): Promise<LegacyAnswer> {
    return ask<LegacyAnswer>({ kind: 'legacy', trigger }, (answer) => (answer === 'confirm' ? 'include' : answer === 'secondary' ? 'exclude' : 'dismiss'), 'dismiss', 'no-host')
}

/** The change-to-Include explanation. Consent value: `'include'`. */
export function requestInclude(trigger: DialogTrigger = null): Promise<IncludeAnswer> {
    return ask<IncludeAnswer>({ kind: 'include', trigger }, (answer) => (answer === 'confirm' ? 'include' : 'cancel'), 'cancel', 'no-host')
}

/** A confirm or danger sheet. Consent value: `'confirm'`. */
export function requestConfirm(def: ConfirmDef, trigger: DialogTrigger = null): Promise<ConfirmAnswer> {
    return ask<ConfirmAnswer>({ kind: 'confirm', def, trigger }, (answer) => (answer === 'confirm' ? 'confirm' : 'cancel'), 'cancel', 'no-host')
}

/** Whether a flow for this assistant is running. */
export function memoryBusy(assistantId: string): boolean {
    return busy.has(assistantId)
}

/** Marks the assistant busy; false when it already is (the caller then ignores the press). */
export function beginMemoryBusy(assistantId: string): boolean {
    if (busy.has(assistantId)) {
        return false
    }
    busy = new Set(busy).add(assistantId)
    return true
}

export function endMemoryBusy(assistantId: string): void {
    if (busy.has(assistantId)) {
        const next = new Set(busy)
        next.delete(assistantId)
        busy = next
    }
}

export function resetMemoryDialogsForTests(): void {
    host = null
    pending = null
    busy = new Set<string>()
}
