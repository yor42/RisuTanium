import { openHypaVectorCache, type HypaVectorCache } from "./hypaVectorCache";
import { globalFetch } from "src/ts/globalApi.svelte";
import { runEmbedding } from "../transformers";
import { appendLastPath } from "src/ts/util";
import { getDatabase } from "src/ts/storage/database.svelte";
import { isSecretRef, registerSensitive, resolveSecretForProxy } from "src/ts/secretRef";
import { redactionToken } from "src/ts/requestLogRedact";
import { currentServiceKey } from "../request/secretKey";
import { isContextModel, getContextProvider } from "./contextualEmbedding";
import { withInFlight } from "../inFlightWork";
import { isMobile } from "src/ts/platform";
import { yieldByMessage } from "src/ts/storage/saveYield";
import { batchByTokenBudget, countEmbeddingTokens, embeddingBatchSize, type EmbeddingRuntime } from "./embeddingBatch";

import { DEFAULT_HYPA_MODEL, EMBEDDING_RECIPES, recipeCacheTag, recipePrefix, type HypaModel } from "./embeddingModels";

export type { HypaModel } from "./embeddingModels";

// In a typical environment, bge-m3 is a heavy model.
// If your GPU can't handle this model, you'll see errror below.
// Failed to execute 'mapAsync' on 'GPUBuffer': [Device] is lost
export const localModels = {
    models: {
        'MiniLM':'Xenova/all-MiniLM-L6-v2',
        'MiniLMGPU': "Xenova/all-MiniLM-L6-v2",
        'nomic':'nomic-ai/nomic-embed-text-v1.5',
        'nomicGPU':'nomic-ai/nomic-embed-text-v1.5',
        'bgeSmallEn': 'Xenova/bge-small-en-v1.5',
        'bgeSmallEnGPU': 'Xenova/bge-small-en-v1.5',
        'bgem3': 'Xenova/bge-m3',
        'bgem3GPU': 'Xenova/bge-m3',
        'multiMiniLM': 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
        'multiMiniLMGPU': 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
        'bgeM3Ko': 'HyperBlaze/BGE-m3-ko',
        'bgeM3KoGPU': 'HyperBlaze/BGE-m3-ko',
        'multiE5Small': 'Xenova/multilingual-e5-small',
    } satisfies Partial<Record<HypaModel, string>>,
    gpuModels:[
        'MiniLMGPU',
        'nomicGPU',
        'bgeSmallEnGPU',
        'bgem3GPU',
        'multiMiniLMGPU',
        'bgeM3KoGPU',
    ]
}

/**
 * Masks a key the caller supplied wherever the request log would show it, from 8 characters on (`registerSensitive`).
 * The log finds stored keys by itself; a key that was only typed for a trial is not stored, and a server may repeat it
 * in an error. A reference is masked when it is resolved.
 */
function maskSuppliedKey(key:string) {
    if(!isSecretRef(key)){
        registerSensitive(key, redactionToken(key))
    }
}

/** A custom service's request model and key for one processor, used in place of the memory settings. */
export interface CustomEmbeddingTrial {
    /** Blank sends no model name; the memory settings' model is never used instead. */
    model:string
    /** Blank or absent uses the saved key of the custom embedding service. */
    key?:string
}

export class HypaProcesser{
    oaikey:string
    vectors:memoryVector[]
    forage:HypaVectorCache
    model:HypaModel
    customEmbeddingUrl:string
    private readonly customTrial?:Readonly<CustomEmbeddingTrial>

    constructor(model:HypaModel|'auto' = 'auto',customEmbeddingUrl?:string,customTrial?:CustomEmbeddingTrial){
        this.forage = openHypaVectorCache()
        this.vectors = []
        const db = getDatabase()
        if(model === 'auto'){
            this.model = db.hypaModel || DEFAULT_HYPA_MODEL
        }
        else{
            this.model = model
        }
        this.customEmbeddingUrl = customEmbeddingUrl?.trim() || db.hypaCustomSettings?.url?.trim() || ""
        // Copied, so a run in progress keeps the values it started with.
        this.customTrial = customTrial && { ...customTrial }
    }

    private customRequestModel():string {
        const model = this.customTrial ? this.customTrial.model : getDatabase().hypaCustomSettings?.model
        return model?.trim() ?? ''
    }

