/**
 * The one Android "waiting for you" notice. A Utility run's keep-alive and a waiting dialog both post it under the same
 * key, so it stands while any owner holds it: the first owner posts, and the last one to release cancels.
 */
import { language } from '../../lang'
import { cancelReplyNotification, notifyReply } from './replyNotifications.svelte'

const NEEDS_YOU_KEY = 'utility:needs-you'
const owners = new Set<object>()

/** A second hold by the same owner does nothing. */
export function holdNeedsYou(owner: object): void {
    if (owners.has(owner)) {
        return
    }
    owners.add(owner)
    if (owners.size === 1) {
        notifyReply(NEEDS_YOU_KEY, language.utilityNeedsYouTitle, language.utilityNeedsYouBody, false)
    }
}

/** A no-op for an owner that holds nothing. */
export function releaseNeedsYou(owner: object): void {
    if (owners.delete(owner) && owners.size === 0) {
        cancelReplyNotification(NEEDS_YOU_KEY)
    }
}
