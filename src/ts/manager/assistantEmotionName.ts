import { normalizeStateName } from '../process/utility/assistants/assistantFromCharacter'
import { ASSISTANT_DEFAULT_STATE, ASSISTANT_STATUS_NAMES } from '../process/utility/assistants/assistantRead'

export type EmotionNameCheck = { ok: true, name: string } | { ok: false, reason: 'invalid' | 'status' | 'taken', name?: string }

const fold = (name: string): string => name.normalize('NFC').toLowerCase()

/**
 * The stored name for a typed emotion name, or why it is refused. A name that matches a status or a stored one, ignoring
 * case, is refused: two rows that differ only so could not be told apart, and a status name would not be an emotion.
 */
export function checkEmotionName(raw: string, states: ReadonlyMap<string, string>): EmotionNameCheck {
    const name = normalizeStateName(raw)
    if (name === null) {
        return { ok: false, reason: 'invalid' }
    }
    const wanted = fold(name)
    if ([ASSISTANT_DEFAULT_STATE, ...ASSISTANT_STATUS_NAMES].some((fixed) => fold(fixed) === wanted)) {
        return { ok: false, reason: 'status' }
    }
    const taken = [...states.keys()].find((stored) => fold(stored) === wanted)
    return taken === undefined ? { ok: true, name } : { ok: false, reason: 'taken', name: taken }
}
