import { saveAndWait } from 'src/ts/storage/commitWait'
import { readOnlyReason, type Compaction } from '../conversations/conversationModel'
import { storeRunSummary, summaryStored, type SummarySource } from './runSummary'
import { readBody, type IntakeSeams } from './scheduleIntake'
import { readSummaryItem, resolveSource, type SummaryBlob } from './summaryRecord'

/**
 * The import of the summaries an attended Node page finds in the outbox, after the replies of the same listing. A summary is
 * written through `storeRunSummary`, so only into a conversation that still holds what its request read. A record is removed
 * only after a confirmed save, or when a proven current tree shows that it cannot fit or that the conversation is gone; in
 * every other case it stays for a later pass. The tokens of a summary reach the conversation's usage once: in the step that
 * stores it, or, for one that no longer fits, by the page whose removal took the record. They are counted twice when a stored
 * record could not be removed before the chat got another summary. Nothing is shown for any of this.
 */

export interface SummaryIntakeSeams extends Pick<IntakeSeams,
    'host' | 'commitDeps' | 'sealed' | 'restoring' | 'cannotSave' | 'saved' | 'busyOn' | 'addUsage'> {
    /** Runs `judge` synchronously under the write lock only while the page's tree is proven the store's current tree. */
    currentTree: NonNullable<IntakeSeams['proveDead']>
    conversationGone(conversationId: string): boolean
}

type ReadableSummary = NonNullable<ReturnType<typeof readSummaryItem>>

export interface Listed<T> {
    /** Null for a record that cannot be read here; it stays, and holds the later ones of its conversation. */
    item: T | null
    conversationId: string
    createdAt: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A deliverable listed record with what orders it, or null for one that says neither which conversation nor when. */
function listedOf(raw: unknown): Listed<ReadableSummary> | null {
    const item = readSummaryItem(raw)
    if (item !== null) {
        return { item, conversationId: item.blob.conversationId, createdAt: item.blob.createdAt }
    }
    if (!isRecord(raw) || raw.class !== 'deliver' || !isRecord(raw.header)) {
        return null
    }
    const blob = raw.header.blob
    return isRecord(blob) && typeof blob.conversationId === 'string' && typeof blob.createdAt === 'number'
        ? { item: null, conversationId: blob.conversationId, createdAt: blob.createdAt }
        : null
}

export async function consume(seams: Pick<SummaryIntakeSeams, 'host'>, key: string): Promise<'removed' | 'absent' | 'kept'> {
    const answer = await seams.host.outboxConsume(key)
    return answer.kind === 'ok' && (answer.value.result === 'removed' || answer.value.result === 'absent') ? answer.value.result : 'kept'
}

export function blocked(seams: Pick<SummaryIntakeSeams, 'sealed' | 'restoring' | 'cannotSave'>): boolean {
    return seams.sealed() || seams.restoring() || seams.cannotSave() !== null
}

async function readText(seams: SummaryIntakeSeams, key: string): Promise<string | null> {
    const body = await readBody(seams.host, key)
    if (body === null) {
        return null
    }
    try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(body)
        return text === '' ? null : text
    } catch {
        return null
    }
}

/** One record. True when it has left the outbox; false when it stays, and with it the later ones of its conversation. */
async function importOne(seams: SummaryIntakeSeams, key: string, blob: SummaryBlob): Promise<boolean> {
    const { conversationId, through, createdAt, modelKey, usage } = blob
    const text = await readText(seams, key)
    if (text === null) {
        return false
    }
    const proof = await seams.currentTree(() => ({ saved: seams.saved(conversationId), gone: seams.conversationGone(conversationId) }))
    if (!proof.current) {
        return false
    }
    if (proof.value.gone) {
        return !blocked(seams) && await consume(seams, key) !== 'kept'
    }
    const proven = proof.value.saved
    if (proven === undefined || readOnlyReason(proven) !== null) {
        return false
    }
    const source: SummarySource | null = await resolveSource(proven, blob)
    const compaction: Compaction = { summary: text, through, createdAt, modelKey }
    const deps = seams.commitDeps()
    const addUsage = (): void => {
        if (usage !== null) {
            seams.addUsage(conversationId, { modelKey, reported: usage, estimated: null })
        }
    }
    // The synchronous stretch: nothing here awaits, so the checks and the store see one state of the page.
    const step = ((): { kind: 'stays' } | { kind: 'refused' } | { kind: 'stored', before: number } => {
        if (blocked(seams) || seams.busyOn(conversationId)) {
            return { kind: 'stays' }
        }
        const now = seams.saved(conversationId)
        if (now === undefined || readOnlyReason(now) !== null) {
            return { kind: 'stays' }
        }
        if (summaryStored(now, compaction)) {
            // Nothing is written, and the save request adds a mark of its own: a commit past `count - 1` covers the earlier write.
            return { kind: 'stored', before: Math.max(0, deps.getMarkCount() - 1) }
        }
        if (source === null) {
            return { kind: 'refused' }
        }
        const before = deps.getMarkCount()
        if (!storeRunSummary(conversationId, source, compaction)) {
            return { kind: 'stays' }
        }
        addUsage()
        return { kind: 'stored', before }
    })()
    if (step.kind === 'stays') {
        return false
    }
    if (step.kind === 'refused') {
        const answer = await consume(seams, key)
        if (answer === 'removed') {
            addUsage()
        }
        return answer !== 'kept'
    }
    const exit = await saveAndWait(deps, step.before, new AbortController().signal)
    if (exit !== 'covered' || seams.cannotSave() !== null) {
        return false
    }
    return await consume(seams, key) !== 'kept'
}

/**
 * Imports listed records of one kind, one after the other, oldest first. `importOne` answers true when the record has left the
 * outbox. An error is logged, and `what` names the record.
 */
export async function importInOrder<T>(
    items: readonly unknown[], read: (raw: unknown) => Listed<T> | null, importOne: (item: T) => Promise<boolean>, what: string,
): Promise<void> {
    const listed = items.map(read).filter((entry) => entry !== null).sort((a, b) => a.createdAt - b.createdAt)
    // A later record of a conversation may be built on an earlier one, so it waits while that one stays.
    const held = new Set<string>()
    for (const { item, conversationId } of listed) {
        if (held.has(conversationId)) {
            continue
        }
        let left = false
        try {
            left = item !== null && await importOne(item)
        } catch (error) {
            console.error(`Schedules: A waiting ${what} could not be imported:`, error)
        }
        if (!left) {
            held.add(conversationId)
        }
    }
}

/** Imports the listed summary records, one after the other, oldest first. */
export function importSummaries(items: readonly unknown[], seams: SummaryIntakeSeams): Promise<void> {
    return importInOrder(items, listedOf, ({ key, blob }) => importOne(seams, key, blob), 'summary')
}
