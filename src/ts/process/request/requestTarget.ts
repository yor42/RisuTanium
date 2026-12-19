import { slotConnection, type ConnectionHolder } from 'src/ts/connections/connections'
import { getModelInfo, type LLMFormat } from '../../model/modellist'
import { usageModelKey } from '../../usage/usageCapture'

/**
 * Where and as what a request for `aiModel` goes out, from the routing the user chose: the model id the request names, the API
 * format, and the destination URL. One function for the request path and for whoever must know, without sending, whether that
 * routing changed (the arm hash of a scheduled run).
 *
 * - `reverse_proxy`: the proxy's request model and API format, and the proxy connection's URL (`''` when it has none).
 * - `xcustom:::<id>`: the custom model's own id and format; the URL is its connection's, `''` for a known model with no
 *   connection, and `undefined` for an id no custom model owns, which the request path refuses before any send.
 * - every other model: the model list's id and format, and no URL.
 *
 * `usageKey` is the usage ledger's label of the routed model. A connection's name or id is never part of the identity: renaming
 * a connection changes nothing about where the request goes. The model list's own object is never mutated.
 */
export type RequestTargetDb = ConnectionHolder & {
    customProxyRequestModel: string
    customAPIFormat: LLMFormat
    openrouterRequestModel?: string
    nanogptRequestModel?: string
    ollamaModel?: string
    ollamaCloudModel?: string
}

export type RequestTargetIdentity = {
    aiModel: string
    internalID: string | undefined
    format: LLMFormat
    /** `null`: this route has no connection URL; `undefined`: a custom model id nobody owns. */
    url: string | null | undefined
    usageKey: string
}

export function requestTargetIdentity(aiModel: string, db: RequestTargetDb): RequestTargetIdentity {
    const info = getModelInfo(aiModel)
    const usageKey = usageModelKey(aiModel, db)
    if (aiModel === 'reverse_proxy') {
        return {
            aiModel, internalID: db.customProxyRequestModel, format: db.customAPIFormat,
            url: slotConnection(db, 'proxyKey')?.url ?? '', usageKey,
        }
    }
    if (aiModel.startsWith('xcustom:::')) {
        const known = db.customModels?.some((model) => model.id === aiModel) ?? false
        return {
            aiModel, internalID: info.internalID, format: info.format,
            url: slotConnection(db, `customModels:${aiModel}`)?.url ?? (known ? '' : undefined), usageKey,
        }
    }
    return { aiModel, internalID: info.internalID, format: info.format, url: null, usageKey }
}
