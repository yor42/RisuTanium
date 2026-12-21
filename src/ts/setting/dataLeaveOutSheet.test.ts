/**
 * S2-U2: the leave-out sheet names every kind on screen. Post-fix guard (new module): `VISIBLE_CONSEQUENCES` is the
 * number of consequences the pattern shows before its disclosure, and the builder must never exceed it.
 */
import { describe, expect, test } from 'vitest'
import { language } from '../../lang'
import { VISIBLE_CONSEQUENCES } from '../../lib/Nexus/pattern/patternWarning'
import type { BinLeaveOutEntry } from '../drive/binLeaveOut'
import { assertAllConsequencesShown, leaveOutSheetDef, leftOutKindLabels } from './dataLeaveOutSheet'

const ALTERNATIVES: BinLeaveOutEntry = {
    kind: 'alternatives',
    count: 3,
    branchChats: 2,
    labels: [{ key: 'a', text: 'Alice / One', kinds: ['alternatives'], branches: { chats: 2, omitted: 0, bytes: 100 } }],
}
const FORK_CHAT: BinLeaveOutEntry = {
    kind: 'forkChatData',
    count: 4,
    kinds: ['interruptedNote', 'hideNames'],
    labels: [{ key: 'b', text: 'Bob / Two', kinds: ['interruptedNote', 'hideNames'] }],
}
const PRESETS: BinLeaveOutEntry = { kind: 'taskPresets', count: 2, names: ['Summarize', 'Translate'] }
const WORKSPACES: BinLeaveOutEntry = { kind: 'workspaces', count: 3, names: ['Notes folder', 'Drafts'] }
const PACKS: BinLeaveOutEntry = { kind: 'themePacks', count: 5, names: ['Navy'] }
const USAGE: BinLeaveOutEntry = { kind: 'usageStats', count: 1 }
const CHRO: BinLeaveOutEntry = { kind: 'chroMemory', count: 1 }
const DRAFTS: BinLeaveOutEntry = { kind: 'chatDrafts', drafts: 3, hintChats: 2 }
const LOCKS: BinLeaveOutEntry = { kind: 'presetLocks', ids: ['sampling', 'reasoning'] }
const TASK_PARAMETERS: BinLeaveOutEntry = { kind: 'taskParameters', presets: ['Mix'], lines: ['Mix / emotion / thinking_tokens', 'Mix / otherAx / replaced block'] }
const IRIS: BinLeaveOutEntry = { kind: 'irisHistory', count: 1 }
const IRIS_LIMITS: BinLeaveOutEntry = { kind: 'irisLimits', count: 1 }
const CONVERSATIONS: BinLeaveOutEntry = { kind: 'utilityConversations', count: 2, unreadable: 1, limits: true }
const SKILL_LIBRARY: BinLeaveOutEntry = { kind: 'skillLibrary', count: 2, names: ['Writing helper', '#2'], limits: true }
const MCP_SERVERS: BinLeaveOutEntry = { kind: 'mcpServers', count: 2, names: ['Docs server', '#2'] }
const SLASH_COMMANDS: BinLeaveOutEntry = { kind: 'slashCommands', count: 2, unreadable: 1, names: ['greet', '#2'] }
const ASSISTANTS: BinLeaveOutEntry = { kind: 'utilityAssistants', count: 2, unreadable: 1, names: ['Helper', '#2'] }
const ASSISTANT_MEMORY: BinLeaveOutEntry = { kind: 'assistantMemory', count: 3, unreadable: 1 }
const SCHEDULES: BinLeaveOutEntry = { kind: 'schedules', count: 3, unreadable: 1 }
const ALL = [ALTERNATIVES, FORK_CHAT, PRESETS, WORKSPACES, PACKS, USAGE, CHRO, DRAFTS, LOCKS, TASK_PARAMETERS, IRIS, IRIS_LIMITS, CONVERSATIONS, SKILL_LIBRARY, MCP_SERVERS, SLASH_COMMANDS, ASSISTANTS, ASSISTANT_MEMORY, SCHEDULES]

