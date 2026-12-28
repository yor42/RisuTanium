/**
 * Applies the suggestion cards of a scheduled run's reply, once that reply is saved. The run holds what its cards need under
 * its run id (`holdRunCards`). In the desktop app the run's page report, or the landing of a run that waited, starts them
 * (`applyRunCards`); for a server run `cardsIntake` does both. Runs apply one after another and each card asks for everything
 * again: the schedule's permission, the assistant's reading, the character's "Always" and, in the write step, whether the app is
 * free. A card that is not applied stays pending with its reason. Held facts live in memory, so a run whose cards were not
 * applied before the app closed leaves them as cards. A caller may name cards to leave for a later run (`skip`). It may also end
 * the run's cards without a word (`halt`) when nobody could be asked. Loaded only by dynamic import.
 */
import { restoreInProgress } from '../../../drive/restoreInProgress'
import type { IrisLeftReason, PendingIrisItem } from '../conversations/irisCards'
import { IRIS_LIFECYCLE_TOOLS, readIrisCardShapes } from '../conversations/irisCards'
import { getSavedConversation } from '../conversations/conversationStore'
import { isBusy } from '../../memory/busyActions'
import { readGrantsOf } from '../../mcp/appdata/appDataReadGrants'
import { popUpEditorStore } from '../../../stores.svelte'
import { findAssistant } from '../assistants/assistantModel'
import { readsAppDataFor } from '../utilityConversation.svelte'
import { scheduleStateSealed, type ScheduleArmAuth } from './scheduleState'

/** What the cards of one run need after it ended. */
export type RunCardFacts = {
    conversationId: string
    /** The stored id of the reply turn that holds the cards. */
    turnId: string
    assistantId: string
    /**
     * The assistant's reads epoch when the run started or, for a run that waited, of its first part that suggested; another
     * one ends the permission.
     */
    readsEpoch: string
    /** The tool authority the schedule's arm holds now; null when it cannot be read. */
    readAuth: () => Promise<ScheduleArmAuth | null>
    /** Whether card `n` is left because a later run that waits sets the same value; absent when every card is tried. */
    skip?: (n: number) => boolean
    /**
     * Set by a page that applies a server run. `stop`: a permission could not be read. `stopped`: the run's cards end now and
     * nothing is written about this card or a later one. The desktop app sets neither, so there every card gets its reason.
     */
    halt?: { stop: () => void, stopped: () => boolean }
}

const held = new Map<string, RunCardFacts>()
/** Every run's apply is the next link of this one chain, so two runs never write at once. */
let queue: Promise<void> = Promise.resolve()

export function holdRunCards(run: string, facts: RunCardFacts): void {
    held.set(run, facts)
}

/** Forgets the held facts and the chain between tests. */
export function resetRunCardsForTests(): void {
    held.clear()
    queue = Promise.resolve()
}

/**
 * Applies the cards of `report.run` when it ended with a saved reply (`replied`); any other end drops what was held. The
 * answer resolves when every card was applied or left, and never rejects.
 */
export function applyRunCards(report: { run: string, replied: boolean }): Promise<void> {
    const facts = held.get(report.run)
    held.delete(report.run)
    if (facts === undefined || !report.replied) {
        return Promise.resolve()
    }
    queue = queue.then(() => applyCards(facts)).catch((error: unknown) => {
        console.error('Schedules: The suggestions of a run could not be applied:', error)
    })
    return queue
}

function pendingCards(facts: RunCardFacts): { n: number, item: PendingIrisItem }[] {
    const turn = getSavedConversation(facts.conversationId)?.turns.find((candidate) => candidate.id === facts.turnId && candidate.role === 'assistant')
    const read = turn === undefined ? null : readIrisCardShapes(turn)
    return read === null || read.kind !== 'items' ? [] : read.items.flatMap((shape) => shape.kind === 'pending' ? [{ n: shape.n, item: shape.item }] : [])
}

function appBusy(): boolean {
    return scheduleStateSealed() || restoreInProgress() || isBusy({ ignoreDialogWaits: true })
}

