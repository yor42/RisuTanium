import { alertToast } from '../alert'
import { language } from 'src/lang'
import { onChatReleased } from './generationOwnership.svelte'
import { starterRefusalIn } from './sendAdmission'
import type { CommandSource } from './command'

/**
 * The typed `/reroll` and `/continue`. They never run inside their own line,
 * whose window would refuse them: a line that ended well posts one here, and
 * it runs once, untracked, when that chat's holds release. One chat holds at
 * most one waiting follow-up for the page's life; a second is dropped with a
 * notice, and a reload forgets the slot.
 */

export type FollowUpAction = 'reroll' | 'continue'

export interface FollowUp {
    action: FollowUpAction
    source: CommandSource
}

export interface ChatTarget {
    chaId: string
    chatId: string
}

type Runners = {
    regenerateNewest: typeof import('./composerActions.svelte').regenerateNewest
    sendContinue: typeof import('./composerActions.svelte').sendContinue
    shellGenerationSource: typeof import('../chatShell/sendFailure.svelte').shellGenerationSource
    selectedLiveOwner: typeof import('../chatShell/chatOpen').selectedLiveOwner
}

const slots = new Map<string, FollowUp>()
let runners: Runners | null = null
let stopListening: (() => void) | null = null

function keyOf(target: ChatTarget): string {
    return JSON.stringify([target.chaId, target.chatId])
}

// Loaded on the first post, so a page that never types one never loads the composer's graph, and a module that
// imports this one does not form an import cycle with it at load.
async function ensureReady(): Promise<void> {
    if (!runners) {
        const [actions, failure, open] = await Promise.all([
            import('./composerActions.svelte'),
            import('../chatShell/sendFailure.svelte'),
            import('../chatShell/chatOpen'),
        ])
        runners = {
            regenerateNewest: actions.regenerateNewest,
            sendContinue: actions.sendContinue,
            shellGenerationSource: failure.shellGenerationSource,
            selectedLiveOwner: open.selectedLiveOwner,
        }
    }
    if (!stopListening) {
        // The drain waits a microtask: the closing caller's own tail (the reply notice, the window's close) runs first,
        // and the follow-up starts outside any reactive context.
        stopListening = onChatReleased((target) => {
            queueMicrotask(() => drainFollowUp(target))
        })
    }
}

/**
 * Parks `followUp` for `target`'s chat. False when another one already waits there: this one is dropped with a notice.
 */
export async function postFollowUp(target: ChatTarget, followUp: FollowUp, signal?: AbortSignal): Promise<boolean> {
    await ensureReady()
    // A line stopped while the first post loaded its modules parks nothing.
    if (signal?.aborted) {
        return false
    }
    const key = keyOf(target)
    if (slots.has(key)) {
        alertToast(language.slashNoticeFollowUpDropped)
        return false
    }
    slots.set(key, followUp)
    return true
}

/**
 * Takes `followUp` back out of `target`'s slot when the slot still holds that very object: a run that was stopped
 * withdraws what it posted, and never a newer follow-up another line parked there.
 */
export function withdrawFollowUp(target: ChatTarget, followUp: FollowUp): void {
    const key = keyOf(target)
    if (slots.get(key) === followUp) {
        slots.delete(key)
    }
}

/** True while a follow-up waits for `target`'s chat. */
export function hasFollowUp(target: ChatTarget): boolean {
    return slots.has(keyOf(target))
}

/**
 * Runs the waiting follow-up of `target`'s chat when nothing holds it. A hold keeps the slot for the next release; a
 * chat that is not the selected one drops it with a notice.
 */
export function drainFollowUp(target: ChatTarget): void {
    const key = keyOf(target)
    const followUp = slots.get(key)
    const ready = runners
    if (!followUp || !ready) {
        return
    }
    if (starterRefusalIn(target) !== null) {
        return
    }
    slots.delete(key)
    const owner = ready.selectedLiveOwner(target.chaId)
    const chat = owner?.chats?.[owner.chatPage]
    if (!owner || !chat || chat.id !== target.chatId) {
        alertToast(language.slashNoticeFollowUpOffScreen)
        return
    }
    const source = ready.shellGenerationSource(() => {})
    const run = followUp.action === 'reroll' ? ready.regenerateNewest(source) : ready.sendContinue(source)
    run.catch((error) => { console.error(error) })
}

/** Test-only: forgets every waiting follow-up and the loaded runners. */
export function resetFollowUpsForTests(): void {
    slots.clear()
    runners = null
    stopListening?.()
    stopListening = null
}