/** The count text each entry must put on a shown line. */
function countText(entry: BinLeaveOutEntry): string {
    switch (entry.kind) {
        case 'alternatives': return language.settingsShellDataLeaveOutAlternatives(entry.count, entry.branchChats)
        case 'forkChatData': return language.settingsShellDataLeaveOutForkChat(entry.count, entry.kinds.map((kind) => language.backupForkChatDataKind(kind)).join(', '))
        case 'taskPresets': return language.settingsShellDataLeaveOutTaskPresets(entry.count)
        case 'workspaces': return language.settingsShellDataLeaveOutWorkspaces(entry.count)
        case 'themePacks': return language.settingsShellDataLeaveOutThemePacks(entry.count)
        case 'usageStats': return language.settingsShellDataLeaveOutUsage
        case 'chroMemory': return language.settingsShellDataKindChroMemory
        case 'chatDrafts': return language.settingsShellDataLeaveOutChatDrafts(entry.drafts, entry.hintChats)
        case 'presetLocks': return language.settingsShellDataLeaveOutPresetLocks(entry.ids.length)
        case 'taskParameters': return language.settingsShellDataLeaveOutTaskParameters(entry.presets.length)
        case 'irisHistory': return language.settingsShellDataKindIrisHistory
        case 'irisLimits': return language.settingsShellDataLeaveOutIrisLimits
        case 'utilityConversations': return language.settingsShellDataLeaveOutConversations(entry.count, entry.unreadable, entry.limits)
        case 'utilityToolRounds': return language.settingsShellDataLeaveOutToolRounds
        case 'skillLibrary': return language.settingsShellDataLeaveOutSkillLibrary(entry.count, entry.limits)
        case 'mcpServers': return language.settingsShellDataLeaveOutMcpServers(entry.count)
        case 'slashCommands': return language.settingsShellDataLeaveOutSlashCommands(entry.count, entry.unreadable)
        case 'utilityAssistants': return language.settingsShellDataLeaveOutAssistants(entry.count, entry.unreadable)
        case 'assistantMemory': return language.settingsShellDataLeaveOutAssistantMemory(entry.count, entry.unreadable)
        case 'schedules': return language.settingsShellDataLeaveOutSchedules(entry.count, entry.unreadable)
    }
}

function subsets(): BinLeaveOutEntry[][] {
    const out: BinLeaveOutEntry[][] = []
    for (let mask = 1; mask < 1 << ALL.length; mask++) {
        out.push(ALL.filter((_, index) => (mask & (1 << index)) !== 0))
    }
    return out
}