function stillReads(facts: RunCardFacts): boolean {
    return readsAppDataFor(facts.assistantId) && findAssistant(facts.assistantId)?.readsEpoch === facts.readsEpoch
}

/** The character a card reads or writes, so the one that needs "Always"; null for the settings, a persona, a preset and a new character. */
function characterOf(item: PendingIrisItem): string | null {
    return item.target.k === 'character' ? item.target.id : item.target.k === 'module' ? item.target.cha : null
}

async function applyCards(facts: RunCardFacts): Promise<void> {
    const { applyHybridCard, noteHybridCardLeft } = await import('../../../iris/irisCardApply')
    // Set by the first card that finds the schedule's own switch gone: it ends the rest without another read.
    let revoked = false
    for (const { n, item } of pendingCards(facts)) {
        let left: IrisLeftReason | null
        try {
            if (facts.skip?.(n) === true) {
                left = 'overtaken'
            } else if (revoked) {
                left = 'permission'
            } else if (appBusy()) {
                left = 'busy'
            } else {
                const auth = await facts.readAuth().catch(() => null)
                revoked = auth === null || !auth.tools || auth.appData !== true
                left = revoked ? 'permission' : await applyOne(facts, n, item, applyHybridCard)
            }
        } catch (error) {
            console.error('Schedules: A suggestion of a run could not be applied:', error)
            left = 'failed'
        }
        if (left === 'failed' && facts.halt !== undefined) {
            // A lost connection looks like a failed write. Asking again tells them apart, and stops the cards without an answer.
            await facts.readAuth().catch(() => null)
        }
        if (facts.halt?.stopped() === true) {
            return
        }
        if (left !== null) {
            noteHybridCardLeft(facts.conversationId, facts.turnId, n, left)
        }
    }
}

/** Loads what card `n` writes into, applies it and lets the load go; the reason it was left, or null. */
async function applyOne(facts: RunCardFacts, n: number, item: PendingIrisItem, apply: typeof import('../../../iris/irisCardApply').applyHybridCard): Promise<IrisLeftReason | null> {
    const chaId = characterOf(item)
    if (!stillReads(facts)) {
        return 'permission'
    }
    if (chaId !== null) {
        const grants = await readGrantsOf(facts.assistantId, facts.readsEpoch)
        if (grants.state !== 'ok') {
            facts.halt?.stop()
        }
        if (grants.state !== 'ok' || !grants.entries.has(chaId)) {
            return 'permission'
        }
    }
    const check = (): IrisLeftReason | null => {
        if (facts.halt?.stopped() === true || appBusy()) {
            return 'busy'
        }
        if (!stillReads(facts)) {
            return 'permission'
        }
        // The popup editor writes its copy of a text back when it closes, over whatever was applied meanwhile.
        return popUpEditorStore.open && !IRIS_LIFECYCLE_TOOLS.includes(item.tool) ? 'editor' : null
    }
    // A second load follows a write step that found the target put back meanwhile.
    for (let attempt = 0; attempt < 2; attempt++) {
        let restored = false
        let release: (() => void) | null = null
        try {
            if (chaId !== null) {
                const { restoreArchivedForWriteQuiet } = await import('../../coldCharacterAccess')
                const loaded = await restoreArchivedForWriteQuiet(chaId)
                // A character that is gone altogether goes on: the card then settles as unusable.
                if (loaded.status === 'refused' || (loaded.status === 'gone' && loaded.holderRemains)) {
                    return 'failed'
                }
                restored = loaded.status === 'ready' && loaded.restoredHere
            }
            if (item.target.k === 'module') {
                const { acquireModule } = await import('../../../storage/store2/moduleAcquire')
                release = (await acquireModule(item.target.id))?.release ?? null
            }
            const result = await apply(facts.conversationId, facts.turnId, n, { unattended: { check } })
            if (result.kind === 'left') {
                return result.reason
            }
            if (result.kind !== 'not-open') {
                return result.kind === 'decided' ? null : 'failed'
            }
        } finally {
            release?.()
            if (restored && chaId !== null) {
                const { nominateForPutBack } = await import('../../memory/characterPutBack')
                nominateForPutBack(chaId)
            }
        }
    }
    return 'failed'
}
