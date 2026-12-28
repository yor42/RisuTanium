// The id of the character a synchronous Iris write block names for the duration of that block, and null at every other
// time. A leaf with no imports, so a settings Apply loads no Studio code through it. It is a plain variable, not reactive
// state: it is set and cleared inside one call, so nothing observes it and no effect depends on it.

let granted: string | null = null

/** The character a Studio write may address although it is not selected, or null. */
export function grantedCharacterId(): string | null {
    return granted
}

/**
 * Runs the synchronous `fn` with `chaId` as a character write target and clears the grant afterwards, also when `fn` throws.
 * A grant inside a grant is refused (the call returns false and `fn` does not run), so one block can never widen another.
 * The selection and the Studio screen are never touched.
 */
export function withCharacterWriteGrant(chaId: string, fn: () => void): boolean {
    if (granted !== null) return false
    granted = chaId
    try {
        fn()
    } finally {
        granted = null
    }
    return true
}
