/**
 * The state of the chat-opening mark that the parser and the modules around it share. It imports nothing, so
 * the parser gains no dependency on the chat surface or the storage code through it.
 */

let chatParseNote: (() => void) | null = null

/** Installs what a parse tells; null installs nothing. The installed function must never throw. */
export function installChatParseNote(note: (() => void) | null): void {
    chatParseNote = note
}

/** The parser's call at the start of a parse. Without an installed function it is one null check. */
export function noteChatParse(): void {
    chatParseNote?.()
}
