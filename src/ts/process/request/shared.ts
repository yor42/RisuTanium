import { getDatabase, type SeparateParameters } from 'src/ts/storage/database.svelte'
import { effectiveTaskModes } from 'src/ts/storage/taskParameterModes'
import { parseAdditionalParamJsonValue } from './additionalParams'
import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'

export type LLMParameter =
    | 'temperature'
    | 'top_k'
    | 'repetition_penalty'
    | 'min_p'
    | 'top_a'
    | 'top_p'
    | 'frequency_penalty'
    | 'presence_penalty'
    | 'reasoning_effort'
    | 'reasoning_effort_min_medium'
    | 'reasoning_effort_none'
    | 'reasoning_effort_xhigh'
    | 'reasoning_effort_max'
    | 'thinking_tokens'
    | 'verbosity'

export type ModelModeExtended = 'model' | 'submodel' | 'memory' | 'emotion' | 'otherAx' | 'translate'

const reasoningCapabilityParameters: LLMParameter[] = [
    'reasoning_effort_min_medium',
    'reasoning_effort_none',
    'reasoning_effort_xhigh',
    'reasoning_effort_max',
]

export function isReasoningCapabilityParameter(parameter: LLMParameter): boolean {
    return reasoningCapabilityParameters.includes(parameter)
}

export function setObjectValue<T>(obj: T, key: string, value: any): T {
    const splitKey = key.split('.')
    if (splitKey.length > 1) {
        const firstKey = splitKey.shift()
        if (!obj[firstKey]) {
            obj[firstKey] = {}
        }
        obj[firstKey] = setObjectValue(obj[firstKey], splitKey.join('.'), value)
        return obj
    }

    obj[key] = value
    return obj
}

export function getAdditionalParameters(aiModel?: string): [string, string][] {
    const db = getDatabase()

    if (!aiModel) {
        return []
    }

    if (aiModel === 'reverse_proxy') {
        return [...(db.additionalParams ?? [])]
    }

    if (!aiModel.startsWith('xcustom:::')) {
        return db.applyAdditionalParamsToAll ? [...(db.additionalParams ?? [])] : []
    }

    const found = db.customModels.find((model) => model.id === aiModel)
    const params = found?.params
    if (!params) {
        return []
    }

    const additionalParams: [string, string][] = []
    for (const line of params.split('\n')) {
        const split = line.split('=')
        if (split.length >= 2) {
            additionalParams.push([split[0], split.slice(1).join('=')])
        }
    }

    return additionalParams
}

/**
 * The additional parameters one request sends. A request that carries a connection pin (`connectionPin` set) sends the body
 * lines only: every `header::` line is removed, the global lines and a custom model's own alike, so a header stored for
 * another connection never reaches the pinned host. The predicate is the one `applyAdditionalParameters` uses for headers.
 */
export function requestAdditionalParameters(arg: { aiModel?: string, connectionPin?: unknown }): [string, string][] {
    const params = getAdditionalParameters(arg.aiModel)
    if (arg.connectionPin === undefined) {
        return params
    }
    return params.filter(([key]) => !key.startsWith('header::'))
}

export function applyAdditionalParameters<T extends Record<string, any>>(
    body: T,
    headers: Record<string, string>,
    additionalParams: [string, string][],
): T {
    for (const [rawKey, rawValue] of additionalParams) {
        let key = rawKey
        let value = rawValue

        if (!key || !value) {
            continue
        }

        if (value === '{{none}}') {
            if (key.startsWith('header::')) {
                delete headers[key.replace('header::', '')]
            }
            else {
                delete body[key]
            }
            continue
        }

        if (key.startsWith('header::')) {
            headers[key.replace('header::', '')] = value
            continue
        }

        if (value.startsWith('json::')) {
            const parsedValue = parseAdditionalParamJsonValue(value.replace('json::', ''))
            if (parsedValue !== undefined) {
                body = setObjectValue(body, key, parsedValue)
            }
            continue
        }

        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
            body = setObjectValue(body, key, value.slice(1, -1))
            continue
        }

        if (value === 'true' || value === 'false') {
            body = setObjectValue(body, key, value === 'true')
            continue
        }

        if (value === 'null') {
            body = setObjectValue(body, key, null)
            continue
        }

        const num = Number(value)
        body = setObjectValue(body, key, isNaN(num) ? value : num)
    }

    return body
}

