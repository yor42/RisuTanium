// The two effect-type lists the classic V2 editor keeps in its menu data and hands to `checkSupported`, and the context
// a one-event view builds from them. A drift guard test mounts the classic list against these lists, so a change on
// either side fails there.
import type { triggerscript } from '../../process/triggers'
import type { EffectSupportContext } from '../../triggerEffectDisplay'

/** Effect types only a display or request event can run. */
export const SPECIAL_EFFECT_TYPES: readonly string[] = [
    'v2GetDisplayState',
    'v2SetDisplayState',
    'v2GetRequestState',
    'v2SetRequestState',
    'v2GetRequestStateRole',
    'v2SetRequestStateRole',
    'v2GetRequestStateLength',
]

/** Effect types that run only while Low Level Access is on. */
export const LOW_LEVEL_EFFECT_TYPES: readonly string[] = [
    'v2SendAIprompt',
    'v2ImgGen',
    'v2CheckSimilarity',
    'v2RunLLM',
]

/** The context `checkSupported` reads for the effects of one event. */
export function supportContextOf(event: object, lowLevel: boolean): EffectSupportContext {
    return {
        // The row is decoded card data; `checkSupported` reads only its `type`.
        value: [event as triggerscript],
        selectedIndex: 0,
        lowLevelAble: lowLevel,
        specialEffects: [...SPECIAL_EFFECT_TYPES],
        lowLevelEffects: [...LOW_LEVEL_EFFECT_TYPES],
    }
}
