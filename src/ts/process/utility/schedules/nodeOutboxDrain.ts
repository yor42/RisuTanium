import { language } from 'src/lang'
import { DBState } from '../../../stores.svelte'
import { postToast, type PlainToastInit } from 'src/ts/toast/toastHost.svelte'
import { noticeName } from './runCopy'
import { outboxConsume, outboxList, pauseList, pauseRemove, schedulePauseCapable, type RunnerAnswer } from './nodeRunnerTransport'
import { readSchedules } from './scheduleList'
import { isCardsItem } from './cardsRecord'
import { isChecklistItem } from './checklistRecord'
import { isSummaryItem } from './summaryRecord'

/**
 * The dropped drain of an attended Node page (MC-13930, MC-14632). A restore makes every record present at its clear
 * undeliverable; the server lists those as `dropped` and keeps their bodies until a page has shown the notice. One pass lists the
 * dropped class, shows one notice per record (the schedule's name when the page still holds it, no name otherwise), and only then
 * consumes the record with `as=dropped`. Show then consume: a crash between the two shows the notice again on the next page life
 * and never loses it. A record whose consume failed was shown in this page life, so the next pass only retries the consume. The
 * intake's report path is not used here: it acknowledges unshown any row whose schedule the database no longer holds, which is
 * the usual case after a restore. An exception-report, a summary, a checklist or a set of suggestion cards is no reply and is
 * consumed without a notice.
 *
 * A restore drops the waiting calls of paused runs too. On a server that holds them, the pass then lists them and treats each
 * `dropped` one the same way: notice (in words of its own, since no reply was due), then delete. An entry of any other class is left alone. A list or delete that fails is
 * tried again by the next drain, and costs the outbox records nothing.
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
    pauseCapable: () => Promise<boolean>
    pauseList: () => Promise<RunnerAnswer>
    pauseRemove: (key: string) => Promise<RunnerAnswer>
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
    pauseCapable: schedulePauseCapable,
    pauseList,
    pauseRemove,
}

/** The records whose notice this page life showed, whether or not their consume succeeded. */
const shownKeys = new Set<string>()
/** The waiting calls whose notice this page life showed, whether or not their delete succeeded. */
const shownPauses = new Set<string>()
let running: Promise<void> | null = null
let again = false

function idOf(item: JsonRecord): string | null {
    const header = item.header
    const blob = isRecord(header) ? header.blob : null
    return isRecord(blob) && typeof blob.id === 'string' ? blob.id : null
}

/** Shows the dropped notice `text` with the schedule's name when the page holds it. False when it could not be shown. */
function notify(deps: DroppedDrainDeps, id: string | null, text: string): boolean {
    const name = id === null ? null : deps.nameOf(id)
    try {
        deps.post(name === null ? { kind: 'info', text } : { kind: 'info', text, sub: name })
    } catch (error) {
        console.error('Schedules: A dropped-record notice could not be shown:', error)
        return false
    }
    return true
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
            // A dropped exception-report, summary, checklist or set of cards is no reply: it shows no notice and is only consumed.
            // A report's changes reach the page through the run's own failed outcome; a summary's chat is summarized again when
            // needed; the reply of a checklist or of cards shows the notice.
            if (!shownKeys.has(key) && !isReport(raw) && !isSummaryItem(raw) && !isChecklistItem(raw) && !isCardsItem(raw)) {
                // A notice that could not be shown is not consumed: the record stays for the next pass.
                if (!notify(deps, idOf(raw), language.scheduledRuns.replyDroppedRestore)) {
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

/** The schedule a waiting call belongs to, as the listing gives it: the blob of its `pause` member. */
function pauseIdOf(item: JsonRecord): string | null {
    const blob = isRecord(item.pause) ? item.pause.blob : null
    return isRecord(blob) && typeof blob.id === 'string' ? blob.id : null
}

async function pausePass(deps: DroppedDrainDeps): Promise<void> {
    if (!await deps.pauseCapable()) {
        return
    }
    let answer: RunnerAnswer
    try {
        answer = await deps.pauseList()
    } catch {
        return
    }
    const body = answer.body
    if (answer.status !== 200 || !isRecord(body) || !Array.isArray(body.items)) {
        return
    }
    for (const raw of body.items) {
        if (!isRecord(raw) || typeof raw.key !== 'string' || raw.class !== 'dropped') {
            continue
        }
        const key = raw.key
        if (!shownPauses.has(key)) {
            // An entry whose notice could not be shown is not deleted.
            if (!notify(deps, pauseIdOf(raw), language.scheduledRuns.pauseDroppedRestore)) {
                continue
            }
            shownPauses.add(key)
        }
        try {
            await deps.pauseRemove(key)
        } catch {
            // A failed delete is retried by the next drain without a second notice.
        }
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
                await pausePass(deps)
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
    shownPauses.clear()
    running = null
    again = false
}