describe('leaveOutSheetDef', () => {
    test('there are 524287 non-empty combinations of the nineteen kinds', () => {
        expect(subsets()).toHaveLength(524287)
    })

    test('the assistant memory notes are one app item, name no list in the detail and are labelled in the result line', () => {
        const only = (count: number, unreadable: number): BinLeaveOutEntry => ({ kind: 'assistantMemory', count, unreadable })
        expect(leaveOutSheetDef([only(3, 0)]).consequences).toEqual([language.settingsShellDataLeaveOutAppData('3 assistant memory notes')])
        expect(leaveOutSheetDef([only(1, 0)]).consequences).toEqual([language.settingsShellDataLeaveOutAppData('1 assistant memory note')])
        expect(leaveOutSheetDef([only(2, 1)]).consequences).toEqual([language.settingsShellDataLeaveOutAppData("2 assistant memory notes (1 this version can't read)")])
        expect(leftOutKindLabels([only(1, 1)])).toEqual([language.settingsShellDataKindAssistantMemory])
    })

    test('the schedules are one app item, name no list in the detail and are labelled in the result line', () => {
        const only = (count: number, unreadable: number): BinLeaveOutEntry => ({ kind: 'schedules', count, unreadable })
        expect(leaveOutSheetDef([only(3, 0)]).consequences).toEqual([language.settingsShellDataLeaveOutAppData('3 reminders and scheduled runs')])
        expect(leaveOutSheetDef([only(1, 0)]).consequences).toEqual([language.settingsShellDataLeaveOutAppData('1 reminder or scheduled run')])
        expect(leaveOutSheetDef([only(2, 1)]).consequences).toEqual([language.settingsShellDataLeaveOutAppData("2 reminders and scheduled runs (1 this version can't read)")])
        expect(leaveOutSheetDef([only(3, 0)]).detail).toEqual([language.settingsShellDataLeaveOutStays])
        expect(leftOutKindLabels([only(1, 1)])).toEqual(['Reminders and scheduled runs'])
    })

    test('T3b the MCP servers are one app item, name the servers in the detail and are labelled in the result line', () => {
        const only = (names: string[]): BinLeaveOutEntry => ({ kind: 'mcpServers', count: names.length, names })
        expect(leaveOutSheetDef([only(['A', 'B'])]).consequences).toEqual([language.settingsShellDataLeaveOutAppData('2 MCP servers and their secrets')])
        expect(leaveOutSheetDef([only(['A'])]).consequences).toEqual([language.settingsShellDataLeaveOutAppData('1 MCP server and its secrets')])
        expect((leaveOutSheetDef([only(['A', '#2'])]).detail ?? []).some((line) => line.includes('A, #2'))).toBe(true)
        expect(leftOutKindLabels([only(['A'])])).toEqual([language.settingsShellDataKindMcpServers])
    })

    test('T5.9 the custom slash commands are one app item, name the commands in the detail and are labelled in the result line', () => {
        const only = (names: string[], unreadable: number): BinLeaveOutEntry => ({ kind: 'slashCommands', count: names.length, unreadable, names })
        expect(leaveOutSheetDef([only(['A', 'B'], 0)]).consequences).toEqual([language.settingsShellDataLeaveOutAppData('2 custom slash commands')])
        expect(leaveOutSheetDef([only(['A'], 0)]).consequences).toEqual([language.settingsShellDataLeaveOutAppData('1 custom slash command')])
        expect(leaveOutSheetDef([only(['A', '#2'], 1)]).consequences).toEqual([language.settingsShellDataLeaveOutAppData("2 custom slash commands (1 this version can't read)")])
        expect((leaveOutSheetDef([only(['A', '#2'], 1)]).detail ?? []).some((line) => line.includes('A, #2'))).toBe(true)
        expect(leftOutKindLabels([only(['A'], 0)])).toEqual([language.settingsShellDataKindSlashCommands])
    })

    test('the assistants are one app item, name the assistants in the detail and are labelled in the result line', () => {
        const only = (names: string[], unreadable: number): BinLeaveOutEntry => ({ kind: 'utilityAssistants', count: names.length, unreadable, names })
        expect(leaveOutSheetDef([only(['A', 'B'], 0)]).consequences).toEqual([language.settingsShellDataLeaveOutAppData('2 assistants')])
        expect(leaveOutSheetDef([only(['A'], 0)]).consequences).toEqual([language.settingsShellDataLeaveOutAppData('1 assistant')])
        expect(leaveOutSheetDef([only(['A', '#2'], 1)]).consequences).toEqual([language.settingsShellDataLeaveOutAppData("2 assistants (1 this version can't read)")])
        expect((leaveOutSheetDef([only(['A', '#2'], 1)]).detail ?? []).some((line) => line.includes('A, #2'))).toBe(true)
        expect(leftOutKindLabels([only(['A'], 0)])).toEqual([language.settingsShellDataKindAssistants])
    })

    test('the skill library is one app item per variant, names its entries in the detail, and is labelled in the result line', () => {
        const only = (names: string[], limits: boolean): BinLeaveOutEntry => ({ kind: 'skillLibrary', count: names.length, names, limits })
        expect(leaveOutSheetDef([only(['A', 'B'], false)]).consequences).toEqual([language.settingsShellDataLeaveOutAppData('2 skill library entries')])
        expect(leaveOutSheetDef([only(['A'], false)]).consequences).toEqual([language.settingsShellDataLeaveOutAppData('1 skill library entry')])
        expect(leaveOutSheetDef([only([], true)]).consequences).toEqual([language.settingsShellDataLeaveOutAppData('the limits you set for the skill library')])
        expect(leaveOutSheetDef([only(['A', '#2'], true)]).consequences).toEqual([language.settingsShellDataLeaveOutAppData('2 skill library entries and the limits you set for the skill library')])
        expect((leaveOutSheetDef([only(['A', '#2'], false)]).detail ?? []).some((line) => line.includes('A, #2'))).toBe(true)
        // Limits alone name no entry, so the detail holds nothing beyond the fixed first line.
        expect(leaveOutSheetDef([only([], true)]).detail).toEqual([language.settingsShellDataLeaveOutStays])
        expect(leftOutKindLabels([only([], true)])).toEqual([language.settingsShellDataKindSkillLibrary])
    })

    test('a workspaces entry with configured names puts one extra line in the detail, and none without', () => {
        const plain: BinLeaveOutEntry = { kind: 'workspaces', count: 2, names: ['Notes', 'Drafts'] }
        const configured: BinLeaveOutEntry = { kind: 'workspaces', count: 2, names: ['Notes', 'Drafts'], configured: ['Notes'] }
        const line = language.settingsShellDataLeaveOutWorkspacesConfigured(1, ['Notes'], 0)
        expect(leaveOutSheetDef([configured]).detail).toContain(line)
        expect(leaveOutSheetDef([plain]).detail).not.toContain(line)
        expect(leaveOutSheetDef([plain]).detail).toHaveLength((leaveOutSheetDef([configured]).detail ?? []).length - 1)
        expect(leaveOutSheetDef([configured]).consequences).toEqual(leaveOutSheetDef([plain]).consequences)
        expect(line).toContain('Notes')
    })

    test('F21 the configured-workspaces line names the linked folder among what goes with the workspace', () => {
        const line = language.settingsShellDataLeaveOutWorkspacesConfigured(2, ['Notes', 'Drafts'], 0)
        expect(line).toContain('a linked folder')
        expect(line).toContain('Notes, Drafts')
        expect(language.settingsShellDataLeaveOutWorkspacesConfigured(1, ['Notes'], 3)).toContain('and 3 more')
    })

    test('S-T11 the tool rounds setting is one app item and labelled in the result line', () => {
        const entry: BinLeaveOutEntry = { kind: 'utilityToolRounds', count: 1 }
        expect(leaveOutSheetDef([entry]).consequences).toEqual([language.settingsShellDataLeaveOutAppData(language.settingsShellDataLeaveOutToolRounds)])
        expect(leftOutKindLabels([entry])).toEqual([language.settingsShellDataKindToolRounds])
    })

    test('S-I11 the Iris limits are one app item and labelled in the result line', () => {
        expect(leaveOutSheetDef([IRIS_LIMITS]).consequences).toEqual([language.settingsShellDataLeaveOutAppData(language.settingsShellDataLeaveOutIrisLimits)])
        expect(leftOutKindLabels([IRIS_LIMITS])).toEqual([language.settingsShellDataKindIrisLimits])
    })

    test('T-X2 the Iris conversations are named on the app-data line and labelled in the result line', () => {
        expect(leaveOutSheetDef([IRIS]).consequences ?? []).toEqual([`This app's own data: ${language.settingsShellDataKindIrisHistory}`])
        expect(leftOutKindLabels([IRIS])).toEqual([language.settingsShellDataKindIrisHistory])
    })

    test('T8b the saved Utility conversations are one app item per variant, and labelled in the result line', () => {
        const only = (count: number, unreadable: number, limits: boolean): BinLeaveOutEntry => ({ kind: 'utilityConversations', count, unreadable, limits })
        expect(leaveOutSheetDef([only(2, 0, false)]).consequences).toEqual([language.settingsShellDataLeaveOutAppData('2 saved Utility and Hybrid conversations')])
        expect(leaveOutSheetDef([only(1, 0, false)]).consequences).toEqual([language.settingsShellDataLeaveOutAppData('1 saved Utility or Hybrid conversation')])
        expect(leaveOutSheetDef([only(0, 0, true)]).consequences).toEqual([language.settingsShellDataLeaveOutAppData('the limits you set for saved Utility and Hybrid conversations')])
        expect(leaveOutSheetDef([only(0, 2, false)]).consequences).toEqual([language.settingsShellDataLeaveOutAppData('2 saved Utility and Hybrid conversations that could not be read')])
        expect(leaveOutSheetDef([only(3, 1, true)]).consequences).toEqual([language.settingsShellDataLeaveOutAppData('3 saved Utility and Hybrid conversations and 1 saved Utility or Hybrid conversation that could not be read and the limits you set for saved Utility and Hybrid conversations')])
        expect(leftOutKindLabels([only(0, 0, true)])).toEqual([language.settingsShellDataKindConversations])
    })

    test('T34 the English conversation strings exist and none of them says "empty"', () => {
        const texts = [
            language.settingsShellDataScopeFullRtbHint,
            language.settingsShellDataKindConversations,
            language.settingsShellDataLeaveOutConversations(2, 1, true),
            language.backupConversationsConfirm('2 saved Utility and Hybrid conversations'),
            language.rtbExportConversationsLeftOut(1),
            language.rtbExportConversationsLeftOut(3),
            language.rtbExportConversationsConfirm(1, ['A']),
            language.rtbExportConversationsConfirm(4, ['A', 'B']),
            language.rtbExportConversationUntitled,
        ]
        for (const text of texts) {
            expect(text.length).toBeGreaterThan(0)
            expect(text.toLowerCase()).not.toContain('empty')
        }
    })

    test('for every combination at most VISIBLE_CONSEQUENCES lines, and every present kind is named on one of them', () => {
        for (const summary of subsets()) {
            const def = leaveOutSheetDef(summary)
            const lines = def.consequences ?? []
            expect(lines.length).toBeLessThanOrEqual(VISIBLE_CONSEQUENCES)
            for (const entry of summary) {
                const text = countText(entry)
                expect(lines.some((line) => line.includes(text)), `${entry.kind} in ${summary.map((e) => e.kind).join('+')}`).toBe(true)
            }
        }
    }, 120_000)

    test('the sheet is a caution with Cancel, a secondary .rtb action and a primary .bin action', () => {
        const def = leaveOutSheetDef(ALL)
        expect(def.severity).toBe('caution')
        expect(def.headline).toBe(language.settingsShellDataLeaveOutTitle)
        expect(def.actions).toEqual({
            cancel: language.cancel,
            secondary: language.settingsShellDataLeaveOutRtb,
            primary: language.settingsShellDataLeaveOutContinue,
        })
    })

    test('the detail starts with "stays in this app, nothing written" and names the items behind the disclosure', () => {
        const detail = leaveOutSheetDef(ALL).detail ?? []
        expect(detail[0]).toBe(language.settingsShellDataLeaveOutStays)
        expect(detail.some((line) => line.includes('Summarize') && line.includes('Translate'))).toBe(true)
        expect(detail.some((line) => line.includes('Navy'))).toBe(true)
        expect(detail.some((line) => line.includes('Notes folder') && line.includes('Drafts'))).toBe(true)
        expect(detail.some((line) => line.includes('Alice / One'))).toBe(true)
        expect(detail.some((line) => line.includes('Bob / Two'))).toBe(true)
    })

    test('names beyond what the per-kind prompts show are counted as "more"', () => {
        const names = Array.from({ length: 25 }, (_, index) => `Preset ${index}`)
        const detail = leaveOutSheetDef([{ kind: 'taskPresets', count: 25, names }]).detail ?? []
        expect(detail.some((line) => line.includes(language.settingsShellDataLeaveOutNamed(language.settingsShellDataKindTaskPresets, names.slice(0, 20), 5)))).toBe(true)
    })

    test('B2 reproducer: ChroMemory is named on the app-data line and labelled in the result line', () => {
        const lines = leaveOutSheetDef([CHRO]).consequences ?? []
        expect(lines).toEqual(["This app's own data: ChroMemory settings and search data"])
        expect(leftOutKindLabels([CHRO])).toEqual(['ChroMemory settings and search data'])
    })

    test('T2.3 reproducer: the unsent edits are one app item, named by their counts, and add no consequence line', () => {
        expect(leaveOutSheetDef([DRAFTS]).consequences).toEqual([language.settingsShellDataLeaveOutAppData('3 unsent message edits and long-chat hints already shown in 2 chats')])
        expect(leaveOutSheetDef([{ kind: 'chatDrafts', drafts: 0, hintChats: 4 }]).consequences).toEqual([language.settingsShellDataLeaveOutAppData('long-chat hints already shown in 4 chats')])
        expect(leaveOutSheetDef([{ kind: 'chatDrafts', drafts: 1, hintChats: 0 }]).consequences).toEqual([language.settingsShellDataLeaveOutAppData('1 unsent message edit')])
        expect((leaveOutSheetDef(ALL).consequences ?? []).length).toBe((leaveOutSheetDef(ALL.filter((entry) => entry.kind !== 'chatDrafts')).consequences ?? []).length)
        expect(leftOutKindLabels([DRAFTS])).toEqual(['Unsent message edits and long-chat hints'])
    })

    test('L8 reproducer: the fork-only preset locks are one app item with their group ids named in the detail', () => {
        expect(leaveOutSheetDef([LOCKS]).consequences).toEqual([language.settingsShellDataLeaveOutAppData('2 preset field locks')])
        expect((leaveOutSheetDef([LOCKS]).detail ?? []).some((line) => line.includes('sampling') && line.includes('reasoning'))).toBe(true)
        expect(leftOutKindLabels([LOCKS])).toEqual(['Preset field locks'])
        expect((leaveOutSheetDef(ALL).consequences ?? []).length).toBe((leaveOutSheetDef(ALL.filter((entry) => entry.kind !== 'presetLocks')).consequences ?? []).length)
    })

    test('the combined app-data line lists the present items in order', () => {
        const lines = leaveOutSheetDef([PRESETS, WORKSPACES, PACKS, USAGE]).consequences ?? []
        expect(lines).toEqual([
            language.settingsShellDataLeaveOutAppData([
                language.settingsShellDataLeaveOutTaskPresets(2),
                language.settingsShellDataLeaveOutWorkspaces(3),
                language.settingsShellDataLeaveOutThemePacks(5),
                language.settingsShellDataLeaveOutUsage,
            ].join(', ')),
        ])
    })
})

