/**
 * S2-U1: the summary a `.bin` export hands to the leave-out sheet. Post-fix guard (new module): the labels are literals
 * shaped like the ones `exportForkOnlyLabels` returns, so only the counting and ordering rules are exercised.
 */
import { describe, expect, test } from 'vitest'
import { binLeaveOutSummary, type BinLeaveOutInput } from 'src/ts/drive/binLeaveOut'
import type { ForkOnlyChatLabel, ForkOnlyKind } from 'src/ts/drive/exportAlternatives'

function label(key: string, kinds: ForkOnlyKind[], branches?: ForkOnlyChatLabel['branches']): ForkOnlyChatLabel {
    return { key, text: `Char / ${key}`, kinds, ...(branches !== undefined ? { branches } : {}) }
}

const NONE: BinLeaveOutInput = { chats: [], taskPresets: [], workspaces: [], themePacks: [], usageStats: false, chroMemory: false, chatDrafts: { drafts: 0, hintChats: 0 }, presetLocks: [], taskParameters: { presets: [], lines: [] }, irisHistory: false, irisLimits: false, utilityConversations: { count: 0, unreadable: 0, limits: false }, utilityToolRounds: false, skillLibrary: { names: [], limits: false }, mcpServers: [], slashCommands: { names: [], unreadable: 0 }, utilityAssistants: { names: [], unreadable: 0 }, assistantMemory: { count: 0, unreadable: 0 }, schedules: { count: 0, unreadable: 0 } }

