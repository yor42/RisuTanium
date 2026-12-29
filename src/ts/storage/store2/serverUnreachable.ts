import { NodeHttpError } from '../store/nodeHttpStore'

/** What the browsers say when `fetch` got no answer at all: Chromium, Firefox, then Safari. */
const NO_ANSWER_TEXTS = [
    'Failed to fetch',
    'NetworkError when attempting to fetch resource',
    'Load failed',
    'Could not connect to the server',
    'The network connection was lost',
    'The Internet connection appears to be offline',
]

/** The statuses a proxy in front of the Node server answers with when the server itself does not answer; 521 and up are Cloudflare's. */
const GATEWAY_STATUSES: ReadonlySet<number> = new Set([502, 504, 521, 522, 523, 524, 530])

/** The store wraps a request's error more than once; the bound only ends a chain that names itself. */
const MAX_CAUSES = 8

/** Whether a failed save is one whose request the Node server never answered, read along the error's causes. */
export function isServerUnreachable(error: unknown): boolean {
    let current = error
    for (let depth = 0; depth < MAX_CAUSES && current instanceof Error; depth++) {
        const { message } = current
        if (current instanceof TypeError && NO_ANSWER_TEXTS.some((text) => message.includes(text))) {
            return true
        }
        if (current instanceof NodeHttpError && GATEWAY_STATUSES.has(current.status)) {
            return true
        }
        current = current.cause
    }
    return false
}
