/**
 * How the Iris tools of an app-data run reach a character by its chaId, and how their text is redacted. Loaded only by
 * dynamic import from `IrisClient.callTool`, so `irisTarget.ts` stays a type-only leaf and the static Iris graph holds no
 * database value. A run nobody watches reads a placeholder character as a copy; the character list is never changed.
 */
import type { ToolLoopState } from '../../request/toolLoop'
import type { character } from '../../../storage/database.svelte'
import type { IrisCharacterLookup } from '../../../iris/irisTarget'
import { DBState } from '../../../stores.svelte'
import type { DeletableLookup, NamedCharacter } from '../../../iris/irisLifecycleTools'
import { isHiddenSystemCharacter } from '../../../hiddenCharacters'
import { admitItem, listable, loadAdmitted, type Slot } from './appDataAdmit'
import { buildRedactor, type Redactor } from './appDataRedact'
import { noteRememberedRead, scopeOf } from './appDataRun'

/** The `coldstorage` value of a placeholder, or '' for a loaded character. */
function placeholderOf(slot: Slot): string {
    const stub: unknown = (slot as { coldstorage?: unknown }).coldstorage
    return typeof stub === 'string' ? stub : ''
}

/**
 * Resolves a chaId for `loop` at call time: a listable character (not a group, not trashed, the only holder of its id) inside
 * the run's scope, that is resident. A cold store2 stub is refused here as `loadAdmitted` refuses it, because a stub has no
 * content to snapshot, unless `copyOf` gives the copy of that placeholder.
 */
export function characterIdLookup(loop: ToolLoopState, copyOf?: (slot: Slot) => character | null): IrisCharacterLookup {
    return (chaId) => {
        const slots = DBState.db.characters ?? []
        const slot = slots.find((candidate) => candidate?.chaId === chaId)
        if (slot === undefined || admitItem(slot, slots, scopeOf(loop)) === null) {
            return null
        }
        if (placeholderOf(slot) !== '') {
            return copyOf?.(slot) ?? null
        }
        return slot as character
    }
}

/** The copy of a placeholder target, or that it is private, for as long as the slot holds the placeholder `cold`. */
export interface TargetCopy {
    readonly chaId: string
    readonly cold: string
    /** Null when the character behind the placeholder is private; nothing of it is kept. */
    readonly character: character | null
}

/** Whether `copy` still stands for `slot`. */
export function copyHolds(copy: TargetCopy | undefined, slot: Slot): copy is TargetCopy {
    return copy !== undefined && copy.chaId === slot.chaId && copy.cold === placeholderOf(slot)
}

/**
 * Reads the placeholder that holds `chaId` as a copy, if it is in the run's scope. `held` is returned unchanged while it
 * still stands. Null for a loaded character, one outside the scope or one that cannot be read.
 */
export async function loadTargetCopy(loop: ToolLoopState, chaId: string, held: TargetCopy | undefined): Promise<TargetCopy | null> {
    const slots = DBState.db.characters ?? []
    const slot = slots.find((candidate) => candidate?.chaId === chaId)
    const item = slot === undefined ? null : admitItem(slot, slots, scopeOf(loop))
    if (slot === undefined || item === null) {
        return null
    }
    const cold = placeholderOf(slot)
    if (cold === '') {
        return null
    }
    if (copyHolds(held, slot)) {
        return held
    }
    const loaded = await loadAdmitted(item, 'info', { db: DBState.db })
    if (loaded.status === 'ok') {
        return { chaId, cold, character: loaded.source.character }
    }
    return loaded.status === 'private' ? { chaId, cold, character: null } : null
}

/**
 * The character a delete of a run nobody watches names, admitted as `byId` admits it, as plain JSON: a placeholder is read
 * as a copy, a loaded character in place. It never depends on which character the run has opened.
 */
export async function namedCharacterCopy(loop: ToolLoopState, chaId: string): Promise<NamedCharacter> {
    const slots = DBState.db.characters ?? []
    const slot = slots.find((candidate) => candidate?.chaId === chaId)
    const item = slot === undefined || !deletableSlot(slot, slots) ? null : admitItem(slot, slots, scopeOf(loop))
    if (item === null) {
        return { status: 'not-loaded' }
    }
    const loaded = await loadAdmitted(item, 'info', { db: DBState.db })
    if (loaded.status !== 'ok') {
        return { status: loaded.status === 'private' ? 'private' : 'not-loaded' }
    }
    const { toPlainJson } = await import('../../../storage/store2/codec/normalize')
    return { status: 'ok', character: toPlainJson(loaded.source.character) as unknown as character }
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
