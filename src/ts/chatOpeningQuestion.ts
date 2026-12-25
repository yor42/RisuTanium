import { language } from '../lang'
import { alertSelect } from './alert'
import { clearPendingChatQuestion, setPendingChatQuestion, type PendingChatQuestion } from './chatOpeningState.svelte'
import { selectedCharID } from './stores.svelte'

export type UnfinishedAnswer = 'plain' | 'normal' | 'cancel'

/**
 * Asks how to open a chat that did not finish opening, and runs `act` on the answer while the question is
 * still stored, so its character stays in memory until the action is done. The question is withdrawn, and
 * counts as Cancel, when the selection changes or a newer open withdraws it.
 */
export async function askUnfinished<T>(
    about: Omit<PendingChatQuestion, 'controller'>,
    act: (answer: UnfinishedAnswer) => T,
): Promise<T> {
    const question: PendingChatQuestion = { ...about, controller: new AbortController() }
    setPendingChatQuestion(question)
    let stopSelection: (() => void) | undefined
    try {
        let initial = true
        stopSelection = selectedCharID.subscribe(() => {
            if (!initial) {
                question.controller.abort()
            }
            initial = false
        })
        const choice = await alertSelect(
            [language.plainChatOpen, language.plainChatOpenNormally, language.cancel],
            language.plainChatQuestion,
            { cancel: '2', signal: question.controller.signal },
        )
        stopSelection()
        // A withdrawn prompt resolves with the cancel answer. The caller checks that a given answer still applies.
        return act(choice === '0' ? 'plain' : choice === '1' ? 'normal' : 'cancel')
    } finally {
        stopSelection?.()
        clearPendingChatQuestion(question)
    }
}
