/**
 * Redaction of app-data text. The known-value set of one item is the configured credentials of the database (no field
 * filter, PEM armour lines dropped), the credentials of every preset, and the credentials the item's own character
 * carries. Values the key vault has not decrypted this launch are not in it.
 */
import { isPemArmourLine, knownSecretValues } from '../../../knownSecretValues'
import { REVEAL_MIN_LENGTH, compileKnownSecrets } from '../../../requestLogRedact'
import { secretFieldValues } from '../../../shareStrip'
import { splitKeys } from '../../request/keyRing'

export type Redactor = (text: string) => string

function addLines(into: Set<string>, sources: readonly string[]): void {
    for (const source of sources) {
        for (const line of splitKeys(source)) {
            const trimmed = line.trim()
            if (trimmed.length >= REVEAL_MIN_LENGTH && !isPemArmourLine(trimmed)) {
                into.add(trimmed)
            }
        }
    }
}

function presetsOf(db: object): object[] {
    const presets: unknown = (db as { botPresets?: unknown }).botPresets
    if (!Array.isArray(presets)) {
        return []
    }
    return presets.filter((preset): preset is object => typeof preset === 'object' && preset !== null)
}

/** The values to redact in the text of one item: `character` is that item's own character, or null for a database-only set. */
export function appDataSecretValues(db: object, character: object | null): string[] {
    const values = new Set<string>(knownSecretValues(db, undefined, (line) => !isPemArmourLine(line)))
    for (const preset of presetsOf(db)) {
        addLines(values, secretFieldValues(preset, 'botPreset'))
    }
    if (character) {
        addLines(values, secretFieldValues(character, 'character'))
    }
    return [...values]
}

/** A text redactor for one item (`character`, or null for names and other database-level text). */
export function buildRedactor(db: object, character: object | null): Redactor {
    const known = compileKnownSecrets(appDataSecretValues(db, character))
    return (text) => known.apply(text)
}