describe('binLeaveOutSummary', () => {
    test('nothing to leave out gives an empty list', () => {
        expect(binLeaveOutSummary(NONE)).toEqual([])
    })

    test('assistant memory: unreadable-only notes are named, zero notes name nothing', () => {
        expect(binLeaveOutSummary({ ...NONE, assistantMemory: { count: 1, unreadable: 1 } })).toEqual([{ kind: 'assistantMemory', count: 1, unreadable: 1 }])
        expect(binLeaveOutSummary({ ...NONE, assistantMemory: { count: 0, unreadable: 0 }, schedules: { count: 0, unreadable: 0 } })).toEqual([])
    })

    test('schedules: unreadable-only entries are named, zero entries name nothing', () => {
        expect(binLeaveOutSummary({ ...NONE, schedules: { count: 1, unreadable: 1 } })).toEqual([{ kind: 'schedules', count: 1, unreadable: 1 }])
        expect(binLeaveOutSummary({ ...NONE, schedules: { count: 0, unreadable: 0 } })).toEqual([])
    })

    test('every kind present is listed in the order the per-kind prompts ask them, with its count', () => {
        const summary = binLeaveOutSummary({
            chats: [label('a', ['alternatives'], { chats: 2, omitted: 1, bytes: 10 }), label('b', ['interruptedNote', 'hideNames'])],
            taskPresets: ['One', 'Two'],
            workspaces: ['Notes', 'Drafts', 'Misc'],
            themePacks: ['Pack'],
            usageStats: true,
            chroMemory: true,
            chatDrafts: { drafts: 4, hintChats: 1 },
            presetLocks: ['sampling', 'reasoning'],
            taskParameters: { presets: ['Mix'], lines: ['Mix / emotion / thinking_tokens'] },
            irisHistory: true,
            irisLimits: true,
            utilityConversations: { count: 3, unreadable: 1, limits: true },
            utilityToolRounds: false,
            skillLibrary: { names: ['Helper', '#2'], limits: true },
            mcpServers: ['Docs', '#2'],
            slashCommands: { names: ['greet', '#2'], unreadable: 1 },
            utilityAssistants: { names: ['Helper', '#2'], unreadable: 1 },
            assistantMemory: { count: 3, unreadable: 1 },
            schedules: { count: 2, unreadable: 1 },
        })
        expect(summary.map((entry) => entry.kind)).toEqual(['alternatives', 'forkChatData', 'taskPresets', 'workspaces', 'themePacks', 'usageStats', 'chroMemory', 'chatDrafts', 'presetLocks', 'taskParameters', 'irisHistory', 'irisLimits', 'utilityConversations', 'skillLibrary', 'mcpServers', 'slashCommands', 'utilityAssistants', 'assistantMemory', 'schedules'])
        expect(summary[18]).toEqual({ kind: 'schedules', count: 2, unreadable: 1 })
        expect(summary[17]).toEqual({ kind: 'assistantMemory', count: 3, unreadable: 1 })
        expect(summary[15]).toEqual({ kind: 'slashCommands', count: 2, unreadable: 1, names: ['greet', '#2'] })
        expect(summary[16]).toEqual({ kind: 'utilityAssistants', count: 2, unreadable: 1, names: ['Helper', '#2'] })
        expect(summary[14]).toEqual({ kind: 'mcpServers', count: 2, names: ['Docs', '#2'] })
        expect(summary[13]).toEqual({ kind: 'skillLibrary', count: 2, names: ['Helper', '#2'], limits: true })
        expect(summary[12]).toEqual({ kind: 'utilityConversations', count: 3, unreadable: 1, limits: true })
        expect(summary[11]).toEqual({ kind: 'irisLimits', count: 1 })
        expect(summary[10]).toEqual({ kind: 'irisHistory', count: 1 })
        expect(summary[8]).toEqual({ kind: 'presetLocks', ids: ['sampling', 'reasoning'] })
        expect(summary[9]).toEqual({ kind: 'taskParameters', presets: ['Mix'], lines: ['Mix / emotion / thinking_tokens'] })
        expect(summary.slice(0, 7).map((entry) => 'count' in entry ? entry.count : undefined)).toEqual([1, 1, 2, 3, 1, 1, 1])
        expect(summary[7]).toEqual({ kind: 'chatDrafts', drafts: 4, hintChats: 1 })
        const forkChat = summary[1]
        expect(forkChat.kind === 'forkChatData' && forkChat.kinds).toEqual(['interruptedNote', 'hideNames'])
    })

    test('a chat that holds only alternatives counts under alternatives alone', () => {
        const summary = binLeaveOutSummary({ ...NONE, chats: [label('a', ['alternatives'])] })
        expect(summary.map((entry) => entry.kind)).toEqual(['alternatives'])
    })

    test('a chat that holds alternatives and another kind counts under both, as the two prompts counted it', () => {
        const summary = binLeaveOutSummary({ ...NONE, chats: [label('a', ['alternatives', 'hideNames'])] })
        expect(summary.map((entry) => [entry.kind, 'count' in entry ? entry.count : undefined])).toEqual([['alternatives', 1], ['forkChatData', 1]])
        const forkChat = summary[1]
        expect(forkChat.kind === 'forkChatData' && forkChat.kinds).toEqual(['hideNames'])
    })

    test('the kinds of the fork-data entry follow the table order, not the order the chats list them', () => {
        const summary = binLeaveOutSummary({ ...NONE, chats: [label('a', ['hideNames']), label('b', ['memoryCoverage']), label('c', ['interruptedNote'])] })
        const forkChat = summary[0]
        expect(forkChat.kind === 'forkChatData' && forkChat.kinds).toEqual(['interruptedNote', 'memoryCoverage', 'hideNames'])
    })

    test('usage statistics appear only when the profile holds some', () => {
        expect(binLeaveOutSummary({ ...NONE, usageStats: true })).toEqual([{ kind: 'usageStats', count: 1 }])
        expect(binLeaveOutSummary({ ...NONE, usageStats: false })).toEqual([])
    })

    test('B1 reproducer: ChroMemory is listed last, after usage statistics, only when the export leaves it out', () => {
        expect(binLeaveOutSummary({ ...NONE, usageStats: true, chroMemory: true })).toEqual([{ kind: 'usageStats', count: 1 }, { kind: 'chroMemory', count: 1 }])
        expect(binLeaveOutSummary({ ...NONE, chroMemory: true })).toEqual([{ kind: 'chroMemory', count: 1 }])
        // guard: passes before and after
        expect(binLeaveOutSummary({ ...NONE, chroMemory: false })).toEqual([])
    })

    test('S6a reproducer: workspaces are listed with their names between task presets and theme packs, and only when the profile holds some', () => {
        const summary = binLeaveOutSummary({ ...NONE, taskPresets: ['One'], workspaces: ['Notes'], themePacks: ['Pack'] })
        expect(summary).toEqual([
            { kind: 'taskPresets', count: 1, names: ['One'] },
            { kind: 'workspaces', count: 1, names: ['Notes'] },
            { kind: 'themePacks', count: 1, names: ['Pack'] },
        ])
        // guard: passes before and after
        expect(binLeaveOutSummary({ ...NONE, workspaces: [] })).toEqual([])
    })

    test('the extra chats written add up over the chats that hold alternatives', () => {
        const summary = binLeaveOutSummary({
            ...NONE,
            chats: [label('a', ['alternatives'], { chats: 2, omitted: 0, bytes: null }), label('b', ['alternatives']), label('c', ['alternatives'], { chats: 3, omitted: 1, bytes: 5 })],
        })
        const alternatives = summary[0]
        expect(alternatives.kind === 'alternatives' && alternatives.branchChats).toBe(5)
        expect(alternatives.kind === 'alternatives' && alternatives.count).toBe(3)
    })

    test('T2.2 reproducer: the unsent edits are listed last, after ChroMemory, when either count is above zero', () => {
        expect(binLeaveOutSummary({ ...NONE, chroMemory: true, chatDrafts: { drafts: 2, hintChats: 0 } })).toEqual([{ kind: 'chroMemory', count: 1 }, { kind: 'chatDrafts', drafts: 2, hintChats: 0 }])
        expect(binLeaveOutSummary({ ...NONE, chatDrafts: { drafts: 0, hintChats: 3 } })).toEqual([{ kind: 'chatDrafts', drafts: 0, hintChats: 3 }])
        // guard: passes before and after
        expect(binLeaveOutSummary({ ...NONE, chatDrafts: { drafts: 0, hintChats: 0 } })).toEqual([])
        expect(binLeaveOutSummary({ ...NONE, presetLocks: [] })).toEqual([])
    })

    test('T-X1 the Iris conversations are listed alone, and last after every other kind', () => {
        expect(binLeaveOutSummary({ ...NONE, irisHistory: true })).toEqual([{ kind: 'irisHistory', count: 1 }])
        expect(binLeaveOutSummary({ ...NONE, chroMemory: true, irisHistory: true }).map((entry) => entry.kind)).toEqual(['chroMemory', 'irisHistory'])
        // guard: passes before and after
        expect(binLeaveOutSummary({ ...NONE, irisHistory: false, utilityConversations: { count: 0, unreadable: 0, limits: false } })).toEqual([])
    })

    test('T8b the saved Utility conversations entry appears for each of its parts alone, and last', () => {
        expect(binLeaveOutSummary({ ...NONE, utilityConversations: { count: 2, unreadable: 0, limits: false } })).toEqual([{ kind: 'utilityConversations', count: 2, unreadable: 0, limits: false }])
        expect(binLeaveOutSummary({ ...NONE, utilityConversations: { count: 0, unreadable: 0, limits: true } })).toEqual([{ kind: 'utilityConversations', count: 0, unreadable: 0, limits: true }])
        expect(binLeaveOutSummary({ ...NONE, utilityConversations: { count: 0, unreadable: 3, limits: false } })).toEqual([{ kind: 'utilityConversations', count: 0, unreadable: 3, limits: false }])
        expect(binLeaveOutSummary({ ...NONE, irisHistory: true, utilityConversations: { count: 1, unreadable: 1, limits: true } }).map((entry) => entry.kind)).toEqual(['irisHistory', 'utilityConversations'])
        // guard: passes before and after
        expect(binLeaveOutSummary({ ...NONE, utilityConversations: { count: 0, unreadable: 0, limits: false } })).toEqual([])
    })

    test('S-I11 the Iris limits entry follows the Iris conversations and precedes the Utility conversations', () => {
        expect(binLeaveOutSummary({ ...NONE, irisLimits: true })).toEqual([{ kind: 'irisLimits', count: 1 }])
        expect(binLeaveOutSummary({ ...NONE, irisHistory: true, irisLimits: true, utilityConversations: { count: 1, unreadable: 0, limits: false } }).map((entry) => entry.kind)).toEqual(['irisHistory', 'irisLimits', 'utilityConversations'])
        // guard: passes before and after
        expect(binLeaveOutSummary({ ...NONE, irisLimits: false })).toEqual([])
    })

    test('S-T11 the tool rounds entry follows the conversations entry and precedes the skill library', () => {
        expect(binLeaveOutSummary({ ...NONE, utilityToolRounds: true })).toEqual([{ kind: 'utilityToolRounds', count: 1 }])
        expect(binLeaveOutSummary({ ...NONE, utilityConversations: { count: 1, unreadable: 0, limits: false }, utilityToolRounds: true, skillLibrary: { names: ['#1'], limits: false } }).map((entry) => entry.kind)).toEqual(['utilityConversations', 'utilityToolRounds', 'skillLibrary'])
        // guard: passes before and after
        expect(binLeaveOutSummary({ ...NONE, utilityToolRounds: false })).toEqual([])
    })

    test('T16 the skill library entry appears for names alone, limits alone and both, and last', () => {
        expect(binLeaveOutSummary({ ...NONE, skillLibrary: { names: ['A', 'B'], limits: false } })).toEqual([{ kind: 'skillLibrary', count: 2, names: ['A', 'B'], limits: false }])
        expect(binLeaveOutSummary({ ...NONE, skillLibrary: { names: [], limits: true } })).toEqual([{ kind: 'skillLibrary', count: 0, names: [], limits: true }])
        expect(binLeaveOutSummary({ ...NONE, utilityConversations: { count: 1, unreadable: 0, limits: false }, skillLibrary: { names: ['#1'], limits: true } }).map((entry) => entry.kind)).toEqual(['utilityConversations', 'skillLibrary'])
        // guard: passes before and after
        expect(binLeaveOutSummary({ ...NONE, skillLibrary: { names: [], limits: false } })).toEqual([])
    })

    test('T3b the MCP servers entry appears for names, and last', () => {
        expect(binLeaveOutSummary({ ...NONE, mcpServers: ['Docs', '#2'] })).toEqual([{ kind: 'mcpServers', count: 2, names: ['Docs', '#2'] }])
        expect(binLeaveOutSummary({ ...NONE, skillLibrary: { names: ['#1'], limits: false }, mcpServers: ['#1'] }).map((entry) => entry.kind)).toEqual(['skillLibrary', 'mcpServers'])
        // guard: passes before and after
        expect(binLeaveOutSummary({ ...NONE, mcpServers: [] })).toEqual([])
    })

    test('T5.9 the custom slash commands entry appears for names, carries the unreadable count, and is last', () => {
        expect(binLeaveOutSummary({ ...NONE, slashCommands: { names: ['greet', '#2'], unreadable: 1 } })).toEqual([{ kind: 'slashCommands', count: 2, unreadable: 1, names: ['greet', '#2'] }])
        expect(binLeaveOutSummary({ ...NONE, mcpServers: ['#1'], slashCommands: { names: ['#1'], unreadable: 1 } }).map((entry) => entry.kind)).toEqual(['mcpServers', 'slashCommands'])
        // guard: passes before and after
        expect(binLeaveOutSummary({ ...NONE, slashCommands: { names: [], unreadable: 0 } })).toEqual([])
    })

    test('E1 the workspaces entry names the configured workspaces only when there are some', () => {
        expect(binLeaveOutSummary({ ...NONE, workspaces: ['Notes', 'Drafts'], workspacesConfigured: ['Drafts'] })).toEqual([{ kind: 'workspaces', count: 2, names: ['Notes', 'Drafts'], configured: ['Drafts'] }])
        const without = binLeaveOutSummary({ ...NONE, workspaces: ['Notes'], workspacesConfigured: [] })
        expect(without).toEqual([{ kind: 'workspaces', count: 1, names: ['Notes'] }])
        expect(Object.hasOwn(without[0], 'configured')).toBe(false)
        expect(binLeaveOutSummary({ ...NONE, workspaces: ['Notes'] })).toEqual([{ kind: 'workspaces', count: 1, names: ['Notes'] }])
        // Configured names alone do not make an entry: the workspaces themselves decide.
        expect(binLeaveOutSummary({ ...NONE, workspaces: [], workspacesConfigured: ['Ghost'] })).toEqual([])
    })

    test('the input is not changed', () => {
        const input: BinLeaveOutInput = { chats: [label('a', ['alternatives', 'hideNames'])], taskPresets: ['One'], workspaces: ['Notes'], themePacks: [], usageStats: false, chroMemory: false, chatDrafts: { drafts: 0, hintChats: 0 }, presetLocks: ['sampling'], taskParameters: { presets: ['Mix'], lines: ['Mix / emotion / thinking_tokens'] }, irisHistory: false, irisLimits: false, utilityConversations: { count: 0, unreadable: 0, limits: false }, utilityToolRounds: false, skillLibrary: { names: [], limits: false }, mcpServers: [], slashCommands: { names: [], unreadable: 0 }, utilityAssistants: { names: [], unreadable: 0 }, assistantMemory: { count: 0, unreadable: 0 }, schedules: { count: 0, unreadable: 0 } }
        const before = JSON.stringify(input)
        binLeaveOutSummary(input)
        expect(JSON.stringify(input)).toBe(before)
    })
})
