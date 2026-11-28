// The worker side of the pack judge: turns one request message into one answer. It is the only run-time importer of the
// validator on the judge path, so the main-thread modules stay free of it. A request carries labelled jobs; only the jobs of
// applied areas are judged and answered, and a job of any other area is dropped and never reaches the validator.
import { judgeAreaSheet, type AreaSheetJudgement } from '../index'
import { APPLIED_AREAS, type AppliedArea } from '../intake'

/** One job's worker-side cost. `cold` marks the first job of its area in this worker, the one that pays any one-time set-up. */
export interface JudgeJobTiming {
    readonly ms: number
    readonly cold: boolean
}

export type JudgeResponse =
    | { id: number; ok: true; results: Record<string, AreaSheetJudgement>; timing: Record<string, JudgeJobTiming>; readyAt: number }
    | { id: number; ok: false; error: string }

/** The epoch time at which this module finished evaluating, that is after the validator graph it imports has loaded. */
const readyAt = performance.timeOrigin + performance.now()

/** The areas this worker has judged; one worker serves one session, so a first job of an area is a cold one. */
const judgedAreas = new Set<AppliedArea>()

/** The most jobs one request may carry. */
export const MAX_JUDGE_JOBS = 16

interface JudgeJobInput {
    readonly label: string
    readonly area: string
    readonly text: string
    /** Closed: only `light`, and only on a popups job; anything else makes the whole request malformed. */
    readonly context?: 'light'
}

interface JudgeInput {
    readonly id: number
    readonly jobs: readonly JudgeJobInput[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isAppliedArea(area: string): area is AppliedArea {
    return (APPLIED_AREAS as readonly string[]).includes(area)
}

/** Narrows a request message: a safe-integer id and at most 16 jobs, each a unique non-empty label with a string area and text, and no context but `light` on a popups job. */
function readRequest(message: unknown): JudgeInput | null {
    if (!isRecord(message)) {
        return null
    }
    const { id, jobs } = message
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || !Array.isArray(jobs) || jobs.length > MAX_JUDGE_JOBS) {
        return null
    }
    const read: JudgeJobInput[] = []
    const labels = new Set<string>()
    for (const job of jobs) {
        if (!isRecord(job)) {
            return null
        }
        const { label, area, text, context } = job
        if (typeof label !== 'string' || label === '' || labels.has(label) || typeof area !== 'string' || typeof text !== 'string') {
            return null
        }
        if (context !== undefined && !(context === 'light' && area === 'popups')) {
            return null
        }
        labels.add(label)
        read.push(context === 'light' ? { label, area, text, context: 'light' } : { label, area, text })
    }
    return { id, jobs: read }
}

/** Never throws: a malformed request answers id -1, and a validator throw answers `ok: false` with its text. */
export function handleJudgeRequest(message: unknown): JudgeResponse {
    const request = readRequest(message)
    if (request === null) {
        return { id: -1, ok: false, error: 'malformed judge request' }
    }
    try {
        const entries: Array<[string, AreaSheetJudgement]> = []
        const timings: Array<[string, JudgeJobTiming]> = []
        for (const job of request.jobs) {
            if (isAppliedArea(job.area)) {
                const cold = !judgedAreas.has(job.area)
                judgedAreas.add(job.area)
                const start = performance.now()
                entries.push([job.label, judgeAreaSheet(job.area, job.text, undefined, job.area, job.context)])
                timings.push([job.label, { ms: performance.now() - start, cold }])
            }
        }
        // `fromEntries` defines each label as an own data property, so no label can reach a prototype.
        return { id: request.id, ok: true, results: Object.fromEntries(entries), timing: Object.fromEntries(timings), readyAt }
    } catch (error) {
        if (import.meta.env.DEV) {
            console.error('theme pack judge failed', error)
        }
        return { id: request.id, ok: false, error: String(error) }
    }
}
