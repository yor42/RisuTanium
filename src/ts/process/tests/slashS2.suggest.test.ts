// @vitest-environment happy-dom

/**
 * The pure autocomplete of slash stage S2: `suggest` over the REAL `splitCommandLine` and the REAL
 * built-in registry (T2.1 ranking and ranges, T2.7 `|||` and quoted `|`, T2.8 a command that cannot
 * run now), `acceptItem` (ranges), and `manualTriggerNames` (T2.5, the provider that reads only
 * what is resident).
 *
 * Test kinds: every row here fails on the base for want of `slashSuggest.ts` (the module does not
 * exist there); T2.7's rows also fail under a naive `|` split of the line, which is mutant M2.5.
 */

import { afterEach, describe, expect, test, vi } from 'vitest'

vi.mock(import('../../alert'), () => ({
    alertInput: vi.fn(),
    alertMd: vi.fn(),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(),
}) as unknown as typeof import('../../alert'))
vi.mock(import('../tts'), () => ({ sayTTS: vi.fn() }) as unknown as typeof import('../tts'))
vi.mock(import('../../parser/parser.svelte'), () => ({
    risuChatParser: vi.fn((text: string) => text),
}) as unknown as typeof import('../../parser/parser.svelte'))
vi.mock(import('../index.svelte'), () => ({
    doingChat: { subscribe: (run: (value: boolean) => void) => { run(false); return () => {} } },
    sendChat: vi.fn(),
}) as unknown as typeof import('../index.svelte'))
vi.mock(import('../lorebook.svelte'), () => ({ loadLoreBookV3Prompt: vi.fn() }) as unknown as typeof import('../lorebook.svelte'))
vi.mock(import('../triggers'), () => ({ runTrigger: vi.fn() }) as unknown as typeof import('../triggers'))
vi.mock(import('../generationOwnership.svelte'), () => ({
    isComposerWindowOpen: vi.fn(() => false),
    composerWindowFor: vi.fn(() => false),
}) as unknown as typeof import('../generationOwnership.svelte'))
vi.mock(import('../../stores.svelte'), () => ({
    get DBState() { return { db: { characters: [] } } },
    selectedCharID: { subscribe: (run: (value: number) => void) => { run(0); return () => {} } },
}) as unknown as typeof import('../../stores.svelte'))
vi.mock(import('../../storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({ characters: [] })),
    getCurrentCharacter: vi.fn(),
    getCurrentChat: vi.fn(),
    setDatabase: vi.fn(),
}) as unknown as typeof import('../../storage/database.svelte'))

import { BUILTIN_COMMANDS, type CommandEntry } from '../commandRegistry'
import { acceptItem, manualTriggerNames, suggest, SLASH_SUGGEST_LIMIT, type SlashSources } from '../slashSuggest'
import type { triggerscript } from '../triggers'

// Each fixture entry is pushed onto the shared built-in list and removed after its test.
const builtins = BUILTIN_COMMANDS as CommandEntry[]

const NO_SOURCES: SlashSources = {}
const names = (text: string, caret = text.length, sources: SlashSources = NO_SOURCES) =>
    suggest(text, caret, 'chat', sources)?.items.map((item) => item.label) ?? null

// A manual trigger as the editor writes it.
function manualTrigger(comment: string): triggerscript {
    return {
        comment,
        type: 'manual',
        conditions: [],
        effect: [{ type: 'systemprompt', location: 'historyend', value: 'x' }],
        lowLevelAccess: false,
    }
}

