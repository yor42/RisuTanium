import { countVoyageTokens } from "src/ts/tokenizerInstance";
import type { HypaModel } from "./hypamemory";

export type EmbeddingRuntime = 'remote' | 'wasm' | 'webgpu'

/**
 * Texts per embedding call. A local call runs on the main thread and blocks it for its whole duration, so the batch size
 * bounds the longest gap between paints; the total time for a fixed set of texts does not depend on it. Remote calls do not
 * block the main thread, so they keep the larger batch.
 */
export function embeddingBatchSize(runtime: EmbeddingRuntime, mobile: boolean): number {
    switch (runtime) {
        case 'wasm':
            return mobile ? 1 : 4
        case 'webgpu':
            return mobile ? 5 : 10
        case 'remote':
            return 50
    }
}

export const MAX_EMBEDDING_TOKENS_PER_REQUEST = 110_000;

export type EmbeddingTokenCounter = (text: string) => number | Promise<number>;

export function countUtf8Bytes(text: string): number {
    return new TextEncoder().encode(text).length;
}

/** Voyage models count with the Voyage vocabulary; every other remote model counts UTF-8 bytes, which bound its tokens from above. */
export function getEmbeddingTokenCounter(model: HypaModel, customModelName?: string): EmbeddingTokenCounter {
    if (model === "voyageContext3" || model === "voyageContext4" || (model === "custom" && customModelName?.trim().toLowerCase().startsWith("voyage-"))) {
        return countVoyageTokens;
    }
    return countUtf8Bytes;
}

/**
 * Token counts for the texts of one document embed call (one wave), in order. A Voyage vocabulary that cannot load counts the
 * wave by UTF-8 bytes with one warning and never blocks the embed; the next wave tries the load again.
 */
export async function countEmbeddingTokens(model: HypaModel, customModelName: string | undefined, texts: readonly string[]): Promise<number[]> {
    if (texts.length === 0) {
        return [];
    }
    const countTokens = getEmbeddingTokenCounter(model, customModelName);
    if (countTokens === countUtf8Bytes) {
        return texts.map(countUtf8Bytes);
    }

    let warned = false;
    const warnOnce = (error: unknown) => {
        if (!warned) {
            warned = true;
            console.warn("Voyage tokenizer unavailable; counting this batch by UTF-8 bytes", error);
        }
    };

    // The first text takes the load alone: a failing load costs one attempt for the wave, not one per text.
    let first: number;
    try {
        first = await countTokens(texts[0]);
    } catch (error) {
        warnOnce(error);
        return texts.map(countUtf8Bytes);
    }
    const rest = await Promise.all(texts.slice(1).map(async (text) => {
        try {
            return await countTokens(text);
        } catch (error) {
            warnOnce(error);
            return countUtf8Bytes(text);
        }
    }));
    return [first, ...rest];
}

export function batchByTokenBudget<T>(
    items: readonly T[],
    tokenCounts: readonly number[],
    maxItems: number,
    maxTokens = MAX_EMBEDDING_TOKENS_PER_REQUEST
): T[][] {
    const batches: T[][] = [];
    let batch: T[] = [];
    let tokens = 0;

    for (let index = 0; index < items.length; index++) {
        if (batch.length > 0 && (batch.length >= maxItems || tokens + tokenCounts[index] > maxTokens)) {
            batches.push(batch);
            batch = [];
            tokens = 0;
        }
        batch.push(items[index]);
        tokens += tokenCounts[index];
    }

    if (batch.length > 0) {
        batches.push(batch);
    }
    return batches;
}
