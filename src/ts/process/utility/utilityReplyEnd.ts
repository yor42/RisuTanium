/**
 * The one door through which the conversation engine says that a reply ended finished. It imports nothing: the engine and
 * the notice both load it, and neither may pull the other in.
 */

export interface UtilityReplyEnd {
    conversationId: string
    mode: 'utility' | 'hybrid'
    assistantId: string | null
    /** The id of the conversation the engine holds open when asked, so a listener reads it without loading the engine. */
    openConversationId: () => string
}

type Listener = (end: UtilityReplyEnd) => void

const listeners = new Set<Listener>()

/** Adds a listener; the returned function removes it. */
export function onUtilityReplyEnd(listener: Listener): () => void {
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

/** Tells the listeners of one finished reply. A listener that throws is logged and reaches no one. */
export function noteUtilityReplyEnd(end: UtilityReplyEnd): void {
    for (const listener of [...listeners]) {
        try {
            listener(end)
        } catch (error) {
            console.error('A reply end listener failed:', error)
        }
    }
}