describe('suggest: name stage (T2.1)', () => {
    test('T2.1 a bare slash lists the commands in registry order, at most eight', () => {
        const result = suggest('/', 1, 'chat', NO_SOURCES)
        expect(result?.items).toHaveLength(SLASH_SUGGEST_LIMIT)
        expect(result?.items.map((item) => item.label)).toEqual(BUILTIN_COMMANDS.slice(0, SLASH_SUGGEST_LIMIT).map((entry) => `/${entry.id}`))
        expect(result).toMatchObject({ from: 0, to: 1, stage: 'name', fullName: false })
    })

    test('T2.1 exact ranks before prefix before substring, and the range is the token', () => {
        const result = suggest('a | /send', 9, 'chat', NO_SOURCES)
        expect(result?.items.map((item) => item.label)).toEqual(['/send', '/sendas', '/multisend'])
        expect(result).toMatchObject({ from: 4, to: 9, fullName: true })
        expect(names('/ech')).toEqual(['/echo'])
        expect(names('/var')).toEqual(['/setvar', '/addvar', '/getvar'])
    })

    test('T2.1 an alias prefix ranks between a primary prefix and a substring', () => {
        const entry = (id: string, entryNames: string[]): CommandEntry => ({ ...BUILTIN_COMMANDS[0], id, names: entryNames, upstream: false })
        const added = [entry('xqq', ['xqq']), entry('zz_alias', ['zz_alias', 'qqa']), entry('qqprim', ['qqprim'])]
        builtins.push(...added)
        try {
            expect(names('/qq')).toEqual(['/qqprim', '/zz_alias', '/xqq'])
            expect(names('/qqa')).toEqual(['/zz_alias'])
        } finally {
            for (const added1 of added) builtins.splice(BUILTIN_COMMANDS.indexOf(added1), 1)
        }
    })

    test('T2.1 only commands of the surface are listed (R1)', () => {
        const utilityOnly: CommandEntry = { ...BUILTIN_COMMANDS[0], id: 'zz_util', names: ['zz_util'], upstream: false, surfaces: ['utility'] }
        builtins.push(utilityOnly)
        try {
            expect(names('/zz_util')).toBeNull()
            expect(suggest('/zz_util', 8, 'utility', NO_SOURCES)?.items.map((item) => item.label)).toEqual(['/zz_util'])
        } finally {
            builtins.splice(BUILTIN_COMMANDS.indexOf(utilityOnly), 1)
        }
    })

    test('T2.1 manual triggers follow the matching commands as /trigger <name>', () => {
        const sources: SlashSources = { trigger: () => ['scene', 'send off'] }
        expect(names('/s', 2, sources)).toHaveLength(SLASH_SUGGEST_LIMIT)
        expect(names('/s', 2, sources)?.some((label) => label.startsWith('/trigger '))).toBe(false)
        expect(names('/scen', 5, { trigger: () => ['scene', 'send off'] })).toEqual(['/trigger scene'])
        expect(names('/ene', 4, sources)).toEqual(['/trigger scene'])
        expect(names('/', 1, sources)?.some((label) => label.startsWith('/trigger '))).toBe(false)
    })

    test('T2.1 no match and a slashless or later-segment text stay closed or follow their segment', () => {
        expect(names('/zzzz')).toBeNull()
        expect(names('hello')).toBeNull()
        expect(names('hello /echo')).toBeNull()
        expect(suggest('/echo hi | /sen', 15, 'chat', NO_SOURCES)).toMatchObject({ from: 11, to: 15 })
        expect(names('/echo hi | /sen', 8)).toBeNull()
    })

    test('T2.1 the caret must be inside the token, after the slash', () => {
        expect(names('/echo', 0)).toBeNull()
        expect(names('/echo', 1)).toEqual(['/echo'])
        expect(names('/echo', 3)).toEqual(['/echo'])
    })
})

describe('suggest: argument stage', () => {
    test('T2.5 a full name and a space lists the trigger source; the range is the argument text', () => {
        const sources: SlashSources = { trigger: () => ['scene', 'battle', 'sceneTwo'] }
        const result = suggest('/trigger ', 9, 'chat', sources)
        expect(result?.items.map((item) => item.insert)).toEqual(['scene', 'battle', 'sceneTwo'])
        expect(result).toMatchObject({ stage: 'argument', from: 9, to: 9, fullName: true })
        const typed = suggest('/trigger  sce', 13, 'chat', sources)
        expect(typed?.items.map((item) => item.insert)).toEqual(['scene', 'sceneTwo'])
        expect(typed).toMatchObject({ from: 10, to: 13 })
    })

    test('T2.5 a command whose argument has no source, or a source with no provider, stays closed', () => {
        expect(names('/echo ', 6, { trigger: () => ['a'] })).toBeNull()
        expect(names('/trigger ', 9, NO_SOURCES)).toBeNull()
        expect(names('/nosuch ', 8, { trigger: () => ['a'] })).toBeNull()
    })

    test('T2.5 manualTriggerNames reads manual triggers of the character and the loaded modules only', () => {
        const owner = { type: 'character', triggerscript: [manualTrigger('scene'), { ...manualTrigger('auto'), type: 'start' as const }, manualTrigger('scene')] }
        const reader = vi.fn(() => [manualTrigger('moduleOne')])
        expect(manualTriggerNames(owner, reader)).toEqual(['scene', 'moduleOne'])
        expect(manualTriggerNames({ type: 'group', triggerscript: owner.triggerscript }, reader)).toEqual([])
        expect(manualTriggerNames(null, reader)).toEqual([])
    })
})

