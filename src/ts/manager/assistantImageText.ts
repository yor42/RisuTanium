import { language } from '../../lang'
import { formatByteLimit } from '../../lang/formatByteLimit'
import { SOURCE_MAX_BYTES, type AssistantImagePick } from '../process/utility/assistants/assistantImages'
import { MAX_ASSISTANT_STATE_IMAGES } from '../process/utility/assistants/assistantModel'
import type { AssistantStatusName } from '../process/utility/assistants/assistantStatus'
import { assistantRefusalText } from './assistantRefusalText'

/** Every reason a pick can refuse with. */
export type AssistantImageRefusalReason = Extract<AssistantImagePick, { ok: false }>['reason']

/** The words for a run status: the accessible name of a chat face. */
export function assistantStatusLabel(status: AssistantStatusName): string {
    const text = language.utility.manager.images.status
    switch (status) {
        case 'idle':
            return text.idle
        case 'thinking':
            return text.thinking
        case 'working':
            return text.working
        case 'waiting-approval':
            return text.waitingApproval
        case 'error':
            return text.error
        case 'done':
            return text.done
        default: {
            const unreachable: never = status
            return unreachable
        }
    }
}

/**
 * The words for one refusal of an image pick or clear, or null when nothing should be shown (an aborted pick is the user's
 * own doing). The switch is exhaustive: a new reason fails type checking here.
 */
export function assistantImagePickText(reason: AssistantImageRefusalReason): string | null {
    const text = language.utility.manager.images
    switch (reason) {
        case 'container':
        case 'absent':
        case 'preset-gone':
        case 'limit':
        case 'deleting':
            return assistantRefusalText(reason)
        case 'unreadable':
            return text.imageUnreadable
        case 'bad-key':
        case 'bad-name':
        case 'save-failed':
            return text.saveFailed
        case 'state-limit':
            return text.stateLimit(MAX_ASSISTANT_STATE_IMAGES)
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
        case 'aborted':
            return null
        default: {
            const unreachable: never = reason
            return unreachable
        }
    }
}
