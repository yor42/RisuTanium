import type { Chat, character, groupChat } from '../storage/database.svelte'
import type { Origin } from './chatOrigin'
import type { ChatTarget } from './commandFollowUps'
import type { PendingFollowUp } from './commandShortcuts'

/**
 * State one run of command lines shares: a typed composer line with every
 * trigger run it starts, or one trigger run with every line and nested run it
 * starts. The run's creator (the composer, `runTrigger`, or `processMultiCommand`
 * when it was called bare) makes it, passes it down by reference and settles it
 * once, when the run is over.
 */

type Owner = character | groupChat

/** Where a trigger came from: the key the asks remember it by, and the name a prompt shows. */
export interface TriggerSource {
    key: string
    kind: 'character' | 'module'
    name: string
}

/** The chat a `/new` or `/chat` moved the line to, to be shown when the run ends well. */
export interface SwitchTarget {
    owner: Owner
    chat: Chat
}

export interface PostedFollowUp {
    target: ChatTarget
    followUp: PendingFollowUp
}

export interface RunShared {
    /** The chat the run started from; asks and the switch are judged against it. */
    origin: Origin
    /** `source\0line` of every ask answered yes and still remembered. */
    asks: Set<string>
    /** An ask of this run was answered no: every later asking command of the run is refused. */
    deniedRun: boolean
    /** A line of this run, at any depth, ended false. */
    failed: boolean
    /** The follow-ups the run's lines posted, by chat, released or withdrawn when the run settles. */
    posted: Map<string, PostedFollowUp>
    /** The last chat a line of the run moved to; applied once, by `settleRun`. */
    switchTo: SwitchTarget | null
    /** Custom command expansions started in this run, across every nested line and trigger run. */
    expansions: number
    /** Custom command expansions open right now: one inside another, however the inner one was reached. */
    depth: number
    /** Removes the abort listener createRunShared registered; settleRun calls it. */
    detach?: () => void
}

export type RunOutcome = 'ok' | 'failed' | 'aborted'

/**
 * With the creator's signal, a Stop withdraws what the run has posted at the moment it aborts: a release the stopped
 * work causes can drain a slot before the creator reaches settleRun, so the withdrawal cannot wait for it.
 */
export function createRunShared(origin: Origin, signal?: AbortSignal): RunShared {
    const shared: RunShared = { origin, asks: new Set(), deniedRun: false, failed: false, posted: new Map(), switchTo: null, expansions: 0, depth: 0 }
    if (signal && !signal.aborted) {
        const onAbort = () => withdrawPosted(shared)
        signal.addEventListener('abort', onAbort, { once: true })
        shared.detach = () => signal.removeEventListener('abort', onAbort)
    }
    return shared
}

function withdrawPosted(shared: RunShared): void {
    const settle = port
    const posted = [...shared.posted.values()]
    shared.posted.clear()
    if (!settle) {
        return
    }
    for (const { target, followUp } of posted) {
        settle.withdraw(target, followUp)
    }
}

export function postedKey(target: ChatTarget): string {
    return JSON.stringify([target.chaId, target.chatId])
}

// The command lines open on the page right now. Only `processMultiCommand` changes it, in a try/finally, so the count
// is back to its earlier value whenever a line exits, however it exits. A switch is never applied while any line is
// open: the shown chat does not move under a line.
let openLines = 0

export function enterLine(): void {
    openLines++
}

export function leaveLine(): void {
    openLines--
}

export function openLineCount(): number {
    return openLines
}

/** What `settleRun` needs from the rest of the app; `command.ts` registers it, so this module imports no UI or storage. */
export interface SettlePort {
    selectedOwner(): Owner | undefined
    openChatOf(owner: Owner, chat: Chat): 'opened' | 'asked' | 'not-selected' | 'missing'
    isShown(target: ChatTarget): boolean
    skipped(chatName: string): void
    release(target: ChatTarget): void
    withdraw(target: ChatTarget, followUp: PendingFollowUp): void
}

let port: SettlePort | null = null

export function setSettlePort(next: SettlePort): void {
    port = next
}

function applySwitch(shared: RunShared, target: SwitchTarget, settle: SettlePort): void {
    // The chat the line acted on is the shown one by identity: another chat may share its id.
    if (target.owner === settle.selectedOwner() && target.owner.chats[target.owner.chatPage] === target.chat) {
        return
    }
    if (openLines === 0
        && target.owner === settle.selectedOwner()
        && settle.isShown(shared.origin)) {
        const outcome = settle.openChatOf(target.owner, target.chat)
        // An asked switch is not skipped: the user is deciding it.
        if (outcome === 'opened' || outcome === 'asked') {
            return
        }
    }
    settle.skipped(target.chat.name)
}

/**
 * The one place a run's chat switch is applied, synchronously. It switches only
 * after an ok run and only with no line open on the page; a run that failed
 * after a line recorded a switch only says so. Whatever the outcome, the
 * follow-ups the run posted are then released (they may start) or, for an
 * aborted run, withdrawn.
 */
export function settleRun(shared: RunShared, outcome: RunOutcome): void {
    const settle = port
    shared.detach?.()
    if (!settle) {
        return
    }
    try {
        const target = shared.switchTo
        if (target && outcome === 'ok') {
            applySwitch(shared, target, settle)
        }
        else if (target && outcome === 'failed') {
            settle.skipped(target.chat.name)
        }
    }
    finally {
        const posted = [...shared.posted.values()]
        shared.posted.clear()
        for (const { target, followUp } of posted) {
            if (outcome === 'aborted') {
                settle.withdraw(target, followUp)
            }
            else {
                settle.release(target)
            }
        }
    }
}

// The source a module's trigger copy came from, read by the run that holds the copy.
const sources = new WeakMap<object, TriggerSource>()

export function noteTriggerSource(trigger: object, source: TriggerSource): void {
    sources.set(trigger, source)
}

export function triggerSourceOf(trigger: object): TriggerSource | undefined {
    return sources.get(trigger)
}