export function applyParameters(
    data: Record<string, any>,
    parameters: LLMParameter[],
    rename: Partial<Record<LLMParameter, string>>,
    modelMode: ModelModeExtended,
    arg: {
        ignoreTopKIfZero?: boolean
        modelId:string
        // A per-request temperature (already on the provider's scale). It replaces the configured one for a model
        // that takes a temperature, and is applied after the separate-parameters check, which still must pass.
        temperature?: number
        // Per-request values from a Utility preset, on the provider's scale (effort and verbosity are the global codes).
        // Each replaces the configured value after the block or global loop, and only for a parameter the model lists.
        parameterOverrides?: Partial<Record<LLMParameter, number>>
    },
): Record<string, any> {
    const db = getDatabase()
    const applyTemperatureOverride = (body: Record<string, any>): Record<string, any> => {
        if (arg.temperature !== undefined && parameters.includes('temperature')) {
            body = setObjectValue(body, rename.temperature ?? 'temperature', arg.temperature)
        }
        return applyParameterOverrides(body)
    }
    const reasoningDisabledEffort = parameters.includes('reasoning_effort_none') ? 'none' : 'minimal'
    const reasoningDisabledMedium = parameters.includes('reasoning_effort_min_medium')
    const reasoningMinEffort = parameters.includes('reasoning_effort_min_medium') ? 'medium' : 'low'
    const supportsXHighReasoning = parameters.includes('reasoning_effort_xhigh')
    const supportsMaxReasoning = parameters.includes('reasoning_effort_max')

    function getEffort(effort: number, disabledEffort: 'minimal' | 'none' = 'minimal', supportsXHigh = false, supportsMax = false, minEffort: 'low' | 'medium' = 'low') {
        switch (effort) {
            case -1: {
                return reasoningDisabledMedium ? 'medium' : disabledEffort
            }
            case 0: {
                return minEffort
            }
            case 1: {
                return 'medium'
            }
            case 2: {
                return 'high'
            }
            case 3: {
                return supportsXHigh ? 'xhigh' : 'high'
            }
            case 4: {
                return supportsMax ? 'max' : supportsXHigh ? 'xhigh' : 'high'
            }
            default: {
                return 'medium'
            }
        }
    }

    function getVerbosity(verbosity: number) {
        return ['low', 'medium', 'high'][verbosity] ?? 'medium'
    }

    function applyParameterOverrides(body: Record<string, any>): Record<string, any> {
        const overrides = arg.parameterOverrides
        if (overrides === undefined) {
            return body
        }
        for (const parameter of parameters) {
            const override = overrides[parameter]
            if (override === undefined || isReasoningCapabilityParameter(parameter)) {
                continue
            }
            const key = rename[parameter] ?? parameter
            if (parameter === 'top_k' && arg.ignoreTopKIfZero && override === 0) {
                // The same rule as the global value: a zero top-k is not sent, so the configured one must not stay either.
                delete body[key]
                continue
            }
            const value: number | string = parameter === 'reasoning_effort'
                ? getEffort(override, reasoningDisabledEffort, supportsXHighReasoning, supportsMaxReasoning, reasoningMinEffort)
                : parameter === 'verbosity' ? getVerbosity(override) : override
            body = setObjectValue(body, key, value)
        }
        return body
    }

    // A task reads its own block only when its mode is `own`; a `same` task, and the main model without by-model, read the
    // main values. By-model keeps precedence for the four tasks; the sub-model only requires its per-model entry and then follows the mode of `otherAx`.
    let usesBlock = false
    let sepParams: SeparateParameters
    if (db.seperateParametersEnabled) {
        const modes = effectiveTaskModes(db)
        const missingOverride = () => new Error(fillLang(language.errors.separateParamsMissing, { modelId: `${arg.modelId}`, modelMode: `${modelMode}` }))
        if (modelMode === 'model') {
            if (db.seperateParametersByModel) {
                sepParams = db.seperateParameters.overrides[arg.modelId]
                if(!sepParams){
                    throw missingOverride()
                }
                usesBlock = true
            }
        }
        else {
            if (db.seperateParametersByModel){
                sepParams = db.seperateParameters.overrides[arg.modelId]

                if(!sepParams){
                    throw missingOverride()
                }
                usesBlock = modelMode !== 'submodel'
            }
            if (modelMode === 'submodel') {
                usesBlock = modes.otherAx === 'own'
                sepParams = db.seperateParameters['otherAx']
            }
            else if (!db.seperateParametersByModel) {
                usesBlock = modes[modelMode] === 'own'
                sepParams = db.seperateParameters[modelMode]
            }
        }
    }

    if (usesBlock) {
        for (const parameter of parameters) {
            let value: number | string = 0
            if (isReasoningCapabilityParameter(parameter)) {
                continue
            }
            if (parameter === 'top_k' && arg.ignoreTopKIfZero && sepParams[parameter] === 0) {
                continue
            }

            switch (parameter) {
                case 'temperature': {
                    value =
                        sepParams.temperature === -1000
                            ? -1000
                            : sepParams.temperature / 100
                    break
                }
                case 'top_k': {
                    value = sepParams.top_k
                    break
                }
                case 'repetition_penalty': {
                    value = sepParams.repetition_penalty
                    break
                }
                case 'min_p': {
                    value = sepParams.min_p
                    break
                }
                case 'top_a': {
                    value = sepParams.top_a
                    break
                }
                case 'top_p': {
                    value = sepParams.top_p
                    break
                }
                case 'thinking_tokens': {
                    value = sepParams.thinking_tokens
                    break
                }
                case 'frequency_penalty': {
                    value =
                        sepParams.frequency_penalty === -1000
                            ? -1000
                            : sepParams.frequency_penalty / 100
                    break
                }
                case 'presence_penalty': {
                    value =
                        sepParams.presence_penalty === -1000
                            ? -1000
                            : sepParams.presence_penalty / 100
                    break
                }
                case 'reasoning_effort': {
                    value = getEffort(
                        sepParams.reasoning_effort,
                        reasoningDisabledEffort,
                        supportsXHighReasoning,
                        supportsMaxReasoning,
                        reasoningMinEffort
                    )
                    break
                }
                case 'verbosity': {
                    value = getVerbosity(sepParams.verbosity)
                    break
                }
            }

            if (
                value === -1000 ||
                value === undefined ||
                value === null ||
                (typeof value === 'number' && isNaN(value))
            ) {
                continue
            }

            data = setObjectValue(data, rename[parameter] ?? parameter, value)
        }
        return applyTemperatureOverride(data)
    }

    for (const parameter of parameters) {
        let value: number | string = 0
        if (isReasoningCapabilityParameter(parameter)) {
            continue
        }
        if (parameter === 'top_k' && arg.ignoreTopKIfZero && db.top_k === 0) {
            continue
        }
        switch (parameter) {
            case 'temperature': {
                value = db.temperature === -1000 ? -1000 : db.temperature / 100
                break
            }
            case 'top_k': {
                value = db.top_k
                break
            }
            case 'repetition_penalty': {
                value = db.repetition_penalty
                break
            }
            case 'min_p': {
                value = db.min_p
                break
            }
            case 'top_a': {
                value = db.top_a
                break
            }
            case 'top_p': {
                value = db.top_p
                break
            }
            case 'reasoning_effort': {
                value = getEffort(
                    db.reasoningEffort,
                    reasoningDisabledEffort,
                    supportsXHighReasoning,
                    supportsMaxReasoning,
                    reasoningMinEffort
                )
                break
            }
            case 'verbosity': {
                value = getVerbosity(db.verbosity)
                break
            }
            case 'frequency_penalty': {
                value = db.frequencyPenalty === -1000 ? -1000 : db.frequencyPenalty / 100
                break
            }
            case 'presence_penalty': {
                value = db.PresensePenalty === -1000 ? -1000 : db.PresensePenalty / 100
                break
            }
            case 'thinking_tokens': {
                value = db.thinkingTokens
                break
            }
        }

        if (value === -1000) {
            continue
        }

        data = setObjectValue(data, rename[parameter] ?? parameter, value)
    }
    return applyTemperatureOverride(data)
}
