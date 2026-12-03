/**
 * Whose voice the built-in assistant answers in. The choice is a setting; the rules, tools and what the assistant can
 * read are the same in both. This file has no imports so every surface can read it without pulling the language
 * tables in.
 */
export type IrisPersona = 'iris' | 'plain'

/**
 * The persona a database selects. Only the exact stored value 'plain' is plain: a missing field, `null` and anything
 * else read as Iris, and the reader never writes, so an unknown stored value is left as it is.
 */
export function irisPersonaOf(db: { assistantPersona?: unknown } | null | undefined): IrisPersona {
    return db?.assistantPersona === 'plain' ? 'plain' : 'iris'
}
