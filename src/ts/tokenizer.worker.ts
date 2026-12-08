// The tokenizer worker: encodes one text per request with the page's own engine code and answers the ids.
// It holds no state but the loaded libraries; the page terminates it after a quiet period.

import { createTokenizerEngines, type TokenizerEngines } from './tokenizerEngines'
import type { TokenizerWorkerReply, TokenizerWorkerRequest } from './tokenizerWorkerClient'

/** The worker's message handler; `reply` posts to the page. */
export function createTokenizerWorkerHandler(
    engines: TokenizerEngines,
    reply: (message: TokenizerWorkerReply) => void,
): (message: TokenizerWorkerRequest) => Promise<void> {
    return async ({ id, request, text }) => {
        try {
            reply({ id, ok: true, result: await engines.encode(request, text) })
        } catch (error) {
            reply({ id, ok: false, message: error instanceof Error ? error.message : String(error) })
        }
    }
}

// Wires the handler only inside a worker; a page or a test that imports this module for the handler is untouched.
if (typeof document === 'undefined' && typeof self !== 'undefined' && typeof self.postMessage === 'function') {
    const handle = createTokenizerWorkerHandler(createTokenizerEngines(), (message) => self.postMessage(message))
    self.onmessage = (event: MessageEvent<TokenizerWorkerRequest>) => { void handle(event.data) }
}
