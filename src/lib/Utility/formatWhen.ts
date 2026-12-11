/** The time a conversation was last updated, in the reader's own format. */
export function formatWhen(at: number): string {
    return new Date(at).toLocaleString()
}