describe('assertAllConsequencesShown', () => {
    test('a fourth group throws instead of folding a kind out of view', () => {
        expect(() => assertAllConsequencesShown(['a', 'b', 'c'])).not.toThrow()
        expect(() => assertAllConsequencesShown(['a', 'b', 'c', 'd'])).toThrow()
    })
})

describe('the workspaces configured line', () => {
    test('names hooks and scripts among what a workspace carries, with the count and the names', () => {
        const one = language.settingsShellDataLeaveOutWorkspacesConfigured(1, ['Notes'], 0)
        expect(one).toContain('hooks')
        expect(one).toContain('scripts')
        expect(one).toContain('1 carries')
        expect(one).toContain('Notes')
        expect(language.settingsShellDataLeaveOutWorkspacesConfigured(3, ['A', 'B'], 1)).toContain('3 carry')
    })
})

describe('leftOutKindLabels', () => {
    test('one label per entry, in order', () => {
        expect(leftOutKindLabels(ALL)).toEqual([
            language.settingsShellDataKindAlternatives,
            language.settingsShellDataKindForkChat,
            language.settingsShellDataKindTaskPresets,
            language.settingsShellDataKindWorkspaces,
            language.settingsShellDataKindThemePacks,
            language.settingsShellDataKindUsage,
            language.settingsShellDataKindChroMemory,
            language.settingsShellDataKindChatDrafts,
            language.settingsShellDataKindPresetLocks,
            language.settingsShellDataKindTaskParameters,
            language.settingsShellDataKindIrisHistory,
            language.settingsShellDataKindIrisLimits,
            language.settingsShellDataKindConversations,
            language.settingsShellDataKindSkillLibrary,
            language.settingsShellDataKindMcpServers,
            language.settingsShellDataKindSlashCommands,
            language.settingsShellDataKindAssistants,
            language.settingsShellDataKindAssistantMemory,
            language.settingsShellDataKindSchedules,
        ])
    })
})
