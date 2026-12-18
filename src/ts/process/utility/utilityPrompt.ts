import type { OpenAIChat } from '../index.svelte'
import type { TaskPreset } from './taskPreset'

/** One finished turn of a Utility conversation, as the request carries it. */
export interface UtilityPromptTurn {
    role: 'user' | 'assistant'
    content: string
}

/**
 * The messages of a Utility or Hybrid request: one system message, then the turns in order. The system text is, in
 * order, the Hybrid persona (first; '' in Utility), the preset's instructions and the workspace instructions of a run with
 * a workspace, each kept only when not blank and joined by a blank line. Every part is literal: nothing is trimmed,
 * parsed, expanded or replaced, and nothing is added from a character, user persona, lorebook or the chat. A request with
 * no system text leaves out the system message rather than sending an empty one. Workspace instruction text is data and
 * nothing else is derived from it.
 */
export function assembleUtilityPrompt(preset: Pick<TaskPreset, 'instructions'>, turns: readonly UtilityPromptTurn[], workspaceInstructions = '', summary?: string, persona = '', checklist = '', memory = ''): OpenAIChat[] {
    const messages: OpenAIChat[] = []
    const system = [persona, preset.instructions, workspaceInstructions].filter(part => part.trim() !== '').join('\n\n')
    if (system !== '') {
        messages.push({ role: 'system', content: system })
    }
    // The summary of the turns before the compaction point goes right after the instructions; the turns it stands for are not sent.
    if (summary !== undefined) {
        messages.push({ role: 'system', content: `${SUMMARY_PREFIX}\n${summary}` })
    }
    // The checklist block (already bounded and escaped) goes after the summary, before the turns; blank sends no message.
    if (checklist.trim() !== '') {
        messages.push({ role: 'system', content: checklist })
    }
    // The assistant-memory block (already bounded and delimited) goes after the checklist, before the turns; blank sends no message.
    if (memory.trim() !== '') {
        messages.push({ role: 'system', content: memory })
    }
    for (const turn of turns) {
        messages.push({ role: turn.role, content: turn.content })
    }
    return messages
}

/** The boundary note that introduces a stored summary in the sent prompt. */
export const SUMMARY_PREFIX = 'Summary of the earlier part of this conversation:'

/** The system text of a summary request. */
export const COMPACTION_INSTRUCTIONS = 'Summarize the conversation below so it can be continued later. Keep the facts, decisions, open tasks, names and file paths that matter for continuing. Write plain text with no preamble.'

/** A turn as the summary request carries it: its state and failure text are labelled so the summary can say how it ended. */
export interface LabelledTurn extends UtilityPromptTurn {
    state?: 'stopped' | 'failed'
    error?: string
}

function labelOf(turn: LabelledTurn): string {
    if (turn.role === 'user') {
        return 'User'
    }
    if (turn.state === 'stopped') {
        return 'Assistant (stopped)'
    }
    if (turn.state === 'failed') {
        return `Assistant (failed: ${turn.error ?? ''})`
    }
    return 'Assistant'
}

/**
 * The messages of a summary request: the summarizer instructions, then one user message holding the transcript. A previous
 * summary comes first, folded in, then each turn labelled by role (and by a stopped or failed state). Deterministic.
 */
export function assembleCompactionPrompt(previousSummary: string | null, turns: readonly LabelledTurn[]): OpenAIChat[] {
    const parts: string[] = []
    if (previousSummary !== null) {
        parts.push(`Earlier summary:\n${previousSummary}`)
    }
    for (const turn of turns) {
        parts.push(`${labelOf(turn)}: ${turn.content}`)
    }
    return [
        { role: 'system', content: COMPACTION_INSTRUCTIONS },
        { role: 'user', content: parts.join('\n\n') },
    ]
}
