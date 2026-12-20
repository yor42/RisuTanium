import { REVEAL_MIN_LENGTH } from "./requestLogRedact";
import type { SecretFieldEntry } from "./secretFields";
import { secretFieldValues } from "./shareStrip";
import { splitKeys } from "./process/request/keyRing";
import { vaultKnownPlaintexts } from "./connections/keyVaultStore.svelte";

/** A PEM armour line (`-----BEGIN ...-----`, `-----END ...-----`): public framing, not part of a secret. */
export function isPemArmourLine(line: string): boolean {
    return /^-----(BEGIN|END)\b[^\n]*-----$/.test(line)
}

/**
 * The configured credential values of `db`, one per trimmed key line of at least `REVEAL_MIN_LENGTH` UTF-16 units,
 * followed by the vault plaintexts held in memory, in first-seen order without duplicates. `accept` narrows the
 * registry walk of the database fields; `keepLine` drops individual lines (vault plaintexts included) before the
 * length check. Values the vault has not decrypted this launch are not included.
 */
export function knownSecretValues(
    db: object,
    accept?: (entry: SecretFieldEntry) => boolean,
    keepLine?: (line: string) => boolean,
): string[] {
    const values = new Set<string>()
    const add = (source: string): void => {
        for (const line of splitKeys(source)) {
            const trimmed = line.trim()
            if (trimmed.length >= REVEAL_MIN_LENGTH && (!keepLine || keepLine(trimmed))) {
                values.add(trimmed)
            }
        }
    }
    for (const field of secretFieldValues(db, 'database', accept)) {
        add(field)
    }
    for (const plain of vaultKnownPlaintexts()) {
        add(plain)
    }
    return [...values]
}
