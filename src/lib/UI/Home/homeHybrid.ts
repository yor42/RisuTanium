import { isPlaceholder, isSideChatRecord, readAssistantBinding, readOnlyReason, type Conversation, type SavedConversation } from 'src/ts/process/utility/conversations/conversationModel'
import { hasPersona, type TaskPreset } from 'src/ts/process/utility/taskPreset'
import type { UtilityWorkspace } from 'src/ts/storage/database.svelte'

/** How many recent Hybrid conversations the Hybrid Home lists. */
export const HYBRID_RECENT_LIMIT = 5
/** How many workspace chips, and separately how many persona-preset chips, the Hybrid Home lists. */
export const HYBRID_CHIP_LIMIT = 4

/**
 * 'newer': this build cannot run the conversation (a newer build saved it). 'assistant': its assistant was deleted or
 * cannot be read, so it opens read-only. 'workspace': its workspace was deleted, so it opens read-only. null: it resumes
 * normally.
 */
export type HybridRowNote = 'newer' | 'assistant' | 'workspace' | null

export interface HybridRow {
    id: string
    /** The shown title; '' when there is none, so the caller shows the untitled label. */
    title: string
    updatedAt: number
    note: HybridRowNote
}

/** The stored title, or '' when it is absent or not a string. */
export function storedTitle(conversation: Conversation): string {
    return typeof conversation.record.title === 'string' ? conversation.record.title : ''
}

function noteOf(conversation: Conversation, workspaceIds: ReadonlySet<string>, assistantIds: ReadonlySet<string> | undefined): HybridRowNote {
    if (readOnlyReason(conversation) !== null) {
        return 'newer'
    }
    if (assistantIds !== undefined) {
        // Exact id only: a binding this build cannot read or an id the page's list does not hold is an orphan.
        const binding = readAssistantBinding(conversation.record)
        if (binding.kind === 'unreadable' || (binding.kind === 'bound' && !assistantIds.has(binding.id))) {
            return 'assistant'
        }
    }
    const workspaceId = conversation.record.workspaceId
    return typeof workspaceId === 'string' && !workspaceIds.has(workspaceId) ? 'workspace' : null
}

/**
 * The newest conversations of `mode` by `updatedAt`, newest first. Placeholders and other modes are skipped; read-only
 * ones stay listed with their note; side chats are never listed (they open from their own entries and History).
 * `assistantIds` are the readable assistants of the page: a row bound to another id
 * is marked 'assistant'; without the set no row is. `titleOf` gives a listed row its title (default: the stored one). The
 * input list is never mutated.
 */
export function recentModeRows(saved: readonly SavedConversation[], workspaceIds: ReadonlySet<string>, mode: 'hybrid' | 'utility', assistantIds?: ReadonlySet<string>, titleOf: (conversation: Conversation) => string = storedTitle): HybridRow[] {
    const rows: HybridRow[] = []
    for (const item of saved) {
        if (isPlaceholder(item) || item.record.mode !== mode || isSideChatRecord(item.record)) {
            continue
        }
        rows.push({
            id: item.id,
            title: titleOf(item),
            updatedAt: item.record.updatedAt,
            note: noteOf(item, workspaceIds, assistantIds),
        })
    }
    return rows.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, HYBRID_RECENT_LIMIT)
}

/** The newest Hybrid conversations (see `recentModeRows`). */
export function recentHybridRows(saved: readonly SavedConversation[], workspaceIds: ReadonlySet<string>, assistantIds?: ReadonlySet<string>, titleOf?: (conversation: Conversation) => string): HybridRow[] {
    return recentModeRows(saved, workspaceIds, 'hybrid', assistantIds, titleOf)
}

/** Whether any saved conversation (of either mode) is readable, which is what the screen's history lists. */
export function hasReadableConversation(saved: readonly SavedConversation[]): boolean {
    return saved.some((item) => !isPlaceholder(item))
}

/** The newest workspaces by `createdAt`, newest first. The input list is never mutated. */
export function workspaceChips(workspaces: readonly UtilityWorkspace[]): UtilityWorkspace[] {
    return [...workspaces].sort((a, b) => b.createdAt - a.createdAt).slice(0, HYBRID_CHIP_LIMIT)
}

/** The first presets, in list order, that carry persona text. */
export function personaChips(presets: readonly TaskPreset[]): TaskPreset[] {
    return presets.filter((preset) => hasPersona(preset)).slice(0, HYBRID_CHIP_LIMIT)
}

/** The first presets, in list order, persona ones included: a persona preset runs in Utility mode too. */
export function taskPresetChips(presets: readonly TaskPreset[]): TaskPreset[] {
    return presets.slice(0, HYBRID_CHIP_LIMIT)
}
