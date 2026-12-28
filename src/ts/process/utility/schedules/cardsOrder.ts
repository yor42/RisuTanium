import { singleParts, type PendingIrisItem } from '../conversations/irisCards'

/**
 * Newest wins (MC-17580): which of a waiting run's cards are left because a later run that waits sets one of the same single
 * values. A card that sets none (a list, a script, a create or a delete) is never left and never leaves another one. Pure.
 */

/**
 * The `n` of every card of `own` to leave for a later run. `later` holds the cards of the later records that will be tried,
 * oldest first. The cards of one record are judged against newer records only, so two cards of one reply do not compete, and a
 * card that is left itself claims nothing.
 */
export function overtakenCards(own: readonly PendingIrisItem[], later: readonly (readonly PendingIrisItem[])[]): Set<number> {
    const claimed = new Set<string>()
    const isLeft = (item: PendingIrisItem): boolean => item.left === 'overtaken' || (singleParts(item) ?? []).some((part) => claimed.has(part))
    for (let at = later.length - 1; at >= 0; at--) {
        const tried = later[at].filter((item) => !isLeft(item))
        for (const item of tried) {
            for (const part of singleParts(item) ?? []) {
                claimed.add(part)
            }
        }
    }
    return new Set(own.filter(isLeft).map((item) => item.n))
}
