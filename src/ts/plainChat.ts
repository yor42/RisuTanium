import { get, type Readable } from 'svelte/store'
import { utilityOpen } from '../lib/Utility/utilityGate'
import { charGridOpen } from './charGridOpen'
import { plainChatTargetNow, setPlainChatTarget, withdrawChatQuestion } from './chatOpeningState.svelte'
import { bookmarkListOpen, DBState, hypaV3ModalOpen, OpenRealmStore, PlaygroundStore, selectedCharID } from './stores.svelte'

/**
 * Selects no character. The memory dialog reads the selected chat unguarded and the bookmark list would stay
 * over Home, so both close in the same stretch, before the selection moves.
 */
export function selectNothing(): void {
    hypaV3ModalOpen.set(false)
    bookmarkListOpen.set(false)
    selectedCharID.set(-1)
}

let stopWatching: Array<() => void> = []
let origin: { chaId: string, chatId: string } | null = null

/** The chat that was open normally when the view was entered, or null where the view began with nothing open. */
export function plainChatOrigin(): { chaId: string, chatId: string } | null {
    return origin
}

/** The origin an open of the view starts with. It is read before the view ends and before the selection moves. */
function originNow(): { chaId: string, chatId: string } | null {
    const index = get(selectedCharID)
    if (index >= 0) {
        const owner = DBState.db.characters?.[index]
        const chatId = owner?.chats?.[owner.chatPage]?.id
        // The Playground's own character is not a place to return to.
        return owner?.chaId && chatId && owner.chaId !== '§playground' ? { chaId: owner.chaId, chatId } : null
    }
    // A move inside the view keeps where the user came from.
    return plainChatTargetNow() ? origin : null
}

/** Ends the view: the target and the origin go, and nothing stays subscribed. */
export function closePlainChat(): void {
    origin = null
    for (const stop of stopWatching) {
        stop()
    }
    stopWatching = []
    setPlainChatTarget(null)
}

/** True while the chat is the plain view's target and nothing is selected. It reads no rune state. */
export function isPlainChat(key: { chaId: string, chatId: string }): boolean {
    const target = plainChatTargetNow()
    return target !== null && target.chaId === key.chaId && target.chatId === key.chatId && get(selectedCharID) < 0
}

/**
 * Makes the chat the plain view's target. It writes nothing to the database. The view ends when a character is
 * selected or the grid, Playground, the Utility screen or the Realm opens, whatever the route. A request for
 * Home may change none of these, so each Home route calls `closePlainChat` itself.
 */
export function openPlainChat(chaId: string, chatId: string): void {
    const from = originNow()
    closePlainChat()
    origin = from
    withdrawChatQuestion()
    selectNothing()
    PlaygroundStore.set(0)
    OpenRealmStore.set(false)
    charGridOpen.set(false)
    utilityOpen.set(false)
    setPlainChatTarget({ chaId, chatId })
    const endWhen = <T>(source: Readable<T>, left: (value: T) => boolean): (() => void) =>
        source.subscribe((value) => {
            if (left(value)) {
                closePlainChat()
            }
        })
    stopWatching = [
        endWhen(selectedCharID, (id) => id >= 0),
        endWhen(PlaygroundStore, (page) => page !== 0),
        endWhen(OpenRealmStore, (open) => open),
        endWhen(charGridOpen, (open) => open),
        endWhen(utilityOpen, (open) => open),
    ]
}
