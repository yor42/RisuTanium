import { restoreArchivedForWriteQuiet } from '../process/coldCharacterAccess'
import { findChaIdHolders } from '../process/coldCharacterRestore'
import { lorebookRepairNeed } from '../process/moduleLorebookRepair'
import type { RisuModule } from '../process/modules'
import type { character, groupChat } from '../storage/database.svelte'
import { isModuleStub } from '../storage/moduleStub'
import { ModuleAcquireError, ModuleLoadError, acquireModule } from '../storage/store2/moduleAcquire'
import { DBState } from '../stores.svelte'
import { moduleSlotsWithId } from '../studio/edit/assetSetters'

/**
 * Reaching the full body of a character or a module that the plugin import writes into, without alerting the user:
 * every failure comes back as a classified skip for the run to count. A full owner is never a stub, and the caller
 * writes only through `liveFullOwner`, read with no await between that read and the write, because an await may let the
 * put-back swap the owner back into a stub.
 */

export type OwnerRef = { kind: 'character', chaId: string } | { kind: 'module', id: string }

/** Why an owner could not be used. The run maps each to a count label. */
export type SkipReason = 'shared-id' | 'deleted' | 'could-not-be-loaded' | 'changed-outside'

/** A held owner. A character's `release` does nothing; a module's ends its in-use hold and is idempotent. `loadedHere` is true when this call brought the body in from a stub. */
export type Acquired = { ref: OwnerRef, release(): void, loadedHere: boolean }

/** `transient` failures may succeed on a later run; `nominate` asks the caller to still nominate the owner for put-back, because this call loaded it. */
export type AcquireFailure = { status: 'skip', reason: SkipReason, transient: boolean, nominate: boolean }

export type LiveFullOwner =
    | { kind: 'character', index: number, holder: character | groupChat }
    | { kind: 'module', index: number, slot: RisuModule }

function skip(reason: SkipReason, transient: boolean, nominate = false): AcquireFailure {
    return { status: 'skip', reason, transient, nominate }
}

const NO_RELEASE = (): void => {}

async function acquireCharacter(chaId: string): Promise<Acquired | AcquireFailure> {
    const target = await restoreArchivedForWriteQuiet(chaId)
    if (target.status === 'ready') {
        return { ref: { kind: 'character', chaId }, release: NO_RELEASE, loadedHere: target.restoredHere }
    }
    if (target.status === 'gone') {
        return target.holderRemains ? skip('could-not-be-loaded', true) : skip('deleted', false)
    }
    return target.reason === 'ambiguous' ? skip('shared-id', false) : skip('could-not-be-loaded', true)
}

async function acquireOwnedModule(id: string, signal: AbortSignal): Promise<Acquired | AcquireFailure> {
    // Two holders of an id are never written: the runtime and the store pick the first one, so the other is read-only.
    const holders = moduleSlotsWithId(DBState.db.modules, id)
    if (holders.length === 0) {
        return skip('deleted', false)
    }
    if (holders.length > 1) {
        return skip('shared-id', false)
    }
    const loadedHere = isModuleStub(holders[0].module)
    let held: { module: RisuModule, release: () => void } | null
    try {
        held = await acquireModule(id, signal)
    } catch (error) {
        if (error instanceof ModuleLoadError && error.reason === 'edited') {
            return skip('changed-outside', false)
        }
        if (error instanceof ModuleAcquireError) {
            return skip('could-not-be-loaded', true)
        }
        throw error
    }
    if (held === null) {
        return skip('could-not-be-loaded', true)
    }
    // The loader installs a body whose lorebook repair the person declined. Writing it would save the damaged list again.
    if (loadedHere && lorebookRepairNeed(held.module) === 'ask') {
        held.release()
        return skip('could-not-be-loaded', true, true)
    }
    return { ref: { kind: 'module', id }, release: held.release, loadedHere }
}

/** Makes the owner a full one and holds it (a module's hold ends with `release`). Errors other than a load failure of the owner propagate. */
export function fullOwnerForWrite(ref: OwnerRef, signal: AbortSignal): Promise<Acquired | AcquireFailure> {
    return ref.kind === 'character' ? acquireCharacter(ref.chaId) : acquireOwnedModule(ref.id, signal)
}

/** The owner now, found by its id: null unless exactly one slot holds it and that slot is a full body. Synchronous, so the caller writes in the same stretch. */
export function liveFullOwner(ref: OwnerRef): LiveFullOwner | null {
    if (ref.kind === 'character') {
        const holders = findChaIdHolders(ref.chaId)
        if (holders.length !== 1) {
            return null
        }
        const holder = DBState.db.characters[holders[0]]
        return holder.coldstorage ? null : { kind: 'character', index: holders[0], holder }
    }
    const slots = moduleSlotsWithId(DBState.db.modules, ref.id)
    if (slots.length !== 1 || isModuleStub(slots[0].module)) {
        return null
    }
    return { kind: 'module', index: slots[0].index, slot: slots[0].module as RisuModule }
}
