import type { ConversationFastForwardHost } from './prepare'

/** The page functions the conversation seam of the fast-forward host maps onto. */
export interface ConversationHostModules {
    /**
     * A reply is running or being prepared in the conversation here; a peer change to it makes the fast-forward wait. No
     * busy or unwinding period of a conversation may await a commit: the wait has no cap, so that would deadlock the page's
     * saves.
     */
    conversationBusyHere(id: string): boolean
    /** A run of the conversation has not ended, aborted or not: its late settle may still write. */
    conversationUnwindingHere(id: string): boolean
    /**
     * A reply is running or being prepared on this page, in any conversation; a stopped run does not count. Every question
     * of the fast-forward waits for it. No run or preparation on this page may await a commit: the wait has no cap, so that
     * would deadlock the page's saves.
     */
    replyRunningHere(): boolean
    /** Tombstones the id, aborts its runs and clears the open view when it shows this conversation. */
    forgetConversationDeletedElsewhere(id: string): void
    /** Re-derives the open view from the saved copy; false when nothing was reloaded. */
    reloadOpenConversation(id: string): boolean
    isConversationTombstoned(id: string): boolean
    /** Lifts the tombstone of an id whose peer copy the fast-forward took back. */
    untombstoneConversation(id: string): void
    /** Gives the keep-both copy `to` the forget marks memory holds for `from`. */
    copyForgetMarks(from: string, to: string): void
}

/**
 * The conversation seam of the real fast-forward host. A load that rejects gives no seam, so a peer change to a conversation
 * parks for the life of the page instead of taking effect without the page's guards. A conversation busy here makes the
 * fast-forward wait, not park.
 */
export async function conversationHostOf(load: () => Promise<ConversationHostModules>): Promise<ConversationFastForwardHost | undefined> {
    let modules: ConversationHostModules
    try {
        modules = await load()
    } catch {
        return undefined
    }
    return {
        busy: id => modules.conversationBusyHere(id),
        unwinding: id => modules.conversationUnwindingHere(id),
        replying: () => modules.replyRunningHere(),
        tombstoned: id => modules.isConversationTombstoned(id),
        restored: id => modules.untombstoneConversation(id),
        copied: (from, to) => { modules.copyForgetMarks(from, to) },
        taken: (id) => { modules.reloadOpenConversation(id) },
        dropped: id => modules.forgetConversationDeletedElsewhere(id),
    }
}
