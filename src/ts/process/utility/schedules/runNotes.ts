import { getModelInfo } from '../../../model/modellist'
import { getModelContextLimit } from '../../../model/modelData/modelDataService.svelte'
import { DBState } from '../../../stores.svelte'
import type { OpenAIChat } from '../../index.svelte'
import { checklistPromptBlock, readChecklist } from '../conversations/checklist'
import { overWindow } from '../conversations/compaction'
import { readCompaction, type Conversation, type Turn } from '../conversations/conversationModel'
import { readIrisCardShapes } from '../conversations/irisCards'
import { usedMemoryMember, type UsedMemoryMember } from '../conversations/usedMemory'
import { recallMemory, renderMemoryBlock, revalidate, storedRecallLimits, type RecalledItem } from '../memory/memoryRecall'
import { itemCrossesPlace, type MemoryReader } from '../memory/memorySources'
import { labelledTurn, memoryReaderFor, promptTurnsAfter, shownTurnOf, type PresetCopy } from '../utilityConversation.svelte'
import { assembleUtilityPrompt } from '../utilityPrompt'

/**
 * What a scheduled run sends and reads: the messages of its request, and the remembered notes, past chats and checklist that
 * go with them. The page runner and the due-entry preparer both build their request here. Cards of earlier replies add their
 * `[Note]` lines as in a normal send. Nothing here writes. A failure
 * to read memory gives a request without notes.
 */

/**
 * The suggestion-card notes, loaded by `recallRunNotes` once a chat holds cards: its graph reaches Studio code, so a run
 * without cards never loads it. A load that fails leaves the lines out.
 */
let cardNotes: typeof import('../conversations/irisCardNote') | null = null

async function loadCardNotes(saved: Conversation): Promise<void> {
    if (cardNotes !== null || !saved.turns.some((turn) => readIrisCardShapes(turn).kind === 'items')) {
        return
    }
    try {
        cardNotes = await import('../conversations/irisCardNote')
    } catch (error) {
        console.error(error)
    }
}

/**
 * The messages a run on `copy` sends: the stored turns after the compaction point (and the summary), the Hybrid persona, the
 * preset's instructions, the checklist and the memory block, with `extraUserText` as a last user turn where no stored turn holds
 * the schedule's message. `changesChecklist` is true only for a request that offers the checklist tool, which its introduction then names.
 */
export function runPromptMessages(copy: PresetCopy, saved: Conversation, extraUserText: string | null, memoryBlock = '', changesChecklist = false): OpenAIChat[] {
    const shown = saved.turns.map(shownTurnOf).map(labelledTurn)
    const ids = saved.turns.map((turn) => turn.id)
    const compaction = readCompaction(saved)
    const through = compaction === undefined ? null : compaction.through
    const notes = cardNotes?.irisCardNotes({ conversationId: saved.id, priorIds: ids, through })
    const turns = promptTurnsAfter(shown, ids, through, notes?.byTurn)
    if (extraUserText !== null) {
        turns.push({ role: 'user', content: extraUserText })
    }
    const checklist = checklistPromptBlock(readChecklist(saved.record.checklist), changesChecklist)
    const summary = compaction?.summary
    const noted = summary !== undefined && notes !== undefined && notes.afterSummary !== '' ? `${summary}\n\n${notes.afterSummary}` : summary
    return assembleUtilityPrompt(copy, turns, '', noted, copy.persona, checklist, memoryBlock)
}

/** The notes and past messages chosen for a run; each request checks them again. */
export interface RunNotes {
    reader: MemoryReader
    items: RecalledItem[]
}

export interface RunNotesRequest {
    copy: PresetCopy
    /** The bound assistant's id; null when the conversation is unbound. */
    assistantId: string | null
    conversationId: string
    /** The conversation as the request carries it. */
    saved: Conversation
    /** The schedule's own text, never a note added to it. */
    scheduleText: string
    extraUserText: string | null
    /** The run whose own message `saved` may already hold, which is no earlier message; null when it holds none. */
    own: { id: string, slot: string } | null
    estimate: (messages: readonly OpenAIChat[], localOnly: boolean) => Promise<number>
}

function isOwnMessage(turn: Turn, own: RunNotesRequest['own']): boolean {
    const sched: unknown = turn.sched
    return own !== null && turn.role === 'user' && typeof sched === 'object' && sched !== null
        && 'id' in sched && sched.id === own.id && 'slot' in sched && sched.slot === own.slot
}

/** Recalls for one run as a typed send does, or null when it reads no memory, its notes do not fit the window, or the recall fails. */
export async function recallRunNotes(input: RunNotesRequest): Promise<RunNotes | null> {
    try {
        const { copy, saved, extraUserText, conversationId } = input
        await loadCardNotes(saved)
        const reader = memoryReaderFor({ assistantId: input.assistantId, workspaceId: null })
        if (reader === null) {
            return null
        }
        const estimate = (messages: readonly OpenAIChat[]): Promise<number> => input.estimate(messages, copy.connectionPin !== null)
        const earlier = saved.turns.filter((turn) => !isOwnMessage(turn, input.own))
            .map(shownTurnOf)
            .filter((shown) => shown.role === 'user' && shown.content !== '')
            .slice(-2)
            .map((shown) => shown.content)
        const recalled = await recallMemory({
            reader,
            askingConversationId: conversationId,
            query: { newest: input.scheduleText, earlier },
            limits: storedRecallLimits(),
            countTokens: (block) => estimate([{ role: 'system', content: block }]),
        })
        if (recalled.items.length === 0) {
            return null
        }
        // The notes are dropped first: a block that would put the prompt over the window is not sent.
        const window = getModelContextLimit(getModelInfo(copy.model), DBState.db)
        if (window !== undefined
            && overWindow(await estimate(runPromptMessages(copy, saved, extraUserText)) + await estimate([{ role: 'system', content: recalled.block }]), window)) {
            return null
        }
        return { reader, items: recalled.items }
    } catch (error) {
        console.error(error)
        return null
    }
}

/**
 * The memory block of one request and the record of what it quotes. Synchronous, so that the caller builds the request in the
 * same step: nothing deleted, changed or switched off before then is still in it.
 */
export function runMemoryNow(notes: RunNotes | null, conversationId: string): { block: string, member: UsedMemoryMember | null } {
    const none = { block: '', member: null }
    if (notes === null) {
        return none
    }
    try {
        const { reader } = notes
        const survivors = revalidate(reader, conversationId, notes.items)
        if (survivors.length === 0) {
            return none
        }
        return {
            block: renderMemoryBlock(survivors, reader.owner.kind),
            member: usedMemoryMember(reader, survivors, (item) => itemCrossesPlace(reader, item)),
        }
    } catch (error) {
        console.error(error)
        return none
    }
}
