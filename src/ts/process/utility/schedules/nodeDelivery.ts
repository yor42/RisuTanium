import type { NodeAppendAnswer } from './scheduledRun'
import { capMinutesMs } from './scheduleLedger'

/**
 * How the Node runner gets one outbox record onto the server: the same header and body are posted until the server answers, or
 * the delivery window ends. A reply's record and a summary's are sent this way.
 */

/** The longest an append and the settle keep trying after the reply is complete, unless the run's own minutes end first. */
const DELIVERY_WINDOW_MS = 240_000
export const DELIVERY_RETRY_MS: readonly number[] = [2_000, 4_000, 8_000, 15_000]

/** When a delivery stops being tried again: after its window, or earlier at the end of the run's own time limit. */
export function deliveryEnd(now: number, startedAt: number, minutes: number): number {
    const limit = capMinutesMs(minutes)
    return Math.min(now + DELIVERY_WINDOW_MS, limit === null ? Number.POSITIVE_INFINITY : startedAt + limit)
}

export function utf8ToBase64(bytes: Uint8Array): string {
    let binary = ''
    for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    }
    return btoa(binary)
}

/**
 * `stored`: the server answered 200 (`stored` or `exists`). `stale`: a restore. `refused`: an answer no retry changes.
 * `unanswered`: the window ended without one.
 */
export type PostOutcome = 'stored' | 'stale' | 'refused' | 'unanswered'

export interface PostSeams {
    /** Posts one record; rejects on a transport failure. */
    append: (headerLine: string, body64: string) => Promise<NodeAppendAnswer>
    now: () => number
    sleep: (ms: number) => Promise<void>
}

/** Posts the same bytes until the server answers or the window ends; `restored` says a restore ends the tries. */
export async function postRecord(
    seams: PostSeams, headerLine: string, body64: string, windowEnd: number, restored: () => boolean,
): Promise<PostOutcome> {
    for (let step = 0; ; step++) {
        if (restored()) {
            return 'stale'
        }
        let answer: NodeAppendAnswer | null
        try {
            answer = await seams.append(headerLine, body64)
        } catch {
            answer = null
        }
        if (answer !== null) {
            if (answer.status === 200) {
                return 'stored'
            }
            if (answer.status === 409 && answer.code === 'schedule-outbox-stale') {
                return 'stale'
            }
            const again = answer.status === 423 || answer.status >= 500 || (answer.status === 409 && answer.code === 'schedule-rev')
            if (!again) {
                return 'refused'
            }
        }
        if (seams.now() >= windowEnd) {
            break
        }
        await seams.sleep(DELIVERY_RETRY_MS[Math.min(step, DELIVERY_RETRY_MS.length - 1)])
        if (seams.now() >= windowEnd) {
            break
        }
    }
    return 'unanswered'
}
