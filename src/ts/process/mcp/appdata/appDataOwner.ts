/**
 * How the Iris tools of an app-data run reach a character by its chaId, and how their text is redacted. Loaded only by
 * dynamic import from `IrisClient.callTool`, so `irisTarget.ts` stays a type-only leaf and the static Iris graph holds no
 * database value.
 */
import type { ToolLoopState } from '../../request/toolLoop'
import type { character } from '../../../storage/database.svelte'
import type { IrisCharacterLookup } from '../../../iris/irisTarget'
import { DBState } from '../../../stores.svelte'
import type { DeletableLookup } from '../../../iris/irisLifecycleTools'
import { isHiddenSystemCharacter } from '../../../hiddenCharacters'
import { admitItem, listable, type Slot } from './appDataAdmit'
import { buildRedactor, type Redactor } from './appDataRedact'
import { noteRememberedRead, scopeOf } from './appDataRun'

/**
 * Resolves a chaId for `loop` at call time: a listable character (not a group, not trashed, the only holder of its id) inside
 * the run's scope, that is resident. A cold store2 stub is refused here as `loadAdmitted` refuses it, because a stub has no
 * content to snapshot.
 */
export function characterIdLookup(loop: ToolLoopState): IrisCharacterLookup {
    return (chaId) => {
        const slots = DBState.db.characters ?? []
        const slot = slots.find((candidate) => candidate?.chaId === chaId)
        if (slot === undefined || admitItem(slot, slots, scopeOf(loop)) === null) {
            return null
        }
        const stub: unknown = (slot as { coldstorage?: unknown }).coldstorage
        if (typeof stub === 'string' && stub !== '') {
            return null
        }
        return slot as character
    }
}

/**
 * Whether a delete may name `slot`: a listable character (not a group, not trashed, the only holder of its id) that is not a
 * hidden system character. A private character and a cold store2 stub qualify; the card reads a stub as not resident.
 */
export function deletableSlot(slot: Slot | null | undefined, slots: readonly Slot[]): slot is character {
    return listable(slot, slots) && !isHiddenSystemCharacter(slot)
}

/**
 * Which characters a delete suggestion of `loop` may name: `byId` finds a character inside the run's scope by its chaId, and
 * `owner` says whether the run's own character may be named (it is in scope by being the run's target).
 */
export function deletableLookup(loop: ToolLoopState, tool: string): DeletableLookup {
    return {
        byId: (chaId) => {
            const slots = DBState.db.characters ?? []
            const slot = slots.find((candidate) => candidate?.chaId === chaId)
            if (slot === undefined || admitItem(slot, slots, scopeOf(loop)) === null || !deletableSlot(slot, slots)) {
                return null
            }
            noteRememberedRead(loop, tool, chaId)
            return slot
        },
        owner: (slot) => deletableSlot(slot, DBState.db.characters ?? []),
    }
}

/** The redactor for text about `owner` (or database-level text when null), built from the configured secrets now. */
export function appDataRedactorFor(owner: character | null): Redactor {
    return buildRedactor(DBState.db, owner)
}
