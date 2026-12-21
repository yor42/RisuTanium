import type { HypaProcesser } from "src/ts/process/memory/hypamemory";

/** What the embedding API needs of the processor: the vectors it holds, and the two calls. */
export type EmbeddingProcesser = Pick<HypaProcesser, 'vectors' | 'addText' | 'similaritySearchScored'>;

const assertQuery = (query: unknown): void => {
    if(typeof query !== 'string'){
        throw new Error("query must be a string");
    }
};

const assertTexts = (texts: unknown, name: string): void => {
    if(!Array.isArray(texts) || !texts.every((text) => typeof text === 'string')){
        throw new Error(`${name} must be an array of strings`);
    }
};

/**
 * An embedding index a plugin holds. The processor and the permission check are `#` fields, so the only own
 * property is `__classType`: the sandbox bridge calls any function-valued member of an instance, and
 * a plain field would hand the plugin the processor or the checker.
 */
export class EmbeddingIndex {
    #processer: EmbeddingProcesser;
    #checkPermission: () => Promise<boolean>;
    // HypaProcesser.addText pushes cached vectors without checking what it already holds,
    // and can push them before it fails. Texts are deduplicated here, and stay reserved
    // once their vectors are in the index.
    #indexedTexts = new Set<string>();
    __classType = 'REMOTE_REQUIRED' as const;

    constructor(processer: EmbeddingProcesser, checkPermission: () => Promise<boolean>) {
        this.#processer = processer;
        this.#checkPermission = checkPermission;
    }

    public async addText(texts: string[]): Promise<void> {
        assertTexts(texts, "texts");
        if(!await this.#checkPermission()){
            return;
        }
        const newTexts = [...new Set(texts)].filter((text) => !this.#indexedTexts.has(text));
        if(newTexts.length === 0){
            return;
        }
        // Reserve before awaiting so concurrent calls with the same text do not both add it.
        for(const text of newTexts){
            this.#indexedTexts.add(text);
        }
        try {
            await this.#processer.addText(newTexts);
        } catch (error) {
            const indexed = new Set(this.#processer.vectors.map((vector) => vector.content));
            for(const text of newTexts){
                if(!indexed.has(text)){
                    this.#indexedTexts.delete(text);
                }
            }
            throw error;
        }
    }

    public async similaritySearchScored(query: string): Promise<[string, number][]> {
        assertQuery(query);
        if(!await this.#checkPermission()){
            return [];
        }
        return await this.#processer.similaritySearchScored(query);
    }
}

/**
 * The two root embedding calls. Input is validated before `checkPermission` runs, so a malformed call never
 * prompts; a processor is created only after the permission resolved true for that same call, and never takes
 * a model or URL from the plugin.
 */
export function createEmbeddingApi(checkPermission: () => Promise<boolean>, createProcesser: () => EmbeddingProcesser) {
    return {
        similaritySearchScored: async (query: string, documents: string[]): Promise<[string, number][]> => {
            assertQuery(query);
            assertTexts(documents, "documents");
            if(!await checkPermission()){
                return [];
            }
            const processer = createProcesser();
            await processer.addText([...new Set(documents)]);
            return await processer.similaritySearchScored(query);
        },
        createEmbeddingIndex: async (): Promise<EmbeddingIndex | null> => {
            if(!await checkPermission()){
                return null;
            }
            return new EmbeddingIndex(createProcesser(), checkPermission);
        },
    };
}
