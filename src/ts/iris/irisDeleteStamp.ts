/**
 * The stamp of a whole character, its chats included: what a schedule's delete suggestion was made against, and what the
 * delete compares before it trashes. It is taken over the character as a later load gives it, so one that was only put back
 * and loaded again, or loaded with its default fields filled, has the same stamp. Last use and trash time are left out.
 * Loaded only by dynamic import.
 */
import type { JsonObject } from '../storage/blockFrame'
import { applyCharacterDefaults } from '../storage/characterDefaults'
import type { character } from '../storage/database.svelte'
import { normalizeCharacterFromPlain } from '../storage/store2/codec/split'
import { toPlainJson } from '../storage/store2/codec/normalize'
import { jsonFingerprint } from './irisCardFacts'

/** The stamp of `slot`, which is not changed. Throws for a character that has no stored form. */
export function characterStamp(slot: character): string {
    // The plain form is a copy, so filling its default fields writes nothing into the live character.
    const plain = applyCharacterDefaults(toPlainJson(slot) as unknown as character) as character
    const stored = normalizeCharacterFromPlain(plain, plain.chaId, plain as unknown as JsonObject, 0).listOwner
    const { lastInteraction: _lastInteraction, trashTime: _trashTime, ...stamped } = stored
    return jsonFingerprint(stamped)
}
