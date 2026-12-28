import type { OpenAIChat } from '../../index.svelte'
import { compactionTarget, overWindow, shouldAutoCompact } from '../conversations/compaction'
import { canContinueCapped, readCompaction, readOnlyReason, type Compaction, type Conversation, type Turn } from '../conversations/conversationModel'
import { getSavedConversation, writeRecordField } from '../conversations/conversationStore'
import { carriesSummaryText, labelledTurn, reloadOpenConversation, shownTurnOf, type PresetCopy } from '../utilityConversation.svelte'
import { assembleCompactionPrompt, type LabelledTurn } from '../utilityPrompt'
import { runPromptMessages } from './runNotes'

/**
 * The summary a scheduled run makes before it asks for its reply, when the conversation is too long: whether one is worth
 * making, what it reads and the guarded store of its result. On a page the run stores it before its own message; the Node
 * runner keeps it as an outbox record that a page stores later through the same guarded store. The request itself is the
 * engine's `requestSummary`.
 */

/** A summary is made only when it takes at least this share of the model's window out of the prompt. */
export const SUMMARY_MIN_GAIN = 0.2

export type RunSummaryPlan = 'send' | 'summarize' | 'too-long'

type Estimate = (messages: readonly OpenAIChat[], localOnly: boolean) => Promise<number>

/** A turn as the guarded store compares it. */
type CoveredTurn = Pick<Turn, 'id' | 'role' | 'content' | 'state' | 'error'>

export interface SummarySource {
    /** The id of the last turn the summary covers. */
    through: string
    /** The summary the new one folds in; null without one. */
    previous: Compaction | null
    /** The newly covered turns as they were read. */
    covered: CoveredTurn[]
    /** The newly covered turns as the summary request reads them. */
    turns: LabelledTurn[]
}

/** Whether the last two turns are the pair `continueCapped` removes. */
function endsWithContinuePair(turns: readonly Turn[]): boolean {
    const last = turns[turns.length - 1]
    return last !== undefined && canContinueCapped(last) && turns[turns.length - 2]?.role === 'user'
}

export interface SummaryScope {
    /**
     * A last user turn without a reply stays out of the summary. Set where the reader cannot see whether a page is still
     * answering it; a page leaves it unset.
     */
    keepUnanswered?: boolean
}

/** How many turns at the end of `turns` a summary leaves out: the pair Continue removes, or a last user turn kept as unanswered. */
function keptAtEnd(turns: readonly Turn[], scope: SummaryScope): number {
    if (endsWithContinuePair(turns)) {
        return 2
    }
    return scope.keepUnanswered === true && turns[turns.length - 1]?.role === 'user' ? 1 : 0
}

/** The source of a summary that covers the turns `from` to `to` of `saved` on top of `previous`. */
export function sourceBetween(saved: Conversation, previous: Compaction | null, from: number, to: number): SummarySource {
    const covered = saved.turns.slice(from, to + 1)
    return {
        through: saved.turns[to].id,
        previous,
        covered: covered.map(({ id, role, content, state, error }) => ({ id, role, content, state, error })),
        turns: covered.map(shownTurnOf).map(labelledTurn).filter(carriesSummaryText),
    }
}

/**
 * What a summary made now would read: every stored turn after the current summary point. The run's own message is not stored
 * yet, so a virtual last user turn makes the last stored turn the end of the summary. A last pair Continue would remove stays
 * out, so the turn a summary ends at is never removed, and so does a last unanswered turn where `scope` keeps it. Null with
 * nothing new to cover.
 */
export function summarySourceOf(saved: Conversation, scope: SummaryScope = {}): SummarySource | null {
    const previous = readCompaction(saved) ?? null
    const roles = saved.turns.map((turn) => (turn.role === 'user' ? 'user' as const : 'assistant' as const))
    const ids = saved.turns.map((turn) => turn.id)
    const through = previous === null ? null : previous.through
    // Without the virtual turn the newest user turn is a real one (the pair's own, or the kept one), so the summary ends before it.
    const target = keptAtEnd(saved.turns, scope) > 0
        ? compactionTarget(ids, roles, through)
        : compactionTarget([...ids, ''], [...roles, 'user'], through)
    if (target === null) {
        return null
    }
    return sourceBetween(saved, previous, target.coveredFrom, target.coveredTo)
}

