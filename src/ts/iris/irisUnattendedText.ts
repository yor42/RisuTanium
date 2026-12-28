/**
 * The sentences of the Iris tool definitions and results that are true only when a person answers a card, and what they
 * say instead in a run nobody watches. One list for both, so an attended run keeps every sentence unchanged. A leaf: it
 * imports nothing.
 */

const AFTER_REPLY = 'The app applies it after this reply. If the text was changed meanwhile, it stays a suggestion; a later run sees the outcome as a [Note] line.'

export const UNATTENDED_WORDING: readonly (readonly [string, string])[] = [
    ['Nothing changes until the user taps Apply on the suggestion card; you then see the outcome as a [Note] line.', AFTER_REPLY],
    ['Nothing changes until the user reads the code, ticks the confirmation and taps Apply on the suggestion card; you then see the outcome as a [Note] line.', AFTER_REPLY],
    ['Nothing has changed; the user applies or discards it and you will see the outcome as a [Note] line.', AFTER_REPLY],
    ['Nothing has changed; the user must read and confirm the code, then apply or discard it, and you will see the outcome as a [Note] line.', AFTER_REPLY],
    [' The card can be applied only while that character is open.', ''],
    [' It may ask the user first.', ''],
    [' The module is applied only while a character that uses it is open.', ''],
    [' The user reads it in full and confirms it before it applies.', ''],
    ['when the user applies the card', 'when the app applies the card'],
    ['too many suggestions are already waiting for the user, so nothing is pending. Wait for the user to decide on them.', 'this reply has reached the limit for suggestions, so nothing is pending. Do not suggest more in this reply.'],
    ['a delete is already waiting for the user\'s decision, so nothing more is pending. Wait for the user to decide on it.', 'this reply has reached the limit for delete suggestions, so nothing more is pending.'],
    ['a new character is already waiting for the user\'s decision, so nothing more is pending. Wait for the user to decide on it.', 'this reply has reached the limit for new-character suggestions, so nothing more is pending.'],
]

/** `text` with every sentence of `UNATTENDED_WORDING` replaced. */
export function unattendedText(text: string): string {
    return UNATTENDED_WORDING.reduce((held, [from, to]) => held.split(from).join(to), text)
}

/** A copy of a tool definition's text or schema with every string passed through `unattendedText`. */
export function unattendedSchema(value: unknown): unknown {
    if (typeof value === 'string') {
        return unattendedText(value)
    }
    if (Array.isArray(value)) {
        return value.map(unattendedSchema)
    }
    if (typeof value === 'object' && value !== null) {
        return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, unattendedSchema(inner)]))
    }
    return value
}
