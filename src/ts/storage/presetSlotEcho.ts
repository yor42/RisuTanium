import { sameJsonValue } from './store2/codec/normalize'

/**
 * The one-shot fingerprint of the preset list as the slot sync left it. The preset effect (dbChangeEffects) compares the
 * value it reads after the flush with it: an equal value is the sync's own write coming back through the effect, which
 * needs no pass of its own because the pass that made the write encodes it. Any other value, or any run after the
 * fingerprint was taken, is an ordinary change.
 *
 * Kept apart from presetSlotSync so that the change effects import nothing heavy. The arguments are snapshot values
 * that only `sameJsonValue` reads, so they are `object` and `unknown`.
 */
interface Echo {
    db: object
    list: unknown
    id: unknown
}

let echo: Echo | null = null

/** Records the list and id the sync left behind; replaces an earlier fingerprint. */
export function armPresetSlotEcho(db: object, list: unknown, id: unknown): void {
    echo = { db, list, id }
}

/**
 * Whether the list and id read now equal the fingerprint, on the same database object. The fingerprint is consumed by
 * every call, so it answers at most once.
 */
export function takePresetSlotEcho(db: object, list: unknown, id: unknown): boolean {
    const held = echo
    echo = null
    return held !== null && held.db === db && Object.is(held.id, id) && sameJsonValue(held.list, list)
}

export function clearPresetSlotEcho(): void {
    echo = null
}
