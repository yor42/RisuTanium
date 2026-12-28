import type { OpenAIChat } from '../../index.svelte'
import { compactionTarget, overWindow, shouldAutoCompact } from '../conversations/compaction'
import { canContinueCapped, readCompaction, readOnlyReason, type Compaction, type Conversation, type Turn } from '../conversations/conversationModel'
import { getSavedConversation, writeRecordField } from '../conversations/conversationStore'
import { carriesSummaryText, labelledTurn, reloadOpenConversation, shownTurnOf, type PresetCopy } from '../utilityConversation.svelte'
import { assembleCompactionPrompt, type LabelledTurn } from '../utilityPrompt'
import { runPromptMessages } from './runNotes'

/**
 * The summary a scheduled run makes on the page before it stores its own message, when the conversation is too long: whether
 * one is worth making, what it reads and the guarded store of its result. The request itself is the engine's `requestSummary`.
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

/**
 * What a summary made now would read: every stored turn after the current summary point. The run's own message is not stored
 * yet, so a virtual last user turn makes the last stored turn the end of the summary. A last pair Continue would remove stays
 * out, so the turn a summary ends at is never removed. Null with nothing new to cover.
 */
export function summarySourceOf(saved: Conversation): SummarySource | null {
    const previous = readCompaction(saved) ?? null
    const roles = saved.turns.map((turn) => (turn.role === 'user' ? 'user' as const : 'assistant' as const))
    const ids = saved.turns.map((turn) => turn.id)
    const through = previous === null ? null : previous.through
    // Without the virtual turn the pair's own user turn is the newest one, so the summary ends before it.
    const target = endsWithContinuePair(saved.turns)
        ? compactionTarget(ids, roles, through)
        : compactionTarget([...ids, ''], [...roles, 'user'], through)
    if (target === null) {
        return null
    }
    const covered = saved.turns.slice(target.coveredFrom, target.coveredTo + 1)
    return {
        through: target.through,
        previous,
        covered: covered.map(({ id, role, content, state, error }) => ({ id, role, content, state, error })),
        turns: covered.map(shownTurnOf).map(labelledTurn).filter(carriesSummaryText),
    }
}

/**
 * Whether a run of `saved` sends as it is, summarizes first or cannot be helped. Below 80% of the window it sends. A summary
 * is worth making only when the turns it replaces fill `SUMMARY_MIN_GAIN` of the window and its own request fits; otherwise
 * the run sends while the prompt is under the window. An unknown window always sends.
 */
export async function planRunSummary(
    copy: PresetCopy, saved: Conversation, text: string, window: number | undefined, estimate: Estimate,
): Promise<RunSummaryPlan> {
    if (window === undefined) {
        return 'send'
    }
    const sizeOf = (messages: readonly OpenAIChat[]): Promise<number> => estimate(messages, copy.connectionPin !== null)
    const size = await sizeOf(runPromptMessages(copy, saved, text))
    if (!shouldAutoCompact(size, window)) {
        return 'send'
    }
    const source = summarySourceOf(saved)
    if (source !== null) {
        const previous = source.previous
        // What a new summary cannot take out: every turn up to the current one, and a last pair left for Continue.
        const summarized = previous === null ? [] : saved.turns.slice(0, saved.turns.findIndex((turn) => turn.id === previous.through) + 1)
        const kept = endsWithContinuePair(saved.turns) ? [...summarized, ...saved.turns.slice(-2)] : summarized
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
 * Stores the summary of `source`, only while the conversation is still what the request read: not read-only, the same earlier
 * summary (no clock decides which is newer) and the same covered turns right after it. Otherwise nothing is written and the
 * answer is false. Turns added after `through` do not matter. Synchronous; the open view is read again from the store.
 */
export function storeRunSummary(conversationId: string, source: SummarySource, compaction: Compaction): boolean {
    const saved = getSavedConversation(conversationId)
    if (saved === undefined || readOnlyReason(saved) !== null) {
        return false
    }
    const current = readCompaction(saved) ?? null
    if (!sameSummary(current, source.previous)) {
        return false
    }
    const from = current === null ? 0 : saved.turns.findIndex((turn) => turn.id === current.through) + 1
    if (!source.covered.every((turn, index) => sameTurn(saved.turns[from + index], turn))) {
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
