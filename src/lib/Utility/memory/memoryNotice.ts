import { language } from '../../../lang'
import type { RefusalKey } from './memoryRefusalKey'

/**
 * Maps a refusal notice (the key and params an action returns) to its translated text. A key that takes a bound reads it from
 * the params by name and has no fallback: a param that is missing or not a finite number is a programming error, which is
 * logged and shown as `refusal.failed`, so an engine that stops sending a param cannot be masked by a screen constant. A null
 * key needs no notice and gives an empty text.
 */

export interface MemoryNotice {
    key: RefusalKey | null
    params?: Record<string, number>
}

function failed(): string {
    return language.utility.memory.refusal.failed
}

function bound(notice: MemoryNotice, name: string): number | null {
    const value = notice.params?.[name]
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        console.error(`memoryNotice: ${notice.key} needs the param "${name}"`)
        return null
    }
    return value
}

export function memoryNoticeText(notice: MemoryNotice): string {
    const text = language.utility.memory
    switch (notice.key) {
        case null:
            return ''
        case 'newerContainer':
            return text.newerContainer
        case 'newerLegacyChoice':
            return text.newerLegacyChoice
        case 'casualNewer':
            return text.casualNewer
        case 'refusal.deleting':
            return text.refusal.deleting
        case 'refusal.failed':
            return text.refusal.failed
        case 'refusal.assistantGone':
            return text.refusal.assistantGone
        case 'refusal.assistantNewer':
            return text.refusal.assistantNewer
        case 'refusal.noteGone':
            return text.refusal.noteGone
        case 'refusal.noteNewer':
            return text.refusal.noteNewer
        case 'legacyNotAsked':
            return text.legacyNotAsked
        case 'refusal.fullNotes': {
            const max = bound(notice, 'max')
            return max === null ? failed() : text.refusal.fullNotes(max)
        }
        case 'refusal.fullSize': {
            const kb = bound(notice, 'kb')
            return kb === null ? failed() : text.refusal.fullSize(kb)
        }
        case 'refusal.fullLeftOut': {
            const max = bound(notice, 'max')
            return max === null ? failed() : text.refusal.fullLeftOut(max)
        }
        case 'noteTooLong': {
            const max = bound(notice, 'max')
            return max === null ? failed() : text.noteTooLong(max)
        }
        case 'recallNewer': {
            const def = bound(notice, 'def')
            return def === null ? failed() : text.recallNewer(def)
        }
        case 'recallInvalid': {
            const min = bound(notice, 'min')
            const max = bound(notice, 'max')
            return min === null || max === null ? failed() : text.recallInvalid(min, max)
        }
        case 'recallTooSmall': {
            const min = bound(notice, 'min')
            return min === null ? failed() : text.recallTooSmall(min)
        }
        default: {
            const unknownKey: never = notice.key
            console.error(`memoryNotice: unknown key ${String(unknownKey)}`)
            return failed()
        }
    }
}
