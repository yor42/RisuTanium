import { language } from 'src/lang'
import { DBState } from '../../../stores.svelte'
import { postToast, type PlainToastInit } from 'src/ts/toast/toastHost.svelte'
import { noticeName } from './runCopy'
import { outboxConsume, outboxList, type RunnerAnswer } from './nodeRunnerTransport'
import { readSchedules } from './scheduleList'

/**
 * The dropped drain of an attended Node page (MC-13930, MC-14632). A restore makes every record present at its clear
 * undeliverable; the server lists those as `dropped` and keeps their bodies until a page has shown the notice. One pass lists the
 * dropped class, shows one notice per record (the schedule's name when the page still holds it, no name otherwise), and only then
 * consumes the record with `as=dropped`. Show then consume: a crash between the two shows the notice again on the next page life
 * and never loses it. A record whose consume failed was shown in this page life, so the next pass only retries the consume. The
 * intake's report path is not used here: it acknowledges unshown any row whose schedule the database no longer holds, which is
 * the usual case after a restore.
 */

const LIST_LIMIT = 64

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export interface DroppedDrainDeps {
    list: (cursor: string | undefined) => Promise<RunnerAnswer>
    consume: (key: string, restoreGen: number) => Promise<RunnerAnswer>
    post: (init: PlainToastInit) => void
    /** The name a notice gives the schedule, or null when it has none (the schedule is gone or unnamed). */
    nameOf: (id: string) => string | null
}

function defaultNameOf(id: string): string | null {
    try {
        const list = readSchedules(DBState.db.utilitySchedules)
        if (list.kind !== 'list') {
            return null
        }
        for (const view of list.items) {
            if (view.status !== 'unreadable' && view.envelope.id === id) {
                const name = noticeName(view.envelope.text ?? '')
                return name === '' ? null : name
            }
        }
    } catch {
        // A page without a database yet has no names to give.
    }
    return null
}

const DEFAULT_DEPS: DroppedDrainDeps = {
    list: (cursor) => outboxList({ ...(cursor === undefined ? {} : { cursor }), limit: LIST_LIMIT, cls: 'dropped' }),
    consume: (key, restoreGen) => outboxConsume(key, 'dropped', restoreGen),
    post: (init) => { postToast(init) },
    nameOf: defaultNameOf,
}

/** The records whose notice this page life showed, whether or not their consume succeeded. */
const shownKeys = new Set<string>()
let running: Promise<void> | null = null
let again = false

function idOf(item: JsonRecord): string | null {
    const header = item.header
    const blob = isRecord(header) ? header.blob : null
    return isRecord(blob) && typeof blob.id === 'string' ? blob.id : null
}

function isReport(item: JsonRecord): boolean {
    return isRecord(item.header) && item.header.kind === 'exception-report'
}

async function pass(deps: DroppedDrainDeps): Promise<void> {
    let cursor: string | undefined
    for (;;) {
        let answer: RunnerAnswer
        try {
            answer = await deps.list(cursor)
        } catch {
            return
        }
        const body = answer.body
        if (answer.status !== 200 || !isRecord(body) || !Array.isArray(body.items) || typeof body.restoreGen !== 'number') {
            return
        }
        for (const raw of body.items) {
            if (!isRecord(raw) || typeof raw.key !== 'string' || raw.class !== 'dropped') {
                continue
            }
            const key = raw.key
            // A dropped exception-report is no reply: it shows no notice and is only consumed. Its changes reach the page through
            // the run's own failed outcome.
            if (!shownKeys.has(key) && !isReport(raw)) {
                const id = idOf(raw)
                const name = id === null ? null : deps.nameOf(id)
                try {
                    deps.post(name === null ? { kind: 'info', text: language.scheduledRuns.replyDroppedRestore } : { kind: 'info', text: language.scheduledRuns.replyDroppedRestore, sub: name })
                } catch (error) {
                    // A notice that could not be shown is not consumed: the record stays for the next pass.
                    console.error('Schedules: A dropped-reply notice could not be shown:', error)
                    continue
                }
                shownKeys.add(key)
            }
            try {
                await deps.consume(key, body.restoreGen)
            } catch {
                // A failed consume is retried by the next pass without a second notice.
            }
        }
        if (typeof body.next !== 'string') {
            return
        }
        cursor = body.next
    }
}

/**
 * One drain; settles when it ends and never rejects. A call while a drain runs asks for one more pass after it and shares its
 * settling, so concurrent triggers never show a record twice.
 */
export function drainDroppedOutbox(overrides: Partial<DroppedDrainDeps> = {}): Promise<void> {
    if (running !== null) {
        again = true
        return running
    }
    const deps: DroppedDrainDeps = { ...DEFAULT_DEPS, ...overrides }
    const chain = (async () => {
        try {
            do {
                again = false
                await pass(deps)
            } while (again)
        } catch (error) {
            console.error('Schedules: The dropped-reply drain failed:', error)
        } finally {
            running = null
        }
    })()
    running = chain
    return chain
}

/** Forgets what this page life showed between tests. */
export function resetOutboxDrainForTests(): void {
    shownKeys.clear()
    running = null
    again = false
}
