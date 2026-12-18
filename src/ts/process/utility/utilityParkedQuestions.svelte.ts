import type { CapPrompt, DeleteOldestPrompt, UtilityPrompts } from './utilityConversation.svelte'
import { closeWaitingNotice, openWaitingNotice } from './utilityWaitingNotice'

// Engine-free on purpose (it imports the conversation engine's types only, never the engine at runtime): chat chrome reads `parkedCount` and must not load the conversation engine.
// A question asked while no holder exists waits here, in memory only and with no timeout, until a holder's dialog answers it
// or its run is stopped. Nothing here ever answers Yes: the only Yes is a holder's confirm returning true.

type ParkedQuestion =
    | { kind: 'cap', info: CapPrompt }
    | { kind: 'delete', info: DeleteOldestPrompt }

export type ParkedEntry = ParkedQuestion & {
    resolve: (yes: boolean) => void
    signal?: AbortSignal
    at: number
    /** True while a holder's dialog for this entry is open, so a later holder never asks it a second time. */
    asking: boolean
}

const parked: ParkedEntry[] = []
const reactive = $state({ count: 0 })
let draining = false
let generation = 0

/** How many questions wait for a holder. Reactive, so chat chrome shows and hides its indicators from it. */
export function parkedCount(): number {
    return reactive.count
}

function leave(entry: ParkedEntry): void {
    const index = parked.indexOf(entry)
    if (index === -1) {
        return
    }
    parked.splice(index, 1)
    reactive.count = parked.length
    closeWaitingNotice(entry)
}

function park(question: ParkedQuestion, signal: AbortSignal | undefined): Promise<boolean> {
    if (signal?.aborted) {
        return Promise.resolve(false)
    }
    return new Promise<boolean>((resolve) => {
        const entry: ParkedEntry = { ...question, resolve, signal, at: Date.now(), asking: false }
        parked.push(entry)
        reactive.count = parked.length
        signal?.addEventListener('abort', () => {
            // A stopped run answers No and leaves; a dialog already open for it is dismissed by the same signal.
            leave(entry)
            resolve(false)
        }, { once: true })
        openWaitingNotice(entry)
    })
}

/** The questions used when nothing overrides and no holder holds: each one waits for the next holder. */
export const PARKING_PROMPTS: UtilityPrompts = {
    confirmDeleteOldest: (info) => park({ kind: 'delete', info }, undefined),
    confirmCap: (info) => park({ kind: 'cap', info }, info.signal),
}

async function askHolder(prompts: UtilityPrompts, entry: ParkedEntry): Promise<boolean> {
    try {
        const answer = entry.kind === 'cap' ? await prompts.confirmCap(entry.info) : await prompts.confirmDeleteOldest(entry.info)
        return answer === true
    } catch {
        return false
    }
}

/**
 * Asks the parked entries not yet asked, oldest first and one at a time, of the newest holder `current` names. A drain
 * already running picks the newest holder up after its open dialog is answered, so no entry is ever asked twice. With no
 * holder left, the remaining entries stay parked for the next one.
 */
export function drainParkedQuestions(current: () => UtilityPrompts | null): void {
    if (draining) {
        return
    }
    draining = true
    const mine = generation
    void (async () => {
        try {
            for (;;) {
                const prompts = current()
                const entry = prompts === null ? undefined : parked.find((candidate) => !candidate.asking)
                if (prompts === null || entry === undefined) {
                    return
                }
                entry.asking = true
                const yes = await askHolder(prompts, entry)
                if (mine !== generation) {
                    return
                }
                leave(entry)
                entry.resolve(yes)
            }
        } finally {
            if (mine === generation) {
                draining = false
            }
        }
    })()
}

/** Drops every parked entry, answering No. For test isolation. */
export function resetParkedQuestions(): void {
    generation += 1
    draining = false
    for (const entry of parked.slice()) {
        leave(entry)
        entry.resolve(false)
    }
}
