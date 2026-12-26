/**
 * The state of the chat-opening mark that the parser and the modules around it share. It imports nothing, so
 * the parser, the memory keep and the send gate gain no dependency on the chat surface or the storage code
 * through it.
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

/** The question about an unfinished chat while it is on screen or queued. `askedBy` names who asked for the open. */
export interface PendingChatQuestion {
    chaId: string
    chatId: string
    askedBy: 'character' | 'chat'
    controller: AbortController
}

let pendingQuestion: PendingChatQuestion | null = null

export function pendingChatQuestion(): PendingChatQuestion | null {
    return pendingQuestion
}

export function setPendingChatQuestion(question: PendingChatQuestion): void {
    pendingQuestion = question
}

/** Clears the stored question only while it is still `question`: a newer one belongs to its own asker. */
export function clearPendingChatQuestion(question: PendingChatQuestion): void {
    if (pendingQuestion === question) {
        pendingQuestion = null
    }
}

/**
 * Takes the pending question off the screen; it counts as Cancel. `only` limits it to a question one kind of
 * open asked. The object stays until its asker clears it.
 */
export function withdrawChatQuestion(only?: PendingChatQuestion['askedBy']): void {
    if (only === undefined || pendingQuestion?.askedBy === only) {
        pendingQuestion?.controller.abort()
    }
}

/** The chat shown as plain text; it applies only while no character is selected. */
let plainTarget = $state.raw<{ chaId: string, chatId: string } | null>(null)
let plainTargetNow: { chaId: string, chatId: string } | null = null

export function plainChatTarget(): { chaId: string, chatId: string } | null {
    return plainTarget
}

/** The same target without reading rune state: for a gate that must not become a dependency. */
export function plainChatTargetNow(): { chaId: string, chatId: string } | null {
    return plainTargetNow
}

export function setPlainChatTarget(target: { chaId: string, chatId: string } | null): void {
    plainTargetNow = target
    plainTarget = target
}