/**
 * Whether a run of `saved` sends as it is, summarizes first or cannot be helped. Below 80% of the window it sends. A summary
 * is worth making only when the turns it replaces fill `SUMMARY_MIN_GAIN` of the window and its own request fits; otherwise
 * the run sends while the prompt is under the window. An unknown window always sends.
 *
 * `sent` is what the request would carry where that is more than `saved` (waiting replies): only the 80% test reads it. What
 * a summary covers, what it gains and whether the prompt fits come from `saved`, since a request leaves waiting replies out
 * to fit.
 */
export async function planRunSummary(
    copy: PresetCopy, saved: Conversation, text: string, window: number | undefined, estimate: Estimate,
    sent: Conversation = saved, scope: SummaryScope = {},
): Promise<RunSummaryPlan> {
    if (window === undefined) {
        return 'send'
    }
    const sizeOf = (messages: readonly OpenAIChat[]): Promise<number> => estimate(messages, copy.connectionPin !== null)
    const sentSize = await sizeOf(runPromptMessages(copy, sent, text))
    if (!shouldAutoCompact(sentSize, window)) {
        return 'send'
    }
    const size = sent === saved ? sentSize : await sizeOf(runPromptMessages(copy, saved, text))
    const source = summarySourceOf(saved, scope)
    if (source !== null) {
        const previous = source.previous
        // What a new summary cannot take out: every turn up to the current one, and the turns left at the end.
        const summarized = previous === null ? [] : saved.turns.slice(0, saved.turns.findIndex((turn) => turn.id === previous.through) + 1)
        const atEnd = keptAtEnd(saved.turns, scope)
        const kept = atEnd > 0 ? [...summarized, ...saved.turns.slice(-atEnd)] : summarized
        const gain = size - await sizeOf(runPromptMessages(copy, { ...saved, turns: kept }, text))
        if (gain >= SUMMARY_MIN_GAIN * window
            && !overWindow(await sizeOf(assembleCompactionPrompt(previous === null ? null : previous.summary, source.turns)), window)) {
            return 'summarize'
        }
    }
    return overWindow(size, window) ? 'too-long' : 'send'
}

function sameSummary(a: Compaction | null, b: Compaction | null): boolean {
    if (a === null || b === null) {
        return a === b
    }
    return a.through === b.through && a.createdAt === b.createdAt && a.summary === b.summary
}

function sameTurn(now: Turn | undefined, read: CoveredTurn): boolean {
    return now !== undefined && now.id === read.id && now.role === read.role && now.content === read.content
        && now.state === read.state && now.error === read.error
}

/**
 * Whether `saved` is still what the request of `source` read: the same earlier summary (no clock decides which is newer) and
 * the same covered turns right after it. Turns added after `through` do not matter.
 */
export function sourceFits(saved: Conversation, source: SummarySource): boolean {
    const current = readCompaction(saved) ?? null
    if (!sameSummary(current, source.previous)) {
        return false
    }
    const from = current === null ? 0 : saved.turns.findIndex((turn) => turn.id === current.through) + 1
    return source.covered.every((turn, index) => sameTurn(saved.turns[from + index], turn))
}

/** Whether `compaction` is the summary `saved` holds now. */
export function summaryStored(saved: Conversation, compaction: Compaction): boolean {
    const current = readCompaction(saved)
    return current !== undefined && sameSummary(current, compaction)
}

/**
 * Stores the summary of `source`, only while the conversation is not read-only and still fits it (`sourceFits`). Otherwise
 * nothing is written and the answer is false. Synchronous; the open view is read again from the store.
 */
export function storeRunSummary(conversationId: string, source: SummarySource, compaction: Compaction): boolean {
    const saved = getSavedConversation(conversationId)
    if (saved === undefined || readOnlyReason(saved) !== null) {
        return false
    }
    if (!sourceFits(saved, source)) {
        return false
    }
    const written = writeRecordField(conversationId, {
        key: 'compaction',
        value: { summary: compaction.summary, through: compaction.through, createdAt: compaction.createdAt, modelKey: compaction.modelKey },
    })
    if (!written.ok) {
        return false
    }
    // The stored last prompt size no longer describes what is sent.
    writeRecordField(conversationId, { key: 'lastPrompt', value: null })
    reloadOpenConversation(conversationId)
    return true
}
