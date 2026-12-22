import { slotConnection, type ConnectionHolder, type ServiceSlot } from 'src/ts/connections/connections'
import { connectionHasKey } from 'src/ts/connections/keyAccess'

/**
 * The settings-only side of the lore embedder gate: synchronous and value-free, so a settings component can import it
 * without the embedding runtime. It answers booleans and never reads a key's value.
 */

/** The key slot a hosted lore model sends with, or null for a model with no key (a local model) or none known. */
export function loreKeySlot(model: string): ServiceSlot | null {
    switch (model) {
        case 'ada':
        case 'openai3small':
        case 'openai3large':
            return 'supaMemoryKey'
        case 'voyageContext3':
        case 'voyageContext4':
            return 'voyageApiKey'
        default:
            return null
    }
}

/**
 * Whether the model's key slot holds a non-blank key. A model with no slot needs none. This cannot see the plaintext of a
 * wrapped key, so the lore embedder repeats the check against the value at request time.
 */
export function loreHasKey(model: string, db: ConnectionHolder): boolean {
    const slot = loreKeySlot(model)
    if (slot === null) return true
    const conn = slotConnection(db, slot)
    return conn !== undefined && connectionHasKey(conn)
}

/** The part of the database the owner check reads: a character or a group, each with its own Lore Plus switch. */
export interface LoreOwnerHolder {
    useExperimental?: boolean
    characters: ReadonlyArray<{ chaId?: string, lorePlus?: boolean } | null | undefined>
}

/** Whether the owner still has Lore Plus and the experimental features on, the two switches a send checks before lore runs. */
export function loreFillOwnerOn(db: LoreOwnerHolder, ownerKey: string): boolean {
    if (db.useExperimental !== true) return false
    return db.characters.some((c) => c?.chaId === ownerKey && c.lorePlus === true)
}
