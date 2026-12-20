import { language } from '../../lang'
import { formatByteLimit } from '../../lang/formatByteLimit'
import { SOURCE_MAX_BYTES } from '../process/utility/assistants/assistantImages'
import { MAX_ASSISTANT_STATE_IMAGES } from '../process/utility/assistants/assistantModel'
import type { SnapshotRefusal, SnapshotSkipReason } from '../process/utility/assistants/assistantSnapshotCreate'
import { assistantRefusalText } from './assistantRefusalText'

/**
 * The words for a refusal of the create from a character, or null when nothing should be shown (an aborted create is the
 * person's own doing). The switch is exhaustive: a new reason fails type checking here.
 */
export function fromCharacterRefusalText(reason: SnapshotRefusal): string | null {
    const text = language.utility.manager
    switch (reason) {
        case 'container':
        case 'limit':
        case 'preset-gone':
            return assistantRefusalText(reason)
        case 'state-limit':
            return text.images.stateLimit(MAX_ASSISTANT_STATE_IMAGES)
        case 'bad-name':
            return text.fromCharacter.refusalBadName
        case 'bad-key':
        case 'save-failed':
            return text.fromCharacter.refusalSaveFailed
        case 'aborted':
            return null
        default: {
            const unreachable: never = reason
            return unreachable
        }
    }
}

/** Why one image was or will be left out. Exhaustive over the engine's reasons. */
export function skipReasonText(reason: SnapshotSkipReason): string {
    const text = language.utility.manager.fromCharacter.skip
    switch (reason) {
        case 'missing':
            return text.missing
        case 'bad-key':
            return text.badKey
        case 'source-too-large':
            return text.sourceTooLarge(formatByteLimit(SOURCE_MAX_BYTES))
        case 'unsupported':
            return text.unsupported
        case 'too-many-pixels':
            return text.tooManyPixels
        case 'animated-too-large':
            return text.animatedTooLarge
        case 'undecodable':
            return text.undecodable
        default: {
            const unreachable: never = reason
            return unreachable
        }
    }
}