    async embedDocuments(texts: string[]): Promise<VectorArray[]> {
        const runtime: EmbeddingRuntime = !Object.keys(localModels.models).includes(this.model)
            ? 'remote'
            : localModels.gpuModels.includes(this.model) ? 'webgpu' : 'wasm';
        const batchSize = embeddingBatchSize(runtime, isMobile);

        // One token spans the whole loop, so a task yield between local calls never leaves the embedding unregistered.
        return withInFlight('embed', async () => {
            // A remote document batch also stays under the per-request token budget; a context model sends its own groups.
            const subPrompts = runtime === 'remote' && !isContextModel(this.model)
                ? batchByTokenBudget(texts, await countEmbeddingTokens(this.model, this.customRequestModel(), texts), batchSize)
                : chunkArray(texts, batchSize);
            const embeddings: VectorArray[] = [];

            for (let i = 0; i < subPrompts.length; i += 1) {
              if (i > 0 && runtime !== 'remote') {
                await yieldByMessage();
              }
              const input = subPrompts[i];

              const data = await this.getEmbeds(input, 'document')

              embeddings.push(...data);
            }

            return embeddings;
        })
    }
    
    
    getEmbeds(input:string[]|string, inputType:'query'|'document' = 'query'):Promise<VectorArray[]> {
        return withInFlight('embed', () => this.getEmbedsUntracked(input, inputType))
    }

    private async getEmbedsUntracked(input:string[]|string, inputType:'query'|'document'):Promise<VectorArray[]> {
        if(isContextModel(this.model)){
            const provider = getContextProvider(this.model)
            const inputs:string[] = Array.isArray(input) ? input : [input]
            if(inputType === 'query'){
                return await provider.embedQueries(inputs)
            }
            const groups = inputs.map(s => [s])
            const results = await provider.embedDocumentGroups(groups)
            return results.map(group => group[0])
        }
        if(Object.keys(localModels.models).includes(this.model)){
            const prefix = recipePrefix(this.model, inputType)
            const inputs:string[] = (Array.isArray(input) ? input : [input]).map((text) => prefix + text)
            let results:Float32Array[] = await runEmbedding(inputs, localModels.models[this.model], localModels.gpuModels.includes(this.model) ? 'webgpu' : 'wasm', EMBEDDING_RECIPES[this.model].pooling)
            return results
        }
        let gf = null;
        if(this.model === 'custom'){
            if(!this.customEmbeddingUrl){
                throw new Error('Custom model requires a Custom Server URL')
            }
            const {customEmbeddingUrl} = this
            const replaceUrl = customEmbeddingUrl.endsWith('/embeddings')?customEmbeddingUrl:appendLastPath(customEmbeddingUrl,'embeddings')

            const db = getDatabase()
            const trialKey = this.customTrial?.key?.trim()
            if(trialKey){
                maskSuppliedKey(trialKey)
            }
            const customKey = trialKey || (await currentServiceKey('hypaCustomSettings.key', db)).trim()
            const resolvedCustomKey = customKey ? await resolveSecretForProxy(customKey) : ''
            const requestModel = this.customRequestModel()
            const fetchArgs = {
                headers: {
                    ...(customKey ? {"Authorization": "Bearer " + resolvedCustomKey} : {})
                },
                body: {
                    "input": input,
                    ...(requestModel ? {"model": requestModel} : {})
                }
            };
 
            gf = await globalFetch(replaceUrl.toString(), fetchArgs)
        }
        if(this.model === 'ada' || this.model === 'openai3small' || this.model === 'openai3large'){
            const db = getDatabase()
            const models = {
                'ada':'text-embedding-ada-002',
                'openai3small':'text-embedding-3-small',
                'openai3large':'text-embedding-3-large'
            }

            const suppliedKey = this.oaikey?.trim()
            if(suppliedKey){
                maskSuppliedKey(suppliedKey)
            }
            const chosenKey = suppliedKey || (await currentServiceKey('supaMemoryKey', db)).trim()
            const resolvedKey = chosenKey ? await resolveSecretForProxy(chosenKey) : chosenKey

            gf = await globalFetch("https://api.openai.com/v1/embeddings", {
                headers: {
                    "Authorization": "Bearer " + resolvedKey
                },
                body: {
                    "input": input,
                    "model": models[this.model]
                }
            })
        }
        const data = gf.data
    
    
        if(!gf.ok){
            throw JSON.stringify(gf.data)
        }
    
        const result:number[][] = []
        for(let i=0;i<data.data.length;i++){
            result.push(data.data[i].embedding)
        }
    
        return result
    }

