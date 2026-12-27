import { getDatabase } from 'src/ts/storage/database.svelte'
import { HypaProcesser, localModels } from '../hypamemory'
import { DEFAULT_HYPA_MODEL, recipeCacheTag, type HypaModel } from '../embeddingModels'
import { currentServiceKey } from '../../request/secretKey'
import type { DenseEmbedder, DenseEmbedderResult } from './dense'
import { LORE_REMOTE_DENSE, LORE_REMOTE_DOC_CHARS, loreFloorOf } from './loreDense'
import { localModelsBlocked } from './localModelsOnPhone.svelte'
import { loreHasKey, loreKeySlot } from './loreSettingsGate'
import { customLoreFloorOf } from './settings'

export { ENGLISH_ONLY_HYPA_MODELS, isEnglishOnlyHypaModel } from './dense'
export { LORE_REMOTE_DENSE }

/** The part of HypaProcesser the adapter uses: embedding only, never its vector list or forage cache. */
export type DenseProcessor = Pick<HypaProcesser, 'getEmbeds' | 'embedDocuments'>

const processors = new Map<string, DenseProcessor>()

function toFloat32(v: ArrayLike<number> | undefined): Float32Array {
    if (!v) throw new Error('embedding result is empty')
    return v instanceof Float32Array ? v : Float32Array.from(v)
}

/**
 * The embedding model of the current settings as a DenseEmbedder, or why there
 * is none. It reads the settings at call time, caches one processor per model
 * key, and never uses the processor's text cache or forage: vectors stay in memory.
 * On a phone a local model is refused until the user allows it there, since loading one freezes the app.
 */
export function chroMemoryEmbedder(make: () => DenseProcessor = () => new HypaProcesser('auto')): DenseEmbedderResult {
    const db = getDatabase()
    const model: HypaModel = db.hypaModel || DEFAULT_HYPA_MODEL
    if (localModelsBlocked() && Object.keys(localModels.models).includes(model)) {
        return { embedder: null, reason: 'local-model-on-phone' }
    }
    const url = model === 'custom' ? db.hypaCustomSettings?.url?.trim() ?? '' : ''
    const custom = model === 'custom' ? db.hypaCustomSettings?.model?.trim() ?? '' : ''
    const modelKey = [model, url, custom, recipeCacheTag(model, 'document')].join('|')
    let processor = processors.get(modelKey)
    if (!processor) {
        processor = make()
        processors.set(modelKey, processor)
    }
    const proc = processor
    const embedder: DenseEmbedder = {
        modelKey,
        embedQuery: async (text) => toFloat32((await proc.getEmbeds(text, 'query'))[0]),
        embedDocuments: async (texts) => (await proc.embedDocuments(texts)).map((v) => toFloat32(v)),
    }
    return { embedder, reason: null }
}

/** True for a model that runs on this device (a key of the local model table), false for a remote provider. */
export function isLocalHypaModel(model: string): boolean {
    return Object.keys(localModels.models).includes(model)
}

/** Thrown by the lore embedder, before any request, when the key the request would use is empty. It never carries the key. */
export class LoreKeyMissingError extends Error {
    constructor() {
        super('No API key is set for the embedding model')
        this.name = 'LoreKeyMissingError'
    }
}

/**
 * Reads the slot the request would use, through the same seam and with the same trim, for emptiness only: the value is
 * not logged, stored, returned or put in an error. A model with no slot cannot be keyed, so it is refused too.
 */
async function requireLoreKey(slot: ReturnType<typeof loreKeySlot>): Promise<void> {
    if (slot === null) throw new LoreKeyMissingError()
    if ((await currentServiceKey(slot, getDatabase())).trim() === '') throw new LoreKeyMissingError()
}

/** `text` cut to `LORE_REMOTE_DOC_CHARS` whole code points, so an astral character is never split. */
function cutLoreDocument(text: string): string {
    if (text.length <= LORE_REMOTE_DOC_CHARS) return text
    return Array.from(text).slice(0, LORE_REMOTE_DOC_CHARS).join('')
}

/**
 * The embedder lore recall uses: the shared ChroMemory model, hosted models only while `remote` is true. Every refusal
 * (switch off, local model on a phone whose user has not allowed it, no floor, no key) comes before any processor is built, so no provider call
 * can follow from a refused lore. A hosted model is wrapped: each call first checks that its key is non-empty
 * (the custom model's key is optional, so it is not checked), and documents are cut to `LORE_REMOTE_DOC_CHARS` code points. A local model embeds the whole text.
 */
export function loreEmbedder(remote: boolean = LORE_REMOTE_DENSE, make?: () => DenseProcessor): DenseEmbedderResult {
    const db = getDatabase()
    const model: HypaModel = db.hypaModel || DEFAULT_HYPA_MODEL
    const local = isLocalHypaModel(model)
    if (!remote && !local) return { embedder: null, reason: 'remote-not-enabled' }
    if (localModelsBlocked() && local) return { embedder: null, reason: 'local-model-on-phone' }
    if (loreFloorOf(model, customLoreFloorOf(db.ltmSettings)) === null) return { embedder: null, reason: 'no-floor' }
    if (!loreHasKey(model, db)) return { embedder: null, reason: 'no-key' }
    const result = chroMemoryEmbedder(make)
    if (local || result.embedder === null) return result
    const inner = result.embedder
    const slot = loreKeySlot(model)
    const requireKey = async (): Promise<void> => {
        if (model !== 'custom') await requireLoreKey(slot)
    }
    const embedder: DenseEmbedder = {
        modelKey: inner.modelKey,
        embedQuery: async (text) => {
            await requireKey()
            return inner.embedQuery(text)
        },
        embedDocuments: async (texts) => {
            await requireKey()
            return inner.embedDocuments(texts.map(cutLoreDocument))
        },
    }
    return { embedder, reason: null }
}
export function resetDenseEmbedderForTests(): void {
    processors.clear()
}
