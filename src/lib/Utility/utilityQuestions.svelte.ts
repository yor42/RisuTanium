import { untrack } from 'svelte'
import { language } from '../../lang'
import { holdUtilityPrompts } from '../../ts/process/utility/utilityPromptHost'
import type { UtilityPrompts } from '../../ts/process/utility/utilityConversation.svelte'
import { consentLabelLines } from '../../ts/process/mcp/consentLabel'
import { formatWhen } from './formatWhen'

type Confirm = (message: string, options?: { signal?: AbortSignal | null }) => Promise<boolean>

/**
 * The questions the engine asks while a Utility run may need an answer: the delete-oldest question of a count or total
 * limit and the token-cap question. `confirm` shows the question; the texts are read at question time.
 */
export function utilityQuestions(confirm: Confirm): UtilityPrompts {
    return {
        confirmDeleteOldest: (info) => {
            const when = formatWhen(info.updatedAt)
            const title = info.title === '' ? language.utility.history.untitled : info.title
            return confirm(info.remove > 1
                ? language.utility.deleteOldestConfirmMany(info.remove, title, when)
                : language.utility.deleteOldestConfirm(title, when))
        },
        // Yes continues, No stops; a dismissed dialog (the run was stopped or the conversation deleted) answers No.
        confirmCap: (info) => {
            const used = info.used.toLocaleString()
            const limit = info.limit.toLocaleString()
            const run = consentLabelLines(info.run)
            const prefix = run.length > 0 ? run.join('\n') + '\n\n' : ''
            return confirm(prefix + (info.phase === 'pre-send'
                ? language.utility.capReachedPreSend(used, limit)
                : language.utility.capReachedInRun(used, limit)), { signal: info.signal })
        },
    }
}

/** The alert dialog, loaded when a question is asked so a caller that never asks does not load it. */
export const lazyAlertConfirm: Confirm = async (message, options) => {
    const { alertConfirm } = await import('../../ts/alert')
    return alertConfirm(message, options)
}

/**
 * Holds the Utility questions for the calling component's whole life; call it during script init. The hold is made in a
 * render-phase effect, which runs synchronously at creation, and its release is that effect's teardown, which runs
 * whenever the component is destroyed (even before a first flush, or after an init that threw). It reads no reactive
 * state, so it never re-runs; a re-run would re-push the entry.
 */
export function holdUtilityQuestions(confirm: Confirm): void {
    $effect.pre(() => untrack(() => holdUtilityPrompts(utilityQuestions(confirm))))
}
