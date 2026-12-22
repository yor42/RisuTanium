import { language } from "../../lang"
import { retrySlotKey, slotKeyTemporarilyUnavailable } from "../connections/slotEditor"
import { fillLang } from "../../lang/fill"
import { currentKeyForUi } from "../process/request/secretKey"
import { openrouterPinnedItems } from "../setting/providerPlacement"
import { DBState } from "../stores.svelte"
import { fingerprintElement } from "../studio/history/listFingerprint"
import type { ModelGridSource } from "./modelGrid"
import { getNanoGPTModels, getNanoGPTSubscriptionModels, toModelGridItem as nanoGPTToGridItem } from "./nanogpt"
import { getOllamaModels } from "./ollama"
import { getOpenRouterModels, toModelGridItem as openRouterToGridItem } from "./openrouter"

/**
 * Stands in for an API key inside a cache id: the cache Map must never hold the key itself.
 * An empty key stays empty so "no key" is one stable id.
 */
export function modelGridKeyDigest(key: string): string {
    return key === '' ? '' : fingerprintElement(key).toString(36)
}

/*
 * Provider functions are called only inside closures, so importing this module never touches
 * the provider modules' exports.
 */
const openRouterModelSource: ModelGridSource = {
    label: 'OpenRouter',
    cacheKey: () => modelGridKeyDigest(currentKeyForUi('openrouterKey', DBState.db)),
    keyUnavailable: () => slotKeyTemporarilyUnavailable(DBState.db, 'openrouterKey'),
    retryKey: () => retrySlotKey(DBState.db, 'openrouterKey'),
    fetchItems: async () => (await getOpenRouterModels()).map(openRouterToGridItem),
    modelKey: 'openrouterRequestModel',
    nameKey: 'openrouterRequestModelName',
    inputModeKey: 'openrouterInputMode',
    pinnedItems: openrouterPinnedItems(),
}

const nanoGPTModelSource: ModelGridSource = {
    label: 'NanoGPT',
    cacheKey: () => {
        const db = DBState.db
        return `${modelGridKeyDigest(currentKeyForUi('nanogptKey', db))}|${db.nanogptUseSubscriptionEndpoint}`
    },
    keyUnavailable: () => slotKeyTemporarilyUnavailable(DBState.db, 'nanogptKey'),
    retryKey: () => retrySlotKey(DBState.db, 'nanogptKey'),
    fetchItems: async () => {
        const db = DBState.db
        const models = db.nanogptUseSubscriptionEndpoint
            ? await getNanoGPTSubscriptionModels(currentKeyForUi('nanogptKey', db))
            : await getNanoGPTModels()
        return models.map(nanoGPTToGridItem)
    },
    modelKey: 'nanogptRequestModel',
    nameKey: 'nanogptRequestModelName',
    inputModeKey: 'nanogptInputMode',
    showSubBadge: () => DBState.db.nanogptUseSubscriptionEndpoint,
}

const ollamaCloudModelSource: ModelGridSource = {
    label: 'Ollama',
    cacheKey: () => modelGridKeyDigest(currentKeyForUi('ollamaApiKey', DBState.db)),
    keyUnavailable: () => slotKeyTemporarilyUnavailable(DBState.db, 'ollamaApiKey'),
    retryKey: () => retrySlotKey(DBState.db, 'ollamaApiKey'),
    fetchItems: () => {
        const db = DBState.db
        return getOllamaModels(db.ollamaURL, 'cloud', currentKeyForUi('ollamaApiKey', db))
    },
    modelKey: 'ollamaCloudModel',
    nameKey: 'ollamaCloudModelName',
    inputModeKey: 'ollamaInputMode',
    onModelChange: () => {
        DBState.db.ollamaModelSource = 'cloud'
    },
    selectedLabel: (id, name) => fillLang(language.settingsPage.cloudModelLabel, { name: name || id }),
    manualPlaceholder: () => language.model,
}

/** Providers whose request model is picked with ModelGridPicker, keyed by aiModel id */
export const modelGridSources = {
    openrouter: openRouterModelSource,
    nanogpt: nanoGPTModelSource,
    'ollama-cloud': ollamaCloudModelSource,
} satisfies Record<string, ModelGridSource>

export type ModelGridSourceId = keyof typeof modelGridSources
