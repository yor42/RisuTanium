/**
 * A plugin reload that takes down a running plugin ends every chat send that started before it: nothing more of that
 * send goes out (retry, fallback model, tool follow-up, next group member, auto-continue), what has been received is
 * kept, and the error shows once. A send is known by the stamp taken when it starts, so no wait has to be listed. The
 * stamp goes on the send's signal and on its own copy of the origin object: the requests it makes without a signal
 * (memory summaries, the model calls of its triggers and Lua scripts) carry a subject that keeps that object. An origin
 * object that can outlive one send is never stamped. A hook that was waiting when the reload began also ends its own
 * request; that guard serves the runs that are never stamped (utility, scheduled, Iris, a manual trigger) as well. A
 * stop of one plugin ends nothing. This module imports nothing from the plugin runtime.
 */
import { language } from 'src/lang'

let reloads = 0
let endedHooks = 0
/** The sends a reload cut off before their reply. A send without a signal cannot be remembered. */
const endedSends = new WeakSet<AbortSignal>()
/** The sends marked to send nothing more: the ended ones, and those whose reply had already arrived. */
const blockedSends = new WeakSet<AbortSignal>()
/** The reload count at the start of each stamped send, under its signal and under its origin object. */
const sendStarts = new WeakMap<object, number>()
/** The sends whose reload error has been shown. */
const reportedSends = new WeakSet<AbortSignal>()

export class PluginsReloadedError extends Error {
    constructor() {
        super(language.pluginsPage.reloadEndedSend)
        this.name = 'PluginsReloadedError'
    }
}

/** Raised by a reload that takes down a running plugin, before it takes any down. */
export function notePluginReload(): void {
    reloads++
}

/**
 * Records that the send of `key` (its signal, or its own copy of the origin) starts now, or when the send of `parent`
 * started if that one is stamped. An existing stamp is kept: a later stamp would forget the reloads since the send
 * began.
 */
export function stampSendStart(key: object, parent?: object | null): void {
    if (sendStarts.has(key)) return
    const inherited = parent ? sendStarts.get(parent) : undefined
    sendStarts.set(key, inherited ?? reloads)
}

/** Taken before a hook is called; the returned function says whether a reload has begun since. */
export function watchPluginReload(): () => boolean {
    const taken = reloads
    return () => reloads !== taken
}

/** Remembers that a reload ended the send of `signal` before its reply. */
export function endSendForReload(signal: AbortSignal | null | undefined): void {
    endedHooks++
    if (!signal) return
    endedSends.add(signal)
    blockedSends.add(signal)
}

/** For a hook on a reply that has arrived: the reply is kept and nothing more of the send goes out. */
export function blockSendForReload(signal: AbortSignal | null | undefined): void {
    if (signal) blockedSends.add(signal)
}

/**
 * Awaits one hook. When a reload began during the wait, also when the plugin answered by itself while unloading, the
 * answer is not used: the send is remembered and a `PluginsReloadedError` is thrown.
 */
export async function awaitPluginHook<T>(signal: AbortSignal | null | undefined, hook: () => T | PromiseLike<T>): Promise<T> {
    const reloaded = watchPluginReload()
    try {
        return await hook()
    } finally {
        if (reloaded()) {
            endSendForReload(signal)
            throw new PluginsReloadedError()
        }
    }
}

/** True for the first time a send is about to show the reload error, so that its user sees it once. */
export function claimReloadReport(signal: AbortSignal): boolean {
    if (reportedSends.has(signal)) return false
    reportedSends.add(signal)
    return true
}

export function sendEndedByReload(signal: AbortSignal | null | undefined): boolean {
    return !!signal && endedSends.has(signal)
}

function startedBeforeReload(key: object | null | undefined): boolean {
    const started = key ? sendStarts.get(key) : undefined
    return started !== undefined && started < reloads
}

/**
 * True when the send may send nothing more, known by its `signal` or, for a request that has none, by the `origin`
 * object of the request's subject. It does not say that a request of the send was cut off: that is `sendEndedByReload`,
 * which a stamp never answers, so a reply that arrives for an uninvolved send stays a success.
 */
export function sendBlockedByReload(signal: AbortSignal | null | undefined, origin?: object): boolean {
    if (signal && blockedSends.has(signal)) return true
    return startedBeforeReload(signal) || startedBeforeReload(origin)
}

/** Throws for a send a reload ended, so none of its later requests goes out. */
export function assertSendNotEnded(signal: AbortSignal | null | undefined): void {
    if (sendBlockedByReload(signal)) throw new PluginsReloadedError()
}

/** How many hook waits a reload has ended. It tells a request without a signal that one ended during its attempt. */
export function endedHookCount(): number {
    return endedHooks
}
