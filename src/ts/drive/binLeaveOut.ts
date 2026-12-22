/**
 * Bin Leave-Out
 *
 * What a `.bin` export leaves out because upstream has no place for it, as one summary the export hands to a single
 * leave-out sheet instead of eight prompts. The summary lists the kinds in the order the per-kind prompts ask them, and a
 * kind that is absent from the profile is absent from the list, so an empty list means there is nothing to confirm.
 *
 * Pure: it reads the labels the export already computed and never changes them.
 */

import { FORK_ONLY_CHAT_KEYS, type ForkOnlyChatLabel, type ForkOnlyKind } from './exportAlternatives'

export type BinLeaveOutEntry =
    /** Chats whose alternatives are written as extra chats or left out. `branchChats` is the extra chats written. */
    | { kind: 'alternatives', count: number, labels: readonly ForkOnlyChatLabel[], branchChats: number }
    /** Chats that lose a kind of fork-only data other than alternatives. `kinds` are those kinds in table order. */
    | { kind: 'forkChatData', count: number, labels: readonly ForkOnlyChatLabel[], kinds: readonly ForkOnlyKind[] }
    | { kind: 'taskPresets', count: number, names: readonly string[] }
    /** `configured` names the workspaces that carry a config (skills, MCP servers, deny rules or a preset); present only when there is one. */
    | { kind: 'workspaces', count: number, names: readonly string[], configured?: readonly string[] }
    | { kind: 'themePacks', count: number, names: readonly string[] }
    | { kind: 'usageStats', count: 1 }
    | { kind: 'chroMemory', count: 1 }
    /** Unsent message edits and long-chat hint flags: drafts edits across all chats, hintChats chats whose hint flag is set. */
    | { kind: 'chatDrafts', drafts: number, hintChats: number }
    /** Preset field locks with no upstream flag (`presetFieldLocks`): the ids of the groups that are on. */
    | { kind: 'presetLocks', ids: readonly string[] }
    /** What the per-task parameter translation cannot carry: the presets it concerns and one line per preset, task and parameter or replaced block. */
    | { kind: 'taskParameters', presets: readonly string[], lines: readonly string[] }
    /** The Iris conversations: a `.bin` has no place for them, and they stay on this device. */
    | { kind: 'irisHistory', count: 1 }
    /** The Iris limits a person set (`irisToolRounds`, `irisCardLimit`, `irisHigherLimits`, `irisPendingDeleteLimit`, `irisPendingCreateLimit`): a `.bin` has no place for them, and they stay on this device. */
    | { kind: 'irisLimits', count: 1 }
    /** Saved Utility conversations (readable and unreadable) and the limits field: a `.bin` has no place for them, and they stay on this device. */
    | { kind: 'utilityConversations', count: number, unreadable: number, limits: boolean }
    /** The tool rounds per reply a person set for Utility and Hybrid (`utilityToolRounds`): a `.bin` has no place for it, and it stays on this device. */
    | { kind: 'utilityToolRounds', count: 1 }
    /** The skill library (one name per record, unreadable ones labelled by position) and whether its limits field is present: a `.bin` has no place for them, and they stay on this device. */
    | { kind: 'skillLibrary', count: number, names: readonly string[], limits: boolean }
    /** The MCP servers (one name per record, unreadable ones labelled by their stored name or by position): a `.bin` has no place for them or their secrets, and they stay on this device. */
    | { kind: 'mcpServers', count: number, names: readonly string[] }
    /** The custom slash commands (one name per record, records without a name labelled by position) and how many of them this version cannot read: a `.bin` has no place for them, and they stay on this device. */
    | { kind: 'slashCommands', count: number, unreadable: number, names: readonly string[] }
    /** The Hybrid assistants (one label per entry: name, else the preset's name, else position) and how many of them this version cannot read: a `.bin` has no place for them or the default's id, and they stay on this device. */
    | { kind: 'utilityAssistants', count: number, unreadable: number, names: readonly string[] }
    /** The assistant memory notes (every stored note entry) and how many of them this version cannot read: a `.bin` has no place for them, and they stay on this device. The choice, the recall count and the suppressions are dropped without being named. */
    | { kind: 'assistantMemory', count: number, unreadable: number }
    /** The reminders and scheduled runs (every stored entry) and how many of them this version cannot read: a `.bin` has no place for them, and they stay on this device. */
    | { kind: 'schedules', count: number, unreadable: number }

