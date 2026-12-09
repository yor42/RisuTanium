// The worker of the lorebook find and replace. A backtracking pattern cannot be interrupted in the thread that runs it,
// so the page runs every job here and terminates the worker at its deadline. Nothing here touches a store.

import { replaceInTexts, type LoreRegexPattern } from './loreRegexCore'

export interface LoreRegexRequest extends LoreRegexPattern {
    id: number
    texts: string[]
}

export type LoreRegexReply =
    | { id: number; kind: 'done'; results: string[]; matchCount: number }
    | { id: number; kind: 'invalid'; message: string }

/** The worker's message handler; `reply` posts to the page. */
export function createLoreRegexHandler(reply: (message: LoreRegexReply) => void): (request: LoreRegexRequest) => void {
    return (request) => {
        const out = replaceInTexts(request.texts, request)
        if ('invalid' in out) reply({ id: request.id, kind: 'invalid', message: out.invalid })
        else reply({ id: request.id, kind: 'done', results: out.results, matchCount: out.matchCount })
    }
}

// Wires the handler only inside a worker; a page or a test that imports this module for the handler is untouched.
if (typeof document === 'undefined' && typeof self !== 'undefined' && typeof self.postMessage === 'function') {
    const handle = createLoreRegexHandler((message) => self.postMessage(message))
    self.onmessage = (event: MessageEvent<LoreRegexRequest>) => handle(event.data)
}
