// @vitest-environment happy-dom

/**
 * S4 (#1400): the Utility entries of the command registry, and the chat surface's answer to them.
 * (R) = regression reproducer, (G) = guard.
 *
 * T4.9: a chat command line (a trigger effect or the chat composer) resolves its command through `commandParser`, which
 * looks up the `chat` surface only. `/compact` and `/skill` give no entry there, so `processCommand` takes its unknown
 * path (false, no ask). The mocks are those of slashS1.grammar.test.ts.
 */
import { describe, expect, test, vi } from 'vitest'

const dbBox = vi.hoisted(() => ({ db: { characters: [] as unknown[] } }))

vi.mock(import('../../../alert'), () => ({
    alertInput: vi.fn(),
    alertMd: vi.fn(),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(),
}) as unknown as typeof import('../../../alert'))
vi.mock(import('../../tts'), () => ({ sayTTS: vi.fn() }) as unknown as typeof import('../../tts'))
vi.mock(import('../../../parser/parser.svelte'), () => ({
    risuChatParser: vi.fn((text: string) => text),
}) as unknown as typeof import('../../../parser/parser.svelte'))
vi.mock(import('../../index.svelte'), () => ({
    doingChat: { subscribe: (run: (value: boolean) => void) => { run(false); return () => {} } },
    sendChat: vi.fn(),
}) as unknown as typeof import('../../index.svelte'))
vi.mock(import('../../lorebook.svelte'), () => ({ loadLoreBookV3Prompt: vi.fn() }) as unknown as typeof import('../../lorebook.svelte'))
vi.mock(import('../../triggers'), () => ({ runTrigger: vi.fn() }) as unknown as typeof import('../../triggers'))
vi.mock(import('../../generationOwnership.svelte'), () => ({
    isComposerWindowOpen: vi.fn(() => false),
    composerWindowFor: vi.fn(() => false),
}) as unknown as typeof import('../../generationOwnership.svelte'))
vi.mock(import('../../../stores.svelte'), () => ({
    get DBState() { return dbBox },
    selectedCharID: { subscribe: (run: (value: number) => void) => { run(0); return () => {} } },
}) as unknown as typeof import('../../../stores.svelte'))
vi.mock(import('../../../storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => dbBox.db),
    getCurrentCharacter: vi.fn(),
    getCurrentChat: vi.fn(),
    setDatabase: vi.fn(),
}) as unknown as typeof import('../../../storage/database.svelte'))

import { languageEnglish } from 'src/lang/en'
import { commandParser } from '../../command'
import { BUILTIN_COMMANDS, findCommand } from '../../commandRegistry'
import { suggest } from '../../slashSuggest'

describe('the Utility entries', () => {
    const utility = BUILTIN_COMMANDS.filter((entry) => entry.surfaces.includes('utility'))

    test('(R) skill, compact and ? are registered for the Utility surface alone, non-upstream and never asking', () => {
        expect(utility.map((entry) => entry.names[0])).toEqual(['skill', 'compact', '?'])
        for (const entry of utility) {
            expect(entry.surfaces).toEqual(['utility'])
            expect(entry.upstream).toBe(false)
            expect(entry.origin).toBe('builtin')
            expect(entry.writes).toBe(false)
            expect(entry.triggerAsk).toBe(false)
            expect(typeof languageEnglish[entry.descKey]).toBe('string')
        }
    })

    test('(R) /skill takes a skill name from the skill source, then free text', () => {
        const entry = findCommand('skill', 'utility', true)
        expect(entry?.args).toEqual([{ name: 'name', source: 'skill' }, { name: 'text', optional: true }])
    })

    test('(R) they match only when slashed and only on the Utility surface', () => {
        expect(findCommand('skill', 'utility', false)).toBeNull()
        expect(findCommand('compact', 'utility', false)).toBeNull()
        expect(findCommand('skill', 'utility', true)?.id).toBe('skill')
        expect(findCommand('compact', 'utility', true)?.id).toBe('compact')
        expect(findCommand('?', 'utility', true)?.id).toBe('utility_help')
    })

    test('(G) the chat /? stays the upstream one', () => {
        expect(findCommand('?', 'chat', true)?.id).toBe('?')
        expect(findCommand('?', 'chat', false)?.id).toBe('?')
    })
})

describe('a chat line cannot reach them (T4.9, I15)', () => {
    test('(G) the chat lookup gives no entry for /compact or /skill, slashed or not', () => {
        for (const name of ['compact', 'skill']) {
            expect(findCommand(name, 'chat', true)).toBeNull()
            expect(findCommand(name, 'chat', false)).toBeNull()
        }
    })

    test('(G) the command line parser of the chat gives no entry, so the line is unknown (false) and nothing asks', () => {
        for (const line of ['/compact', '/skill review hi', '/compact | /send x']) {
            expect(commandParser(line.split('|')[0].trim(), '').entry).toBeNull()
        }
    })

    test('(G) the chat composer\'s autocomplete lists neither', () => {
        const result = suggest('/', 1, 'chat', {})
        const labels = (result?.items ?? []).map((item) => item.label)
        expect(labels).not.toContain('/skill')
        expect(labels).not.toContain('/compact')
        expect(suggest('/comp', 5, 'chat', {})).toBeNull()
    })
})

describe('the Utility autocomplete', () => {
    test('(R) lists the three Utility commands and not the chat ones', () => {
        const labels = (suggest('/', 1, 'utility', {})?.items ?? []).map((item) => item.label)
        expect(labels).toEqual(['/skill', '/compact', '/?'])
    })

    test('(R) after /skill the enabled skills are the values', () => {
        const result = suggest('/skill re', 9, 'utility', { skill: () => ['review', 'deploy', 'redo'] })
        expect(result?.stage).toBe('argument')
        expect(result?.items.map((item) => item.label)).toEqual(['review', 'redo'])
    })

    test('(G) without a skill provider the argument stage stays closed', () => {
        expect(suggest('/skill re', 9, 'utility', {})).toBeNull()
    })
})
