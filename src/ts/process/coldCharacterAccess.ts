import { DBState } from "../stores.svelte"
import { alertError } from "../alert"
import type { character, groupChat } from "../storage/database.svelte"
import { applyCharacterDefaults } from "../storage/characterDefaults"
import { findChaIdHolders, readColdCharacterCopy, restoreColdCharacter, restoreFailureReason, type ColdRestoreFailure } from "./coldCharacterRestore"
import { namedRestoreFailureText, restoreFailureName } from "./coldRestoreText"

/**
 * How a plugin call or an MCP tool reaches an archived character (a stub in
 * `DBState.db.characters` whose full data lives in a cold-storage unit):
 * reading it from a copy without installing it, or restoring it before a
 * write. Both fail to their caller with a message, and the user is told once,
 * by name, here; the shared restore is asked to stay quiet.
 *
 * Like `coldCharacterRestore.ts`, this module must not import `characters.ts`
 * or `index.svelte.ts`: `v3.svelte.ts` and the MCP modules load it, and
 * `v3.svelte.ts` sits in a load-time cycle through `index.svelte.ts`. It does not format a
 * restored character and does not change its `lastInteraction`; opening a
 * character is what does both (`changeChar`).
 */

type Slot = character | groupChat

/** A stub that could not be used: `message` is the text the user was shown, and what the caller reports. */
export interface ColdAccessFailure {
    status: 'failed'
    message: string
}

/**
 * Shows the user one alert naming `stub`, with the wording that fits `reason`,
 * and returns it as a failure. For a caller that restored with `quiet` and
 * reports the failure itself.
 */
export function alertNamedRestoreFailure(stub: Slot, reason: ColdRestoreFailure): ColdAccessFailure {
    const message = namedRestoreFailureText(restoreFailureName(stub), reason)
    alertError(message)
    return { status: 'failed', message }
}

/**
 * The full character in `stub`'s unit as an independent copy. `stub` stays in
 * its slot and nothing is marked for save. On a missing, unreadable (including
 * a page with no storage for archived data, a copy that does not decode and a
 * key that cannot be a storage name) or
 * mismatched unit the user gets one alert naming the character, worded for
 * that reason, and `message` is what the caller reports.
 */
export async function readArchivedCharacter(stub: Slot): Promise<{ status: 'ok', character: Slot } | ColdAccessFailure> {
    const copy = await readColdCharacterCopy(stub)
    if (copy.status === 'ok') {
        // The copy is the caller's own: giving it the defaults shows a plugin
        // or tool the shape of an in-memory character and writes nothing.
        applyCharacterDefaults(copy.character)
        return copy
    }
    return alertNamedRestoreFailure(stub, restoreFailureReason(copy))
}

export type ColdWriteTarget =
    /** `character` is the live full character holding the `chaId`, at `index` in `DBState.db.characters`. */
    | { status: 'ready', character: Slot, index: number }
    /** No character holds the `chaId` any more. Nothing was written or shown. */
    | { status: 'gone' }
    | ColdAccessFailure

/** The live holder of `chaId` when exactly one character holds it. */
function soleHolder(chaId: string): { status: 'found', index: number, holder: Slot } | { status: 'gone' } | { status: 'ambiguous', holder: Slot } {
    const holders = findChaIdHolders(chaId)
    if (holders.length === 0) {
        return { status: 'gone' }
    }
    const holder = DBState.db.characters[holders[0]]
    if (holders.length > 1) {
        return { status: 'ambiguous', holder }
    }
    return { status: 'found', index: holders[0], holder }
}

/**
 * Makes the character holding `chaId` a full one, restoring it from its unit
 * first when it is a stub, and returns it found again by `chaId` (an index or
 * object taken before the read may be stale). A full holder is returned as it
 * is. On a failed restore the stub is left unchanged and the user gets one
 * alert naming the character. The returned character has the defaults applied.
 * The defaults live in the holder and are saved when a later write changes or
 * marks the character. A plugin write that keeps the holder unchanged does not
 * save them, and the next open fills them again.
 */
export async function restoreArchivedForWrite(chaId: string): Promise<ColdWriteTarget> {
    let failure: ColdAccessFailure | null = null
    const result = await restoreForWriteCore(chaId, (holder, reason) => {
        failure = alertNamedRestoreFailure(holder, reason)
    })
    if (result.status === 'refused') {
        return failure ?? { status: 'failed', message: '' }
    }
    if (result.status === 'gone') {
        return { status: 'gone' }
    }
    return { status: 'ready', character: result.character, index: result.index }
}

export type QuietWriteTarget =
    /** `restoredHere` is true when the holder was a stub at entry. */
    | { status: 'ready', character: Slot, index: number, restoredHere: boolean }
    /** No full holder is left to write into; `holderRemains` is true when a placeholder still holds the `chaId`. */
    | { status: 'gone', holderRemains: boolean }
    | { status: 'refused', reason: ColdRestoreFailure }

/** `restoreArchivedForWrite` for a caller that reports every outcome itself: the user is never alerted by it. */
export function restoreArchivedForWriteQuiet(chaId: string): Promise<QuietWriteTarget> {
    return restoreForWriteCore(chaId, () => {})
}

/** The one restore-for-write path; `report` is called once, with the holder and the reason, for each refusal and ambiguity. */
async function restoreForWriteCore(
    chaId: string,
    report: (holder: Slot, reason: ColdRestoreFailure) => void,
): Promise<QuietWriteTarget> {
    const before = soleHolder(chaId)
    if (before.status === 'gone') {
        return { status: 'gone', holderRemains: false }
    }
    if (before.status === 'ambiguous') {
        report(before.holder, 'ambiguous')
        return { status: 'refused', reason: 'ambiguous' }
    }
    const restoredHere = !!before.holder.coldstorage
    if (restoredHere) {
        const outcome = await restoreColdCharacter(before.holder, { byChaId: true, quiet: true })
        if (outcome.status === 'gone') {
            return { status: 'gone', holderRemains: findChaIdHolders(chaId).length > 0 }
        }
        if (outcome.status === 'refused') {
            report(before.holder, outcome.reason)
            return { status: 'refused', reason: outcome.reason }
        }
    }
    const after = soleHolder(chaId)
    if (after.status === 'gone') {
        return { status: 'gone', holderRemains: false }
    }
    if (after.status === 'ambiguous') {
        report(after.holder, 'ambiguous')
        return { status: 'refused', reason: 'ambiguous' }
    }
    if (after.holder.coldstorage) {
        // A placeholder has no full data to write into.
        return { status: 'gone', holderRemains: true }
    }
    // The installed character may lack fields the caller reads. Filling them
    // here is a memory change: it is saved when the caller's write marks the
    // character, and the next open fills them again.
    applyCharacterDefaults(after.holder)
    return { status: 'ready', character: after.holder, index: after.index, restoredHere }
}