export interface BinLeaveOutInput {
    /** Every chat that loses fork-only data, as the export labelled them. */
    chats: readonly ForkOnlyChatLabel[]
    taskPresets: readonly string[]
    workspaces: readonly string[]
    /** The workspaces that carry a config, by name or position; absent or empty means the entry names none. */
    workspacesConfigured?: readonly string[]
    themePacks: readonly string[]
    usageStats: boolean
    chroMemory: boolean
    /** What the profile holds of the unsent edits and hint flags; both zero means there is nothing to leave out. */
    chatDrafts: { drafts: number, hintChats: number }
    /** The fork-only preset lock groups that are on; empty means the entry is absent. */
    presetLocks: readonly string[]
    /** What the per-task parameter translation leaves out; no lines means the entry is absent. */
    taskParameters: { presets: readonly string[], lines: readonly string[] }
    /** Whether the Iris store holds a conversation the user wrote in or an unreadable copy. */
    irisHistory: boolean
    /** Whether any of the three Iris limit fields is stored, whatever its value; false means the entry is absent. */
    irisLimits: boolean
    /** The saved Utility conversations a profile holds, unreadable ones included, and whether the limits field is present; all absent means the entry is absent. */
    utilityConversations: { count: number, unreadable: number, limits: boolean }
    /** Whether the tool rounds field is stored, whatever its value; false means the entry is absent. */
    utilityToolRounds: boolean
    /** The skill library records (or the position label of a non-array container) and whether the limits field is present; no names and no limits means the entry is absent. */
    skillLibrary: { names: readonly string[], limits: boolean }
    /** The MCP server records (or the position label of a non-array container); no names means the entry is absent. */
    mcpServers: readonly string[]
    /** The custom slash command records (or the position label of a non-array container) and how many this version cannot read; no names means the entry is absent. */
    slashCommands: { names: readonly string[], unreadable: number }
    /** The Hybrid assistant labels (or the position label of a non-array container) and how many this version cannot read; no names means the entry is absent. The default's id is never named. */
    utilityAssistants: { names: readonly string[], unreadable: number }
    /** The assistant memory notes and how many this version cannot read (a container it cannot read counts as one); zero notes means the entry is absent. */
    assistantMemory: { count: number, unreadable: number }
    /** The schedule entries and how many this version cannot read (a container it cannot read counts as one); zero entries means the entry is absent. */
    schedules: { count: number, unreadable: number }
}

/** The kinds the chat table names, in table order. */
const CHAT_KIND_ORDER: readonly ForkOnlyKind[] = FORK_ONLY_CHAT_KEYS
    .map((row) => row.kind)
    .filter((kind, index, all): kind is ForkOnlyKind => kind !== null && all.indexOf(kind) === index)

export function binLeaveOutSummary(input: BinLeaveOutInput): BinLeaveOutEntry[] {
    const summary: BinLeaveOutEntry[] = []
    const alternatives = input.chats.filter((label) => label.kinds.includes('alternatives'))
    if (alternatives.length > 0) {
        const branchChats = alternatives.reduce((sum, label) => sum + (label.branches?.chats ?? 0), 0)
        summary.push({ kind: 'alternatives', count: alternatives.length, labels: alternatives, branchChats })
    }
    const forkChats = input.chats.filter((label) => label.kinds.some((kind) => kind !== 'alternatives'))
    if (forkChats.length > 0) {
        const kinds = CHAT_KIND_ORDER.filter((kind) => kind !== 'alternatives' && forkChats.some((label) => label.kinds.includes(kind)))
        summary.push({ kind: 'forkChatData', count: forkChats.length, labels: forkChats, kinds })
    }
    if (input.taskPresets.length > 0) {
        summary.push({ kind: 'taskPresets', count: input.taskPresets.length, names: input.taskPresets })
    }
    if (input.workspaces.length > 0) {
        const configured = input.workspacesConfigured ?? []
        summary.push(configured.length > 0
            ? { kind: 'workspaces', count: input.workspaces.length, names: input.workspaces, configured }
            : { kind: 'workspaces', count: input.workspaces.length, names: input.workspaces })
    }
    if (input.themePacks.length > 0) {
        summary.push({ kind: 'themePacks', count: input.themePacks.length, names: input.themePacks })
    }
    if (input.usageStats) {
        summary.push({ kind: 'usageStats', count: 1 })
    }
    if (input.chroMemory) {
        summary.push({ kind: 'chroMemory', count: 1 })
    }
    if (input.chatDrafts.drafts > 0 || input.chatDrafts.hintChats > 0) {
        summary.push({ kind: 'chatDrafts', drafts: input.chatDrafts.drafts, hintChats: input.chatDrafts.hintChats })
    }
    if (input.presetLocks.length > 0) {
        summary.push({ kind: 'presetLocks', ids: input.presetLocks })
    }
    if (input.taskParameters.lines.length > 0) {
        summary.push({ kind: 'taskParameters', presets: input.taskParameters.presets, lines: input.taskParameters.lines })
    }
    if (input.irisHistory) {
        summary.push({ kind: 'irisHistory', count: 1 })
    }
    if (input.irisLimits) {
        summary.push({ kind: 'irisLimits', count: 1 })
    }
    const conversations = input.utilityConversations
    if (conversations.count > 0 || conversations.unreadable > 0 || conversations.limits) {
        summary.push({ kind: 'utilityConversations', count: conversations.count, unreadable: conversations.unreadable, limits: conversations.limits })
    }
    if (input.utilityToolRounds) {
        summary.push({ kind: 'utilityToolRounds', count: 1 })
    }
    const library = input.skillLibrary
    if (library.names.length > 0 || library.limits) {
        summary.push({ kind: 'skillLibrary', count: library.names.length, names: library.names, limits: library.limits })
    }
    if (input.mcpServers.length > 0) {
        summary.push({ kind: 'mcpServers', count: input.mcpServers.length, names: input.mcpServers })
    }
    if (input.slashCommands.names.length > 0) {
        summary.push({ kind: 'slashCommands', count: input.slashCommands.names.length, unreadable: input.slashCommands.unreadable, names: input.slashCommands.names })
    }
    if (input.utilityAssistants.names.length > 0) {
        summary.push({ kind: 'utilityAssistants', count: input.utilityAssistants.names.length, unreadable: input.utilityAssistants.unreadable, names: input.utilityAssistants.names })
    }
    if (input.assistantMemory.count > 0) {
        summary.push({ kind: 'assistantMemory', count: input.assistantMemory.count, unreadable: input.assistantMemory.unreadable })
    }
    if (input.schedules.count > 0) {
        summary.push({ kind: 'schedules', count: input.schedules.count, unreadable: input.schedules.unreadable })
    }
    return summary
}
