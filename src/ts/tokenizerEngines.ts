// The three tokenizer libraries behind one request shape. Nothing here reads the database, a store or a
// plugin, so the same code runs on the page (the fallback) and inside the tokenizer worker, and a text
// encodes to the same ids on both.

import type { Tiktoken } from "@dqbd/tiktoken";
import type { Tokenizer } from "@mlc-ai/web-tokenizers";
import type { GemmaTokenizer } from "@huggingface/transformers";

export type TokenEncoding = number[] | Uint32Array | Int32Array

export type WebTokenizerType = 'novellist'|'claude'|'novelai'|'llama'|'mistral'|'llama3'|'gemma'|'cohere'|'googleCloud'|'DeepSeek'|'DeepSeekV4'|'GLM4'|'GLM5'

export type TokenizerRequest =
    | { kind: 'tik', model: string }
    | { kind: 'web', type: WebTokenizerType }
    | { kind: 'gemma' }
    | { kind: 'voyage' }

export interface TokenizerEngines {
    encode(request: TokenizerRequest, text: string): Promise<TokenEncoding>
}

/** One set of loaded libraries; each owner (the page, the worker) keeps its own. */
export function createTokenizerEngines(): TokenizerEngines {
    let tikParser: Tiktoken = null
    let tokenizersTokenizer: Tokenizer = null
    let tokenizersType: WebTokenizerType = null
    let lastTikModel = 'cl100k_base'
    let gemmaTokenizer: GemmaTokenizer = null
    // Its own slot, so counting for an embedding never evicts the chat tokenizer held in `tokenizersTokenizer`.
    let voyageLoad: Promise<Tokenizer> | null = null

    // The slot is assigned before the first await, so concurrent calls share one load; a failed load frees the slot for the next call.
    function voyageTokenizer(): Promise<Tokenizer> {
        if(!voyageLoad){
            const load = (async () => {
                const {Tokenizer} = await import('@mlc-ai/web-tokenizers')
                const res = await fetch("/token/voyage/tokenizer.json")
                if(!res.ok){
                    throw new Error(`Voyage tokenizer download failed: ${res.status}`)
                }
                return await Tokenizer.fromJSON(await res.arrayBuffer())
            })()
            voyageLoad = load
            load.catch(() => {
                if(voyageLoad === load){
                    voyageLoad = null
                }
            })
        }
        return voyageLoad
    }

    async function gemmaTokenize(text: string) {
        if(!gemmaTokenizer){
            const {GemmaTokenizer} = await import('@huggingface/transformers')
            gemmaTokenizer = new GemmaTokenizer(
                await (await fetch("/token/llama/llama3.json")
            ).json(), {})
        }
        return gemmaTokenizer.encode(text)
    }

    async function tikJS(text: string, model = 'cl100k_base') {
        if(!tikParser || lastTikModel !== model){
            tikParser?.free()
            if(model === 'cl100k_base'){
                const {Tiktoken} = await import('@dqbd/tiktoken')
                const cl100k_base = await import("@dqbd/tiktoken/encoders/cl100k_base.json");
                lastTikModel = model

                tikParser = new Tiktoken(
                    cl100k_base.bpe_ranks,
                    cl100k_base.special_tokens,
                    cl100k_base.pat_str
                );
            }
            if(model === 'o200k_base'){
                const {Tiktoken} = await import('@dqbd/tiktoken')
                const o200k_base = await import("src/etc/o200k_base.json");
                lastTikModel = model
                tikParser = new Tiktoken(
                    o200k_base.bpe_ranks,
                    o200k_base.special_tokens,
                    o200k_base.pat_str
                );
            }
        }
        return tikParser.encode(text)
    }

    async function tokenizeWebTokenizers(text: string, type: WebTokenizerType) {
        if(type !== tokenizersType || !tokenizersTokenizer){
            const webTokenizer = await import('@mlc-ai/web-tokenizers')
            switch(type){
                case "novellist":
                    tokenizersTokenizer = await webTokenizer.Tokenizer.fromSentencePiece(
                        await (await fetch("/token/trin/spiece.model")
                    ).arrayBuffer())
                    break
                case "claude":
                    tokenizersTokenizer = await webTokenizer.Tokenizer.fromJSON(
                        await (await fetch("/token/claude/claude.json")
                    ).arrayBuffer())
                    break
                case 'llama3':
                    tokenizersTokenizer = await webTokenizer.Tokenizer.fromJSON(
                        await (await fetch("/token/llama/llama3.json")
                    ).arrayBuffer())
                    break
                case 'cohere':
                    tokenizersTokenizer = await webTokenizer.Tokenizer.fromJSON(
                        await (await fetch("/token/cohere/tokenizer.json")
                    ).arrayBuffer())
                    break
                case 'novelai':
                    tokenizersTokenizer = await webTokenizer.Tokenizer.fromSentencePiece(
                        await (await fetch("/token/nai/nerdstash_v2.model")
                    ).arrayBuffer())

                    break
                case 'llama':
                    tokenizersTokenizer = await webTokenizer.Tokenizer.fromSentencePiece(
                        await (await fetch("/token/llama/llama.model")
                    ).arrayBuffer())
                    break
                case 'mistral':
                    tokenizersTokenizer = await webTokenizer.Tokenizer.fromSentencePiece(
                        await (await fetch("/token/mistral/tokenizer.model")
                    ).arrayBuffer())
                    break
                case 'gemma':
                    tokenizersTokenizer = await webTokenizer.Tokenizer.fromSentencePiece(
                        await (await fetch("/token/gemma/tokenizer.model")
                    ).arrayBuffer())
                    break
                case 'DeepSeek':
                    tokenizersTokenizer = await webTokenizer.Tokenizer.fromJSON(
                        await (await fetch("/token/deepseek/tokenizer.json")
                    ).arrayBuffer())
                    break
                case 'DeepSeekV4':
                    tokenizersTokenizer = await webTokenizer.Tokenizer.fromJSON(
                        await (await fetch("/token/deepseek/v4/tokenizer.json")
                    ).arrayBuffer())
                    break
                case 'GLM4':
                    tokenizersTokenizer = await webTokenizer.Tokenizer.fromJSON(
                        await (await fetch("/token/glm4/tokenizer.json")
                    ).arrayBuffer())
                    break
                case 'GLM5':
                    tokenizersTokenizer = await webTokenizer.Tokenizer.fromJSON(
                        await (await fetch("/token/glm5/tokenizer.json")
                    ).arrayBuffer())
                    break

            }
            tokenizersType = type
        }
        return (tokenizersTokenizer.encode(text))
    }

    return {
        async encode(request, text) {
            switch(request.kind){
                case 'tik': return await tikJS(text, request.model)
                case 'web': return await tokenizeWebTokenizers(text, request.type)
                case 'gemma': return await gemmaTokenize(text)
                case 'voyage': return (await voyageTokenizer()).encode(text)
            }
        },
    }
}