    async testText(text:string){
        const forageResult:number[] = await this.forage.getItem(text)
        if(forageResult){
            return forageResult
        }
        const vec = (await this.embedDocuments([text]))[0]
        await this.forage.setItem(text, vec)
        return vec
    }
    
    async addText(texts:string[]) {
        const requestModel = this.model === 'custom' ? this.customRequestModel() : ''
        const suffix = requestModel ? `-${requestModel}` : ""
        // The saved cache does not record which server made a vector, so a trial of a custom service neither reads nor
        // writes it: its vectors would otherwise be served to long-term memory under the same model name.
        const useCache = !(this.model === 'custom' && this.customTrial)
        // One key for the lookup and the write: a vector is cached under the recipe that produced it.
        const cacheKey = (text:string) => text + '|' + this.model + suffix + recipeCacheTag(this.model, 'document')

        for(let i=0;useCache && i<texts.length;i++){
            const itm:memoryVector = await this.forage.getItem(cacheKey(texts[i]))
            if(itm){
                itm.alreadySaved = true
                this.vectors.push(itm)
            }
        }

        texts = texts.filter((v) => {
            for(let i=0;i<this.vectors.length;i++){
                if(this.vectors[i].content === v){
                    return false
                }
            }
            return true
        })

        if(texts.length === 0){
            return
        }
        const vectors = await this.embedDocuments(texts)

        const memoryVectors:memoryVector[] = vectors.map((embedding, idx) => ({
            content: texts[idx],
            embedding
        }));

        for(let i=0;i<memoryVectors.length;i++){
            const vec = memoryVectors[i]
            if(useCache && !vec.alreadySaved){
                await this.forage.setItem(cacheKey(texts[i]), vec)
            }
        }

        this.vectors = memoryVectors.concat(this.vectors)
    }

    async similaritySearch(query: string) {
        const results = await this.similaritySearchVectorWithScore((await this.getEmbeds(query))[0],);
        return results.map((result) => result[0]);
    }

    async similaritySearchScored(query: string) {
        return await this.similaritySearchVectorWithScore((await this.getEmbeds(query))[0],);
    }

    private similaritySearchVectorWithScore(
        query: VectorArray,
      ): [string, number][] {
          const memoryVectors = this.vectors
          const sim = cosineSimilarity
          const searches = memoryVectors
                .map((vector, index) => ({
                    similarity: sim(query, vector.embedding),
                    index,
                }))
                .sort((a, b) => b.similarity - a.similarity)
      
          const result: [string, number][] = searches.map((search) => [
              memoryVectors[search.index].content,
              search.similarity,
          ]);
      
          return result;
    }

    similarityCheck(query1:number[],query2: number[]) {
        return similarity(query1, query2)
    }
}

export function similarity(a:VectorArray, b:VectorArray) {
    let dot = 0;
    for(let i=0;i<a.length;i++){
        dot += a[i] * b[i]
    }
    return dot
}

export function cosineSimilarity(a:VectorArray, b:VectorArray):number {
    let dot = 0;
    let magA = 0;
    let magB = 0;
    for(let i=0;i<a.length;i++){
        dot += a[i] * b[i];
        magA += a[i] * a[i];
        magB += b[i] * b[i];
    }
    const magnitude = Math.sqrt(magA) * Math.sqrt(magB);
    // A zero vector has no direction; NaN would make the sort comparator inconsistent.
    return magnitude === 0 ? 0 : dot / magnitude;
}

export function contextHash(texts: string[]): string {
    let h = 0x811c9dc5
    const s = texts.join('\0')
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i)
        h = Math.imul(h, 0x01000193)
    }
    return (h >>> 0).toString(36)
}

export type VectorArray = number[]|Float32Array

export type memoryVector = {
    embedding:number[]|Float32Array,
    content:string,
    alreadySaved?:boolean
}

const chunkArray = <T>(arr: T[], chunkSize: number) =>
    arr.reduce((chunks, elem, index) => {
        const chunkIndex = Math.floor(index / chunkSize);
        const chunk = chunks[chunkIndex] || [];
        chunks[chunkIndex] = chunk.concat([elem]);
        return chunks;
}, [] as T[][]);
