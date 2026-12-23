import { IRIS_CREATE_TOOL, IRIS_DELETE_TOOL, type DecidedIrisItem } from '../process/utility/conversations/irisCards'

/** Where the character a decided create or delete card names stands now in the library. */
export type LifecycleSubjectState = 'listed' | 'trashed' | 'gone'

/**
 * The live library state of the character a decided lifecycle card is about, or null for any other item. It is display only: the
 * stored item is never changed. The subject of a create is the `chaId` its `parts` hold, that of a delete is its target. It reads
 * each slot's `chaId` and `trashTime` synchronously, so an effect calling it tracks them. A slot of the list may be null.
 * Pure leaf, so the card list can import it without the library graph.
 */
export function lifecycleSubjectState(
    item: DecidedIrisItem,
    characters: readonly ({ chaId?: string, trashTime?: number } | null | undefined)[],
): LifecycleSubjectState | null {
    if (item.outcome !== 'applied') {
        return null
    }
    let subject: string
    if (item.tool === IRIS_CREATE_TOOL) {
        if (typeof item.parts.created !== 'string') {
            return null
        }
        subject = item.parts.created
    } else if (item.tool === IRIS_DELETE_TOOL) {
        if (item.target.k !== 'character') {
            return null
        }
        subject = item.target.id
    } else {
        return null
    }
    let found = false
    for (const slot of characters) {
        if (slot?.chaId !== subject) {
            continue
        }
        found = true
        if (!slot.trashTime) {
            return 'listed'
        }
    }
    return found ? 'trashed' : 'gone'
}
