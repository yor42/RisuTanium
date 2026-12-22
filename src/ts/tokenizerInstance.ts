// The page's single tokenizer client, kept apart from tokenizer.ts so a module that only counts Voyage tokens does not
// import the chat tokenizer's database, request and plugin graph.

import { createTokenizerEngines } from "./tokenizerEngines";
import { createTokenizerClient, createTokenizerWorkerPort } from "./tokenizerWorkerClient";

// The libraries run in a worker that is terminated when idle; the page's own engines are the fallback.
export const tokenizerClient = createTokenizerClient({
    fallback: createTokenizerEngines(),
    spawn: createTokenizerWorkerPort,
})

/** Voyage token count of one text; rejects when the vocabulary cannot be loaded. */
export async function countVoyageTokens(text: string): Promise<number> {
    return (await tokenizerClient.encode({kind: 'voyage'}, text)).length
}