describe('suggest: where it never opens (T2.7)', () => {
    test('T2.7 a slash after a quoted pipe is inside the quote and never opens', () => {
        expect(names('/echo "x | /sen')).toBeNull()
        expect(names('/echo "x |')).toBeNull()
    })

    test('T2.7 a slash after a run of three pipes belongs to the same command, not to a new one', () => {
        expect(names('/multisend a|||/sen')).toBeNull()
        expect(names('hello|||/sen')).toBeNull()
    })

    test('T2.7 a caret inside a run of pipes never opens', () => {
        expect(names('/multisend |||', 12)).toBeNull()
        expect(names('/send a ||||', 11)).toBeNull()
    })

    test('T2.7 one or two pipes start a new command, which opens', () => {
        expect(names('/echo a | /sen')).toEqual(['/send', '/sendas', '/multisend'])
        expect(names('/echo a || /sen')).toEqual(['/send', '/sendas', '/multisend'])
        expect(names('/echo "a|b" | /ech')).toEqual(['/echo'])
    })
})

describe('suggest: a command that cannot run now (T2.8)', () => {
    test('T2.8 the row stays, carries its reason key and the description key', () => {
        const gated: CommandEntry = {
            ...BUILTIN_COMMANDS[0], id: 'zz_gated', names: ['zz_gated'], upstream: false,
            available: (env) => env.surface === 'chat' ? 'slashDescHelp' : null,
        }
        builtins.push(gated)
        try {
            const item = suggest('/zz_g', 5, 'chat', NO_SOURCES)?.items[0]
            expect(item).toMatchObject({ label: '/zz_gated', reason: 'slashDescHelp', descKey: gated.descKey })
            expect(suggest('/echo', 5, 'chat', NO_SOURCES)?.items[0].reason).toBeNull()
        } finally {
            builtins.splice(BUILTIN_COMMANDS.indexOf(gated), 1)
        }
    })
})

describe('acceptItem', () => {
    afterEach(() => vi.restoreAllMocks())

    test('a command gets its separating space and the caret lands after it', () => {
        const result = suggest('a | /ech', 8, 'chat', NO_SOURCES)!
        expect(acceptItem('a | /ech', result, result.items[0])).toEqual({ text: 'a | /echo ', caret: 10 })
    })

    test('a command followed by a space keeps one space and the caret goes past it', () => {
        const result = suggest('/ech there', 4, 'chat', NO_SOURCES)!
        expect(acceptItem('/ech there', result, result.items[0])).toEqual({ text: '/echo there', caret: 6 })
    })

    test('a value replaces the argument text and the tail after it stays', () => {
        const sources: SlashSources = { trigger: () => ['scene'] }
        const result = suggest('/trigger sc | /echo', 11, 'chat', sources)!
        expect(acceptItem('/trigger sc | /echo', result, result.items[0])).toEqual({ text: '/trigger scene | /echo', caret: 14 })
    })

    test('a /trigger <name> row replaces the typed token with the whole line', () => {
        const sources: SlashSources = { trigger: () => ['scene'] }
        const result = suggest('/scen', 5, 'chat', sources)!
        expect(acceptItem('/scen', result, result.items[0])).toEqual({ text: '/trigger scene', caret: 14 })
    })
})
